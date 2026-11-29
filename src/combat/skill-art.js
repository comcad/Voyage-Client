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
import { settings } from '../app/settings.js';
import { snapPx } from '../render/view.js';
import { MONSTER_MAGNETS, BIG_BANGS, EXPLOSION, ULTIMATE_SPELLS, SOUL_ARROWS, FINISHERS, DASH_TICK, SHOUT, GRENADE, BLAST, CHARGE_LOOKS, HOLD_ART, BATTLESHIP, isSkillVehicle, flightMs } from '../game/shared.js';
import { drawnRight, Game } from '../game/game.js';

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
// one hit art for the whole attack, on its first line
const HIT_ART_ONCE = new Set([5121004, 5121007, 15111004, 14101006, 11111006, 22171002]);
// effects left where they were cast: Aerial Strike, Shockwave, Corkscrew Blow, Demolition; on the Battleship
// Flamethrower and Ice Splitter use effect_ship
const FIXED_FX = new Set([5221003, 5111006, 15111003, 5101004, 15101003, 5121004]), SHIP_FX = new Set([5211004, 5211005]);
const MUZZLE_FX = new Set([5001003, 5201004, 5210000, 5221009]);
/** Spear / Pole Arm Crusher: their effect layers go up to effect<attackCount>. */
const CRUSHERS = new Set([1311001, 1311002]);
/** Iron Body (the Warrior's and the Dawn Warrior's) and Magic Armor (the Magician's and the Blaze Wizard's): their cast is the character (lookFlash). */
const LOOK_FLASH = new Set([1001003, 11001001, 2001003, 12001002]);
/** Time between one shot's arrows: Strafe 60ms, throwing stars 120ms, Double Shot (gun) and Burst Fire 240ms. */
function arrowGap(skillId, ammoId) {
  if (Math.floor(ammoId / 10000) === 207 || Math.floor(ammoId / 1000) === 5021 || skillId === 5221007) return 120;
  if ([3111006, 3211006, 13111001].includes(skillId)) return 60;
  return skillId === 5001003 || skillId === 5210000 ? 240 : 0;
}

export class GameSkillArt {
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
  afterimageLevel() {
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
  async playAfterimage(action, frame, skillId = 0, ent = this.player) {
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
    const last = Math.max(0, look.frameCount(action) - 1);
    const keys = Object.keys(set?.[lv]?.[action] || {}).filter((k) => /^\d+$/.test(k)).map(Number);
    const frame = kind === 'ranged' ? Math.min(1, last) : kind === 'magic' ? last : keys.length ? Math.min(...keys) : last;
    let t = 0; for (let i = 0; i < frame; i++) t += look.delay(action, i);
    this.after(t * (rp.attackScale || 1), () => {
      if (rp.attack !== action) return;
      this.playAfterimage(action, frame, skillId, rp);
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
    for (const [i, h] of (plan.orb || []).entries()) this.after(leave + h.at, () => this.fly(skillId, ammoId, h.sx, h.sy, h.tx, h.ty, ent, h.dur, i > 0));
    if (plan.arrows) {
      const n = Math.max(1, ld?.bulletCount || 1), gap = arrowGap(skillId, ammoId) || (plan.partner ? 120 : 0), dir = ent.facingRight ? 1 : -1;
      // Shadow Partner's follow on, from 30px behind, carrying on the 14px steps
      for (let i = 0; i < (plan.partner ? n * 2 : n); i++) {
        const sx = plan.sx - (i >= n ? dir * 30 : 0);
        this.after(leave + i * gap, () => this.fly(skillId, ammoId, sx, plan.sy, plan.ex, plan.ey + 7 - 7 * n + 14 * i, ent));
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
      this.playSpecial(skillId, { ...plan.blast, top: plan.blast.top - 50, bottom: plan.blast.bottom - 170 }, at, ent.facingRight);
    }
  }
  /**
   * One arrow (the skill's ball, else Soul Arrow's while it is on, else the ammo's bullet) from (sx, sy) to (tx, ty),
   * at 1.5ms a pixel unless `ms` says how long; `quiet`: no sound as it leaves.
   */
  async fly(skillId, ammoId, sx, sy, tx, ty, ent, ms = flightMs(tx - sx), quiet = false) {
    const node = await this.shotArt(skillId, ammoId, ent);
    const anim = node ? new Anim(node, true) : null;
    if (anim) await this.assets.preload(anim.frames);
    if (!quiet) this.shotSound(ent, skillId, ammoId, sx, sy);
    this.shots.push({ anim, sx, sy, tx, ty, t: 0, dur: ms / 1000, flip: tx > sx });
  }
  async shotArt(skillId, ammoId, ent) {
    // a level can name its own ball (Shadow Meso's coins grow every 10 levels)
    const sn = skillId ? await this.skills?.ensure(skillId) : null, own = ent === this.player && this.skills.levelData(skillId)?.ball?._uol;
    let node = sn ? Game.fxNode((own && sn[own.split('/').pop()]) || sn.ball) : null;
    const soul = ent === this.player ? this.buffs.find((b) => SOUL_ARROWS.includes(b.source) && b.until > Date.now())?.source
      : ent?.soulArrow ? SOUL_ARROWS[Math.floor((ent.job || 0) / 1000) === 1 ? 2 : Math.floor((ent.job || 0) / 10) === 32 ? 1 : 0] : 0;
    if (!node && soul) node = Game.fxNode((await this.skills?.ensure(soul))?.ball);
    if (!node && ammoId) {
      const img = await this.assets.json(`Item/Consume/${pad(Math.floor(ammoId / 10000), 4)}.img`);
      node = Game.fxNode(img?.[pad(ammoId, 8)]?.bullet);
    }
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
  hitLead(skillId, variant = null) {
    const hit = skillId ? this.skills?.node(skillId)?.hit : null;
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
   *   (how the client spreads them isn't readable: its effect layer is in code the decompile can't show).
   */
  async spellArt(id, lv, p, charge = 0) {
    const ultimate = ULTIMATE_SPELLS.has(id), explosion = id === EXPLOSION, bang = BIG_BANGS.has(id);
    if (!ultimate && !explosion && !bang) return;
    const node = await this.skills?.ensure(id), ld = this.skills.levelData(id, lv) || {};
    const x = Math.round(p.x), y = Math.round(p.y), right = p.facingRight;
    const kids = (n) => Object.keys(n || {}).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b).map((k) => n[k]).filter((a) => a && typeof a === 'object');
    const spot = (anim, ax, ay) => this.assets.preload(anim.frames).then(() => this.fx.push({ anim, x: ax, y: ay, flip: false }));
    if (ultimate) {
      const tiles = kids(node?.tile), step = Number(node?.tile?.effectDistance) || 0;
      if (!tiles.length || step <= 0 || !ld.lt || !ld.rb) return;
      let l = Number(ld.lt[0] ?? ld.lt.x), r = Number(ld.rb[0] ?? ld.rb.x);
      if (right) [l, r] = [-r, -l];
      const left = x + l, rt = x + r, top = y + Number(ld.lt[1] ?? ld.lt.y), bottom = y + Number(ld.rb[1] ?? ld.rb.y);
      this.after(180, () => {
        for (let cx = left; cx < rt; cx += step) {
          for (const f of this.map.fh.floors) {
            if (cx < f.x1 || cx >= f.x2) continue;
            const fy = Footholds.yAt(f, cx);
            if (fy < top || fy > bottom) continue;
            spot(new Anim(tiles[Math.floor(Math.random() * tiles.length)], false), cx, Math.round(fy) + Math.floor(Math.random() * 5) - 2);
          }
        }
      });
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
   * The third argument is unused (the weapon's swing plays with the attack's trail).
   * branch: 'effect' when cast, 'affected' on whoever a party buff reached (no sound: the caster's played).
   */
  async playSkillEffect(id, ent, _unused = false, branch = 'effect', rate = 1) {
    // others' casts are silent, apart from boarding the Battleship
    if (branch === 'effect' && (ent === this.player || id === BATTLESHIP) && !MONSTER_MAGNETS.has(id)) {
      const use = id === GRENADE ? 'Use2' : id === BLAST ? BLAST_USE[this.activeCharge()?.id] || 'Use' : 'Use';
      sfx.play(`Skill/${pad(id, 7)}/${use}`);
    }
    if (branch === 'effect' && LOOK_FLASH.has(id)) { this.lookFlash(ent); return; }
    const charged = branch === 'effect' ? this.chargeLook(id, ent) : null;   // (the charge as it is used)
    const node = this.byCharLevel(await this.skills?.ensure(id), ent);
    // a skill with screen art (Bamboo Rain, Rage of Pharaoh...) plays it once over the whole view as its effect shows
    if (branch === 'effect' && node?.screen) this.vfx?.screen('', Game.fxNode(node.screen));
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
    // held as they're used (1 to 10), at the attack's speed; nothing without one
    if (FINISHERS.has(id)) {
      const orbs = (ent === this.player ? this.comboValue() : ent?.combo || 0) - 1;
      const fx = orbs > 0 && orbs < 11 ? Game.fxNode(node?.finish?.[orbs]) : null;
      if (fx) this.pushEffect(fx, ent, rate);
      return;
    }
    // Charged Blow and Blast: effect/<n> for the charge on
    if (charged !== null) { const fx = Game.fxNode(node?.effect?.[charged]); if (fx) this.pushEffect(fx, ent, rate); return; }
    // a skill with an effect per pose (Brandish: effect/0 with brandish1, effect/1 with brandish2) plays the one
    // that goes with the pose being used
    const posed = node?.action && Object.entries(node.action).find(([, a]) => a === ent?.attack)?.[0];
    const own = posed !== undefined && node.effect?.[posed] && !node.effect[posed]._canvas ? node.effect[posed] : null;
    if (own) { this.pushEffect(own, ent, rate); return; }
    // otherwise effect, then effect0, effect1... all start together (their blank first frames hold the later ones
    // back), up to the first missing one; Crusher's go up to effect<attackCount>. None without an `effect`.
    if (!node?.effect) return;
    // Flamethrower and Ice Splitter fired from the Battleship use its own art
    const ride = ent === this.player ? this.riding?.item : ent?.mount;
    if (SHIP_FX.has(id) && node.effect_ship && Math.floor((ride || 0) / 10000) === 193 && !isSkillVehicle(ride)) {
      const fx = Game.fxNode(node.effect_ship);
      if (fx) this.pushEffect(fx, ent, rate);
      return;
    }
    const last = CRUSHERS.has(id) ? (this.skills.levelData(id)?.attackCount ?? 0) : Infinity;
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
   * scale); a `fixed` one never flips. `muzzle`: placed on the gun's barrel end ('follow' keeps it there).
   */
  async pushEffect(node, ent, rate = 1, stay = false, muzzle = null) {
    const from = (muzzle && this.muzzlePoint(ent)) || ent;
    const anim = new Anim(node, false), at = stay ? { x: from.x, y: from.y, flip: !node.fixed && !!ent.facingRight } : null;
    await this.assets.preload(anim.frames);
    // art with z below 0 goes behind the character it plays on
    const under = Number(node.z ?? frames(node)[0]?.z ?? 0) < 0;
    this.fx.push(at ? { anim, ...at, rate } : { anim, follow: ent, rate, fixed: !!node.fixed, muzzle: muzzle === 'follow', under });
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
  async playHitEffect(id, mob, by = this.player, dmgs = [1], variant = null, cash = 0, at = null, part = 'both', flip = null) {
    const node = id ? this.byCharLevel(await this.skills?.ensure(id), by) : null;
    // (`variant`: Band of Thieves' look, hit/<n>; Charged Blow's and Blast's charge, hit/0/<n>)
    const fx = Game.fxNode(CHARGE_LOOKS.has(id) ? node?.hit?.[0]?.[variant ?? 0] : variant !== null && node?.hit?.[variant] ? node.hit[variant] : node?.hit);
    // Corkscrew Blow and Double Uppercut: hit/0 on the first line, hit/1 on the rest; Barrage, Demolition and a few
    // others: one for the whole attack
    const later = HIT_SPLIT.has(id) && node?.hit?.[1] ? Game.fxNode(node.hit[1]) : fx;
    if (fx) await this.assets.preload(new Anim(fx, false).frames);
    if (later && later !== fx) await this.assets.preload(new Anim(later, false).frames);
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
      const pos = Number(art.pos ?? node?.hit?.pos), body = typeof mob.hitBox === 'function';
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
      const turned = flip ?? !!by?.facingRight;
      this.fx.push(pin ? { anim: new Anim(art, false), pin, flip: turned } : { anim: new Anim(art, false), x: spot.x, y: spot.y, flip: turned });
    }));
  }

  /**
   * Projectile from `from` to `to` (mob or null = fly forward): skill ball, else the ammo's bullet animation. `way`: a
   * flight worked out already ({sx, sy, tx, ty, ms}: a spell's, see spellFlight).
   */
  async shoot(skillId, from, to, ammoId, onHit, way = null) {
    let node = skillId ? Game.fxNode((await this.skills?.ensure(skillId))?.ball) : null;
    if (!node && ammoId) {
      const t = Math.floor(ammoId / 10000);
      const img = await this.assets.json(`Item/Consume/${pad(t, 4)}.img`);
      node = Game.fxNode(img?.[pad(ammoId, 8)]?.bullet);
    }
    const anim = node ? new Anim(node, true) : null;
    if (anim) await this.assets.preload(anim.frames);
    if (way) {
      this.shotSound(from, skillId, ammoId, way.sx, way.sy);
      this.shots.push({ anim, sx: way.sx, sy: way.sy, tx: way.tx, ty: way.ty, t: 0, dur: way.ms / 1000, flip: way.tx > way.sx, onHit });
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
    this.shots.push({ anim, sx, sy, tx, ty, t: 0, dur, flip: tx > sx, onHit });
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
      s.t += dt; s.anim?.update(dt * 1000);
      if (s.t >= s.dur && !s.hit) { s.hit = true; s.onHit?.(); }
    }
    for (const m of this.map.life) for (const l of m.lands || []) if (l.anim && l.age >= l.start) l.anim.update(dt * 1000);
    this.shots = this.shots.filter((s) => !s.hit);
    if (this.grenades.length) this.updateGrenades(dt);
  }

  drawFx(ctx, cam) {
    const draw = (node, x, y, flip, alpha = 1, zoom = 1) => this.drawFxNode(ctx, cam, node, x, y, flip, alpha, zoom);
    for (const f of this.fx) if (!(f.under && f.follow)) this.drawFxEntry(ctx, cam, f);
    for (const s of this.shots) {
      if (!s.anim?.node) continue;
      const k = s.dur ? Math.min(1, s.t / s.dur) : 1;
      draw(s.anim.node, s.sx + (s.tx - s.sx) * k, s.sy + (s.ty - s.sy) * k, s.flip, s.alpha);
    }
    for (const g of this.grenades) if (g.anim?.node) draw(g.anim.node, g.x, g.y, g.flip);
    // monsters' balls in flight
    for (const m of this.map.life) {
      for (const l of m.lands || []) {
        if (!l.anim?.node || l.age < l.start || l.age >= l.end) continue;
        const k = (l.age - l.start) / Math.max(1, l.end - l.start);
        this.drawFxNode(ctx, cam, l.anim.node, l.sx + (l.ex - l.sx) * k, l.sy + (l.ey - l.sy) * k, l.flip, 1, 1, l.angle);
      }
    }
  }

  drawFxNode(ctx, cam, node, x, y, flip, alpha = 1, zoom = 1, angle = 0) {
    const img = this.assets.image(node);
    if (!img || alpha <= 0) return;
    const o = node.origin || [0, 0];
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(snapPx(x - cam.x), snapPx(y - cam.y));
    if (angle) ctx.rotate(angle);
    if (flip) ctx.scale(-1, 1);
    if (zoom !== 1) ctx.scale(zoom, zoom);
    ctx.drawImage(img, -o[0], -o[1]);
    ctx.restore();
  }
  /** One effect: on whom it follows (or the end of their gun), else where it was left; each frame's own fade and zoom. */
  drawFxEntry(ctx, cam, f) {
    if (f.paint) { f.paint(ctx, cam); return; }   // one that draws itself (lookFlash)
    const node = f.anim.node;
    if (!node) return;
    if (f.pin) { const q = f.pin(); this.drawFxNode(ctx, cam, node, q.x, q.y, f.flip, (f.alpha ?? 1) * f.anim.alpha, f.anim.zoom, f.angle || 0); return; }
    const at = f.follow && f.muzzle ? this.muzzlePoint(f.follow) || f.follow : f.follow;
    if (at) this.drawFxNode(ctx, cam, node, at.x, at.y, f.fixed ? false : (f.follow.facesRight ?? f.follow.facingRight), f.anim.alpha, f.anim.zoom);
    else this.drawFxNode(ctx, cam, node, f.x, f.y, f.flip, (f.alpha ?? 1) * f.anim.alpha, f.anim.zoom, f.angle || 0);
  }
  /** The effects on `ent` whose layer goes behind it (z below 0: Rapid Fire's wings), drawn before the character. */
  drawUnderFx(ctx, cam, ent) {
    for (const f of this.fx) if (f.under && f.follow === ent) this.drawFxEntry(ctx, cam, f);
  }
}
