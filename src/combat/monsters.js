/**
 * Monsters against you: their attacks and touch damage, the statuses and diseases they put on you, and monsters hitting each other.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { Anim } from '../world/anim.js';
import { boxesMeet } from '../world/lifeform.js';
import { critical } from './skills.js';
import { pad, frames } from '../data/assets.js';
import { sfx } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { isHideMorph } from '../characters/morph.js';
import { Summon, PUPPET_RANGE } from '../companions/summons.js';
import { snapPx } from '../render/view.js';
import { config } from '../app/config.js';
import { POWER_GUARDS, HIT_FACE_TIME, KNOCKBACK, HIT_PROTECTION, FULL_ENERGY, HELD_SHOTS, ENERGY_CHARGE, THUNDER_ENERGY_CHARGE, CHAR_DAM, hypnotized, SHIFTERS, MESO_GUARD, skillHurts, SEDUCE } from '../game/shared.js';
import { setExpression, Game } from '../game/game.js';

/**
 * Power Stance (Hero, Paladin, Dark Knight) and Freeze Standing (Aran): a hit that would throw you back doesn't at the
 * buff's % chance (its prop), and the skill's effect plays; not on maps that forbid movement skills.
 */
const STANCES = { 112: 1121002, 122: 1221002, 132: 1321002, 2112: 21121003 };
/** Body Pressure (Aran): the monster your body touches takes its damage. */
const BODY_PRESSURE = 21101003;
/**
 * The timed stats whose running out the client reports (CANCEL_DEBUFF): in the low mask Stun, Poison, Seal,
 * Darkness, Weakness and Curse; in the high mask Slow, Reverse (0x80000) and the stats at 0x100, 0x8000 and
 * 0x80000000000-0x200000000000.
 */
const EXPIRY_CHECKED = {
  low: 0x2000000000000n | 0x4000000000000n | 0x8000000000000n | 0x10000000000000n | 0x4000000000000000n | 0x8000000000000000n,
  high: 0x1n | 0x100n | 0x8000n | 0x80000n | 0x80000000000n | 0x100000000000n | 0x200000000000n,
};
/** Poison, Ninja Ambush and Venom (second mask): their damage ticks are drawn by the client (dotTicks). */
const DOT_BITS = 0x200 | 0x400000 | 0x1000000;
/** A monster attack's element (its info/elemAttr): ice 1, fire 2, lightning 3, poison 4, none 0. */
function attackElement(a) {
  return { I: 1, F: 2, L: 3, S: 4 }[String(a || '').charAt(0).toUpperCase()] || 0;
}
const MOB_DOOM = 0x10000;   // MonsterStatus.DOOM
// what a curse says in the chat log as it takes you
const CURSE_TEXT = {
  120: 'You skill has been sealed up, making you unable to use it.',
  121: 'You are in a state of darkness, so your accuracy will be decreased.',
  122: "You've been weakened, making you unable to jump.",
  123: "You've been stunned, making you unable to move.",
  124: "You've been cursed, so the amount of EXP you'll receive will decrease.",
  125: 'You have been poisoned, so your HP will slowly decrease.',
  128: 'You have been seduced, which disables you from moving.',
  133: 'You will become an Undead and the effects of your Recovery will diminish by 50%.',
  134: 'Your current condition will not permit you to use a potion.',
  135: 'You will receive damage if you become covered with the Shadow of Darkness and cannot move.',
  136: 'The fear of darkness has overtaken you! Your range of vision has been narrowed.',
};

/** How long you stand ready (alert) after an attack, a held or prepared skill starting, or a blow that hurt. */
const ALERT_MS = 5000;

export class GameMonsters {
  /**
   * Poison, Ninja Ambush and Venom on a monster: the client shows what each does, every second, as a number over it -
   * the status's value (the monster's fixedDamage if it has one), MISS when the skill behind it can't hurt that
   * monster. (The server deals the damage; it sends no number for these.)
   */
  dotTicks(e, now) {
    if (!e.dots || !(e.status?.second & DOT_BITS)) return;
    for (const [bit, s] of e.dots) {
      if (!(e.status.second & bit) || now - ((e.dotAt ??= {})[bit] ?? -Infinity) <= 999) continue;
      e.dotAt[bit] = now;
      const fixed = Number(e.src?.info?.fixedDamage) || 0;
      this.vfx?.damage(e, [skillHurts(e, s.source) ? (fixed > 0 ? fixed : s.value) : 0], 'red');
    }
  }

  /**
   * Your Puppet: the monsters you control near it go after it, and one that runs into it hits it
   * (DAMAGE_SUMMON; the server takes it down when its HP runs out), unless it is one that doesn't hurt you either (a
   * Hypnotized one, or one on your Monster Carnival team). Out of range they come back to you.
   */
  puppetAggro(dt) {
    let pp = null;
    for (const sm of this.summons.values()) if (sm.mine && sm.puppet && !sm.dying) pp = sm;
    for (const m of this.map.life) {
      if (m.kind !== 'Mob' || !m.controlled || !m.alive || m.dying) continue;
      const near = pp && (m.x - pp.x) ** 2 + (m.y - pp.y) ** 2 < PUPPET_RANGE ** 2;
      if (near) m.aggro = pp;
      else if (m.aggro instanceof Summon) m.aggro = this.player;
    }
    if (!pp || (pp.hitT -= dt) > 0) return;
    // what a monster runs into: its body this frame, with where it was the tick before
    const box = pp.hitBox() || { left: pp.x - pp.reach - 8, right: pp.x + pp.reach + 8, top: pp.y - 60, bottom: pp.y + 5 };
    for (const m of this.map.life) {
      if (m.kind !== 'Mob' || !m.alive || m.dying || m.oid === null || !m.hasBody || !Number(m.src.info?.bodyAttack) || this.friendlyToYou(m)) continue;
      const b = m.hitBox();
      if (b.right < box.left || b.left > box.right || b.bottom < box.top || b.top > box.bottom) continue;
      const pad = m.src.info?.PADamage || 1, damage = Math.max(1, Math.round(pad * (0.85 + Math.random() * 0.15)));
      this.net.damageSummon(pp.oid, damage, m.spawn.id);
      pp.play('hit');
      this.vfx?.damage(pp, [damage], 'violet');
      pp.hitT = 1;
      return;
    }
  }

  checkTouchDamage(dt) {
    const p = this.player, last = this.lastPos || p;
    const dx = p.x - last.x, dy = p.y - last.y;   // how far you moved since the last check
    this.prevPos = this.lastPos;   // (where you were a tick before: monsters' attacks take your body joined with it)
    this.lastPos = { x: p.x, y: p.y };
    if (this.invincible > 0) { this.invincible -= dt; return; }
    if (this.dead || !this.stats) return;
    const hidden = this.hidden() && !((this.map?.info?.fieldLimit || 0) & 2);
    if (performance.now() < (this.boomerangUntil || 0)) return;
    if (this.obstacleHurt(this.playerBody(), dx, dy)) return;
    this.cloudHurt();
    // your body joined with where you were the frame before, against each monster's touch box (they must overlap,
    // not just meet)
    const pb = this.playerBody(last), meets = (b) => Math.max(b.left, pb.left) < Math.min(b.right, pb.right) && Math.max(b.top, pb.top) < Math.min(b.bottom, pb.bottom);
    const barrel = isHideMorph(this.morphTpl());
    for (const m of this.map.life) {
      if (m.kind !== 'Mob' || !m.alive || m.dying || !m.hasBody || !Number(m.src.info?.bodyAttack)) continue;
      if (hidden && Number(m.spawn?.id) !== 9400594) continue;   // only the Master Guardian finds you in Dark Sight
      // nor one that may not attack (info/notAttack), one only monsters hurt (info/damagedByMob), or a Hypnotized one
      if (Number(m.src.info?.notAttack) || Number(m.src.info?.damagedByMob) || hypnotized(m)) continue;
      if (!meets(m.touchBox())) continue;
      // in the Oak Barrel a touch doesn't hurt: every 2s one rolls its prop (in 100, that number too) to break it
      if (barrel) {
        const now = performance.now();
        if (now - (this.barrelRollAt ?? -Infinity) > 1999) {
          this.barrelRollAt = now;
          if (Math.floor(Math.random() * 100) <= (Number(this.skills.levelData(5101007)?.prop) || 0)) this.net?.cancelBuff(5101007);
        }
        return;
      }
      // a monster with info/ban/banType 1 (Hogul, the Mirror Ghost...) banishes you to its banMap on touch
      if (Number(m.src.info?.ban?.banType) === 1) this.net?.mobBanishPlayer(Number(m.spawn?.id));
      // thrown the way the monster moved relative to you; climbing up a ladder or rope, it doesn't knock you off
      const knock = p.ladder && dy < 0 ? 0 : m.x - (m.prevX ?? m.x) - dx < 0 ? -1 : 1;
      this.touchAttack(m);
      this.hurtBy(m, m.src.info?.PADamage || 1, false, -1, knock);
      return;
    }
  }
  /**
   * The friendly monster (the last one spawned with damagedByMob) is hurt by a monster whose body overlaps it: one
   * of its damagedBySelectedMob kinds, or any monster if that list is empty. The party leader reports it (or you,
   * alone on the map), at most once every 1.5s, as MOB_DAMAGE_MOB_FRIENDLY; the server works out the damage.
   */
  friendlyMobHit() {
    const f = this.friendlyMob;
    if (!f || !this.map.life.includes(f) || !f.alive || f.dying) return;
    if (!(this.party ? this.party.leader === this.player.id : this.others.size === 0)) return;
    const now = performance.now();
    if (now - (this.friendlyHitAt ?? 0) < 1500) return;
    const sel = f.src?.info?.damagedBySelectedMob, kinds = sel && typeof sel === 'object'
      ? Object.entries(sel).filter(([k]) => !k.startsWith('_')).map(([, v]) => Number(v)) : [];
    const fb = f.hitBox();
    for (const m of this.map.life) {
      if (m === f || m.kind !== 'Mob' || !m.alive || m.dying || m.oid == null) continue;
      if (kinds.length && !kinds.includes(Number(m.spawn?.id))) continue;
      const b = m.hitBox();
      if (b.left < fb.right && fb.left < b.right && b.top < fb.bottom && fb.top < b.bottom) {
        this.net.mobDamageMobFriendly(m.oid, this.player.id, f.oid);
        this.friendlyHitAt = now;
        return;
      }
    }
  }
  /**
   * A self-destructing monster (info/selfDestruction/action 3, the Darkstars) whose plain attack's box, around where
   * it stands, takes you in: it tells the server (MONSTER_BOMB), which blows it up. Not while it appears or dies, nor
   * with notAttack, nor once you are dead; once per monster.
   */
  monsterBombs() {
    if (this.dead) return;
    const p = this.playerBody();
    for (const m of this.map.life) {
      if (m.kind !== 'Mob' || !m.alive || m.dying || m.oid == null || m.bombSent) continue;
      const info = m.src?.info || {};
      if ((Number(info.selfDestruction?.action) & 3) !== 3 || Number(info.notAttack)) continue;
      for (const a of m.attacks || []) {
        const r = a.info?.range;
        if (a.type || !r?.lt || !r?.rb) continue;
        if (m.x + r.lt[0] > p.right || m.x + r.rb[0] < p.left || m.y + r.lt[1] > p.bottom || m.y + r.rb[1] < p.top) continue;
        m.bombSent = true; this.net.monsterBomb(m.oid);
        break;
      }
    }
  }
  /**
   * Monsters whose info has firstAttack or pickUp come after you on their own: each tells the server at most once a
   * second, with how far you are (|dx| / 10 + |dy| / 3, plus 100 while you are dead), as AUTO_AGGRO.
   */
  autoAggro() {
    const now = performance.now(), p = this.player;
    for (const m of this.map.life) {
      if (m.kind !== 'Mob' || m.oid == null) continue;
      const info = m.src?.info || {};
      if (!Number(info.firstAttack) && !Number(info.pickUp)) continue;
      if (now - (m.aggroAt ?? -Infinity) < 1000) continue;
      m.aggroAt = now;
      const far = Math.trunc(Math.abs(Math.round(p.x) - Math.round(m.x)) / 10) + Math.trunc(Math.abs(Math.round(p.y) - Math.round(m.y)) / 3);
      this.net.autoAggro(m.oid, far + (this.dead ? 100 : 0));
    }
  }
  /**
   * Body Pressure on: the monster your body touches takes one line of the skill's physical damage, at most once a
   * second, sent as TOUCH_MONSTER_ATTACK. Not for an admin account (the login's admin byte has 0x80): "Not
   * available with an Admin account."
   */
  touchAttack(m) {
    const now = Date.now(), job = this.stats?.job || 0, level = (id) => this.skills?.levels?.[id]?.level || 0;
    // a full Energy Charge (a Thunder Breaker's in the Cygnus jobs, a Marauder's otherwise), then Body Pressure
    const energy = Math.floor(job / 1000) === 1 ? THUNDER_ENERGY_CHARGE : ENERGY_CHARGE, skills = [];
    if ((this.energy || 0) >= 10000 && level(energy)) skills.push(energy);
    if (level(BODY_PRESSURE) && this.buffs?.some((b) => b.source === BODY_PRESSURE && b.until > now)) skills.push(BODY_PRESSURE);
    for (const skill of skills) {
      if (this.admin & 0x80) { this.hud.message('Not available with an Admin account.', CHAT_COLOR.error); return; }
      const t = performance.now(), at = (this.touchAttackAt ??= {});
      if (t < (at[skill] ?? 0)) continue;
      at[skill] = t + 1000;
      const p = this.player, ld = this.skills.levelData(skill, level(skill)), wcat = Math.floor(this.weaponId() / 10000);
      const h = this.physicalHit(m, wcat % 100, skill, ld, false, null, 0, critical(this, wcat, false), 0, 0, true);
      this.net?.touchAttack({ skill, mob: m, dmg: h.d, facingLeft: !p.facingRight, speed: this.attackSpeed(skill), pos: p });
      m.hit(h.d, !p.facingRight, false, p, { skill });
      this.damageNumbers(m, [h.d], true, skill, [h.c]);
      this.aranComboHit(h.d);
    }
  }
  /**
   * The damage a monster's blow does you, or 0 for a MISS.
   * Avoid: (DEX / 4 + LUK / 2 + equipment and buffs), less half a point per level the monster has over you. A physical
   * blow misses at avoid / (its accuracy x 4.5) x 100 %, held to 2-80% (a thief's 5-95%); a magic one when its
   * accuracy is no more than a roll between a tenth of your avoid and all of it.
   * Physical: attack x 0.80-0.85 x attack / 100, less (s x 0.00125 + 0.28) x your defence and a share of how far your
   * defence is above or below the standard for your class and level (Base/StandardPDD.img), s being a mix of your stats
   * ((LUK + DEX) / 4 + INT / 9 + STR x 2/7 for a warrior, LUK / 4 + INT / 9 + DEX x 2/7 + STR x 0.4 for the rest),
   * then Invincible's x% of what is left. Magic: its magic attack x 0.75-0.80 x itself / 100, less (DEX / 6 + STR / 7 + LUK / 5 + magic defence) x 0.3 (a
   * magician's) or 0.25. Either is held to 1-199999: a blow that isn't dodged does at least 1.
   */
  /** A monster's buff value while its bit is on (0 otherwise; for bits 12-15 a % where 0 means none). */
  mobBuff(m, bit) {
    return m.status?.second & (1 << bit) ? Number(m.buffVal?.[bit]) || 0 : 0;
  }
  damageTaken(m, power, magic, elem = 0) {
    const info = m.src?.info || {}, s = this.stats || {}, lv = s.level || 1, cls = Math.floor(((s.job || 0) % 1000) / 100);
    const rand = (lo, hi) => lo + Math.random() * (hi - lo), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), now = Date.now();
    const buff = (k) => Math.max(0, ...(this.buffs || []).filter((b) => b[k] && b.until > now).map((b) => b[k]));
    const T = (k) => this.totalStat(k);   // your stats with equipment and Maple Warrior
    const mobLv = info.level || 0, acc = clamp((info.acc || 0) + this.mobBuff(m, 4), 0, 999);
    let avoid = clamp(this.avoidability() + buff('avoid'), 0, 999);
    if (mobLv > lv) avoid = Math.max(0, avoid - Math.trunc((mobLv - lv) / 2));
    if (magic) {
      if (acc <= rand(avoid * 0.1, avoid)) return 0;
      const mad = clamp((info.MADamage ?? power) + this.mobBuff(m, 2), 0, 1999), mdd = clamp(this.equipStat('mdef') + buff('mdef'), 0, 1999);
      let d = rand(mad * 0.75, mad * 0.8) * mad * 0.01 - (T('dex') / 6 + T('str') / 7 + T('luk') / 5 + mdd) * (cls === 2 ? 0.3 : 0.25);
      if (this.mobBuff(m, 13)) d *= this.mobBuff(m, 13) * 0.01;   // its magic attack up (%)
      // of an element: your resistance takes its share off, leaving at least 1
      const r = this.elementResist(elem);
      return r ? Math.max(1, Math.trunc(((100 - r) * Math.trunc(clamp(d, 1, 199999))) / 100)) : Math.trunc(clamp(d, 1, 199999));
    }
    const chance = (avoid / (acc * 4.5)) * 100;
    if (Math.random() * 100 < (cls === 4 ? clamp(chance, 5, 95) : clamp(chance, 2, 80))) return 0;
    const pad = clamp(power + this.mobBuff(m, 0), 0, 1999), pdd = clamp(this.equipStat('wdef') + buff('wdef'), 0, 1999), std = this.standardPdd(cls, lv);
    const k = Math.trunc(cls === 1 ? (T('luk') + T('dex')) * 0.25 + T('int') / 9 + (T('str') * 2) / 7 : T('luk') * 0.25 + T('int') / 9 + (T('dex') * 2) / 7 + T('str') * 0.4);
    let d = rand(pad * 0.8, pad * 0.85) * pad * 0.01 - (k * 0.00125 + 0.28) * pdd;
    if (pdd >= std) d -= (pdd - std) * (k / 900 + lv / 1300 + 0.28) * 0.7;
    else if (mobLv <= lv) d -= ((pdd - std) * (lv / 550 + k * 0.00125 + 0.28) * 13) / (lv - mobLv + 13);
    else d -= (pdd - std) * (lv / 550 + k * 0.00125 + 0.28) * 1.3;
    d -= buff('invincible') * d * 0.01;
    if (this.mobBuff(m, 12)) d *= this.mobBuff(m, 12) * 0.01;   // its weapon attack up (%)
    return Math.trunc(clamp(d, 1, 199999));
  }
  /**
   * Your resistance (%) to a monster's magic of element `elem` (1 ice, 2 fire, 3 lightning, 4 poison...): the x of your
   * line's resistance skill - a Dragon Knight's and a Priest's Elemental Resistance and a Blaze Wizard's (any element),
   * a Fire/Poison's Partial Resistance (fire and poison) and an Ice/Lightning's (ice and lightning); else 0.
   */
  elementResist(elem) {
    if (!(elem >= 1 && elem <= 7)) return 0;
    const job = this.stats?.job || 0;
    const line = (req) => (req % 100 === 0 ? Math.floor(req / 100) === Math.floor(job / 100) : Math.floor(req / 10) === Math.floor(job / 10) && req % 10 <= job % 10);
    let id = 0;
    if (line(131)) id = 1310000;
    else if (line(211)) id = elem === 2 || elem === 4 ? 2110000 : 0;
    else if (line(221)) id = elem === 1 || elem === 3 ? 2210000 : 0;
    else if (line(231)) id = 2310000;
    else if (line(1211)) id = 12110000;
    return id && this.skills?.level(id) ? Number(this.skills.levelData(id)?.x) || 0 : 0;
  }
  /** The standard weapon defence for a class (0 beginner .. 5 pirate) at a level, from Base/StandardPDD.img (gaps take the last value). */
  standardPdd(cls, lv) {
    if (!this.stdPdd) {
      this.stdPdd = 'loading';
      this.assets.json('Base/StandardPDD.img').then((j) => {
        const t = [];
        for (let c = 0; c < 6; c++) { let last = 0; t[c] = []; for (let l = 0; l <= 200; l++) { const v = Number(j?.[c]?.[l]) || 0; if (v > 0) last = v; t[c][l] = last; } }
        this.stdPdd = t;
      }).catch(() => { this.stdPdd = null; });
    }
    return Array.isArray(this.stdPdd) && cls >= 0 && cls <= 5 && lv >= 0 && lv <= 200 ? this.stdPdd[cls][lv] : 0;
  }
  /**
   * The stance roll on a monster's blow that would throw you back: under Power Stance (see STANCES) at its rate; failing
   * that, with a full Energy Charge at that skill's prop (the same roll). True when you stand firm. Not where the map
   * bars it.
   */
  holdsStance() {
    if ((this.map?.info?.fieldLimit || 0) & 2) return false;
    const now = Date.now(), b = (this.buffs || []).find((x) => (x.stance || Object.values(STANCES).includes(x.source)) && x.until > now);
    const roll = Math.floor(Math.random() * 100);
    const rate = b ? Math.max(0, Math.min(100, b.stance ?? this.skills.levelData(b.source)?.prop ?? 0)) : 0;
    if (roll < rate) {
      const id = STANCES[this.stats?.job] || b.source;
      if (id) this.playSkillEffect(id, this.player, false, 'special');
      return true;
    }
    if ((this.energy || 0) < FULL_ENERGY) return false;
    const ec = Math.floor((this.stats?.job || 0) / 1000) === 1 ? THUNDER_ENERGY_CHARGE : ENERGY_CHARGE;
    if (!this.skills.level(ec) || roll >= Math.max(0, Math.min(100, Number(this.skills.levelData(ec)?.prop) || 0))) return false;
    this.playSkillEffect(ec, this.player, false, 'special');
    sfx.play(`Skill/${pad(ec, 7)}/Use2`);
    return true;
  }
  /**
   * Your body as the client takes it (what monsters touch and their attacks are tested against): 44x65 standing (-22..22, -65..0); lying down 46x31 in front of your feet
   * (-46..0 facing left, 0..46 facing right). With `last` (a position) it is joined with the same body there.
   */
  playerBody(last = null) {
    const p = this.player, prone = p.action === 'prone' || p.action === 'proneStab';
    const at = (x, y) => (prone ? { left: p.facingRight ? x : x - 46, right: p.facingRight ? x + 46 : x, top: y - 31, bottom: y } : { left: x - 22, right: x + 22, top: y - 65, bottom: y });
    const b = at(Math.round(p.x), Math.round(p.y));
    if (!last) return b;
    const o = at(Math.round(last.x), Math.round(last.y));
    return { left: Math.min(b.left, o.left), right: Math.max(b.right, o.right), top: Math.min(b.top, o.top), bottom: Math.max(b.bottom, o.bottom) };
  }
  /**
   * Monster `m` hurts you: `power` is its PADamage (MADamage when magic), less half your weapon (magic) defence.
   * `from` is the attack index (-1 for touching it): the server applies that attack's extras (MP burn, disease).
   * `knock`: which way you're thrown (-1 left, 1 right, 0 not at all); by default away from the monster.
   */
  hurtBy(m, power, magic, from, knock = m.x > this.player.x ? -1 : 1, attack = null) {
    const p = this.player;
    if (this.friendlyToYou(m)) return false;
    if (performance.now() < (this.boomerangUntil || 0)) return false;   // mid Boomerang Step
    if (this.inSmokescreen()) return false;
    let damage = this.damageTaken(m, power, magic, attackElement(attack?.elemAttr));
    // a deadly attack leaves you 1 HP; one that burns MP does 1
    if (damage > 0 && attack?.deadlyAttack) damage = Math.max(1, (this.stats?.hp || 1) - 1);
    if (damage > 0 && Number(attack?.mpBurn)) damage = 1;
    const element = magic ? attackElement(attack?.elemAttr) : 0;
    const fromRight = m.x > p.x;
    // while Chakra winds up, blows do only its x%
    if (damage > 0 && this.chakra) damage = Math.max(1, Math.trunc((damage * this.chakra.x) / 100));
    // Shadow Shifter: at its prop chance the blow (hit or miss) is dodged - no number, no knock-back
    const shifter = SHIFTERS[this.stats?.job];
    // the Dojo's Invincibility: every blow, a deadly one too, is a MISS
    const invincible = this.buffs?.some((b) => b.dojoInvincible && b.until > Date.now());
    if (invincible) damage = 0;
    if (!invincible && shifter && this.skills.level(shifter) && !((this.map?.info?.fieldLimit || 0) & 2) && Math.random() * 100 < (this.skills.levelData(shifter)?.prop || 0)) {
      this.net.takeDamage({ damage: -1, mobId: m.spawn.id, oid: m.oid, direction: fromRight ? 1 : 0, from, element });
      this.playSkillEffect(shifter, p, false, 'special');
      setExpression(p, 2, HIT_FACE_TIME);
      this.invincible = HIT_PROTECTION; this.missed = true;
      return true;
    }
    if (damage <= 0) {   // MISS: no knockback or blinking, but the same 1.5s before the next blow as a hit
      this.net.takeDamage({ damage: 0, mobId: m.spawn.id, oid: m.oid, direction: fromRight ? 1 : 0, from, element });
      this.petHitPots(m, 0, from);
      this.vfx?.damage(p, [0], 'violet');
      this.invincible = HIT_PROTECTION; this.missed = true;
      return true;
    }
    // Guardian: a Hero's or Paladin's shield blocks the blow at its prop (in 1000): no damage, no knock-back
    const guardian = this.guardianBlocks();
    if (guardian) {
      this.net.takeDamage({ damage: -1, mobId: m.spawn.id, oid: m.oid, direction: fromRight ? 1 : 0, from, element });
      this.playSkillEffect(guardian, p, false, 'special');
      this.invincible = HIT_PROTECTION; this.missed = true;
      return true;
    }
    // the stance (Power Stance) is rolled first, as the client does: the packet says whether you stood firm
    const stood = this.holdsStance();
    this.net.takeDamage({ damage, mobId: m.spawn.id, oid: m.oid, direction: fromRight ? 1 : 0, from, stance: stood, element });
    this.catchBreath();
    this.alertUntil = performance.now() + ALERT_MS;   // a blow that hurt leaves you ready for 5s
    // a blow ends Hurricane and Rapid Fire (not the skills being charged)
    if (this.keydown && HELD_SHOTS.has(this.keydown.id)) this.endKeydown();
    // Meso Guard: half the blow is paid in mesos (x% of it), as far as they go; the number shows what you lose
    const guard = this.buffs?.some((b) => b.source === MESO_GUARD && b.until > Date.now()) && this.skills.levelData(MESO_GUARD);
    let lost = damage;
    if (guard?.x) {
      let absorbed = Math.trunc(Math.min(199999, damage) / 2);
      if (this.meso < Math.trunc((absorbed * guard.x) / 100)) absorbed = Math.trunc((this.meso * 100) / guard.x);
      if (absorbed > 0) { lost = damage - absorbed; this.playSkillEffect(MESO_GUARD, p, false, 'special'); }
    }
    this.petHitPots(m, lost, from, damage - lost);
    this.vfx?.damage(p, [lost], 'violet');
    setExpression(p, 1, HIT_FACE_TIME);
    this.askStandUp(0);   // a blow that does damage asks to stand up
    // the 270/270 impulse adds to how you were already moving, up to 270 each way: walking or jumping into the
    // monster you're thrown back less, and falling onto it only slows your fall
    const impact = (v, k) => (k > 0 ? (v < k ? Math.min(v + k, k) : v) : (v > k ? Math.max(v + k, k) : v));
    if (stood) knock = 0;
    if (knock) {
      // an attack with info/knockback pushes you straight away from the monster, 1900 on a floor (900 in the air);
      // a touch under Power Guard throws you 200 each way
      const push = Number(attack?.knockback) ? (p.fh ? 1900 : 900) : 0;
      const kb = from === -1 && this.buffs?.some((b) => POWER_GUARDS.includes(b.source) && b.until > Date.now()) ? 200 : KNOCKBACK;
      if (p.fh) p.y = Math.floor(p.y - 1);
      p.fh = null; p.ladder = null;
      if (push) p.vx = impact(p.vx || 0, (fromRight ? -1 : 1) * push);
      else { p.vx = impact(p.vx || 0, knock * kb); p.vy = impact(p.vy || 0, -kb); }
    }
    // an attack under way goes on (thrown with it, if knocked back): being hit neither ends it nor lets you turn
    // before it's over
    this.invincible = HIT_PROTECTION; this.missed = false;
    return true;
  }
  /**
   * A monster's cloud (Poison Mist, 131) hurts who stands in it: with your feet in its box, once a second, the skill's
   * x, less what Achilles takes off. It throws nobody and gives no protection after it; in a Smokescreen it does nothing.
   */
  cloudHurt() {
    const now = performance.now(), p = this.player;
    if (now - (this.cloudAt || 0) <= 1000 || this.inSmokescreen()) return;
    const x = Math.round(p.x), y = Math.round(p.y);
    const d = [...(this.mists?.values() || [])].find((m) => m.kind === 0 && m.hurts > 0 && now >= m.start && x >= m.left && x < m.right && y >= m.top && y < m.bottom);
    if (!d) return;
    const shown = d.hurts - Math.trunc((d.hurts * (1000 - this.achilles())) / 1000);
    this.cloudAt = now;
    this.net.takeCloudDamage(d.hurts, d.skill, d.level);
    this.petHitPots(null, shown, -2);
    this.vfx?.damage(p, [shown], 'violet');
  }
  /** What Achilles (an Aran's High Defense) leaves of a blow, in 1000: 1000 without it. */
  achilles() {
    const id = { 112: 1120004, 122: 1220005, 132: 1320005, 2112: 21120004 }[this.stats?.job];
    return (id && this.skills?.level(id) && Number(this.skills.levelData(id)?.x)) || 1000;
  }
  /**
   * Inside a Smokescreen that has begun, yours or a party member's (your feet in its box): monsters' blows and
   * touches don't reach you.
   */
  inSmokescreen() {
    const p = this.player, me = p?.id, now = performance.now(), party = this.party?.members?.map((x) => x.id) || [];
    for (const d of this.mists?.values() || []) {
      if (d.kind !== 2 || now < d.start || (d.owner !== me && !party.includes(d.owner))) continue;
      if (p.x >= d.left && p.x < d.right && p.y >= d.top && p.y < d.bottom) return true;
    }
    return false;
  }
  /**
   * Guardian's roll on a blow: a Hero (1120005) or Paladin (1220006) who has it, with a shield on, not on a map that
   * bars it and not riding a mount (190xxxx / 193xxxx), blocks at its prop in 1000. The skill when it blocks, else 0.
   */
  guardianBlocks() {
    const job = this.stats?.job, id = job === 112 ? 1120005 : job === 122 ? 1220006 : 0;
    if (!id || !this.skills.level(id) || !this.inventory?.equipped?.[-10]) return 0;
    const ride = Math.floor((this.riding?.item || 0) / 10000);
    if (((this.map?.info?.fieldLimit || 0) & 2) || ride === 190 || ride === 193) return 0;
    return Math.floor(Math.random() * 1000) < (Number(this.skills.levelData(id)?.prop) || 0) ? id : 0;
  }

  /**
   * A status on a monster: the art of the skill behind it - a player skill's `mob` animation (Poison Breath's
   * bubbles, a stun's stars), or a monster skill's `mob` animation and `icon` (its own attack / defence up...).
   */
  async applyMobStatus(m, s) {
    // the buffs' values: bits 0-5 add to its attack, defence, magic, magic defence, accuracy and avoid; bits 12-15 are
    // % on the physical / magic damage it deals and the physical / magic damage it takes (see mobBuff)
    const bit = s.second ? 31 - Math.clz32(s.second) : -1;
    if ((bit >= 0 && bit <= 5) || (bit >= 12 && bit <= 15)) (m.buffVal ??= {})[bit] = s.value;
    // values the damage rolls read: bit 31's guard, bit 34's damage taken (%)
    if (s.second & 0x80000000) {
      m.guardValue = s.value; m.disableValue = s.value2 || 0;
      m.unseen = !!s.value2;   // disabled: out of sight, it can't be hit
      if (!s.value && !s.value2) this.mobIsBack(m);
    }
    if (s.second & DOT_BITS) for (let b = 1; b; b <<= 1) if (s.second & DOT_BITS & b) (m.dots ??= new Map()).set(b >>> 0, { value: s.value, source: s.source });
    if (s.first & 0x4) m.takenPct = s.value;
    const low = s.source & 0xffff, high = s.source >>> 16, mobSkill = s.source > 0 && low >= 100 && low <= 200 && high > 0 && high < 256;
    let node = null, icon = null, doom = null, own = false;
    const extra = [];
    const hasFrames = (n) => n && Object.keys(n).some((k) => /^\d+$/.test(k));
    // a monster skill's art doesn't show on Zakum's arms or Horntail's parts other than its heads
    const id = Number(m.spawn?.id), bare = (id % 8800000 > 2 && id % 8800000 < 11) || (id % 8810000 > 4 && id % 8810000 < 21);
    if (mobSkill && !bare) {
      // a mob node flagged icon is the skill's icon (its first frame), set in the row over the head; otherwise it plays there
      const lv = await this.mobSkillLevel(low, high);
      if (Number(lv?.mob?.icon)) icon = frames(lv.mob)[0] || null; else node = lv?.mob;
    }
    else if (s.source > 0 && !mobSkill) {
      const sk = await this.skills?.ensure(s.source);
      node = sk?.mob; own = true;
      // its further layers (mob0, mob1...) play with it, up to the first missing (Shadow Web's and Ninja Ambush's
      // looping mob0); Doom's mob0 is its mark, below
      if (!(s.second & MOB_DOOM)) for (let i = 0; hasFrames(sk?.[`mob${i}`]); i++) extra.push(sk[`mob${i}`]);
      // Doom: the puff (mob) plays once at its feet, then it is the Blue Snail (Mob 0100101 - the client's
      // template for it) walking at that snail's speed, with the skill's pulsing mark (mob0) over its head
      if (s.second & MOB_DOOM) {
        const snail = await this.assets.json('Mob/0100101.img');
        if (snail) doom = { stand: new Anim(snail.stand, true), move: new Anim(snail.move, true), speed: Number(snail.info?.speed) || 0,
          mark: hasFrames(sk?.mob0) ? new Anim(sk.mob0, true) : null };
      }
    }
    // a skill's art loops only when it says repeat (stun stars, poison bubbles); otherwise it plays once as the status
    // goes on (a Crash, Slow, Dispel); a monster skill's loops
    const loops = (n) => (own ? Number(n?.repeat) > 0 : true);
    const anim = hasFrames(node) ? new Anim(node, !doom && loops(node)) : null;
    if (anim) await this.assets.preload(anim.frames);
    const layers = extra.map((n) => ({ anim: new Anim(n, loops(n)), pos: Number(n.pos) || 0 }));
    if (layers.length) await this.assets.preload(layers.flatMap((l) => l.anim.frames));
    if (doom) await this.assets.preload([doom.stand, doom.move, doom.mark].filter(Boolean).flatMap((a) => a.frames));
    if (icon) await this.assets.preload([icon]);
    // looping art with repeat (Weapon / Magic Immunity) takes turns with the monster's others of its kind
    const turn = !!anim && !doom && Number(node?.repeat) > 0;
    // a skill's art sits by its pos (1 feet, 2 head, 3 body's middle, none its spot kept in its body) and turns with
    // the monster; a monster skill's over its head
    m.addStatus(s.first, s.second, s.source, { anim, icon, doom, turn, value: s.value, own, pos: Number(node?.pos) || 0, layers });
  }

  /** Skill/MobSkill.img/<skill>/level/<level>: a monster skill's art (effect on the caster, affected on the cursed). */
  async mobSkillLevel(skill, level) {
    this.mobSkillImg ??= this.assets.json('Skill/MobSkill.img');
    return (await this.mobSkillImg)?.[skill]?.level?.[level] || null;
  }
  /** A monster casts: its effect plays on it; if we control it, the server hears the cast and applies the skill. */
  async mobSkillStart(m, s) {
    const n = s.action || 1;
    sfx.play(`Mob/${pad(Number(m.spawn.id), 7)}/Skill${n === 17 ? 'F' : n}`, { volume: this.volumeAt(m.x, m.y) });
    if (m.controlled && this.net && m.oid != null) {
      // as the client sends a cast: its movement starts afresh, and the path goes with it (planAction) - standing
      // still through the cast's pose, whose length goes with the skill
      const facing = m.facingRight ? 0 : 1, pose = m.animMs(`skill${n}`);
      m.restartAI(this.player); m.vx = 0;
      const { start, moves } = m.planAction(pose, m.actionStance ?? m.stance);
      this.net.moveMob(m.oid, start, moves, (20 + n) * 2 + facing, s.skill, s.level, m.flying ? (m.fly ?? false) : null, m.moveNibbles(), pose);
      m.moveWait = true;
    }
    const lv = await this.mobSkillLevel(s.skill, s.level), fx = lv?.effect && Game.fxNode(lv.effect);
    if (fx) this.after(Number(s.effectAfter) || 0, async () => {
      const anim = new Anim(fx, false); await this.assets.preload(anim.frames); this.fx.push({ anim, follow: m });
    });
  }
  /**
   * A monster's curse on you (Seal, Darkness, Weakness, Stun, Curse, Poison, Slow, Reverse...): its affected
   * animation loops over you (or at your feet) until the server lifts it; once its time is up the client asks for
   * that every frame (see updateDiseases). While it lasts, Stun
   * holds you still, Seal stops skills, Weakness stops jumping, Slow takes your speed down to its x% and Reverse
   * swaps left and right.
   */
  async onDisease(d) {
    if (CURSE_TEXT[d.skill]) this.hud.message(CURSE_TEXT[d.skill], CHAT_COLOR.grey);
    const lv = await this.mobSkillLevel(d.skill, d.level), node = lv?.affected;
    const anim = node ? new Anim(node, true) : null;
    if (anim) await this.assets.preload(anim.frames);
    this.diseases = (this.diseases || []).filter((x) => x.skill !== d.skill);
    this.diseases.push({ ...d, x: lv?.x, until: Date.now() + d.duration, anim, head: Number(node?.pos) === 1 });
  }
  /** Another player's curse: its affected animation loops over them too, until the server lifts it. */
  async onForeignDisease(id, d) {
    const rp = this.others.get(id);
    if (!rp) return;
    const lv = await this.mobSkillLevel(d.skill, d.level), node = lv?.affected;
    const anim = node ? new Anim(node, true) : null;
    if (anim) await this.assets.preload(anim.frames);
    rp.diseases = (rp.diseases || []).filter((x) => x.skill !== d.skill);
    rp.diseases.push({ ...d, until: Date.now() + (Number(lv?.time) || 30) * 1000, anim, head: Number(node?.pos) === 1 });
  }
  hasDisease(skill) { return (this.diseases || []).some((d) => d.skill === skill); }
  seduceInput() {
    const d = (this.diseases || []).find((x) => x.skill === SEDUCE);
    if (!d) return null;
    const v = Number(d.value) || 0;
    return { x: v === 1 || v === 6 ? -1 : v === 2 || v === 7 ? 1 : 0, y: v === 4 ? 1 : 0, jump: [2, 3, 4, 6, 7].includes(v) };
  }
  /**
   * Your curses last until the server lifts them (CANCEL_BUFF); while one of Stun, Poison, Seal, Darkness,
   * Weakness, Curse, Slow, Reverse and the few other stats in EXPIRY_CHECKED is within 100ms of its end or past
   * it, CANCEL_DEBUFF goes out every frame. Other players' curses still end on their own timer.
   */
  updateDiseases(dt) {
    const now = Date.now();
    for (const ent of [this, ...this.others.values()]) {
      if (!ent.diseases?.length) continue;
      if (ent !== this) ent.diseases = ent.diseases.filter((d) => d.until > now);
      for (const d of ent.diseases) d.anim?.update(dt * 1000);
    }
    const due = (d) => now - d.until > -100 && ((BigInt.asUintN(64, BigInt(d.m2 ?? 0)) & EXPIRY_CHECKED.low) || (BigInt.asUintN(64, BigInt(d.m1 ?? 0)) & EXPIRY_CHECKED.high));
    if (this.diseases?.some(due)) this.net?.cancelDebuff();
  }
  drawDiseases(ctx, cam, p = this.player, list = this.diseases) {
    for (const d of list || []) {
      const n = d.anim?.node;
      if (!n) continue;
      // on a ghost, it goes round with the ghost over its tombstone
      const g = this.ghostAt(p), px = g ? g.x : p.x, py = g ? g.y : p.y;
      const o = n.origin || [0, 0], y = d.head ? py - 65 : py;
      this.assets.draw(ctx, n, snapPx(px - o[0] - cam.x), snapPx(y - o[1] - cam.y));
    }
  }

  /**
   * A monster starts an attack: its sound and effect; if we control it, the server hears which attack it was and
   * what it aims at (for the other players' games).
   */
  mobAttackStart(m, a, lands = []) {
    sfx.play(`Mob/${pad(Number(m.spawn.id), 7)}/Attack${a.n === 9 ? 'F' : a.n}`, { volume: this.volumeAt(m.x, m.y) });
    // an area attack marks each spot that will erupt with its areaWarning, at the bottom middle of the spot
    const warn = a.info.areaWarning && Game.fxNode(a.info.areaWarning), spots = lands.filter((l) => l.warn);
    if (warn && spots.length) {
      const frames = new Anim(warn, false).frames;
      this.assets.preload(frames).then(() => { for (const l of spots) this.fx.push({ anim: new Anim(warn, false), x: l.warn.x, y: l.warn.y, flip: false }); });
    }
    // a ball: its art (which faces left) turned along its line by the whole angle of the way back, never mirrored;
    // with a rotatePeriod it also spins a whole turn in that many ms, clockwise flying right, the other way left
    const ballArt = a.info.ball && Game.fxNode(a.info.ball), spin = Number(a.info.ball?.rotatePeriod) || 0;
    for (const l of lands) {
      if (!l.ball || !ballArt) continue;
      const dx = l.ex - l.sx, dy = l.ey - l.sy, deg = (Math.atan2(-dy, -dx) * 180) / Math.PI;
      l.flip = false;
      l.angle = (deg * Math.PI) / 180;
      l.spin = spin ? (deg > 90 || deg < -90 ? spin : -spin) : 0;
      l.anim = new Anim(ballArt, true);
      this.assets.preload(l.anim.frames);
    }
    // effect, then effect0, effect1... up to the first missing one, all at effectAfter: effectType 1 strikes the floors
    this.after(Number(a.info.effectAfter) || 0, () => {
      for (let i = -1; ; i++) {
        const e = a.info[i < 0 ? 'effect' : `effect${i}`], fx = e && Game.fxNode(e);
        if (!fx) break;
        if (Number(e.effectType) === 1) { this.mobBolts(m, e); continue; }
        const anim = new Anim(fx, false);
        this.assets.preload(anim.frames).then(() => this.fx.push({ anim, follow: m }));
      }
    });
    if (!m.controlled || !this.net || m.oid == null || m.deathAttack) return;
    // as the client sends an attack: its movement starts afresh, and the path goes with it (planAction) - standing
    // still through the attack's pose
    const facing = m.attacking?.facing ?? (m.facingRight ? 0 : 1), data = m.attacking?.data | 0;
    m.restartAI(this.player); m.vx = 0;
    const { start, moves } = m.planAction(m.animMs(`attack${a.n}`), m.actionStance ?? m.stance);
    this.net.moveMob(m.oid, start, moves, (12 + a.index) * 2 + facing, data & 0xff, (data >>> 8) & 0xff, m.flying ? (m.fly ?? false) : null, m.moveNibbles(), data >> 16);
    m.moveWait = true;
  }
  /**
   * effect0 of effectType 1 (Papulatus's lightning): across the lt/rb box around the monster, every effectDistance
   * (randomPos: plus up to a third of it), one of its variants on each floor crossing the box; after its delay each
   * starts 100-500ms in, at 50-100% alpha.
   */
  mobBolts(m, e) {
    const vars = Object.keys(e).filter((k) => /^\d+$/.test(k)).map((k) => Game.fxNode(e[k])).filter(Boolean);
    const lt = e.lt || [0, 0], rb = e.rb || [0, 0], step = Number(e.effectDistance) || 0;
    if (!vars.length || step <= 0) return;
    const left = m.x + lt[0], right = m.x + rb[0], top = m.y + lt[1], bottom = m.y + rb[1], rnd = (n) => Math.floor(Math.random() * n);
    const spots = [];
    for (let x0 = left; x0 < right; x0 += step) {
      const x = Number(e.randomPos) ? x0 + rnd(Math.max(1, Math.trunc(step / 3))) : x0;
      for (const f of this.map.fh.floors) {
        if (x < f.x1 || x > f.x2) continue;
        const y = Math.trunc((f.y2 - f.y1) * (x - f.x1) / (f.x2 - f.x1)) + f.y1;
        if (y >= top && y <= bottom) spots.push({ x, y: y + rnd(5) - 2, node: vars[rnd(vars.length)] });
      }
    }
    const delay = Number(e.delay) || 0;
    for (const q of spots) this.after(delay + (rnd(5) + 1) * 100, async () => {
      const anim = new Anim(q.node, false); await this.assets.preload(anim.frames);
      this.fx.push({ anim, x: q.x, y: q.y, flip: false, alpha: (0x80 + rnd(0x80)) / 255 });
    });
  }
  /** A Hypnotized monster, or in a Monster Carnival one on your team: it doesn't hurt you. */
  friendlyToYou(m) {
    if (hypnotized(m)) return true;
    const type = Number(this.map?.info?.fieldType);
    return (type === 10 || type === 15) && this.carnivalTeam !== undefined && m.team === this.carnivalTeam;
  }
  /**
   * A monster's strike on the monsters of the other side (one Hypnotized, the other not): up to 15 whose bodies
   * (joined with where they were a tick before) meet its box, or the ball's point `pt`; a shot only the monster it
   * was aimed at. Never an escort (info/damagedByMob); each struck through mobHitsMob.
   */
  mobAttackMobs(m, l, pt = null) {
    if (!this.net || this.player?.id == null) return;
    if (l.type === 1) {
      const v = (l.data & 3) === 3 ? this.lifeByOid.get(l.data >>> 2) : null;
      if (v && v !== m && v.kind === 'Mob' && v.alive && !v.dying) this.mobHitsMob(m, v, l.a);
      return;
    }
    const box = pt ? { left: pt.x, right: pt.x + 1, top: pt.y, bottom: pt.y + 1 } : l.rect;
    let n = 0;
    for (const v of this.map.life) {
      if (n >= 15) break;
      if (v === m || v.kind !== 'Mob' || !v.alive || v.dying || v.oid == null || hypnotized(v) === hypnotized(m)) continue;
      if (Number(v.src?.info?.damagedByMob) || !boxesMeet(v.hitBox(true), box)) continue;
      n++;
      this.mobHitsMob(m, v, l.a);
    }
  }
  /**
   * Monster m strikes monster v of the other side (MOB_DAMAGE_MOB), at most once in 2s per struck monster. The
   * damage: (atk x (0.8 + 0.05r) + 100) x atk / 100 less def x (0.5 + 0.1r) (none under 1 def), magic with MADamage /
   * MDDamage and 0.75; not floored. With an attack, its hit art at a random point of v's body and its CharDam sound;
   * a body touch (a = null) sends no attack (-1) and its side by where they stand.
   */
  mobHitsMob(m, v, a = null) {
    if (!this.net || this.player?.id == null || hypnotized(v) === hypnotized(m)) return;
    const now = performance.now();
    if (now - (v.mobHitAt ?? -Infinity) < 2000) return;
    v.mobHitAt = now;
    const magic = !!a?.info?.magic;
    const atk = Number(m.src.info?.[magic ? 'MADamage' : 'PADamage']) || 0, def = Number(v.src.info?.[magic ? 'MDDamage' : 'PDDamage']) || 0;
    const atkRoll = atk * ((magic ? 0.75 : 0.8) + 0.05 * Math.random()), defRoll = def < 1 ? 0 : def * (0.5 + 0.1 * Math.random());
    const dmg = Math.trunc((atkRoll + 100) * atk * 0.01 - defRoll);
    const b = v.hitBox(), cx = Math.round((b.left + b.right) / 2), cy = Math.round((b.top + b.bottom) / 2);
    const hit = a?.info?.hit && Game.fxNode(a.info.hit);
    if (hit) {
      const anim = new Anim(hit, false), x = b.left + Math.random() * (b.right - b.left), y = b.top + Math.random() * (b.bottom - b.top);
      this.assets.preload(anim.frames).then(() => this.fx.push({ anim, x, y, flip: m.facingRight }));
    }
    if (a && CHAR_DAM[a.index]) sfx.play(`Mob/${pad(Number(m.spawn.id), 7)}/${CHAR_DAM[a.index]}`, { volume: this.volumeAt(v.x, v.y) });
    v.hit(Math.max(0, dmg), m.x > v.x);
    this.damageNumbers(v, [Math.max(0, dmg)], false);
    const left = a ? !m.facingRight : v.x < m.x;
    this.net.mobDamageMob(m.oid, this.player.id, v.oid, a ? a.index : -1, dmg, left, cx, cy);
  }
  /** A monster no longer invincible or disabled plays its skill16 (Balrog turning dark, and coming back), with its line. */
  mobIsBack(m) {
    if (m.dying || !m.playSkill16?.()) return;
    const t = this.speakTable(m), n = t.findIndex((x) => x.action === 36), lines = t[n]?.lines;
    if (lines?.length) { m.chat = null; this.mobSay(m, n, Math.floor(Math.random() * lines.length)); }
  }
  /** A monster that can't attack now: status bit 31's second byte, or info/disable when that status isn't on it. */
  mobDisabled(m) { return m.status?.second & 0x80000000 ? !!m.disableValue : !!Number(m.src?.info?.disable); }
  /**
   * The last Hypnotized monster, while we control it, standing or flying: every 2s or more, the first monster that
   * attacks with its body (info/bodyAttack), isn't Hypnotized, an escort or unable to attack, and whose attack boxes
   * or body core (its middle, 25px in from the sides, 30 from the top, 10 from the bottom) meet its body, and it hurt
   * each other: two MOB_DAMAGE_MOB with no attack.
   */
  hypnoTouch() {
    const h = this.lastHypnotized;
    if (!h || !h.controlled || !h.alive || h.dying || !this.map.life.includes(h) || h.attacking || (!h.flying && !h.fh)) return;
    const now = performance.now();
    if (now - (this.hypnoTouchAt ?? -Infinity) < 2000) return;
    const hb = h.hitBox(), meets = (b) => b.left <= hb.right && hb.left <= b.right && b.top <= hb.bottom && hb.top <= b.bottom;
    for (const v of this.map.life) {
      if (v === h || v.kind !== 'Mob' || !v.alive || v.dying || v.oid == null || hypnotized(v)) continue;
      const info = v.src?.info || {};
      if (Number(info.notAttack) || !Number(info.bodyAttack) || Number(info.damagedByMob) || this.mobDisabled(v)) continue;
      const core = v.touchBox();
      // an attack's range (lt / rb from where it stands, mirrored when it faces right)
      const byAttack = (v.attacks || []).some((a) => {
        const r = a.info?.range;
        if (!r?.lt || !r?.rb) return false;
        const [l, rt] = v.facingRight ? [v.x - r.rb[0], v.x - r.lt[0]] : [v.x + r.lt[0], v.x + r.rb[0]];
        return meets({ left: l, right: rt, top: v.y + r.lt[1], bottom: v.y + r.rb[1] });
      });
      if (!meets(core) && !byAttack) continue;
      this.mobHitsMob(v, h); this.mobHitsMob(h, v);
      this.hypnoTouchAt = now;
      return;
    }
  }
  /**
   * While a monster is Hypnotized (the last one put under it), the monsters we control with nothing to go after pick
   * their target. That monster takes the nearest monster whose body is within 300px across and 100px up or down of
   * it (not a Hypnotized one, an escort or one of your Monster Carnival team) when one of its attacks reaches that
   * body or it is within 40 (a third of the height between them plus a tenth of the distance across). A monster that
   * attacks first (info/firstAttack) takes the Hypnotized one when that is no further away than you and one of its
   * attacks reaches it or it is within 40; otherwise it goes after you as before. (Going after you because the server
   * says so is a way of moving in the client, not a target: the Hypnotized one, set on you only by that, still picks.)
   */
  hypnoTargets() {
    const h = this.lastHypnotized;
    if (!h || !h.alive || h.dying || !this.map.life.includes(h)) return;
    const p = this.player;
    const score = (a, b) => Math.trunc(Math.abs(Math.round(a.y) - Math.round(b.y)) / 3) + Math.trunc(Math.abs(Math.round(a.x) - Math.round(b.x)) / 10);
    // whether m would pick one of its attacks on t (Mob.pickAttack)
    const reaches = (m, t) => !!m.attacks?.length && !!m.pickAttack(t);
    for (const m of this.map.life) {
      if (m.kind !== 'Mob' || !m.controlled || !m.alive || m.dying || m.oid == null || m.attacking || this.carnivalAlly(m)) continue;
      // a target of its own stays (the Hypnotized one's going after you is only the server's aggro, a way of moving)
      if (m.aggro && !(m === h && m.aggro === p)) continue;
      if (m === h) {
        const area = { left: h.x - 300, right: h.x + 300, top: h.y - 100, bottom: h.y + 100 };
        let v = null, best = Infinity;
        for (const o of this.map.life) {
          if (o === h || o.kind !== 'Mob' || !o.alive || o.dying || o.oid == null || !o.hasBody || hypnotized(o) || this.carnivalAlly(o) || Number(o.src?.info?.damagedByMob)) continue;
          const b = o.hitBox();
          if (b.right < area.left || b.left > area.right || b.bottom < area.top || b.top > area.bottom) continue;
          const d = (o.x - h.x) ** 2 + (o.y - h.y) ** 2;
          if (d < best) { best = d; v = o; }
        }
        if (v && (reaches(m, v) || score(m, v) <= 40)) m.chase(v);
      } else if (Number(m.src?.info?.firstAttack)) {
        const sh = score(m, h);
        if (sh <= score(m, p) && (reaches(m, h) || sh <= 40)) m.chase(h);
      }
    }
  }
  /** The client works a monster's strikes out only from one that may attack (no notAttack, not disabled) and, when it is Hypnotized, only from the last one put under it. */
  mobMayStrike(m) { return !((hypnotized(m) && m !== this.lastHypnotized) || Number(m.src?.info?.notAttack) || this.mobDisabled(m)); }
  /**
   * One strike of a monster's attack coming due (Mob.registerAttack): with info/tremble the screen shakes; the
   * monsters of the other side it strikes are struck; and you - in its box, your body joined with where you were a
   * tick before (a jumpAttack box only while you stand on a floor); a shot when it was aimed at you, wherever you are.
   */
  mobAttackLand(m, l) {
    const a = l.a, p = this.player;
    if (Number(a.info?.tremble)) this.shakeScreen(30, true);   // Zakum's arms, Horntail, Balrog...
    if (!this.mobMayStrike(m)) return;
    this.mobAttackMobs(m, l);
    if (!this.net || this.dead || !this.stats || !m.alive || this.invincible > 0) return;
    const hit = l.type === 1 ? (l.data >>> 2) === (p.id & 0x3fffffff) && (l.data & 3) === 0
      : boxesMeet(l.rect, this.playerBody(this.prevPos)) && (l.type !== 0 || !Number(a.info.jumpAttack) || !!p.fh);
    if (hit) this.mobAttackHurts(m, a);
  }
  /** A monster's ball where it is this frame: it strikes the monsters of the other side there, and you once it is within your body. */
  mobBallAt(m, l, x, y) {
    if (!this.mobMayStrike(m)) return;
    this.mobAttackMobs(m, l, { x, y });
    if (l.hitYou || !this.net || this.dead || !this.stats || !m.alive || this.invincible > 0) return;
    const b = this.playerBody(this.prevPos);
    if (x >= b.left && x < b.right && y >= b.top && y < b.bottom) { l.hitYou = true; this.mobAttackHurts(m, l.a); }
  }
  /**
   * A monster's attack strikes you: its damage (MADamage when magic, else PADamage); then, hit or miss, its hit art and
   * its CharDam sound - the art on you (hit/attach, turned your way; hit/attachfacing, turned toward the monster) or at
   * a random point of your body (joined with where you were a tick before), turned away from the monster.
   */
  mobAttackHurts(m, a) {
    const p = this.player, magic = !!a.info.magic, knock = m.x > p.x ? -1 : 1;
    const power = Number(magic ? a.info.MADamage ?? m.src.info?.MADamage : a.info.PADamage ?? m.src.info?.PADamage) || 1;
    if (!this.hurtBy(m, power, magic, a.index, knock, a.info)) return;
    const node = a.info.hit, hit = node && Game.fxNode(node);
    if (hit) {
      const anim = new Anim(hit, false);
      let e;
      if (Number(node.attach)) e = { anim, follow: p };
      else if (Number(node.attachfacing)) e = { anim, pin: () => ({ x: p.x, y: p.y }), flip: m.x > p.x };
      else {
        const b = this.playerBody(this.prevPos), r = (n) => (n > 0 ? Math.floor(Math.random() * n) : 0);
        e = { anim, x: b.left + r(b.right - b.left), y: b.top + r(b.bottom - b.top), flip: knock > 0 };
      }
      this.assets.preload(anim.frames).then(() => this.fx.push(e));
    }
    if (CHAR_DAM[a.index]) sfx.play(`Mob/${pad(Number(m.spawn.id), 7)}/${CHAR_DAM[a.index]}`);
  }
  /**
   * A shot's target in your game, for its start check: your body (aimed at you), a monster's (kind 3, by its oid);
   * null for anyone else.
   */
  aimedBody(data) {
    const kind = data & 3, id = data >>> 2;
    if (kind === 0 && id === ((this.player?.id ?? -1) & 0x3fffffff)) return this.playerBody();
    if (kind === 3) { const v = this.lifeByOid.get(id); return v?.kind === 'Mob' ? v.hitBox() : null; }
    return null;
  }
}
