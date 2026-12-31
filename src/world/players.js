/**
 * Other players on the map: appearing, their looks, their attacks and hits, and asking about them.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { madeThrown } from '../combat/made-skills.js';
import { isMadeJob } from '../data/jobs.js';
import { Anim } from './anim.js';
import { CharacterLook, lookCanvases, makeSprite, holdFrame, dropFrames, dropOtherFrames, unholdFrame } from '../characters/character.js';
import { STANCE_NAMES, lookEquipIds } from '../net/proto.js';
import { mapLook, dressed } from '../fields/mapdress.js';
import { lineDelay } from '../combat/effects.js';
import { pad } from '../data/assets.js';
import { sfx } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { CharPath } from './movepath.js';
import { snapPx, PIXEL_SCALE } from '../render/view.js';
import { HIT_FACE_TIME, AREA_SPELLS, CHAIN_LIGHTNING, SWEEPS, BOX_SHOTS, SHOT_LAUNCH, HELD_SHOTS, SHAKERS, CHAR_DAM, mountTired, BOOMERANG_STEP, NO_PARTNER, BAND_OF_THIEVES, SPARK, SHOTLESS, NO_NUMBERS, LATE_BLOWS } from '../game/shared.js';
import { setExpression, drawnRight, hitWave, Game } from '../game/game.js';

class RemotePlayer {
  constructor(d, look) {
    Object.assign(this, { id: d.id, name: d.name, level: d.level, job: d.job, x: d.x, y: d.y, guild: d.guild, emblem: d.emblem });
    this.look = look; this.facingRight = !(d.stance & 1);
    // already on a ladder, lying down, in the air... when you arrive; standing still rather than walking in place
    const st = STANCE_NAMES[d.stance >> 1];
    if (st && st !== 'walk') this.state = st;
    this.action = look.standAction(); this.frame = 0; this.frameT = 0;
    this.attack = null; this.chat = null;
    this.fhId = d.fh || 0;
    this.mp = new CharPath(this.x, this.y);   // their movement, played as the client plays it (movepath.js)
    this.shown = { x: this.x, y: this.y };   // where their movement last put them
    this.pose = (e) => this.takePose(e);
    // a Teleport they used: BasicEff Teleport plays once, where the jump (3) after it puts them, as ours does
    // their Flash Jump or Soul Rush (a path element 6): BasicEff's art for their job, where they are as the path
    // reaches it, turned the way they face
    // and the others their path brings (Assaulter 7, Assassinate 8, a spring 18 / 19), where they are then
    this.mp.onKinds = (kinds) => {
      const x = this.mp.cur.x, y = this.mp.cur.y;
      // gliding under Wings while their path's elements are 17; landing on a floor from it, its finish
      const was = !!this.glide;
      this.glide = !!(kinds & (1 << 17));
      if (was && !this.glide && this.curFh) this.onGlideEnd?.();
      if (kinds & (1 << 6)) this.onFlash?.(x, y);
      if (kinds & MOVE_ART) this.onMoveArt?.(kinds, x, y);
    };
    this.mp.onKey = (e) => {
      if (e.type !== 3 || !this.teleported || performance.now() - this.teleported > 3000) return;
      this.teleported = 0;
      this.onTeleportLand?.(e.x, e.y);
    };
  }
  /** Movement still playing (MOVE_PLAYER), or null. */
  get path() { return this.mp.playing ? this.mp : null; }
  /**
   * Put somewhere by anything but their path while standing still: playback picks up from there. A path that has run
   * out isn't that: the next one curves on from its last key at that key's speed.
   */
  rebase() {
    if (!this.mp.playing && (this.x !== this.shown.x || this.y !== this.shown.y)) this.mp.reset(this.x, this.y);
  }
  /** Their movement queues behind what is still playing (CharPath: 30ms ticks, curves through each element's speed). */
  applyMovement(moves) {
    this.rebase();
    // the first path after a Teleport: with its teleport (4) or jump (3) it flashes where it lands; without, it failed
    if (this.teleported && this.teleportJump === null) {
      this.teleportJump = moves.some((m) => m.cmd === 3 || m.cmd === 4);
      if (!this.teleportJump) { this.teleported = 0; this.onTeleportLand?.(this.x, this.y); }
    }
    this.mp.queue(moves);
  }
  /** A path element's pose (bit 0 faces left) and floor: a foothold, or -id of a ladder / rope; 0 (in the air) keeps the last. */
  takePose(e) {
    if (e.fh) this.fhId = e.fh;
    this.curFh = e.fh || 0;   // (the element's own floor, 0 in the air)
    if (e.stance !== undefined) { this.facingRight = !(e.stance & 1); this.state = STANCE_NAMES[e.stance >> 1]; }
  }
  update(dt) {
    this.rebase();
    const at = this.mp.play(dt, this.pose, PIXEL_SCALE);   // on the canvas's pixels, as the camera and you move
    this.x = at.x; this.y = at.y; this.shown = at;
    const look = this.look;
    if (this.charge && (this.attack || performance.now() > this.charge.until)) this.charge = null;
    // walking or jumping out of a skill's pose (see moveFrom)
    if (this.attack && this.freeMove?.pose === this.attack && performance.now() >= this.freeMove.at && (this.state === 'walk' || (this.state === 'jump' && this.freeFrom !== 'jump'))) this.attack = this.freeMove = null;
    const ready = this.state === 'stand' && performance.now() < (this.alertUntil || 0);
    let action = this.attack || this.charge?.pose || (ready ? 'alert' : null) || {
      walk: look.walkAction(), stand: look.standAction(), jump: 'jump', prone: 'prone', ladder: 'ladder', rope: 'rope',
      alert: 'alert', sit: 'sit', dead: 'dead', fly: 'fly',
    }[this.state] || look.standAction();
    if (!look.has(action)) action = look.standAction();
    if (this.action !== action) { this.action = action; this.frame = 0; this.frameT = 0; this.back = false; }
    const moving = !(action === 'ladder' || action === 'rope') || this.path;
    if (moving) this.frameT += dt * 1000;
    const k = (this.attack && action === this.attack) || (this.charge && action === this.charge.pose) ? this.attackScale || 1 : 1;   // their weapon's speed
    // (their held Hurricane / Rapid Fire stays on its third / first frame, as yours does)
    const holdAt = this.charge && action === this.charge.pose && HOLD_SHOT_IDS.has(this.charge.id) ? (action === 'rapidfire' ? 0 : 2) : -1;
    while (this.frameT >= look.delay(action, this.frame) * k) {
      if (this.frame === holdAt) { this.frameT = 0; break; }
      this.frameT -= look.delay(action, this.frame) * k;
      const nx = look.nextFrame(action, this.frame, this.back);
      this.frame = nx.frame; this.back = nx.back;
      if (nx.wrapped && this.attack) { this.attack = null; break; }
    }
    if (this.chat && (this.chat.t -= dt) <= 0) this.chat = null;
    this.onGlide?.(!!this.glide && (this.mp.cur.vy || 0) > 0);
  }
}

/** Others' attacks that darken your screen behind you: Bamboo Rain and Rage of Pharaoh, every beginner's. */
const REMOTE_DARKENERS = new Set([1009, 10001009, 20001009, 20011009, 1020, 10001020, 20001020, 20011020]);
/** Others' attacks whose packet gives them no pose: Heal, Hurricane (both), Rapid Fire, Grenade, Spark, Poison Bomb. */
const REMOTE_NO_POSE = new Set([2301002, 3121004, 13111002, 5221004, 5201002, 15111006, 14111006]);
/** The path elements whose art others' movement plays besides Flash Jump's: Assaulter 7, Assassinate 8, springs 18 / 19. */
const MOVE_ART = (1 << 7) | (1 << 8) | (1 << 18) | (1 << 19);
/**
 * The art of someone's Flash Jump / Soul Rush element by their job: Flying for 410-412, SoulRush for 1100 and
 * 1110-1112, Flying1 for 1400 and 1410-1412; none for any other.
 */
const flashArt = (job) => (job >= 410 && job <= 412 ? 'Flying' : job === 1100 || (job >= 1110 && job <= 1112) ? 'SoulRush'
  : job === 1400 || (job >= 1410 && job <= 1412) ? 'Flying1' : null);
/** Held shots whose pose stays on one frame while held: Hurricane (both) and Rapid Fire. */
const HOLD_SHOT_IDS = new Set([3121004, 13111002, 5221004]);
/** Others' attacks that play no cast art as they come in: Hurricane (both), Rapid Fire, Grenade, Recoil Shot, Spark, Wind Archer's Final Attack, Poison Bomb. */
const REMOTE_NO_CAST_ART = new Set([3121004, 13111002, 5221004, 5201002, 5201006, 15111006, 13101002, 14111006]);

export class GamePlayers {
  playerAt(x, y) { for (const rp of this.others.values()) if (this.hitsChar(rp, x, y)) return rp; return null; }
  hitsChar(ent, x, y) {
    const wx = x + snapPx(this.cam.x), wy = y + snapPx(this.cam.y);
    const box = ent.morphView?.box(ent.x, ent.y, drawnRight(ent));   // morphed: the frame's lt / rb
    if (box) return wx >= box.left && wx <= box.right && wy >= box.top && wy <= box.bottom;
    return wx >= ent.x - 18 && wx <= ent.x + 18 && wy >= ent.y - 64 && wy <= ent.y;
  }
  /** Character Info: one request at a time (200ms apart, alive), not on a fieldType 22 map; the lock until it comes. */
  requestCharInfo(id) {
    if (!this.canExclusive(200) || Number(this.map?.info?.fieldType) === 22) return;
    this.net?.charInfo(id);
    this.lockExclusive();
  }
  /**
   * Raise (1) or drop (0) a character's fame from the info window, as Send_GIVE_FAME does: the character must be
   * on this map ("Unable to find the character."), and a request goes at most once every 5 minutes (300000 ms;
   * sooner is "Please try it again later."). Both lines are chat type 0xC.
   */
  giveFame(name, mode) {
    const rp = [...this.others.values()].find((o) => o.name === name);
    const say = (t) => this.hud.message(t, CHAT_COLOR.error);
    if (!rp) return say('Unable to find the character.');
    const now = performance.now();
    if (now - (this.lastFameAt ?? -Infinity) <= 299999) return say('Please try it again later.');
    this.lastFameAt = now;
    this.net?.giveFame(rp.id, mode);
  }
  /** A drawable look from packet look data (loads in the background; draws once ready). */
  lookFrom(d) {
    if (!d) return null;
    const look = new CharacterLook(this.assets, { skin: d.skin, face: d.face, hair: d.hair, gender: d.gender, equips: lookEquipIds(d) });
    look.load().then(() => this.assets.preload(lookCanvases(look, [look.standAction()]))).then(() => { look.ready = true; });
    return look;
  }

  /** Run fn on another player now, or once their spawn (still loading their look) is done. */
  onOther(id, fn) { const q = this.spawning?.get(id); if (q) q.push(fn); else { const rp = this.others.get(id); if (rp) fn(rp); } }
  async spawnPlayer(d) {
    if (d.id === this.player?.id) return;   // the server can spawn you to yourself (a job change): you're already here
    const waiting = [];
    (this.spawning ??= new Map()).set(d.id, waiting);
    try { await this.addOther(d); } finally { if (this.spawning.get(d.id) === waiting) this.spawning.delete(d.id); }
    const rp = this.others.get(d.id);
    if (rp) for (const fn of waiting) fn(rp);
  }
  async addOther(d) {
    const map = this.map;
    // on an event field that dresses its teams, their team's outfit instead
    const equips = this.fieldMode?.teamLook?.(d.look.gender, d.team) || this.dressOther(d.look, d.job, d.team);
    const look = new CharacterLook(this.assets, { skin: d.look.skin, face: d.look.face, hair: d.look.hair, gender: d.look.gender, equips });
    await look.load();
    // they show once the pose they arrive in is in; how they move about loads behind it
    const st = STANCE_NAMES[d.stance >> 1];
    const first = [look.standAction(), { jump: 'jump', ladder: 'ladder', rope: 'rope', prone: 'prone', sit: 'sit', fly: 'fly', alert: 'alert', dead: 'dead' }[st]].filter((p) => p && look.has(p));
    await this.assets.preload(lookCanvases(look, first));
    // and whole: the frame they arrive in is put together (character.js makeSprite) before they are added, so nobody
    // goes up part by part
    for (const act of first) await this.spriteMade(look.compose(act, 0));
    if (!map || this.map !== map || !this.spawning?.has(d.id)) return;   // gone from the map (or you left it) while their look loaded
    this.assets.preload(lookCanvases(look, ['stand1', 'stand2', 'walk1', 'walk2', 'jump', 'ladder', 'rope']), null, 1);
    const rp = new RemotePlayer(d, look);
    rp.onTeleportLand = (x, y) => this.playTeleportEffect(x, y);
    rp.onFlash = (x, y) => { const art = flashArt(rp.job) || (isMadeJob(rp.job) && !rp.jumpArt ? 'Flying' : null); if (art) this.playBasicEff(art, x, y, rp.facingRight); };
    rp.onGlide = (gliding) => this.wingsArt(rp, gliding);
    rp.onGlideEnd = () => this.playSkillEffect(5201005, rp, true, 'finish');
    rp.onMoveArt = (kinds, x, y) => {
      // a spring (18, 19): BasicEff VerticalJump where they are, never mirrored
      if (kinds & ((1 << 18) | (1 << 19))) this.playBasicEff('VerticalJump', x, y, false);
      // Assaulter (7): its remain where they are, its effect on them, both turned the way they face
      if (kinds & (1 << 7)) { this.playBasicEff('Assaulter/remain', x, y, rp.facingRight); this.playBasicEffOn('Assaulter/effect', rp, rp.facingRight); }
      // Assassinate's finishing dash (8): its special on them at twice its speed, turned the way they face
      if (kinds & (1 << 8)) this.playSkillEffect(4221001, rp, true, 'special', 0.5);
    };
    this.afterimageSet(look.weapon?.info?.afterImage);   // their swing trail, ready for their first blow
    rp.lookData = d.look; rp.team = d.team;
    rp.box = d.box; rp.rings = d.rings; rp.cards = d.cards || []; if (d.morph) this.setMorph(rp, d.morph, true); if (d.ghost) this.setGhost(rp, d.ghost, true); rp.chalk = d.chalk && this.masked(d.chalk); rp.chair = d.chair || 0; rp.combo = d.combo || 0; rp.hidden = !!d.hidden; rp.partner = !!d.partner;
    rp.mount = d.mount || 0; if (rp.mount) this.mountData(rp.mount);
    rp.mountTired = d.mountInfo ? mountTired(d.mountInfo.level, d.mountInfo.tired) : false;
    if (rp.chair) this.chairArt(rp.chair);
    if (d.itemEffect) this.setItemEffect(rp, d.itemEffect);
    if (d.hearts) this.setHearts(rp, d.hearts);
    const arrived = look.compose(first[first.length - 1], 0);
    if (arrived.sprite) holdFrame(rp, arrived);   // what is up until any other frame is ready
    this.others.set(d.id, rp);
    this.warmLook(rp);
    if (d.berserk) this.setBerserk(rp, true);   // already berserk when they appear
    for (const p of d.pets || []) this.addPet({ owner: d.id, ...p });
  }

  /** A player who has left the map: the frame images made for their look go with them (character.js). */
  forgetPlayer(rp) { if (!rp) return; dropFrames(rp.look); unholdFrame(rp); }
  /** Everyone on the map is gone (a new map, a new channel), and their frame images with them; your own stay. */
  clearOthers() {
    for (const rp of this.others.values()) unholdFrame(rp);
    this.others.clear();
    dropOtherFrames(this.look);
  }

  /**
   * Waits until a frame's image is made (character.js makeSprite): at once while a map loads (nothing is on screen),
   * otherwise within each frame's time for arrivals. One whose art failed to load, or that isn't kept, doesn't wait.
   */
  async spriteMade(parts) {
    for (let i = 0; i < 120; i++) {
      if (makeSprite(parts, this.assets, this.loading || document.hidden ? 'force' : 'arrival') !== 'wait') return;
      await new Promise((res) => requestAnimationFrame(res));
    }
  }
  /** A player's standing, walking and jumping frames, to be made ahead of their first use (warmSprites). */
  warmLook(rp) {
    const look = rp.look, list = (this.warm ??= []);
    for (const act of new Set([look.standAction(), look.walkAction(), 'jump'])) {
      if (look.has(act)) for (let f = 0; f < look.frameCount(act); f++) list.push({ rp, look, act, f });
    }
  }
  /**
   * Has the frames waiting (warmLook) made, so a player who starts walking already has them: off the page's thread
   * where the browser can (they are asked for here, 48 a frame; /fps worker), otherwise with what is left of this
   * frame's time for making frame images. One whose art isn't in yet goes to the back.
   */
  warmSprites() {
    const list = this.warm;
    if (!list?.length) return;
    for (let n = Math.min(list.length, 48); n > 0; n--) {
      const w = list.shift();
      if (this.others.get(w.rp.id) !== w.rp || w.rp.look !== w.look) continue;   // gone, or dressed differently since
      const made = makeSprite(w.look.compose(w.act, w.f), this.assets, 'warm');
      if (made === 'wait') { list.unshift(w); return; }
      if (made === 'missing') list.push(w);
    }
  }

  /** What someone else is drawn wearing here: their own items, with the map's look for them over it. */
  dressOther(look, job, team) { return dressed(lookEquipIds(look), mapLook(this.map, { job, gender: look.gender, team, self: false })); }

  async updateOtherLook(id, lookData) {
    const rp = this.others.get(id); if (!rp) return;
    const seq = (rp.lookSeq = (rp.lookSeq || 0) + 1);
    const equips = this.fieldMode?.teamLook?.(lookData.gender, rp.team) || this.dressOther(lookData, rp.job, rp.team);   // a team outfit stays on
    const look = new CharacterLook(this.assets, { skin: lookData.skin, face: lookData.face, hair: lookData.hair, gender: lookData.gender, equips });
    await look.load();
    // the new look's art for the pose they are in (and standing) is in, and that frame put together, before it takes
    // the old one's place: swapped in at once, they went blank and came back part by part
    const now = [rp.action, look.standAction()].filter((a, i, l) => a && look.has(a) && l.indexOf(a) === i);
    await this.assets.preload(lookCanvases(look, now));
    for (const act of now) await this.spriteMade(look.compose(act, 0));
    if (this.others.get(id) !== rp || rp.lookSeq !== seq) return;   // gone, or changed again since
    const old = rp.look;
    rp.look = look; rp.lookData = lookData;
    if (old !== look) dropFrames(old);   // (the frame they are drawn from now stays theirs until the new look's is up)
    this.assets.preload(lookCanvases(look, ['stand1', 'stand2', 'walk1', 'walk2', 'jump', 'ladder', 'rope']), null, 1);
    this.warmLook(rp);
  }

  /**
   * Another player's attack, timed like ours: their animation runs at the speed in the packet and the
   * hits land after the pose's attack delay, with the monster's death and loot held until then.
   */
  onRemoteAttack(a) {
    const rp = this.others.get(a.id);
    let delay = 0;
    if (rp && a.level) rp.level = a.level;   // their attack's art follows the level it carries
    if (rp) rp.mastery = a.mastery || 0;     // and their swing trail the mastery
    // a shot of Hurricane or Rapid Fire held down leaves them in the pose they hold
    const holding = !!rp && HELD_SHOTS.has(a.skill) && rp.charge?.id === a.skill;
    if (holding) {
      rp.charge.until = performance.now() + 2000;
      if (rp.charge.pose) delay = rp.look.attackDelay(rp.charge.pose) * this.attackScale(Math.max(2, Math.min(10, a.speed ?? 6)));
    }
    // (an Energy Charge blow plays no action, skill art or shake on its maker)
    if (rp && !holding && a.kind !== 'energy') {
      // their facing always; their pose (and the 5s ready stance after it) but for Heal, Hurricane, Rapid Fire,
      // Grenade, Spark and Poison Bomb, whose packets the client takes no pose from
      const act = this.actionName(a.action);
      rp.facingRight = !a.facingLeft; rp.skillLevel = a.skillLevel || 0;
      if (!REMOTE_NO_POSE.has(a.skill)) {
        rp.attack = act;
        rp.alertUntil = performance.now() + 5000;   // after it they stand ready (alert) for 5s, as you do
        rp.frame = 0; rp.frameT = 0; rp.action = rp.attack;
      }
      const artScale = this.attackScale(Math.max(2, Math.min(10, a.speed ?? 6)));
      rp.attackScale = this.poseScale(a.skill, rp.attack, artScale, rp.look);
      rp.freeMove = this.moveFrom(a.skill, rp.attack, rp.attackScale, rp.look, artScale); rp.freeFrom = rp.state;
      if (a.skill === BOOMERANG_STEP) {   // unseen for the pose
        let len = 0; for (let i = 0; i < rp.look.frameCount(rp.attack); i++) len += rp.look.delay(rp.attack, i);
        rp.boomerangUntil = performance.now() + len * rp.attackScale;
      }
      // another's Recoil Shot: only the copy left where they fired it
      if (a.skill === 5201006) this.leaveCopy(a.skill, rp);
      // another's Bamboo Rain or Rage of Pharaoh darkens your screen behind you, as the client does it
      if (REMOTE_DARKENERS.has(a.skill)) this.darken(720, 3200, 520, 255, this.player);
      // (not for another's Hurricane, Rapid Fire, Grenade, Recoil Shot, Spark, Wind Archer's Final Attack or Poison Bomb)
      if (a.skill && !REMOTE_NO_CAST_ART.has(a.skill) && !(a.skill === 4221001 && (a.display & 0x20))) this.playSkillEffect(a.skill, rp, false, 'effect', artScale);
      // their ultimate's rain over its box, their Explosion's or Big Bang's bursts, at their skill's level and charge
      if (a.kind === 'magic' && a.skill) this.spellArt(a.skill, a.skillLevel, rp, a.charge || 0);
      this.remoteAfterimage(rp, a.skill, a.kind);
      delay = this.hitTimeOf(a.skill) ?? ((a.kind === 'ranged' && SHOT_LAUNCH[a.skill]) || rp.look.attackDelay(act) * artScale);
      if (SHAKERS.has(a.skill)) this.startShake(a.skill, 400 - Math.min(400, Math.hypot(rp.x - this.player.x, rp.y - this.player.y)), delay);
    }
    // the star, bullet or arrow a made attack or spell of theirs is seen throwing
    if (rp && a.skill && a.kind !== 'ranged') this.skills?.ensure(a.skill).then((n) => { if (n?.own?.uses && n.own.throws) this.throwItem(rp, madeThrown(n.own), this.lifeByOid.get(a.targets[0]?.oid) || null, delay, n.own.each ? a.targets[0]?.dmg?.length || 1 : 1); });
    // only a spell with a ball is shot; one without lands where it is
    const ball = a.kind === 'magic' && a.skill && this.skills ? this.skills.ensure(a.skill).then((n) => !!n?.ball) : Promise.resolve(false);
    // their shots, drawn as the client draws another's (remoteShots), with when each monster is struck; the special
    // art over a box (rain, eruption, a blast's) as for yours; Energy Orb's, Spark's and Torpedo's shots as yours
    const plan = rp && a.kind === 'ranged' && this.skills
      ? (a.skill ? this.skills.ensure(a.skill) : Promise.resolve()).then(() => {
        const ld = a.skill ? this.skills.levelData(a.skill, a.skillLevel) : null;
        const mobs = a.targets.map((t) => this.lifeByOid.get(t.oid)).filter((e) => e && !e.pending);
        const own = this.remoteShots(rp, a, ld, mobs, delay);
        if (own && BOX_SHOTS.has(a.skill)) return own;
        const shot = this.shotPlan(rp, a.skill, a.skillLevel, ld, ld?.range || 400, 0, mobs);
        shot.partner = !!rp.partner && !NO_PARTNER.has(a.skill);
        if (own) { shot.arrows = false; shot.orb = null; }
        this.shotFx(shot, rp, a.skill, ld, a.projectile, delay);
        return own || shot;
      })
      : Promise.resolve(null);
    Promise.all([ball, plan]).then(([hasBall, plan]) => {
      const shoots = rp && (a.kind === 'ranged' || hasBall) && !SHOTLESS.has(a.skill);
      let order = a.targets;
      // a swing's hits go through the monsters from one end, starting on the side where they lie
      if (!shoots && a.kind !== 'magic' && rp && a.skill !== BAND_OF_THIEVES && a.skill !== SPARK) {
        const x = (t) => this.lifeByOid.get(t.oid)?.x ?? rp.x;
        const dir = order.reduce((sum, t) => sum + x(t) - rp.x, 0) > 0 ? 1 : -1;
        order = [...order].sort((p, q) => (x(p) - x(q)) * dir);
      }
      const charged = this.chargeLook(a.skill, rp);
      const looks = a.skill === BAND_OF_THIEVES ? this.thiefLooks(a.skill, order.length) : charged !== null ? order.map(() => charged) : [];
      let fired = 0;
      for (const [i, t] of order.entries()) {
        const e = this.lifeByOid.get(t.oid);
        if (!e || e.pending) continue;
        fired++;
        e.pendingHits = (e.pendingHits || 0) + 1;
        // which of the skill's hit art this monster gets, and its hitAfter: the art starts that far ahead of the blow
        // (Meteor Shower's 1800ms...), as the client's hit queue has it for everyone's attacks
        if (looks[i] == null) looks[i] = this.hitIndex(a.skill, rp, a.skillLevel || null);
        const cash = a.kind === 'ranged' && [5020, 5021, 5022].includes(Math.floor(a.projectile / 1000)) ? a.projectile : 0;
        const planned = plan?.targets.find((p) => p.mob === e);
        const at = planned ? delay + planned.delay : shoots ? null : delay + hitWave(i, a.kind, a.skill, true);
        const lead = at !== null && a.skill ? this.hitLead(a.skill, looks[i] ?? null, rp, a.skillLevel || null) : 0;
        if (lead) this.after(Math.max(0, at - lead), () => this.playHitEffect(a.skill, e, rp, t.dmg, looks[i] ?? null, cash, null, 'art', null, a.skillLevel || null, rp?.attack));
        const land = () => {
          e.takeDamage(t.dmg.reduce((s, x) => s + x, 0));   // the flinch is its controller's to show
          if (!NO_NUMBERS.has(a.skill)) this.damageNumbers(e, t.dmg, false, a.skill, t.crit, ...this.lineTiming(rp), rp);
          this.playHitEffect(a.skill, e, rp, t.dmg, looks[i] ?? null, cash, null, lead ? 'sound' : 'both', null, a.skillLevel || null, rp?.attack);
          const last = lineDelay(a.skill, t.dmg.length - 1, ...this.lineTiming(rp));
          this.linesLanded(e, last);
          if (--e.pendingHits <= 0) { if (e.queuedKill) this.after(last, () => { if (e.queuedKill) this.finishKill(e); }); else this.releaseDrops(e); }
        };
        if (at !== null) this.after(at + (LATE_BLOWS.has(a.skill) && this.hitTimeOf(a.skill) === null ? 360 : 0), land);
        else this.after(delay, () => this.shoot(a.skill, rp, e, a.projectile, land));
      }
      // a spell that hit nothing we can see still flies, as our own miss does: 300px ahead, stopped by a wall
      if (rp && hasBall && !fired && !AREA_SPELLS.has(a.skill) && a.skill !== CHAIN_LIGHTNING && !SWEEPS.has(a.skill)) {
        const x = Math.round(rp.x), y = Math.round(rp.y) - 28, at = { x: x + (rp.facingRight ? 300 : -300), y };
        const way = this.spellFlight(rp, this.shotBlocked(x, y, at.x, at.y) || at);
        this.after(delay, () => this.shoot(a.skill, rp, null, 0, null, way));
      }
    });
  }

  onPlayerDamaged(d) {
    const rp = this.others.get(d.id);
    // Shadow Shifter dodged it: its art, a MISS
    if (rp && d.damage === -1 && d.fake) {
      this.playSkillEffect(d.fake, rp, false, 'special');
      if (d.fake === 4120002 || d.fake === 4220002) setExpression(rp, 2, HIT_FACE_TIME);   // (Shadow Shifter's, not Guardian's)
      this.vfx?.damage(rp, [0], 'violet'); return;
    }
    if (rp) this.vfx?.damage(rp, [d.damage], 'violet');
    if (rp && d.damage > 0) setExpression(rp, 1, HIT_FACE_TIME);
    const dam = rp && d.mobId && CHAR_DAM[d.from];
    if (dam) sfx.play(`Mob/${pad(d.mobId, 7)}/${dam}`, { volume: this.volumeAt(rp.x, rp.y) });
    if (rp && d.mobId && d.from >= 0) this.remoteHitArt(rp, d);
  }
  /**
   * A monster's attack hit another player: the attack's hit art, at a random point of their body (turned the way the
   * blow came), or on them, turned as they face, when it is attach.
   */
  async remoteHitArt(rp, d) {
    const mob = await this.assets.json(`Mob/${pad(d.mobId, 7)}.img`), hit = mob?.[`attack${d.from + 1}`]?.info?.hit;
    const fx = hit && Game.fxNode(hit);
    if (!fx || this.others.get(rp.id) !== rp) return;
    const anim = new Anim(fx, false);
    await this.assets.preload(anim.frames);
    if (Number(hit.attach)) { this.fx.push({ anim, follow: rp, flip: !!rp.facingRight }); return; }
    const x = rp.x - 22 + Math.random() * 44, y = rp.y - 65 + Math.random() * 65;
    this.fx.push({ anim, x, y, flip: !!d.direction });
  }
}
