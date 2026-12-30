/**
 * You: stats and AP/SP, buffs, skills and cooldowns, key bindings and macros, the inventory and using items, the Monster Book, fame and the Maker.
 *
 * These are ChannelSession's own methods, kept in a class of their own by subject: channel.js copies them onto
 * ChannelSession, so `this` in them is the session.
 */
import { PacketWriter } from '../packet.js';
import { C, S } from '../opcodes.js';
import { readItem, TWO_STATE_NAMES } from '../proto.js';

/** Buffs that change how you move (speed, jump, stun, weaken, slow, morph, Maple Warrior, seduce, ghost, Dash, riding). */
const MOVE_BUFFS_2 = 0x8000000000n | 0x10000000000n | 0x2000000000000n | 0x4000000000000000n | 0x1n | 0x2n | 0x8n | 0x80n | 0x20000n;
const MOVE_BUFFS_1 = 0x8000000000000n | 0x10000000000000n | 0x20000000000000n;
const TWO_STATE = 0x1fc000000000000n;
const movesBuff = (m1, m2) => !!(BigInt.asUintN(64, m1) & MOVE_BUFFS_1 || BigInt.asUintN(64, m2) & MOVE_BUFFS_2);
const STAT_KEYS = {
  0x1: 'skin', 0x2: 'face', 0x4: 'hair', 0x10: 'level', 0x20: 'job', 0x40: 'str', 0x80: 'dex', 0x100: 'int', 0x200: 'luk',
  0x400: 'hp', 0x800: 'maxHp', 0x1000: 'mp', 0x2000: 'maxMp', 0x4000: 'ap', 0x8000: 'sp', 0x10000: 'exp', 0x20000: 'fame',
  0x40000: 'meso', 0x200000: 'gachaExp',
};
/**
 * Each two-state stat's size in a buff packet (first mask bits 50-56, after the plain stats and two bytes, in this order):
 * an int value, an int reason and a time (byte + int); then Speed Infusion a second time and a short, Homing Beacon the
 * monster (int), Monster Riding nothing more, the rest a short.
 */
const TWO_STATE_SIZES = [15, 15, 15, 13, 20, 17, 15];

export class ChannelCharacter {
  /** What the server sends about this part of the game: each packet's reader, registered on the connection. */
  _registerCharacter() {
    const on = (op, fn) => this.conn.on(op, fn);
    on(S.SET_POTION_DISCOUNT_RATE, (r) => this.emit('potionDiscount', r.ubyte()));
    on(S.STAT_CHANGED, (r) => {
      const enable = r.bool();
      if (enable) this.emit('exclusiveAnswered');   // the server's answer to an exclusive request
      const mask = r.uint();
      const stats = {};
      for (let bit = 1; bit <= 0x200000; bit *= 2) {
        if (!(mask & bit)) continue;
        if (bit === 0x80000 || bit === 0x100000) continue;   // pets 2 and 3: read with pet 1, after hair
        if (bit === 0x8) { for (const pet of [0x8, 0x80000, 0x100000]) if (mask & pet) r.long(); continue; }   // the pets' uids
        if (bit === 0x1) stats.skin = r.ubyte();
        else if (bit <= 0x4) stats[STAT_KEYS[bit]] = r.int();
        else if (bit < 0x20) stats[STAT_KEYS[bit]] = r.ubyte();
        else if (bit === 0x8000) {
          // Evan (22xx, 2001): SP per job level, read by the job as it stands after this packet's own job change
          if (Math.floor(this.job / 100) === 22 || this.job === 2001) {
            stats.spTable = []; stats.sp = 0;
            for (let n = r.ubyte(); n > 0; n--) stats.spTable.push([r.ubyte(), r.ubyte()]);
          } else stats.sp = r.short();
        }
        else if (bit < 0xffff) { stats[STAT_KEYS[bit]] = r.short(); if (bit === 0x20) this.job = stats.job; }
        else if (bit === 0x20000) stats.fame = r.short();
        else stats[STAT_KEYS[bit]] = r.int();
      }
      this.emit('stats', stats, enable);
      if (mask & 0x180008 && r.available) this.emit('moveElement', r.ubyte());
    });
    on(S.SHOW_STATUS_INFO, (r) => {
      const mode = r.ubyte();
      if (mode === 1) { // quest record: status 0 forfeit/removed, 1 started (+progress), 2 completed (+time)
        const id = r.ushort(), status = r.ubyte();
        const data = status === 1 ? r.string() : status === 2 ? r.long() : undefined;
        this.emit('quest', id, status, data);
      } else if (mode === 0x0A) { const id = r.ushort(); this.emit('questEx', id, r.string()); }
      else if (mode === 9) this.emit('notice', { type: 5, msg: r.string() });
      else if (mode === 3) {
        // EXP: white, amount, in chat (a quest's: a grey log line), then the bonuses shown with a monster's
        // the every-3rd-monster bonus % comes with the hours hunted when it is on; in chat, the Spirit Week bonus %
        // and, when that is on, how many quests still get event EXP
        const white = r.bool(), amount = r.int(), inChat = r.bool(), b = {};
        try {
          b.event = r.int(); b.third = r.ubyte(); r.ubyte(); b.wedding = r.int();
          if (b.third > 0) b.hours = r.ubyte();
          if (inChat) { b.spirit = r.ubyte(); if (b.spirit) b.quests = r.ubyte(); }
          b.partyRate = r.ubyte(); b.party = r.int(); b.equip = r.int(); b.cafe = r.int(); b.rainbow = r.int();
        } catch { /* a shorter form: the amount alone */ }
        this.emit('status', { type: 'exp', amount, white, inChat, bonus: b });
      }
      else if (mode === 0) {
        const sub = r.ubyte();
        if (sub === 1) {
          const lost = r.ubyte(), amount = r.int(), bonus = r.available >= 2 ? r.short() : 0;
          this.emit('status', { type: 'meso', amount, lost: !!lost, bonus });
        } else if (sub === 0) { const id = r.int(), qty = r.int(); this.emit('status', { type: 'item', id, qty, pickup: true }); }
        else if (sub === 2) this.emit('status', { type: 'item', id: r.int(), qty: 1, pickup: true });
        else if (sub === 0xFE) this.emit('status', { type: 'text', text: 'This item is unavailable for the pick-up.' });
        else if (sub === 0xFD) this.emit('status', { type: 'text', text: 'You cannot acquire any items.' });
        else this.emit('status', { type: 'text', text: "You can't get anymore items." });
      } else if (mode === 4) this.emit('status', { type: 'fame', amount: r.int() });
      else if (mode === 5) this.emit('status', { type: 'meso', amount: r.int(), inChat: true });
      else if (mode === 6) this.emit('status', { type: 'gp', amount: r.int() });
      else if (mode === 7) this.emit('status', { type: 'itemMsg', id: r.int() });
      else if (mode === 2) this.emit('status', { type: 'expired', ids: [r.int()], cash: true });
      else if (mode === 8 || mode === 0x0B || mode === 0x0D) {
        const ids = [];
        for (let n = r.ubyte(); n > 0; n--) ids.push(r.int());
        this.emit('status', { type: mode === 8 ? 'expired' : mode === 0x0B ? 'sealExpired' : 'timeLimit', ids });
      } else if (mode === 0x0C) { for (let n = r.ubyte(); n > 0; n--) this.emit('notice', { type: 5, msg: r.string() }); }
    });
    // the Maker's answer: result; when 0 or 1 the kind and what was gained and lost (items, gems, Stimulator, mesos)
    on(S.MAKER_RESULT, (r) => {
      const d = { result: r.int(), lost: [], gems: [], gained: [] }, pairs = (out) => { for (let n = r.int(); n > 0; n--) out.push({ id: r.int(), count: r.int() }); };
      if (d.result === 0 || d.result === 1) {
        d.type = r.int();
        if (d.type === 1 || d.type === 2) {
          if (!r.byte()) d.made = { id: r.int(), count: r.int() };
          pairs(d.lost);
          for (let n = r.int(); n > 0; n--) d.gems.push(r.int());
          if (r.byte()) d.catalyst = r.int();
          d.meso = r.int();
        } else if (d.type === 3) { d.made = { id: r.int(), count: 1 }; d.leftover = r.int(); }
        else if (d.type === 4) { d.equip = r.int(); pairs(d.gained); d.meso = r.int(); }
      }
      this.emit('makerOutcome', d);
    });
    // your account's gender (only 0 may propose)
    on(S.SET_GENDER, (r) => this.emit('accountGender', r.ubyte()));
    // SKILL_LEARN_ITEM_RESULT: whose book it was, skill (0) or mastery (1) book, the skill and its new max level,
    // whether it could be used, whether it worked
    // INVENTORY_GROW: an inventory's new slot count; GATHER_ITEM_RESULT / SORT_ITEM_RESULT: which inventory is done
    on(S.INVENTORY_GROW, (r) => { const type = r.ubyte(); this.emit('inventoryGrow', type, r.ubyte()); });
    on(S.GATHER_ITEM_RESULT, (r) => { r.ubyte(); this.emit('sortResult', r.ubyte(), 1); });
    on(S.SORT_ITEM_RESULT, (r) => { r.ubyte(); this.emit('sortResult', r.ubyte(), 0); });
    on(S.SKILL_LEARN_ITEM_RESULT, (r) => {
      const id = r.int(), mastery = r.bool(), skill = r.int(), maxLevel = r.int(), canUse = r.bool(), success = r.bool();
      this.emit('skillBookResult', { id, mastery, skill, maxLevel, canUse, success });
    });
    // FAME_RESPONSE (On_FAME_RESPONSE): 0 you raised (1) / dropped someone's fame, then their new fame as an int the
    // window keeps as a short; 5 someone raised / dropped yours; 1-4 errors; anything else "unexpected error"
    on(S.FAME_RESPONSE, (r) => {
      const mode = r.ubyte();
      if (mode === 0) { const name = r.string(); const up = r.ubyte() === 1; const fame = (r.int() << 16) >> 16; this.emit('fame', { mode, name, up, fame }); }
      else if (mode === 5) { const name = r.string(); this.emit('fame', { mode, name, up: r.ubyte() === 1 }); }
      else this.emit('fame', { mode });
    });
    on(S.KEYMAP, (r) => {
      if (r.ubyte() !== 0) return;
      const km = {};
      for (let k = 0; k < 90; k++) { const type = r.ubyte(), action = r.int(); if (type) km[k] = { type, action }; }
      this.emit('keymap', km);
    });
    // the quick slots' eight keys, or none for the defaults
    on(S.QUICKSLOT_INIT, (r) => {
      const keys = r.bool() ? Array.from({ length: 8 }, () => r.int()) : null;
      this.emit('quickslots', keys);
    });
    on(S.UPDATE_SKILLS, (r) => {
      if (r.ubyte()) this.emit('exclusiveAnswered');   // flagged as the answer to a request
      const list = [];
      for (let n = r.short(); n > 0; n--) list.push({ id: r.int(), level: r.int(), master: r.int(), expiration: r.long() });
      this.emit('skills', list);
      if (r.available) this.emit('moveElement', r.ubyte());
    });
    on(S.COOLDOWN, (r) => this.emit('cooldown', r.int(), r.short()));
    // GIVE_BUFF: two 64-bit masks, then (short value, int source, int duration) per set bit
    const HB_HP = 0x200000000000n, HB_MP = 0x400000000000n;
 // BuffStat.HYPERBODYHP / HYPERBODYMP
    const SHARP_EYES = 0x20n;
   // BuffStat.SHARP_EYES
    const SPEED = 0x8000000000n, JUMP = 0x10000000000n, BOOSTER = 0x80000000000n;
   // BuffStat.SPEED / JUMP / BOOSTER
    const WATK = 0x100000000n, WDEF = 0x200000000n, MATK = 0x400000000n, MDEF = 0x800000000n, HANDS = 0x4000000000n, AVOID = 0x2000000000n, ACC = 0x1000000000n, MAPLE_WARRIOR = 0x8n, COMBO = 0x20000000000000n, STANCE = 0x10n;
   // BuffStat.WATK / ACC / MAPLE_WARRIOR / COMBO / STANCE
    const RIDING = 0x20000000000000n;
   // BuffStat.MONSTER_RIDING, in the first mask
    const INVINCIBLE = 0x800000000000n;
   // BuffStat.INVINCIBLE (Invincible's x%: physical damage taken less that)
    const DOJO_POWER = 0x8000000n, DOJO_INVINCIBLE = 0x10000000n;
   // BuffStat.BERSERK_FURY / DIVINE_BODY
    const HOMING = 0x80000000000000n;
   // Homing Beacon, in the first mask
    const popcount = (big) => { let n = 0; for (let v = big; v; v &= v - 1n) n++; return n; };
    on(S.GIVE_BUFF, (r) => {
      const m1 = r.long(), m2 = r.long();
      const n = popcount(BigInt.asUintN(64, m1)) + popcount(BigInt.asUintN(64, m2));
      if (!n) return;
      // after the plain stats (10 bytes each), two bytes, the two-state stats (TWO_STATE_SIZES) and a short delay; then,
      // for a buff that changes how you move, a byte for the next movement packet
      const two = BigInt.asUintN(64, m1) & TWO_STATE;
      let tail = r.pos + (n - popcount(two)) * 10 + 4;
      TWO_STATE_SIZES.forEach((size, k) => { if (two & (1n << BigInt(50 + k))) tail += size; });
      if (movesBuff(m1, m2) && r.v.byteLength > tail) this.emit('moveElement', r.v.getUint8(tail));
      // Monster Riding (first mask): short 0, then the mount's item id where the source goes and the skill (Monster
      // Rider, Battleship...) where the duration goes; it lasts until cancelled
      // A refresh of a ride already on (another buff ending) comes as a plain buff: the skill, then the time left
      // Homing Beacon / Bullseye (two-state, first long bit 55): two bytes, then its value, the skill, a time (byte +
      // int) and the monster it marks
      if (BigInt.asUintN(64, m1) & HOMING && r.available >= 19) {
        r.skip(2); r.int(); const skill = r.int(); r.skip(5);
        this.emit('homingBeacon', skill, r.int());
        return;
      }
      if (BigInt.asUintN(64, m1) & RIDING) {
        // (after any plain stats riding brings, the Battleship's: 10 bytes each) the two bytes, then the vehicle and skill
        r.skip((n - popcount(two)) * 10);
        r.short(); const a = r.int(), b = r.int(), k = Math.floor(a / 10000);
        if (k === 190 || k === 193) this.emit('buff', { m1, m2, source: b, duration: 2 ** 31, mount: a });
        else this.emit('buff', { m1, m2, source: a, duration: 2 ** 31 });
        return;
      }
      const start = r.pos;
      // Energy Charge (first mask): its bar, the value (10000 and over: charged)
      // (the two bytes, then its value as an int, then its reason, time and term)
      if (BigInt.asUintN(64, m1) & 0x4000000000000n && r.available >= 6) {
        r.skip(2);
        const value = r.int(), reason = r.available >= 4 ? r.int() : 0;
        if (r.available >= 5) r.skip(5);   // its time: a byte and an int
        this.emit('energyCharge', value, reason, r.available >= 2 ? r.short() : 0);
        return;
      }
      // giveBuff: per stat (short value, int source, int duration ms)
      r.pos = start + 2;
      const normal = { source: r.int(), duration: r.int() };
      // a monster's curse (giveDebuff): the source is its mob skill (low 16 bits 100-200) and level (high 16 bits)
      const mobSkill = normal.source & 0xffff, mobLevel = normal.source >>> 16;
      if (normal.source > 0 && mobSkill >= 100 && mobSkill <= 200 && mobLevel > 0 && mobLevel < 256) {
        r.pos = start;
        this.emit('disease', { m1, m2, skill: mobSkill, level: mobLevel, value: r.short(), duration: normal.duration });
        return;
      }
      // givePirateBuff (Dash, Speed Infusion): short 0, then (int value, int source, 5|10 skip, short seconds); one too
      // short for that (a buff of one plain stat: Iron Body, a booster, Magic Guard...) is a plain one
      r.pos = start + 6;
      const pSource = r.int();
      const infusion = [5121009, 15111005, 5221010].includes(pSource);
      r.pos = start + 10 + (infusion ? 10 : 5);
      const pirate = r.available >= 2 ? { source: pSource, duration: r.short() * 1000 } : null;
      // Speed Infusion's value is negative, so it can't be told from an item's source: go by the skill instead
      const known = (id) => id < 0 || this.h.knowsSkill?.(id);
      const pick = pirate && (infusion || [5001005, 15001003].includes(pSource) || (!known(normal.source) && known(pirate.source))) ? pirate : normal;
      // Hyper Body: HYPERBODYHP then HYPERBODYMP (second mask), each a percentage, in that order
      const b = { m1, m2, source: pick.source, duration: pick.duration };
      const hbHp = BigInt.asUintN(64, m2) & HB_HP, hbMp = BigInt.asUintN(64, m2) & HB_MP;
      if (pick === normal && (hbHp || hbMp)) {
        r.pos = start;
        const values = Array.from({ length: n }, () => { const v = r.short(); r.int(); r.int(); return v; });
        const at = popcount((BigInt.asUintN(64, m2) >> 32n) & 0x1fffn);   // (a made buff may give plain stats before them)
        if (hbHp) b.hbHp = values[at];
        if (hbMp) b.hbMp = values[at + (hbHp ? 1 : 0)];
      }
      // Speed / Jump (Haste, Nimble Feet, speed potions...), weapon attack and accuracy: the values come in mask-bit
      // order, so each one's place is the number of set bits below it (all live in the second mask)
      const mask = BigInt.asUintN(64, m2);
      if (pick === normal && (mask & (SPEED | JUMP | WATK | ACC | WDEF | MATK | MDEF | AVOID | HANDS | BOOSTER | INVINCIBLE))) {
        r.pos = start;
        const values = Array.from({ length: n }, () => { const v = r.short(); r.int(); r.int(); return v; });
        // (these are all client bits 0-31, the mask's high half, which the client reads first: a stat's place is the
        // number set below it there; the low half, Concentrate's, Morph's and the like, comes after)
        const at = (bit) => popcount((mask >> 32n) & ((bit >> 32n) - 1n));
        if (mask & SPEED) b.speed = values[at(SPEED)];
        if (mask & JUMP) b.jump = values[at(JUMP)];
        if (mask & WATK) b.watk = values[at(WATK)];
        if (mask & ACC) b.acc = values[at(ACC)];
        if (mask & WDEF) b.wdef = values[at(WDEF)];
        if (mask & MATK) b.matk = values[at(MATK)];
        if (mask & MDEF) b.mdef = values[at(MDEF)];
        if (mask & HANDS) b.hands = values[at(HANDS)];
        if (mask & AVOID) b.avoid = values[at(AVOID)];
        if (mask & INVINCIBLE) b.invincible = values[at(INVINCIBLE)];
        if (mask & BOOSTER) b.booster = values[at(BOOSTER)];   // -1 to -4: that much faster
      }
      // Speed Infusion: its value comes first, as an int
      if (pick === pirate && infusion) { r.pos = start + 2; b.infusion = r.int(); }
      // Dash: its two-state values are the speed and jump it gives (the Stat window counts them)
      if (two & (3n << 51n)) {
        r.pos = start + (n - popcount(two)) * 10 + 2;
        TWO_STATE_NAMES.forEach((name, k) => {
          if (!(two & (1n << BigInt(50 + k))) || r.available < TWO_STATE_SIZES[k]) return;
          const at = r.pos, value = r.int();
          if (name === 'dashSpeed' || name === 'dashJump') b[name] = value;
          r.pos = at + TWO_STATE_SIZES[k];
        });
      }
      // the stats after those (the mask's low half, in bit order): a stat's value, or null when the buff doesn't give it
      const late = (bit) => {
        if (pick !== normal || !(mask & bit)) return null;
        r.pos = start + 10 * (popcount(mask >> 32n) + popcount(mask & (bit - 1n)));
        return r.short();
      };
      // Maple Warrior: its one stat is the % added to STR, DEX, INT and LUK
      if (mask & MAPLE_WARRIOR) b.mapleWarrior = late(MAPLE_WARRIOR) ?? undefined;
      // a morph (second mask 0x2): the last stat (the one before last with GHOST_MORPH 0x20000), and its source
      if (pick === normal && mask & 0x2n) {
        r.pos = start;
        const groups = Array.from({ length: n }, () => ({ v: r.short(), src: r.int(), t: r.int() })), g = groups[n - 1 - (mask & 0x20000n ? 1 : 0)];
        if (g) { b.morph = g.v; b.morphSource = g.src; }
      }
      // Combo Attack: its one stat is 1 + the orbs you hold, sent again each time one is gained or spent
      if (pick === normal && n === 1 && mask === COMBO) { r.pos = start; b.combo = r.short(); }
      // a morph: its value is the morph's id (values run in stat order: the second mask's high half first)
      if (pick === normal && mask & 0x2n) {
        r.pos = start;
        const values = Array.from({ length: n }, () => { const v = r.short(); r.int(); r.int(); return v; });
        b.morph = values[popcount(mask >> 32n) + popcount(mask & 0x1n)];
      }
      // Ghost (second mask 0x20000): read right after a morph; its value is 1 for a ghost, 2 for the spaceship
      if (pick === normal && mask & 0x20000n) {
        r.pos = start;
        const values = Array.from({ length: n }, () => { const v = r.short(); r.int(); r.int(); return v; });
        b.ghost = values[popcount(mask >> 32n) + popcount(mask & 0x3n)] || 0;
      }
      // Infinity (0x200): on, and Concentrate (0x2000): its value, the % taken off what a skill costs in MP
      if (pick === normal && mask & 0x200n) b.infinity = true;
      if (pick === normal && mask & 0x2000n) {
        r.pos = start;
        const values = Array.from({ length: n }, () => { const v = r.short(); r.int(); r.int(); return v; });
        b.concentrate = values[popcount(mask >> 32n) + popcount(mask & 0x1fffn)] || 0;
      }
      // Shadow Stars: its one stat picks the star it throws (the item 2069999 above it)
      if (pick === normal && n === 1 && mask === 0x100n) { r.pos = start; b.shadowStars = r.short(); }
      // Power Stance / Freeze Standing: its one stat is the % chance not to be knocked back
      if (mask & STANCE) b.stance = late(STANCE) ?? undefined;
      // the Dojo's Power Explosion (its % of your damage) and Invincibility (on)
      if (mask & DOJO_POWER) b.dojoPower = late(DOJO_POWER) ?? undefined;
      if (mask & DOJO_INVINCIBLE) b.dojoInvincible = !!late(DOJO_INVINCIBLE);
      // Sharp Eyes' one stat is (critical rate << 8 | critical damage)
      const eyes = late(SHARP_EYES);
      if (eyes !== null) b.sharpEyes = { rate: eyes >> 8, dmg: eyes & 0xff };
      this.emit('buff', b);
    });
    on(S.CANCEL_BUFF, (r) => {
      const m1 = r.long(), m2 = r.long();
      if (BigInt.asUintN(64, m1) & 0x80000000000000n) this.emit('homingBeacon', 0, 0);
      this.emit('cancelBuff', m1, m2);
      if (movesBuff(m1, m2) && r.available) this.emit('moveElement', r.ubyte());
    });
    // monster book: a card gained (not full, card id, its count now) and the cover set
    on(S.MONSTER_BOOK_SET_CARD, (r) => { const fresh = r.bool(); this.emit('bookCard', r.int(), r.int(), fresh); });
    on(S.MONSTER_BOOK_SET_COVER, (r) => this.emit('bookCover', r.int()));
    // MACRO_SYS_DATA_INIT: the saved skill macros, in order: name, shout, three skill ids
    on(S.MACRO_SYS_DATA_INIT, (r) => this.emit('macros', Array.from({ length: r.ubyte() }, () => ({ name: r.string(), shout: r.bool(), skills: [r.int(), r.int(), r.int()] }))));
    // your own effects; 2 = a party member's buff (Bless, Haste, Holy Symbol...) reached you
    // and 0x0a = HP you recovered (a blue number over you)
    // PLAYER_HINT: text, width, seconds, then 1 (over your head) or 0 with a map point
    on(S.PLAYER_HINT, (r) => {
      const text = r.string(), width = r.ushort(), seconds = r.ushort(), onAvatar = r.ubyte() !== 0;
      const at = !onAvatar && r.available >= 8 ? { x: r.int(), y: r.int() } : null;
      this.emit('hint', text, width, seconds, at);
    });
    on(S.SHOW_ITEM_GAIN_INCHAT, (r) => {
      const type = r.ubyte();
      if (type === 2 && r.available >= 4) this.emit('affected', null, r.int());
      else if (type === 5 && r.available >= 4) this.emit('skillSpecial', null, r.int());
      else if (type === 1 && r.available >= 6) {
        // a skill of yours went off (MP Eater, a dying monster's buff): its pose; Berserk: whether its aura is on
        const skill = r.int(); r.ubyte(); const level = r.ubyte();
        if (skill === 1320006) { if (r.available) this.emit('berserk', null, r.ubyte() !== 0); } else this.emit('skillPose', null, skill, level);
      }
      else if (type === 0x0a && r.available >= 1) this.emit('healNumber', null, r.ubyte());
      else if (type === 4 && r.available >= 2) { const e = r.ubyte(); this.emit('petEffect', null, r.ubyte(), e); }
      else if (type === 9) this.emit('questClearEffect');
      else if (type === 7) this.emit('portalSound');
      else if (type === 0x0f) this.emit('foreignEffect', null, 0x0f);   // an item of yours levelled up
      else if (type === 0x0d) this.emit('foreignEffect', null, 0x0d);   // you got a monster card
      else if (type === 0x10 && r.available >= 4) this.emit('makerResult', null, r.int());
      else if (type === 0x15 && r.available >= 1) this.emit('wheelsLeft', r.ubyte());   // a Wheel of Destiny revived you
      // 0x17: a picture on your character, e.g. a tutorial hint (UI/tutorial.img/<n>)
      else if (type === 0x17 && r.available >= 2) this.emit('avatarPicture', r.string());
      // 0x12: a scene (Effect/Direction*.img/...) played over the screen
      else if (type === 0x12 && r.available >= 2) this.emit('direction', r.string());
      // 3: a quest's effect (0 items: message + Effect/Quest.img id) or the items it gave / took
      else if (type === 3 && r.available >= 1) {
        const n = r.ubyte();
        if (n === 0) { const msg = r.string(); this.emit('questEffect', msg, r.available >= 4 ? r.int() : -1); }
        else this.emit('questItems', Array.from({ length: n }, () => ({ id: r.int(), qty: r.int() })));
      }
    });
    // a mount's level, exp and tiredness (its rider, then a byte: it just levelled up)
    on(S.SET_TAMING_MOB_INFO, (r) => this.emit('mountInfo', r.int(), r.int(), r.int(), r.int(), r.ubyte() === 1));
    on(S.INVENTORY_OPERATION, (r) => {
      const tick = r.bool(); const n = r.ubyte(); const ops = [];
      if (tick) this.emit('exclusiveAnswered');
      let equipMoved = false;
      for (let i = 0; i < n; i++) {
        const mode = r.ubyte(), inv = r.ubyte(), pos = r.short();
        const op = { mode, inv, pos };
        if (mode === 0) op.item = readItem(r, false);
        else if (mode === 1) op.quantity = r.short();
        else if (mode === 2) op.to = r.short();
        else if (mode === 4) op.exp = r.int();
        if (inv === 1 && ((mode === 2 && (pos < 0 || op.to < 0)) || (mode === 3 && pos < 0))) equipMoved = true;
        ops.push(op);
      }
      this.emit('inventory', ops, tick);
      // something worn changed: a byte for the next movement packet
      if (equipMoved && r.available) this.emit('moveElement', r.ubyte());
    });
    // an Aran's combo count
    on(S.SHOW_COMBO, (r) => this.emit('aranCombo', r.int()));
  }
  /** changes: [{key, type, action}] (type 0 clears the key) */
  changeKeymap(changes) {
    const w = new PacketWriter(C.CHANGE_KEYMAP).int(0).int(changes.length);
    for (const c of changes) w.int(c.key).byte(c.type).int(c.action);
    this.send(w);
  }

  /** The quick slots' eight keys (scancodes). */
  changeQuickslots(keys) {
    const w = new PacketWriter(C.CHANGE_QUICKSLOT);
    for (const k of keys) w.int(k);
    this.send(w);
  }
  /** A flowerpot's window: CLOSE_ITEMUI (item, 1 opened / 0 closed), OPEN_ITEMUI (its quest), USE_ITEMUI (an item dropped on it) */
  closeItemUi(itemId, open) { this.send(new PacketWriter(C.CLOSE_ITEMUI).int(itemId).byte(open)); }
  openItemUi(questId) { this.send(new PacketWriter(C.OPEN_ITEMUI).short(questId)); }
  useItemUi(tab, slot, itemId) { this.send(new PacketWriter(C.USE_ITEMUI).byte(tab).short(slot).int(itemId)); }
  /** A Gold / Silver box: its slot and item */
  useTreasureBox(slot, itemId) { this.send(new PacketWriter(C.USE_TREASURE_BOX).short(slot).int(itemId)); }
  /** MAKER_SKILL: 1 / 2 an item (Stimulator put in, gems), 3 a Monster Crystal (the drop), 4 disassembling (the equip, tab, slot) */
  makerSkill(type, itemId, { catalyst = false, gems = [], tab = 1, slot = 0 } = {}) {
    const w = new PacketWriter(C.MAKER_SKILL).int(type).int(itemId);
    if (type === 1 || type === 2) { w.byte(catalyst ? 1 : 0).int(gems.length); for (const g of gems) w.int(g); }
    else if (type === 4) w.int(tab).int(slot);
    this.send(w);
  }
  /** AUTO_DISTRIBUTE_AP: [[stat mask, amount], ...] */
  autoDistributeAp(pairs) { const w = new PacketWriter(C.AUTO_DISTRIBUTE_AP).int(Date.now() | 0).int(pairs.length); for (const [m, n] of pairs) w.int(m).int(n); this.send(w); }
  distributeAp(stat) { this.send(new PacketWriter(C.DISTRIBUTE_AP).int(Date.now() | 0).int(stat)); }
  distributeSp(skillId) { this.send(new PacketWriter(C.DISTRIBUTE_SP).int(Date.now() | 0).int(skillId)); }
  /** USE_RETURN_SCROLL / USE_SKILL_BOOK: tick, the item's slot, its id. */
  useReturnScroll(slot, itemId) { this.send(new PacketWriter(C.USE_RETURN_SCROLL).int(Date.now() | 0).short(slot).int(itemId)); }
  /** ITEM_SORT (gather: stacks merged, gaps closed) / ITEM_SORT2 (sort by item id): tick, the inventory. */
  itemGather(inv) { this.send(new PacketWriter(C.ITEM_SORT).int(Date.now() | 0).byte(inv)); }
  itemSort(inv) { this.send(new PacketWriter(C.ITEM_SORT2).int(Date.now() | 0).byte(inv)); }
  /** USE_SUMMON_BAG / USE_MOUNT_FOOD / SCRIPTED_ITEM: tick, slot, item; USE_ITEM_REWARD: slot, item (no tick). */
  useSummonBag(slot, itemId) { this.send(new PacketWriter(C.USE_SUMMON_BAG).int(Date.now() | 0).short(slot).int(itemId)); }
  /** A catch item (227xxxx) on a monster: the time, its slot, the item and the monster. */
  useCatchItem(slot, itemId, oid) { this.send(new PacketWriter(C.USE_CATCH_ITEM).int(Date.now() | 0).short(slot).int(itemId).int(oid)); }
  useMountFood(slot, itemId) { this.send(new PacketWriter(C.USE_MOUNT_FOOD).int(Date.now() | 0).short(slot).int(itemId)); }
  useScriptedItem(slot, itemId) { this.send(new PacketWriter(C.SCRIPTED_ITEM).int(Date.now() | 0).short(slot).int(itemId)); }
  /** A Writ of Solomon (237xxxx): the time, its slot and the item. */
  useSolomonItem(slot, itemId) { this.send(new PacketWriter(C.USE_SOLOMON_ITEM).int(Date.now() | 0).short(slot).int(itemId)); }
  /** Charge the EXP stored from Writs of Solomon: the time. */
  useGachaExp() { this.send(new PacketWriter(C.USE_GACHA_EXP).int(Date.now() | 0)); }
  useItemReward(slot, itemId) { this.send(new PacketWriter(C.USE_ITEM_REWARD).short(slot).int(itemId)); }
  useSkillBook(slot, itemId) { this.send(new PacketWriter(C.USE_SKILL_BOOK).int(Date.now() | 0).short(slot).int(itemId)); }
  useItem(slot, itemId) { this.send(new PacketWriter(C.USE_ITEM).int(Date.now() | 0).short(slot).int(itemId)); }
  /** MONSTER_BOOK_COVER: a card you own as the book's cover (0 releases it). */
  bookCover(cardId) { this.send(new PacketWriter(C.MONSTER_BOOK_COVER).int(cardId)); }
  /** SKILL_MACRO: all five macros (empty ones too, so each keeps its place). */
  skillMacros(list) {
    const w = new PacketWriter(C.SKILL_MACRO).byte(list.length);
    for (const m of list) w.string(m.name || '').byte(m.shout ? 1 : 0).int(m.skills[0] || 0).int(m.skills[1] || 0).int(m.skills[2] || 0);
    this.send(w);
  }
  /** USE_UPGRADE_SCROLL: the scroll's USE slot, the equip's slot (negative = worn), 2 with a White Scroll (else 1), Legendary Spirit */
  useScroll(scrollSlot, equipSlot, white, legendary) { this.send(new PacketWriter(C.USE_UPGRADE_SCROLL).int(Date.now() | 0).short(scrollSlot).short(equipSlot).short(white ? 2 : 1).byte(legendary ? 1 : 0)); }
  moveItem(inv, from, to, qty = 1) { this.send(new PacketWriter(C.ITEM_MOVE).int(Date.now() | 0).byte(inv).short(from).short(to).short(qty)); }
  dropMeso(v) { this.send(new PacketWriter(C.MESO_DROP).int(Date.now() | 0).int(v)); }
}
