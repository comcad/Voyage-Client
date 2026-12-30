/**
 * Skills beyond a plain attack: held and charged skills, buffs and specials, Heal, doors, Teleport and Flash Jump, charges and combo counters.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { Anim } from '../world/anim.js';
import { Footholds, PHYS } from '../world/physics.js';
import { ACTIONS } from '../data/data.js';
import { pad, frames } from '../data/assets.js';
import { sfx } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { UI_W, snapPx } from '../render/view.js';
import { TELEPORTS, TELEPORT_DELAY, DRAGON_ROAR, MONSTER_MAGNETS, CHARGE_HOLD, AMPLIFIERS, EXPLOSION, CORKSCREWS, CHARGE_BLOWS, HEAL, RESURRECTION, AIR_SPELLS, FULL_ENERGY, HURRICANE_GAP, TICK, PIERCING_ARROW, PIERCE_HOLD, RAPID_FIRE, HELD_SHOTS, AMMO_OUT, SHADOW_MESO, FINISHERS, ORB_RADIUS, ORB_TURN_MS, SHADOW_STARS, WINGS, BERSERK, ENERGY_CHARGE, THUNDER_ENERGY_CHARGE, BARRIER_MASK, GRENADES, GRENADE_REUSES, GAUGE1, GAUGED, CHARGE_LOOKS, HOLD_ART, MONSTER_RIDERS, FLASH_JUMPS_NW, REVERSE } from '../game/shared.js';
import { Game } from '../game/game.js';
import { PUPPETS } from '../companions/summons.js';
import { beginnerOf } from '../data/jobs.js';

/** fieldLimit bit: no movement skills (Teleport, Monster Magnet...) on this map. */
const FIELD_NO_MOVEMENT_SKILLS = 0x2;
/**
 * A thrown grenade flies at 0.6 x the ms it was held px/s both ahead and up, falls (2000px/s², 670px/s at most) and
 * goes off where it lands, striking what is in the skill's box around it. It is refused again for 1s after the throw.
 */
const GRENADE_SPEED = 0.6, GRENADE_REUSE = 1000, GRENADE_LIFE = 3000, GRENADE_HIT = 120;
/**
 * The skills that go out with your place (party and area buffs): from one spot the client lets 20 of them more go,
 * then refuses them silently until you move (attacks: 100).
 */
const BUFF_SPOT = new Set([1001003, 1101006, 1111007, 1121000, 1201006, 1211009, 1221000, 1301006, 1301007, 1311007, 1321000,
  2101001, 2101003, 2121000, 2201001, 2201003, 2221000, 2301004, 2311001, 2311003, 2321000, 2321005, 3121000, 3121002,
  3221000, 4101004, 4111001, 4121000, 4201003, 4221000, 5121000, 5121009, 5221000, 11001001, 11101003, 12101000,
  12101001, 14101003, 15111005, 21121000, 22171000, 22181000]);
/** White Knight / Paladin / Dawn Warrior charges and Thunder Breaker's Lightning Charge, and their element: the charge's damage %, then its element at z%. */
const CHARGES = { 1211003: 'F', 1211004: 'F', 1211005: 'I', 1211006: 'I', 1211007: 'L', 1211008: 'L', 1221003: 'H', 1221004: 'H',
  11111007: 'H', 15101006: 'L' };
const CHARGE_ART = { 1211003: 2, 1211004: 2, 1211005: 1, 1211006: 1, 21111005: 1, 1211007: 3, 1211008: 3, 15101006: 3,
  1221003: 5, 1221004: 5, 11111007: 5 };
/** Poses that hide the combo orbs and their ring: somersault, octopus, tripleSwing, fullSwingTriple. */
const ORB_HIDDEN_POSES = new Set(['somersault', 'octopus', 'tripleSwing', 'fullSwingTriple']);
// a held Big Bang, Piercing Arrow or Corkscrew Blow loops its Loop sound
const LOOP_HOLDS = new Set([2121001, 2221001, 2321001, 3221001, 5101004, 15101003]);
/** Soul Rush's and Combat Step's time (ms) from one use to the next. */
const SOUL_RUSH_REUSE = 1500, COMBAT_STEP_REUSE = 1000;
/**
 * The spells Element Amplification covers (their MP cost x its x%): the fire / poison and ice / lightning mages', the
 * Blaze Wizard's and the Evan's attack spells.
 */
const AMPLIFIED = new Set([2001004, 2001005, 2101004, 2101005, 2111002, 2111003, 2111006, 2121001, 2121003, 2121006, 2121007,
  2201004, 2201005, 2211002, 2211003, 2211006, 2221001, 2221003, 2221006, 2221007, 12001003, 12101002, 12101006, 12111003, 12111005, 12111006,
  22001001, 22101000, 22111000, 22121000, 22131000, 22151001, 22171002, 22171003, 22181001]);
const MYSTIC_DOOR = 2311002, SMOKESCREEN = 4221006;
/** Buffs whose request waits 1000ms after the last one (others 300): Smokescreen and Recovery Aura. */
const SLOW_REQUESTS = new Set([SMOKESCREEN, 22161003]);

/** Another player's movement stances that are off the floor (no Dash loop shows then). */
const AIRBORNE = new Set(['jump', 'fly', 'ladder', 'rope']);
/** The skills whose `special` loops while their dash is on: Dash (Pirate, Thunder Breaker), Space Dash (Explorer, Cygnus). */
export const DASH_LOOPS = new Set([5001005, 15001003, 1014, 10001015]);

/** How long you stand ready (alert) after an attack, a held or prepared skill starting, or a blow that hurt. */
const ALERT_MS = 5000;

export class GameCasting {

  /**
   * Monster Magnet and Big Bang start charging on their key press, standing still in their prepare pose, and go off
   * when it is let go (up to 1s counts). Explosion winds up in its prepare pose first, then goes off by itself. Others
   * are told it is coming (SKILL_EFFECT).
   */
  holdCharge(id, lv) {
    if (this.charging) return true;
    const p = this.player, node = this.skills.node(id), ld = this.skills.levelData(id, lv);
    if (id !== EXPLOSION && !this.skillKeyPressed) return false;
    if ((!p.fh && !GRENADES.has(id)) || p.attack) return false;
    if (MONSTER_MAGNETS.has(id) && (this.map.info?.fieldLimit || 0) & FIELD_NO_MOVEMENT_SKILLS) return false;
    if (CORKSCREWS.has(id) && ((this.map.info?.fieldLimit || 0) & FIELD_NO_MOVEMENT_SKILLS || performance.now() < (this.rushLock || 0))) return false;
    if (this.net && CHARGE_BLOWS.has(id) && !this.skills.weaponOk(id, this.weaponId())) {
      this.notice(GRENADES.has(id) ? "You cannot use this skill with the weapon you're equipped with." : 'This skill cannot be used with the equipped item.');
      return false;
    }
    if (this.net && !this.skillCostOk(id, ld)) return false;
    if (!this.canExclusive(300)) return false;   // the start waits its turn: nothing waiting for an answer, 300ms apart
    // a prepare pose the client has no action for ("dash") goes out as none: you stand (or fall) as you are
    const act = node?.prepare?.action, known = !act || ACTIONS.includes(act);
    const pose = !act ? 'alert' : known ? act : p.fh ? this.look.standAction() : 'jump';
    p.attackScale = this.attackScale();
    const prepare = id === EXPLOSION ? (this.frameTime(pose, this.look.frameCount(pose)) * p.attackScale) / 1000 : 0;
    this.charging = { id, lv, t: 0, pose, prepare };
    if (GRENADES.has(id)) this.reuseAt = { ...this.reuseAt, [id]: performance.now() + GRENADE_REUSES[id] };
    if (MONSTER_MAGNETS.has(id)) this.reuseAt = { ...this.reuseAt, [id]: performance.now() + 2000 };   // 2s from the hold starting
    this.catchBreath();
    this.net?.skillEffect(id, lv, known ? this.actionId(pose) : 0x7fff, !p.facingRight, this.attackSpeed());
    this.alertUntil = performance.now() + ALERT_MS;   // (a skill being prepared leaves you ready for 5s)
    if (node?.keydown) this.loopSkillEffect(id, p, 'keydown', () => this.charging?.id === id, p.attackScale);
    if (frames(node?.prepare).length) this.playSkillEffect(id, p, false, 'prepare', p.attackScale);
    this.holdLoop(id);
    return true;
  }
  /** A held skill's Loop sound, until it is let go (or cut short). */
  async holdLoop(id) {
    if (!LOOP_HOLDS.has(id)) return;
    const held = () => this.charging?.id === id || this.keydown?.id === id;
    const stop = await sfx.loop(`Skill/${pad(id, 7)}/Loop`);
    if (!stop) return;
    if (!held()) { stop(); return; }
    this.skillLoop?.stop();
    this.skillLoop = { held, stop };
  }
  releaseCharge() {
    const c = this.charging;
    this.charging = null;
    if (MONSTER_MAGNETS.has(c.id)) return this.releaseMagnet(c);
    const charge = Math.round(Math.min(c.t, CHARGE_HOLD) * 1000);
    if (GRENADES.has(c.id)) return this.throwGrenade(c, Math.max(30, charge));
    if (CORKSCREWS.has(c.id)) return this.attack(c.id, 'melee', { charge: Math.max(30, charge) });
    this.attack(c.id, 'magic', { charge });
  }
  /**
   * Grenade let go: thrown from where you stand (see GRENADE_SPEED); the server hears it so others see it, and where it
   * lands it goes off with its special art and strikes up to mobCount in its box.
   */
  throwGrenade(c, held) {
    const p = this.player, at = { x: Math.round(p.x), y: Math.round(p.y) }, map = this.map, right = p.facingRight;
    this.net?.grenadeEffect(at.x, at.y, held, c.id);
    this.launchGrenade(p, c.id, at, held, (x, y) => {
      if (this.dead || this.map !== map) return;
      const box = this.skillBox({ x, y, facingRight: right }, c.id, c.lv);
      const mobs = this.mobsIn(box, x, y).slice(0, this.skills.levelData(c.id, c.lv)?.mobCount || 1);
      // the blast's attack carries no held time (its damage isn't scaled by it); its blows land 120ms in
      this.attack(c.id, 'melee', { held: true, quiet: true, launch: GRENADE_HIT, pose: p.action, mobs, area: box });
    });
  }
  /** A grenade's flight from `at` (its ball art), then `land(x, y)` and its special art where it lands. */
  async launchGrenade(ent, id, at, held, land) {
    const node = await this.skills?.ensure(id), map = this.map;
    const ball = Game.fxNode(node?.ball), anim = ball ? new Anim(ball, true) : null;
    if (anim) await this.assets.preload(anim.frames);
    if (this.map !== map) return;
    const right = ent.facingRight, dir = right ? 1 : -1, v = (held / 1000) * GRENADE_SPEED * 1000;
    this.grenades.push({ anim, x: at.x, y: at.y - 28, vx: dir * v, vy: -v, t: 0, flip: right, land: (x, y) => {
      land?.(x, y);
      const sp = Game.fxNode(node?.special);
      if (sp) { const a = new Anim(sp, false); this.assets.preload(a.frames).then(() => this.fx.push({ anim: a, x, y, flip: right, rate: 0.8 })); }
    } });
  }
  /** Grenades in the air: they fall and go off on the first floor they reach (or after 3s). */
  updateGrenades(dt) {
    for (const g of this.grenades) {
      g.anim?.update(dt * 1000);
      const x0 = g.x, y0 = g.y;
      g.t += dt * 1000;
      g.vy = Math.min(PHYS.maxFall, g.vy + PHYS.gravity * dt);
      g.x += g.vx * dt; g.y += g.vy * dt;
      const fh = g.vy > 0 ? this.map.fh.below(g.x, y0, g.y - y0 + 1) : null, fy = fh ? Footholds.yAt(fh, g.x) : null;
      if (fy !== null && fy <= g.y) { g.done = true; g.land(Math.round(g.x), Math.round(fy)); }
      else if (g.t > GRENADE_LIFE) { g.done = true; g.land(Math.round(x0), Math.round(y0)); }
    }
    this.grenades = this.grenades.filter((g) => !g.done);
  }
  /** A skill's looping art on `ent` for as long as `keep()` holds. */
  /** Berserk on (HP low enough): its effect stays on the character until it goes off. */
  setBerserk(ent, on) {
    if (!ent) return;
    ent.berserk = on;
    if (!on || ent.berserkFx === 'pending' || this.fx.includes(ent.berserkFx)) return;
    // (started again when a map change cleared it while it is still on)
    ent.berserkFx = 'pending';
    const keep = () => !!ent.berserk && (ent === this.player ? !this.dead : this.others.get(ent.id) === ent);   // death ends it
    this.loopSkillEffect(BERSERK, ent, 'effect', keep).then((f) => { ent.berserkFx = f || null; });
  }
  /** Barrier (the Ariant PQ shield): Effect/ItemEff.img/2022269 loops on them while it lasts. */
  async barrierShield(ent) {
    if (ent.barrierFx) return;
    ent.barrierFx = true;
    const keep = () => (ent === this.player ? this.buffs.some((b) => BigInt.asUintN(64, BigInt(b.m2 ?? 0)) & BARRIER_MASK && b.until > Date.now())
      : !!ent.barrier && this.others.get(ent.id) === ent);
    const node = (await this.assets.json('Effect/ItemEff.img'))?.[2022269];
    if (!node || !keep()) { ent.barrierFx = null; return; }
    const anim = new Anim(node, true);
    await this.assets.preload(anim.frames);
    this.fx.push({ anim, follow: ent, keep: () => keep() || (ent.barrierFx = null) });
  }
  /**
   * A skill used (SHOW_FOREIGN_EFFECT / your own effect 1): standing on the ground, they take its pose - the level's
   * own action, else one of the skill's actions at random - as a one-off.
   */
  async skillPose(ent, id, level) {
    const node = await this.skills?.ensure(id);
    const ground = ent === this.player ? !!ent.fh : !['jump', 'ladder', 'rope'].includes(ent?.state);
    if (!node || !ent || !ground) return;
    const ld = level ? this.skills.levelData(id, level) : null;
    const acts = Object.entries(node.action || {}).filter(([k]) => /^\d+$/.test(k)).map(([, v]) => v);
    const act = ld?.action || acts[Math.floor(Math.random() * acts.length)];
    if (!act || !ACTIONS.includes(act)) return;
    if (ent === this.player) { if (ent.attack || this.dead || !this.look.has(act)) return; ent.attack = act; ent.action = act; ent.frame = 0; ent.frameT = 0; ent.attackScale = this.poseScale(id, act, ent.attackScale); this.freeMove = this.moveFrom(id, act, ent.attackScale || 1); return; }
    ent.attack = act; ent.action = act; ent.frame = 0; ent.frameT = 0; ent.attackScale = this.poseScale(id, act, ent.attackScale, ent.look);
    ent.freeMove = this.moveFrom(id, act, ent.attackScale || 1, ent.look); ent.freeFrom = ent.state;
  }
  /** Another player's full Energy Charge: its effect/1 on them, looping, until it's spent. */
  /**
   * Dash (the Pirate's and the Thunder Breaker's) and Space Dash: their `special` loops on whoever has it on for as long
   * as it lasts (`keep`), seen only while they stand on a floor, turning with them.
   */
  async dashLoop(ent, id, keep) {
    if (ent.dashFx === id) return;
    ent.dashFx = id;
    const done = () => { if (ent.dashFx === id) ent.dashFx = null; return false; };
    const fx = Game.fxNode((await this.skills?.ensure(id))?.special);
    if (!fx || !keep()) { done(); return; }
    const anim = new Anim(fx, true);
    await this.assets.preload(anim.frames);
    if (!keep()) { done(); return; }
    const show = ent === this.player ? () => !!this.player.fh && !this.player.ladder : () => !AIRBORNE.has(ent.state);
    this.fx.push({ anim, follow: ent, show, keep: () => (ent.dashFx === id && keep()) || done() });
  }
  async energyAura(rp, id) {
    if ((rp.energy || 0) < FULL_ENERGY || rp.energyFx) return;
    rp.energyFx = true;
    this.energyFull(rp, id, () => (rp.energy || 0) >= FULL_ENERGY && this.others.get(rp.id) === rp, () => { rp.energyFx = null; return false; });
  }
  async energyOrb() {
    if ((this.energy || 0) < FULL_ENERGY || this.energyFx) return;
    const id = Math.floor((this.stats?.job || 0) / 1000) === 1 ? THUNDER_ENERGY_CHARGE : ENERGY_CHARGE;
    this.energyFx = true;
    this.energyFull(this.player, id, () => (this.energy || 0) >= FULL_ENERGY && !this.dead, () => { this.energyFx = null; return false; });
  }
  /**
   * Energy Charge filling up, yours or another's: its effect/0 once (with its Use, where it has one), then from 1.35s
   * later its effect/1 over and over for as long as the gauge stays full. `done` clears the mark and returns false.
   */
  async energyFull(ent, id, keep, done) {
    const node = await this.skills?.ensure(id);
    if (!keep()) { done(); return; }
    const once = Game.fxNode(node?.effect?.[0]), loop = Game.fxNode(node?.effect?.[1]);
    if (once) this.pushEffect(once, ent);
    sfx.play(`Skill/${pad(id, 7)}/Use`);
    this.after(1350, async () => {
      if (!loop || !keep()) { done(); return; }
      const anim = new Anim(loop, true);
      await this.assets.preload(anim.frames);
      if (!keep()) { done(); return; }
      this.fx.push({ anim, follow: ent, keep: () => keep() || done() });
    });
  }
  /** Another player's Dojo buff (`key`, on until it is cancelled): the skill's `repeat`, their own job line's, loops on them. */
  dojoLoop(rp, key, skill) {
    if (rp[key]) return;
    rp[key] = true;
    this.loopSkillEffect(beginnerOf(rp.job || 0) * 10000 + skill, rp, 'repeat', () => rp[key] && this.others.get(rp.id) === rp, 1, true);
  }
  /** `branch` of skill id looping on `ent` while keep() holds, at `rate`; `fixed`: never mirrored. */
  async loopSkillEffect(id, ent, branch, keep, rate = 1, fixed = false) {
    const node = await this.skills?.ensure(id);
    const layers = HOLD_ART.has(branch) ? Game.fxLayers(node, branch) : [{ fx: Game.fxNode(node?.[branch]), under: false }].filter((l) => l.fx);
    if (!layers.length || !keep()) return;
    const shown = layers.map(({ fx, under }) => ({ anim: new Anim(fx, true), follow: ent, keep, under, rate, fixed }));
    await this.assets.preload(shown.flatMap((f) => f.anim.frames));
    if (!keep()) return;
    this.fx.push(...shown);
    return shown[0];
  }
  /**
   * Let go: up to mobCount monsters (fewer the shorter it was held) whose bodies reach into a wedge in front of you,
   * from 50px out to its range, centred 28px up and spreading a quarter of the distance up and down (checked in 20px
   * steps), less any a foothold stands between (as a shot). Each (not a boss, nor one that can't move) is caught at
   * its prop chance; it does no damage. The server is told which were caught. 300ms on, as the hit lands, each shows
   * Catch/Success or Catch/Fail, and each caught one is drawn in toward where you stood (see Life.magnetPull).
   */
  releaseMagnet({ id, lv, t }) {
    const p = this.player, ld = this.skills.levelData(id, lv) || {};
    const n = Math.floor((((ld.mobCount || 1) - 1) * Math.min(t, CHARGE_HOLD)) / CHARGE_HOLD) + 1;
    const dir = p.facingRight ? 1 : -1, range = ld.range || 0, y = p.y - 28;
    const reaches = (m) => {
      const h = m.hitBox(true);
      for (let d = 50; d < range; d += 20) {
        const a = p.x + dir * d, b = p.x + dir * Math.min(d + 20, range), spread = Math.floor(d / 4);
        if (h.right > Math.min(a, b) && h.left < Math.max(a, b) && h.bottom > y - spread && h.top < y + spread) return true;
      }
      return false;
    };
    // escorted monsters can't be caught; one behind the ground or a wall (from you, 28px up, to where the line meets
    // its body) is left out
    const x = Math.round(p.x), line = { left: Math.min(x + dir * 50, x + dir * range), right: Math.max(x + dir * 50, x + dir * range), top: Math.round(y), bottom: Math.round(y) + 1 };
    const reached = this.liveMobs().filter((m) => !m.src?.info?.damagedByMob && reaches(m)).slice(0, n)
      .filter((m) => { const h = this.hitPoint(m, line); return !this.shotBlocked(x, Math.round(y), h.x, h.y); });
    const caught = reached.map((m) => [m, !m.src.info?.boss && m.canMove && Math.random() * 100 < (ld.prop ?? 100)]);
    this.net?.magnet(id, lv, caught.map(([m, ok]) => [m.oid, ok]), !p.facingRight);
    if (this.net) this.lockExclusive();   // until the server's answer
    this.playSkillEffect(id, p);
    const at = { x: Math.round(p.x), y: Math.round(p.y) }, fromRight = !p.facingRight;
    this.after(300, () => {
      for (const [m, ok] of caught) {
        if (!m.alive || m.dying || !this.map.life.includes(m)) continue;
        this.magnetSign(m, ok);
        if (ok) m.magnetPull(at, fromRight, this.player);
      }
    });
  }

  /**
   * Monster Magnet's sign over a monster it reached, 15px above its feet: CATCH! (Catch/Success, played once), or
   * MISS for one not caught (Catch/Fail, a single picture centred with its bottom there: whole for 200ms, then fading
   * out over 200ms).
   */
  magnetSign(m, ok) {
    const x = Math.round(m.x), y = Math.round(m.y) - 15, n = this.vfx?.E?.Catch?.Fail;
    if (ok || !n) { this.vfx?.playPath(`Effect/BasicEff.img/Catch/${ok ? 'Success' : 'Fail'}`, { x, y }); return; }
    this.vfx.flash({ ...n, origin: [Math.trunc((n._w || 0) / 2), n._h || 0] }, x, y, 200, 200);
  }

  /**
   * Hurricane, Rapid Fire and Piercing Arrow start on their key press: their prepare pose and art, then their keydown
   * art while held, and the server hears they started so others see it. Rapid Fire without bullets is a plain swing.
   */
  holdKeydown(id, lv) {
    if (this.keydown) return true;
    if (this.player.ladder) return false;
    const p = this.player, sb = this.skills, ld = sb.levelData(id, lv), wcat = Math.floor(this.weaponId() / 10000);
    if (!this.skillKeyPressed || p.attack) return false;
    // lying down, Hurricane / Rapid Fire / Piercing Arrow is the plain attack instead (the prone stab)
    if (p.fh && (p.action === 'prone' || p.action === 'proneStab')) return this.attack(0);
    if (this.net) {
      if (!sb.weaponOk(id, this.weaponId())) { this.notice("You cannot use this skill with the weapon you're equipped with."); return false; }
      // out of arrows, stars or bullets: said, and the plain attack (a swing) instead
      if (!this.hasAmmo(id)) {
        this.notice(AMMO_OUT[wcat] || AMMO_OUT[145]);
        return this.attack(0);
      }
      if (!this.skillCostOk(id, ld)) return false;
    }
    if (!this.canExclusive(300)) return false;   // the start waits its turn: nothing waiting for an answer, 300ms apart
    // a monster within the weapon's swing gets the swing (or a Mortal Blow) and Hurricane / Rapid Fire doesn't start
    if (HELD_SHOTS.has(id) && this.swingsClose()) return this.attack(0);
    // a prepare action the client has no pose for (Piercing Arrow's "dash") sets none and goes out as none
    const action = sb.node(id)?.prepare?.action, known = !action || ACTIONS.includes(action);
    const pose = !action ? this.defaultAttackAction('ranged') : known && this.look.has(action) ? action : null;
    // Rapid Fire's last shot is remembered between holds: a new hold fires at once unless one went under 101ms ago
    const start = performance.now(), last = id === RAPID_FIRE && this.rapidFireAt ? this.rapidFireAt - start : -Infinity;
    this.keydown = { id, lv, t: 0, tick: 0, last, start, pose };
    p.frame = 0; p.frameT = 0;
    this.catchBreath();
    this.net?.skillEffect(id, lv, pose ? this.actionId(pose) : 0x7fff, !p.facingRight, this.attackSpeed());
    this.alertUntil = performance.now() + ALERT_MS;   // (a skill being prepared leaves you ready for 5s)
    if (LOOP_HOLDS.has(id)) this.holdLoop(id); else sfx.play(`Skill/${pad(id, 7)}/Use`);
    this.keydownArt(this.keydown);
    return true;
  }
  /**
   * The prepare art (and its numbered layers) once, then from the prepare time on the keydown art and its layers
   * (Rapid Fire's wings are keydown0) over and over while the key stays held.
   */
  async keydownArt(k) {
    const node = await this.skills.ensure(k.id), p = this.player;
    const prep = Game.fxLayers(node, 'prepare'), loop = Game.fxLayers(node, 'keydown');
    const show = async (layers, repeat) => {
      const shown = layers.map(({ fx, under }) => ({ anim: new Anim(fx, repeat), follow: p, under, rate: this.attackScale() }));
      await this.assets.preload(shown.flatMap((f) => f.anim.frames));
      if (this.keydown !== k) return [];
      this.fx.push(...shown); return shown;
    };
    if (prep.length) {
      k.art = await show(prep, false);
      const ms = Number(node.prepare?.time) || frames(prep[0].fx).reduce((t, f) => t + (f?.delay || 100), 0);
      await new Promise((r) => this.after(ms, r));
    }
    if (loop.length && this.keydown === k) { const old = k.art || []; this.fx = this.fx.filter((f) => !old.includes(f)); k.art = await show(loop, true); }
  }
  /**
   * Hurricane or Rapid Fire while held: a shot each time 101ms have passed on the 30ms clock. Out of ammo or MP it
   * stops; a monster within the weapon's swing stops it too, and gets the swing.
   */
  hurricaneShot(k) {
    while (this.keydown === k && (k.tick + 1) * TICK <= k.t * 1000) {
      const now = ++k.tick * TICK;
      if (now - k.last < HURRICANE_GAP) continue;
      k.last = now;
      if (k.id === RAPID_FIRE) this.rapidFireAt = k.start + now;
      this.hurricaneFire(k);
    }
  }
  hurricaneFire(k) {
    const ld = this.skills.levelData(k.id, k.lv), wcat = Math.floor(this.weaponId() / 10000);
    // running out mid-hold reads the arrows notice, a gun's too
    if (this.net && !this.hasAmmo(k.id)) { this.notice(AMMO_OUT[145]); this.endKeydown(); return; }
    if (this.net && (ld?.mpCon || 0) > this.stats.mp) { this.notice("You don't have enough MP to use this skill."); this.endKeydown(); return; }
    if (this.swingsClose()) { this.endKeydown(); this.attack(0); return; }
    const rapid = k.id === RAPID_FIRE;
    this.attack(k.id, 'ranged', { held: true, pose: k.pose, quiet: rapid, stance: rapid ? 'shot' : undefined });
  }
  /**
   * Letting go: Hurricane ends (the server hears it, its keydownend art plays). Piercing Arrow fires with how long it
   * was charged (30ms to 1s), unless a monster within the swing gets the swing instead.
   */
  endKeydown() {
    const k = this.keydown, p = this.player;
    if (!k) return;
    this.keydown = null;
    this.fx = this.fx.filter((f) => !(k.art || []).includes(f));
    p.frame = 0; p.frameT = 0;
    if (k.id === PIERCING_ARROW && !this.dead) {
      const close = this.swingsClose();
      const charge = Math.min(PIERCE_HOLD, Math.max(30, Math.round(k.t * 1000)));
      if (!close && this.attack(k.id, 'ranged', { charge })) return;
      this.net?.cancelBuff(k.id);
      if (close) this.attack(0);
      return;
    }
    this.net?.cancelBuff(k.id);
    this.skills.ensure(k.id).then((n) => {
      for (const { fx, under } of Game.fxLayers(n, 'keydownend')) {
        const anim = new Anim(fx, false);
        this.assets.preload(anim.frames).then(() => this.fx.push({ anim, follow: p, under }));
      }
    });
  }

  /**
   * Shadow Stars' star (with a claw): going through the Use tab in slot order, the first throwing star whose count
   * here and in the slots after it adds up to the level's bulletConsume; 0 when there is none.
   */
  shadowStarsPick(lv) {
    if (Math.floor(this.weaponId() / 10000) !== 147) return 0;
    const need = Number(this.skills.levelData(SHADOW_STARS, lv)?.bulletConsume) || 0, use = this.inventory?.[2] || {};
    if (need <= 0) return 0;
    const slots = Object.keys(use).map(Number).sort((a, b) => a - b);
    for (const [i, s] of slots.entries()) {
      const it = use[s];
      if (!it || Math.floor(it.id / 10000) !== 207 || !((it.quantity ?? 1) > 0)) continue;
      const total = slots.slice(i).reduce((t, k) => t + (use[k]?.id === it.id ? use[k].quantity ?? 1 : 0), 0);
      if (total >= need) return it.id;
    }
    return 0;
  }
  /** Buffs and other SPECIAL_MOVE skills. */
  castSpecial(id, lv, checked = false) {
    if (TELEPORTS.has(id)) return this.teleport(id, lv);
    if (id === HEAL) return this.castHeal(id, lv);
    // Monster Rider getting on: the client's checks first (the gear's data may still be loading)
    if (MONSTER_RIDERS.has(id) && !this.riding && !checked) { this.rideChecks().then((ok) => { if (ok) this.castSpecial(id, lv, true); }); return true; }
    // Shadow Stars takes its bulletConsume of one kind of star, the first in the Use tab that has enough
    const star = id === SHADOW_STARS ? this.shadowStarsPick(lv) : 0;
    if (id === SHADOW_STARS && !star) { this.hud.message('You do not have enough throwing stars to use this skill.', CHAT_COLOR.error); return false; }
    const p = this.player, node = this.skills.node(id);
    if (id === MYSTIC_DOOR && !this.doorOk()) return false;
    // Wings: silently not off a floor or a ladder / rope, nor on a map that forbids movement skills
    if (id === WINGS && (!(p.fh || p.ladder) || ((this.map?.info?.fieldLimit || 0) & 2))) return false;
    // its request waits its turn: nothing waiting for an answer, and 300ms from the last request sent or answered
    // (Mystic Door 200, Smokescreen and Recovery Aura 1000)
    if (!this.canExclusive(id === MYSTIC_DOOR ? 200 : SLOW_REQUESTS.has(id) ? 1000 : 300)) return false;
    // a buff poses only when its data names a pose (on a ladder or rope, ladder2 / rope2 instead), at the pose's own
    // speed whatever the last attack's was; such a buff doesn't go while the last pose (a cast, a swing) is still
    // playing. One that names none (Hero's Will, a mount, Dash...) leaves you as you are.
    // a summon (but a Puppet) is only cast standing on a floor
    if (node?.summon && !PUPPETS.has(id) && !p.fh) return false;
    const own = this.skills.action(id);
    if (own && p.attack) return false;
    if (BUFF_SPOT.has(id) && !this.spotAllows('buff', 20)) return false;
    const action = own && (p.ladder ? (p.ladder.l ? 'ladder2' : 'rope2') : own);
    if (action && this.look.has(action)) { p.attack = action; p.frame = 0; p.frameT = 0; p.action = action; p.attackScale = this.poseScale(id, action, 1); this.freeMove = this.moveFrom(id, action, p.attackScale); }
    if (id === RESURRECTION) {
      // the members it brings back; in a party with nobody to bring back you cast, but nothing goes out (no MP, no
      // cooldown)
      const mask = this.partyMask(id, lv);
      this.playSkillEffect(id, p);
      if (!mask) return true;
      this.net?.partyMove(id, lv, mask);
      if (this.net) this.lockExclusive();   // until the server's answer
      return true;
    }
    this.playSkillEffect(id, p);
    const needsPos = node?.summon || id === 2311002; // summons and Mystic Door are placed at the caster
    this.net?.specialMove(id, lv, needsPos ? { x: Math.round(p.x), y: Math.round(p.y) } : null, star);
    if (this.net) this.lockExclusive();   // until the server's answer
    if (id === SMOKESCREEN) this.catchBreath();
    if (id === WINGS) this.startWings(id, lv);
    return true;
  }
  /**
   * Mystic Door, as the client checks it after its cost: one request at a time (200ms); not on a map that forbids it
   * (fieldLimit 0x08: "You cannot use that skill on this map."); silently not off the ground, in a town, or on a map
   * whose id's second and third digits are 09; not within 50px of a portal (any but a spawn point: "You cannot use the
   * Mystic Door Skill near the portal."); not while another action plays.
   */
  doorOk() {
    const p = this.player, map = this.map, id = map?.id || 0;
    if (!this.canExclusive(200)) return false;
    if ((map?.info?.fieldLimit || 0) & 0x08) { this.notice('You cannot use that skill on this map.'); return false; }
    if (!p.fh || Number(map?.info?.town) || Math.floor(id / 1000000) % 100 === 9) return false;
    if ((map?.portals || []).some((o) => Number(o.pt) !== 0 && p.x >= o.x - 50 && p.x < o.x + 50 && p.y >= o.y - 50 && p.y < o.y + 50)) {
      this.notice('You cannot use the Mystic Door Skill near the portal.'); return false;
    }
    return !p.attack;
  }
  /**
   * Wings: a jump as the jump key makes it (off a ladder or rope only with a way held), recorded as its own element
   * (16); then one glide: while you fall under it you fall at x thousandths of the jump speed exactly, until you land,
   * catch a ladder or rope, or its time (s) is up while gliding (see syncMovement, playerFall, wingsArt).
   */
  startWings(id, lv) {
    const ld = this.skills.levelData(id, lv) || {}, p = this.player, JUMP = PHYS.jump * this.moveStats().jump;
    if (p.ladder) {
      const dir = (this.input?.is('right') ? 1 : 0) - (this.input?.is('left') ? 1 : 0);
      if (!dir) return;
      const leave = { fh: -(p.ladder.id || 0), stance: this.currentStance() }, swim = this.map?.swimming?.(p.x, p.y);
      p.ladder = null; p.vy = -JUMP * (swim ? 0.3 : 0.5); p.vx = dir * PHYS.walk * this.moveStats().speed * 1.3; p.facingRight = dir > 0;
      this.moveEvent = { kind: 'jump', cmd: 16, vx: p.vx, vy: p.vy, leave };
    } else {
      const swim = this.map?.swimming?.(p.x, p.y);
      p.fh = null; p.y = Math.floor(p.y - 1); p.vy = -JUMP * (swim ? 0.7 : 1); p.vx ||= 0;
      this.moveEvent = { kind: 'jump', cmd: 16, vx: p.vx, vy: p.vy };
      sfx.play('Game/Jump');
    }
    this.wings = { on: true, until: performance.now() + (ld.time || 0) * 1000, speed: ((ld.x || 0) * PHYS.jump) / 1000 };
  }
  /**
   * Wings' art on `ent` while it glides: its special looping on them, turned as they face, and its Loop sound; off
   * when the glide stops.
   */
  async wingsArt(ent, gliding) {
    const st = (ent._wings ??= { on: false, fx: null, stop: null });
    if (st.on === gliding) return;
    st.on = gliding;
    if (!gliding) { st.fx = null; st.stop?.(); st.stop = null; return; }
    if (!st.stop) sfx.loop(`Skill/${pad(WINGS, 7)}/Loop`).then((stop) => { if (st.on && !st.stop) st.stop = stop; else stop?.(); });
    const node = Game.fxNode((await this.skills?.ensure(WINGS))?.special);
    if (!node || !st.on || st.fx) return;
    const anim = new Anim(node, true);
    await this.assets.preload(anim.frames);
    if (!st.on || st.fx) return;
    const entry = { anim, follow: ent, keep: () => {
      const ok = st.fx === entry && (ent === this.player || this.others.get(ent.id) === ent);
      if (!ok && st.fx === entry) { st.fx = null; st.on = false; st.stop?.(); st.stop = null; }
      return ok;
    } };
    st.fx = entry;
    this.fx.push(entry);
  }

  /** Heal: the party heal goes out (with the members it reaches), then its strike on the undead in its box. */
  /**
   * Whether you can pay for a skill, in the client's order: HP (Dragon Roar wants half of it at least), then MP, then
   * the item it uses up, by count. A refusal says what was short at most every 2s, and is silent in between.
   */
  /**
   * What a skill costs, as the client checks it before anything goes out (a shortfall says so, at most every 2s):
   * Dragon Roar needs half your most HP and costs its x% of it; MP is the mpCon, times Element Amplification's x% for
   * the spells it covers, nothing under Infinity, less Concentrate's % (rounded up from 0.01); then the HP (more than
   * the cost), the MP (at least), the mesos (Shadow Meso's more with Shadow Partner) and the item it takes.
   */
  skillCostOk(skillId, ld) {
    const short = (what) => {
      const now = performance.now();
      if (now - (this.costSaidAt ?? -Infinity) > 2000) { this.costSaidAt = now; this.hud.message(`You don't have enough ${what} to use this skill.`, CHAT_COLOR.error); }
      return false;
    };
    let hpCon = ld?.hpCon || 0;
    if (skillId === DRAGON_ROAR) {
      const max = this.maxHpShown();
      if (this.stats.hp < Math.trunc(max / 2)) return short('HP');
      hpCon = Math.trunc((max * (ld?.x || 0)) / 100);
    }
    const mp = this.skillMpCost(skillId, ld);
    if (hpCon && this.stats.hp <= hpCon) return short('HP');
    if (mp && this.stats.mp < mp) return short('MP');
    let mesos = ld?.moneyCon || 0;
    if (skillId === SHADOW_MESO && this.partner()) mesos += Math.trunc((mesos * (this.partner()?.y || 0)) / 100);
    if (mesos && this.meso < mesos) return short('mesos');
    if ((ld?.itemConNo || 0) > 0 && this.itemCount(ld.itemCon) < ld.itemConNo) return short(this.windows.itemName(ld.itemCon) || 'items');
    return true;
  }
  /** A skill's MP cost: see skillCostOk. */
  skillMpCost(skillId, ld) {
    const sb = this.skills, job = this.stats?.job || 0, now = Date.now();
    const amp = AMPLIFIED.has(skillId) && AMPLIFIERS.find((id) => { const req = Math.floor(id / 10000); return Math.floor(job / 10) === Math.floor(req / 10) && job % 10 >= req % 10 && sb.level(id); });
    let mp = Math.trunc(((ld?.mpCon || 0) * (amp ? Number(sb.levelData(amp)?.x) || 100 : 100)) / 100);
    const on = (k) => (this.buffs || []).find((b) => b[k] && b.until > now)?.[k];
    if (on('infinity')) mp = 0;
    const c = on('concentrate');
    if (c) mp = Math.trunc((100 - c) * mp * 0.01 + 0.99);
    return mp;
  }
  castHeal(id, lv) {
    if (this.player.ladder) return false;
    // the client checks the cast before anything goes out: nothing is sent or shown for one it refuses (in the air,
    // cooling down, or short of what it costs)
    const p = this.player;
    if (!p.fh && !AIR_SPELLS.has(id) && !this.map?.swimming(p.x, p.y)) return false;
    if (this.net && this.skills.cooling(id)) { this.notice('You may not use the skill yet.'); return false; }
    if (this.net && !this.skillCostOk(id, this.skills.levelData(id, lv))) return false;
    this.playSkillEffect(id, this.player);
    const mask = this.partyMask(id, lv);
    this.net?.partyMove(id, lv, mask);
    let members = 0;
    for (let v = mask; v; v &= v - 1) members++;
    return this.attack(id, 'magic', { heal: true, healMembers: members });
  }

  /**
   * The party members a skill reaches, one bit per party slot, the first slot highest: you always, the others alive in
   * its box (Resurrection: not you, only the dead in its box). 0x80 when you aren't in a party.
   */
  partyMask(id, lv) {
    const members = this.party?.members;
    if (!members) return 0x80;
    const p = this.player, r = this.skills.range(id, lv);
    const [x1, x2] = !r ? [0, -1] : p.facingRight ? [p.x - r.rb[0], p.x - r.lt[0]] : [p.x + r.lt[0], p.x + r.rb[0]];
    let mask = 0;
    for (let i = 0; i < 6; i++) {
      mask <<= 1;
      const m = members[i];
      if (!m) continue;
      const rp = this.others.get(m.id);
      const revive = id === RESURRECTION, inBox = rp && rp.x >= x1 && rp.x < x2 && rp.y >= p.y + r.lt[1] && rp.y < p.y + r.rb[1];
      if (m.id === p.id ? !revive : inBox && (rp.state === 'dead') === revive) mask |= 1;
    }
    return mask;
  }
  /** A skill held down (Hurricane, Rapid Fire, a charge): no sitting or standing up meanwhile. */
  holdingSkill() { return !!(this.keydown || this.charging); }

  /**
   * Teleport: up to `range` px in the held direction, only while standing on a floor and holding a direction (left
   * or right wins over up or down; left and right together, or up and down, are none; Reverse turns both round).
   * Floors are those running left to right on any layer, at their height there in whole pixels. Sideways it lands on
   * the nearer floor at or under the spot (within 80px) or at or over it (within 80px). Up it lands on the nearest
   * floor under the spot when a foothold lies between that floor and you (else it goes off where you stand). Down it
   * lands on the nearest floor over the spot, or when that is the one you stand on, the nearest under the spot within
   * the range again; with none, nothing happens. A monster that can't be passed by Teleport between you and the spot
   * stops it, and so does a map that forbids movement skills. It can be used again 600ms after it lands (3s after
   * Meteor Shower, Blizzard or Genesis), a wait it shares with the map's own portals. The move is recorded as a jump
   * to the new place (movement element 3), then the normal movement sync goes on; SPECIAL_MOVE charges the MP.
   */
  teleport(id, lv) {
    const p = this.player, fh = this.map.fh, inp = this.input;
    if (!p.fh) return false;               // only from the ground: not mid-jump, falling or on a ladder / rope
    if (performance.now() < (this.teleportLock || 0)) return false;
    if ((this.map.info?.fieldLimit || 0) & FIELD_NO_MOVEMENT_SKILLS) return false;
    const dist = this.skills.levelData(id, lv)?.range || 130;
    let dx = (inp.is('right') ? 1 : 0) - (inp.is('left') ? 1 : 0), dy = (inp.is('down') ? 1 : 0) - (inp.is('up') ? 1 : 0);
    if (this.hasDisease(REVERSE)) { dx = -dx; dy = -dy; }
    if (!dx && !dy) return false;          // only with a direction held: no MP spent, nothing happens
    const x = Math.round(p.x), y = Math.round(p.y);
    const floorsAt = (fx) => fh.floors.filter((f) => fx >= f.x1 && fx <= f.x2).map((f) => ({ f, y: f.y1 + Math.trunc(((f.y2 - f.y1) * (fx - f.x1)) / (f.x2 - f.x1)) }));
    // the nearest floor at or under `from` and over `to`; the nearest at or over `from` and under `to`
    const under = (fx, from, to2) => floorsAt(fx).filter((c) => c.y >= from && c.y < to2).sort((a, b) => a.y - b.y)[0] || null;
    const over = (fx, from, to2) => floorsAt(fx).filter((c) => c.y <= from && c.y > to2).sort((a, b) => b.y - a.y)[0] || null;
    let tx = x, to = null;
    if (dx) {
      tx = x + dx * dist;
      const below = under(tx, y, y + 80), above = over(tx, y, y - 80);
      to = below && (!above || below.y - y <= y - above.y) ? below : above;
      if (!to) return false;
    } else if (dy < 0) {
      // (a floor with nothing between it and you is the one you stand on, or one you'd go up through: you stay)
      to = under(x, y - dist, Infinity);
      if (!to) return false;
      if (to.y !== y && !this.shotBlocked(x, to.y - 1, x, y - 1)) to = { f: p.fh, y };
    } else {
      to = over(x, y + dist, -Infinity);
      if (!to || to.f === p.fh) to = under(x, y + dist, y + 2 * dist);
      if (!to) return false;
    }
    // the way there: sideways from 65px up down to the held up / down direction's reach, up or down 40px wide
    const [x1, x2] = dx ? [Math.min(p.x, tx), Math.max(p.x, tx)] : [p.x - 20, p.x + 20];
    const reach = p.y + dist * dy, top = (dx ? p.y : Math.min(p.y, reach)) - 65, bottom = dx ? reach : Math.max(p.y, reach);
    const blocked = bottom > top && this.map.life.filter((m) => m.kind === 'Mob' && m.alive && !m.dying).filter((m) => {
      const h = m.hitBox(true);
      return h.right > x1 && h.left < x2 && h.bottom > top && h.top < bottom;
    }).slice(0, 15).some((m) => m.src.info?.cantPassByTeleport);
    if (blocked) return false;
    if (!this.canExclusive(300)) return false;   // its request waits its turn, as a buff's does
    // the skill has no art of its own: BasicEff Teleport plays once, where you arrive
    this.teleportLock = performance.now() + TELEPORT_DELAY;
    const fromFh = p.fh?.id || 0, stance = this.currentStance();
    p.x = tx; p.y = to.y; p.fh = to.f; p.vx = 0; p.vy = 0; p.ladder = null;
    // for those watching, as the client records it: a teleport (4) where you were, a tick there, then a jump (3) to
    // where you arrive, no floor and no speed, so they snap there rather than glide (a portal within the map records
    // it the same way); the steps after it carry the floor you stand on
    this.moveBuf.push({ cmd: 4, x, y, fh: fromFh, stance, duration: 0 }, { cmd: 0, x, y, vx: 0, vy: 0, fh: fromFh, stance, duration: 30 });
    this.moveBuf.push({ cmd: 3, x: Math.round(p.x), y: Math.round(p.y), fh: 0, stance, duration: 0 });
    this.moveTotal += 30;
    this.movePos = { x: p.x, y: p.y };
    if (this.skills.node(id)?.effect) this.playSkillEffect(id, p, true); else this.playTeleportEffect(p.x, p.y);   // (a made one with art of its own)
    sfx.play(`Skill/${pad(id, 7)}/Use`);
    this.net?.specialMove(id, lv, null);
    if (this.net) this.lockExclusive();   // until the server's answer
    return true;
  }
  /**
   * Flash Jump: once per jump, in the air on the way up, not mid-attack nor on a map that forbids movement skills.
   * Throws you forward (350 + 40 a 4 levels) and up (250 + 20 a 4 levels), like a knock-back's push.
   */
  flashJump(id, lv) {
    const p = this.player, ld = this.skills.levelData(id, lv);
    if (!this.skillKeyPressed || p.fh || p.ladder || p.attack || this.fjUsed) return false;
    if ((p.vy || 0) > 0 && !this.map.swimming(p.x, p.y)) return false;   // falling, except in water
    if ((this.map?.info?.fieldLimit || 0) & 2) { this.notice('You cannot use that skill on this map.'); return false; }
    if (this.net && !this.skillCostOk(id, ld)) return false;
    if (!this.canExclusive(300)) return false;   // its request waits its turn, as a buff's does
    const n = Math.floor(lv / 4), dir = p.facingRight ? 1 : -1;
    const impact = (v, k) => (k > 0 ? (v < k ? Math.min(v + k, k) : v) : (v > k ? Math.max(v + k, k) : v));
    const before = { vx: p.vx || 0, vy: p.vy || 0, stance: this.currentStance() };
    p.vx = impact(p.vx || 0, dir * (350 + 40 * n)); p.vy = impact(p.vy || 0, -(250 + 20 * n));
    this.moveEvent = { kind: 'flash', before, vx: p.vx, vy: p.vy };
    this.fjUsed = true;
    this.playSkillEffect(id, p);
    if (!this.skills.node(id)?.effect) this.playBasicEff(id === FLASH_JUMPS_NW ? 'Flying1' : 'Flying', p.x, p.y, p.facingRight);
    this.net?.specialMove(id, lv, null);
    if (this.net) this.lockExclusive();   // until the server's answer
    return true;
  }
  /**
   * Soul Rush: a Flash Jump at twice its level, but from the floor: not on a map that forbids movement skills, nor on
   * a ladder or rope, mid-attack or straight after a Flash Jump. Thrown forward 350 + 40 and up 250 + 20 for every 4
   * of that, with BasicEff's SoulRush where you were; 1.5s before the next.
   */
  soulRush(id, lv) {
    const p = this.player;
    if (!this.skillKeyPressed) return false;
    if ((this.map?.info?.fieldLimit || 0) & 2) { this.notice('You cannot use that skill on this map.'); return false; }
    if (!p.fh || p.ladder || p.attack || this.fjUsed) return false;
    if (this.net && !this.skillCostOk(id, this.skills.levelData(id, lv))) return false;
    if (!this.canExclusive(300)) return false;   // its request waits its turn, as a buff's does
    this.net?.specialMove(id, lv, null);
    if (this.net) this.lockExclusive();   // until the server's answer
    this.fjUsed = true;
    const n = Math.floor((lv * 2) / 4), dir = p.facingRight ? 1 : -1;
    const impact = (v, k) => (k > 0 ? (v < k ? Math.min(v + k, k) : v) : (v > k ? Math.max(v + k, k) : v));
    const before = { vx: p.vx || 0, vy: p.vy || 0, stance: this.currentStance() };
    p.y = Math.floor(p.y - 1); p.fh = null;
    p.vx = impact(p.vx || 0, dir * (350 + 40 * n)); p.vy = impact(p.vy || 0, -(250 + 20 * n));
    this.moveEvent = { kind: 'flash', before, vx: p.vx, vy: p.vy };
    this.playBasicEff('SoulRush', p.x, p.y, p.facingRight);
    this.reuseAt = { ...this.reuseAt, [id]: performance.now() + SOUL_RUSH_REUSE };
    return true;
  }
  /**
   * Combat Step: from the floor, not on a map that forbids movement skills (silently), nor standing in a spring portal
   * (types 12, 13). Pushed the way you face at its x (650 at level 1): the push lifts you 1px off the floor with that
   * speed across and none up, so you land again at once - and landing stops you; 1s before the next.
   */
  combatStep(id, lv) {
    const p = this.player, map = this.map, ld = this.skills.levelData(id, lv);
    if ((map?.info?.fieldLimit || 0) & 2) return false;
    if (!p.fh || p.ladder || p.attack) return false;
    const tp = map.touchPortalAt(p.x, p.y);
    if (tp && (tp.pt === 12 || tp.pt === 13)) return false;
    if (this.net && !this.skillCostOk(id, ld)) return false;
    if (!this.canExclusive(300)) return false;   // its request waits its turn, as a buff's does
    this.net?.specialMove(id, lv, null);
    if (this.net) this.lockExclusive();   // until the server's answer
    const k = (p.facingRight ? 1 : -1) * (ld?.x || 0), v = p.vx || 0;
    p.fh = null; p.y = Math.floor(p.y - 1); p.vy = 0;
    p.vx = k > 0 ? (v < k ? Math.min(v + k, k) : v) : (v > k ? Math.max(v + k, k) : v);
    const action = this.skills.action(id);
    if (action && this.look.has(action)) { p.attack = action; p.frame = 0; p.frameT = 0; p.action = action; p.attackScale = this.poseScale(id, action, 1); this.freeMove = this.moveFrom(id, action, p.attackScale); }
    this.playSkillEffect(id, p);
    this.reuseAt = { ...this.reuseAt, [id]: performance.now() + COMBAT_STEP_REUSE };
    return true;
  }
  /**
   * Chakra: only at 49% HP or less. It winds up in its prepare pose (others are told), blows doing x% meanwhile, and
   * goes off when the pose ends.
   */
  castChakra(id, lv) {
    const p = this.player, ld = this.skills.levelData(id, lv);
    if (!this.skillKeyPressed || p.attack || this.chakra || p.ladder) return false;
    if (((this.stats?.hp || 0) * 100) / Math.max(1, this.maxHpShown()) > 49) return false;
    if (this.net && !this.skillCostOk(id, ld)) return false;
    if (!this.canExclusive(300)) return false;   // the wind-up waits its turn, as a charge's start does
    const action = this.skills.node(id)?.prepare?.action, pose = action && this.look.has(action) ? action : 'alert';
    p.attack = pose; p.action = pose; p.frame = 0; p.frameT = 0; p.attackScale = this.attackScale(); this.freeMove = null;
    this.chakra = { x: ld?.x || 100 };
    this.catchBreath();
    this.net?.skillEffect(id, lv, this.actionId(pose), !p.facingRight, this.attackSpeed());
    this.alertUntil = performance.now() + ALERT_MS;   // (a skill being prepared leaves you ready for 5s)
    this.playSkillEffect(id, p, false, 'prepare', p.attackScale);
    this.after(this.frameTime(pose, this.look.frameCount(pose)) * p.attackScale, () => {
      this.chakra = null;
      if (this.dead || !this.canExclusive(300)) return;
      const own = this.skills.action(id);
      if (own && this.look.has(own)) { p.attack = own; p.frame = 0; p.frameT = 0; p.action = own; p.attackScale = this.poseScale(id, own, 1); this.freeMove = this.moveFrom(id, own, p.attackScale); }
      this.playSkillEffect(id, p);
      this.net?.specialMove(id, lv, null);
      if (this.net) this.lockExclusive();   // until the server's answer
    });
    return true;
  }

  /**
   * Combo Attack's % on every blow while it is on, by the orbs held (its buff value less 1): with one orb the skill's
   * damage (Advanced Combo's once Combo Attack is maxed), then a little more for each orb up to five, by skill level,
   * and +24 to +40 from six to ten. Panic and Coma climb faster.
   */
  /** The White Knight / Paladin / Dawn Warrior charge on you: { id, ld, elem } or null. */
  activeCharge() {
    const now = Date.now(), b = (this.buffs || []).find((x) => CHARGES[x.source] && x.until > now);
    return b ? { id: b.source, ld: this.skills.levelData(b.source) || {}, elem: CHARGES[b.source] } : null;
  }
  /**
   * The charge number of the weapon charge `ent` has on (CHARGE_ART: Snow Charge too), for a close-range swing's trail
   * (Character/Afterimage/<name>/charge/<n>); 0 with none.
   */
  chargeTrailOf(ent) {
    if (ent !== this.player) return CHARGE_ART[ent?.weaponCharge] || 0;
    const now = Date.now(), b = (this.buffs || []).find((x) => CHARGE_ART[x.source] && x.until > now);
    return b ? CHARGE_ART[b.source] : 0;
  }
  /** Charged Blow's or Blast's art (CHARGE_ART) for the charge `ent` has on; null for any other skill. */
  chargeLook(id, ent) {
    if (!CHARGE_LOOKS.has(id)) return null;
    return CHARGE_ART[ent === this.player ? this.activeCharge()?.id : ent?.weaponCharge] ?? 0;
  }
  /** Combo Attack's value while it is on: 1 + the orbs held (0 when it is off). */
  comboValue() { const now = Date.now(); return (this.buffs || []).find((b) => b.combo && b.until > now)?.combo || 0; }
  /**
   * The orbs of whoever holds `value` (1 + orbs) round a point 40px over their feet, and under them the ring: Combo
   * Attack's state/0 with 1 to 5 orbs, Advanced Combo's with 6 or more, turning the other way, a turn a second. Only
   * the orb just gained comes in (one already held when you first see them shows as it is); none in somersault,
   * octopus, tripleSwing or fullSwingTriple.
   */
  /** Combo Attack's and Advanced Combo's state art (the rings, state/0, and the orbs), fetched once. */
  loadOrbArt() {
    if (this.orbArt) return;
    this.orbArt = 'loading';
    Promise.all([this.assets.json('Skill/111.img'), this.assets.json('Skill/112.img')]).then(async ([a, b]) => {
      const art = [a?.skill?.['1111002']?.state, b?.skill?.['1120003']?.state];
      await this.assets.preload(art.flatMap((st) => [0, 1, 2, 3, 4, 5].map((k) => st?.[k]).filter(Boolean)));
      this.orbArt = art;
    });
  }
  drawCombo(ctx, ent, sx, sy, value) {
    const orbs = Math.min(10, Math.max(0, value - 1)), now = performance.now();
    const first = !ent._orbs, seen = ent._orbs || (ent._orbs = { n: orbs, born: [], v: value });
    if (!first && orbs > seen.n) seen.born[orbs] = now;
    // Combo Attack at no orbs (1: cast, or its orbs spent by Panic or Coma): its two rings and all ten orbs flash up
    // where they would be and fade out, each over 200ms and 60ms more for each of the next five (ring, ring, orb 1 ...
    // orb 10: 200, 260 ... 500)
    if (!first && seen.v !== 1 && value === 1) seen.flash = now;
    seen.n = orbs; seen.v = value;
    const flashing = value > 0 && seen.flash !== undefined && now - seen.flash < 500;
    // the rings' and orbs' art is fetched as soon as someone who may hold orbs is about (a Fighter, Crusader or Hero,
    // a Dawn Warrior from the second job), so the flash of the first cast is all there
    const job = ent === this.player ? this.stats?.job : ent.job, comboJob = Math.floor((job || 0) / 10) === 11 || Math.floor((job || 0) / 10) === 111;
    if (!this.orbArt && (value > 0 || comboJob)) this.loadOrbArt();
    if (!orbs && !flashing) return;
    if (ORB_HIDDEN_POSES.has(ent === this.player ? this.player.action : ent.action)) return;
    if (!Array.isArray(this.orbArt)) return;
    const turn = (-2 * Math.PI * (now % ORB_TURN_MS)) / ORB_TURN_MS, cx = sx, cy = sy - 40;
    if (flashing) {
      const age = now - seen.flash;
      for (let k = 0; k < 12; k++) {
        const a = 1 - age / (200 + (k % 6) * 60);
        if (a <= 0) continue;
        const i = k - 1, node = k < 2 ? this.orbArt[k]?.[0] : this.orbArt[i < 6 ? 0 : 1]?.[Math.floor((i + 1) / 2)], img = node && this.assets.ready(node);
        if (!img) continue;
        const o = node.origin || [0, 0], ang = (i * 2 * Math.PI) / 5 + turn;
        ctx.save();
        ctx.globalAlpha = a;
        if (k < 2) { ctx.translate(Math.round(cx), Math.round(cy)); ctx.rotate((2 * Math.PI * (now % 1000)) / 1000); }
        else ctx.translate(Math.round(cx + Math.cos(ang) * ORB_RADIUS), Math.round(cy + Math.sin(ang) * ORB_RADIUS));
        this.assets.draw(ctx, node, -o[0], -o[1]);
        ctx.restore();
      }
    }
    if (!orbs) return;
    const ring = this.orbArt[orbs <= 5 ? 0 : 1]?.[0], rimg = ring && this.assets.ready(ring);
    if (rimg) {
      const o = ring.origin || [0, 0];
      ctx.save(); ctx.translate(Math.round(cx), Math.round(cy)); ctx.rotate((2 * Math.PI * (now % 1000)) / 1000); this.assets.draw(ctx, ring, -o[0], -o[1]); ctx.restore();
    }
    for (let i = Math.max(1, orbs - 4); i <= orbs; i++) {
      const node = this.orbArt[i < 6 ? 0 : 1]?.[Math.floor((i + 1) / 2)], img = node && this.assets.ready(node);
      if (!img) continue;
      const k = Math.min(1, (now - (seen.born[i] || 0)) / (node.delay || 300));
      const a = ((node.a0 ?? 255) + ((node.a1 ?? 255) - (node.a0 ?? 255)) * k) / 255;
      const z = ((node.z0 ?? 100) + ((node.z1 ?? 100) - (node.z0 ?? 100)) * k) / 100;
      const ang = (i * 2 * Math.PI) / 5 + turn, o = node.origin || [0, 0];
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(Math.round(cx + Math.cos(ang) * ORB_RADIUS), Math.round(cy + Math.sin(ang) * ORB_RADIUS));
      ctx.scale(z, z);
      this.assets.draw(ctx, node, -o[0], -o[1]);
      ctx.restore();
    }
  }
  comboPercent(skillId) {
    const now = Date.now(), held = (this.buffs || []).find((b) => b.combo && b.until > now)?.combo;
    if (!held) return 0;
    const orbs = held - 1, cygnus = Math.floor((this.stats?.job || 0) / 1000) === 1, sb = this.skills;
    const [combo, adv] = cygnus ? [11111001, 11110005] : [1111002, 1120003];
    const lvC = sb.level(combo), lvA = sb.level(adv);
    if (!lvC || orbs < 0) return 0;
    const [id, lv] = lvC === (cygnus ? 20 : 30) && lvA > 0 ? [adv, lvA] : [combo, lvC];
    const dmg = sb.levelData(id, lv)?.damage || 0;
    const steps = FINISHERS.has(skillId) ? [[24, 6], [64, 16], [120, 30], [184, 46], 250, 270, 290, 305, 320] : [[5, 0], [10, 0], [15, 0], [20, 0], 24, 28, 32, 36, 40];
    if (orbs < 1 || orbs > 10) return 100;
    if (orbs === 1) return dmg;
    const st = steps[orbs - 2];
    return Array.isArray(st) ? Math.trunc((lv * st[0] - st[0]) / 29) + st[1] + dmg : dmg + st;
  }
  drawKeyGauge(ctx, cam) {
    const c = this.charging || this.keydown;
    if (!c || !GAUGED.has(c.id) || this.dead) return;
    if (!this.basicUi) {
      if (!this.basicUiLoading) {
        this.basicUiLoading = this.assets.json('UI/Basic.img').then(async (ui) => {
          const parts = ['KeyDownBar', 'KeyDownBar1'].flatMap((k) => Object.values(ui?.[k] || {}));
          await this.assets.preload(parts);
          this.basicUi = ui;
        });
      }
      return;
    }
    const art = this.basicUi[GAUGE1.has(c.id) ? 'KeyDownBar1' : 'KeyDownBar'];
    const img = (n) => n && this.assets.image(n), bar = img(art?.bar), gauge = img(art?.gauge), grad = img(art?.graduation);
    const p = this.player, x = snapPx(p.x - 36 - cam.x), y = snapPx(p.y - 100 - cam.y);
    const v = Math.min(69, Math.floor((c.t * 1000) / 15) + 2);
    if (bar) ctx.drawImage(bar, x, y);
    if (gauge && v >= 2) ctx.drawImage(gauge, x + 2, y + 2, v - 1, gauge.height);
    if (grad) ctx.drawImage(grad, x, y);
  }
  /** The job a beginner skill is numbered from: 0, 1000 (Noblesse), 2000 (Legend) or 2001 (Evan). */
  jobSkillBase() {
    return beginnerOf(this.stats?.job || 0);
  }
  /**
   * SHOW_COMBO: the Aran combo count, drawn at the top right from Effect/BasicEff.img/Combo/<tier> (tier 0 under 30,
   * 1 from 30, 2 from 100, 3 from 200): its digits right to left from x 750, 23px apart, at y 169 and 165 by turns
   * (the last digit at 169), and its Combo label at (750, 180). They fade out over 3s; below tier 3 they hop as the
   * count changes (the digits above the lowest non-zero one 4px, the rest 10px, down by 50ms and back by 300ms).
   * At exactly 30, 100 and 200 the ComboCommand/<tier> keys of the combo skills you have (Smash / Drain, Fenrir /
   * Drain, Tempest / Barrier) appear at (800, 215), the second 35px lower, until the combo ends.
   */
  setAranCombo(n) {
    const now = performance.now();
    this.aranCombo = n; this.aranComboAt = now;
    const C = this.vfx?.E?.Combo, cmd = this.vfx?.E?.ComboCommand;
    if (n < 1 || !C) { this.comboArt = null; return; }
    const tier = n >= 200 ? 3 : n >= 100 ? 2 : n >= 30 ? 1 : 0, art = C[tier];
    const digits = [];
    let first = -1;
    for (let v = n, i = 0; i < 5; i++) { const d = v % 10; digits.push(d); if (first < 0 && d > 0) first = i; v = Math.trunc(v / 10); if (!v) break; }
    const parts = digits.map((d, i) => ({ anim: new Anim(art?.[d]), x: 750 - 23 * i, y: i % 2 !== digits.length % 2 ? 165 : 169, hop: i > first ? 4 : 10 }));
    parts.push({ anim: new Anim(art?.Combo), x: 750, y: 180, hop: 0 });
    this.comboArt = { parts, t0: now, hops: tier < 3 };
    this.assets.preload(parts.flatMap((p) => p.anim.frames));
    const pair = { 30: [21100004, 21100005], 100: [21110004, 21100005], 200: [21120006, 21120007] }[n];
    if (pair && cmd?.[tier]) {
      const has = (id) => (this.skills?.levels?.[id]?.level || 0) > 0;
      this.comboCommands = [];
      if (has(pair[0])) this.comboCommands.push({ anim: new Anim(cmd[tier][0]), x: 800, y: 215 });
      if (has(pair[1])) this.comboCommands.push({ anim: new Anim(cmd[tier][1]), x: 800, y: 215 + (this.comboCommands.length ? 35 : 0) });
      this.assets.preload(this.comboCommands.flatMap((p) => p.anim.frames));
    }
  }
  /** The Aran's combo spent (a combo skill gone off: the server's count goes to 0 with it): the count and the guide go. */
  clearAranCombo() { this.aranCombo = 0; this.comboArt = null; this.comboCommands = []; }
  /** 3s after the last count, an Aran's combo ends: back to 0 and CANCEL_BUFF for Combo Ability (the tutorial's at 2000). */
  updateAranCombo(dt) {
    for (const p of [...(this.comboArt?.parts || []), ...(this.comboCommands || [])]) p.anim.update(dt * 1000);
    if (!(this.aranCombo > 0) || performance.now() - (this.aranComboAt ?? 0) <= 3000) return;
    const skill = (this.stats?.job || 0) === 2000 ? 20000017 : 21000000;
    if (!((this.skills?.levels?.[skill]?.level || 0) > 0)) return;
    this.aranCombo = 0; this.comboArt = null; this.comboCommands = [];
    this.net?.cancelBuff(skill);
  }
  drawAranCombo(ctx) {
    const art = this.comboArt, now = performance.now(), ox = UI_W - 800;   // placed from the right edge
    const draw = (p, alpha, dy) => {
      const n = p.anim.node, img = n && this.assets.image(n);
      if (!img || alpha <= 0) return;
      const o = n.origin || [0, 0];
      ctx.save(); ctx.globalAlpha = alpha * p.anim.alpha;
      ctx.drawImage(img, Math.round(p.x + ox - o[0]), Math.round(p.y - o[1] + dy));
      ctx.restore();
    };
    if (art) {
      const t = now - art.t0, alpha = Math.max(0, 1 - t / 3000);
      for (const p of art.parts) {
        const h = art.hops && p.hop ? (t < 50 ? (p.hop * t) / 50 : t < 300 ? p.hop * (1 - (t - 50) / 250) : 0) : 0;
        draw(p, alpha, h);
      }
    }
    for (const p of this.comboCommands || []) draw(p, 1, 0);
  }
  /**
   * An Aran's hit that did damage, with a polearm (weapon type 44) and Combo Ability learned (the tutorial's combo
   * skill for a job 2000 beginner), counts toward the combo: ARAN_COMBO_COUNTER.
   */
  aranComboHit(damage) {
    if (!(damage > 0) || Math.floor(this.weaponId() / 10000) % 100 !== 44) return;
    const skill = (this.stats?.job || 0) === 2000 ? 20000017 : 21000000;
    if (this.skills?.levels?.[skill]?.level > 0) this.net?.aranComboCounter();
  }
}
