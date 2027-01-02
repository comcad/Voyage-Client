/**
 * Choosing things with a controller, the part the login screens (ui/login/login-pad.js) and the game (gamepad.js) share:
 * what was pressed this frame, which thing lies that way, the frame round the chosen one and the words beside it.
 */
import { uiText } from '../../ui/kit/wzui.js';

/** The standard layout's buttons, by where they are on a PlayStation controller. */
export const PAD = { CROSS: 0, CIRCLE: 1, SQUARE: 2, TRIANGLE: 3, L1: 4, R1: 5, L2: 6, R2: 7, SHARE: 8, OPTIONS: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const WAYS = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' };
/** A held direction goes on by itself after the first wait (ms); how far a stick is pushed to count as one. */
const FIRST_MS = 340, AGAIN_MS = 95, STICK = 0.55;

export const firstPad = () => [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected) || null;

/** What a controller's buttons are called on it. */
const NAMES = {
  ps: ['\u2715', '\u25cb', '\u25a1', '\u25b3', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3'],
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS'],
  switch: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '-', '+', 'LS', 'RS'],
};
const COLOURS = { ps: ['#8fbcf0', '#ff7b7b', '#eda6de', '#57e3ae'], xbox: ['#7ed957', '#ff6b61', '#63b3ff', '#ffd84d'], switch: ['#e8ebf2', '#e8ebf2', '#e8ebf2', '#e8ebf2'] };
export function familyOf(pad) {
  const id = pad?.id || '';
  if (/054c|playstation|dual ?shock|dual ?sense|wireless controller|\bps[345]\b/i.test(id)) return 'ps';
  return /057e|nintendo|pro controller|joy-?con/i.test(id) ? 'switch' : 'xbox';
}
export const buttonName = (family, b) => NAMES[family][b] || '';

/** One controller, read once a frame. */
export class PadReader {
  constructor() { this.held = new Set(); this.pressed = new Set(); this.family = 'xbox'; this.way = null; this.wayAt = 0; this.used = false; this.fresh = true; }
  /**
   * sticks: whether the left stick chooses as the D-pad does. After this: pressed (this frame), held, go (the direction to
   * move in now, or null), left and right (the sticks), used (whether anything of it is).
   */
  read(pad, sticks = false) {
    const was = this.held, now = performance.now();
    this.held = new Set(); this.go = null;
    pad?.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) this.held.add(i); });
    this.pressed = new Set([...this.held].filter((i) => !was.has(i)));
    const a = pad?.axes || [];
    this.left = [a[0] || 0, a[1] || 0]; this.right = [a[2] || 0, a[3] || 0];
    if (pad) this.family = familyOf(pad);
    const [x, y] = this.left, tilted = Math.max(Math.abs(x), Math.abs(y)) > STICK;
    let way = null;
    for (const i of this.held) if (WAYS[i]) way = WAYS[i];
    if (!way && sticks && tilted) way = Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down';
    // (what was held already as a window came up isn't for it)
    if (this.fresh) { if (way) way = null; else this.fresh = false; }
    if (way !== this.way) { this.way = way; this.wayAt = now + FIRST_MS; this.go = way; this.turns = 0; }
    else if (way && now >= this.wayAt) { this.wayAt = now + AGAIN_MS; this.go = way; this.turns++; }
    this.used = this.pressed.size > 0 || tilted || Math.hypot(...this.right) > 0.25;
  }
}

/**
 * The thing that lies nearest that way from `from`, or null. Things are { x, y, w, h }: one right across from it comes
 * before a nearer one off to the side.
 */
export function towards(from, things, way) {
  const flat = way === 'left' || way === 'right', sign = way === 'left' || way === 'up' ? -1 : 1;
  const [p, s, q, t] = flat ? ['x', 'w', 'y', 'h'] : ['y', 'h', 'x', 'w'];
  const mid = (r, o, n) => r[o] + r[n] / 2;
  let best = null, least = Infinity;
  for (const r of things) {
    if (r === from || r.key === from.key) continue;
    const ahead = (mid(r, p, s) - mid(from, p, s)) * sign;
    if (ahead < 3) continue;
    const gap = Math.max(0, sign > 0 ? r[p] - (from[p] + from[s]) : from[p] - (r[p] + r[s]));
    const aside = Math.max(0, Math.max(r[q], from[q]) - Math.min(r[q] + r[t], from[q] + from[t]));
    // (beside it, not that way: nothing of it is past the near edge)
    if (aside > 0 && ahead < Math.abs(mid(r, q, t) - mid(from, q, t)) * 0.35) continue;
    const score = gap + aside * 2.5 + ahead * 0.1 + Math.abs(mid(r, q, t) - mid(from, q, t)) * 0.2;
    if (score < least) { least = score; best = r; }
  }
  return best;
}
/** The thing nearest a place. */
export function nearestTo(at, things) {
  let best = null, least = Infinity;
  for (const r of things) { const d = Math.hypot(r.x + r.w / 2 - at.x - at.w / 2, r.y + r.h / 2 - at.y - at.h / 2); if (d < least) { least = d; best = r; } }
  return best;
}

// -------------------------------------------------------------------- drawing
function rounded(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }

/** The frame round the chosen thing. */
export function drawFrame(ctx, r) {
  const glow = 0.86 + 0.14 * Math.sin(performance.now() / 190), x = r.x - 2.5, y = r.y - 2.5, w = r.w + 5, h = r.h + 5;
  ctx.save();
  ctx.lineJoin = 'round';
  rounded(ctx, x, y, w, h, 4); ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(20, 24, 40, 0.85)'; ctx.stroke();
  ctx.globalAlpha *= glow; ctx.lineWidth = 2.5; ctx.strokeStyle = '#ffc21a'; ctx.stroke();
  ctx.restore();
}

/** A button's picture, r large from its middle (a shoulder button is wider). Gives how wide it is. */
export const glyphWidth = (ctx, family, b) => { if (b < 4) return 15; ctx.font = 'bold 9px Arial, sans-serif'; return Math.max(18, Math.ceil(ctx.measureText(NAMES[family][b] || PLAIN[b] || '').width) + 8); };
/** Names that aren't a button's own: the D-pad's arrows. */
const PLAIN = { 20: '\u25c4 \u25ba', 21: 'L1 R1', 22: '?' };
export function drawGlyph(ctx, family, b, x, y) {
  const w = glyphWidth(ctx, family, b), cx = x + w / 2, cy = y + 7.5;
  ctx.save();
  ctx.fillStyle = '#2b3145'; ctx.strokeStyle = '#6a7391'; ctx.lineWidth = 1;
  if (b < 4) { ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); } else rounded(ctx, x + 0.5, y + 1.5, w - 1, 12, 3);
  ctx.fill(); ctx.stroke();
  if (b < 4 && family === 'ps') {
    ctx.strokeStyle = COLOURS.ps[b]; ctx.lineWidth = 1.6; ctx.beginPath();
    if (b === 0) { ctx.moveTo(cx - 3, cy - 3); ctx.lineTo(cx + 3, cy + 3); ctx.moveTo(cx + 3, cy - 3); ctx.lineTo(cx - 3, cy + 3); }
    else if (b === 1) ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
    else if (b === 2) ctx.rect(cx - 3, cy - 3, 6, 6);
    else { ctx.moveTo(cx, cy - 3.8); ctx.lineTo(cx + 3.7, cy + 2.6); ctx.lineTo(cx - 3.7, cy + 2.6); ctx.closePath(); }
    ctx.stroke();
  } else uiText(ctx, NAMES[family][b] || (b === 21 && family !== 'ps' ? `${NAMES[family][4]} ${NAMES[family][5]}` : PLAIN[b]), cx, cy + 3.5, { color: COLOURS[family][b] || '#e8ebf2', size: b < 4 ? 10 : 9, bold: true, align: 'center', base: 'alphabetic' });
  ctx.restore();
  return w;
}

/**
 * The little box beside the chosen thing that says what each button does with it: hints are [button, words]. It stands to
 * the left of it (its own tooltip opens to the lower right), else over it, always inside the view.
 */
export function drawHints(ctx, family, hints, r, viewW, viewH) {
  if (!hints?.length) return;
  ctx.save();
  const size = 11, row = 18, pad = 6;
  const wide = hints.map(([b, words]) => { const g = glyphWidth(ctx, family, b); ctx.font = `${size}px Arial, sans-serif`; return g + 5 + ctx.measureText(words).width; });
  const w = Math.ceil(Math.max(...wide)) + pad * 2, h = hints.length * row + pad * 2 - 3;
  let x = Math.round(r.x - w - 8), y = Math.round(r.y + r.h / 2 - h / 2);
  if (x < 2) { x = Math.round(r.x); y = Math.round(r.y - h - 8); if (y < 2) { x = Math.round(r.x + r.w + 8); y = Math.round(r.y); } }
  x = Math.max(2, Math.min(viewW - w - 2, x)); y = Math.max(2, Math.min(viewH - h - 2, y));
  rounded(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 5);
  ctx.fillStyle = 'rgba(17, 22, 38, 0.93)'; ctx.fill(); ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 1; ctx.stroke();
  hints.forEach(([b, words], i) => {
    const gy = y + pad + i * row, g = drawGlyph(ctx, family, b, x + pad, gy);
    uiText(ctx, words, x + pad + g + 5, gy + 11.5, { color: '#fff', size, base: 'alphabetic' });
  });
  ctx.restore();
}

// -------------------------------------------------------------------- the page's own boxes
/** The page's own question boxes (ui/kit/dom.js): the D-pad goes round their buttons. False when none is up. */
export function pageBox(pad, keys) {
  const box = [...document.querySelectorAll('.modal-overlay')].pop();
  if (!box) return false;
  const all = [...box.querySelectorAll('button, input, select')], at = all.indexOf(document.activeElement);
  if (pad.go && all.length) { const n = all[(Math.max(0, at) + (at < 0 ? 0 : pad.go === 'left' || pad.go === 'up' ? -1 : 1) + all.length) % all.length]; n.focus(); n.classList.add('pad-on'); for (const o of all) if (o !== n) o.classList.remove('pad-on'); }
  const on = all[Math.max(0, at)];
  if (pad.pressed.has(PAD.CROSS) && on) { if (on instanceof HTMLInputElement) keys.open(on, pad.family); else on.click(); }
  else if (pad.pressed.has(PAD.CIRCLE)) { const b = all.filter((n) => n instanceof HTMLButtonElement); (b.find((n) => /cancel|no|close/i.test(n.textContent)) || b[b.length - 1])?.click(); }
  return true;
}
