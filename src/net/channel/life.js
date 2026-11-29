/**
 * The map's monsters, NPCs, summons, pets, reactors and drops: appearing, moving, control, hits, statuses, and the guide.
 *
 * These are ChannelSession's own methods, kept in a class of their own by subject: channel.js copies them onto
 * ChannelSession, so `this` in them is the session.
 */
import { PacketWriter } from '../packet.js';
import { C, S } from '../opcodes.js';
import { config } from '../../app/config.js';
import { readCharLook, readMovement, writeMovement } from '../proto.js';
import { readPet } from './shared.js';

/** A monster's 128-bit status flag: the last int holds bits 0-31, the one before it bits 32-63. */
function readMobMask(r) {
  r.int(); r.int(); const high = r.uint(), low = r.uint();
  return (b) => ((b < 32 ? low : b < 64 ? high : 0) >>> (b % 32)) & 1;
}
// the order the statuses are read in
const MOB_STAT_ORDER = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 18, 19, 16, 17, 21, 22, 24, 25, 26, 28, 29, 30, 32, 33, 34];
/** Each status's value, source skill and duration, then the extras of bits 27, 29-31; as { first, second, source, value }. */
function readMobStats(r, has) {
  const out = [];
  for (const b of MOB_STAT_ORDER) {
    if (!has(b)) continue;
    const value = r.short(), source = r.int(); r.short();
    out.push({ first: b >= 32 ? 2 ** (b - 32) : 0, second: b < 32 ? (2 ** b) >>> 0 : 0, source, value });
  }
  if (has(27)) for (let n = r.int(); n > 0; n--) r.skip(12);
  if (has(29)) r.int();
  if (has(30)) r.int();
  if (has(29) || has(30)) r.int();
  // bit 31: two bytes; while the first isn't 0 blows do nothing to it
  // (the second byte: while it isn't 0 the monster neither attacks nor bombs)
  if (has(31)) { const a = r.ubyte(), b = r.ubyte(); out.push({ first: 0, second: 0x80000000, source: 0, value: a, value2: b }); }
  return out;
}

export class ChannelLife {
  /** What the server sends about this part of the game: each packet's reader, registered on the connection. */
  _registerLife() {
    const on = (op, fn) => this.conn.on(op, fn);
    // ---- pets: SPAWN_PET (summon / send home), MOVE_PET, PET_CHAT, PET_COMMAND (0 command answer, 1 food answer)
    on(S.SPAWN_PET, (r) => {
      const owner = r.int(), slot = r.ubyte();
      if (slot > 2) return;
      if (r.ubyte() === 1) { const replace = r.bool(); this.emit('petSpawn', { owner, slot, replace, ...readPet(r) }); }
      else this.emit('petRemove', owner, slot, r.available ? r.ubyte() : 0);
    });
    on(S.MOVE_PET, (r) => { const owner = r.int(), slot = r.ubyte(); r.int(); this.emit('petMove', owner, slot, readMovement(r)); });
    on(S.PET_CHAT, (r) => {
      const owner = r.int(), slot = r.ubyte(), type = r.ubyte(), act = r.ubyte(), text = r.string();
      this.emit('petChat', owner, slot, type, act, text, r.available ? r.bool() : false);
    });
    // 0: a command's answer (its interact index, success), 1: food's; then the Quote Ring
    on(S.PET_COMMAND, (r) => {
      const owner = r.int(), slot = r.ubyte(), type = r.ubyte(), cmd = type === 0 ? r.ubyte() : -1, ok = r.bool();
      this.emit('petCommand', owner, slot, type, cmd, ok, r.available ? r.bool() : false);
    });
    on(S.PET_NAMECHANGE, (r) => { const owner = r.int(), slot = r.ubyte(), name = r.string(); this.emit('petName', owner, slot, name, r.available ? r.bool() : false); });
    on(S.PET_EXCEPTION_LIST, (r) => {
      const owner = r.int(), slot = r.ubyte(), sn = r.long(), ids = [];
      for (let n = r.ubyte(); n > 0; n--) ids.push(r.int());
      this.emit('petExceptions', owner, slot, sn, ids);
    });
    on(S.CASH_PET_FOOD_RESULT, (r) => { const res = r.ubyte(); this.emit('cashPetFood', res === 0 ? r.ubyte() : res === 1 ? -1 : -2); });
    on(S.AUTO_HP_POT, (r) => this.emit('petPotion', 'hp', r.int()));
    on(S.AUTO_MP_POT, (r) => this.emit('petPotion', 'mp', r.int()));
    // a monster's line: its speak entry and the line in it (the game server's SHOW_MAGNET)
    on(S.MOB_SPEAKING, (r) => { const oid = r.int(), s = r.int(); this.emit('mobSpeak', oid, s, r.int()); });
    // ---- summons (the game server's PacketCreator.spawnSummon / removeSummon / moveSummon / summonAttack / damageSummon / summonSkill)
    on(S.SPAWN_SPECIAL_MAPOBJECT, (r) => {
      const d = { owner: r.int(), oid: r.int(), skill: r.int() };
      r.ubyte(); d.level = r.ubyte();
      const at = r.pos2(); d.x = at.x; d.y = at.y;
      d.stance = r.ubyte(); r.short(); d.moveType = r.ubyte(); d.assist = r.ubyte(); d.canAttack = d.assist !== 0; d.animated = !r.bool();
      this.emit('summonSpawn', d);
    });
    on(S.REMOVE_SPECIAL_MAPOBJECT, (r) => this.emit('summonRemove', r.int(), r.int(), r.ubyte() === 4));
    on(S.MOVE_SUMMON, (r) => { const owner = r.int(), oid = r.int(); r.pos2(); this.emit('summonMove', owner, oid, readMovement(r)); });
    // an Evan's dragon: its owner, x and y as ints, its move action and an unused short; then its moves
    on(S.SPAWN_DRAGON, (r) => { const owner = r.int(), x = r.int(), y = r.int(), stance = r.available ? r.ubyte() : 0; this.emit('spawnDragon', { owner, x, y, stance }); });
    on(S.MOVE_DRAGON, (r) => { const owner = r.int(), start = r.pos2(); this.emit('moveDragon', owner, start, readMovement(r)); });
    on(S.SUMMON_ATTACK, (r) => {
      const owner = r.int(), oid = r.int(); r.ubyte();
      const dir = r.ubyte(), n = r.ubyte();
      const hits = Array.from({ length: n }, () => { const mob = r.int(); r.ubyte(); return { mob, dmg: r.int() }; });
      this.emit('summonAttack', owner, oid, dir, hits);
    });
    // a summon struck: its owner, oid, the attack index (-2 and down: no monster), the damage, then the monster and
    // which way it was hit
    // (a plain Cosmic server, Server.Cosmic, sends these two the other way round: 0xB3 the damage, 0xB4 the pose by skill)
    const summonDamageOp = config.cosmic ? S.SUMMON_SKILL : S.DAMAGE_SUMMON, summonPoseOp = config.cosmic ? S.DAMAGE_SUMMON : S.SUMMON_SKILL;
    on(summonDamageOp, (r) => {
      const owner = r.int(), oid = r.int(), attack = r.byte(), damage = r.int();
      const mobId = attack > -2 && r.available >= 4 ? r.int() : 0, dir = mobId && r.available ? r.ubyte() : 0;
      this.emit('summonDamaged', owner, oid, damage, attack, mobId, dir);
    });
    // SUMMON_SKILL: a summon's pose - its owner, the summon's object id (plain Cosmic: its skill), the action (bit 7 its side)
    on(summonPoseOp, (r) => this.emit('summonSkill', r.int(), r.int(), r.ubyte(), config.cosmic));
    const readMob = (r, controlMode) => {
      const oid = r.int(); r.ubyte(); const id = r.int();
      const statuses = readMobStats(r, readMobMask(r));
      const pos = r.pos2(); const stance = r.ubyte(); r.short(); const fh = r.short();
      // how it appears: -1 already here, -2 a new spawn, -3 (with its parent's oid) once its parent has died, 0 and up
      // with Effect/Summon.img/<n> (and an option, ms added to the effect's delay); then its Monster Carnival team
      const appear = r.available ? r.byte() : -1, option = appear === -3 || appear >= 0 ? (r.available >= 4 ? r.int() : 0) : 0;
      const team = r.available ? r.ubyte() : 0;
      return { oid, id, x: pos.x, y: pos.y, stance, fh, newSpawn: appear === -2, appear, option, team, statuses };
    };
    on(S.SPAWN_MONSTER, (r) => this.emit('spawnMob', readMob(r)));
    on(S.SPAWN_MONSTER_CONTROL, (r) => {
      const mode = r.ubyte();
      if (mode === 0) { this.emit('stopControl', r.int()); return; }
      this.emit('controlMob', readMob(r, mode), mode === 2);
    });
    on(S.MOVE_MONSTER, (r) => {
      // oid, 0, skill possible, activity, then a data word (a skill: its id and level; an attack: what it aims at,
      // read whole), start position, the moves
      const oid = r.int(); r.ubyte(); r.bool(); const act = r.byte(), skill = r.ubyte(), level = r.ubyte(), opt = r.short();
      const start = r.pos2();
      this.emit('moveMob', oid, start, readMovement(r), act, skill, level, (skill | (level << 8) | (opt << 16)) | 0);
    });
    on(S.KILL_MONSTER, (r) => this.emit('killMob', r.int(), r.ubyte()));
    on(S.CATCH_MONSTER_WITH_ITEM, (r) => { const oid = r.int(); this.emit('catchMob', r.int(), r.ubyte() !== 0, oid); });
   // mob, item, caught
    // another player's Monster Magnet pulled (or failed to pull) a monster: mob, success
    on(S.CATCH_MONSTER, (r) => { const oid = r.int(); this.emit('magnetCatch', oid, r.ubyte() !== 0); });
    on(S.BRIDLE_MOB_CATCH_FAIL, (r) => { const type = r.ubyte(); this.emit('catchFail', type, r.int()); });
    on(S.SHOW_MONSTER_HP, (r) => this.emit('mobHp', r.int(), r.ubyte()));
    // damage (negative: healed), then - for one other monsters can hurt - its HP and max HP
    on(S.DAMAGE_MONSTER, (r) => {
      const oid = r.int(); r.ubyte(); const dmg = r.int();
      this.emit('mobDamaged', oid, dmg, r.available >= 8 ? r.int() : null, r.available >= 4 ? r.int() : null);
    });
    // the controller's answer: the monster's MP and the skill it may cast next (0 for none)
    on(S.APPLY_MONSTER_STATUS, (r) => {
      const oid = r.int();
      for (const s of readMobStats(r, readMobMask(r))) this.emit('mobStatus', oid, s);
    });
    on(S.CANCEL_MONSTER_STATUS, (r) => { const oid = r.int(); r.long(); this.emit('mobStatusCancel', oid, r.uint(), r.uint()); });
    // the answer to one of its moves: the move id, whether it is after you, its MP and a skill it may use next; an
    // answer to an older move than the last one sent doesn't change whether it is after you
    on(S.MOVE_MONSTER_RESPONSE, (r) => {
      const oid = r.int(), moveId = r.short(), aggro = r.bool(), mp = r.ushort(), skill = r.ubyte(), level = r.ubyte();
      const last = this.mobMoveIds?.get(oid), stale = last !== undefined && ((moveId - last) << 16 >> 16) < 0;
      this.emit('mobMoveResponse', oid, { aggro, mp, stale });
      this.emit('mobSkillOffer', oid, skill, level);
    });
    on(S.RESET_MONSTER_ANIMATION, (r) => { const oid = r.int(); if (r.ubyte()) this.emit('mobResetAnim', oid); });
    // NPCs drawn as a character (ranking statues): per NPC id, the name and look they take
    on(S.IMITATED_NPC_DATA, (r) => {
      const list = [];
      for (let n = r.ubyte(); n > 0; n--) list.push({ id: r.int(), name: r.string(), look: readCharLook(r) });
      this.emit('imitatedNpcs', list);
    });
    // The game server sends f != 1 in the direction byte; the client mirrors the art only when it is 0
    const readNpc = (r) => ({ oid: r.int(), id: r.int(), x: r.short(), y: r.short(), facingRight: !r.bool(), fh: r.short(), rx0: r.short(), rx1: r.short() });
    on(S.SPAWN_NPC, (r) => this.emit('spawnNpc', readNpc(r)));
    // control of an NPC given (its whole entry follows, only used when we don't have the NPC yet) or taken back
    on(S.SPAWN_NPC_REQUEST_CONTROLLER, (r) => {
      if (r.ubyte() === 0) { this.emit('controlNpc', false, { oid: r.int() }); return; }
      this.emit('controlNpc', true, readNpc(r));
    });
    on(S.REMOVE_NPC, (r) => this.emit('removeNpc', r.int()));
    // what an NPC we control does, as the server sends it back: an action (from 2) or -1, and a line (-1: none)
    // what an NPC does, as the server sends it back: an action (from 2) or -1, a line (-1: none), and for a walking
    // NPC the stretch it walks (where it starts, then the moves)
    on(S.NPC_ACTION, (r) => {
      const oid = r.int(), action = r.byte(), chat = r.byte();
      const start = r.available >= 5 ? r.pos2() : null, moves = start ? readMovement(r) : null;
      this.emit('npcAction', oid, action, chat, start, moves);
    });
    on(S.DROP_ITEM_FROM_MAPOBJECT, (r) => {
      const mode = r.ubyte(), oid = r.int(), meso = r.bool(), id = r.int(), owner = r.int(), type = r.ubyte();
      const to = r.pos2(); const dropper = r.int();
      const d = { mode, oid, meso, id, owner, type, x: to.x, y: to.y, dropper };
      if (mode !== 2) { const from = r.pos2(); d.fromX = from.x; d.fromY = from.y; d.delay = r.short(); }
      if (!meso && r.available >= 8) r.long();
      d.petOk = r.available ? r.bool() : true;   // a pet may pick it up (not a player's drop)
      this.emit('drop', d);
    });
    // reactors: spawn (oid, id, state, position, facing), hit (oid, new state, position, stance), destroy (oid, state)
    // a reactor: its object and reactor ids, state, place, whether it is mirrored and its name
    on(S.REACTOR_SPAWN, (r) => {
      const oid = r.int(), id = r.int(), state = r.byte(), pos = r.pos2(), flip = r.available ? r.bool() : false, name = r.available >= 2 ? r.string() : '';
      this.emit('reactorSpawn', { oid, id, state, x: pos.x, y: pos.y, flip, name });
    });
    // a hit: its new state, where it is, ms before the hit shows, the hit's index, then tenths of a second it can't be hit
    on(S.REACTOR_HIT, (r) => {
      const oid = r.int(), state = r.byte(), pos = r.pos2();
      const delay = r.available >= 2 ? r.ushort() : 0, index = r.available ? r.byte() : 0, block = r.available ? r.byte() : 0;
      this.emit('reactorHit', { oid, state, x: pos.x, y: pos.y, delay, index, block });
    });
    on(S.REACTOR_DESTROY, (r) => { const oid = r.int(), state = r.byte(), pos = r.available >= 4 ? r.pos2() : null; this.emit('reactorDestroy', { oid, state, ...pos }); });
    on(S.REMOVE_ITEM_FROM_MAP, (r) => {
      const anim = r.ubyte(), oid = r.int();
      if (anim === 4) { this.emit('removeDrop', oid, 4, 0, -1, r.short()); return; }   // 4: blown up by Meso Explosion, after a delay
      const chr = anim >= 2 ? r.int() : 0;
      this.emit('removeDrop', oid, anim, chr, anim === 5 && r.available ? r.ubyte() : -1);   // 5: a pet picked it up
    });
    // the beginner guide: on (1) or gone (0); what it says (text, wrap width, ms) or shows (UI/tutorial.img/<n>, ms)
    on(S.SPAWN_GUIDE, (r) => this.emit('guide', r.ubyte() !== 0));
    on(S.TALK_GUIDE, (r) => {
      if (r.ubyte() === 0) { const text = r.string(), w = r.int(); this.emit('guideSay', text, w, r.int()); }
      else { const n = r.int(); this.emit('guideShow', n, r.int()); }
    });
  }

  /** activity: (12 + attack) * 2 + facing for an attack, (20 + skill action) * 2 + facing for a skill (with its id/level). */
  /** NPC_ACTION: what an NPC we control is about to do (an action from 2, or -1) and which line it says (-1: none). */
  npcAction(oid, action, chat, start = null, moves = null) {
    const w = new PacketWriter(C.NPC_ACTION).int(oid).byte(action).byte(chat);
    // a walking NPC's stretch: where it starts, the moves, no keys, and the box they keep within
    if (moves) {
      w.pos(start); writeMovement(w, moves);
      let l = start.x, t = start.y, r = start.x, b = start.y;
      for (const m of moves) if (m.x !== undefined && m.cmd === 0) { l = Math.min(l, m.x); r = Math.max(r, m.x); t = Math.min(t, m.y); b = Math.max(b, m.y); }
      w.byte(0).short(l).short(t).short(r).short(b);
    }
    this.send(w);
  }
  /**
   * `fly`: a flyer's AI, whose spot goes in the packet (0x00FFDDCC twice for anything else; false for a flyer with
   * none yet); the word before it is 0 for a flyer, 1 for anything else. `nibbles`: the first byte
   * (Mob.moveNibbles). `option`: with a skill, how long its pose plays (ms).
   */
  moveMob(oid, start, moves, activity = -1, skill = 0, level = 0, fly = null, nibbles = 0, option = 0) {
    // each monster counts its own moves
    const id = (((this.mobMoveIds ??= new Map()).get(oid) ?? 0) + 1) & 0x7fff;
    this.mobMoveIds.set(oid, id);
    const w = new PacketWriter(C.MOVE_LIFE).int(oid).short(id)
      .byte(nibbles).byte(activity).byte(skill).byte(level).short(option).byte(0).int(fly === null ? 1 : 0).int(fly ? fly.tx : 0xFFDDCC).int(fly ? fly.ty : 0xFFDDCC).pos(start);
    writeMovement(w, moves);
    // then, as the client sends it, a 0 and the box around the start and every point of the path
    let px = start.x, py = start.y, l = px, t = py, r = px, b = py;
    for (const m of moves) {
      if (m.x !== undefined) { px = m.x; py = m.y; }
      l = Math.min(l, px); t = Math.min(t, py); r = Math.max(r, px); b = Math.max(b, py);
    }
    w.byte(0).short(l).short(t).short(r).short(b);
    this.send(w);
  }
  /** A monster that seeks you out (firstAttack / pickUp): its object id and how far you are from it. */
  /** A monster ran into the escorted (friendly) one: the attacker, your character id and the friendly one. */
  mobDamageMobFriendly(attacker, charId, friendly) { this.send(new PacketWriter(C.MOB_DAMAGE_MOB_FRIENDLY).int(attacker).int(charId).int(friendly)); }
  /** A monster's attack struck another (one of them Hypnotized): attacker, you, the struck one, which attack, the damage. */
  mobDamageMob(attacker, charId, victim, attack, damage, facingLeft, x, y) {
    this.send(new PacketWriter(C.MOB_DAMAGE_MOB).int(attacker).int(charId).int(victim).byte(attack).int(damage).byte(facingLeft ? 1 : 0).short(x).short(y));
  }
  /** The Beholder's own skill: its oid, the skill (Aura / Hex of the Beholder), its action (facing left in bit 7). */
  beholder(oid, skill, action, extra = null) {
    const w = new PacketWriter(C.BEHOLDER).int(oid).int(skill).byte(action);
    if (extra !== null) w.byte(extra);
    this.send(w);
  }
  /** A self-destructing monster reached you with its attack: it goes off. */
  monsterBomb(oid) { this.send(new PacketWriter(C.MONSTER_BOMB).int(oid)); }
  autoAggro(oid, distance) { this.send(new PacketWriter(C.AUTO_AGGRO).int(oid).int(distance)); }
  /** A map obstacle struck a monster: its object id and the damage. */
  fieldDamageMob(oid, damage) { this.send(new PacketWriter(C.FIELD_DAMAGE_MOB).int(oid).int(damage)); }
  /** A monster that banishes on touch (info/ban/banType 1) touched you: its id; the server sends you to its banMap. */
  mobBanishPlayer(mobId) { this.send(new PacketWriter(C.MOB_BANISH_PLAYER).int(mobId)); }

  /**
   * DAMAGE_REACTOR: a swing reached it (skill flag 0, skill 0) or a skill set it off (flag 1, the skill), with your
   * stance (2 on a floor, 1 facing left) and when it shows (ms).
   */
  damageReactor(oid, bySkill, stance, delay, skill = 0) {
    this.send(new PacketWriter(C.DAMAGE_REACTOR).int(oid).int(bySkill).int(stance).short(delay).int(skill));
  }
  /** TOUCHING_REACTOR: walked onto (true) or off (false) a reactor set off by touch. */
  touchReactor(oid, touching) { this.send(new PacketWriter(C.TOUCHING_REACTOR).int(oid).byte(touching ? 1 : 0)); }
  /** CLICK_GUIDE: the beginner guide was double-clicked. */
  clickGuide() { this.send(new PacketWriter(C.CLICK_GUIDE)); }
  /** ITEM_PICKUP: field key, tick, where you stand, the drop, then a 0 checksum. */
  pickup(oid, pos) { this.send(new PacketWriter(C.ITEM_PICKUP).byte(0).int(Date.now() | 0).pos(pos).int(oid).int(0)); }
  /** MOVE_SUMMON: the summon's oid, where it started, the steps (only yours). */
  /** DAMAGE_SUMMON: a monster ran into your summon (the Puppet): oid, -1, the damage, the monster's id */
  damageSummon(oid, damage, mobId) { this.send(new PacketWriter(C.DAMAGE_SUMMON).int(oid).byte(-1).int(damage).int(Number(mobId) || 0)); }
  moveSummon(oid, start, moves) { const w = new PacketWriter(C.MOVE_SUMMON).int(oid).pos(start); writeMovement(w, moves); this.send(w); }
  /**
   * SUMMON_ATTACK (SummonDamageHandler): oid, tick, direction, count, the summon's / first mob's position, then per
   * monster: oid, its id + 4 unread bytes, where it is now and next, the hit delay (ms) and the damage.
   */
  /** A summon's attack: its action (4 attack1, 5 attack2) with facing left in the top bit, then each monster struck. */
  /**
   * SUMMON_ATTACK: the summon, the time, its action (facing left in the top bit), how many; your position, then the
   * summon's; for each monster its id and kind, the hit pose it is to take (6 + one of its hit poses, 0xFF with none),
   * its facing and action, its frame, a byte, where it is and where it was the tick before, when the blow lands and
   * the damage; then an int.
   */
  summonAttack(s, owner, hits, action = 4) {
    const w = new PacketWriter(C.SUMMON_ATTACK).int(s.oid).int(Date.now() | 0).byte((action & 0x7f) | (s.facingRight ? 0 : 0x80)).byte(hits.length);
    w.short(owner.x).short(owner.y).short(Math.trunc(s.x)).short(Math.trunc(s.y));
    for (const { mob, dmg, delay } of hits) {
      const hitPoses = Object.keys(mob.src || {}).filter((k) => /^hit\d+$/.test(k)).length, st = mob.stance || 0;
      w.int(mob.oid).int(Number(mob.spawn?.id) || 0).byte(hitPoses ? 6 + Math.floor(Math.random() * hitPoses) : 0xff)
        .byte(((st & 1) << 7) | ((st >> 1) & 0x7f)).byte(mob.anims?.[mob.state]?.i || 0).byte(0)
        .pos({ x: Math.trunc(mob.x), y: Math.trunc(mob.y) }).pos({ x: Math.trunc(mob.prevX ?? mob.x), y: Math.trunc(mob.prevY ?? mob.y) }).short(delay).int(dmg);
    }
    this.send(w.int(0));
  }
  /** STORAGE: 4 take out (type, index), 5 store (slot, id, qty), 6 arrange, 7 mesos (+ out / - in), 8 close */
  /** pets: summon / send home toggles by cash-inventory slot; ids are the pet's unique id (low 32 bits) */
  spawnPet(slot, lead = false) { this.send(new PacketWriter(C.SPAWN_PET).int(Date.now() | 0).short(slot).byte(lead ? 1 : 0)); }
  movePet(sn, start, moves) { const w = new PacketWriter(C.MOVE_PET).long(sn).pos(start); writeMovement(w, moves); this.send(w); }
  petCommand(sn, nameCalled, cmd) { this.send(new PacketWriter(C.PET_COMMAND).long(sn).bool(nameCalled).byte(cmd)); }
  petChat(sn, type, act, text) { this.send(new PacketWriter(C.PET_CHAT).long(sn).byte(type).byte(act).string(text)); }
  petFood(slot, id) { this.send(new PacketWriter(C.PET_FOOD).int(Date.now() | 0).short(slot).int(id)); }
  petLoot(sn, x, y, oid, f) {
    this.send(new PacketWriter(C.PET_LOOT).long(sn).byte(0).int(Date.now() | 0).pos({ x, y }).int(oid).int(0)
      .bool(f.pickupOthers).bool(f.sweepForDrop).bool(f.longRange));
  }
  petAutoPot(sn, slot, id, flag = 0) { this.send(new PacketWriter(C.PET_AUTO_POT).long(sn).byte(flag).int(Date.now() | 0).short(slot).int(id)); }
  petExcludeItems(sn, ids) { const w = new PacketWriter(C.PET_EXCLUDE_ITEMS).long(sn).byte(ids.length); for (const id of ids) w.int(id); this.send(w); }
  /** The potion your pet drinks for HP (1) or MP (2); 0 clears it. */
  petPotion(mode, id) { this.send(new PacketWriter(C.CHANGE_KEYMAP).int(mode).int(id)); }
}
