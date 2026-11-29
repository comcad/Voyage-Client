/**
 * The Cash Shop and MTS, and cash items in the game: megaphones, MapleTV, kites, chalkboards, teleport rocks, the Owl, hammers, Vega, Maple Life, gachapons, name and world transfers.
 *
 * These are ChannelSession's own methods, kept in a class of their own by subject: channel.js copies them onto
 * ChannelSession, so `this` in them is the session.
 */
import { PacketWriter } from '../packet.js';
import { C, S } from '../opcodes.js';
import { config } from '../../app/config.js';
import { readCharacterInfo, readCharLook, writeCharLook, readItem, writeItemSlot } from '../proto.js';

/** CashShop item records (addCashItemInformation): cash id, account, item, SN, count, gift sender, expiry. */
function readCashItem(r) {
  const cashId = r.long(); r.int(); r.int();
  const it = { cashId, itemId: r.int(), sn: r.int(), quantity: r.short(), from: r.paddedString(13), expiration: r.long() };
  r.long();
  return it;
}
/** CASHSHOP_OPERATION results that carry a failure reason (each sits next to its action's success code). */
const CS_FAILS = new Set([0x4C, 0x4E, 0x50, 0x56, 0x58, 0x5C, 0x5F, 0x61, 0x63, 0x65, 0x67, 0x69, 0x6B, 0x6D, 0x86, 0x88, 0x8A, 0x8C, 0x8E, 0x92, 0xA1]);
/**
 * An MTS listing: the item, its listing id, the price and the fee buyers pay on top (the list shows the two added),
 * two strings the game keeps but doesn't show, the end date, the owner's name (own-listing checks), the name in the
 * Seller column, a comment, the bid count and bid step (kept as shorts), the highest bid, an unused int, the buy-now
 * price, another unused int, and the status (MY PAGE: 0 Sold, 1 Purchased, 2 Bid Lost, 3 Cancelled; for auctions
 * 1 Exhibit, 2 Bid). A plain Cosmic server writes the fee before the price.
 */
function readMtsListing(r) {
  const item = readItem(r, false), rec = { item, id: r.int(), price: r.int(), fee: r.int() };
  r.string(); r.string();
  rec.end = r.long(); rec.owner = r.string(); rec.seller = r.string(); rec.comment = r.string();
  rec.bids = (r.int() << 16) >> 16; rec.step = (r.int() << 16) >> 16; rec.bid = r.int(); r.int(); rec.buyNow = r.int(); r.int();
  rec.status = r.short();
  if (config.cosmic) [rec.price, rec.fee] = [rec.fee, rec.price];
  return rec;
}
/** MTS_OPERATION results: { mode, ...fields } (the fields each mode carries; most carry none or a reason code). */
function readMtsResult(r) {
  const e = { mode: r.ubyte() }, list = () => { const a = []; for (let n = r.int(); n > 0; n--) a.push(readMtsListing(r)); return a; };
  switch (e.mode) {
    case 0x15: case 0x17:   // a page of the list (0x15 also the sort state, then 1 when it answers a request)
      e.total = r.int(); { const n = r.int(); e.tab = r.int(); e.type = r.int(); e.page = r.int();
        if (e.mode === 0x15) { e.sortDir = r.ubyte(); e.sortCol = r.ubyte(); }
        e.items = []; for (let i = 0; i < n; i++) e.items.push(readMtsListing(r)); }
      e.answered = e.mode === 0x17 || (r.available > 0 && r.ubyte() !== 0);
      break;
    case 0x16: case 0x18: case 0x20: case 0x22: case 0x24: case 0x26: case 0x28: e.code = r.ubyte(); break;
    case 0x1E: e.code = r.ubyte(); if (e.code === 0x48) e.limit = r.short(); break;
    case 0x21:   // Transfer Inventory: the items, how many more there are than shown, then 1 when it answers a request
      e.items = list(); e.hidden = r.available >= 4 ? r.int() : 0; e.answered = r.available > 0 && r.ubyte() !== 0; break;
    case 0x23: case 0x2D: e.items = list(); break;   // Not Yet Sold; the wanted list's Buy List
    case 0x27: e.invType = r.int(); e.slot = r.int(); break;   // a plain Cosmic server sends the quantity first
    case 0x3D: e.nx = r.int(); e.listings = r.int(); break;   // the NX given back, then how many wanted requests ran out
    case 0x3E: e.kind = r.ubyte(); e.itemId = r.int(); if (e.itemId > 0) { e.value = r.int(); e.time = r.long(); } break;
    default: break;
  }
  return e;
}
/** A Commodity override from SET_CASH_SHOP: a flag mask, then each flagged field in this order. */
const COMMODITY_FIELDS = [[0x1, 'ItemId', 'int'], [0x2, 'Count', 'short'], [0x10, 'Priority', 'ubyte'], [0x4, 'Price', 'int'],
  [0x8, 'Bonus', 'ubyte'], [0x20, 'Period', 'short'], [0x40, 'MaplePoint', 'int'], [0x80, 'Meso', 'int'], [0x100, 'Premium', 'ubyte'],
  [0x200, 'Gender', 'byte'], [0x400, 'OnSale', 'ubyte'], [0x800, 'Class', 'byte'], [0x1000, 'Limit', 'ubyte'],
  [0x2000, 'PbCash', 'short'], [0x4000, 'PbPoint', 'short'], [0x8000, 'PbGift', 'short']];
function readCommodityMod(r) {
  const c = { SN: r.int() }, flags = r.uint();
  for (const [bit, key, type] of COMMODITY_FIELDS) if (flags & bit) c[key] = r[type]();
  if (flags & 0x10000) { c.Package = []; for (let n = r.ubyte(); n > 0; n--) c.Package.push(r.int()); }
  return c;
}

export class ChannelCashShop {
  /** What the server sends about this part of the game: each packet's reader, registered on the connection. */
  _registerCashShop() {
    const on = (op, fn) => this.conn.on(op, fn);
    // ---- the Cash Shop: SET_CASH_SHOP (character info, then the shop's own data), its results, the NX balance
    on(S.SET_CASH_SHOP, (r) => {
      const info = readCharacterInfo(r);   // through the new-year cards and area info
      this.job = info.stats.job;
      r.short();
      const available = r.ubyte(), d = { info, available, account: available ? r.string() : '', removed: [], mods: [], discounts: [], best: [], stock: new Map(), level: 0 };
      try {
        for (let n = r.int(); n > 0; n--) d.removed.push(r.int());
        for (let n = r.short(); n > 0; n--) d.mods.push(readCommodityMod(r));
        for (let n = r.ubyte(); n > 0; n--) d.discounts.push({ cat: r.ubyte(), sub: r.ubyte(), rate: r.ubyte() });
        // best sellers: 9 tabs x 2 genders x 5 of (category, gender, SN)
        for (let i = 0; i < 90; i++) { r.int(); r.int(); d.best.push(r.int()); }
        for (let n = r.short(); n > 0; n--) d.stock.set(r.int(), r.int());   // 1 sold out, 2 not at this hour
        // limited goods: item, up to 10 SNs, state (-1 on sale, 1 / 0xC0 sold out, 2 / 0xBF not now), total, left,
        // flags (1 count, 2 dates, 4 weekdays, 8 hours), start / end date (YYYYMMDD), start / end hour, Sun..Sat
        for (let n = r.short(); n > 0; n--) {
          const itemId = r.int(), sns = []; for (let i = 0; i < 10; i++) sns.push(r.int());
          const rec = { itemId, sns: sns.filter(Boolean), state: r.int(), total: r.int(), remaining: r.int(), flags: r.int(), start: r.int(), end: r.int(), startHour: r.int(), endHour: r.int(), days: [] };
          for (let i = 0; i < 7; i++) rec.days.push(r.int());
          (d.limited ??= []).push(rec);
        }
        for (let n = r.short(); n > 0; n--) r.skip(0x44);                      // free-trial windows
        r.ubyte(); d.level = r.int();
      } catch (e) { console.warn('SET_CASH_SHOP: short packet', e); }
      this.emit('cashShopOpen', d);
    });
    // ---- the MTS: SET_ITC (character info, the account name, the listing fee in mesos, the buyers' fee (a percent
    // and a flat NX amount), the shortest and longest auction in hours, the server's time), then its results
    on(S.SET_ITC, (r) => {
      const info = readCharacterInfo(r);
      this.job = info.stats.job;
      r.short();
      const d = { info, account: r.string(), mesoFee: r.int(), pct: r.int(), flat: r.int(), minHours: r.int(), maxHours: r.int(), serverTime: r.long() };
      this.emit('mtsOpen', d);
    });
    on(S.MTS_CHARGE_RESULT, () => this.emit('mtsCharge'));
    on(S.MTS_OPERATION2, (r) => this.emit('mtsCash', r.int(), r.int()));
   // NX, Maple Points
    on(S.MTS_OPERATION, (r) => this.emit('mts', readMtsResult(r)));
    on(S.QUERY_CASH_RESULT, (r) => this.emit('csCash', { credit: r.int(), maplePoint: r.int(), prepaid: r.int() }));
    // a random transform potion that failed: 1, then 2 (with the name not found) or 3 (only in town)
    on(S.RANDOM_MORPH_RES, (r) => {
      this.emit('exclusiveAnswered');
      if (r.ubyte() !== 1) return;
      const reason = r.ubyte();
      this.emit('randomMorph', reason, reason === 2 ? r.string() : '');
    });
    on(S.CASHSHOP_PURCHASE_EXP_CHANGED, (r) => this.emit('csPurchaseExp', r.ubyte()));
    on(S.CASHSHOP_GACHAPON_STAMP_RESULT, (r) => { const ok = r.ubyte(); this.emit('csStamps', ok, ok && r.available >= 4 ? r.int() : 0); });
    on(S.CHARGE_PARAM_RESULT, () => this.emit('csCharge'));
    on(S.CASHSHOP_OPERATION, (r) => {
      const op = r.ubyte(), list = (n) => { const out = []; for (; n > 0; n--) out.push(readCashItem(r)); return out; };
      if (op === 0x4B) { const items = list(r.short()); this.emit('csInventory', items, r.available >= 4 ? r.short() : null, r.available >= 2 ? r.short() : null); }
      else if (op === 0x4F || op === 0x55) { const sns = []; for (let i = 0; i < 10; i++) sns.push(r.int()); this.emit('csWish', sns.filter(Boolean), op === 0x55); }
      else if (op === 0x57) this.emit('csBought', readCashItem(r));
      else if (op === 0x4D) {                                    // gifts waiting: cash id, item, sender, message
        const gifts = [];
        for (let n = r.short(); n > 0; n--) gifts.push({ cashId: r.long(), itemId: r.int(), from: r.paddedString(13), message: r.paddedString(73), quantity: 1 });
        this.emit('csGifts', gifts);
      } else if (op === 0x5E) this.emit('csGiftSent', { to: r.string(), itemId: r.int(), count: r.short(), price: r.int() });
      else if (op === 0x89) { const items = list(r.ubyte()); this.emit('csBoughtPackage', items, r.available >= 2 ? r.short() : 0); }
      else if (op === 0x59) {                                   // a coupon: items into the locker, Maple Points, items into the inventory, mesos
        const items = list(r.ubyte()), maplePoints = r.int(), got = [];
        for (let n = r.int(); n > 0; n--) got.push({ count: r.short(), pos: r.short(), itemId: r.int() });
        this.emit('csCoupon', { items, maplePoints, got, mesos: r.int() });
      }
      else if (op === 0x8D) { const got = []; for (let n = r.int(); n > 0; n--) got.push({ count: r.short(), pos: r.short(), itemId: r.int() }); this.emit('csMesoBought', got); }
      else if (op === 0x87 || op === 0x91) { const item = readCashItem(r); this.emit('csRing', { item, to: r.string(), itemId: r.int(), count: r.short() }); }
      else if (op === 0x6E) this.emit('csExpired', r.long());
      else if (op === 0x47) { const itemId = r.int(), sn = r.int(); this.emit('csStock', sn, r.int(), itemId); }
      // a failure: the reason, and for 0xBF / 0xC0 (not at this hour / sold out) the SN
      else if (CS_FAILS.has(op)) {
        const reason = r.ubyte(), sn = (reason === 0xBF || reason === 0xC0) && r.available >= 4 ? r.int() : 0;
        this.emit('csError', reason, op, sn);
      }
      else if (op === 0x68) { const pos = r.short(); this.emit('csTaken', pos, readItem(r, false)); }
      else if (op === 0x6A) this.emit('csPut', readCashItem(r));
      else if (op === 0x60) { const type = r.ubyte(); this.emit('csSlots', 'inventory', r.short(), type); }
      else if (op === 0x62) this.emit('csSlots', 'storage', r.short());
      else if (op === 0x64) this.emit('csSlots', 'character', r.short());
      else if (op === 0x9E || op === 0xA0) this.emit('csTransferBought', op === 0x9E ? 'name' : 'world', readCashItem(r));
      else if (op === 0x9B) r.ubyte();
      else if (op === 0x9A) { const sn = r.int(); this.emit('csAccountLimit', sn, r.ubyte()); }   // a one-per-account answer
      // a cash item deleted from the locker (0x85: with the Maple Points it was worth)
      else if (op === 0x6C) this.emit('csDeleted', r.long(), null);
      else if (op === 0x85) { const sn = r.long(); this.emit('csDeleted', sn, r.int()); }
      // a package sent as a gift: to whom, the package, then what it cost
      else if (op === 0x8B) { const to = r.string(), itemId = r.int(); r.short(); r.short(); this.emit('csPackageGift', to, itemId, r.int()); }
      // a gift coupon used: for whom, the items, the Maple Points
      else if (op === 0x5B) { const to = r.string(), items = list(r.ubyte()); this.emit('csCouponGift', to, items, r.int()); }
    });
    // a name change or world transfer: may it go ahead (an error code, then for a transfer the worlds), and is a new name free
    on(S.CASHSHOP_CHECK_NAME_CHANGE_POSSIBLE_RESULT, (r) => { r.int(); const error = r.ubyte(); this.emit('csNameChangeRules', error, r.int()); });
    on(S.CASHSHOP_CHECK_NAME_CHANGE, (r) => { const name = r.string(); this.emit('csNameChecked', name, r.byte()); });
    on(S.CASHSHOP_CHECK_TRANSFER_WORLD_POSSIBLE_RESULT, (r) => {
      r.int(); const error = r.ubyte(), x = r.int(), worlds = [];
      if (r.ubyte()) for (let n = r.int(); n > 0; n--) worlds.push(r.string());
      this.emit('csWorldTransferRules', error, x, worlds);
    });
    // Cash Shop Surprise: 0xE5 the box (cash id, how many are left), the item that came out into the locker, then
    // what it was (item, count, jackpot); 0xE4 too many cash items
    on(S.CASHSHOP_CASH_ITEM_GACHAPON_RESULT, (r) => {
      const mode = r.ubyte();
      if (mode === 0xE4) { this.emit('csSurprise', { failed: true }); return; }
      if (mode !== 0xE5) return;
      const box = r.long(), left = r.int(), item = readCashItem(r);
      const won = r.available >= 6 ? { itemId: r.int(), count: r.ubyte(), jackpot: r.ubyte() !== 0 } : null;
      this.emit('csSurprise', { box, left, item, won });
    });
    // Vicious' Hammer: 0x3D / 0x3E closing (code), otherwise a result (code, hammers used) to show first
    on(S.VICIOUS_HAMMER, (r) => {
      const mode = r.ubyte(), e = { mode, code: r.int() };
      if (mode !== 0x3D && mode !== 0x3E) e.count = r.int();
      this.emit('hammer', e);
    });
    on(S.VEGA_SCROLL, (r) => this.emit('vega', r.ubyte()));
    // Maple Life: the name check (name, 0 free / above 0 taken / below 0 an error), then the creation (result, code)
    on(S.MAPLELIFE_RESULT, (r) => { r.string(); this.emit('mapleLifeName', r.byte()); });
    on(S.MAPLELIFE_ERROR, (r) => { const result = r.ubyte(); this.emit('mapleLifeCreated', result, r.int()); });
    // what hatched from a Pigmy Egg (item, count; no item: the inventory was full); a Gold / Silver box opened
    on(S.INCUBATOR_RESULT, (r) => { const id = r.int(); this.emit('incubated', id, r.short()); });
    on(S.SUCCESS_IN_USE_GACHAPON_BOX, (r) => this.emit('treasureBoxOpened', r.int()));
    // kites and banners: id, item, message, owner, x, y; removed (0 fading, else at once); refused
    on(S.SPAWN_KITE, (r) => this.emit('kite', { id: r.int(), itemId: r.int(), message: r.string(), owner: r.string(), x: r.short(), y: r.short() }));
    on(S.REMOVE_KITE, (r) => { const type = r.ubyte(); this.emit('kiteRemove', type, r.int()); });
    on(S.CANNOT_SPAWN_KITE, () => this.emit('kiteRefused'));
    // a jukebox song: the item, then for a jukebox (510) who played it; -1 ends it
    on(S.PLAY_JUKEBOX, (r) => { const id = r.int(); this.emit('jukebox', id, Math.floor(id / 10000) === 510 ? r.string() : null); });
    on(S.MESO_BAG_SUCCESS, (r) => this.emit('mesoBag', r.int()));
    on(S.MESO_BAG_FAIL, () => this.emit('mesoBag', null));
    // cancelling a name change (0 done, else B 0 unknown / a reason) or a world transfer (0 done, 1 failed, else as before)
    on(S.CANCEL_NAME_CHANGE_RESULT, (r) => { const v = r.ubyte(); this.emit('cancelResult', 1, v, v ? (r.available && r.ubyte() ? r.string() : '') : null); });
    on(S.CANCEL_TRANSFER_WORLD_RESULT, (r) => { const v = r.ubyte(); this.emit('cancelResult', 2, v, v > 1 ? (r.available && r.ubyte() ? r.string() : '') : null); });
    on(S.CANCEL_NAME_CHANGE_BY_OTHER, () => { this.emit('exclusiveAnswered'); this.emit('cancelNotRequested'); });
    on(S.CHALKBOARD, (r) => { const id = r.int(); this.emit('chalkboard', id, r.ubyte() ? r.string() : null); });
    // MAP_TRANSFER_RESULT: your Teleport Rock list after saving (3) or deleting (2) a map - VIP (10 maps) or not (5)
    on(S.MAP_TRANSFER_RESULT, (r) => {
      const mode = r.ubyte();
      if (mode !== 2 && mode !== 3) { this.emit('rockError', mode); return; }
      const vip = r.bool();
      this.emit('rocks', vip, Array.from({ length: vip ? 10 : 5 }, () => r.int()));
    });
    // Avatar Megaphone (539xxxx): who, their four lines, channel, whisper ear, their look; cleared ten seconds on
    on(S.SET_AVATAR_MEGAPHONE, (r) => {
      const itemId = r.int(), name = r.string(), lines = [r.string(), r.string(), r.string(), r.string()];
      const channel = r.int() + 1, ear = r.bool();
      this.emit('avatarMega', { itemId, name, lines, channel, ear, look: readCharLook(r) });
    });
    on(S.CLEAR_AVATAR_MEGAPHONE, () => this.emit('avatarMegaClear'));
    // MapleTV: SEND_TV (a receiver's look follows when flag & 2), REMOVE_TV, ENABLE_TV (an error code), MAPLE_TV_USE_RES (a message)
    on(S.SEND_TV, (r) => {
      const flag = r.ubyte(), type = r.ubyte(), from = readCharLook(r), fromName = r.string(), toName = r.string(), lines = [];
      for (let i = 0; i < 5; i++) lines.push(r.string());
      const seconds = r.int(), to = flag & 2 ? readCharLook(r) : null;
      this.emit('tv', { type, from, fromName, toName, lines, seconds, to });
    });
    on(S.REMOVE_TV, () => this.emit('tvOff'));
    on(S.ENABLE_TV, (r) => { if (r.ubyte()) this.emit('tvError', r.available ? r.ubyte() : 0); });
    on(S.MAPLE_TV_USE_RES, (r) => this.emit('tvResult', r.available ? r.string() : ''));
    // AVATAR_MEGAPHONE_RESULT: 'S' the line is over 15 seconds long, 'T' under level 11, else the server's own text
    on(S.AVATAR_MEGAPHONE_RESULT, (r) => {
      const code = r.ubyte();
      this.emit('avatarMegaResult', code === 0x53 ? 'The waiting line is longer than 15 seconds. \r\nPlease try using it at a later time.'
        : code === 0x54 ? 'This megaphone is only available for \r\ncharacters that are over Level 10.' : r.available ? r.string() : '');
    });
  }
  /** USE_CASH_ITEM: the slot, the item, what that kind of item adds (add(writer)), then the tick. */
  useCashItem(slot, itemId, add = null) {
    const w = new PacketWriter(C.USE_CASH_ITEM).short(slot).int(itemId);
    add?.(w);
    this.send(w.int(Date.now() | 0));
  }
  /** WATER_OF_LIFE: no fields; the server opens the fairy's dialog. */
  waterOfLife() { this.send(new PacketWriter(C.WATER_OF_LIFE)); }
  /**
   * USE_CASH_ITEM for the megaphones: slot, item, then by kind - Megaphone: text; Super: text, ear;
   * Item: text, ear, an item or not (inventory type, slot); Triple: line count (up to the last line written; empty
   * ones before it go as ""), lines, ear; Avatar (539): four lines, ear, your look
   */
  useMegaphone(slot, itemId, { text = '', lines = null, ear = false, item = null, look = null } = {}) {
    const kind = Math.floor(itemId / 1000) % 10;
    this.useCashItem(slot, itemId, (w) => {
      if (Math.floor(itemId / 10000) === 539) { for (let i = 0; i < 4; i++) w.string(lines?.[i] || ''); w.byte(ear ? 1 : 0); if (look) writeCharLook(w, look); }
      else if (kind === 1) w.string(text);
      else if (kind === 2) w.string(text).byte(ear ? 1 : 0);
      else if (kind === 6) { w.string(text).byte(ear ? 1 : 0).byte(item ? 1 : 0); if (item) w.int(item.tab).int(item.slot); }
      else if (kind === 7) {
        const ls = (lines || [text]).slice(0, 3), n = ls[2] ? 3 : ls[1] ? 2 : 1;
        w.byte(n); for (let i = 0; i < n; i++) w.string(ls[i] || ''); w.byte(ear ? 1 : 0);
      }
    });
  }
  /**
   * USE_CASH_ITEM for MapleTV (5075000-5075005): a Megassenger (3-5) adds the ear; the plain kinds a flag (3 with a
   * receiver, else 1); the plain and Heart kinds the receiver; then the five lines
   */
  useMapleTV(slot, itemId, { kind, mega, ear, to, lines }) {
    this.useCashItem(slot, itemId, (w) => {
      if (kind === 0) w.byte(to ? 3 : 1);
      if (mega) w.byte(ear ? 1 : 0);
      if (kind !== 1) w.string(to);
      for (let i = 0; i < 5; i++) w.string(lines[i] || '');
    });
  }
  /** A Chalkboard (537xxxx): its text; CLOSE_CHALKBOARD puts it away. */
  useChalkboard(slot, itemId, text) { this.useCashItem(slot, itemId, (w) => w.string(text)); }
  closeChalkboard() { this.send(new PacketWriter(C.CLOSE_CHALKBOARD)); }
  /** TROCK_ADD_MAP: 1 save the map you are in, 0 delete one; for the VIP list or the regular one */
  /** The Use-tab Teleport Rock (232xxxx): its slot, the item, 0 and the map picked, then the time. */
  /** The Maplemas Party Potion's Transform window: the time, the slot, the item and the name to look like. */
  transform(slot, itemId, name) { this.send(new PacketWriter(C.TRANSFORM).int(Date.now() | 0).short(slot).int(itemId).string(name)); }
  useTeleportRock(slot, itemId, mapId) { this.send(new PacketWriter(C.USE_TELEPORT_ROCK).short(slot).int(itemId).byte(0).int(mapId).int(Date.now() | 0)); }
  rockSave(vip) { this.send(new PacketWriter(C.TROCK_ADD_MAP).byte(1).byte(vip ? 1 : 0)); }
  rockDelete(vip, mapId) { this.send(new PacketWriter(C.TROCK_ADD_MAP).byte(0).byte(vip ? 1 : 0).int(mapId)); }
  /** USE_CASH_ITEM for a Teleport Rock (504xxxx): 0 then a map, or 1 then a character to chase (VIP rocks only) */
  useRock(slot, itemId, { mapId, name }) { this.useCashItem(slot, itemId, (w) => (name ? w.byte(1).string(name) : w.byte(0).int(mapId))); }   // a 0 and 8 bytes, as the client sends it
  /** The Owl of Minerva: OWL_ACTION (5 when its search opens), OWL_WARP (a store's owner and map), the Use-tab owl's search */
  owlAction(mode) { this.send(new PacketWriter(C.OWL_ACTION).byte(mode)); }
  owlWarp(ownerId, mapId) { this.send(new PacketWriter(C.OWL_WARP).int(ownerId).int(mapId)); }
  useOwlItem(slot, itemId, searchId, desc) { this.send(new PacketWriter(C.USE_OWL_ITEM).short(slot).int(itemId).int(searchId).byte(desc ? 1 : 0).int(Date.now() | 0)); }
  /** Cash Shop Surprise: the box's cash id */
  cashShopSurprise(cashId) { this.send(new PacketWriter(C.CASHSHOP_SURPRISE).long(cashId)); }
  /** The Remote Gachapon ticket: the town (0-9) */
  useRemote(itemId, index) { this.send(new PacketWriter(C.USE_REMOTE).int(itemId).int(index)); }
  /** Maple Life: a name to check */
  useMapleLife(name) { this.send(new PacketWriter(C.USE_MAPLELIFE).string(name)); }
  /** Vicious' Hammer: the result shown, sent back */
  useHammer(mode, code) { this.send(new PacketWriter(C.USE_HAMMER).int(mode).int(code)); }
  /** The Cash Shop: entering is a bare ENTER_CASHSHOP, leaving a bare CHANGE_MAP (the server answers with a channel change) */
  enterCashShop() { this.send(new PacketWriter(C.ENTER_CASHSHOP).int(Date.now() | 0)); }
  enterMTS() { this.send(new PacketWriter(C.ENTER_MTS)); }
  leaveCashShop() { this.send(new PacketWriter(C.CHANGE_MAP)); }
  /**
   * MTS_OPERATION: 2 sell at a fixed price (item, slot, quantity, price, then 7 and 1); 0x12 auction (item, slot,
   * quantity, starting bid, buy-now, hours, 1, bid increment); 3 sell to someone's wanted request (inventory type,
   * slot, item, their listing); 4 ask for an item on WANTED (item id, price, quantity, two bytes, comment); 5 a list
   * page (tab, type, page, two bytes, search by, search text); 6 search (tab, type, 0, by, text); then one listing id
   * for 7 cancel a sale, 8 take an item home, 9 / 0x0A put in / take out of the Cart, 0x0B / 0x0D the Offers row's
   * buttons, 0x0C buy from a Buy List, 0x10 buy, 0x11 buy from the Cart, 0x14 buy an auction item now; 0x13 bid
   * (listing, highest bid, added).
   */
  mts(mode, fill) { const w = new PacketWriter(C.MTS_OPERATION).byte(mode); fill?.(w); this.send(w); }
  mtsSell(item, slot, qty, price) { this.mts(2, (w) => writeItemSlot(w, item).int(slot).int(qty).int(price).byte(7).byte(1)); }
  mtsAuction(item, slot, qty, start, buyNow, hours, step) { this.mts(0x12, (w) => writeItemSlot(w, item).int(slot).int(qty).int(start).int(buyNow).byte(hours).byte(1).int(step)); }
  mtsSellWanted(invType, slot, item, id) { this.mts(3, (w) => writeItemSlot(w.byte(invType).int(slot), item).int(id)); }
  mtsWanted(itemId, price, qty, comment) { this.mts(4, (w) => w.int(itemId).int(price).int(qty).byte(0).byte(1).string(comment)); }
  mtsPage(tab, type, page, b1, b2, by, text) { this.mts(5, (w) => w.int(tab).int(type).int(page).byte(b1).byte(b2).int(by).string(text)); }
  mtsSearch(tab, type, by, text) { this.mts(6, (w) => w.int(tab).int(type).int(0).int(by).string(text)); }
  mtsListing(mode, id) { this.mts(mode, (w) => w.int(id)); }
  mtsBid(id, base, added) { this.mts(0x13, (w) => w.int(id).int(base).int(added)); }
  /** The MTS Charge and Check buttons (a plain Cosmic server answers an empty MTS_OPERATION with the balance). */
  mtsCharge() { this.send(new PacketWriter(C.MTS_CHARGE)); }
  mtsCheckCash() { this.send(new PacketWriter(config.cosmic ? C.MTS_OPERATION : C.MTS_CHECK_CASH)); }
  checkCash() { this.send(new PacketWriter(C.CHECK_CASH)); }
  /**
   * CASHSHOP_OPERATION buys (wallet 1 NX credit / 2 maple points / 4 prepaid, each led by a "paid with Maple Points"
   * byte): 3 an item (Maple Life too), 0x1E a package (910xxxx), 6 / 7 an inventory / storage slot item (911xxxx), 8
   * a character slot (5430xxx); 0x20 a meso item (SN 8xxxxxxx). Then 5 wish list, 0xD take out, 0xE put in.
   */
  csBuy(wallet, sn, itemId) {
    const k = Math.floor(itemId / 10000), mp = wallet === 2 ? 1 : 0, w = new PacketWriter(C.CASHSHOP_OPERATION);
    if (Math.floor(sn / 10000000) === 8) w.byte(0x20).int(sn);
    else if (k === 911) w.byte(Math.floor(itemId / 1000) === 9110 ? 7 : 6).byte(mp).int(wallet).byte(1).int(sn);
    else if (Math.floor(itemId / 1000) === 5430) w.byte(8).byte(mp).int(wallet).int(sn);
    else if (k === 910) w.byte(0x1E).byte(mp).int(wallet).int(sn);
    else w.byte(3).byte(mp).int(wallet).int(sn).int(0);
    this.send(w);
  }
  /** The +Slot buttons: 4 more slots for 4,000 NX - an inventory (type 1-4), or storage. */
  csAddSlots(wallet, type) {
    const w = new PacketWriter(C.CASHSHOP_OPERATION).byte(type ? 6 : 7).byte(wallet === 2 ? 1 : 0).int(wallet).byte(0);
    if (type) w.byte(type);
    this.send(w);
  }
  coupon(code) { this.send(new PacketWriter(C.COUPON_CODE).string('').string(code)); }
  /** A gift: paid from NX Prepaid, confirmed with the account's birthday (YYYYMMDD) */
  csGift(birthday, sn, to, message) { this.send(new PacketWriter(C.CASHSHOP_OPERATION).byte(4).int(birthday).int(sn).string(to).string(message)); }
  /** A gift from someone's wish list: mode 4, or 0x1D / 0x23 for rings (with the paying wallet, 4 NX Prepaid) and 0x1F for packages. */
  csWishGift(mode, birthday, sn, to, message) {
    const w = new PacketWriter(C.CASHSHOP_OPERATION).byte(mode).int(birthday);
    if (mode !== 4 && mode !== 0x1F) w.int(4);
    this.send(w.int(sn).string(to).string(message));
  }
  /** A name change / world transfer asks first whether it may go ahead: character id, birthday */
  nameTransfer(cid, birthday) { this.send(new PacketWriter(C.NAME_TRANSFER).int(cid).int(birthday)); }
  worldTransfer(cid, birthday) { this.send(new PacketWriter(C.WORLD_TRANSFER).int(cid).int(birthday)); }
  checkNewName(name) { this.send(new PacketWriter(C.CHECK_CHAR_NAME).string(name)); }
  /** Asks whether a one-per-account item may still be bought (sn 0: the account-wide answer). */
  csLimitQuery(sn) { this.send(new PacketWriter(C.CASHSHOP_OPERATION).byte(0x28).int(sn)); }
  csNameChange(sn, oldName, newName) { this.send(new PacketWriter(C.CASHSHOP_OPERATION).byte(0x2E).int(sn).string(oldName).string(newName)); }
  csWorldTransfer(sn, world) { this.send(new PacketWriter(C.CASHSHOP_OPERATION).byte(0x31).int(sn).int(world)); }
  /** A ring for a partner: 0x1D a couple ring, 0x23 a friendship ring; birthday, wallet (1 NX Credit / 4 NX Prepaid), SN, partner, message */
  csBuyRing(op, birthday, wallet, sn, to, message) {
    this.send(new PacketWriter(C.CASHSHOP_OPERATION).byte(op).int(birthday).int(wallet).int(sn).string(to).string(message));
  }
  /**
   * NOTE_ACTION 1: the notes discarded: how many, how many are type 3, your free Etc slots, then each id with its type
   * (a type 3 one, while slots last, adds the number before its text's "_").
   */
  /** NOTE_ACTION 0: a gift's thank-you note to its sender (the reply, the gift's place in the list, its cash serial). */
  giftReply(sender, reply, index, cashId) { this.send(new PacketWriter(C.NOTE_ACTION).byte(0).string(sender).string(reply).byte(1).int(index).long(cashId ?? 0)); }
  discardNotes(notes, freeEtc = 0) {
    const w = new PacketWriter(C.NOTE_ACTION).byte(1).byte(notes.length).byte(notes.filter((n) => n.fame === 3).length).byte(freeEtc);
    let slots = freeEtc;
    for (const n of notes) {
      if (n.fame === 3 && slots <= 0) continue;   // a wedding invitation with no Etc slot for it: left out, as the client does
      w.int(n.id).byte(n.fame);
      if (n.fame === 3) { w.int(parseInt(String(n.text).split('_')[0], 10) || 0); slots--; }
    }
    this.send(w);
  }
  csWish(sns) { const w = new PacketWriter(C.CASHSHOP_OPERATION).byte(5); for (let i = 0; i < 10; i++) w.int(sns[i] || 0); this.send(w); }
  csTake(cashId, type, slot) { this.send(new PacketWriter(C.CASHSHOP_OPERATION).byte(0x0D).long(cashId).byte(type).short(slot)); }
  csPut(cashId, type) { this.send(new PacketWriter(C.CASHSHOP_OPERATION).byte(0x0E).long(cashId).byte(type)); }
}
