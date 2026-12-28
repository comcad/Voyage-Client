/**
 * What several of Game's parts use: skill ids and sets, tables and small helpers, in one place for game.js and
 * the parts (the files game.js copies Game's methods from).
 */
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { DueyWin } from '../ui/trade/duey.js';
import { ProposalWaitWin } from '../ui/social/wedding.js';
import { NewYearCardWin, NewYearCardViewWin } from '../ui/social/newyear.js';
import { IncubatorWin } from '../ui/player/etc-items.js';
import { RemoteGachaponWin, KarmaWin, HammerWin, VegaWin } from '../ui/cash/item-tools.js';
import { MapleLifeWin } from '../ui/cash/maplelife.js';
import { OwlResultWin } from '../ui/cash/owl.js';
import { MinigameRoomWin } from '../ui/events/minigame.js';
import { onMadeSkill } from '../combat/made-skills.js';

export const PET_WEAR_PARTS = [30, 31, 32, 38, 39, 40];
export const MAGIC_GUARDS = [2001002, 12001001, 22111001], POWER_GUARDS = [1101007, 1201007];
// windows of which only one may be open, and none with a shop-type window
export const SINGLE_WINS = [DueyWin, ProposalWaitWin, NewYearCardWin, NewYearCardViewWin, IncubatorWin, RemoteGachaponWin, KarmaWin, HammerWin, VegaWin, MapleLifeWin, OwlResultWin, MinigameRoomWin];
export const TELEPORTS = new Set([2101002, 2201002, 2301001, 12101003, 22101001]);
/** Teleport can be used again this long after it lands (ms), and this long after Meteor Shower, Blizzard or Genesis. */
export const TELEPORT_DELAY = 600, TELEPORT_AFTER_ULTIMATE = 3000;

export const TAB_NAMES = { 1: 'Eqp', 2: 'Use', 3: 'Setup', 4: 'Etc', 5: 'Cash' }, QUEST_GREY = '#bbbbbb';

export const PRELOAD_ACTIONS = ['stand1', 'stand2', 'walk1', 'walk2', 'jump', 'prone', 'ladder', 'rope', 'alert', 'dead',
  'swingO1', 'swingO2', 'swingO3', 'stabO1', 'swingT1', 'swingT2', 'swingT3', 'stabT1', 'swingP1', 'swingP2', 'stabT2'];
export const HIT_FACE_TIME = 1.5;
/** Drop motion runs on the client's 8ms physics tick. */
/** Getting hit: the original's ordinary knockback impulse (px/s, both ways) and how long you are then protected (s). */
export const KNOCKBACK = 270, HIT_PROTECTION = 1.5;
/** Dragon Roar: only with at least half your HP (it costs x% of your max HP). */
export const DRAGON_ROAR = 1311006;
/** Monster Magnet (Hero, Paladin, Dark Knight): held up to 1s, the longer the more monsters it can catch. */
export const MONSTER_MAGNETS = new Set([1121001, 1221001, 1321001]), CHARGE_HOLD = 1;
/** Big Bang: held up to 1s; its box is centred on you and grows with the charge. */
export const BIG_BANGS = new Set([2121001, 2221001, 2321001]);
/** Spells: an Evan's charged ones (held up to 1s), Element Amplification by job line, Element Composition, an Evan's passives. */
export const EVAN_CHARGES = new Set([22121000, 22151001]), AMPLIFIERS = [2110001, 2210001, 12110001, 22150000];
export const FP_COMPOSITION = 2111006, IL_COMPOSITION = 2211006, DRAGON_SOUL = 22000000, EVAN_MAGIC_MASTERY = 22170001, CRITICAL_MAGIC = 22140000;
/** Explosion winds up in its prepare pose before it goes off. */
export const EXPLOSION = 2111002;
/**
 * Corkscrew Blow (Brawler, Thunder Breaker) and Grenade charge while held (30ms to 1s counts) and go off when let go.
 * Corkscrew needs the ground; Grenade can be thrown in the air. They hold no pose, so you can move while charging.
 */
export const CORKSCREWS = new Set([5101004, 15101003]), CHARGE_BLOWS = new Set([...CORKSCREWS, 5201002, 14111006]);
/** Heal heals the party and strikes the undead in its box. */
export const HEAL = 2301002, RESURRECTION = 2321006;
/** Meteor Shower, Blizzard, Genesis and the Blaze Wizard's Meteor Shower. */
export const ULTIMATE_SPELLS = new Set([2121007, 2221007, 2321008, 12111003]);
/** Attack spells need the ground (or water), except Heal and Explosion. */
export const AIR_SPELLS = new Set([HEAL, EXPLOSION]);
/**
 * Spells that strike what is in their box: Thunder Bolt, Heal, Explosion, Ice Strike, Shining Ray, Big Bang, Meteor
 * Shower, Blizzard, Genesis, Fire Demon, Ice Demon, Fire Pillar, Fire Strike, Ninja Ambush and Evan's. Any other spell
 * hits the first monster in a wedge in front of you.
 */
export const AREA_SPELLS = new Set([2201005, 2301002, 2111002, 2211002, 2311004, 2121001, 2221001, 2321001, 2121007, 2221007,
  2321008, 2121003, 2221003, 12111003, 12101006, 12111006, 4121004, 4221004, 22101000, 22121000, 22141001, 22151001,
  22161001, 22171002, 22181001, 22181002]);
/** Chain Lightning jumps from its first monster to the nearest new one ahead, 100ms apart. */
export const CHAIN_LIGHTNING = 2221006;
/**
 * Fire Demon, Ice Demon and Fire Strike: one ball sweeps the box from 50px in front of you (28px up) to its far side,
 * 1.5ms a px of the box's reach; Fire Demon's and Fire Strike's monsters are struck as it reaches them.
 */
export const SWEEPS = new Set([2121003, 2221003, 12111006]), SWEEP_STRIKES = new Set([2121003, 12111006]);
/**
 * Shots that keep to their box and the nearest monsters in it: Spark, Shark Wave, Soul Blade, Vampire, Storm Break and
 * the Aran combos.
 */
export const BOX_SHOTS = new Set([15111006, 15111007, 11101004, 14101006, 13101005, 21100004, 21110004, 21120006]);
/** Box shots that throw nothing at all (no star, arrow or ball flies): Storm Break, Vampire, Combo Tempest. */
export const SHOTLESS = new Set([13101005, 14101006, 21120006]);
/** When a shot leaves (ms into the attack), whatever the attack speed: Double Shot, Burst Fire, Cannon, Torpedo, Shark Wave. */
export const SHOT_LAUNCH = { 5001003: 90, 5210000: 90, 5221007: 180, 5221008: 600, 15111007: 449, 3221001: 300, 13111006: 618, 13111007: 561 };
/**
 * Shots that use no ammunition (no star, arrow or bullet of yours goes with them, nor a cash one): Shadow Meso, Storm
 * Break, Vampire, Shark Wave, Spark, Taunt (both), Energy Orb, Soul Blade, Combo Smash, Combo Fenrir, Combo Tempest.
 */
export const NO_AMMO = new Set([4111004, 13101005, 14101006, 15111007, 15111006, 4121003, 4221003, 5121002, 11101004, 21100004, 21110004, 21120006]);
/**
 * Shots whose ball flies without the ammunition's bullet under it: Hurricane (both), Battleship Cannon and Torpedo,
 * Wind Piercing, Wind Shot, and the homing shots (Homing Beacon, Bullseye, Killer Wings).
 */
export const BALL_ALONE = new Set([3121004, 13111002, 5221007, 5221008, 13111006, 13111007, 5211006, 5220011, 22151002]);
/** Blows that show no damage number, for anyone: Heaven's Hammer, Hypnotize, Combo Tempest. */
export const NO_NUMBERS = new Set([1221011, 5221009, 21120006]);
/** Blows that land 360ms after their art's time (taken as for any other): Meteor Shower (both), Blizzard. */
export const LATE_BLOWS = new Set([2121007, 12111003, 2221007]);
/**
 * Energy Orb: only with a full Energy Charge. Its orb goes from 25px in front to the middle of the first monster on its
 * line, then on to the nearest monster ahead within 150px (up or down too, and no more than 400px past the first),
 * 1.25ms a pixel, striking each as it gets there.
 */
export const ENERGY_ORB = 5121002, ORB_HOP = 150, ORB_REACH = 400, ORB_MS_PER_PX = 1.25, FULL_ENERGY = 10000;
/**
 * Hurricane fires while its key is held, once 101ms have passed on the game's 30ms clock (so every 120ms); Piercing
 * Arrow charges up to 1s and fires when let go.
 */
export const HURRICANES = new Set([3121004, 13111002]), HURRICANE_GAP = 101, TICK = 30, PIERCING_ARROW = 3221001, PIERCE_HOLD = 1000;
/**
 * Rapid Fire fires like Hurricane while held, on its own clock (kept between holds), with the bullet's art. It plays
 * Use once when it starts, not on every shot, and its shots go out with the gun's "shot" action.
 */
export const RAPID_FIRE = 5221004, HELD_SHOTS = new Set([...HURRICANES, RAPID_FIRE]);
export const MORTAL_BLOWS = [3110001, 3210001], SNIPE = 3221007, SOUL_ARROWS = [3101004, 3201004, 13101003];
export const AMMO_OUT = { 145: 'You have used up all of your arrows.', 146: 'You have used up all of your arrows.',
  147: 'You have used up all of your throwing-stars.', 149: 'You do not have enough bullets to use this skill.' };
export const SHADOW_MESO = 4111004, NINJA_STORM = 4121008;
/** Panic and Coma spend the Combo orbs, and their bonus per orb climbs faster. */
export const FINISHERS = new Set([1111003, 1111004, 1111005, 1111006, 11111002, 11111003]);
/**
 * Combo Attack's orbs: orb n sits at n x 72 degrees on a 40px ring that turns round you, drawn with Combo Attack's
 * state/((n+1)/2) art (Advanced Combo's from the sixth); orbs 6-10 take the places of 1-5. A new orb grows in from
 * 300% at a quarter alpha over 300ms. Panic and Coma need an orb, Enrage nine.
 */
export const COMBO_MASK = 0x20000000000000n, ORB_RADIUS = 40, ORB_TURN_MS = 2000, ENRAGE = 1121010;
/**
 * Rush: when it strikes something you dash ahead along the floor, 30ms a step: three steps of lt/8 px (31 at 250),
 * then six slowing by a fifth each; the monsters struck are thrown to 250-269px + 35px ahead of where you started.
 * It can't be used again for 1.77s, nor where the map forbids movement skills.
 */
export const RUSH_DASH = new Set([1121006, 1221007, 1321003]), RUSH_LOCK = 1770, DASH_TICK = 30;
/** Backspin Blow and Corkscrew Blow lock themselves and Rush for 1.96s / 1.45s once they strike (see blowMoves). */
export const BACKSPIN = 5101002, BACKSPIN_LOCK = 1960, CORKSCREW_LOCK = 1450, DASH_LOCKED = new Set([...RUSH_DASH, BACKSPIN, 5101004, 15101003]);
/** Flamethrower's and Ice Splitter's capsules (2331xxx, 2332xxx). */
export const CAPSULES = { 5211004: 2331, 5211005: 2332 };
export const SHADOW_STARS = 4121006, BULLSEYE = 5220011, SNATCH = 5121005, DEMOLITION = 5121004, RECOIL_SHOT = 5201006, BARRAGE_PUSH = [17, 6, 6, 6, 6, 27], WINGS = 5201005;
export const CHARGED_BLOW = 1211002, ADVANCED_CHARGE = 1220010, HEAVENS_HAMMER = 1221011;
/**
 * Skills that shake the screen when they land (with the SHAKE UP option on): Shout by 400/15 px, easing by 15% each
 * 30ms step, for 1.5s at most; Dragon Roar, Super Dragon Roar, Bamboo Rain and Rage of Pharaoh by 400/25, easing by 8%,
 * for 2s. Another player's shakes you less the farther they are (400 less the distance, up to 400px).
 */
export const SHOUT = 1111008;
export const SHAKERS = new Set([SHOUT, 1311006, 9001001, 1009, 10001009, 20001009, 20011009, 1020, 10001020, 20001020, 20011020]);
/** BuffStat.MORPH (second mask): transformed by a morph potion or skill. */
export const MORPH = 0x2n, GHOST_MASK = 0x20000n;
export const STUN_MASTERY = 5110000, BERSERK = 1320006, WIND_WALK = 13101006, VANISH = 14100005, DARK_SIGHTS = [4001003, 14001003];
/** Energy Charge (Marauder / Thunder Breaker): once charged, the monster your body touches takes its damage. */
export const ENERGY_CHARGE = 5110001, THUNDER_ENERGY_CHARGE = 15100004;
/** The Dark Sight (second mask) and Wind Walk (first mask) buff bits. */
export const DS_MASK = 0x40000000000n, WW_MASK = 0x400000000n, ASSASSINATE = 4221001;   // BuffStat.MONSTER_RIDING (first mask)
// a monster's blow on a player sounds only for its first two attacks and attackF
export const CHAR_DAM = { 0: 'CharDam1', 1: 'CharDam2', 8: 'CharDamF' };
// Barrier (the Ariant PQ shield, item 2022269): second long 0x40000
export const BARRIER_MASK = 0x40000n;
// Hypnotize (monster status bit 28): the monster is on the other side
export const HYPNOTIZE = 0x10000000, hypnotized = (m) => !!(m?.status?.second & HYPNOTIZE);
// Weapon / Magic Immunity (bits 18 / 19): a blow of that kind does 1, unless its roll (0-99) comes up 0
export const WEAPON_IMMUNE = 0x40000, MAGIC_IMMUNE = 0x80000, immuneTo = (m, bit) => !!(m?.status?.second & bit) && Math.floor(Math.random() * 100) > 0;
// Hard Skin (bit 21): only a critical line does damage; bit 31's guard: no blow does any; bit 34: magic takes value% more
export const HARD_SKIN = 0x200000, guarded = (m) => !!(m?.status?.second & 0x80000000) && !!m.guardValue;
// Grenade and Poison Bomb make no weapon swing; Grenade's throw is Use2; Blast's cast follows the charge on the weapon
export const GRENADE = 5201002, POISON_BOMB = 14111006, BLAST = 1221009, NO_SWING = new Set([GRENADE, POISON_BOMB]);
// thrown and charged as Grenade (Poison Bomb's reuse is 1.5s)
export const GRENADES = new Set([GRENADE, POISON_BOMB]), GRENADE_REUSES = { [GRENADE]: 1000, [POISON_BOMB]: 1500 };
/**
 * The gauge over you while a skill charges (not Hurricane or Rapid Fire): UI/Basic.img KeyDownBar (KeyDownBar1 for
 * Monster Magnet and Corkscrew Blow), 72x12 with its top left 36px left of you and 100px up. Its gauge fills a column
 * every 15ms held, from x 2 up to 69 (a full second).
 */
export const GAUGE1 = new Set([...MONSTER_MAGNETS, ...CORKSCREWS]), GAUGED = new Set([...GAUGE1, ...BIG_BANGS, PIERCING_ARROW, GRENADE, 14111006]);
/**
 * Charged Blow's and Blast's art is one per charge, effect/<n> and hit/0/<n>: 1 ice, 2 fire, 3 lightning, 5 holy, and 0
 * with none on (only Blast has one).
 */
export const CHARGE_LOOKS = new Set([CHARGED_BLOW, BLAST]);
// a held skill's art, played with the layers numbered after it
export const HOLD_ART = new Set(['prepare', 'keydown', 'keydownend']);
/** Riding skills: Monster Rider, Battleship, and the skill vehicles (Spaceship, Yeti, Witch's Broomstick, Barlog...). */
export const MONSTER_RIDERS = new Set([1004, 10001004, 20001004, 20011004]), BATTLESHIP = 5221006;
/** The skill vehicles: 1932001-1932005 and 1932007-1932011. */
export const isSkillVehicle = (id) => (id > 1932000 && id < 1932006) || (id > 1932006 && id < 1932012);
/** A tired mount: tiredness at least (level / 3) x 10 + 95 (checked on SET_TAMING_MOB_INFO / SPAWN_PLAYER). */
export const mountTired = (level, tired) => tired >= Math.floor(level / 3) * 10 + 95;
export const FLASH_JUMPS = new Set([4111006, 14101004]), FLASH_JUMPS_NW = 14101004, SOUL_RUSH = 11101005, COMBAT_STEP = 21001001;
export const ASSAULTER = 4211002, BOOMERANG_STEP = 4221007, DOUBLE_STAB = 4001334;
export const HEROS_WILLS = new Set([1121011, 1221012, 1321010, 2121008, 2221008, 2321009, 3121009, 3221008, 4121009, 4221008, 5121008,
  5221010, 21121008]);
export const DASHES = [5001005, 15001003];
export const SHIFTERS = { 412: 4120002, 422: 4220002 }, MESO_GUARD = 4211005, CHAKRA = 4211001, MESO_EXPLOSION = 4211006;
/** Shadow Partner (Hermit, Night Walker) and its buff bit (second mask). Taunt and Vampire don't get its throws. */
export const SHADOW_PARTNERS = [4111002, 14111000], SP_MASK = 0x400000000000000n, NO_PARTNER = new Set([4121003, 14101006]);
/**
 * The mastery skills for a weapon, used shooting (shot) or up close: [explorer, Cygnus...] lists where the first
 * learned counts, `plus` ones added (Beholder), `over` ones that replace them (Bow Expert, Marksman Boost, High Mastery).
 */
export function masterySkills(cat, shot, skillId, job) {
  const close = !shot;
  switch (cat) {
    case 30: case 40: return close || skillId === 11101004 ? { first: [1100000, 1200000, 11100000] } : null;
    case 31: case 41: return close ? { first: [1100001] } : null;
    case 32: case 42: return close ? { first: [1200001] } : null;
    case 33: return close ? { first: [4200000] } : null;
    case 43: return close ? { first: [1300000], plus: [1321007] } : null;
    case 44: if (!close && ![21100004, 21110004, 21120006].includes(skillId)) return null;
      return Math.floor(job / 100) === 21 || job === 2000 ? { first: [21100000], over: [21120001] } : { first: [1300001], plus: [1321007] };
    case 45: return shot ? { first: [3100000, 13100000], over: [3120005, 13110003] } : null;
    case 46: return shot ? { first: [3200000], over: [3220004] } : null;
    case 47: return shot || skillId === 14111006 ? { first: [4100000, 14100000] } : null;
    case 48: return close || skillId === 5121002 || skillId === 15111007 ? { first: [5100001, 15100001] } : null;
    case 49: return shot || skillId === 5221003 ? { first: [5200000] } : null;
    default: return null;
  }
}
/** A shot's arrow takes 1.5ms per pixel. */
export const flightMs = (dx) => Math.abs(dx) * 1.5;
/**
 * How long after the first monster each of the others is hit (i: its place in the order), in ms. A melee attack
 * goes 70ms apart up to 280ms (Band of Thieves: the rest all at 280ms); a spell without a projectile 50ms apart, or
 * all at once for Meteor Shower, Blizzard and Genesis. Another player's spell lands all at once, but Thunder Bolt
 * and Heal 50ms apart.
 */
export const BAND_OF_THIEVES = 4211004, SPARK = 15111006;
export const MAGIC_AT_ONCE = new Set([2121007, 2221007, 2321008, 12111003]);
/**
 * Whether a blow of `skillId` (0 for a plain attack) hurts monster m: one only plain attacks hurt (info/
 * onlyNormalAttack) takes nothing from a skill, and one with info/damagedBySelectedSkill nothing but from those skills.
 */
export function skillHurts(m, skillId) {
  const info = m?.src?.info || {};
  if (Number(info.onlyNormalAttack) && skillId >= 1) return false;
  const only = info.damagedBySelectedSkill && typeof info.damagedBySelectedSkill === 'object' ? Object.values(info.damagedBySelectedSkill).map(Number) : [];
  return !only.length || only.includes(skillId);
}
// monster curses (Skill/MobSkill.img ids), as the server sends them
export const SEAL = 120, WEAKEN = 122, STUN = 123, SLOW = 126, SEDUCE = 128, REVERSE = 132;
/** Chat line colours, as in the v83 chat log. */
export const CHAT_COLORS = { ...CHAT_COLOR, find: CHAT_COLOR.grey, notice: CHAT_COLOR.error };
export const GROUP_KEYS = ['buddy', 'party', 'guild', 'alliance'];

export function wrap(ctx, text, width) {
  const out = []; let line = '';
  for (const word of text.split(' ')) {
    const t = line ? `${line} ${word}` : word;
    if (ctx.measureText(t).width > width && line) { out.push(line); line = word; } else line = t;
  }
  if (line) out.push(line);
  return out;
}

/** What pets wear (look slots 14 and 21-48): never drawn on the character. */
export const isPetPart = (n) => n === 14 || (n >= 21 && n <= 48);
export const WEDDING_RINGS = [1112803, 1112806, 1112807, 1112809];

/** The tables above, for the skills made in the editor (see made-skills.js). */
onMadeSkill((id, own, node) => {
  const gives = (k) => Object.values(node.level || {}).some((ld) => Number(ld?.[k]) > 0);
  if (own.type === 'teleport') TELEPORTS.add(id);
  if (own.type === 'jump') FLASH_JUMPS.add(id);
  if (own.type === 'magic') {
    if (own.air) AIR_SPELLS.add(id);
    if (own.shape === 'area' || own.shape === 'sweep') AREA_SPELLS.add(id);
    if (own.shape === 'sweep') { SWEEPS.add(id); SWEEP_STRIKES.add(id); }
  }
  if (own.type === 'attack' && own.shape === 'rush') { RUSH_DASH.add(id); DASH_LOCKED.add(id); }
  if (own.noAmmo) NO_AMMO.add(id);
  if (own.type === 'buff') {
    if (gives('soulArrow')) SOUL_ARROWS.push(id);
    if (gives('magicGuard')) MAGIC_GUARDS.push(id);
    if (gives('powerGuard')) POWER_GUARDS.push(id);
  }
});
