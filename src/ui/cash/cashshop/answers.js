/**
 * The server's answers in the Cash Shop: your cash, stock, purchases and gifts arriving, the locker, coupons, errors.
 *
 * These are CashShopWin's own methods, kept in a class of their own by subject: cashshop.js copies them onto
 * CashShopWin, so `this` in them is the Cash Shop window.
 */
import { CashGachaponWin } from '../owl.js';
import { invType, itemName } from '../../../data/data.js';
import { sfx } from '../../../data/audio.js';
import { LOCKER, ERRORS } from './shared.js';
import { CsGiftNoteDialog } from './dialogs.js';

const UNKNOWN_ERROR = 'Due to an unknown error,\nthe request for Cash Shop has failed.';

export class CsAnswers {

  // ---------------------------------------------------------------- server events
  /**
   * The NX amounts (0x144), which end every request: the gift run's next recipient, the multi-buy's next item, then
   * (with neither still going) a wish-list gift waiting, and a wish bought or given coming off the list.
   */
  setCash(c) {
    this.cash = c;
    this.busy = false; clearTimeout(this.busyTimer);
    if (this.giftRun) this.nextGift();
    else if (this.multi) this.nextMulti();
    else if (this.queue.length) { this.sendBuy(this.queue.shift(), true); return; }
    this.cashKnown = true;
    this.maybeWishGift();
    if (this.giftRun || this.multi) return;
    if (this.wishAfterBuy) {   // bought from the wish list: it comes off the list
      const sn = this.wishAfterBuy; this.wishAfterBuy = null;
      if (this.wish.includes(sn)) this.sendWish(this.wish.filter((s) => s !== sn), true);
    }
  }
  async openSurprise(box) {
    if (this.gachapon) return;
    const w = (this.gachapon = new CashGachaponWin(this.mgr, this, box));
    await this.mgr.assets.preload(w.frames());
    this.mgr.show(w);
  }
  /** CASHSHOP_CASH_ITEM_GACHAPON_RESULT: the box's count, the item into the locker, then the window shows it. */
  surprise(e) {
    if (e.failed) { this.alert('Please check and see if you have exceeded\r\nthe number of cash items you can have.'); return; }
    const box = this.inv.find((c) => c.cashId === e.box);
    if (box) { box.quantity = e.left; if (e.left <= 0) this.inv = this.inv.filter((c) => c !== box); }
    this.inv.push(e.item);
    if (this.gachapon && e.won) this.gachapon.won(e.won.itemId, e.won.count, e.won.jackpot);
  }
  setInventory(items, storageSlots) { this.inv = items; if (storageSlots != null) this.storageSlots = storageSlots; }
  setWish(sns, reply) {
    this.wish = sns;
    if (reply && !this.wishRemoving) this.alert('The item has been added to the wish list.');
    this.wishRemoving = false;
  }
  name(id) { return itemName(this.mgr.assets, id); }
  bought(item) {
    this.inv.push(item);
    this.showLockerEnd();
    if (this.multi) { this.multi.got.push(item.itemId); return; }   // counted for the multi-buy's ending
    sfx.play('UI/BuyShopItem');
    this.alert('You have successfully made the purchase.');
  }
  /**
   * Gifts waiting for you (0x4D): each opens its thank-you note in turn; OK answers the sender (NOTE_ACTION 0) and
   * says so. Nothing goes into the locker here: that is the locker list's (0x4B) to bring.
   */
  async receivedGifts(gifts) {
    for (let i = 0; i < gifts.length; i++) {
      const g = gifts[i];
      const reply = await new Promise((done) => { const w = new CsGiftNoteDialog(this, g, done); this.mgr.assets.preload(w.frames()).then(() => this.mgr.show(w)); });
      if (reply === null) continue;
      this.g.net?.giftReply(g.from, reply, i, g.cashId);
      await this.alert('The note has successfully been sent');
    }
  }
  /** A gift was sent: during the gift window's run it is counted for the summary, otherwise it says so. */
  async giftSent(g) {
    const name = await this.name(g.itemId), run = this.giftRun;
    if (run) { run.sent.push(g.to); run.total += g.price; run.name = name; return; }
    sfx.play('UI/BuyShopItem');
    this.alert(`${g.count} [ ${name} ] \nwas sent to ${g.to}. \n${g.price} NX Prepaid \nwere spent in the process.`);
  }
  boughtPackage(items, bonus) {
    this.inv.push(...items);
    this.showLockerEnd();
    sfx.play('UI/BuyShopItem');
    this.alert(bonus ? `Purchase successful. ${bonus} You have received MaplePoints.` : 'You have successfully made the purchase.');
  }
  async ring(r) {
    this.inv.push(r.item);
    this.showLockerEnd();
    sfx.play('UI/BuyShopItem');
    this.alert(`You have given '${r.to}'\n ${r.count} [ ${await this.name(r.itemId)} ].`);
  }
  mesoBought() { sfx.play('UI/BuyShopItem'); this.alert('You have successfully made the purchase.'); }
  /**
   * A coupon used (0x59): its locker items in, then "You have received" with each item ("%d %s" on its own line; an
   * inventory item counted 0 is 1 but for Use, Set-up and Etc), "and" before the Maple Points and mesos given, and
   * "using the coupon.".
   */
  async coupon(c) {
    this.done();
    this.inv.push(...c.items);
    let text = '';
    for (const it of c.items) text += `\n${it.quantity ?? 1} ${await this.name(it.itemId)}`;
    for (const it of c.got) {
      const n = it.count || (![2, 3, 4].includes(Math.floor(it.itemId / 1000000)) ? 1 : 0);
      text += `\n${n} ${await this.name(it.itemId)}`;
    }
    const mp = c.maplePoints || 0, mesos = c.mesos || 0;
    if (text && mp + mesos !== 0) text += 'and \n';
    if (mp) { text += `${mp} MaplePoints`; if (mesos) text += 'and \n'; }
    if (mesos) text += `${mesos} mesos`;
    sfx.play('UI/BuyShopItem');
    this.alert(`You have received${text}\nusing the coupon.`);
  }
  /** A cash item deleted from the locker (CASHSHOP_OPERATION 0x6C, or 0x85 with the Maple Points it was worth). */
  deleted(cashId, mp) {
    this.inv = this.inv.filter((c) => String(c.cashId) !== String(cashId));
    if (mp === null || mp === undefined) { this.done(); this.alert('The cash item has been deleted.'); }
    else this.alert(`Cash item has been deleted.\r\n(${mp} accumulated as MaplePoints)`);
  }
  /** A package sent as a gift (0x8B). */
  async packageGift(to, itemId, price) {
    this.done(); sfx.play('UI/BuyShopItem');
    this.alert(`[ ${await this.name(itemId)} ] \r\nwas sent to ${to}. \r\n${price} NX Prepaid \r\nwere spent in the process.`);
  }
  /** A gift coupon used (0x5B): the client's own words, broken English and all. */
  async couponGift(to, items, mp) {
    this.done(); sfx.play('UI/BuyShopItem');
    let t = `You have receivedTo ${to}\r\n`;
    for (const it of items) t += `\r\n${it.quantity} ${await this.name(it.itemId)}`;
    if (items.length && mp) t += 'and \r\n';
    if (mp) t += `${mp} MaplePoints`;
    this.alert(`${t}You have given a gift to`);
  }
  /** Gachapon Stamps from a Gachapon Ticket (0x14C): no room, or so many, the locker turning to Etc. */
  stamps(ok, n) {
    if (!ok) { this.alert('You cannot receive any Gachapon Stamps\r\nbecause you do not have enough room in\r\nyour Etc window.'); return; }
    this.itab = 4;
    this.alert(`You have acquired ${n} Gachapon Stamps\r\nby purchasing the Gachapon Ticket.`);
  }
  /** CHARGE_PARAM_RESULT: the client would open its billing page; here, the usual pointer to the website. */
  charge() { this.done(); this.alert('Please visit the website to charge your account.'); }
  async expired(cashId) {
    const it = this.inv.find((c) => String(c.cashId) === String(cashId));
    this.inv = this.inv.filter((c) => c !== it);
    if (it) this.alert(`[${await this.name(it.itemId)}] has passed its expiration date and will be removed from your inventory.`);
  }
  /** After a purchase the locker scrolls to its new last item and selects it. */
  showLockerEnd() {
    const rows = Math.ceil(this.inv.length / LOCKER.cols);
    this.cfirst = Math.max(0, rows - LOCKER.rows);
    this.csel = this.inv[this.inv.length - 1] || null;
  }
  /**
   * A limited item's count (0x47): only an item with a limited-goods record changes - back on sale when some come back,
   * sold out at none.
   */
  setStock(sn, left, itemId) {
    const r = this.limited.find((x) => x.itemId === itemId && x.sns.includes(sn));
    if (!r) return;
    if (r.remaining < 1 && left > 0) r.state = -1;
    else if (left === 0) r.state = 0xC0;
    r.remaining = left;
    if (r.state === 0xC0) this.stock.set(sn, 1); else if (r.state === -1) this.stock.delete(sn);
  }
  /** The limited-goods record for a commodity (its item, with its SN listed), if any. */
  limitedFor(c) { return c && this.limited.find((x) => x.itemId === c.ItemId && x.sns.includes(c.SN)); }
  /** A result that isn't followed by the NX amounts frees the shop itself. */
  done() { this.busy = false; clearTimeout(this.busyTimer); }
  taken(pos, item) {
    this.done();
    const it = { ...item, pos };
    this.inv = this.inv.filter((c) => String(c.cashId) !== String(item.cashId));
    this.csel = null;
    const inv = this.g.inventory?.[invType(item.id)];
    if (inv) inv[pos] = it;
    this.g.newItem = { id: item.id, pos };   // marked new in the inventory
  }
  put(item) {
    this.done();
    this.inv.push(item);
    this.isel = null;
    const inv = this.g.inventory?.[invType(item.itemId)];
    if (inv) for (const [pos, it] of Object.entries(inv)) if (String(it.cashId) === String(item.cashId)) delete inv[pos];
  }
  /**
   * A slot purchase went through: taken only when it grows and stays in range (an inventory tab 1-5 up to 96, the
   * storage up to 48, character slots up to 15); anything else is shown as an error, as the client does.
   */
  slots(kind, n, type) {
    const lim = this.g.inventory?.limits;
    if (kind === 'inventory') {
      if (!(type >= 1 && type <= 5 && n >= (lim?.[type] ?? 0) && n < 97)) { this.alert(ERRORS[type] || UNKNOWN_ERROR); return; }
      if (lim) lim[type] = n;
    } else if (kind === 'storage') {
      const old = this.storageSlots ?? 0;
      this.storageSlots = n;
      if (!(old < n && n < 49)) { this.alert(ERRORS[n] || UNKNOWN_ERROR); return; }
    } else {
      const old = this.g.charSlots ?? 0;
      this.g.charSlots = n;
      if (!(old < n && n < 16)) { this.alert(ERRORS[n] || UNKNOWN_ERROR); return; }
    }
    this.alert(kind === 'character' ? 'You have added a new character slot.' : 'You have added slots to your item inventory.');
  }
  /**
   * A failure. A gift's (0x5F) says why and, in a gift run, the next recipient's goes out; a multi-buy's item (0x58)
   * goes on to the next item without a word unless it must leave (0xA2 - 0xA4). Anything else (0x5C among them, which
   * a run waits past for the next NX amounts) says why.
   */
  error(reason, op, sn) {
    this.busy = false; this.queue = []; clearTimeout(this.busyTimer);
    const leaveNow = reason === 0xA2 || reason === 0xA3 || reason === 0xA4;
    if (op === 0x5F && this.giftRun) {
      this.alert(ERRORS[reason] || UNKNOWN_ERROR).then(() => { if (leaveNow) this.g.leaveCashShop(); });
      if (!leaveNow) this.nextGift();
      return;
    }
    if (op === 0x58 && this.multi) {
      if (leaveNow) { this.multi = null; this.alert(ERRORS[reason] || UNKNOWN_ERROR).then(() => this.g.leaveCashShop()); return; }
      this.nextMulti();
      return;
    }
    if (sn && (reason === 0xBF || reason === 0xC0)) this.stock.set(sn, reason === 0xC0 ? 1 : 2);
    const leave = leaveNow || reason === 0xB1 || op === 0x4C || op === 0x4E || op === 0x50;
    this.alert(ERRORS[reason] || UNKNOWN_ERROR).then(() => { if (leave) this.g.leaveCashShop(); });
  }
}
