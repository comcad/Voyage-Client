/**
 * Cash items and the windows they open: megaphones, kites, notes, teleport rocks, gachapons, the Owl, scissors, hammers, resets and the rest.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { itemInfo } from '../data/data.js';
import { pad } from '../data/assets.js';
import { music, sfx, songLength } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { MapleTVWin } from '../ui/cash/mapletv.js';
import { permanent, ItemGuardWin } from '../ui/trade/itemguard.js';
import { ApResetWin, ApConfirmWin, SpResetWin, SpConfirmWin, branchOf, advancement, spBook } from '../ui/player/reset.js';
import { MegaphoneWin } from '../ui/cash/megaphone.js';
import { notify } from '../ui/hud/notifier.js';
import { TeleportWin } from '../ui/cash/teleport.js';
import { NewYearCardWin } from '../ui/social/newyear.js';
import { RemoteGachaponWin, KarmaWin, HammerWin, VegaWin } from '../ui/cash/item-tools.js';
import { MapleLifeWin } from '../ui/cash/maplelife.js';
import { OwlWin, OwlResultWin } from '../ui/cash/owl.js';
import { KiteInputWin, KiteMessageWin, MemoSendWin, CancelRequestWin, CancelResultWin, TransformWin } from '../ui/cash/forms.js';
import { VIEW_W, VIEW_H, UI_W, UI_H } from '../render/view.js';
import { isOwnCoupon } from '../characters/own-looks.js';
import { isHitNumbers } from '../combat/hit-numbers.js';
import { SINGLE_WINS, MORPH, GHOST_MASK } from '../game/shared.js';

const NEW_YEAR_CARD_ERRORS = { 0x0f: 'You cannot send a card to yourself !', 0x10: 'You have no free slot to store card.\r\ntry later on please.',
  0x11: 'You have no card to send.', 0x12: 'Wrong inventory information !', 0x13: 'Cannot find such character !',
  0x14: 'Incoherent Data !', 0x15: 'An error occured during DB operation.', 0x16: 'An unknown error occured !' };

export class GameCashItems {

  /**
   * A megaphone from the Cash tab: the Megaphone asks in the text prompt; the Super, Item, Triple and Avatar
   * megaphones open their windows (the Item Megaphone not with a shop-type window open).
   */
  async openMegaphone(slot, itemId) {
    const kind = Math.floor(itemId / 1000) % 10, avatar = Math.floor(itemId / 10000) === 539;
    if (!avatar && ![1, 2, 5, 6, 7].includes(kind)) return;
    if (!this.cashFree()) return;
    if (kind === 5 && !avatar) {
      if (itemId % 1000 > 5) return;
      const tv = new MapleTVWin(this.windows, Number(slot), itemId);
      await this.assets.preload(tv.frames());
      this.windows.show(tv);
      return;
    }
    if (kind === 1 && !avatar) {
      const text = (await this.windows.askText('Enter your comments through the megaphone.', '', { max: 60 }))?.trim();
      if (text && (await this.megaphoneTextOk(text))) this.cashSend(() => this.net?.useMegaphone(Number(slot), itemId, { text }));
      return;
    }
    if (kind === 6 && !avatar && this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    const win = new MegaphoneWin(this.windows, Number(slot), itemId);
    await this.assets.preload(win.frames());
    this.windows.show(win);
  }
  /** The Megaphone / Super Megaphone's checks on what you wrote: no curses, over level 10, up to 60 characters. */
  async megaphoneTextOk(text) {
    if (!text) return false;
    if (await this.cursed(text)) { this.windows.notice('Cursing is not allowed.'); return false; }
    if ((this.stats?.level || 0) <= 10) { this.windows.notice('This megaphone is only available for \r\ncharacters that are over Level 10.'); return false; }
    if (text.length > 80) return false;
    if (text.length > 60) { this.windows.notice('Use the megaphone to text up to 60 characters.'); return false; }
    return true;
  }
  /** Morphed: why not (an item morph that can't be cancelled by a click says only that). */
  async transformRefusal() {
    const now = Date.now(), m = (this.buffs || []).find((b) => b.until > now && b.source < 0 && (BigInt.asUintN(64, BigInt(b.m2 ?? 0)) & (MORPH | GHOST_MASK)) !== 0n);
    const fixed = m && Number((await itemInfo(this.assets, -m.source))?.noCancelMouse);
    this.hud.message(fixed ? 'Unavailable while transforming.'
      : 'Unavailable while transforming. Please right-click the icon at the top right corner to cancel the transformation.', CHAT_COLOR.error);
  }
  /** A New Year card to send: a free Etc slot, then its window. */
  openNewYearCard(slot, id) {
    if (this.freeSlots(4) < 1) { this.windows.notice('Your ETC slot is full.\r\nPlease remove some items.'); return; }
    if (!this.tradeOpen()) this.showSingle(new NewYearCardWin(this.windows, Number(slot), id));
  }
  /** NEW_YEAR_CARD_RES: sent / received cards are kept; cards waiting come as balloons (O takes it). */
  onNewYearCard(e) {
    const cards = (this.newYearCards ??= []);
    if (e.mode === 4 || e.mode === 6) {
      cards.push(e.card); (this.myCards ??= []).push(e.card.id);
      this.windows.notice(e.mode === 4 ? `Successfully sent a New Year Card\r\n to ${e.card.receiver}.` : 'Successfully received a New Year Card.');
    } else if (e.reason !== undefined) this.windows.notice(NEW_YEAR_CARD_ERRORS[e.reason] || 'The request is denied for an unknown reason.');
    else if (e.mode === 8 || e.mode === 0xe) {
      if (e.mode === 8) this.newYearCards = cards.filter((c) => c.id !== e.id);
      this.myCards = (this.myCards || []).filter((c) => c !== e.id);
      for (const rp of this.others.values()) if (rp.cards) rp.cards = rp.cards.filter((c) => c !== e.id);
    } else if (e.mode === 0xd) { const rp = this.others.get(e.charId); if (rp && !rp.cards?.includes(e.id)) (rp.cards ??= []).push(e.id); }
    else if (e.cards) for (const c of e.cards) notify(this.windows, 'newYearCard', c.sender).then((ok) => { if (ok) this.net?.acceptNewYearCard(c.id); });
    else this.windows.notice('The request is denied for an unknown reason.');
  }

  // ------------------------------------------------------------------ Cash tab items with their own window or check
  /** Kites, the Note, the Jukebox, meso sacks, morphs, the Quick Delivery Ticket and the name change / transfer cancels. */
  useCashTabItem(slot, id) {
    const type = Math.floor(id / 10000);
    const run = { 508: this.useKite, 509: this.useNote, 510: this.useJukebox, 520: this.useMesoSack, 530: this.useMorphItem, 533: this.useQuickDelivery }[type]
      || (id === 5400000 || id === 5401000 ? this.useCancelRequest : null)
      || (Math.floor(id / 1000) === 5451 ? this.openRemoteGachapon : null)
      || (id === 5431000 || id === 5432000 ? this.openMapleLife : null)
      || (id === 5470000 ? this.useStoreRemote : null)
      || (type === 523 ? this.useOwlCash : null)
      || ({ 550: this.useSandglass, 552: this.openKarma, 557: this.openHammer, 561: this.openVega }[type] ?? null)
      || (id === 5060000 ? this.useItemTagBare : null)
      || (type === 553 || isOwnCoupon(id) || isHitNumbers(id) ? this.useCashBare : null)
      || (Math.floor(id / 1000) === 5281 ? this.useEffectCash : null);
    if (!run) return false;
    if (this.cashGate()) run.call(this, Number(slot), id);   // refused: "Other requests are in process", as the client says
    return true;
  }
  /**
   * Maple Life: not with a shop-type window open; with no free character slot the A-type says no more can be
   * made (the B-type adds a slot, up to 15), and at 15 slots none can.
   */
  async openMapleLife(slot, id) {
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    const count = this.charCount ?? 0, slots = this.charSlots ?? 15;
    if (slots - count < 1) {
      if (slots >= 15) { this.windows.notice('You cannot create a new character\r\nin this world as all 12 slots are full.'); return; }
      if (id === 5431000) { this.windows.notice('no more characters can be created.\r\nPlease check again'); return; }
    }
    const [mci, str] = await Promise.all([this.assets.json('Etc/MakeCharInfo.img'), this.assets.json('String/GLcloneC.img')]);
    const S = { ...(str?.Class || {}) };
    this.mapleLife = await this.showSingle(new MapleLifeWin(this.windows, slot, id, mci, S));
  }
  /** The cash Owl of Minerva: the request gate says so when busy, then the shared one. */
  useOwlCash(slot, id) {
    if (!this.canExclusive(500)) { this.windows.notice('Other requests are in process.\r\nPlease try again in a little bit.'); return; }
    this.openOwl({ kind: 'cash', slot, id });
  }
  /** The Owl of Minerva: not with a single window open, and only in the Free Market rooms (910000000-910000022). */
  async openOwl(use) {
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    if (!this.map) return;
    const m = this.map.id;
    if (m < 910000000 || m > 910000022) { this.hud.message('This can only be used inside the Free Market.', CHAT_COLOR.error); return; }
    if (this.owlWin && this.windows.order.includes(this.owlWin)) { this.owlWin.use = use; return; }
    const w = new OwlWin(this.windows, use);
    await this.assets.preload(w.frames());
    this.owlWin = this.windows.show(w);
  }
  /** SHOP_SCANNER_RESULT 6: the stores selling it, after any single window closes; nothing found says so. */
  async onOwlResults(d) {
    for (const w of this.windows.order.filter((o) => SINGLE_WINS.some((W) => o instanceof W))) this.windows.close(w);
    if (!d.rows.length && d.npcPrice <= 0) { this.releaseExclusive(); this.windows.notice('Unable to find the item\r\nyou have entered.'); return; }
    if (!d.rows.length) this.releaseExclusive();
    this.owlResult = await this.showSingle(new OwlResultWin(this.windows, d));
  }
  /** The Item Tag double-clicked: sent with no target (equip slot 0), as the client does; dragging it onto what you wear tags it. */
  useItemTagBare(slot) { this.sendCashItem(slot, 5060000, (w) => w.short(0)); }
  /** 553xxxx: sent as it is on a double-click (5280xxx, the other way round, does nothing). */
  useCashBare(slot, id) { this.sendCashItem(slot, id); }
  /**
   * 5281xxx (Passed Gas, Floral Scent): an item the client has no data for does nothing; while one of yours is out,
   * or you stand in an item's mist that has started, "An Effect Item is currently in use..."; otherwise sent as it is.
   */
  async useEffectCash(slot, id) {
    if (!(await this.assets.json('Item/Cash/0528.img'))?.[pad(id, 8)]) return;
    const now = performance.now(), p = this.player, me = p.id;
    const inUse = [...(this.mists?.values() || [])].some((m) => m.kind === 3 && m.start <= now
      && ((m.owner === me && m.skill === id) || (p.x >= m.left && p.x < m.right && p.y >= m.top && p.y < m.bottom)));
    if (inUse) { this.windows.notice('An Effect Item is currently in use. please try again later.'); return; }
    this.sendCashItem(slot, id);
  }
  async openRemoteGachapon(slot, id) { await this.showSingle(new RemoteGachaponWin(this.windows, id)); }
  useStoreRemote(slot) { if (!this.tradeOpen()) this.net.remoteStore(slot); }
  /**
   * The Magical Sandglass: a double-click sends no target; dropped on a worn timed item (not permanent, cash or
   * sealed; notExtend refused) it asks with the time it adds, held to the item's maxDays from now.
   */
  async useSandglass(slot, id, pos = 0) {
    // the client checks for a request waiting on its answer when the sandglass goes, and then holds the lock itself
    const send = (at) => {
      if (!this.canExclusive(500)) { this.windows.notice('Other requests are in process.\r\nPlease try again in a little bit.'); return; }
      if (this.sendCashItem(slot, id, (w) => w.short(at))) this.lockExclusive();
    };
    if (!pos) { send(0); return; }
    if (this.dead) { this.windows.notice("You can't do it once you're dead."); return; }
    const it = this.inventory?.equipped?.[pos], glass = this.inventory?.[5]?.[slot];
    if (!it) return;
    if (glass?.flag & 1) { this.windows.notice('Sealed items cannot be\r\nsold, traded, or dropped.'); return; }
    if (permanent(it.expiration) || it.cashId || it.flag & 1) return;
    const info = await itemInfo(this.assets, id);
    if (!info) return;
    if (Number((await itemInfo(this.assets, it.id))?.notExtend)) { this.windows.notice('Time limit extension is not possible on this item.'); return; }
    const add = Number(info.addTime) || 0, maxDays = Number(info.maxDays) || 0;
    const ends = Number((BigInt(it.expiration) - 116444736000000000n) / 10000n) + add * 1000;
    if (maxDays > 0 && ends > Date.now() + maxDays * 864e5) { this.windows.notice(`You cannot extend the effective date beyond ${maxDays} days.`); return; }
    const d = Math.floor(add / 86400), h = Math.floor((add % 86400) / 3600), m = Math.floor((add % 3600) / 60);
    const dur = `${d > 0 ? `${d} days` : ''}${h > 0 ? `${h} hrs.` : ''}${m > 0 ? `${m} min.` : ''}`;
    if (!(await this.windows.confirm(`When used on ${this.windows.itemName(it.id) || ''},  the effective date will be extended by ${dur}. Would you like to use it?`))) return;
    send(pos);
  }
  async openKarma(slot, id) {
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    await this.showSingle(new KarmaWin(this.windows, slot, id));
  }
  /** Vicious' Hammer / Vega's Spell: an item with info, no shop-type window, and the inventory open. */
  async cashWindowGate(id) {
    if (!(await itemInfo(this.assets, id))) return false;
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return false; }
    return this.windows.isOpen('inventory');
  }
  async openHammer(slot, id) { if (await this.cashWindowGate(id)) this.hammerWin = await this.showSingle(new HammerWin(this.windows, slot, id)); }
  async openVega(slot, id) {
    if (!(await this.cashWindowGate(id))) return;
    const list = Object.values((await this.assets.json('Etc/VegaSpell.img')) || {}).map((n) => Number(n?.item)).filter(Boolean);
    this.vegaWin = await this.showSingle(new VegaWin(this.windows, slot, id, list));
  }
  async cashString(id, key) { return (await this.assets.json('String/Cash.img'))?.[id]?.[key] ?? ''; }
  /** A kite or banner: not with a shop-type window open, nor in the Free Market; its three lines, curse-checked. */
  async useKite(slot, id) {
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    if (!(await itemInfo(this.assets, id))) return;
    if (Math.floor((this.map?.id || 0) / 10000000) === 91) { this.hud.message('Not available in the Free Market.', CHAT_COLOR.error); return; }
    const text = await this.openStep(KiteInputWin, await this.cashString(id, 'msgIn'));
    if (text == null) return;
    if (await this.cursed(text)) { this.windows.notice('Cursing is not allowed.'); return; }
    this.sendCashItem(slot, id, (w) => w.string(text));
  }
  kiteTip(ux, uy) {
    if (!this.kites?.kites.size) return null;
    const [x, y] = this.unzoom(ux * VIEW_W / UI_W, uy * VIEW_H / UI_H), k = this.kites.at(x + this.cam.x, y + this.cam.y);
    if (!k) return null;
    if (k.tip === undefined) { k.tip = null; this.cashString(k.itemId, 'msg').then((m) => { k.tip = `${k.owner}${m}`; }); }
    return k.tip ? { title: k.tip, lines: [] } : null;
  }
  async openKiteMessage(kite) {
    const w = new KiteMessageWin(this.windows, kite, await this.cashString(kite.itemId, 'msg'));
    await this.assets.preload(w.frames());
    this.windows.show(w);
  }
  /** The Memo send window (To filled in from the buddy list); OK sends the note. */
  async useNote(slot, id, to = '') {
    const r = await this.openStep(MemoSendWin, to);
    if (r) this.sendCashItem(slot, id, (w) => w.string(r.to).string(r.text));
  }
  /** The Jukebox: not while a song or weather plays; asks, then sends how long its song lasts (ms). */
  async useJukebox(slot, id) {
    if (this.jukebox || this.weather.active) { this.windows.notice('The effect is taking place right now.\r\nPlease try it later.'); return; }
    const info = await itemInfo(this.assets, id);
    if (!info) return;
    if (!(await this.windows.confirm(`Will you play <${await this.cashString(id, 'title')}> on the jukebox?`))) return;
    const len = await songLength(String(info.path || '').replace(/^Sound\//, '').replace('.img', ''));
    this.sendCashItem(slot, id, (w) => w.int(len));
  }
  /** PLAY_JUKEBOX: the item's msg in the chat log, the music fades out and the song starts 2.5s later; -1 ends it. */
  async onJukebox(id, name) {
    clearTimeout(this.jukeboxTimer);
    if (Math.floor(id / 10000) !== 510) { this.jukebox = null; this.restoreFieldMusic(); return; }
    this.hud.message((await this.cashString(id, 'msg')).replace('%s', name || ''), CHAT_COLOR.result);
    music.stop(1500);
    const path = String((await itemInfo(this.assets, id))?.path || '').replace(/^Sound\//, '').replace('.img', '');
    this.jukeboxTimer = setTimeout(() => { this.jukebox = id; music.play(path, { fadeOut: 1000, fadeIn: 1000, force: true }); }, 2500);
  }
  /** A meso sack: above level 15, asks with the item's mesos, then sends. */
  async useMesoSack(slot, id) {
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    if ((this.stats?.level || 0) <= 15) { this.windows.notice('Users under level 15 users\r\ncannot use the meso bags.'); return; }
    const info = await itemInfo(this.assets, id);
    if (!info) return;
    if (await this.windows.confirm(`Will you use the meso bag\r\nto receive ${Number(info.meso) || 0} mesos?`)) this.sendCashItem(slot, id);
  }
  /** A morph item: not on a map seat nor riding a tamed monster (silently); its Use sound, then sent. */
  useMorphItem(slot, id) {
    const p = this.player;
    if ((p.seat && !p.seat.item) || Math.floor((this.riding?.item || 0) / 10000) === 190) return;
    sfx.play(`Item/${pad(id, 8)}/Use`);
    this.sendCashItem(slot, id);
  }
  /** The Quick Delivery Ticket: the server opens Duey to send at once. */
  useQuickDelivery(slot, id) {
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    this.sendCashItem(slot, id);
  }
  /** Name Change / Character Transfer from the inventory cancel the request made in the Cash Shop: asked twice. */
  async useCancelRequest(slot, id) {
    if (!(await this.openStep(CancelRequestWin, id === 5400000 ? 1 : 2))) return;
    if (!(await this.openStep(CancelRequestWin, 0))) return;
    this.sendCashItem(slot, id, (w) => w.byte(1));
  }
  /** A cancel's answer: 0 done; a transfer's 1 failed; otherwise the server's reason or "unknown error". */
  onCancelResult(kind, v, reason) {
    if (v === 0 || (kind === 2 && v === 1)) { this.openStep(CancelResultWin, kind, v === 0); return; }
    this.windows.notice(reason || 'An unknown error has occured.');
  }

  /** The Transform window for a Maplemas Party Potion, unless one is open already. */
  async openTransform(slot, itemId) {
    if (this.windows.order.some((w) => w instanceof TransformWin)) return;
    const win = new TransformWin(this.windows, Number(slot), itemId);
    await this.assets.preload(win.frames());
    this.windows.show(win);
  }
  async openRock(slot, itemId) {
    if (this.windows.order.some((w) => w instanceof TeleportWin)) return;
    if (this.dead) { this.windows.notice("You can't do it while you're dead."); return; }
    if ((this.map?.info?.fieldLimit || 0) & 0x42) { this.windows.notice('You cannot teleport to this map.'); return; }
    const win = new TeleportWin(this.windows, Number(slot), itemId);
    await this.assets.preload(win.frames());
    this.windows.show(win);
  }
  /**
   * The Use-tab Teleport Rock (232xxxx), once a map is picked in its window: USE_TELEPORT_ROCK as an exclusive
   * request (200ms apart), with the Game/UseShopItem sound.
   */
  useTeleportRock(slot, itemId, mapId) {
    if (!this.canExclusive(200)) return;
    this.net.useTeleportRock(slot, itemId, mapId);
    this.lockExclusive();
    sfx.play('Game/UseShopItem');
  }
  /** A Chalkboard: write a note (up to 40 characters) and hold it up; not where stores open; click it to put it away. */
  async openChalkboard(slot, itemId) {
    if (!this.cashFree()) return;
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    if (Number(this.map?.info?.personalShop)) { this.windows.notice("You can't use it here in this map."); return; }
    const text = (await this.windows.askText('Enter a note.', '', { max: 40 }))?.trim();
    if (!text) return;
    if (await this.cursed(text)) { this.windows.notice('Cursing is not allowed.'); return; }
    this.cashSend(() => this.net?.useChalkboard(Number(slot), itemId, text));
  }
  closeChalkboard(say) { this.net?.closeChalkboard(); this.player.chalk = null; if (say) this.hud.message(say, CHAT_COLOR.error); }
  /** A weather item: not while weather is falling here or where the map forbids it; a message of up to 35 characters. */
  async useWeather(slot, id) {
    if (!this.cashFree()) return;
    if (this.weather.active || this.jukebox || (this.map?.info?.fieldLimit || 0) & 0x4000) { this.windows.notice('The effect is taking place right now.\r\nPlease try it later.'); return; }
    if (!(await this.assets.json('Item/Cash/0512.img'))?.[pad(id, 8)]) return;
    const text = (await this.windows.askText('Please enter the attached message', '', { max: 35 }))?.trim();
    if (!text) return;
    if (await this.cursed(text)) { this.windows.notice('Cursing is not allowed.'); return; }
    this.sendCashItem(slot, id, (w) => w.string(text));
  }
  /** AP Reset: pick a stat to take a point from, one to give it to, confirm; not with a shop-type window open. */
  async useApReset(slot, id) {
    if (!this.cashFree()) return;
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    if (branchOf(this.stats?.job || 0) > 8) return;
    const from = await this.openStep(ApResetWin, false, null);
    if (!from) return;
    const to = await this.openStep(ApResetWin, true, from);
    if (!to || !(await this.openStep(ApConfirmWin, from, to))) return;
    this.sendCashItem(slot, id, (w) => w.int(to.flag).int(from.flag));
  }
  /** SP Reset: a skill of the item's advancement to take a point from, one to give it to, confirm (not as a beginner, or before that advancement). */
  async useSpReset(slot, id) {
    if (!this.cashFree()) return;
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    const job = this.stats?.job || 0, b = branchOf(job);
    if (b === 0 || b >= 9 || id % 10 > advancement(job)) return;
    const book = spBook(this.skills, id);
    if (book === null) return;
    await this.skills.book(book);
    const from = await this.openStep(SpResetWin, book, false, null, id % 10);
    if (!from) return;
    const to = await this.openStep(SpResetWin, book, true, from, id % 10);
    if (!to || !(await this.openStep(SpConfirmWin, from, to))) return;
    this.sendCashItem(slot, id, (w) => w.int(to).int(from));
  }
  /** Item Guard: seal an item dragged onto its window (for good, or for the guard's info/protectTime days). */
  async useItemGuard(slot, id) {
    if (!this.cashFree()) return;
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    const node = (await this.assets.json('Item/Cash/0506.img'))?.[pad(id, 8)];
    if (!node) return;
    const pick = await this.openStep(ItemGuardWin, id, Number(node.info?.protectTime) || 0);
    if (pick) this.sendCashItem(slot, id, (w) => w.int(pick.tab).int(pick.slot));
  }
  /** Item Tag (dragged onto something you wear: the server tags only worn items): print your name on it, once. */
  async useItemTag(slot, equipSlot) {
    const it = equipSlot < 0 ? this.inventory?.equipped?.[equipSlot] : null;
    if (!it) return;
    if (it.owner) { this.windows.notice('The item already has a printed name on it..'); return; }
    if (!(await this.windows.confirm(`Woulid like to print your name on ${this.windows.itemName(it.id) || ''}?`))) return;
    this.sendCashItem(slot, 5060000, (w) => w.short(equipSlot));
  }
  /** Miu Miu the Traveling Merchant: the server opens her shop (not on maps that forbid it, or with a shop-type window open). */
  useMiuMiu(slot, id) {
    if (!this.cashFree()) return;
    if ((this.map?.info?.fieldLimit || 0) & 0x40000) { this.hud.message("You can't use it here in this map.", CHAT_COLOR.error); return; }
    if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return; }
    this.sendCashItem(slot, id);
  }

  // ------------------------------------------------------------------ cash items
  /**
   * Cash items wait for the server to answer the last request (or 5s, should no answer come), and 500ms between
   * requests.
   */
  cashFree() {
    const since = performance.now() - (this.cashAt || -1e9);
    return !(this.cashBusy && since < 5000) && since >= 500 && (this.stats?.hp ?? 1) > 0;
  }
  /** cashFree, saying so when it isn't. */
  cashGate() {
    if (this.cashFree()) return true;
    this.windows.notice('Other requests are in process.\r\nPlease try again in a little bit.');
    return false;
  }
  /** Opens a step window (one taking `done` last) once its art is in; resolves with what it answers. */
  openStep(W, ...a) { return new Promise((r) => { const w = new W(this.windows, ...a, r); this.assets.preload(w.frames()).then(() => this.windows.show(w)); }); }
  /** A cash item's request (gated: a refusal says so), then the busy flag until the server answers, and its sound. */
  cashSend(send) {
    if (!this.cashGate()) return false;
    send();
    this.cashBusy = true; this.cashAt = performance.now();
    sfx.play('Game/UseShopItem');
    return true;
  }
  sendCashItem(slot, id, add) { return this.cashSend(() => this.net.useCashItem(slot, id, add)); }
  /**
   * The Pet Name Tag renames the lead pet (none out: nothing): asked first if it has a name of its own; 4-12
   * characters, trimmed, tabs made spaces, curse words masked; not its default name (any case) or the name it has.
   */
  async useNameTag(slot, id) {
    if (!this.cashFree()) return;
    const pet = this.petsOf(this.player.id)[0], it = pet && this.petItem(pet);
    if (!it) return;
    const def = this.windows.itemName(it.id) || '', cur = it.pet?.name || '';
    if (cur.toLowerCase() !== def.toLowerCase() && !(await this.windows.confirm('The pet already has a name.\r\nWill you change it?'))) return;
    let name = await this.windows.askText('Please name your pet.', '', { max: 12, minLen: 4 });
    name = (name || '').trim();
    if (!name) return;
    if (/[\x00-\x09\x0b\x0c\x0e-\x1f]/.test(name.replace(/\t/g, ''))) { this.windows.notice('Cursing is not allowed.'); return; }
    name = (await this.maskCurses(name)).replace(/\t/g, ' ');
    if (name.toLowerCase() === def.toLowerCase() || name === cur) { this.windows.notice('That name is not available.'); return; }
    if (!(await this.windows.confirm(`Do you want to name your pet\r\n'${name}'?`))) return;
    this.sendCashItem(slot, id, (w) => w.string(name));
  }
}
