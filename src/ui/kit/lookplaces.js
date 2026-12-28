/**
 * Draws windows with the things a look has moved, hidden, resized, reworded or added in them (lookrules.js), and has the
 * mouse find them there. Between beginPlaces and endPlaces everything put on the canvas goes by the window's rules; a
 * window with none, and a game with no look, draws straight on.
 *
 * What was drawn where is kept from one frame to the next, so that a point on a moved thing is told to the window as the
 * point it thinks that thing is at (windowPoint): the windows know nothing of any of this.
 */
import { readPlaces, ruleFor, fontFor, wordsFor, isGround, versionFor } from './lookrules.js';
import { drawItem, layerOf } from '../login/login-art.js';

let versions = null;   // (every window named in the look, those with nothing to do as well)
let places = null, cur = null, held = null;
const seen = new WeakMap(), t0 = performance.now();   // seen: window -> what it drew last

/** Reads a look's rules; resolves once every picture they are about is known. */
export async function loadPlaces(all, assets) {
  const canvasesIn = (n, out = []) => { if (n && typeof n === 'object') { if (typeof n._canvas === 'string') out.push(n._canvas); for (const [k, v] of Object.entries(n)) if (k[0] !== '_') canvasesIn(v, out); } return out; };
  const made = new Map();
  for (const [name, t] of Object.entries(all || {})) {
    const keys = new Map();
    for (const r of Object.values(t?.pieces || {})) {
      if (typeof r?.pic !== 'string' || keys.has(r.pic)) continue;
      const cut = r.pic.indexOf('.img/') + 4, tree = cut > 4 ? await assets.json(r.pic.slice(0, cut)).catch(() => null) : null;
      let n = tree; for (const s of r.pic.slice(cut + 1).split('/')) n = n?.[s];
      keys.set(r.pic, canvasesIn(n));
    }
    const c = readPlaces(t, (pic) => keys.get(pic) || []);
    if (c) { c.assets = assets; made.set(name, c); }
  }
  places = made.size ? made : null;
  versions = Object.keys(all || {}).some((n) => n.includes('@')) ? Object.keys(all) : null;
}
export const hasPlaces = () => !!places;

/** Whether a look has anything to do to a window. */
export const placesOf = (name) => !!places?.has(name);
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
  cur = c; c.ctx = ctx; c.win = win; c.w = win?.w || 0; c.h = win?.h || 0; c.deep = win?.deep; c.m = ctx.getTransform(); c.drawn = (more && seen.get(win)) || [];
  c.wait = !!win && c.items.some((i) => layerOf(i) === 'back');
  if (win) items(c, 'sky');
}
export function endPlaces() {
  const c = cur;
  if (!c) return;
  if (c.win) { if (c.wait) { c.wait = false; items(c, 'back'); } items(c, 'front'); seen.set(c.win, c.drawn); }
  cur = null;
  if (c.win && c.k !== 1) c.ctx.restore();
}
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
    drawItem(ctx, i, performance.now() - t0, (n) => c.assets.image(n), { w: c.w, h: c.h });
    ctx.restore();
  }
  ctx.restore();
  cur = was;
}

/** Makes a canvas go by the rules while a window that has some draws on it. */
export function layOut(ctx) {
  const N = {};
  for (const k of ['drawImage', 'fillText', 'strokeText', 'fillRect', 'strokeRect', 'rect', 'fill', 'stroke']) N[k] = ctx[k].bind(ctx);
  /** Where (x, y) is from the window's corner, however the canvas was moved since the window began. */
  const from = (c, x, y) => { const m = ctx.getTransform(), k = c.m.a || 1; return [(m.a * x + m.e - c.m.e) / k - c.win.x, (m.d * y + m.f - c.m.f) / k - c.win.y]; };
  /** Finds what becomes of a thing and notes where it is; the look's pictures on the window's ground come before the first thing that isn't ground. */
  const look = (c, kind, key, x, y, w, h) => {
    if (!c.win) return null;
    const ground = kind === 'picture' && isGround(c, w, h);
    if (c.wait && !ground) { c.wait = false; items(c, 'back'); }
    if (!c.rules) return null;
    const [wx, wy] = from(c, x, y), r = ruleFor(c, kind, key, wx, wy, w, h);
    if (c.moved && !ground) {
      const tw = kind === 'text' && r ? ctx.measureText(key).width : w, th = kind === 'text' ? 14 : h, tx = kind !== 'text' ? wx : ctx.textAlign === 'center' ? wx - tw / 2 : ctx.textAlign === 'right' || ctx.textAlign === 'end' ? wx - tw : wx;
      if (kind !== 'text' || r) c.drawn.push({ x: tx + (r?.dx || 0) - (tw * ((r?.size || 1) - 1)) / 2, y: wy + (r?.dy || 0) - (th * ((r?.size || 1) - 1)) / 2, w: tw * (r?.size || 1), h: th * (r?.size || 1), x0: tx, y0: wy, w0: tw, h0: th, k: r?.size || 1, r, text: kind === 'text' });
    }
    return r;
  };
  /** Draws with a rule's see-through and colours. */
  const pens = (c, r, draw) => {
    const see = c.see * (r?.see ?? 1);
    if (see === 1 && !r?.ink && !r?.edge) { draw(); return; }
    ctx.save();
    if (see !== 1) ctx.globalAlpha *= see;
    draw();
    ctx.restore();
  };
  ctx.drawImage = function (img, p1, p2, p3, p4, p5, p6, p7, p8) {
    const c = cur, args = arguments.length;
    if (!c || c.ctx !== ctx) { if (args === 3) N.drawImage(img, p1, p2); else if (args === 5) N.drawImage(img, p1, p2, p3, p4); else N.drawImage(img, p1, p2, p3, p4, p5, p6, p7, p8); return; }
    const a = [p1, p2, p3, p4, p5, p6, p7, p8].slice(0, args - 1), n = a.length, at = n > 4 ? 4 : 0;
    let x = a[at], y = a[at + 1], w = n === 2 ? img.width : a[at + 2], h = n === 2 ? img.height : a[at + 3];
    const r = look(c, 'picture', img.lookKey, x, y, w, h);
    if (r?.hide) return;
    if (!r) { pens(c, null, () => N.drawImage(img, ...a)); return; }
    x += r.dx - (w * (r.size - 1)) / 2; y += r.dy - (h * (r.size - 1)) / 2; w *= r.size; h *= r.size;
    pens(c, r, () => {
      const put = (px, py) => { if (at) N.drawImage(img, a[0], a[1], a[2], a[3], px, py, w, h); else N.drawImage(img, px, py, w, h); };
      if (r.flip) { ctx.save(); ctx.translate(x + w, y); ctx.scale(-1, 1); put(0, 0); ctx.restore(); } else put(x, y);
    });
  };
  const text = (name) => function (t, x, y, ...max) {
    const c = cur;
    if (!c || c.ctx !== ctx) { N[name](t, x, y, ...max); return; }
    const r = look(c, 'text', String(t), x, y);
    if (r?.hide) return;
    const font = fontFor(ctx.font, r, c.face), says = wordsFor(String(t), r);
    if (!r && font === ctx.font) { pens(c, null, () => N[name](t, x, y, ...max)); return; }
    ctx.save();
    ctx.font = font; ctx.globalAlpha *= c.see * (r?.see ?? 1);
    x += r?.dx || 0; y += r?.dy || 0;
    if (name === 'fillText' && r?.edge) { ctx.strokeStyle = r.edge; ctx.lineWidth = 3; ctx.lineJoin = 'round'; N.strokeText(says, x, y); }
    if (r?.ink && name === 'fillText') ctx.fillStyle = r.ink;
    if (name === 'fillText' || !r?.edge) N[name](says, x, y);
    ctx.restore();
  };
  ctx.fillText = text('fillText'); ctx.strokeText = text('strokeText');
  const box = (name, pen) => function (x, y, w, h) {
    const c = cur;
    if (!c || c.ctx !== ctx) { N[name](x, y, w, h); return; }
    const r = look(c, 'box', null, x, y, w, h);
    if (r?.hide) return;
    pens(c, r, () => { if (r?.ink) ctx[pen] = r.ink; const k = r?.size || 1; N[name](x + (r?.dx || 0) - (w * (k - 1)) / 2, y + (r?.dy || 0) - (h * (k - 1)) / 2, w * k, h * k); });
  };
  ctx.fillRect = box('fillRect', 'fillStyle'); ctx.strokeRect = box('strokeRect', 'strokeStyle');
  // (a part of a window drawn within a frame of its own, a list: the frame goes with it)
  ctx.rect = function (x, y, w, h) {
    const c = cur;
    if (c?.win && c.ctx === ctx && c.area.length) { const [wx, wy] = from(c, x, y), r = ruleFor({ ...c, box: [] }, 'box', null, wx, wy, w, h); if (r) { x += r.dx; y += r.dy; } }
    N.rect(x, y, w, h);
  };
  for (const k of ['fill', 'stroke']) ctx[k] = (...a) => { const c = cur; if (c && c.ctx === ctx && c.see !== 1) pens(c, null, () => N[k](...a)); else N[k](...a); };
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
    // (from the top down: what is there now, unless something that was there has been taken away from over it)
    for (let i = all.length - 1; i >= 0 && !to && !dead; i--) {
      const b = all[i];
      if (!b.r?.hide && inside(b, lx, ly)) to = b; else if (b.r && !b.text && (b.r.hide ? b.r.button : b.r.dx || b.r.dy) && wasIn(b, lx, ly)) dead = true;
    }
    if (!to?.r) for (const r of c.area) if (!r.hide && r.move && inside({ x: r.at[0] + r.move[0], y: r.at[1] + r.move[1], w: r.at[2], h: r.at[3] }, lx, ly)) to = { x: r.at[0] + r.move[0], y: r.at[1] + r.move[1], x0: r.at[0], y0: r.at[1], k: 1 };
    if (to) dead = false; else dead ||= c.area.some((r) => (r.hide || r.move) && inside({ x: r.at[0], y: r.at[1], w: r.at[2], h: r.at[3] }, lx, ly));
  }
  if (hold !== undefined) held = { win, x0: to?.x || 0, y0: to?.y || 0, dx: to?.x0 || 0, dy: to?.y0 || 0, k: to?.k || 1 };
  if (to) { lx = (lx - to.x) / to.k + to.x0; ly = (ly - to.y) / to.k + to.y0; }
  return { x: win.x + lx, y: win.y + ly, dead };
}
/** Whether (x, y) on the screen is on a window: on it as it is sized, or on something of it that was moved off it. */
export function onWindow(name, win, x, y) {
  const c = places?.get(name);
  if (!c) return null;
  const lx = (x - win.x) / c.k, ly = (y - win.y) / c.k;
  if (win.contains ? win.contains(win.x + lx, win.y + ly) : false) return true;
  return c.moved && (seen.get(win) || []).some((b) => b.r && !b.r.hide && inside(b, lx, ly));
}
/** Lays out a window's text boxes when it isn't drawing. */
export function withWindow(name, win, fn) { const was = cur, c = places?.get(name); if (c) { c.win = win; c.w = win.w; c.h = win.h; cur = c; } try { fn(); } finally { cur = was; } }
/** Where a text box over the window being drawn goes, and how large: [x, y, size]. */
export function fieldPlace(x, y) {
  const c = cur;
  if (!c?.win) return [x, y, 1, false];
  const r = c.rules ? ruleFor(c, 'text', '', x + 3 - c.win.x, y + 2 - c.win.y) : null;
  return [(c.win.tx ?? c.win.x) + (x + (r?.dx || 0) - c.win.x) * c.k, (c.win.ty ?? c.win.y) + (y + (r?.dy || 0) - c.win.y) * c.k, c.k, !!r?.hide];
}
