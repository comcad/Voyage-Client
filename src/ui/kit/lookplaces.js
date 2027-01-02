/**
 * Draws windows with the things a look has moved, hidden, resized, reworded or added in them (lookrules.js), and has the
 * mouse find them there. Between beginPlaces and endPlaces everything put on the canvas goes by the window's rules; a
 * window with none, and a game with no look, draws straight on.
 *
 * What was drawn where is kept from one frame to the next, so that a point on a moved thing is told to the window as the
 * point it thinks that thing is at (windowPoint): the windows know nothing of any of this.
 */
import { readPlaces, ruleFor, forPart, fontFor, wordsFor, isGround, versionFor, inLayers, moveOf, GROUPS, tabsFor } from './lookrules.js';
import { drawItem, boxOf, isShown, tabStep, DOES, MENUS, menuMore, menuGone, layerOf } from '../login/login-art.js';
import { isMadeJob, madeJobs } from '../../data/jobs.js';

let versions = null;   // (every window named in the look, those with nothing to do as well)
let places = null, cur = null, held = null;
const seen = new WeakMap(), t0 = performance.now();   // seen: window -> what it drew last

/** Reads a look's rules; resolves once every picture they are about is known. */
export async function loadPlaces(all, assets) {
  const canvasesIn = (n, out = []) => { if (n && typeof n === 'object') { if (typeof n._canvas === 'string') out.push(n._canvas); for (const [k, v] of Object.entries(n)) if (k[0] !== '_') canvasesIn(v, out); } return out; };
  const made = new Map(), keys = new Map(), whose = new Map(), done = new WeakSet();
  /** One picture used for two pieces (a look's, the same on three buttons) is known by a name for each: a rule is for one of them. */
  const apart = (n, pic) => {
    if (!n || typeof n !== 'object' || done.has(n)) return;   // (a link to another piece is that piece)
    done.add(n);
    if (typeof n._canvas === 'string' && n._canvas.includes('_custom/')) { const k = n._canvas.replace(/#\d+$/, ''), of = whose.get(k) || []; if (!of.includes(pic)) of.push(pic); whose.set(k, of); const i = of.indexOf(pic); n._canvas = i ? `${k}#${i}` : k; }
    for (const [k, v] of Object.entries(n)) if (k[0] !== '_') apart(v, pic);
  };
  for (const [name, t] of Object.entries(all || {})) {
    for (const pic of [...Object.values(t?.pieces || {}).map((r) => r?.pic), ...Object.values(t?.layers || {}).flatMap((l) => [l?.put, l?.over])]) {
      if (typeof pic !== 'string' || keys.has(pic)) continue;
      const cut = pic.indexOf('.img/') + 4, tree = cut > 4 ? await assets.json(pic.slice(0, cut)).catch(() => null) : null;
      let n = tree; for (const s of pic.slice(cut + 1).split('/')) n = n?.[s];
      apart(n, pic);
      keys.set(pic, canvasesIn(n));
    }
    const c = readPlaces(t, (pic) => keys.get(pic) || []);
    if (c) { c.name = name; c.gone = { menu: menuGone(t.pieces, 'menu'), shortcut: menuGone(t.pieces, 'shortcut') }; c.assets = assets; made.set(name, c); }
  }
  for (const c of made.values()) c.shown = (when) => isShown({ when }, viewOn(c));
  places = made.size ? made : null;
  versions = Object.keys(all || {}).some((n) => n.includes('@')) ? Object.keys(all) : null;
}
export const hasPlaces = () => !!places;

/** Whether a look has anything to do to a window. */
export const placesOf = (name) => !!places?.has(name);
/**
 * A window whose things are in another order than the game draws them has its drawing kept as it is made, each piece with
 * all the canvas was set to, and is drawn from that once it is all there. The login's screen is many windows: it says
 * itself where that begins and ends (beginLayers, endLayers).
 */
let queue = null, own = null, group = null;
const FOR_ALL = ['globalAlpha', 'globalCompositeOperation', 'imageSmoothingEnabled', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY', 'filter'];
// (the ones a picture doesn't go by: a canvas is slow to tell them, and most of what is drawn is pictures)
const FOR_INK = ['shadowColor', 'font', 'lineWidth', 'lineJoin', 'lineCap', 'textAlign', 'textBaseline', 'fillStyle', 'strokeStyle'], KEPT = [...FOR_ALL, ...FOR_INK];
// (a look swaps the colours a canvas is given: one read back from it, or a rule's own, is put there as it is)
const PENS = {};
const setPen = (ctx, pen, v) => { (PENS[pen] ??= Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, pen)).set.call(ctx, v); };
export const layered = (names) => names.some((n) => places?.get(n)?.layers.length);
export function beginLayers(ctx) { queue = { ctx, all: [], clips: [], saved: [], wins: new Set(), path: null, m: null }; }
export function endLayers() {
  const q = queue;
  queue = null;
  if (!q) return;
  let all = q.all;
  for (const name of new Set(all.map((d) => d.name))) { const c = places?.get(name); if (c?.layers.length) all = inLayers(c.layers, all, (d) => d.name === name); }
  const { ctx } = q;
  // (only what is different from the drawing before is set again)
  let clips = null, now = [], m = null;
  ctx.save();
  for (const d of all) {
    if (d.clips !== clips) {
      if (clips) { ctx.restore(); ctx.save(); }
      for (const c of d.clips) { ctx.setTransform(c.m); ctx.clip(c.path); }
      clips = d.clips; now = []; m = null;
    }
    if (!m || m.a !== d.m.a || m.b !== d.m.b || m.c !== d.m.c || m.d !== d.m.d || m.e !== d.m.e || m.f !== d.m.f) ctx.setTransform(m = d.m);
    for (let k = 0; k < d.kept.length; k++) if (now[k] !== d.kept[k]) { now[k] = d.kept[k]; if (KEPT[k].endsWith('Style')) setPen(ctx, KEPT[k], now[k]); else ctx[KEPT[k]] = now[k]; }
    d.draw();
  }
  ctx.restore();
  // (what is on top is what the mouse finds)
  if (q.wins.size) { const hits = new Map([...q.wins].map((w) => [w, []])); for (const d of all) if (d.hit) hits.get(d.win)?.push(d.hit); for (const [w, h] of hits) seen.set(w, h); }
}
/** From here to endGroup, what is drawn is group `name` (lookrules.js; null: only one thing to an area); ox, oy: how far it is from where the rules have it. */
export function beginGroup(name, ox = 0, oy = 0, box = null) { if (places) group = { name, box, ...GROUPS[name], ox, oy, body: false, lamp: false }; }
/** Which part of the group comes next: 'body', 'lamp' or none. */
export function groupPart(part = null) { if (group) { group.body = part === 'body'; group.lamp = part === 'lamp'; } }
export function endGroup() { group = null; }
/** One who stands in a window, drawn as one thing: `at` (box, foot) where it isn't always in the same place (else lookrules.js has it). */
export function figure(name, draw, at = null) {
  const was = group;
  beginGroup(name, 0, 0, at?.box || GROUPS[name].box);
  if (at && group) Object.assign(group, at);
  groupPart('body');
  try { draw(); } finally { group = was; }
}
/** While one of a look's own is drawn: `id` (its number, on the login after its step), on window `name`. */
export function asOwn(name, id, draw) { const was = own; own = { name, id }; try { draw(); } finally { own = was; } }

/** The version of a window for a screen of w by h (lookrules.js). */
export const versionOf = (name, w, h) => (versions ? versionFor(versions, name, w, h) : name);
/**
 * From here on, drawing on ctx is window `win`'s ({ x, y, w, h }; null: only its font and how see-through it is).
 * A window drawn larger can say where its corner then is (tx, ty), else it stays where it is.
 * more: this goes over what was already drawn of it this frame.
 */
export function beginPlaces(name, ctx, win, more = false) {
  const c = places?.get(name);
  if (!c) return;
  if (win && c.k !== 1) { ctx.save(); ctx.translate(win.tx ?? win.x, win.ty ?? win.y); ctx.scale(c.k, c.k); ctx.translate(-win.x, -win.y); }
  cur = c; c.ctx = ctx; c.win = win; c.w = win?.w || 0; c.h = win?.h || 0; c.part = win?.lookPart; c.deep = win?.deep; c.edge = win?.edge; c.m = ctx.getTransform(); c.drawn = (more && seen.get(win)) || [];
  c.page = win ? pageOf(win) : 0; c.shut = c.page && win.closeBtn ? new Set(win.closeBtn.frames().map((n) => n?._canvas)) : null;
  c.mine = !!win && c.layers.length > 0 && !queue;
  if (c.mine) beginLayers(ctx);
  c.wait = !!win && c.items.some((i) => layerOf(i) === 'back');
  if (win) items(c, 'sky');
}
export function endPlaces() {
  const c = cur;
  group = null;
  if (!c) return;
  if (c.win) { if (c.wait) { c.wait = false; items(c, 'back'); } items(c, 'front'); c.win.last?.(c.ctx); for (const m of MENUS) items(c, m); seen.set(c.win, c.drawn); }
  if (c.win && queue) queue.wins.add(c.win);
  cur = null;
  if (c.mine) endLayers();
  if (c.win && c.k !== 1) c.ctx.restore();
}
/** What the look's own on a window tell of the game: { words, parts, when, me } (statusbar.js), and which of them the mouse is on. */
let live = null, hot = null;
/** Which of a window's tabs is open, the first being 1 (tabsFrom: what the window calls its first). */
export const tabOf = (win) => (typeof win.tab === 'number' ? win.tab + 1 - (win.tabsFrom ?? 0) : undefined);
/** The page of a look's own that is open on a window in place of one of its tabs, 0 for none; the window turning to another tab ends it. */
export const pageOf = (win) => (win.ownPage && win.ownPage.tab === win.tab ? win.ownPage.n : 0);
export const tellLooks = (from) => { live = from; };
const viewOn = (c) => ({ w: c.w, h: c.h, edge: c.edge, part: c.win?.lookPart, tab: c.win ? (pageOf(c.win) ? 0 : tabOf(c.win) ?? 1) : undefined, page: c.win ? pageOf(c.win) : 0, tabs: c.win?.tabCount, books: c.win?.books, line: c.win?.line, step: c.win?.books ? (c.step ??= tabStep(c.items)) : 0, on: live?.on, live: live && { words: live.words, parts: live.parts, value: live.value, part: live.part, icon: live.icon, when: live.when, me: live.me, hot: (i) => (hot?.name === c.name && hot.id === i.id ? (hot.down ? 'down' : 'over') : live.blinks?.(i.does) ? 'over' : null) } });
/** The tabs a look gives someone of `job` on the Skills window, or null for the game's own: [{ job, says }]. */
export function skillTabs(job) {
  const jobs = places?.get('SkillWin')?.jobs, all = jobs ? tabsFor(jobs, job)?.filter((r) => !isMadeJob(r.job) || madeJobs[r.job]) : null;   // (one that isn't published has no skills to show)
  return all?.length ? all : null;
}
/** Whether a look has the pets' equipment on a page of the Equipment window, in place of a panel beside it. */
export const petsOnPage = () => !!places?.get('EquipWin')?.petPage;
/** Whether a look has tabs of its own on a window. */
export const ownTabs = (name) => !!places?.get(name)?.items.some((i) => /^tab-/.test(i.does || ''));
/** The bar's settings in a look (lookrules.js), null for none. */
export const barOf = (name) => places?.get(name)?.bar || null;
/** The one of a look's own at a point of the screen that does something when it is pressed, or null. */
export function ownAt(name, win, x, y, inMenu = false) {
  const c = places?.get(name);
  if (!c?.items.some((i) => i.does)) return null;
  const lx = (x - (win.tx ?? win.x)) / c.k, ly = (y - (win.ty ?? win.y)) / c.k, V = viewOn({ ...c, name, win, w: win.w, h: win.h, edge: win.edge });
  for (let n = c.items.length - 1; n >= 0; n--) {
    const i = c.items[n];
    if (!i.does || (inMenu && !MENUS.includes(i.at)) || !isShown(i, V)) continue;
    const b = boxOf(c.ctx || pen(), i, performance.now() - t0, V);
    if (b && lx >= b.x && ly >= b.y && lx < b.x + b.w && ly < b.y + b.h) return { ...i, name, box: b, win };
  }
  return null;
}
/** The one of a look's own that does this, wherever it is, or null. */
export function ownDoing(name, win, does) {
  const c = places?.get(name), V = c && viewOn({ ...c, name, win, w: win.w, h: win.h, edge: win.edge });
  for (const i of c?.items || []) if (i.does === does && isShown(i, V)) { const box = boxOf(c.ctx || pen(), i, performance.now() - t0, V); if (box) return { ...i, name, box, win }; }
  return null;
}
/** How much taller one of the bar's menus is for what a look has in it. */
export const moreOf = (name, at, h) => { const c = places?.get(name); return c?.items.some((i) => i.at === at) ? menuMore(pen(), c.items, at, h, c.gone[at]) : 0; };
/** What a look has one of the game's own buttons do instead of what it is for: { does, win }, or null. */
export function doingOf(name, win, button) {
  const key = button?.anims.normal?.node?._canvas, r = key && places?.get(name)?.pics.get(key)?.find((x) => x.does && forPart(x, win?.lookPart));
  return r && DOES.includes(r.does) ? { does: r.does, win } : null;
}
let spare = null;
const pen = () => (spare ??= document.createElement('canvas').getContext('2d'));
/** Says which of them the mouse is on (null: none), and whether it is held down. */
export function lightOwn(item, down = false) { hot = item ? { name: item.name, id: item.id, down } : null; }
/** The look's own pictures and words on a window. */
function items(c, layer) {
  const some = c.items.filter((i) => layerOf(i) === layer);
  if (!some.length) return;
  const was = cur, { ctx, win } = c;
  cur = null;
  ctx.save(); ctx.setTransform(c.m); ctx.translate(win.x, win.y); ctx.globalAlpha *= c.see;
  for (const i of some) {
    ctx.save();
    if (i.drift) { ctx.beginPath(); ctx.rect(0, 0, c.w, c.h); ctx.clip(); }
    asOwn(c.name, String(i.id), () => drawItem(ctx, i, performance.now() - t0, (n) => c.assets.image(n), viewOn(c)));
    ctx.restore();
  }
  ctx.restore();
  cur = was;
}

/** Makes a canvas go by the rules while a window that has some draws on it. */
export function layOut(ctx) {
  const N = {};
  for (const k of ['drawImage', 'fillText', 'strokeText', 'fillRect', 'strokeRect', 'rect', 'fill', 'stroke', 'clip', 'save', 'restore']) N[k] = ctx[k].bind(ctx);
  /**
   * Where a thing is from the window's corner, however the canvas was moved since the window began: { x, y, w, h }, and
   * how a pixel of the window is on the canvas as it is (fx, fy: -1 in what is drawn mirrored, a character).
   */
  const from = (c, x, y, w = 0, h = 0) => {
    const m = ctx.getTransform(), k = c.m.a || 1, fx = m.a / k || 1, fy = m.d / k || 1, x0 = (m.a * x + m.e - c.m.e) / k - c.win.x, y0 = (m.d * y + m.f - c.m.f) / k - c.win.y;
    return { x: fx < 0 ? x0 + w * fx : x0, y: fy < 0 ? y0 + h * fy : y0, w: w * Math.abs(fx), h: h * Math.abs(fy), fx, fy, m };
  };
  let last = null;   // (what `look` found of the thing now being drawn)
  /** Draws a thing now, or keeps it for when its window's order is known. */
  const put = (draw, picture = false) => {
    const q = queue, d = last;
    last = null;
    if (!q || q.ctx !== ctx) { draw(); return; }
    const c = cur?.ctx === ctx ? cur : null;
const names = picture && !ctx.shadowBlur ? FOR_ALL : KEPT, kept = new Array(names.length);
    for (let i = 0; i < names.length; i++) kept[i] = ctx[names[i]];
    q.all.push({ name: own?.name ?? c?.name, own: own?.id, kind: d?.kind, key: d?.key, x: d?.x, y: d?.y, w: d?.w, h: d?.h, group: d?.group, hit: d?.hit, win: c?.win, draw, m: d?.m || ctx.getTransform(), clips: q.clips, kept });
  };
  ctx.save = () => { if (queue?.ctx === ctx) queue.saved.push(queue.clips); N.save(); };
  ctx.restore = () => { if (queue?.ctx === ctx && queue.saved.length) queue.clips = queue.saved.pop(); N.restore(); };
  // (a path can't be read back from a canvas: it is made a second time for what is kept)
  for (const k of ['moveTo', 'lineTo', 'arc', 'arcTo', 'ellipse', 'roundRect', 'closePath', 'quadraticCurveTo', 'bezierCurveTo']) { const n = ctx[k]?.bind(ctx); if (!n) continue; ctx[k] = (...a) => { if (queue?.ctx === ctx) queue.path?.[k](...a); n(...a); }; }
  { const n = ctx.beginPath.bind(ctx); ctx.beginPath = () => { if (queue?.ctx === ctx) queue.path = new Path2D(); n(); }; }
  ctx.clip = (...a) => {
    const q = queue?.ctx === ctx ? queue : null;
    if (q) { const path = typeof a[0] === 'object' ? a[0] : q.path; if (path) q.clips = [...q.clips, { m: ctx.getTransform(), path }]; }
    N.clip(...a);
  };
  /** Finds what becomes of a thing and notes where it is; the look's pictures on the window's ground come before the first thing that isn't ground. */
  const look = (c, kind, key, x, y, w, h) => {
    if (!c.win) return null;
    const ground = kind === 'picture' && isGround(c, w, h);
    if (c.wait && !ground) { c.wait = false; items(c, 'back'); }
    if (c.page && !ground && !(kind === 'picture' && c.shut?.has(key))) return { hide: true };   // (on a page of the look's own the window itself is only what it is on, and its close button)
    if (!c.rules && !queue) return null;
    const g = group, b = from(c, x, y, w, h), wx = b.x, wy = b.y, ox = g?.ox || 0, oy = g?.oy || 0;
    w = b.w; h = b.h;
    const r = c.rules ? ruleFor(c, kind, key, wx - ox, wy - oy, w, h, g) : null;
    last = { kind, key, x: wx - ox, y: wy - oy, w, h, group: g?.name, m: b.m };
    if (c.moved && (!ground || g)) {
      const tw = kind === 'text' && r ? ctx.measureText(key).width : w, th = kind === 'text' ? 14 : h, al = r?.align || ctx.textAlign, tx = kind !== 'text' ? wx : al === 'center' ? wx - tw / 2 : al === 'right' || al === 'end' ? wx - tw : wx;
      // (of a group only the body is there for the mouse: a scroll or a light over another character isn't in its way)
      if ((kind !== 'text' || r) && (!g || g.body)) c.drawn.push(last.hit = { x: tx + (r?.dx || 0) - (tw * ((r?.size || 1) - 1)) / 2, y: wy + (r?.dy || 0) - (th * ((r?.size || 1) - 1)) / 2, w: tw * (r?.size || 1), h: th * (r?.size || 1), x0: tx, y0: wy, w0: tw, h0: th, k: r?.size || 1, r, text: kind === 'text' });
    }
    if (r?.hide) put(() => {});   // (nothing to see, but still where it was, for the mouse)
    if (r && (b.fx !== 1 || b.fy !== 1)) { r.dx /= b.fx; r.dy /= b.fy; }
    return r;
  };
  /** Draws with a rule's see-through and colours. */
  const pens = (c, r, draw, picture = false) => {
    const see = c.see * (r?.see ?? 1);
    if (see === 1 && !r?.ink && !r?.edge && !r?.tint) { put(draw, picture); return; }
    put(() => {
      ctx.save();
      if (see !== 1) ctx.globalAlpha *= see;
      draw();
      ctx.restore();
    }, picture);
  };
  ctx.drawImage = function (img, p1, p2, p3, p4, p5, p6, p7, p8) {
    const c = cur, args = arguments.length;
    if (!c || c.ctx !== ctx) {
      if (queue?.ctx === ctx) { const v = [...arguments]; put(() => N.drawImage(...v), true); return; }
      if (args === 3) N.drawImage(img, p1, p2); else if (args === 5) N.drawImage(img, p1, p2, p3, p4); else N.drawImage(img, p1, p2, p3, p4, p5, p6, p7, p8);
      return;
    }
    const a = [p1, p2, p3, p4, p5, p6, p7, p8].slice(0, args - 1), n = a.length, at = n > 4 ? 4 : 0;
    let x = a[at], y = a[at + 1], w = n === 2 ? img.width : a[at + 2], h = n === 2 ? img.height : a[at + 3];
    const r = look(c, 'picture', img.lookKey, x, y, w, h);
    if (r?.hide) return;
    if (!r) { pens(c, null, () => N.drawImage(img, ...a), true); return; }
    x += r.dx - (w * (r.size - 1)) / 2; y += r.dy - (h * (r.size - 1)) / 2; w *= r.size; h *= r.size;
    pens(c, r, () => {
      const show = (px, py) => { if (at) N.drawImage(img, a[0], a[1], a[2], a[3], px, py, w, h); else N.drawImage(img, px, py, w, h); };
      if (r.flip) { ctx.save(); ctx.translate(x + w, y); ctx.scale(-1, 1); show(0, 0); ctx.restore(); } else show(x, y);
    }, true);
  };
  const text = (name) => function (t, x, y, ...max) {
    const c = cur;
    if (!c || c.ctx !== ctx) { put(() => N[name](t, x, y, ...max)); return; }
    const r = look(c, 'text', String(t), x, y);
    if (r?.hide) return;
    const font = fontFor(ctx.font, r, c.face), says = wordsFor(String(t), r);
    if (!r && font === ctx.font) { pens(c, null, () => N[name](t, x, y, ...max)); return; }
    x += r?.dx || 0; y += r?.dy || 0;
    put(() => {
      ctx.save();
      if (r?.align) ctx.textAlign = r.align;
      ctx.font = font; ctx.globalAlpha *= c.see * (r?.see ?? 1);
      if (name === 'fillText' && r?.edge) { setPen(ctx, 'strokeStyle', r.edge); ctx.lineWidth = 3; ctx.lineJoin = 'round'; N.strokeText(says, x, y); }
      if (r?.tint?.[ctx.fillStyle]) setPen(ctx, 'fillStyle', r.tint[ctx.fillStyle]);
      if (r?.ink && name === 'fillText') setPen(ctx, 'fillStyle', r.ink);
      if (name === 'fillText' || !r?.edge) N[name](says, x, y);
      ctx.restore();
    });
  };
  ctx.fillText = text('fillText'); ctx.strokeText = text('strokeText');
  const box = (name, pen) => function (x, y, w, h) {
    const c = cur;
    if (!c || c.ctx !== ctx) { put(() => N[name](x, y, w, h)); return; }
    const r = look(c, 'box', null, x, y, w, h);
    if (r?.hide) return;
    pens(c, r, () => { if (r?.tint?.[ctx[pen]]) setPen(ctx, pen, r.tint[ctx[pen]]); if (r?.ink) setPen(ctx, pen, r.ink); const k = r?.size || 1; N[name](x + (r?.dx || 0) - (w * (k - 1)) / 2, y + (r?.dy || 0) - (h * (k - 1)) / 2, w * k, h * k); });
  };
  ctx.fillRect = box('fillRect', 'fillStyle'); ctx.strokeRect = box('strokeRect', 'strokeStyle');
  // (a part of a window drawn within a frame of its own, a list: the frame goes with it)
  ctx.rect = function (x, y, w, h) {
    const c = cur;
    if (c?.win && c.ctx === ctx && (c.area.length || c.spot.length || group)) { const b = from(c, x, y, w, h), r = ruleFor({ ...c, box: [] }, 'box', null, b.x, b.y, b.w, b.h, group); if (r) { x += r.dx / b.fx - (w * (r.size - 1)) / 2; y += r.dy / b.fy - (h * (r.size - 1)) / 2; w *= r.size; h *= r.size; } }
    if (queue?.ctx === ctx) queue.path?.rect(x, y, w, h);
    N.rect(x, y, w, h);
  };
  for (const k of ['fill', 'stroke']) ctx[k] = (...a) => { const c = cur; if (c?.page && c.ctx === ctx) return; const v = queue?.ctx === ctx && queue.path && typeof a[0] !== 'object' ? [queue.path, ...a] : a, draw = () => N[k](...v); if (c && c.ctx === ctx && c.see !== 1) pens(c, null, draw); else put(draw); };
  return ctx;
}

const inside = (b, x, y) => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h, wasIn = (b, x, y) => x >= b.x0 && y >= b.y0 && x < b.x0 + b.w0 && y < b.y0 + b.h0;
/** How much larger than its own size a window is drawn. */
export const sizeOf = (name) => places?.get(name)?.k || 1;
/**
 * The point of a window that something at (x, y) on the screen is on, as the window has it: { x, y, dead }. dead: what
 * was there has been moved away or hidden, so there is nothing to press.
 * hold: what is held down is still being held (a slider is pulled by where it was taken); false: this is a new press or
 * move, to go by from here on; left out: only asking.
 */
export function windowPoint(name, win, x, y, hold) {
  const c = places?.get(name);
  if (!c) return { x, y };
  let lx = (x - (win.tx ?? win.x)) / c.k, ly = (y - (win.ty ?? win.y)) / c.k, dead = false;
  if (held && held.win === win && hold) return { x: win.x + (lx - held.x0) / held.k + held.dx, y: win.y + (ly - held.y0) / held.k + held.dy };
  let to = null;
  if (c.moved) {
    const all = seen.get(win) || [];
    // (from the top down: what is there now, unless something that was there has been taken away from over it: then only what has come there since)
    for (let i = all.length - 1; i >= 0 && !to; i--) {
      const b = all[i];
      if (!b.r?.hide && inside(b, lx, ly)) { if (dead && b.x === b.x0 && b.y === b.y0 && b.k === 1) break; to = b; } else if (b.r && !b.text && (b.r.hide ? b.r.button : b.r.dx || b.r.dy) && wasIn(b, lx, ly)) dead = true;
    }
    const e = win.edge, goes = (r) => r.move || r.hold;
    if (!to?.r) for (const r of c.area) if (!r.hide && goes(r) && forPart(r, win.lookPart)) { const [mx, my] = moveOf(r, e); if (inside({ x: r.at[0] + mx, y: r.at[1] + my, w: r.at[2], h: r.at[3] }, lx, ly)) to = { x: r.at[0] + mx, y: r.at[1] + my, x0: r.at[0], y0: r.at[1], k: 1 }; }
    // (a slot, a row or a tab takes the mouse all over, with nothing in it too)
    if (!to?.r) for (const r of c.spot) {
      if (r.hide || !(goes(r) || r.room) || !forPart(r, win.lookPart)) continue;
      const [mx, my] = moveOf(r, e), room = r.room || 0, x1 = r.at[0] + mx, y1 = r.at[1] + my;
      if (!inside({ x: x1 - room, y: y1 - room, w: r.at[2] + 2 * room, h: r.at[3] + 2 * room }, lx, ly)) continue;
      if (room) { lx = Math.max(x1, Math.min(x1 + r.at[2] - 1, lx)); ly = Math.max(y1, Math.min(y1 + r.at[3] - 1, ly)); }
      to = { x: x1, y: y1, x0: r.at[0], y0: r.at[1], k: 1 };
      break;
    }
    if (to) dead = false; else dead ||= [...c.area, ...c.spot].some((r) => forPart(r, win.lookPart) && (r.hide || goes(r)) && inside({ x: r.at[0], y: r.at[1], w: r.at[2], h: r.at[3] }, lx, ly));
  }
  if (hold !== undefined) held = { win, x0: to?.x || 0, y0: to?.y || 0, dx: to?.x0 || 0, dy: to?.y0 || 0, k: to?.k || 1 };
  if (to) { lx = (lx - to.x) / to.k + to.x0; ly = (ly - to.y) / to.k + to.y0; }
  return { x: win.x + lx, y: win.y + ly, dead };
}
/**
 * The other way round: where on the screen a box { x, y, w, h } of a window (from its corner, as the game has it) is now, or
 * null when a look has taken it away.
 */
export function onScreen(name, win, r) {
  const c = places?.get(name), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  if (!c) return { x: win.x + r.x, y: win.y + r.y, w: r.w, h: r.h };
  const tries = [];
  if (c.moved) {
    for (const b of seen.get(win) || []) if (b.r && !b.r.hide && wasIn(b, cx, cy)) tries.unshift([b.x + (cx - b.x0) * b.k, b.y + (cy - b.y0) * b.k, b.k]);
    for (const q of [...c.area, ...c.spot]) {
      if (q.hide || !forPart(q, win.lookPart) || !inside({ x: q.at[0], y: q.at[1], w: q.at[2], h: q.at[3] }, cx, cy)) continue;
      const [mx, my] = moveOf(q, win.edge);
      tries.push([cx + mx, cy + my, 1]);
    }
  }
  tries.push([cx, cy, 1]);
  for (const [lx, ly, k] of tries) {
    const x = (win.tx ?? win.x) + lx * c.k, y = (win.ty ?? win.y) + ly * c.k, p = windowPoint(name, win, x, y);
    if (!p.dead && Math.abs(p.x - win.x - cx) < 2 && Math.abs(p.y - win.y - cy) < 2) return { x: x - (r.w * k * c.k) / 2, y: y - (r.h * k * c.k) / 2, w: r.w * k * c.k, h: r.h * k * c.k };
  }
  return null;
}
/** What a look has put in a window that does something when it is pressed: where each is on the screen, { id, does, at (the menu of the bar it is in), x, y, w, h }. */
export function ownThings(name, win) {
  const c = places?.get(name), out = [];
  if (!c?.items.some((i) => i.does)) return out;
  const V = viewOn({ ...c, name, win, w: win.w, h: win.h, edge: win.edge });
  for (const i of c.items) {
    const b = i.does && isShown(i, V) ? boxOf(c.ctx || pen(), i, performance.now() - t0, V) : null;
    if (b) out.push({ id: i.id, does: i.does, at: i.at, x: (win.tx ?? win.x) + b.x * c.k, y: (win.ty ?? win.y) + b.y * c.k, w: b.w * c.k, h: b.h * c.k });
  }
  return out;
}
/** Whether (x, y) on the screen is on a window: on it as it is sized, or on something of it that was moved off it. */
export function onWindow(name, win, x, y) {
  const c = places?.get(name);
  if (!c) return null;
  const lx = (x - win.x) / c.k, ly = (y - win.y) / c.k;
  if (win.contains ? win.contains(win.x + lx, win.y + ly) : false) return true;
  if (ownAt(name, win, x, y)) return true;
  return c.moved && (seen.get(win) || []).some((b) => b.r && !b.r.hide && inside(b, lx, ly));
}
/** Where a picture that window `name` draws at (x, y), from its corner, is on the screen: { x, y, k (how large it is drawn), gone }. */
export function pictureAt(name, win, node, x, y) {
  const c = places?.get(name), w = node._w, h = node._h;
  if (!c) return { x: win.x + x, y: win.y + y, k: 1, gone: false };
  c.edge = win.edge;
  const r = c.rules ? ruleFor(c, 'picture', node._canvas, x, y, w, h) : null, s = r?.size || 1;
  return { x: (win.tx ?? win.x) + (x + (r?.dx || 0) - (w * (s - 1)) / 2) * c.k, y: (win.ty ?? win.y) + (y + (r?.dy || 0) - (h * (s - 1)) / 2) * c.k, k: s * c.k, gone: !!r?.hide };
}
/** Lays out a window's text boxes when it isn't drawing. */
export function withWindow(name, win, fn) { const was = cur, c = places?.get(name); if (c) { c.win = win; c.w = win.w; c.h = win.h; c.edge = win.edge; cur = c; } try { fn(); } finally { cur = was; } }
/** Where a text box over the window being drawn goes, and how large: [x, y, size]. */
export function fieldPlace(x, y) {
  const c = cur;
  if (!c?.win) return [x, y, 1, false];
  const r = c.rules ? ruleFor(c, 'text', '', x + 3 - c.win.x, y + 2 - c.win.y) : null;
  return [(c.win.tx ?? c.win.x) + (x + (r?.dx || 0) - c.win.x) * c.k, (c.win.ty ?? c.win.y) + (y + (r?.dy || 0) - c.win.y) * c.k, c.k, !!r?.hide];
}
