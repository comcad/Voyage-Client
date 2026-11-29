/**
 * The Cash Shop's catalog: its tabs and pages, the best items, an item's name, gender, contents and price, searching.
 *
 * These are CashShopWin's own methods, kept in a class of their own by subject: cashshop.js copies them onto
 * CashShopWin, so `this` in them is the Cash Shop window.
 */
import { invType, itemIcon } from '../../../data/data.js';
import { sfx } from '../../../data/audio.js';
import { MAIN, WISH, SEARCH, PER_PAGE, LIST_X, LIST_Y, isMesoSN } from './shared.js';
import { SearchPopup } from './dialogs.js';

/** Items a character must reach a level to buy (BUY and RESERVE are greyed below it). */
const LEVEL_GATE = { 507: 11, 539: 11, 503: 16, 514: 16, 520: 16, 504: 7 };
/** Hired Merchants, Shop Permits and 539 can't be bought in an account's first 14 days (20160 minutes). */
const NEW_ACCOUNT_GATE = new Set([503, 514, 539]);

export class CsCatalog {
  /** Shows the page holding an item (by SN) with it selected. */
  jumpTo(sn) {
    for (const [k, list] of this.groups) {
      const i = list.findIndex((c) => c.SN === sn);
      if (i < 0) continue;
      const [cat, sub] = k.split(':').map(Number);
      this.tab = cat; this.sub = sub; this.page = Math.floor(i / PER_PAGE); this.selCell = i % PER_PAGE; this.focusBtn = null;
      return;
    }
  }

  /**
   * The catalogue: Commodity entries (with the server's changes and discounts), grouped by (tab, sub-category)
   * from the SN and each group sorted on-sale first, then Priority (high first), then ItemId; on-sale meso items
   * go at a random place in a random group.
   */
  buildCatalog(com, cats) {
    const d = this.serverData, removed = new Set(d.removed || []);
    const bySN = new Map();
    for (const c of Object.values(com)) if (c?.SN && !removed.has(c.SN)) bySN.set(c.SN, { ...c });
    for (const m of d.mods || []) bySN.set(m.SN, { ...(bySN.get(m.SN) || {}), ...m, priceSet: m.Price !== undefined });
    this.bySN = bySN;
    setTimeout(() => this.maybeWishGift(), 0);
    this.subNames = new Map();
    for (const c of Object.values(cats)) {
      const cat = Number(c.Category), sub = Number(c.CategorySub);
      if (!this.subNames.has(cat)) this.subNames.set(cat, []);
      this.subNames.get(cat)[sub] = c.Name;
    }
    for (const { cat, sub, rate } of d.discounts || []) {
      for (const c of bySN.values()) {
        if (c.priceSet || Math.floor(c.SN / 10000000) % 10 !== cat || Math.floor(c.SN / 100000) % 100 !== sub) continue;
        c.OrigPrice = c.Price; c.Discount = rate; c.Price = Math.floor(((100 - rate) * c.Price) / 100);
      }
    }
    this.groups = new Map();
    const meso = [];
    for (const c of bySN.values()) {
      if (c.OnSale !== 1 || !c.ItemId) continue;
      if (isMesoSN(c.SN)) { meso.push(c); continue; }
      if (c.SN < 10000000 || c.SN >= 80000000) continue;
      const cat = Math.floor(c.SN / 10000000) % 10, sub = Math.floor(c.SN / 100000) % 100;
      if (!this.subNames.get(cat)?.[sub]) continue;
      const k = `${cat}:${sub}`;
      if (!this.groups.has(k)) this.groups.set(k, []);
      this.groups.get(k).push(c);
    }
    for (const list of this.groups.values()) list.sort((x, y) => (y.Priority || 0) - (x.Priority || 0) || x.ItemId - y.ItemId);
    const keys = [...this.groups.keys()];
    for (const c of meso) if (keys.length) { const list = this.groups.get(keys[Math.floor(Math.random() * keys.length)]); list.splice(Math.floor(Math.random() * (list.length + 1)), 0, c); }
  }

  // ---------------------------------------------------------------- catalogue
  /** Item/Special/MaplePoint.img/<points>/icon (null until loaded). */
  maplePointIcon(points) {
    if (this.mpImg === undefined) {
      this.mpImg = null;
      const a = this.g.assets;
      a.json('Item/Special/MaplePoint.img').then(async (j) => { await a.preload(Object.values(j || {}).map((e) => e?.icon).filter(Boolean)); this.mpImg = j || {}; }).catch(() => {});
    }
    return this.mpImg?.[points]?.icon || null;
  }
  /** A package's contents (from the server's change, or Etc/CashPackage.img), by SN. */
  contents(c) { return (c.Package || Object.values(this.pkg[c.ItemId]?.SN || {})).map((sn) => this.bySN.get(sn) || { SN: sn, ItemId: 0 }); }
  isPackage(c) { return Math.floor(c.ItemId / 10000) === 910; }
  nameOf(c) {
    if (this.isPackage(c)) {
      const own = this.special[c.ItemId]?.name;
      if (own && /^[\x20-\x7e]+$/.test(own)) return own;
      const items = this.contents(c), first = items[0] && this.mgr.itemName(items[0].ItemId);
      return first ? `${first}${items.length > 1 ? ` + ${items.length - 1} more` : ''}` : 'Package';
    }
    return this.mgr.itemName(c.ItemId) || '';
  }
  /** The commodity's gender: its own, or for "either" (2) the equip's (or a package's first equip's). */
  genderOf(c) {
    if (c.Gender === 0 || c.Gender === 1) return c.Gender;
    if (c.Gender !== 2) return -1;
    const id = this.isPackage(c) ? this.contents(c).find((x) => invType(x.ItemId) === 1)?.ItemId : c.ItemId;
    if (!id || invType(id) !== 1) return -1;
    const g = Math.floor(id / 1000) % 10;
    return g === 0 || g === 1 ? g : -1;
  }
  /** Which of BUY / GIFT / RESERVE a cell greys out. */
  rules(c) {
    const r = { buy: true, gift: true, wish: true }, id = c.ItemId, k = Math.floor(id / 10000), st = this.stats;
    const g = this.genderOf(c);
    if (g >= 0 && g !== (st.gender ?? 0)) r.buy = r.wish = false;
    if ((id >= 1112001 && id <= 1112099) || (Math.floor(id / 100) === 11128 && id % 10 < 3)) r.gift = false;
    if (id === 5400000 || id === 5401000 || id === 5222000) r.gift = false;
    if (isMesoSN(c.SN) || !c.Price) r.gift = r.wish = false;
    if (LEVEL_GATE[k] && (st.level || 0) < LEVEL_GATE[k]) r.buy = r.wish = false;
    if (NEW_ACCOUNT_GATE.has(k) && this.newAccount()) r.buy = r.wish = false;
    if (k === 911 || Math.floor(id / 1000) === 5430 || k === 555) r.gift = false;
    if (this.stock.get(c.SN)) r.buy = r.gift = false;
    if (c.OnSale !== 1) r.buy = r.gift = false;
    return r;
  }
  subs(tab = this.tab) { return this.subNames.get(tab) || []; }
  list() {
    if (this.tab === WISH) return this.wish.map((sn) => this.bySN.get(sn)).filter(Boolean);
    if (this.tab === SEARCH) return this.search;
    if (this.tab === MAIN) return [];
    return (this.groups.get(`${this.tab}:${this.sub}`) || []).filter((c) => this.limitOk(c));
  }
  /**
   * One-per-account items (Limit 2: one answer for all of them, asked with SN 0; Limit 3: one per SN) stay hidden
   * until the server answers 0 (CS mode 0x28, answered by 0x9A).
   */
  limitOk(c) {
    const lim = Number(c.Limit);
    if (lim !== 2 && lim !== 3) return true;
    const sn = lim === 2 ? 0 : c.SN;
    if (!this.limitAsked.has(sn)) { this.limitAsked.add(sn); this.g.net?.csLimitQuery(sn); }
    return lim === 2 ? this.accountWide === 0 : this.limitAnswers.get(sn) === 0;
  }
  /** 0x9A: SN 0 is the account-wide answer; any other is that SN's, and a set one also sets the account-wide one. */
  limitAnswer(sn, flag) {
    if (sn === 0) this.accountWide = flag;
    else { this.limitAnswers.set(sn, flag); if (flag) this.accountWide = 1; }
  }
  pages() { return Math.ceil(this.list().length / PER_PAGE); }
  cellAt(i) { return { x: LIST_X + 2 + 206 * (i % 2), y: LIST_Y + 2 + 81 * Math.floor(i / 2) }; }
  cellItem(i) { return this.list()[this.page * PER_PAGE + i] || null; }
  setTab(t, sub = 0) {
    if (t === this.tab && sub === this.sub) return;
    if (t !== this.tab) sfx.play('UI/Tab');
    this.tab = t; this.sub = sub; this.page = 0; this.selCell = 0; this.focusBtn = null;
  }
  setPage(p) { const n = this.pages(); if (n) { this.page = ((p % n) + n) % n; this.selCell = 0; this.focusBtn = null; } }
  /** Best Item: 5 per tab and gender (the wish list and search use EVENT's), an off-sale SN standing in for an on-sale twin. */
  bestItems() {
    const tab = this.tab === WISH || this.tab === SEARCH ? 1 : this.tab, g = this.stats.gender ? 1 : 0, out = [];
    for (let i = 0; i < 5; i++) {
      let c = this.bySN.get(this.bestTable[(tab * 2 + g) * 5 + i]);
      if (c && c.OnSale !== 1) c = [...this.bySN.values()].find((x) => x.OnSale === 1 && x.ItemId === c.ItemId && x.Count === c.Count && x.Period === c.Period) || null;
      out.push(c || null);
    }
    return out;
  }
  /** Locker and inventory icons: the raw icon (2x in the list). */
  rawIcon(id) {
    if (!this.rawIcons.has(id)) {
      this.rawIcons.set(id, null);
      itemIcon(this.mgr.assets, id, true).then(async (n) => { if (n) { await this.mgr.assets.preload([n]); this.rawIcons.set(id, n); } });
    }
    return this.rawIcons.get(id);
  }
  /** SEARCH ITEM: on-sale items (not meso items) whose name holds the text, within the price range picked. */
  async searchItems() {
    const q = await new Promise((done) => this.mgr.show(new SearchPopup(this, done)));
    if (!q) return;
    const name = q.name.toLowerCase(), found = [];
    for (const list of this.groups.values()) {
      for (const c of list) {
        if (isMesoSN(c.SN) || (q.range && (c.Price < q.range[0] || c.Price > q.range[1]))) continue;
        if (!name || this.nameOf(c).toLowerCase().includes(name)) found.push(c);
      }
    }
    this.search = found;
    this.tab = SEARCH; this.sub = 0; this.page = 0;
  }
  /** A package item's regular price: the on-sale catalogue entry for the same item (the same period first), else its own. */
  regularPrice(c) {
    if (!this.onSaleBy) {
      this.onSaleBy = new Map();
      for (const x of this.bySN.values()) if (x.OnSale === 1 && x.ItemId) (this.onSaleBy.get(x.ItemId) || this.onSaleBy.set(x.ItemId, []).get(x.ItemId)).push(x);
    }
    const all = this.onSaleBy.get(c.ItemId) || [], r = all.find((x) => (x.Period || 0) === (c.Period || 0)) || all[0];
    return r ? r.Price : c.Price;
  }
}
