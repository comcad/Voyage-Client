/**
 * Buying in the Cash Shop: the checks and warnings, rings, gifts and wish lists, name and world transfers, slots, coupons, and the locker.
 *
 * These are CashShopWin's own methods, kept in a class of their own by subject: cashshop.js copies them onto
 * CashShopWin, so `this` in them is the Cash Shop window.
 */
import { forPet, invType, itemInfo } from '../../../data/data.js';
import { sfx } from '../../../data/audio.js';
import { pad } from '../../../data/assets.js';
import { uiText, wrapText } from '../../kit/wzui.js';
import { Win } from '../../kit/win.js';
import { prepaidOnly } from '../../kit/windows.js';
import { UI_W, UI_H } from '../../../render/view.js';
import { config } from '../../../app/config.js';
import { WISH, ERRORS, INV_SHORT, isMesoSN } from './shared.js';
import { CsWishGiftDialog, CsPartnerDialog, CouponDialog, CsRulesNotice, CsNameDialog, CsWorldDialog, CsGiftDialog } from './dialogs.js';
import { beginnerOf, isMadeJob, jobWears } from '../../../data/jobs.js';

/** Wallets: 1 NX Credit, 2 Maple Points, 4 NX Prepaid. */
const WALLET_KEY = { 1: 'credit', 2: 'maplePoint', 4: 'prepaid' };
/** The weapon types a cash weapon can have art for, in the client's order. */
const WEAPON_TYPES = [30, 31, 32, 33, 37, 38, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 39];
/** Items only NX Prepaid can pay for. */
/** NAME_TRANSFER / WORLD_TRANSFER refusals, by error code. */
const TRANSFER_ERRORS = {
  name: { 1: 'The name change is already submitted \ndue to the item purchase', 2: 'This applies to the limitations on the request.\nPlease check if you were recently banned \nwithin 3 months.',
    3: 'This applies to the limitations on the request.\nPlease check if you requested \nfor the name change within a month.' },
  world: { 1: 'Cannot find Character Information.', 2: 'You cannot transfer a character under level 20.',
    3: 'You cannot transfer a character if \nyour account has ever been blocked once.', 4: 'You cannot transfer a character that \nis currently married.',
    5: 'You cannot transfer a character that \nis currently a Guild leader.', 6: 'You cannot transfer a character if \nyour account has already requested for a transfer.',
    7: 'You cannot transfer a character that\n has already been transferred \nwithin the last 30 days.', 8: 'You have to quit Family \nto move to another world.' },
};
/** Couple rings (11120xx but 1112000) and friendship rings (11128x0 - 11128x2), bought for a partner. */
const isCoupleRing = (id) => Math.floor(id / 100) === 11120 && id !== 1112000;
const isFriendRing = (id) => Math.floor(id / 100) === 11128 && id % 10 < 3;

class CsAlert extends Win {
  constructor(shop, text, cancel, done) {
    const lines = wrapText((CsAlert.scratch ??= document.createElement('canvas').getContext('2d')), String(text), 236, 11);
    const body = Math.max(30, lines.length * 14 + 14), H = 21 + body + 12 + 42;
    super(shop.mgr, null, Math.round((UI_W - 266) / 2), Math.round((UI_H - H) / 2));
    this.buttons = [];
    this.shop = shop; this.lines = lines; this.bodyH = body; this.done = done; this.w = 266; this.h = H; this.modal = true;
    if (cancel) {
      this.button(shop.mgr.B.BtOK2, 150, H - 30, () => this.finish(true));
      this.button(shop.mgr.B.BtCancel2, 204, H - 30, () => this.finish(false));
    } else this.button(shop.mgr.B.BtOK2, 204, H - 30, () => this.finish(true));
  }
  finish(v) { if (this.answered) return; this.answered = true; this.mgr.close(this); this.done(v); }
  key(e) { if (e.key === 'Enter') this.finish(true); else if (e.key === 'Escape') this.finish(false); }
  body(ctx) {
    const im = (n) => this.mgr.image(n), P = this.shop.C.CSNotice[4], H = this.h, mid = this.bodyH;
    const top = im(P[0]), fill = im(P[2]), end = im(P[4]);
    if (top) ctx.drawImage(top, 0, 0);
    if (fill) ctx.drawImage(fill, 0, 21, 266, mid);
    if (end) {
      ctx.drawImage(end, 0, 0, 266, 12, 0, 21 + mid, 266, 12);
      ctx.drawImage(end, 0, end.height - 42, 266, 42, 0, H - 42, 266, 42);
    }
    const y0 = 21 + Math.round((mid - this.lines.length * 14) / 2);
    this.lines.forEach((l, i) => uiText(ctx, l, 133, y0 + i * 14, { color: '#fff', size: 11, align: 'center' }));
  }
}

export class CsBuying {

  // ---------------------------------------------------------------- requests
  /** One request at a time: the NX amounts arriving (or a failure) frees the shop for the next. */
  begin() {
    if (this.busy || !this.available) { if (!this.available) this.alert(ERRORS[0xC3]); return false; }
    this.busy = true;
    clearTimeout(this.busyTimer);
    this.busyTimer = setTimeout(() => { this.busy = false; }, 8000);
    return true;
  }
  checkCash() { if (this.begin()) this.g.net?.checkCash(); }
  /** Wallets that can pay `price` (a free item only from Maple Points), as a 1 / 2 / 4 mask. */
  walletsFor(price, prepaid = false) {
    let mask = 0;
    for (const [bit, key] of Object.entries(WALLET_KEY)) if ((this.cash[key] || 0) >= price) mask |= Number(bit);
    if (!price) mask &= 2;
    if (prepaid) mask &= 4;
    return mask;
  }
  async buy(c) {
    if (!c || this.busy) return;
    if (isCoupleRing(c.ItemId) || isFriendRing(c.ItemId)) { this.buyRing(c); return; }
    if (c.ItemId === 5400000 || c.ItemId === 5401000) { this.buyTransfer(c, c.ItemId === 5400000 ? 'name' : 'world'); return; }
    if (Math.floor(c.ItemId / 1000) === 5430) { this.buyCharSlot(c); return; }
    if (isMesoSN(c.SN)) {
      if ((this.g.meso || 0) < c.Price) { this.alert('You do not have enough mesos.'); return; }
      const ok = await this.dialog({ mode: 0, items: [c], text: 'Are you sure you want to buy this item?', wallets: 0 });
      if (ok && this.begin()) this.g.net?.csBuy(0, c.SN, c.ItemId);
      return;
    }
    const prepaid = prepaidOnly(c.ItemId), mask = this.walletsFor(c.Price, prepaid);
    if (!mask) { this.alert(prepaid ? "You don't have enough NX Prepaid" : "You don't have enough cash."); return; }
    if (c.ItemId === 1802019 && !(await this.mgr.confirm('Only the Rudolph pet can equip this item.'))) return;
    if (this.owns(c)) {
      if (!c.Price) { this.alert('You may not purchase the item since you already have it.'); return; }
      if (!(await this.alert('You already have the item(s) selected. Are\nyou sure you want to buy the item(s) again?', true))) return;
    }
    const warn = await this.buyWarning(c);
    if (warn && !(await this.alert(warn, true))) return;
    const wallet = await this.dialog({ mode: 0, items: [c], text: 'Are you sure you want to buy this item?', wallets: mask });
    if (!wallet) return;
    const life = this.mapleLifeRefusal(c.ItemId);
    if (life) { this.alert(life); return; }
    if (this.tab === WISH) this.wishAfterBuy = c.SN;
    this.sendBuy({ c, wallet });
  }
  /**
   * Why Maple Life (5431000 A-type / 5432000 B-type) can't be bought, or null: below level 30; with every character
   * slot taken, the A-type (the B-type brings its own slot) while there are fewer than 15, and both from then on.
   */
  mapleLifeRefusal(id) {
    if (id !== 5431000 && id !== 5432000) return null;
    if ((this.stats.level || 0) < 30) return 'You must be over Level 30\r\nto purchase this item';
    const slots = this.g.charSlots ?? 15;
    if (slots - (this.g.charCount ?? 0) > 0) return null;
    if (slots >= 15) return 'You cannot create a new character\r\nin this world as all 12 slots are full.';
    return id === 5431000 ? 'You do not have any empty character slots\r\nThe Maple life(B-Type) will create\r\na new character slot upon purchase.' : null;
  }
  /** Your pets out, by the character's pet slots up to the first empty one: their item ids and their own names. */
  petsOut() {
    const inv = Object.values(this.g.inventory?.[5] || {}), out = [];
    for (const sn of this.stats.pets || []) {
      const it = sn && BigInt(sn) !== 0n && inv.find((i) => i.pet && BigInt(i.cashId ?? 0) === BigInt(sn));
      if (!it) break;
      out.push({ id: it.id, name: it.pet.name || this.mgr.itemName(it.id) || '' });
    }
    return out;
  }
  /**
   * The warning before buying (for a package, its first item with one), or null, checked in the client's order:
   * - pet food (524) / pet skill items (519): no pet out, or the names of the pets out it isn't for (its spec list);
   * - the Scissors of Karma (552): nothing you have takes them (tradeAvailable and not unlocked already);
   * - an equip: your job (reqJob's bit for your class; a beginner only passes with no reqJob), level, fame, a cash
   *   weapon your weapon's type has no art in, a pet accessory (180: no pet out, or a pet out it has no art for, with
   *   two or more out the names aren't given), a mount or saddle (190 / 191) without your class's Monster Riding.
   */
  async buyWarning(c) {
    const ids = this.isPackage(c) ? this.contents(c).map((x) => x.ItemId).filter(Boolean) : [c.ItemId];
    const pets = this.petsOut(), a = this.mgr.assets, s = this.stats;
    const unfit = (fits) => pets.filter((p) => !fits(p)).map((p) => `${p.name} `).join('');
    const sure = '\nAre you sure you want to buy the item?';
    for (const id of ids) {
      const cat = Math.floor(id / 10000);
      if (cat === 552) {
        const inv = this.g.inventory || {};
        const items = [1, 2, 3, 4, 5].flatMap((t) => Object.values(inv[t] || {})).concat(Object.values(inv.equipped || {}));
        let any = false;
        for (const it of items) {
          if (!it?.id || (it.flag || 0) & (invType(it.id) === 1 ? 0x10 : 0x02)) continue;
          if (Number((await itemInfo(a, it.id))?.tradeAvailable)) { any = true; break; }
        }
        if (!any) return 'You currently do not have any items that\ncan use the Scissors of Karma.\nWould you still like to purchase it?';
        continue;
      }
      if (Math.floor(id / 1000000) === 1) {
        const info = (await itemInfo(a, id)) || {}, job = s.job || 0, cls = Math.floor((job % 1000) / 100), req = Number(info.reqJob) || 0;
        if (req && !(isMadeJob(job) ? jobWears(info, job) : cls && req & (1 << (cls - 1)))) return `Your job limit does not allow\nyou to use this item. ${sure}`;
        if ((s.level || 0) < (Number(info.reqLevel) || 0)) return `Your level limit does not allow\nyou to use this item.${sure}`;
        if (Number(info.reqPOP) && (s.fame || 0) < Number(info.reqPOP)) return `Your fame limit does not allow\nyou to use this item.${sure}`;
        const weapon = this.g.inventory?.equipped?.[-11]?.id;
        if (Math.floor(id / 100000) === 17 && weapon) {
          const type = Math.floor(weapon / 10000) % 100, art = await a.json(`Character/Weapon/${pad(id, 8)}.img`);
          if (!WEAPON_TYPES.includes(type) || !art?.[type]) return 'You may not use this item with\nthe weapon you are equipped with.\nWill you continue to make the purchase?';
        }
      }
      if (cat === 190 || cat === 191) {
        const job = s.job || 0, base = Math.floor(job / 100) === 22 || job === 2001 ? job : beginnerOf(job);
        if (!(this.g.skills?.level(base * 10000 + 1004) > 0)) return 'This is an item that cannot be used\nif you do not have the Monster\nRiding skill. Would you\nstill like to purchase it?';
      }
      if (cat === 519 || cat === 524) {
        if (!pets.length) return 'This item cannot be used without a pet, and\nthis item cannot be used on a deceased pet.\nAre you sure you want to make the purchase?';
        const spec = cat === 524 ? (await a.json('Item/Cash/0524.img'))?.[pad(id, 8)]?.spec : null, ok = new Set(Object.values(spec || {}).map(Number));
        const names = unfit((p) => !!spec && ok.has(p.id));
        if (names) return `${names}\nThis item cannot be used by the\npet you're currently raising.\nAre you sure you want to make the purchase?`;
      } else if (cat >= 180 && cat <= 183 && (cat === 180 || (await itemInfo(a, id))?.forPets)) {   // (and a tool or a ring that is only for some pets)
        if (!pets.length) return 'Only pets are allowed to wear this item.\nAre you sure you want to purchase this item?';
        const art = await a.json(`Character/PetEquip/${pad(id, 8)}.img`);
        const fits = new Set(Object.keys(art || {}).filter((k) => Math.floor(k / 10000) === 500).map((k) => k % 1000));
        const names = unfit((p) => Math.floor(p.id / 10000) === 500 && (cat !== 180 || fits.has(p.id % 1000)) && forPet(art?.info, p.id));
        if (names) {
          return pets.length >= 2 ? 'One or more of your pets cannot equip\nthis item.\nContinue with purchase?'
            : `${names}\nThe current pet you have\ncannot wear this item.\nAre you sure you want to purchase this item?`;
        }
      }
    }
    return null;
  }
  /** Already in the Cash Inventory or the item inventory (a package: any of its items). */
  owns(c) {
    const ids = new Set(this.isPackage(c) ? this.contents(c).map((x) => x.ItemId) : [c.ItemId]);
    if (this.inv.some((it) => ids.has(it.itemId))) return true;
    const inv = this.g.inventory || {};
    for (const t of [1, 2, 3, 4, 5]) if (Object.values(inv[t] || {}).some((it) => ids.has(it.id))) return true;
    return Object.values(inv.equipped || {}).some((it) => ids.has(it.id));
  }
  /** A Cash Shop message box (CSNotice/4): OK, or OK / CANCEL. */
  alert(text, cancel = false) { return new Promise((done) => this.mgr.show(new CsAlert(this, text, cancel, done))); }
  sendBuy({ c, wallet }, queued = false) {
    if (!queued && !this.begin()) return;
    if (queued) { this.busy = true; clearTimeout(this.busyTimer); this.busyTimer = setTimeout(() => { this.busy = false; }, 8000); }
    this.g.net?.csBuy(wallet, c.SN, c.ItemId);
  }
  /** The birthday code (8 digits), or null when cancelled or mistyped (a mistype says so). */
  async askBirthday() {
    if (config.skipBirthday) return config.birthdayCode;
    const b = await this.mgr.askText('For the sake of privacy,\nplease enter your 8-digit birthday code.\nex) year/month/day -> 19820911', '', { max: 8 });
    if (!b) return null;
    if (!/^\d{8}$/.test(b)) { this.alert(ERRORS[0xC4]); return null; }
    return Number(b);
  }
  /**
   * A couple or friendship ring is bought for a partner: the birthday code, NX Credit or NX Prepaid, the partner's
   * name and a message (CSNotice/2), then the purchase dialog asks to confirm.
   */
  async buyRing(c) {
    if (!this.available) { this.alert(ERRORS[0xC3]); return; }
    const birthday = await this.askBirthday();
    if (birthday === null) return;
    const mask = (this.cash.credit >= c.Price ? 1 : 0) | (this.cash.prepaid >= c.Price ? 4 : 0);
    if (!mask) { this.alert("You don't have enough cash."); return; }
    const p = await new Promise((done) => this.mgr.show(new CsPartnerDialog(this, done)));
    if (!p) return;
    const text = `${this.mgr.itemName(c.ItemId) || ''} (${c.Price} NX)\nWill you buy this item as a gift for\n'${p.to}'?`;
    const wallet = await this.dialog({ mode: 2, items: [c], text, wallets: mask });
    if (!wallet || !this.begin()) return;
    if (this.tab === WISH) this.wishAfterBuy = c.SN;
    this.g.net?.csBuyRing(isCoupleRing(c.ItemId) ? 0x1D : 0x23, birthday, wallet, c.SN, p.to, p.message);
  }
  /**
   * GIFT: paid from NX Prepaid. The birthday code, a confirm, then the gift window (CSGift) for one or more
   * recipients ("a;b;c") and a message; several recipients are confirmed, then the purchase dialog. One 0x04 goes
   * out per recipient, the next after the NX amounts (or a failure) come back, and a summary ends it.
   */
  async gift(c) {
    if (!c) return;
    if (!this.available) { this.alert(ERRORS[0xC3]); return; }
    if (this.busy || !c.Price) return;
    if ((this.cash.prepaid || 0) < c.Price) { this.alert("You don't have enough NX Prepaid"); return; }
    const birthday = await this.askBirthday();
    if (birthday === null) return;
    const name = this.mgr.itemName(c.ItemId) || '';
    if (!(await this.alert(`Would you like to gift this item to someone?\n${c.Count > 1 ? `${c.Count} ` : ''}[ ${name} ]`, true))) return;
    for (;;) {
      const r = await new Promise((done) => this.mgr.show(new CsGiftDialog(this, done)));
      if (!r) { this.alert('Not ready to gift items? \nPlease come back later.'); return; }
      const total = r.to.length * c.Price;
      if (total > (this.cash.prepaid || 0)) { this.alert("You don't have enough cash."); return; }
      if (r.to.length >= 2 && !(await this.alert(`Do you want to give gifts to ${r.to.length} persons?`, true))) continue;
      const text = `You will spend ${total} NX Prepaid \nin this process.\nWould you like to proceed?`;
      if (!(await this.dialog({ mode: 2, items: [c], text, wallets: 4 }))) continue;
      if (this.tab === WISH) this.wishAfterBuy = c.SN;
      this.giftRun = { birthday, sn: c.SN, to: r.to, message: r.message, i: 0, sent: [], total: 0, name: '' };
      this.nextGift();
      return;
    }
  }
  /**
   * Come in from a wish list's PRESENT: the shop turns to the item's tab, sub-category and page (the client also puts
   * the mouse on it; here it is selected), and that gift is asked for once the cash and the catalogue are both in.
   */
  maybeWishGift() {
    const w = this.g.wishGift;
    if (!w || !this.cashKnown || !this.bySN) return;
    this.g.wishGift = null;
    this.jumpTo(w.sn);
    this.giftWish(w.sn, w.name);
  }
  /**
   * A gift from someone's wish list (Character Info's PRESENT): the birthday code, NX Prepaid enough for it, a message
   * to them (CSNotice/2), then "Will you buy this item as a gift for ...?". Rings go as 0x1D (couple) or 0x23
   * (friendship), packages (910xxxx) as 0x1F.
   */
  async giftWish(sn, to) {
    if (!this.available) { this.alert(ERRORS[0xC3]); return; }
    if (this.busy) return;
    const c = this.bySN.get(sn);
    if (!c || c.OnSale !== 1) { this.alert('The item is not on sale now.'); return; }
    const birthday = await this.askBirthday();
    if (birthday === null) return;
    if ((this.cash.prepaid || 0) < c.Price) { this.alert("You don't have enough cash."); return; }
    const message = await new Promise((done) => this.mgr.show(new CsWishGiftDialog(this, to, done)));
    if (message === null) return;
    const name = this.mgr.itemName(c.ItemId) || '';
    // the purchase dialog asks it (mode 2, NX Prepaid)
    if (!(await this.dialog({ mode: 2, items: [c], text: `${name} (${c.Price} NX)\nWill you buy this item as a gift for\n'${to}'?`, wallets: 4 }))) return;
    const id = c.ItemId, ring = Math.floor(id / 100);
    const mode = ring === 11128 && id % 10 < 3 ? 0x23 : ring === 11120 && id !== 1112000 ? 0x1D : Math.floor(id / 10000) === 910 ? 0x1F : 4;
    if (this.tab === WISH) this.wishAfterBuy = c.SN;
    // one gift, no run: each answer (0x5E, 0x57, 0x87 / 0x91, 0x8B) says its own words
    this.busy = true; clearTimeout(this.busyTimer); this.busyTimer = setTimeout(() => { this.busy = false; }, 8000);
    this.g.net?.csWishGift(mode, birthday, sn, to, message);
  }
  /** The next recipient's gift, or the summary once every one has been tried. */
  nextGift() {
    const g = this.giftRun;
    if (g.i < g.to.length) {
      this.busy = true; clearTimeout(this.busyTimer); this.busyTimer = setTimeout(() => { this.busy = false; }, 8000);
      this.g.net?.csGift(g.birthday, g.sn, g.to[g.i++], g.message);
      return;
    }
    this.giftRun = null;
    if (g.sent.length === g.to.length) this.alert(`All the gifts have been sent.\n${g.total} NX \nwas spent in the process.`);
    else if (g.sent.length) {
      this.alert(`${g.sent.map((n) => `${n}\n`).join('')}\n[ ${g.name} ]\nhas been sent to the character above.\n(It could not be sent to several persons.)\n${g.total} NX were spent in the process.`);
    } else this.alert('The gifts could not be sent.');
  }
  /**
   * Name change (5400000) and world transfer (5401000): (for a transfer, a guild master or GM can't) the birthday
   * code, NX Prepaid, a confirm, then NAME_TRANSFER / WORLD_TRANSFER asks the server whether it may go ahead.
   */
  async buyTransfer(c, kind) {
    if (!this.available) { this.alert(ERRORS[0xC3]); return; }
    if (kind === 'world') {
      const me = this.g.player?.id, leader = this.g.guild?.members?.find((m) => m.rank === 1);
      // then (anyone with juniors or a family leader) the family must be left first
      const fam = this.g.family;
      const why = leader && leader.id === me ? 'Guild Master can not transfer worlds.' : this.g.gm ? 'GM can not transfer worlds.'
        : fam && (fam.juniors || fam.leader) ? 'You have to quit Family \nto move to another world.' : '';
      if (why) { this.alert(why); return; }
    }
    const birthday = await this.askBirthday();
    if (birthday === null) return;
    this.transferSN = c.SN;
    if ((this.cash.prepaid || 0) < c.Price) { this.alert("You don't have enough NX Prepaid"); return; }
    if (!(await this.alert(`You will spend ${c.Price} NX Prepaid.\nWould you like to proceed?`, true)) || !this.begin()) return;
    if (kind === 'name') this.g.net?.nameTransfer(this.g.player?.id, birthday);
    else this.g.net?.worldTransfer(this.g.player?.id, birthday);
  }
  /** NAME_TRANSFER's answer: 0 shows the rules, then the name window. */
  async nameChangeRules(error) {
    this.done();
    if (error) { this.alert(TRANSFER_ERRORS.name[error] || 'An unknown error has occured.'); return; }
    if (!(await new Promise((done) => this.mgr.show(new CsRulesNotice(this, 'name', done))))) return;
    this.nameWin = new CsNameDialog(this);
    this.mgr.show(this.nameWin);
  }
  /** CHECK_CHAR_NAME's answer for the name window: 0 free, more than 0 taken. */
  async nameChecked(name, code) {
    this.done();
    if (code < 0) { this.alert('An unknown error has occured.'); return; }
    if (code > 0) { this.alert('This name is currently being used. \nPlease use another name.'); return; }
    await this.alert('This name can be used. \nIf you wish to use this name,\nplease press OK.');
    this.nameWin?.accept(name);
  }
  /** WORLD_TRANSFER's answer, with the worlds: 0 shows the rules, then the world window; its pick (an index into the list) is sent. */
  async worldTransferRules(error, x, worlds) {
    this.done();
    if (worlds.length) this.worlds = worlds;
    if (error) { this.alert(TRANSFER_ERRORS.world[error] || 'An unknown error has occured.'); return; }
    if (!(await new Promise((done) => this.mgr.show(new CsRulesNotice(this, 'world', done))))) return;
    const world = await new Promise((done) => this.mgr.show(new CsWorldDialog(this, this.worlds || [], done)));
    if (world !== null && this.begin()) this.g.net?.csWorldTransfer(this.transferSN, world);
  }
  /** A name change / world transfer bought: the item goes to the Cash Inventory and the name window shuts. */
  transferBought(kind, item) {
    this.inv.push(item);
    this.showLockerEnd();
    if (kind === 'name') { this.nameWin?.finish(); this.nameWin = null; }
    sfx.play('UI/BuyShopItem');
    this.alert('You have successfully made the purchase.');
  }
  sendWish(list, removing = false) { this.wishRemoving = removing; this.g.net?.csWish(list); }
  addWish(c) {
    if (!c || !c.Price) return;
    if (this.wish.length >= 10) { this.alert('Your wish list is full.'); return; }
    const same = (sn) => { const w = this.bySN.get(sn); return w && w.ItemId === c.ItemId && w.Count === c.Count && w.Period === c.Period; };
    if (this.wish.some(same)) { this.alert('You already have this item on your wish list.'); return; }
    this.sendWish([...this.wish, c.SN]);
  }
  removeWish(c) { if (c) this.sendWish(this.wish.filter((s) => s !== c.SN), true); }
  /**
   * A character slot (5430xxx): enough cash (free: Maple Points only), no more past 15 slots, then its own question in
   * the no-item purchase dialog.
   */
  async buyCharSlot(c) {
    if (this.busy) return;
    const mask = this.walletsFor(c.Price);
    if (!mask) { this.alert("You don't have enough cash."); return; }
    if ((this.g.charSlots ?? 0) >= 15) { this.alert('You may not add any more character slots.'); return; }
    const wallet = await this.dialog({ mode: 3, items: [], text: `Add a character slot (${c.Price} NX)\nAre you sure you want to add another\ncharacter slot?`, wallets: mask });
    if (wallet && this.begin()) this.g.net?.csBuy(wallet, c.SN, c.ItemId);
  }
  /** The +Slot buttons: 4 more slots for 4,000 NX. */
  async addSlots(type) {
    if (this.busy) return;
    const mask = this.walletsFor(4000);
    if (!mask) { this.alert("You don't have enough cash."); return; }
    const text = type ? `${INV_SHORT[type]} adding inventory slots. (4000 NX)\nConfirm inventory slot purchase?` : 'Adding slots to the storage (4000 NX)\nConfirm storage slot purchase?';
    const wallet = await this.dialog({ mode: 3, items: [], text, wallets: mask });
    if (wallet && this.begin()) this.g.net?.csAddSlots(wallet, type);
  }
  /** CODE (F3): the coupon dialog, then COUPON_CODE with the code. */
  async enterCoupon() {
    if (!this.available) { this.alert(ERRORS[0xC3]); return; }
    if (this.busy) return;
    const code = await new Promise((done) => this.mgr.show(new CouponDialog(this, done)));
    if (code === null) return;
    if (!code.trim()) { this.alert('Please enter the coupon code.'); return; }
    if (this.begin()) this.g.net?.coupon(code.trim());
  }
  takeOut(it) {
    if (!it || this.busy) return;
    const type = invType(it.itemId), inv = this.g.inventory?.[type] || {}, limit = this.g.inventory?.limits?.[type] || 24;
    let slot = 0;
    for (let s = 1; s <= limit; s++) if (!inv[s]) { slot = s; break; }
    if (!slot) { this.itab = type; this.alert('Your inventory is full.'); return; }
    if (this.begin()) this.g.net?.csTake(it.cashId, type, slot);
  }
  putIn(it) {
    if (!it?.cashId || this.busy) return;
    if (Number(this.mgr.info(it.id)?.noMoveToLocker)) { this.alert('This item cannot be moved.'); return; }
    if (this.begin()) this.g.net?.csPut(it.cashId, invType(it.id));
  }
  /** BUY EQUIPPED ITEM: everything tried on, one purchase after another. */
  async buyWorn() {
    if (this.busy) return;
    if (this.pkgPreview) { this.alert('The option is not available for that package.'); return; }
    const items = [...this.tried.values()].filter((c) => this.worn.includes(c.ItemId) && this.rules(c).buy);
    if (!items.length) return;
    const total = items.reduce((t, c) => t + c.Price, 0), mask = this.walletsFor(total);
    if (!mask) { this.alert("You don't have enough cash."); return; }
    // the first item that needs asking about is asked; the rest go through
    for (const c of items) {
      if (this.owns(c)) {
        if (!c.Price) { this.alert('You may not purchase the item since you already have it.'); return; }
        if (!(await this.alert('You already have the item(s) selected. Are\nyou sure you want to buy the item(s) again?', true))) return;
        break;
      }
      const warn = await this.buyWarning(c);
      if (warn) { if (!(await this.alert(warn, true))) return; break; }
    }
    const wallet = await this.dialog({ mode: 1, items, text: `Total ${total} NX.\nMake purchase?`, wallets: mask });
    if (!wallet || !this.begin()) return;
    // the last item goes first; each NX amount sends the one before it, and each 0x57 counts as bought
    this.multi = { items, wallet, left: items.length, got: [] };
    const c = items[--this.multi.left];
    this.g.net?.csBuy(wallet, c.SN, c.ItemId);
  }
  /** The multi-buy's next item, or its ending: all bought, the ones bought (some weren't), or none. */
  async nextMulti() {
    const m = this.multi;
    if (m.left > 0) {
      const c = m.items[--m.left];
      this.busy = true; clearTimeout(this.busyTimer); this.busyTimer = setTimeout(() => { this.busy = false; }, 8000);
      this.g.net?.csBuy(m.wallet, c.SN, c.ItemId);
      return;
    }
    this.multi = null;
    if (m.got.length === m.items.length) { this.alert('You have successfully made the purchase.'); return; }
    if (!m.got.length) { this.alert('The purchase has failed.'); return; }
    const names = [];
    for (const id of m.got) names.push(`${await this.name(id)}\n`);
    this.alert(`${names.join('')}\nYou have purchased the following items.\n(Some items weren't purchased)`);
  }
  /**
   * Best Item: a double-click buys, after its checks: a megaphone (507) below level 11, a Hired Merchant or Shop
   * Permit (503 / 514) below level 16 or in the account's first 14 days, a Teleport Rock (504) at level 6 or under.
   */
  buyBest(c) {
    const k = Math.floor(c.ItemId / 10000), lv = this.stats.level || 0;
    if (k === 507 && lv < 11) { this.alert('This megaphone is only available for \ncharacters that are over Level 10.'); return; }
    if ((k === 503 || k === 514) && lv < 16) { this.alert("Hired Merchant's Shop is only available for \ncharacters that are over Level 15."); return; }
    if ((k === 503 || k === 514) && this.newAccount()) { this.alert("This item can only be used 15 days \nafter the account's registration."); return; }
    if (k === 504 && lv <= 6) { this.alert('This teleport rock is only available for \ncharacters that are over level 6.'); return; }
    this.buy(c);
  }
}
