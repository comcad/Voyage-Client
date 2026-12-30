/**
 * Your attacks: using a skill, swinging, shooting and casting at monsters, choosing targets, and working out the damage.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { Anim } from '../world/anim.js';
import { Footholds } from '../world/physics.js';
import { skillMaxDamage, critical, RANGED_WEAPONS, NO_AMMO_SHOTS } from './skills.js';
import { lineDelay } from './effects.js';
import { pad, frames } from '../data/assets.js';
import { sfx } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { supermanPlainAttackOk, SUPERMAN_BLOCKED } from '../characters/morph.js';
import { openMaker } from '../ui/player/maker.js';
import { openLegendary } from '../ui/player/legendary.js';
import { PUPPETS } from '../companions/summons.js';
import { config } from '../app/config.js';
import { TELEPORTS, TELEPORT_AFTER_ULTIMATE, DRAGON_ROAR, MONSTER_MAGNETS, BIG_BANGS, EVAN_CHARGES, AMPLIFIERS, FP_COMPOSITION, IL_COMPOSITION, DRAGON_SOUL, EVAN_MAGIC_MASTERY, CRITICAL_MAGIC, EXPLOSION, CHARGE_BLOWS, CORKSCREWS, HEAL, ULTIMATE_SPELLS, AIR_SPELLS, AREA_SPELLS, CHAIN_LIGHTNING, SWEEPS, SWEEP_STRIKES, BOX_SHOTS, SHOT_LAUNCH, ENERGY_ORB, FULL_ENERGY, ORB_MS_PER_PX, ORB_HOP, ORB_REACH, PIERCING_ARROW, PIERCE_HOLD, HELD_SHOTS, MORTAL_BLOWS, SNIPE, AMMO_OUT, NINJA_STORM, SHADOW_MESO, FINISHERS, ENRAGE, RUSH_DASH, RUSH_LOCK, DASH_TICK, DASH_LOCKED, BACKSPIN, BACKSPIN_LOCK, CORKSCREW_LOCK, CAPSULES, DEMOLITION, SNATCH, RECOIL_SHOT, BARRAGE_PUSH, BULLSEYE, CHARGED_BLOW, ADVANCED_CHARGE, HEAVENS_HAMMER, SHAKERS, VANISH, DARK_SIGHTS, STUN_MASTERY, BERSERK, WIND_WALK, ENERGY_CHARGE, THUNDER_ENERGY_CHARGE, ASSASSINATE, hypnotized, WEAPON_IMMUNE, immuneTo, MAGIC_IMMUNE, HARD_SKIN, guarded, NO_SWING, FLASH_JUMPS, SOUL_RUSH, COMBAT_STEP, ASSAULTER, BOOMERANG_STEP, DOUBLE_STAB, HEROS_WILLS, DASHES, CHAKRA, MESO_EXPLOSION, NO_PARTNER, SHADOW_PARTNERS, masterySkills, flightMs, BAND_OF_THIEVES, SPARK, MAGIC_AT_ONCE, skillHurts, SEAL, SHOTLESS, NO_NUMBERS, LATE_BLOWS, NO_AMMO, SOUL_ARROWS } from '../game/shared.js';
import { hitWave, Game } from '../game/game.js';
import { onMadeSkill, madeOut } from './made-skills.js';
import { beginnerOf } from '../data/jobs.js';

/** An Aran's basic attacks with a polearm. */
const POLEARM_SWINGS = ['swingT2PoleArm', 'swingP1PoleArm', 'swingP2PoleArm'];

/** Weapon boosters (Sword/Axe/BW/Spear/Polearm/Bow/Crossbow/Claw/Dagger/Knuckler/Gun, Cygnus and Aran ones). */
const BOOSTERS = new Set([1101004, 1101005, 1201004, 1201005, 1301004, 1301005, 3101002, 3201002, 4101003, 4201002, 5101006, 5201003,
  11101001, 13101001, 14101002, 15101002, 21001003]);
/** Blows that restart a monster's hit pose while it still plays: Barrage (both) and Vampire. */
const HIT_AGAIN = new Set([5121007, 15111004, 14101006]);
/**
 * Skills that can only be used standing on the ground: Dragon Roar, Assassinate, Boomerang Step, Rush, Demolition,
 * Shockwave, Backspin Blow, Aerial Strike, Dragon Strike, Snatch, Barrage, Bamboo Thrust, Rage of Pharaoh, Smokescreen and
 * the Aran swings and charges.
 */
const GROUND_ONLY = new Set([1311006, 4221001, 4221007, 4221006, 4211006, 1121006, 1221007, 1321003, 5121004, 5111006, 15111003, 5101002,
  5221003, 5121001, 5121005, 5121007, 15111004, 1009, 10001009, 20001009, 20011009, 1020, 10001020, 20001020, 20011020,
  21000002, 21100001, 21110007, 21110008, 21120009, 21120010, 21100002, 20000014, 20000015]);
/**
 * On a ladder or rope only buffs go, and not these: Ninja Ambush, Dash, Battleship, the beginner / Noblesse / Legend
 * riding and travel skills, Evan's Magic Shield and Soul Stone, Mystic Door, Puppet and Smokescreen.
 */
const idRun = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const NO_LADDER = new Set([4121004, 4221004, 5001005, 15001003, 5221006, 1013, 1014, 1017, 1018, 1019, 10001014, 10001015,
  10001019, 20001019, 10001022, 20001022, 10001023, 20001023, 22131001, 22181003, ...idRun(1027, 1031),
  ...idRun(10001027, 10001031), ...idRun(20001027, 20001031), ...idRun(20011027, 20011031), 2311002, ...PUPPETS, 4221006]);
/** Chain Lightning's lines on each monster along its chain, as the client cuts them: 1, .7, .49, .343, .2401, .16807. */
const CHAIN_FALLOFF = [1, 0.7, 0.49, 0.343, 0.2401, 0.16807];
/** Flame Gear can't be laid over another Flame Gear. */
const FLAME_GEAR = 12111005;
/** How far in front a bow, crossbow, claw or gun swings rather than shoots. */
const CLOSE_REACH = 65;
/**
 * Shooting skills that never turn into a swing at close range: Arrow Rain, Arrow Eruption, Final Attack, Mortal
 * Blow, Taunt, Energy Orb, Recoil Shot, Flamethrower, Ice Splitter, Battleship Cannon / Torpedo, Soul Blade, Storm
 * Break, Vampire, Spark, Shark Wave and the Aran combos.
 */
const NO_CLOSE_SWING = new Set([3100001, 3110001, 3111004, 3200001, 3210001, 3211004, 4121003, 4221003, 5121002, 5201006,
  5211004, 5211005, 5221007, 5221008, 11101004, 13101002, 13101005, 13111000, 14101006, 15111006, 15111007, 21100004,
  21110004, 21120006]);
/**
 * Shots that fly on through every monster in their way, with how far above and below their line they reach: Iron
 * Arrow, Piercing Arrow, Dragon's Breath, Wind Piercing, Avenger and Taunt.
 */
const PIERCING_SHOTS = new Map([[3201005, 10], [3221001, 20], [3121003, 20], [3221003, 20], [13111006, 10], [4111005, 36],
  [14111002, 36], [4121003, 10], [4221003, 10]]);
/** Taunt reaches 300px, whatever the weapon. */
const TAUNTS = new Set([4121003, 4221003]), TAUNT_RANGE = 300;
/** Arrow Rain and Arrow Eruption: no arrow flies at them, the monsters in the skill's box are struck 400ms after the shot. */
const RAIN_SHOTS = new Set([3111004, 3211004, 13111000]), RAIN_DELAY = 400;
/**
 * Arrow Bomb, Inferno and Blizzard: one arrow to the first monster in the way, then a blast in the skill's box around
 * where it struck catches the others: 50ms later for Arrow Bomb, 120ms and another 30ms each for the others.
 */
const BLAST_SHOTS = new Map([[3101005, () => 50], [3111003, (i) => 120 + i * 30], [3211003, (i) => 120 + i * 30]]);
/** The skills made in the editor: a shot goes off however close the monster is, on through all of them, as a rain or with a blast. */
onMadeSkill((id, own) => {
  if (own.type === 'shot') {
    NO_CLOSE_SWING.add(id);
    if (own.shape === 'pierce') PIERCING_SHOTS.set(id, 20);
    if (own.shape === 'rain') RAIN_SHOTS.add(id);
    if (own.shape === 'blast') BLAST_SHOTS.set(id, () => 50);
  }
  if (own.type === 'attack' && own.shape === 'rush') { MOVE_LIMITED.add(id); GROUND_ONLY.add(id); }
});
/**
 * Shots that strike up to mobCount in the skill's box, each when a shot leaving with them would reach it: Invisible
 * Shot, Flamethrower and Ice Splitter draw nothing; Battleship Torpedo draws one torpedo to the box's far edge.
 */
const BOX_LINE_SHOTS = new Set([5201001, 5211004, 5211005, 5221008]), TORPEDO = 5221008, CANNON = 5221007;
/** Battleship Cannon and Torpedo fire from 30px in front, and only from the Battleship. */
const SHIP_SHOTS = new Set([CANNON, TORPEDO]), SHIP_SHOT_FROM = 30;
const DRAGONS_BREATH = new Set([3121003, 3221003]), POWER_KNOCKBACK = new Set([3101003, 3201003]);
/** Inferno and Blizzard count a weak or strong monster's element at only x% of the usual. */
const PART_ELEMENT = new Set([3111003, 3211003]), BLIZZARD = 3211003;
/** Skills whose damage follows their own rules, kept to the plain roll: Combo Tempest, Bamboo Rain / Thrust and Rage of Pharaoh. */
const OWN_DAMAGE = new Set([21120006, 1009, 10001009, 20001009, 20011009, 1020,
  10001020, 20001020, 20011020]);
/** Blows that go through a monster's defence: Sacrifice, Shadow Meso, Assaulter, Demolition. */
const IGNORE_DEFENCE = new Set([1311005, 4111004, 4211002, 5121004]);
const LUCKY_SEVENS = new Set([4001344, 4121007, 14001004, 14111005]), BARRAGES = new Set([5121007, 15111004]);
/** Rush and Blast count as a swing three times in five; Brandish's second blow is a swing. */
const RUSHES = new Set([1121006, 1221007, 1321003, 1221009]), BRANDISHES = new Set([1121008, 11111004]);
/** Final Attacks whose going off plays no cast art: the Dawn Warrior's and the Wind Archer's. */
const QUIET_FINALS = new Set([11101002, 13101002]);
/** Brandish's pose by the weapon type held: brandish1 with a one-handed sword or axe, brandish2 with a two-handed one. */
const BRANDISH_POSE = { 30: 'brandish1', 31: 'brandish1', 40: 'brandish2', 41: 'brandish2' };
const SHOCKWAVES = new Set([5111006, 15111003]);
/** Combo Smash and Combo Fenrir: one ball that flies their whole range at 1ms a px. Final Charge: a short charge. */
const COMBO_BALLS = new Set([21100004, 21110004]), FINAL_CHARGE = 21100002;
/** Final Toss tosses what it strikes up; Rolling Spin throws it out to its side (see the targets' toss and carry). */
const FINAL_TOSS = 21110003, ROLLING_SPIN = 21110006;
/** The Aran's combo skills: shots, though a polearm swings them (its trail as a swing's). */
const POLE_SHOTS = new Set([21100004, 21110004, 21120006]);
/** Energy Blast and Energy Drain (Marauder, Thunder Breaker) need a full Energy Charge, as Energy Orb does. */
const ENERGY_BLOWS = new Set([5111002, 5111004, 15101005, 15111001]);
/** Demolition and Snatch only go in Super Transformation. */
const SUPER_ONLY = new Set([5121004, 5121005]), SUPER_TRANSFORMATION = 5121003;
/** Elemental Boost (Corsair): its damage % adds to Flamethrower's and Ice Splitter's. */
const ELEMENTAL_BOOST = 5220001;
/** The field types a skill everyone has goes off on, by its number in the beginner's book: the Dojo's three, Rage of Pharaoh. */
const ARENA_FIELDS = { 1009: [14, 18], 1010: [14, 18], 1011: [14, 18], 1020: [23] };
const arenaFields = (id) => ([0, 1000, 2000, 2001].includes(Math.floor(id / 10000)) ? ARENA_FIELDS[id % 10000] : undefined);
const BAMBOO_RAINS = new Set([1009, 10001009, 20001009, 20011009]), PHARAOHS = new Set([1020, 10001020, 20001020, 20011020]), COMBO_TEMPEST = 21120006;
/** Skills a map that forbids movement skills (fieldLimit 0x2) refuses: Rush, Assaulter, Assassinate, Ninja Storm, the Brawler / Thunder Breaker dashes, Snatch, Recoil Shot and the Aran's. */
const MOVE_LIMITED = new Set([1121006, 1221007, 1321003, 4211002, 4221001, 4121008, 5101002, 5101004, 15101003, 5121005,
  5201006, 21100002, 21110003, 21110006]);
/**
 * Final Attack: a skill's finalAttack data lists which Final Attack skills can follow it and with which weapon types.
 * One learned (Dawn Warrior's and Wind Archer's need their buff on) goes off at its prop chance a third of the way from
 * the blow to the end of the pose, if you still hold that kind of weapon, in the weapon's final pose (a bow's shot 65px out).
 */
const FINAL_POSES = { 1: ['swingOF', 'stabOF'], 2: ['swingPF', 'stabTF'], 3: ['shootF'], 5: ['swingTF', 'stabOF'] };
const BUFFED_FINALS = new Set([11101002, 13101002]);
const takenPct = (m) => (m?.status?.first & 0x4 ? Number(m.takenPct) || 0 : 0);
const NEED_TARGET = new Set([5121007, 15111004, 5111004, 15111001]);
/**
 * Keys that become a later skill once it is learned: Double Shot fires Burst Fire, Octopus summons Wrath of the
 * Octopi, Homing Beacon fires Bullseye. Those three go only that way.
 */
const SKILL_SWAPS = { 5001003: 5210000, 5211001: 5220002, 5211006: 5220011 }, SWAPPED_IN = new Set(Object.values(SKILL_SWAPS));
/**
 * Double and Triple Swing strike as Over Swing's hidden swings once it is learned, else Full Swing's: their own
 * damage, reach, cost and poses, at Over / Full Swing's level.
 */
const ARAN_SWINGS = { 21000002: [[21120002, 21120009], [21110002, 21110007]], 21100001: [[21120002, 21120010], [21110002, 21110008]] };
/**
 * How long after an attack's pose ends it can be used again (ms): Double Uppercut and Dragon Strike only after
 * striking something; Grenade from when it is thrown.
 */
const REUSE = { 5101003: 1000, 5121001: 400, 5121005: 500, 5121007: 400, 15111004: 400, 5201006: 2000, 5211004: 450, 5211005: 450, 4121008: 500, 13101005: 400 };
const REUSE_ON_HIT = new Set([5101003, 5121001]);
/** Dash, Transformation and Super Transformation are refused, with a notice, where the map forbids movement skills. */
const MOVE_LIMITED_SAY = new Set([5001005, 15001003, 5111005, 15111002, 5121003, 13111005, 1014, 10001015]);
/** Three Snails, and the skills that say "This skill cannot be used with the equipped item." for the wrong weapon. */
const THREE_SNAILS = new Set([1000, 10001000, 20001000, 20011000]), EQUIPPED_ITEM_SAY = new Set([11101004, 11111006, 12101006, 12111005, 12111006]);
/**
 * A weapon's damage, as { main, mult, sec (stats added), div }: (main stat x mult + sec) x attack / div. A bow's or
 * crossbow's swing is DEX x 3.4 + STR over 150, a claw's LUK + STR + DEX over 150, a gun's DEX + STR over 200 (1.8 x
 * DEX for Somersault Kick / Double Shot); lying down any other weapon jabs for STR + DEX over 200. Axes, blunt weapons,
 * wands and staves hit harder swung, spears stabbed and polearms swung.
 */
function weaponDamage(cat, shot, pose, skillId, job, asSwing = false) {
  const swing = asSwing || /^swing[OTP]/.test(pose || '');
  if (!shot && (cat === 45 || cat === 46)) return { main: 'dex', mult: 3.4, sec: ['str'], div: 150 };
  if (!shot && cat === 47 && skillId !== 4221001 && skillId !== 4121008 && skillId !== 14101006 && skillId !== 14111006) return { main: 'luk', mult: 1, sec: ['str', 'dex'], div: 150 };
  if (!shot && cat === 49 && ![5201002, 5221003, 5221007, 5221008].includes(skillId) && pose !== 'fireburner' && pose !== 'coolingeffect') {
    return pose === 'somersault' || pose === 'straight' ? { main: 'dex', mult: 1.8, sec: ['str'], div: 100 } : { main: 'dex', mult: 1, sec: ['str'], div: 200 };
  }
  if (pose === 'proneStab') return { main: 'str', mult: 1, sec: ['dex'], div: 200 };
  const str = (mult) => ({ main: 'str', mult, sec: ['dex'], div: 100 });
  switch (cat) {
    case 30: return str(4.0);
    case 33: return Math.floor((job % 1000) / 100) === 4 ? { main: 'luk', mult: 3.6, sec: ['str', 'dex'], div: 100 } : str(4.0);
    case 31: case 32: case 37: case 38: return str(swing ? 4.4 : 3.2);
    case 40: return str(4.6);
    case 41: case 42: return str(swing ? 4.8 : 3.4);
    case 43: case 44: return str(skillId === DRAGON_ROAR ? 4.0 : (cat === 43) === swing ? 3.0 : 5.0);
    case 45: return { main: 'dex', mult: 3.4, sec: ['str'], div: 100 };
    case 46: case 49: return { main: 'dex', mult: 3.6, sec: ['str'], div: 100 };
    case 47: return LUCKY_SEVENS.has(skillId) ? { main: 'luk', mult: 5, sec: [], div: 100, mastery: 0.5 } : { main: 'luk', mult: 3.6, sec: ['str', 'dex'], div: 100 };
    case 48: return str(4.8);
    default: return null;
  }
}
/**
 * Damage by a monster's place along a shot (first, second...): Iron Arrow loses 10% at each, Piercing Arrow gains 20%,
 * Energy Orb loses 30%; Arrow Bomb does its x% on all of them.
 */
const PIERCE_SCALE = { 3201005: 0.9, 3221001: 1.2, 5121002: 0.7 }, ARROW_BOMB = 3101005;
/** Meso Explosion's lines shown as up to five numbers: line i adds to number i % 5. */
const foldLines = (dmg) => dmg.reduce((o, d, i) => { o[i % 5] = (o[i % 5] || 0) + d; return o; }, []);
/**
 * A spell without a pose of its own, by its weapon's attack type (info/attack): one of these at random, [action id,
 * body pose] - for 1 and 6 (wands and staves are 6) actions 28 and 29, drawn with swingO1 and swingO3 (swings, never a
 * stab); no other type has any.
 */
const SPELL_ACTIONS = { 1: [[28, 'swingO1'], [29, 'swingO3']], 6: [[28, 'swingO1'], [29, 'swingO3']] };
/** Barrage, Double Uppercut and Corkscrew Blow: their lines' times stand in for the swing's (see lineDelay). */
const AT_SEND = new Set([5121007, 15111004, 5101003, 5101004, 15101003]);
/**
 * The time the client puts in the attack packet for a target (ms): where its line timing stands after its last line -
 * the swing's hit delay and wave (`base`), which Barrage's last time (at the attack's speed) and Double Uppercut's 80
 * or 350 replace, and to which Brandish, Assassinate and Boomerang Step add 80 a line (their second 240, or 160 for
 * Brandish with a one-handed sword or axe).
 */
function wireDelay(skillId, lines, base, scale, weaponId) {
  const last = Math.max(0, lines - 1);
  if (skillId === 5121007 || skillId === 15111004) return Math.trunc([450, 720, 990, 1260, 1710, 1980][Math.min(last, 5)] * scale);
  if (skillId === 5101003) return last === 1 ? 350 : 80;
  const brandish = skillId === 1121008 || skillId === 11111004;
  if (brandish || skillId === 4221001 || skillId === 4221007) {
    const second = brandish && ![140, 141].includes(Math.floor(weaponId / 10000)) ? 160 : 240;
    let d = base;
    for (let k = 0; k <= last; k++) d += k === 1 ? second : 80;
    return d;
  }
  return base;
}
/**
 * Skills that reach out to their range once the swing has a target: Slash Blast, Coma (sword, axe, Dawn Warrior's)
 * and Charged Blow. Others with only a range keep to the swing.
 */
const RANGE_SWINGS = new Set([1001005, 11001003, 1111005, 1111006, 11111003, 1211002]);

/** How long you stand ready (alert) after an attack, a held or prepared skill starting, or a blow that hurt. */
const ALERT_MS = 5000;

export class GameAttacks {
  /** What spaces an attacker's damage lines: their weapon and their attack's speed scale. */
  /**
   * A blow's lines on a monster, each at its own time (as its number shows): each that reaches the monster's `pushed`
   * may make it flinch (Mob.flinch), the strong recoil rolled for each. Barrage, Vampire and an Aran's blows restart a
   * hit pose already playing.
   */
  flinchLines(mob, lines, fromRight, knockback, by, skillId, carry = null, toss = false) {
    const job = this.stats?.job || 0, again = HIT_AGAIN.has(skillId) || Math.floor(job / 100) === 21 || job === 2000;
    const [weapon, scale] = this.lineTiming(this.player);
    lines.forEach((d, i) => {
      const go = () => mob.flinch(d, fromRight, Math.random() * 100 < knockback, by, { skill: skillId, again, carry, toss });
      const at = lineDelay(skillId, i, weapon, scale);
      if (at > 0) this.after(at, go); else go();
    });
  }
  lineTiming(who) { return [this.weaponOf(who), who === this.player ? this.attackScale() : who?.attackScale || 1]; }

  /** Try a skill from its hotkey. Returns true when it started (so movement is skipped this frame). */
  useSkill(id, base = id) {
    if (SWAPPED_IN.has(id)) return false;
    // a key stands for a later skill once that one has a level, as the client takes it, whichever job it is in (Burst
    // Fire, Wrath of the Octopi, Bullseye; Over / Full Swing's swings); whether it may be used goes by the key's own
    // skill (`base`: a key command's, e.g. Combo Smash's for the Fenrir or Tempest it picks)
    if (SKILL_SWAPS[id] && this.skills?.level(SKILL_SWAPS[id])) id = SKILL_SWAPS[id];
    if (ARAN_SWINGS[id]) id = ARAN_SWINGS[id].find(([by]) => this.skills?.level(by) > 0)?.[1] ?? id;
    if (this.hasDisease(SEAL) && !HEROS_WILLS.has(id)) return false;   // sealed by a monster: only Hero's Will
    // morphed: a potion morph or the Oak Barrel (going in or out too) uses no skill; a transformation not these
    const mt = this.morphTpl();
    if (this.player.ghost) { this.transformRefusal(); return false; }   // a ghost uses no skill
    if ((mt && !mt.superman) || performance.now() < (this.barrelUntil || 0)) return false;
    if (mt?.superman && SUPERMAN_BLOCKED.has(id)) return false;
    const sb = this.skills, lv = sb.level(id);
    // nothing without a level in it (the key's own skill's too); one of another job's goes by its level as well
    if (!lv || (base !== null && !sb.usable(base))) return false;
    // everyone has the Dojo's skills and Rage of Pharaoh, but they go off only on the Dojo's fields and in the Pyramid
    const fields = arenaFields(id);
    if (fields && !fields.includes(Number(this.map?.info?.fieldType))) { this.notice('You cannot use that skill on this map.'); return false; }
    if ([1007, 10001007, 20001007, 20011007].includes(id)) { openMaker(this); return true; }   // the Maker opens its window
    if ([1003, 10001003, 20001003, 20011003].includes(id)) { openLegendary(this); return true; }   // so does Legendary Spirit
    const kind = sb.kind(id, this.weaponId());
    if (kind === 'passive') return false;
    if (this.riding && !this.skillKeyPressed) return false;   // a key held down on a mount doesn't repeat
    const ride = this.rideRule(id);
    if (ride === 'off') { this.net?.cancelBuff(id); return true; }
    if (!ride) return false;
    // a request still waiting for the server's answer holds back every skill (attacks too), and none goes within 200ms
    // of the last request sent or answered
    if (!this.canExclusive(200)) return false;
    // in Dark Sight only Assassinate goes; with Vanish learned, anything but Dark Sight itself
    if (this.darkSight() && id !== ASSASSINATE && (!sb.level(VANISH) || id === DARK_SIGHTS[1])) return false;
    if (id === ASSASSINATE && !this.darkSight()) return false;   // Assassinate only comes out of Dark Sight
    if (this.player.ladder && (kind !== 'special' || NO_LADDER.has(id))) return false;   // on a ladder or rope only buffs
    if (SHIP_SHOTS.has(id) && !this.onShip()) { this.notice('This skill is available only when you are riding the Battleship.'); return false; }
    if (performance.now() < (this.reuseAt?.[id] || 0)) return false;
    // any other skill ends a Dash
    if (!DASHES.includes(id) && this.dashing() && performance.now() > (this.dashEndSent || 0)) {
      this.dashEndSent = performance.now() + 500;
      const now = Date.now(), dash = this.buffs.find((b) => DASHES.includes(b.source) && b.until > now);
      if (dash) this.net?.cancelBuff(dash.source);
    }
    if ((id === ENERGY_ORB || ENERGY_BLOWS.has(id)) && (this.energy || 0) < FULL_ENERGY) { this.notice('This skill is available only when your energy is fully charged.'); return false; }
    // Shockwave only while transformed; Demolition and Snatch only in Super Transformation
    if ((SHOCKWAVES.has(id) && !this.player.morph) || (SUPER_ONLY.has(id) && !(this.player.morph && this.morphReason === SUPER_TRANSFORMATION))) {
      this.notice('This skill is available only during transformation.'); return false;
    }
    if (MONSTER_MAGNETS.has(id) || BIG_BANGS.has(id) || id === EXPLOSION || CHARGE_BLOWS.has(id)) return this.skillWentOff(this.holdCharge(id, lv));
    if (FLASH_JUMPS.has(id)) return this.skillWentOff(this.flashJump(id, lv));
    if (id === SOUL_RUSH) return this.skillWentOff(this.soulRush(id, lv));
    if (id === COMBAT_STEP) return this.skillWentOff(this.combatStep(id, lv));
    if (id === CHAKRA) return this.skillWentOff(this.castChakra(id, lv));
    // Assaulter needs a monster to go for and floor where it ends; Boomerang Step floor 150px ahead
    const ahead = (dx) => this.floorNear(this.player.x + (this.player.facingRight ? dx : -dx), this.player.y, 80);
    if (id === ASSAULTER && (!ahead(-(sb.levelData(id)?.lt?.[0] || 200))
      || !this.findTargets('melee', id, lv, 1, sb.action(id) || this.look.attackAction()).length)) return false;
    // Barrage and Energy Drain only go off with a monster in reach
    if (NEED_TARGET.has(id) && !this.findTargets('melee', id, lv, 1, sb.action(id) || this.look.attackAction()).length) return false;
    if (id === BOOMERANG_STEP && (!ahead(-(sb.levelData(id)?.lt?.[0] || 300) / 2) || performance.now() < (this.boomerangLock || 0))) return false;
    if (HELD_SHOTS.has(id) || id === PIERCING_ARROW) return this.skillWentOff(this.holdKeydown(id, lv));
    // Panic and Coma need an orb, Enrage nine; without them the key does nothing
    if (FINISHERS.has(id) && this.comboValue() < 2) return false;
    if (id === ENRAGE && this.comboValue() < 10) return false;
    // Charged Blow needs a charge on; Rush waits 1.77s after the last; movement skills not on maps that forbid them
    if (id === CHARGED_BLOW && !this.activeCharge()) return false;
    if (DASH_LOCKED.has(id) && (this.castAgainOf(id) ? this.rush : performance.now() < (this.rushLock || 0))) return false;
    // Shockwave needs floor 55px ahead (within 30px up or down)
    if (SHOCKWAVES.has(id) && !this.floorNear(this.player.x + (this.player.facingRight ? 55 : -55), this.player.y, 30)) return false;
    if (MOVE_LIMITED.has(id) && ((this.map?.info?.fieldLimit || 0) & 2)) return false;
    // Wind Piercing and Wind Shot only in Eagle Eye's form
    if ((id === 13111006 || id === 13111007) && !(this.player.morph && this.morphReason === 13111005)) { this.notice('This skill is available only during transformation.'); return false; }
    // buffs fire once per key press; Teleport repeats while the key is held (its own delay paces it)
    // (as does one the editor gave a time it can be cast again after)
    if (kind === 'special' && !this.skillKeyPressed && !TELEPORTS.has(id) && !this.castAgainOf(id)) return false;
    if (TELEPORTS.has(id) && performance.now() < (this.teleportLock || 0)) return false;
    // lying down, as the client has it: a melee skill does nothing; a spell or a shooting skill is the plain attack
    // instead (the prone stab, with a weapon)
    if (this.player.fh && (this.player.action === 'prone' || this.player.action === 'proneStab')) {
      if (kind === 'melee') return false;
      if (kind === 'magic' || kind === 'ranged') return this.skillWentOff(this.attack(0));
    }
    const used = this.attack(id, kind);
    if (used) this.noteCast(id, base ?? id);
    if (used && this.net) this.skillReactors(id);   // a cast can set off reactors waiting for that skill
    return this.skillWentOff(used);
  }
  /** A skill that went off starts the pet's MP potion checks (see petHitPots). */
  skillWentOff(used) {
    if (used) this.petMpArmed = true;
    return used;
  }

  /**
   * Basic attack (skillId 0) or skill. kind: melee | ranged | magic | special.
   * Damage, MP cost and ammo are validated by the game server; the client picks targets and rolls damage.
   * opts.held: a shot of a skill whose key is held (Hurricane, Rapid Fire, Piercing Arrow), fired from the pose it holds
   * (opts.quiet: without the skill's Use; opts.stance: the action sent for it);
   * opts.charge: how long Piercing Arrow was charged (ms).
   */
  attack(skillId = 0, kind = null, opts = {}) {
    const { charge = 0, heal = false } = opts;
    const p = this.player, sb = this.skills, weapon = this.weaponId();
    // morphed: a potion morph can't attack, the Oak Barrel's attack ends it; a transformation attacks plainly only
    // with knuckles (or a bow from Eagle Eye) - in melee it says so
    const mt = this.morphTpl();
    if (mt && !p.morphView?.dropped) {
      if (mt.hide) { this.net?.cancelBuff(5101007); return false; }
      if (!mt.superman) return false;
      if (!skillId && !supermanPlainAttackOk(weapon, this.morphReason)) {
        if (!RANGED_WEAPONS.has(weapon ? Math.floor(weapon / 10000) : 0)) this.hud.message('This skill cannot be used with the equipped item.', CHAT_COLOR.error);
        return false;
      }
    }
    const wcat = weapon ? Math.floor(weapon / 10000) : 0;
    // lying down, a plain attack is the prone stab: a short melee jab, and only with a weapon (without one, nothing)
    const prone = !skillId && !!p.fh && this.downHeld() && this.look.has('proneStab');
    if (prone && !weapon) return false;
    if (prone) kind = 'melee';
    // an Aran's polearm: its plain attack strikes level/20 + 2 monsters, and the next waits until the last one's
    // action has played out (its frames' whole length, not sped up) and 400ms more
    const job = this.stats?.job || 0, aranPole = !skillId && wcat === 144 && (Math.floor(job / 100) === 21 || job === 2000);
    if (aranPole && performance.now() < (this.aranPlainAt || 0)) return false;
    kind ??= RANGED_WEAPONS.has(wcat) ? 'ranged' : 'melee';
    if (p.ladder && kind !== 'special') return false;   // no attacks of any kind on a ladder or rope
    if (GROUND_ONLY.has(skillId) && !p.fh) return false;
    if (kind === 'magic' && !p.fh && !AIR_SPELLS.has(skillId) && !this.map?.swimming(p.x, p.y)) return false;
    // a plain attack in Dark Sight (without Vanish) only brings you out of it
    const ds = !skillId && !opts.final && this.darkSight();
    if (ds && !sb.level(VANISH)) {
      if (!ds.leaving) { ds.leaving = true; this.playSkillEffect(ds.source, p); this.net?.cancelBuff(ds.source); }
      return false;
    }
    // a bow, crossbow, claw or gun swings (a plain attack) instead of shooting when a monster is within its swing
    // (65px in front at most) - for most shooting skills too - or when it has nothing to shoot; a Mortal Blow can go
    // off instead of that swing. Otherwise the shot starts from the front of the swing.
    let swing = null, reach = Infinity, from = 0;
    if (kind === 'ranged') {
      const s = this.look.attackAction(), empty = this.net && !this.hasAmmo(skillId);
      if (empty && skillId) this.notice(AMMO_OUT[wcat] || AMMO_OUT[145]);
      const close = !NO_CLOSE_SWING.has(skillId), near = !empty && close && this.findTargets('melee', 0, 0, 1, s, CLOSE_REACH).length;
      const mortalBlow = () => { const mb = MORTAL_BLOWS.find((id) => sb.owns(id) && sb.level(id)); return mb && Math.random() * 100 < (sb.levelData(mb)?.prop || 0) ? mb : 0; };
      if (empty || (near && !config.noWhack)) {
        const mb = !empty && mortalBlow();
        if (mb) skillId = mb;
        else { if (opts.held) return false; kind = 'melee'; swing = s; reach = empty ? Infinity : CLOSE_REACH; skillId = 0; }
      } else if (near) skillId ||= mortalBlow();   // NoWhack: the shot starts at your body, so the close monster is hit
      else if (close) from = this.closeReach(s);
    }
    if (opts.from !== undefined) from = opts.from;
    const lv = skillId ? sb.level(skillId) : 0;
    const ld = skillId ? sb.levelData(skillId, lv) : null;
    // a skill made in the editor that uses up a star, a bullet or an arrow, whatever the weapon
    const made = skillId ? sb.node(skillId)?.own : null, uses = made?.uses ? made : null, spends = uses ? this.madeAmmo(uses) : 0;
    if (skillId && this.net) {
      if (sb.cooling(skillId)) { this.notice('You may not use the skill yet.'); return false; }
      if (!this.skillCostOk(skillId, ld)) return false;
      if (uses && !spends) { this.notice(madeOut(uses)); return false; }
      if (MOVE_LIMITED_SAY.has(skillId) && (this.map?.info?.fieldLimit || 0) & 2) { this.notice('You cannot use that skill on this map.'); return false; }
      if (!sb.weaponOk(skillId, weapon)) {
        // (Brandish has a check of its own, with the weapon's message)
        this.notice(THREE_SNAILS.has(skillId) ? 'You may only use this skill with a one-handed weapon equipped.'
          : (kind === 'melee' && !BRANDISHES.has(skillId)) || EQUIPPED_ITEM_SAY.has(skillId) ? 'This skill cannot be used with the equipped item.' : "You cannot use this skill with the weapon you're equipped with.");
        return false;
      }
      if (skillId === FLAME_GEAR && this.flameGearBlocked(lv)) { this.notice('It cannot be used here.'); return false; }
    }
    if (kind === 'special') return this.castSpecial(skillId, lv);
    // a spell's pose, as the client picks it before anything else goes: its own (skill action), else one of its
    // weapon's two spell actions; a skillType 3 spell, or a weapon without spell actions, and it doesn't go off
    let spellAct = null;
    if (kind === 'magic' && skillId && !opts.held && !prone && !opts.pose) {
      const typed = Number(sb.node(skillId)?.skillType) === 3;
      if (typed || !sb.action(skillId)) {
        const row = typed ? null : SPELL_ACTIONS[Number(this.windows?.info(weapon)?.attack) || 0];
        if (!row) return false;
        spellAct = row[Math.floor(Math.random() * row.length)];
      }
    }
    if (!this.spotAllows('attack', 100)) return false;
    this.petAttackReact();
    // Assassinate's first stage brings you out of Dark Sight; it strikes harder the longer you were in it
    if (skillId === ASSASSINATE && !opts.stage2) {
      const dsb = this.darkSight();
      this.assassinSec = dsb ? Math.floor((Date.now() - (dsb.until - dsb.dur)) / 1000) : 0;
      if (dsb) { this.playSkillEffect(dsb.source, p); this.net?.cancelBuff(dsb.source); }
    }

    // an attack (a held shot too) leaves you ready for 5s
    this.alertUntil = performance.now() + ALERT_MS;
    if (!opts.held) {
      const action = prone ? 'proneStab' : swing || opts.pose || spellAct?.[1] || (BRANDISHES.has(skillId) && BRANDISH_POSE[wcat % 100])
        || (skillId && sb.action(skillId)) || this.defaultAttackAction(kind);
      p.attack = this.look.has(action) ? action : this.look.attackAction();
      p.frame = 0; p.frameT = 0; p.action = p.attack;
      p.attackScale = this.poseScale(skillId, p.attack, this.attackScale(this.attackSpeed(skillId)));
      if (!skillId) this.again = null;
      this.freeMove = this.moveFrom(skillId, p.attack, p.attackScale, this.look, this.attackScale(this.attackSpeed(skillId)));
    }
    const pose = (opts.held ? opts.pose : p.attack) || this.defaultAttackAction(kind), scale = opts.held ? this.attackScale() : p.attackScale;
    const artScale = opts.held ? scale : this.attackScale(this.attackSpeed(skillId));   // (its art, and what it hits with it, keep the weapon's speed whatever its pose's)
    // a few shots leave at a set time whatever the attack speed
    // Demolition's lines run from the start of its pose
    const hitDelay = opts.launch ?? (opts.held ? null : this.hitTimeOf(skillId)) ?? (skillId === DEMOLITION ? 0 : (kind === 'ranged' && SHOT_LAUNCH[skillId]) || this.look.attackDelay(pose) * artScale), trailAt = this.hitFrame(pose, POLE_SHOTS.has(skillId) ? 'melee' : kind, skillId);
    // the weapon swings with its trail, as well as any cast sound
    const swingSound = kind !== 'magic' && !NO_SWING.has(skillId);
    if (!opts.held) {
      const trailCharge = kind === 'melee' ? this.chargeTrailOf(p) : 0;   // (a close-range swing's trail takes your weapon charge)
      this.after(this.frameTime(pose, trailAt) * scale, () => { this.playAfterimage(pose, trailAt, skillId, p, trailCharge); if (swingSound) this.playWeaponSound(p); });
      if (opts.stage2) { this.playSkillEffect(skillId, p, false, 'special', 0.8); sfx.play(`Skill/${pad(skillId, 7)}/Use2`); }
      // (the Dawn Warrior's and the Wind Archer's Final Attack going off play no cast art: theirs is the buff's)
      else if (skillId && !heal && !(opts.final && QUIET_FINALS.has(skillId))) this.playSkillEffect(skillId, p, false, 'effect', artScale);
      // Bamboo Rain and Rage of Pharaoh: black behind you for 4.4s; Combo Tempest: a dimming over everything for 4.1s
      if (BAMBOO_RAINS.has(skillId) || PHARAOHS.has(skillId)) this.darken(720, 3200, 520, 255, p);
      if (skillId === 5201006) this.leaveCopy(skillId, p);   // Recoil Shot: and a copy left where it was fired
      if (skillId === COMBO_TEMPEST) this.darken(2000, 1800, 300, 155, null);
    } else { if (!opts.quiet) sfx.play(`Skill/${pad(skillId, 7)}/Use`); if (swingSound) this.playWeaponSound(p); }

    const mobCount = skillId ? ld?.mobCount || 1 : aranPole ? Math.floor((this.stats?.level || 1) / 20) + 2 : 1;
    // fixdamage skills must deal exactly that much per monster (the game server autobans anything else)
    // Shadow Partner throws as many again: its lines follow yours, at y% of them (x% for a plain throw)
    const sp = kind === 'ranged' && !NO_PARTNER.has(skillId) ? this.partner() : null;
    const base = ld?.fixdamage || opts.stage2 ? 1 : ld?.attackCount || ld?.bulletCount || 1;
    const lines = sp ? Math.min(15, base * 2) : base, half = Math.floor(lines / 2);
    const ammo = uses ? (uses.throws ? spends : 0) : kind === 'ranged' ? this.ammoItem((ld?.bulletConsume || ld?.bulletCount || 1) * (sp ? 2 : 1), skillId) : 0;
    const soulOn = this.buffs.some((b) => SOUL_ARROWS.includes(b.source) && b.until > Date.now());
    const cash = kind === 'ranged' && !uses && !soulOn && !NO_AMMO.has(skillId) ? this.cashBullet() : 0;
    const plan = kind === 'ranged' && !BOX_SHOTS.has(skillId) ? this.shotPlan(p, skillId, lv, ld, this.shotRange(skillId, lv, wcat), from) : null;
    const kept = opts.prefer && opts.prefer.alive && !opts.prefer.dying && !opts.prefer.queuedKill ? [opts.prefer] : null;
    const mx = skillId === MESO_EXPLOSION ? this.mesoExplosionPlan(p, lv, ld) : null;
    let targets = heal ? this.healTargets(lv, opts.healMembers || 0)
      : mx?.mobs || opts.mobs || kept || (plan ? plan.targets.map((t) => t.mob) : this.findTargets(kind, skillId, lv, mobCount, pose, reach, charge));
    // a shot that stops at the first monster on its line doesn't go through the ground or a wall: from you, 28px up,
    // to where it strikes that monster, or to the end of its range when there is none (nor do the blast or the orb's
    // hops that start from it). Shots that strike several (rain, piercing and box shots) aren't stopped.
    const lineShot = plan && !opts.mobs && !RAIN_SHOTS.has(skillId) && !PIERCING_SHOTS.has(skillId) && !BOX_LINE_SHOTS.has(skillId);
    // (its target is dropped and the shot flies only as far as where it crosses)
    let clip = null, spellAt = null;
    if (lineShot) {
      const h = plan.targets[0], c = this.shotBlocked(Math.round(p.x), plan.sy, h ? h.hx ?? h.x : plan.ex, h ? h.hy ?? h.y : plan.ey);
      if (c) { plan.targets = []; plan.orb = null; plan.blast = null; targets = []; plan.ex = c.x; plan.ey = c.y; }
    } else if (kind === 'magic' && !opts.mobs && !AREA_SPELLS.has(skillId) && skillId !== CHAIN_LIGHTNING && sb?.node(skillId)?.ball) {
      // a spell that flies a ball the same, to where it meets its monster's body on its line (50px out to 300px), or
      // to 300px out; stopped, it has no monster and its ball flies to where it crossed
      const dir = p.facingRight ? 1 : -1, x = Math.round(p.x), y = Math.round(p.y) - 28;
      const line = { left: Math.min(x + dir * 50, x + dir * 300), right: Math.max(x + dir * 50, x + dir * 300), top: y, bottom: y + 1 };
      const at = targets[0] ? this.hitPoint(targets[0], line) : { x: x + dir * 300, y };
      const c = this.shotBlocked(x, y, at.x, at.y);
      if (c) { targets = []; clip = c; } else if (!targets.length) clip = at;
      spellAt = c || at;
    }
    // Band of Thieves: a monster in reach of your plain swing first, then the rest of its box
    if (skillId === BAND_OF_THIEVES) {
      const first = this.findTargets('melee', 0, 0, 1, this.look.attackAction(), CLOSE_REACH)[0];
      targets = first ? [first, ...this.mobsIn(this.skillBox(p, skillId, lv), p.x, p.y, first).slice(0, mobCount - 1)] : [];
    }
    const charged = this.chargeLook(skillId, p);
    const looks = skillId === BAND_OF_THIEVES ? this.thiefLooks(skillId, targets.length) : charged !== null ? targets.map(() => charged) : [];
    const max = this.net ? (skillId ? skillMaxDamage(this, skillId, lv, kind) : kind === 'magic' ? 1 : this.maxDamage(pose)) : 25;
    // Snipe's shot strikes for 199,999 less up to 10,000
    const roll = () => (skillId === SNIPE ? Math.trunc(199999 - Math.random() * 10000)
      : ld?.fixdamage ? ld.fixdamage : Math.max(1, Math.round(max * (0.5 + Math.random() * 0.5))));
    const fixedPhys = !!ld?.fixdamage && (kind === 'ranged' || kind === 'melee');
    // magic and fixed-damage skills never crit; the server tells a critical by its going over the plain maximum
    let crit = this.net && kind !== 'magic' && !ld?.fixdamage ? critical(this, wcat, kind === 'ranged') : null, pct = ld?.damage || 100;
    // Assassinate's second stage crits by its own prop and criticalDamage (Sharp Eyes on top)
    if (opts.stage2) {
      const se = this.buffs?.find((b) => b.sharpEyes && b.until > Date.now())?.sharpEyes;
      crit = { rate: (ld?.prop || 0) + (se?.rate || 0), dmg: (ld?.criticalDamage || 100) - 100 + (se?.dmg || 0) };
    }
    // the weapon's info/knockback: the chance a swing (not a shot) recoils the monster strongly, more with Power
    // Knock-Back; Dragon's Breath throws back what it strikes at its prop chance
    let knockback = kind === 'melee' ? Math.max(0, Math.min(100, this.windows?.info(weapon)?.knockback || 0)) : 0;
    if (POWER_KNOCKBACK.has(skillId)) knockback += ld?.prop || 0;
    if (DRAGONS_BREATH.has(skillId)) knockback = ld?.prop || 0;
    // a Paladin's Charged Blow does Advanced Charge's damage % once it is learned
    const cbLd = skillId === CHARGED_BLOW && this.stats?.job === 122 && sb.level(ADVANCED_CHARGE)
      ? { ...ld, damage: sb.levelData(ADVANCED_CHARGE)?.damage || ld?.damage } : null;
    const phys = !!weapon && skillId !== SNIPE && !ld?.fixdamage && !OWN_DAMAGE.has(skillId) && (kind === 'ranged' || kind === 'melee')
      && !!weaponDamage(wcat % 100, kind === 'ranged', pose, skillId, this.stats?.job || 0);
    let out = targets.map((m, place) => {
      const dmg = [], crits = [];
      for (let i = 0; i < lines; i++) {
        if (sp && i >= half) {
          const src = dmg[i - half], info = m.src?.info || {};
          const missed = this.accuracyMiss(info, Math.max(0, (info.level || 0) - (this.stats?.level || 1)), m);
          dmg.push(src > 0 && !missed ? this.partnerHit(src, (skillId ? sp.y : sp.x) || 0) : 0); crits.push(crits[i - half]);
          continue;
        }
        // Heaven's Hammer strikes for 1: the server does its real damage a moment later
        if (skillId === HEAVENS_HAMMER) { dmg.push(1); crits.push(false); continue; }
        // Bamboo Rain: the monster's max HP (30% of it on a boss); Rage of Pharaoh: its max HP; Combo Tempest: 1 on
        // anything but a boss (the server finishes it)
        const maxHp = Number(m.src?.info?.maxHP) || 0, boss = !!Number(m.src?.info?.boss);
        if (BAMBOO_RAINS.has(skillId)) { dmg.push(boss ? Math.trunc(maxHp * 0.3) : maxHp); crits.push(false); continue; }
        if (PHARAOHS.has(skillId)) { dmg.push(maxHp); crits.push(false); continue; }
        // a monster Combo Tempest froze takes its max HP from any physical blow, which can't miss
        if ((phys || skillId === COMBO_TEMPEST) && m.frozen && m.statusArt?.get(COMBO_TEMPEST)?.second & 0x100) { dmg.push(maxHp); crits.push(false); continue; }
        if (skillId === COMBO_TEMPEST && !boss) { dmg.push(1); crits.push(false); continue; }
        if (mx) { dmg.push(...mx.damage(m)); crits.push(...dmg.map(() => false)); break; }
        if (phys) { const h = this.physicalHit(m, wcat % 100, skillId, cbLd || ld, kind === 'ranged', pose, ammo, crit, opts.charge, i); dmg.push(h.d); crits.push(h.c); continue; }
        if (fixedPhys) { dmg.push(this.fixedMiss(m) ? 0 : ld.fixdamage); crits.push(false); continue; }
        // a spell: its own formula; the monster's fixedDamage then stands in for any damage it does
        if (kind === 'magic' && this.net) {
          const h = this.magicHit(m, skillId, ld, opts.charge || 0, targets.length + (opts.healMembers || 0));
          const fixed = Number(m.src?.info?.fixedDamage) || 0;
          dmg.push(h.d > 0 && fixed > 0 ? fixed : h.d); crits.push(h.c);
          continue;
        }
        const c = skillId === SNIPE || (!!crit && Math.random() * 100 < crit.rate);
        let d = roll();
        if (kind === 'magic' && !ld?.fixdamage && takenPct(m)) d = Math.trunc((d * (takenPct(m) + 100)) / 100);
        dmg.push(c && skillId !== SNIPE ? Math.round((d * (pct + crit.dmg)) / pct) : d); crits.push(c);
      }
      const scale = skillId === ARROW_BOMB ? (ld?.x || 100) / 100 : skillId === CHAIN_LIGHTNING ? CHAIN_FALLOFF[Math.min(place, 5)]
        : PIERCE_SCALE[skillId] ? PIERCE_SCALE[skillId] ** place : 1;
      if (scale !== 1) for (let i = 0; i < dmg.length; i++) dmg[i] = Math.trunc(dmg[i] * scale);
      if (!skillHurts(m, skillId)) dmg.fill(0);
      return { mob: m, oid: m.oid, x: Math.round(m.x), y: Math.round(m.y), dmg, crit: crits };
    });
    // an Arrow Bomb that misses its first monster doesn't go off
    if (skillId === ARROW_BOMB && out[0]?.dmg[0] === 0) out = out.slice(0, 1);
    const projectile = kind === 'ranged' || (skillId && sb?.node(skillId)?.ball && kind !== 'melee' && skillId !== CHAIN_LIGHTNING && !SWEEPS.has(skillId)) ||
      skillId % 10000000 === 1000;
    // a spell without a projectile takes its monsters in a random order (Chain Lightning: along its chain)
    if (kind === 'magic' && !projectile && skillId !== CHAIN_LIGHTNING) for (let i = 0; i < out.length; i++) { const j = Math.floor(Math.random() * out.length); [out[i], out[j]] = [out[j], out[i]]; }
    // where each blow strikes its monster's body: along the shot's line, or within the swing's reach
    // (a blast placed elsewhere - a grenade - by its own box; a swing that reached out to its range, by that range)
    const reach0 = opts.area ? null : !plan && kind === 'melee' && !opts.mobs ? this.attackBox(kind, skillId, lv, pose, charge) : null;
    const reachBox = opts.area || (reach0 && { left: reach0.x1, right: reach0.x2, top: reach0.top, bottom: reach0.bottom });
    const swingRange = RANGE_SWINGS.has(skillId) && this.skills.levelData(skillId, lv)?.range;
    if (reachBox && !opts.area && swingRange) { if (p.facingRight) reachBox.right = Math.max(reachBox.right, p.x + swingRange); else reachBox.left = Math.min(reachBox.left, p.x - swingRange); }
    // (a spell's through its box or its ball's line)
    const spellBox = kind === 'magic' && !opts.area ? this.spellStrikeBox(skillId, lv, pose, charge) : null;
    const hitAt = (i, m) => {
      const pt = plan?.targets[i];
      if (pt?.hx !== undefined) return { x: pt.hx, y: pt.hy };
      const box = reachBox || spellBox;
      return box && typeof m.hitBox === 'function' ? this.hitPoint(m, box) : null;
    };
    for (const [i, t] of out.entries()) {
      // where it struck, kept as the client keeps it for the hit art: from the monster as it stands as the attack goes
      // out; and the art's facing - the way you face, Thunder Bolt's and Heal's first half of their monsters the other
      // way, the ultimates' always the one way
      const struck = hitAt(i, t.mob);
      t.at = struck && { dx: struck.x - Math.round(t.mob.x), dy: struck.y - Math.round(t.mob.y) };
      t.flip = ULTIMATE_SPELLS.has(skillId) ? false : (skillId === 2201005 || skillId === HEAL) && i < Math.trunc(out.length / 2) ? !p.facingRight : p.facingRight;
      t.mob.pendingHits = (t.mob.pendingHits || 0) + 1;
      // Final Charge and Rush: carried to a spot past where you stand - their reach (Rush's 35px and 0-19px further),
      // and as far again as the monster's frame origin is from its left
      const cDir = p.facingRight ? 1 : -1, cOrigin = Math.max(0, t.mob.node?.origin?.[0] || 0), cRand = () => Math.floor(Math.random() * 20);
      if (skillId === FINAL_CHARGE) t.carry = { type: 5, x: Math.round(p.x + cDir * (cOrigin - (ld?.lt?.[0] || 0))) };
      else if (RUSH_DASH.has(skillId)) t.carry = { type: 5, x: Math.round(p.x + cDir * (cRand() - (ld?.lt?.[0] || 0) + 35 + cOrigin)) };
      // Rolling Spin: one that isn't a boss thrown out to its range on its own side of you (0-19px further, less 10, and
      // as far again as its frame's origin is from its left)
      else if (skillId === ROLLING_SPIN && !t.mob.src?.info?.boss) {
        const side = Math.trunc(t.mob.x) < Math.trunc(p.x) ? -1 : 1;
        t.carry = { type: 6, side, x: Math.trunc(p.x) + side * (cRand() + (Number(ld?.range) || 0) + cOrigin - 10) };
      }
      // Final Toss: one that isn't a boss and walks or jumps (not a flyer, nor one that only stands) is tossed up, but
      // not on a map under water
      else if (skillId === FINAL_TOSS && !t.mob.src?.info?.boss && t.mob.canMove && !t.mob.flying && Number(this.map?.info?.swim) !== 1) t.toss = true;
      const land = () => {
        const last = lineDelay(skillId, t.dmg.length - 1, ...this.lineTiming(p));
        this.linesLanded(t.mob, last);
        if (--t.mob.pendingHits <= 0 && !t.mob.queuedKill) this.releaseDrops(t.mob);   // no kill came after all
        if (t.mob.pendingHits <= 0 && t.mob.queuedKill) {               // the killing blow: hit, then die
          t.mob.takeDamage(t.dmg.reduce((a, b) => a + b, 0)); this.flinchLines(t.mob, t.dmg, !p.facingRight, knockback, hypnotized(t.mob) ? null : p, skillId, t.carry, t.toss); if (!NO_NUMBERS.has(skillId)) this.damageNumbers(t.mob, mx ? foldLines(t.dmg) : t.dmg, 'sent', skillId, t.crit, ...this.lineTiming(p)); this.playHitEffect(skillId, t.mob, p, t.dmg, looks[i] ?? null, cash, t.at, t.lead ? 'sound' : 'both', t.flip); this.aranComboHit(t.dmg.reduce((a, b) => a + b, 0));
          this.after(last, () => { if (t.mob.queuedKill) this.finishKill(t.mob); });   // it dies after its last line lands
          return;
        }
        t.mob.takeDamage(t.dmg.reduce((a, b) => a + b, 0)); this.flinchLines(t.mob, t.dmg, !p.facingRight, knockback, hypnotized(t.mob) ? null : p, skillId, t.carry, t.toss); if (!NO_NUMBERS.has(skillId)) this.damageNumbers(t.mob, mx ? foldLines(t.dmg) : t.dmg, 'sent', skillId, t.crit, ...this.lineTiming(p)); this.playHitEffect(skillId, t.mob, p, t.dmg, looks[i] ?? null, cash, t.at, t.lead ? 'sound' : 'both', t.flip);
        this.aranComboHit(t.dmg.reduce((a, b) => a + b, 0));
        if (t.mob.kind === 'Mob' && !hypnotized(t.mob)) t.mob.chase(p);   // a struck monster comes after you (not a Hypnotized one)
      };
      // the hit (or the shot) comes when the swing connects, not when it starts
      // when each lands goes to the server too (it holds the monster's drops until then)
      if (plan) { t.delay = hitDelay + plan.targets[i].delay; this.after(t.delay, land); }
      else if (projectile && kind === 'magic') {
        // a spell's ball: from 50px in front of you, 28px up, to where it meets the monster's body, 1.5ms a px; the
        // blow (and the time in the packet) comes as it arrives
        const way = this.spellFlight(p, spellAt || { x: t.mob.x, y: t.mob.y - 28 });
        t.delay = hitDelay + way.ms;
        this.after(hitDelay, () => this.shoot(skillId, p, t.mob, 0, null, way));
        this.after(t.delay, land);
      }
      // (Storm Break, Vampire, Combo Tempest: nothing flies, the blow comes with the swing)
      else if (projectile && SHOTLESS.has(skillId)) { t.delay = hitDelay; this.after(hitDelay, land); }
      else if (projectile && COMBO_BALLS.has(skillId)) { t.delay = hitDelay + Math.trunc(Math.abs(t.mob.x - p.x)); this.after(t.delay, land); }
      else if (projectile) { t.delay = hitDelay; this.after(hitDelay, () => this.shoot(skillId, p, t.mob, kind === 'ranged' ? ammo : 0, land)); }
      else {
        const base = SWEEP_STRIKES.has(skillId) ? Math.trunc(Math.abs(Math.trunc(p.x) - Math.trunc(t.mob.x)) * 1.5 + hitDelay)
          : hitDelay + hitWave(i, kind, skillId);
        // Barrage, Double Uppercut and Corkscrew Blow put their lines' times in place of the swing's (lineDelay counts
        // them from the attack itself); the packet carries the client's time for the target either way (wireDelay)
        t.delay = AT_SEND.has(skillId) ? 0 : base;
        t.wire = wireDelay(skillId, t.dmg.length, base, this.lineTiming(p)[1], weapon);
        // (Meteor Shower's and Blizzard's blows come 360ms after the time their art goes by)
        this.after(t.delay + (LATE_BLOWS.has(skillId) && this.hitTimeOf(skillId) === null ? 360 : 0), land);
      }
      if (skillId === CHAIN_LIGHTNING) this.chainLink(hitDelay + hitWave(i, kind, skillId), i ? out[i - 1].mob : null, t.mob, p, skillId);
      // a hit art with a hitAfter starts that far ahead of the blow (Meteor Shower's 1800ms...), as the client queues it
      if (looks[i] == null) looks[i] = this.hitIndex(skillId, p);
      t.lead = skillId !== HEAVENS_HAMMER ? this.hitLead(skillId, looks[i] ?? null) : 0;
      if (t.lead) this.after(Math.max(0, t.delay - t.lead), () => this.playHitEffect(skillId, t.mob, p, t.dmg, looks[i] ?? null, cash, t.at, 'art', t.flip));
    }
    // the ultimates' rain over their box, Explosion's and Big Bang's bursts
    if (kind === 'magic') this.spellArt(skillId, lv, p, charge);
    if (plan) { plan.partner = !!sp; plan.art = cash || ammo; this.shotFx(plan, p, skillId, ld, ammo, hitDelay); }
    else if (uses && ammo) this.throwItem(p, ammo, out[0]?.mob || null, out[0]?.delay ?? hitDelay, uses.each ? lines : 1);
    // Combo Smash / Fenrir: their ball flies its whole range (piercing, as the client sends it), 1ms a px, struck or not
    if (COMBO_BALLS.has(skillId)) {
      const d = p.facingRight ? 1 : -1, sx = Math.round(p.x), sy = Math.round(p.y) - 28, ex = sx + d * (ld?.range || 450);
      this.after(hitDelay, () => this.fly(skillId, 0, sx, sy, ex, sy, p, Math.abs(ex - sx)));
    }
    else if (projectile && !out.length && kind === 'magic') {
      const way = this.spellFlight(p, clip || { x: Math.round(p.x) + (p.facingRight ? 300 : -300), y: Math.round(p.y) - 28 });
      this.after(hitDelay, () => this.shoot(skillId, p, null, 0, null, way));
    }
    // a shot with nothing to strike (one whose plan flies its own arrows has them in the air already: see shotFx)
    else if (projectile && !out.length && !plan?.arrows && !SHOTLESS.has(skillId)) this.after(hitDelay, () => this.shoot(skillId, p, clip && { ...clip, point: true }, kind === 'ranged' ? ammo : 0, null));
    // Fire Demon, Ice Demon, Fire Strike: their one ball sweeps the box, monsters or none
    if (SWEEPS.has(skillId)) {
      const reachX = Math.abs(Number(ld?.lt?.[0] ?? ld?.lt?.x) || 0), x = Math.round(p.x), y = Math.round(p.y) - 28, dir = p.facingRight ? 1 : -1;
      const way = { sx: x + dir * 50, sy: y, tx: x + dir * reachX, ty: y, ms: Math.trunc(reachX * 1.5) };
      this.after(hitDelay, () => this.shoot(skillId, p, null, 0, null, way));
    }
    if (MAGIC_AT_ONCE.has(skillId)) this.teleportLock = performance.now() + TELEPORT_AFTER_ULTIMATE;
    if (heal && !out.length) return true;   // no undead in reach: only the heal went out
    this.catchBreath();   // any attack that goes out (5s before a channel change, a chair...)
    // each monster it strikes shows its HP bar (and name) for 5s from now (see Vfx.drawWorld)
    { const now = performance.now(); for (const t of out) if (t.mob?.kind === 'Mob') { t.mob.myHitAt = now; t.mob.hpShownUntil = now + 5000; } }
    this.net?.attack(kind, { targets: out, lines: mx ? Math.min(15, mx.mesos.length) : lines, skill: skillId, stance: spellAct && !opts.stance && pose === spellAct[1] ? spellAct[0] : this.actionId(opts.stance || pose, kind === 'ranged'), facingLeft: !p.facingRight,
      speed: this.attackSpeed(skillId), charge, display: opts.stage2 ? 0x20 : 0, attackType: Number(this.windows?.info(weapon)?.attack) || 0,
      mesos: mx?.mesos.map((d) => ({ oid: d.oid, mask: out.reduce((b, t, i) => (i < 8 && mx.touches(t.mob, d) ? b | (1 << i) : b), 0) })), pos: p, delay: Math.round(hitDelay) });
    if (aranPole) this.aranPlainAt = performance.now() + this.frameTime(pose, this.look.frameCount(pose)) + 400;
    // the guild boss field's pulley turns when a close-range swing reaches it
    if (this.net && kind === 'melee' && this.guildBoss) this.after(hitDelay, () => this.guildBoss?.swing(this.attackBox(kind, skillId, lv, pose)));
    // Assaulter: straight to the floor 200px ahead, leaving its trail where you stood
    if (skillId === ASSAULTER) {
      const from = { x: p.x, y: p.y, right: p.facingRight }, mark = this.moveMark(7);
      if (this.blinkAhead(-(ld?.lt?.[0] || 200))) {
        this.moveEvent = mark;
        this.playBasicEff('Assaulter/remain', from.x, from.y, from.right); this.playBasicEffOn('Assaulter/effect', p, p.facingRight);
      }
    }
    // Boomerang Step: unseen and untouchable for its pose, and not again until 500ms after
    if (skillId === BOOMERANG_STEP) {
      const len = this.frameTime(pose, this.look.frameCount(pose)) * scale;
      this.boomerangUntil = performance.now() + len; this.boomerangLock = this.boomerangUntil + 500;
    }
    // Assassinate: once its first pose ends, if it found a monster, the finishing blow from 100px ahead
    if (skillId === ASSASSINATE && !opts.stage2 && out.length) {
      const first = out[0].mob, len = this.frameTime(pose, this.look.frameCount(pose)) * scale;
      this.after(len, () => {
        const mark = this.moveMark(8);
        if (this.dead || this.weaponId() !== weapon || !this.blinkAhead(-(ld?.lt?.[0] || 100))) return;
        this.moveEvent = mark;
        this.attack(ASSASSINATE, 'melee', { stage2: true, pose: 'assassinationS', prefer: first });
      });
    }
    if (RUSH_DASH.has(skillId) && out.length) this.startRush(ld);
    // Final Charge, when it struck (and its first monster isn't a flyer up in the air): still 60ms, then 90ms ahead at an
    // eighth of its reach a step, then 180ms slowing down
    if (skillId === FINAL_CHARGE && out.length && !((out[0].mob?.flying || out[0].mob?.jumping) && !out[0].mob?.fh)) {
      const v = (p.facingRight ? 1 : -1) * Math.abs(Math.trunc((ld?.lt?.[0] || 0) / 8));
      if (v) this.rush = { steps: [{ type: 1, v: 0, ms: 60 }, { type: 0, v, ms: 90 }, { type: 2, v, ms: 180 }], acc: 0 };
    }
    this.blowMoves(skillId, ld, out, lv, hitDelay);
    if (REUSE[skillId] && (!REUSE_ON_HIT.has(skillId) || out.length)) {
      const len = opts.held ? 0 : this.frameTime(pose, this.look.frameCount(pose)) * scale;
      this.reuseAt = { ...this.reuseAt, [skillId]: performance.now() + len + REUSE[skillId] };
    }
    if (SHAKERS.has(skillId)) this.startShake(skillId, 400, hitDelay);
    if (skillId && !opts.final && !opts.held) this.rollFinalAttack(skillId, wcat % 100, hitDelay, pose, scale);
    return true;
  }

  /**
   * Meso Explosion: the mesos lying in its box that you may pick up (yours, your party's, or anyone's), up to its
   * attackCount, smallest first; the monsters (up to mobCount) within 50px of any of them. Each meso by a monster is a
   * line of x x 50 x 0.5-1.0 x (amount <= 1000 ? (amount x 0.82 + 28) / 5300 : amount / (amount + 5250)).
   */
  mesoExplosionPlan(p, lv, ld) {
    const box = this.skillBox(p, MESO_EXPLOSION, lv), mine = this.player.id, party = this.party?.id;
    const max = Math.max(1, Math.min(20, ld?.attackCount || 1));
    const mesos = [...this.drops.values()].filter((d) => d.meso && d.landed && !d.pickedBy && box
      && d.x >= box.left && d.x <= box.right && d.y >= box.top && d.y <= box.bottom
      && (d.type === 0 ? d.owner === mine : d.type === 1 ? d.owner === party : true)).slice(0, max).sort((a, b) => a.id - b.id);
    const touches = (m, d) => { const h = m.hitBox(true); return h.right >= d.x - 50 && h.left <= d.x + 50 && h.bottom >= d.y - 50 && h.top <= d.y + 50; };
    const mobs = this.targetMobs().filter((m) => mesos.some((d) => touches(m, d))).slice(0, Math.max(1, Math.min(15, ld?.mobCount || 1)));
    const damage = (m) => mesos.slice(0, 15).filter((d) => touches(m, d)).map((d) => {
      const a = d.id, ratio = a <= 1000 ? (a * 0.82 + 28) / 5300 : a / (a + 5250);
      return Math.max(1, Math.trunc(50 * (ld?.x || 0) * ratio * (0.5 + Math.random() * 0.5)));
    });
    return { mesos, mobs, damage, touches };
  }
  /** Band of Thieves' hit art per monster: hit/0 on the first, the others hit/1..x shuffled. */
  thiefLooks(id, n) {
    const x = this.skills.node(id)?.level?.[1] ? Math.max(1, Object.keys(this.skills.node(id).hit || {}).length - 1) : 5;
    const rest = Array.from({ length: x }, (_, i) => i + 1);
    for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    return [0, ...Array.from({ length: Math.max(0, n - 1) }, (_, i) => rest[i % rest.length])];
  }
  /** A meso blowing up (Meso Explosion): it goes after `delay` ms with the skill's hit art, the sound at most every 90ms. */
  explodeMeso(oid, delay) {
    this.after(delay, async () => {
      const d = this.drops.get(oid);
      if (!d) return;
      this.drops.delete(oid);
      const now = performance.now();
      if (now - (this.lastMesoBoom || 0) > 89) { this.lastMesoBoom = now; sfx.play(`Skill/${pad(MESO_EXPLOSION, 7)}/Hit`); }
      const node = Game.fxNode((await this.skills?.ensure(MESO_EXPLOSION))?.hit);
      if (!node) return;
      const anim = new Anim(node, false);
      await this.assets.preload(anim.frames);
      this.fx.push({ anim, x: d.x, y: d.y, flip: false });
    });
  }
  /** Rush: dash ahead (see RUSH_DASH); what it struck is carried ahead as each blow lands (see the targets' carry). */
  startRush(ld) {
    const p = this.player, dir = p.facingRight ? 1 : -1, v = dir * Math.abs(Math.trunc((ld?.lt?.[0] || 0) / 8));
    this.rush = { steps: [{ type: 0, v, ms: 90 }, { type: 2, v, ms: 180 }], acc: 0 };
    this.rushLock = performance.now() + RUSH_LOCK;
  }
  /**
   * After a blow that struck something: Corkscrew Blow carries you about 130px ahead and Backspin Blow about 129px back
   * (in 30ms steps along the floor, with pauses), throwing what they struck - and didn't kill - ahead of you or behind
   * you as each blow lands, and lock them
   * and Rush for 1.45s / 1.96s; Snatch pulls what it struck to you; Barrage pushes its monster 17, 6, 6, 6, 6 and 27px
   * as its blows land and steps you 14px ahead at 720ms. Recoil Shot jumps you back whether it struck or not.
   */
  blowMoves(skillId, ld, targets, lv, hitDelay) {
    const p = this.player, dir = p.facingRight ? 1 : -1, mobs = targets.map((t) => t.mob);
    const wait = (ms) => ({ type: 1, v: 0, ms }), step = (v) => ({ type: 0, v: v * dir, ms: DASH_TICK });
    // a struck monster is moved as its blow lands - not one the blow killed (the server's kill is in by then), nor a boss
    const standing = (m) => m.alive && !m.dying && !m.queuedKill && !m.src?.info?.boss;
    const onLanding = (fn) => { for (const t of targets) this.after((t.delay ?? hitDelay) + 1, () => { if (standing(t.mob)) fn(t.mob); }); };
    // thrown dx px ahead of you (behind, when negative), 0-19px further out, from where you stood
    const x0 = p.x;
    const throwTo = (dx) => onLanding((m) => m.startPull({ x: x0 + dir * (dx + Math.sign(dx) * Math.floor(Math.random() * 20)), stop: 0 }));
    if (skillId === RECOIL_SHOT) {
      const n = Math.floor(lv / 4), impact = (v, k) => (k > 0 ? (v < k ? Math.min(v + k, k) : v) : (v > k ? Math.max(v + k, k) : v));
      if (p.fh) p.y = Math.floor(p.y - 1);
      p.fh = null;
      p.vx = impact(p.vx || 0, -dir * (250 + 40 * n)); p.vy = impact(p.vy || 0, -(250 + 20 * n));
      return;
    }
    if (!mobs.length) return;
    if (CORKSCREWS.has(skillId)) {
      this.rush = { steps: [step(109), wait(90), step(9), wait(90), step(6), wait(90), step(4), wait(90), step(2)], acc: 0 };
      this.rushLock = performance.now() + CORKSCREW_LOCK;
      throwTo(-(ld?.lt?.[0] || 0) + 35);
    } else if (skillId === BACKSPIN) {
      this.rush = { steps: [wait(480), step(-120), wait(90), step(-6), wait(90), step(-2), wait(90), step(-1)], acc: 0 };
      this.rushLock = performance.now() + BACKSPIN_LOCK;
      throwTo(-(15 + (ld?.rb?.[0] || 0)));
    } else if (skillId === SNATCH) {
      onLanding((m) => m.startPull({ x: x0, stop: 0 }));
    } else if (skillId === NINJA_STORM) {
      // pushed out to its range (and 0-19px more, less 5, plus half its width) on its own side of you, when struck
      for (const t of targets) {
        if (!(t.dmg?.[0] > 0)) continue;
        this.after((t.delay ?? hitDelay) + 1, () => {
          const m = t.mob;
          if (!standing(m)) return;
          const b = m.hitBox(), side = m.x < x0 ? -1 : 1, out = (Number(ld?.range) || 0) + Math.floor(Math.random() * 20) - 5 + (b.right - b.left) / 2;
          m.startPull({ x: Math.round(x0 + side * out), stop: 0 });
        });
      }
    } else if (BARRAGES.has(skillId)) {
      const m = mobs[0], timing = this.lineTiming(p), at = targets[0].delay ?? hitDelay;
      BARRAGE_PUSH.forEach((px, i) => this.after(at + lineDelay(skillId, i, ...timing), () => {
        if (standing(m)) m.startPull({ x: m.x + dir * px, stop: 0 });
      }));
      this.rush = { steps: [wait(720), step(14)], acc: 0 };
    }
  }
  /** The floor nearest (x, y) within `reach` px up or down. */
  floorNear(x, y, reach) {
    const down = this.map.fh.below(x, y, reach), up = this.map.fh.below(x, y - reach, reach);
    const dy = (f) => (f ? Math.abs(Footholds.yAt(f, x) - y) : Infinity);
    return dy(down) <= dy(up) ? down : up;
  }
  /** A path element of kind `cmd` where you stand now, taking no time (Assaulter's 7, Assassinate's 8), for the next send. */
  moveMark(cmd) {
    const p = this.player;
    return { kind: 'mark', el: { cmd, x: Math.round(p.x), y: Math.round(p.y), fh: p.fh?.id || 0, stance: this.currentStance(), duration: 0 } };
  }
  /** Move straight to the floor `dx` px ahead (within 80px up or down); false when there is none. */
  blinkAhead(dx) {
    const p = this.player, x = p.x + (p.facingRight ? dx : -dx), fh = this.floorNear(x, p.y, 80);
    if (!fh) return false;
    p.x = x; p.y = Footholds.yAt(fh, x); p.fh = fh; p.vx = 0; p.vy = 0;
    return true;
  }
  /** One 30ms step of the dash: along the floor within the step's length up or down, or the dash ends. */
  rushStep() {
    const r = this.rush, p = this.player, step = r.steps[0];
    if (!step) { this.rush = null; return; }
    if (step.ms <= 0) { r.steps.shift(); return this.rushStep(); }
    step.ms -= DASH_TICK;
    if (step.type === 1) return;   // a pause
    if (!step.v) { this.rush = null; return; }
    if (step.type === 2) step.v = Math.trunc(step.v * 0.8);
    const x = p.x + step.v, reach = Math.max(Math.abs(step.v), step.type === 2 ? 0 : 30);
    const down = this.map.fh.below(x, p.y, reach), up = this.map.fh.below(x, p.y - reach, reach);
    const dy = (f) => (f ? Math.abs(Footholds.yAt(f, x) - p.y) : Infinity), fh = dy(down) <= dy(up) ? down : up;
    if (!fh) { this.rush = null; return; }
    p.x = x; p.y = Footholds.yAt(fh, x); p.fh = fh;
  }
  /**
   * A skill's Final Attack (see FINAL_POSES): the first learned one listed for the weapon you hold, at its prop chance,
   * a third of the way from the blow to the end of the pose.
   */
  rollFinalAttack(skillId, wtype, hitDelay, pose, scale) {
    const sb = this.skills, list = sb.node(skillId)?.finalAttack;
    if (!list) return;
    const now = Date.now(), wpn = this.weaponId();
    for (const [id, types] of Object.entries(list)) {
      const fa = Number(id), ld = sb.level(fa) && sb.levelData(fa);
      if (!ld || !Object.values(types).includes(wtype)) continue;
      if (BUFFED_FINALS.has(fa) && !this.buffs.some((b) => b.source === fa && b.until > now)) continue;
      if (Math.floor(Math.random() * 101) > (ld.prop || 0)) return;
      let total = 0;
      for (let i = 0; i < this.look.frameCount(pose); i++) total += this.look.delay(pose, i);
      const at = hitDelay + (total * scale - hitDelay) / 3;
      this.after(at, () => {
        if (this.dead || this.weaponId() !== wpn) return;
        const ranged = RANGED_WEAPONS.has(Math.floor(wpn / 10000));
        const poses = (FINAL_POSES[this.look.weapon?.info?.attack] || []).filter((a) => this.look.has(a));
        const finalPose = poses[Math.floor(Math.random() * poses.length)];
        this.attack(fa, ranged ? 'ranged' : 'melee', { final: true, pose: finalPose, from: ranged ? 65 : undefined });
      });
      return;
    }
  }

  /** Chain Lightning's bolt from one link to the next, timed to arrive as the hit lands. */
  /**
   * One link of Chain Lightning, as the client draws it: from `at` ms for 270ms, a beam from 25px in front of you and
   * 28px up (after the first, the middle of the monster before) to the middle of this one (each body joined with a
   * frame ago), placed when it is cast - pieces of its ball art (one of its three at random each) every 48px along the
   * line, centred on its middle and turned to its angle (whole degrees).
   */
  chainLink(at, from, to, p, skillId) {
    const ball = this.skills?.node(skillId)?.ball || {};
    const arts = ['0', '1', '2'].map((k) => ball[k]).filter((a) => a && typeof a === 'object');
    if (!arts.length) return;
    const mid = (m) => { const b = m.hitBox(true); return { x: Math.trunc((b.left + b.right) / 2), y: Math.trunc((b.top + b.bottom) / 2) }; };
    let a = from ? mid(from) : { x: Math.round(p.x) + (p.facingRight ? 25 : -25), y: Math.round(p.y) - 28 }, b = mid(to);
    if (a.x > b.x) [a, b] = [b, a];
    const deg = a.x === b.x ? (a.y >= b.y ? 270 : 90) : Math.trunc(Math.atan((b.y - a.y) / (b.x - a.x)) * 57.295791433133);
    const rad = deg * 2 * 0.008726644444444445, n = Math.trunc(Math.trunc(Math.hypot(b.x - a.x, b.y - a.y)) / 48) + 1, half = Math.trunc(n / 2);
    const pieces = [];
    for (let i = 0; i < n; i++) {
      const x = Math.trunc(Math.cos(Math.abs(deg) * 2 * 0.008726644444444445) * (i - half) * 48 + (a.x + b.x) * 0.5);
      const y = Math.trunc(Math.sin(rad) * (i - half) * 48 + (a.y + b.y) * 0.5);
      pieces.push({ art: arts[Math.floor(Math.random() * 3) % arts.length], x, y });
    }
    for (const art of arts) this.assets.preload(frames(art));
    this.after(at, () => {
      const until = performance.now() + 270;
      for (const s of pieces) this.fx.push({ anim: new Anim(s.art, false), x: s.x, y: s.y, flip: false, angle: rad, keep: () => performance.now() < until });
    });
  }

  /** A Flame Gear's box (its lt/rb where you stand) overlaps one already burning. */
  flameGearBlocked(lv) {
    const r = this.skills.range(FLAME_GEAR, lv), p = this.player;
    if (!r) return false;
    const box = { left: p.x + r.lt[0], top: p.y + r.lt[1], right: p.x + r.rb[0], bottom: p.y + r.rb[1] };
    return [...(this.mists?.values() || [])].some((m) => m.skill === FLAME_GEAR &&
      m.left < box.right && box.left < m.right && m.top < box.bottom && box.top < m.bottom);
  }

  /**
   * Attack speed, as v83 does it: every frame of an attack lasts (speed + 10) / 16 of its delay, where
   * speed is the weapon's attackSpeed (2 fastest .. 10 slowest, 6 normal) plus a booster's value (a skill or an item,
   * -1 to -4) and Speed Infusion's; Double Stab is two faster still.
   */
  attackSpeed(skillId = 0) {
    // a spell (Heal too) goes at 6 and its booster, whatever the wand or staff; anything else at the weapon's speed,
    // its booster and Speed Infusion
    const magic = !!skillId && (skillId === HEAL || this.skills?.kind(skillId, this.weaponId()) === 'magic');
    let speed = magic ? 6 : this.windows?.info(this.weaponId())?.attackSpeed ?? 6;
    const now = Date.now(), active = (this.buffs || []).filter((b) => b.until > now);
    const booster = active.findLast((b) => b.booster !== undefined || BOOSTERS.has(b.source));
    if (booster) speed += booster.booster ?? -2;
    if (!magic) speed += active.findLast((b) => b.infusion)?.infusion || 0;
    if (skillId === DOUBLE_STAB) speed -= 2;
    return Math.max(2, Math.min(10, speed));
  }
  attackScale(speed = this.attackSpeed()) { return (speed + 10) / 16; }
  /**
   * The speed a skill's pose goes at: `usual`, unless the editor gave the skill a time you stand still for (poseTime,
   * in ms), which the whole pose is then fitted to. What it hits is still hit when its art gets there.
   */
  poseScale(id, pose, usual, look = this.look) {
    const ms = id ? Number(this.skills?.node(id)?.poseTime) : 0;
    if (!(ms > 0) || !look?.has(pose)) return usual;
    let len = 0; for (let i = 0; i < look.frameCount(pose); i++) len += look.delay(pose, i);
    return len > 0 ? ms / len : usual;
  }
  /** How long after a cast the same skill can be cast again, in ms, where the editor says so (castAgain); else 0: once its pose is over. */
  castAgainOf(id) { const ms = id ? Number(this.skills?.node(id)?.castAgain) : 0; return ms > 0 ? Math.max(100, ms) : 0; }
  /** A skill was cast from the key of `base`: when it can be again, if the editor says so. */
  noteCast(id, base) {
    const ms = this.castAgainOf(id), at = performance.now() + ms;
    this.again = ms ? { base, at, pose: this.player.attack } : null;
    if (!ms) return;
    this.reuseAt = { ...this.reuseAt, [id]: at };
    if (TELEPORTS.has(id)) this.teleportLock = at;
  }
  /** The key of the skill cast last is down and it can be cast again: its pose, or the wait after walking out of it, ends here. */
  castAgainNow() {
    const a = this.again, p = this.player;
    if (!a || performance.now() < a.at || (p.attack && p.attack !== a.pose) || this.pressedSkill() !== a.base) return;
    this.again = null; this.attackLock = 0;
    if (p.attack) { p.attack = null; this.freeMove = null; }
  }
  /** When a skill hits (or its shot leaves), in ms from its cast, where the editor gave it a time (hitTime); else null: its pose's own. */
  hitTimeOf(id) {
    const ms = id ? this.skills?.node(id)?.hitTime : undefined;
    return ms === undefined || !(Number(ms) >= 0) ? null : Number(ms);
  }
  /**
   * When one can walk out of a skill's pose, for a skill the editor made so (moveAfter: 'cast', at once, or 'hit', once
   * its blow lands): { pose, at, end } on the clock; null for every other, whose pose holds you to its end.
   */
  moveFrom(id, pose, scale, look = this.look, artScale = scale) {
    const after = id ? this.skills?.node(id)?.moveAfter : null;
    if (!after || !look?.has(pose)) return null;
    let len = 0; for (let i = 0; i < look.frameCount(pose); i++) len += look.delay(pose, i);
    const now = performance.now();
    return { pose, at: now + (after === 'hit' ? this.hitTimeOf(id) ?? look.attackDelay(pose) * artScale : 0), end: now + len * scale };
  }
  /** Walks out of the pose, if it can be: true once out. Nothing else can be cast until the pose would have been over. */
  leavePose() {
    const p = this.player, f = this.freeMove, now = performance.now();
    if (!f || f.pose !== p.attack || now < f.at) return false;
    this.attackLock = f.end; this.freeMove = null; p.attack = null;
    return true;
  }
  /**
   * The frame a swing's afterimage (its trail) plays on; when it lands is the look's attackDelay. A skill with its own
   * trail for the weapon (Over Swing's hidden swings: frame 0, frame 6) plays it on that trail's own frame.
   */
  hitFrame(action, kind, skillId = 0) {
    const last = Math.max(0, this.look.frameCount(action) - 1);
    if (kind === 'ranged') return Math.min(1, last);
    if (kind === 'magic') return last;
    const own = skillId && this.skills?.node(skillId)?.afterimage?.[this.windows?.info(this.weaponId())?.afterImage]?.[action];
    const node = own || this.afterimage?.[this.afterimageLevel()]?.[action];
    const keys = node ? Object.keys(node).filter((k) => /^\d+$/.test(k)).map(Number) : [];
    return keys.length ? Math.min(...keys) : last;
  }
  /** Milliseconds from the start of an action to the start of frame n (unscaled). */
  frameTime(action, n) { let t = 0; for (let i = 0; i < n; i++) t += this.look.delay(action, i); return t; }

  defaultAttackAction(kind) {
    // an Aran (or a Legend) with a polearm swings one of its three polearm swings, which its attack chain follows
    const job = this.stats?.job || 0;
    if ((Math.floor(job / 100) === 21 || job === 2000) && Math.floor(this.weaponId() / 10000) % 100 === 44) {
      return POLEARM_SWINGS[Math.floor(Math.random() * POLEARM_SWINGS.length)];
    }
    return (kind === 'ranged' && this.look.shootAction()) || this.look.attackAction();
  }
  /**
   * A fixed-damage skill misses by level alone: your level x 100 / (255 + 150 per level the monster has over you), times
   * 0.7-1.3, under its avoid (with its avoid buff, as every miss check).
   */
  fixedMiss(m) {
    const info = m.src?.info || {}, lv = this.stats?.level || 1, over = Math.max(0, (info.level || 0) - lv);
    const hit = (lv * 100) / (over * 150 + 255), r = hit * (0.7 + Math.random() * 0.6);
    return r < Math.min(999, Math.max(0, (info.eva || 0) + this.mobBuff(m, 5)));
  }
  /**
   * One damage line of a physical attack (shot or close up) on monster m:
   *  - it misses when your accuracy x 100 / (255 + 10 per level the monster has over you), times 0.7-1.3, is under
   *    its avoid (a GM's blows up close never miss and ignore the level gap; its shots don't);
   *  - the weapon's main stat is rolled between it x mastery and itself (mastery: (the mastery skill's value x 5 +
   *    10)% x 0.9), then (main x the weapon's multiplier + its other stats) x attack / 100 (see weaponDamage);
   *  - 1% less per level the monster has over you; its element: weak x1.5, strong x0.5, immune x0 (for Inferno and
   *    Blizzard only x% of that change); less 50-60% of its defence;
   *  - then the skill's damage %, and a critical adds its extra % of the line before the skill's %; Blizzard can't
   *    crit. Barrage's 5th line does double and its 6th four times; a charged skill (Piercing Arrow) does
   *    (charge ms x 90 / its longest charge + 10)%.
   */
  physicalHit(m, cat, skillId, ld, shot, pose, ammoId, crit, charge = 0, line = 0, touch = false) {
    const info = m.src?.info || {}, rand = (lo, hi) => lo + Math.random() * (hi - lo), now = Date.now(), job = this.stats?.job || 0;
    // Ninja Storm's blows land only at its prop chance
    if (skillId === NINJA_STORM && Math.random() * 100 >= (ld?.prop ?? 100)) return { d: 0, c: false };
    if (guarded(m)) return { d: 0, c: false };
    if (immuneTo(m, WEAPON_IMMUNE)) return { d: 1, c: false };
    // a GM's swings never miss and ignore the level gap (not a touch attack's)
    const exempt = !shot && !touch && Math.floor((job % 1000) / 100) === 9;
    const over = exempt ? 0 : Math.max(0, (info.level || 0) - (this.stats?.level || 1));
    if (!exempt && this.accuracyMiss(info, over, m)) return { d: 0, c: false };
    if (skillId === SHADOW_MESO) return this.shadowMesoHit(info, ld, over);
    // Aran's blows are all swings; Rush and Blast swing three times in five; Brandish's second blow swings
    const aran = Math.floor(job / 100) === 21 || job === 2000;
    const asSwing = aran || (RUSHES.has(skillId) && Math.random() < 0.6) || (BRANDISHES.has(skillId) && line === 1);
    const f = weaponDamage(cat, shot, pose, skillId, job, asSwing);
    let mastery = f.mastery;
    if (mastery === undefined) {
      const ms = touch ? null : masterySkills(cat, shot, skillId, job), val = (id) => (this.skills.level(id) ? this.skills.levelData(id)?.mastery || 0 : 0);
      const over = (ms?.over || []).map(val).find((v) => v) || 0;
      const first = (ms?.first || []).map(val).find((v) => v) || 0;
      const v = Math.max(over || first + (ms?.plus || []).reduce((a, id) => a + val(id), 0), touch ? 0 : this.madeMastery());
      mastery = (v * 5 + 10) * 0.009;
    }
    const main = this.totalStat(f.main), roll = rand(main * mastery, main);
    let d = ((roll * f.mult + f.sec.reduce((a, k) => a + this.totalStat(k), 0)) * this.attackWatk(shot ? ammoId : 0)) / f.div;
    if ((skillId === 5211004 || skillId === 5211005) && Math.floor(ammoId / 1000) !== (skillId === 5211004 ? 2331 : 2332)) d *= 0.5;
    if (over) d = ((100 - over) * d) / 100;
    const elem = skillId && this.skills.node(skillId)?.elemAttr;
    const vs = elem && new RegExp(`${elem.toUpperCase()}(\\d)`).exec(info.elemAttr || '')?.[1];
    if (vs) {
      const p = PART_ELEMENT.has(skillId) ? (ld?.x || 0) / 100 : 1;
      d = vs === '1' ? d * (1 - p) : vs === '2' ? d * (1 - p * 0.5) : vs === '3' ? Math.min(199999, Math.max(d, d * (1 + p * 0.5))) : d;
    }
    // a charge: its damage %, then its element at z% of the usual
    const held = this.activeCharge();
    if (held) {
      d = (d * (held.ld.damage || 100)) / 100;
      const cv = new RegExp(`${held.elem}(\\d)`).exec(info.elemAttr || '')?.[1], p = (held.ld.z || 0) / 100;
      d = cv === '1' ? d * (1 - p) : cv === '2' ? d * (1 - p * 0.5) : cv === '3' ? Math.min(199999, Math.max(d, d * (1 + p * 0.5))) : d;
    }
    const pdd = IGNORE_DEFENCE.has(skillId) ? 0 : Math.min(1999, Math.max(0, (info.PDDamage || 0) + this.mobBuff(m, 1)));
    const base = Math.trunc(d - rand(pdd * 0.5, pdd * 0.6));
    // Flamethrower and Ice Splitter add Elemental Boost's damage % to their own once it is learned
    let pct = Number(ld?.damage) || 0;
    if (pct && CAPSULES[skillId] && this.skills.level(ELEMENTAL_BOOST)) pct += Number(this.skills.levelData(ELEMENTAL_BOOST)?.damage) || 0;
    d = pct ? (base * pct) / 100 : base;
    const combo = this.comboPercent(skillId);
    if (combo > 0) d = (d * combo) / 100;
    // a critical: Critical Shot / Throw, Sharp Eyes, and Stun Mastery on a stunned monster (+its prop and damage)
    let rate = crit?.rate || 0, extra = crit ? crit.dmg + 100 : 0;
    const stun = this.skills.level(STUN_MASTERY) && (m.status?.second & 0x80) && this.skills.levelData(STUN_MASTERY);
    if (stun) { rate += Math.max(0, Math.min(100, stun.prop || 0)); extra += stun.damage || 0; }
    const c = rate > 0 && extra > 0 && skillId !== BLIZZARD && Math.random() * 100 < rate;
    if (c) d += ((extra - 100) * base) / 100;
    if (this.mobBuff(m, 14) && skillId !== 1311005) d = (d * this.mobBuff(m, 14)) / 100;   // its weapon defence up (%), but for Sacrifice
    // Assassinate: x(seconds in Dark Sight, up to its time, / 3 + 1)
    if (skillId === ASSASSINATE) d *= Math.floor(Math.min(this.assassinSec || 0, ld?.time || 0) / 3) + 1;
    // Wind Walk and Vanish (out of Dark Sight) strike harder
    const buffed = (ids) => (this.buffs || []).some((b) => ids.includes(b.source) && b.until > now);
    if (buffed([WIND_WALK])) d = (d * (this.skills.levelData(WIND_WALK)?.damage || 100)) / 100;
    if (this.skills.level(VANISH) && buffed(DARK_SIGHTS)) d = (d * (this.skills.levelData(VANISH)?.damage || 100)) / 100;
    if (charge) d = (d * (Math.floor((charge * 90) / PIERCE_HOLD) + 10)) / 100;   // 10% + 90% of the hold, in whole %
    // Berserk: a Dark Knight at x% of max HP or less does (its damage + 100)% up close
    const berserk = !shot && job === 132 && this.skills.level(BERSERK) && this.skills.levelData(BERSERK);
    if (berserk && (this.stats?.hp || 0) <= ((berserk.x || 0) * this.maxHpShown()) / 100) d = (d * ((berserk.damage || 0) + 100)) / 100;
    if (BARRAGES.has(skillId)) d *= line === 4 ? 2 : line === 5 ? 4 : 1;
    if (!c && m.status?.second & HARD_SKIN) return { d: 0, c: false };   // Hard Skin: only criticals get through
    // Bullseye: x% more on the monster Homing Beacon marked, once it is learned
    if (m === this.beaconMob && this.skills.level(BULLSEYE)) d = (d * ((Number(this.skills.levelData(BULLSEYE)?.x) || 0) + 100)) / 100;
    d = (d * this.dojoPower()) / 100;
    return { d: Math.min(199999, Math.max(1, Math.trunc(d))), c };
  }
  /**
   * One damage line of a spell on monster m:
   *  - a guard stops it, magic immunity lets 1 through; a fixed-damage spell then misses by level alone (fixedMiss);
   *  - otherwise it misses when a roll of 50-120% of your magic accuracy, (INT / 10 + LUK / 10) x 5 x 100 / (255 + 10
   *    per level the monster has over you), is under the monster's avoid;
   *  - your magic is INT plus your gear's (and Dragon Soul's), to 1999, plus the magic buff, to 1999;
   *  - Heal: (the members and monsters it reaches x 0.3 + 1) x its hp% x (1.5 x a roll of 20-80% of INT + LUK) x
   *    magic x 0.005, shared among them; any other spell: (3.3 x a roll of magic x mastery to magic + (0.058 x
   *    magic)^2 + INT / 2) x its mad%, mastery being (the skill's, or an Evan's Magic Mastery's, x 5 + 10) x 0.9%;
   *  - Element Amplification's y%; the monster's element (weak x1.5, strong x0.5, immune x0; Element Composition half
   *    and half of its two); less 50-60% of its magic defence;
   *  - a critical (Sharp Eyes, an Evan's Critical Magic) x (1 + its extra %); a Weakness passive's damage % on its own
   *    monster; a charge (Big Bang) x (held ms x 90 / its longest + 10)%; Hard Skin stops all but criticals; Bullseye
   *    x% more; the weapon's elemental magic % (incRMA*, else elemDefault); the monster's damage-taken buff;
   *  - held to 1-199999.
   */
  magicHit(m, skillId, ld, charge = 0, reached = 1) {
    const info = m.src?.info || {}, now = Date.now(), job = this.stats?.job || 0, sb = this.skills;
    const rand = (a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b); return lo + Math.random() * (hi - lo); };
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), num = (v) => Number(v) || 0;
    const buff = (k) => Math.max(0, ...(this.buffs || []).filter((b) => b[k] && b.until > now).map((b) => b[k]));
    if (guarded(m)) return { d: 0, c: false };
    if (immuneTo(m, MAGIC_IMMUNE)) return { d: 1, c: false };
    if (ld?.fixdamage) return { d: this.fixedMiss(m) ? 0 : ld.fixdamage, c: false };
    const INT = this.totalStat('int'), LUK = this.totalStat('luk'), lv = this.stats?.level || 1;
    const over = Math.max(0, (info.level || 0) - lv), acc = ((Math.floor(INT / 10) + Math.floor(LUK / 10)) * 5 * 100) / (over * 10 + 255);
    if (rand(acc * 0.5, acc * 1.2) < clamp((info.eva || 0) + this.mobBuff(m, 5), 0, 999)) return { d: 0, c: false };
    const soul = sb.level(DRAGON_SOUL) ? num(sb.levelData(DRAGON_SOUL)?.mad) : 0;
    const MAD = clamp(clamp(INT + this.equipStat('matk') + soul, 0, 1999) + buff('matk'), 0, 1999);
    const k = (num(sb.level(EVAN_MAGIC_MASTERY) ? sb.levelData(EVAN_MAGIC_MASTERY)?.mastery : Math.max(num(ld?.mastery), this.madeMastery())) * 5 + 10) * 0.009;
    let d = skillId === HEAL
      ? ((reached * 0.3 + 1) * num(ld?.hp) * 0.01 * (1.5 * rand(INT * 0.2, INT * 0.8) + LUK) * MAD * 0.005) / reached
      : (3.3 * rand(MAD * k, MAD) + (0.058 * MAD) ** 2 + INT * 0.5) * num(ld?.mad) * 0.01;
    // Element Amplification: its job's own (the first for 211, 212; a later job of the same line takes it too)
    const amp = AMPLIFIERS.find((id) => { const req = Math.floor(id / 10000); return Math.floor(job / 10) === Math.floor(req / 10) && job % 10 >= req % 10 && sb.level(id); });
    d = ((amp ? num(sb.levelData(amp)?.y) : 100) * d) * 0.01;
    const digit = (e) => num(new RegExp(`${e}(\\d)`).exec(info.elemAttr || '')?.[1]);
    const vs = (v, a) => (a === 1 ? 0 : a === 2 ? v * 0.5 : a === 3 ? Math.min(Math.max(v, v * 1.5), 199999) : v);
    const elem = String(sb.node(skillId)?.elemAttr || 'p').toUpperCase();
    if (skillId === FP_COMPOSITION) d = vs(d / 2, digit('F')) + vs(d / 2, digit('S'));
    else if (skillId === IL_COMPOSITION) d = vs(d / 2, digit('L')) + vs(d / 2, digit('I'));
    else d = vs(d, digit(elem));
    const mdd = clamp((info.MDDamage || 0) + this.mobBuff(m, 3), 0, 1999);
    d -= rand(mdd * 0.5, mdd * 0.6);
    if (this.mobBuff(m, 15)) d *= this.mobBuff(m, 15) * 0.01;   // its magic defence up (%)
    const se = (this.buffs || []).find((b) => b.sharpEyes && b.until > now)?.sharpEyes;
    let rate = clamp(se?.rate || 0, 0, 100), cdmg = se?.dmg || 0;
    if ((Math.floor(job / 100) === 22 || job === 2001) && sb.level(CRITICAL_MAGIC)) { const cm = sb.levelData(CRITICAL_MAGIC); rate += num(cm?.prop); cdmg += num(cm?.damage); }
    // (a made buff's or passive's critical damage is what it adds, in %; the game's own counts from 100)
    let more = cdmg > 0 ? (cdmg < 100 ? cdmg : cdmg - (cdmg <= 200 ? 100 : 200)) : 0;
    for (const p of sb.madePassives(this.weaponId())) { rate += num(p.critRate); more += num(p.critDamage); }
    const c = rate > 0 && (cdmg > 0 || more > 0) && Math.random() * 100 < rate;
    if (c) d *= 1 + more * 0.01;
    // Pig's, Stump's and Slime's Weakness (your line's own): their damage % on their monster
    const line = beginnerOf(job);
    for (const id of [9000, 9001, 9002].map((x) => line * 10000 + x)) if (sb.level(id) && num(sb.node(id)?.mobCode) === m.spawn?.id) d *= num(sb.levelData(id)?.damage) * 0.01;
    if (charge) d *= (Math.floor((charge * 90) / (BIG_BANGS.has(skillId) || EVAN_CHARGES.has(skillId) ? 1000 : 2000)) + 10) * 0.01;
    if (!c && m.status?.second & HARD_SKIN) return { d: 0, c: false };
    if (m === this.beaconMob && sb.level(BULLSEYE)) d *= (num(sb.levelData(BULLSEYE)?.x) + 100) * 0.01;
    const wi = this.windows?.info?.(this.weaponId()), key = { I: 'incRMAI', F: 'incRMAF', L: 'incRMAL', S: 'incRMAS', H: 'incRMAH' }[elem];
    if (wi && key) { const w = Number(wi[key] ?? wi.elemDefault ?? 100); d *= (w > 0 ? w : 0) * 0.01; }
    if (takenPct(m)) d *= (takenPct(m) + 100) * 0.01;
    d *= this.dojoPower() * 0.01;
    return { d: Math.trunc(clamp(d, 1, 199999)), c };
  }
  /** What the Dojo's Power Explosion makes of your damage, in %, while it lasts (100 without it). */
  dojoPower() { const now = Date.now(); return this.buffs?.find((b) => b.dojoPower && b.until > now)?.dojoPower || 100; }
  /** Your accuracy x 100 / (255 + 10 a level the monster has over you), x 0.7-1.3, under its avoid: a miss. */
  accuracyMiss(info, over, m = null) {
    const now = Date.now(), accBuff = Math.max(0, ...(this.buffs || []).filter((b) => b.acc && b.until > now).map((b) => b.acc));
    const acc = Math.min(999, Math.max(0, this.accuracy() + accBuff)), hit = (acc * 100) / (over * 10 + 255);
    return hit * (0.7 + Math.random() * 0.6) < Math.min(999, Math.max(0, (info.eva || 0) + (m ? this.mobBuff(m, 5) : 0)));
  }
  /** A Shadow Partner line: pct% of the line it follows, then Wind Walk and Vanish over again. */
  partnerHit(src, pct) {
    const now = Date.now(), buffed = (ids) => (this.buffs || []).some((b) => ids.includes(b.source) && b.until > now);
    let d = Math.trunc((src * pct) / 100);
    if (buffed([WIND_WALK])) d = (d * (this.skills.levelData(WIND_WALK)?.damage || 100)) / 100;
    if (this.skills.level(VANISH) && buffed(DARK_SIGHTS)) d = (d * (this.skills.levelData(VANISH)?.damage || 100)) / 100;
    return Math.max(1, Math.trunc(d));
  }
  /** Your Shadow Partner buff's level data, if it is on. */
  partner() {
    const now = Date.now(), b = this.buffs?.find((x) => SHADOW_PARTNERS.includes(x.source) && x.until > now);
    return b ? this.skills.levelData(b.source) || {} : null;
  }
  /**
   * Shadow Meso: its meso cost x 0.5-1.5, x10, and at its prop chance (100 + x)% of that as a critical; less 1% a level
   * the monster has over you, by element, never by defence.
   */
  shadowMesoHit(info, ld, over) {
    const m = ld?.moneyCon || 0, rand = (lo, hi) => lo + Math.random() * (hi - lo);
    let d = Math.trunc(rand(m * 0.5, m * 1.5)) * 10;
    const c = Math.random() * 100 < (ld?.prop || 0);
    if (c) d = (d * ((ld?.x || 0) + 100)) / 100;
    if (over) d = ((100 - over) * d) / 100;
    const elem = this.skills.node(SHADOW_MESO)?.elemAttr;
    const vs = elem && new RegExp(`${elem.toUpperCase()}(\\d)`).exec(info.elemAttr || '')?.[1];
    if (vs) d = vs === '1' ? 0 : vs === '2' ? d * 0.5 : vs === '3' ? Math.min(199999, d * 1.5) : d;
    return { d: Math.max(1, Math.trunc(d)), c };
  }
  /** Weapon attack: equipment, attack buffs, Bow Expert / Marksman Boost and a shot's ammo, at most 1999. */
  attackWatk(ammoId) {
    const now = Date.now();
    // a full Energy Charge's pad counts as the attack buff when it is higher
    const ec = Math.floor((this.stats?.job || 0) / 1000) === 1 ? THUNDER_ENERGY_CHARGE : ENERGY_CHARGE;
    const ecPad = (this.energy || 0) >= FULL_ENERGY && this.skills.level(ec) ? Number(this.skills.levelData(ec)?.pad) || 0 : 0;
    // equipment plus Blessing of the Fairy's x (your base attack), then the attack buff
    let w = this.watk() + this.passive(this.blessingId(), 'x') + Math.max(0, ecPad, ...(this.buffs || []).filter((b) => b.watk && b.until > now).map((b) => b.watk));
    for (const id of [3120005, 3220004]) if (this.skills.owns(id)) w += this.skills.levelData(id)?.x || 0;
    if (ammoId) w += this.windows?.info(ammoId)?.incPAD || 0;
    return Math.min(1999, w);
  }
  /**
   * Where a shot from (sx, sy) to (ex, ey) is stopped by a foothold (Footholds.shotStop, by the group of the floor you
   * last stood on - kept in the air and on a ladder); null when nothing stops it.
   */
  shotBlocked(sx, sy, ex, ey) {
    return this.map.fh.shotStop(sx, sy, ex, ey, this.player.zMass ?? 0);
  }
  /** Monsters that can be struck: not one the server has already killed while our blows were on their way. */
  liveMobs() { return this.map.life.filter((m) => m.kind === 'Mob' && m.alive && !m.dying && !m.queuedKill && m.oid !== undefined && m.hasBody && !this.carnivalAlly(m)); }
  /** A monster within a ranged weapon's swing, so a held shot gives way to the swing (never with Combat.NoWhack). */
  swingsClose() { return !config.noWhack && this.findTargets('melee', 0, 0, 1, this.look.attackAction(), CLOSE_REACH).length > 0; }
  /** Where a ranged weapon's swing ends in front of you (65px at most): a shot starts from there. */
  closeReach(action) {
    const lt = this.afterimage?.[this.afterimageLevel()]?.[action]?.lt;
    return Math.max(0, Math.min(CLOSE_REACH, lt ? -lt[0] : CLOSE_REACH));
  }
  /** The monsters your attacks can reach: the live ones, never a Hypnotized one, nor one only monsters hurt (info/damagedByMob). */
  targetMobs() { return this.liveMobs().filter((m) => !hypnotized(m) && !Number(m.src?.info?.damagedByMob)); }
  /**
   * How far a shot flies: the skill's range, else 300px for a bow or crossbow plus The Eye of Amazon's, 200px for a
   * claw plus Keen Eyes', 200px for a gun.
   */
  shotRange(skillId, lv, wcat) {
    if (TAUNTS.has(skillId)) return TAUNT_RANGE;
    const r = skillId ? this.skills.levelData(skillId, lv)?.range : 0;
    if (r > 0) return r;
    const cygnus = Math.floor((this.stats?.job || 0) / 1000) === 1;
    const extra = (id) => this.skills.levelData(id)?.range || 0;
    if (wcat === 145 || wcat === 146) return 300 + extra(cygnus ? 13000001 : 3000002);
    if (wcat === 147) return 200 + extra(cygnus ? 14000001 : 4000001);
    return wcat === 149 ? 200 : NO_AMMO_SHOTS.has(skillId) && skillId % 10000 >= 8000 ? 300 : 0;   // (one of your own that any weapon can shoot)
  }
  /**
   * The first monster a shot meets along its line (y), from `from` px in front out to `range`: checked in 20px steps,
   * each reaching a quarter of its distance from you up and down.
   */
  firstOnLine(ent, from, range, y) {
    const dir = ent.facingRight ? 1 : -1, mobs = this.targetMobs();
    for (let d = from; d < range; d += 20) {
      const a = ent.x + dir * d, b = ent.x + dir * Math.min(d + 20, range), lo = Math.min(a, b), hi = Math.max(a, b), s = Math.floor(d / 4);
      const hit = mobs.filter((m) => { const h = m.hitBox(true); return h.right > lo && h.left < hi && h.bottom > y - s && h.top < y + s; });
      if (hit.length) return hit.sort((p, q) => Math.abs(p.x - ent.x) - Math.abs(q.x - ent.x))[0];
    }
    return null;
  }
  /**
   * Where an attack's area strikes a monster: the area pulled onto its body (at least a pixel in), then the middle
   * of where the two meet - on a boss, the part of it the blow reaches.
   */
  hitPoint(m, area) {
    const b = m.hitBox();
    if (!area) return { x: Math.trunc((b.left + b.right) / 2), y: Math.trunc((b.top + b.bottom) / 2) };
    let { left, right, top, bottom } = area;
    if (left >= b.right) left = b.right - 1; else if (right <= b.left) right = b.left + 1;
    if (top >= b.bottom) top = b.bottom - 1; else if (bottom <= b.top) bottom = b.top + 1;
    const l = Math.max(left, b.left), r = Math.min(right, b.right), t = Math.max(top, b.top), u = Math.min(bottom, b.bottom);
    return { x: Math.trunc((l + r) / 2), y: Math.trunc((t + u) / 2) };
  }
  /** A skill's lt/rb box around someone, turned the way they face. */
  skillBox(ent, skillId, lv) {
    const r = this.skills.range(skillId, lv);
    if (!r) return null;
    const [left, right] = ent.facingRight ? [ent.x - r.rb[0], ent.x - r.lt[0]] : [ent.x + r.lt[0], ent.x + r.rb[0]];
    return { left, right, top: ent.y + r.lt[1], bottom: ent.y + r.rb[1] };
  }
  mobsIn(box, x, y, except = null) {
    if (!box) return [];
    return this.targetMobs().filter((m) => {
      if (m === except) return false;
      const h = m.hitBox(true);
      return h.right >= box.left && h.left <= box.right && h.bottom >= box.top && h.top <= box.bottom;
    }).sort((p, q) => Math.hypot(p.x - x, p.y - y) - Math.hypot(q.x - x, q.y - y));
  }
  /**
   * Where a shot from `ent` goes and when each monster it strikes is hit (ms after it leaves). It flies 28px up from
   * the feet, from `from` px in front out to `range`:
   *  - most stop at the first monster in the way (firstOnLine);
   *  - piercing shots strike up to mobCount along the line, within their reach above and below, as the arrow passes;
   *  - Arrow Rain and Arrow Eruption strike up to mobCount in the skill's box;
   *  - Arrow Bomb, Inferno and Blizzard blast up to mobCount - 1 more in the skill's box around the first they strike.
   *  - Invisible Shot, Flamethrower, Ice Splitter and Torpedo strike up to mobCount in the skill's box, each as a shot
   *    flying to it would (Torpedo's one torpedo goes on to the box's far edge);
   *  - Energy Orb's orb strikes the first on the line, then hops from monster to monster (see ENERGY_ORB).
   * mobs: the monsters another player's shot struck (nothing is searched for).
   */
  shotPlan(ent, skillId, lv, ld, range, from, mobs = null) {
    if (SHIP_SHOTS.has(skillId)) from = SHIP_SHOT_FROM;
    const dir = ent.facingRight ? 1 : -1, y = Math.round(ent.y) - 28, sx = ent.x + dir * from, count = ld?.mobCount || 1;
    const plan = { lv, sx, sy: y, ex: ent.x + dir * range, ey: y, targets: [], arrows: !RAIN_SHOTS.has(skillId) };
    // where on the body it strikes, as the client works it out: the middle of the shot's line across the body (pulled
    // 1px into it); the arrow flies there and the blow comes as it gets there (1.5ms a px across)
    const line = { left: Math.min(sx, plan.ex), right: Math.max(sx, plan.ex), top: y, bottom: y + 1 };
    const strike = (m, delay, area = line) => { const hp = this.hitPoint(m, area); return { mob: m, x: hp.x, y: hp.y, hx: hp.x, hy: hp.y, delay: delay ?? flightMs(hp.x - sx) }; };
    if (BOX_LINE_SHOTS.has(skillId)) {
      const box = this.skillBox(ent, skillId, lv);
      plan.targets = (mobs || this.mobsIn(box, ent.x, ent.y).slice(0, count)).map((m) => ({ mob: m, x: m.x, y: m.y, delay: flightMs(m.x - sx) }));
      plan.arrows = skillId === TORPEDO;
      if (box) plan.ex = dir > 0 ? box.right : box.left;
      return plan;
    }
    if (skillId === ENERGY_ORB) {
      const first = mobs ? mobs[0] : this.firstOnLine(ent, from, range, y);
      if (!first) return plan;
      plan.arrows = false; plan.orb = [];
      let t = 0, px = ent.x + dir * 25, py = y;
      for (const m of mobs || this.orbChain(first, count, dir)) {
        const h = m.hitBox(true), cx = (h.left + h.right) / 2, cy = (h.top + h.bottom) / 2, dur = Math.hypot(cx - px, cy - py) * ORB_MS_PER_PX;
        plan.orb.push({ sx: px, sy: py, tx: cx, ty: cy, at: t, dur });
        t += dur; px = cx; py = cy;
        plan.targets.push({ mob: m, x: cx, y: cy, delay: t });
      }
      return plan;
    }
    if (RAIN_SHOTS.has(skillId)) {
      const box = this.skillBox(ent, skillId, lv);
      plan.targets = (mobs || this.mobsIn(box, ent.x, ent.y).slice(0, count)).map((m) => strike(m, RAIN_DELAY, box || line));
      return plan;
    }
    const spread = PIERCING_SHOTS.get(skillId);
    if (spread !== undefined) {
      const box = { left: Math.min(sx, plan.ex), right: Math.max(sx, plan.ex), top: y - spread, bottom: y + 1 + spread };
      const found = mobs || this.mobsIn(box, sx, y).slice(0, count);
      plan.targets = found.map((m) => strike(m)).sort((p, q) => (p.x - q.x) * dir);
      return plan;
    }
    const first = mobs ? mobs[0] : this.firstOnLine(ent, from, range, y);
    if (!first) return plan;
    const hit = strike(first);
    plan.ex = hit.x; plan.ey = hit.y;
    plan.targets.push(hit);
    const blast = BLAST_SHOTS.get(skillId);
    if (blast) {
      const r = this.skills.range(skillId, lv);
      // the blast goes off around where the shot struck the body
      const box = r && { left: hit.hx + r.lt[0], right: hit.hx + r.rb[0], top: hit.hy + r.lt[1], bottom: hit.hy + r.rb[1] };
      const others = mobs ? mobs.slice(1) : this.mobsIn(box, hit.hx, hit.hy, first).slice(0, count - 1);
      others.forEach((m, i) => { const hp = this.hitPoint(m, box); plan.targets.push({ mob: m, x: m.x, y: m.y, hx: hp.x, hy: hp.y, delay: hit.delay + blast(i + 1) }); });
      plan.blast = box;
    } else if (mobs) for (const m of mobs.slice(1)) plan.targets.push(strike(m));
    return plan;
  }
  /**
   * Energy Orb's monsters after the first: each time the nearest to the last (by where they stand) in the 150px ahead
   * of it, 150px up or down, and no further than 400px past the first.
   */
  orbChain(first, count, dir) {
    const chain = [first];
    while (chain.length < count) {
      const last = chain[chain.length - 1];
      const box = dir > 0 ? { left: last.x, right: Math.min(last.x + ORB_HOP, first.x + ORB_REACH) }
        : { left: Math.max(last.x - ORB_HOP, first.x - ORB_REACH), right: last.x };
      box.top = last.y - ORB_HOP; box.bottom = last.y + ORB_HOP;
      const next = this.mobsIn(box, last.x, last.y).filter((m) => !chain.includes(m))
        .sort((a, b) => Math.hypot(a.x - last.x, a.y - last.y) - Math.hypot(b.x - last.x, b.y - last.y))[0];
      if (!next) break;
      chain.push(next);
    }
    return chain;
  }


  /**
   * The attack key on an event field (Snowball, Coconut): your weapon's plain swing (lying down, the prone stab) at no
   * monster or reactor, sent as a close-range attack that hit nothing, with where you stand. Returns the first of
   * `rects` the swing's afterimage box reaches (-1 for none: a swing with no afterimage box reaches nothing) and when
   * the blow lands (ms), or null when you couldn't swing.
   * needHit (reactors): only swings when one of them is in reach, and takes the first that is in front of you (else
   * the last in reach).
   */
  fieldAttack(rects, needHit = false) {
    const p = this.player;
    if (this.dead || p.ladder) return null;
    const mt = this.morphTpl();
    if (mt && !p.morphView?.dropped) {
      if (mt.hide) { this.net?.cancelBuff(5101007); return null; }   // swinging ends the Oak Barrel
      if (!mt.superman) return null;
    }
    const ds = this.darkSight();
    if (ds && !this.skills.level(VANISH)) {   // only brings you out of Dark Sight
      if (!ds.leaving) { ds.leaving = true; this.playSkillEffect(ds.source, p); this.net?.cancelBuff(ds.source); }
      return null;
    }
    const prone = !!p.fh && this.downHeld() && this.look.has('proneStab');
    const pose = prone ? 'proneStab' : this.look.attackAction();
    let hit = -1;
    const s = this.afterimage?.[this.afterimageLevel()]?.[pose];
    if (s?.lt && s?.rb) {
      const [x1, x2] = p.facingRight ? [p.x - s.rb[0], p.x - s.lt[0]] : [p.x + s.lt[0], p.x + s.rb[0]];
      const top = p.y + s.lt[1], bottom = p.y + s.rb[1];
      const reaches = (r) => r && r.left < r.right && r.top < r.bottom
        && Math.max(r.left, x1) < Math.min(r.right, x2) && Math.max(r.top, top) < Math.min(r.bottom, bottom);
      if (!needHit) hit = rects.findIndex(reaches);
      else {
        for (let i = 0; i < rects.length; i++) {
          if (!reaches(rects[i])) continue;
          hit = i;
          // "in front", as the client works it out: the box's middle (negated facing left) against your x
          if (Math.trunc((rects[i].left + rects[i].right) / 2) * (p.facingRight ? 1 : -1) - Math.round(p.x) >= 0) break;
        }
      }
    }
    if (needHit && hit < 0) return null;
    p.attack = pose; p.frame = 0; p.frameT = 0; p.action = pose; this.freeMove = null;
    const scale = p.attackScale = this.attackScale(this.attackSpeed(0)), trailAt = this.hitFrame(pose, 'melee');
    this.after(this.frameTime(pose, trailAt) * scale, () => { this.playAfterimage(pose, trailAt, 0); this.playWeaponSound(p); });
    this.catchBreath();
    this.net?.attack('melee', { targets: [], lines: 1, stance: this.actionId(pose), facingLeft: !p.facingRight, speed: this.attackSpeed(0), at: p });
    return { hit, delay: Math.round(this.look.attackDelay(pose) * scale) };
  }

  /** The box an attack reaches: the skill's lt/rb, else the swing's afterimage box, else a default per kind. */
  attackBox(kind, skillId, lv, action, charge = 0) {
    const p = this.player;
    if (BIG_BANGS.has(skillId)) {
      const w = 100 + Math.floor(charge / 50), h = 75 + Math.floor((charge * 3) / 200);
      return { x1: p.x - w, x2: p.x + w, top: p.y - h, bottom: p.y + h };
    }
    // a swing reaches as far as its afterimage's box (lt/rb), as in the client: a skill's own for the weapon when it
    // has one (Over Swing's and Full Swing's hidden swings), otherwise the weapon's by mastery
    const own = kind === 'melee' && action && skillId && this.skills?.node(skillId)?.afterimage?.[this.windows?.info(this.weaponId())?.afterImage]?.[action];
    const swing = kind === 'melee' && action ? (own?.lt && own?.rb ? own : null) || this.afterimage?.[this.afterimageLevel()]?.[action] : null;
    const r = (!RANGE_SWINGS.has(skillId) && skillId && this.skills.range(skillId, lv)) || (swing?.lt && swing?.rb ? swing : null) || ({
      melee: { lt: [-90, -70], rb: [10, 5] }, ranged: { lt: [-420, -80], rb: [0, 10] }, magic: { lt: [-330, -80], rb: [0, 10] },
    })[kind];
    const [x1, x2] = p.facingRight ? [p.x - r.rb[0], p.x - r.lt[0]] : [p.x + r.lt[0], p.x + r.rb[0]];
    return { x1, x2, top: p.y + r.lt[1], bottom: p.y + r.rb[1] };
  }

  /**
   * The client's limit on acting from one spot: from within 5px across and 149px up or down of where its count began,
   * `limit` more go out (attacks 100, the party and area buffs 20), then each is refused, silently, until you have
   * moved off it (the count then starts afresh there). True when this one may go.
   */
  spotAllows(which, limit) {
    const p = this.player, x = Math.trunc(p.x), y = Math.trunc(p.y), s = ((this.spots ??= {})[which] ??= { x: 0, y: 0, n: 0 });
    if (Math.abs(s.x - x) > 5 || Math.abs(s.y - y) > 149) { s.x = x; s.y = y; s.n = 0; return true; }
    if (s.n >= limit) return false;
    s.n++;
    return true;
  }
  /**
   * Heal's undead, as the client finds them: its box at 0.6 of its size (each edge cut toward zero, turned the way you
   * face), going through the monsters in the order they came, only the undead counted, up to its mobCount (1-15) less
   * the party members it healed (one at least).
   */
  healTargets(lv, members) {
    const ld = this.skills.levelData(HEAL, lv) || {}, { left, right, top, bottom } = this.healBox(lv);
    const cap = Math.max(1, Math.max(1, Math.min(15, Number(ld.mobCount) || 1)) - members);
    const meets = (m) => { const b = m.hitBox(true); return Math.max(b.left, left) < Math.min(b.right, right) && Math.max(b.top, top) < Math.min(b.bottom, bottom); };
    return this.targetMobs().filter((m) => Number(m.src?.info?.undead)).sort((a, b) => (a.spawnSeq || 0) - (b.spawnSeq || 0)).filter(meets).slice(0, cap);
  }
  /** Heal's box: its lt/rb at 0.6 (each edge cut toward zero), turned the way you face, where you stand. */
  healBox(lv) {
    const p = this.player, ld = this.skills.levelData(HEAL, lv) || {}, x = Math.round(p.x), y = Math.round(p.y);
    const lt = ld.lt || [0, 0], rb = ld.rb || [0, 0];
    let l = Math.trunc(Number(lt[0] ?? lt.x) * 0.6), r = Math.trunc(Number(rb[0] ?? rb.x) * 0.6);
    if (p.facingRight) [l, r] = [-r, -l];
    return { left: x + l, right: x + r, top: y + Math.trunc(Number(lt[1] ?? lt.y) * 0.6), bottom: y + Math.trunc(Number(rb[1] ?? rb.y) * 0.6) };
  }
  /**
   * The area a spell's blows strike its monsters through, as the client takes each one's point (the middle of where it
   * overlaps the body, see hitPoint): Heal's box, an area spell's box, else the line its ball flies along - 28px up,
   * 50 to 300px in front, a pixel high (Chain Lightning's too).
   */
  spellStrikeBox(skillId, lv, pose, charge) {
    const p = this.player;
    if (skillId === HEAL) return this.healBox(lv);
    if (AREA_SPELLS.has(skillId)) { const b = this.attackBox('magic', skillId, lv, pose, charge); return { left: b.x1, right: b.x2, top: b.top, bottom: b.bottom }; }
    const dir = p.facingRight ? 1 : -1, x = Math.round(p.x), y = Math.round(p.y) - 28;
    return { left: Math.min(x + dir * 50, x + dir * 300), right: Math.max(x + dir * 50, x + dir * 300), top: y, bottom: y + 1 };
  }
  /**
   * Mobs inside the skill's lt/rb box (or a default reach), as the client finds them: going through its monsters in the
   * order they came into the map, the first `count` whose body (now joined with a frame ago) overlaps the box. A swing's
   * and a shot's are then put front to back along the way you face, by where each is struck.
   */
  findTargets(kind, skillId, lv, count, action = null, maxReach = Infinity, charge = 0) {
    const p = this.player;
    if (kind === 'magic' && skillId && !AREA_SPELLS.has(skillId)) return this.spellTargets(skillId, count);
    let { x1, x2, top, bottom } = this.attackBox(kind, skillId, lv, action, charge);
    // maxReach: how far in front it goes at most (a ranged weapon's swing)
    if (p.facingRight) x2 = Math.max(x1 + 1, Math.min(x2, p.x + maxReach)); else x1 = Math.min(x2 - 1, Math.max(x1, p.x - maxReach));
    // a monster is in it when its body (now joined with a frame ago) overlaps the box - overlaps, not just meets
    const mobs = this.targetMobs().sort((a, b) => (a.spawnSeq || 0) - (b.spawnSeq || 0));
    const inside = (m) => { const b = m.hitBox(true); return Math.max(b.left, x1) < Math.min(b.right, x2) && Math.max(b.top, top) < Math.min(b.bottom, bottom); };
    // Slash Blast, Coma, Charged Blow: only once something is inside the ordinary swing do they reach out to their range
    const reach = RANGE_SWINGS.has(skillId) && this.skills.levelData(skillId, lv)?.range;
    if (reach && mobs.some(inside)) { if (p.facingRight) x2 = Math.max(x2, p.x + reach); else x1 = Math.min(x1, p.x - reach); }
    const hit = mobs.filter(inside).slice(0, count);
    // (an area spell's are shuffled once in attack(), as the client does)
    if (kind !== 'magic' && skillId !== BAND_OF_THIEVES && skillId !== SPARK) {
      // front to back along the way you face, by where each is struck: the middle of where the box overlaps its body as
      // it is now (a box that misses the body first stretched to reach 1px into it)
      const at = (m) => {
        const h = m.hitBox(), bl = Math.round(h.left), br = Math.round(h.right);
        let l = Math.round(x1), r = Math.round(x2);
        if (l < br) { if (r <= bl) r = bl + 1; } else l = br - 1;
        return Math.trunc((Math.max(l, bl) + Math.min(r, br)) / 2);
      };
      // (the client's exchange sort: each one against every one after it, swapped when out of order)
      const key = hit.map(at);
      for (let i = 0; i < hit.length; i++) {
        for (let j = i + 1; j < hit.length; j++) {
          if (p.facingRight ? key[j] < key[i] : key[i] < key[j]) { [hit[i], hit[j]] = [hit[j], hit[i]]; [key[i], key[j]] = [key[j], key[i]]; }
        }
      }
    }
    return hit;
  }

  /**
   * A spell that isn't an area one hits the first monster in a wedge in front of you: from 50px out to 300px, centred
   * 28px up and spreading a quarter of the distance up and down, checked in 20px steps. Chain Lightning then jumps
   * to the nearest monster not yet struck within 150px ahead of the last (and 150px up or down), at most 400px past
   * the first.
   */
  spellTargets(skillId, count) {
    const p = this.player, dir = p.facingRight ? 1 : -1, y = p.y - 28;
    // (the client's search: the monsters attacks can reach, in the order they came into the map)
    const mobs = this.targetMobs().sort((a, b) => (a.spawnSeq || 0) - (b.spawnSeq || 0));
    const meets = (m, x1, x2, top, bottom) => { const h = m.hitBox(true); return h.right > x1 && h.left < x2 && h.bottom > top && h.top < bottom; };
    let first = null;
    for (let d = 50; d < 300 && !first; d += 20) {
      const a = p.x + dir * d, b = p.x + dir * Math.min(d + 20, 300), s = Math.floor(d / 4);
      first = mobs.find((m) => meets(m, Math.min(a, b), Math.max(a, b), y - s, y + s)) || null;
    }
    if (!first) return [];
    const hit = [first];
    while (skillId === CHAIN_LIGHTNING && hit.length < count) {
      const last = hit[hit.length - 1];
      const [x1, x2] = p.facingRight ? [last.x, Math.min(last.x + 150, first.x + 400)] : [Math.max(last.x - 150, first.x - 400), last.x];
      const near = mobs.filter((m) => m !== last && meets(m, x1, x2, last.y - 150, last.y + 150)).slice(0, 10).filter((m) => !hit.includes(m));
      if (!near.length) break;
      const dist = (m) => (m.x - last.x) ** 2 + (m.y - last.y) ** 2;
      hit.push(near.reduce((a, b) => (dist(b) < dist(a) ? b : a)));
    }
    return hit;
  }
  /**
   * Your hits in red (NoRed), other players' in blue (NoBlue); your hits also show the monster's HP bar for 5s (`mine`
   * 'sent': an attack whose 5s already count from when it went out).
   * `by`: who struck, whose own hit numbers show when they have some on.
   */
  damageNumbers(target, dmgs, mine, skillId = 0, crits = [], weaponId = 0, scale = 1, by = mine ? this.player : null) {
    if (mine === true && target.kind === 'Mob') { target.myHitAt = performance.now(); target.hpShownUntil = target.myHitAt + 5000; }
    // a monster's numbers are red (crit art on a crit) whoever struck it; blue is only for one being healed
    this.vfx?.damage(target, dmgs, target.kind === 'Mob' || mine ? 'red' : 'blue', skillId, crits, weaponId, scale, by?.hitNumbers || 0);
  }
}
