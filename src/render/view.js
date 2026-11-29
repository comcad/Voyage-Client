import { settings } from '../app/settings.js';
import { IS_TOUCH_DEVICE } from '../app/touchdevice.js';

/** The game's screen size in game pixels, set by the System Option SCREEN SIZE (800x600 by default). */
export const RESOLUTIONS = [[800, 600], [1024, 768], [1280, 720], [1280, 960], [1366, 768], [1600, 900], [1920, 1080]];
export const BASE_W = 800, BASE_H = 600;
export let VIEW_W = BASE_W, VIEW_H = BASE_H;
/**
 * System Option UI SIZE: the interface (status bar, windows, notices) is drawn UI_SCALE times larger, laid out on a
 * UI_W x UI_H screen. It goes up in 10% steps and never past the size that leaves that screen 800x600 or bigger;
 * on a touch device fitted to its screen (FIT TO SCREEN), 800x400 (a phone's screen is small, so its buttons need to
 * be bigger to tap; a window taller than that is dragged up to reach its bottom).
 */
export let UI_SCALE = 1, UI_W = BASE_W, UI_H = BASE_H;
/**
 * A screen that is 800x600 and nothing else (the Cash Shop): while it is up, the interface is drawn as large as lets
 * all of it fit the window, whatever UI SIZE says (as the login screens are); UI SIZE comes back after.
 */
let wholeScreen = false;
export function setWholeScreen(on) { wholeScreen = !!on; }
/** Canvas pixels per game pixel, a whole number (see Game.fitBacking); moving things are drawn on that finer grid. */
export let PIXEL_SCALE = 1;
export function setPixelScale(k) { PIXEL_SCALE = k; }
/** A world position on the canvas's own pixel grid: whole game pixels at scale 1, finer above it. */
export const snapPx = (v) => Math.round(v * PIXEL_SCALE) / PIXEL_SCALE;

export const resolutionName = ([w, h]) => `${w} x ${h}`;
export function resolutionIndex() {
  const i = RESOLUTIONS.findIndex(([w, h]) => `${w}x${h}` === settings.resolution);
  return i < 0 ? 0 : i;
}
const PHONE_UI_H = 400;
const windowSize = () => [innerWidth || BASE_W, globalThis.visualViewport?.height || innerHeight || BASE_H];
/** A window taller than it is wide (a phone held upright). */
const portrait = () => { const [w, h] = windowSize(); return h > w; };
/**
 * FIT TO SCREEN: in a wide window the game takes the window's own size in game pixels (nothing stretched), made just
 * big enough to be 800x600 or more at the same shape (a phone's 852x393 is 1301x600). In a tall one (a phone held
 * upright) it stays 800x600, 4:3 across the screen with bars above and below.
 */
export function fitSize() {
  if (portrait()) return [BASE_W, BASE_H];
  const [w, h] = windowSize();
  const k = Math.max(1, BASE_W / w, BASE_H / h);
  return [Math.round(w * k), Math.round(h * k)];
}
/** The largest UI SIZE the screen size allows. */
export const maxUiScale = () => {
  const minH = settings.fit && IS_TOUCH_DEVICE ? PHONE_UI_H : BASE_H;
  return Math.max(1, Math.floor(Math.min(VIEW_W / BASE_W, VIEW_H / minH) * 10 + 1e-9) / 10);
};

/** Sizes the view to the chosen resolution; the page keeps the canvas at that shape, fitted to the window. */
export function applyResolution() {
  [VIEW_W, VIEW_H] = settings.fit ? fitSize() : RESOLUTIONS[resolutionIndex()];
  UI_SCALE = Math.min(maxUiScale(), Math.max(1, Math.round((Number(settings.uiScale) || 1) * 10) / 10));
  if (wholeScreen) UI_SCALE = Math.max(1, Math.min(VIEW_W / BASE_W, VIEW_H / BASE_H));
  UI_W = VIEW_W / UI_SCALE; UI_H = VIEW_H / UI_SCALE;
  document.documentElement.style.setProperty('--view-ar', String(VIEW_W / VIEW_H));
  document.body?.classList.toggle('fit-screen', !!settings.fit && !portrait());   // System Option FIT TO SCREEN (4:3 upright)
}
applyResolution();
// a phone turned (or its browser bars coming or going) before the game is up - the login screen, held upright first:
// the view takes its new shape then too. Every resize, a frame later: a phone tells of its turn before its new size
// is known (the game, once up, follows every resize itself and takes the shape as it starts)
let reshaping = 0;
const reshape = () => { if (!reshaping) reshaping = requestAnimationFrame(() => { reshaping = 0; applyResolution(); }); };
addEventListener('resize', reshape);
globalThis.visualViewport?.addEventListener('resize', reshape);
globalThis.matchMedia?.('(orientation: portrait)').addEventListener?.('change', reshape);

/**
 * At a fractional zoom (a high-density screen draws the 800x600 game at, say, 1.6x) pieces that meet in game
 * pixels meet on fractional screen pixels, and the browser softens each image's edge there: faint lines between
 * floor tiles and background pieces that shimmer as the camera moves. So every unrotated image is drawn with its
 * edges rounded to whole screen pixels; two pieces that touch round to the same edge and close up.
 *
 * Most images already land on whole screen pixels (the canvas is a whole number of pixels to a game pixel, and tiles,
 * characters and tags are placed on its grid): those are drawn as they are, with one call. Only the rest are
 * rounded, which takes a save, a transform and a restore round the draw.
 *
 * The transform is always the context's own, read from it: once, and again only after something that can change it
 * (restore / translate / scale / rotate / transform / setTransform / resetTransform, which pass through here just to
 * say so; a resized canvas says so through resync). Working it out here instead went wrong at scales that aren't
 * whole numbers: the interface was drawn out of place every so often.
 */
export function snapToPixels(ctx) {
  if (ctx.snapsToPixels) return ctx;   // (a Game made again on the same canvas)
  ctx.snapsToPixels = true;
  const N = {};
  for (const k of ['drawImage', 'save', 'restore', 'translate', 'scale', 'rotate', 'transform', 'setTransform', 'resetTransform', 'getTransform']) N[k] = ctx[k].bind(ctx);
  let a = 1, b = 0, c = 0, d = 1, e = 0, f = 0, stale = true;
  const read = () => { const m = N.getTransform(); a = m.a; b = m.b; c = m.c; d = m.d; e = m.e; f = m.f; stale = false; };
  /** The canvas was resized (its context starts over), or anything else changed the transform unseen. */
  ctx.resync = () => { stale = true; };
  ctx.restore = () => { stale = true; N.restore(); };
  ctx.translate = (x, y) => { stale = true; N.translate(x, y); };
  ctx.scale = (x, y) => { stale = true; N.scale(x, y); };
  ctx.rotate = (r) => { stale = true; N.rotate(r); };
  ctx.transform = (a2, b2, c2, d2, e2, f2) => { stale = true; N.transform(a2, b2, c2, d2, e2, f2); };
  ctx.setTransform = (...v) => { stale = true; N.setTransform(...v); };
  ctx.resetTransform = () => { stale = true; N.resetTransform(); };
  if (typeof ctx.reset === 'function') { const reset = ctx.reset.bind(ctx); ctx.reset = () => { stale = true; reset(); }; }
  const whole = (v) => Math.abs(v - Math.round(v)) < 1e-6;
  ctx.drawImage = function (img, p1, p2, p3, p4, p5, p6, p7, p8) {
    const n = arguments.length;
    if (stale) read();
    // turned, or one to one on whole pixels: as it is
    if (b || c || (a === 1 && d === 1 && e === Math.round(e) && f === Math.round(f))) {
      return n === 3 ? N.drawImage(img, p1, p2) : n === 5 ? N.drawImage(img, p1, p2, p3, p4) : N.drawImage(img, p1, p2, p3, p4, p5, p6, p7, p8);
    }
    let sx = 0, sy = 0, sw = img.width, sh = img.height, dx, dy, dw, dh;
    if (n === 3) { dx = p1; dy = p2; dw = sw; dh = sh; }
    else if (n === 5) { dx = p1; dy = p2; dw = p3; dh = p4; }
    else { sx = p1; sy = p2; sw = p3; sh = p4; dx = p5; dy = p6; dw = p7; dh = p8; }
    // the rectangle's corners on screen
    const fx0 = a * dx + e, fx1 = a * (dx + dw) + e, fy0 = d * dy + f, fy1 = d * (dy + dh) + f;
    if (whole(fx0) && whole(fx1) && whole(fy0) && whole(fy1)) {   // already on whole pixels
      return n === 3 ? N.drawImage(img, p1, p2) : n === 5 ? N.drawImage(img, p1, p2, p3, p4) : N.drawImage(img, p1, p2, p3, p4, p5, p6, p7, p8);
    }
    // rounded; a mirrored draw (negative scale) just swaps the ends
    let x0 = Math.round(fx0), x1 = Math.round(fx1), y0 = Math.round(fy0), y1 = Math.round(fy1);
    N.save();
    N.setTransform(Math.sign(a) || 1, 0, 0, Math.sign(d) || 1, 0, 0);
    if (a < 0) { x0 = -x0; x1 = -x1; }
    if (d < 0) { y0 = -y0; y1 = -y1; }
    N.drawImage(img, sx, sy, sw, sh, x0, y0, x1 - x0, y1 - y0);
    N.restore();   // (the context's own: the transform is back as it was read)
  };
  return ctx;
}
