/**
 * The game's answers to the server: every packet event the channel connection raises, wired to what it does.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { Anim } from '../world/anim.js';
import { itemInfo, invType, ACTIONS, itemName, advanceName } from '../data/data.js';
import { Hud, QuestMessages } from '../ui/hud/hud.js';
import { QuestBook } from '../quests/quests.js';
import { MedalWin } from '../ui/npc/medal.js';
import { localTalk, PetSelectDialog, ShopWin, drawItemTip, drawSkillTip, UtilBox } from '../ui/npc/dialogs.js';
import { QuestAlert } from '../quests/questalert.js';
import { SkillBook } from '../combat/skills.js';
import { DEFAULT_QUICKSLOTS, loadQuickKeys2, loadQuickKeys3 } from '../input/keymap.js';
import { MobileHud } from '../ui/mobile/mobilehud.js';
import { TouchControls } from '../ui/mobile/touch.js';
import { WorldFx } from '../combat/effects.js';
import { DojoWindow } from '../ui/events/dojo.js';
import { PyramidWindow } from '../ui/events/pyramid.js';
import { pad, frames } from '../data/assets.js';
import { music, sfx } from '../data/audio.js';
import { StatusBar, CHAT_COLOR, CHAT_BAR } from '../ui/hud/statusbar.js';
import { WindowManager } from '../ui/kit/windows.js';
import { allCanvases } from '../ui/kit/win.js';
import { ChannelWin, GameOptWin, SysOptWin } from '../ui/player/options.js';
import { QuestAlarmWin } from '../ui/hud/questalarm.js';
import { MonsterBookWin } from '../ui/player/monsterbook.js';
import { MessengerWin } from '../ui/social/messenger.js';
import { PartySearchWin } from '../ui/social/partysearch.js';
import { FamilyWin, FamilyTreeWin } from '../ui/social/family.js';
import { notify, notifyLogin, hasQuestNotice } from '../ui/hud/notifier.js';
import { CharInfoWin } from '../ui/social/social.js';
import { UserListWin, PartyHpWin } from '../ui/social/userlist.js';
import { TradeWin } from '../ui/trade/trade.js';
import { PlayerShopWin } from '../ui/trade/playershop.js';
import { TreasureBoxWin } from '../ui/player/etc-items.js';
import { makerOutcome } from '../ui/player/maker.js';
import { StorageWin } from '../ui/trade/storage.js';
import { WorldMapWin } from '../ui/hud/worldmap.js';
import { Summon, Dragon } from '../companions/summons.js';
import { CashTradeWin } from '../ui/cash/cashtrade.js';
import { settings } from '../app/settings.js';
import { UI_W, UI_H } from '../render/view.js';
import { EnergyBarWin } from '../ui/hud/energybar.js';
import { GuildBBSWin } from '../ui/social/guildbbs.js';
import { FredrickWin } from '../ui/trade/fredrick.js';
import { TELEPORTS, TAB_NAMES, QUEST_GREY, HELD_SHOTS, COMBO_MASK, MORPH, GHOST_MASK, BERSERK, DS_MASK, WW_MASK, CHAR_DAM, BARRIER_MASK, HYPNOTIZE, isSkillVehicle, mountTired, SP_MASK, CHAT_COLORS, GROUP_KEYS } from './shared.js';
import { DASH_LOOPS } from '../combat/casting.js';
/** The beginners' Invincible Barrier and Power Explosion, every job group's: their `repeat` loops while they last. */
const DOJO_REPEATS = new Set([1010, 1011, 10001010, 10001011, 20001010, 20001011, 20011010, 20011011]);
import { setExpression, Game } from './game.js';
/** Buffs that show no icon and take no icon's stats: Homing Beacon, Bullseye, Killer Wings, Space Dash (both). */
const NO_ICON_BUFFS = new Set([5211006, 5220011, 22151002, 1014, 10001015]);

/** ENABLE_TV's error codes. */
const TV_ERRORS = { 1: 'Non-GM character tried to send GM message.', 2: "You've entered the wrong user name.", 3: 'The waiting line is longer than an hour. \r\nPlease try using it at a later time.' };
// a mini room (trade, shop, game) that couldn't be opened or entered; 8 and 0x17 say nothing
const ROOM_ERRORS = { 1: 'The room is already closed.', 2: "You can't enter the room due to full capacity.",
  3: 'Other requests are being fulfilled this minute.', 4: "You can't do it while you're dead.",
  5: "You can't do it in the middle of the event.", 6: 'This character is unable to do it.',
  7: 'You are not allowed to trade other items at this point.', 9: 'You can only make trade\r\nif you two are in the same map.',
  10: 'You may not open the store near a portal.', 11: "You can't start the game here.",
  12: 'You cannot open a store in this channel. Please use a different channel.', 13: "You can't establish a miniroom right here.",
  14: "You can't start the game here.", 15: 'The personal store can only be built\r\nat the free market available at main towns.',
  16: 'You may only use it at Room 7~22, located at the 2nd floor and above of the Free Market Entrance.',
  17: 'You may not enter this store.', 18: 'The owner of the store is currently\r\nundergoing store maintenance.\r\nPlease try again in a bit.',
  19: 'You are unable to enter the tournament room.', 20: 'You are not allowed to trade other items at this point.',
  21: "You don't have enough mesos to enter.", 22: 'The password is incorrect.', 24: 'This item has expired.' };
const RIDING_MASK = 0x20000000000000n;
// other players' buff bits: Soul Arrow, Weapon Charge (second long); Energy Charge, Dash, Speed Infusion (first long)
const SOUL_ARROW_MASK = 0x1000000000000n, WEAPON_CHARGE_MASK = 0x40000000000000n, DOJO_POWER_MASK = 0x8000000n, DOJO_INVINCIBLE_MASK = 0x10000000n;
const ENERGY_MASK = 1n << 50n, DASH_MASK = 3n << 51n, INFUSION_MASK = 1n << 54n;
// another player's level up, job change, quest clear, monster card and item level up, heard in full
const FOREIGN_SOUND = { 0: 'Game/LevelUp', 7: 'Game/Portal', 8: 'Game/JobChanged', 9: 'Game/QuestClear', 0x0d: 'Game/mCardGet', 0x0f: 'Game/ItemLevelUp' };

// SUE_CHARACTER_RESULT: the answer to a report, in the chat log
const SUE_RESULTS = { 0: 'You have successfully reported the user.', 1: 'Unable to locate the user.', 2: 'You may only report users 10 times a day.',
  3: "You have been reported to the GM's by a user.", other: 'Your request did not go through for unknown reasons. Please try again later.' };
// CLAIM_RESULT codes other than 2 (and 0x47, the hours), each in a notice; other codes show nothing
const CLAIM_RESULTS = { 3: 'You have been reported by a user.', 0x41: 'Please try again later.', 0x42: 'Please re-check the character name, then try again.',
  0x43: 'You do not have enough mesos to report.', 0x44: 'Unable to connect to the server.', 0x45: 'You have exceeded\r\nthe number of reports available.',
  0x48: 'Unable to report due to\n\npreviously being cited for a false report.' };
// REAL_CLOSE_MERCHANT's result byte, each a notice
const MERCHANT_CLOSED = {
  0: 'Both the items and mesos\r\nare successfully retrieved.',
  1: 'Unable to retrieve the items and mesos due to the store having too much money.\r\nPlease go see Fredrick at the Free Market entrance.',
  2: 'Unable to retrieve the items because one of the items ___________, but the Mesos were retrieved.\r\nPlease go see Fredrick at the Free Market entrance.',
  3: 'Unable to retrieve the items due to full inventory, but the Mesos were retrieved.\r\nthe item could not be retrieved.\r\nPlease go see Fredrick at the Free Market entrance.',
  4: 'Unable to retrieve the items for unknown reasons, but the Mesos were retrieved.\r\nPlease go see Fredrick at the Free Market entrance.',
};
/** PARTY_OPERATION result codes that are only a chat line (0x15-0x17 name the other character; 0x12 says nothing) */
const PARTY_MESSAGES = {
  0x09: 'Already have joined a party.', 0x10: 'Already have joined a party.', 0x0A: "A beginner can't create a party.",
  0x0D: 'You have yet to join a party.', 0x11: "The party you're trying to join is already in full capacity.", 0x12: '',
  0x13: 'Unable to find the requested character in this channel.', 0x15: '%s is currently blocking any party invitations.',
  0x16: "'%s' is taking care of another invitation.", 0x17: '%s have denied request to the party.', 0x19: 'Cannot kick another user in this map',
  0x1C: 'This can only be given to a party member within the vicinity.',
  0x1D: 'Unable to hand over the leadership post; No party member is currently within the vicinity of the party leader.',
  0x1E: "You may only change with the party member that's on the same channel.", 0x20: "As a GM, you're forbidden from creating a party.",
  0x21: 'Unable to find the character.',
};
const PARTY_ERROR = "Your request for a party didn't work due to an unexpected error.";
/** PacketCreator.getMiniRoomError codes for trades */
const BUDDY_MESSAGES = { 11: 'Your buddy list is full.', 12: "The user's buddy list is full", 13: 'That character is already registered as your buddy.',
  14: 'Gamemaster is not available as a buddy.', 15: 'That character is not registered.' };
/** Buddy answers 0x10 / 0x11 / 0x13 / 0x16: the server's own reason, or this. */
const BUDDY_DENIED = 'The request was denied due to an unknown error.';

export class GameHandlers {

  // ------------------------------------------------------------------ online wiring
  /** Hook a ChannelSession's events to this game. `entered` is the result of session.enter(). */
  async goOnline(entered, uiRoot, lastMap = 0) {
    const info = entered.info;
    this.setServerTime(entered.serverTime);
    this.stats = info.stats; this.inventory = info.inventory; this.meso = info.meso; this.rings = info.rings; this.newYearCards = info.cards || []; this.myCards = this.newYearCards.map((c) => c.id); this.linked = info.linked;
    this.buddyCapacity = info.buddyCapacity;
    this.player.name = info.stats.name; this.player.id = info.stats.id;
    this.quickKeys2 = loadQuickKeys2(info.stats.name); this.quickKeys3 = loadQuickKeys3(info.stats.name);
    this.statusBar = new StatusBar(this, uiRoot);
    this.touch = new TouchControls(this, uiRoot);
    this.statusBar.layout(UI_W, UI_H);
    await this.statusBar.load();
    this.mobileHud = new MobileHud(this, uiRoot);   // System Option MOBILE UI's interface, in place of the bar
    this.windows = new WindowManager(this, this.statusBar);
    this.warmAmmoInfo();   // your ammo's attack counts from the first shot
    await this.windows.load();
    this.vfx = new WorldFx(this);
    await this.vfx.load();
    const wm = this.windows;
    wm.drawItemTip = drawItemTip; wm.drawSkillTip = drawSkillTip;
    wm.notice = (text) => new Promise((r) => wm.show(new UtilBox(wm, 'ok', text, r)));
    wm.serverNotice = wm.notice;   // the server's pop-up is the same box
    wm.confirm = (text) => new Promise((r) => wm.show(new UtilBox(wm, 'okcancel', text, r)));
    wm.okCancel = (text, kind = 'okcancel') => new Promise((r) => wm.show(new UtilBox(wm, kind, text, r)));
    wm.askWhisper = (def, names) => new Promise((r) => wm.show(new UtilBox(wm, 'whisper', 'Please enter the person you want to whisper to.', r, { def, names }), null));
    wm.askGroup = (groups, def) => new Promise((r) => wm.show(new UtilBox(wm, 'group', 'Please select a group to whisper.', r, { groups, def }), null));
    wm.selectPet = (text, pets) => new Promise((r) => { const b = new PetSelectDialog(wm, text, pets, r); this.assets.preload(b.frames()).then(() => wm.show(b)); });
    // an amount: the same box with a number field (item names spelled out)
    wm.askNumber = (text, def, min, max) => new Promise((r) => wm.show(new UtilBox(wm, 'quantity', text.replace(/#t(\d+)#/g, (_, id) => wm.itemName(Number(id)) || ''), r, { def, min, max }), null));
    // a name or a line: the small UtilDlg box with a white field, opened without a sound
    wm.askText = (text, def, opts = {}) => new Promise((r) => wm.show(new UtilBox(wm, 'text', text.replace(/\r\n/g, '\n'), r, { def, ...opts }), null));
    // Add Buddy: a name (12 long) and a group from the drop-down; resolves with { name, group } or null
    wm.askBuddy = (text, groups) => new Promise((r) => wm.show(new UtilBox(wm, 'buddy', text.replace(/\r\n/g, '\n'), r, { groups, max: 12 }), null));
    Object.assign(wm.wins, { channel: new ChannelWin(wm), gameopt: new GameOptWin(wm), sysopt: new SysOptWin(wm), userlist: new UserListWin(wm), partyhp: new PartyHpWin(wm), worldmap: new WorldMapWin(wm), questalarm: new QuestAlarmWin(wm), monsterbook: new MonsterBookWin(wm), medal: new MedalWin(wm), messenger: new MessengerWin(wm), partysearch: new PartySearchWin(wm), family: new FamilyWin(wm), familytree: new FamilyTreeWin(wm),
      energybar: new EnergyBarWin(wm), guildbbs: new GuildBBSWin(wm) });
    await this.assets.preload(['channel', 'gameopt', 'sysopt', 'userlist', 'partyhp', 'worldmap', 'questalarm', 'monsterbook', 'medal'].flatMap((k) => wm.wins[k].frames()));
    this.buddies = []; this.party = null; this.guild = null;
    this.assets.json('UI/GuildMark.img').then((m) => { this.guildMarks = m; });
    this.maskCurses('');   // loads the word list for incoming lines
    if (!settings.mobileUi) this.windows.order.push(this.windows.wins.minimap); // the minimap starts open, under every window (MOBILE UI: its menu opens it)
    this.windows.fit(this.windows.wins.minimap);
    this.bindUiPointer();
    this.hud = new Hud(uiRoot, this);
    this.hud.update(this.stats);
    this.quests = new QuestBook(this.assets);
    this.quests.now = () => this.serverNow();
    this.questMsg = new QuestMessages(); this.questTimers = new Map();
    await this.quests.load();
    this.quests.setState(info.quests);
    this.quests.ex = { ...info.questEx };
    this.questLayerTags();
    if (wm.wins.questalarm.state.opened) wm.open('questalarm');   // and the Quest Helper, unless it was closed
    this.questAlert = new QuestAlert(this);
    this.assets.preload(allCanvases(this.vfx.E?.QuestAlert));
    this.monsterBook = info.book || { cover: 0, cards: {} };
    if (this.net) this.net.selfName = info.stats?.name;   // the merchant room tells owner from visitor by name
    this.skills = new SkillBook(this.assets);
    await this.skills.load(info.stats.job, info.skills, info.cooldowns);
    this.windows.wins.quest?.markAllSeen();   // the quest log's NEW marks are for quests that open up from now on
    this.standardPdd(0, 1);   // load the standard defence table before the first blow
    this.rocks = { regular: (info.rocks || []).slice(0, 5), vip: (info.rocks || []).slice(5, 15) };   // Teleport Rock maps
    this.keyBar = this.statusBar; // the quick slots (render() rebuilds them from the keymap)
    const later = (fn) => (...a) => (this.loading ? this.queue.push(() => fn(...a)) : fn(...a));
    const h = this.net.h;
    Object.assign(h, {
      cashShopOpen: (d) => this.openCashShop(d),
      mtsOpen: (d) => this.openCashShop(d, true),
      mtsCash: (nx, mp) => this.mtsWin?.setCash(nx, mp),
      mtsCharge: () => this.mtsWin?.charged(),
      mts: (e) => this.mtsWin?.result(e),
      csCash: (c) => this.csWin?.setCash(c),
      // the locker's last short is your character slots: the slot item's tooltip counts them (after View All too)
      csInventory: (items, storageSlots, charSlots) => { if (charSlots !== null && charSlots !== undefined) this.charSlots = charSlots; this.csWin?.setInventory(items, storageSlots); },
      csWish: (sns, reply) => this.csWin?.setWish(sns, reply),
      csBought: (it) => this.csWin?.bought(it),
      csBoughtPackage: (items, bonus) => this.csWin?.boughtPackage(items, bonus),
      csCoupon: (c) => this.csWin?.coupon(c),
      csMesoBought: (got) => this.csWin?.mesoBought(got),
      csRing: (r) => this.csWin?.ring(r),
      csExpired: (cashId) => this.csWin?.expired(cashId),
      csStock: (sn, left, itemId) => this.csWin?.setStock(sn, left, itemId),
      csAccountLimit: (sn, flag) => this.csWin?.limitAnswer(sn, flag),
      csGifts: (gifts) => this.csWin?.receivedGifts(gifts),
      csGiftSent: (g) => this.csWin?.giftSent(g),
      notes: (notes) => this.showNotes(notes),
      csTaken: (pos, it) => this.csWin?.taken(pos, it),
      csPut: (it) => this.csWin?.put(it),
      csError: (reason, op, sn) => this.csWin?.error(reason, op, sn),
      csSlots: (kind, slots, type) => this.csWin?.slots(kind, slots, type),
      csNameChangeRules: (error, x) => this.csWin?.nameChangeRules(error, x),
      csNameChecked: (name, taken) => this.csWin?.nameChecked(name, taken),
      csWorldTransferRules: (error, x, worlds) => this.csWin?.worldTransferRules(error, x, worlds),
      csTransferBought: (kind, item) => this.csWin?.transferBought(kind, item),
      setField: (f) => {
        // an NPC's own shop doesn't go with you (the server has let it go)
        if (this.adminShopWin) { const w = this.adminShopWin; this.adminShopWin = null; this.windows.close(w); }
        this.setServerTime(f.serverTime);
        if (f.hp !== undefined && this.stats) this.stats.hp = f.hp;
        this.changeMap(f.mapId, { portalIdx: f.portal, pos: f.pos });
      },
      stats: (s, enable) => this.onStats(s, enable),
      gmHide: (on) => { this.gmHidden = on; },
      // ADMIN_RESULT 0x1C / 0x1B and MINIMAP_ON_OFF: off until the next map, check again, or the on/off flag
      minimap: (v) => { if (v === 'off') this.minimapOff = this.map; else if (v === 'check') this.minimapOff = null; else this.minimapFlag = v; },
      yellowTip: (again, a, b) => {
        if (this.yellowTipShown && !again) return;
        if (a) { for (const t of [a, b]) if (t) this.hud.message(t, '#ffff00'); this.yellowTipShown = true; }
      },
      status: (s) => this.hud.status(s),
      notice: (n) => this.hud.notice(n),
      fame: (f) => this.onFame(f),
      exclusiveAnswered: () => { this.releaseExclusive(); this.doorAnswered(); this.hopRefused?.(); this.fieldMode?.win?.answered?.(); },
      skillBookResult: (d) => this.onSkillBookResult(d),
      inventoryGrow: (type, limit) => { if (this.inventory) this.inventory.limits[type] = limit; },
      sortResult: (inv, mode) => this.windows?.wins.inventory?.setSortMode(inv, mode),
      avatarMega: (a) => { this.hud.megaphone([this.masked(`${a.name} : ${a.lines.join('')}`)], { ...CHAT_BAR.avatarMega, channel: a.channel, ear: a.ear }); this.avatarBanner.show(a); },
      avatarMegaClear: () => this.avatarBanner.clear(),
      tv: (d) => { this.tvWait = d.seconds; this.mapleTV.show({ ...d, lines: d.lines.map((l) => this.masked(l)) }); },
      tvOff: () => { this.tvWait = 0; this.mapleTV.clear(); },
      witchTowerScore: later((s) => this.onWitchTowerScore(s)),
      guildBossHealer: later((y) => this.guildBoss?.healerMove(y)),
      guildBossPulley: later((s) => this.guildBoss?.pulleyState(s)),
      // a family privilege in use: its icon (Family/RightIcon/<type>) in the buff row until it runs out
      familyPrivilege: (p) => { this.familyPrivilege = p ? { type: p.type, index: p.a, until: Date.now() + p.ms, dur: Math.max(1, p.ms) } : null; },
      mobSpeak: later((oid, s, l) => { const m = this.lifeByOid.get(oid); if (m && !m.pending) this.mobSay(m, s, l); }),
      // the Zakum Shrine / Horntail's Cave closing (a pink line); a random transform potion that failed
      bossShrine: later((which, kind, min) => {
        if (min < 0) return;
        const place = which === 'zakum' ? ['The Zakum Shrine', 'Zakum'] : ["The Horntail's Cave", 'Horntail'];
        this.hud.message(min === 0 ? `${place[0]} has closed.` : kind === 0 ? `${place[0]} will close if you do not summon ${place[1]} in ${min} minutes.` : `${place[0]} will close in ${min} minutes.`, CHAT_COLOR.error);
      }),
      randomMorph: later((reason, name) => {
        if (reason === 2) this.hud.message(`Failed to find user ${name}.`, CHAT_COLOR.error);
        else if (reason === 3) this.hud.message('\tYou can use random transform potion only in the town.', CHAT_COLOR.error);
      }),
      tradeMoneyLimit: () => this.windows.notice('Players that are Level 15 and below \r\nmay only trade 1 million mesos per day. \r\nYou have reached the limit today,\r\nplease try again tomorrow.'),
      serverNotice: (text) => this.windows.notice(text),
      questTimes: (list) => { this.quests?.setTimes(list); this.refreshQuestBlink?.(); },
      potionDiscount: (rate) => { this.potionRate = rate; },
      eventHelp: later((i) => this.eventHelp(i)),
      partyValue: (key, value) => { if (key === 'PRaid_Point') this.praidPoint = parseInt(value, 10) || 0; },
      fieldVariable: (key, value) => this.fieldVariable(key, value),
      csPurchaseExp: (v) => { if (this.account) this.account.purchaseExp = v; },
      csStamps: (ok, n) => this.csWin?.stamps(ok, n),
      csCharge: () => this.csWin?.charge(),
      csDeleted: (cashId, mp) => this.csWin?.deleted(cashId, mp),
      csPackageGift: (to, itemId, price) => this.csWin?.packageGift(to, itemId, price),
      csCouponGift: (to, items, mp) => this.csWin?.couponGift(to, items, mp),
      // a quest's effect: its message in your log, light blue (its art, Effect/Quest.img / Sound/Quest.img, isn't in v83's data)
      questEffect: later((msg) => { if (msg) this.hud.gain(msg, '#64B4F0'); }),
      tvError: (code) => { const t = TV_ERRORS[code]; if (t) this.hud.message(t, CHAT_COLOR.error); },
      tvResult: (text) => { this.cashBusy = false; if (text) this.windows.notice(text); },
      avatarMegaResult: (text) => { this.cashBusy = false; if (text) this.windows.notice(text); },
      spouseChat: (from, text) => this.hud.message(`${from ? `${from} : ` : ''}${this.masked(text)}`, CHAT_COLORS.spouse),
      groupChat: (c) => {
        // off in the Game Option, or a buddy, guild or alliance line from someone on the Blacklist: not shown
        if (!this.chatAllowed(c.mode) || (c.mode !== 1 && this.windows.wins.userlist?.blacklisted(c.name))) return;
        this.hud.message(`${c.name} : ${this.masked(c.text)}`, CHAT_COLORS[GROUP_KEYS[c.mode]] || '#fff');
      },
      whisper: (w) => this.onWhisper(w),
      claimStatus: (on) => { this.claimOn = on; },
      claimHours: (from, to) => { this.claimHours = [from, to]; },
      sueResult: (code) => this.hud.message(SUE_RESULTS[code] ?? SUE_RESULTS.other, CHAT_COLOR.error),
      claimResult: (code, again, left) => {
        let t = CLAIM_RESULTS[code];
        if (code === 2) {
          const made = 'Your report has been successfully registered.\r\n';
          t = this.gm ? 'You have successfully registered.'
            : !again ? 'The report has been successfully made.\r\nYou may not report for the rest of the day.'
              : left < 1 ? `${made}You have no report left this week.` : `${made}You have ${left} reports left this week.`;
        } else if (code === 0x47) {
          const [from, to] = this.claimHours || [0, 0];
          t = `You may only report from ${from} to ${to}.`;
        }
        if (t) this.windows.notice(t);
      },
      whisperResult: (r) => this.onWhisperResult(r),
      whisperBlocked: (b) => this.hud.message(b.notFound ? `Unable to find '${b.name}'` : `'${b.name}' have currently disabled whispers.`, b.notFound ? CHAT_COLORS.notice : CHAT_COLORS.whisper),
      findResult: (f) => this.onFindResult(f),
      buddies: (list) => { this.buddies = list; },
      // a buddy coming online gets its balloon (a guildmate's comes from the guild); one moving onto your channel gets the same-channel one
      buddyChannel: (id, ch, inShop) => {
        const b = this.buddies.find((x) => x.id === id);
        if (!b) return;
        const was = b.channel; b.channel = ch; b.inShop = inShop;
        if (was < 0 && ch >= 0) { if (!this.guild?.members.some((m) => m.id === id)) notifyLogin(this.windows, b.name); }
        else if (was !== ch && ch === this.channel) notifyLogin(this.windows, b.name, true);
      },
      buddyCapacity: (n) => { this.buddyCapacity = n; },
      buddyMessage: (code, reason) => {
        const t = [0x10, 0x11, 0x13, 0x16].includes(code) ? reason || BUDDY_DENIED : BUDDY_MESSAGES[code];
        if (t) this.windows.notice(t);
      },
      buddyUpdate: (id, entry) => { const i = this.buddies.findIndex((x) => x.id === id); if (i >= 0) this.buddies = this.buddies.map((x, k) => (k === i ? entry : x)); },
      buddyRequest: (b) => {
        if (b.entry && !this.buddies.some((x) => x.id === b.entry.id)) this.buddies = [...this.buddies, b.entry];
        notify(this.windows, 'buddy', b.name).then((ok) => (ok ? this.net.buddyAccept(b.id) : this.net.buddyDelete(b.id)));
      },
      party: (p) => this.onParty(p),
      guild: (d) => this.onGuild(d),
      alliance: (d) => this.onAlliance(d),
      // the guild BBS only takes its packets while it is open
      bbs: (d) => { if (this.windows?.isOpen('guildbbs')) this.windows.wins.guildbbs.onPacket(d); },
      // other players' guild tags: held for one still spawning
      guildName: later((id, name) => this.onOther(id, (o) => { o.guild = name; if (!name) o.emblem = null; })),
      guildMark: later((id, emblem) => this.onOther(id, (o) => { o.emblem = emblem; })),
      // the group name runs into the member's name: "<GuildName has advanced..."
      notifyJob: (n) => { if (n.type <= 1) this.hud.message(`<${n.type ? 'Family' : 'Guild'}${n.name} has advanced to a(an) ${advanceName(n.job)}.`, CHAT_COLOR.error); },
      notifyMarriage: (n) => { if (n.type <= 1) this.hud.message(`<${n.type ? 'Family' : 'Guild'}${n.name} is now married. Please congratulate them.`, CHAT_COLOR.error); },
      notifyLevel: (n) => this.hud.message(`<${n.type === 2 ? 'Guild' : 'Family'}> ${n.name} has reached Lv. ${n.level}.`, CHAT_COLOR.error),
      tradeOpen: (t) => {
        if (this.tradeWin) return;
        const w = this.tradeWin = this.windows.show(t.cash ? new CashTradeWin(this.windows) : new TradeWin(this.windows), null);
        w.slot = t.slot;
        if (t.partner) w.partnerJoined(t.partner, this.lookFrom(t.look)); else w.say('Waiting for the other player to accept...', '#555');
        if (!this.mobileHud?.shown) {   // (MOBILE UI opens its own beside the trade)
          const inv = this.windows.open('inventory');
          if (t.cash && inv) this.besideCashRoom(inv, w);
        }
      },
      // a guild alliance's invitation: refused at once with alliance invitations off in the Game Option or while
      // another is up; O takes it
      allianceInvite: later((id, from, guildName) => {
        const mine = this.guild?.name || '';
        // refusals as the client sends them: 0x14 alliance invitations off, 0x15 another one up, 0x16 declined
        if (!this.optionAllowed('allianceInvite')) { this.net.allianceDeny(from, mine, 0x14); return; }
        if (this.windows.order.some((w) => w.kind === 'alliance')) { this.net.allianceDeny(from, mine, 0x15); return; }
        notify(this.windows, 'alliance', from).then((ok) => (ok ? this.net.allianceAccept(id, mine) : this.net.allianceDeny(from, mine, 0x16)));
      }),
      // trade requests off in the Game Option, or from someone on the Blacklist: turned down at once (reason 4)
      tradeInvite: (name, id, cash) => {
        if (!this.optionAllowed('tradeRequest') || this.windows.wins.userlist?.blacklisted(name)) { this.net.tradeDecline(id, 4); return; }
        notify(this.windows, cash ? 'cashTrade' : 'trade', name).then(async (ok) => {
          if (!ok) { this.net.tradeDecline(id, 3); return; }
          if (!cash) { this.net.tradeAccept(id); return; }
          // a cash trade: the birthday first (cancelled, it's turned down)
          const b = await this.askBirthday();
          if (b === null) this.net.tradeDecline(id, 3); else this.net.cashTradeAccept(b, id);
        });
      },
      // a cash trade's birthday step answered (only with no room open): asked again, or on to the room / the visit
      cashTradeBirthday: (e) => {
        if (this.tradeWin) return;
        if (!e.ok) { this.askBirthday().then((b) => { if (b !== null) this.net.cashTradeBirthday(e, b); }); return; }
        if (e.action === 0) this.net.cashTradeStart(e.value);
        else if (e.action === 4) this.net.tradeVisit(e.value, e.f, e.s, e.buf);
      },
      tradePartner: (name, look) => this.tradeWin?.partnerJoined(name, this.lookFrom(look)),
      tradeItem: (side, slot, it) => this.tradeWin?.setItem(side, slot, it),
      tradeMeso: (side, v) => this.tradeWin?.setMeso(side, v),
      tradeConfirm: () => this.tradeWin?.partnerConfirmed(),
      // room chat from the other seat has its curse words masked
      // your own line in #006699, your partner's in black
      tradeChat: (text, slot) => { const mine = slot === this.tradeWin?.slot; this.tradeWin?.say(mine ? text : this.maskedLine(text), mine ? '#006699' : '#000'); },
      tradeEnd: (result) => this.tradeWin?.ended(result),
      // player shops
      shopOpen: later(async (d) => {
        this.playerShop?.end();
        const win = new PlayerShopWin(this.windows, d);
        await this.assets.preload(win.frames());      // its art the first time a shop opens
        this.playerShop = this.windows.show(win, null);
      }),
      shopItems: later((items, mesos) => this.playerShop?.setItems(items, mesos)),
      merchantCheck: later((e) => this.onMerchantCheck(e)),
      messenger: later((e) => this.onMessenger(e)),
      family: later((e) => this.onFamily(e)),
      shopSold: later((i, qty, buyer) => this.playerShop?.soldUpdate(i, qty, buyer)),
      shopBuyResult: later((code) => this.playerShop?.buyResult(code)),
      shopRowGone: later((count, idx) => this.playerShop?.rowGone(count, idx)),
      // an invitation's answer, as a line in the chat log
      inviteReply: later((code, name) => {
        const t = { 1: 'Unable to find the character.', 2: `'${name}' is doing something else right now.`, 3: `'${name}' have denied invitation.`, 4: `'${name}' is currently not accepting any invitation.` }[code];
        if (code !== 0) this.hud.message(t ?? '', CHAT_COLOR.error);
      }),
      shopVisitor: later((slot, name, look) => this.playerShop?.visitor(slot, name, look)),
      shopChat: later((slot, text) => this.playerShop?.seatSay(slot, slot === this.playerShop.slot ? text : this.maskedLine(text))),
      shopOrganized: later((mesos) => this.playerShop?.organized(mesos)),
      shopMesoTaken: later(() => this.playerShop?.mesoTaken()),
      shopVisits: later((list) => this.playerShop?.showVisits(list)),
      shopBlacklist: later((list) => this.playerShop?.showBlacklist(list)),
      shopLeft: later((slot) => this.playerShop?.left(slot)),
      shopClosed: later((reason, result) => {
        this.playerShop?.end(reason);
        // REAL_CLOSE_MERCHANT's result: what came back to you when the store closed
        if (MERCHANT_CLOSED[result]) this.windows.notice(MERCHANT_CLOSED[result]);
      }),
      roomError: later((code) => { if (ROOM_ERRORS[code]) this.windows.notice(ROOM_ERRORS[code]); }),
      merchantSpawn: later((m) => this.boards.spawn(m)),
      merchantUpdate: later((owner, info) => this.boards.update(owner, info)),
      merchantRemove: later((owner) => this.boards.remove(owner)),
      duey: later((e) => this.onDuey(e)),
      accountGender: (g) => { this.accountGender = g; },
      incubated: later((id, count) => this.onIncubated(id, count)),
      makerOutcome: later((d) => makerOutcome(this, d)),
      hammer: (e) => { if (this.hammerWin && this.windows.order.includes(this.hammerWin)) this.hammerWin.onResult(e); else this.releaseExclusive(); },
      gameRoom: later((room) => this.openGameRoom(room)),
      gameOp: (e) => this.onGameOp(e),
      owlPopular: (ids) => this.owlWin?.setPopular(ids),
      owlResults: later((d) => this.onOwlResults(d)),
      owlLink: (code) => { if (this.owlResult && this.windows.order.includes(this.owlResult)) this.owlResult.onLink(code); },
      csSurprise: (e) => this.csWin?.surprise(e),
      mapleLifeName: (code) => this.mapleLife?.onName(code),
      mapleLifeCreated: (result, code) => this.mapleLife?.onCreated(result, code),
      vega: (v) => { if (this.vegaWin && this.windows.order.includes(this.vegaWin)) this.vegaWin.onResult(v); },
      treasureBoxOpened: later((id) => this.openStep(TreasureBoxWin, 1, id === 4280000 || id === 4280002)),
      proposal: later((name, id) => this.onProposal(name, id)),
      wishListInput: later(() => this.openWishListInput()),
      weddingGifts: later((e) => this.onWeddingGifts(e)),
      marriageResult: later((e) => this.onMarriageResult(e)),
      newYearCard: later((e) => this.onNewYearCard(e)),
      kite: later((k) => this.kites.spawn(k)),
      kiteRemove: later((type, id) => this.kites.remove(type, id)),
      kiteRefused: () => this.windows.notice("You can't fly it there."),
      jukebox: later((id, name) => this.onJukebox(id, name)),
      mesoBag: (mesos) => this.windows.notice(mesos == null ? 'You have failed to use the meso bag.' : `You have used the meso bag\r\nto receive ${mesos} mesos.`),
      cancelResult: (kind, v, reason) => this.onCancelResult(kind, v, reason),
      cancelNotRequested: () => this.windows.notice('The character you logged on with\r\nhas not requested a name change.'),
      memoSent: () => this.windows.notice('The note has successfully been sent'),
      memoFailed: (code) => {
        const t = ['The other character is online now.\r\nPlease use the whisper function,', 'Please check the name of the receiving character.', "The receiver's inbox is full.\r\nPlease try again."][code];
        if (t) this.windows.notice(t);
      },
      chalkboard: later((id, text) => { const ent = id === this.player.id ? this.player : this.others.get(id); if (ent) ent.chalk = text && this.masked(text); }),
      rocks: (vip, list) => { if (this.rocks) this.rocks[vip ? 'vip' : 'regular'] = list; },
      rockError: (code) => {
        const name = this.rockTarget || ''; this.rockTarget = '';
        const t = { 5: 'You cannot go to that place.', 8: 'You cannot go to that place.', 9: "It's the map you're currently on.", 10: 'This map is not available to enter for the list.',
          11: 'Users below level 7 are not allowed \r\nto go out from Maple Island.' }[code]
          ?? (code === 6 || code === 7 ? `${name} is currently difficult to locate, so\r\nthe teleport will not take place.` : null);
        if (t) this.windows.notice(t);
      },
      charBox: later((id, box) => { const ent = id === this.player.id ? this.player : this.others.get(id); if (ent) ent.box = box; }),
      charInfo: (i) => { this.releaseExclusive(); if (this.infoWin) this.windows.close(this.infoWin); this.infoWin = this.windows.show(new CharInfoWin(this.windows, i), null); },
      // a Party Search invitation comes as "PS: <leader>"
      // refused at once with party invites switched off, from someone on the Blacklist, or while another is up;
      // an auto-join one (Party Search) joins straight away
      partyInvite: (p) => {
        const from = p.name.startsWith('PS: ') ? p.name.slice(4) : p.name;
        // a Party Search one is ignored with party or Party Search invitations off, or from someone on the Blacklist
        if (p.autoJoin) { if (this.optionAllowed('partyInvite') && this.optionAllowed('partySearch') && !this.windows.wins.userlist?.blacklisted(from)) this.net.partyJoin(p.id, p.autoJoin); return; }
        const me = this.player.name, open = this.windows.order.some((w) => w.kind === 'party' || w.kind === 'partySearch');
        if (!this.optionAllowed('partyInvite') || this.windows.wins.userlist?.blacklisted(from) || open) { this.net.partyDeny(p.name, me, open ? 0x16 : 0x15); return; }
        notify(this.windows, 'party', p.name).then((ok) => (ok ? this.net.partyJoin(p.id) : this.net.partyDeny(p.name, me, 0x17)));
      },
      partyMessage: (code, text) => {
        const t = code === 0x24 ? text || PARTY_ERROR : PARTY_MESSAGES[code] ?? PARTY_ERROR;
        if (t) this.hud.message(code === 0x24 ? t : t.replace('%s', text), CHAT_COLORS.notice);
      },
      partyHp: (id, hp, maxHp) => { const m = this.party?.members.find((x) => x.id === id); if (m) Object.assign(m, { hp, maxHp }); },
      chat: later((c) => this.onChat(c)),
      spawnPlayer: later((d) => this.spawnPlayer(d)),
      clock: later((secs) => {
        // a Dojo floor draws its own clock
        if (secs !== null && Number(this.map?.info?.fieldType) === 14) { (this.dojo ??= new DojoWindow(this)).clock(secs); return; }
        // a Pyramid stage times itself in its own window
        if (secs !== null && Number(this.map?.info?.fieldType) === 23) { (this.pyramid ??= new PyramidWindow(this)).clock(secs); return; }
        // the Coconut Harvest's board counts the time down itself
        if (secs !== null && this.fieldMode?.clock) { this.fieldMode.clock(secs); return; }
        this.clock = secs === null ? null : { end: performance.now() + secs * 1000, dur: secs * 1000 }; if (secs !== null) this.loadClockArt();
      }),
      // OX_QUIZ: the question (Etc/OXQuiz.img/<set>/<n>/q) or its answer (d, a space, "[Answer:O]" for a = 1, else X)
      // on the quiz's own FloatNotice/0, over the weather's, until the next; 0 takes it down. A question starts the
      // field clock at 30s, or starts one already up over again.
      oxQuiz: later(async (ask, set, id) => {
        const q = id ? (await this.assets.json('Etc/OXQuiz.img'))?.[set]?.[id] : null;
        if (!q) { this.quizNotice = null; return; }
        let text;
        if (ask) {
          text = String(q.q ?? '');
          if (this.clock) this.clock.end = performance.now() + (this.clock.dur ?? 30000);
          else { this.clock = { end: performance.now() + 30000, dur: 30000 }; this.loadClockArt(); }
        } else {
          const d = String(q.d ?? '');
          text = `${d}${d ? ' ' : ''}[Answer:${Number(q.a) ? 'O' : 'X'}]`;
        }
        const N = this.windows.W.FloatNotice?.[0];
        await this.assets.preload([N?.[0], N?.[1], N?.[2]].filter(Boolean));
        this.quizNotice = { text, N };
      }),
      fieldClock: later((h, m, s) => { this.fieldClock = { secs: h * 3600 + m * 60 + s, at: performance.now() }; this.loadClockArt(); }),
      ship: later((move) => this.shipMove(move)),
      // the Balrog's ship comes alongside: its music cuts in, for the rest of the voyage
      mistSpawn: later((d) => this.addMist(d)),
      mistRemove: later((oid) => this.mists?.delete(oid)),
      doorSpawn: later((d) => {
        this.addDoor(d.owner, d.x, d.y, false, d.launched);
      }),
      doorRemove: later((owner) => this.doors?.delete(owner)),
      // your own Mystic Door's record (out of a party): its town and the field it opens on, then the town doors again
      townPortal: later((town, area, pos) => {
        this.ownDoor = town === 999999999 || area === 999999999 ? null : { town, area, x: pos?.x ?? 0, y: pos?.y ?? 0 };
        this.refreshTownDoors(true);
      }),
      showChair: later((id, itemId) => { const rp = this.others.get(id); if (rp) rp.chair = itemId; if (itemId) this.chairArt(itemId); }),
      cancelChair: later((seat) => this.chairAnswer(seat)),
      removePlayer: later((id) => { const rp = this.others.get(id); this.spawning?.delete(id); this.vfx?.untomb(rp); this.others.delete(id); this.forgetPlayer(rp); this.dragons.delete(id); for (const [k, p] of this.pets) if (p.owner === id) this.pets.delete(k); }),
      spawnDragon: later((d) => this.dragons.set(d.owner, new Dragon(d))),
      moveDragon: later((owner, start, moves) => this.dragons.get(owner)?.move(start, moves)),
      petSpawn: later((d) => this.addPet(d)),
      petRemove: later((owner, slot, reason) => this.removePet(owner, slot, reason)),
      petMove: later((owner, slot, moves) => { const pet = this.pets.get(`${owner}:${slot}`); if (pet && !pet.mine) pet.applyMovement(moves); }),
      // others' pets act out what their owner's client says; yours already did
      petChat: later((owner, slot, type, act, text, balloon) => { const pet = this.pets.get(`${owner}:${slot}`); if (pet && !pet.mine) pet.react(type, act, text, balloon); }),
      petCommand: later((owner, slot, type, cmd, ok, balloon) => this.onPetCommand(owner, slot, type, cmd, ok, balloon)),
      petName: later((owner, slot, name, tag) => { const pet = this.pets.get(`${owner}:${slot}`); if (pet) { pet.name = name; pet.nameTagOn = tag; } }),
      petExceptions: later((owner, slot, sn, ids) => {
        const pet = this.pets.get(`${owner}:${slot}`);
        if (pet?.mine && BigInt.asIntN(64, sn) === BigInt.asIntN(64, pet.sn)) (this.petExcluded ??= new Map()).set(pet.uid, ids);
      }),
      weather: later((type, id, text) => { if (id) this.weather.start(id, text); else this.weather.stop(); }),
      // 4: a sound from Sound/Field.img; 6: the map's music changes until the next map
      // the notice the server sends before it cuts you off (kicked, banned): if the cut comes while it is up, its OK
      // goes back to the login screen; if it was closed already, it comes up again in place of the update box
      police: (text) => {
        const note = this.cutOffNote = { text, open: true };
        this.windows.notice(text).then(() => { note.open = false; if (this.leaving === true) this.leave(); });
      },
      fieldEffect: later((type, str, d) => {
        // 0: Effect/Summon.img/<n> once at (x, y) on the map, and Sound/Summon.img/<n> by how far it is from you
        if (type === 0) {
          this.assets.json('Effect/Summon.img').then((s) => this.vfx.at(s?.[d.n], d.x, d.y));
          const p = this.player, dist = p ? Math.hypot(d.x - p.x, d.y - p.y) : Infinity;
          sfx.play(`Summon/${d.n}`, { volume: (dist < 250 ? 100 : dist <= 1000 ? Math.trunc(120 - 0.08 * dist) : 40) / 100 });
        }
        if (type === 1) this.shakeScreen(30, d.heavy, d.delay);   // 1: the tremble (with the shake option on)
        // 7: Map/Effect.img/miro/RR1/<a>, RR2/<b> and RR3/<c> on the screen
        if (type === 7) { this.vfx.screen(`miro/RR1/${d.a}`); this.vfx.screen(`miro/RR2/${d.b}`); this.vfx.screen(`miro/RR3/${d.c}`); }
        if (type === 3 && str) this.vfx.screen(str);   // 3: Map/Effect.img/<str> on the screen
        if (type === 4 && str) sfx.play(`Field/${str}`);
        if (type === 6 && str) { this.fieldBgm = str.replace(/^Sound\//, '').replace('.img', ''); music.play(this.fieldBgm); }
      }),
      openUI: later((type) => this.openUI(type)),
      guide: later((on) => this.spawnGuide(on)),
      guideSay: later((text, w, ms) => this.guide?.say(text, w, ms)),
      guideShow: later((n, ms) => this.guide?.show(n, ms)),
      spouseMap: (map, id) => { this.spouseMap = map; this.spouseId = id; },
      backEffect: later(({ mode, back, ms }) => { if (mode === 0 || mode === 1) this.map?.fadeBack(back, mode === 0 ? 255 : 0, ms); }),
      backEffectClear: later(() => this.map?.resetBacks()),
      cashPetFood: later((slot) => {
        if (slot === -1) { this.windows.notice('Your pet cannot consume this food.\r\nPlease check again.'); return; }
        if (slot < 0) return;
        const pet = this.pets.get(`${this.player.id}:${slot}`);
        if (pet) sfx.play(`Pet/${pet.id}/eat`);
      }),
      petPotion: (kind, id) => { (this.petPotions ??= {})[kind] = id || null; },
      petEffect: later((owner, slot, effect) => { const pet = this.pets.get(`${owner ?? this.player.id}:${slot}`); if (pet) this.petEffect(pet, effect); }),
      movePlayer: later((id, moves) => { const rp = this.others.get(id); if (rp) rp.applyMovement(moves); else this.spawning?.get(id)?.push((r) => r.applyMovement(moves)); }),
      playerLook: later((id, look, rings) => { const rp = this.others.get(id); if (rp) rp.rings = rings; this.updateOtherLook(id, look); }),
      attack: later((a) => this.onRemoteAttack(a)),
      expression: later((id, emote) => { const rp = this.others.get(id); if (rp) { setExpression(rp, emote); this.emotionEffect(rp, emote); } }),
      itemEffect: later((id, item) => { const rp = this.others.get(id); if (rp) this.setItemEffect(rp, item); }),
      hitNumbers: later((id, item) => {
        const put = (ent) => { ent.hitNumbers = item; this.vfx?.wantNumbers(item); }, rp = id === this.player.id ? this.player : this.others.get(id);
        if (rp) put(rp); else this.spawning?.get(id)?.push(put);
      }),
      consumeEffect: later((id, item) => { const ent = id === this.player.id ? this.player : this.others.get(id); if (ent) this.setConsumeEffect(ent, item); }),
      playerHearts: later((id, n) => { const ent = id === this.player.id ? this.player : this.others.get(id); if (ent) this.setHearts(ent, n); }),
      scrollEffect: later((e) => this.onScrollEffect(e)),
      bookCard: later((id, count) => {
        const b = this.monsterBook;
        if (count > (b.cards[id] || 0)) { b.cards[id] = count; sfx.play('Game/mCardGet'); this.hud.message(`You have obtained a card: ${this.windows.itemName(id)} (${count}/5)`, '#9fe07a'); this.vfx?.play('MonsterBook', this.player); }
        else this.hud.message('That card is already full in your Monster Book.', '#fff');
      }),
      bookCover: later((id) => { this.monsterBook.cover = id; }),
      macros: later((list) => { this.macros = Array.from({ length: 5 }, (_, i) => list[i] || { name: '', shout: false, skills: [0, 0, 0] }); this.statusBar?.render(); }),
      summonSpawn: later((d) => { this.summons.get(d.oid)?.die(); this.summons.set(d.oid, new Summon(this, d)); }),
      summonRemove: later((owner, oid, animated) => { const sm = this.summons.get(oid); if (!sm) return; if (animated) sm.die(); else this.summons.delete(oid); }),
      summonMove: later((owner, oid, moves) => this.summons.get(oid)?.applyMovement(moves)),
      summonAttack: later((owner, oid, dir, hits) => {
        const sm = this.summons.get(oid);
        if (!sm || sm.mine) return;
        const which = (dir & 0x7f) === 5 && sm.node?.attack2 ? 'attack2' : 'attack1';
        sm.facingRight = !(dir & 0x80); sm.play(which);
        this.summonTiles(sm, sm.node?.[which]?.info, !sm.facingRight, Number(sm.node?.[which]?.info?.attackAfter) || 300);
        this.summonEffect(sm, sm.node?.[which]?.info, !sm.facingRight);
        this.after(sm.node?.[which]?.info?.attackAfter || 300, () => {
          hits.forEach((h, i) => { const m = this.lifeByOid.get(h.mob); if (m) this.summonHit(sm, m, [h.dmg], false, which, i); });
        });
      }),
      // a struck summon: the attack's hit art on it (and its CharDam sound), and when it was hurt its hit pose for 1.5s
      summonDamaged: later(async (owner, oid, damage, attack, mobId, dir) => {
        const sm = this.summons.get(oid);
        if (!sm) return;
        if (damage > 0) { sm.hitUntil = performance.now() + 1500; sm.play('hit'); }
        if (!mobId || attack < 0) return;
        if (CHAR_DAM[attack]) sfx.play(`Mob/${pad(mobId, 7)}/${CHAR_DAM[attack]}`, { volume: this.volumeAt(sm.x, sm.y) });
        const hit = (await this.assets.json(`Mob/${pad(mobId, 7)}.img`))?.[`attack${attack + 1}`]?.info?.hit, fx = hit && Game.fxNode(hit);
        if (!fx) return;
        const anim = new Anim(fx, false);
        await this.assets.preload(anim.frames);
        if (Number(hit.attach)) this.fx.push({ anim, follow: sm, flip: !!sm.facingRight });
        else this.fx.push({ anim, x: sm.x - 15 + Math.random() * 30, y: sm.y - 40 + Math.random() * 40, flip: !!dir });
      }),
      summonSkill: later((owner, oid, action) => this.summonPose(owner, oid, action)),
      playerDamaged: later((d) => this.onPlayerDamaged(d)),
      spawnMob: later(async (m) => {
        this.deadMobs?.delete(m.oid);
        // one already here (Zakum's body, once its arms are gone) stays as it is, with only its statuses set afresh
        const had = this.lifeByOid.get(m.oid);
        if (had && !had.pending) {
          had.removeStatus(had.status.first, had.status.second);
          for (const s of m.statuses) this.applyMobStatus(had, s);
          return;
        }
        await this.spawnLife('Mob', m, false);
        const e = this.lifeByOid.get(m.oid);
        if (e && !e.pending) for (const s of m.statuses) this.applyMobStatus(e, s);
      }),
      controlMob: later(async (m, aggro) => {
        let e = this.lifeByOid.get(m.oid);
        // with several people on one monster the server can hand it over just after it has died: taken as a monster
        // coming in, it would stand there for good, since no second death ever comes for it
        if (!e && this.deadMobs?.has(m.oid)) return;
        if (e && !e.pending) { e.controlled = true; e.fly = null; e.moveWait = false; e.moveAggro = false; e.movedOnce = false; } else { await this.spawnLife('Mob', m, true); e = this.lifeByOid.get(m.oid); }
        if (e && !e.pending) for (const s of m.statuses) this.applyMobStatus(e, s);   // what it was already under
        if (aggro && e && !e.pending && e.aggro?.kind !== 'Mob') e.chase(this.player);      // the server wants it after us (not off a monster it was set on)
      }),
      // (one still loading: its placeholder is marked, and it comes in not controlled)
      // (no longer ours: waiting on the answer to a move, none of our blows moves it until its new controller's first
      // move; answered with leave to attack, the same; answered without, they do)
      stopControl: later((oid) => { const e = this.lifeByOid.get(oid); if (e) { e.controlled = false; e.aggro = null; e.ctlState = e.moveWait ? -1 : e.moveAggro ? -3 : -2; } }),
      reactorSpawn: later((d) => this.spawnReactor(d)),
      weddingProgress: later((...a) => this.weddingProgress(...a)),
      weddingEnd: later(() => this.weddingEnd()),
      mobMoveResponse: later((oid, r) => {
        const e = this.lifeByOid.get(oid);
        if (!e || e.pending || e.kind !== 'Mob') return;
        e.mp = r.mp;
        if (!r.stale) e.moveWait = false;   // the answer to the last move: the next path may be planned
        e.moveAggro = !r.stale && !!r.aggro;   // with the go-ahead it may attack or cast (a stale answer takes it away)
        if (r.stale || !e.controlled) return;
        if (r.aggro && e.aggro !== this.player && e.aggro?.kind !== 'Mob') e.chase(this.player);   // (a struck monster already gives chase on its own; one set on a monster keeps it)
      }),
      mobResetAnim: later((oid) => {
        const e = this.lifeByOid.get(oid);
        if (!e || e.pending) return;
        e.appearing = false; delete e.fadeInAt; e.state = ''; e.setState(e.flying ? 'fly' : 'stand');
        e.doFirstOnly = true;   // until its next attack or skill, only its doFirst attacks
      }),
      // the Monster Carnival (fieldmodes.js, ui/carnival.js)
      carnivalStart: later((d) => (this.fieldMode?.carnivalStart ? this.fieldMode.carnivalStart(d) : this.setCarnivalTeam(d.team))),
      carnivalCP: later((...a) => this.fieldMode?.carnivalCP?.(...a)),
      carnivalPartyCP: later((...a) => this.fieldMode?.carnivalPartyCP?.(...a)),
      carnivalSummon: later((...a) => this.fieldMode?.carnivalSummon?.(...a)),
      carnivalMessage: later((...a) => this.fieldMode?.carnivalMessage?.(...a)),
      carnivalDied: later((...a) => this.fieldMode?.carnivalDied?.(...a)),
      carnivalLeave: later((...a) => this.fieldMode?.carnivalLeave?.(...a)),
      carnivalResult: later((...a) => this.fieldMode?.carnivalResult?.(...a)),
      // the Snowball event (fieldmodes.js)
      snowState: later((...a) => this.fieldMode?.snowState?.(...a)),
      snowHit: later((...a) => this.fieldMode?.snowHit?.(...a)),
      snowMessage: later((...a) => this.fieldMode?.snowMessage?.(...a)),
      coconutHit: later((...a) => this.fieldMode?.coconutHit?.(...a)),
      coconutScore: later((...a) => this.fieldMode?.coconutScore?.(...a)),
      ariantScores: later((list) => this.fieldMode?.ariantScores?.(list)),
      ariantResult: later(() => this.fieldMode?.ariantResult?.()),
      rpsGame: later((mode, d) => this.rpsGame(mode, d)),
      // LEFT_KNOCK_BACK (the Snowball event): 300 left and 300 up, as a blow's impact
      leftKnockBack: later(() => {
        const p = this.player, impact = (v, k) => (k > 0 ? (v < k ? Math.min(v + k, k) : v) : (v > k ? Math.max(v + k, k) : v));
        if (this.dead) return;
        if (p.fh) p.y = Math.floor(p.y - 1);
        p.fh = null; p.ladder = null;
        p.vx = impact(p.vx || 0, -300); p.vy = impact(p.vy || 0, -300);
      }),
      // Homing Beacon / Bullseye marks the monster it goes after with the skill's mob art; a new mark (or none) ends the last
      homingBeacon: later(async (skill, oid) => {
        if (this.beaconMob) this.beaconMob.beaconMark = null;
        const m = oid ? this.lifeByOid.get(oid) : null;
        this.beaconMob = m && !m.pending ? m : null;
        if (!this.beaconMob) return;
        const fx = Game.fxNode((await this.skills?.ensure(skill))?.mob);
        if (!fx || this.beaconMob !== m) return;
        const anim = new Anim(fx, true);
        await this.assets.preload(anim.frames);
        if (this.beaconMob === m) m.beaconMark = anim;
      }),
      mobSkillOffer: later((oid, skill, level) => { const e = this.lifeByOid.get(oid); if (e && !e.pending && e.controlled && skill) e.nextSkill = { skill, level }; }),
      disease: later((d) => this.onDisease(d)),
      healNumber: later((id, amount) => { const ent = id === null ? this.player : this.others.get(id); if (ent && amount > 0) this.vfx?.damage(ent, [amount], 'blue'); }),
      foreignDisease: later((id, d) => this.onForeignDisease(id, d)),
      foreignMorph: later((id, morph) => this.onOther(id, (rp) => this.setMorph(rp, morph))),
      foreignGhost: later((id, v) => this.onOther(id, (rp) => this.setGhost(rp, v))),
      foreignCancel: later((id, m1, m2) => this.onOther(id, (rp) => {
        if (rp.diseases) rp.diseases = rp.diseases.filter((x) => !((x.m1 & m1) || (x.m2 & m2)));
        if (BigInt.asUintN(64, BigInt(m2)) & COMBO_MASK) rp.combo = 0;
        if (BigInt.asUintN(64, BigInt(m1)) & RIDING_MASK) { if (rp.mount) this.mountArt(rp, rp.mount); rp.mount = 0; }
        if (BigInt.asUintN(64, BigInt(m2)) & DS_MASK || BigInt.asUintN(64, BigInt(m1)) & WW_MASK) rp.hidden = false;
        if (BigInt.asUintN(64, BigInt(m2)) & SP_MASK) rp.partner = false;
        if (BigInt.asUintN(64, BigInt(m2)) & MORPH) this.setMorph(rp, 0);
        if (BigInt.asUintN(64, BigInt(m2)) & GHOST_MASK) this.setGhost(rp, 0);
        const lo = BigInt.asUintN(64, BigInt(m2)), hi = BigInt.asUintN(64, BigInt(m1));
        if (lo & SOUL_ARROW_MASK) rp.soulArrow = false;
        if (lo & WEAPON_CHARGE_MASK) rp.weaponCharge = 0;
        if (hi & ENERGY_MASK) rp.energy = 0;
        if (hi & DASH_MASK) rp.dash = 0;
        if (hi & INFUSION_MASK) rp.speedInfusion = 0;
        if (lo & BARRIER_MASK) rp.barrier = false;
        if (lo & DOJO_POWER_MASK) rp.dojoPower = false;
        if (lo & DOJO_INVINCIBLE_MASK) rp.dojoInvincible = false;
      })),
      // a mount's level / exp / tiredness; levelling up plays the pet level-up effect on its rider (the client's)
      mountInfo: later(async (id, level, exp, tired, up) => {
        const ent = id === this.player.id ? this.player : this.others.get(id);
        if (id === this.player.id) this.mountInfo = { level, exp, tired };
        if (ent) ent.mountTired = mountTired(level, tired);
        if (up && ent) sfx.play('Game/LevelUp');
        const node = up && ent && (await this.assets.json('Effect/PetEff.img'))?.Basic?.LevelUp;
        if (!node) return;
        const anim = new Anim(node, false);
        await this.assets.preload(anim.frames);
        this.fx.push({ anim, follow: ent, flip: false });
      }),
      foreignMount: later((id, item) => this.onOther(id, (rp) => { rp.mount = item; this.mountData(item); if (item) this.mountArt(rp, item); })),
      foreignPartner: later((id) => this.onOther(id, (rp) => { rp.partner = true; })),
      foreignHidden: later((id) => this.onOther(id, (rp) => { rp.hidden = true; })),
      foreignCombo: later((id, value) => { const rp = this.others.get(id); if (rp) rp.combo = value; }),
      // the rest of another player's buffs: Soul Arrow (their shots), Weapon Charge, a full Energy Charge's aura, Dash,
      // Speed Infusion
      foreignBuffs: later((id, st) => this.onOther(id, (rp) => {
        if (st.soulArrow) rp.soulArrow = true;
        if (st.weaponCharge) rp.weaponCharge = st.weaponCharge;
        if (st.dashSpeed || st.dashJump) {
          const id = (st.dashSpeed || st.dashJump).reason;
          rp.dash = id;
          if (DASH_LOOPS.has(id)) this.dashLoop(rp, id, () => rp.dash === id && this.others.get(rp.id) === rp);
        }
        if (st.partyBooster) rp.speedInfusion = st.partyBooster.value;
        if (st.energyCharged) { rp.energy = st.energyCharged.value; this.energyAura(rp, st.energyCharged.reason); }
        if (st.barrier) { rp.barrier = true; this.barrierShield(rp); }
        if (st.dojoPower) this.dojoLoop(rp, 'dojoPower', 1011);
        if (st.dojoInvincible) this.dojoLoop(rp, 'dojoInvincible', 1010);
      })),
      // Hypnotize: the last monster put under it is the one whose attacks count; its end clears that, whichever it was
      // Hypnotize put on a monster makes it the one Hypnotized monster that counts, with no target; any monster's
      // Hypnotize ending takes its target away and leaves none counting
      mobStatus: later((oid, s) => { const e = this.lifeByOid.get(oid); if (e && !e.pending) { if (s.second & HYPNOTIZE) { this.lastHypnotized = e; e.aggro = e.chased = null; } this.applyMobStatus(e, s); } }),
      mobStatusCancel: later((oid, first, second) => {
        const e = this.lifeByOid.get(oid);
        if (!e || e.pending) return;
        if (second & HYPNOTIZE) { e.aggro = e.chased = null; this.lastHypnotized = null; }
        e.removeStatus(first, second);
      }),
      reactorHit: later((d) => { const r = this.reactors?.get(d.oid); if (r) r.hit(d.state, d.delay, d.index, d.block); }),
      reactorDestroy: later((d) => { const r = this.reactors?.get(d.oid); if (r) r.destroy(d.state); }),
      moveMob: later((oid, start, moves, act, skill, level, data = 0, possible = false) => {
        const e = this.lifeByOid.get(oid);
        if (!e || e.pending || e.controlled) return;
        // while it plays a move our own blow gave it, its controller's ordinary moves are passed over, as the client
        // does: one saying it may attack next, or an attack, takes it back (breaking off ours). Its last move's say
        // decides whether our next blow moves it (see Life.movable)
        const attack = act >= 24 && act <= 41;
        if (e.ctlState === 1 && !possible && !attack) return;
        if (e.ctlState === 1) e.cutPath();
        e.ctlState = possible ? -3 : -2;
        // a path that opens with a blow's push is its controller's hit move. The server passes its act on as -1 (none),
        // so it would queue behind what was still to play - the monster walking on, then thrown back from where it
        // was struck: here it is taken as the hit it is, played at once with the hit pose, facing the blow
        const push = act < 0 && moves[0]?.cmd === 2 && (moves[0].rx || moves[0].ry) ? moves[0] : null;
        e.applyMovement(start, moves, push ? 12 : act);
        if (push) e.hitPose(push.rx < 0);
        // activity (12 + attack) * 2 + facing: its controller made it attack
        if (act >= 12 && act <= 17) e.hitPose(!(act & 1));   // its controller struck it (hit1..hitF, facing)
        else if (act >= 24 && act <= 41) { e.facingRight = !(act & 1); e.playAttack((act - 24) >> 1, act & 1, data); }
        else if (act >= 42 && act <= 59 && skill) { e.facingRight = !(act & 1); e.playSkill(skill, level); }
      }),
      killMob: later((oid, anim) => { (this.deadMobs ??= new Set()).add(oid); this.killLife(oid, anim); }),   // (until it spawns again, or the map changes)
      catchMob: (item, ok, oid) => {
        // Effect/ItemEff.img/<item> on the monster, or its fail child (if it has one) when the catch failed
        const m = this.lifeByOid.get(oid);
        if (m) this.vfx?.playPath(`Effect/ItemEff.img/${item}${ok ? '' : '/fail'}`, { x: m.x, y: m.y - 2 });
        if (item === 2270002) sfx.play(ok ? 'Game/CatchSuccess' : 'Game/CatchFaild');   // Element Rock
      },
      magnetCatch: (oid, ok) => {
        const m = this.lifeByOid.get(oid);
        if (m) this.magnetSign(m, ok);
      },
      catchFail: async (type, item) => {
        if (type === 0) { this.hud.message('Unable to capture the monster; the monster is too strong.', CHAT_COLOR.error); return; }
        if (type !== 1) return;
        const msg = item ? (await itemInfo(this.assets, item))?.delayMsg : '';
        this.hud.message(msg || 'Element Rock cannot be used right after usage.', CHAT_COLOR.error);
      },
      // damage the server deals by itself (poison, Ninja Ambush) or a heal: its number over the monster; one other
      // monsters can hurt also has its red bar follow the HP the server sends
      mobDamaged: later((oid, dmg, hp, maxHp) => {
        const e = this.lifeByOid.get(oid);
        if (!e || e.pending) return;
        this.vfx?.damage(e, [Math.abs(dmg)], dmg < 0 ? 'blue' : 'red');   // 0: MISS
        if (Number(e.src?.info?.damagedByMob)) {
          this.escortHitPose(e, dmg);
          if (maxHp > 0) { e.hp = Math.round((e.maxHp * hp) / maxHp); e.hpPct = Math.floor((hp * 100) / maxHp); }
        }
      }),
      mobHp: later((oid, pct) => this.onMobHp(oid, pct)),
      bossHp: later((d) => { this.vfx?.bossHp(d); if (d.hp > 0) this.bossBarSeen(d.oid); }),
      // level up, job change, quest clear, a monster card, an item levelling up: everyone hears it in full
      foreignEffect: later((chrId, effect) => {
        const rp = chrId === null ? this.player : this.others.get(chrId), name = this.vfx?.foreign(effect);
        if (!rp) return;
        if (name) this.vfx.play(name, rp);
        if (FOREIGN_SOUND[effect]) sfx.play(FOREIGN_SOUND[effect]);
      }),
      portalSound: () => sfx.play('Game/Portal'),
      spawnNpc: later((n) => this.npcSeen(n)),
      controlNpc: later((on, n) => this.controlNpc(on, n)),
      npcAction: later((oid, action, chat, start, moves) => this.lifeByOid.get(oid)?.npcActed?.(action, chat, start, moves)),
      forcedMapEquip: later(() => this.forceMapEquip()),
      forcedStats: (f) => { this.forcedStats = f; },
      // a change to what you wear, your buffs or skills: goes out with your next movement
      moveElement: (b) => { (this.moveBuf ??= []).push({ cmd: 10, equip: b }); },
      removeNpc: later((oid) => this.npcGone(oid, 1)),
      imitatedNpcs: later((list) => this.imitateNpcs(list)),
      blocked: (kind, type) => this.blocked(kind, type),
      drop: later((d) => this.spawnDrop(d)),
      removeDrop: later((oid, anim, chr, petSlot, delay) => this.removeDrop(oid, anim, chr, petSlot, delay)),
      inventory: (ops, unlock) => { if (unlock) this.cashBusy = false; this.onInventory(ops); this.warmAmmoInfo(); },
      npcTalk: (d) => this.showNpcDialog(d),
      shop: (s) => { if (this.shopWin) this.windows.close(this.shopWin); this.shopWin = this.windows.show(new ShopWin(this.windows, s), null); },
      shopResult: (code, extra) => this.shopWin?.result(code, extra),
      adminShop: (d) => this.onAdminShop(d),
      adminShopResult: (code) => this.adminShopWin?.result(code),
      // Fredrick: his store bank opens (one single window at a time), its results, or "not available"
      fredrick: (e) => {
        if (e.op === 'open') { if (!this.tradeOpen()) this.showSingle(new FredrickWin(this.windows, e)).then((w) => { this.fredrickWin = w; }); }
        else if (e.op === 'result') { if (this.fredrickWin && this.windows.order.includes(this.fredrickWin)) this.fredrickWin.result(e.code); }
        else if (e.op === 'unavailable') this.windows.notice('This is currently unavailable.\r\nPlease try again later');
        // the storing fee: only while GET ALL is waiting in his open window
        else if (e.op === 'fee') { if (this.fredrickWin?.busy && this.windows.order.includes(this.fredrickWin)) this.fredrickWin.askFee(e); }
        // your Hired Merchant is open elsewhere (or there's nothing to retrieve): his OK-only dialog
        else if (e.op === 'elsewhere') {
          const none = e.map === 999999999 || e.channel > 0xFD;
          localTalk(this.windows, e.npc, none
            ? "I don't think you have any items or money to retrieve here.\r\nThis is where you retrieve the items and mesos that you couldn't get from your Hired Merchant. You'll also need to see me as the character that opened the Personal Store."
            // the Free Market room's number isn't known from the client: taken from the map id (910000001 is room 1)
            : `Your Personal Store is open #bin Channel ${this.channelLabel(e.channel)}, Free Market ${e.map - 910000000}#k.\r\nIf you need me, then please close your personal store first before seeing me.`, ['OK']);
        }
      },
      storageOpen: (s) => {
        if (this.storageWin) this.windows.close(this.storageWin);
        this.storageWin = this.windows.show(new StorageWin(this.windows, s), null);
      },
      storageItems: (type, items) => this.storageWin?.setType(type, items),
      storageAll: (items) => this.storageWin?.setAll(items),
      storageMeso: (meso) => this.storageWin?.setMeso(meso),
      storageError: (code) => this.storageWin?.error(code),
      quest: (id, status, data) => this.onQuest(id, status, data),
      keymap: (km) => { this.keymap = km; this.keyBar.render(); this.warmKeys(); this.skillWin?.render(); },
      // the client answers with the keys it now holds
      quickslots: (keys) => { this.quickKeys = keys || [...DEFAULT_QUICKSLOTS]; this.net?.changeQuickslots(this.quickKeys); this.statusBar?.render(); },
      skills: (list) => {
        for (const s of list) {
          this.skills.setLevel(s.id, s);
        }
        this.skillWin?.render(); this.keyBar.render();
      },
      knowsSkill: (id) => this.skills.level(id) > 0,
      cooldown: (id, sec) => {
        if (id === 5221999) { this.battleshipHp = sec; return; }   // the Battleship's HP, not a cooldown (0 takes its icon away)
        if (sec) { this.skills.cooldowns[id] = Date.now() + sec * 1000; (this.skills.cooldownTotal ??= {})[id] = sec * 1000; }
        else delete this.skills.cooldowns[id];
      },
      buff: (b) => {
        // the Battleship (1932000) given while on a ladder or rope: the client turns it down itself
        if (b.mount && Math.floor(b.mount / 10000) === 193 && !isSkillVehicle(b.mount) && this.player.ladder) { this.net?.cancelBuff(5221006); return; }
        if (b.mount) { this.riding = { item: b.mount, skill: b.source }; this.mountData(b.mount); if (b.source === 5221006) this.battleshipHp = undefined; this.after(0, () => this.mountArt(this.player, b.mount)); }
        if (b.morph) { this.morphReason = b.morphSource; this.setMorph(this.player, b.morph); }
        if (b.ghost) this.setGhost(this.player, b.ghost);
        this.buffs = this.buffs.filter((x) => x.source !== b.source);
        // the icon rule: a new buff's icon takes its stats from every icon that had them, and an icon left with none
        // goes (Bless over Iron Body takes its icon away; Rage keeps its own for its attack) - not for the buffs that
        // show no icon (Homing Beacon, Bullseye, Killer Wings, Space Dash)
        const iconFlags = (BigInt.asUintN(64, BigInt(b.m1 ?? 0)) << 64n) | BigInt.asUintN(64, BigInt(b.m2 ?? 0));
        if (!NO_ICON_BUFFS.has(b.source)) for (const x of this.buffs) if (typeof x.iconFlags === 'bigint') x.iconFlags &= ~iconFlags;
        if (BigInt.asUintN(64, BigInt(b.m2 ?? 0)) & BARRIER_MASK) this.after(0, () => this.barrierShield(this.player));
        if (DASH_LOOPS.has(b.source)) this.after(0, () => this.dashLoop(this.player, b.source, () => this.buffs.some((x) => x.source === b.source && x.until > Date.now())));
        // Invincible Barrier / Power Explosion: their `repeat` loops on you, never mirrored, while it lasts
        if (DOJO_REPEATS.has(b.source) && !(this.repeatFx ??= new Set()).has(b.source)) {
          this.repeatFx.add(b.source);
          const on = () => this.buffs.some((x) => x.source === b.source && x.until > Date.now()) || (this.repeatFx.delete(b.source), false);
          this.after(0, () => this.loopSkillEffect(b.source, this.player, 'repeat', on, 1, true).then((f) => { if (!f) this.repeatFx.delete(b.source); }));
        }
        this.buffs.push({ source: b.source, until: Date.now() + b.duration, dur: b.duration, m1: b.m1, m2: b.m2, iconFlags, hbHp: b.hbHp, hbMp: b.hbMp, sharpEyes: b.sharpEyes, speed: b.speed, jump: b.jump,
          watk: b.watk, matk: b.matk, hands: b.hands, acc: b.acc, booster: b.booster, infusion: b.infusion, mapleWarrior: b.mapleWarrior, combo: b.combo, stance: b.stance, wdef: b.wdef, mdef: b.mdef, avoid: b.avoid,
          invincible: b.invincible, infinity: b.infinity, concentrate: b.concentrate, dojoPower: b.dojoPower, dojoInvincible: b.dojoInvincible });
      },
      cancelBuff: (m1, m2) => {
        if (BigInt.asUintN(64, BigInt(m1)) & RIDING_MASK) { if (this.riding?.item) this.mountArt(this.player, this.riding.item); this.riding = null; }
        if (BigInt.asUintN(64, BigInt(m2)) & MORPH) this.setMorph(this.player, 0);
        if (BigInt.asUintN(64, BigInt(m1)) & 0x1000000000n) this.clearAranCombo();
        if (BigInt.asUintN(64, BigInt(m2)) & GHOST_MASK) this.setGhost(this.player, 0);
        this.buffs = this.buffs.filter((b) => !((b.m1 & m1) || (b.m2 & m2)));
        this.diseases = (this.diseases || []).filter((d) => !((d.m1 & m1) || (d.m2 & m2)));
      },
      // a buff's affected art on them; one with repeat (Wind Walk, the beginners' 1010 / 1011) loops while it lasts on you
      affected: later(async (chrId, skillId) => {
        const ent = chrId === null ? this.player : this.others.get(chrId);
        if (!ent) return;
        this.playSkillEffect(skillId, ent, false, 'affected');
      }),
      skillSpecial: later((chrId, skillId) => { const ent = chrId === null ? this.player : this.others.get(chrId); if (ent) this.playSkillEffect(skillId, ent, false, 'special'); }),
      berserk: later((chrId, on) => this.setBerserk(chrId === null ? this.player : this.others.get(chrId), on)),
      foreignSkill: later((chrId, skillId, level, skillLevel) => {
        const rp = this.others.get(chrId);
        if (!rp) return;
        rp.charge = null;
        if (level) rp.level = level;
        // another player's skill: its art plays on them (Berserk's and Dragon Fury's go by their own packets), they take
        // its pose, and a teleport flashes where they are
        if (skillId !== BERSERK && skillId !== 22160000) this.playSkillEffect(skillId, rp);
        // a teleport flashes where the jump in their next path lands them; one that failed (nowhere to go) has no jump
        // in it, and flashes where they stand, as it does when no path comes at all
        const flash = () => {
          rp.teleported = performance.now(); rp.teleportJump = null;
          this.after(1000, () => { if (rp.teleported && rp.teleportJump === null) { rp.teleported = 0; this.playTeleportEffect(rp.x, rp.y); } });
        };
        const made = skillId % 10000 >= 8000;   // (one of your own may have art of its own instead)
        if (TELEPORTS.has(skillId) && !made) flash();
        else if (made) this.skills?.ensure(skillId).then((n) => { if (n?.own?.type === 'jump') rp.jumpArt = !!n.effect; if (n?.own?.type === 'teleport' && !n.effect) flash(); });
        this.skillPose(rp, skillId, skillLevel);
      }),
      // the server's word that a skill went off on you (MP Eater draining): its pose and its cast art, as another's
      skillPose: later((chrId, skillId, level) => { this.skillPose(this.player, skillId, level); this.playSkillEffect(skillId, this.player, true); }),
      // a skill being charged or wound up: they stand in its prepare pose (or as they are, for a pose the client
      // doesn't know), with its prepare art, then its keydown art from its prepare time on, until it goes off
      // the action the packet names (facing as it says, at its speed), held - a keydown skill's until it's let go
      foreignCharge: later(async (chrId, skillId, how = {}) => {
        const rp = this.others.get(chrId), node = await this.skills?.ensure(skillId);
        if (!rp || !node) return;
        const named = how.action !== undefined && how.action !== 0x7fff ? ACTIONS[how.action] : null;
        const act = node.prepare?.action, pose = named || (!act ? 'alert' : ACTIONS.includes(act) ? act : null);
        if (named) rp.facingRight = !how.left;
        rp.attackScale = this.attackScale(Math.max(2, Math.min(10, how.speed ?? 6)));
        const charge = { id: skillId, pose, until: performance.now() + (node.keydown ? Infinity : 2000) };
        rp.charge = charge;
        const keep = () => rp.charge === charge && this.others.get(chrId) === rp;
        if (frames(node.prepare).length) this.playSkillEffect(skillId, rp, false, 'prepare', rp.attackScale);
        const at = Number(node.prepare?.time) || 0;
        if (node.keydown) this.after(at, () => { if (keep()) this.loopSkillEffect(skillId, rp, 'keydown', keep, rp.attackScale); });
      }),
      // let go: Hurricane and Rapid Fire end with their keydownend art
      foreignSkillCancel: later((chrId, skillId) => {
        const rp = this.others.get(chrId);
        if (!rp) return;
        rp.charge = null;
        rp.alertUntil = performance.now() + 5000;   // then they stand ready (alert) for 5s
        if (HELD_SHOTS.has(skillId)) this.playSkillEffect(skillId, rp, false, 'keydownend');
      }),
      // another player's Grenade: its flight and where it goes off (their attack brings the damage)
      foreignGrenade: later((chrId, at, held, skillId) => {
        const rp = this.others.get(chrId);
        if (!rp) return;
        rp.charge = null;
        this.launchGrenade(rp, skillId, at, held, null);
      }),
      questResult: (r) => this.onQuestResult(r),
      questTimer: (id, ms) => this.questTimer(id, ms),
      questEx: (id, v) => { this.quests.ex[id] = v; },
      questClear: (id) => { if (!hasQuestNotice(this.windows)) this.questCompleteNotice(id); },
      scriptProgress: (t) => this.questMsg.script(t),
      npcScripts: (list) => { this.npcScripts = new Map(list.map((e) => [e.id, e.name])); },
      questClearEffect: () => { this.vfx?.play('QuestClear', this.player); sfx.play('Game/QuestClear'); },
      wheelsLeft: (n) => this.hud.message(`You have used 1 Wheel of Destiny in order to revive at the current map. (${n} left)`, CHAT_COLOR.grey),
      avatarPicture: later((path, id) => { const ent = id == null ? this.player : this.others.get(id); if (ent) this.vfx?.playPath(path, ent); }),
      // the Maker's result on someone: ItemMake/Success or Failure over them, with the enchant sound
      makerResult: later((id, result) => {
        const ent = id === null ? this.player : this.others.get(id);
        if (!ent || (result !== 0 && result !== 1)) return;
        this.vfx?.play(`ItemMake/${result ? 'Failure' : 'Success'}`, ent);
        sfx.play(`Game/${result ? 'EnchantFailure' : 'EnchantSuccess'}`);
      }),
      direction: (path) => this.playDirection(path),
      lockUi: (on) => this.setUiLock(on),
      warpUp: (free, idx) => this.warpUp(free, idx),
      objectStates: later((list) => { for (const { name, state } of list) this.setObjectState(name, state); }),
      energyCharge: (v, reason = 0, term = 0) => {
        this.energy = v; this.energyOrb(); this.windows?.wins.energybar?.set(v);
        // its icon, as the client keeps it: one for every packet whose reason is a skill (an item: below 0), whatever
        // the charge, at the right end with its term's countdown (a term of 0: the cover at its darkest, no blink),
        // taking Energy Charge off any other icon; nothing for a reason of 0; gone only when a cancel takes Energy
        // Charge off, never by the clock
        const add = () => {
          const iconFlags = 1n << (64n + 50n);
          for (const x of this.buffs) if (typeof x.iconFlags === 'bigint') x.iconFlags &= ~iconFlags;
          this.buffs = this.buffs.filter((x) => !x.energyIcon);
          this.buffs.push({ source: reason, until: Date.now() + term * 1000, dur: term * 1000, m1: 0x4000000000000n, m2: 0n, iconFlags, energyIcon: true, noClock: true });
        };
        if (reason < 0) add();
        else if (reason > 0) this.skills?.ensure(reason).then((n) => { if (n) add(); });
      },
      aranCombo: (n) => this.setAranCombo(n),
      sessionValue: (k, v) => this.sessionValue(k, v),
      pyramidGauge: (n) => (this.pyramid ??= new PyramidWindow(this)).gauge(n),
      pyramidScore: (rank, exp) => (this.pyramid ??= new PyramidWindow(this)).score(rank, exp),
      objectStatesReset: later(() => { for (const name of this.map?.namedObjs.keys() || []) this.setObjectState(name, 0); }),
      mapObjectVisible: (list) => { if (this.loading) (this.objVisQueue ??= []).push(...list); else for (const { tag, on } of list) this.map?.setObjectVisible(tag, on); },
      disableUi: (on) => { this.uiDisabled = on; },
      hint: (text, width, seconds, at) => { this.vfx?.hint(text, width, seconds, at || this.player); },
      questItems: async (items) => {
        for (const { id, qty } of items) {
          const name = await itemName(this.assets, id), tab = TAB_NAMES[invType(id)] || '';
          const text = qty === 1 ? `You have gained an item in the ${tab} tab (${name})` : qty > 1 ? `You have gained items in the ${tab} tab (${name} ${qty})`
            : qty === -1 ? `You have lost an item (${name})` : `You have lost items (${name} ${-qty})`;
          this.hud.message(text, QUEST_GREY);
        }
      },
      // the game's small box with its OK; back to the login screen once it is clicked (no leave-page warning now)
      disconnected: () => {
        this.leaving = true;
        const note = this.cutOffNote;
        if (note?.open) return;
        this.windows.okCancel(note ? note.text : 'There was an update to the client. Press ok to reload.', 'ok').then(() => this.leave());
      },
    });
    await this.checkMapGone(lastMap, entered.mapId);
    const loaded = this.changeMap(entered.mapId, { portalIdx: entered.portal });
    this.net.flush(); // buffered spawns queue up behind the map load
    await loaded;
    // the first map after logging in: a fresh log with the welcome line; the hourly play-time count starts
    this.statusBar?.clearLog(); this.hud.message('[Welcome] Welcome to MapleStory!!', CHAT_COLOR.yellow);
    this.playHourAt = performance.now() + 3600000; this.playHours = 1;
    this.basicGuide();
    // logged off (or dropped) while dead: the server kept the 0 HP, so come back as the ghost, still to be revived
    if (this.stats.hp <= 0 && !this.dead) this.die(false);
  }
}
