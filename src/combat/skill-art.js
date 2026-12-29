/**
 * What skills look and sound like: their effects, hit art, afterimages, projectiles, spell art and screen shakes.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { Anim } from '../world/anim.js';
import { Footholds } from '../world/physics.js';
import { drawParts } from '../characters/character.js';
import { lineDelay } from './effects.js';
import { pad, frames } from '../data/assets.js';
import { sfx } from '../data/audio.js';
import { allCanvases } from '../ui/kit/win.js';
import { settings } from '../app/settings.js';
import { snapPx } from '../render/view.js';
import { MONSTER_MAGNETS, BIG_BANGS, EXPLOSION, ULTIMATE_SPELLS, SOUL_ARROWS, FINISHERS, DASH_TICK, SHOUT, GRENADE, BLAST, CHARGE_LOOKS, HOLD_ART, BATTLESHIP, isSkillVehicle, flightMs, NO_AMMO, BALL_ALONE, SHOTLESS } from '../game/shared.js';
import { drawnRight, Game } from '../game/game.js';
import { beginnerOf } from '../data/jobs.js';
import { onMadeSkill } from './made-skills.js';

const BLAST_USE = { 1211003: 'Use2', 1211004: 'Use2', 1211005: 'Use3', 1211006: 'Use3', 21111005: 'Use3', 1211007: 'Use4', 1211008: 'Use4',
  15101006: 'Use4', 1221003: 'Use5', 1221004: 'Use5', 11111007: 'Use5' };
// Avenger keeps its own Hit over a cash star's
const AVENGERS = new Set([4111005, 14111002]);
// shots that make no Attack2 as they leave: Hurricane, Battleship Cannon / Torpedo, Wind Piercing, Wind Shot, the
// homing ones, Shadow Meso, Storm Break, Vampire
const SILENT_SHOTS = new Set([3121004, 13111002, 5221007, 5221008, 13111006, 13111007, 5211006, 5220011, 22151002, 4111004, 13101005, 14101006]);
// Barrage, Demolition and the like: only their first line sounds their Hit (Arrow Bomb's only if it hurt)
const FIRST_HIT_ONLY = new Set([5121007, 15111004, 5121004, 22171002, 3101005]);
const HIT_SPLIT = new Set([5101004, 15101003, 5101003]);
/**
 * A blow with no art of its skill's own (a plain attack, or a skill without a `hit`) shows its weapon's, from
 * Character/Afterimage/hit.img: `sword` for one- and two-handed swords and axes, daggers, spears and polearms, `mace`
 * for blunt weapons, wands, staves, bows, crossbows, claws, knuckles and guns (none for others, a summon's included);
 * `F` after it for a finishing pose, else `1` or `2` at random.
 */
const WEAPON_HIT_SWORD = new Set([30, 31, 33, 40, 41, 43, 44]), WEAPON_HIT_MACE = new Set([32, 37, 38, 39, 42, 45, 46, 47, 48, 49]);
const FINISH_POSES = new Set(['swingOF', 'swingTF', 'swingPF', 'stabOF', 'stabTF', 'shootF']);
/** The numbered art under a hit node (hit/0, hit/1...), or none when the node is one piece of art itself. */
function hitKids(h) {
  if (!h || typeof h !== 'object' || frames(h).some((f) => f?._canvas)) return [];
  return Object.keys(h).filter((k) => /^\d+$/.test(k) && h[k] && typeof h[k] === 'object');
}
// one hit art for the whole attack, on its first line
const HIT_ART_ONCE = new Set([5121004, 5121007, 15111004, 14101006, 11111006, 22171002]);
// effects left where they were cast: Aerial Strike, Shockwave, Corkscrew Blow, Demolition; on the Battleship
// Flamethrower and Ice Splitter use effect_ship
const FIXED_FX = new Set([5221003, 5111006, 15111003, 5101004, 15101003, 5121004, 2111002]), SHIP_FX = new Set([5211004, 5211005]);
const MUZZLE_FX = new Set([5001003, 5201004, 5210000, 5221009]);
/** Spear / Pole Arm Crusher: their effect layers go up to effect<attackCount>. */
const CRUSHERS = new Set([1311001, 1311002]);
/** Iron Body (the Warrior's and the Dawn Warrior's) and Magic Armor (the Magician's and the Blaze Wizard's): their cast is the character (lookFlash). */
const LOOK_FLASH = new Set([1001003, 11001001, 2001003, 12001002]);
/** Riding skills: their cast shows nothing; their art plays as the ride starts and as it ends (mountArt). */
const RIDE_SKILLS = new Set([1004, 10001004, 20001004, 20011004, 1013, 10001014, 1017, 10001019, 20001019, 1018, 10001022, 20001022,
  1019, 10001023, 20001023, 1027, 1028, 1029, 1030, 1031, 10001027, 10001028, 10001029, 10001030, 10001031,
  20001027, 20001028, 20001029, 20001030, 20001031, 20011027, 20011028, 20011029, 20011030, 20011031, 5221006]);
/** Others' shots drawn their own way (shotPlan): Energy Orb, Spark, Torpedo. */
const REMOTE_OWN_WAY = new Set([5121002, 15111006, 5221008]);
/** Others' shots whose one ball flies to the farthest monster: Soul Blade, Shark Wave, Wind Piercing, Combo Smash, Combo Fenrir. */
const REMOTE_FAR = new Set([11101004, 15111007, 13111006, 21100004, 21110004]);
/** Made shots that fly one ball of their own however many hits they have (own.each: one for each): id -> its shape. */
const ONE_BALL = new Map();
onMadeSkill((id, own, node) => { if (own.type === 'shot' && own.shape !== 'rain' && !own.each && (node.ball || own.uses)) ONE_BALL.set(id, own.shape || ''); });
/** Others' shots that fly their ball, never the item: Hurricane (both), Battleship Cannon, Wind Shot, the homing shots. */
const REMOTE_BALL_ONLY = new Set([3121004, 13111002, 5221007, 13111007, 5211006, 5220011, 22151002]);
/** Which weapons a cash bullet suits: 5020xxx bows and crossbows, 5021xxx claws, 5022xxx guns. */
const CASH_FITS = { 5020: [145, 146], 5021: [147], 5022: [149] };
/** Skills that keep their own hit art over a cash star's: Arrow Bomb, Phoenix, Frostprey, Gaviota, Corkscrew Blow x2, Double Uppercut, Band of Thieves, Barrage x2. */
const CASH_HIT_OWN = new Set([3101005, 3121006, 3221005, 5211002, 5101004, 15101003, 5101003, 4211004, 5121007, 15111004]);
/** Invincible Barrier and Power Explosion (every beginner's): the screen goes dark behind their caster as they're cast. */
const DOJO_BURSTS = new Set([1010, 1011, 10001010, 10001011, 20001010, 20001011, 20011010, 20011011]);
/** Brandish (the Hero's and the Dawn Warrior's): its art and pose go by the weapon held. */
const BRANDISHES = new Set([1121008, 11111004]);
/** Time between one shot's arrows: Strafe 60ms, throwing stars 120ms, Double Shot (gun) and Burst Fire 240ms. */
function arrowGap(skillId, ammoId) {
  if (Math.floor(ammoId / 10000) === 207 || Math.floor(ammoId / 1000) === 5021 || skillId === 5221007 || skillId === 4111004) return 120;
  if ([3111006, 3211006, 13111001].includes(skillId)) return 60;
  return skillId === 5001003 || skillId === 5210000 ? 240 : 0;
}

export class GameSkillArt {
  /**
   * The screen darkening a few skills bring: black over the whole view, fading in over `fadeIn` ms, held `hold` ms,
   * fading out over `fadeOut` ms, at most `alpha` (0-255). `behind`: the character it lies just behind (what is drawn
   * before that character is covered: the map, those behind); null: over the whole world, under the skill art.
   */
  darken(fadeIn, hold, fadeOut, alpha, behind = null) {
    (this.darkens ??= []).push({ t0: performance.now(), fadeIn, hold, fadeOut, alpha, behind });
  }
  drawDarkens(ctx, cam, behind) {
    const list = this.darkens, now = performance.now();
    if (!list?.length) return;
    for (const d of list) {
      const t = now - d.t0;
      if (d.behind !== behind || t >= d.fadeIn + d.hold + d.fadeOut) continue;
      const k = t < d.fadeIn ? t / d.fadeIn : t < d.fadeIn + d.hold ? 1 : 1 - (t - d.fadeIn - d.hold) / d.fadeOut;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, (d.alpha / 255) * k));
      ctx.fillStyle = '#000';
      ctx.fillRect(-4, -4, (cam.w ?? 800) + 8, (cam.h ?? 600) + 8);
      ctx.restore();
    }
    this.darkens = list.filter((d) => now - d.t0 < d.fadeIn + d.hold + d.fadeOut);
  }
  /** The screen shake of a skill landing (see SHAKERS); `near` is 400 for your own, 400 less the distance for another's. */
  startShake(skillId, near, delay) {
    if (near <= 0) return;
    const shout = skillId === SHOUT;
    this.shakeScreen(near / (shout ? 15 : 25), shout, delay);
  }
  /**
   * Shake the screen by px at first, easing by 8% each 30ms step for 2s at most (quick: by 15%, for 1.5s), after delay
   * ms; one given a duration doesn't ease and lasts that much longer. Only with SHAKE UP on, unless forced.
   */
  shakeScreen(px, quick, delay = 0, duration = 0, forced = false) {
    if (!forced && !settings.shake) return;
    this.after(delay, () => { this.shake = { s: px, f: duration ? 1 : quick ? 0.85 : 0.92, left: (quick ? 1500 : 2000) + duration, acc: 0, dx: 0, dy: 0 }; });
  }
  shakeStep(dt) {
    const k = this.shake;
    k.acc += dt * 1000; k.left -= dt * 1000;
    while (k.acc >= DASH_TICK && this.shake) {
      k.acc -= DASH_TICK;
      const r = Math.trunc(k.s);
      k.dx = r ? Math.floor(Math.random() * (2 * r)) - r : 0; k.dy = r ? Math.floor(Math.random() * (2 * r)) - r : 0;
      k.s *= k.f;
      if (k.s < 1 || k.left <= 0) this.shake = null;
    }
  }
  /**
   * Your swing's afterimage tier, as the client takes it: the mastery your weapon's mastery skill gives (its level's
   * `mastery`) - swords Sword Mastery (the Fighter's, else the Page's, else the Dawn Warrior's), axes Axe Mastery, blunt
   * weapons BW Mastery, daggers Dagger Mastery, spears Spear Mastery and polearms Pole Arm Mastery (each with the
   * Beholder's), an Aran's polearm Polearm Mastery (High Mastery's once learned), knuckles Knuckler Mastery (a Thunder
   * Breaker's own); anything else 0.
   */
  afterimageLevel() { return Math.max(this.gameAfterimageLevel(), this.madeMastery()); }
  gameAfterimageLevel() {
    const sb = this.skills, m = (id) => (sb?.level(id) ? Number(sb.levelData(id)?.mastery) || 0 : 0);
    const job = this.stats?.job || 0;
    switch (Math.floor(this.weaponId() / 10000) % 100) {
      case 30: case 40: return m(1100000) || m(1200000) || m(11100000);
      case 31: case 41: return m(1100001);
      case 32: case 42: return m(1200001);
      case 33: return m(4200000);
      case 43: return m(1300000) + m(1321007);
      case 44: return Math.floor(job / 100) === 21 || job === 2000 ? m(21120001) || m(21100000) : m(1300001) + m(1321007);
      case 48: return m(Math.floor(job / 1000) === 1 ? 15100001 : 5100001);
      default: return 0;
    }
  }
  /** Character/Afterimage/<weapon's afterImage>.img: the swing trail for this action, by level tens. */
  async loadAfterimage() {
    const name = this.windows?.info(this.weaponId())?.afterImage;
    if (name === this.afterimageName) return;
    this.afterimageName = name; this.afterimage = null;
    if (!name) return;
    const img = await this.assets.json(`Character/Afterimage/${name}.img`);
    if (this.afterimageName === name) this.afterimage = img;
  }
  async playAfterimage(action, frame, skillId = 0, ent = this.player, charge = 0) {
    const local = ent === this.player;
    const name = local ? this.windows?.info(this.weaponId())?.afterImage : ent.look?.weapon?.info?.afterImage;
    const set = local ? this.afterimage : this.afterimageSet(name);
    // (theirs by the mastery their attack carried, as the client picks it; ours by our mastery skills)
    const lv = local ? this.afterimageLevel() : ent.mastery || 0;
    const own = skillId && (await this.skills?.ensure(skillId))?.afterimage;
    // a skill with its own trail (Dragon Fury's dragon) uses it instead of the weapon's, under the weapon's
    // afterImage name and the pose; with nothing there, no trail at all
    let node = set?.[lv]?.[action]?.[frame];
    if (own) {
      const sk = own[name]?.[action];
      node = sk && Object.entries(sk).find(([, v]) => v && typeof v === 'object' && !Array.isArray(v))?.[1];
    }
    // a weapon charge's (CHARGE_ART number) trail in place of either, under the weapon's afterImage name
    if (charge && name) node = set?.charge?.[charge]?.[action]?.[frame];
    const fx = Game.fxNode(node);
    if (!fx) return;
    const anim = new Anim(fx, false);
    await this.assets.preload(anim.frames);
    // a gun's shot flashes at the end of its barrel
    this.fx.push({ anim, follow: ent, flip: ent.facingRight, muzzle: action === 'shot' });
  }
  /**
   * Where the end of a gun's barrel is in the frame `ent` shows now (the weapon's muzzle point, turned, mirrored and
   * moved as the frame is drawn), or null without one.
   */
  muzzlePoint(ent) {
    const look = ent === this.player ? this.look : ent?.look;
    const parts = look?.compose(ent.action || look.standAction(), ent.frame || 0), m = parts?.muzzle;
    if (!m) return null;
    const r = ((parts.rotate || 0) * Math.PI) / 180;
    let x = m[0] * Math.cos(r) - m[1] * Math.sin(r), y = m[0] * Math.sin(r) + m[1] * Math.cos(r);
    if (parts.flip) x = -x;
    if (parts.move) { x += parts.move[0]; y += parts.move[1]; }
    if (ent.facingRight) x = -x;
    return { x: ent.x + x, y: ent.y + y };
  }
  /** Character/Afterimage/<name>.img, loaded once for everyone who swings that kind of weapon. */
  afterimageSet(name) {
    if (!name) return null;
    const c = (this.afterimages ??= new Map());
    if (!c.has(name)) { c.set(name, null); this.assets.json(`Character/Afterimage/${name}.img`).then((j) => c.set(name, j)); }
    return c.get(name);
  }
  /** Another player's swing trail: on the trail's frame of their pose, at their attack's speed. */
  remoteAfterimage(rp, skillId, kind) {
    const action = rp.attack, look = rp.look;
    if (!action || !look) return;
    const set = this.afterimageSet(look.weapon?.info?.afterImage), lv = rp.mastery || 0;
    const charge = kind === 'melee' ? this.chargeTrailOf(rp) : 0;   // (their weapon charge, as their swing came in)
    const last = Math.max(0, look.frameCount(action) - 1);
    // (a skill's own trail for the weapon on its own frame: Over Swing's hidden swings)
    const own = skillId && this.skills?.node(skillId)?.afterimage?.[look.weapon?.info?.afterImage]?.[action];
    const keys = Object.keys((charge ? set?.charge?.[charge]?.[action] : own || set?.[lv]?.[action]) || {}).filter((k) => /^\d+$/.test(k)).map(Number);
    const frame = kind === 'ranged' ? Math.min(1, last) : kind === 'magic' ? last : keys.length ? Math.min(...keys) : last;
    let t = 0; for (let i = 0; i < frame; i++) t += look.delay(action, i);
    this.after(t * (rp.attackScale || 1), () => {
      if (rp.attack !== action) return;
      this.playAfterimage(action, frame, skillId, rp, charge);
      if (kind === 'melee') this.playWeaponSound(rp);   // their shots sound as they fly instead
    });
  }
  async playBasicEff(name, x, y, flip) {
    const node = name.split('/').reduce((n, k) => n?.[k], this.basicEff ??= await this.assets.json('Effect/BasicEff.img'));
    if (!node) return;
    const anim = new Anim(node, false);
    await this.assets.preload(anim.frames);
    this.fx.push({ anim, x, y, flip });
  }
  /**
   * A summon attack's info/effect (Silver Hawk's, Golden Eagle's): once, effectAfter ms on, on the summon and moving
   * with it, mirrored when it faces right; a later attack's takes the place of one not shown yet. (No sound: the data
   * has no Summoned sound for it.)
   */
  summonEffect(sm, info, left) {
    const fx = info?.effect && Game.fxNode(info.effect);
    if (!fx) return;
    const token = (sm.effectToken = (sm.effectToken || 0) + 1);
    this.after(Number(info.effectAfter) || 0, async () => {
      if (sm.effectToken !== token || sm.dying) return;
      const anim = new Anim(fx, false);
      await this.assets.preload(anim.frames);
      this.fx.push({ anim, pin: () => sm.shown || sm, flip: !left });
    });
  }
  /**
   * An Octopus's ball (yours): from (sx, sy) to the struck point over `ms`, turned along its way (its art faces left),
   * never mirrored, its frames looping 120ms each, fading out over its last 200ms.
   */
  async summonBall(node, sx, sy, tx, ty, ms) {
    const fx = Game.fxNode(node);
    if (!fx) return;
    const anim = new Anim(fx, true);
    anim.defaultDelay = 120;
    await this.assets.preload(anim.frames);
    this.shots.push({ anim, sx, sy, tx, ty, t: 0, dur: ms / 1000, flip: false, angle: Math.atan2(-(ty - sy), -(tx - sx)), fadeLast: 0.2 });
  }
  /**
   * Another player's ranged attack as the client draws it, from what their packet says: each monster in its order, its
   * side by where it stands; the shot from 28px over their feet and 50px towards it (Shark Wave 150, Soul Blade 70 the
   * way they face) to just inside the near side of its body (10px in, at most its middle, at that height kept within
   * it), no further than 400px, over 1.5ms a pixel of the whole way; its bulletCount (twice with Shadow Partner) 14px
   * apart up and down, as far apart in time as yours, from 30px behind once past the first bulletCount / 2 monsters
   * with the partner; the item only to the first monster (every one for Rapid Fire), the skill's ball to the rest; none
   * when the start is already at the body (a skill without a box), nor for the shots that throw nothing; each going
   * with its monster. Soul Blade, Shark Wave, Wind Piercing and Combo Smash / Fenrir fly one ball to the farthest
   * monster's x; with none struck, the shots fly 200px (300 from a bow or crossbow), 8px apart, Shadow Partner's 30px
   * short. Returns when each monster is struck (ms after the launch delay `D`), or null for Energy Orb, Spark, Torpedo.
   */
  remoteShots(rp, a, ld, mobs, D) {
    const id = a.skill || 0;
    if (REMOTE_OWN_WAY.has(id)) return null;
    const bc = Math.max(1, ld?.bulletCount || 1), pf = rp.partner ? 2 : 1, n = bc * pf, G = arrowGap(id, a.projectile || 0);
    const x0 = Math.round(rp.x), y0 = Math.round(rp.y) - 28, dir = rp.facingRight ? 1 : -1;
    const made = id ? this.skills?.node(id)?.own : null, ball = !!(id && Game.fxNode(this.skills?.node(id)?.ball)), far = REMOTE_FAR.has(id), combo = id === 21100004 || id === 21110004;
    const itemOk = !(rp.soulArrow && !ball) && !REMOTE_BALL_ONLY.has(id) && !(made?.uses && !made.throws), boxed = !id || !!(ld?.lt && ld?.rb);
    const one = ONE_BALL.has(id), targets = [];
    for (const [i, m] of mobs.entries()) {
      const left = m.x < rp.x, r = typeof m.hitBox === 'function' ? m.hitBox(true) : null;
      if (!r || r.right <= r.left || r.bottom <= r.top) break;
      const sx = id === 11101004 ? x0 + dir * 70 : x0 + (left ? -1 : 1) * (id === 15111007 ? 150 : 50);
      const mid = Math.trunc((r.left + r.right) / 2);
      let px = left ? Math.max(mid, r.right - 10) : Math.min(mid, r.left + 10), py = Math.min(Math.max(y0, r.top), r.bottom);
      const d = Math.hypot(px - sx, py - y0), F = Math.trunc(d * 1.5);
      if (d > 400) { px = sx + ((px - sx) * 400) / d; py = y0 + ((py - y0) * 400) / d; }
      // when it strikes: its flight; Arrow Bomb's later monsters 200ms after the first, Inferno's / Blizzard's
      // (i + 4) x 30ms after it, Arrow Rain's / Arrow Eruption's 400ms after the launch delay again
      let delay = F;
      if (i > 0) {
        if (id === 3101005) delay = targets[0].delay + 200;
        else if (id === 3111003 || id === 3211003) delay = targets[0].delay + (i + 4) * 30;
        else if (id === 3111004 || id === 13111000 || id === 3211004) delay = D + 400;
      }
      targets.push({ mob: m, delay, px, py });
      if (far || one || SHOTLESS.has(id) || (!boxed && (left ? sx <= r.right : sx >= r.left))) continue;
      const startX = i < Math.floor(bc / pf) ? sx : sx - dir * 30, item = itemOk && (i === 0 || id === 5221004) ? a.projectile || 0 : 0;
      for (let k = 0; k < n; k++) {
        const ty = py + 14 * k - 7 * bc + 7, quiet = i > 0 || k > 0;
        this.after(D + k * G, () => this.fly(id, item, startX, y0, px, ty, rp, F, quiet, m));
      }
    }
    if (one) {
      // a made shot's one ball: through them all to the end of its range, or to the first it strikes
      const sx = x0 + dir * 50, t = ONE_BALL.get(id) === 'pierce' ? null : targets[0], ex = t ? t.px : x0 + dir * (Number(ld?.range) || 400), ey = t ? t.py : y0;
      this.after(D, () => this.fly(id, made?.throws ? a.projectile || 0 : 0, sx, y0, ex, ey, rp, Math.trunc(Math.hypot(ex - sx, ey - y0) * 1.5)));
      return { targets };
    }
    if (far && targets.length) {
      const sx = x0 + dir * (id === 11101004 ? 70 : id === 15111007 ? 150 : 50);
      const ex = rp.facingRight ? Math.max(...targets.map((t) => t.mob.x)) : Math.min(...targets.map((t) => t.mob.x));
      if ((ex - sx) * dir > 0) this.after(D, () => this.fly(id, 0, sx, y0, ex, y0, rp, Math.trunc(Math.abs(ex - sx) * (combo ? 1 : 1.5))));
    }
    if (!mobs.length && !SHOTLESS.has(id)) {
      const wt = Math.floor((rp.look?.weaponId?.() || 0) / 10000), R = wt === 145 || wt === 146 ? 300 : 200;
      const sx = x0 + dir * (id === 15111007 ? 150 : 50), ex = x0 + dir * (R - (rp.partner ? 30 : 0));
      const item = itemOk && !NO_AMMO.has(id) && id !== 13111006 ? a.projectile || 0 : 0, ms = Math.trunc(Math.abs(ex - sx) * (combo ? 1 : 1.5));
      for (let k = 0; k < n; k++) this.after(D + k * G, () => this.fly(id, item, sx, y0, ex, y0 + 8 * k - 4 * bc + 4, rp, ms, k > 0));
    }
    return { targets };
  }
  /** BasicEff art (Assaulter's effect) once on `ent`, moving with them, turned as `flip` says when it starts. */
  async playBasicEffOn(name, ent, flip) {
    const node = name.split('/').reduce((n, k) => n?.[k], this.basicEff ??= await this.assets.json('Effect/BasicEff.img'));
    if (!node) return;
    const anim = new Anim(node, false);
    await this.assets.preload(anim.frames);
    this.fx.push({ anim, follow: ent, flip0: !!flip });
  }
  /**
   * Magic Armor's and Iron Body's cast (the Blaze Wizard's and the Dawn Warrior's too), as the client draws it - no art of
   * its own: the character as they look the moment it's cast, kept as one picture that moves with them (turned the way
   * they faced), shown 400ms while it fades from 212 to 0 and grows from its size to three times it about their feet.
   * (The client gives the growth as -100 to -300; what the sign changes isn't in its code - the size is read as 100%
   * to 300%, the way Mystic Door's art grows from 100 to 300.)
   */
  lookFlash(ent) {
    const local = ent === this.player, look = local ? this.look : ent.look;
    if (!look || ent.morphView?.node()) return;
    const parts = look.compose(ent.action, ent.frame, ent.expr), mirror = drawnRight(ent), t0 = performance.now();
    this.fx.push({
      anim: { update() {}, done: false, node: null }, keep: () => performance.now() - t0 < 400,
      paint: (ctx, cam) => {
        const k = Math.min(1, (performance.now() - t0) / 400), z = 1 + 2 * k;
        ctx.save();
        ctx.translate(snapPx(ent.x - cam.x), snapPx(ent.y - cam.y));
        ctx.scale(z, z);
        drawParts(ctx, this.assets, parts, 0, 0, mirror, (212 - 212 * k) / 255, false, null);
        ctx.restore();
      },
    });
  }
  async playTeleportEffect(x, y) {
    const node = (this.basicEff ??= await this.assets.json('Effect/BasicEff.img'))?.Teleport;
    if (!node) return;
    const anim = new Anim(node, false);
    await this.assets.preload(anim.frames);
    this.fx.push({ anim, x, y, flip: false });
  }
  /**
   * A shot's art, `leave` ms from now: its arrows (bulletCount of them, 14px apart up and down, Strafe's 60ms
   * apart...) to where it stops, and from when its first monster is struck, Arrow Rain's arrows falling over the
   * skill's box, Arrow Eruption's under each monster, Inferno's and Blizzard's over the blast.
   */
  shotFx(plan, ent, skillId, ld, ammoId, leave) {
    const art = plan.art ?? ammoId;   // (yours: a cash star or bullet when you have one; the USE item sets the gap)
    for (const [i, h] of (plan.orb || []).entries()) this.after(leave + h.at, () => this.fly(skillId, art, h.sx, h.sy, h.tx, h.ty, ent, h.dur, i > 0));
    if (plan.arrows) {
      const one = ONE_BALL.has(skillId), n = one ? 1 : Math.max(1, ld?.bulletCount || 1), gap = arrowGap(skillId, ammoId), dir = ent.facingRight ? 1 : -1;
      // every arrow takes the same time, 1.5ms a px of the way to where the first strikes
      const ms = Math.trunc(Math.hypot(plan.ex - plan.sx, plan.ey - plan.sy) * 1.5);
      // Shadow Partner's follow on, from 30px behind, carrying on the 14px steps
      for (let i = 0; i < (plan.partner && !one ? n * 2 : n); i++) {
        const sx = plan.sx - (i >= n ? dir * 30 : 0);
        this.after(leave + i * gap, () => this.fly(skillId, art, sx, plan.sy, plan.ex, plan.ey + 7 - 7 * n + 14 * i, ent, ms));
      }
    }
    const first = plan.targets[0];
    if (!first) return;
    const at = leave + first.delay;
    if (skillId === 3111004 || skillId === 13111000) {
      const b = this.skillBox(ent, skillId, plan.lv);
      if (b) this.playSpecial(skillId, { ...b, top: b.top - 250, bottom: b.bottom - 250 }, at, ent.facingRight);
    } else if (skillId === 3211004) {
      for (const t of plan.targets) {
        const h = t.mob.hitBox(), w = h.right - h.left, grow = w < 150 ? (150 - w) / 2 : 0;
        this.playSpecial(skillId, { left: h.left - grow, right: h.right + grow, top: h.bottom - 10, bottom: h.bottom }, at, ent.facingRight);
      }
    } else if ((skillId === 3111003 || skillId === 3211003) && plan.blast) {
      if (skillId === 3111003) this.skills?.ensure(skillId).then((n) => this.scatterTiles(n, plan.blast, at));
      this.playSpecial(skillId, { ...plan.blast, top: plan.blast.top - 50, bottom: plan.blast.bottom - 170 }, at, ent.facingRight);
    }
  }
  /**
   * One arrow (the skill's ball, else Soul Arrow's while it is on, else the ammo's bullet) from (sx, sy) to (tx, ty),
   * at 1.5ms a pixel unless `ms` says how long; `quiet`: no sound as it leaves.
   */
  async fly(skillId, ammoId, sx, sy, tx, ty, ent, ms = flightMs(tx - sx), quiet = false, mob = null) {
    const node = await this.shotArt(skillId, ammoId, ent), low = await this.ballBullet(skillId, ammoId, ent);
    const anim = node ? new Anim(node, true) : null, under = low ? new Anim(low, true) : null;
    if (anim) await this.assets.preload(anim.frames);
    if (under) await this.assets.preload(under.frames);
    if (!quiet) this.shotSound(ent, skillId, ammoId, sx, sy);
    this.shots.push({ anim, under, sx, sy, tx, ty, t: 0, dur: ms / 1000, flip: tx > sx, turn: true, spin: Number(node?.rotatePeriod) || 0,
      ...(mob ? { mob, mdx: tx - mob.x, mdy: ty - mob.y } : {}) });
  }
  /**
   * The star, bullet or arrow a made attack or spell uses up, seen flying from `ent` to the first monster it strikes (or
   * 300px ahead) so as to get there `at` ms from now; `n` of them, one after another.
   */
  async throwItem(ent, itemId, mob, at, n = 1) {
    const art = this.bulletNode(itemId), dir = ent.facingRight ? 1 : -1, spot = () => {
      const h = mob && typeof mob.hitBox === 'function' ? mob.hitBox() : null, sx = Math.round(ent.x) + dir * 20, sy = Math.round(ent.y) - 28;
      return { sx, sy, tx: h ? (h.left + h.right) / 2 : sx + dir * 300, ty: h ? Math.max(h.top, Math.min(h.bottom, sy)) : sy };
    };
    const s0 = spot(), ms = Math.max(60, Math.hypot(s0.tx - s0.sx, s0.ty - s0.sy) * 1.5);
    for (let i = 0; i < n; i++) {
      this.after(Math.max(0, at - ms) + i * 60, async () => {
        const node = await art; if (!node) return;
        const anim = new Anim(node, true); await this.assets.preload(anim.frames);
        const s = spot(); this.shots.push({ anim, ...s, t: 0, dur: ms / 1000, flip: s.tx > s.sx, turn: true, spin: Number(node.rotatePeriod) || 0 });
      });
    }
  }
  /**
   * A level's own ball, when its level has one (Three Snails' shell for its level, Shadow Meso's coins growing every 10
   * levels): yours at your level, another's at the level their attack said.
   */
  levelBall(skillId, ent) {
    const b = skillId ? this.skills?.levelData(skillId, ent === this.player ? undefined : ent?.skillLevel || undefined)?.ball : null;
    return b && typeof b === 'object' ? b : null;
  }
  /** An item's flying art: a throwing star's, arrow's or bullet's `bullet`, a cash one's (5021xxx...) from Item/Cash. */
  async bulletNode(itemId) {
    if (!itemId) return null;
    const img = await this.assets.json(`Item/${Math.floor(itemId / 1000000) === 5 ? 'Cash' : 'Consume'}/${pad(Math.floor(itemId / 10000), 4)}.img`);
    return Game.fxNode(img?.[pad(itemId, 8)]?.bullet);
  }
  /**
   * The ammunition's bullet that flies under a skill's own ball (Arrow Blow, Strafe, Avenger, Double Shot...): with
   * an item, not under Soul Arrow (yours), not for the shots that use no ammunition (yours) nor those whose ball flies
   * alone.
   */
  async ballBullet(skillId, itemId, ent) {
    if (!skillId || !itemId || BALL_ALONE.has(skillId)) return null;
    if (ent === this.player && (NO_AMMO.has(skillId) || this.buffs.some((b) => SOUL_ARROWS.includes(b.source) && b.until > Date.now()))) return null;
    const sn = await this.skills?.ensure(skillId);
    if (!sn || !Game.fxNode(this.levelBall(skillId, ent) || sn.ball)) return null;
    return this.bulletNode(itemId);
  }
  async shotArt(skillId, ammoId, ent) {
    const sn = skillId ? await this.skills?.ensure(skillId) : null;
    let node = sn ? Game.fxNode(this.levelBall(skillId, ent) || sn.ball) : null;
    // with Soul Arrow on, a skill without a ball (or none) flies the Hunter's Soul Arrow ball, a Cygnus the Wind
    // Archer's, whichever Soul Arrow it is
    const soulOn = ent === this.player ? this.buffs.some((b) => SOUL_ARROWS.includes(b.source) && b.until > Date.now()) : !!ent?.soulArrow;
    const soul = soulOn ? (Math.floor(((ent === this.player ? this.stats?.job : ent?.job) || 0) / 1000) === 1 ? 13101003 : 3101004) : 0;
    if (!node && soul && !sn?.own?.uses) node = Game.fxNode((await this.skills?.ensure(soul))?.ball);
    if (!node && ammoId) node = await this.bulletNode(ammoId);
    return node;
  }
  /**
   * A skill's `special` art over a box, from `at` ms on: every `interval` ms from `start` until `duration`, `count`
   * pieces at once (a random one of its kinds each), each from a random point in the box. A piece travels (x, y),
   * its slant a little off at random, over `fall` ms give or take 150, then is gone; x points the way the shooter
   * faces. Pieces are drawn at alpha `a`, else 128-191.
   */
  async playSpecial(skillId, box, at, facingRight) {
    const sp = (await this.skills?.ensure(skillId))?.special;
    if (!sp) return;
    const kinds = frames(sp).some((f) => f?._canvas) ? [sp] : frames(sp).filter(Boolean);
    if (!kinds.length) return;
    await this.assets.preload(kinds.flatMap((k) => new Anim(k, true).frames));
    const rand = (n) => (n > 0 ? Math.floor(Math.random() * n) : 0);
    const x = sp.x || 0, y = sp.y || 0, interval = sp.interval || 0, end = sp.duration || 0;
    const wave = () => {
      for (let i = 0; i < (sp.count || 0); i++) {
        const px = box.left + rand(box.right - box.left), py = box.top + rand(box.bottom - box.top);
        const dy = x && y ? Math.trunc(((20 - rand(41)) * x) / y) + y : y, dur = Math.max(0, (sp.fall || 0) + rand(300) - 150);
        const anim = new Anim(kinds[rand(kinds.length)], true);
        this.shots.push({ anim, sx: px, sy: py, tx: px + (facingRight ? x : -x), ty: py + dy, t: 0, dur: dur / 1000, flip: facingRight,
          alpha: (sp.a || 128 + rand(64)) / 255 });
      }
    };
    for (let t = sp.start || 0; t <= end; t += interval) { this.after(at + t, wave); if (!interval) break; }
  }
  /** How far ahead of a blow its hit art starts (ms): the art's hitAfter (hit/<n>/hitAfter), 0 without one. */
  hitLead(skillId, variant = null, by = this.player, lv = null) {
    const hit = skillId ? this.hitBase(skillId, by, lv) : null;
    if (!hit) return 0;
    const art = variant !== null && hit[variant] ? hit[variant] : hit[0] ?? hit;
    return Math.max(0, Number(art?.hitAfter) || 0);
  }
  /**
   * A spell's art over its area, as the client lays it:
   * - Meteor Shower, Blizzard, Genesis and the Blaze Wizard's Meteor: 180ms after the cast, a column every tile/
   *   effectDistance px across the skill's box (turned the way you face); on each floor the column crosses within the
   *   box's height, one of the tile animations (picked at random) at that floor, 2px up or down at random;
   * - Explosion (its box 40px up) and Big Bang (its charged box, 40px up): from special/start to special/duration
   *   after the cast, special/count of its pieces every special/interval ms, at random within the middle 5/6 of the box
   *   (how the client spreads them isn't known).
   */
  async spellArt(id, lv, p, charge = 0) {
    const ultimate = ULTIMATE_SPELLS.has(id), explosion = id === EXPLOSION, bang = BIG_BANGS.has(id);
    if (!ultimate && !explosion && !bang) return;
    const node = await this.skills?.ensure(id), ld = this.skills.levelData(id, lv) || {};
    const x = Math.round(p.x), y = Math.round(p.y), right = p.facingRight;
    const kids = (n) => Object.keys(n || {}).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b).map((k) => n[k]).filter((a) => a && typeof a === 'object');
    const spot = (anim, ax, ay) => this.assets.preload(anim.frames).then(() => this.fx.push({ anim, x: ax, y: ay, flip: false }));
    if (ultimate) {
      if (!ld.lt || !ld.rb) return;
      let l = Number(ld.lt[0] ?? ld.lt.x), r = Number(ld.rb[0] ?? ld.rb.x);
      if (right) [l, r] = [-r, -l];
      this.scatterTiles(node, { left: x + l, right: x + r, top: y + Number(ld.lt[1] ?? ld.lt.y), bottom: y + Number(ld.rb[1] ?? ld.rb.y) }, 180);
      return;
    }
    const sp = node?.special, pieces = kids(sp);
    if (!pieces.length) return;
    let box;
    if (explosion) box = { left: x + Number(ld.lt?.[0] ?? -110), top: y - 40 + Number(ld.lt?.[1] ?? -82), right: x + Number(ld.rb?.[0] ?? 110), bottom: y - 40 + Number(ld.rb?.[1] ?? 83) };
    else {
      const hw = 100 + Math.trunc(charge / 50), hh = 75 + Math.trunc((charge * 3) / 200);
      box = { left: x - hw, top: y - hh - 40, right: x + hw, bottom: y + hh - 40 };
    }
    const cx = Math.trunc((box.left + box.right) / 2), cy = Math.trunc((box.top + box.bottom) / 2);
    const w = Math.trunc(((box.right - box.left) * 5) / 6), h = Math.trunc(((box.bottom - box.top) * 5) / 6);
    const start = Number(sp.start) || 0, every = Math.max(1, Number(sp.interval) || 60), count = Number(sp.count) || 1, end = Number(sp.duration) || start;
    for (let at = start; at <= end; at += every) {
      this.after(at, () => {
        for (let k = 0; k < count; k++) spot(new Anim(pieces[Math.floor(Math.random() * pieces.length)], false), cx - w / 2 + Math.random() * w, cy - h / 2 + Math.random() * h);
      });
    }
  }
  /**
   * A skill's `tile` laid over a box after `delay` ms, as the client lays it (the ultimates' rain, Inferno's burning
   * ground): one every effectDistance px across, on each floor within the box's height, a random one of its tiles, a
   * pixel or two up or down.
   */
  scatterTiles(node, box, delay) {
    const tiles = Object.keys(node?.tile || {}).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b).map((k) => node.tile[k]).filter((a) => a && typeof a === 'object');
    const step = Number(node?.tile?.effectDistance) || 0;
    if (!tiles.length || step <= 0 || !box) return;
    this.after(delay, () => {
      for (let cx = box.left; cx < box.right; cx += step) {
        for (const f of this.map.fh.floors) {
          if (cx < f.x1 || cx >= f.x2) continue;
          const fy = Footholds.yAt(f, cx);
          if (fy < box.top || fy > box.bottom) continue;
          const anim = new Anim(tiles[Math.floor(Math.random() * tiles.length)], false), ay = Math.round(fy) + Math.floor(Math.random() * 5) - 2;
          this.assets.preload(anim.frames).then(() => this.fx.push({ anim, x: cx, y: ay, flip: false }));
        }
      }
    });
  }
  /** A spell ball's flight, as the client flies it: from 50px in front of you, 28px up, to `to`, 1.5ms a px. */
  spellFlight(p, to) {
    const sx = Math.round(p.x) + (p.facingRight ? 50 : -50), sy = Math.round(p.y) - 28;
    return { sx, sy, tx: to.x, ty: to.y, ms: Math.trunc(Math.hypot(to.x - sx, to.y - sy) * 1.5) };
  }

  // ------------------------------------------------------------------ skill effects
  /** First playable frame list under a node: either numbered canvases or numbered groups of canvases. */
  /**
   * A held skill's art and the layers numbered after it (keydown, keydown0, keydown1... up to the first missing), as
   * the client plays them together: [{ fx, under }], `under` for a layer whose z is below 0 (behind the character).
   */
  static fxLayers(node, branch) {
    const out = [];
    for (let i = -1; ; i++) {
      const n = node?.[i < 0 ? branch : `${branch}${i}`], fx = Game.fxNode(n);
      if (!fx) break;
      out.push({ fx, under: Number(n.z) < 0 });
    }
    return out;
  }
  static fxNode(node) {
    if (!node) return null;
    if (frames(node).some((f) => f?._canvas)) return node;
    return frames(node)[0] || null;
  }

  /** Weapon swing: each weapon names its sound in info/sfx (swordL, bow, tGlove, gun...). */
  playWeaponSound(ent, sound = 'Attack', x = ent?.x, y = ent?.y) {
    const look = ent === this.player ? this.look : ent?.look;
    if (!look) return;
    sfx.play(`Weapon/${look.weapon?.info?.sfx || 'barehands'}/${sound}`, { volume: ent === this.player ? 1 : this.volumeAt(x, y) });
  }
  /**
   * An arrow, star or bullet leaving: the weapon's Attack2, from where it starts. Not without ammo (Soul Arrow, Shadow
   * Claw), nor for the skills that send their own shot (Hurricane, the Battleship's guns, homing shots...).
   */
  shotSound(ent, skillId, ammoId, x, y) {
    if (!ammoId || SILENT_SHOTS.has(skillId)) return;
    if (ent === this.player && this.buffs.some((b) => [...SOUL_ARROWS, 4121006].includes(b.source))) return;
    this.playWeaponSound(ent, 'Attack2', x, y);
  }
  /** A sound made at x, y: full within 250px of you, fading to 40% at 1000px. */
  volumeAt(x, y) {
    const d = Math.hypot(x - this.player.x, y - this.player.y);
    return (d < 250 ? 100 : d <= 1000 ? 120 - 0.08 * d : 40) / 100;
  }

  /**
   * Has the pictures and sounds of the skills on your keys fetched ahead, behind everything else that loads: the first
   * time one was used, its hit would show and sound after the damage.
   */
  async warmKeys() {
    const done = (this.warmed ??= new Set());
    for (const { type, action: id } of Object.values(this.keymap)) {
      if (type !== 1 || done.has(id) || !this.skills?.usable(id)) continue;
      done.add(id);
      const node = this.byCharLevel(await this.skills.ensure(id), this.player);
      if (!node) continue;
      this.assets.preload([node.effect, this.hitBase(id), node.ball].flatMap((n) => (n ? allCanvases(n) : [])), null, 2);
      for (const name of ['Use', 'Hit']) sfx.has(`Skill/${pad(id, 7)}/${name}`);
    }
  }

  /**
   * The third argument is unused (the weapon's swing plays with the attack's trail).
   * branch: 'effect' when cast, 'affected' on whoever a party buff reached (no sound: the caster's played).
   */
  /** Recoil Shot: a copy of its effect left where it was fired (the one that follows plays as its cast art). */
  async leaveCopy(id, ent) {
    const fx = Game.fxNode(this.byCharLevel(await this.skills?.ensure(id), ent)?.effect);
    if (fx) this.pushEffect(fx, ent, 1, true);
  }
  /**
   * Getting on or off a ride (yours or another's): the riding skill for that mount plays its art once on the rider,
   * as the client maps it - a tamed monster (190xxxx) the job group's Monster Rider, the Battleship (1932000) Battleship
   * with its Use, the Spaceship, Yeti, Broomstick and other vehicles theirs by job group; any other, nothing.
   */
  async mountArt(ent, vehicle) {
    const job = (ent === this.player ? this.stats?.job : ent?.job) || 0;
    const group = beginnerOf(job);
    const cyg = Math.floor(job / 1000) === 1, aran = Math.floor(job / 100) === 21 || job === 2000;
    let id = 0;
    if (Math.floor(vehicle / 10000) === 190) id = group * 10000 + 1004;
    else if (vehicle === 1932000) id = BATTLESHIP;
    else {
      id = { 1932001: cyg ? 10001014 : 1013, 1932002: cyg ? 10001014 : 1013, 1932003: cyg ? 10001019 : aran ? 20001019 : 1017,
        1932004: cyg ? 10001022 : aran ? 20001022 : 1018, 1932005: cyg ? 10001023 : aran ? 20001023 : 1019,
        1932007: group * 10000 + 1027, 1932008: group * 10000 + 1028, 1932009: group * 10000 + 1029,
        1932010: group * 10000 + 1031, 1932011: group * 10000 + 1030 }[vehicle] || 0;
    }
    if (!id) return;
    const node = this.byCharLevel(await this.skills?.ensure(id), ent);
    // effect, effect0, effect1... together, up to the first missing
    for (let i = -1; node?.effect; i++) { const n = i < 0 ? node.effect : node[`effect${i}`]; if (!n) break; const fx = Game.fxNode(n); if (fx) this.pushEffect(fx, ent); }
    if (id === BATTLESHIP) sfx.play(`Skill/${pad(id, 7)}/Use`);
  }
  /** `silent`: without the cast's sound (the art the server reports for you, MP Eater's: the client's cast art makes none). */
  async playSkillEffect(id, ent, silent = false, branch = 'effect', rate = 1) {
    if (branch === 'effect' && RIDE_SKILLS.has(id)) return;   // (see mountArt)
    // others' casts are silent, apart from boarding the Battleship
    if (!silent && branch === 'effect' && (ent === this.player || id === BATTLESHIP) && !MONSTER_MAGNETS.has(id)) {
      const use = id === GRENADE ? 'Use2' : id === BLAST ? BLAST_USE[this.activeCharge()?.id] || 'Use' : 'Use';
      sfx.play(`Skill/${pad(id, 7)}/${use}`);
    }
    if (branch === 'effect' && DOJO_BURSTS.has(id)) this.darken(300, 800, 1000, 255, ent);
    // Combo Tempest: its `special` falls over its level's box (mirrored when facing right) at the caster, moved 100px to
    // the right and 250px up, whichever way they face
    if (branch === 'effect' && id === 21120006) {
      const ld = this.skills?.levelData(id, ent === this.player ? undefined : ent?.skillLevel || undefined);
      if (ld?.lt && ld?.rb) {
        let l = Number(ld.lt[0]), r = Number(ld.rb[0]);
        if (ent.facingRight) [l, r] = [-r, -l];
        const x = Math.round(ent.x), y = Math.round(ent.y);
        this.playSpecial(id, { left: x + l + 100, right: x + r + 100, top: y + Number(ld.lt[1]) - 250, bottom: y + Number(ld.rb[1]) - 250 }, 0, !!ent.facingRight);
      }
    }
    if (branch === 'effect' && LOOK_FLASH.has(id)) { this.lookFlash(ent); return; }
    const charged = branch === 'effect' ? this.chargeLook(id, ent) : null;   // (the charge as it is used)
    const node = this.byCharLevel(await this.skills?.ensure(id), ent);
    // a skill with screen art (Bamboo Rain, Rage of Pharaoh...) plays it once over the whole view as its effect shows
    if (branch === 'effect' && node?.screen) this.vfx?.screen('', Game.fxNode(node.screen), true);
    // a held skill's art plays with its numbered layers (keydownend, keydownend0...), behind the character when z < 0
    if (HOLD_ART.has(branch)) {
      for (const { fx, under } of Game.fxLayers(node, branch)) {
        const anim = new Anim(fx, false);
        this.assets.preload(anim.frames).then(() => this.fx.push({ anim, follow: ent, rate, under }));
      }
      return;
    }
    if (branch !== 'effect') { const fx = Game.fxNode(node?.[branch]); if (fx) this.pushEffect(fx, ent, rate); return; }
    // Panic and Coma (the Crusader's and the Dawn Warrior's) have no `effect`: theirs is finish/<orbs>, for the orbs
    // held as they're used (1 to 10), at the attack's speed, never mirrored whichever way you face; nothing without one
    if (FINISHERS.has(id)) {
      const orbs = (ent === this.player ? this.comboValue() : ent?.combo || 0) - 1;
      const fx = orbs > 0 && orbs < 11 ? Game.fxNode(node?.finish?.[orbs]) : null;
      if (fx) this.pushEffect(fx, ent, rate, false, null, true);
      return;
    }
    // Charged Blow and Blast: effect/<n> for the charge on
    if (charged !== null) { const fx = Game.fxNode(node?.effect?.[charged]); if (fx) this.pushEffect(fx, ent, rate); return; }
    // Brandish: effect/0 with a one-handed sword or axe, effect/1 with a two-handed one, by the weapon held (yours, or
    // the one the other player is seen holding); with any other weapon its plain `effect`, which has no frames: nothing
    if (BRANDISHES.has(id)) {
      const wt = Math.floor((ent === this.player ? this.weaponId() : ent?.look?.weaponId?.() || 0) / 10000) % 100;
      const side = wt === 30 || wt === 31 ? 0 : wt === 40 || wt === 41 ? 1 : -1;
      const fx = side >= 0 ? Game.fxNode(node?.effect?.[side]) : null;
      if (fx) this.pushEffect(fx, ent, rate);
      return;
    }
    // otherwise effect, then effect0, effect1... all start together (their blank first frames hold the later ones
    // back), up to the first missing one; Crusher's go up to effect<attackCount>. None without an `effect`.
    if (!node?.effect) return;
    // Flamethrower and Ice Splitter fired from the Battleship use its own art
    const ride = ent === this.player ? this.riding?.item : ent?.mount;
    // (on any 193xxxx vehicle; left where it was fired, as the plain one is)
    if (SHIP_FX.has(id) && node.effect_ship && Math.floor((ride || 0) / 10000) === 193) {
      const fx = Game.fxNode(node.effect_ship);
      if (fx) this.pushEffect(fx, ent, rate, true);
      return;
    }
    // your Shockwave runs as far as the floor ahead does, 55px a segment (1 to 5): effect, effect0... up to that
    let last = CRUSHERS.has(id) ? (this.skills.levelData(id)?.attackCount ?? 0) : Infinity;
    if ((id === 5111006 || id === 15111003) && ent === this.player) {
      const dir = ent.facingRight ? 1 : -1, x0 = Math.round(ent.x), y0 = Math.round(ent.y);
      let n = 0;
      while (n < 5 && this.floorNear(x0 + dir * 55 * (n + 1), y0, 30)) n++;
      last = Math.max(1, n) - 2;
    }
    const layers = [node.effect];
    for (let i = 0; i <= last && node[`effect${i}`]; i++) layers.push(node[`effect${i}`]);
    // Double Shot, Blank Shot, Burst Fire and Hypnotize hang on the gun's barrel end; Flamethrower and Ice Splitter
    // stay where it was when they were fired
    const muzzle = MUZZLE_FX.has(id) ? 'follow' : SHIP_FX.has(id) ? 'stay' : null;
    for (const n of layers) { const fx = Game.fxNode(n); if (fx) this.pushEffect(fx, ent, rate, FIXED_FX.has(id) || muzzle === 'stay', muzzle); }
  }
  /**
   * The first-job attacks' effect and hit art changes with the caster's level: CharLevel/10, 15, 20 and 25 each
   * take over from that level up.
   */
  byCharLevel(node, ent) {
    const tiers = node?.CharLevel, level = ent === this.player ? this.stats?.level : ent?.level;
    if (!tiers || !level) return node;
    const n = Math.max(0, ...Object.keys(tiers).map(Number).filter((k) => k <= level));
    return n ? { ...node, ...tiers[n] } : node;
  }
  /**
   * One effect layer on `ent`, following it (or, `stay`, left where it was when cast), at `rate` (an attack's speed
   * scale); a `fixed` one never flips, nor does one played `noFlip`. `muzzle`: placed on the gun's barrel end
   * ('follow' keeps it there). It plays once, facing the way `ent` faced as it began, even if `ent` turns while it
   * plays; only `turnWith` art turns with it. (A held skill's art and the looping auras turn with the character: they
   * are pushed elsewhere.)
   */
  async pushEffect(node, ent, rate = 1, stay = false, muzzle = null, noFlip = false, turnWith = false) {
    const from = (muzzle && this.muzzlePoint(ent)) || ent;
    const anim = new Anim(node, false), at = stay ? { x: from.x, y: from.y, flip: !node.fixed && !noFlip && !!ent.facingRight } : null;
    await this.assets.preload(anim.frames);
    // art with z below 0 goes behind the character it plays on
    const under = Number(node.z ?? frames(node)[0]?.z ?? 0) < 0;
    const flip0 = turnWith ? undefined : !!(ent.facesRight ?? ent.facingRight);
    this.fx.push(at ? { anim, ...at, rate } : { anim, follow: ent, rate, fixed: !!node.fixed || noFlip, flip0, muzzle: muzzle === 'follow', under });
  }

  /**
   * A skill's hit effect on what it struck, as the client does it (HeavenClient Mob::show_effect): on the
   * monster's head point (its frame's head vector, mirrored with the monster) and facing the way the attacker
   * faces. Without a head point, the middle of its body.
   */
  /**
   * One damage line's sound, a miss's too: the skill's Hit, or the monster's Damage when there is none. A cash star
   * or bullet (cash) has its own Hit instead, on the first line that hurt; Avenger keeps the skill's.
   */
  hitSound(id, mob, d, line, cash = 0) {
    const volume = mob ? this.volumeAt(mob.x, mob.y) : 1;
    const damage = () => { if (mob?.kind === 'Mob') sfx.play(`Mob/${pad(Number(mob.spawn.id), 7)}/Damage`, { volume }); };
    const hitOr = (path) => sfx.has(path).then((found) => (found ? sfx.play(path, { volume }) : damage()));
    if (cash && !AVENGERS.has(id)) {
      if (line > 0 || !(d > 0)) damage(); else hitOr(`CashEffect/${pad(cash, 8)}/Hit`);
      return;
    }
    const hit = id && !(FIRST_HIT_ONLY.has(id) && (line > 0 || (id === 3101005 && !(d > 0))));
    if (hit) hitOr(`Skill/${pad(id, 7)}/Hit`); // 7-digit keys (0001000); Cygnus/Aran ids are 8
    else damage();
  }
  /**
   * A blow's hit art and sound, each line on its number's beat. `part`: 'sound' or 'art' alone (an art with a
   * hitAfter is started that much ahead of the blow, see hitLead), else both.
   */
  /**
   * The hit art a skill's blows pick from, as the client takes it: the level's own (Three Snails' shell for its level),
   * else the caster's CharLevel tier's, else the skill's. `lv`: the skill's level for another's attack (yours by default).
   */
  hitBase(id, by = this.player, lv = null) {
    const own = this.skills?.levelData(id, lv ?? undefined)?.hit;
    return own && typeof own === 'object' ? own : this.byCharLevel(this.skills?.node(id), by)?.hit || null;
  }
  /** Which of a skill's hit art one monster gets: one of hit/0, hit/1... at random (kept for all its lines); null for one piece. */
  hitIndex(id, by = this.player, lv = null) {
    if (!id || CHARGE_LOOKS.has(id)) return null;
    const k = hitKids(this.hitBase(id, by, lv));
    return k.length ? Number(k[Math.floor(Math.random() * k.length)]) : null;
  }
  async playHitEffect(id, mob, by = this.player, dmgs = [1], variant = null, cash = 0, at = null, part = 'both', flip = null, lv = null, pose = null) {
    const node = id ? this.byCharLevel(await this.skills?.ensure(id), by) : null;
    // (`variant`: Band of Thieves' look, hit/<n>; Charged Blow's and Blast's charge, hit/0/<n>; otherwise which of the
    // skill's hit art this monster got, picked at random when not given)
    // (Meso Explosion's blows carry no art at all: its coins' blasts are its look)
    const artless = id === 4211006;
    // a cash star or bullet that suits the weapon brings its own hit art in place of the skill's or the weapon's (not
    // for the skills whose hit art is their own doing: Arrow Bomb, Phoenix, Frostprey, Gaviota, Corkscrew Blow (both),
    // Double Uppercut, Band of Thieves, Barrage (both))
    const weapon = by === this.player ? this.weaponId() : by?.look?.weaponId?.() || 0;
    const cashHit = cash && !CASH_HIT_OWN.has(id) && CASH_FITS[Math.floor(cash / 1000)]?.includes(Math.floor(weapon / 10000) % 1000)
      ? Game.fxNode((await this.assets.json(`Item/Cash/${pad(Math.floor(cash / 10000), 4)}.img`))?.[pad(cash, 8)]?.hit) : null;
    const base = id && !artless && !cashHit ? this.hitBase(id, by, lv) : null;
    let fx = cashHit;
    if (cashHit) { /* (its art, as it is) */ } else if (CHARGE_LOOKS.has(id)) fx = Game.fxNode(node?.hit?.[0]?.[variant ?? 0]);
    else if (base) fx = Game.fxNode(variant !== null && base[variant] ? base[variant] : base[this.hitIndex(id, by, lv) ?? -1] || base);
    // none of its own: the weapon's (see WEAPON_HIT_SWORD), for a character's blow
    if (!fx && !artless && (by === this.player || typeof by?.look?.weaponId === 'function')) {
      const wt = Math.floor((by === this.player ? this.weaponId() : by?.look?.weaponId?.() || 0) / 10000) % 100;
      const kind = WEAPON_HIT_SWORD.has(wt) ? 'sword' : WEAPON_HIT_MACE.has(wt) ? 'mace' : null;
      if (kind) {
        const set = (this.weaponHitArt ??= await this.assets.json('Character/Afterimage/hit.img'));
        const act = pose ?? by?.attack ?? by?.action;
        fx = Game.fxNode(set?.[kind + (FINISH_POSES.has(act) ? 'F' : Math.random() < 0.5 ? '1' : '2')]);
      }
    }
    // Corkscrew Blow and Double Uppercut: hit/0 on the first line, hit/1 on the rest; Barrage, Demolition and a few
    // others: one for the whole attack
    const later = !cashHit && HIT_SPLIT.has(id) && node?.hit?.[1] ? Game.fxNode(node.hit[1]) : fx;
    if (fx) await this.assets.preload(new Anim(fx, false).frames);
    if (later && later !== fx) await this.assets.preload(new Anim(later, false).frames);
    // Barrage: its one hit art is three layers together, hit/0, hit0/0 and hit1/0
    const layered = (id === 5121007 || id === 15111004) ? [node?.hit0, node?.hit1].map((n) => Game.fxNode(n)).filter(Boolean) : [];
    if (layered.length) await this.assets.preload(layered.flatMap((n) => new Anim(n, false).frames));
    // every damage line is its own blow, on the same beat as its number: Magic Claw's two lines sound twice, Lucky
    // Seven's two stars twice... (a miss sounds too, but shows no hit art)
    dmgs.forEach((d, line) => this.after(lineDelay(id, line, ...this.lineTiming(by)), () => {
      if (part !== 'art') this.hitSound(id, mob, d, line, cash);
      if (part === 'sound') return;
      const art = line ? later : fx;
      if (!art || !(d > 0) || (line && HIT_ART_ONCE.has(id))) return;
      // where it plays, as the client attaches it by the art's pos: 1 the monster's feet, 2 its head, 3 the middle of
      // its body, 4 where the blow struck it - each moving with it; none: where the blow struck (`at`, from the monster
      // as it stood when the attack went out) on the monster as it is now, kept within its body (joined with a frame
      // ago), and staying there. Without a struck point, its head.
      const pos = cashHit ? NaN : Number(art.pos ?? node?.hit?.pos), body = typeof mob.hitBox === 'function';
      const head = () => {
        const h = mob.node?.head;
        return h ? { x: mob.x + ((mob.facesRight ?? mob.facingRight) ? -h[0] : h[0]), y: mob.y + h[1] } : { x: mob.x, y: mob.y - (mob.node?._h || 40) / 2 };
      };
      let pin = null, spot = null;
      if (pos === 1) pin = () => ({ x: mob.x, y: mob.y });
      else if (pos === 2) pin = head;
      else if (pos === 3 && body) {
        const b = mob.hitBox(true), ox = Math.trunc((b.left + b.right) / 2) - Math.round(mob.x), oy = Math.trunc((b.top + b.bottom) / 2) - Math.round(mob.y);
        pin = () => ({ x: mob.x + ox, y: mob.y + oy });
      } else if (pos === 4 && at) pin = () => ({ x: mob.x + at.dx, y: mob.y + at.dy });
      else if (at && body) {
        const b = mob.hitBox(true);
        spot = { x: Math.min(Math.max(Math.round(mob.x) + at.dx, b.left), b.right), y: Math.min(Math.max(Math.round(mob.y) + at.dy, b.top), b.bottom) };
      } else spot = head();
      if (line === 0 && id === 3211003) sfx.play(`Skill/${pad(id, 7)}/DelayedHit`);
      const turned = flip ?? !!by?.facingRight;
      for (const a of [art, ...(line ? [] : layered)]) this.fx.push(pin ? { anim: new Anim(a, false), pin, flip: turned } : { anim: new Anim(a, false), x: spot.x, y: spot.y, flip: turned });
    }));
  }

  /**
   * Projectile from `from` to `to` (mob or null = fly forward): skill ball, else the ammo's bullet animation. `way`: a
   * flight worked out already ({sx, sy, tx, ty, ms}: a spell's, see spellFlight).
   */
  async shoot(skillId, from, to, ammoId, onHit, way = null) {
    const sn = skillId ? await this.skills?.ensure(skillId) : null;
    let node = sn ? Game.fxNode(this.levelBall(skillId, from) || sn.ball) : null;
    if (!node && ammoId) node = await this.bulletNode(ammoId);
    const anim = node ? new Anim(node, true) : null;
    if (anim) await this.assets.preload(anim.frames);
    if (way) {
      this.shotSound(from, skillId, ammoId, way.sx, way.sy);
      this.shots.push({ anim, sx: way.sx, sy: way.sy, tx: way.tx, ty: way.ty, t: 0, dur: way.ms / 1000, flip: way.tx > way.sx, onHit, turn: true, spin: Number(node?.rotatePeriod) || 0 });
      return;
    }
    const sx = from.x + (from.facingRight ? 20 : -20), sy = from.y - 30;
    // it flies to the middle of the target's body (a boss part's own, not the whole boss's)
    // (or to a point: where a wall stopped it)
    const body = to?.node?.lt && typeof to.hitBox === 'function' ? to.hitBox() : null;
    const tx = body ? (body.left + body.right) / 2 : to ? to.x : from.x + (from.facingRight ? 400 : -400);
    const ty = body ? (body.top + body.bottom) / 2 : to?.point ? to.y : to ? to.y - (to.node?._h || 40) / 2 : sy;
    const dur = Math.min(0.45, Math.max(0.12, Math.abs(tx - sx) / 1200));
    this.shotSound(from, skillId, ammoId, sx, sy);
    this.shots.push({ anim, sx, sy, tx, ty, t: 0, dur, flip: tx > sx, onHit, turn: true, spin: Number(node?.rotatePeriod) || 0 });
  }

  updateFx(dt) {
    for (const f of this.fx) f.anim.update(dt * 1000 / (f.rate || 1));   // rate: an attack's effect runs at its speed
    for (const [k, d] of this.doors || []) {
      d.anim?.update(dt * 1000);
      if (d.next && d.anim?.done) { d.anim = d.next; d.next = null; }
      if (d.fadeFrom && performance.now() - d.fadeFrom >= 1000) this.doors.delete(k);
    }
    for (const m of this.mists?.values() || []) for (const t of m.tiles) t.anim.update(dt * 1000);
    this.fx = this.fx.filter((f) => !f.anim.done && (!f.keep || f.keep()));
    for (const s of this.shots) {
      s.t += dt; s.anim?.update(dt * 1000); s.under?.update(dt * 1000);
      if (s.t >= s.dur && !s.hit) { s.hit = true; s.onHit?.(); }
    }
    for (const m of this.map.life) for (const l of m.lands || []) if (l.anim && l.age >= l.start) l.anim.update(dt * 1000);
    this.shots = this.shots.filter((s) => !s.hit);
    if (this.grenades.length) this.updateGrenades(dt);
  }

  drawFx(ctx, cam) {
    const draw = (node, x, y, flip, alpha = 1, zoom = 1) => this.drawFxNode(ctx, cam, node, x, y, flip, alpha, zoom);
    for (const f of this.fx) if (!(f.under && f.follow) && (!f.show || f.show())) this.drawFxEntry(ctx, cam, f);
    for (const s of this.shots) {
      if (!s.anim?.node) continue;
      if (s.mob) { s.tx = s.mob.x + s.mdx; s.ty = s.mob.y + s.mdy; }   // (one going with its monster)
      const k = s.dur ? Math.min(1, s.t / s.dur) : 1, x = s.sx + (s.tx - s.sx) * k, y = s.sy + (s.ty - s.sy) * k;
      // a ball with a rotatePeriod (Avenger's star) also spins, a whole turn in that many ms from when it leaves:
      // clockwise mirrored (flying right), the other way not
      const spun = (mirror) => (s.spin ? ((360 * s.t * 1000) / s.spin) * (mirror ? 1 : -1) : 0);
      if (s.angle !== undefined) { this.drawFxNode(ctx, cam, s.anim.node, x, y, false, s.fadeLast ? Math.max(0, Math.min(1, (s.dur - s.t) / s.fadeLast)) : 1, 1, s.angle); continue; }
      const both = (mirror, deg) => {
        if (s.under?.node) this.drawFxNode(ctx, cam, s.under.node, x, y, mirror, s.alpha ?? 1, 1, (deg * Math.PI) / 180);
        this.drawFxNode(ctx, cam, s.anim.node, x, y, mirror, s.alpha ?? 1, 1, (deg * Math.PI) / 180);
      };
      if (!s.turn || (s.tx === s.sx && s.ty === s.sy)) { both(s.flip, spun(s.flip)); continue; }
      // a thrown star, arrow, bullet or ball points along its flight, as the client turns it: by the angle of the way
      // back (its art faces left), mirrored with the rest taken off when that is between 90 and 270 degrees
      let a = (Math.atan2(-(s.ty - s.sy), -(s.tx - s.sx)) * 180) / Math.PI;
      if (a < 0) a += 360;
      const mirror = a > 90 && a < 270;
      both(mirror, (mirror ? a - 180 : a) + spun(mirror));
    }
    for (const g of this.grenades) if (g.anim?.node) draw(g.anim.node, g.x, g.y, g.flip);
    // monsters' balls in flight
    for (const m of this.map.life) {
      for (const l of m.lands || []) {
        if (!l.anim?.node || l.age < l.start || l.age >= l.end) continue;
        const k = (l.age - l.start) / Math.max(1, l.end - l.start), spun = l.spin ? (2 * Math.PI * (l.age - l.start)) / l.spin : 0;
        this.drawFxNode(ctx, cam, l.anim.node, l.sx + (l.ex - l.sx) * k, l.sy + (l.ey - l.sy) * k, l.flip, 1, 1, (l.angle || 0) + spun);
      }
    }
  }

  drawFxNode(ctx, cam, node, x, y, flip, alpha = 1, zoom = 1, angle = 0) {
    if (alpha <= 0 || !this.assets.ready(node)) return;
    const o = node.origin || [0, 0];
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(snapPx(x - cam.x), snapPx(y - cam.y));
    if (angle) ctx.rotate(angle);
    if (flip) ctx.scale(-1, 1);
    if (zoom !== 1) ctx.scale(zoom, zoom);
    this.assets.draw(ctx, node, -o[0], -o[1]);
    ctx.restore();
  }
  /** One effect: on whom it follows (or the end of their gun), else where it was left; each frame's own fade and zoom. */
  drawFxEntry(ctx, cam, f) {
    if (f.paint) { f.paint(ctx, cam); return; }   // one that draws itself (lookFlash)
    const node = f.anim.node;
    if (!node) return;
    if (f.pin) { const q = f.pin(); this.drawFxNode(ctx, cam, node, q.x, q.y, f.flip, (f.alpha ?? 1) * f.anim.alpha, f.anim.zoom, f.angle || 0); return; }
    const at = f.follow && f.muzzle ? this.muzzlePoint(f.follow) || f.follow : f.follow;
    if (at) this.drawFxNode(ctx, cam, node, at.x, at.y, f.fixed ? false : (f.flip0 ?? f.follow.facesRight ?? f.follow.facingRight), f.anim.alpha, f.anim.zoom);
    else this.drawFxNode(ctx, cam, node, f.x, f.y, f.flip, (f.alpha ?? 1) * f.anim.alpha, f.anim.zoom, f.angle || 0);
  }
  /** The effects on `ent` whose layer goes behind it (z below 0: Rapid Fire's wings), drawn before the character. */
  drawUnderFx(ctx, cam, ent) {
    for (const f of this.fx) if (f.under && f.follow === ent && (!f.show || f.show())) this.drawFxEntry(ctx, cam, f);
  }
}
