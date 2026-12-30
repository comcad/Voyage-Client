/**
 * The map you're on: entering it, portals, doors, mists, clocks, the ship, field effects, obstacles, weather, forced stats and UI locks, changing channel.
 *
 * These are ChannelSession's own methods, kept in a class of their own by subject: channel.js copies them onto
 * ChannelSession, so `this` in them is the session.
 */
import { PacketWriter } from '../packet.js';
import { C, S } from '../opcodes.js';
import { writeMovement } from '../proto.js';

/** FORCED_STAT_SET's fields, bit 0 up: shorts, then bytes from speed on. */
const FORCED_STATS = ['str', 'dex', 'int', 'luk', 'watk', 'wdef', 'matk', 'mdef', 'acc', 'avoid', 'speed', 'jump', 'speedMax'];

export class ChannelField {
  /** What the server sends about this part of the game: each packet's reader, registered on the connection. */
  _registerField() {
    const on = (op, fn) => this.conn.on(op, fn);
    on(S.SET_FIELD, (r) => this._setField(r));
    // the Zakum Shrine / Horntail's Cave closing: a kind (0: unless the boss is summoned) and the minutes left (0: closed)
    on(S.ZAKUM_SHRINE, (r) => { const kind = r.ubyte(); this.emit('bossShrine', 'zakum', kind, r.int()); });
    on(S.HORNTAIL_CAVE, (r) => { const kind = r.ubyte(); this.emit('bossShrine', 'horntail', kind, r.int()); });
    on(S.GMEVENT_INSTRUCTIONS, (r) => this.emit('eventHelp', r.ubyte()));
    on(S.FIELD_SET_VARIABLE, (r) => { const key = r.string(); this.emit('fieldVariable', key, r.string()); });
    // the yellow chat tip: a flag (0 only shows the first one), then two lines
    on(S.SET_WEEK_EVENT_MESSAGE, (r) => { const again = r.ubyte(); this.emit('yellowTip', again !== 0, r.string(), r.available >= 2 ? r.string() : ''); });
    // ADMIN_RESULT 0x10: GM hide on (1) or off (0)
    on(S.ADMIN_RESULT, (r) => {
      const t = r.ubyte();
      if (t === 0x10) this.emit('gmHide', !!r.ubyte());
      else if (t === 0x1C) this.emit('minimap', 'off');     // the minimap off until the next map
      else if (t === 0x1B) this.emit('minimap', 'check');   // check this map's minimap again
    });
    on(S.MINIMAP_ON_OFF, (r) => this.emit('minimap', r.ubyte()));
    // Mystic Door: the door out in the field (owner, where; launched = it was already open), and the portal
    // record both ends get - from this map to the other, where it stands (999999999 twice: it is gone)
    on(S.SPAWN_DOOR, (r) => { const launched = r.bool(), owner = r.int(); this.emit('doorSpawn', { owner, launched, x: r.short(), y: r.short() }); });
    // a mist (Poison Mist, Smokescreen, a monster's poison cloud...): kind 0 a monster's, 1 poison, 2 smoke, 4 recovery
    on(S.SPAWN_MIST, (r) => {
      // the short is its delay: it acts from delay x 100ms after it came
      const oid = r.int(), kind = r.int(), owner = r.int(), skill = r.int(), level = r.ubyte(), delay = r.short();
      this.emit('mistSpawn', { oid, kind, owner, skill, level, delay, left: r.int(), top: r.int(), right: r.int(), bottom: r.int() });
    });
    on(S.REMOVE_MIST, (r) => this.emit('mistRemove', r.int()));
    on(S.CLOCK, (r) => {
      const type = r.ubyte();
      if (type === 2) this.emit('clock', r.int());
      else if (type === 1) this.emit('fieldClock', r.ubyte(), r.ubyte(), r.ubyte());   // a station's time of day
    });
    // the map's ship. CONTI_STATE (state, flag): 0, 1 or 6 a ship comes in; 2 to 5 it goes, and on 3 or 4 with the
    // flag set the Balrog's ship comes. CONTI_MOVE: 8 then 2 a ship goes, 12 then 6 it comes in, 10 then 4 the
    // Balrog's ship comes and 10 then 5 it goes. Which of these a map's ship takes is up to its kind (Game.shipMove).
    on(S.CONTI_STATE, (r) => {
      const s = r.ubyte(), f = r.available ? r.ubyte() : 0;
      if (s < 2 || s === 6) this.emit('ship', 'in');
      else if (s <= 5) { if ((s === 3 || s === 4) && f === 1) this.emit('ship', 'enemyIn'); this.emit('ship', 'out'); }
    });
    on(S.CONTI_MOVE, (r) => {
      const a = r.ubyte(), b = r.available ? r.ubyte() : 0;
      if (a === 8 && b === 2) this.emit('ship', 'out');
      else if (a === 12 && b === 6) this.emit('ship', 'in');
      else if (a === 10 && b === 4) this.emit('ship', 'enemyIn');
      else if (a === 10 && b === 5) this.emit('ship', 'enemyOut');
    });
    on(S.STOP_CLOCK, () => this.emit('clock', null));
    on(S.REMOVE_DOOR, (r) => { r.ubyte(); this.emit('doorRemove', r.int()); });
    on(S.SPAWN_PORTAL, (r) => { const from = r.int(), to = r.int(); this.emit('townPortal', from, to, r.available >= 4 ? { x: r.short(), y: r.short() } : null); });
    // 0 then the pet that ate; 1 it can't eat it (-1); anything else nothing (-2)
    // BLOW_WEATHER: its kind (0 cash weather), the item (0 stops it), the message
    on(S.BLOW_WEATHER, (r) => { const type = r.ubyte(), id = r.int(); this.emit('weather', type, id, id && type === 0 && r.available ? r.string() : ''); });
    // a catch item that didn't work: 0 the monster is too strong, 1 used again too soon; then the item
    // a notice the server sends before it cuts you off (an autoban, a GM's ban): its text in a dialog, unless empty
    on(S.DATA_CRC_CHECK_FAILED, (r) => { const text = r.string(); if (text) this.emit('police', text); });
    // a move or a door turned down (BLOCKED_MAP), or a channel / shop the server won't let you into (BLOCKED_SERVER):
    // both answer the request, and say why
    on(S.BLOCKED_MAP, (r) => { this.emit('exclusiveAnswered'); this.emit('blocked', 'map', r.ubyte()); });
    on(S.BLOCKED_SERVER, (r) => { this.emit('exclusiveAnswered'); this.emit('blocked', 'server', r.ubyte()); });
    // the map dresses you in its own clothes (what in, the map's type decides)
    on(S.FORCED_MAP_EQUIP, () => this.emit('forcedMapEquip'));
    // stats the map holds you to (0 = your own); a reset puts yours back
    on(S.FORCED_STAT_SET, (r) => {
      const mask = r.uint(), f = {};
      FORCED_STATS.forEach((k, i) => { if (mask & (1 << i)) f[k] = i < 10 ? r.ushort() : r.ubyte(); });
      this.emit('forcedStats', f);
    });
    on(S.FORCED_STAT_RESET, () => this.emit('forcedStats', null));
    on(S.FIELD_EFFECT, (r) => {
      const t = r.ubyte();
      // 5: boss HP gauge (oid, hp, maxHp, tag colour, tag background colour)
      if (t === 5) { this.emit('bossHp', { oid: r.int(), hp: r.int(), maxHp: r.int(), tag: r.ubyte(), bg: r.ubyte() }); return; }
      // 2: a named map object plays its current state again (state -1)
      if (t === 2) { this.emit('objectStates', [{ name: r.string(), state: -1 }]); return; }
      // 0: a summon effect (n, x, y); 1: the screen trembles (heavy, delay ms); 7: three numbers (the miro boards)
      if (t === 0) { this.emit('fieldEffect', t, '', { n: r.ubyte(), x: r.int(), y: r.int() }); return; }
      if (t === 1) { this.emit('fieldEffect', t, '', { heavy: r.ubyte() !== 0, delay: r.int() }); return; }
      if (t === 7) { this.emit('fieldEffect', t, '', { a: r.int(), b: r.int(), c: r.int() }); return; }
      this.emit('fieldEffect', t, r.available ? r.string() : '');
    });
    // map objects by tag: a count, then each tag and 1 to show / 0 to hide
    on(S.SET_MAP_OBJECT_VISIBLE, (r) => {
      const list = [];
      for (let n = r.ubyte(); n > 0 && r.available >= 3; n--) list.push({ tag: r.string(), on: r.ubyte() !== 0 });
      this.emit('mapObjectVisible', list);
    });
    // a background (back/<n>) fades in (mode 0) or out (mode 1) over ms; or every background back as the map made it
    on(S.SET_BACK_EFFECT, (r) => { const mode = r.ubyte(); r.int(); const back = r.ubyte(); this.emit('backEffect', { mode, back, ms: r.int() }); });
    on(S.CLEAR_BACK_EFFECT, () => this.emit('backEffectClear'));
    // your spouse changed maps: the map, then their id
    on(S.NOTIFY_MARRIED_PARTNER_MAP_TRANSFER, (r) => { const map = r.int(); this.emit('spouseMap', map, r.int()); });
    // a script opens one of your windows, by its UI id
    on(S.OPEN_UI, (r) => this.emit('openUI', r.ubyte()));
    // a named map object (a trap) switched to one of its states; or a list of them; or all back to their first
    on(S.FIELD_OBSTACLE_ONOFF, (r) => { const name = r.string(); this.emit('objectStates', [{ name, state: r.int() }]); });
    on(S.FIELD_OBSTACLE_ONOFF_LIST, (r) => {
      const list = [];
      for (let n = r.int(); n > 0 && r.available >= 6; n--) { const name = r.string(); list.push({ name, state: r.int() }); }
      this.emit('objectStates', list);
    });
    on(S.FIELD_OBSTACLE_ALL_RESET, () => this.emit('objectStatesReset'));
    // a value the map keeps for you, by name: Mu Lung Dojo energy, the Pyramid's counts
    on(S.SESSION_VALUE, (r) => this.emit('sessionValue', r.string(), r.string()));
    on(S.LOCK_UI, (r) => this.emit('lockUi', r.bool()));
    on(S.DISABLE_UI, (r) => this.emit('disableUi', r.bool()));
    on(S.CHANGE_CHANNEL, (r) => { r.ubyte(); const ip = Array.from(r.bytes(4)).join('.'); this.emit('changeChannel', { ip, port: r.ushort() }); });
  }

  move(start, moves) {
    const w = new PacketWriter(C.MOVE_PLAYER).byte(0).int(0).pos(start);
    writeMovement(w, moves);
    w.byte(0);
    this.send(w);
  }
  /** Sit on a chair item (Install 0301xxxx). */
  /** Through a Mystic Door: its owner, and whether you are going from town out to the field. */
  useDoor(owner, fromTown) { this.send(new PacketWriter(C.USE_DOOR).int(owner).byte(fromTown ? 1 : 0)); }
  useChair(itemId) { this.send(new PacketWriter(C.USE_CHAIR).int(itemId)); }
  /** Sit on the map's seat `id`, or -1 to stand up. */
  cancelChair(id) { this.send(new PacketWriter(C.CANCEL_CHAIR).short(id)); }
  /** An obstacle (a trap) hurt you: -3, no element, the damage, its disease (skill << 8 | level), then 0. */
  takeObstacleDamage(damage, disease = 0) {
    this.send(new PacketWriter(C.TAKE_DAMAGE).int(Date.now() | 0).byte(-3).byte(0).int(damage).short(disease).byte(0));
  }
  /** A monster's cloud hurt you: -4, its element, the damage, which skill it is of (skill << 8 | level), then 2. */
  takeCloudDamage(damage, skill, level, element = 0) {
    this.send(new PacketWriter(C.TAKE_DAMAGE).int(Date.now() | 0).byte(-4).byte(element).int(damage).short((skill << 8) | level).byte(2));
  }
  enterPortal(name) { this.send(new PacketWriter(C.CHANGE_MAP).byte(0).int(-1).string(name).byte(0).byte(0).byte(0)); }
  /** CHANGE_MAP_SPECIAL: field key, portal name, where you stand. */
  scriptPortal(name, pos = { x: 0, y: 0 }) { this.send(new PacketWriter(C.CHANGE_MAP_SPECIAL).byte(0).string(name).short(pos.x).short(pos.y)); }
  innerPortal(name, from, to) { this.send(new PacketWriter(C.USE_INNER_PORTAL).byte(0).string(name).pos(from).pos(to)); }
  /** A scene's move to another map; also to Henesys from a map that is gone (the server looks for itself first). */
  directionField(id) { this.send(new PacketWriter(C.CHANGE_MAP).byte(0).int(id).string('').byte(0).byte(0).byte(0)); }
  /** Answer the death notice: back to the town, or (wheel) revived on this map by a Wheel of Destiny. */
  respawn(wheel = false) { this.send(new PacketWriter(C.CHANGE_MAP).byte(1).int(0).string('').byte(0).byte(wheel ? 1 : 0).byte(0)); }
  /** The death notice offers a revive item: its id and where the tombstone lies. */
  useDeathItem(itemId, x, y) { this.send(new PacketWriter(C.USE_DEATHITEM).int(itemId).int(x).int(y)); }
  changeChannel(ch) { this.send(new PacketWriter(C.CHANGE_CHANNEL).byte(ch).int(Date.now() | 0)); }
}
