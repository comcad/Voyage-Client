/**
 * A boss's line fixed on the screen: the monster balloons whose art says screenChat (ChatBalloon.img/mob/1, Balrog's).
 * The frame is centred across the screen with its middle at y 100. Its text is bold 15px, each letter on a whole pixel,
 * in lines as tall as the side pieces and wrapped at 14 middle pieces; a single line has only the pieces it needs, an
 * odd number of them.
 */
import { asIs } from '../data/locale.js';
import { UI_W } from '../render/view.js';
import { allCanvases } from './kit/win.js';

const FONT = 'bold 15px Arial, sans-serif', MAX_PIECES = 14, MID_Y = 100;

const width = (ctx, text) => { let w = 0; for (const c of text) w += Math.round(ctx.measureText(c).width); return w; };
function wrap(ctx, text, max) {
  const lines = []; let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && width(ctx, next) > max) { lines.push(line); line = word; } else line = next;
  }
  return line ? [...lines, line] : lines;
}

/** B: the balloon's node; false until its art is in. */
export const drawScreenChat = (...a) => asIs(() => drawSaid(...a));   // (letter by letter)
function drawSaid(ctx, assets, B, text) {
  if (!B._loaded) { B._loaded = true; assets.preload(allCanvases(B)); }
  const p = Object.fromEntries(['nw', 'n', 'ne', 'w', 'c', 'e', 'sw', 's', 'se'].map((k) => [k, assets.image(B[k])]));
  if (Object.values(p).some((v) => !v)) return false;
  ctx.save();
  ctx.font = FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  const pw = p.c.width, lh = p.w.height, lines = wrap(ctx, String(text), MAX_PIECES * pw);
  const n = lines.length === 1 ? Math.ceil(width(ctx, lines[0]) / pw) | 1 : MAX_PIECES, mid = n * pw, tall = lines.length * lh;
  const L = p.nw.width, T = p.nw.height, x = Math.floor((UI_W - (L + mid + p.ne.width)) / 2) + L, y = MID_Y - Math.floor((T + tall + p.sw.height) / 2) + T;
  for (let i = 0; i < n; i++) {
    ctx.drawImage(p.n, x + i * pw, y - p.n.height); ctx.drawImage(p.s, x + i * pw, y + tall);
    for (let k = 0; k < lines.length; k++) ctx.drawImage(p.c, x + i * pw, y + k * lh);
  }
  for (let k = 0; k < lines.length; k++) { ctx.drawImage(p.w, x - p.w.width, y + k * lh); ctx.drawImage(p.e, x + mid, y + k * lh); }
  ctx.drawImage(p.nw, x - L, y - T); ctx.drawImage(p.ne, x + mid, y - p.ne.height);
  ctx.drawImage(p.sw, x - p.sw.width, y + tall); ctx.drawImage(p.se, x + mid, y + tall);
  ctx.fillStyle = B.clr === undefined ? '#fff' : `#${((B.clr >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;
  lines.forEach((l, k) => { let dx = x + Math.floor((mid - width(ctx, l)) / 2); for (const c of l) { ctx.fillText(c, dx, y + k * lh + 1); dx += Math.round(ctx.measureText(c).width); } });
  ctx.restore();
  return true;
}
