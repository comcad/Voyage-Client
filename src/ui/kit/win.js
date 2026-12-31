/**
 * The base of every in-game window (Win) and the drawing helpers windows share: tab strips, cut text, tooltips,
 * a node's canvases.
 */
import { isCanvas } from '../../data/assets.js';
import { sfx } from '../../data/audio.js';
import { WzButton, uiText, wrapText } from './wzui.js';
import { UI_W, UI_H } from '../../render/view.js';

/** A window: background from UIWindow.img, its own buttons (window-local coords) and the close button. */
/**
 * The client's tab strip (tab type 1, Basic.img/Tab2), as openms recovered it: `count` tabs share `span` px
 * from x 7 at y 23, each a stretched fill plus an 8px edge (a 4px end on the last), after a 4px left cap.
 * The selected tab uses the "1" pieces and the edge just before it the "2" one; each window's own
 * Tab/enabled|disabled label is centred on its tab. `fixed` gives every tab that width (edge included) when they
 * fit. Returns each tab's [x, width] for hit testing.
 */
export function drawTabStrip(ctx, mgr, labels, count, selected, span, y = 23, fixed = 0, says = null) {
  const T = mgr.B.Tab2, im = (n) => mgr.image(n), rects = [];
  if (!T || !count) return rects;
  if (fixed * count > span) fixed = 0;
  const width = fixed ? fixed - 8 : Math.trunc((span - (count - 1) * 8 - 8) / count), rem = fixed ? 0 : span - (width + 8) * count;
  const cap = im(T[selected === 0 ? 'left1' : 'left0']);
  if (cap) ctx.drawImage(cap, 3, y);
  let x = 7;
  for (let i = 0; i < count; i++) {
    const size = width + (i < rem ? 1 : 0), on = i === selected, last = i === count - 1;
    const fill = im(T[on ? 'fill1' : 'fill0']);
    if (fill) ctx.drawImage(fill, x, y, size, fill.height);
    const edge = im(T[last ? (on ? 'right1' : 'right0') : `middle${on ? 1 : i + 1 === selected ? 2 : 0}`]);
    if (edge) ctx.drawImage(edge, x + size, y);
    const label = im(labels?.[on ? 'enabled' : 'disabled']?.[i]);
    if (label) ctx.drawImage(label, x + Math.trunc(size / 2) - Math.trunc(label.width / 2), y + 11 - Math.trunc(label.height / 2));
    else if (says?.(i)) { ctx.save(); ctx.font = 'bold 11px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = on ? '#ffffff' : '#666666'; ctx.fillText(says(i), x + size / 2, y + 11, size + 6); ctx.restore(); }
    rects.push([x, size + 8, y]);
    x += size + 8;
  }
  return rects;
}
export const tabAt = (rects, lx, ly) => (rects || []).findIndex(([x, w, y]) => lx >= x && lx < x + w && ly >= y && ly < y + 19);

/** The close box sits this far in from a window's right edge (12px wide, 5px margin). */
export const CLOSE_INSET = 17;
export class Win {
  /** The window's text boxes (page elements over the canvas): its `field` and `fields`. */
  textFields() { return [this.field, ...(Array.isArray(this.fields) ? this.fields : [])].filter((f) => f?.el); }
  constructor(mgr, bg, x, y) {
    this.mgr = mgr; this.g = mgr.game; this.bg = bg; this.x = x; this.y = y;
    this.w = bg?._w || 175; this.h = bg?._h || 289;
    this.buttons = [];
    // Basic.img's small blue close box on the title bar's right end (kept there as the window resizes)
    this.closeBtn = this.button(mgr.B.BtClose, this.w - CLOSE_INSET, 6, () => mgr.close(this));
  }
  button(node, x, y, fn) {
    const b = new WzButton(node, x, y, () => { sfx.play('UI/BtMouseClick'); fn(); });
    this.buttons.push(b);
    return b;
  }
  frames() { return [this.bg, ...this.buttons.flatMap((b) => b.frames())].filter(isCanvas); }
  contains(x, y) { return x >= this.x && x < this.x + this.w && y >= this.y && y < this.y + this.h; }
  draw(ctx) {
    if (this.closeBtn && !this.closePinned) this.closeBtn.x = this.w - CLOSE_INSET;
    ctx.save(); ctx.translate(this.x, this.y);
    const bg = this.mgr.image(this.bg);
    if (bg) ctx.drawImage(bg, 0, 0);
    this.body(ctx);
    for (const b of this.buttons) b.draw(ctx, this.mgr.assets);
    ctx.restore();
  }
  body() {}
  text(ctx, t, x, y, o = {}) { uiText(ctx, String(t), x, y, { color: '#000', size: 11, ...o }); }

  /** A Basic.img/VScr scrollbar (or another VScr style, V) at (x, y) of height h; returns the new first row on click. */
  scrollbar(ctx, x, y, h, first, rows, visible, V = this.mgr.B.VScr) {
    const on = rows > visible, S = on ? V.enabled : V.disabled, { w, a, t } = scrollSizes(V);
    const im = (n) => this.mgr.image(n);
    const base = im(S.base);
    if (base) ctx.drawImage(base, x, y + a, w, h - 2 * a);
    const prev = im(on ? S.prev0 : S.prev), next = im(on ? S.next0 : S.next);
    if (prev) ctx.drawImage(prev, x, y);
    if (next) ctx.drawImage(next, x, y + h - a);
    if (on) {
      const track = h - 2 * a - t, p = Math.round(track * first / Math.max(1, rows - visible));
      const thumb = im(S.thumb0);
      if (thumb) ctx.drawImage(thumb, x, y + a + p);
    }
  }
  scrollClick(lx, ly, x, y, h, first, rows, visible, V = this.mgr.B.VScr) {
    const { w, a, t } = scrollSizes(V);
    if (lx < x || lx >= x + w || ly < y || ly >= y + h) return null;
    const max = Math.max(0, rows - visible);
    if (ly < y + a) return Math.max(0, first - 1);
    if (ly >= y + h - a) return Math.min(max, first + 1);
    return Math.max(0, Math.min(max, Math.round(((ly - y - a - t / 2) / (h - 2 * a - t)) * max)));
  }
}
/** A VScr style's width, arrow height and thumb height. */
const scrollSizes = (V) => ({ w: V?.enabled?.prev0?._w || 12, a: V?.enabled?.prev0?._h || 12, t: V?.enabled?.thumb0?._h || 12 });
/** Text cut to `w` px with "..", in the context's current font. */
export function cutText(ctx, s, w) {
  if (ctx.measureText(s).width <= w) return s;
  while (s && ctx.measureText(`${s}..`).width > w) s = s.slice(0, -1);
  return `${s}..`;
}

// ==================================================================== tooltip
/** A text tooltip in the client's panel: translucent navy with a white ring, the title centred, lines below. */
/** The tooltip box: dark blue with a white inner edge. */
export function tipFrame(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(0,0,64,0.627)';
  ctx.fillRect(x + 1, y, w - 2, 1); ctx.fillRect(x, y + 1, w, h - 2); ctx.fillRect(x + 1, y + h - 1, w - 2, 1);
  ctx.fillStyle = '#fff';
  ctx.fillRect(x + 1, y + 2, 1, h - 4); ctx.fillRect(x + w - 2, y + 2, 1, h - 4);
  ctx.fillRect(x + 2, y + 1, w - 4, 1); ctx.fillRect(x + 2, y + h - 2, w - 4, 1);
}
/**
 * A plain tooltip (button hints, the EXP figures): the widest line + 8 wide, 20 high and 15 more for each line after
 * the first ("\n" breaks), (dx, dy) from where tips go.
 */
export function lineTip(text, dx = 0, dy = 0) {
  const lines = String(text).split('\n');
  return {
    draw(ctx, x, y) {
      ctx.save();
      ctx.font = '12px Arial, sans-serif';
      const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 8, h = 20 + 15 * (lines.length - 1);
      x = Math.max(0, Math.min(x + dx, UI_W - w)); y = Math.max(0, Math.min(y + dy, UI_H - h));
      tipFrame(ctx, x, y, w, h);
      lines.forEach((l, i) => uiText(ctx, l, x + 4, y + 3 + 15 * i, { color: '#fff', size: 12 }));
      ctx.restore();
    },
  };
}
/**
 * A ToolTipHelp entry (Title, Desc with "\n" breaks) under the cursor: at least 270 wide, the title centred 8 down,
 * the description wrapped from x 10, kept on screen.
 */
export function helpTip(title, desc) {
  return {
    draw(ctx, mx, my) {
      ctx.save();
      ctx.font = 'bold 12px Arial, sans-serif';
      const w = Math.max(270, Math.ceil(ctx.measureText(title).width) + 16);
      ctx.font = '12px Arial, sans-serif';
      const lines = String(desc || '').split(/\\n|\n/).flatMap((l) => (l ? wrapText(ctx, l, w - 15, 12) : ['']));
      const h = 14 + 8 + 15 + (desc ? lines.length * 15 : -4);
      const x = Math.max(0, Math.min(mx - 14, UI_W - 1 - w)), y = Math.max(0, Math.min(my + 2, UI_H - 1 - h));
      tipFrame(ctx, x, y, w, h);
      uiText(ctx, title, x + w / 2, y + 8, { color: '#fff', bold: true, size: 12, align: 'center' });
      if (desc) lines.forEach((l, i) => uiText(ctx, l, x + 10, y + 10 + 15 + 8 + i * 15, { color: '#fff', size: 12 }));
      ctx.restore();
    },
  };
}
/** A text tooltip panel, kept inside a viewW x viewH view. */
export function drawTip(ctx, tip, x, y, viewW = UI_W, viewH = UI_H) {
  ctx.save();
  ctx.font = '12px Arial, sans-serif';
  const lines = tip.lines.flatMap((l) => (l ? wrapText(ctx, l, 255, 12) : ['']));
  ctx.font = 'bold 12px Arial, sans-serif';
  const tw = ctx.measureText(tip.title).width;
  ctx.font = '12px Arial, sans-serif';
  const w = Math.ceil(Math.max(tw + 20, ...lines.map((l) => ctx.measureText(l).width + 20), 80));
  const h = 24 + lines.length * 15 + (lines.length ? 4 : 0);
  x = Math.min(x, viewW - w - 2); y = Math.min(y, viewH - h - 2);
  tipFrame(ctx, x, y, w, h);
  uiText(ctx, tip.title, x + w / 2, y + 6, { color: '#fff', bold: true, size: 12, align: 'center' });
  lines.forEach((l, i) => uiText(ctx, l, x + 10, y + 24 + i * 15, { color: '#fff', size: 12 }));
  ctx.restore();
}

/** Every canvas anywhere under a node. */
export function allCanvases(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (isCanvas(node)) { out.push(node); return out; }
  for (const k in node) if (!k.startsWith('_')) allCanvases(node[k], out);
  return out;
}

/** The top-left corner that centres a w x h box on the screen. */
export const centred = (w, h) => [Math.round((UI_W - w) / 2), Math.round((UI_H - h) / 2)];
/** The same for a background image (its size; the screen's middle without one). */
export const centredBg = (bg) => [Math.round((UI_W - (bg?._w || 0)) / 2), Math.round((UI_H - (bg?._h || 0)) / 2)];
