import { spriteFrame } from '../characters/character.js';
import { CODE_TO_SC, defaultKeymap, DEFAULT_QUICKSLOTS, DEFAULT_QUICKSLOTS2, DEFAULT_QUICKSLOTS3 } from '../input/keymap.js';
import { loadControls, PadInput } from '../input/controls.js';
import { GamePad } from '../input/pad/gamepad.js';
import { DojoWindow } from '../ui/events/dojo.js';
import { PyramidWindow } from '../ui/events/pyramid.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { Weather, drawFloatNotice } from '../world/weather.js';
import { AvatarBanner } from '../ui/cash/megaphone.js';
import { MapleTVScreen } from '../ui/cash/mapletv.js';
import { drawTip } from '../ui/kit/win.js';
import { dress, wearing } from '../ui/kit/look.js';
import { beginPlaces, endPlaces } from '../ui/kit/lookplaces.js';
import { drawPartyHp } from '../ui/social/social.js';
import { ShopBoards } from '../world/shopboards.js';
import { Kites } from '../world/kites.js';
import { PerfMeter } from '../debug/perfmeter.js';
import { settings } from '../app/settings.js';
import { VIEW_W, VIEW_H, UI_W, UI_SCALE, snapToPixels } from '../render/view.js';
import { frameMaker } from '../characters/framemaker.js';
import { FramePace } from '../render/framepace.js';
import { BUILD } from '../app/build.js';
import { CHAIN_LIGHTNING, MESO_EXPLOSION, BAND_OF_THIEVES, MAGIC_AT_ONCE, CHAT_COLORS, isPetPart } from './shared.js';
import { GameHandlers } from './handlers.js';
import { GameSession } from './session.js';
import { GameInput } from '../input/game-input.js';
import { GameLooks } from '../characters/looks.js';
import { ownEmoteFrames, ownEmoteName } from '../characters/own-looks.js';
import { GameStats } from '../characters/stats.js';
import { GamePlayers } from '../world/players.js';
import { GameField } from '../world/field.js';
import { GameLife } from '../world/life.js';
import { GameMovement } from '../world/movement.js';
import { GameEvents } from '../fields/events.js';
import { GameAttacks } from '../combat/attacks.js';
import { GameCasting } from '../combat/casting.js';
import { GameSkillArt } from '../combat/skill-art.js';
import { GameMonsters } from '../combat/monsters.js';
import { GameCompanions } from '../companions/game-companions.js';
import { GameInventory } from '../items/inventory.js';
import { GameCashItems } from '../items/cash-items.js';
import { GameGroups } from '../social/groups.js';
import { GameChat } from '../social/chat.js';
import { GameTrade } from '../social/trade.js';
import { GameQuests } from '../quests/game-quests.js';
import { GameDraw } from '../render/draw.js';   // the original camera filter (see updateCamera)
import { sfx } from '../data/audio.js';
/**
 * Pet equipment, by pet: accessory, Label Ring, Quote Ring and the ability items (Item Pouch, Meso Magnet, Wing Boots,
 * Binocular, Magic Scales, Item Ignore Pendant); the Auto HP / MP Potion Pouches are shared by all three.
 */
export const PET_SLOTS = [
  { acc: -114, label: -121, quote: -129, pouch: -122, magnet: -123, boots: -126, binocular: -127, scales: -128, ignore: -146 },
  { acc: -130, label: -131, quote: -132, pouch: -133, magnet: -134, boots: -135, binocular: -136, scales: -137, ignore: -147 },
  { acc: -138, label: -139, quote: -140, pouch: -141, magnet: -142, boots: -143, binocular: -144, scales: -145, ignore: -148 },
];
for (const s of PET_SLOTS) s.ability = [s.pouch, s.magnet, s.boots, s.binocular, s.scales, s.ignore];
export const SHARED_PET_SLOTS = [-124, -125];
export const MESO_ID = 2147483647;

/**
 * Calls fn every ms while the page is hidden, on a worker's beat: a hidden page gets no frames, and browsers slow its
 * own timers to one a second or less. Some give a window that others cover no frames either and don't say it is hidden:
 * `still` tells of that (no frame for a while).
 */
function whileHidden(ms, still, fn) {
  let beat = null;
  const set = () => {
    const out = document.hidden || still();
    if (out && !beat) {
      const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: 'text/javascript' }));
      // (its address goes once it beats, not at once: Safari reads it only after this, and then had no worker at all)
      let kept = true;
      const drop = () => { if (kept) { kept = false; URL.revokeObjectURL(url); } };
      try { beat = new Worker(url); beat.onmessage = () => { drop(); if (document.hidden || still()) fn(); }; beat.onerror = drop; } catch { drop(); /* no workers: it waits, as before */ }
    } else if (!out && beat) { beat.terminate(); beat = null; }
  };
  document.addEventListener('visibilitychange', set);
  setInterval(set, 500);
  set();
}

/**
 * Keyboard state by physical key. Arrows are fixed; everything else is resolved through the
 * server keymap (scancode -> {type, action}) by Game.
 */
class Input {
  constructor(canvas) {
    this.down = new Set(); this.pressed = new Set(); this.repeats = new Set(); this.clicks = [];
    this.events = [];   // every press (the system's repeats too) and release, in order, with its time, for the key commands
    this.sources = new Map();   // controller / touch: source -> codes it holds
    const ARROWS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    const map = (e) => ARROWS[e.code] || (CODE_TO_SC[e.code] ? e.code : null);
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (document.querySelector('.modal-overlay')) return;
      const k = map(e) || (e.code === 'Numpad0' ? 'Numpad0' : null); if (!k || e.code === 'Enter' || e.code === 'Escape') return;
      e.preventDefault();
      if (this.filter?.(k, 1)) return;   // held back (the Dojo's Ctrl + Alt)
      if (!this.down.has(k)) this.pressed.add(k);
      if (e.repeat) this.repeats.add(k);   // the system's key repeat: only the last key pressed repeats
      this.down.add(k);
      this.events.push({ k, down: 1, t: e.timeStamp });
    });
    addEventListener('keyup', (e) => { const k = map(e); if (k) { this.filter?.(k, 0); this.down.delete(k); this.events.push({ k, down: 0, t: e.timeStamp }); } });
    addEventListener('blur', () => this.down.clear());
    // NPCs open on a double-click, as in the client
    canvas.addEventListener('dblclick', (e) => {
      const r = canvas.getBoundingClientRect();
      this.clicks.push({ x: ((e.clientX - r.left) / r.width) * VIEW_W, y: ((e.clientY - r.top) / r.height) * VIEW_H });
    });
    // a single click only counts on an NPC's quest icon
    canvas.addEventListener('click', (e) => {
      const r = canvas.getBoundingClientRect();
      this.clicks.push({ x: ((e.clientX - r.left) / r.width) * VIEW_W, y: ((e.clientY - r.top) / r.height) * VIEW_H, single: true });
    });
  }
  /**
   * Another source of held codes (the controller, the touch controls): what it holds now. A code it starts to hold
   * counts as pressed this frame unless the keyboard already holds it; letting go of it leaves the keyboard's alone.
   */
  setHeld(source, codes) {
    const before = this.sources.get(source) || new Set();
    for (const c of codes) if (!before.has(c) && !this.is(c)) { this.pressed.add(c); this.events.push({ k: c, down: 1 }); }
    this.sources.set(source, new Set(codes));
    for (const c of before) if (!this.is(c)) this.events.push({ k: c, down: 0 });
  }
  /** Every code held by the keyboard or any other source. */
  held() {
    const all = new Set(this.down);
    for (const s of this.sources.values()) for (const c of s) all.add(c);
    return all;
  }
  is(k) {
    if (this.down.has(k)) return true;
    for (const s of this.sources.values()) if (s.has(k)) return true;
    return false;
  }
  hit(k) { return this.pressed.has(k); }
  repeated(k) { return this.repeats.has(k); }
  endFrame() { this.pressed.clear(); this.repeats.clear(); this.clicks.length = 0; this.events.length = 0; }
  /** A press held back earlier, let through now (`held`: the key is still down). */
  inject(k, held) {
    if (!this.down.has(k)) this.pressed.add(k);
    if (held) this.down.add(k);
    this.events.push({ k, down: 1 });
  }
}

/** Another character on the map (SPAWN_PLAYER / MOVE_PLAYER). */
/**
 * Face expressions: the emotion number indexes this list (1 = hit). An expression loops its Face.img frames
 * for its own delay (5s when it has none), then the face goes back to default, which blinks now and then.
 */
export const EMOTES = ['hit', 'smile', 'troubled', 'cry', 'angry', 'bewildered', 'stunned', 'vomit', 'oops', 'cheers', 'chu',
  'wink', 'pain', 'glitter', 'blaze', 'shine', 'love', 'despair', 'hum', 'bowing', 'hot', 'dam'];   // a hit that does damage shows the hit face for 1.5s
export function setExpression(ent, n, time = null) {
  const name = EMOTES[n - 1];
  ent.exprSeq = (ent.exprSeq || 0) + 1;
  if (name) ent.expr = { name, frame: 0, t: 0, left: time };
  else if (ownEmoteName(n)) {   // one made in the editor: its item brings the pictures (a face can have its own for it)
    const seq = ent.exprSeq;
    ownEmoteFrames(n).then((node) => { if (node && ent.exprSeq === seq) ent.expr = { name: ownEmoteName(n), frame: 0, t: 0, left: time, node }; });
  }
}
export function stepExpression(ent, look, dt) {
  let e = ent.expr;
  if (!e) {
    // idle: blink every few seconds
    if ((ent.blinkT = (ent.blinkT ?? 2 + Math.random() * 4) - dt) > 0) return;
    ent.blinkT = 2 + Math.random() * 4;
    e = ent.expr = { name: 'blink', frame: 0, t: 0, left: Infinity, once: true };
  }
  const node = look?.face?.[e.name] || (look && e.node);
  if (!node) { ent.expr = null; return; }
  if (e.left === null) e.left = (Number(node.delay) || 5000) / 1000;   // an expression's own length, else 5s
  const frames = Object.keys(node).filter((k) => /^\d+$/.test(k)).length;
  e.left -= dt; e.t += dt * 1000;
  const delay = node[e.frame]?.delay || 500;
  if (e.t >= delay && frames > 1) {
    e.t -= delay; e.frame++;
    if (e.frame >= frames) { if (e.once) { ent.expr = null; return; } e.frame = 0; }
  }
  if (e.left <= 0) ent.expr = null;
}
/**
 * Characters on a ladder or rope (ladder2, rope2, and a ghost's ghostladder / ghostrope) are drawn facing left
 * whichever way they face; anything else, a ghost too, is mirrored when they face right.
 */
const CLIMBING = /^(ladder|rope)2?$/;
export const drawnRight = (ent) => !!ent.facingRight && !CLIMBING.test(ent.action);
const REMOTE_MAGIC_WAVE = new Set([2201005, 2301002]);
export function hitWave(i, kind, skillId, remote = false) {
  if (skillId === MESO_EXPLOSION) return 0;   // every monster at once
  if (skillId === CHAIN_LIGHTNING && !remote) return i * 100;
  if (kind === 'magic') return (remote ? REMOTE_MAGIC_WAVE.has(skillId) : !MAGIC_AT_ONCE.has(skillId)) ? i * 50 : 0;
  if (skillId === BAND_OF_THIEVES && !remote) return i ? 280 : 0;
  return Math.min(i * 70, 280);
}

/**
 * A monster's place among the monsters of its page: a lower zMass in front; the parts of Zakum, Horntail and Balrog
 * each in their set place (Horntail's Head B over Heads A and C, then hands, legs, wings and tails).
 */
const MOB_DEPTH = new Map([
  ...[8800000, 8800001, 8800002, 8810018].map((id) => [id, -2]),
  ...[8800009, 8800010, 8810003, 8810011].map((id) => [id, -3]),
  ...[8800007, 8800008, 8810002, 8810010, 8810004, 8810012].map((id) => [id, -4]),
  ...[8800005, 8800006, 8810005, 8810013, 8810006, 8810014].map((id) => [id, -5]),
  ...[8800003, 8800004, 8810008, 8810016].map((id) => [id, -6]),
  ...[8810007, 8810015].map((id) => [id, -7]),
  ...[8810009, 8810017].map((id) => [id, -8]),
]);
const BALROG_BACK = [new Set([8830001, 8830002, 8830004, 8830005, 8830006, 8830008, 8830009, 8830011, 8830012, 8830013]), new Set([8830000, 8830003, 8830007, 8830010])];
/**
 * The page a monster is drawn in, and its zMass there: its floor's. Off any floor (a jump, a blow, a path point
 * with no floor) it stays where it was; one that hasn't stood anywhere yet is on page 7.
 */
const mobPage = (e) => {
  if (e.fh) { e.drawPage = e.fh.layer; e.drawZMass = e.fh.zMass; }
  return e.drawPage ?? 7;
};
const mobDepth = (e) => {
  const id = Number(e.spawn?.id);
  if (BALROG_BACK[0].has(id)) return -1e6;
  if (BALROG_BACK[1].has(id)) return -1e6 - 1;
  mobPage(e);
  return -10 * (e.drawZMass || 0) + (MOB_DEPTH.get(id) || 0);
};

export class Game {
  /** net: ChannelSession when playing online, null for the offline map viewer. */
  constructor(canvas, assets, look, hooks = {}, net = null) {
    // the Party Search kept with your session: 0 none, 1 searching, 2 paused; what it looks for; whether to take it up
    // again on the next map (after a channel change or the Cash Shop)
    this.partySearch = { state: 0, min: 0, max: 0, members: 0, mask: 0, restore: false };
    // (opaque: nothing shows through the game, so the browser needn't blend it with the page behind)
    this.canvas = canvas; this.ctx = dress(snapToPixels(canvas.getContext('2d', { alpha: false })));
    this.frames = frameMaker; frameMaker.start();   // frames made ahead of use are made off the page's thread, where the browser can
    canvas.width = VIEW_W; canvas.height = VIEW_H; this.ctx.resync?.();   // (a resized canvas starts its context over)
    this.ctx.imageSmoothingEnabled = false;
    this.assets = assets; this.look = look; this.hooks = hooks; this.net = net;
    this.input = new Input(canvas);
    this.input.filter = (k, down) => (down && !!this.fieldMode?.key?.(k)) || this.dojoKey(k, down)
      || (down && !!this.windows?.keyHolder && !['left', 'right', 'up', 'down'].includes(k));   // a window with the keyboard (SkillUp)   // the Carnival window's Tab / F1-F12 first
    this.controls = loadControls();          // controller and touch layouts, kept in this browser
    this.padInput = new PadInput(this.input, () => this.controls?.padMove || 'ls');
    this.padInput.nav = this.gamePad = new GamePad(this);   // the controller in the windows
    this.cam = { x: 0, y: 0, w: VIEW_W, h: VIEW_H };
    this.player = {
      name: 'Player', x: 0, y: 0, vx: 0, vy: 0, fh: null, ladder: null, facingRight: false,
      action: 'stand1', frame: 0, frameT: 0, attack: null, ignoreFh: null, ignoreT: 0, chat: null,
    };
    this.effects = [];
    this.weather = new Weather(this); this.avatarBanner = new AvatarBanner(this); this.mapleTV = new MapleTVScreen(this);
    this.others = new Map(); this.drops = new Map(); this.pendingDrops = new Map(); this.lifeByOid = new Map(); this.pets = new Map(); this.summons = new Map();
    this.dragons = new Map();   // an Evan's dragon, by owner
    this.boards = new ShopBoards(this);
    this.kites = new Kites(this);
    this.queue = []; this.loading = false;
    this.fps = 0; this._frames = 0; this._fpsT = 0;
    this.moveBuf = []; this.moveTotal = 0;
    this.invincible = 0; this.portalCooldown = 0;
    this.stats = null; this.inventory = null; this.meso = 0;
    this.keymap = defaultKeymap();
    this.quickKeys = [...DEFAULT_QUICKSLOTS];   // the quick slots' keys, from the server
    this.quickKeys3 = [...DEFAULT_QUICKSLOTS3];  // the third's and fourth's, for a UI look with as many
    this.quickKeys2 = [...DEFAULT_QUICKSLOTS2];  // the second quick slot panel's, kept in this browser
    this.buffs = [];   // {source, until, m1, m2}
    this.fx = [];      // skill effect animations {anim, x, y, flip, follow}
    this.shots = [];   // projectiles {anim, x, y, tx, ty, t, dur, onHit}
    this.grenades = [];   // thrown grenades {anim, x, y, vx, vy, t, flip, land}
  }
  async showSingle(win) { await this.assets.preload(win.frames()); this.windows.show(win); return win; }
  // ------------------------------------------------------------------ exclusive requests
  /**
   * Requests the server answers before another may go (return scrolls, skill books...): nothing may be waiting
   * for an answer, you must be alive (unless ignoreHp), and at least `ms` must have passed since the last one was
   * sent or answered. A stat change or inventory operation flagged as the answer, or the request's own result,
   * frees it again.
   */
  canExclusive(ms, ignoreHp = false) {
    const x = this.excl ??= { busy: false, at: -Infinity };
    return !x.busy && (ignoreHp || (this.stats?.hp ?? 0) > 0) && performance.now() - x.at >= ms;
  }
  lockExclusive() { this.excl = { busy: true, at: performance.now() }; }
  releaseExclusive() { this.excl = { busy: false, at: performance.now() }; }
  /** A Game Option switch (on unless turned off). */
  optionAllowed(key) {
    try { return JSON.parse(localStorage.getItem('maple.gameopt') || '{}')[key] !== false; } catch { return true; }
  }
  /** A modal window with its art loaded first. */
  showModal(w) { this.assets.preload(w.frames()).then(() => this.windows.show(w)); }

  // ------------------------------------------------------------------ loop
  /**
   * The game goes on while its tab or window is hidden, as the v83 client does in the background: the monsters it
   * moves would stand still for everyone on the map otherwise. Nothing is drawn, and what happens is silent.
   */
  stepHidden(sec) {
    if (sec > 1) { this.catchUpPaths(sec - 1); sec = 1; }   // (the computer slept: only the last second is played)
    sfx.quiet = true;
    try {
      for (; sec > 0 && this.map && !this.loading; sec -= 0.05) { this.update(Math.min(sec, 0.05)); this.input.endFrame(); }
    } finally { sfx.quiet = false; }
  }
  /**
   * A hidden browser tab gets no frames, but MOVE_PLAYER / MOVE_PET / MOVE_SUMMON / MOVE_MONSTER keep arriving and
   * queue. The v83 client keeps running in the background and times a path against the current time,
   * so what came in meanwhile has already played when you look. Play the missed time through
   * every queued path at once, in 50ms steps, until it is used up or nothing is left to play.
   */
  catchUpPaths(sec) {
    const STEP = 0.05;
    for (let t = 0; t < sec; t += STEP) {
      let any = false;
      for (const rp of this.others.values()) if (rp.path) { rp.update(STEP); any = true; }
      for (const pet of this.pets.values()) if (!pet.mine && pet.path) { pet.replay(STEP); any = true; }
      for (const sm of this.summons.values()) if (sm.path) { sm.replay(STEP); any = true; }
      for (const m of this.map?.life || []) if (m.path && m.online && !m.controlled && !m.dying && m.playPath) { m.playPath(STEP); any = true; }
      if (!any) break;
    }
  }
  start() {
    this.setResolution();   // the window's shape as it is now (FIT TO SCREEN), whatever it was while logging in
    // the server has a newer build than this page is running (it keeps the one it loaded until it is reloaded): said
    // once in the chat, looked for every minute and when the tab comes back
    const newer = async () => {
      if (this.newBuild || BUILD === 'dev' || document.hidden || !this.hud?.message) return;
      try {
        const got = await fetch('/build.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null));
        if (!got?.id || got.id === BUILD || this.newBuild) return;
        this.newBuild = got.id;
        this.hud.message('Voyage has been updated. Reload the page to get the new version.', CHAT_COLORS.notice);
      } catch { /* offline, or a server without it: nothing to say */ }
    };
    if (!this.buildWatch) { this.buildWatch = setInterval(newer, 60000); document.addEventListener('visibilitychange', newer); }
    let last = performance.now();
    let next = 0, frameAt = performance.now();
    const pace = new FramePace();   // the game moves by whole refreshes, not the browser's wobbly frame times
    const loop = (t) => {
      // the next frame is booked first: an error in one frame must never stop the game for good
      requestAnimationFrame(loop);
      frameAt = performance.now();
      pace.offer(t);
      const meter = settings.fpsMeter ? (this.perf ??= new PerfMeter()) : null;
      meter?.offer(t);
      // System Option FRAME RATE: every screen refresh (VSync), or held to 60 / 30 a second on the refresh's beat
      const cap = settings.fps === 60 || settings.fps === 30 ? 1000 / settings.fps : 0;
      if (cap) {
        if (t - next > cap || next - t > cap) next = t;   // a late frame, a pause, or a cap just changed: start the beat again
        // (a refresh up to 40% of a frame early still draws: a display at 60.1Hz must not drop one now and then)
        if (t < next - cap * 0.4) return;
        next += cap;
      }
      const gap = Math.max(0, t - last) / 1000, dt = Math.min(pace.step(t - last) / 1000, 0.05);
      last = t;
      if (this.map && !this.loading) {
        try {
          if (gap > 0.25) this.catchUpPaths(gap - dt);
          const u0 = performance.now(); this.update(dt); const u1 = performance.now(); this.render();
          if (meter) { meter.frame(t, u1 - u0, performance.now() - u1, this); meter.draw(this.ctx, this); }
        } catch (e) {
          const key = String(e?.message);
          if (this._lastLoopError !== key) { this._lastLoopError = key; console.error('frame failed', e); }
          for (let i = 0; i < 32; i++) this.ctx.restore();   // close whatever the failed frame left open
        }
      } else if (this.map && this.loading) this.dimWhileLoading();
      this.input.endFrame();
      this._frames++; this._fpsT += dt;
      if (this._fpsT >= 1) { this.fps = this._frames; this._frames = 0; this._fpsT = 0; }
    };
    requestAnimationFrame(loop);
    whileHidden(50, () => !!this.net && performance.now() - frameAt > 1000, () => {
      const now = performance.now(), sec = (now - last) / 1000;
      last = now;
      try { this.stepHidden(sec); } catch (e) {
        const key = String(e?.message);
        if (this._lastLoopError !== key) { this._lastLoopError = key; console.error('step failed', e); }
      }
    });
  }

  update(dt) {
    this.frameDt = dt;
    // with /fps on, what the update goes on, part by part (perfmeter.js): each lap adds the time since the last one
    const P = (this.updateParts = settings.fpsMeter && this.perf ? { map: 0, ui: 0, quests: 0, mobs: 0, you: 0, others: 0, fx: 0, timers: 0, rest: 0 } : null);
    let tm = P ? performance.now() : 0;
    const lap = (k) => { if (!P) return; const n = performance.now(); P[k] += n - tm; tm = n; };
    if (!document.hidden) this.padInput?.poll();
    if (this.inCashShop) { this.windows?.update(dt); return; }   // the shop screen is all there is
    if (this.uiLocked || this.uiDisabled) { const i = this.input; i.down.clear(); i.pressed.clear(); i.repeats.clear(); i.clicks.length = 0; }
    if (this.direction) { this.direction.update(dt); if (this.direction.done) this.direction = null; }
    this.map.update(dt);
    this.map.updateHidden(this.player.x, this.player.y);
    lap('map');
    this.statusBar?.update(dt);
    this.windows?.update(dt);
    this.vfx?.update(dt);
    this.weather.update(dt);
    this.kites.update(dt);
    this.fieldMode?.update?.(dt);
    lap('ui');
    const p = this.player;
    if (p.morphView) p.morphView.update(p, p.action, !!p.attack, dt, p.attack ? p.attackScale || 1 : 1);
    for (const rp of this.others.values()) if (rp.morphView) rp.morphView.update(rp, rp.action, !!rp.attack, dt, rp.attack ? rp.attackScale || 1 : 1);
    this.questAlert?.update(dt * 1000); this.questAlert?.tick();
    lap('quests');
    for (const e of this.map.life) if (e.removed && e.leaveType !== undefined) this.bossGone(e);
    this.map.life = this.map.life.filter((e) => !e.removed);
    if (this.reactors) for (const [oid, r] of this.reactors) { r.update(dt); if (r.removed) this.reactors.delete(oid); }
    this.guide?.update(dt);
    this.guildBoss?.update(dt);
    this.updateDiseases(dt);
    this.updateAranCombo(dt);
    (this.dojo ??= new DojoWindow(this)).update(dt);
    (this.pyramid ??= new PyramidWindow(this)).update(dt);
    if (this.net) this.autoAggro();
    if (this.net) this.monsterBombs();
    this.revealChildren();
    if (this.net) this.friendlyMobHit();
    if (this.net) this.hypnoTouch();
    if (this.net) this.hypnoTargets();
    for (const e of this.map.life) if (e.kind === 'Mob' && e.chat && (e.chat.t -= dt) <= 0) e.chat = null;   // monsters' lines run out
    for (const e of this.map.life) {
      if (e.kind !== 'Mob') continue;
      if (e.hpQueue?.length || e.hpGauge) this.takeMobHp(e, performance.now());
      if (e.dots) this.dotTicks(e, performance.now());
    }
    if (this.net && this.petMpArmed) this.petAutoPot('mp');
    if (this.net) this.touchReactors();
    if (this.net) this.obstaclesHitMobs();
    lap('mobs');
    if (this.fade?.dir === 'out' || this.dead) this.pendingSkill = 0;   // a skill clicked as a ghost isn't kept for later
    if (this.fade?.dir !== 'out') { if (this.dead) this.updateDeadBody(dt); else this.updatePlayer(dt); }   // you stand still while the old map goes dark
    lap('you');
    for (const rp of this.others.values()) { rp.update(dt); this.watchDeath(rp); stepExpression(rp, rp.look, dt); this.stepItemFx(rp, dt); this.stepEquipFx(rp, rp.look, dt); this.stepSetFx(rp, dt); }
    lap('others');
    stepExpression(this.player, this.look, dt);
    this.stepItemFx(this.player, dt);
    this.stepSetFx(this.player, dt);
    this.stepEquipFx(this.player, this.look, dt);
    this.updateRingFx(dt);
    lap('you');
    if (this.player.fh) this.ownerGroup = this.player.fh.group;
    for (const pet of this.pets.values()) pet.update(dt);
    for (const [oid, sm] of this.summons) { sm.update(dt); if (sm.gone) this.summons.delete(oid); }
    if (this.net) { this.petLootStep(dt); this.petRestCheck(dt); }
    if (this.player.chat && (this.player.chat.t -= dt) <= 0) this.player.chat = null;
    this.updateDrops(dt);
    this.updateFx(dt);
    lap('fx');
    this.runTimers(dt);
    lap('timers');
    if (this.skillLoop && !this.skillLoop.held()) { this.skillLoop.stop(); this.skillLoop = null; }
    this.playTimeNote();
    this.mapleTip();
    if (this.shake) this.shakeStep(dt);
    this.loadAfterimage();
    this.handleHotkeys();
    if (this.net) { this.syncMovement(dt); this.puppetAggro(dt); this.checkTouchDamage(dt); this.handleClicks(); this.regen(dt); }
    this.updateCamera(dt);
    for (const e of this.effects) e.t += dt;
    this.effects = this.effects.filter((e) => e.t < 1.2);
    lap('rest');
  }
  /** Run fn after ms of game time (timers pause with the game, unlike setTimeout). */
  after(ms, fn) { if (ms <= 0) fn(); else (this.timers ??= []).push({ t: ms / 1000, fn }); }
  runTimers(dt) {
    if (!this.timers?.length) return;
    const due = [];
    this.timers = this.timers.filter((x) => ((x.t -= dt) > 0 ? true : (due.push(x.fn), false)));
    for (const fn of due) fn();
  }
  /** Nimble Body, Bullet Time, Quick Motion (and Amazon's, accuracy only): x accuracy, y avoid. */
  static BEGINNER_PASSIVES = [4000000, 14000000, 5000000, 15000000];

  notice(text) {
    if (this.lastNotice === text && performance.now() - this.lastNoticeT < 1500) return;
    this.lastNotice = text; this.lastNoticeT = performance.now();
    this.hud?.message(text, CHAT_COLOR.error);
  }

  render() {
    this.fitBacking();
    spriteFrame();   // a new frame: characters' frame images may be made again (character.js)
    const ctx = this.ctx, map = this.map, p = this.player;
    // with /fps on, what the drawing goes on, part by part (perfmeter.js): each lap adds the time since the last one
    const P = (this.drawParts = settings.fpsMeter && this.perf ? { backs: 0, map: 0, mobs: 0, chars: 0, other: 0, fx: 0, ui: 0 } : null);
    let tm = P ? performance.now() : 0;
    // (/fps deep: each lap first waits until the browser has drawn what was asked for, so the time is the whole cost)
    const deep = P && this.perf.deep ? this.perf : null;
    const lap = (k) => { if (!P) return; if (deep) deep.settle(this.canvas); const n = performance.now(); P[k] += n - tm; tm = n; };
    if (this.inCashShop) {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.save(); ctx.scale(UI_SCALE, UI_SCALE); this.windows?.draw(ctx);
      // the server's scrolling notice runs over the shop screen (800 wide, centred): the text alone, near the top
      this.hud?.drawBanner?.(ctx, false, { x: (UI_W - 800) >> 1, w: 800 });
      ctx.restore();
      return;
    }
    // the world is drawn from the camera's whole game pixel, then moved by the rest of it (a step of the canvas's grid),
    // so everything placed on whole pixels stays on the grid and the view still glides; this.cam is the whole-pixel
    // camera while it is drawn
    const real = this.cam, ix = Math.floor(real.x), iy = Math.floor(real.y);
    const cam = { ...real, x: ix + (this.shake?.dx || 0), y: iy + (this.shake?.dy || 0) };
    this.viewBox = { l: cam.x, t: cam.y, r: cam.x + (cam.w ?? VIEW_W), b: cam.y + (cam.h ?? VIEW_H) };
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // backgrounds (and the screen's own weather) move at their own rates: drawn from the camera as it is, not shifted
    const view = { ...real, x: real.x + (this.shake?.dx || 0), y: real.y + (this.shake?.dy || 0) };
    const unshifted = (fn) => { ctx.save(); ctx.translate(real.x - ix, real.y - iy); fn(); ctx.restore(); };
    map.drawBacks(ctx, view, false);
    lap('backs');
    this.cam = cam;
    ctx.save();
    ctx.translate(ix - real.x, iy - real.y);

    const inShop = (e) => e.box?.type === 4;
    const chars = this.drawOrder(ctx, cam, inShop), playerLayer = this.playerZ.page;
    const mobs = map.life.filter((e) => e.kind !== 'Npc').map((e) => ({ e, k: mobDepth(e) })).sort((a, b) => a.k - b.k).map((x) => x.e);
    for (let l = 0; l < 8; l++) {
      if (l === 3) this.fieldMode?.drawWorld?.(ctx, cam);   // an event field's pieces stand just behind page 3
      map.drawLayer(ctx, cam, l);
      lap('map');
      // each in its own page, whatever page you are on: the ship in the one its map names, over that page's own
      // pieces; a Mystic Door in the page of the floor under it, behind the monsters and characters there
      if (l === this.ship?.page) this.drawShip(ctx, cam);
      this.drawDoors(ctx, cam, l);
      lap('other');
      for (const e of mobs) if (!(e.flying && !e.doomArt) && mobPage(e) === l && this.lifeInView(e)) e.draw(ctx, cam, this.assets);
      lap('mobs');
      if (this.reactors) for (const r of this.reactors.values()) if (r.layer === l && this.inView(r.x, r.y, 400, 500, 250)) r.draw(ctx, cam, this.assets);
      if (l === playerLayer) this.guildBoss?.draw(ctx, cam);
      if (l === playerLayer) {
        this.kites.draw(ctx, cam);
        this.drawCardPairs(ctx, cam);
      }
      lap('other');
      for (const c of chars) if (c.page === l) this.drawOrdered(ctx, cam, c);   // (a tombstone with them, just behind its ghost)
      lap('chars');
    }
    this.warmSprites();
    lap('chars');
    for (const e of mobs) if (e.flying && !e.doomArt && this.lifeInView(e)) e.draw(ctx, cam, this.assets);   // flyers go over every layer
    for (const sm of this.summons.values()) if (this.inView(sm.x, sm.y, 350, 450, 200)) sm.draw(ctx, cam);
    lap('mobs');
    this.guide?.draw(ctx, cam);
    this.drawDrops(ctx, cam);
    map.drawPortals(ctx, cam);
    this.drawMists(ctx, cam);   // over every page of the map and all who stand in it, where effects are
    this.drawRingFx(ctx, cam);
    this.drawDarkens(ctx, cam, null);   // one over the whole world (Combo Tempest's), under the skill art
    this.drawFx(ctx, cam);
    this.drawWeddingFx(ctx, cam, this.frameDt || 0);
    this.drawKeyGauge(ctx, cam);
    unshifted(() => map.drawBacks(ctx, view, true));
    map.drawClouds(ctx, cam);   // info/cloud's clouds, over the whole map
    this.fieldMode?.drawOver?.(ctx, cam);
    this.drawBalloons(ctx, cam);
    this.vfx?.drawWorld(ctx, cam);
    unshifted(() => this.weather.draw(ctx));
    this.mapleTV.draw(ctx, cam, this.map);
    drawPartyHp(ctx, this, cam);
    this.drawMapTips(ctx, cam);

    for (const e of this.effects) {
      if (e.t < 0) continue;
      const a = Math.max(0, 1 - e.t / 1.2);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `bold ${e.size || 26}px "Segoe UI", system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.lineWidth = 4; ctx.strokeStyle = '#2a0f00'; ctx.fillStyle = e.color || '#ffb32b';
      const x = e.x - cam.x, y = e.y - cam.y - e.t * 40;
      ctx.strokeText(e.text, x, y); ctx.fillText(e.text, x, y);
      ctx.restore();
    }
    this.drawFieldClock(ctx, this.cam);   // on the station's board, over every map layer
    ctx.restore();
    this.cam = real;
    this.applyZoom();
    this.direction?.draw(ctx, VIEW_W / 2, VIEW_H / 2);
    this.vfx?.drawScreen(ctx);
    lap('fx');
    const ui = !this.uiLocked;         // a locked UI (a scene) shows none of it but the scrolling notice
    ctx.save(); ctx.scale(UI_SCALE, UI_SCALE);   // the interface, at System Option's UI SIZE
    if (ui) {
      this.vfx?.drawHud(ctx);
      this.drawAranCombo(ctx);
      this.weather.drawNotice(ctx);
      this.drawScreenLines(ctx);
      if (this.quizNotice) drawFloatNotice(ctx, this.assets, this.quizNotice.N, this.quizNotice.text);
      this.avatarBanner.draw(ctx);
      this.drawClock(ctx);
      this.fieldMode?.drawHud?.(ctx);
      this.dojo?.draw(ctx);
      this.pyramid?.draw(ctx);
      this.witchTower?.draw(ctx);
      this.questMsg?.draw(ctx);         // quest progress, near the top
      this.drawQuestTimers(ctx);
      this.hud?.draw?.(ctx);            // what you gain, in the lower-right corner
    }
    this.hud?.drawBanner?.(ctx);        // the server's scrolling notice, under the bar and every window
    if (ui) {
      wearing('Tip');
      if (this.hoverTip) drawTip(ctx, this.hoverTip, this.hoverTip.x, this.hoverTip.y);
      wearing('StatusBar');
      if (this.statusBar && !settings.mobileUi) beginPlaces(this.statusBar.lookName, ctx, this.statusBar.lookWin);
      this.statusBar?.draw(ctx);
      endPlaces();
      wearing(null);
      this.windows?.draw(ctx);
    }
    this.vfx?.drawBoss(ctx);
    ctx.restore();
    const dark = this.darkness;
    if (dark > 0) { ctx.fillStyle = `rgba(0,0,0,${dark})`; ctx.fillRect(0, 0, VIEW_W, VIEW_H); }
    this.drawnDark = dark;
    this.statusBar?.dim(dark);
    lap('ui');
    deep?.settled(this.canvas);
  }

  /**
   * Nothing is drawn while a map loads, so the last frame stays up: it dims the rest of the way to black as the fade
   * would have it, and a long load reads as the map changing rather than the game stopping.
   */
  dimWhileLoading() {
    const was = this.drawnDark || 0, k = this.darkness;
    if (k <= was || was >= 1) return;
    this.ctx.fillStyle = `rgba(0,0,0,${1 - (1 - k) / (1 - was)})`;
    this.ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    this.drawnDark = k;
    this.statusBar?.dim(k);
  }
}

/**
 * The rest of Game's methods, kept by subject in their own files (each part's import is above): every part is
 * a class whose methods are copied onto Game, so they are Game's own.
 */
for (const part of [GameHandlers, GameSession, GameInput, GameLooks, GameStats, GamePlayers, GameField, GameLife, GameMovement, GameEvents, GameAttacks, GameCasting, GameSkillArt, GameMonsters, GameCompanions, GameInventory, GameCashItems, GameGroups, GameChat, GameTrade, GameQuests, GameDraw]) {
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(part.prototype))) if (key !== 'constructor') Object.defineProperty(Game.prototype, key, d);
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(part))) if (!['length', 'name', 'prototype'].includes(key)) Object.defineProperty(Game, key, d);
}

/**
 * Item ids to draw from our own equipped inventory: slot -N regular, -(N+100) its cash cover, -111 the cash weapon (kept
 * alongside the weapon). Pet equipment is not the character's.
 */
export function equippedIds(equipped) {
  const bySlot = {};
  for (const [k, it] of Object.entries(equipped)) {
    const s = Number(k);
    if (s > -100) bySlot[-s] ??= it.id;
  }
  for (const [k, it] of Object.entries(equipped)) {
    const s = Number(k);
    if (s <= -100 && s !== -111 && !isPetPart(-s - 100)) bySlot[-s - 100] = it.id;
  }
  const ids = Object.values(bySlot);
  if (equipped[-111]) ids.push(equipped[-111].id);
  return ids;
}

/**
 * Where an equip goes when worn: the character's slots (Equip window), or pet `pet`'s (its pet panel): accessory,
 * Label Ring (or Pet Collar), Quote Ring and the ability items; the potion pouches are shared. `info`: the item's, which
 * says where a pet tool made in the editor goes (madeTool).
 */
export function equipSlotFor(id, pet = 0, info = null) {
  const cat = Math.floor(id / 10000), P = PET_SLOTS[pet] || PET_SLOTS[0];
  const map = { 100: -1, 101: -2, 102: -3, 103: -4, 104: -5, 105: -5, 106: -6, 107: -7, 108: -8, 109: -10, 110: -9, 111: -12,
    112: -17, 113: -50, 114: -49, 190: -18, 191: -19 };
  if (cat >= 130 && cat <= 170) return -11;
  if (id === 1802100 || cat === 182) return P.label;
  if (cat === 180) return P.acc;
  if (cat === 183) return P.quote;
  const ability = { 1812000: P.magnet, 1812001: P.pouch, 1812002: SHARED_PET_SLOTS[0], 1812003: SHARED_PET_SLOTS[1], 1812004: P.boots,
    1812005: P.binocular, 1812006: P.scales, 1812007: P.ignore };
  if (ability[id]) return ability[id];
  if (cat === 181) {
    // a tool made in the editor goes where the game's tool for the first of the things it does would
    const at = [['pickupMeso', P.magnet], ['pickupItem', P.pouch], ['consumeHP', SHARED_PET_SLOTS[0]], ['consumeMP', SHARED_PET_SLOTS[1]], ['sweepForDrop', P.boots],
      ['longRange', P.binocular], ['pickupOthers', P.scales], ['ignorePickup', P.ignore]].find(([k]) => Number(info?.[k]));
    return at ? at[1] : null;
  }
  return map[cat] ?? null;
}
/** Which pet an equipped slot belongs to (-1: not a pet's; the potion pouches are the lead pet's). */
export function petOfSlot(pos) {
  if (SHARED_PET_SLOTS.includes(pos)) return 0;
  return PET_SLOTS.findIndex((s) => Object.values(s).includes(pos));
}
