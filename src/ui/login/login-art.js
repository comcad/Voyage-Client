/**
 * What a login screen of your own is drawn as: its background, its pictures and its texts (all but a background are placed on the
 * screen as it is sized, see viewOf). Voyage-Editor shows them by the same code (its src/editor/loginart.js): keep the two the same.
 *
 * A screen: { back: a picture, fit, colour, scenery: false (none of the game's signs), sky: false (none of its sky),
 * pictures: { 0: { frames: { 0: a picture with its delay... } or text, x, y (its top left corner), size (percent), see
 * (0 to 1), flip, hide, at: 'sky' (behind the signs), 'back' (behind the buttons, when left out) or 'front', drift: [right, down] in pixels a second, bob:
 * [pixels, seconds], link } }, boxes: { id: [right, down]... } } (the boxes: the title's sign with all that is on it, id, pw and check on it; a
 * new character's name board with all that is on it, looks its other board, name the box to type in, who the character).
 */
export const W = 800, H = 600;
/**
 * The screen a login is drawn on: { w, h, z, ox, oy, plain }. It is 800x600 unless it has a `size` ([across, down]) of
 * its own; its signs, buttons and boards are then `zoom` percent of their size, in the middle (from ox, oy), what is
 * on the left border stays at the left, and the game's sky and frame fill all of it.
 */
export function viewOf(t) {
  const [w, h] = Array.isArray(t?.size) && t.size.length === 2 && t.size.every((v) => v >= 480 && v <= 3840) ? t.size : [W, H], z = Math.max(0.5, Math.min(5, (t?.zoom || 100) / 100));
  return { w, h, z, ox: Math.round((w - W * z) / 2), oy: Math.round((h - H * z) / 2), plain: w === W && h === H && z === 1 };
}
const PLAIN = viewOf(null);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const inOrder = (o) => Object.keys(o || {}).sort((a, b) => a - b);
/** The steps of the login, by how far down the scene the camera is on each. */
export const STEP_AT = { title: 0, world: -600, char: -1200, race: -1800, knight: -2400, explorer: -3000, aran: -3600 };
/** A step's screen with what is for every screen (and, making a character, for all three kinds) under it; null: nothing. */
export function screenOf(screens, step) {
  const names = ['all', ...(step === 'knight' || step === 'explorer' || step === 'aran' ? ['create'] : []), step].filter((k) => isObj(screens?.[k])), parts = names.map((k) => screens[k]);
  if (!parts.length) return null;
  const out = { pictures: [], boxes: {} };
  for (const [i, p] of parts.entries()) {
    // (a background or a colour for this screen goes in place of the one for every screen, whichever that is)
    if (p.back || p.colour) { delete out.back; delete out.fit; delete out.colour; }
    for (const k of ['back', 'fit', 'colour', 'scenery', 'sky']) if (p[k] !== undefined) out[k] = p[k];
    for (const k of inOrder(p.pictures)) if (isObj(p.pictures[k])) out.pictures.push({ ...p.pictures[k], id: `${names[i]}:${k}` });   // (which it is, for the order of the layers)
    Object.assign(out.boxes, p.boxes);
  }
  return out;
}
/** Whether the game's own sky is behind a screen. */
export const hasSky = (s) => !s || (!s.back && !s.colour && s.sky !== false);
export const hasScenery = (s) => !s || s.scenery !== false;

/** Draws a picture over a box by `fit`: cover (when left out), stretch, whole or tile. */
export function drawFit(ctx, img, fit, w = W, h = H) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (fit === 'tile') { for (let y = 0; y < h; y += ih) for (let x = 0; x < w; x += iw) ctx.drawImage(img, x, y); return; }
  const k = fit === 'whole' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih), dw = fit === 'stretch' ? w : iw * k, dh = fit === 'stretch' ? h : ih * k;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = dw !== iw || dh !== ih;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  ctx.imageSmoothingEnabled = smooth;
}
/** The frame of an item that shows at `t` ms. */
export function frameOf(item, t) {
  const f = inOrder(item.frames).map((k) => item.frames[k]).filter((x) => x?._canvas);
  if (f.length < 2) return f[0] || null;
  let at = t % f.reduce((n, x) => n + (x.delay || 100), 0);
  for (const x of f) { at -= x.delay || 100; if (at < 0) return x; }
  return f[0];
}
const fontOf = (item) => `${item.bold ? 'bold ' : ''}${item.font || 14}px "${item.face || 'Arial'}", Arial, sans-serif`;
/** Where an item is at `t` ms: { x, y, w, h }. */
export function boxOf(ctx, item, t, V = PLAIN) {
  const k = (item.size || 100) / 100;
  let w = 0, h = 0, x = item.x || 0, y = item.y || 0;
  if (typeof item.text === 'string' && item.text) {
    ctx.save(); ctx.font = fontOf(item);
    const lines = item.text.split('\n');
    w = Math.max(1, ...lines.map((l) => ctx.measureText(l).width)) * k; h = lines.length * (item.font || 14) * 1.25 * k;
    ctx.restore();
  } else { const f = frameOf(item, t); if (!f) return null; w = f._w * k; h = f._h * k; }
  // one that drifts comes in again at the other side
  const round = (v, by, size, all) => { if (!by) return v; const span = all + size, p = (v + size + by * t / 1000) % span; return (p < 0 ? p + span : p) - size; };
  if (Array.isArray(item.drift)) { x = round(x, item.drift[0], w, V.w); y = round(y, item.drift[1], h, V.h); }
  if (Array.isArray(item.bob) && item.bob[1] > 0) y += Math.sin(t / 1000 / item.bob[1] * 2 * Math.PI) * item.bob[0];
  return { x: Math.round(x), y: Math.round(y), w, h };
}
/** Draws one of a screen's own pictures or texts; `image(frame)` gives a picture, or null while it comes in. */
export function drawItem(ctx, item, t, image, V = PLAIN) {
  const b = boxOf(ctx, item, t, V), k = (item.size || 100) / 100;
  if (!b || item.hide) return;
  ctx.save();
  ctx.globalAlpha *= item.see ?? 1;
  ctx.translate(b.x, b.y);
  if (typeof item.text === 'string' && item.text) {
    ctx.scale(k, k); ctx.font = fontOf(item); ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
    item.text.split('\n').forEach((line, i) => {
      const y = i * (item.font || 14) * 1.25;
      if (item.edge) { ctx.lineWidth = Math.max(2, (item.font || 14) / 6); ctx.strokeStyle = item.edge; ctx.strokeText(line, 0, y); }
      ctx.fillStyle = item.ink || '#ffffff'; ctx.fillText(line, 0, y);
    });
  } else {
    const img = image(frameOf(item, t));
    if (img) { if (item.flip) { ctx.translate(b.w, 0); ctx.scale(-1, 1); } ctx.imageSmoothingEnabled = k !== 1 && k !== 2 && k !== 3; ctx.drawImage(img, 0, 0, b.w, b.h); }
  }
  ctx.restore();
}
/** What is behind everything of a screen: its colour and its background. */
export function drawBehind(ctx, s, image, V = PLAIN) {
  if (s.colour) { ctx.fillStyle = s.colour; ctx.fillRect(0, 0, V.w, V.h); }
  const img = s.back && image(s.back);
  if (img) drawFit(ctx, img, s.fit, V.w, V.h);
}
export const layerOf = (i) => (i.at === 'front' || i.at === 'sky' ? i.at : 'back');
export const drawItems = (ctx, s, layer, t, image, V = PLAIN, each = (i, draw) => draw()) => { for (const i of s.pictures) if (layerOf(i) === layer) each(i, () => drawItem(ctx, i, t, image, V)); };
/** Whether anything of a screen moves by itself. */
export const moves = (s) => !!s && s.pictures.some((i) => i.drift || i.bob || Object.keys(i.frames || {}).length > 1);
