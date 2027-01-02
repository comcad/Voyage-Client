import { valueOf, partOf, iconOf } from '../kit/lookvalues.js';
import { windowPoint, withWindow, pictureAt, versionOf, sizeOf, barOf, tellLooks, ownAt, doingOf, moreOf, lightOwn, tabOf, ownDoing } from '../kit/lookplaces.js';
import { MENUS, menuGrown, placeOfTab } from '../login/login-art.js';
import { heldBy, menuOver } from '../kit/lookrules.js';
import { drawParts } from '../../characters/character.js';
import { typedIn } from '../kit/look.js';
import { isCanvas } from '../../data/assets.js';
import { Anim } from '../../world/anim.js';
import { EXP, jobName, itemIcon, itemKeyType } from '../../data/data.js';
import { sfx } from '../../data/audio.js';
import { asIs, word } from '../../data/locale.js';
import { WzButton, TextField, uiText, timeLeft, overlayText } from '../kit/wzui.js';
import { helpTip } from '../kit/win.js';
import { settings } from '../../app/settings.js';
import { UI_W, UI_H } from '../../render/view.js';
import { DEFAULT_QUICKSLOTS, DEFAULT_QUICKSLOTS2, DEFAULT_QUICKSLOTS3, MENU } from '../../input/keymap.js';
import { config } from '../../app/config.js';
import { EMOJI_FONTS, chatLine, fontFor, glyphs } from '../../social/emoji.js';
import { EmojiPicker, EMOJI_FILE, faceFor } from '../kit/emojipicker.js';

/**
 * The v83 status bar (UI/StatusBar.img), drawn on the game canvas across the bottom 71px,
 * with its chat log, pop-up menus (UIWindow.img GameMenu / ShortCut) and quick slots.
 * The client hard-codes its layout, so positions here are measured from the art:
 *   base/backgrnd (800x71)   white band rows 3-29, grey band rows 35-70
 *   base/backgrnd2 (570x71)  chat strip x 0-562 rows 7-28; dark panels x 0-207 (LV plate to x 77,
 *                            then name / job) and x 209-562 rows 36-69, holding gauge/bar centred
 *   gauge/bar fills          HP x 2-106, MP x 110-214, EXP x 223-337, rows 15-28
 *   base/quickSlot (151x80)  cells x 9/44/79/114 (28 wide), y 9/43 (25 tall)
 *   GameMenu / ShortCut      dark interiors from y 22, x 5 / 4; 81x25 buttons every 26px
 */
export const BAR_H = 71;
// who the chat line talks to, in the order of the client's drop-up list (top to bottom, To All last)
export const CHAT_TARGETS = [
  { key: 'buddy', label: 'To a buddy' }, { key: 'group', label: 'To Group' }, { key: 'party', label: 'To the party' },
  { key: 'guild', label: 'To the Guild' }, { key: 'alliance', label: 'To Alliance' }, { key: 'spouse', label: 'To Spouse' },
  { key: 'whisper', label: 'Whisper' }, { key: 'all', label: 'To All' },
];
// the drop-up list over the target box: rows of 18 on the client's navy, the current one lit
const TMENU = { x: 1, w: 92, row: 18, bg: '#315574', lit: '#569ab8', border: '#9aa3ab', inner: '#6d7d8a' };
const GAUGE = { x: 216, y: 37 };
const FILLS = { hp: { x: 2, w: 105 }, mp: { x: 110, w: 105 }, exp: { x: 223, w: 115 } };
const FILL_Y = 15, FILL_H = 14;
const CHAT = { x: 84, y: 9, w: 430, h: 18 };          // text field in the white strip, after the target box
const EMOJI = { x: 518, y: 11 };   // the emoji button (Chat.Emojis), 14x14: in the room between the field and the +/- button
// the chat log: 580 wide, 13px lines, 64 kept, long lines wrapped at 535px (497 for a megaphone's first line),
// on a see-through black band; VScr5 at x 551
const CHAT_W = 580, LINE_H = 13, CHAT_MAX = 64, WRAP_W = 535, WRAP_MEGA = 497, SCROLL_X = 551, BAND = 'rgba(0,0,0,0.54)';
const CHAT_H = { min: 26, max: 507, def: 70 };
/** The chat laid out for a log `w` wide: where its scrollbar and buttons are, where its band ends, where its lines wrap. */
const chatFor = (w, dx = 0, dy = 0, back = BAND) => ({ w, dx, dy, back, scroll: w - (CHAT_W - SCROLL_X), band: w - (CHAT_W - SCROLL_X) + 15, wrap: w - (CHAT_W - WRAP_W), mega: w - (CHAT_W - WRAP_MEGA), field: w - (CHAT_W - CHAT.w), emoji: w - (CHAT_W - EMOJI.x), size: w - (CHAT_W - 536) });
/** The lines a look's chat tabs have, by their colour. */
const TAB_LINES = { alliance: ['#A6FF7F'], whisper: ['#00FF00'], talk: ['#FFFFFF'], notice: ['#BBBBBB', '#FFFF00', '#FFF080', '#60CEFF', '#FFAFAF'], party: ['#FF99CC'], buddy: ['#FF9900'], guild: ['#E1ACFE', '#A6FF7F'] };
/** The windows and menus one of a look's own can open, by the key setting's own way to each. */
const OPENS = { inventory: 'ITEMS', equip: 'EQUIP', stat: 'STATS', skill: 'SKILLS', quest: 'QUESTS', questalarm: 'QUEST_HELPER', userlist: 'BUDDY', friends: 'BUDDY', party: 'PARTY', guild: 'GUILD', monsterbook: 'MONSTERBOOK', messenger: 'MESSENGER', medal: 'MEDAL', worldmap: 'WORLDMAP', minimap: 'MINIMAP', keyconfig: 'KEYS', cashshop: 'CASHSHOP' };
// line colours by kind
export const CHAT_COLOR = {
  all: '#FFFFFF', whisper: '#00FF00', party: '#FF99CC', buddy: '#FF9900', guild: '#E1ACFE', alliance: '#A6FF7F', spouse: '#FF28A7',
  grey: '#BBBBBB', yellow: '#FFFF00', result: '#FFF080', notice: '#60CEFF', error: '#FFAFAF',
};
// megaphone-style lines: text on a coloured bar
export const CHAT_BAR = {
  gm: { color: '#000000', bg: 'rgba(255,255,255,0.69)' }, mega: { color: '#003F7F', bg: 'rgba(202,231,255,0.69)' },
  superMega: { color: '#770042', bg: 'rgba(255,191,221,0.8)' }, itemMega: { color: '#462706', bg: 'rgba(255,198,0,0.87)' },
  avatarMega: { color: '#FC8BE5', bg: 'rgba(77,26,173,0.17)' },
};
// these kinds wrap flush; the rest indent their continuation lines by five spaces
const FLUSH = new Set([CHAT_COLOR.grey, CHAT_COLOR.yellow, CHAT_COLOR.result, CHAT_COLOR.notice, CHAT_COLOR.error, CHAT_BAR.gm.color]);
// the notice box (base/box, 42x19) right of the chat line: Report (BtClaim) in the left cell, the pencil (base/iconMemo) in the right:
// invitations rise out of it (ui/notifier.js points at NOTICE_ICON)
const NOTICE_BOX = { x: 571, y: 7 }, TABS_X = 614;
export const NOTICE_ICON = { x: 596, y: 11, w: 14 };       // log above the bar, as wide as base/chat
// the quick slots show the keys in game.quickKeys (Key Setting's CHANGE QUICK SLOTS), each labelled by
// UIWindow.img/KeyConfig/quickslotConfig/key/<scancode> 2px into its icon box
// the panel sits 2px in from the right edge on top of the bar (beside it, on a screen wide enough); each slot's 32x32
// icon box, from the panel's corner
const BAR_W = 800, QUICK_W = 151, QUICK_X = 153, QUICK_ICONS = [[7, 8], [42, 8], [77, 8], [112, 8], [7, 41], [42, 41], [77, 41], [112, 41]];
// how many quick slot panels show (0 none, 1, 2: a second panel of browser-kept keys stacked on the first),
// remembered between sessions; the button opens one more each click, and closes both after the second
const QUICK_KEY = 'maple.quickslot';
const MENU_ITEMS = {
  GameMenu: ['BtChannel', 'BtGameOpt', 'BtSysOpt', 'BtQuit'],             // "Change Skin" was never enabled
  ShortCut: ['BtItem', 'BtEquip', 'BtStat', 'BtSkill', 'BtComm', 'BtQuest', 'BtMobbook', 'BtMessenger'],   // the client's eight, at (6, 24 + 26n)
};

export class StatusBar {
  constructor(game, layer) {
    this.game = game; this.assets = game.assets; this.layer = layer;
    this.lookName = 'StatusBar'; this.k = 1;
    this.y = 0; this.ox = 0; this.side = false; this.lines = []; this.menu = null; this.chatTarget = 'all'; this.targetMenu = false;
    this.mouse = { x: -1, y: -1 }; this.hovered = null; this.quick = [];
    this.quickLevel = (() => { try { const v = localStorage.getItem(QUICK_KEY); return v === '0' ? 0 : v === '2' ? 2 : 1; } catch { return 1; } })();
    // chat: 1 minimized, 2 minimized while typing, 3 open (chatH tall); the view's first line, when you last scrolled
    this.chatState = 1; this.chatH = CHAT_H.def; this.scrollPos = 0; this.scrolledAt = -Infinity;
    this.history = []; this.historyAt = 0; this.chatDrag = null; this.edgeHover = false; this.scrollHold = null; this.thumbDrag = null;
    // under the HP / MP alert, each drop plays one flash; flashes from quick hits overlap
    this.flashes = { hp: [], mp: [] }; this.alertMark = { hp: -1, mp: -1 };
    // HP / MP: the grey part slides to each new width over 700 ms (EXP jumps); clock in ms
    this.slides = {}; this.grayW = {}; this.clock = 0;
    this.look = null; this.cg = chatFor(CHAT_W); this.chatShow = 'all'; this.eased = {};
    const bar = this;
    this.tells = { value: (k) => valueOf(bar.game, k), part: (k) => partOf(bar.game, k), icon: (ctx, k) => { const n = iconOf(bar.game, k); if (!n) return; if (bar.assets.image(n)) bar.game.windows.drawIcon(ctx, n, 0, 0); else bar.assets.preload([n]); } };   // (what a look's own can show: lookvalues.js)
    tellLooks({ get on() { return bar.menuAt(); }, get words() { return bar.words(); }, get parts() { return bar.eased; }, ...bar.tells, when: (k) => bar.isSo(k), me: (...a) => bar.drawMe(...a), blinks: (does) => bar.blinksOn(does) });
  }

  async load() {
    const a = this.assets;
    [this.S, this.B, this.W] = await Promise.all([a.json('UI/StatusBar.img'), a.json('UI/Basic.img'), a.json('UI/UIWindow.img')]);
    a.json('String/ToolTipHelp.img').then((t) => { this.btnHelp = t?.Game?.Button || null; }, () => {});
    const S = this.S, g = this.game;
    const y = () => this.y;
    // Cash Shop / Trade / Menu / Shortcut (the client's order), centred in backgrnd's grey band right of backgrnd2 (x 570-800, rows 35-70)
    const big = (node, i, fn) => this.btn(node, 577 + i * 54, () => y() + 36, fn);
    this.shopBtn = big(S.BtShop, 0, () => g.enterCashShop());
    this.menuBtn = big(S.BtMenu, 2, () => this.toggleMenu('GameMenu', { x: this.menuBtn.x, free: true }));
    this.shortBtn = big(S.BtShort, 3, () => this.toggleMenu('ShortCut', { x: this.shortBtn.x, free: true }));
    this.tradeBtn = big(S.BtNPT, 1, () => g.enterMTS());
    // hotkey tabs centred on the white band above (rows 3-29)
    const small = [
      [S.EquipKey, () => { this.blinks?.delete(0); g.windows.toggle('equip'); }], [S.InvenKey, () => { this.blinks?.delete(1); g.windows.toggle('inventory'); }],
      [S.StatKey, () => { this.blinks?.delete(2); g.windows.toggle('stat'); }], [S.SkillKey, () => { this.blinks?.delete(3); g.windows.toggle('skill'); }],
      [S.KeySet, () => g.windows.toggle('keyconfig')],
    ];
    // the hotkey tabs from x 614, every 30px (the client's own spacing), after the notice box
    this.tabs = small.map(([node, fn], i) => this.btn(node, TABS_X + i * 30, () => y() + 6, fn));
    this.quickBtn = this.btn(S.QuickSlot, TABS_X + 5 * 30, () => y() + 6, () => this.setQuickLevel(this.quickLevel + 1));
    this.quickBtnD = this.btn(S.QuickSlotD, TABS_X + 5 * 30, () => y() + 6, () => this.setQuickLevel(0));
    // "-" minimizes the log to one line, "+" opens it
    this.chatMinBtn = this.btn(this.B.BtMin, 536, () => y() + 12 + this.cg.dy, () => this.setChatState(1));
    this.chatMaxBtn = this.btn(this.B.BtMax, 536, () => y() + 12 + this.cg.dy, () => this.setChatState(3));
    // Report: the chat log goes with it (the client's own report flow). In the notice box's left cell, which is its
    // size (20x19, its own frame drawn over the cell's); the pencil keeps the right one
    this.claimBtn = this.btn(S.BtClaim, NOTICE_BOX.x, () => y() + NOTICE_BOX.y, () => g.openReport());

    this.chat = new TextField(this.layer, CHAT.x, 0, CHAT.w, CHAT.h, { max: 70, color: typedIn('StatusBar', '#000'), font: `12px Arial, ${EMOJI_FONTS}` });
    this.chat.el.classList.add('chatinput');
    const smiley = config.chatEmojis && (await a.json(EMOJI_FILE))?.BtEmoji;
    if (smiley) {
      this.emoji = new EmojiPicker({ field: this.chat.el, listHost: this.layer, onBtn: (e) => this.onEmoji(e) });
      // (the chat line has the cursor again after a press on it, which took it away)
      this.emojiBtn = new WzButton(smiley, EMOJI.x, 0, () => { this.emoji.toggle(); this.chat.focus(); });
      Object.assign(this.emojiBtn, { yAt: () => y() + EMOJI.y + this.cg.dy, quiet: true, sharp: faceFor });
    }
    this.layout(UI_W, UI_H);
    this.showInput();
    this.chat.el.addEventListener('keydown', (e) => this.chatKey(e));
    a.preload([...stateFrames(this.B.VScr5), ...[1, 2, 7].flatMap((s) => Object.values(this.B.Cursor?.[s] || {}).filter((f) => f?._canvas))].filter(Boolean));

    const menuFrames = Object.entries(MENU_ITEMS).flatMap(([w, list]) => [this.W[w].backgrnd, ...list.flatMap((b) => stateFrames(this.W[w][b]))]);
    await a.preload([S.base.backgrnd, S.base.backgrnd2, S.base.chat, S.base.chatTarget, S.base.quickSlot, S.base.box, S.base.iconMemo,
      S.gauge.bar, S.gauge.graduation, S.gauge.gray, S.gauge.tempExp, ...canvases(S.number), ...canvases(this.W.KeyConfig?.quickslotConfig?.key), ...canvases(this.B.LevelNo),
      ...new Anim(S.gauge.hpFlash).frames, ...new Anim(S.gauge.mpFlash).frames, ...this.allButtons().flatMap((b) => b.frames()), ...this.chatMaxBtn.frames(), ...(this.emojiBtn?.frames() || []), ...menuFrames]);
    a.preload(['EquipKey', 'InvenKey', 'StatKey', 'SkillKey'].flatMap((k) => canvases(S[k]?.ani)));
    this.render();
  }

  /**
   * A hotkey tab blinking (its ani over it) for 90s or until it is clicked: the Stat tab on a level-up below 11. One
   * already blinking carries on.
   */
  blinkTab(i) { this.blinks ??= new Map(); if (!this.blinks.has(i)) this.blinks.set(i, performance.now()); }
  drawBlinks(ctx) {
    const now = performance.now(), keys = ['EquipKey', 'InvenKey', 'StatKey', 'SkillKey'];
    for (const [i, at] of this.blinks || []) {
      if (now - at >= 90000) { this.blinks.delete(i); continue; }
      const ani = this.S?.[keys[i]]?.ani, frames = Object.keys(ani || {}).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b);
      if (!frames.length) continue;
      let t = (now - at) % frames.reduce((n, k) => n + (Number(ani[k].delay) || 100), 0), f = frames[0];
      for (const k of frames) { f = k; t -= Number(ani[k].delay) || 100; if (t < 0) break; }
      const im = this.assets.image(ani[f]), r = this.tabs[i]?.rect();
      if (im && r) ctx.drawImage(im, r.x, r.y);
    }
  }
  /** A button whose y follows the bar (the bar moves if the view is resized). */
  btn(node, x, y, onClick) {
    const b = new WzButton(node, x, 0, () => { sfx.play('UI/BtMouseClick'); onClick(); });
    b.yAt = y;
    return b;
  }

  allButtons() {
    const own = this.look?.own, list = own ? [this.chatState === 3 ? this.chatMinBtn : this.chatMaxBtn, this.inputOn ? this.emojiBtn : null] : [this.shopBtn, this.menuBtn, this.shortBtn, this.tradeBtn, this.claimBtn, ...this.tabs,
      this.quickLevel < 2 ? this.quickBtn : this.quickBtnD, this.chatState === 3 ? this.chatMinBtn : this.chatMaxBtn, this.inputOn ? this.emojiBtn : null];
    if (this.menu) list.push(...this.menu.buttons);
    return list.filter(Boolean);
  }

  /**
   * Wider than the bar, it is centred along the bottom (ox: its left edge) and the quick slots sit beside it on the
   * right, kept 2px in from the edge. Everything else here is in the bar's own space, x 0 at its left edge.
   */
  layout(viewW, viewH) {
    // (a look can have a version of the bar for this size of screen, and have it larger: it is then laid out on a smaller one)
    this.lookName = versionOf('StatusBar', viewW, viewH); this.k = sizeOf(this.lookName);
    viewW /= this.k; viewH /= this.k;
    this.look = barOf(this.lookName); this.vw = viewW;
    this.y = Math.ceil(viewH) - BAR_H;   // on a whole pixel; a fractional screen height runs off the bottom
    this.side = viewW >= BAR_W + 2 * QUICK_X - QUICK_W;
    const mid = (viewW - BAR_W) >> 1;
    this.ox = Math.floor(this.side ? Math.min(mid, viewW - BAR_W - 2 * QUICK_X + QUICK_W) : mid);
    const c = this.look?.chat;
    this.cg = c ? chatFor(c.w, c.at[0] + heldBy(c.hold, this.edges()), c.at[1] - 536, c.back || BAND) : chatFor(CHAT_W);
    if (this.chatMinBtn) this.chatMinBtn.x = this.chatMaxBtn.x = this.cg.dx + this.cg.size;
    if (this.emojiBtn) this.emojiBtn.x = this.cg.dx + this.cg.emoji;
    this.placeField();
  }
  /** How far the screen's left and right ends are from the bar's. */
  edges() { return { l: -this.ox, r: this.vw - this.ox - BAR_W }; }
  placeField() { const t = this.chat?.rect, c = this.cg; if (t) { t.x = this.ox + CHAT.x + c.dx; t.y = this.y + CHAT.y + c.dy; t.w = c.field; } }

  /** Lay the chat field over the canvas: box = the canvas' on-screen rect relative to the UI layer. */
  place(box, scale) { this.placeField(); withWindow(this.lookName, this.lookWin, () => this.chat.layout(box, scale)); this.placeEmoji(box, scale); }
  /** The screen is k (0 to 1) of the way to black, on the way to another map: what lies over the canvas goes along. */
  dim(k) {
    if (k === this.dimmed) return;
    this.dimmed = k;
    for (const el of [this.chat?.el, this.emoji?.list]) if (el) el.style.opacity = k ? String(1 - k) : '';
  }
  /** Whether a press on the page is on the emoji button. */
  onEmoji(e) {
    const c = this.game.canvas, r = c.getBoundingClientRect(), at = [((e.clientX - r.left) * UI_W) / r.width, ((e.clientY - r.top) * UI_H) / r.height];
    return e.target === c && this.inputOn && !this.game.windows?.top(...at) && this.emojiBtn.hit(...this.lookAt(...at));
  }
  /** The emoji list over its button, wherever a look has that, and within the screen. box, scale: as the field's. */
  placeEmoji(box, scale) {
    const e = this.emoji, node = this.emojiBtn?.anims.normal?.node;
    if (!node) return;
    const [ox, oy] = node.origin || [0, 0], p = pictureAt(this.lookName, this.lookWin, node, this.cg.dx + this.cg.emoji - ox, 529 + EMOJI.y + this.cg.dy - oy), sy = scale * TextField.stretchY, cursor = this.game.canvas.style.cursor;
    const key = [p.x, p.y, p.k, p.gone, box.left, box.top, scale, sy, UI_W, UI_H, cursor].join();
    if (key === this.emojiAt) return;
    this.emojiAt = key;
    if (p.gone) e.close();
    // its right end 4 past the button's and its foot 6 over it; under the button where there is no room over it
    const font = Math.max(10, 12 * Math.min(scale, sy) * sizeOf(this.lookName)), w = 19.6 * font, h = 15 * font, m = sizeOf(this.lookName), within = (v, most) => Math.max(0, Math.min(v, most));
    const x = (p.x + node._w * p.k + 4 * m) * scale - w, over = (p.y - 6 * m) * sy - h, y = over >= 0 ? over : (p.y + node._h * p.k + 6 * m) * sy;
    Object.assign(e.list.style, { fontSize: `${font}px`, left: `${box.left + within(x, UI_W * scale - w)}px`, top: `${box.top + within(y, UI_H * sy - h)}px`, cursor });
  }

  /** Opens the input: minimized, the log's line moves up a row for it (state 2). */
  focusChat(prefix = '') {
    if (this.hidden) return;
    if (settings.mobileUi) { this.game.mobileHud?.openSay(prefix); return; }   // MOBILE UI's own chat line
    if (this.chatState === 1) this.setChatState(2);
    if (prefix && !this.chat.value) this.chat.value = prefix;
    this.chat.focus();
  }
  /** Enter or '/' in the field: the input opens (state 1 to 2) emptied, and a '/' types itself into it. */
  openChatKey(slash) {
    if (this.hidden) return;
    if (settings.mobileUi) { this.game.mobileHud?.openSay(slash ? '/' : ''); return; }
    if (this.chatState === 1) this.setChatState(2);
    this.chat.value = slash ? '/' : '';
    this.chat.focus();
  }
  closeChat() {
    this.emoji?.close();
    this.chat.el.blur();
    if (this.chatState === 2) this.setChatState(1);
  }
  /** Gone while a scene locks the UI. */
  setHidden(on) { this.hidden = on; this.showInput(); if (on) this.chat.el.blur(); }
  /** Whether the chat line is there to type in. */
  get inputOn() { return !this.hidden && !settings.mobileUi && this.chatState !== 1; }
  showInput() {
    const on = this.inputOn;
    this.chat?.show(on);
    if (!on) this.emoji?.close();
  }
  get typing() { return document.activeElement === this.chat?.el; }

  // ------------------------------------------------------------------ chat log
  setChatState(s) {
    if (this.chatState === s) return;
    this.chatState = s;
    if (s === 1) this.chat.el.blur();
    this.showInput();
    this.toBottom();
    this.saveChat();
  }
  /** The chat key (keymap 16): open -> minimized, anything else -> open. */
  toggleChat() { if (this.chatState === 3) this.setChatState(1); else { this.chat.el.blur(); this.setChatState(3); } }
  /** The state and open height, per character. */
  saveChat() {
    const name = this.game.stats?.name;
    if (!name) return;
    try { localStorage.setItem(`maple.chat.${name}`, JSON.stringify({ state: this.chatState, h: this.chatH })); } catch { /* private mode */ }
  }
  restoreChat() {
    const name = this.game.stats?.name;
    if (!name || this.restoredFor === name) return;
    this.restoredFor = name;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(`maple.chat.${name}`) || 'null'); } catch { saved = null; }
    const h = Number(saved?.h);
    const open = this.look?.chat?.h;
    this.chatH = h >= CHAT_H.min && h <= CHAT_H.max ? h : open || CHAT_H.def;
    this.chatState = saved?.state === 3 || (!saved && open) ? 3 : 1;
    this.showInput();
    this.toBottom();
  }
  clearLog() { this.lines = []; this.scrollPos = 0; }

  rows() { return this.chatState === 3 ? Math.floor(this.chatH / LINE_H) : 1; }
  /** The lines on show: all, or those of the look's chat tab picked. */
  get shownLines() { const c = TAB_LINES[this.chatShow]; return c ? this.lines.filter((l) => c.includes(String(l.color).toUpperCase())) : this.lines; }
  range() { return Math.max(0, this.shownLines.length - this.rows() + 1); }
  toBottom() { this.scrollPos = Math.max(0, this.range() - 1); }
  scrollBy(n) {
    const max = Math.max(0, this.range() - 1);
    this.scrollPos = Math.max(0, Math.min(max, this.scrollPos + n));
    this.scrolledAt = performance.now();
  }

  /**
   * A chat log line, wrapped at 535px into stored lines (continuations indented five spaces, except the system
   * kinds). Megaphones add a coloured bar (bg); the world ones (tag: { channel, ear }) put the channel tag after the
   * sender on the first line. The view jumps to the newest line unless you scrolled up in the last 5 seconds.
   */
  message(text, color = '#fff', { bg = null, tag = null, item = null, flush = null, inline = false } = {}) {
    const atBottom = this.scrollPos >= this.range() - 1;
    const indent = !(flush ?? FLUSH.has(String(color).toUpperCase()));
    const said = tag || /^\S{2,13} : /.test(text) ? String(text) : word(String(text));   // (whole, before it is broken into lines; what players say stays)
    const pieces = this.wrap(said, tag ? this.cg.mega : this.cg.wrap, this.cg.wrap);
    pieces.forEach((t, i) => this.lines.push({ text: i && indent ? `     ${t}` : t, color, bg, tag: i ? null : tag, item: i ? null : item, inline }));
    let dropped = 0;
    while (this.lines.length > CHAT_MAX) { this.lines.shift(); dropped++; }
    if (this.range() < 3 || atBottom || performance.now() - this.scrolledAt > 5000) this.toBottom();
    else this.scrollPos = Math.max(0, this.scrollPos - dropped);
  }
  wrap(...a) { return asIs(() => this.broken(...a)); }
  broken(text, first, rest) {
    const ctx = (this.measure ??= document.createElement('canvas').getContext('2d'));
    ctx.font = fontFor(text, '12px Arial, "Segoe UI", sans-serif');
    const out = [];
    let line = '', max = first;
    const push = () => { out.push(line.trim()); line = ''; max = rest; };
    for (const word of text.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (ctx.measureText(t).width <= max) { line = t; continue; }
      if (line) push();
      for (const ch of glyphs(word)) {
        if (line && ctx.measureText(line + ch).width > max) push();
        line += ch;
      }
    }
    if (line.trim() || !out.length) push();
    return out;
  }

  /** Keys in the chat input. */
  chatKey(e) {
    e.stopPropagation();
    const g = this.game, empty = !this.chat.value.trim();
    if (e.key === 'Enter') {
      e.preventDefault();
      if (empty) { this.chat.value = ''; this.closeChat(); return; }
      const t = chatLine(this.chat.value);
      this.chat.value = '';
      this.emoji?.close();
      if (!t) return;
      this.remember(t);
      this.say(t);
    } else if (e.key === 'Escape' && this.emoji?.open) this.emoji.close();
    else if (e.key === 'Escape') { this.chat.value = ''; this.closeChat(); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && empty) {
      // the arrows go back to moving you
      this.closeChat();
      const k = e.key === 'ArrowLeft' ? 'left' : 'right';
      g.input?.down.add(k); g.input?.pressed.add(k);
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const n = this.history.length;
      if (!n) return;
      this.historyAt = Math.max(0, Math.min(n, this.historyAt + (e.key === 'ArrowUp' ? -1 : 1)));
      this.chat.value = this.history[this.historyAt] ?? '';
    } else if (e.key === 'Tab') { e.preventDefault(); this.nextTarget(); }
  }
  /** The last 8 lines sent, not twice in a row. */
  remember(t) {
    if (this.history[this.history.length - 1] !== t) this.history.push(t);
    if (this.history.length > 8) this.history.shift();
    this.historyAt = this.history.length;
  }
  /**
   * Sends a chat line if the client's checks pass, in its order: the quiet time after a warning, then cursing
   * ("Cursing is not allowed.", nothing sent), then the repeat and flood checks. Commands are not checked.
   */
  async say(t) {
    const command = t.startsWith('/') || t.startsWith('!');
    if (!command && performance.now() - (this.spamAt ?? -Infinity) >= 2800 && await this.game.cursed?.(t)) {
      this.game.windows?.notice('Cursing is not allowed.');
      return;
    }
    if (this.canSay(t)) this.game.sendChat(t);
  }
  /**
   * The client's chat checks: after a warning nothing goes for 2.8s; the same line 4 times in a row, or 4 lines in
   * 2 seconds, is stopped with a warning. Commands are not checked.
   */
  canSay(t) {
    if (t.startsWith('/') || t.startsWith('!')) return true;
    const now = performance.now();
    if (now - (this.spamAt ?? -Infinity) < 2800) return false;
    const recent = (this.recentChat ?? []).filter((r) => now - r.t < 30000);
    recent.push({ text: t, t: now });
    this.recentChat = recent.slice(-5);
    const last4 = this.recentChat.slice(-4);
    const warn = (msg) => { this.spamAt = now; this.recentChat = []; this.game.windows?.notice(msg); return false; };
    if (last4.length === 4 && last4.every((r) => r.text === t)) return warn('Repeating the same line over and over can negatively affect other users.');
    if (last4.length === 4 && now - last4[0].t < 2000) return warn("Too much chatting can disrupt other players' ability to play the game.");
    return true;
  }
  /** Tab: the next chat target in the list (Whisper only once someone has been chosen). */
  nextTarget() {
    const keys = CHAT_TARGETS.map((t) => t.key).filter((k) => k !== 'group' && (k !== 'whisper' || this.whisperTo));
    this.chatTarget = keys[(keys.indexOf(this.chatTarget) + 1) % keys.length];
  }
  /** A keymap chat key: the input opens with that target (Whisper asks who to, To Group which group). */
  openChat(target) {
    if (target === 'whisper' || target === 'group') { this.chooseTarget(target); return; }
    this.chatTarget = target;
    this.focusChat();
  }

  /** Where the log is drawn in each state: its band and the newest line's y. */
  logBox() {
    if (this.chatState === 3) return { top: this.y + 2 - this.chatH, h: this.chatH, line: this.y + 2 - LINE_H };
    if (this.chatState === 2) return { top: this.y - 21, h: 24, line: this.y - 15 };
    return { top: this.y + 6, h: 24, line: this.y + 12 };
  }
  /** The scrollbar: arrows at both ends of the open log, or the two arrows stacked in one row. */
  scrollBox() {
    if (this.chatState === 3) return { x: this.cg.scroll, y: this.y + 3 - this.chatH, h: this.chatH - 2, track: true };
    return { x: this.cg.scroll, y: this.chatState === 2 ? this.y - 21 : this.y + 6, h: 25, track: false };
  }
  thumbAt(sb) {
    const track = sb.h - 26 - 25, max = Math.max(1, this.range() - 1);
    return sb.y + 13 + Math.round(track * this.scrollPos / max);
  }
  /** Pointer on the log's scrollbar and top edge. Returns true when it took the event. */
  chatPointer(type, x, y) {
    const sb = this.scrollBox(), on = this.range() > 1;
    if (type === 'up') { this.scrollHold = null; this.thumbDrag = null; if (this.chatDrag) { this.chatDrag = null; this.saveChat(); return true; } return false; }
    if (type === 'move') {
      if (this.chatDrag) {
        const d = this.chatDrag.y - y;
        if (Math.abs(d) >= 14) {
          let h = Math.max(CHAT_H.min, Math.min(CHAT_H.max, this.chatDrag.h + Math.trunc(d / LINE_H) * LINE_H));
          if (h % LINE_H === 0) h += 2;
          if (h !== this.chatH) { this.chatH = h; this.toBottom(); }
        }
        return true;
      }
      if (this.thumbDrag) {
        const track = sb.h - 26 - 25, max = Math.max(0, this.range() - 1);
        this.scrollPos = Math.max(0, Math.min(max, Math.round(((y - this.thumbDrag.dy - sb.y - 13) / Math.max(1, track)) * max)));
        this.scrolledAt = performance.now();
        return true;
      }
      this.edgeHover = this.chatState === 3 && x >= 0 && x < this.cg.w && Math.abs(y - this.logBox().top) <= 5;
      return false;
    }
    if (type !== 'down') return false;
    if (this.edgeHover) { this.chatDrag = { y, h: this.chatH }; return true; }
    // a megaphone line's channel tag with the ear: whisper to its sender
    const hit = (this.tagHits || []).find((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h);
    if (hit) { this.whisperTo = hit.name; this.chooseTarget('whisper'); return true; }
    if (x < sb.x || x >= sb.x + 15 || y < sb.y || y >= sb.y + sb.h) return false;
    if (!on) return true;
    const step = (n) => { this.scrollBy(n); this.scrollHold = { n, t: 0.4 }; };
    if (!sb.track) { step(y < sb.y + 12 ? -1 : 1); return true; }
    if (y < sb.y + 13) step(-1);
    else if (y >= sb.y + sb.h - 13) step(1);
    else if (sb.h >= 52) {
      const ty = this.thumbAt(sb);
      if (y >= ty && y < ty + 25) this.thumbDrag = { dy: y - ty };
      else this.scrollBy(y < ty ? -this.rows() : this.rows());
    }
    return true;
  }
  /** The mouse wheel over the log: one line a notch. */
  wheel(x, y, dy) {
    [x, y] = this.lookAt(x, y);
    const b = this.logBox();
    if (this.hidden || this.inMenu(x, y) || x - this.cg.dx < 0 || x - this.cg.dx >= this.cg.w || y - this.cg.dy < b.top || y - this.cg.dy >= b.top + b.h || !dy) return false;
    this.scrollBy(Math.sign(dy));
    return true;
  }

  // ------------------------------------------------------------------ menus
  /**
   * Opens (or closes) a menu that wasn't clicked on, by a key: over the look's own button for it, or what
   * comes nearest to one on a bar that is all its own (lookrules.js, menuOver), else over the one of the game's that a
   * look has open it, or the game's own.
   */
  openMenu(name) {
    const does = name === 'GameMenu' ? 'menu' : 'shortcut';
    const own = this.lookName && menuOver(does, this.look?.own).map((k) => ownDoing(this.lookName, this.lookWin, k)).find(Boolean);
    const by = !own && this.lookName && this.allButtons().find((b) => doingOf(this.lookName, this.lookWin, b)?.does === does);
    this.toggleMenu(name, own ? this.overOwn(own) : by ? this.overGames(by) : { x: (does === 'menu' ? this.menuBtn : this.shortBtn).x, free: true });
  }
  overGames(button) { return { x: button.x, free: true, other: true }; }
  overOwn(item) { return { x: item.box.x + item.box.w / 2 - 27, top: this.y - 529 + item.box.y }; }
  /** from: what opens it, { x, top }; free: the game's own button, or nothing that can be seen. */
  toggleMenu(name, from) {
    if (this.menu?.name === name) { this.menu = null; return; }
    const W = this.W[name], bg = W.backgrnd;
    // the frame's pointer (bottom centre) touches the top of the button that opened it
    const far = this.look?.menus?.[name === 'GameMenu' ? 'menu' : 'shortcut']?.[from.free ? 'free' : 'over'] || [0, 0];
    let x = Math.round(from.x + 27 - bg._w / 2) + far[0];
    const y = (from.top ?? this.y + 36) - bg._h + far[1], e = (this.look?.own || from.other) && this.edges();
    if (e) x = Math.max(e.l, Math.min(BAR_W + e.r - bg._w, x));   // (what opens it can be anywhere on a look's own bar: the menu stays on the screen)
    const [bx, by] = [6, 24];
    const buttons = MENU_ITEMS[name].map((b, i) => new WzButton(W[b], x + bx, y + by + i * 26, () => {
      sfx.play('UI/BtMouseClick'); this.menu = null; this.menuAction(b);
    }));
    this.menu = { name, x, y, bg, buttons, more: 0 };
    this.growMenu();
    sfx.play(name === 'GameMenu' ? 'UI/DlgNotice' : 'UI/MenuUp');
  }

  /** Which of its menus is open for a look, and where it is on the bar. */
  menuAt() { const m = this.menu; return m ? { [m.name === 'GameMenu' ? 'menu' : 'shortcut']: [m.x, m.y - this.y + 529] } : null; }
  /** A menu a look has something of its own in is as tall as that needs; it grows upwards. */
  growMenu() {
    const m = this.menu, by = moreOf(this.lookName, m.name === 'GameMenu' ? 'menu' : 'shortcut', m.bg._h) - m.more;
    if (!by) return;
    m.more += by; m.y -= by;
    for (const b of m.buttons) b.y -= by;
  }
  menuAction(b) {
    const g = this.game;
    switch (b) {
      case 'BtItem': g.windows.toggle('inventory'); break;
      case 'BtEquip': g.windows.toggle('equip'); break;
      case 'BtStat': g.windows.toggle('stat'); break;
      case 'BtSkill': g.windows.toggle('skill'); break;
      case 'BtQuest': g.windows.toggle('quest'); break;
      case 'BtChannel': g.channelMenu(); break;
      case 'BtComm': g.windows.toggle('userlist'); break;
      case 'BtMobbook': g.windows.toggle('monsterbook'); break;
      case 'BtMessenger': g.windows.toggle('messenger'); break;
      case 'BtGameOpt': if (!g.mobileHud?.openSheet('gameopt')) g.windows.toggle('gameopt'); break;   // MOBILE UI: its own sheet
      case 'BtSysOpt': if (!g.mobileHud?.openSheet('sysopt')) g.windows.toggle('sysopt'); break;   // MOBILE UI: its own sheet
      case 'BtQuit': g.leave(); break;   // straight back to the login screen, asking nothing
      default: g.notice('This feature is not available yet.');
    }
  }

  // ------------------------------------------------------------------ quick slots
  /** Rebuild the quick slot icons from the keymap (called whenever the keymap or skills change). */
  async render() {
    const g = this.game;
    this.quick = await Promise.all(this.quickKeys.map(async (sc) => {
      const k = g.keymap?.[sc];
      if (!k) return null;
      // skills, items and macros by their own icons; menus, actions and faces by the key setting's
      const node = k.type === 1 ? g.skills?.icon(k.action) : k.type === 8 ? this.W.SkillMacro?.Macroicon?.[k.action]?.icon
        : [2, 3, 7].includes(k.type) ? await itemIcon(this.assets, k.action) : this.W.KeyConfig?.icon?.[k.action];
      if (node) await this.assets.preload([node]);
      return { node, skill: k.type === 1 ? k.action : 0, item: k.type === 2 ? k.action : 0 };
    }));
  }

  /** A status bar button's ToolTipHelp key, or null (the trade and shortcut buttons and the hotkey tabs have none). */
  helpKey(b) {
    if (b === this.shopBtn) return 'Shop';
    if (b === this.menuBtn) return 'Menu';
    if (b === this.tabs?.[4]) return 'KeySet';
    if (b === this.quickBtn) return 'QuickSlot';
    if (b === this.quickBtnD) return 'QuickSlotD';
    if (b === this.claimBtn) return 'Claim';
    return null;
  }
  /** The tooltip for the quick slot under the mouse: the item's, or the skill's. */
  quickTip(x, y) {
    if (settings.mobileUi) return null;
    [x, y] = this.lookAt(x, y);
    // the buttons' hints (String/ToolTipHelp.img/Game/Button): Cash Shop, Menu, Key Config., Show / Hide Quick Slot
    const bt = this.allButtons().find((b) => !this.menu?.buttons.includes(b) && b.hit(x, y));
    const help = bt && this.btnHelp?.[this.helpKey(bt)];
    if (help) return helpTip(help.Title || '', help.Desc || '');
    // an Item Megaphone line in the log: its item
    const line = (this.itemHits || []).find((t) => x - this.cg.dx >= t.x && x - this.cg.dx < t.x + t.w && y - this.cg.dy >= t.y && y - this.cg.dy < t.y + t.h);
    if (line) return { item: line.item };
    const i = this.quickAt(x, y), k = i >= 0 ? this.game.keymap?.[this.quickKeys[i]] : null, g = this.game, above = this.quickPos(this.quickLevel - 1).y - 2;
    if (!k) return null;
    if ([2, 3, 7].includes(k.type)) {
      for (const tab of [2, 3, 4, 5]) for (const it of Object.values(g.inventory?.[tab] || {})) if (it?.id === k.action) return { item: it, above };
      return { item: { id: k.action }, above };
    }
    return k.type === 1 && g.skills ? { skill: k.action, above } : null;
  }

  setQuickLevel(n) {
    this.quickLevel = this.look?.slots ? (this.quickLevel ? 0 : 1) : n > 2 ? 0 : n;
    try { localStorage.setItem(QUICK_KEY, String(this.quickLevel)); } catch { /* ignore */ }
    if (this.quickLevel) this.render();
  }
  get quickOpen() { return this.quickLevel > 0; }
  /** How many slots are on show: a look has its own number of panels, all there or none. */
  get quickCount() { return 8 * (this.look?.slots && this.quickLevel ? this.look.slots.panels : this.quickLevel); }

  /** The quick slots' keys, the first panel's then the second's; right Shift's bindings are left Shift's. */
  get quickKeys() {
    return [...(this.game.quickKeys || DEFAULT_QUICKSLOTS), ...(this.game.quickKeys2 || DEFAULT_QUICKSLOTS2), ...(this.look?.slots?.panels > 2 ? this.game.quickKeys3 || DEFAULT_QUICKSLOTS3 : [])].map((sc) => (sc === 54 ? 42 : sc));
  }

  /**
   * A panel's top-left corner: the first right above the bar's right end, or beside the bar on the bottom edge;
   * the second stacked on top of it.
   */
  quickPos(panel = 0) {
    const l = this.look?.slots;
    if (l) return { x: l.at[0] + heldBy(l.hold, this.edges()), y: this.y - 529 + l.at[1] };
    const p = this.side ? { x: BAR_W + QUICK_X - QUICK_W, y: this.y + BAR_H - 80 } : { x: BAR_W - QUICK_X, y: this.y - 80 };
    p.y -= 80 * panel;
    return p;
  }
  /** Slot i's 32x32 icon box (slots 8-15 are the second panel's). */
  slotBox(i) { const l = this.look?.slots; if (l) { const q = this.quickPos(); return { x: q.x + ((i >> 3) * 4 + (i & 3)) * l.step[0], y: q.y + ((i & 7) >> 2) * l.step[1] }; } const p = this.quickPos(i >> 3), [ix, iy] = QUICK_ICONS[i & 7]; return { x: p.x + ix, y: p.y + iy }; }
  slotAt(x, y) {
    for (let i = 0; i < this.quickCount; i++) { const b = this.slotBox(i); if (x >= b.x && x < b.x + 32 && y >= b.y && y < b.y + 32) return i; }
    return -1;
  }

  /** A skill, or a Use item, dropped from a window onto a quick slot binds it to that key. */
  dropOnQuickSlot(x, y, c) {
    if (settings.mobileUi) return;
    [x, y] = this.lookAt(x, y);
    if (!this.quickOpen || this.inMenu(x, y)) return;
    const i = this.slotAt(x, y);
    if (i < 0) return;
    const sc = this.quickKeys[i];
    if (c.kind === 'skill') this.game.bindKey(sc, 1, c.id);
    else if (c.kind === 'item' && itemKeyType(c.tab, c.id)) this.game.bindKey(sc, itemKeyType(c.tab, c.id), c.id);
    else if (c.kind === 'bind') this.game.bindKey(sc, c.b.type, c.b.action);   // a macro, or a slot moved to another
    else return false;
    this.render();
    return true;
  }
  /** The slot under (x, y), or -1. */
  quickAt(x, y) {
    if (!this.quickOpen || this.hidden || this.inMenu(x, y)) return -1;
    return this.slotAt(x, y);
  }
  /** Pick a slot's binding up: dropped on another slot it moves there, dropped off the bar it is taken off the key. */
  pickQuick(x, y) {
    const i = this.quickAt(x, y), sc = this.quickKeys[i], k = i >= 0 ? this.game.keymap?.[sc] : null, node = this.quick[i]?.node;
    if (!k || !node || this.game.windows.carry) return false;
    const bar = this;
    this.game.windows.startCarry({ kind: 'bind', b: { ...k }, fromQuick: sc, x: x + this.ox, y, at: performance.now(),
      source: { dropOutside: () => bar.game.unbindKey?.(sc) } }, node);
    return true;
  }

  // ------------------------------------------------------------------ input
  /** Canvas-space pointer events from Game. Returns true when the UI took the event. */
  pointer(type, x, y) {
    if (settings.mobileUi) return false;   // hidden for MOBILE UI
    const own = this.ownAt(x, y, this.menuOver(...this.lookAt(x, y))), at = { x, y };
    [x, y] = this.lookAt(x, y, type !== 'down' && !!this.pressed);
    if (type !== 'move') this.pressed = type === 'down';
    this.mouse = { x, y };
    // an open pop-up menu sits on top: what's under it doesn't take the mouse
    const onMenu = this.inMenu(x, y), { dx, dy } = this.cg;
    // (what a look has put here to press)
    if (type === 'down') this.ownDown = own;
    if (own || this.ownLit) { lightOwn(own, !!own && this.ownDown?.id === own.id); if (own && own.id !== this.ownLit) sfx.play('UI/BtMouseOver'); this.ownLit = own?.id; }
    if (own && !this.chatDrag && !this.thumbDrag) {
      for (const b of this.allButtons()) b.hover = b.down = false;
      this.hovered = null;
      const press = type === 'up' && this.ownDown?.id === own.id;
      if (type === 'up') this.ownDown = null;
      if (press) { if (MENUS.includes(own.at)) this.menu = null; this.doOwn(own, at); }
      return true;
    }
    if (type === 'up') this.ownDown = null;
    if (onMenu && type !== 'up' && !this.chatDrag && !this.thumbDrag) this.edgeHover = false;   // 'up' still ends a drag
    else if (!this.hidden && this.chatPointer(type, x - dx, y - dy)) return true;
    if (type === 'down' && this.pickQuick(x, y)) return true;
    // the EXP gauge (441, 559)-(556, 574): charges the EXP stored from Writs of Solomon
    if (type === 'down' && !this.look?.own && x >= 441 && x < 556 && y >= 559 && y < 574 && this.game.chargeGachaExp?.()) return true;
    const buttons = this.allButtons();
    for (const b of buttons) b.y = b.yAt ? b.yAt() : b.y;
    const over = (onMenu ? this.menu.buttons : buttons).find((b) => b.hit(x, y)) || null;
    for (const b of buttons) b.hover = b === over;
    if (over && over !== this.hovered && !over.quiet) sfx.play('UI/BtMouseOver');
    if (this.emojiBtn && (over === this.emojiBtn) !== (this.hovered === this.emojiBtn)) this.game.canvas.title = over === this.emojiBtn ? 'Emojis' : '';
    this.hovered = over;
    if (type === 'down') { for (const b of buttons) b.down = b === over; }
    // the chat target: the box opens the drop-up list, a row picks, anywhere else closes it
    if (type === 'down' && this.targetMenu) {
      const row = this.targetRowAt(x - dx, y - dy);
      this.targetMenu = false;
      if (row >= 0) { this.chooseTarget(CHAT_TARGETS[row].key); return true; }
      if (this.targetHit(x - dx, y - dy)) { sfx.play('UI/BtMouseClick'); return true; }
    } else if (type === 'down' && !over && this.targetHit(x - dx, y - dy)) { this.targetMenu = true; sfx.play('UI/BtMouseClick'); return true; }
    if (type === 'up') {
      const target = buttons.find((b) => b.down && b === over);
      for (const b of buttons) b.down = false;
      const instead = target && doingOf(this.lookName, this.lookWin, target);   // (a look may have it do something else)
      if (instead) this.doOwn({ ...instead, button: target }, at); else target?.onClick();
    }
    const inside = this.hit(x, y);
    if (type === 'down' && this.menu && !inside) this.menu = null;   // clicking elsewhere closes a menu
    return inside;
  }

  /** The chat target box ("To All") at the start of the white strip. */
  targetHit(x, y) { return this.chatState !== 1 && x >= 1 && x < 82 && y >= this.y + 8 && y < this.y + 28; }
  targetMenuTop() { return this.y + 8 - CHAT_TARGETS.length * TMENU.row - 2; }
  targetRowAt(x, y) {
    const top = this.targetMenuTop() + 1;
    if (x < TMENU.x || x >= TMENU.x + TMENU.w || y < top || y >= top + CHAT_TARGETS.length * TMENU.row) return -1;
    return Math.floor((y - top) / TMENU.row);
  }
  /**
   * A target from the list; Whisper first asks who to, To Group which buddy group ("Default Group", then the others
   * by name), each keeping the old target if you cancel.
   */
  async chooseTarget(key) {
    sfx.play('UI/BtMouseClick');
    if (key === 'group') {
      const names = [...new Set((this.game.buddies || []).map((b) => b.group || 'Default Group'))].filter((n) => n !== 'Default Group').sort();
      const group = await this.game.windows.askGroup(['Default Group', ...names], this.chatGroup);
      if (!group) return;
      this.whisperTo = ''; this.chatGroup = group;
    }
    if (key === 'whisper') {
      const w = this.game.windows, name = (await w.askWhisper(this.whisperTo || '', this.whisperNames || []))?.trim();
      if (!name) return;
      // a name holding a word from Etc/ForbiddenName.img is refused
      const bad = Object.values((await this.assets.json('Etc/ForbiddenName.img')) || {}).map((v) => String(v).toLowerCase());
      if (bad.some((b) => b && name.toLowerCase().includes(b))) { w.notice('Incorrect ID.'); return; }
      if (name.toLowerCase() === this.game.player?.name?.toLowerCase()) { w.notice("You can't whisper to yourself."); return; }
      this.whisperTo = name;
      this.whisperNames = [name, ...(this.whisperNames || []).filter((n) => n.toLowerCase() !== name.toLowerCase())].slice(0, 10);
    }
    this.chatTarget = key;
    this.focusChat();
  }
  drawTargetMenu(ctx) {
    const top = this.targetMenuTop(), h = CHAT_TARGETS.length * TMENU.row + 2, hover = this.targetRowAt((this.mouse?.x ?? -1) - this.cg.dx, (this.mouse?.y ?? -1) - this.cg.dy);
    ctx.save(); ctx.translate(this.cg.dx, this.cg.dy);
    ctx.fillStyle = TMENU.border; ctx.fillRect(TMENU.x - 1, top - 1, TMENU.w + 2, h + 2);
    ctx.fillStyle = TMENU.inner; ctx.fillRect(TMENU.x, top, TMENU.w, h);
    ctx.fillStyle = TMENU.bg; ctx.fillRect(TMENU.x + 1, top + 1, TMENU.w - 2, h - 2);
    CHAT_TARGETS.forEach((t, i) => {
      const ry = top + 1 + i * TMENU.row;
      if (i === hover || (hover < 0 && t.key === this.chatTarget)) { ctx.fillStyle = TMENU.lit; ctx.fillRect(TMENU.x + 1, ry, TMENU.w - 2, TMENU.row); }
      uiText(ctx, t.label, TMENU.x + 7, ry + 3, { color: '#fff', size: 12 });
    });
    ctx.restore();
  }

  inMenu(x, y) {
    const m = this.menu;
    return !!m && x >= m.x && x < m.x + m.bg._w && y >= m.y && y < m.y + m.bg._h + m.more;
  }

  /** Whether a menu that is open is over a point: it comes before what a look has there. */
  menuOver(x, y) { return this.inMenu(x, y) || (this.targetMenu && this.targetRowAt(x - this.cg.dx, y - this.cg.dy) >= 0); }

  contains(x, y) { return !settings.mobileUi && (!!this.ownAt(x, y) || this.hit(...this.lookAt(x, y))); }
  /** The look's own thing to press at a point of the screen, or null. */
  ownAt(x, y, inMenu = false) { return this.hidden ? null : ownAt(this.lookName, this.lookWin, x, y, inMenu); }
  /** Does what one of a look's own, or a button of the game it gave something else to do, is for (login-art.js, DOES), on the bar or in a window; at: where it was pressed. */
  doOwn(item, at = null) {
    const g = this.game, k = item.does, m = MENU[OPENS[k]];
    if (k === 'nothing') return;
    if (k !== 'menu' && k !== 'shortcut') sfx.play('UI/BtMouseClick');
    if (k === 'close') { if (item.win?.buttons) g.windows.close(item.win); return; }
    if (m !== undefined) { this.blinks?.delete(['equip', 'inventory', 'stat', 'skill'].indexOf(k)); g.toggleMenu(m); return; }
    if (k.startsWith('page-')) { const w = item.win; if (w) w.ownPage = { n: Number(k.slice(5)), tab: w.tab }; return; }
    if (k.startsWith('tab-')) { const w = item.win, n = (w?.books && placeOfTab(item, w)?.[1]) || Number(k.slice(4)); if (w) w.ownPage = null; if (w?.setTab && tabOf(w) !== n) w.setTab(n - tabOf(w) + w.tab); return; }
    if (k.startsWith('chat-')) { this.chatShow = k.slice(5); this.toBottom(); return; }
    // (its menu stands over it, or over where it was pressed in a window)
    const here = item.button ? this.overGames(item.button) : item.name === this.lookName ? this.overOwn(item) : { x: at.x / this.k - this.ox - 27, top: at.y / this.k };
    switch (k) {
      case 'gameopt': this.menuAction('BtGameOpt'); break;
      case 'sysopt': this.menuAction('BtSysOpt'); break;
      case 'channel': g.channelMenu(); break;
      case 'mts': g.enterMTS(); break;
      case 'report': g.openReport(); break;
      case 'quit': g.leave(); break;
      case 'menu': this.toggleMenu('GameMenu', here); break;
      case 'shortcut': this.toggleMenu('ShortCut', here); break;
      case 'slots': this.setQuickLevel(this.quickLevel + 1); break;
      case 'exp': g.chargeGachaExp?.(); break;
    }
  }
  /** Whether what one of a look's own waits for is so (login-art.js, WHEN). */
  isSo(k) {
    if (k.startsWith('not-')) return !this.isSo(k.slice(4));
    if (k.startsWith('chat-')) return this.chatShow === k.slice(5);
    return { typing: !!this.inputOn, log: this.chatState === 3, slots: this.quickOpen, noslots: !this.quickOpen }[k] ?? true;
  }
  /** A tab that would be blinking lights what a look has in its place. */
  blinksOn(does) { const i = ['equip', 'inventory', 'stat', 'skill'].indexOf(does), at = i < 0 ? undefined : this.blinks?.get(i); return at !== undefined && performance.now() - at < 90000 && Math.floor(performance.now() / 400) % 2 === 1; }
  /** What a look's texts can tell, worked out once a frame. */
  words() {
    if (this.wordsAt === this.clock && this.wordsNow) return this.wordsNow;
    const g = this.game, s = g.stats, need = EXP[s?.level] || 1, tab = g.windows?.wins.inventory?.tab || 1, n = (v) => Number(v || 0).toLocaleString('en-US');
    this.wordsAt = this.clock;
    return (this.wordsNow = !s ? {} : {
      name: s.name, level: s.level, job: jobName(s.job), guild: g.guild?.name || '-', alliance: g.alliance?.name || '-', fame: s.fame ?? 0,
      hp: s.hp, maxhp: g.maxHpShown(), mp: s.mp, maxmp: g.maxMpShown(), exp: n(s.exp), maxexp: n(need), 'exp%': ((s.exp / need) * 100).toFixed(3),
      str: s.str, dex: s.dex, int: s.int, luk: s.luk, ap: s.ap, mesos: n(g.meso), channel: (g.channel ?? 0) + 1,
      slots: Object.keys(g.inventory?.[tab] || {}).length, maxslots: g.inventory?.limits?.[tab] || 24,
    });
  }
  /** The character as it stands, its feet at (x, y), k times its size. */
  drawMe(ctx, x, y, k = 1, item = {}) {
    const look = this.game.look;
    if (!look) return;
    const a = (this.meAnim ??= { frame: 0, back: false, t: 0, at: performance.now() }), act = look.standAction(), now = performance.now();
    a.t += Math.min(1000, now - a.at); a.at = now;
    for (let n = 0; a.t >= look.delay(act, a.frame) && n < 10; n++) { a.t -= look.delay(act, a.frame); const f = look.nextFrame(act, a.frame, a.back); a.frame = f.frame; a.back = f.back; }
    if (a.frame >= look.frameCount(act)) a.frame = 0;
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k); ctx.globalAlpha *= item.see ?? 1;
    drawParts(ctx, this.assets, look.compose(act, a.frame), 0, 0, !!item.flip);
    ctx.restore();
  }
  /** Where the bar is on the screen, for a look that moved things on it (its places are those of an 800x600 screen). */
  get lookWin() { const b = (this.lookBox ??= { w: 800, h: 600, deep: BAR_H }); b.x = this.ox; b.y = this.y - 529; b.tx = b.x * this.k; b.ty = b.y * this.k; const e = this.edges(), c = this.cg; e.log = [c.dx, this.logBox().top - this.y + 529 + c.dy]; e.line = [c.dx, 536 + c.dy]; b.edge = e; b.last = this.look?.own ? this.drawLast : null; return b; }
  /** A point on the screen as the bar has it: [x, y], from its left end. */
  lookAt(x, y, hold) { const p = windowPoint(this.lookName, this.lookWin, x, y, hold); return p.dead ? [-9999, -9999] : [p.x - this.ox, p.y]; }
  hit(x, y) {
    const { dx, dy } = this.cg;
    if (!this.look?.own) { if (y >= this.y && x >= 0 && x < BAR_W) return true; } else {
      // a look's own bar: only what is there takes the mouse, between it the map does
      if (!this.hidden && x >= dx && x < dx + this.cg.w && y >= this.y + 7 + dy && y < this.y + 29 + dy) return true;
      if (this.allButtons().some((b) => b.hit(x, y))) return true;
    }
    // the open log (and the line over the bar while typing) takes clicks; above it they reach the map
    if (this.chatState !== 1 && !this.hidden && x - dx >= (this.look?.chat ? 0 : 80) && x - dx < this.cg.w && y - dy >= this.logBox().top && (!this.look?.own || y < this.y + 29 + dy)) return true;
    if (this.targetMenu && x - dx >= 0 && x - dx < TMENU.x + TMENU.w + 1 && y - dy >= this.targetMenuTop() - 1 && (!this.look?.own || y < this.y + 29 + dy)) return true;
    if (this.menu && x >= this.menu.x && x < this.menu.x + this.menu.bg._w && y >= this.menu.y) return true;
    if (this.look?.slots) return this.quickOpen && this.slotAt(x, y) >= 0;
    const q = this.quickPos(this.quickLevel - 1);
    if (this.quickOpen && x >= q.x && x < (this.side ? q.x + QUICK_W : BAR_W) && y >= q.y) return true;
    return false;
  }

  get hoveringButton() { return !!this.hovered; }

  // ------------------------------------------------------------------ frame
  update(dt) {
    this.clock += dt * 1000;
    this.trackGauges();
    for (const k of ['hp', 'mp']) {
      if (!this.flashes[k].length) continue;
      for (const a of this.flashes[k]) a.update(dt * 1000);
      this.flashes[k] = this.flashes[k].filter((a) => !a.done);
    }
    if (this.scrollHold && (this.scrollHold.t -= dt) <= 0) { this.scrollBy(this.scrollHold.n); this.scrollHold.t = 0.06; }
    if (this.emojiBtn) this.emojiBtn.forceState = this.emoji.open ? 'mouseOver' : null;   // (lit while its list is up)
    for (const b of this.allButtons()) { b.y = b.yAt ? b.yAt() : b.y; b.update(dt * 1000); }
  }

  draw(ctx) {
    const s = this.game.stats, S = this.S;
    if (!s || !S || settings.mobileUi) return;   // MOBILE UI draws its own (ui/mobilehud.js)
    const img = (n) => this.assets.image(n);
    const y = this.y;
    this.restoreChat();
    ctx.save(); ctx.translate(this.ox, 0);
    if (this.look?.own) { this.drawOwnBar(ctx); ctx.restore(); this.syncCursor(); return; }
    if (this.chatState !== 1) this.drawChatLog(ctx);
    const bg = img(S.base.backgrnd), bg2 = img(S.base.backgrnd2);
    if (bg) ctx.drawImage(bg, 0, y);
    if (bg2) ctx.drawImage(bg2, 0, y);

    // chat target box ("All") at the start of the white strip; minimized, the newest line sits there instead
    if (this.chatState === 1) this.drawChatLog(ctx); else this.drawTarget(ctx);
    // the notice box and its pencil, where invitations come from
    const box = img(S.base.box), memo = img(S.base.iconMemo);
    if (box) ctx.drawImage(box, NOTICE_BOX.x, y + NOTICE_BOX.y);
    if (memo) ctx.drawImage(memo, NOTICE_ICON.x, y + NOTICE_ICON.y);

    // LV. is part of backgrnd2 (x 10-29, rows 47-59); the digits sit in the plate's dark slot on the same rows.
    // the level from x 50, 6px further left for each extra digit; the job, then the name, at x 87
    this.digits(ctx, String(s.level), s.level < 10 ? 50 : s.level < 100 ? 44 : 38, y + 47);
    uiText(ctx, jobName(s.job), 87, y + 39, { color: '#fff', size: 12 });
    uiText(ctx, s.name, 87, y + 53, { color: '#fff', size: 12 });

    // gauges: the bar art is drawn full, then the empty part of each fill is greyed out
    const gx = GAUGE.x, gy = y + GAUGE.y;
    const bar = img(S.gauge.bar), gray = img(S.gauge.gray), grad = img(S.gauge.graduation);
    if (bar) ctx.drawImage(bar, gx, gy);
    const need = EXP[s.level] || 1;
    const maxHp = this.game.maxHpShown(), maxMp = this.game.maxMpShown();
    const grayW = { hp: this.grayW.hp ?? 0, mp: this.grayW.mp ?? 0, exp: FILLS.exp.w - Math.round(FILLS.exp.w * ratio(s.exp, need)) };
    for (const [k, f] of Object.entries(FILLS)) {
      const w = Math.max(0, Math.min(f.w, grayW[k]));
      if (gray && w > 0) ctx.drawImage(gray, gx + f.x + f.w - w, gy + FILL_Y, w, FILL_H);
    }
    // stored Gachapon EXP (below level 51): gauge/tempExp from where the EXP ends, 115 x what it would add / the level's
    // EXP wide (no further than the level's end) and 15 tall
    const gacha = s.level < 51 ? s.gachaExp || 0 : 0, temp = img(S.gauge.tempExp);
    if (gacha > 0 && temp) {
      const tw = Math.max(0, Math.round((FILLS.exp.w * Math.min(gacha, need - s.exp)) / need));
      if (tw > 0) ctx.drawImage(temp, gx + FILLS.exp.x + FILLS.exp.w - Math.max(0, grayW.exp), gy + FILL_Y, tw, 15);
    }
    // the low-HP / low-MP warning flash covers the whole gauge
    for (const a of this.flashes.hp) this.flash(ctx, a, gx, gy + 13);
    for (const a of this.flashes.mp) this.flash(ctx, a, gx + 108, gy + 13);
    if (grad) ctx.drawImage(grad, gx, gy);
    // [cur/max] sits in the label row beside "HP" / "MP", left-aligned, as the client draws it
    this.number(ctx, `[${s.hp}/${maxHp}]`, gx + 21, gy + 4, 'left');
    this.number(ctx, `[${s.mp}/${maxMp}]`, gx + 133, gy + 4, 'left');
    this.number(ctx, `${s.exp}[${((s.exp / need) * 100).toFixed(2)}%]`, gx + 250, gy + 4, 'left');

    for (const b of this.allButtons()) if (!this.menu?.buttons.includes(b)) b.draw(ctx, this.assets);
    this.drawBlinks(ctx);
    this.drawOver(ctx);
    ctx.restore();
    this.syncCursor();
  }
  /** Who the chat line is to, in its box; whispering: who to. */
  drawTarget(ctx) {
    const tgt = this.assets.image(this.S.base.chatTarget), { dx, dy } = this.cg;
    const label = this.chatTarget === 'whisper' && this.whisperTo ? this.whisperTo : CHAT_TARGETS.find((t) => t.key === this.chatTarget)?.label || 'To All';
    if (tgt) { ctx.drawImage(tgt, 1 + dx, this.y + 8 + dy); uiText(ctx, label, 5 + dx, this.y + 13 + dy, { color: '#fff', size: 11 }); }
  }
  /** The quick slots and the menus, over the rest of the bar. */
  drawOver(ctx) {
    if (this.quickOpen) this.drawQuickSlots(ctx);
    this.drawMenus(ctx);
  }
  /** The menus of a look's own bar, over all that is its own. */
  drawLast = (ctx) => { if (this.hidden || settings.mobileUi || !this.S || !this.game.stats) return; ctx.save(); ctx.translate(this.ox, 0); this.drawMenus(ctx); ctx.restore(); };
  drawMenus(ctx) {
    if (this.targetMenu) this.drawTargetMenu(ctx);
    if (this.menu) {
      this.growMenu();
      const m = this.menu, mbg = this.assets.image(m.bg);
      if (mbg) ctx.drawImage(m.more ? menuGrown(mbg, m.more) : mbg, m.x, m.y);
      for (const b of m.buttons) b.draw(ctx, this.assets);
    }
  }
  /** A bar that is all a look's own: the chat, the quick slots and the menus (drawLast) are all there is of the game's. */
  drawOwnBar(ctx) {
    this.drawChatLog(ctx);
    if (this.chatState !== 1) this.drawTarget(ctx);
    for (const b of this.allButtons()) if (!this.menu?.buttons.includes(b)) b.draw(ctx, this.assets);
    if (this.quickOpen) this.drawQuickSlots(ctx);
  }

  /**
   * The log on its see-through band: open, its lines above the bar; minimized, the line the view is on inside the
   * input row (or one row up while typing). Megaphone lines get their bar from x 0 to the scrollbar.
   */
  drawChatLog(ctx) {
    const b = this.logBox(), rows = this.rows();
    const shown = this.shownLines.slice(this.scrollPos, this.scrollPos + rows), c = this.cg;
    this.tagHits = []; this.itemHits = [];
    ctx.save(); ctx.translate(c.dx, c.dy);
    ctx.save();
    ctx.fillStyle = c.back;
    ctx.fillRect(0, b.top, c.band, b.h);
    // the resize edge, only while the mouse is on it
    const edge = this.assets.image(this.S.base.chat);
    if (edge && this.chatState === 3 && (this.edgeHover || this.chatDrag)) ctx.drawImage(edge, 0, b.top - 5);
    ctx.beginPath(); ctx.rect(0, b.top, c.band, b.h); ctx.clip();
    asIs(() => shown.forEach((l, i) => {
      const y = b.line - (shown.length - 1 - i) * LINE_H;
      // minimized, the one line's colour fills the whole row
      if (l.bg) { ctx.fillStyle = l.bg; if (rows === 1) ctx.fillRect(0, b.top, c.scroll, b.h); else ctx.fillRect(0, y, c.scroll, LINE_H); }
      if (l.tag) this.drawTagged(ctx, l, y);
      else uiText(ctx, l.text, 3, y, { color: l.color, size: 12 });
    }));
    ctx.restore();
    this.drawChatScroll(ctx);
    ctx.restore();
  }
  /**
   * A world megaphone's first line: the sender (up to the first ':') at x 3, then right after the name the channel
   * tag (UIWindow.img/Megaphone/ch0, with the whisper ear, or ch1 without) with the channel's two digits (Num) in
   * it, then the rest from the sender's width + 39.
   */
  drawTagged(ctx, l, y) {
    const M = this.game.windows.W.Megaphone, im = (n) => this.assets.image(n), cut = l.text.indexOf(':');
    const who = cut >= 0 ? l.text.slice(0, cut).trimEnd() : l.text, rest = cut >= 0 ? l.text.slice(cut) : '';
    uiText(ctx, who, 3, y, { color: l.color, size: 12 });
    ctx.font = '12px Arial, sans-serif';
    const p = 3 + Math.ceil(ctx.measureText(who).width), tag = im(M?.[l.tag.ear ? 'ch0' : 'ch1']), ch = l.tag.channel || 0;
    if (tag) {
      ctx.drawImage(tag, p + 1, y + 1);
      // the sender's own name is the last word before the ':' (a medal may lead it)
      if (l.tag.ear) this.tagHits.push({ x: p + 1, y: y + 1, w: tag.width, h: tag.height, name: who.trim().split(/\s+/).pop() });
    }
    const d1 = im(M?.Num?.[Math.floor(ch / 10) % 10]), d2 = im(M?.Num?.[ch % 10]);
    if (d1) ctx.drawImage(d1, p + 15, y + 5);
    if (d2) ctx.drawImage(d2, p + 20, y + 5);
    // an Item Megaphone's item goes in brackets right after the ':' (its name looked up as it's drawn, so it is there once loaded)
    // (a Gachapon line already has the item's name in its text)
    const shown = l.item && !l.inline ? `: [${this.game.windows.itemName(l.item.id) || ''}]${rest.replace(/^:\s*/, '')}` : rest;
    if (shown) uiText(ctx, shown, p + 36, y, { color: l.color, size: 12 });
    if (l.item) this.itemHits.push({ x: 0, y, w: this.cg.scroll, h: LINE_H, item: l.item });
  }
  /** VScr5: disabled while everything fits; the thumb only on an open log 52px or taller. */
  drawChatScroll(ctx) {
    const V = this.B.VScr5, sb = this.scrollBox(), on = this.range() > 1, S = on ? V.enabled : V.disabled;
    const im = (n) => this.assets.image(n), held = this.scrollHold?.n;
    const prev = im(on ? (held < 0 ? S.prev1 : S.prev0) : S.prev), next = im(on ? (held > 0 ? S.next1 : S.next0) : S.next);
    if (!sb.track) {
      if (prev) ctx.drawImage(prev, sb.x, sb.y);
      if (next) ctx.drawImage(next, sb.x, sb.y + 12);
      return;
    }
    const base = im(S.base);
    if (base) ctx.drawImage(base, sb.x, sb.y + 13, 15, Math.max(0, sb.h - 26));
    if (prev) ctx.drawImage(prev, sb.x, sb.y);
    if (next) ctx.drawImage(next, sb.x, sb.y + sb.h - 13);
    if (on && sb.h >= 52) {
      const thumb = im(this.thumbDrag ? S.thumb1 : S.thumb0);
      if (thumb) ctx.drawImage(thumb, sb.x, this.thumbAt(sb));
    }
  }

  drawQuickSlots(ctx) {
    const S = this.S, base = this.assets.image(S.base.quickSlot);
    if (!this.look?.slots) for (let n = 0; n < this.quickLevel; n++) { const p = this.quickPos(n); if (base) ctx.drawImage(base, p.x, p.y); }
    const labels = this.W.KeyConfig?.quickslotConfig?.key;
    this.quickKeys.slice(0, this.quickCount).forEach((sc, i) => {
      const q = this.quick[i], icon = q?.node && this.assets.image(q.node), { x: ix, y: iy } = this.slotBox(i);
      if (icon) {
        // the icon sits in its 32x32 box by its origin; a Use item's count is at the box's bottom-left, as in the inventory
        const o = q.node.origin || [0, 32];
        ctx.drawImage(icon, ix - o[0], iy + 32 - o[1]);
        if (q.item) this.game.windows.count(ctx, this.game.itemCount(q.item), ix, iy + 21);
        // a skill cooling down: UIWindow.img/Skill/CoolTime, 16 steps whose dark cover clears from the top
        const sk = this.game.skills, left = q.skill ? sk?.cooldownLeft(q.skill) : 0, total = sk?.cooldownTotal?.[q.skill];
        if (left > 0 && total > 0) {
          const step = Math.max(0, Math.min(15, Math.floor((total - left) / (total / 16))));
          const cool = this.game.windows.W.Skill?.CoolTime?.[step], cim = cool && this.assets.image(cool);
          if (cim) ctx.drawImage(cim, ix, iy); else if (cool) this.assets.preload([cool]);
          if (config.skillCooldownTime) overlayText(ctx, timeLeft(left), ix + 16, iy + 33, 'bottom');
        }
      }
      const label = this.assets.image(labels?.[sc]);
      if (label) ctx.drawImage(label, ix + 2, iy + 2);
    });
  }

  /**
   * The client's own cursor (Basic.img/Cursor), animated through its frames by their delays: 7 dragging the chat,
   * 1 over a button; otherwise what is under it on the field (Game.fieldCursor: an NPC, a game or shop balloon).
   */
  syncCursor() {
    let want = this.chatDrag || this.edgeHover ? 7 : this.hovered || this.ownLit ? 1 : 0;
    if (!want) want = this.game.fieldCursor?.(this.mouse.x + this.ox, this.mouse.y) || 0;
    const now = performance.now();
    if (want !== this.cursorState) { this.cursorState = want; this.cursorFrame = 0; this.cursorAt = now; this.cursorShown = null; }
    const node = this.B.Cursor[want] || this.B.Cursor[0];
    const frames = Object.keys(node).filter((k) => /^\d+$/.test(k)).map(Number).sort((a, b) => a - b);
    if (frames.length > 1) {
      const delay = Number(node[frames[this.cursorFrame]]?.delay) || 100;
      if (now - this.cursorAt >= delay) { this.cursorFrame = (this.cursorFrame + 1) % frames.length; this.cursorAt = now; }
    }
    const n = node[frames[this.cursorFrame] ?? 0] || this.B.Cursor[0][0];
    if (n === this.cursorShown) return;
    this.cursorShown = n;
    const o = n.origin || [0, 0];
    this.game.canvas.style.cursor = `url(${this.assets.base}/${n._canvas}) ${o[0]} ${o[1]}, auto`;
  }

  /** HP / MP gauge slides and alert flashes follow the stats every frame, even while a scene hides the bar. */
  trackGauges() {
    const s = this.game.stats;
    if (!s || !this.S) return;
    for (const [k, m] of [['hp', this.game.maxHpShown()], ['mp', this.game.maxMpShown()]]) {
      const cur = s[k] || 0, max = Math.max(1, m || 1);
      this.grayW[k] = this.slide(k, FILLS[k].w - Math.floor((FILLS[k].w * cur) / max));
      this.checkAlert(k, cur, max);
      this.eased[k] = this.ease(k, cur / max);
    }
    this.eased.exp = ratio(s.exp, EXP[s.level] || 1);
  }

  /**
   * The grey width shown for a gauge sliding to `to`: a new target stops the old slide where it is (whole pixels)
   * and slides from there over 700 ms. The first value is shown at once.
   */
  slide(k, to) {
    let sl = this.slides[k];
    const at = (o) => o.from + ((o.to - o.from) * Math.min(1, (this.clock - o.t0) / 700));
    if (!sl) sl = this.slides[k] = { from: to, to, t0: this.clock };
    else if (sl.to !== to) this.slides[k] = sl = { from: Math.trunc(at(sl)), to, t0: this.clock };
    return Math.trunc(at(sl));
  }

  /** The same for how full a look's own gauge is, 0 to 1. */
  ease(k, to) {
    const all = (this.easing ??= {}), at = (e) => e.from + (e.to - e.from) * Math.min(1, (this.clock - e.t0) / 700);
    let e = (all[k] ??= { from: to, to, t0: this.clock });
    if (e.to !== to) e = all[k] = { from: at(e), to, t0: this.clock };
    return at(e);
  }

  /**
   * System Option HP / MP ALERT (0 = never): under the alert, every drop below the last value seen plays a flash.
   * The mark starts at -1, so being low already when the bar first sees the stats doesn't flash.
   */
  checkAlert(k, cur, max) {
    const alert = Math.round((settings[`${k}Alert`] || 0) * 100);
    if (!alert || alert <= Math.floor((cur * 100) / max)) { this.alertMark[k] = Math.floor((alert * max) / 100); return; }
    if (cur < this.alertMark[k]) this.flashes[k].push(new Anim(this.S.gauge[`${k}Flash`], false));
    this.alertMark[k] = cur;
  }

  flash(ctx, anim, x, y) {
    const im = this.assets.image(anim.node);
    if (im) ctx.drawImage(im, x, y);
  }

  /** Basic.img/LevelNo digits (11x13). */
  digits(ctx, text, x, y) {
    for (const ch of text) {
      const im = this.assets.image(this.B.LevelNo[ch]);
      if (im) ctx.drawImage(im, x, y);
      x += 11;
    }
  }

  /** StatusBar.img/number glyphs, centred on cx; digits sit on row y, brackets one row higher. */
  number(ctx, text, cx, y, align = 'center') {
    const N = this.S.number;
    const glyph = (ch) => (ch === '[' ? N.Lbracket : ch === ']' ? N.Rbracket : ch === '/' ? N.slash : ch === '%' ? N.percent : N[ch]);
    const width = (ch) => (ch === '.' ? 2 : (glyph(ch)?._w ?? 5) + 1);
    let x = align === 'left' ? Math.round(cx) : Math.round(cx - [...text].reduce((w, ch) => w + width(ch), 0) / 2);
    for (const ch of text) {
      if (ch === '.') {
        // the set has no decimal point: a 1px dot in the digits' colour, on their baseline
        ctx.fillStyle = '#fff'; ctx.fillRect(x, y + 6, 1, 1);
      } else {
        const n = glyph(ch), im = n && this.assets.image(n);
        if (im) ctx.drawImage(im, x, ch === '[' || ch === ']' ? y - 1 : y);
      }
      x += width(ch);
    }
  }
}

function ratio(v, max) { return Math.max(0, Math.min(1, (v || 0) / Math.max(1, max || 1))); }

/** Every canvas directly under a node (one level), e.g. a font's glyphs. */
function canvases(node) { return Object.values(node || {}).filter(isCanvas); }

/** Frames of a button's states, for preloading. */
function stateFrames(node) { return Object.values(node || {}).flatMap((st) => (isCanvas(st) ? [st] : Object.values(st || {}).filter(isCanvas))); }
