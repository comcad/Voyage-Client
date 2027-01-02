/**
 * Your movement: walking, jumping, falling, swimming, climbing, your stance and action, and sending your moves to the server.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { PHYS, accelerate, approach, groundVelocity, swimVelocity } from './physics.js';
import { ACTIONS } from '../data/data.js';
import { stanceByte } from '../net/proto.js';
import { CODE_TO_SC, ACTION } from '../input/keymap.js';
import { KeyCommands } from '../input/commands.js';
import { sfx } from '../data/audio.js';
import { config } from '../app/config.js';
import { CHARGE_BLOWS, HELD_SHOTS, DASH_TICK, COMBAT_STEP, HEROS_WILLS, WEAKEN, STUN, REVERSE, WINGS, FLASH_JUMPS } from '../game/shared.js';

/** The arrows' scancodes, for the key commands. */
const COMMAND_SC = { left: 0x4b, right: 0x4d, up: 0x48, down: 0x50 };
// portal types that fire on touch instead of the Up key (types 3 and 9 have their own checks, also off the floor)
const TOUCH_PORTALS = new Set([12, 13, 14]);
/** Shadow Shifter by job (Night Lord, Shadower); Meso Guard; Chakra. */
/** How much movement (ms) gathers before it goes to the server, as the client does. */
const MOVE_FLUSH = 500;

export class GameMovement {
  land(d) { d.landed = true; d.falling = false; d.cx = d.x; d.cy = d.y; d.angle = 0; d.phase = 0; }

  updatePlayer(dt) {
    this.clickedSkill = this.pendingSkill || 0; this.pendingSkill = 0;
    const p = this.player, map = this.map, fh = map.fh, inp = this.input, look = this.look;
    // a lone Ctrl or Alt held back in the Dojo goes through after 50ms
    if (this.dojoMod && performance.now() > this.dojoMod.t + 50) { const k = this.dojoMod.k; this.dojoMod = null; inp.inject(k, true); }
    // key commands see every press and release; one that takes a press keeps it from doing anything else
    this.commands ??= new KeyCommands(this);
    for (const e of inp.events.splice(0)) {
      const sc = COMMAND_SC[e.k] ?? CODE_TO_SC[e.k];
      if (sc !== undefined && this.commands.key(sc, e.down, e.t) && e.down) inp.pressed.delete(e.k);
    }
    // Seduce: your movement keys do nothing; you walk, look down and jump the way its value says
    // Reverse turns the movement keys round, up and down as well as left and right: climbing, grabbing a ladder or
    // rope, swimming, lying down and the down-jump (not portals, which take the Up key itself)
    const sd = this.seduceInput(), rev = !sd && this.hasDisease(REVERSE);
    const held = (k) => (sd ? (k === 'down' ? sd.y > 0 : k === 'up' ? sd.y < 0 : false) : inp.is(rev && k === 'up' ? 'down' : rev && k === 'down' ? 'up' : k));
    const jumpHit = () => (sd ? sd.jump : this.hitAction(ACTION.JUMP)), jumpHeld = () => (sd ? sd.jump : this.holdAction(ACTION.JUMP));
    let dir = sd ? sd.x : (inp.is('right') ? 1 : 0) - (inp.is('left') ? 1 : 0);
    if (rev) dir = -dir;
    // stunned: no walking, jumping, climbing or attacking until it wears off (you still fall and slide to a stop)
    if (this.hasDisease(STUN)) {
      const hw = this.pressedSkill();   // Hero's Will still goes
      if (HEROS_WILLS.has(hw) && performance.now() >= (this.attackLock || 0) && this.useSkill(hw)) return;
      // on a ladder or rope you let go: with no input the plain physics runs, not the climb, and you fall
      if (p.ladder) { p.ladder = null; p.attack = null; p.vx = 0; p.vy = 0; }
      this.coast(dt);
      this.advanceFrame(p.fh ? this.restAction() : this.airAction(), dt);
      return;
    }
    const ms = this.moveStats(), JUMP = PHYS.jump * ms.jump;   // air steering stays unscaled
    const swim = map.swimming(p.x, p.y), WALK = PHYS.walk * ms.speed * (swim ? PHYS.swimDec : 1);
    const inY = (held('down') ? 1 : 0) - (held('up') ? 1 : 0);
    let action;
    if (p.ignoreT > 0 && (p.ignoreT -= dt) <= 0) p.ignoreFh = null;
    // what the air step goes by: the group of the floor you stand on (its walls are the ones that stop you)
    if (p.fh) p.zMass = p.fh.zMass;
    if (p.fh || p.ladder) this.fjUsed = false;   // Flash Jump comes back once you land
    if (this.portalCooldown > 0) this.portalCooldown -= dt;

    // Rush's dash, on the 30ms clock
    if (this.rush) {
      this.rush.acc += dt * 1000;
      while (this.rush && this.rush.acc >= DASH_TICK) { this.rush.acc -= DASH_TICK; this.rushStep(); }
    }
    // charging (Monster Magnet, Big Bang) or winding up (Explosion): stand in its pose until the key is let go, or
    // the wind-up is over
    // Corkscrew Blow and Grenade have no pose of their own to hold: you keep walking and jumping while they charge,
    // but no other skill, attack or seat until they go off
    let chargingFree = false;
    if (this.charging) {
      const c = this.charging;
      c.t += dt;
      if (this.dead) this.charging = null;
      else if (c.prepare ? c.t < c.prepare : this.heldSkill() === c.id) {
        if (CHARGE_BLOWS.has(c.id)) chargingFree = true;
        else {
          if (!p.fh) this.playerFall(dt, 0, 0, ms);
          this.advanceFrame(c.pose, dt, -1, p.attackScale || 1); return;
        }
      }
      else this.releaseCharge();
    }
    // Hurricane / Rapid Fire / Piercing Arrow held: stand in its pose (falling if in the air) until the key is let go
    if (this.keydown) {
      const k = this.keydown;
      k.t += dt;
      if (this.heldSkill() === k.id && !this.dead && !this.hasDisease(STUN)) {
        if (p.fh) p.vx = 0; else this.playerFall(dt, 0, 0, ms);
        // Hurricane's shoot1 plays to its third frame and stays there, Rapid Fire's rapidfire stays on its first, at the
        // attack's speed; the shots leave the pose as it is
        const held = HELD_SHOTS.has(k.id);
        // (with no pose of its own - Piercing Arrow - you stand, or fall, as you are)
        this.advanceFrame(k.pose || (p.fh ? this.restAction() : this.airAction()), dt, held ? (k.pose === 'rapidfire' ? 0 : 2) : -1, held ? this.attackScale() : null);
        if (held) this.hurricaneShot(k);
        if (this.keydown) return;
      } else this.endKeydown();
    }

    if (this.again && !chargingFree) this.castAgainNow();
    // the pickup key works on ladders and ropes and mid-attack, not while seated
    if (this.net && !p.seat && this.pickupKey()) this.tryPickup();
    if (p.ladder) {
      const l = p.ladder;
      // a buff cast here plays ladder2 / rope2, and you hang still until it's over
      if (p.attack && !((held('up') || held('down') || (dir && jumpHeld())) && this.leavePose())) { if (this.advanceFrame(p.attack, dt)) p.attack = null; return; }
      const skill = this.pressedSkill();   // only buffs go here (useSkill turns the rest down)
      if (skill && this.skills && performance.now() >= (this.attackLock || 0) && this.useSkill(skill)) return;
      const v = (held('down') ? 1 : 0) - (held('up') ? 1 : 0);
      p.vx = 0; p.vy = v * PHYS.climb * config.climbSpeed;   // the speed sent while climbing
      const y0 = p.y;
      p.y += p.vy * dt;
      action = l.l ? 'ladder' : 'rope';
      const leaving = () => ({ fh: -(l.id || 0), stance: this.currentStance() });   // how you were on it, for those watching
      if (jumpHit() && dir && !this.hasDisease(WEAKEN) && this.jumpAllowed()) {
        const leave = leaving();
        p.ladder = null; p.vy = -JUMP * (swim ? 0.3 : 0.5); p.vx = dir * PHYS.walk * ms.speed * 1.3; p.facingRight = dir > 0;   // the client's ladder jump
        this.moveEvent = { kind: 'jump', vx: p.vx, vy: p.vy, leave };
        this.lastJumpDir = dir;
      } else if (v < 0 && p.y < l.y1) {
        // the top: off onto the floor above it when it has one (uf), else you stay at the top
        if (l.uf) { this.moveEvent = { kind: 'leave', leave: leaving() }; p.ladder = null; p.vy = 0; p.y = l.y1 - 5; } else { p.y = l.y1; p.vy = 0; }
      } else if (v > 0 && p.y > l.y2) {
        this.moveEvent = { kind: 'leave', leave: leaving() };
        p.ladder = null; p.vx = 0; p.vy = 0; p.y = l.y2 + 1;
      }
      this.advanceFrame(action, p.y !== y0 ? dt * config.climbSpeed : 0);   // the frames only run while you move
      this.touchPortal();
      return;
    }

    // (a skill the editor made so is walked or jumped out of before its pose is over)
    if (p.attack && !((dir || jumpHeld()) && this.leavePose())) {
      action = p.attack;
      // (Combat Step's pose is a walk: its push carries you until you land, which stops you, and a held direction
      // walks you on from there)
      if (action === this.skills?.action(COMBAT_STEP)) this.coast(dt, dir);
      else if (p.fh) p.vx = 0; else this.playerFall(dt, 0, 0, ms);
      if (this.advanceFrame(action, dt)) p.attack = null;
      return;
    }

    // the Sit key: a seat, or standing up from one (see sitKey)
    if (!chargingFree && this.hitAction(ACTION.SIT)) this.sitKey();
    // seated (a map seat or a chair): Left or Right, or Jump (which doesn't jump), asks to stand up; Up still takes a
    // portal; attacks, skills, macros and picking up do nothing. You stay put until the server says otherwise.
    if (p.seat) {
      if (inp.hit('left') || inp.hit('right') || this.hitAction(ACTION.JUMP)) this.askStandUp(200);
      const portal = inp.hit('up') && p.fh && this.portalCooldown <= 0 ? map.portalAt(p.x, p.y) : null;
      if (portal) this.usePortal(portal);
      this.macroQueue = null;
      this.advanceFrame('sit', dt);
      return;
    }

    // wait out an attack cut short by a hit
    if (!chargingFree && performance.now() >= (this.attackLock || 0)) {
      // a key command's queued skill, once the pose before it is over
      if (this.commands.run()) return;
      // a macro's next skill, once the last one's animation is over
      if (this.macroQueue?.length && !p.attack) {
        const id = this.macroQueue.shift();
        this.skillKeyPressed = true;
        const used = this.useSkill(id);
        this.skillKeyPressed = false;
        if (used) return;
      }
      const skill = this.pressedSkill();
      if (skill && this.skills) { if (this.useSkill(skill)) return; }
      if (!sd && this.secondJump()) return;
      // an event field swings its own way; then a reactor in reach takes the swing; else the usual attack
      if (this.holdAction(ACTION.ATTACK)) {
        // on a tamed monster (190) or a vehicle (193) the client refuses the plain attack with its notice (said here
        // once a press)
        const ride = Math.floor((this.riding?.item || 0) / 10000);
        if (ride === 190 || ride === 193) {
          if (this.hitAction(ACTION.ATTACK)) this.notice(ride === 190 ? 'Not available while riding on the tamed monster.' : 'Not available during the ride.');
          return;
        }
        if (!this.fieldMode?.attack?.() && !this.reactorAttack()) this.attack(0);
        return;
      }
    }
    if (this.hitAction(ACTION.NPC_CHAT) && this.net) this.talkToNearestNpc();

    this.scriptTouch();
    this.touchPortal();
    this.springPortal(held);
    if (p.fh && this.portalCooldown <= 0) {
      const portal = map.portalAt(p.x, p.y);
      // touch portals fire once on entry, not every frame you stand in them
      const touch = portal && TOUCH_PORTALS.has(portal.pt);
      const touched = touch && portal !== this.touchedPortal;
      this.touchedPortal = touch ? portal : null;
      if (portal && (inp.hit('up') || touched) && this.usePortal(portal) && !touched) return;
    }
    // Up where no portal took you: a Mystic Door
    if (inp.hit('up') && p.fh && this.useDoorAt(p)) return;
    // on the floor, up grabs a ladder / rope whose bottom is at most 20px above your feet (lifting you onto it), and
    // down one whose top is at most 10px below them; left / right may be held too
    if (p.fh && this.canClimb()) {
      const x = Math.round(p.x), y = Math.round(p.y);
      if (held('up')) {
        const l = map.ladderIn(x, y - 20, x, y);
        if (l) { this.grab(l); p.y = Math.min(y, l.y2); return; }
      } else if (held('down')) {
        const l = map.ladderIn(x, y, x, y + 10);
        if (l && l.y1 >= y && l.y1 <= y + 10) { this.grab(l); p.y = l.y1; return; }
      }
    }

    if (p.fh) {
      if (dir) p.facingRight = dir > 0;
      // holding jump keeps jumping: each landing jumps again (a down-jump still needs its own press); in water a jump
      // goes at most every 300ms
      // (a map may forbid jumping, or down-jumps: see jumpAllowed and downJumpAllowed)
      if (!this.hasDisease(WEAKEN) && (jumpHit() || (jumpHeld() && !held('down'))) && this.swimJumpReady(swim) && (held('down') || this.jumpAllowed())) {   // Weakness: no jumping
        if (held('down')) {
          // a little hop first, then down through the floor: it stays ignored until we are well past it
          if (this.downJumpAllowed()) {
            this.moveEvent = { kind: 'down', ofh: p.fh.id, x: p.x, y: p.y };
            this.lastJumpDir = dir;   // every jump leaves its direction (0 for none): a pet left on a ladder jumps off that way
            p.ignoreFh = p.fh; p.ignoreT = 0.45; p.fh = null; p.y = Math.floor(p.y - 1); p.vy = -JUMP * 0.35355339; p.vx = 0; sfx.play('Game/Jump');
          }
          else if (!dir) action = 'prone';   // nothing to drop to: stay lying down
        } else {
          // the client's jump: a direction adds 0.8 of the walk speed to what you already had, up to the walk speed
          p.vx ||= 0;
          const J = PHYS.walk * ms.speed;   // not slowed in water
          if (dir * p.vx < J * 0.8) p.vx += dir * J * 0.8;
          if (dir * p.vx > J) p.vx = dir * J;
          p.fh = null; p.y = Math.floor(p.y - 1); p.vy = -JUMP * (swim ? 0.7 : 1);   // leaving a floor lifts you 1px
          this.moveEvent = { kind: 'jump', vx: p.vx, vy: p.vy };
          this.lastJumpDir = dir;
          sfx.play('Game/Jump');
        }
      } else {
        // walking speeds up and slows down rather than starting and stopping dead (moved by the step's average speed);
        // a conveyor carries you, an icy map's floors are slippery (see groundVelocity)
        const v0 = p.vx || 0;
        p.vx = groundVelocity(v0, dir, p.fh, map.fh.fs, WALK, swim, dt);
        const dx = ((v0 + p.vx) / 2) * dt;
        if (dx) { const r = fh.walk(p, dx); if (r === 'edge') p.vy = 0; else if (r === 'wall') p.vx = 0; }
        if (held('down') && !dir) action = 'prone';
        else if (dir) action = look.walkAction();
      }
    }
    if (!p.fh) {
      p.vx ||= 0;
      if (dir) p.facingRight = dir > 0;
      const x0 = p.x, y0 = p.y;
      if (swim) {
        // a stroke: the jump key (pressed, or its key repeat while held) sends you up; nothing else rises
        const key = this.keysFor(5, ACTION.JUMP).some((c) => inp.hit(c) || inp.repeated(c));
        if (key && !this.hasDisease(WEAKEN) && this.swimJumpReady(true) && this.jumpAllowed()) {
          p.vy = -PHYS.swimSpeed * 5 * this.swimShoe(ms).v;
          this.moveEvent = { kind: 'jump', vx: p.vx, vy: p.vy };
          this.lastJumpDir = dir;
        }
        this.playerFall(dt, dir, inY, ms);
      } else {
        const v0 = { vx: p.vx, vy: p.vy };   // the step moves by the average of these and the steered speeds
        if (dir) p.vx = accelerate(p.vx, dir * PHYS.airAccel, PHYS.airLimit, dt);
        else p.vx = approach(p.vx, 0, (p.vy < PHYS.maxFall ? PHYS.airDrag : PHYS.airDrag * 100) * dt);
        this.playerFall(dt, dir, inY, ms, v0);
      }
      // falling or sinking (not on the way up) with up held catches a ladder / rope the step passed within 10px of
      if (!p.fh && p.vy > 0 && held('up') && this.canClimb()) {
        const l = map.ladderIn(Math.round(x0), Math.round(y0), Math.round(p.x), Math.round(p.y));
        if (l) { this.grab(l); this.advanceFrame(l.l ? 'ladder' : 'rope', 0); return; }
      }
      // landing keeps half the speed when you hold the same way (or nothing) and stops you holding the other way
      if (p.fh) p.vx = dir * p.vx >= 0 ? p.vx * 0.5 : 0;
      action = p.fh ? this.restAction() : this.airAction();
    }
    action ??= this.restAction();

    const b = map.bounds;
    p.x = Math.max(fh.wallL, Math.min(fh.wallR, p.x));     // the side walls
    if (p.y > b.bottom + 300) this.placeAtPortal(map.spawnPortal(null));
    this.advanceFrame(action, dt);
  }

  /** Off the ground (not on a ladder): swimming in water, else jumping. */
  airAction() { const p = this.player; return this.map?.swimming(p.x, p.y) ? 'fly' : 'jump'; }
  /**
   * In water your speed stat (or your mount's) sets how fast you swim both ways, and the mount's or your shoes' swim
   * (a percentage) scales the sideways speed.
   */
  swimShoe(ms = this.moveStats()) {
    const ride = this.riding && this.mountData(this.riding.item)?.stats;
    const shoes = !ride && this.windows?.info?.(this.inventory?.equipped?.[-7]?.id);
    const pct = ms.morphSwim ?? Number((ride || shoes)?.swim ?? 100);
    return { acc: 1, speed: ms.speed * pct / 100, v: ms.speed };
  }
  /** Off the ground: in water you swim (no gravity; left / right and up / down steer it), else you fall. */
  playerFall(dt, dir = 0, inY = 0, ms = null, v0 = null) {
    const p = this.player, fh = this.map.fh, old = v0 || { vx: p.vx, vy: p.vy };
    if (this.map.swimming(p.x, p.y)) { swimVelocity(p, dir, inY, dt, this.swimShoe(ms || this.moveStats())); fh.fall(p, dt, p.ignoreFh, true, old); }
    else {
      // Wings' glide: falling, you fall at its speed exactly (no gravity); rising, as ever
      const glide = this.wings?.on && (p.vy || 0) > 0 ? this.wings.speed : 0;
      if (glide) p.vy = glide - PHYS.gravity * dt;
      fh.fall(p, dt, p.ignoreFh, false, glide ? { vx: old.vx, vy: p.vy } : old);   // a glide sets the fall itself
    }
  }
  /**
   * Jump pressed again in the air, on the way up: the Flash Jump you have, as by its own key. (Voyage's own: the original has
   * it on its key only.) Says nothing where it can't go off, since the press was for a jump.
   */
  secondJump() {
    const p = this.player, sb = this.skills;
    if (p.fh || p.ladder || p.attack || this.fjUsed || (p.vy || 0) > 0 || this.riding || !sb || !this.hitAction(ACTION.JUMP)) return false;
    if (this.map.swimming(p.x, p.y) || (this.map.info?.fieldLimit || 0) & 2) return false;
    const have = [...FLASH_JUMPS].filter((id) => sb.level(id)), id = have.find((id) => sb.owns(id)) || have[0];   // (your own job's first)
    if (!id) return false;
    this.skillKeyPressed = true;
    const ok = this.useSkill(id);
    this.skillKeyPressed = false;
    return ok;
  }
  /** In water a jump or a stroke is taken at most every 300ms. */
  swimJumpReady(swim) {
    if (!swim) return true;
    const now = performance.now();
    if (now - (this.swimJumpAt || -Infinity) < 300) return false;
    this.swimJumpAt = now;
    return true;
  }

  grab(l) {
    const p = this.player;
    this.moveEvent = { kind: 'grab', fh: p.fh?.id || 0, stance: this.currentStance() };   // how you were before it
    p.ladder = l; p.fh = null; p.x = l.x; p.vx = 0; p.vy = 0;
    p.zMass = 0;   // (on a ladder or a rope you are of no floor's group)
  }
  /** No input: on a floor you slide to a stop (or a conveyor carries you), in the air you fall (and stop on landing). */
  coast(dt, dir = 0) {
    const p = this.player, fh = this.map.fh;
    if (p.fh) {
      const v0 = p.vx || 0, swim = this.map.swimming(p.x, p.y), max = PHYS.walk * this.moveStats().speed * (swim ? PHYS.swimDec : 1);
      p.vx = groundVelocity(v0, dir, p.fh, fh.fs, max, swim, dt);
      const dx = ((v0 + p.vx) / 2) * dt;
      if (dx) fh.walk(p, dx);
    }
    else { this.playerFall(dt, 0, 0); if (p.fh) p.vx = 0; }
  }

  /** Jumping (from a floor, a ladder or rope, or a stroke in water): not on a map that forbids it (fieldLimit 0x1), unless a GM. */
  jumpAllowed() { return !!this.gm || !((this.map?.info?.fieldLimit || 0) & 0x1); }
  /**
   * A down-jump from the floor you stand on: not on a map that forbids it (fieldLimit 0x20000; a GM may), nor standing
   * in a spring portal (type 12 or 13), nor from a floor marked forbidFallDown; and only with somewhere to land: the
   * lowest floor at most 300px down, else the nearest one 300-600px down, and not one at your own height (within 5px).
   */
  downJumpAllowed() {
    const p = this.player, map = this.map, own = p.fh;
    if (!own) return false;
    if (!this.gm && (map.info?.fieldLimit || 0) & 0x20000) return false;
    const tp = map.touchPortalAt(p.x, p.y);
    if (tp && (tp.pt === 12 || tp.pt === 13)) return false;
    if (Number(own.forbidFallDown)) return false;
    const x = Math.trunc(p.x), y = Math.trunc(p.y);
    const at = (f) => f.y1 + Math.trunc(((f.y2 - f.y1) * (x - f.x1)) / (f.x2 - f.x1));
    let to = null, ty = -Infinity;
    for (const f of map.fh.floors) { if (x < f.x1 || x > f.x2) continue; const fy = at(f); if (fy <= y + 300 && fy > ty) { to = f; ty = fy; } }
    if (!to || to === own) {
      to = null; ty = y + 600;
      for (const f of map.fh.floors) { if (x < f.x1 || x > f.x2) continue; const fy = at(f); if (fy >= y + 300 && fy < ty) { to = f; ty = fy; } }
    }
    return !!to && !(ty > y - 5 && ty < y + 5);
  }

  /** Mounts can't climb, except Monster Rider's (190xxxx) and those of 1932001-1932005 and 1932007-1932011. */
  canClimb() {
    const id = this.riding?.item;
    return !id || Math.floor(id / 10000) !== 193 || (id >= 1932001 && id <= 1932011 && id !== 1932006);
  }

  /** `holdAt`: a frame the pose stops on (a held shot's); `scale`: its speed, in place of the attack's. */
  advanceFrame(action, dt, holdAt = -1, scale = null) {
    const p = this.player, look = this.look;
    if (!look.has(action)) action = look.standAction();
    if (p.action !== action) { p.action = action; p.frame = 0; p.frameT = 0; p.back = false; }
    p.frameT += dt * 1000;
    let finished = false;
    const k = scale ?? (p.attack && action === p.attack ? p.attackScale || 1 : 1);   // attacks run at the weapon's speed
    while (p.frameT >= look.delay(action, p.frame) * k) {
      if (p.frame === holdAt) { p.frameT = 0; break; }
      p.frameT -= look.delay(action, p.frame) * k;
      const nx = look.nextFrame(action, p.frame, p.back);
      p.frame = nx.frame; p.back = nx.back;
      if (nx.wrapped) finished = true;
    }
    return finished;
  }

  // ------------------------------------------------------------------ combat
  /** An action's id in attack packets; a claw's throws have their own ids (24-26) though drawn as swingO1-3. */
  actionId(name, thrown = false) {
    const t = thrown ? ['swingO1', 'swingO2', 'swingO3'].indexOf(name) : -1;
    if (t >= 0) return 24 + t;
    const i = ACTIONS.indexOf(name); return i < 0 ? 0 : i;
  }
  actionName(id) { return ACTIONS[id] || 'swingO1'; }

  // ------------------------------------------------------------------ sitting
  /** Standing still on a floor: not in the air, on a ladder or rope, nor moving either way. */
  standingStill() { const p = this.player; return !!p.fh && !p.ladder && !(p.vx || 0) && !(p.vy || 0); }
  /**
   * Standing on a floor: ready (alert) for 5s after an attack, a held or prepared skill starting, or a blow that hurt
   * (alertUntil), standing (stand1 / stand2) otherwise. Others see the same, from your movement's stance.
   */
  restAction() { return performance.now() < (this.alertUntil || 0) ? 'alert' : this.look.standAction(); }

  // ------------------------------------------------------------------ network sync
  currentStance() {
    const p = this.player;
    let st = 'stand';
    if (this.dead) st = 'dead';
    else if (p.seat) st = 'sit';
    else if (p.ladder) st = p.ladder.l ? 'ladder' : 'rope';
    else if (!p.fh) st = this.airAction();
    else if (p.action === 'prone') st = 'prone';
    else if (p.action.startsWith('walk')) st = 'walk';
    if (st === 'stand' && performance.now() < (this.alertUntil || 0)) st = 'alert';
    return stanceByte(st, !p.facingRight);
  }

  /**
   * Your movement for the server and everyone watching, recorded as the client does: each frame adds to the last
   * element (where you ended up, how fast you were then moving, in px/s) until the foothold, the stance or the way
   * you are moving changes; once half a second of movement has gathered it all goes out, in the air too. Standing
   * still sends nothing. Watchers draw
   * each element as a curve through those speeds, so they must be the real ones (also on ropes and slopes).
   */
  syncMovement(dt) {
    const p = this.player;
    if (!dt) return;
    const prev = this.movePos || { x: p.x, y: p.y };
    this.movePos = { x: p.x, y: p.y };
    if (Math.abs(p.x - prev.x) > 300 || Math.abs(p.y - prev.y) > 300) { this.flushMovement(); this.moveBuf = []; this.moveTotal = 0; this.lastSent = null; this.downOfh = 0; return; }
    // a jump starts with its speed (cmd 1); a down-jump with you lifted off the floor you drop through, lying then
    // in the air (cmd 15), and every step until you land names that floor, so those watching let you through it
    const ev = this.moveEvent, left = !p.facingRight;
    this.moveEvent = null;
    const air = this.airAction();
    // two instant steps at one spot, before and after a change, so those watching snap rather than slide
    const pair = (at, before, after) => { const s = { ...at, vx: 0, vy: 0, duration: 0 }; this.moveBuf.push({ ...s, ...before }, { ...s, ...after }); };
    const here = { cmd: 0, x: Math.round(p.x), y: Math.round(p.y) };
    // leaving a ladder or rope: where you let go, first still on it, then off it
    if (ev?.leave) pair(here, ev.leave, { fh: 0, stance: stanceByte(air, left) });
    if (ev?.kind === 'jump') this.moveBuf.push({ cmd: ev.cmd || 1, rx: Math.round(ev.vx), ry: Math.round(ev.vy), stance: stanceByte(air, left), duration: 0 });
    // an element of its own, where you stood (Assaulter's 7, Assassinate's 8): those watching play its art from it
    if (ev?.kind === 'mark') this.moveBuf.push(ev.el);
    // a Flash Jump or Soul Rush: its element (6) with the speed and pose before it, then the push (2) it gives - those
    // watching play its art as their path reaches it
    if (ev?.kind === 'flash') {
      const b = ev.before;
      this.moveBuf.push({ cmd: 6, rx: Math.round(b.vx), ry: Math.round(b.vy), stance: b.stance, duration: 0 },
        { cmd: 2, rx: Math.round(ev.vx), ry: Math.round(ev.vy), stance: stanceByte(air, left), duration: 0 });
    }
    if (ev?.kind === 'down') {
      pair({ cmd: 15, x: Math.round(ev.x), y: Math.round(ev.y) - 1, ofh: ev.ofh }, { fh: ev.ofh, stance: stanceByte('prone', left) }, { fh: 0, stance: stanceByte(air, left) });
      this.downOfh = ev.ofh;
    }
    // catching a ladder or rope: two instant steps on it, first as you were, then on it, so those watching snap onto
    // it rather than slide over to it
    if (ev?.kind === 'grab' && p.ladder) pair(here, { fh: ev.fh, stance: ev.stance }, { fh: -(p.ladder.id || 0), stance: this.currentStance() });
    // the frame you land on still counts as in the air, stopped where you meet the floor; the ground starts after it
    const landed = !!p.fh && this.wasAirborne && !this.dead;
    this.wasAirborne = !p.fh && !p.ladder;
    // the speeds are the physics' own, not how far you moved this frame: catching a rope snaps you onto it, and that
    // jump must not read as a burst of speed that carries you past it for those watching
    // (gliding under Wings, its elements are 17: those watching show its art from them)
    const el = { cmd: this.wings?.on ? 17 : 0, x: Math.round(p.x), y: Math.round(p.y), vx: Math.round(p.vx || 0), vy: Math.round(p.fh ? 0 : p.vy || 0),
      // on a ladder or rope its id, negative: those watching put you on it, in its layer (0 would leave you in the
      // layer of the last floor, sometimes behind it)
      fh: this.dead ? 0 : p.ladder ? -(p.ladder.id || 0) : p.fh?.id || 0, stance: this.currentStance(), duration: dt * 1000 };
    if (landed) Object.assign(el, { vy: 0, fh: 0, stance: stanceByte(air, left) });
    if (this.downOfh) Object.assign(el, { cmd: 15, ofh: this.downOfh });
    if (p.fh || p.ladder) this.downOfh = 0;
    const last = this.moveBuf[this.moveBuf.length - 1];
    if (last && (last.cmd === 0 || last.cmd === 15 || last.cmd === 17) && last.cmd === el.cmd && last.ofh === el.ofh && last.fh === el.fh && last.stance === el.stance && Math.sign(last.vx) === Math.sign(el.vx) && Math.sign(last.vy) === Math.sign(el.vy)) {
      Object.assign(last, { x: el.x, y: el.y, vx: el.vx, vy: el.vy }); last.duration += el.duration;
    } else this.moveBuf.push(el);
    this.moveTotal = (this.moveTotal || 0) + el.duration;
    // Wings' glide ends landing on a floor (its finish there), catching a ladder or rope, or at its time while gliding
    const w = this.wings;
    if (w?.on) {
      if (this.dead) w.on = false;
      else if (p.fh || p.ladder) { w.on = false; if (p.fh && !p.ladder) this.playSkillEffect(WINGS, p, true, 'finish'); }
      else if ((p.vy || 0) > 0 && performance.now() >= w.until) w.on = false;
    }
    this.wingsArt(p, !!w?.on && (p.vy || 0) > 0);
    if (this.moveTotal >= MOVE_FLUSH) this.flushMovement();
  }
  /** Send everything gathered. */
  flushMovement() {
    const send = this.moveBuf || [], lastSent = this.lastSent, placed = send.filter((m) => m.cmd !== 10), first = placed[0];
    if (!send.length || !this.net) return;
    this.moveBuf = []; this.moveTotal = 0;
    // standing where we last were: nothing to tell
    if (send.length === 1 && first && lastSent && first.x === lastSent.x && first.y === lastSent.y && first.stance === lastSent.stance && !first.vx && !first.vy) return;
    const at = lastSent || first || { x: Math.round(this.player.x), y: Math.round(this.player.y) };
    this.net.move({ x: at.x, y: at.y }, send.map((m) => (m.cmd === 10 ? m : { ...m, duration: Math.round(m.duration) })));
    if (placed.length) this.lastSent = placed[placed.length - 1];
  }
}
