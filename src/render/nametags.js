/**
 * Name tags: the plain tag under a character, NPC or monster, and the art tags (medals, guild names) some carry.
 */
import { snapPx, PIXEL_SCALE } from './view.js';

export const TAG_FONT = '12px Arial';
const argb = (clr) => `#${((Number(clr) >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;

/**
 * A plain tag centred on x with its top at y: a dark box (1px cut corners), the text 2px in. icon: room left of the box
 * for an icon; white: the White Label Ring look. Returns the whole tag's left and height.
 */
export function nameTag(ctx, text, x, y, color = '#fff', { icon = 0, white = false } = {}) {
  x = snapPx(x); y = snapPx(y);   // on the canvas's grid, as the character it hangs under
  const t = tagSprite(String(text), color, white), left = x - Math.floor((t.w + icon) / 2), bx = left + icon;
  ctx.drawImage(t.c, bx, y, t.w, t.h);
  return { left, h: t.h };
}
/**
 * A name tag drawn once into a canvas of its own at the canvas's density, then copied: a crowd's names drawn afresh
 * each frame (the font, a measure, the box and the text for every one) were most of the text the game drew. The
 * oldest go once 1500 are kept.
 */
const tagSprites = new Map();
/** For /fps copy: how many name tags are kept as images. */
export function tagStats() { return { n: tagSprites.size + artSprites.size }; }
let tagMeasure = null;
function tagSprite(text, color, white) {
  const S = PIXEL_SCALE, key = `${S}|${white ? 1 : 0}|${color}|${text}`;
  let t = tagSprites.get(key);
  if (t) return t;
  const font = white ? `bold ${TAG_FONT}` : TAG_FONT;
  tagMeasure ??= document.createElement('canvas').getContext('2d');
  tagMeasure.font = font;
  const w = Math.ceil(tagMeasure.measureText(text).width) + 5, h = 16;
  const c = document.createElement('canvas');
  c.width = w * S; c.height = h * S;
  const o = c.getContext('2d');
  o.scale(S, S);
  if (white) {
    o.fillStyle = '#2c80ad';
    o.fillRect(0, 0, w, 1); o.fillRect(0, h - 1, w, 1); o.fillRect(0, 1, 1, h - 2); o.fillRect(w - 1, 1, 1, h - 2);
    o.fillStyle = 'rgba(255,255,255,0.698)';
    o.fillRect(1, 1, w - 2, h - 2);
  } else {
    o.fillStyle = 'rgba(0,0,0,0.627)';
    o.fillRect(1, 0, w - 2, 1); o.fillRect(0, 1, w, h - 2); o.fillRect(1, h - 1, w - 2, 1);
  }
  o.font = font; o.fillStyle = white ? '#000' : color;
  o.textAlign = 'left'; o.textBaseline = 'alphabetic';
  o.fillText(text, 2, 11);
  t = { c, w, h };
  if (tagSprites.size >= 1500) tagSprites.delete(tagSprites.keys().next().value);
  tagSprites.set(key, t);
  return t;
}

/**
 * A tag from UI/NameTag.img art (w, c tiled under the text, e, text in clr) centred on x with its top at y.
 * Returns its height, 0 while its art is loading, -1 when there is no art.
 */
export function artTag(ctx, assets, N, text, x, y, font = TAG_FONT) {
  // (on the canvas's grid, as the character it hangs under)
  if (!N?.w || !N?.c || !N?.e) return -1;
  const w = assets.image(N.w), c = assets.image(N.c), e = assets.image(N.e);
  if (!w || !c || !e) return 0;
  x = snapPx(x); y = snapPx(y);
  // drawn once into a canvas of its own at the canvas's density and copied, as a plain name tag is (tagSprite)
  const S = PIXEL_SCALE, key = `${S}|${(N._tid ??= ++artIds)}|${font}|${text}`;
  let t = artSprites.get(key);
  if (!t) {
    tagMeasure ??= document.createElement('canvas').getContext('2d');
    tagMeasure.font = font;
    const tw = Math.ceil(tagMeasure.measureText(text).width), mid = Math.max(1, Math.ceil(tw / c.width)) * c.width;
    const ox = (n, d) => n.origin?.[0] ?? d, oy = (n) => n.origin?.[1] ?? 0, wo = ox(N.w, w.width);
    const cy = Math.max(oy(N.w), oy(N.c), oy(N.e));
    const h = cy + Math.max(w.height - oy(N.w), c.height - oy(N.c), e.height - oy(N.e));
    const span = wo + mid + e.width - ox(N.e, 0), W = Math.max(w.width, span);   // span: what is centred on x
    const cv = document.createElement('canvas');
    cv.width = W * S; cv.height = h * S;
    const o = cv.getContext('2d');
    o.scale(S, S); o.imageSmoothingEnabled = false;   // as the game's canvas draws
    o.drawImage(w, 0, cy - oy(N.w));
    for (let k = 0; k < mid; k += c.width) o.drawImage(c, wo + k, cy - oy(N.c));
    o.drawImage(e, wo + mid - ox(N.e, 0), cy - oy(N.e));
    o.font = font; o.fillStyle = argb(N.clr);
    o.textAlign = 'left'; o.textBaseline = 'alphabetic';
    o.fillText(text, wo + Math.floor((mid - tw) / 2), cy - 2 + 11);
    t = { c: cv, W, h, span };
    if (artSprites.size >= 600) artSprites.delete(artSprites.keys().next().value);
    artSprites.set(key, t);
  }
  ctx.drawImage(t.c, x - Math.floor(t.span / 2), y, t.W, t.h);
  return t.h;
}
const artSprites = new Map();
let artIds = 0;
