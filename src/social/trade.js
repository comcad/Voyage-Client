/**
 * Trading and shops: trades, NPC and player shops, hired merchants, Duey, the admin shop, and minigame rooms.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { Anim } from '../world/anim.js';
import { localTalk, AdminShopWin, ADMIN_CLOSED } from '../ui/npc/dialogs.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { MegaphoneWin } from '../ui/cash/megaphone.js';
import { notifyParcel } from '../ui/hud/notifier.js';
import { DueyWin } from '../ui/trade/duey.js';
import { WishWin } from '../ui/cash/owl.js';
import { MinigameCreateWin, MinigameRoomWin } from '../ui/events/minigame.js';
import { snapPx } from '../render/view.js';
import { config } from '../app/config.js';
import { SINGLE_WINS } from '../game/shared.js';

export class GameTrade {
  requestTrade(rp) { if (this.tradeWin) { this.notice('You are already trading.'); return; } this.net?.tradeStart(rp.id); }

  /** A Shop Permit: name the shop, then the server opens its room (only in the Free Market rooms). */
  async openShop(permit) {
    if (this.player.morph) { this.transformRefusal(); return; }   // not while morphed
    if (this.playerShop || this.tradeWin) return;
    const title = await this.windows.askText('Enter the title of your shop.', `${this.player.name}'s shop`, { max: 25, width: 200 });
    if (title?.trim()) this.net?.pshopCreate(title.trim(), permit);
  }
  /** A trade or shop room's chat line: refused for a curse word, or by the chat checks (repeats, too many lines), else sent. */
  async roomChat(text) {
    if (await this.cursed(text)) { this.windows.notice('Cursing is not allowed.'); return; }
    if (this.statusBar?.canSay && !this.statusBar.canSay(text)) return;
    this.net?.tradeChat(text);
  }
  /** A shop-type window is open (NPC shop, Storage, Duey, the Item Megaphone): many cash items say "Not available". */
  tradeOpen() {
    const open = (w) => w && this.windows.order.includes(w);
    return open(this.shopWin) || open(this.adminShopWin) || open(this.storageWin) || open(this.dueyWin) || open(this.fredrickWin)
      || this.windows.order.some((w) => (w instanceof MegaphoneWin && w.kind === 6) || SINGLE_WINS.some((W) => w instanceof W));
  }

  /**
   * ADMIN_SHOP: an NPC's own shop. With nothing in it the NPC says it isn't doing business (and the server hears it
   * closed); one open already is filled again; with another shop-type window open it is let go.
   */
  async onAdminShop(d) {
    if (!d.items.length) { await localTalk(this.windows, d.npc, ADMIN_CLOSED, ['OK']); this.net?.adminShopClose(); return; }
    const w = this.adminShopWin;
    if (w && this.windows.order.includes(w)) { w.fill(d); return; }
    if (this.tradeOpen()) return;
    this.adminShopWin = this.windows.show(new AdminShopWin(this.windows, d), null);
  }
  /** Leaving a shop that asks: the item search for what you want from it. */
  wishSearch() { this.windows.show(new WishWin(this.windows), null); }

  /** Duey: talking to him sends the parcels waiting for you, which opens his window; results come back as codes. */
  async onDuey(e) {
    const win = this.dueyWin && this.windows.order.includes(this.dueyWin) ? this.dueyWin : null;
    if (e.op === 'open') {
      if (this.tradeOpen()) return;   // only one single window at a time
      const w = new DueyWin(this.windows, e.list, e.mode, e.expired);
      await this.assets.preload(w.frames());
      this.dueyWin = this.windows.show(w, null);
    } else if (e.op === 'gone') win?.gone(e.id, e.result);
    else if (e.op === 'added') win?.added(e.parcel);
    else if (e.op === 'arrived') { if (!win && (await notifyParcel(this.windows, e.from, e.quick))) this.net?.dueyOpen(); }
    else if (e.op === 'result') win?.result(e.code);
  }
  /**
   * An Omok set or Match Cards: not riding, transformed or with a single window open; standing on the ground; not
   * where the map forbids games. The create dialog, a curse check on the title, then the room is asked for.
   */
  async createGame(id) {
    const ride = Math.floor((this.riding?.item || 0) / 10000);
    if (ride === 190) { this.hud.message('Not available while riding on the tamed monster.', CHAT_COLOR.error); return; }
    if (ride === 193) { this.hud.message('Not available during the ride.', CHAT_COLOR.error); return; }
    if (this.player.morph) { this.transformRefusal(); return; }
    if (this.tradeOpen() || this.playerShop || this.tradeWin) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    const p = this.player;
    if (!p.fh || p.ladder || Math.abs(p.vx || 0) > 0 || Math.abs(p.vy || 0) > 0) return;
    if ((this.map?.info?.fieldLimit || 0) & 0x80) { this.windows.notice("You can't start the game here."); return; }
    const kind = Math.floor(id / 100) % 10;
    if (kind !== 0 && kind !== 1) return;
    const r = await this.openStep(MinigameCreateWin, kind === 1);
    if (!r) return;
    if (await this.cursed(r.title)) { this.windows.notice('Cursing is not allowed.'); return; }
    this.net?.gameCreate(kind === 1 ? 2 : 1, r.title, r.hasPw, r.pw, kind === 1 ? r.piece : id % 100);
  }
  /** A game room opened: each player's look is built for the window. */
  async openGameRoom(room) {
    for (const u of room.users) if (u) u.look = this.lookFrom(u.look);
    const w = new MinigameRoomWin(this.windows, room);
    await this.assets.preload(w.frames());
    this.gameRoom = this.windows.show(w, null);
  }
  onGameOp(e) {
    const w = this.gameRoom && this.windows.order.includes(this.gameRoom) ? this.gameRoom : null;
    if (!w) return;
    if (e.op === 4) w.visit(e.slot, { name: e.name, look: this.lookFrom(e.look) }, e.record);
    else if (e.op === 6) { if (e.system !== undefined) w.system(e.system, e.name); else w.say(e.slot === w.me ? e.text : this.maskedLine(e.text), 0); }
    else if (e.op === 9) { if (w.users[e.slot]) w.users[e.slot].look = this.lookFrom(e.look); }
    else if (e.op === 0x0A) w.left(e.slot, e.reason);
    else w.op(e.op, e);
  }
  sendRoomChat(text) { this.net?.roomOp(6, (w) => w.string(text)); }
  /** A game room's balloon over another player's head: double-click visits (asking the password when it has one). */
  gameSignAt(x, y) {
    for (const ent of this.others.values()) {
      const r = ent.signRect;
      if ((ent.box?.type === 1 || ent.box?.type === 2) && r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return ent;
    }
    return null;
  }
  async visitGame(ent) {
    let pw = null;
    if (ent.box.locked) { pw = await this.windows.askText('Please enter the password.', '', { max: 30 }); if (pw == null) return; }
    this.net?.gameVisit(ent.box.oid, pw);
  }
  /**
   * Two characters on the map holding the same New Year card: Effect/ItemEff.img/4300000 loops at their midpoint,
   * 20px up, while they are within 250px of each other (not while either is transformed).
   */
  drawCardPairs(ctx, cam) {
    const holders = [{ ent: this.player, cards: this.myCards || [], morph: this.morphed() }];
    for (const rp of this.others.values()) if (rp.cards?.length) holders.push({ ent: rp, cards: rp.cards, morph: !!rp.morph });
    const live = new Set();
    if (holders[0].cards.length || holders.length > 1) {
      for (let i = 0; i < holders.length; i++) for (let j = i + 1; j < holders.length; j++) {
        const a = holders[i], b = holders[j];
        if (a.morph || b.morph || Math.abs(a.ent.x - b.ent.x) >= 250 || Math.abs(a.ent.y - b.ent.y) >= 250) continue;
        for (const id of a.cards) if (b.cards.includes(id)) live.add(`${id}:${a.ent.id}:${b.ent.id}|${i}|${j}`);
      }
    }
    if (!live.size) { this.cardPairs = null; return; }
    if (!this.cardPairArt) { this.cardPairArt = 'loading'; this.assets.json('Effect/ItemEff.img').then(async (e) => { const n = e?.[4300000]; if (n) { const a = new Anim(n, true); await this.assets.preload(a.frames); this.cardPairArt = n; } }); }
    if (typeof this.cardPairArt !== 'object') return;
    const now = performance.now(), anims = (this.cardPairs ??= new Map());
    for (const k of [...anims.keys()]) if (!live.has(k)) anims.delete(k);
    for (const k of live) {
      const [, i, j] = k.split('|').map(Number), a = holders[i].ent, b = holders[j].ent;
      let p = anims.get(k);
      if (!p) anims.set(k, (p = { anim: new Anim(this.cardPairArt, true), t: now }));
      p.anim.update(now - p.t); p.t = now;
      const n = p.anim.node, img = n && this.assets.image(n);
      if (!img) continue;
      const o = n.origin || [0, 0];
      ctx.drawImage(img, snapPx((a.x + b.x) / 2 - cam.x - o[0]), snapPx((a.y + b.y) / 2 - 20 - cam.y - o[1]));
    }
  }

  /** A Hired Merchant clicked: your own asks before you go in to manage it; either way VISIT with two 0 bytes. */
  async visitMerchant(m) {
    if (m.owner === this.player.id && !(await this.windows.confirm("You can't sell items while managing the store.\r\nWould you like to start managing the store?"))) return;
    this.net.merchantVisit(m.oid);
  }
  /** A Hired Merchant: ask the server whether one may open here; merchantCheck carries on. */
  openMerchant(itemId) {
    if (this.playerShop || this.tradeWin) return;
    if (this.player.morph) { this.transformRefusal(); return; }   // not while morphed
    this.merchantItem = itemId;
    this.net?.merchantRequest();
  }
  /** ENTRUSTED_SHOP_CHECK_RESULT. */
  async onMerchantCheck(e) {
    const say = (t) => this.windows.notice(t);
    switch (e.mode) {
      case 7: {
        const title = await this.windows.askText('Enter the title of your store.', `${this.player.name}'s store`, { max: 25, width: 200 });
        if (title?.trim()) this.net?.pshopCreate(title.trim(), this.merchantItem, 5);
        break;
      }
      case 8: say(`Your store is currently open\r\nin Channel ${this.channelLabel(e.channel)}, Free Market ${e.room % 100}.\r\nPlease use this after closing the store.`); break;
      case 9: say('Please use this after retrieving items\r\n from Fredrick of Free Market.'); break;
      case 10: say('Another character is currently using the item.\r\nPlease log on as a different character and close\r\nthe store, or empty out the Store Bank.'); break;
      case 11: say('You are currently unable to open the store.'); break;
      case 14: this.hud.message(e.ok ? 'Renaming Successful.' : "Renaming Failed - Can't find the Hired Merchant.", CHAT_COLOR.error); break;
      case 15: say('Please retrieve your items from Fredrick.'); break;
      case 16:
        if (e.channel >= 0xFD) say('Unable to use this due to the Remote Shop not being open.');
        else if (await this.windows.confirm(`The store is open at Channel ${this.channelLabel(e.channel)}.\r\nWould you like to change to that channel?`)) this.switchChannel(e.channel);
        break;
      case 17: {
        if (!(await this.windows.confirm("You can't sell items while managing the store.\r\nWould you like to start managing the store?"))) break;
        const b = config.skipBirthday ? String(config.birthdayCode) : await this.windows.askText('For the sake of privacy,\nplease enter your 8-digit birthday code.\nex) year/month/day -> 19820911', '', { max: 8 });
        if (/^\d{8}$/.test(b || '')) this.net?.manageStore(Number(b), e.a, e.b, e.c);
        break;
      }
      case 18: if (e.show) say(e.text); break;
      default: break;
    }
  }


  /** The shop sign over a character at canvas point (x, y), if any. */
  shopSignAt(x, y) {
    for (const ent of [this.player, ...this.others.values()]) {
      const r = ent.signRect;
      if (ent.box?.type === 4 && r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return ent;
    }
    return null;
  }
}
