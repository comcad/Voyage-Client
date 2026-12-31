/**
 * Trading and shops: trades and cash trades, personal shops, hired merchants, minigame rooms, NPC and admin shops, storage, Duey and Fredrick.
 *
 * These are ChannelSession's own methods, kept in a class of their own by subject: channel.js copies them onto
 * ChannelSession, so `this` in them is the session.
 */
import { PacketWriter } from '../packet.js';
import { C, S } from '../opcodes.js';
import { readCharLook, readItem, readBox } from '../proto.js';
import { hasRechargeBlock, isRechargeable } from '../../items/recharge.js';

/** A game record: an unused int, wins, ties, losses, points. */
function readGameRecord(r) { r.int(); return { wins: r.int(), ties: r.int(), losses: r.int(), points: r.int() }; }
/** ROOM for an Omok / Match Card room: capacity, your slot, the players (look, name), their records, title, piece, tournament. */
function readGameRoom(r, type) {
  const room = { type, capacity: r.ubyte(), mySlot: r.ubyte(), users: [null, null], records: [null, null] };
  for (let slot = r.byte(); slot >= 0; slot = r.byte()) { const look = readCharLook(r); room.users[slot] = { look, name: r.string() }; }
  for (let slot = r.byte(); slot >= 0; slot = r.byte()) room.records[slot] = readGameRecord(r);
  room.title = r.string(); room.piece = r.ubyte(); room.tournament = r.ubyte();
  if (room.tournament && r.available) room.round = r.ubyte();
  return room;
}
/** The stock: per item its bundles left, how many in a bundle, the bundle's price and the item itself. */
function readShopItems(r) {
  return Array.from({ length: r.ubyte() }, () => ({ bundles: r.short(), perBundle: r.short(), price: r.int(), item: readItem(r, false) }));
}
/**
 * ROOM type 5 (getHiredMerchant): your slot, the merchant item, visitors, the notes left while away, the owner's name - then, for the
 * owner only, opening time, sales and stored mesos - the title, and the stock (an empty one adds a 0 byte).
 */
function readMerchantRoom(r, selfName) {
  r.ubyte();
  const slot = r.short(), itemId = r.int(); r.string();
  const people = [];
  for (let s = r.ubyte(); s !== 0xFF; s = r.ubyte()) people.push({ slot: s, look: readCharLook(r), name: r.string() });
  // what visitors said while the owner was away (the owner's copy only): "name : text" and the seat it came from
  const notes = [];
  for (let n = r.short(); n > 0; n--) notes.push({ text: r.chat(), slot: r.ubyte() });
  const owner = r.string(), mine = owner === selfName, sold = [];
  let firstTime = false, elapsed = 0, received = 0;
  if (mine) {
    elapsed = r.int(); firstTime = r.bool();           // how long it has been open (ms), and a store not opened yet
    for (let n = r.ubyte(); n > 0; n--) sold.push({ id: r.int(), qty: r.short(), mesos: r.int(), buyer: r.string() });
    received = r.int();               // what the merchant holds for you
  }
  const title = r.string(); r.ubyte();
  const mesos = r.int();            // the owner: what the merchant has earned; a visitor: their own
  const n = r.ubyte();
  const items = n ? Array.from({ length: n }, () => ({ bundles: r.short(), perBundle: r.short(), price: r.int(), item: readItem(r, false) })) : (r.ubyte(), []);
  return { merchant: true, itemId, ownerName: owner, slot: mine ? 0 : slot, firstTime, elapsed, received, mesos, sold, people, title, items, notes };
}
/** ROOM type 4 (getPlayerShop): max visitors, your slot (0 owner), sales so far, owner and visitors, title, stock. */
function readShopRoom(r) {
  r.ubyte();
  const slot = r.ubyte(), sold = [];
  r.ubyte();   // the owner's seat (0): a player shop's room has no sold list
  const people = [{ slot: 0, look: readCharLook(r), name: r.string() }];
  for (let s = r.ubyte(); s !== 0xFF; s = r.ubyte()) people.push({ slot: s, look: readCharLook(r), name: r.string() });
  const title = r.string();
  r.ubyte();
  return { slot, sold, people, title, items: readShopItems(r) };
}

export class ChannelTrade {
  /** What the server sends about this part of the game: each packet's reader, registered on the connection. */
  _registerTrade() {
    const on = (op, fn) => this.conn.on(op, fn);
    // trading mesos past the daily limit (0: the notice); either way the request is answered
    on(S.TRADE_MONEY_LIMIT, (r) => { const flag = r.available ? r.ubyte() : 1; this.emit('exclusiveAnswered'); if (flag === 0) this.emit('tradeMoneyLimit'); });
    // PARCEL (Duey): 8 the parcels waiting for you (opens Duey), 0x17 one was taken or deleted, 0x19 / 0x1B a parcel
    // arrived for you, anything else a result code (0x12 sent, 0x0A not enough mesos, 0x0C no such character...)
    // PARCEL: 8 Duey opens (quick byte, the parcels, then the expired ones), 0x17 claimed / deleted (id, 3 deleted),
    // 0x18 one more parcel, 0x19 / 0x1B one arrived (sender, quick), 0x1A the Quick Delivery Ticket's window,
    // anything else a result code
    const parcel = (r) => {
      const p = { id: r.int(), sender: r.paddedString(13), mesos: r.int(), sent: r.long(), quick: r.int() !== 0, message: r.paddedString(200) };
      r.ubyte();
      if (r.ubyte()) p.item = readItem(r, false);
      return p;
    };
    on(S.PARCEL, (r) => {
      const op = r.ubyte();
      if (op === 8) {
        const quick = r.ubyte() !== 0, list = [], expired = [];
        for (let n = r.ubyte(); n > 0; n--) list.push(parcel(r));
        if (r.available) for (let n = r.ubyte(); n > 0; n--) expired.push(parcel(r));
        this.emit('duey', { op: 'open', mode: quick ? 2 : 0, list, expired });
      } else if (op === 0x17) { const id = r.int(); this.emit('duey', { op: 'gone', id, result: r.available ? r.ubyte() : 4 }); }
      else if (op === 0x18) this.emit('duey', { op: 'added', parcel: parcel(r) });
      else if (op === 0x19) this.emit('duey', { op: 'arrived', from: r.string(), quick: r.bool() });
      else if (op === 0x1B) this.emit('duey', { op: 'arrived', from: '', quick: r.available ? r.bool() : false });
      else if (op === 0x1A) this.emit('duey', { op: 'open', mode: 1, list: [], expired: [] });
      else this.emit('duey', { op: 'result', code: op });
    });
    // CHALKBOARD: someone holds up a chalkboard (1, its text) or puts it away (0)
    // the Owl of Minerva: 7 the most-searched items; 6 the stores selling one (an NPC price, then each store row)
    on(S.SHOP_SCANNER_RESULT, (r) => {
      const mode = r.ubyte();
      if (mode === 7) { const ids = []; for (let n = r.ubyte(); n > 0; n--) ids.push(r.int()); this.emit('owlPopular', ids); return; }
      if (mode !== 6) return;
      const npcPrice = r.int(), itemId = r.int(), rows = [];
      for (let n = r.int(); n > 0; n--) {
        const row = { owner: r.string(), mapId: r.int(), title: r.string(), bundles: r.int(), perBundle: r.int(), price: r.int(), ownerId: r.int(), channel: r.byte() };
        if (r.ubyte() === 1) row.item = readItem(r, false);
        rows.push(row);
      }
      this.emit('owlResults', { npcPrice, itemId, rows });
    });
    on(S.SHOP_LINK_RESULT, (r) => this.emit('owlLink', r.ubyte()));
    // Hired Merchants on the map (spawnHiredMerchantBox / updateHiredMerchantBox / removeHiredMerchantBox)
    on(S.SPAWN_HIRED_MERCHANT, (r) => {
      const owner = r.int(), itemId = r.int(), x = r.short(), y = r.short(), fh = r.short();   // fh: the floor it stands on (0 from a server that doesn't say)
      const name = r.string(); r.ubyte();
      const oid = r.int(), title = r.string(), permit = r.ubyte(), players = r.ubyte(), max = r.ubyte();
      this.emit('merchantSpawn', { owner, itemId, x, y, fh, name, oid, title, permit, players, max });
    });
    on(S.UPDATE_HIRED_MERCHANT, (r) => {
      const owner = r.int(); r.ubyte();
      const oid = r.int(), title = r.string(), permit = r.ubyte(), players = r.ubyte(), max = r.ubyte();
      this.emit('merchantUpdate', owner, { oid, title, permit, players, max });
    });
    on(S.DESTROY_HIRED_MERCHANT, (r) => this.emit('merchantRemove', r.int()));
    // FREDRICK: 0x23 his store bank (the NPC, the slots, a flag block, then the mesos and each inventory's items as the
    // flags say), 0x26 not available now. FREDRICK_MESSAGE: what came of GET ALL.
    on(S.FREDRICK, (r) => {
      const op = r.ubyte();
      if (op === 0x23) {
        const npc = r.int(), slots = r.ubyte(), flags = r.bytes(8)[0], items = [];
        const mesos = flags & 2 ? r.int() : 0;
        for (const f of [4, 8, 0x10, 0x20, 0x40]) if (flags & f) for (let n = r.ubyte(); n > 0; n--) items.push(readItem(r, false));
        this.emit('fredrick', { op: 'open', npc, slots, mesos, items });
      } else if (op === 0x24) { const days = r.int(); this.emit('fredrick', { op: 'fee', days, fee: r.int() }); }   // the storing fee, asked before GET ALL goes on
      else if (op === 0x25) { const npc = r.int(), map = r.int(); this.emit('fredrick', { op: 'elsewhere', npc, map, channel: r.ubyte() }); }   // your store is open somewhere
      else if (op === 0x26) this.emit('fredrick', { op: 'unavailable' });
    });
    on(S.FREDRICK_MESSAGE, (r) => this.emit('fredrick', { op: 'result', code: r.ubyte() }));
    // ENTRUSTED_SHOP_CHECK_RESULT: 7 you may open a merchant, 9 Fredrick still holds your goods, 0x10 yours is open in another channel
    on(S.ENTRUSTED_SHOP_CHECK_RESULT, (r) => {
      const mode = r.ubyte(), e = { mode };
      if (mode === 8) { e.room = r.int(); e.channel = r.ubyte(); }
      else if (mode === 13) e.value = r.int();
      else if (mode === 14) e.ok = r.ubyte() !== 0;
      else if (mode === 16) { r.int(); e.channel = r.ubyte(); }
      else if (mode === 17) { e.a = r.int(); e.b = r.short(); e.c = r.bytes(8); }
      else if (mode === 18) { e.show = r.ubyte(); if (e.show) e.text = r.string(); }
      this.emit('merchantCheck', e);
    });
    on(S.UPDATE_CHAR_BOX, (r) => { const id = r.int(); this.emit('charBox', id, readBox(r)); });
    // ---- trading and player shops (PLAYER_INTERACTION): the room type the last ROOM opened decides
    // what the shared VISIT / EXIT / CHAT ops mean (3 trade, 4 player shop)
    on(S.PLAYER_INTERACTION, (r) => {
      const op = r.ubyte();
      // a cash trade's birthday step answered (0x0E, room type 6): 0 inviting (then the target), 4 invited (then the
      // invitation and a flag, with a short and 8 bytes when it's set); not ok asks for the birthday again
      if (op === 0x0E && r.b[r.pos + 1] === 6) {
        const e = { action: r.ubyte(), type: r.ubyte(), ok: r.ubyte() !== 0 };
        if (e.action === 0) e.value = r.int();
        else if (e.action === 4) { e.value = r.int(); e.f = r.ubyte(); if (e.f) { e.s = r.short(); e.buf = r.bytes(8); } }
        this.emit('cashTradeBirthday', e);
        return;
      }
      if ((this.roomType === 4 || this.roomType === 5) && this.shopOp(op, r)) return;
      if ((this.roomType === 1 || this.roomType === 2) && op !== 5 && op !== 3) { this.gameOp(op, r); return; }
      if (op === 5) {                                     // ROOM
        const type = r.ubyte();
        if (type === 0) { this.emit('roomError', r.ubyte()); return; }
        this.roomType = type;
        if (type === 1 || type === 2) { this.emit('gameRoom', readGameRoom(r, type)); return; }
        if (type === 4) { this.emit('shopOpen', readShopRoom(r)); return; }
        if (type === 5) { this.emit('shopOpen', readMerchantRoom(r, this.selfName)); return; }
        if (type !== 3 && type !== 6) return;   // 6 a cash trade
        r.ubyte();
        const me = r.ubyte();
        let partner = null, look = null;
        if (me === 1) { r.ubyte(); look = readCharLook(r); partner = r.string(); }
        this.emit('tradeOpen', { slot: me, partner, look, cash: type === 6 });
      } else if (op === 3) {                              // an invitation's answer: 1 not found, 2 busy, 3 declined, 4 not accepting
        const code = r.ubyte();
        this.emit('inviteReply', code, code >= 2 && code <= 4 && r.available >= 2 ? r.string() : '');
      } else if (op === 2) {                              // INVITE
        const type = r.ubyte();   // 3 a trade, 6 a cash item trade
        if (type === 3 || type === 6) { const name = r.string(); this.emit('tradeInvite', name, r.available >= 4 ? r.int() : 0, type === 6); }
      } else if (op === 4) {                              // VISIT: partner joined
        r.ubyte(); const look = readCharLook(r); this.emit('tradePartner', r.string(), look);
      } else if (op === 0x0F) {                           // SET_ITEMS: 0 yours, 1 partner's
        const side = r.ubyte(), slot = r.ubyte();
        this.emit('tradeItem', side, slot, readItem(r, false));
      } else if (op === 0x10) this.emit('tradeMeso', r.ubyte(), r.int());
      else if (op === 0x11) this.emit('tradeConfirm');
      else if (op === 0x0A) { r.ubyte(); this.emit('tradeEnd', r.available ? r.ubyte() : 2); }
      else if (op === 6 && r.ubyte() === 8) { const slot = r.ubyte(); this.emit('tradeChat', r.chat(), slot); }
    });
    // OPEN_NPC_SHOP: prices (mesos, Perfect Pitch), period, level limit, then a star's unit price or the bundle size, and the buy limit
    on(S.OPEN_NPC_SHOP, (r) => {
      const npc = r.int(); const items = [];
      for (let n = r.short(); n > 0; n--) {
        const it = { id: r.int(), price: r.int(), token: r.int(), period: r.int(), levelLimit: r.int() };
        it.recharge = isRechargeable(it.id);
        if (hasRechargeBlock(it.id)) { it.unitPrice = r.v.getFloat64(r.pos, true); r.skip(8); it.quantity = 0; }
        else it.quantity = r.short();
        it.max = r.short();
        items.push(it);
      }
      this.emit('shop', { npc, items });
    });
    // CONFIRM_SHOP_TRANSACTION: 0x0E / 0x0F carry a level, 0x11 maybe a message
    on(S.CONFIRM_SHOP_TRANSACTION, (r) => {
      const code = r.ubyte();
      const extra = code === 0x0E || code === 0x0F ? r.int() : code === 0x11 && r.available && r.ubyte() ? r.string() : null;
      this.emit('shopResult', code, extra);
    });
    // ADMIN_SHOP: an NPC's own shop, each row { sn, id, price (above 0 you buy it, else the NPC buys it for that), off
    // (not traded now), max (the most at once) }, then whether leaving asks what else you want
    on(S.ADMIN_SHOP, (r) => {
      const npc = r.int(), items = [];
      for (let n = r.ushort(); n > 0; n--) items.push({ sn: r.int(), id: r.int(), price: r.int(), off: r.ubyte() !== 0, max: r.ushort() });
      this.emit('adminShop', { npc, items, wish: r.ubyte() !== 0 });
    });
    // ADMIN_SHOP_MESSAGE: [4][code], how a trade there went
    on(S.ADMIN_SHOP_MESSAGE, (r) => { if (r.ubyte() === 4) this.emit('adminShopResult', r.ubyte()); });
    // STORAGE: 0x16 open, 0x0D stored / 0x09 taken out (that type's items), 0x0F arranged, 0x13 mesos, else an error
    on(S.STORAGE, (r) => {
      const op = r.ubyte(), items = () => { const out = []; for (let n = r.ubyte(); n > 0; n--) out.push(readItem(r, false)); return out; };
      if (op === 0x16) {
        const npc = r.int(), slots = r.ubyte(); r.short(); r.short(); r.int();
        const meso = r.int(); r.short();
        this.emit('storageOpen', { npc, slots, meso, items: items() });
      } else if (op === 0x0D || op === 0x09) {
        r.ubyte(); const bits = r.short(); r.short(); r.int();
        this.emit('storageItems', Math.log2(bits) - 1, items());
      } else if (op === 0x0F) { r.ubyte(); r.ubyte(); r.skip(10); this.emit('storageAll', items()); }
      else if (op === 0x13) { r.ubyte(); r.short(); r.short(); r.int(); this.emit('storageMeso', r.int()); }
      else this.emit('storageError', op);
    });
  }
  /** Player shop room ops (the game server's PlayerShop / PacketCreator.getPlayerShop*). Returns whether it was one. */
  shopOp(op, r) {
    if (op === 0x19) { const mesos = this.roomType === 5 ? r.int() : undefined; this.emit('shopItems', readShopItems(r), mesos); return true; }   // UPDATE_MERCHANT: (mesos) the stock
    if (op === 0x2A) { this.roomType = 0; this.emit('shopClosed', 0, r.available ? r.ubyte() : null); return true; }   // REAL_CLOSE_MERCHANT: closed, and what came back
    if (op === 0x1A) { this.emit('shopSold', r.ubyte(), r.short(), r.string()); return true; } // UPDATE_PLAYERSHOP: sold (owner)
    if (op === 0x18) { this.emit('shopBuyResult', r.ubyte()); return true; }                 // a purchase's failure, by code
    if (op === 0x1B) { const count = r.ubyte(); this.emit('shopRowGone', count, r.short()); return true; }   // one row taken off
    // a Hired Merchant's owner: ORGANIZE's answer (its mesos, sold-out rows dropped), the mesos withdrawn, the visit list
    // (name, ms there) and the blacklist
    if (op === 0x28) { this.emit('shopOrganized', r.int()); return true; }
    if (op === 0x2C) { this.emit('shopMesoTaken'); return true; }
    if (op === 0x2E) { const list = []; for (let n = r.short(); n > 0; n--) list.push({ name: r.string(), ms: r.int() }); this.emit('shopVisits', list); return true; }
    if (op === 0x2F) { const list = []; for (let n = r.short(); n > 0; n--) list.push(r.string()); this.emit('shopBlacklist', list); return true; }
    if (op === 4) { const slot = r.ubyte(), look = readCharLook(r); this.emit('shopVisitor', slot, r.string(), look); return true; }
    if (op === 6 && r.ubyte() === 8) { const slot = r.ubyte(); this.emit('shopChat', slot, r.chat()); return true; }
    if (op === 0x0A) {                                                   // a visitor left, or the shop closed on you
      // getPlayerShopRemoveVisitor: short slot (slot, 0); shopErrorMessage: type, reason (non-zero); nothing: you left.
      // A merchant's hiredMerchantVisitorLeave is a single byte slot.
      if (this.roomType === 5 && r.available === 1) { this.emit('shopLeft', r.ubyte()); return true; }
      const a = r.available >= 1 ? r.ubyte() : 0, b = r.available >= 1 ? r.ubyte() : 0;
      if (a && !b) this.emit('shopLeft', a);
      else { this.roomType = 0; this.emit('shopClosed', b); }
      return true;
    }
    return false;
  }
  /** An Omok / Match Card room's ops while you are in one. */
  gameOp(op, r) {
    const e = { op };
    if (op === 4) { e.slot = r.ubyte(); e.look = readCharLook(r); e.name = r.string(); e.record = r.available >= 20 ? readGameRecord(r) : null; }
    else if (op === 6) { const kind = r.ubyte(); if (kind === 7) { e.system = r.ubyte(); e.name = r.string(); } else { e.slot = r.ubyte(); e.text = r.chat(); } }
    else if (op === 9) { e.slot = r.ubyte(); e.look = readCharLook(r); }
    else if (op === 0x0A) { e.slot = r.ubyte(); if (r.available) e.reason = r.ubyte(); }
    else if (op === 0x37) { e.accepted = r.ubyte() !== 0; if (e.accepted) { e.count = r.ubyte(); e.slot = r.ubyte(); } }
    else if (op === 0x3D) { e.slot = r.ubyte(); if (this.roomType === 2) { e.cards = []; for (let n = r.ubyte(); n > 0; n--) e.cards.push(r.int()); } }
    else if (op === 0x3E) { e.type = r.ubyte(); if (e.type !== 1) e.winner = r.ubyte(); e.records = [readGameRecord(r), readGameRecord(r)]; }
    else if (op === 0x3F) e.slot = r.ubyte();
    else if (op === 0x40) { e.x = r.int(); e.y = r.int(); e.color = r.ubyte(); }
    else if (op === 0x41) e.code = r.ubyte();
    else if (op === 0x44) { e.turn = r.ubyte(); e.index = r.ubyte(); if (e.turn === 0) { e.firstIndex = r.ubyte(); e.result = r.ubyte(); } }
    if (op === 0x0A && e.slot !== undefined && e.reason !== undefined) this.roomType = 0;
    this.emit('gameOp', e);
  }
  /** PLAYER_INTERACTION ops of a game room (with what `add` writes after the op). */
  roomOp(op, add = null) { const w = new PacketWriter(C.PLAYER_INTERACTION).byte(op); add?.(w); this.send(w); if (op === 0x0A) this.roomType = 0; }
  /** CREATE an Omok (1) / Match Card (2) room: title, password (if any), stone set or size */
  gameCreate(type, title, hasPw, pw, piece) {
    const w = new PacketWriter(C.PLAYER_INTERACTION).byte(0).byte(type).string(title).byte(hasPw ? 1 : 0);
    if (hasPw) w.string(pw);
    this.send(w.byte(piece));
  }
  /** VISIT a game room from its balloon: its id, then the password when it has one */
  gameVisit(sn, pw) {
    const w = new PacketWriter(C.PLAYER_INTERACTION).byte(4).int(sn).byte(pw != null ? 1 : 0);
    if (pw != null) w.string(pw);
    this.send(w.byte(0));
  }
  /** CREATE type 4 (a Shop Permit) or 5 (a Hired Merchant): the title and the item that opens it */
  pshopCreate(title, itemId, type = 4) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0).byte(type).string(title).byte(0).short(0).int(itemId)); }
  pshopVisit(oid) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(4).int(oid).byte(0).byte(0)); }   // (no password, then a 0, as the client sends it)
  /** VISIT a Hired Merchant: the client adds two 0 bytes. */
  merchantVisit(oid) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(4).int(oid).byte(0).byte(0)); }
  pshopOpenStore() { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x0B).byte(1)); }
  pshopOpenCash(type, birthday) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x0E).byte(0x0B).byte(type).int(birthday)); }
  /** ADD_ITEM: inventory tab, slot, how many bundles, how many in each, the price of one bundle */
  /** An item put up: 0x16 in a player shop, 0x21 in a Hired Merchant. */
  pshopPut(tab, slot, bundles, perBundle, price, merchant = false) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(merchant ? 0x21 : 0x16).byte(tab).short(slot).short(bundles).short(perBundle).int(price)); }
  pshopRemove(index) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x1B).short(index)); }
  /** A row bought: 0x17 in a player shop, 0x22 in a Hired Merchant, with the bundles and the item's check value. */
  pshopBuy(index, bundles, merchant = false, check = 0) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(merchant ? 0x22 : 0x17).byte(index).short(bundles).int(check)); }
  pshopExit() { this.roomType = 0; this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x0A)); }
  /** DUEY_ACTION: 2 send (an item and / or mesos to a character), 4 take a parcel, 5 delete one, 7 close Duey */
  /** DUEY_ACTION 2: tab, slot, how many, mesos, to; then 0, or for a quick send 1, its message and the coupon's slot */
  dueySend({ tab = 0, slot = 0, qty = 0, mesos = 0, to, quick = false, message = '', ticket = 0 }) {
    const w = new PacketWriter(C.DUEY_ACTION).byte(2).byte(tab).short(slot).short(qty).int(mesos).string(to);
    if (quick) w.byte(1).string(message).int(ticket); else w.byte(0);
    this.send(w);
  }
  /** DUEY_ACTION 0: the arrival balloon's O asks Duey to open */
  dueyOpen() { this.send(new PacketWriter(C.DUEY_ACTION).byte(0).int(-1).int(2)); }
  dueyTake(id) { this.send(new PacketWriter(C.DUEY_ACTION).byte(4).int(id)); }
  dueyDelete(id) { this.send(new PacketWriter(C.DUEY_ACTION).byte(5).int(id)); }
  dueyClose() { this.send(new PacketWriter(C.DUEY_ACTION).byte(7)); }
  merchantRequest() { this.send(new PacketWriter(C.HIRED_MERCHANT_REQUEST).byte(0).int(0).int(0)); }
  /** The Store Remote Controller: its slot */
  remoteStore(slot) { this.send(new PacketWriter(C.REMOTE_STORE).short(slot)); }
  /** Managing your store from afar: the birthday code, then what the server gave */
  manageStore(birthday, a, b, c) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x0E).byte(4).byte(5).int(birthday).int(a).byte(1).short(b).bytes(c)); }
  merchantTakeBack(index) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x26).short(index)); }
  merchantOrganize() { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x28)); }
  merchantClose() { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x29)); }
  merchantLeave() { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x27)); }
  /** A Hired Merchant's owner: withdraw its mesos (2B), ask for the visit list (2E) or the blacklist (2F), add (30) or remove (31) a name. */
  merchantMeso() { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x2B)); }
  merchantVisits() { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x2E)); }
  merchantBlacklist() { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x2F)); }
  merchantBlacklistAdd(name) { if (name) this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x30).string(name)); }
  merchantBlacklistRemove(name) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x31).string(name)); }
  /** A shop's owner bans the visitor in a slot (1C), or the hour-long stay runs out (1D). */
  pshopBan(slot, name) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x1C).byte(slot).string(name)); }
  pshopStayOver(slot, name) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x1D).byte(slot).string(name)); }
  /** OPEN STORE first sends your own blacklist's names. */
  pshopBlacklistNames(names) { const w = new PacketWriter(C.PLAYER_INTERACTION).byte(0x1E).short(names.length); for (const n of names) w.string(n); this.send(w); }
  /** PLAYER_INTERACTION: 0 create (type 3 = trade), 2 invite, 3 decline, 4 visit, 6 chat, 0xA exit, 0xF item, 0x10 meso, 0x11 confirm */
  tradeStart(cid) {
    this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0).byte(3).byte(0));   // create a trade room: 0, 3, 0, as the client sends it
    this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(2).int(cid));
  }
  /** A trade invitation taken: visit (4) its room, then two zero bytes. */
  tradeAccept(id = 0) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(4).int(id).byte(0).byte(0)); }
  /** A trade invitation turned down (3): 3 declined, 4 not taking them (Game Option, Blacklist). */
  tradeDecline(id = 0, reason = 3) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(3).int(id).byte(reason)); }
  tradeItem(tab, pos, qty, slot) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x0F).byte(tab).short(pos).short(qty).byte(slot)); }
  tradeMeso(v) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x10).int(v)); }
  /** TRADE (0x11), and the partner's confirmation answered (0x14): item ids, each with a checksum Voyage doesn't make (0). */
  tradeConfirm(ids = []) { const w = new PacketWriter(C.PLAYER_INTERACTION).byte(0x11).byte(ids.length); for (const id of ids) w.int(id).int(0); this.send(w); }
  tradeTransaction(ids = []) { const w = new PacketWriter(C.PLAYER_INTERACTION).byte(0x14).byte(ids.length); for (const id of ids) w.int(id).int(0); this.send(w); }
  /**
   * A cash trade: /CashTrade asks with the target alone (0x0E, 0, 6); the birthday follows when the server asks
   * (0x0E, action, 6, birthday, then the target or the invitation); once it's right, the room (create 6) and the
   * invitation, or the visit. The one invited answers with the birthday and the invitation (0x0E, 4, 6).
   */
  cashTradeAsk(cid) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x0E).byte(0).byte(6).int(cid)); }
  cashTradeBirthday(e, birthday) {
    const w = new PacketWriter(C.PLAYER_INTERACTION).byte(0x0E).byte(e.action).byte(6).int(birthday).int(e.value);
    if (e.action === 4) { w.byte(e.f || 0); if (e.f) w.short(e.s).bytes(e.buf); }
    this.send(w);
  }
  cashTradeAccept(birthday, sn) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x0E).byte(4).byte(6).int(birthday).int(sn).byte(0)); }
  cashTradeStart(cid) {
    this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0).byte(6).byte(0));
    this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(2).int(cid));
  }
  tradeVisit(sn, f = 0, sh = 0, buf = null) {
    const w = new PacketWriter(C.PLAYER_INTERACTION).byte(4).int(sn).byte(0).byte(f);
    if (f) w.short(sh).bytes(buf);
    this.send(w);
  }
  tradeChat(text) { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(6).chat(text)); }
  tradeExit() { this.send(new PacketWriter(C.PLAYER_INTERACTION).byte(0x0A)); }
  /** FREDRICK_ACTION: 0x1A take everything back, 0x1C his window closed. */
  fredrick(op) { this.send(new PacketWriter(C.FREDRICK_ACTION).byte(op)); }
  shopRecharge(slot) { this.send(new PacketWriter(C.NPC_SHOP).byte(2).short(slot)); }

  shopBuy(slot, id, qty, price) { this.send(new PacketWriter(C.NPC_SHOP).byte(0).short(slot).int(id).short(qty).int(price)); }
  shopSell(slot, id, qty) { this.send(new PacketWriter(C.NPC_SHOP).byte(1).short(slot).int(id).short(qty)); }
  shopClose() { this.send(new PacketWriter(C.NPC_SHOP).byte(3)); }
  /** An NPC's own shop: 0 its list again, 1 a trade (the row, how many, your slot when selling), 2 closed, 3 what you want. */
  adminShopList(npc) { this.send(new PacketWriter(C.ADMIN_SHOP).byte(0).int(npc)); }
  adminShopTrade(sn, count, slot) { this.send(new PacketWriter(C.ADMIN_SHOP).byte(1).int(sn).short(count).short(slot)); }
  adminShopClose() { this.send(new PacketWriter(C.ADMIN_SHOP).byte(2)); }
  adminShopWish(id) { this.send(new PacketWriter(C.ADMIN_SHOP).byte(3).int(id)); }
  storageTakeOut(type, slot) { this.send(new PacketWriter(C.STORAGE).byte(4).byte(type).byte(slot)); }
  storageStore(pos, id, qty) { this.send(new PacketWriter(C.STORAGE).byte(5).short(pos).int(id).short(qty)); }
  storageArrange() { this.send(new PacketWriter(C.STORAGE).byte(6)); }
  storageMeso(v) { this.send(new PacketWriter(C.STORAGE).byte(7).int(v)); }
  storageClose() { this.send(new PacketWriter(C.STORAGE).byte(8)); }
}
