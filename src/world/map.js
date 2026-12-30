import { pad, isCanvas, frames } from '../data/assets.js';
import { Footholds, PHYS } from './physics.js';
import { BASE_W, BASE_H, PIXEL_SCALE } from '../render/view.js';
import { Anim } from './anim.js';
import { Life } from './lifeform.js';

const HTILE = new Set([1, 3, 4, 6, 7]);
const VTILE = new Set([2, 3, 5, 6, 7]);
const HSCROLL = new Set([4, 6]);
const VSCROLL = new Set([5, 7]);
// map pieces that carry on past a narrow map's sides (see GameMap.edgeOf): the brick walls inside the Ludibrium towers
const EDGE_SETS = new Set(['tower/toyTowerInside']);

export function mapPath(id) {
  return `Map/Map/Map${Math.floor(id / 100000000)}/${pad(id, 9)}.img`;
}

/** A map object's animation: looping from frame `repeat` on (those before it play once), or with -1 played once and held. */
function objAnim(node) {
  const r = Number(node?.repeat) || 0, a = new Anim(node, r !== -1);
  a.from = r > 0 && r < a.frames.length ? r : 0;
  return a;
}

/** How a map object's state or a background swings and spins (swing): the move* of its first frame, or null. */
function moveOf(state) {
  const f = isCanvas(state) ? state : frames(state)[0], n = (k, d) => Number(f?.[k] ?? d) || 0, type = n('moveType', 0), spin = n('moveR', 0);
  if (!(type >= 1 && type <= 3) && !spin) return null;
  return { type, spin, w: n('moveW', 100), h: n('moveH', 100), ms: n('moveP', 5000), centre: !!n('centerStart', 0) };
}
/**
 * Where a swing m (moveOf) has got to after t ms: from its place (dx, dy), and how far it has turned (angle).
 * - moveType 1 swings moveW to either side and 2 moveH up and down, once every moveP ms; 3 goes round, moveW by
 *   moveH (the other way round with a negative moveP). It starts at the far end (moveW right, moveH below), or with
 *   centerStart in the middle, going right or up.
 * - moveR spins the picture about its origin, a turn in that many ms, clockwise (negative: the other way).
 */
function swing(m, t) {
  const a = m.ms ? (2 * Math.PI * t) / m.ms : 0;
  return {
    dx: m.type === 1 ? m.w * (m.centre ? Math.sin(a) : Math.cos(a)) : m.type === 3 ? m.w * Math.cos(a) : 0,
    dy: m.type === 2 ? m.h * (m.centre ? -Math.sin(a) : Math.cos(a)) : m.type === 3 ? m.h * Math.sin(a) : 0,
    angle: m.spin ? (2 * Math.PI * t) / m.spin : 0,
  };
}

const mobSources = new WeakMap();   // a monster's own data -> that with the poses it borrows
/**
 * A monster's data. info/link names another monster whose poses and attacks it uses (that one may borrow in turn);
 * everything in info stays its own: what it leaves out is not taken from the other.
 */
export async function mobSource(assets, id) {
  const own = await assets.json(`Mob/${pad(id, 7)}.img`);
  if (!own?.info?.link) return own;
  if (mobSources.has(own)) return mobSources.get(own);
  let art = own;
  for (let i = 0; i < 5 && art.info?.link; i++) {
    const next = await assets.json(`Mob/${pad(art.info.link, 7)}.img`);
    if (!next) break;
    art = next;
  }
  const src = { ...art, info: own.info };
  if (art !== own) mobSources.set(own, src);
  return src;
}

export class GameMap {
  constructor(assets, id) {
    this.assets = assets; this.id = id;
    this.backs = []; this.layers = []; this.movers = []; this.life = []; this.portals = []; this.objTags = new Map(); this.namedObjs = new Map();
    this.pics = new WeakMap();   // canvas node -> its picture as it is drawn (picOf)
    this.scroll = 0;
  }

  /** Build an NPC/mob from its WZ data. spawn: {id, x, cy, f, fh, rx0, rx1}. */
  async createLife(kind, spawn) {
    const a = this.assets;
    let src = kind === 'Mob' ? await mobSource(a, spawn.id) : await a.json(`${kind}/${pad(spawn.id, 7)}.img`);
    const hideName = !!Number(src?.info?.hideName);
    if (kind !== 'Mob' && src?.info?.link) src = (await a.json(`${kind}/${pad(src.info.link, 7)}.img`)) || src;
    if (!src) return null;
    const strings = this.strings?.[kind];
    const name = strings?.[Number(spawn.id)]?.name || '';
    const fh = this.fh.get(spawn.fh) || this.fh.below(spawn.x, spawn.cy - 5, 60);
    const e = new Life(kind, spawn, src, name, fh, this.fh);
    if (kind === 'Npc' && src.info?.MapleTV) e.tv = mapleTV(await a.json('UI/MapleTV.img'), src.info);
    if (kind === 'Npc') {
      e.picks = npcPicks(src, strings?.[Number(spawn.id)]);
      e.npcLists = npcLists(src, strings?.[Number(spawn.id)]);
      e.hideName = hideName; e.func = strings?.[Number(spawn.id)]?.func || '';
    }
    await a.preload(e.allFrames());
    return e;
  }

  async load(onStatus, opts = {}) {
    const a = this.assets;
    onStatus?.('Loading map data...');
    // opts.path loads a map-format .img from elsewhere (e.g. UI/MapLogin.img for the login scene)
    let data = await a.json(opts.path || mapPath(this.id));
    if (!data) throw new Error(`Map ${this.id} not found`);
    // info/link: everything but the map's own info (footholds, life, portals, tiles, the miniMap) is the linked map's
    if (!opts.path && data.info?.link) {
      const linked = await a.json(mapPath(Number(data.info.link)));
      if (linked) data = { ...linked, info: data.info };
    }
    this.data = data;
    this.info = data.info || {};
    this.fh = new Footholds(data.foothold);
    this.fh.swimming = (x, y) => this.swimming(x, y);
    // info/VRLimit keeps you inside the view range: walls at VRLeft + 20 / VRRight - 20, the top at VRTop + 65
    if (Number(data.info?.VRLimit)) {
      const vl = Number(data.info.VRLeft) || 0, vr = Number(data.info.VRRight) || 0, vt = Number(data.info.VRTop) || 0;
      if (vl) this.fh.wallL = Math.max(this.fh.wallL, vl + 20);
      if (vr) this.fh.wallR = Math.min(this.fh.wallR, vr - 20);
      if (vt) this.fh.ceiling = Math.max(this.fh.ceiling, vt + 65);
      const vb = Number(data.info.VRBottom) || 0;
      if (vb) this.fh.ground = Math.min(this.fh.ground, vb);
    }
    this.fh.fs = Number(data.info?.fs) || 1;   // the map's drag (1 when unset)
    this.ladders = Object.entries(data.ladderRope || {}).map(([id, l]) => ({ ...l, id: Number(id) }));   // the id goes in movement

    // The view's limits: each VR* the map has, and for each one it hasn't, the client's own fallback: the ground's
    // extent (the footholds' left + 30, right - 30, top - 75 and bottom + 10) widened by 20, 20, 60 and 100.
    const i = this.info, f = this.fh;
    this.bounds = { left: i.VRLeft ?? f.left + 10, right: i.VRRight ?? f.right - 10, top: i.VRTop ?? f.top - 135, bottom: i.VRBottom ?? f.bottom + 110 };

    const [strMap, strNpc, strMob, helper] = await Promise.all([
      a.json('String/Map.img'), a.json('String/Npc.img'), a.json('String/Mob.img'), a.json('Map/MapHelper.img'),
    ]);
    this.name = findMapName(strMap, this.id);
    this.makeClouds(helper?.weather?.cloud);
    // info/effect (Aqua Road's Bubbling): Effect/MapEff.img/<it>, on everyone in the map (see Game.drawMapEffect)
    if (this.info.effect) a.json('Effect/MapEff.img').then(async (e) => {
      const node = e?.[String(this.info.effect)];
      if (!node) return;
      const anim = new Anim(node, true);
      await a.preload(anim.frames);
      this.mapEffFrames = anim.frames;
    });

    onStatus?.('Loading backgrounds...');
    for (const [k, b] of Object.entries(data.back || {})) {
      if (!b.bS) continue;
      const set = await a.json(`Map/Back/${b.bS}.img`);
      const node = set?.[b.ani === 1 ? 'ani' : 'back']?.[b.no];
      if (!node || b.ani === 2) continue;
      this.backs.push({ ...b, idx: Number(k), node, anim: new Anim(node), move: moveOf(node), movedAt: 0 });
    }

    onStatus?.('Loading tiles and objects...');
    for (let l = 0; l < 8; l++) {
      const layer = data[l] || {};
      const objs = [], tiles = [];
      for (const o of Object.values(layer.obj || {})) {
        const set = await a.json(`Map/Obj/${o.oS}.img`);
        const node = set?.[o.l0]?.[o.l1]?.[o.l2];
        if (!node) continue;
        // `hide` starts it hidden; its `tags` (comma-separated) let the server show or hide it (SET_MAP_OBJECT_VISIBLE)
        const obj = { ...o, anim: objAnim(node), visible: !Number(o.hide), tags: String(o.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean) };
        // its states: the node itself, then s1, s2...; a named one is switched by the server (FIELD_OBSTACLE_ONOFF,
        // FIELD_EFFECT 2) and shows nothing until then, unless its first state has autoActive
        obj.states = [node];
        for (let s = 1; node[`s${s}`] && typeof node[`s${s}`] === 'object'; s++) obj.states.push(node[`s${s}`]);
        obj.state = 0;
        obj.active = !o.name || !!Number(node.autoActive);
        // what moves (see placeObject): each state's own swing, and a flow across the map, which goes on from side to
        // side only for a plain piece of scenery (neither named nor an obstacle)
        obj.moves = obj.states.map(moveOf); obj.movedAt = 0; obj.dx = 0; obj.dy = 0; obj.angle = 0;
        obj.flow = Number(o.flow) || 0; obj.wraps = !o.name && !Number(node.obstacle);
        if (obj.flow || obj.moves.some(Boolean)) this.movers.push(obj);
        if (o.name) this.namedObjs.set(String(o.name), obj);
        objs.push(obj);
        for (const t of obj.tags) { if (!this.objTags.has(t)) this.objTags.set(t, []); this.objTags.get(t).push(obj); }
      }
      const tS = layer.info?.tS;
      if (tS) {
        const set = await a.json(`Map/Tile/${tS}.img`);
        for (const t of Object.values(layer.tile || {})) {
          const node = set?.[t.u]?.[t.no];
          if (isCanvas(node)) tiles.push({ ...t, node });
        }
      }
      objs.sort((p, q) => p.z - q.z || (p.zM ?? 0) - (q.zM ?? 0));
      tiles.sort((p, q) => (p.z ?? p.node.z ?? 0) - (q.z ?? q.node.z ?? 0));   // (a tile of the game's own maps has no z: its picture's)
      this.layers.push({ objs, tiles });
    }

    this.strings = { Mob: strMob, Npc: strNpc };
    await this.loadToolTips(data.ToolTip);
    if (opts.life !== false) {
      onStatus?.('Loading NPCs and monsters...');
      for (const l of Object.values(data.life || {})) {
        if (l.hide) continue;
        const e = await this.createLife(l.type === 'm' ? 'Mob' : 'Npc', l);
        if (e) this.life.push(e);
      }
    }

    // MapHelper.img/portal/game (openms, docs/ingame-portals.md): pv loops on types 2, 4 and 7; hidden portals
    // (10, 11) show only while you are near, from ph (type 11 starts and ends with psh but continues with ph)
    const g = helper?.portal?.game;
    for (const [k, p] of Object.entries(data.portal || {})) {
      const anim = [2, 4, 7].includes(p.pt) ? new Anim(g?.pv) : null;
      let hidden = null;
      if (p.pt === 10 || p.pt === 11) {
        const ph = g?.ph?.[p.image || 'default'] || g?.ph?.default, psh = g?.psh?.[p.image || 'default'] || g?.psh?.default;
        const ends = p.pt === 11 ? psh : ph;
        hidden = { start: ends?.portalStart, cont: ph?.portalContinue, exit: ends?.portalExit };
      }
      this.portals.push({ ...p, idx: Number(k), anim, hidden });
    }

    onStatus?.('Loading images...');
    a.choose([...this.backs.flatMap((b) => b.anim.frames), ...this.layers.flatMap((l) => l.objs.flatMap((o) => o.anim.frames))]);
    await a.preload(this.canvases(), (d, n) => onStatus?.(`Loading images... ${d}/${n}`));
  }

  /** A back's or an object's picture to draw: { img, x, y, width, height }, its place in its file's sheet or its own image whole; null while it loads. */
  picOf(node) {
    const s = this.assets.slice(node);
    if (!s) return null;
    let p = this.pics.get(node);
    if (p?.img !== s.img) this.pics.set(node, (p = { img: s.img, x: s.x, y: s.y, width: s.w, height: s.h }));
    return p;
  }

  canvases() {
    const out = [];
    for (const b of this.backs) out.push(...b.anim.frames);
    for (const l of this.layers) { for (const o of l.objs) out.push(...o.anim.frames); for (const t of l.tiles) out.push(t.node); }
    for (const e of this.life) out.push(...e.allFrames());
    for (const p of this.portals) if (p.anim) out.push(...p.anim.frames);
    for (const p of this.portals) if (p.hidden) for (const n of Object.values(p.hidden)) out.push(...new Anim(n).frames);
    if (this.data?.miniMap?.canvas) out.push(this.data.miniMap.canvas);
    return out;
  }

  spawnPortal(name) {
    return this.portals.find((p) => p.pn === name) || this.portals.find((p) => p.pt === 0) || this.portals[0] || { x: 0, y: 0 };
  }

  portalById(idx) {
    return this.portals.find((p) => p.idx === idx) || this.spawnPortal(null);
  }

  /** The portal Up takes you through: the client's [x-20, x+20) x [y-50, y+50) round your feet, last listed first. */
  portalAt(x, y) {
    x = Math.trunc(x); y = Math.trunc(y);
    return this.portals.findLast((p) => p.pt !== 0 && p.pt !== 6 && (p.tm !== 999999999 || p.script)
      && x >= p.x - 20 && x < p.x + 20 && y >= p.y - 50 && y < p.y + 50);
  }
  /** The script touch portal (type 9) whose hRange x vRange box (100 x 100 by default) holds this point, last listed first. */
  scriptPortalAt(x, y) { return this.boxPortalAt(x, y, 9); }
  /** The portal of type pt whose hRange x vRange box (100 x 100 by default) holds this point, last listed first. */
  boxPortalAt(x, y, pt) {
    return this.portals.findLast((p) => {
      if (p.pt !== pt) return false;
      const hw = Math.trunc((p.hRange ?? 100) / 2), hh = Math.trunc((p.vRange ?? 100) / 2);
      return x >= p.x - hw && x < p.x + hw && y >= p.y - hh && y < p.y + hh;
    });
  }
  /**
   * The touch portal - type 3, 9, 12 or 13, the ones the client keeps on a list of their own - whose hRange x vRange box
   * holds this point, last listed first: the one that counts where you stand.
   */
  touchPortalAt(x, y) {
    x = Math.trunc(x); y = Math.trunc(y);
    return this.portals.findLast((p) => {
      if (p.pt !== 3 && p.pt !== 9 && p.pt !== 12 && p.pt !== 13) return false;
      const hw = Math.trunc((p.hRange ?? 100) / 2), hh = Math.trunc((p.vRange ?? 100) / 2);
      return x >= p.x - hw && x < p.x + hw && y >= p.y - hh && y < p.y + hh;
    });
  }

  /**
   * Hidden portals show while you are within [x-100, x+100) x [y-50, y+50) of one: portalStart, then portalContinue
   * looping; walking off plays portalExit (a Start still running is not reversed).
   */
  updateHidden(x, y) {
    const near = this.portals.find((p) => p.hidden && x >= p.x - 100 && x < p.x + 100 && y >= p.y - 50 && y < p.y + 50) || null;
    if (near === this.shownHidden) return;
    const old = this.shownHidden;
    if (old) { old.anim = new Anim(old.hidden.exit, false); old.phase = 'exit'; }
    if (near) { near.anim = new Anim(near.hidden.start, false); near.phase = 'start'; }
    this.shownHidden = near;
  }

  /** In water: everywhere on a swim map (info/swim), else inside one of its info/swimArea boxes. */
  swimming(x, y) {
    if (Number(this.info.swim) === 1) return true;
    this.swimAreas ??= Object.values(this.info.swimArea || {}).map((r) => ({ x1: Number(r.x1), y1: Number(r.y1), x2: Number(r.x2), y2: Number(r.y2) }));
    return this.swimAreas.some((r) => x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2);
  }

  /** The first ladder / rope within 10px of the x span from (x1, y1) to (x2, y2) whose height overlaps the y span. */
  ladderIn(x1, y1, x2, y2) {
    const left = Math.min(x1, x2) - 10, right = Math.max(x1, x2) + 10, top = Math.min(y1, y2), bottom = Math.max(y1, y2);
    return this.ladders.find((l) => l.x >= left && l.x <= right && top <= l.y2 && l.y1 <= bottom);
  }

  /**
   * info/cloud: MapHelper.img/weather/cloud clouds scattered over the ground's extent (its walls, ceiling and floor)
   * widened by 200px all round, 10-59 of them (more on a bigger map): each a picture of the set picked at random, a
   * speed s of 50-149, an alpha of 140-219, anywhere in that area. Each drifts right at s/3 px/s (and up or down a little,
   * the slowest rising, the fastest sinking), coming back in at the other side when it leaves the area, fading in over
   * its first 3s. They are drawn over the whole map, the front backgrounds too, moving with it.
   */
  makeClouds(set) {
    this.clouds = [];
    if (!Number(this.info.cloud) || !set) return;
    const pics = Object.keys(set).filter((k) => !k.startsWith('_')).map((k) => set[k]);
    if (!pics.length) return;
    const f = this.fh, rnd = (n) => Math.floor(Math.random() * n);
    const L = f.wallL - 200, T = f.ceiling - 200, W = f.wallR - f.wallL + 400, H = f.ground - f.ceiling + 400;
    if (!(W > 0 && H > 0)) return;
    this.cloudBox = { L, T, W, H };
    const n = rnd(20) + 10 + Math.trunc(30 * Math.min(1, (W * H) / 9000000));
    for (let i = 0; i < n; i++) {
      const pic = pics[rnd(pics.length)], r1 = rnd(100), s = r1 + 50, alpha = (rnd(80) + 140) / 255;
      const x = L + rnd(W), y = T + rnd(H);
      this.clouds.push({ pic, x, y, vx: (10 * s) / 30, vy: Math.trunc((r1 - 60) / 4) / 30, alpha, t: 0 });
    }
    this.assets.preload(pics);
  }
  /** The clouds, where they are now (see makeClouds). */
  drawClouds(ctx, cam) {
    for (const c of this.clouds || []) {
      const img = this.assets.image(c.pic);
      if (!img) continue;
      const o = c.pic.origin || [0, 0];
      ctx.save(); ctx.globalAlpha *= c.alpha * Math.min(1, c.t / 3);
      ctx.drawImage(img, Math.round(c.x - o[0] - cam.x), Math.round(c.y - o[1] - cam.y));
      ctx.restore();
    }
  }
  update(dt) {
    const ms = dt * 1000;
    this.scroll += dt;
    const B = this.cloudBox;
    for (const c of this.clouds || []) {
      c.t += dt; c.x += c.vx * dt; c.y += c.vy * dt;
      if (c.x >= B.L + B.W) c.x -= B.W; else if (c.x < B.L) c.x += B.W;
      if (c.y >= B.T + B.H) c.y -= B.H; else if (c.y < B.T) c.y += B.H;
    }
    for (const b of this.backs) {
      b.anim.update(ms);
      const f = b.fade;
      if (f) { f.t += ms; b.alpha = f.t >= f.ms ? f.to : f.from + (f.to - f.from) * (f.t / f.ms); if (f.t >= f.ms) b.fade = null; }
    }
    for (const l of this.layers) for (const o of l.objs) o.anim.update(ms);
    for (const o of this.movers) this.placeObject(o);
    for (const p of this.portals) {
      p.anim?.update(ms);
      if (p.phase === 'start' && p.anim.done) { p.anim = new Anim(p.hidden.cont); p.phase = 'cont'; }
      else if (p.phase === 'exit' && p.anim.done) { p.anim = null; p.phase = null; }
    }
    for (const e of this.life) e.update(dt);
  }

  /**
   * Backgrounds, from the camera as it is (not a whole pixel), each at its own rate, placed on the canvas's own pixel
   * grid so they glide as the view does.
   */
  drawBacks(ctx, cam, front) {
    GRID = PIXEL_SCALE;
    for (const b of this.backs) if (!!b.front === front) this.drawBack(ctx, cam, b);
    GRID = 1;
  }

  /**
   * Backgrounds are made for an 800x600 view. On a bigger one each is scaled up by as much as it holds still on
   * screen (an axis it tiles along counts as still): one fixed to the screen fills the view as it would fill 800x600,
   * one that moves with the map keeps its size and place in it. Only its placement grows with it, not how fast it
   * scrolls, and every piece of one back is scaled alike so pieces that meet still meet.
   */
  backScale(cam, b) {
    const k = Math.max(cam.w / BASE_W, cam.h / BASE_H);
    if (k <= 1) return 1;
    const still = (tiled, r) => (tiled ? 1 : Math.max(0, Math.min(1, 1 + r / 100)));
    return 1 + (k - 1) * Math.min(still(HTILE.has(b.type), b.rx), still(VTILE.has(b.type), b.ry));
  }
  drawBack(ctx, cam, b) {
    const p = this.backPlace(cam, b, this.backScale(cam, b));
    if (!p) return;
    ctx.save();
    ctx.globalAlpha = ((b.alpha ?? b.a ?? 255) / 255) * b.anim.alpha;
    // scaled, a piece beside others of another height goes in the bands they share (see backRows): each band of one
    // is stretched exactly as the same band of its neighbour, so the picture meets across the join row for row
    const bands = p.w !== p.img.width && b.rowCuts ? b.rowCuts : [0, p.img.height], z = p.h / p.img.height;
    // How far the back has slid and each copy's own place in it go onto the pixel grid apart. A scaled copy's edges
    // fall between pixels: rounded where they are this frame, it is drawn a pixel wider or narrower from one frame to
    // the next as the view moves, and copies of one back step at different moments, so the picture wobbles as it
    // scrolls and as the view settles. Apart, a copy keeps one size and all that moves at one rate steps together.
    const gx = snap(p.sx), gy = snap(p.sy);
    if (p.angle) {
      for (const y of p.ys) for (const x of p.xs) {
        ctx.save();
        ctx.translate(gx + snap(x + p.ox), gy + snap(y + p.oy)); ctx.rotate(p.angle);
        drawRows(ctx, p.img, 0, p.img.height, -p.ox, p.w - p.ox, -p.oy, p.h - p.oy, !!b.f);
        ctx.restore();
      }
      ctx.restore();
      return;
    }
    for (const y of p.ys) for (const [i, x] of p.xs.entries()) {
      const flip = !!b.f !== !!p.mirror?.[i], x0 = gx + snap(x), x1 = gx + snap(x + p.w);
      for (let k = 0; k + 1 < bands.length; k++) drawRows(ctx, p.img, bands[k], bands[k + 1], x0, x1, gy + snap(y + bands[k] * z), gy + snap(y + bands[k + 1] * z), flip);
    }
    ctx.restore();
  }
  /**
   * Backs that don't tile across, as rows: pieces that move alike laid side by side (or one piece).
   * - A piece beside others learns where their tops and bottoms cut across it (rowCuts, in its own rows): scaled, it is
   *   drawn band by band between them, as its neighbours are, so the bands they share are stretched alike. Stretched
   *   each as a whole, two pieces of different heights put the same row of the picture up to a pixel apart.
   * - In a row at least as wide as the 800px view it was made for (a backdrop, not a tree or a house), each piece
   *   learns whether it is the row's left or right end (rowEnd).
   */
  backRows() {
    this.rowsMade = true;
    const flat = this.backs.filter((b) => !HTILE.has(b.type));
    const boxes = new Map(flat.map((b) => {
      const n = b.anim.node, o = n.origin || [0, 0], w = n._w || 0, h = n._h || 0, l = b.x - (b.f ? w - o[0] : o[0]), t = b.y - o[1];
      return [b, { l, r: l + w, t, b: t + h }];
    }));
    const alike = (a, c) => !!a.front === !!c.front && a.type === c.type && a.rx === c.rx && a.ry === c.ry;
    const seen = new Set();
    for (const b of flat) {
      if (seen.has(b)) continue;
      const row = [b]; seen.add(b);
      for (let i = 0; i < row.length; i++) for (const c of flat) {
        if (seen.has(c) || !alike(b, c)) continue;
        const p = boxes.get(row[i]), q = boxes.get(c);
        if (q.l <= p.r + 2 && p.l <= q.r + 2 && q.t < p.b && p.t < q.b) { row.push(c); seen.add(c); }
      }
      if (row.length > 1) {
        const ys = [...new Set(row.flatMap((x) => [boxes.get(x).t, boxes.get(x).b]))].sort((a, c) => a - c);
        for (const x of row) {
          const q = boxes.get(x), cuts = [0, ...ys.filter((y) => y > q.t && y < q.b).map((y) => y - q.t), q.b - q.t];
          if (cuts.length > 2) x.rowCuts = cuts;
        }
      }
      const l = Math.min(...row.map((x) => boxes.get(x).l)), r = Math.max(...row.map((x) => boxes.get(x).r));
      if (r - l < BASE_W) continue;
      for (const x of row) { const q = boxes.get(x); x.rowEnd = { left: q.l <= l + 2, right: q.r >= r - 2 }; }
    }
  }
  /**
   * Where back b's copies go this frame (view coordinates), and their size, scaled m times.
   * Each axis comes in two parts, for whoever uses them to add: how far the back has slid (sx, sy: with the view, or
   * with time for one that drifts), the same for every back of one rate, and each copy's own place in it (xs, ys),
   * which stays as it is while the view keeps its size.
   */
  backPlace(cam, b, m) {
    const node = b.anim.node;
    const img = this.picOf(node);
    if (!img) return null;
    const o = node.origin || [0, 0];
    const W = cam.w, H = cam.h;
    const at = b.move && swing(b.move, (this.scroll - b.movedAt) * 1000);
    let sx = HSCROLL.has(b.type) ? this.scroll * b.rx * 5 - cam.x : (cam.x + W / 2) * (100 + b.rx) / 100 - cam.x;
    let sy = VSCROLL.has(b.type) ? this.scroll * b.ry * 5 - cam.y : (cam.y + H / 2) * (100 + b.ry) / 100 - cam.y;
    if (at) { sx += Math.round(at.dx) * m; sy += Math.round(at.dy) * m; }   // (all its copies move together)
    let x = m * b.x, y = m * b.y;
    const w = img.width * m, h = img.height * m;
    x -= o[0] * m; y -= o[1] * m;
    if (b.f) x -= (img.width - 2 * o[0]) * m;
    const ax = sx + x, ay = sy + y;   // where the back's own copy is now

    const cx = (b.cx || img.width) * m, cy = (b.cy || img.height) * m;
    let xs = [x], ys = [y], mirror = null;
    const gx = snap(sx), gy = snap(sy);
    if (HTILE.has(b.type) && cx > 0) xs = tiledAt(ax, gx, x, cx, W);
    if (VTILE.has(b.type) && cy > 0) ys = tiledAt(ay, gy, y, cy, H);
    // A backdrop row can stop inside the view at a map's end (the hills at Henesys's west end, at 800x600 and at
    // most sizes above it): where the row's end piece is cut at its border and that border shows, the piece carries
    // on mirrored, and again, to the view's edge. Only a row that falls short with the view at that end of the map: one
    // that just ends somewhere along the map (Mushroom Shrine's row of trees) is left to end there.
    if (!this.rowsMade) this.backRows();
    const end = b.rowEnd;
    if (end && w > 0 && !HSCROLL.has(b.type)) {
      const cut = cutEdges(img), cutL = b.f ? cut.r : cut.l, cutR = b.f ? cut.l : cut.r;
      // where the piece would be with the view as far left / right as it goes (it slides rx% of the view's way)
      const bd = this.bounds, wide = bd.right - bd.left >= cam.w, slide = b.rx / 100;
      const atLeft = ax + ((wide ? bd.left : cam.x) - cam.x) * slide, atRight = ax + ((wide ? bd.right - cam.w : cam.x) - cam.x) * slide;
      mirror = [false];
      if (end.left && cutL && ax > 0 && ax < W && atLeft > 0 && atLeft < W) for (let k = 1; (ax - (k - 1) * w > 0 || gx + snap(x - (k - 1) * w) > 0) && k < 9; k++) { xs.push(x - k * w); mirror.push(k % 2 === 1); }
      if (end.right && cutR && ax + w < W && ax + w > 0 && atRight + w < W && atRight + w > 0) for (let k = 1; (ax + k * w < W || gx + snap(x + k * w) < W) && k < 9; k++) { xs.push(x + k * w); mirror.push(k % 2 === 1); }
    }
    return { img, sx, sy, xs, ys, w, h, mirror, angle: at?.angle || 0, ox: (b.f ? img.width - o[0] : o[0]) * m, oy: o[1] * m };
  }

  /**
   * The map's ToolTip node: rects N (x1/y1/x2/y2, map coordinates) and, for some, an Nchar rect. Their Title / Desc
   * come from String/ToolTipHelp.img/Mapobject/<map id>/N. Hovering rect N shows its tooltip at the cursor; standing
   * inside Nchar shows it at rect N's (x2, y2).
   */
  async loadToolTips(node) {
    this.tips = []; this.charTips = new Map();
    if (!node) return;
    const byKey = new Map();
    for (const [k, t] of Object.entries(node)) {
      const rect = { left: Number(t.x1) || 0, top: Number(t.y1) || 0, right: Number(t.x2) || 0, bottom: Number(t.y2) || 0 };
      if (k.length >= 4 && k.endsWith('char')) this.charTips.set(k.slice(0, -4), rect);
      else { const tip = { key: k, ...rect, title: '', desc: '' }; this.tips.push(tip); byKey.set(k, tip); }
    }
    const help = (await this.assets.json('String/ToolTipHelp.img'))?.Mapobject?.[this.id] || {};
    for (const [k, h] of Object.entries(help)) {
      const tip = byKey.get(k);
      if (tip) { tip.title = String(h?.Title ?? ''); tip.desc = String(h?.Desc ?? ''); }
    }
  }
  /** The first ToolTip rect holding a map point (right and bottom edges excluded), or null. */
  tipAt(x, y) { return this.tips?.find((t) => x >= t.left && x < t.right && y >= t.top && y < t.bottom) || null; }
  /** The ToolTip rects whose Nchar rect holds a map point. */
  charTipsAt(x, y) {
    const out = [];
    for (const t of this.tips || []) {
      const r = this.charTips.get(t.key);
      if (r && x >= r.left && x < r.right && y >= r.top && y < r.bottom) out.push(t);
    }
    return out;
  }

  /** SET_BACK_EFFECT: background back/<idx> goes from its alpha now to `to` (0-255) over ms. */
  fadeBack(idx, to, ms) {
    for (const b of this.backs) {
      if (b.idx !== idx) continue;
      const from = b.alpha ?? b.a ?? 255;
      b.fade = ms > 0 ? { from, to, t: 0, ms } : null;
      if (!b.fade) b.alpha = to;
    }
  }
  /** CLEAR_BACK_EFFECT: the backgrounds are made again from the map, as they were when it loaded. */
  resetBacks() { for (const b of this.backs) { b.alpha = undefined; b.fade = null; b.anim = new Anim(b.node); b.movedAt = this.scroll; } }

  /** Shows or hides every object with this tag. */
  setObjectVisible(tag, on) { for (const o of this.objTags.get(tag) || []) o.visible = on; }
  /**
   * Switch a named object to one of its states (0: itself, n: its sN; -1: the one it is in), restarting that state's
   * animation and playing its sfx (Sound/Field.img/...). Returns the state node, or null for an unknown name or state.
   */
  setObjectState(name, state) {
    const o = this.namedObjs.get(String(name));
    if (o && state === -1) state = o.state;
    if (!o || state < 0 || state >= o.states.length) return null;
    o.state = state;
    o.active = true;
    o.anim = objAnim(o.states[state]);
    if (Number(o.states[state].restartMoving)) o.movedAt = this.scroll;   // its swing starts over; without it, it goes on
    if (o.moves[state] || o.flow) this.placeObject(o);
    else o.dx = o.dy = o.angle = 0;
    return o.states[state];
  }
  /**
   * Where a moving object is now, from its place in the map (dx, dy), and how far it has turned (angle).
   * - flow 1 goes across at rx * 5 px a second, 2 up or down at ry * 5, 3 both at rx * 5. It starts 100px short of its
   *   place and never stops.
   * - its state's own swing (see swing), from when the state began.
   */
  placeObject(o) {
    const m = o.moves[o.state], r = Number(o.flow === 2 ? o.ry : o.rx) || 0;
    let dx = 0, dy = 0;
    o.angle = 0;
    if (o.flow && r) {
      const d = this.scroll * r * 5 - 100 * Math.sign(r);
      if (o.flow & 1) dx = d;
      if (o.flow & 2) dy = d;
    }
    if (m) {
      const at = swing(m, (this.scroll - o.movedAt) * 1000);
      dx += at.dx; dy += at.dy; o.angle = at.angle;
    }
    o.dx = dx; o.dy = dy;
  }
  /**
   * The obstacles in play: each object whose current state has `obstacle`, from its current frame's lt / rb (mirrored
   * when it is flipped) where it stands, while the frame is shown (alpha over 125) and at least 5px across or high.
   * info is the state's node (damage, mobdamage, dir, disease, level, forceHP, targetField).
   */
  obstacles() {
    const out = [];
    for (const l of this.layers) {
      for (const o of l.objs) {
        const info = o.states?.[o.state];
        if (!o.visible || !o.active || !info || !Number(info.obstacle)) continue;
        const f = o.anim.node, lt = f?.lt, rb = f?.rb;
        if (!lt || !rb || o.anim.alpha * 255 <= 125) continue;
        if (rb[0] - lt[0] < 5 && rb[1] - lt[1] < 5) continue;
        const ox = o.x + Math.round(o.dx), oy = o.y + Math.round(o.dy);   // (it hurts where it has moved to)
        const rect = o.f ? { left: ox - rb[0], top: oy + lt[1], right: ox - lt[0], bottom: oy + rb[1] }
          : { left: ox + lt[0], top: oy + lt[1], right: ox + rb[0], bottom: oy + rb[1] };
        out.push({ rect, info, obj: o });
      }
    }
    return out;
  }

  drawLayer(ctx, cam, l) {
    const layer = this.layers[l];
    if (!layer) return;
    // only what is on screen (a pixel to spare): a wide map has a thousand pieces and most are far off
    const vw = (cam.w ?? Infinity) + 2, vh = (cam.h ?? Infinity) + 2;
    const off = (x, y, img) => x > vw || y > vh || x + img.width < -2 || y + img.height < -2;
    const bd = this.bounds, narrow = !!bd && cam.w > bd.right - bd.left;
    for (const o of layer.objs) {
      if (!o.visible || !o.active) continue;
      const node = o.anim.node;
      const img = this.picOf(node);
      if (!img) continue;
      const ox = node.origin?.[0] ?? 0, oy = node.origin?.[1] ?? 0;
      const x = (o.f ? o.x + ox - img.width : o.x - ox) - cam.x + o.dx, y = o.y - oy - cam.y + o.dy;
      if (o.flow && o.wraps) { this.drawFlow(ctx, o, img, x, y, vw, vh); continue; }
      if (o.angle) { this.drawSpun(ctx, o, img, x, y, vw, vh); continue; }
      if (off(x, y, img)) continue;
      const alpha = o.anim.alpha;
      if (alpha <= 0) continue;
      if (alpha < 1) { ctx.save(); ctx.globalAlpha = alpha; }
      drawImg(ctx, img, x, y, o.f);
      if (narrow) {
        const e = this.edgeOf(o, img), w = img.width;
        if (e.l) for (let cx = x - w; cx + w > -2; cx -= w) drawImg(ctx, img, cx, y, o.f);
        if (e.r) for (let cx = x + w; cx < vw; cx += w) drawImg(ctx, img, cx, y, o.f);
      }
      if (alpha < 1) ctx.restore();
    }
    for (const t of layer.tiles) {
      const s = this.assets.slice(t.node);   // (its place in its tile set's sheet, or its own image)
      if (!s) continue;
      const x = t.x - (t.node.origin?.[0] ?? 0) - cam.x, y = t.y - (t.node.origin?.[1] ?? 0) - cam.y;
      if (x > vw || y > vh || x + s.w < -2 || y + s.h < -2) continue;
      ctx.drawImage(s.img, s.x, s.y, s.w, s.h, snap(x), snap(y), s.w, s.h);   // tiles on whole game pixels: no seams
    }
  }

  /**
   * Scenery that flows (fish, clouds, a tunnel's lights): one every cx (across) / cy (down) px, so that another comes
   * in as one goes out; with none given, once in the map's own width / height.
   */
  drawFlow(ctx, o, img, x, y, vw, vh) {
    const alpha = o.anim.alpha, f = this.fh;
    if (alpha <= 0) return;
    const at = (on, p, step, size, view) => {
      if (!on || !(step > 0)) return [p];
      const out = [];
      for (let q = p - Math.floor((p + size) / step) * step; q < view; q += step) out.push(q);
      return out;
    };
    const xs = at(o.flow & 1, x, Number(o.cx) || f.wallR - f.wallL, img.width, vw), ys = at(o.flow & 2, y, Number(o.cy) || f.ground - f.ceiling, img.height, vh);
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const py of ys) for (const px of xs) if (px < vw && py < vh && px + img.width > -2 && py + img.height > -2) drawImg(ctx, img, px, py, o.f);
    ctx.restore();
  }
  /** An object turned about its origin (a ship's propeller). */
  drawSpun(ctx, o, img, x, y, vw, vh) {
    const alpha = o.anim.alpha, node = o.anim.node, ox = node.origin?.[0] ?? 0, oy = node.origin?.[1] ?? 0;
    const cx = o.f ? img.width - ox : ox, r = Math.hypot(Math.max(cx, img.width - cx), Math.max(oy, img.height - oy));
    if (alpha <= 0 || x + cx - r > vw || y + oy - r > vh || x + cx + r < -2 || y + oy + r < -2) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(snap(x) + cx, snap(y) + oy);
    ctx.rotate(o.angle);
    drawImg(ctx, img, -cx, -oy, o.f);
    ctx.restore();
  }

  /**
   * On a map narrower than the view, the view shows past the map's sides, where the original's 800px view never
   * reaches. A piece of the map that reaches past a side and is cut off there - solid down at least half its outer
   * edge, like the bricks at the foot of Eos Tower's walls - carries on there, copy after copy, to the view's edge
   * (see drawLayer), so it runs out to the window's sides. Which side or sides, worked out once a piece. So far only
   * the pieces of EDGE_SETS do this.
   */
  edgeOf(o, img) {
    if (o.edge && o.edge.img === img) return o.edge;
    if (!EDGE_SETS.has(`${o.oS}/${o.l0}`)) return (o.edge = { img, l: false, r: false });
    const bd = this.bounds, ox = o.anim.node.origin?.[0] ?? 0, w = img.width, l = o.f ? o.x + ox - w : o.x - ox, cut = cutEdges(img);
    const outL = o.f ? cut.rn : cut.ln, outR = o.f ? cut.ln : cut.rn;
    o.edge = { img, l: l < bd.left && outL >= 0.5, r: l + w > bd.right && outR >= 0.5 };
    return o.edge;
  }

  drawPortals(ctx, cam) {
    for (const p of this.portals) {
      if (!p.anim?.node) continue;
      const img = this.assets.image(p.anim.node);
      if (!img) continue;
      const o = p.anim.node.origin || [0, 0];
      ctx.drawImage(img, snap(p.x - o[0] - cam.x), snap(p.y - o[1] - cam.y));
    }
  }
}

// rounds a hair up, so edges that are equal but for float error (x.4999.. and x.5) land on the same pixel; on whole
// game pixels (tiles, objects, portals), or on a finer grid while backgrounds are drawn (see drawBacks)
let GRID = 1;
const snap = (v) => Math.round(v * GRID + 1e-6) / GRID;
/** Draws a picture (GameMap.picOf). */
function drawImg(ctx, img, x, y, flip) {
  x = snap(x); y = snap(y);
  if (!flip) { ctx.drawImage(img.img, img.x, img.y, img.width, img.height, x, y, img.width, img.height); return; }
  ctx.save();
  ctx.translate(x + img.width, y);
  ctx.scale(-1, 1);
  ctx.drawImage(img.img, img.x, img.y, img.width, img.height, 0, 0, img.width, img.height);
  ctx.restore();
}

/**
 * A tiled back's copies along one axis: the own places (f + n * c) of those that reach into the view, 0..size.
 * a: where the back's own copy is now, g: its slide on the pixel grid, c: the tile's step. A copy can land a pixel
 * from where the sum of its two parts is, the parts being rounded apart (see drawBack): where that would leave a
 * pixel of the view bare, one more copy goes in front or behind.
 */
function tiledAt(a, g, f, c, size) {
  const out = [];
  let n = -Math.floor(a / c) - 1;
  if (g + snap(f + n * c) > 0) n--;
  for (; a + n * c < size || g + snap(f + n * c) < size; n++) out.push(f + n * c);
  return out;
}

/**
 * Rows s0..s1 of an image into a box whose edges are on the pixel grid already (see drawBack): pieces and bands that
 * meet share an edge, so they stay touching, and the same band of a neighbour gets the same rows.
 */
function drawRows(ctx, img, s0, s1, x0, x1, y0, y1, flip) {
  const w = x1 - x0, h = y1 - y0;
  const asIs = s0 === 0 && s1 === img.height && Math.abs(w - img.width) < 1e-6 && Math.abs(h - img.height) < 1e-6;
  if (flip) { ctx.save(); ctx.translate(x1, y0); ctx.scale(-1, 1); }
  const x = flip ? 0 : x0, y = flip ? 0 : y0;
  if (asIs) ctx.drawImage(img.img, img.x, img.y, img.width, img.height, x, y, img.width, img.height); else ctx.drawImage(img.img, img.x, img.y + s0, img.width, s1 - s0, x, y, w, h);
  if (flip) ctx.restore();
}

/**
 * Whether an image is cut at its left / right border (a strip that carries on past it) rather than ending inside it
 * (art that fades out or has clear space round it): its edge column is solid for a good part of its height.
 */
const CUT_EDGES = new WeakMap();
function cutEdges(img) {
  let e = CUT_EDGES.get(img);
  if (e) return e;
  e = { l: false, r: false, ln: 0, rn: 0 };
  try {
    const h = img.height, c = document.createElement('canvas');
    c.width = 2; c.height = h;
    const o = c.getContext('2d', { willReadFrequently: true });
    o.drawImage(img.img, img.x, img.y, 1, h, 0, 0, 1, h);
    o.drawImage(img.img, img.x + img.width - 1, img.y, 1, h, 1, 0, 1, h);
    const d = o.getImageData(0, 0, 2, h).data;
    let l = 0, r = 0;
    for (let y = 0; y < h; y++) { if (d[y * 8 + 3] > 128) l++; if (d[y * 8 + 7] > 128) r++; }
    const need = Math.max(8, h * 0.1);
    e = { l: l >= need, r: r >= need, ln: h ? l / h : 0, rn: h ? r / h : 0 };   // (and how much of each edge is solid)
  } catch { /* a picture that can't be read is left as it is */ }
  CUT_EDGES.set(img, e);
  return e;
}

function findMapName(strMap, id) {
  for (const region of Object.values(strMap || {})) {
    const m = region?.[id];
    if (m) return m.streetName ? `${m.streetName} : ${m.mapName}` : m.mapName;
  }
  return String(id);
}

/**
 * A Maple TV NPC (info/MapleTV) is only the cabinet; the client fills its screens from UI/MapleTV.img: the top one
 * shows TVbasic (the MapleStory banner) while no message is on, the bottom one an ad from TVmedia, picked once
 * and looped.
 */
function mapleTV(ui, info) {
  const ads = Object.values(ui?.TVmedia || {});
  return {
    msg: { x: Number(info.MapleTVmsgX) || 0, y: Number(info.MapleTVmsgY) || 0, anim: new Anim(ui?.TVbasic, true) },
    ad: { x: Number(info.MapleTVadX) || 0, y: Number(info.MapleTVadY) || 0, anim: new Anim(ads[Math.floor(Math.random() * ads.length)], true) },
  };
}

/** What an NPC does now and then: one of its actions (with one of that action's speak lines), or one of its info/speak lines. */
function npcPicks(src, str) {
  const say = (n) => Object.values(n?.speak || {}).map((k) => str?.[k]).filter((t) => typeof t === 'string' && t.trim());
  const acts = Object.entries(src).filter(([k, v]) => !['info', 'stand', 'move', 'hide'].includes(k) && v && typeof v === 'object' && !v.special);
  return [...acts.map(([k, v]) => ({ action: k, lines: say(v) })), ...say(src.info).map((l) => ({ lines: [l] }))];
}

/**
 * What an NPC we control can do, as the client lists it: its actions (every child but info, stand, move and the
 * condition sets, in order; each with its speak lines, `special` ones left to scripts, `shop` never picked at random),
 * and its own info/speak lines.
 */
function npcLists(src, str) {
  const say = (n) => Object.values(n?.speak || {}).map((k) => str?.[k]).filter((t) => typeof t === 'string' && t.trim());
  const acts = Object.entries(src).filter(([k, v]) => !['info', 'stand', 'move'].includes(k) && !k.startsWith('condition') && v && typeof v === 'object');
  return { actions: acts.map(([k, v]) => ({ action: k, lines: say(v), special: !!Number(v.special), shop: k === 'shop' })), lines: say(src.info) };
}

export { PHYS };
