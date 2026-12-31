/**
 * The session: changing channel, the Cash Shop and MTS, leaving, the server clock, reports and notes.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { MemoWin } from '../ui/social/memo.js';
import { ClaimNotice, ClaimForm } from '../ui/social/claim.js';
import { music } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { notifyNote } from '../ui/hud/notifier.js';
import { RaiseWin } from '../ui/player/etc-items.js';
import { CashShopWin } from '../ui/cash/cashshop.js';
import { MtsWin } from '../ui/cash/mts.js';
import { ChannelSession } from '../net/channel.js';
import { wsTransport } from '../net/connection.js';
import { bridgeUrl } from '../ui/login/login-ui.js';
import { settings } from '../app/settings.js';
import { UI_W, setWholeScreen } from '../render/view.js';
import { config } from '../app/config.js';

/** This computer's wall-clock time, as ms whose UTC fields read as the local time. */
const localWallMs = () => Date.now() - new Date().getTimezoneOffset() * 60000;

export class GameSession {

  /**
   * CHANGE_CHANNEL: the server answers with the new channel's address; the client then drops this
   * connection and logs the same character in there (PLAYER_LOGGEDIN), keeping its handlers.
   */
  /**
   * First the client's checks: no request waiting on its answer (alive, 500ms since the last), not out of breath (a
   * GM aside), not where the map forbids it (fieldLimit 0x10). The request holds the request lock, and the server
   * turning it down (actions enabled again) just ends the wait.
   */
  async switchChannel(ch) {
    if (ch === this.channel || this.switching || !this.net) return;
    if (!this.canExclusive(500)) return;
    if (!this.gm && this.outOfBreath()) { this.windows.notice("You can't do it right now.\r\nCatch your breath and then try again."); return; }
    if ((this.map?.info?.fieldLimit || 0) & 0x10) { this.windows.notice("You can't do it here in this map."); return; }
    this.lockExclusive();
    await this.hop((net) => net.changeChannel(ch), 'Changing channel...', null);
  }
  /** The status bar's Channel button: its window, except where the map forbids changing channel (fieldLimit 0x10). */
  channelMenu() {
    const open = this.windows.isOpen('channel') || this.mobileHud?.sheets?.kind === 'channel';
    if (!open && (this.map?.info?.fieldLimit || 0) & 0x10) { this.windows.notice("You can't do it here in this map."); return; }
    if (this.mobileHud?.openSheet('channel')) return;   // MOBILE UI: its own sheet
    this.windows.toggle('channel');
  }
  /**
   * Out of breath: for 5s after a blow that did damage, a Hurricane or Rapid Fire shot, or a skill starting to charge
   * or wind up, the channel and the Cash Shop / MTS can't be changed to.
   */
  catchBreath() { this.breathUntil = performance.now() + 5000; }
  outOfBreath() { return performance.now() < (this.breathUntil || 0); }
  /** Leaving the Cash Shop is the same hop: the server sends the channel's address and we log back in there. */
  async leaveCashShop() {
    if (!this.inCashShop) return;
    await this.hop((net) => net.leaveCashShop(), 'Returning to the game...', 'You cannot leave the Cash Shop right now.', true);
  }
  /** Notes (gift notices and the like): show each once, then let the server drop them. */
  /**
   * Report (the player menu's Report row; target: who it was opened on). It must be open (CLAIM_STATUS_CHANGED) and
   * within its hours (CLAIM_AVAILABLE_TIME, local time; 0 and 0: always). The notice picks the kind: a conversation
   * report lists who spoke in your chat log (newest first, you aside; with a target, only them if they did, else
   * "This character is unable to report others."), a program report everyone on the map, by name (with a target, only
   * them if they are here). Then the form; its answer goes as REPORT, a conversation one with its chat lines. The
   * Messenger's Report passes its own room's lines (log: { name, line }) in place of the chat log.
   */
  async openReport(target = '', log = null) {
    const say = (t) => this.windows.notice(t);
    if (!this.claimOn) { say('The reporting system is currently undergoing maintenence check.'); return; }
    const [from, to] = this.claimHours || [0, 0], h = new Date().getHours();
    if (!((from === 0 && to === 0) || (from < to && h >= from && h < to) || (to < from && (h >= from || h < to)))) {
      if (from !== to) say(`You may only report from ${from} to ${to}.`);
      return;
    }
    const kind = await new Promise((r) => { const w = new ClaimNotice(this.windows, r); this.assets.preload(w.frames()).then(() => this.windows.show(w)); });
    if (!kind) return;
    const me = this.player.name;
    let names;
    if (kind === 'chat') {
      const said = [];
      const src = log || this.chatLog || [];
      for (let i = src.length - 1; i >= 0; i--) { const n = src[i].name; if (n && n !== me && !said.includes(n)) said.push(n); }
      if (target && !said.includes(target)) { say('This character is unable to report others.'); return; }
      names = target ? [target] : said;
    } else {
      const here = [...this.others.values()].map((o) => o.name).filter(Boolean);
      if (target && !here.includes(target)) return;
      names = target ? [target] : here.sort();
    }
    if (!names.length) { say("There's no character can be reported in this map."); return; }
    const res = await new Promise((r) => { const w = new ClaimForm(this.windows, names, kind === 'chat', r); this.assets.preload(w.frames()).then(() => this.windows.show(w)); });
    if (!res) return;
    this.net?.report(kind === 'chat' ? 1 : 0, res.name, res.reason, res.text, kind === 'chat' ? this.reportLog(res.name, log) : '');
  }
  /** The chat lines a conversation report carries: theirs and yours, oldest first, up to 1600 characters. */
  reportLog(name, log = null) {
    const me = this.player.name, src = log || this.chatLog || [];
    let out = '', n = 0;
    for (let i = src.length - 1; i >= 0; i--) {
      const c = src[i];
      if (c.name !== name && c.name !== me) continue;
      n += 1 + c.line.length;
      if (n > 1600) break;
      out = `${c.line}\n${out}`;
    }
    return out;
  }
  /**
   * MEMO_RESULT 3: the notes waiting are kept (the last list replaces the one before) and, if there are any and no
   * new-note balloon is up, one comes. Its O opens the inbox with them; X leaves them waiting.
   */
  async showNotes(notes) {
    this.pendingNotes = notes;
    if (!notes.length || this.noteAsking) return;
    this.noteAsking = true;
    let ok;
    try { ok = await notifyNote(this.windows); } finally { this.noteAsking = false; }
    if (!ok || !this.pendingNotes?.length) return;
    const list = this.pendingNotes;
    this.pendingNotes = [];
    const w = new MemoWin(this.windows, list);
    await this.assets.preload(w.frames());
    this.windows.show(w);
  }
  /** After weather music: the field's music back (a changed one is restarted), or the map's. */
  restoreFieldMusic() {
    if (this.fieldBgm) music.play(this.fieldBgm, { fadeOut: 1000, fadeIn: 1000, force: true });
    else music.play(this.map?.info?.bgm);
  }
  /**
   * Back to the login screen, without the leave-page warning. After the server was restarted with a new build, a plain
   * reload could come back with the page and script the browser had kept (Safari, three builds running), so: wait
   * until the server answers again (up to 30s; a proxy's "502" for it is no answer), then go to the page by an address the browser has never had (?b=),
   * which it has to ask the server for.
   */
  async leave() {
    if (this.leaving === 'now') return;
    this.leaving = 'now';
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch('/build.json', { cache: 'no-store' })).ok) break; } catch { /* not yet */ }
      await new Promise((res) => setTimeout(res, 500));
    }
    const to = new URL(location.href);
    to.searchParams.set('b', Date.now().toString(36));
    location.replace(to);
  }
  /**
   * The Cash Shop button: not out of breath (GMs neither), no request waiting on its answer (500ms since the last),
   * not where the map forbids it (fieldLimit 0x10); the request holds the request lock until it's answered.
   */
  enterCashShop() {
    if (!this.net || this.inCashShop) return;
    if (this.outOfBreath()) { this.windows.notice("You can't do it right now.\r\nCatch your breath and then try again."); return; }
    if (!this.canExclusive(500, true)) return;
    if ((this.map?.info?.fieldLimit || 0) & 0x10) { this.windows.notice("You can't do it here in this map."); return; }
    this.net.enterCashShop();
    this.lockExclusive();
  }
  /**
   * The status bar's MTS button: ENTER_MTS, not out of breath, one request at a time (500ms apart, none waiting for its
   * answer), and not where the map forbids it (fieldLimit 0x10). The game server with the MTS off answers with
   * enableActions.
   */
  enterMTS() {
    if (!this.net || this.inCashShop) return;
    if (this.outOfBreath()) { this.windows.notice("You can't do it right now.\r\nCatch your breath and then try again."); return; }
    if (!this.canExclusive(500, true)) return;
    if ((this.map?.info?.fieldLimit || 0) & 0x10) { this.windows.notice("You can't do it here in this map."); return; }
    this.net.enterMTS();
    this.lockExclusive();
  }
  /** SET_CASH_SHOP / SET_ITC: the server took us off the map; swap the world for the shop (or MTS) screen. */
  openCashShop(d, mts = false) {
    this.inCashShop = true;
    this.releaseExclusive();   // the answer to the request
    const info = d.info;
    if (info) { Object.assign(this.stats, info.stats); this.inventory = info.inventory; this.meso = info.meso; this.rings = info.rings; this.newYearCards = info.cards || []; this.myCards = this.newYearCards.map((c) => c.id); this.warmAmmoInfo(); }
    this.clearOthers(); this.clearDrops(); this.pets.clear(); this.lifeByOid.clear(); this.deadMobs?.clear(); this.partsIn?.clear(); this.summons.clear(); this.dragons.clear(); this.boards.clear(); this.kites.clear(); this.jukebox = null; clearTimeout(this.jukeboxTimer); this.reactors?.clear();
    this.raiseKept = this.windows.order.filter((w) => w instanceof RaiseWin).map((w) => w.itemId);   // back up on the next map
    for (const id of this.raiseKept) this.closeRaise(id);
    for (const w of [...this.windows.order]) this.windows.close(w);
    // dead: the death notice goes with the map (or never comes up), and is asked again once back on the map
    const death = this.death;
    if (death) { this.death = null; if (death.notice) death.notice.answered = true; death.cancel?.(); }
    this.showChatBox(false);
    this.weather.stop(false); this.skillLoop?.stop(); this.skillLoop = null;   // nothing of the map plays on in the shop
    music.play('BgmUI/ShopBgm', { fadeOut: 0, fadeIn: 0 });   // a cut, no fade
    setWholeScreen(true); this.setResolution();   // all 800x600 of it, as large as fits the window (and no touch controls)
    if (mts) { this.inMTS = true; this.mtsWin = this.windows.show(new MtsWin(this.windows, d), null); }
    else this.csWin = this.windows.show(new CashShopWin(this.windows, d), null);
  }
  /**
   * The inventory beside the cash trade room, which is wider than the ordinary one: right of it when the screen has
   * room, else left of it, else over the room's fee table (the art's, nothing to click), below its chat.
   */
  besideCashRoom(inv, room) {
    if (room.x + room.w + inv.w <= UI_W) { inv.x = room.x + room.w; inv.y = room.y; }
    else if (room.x - inv.w >= 0) { inv.x = room.x - inv.w; inv.y = room.y; }
    else { inv.x = room.x + 398 + Math.max(0, Math.floor((248 - inv.w) / 2)); inv.y = room.y + 158; }
    this.windows.fit(inv);
  }
  /** The 8-digit birthday code a cash trade asks for (year, month, day), as a number; null when cancelled. */
  async askBirthday() {
    if (config.skipBirthday) return config.birthdayCode;
    const b = await this.windows.askText('For the sake of privacy,\nplease enter your 8-digit birthday code.\nex) year/month/day -> 19820911', '', { max: 8 });
    if (b === null || b === undefined || String(b).length !== 8) return null;
    return parseInt(String(b).trim(), 10) || 0;
  }
  async hop(request, label, refused, fromCashShop = false) {
    if (this.switching || !this.net) return;
    this.switching = true;
    const old = this.net;
    try {
      const addr = await new Promise((resolve) => {
        old.h.changeChannel = resolve;
        this.hopRefused = () => resolve(null);   // turned down: the server enables actions again
        request(old);
        setTimeout(() => resolve(null), 8000);
      });
      old.h.changeChannel = null; this.hopRefused = null;
      if (!addr) { if (refused) await this.windows.notice(refused); return; }
      const h = old.h;
      old.h = {};                       // the old connection closes quietly
      old.close();
      this.hooks.onLoading?.(true, label);
      const net = new ChannelSession(wsTransport(bridgeUrl(this.server, addr.port)), h);
      await net.ready();
      const entered = await net.enter(this.player.id);
      this.net = net;
      this.channel = entered.channel;
      this.setServerTime(entered.serverTime);
      const info = entered.info;
      if (info) { Object.assign(this.stats, info.stats); this.inventory = info.inventory; this.meso = info.meso; this.rings = info.rings; this.newYearCards = info.cards || []; this.myCards = this.newYearCards.map((c) => c.id); this.warmAmmoInfo(); }
      this.player.hitNumbers = 0;   // (the server says again which are on, unless the item has gone)
      if (fromCashShop) { this.inCashShop = this.inMTS = false; if (this.csWin) this.windows.close(this.csWin); if (this.mtsWin) this.windows.close(this.mtsWin); this.csWin = this.mtsWin = null; music.stop(600); setWholeScreen(false); this.setResolution(); }
      this.partySearch.restore = true;   // a search that was on is taken up again on the new channel
      await this.checkMapGone(this.map?.id, entered.mapId);
      const loaded = this.changeMap(entered.mapId, { portalIdx: entered.portal });
      net.flush();
      await loaded;
      if (info) this.basicGuide();
      // the server comes back without your item effect: put it back on (or off, if the item is gone)
      const fx = this.player.itemFxId;
      if (fx) { if (this.itemCount(fx)) net.useItemEffect(fx); else this.setItemEffect(this.player, 0); }
      if (fromCashShop) {
        if (settings.mobileUi) this.miniByMobileUi = true; else this.windows.open('minimap');   // (MOBILE UI has its own)
        this.showChatBox(true);
      }
      if (this.stats.hp <= 0 && (!this.dead || !this.death)) this.die(false);   // still dead after the switch (or the Cash Shop)
    } catch (e) {
      console.error(e);
      this.hooks.onLoading?.(false);
      await this.windows.notice(fromCashShop ? 'Leaving the Cash Shop failed. Please log in again.' : 'Changing channel failed. Please log in again.');
      this.leave();
    } finally {
      this.switching = false;
    }
  }

  /**
   * SET_FIELD ends with the server's clock (a FILETIME of its wall-clock time); the gap to this computer's wall clock
   * is kept, and serverNow() is the server's time from then on.
   */
  setServerTime(ft) {
    if (ft === undefined) return;
    const ms = Number(BigInt(ft) / 10000n) - 11644473600000;
    if (Number.isFinite(ms)) this.serverClockGap = ms - localWallMs();
  }
  /**
   * The server's wall-clock time now, as ms whose UTC fields (getUTCHours...) read as that wall clock, like the
   * FILETIMEs it sends. Before the first SET_FIELD, this computer's own clock.
   */
  serverNow() { return localWallMs() + (this.serverClockGap || 0); }
  /** A channel's label: what follows '-' in its name, else "CH." and the name. */
  channelLabel(ch) {
    const n = String(this.channelNames?.[ch] ?? ch + 1), i = n.indexOf('-');
    return i >= 0 ? n.slice(i + 1) : `CH.${n}`;
  }
  /** Every hour after logging in, how long you have played (from the third, with a suggestion to rest). */
  playTimeNote() {
    if (!this.playHourAt || performance.now() < this.playHourAt) return;
    const h = this.playHours;
    this.hud.message(`You have played MapleStory for ${h} hour(s).`, CHAT_COLOR.error);
    if (h >= 3) this.hud.message('We suggest you take a break from Mapling.', CHAT_COLOR.error);
    this.playHourAt += 3600000; this.playHours = h + 1;
  }
}
