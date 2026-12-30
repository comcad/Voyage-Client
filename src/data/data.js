import { pad } from './assets.js';
import { equipPath } from '../characters/character.js';
import { madeJobs } from './jobs.js';

/** constants/game/ExpTable.java: EXP needed to finish level N is EXP[N]. */
export const EXP = [15, 15, 34, 57, 92, 135, 372, 560, 840, 1144, 1242, 1573, 2144, 2800, 3640, 4700, 5893, 7360, 9144, 11120, 13477, 16268, 19320, 22880, 27008, 31477, 36600, 42444, 48720, 55813, 63800, 86784, 98208, 110932, 124432, 139372, 155865, 173280, 192400, 213345, 235372, 259392, 285532, 312928, 342624, 374760, 408336, 445544, 483532, 524160, 567772, 598886, 631704, 666321, 702836, 741351, 781976, 824828, 870028, 917625, 967995, 1021041, 1076994, 1136013, 1198266, 1263930, 1333194, 1406252, 1483314, 1564600, 1650340, 1740778, 1836173, 1936794, 2042930, 2154882, 2272970, 2397528, 2528912, 2667496, 2813674, 2967863, 3130502, 3302053, 3483005, 3673873, 3875201, 4087562, 4311559, 4547832, 4797053, 5059931, 5337215, 5629694, 5938202, 6263614, 6606860, 6968915, 7350811, 7753635, 8178534, 8626718, 9099462, 9598112, 10124088, 10678888, 11264090, 11881362, 12532461, 13219239, 13943653, 14707765, 15513750, 16363902, 17260644, 18206527, 19204245, 20256637, 21366700, 22537594, 23772654, 25075395, 26449526, 27898960, 29427822, 31040466, 32741483, 34535716, 36428273, 38424542, 40530206, 42751262, 45094030, 47565183, 50171755, 52921167, 55821246, 58880250, 62106888, 65510344, 69100311, 72887008, 76881216, 81094306, 85594273, 90225770, 95170142, 100385466, 105886589, 111689174, 117809740, 124265714, 131075474, 138258410, 145834970, 153826726, 162256430, 171148082, 180526997, 190419876, 200854885, 211861732, 223471711, 223471711, 248635353, 262260570, 276632449, 291791906, 307782102, 324648562, 342439302, 361204976, 380999008, 401877754, 423900654, 447130410, 471633156, 497478653, 524740482, 553496261, 583827855, 615821622, 649568646, 685165008, 722712050, 762316670, 804091623, 848155844, 894634784, 943660770, 995373379, 1049919840, 1107455447, 1168144006, 1232158297, 1299680571, 1370903066, 1446028554, 1525246918, 1608855764, 1697021059];

export const JOBS = {
  0: 'Beginner', 100: 'Warrior', 110: 'Fighter', 111: 'Crusader', 112: 'Hero', 120: 'Page', 121: 'White Knight', 122: 'Paladin',
  130: 'Spearman', 131: 'Dragon Knight', 132: 'Dark Knight', 200: 'Magician', 210: 'Wizard (F/P)', 211: 'Mage (F/P)', 212: 'Arch Mage (F/P)',
  220: 'Wizard (I/L)', 221: 'Mage (I/L)', 222: 'Arch Mage (I/L)', 230: 'Cleric', 231: 'Priest', 232: 'Bishop',
  300: 'Bowman', 310: 'Hunter', 311: 'Ranger', 312: 'Bowmaster', 320: 'Crossbowman', 321: 'Sniper', 322: 'Marksman',
  400: 'Thief', 410: 'Assassin', 411: 'Hermit', 412: 'Night Lord', 420: 'Bandit', 421: 'Chief Bandit', 422: 'Shadower',
  500: 'Pirate', 510: 'Brawler', 511: 'Marauder', 512: 'Buccaneer', 520: 'Gunslinger', 521: 'Outlaw', 522: 'Corsair',
  900: 'GM', 910: 'Super GM', 1000: 'Noblesse', 1100: 'Dawn Warrior', 1200: 'Blaze Wizard', 1300: 'Wind Archer',
  1400: 'Night Walker', 1500: 'Thunder Breaker', 2000: 'Legend', 2001: 'Evan', 2100: 'Aran',
};
/** Job names in the guild / family job-advancement notice ('' for a job not listed). */
const ADVANCE_NAMES = {
  0: 'Beginner', 100: 'Swordman', 110: 'Fighter', 111: 'Crusader', 112: 'Hero', 120: 'Page', 121: 'White Knight', 122: 'Paladin',
  130: 'Spearman', 131: 'Dragon Knight', 132: 'Dark Knight', 200: 'Magician', 210: 'Wizard (Fire,Poison)', 211: 'Mage(Fire, Poison)',
  212: 'Arch Mage(Fire,Poison)', 220: 'Wizard(Ice,Lightning)', 221: 'Mage(Ice,Lightning)', 222: 'Arch Mage(Ice,Lightning)', 230: 'Cleric',
  231: 'Priest', 232: 'Bishop', 300: 'Archer', 310: 'Hunter', 311: 'Ranger', 312: 'Bowmaster', 320: 'Crossbow man', 321: 'Sniper',
  322: 'Marksman', 400: 'Rogue', 410: 'Assassin', 411: 'Hermit', 412: 'Night Lord', 420: 'Bandit', 421: 'Chief Bandit', 422: 'Shadower',
  500: 'Pirate', 510: 'Brawler', 511: 'Marauder', 512: 'Buccaneer', 520: 'Gunslinger', 521: 'Outlaw', 522: 'Corsair', 800: '매니저',
  900: 'GM', 910: 'SuperGM', 920: 'MWLB', 1000: 'Noblesse', 2000: 'Legend', 2001: 'Evan0', 2200: 'Evan1',
};
for (const [base, name] of [[1100, 'Dawn Warrior'], [1200, 'Blaze Wizard'], [1300, 'Wind Archer'], [1400, 'Night Walker'], [1500, 'Thunder Breaker'], [2100, 'Aran']]) {
  for (const j of [0, 10, 11, 12]) ADVANCE_NAMES[base + j] = name;
}
for (let i = 2; i <= 10; i++) ADVANCE_NAMES[2208 + i] = `Evan${i}`;
export const advanceName = (id) => madeJobs[id]?.name || (ADVANCE_NAMES[id] ?? '');
export const jobName = (id) => madeJobs[id]?.name || JOBS[id] || JOBS[Math.floor(id / 10) * 10] || JOBS[Math.floor(id / 100) * 100] || `Job ${id}`;

/**
 * Body action ids as used in attack packets, in the client's order (not Character/00002000.img's). Some names repeat:
 * 24-26 are a claw's throws, drawn with swingO1-3.
 */
export const ACTIONS = [
  'walk1', 'walk2', 'stand1', 'stand2', 'alert', 'swingO1', 'swingO2', 'swingO3', 'swingOF', 'swingT1', 'swingT2',
  'swingT3', 'swingTF', 'swingP1', 'swingP2', 'swingPF', 'stabO1', 'stabO2', 'stabOF', 'stabT1', 'stabT2', 'stabTF',
  'shoot1', 'shoot2', 'swingO1', 'swingO2', 'swingO3', 'shootF', 'swingO1', 'swingO3', 'stabO1', 'heal', 'proneStab',
  'prone', 'fly', 'jump', 'ladder', 'rope', 'dead', 'sit', 'tired', 'alert2', 'alert3', 'alert4', 'alert5', 'alert6',
  'ladder2', 'rope2', 'shoot6', 'magic1', 'magic2', 'magic3', 'magic5', 'burster1', 'burster2', 'savage', 'avenger',
  'assaulter', 'prone2', 'assassination', 'assassinationS', 'rush', 'rush2', 'brandish1', 'brandish2', 'sanctuary',
  'meteor', 'paralyze', 'blizzard', 'genesis', 'ninjastorm', 'blast', 'holyshield', 'showdown', 'resurrection',
  'chainlightning', 'smokeshell', 'handgun', 'somersault', 'straight', 'eburster', 'backspin', 'eorb', 'screw',
  'doubleupper', 'dragonstrike', 'doublefire', 'triplefire', 'fake', 'airstrike', 'edrain', 'octopus', 'backstep',
  'shot', 'recovery', 'fireburner', 'coolingeffect', 'fist', 'timeleap', 'rapidfire', 'homing', 'ghostwalk',
  'ghoststand', 'ghostjump', 'ghostproneStab', 'ghostfly', 'ghostladder', 'ghostrope', 'ghostsit', 'cannon',
  'torpedo', 'darksight', 'bamboo', 'pyramid', 'wave', 'blade', 'souldriver', 'firestrike', 'flamegear',
  'stormbreak', 'vampire', 'float', 'swingT2PoleArm', 'swingP1PoleArm', 'swingP2PoleArm', 'doubleSwing',
  'tripleSwing', 'fullSwingDouble', 'fullSwingTriple', 'overSwingDouble', 'overSwingTriple', 'rollingSpin',
  'comboSmash', 'comboFenrir', 'comboTempest', 'finalCharge', 'combatStep', 'finalBlow', 'finalToss', 'magicmissile',
  'dragonSpark', 'dragonBreathe', 'breathe_prepare', 'dragonIceBreathe', 'icebreathe_prepare', 'infinityExplosion',
  'superMagicmissile', 'illusion', 'magicFlare', 'elementalReset', 'elementalRegistance', 'dragonAura',
  'magicBooster', 'dragonShield', 'dragonFury', 'dragonFly', 'dragonSkin', 'shockwave', 'demolition', 'snatch',
  'windspear', 'windshot'
];

export const INV_NAMES = { 1: 'Equip', 2: 'Use', 3: 'Set-up', 4: 'Etc', 5: 'Cash' };
export const invType = (id) => Math.floor(id / 1000000);
/** The key type an item dragged from inventory tab `tab` binds as: 2 a Use item (or cash pet food), 3 a facial expression (516), 7 an effect (501, 429). */
export function itemKeyType(tab, id) {
  const cat = Math.floor(id / 10000);
  if (tab === 2) return [200, 201, 202, 205, 221, 236, 238, 245, 212, 226, 227].includes(cat) || Math.floor(id / 1000) === 2109 || id === 2100067 ? 2 : null;
  if (tab === 3) return cat === 301 ? 2 : null;   // a chair
  if (tab === 5 && (cat === 524 || cat === 530)) return 2;   // cash pet food and morphs go on a key like a Use item
  if (tab === 5 && cat === 516) return 3;
  if ((tab === 5 && cat === 501) || (tab === 4 && cat === 429)) return 7;
  return null;
}

/** A pet tool made in the editor: the game's own eight are known by their numbers. */
export const madeTool = (id) => id > 1812007 && id < 1813000;
/** Whether a pet equip is for a pet: one made only for some (info/forPets, from the editor) has their numbers; the game's own have no such list. */
export const forPet = (info, pet) => !info?.forPets || info.forPets[pet] !== undefined;

/** WZ path of an item's .img and the node holding it. */
export function itemNode(id) {
  const t = invType(id);
  if (t === 1) {
    // equips the avatar never draws still have icons: pendants / belts / medals, pet equipment, mounts
    const cat = Math.floor(id / 10000);
    const dir = [112, 113, 114].includes(cat) ? 'Accessory' : cat >= 180 && cat <= 183 ? 'PetEquip' : cat >= 190 && cat < 200 ? 'TamingMob' : cat === 170 ? 'Weapon' : null;
    return { path: equipPath(id) || (dir && `Character/${dir}/${pad(id, 8)}.img`), key: null };
  }
  if (t === 9) return { path: `Item/Special/${pad(Math.floor(id / 10000), 4)}.img`, key: String(id) };   // packages, slot items
  const dir = { 2: 'Consume', 3: 'Install', 4: 'Etc', 5: 'Cash' }[t];
  if (Math.floor(id / 10000) === 500) return { path: `Item/Pet/${pad(id, 7)}.img`, key: null };
  return dir ? { path: `Item/${dir}/${pad(Math.floor(id / 10000), 4)}.img`, key: pad(id, 8) } : null;
}

const STRING_FILES = { 1: 'Eqp', 2: 'Consume', 3: 'Ins', 4: 'Etc', 5: 'Cash' };
export async function itemName(assets, id) {
  const t = invType(id), kind = Math.floor(id / 10000);
  // faces (2xxxx) and hairs (3xxxx): String/Eqp.img's Face / Hair
  if (id < 1000000 && (kind === 2 || kind === 3)) return (await assets.json('String/Eqp.img'))?.Eqp?.[kind === 2 ? 'Face' : 'Hair']?.[id]?.name || `#${id}`;
  if (Math.floor(id / 10000) === 500) return (await assets.json('String/Pet.img'))?.[id]?.name || `#${id}`;   // pets
  if (t === 9) return (await assets.json(itemNode(id).path))?.[id]?.name || `#${id}`;
  const s = await assets.json(`String/${STRING_FILES[t]}.img`);
  if (!s) return `#${id}`;
  if (t === 1) {
    for (const cat of Object.values(s.Eqp || {})) if (cat?.[id]) return cat[id].name;
    return `#${id}`;
  }
  if (t === 4) return s.Etc?.[id]?.name || `#${id}`;
  return s[id]?.name || `#${id}`;
}

/** An item's description from its String file (empty when it has none). */
export async function itemDesc(assets, id) {
  const t = invType(id), s = await assets.json(`String/${STRING_FILES[t]}.img`);
  if (!s) return '';
  if (t === 1) { for (const cat of Object.values(s.Eqp || {})) if (cat?.[id]) return cat[id].desc || ''; return ''; }
  return (t === 4 ? s.Etc?.[id] : s[id])?.desc || '';
}

/** An item's info node (price, slotMax, unitPrice, reqLevel, ...). */
export async function itemInfo(assets, id) {
  const n = itemNode(id);
  if (!n?.path) return null;
  const img = await assets.json(n.path);
  return (n.key ? img?.[n.key] : img)?.info || null;
}

/** A consumable's reward list (the boxes that open into items), or null. */
export async function itemReward(assets, id) {
  const n = itemNode(id);
  if (!n?.path) return null;
  const img = await assets.json(n.path);
  return (n.key ? img?.[n.key] : img)?.reward || null;
}

/** A consumable's spec node (hp, mp, hpR...). */
export async function itemSpec(assets, id) {
  const n = itemNode(id);
  if (!n?.path) return null;
  const img = await assets.json(n.path);
  return (n.key ? img?.[n.key] : img)?.spec || null;
}

/** The icon canvas node for an item id (info/icon). */
export async function itemIcon(assets, id, raw = false) {
  const n = itemNode(id);
  if (!n?.path) return null;
  const img = await assets.json(n.path);
  const node = n.key ? img?.[n.key] : img;
  return node?.info?.[raw ? 'iconRaw' : 'icon'] || node?.info?.icon || node?.icon || null;
}

/** A quest item's info/iconReward: its drop is shown with a key sign over it (e.g. "Z" above a tutorial item). */
export async function itemRewardIcon(assets, id) {
  const n = itemNode(id);
  if (!n?.path) return null;
  const img = await assets.json(n.path);
  return (n.key ? img?.[n.key] : img)?.info?.iconReward || null;
}

/** Meso drop icon frames by amount (Item/Special/0900.img). */
export async function mesoIcon(assets, amount) {
  const s = await assets.json('Item/Special/0900.img');
  const id = amount < 50 ? '09000000' : amount < 100 ? '09000001' : amount < 1000 ? '09000002' : '09000003';
  return s?.[id]?.iconRaw || null;
}

/** [swing, stab] damage multipliers where they differ. */
const POSE_MULT = { 31: [4.4, 3.2], 32: [4.4, 3.2], 41: [4.8, 3.4], 42: [4.8, 3.4], 43: [3.0, 5.0], 44: [5.0, 3.0] };

/** ItemInformationProvider.getWeaponType -> max damage multiplier (client/inventory/WeaponType). */
export function weaponMultiplier(weaponId, pose = null) {
  if (!weaponId) return 0;
  const cat = Math.floor(weaponId / 10000) % 100;
  const both = POSE_MULT[cat];
  if (both && /^swing/.test(pose)) return both[0];
  if (both && /^stab/.test(pose)) return both[1];
  const t = [4.0, 4.4, 4.4, 4.0, 0, 0, 0, 3.6, 3.6, 0, 4.6, 4.8, 4.8, 5.0, 5.0, 3.4, 3.6, 3.6, 4.8, 3.6];
  return cat >= 30 && cat <= 49 ? t[cat - 30] || 0 : 0;
}

/** Equipment scrolls (204xxxx, incl. Clean Slate / Chaos 2049xxx): used by dropping them on an equip. */
export const isScroll = (id) => Math.floor(id / 10000) === 204;
/**
 * Whether a scroll fits an equip, as the client decides: Clean Slate (20490xx) and Chaos (20491xx, but not
 * 2049105-2049110) fit any equip but pet equipment; accessory scrolls (20492xx) fit rings, pendants and belts; any
 * other matches its 3rd-4th digits to the equip's category.
 */
export function scrollFits(scrollId, equipId) {
  if (Math.floor(scrollId / 10000) !== 204 || Math.floor(equipId / 1000000) !== 1) return false;
  const g = Math.floor(scrollId / 100), pet = Math.floor(equipId / 100000) === 18;
  if (!pet && (g === 20490 || (g === 20491 && !(scrollId >= 2049105 && scrollId <= 2049110)))) return true;
  if (g === 20492) return [11, 12, 13].includes(Math.floor(equipId / 10000) % 100);
  return Math.floor((scrollId % 10000) / 100) === Math.floor(equipId / 10000) % 100;
}

/** A number as the game writes amounts: with thousands separators (1,234,567). */
export const fmt = (n) => Number(n || 0).toLocaleString('en-US');
