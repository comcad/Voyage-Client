/**
 * What the Cash Shop has: Etc/Commodity.img and Etc/CashPackage.img, with the customs folder's changes laid over them.
 *
 * Etc/CustomCashShop.img (written by Voyage-Editor, there only when the shop was changed) is
 * { items: { <SN>: only the values that differ from the game's entry, or all of a new one } }. Beside an entry's own
 * values it can have:
 *   Category, CategorySub   the tab and sub-tab it is shown on, where its SN says another
 *   Order                   its place among those of the same Priority, in place of its ItemId
 *   Name, Package           a package's name, and its contents: { 0: SN, 1: SN ... }
 */
import { config } from '../app/config.js';

const FILE = 'Etc/CustomCashShop.img';

/** Every entry by its SN; one of its own Package has a list of SNs there. */
export async function commodities(assets) {
  const [game, own] = await Promise.all([assets.json('Etc/Commodity.img'), config.custom?.[FILE] ? assets.json(FILE) : null]);
  const out = new Map();
  for (const c of Object.values(game || {})) if (c?.SN) out.set(c.SN, { ...c });
  for (const [key, c] of Object.entries(own?.items || {})) {
    const SN = Number(key), was = out.get(SN);
    if (!SN || !c || typeof c !== 'object' || !(was || c.ItemId)) continue;
    const made = { Count: 1, ...was, ...c, SN };
    if (c.Package) made.Package = Object.keys(c.Package).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b).map((k) => c.Package[k]);
    out.set(SN, made);
  }
  return out;
}

/** The tab and sub-tab an entry is on: digits of its SN, unless it says another. */
export const tabOf = (c) => (c.Category !== undefined ? [c.Category, c.CategorySub] : [Math.floor(c.SN / 10000000) % 10, Math.floor(c.SN / 100000) % 100]);
/** The order on a tab: Priority (the highest first), then Order or the ItemId. */
export const inShopOrder = (x, y) => (y.Priority || 0) - (x.Priority || 0) || (x.Order ?? x.ItemId) - (y.Order ?? y.ItemId);
