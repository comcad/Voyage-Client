/**
 * Players on the map, you included as others see you: appearing, moving, looks and faces, chairs, attacks and skills, buffs and effects, damage, and asking about someone.
 *
 * These are ChannelSession's own methods, kept in a class of their own by subject: channel.js copies them onto
 * ChannelSession, so `this` in them is the session.
 */
import { PacketWriter } from '../packet.js';
import { C, S } from '../opcodes.js';
import { readCharLook, readRingLook, readMovement, readEmblem, readPet, readBox, TWO_STATE_NAMES } from '../proto.js';

// parseDamage reads an extra int for these (Evan breaths, Big Bang x3, Grenade, Corkscrew x2, Poison Bomb)
const CHARGE_SKILLS = new Set([22121000, 22151001, 2121001, 2221001, 2321001, 5201002, 5101004, 15101003, 14111006]);

/**
 * Another player's buffs (GIVE_FOREIGN_BUFF), read as the client reads them: the statuses it shows on others, each in
 * its own size and a fixed order, two bytes, then the two-state ones (Energy Charge, Dash, riding, Speed Infusion,
 * Homing Beacon, Undead), each a value, a reason (the skill), a time (byte + int) and a little more for some.
 * Index i of the 128-bit mask: 0-31 the second long's high half, 32-63 its low half, 64-95 / 96-127 the first long's.
 */
// (the bits as SecondaryStat::DecodeForRemote tests them, in its order; -1 a signed byte)
const REMOTE_STATS = [[7, -1, 'speed'], [21, 1, 'combo'], [22, 4, 'weaponCharge'], [17, 4, 'stun'], [20, 4, 'darkness'],
  [19, 4, 'seal'], [30, 4, 'weakness'], [31, 4, 'curse'], [18, 'poison', 'poison'], [26, 0, 'shadowPartner'],
  [10, 0, 'darkSight'], [16, 0, 'soulArrow'], [33, 2, 'morph'], [49, 2, 'ghost'], [39, 4, 'attract'], [40, 4, 'spiritJavelin'],
  [46, 4], [50, 4, 'barrier'], [62, 4], [51, 4, 'reverseInput'], [53, 4], [54, 4], [55, 4], [56, 4], [59, 0, 'dojoPower'], [60, 0, 'dojoInvincible'],
  [66, 0, 'windWalk'], [73, 4], [75, 4], [76, 4], [77, 4]];
const remoteBit = (i) => (i < 32 ? [1, i + 32] : i < 64 ? [1, i - 32] : i < 96 ? [0, i - 32] : [0, i - 96]);
const DISEASE_STATS = new Set(['stun', 'darkness', 'seal', 'weakness', 'curse', 'poison', 'attract', 'reverseInput', 'undead']);
function readRemoteStats(r, m1, m2) {
  const masks = [BigInt.asUintN(64, m1), BigInt.asUintN(64, m2)];
  const bit = (i) => { const [w, b] = remoteBit(i); return 1n << BigInt(b) & masks[w] ? (w ? [0n, 1n << BigInt(b)] : [1n << BigInt(b), 0n]) : null; };
  const out = { diseases: [] }, can = (n) => r.available >= n;
  const disease = (name, i, src) => {
    const skill = src & 0xffff, level = src >>> 16, [d1, d2] = bit(i);
    // a named curse, or an unnamed status a monster skill put on them (Slow comes this way)
    if ((!name || DISEASE_STATS.has(name)) && skill >= 100 && skill <= 200 && level > 0 && level < 256) out.diseases.push({ m1: d1, m2: d2, skill, level });
  };
  for (const [i, size, name] of REMOTE_STATS) {
    if (!bit(i)) continue;
    let v = true;
    if (size === 1) v = can(1) ? r.ubyte() : 0;
    else if (size === -1) v = can(1) ? r.byte() : 0;
    else if (size === 2) v = can(2) ? r.short() : 0;
    else if (size === 4) v = can(4) ? r.int() : 0;
    else if (size === 'poison') { v = can(2) ? r.short() : 0; const src = can(4) ? r.int() : 0; disease(name, i, src); continue; }
    if (name) out[name] = v;
    if (size === 4) disease(name, i, v);
  }
  if (can(2)) r.skip(2);
  TWO_STATE_NAMES.forEach((name, k) => {
    if (!bit(82 + k) || !can(13)) return;
    const t = { value: r.int(), reason: r.int() }; r.skip(5);
    if (k === 4) r.skip(5);
    if (k === 5) t.mob = can(4) ? r.int() : 0;
    else if (k !== 3 && can(2)) r.short();
    out[name] = t;
    if (name === 'undead') disease(name, 82 + k, t.reason);
  });
  return out;
}

export class ChannelPlayers {
  /** What the server sends about this part of the game: each packet's reader, registered on the connection. */
  _registerPlayers() {
    const on = (op, fn) => this.conn.on(op, fn);
    // CHAR_INFO (the game server's PacketCreator.charInfo): id, level, job, fame, married, guild, alliance, medal-info byte,
    // pets (each led by a non-zero byte, 0 ends), mount, wish list SNs, Monster Book, medal, medal quests
    on(S.CHAR_INFO, (r) => {
      const i = { id: r.int(), level: r.ubyte(), job: r.short(), fame: r.short(), married: r.bool(), guild: r.string(), alliance: r.string() };
      r.ubyte();
      i.pets = [];
      while (r.ubyte()) {
        i.pets.push({ id: r.int(), name: r.string(), level: r.ubyte(), closeness: r.short(), fullness: r.ubyte() });
        r.short();
        i.pets[i.pets.length - 1].equip = r.int();
      }
      i.mount = r.ubyte() ? { level: r.int(), exp: r.int(), tiredness: r.int() } : null;
      i.wish = Array.from({ length: r.ubyte() }, () => r.int());
      i.book = { level: r.int(), normal: r.int(), special: r.int(), total: r.int(), cover: r.int() };
      i.medal = r.int();
      i.medalQuests = Array.from({ length: r.short() }, () => r.short());
      this.emit('charInfo', i);
    });
    on(S.SPAWN_PLAYER, (r) => {
      const id = r.int(), level = r.ubyte(), name = r.string(), guild = r.string(), emblem = readEmblem(r);
      // their buffs as the client reads them on someone appearing (the same as GIVE_FOREIGN_BUFF's, no delay): Combo
      // Attack's count (1 + orbs), the morph, the ghost (1 a ghost, 2 the spaceship), riding's vehicle (0 on foot)...
      const m1 = r.long(), m2 = r.long(), st = readRemoteStats(r, m1, m2);
      const combo = st.combo || 0, morphId = st.morph || 0, ghost = st.ghost || 0, mount = st.ride?.value || 0;
      const job = r.short();
      const look = readCharLook(r);
      const hearts = r.int(), itemEffect = r.int(), chair = r.int();   // Heart-Shaped Chocolates: n / 10 big, n % 10 small
      const pos = r.pos2(); const stance = r.ubyte(), fh = r.short();
      r.ubyte();
      const pets = [];
      while (r.available && r.ubyte() === 1) pets.push({ slot: pets.length, ...readPet(r) });
      let box = null;
      let chalk = null, rings = null, berserk = false, mountInfo = null, team = -1;
      const cards = [];
      if (r.available >= 13) {
        mountInfo = { level: r.int(), exp: r.int(), tired: r.int() };   // the mount's level / exp / tiredness
        box = readBox(r);                                           // then a shop or game sign
        if (r.available && r.ubyte() === 1) chalk = r.string();     // then a chalkboard's text
        if (r.available >= 3) rings = readRingLook(r);
        // New Year cards received, then whether Berserk is on
        try {
          if (r.available && r.ubyte()) for (let n = r.int(); n > 0; n--) cards.push(r.int());
          berserk = r.available > 0 && r.ubyte() !== 0;
          if (r.available >= 2) { r.ubyte(); team = r.byte(); }   // then another byte, and the team an event field reads (-1 none)
        } catch { berserk = false; }
      }
      this.emit('spawnPlayer', { id, level, name, guild, emblem, job, look, morph: morphId, ghost, itemEffect, hearts, chair, mount, mountInfo, x: pos.x, y: pos.y, stance, fh, pets, box, chalk, rings, cards, combo, berserk, team, hidden: !!(st.darkSight || st.windWalk), partner: !!st.shadowPartner });
      if (st.dojoPower || st.dojoInvincible) this.emit('foreignBuffs', id, { dojoPower: st.dojoPower, dojoInvincible: st.dojoInvincible });
    });
    on(S.REMOVE_PLAYER_FROM_MAP, (r) => this.emit('removePlayer', r.int()));
    // another player sat on a chair item (0: stood up); yours: 0 makes you stand, 1 + a seat confirms a map seat
    on(S.SHOW_CHAIR, (r) => this.emit('showChair', r.int(), r.int()));
    on(S.CANCEL_CHAIR, (r) => this.emit('cancelChair', r.ubyte() ? r.short() : -1));
    on(S.MOVE_PLAYER, (r) => { const id = r.int(); r.int(); this.emit('movePlayer', id, readMovement(r)); });
    // what changed: 1 the look, 2 a byte, 4 the Heart-Shaped Chocolate count; then the rings
    on(S.UPDATE_CHAR_LOOK, (r) => {
      const id = r.int(), flags = r.ubyte(), look = flags & 1 ? readCharLook(r) : null;
      if (flags & 2) r.ubyte();
      if (flags & 4) this.emit('playerHearts', id, r.ubyte());
      if (look) this.emit('playerLook', id, look, r.available >= 3 ? readRingLook(r) : null);
    });
    // a consumable's effect on someone (Effect/ItemEff.img/<item>), kept until 0 comes
    on(S.SHOW_CONSUME_EFFECT, (r) => this.emit('consumeEffect', r.int(), r.int()));
    on(S.FACIAL_EXPRESSION, (r) => this.emit('expression', r.int(), r.int()));
    on(S.HIT_NUMBERS, (r) => this.emit('hitNumbers', r.int(), r.int()));   // whose hits show which item's numbers (0: the game's)
    on(S.SHOW_ITEM_EFFECT, (r) => this.emit('itemEffect', r.int(), r.int()));
    // addAttackBody: shared by melee / ranged / magic broadcasts
    const readAttack = (kind) => (r) => {
      const id = r.int(), nd = r.ubyte(), level = r.ubyte();   // the attacker's level
      const skillLevel = r.ubyte(); const skill = skillLevel ? r.int() : 0;
      // the action (15 bits) with facing left in the top bit, as the attacker sent it
      // then their weapon's mastery, which picks their swing trail (Character/Afterimage/<name>/<mastery>)
      const display = r.ubyte(), act = r.ushort(), speed = r.ubyte(), mastery = r.ubyte();
      const action = act & 0x7fff, facingLeft = !!(act & 0x8000);
      const projectile = r.int();
      const targets = [];
      for (let i = 0; i < (nd >> 4); i++) {
        const oid = r.int(); r.ubyte();
        // The game server sets a critical hit's top bit before passing it on (damage - 2^31)
        const dmg = [], crit = [], n = skill === 4211006 ? r.ubyte() : nd & 0xf;   // Meso Explosion: each its own count
        for (let j = 0; j < n; j++) { const d = r.int(); dmg.push(d < 0 ? d + 0x80000000 : d); crit.push(d < 0); }
        targets.push({ oid, dmg, crit });
      }
      // a spell held before it went off (Big Bang) says how long, after its targets
      const charge = kind === 'magic' && r.available >= 4 ? r.int() : 0;
      this.emit('attack', { kind, id, level, skill, skillLevel, display, action, facingLeft, speed, mastery, projectile, targets, charge });
    };
    on(S.CLOSE_RANGE_ATTACK, readAttack('melee'));
    on(S.RANGED_ATTACK, readAttack('ranged'));
    on(S.MAGIC_ATTACK, readAttack('magic'));
    // a blow from someone's full Energy Charge: read as a melee attack; they play no action for it
    on(S.ENERGY_ATTACK, readAttack('energy'));
    // SHOW_SCROLL_EFFECT: who, success, cursed (the item was destroyed), Legendary Spirit, White Scroll
    // (success is signed: -1 "cannot use", 0 failed, else it worked)
    on(S.SHOW_SCROLL_EFFECT, (r) => this.emit('scrollEffect', { id: r.int(), success: r.byte(), cursed: r.bool(), legendary: r.bool(), white: r.bool() }));
    on(S.SHOW_FOREIGN_EFFECT, (r) => {
      const id = r.int(), effect = r.ubyte();
      if (effect === 1 && r.available >= 4) {
        const skill = r.int();
        // Berserk: level, then whether it is on (its aura stays while it is)
        if (skill === 1320006 && r.available >= 3) { r.ubyte(); r.ubyte(); this.emit('berserk', id, r.ubyte() !== 0); return; }
        const level = r.available >= 1 ? r.ubyte() : 0;   // then the user's level and the skill's
        this.emit('foreignSkill', id, skill, level, r.available >= 1 ? r.ubyte() : 0);
      }
      else if (effect === 2 && r.available >= 4) this.emit('affected', id, r.int());   // a party buff landed on them
      // a quest's effect on them: with no items, its message (into your log) and Effect/Quest.img/<effect>
      else if (effect === 3 && r.available >= 1) { if (r.ubyte() === 0) { const msg = r.string(); this.emit('questEffect', msg, r.available >= 4 ? r.int() : -1, id); } }
      else if (effect === 5 && r.available >= 4) this.emit('skillSpecial', id, r.int());   // a skill's special art (Dragon Blood's drain)
      else if (effect === 0x0a && r.available >= 1) this.emit('healNumber', id, r.ubyte());   // HP they recovered (blue number)
      else if (effect === 4 && r.available >= 2) { const e = r.ubyte(); this.emit('petEffect', id, r.ubyte(), e); }   // a pet's level up / evolution
      else if ([0, 7, 8, 9, 0x0d, 0x0f].includes(effect)) this.emit('foreignEffect', id, effect); // level up / portal / job change / quest clear / card / item level up
      else if (effect === 0x10 && r.available >= 4) this.emit('makerResult', id, r.int());   // the Maker: 0 made, 1 failed
      else if (effect === 0x17 && r.available >= 2) this.emit('avatarPicture', r.string(), id);   // a picture on them (fishing)
    });
    // charging / winding up a skill: who, the skill, its level, the action (0x7fff: none) with facing left in the top
    // bit, and the attack speed
    on(S.SKILL_EFFECT, (r) => {
      const id = r.int(), skill = r.int(); r.ubyte();
      const raw = r.available >= 2 ? r.ushort() : 0x7fff, speed = r.available ? r.ubyte() : 6;
      this.emit('foreignCharge', id, skill, { action: raw & 0x7fff, left: !!(raw >> 15), speed });
    });
    // another player's buffs and curses, read as the client reads them (readRemoteStats)
    on(S.GIVE_FOREIGN_BUFF, (r) => {
      const id = r.int(), m1 = r.long(), m2 = r.long(), st = readRemoteStats(r, m1, m2);
      if (st.ride) { this.emit('foreignMount', id, st.ride.value); return; }
      if (st.ghost !== undefined) this.emit('foreignGhost', id, st.ghost);
      if (st.morph !== undefined) { this.emit('foreignMorph', id, st.morph); return; }
      // Dark Sight (or Wind Walk, when its bit comes in the first long): drawn see-through
      if (st.darkSight || BigInt.asUintN(64, m1) & 0x400000000n) this.emit('foreignHidden', id);
      if (st.shadowPartner) this.emit('foreignPartner', id);
      if (st.combo !== undefined) this.emit('foreignCombo', id, st.combo);
      for (const d of st.diseases) this.emit('foreignDisease', id, d);
      this.emit('foreignBuffs', id, st);
    });
    on(S.CANCEL_FOREIGN_BUFF, (r) => { const id = r.int(); this.emit('foreignCancel', id, r.long(), r.long()); });
    on(S.CANCEL_SKILL_EFFECT, (r) => this.emit('foreignSkillCancel', r.int(), r.available >= 4 ? r.int() : 0));
    // another player's Grenade thrown: who, from where, how long it was held (ms), the skill and its level
    on(S.THROW_GRENADE, (r) => this.emit('foreignGrenade', r.int(), { x: r.int(), y: r.int() }, r.int(), r.int(), r.int()));
    on(S.DAMAGE_PLAYER, (r) => {
      // as the client reads it: only a monster's blow (-1 touch, 0 and up an attack) carries the monster's part; the
      // map's own (-2, -3, -4) is the damage, then the damage shown
      const id = r.int(), from = r.byte();
      const damage = r.int();
      let mobId = 0, direction = 0;
      let fake = 0;
      if (from > -2) { mobId = r.int(); direction = r.ubyte(); }
      if (damage === -1 && r.available >= 4) { r.skip(r.available - 4); fake = r.int(); }   // Shadow Shifter's id, last
      this.emit('playerDamaged', { id, from, damage, mobId, direction, fake });
    });
  }

  /**
   * Attack packets (AbstractDealDamageHandler.parseDamage). kind: melee | ranged | magic.
   * targets: [{oid, x, y, dmg:[...]}]; stance = body action id; facingLeft -> direction bit.
   */
  attack(kind, { targets, lines, display = 0, stance, facingLeft, speed = 4, skill = 0, charge = 0, mesos, pos, delay = 0, at = null, attackType = 0 }) {
    const op = kind === 'ranged' ? C.RANGED_ATTACK : kind === 'magic' ? C.MAGIC_ATTACK : C.CLOSE_RANGE_ATTACK;
    const w = new PacketWriter(op).byte(0).byte((targets.length << 4) | lines).int(skill);
    if (CHARGE_SKILLS.has(skill)) w.int(charge); // keydown skills carry how long they were held (ms)
    // the action (15 bits) with facing left in the top bit, as one short
    w.zero(8).byte(display).short((stance & 0x7fff) | (facingLeft ? 0x8000 : 0));
    if (skill === 4211006) {   // Meso Explosion: each monster's own line count, then the mesos used and whom each hit
      w.byte(0).byte(speed).int(Date.now() | 0);
      for (const t of targets) { w.int(t.oid).zero(4).pos(t).pos(t).byte(t.dmg.length); for (const d of t.dmg) w.int(d); w.int(0); }
      w.pos({ x: Math.round(pos?.x || 0), y: Math.round(pos?.y || 0) }).byte((mesos || []).length);
      for (const m of mesos || []) w.int(m.oid).byte(m.mask);
      this.send(w.short(delay));
      return;
    }
    if (kind === 'ranged') {
      // The game server passes the 4th byte on in the action's high byte for Hurricane-type skills, so it carries the facing too
      w.byte(0).byte(speed).byte(0).byte(((stance >> 8) & 0x7f) | (facingLeft ? 0x80 : 0)).zero(7);
      if ([3121004, 3221001, 5221004, 13111002].includes(skill)) w.int(charge); // Hurricane / Rapid Fire, Piercing's charge (ms)
    } else if (kind === 'melee') {
      w.byte(attackType).byte(speed).int(Date.now() | 0);   // as the client: the weapon's attack type, the speed, the tick
    } else {
      w.byte(0).byte(speed).zero(4);
    }
    for (const t of targets) {
      w.int(t.oid).zero(4).pos(t).pos(t).short(Math.max(0, Math.min(0x7fff, Math.round(t.wire ?? t.delay ?? 0))));   // its time (ms)
      for (const d of t.dmg) w.int(d);
      w.int(0); // per-target trailer (mob CRC in the real client); parseDamage skips 4 bytes per target
    }
    if (skill === 14111006) w.int(0).pos({ x: 0, y: 0 }); // Poison Bomb: position
    // a close-range attack ends, as the client's does, with where you stand
    const here = at || (kind === 'melee' ? pos : null);
    if (here) w.pos({ x: Math.round(here.x), y: Math.round(here.y) });
    this.send(w);
  }
  closeRangeAttack(o) { this.attack('melee', o); }
  /**
   * A skill that strikes the monster your body touches (Body Pressure): one monster, one line; 8 bytes where the
   * skill's checks go, no action (only the facing bit), the attack speed, the time; per monster its position twice,
   * no delay, the damage and 4 bytes; then where you stand.
   */
  touchAttack({ skill, mob, dmg, facingLeft, speed, pos }) {
    const w = new PacketWriter(C.TOUCH_MONSTER_ATTACK).byte(0).byte((1 << 4) | 1).int(skill).zero(8)
      .byte(0).short(facingLeft ? 0x8000 : 0).byte(speed).byte(0).int(Date.now() | 0);
    const at = { x: Math.round(mob.x), y: Math.round(mob.y) };
    w.int(mob.oid).zero(4).pos(at).pos(at).short(0).int(dmg).int(0);
    this.send(w.pos({ x: Math.round(pos.x), y: Math.round(pos.y) }));
  }

  /** SPECIAL_MOVE: buffs and other non-attack skills. pos is sent for summons / doors. */
  specialMove(skillId, level, pos, star = 0) {
    const w = new PacketWriter(C.SPECIAL_MOVE).int(Date.now() | 0).int(skillId).byte(level);
    if (pos) w.pos(pos).byte(0);
    if (star) w.int(star);   // Shadow Stars: the star it takes
    // the client ends every SPECIAL_MOVE with a short; the game server reads it only for Monster Rider (and would take it for a
    // position on the others), so it goes on that one alone
    if (skillId % 10000000 === 1004) w.short(0);
    this.send(w);
  }
  /** A party skill (Heal, Resurrection): which party members it reaches (one bit per party slot), then a delay. */
  partyMove(skillId, level, mask) {
    this.send(new PacketWriter(C.SPECIAL_MOVE).int(Date.now() | 0).int(skillId).byte(level).byte(mask).short(0));
  }
  /** A skill starting to charge or wind up (Monster Magnet, Big Bang, Explosion...): its pose, which way you face, speed. */
  skillEffect(skillId, level, action, facingLeft, speed) {
    this.send(new PacketWriter(C.SKILL_EFFECT).int(skillId).byte(level).short((action & 0x7fff) | (facingLeft ? 0x8000 : 0)).byte(speed));
  }
  /** Monster Magnet: the monsters it reached and whether each was caught, then which way you face. */
  magnet(skillId, level, mobs, facingLeft) {
    const w = new PacketWriter(C.SPECIAL_MOVE).int(Date.now() | 0).int(skillId).byte(level).int(mobs.length);
    for (const [oid, caught] of mobs) w.int(oid).byte(caught ? 1 : 0);
    this.send(w.byte(facingLeft ? 1 : 0));
  }
  cancelBuff(skillId) { this.send(new PacketWriter(C.CANCEL_BUFF).int(skillId)); }
  /** Grenade thrown: where from, how long it was held (ms) and the skill. */
  grenadeEffect(x, y, held, skillId) { this.send(new PacketWriter(C.GRENADE_EFFECT).int(x).int(y).int(held).int(skillId)); }
  /** End an item's buff early: the item id, negated. */
  cancelItemEffect(itemId) { this.send(new PacketWriter(C.CANCEL_ITEM_EFFECT).int(-itemId)); }
  /** One of your curses is past its time: asks the server to lift it (no body). */
  cancelDebuff() { this.send(new PacketWriter(C.CANCEL_DEBUFF)); }
  /** An Aran's hit on a monster counts toward the combo (no body). */
  aranComboCounter() { this.send(new PacketWriter(C.ARAN_COMBO_COUNTER)); }
  /**
   * A monster's blow on you: after its direction, as the client sends it, the share a reflection sent back (0: none),
   * the Guardian byte (0: not guarded) and 1 when a stance kept you from being thrown.
   */
  /** TAKE_DAMAGE: the time, which attack (-1 a touch), its element (a magic attack's), the damage... the stance roll. */
  takeDamage({ damage, mobId, oid, direction = 0, from = -1, stance = false, element = 0 }) {
    this.send(new PacketWriter(C.TAKE_DAMAGE).int(Date.now() | 0).byte(from).byte(element).int(damage).int(mobId).int(oid).byte(direction)
      .byte(0).byte(0).byte(stance ? 1 : 0));
  }
  /** FACE_EXPRESSION: 1 hit .. 7 stunned (F1-F7); higher ones need their cash emotion item */
  faceExpression(emote) { this.send(new PacketWriter(C.FACE_EXPRESSION).int(emote)); }
  /** USE_ITEMEFFECT: the Effect item now on (0 = off) */
  useItemEffect(itemId) { this.send(new PacketWriter(C.USE_ITEMEFFECT).int(itemId)); }
  charInfo(cid) { this.send(new PacketWriter(C.CHAR_INFO_REQUEST).int(Date.now() | 0).int(cid).byte(0)); }
  /** GIVE_FAME: target char id + direction (0 drop, 1 raise). */
  giveFame(cid, mode) { this.send(new PacketWriter(C.GIVE_FAME).int(cid).byte(mode)); }
  healOverTime(hp, mp) { this.send(new PacketWriter(C.HEAL_OVER_TIME).zero(8).short(hp).short(mp).byte(0)); }
}
