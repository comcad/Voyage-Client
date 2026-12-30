/**
 * Hair, faces, skins and expressions made in Voyage-Editor (a Voyage matter): their numbers, what is shown for one
 * that isn't there (any more), and the pictures an expression of its own brings.
 *
 *   hair 35000-39999 (the last digit is the colour), faces 22050-29999 ending in 50-99 (the hundreds are the eyes'
 *   colour), skins 20-99; expressions are items 5160020-5160099, whose emotion number is 8 + the last two digits like
 *   the game's; coupons are items 5155000-5159999.
 *
 * The game's own expressions are in each face's file. What Voyage-Editor changes of them is in one file of the customs
 * folder, laid over a face as it is loaded: for every face, for some, or only the times.
 */
import { pad, isCanvas } from '../data/assets.js';
import { config } from '../app/config.js';

export const isOwnHair = (id) => id >= 35000 && id < 40000;
export const isOwnFace = (id) => id >= 22050 && id < 30000 && id % 100 >= 50;
export const isOwnSkin = (id) => id >= 20 && id <= 99;
export const isOwnCoupon = (id) => id >= 5155000 && id <= 5159999;

/** The game's first hair, face and skin for a gender: what someone is drawn with whose own is taken out of the game. */
export const plainHair = (gender) => (gender === 1 ? 31000 : 30030);
export const plainFace = (gender) => (gender === 1 ? 21000 : 20000);

/** The item behind an emotion number past the game's own, or 0. */
export const ownEmoteItem = (n) => (n >= 28 && n <= 107 ? 5159992 + n : 0);
/** What such an expression is called in a face that has pictures of its own for it. */
export const ownEmoteName = (n) => (ownEmoteItem(n) ? `own${ownEmoteItem(n)}` : undefined);

let read = null;
const kept = new Map();   // emotion number -> its frames, once they can be drawn (null: there is none)
/** Where expressions are read from (the game's assets). */
export function ownLooksFrom(assets) { read = assets; }
/** An item of the Cash tab as its file has it. */
const cashItem = async (id) => (await read?.json(`Item/Cash/${pad(Math.floor(id / 10000), 4)}.img`))?.[pad(id, 8)] || null;
/** The frames ({ 0: { face, delay }, ... }) an expression of the customs folder shows on every face, its pictures in. */
export async function ownEmoteFrames(n) {
  const id = ownEmoteItem(n);
  if (!id || !read) return null;
  if (!kept.has(n)) {
    const node = (await cashItem(id))?.own?.face || null;
    if (!node) return null;
    await read.preload(Object.values(node).flatMap((f) => Object.values(f || {})).filter(isCanvas));
    kept.set(n, node);
  }
  return kept.get(n);
}
/**
 * What a coupon of the customs folder gives a character of this gender, for trying it on: { hair, face, skin }, each
 * in the colour they have now when it comes in that, else in its first.
 */
export async function couponGives(id, { hair, face, gender }) {
  const gives = isOwnCoupon(id) ? (await cashItem(id))?.own?.style?.gives : null, out = {};
  for (const o of Object.values(gives || {})) {
    const ids = Object.values(o?.ids || {}).map(Number).filter(Boolean);
    if (!ids.length || ((o.gender === 0 || o.gender === 1) && o.gender !== gender)) continue;
    const k = isOwnHair(ids[0]) ? 'hair' : isOwnFace(ids[0]) ? 'face' : isOwnSkin(ids[0]) ? 'skin' : null;
    if (!k || out[k]) continue;
    const colour = k === 'hair' ? (x) => x % 10 : (x) => Math.floor(x / 100) % 10, now = k === 'hair' ? hair : face;
    out[k] = (k !== 'skin' && ids.find((x) => colour(x) === colour(now))) || ids[0];
  }
  return Object.keys(out).length ? out : null;
}

const CHANGED = 'Item/CustomExpressions.img';
/** Which version of them the customs folder has (undefined: none). */
export const changedVersion = () => config.custom?.[CHANGED];
/** The game's expressions as changed in the editor: { smile: { who, faces, face }, ... }, or null when none is. */
export const changedExpressions = (assets) => (changedVersion() ? assets.json(CHANGED).catch(() => null) : null);
/**
 * A face with the changed expressions in it (itself when none is for it). who: 'all' (every face shows these pictures),
 * 'faces' (the ones listed, in any eye colour) or 'times' (each keeps its own pictures, the frames' times are these). A
 * face made in the editor keeps what it has of its own.
 */
export function withChanged(face, id, changed) {
  if (!face || !changed) return face;
  const own = isOwnFace(id), first = id - (Math.floor(id / 100) % 10) * 100;
  let out = face;
  for (const [name, c] of Object.entries(changed)) {
    if (!c?.face || (own && face[name])) continue;
    if (c.who === 'faces' && !Object.values(c.faces || {}).some((n) => Number(n) === first)) continue;
    let node = c.face;
    if (c.who === 'times') {
      if (!face[name]) continue;
      node = { ...face[name] };
      if (c.face.delay !== undefined) node.delay = c.face.delay;
      for (const f of Object.keys(node)) if (/^\d+$/.test(f) && c.face[f]?.delay !== undefined) node[f] = { ...node[f], delay: c.face[f].delay };
    }
    if (out === face) out = { ...face };
    out[name] = node;
  }
  return out;
}
