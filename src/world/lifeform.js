/**
 * A monster or NPC on the map (Life): its paths and movement, hits and pulls, AI, statuses, and drawing.
 */
import { isCanvas, frames } from '../data/assets.js';
import { Footholds, PHYS, swimVelocity, groundVelocity } from './physics.js';
import { snapPx, PIXEL_SCALE } from '../render/view.js';
import { roundTo, pathKeys, hermite } from './movepath.js';
import { Anim } from './anim.js';
import { nameTag } from '../render/nametags.js';

// MonsterStatus bits (second mask) that hold a monster still
const MOB_SPEED = 0x40, MOB_STUN = 0x80, MOB_FREEZE = 0x100, MOB_WEB = 0x20000;
const MOB_DOOM_BIT = 0x10000;   // Doom (second mask): it is the Blue Snail, which has no attacks
/** Whether two boxes share some area, as IntersectRect takes it (an empty or turned-over box shares none). */
export function boxesMeet(a, b) { return Math.max(a.left, b.left) < Math.min(a.right, b.right) && Math.max(a.top, b.top) < Math.min(a.bottom, b.bottom); }
/**
 * An area attack's spots chosen, as the client draws them: `most` numbers from start .. start + count - 1 at random,
 * none twice within a round of `count` (more rounds when most is larger).
 */
function areaPicks(start, count, most) {
  const out = [];
  for (let left = most; left > 0;) {
    const take = Math.min(left, count), pool = [];
    for (let i = 0; i < count; i++) pool.push(start + i);
    for (let i = 0; i < take; i++) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    left -= take;
    if (!count) break;
  }
  return out;
}
/**
 * Whether a shot's reach from (sx, sy) out to ex meets a body, as the client tests it: 20px slices outward, each a
 * quarter of its distance from the start tall up and down (and 1 more below), the first one 1px high.
 */
function wedgeMeets(sx, ex, sy, body) {
  let x = sx, d = 0;
  for (;;) {
    if (sx <= ex ? !(x < ex) : !(ex < x)) return false;
    let s, h;
    if (sx <= ex) { h = Math.trunc((x - sx) / 4); s = { left: x, right: Math.min(x + 20, ex) }; x += 20; }
    else { h = Math.trunc(d / 4); s = { left: Math.max(x - 20, ex), right: x }; x -= 20; d += 20; }
    s.top = sy - h; s.bottom = sy + h + 1;
    if (boxesMeet(s, body)) return true;
  }
}
/**
 * The colour a status tints its monster with (its picture's colours multiplied by it), by the skill that put it on:
 * poison green for Poison Breath, Poison Mist and the Fire/Poison Element Composition; grey for Paralyze; red for Fire
 * Demon and Flamethrower; blue for Ice Demon; ice blue for the freezing skills (the White Knight's ice charges,
 * Elquines, Cold Beam, Ice Strike, the Ice/Lightning Element Composition, Blizzard, the Sniper's Blizzard, Frostprey,
 * Ice Splitter, Snow Charge, Combo Tempest, Ice Breath). null for any other.
 */
function statusTint(skillId) {
  switch (skillId) {
    case 2101005: case 2111003: case 2111006: return '#5b8f3b';
    case 2121006: return '#999999';
    case 2121003: case 5211004: return '#ffa0a0';
    case 2221003: return '#00c0ff';
    case 1211005: case 1211006: case 2121005: case 2201004: case 2211002: case 2211006: case 2221007: case 3211003:
    case 3221005: case 5211005: case 21111005: case 21120006: case 22121000: return '#a9ddfe';
    default: return null;
  }
}
let tintCanvas = null;
/** drawImage of a sprite with its colours multiplied by `color` (its transparency kept). */
function drawTinted(ctx, img, sx, sy, w, h, dx, dy, color) {
  tintCanvas ??= document.createElement('canvas');
  const c = tintCanvas;
  if (c.width < w) c.width = w;
  if (c.height < h) c.height = h;
  const t = c.getContext('2d');
  t.globalCompositeOperation = 'copy';
  t.drawImage(img, sx, sy, w, h, 0, 0, w, h);
  t.globalCompositeOperation = 'multiply';
  t.fillStyle = color;
  t.fillRect(0, 0, w, h);
  t.globalCompositeOperation = 'destination-in';
  t.drawImage(img, sx, sy, w, h, 0, 0, w, h);
  ctx.drawImage(c, 0, 0, w, h, dx, dy, w, h);
}
/**
 * Looping status art with `repeat` (not icons: Weapon / Magic Immunity) shows one at a time: every monster update
 * (one per 30ms tick) of a monster that has some counts on a counter all monsters share, and on each 22nd that
 * monster moves on to its next one. A status of that kind coming or going sets the counter to 1 and moves on at once.
 */
const STATUS_TURN = { n: 0, every: 22, tick: 30 };
/** What a planned path's stand-in leaves behind for the path to play out rather than taking over. */
const PLAYED = new Set(['x', 'y', 'fh', 'state', 'facingRight', 'prevX', 'prevY', 'setState']);
/** The controller of a monster that doesn't fly works in steps of 90ms: its AI decides, then it moves 90ms. */
const MOB_STEP = 90;
const rnd = (n) => Math.floor(Math.random() * n);
/** A monster AI wait: `base` + up to `spread` ms, as a count of its 90ms steps. */
const aiSteps = (base, spread) => Math.floor((base + rnd(spread)) / MOB_STEP);
/** Its speed as a path point gives it (whole px/s, cut toward zero): along its floor on the ground, as it is in the air. */
function pathSpeed(s) {
  const f = s.fh, v = s.vx || 0;
  return [Math.trunc(v), Math.trunc(f ? (f.x2 > f.x1 ? (v * (f.y2 - f.y1)) / (f.x2 - f.x1) : 0) : s.vy || 0)];
}
/**
 * A step of a planned path, `ms` long, as the client records it: where it ends (whole pixels, cut toward zero) with
 * the speed it has then, merged into the point before while its floor, pose and the signs of its speeds stay the
 * same (so setting off goes with the walking after it, and stopping with the standing). A floor it walked onto during
 * the step (`s.crossings`, from walkOn) ends a point there: at that floor's end, after the part of the step it took
 * to get there.
 */
/** Skills whose blow makes even a monster that can't move take its hit pose: Homing Beacon, Bullseye, Killer Wings. */
const POSE_ONLY_HITS = new Set([5211006, 5220011, 22151002]);

function recordStep(moves, s, stance, ms) {
  const put = (x, y, vx, vy, fh, st, dur) => {
    const last = moves[moves.length - 1];
    if (last && last.cmd === 0 && last.fh === fh && last.stance === st && Math.sign(last.vx) === Math.sign(vx) && Math.sign(last.vy) === Math.sign(vy)) {
      Object.assign(last, { x, y, vx, vy }); last.duration += dur;
    } else moves.push({ cmd: 0, x, y, vx, vy, fh, stance: st, duration: dur });
  };
  let used = 0;
  for (const c of s.crossings || []) { put(c.x, c.y, c.vx, c.vy, c.fh, c.stance ?? stance, c.ms - used); used = c.ms; }
  s.crossings = null;
  const [vx, vy] = pathSpeed(s);
  put(Math.trunc(s.x), Math.trunc(s.y), vx, vy, s.fh?.id || 0, stance, ms - used);
}
/** A random number below 50, as the client draws them for NPCs. */
const npcRoll = () => Math.floor(Math.random() * 50);

/** NPC or monster placed by the map's `life` list. */
export class Life {
  constructor(kind, spawn, src, name, fh, footholds) {
    this.kind = kind; this.spawn = spawn; this.src = src; this.name = name;
    this.footholds = footholds;
    this.x = spawn.x; this.y = fh ? Footholds.yAt(fh, spawn.x) : spawn.cy; this.fh = fh;
    this.zMass = fh?.zMass;   // the group of the floor it last stood on: its walls stop it in the air (Footholds.meets)
    this.facingRight = !!spawn.f;   // f=1 mirrors the art, for NPCs and monsters alike
    this.maxHp = src.info?.maxHP || 1; this.hp = this.maxHp;
    const info = src.info || {};
    this.speed = Math.max(0, (info.speed ?? 0) + 100) * 0.78;   // an NPC's walk
    // a monster's speed, flySpeed and chaseSpeed each count from 100 (held to 0-140); see walkSpeed
    const stat = (v) => Math.max(0, Math.min(140, (v ?? 0) + 100));
    this.speedStat = stat(info.speed); this.flySpeedStat = stat(info.flySpeed); this.chaseSpeedStat = stat(info.chaseSpeed);
    // how it moves: it flies (with a fly animation, whatever else it has), walks and jumps (jump and move), walks, or
    // stays where it is
    this.flying = kind === 'Mob' && !!src.fly;
    this.canJump = kind === 'Mob' && !this.flying && !!src.jump && !!src.move;
    this.canMove = kind === 'Mob' && (this.flying || !!src.move);
    this.dir = 0;             // which way it is walking: -1, 0 (standing) or 1
    this.anims = {};
    for (const k of ['stand', 'move', 'chase', 'jump', 'hit1', 'die1', 'fly', 'regen']) if (src[k]) this.anims[k] = new Anim(src[k], !['die1', 'hit1', 'regen'].includes(k));
    // an NPC's other actions (say, eye...) play now and then; `special` ones are left to scripts
    this.actions = kind === 'Npc' ? Object.keys(src).filter((k) => !['info', 'stand', 'move'].includes(k) && !src[k]?.special && frames(src[k]).some(isCanvas)) : [];
    for (const k of this.actions) this.anims[k] = new Anim(src[k], false);
    if (kind === 'Npc') {
      // its speed stat is speed + 70 (capped at 140) percent of the walk speed; only one with a move animation wanders
      this.speed = Math.max(10, Math.min(140, (info.speed ?? 0) + 70)) * PHYS.walk / 100;
      this.walks = !!src.move;   // it walks within rx0-rx1 (in place when they are the same)
      this.picks = []; this.actT = 3 + Math.random() * 6; this.moveT = 0; this.dir = 0;
    }
    if (kind === 'Npc') for (const a of Object.values(this.anims)) a.defaultDelay = 180;   // the client's NPC frame default
    // its attacks (attack1, attack2...): a reach box (type 0), a start point and radius (1, a shot; 2, a ball), or
    // a row of spots that erupt after a warning (3 on the ground, 4 at a set height - the bosses' area attacks)
    this.attacks = [];
    for (let n = 1; kind === 'Mob' && src[`attack${n}`]; n++) {
      const node = src[`attack${n}`], info = node.info || {}, type = Number(info.type ?? 0);
      this.anims[`attack${n}`] = new Anim(node, false);
      if (type <= 4 && info.range) this.attacks.push({ n, index: n - 1, info, type });
    }
    this.attackT = 1 + Math.random() * 2;
    this.lands = [];   // what its attacks have still to strike (registerAttack)
    // its skills (info/skill: skill, level, which skillN animation, effectAfter); the server offers one at a time
    this.mobSkills = Object.values(src.info?.skill || {}).filter((s) => s?.skill);
    for (let n = 1; kind === 'Mob' && src[`skill${n}`]; n++) this.anims[`skill${n}`] = new Anim(src[`skill${n}`], false);
    if (kind === 'Mob' && src.skill16) this.anims.skill16 = new Anim(src.skill16, false);   // (its coming back after being disabled)
    this.nextSkill = null;
    // statuses on it (MonsterStatus masks) and, per skill that caused them, that skill's mob art and icon
    this.status = { first: 0, second: 0 };
    this.statusArt = new Map();
    this.state = this.anims.stand ? 'stand' : this.anims.fly ? 'fly' : Object.keys(this.anims)[0];
    // its AI: the way it means to go (aiDir) and how many 90ms steps until it decides again (aiT); `dir` is the way
    // it is pushed now, which its edges can turn round without its AI changing its mind
    this.aiDir = 0; this.aiT = 0;
    this.jumpKey = false; this.jumpAsked = false; this.jumpY = 0;
    // the group of the floor it was placed on: a monster that jumps keeps to it and the group it is on. The server names
    // that floor, since one met later can be mid-jump or on another (without a name: the floor it is met on)
    this.homeZ = (footholds.get(spawn.homeFh) ?? fh)?.zMass ?? 0;
    this.aggro = null;        // the character it chases once hit (or told to by the server); see chase()
    this.chaseT = 0;
    this.vx = 0; this.vy = 0;
    this.respawnTimer = 0;
    // network state: oid set for server-spawned life; `controlled` = we run its AI and report moves
    this.oid = spawn.oid ?? null;
    this.controlled = false;
    this.path = null;       // the path being played (its keys still to come), see playPath
    this.pb = null;         // the playback's state between ticks
    this.removed = false;
  }

  get online() { return this.oid !== null; }

  /**
   * A path from its controller (MOVE_MONSTER), queued after whatever is still to play; one with an action (an attack,
   * a skill) starts afresh from where it is shown now. As the client reads it, an element with no place of its own
   * (a blow, a jump) is where the one before it in the packet ended, the first such at the packet's start point: so a
   * blow's slide starts where its controller was struck, even when what was still queued here ended elsewhere.
   */
  applyMovement(start, moves, act = -1) {
    if (act >= 0) this.cutToLanding();
    const q = this.path?.q, last = q?.[q.length - 1];
    this.queueKeys(pathKeys(moves, start || last || this.pb?.cur || { x: this.x, y: this.y }));
  }
  /** Our own plan, queued for playing the same way (its first jump or blow element keeps where it is now). */
  queueOwn(moves) { this.queueKeys(pathKeys(moves, this.pb?.cur || { x: this.x, y: this.y })); }
  /**
   * Keys go after what is queued. Under 1100ms queued it plays at 30ms a tick, from there at 33 (catching up); over
   * 6100ms it is dropped for a jump to the last key.
   */
  queueKeys(keys) {
    if (!keys.length) return;
    const p = this.path || (this.path = { q: [], t: 0, total: 0, rate: 30 });
    p.q.push(...keys);
    p.total += keys.reduce((s, k) => s + k.dur, 0);
    p.rate = p.total < 1100 ? 30 : 33;
    if (p.total > 6100) { const last = p.q[p.q.length - 1]; p.q = [{ ...last, type: 3, dur: 0 }]; p.total = 0; }
  }
  /** What's still to play goes; the next path starts from where it is shown now, at the speed it has now. */
  cutPath() {
    this.path = null;
    const b = this.pb;
    if (b) { b.x0 = b.cur.x; b.y0 = b.cur.y; b.vx0 = b.cur.vx; b.vy0 = b.cur.vy; }
  }
  /**
   * An act begins (a blow, an attack), and what's still to play goes. But one that walks or jumps, caught in the air
   * on its way down to a floor, plays on to its path's first point on one, and the act's own path starts there. Returns
   * that point, or null for one stopped where it is shown now: on the ground, `again` (a blow that restarts its hit
   * pose), or with no floor ahead in its path.
   */
  cutToLanding(again = false) {
    const p = this.path, q = p?.q;
    const i = again || this.flying || this.kind !== 'Mob' || !q?.length || q[0].fh ? -1 : q.findIndex((k) => k.fh > 0);
    if (i < 0) { this.cutPath(); return null; }
    for (const k of q.splice(i + 1)) p.total -= k.dur;
    return q[i];
  }
  /** Moved by something else (a pull, a blow): playback picks up from there, standing still. */
  rebasePath() {
    const b = this.pb;
    if (!b) return;
    b.cur = { x: this.x, y: this.y, vx: 0, vy: 0 }; b.prev = { x: this.x, y: this.y };
    b.x0 = this.x; b.y0 = this.y; b.vx0 = b.vy0 = 0;
  }
  /**
   * One 30ms tick of its path. Keys whose time is up are passed (each sets where it is, its speed and pose); within
   * the next one it is on the curve through the last key and that one, each with its speed (a jump keeps its
   * place but sets the speed it leaves at); a jump key (3) puts it there at once. False when nothing was queued.
   */
  pathTick() {
    const p = this.path, b = this.pb;
    b.prev = { x: b.cur.x, y: b.cur.y };
    if (!p || !p.q.length) { this.path = null; return false; }
    p.t += p.rate;
    let jumped = false;
    while (p.q.length) {
      const e = p.q[0];
      if (p.t < e.dur) break;
      p.t -= e.dur;
      b.x0 = e.x; b.y0 = e.y; b.vx0 = e.vx; b.vy0 = e.vy;
      b.cur = { x: e.x, y: e.y, vx: e.vx, vy: e.vy };
      if (e.type === 3) jumped = true;
      if (!this.keepPose) this.takePose(e); else this.takeFloor(e);
      p.q.shift();
    }
    p.total -= p.rate;
    if (p.q.length && p.total > 0) {
      const e = p.q[0];
      if (e.type === 3) { b.cur = { x: e.x, y: e.y, vx: e.vx, vy: e.vy }; jumped = true; }
      else {
        const n = hermite(b, e, p.t);
        b.cur = { x: n.x, y: n.y, vx: (n.x - b.cur.x) * (1000 / 30), vy: (n.y - b.cur.y) * (1000 / 30) };
      }
      if (!this.keepPose) this.takePose(e); else this.takeFloor(e);
    } else this.path = null;
    if (jumped) b.prev = { x: b.cur.x, y: b.cur.y };   // no gliding across a jump
    return true;
  }
  /**
   * Its path plays on the client's 30ms clock, a tick ahead of the screen, and is drawn between the last two ticks
   * (rounded half away from zero). One we control plans its next path when nothing is left to play, once the server
   * has answered the last one it sent (MOVE_MONSTER_RESPONSE); meanwhile it waits where its path ended. Offline, every
   * monster plans its own.
   */
  playPath(dt, keepPose = false) {
    let b = this.pb;
    // moved by anything but its path while standing still: playback picks up from there. A path that has run out
    // isn't that: the next one curves on from its last point at that point's speed.
    if (!b || (!this.path && (this.x !== this.shownX || this.y !== this.shownY))) {
      b = this.pb = { cur: { x: this.x, y: this.y, vx: 0, vy: 0 }, prev: { x: this.x, y: this.y }, x0: this.x, y0: this.y, vx0: 0, vy0: 0, acc: b?.acc || 0 };
    }
    this.keepPose = keepPose;
    b.acc += dt * 1000;
    while (b.acc > 0) {
      b.acc -= 30;
      const waiting = this.kind === 'Npc' ? this.npcWaiting : this.moveWait;
      if (!this.pathTick() && (this.online ? this.controlled && !waiting : true) && !keepPose && !this.dying) { this.x = b.cur.x; this.y = b.cur.y; this.planPath(); }
    }
    this.keepPose = false;
    const k = -b.acc / 30;
    // on the canvas's pixels, as the camera and your own character move (movepath.js roundTo)
    this.x = this.shownX = roundTo(b.cur.x + (b.prev.x - b.cur.x) * k, PIXEL_SCALE);
    this.y = this.shownY = roundTo(b.cur.y + (b.prev.y - b.cur.y) * k, PIXEL_SCALE);
  }
  /** A path point's floor (none in the air), for one that keeps its pose meanwhile. */
  takeFloor(s) { if (this.kind === 'Mob' && !this.flying) this.fh = s.fh ? this.footholds.get(s.fh) || this.fh : null; }
  /** A path point's pose (its stance: 1 walk, 2 stand, 3 jump, 6 fly, 16 chase; bit 0 faces left) and floor. */
  takePose(s) {
    this.facingRight = !(s.stance & 1);
    if (this.kind === 'Npc') {
      // standing (4) or walking; an action playing keeps its pose until it ends
      this.walkPose = s.stance >> 1 === 2 || !this.anims.move ? 'stand' : 'move';
      if (!this.acting) this.setState(this.walkPose);
      if (s.fh) this.fh = this.footholds.get(s.fh) || this.fh;
      return;
    }
    const pose = { 1: 'move', 2: 'stand', 3: 'jump', 6: 'fly', 16: this.flying && !this.anims.chase ? 'fly' : 'chase' }[s.stance >> 1];
    if (pose) this.setState(this.anims[pose] ? pose : pose === 'stand' ? this.state : this.flying ? 'fly' : 'move');
    if (!this.flying) this.fh = s.fh ? this.footholds.get(s.fh) || this.fh : null;
  }
  /** Its pose as a path stance: (walk 1, stand 2, jump 3, fly 6, chase 16) << 1, plus 1 facing left. */
  get stance() {
    const st = this.state, action = !this.fh && !this.flying ? 3 : st === 'chase' ? 16 : st === 'move' ? 1 : st === 'fly' ? 6 : st === 'jump' ? 3 : 2;
    return (action << 1) | (this.facingRight ? 0 : 1);
  }
  /**
   * One we control works out where it will be next, as the client does: its AI and movement run in 90ms steps on a
   * stand-in until at least a second is planned with some of it on the ground (55 steps at most), the path (a point
   * for each stretch in one pose, floor and direction, with its speed; a jump as a point of its own) goes to the
   * server for everyone else, and it then plays that path itself - so every client shows it moving the same way at
   * the same time. Its AI picks up from where the path ends.
   */
  planPath() {
    if (this.kind === 'Npc') { this.npcPlan(); return; }
    if (this.flying) { this.planFlyPath(); return; }
    const sim = Object.create(this), moves = [], start = { x: Math.trunc(this.x), y: Math.trunc(this.y) };
    sim.setState = function (st) { if (this.anims[st]) this.state = st; };
    sim.onJump = (s) => moves.push({ cmd: 1, rx: Math.trunc(s.vx), ry: Math.trunc(s.vy), stance: s.stance, duration: 0 });
    for (let t = 0, n = 0; n < 55 && !(t >= 1000 && moves.some((m) => m.cmd === 0 && m.fh)); n++, t += MOB_STEP) {
      sim.mobStep();
      recordStep(moves, sim, sim.stance, MOB_STEP);
    }
    delete sim.onJump;
    for (const k of Object.keys(sim)) if (!PLAYED.has(k)) this[k] = sim[k];
    this.queueOwn(moves);
    this.onPath?.(this, start, moves);
  }

  /**
   * A flyer's plan, as the client's controller makes it: 12 steps of 90ms (1080ms). Each step runs its fly AI, then
   * one flight step over the whole 90ms:
   * - sideways it is pushed at 1200px/s^2 up to its top speed, and brakes at 1000px/s^2 x the map's fs when let go;
   * - its spot 10px or more above: it flaps (straight up at its top speed, recorded as a point of its own); within
   *   10px it hovers (settling to a sink of 0.3 x its top speed); below, it sinks at 1200px/s^2 up to its top speed;
   * - it moves by the step's average speed, then is kept inside the map's box (its spot pulled 30px back in);
   * - the step is recorded where it ends (speeds truncated), merged into the point before while its pose and the
   *   signs of its speeds stay the same.
   * Its AI: chasing, a spot within 120px left or right and 40px up or down of its target, picked again within 11px
   * of it or once the target is 150px from it; after 60-119 spots it gives the chase up. Left alone, a spot along a
   * foothold of one group (walls too), from 50px above to 9px below it, another group after (its width + 40-240) / 8
   * spots. Stunned, it lets go of everything (and sinks). The spot goes with the path (MOVE_LIFE).
   */
  planFlyPath() {
    const F = (this.fly ??= { vx: 0, vy: 0, inX: 0, inY: 0, has: false, group: -1, counter: 0, chase: null, tx: 0, ty: 0, action: this.stance });
    // set on a new target, its AI starts afresh; let go, it only forgets the target
    if (this.aggro && this.aggro !== F.chase) { F.chase = this.aggro; F.has = false; F.group = -1; F.counter = 0; F.tx = F.ty = 0; }
    else if (!this.aggro) F.chase = null;
    const fh = this.footholds, G = fh.flyGroups(), rnd = (n) => Math.floor(Math.random() * n), dt = 0.09;
    const sp = Math.max(10, Math.min(140, this.flySpeedStat + this.speedMod)) / 100, brake = 1000 * (fh.fs || 1) * dt, acc = 1200;
    const accel = (v, a, max) => (a > 0 ? (v >= max ? v : Math.min(max, v + a * dt)) : (v <= -max ? v : Math.max(-max, v + a * dt)));
    let x = this.x, y = this.y;
    const start = { x: Math.round(x), y: Math.round(y) }, moves = [];
    const reuse = () => { const l = moves[moves.length - 1]; return l && l.cmd === 0 && l.duration === 0 ? l : null; };
    for (let s = 0; s < 12; s++) {
      const water = fh.swimming(x, y), max = (water ? 140 : 200) * sp;
      const base = F.chase && this.anims.chase ? 16 : 6;
      const input = (dx, dy) => { F.inX = dx; F.inY = dy; F.action = dx ? (base << 1) | (dx < 0 ? 1 : 0) : (base << 1) | (F.action & 1); };
      if (this.held) input(0, 0);
      else {
        if (F.has) {
          const dx = Math.abs(Math.trunc(F.tx - x)) >= 10 ? (F.tx >= x ? 1 : -1) : 0;
          let dy = 0;
          if (Math.abs(Math.trunc(F.ty - y)) < 10) dy = -1;
          else if (F.ty < y) {   // the flap: straight up at once (five times the swim speed in water)
            F.vy = -(water ? 140 * sp * 5 : max);
            const e = { cmd: 1, rx: Math.trunc(F.vx), ry: Math.trunc(F.vy), stance: F.action, duration: 0 }, l = reuse();
            if (l) { for (const k of Object.keys(l)) delete l[k]; Object.assign(l, e); } else moves.push(e);
          }
          input(dx, dy);
          const ix = Math.trunc(x), iy = Math.trunc(y), c = F.chase;
          if (ix >= F.tx - 11 && ix < F.tx + 11 && iy >= F.ty - 11 && iy < F.ty + 11) F.has = false;
          else if (c && !(c.x >= F.tx - 150 && c.x < F.tx + 150 && c.y >= F.ty - 150 && c.y < F.ty + 150)) F.has = false;
        }
        if (!F.has && F.chase) {
          if (F.counter === 0) F.counter = rnd(60) + 60;
          F.tx = Math.trunc(F.chase.x) + rnd(240) - 120; F.ty = Math.trunc(F.chase.y) + rnd(80) - 40;
          F.group = -1; F.counter--; F.has = true;
          if (F.counter <= 0) { this.aggro = this.chased = null; F.chase = null; }   // this spot is still flown to
        } else if (!F.has && G.ids.length) {
          if (F.counter <= 0 || F.group < 0) {
            F.group = G.ids[rnd(G.ids.length)];
            const [a, b] = G.range.get(F.group);
            F.counter = (b - a + 40 + rnd(200)) >> 3;
          }
          const list = G.list.get(F.group), f = list[rnd(list.length)], L = Math.hypot(f.x2 - f.x1, f.y2 - f.y1), len = Math.trunc(L);
          const t = len > 0 ? rnd(len) : 0;   // (a zero-length foothold: its start)
          F.tx = Math.trunc((L ? (f.x2 - f.x1) / L : 0) * t + f.x1);
          F.ty = Math.trunc((L ? (f.y2 - f.y1) / L : 0) * t + rnd(60) + f.y1 - 50);
          F.counter--; F.has = true;
        }
      }
      // the flight
      const vx0 = F.vx, vy0 = F.vy;
      let vx = F.vx, vy = F.vy;
      if (vx > max) vx = Math.max(max, vx - brake); else if (vx < -max) vx = Math.min(-max, vx + brake);
      if (F.inX) vx = accel(vx, F.inX * acc, max);
      else vx = vx > 0 ? Math.max(0, vx - brake) : Math.min(0, vx + brake);
      if (vy > max) vy = Math.max(max, vy - brake); else if (vy < -max) vy = Math.min(-max, vy + brake);
      if (F.inY < 0) { const T = max * 0.3; if (vy > T) vy = Math.max(T, vy - acc * dt); else if (vy < T) vy = Math.min(T, vy + acc * dt * 0.5); }
      else if (F.inY > 0) vy = max * 1.5;
      else vy = accel(vy, acc, max);
      x += (vx0 + vx) * dt * 0.5; y += (vy0 + vy) * dt * 0.5;
      F.vx = vx; F.vy = vy;
      // the map's box: its spot pulled 30px back in (the client puts x + 30 for the top edge's spot)
      const L0 = fh.wallL, R0 = fh.wallR, T0 = fh.ceiling, B0 = fh.ground;
      let cx = false, cy = false;
      if (x < L0) { x = L0; cx = true; } else if (x > R0 - 1) { x = R0 - 1; cx = true; }
      if (y < T0) { y = T0; cy = true; } else if (y > B0 - 1) { y = B0 - 1; cy = true; }
      if (cx) F.tx = Math.trunc(x === L0 ? x + 30 : x - 30);
      if (cy) F.ty = Math.trunc(y === T0 ? x + 30 : y - 30);
      // the step's point
      const e = { cmd: 0, x: Math.trunc(x), y: Math.trunc(y), vx: Math.trunc(vx), vy: Math.trunc(vy), fh: 0, stance: F.action, duration: 90 };
      const l = moves[moves.length - 1];
      if (l && l.cmd === 0 && l.stance === e.stance && Math.sign(l.vx) === Math.sign(e.vx) && Math.sign(l.vy) === Math.sign(e.vy) && l.duration > 0) Object.assign(l, { ...e, duration: l.duration + 90 });
      else if (reuse()) Object.assign(reuse(), e);
      else moves.push(e);
    }
    this.queueOwn(moves);
    this.onPath?.(this, start, moves);
  }

  /**
   * KILL_MONSTER: its statuses end (a frozen one thaws) and it dies as `type` says (1 and up). 2, 4 and up: it goes
   * off in its attack1, which hurts like the attack does, and is gone when that ends. Otherwise its death pose: 3 is
   * skill1, the rest one of its die nodes at random (die1, die2, dieF, as many as it has nodes starting with "die").
   */
  kill(type = 1) {
    this.status = { first: 0, second: 0 }; this.statusArt.clear();
    this.dying = true;
    if (type !== 1 && type !== 3 && this.anims.attack1) { this.deathAttack = true; this.attacking = null; this.playAttack(0, this.attackFacing, 0); this.lastPose = true; return; }
    const dies = Object.keys(this.src).filter((k) => k.startsWith('die')).length;
    const name = type === 3 ? 'skill1' : ['die1', 'die2', 'dieF'][Math.floor(Math.random() * dies)];
    if (name && name !== 'die1' && this.src[name]) this.anims.die1 = new Anim(this.src[name], false);
    this.dieAction = { die1: 9, die2: 10, dieF: 11, skill1: 21 }[name] ?? 9;   // its action number, for the line it says
    this.state = ''; this.setState('die1'); this.lastPose = true; if (!this.anims.die1) this.removed = true;
    else this.onDie?.(this);
  }

  allFrames() { return [...Object.values(this.anims), ...(this.tv ? [this.tv.msg.anim, this.tv.ad.anim] : [])].flatMap((a) => a.frames); }
  get alive() { return this.state !== 'die1' && this.respawnTimer <= 0 && !this.appearing && !this.unseen; }
  get node() { return this.anims[this.state]?.node; }

  setState(s) {
    // (dying, it keeps the pose it dies in: it goes once that has played, so one put back on its feet would never go)
    if (this.state === s || !this.anims[s] || this.lastPose) return;
    this.state = s; this.anims[s].reset();
  }

  /**
   * Damage it took: its HP goes down (offline it dies at 0; online the server decides, with KILL_MONSTER). False
   * when it can't take any (dead, not a monster, or just died offline).
   */
  takeDamage(dmg) {
    if (!this.alive || this.kind !== 'Mob') return false;
    this.hp -= dmg;
    if (this.online) this.hp = Math.max(0, this.hp);
    else if (this.hp <= 0) { this.setState('die1'); return false; }
    return true;
  }
  /** A blow: its damage, then how it reacts (flinch). */
  hit(dmg, fromRight, strong = false, by = null, opts = {}) {
    if (this.takeDamage(dmg)) this.flinch(dmg, fromRight, strong, by, opts);
  }
  /**
   * How a monster reacts to a line of damage `dmg`, as the client has it. It flinches (hit1) and recoils only when
   * the line reaches its `pushed`; not while it attacks or casts (it keeps that pose); not while a hit pose of its
   * own still plays, unless the blow is one that restarts it (`opts.again`: Barrage, Vampire, an Aran's). One that
   * can't move (no move or fly) only takes the pose, and only from Homing Beacon, Bullseye or Killer Wings
   * (`opts.skill`). Online, only one we control reacts here, and its hit move (the act, the slide, the steps after)
   * tells everyone else; one we don't control shows its controller's. The recoil slides it back from 130px/s
   * braking at 400px/s^2 - or, for a strong recoil (the weapon's knockback chance), from 300px/s braking at
   * 200px/s^2 - for as long as its hit pose lasts. `by`: who struck it (it goes after them), or none.
   */
  flinch(dmg, fromRight, strong = false, by = null, opts = {}) {
    if (!this.alive || this.kind !== 'Mob' || this.dying) return;
    const stanceBefore = this.stance;
    // a carry (Rolling Spin's only from a blow that did damage) or a toss (from one that did) goes however light the blow
    const carry = opts.carry && (opts.carry.type !== 6 || dmg > 0) ? opts.carry : null, toss = !!opts.toss && dmg > 0;
    // tossed and still up in the air, nothing but another toss moves it
    if (this.tossed && !this.fh && !this.flying && !toss) return;
    if (dmg < (this.src.info?.pushed ?? 1) && !carry && !toss) return;
    if (this.state === 'hit1' && this.hitTimer > 0 && !opts.again) return;
    if (!this.canMove) { if (POSE_ONLY_HITS.has(opts.skill)) this.hitPose(fromRight); return; }
    const mine = this.movable();
    if (!mine) return;
    // (a monster mid-attack or casting keeps its pose and facing - it is still moved)
    if (!this.attacking) {
      this.facingRight = fromRight;
      if (this.anims.hit1) { this.setState('hit1'); this.hitTimer = this.hitPoseMs() / 1000; }
    }
    // fromRight: the blow came from the right, so it slides away to the left. Struck mid-jump it lands first, and what
    // is left of its hit pose by then is what the blow moves it for
    const lead = this.cutToLanding(opts.again), poseMs = this.hitPoseMs() - (lead ? this.path.total : 0), at = lead || this;
    if (this.online && !this.controlled) this.ctlState = 1;   // playing our own move for it now
    // carried to a spot (Final Charge and Rush: type 5; Rolling Spin: 6) or tossed up (Final Toss): see planHit
    if (carry || toss) {
      let pull;
      if (toss) { pull = { toss: true }; if (poseMs >= 90) this.tossed = true; }
      else {
        // type 5 sets off at 700px/s the way the blow went (300 within 99px of the spot), 6 at 300px/s out to its side
        // (not at all once it is past the spot)
        const x = Math.trunc(at.x);
        const v = carry.type === 6 ? (carry.side < 0 ? (x < carry.x ? 0 : -300) : (carry.x < x ? 0 : 300)) : (fromRight ? -1 : 1) * (Math.abs(x - carry.x) > 99 ? 700 : 300);
        pull = { x: carry.x, carry: true, v, near: carry.type === 6 ? 40 : 100 };
      }
      if (!this.online) {
        if (toss) { if (this.fh) { this.fh = null; this.y = Math.floor(this.y - 1); } this.vx = 0; this.vy = -650; }
        else if (!this.flying) this.pull = { x: pull.x, stop: 0 };
        return;
      }
      this.planHit(poseMs, stanceBefore, by, pull, lead);
      return;
    }
    // a flyer we control is pushed straight back (see planFlyHit)
    if (this.flying) this.flyPush = { v: (fromRight ? -1 : 1) * (strong ? 300 : 130), brake: strong ? 200 : 400 };
    // one that can't move (no move, jump or fly: Horntail's and Zakum's parts) isn't pushed
    if (!this.flying && this.canMove) {
      const push = (fromRight ? -1 : 1) * (strong ? 300 : 130);
      // on the ground it slides back; in the air the blow sets its sideways speed and stops its rise: it hangs there
      // through its hit pose, then falls on
      this.hitBrake = strong ? 200 : 400; this.hitLanded = false;
      if (at.fh) { this.recoil = push; this.recoilBrake = this.hitBrake; } else { this.vx = push; this.vy = 0; }
    }
    if (this.online) this.planHit(poseMs, stanceBefore, by, null, lead);
  }
  /**
   * Whether a blow of ours moves it, as the client decides: one we control (or any, offline); one another player
   * controls when the last move it sent didn't say it may attack next; one already playing a move our blow gave it.
   */
  movable() { return !this.online || this.controlled || this.ctlState === -2 || this.ctlState === 1; }
  /** Its hit pose alone (another's controller struck it, or one that can't move), facing `fromRight`. */
  hitPose(fromRight) {
    if (!this.anims.hit1 || !this.alive || this.attacking) return;
    this.facingRight = fromRight; this.setState('hit1'); this.hitTimer = this.hitPoseMs() / 1000;
  }
  /** How long its hit pose plays (ms): its frames' delays, 0 with none. */
  hitPoseMs() { return this.anims.hit1 ? this.anims.hit1.frames.reduce((t, f) => t + (f.delay || 100), 0) : 0; }
  /**
   * One we control was struck: what the client sends then, element for element - the blow's push (type 2: no time,
   * the speed it sets off at), then the slide back for as long as its hit pose plays, in 30ms steps braking to a stop
   * (in the air: hanging where it is, to fall on afterwards at the blow's speed across) - none at all when under
   * 90ms of the pose is left - in the
   * stance it had before the blow. Then its movement starts afresh (restartAI: in that pose, pushed no way, its
   * AI deciding again on its next step - so it walks the way it then faces), after whom it went after before or else
   * the one who struck it, and its own movement follows in its 90ms steps until at least a second is planned with
   * some of it on the ground (55 of those steps at most). It then plays that same plan itself, so everyone sees one
   * thing. `lead`: the point of its path where it lands first (cutToLanding), from which all this starts.
   */
  planHit(poseMs, stance, by = null, pull = null, lead = null) {
    if (this.flying) { this.planFlyHit(stance, poseMs, by, pull); return; }
    const sim = Object.create(this);
    if (lead) {
      stance = lead.stance; sim.x = lead.x; sim.y = lead.y; sim.vx = lead.vx; sim.vy = 0;
      sim.fh = this.footholds.get(lead.fh) || this.fh; sim.zMass = sim.fh?.zMass;
    }
    const start = { x: Math.trunc(sim.x), y: Math.trunc(sim.y) };
    sim.setState = function (st) { if (this.anims[st]) this.state = st; };
    if (!lead && sim.fh && this.pb?.cur) sim.vx = this.pb.cur.vx || 0;   // (no slide: it goes on at the speed it is shown with)
    const moves = [], fh0 = sim.fh?.id || 0;
    const add = (px, py, st, ms, along = sim.recoil || 0) => {
      const fh = sim.fh?.id || 0, x = Math.trunc(sim.x), y = Math.trunc(sim.y);
      const [vx, vy] = sim.fh ? pathSpeed({ fh: sim.fh, vx: along }) : [Math.trunc(sim.vx || 0), Math.trunc(sim.vy || 0)];
      if (fh0 && fh && fh !== fh0) st = (2 << 1) | (st & 1);
      const last = moves[moves.length - 1];
      if (last && last.cmd === 0 && last.fh === fh && last.stance === st && Math.sign(last.vx) === Math.sign(vx) && Math.sign(last.vy) === Math.sign(vy)) {
        Object.assign(last, { x, y, vx, vy }); last.duration += ms;
      } else moves.push({ cmd: 0, x, y, vx, vy, fh, stance: st, duration: ms });
    };
    let t = 0;
    if (poseMs >= 90 && pull?.toss) {
      // tossed (Final Toss): 1px up off its floor, set off straight up at 650px/s with no speed across (the client's
      // jump-like element 22), and through its hit pose it falls as it would
      if (sim.fh) { sim.fh = null; sim.y = Math.floor(sim.y - 1); }
      sim.vx = 0; sim.vy = -650; sim.recoil = 0;
      moves.push({ cmd: 22, rx: 0, ry: -650, stance, duration: 0 });
      for (; t < poseMs; ) {
        const ms = Math.min(30, poseMs - t), px = sim.x, py = sim.y;
        sim.hitFall(ms / 1000);
        add(px, py, stance, ms, 0);
        t += ms;
      }
      sim.vx = 0;
    } else if (poseMs >= 90 && pull?.carry) {
      // carried (Final Charge, Rush, Rolling Spin): set off at pull.v. Each 30ms on a floor, until within 9px of pull.x
      // or past it: on at that speed, or within 100px of it a third as fast and set right onto it. A floor's edge or a
      // wall holds it where it was, a third as fast. In the air it hangs where it is, as from a blow.
      const side = Math.sign(sim.x - pull.x);
      let v = pull.v;
      sim.recoil = 0;
      if (!sim.fh) { sim.vx = v; sim.vy = 0; }
      moves.push({ cmd: 2, rx: v, ry: 0, stance, duration: 0 });
      for (; t < poseMs; ) {
        const ms = Math.min(30, poseMs - t), px = sim.x, py = sim.y;
        if (sim.fh) {
          const off = sim.x - pull.x, d = Math.abs(off), { fh, x, y } = sim;
          let dx = 0;
          if (v && d > 9 && Math.sign(off) === side) {
            if (d < 100) { v /= 3; dx = v ? Math.sign(v) * d : 0; } else dx = (v * ms) / 1000;
          } else v = 0;
          if (dx && sim.footholds.walk(sim, dx) !== 'ok') { sim.fh = fh; sim.x = x; sim.y = y; v /= 3; }
        }
        add(px, py, stance, ms, sim.fh ? v : 0);
        t += ms;
      }
      sim.vx = 0;
    } else if (poseMs >= 90 && pull) {
      // drawn in (Monster Magnet): set off at 1000px/s toward pull.x (none when already within pull.stop of it), on
      // at that speed; each 30ms within pull.stop + 40 of it, it is set pull.stop from it and goes a third as fast.
      // A floor's edge or a wall holds it where it was, a third as fast too. In the air it hangs, as from a blow.
      const left = pull.x - sim.x;
      let v = Math.abs(left) >= pull.stop ? Math.sign(left) * 1000 : 0;
      sim.recoil = 0;
      moves.push({ cmd: 2, rx: v, ry: 0, stance, duration: 0 });
      for (; t < poseMs; ) {
        const ms = Math.min(30, poseMs - t), px = sim.x, py = sim.y;
        if (sim.fh) {
          const d = Math.abs(sim.x - pull.x), { fh, x, y } = sim;
          let dx = (v * ms) / 1000;
          if (d < pull.stop + 40) { v /= 3; dx = v ? Math.sign(v) * (d - pull.stop) : 0; }
          if (dx && sim.footholds.walk(sim, dx) !== 'ok') { sim.fh = fh; sim.x = x; sim.y = y; v /= 3; }
        }
        add(px, py, stance, ms, sim.fh ? v : 0);
        t += ms;
      }
      sim.vx = 0;
    } else if (poseMs >= 90) {
      const push = sim.recoil || (sim.fh ? 0 : sim.vx);   // (in the air it stops its fall as well)
      if (push) moves.push({ cmd: 2, rx: Math.round(push), ry: 0, stance, duration: 0 });
      for (; t < poseMs; ) {
        const ms = Math.min(30, poseMs - t), px = sim.x, py = sim.y;
        if (sim.recoil && sim.fh) sim.recoilStep(ms / 1000);   // (in the air it hangs where it was struck)
        add(px, py, stance, ms);
        t += ms;
      }
      if (sim.fh) sim.vx = sim.recoil || 0;   // it goes on at the speed the slide left it with
    }
    sim.recoil = 0;
    const pose = { 1: 'move', 2: 'stand', 3: 'jump', 6: 'fly', 16: 'chase' }[stance >> 1];
    sim.state = sim.anims[pose] ? pose : 'stand'; sim.facingRight = !(stance & 1);
    sim.restartAI(by);
    sim.onJump = (s) => moves.push({ cmd: 1, rx: Math.trunc(s.vx), ry: Math.trunc(s.vy), stance: s.stance, duration: 0 });
    for (let n = 0; n < 55 && !(t >= 1000 && moves.some((m) => m.cmd === 0 && m.fh)); n++, t += MOB_STEP) {
      sim.mobStep();
      recordStep(moves, sim, sim.stance, MOB_STEP);
    }
    delete sim.onJump;
    for (const k of Object.keys(sim)) if (!PLAYED.has(k) && k !== 'recoil') this[k] = sim[k];
    this.recoil = 0;   // the plan carries the slide
    if (lead) this.queueKeys(pathKeys(moves, lead)); else this.queueOwn(moves);
    this.onPath?.(this, start, moves, (6 << 1) | (this.facingRight ? 0 : 1));   // the act: hit1, facing
  }
  /**
   * A flyer we control struck: the client's plain blow for a flyer - the push sets it off at 130px/s away from the
   * blow (300 for a strong one), braking at 400px/s^2 (200), in 30ms steps of average speed inside the map's box,
   * recorded as its path in the pose it had, for as long as its hit pose plays (none under 90ms). It flies on from
   * where that leaves it, after the one who struck it when it wasn't already.
   */
  planFlyHit(stance, poseMs = 0, by = null, pull = null) {
    const P = this.flyPush;
    this.flyPush = null;
    if (by && this.aggro !== by) { this.chase(by); this.aiT = 0; this.aiDir = 0; }
    if (pull) { this.planFlyPull(stance, poseMs, pull); return; }
    if (!P || !this.canMove || poseMs < 90) return;
    const fh = this.footholds, start = { x: Math.round(this.x), y: Math.round(this.y) }, moves = [{ cmd: 2, rx: Math.trunc(P.v), ry: 0, stance, duration: 0 }];
    let x = this.x, v = P.v;
    const y = Math.max(fh.ceiling, Math.min(fh.ground - 1, this.y));
    for (let t = 0; t < poseMs; ) {
      const ms = Math.min(30, poseMs - t), dt = ms / 1000, v0 = v;
      v = v > 0 ? Math.max(0, v - P.brake * dt) : Math.min(0, v + P.brake * dt);
      x = Math.max(fh.wallL, Math.min(fh.wallR - 1, x + (v0 + v) * dt * 0.5));
      const e = { cmd: 0, x: Math.trunc(x), y: Math.trunc(y), vx: Math.trunc(v), vy: 0, fh: 0, stance, duration: ms }, l = moves[moves.length - 1];
      if (l.cmd === 0 && Math.sign(l.vx) === Math.sign(e.vx)) Object.assign(l, { ...e, duration: l.duration + ms });
      else moves.push(e);
      t += ms;
    }
    if (this.fly) { this.fly.vx = 0; this.fly.vy = 0; }
    this.queueOwn(moves);
    this.onPath?.(this, start, moves, (6 << 1) | (this.facingRight ? 0 : 1));
  }
  /** One we control being pulled (Rush, Monster Magnet): the server hears its whole slide at once, as with a blow. */
  startPull(pull) {
    this.pull = pull;
    if (!this.controlled || !this.online) return;
    this.path = null;
    const sim = Object.create(this), start = { x: Math.round(this.x), y: Math.round(this.y) };
    const moves = [];
    for (let t = 0; sim.pull && t < 2000; t += 30) {
      const px = sim.x;
      sim.pullStep(0.03);
      const x = Math.round(sim.x), y = Math.round(sim.y), vx = Math.round((sim.x - px) / 0.03), last = moves[moves.length - 1];
      if (last && last.fh === (sim.fh?.id || 0)) { Object.assign(last, { x, y, vx }); last.duration += 30; }
      else moves.push({ cmd: 0, x, y, vx, vy: 0, fh: sim.fh?.id || 0, stance: this.stance, duration: 30 });
    }
    if (moves.length) this.onPath?.(this, start, moves);
  }
  /**
   * Caught by Monster Magnet, as the hit lands: one we control (any, offline) that can move, isn't mid-attack and
   * isn't still in a hit pose takes its hit pose facing the caster, and is drawn toward where the caster stood (`at`)
   * for as long as the pose plays (none under 90ms): to its frame's origin x + 45px from them. Then it goes after `by`. One we
   * don't control shows its controller's move.
   */
  magnetPull(at, fromRight, by = null) {
    if (!this.alive || this.kind !== 'Mob' || this.dying || !this.canMove) return;
    if (this.state === 'hit1' && this.hitTimer > 0) return;
    if (!this.movable()) return;
    const stanceBefore = this.stance, pull = { x: at.x, y: at.y, stop: Math.max(0, this.node?.origin?.[0] || 0) + 45 };
    if (!this.attacking) {   // (mid-attack it keeps its pose and facing, and is still drawn in)
      this.facingRight = fromRight;
      if (this.anims.hit1) { this.setState('hit1'); this.hitTimer = this.hitPoseMs() / 1000; }
    }
    const lead = this.cutToLanding();
    if (this.online && !this.controlled) this.ctlState = 1;
    if (!this.online) { if (!this.flying) this.pull = { x: pull.x, stop: pull.stop }; return; }
    this.planHit(this.hitPoseMs() - (lead ? this.path.total : 0), stanceBefore, by, pull, lead);
  }
  /**
   * A flyer we control drawn in by Monster Magnet: set off at 1000px/s toward pull.x (none within pull.stop of it),
   * a third as fast each 30ms once within pull.stop + 40, and 100px/s up or down toward pull.y (up when level), in
   * 30ms steps of average speed inside the map's box, for as long as its hit pose plays (none under 90ms).
   */
  planFlyPull(stance, poseMs, pull) {
    if (poseMs < 90) return;
    const fh = this.footholds, start = { x: Math.round(this.x), y: Math.round(this.y) };
    let x = this.x, y = Math.max(fh.ceiling, Math.min(fh.ground - 1, this.y)), vy = 0;
    let v = pull.carry ? pull.v : Math.abs(pull.x - x) >= pull.stop ? Math.sign(pull.x - x) * 1000 : 0;
    const moves = [{ cmd: 2, rx: Math.trunc(v), ry: 0, stance, duration: 0 }];
    for (let t = 0; t < poseMs; ) {
      const ms = Math.min(30, poseMs - t), dt = ms / 1000, v0 = v, vy0 = vy;
      if (Math.abs(x - pull.x) < (pull.carry ? pull.near : pull.stop + 40)) v /= 3;
      vy = pull.carry ? 0 : y >= pull.y ? -100 : 100;
      x = Math.max(fh.wallL, Math.min(fh.wallR - 1, x + (v0 + v) * dt * 0.5));
      y = Math.max(fh.ceiling, Math.min(fh.ground - 1, y + (vy0 + vy) * dt * 0.5));
      const e = { cmd: 0, x: Math.trunc(x), y: Math.trunc(y), vx: Math.trunc(v), vy: Math.trunc(vy), fh: 0, stance, duration: ms }, l = moves[moves.length - 1];
      if (l.cmd === 0 && Math.sign(l.vx) === Math.sign(e.vx) && Math.sign(l.vy) === Math.sign(e.vy)) Object.assign(l, { ...e, duration: l.duration + ms });
      else moves.push(e);
      t += ms;
    }
    if (this.fly) { this.fly.vx = 0; this.fly.vy = 0; }
    this.queueOwn(moves);
    this.onPath?.(this, start, moves, (6 << 1) | (this.facingRight ? 0 : 1));
  }
  /** Drawn in (Rush's throw, Monster Magnet offline): toward pull.x at 1000px/s until within pull.stop of it; a floor's edge or a wall stops it. */
  pullStep(dt) {
    const p = this.pull, left = p.x - this.x;
    if (!this.fh || Math.abs(left) <= p.stop) { this.pull = null; return; }
    const { fh, x, y } = this;
    if (this.footholds.walk(this, Math.sign(left) * Math.min(Math.abs(left) - p.stop, 1000 * dt)) !== 'ok') { this.fh = fh; this.x = x; this.y = y; this.pull = null; }
  }
  /**
   * Tossed up (not flying): through its hit pose it falls as it would otherwise. Landing, it keeps its speed along the
   * floor and slides on for the rest of the pose, slowing at the blow's rate (400px/s², a strong blow 200).
   */
  hitFall(dt) {
    if (this.fh || this.flying) return;
    if (this.swimming()) { swimVelocity(this, 0, 0, dt); this.footholds.fall(this, dt, null, true); }
    else this.footholds.fall(this, dt);
    if (this.fh) { this.recoil = this.vx; this.recoilBrake = this.hitBrake || 400; this.vx = 0; this.hitLanded = true; }
  }
  /** Slide back after a blow, braking to a stop; a floor's edge or a wall stops it. */
  recoilStep(dt) {
    const v = this.recoil, slowed = Math.sign(v) * Math.max(0, Math.abs(v) - (this.recoilBrake || 400) * dt);
    const fh = this.fh, x = this.x, y = this.y;
    if (this.footholds.walk(this, ((v + slowed) / 2) * dt) !== 'ok') { this.fh = fh; this.x = x; this.y = y; this.recoil = 0; return; }
    this.recoil = slowed;
  }

  /**
   * A monster that has just spawned (not one already here when you arrived): its own regen animation if it has
   * one, otherwise a fade from invisible to solid over 800ms (the client's, openms docs/ingame-life.md).
   */
  appear() {
    if (this.anims.regen) this.setState('regen');
    else this.fadeInAt = performance.now();
  }
  update(dt) {
    this.prevX = this.x; this.prevY = this.y;
    if (this.tv) { this.tv.msg.anim.update(dt * 1000); this.tv.ad.anim.update(dt * 1000); }
    const anim = this.anims[this.state];
    if (!this.frozen || this.state === 'die1') anim?.update(dt * 1000);   // frozen solid: its picture stops too
    this.beaconMark?.update(dt * 1000);
    if ([...this.statusArt.values()].some((e) => e.turn)) {
      for (this.turnAcc = (this.turnAcc || 0) + dt * 1000; this.turnAcc >= STATUS_TURN.tick; this.turnAcc -= STATUS_TURN.tick) {
        if (STATUS_TURN.n++ % STATUS_TURN.every === 0) this.turnAt = (this.turnAt || 0) + 1;
      }
    }
    for (const e of this.statusArt.values()) {
      e.anim?.update(dt * 1000);
      for (const l of e.layers || []) l.anim.update(dt * 1000);
      if (e.doom) for (const a of [e.doom.stand, e.doom.move, e.doom.mark]) a?.update(dt * 1000);
    }
    if (this.state === 'regen') { if (anim.done) this.setState(this.flying ? 'fly' : 'stand'); return; }
    if (this.kind === 'Npc') { this.npcStep(dt); return; }
    if (this.appearing || (this.unseen && this.state !== 'die1')) return;   // still being summoned in, or disabled: unseen, and it doesn't act
    // what its attacks will strike, each at its own time from the attack's start, whatever pose it is in by then
    if (this.lands.length && (this.state !== 'die1' || this.deathAttack)) this.stepLands(dt * 1000);
    if (this.attacking) {
      if (this.online && this.path) this.playPath(dt, true);
      this.attacking.t += dt * 1000;
      const posing = this.state.startsWith('attack') || this.state.startsWith('skill');
      if (posing && (!anim || anim.done)) {
        if (this.deathAttack) { this.landNow(); this.removed = true; return; }
        this.setState(this.flying ? 'fly' : 'stand');
        this.attacking = null;
      } else if (!posing) this.attacking = null;
      return;
    }
    if (this.pull && this.state !== 'die1') {
      // a pulled monster's path picks up from where the pull leaves it (one we control plans a new one)
      if (this.controlled) this.cutPath();
      this.pullStep(dt); this.rebasePath(); return;
    }
    if (this.online) {
      if (this.state === 'die1') { if ((anim?.done || !anim) && !this.bodyStays?.()) this.removed = true; return; }
      if (this.recoil && this.fh) this.recoilStep(dt);
      if (this.state === 'hit1') {
        this.hitTimer -= dt;
        if (this.path) this.playPath(dt, true);   // its slide (planned here, or its controller's), keeping the hit pose
        if (this.hitTimer <= 0) this.setState(this.flying ? 'fly' : 'stand');
        return;
      }
      if (!this.controlled) { this.playPath(dt); return; }
    }
    if (this.held) { this.cutPath(); return; }
    if (this.respawnTimer > 0) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.hp = this.maxHp; this.x = this.spawn.x; this.state = ''; this.setState(this.anims.stand ? 'stand' : 'fly');
        this.fh = this.footholds.below(this.x, this.spawn.cy - 5, 60) || this.fh;
        if (this.fh) this.y = Footholds.yAt(this.fh, this.x);
      }
      return;
    }
    if (this.state === 'die1') { if (anim?.done) this.respawnTimer = 6; return; }
    if (this.state === 'hit1') { if (this.recoil && this.fh) this.recoilStep(dt); else if (this.tossed) this.hitFall(dt); this.hitTimer -= dt; if (this.hitTimer <= 0) this.setState(this.flying ? 'fly' : 'stand'); return; }
    // a chase lasts 3-4 minutes from the last time it was set on someone
    if (this.aggro !== this.chased) { this.chased = this.aggro; this.chaseT = 180 + Math.random() * 60; }
    if (this.aggro && (this.chaseT -= dt) <= 0) this.aggro = this.chased = null;
    // an attack cuts its path short (online, one we control has just been given the attack's own path: planAction)
    if ((this.fh || this.flying) && this.tryAttack(dt)) { if (!this.online) this.cutPath(); return; }
    // one we control (or any, offline) plays the paths it plans
    this.playPath(dt);
  }
  /**
   * One 90ms step of a monster that doesn't fly, as the client's controller runs it: its AI (by how it moves: stays
   * put, walks, or walks and jumps), then a jump it asked for, then its movement over the whole 90ms.
   */
  mobStep() {
    const type = this.canJump ? 2 : this.canMove ? 1 : 0;
    if (type === 0) this.aiStay();
    else if (type === 1) this.aiWalk();
    else this.aiJump();
    if (this.jumpKey) { this.jumpKey = false; this.jumpNow(); }
    if (!this.canMove) return;
    const dt = MOB_STEP / 1000;
    if (!this.fh) {                                   // mid-jump (or off a ledge)
      // one that jumps is kept over its ground in the air (see jumpRange); in water it sinks (no gravity), still
      // pushed the way it was going
      const lim = type === 2 ? this.jumpRange(this.zMass) : null, hold = (x) => this.holdInRange(x, lim);
      const air = this.stance;
      let at;
      if (this.swimming()) { swimVelocity(this, this.dir || 0, 0, dt); at = this.footholds.fall(this, dt, null, true, null, hold); }
      else at = this.footholds.fall(this, dt, null, false, null, hold);
      if (this.fh) {
        // landing, as the client has it: a point where it touched down (still in the air's pose, half its speed
        // across, none up or down), then the rest of the step along the floor at that half speed, in the pose its
        // way gives it
        const done = at ?? 1, ms = Math.round(done * MOB_STEP), vh = (this.vx || 0) / 2, rest = dt * (1 - done);
        (this.crossings ??= []).push({ ms, x: Math.trunc(this.x), y: Math.trunc(this.y), vx: Math.trunc(vh), vy: 0, fh: 0, stance: air });
        this.vx = vh; this.walkState();
        if (rest > 0 && vh) this.walkOn(rest, type, vh * rest, vh, ms);
      }
      return;
    }
    // the step's speed is set at once (its way times its walking speed, or nothing), and it moves by the average of
    // that and the speed it had: setting off, stopping or turning round takes half a step's way
    const v1 = this.dir * this.walkSpeed * (this.swimming() ? PHYS.swimDec : 1), dx = (((this.vx || 0) + v1) / 2) * dt;
    if (dx || v1) this.walkOn(dt, type, dx, v1);
    else this.vx = 0;
  }
  /** Set it on `target` (or a fresh 3-4 minutes on the same one). */
  chase(target) { this.aggro = this.chased = target; this.chaseT = 180 + Math.random() * 60; }
  /**
   * What the client does to one we control when it acts (takes a blow, attacks, casts): its movement starts afresh
   * from where it is shown - pushed no way, its AI's wait and plans gone, so it decides again on its very next step
   * (and its pose follows the way it then goes). It stays after whom it went after; `by` (struck by us, or acting
   * with no one to go after: us) when it went after no one, with a fresh 3-4 minutes either way.
   */
  restartAI(by = null) {
    this.dir = 0; this.aiT = 0; this.aiDir = 0; this.jumpAsked = false; this.jumpKey = false;
    if (by) this.chase(this.aggro || by);
  }
  /** How long animation `name` plays (ms): its frames' delays, 0 without it. */
  animMs(name) { const a = this.anims[name]; return a ? a.frames.reduce((t, f) => t + (f.delay || 100), 0) : 0; }
  /**
   * One we control starts an attack or a skill (its AI already started afresh): the path the client sends with it -
   * a blow's element with no push (where it stands), then standing still in `stance` (the pose it had) for as long as
   * the action's pose plays (none under 90ms), then its own movement in 90ms steps until at least a second is planned
   * with some of it on the ground (55 steps at most; a flyer: none). Queued as its own path, which it plays underneath
   * the pose. Returns where it starts and the moves.
   */
  planAction(poseMs, stance) {
    const sim = Object.create(this), start = { x: Math.trunc(this.x), y: Math.trunc(this.y) }, moves = [];
    sim.setState = function (st) { if (this.anims[st]) this.state = st; };
    const pose = { 1: 'move', 2: 'stand', 3: 'jump', 6: 'fly', 16: 'chase' }[stance >> 1];
    sim.state = sim.anims[pose] ? pose : sim.flying ? 'fly' : 'stand'; sim.facingRight = !(stance & 1); sim.vx = 0;
    let t = 0;
    if (this.canMove && poseMs >= 90) {
      moves.push({ cmd: 2, rx: 0, ry: 0, stance, duration: 0 });
      moves.push({ cmd: 0, x: start.x, y: start.y, vx: 0, vy: 0, fh: this.fh?.id || 0, stance, duration: poseMs });
      t = poseMs;
    }
    if (!this.flying) {
      sim.onJump = (s) => moves.push({ cmd: 1, rx: Math.trunc(s.vx), ry: Math.trunc(s.vy), stance: s.stance, duration: 0 });
      for (let n = 0; n < 55 && !(t >= 1000 && moves.some((m) => m.cmd === 0 && m.fh)); n++, t += MOB_STEP) {
        sim.mobStep();
        recordStep(moves, sim, sim.stance, MOB_STEP);
      }
      delete sim.onJump;
      for (const k of Object.keys(sim)) if (!PLAYED.has(k)) this[k] = sim[k];
    }
    if (!moves.length) moves.push({ cmd: 0, x: start.x, y: start.y, vx: 0, vy: 0, fh: this.fh?.id || 0, stance, duration: 0 });
    this.cutPath();
    this.queueOwn(moves);
    return { start, moves };
  }

  /** Its facing as the client takes it for attacks: 1 to the left (always, for one that is noFlip), 0 to the right. */
  get attackFacing() { return Number(this.src?.info?.noFlip) || !this.facingRight ? 1 : 0; }
  /** Attack `a`'s box from where it stands: facing `f` 1 (left) its lt/rb as they are, 0 (right) mirrored. */
  attackBox(a, f) {
    const r = a.info.range || {}, lt = r.lt || [0, 0], rb = r.rb || [0, 0], x = Math.round(this.x), y = Math.round(this.y);
    return f ? { left: x + lt[0], right: x + rb[0], top: y + lt[1], bottom: y + rb[1] } : { left: x - rb[0], right: x - lt[0], top: y + lt[1], bottom: y + rb[1] };
  }
  /** The first floor's height at x between y1 and y2 (both included), as the client looks for a spot's ground; null for none. */
  floorNear(x, y1, y2) {
    for (const f of this.footholds?.floors || []) {
      if (x < f.x1 || x > f.x2) continue;
      const y = Math.trunc(((f.y2 - f.y1) * (x - f.x1)) / (f.x2 - f.x1)) + f.y1;
      if (y >= y1 && y <= y2) return y;
    }
    return null;
  }
  /**
   * The client's pick of an attack on `t` (you, a summon or a monster), each time it may attack. Of its attacks in
   * order, it passes over one that is inactive, needs more MP (conMP) than it has, is a specialAttack (allowed only
   * by a packet this server never sends), is not doFirst while that is all it may do (after RESET_MONSTER_ANIMATION,
   * until its next attack or skill), or is a physical one on you while you are in Dark Sight or Wind Walk (Master
   * Guardian aside); a monster that blows itself up never picks its last. Then whether it reaches `t`'s body, the way
   * it faces first, then (unless it is noFlip) the other way - which is the way it then faces: a box (type 0); a
   * shot's reach (types 1 and 2, wedgeMeets) from its start point out its range r; for an area attack (3, 4) only
   * when facing left (or noFlip) and 2.5s after its last spot, the spots' span across and their height, and of
   * attackCount spots chosen at random from areaCount, those with a floor within 100px up or down (type 3) or all
   * (type 4). One of those that pass, at random: { a, facing, data } - data is what it aims at, for everyone's game
   * (a shot: the target's id << 2 | its kind; a ball: the point to fly at, x low and y high; area: the spots' bits).
   * Doomed, or notAttack: none.
   */
  pickAttack(t) {
    const info = this.src?.info || {};
    if ((this.status.second & MOB_DOOM_BIT) || Number(info.notAttack) || !this.attacks.length) return null;
    const body = this.bodyOf?.(t) ?? (t.kind === 'Mob' ? t.hitBox() : { left: t.x - 22, right: t.x + 22, top: t.y - 65, bottom: t.y });
    if (!body) return null;
    const kind = t.kind === 'Mob' ? 2 : t.puppet !== undefined ? 1 : 0;
    const f = this.attackFacing, noFlip = !!Number(info.noFlip), x = Math.round(this.x), y = Math.round(this.y);
    const mp = this.mp ?? (Number(info.maxMP) || 0);
    let total = 0;
    while (this.src[`attack${total + 1}`]) total++;
    const ok = [];
    for (const a of this.attacks) {
      const ai = a.info, r = ai.range || {};
      if (this.doFirstOnly && !Number(ai.doFirst)) continue;
      if (Number(ai.inactive) || (Number(ai.conMP) || 0) > mp || Number(ai.specialAttack)) continue;
      if (kind === 0 && !Number(ai.magic) && Number(this.spawn?.id) !== 9400594 && this.targetHidden?.(t)) continue;
      if (info.selfDestruction && a.index === total - 1) continue;
      let side = null, data = 0;
      if (a.type === 0) {
        const L = this.attackBox(a, 1), R = this.attackBox(a, 0);
        side = f ? (boxesMeet(L, body) ? 1 : !noFlip && boxesMeet(R, body) ? 0 : null) : boxesMeet(R, body) ? 0 : boxesMeet(L, body) ? 1 : null;
      } else if (a.type === 1 || a.type === 2) {
        const spx = Number(r.sp?.[0]) || 0, sy = y + (Number(r.sp?.[1]) || 0), range = Number(r.r) || 0;
        const L = () => wedgeMeets(x + spx, x + spx - range, sy, body), R = () => wedgeMeets(x - spx, x - spx + range, sy, body);
        side = f ? (L() ? 1 : !noFlip && R() ? 0 : null) : R() ? 0 : L() ? 1 : null;
        if (side !== null && a.type === 1) data = this.aimData?.(t) ?? 0;
        if (side !== null && a.type === 2) {
          // the near side of its body, 10px in (its middle when that is nearer), at the start point's height kept
          // 10px inside its top and bottom - its middle when the start is between those
          const mid = Math.trunc((body.left + body.right) / 2);
          const tx = f ? Math.max(body.right - 10, mid) : Math.min(body.left + 10, mid);
          const ty = sy < body.top + 10 ? body.top + 10 : sy > body.bottom - 10 ? body.bottom - 10 : Math.trunc((body.top + body.bottom) / 2);
          data = ((ty & 0xffff) << 16) | (tx & 0xffff);
        }
      } else if ((a.type === 3 || a.type === 4) && performance.now() - (this.areaAt ?? -Infinity) > 2499) {
        const start = Number(r.start) || 0, count = Number(r.areaCount) || 0, most = Number(r.attackCount) || 0;
        const lt = r.lt || [0, 0], rb = r.rb || [0, 0], w = rb[0] - lt[0], s = f ? 1 : -1;
        // (facing right the span comes out turned over, and meets nothing)
        const span = { left: x + s * w * start, right: x + s * (start + count) * w, top: y + lt[1], bottom: y + rb[1] };
        if (!boxesMeet(span, body)) continue;
        for (const k of areaPicks(start, count, most)) {
          const cx = s * (k * w + Math.trunc(w / 2)) + x;
          if (a.type === 4 || this.floorNear(cx, y - 100, y + 100) !== null) data |= 1 << ((k - start) & 31);
        }
        if (data) side = f;
      }
      if (side !== null) ok.push({ a, facing: noFlip ? 1 : side, data });
    }
    return ok.length ? ok[Math.floor(Math.random() * ok.length)] : null;
  }
  /**
   * An attack starting, its own or its controller's (as the client takes either), facing `f`, aimed by `data`: what
   * it will strike, each at its time from now (stepLands). A box at attackAfter (type 0, its lt/rb from where it
   * stands); a shot (1) at attackAfter on the one it was aimed at, if at the start that one was within its range
   * (+10) of its start point; a ball (2, only with ball art) flying from its start point toward data's point for its
   * whole range r, from attackAfter for r x 600 / bulletSpeed ms, held to a slope of 0.6 when it would climb or drop
   * one whole step or more for each across; area spots (3, 4) for data's bits, at most attackCount, each centred
   * (start + i + 1/2) widths out, on a floor within 100px up or down (type 3; none, no spot) or at its height. None
   * while Doomed.
   */
  registerAttack(a, f, data) {
    const out = [], info = a.info, r = info.range || {}, at = Number(info.attackAfter) || 0;
    if (this.status.second & MOB_DOOM_BIT) return out;
    const x = Math.round(this.x), y = Math.round(this.y), sx = x + (f ? 1 : -1) * (Number(r.sp?.[0]) || 0), sy = y + (Number(r.sp?.[1]) || 0);
    if (a.type === 0) out.push({ a, type: 0, at, rect: this.attackBox(a, f), age: 0 });
    else if (a.type === 1) {
      const b = this.aimedBody?.(data);
      if (b) {
        const mid = Math.trunc((b.left + b.right) / 2);
        const nx = f ? Math.max(b.right - 10, mid) : Math.min(b.left + 10, mid), ny = Math.min(Math.max(sy, b.top), b.bottom);
        if (Math.hypot(nx - sx, ny - sy) > Math.abs(Number(r.r) || 0) + 10) return out;
      }
      out.push({ a, type: 1, at, data, age: 0 });
    } else if (a.type === 2) {
      if (!info.ball) return out;
      let tx = (data << 16) >> 16, ty = data >> 16, fwd = f ? sx - tx : tx - sx, dy = ty - sy;
      if (fwd <= 0) { tx = f ? sx - 1 : sx + 1; ty = sy; dy = 0; fwd = 1; }
      if (Math.abs(Math.trunc(dy / fwd)) > 0.6) { ty = Math.trunc(sy + (dy > 0 ? fwd : -fwd) * 0.6); dy = ty - sy; }
      const range = Number(r.r) || 0, k = range / Math.sqrt(fwd * fwd + dy * dy);
      const ex = Math.trunc((tx - sx) * k + sx), ey = Math.trunc(dy * k + sy);
      const ms = Math.trunc((range * 600) / (Number(info.bulletSpeed) || 100));
      out.push({ a, type: 2, ball: true, start: at, end: at + ms, sx, sy, ex, ey, age: 0 });
    } else if (a.type === 3 || a.type === 4) {
      const start = Number(r.start) || 0, count = Number(r.areaCount) || 0, most = Number(r.attackCount) || 0;
      const lt = r.lt || [0, 0], rb = r.rb || [0, 0], w = rb[0] - lt[0];
      for (let i = 0, n = 0; i < count && n < most; i++) {
        if (!(data & (1 << (i & 31)))) continue;
        const cx = x + ((start + i) * w + Math.trunc(w / 2)) * (f ? 1 : -1);
        const fy = a.type === 3 ? this.floorNear(cx, y - 100, y + 100) : y;
        if (fy === null) continue;
        const rect = f ? { left: cx + lt[0], right: cx + rb[0], top: fy + lt[1], bottom: fy + rb[1] } : { left: cx - rb[0], right: cx - lt[0], top: fy + lt[1], bottom: fy + rb[1] };
        out.push({ a, type: a.type, at, rect, warn: { x: rect.left + Math.trunc(w / 2), y: rect.bottom }, age: 0 });
        this.areaAt = performance.now(); n++;
      }
    }
    return out;
  }
  /** Its attacks' strikes come due: a ball is where it is along its line while it flies (onBall), the rest land once (onAttackLand). */
  stepLands(ms) {
    for (const e of this.lands) {
      e.age += ms;
      if (e.ball) {
        if (e.age >= e.end) e.done = true;
        else if (e.age >= e.start) {
          const k = (e.age - e.start) / Math.max(1, e.end - e.start);
          this.onBall?.(this, e, Math.round(e.sx + (e.ex - e.sx) * k), Math.round(e.sy + (e.ey - e.sy) * k));
        }
      } else if (e.age >= e.at) { e.done = true; this.onAttackLand?.(this, e); }
    }
    this.lands = this.lands.filter((e) => !e.done);
  }
  /** Gone in its own blast: what has yet to land lands now (a ball still to fly goes with it). */
  landNow() {
    for (const e of this.lands) if (!e.ball && !e.done) { e.done = true; this.onAttackLand?.(this, e); }
    this.lands = [];
  }
  /**
   * Statuses (CMob's temporary stats): `first` / `second` are MonsterStatus mask bits, all from skill `source`,
   * whose art (`anim` looping on it, an `icon` for a monster's own buff) shows while any of them lasts.
   */
  addStatus(first, second, source, art = {}) {
    if (this.state === 'die1') return;   // a status that arrives after it died doesn't take
    // a status set again replaces what it had: its old art goes, and the new art goes in last (the icon row's end)
    for (const [src, o] of this.statusArt) { o.first &= ~first; o.second &= ~second; if (!o.first && !o.second) this.statusArt.delete(src); }
    this.status.first |= first; this.status.second |= second;
    const e = this.statusArt.get(source) || { first: 0, second: 0 };
    e.first |= first; e.second |= second;
    const { value, ...rest } = art; Object.assign(e, rest);
    if (second & MOB_SPEED) e.speed = value;
    this.statusArt.set(source, e);
    if (e.turn) this.turnNow();
  }
  removeStatus(first, second) {
    this.status.first &= ~first; this.status.second &= ~second;
    let turned = false;
    for (const [src, e] of this.statusArt) { e.first &= ~first; e.second &= ~second; if (!e.first && !e.second) { turned ||= !!e.turn; this.statusArt.delete(src); } }
    if (turned) this.turnNow();
  }
  /** A turning status came or went: the shared counter starts again at 1 and this monster moves on to its next one. */
  turnNow() { STATUS_TURN.n = 1; this.turnAt = (this.turnAt || 0) + 1; this.turnAcc = 0; }
  /** The turning status art showing now (STATUS_TURN), or null. */
  get turnShown() {
    const list = [...this.statusArt.values()].filter((e) => e.turn);
    return list.length ? list[(this.turnAt || 0) % list.length] : null;
  }
  /** Its statuses' art over its head (poison bubbles, stun stars...), and its own buffs' icons in a row above. */
  drawStatus(ctx, cam, assets, node) {
    if (!this.statusArt.size && !this.beaconMark) return;
    const head = node?.head;
    const right = this.facesRight;
    const hx = this.x + (head ? (right ? -head[0] : head[0]) : 0) - cam.x;
    const hy = this.y + (head ? head[1] : 0) - cam.y;   // a frame without a head point: at the feet
    // Homing Beacon's mark, over its head
    const bm = this.beaconMark?.node, bimg = bm && assets.image(bm);
    if (bimg) { const bo = bm.origin || [0, 0]; ctx.drawImage(bimg, Math.round(hx - bo[0]), Math.round(hy - bo[1])); }
    const icons = [], shown = this.turnShown;
    // where a skill's status art sits, by its pos; and drawn turned with the monster (it is drawn facing left)
    const at = (pos) => {
      const box = typeof this.hitBox === 'function' ? this.hitBox(true) : null;
      if (pos === 1) return [this.x - cam.x, this.y - cam.y];
      if (pos === 2 || !box) return [hx, hy];
      if (pos === 3) return [(box.left + box.right) / 2 - cam.x, (box.top + box.bottom) / 2 - cam.y];
      return [Math.min(Math.max(this.x, box.left), box.right) - cam.x, Math.min(Math.max(this.y, box.top), box.bottom) - cam.y];
    };
    const put = (n, x, y, turn) => {
      const no = n.origin || [0, 0];
      if (!turn) { assets.draw(ctx, n, Math.round(x - no[0]), Math.round(y - no[1])); return; }
      ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(-1, 1); assets.draw(ctx, n, -no[0], -no[1]); ctx.restore();
    };
    for (const e of this.statusArt.values()) {
      if (e.own && !e.doom) {
        const n = e.anim?.done || (e.turn && e !== shown) ? null : e.anim?.node;
        if (n) put(n, ...at(e.pos), right);
        for (const l of e.layers || []) { const ln = l.anim.done ? null : l.anim.node; if (ln) put(ln, ...at(l.pos), right); }
        const icon = e.icon && assets.image(e.icon);
        if (icon) icons.push([e.icon, icon]);
        continue;
      }
      // a one-shot animation (Doom's puff) is gone once played; Doom's puff is at the feet, everything else over the
      // head; of the turning ones only the one whose turn it is
      const n = e.anim?.done || (e.turn && e !== shown) ? null : e.anim?.node;
      const [ax, ay] = e.doom ? [this.x - cam.x, this.y - cam.y] : [hx, hy];
      if (n) { const no = n.origin || [0, 0]; assets.draw(ctx, n, Math.round(ax - no[0]), Math.round(ay - no[1])); }
      const m = this.doomArt === e.doom && e.doom?.mark?.node, mark = m && assets.ready(m);
      if (mark) {
        const mo = m.origin || [0, 0];
        ctx.save(); ctx.globalAlpha *= e.doom.mark.alpha;
        assets.draw(ctx, m, Math.round(hx - mo[0]), Math.round(hy - mo[1]));
        ctx.restore();
      }
      const icon = e.icon && assets.image(e.icon);
      if (icon) icons.push([e.icon, icon]);
    }
    // icons four to a row, 16px apart and centred on the head; each further row 16px higher
    const n = icons.length, full = n - (n % 4);
    icons.forEach(([node, img], i) => {
      const row = Math.floor(i / 4), inRow = i < full ? 4 : n % 4, io = node.origin || [0, 0];
      const dx = Math.trunc(((i % 4) - (inRow - 1) * 0.5) * 16), dy = 16 - row * 16;
      ctx.drawImage(img, Math.round(hx + dx - io[0]), Math.round(hy + dy - io[1]));
    });
  }
  /** Its speed now: a Speed status (Slow's negative value) is added to its own speed stat before the conversion. */
  /**
   * Its walking speed: the character's walk speed (125px/s) times its speed stat over 100, held to 10-140 - its
   * chaseSpeed while it chases if it has a chase pose, plus a Speed status (Slow's negative value). Doomed, the
   * Blue Snail's.
   */
  get walkSpeed() {
    const doom = this.doomArt;
    const base = doom ? Math.max(0, Math.min(140, (doom.speed ?? 0) + 100)) : this.aggro && this.anims.chase ? this.chaseSpeedStat : this.speedStat;
    return (PHYS.walk * Math.max(10, Math.min(140, base + this.speedMod))) / 100;
  }
  /** Its flying speed: 200px/s (the map's flySpeed) times its flySpeed over 100, held to 10-140 the same way. */
  get flySpeed() { return ((this.swimming() ? PHYS.swimSpeed : 200) * Math.max(10, Math.min(140, this.flySpeedStat + this.speedMod))) / 100; }
  /** In water: 0.9 of its walking speed, a jump of 0.7, swimming (140px/s) rather than flying (200px/s). */
  swimming() { return this.footholds.swimming(this.x, this.y); }
  get speedMod() {
    let mod = 0;
    if (this.status.second & MOB_SPEED) for (const e of this.statusArt.values()) if (e.second & MOB_SPEED) mod = e.speed || 0;
    return mod;
  }
  /** Doomed: once the puff has played, it is drawn (and walks) as the Blue Snail. */
  get doomArt() { for (const e of this.statusArt.values()) if (e.doom) return e.doom; return null; }
  /** Frozen, stunned or caught in a Shadow Web: it can't move or attack until that wears off. */
  get held() { return !!(this.status.second & (MOB_STUN | MOB_FREEZE | MOB_WEB)); }
  get frozen() { return !!(this.status.second & MOB_FREEZE); }
  /** Its tint now: of its statuses in the order they came, the last one whose skill tints (statusTint); null for none. */
  get tint() {
    let c = null;
    for (const src of this.statusArt.keys()) c = statusTint(src) ?? c;
    return c;
  }

  /** Cast monster skill `skill` at `level`: its skillN animation (if it has one), then the server applies it. */
  playSkill(skill, level) {
    const entry = this.mobSkills.find((s) => s.skill === skill && (s.level === level || !level)) || { skill, level, action: 1 };
    const anim = this.anims[`skill${entry.action || 1}`];
    this.recoil = 0;
    this.actionStance = this.stance;
    if (anim) { this.setState(`skill${entry.action || 1}`); anim.reset(); this.attacking = { a: null, t: 0 }; }
    this.onSkill?.(this, entry);
  }
  /** Its skill16, played once by itself; false without one. */
  playSkill16() {
    const anim = this.anims.skill16;
    if (!anim) return false;
    this.recoil = 0; this.setState('skill16'); anim.reset(); this.attacking = { a: null, t: 0 };
    return true;
  }
  /**
   * Start attack number `index` (0 = attack1), facing `facing` (1 left, 0 right), aimed by `data` (pickAttack): its
   * animation plays, and what it will strike is set going (registerAttack).
   */
  playAttack(index, facing = this.attackFacing, data = 0) {
    const a = this.attacks.find((x) => x.index === index) || { n: index + 1, index, info: this.src[`attack${index + 1}`]?.info || {}, type: 0 };
    if (!this.anims[`attack${a.n}`]) return;
    this.recoil = 0;
    this.actionStance = this.stance;
    this.setState(`attack${a.n}`); this.anims[`attack${a.n}`].reset();
    this.attacking = { a, t: 0, facing, data };
    const lands = a.info.range ? this.registerAttack(a, facing, data) : [];
    this.lands.push(...lands);
    this.onAttack?.(this, a, lands);
  }

  /**
   * As the client's controller does it: once the server's answer to its latest move came with the go-ahead (the
   * controller holds its aggro) and none of its own poses is playing, it tries every frame - a skill the server
   * offered first (no one to go after needed), then an attack on the one it goes after, turning to face them. Nothing
   * else spaces them out: each attack or skill is a move sent, and the next waits for that move's answer. (Offline,
   * with no server to answer, a few seconds apart.) The attack is the client's pick (pickAttack), turned the way it
   * reached. True when it started one.
   */
  tryAttack(dt) {
    let t = this.aggro;
    // a monster it was set on (Hypnotize) that has died is let go
    if (t?.kind === 'Mob' && (!t.alive || t.dying)) { this.aggro = this.chased = null; t = null; }
    if (this.attacking) return false;
    if (this.online ? !this.moveAggro || this.moveWait : (this.attackT -= dt) > 0) return false;
    if (this.nextSkill) { const s = this.nextSkill; this.nextSkill = null; this.doFirstOnly = false; this.playSkill(s.skill, s.level); return true; }
    if (!t || t.reach || !this.attacks.length) return false;
    const pick = this.pickAttack(t);
    if (!pick) { this.attackT = 0.3; return false; }
    this.attackT = 2.5 + Math.random() * 2;
    this.doFirstOnly = false;
    this.facingRight = pick.facing === 0;
    this.playAttack(pick.a.index, pick.facing, pick.data);
    return true;
  }
  /**
   * MOVE_LIFE's first byte, as the client fills it: 1 when it goes after someone, 7 times in 10 (every time on its
   * first move under this controller, which also sets 0x10). The server offers a skill only with this byte 0.
   */
  moveNibbles() {
    const first = !this.movedOnce;
    this.movedOnce = true;
    return (first ? 0x10 : 0) | (this.aggro && (first || Math.random() * 100 < 70) ? 1 : 0);
  }

  /**
   * An NPC idles. One that walks plays the stretches it is sent (see npcPlan); one we control that stays put asks
   * the server before it acts (npcAsk); any other, every 3-9s while no line is up and no action plays, does one thing
   * at random: one of its actions, saying one of that action's lines if it has any, or one of its own lines (up for
   * 5s; none while it has a quest icon). An action plays once, then it stands or walks again.
   */
  npcStep(dt) {
    if (this.chat && (this.chat.t -= dt) <= 0) this.chat = null;
    if (this.acting && this.anims[this.acting]?.done !== false) { this.acting = null; this.setState(this.walkPose || 'stand'); }
    if (this.walks && (this.onNpcAction || !this.online)) { this.actT -= dt; this.playPath(dt); return; }
    if (this.walks) { this.playPath(dt); return; }
    if (this.onNpcAction) this.npcAsk(dt);
    else if (!this.online && (this.actT -= dt) <= 0 && !this.chat && !this.acting && this.picks.length) {
      this.actT = 3 + Math.random() * 6;
      const p = this.picks[Math.floor(Math.random() * this.picks.length)];
      if (this.anims[p.action]) { this.acting = p.action; this.setState(p.action); }
      if (p.lines.length && !this.questIcon) this.chat = { text: p.lines[Math.floor(Math.random() * p.lines.length)], t: 5 };
    }
    if (!this.acting) this.setState('stand');
  }
  /**
   * The client's pick, once its 3-9s wait is up with no line up and no action playing (the wait starts again): a
   * number below 50, taken modulo its actions (but the special ones) and lines together. An action (not the shop) goes
   * as 2 + its place, with one of its own lines if it has any; otherwise that line of its own. Null when not yet.
   */
  npcPick() {
    if (this.actT > 0 || this.chat || this.acting) return null;
    this.actT = (3000 + Math.floor(Math.random() * 6000)) / 1000;
    const L = this.npcLists, n = L ? L.actions.filter((a) => !a.special).length : 0, m = L ? L.lines.length : 0;
    if (!(n + m)) return null;
    const r = npcRoll() % (n + m);
    if (r < n && !L.actions[r].shop) { const k = L.actions[r].lines.length; return { action: r + 2, chat: k ? npcRoll() % k : -1 }; }
    return { action: -1, chat: r - n };
  }
  /** An NPC we control that stays put: its pick goes out as NPC_ACTION, and nothing more until the server sends it back. */
  npcAsk(dt) {
    this.actT -= dt;
    if (this.npcWaiting) return;
    const pick = this.npcPick();
    if (!pick) return;
    this.npcWaiting = true;
    this.onNpcAction(this, pick.action, pick.chat);
  }
  /**
   * NPC_ACTION back from the server: play that action (from 2) and say that line, or say that line of its own (-1);
   * for one that walks, the stretch it carries is queued to be walked.
   */
  npcActed(action, chat, start = null, moves = null) {
    this.npcWaiting = false;
    const L = this.npcLists;
    const say = (lines) => { if (chat >= 0 && chat < lines.length && !this.questIcon) this.chat = { text: lines[chat], t: 5 }; };
    if (L && action === -1) say(L.lines);
    else if (L) {
      const a = L.actions[action - 2];
      if (a) { if (this.anims[a.action]) { this.acting = a.action; this.setState(a.action); } say(a.lines); }
    }
    if (moves && this.walks) this.applyMovement(start, moves);
  }
  /**
   * A walking NPC we control works out its next stretch, as the client does, on a stand-in that carries on from where
   * its last stretch ended: its pick (an action and line, or none); for an action, a stop and a still stretch as long
   * as the action's frames (180ms a frame unless it says); then its walk, a 90ms step every third 30ms tick (55 ticks
   * at most), until a second is planned with some of it on the ground. The stretch goes out with NPC_ACTION and is
   * walked only when the server sends it back (offline, at once).
   */
  npcPlan() {
    const S = (this.npcSim ??= { x: this.x, y: this.y, fh: this.fh, v: 0, dir: 0, count: 0, acc: 0, stance: this.facingRight ? 4 : 5 });
    const pick = this.npcPick() || { action: -1, chat: -1 };
    const start = { x: Math.trunc(S.x), y: Math.trunc(S.y) }, moves = [];
    let ms = 0;
    // a point where it is (speeds as it goes along its floor), merged into the one before while its floor, pose and
    // the signs of its speeds stay the same
    const record = (dur) => {
      const f = S.fh, vx = Math.trunc(S.v), vy = Math.trunc(f && f.x2 > f.x1 ? (S.v * (f.y2 - f.y1)) / (f.x2 - f.x1) : 0);
      const e = { cmd: 0, x: Math.trunc(S.x), y: Math.trunc(S.y), vx, vy, fh: f?.id || 0, stance: S.stance, duration: dur }, l = moves[moves.length - 1];
      if (l && l.cmd === 0 && l.fh === e.fh && l.stance === e.stance && Math.sign(l.vx) === Math.sign(vx) && Math.sign(l.vy) === Math.sign(vy)) Object.assign(l, { ...e, duration: l.duration + dur });
      else moves.push(e);
      ms += dur;
    };
    if (pick.action !== -1) {
      const a = this.npcLists?.actions[pick.action - 2], anim = a && this.anims[a.action];
      const pause = anim ? anim.frames.reduce((t, f) => t + (Number(f.delay) || 180), 0) : 0;
      S.v = 0;
      moves.push({ cmd: 2, rx: 0, ry: 0, stance: S.stance, duration: 0 });
      for (let t = 0; t < pause; t += 30) record(Math.min(30, pause - t));
    }
    const ready = () => moves.length && ms >= 1000 && moves.some((m) => m.cmd === 0 && m.fh);
    for (let n = 0; n < 55 && !ready(); n++) {
      if ((S.acc += 30) < 90) continue;
      S.acc -= 90;
      this.npcWalkStep(S);
      record(90);
    }
    if (!this.online) { this.npcActed(pick.action, pick.chat); this.queueOwn(moves); return; }
    this.npcWaiting = true;
    this.onNpcAction?.(this, pick.action, pick.chat, start, moves);
  }
  /**
   * One 90ms step of a walking NPC's stand-in: once its count runs out it walks 1 time in 5 (0.5-1.5s, either way) or
   * stands (1-3s); it speeds up and brakes as a character walking does, at its speed; it stays within rx0-rx1 and on
   * its chain of floors (stopped at either); held up where it was, it turns back.
   */
  npcWalkStep(S) {
    const rnd = (n) => Math.floor(Math.random() * n), dt = 0.09, sp = this.spawn;
    if (S.count < 1) {
      if (rnd(5) === 0) { S.count = Math.floor((rnd(1000) + 500) / 90); S.dir = rnd(2) ? -1 : 1; }
      else { S.dir = 0; S.count = Math.floor((rnd(2000) + 1000) / 90); }
    }
    S.count--;
    S.stance = S.dir ? 2 | (S.dir < 0 ? 1 : 0) : 4 | (S.stance & 1);
    if (!S.fh) return;
    const v0 = S.v, x0 = S.x;
    S.v = groundVelocity(v0, S.dir, S.fh, this.footholds.fs || 1, this.speed, false, dt);
    const want = S.x + ((v0 + S.v) / 2) * dt, to = Math.max(sp.rx0 ?? -Infinity, Math.min(sp.rx1 ?? Infinity, want));
    if (to !== want) S.v = 0;
    let dx = to - S.x;
    for (let guard = 0; guard < 16 && dx; guard++) {
      const f = S.fh, nx = S.x + dx;
      if (nx >= f.x1 && nx <= f.x2) { S.x = nx; S.y = Footholds.yAt(f, nx); break; }
      const right = dx > 0, nb = this.footholds.get(right ? f.next : f.prev);
      S.x = right ? f.x2 : f.x1; S.y = right ? f.y2 : f.y1; dx = nx - S.x;
      if (nb && nb.x1 < nb.x2) { S.fh = nb; continue; }
      S.v = 0; break;   // the chain ends (or a wall): it stops at its end
    }
    if (S.dir && S.x === x0) S.dir = -S.dir;
  }

  /**
   * The AI of one that stays put: once its wait is up it turns to face whoever it is going after, then waits
   * 8-13 steps again.
   */
  aiStay() {
    if (this.aiT > 0) { this.aiT--; return; }
    const t = this.aggro;
    if (!t) return;
    this.aiT = aiSteps(800, 400);
    this.facingRight = this.x <= t.x;
  }
  /**
   * The AI of one that walks. Left alone, when its wait is up it walks left, walks right or stands (picked evenly)
   * for 11-33 steps. Going after someone it decides every 8-13 steps: toward them when it was standing or they are
   * 100px or more away across, otherwise on the way it was going, unless it stands right at one of the map's sides
   * (then away from it).
   */
  aiWalk() {
    if (this.aiT < 1) {
      const t = this.aggro;
      if (!t) { this.aiT = aiSteps(1000, 2000); this.aiDir = rnd(3) - 1; }
      else { this.aiT = aiSteps(800, 400); this.aiChase(t); }
      this.setInput(this.aiDir);
    }
    this.aiT--;
  }
  /** Which way to go after `t`, as both walking AIs decide it. */
  aiChase(t) {
    if (!this.aiDir || Math.abs(Math.trunc(this.x - t.x)) > 99) this.aiDir = this.x <= t.x ? 1 : -1;
    else if (this.x === this.footholds.wallL) this.aiDir = 1;
    else if (this.x === this.footholds.wallR) this.aiDir = -1;
  }
  /**
   * The AI of one that walks and jumps (on the ground; in the air it only counts its wait down):
   * - after a jump of its own that didn't lift it, it turns round;
   * - a wall rising ahead within 40px along its floor makes it jump while its wait isn't up; right against it
   *   (within 1px of its floor's end) it turns round instead;
   * - left alone, when its wait is up it jumps one time in five, otherwise walks left, right or stands for 11-33 steps;
   * - going after someone on another group of footholds above it, while it stands within that group's reach, it
   *   jumps one time in three each step (its wait gone); otherwise it decides every 8-13 steps as one that walks.
   */
  aiJump() {
    const f = this.fh;
    if (!f) { this.aiT--; return; }
    if (this.jumpAsked) {
      this.jumpAsked = false;
      if (this.dir && Math.trunc(this.y) === this.jumpY) this.setInput(-this.dir);
    }
    const look = this.footholds.ahead(f, this.dir, this.alongFh(), 40);
    if (look && this.dir && !(look.ux > 0) && look.uy * this.dir < 0) {
      const nb = this.footholds.get(this.dir < 0 ? f.prev : f.next), at = this.alongFh();
      if (nb && !(nb.ux > 0) && nb.uy * this.dir < 0 && ((this.dir < 0 && at < 1) || (this.dir > 0 && at > f.len - 1))) this.setInput(-this.dir);
      else if (this.aiT >= 1) { this.askJump(true); this.aiT--; return; }
    }
    const t = this.aggro;
    if (!t) {
      if (this.aiT < 1) {
        if (rnd(5) === 0) this.jumpNow();
        else { this.aiT = aiSteps(1000, 2000); this.aiDir = rnd(3) - 1; this.setInput(this.aiDir); }
      }
      this.aiT--; return;
    }
    if (this.aiT > 0) {
      const tz = t.fh ? t.fh.zMass : t.zMass, r = tz !== undefined && tz !== f.zMass && t.y < this.y ? this.footholds.flyGroups().range.get(tz) : null;
      if (r && this.x > r[0] && this.x < r[1] && rnd(3) === 0) { this.aiDir = 0; this.aiT = 0; this.askJump(true); this.aiT--; return; }
      if (this.aiT > 0) { this.aiT--; return; }
    }
    this.aiT = aiSteps(800, 400);
    this.aiChase(t);
    this.setInput(this.aiDir);
    this.aiT--;
  }
  /** The way it is pushed (-1, 0, 1): it faces that way and walks (its chase pose when chasing), or stands. */
  setInput(d) {
    this.dir = d;
    if (this.fh) this.walkState();
    else if (d) this.facingRight = d > 0;
  }
  /** Walking (its chase pose when it has one and is chasing) or standing, facing the way it goes. */
  walkState() {
    if (this.dir) this.facingRight = this.dir > 0;
    this.setState(!this.dir ? 'stand' : this.aggro && this.anims.chase ? 'chase' : 'move');
  }
  /** How far along its floor it stands. */
  alongFh() { const f = this.fh; return f ? Math.hypot(this.x - f.x1, this.y - f.y1) : 0; }
  /** A jump for its next step (from its AI: `ai`, remembering the height it asked at). */
  askJump(ai) { this.jumpKey = true; this.jumpAsked = ai; if (ai) this.jumpY = Math.trunc(this.y); }
  /**
   * A jump from where it stands: lifted 1px off its floor, up at the jump speed (0.7 of it in water). Pushed one
   * way, it goes at least 0.8 of its walking speed that way (its walking speed up or down a slope going with it more
   * or less, by the slope's steepness), and no faster than that speed.
   */
  jumpNow() {
    const f = this.fh;
    if (!f) return;
    this.fh = null; this.y = Math.floor(this.y - 1);
    this.vy = -PHYS.jump * (this.swimming() ? 0.7 : 1);
    if (this.dir) {
      const max = this.walkSpeed * (1 + f.uy * f.uy * (this.dir * f.uy >= 0 ? 1 : -1)), v = this.vx || 0;
      let vx = this.dir * v < max * 0.8 ? v + this.dir * max * 0.8 : v;
      if (this.dir * vx > max) vx = this.dir * max;
      this.vx = vx;
    }
    this.setState(this.anims.jump ? 'jump' : 'move');
    this.onJump?.(this);
  }
  /**
   * Where one that jumps may be across (lo, hi): from the left of the group of footholds it was placed on, or of
   * group `z` if further, to the right of the further of the two - each group's footholds, walls too - and 20px in
   * from each side when that leaves more than 40px.
   */
  jumpRange(z) {
    const R = this.footholds.flyGroups().range, home = R.get(this.homeZ), cur = z === undefined ? null : R.get(z);
    let lo = Math.min(cur ? cur[0] : Infinity, home ? home[0] : Infinity), hi = Math.max(cur ? cur[1] : -Infinity, home ? home[1] : -Infinity);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
    if (hi - lo > 40) { lo += 20; hi -= 20; }
    return [lo, hi];
  }
  /** In the air, held inside its range: put back at the side it passed, turning that way if its AI means to go. */
  holdInRange(x, lim) {
    if (!lim) return x;
    if (x < lim[0]) { if (this.aiDir) this.setInput(1); return lim[0]; }
    if (x > lim[1]) { if (this.aiDir) this.setInput(-1); return lim[1]; }
    return x;
  }
  /** Stopped at an edge while chasing: it gives the chase up within 3-6s. */
  shortenChase() { if (this.aggro) this.chaseT = Math.min(this.chaseT, (3000 + rnd(3000)) / 1000); }
  /**
   * 90ms of walking along its floor, `type` 1 walking, 2 walking and jumping, a floor at a time. At a floor's end it
   * goes on onto the next floor of its chain; at a rising wall it stops against it; off a ledge or the chain's end it
   * falls, still going its way. But on each floor it walks onto, first:
   * - one that walks turns round 20px before the end of its floor when what comes next isn't a floor (put back at
   *   20px from that end);
   * - one that jumps keeps within its range (see jumpRange): past it, it is put back on the range's side and turns
   *   round. Inside it, at its floor's end: a ledge dropping away it walks off when no one it is going after is on
   *   another group and its range reaches beyond; otherwise (a rising wall, nothing further, a ledge it doesn't take)
   *   it stays where it was and jumps next step - unless it is going after someone below it, when half the time it
   *   walks on (and off).
   * Turning round only turns it when its AI means to go somewhere.
   */
  walkOn(dt, type, dx, v1, t0 = 0) {
    // its floor is the one under it (watching another's path, it can still have the floor its next point is on)
    if (this.x < this.fh.x1 || this.x > this.fh.x2) { const f = this.footholds.below(this.x, this.y - 5, 60); if (f) this.fh = f; }
    const turn = () => { this.vx = 0; if (this.aiDir) this.setInput(dx <= 0 ? 1 : -1); this.shortenChase(); };
    const was = { x: this.x, y: this.y, fh: this.fh, zMass: this.zMass, vx: this.vx };
    const whole = Math.abs(dx) || 1;
    this.vx = v1;
    for (let guard = 0; guard < 16; guard++) {
      const f = this.fh, nx = this.x + dx, right = dx > 0;
      const nb = this.footholds.get(right ? f.next : f.prev), onward = !!nb && nb.ux > 0;
      if (type === 1) {
        const at = (nx - f.x1) / f.ux;
        if (!onward && ((right && f.len - at < 20) || (!right && at < 20))) {
          const a = Math.max(0, Math.min(f.len, right ? f.len - 20 : 20));
          this.x = f.x1 + f.ux * a; this.y = f.y1 + f.uy * a; turn(); return;
        }
      } else if (type === 2) {
        const lim = this.jumpRange(f.zMass);
        if (lim && (nx < lim[0] || nx > lim[1])) {
          if (this.footholds.walk(this, (nx <= lim[1] ? lim[0] : lim[1]) - this.x) === 'edge') this.vy = 0;
          turn(); return;
        }
        if (lim && (nx < f.x1 || nx > f.x2)) {
          const t = this.aggro, tz = t && (t.fh ? t.fh.zMass : t.zMass);
          const ledge = !!nb && !onward && nb.uy * dx > 0 && (!t || tz === f.zMass) && ((!right && lim[0] < f.x1) || (right && f.x2 < lim[1]));
          if (this.dir && !onward && !ledge && (!t || t.y <= this.y || rnd(2) === 0)) { Object.assign(this, was); this.askJump(false); return; }
        }
      }
      if (nx >= f.x1 && nx <= f.x2) { this.x = nx; this.y = Footholds.yAt(f, nx); this.zMass = f.zMass; return; }
      // to this floor's end, then on
      const endX = right ? f.x2 : f.x1;
      this.x = endX; this.y = right ? f.y2 : f.y1; dx = nx - endX;
      if (onward) {
        // the point the client ends where it walks onto the next floor: there, after its share of the step
        const [cvx, cvy] = pathSpeed(this);
        (this.crossings ??= []).push({ ms: t0 + Math.round(dt * 1000 * Math.min(1, Math.max(0, 1 - Math.abs(dx) / whole))), x: Math.trunc(this.x), y: Math.trunc(this.y), vx: cvx, vy: cvy, fh: f.id });
        this.fh = nb; continue;
      }
      if (nb && nb.x1 === nb.x2 && (right ? nb.y2 < nb.y1 : nb.y1 < nb.y2)) { this.vx = 0; return; }   // a rising wall
      this.fh = null; this.x += dx; this.vy = 0; return;   // off the ledge
    }
  }

  draw(ctx, cam, assets) {
    if (this.respawnTimer > 0) return;
    // an NPC imitating a character: that character instead of its own art, with its name tag (its info/hideName only
    // holds until it has the character's look)
    if (this.drawAvatar) {
      const sx = snapPx(this.x - cam.x), sy = snapPx(this.y - cam.y);
      this.drawAvatar(ctx, sx, sy);
      if (this.name) {
        const { h } = nameTag(ctx, this.name, sx, sy + 4, '#ff0');
        if (this.func) nameTag(ctx, this.func, sx, sy + 4 + h + 1, '#ff0');
      }
      return;
    }
    if (this.appearing || this.unseen) return;
    const doomArt = this.doomArt, doom = doomArt?.[this.state === 'move' ? 'move' : 'stand']?.node;
    const node = doom && assets.ready(doom) ? doom : this.node;
    // (drawn straight from its file's sheet when it is packed in one; taken down at once, the next call gives another)
    const s = assets.slice(node);
    if (!s) return;
    const img = s.img, cx = s.x, cy = s.y, cw = s.w, ch = s.h;
    const o = node.origin || [0, 0];
    const sx = snapPx(this.x - cam.x), sy = snapPx(this.y - cam.y);
    ctx.save();
    // your own Monster Carnival team's are half see-through (the last 500ms of their fade in already): they can't be hit
    const ally = !!this.isAlly?.();
    if (this.fadeInAt !== undefined) {
      const k = (performance.now() - this.fadeInAt) / 800;
      if (k >= 1) delete this.fadeInAt;
      if (k < (ally ? 0.375 : 1)) ctx.globalAlpha *= Math.max(0, k); else if (ally) ctx.globalAlpha *= 0.5;
    } else if (ally) ctx.globalAlpha *= 0.5;
    ctx.translate(sx, sy);
    // info/noFlip art (e.g. a tutorial monster carrying a key sign) is never mirrored
    if (this.facesRight) ctx.scale(-1, 1);
    const tint = this.statusArt.size ? this.tint : null;
    if (tint) drawTinted(ctx, img, cx, cy, cw, ch, -o[0], -o[1], tint);
    else ctx.drawImage(img, cx, cy, cw, ch, -o[0], -o[1], cw, ch);
    ctx.restore();
    this.drawStatus(ctx, cam, assets, node);
    // a Maple TV's two screens, their top-left corners at info/MapleTVmsg and MapleTVad from its feet
    for (const s of this.tv ? [this.tv.msg, this.tv.ad] : []) {
      const scr = assets.image(s.anim.node);
      if (scr) ctx.drawImage(scr, sx + s.x, sy + s.y);
    }

    if (this.name && this.kind === 'Npc' && !this.hideName) {
      const { h } = nameTag(ctx, this.name, sx, sy + 4, '#ff0');
      if (this.func) nameTag(ctx, this.func, sx, sy + 4 + h + 1, '#ff0');
    }
  }

  /** Bounding box of the current frame in world space. */
  box() {
    const n = this.node; const o = n?.origin || [0, 0];
    const w = n?._w || 40, h = n?._h || 40;
    const left = this.facesRight ? this.x + o[0] - w : this.x - o[0];
    return { left, right: left + w, top: this.y - o[1], bottom: this.y - o[1] + h };
  }
  /**
   * Where the mouse finds an NPC: its info/dcLeft, dcTop, dcRight and dcBottom from its feet (22 to each side and 65
   * up without them), whichever way it faces, not its picture. One that is to imitate a character is found only once
   * it has the look. An NPC made in the editor has none of these in its data: its picture counts too.
   */
  pickBox() {
    const i = this.src?.info || {}, v = (k, d) => (i[k] === undefined ? d : Number(i[k]) || 0);
    if (Number(i.imitate) && !this.drawAvatar) return null;
    const x = Math.round(this.x), y = Math.round(this.y);
    const b = { left: x + v('dcLeft', -22), top: y + v('dcTop', -65), right: x + v('dcRight', 22), bottom: y + v('dcBottom', 0) };
    if (!String(this.node?._canvas || '').startsWith('_custom/')) return b;
    const p = this.box();
    return { left: Math.min(b.left, p.left), top: Math.min(b.top, p.top), right: Math.max(b.right, p.right), bottom: Math.max(b.bottom, p.bottom) };
  }
  /**
   * The body attacks and touches test against (the client's mob receiver): the frame's own lt/rb, which can be
   * far from the picture's size, mirrored when it faces right; a frame without one falls back to the picture.
   * withPrevious adds where it stood last frame, as target selection does, so one step can't carry it out of a swing.
   */
  /** Which way its art and reach face: right, unless it is noFlip (Horntail's and Zakum's parts never turn). */
  get facesRight() { return this.facingRight && !Number(this.src?.info?.noFlip); }
  /** Whether this frame has a body (lt/rb): one without (Papulatus pulling itself in, an invisible part) can't be struck or touch you. */
  get hasBody() { return !!(this.node?.lt && this.node?.rb); }
  /** Its body for what shows over it (damage numbers): this frame's lt/rb, or the last frame's that had one (a death pose has none). */
  bodyBox() {
    const n = this.node?.lt && this.node?.rb ? (this.lastBody = this.node) : this.lastBody;
    if (!n) return null;
    return this.facesRight ? { left: this.x - n.rb[0], right: this.x - n.lt[0], top: this.y + n.lt[1], bottom: this.y + n.rb[1] }
      : { left: this.x + n.lt[0], right: this.x + n.rb[0], top: this.y + n.lt[1], bottom: this.y + n.rb[1] };
  }
  hitBox(withPrevious = false) {
    const n = this.node;
    if (!n?.lt || !n?.rb) return this.box();
    this.lastBody = n;
    const at = (x, y) => (this.facesRight
      ? { left: x - n.rb[0], right: x - n.lt[0], top: y + n.lt[1], bottom: y + n.rb[1] }
      : { left: x + n.lt[0], right: x + n.rb[0], top: y + n.lt[1], bottom: y + n.rb[1] });
    const b = at(this.x, this.y);
    if (!withPrevious || this.prevX === undefined) return b;
    const p = at(this.prevX, this.prevY);
    return { left: Math.min(b.left, p.left), right: Math.max(b.right, p.right), top: Math.min(b.top, p.top), bottom: Math.max(b.bottom, p.bottom) };
  }
  /**
   * What of its body hurts on touch, as the client takes it: its box joined with where it was the frame before, drawn
   * in 25px at each side, 30 at the top and 10 at the bottom, but never past its middle (2px across at the least).
   * So a small monster's sides and top don't touch you: you can jump over a snail.
   */
  touchBox() {
    const b = this.hitBox(true), l = Math.round(b.left), r = Math.round(b.right), t = Math.round(b.top), bt = Math.round(b.bottom);
    const cx = Math.trunc((l + r) / 2), cy = Math.trunc((t + bt) / 2);
    return { left: Math.min(l + 25, cx - 1), right: Math.max(r - 25, cx + 1), top: Math.min(t + 30, cy - 1), bottom: Math.max(bt - 10, cy + 1) };
  }
}
