/**
 * Which stacks stay when they run out, to be filled again at a shop: throwing stars and bullets, unless the item itself
 * says otherwise (info/rechargeable: 1 or 0, set in the editor; arrows can have it too). Such a stack is never split nor
 * put together with another. The game server goes by the same.
 */
const kindOf = (id) => Math.floor(id / 10000), said = new Map();
let read = null;

/** Whether packets write it the way of stars and bullets: this goes by its number alone, whatever the item says. */
export const hasRechargeBlock = (id) => kindOf(id) === 207 || kindOf(id) === 233;
export const isRechargeable = (id) => said.get(id) ?? hasRechargeBlock(id);
/** What each one costs to fill up, as the game server counts it (in 1/32 of a meso). */
export const unitPrice = (info) => Math.round((Number(info?.unitPrice) || 0) * 32) / 32;

/** Reads what the arrows, stars and bullets say, once. */
export function readRecharge(assets) {
  read ??= Promise.all(['0206', '0207', '0233'].map(async (file) => {
    for (const [k, n] of Object.entries((await assets.json(`Item/Consume/${file}.img`)) || {})) if (n?.info?.rechargeable !== undefined) said.set(Number(k), Number(n.info.rechargeable) !== 0);
  })).catch(() => { read = null; });
  return read;
}
