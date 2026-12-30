/**
 * Hit numbers made in Voyage-Editor (a Voyage matter): sets of digits a character's hits show in place of the game's.
 * Each is an item of the Cash tab, 5600000 to 5600999, with its pictures in its own node:
 *   own/numbers/NoRed1, NoRed0    a hit: its first digit, and the rest (NoRed0/Miss: a miss)
 *   own/numbers/NoCri1, NoCri0    a critical, the same (NoCri1/effect: what is behind it)
 *   own/numbers/gap               px more (or fewer) between two digits
 * named as in Effect/BasicEff.img, whose own stand in for what a set hasn't. Changes to the game's own are in one file
 * of the customs folder, laid over BasicEff's as it is loaded; without it nothing is asked for.
 */
import { pad, isCanvas } from '../data/assets.js';
import { config } from '../app/config.js';

const CHANGED = 'Item/CustomHitNumbers.img';
export const NUMBER_ROWS = ['NoRed1', 'NoRed0', 'NoCri1', 'NoCri0', 'NoViolet1', 'NoViolet0', 'NoBlue1', 'NoBlue0'];
export const isHitNumbers = (id) => id >= 5600000 && id <= 5600999;
/** The sets a character has, [slot, item] each, and the one that is on (null: the game's numbers). */
export const hitSetsOf = (g) => Object.entries(g.inventory?.[5] || {}).filter(([, it]) => it && isHitNumbers(it.id));
export function wornHits(g) { const id = g.player?.hitNumbers; return (id && hitSetsOf(g).find(([, it]) => it.id === id)) || null; }
/** What a tab of the bag shows: all that is in it but the set that is on, which is in the Equipment window (the server keeps it in its slot). */
export function bagOf(g, tab) {
  const inv = g.inventory?.[tab] || {}, on = tab === 5 && wornHits(g);
  if (!on) return inv;
  const { [on[0]]: worn, ...rest } = inv;
  return rest;
}
/** Puts a set on (another that is on comes off), or takes the one that is on off: the server does either when it is used. */
export function wearHits(g, slot, it, on = true) { if (it && (g.player?.hitNumbers === it.id) !== on) g.useInventoryItem(5, slot, it); }
/** Which version of the changes to the game's own the customs folder has (undefined: none). */
export const numbersVersion = () => config.custom?.[CHANGED];
export const changedNumbers = (assets) => (numbersVersion() ? assets.json(CHANGED).catch(() => null) : null);

const picturesOf = (set) => NUMBER_ROWS.flatMap((k) => Object.values(set?.[k] || {})).filter(isCanvas);
/** The rows of `base` with a set's own pictures in them. */
export function withNumbers(base, set) {
  if (!set) return base;
  const out = { ...base, gap: Number(set.gap) || 0 };
  for (const k of NUMBER_ROWS) if (set[k]) out[k] = { ...base[k], ...set[k] };
  return out;
}
/** An item's set, once its pictures can be drawn; null when it has none. */
export async function loadNumbers(assets, id) {
  if (!isHitNumbers(id)) return null;
  const set = (await assets.json(`Item/Cash/${pad(Math.floor(id / 10000), 4)}.img`))?.[pad(id, 8)]?.own?.numbers;
  if (!set) return null;
  await assets.preload(picturesOf(set));
  return set;
}
