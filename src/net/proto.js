/**
 * Decoders for the game server's composite structures (tools/PacketCreator.java).
 * Each function mirrors the writer of the same name on the server.
 */
import { known } from '../data/locale.js';
import { hasRechargeBlock } from '../items/recharge.js';

const named = (name) => { known(name); return name; };

export function readCharStats(r) {
  const s = {
    id: r.int(), name: named(r.paddedString(13)), gender: r.ubyte(), skin: r.ubyte(), face: r.int(), hair: r.int(),
  };
  s.pets = [r.long(), r.long(), r.long()];
  s.level = r.ubyte(); s.job = r.short();
  s.str = r.short(); s.dex = r.short(); s.int = r.short(); s.luk = r.short();
  s.hp = r.short(); s.maxHp = r.short(); s.mp = r.short(); s.maxMp = r.short();
  s.ap = r.short();
  if (hasSpTable(s.job)) {
    const n = r.ubyte(); s.spTable = [];
    for (let i = 0; i < n; i++) s.spTable.push([r.ubyte(), r.ubyte()]);
    s.sp = 0;
  } else s.sp = r.short();
  s.exp = r.int(); s.fame = r.short(); s.gachaExp = r.int();
  s.mapId = r.int(); s.spawnPoint = r.ubyte();
  r.int();
  return s;
}

/** Evan jobs (2001, 2200-2218) send per-job SP. */
export const hasSpTable = (job) => job === 2001 || (job >= 2200 && job <= 2218);

export function readCharLook(r) {
  const look = { gender: r.ubyte(), skin: r.ubyte(), face: r.int(), mega: !r.bool(), hair: r.int(), equips: {}, masked: {} };
  for (let slot = r.ubyte(); slot !== 0xff; slot = r.ubyte()) look.equips[slot] = r.int();
  for (let slot = r.ubyte(); slot !== 0xff; slot = r.ubyte()) look.masked[slot] = r.int();
  look.cashWeapon = r.int();
  look.pets = [r.int(), r.int(), r.int()];
  return look;
}

/** An avatar look, as readCharLook reads it. */
export function writeCharLook(w, look) {
  w.byte(look.gender).byte(look.skin).int(look.face).byte(look.mega ? 0 : 1).int(look.hair);
  for (const [slot, id] of Object.entries(look.equips || {})) w.byte(Number(slot)).int(id);
  w.byte(0xff);
  for (const [slot, id] of Object.entries(look.masked || {})) w.byte(Number(slot)).int(id);
  w.byte(0xff).int(look.cashWeapon || 0);
  for (let i = 0; i < 3; i++) w.int(look.pets?.[i] || 0);
}

/** Item ids to render: the visible slots (not the pet's equip, 14), and the cash weapon drawn over the weapon. */
export function lookEquipIds(look) {
  const ids = Object.entries(look.equips).filter(([s]) => Number(s) !== 14 && !(Number(s) >= 21 && Number(s) <= 48)).map(([, id]) => id);   // not what pets wear
  if (look.cashWeapon) ids.push(look.cashWeapon);
  return ids;
}

/**
 * The rings a character wears, as the map sees them: a couple and a friendship ring (its serial, its partner ring's
 * serial, the item) and a wedding ring (whose, the spouse's id - both 0 when you are the spouse - and the item).
 */
export function readRingLook(r) {
  const pair = () => (r.ubyte() ? { ring: r.long(), partner: r.long(), item: r.int() } : null);
  const couple = pair(), friend = pair();
  return { couple, friend, marriage: r.ubyte() ? { id: r.int(), partner: r.int(), item: r.int() } : null };
}

/** family: in a family (its delete warning says so; a plain Cosmic server always sends 0). View All entries have no such byte. */
export function readCharEntry(r, viewAll = false) {
  const stats = readCharStats(r);
  const look = readCharLook(r);
  const family = viewAll ? false : r.ubyte() !== 0;
  const ranked = r.ubyte();
  const rank = ranked ? { world: r.int(), worldMove: r.int(), job: r.int(), jobMove: r.int() } : null;
  return { stats, look, rank, family };
}

/**
 * An item as the game writes it when it sends one back (the MTS listing forms), without a position: the mirror of
 * readItem. Fields Voyage doesn't keep go out as 0.
 */
export function writeItemSlot(w, item) {
  const type = item.type ?? (Math.floor(item.id / 1000000) === 1 ? 1 : 2);
  w.byte(type).int(item.id).bool(!!item.cash);
  if (item.cash) w.long(item.cashId ?? 0);
  w.long(item.expiration ?? 150842304000000000n);
  if (type === 1) {
    w.byte(item.slots ?? 0).byte(item.level ?? 0);
    for (const k of ['str', 'dex', 'int', 'luk', 'hp', 'mp', 'watk', 'matk', 'wdef', 'mdef', 'acc', 'avoid', 'hands', 'speed', 'jump']) w.short(item[k] ?? 0);
    w.string(item.owner ?? '').short(item.flag ?? 0);
    w.byte(0).byte(item.itemLevel ?? 0).int(item.itemExp ?? 0).int(item.vicious ?? 0);
    if (!item.cash) w.long(150842304000000000n);
    w.long(150842304000000000n).int(0);
  } else {
    w.short(item.quantity ?? 1).string(item.owner ?? '').short(item.flag ?? 0);
    if (hasRechargeBlock(item.id)) w.zero(8);
  }
  return w;
}
export function readItem(r, withPosition = true, equipSlotShort = false) {
  const item = {};
  if (withPosition) item.pos = equipSlotShort ? r.short() : r.byte();
  item.type = r.ubyte();
  item.id = r.int();
  item.cash = r.bool();
  if (item.cash) item.cashId = r.long();
  item.expiration = r.long();
  if (item.type === 3) { // pet
    item.pet = { name: r.paddedString(13), level: r.ubyte(), closeness: r.short(), fullness: r.ubyte(), dead: r.long() };
    item.pet.attribute = r.short(); item.pet.skill = r.ushort(); item.pet.life = r.int(); item.pet.attr2 = r.short();   // bit 0: Scissors of Karma used
    return item;
  }
  if (item.type !== 1) {
    item.quantity = r.short(); item.owner = r.string(); item.flag = r.short();
    if (hasRechargeBlock(item.id)) r.skip(8);
    return item;
  }
  const e = item;
  e.slots = r.ubyte(); e.level = r.ubyte();
  for (const k of ['str', 'dex', 'int', 'luk', 'hp', 'mp', 'watk', 'matk', 'wdef', 'mdef', 'acc', 'avoid', 'hands', 'speed', 'jump']) e[k] = r.short();
  e.owner = r.string(); e.flag = r.short();
  if (e.cash) r.skip(10);
  else { r.ubyte(); e.itemLevel = r.ubyte(); e.itemExp = r.int(); e.vicious = r.int(); r.long(); }
  r.long(); r.int();
  return e;
}

export const INV = { EQUIPPED: -1, EQUIP: 1, USE: 2, SETUP: 3, ETC: 4, CASH: 5 };

function readInventory(r) {
  const inv = { limits: [], equipped: {}, 1: {}, 2: {}, 3: {}, 4: {}, 5: {} };
  for (let i = 1; i <= 5; i++) inv.limits[i] = r.ubyte();
  r.long();
  const readList = (target, posShort, negate) => {
    for (;;) {
      const pos = posShort ? r.short() : r.ubyte();
      if (pos === 0) return;
      r.pos -= posShort ? 2 : 1;
      const it = readItem(r, true, posShort);
      target[negate ? -it.pos : it.pos] = it;
    }
  };
  readList(inv.equipped, true, true);            // normal equipped  (-1..-99)
  const cash = {}; readList(cash, true, true);    // cash equipped (sent as pos-100)
  for (const [k, v] of Object.entries(cash)) inv.equipped[Number(k) - 100] = v;
  readList(inv[1], true, false);
  r.int();                                        // the EQUIP list ends with a short + 2 extra zero bytes
  r.pos -= 2;                                     // (readList consumed the short already)
  readList(inv[2], false, false);
  readList(inv[3], false, false);
  readList(inv[4], false, false);
  // CASH list runs to the end of the inventory block with no terminator; the next field
  // (skills) starts with a 0 byte, which readList treats as the end marker.
  readList(inv[5], false, false);
  return inv;
}

function readSkills(r) {
  const skills = {};
  const n = r.short();
  for (let i = 0; i < n; i++) {
    const id = r.int(), level = r.int(); const expiration = r.long();
    const sk = { id, level, expiration };
    if (isFourthJob(id)) sk.master = r.int();
    skills[id] = sk;
  }
  const cooldowns = {};
  const c = r.short();
  for (let i = 0; i < c; i++) cooldowns[r.int()] = r.short();
  return { skills, cooldowns };
}

/**
 * Whether a skill's master level follows it in the skill list, as the client decides it: a job ending in 2 that isn't
 * a first job, and of the Evan's only his 9th and 10th (2217, 2218).
 */
export function isFourthJob(skillId) {
  const job = Math.floor(skillId / 10000);
  if (Math.floor(job / 100) === 22 || job === 2001) return job === 2217 || job === 2218;
  return job % 100 !== 0 && job % 10 === 2;
}

function readQuests(r) {
  const started = {}, completed = {};
  const n = r.short();
  for (let i = 0; i < n; i++) started[r.short()] = r.string();
  const m = r.short();
  for (let i = 0; i < m; i++) completed[r.short()] = r.long();
  return { started, completed };
}

/** addCharacterInfo */
/** A marriage record: id, groom, bride, status (1 engaged, 3 married), the two rings, the two names. */
export function readMarriage(r) {
  const id = r.int(), husbandId = r.int(), wifeId = r.int(), status = r.short(), item = r.int(), wifeRing = r.int();
  return { id, husbandId, wifeId, status, item, wifeRing, husband: r.paddedString(13), wife: r.paddedString(13) };
}
/** A New Year card: id, sender, received flags, times, receiver, message. */
export function readNewYearCard(r) {
  const id = r.int(), senderId = r.int(), sender = r.string(); r.bool(); const sent = r.long();
  const receiverId = r.int(), receiver = r.string(); r.bool(); const received = r.bool(); r.long();
  return { id, senderId, sender, sent, receiverId, receiver, received, message: r.string() };
}

export function readCharacterInfo(r) {
  r.long(); r.ubyte();
  const stats = readCharStats(r);
  const buddyCapacity = r.ubyte();
  const linked = r.bool() ? r.string() : null;
  const meso = r.int();
  const inventory = readInventory(r);           // also consumes the 0 byte that starts the skills block
  const { skills, cooldowns } = readSkills(r);
  const quests = readQuests(r);
  // minigame, rings, teleport rocks, monster book (new year / area info not needed)
  r.short();                                    // minigame
  // rings: couple and friendship ones (partner, the ring's cash serial, the partner's), then a marriage
  const rings = { couple: [], friend: [], marriage: null };
  for (let n = r.short(); n > 0; n--) { const partnerId = r.int(), partner = r.paddedString(13), ring = r.long(); rings.couple.push({ ring, partner, partnerId, partnerRing: r.long() }); }
  for (let n = r.short(); n > 0; n--) { const partnerId = r.int(), partner = r.paddedString(13), ring = r.long(), partnerRing = r.long(); rings.friend.push({ ring, partner, partnerId, partnerRing, item: r.int() }); }
  if (r.short() === 1) {
    rings.marriage = readMarriage(r);
  }
  const rocks = []; for (let i = 0; i < 15; i++) rocks.push(r.int());
  // monster book: the cover card, then each card (item id % 10000) with its count 1-5
  const book = { cover: r.int(), cards: {} };
  r.ubyte();
  for (let n = r.short(); n > 0; n--) { const id = 2380000 + r.short(); book.cards[id] = r.ubyte(); }
  // new-year cards (the game server's encodeNewYearCard), then each quest's ex record (quest id, then its "key=value;..."
  // string), which #j in quest text reads
  const questEx = {}, cards = [];
  try {
    for (let n = r.short(); n > 0; n--) cards.push(readNewYearCard(r));
    for (let n = r.short(); n > 0; n--) { const id = r.ushort(); questEx[id] = r.string(); }
  } catch { /* an older server that stops after the monster book */ }
  return { stats, buddyCapacity, linked, meso, inventory, skills, cooldowns, quests, rocks, book, rings, questEx, cards };
}

/** Movement fragments (AbstractMovementPacketHandler.parseMovement). */
export function readMovement(r) {
  const n = r.ubyte();
  const moves = [];
  for (let i = 0; i < n; i++) {
    const cmd = r.ubyte();
    switch (cmd) {
      case 0: case 5: case 17:
        moves.push({ cmd, x: r.short(), y: r.short(), vx: r.short(), vy: r.short(), fh: r.short(), stance: r.ubyte(), duration: r.short() });
        break;
      case 1: case 2: case 6: case 12: case 13: case 16: case 18: case 19: case 20: case 22:
        moves.push({ cmd, rx: r.short(), ry: r.short(), stance: r.ubyte(), duration: r.short() });
        break;
      case 3: case 4: case 7: case 8: case 9: case 11:   // a jump to a point: where, on which foothold
        moves.push({ cmd, x: r.short(), y: r.short(), fh: r.short(), stance: r.ubyte(), duration: r.short() });
        break;
      case 14: r.skip(9); break;
      case 10: moves.push({ cmd, equip: r.ubyte() }); break;
      case 15:
        moves.push({ cmd, x: r.short(), y: r.short(), vx: r.short(), vy: r.short(), fh: r.short(), ofh: r.short(), stance: r.ubyte(), duration: r.short() });
        break;
      case 21: r.skip(3); break;
      default: return moves; // unknown: stop parsing
    }
  }
  return moves;
}

export function writeMovement(w, moves) {
  w.byte(moves.length);
  for (const m of moves) {
    w.byte(m.cmd);
    switch (m.cmd) {
      case 0: case 5: case 17:
        w.short(m.x).short(m.y).short(m.vx).short(m.vy).short(m.fh).byte(m.stance).short(m.duration); break;
      case 1: case 2: case 6: case 12: case 13: case 16: case 18: case 19: case 20: case 22:
        w.short(m.rx).short(m.ry).byte(m.stance).short(m.duration); break;
      case 3: case 4: case 7: case 8: case 9: case 11:
        w.short(m.x).short(m.y).short(m.fh || 0).byte(m.stance).short(m.duration || 0); break;
      case 15:
        w.short(m.x).short(m.y).short(m.vx).short(m.vy).short(m.fh).short(m.ofh).byte(m.stance).short(m.duration); break;
      case 10: w.byte(m.equip); break;
      default: break;
    }
  }
  return w;
}

/**
 * Character stance byte used in movement packets: (action << 1) | facingLeft.
 * Values follow the v83 client's MoveAction enum.
 */
export const STANCE = { walk: 1, stand: 2, jump: 3, alert: 4, prone: 5, fly: 6, ladder: 7, rope: 8, dead: 9, sit: 10 };
export const stanceByte = (action, facingLeft) => (STANCE[action] << 1) | (facingLeft ? 1 : 0);
export const STANCE_NAMES = Object.fromEntries(Object.entries(STANCE).map(([k, v]) => [v, k]));

// ---- what several of the channel's areas (net/channel/) read the same way

/** Guild emblem: background, its colour, mark, its colour. */
export const readEmblem = (r) => ({ bg: r.short(), bgColor: r.ubyte(), logo: r.short(), logoColor: r.ubyte() });

/** A pet: item id, name, cash SN, position, stance, foothold, Label Ring and Quote Ring on */
export function readPet(r) {
  const id = r.int(), name = r.string().replace(/\t/g, ' '), sn = r.long(), pos = r.pos2(), stance = r.ubyte(), fh = r.short(), nameTag = r.ubyte(), balloon = r.ubyte();
  return { id, name, sn, uid: Number(BigInt.asIntN(32, sn)), x: pos.x, y: pos.y, stance, fh, nameTag, balloon };
}

/** A shop / mini-game sign over a character (addAnnounceBox / updatePlayerShopBoxInfo). 0 = none. */
export function readBox(r) {
  const type = r.ubyte();
  if (!type) return null;
  const box = { type, oid: r.int(), title: r.string() };
  if (type === 4) { r.ubyte(); box.permit = r.ubyte(); box.players = r.ubyte(); box.max = r.ubyte(); r.ubyte(); }
  else { box.locked = r.bool(); box.piece = r.ubyte(); box.players = r.ubyte(); box.max = r.ubyte(); box.playing = r.ubyte() !== 0; }
  return box;
}
export const TWO_STATE_NAMES = ['energyCharged', 'dashSpeed', 'dashJump', 'ride', 'partyBooster', 'guidedBullet', 'undead'];

/** A server time (FILETIME: 100ns ticks since 1601) as milliseconds since 1970. */
export const ftMs = (ft) => Number(BigInt(ft) / 10000n) - 11644473600000;
