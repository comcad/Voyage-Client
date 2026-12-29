/**
 * Your keys and mouse in the game: key bindings, hotkeys, macros, clicks, the field cursor, and the windows they open.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { NpcDialog, SlideMenu } from '../ui/npc/dialogs.js';
import { CODE_TO_SC, ACTION, MENU } from './keymap.js';
import { PlayerMenu, CharInfoWin } from '../ui/social/social.js';
import { TextField } from '../ui/kit/wzui.js';
import { openMaker } from '../ui/player/maker.js';
import { CarnivalWin } from '../ui/events/carnival.js';
import { settings } from '../app/settings.js';
import { VIEW_W, VIEW_H, UI_W, UI_H, UI_SCALE, snapPx } from '../render/view.js';
import { DRAGON_ROAR, REVERSE } from '../game/shared.js';

/** How far a finger may move during a tap and it still counts as one (a mouse click: 4px). */
const TOUCH_SLOP = 12;
/** A finger: wheel units a UI pixel of swipe (a row each 20px; the wheel's step is 100), and how far (CSS px) a tap
 * may move, and two taps may be apart, to be a double tap. */
const SWIPE_WHEEL = 5, TAP_PX = 12, DOUBLE_TAP_PX = 30, DOUBLE_TAP_MS = 400;
// keymap UI actions for the chat: open the input with a target, or toggle the log
const CHAT_KEYS = { 10: 'all', 11: 'whisper', 12: 'party', 13: 'buddy', 16: 'toggle', 18: 'guild', 21: 'spouse', 24: 'alliance' };

export class GameInput {

  /**
   * The canvas UI (status bar, menus, quick slots) sees pointer events first; a press or click
   * on it never reaches the world (NPC clicks, etc.). The chat field follows the canvas' size.
   */
  bindUiPointer() {
    const sb = this.statusBar, c = this.canvas;
    // the interface's point (UI SIZE), and the field's
    const at = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * UI_W / r.width, (e.clientY - r.top) * UI_H / r.height]; };
    const field = (e) => { const r = c.getBoundingClientRect(); return this.unzoom((e.clientX - r.left) * VIEW_W / r.width, (e.clientY - r.top) * VIEW_H / r.height); };
    const wm = this.windows;
    // windows sit above the bar: they see the event first, the bar only gets what they leave
    // in the Cash Shop only its windows take the mouse (the bar is hidden, and the shop may not cover the screen)
    // a finger is less exact than a mouse: a tap may move 12px and still be a tap (a click, 4px)
    const route = (type, e) => { wm.touch = e.pointerType === 'touch'; wm.slop = wm.touch ? TOUCH_SLOP : 4; return this.uiLocked || (this.inCashShop ? (wm.pointer(type, ...at(e)), true)
      : wm.pointer(type, ...at(e)) ? (sb.pointer('move', -1, -1), true) : sb.pointer(type, ...at(e))); };
    c.addEventListener('pointermove', (e) => route('move', e));
    c.addEventListener('pointerdown', (e) => { if (route('down', e)) e.stopImmediatePropagation(); }, true);
    addEventListener('pointerup', (e) => route('up', e));
    addEventListener('pointercancel', (e) => route('up', e));   // a touch the browser took back ends a drag where it is
    // a finger: an up or down swipe over a window or the status bar scrolls it as the wheel would (unless the press
    // picked something up or took a window), and two quick taps on the field are a double-click, which phones don't
    // always send, so a double tap opens an NPC. These listen first (the window, capturing), before the UI takes the press.
    let swipe = null, lastTap = null, synthDbl = -1e9;
    addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') { swipe = null; return; }
      // a finger on the page's own controls (MOBILE UI's panels, the touch controls) isn't on the field: it neither
      // swipes what is under it nor counts towards a double tap there
      if (e.target !== c) { swipe = null; lastTap = null; return; }
      const [x, y] = at(e);
      swipe = { x, y, last: y, on: false, cx: e.clientX, cy: e.clientY, t: performance.now(), ui: !!(wm.top(x, y) || sb.contains(x, y)) };
    }, true);
    addEventListener('pointermove', (e) => {
      if (!swipe?.ui || e.pointerType !== 'touch') return;
      const [x, y] = at(e);
      if (!swipe.on) {
        const ay = Math.abs(y - swipe.y);
        if (ay < TOUCH_SLOP || ay < Math.abs(x - swipe.x) || wm.drag || wm.carry) return;
        swipe.on = true; swipe.last = y;
      }
      const dy = (swipe.last - y) * SWIPE_WHEEL;
      swipe.last = y;
      if (dy && !wm.pointer('wheel', swipe.x, swipe.y, dy) && !this.inCashShop) sb.wheel(swipe.x, swipe.y, dy);
    }, true);
    addEventListener('pointerup', (e) => {
      const s = swipe;
      swipe = null;
      if (!s || e.pointerType !== 'touch') return;
      const now = performance.now(), u = at(e);
      if (s.on || s.ui || wm.top(...u) || sb.contains(...u) || now - s.t > 500 || Math.hypot(e.clientX - s.cx, e.clientY - s.cy) > TAP_PX) { lastTap = null; return; }
      const prev = lastTap;
      lastTap = { cx: e.clientX, cy: e.clientY, t: now };
      if (!prev || now - prev.t > DOUBLE_TAP_MS || Math.hypot(e.clientX - prev.cx, e.clientY - prev.cy) > DOUBLE_TAP_PX) return;
      lastTap = null; synthDbl = now;
      c.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
    }, true);
    // the browser's own double-click for those taps, when it does send one, isn't a second one
    addEventListener('dblclick', (e) => { if (e.isTrusted && performance.now() - synthDbl < 800) e.stopImmediatePropagation(); }, true);
    c.addEventListener('click', (e) => { const p = at(e); if (wm.top(...p) || sb.contains(...p)) e.stopImmediatePropagation(); }, true);
    c.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const p = at(e), b = this.vfx?.buffAt(...p);
      // right-click a buff icon to end it: a skill's (not Dragon Roar's) or an item's
      if (b) { if (b.source < 0) this.cancelItemEffect(-b.source); else if (b.source > 0 && b.source !== DRAGON_ROAR) this.net?.cancelBuff(b.source); return; }
      const tw = wm.top(...p);
      if (tw?.rclick) { tw.rclick(p[0] - tw.x, p[1] - tw.y); return; }
      // right-click another player: the ContextMenu (Info, Save, Trade, Whisper, Party, Guild, Report, Family)
      const rp = !wm.top(...p) && !sb.contains(...p) && this.playerAt(...field(e));
      if (rp && this.net) wm.show(new PlayerMenu(wm, rp, Math.round(p[0]), Math.round(p[1])));
    });
    // double-click a character (yourself included) for their Character Info
    c.addEventListener('dblclick', (e) => {
      const u = at(e), p = field(e);
      if (wm.top(...u) || sb.contains(...u) || !this.net) return;
      const wx = p[0] + this.cam.x, wy = p[1] + this.cam.y;
      // the QuestAlert bulb: its list of quests
      if (this.questAlert?.hits(wx, wy)) { if (!this.windows.order.some((w) => w instanceof NpcDialog || w instanceof SlideMenu)) this.questAlert.open(); return; }
      // a shop sign takes you into the shop
      const game = this.gameSignAt(p[0] + this.cam.x, p[1] + this.cam.y);
      if (game) { this.visitGame(game); return; }
      const signed = this.shopSignAt(p[0] + this.cam.x, p[1] + this.cam.y);
      if (signed && signed !== this.player) { this.net.pshopVisit(signed.box.oid); return; }
      const kite = this.kites.at(wx, wy);
      if (kite) { this.openKiteMessage(kite); return; }
      const stall = this.boards.at(p[0] + this.cam.x, p[1] + this.cam.y);
      if (stall?.merchant) { this.visitMerchant(stall.merchant); return; }
      const rp = this.playerAt(...p) || (this.hitsChar(this.player, ...p) ? this.player : null);
      if (rp) { this.requestCharInfo(rp.id); return; }
      // a pet: its owner's
      for (const pet of this.pets.values()) if (pet.hits(wx, wy)) { this.requestCharInfo(pet.owner); return; }
      if (this.guide?.hits(wx, wy)) this.net.clickGuide();
    });
    c.addEventListener('wheel', (e) => {
      // deltaMode 1 = lines (some mice / Firefox): count each as a pixel step of 40
      const dy = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1);
      if (wm.pointer('wheel', ...at(e), dy) || (!this.inCashShop && sb.wheel(...at(e), dy))) e.preventDefault();
    }, { passive: false });
    const place = this.placeUi = () => {
      TextField.stretchY = c.clientWidth ? (c.clientHeight / c.clientWidth) * (VIEW_W / VIEW_H) : 1;
      sb.place({ left: 0, top: 0 }, c.clientWidth / UI_W);
    };
    new ResizeObserver(place).observe(c);
    place();
    // FIT TO SCREEN follows the window (a resize, a phone turned, its browser bars showing or hiding)
    let refit = 0;
    const follow = () => { if (settings.fit && !refit) refit = requestAnimationFrame(() => { refit = 0; if (settings.fit) this.setResolution(); }); };
    addEventListener('resize', follow);
    globalThis.visualViewport?.addEventListener('resize', follow);
  }

  /**
   * The field's cursor under the mouse, as v83 picks it each frame when no window is there: 1 over an NPC, 2 over
   * another player (who wins over an NPC), else 0. (x, y) is the interface's point.
   */
  /**
   * The field's cursor under (x, y), as the client picks it: over another player's mini-room balloon 2 for a game
   * (Omok, Match Cards) and 3 for a shop; else over an NPC 1; else 0 (a player alone changes nothing).
   */
  fieldCursor(x, y) {
    if (x < 0 || !this.map || this.windows?.top(x, y) || this.statusBar?.contains?.(x, y)) return 0;
    x *= UI_SCALE; y *= UI_SCALE;
    const wx = x + snapPx(this.cam.x), wy = y + snapPx(this.cam.y);
    for (const rp of this.others.values()) {
      const r = rp.signRect, t = rp.box?.type;
      if (t && r && wx >= r.x && wx < r.x + r.w && wy >= r.y && wy < r.y + r.h) return t > 2 ? 3 : 2;
    }
    for (const e of this.map.life) {
      if (e.kind !== 'Npc' || e.oid === null) continue;
      const b = e.pickBox();
      if (b && wx >= b.left && wx < b.right && wy >= b.top && wy < b.bottom) return 1;
    }
    return 0;
  }

  // ------------------------------------------------------------------ keymap
  /** Physical keys currently bound to (type, action) and pressed this frame / held. */
  keysFor(type, action) {
    const out = [];
    for (const [code, sc] of Object.entries(CODE_TO_SC)) { const k = this.keymap[sc]; if (k && k.type === type && k.action === action) out.push(code); }
    for (const [i, k] of Object.entries(this.controls?.pad || {})) if (k && k.type === type && k.action === action) out.push(`pad:${i}`);
    for (const t of this.controls?.touch.buttons || []) if (t.b && t.b.type === type && t.b.action === action) out.push(`touch:${t.id}`);
    return out;
  }
  /** What a held code is bound to: a key through the server key map, `pad:<n>` / `touch:<id>` through their layouts. */
  bindingOf(code) {
    if (code.startsWith('pad:')) return this.controls?.pad[code.slice(4)] || null;
    if (code.startsWith('touch:')) return this.controls?.touch.buttons.find((t) => `touch:${t.id}` === code)?.b || null;
    return this.keymap[CODE_TO_SC[code]] || null;
  }
  /** The picture for a binding: function icon, skill icon (loading it if need be), macro or item icon. */
  bindingIcon(b) {
    const wm = this.windows;
    if (!b || !wm) return null;
    if (b.type === 1) { const n = this.skills?.icon(b.action); if (!n) this.skills?.ensure?.(b.action); return n || null; }
    if (b.type === 2 || b.type === 3 || b.type === 7) return wm.icon(b.action);
    if (b.type === 8) return wm.W.SkillMacro?.Macroicon?.[b.action]?.icon || null;
    return wm.W.KeyConfig?.icon?.[b.action] || null;
  }
  hitAction(a) { return this.keysFor(5, a).some((c) => this.input.hit(c)); }
  /** The pickup key: a press, or its key repeat while held (so holding it keeps picking up); Numpad 0 always works. */
  pickupKey() {
    const keys = [...this.keysFor(5, ACTION.PICKUP), 'Numpad0'];
    return keys.some((c) => this.input.hit(c) || this.input.repeated(c));
  }
  // held, or tapped since the last frame (a quick tap can start and end between two frames)
  holdAction(a) { return this.keysFor(5, a).some((c) => this.input.is(c) || this.input.hit(c)); }

  unbindKey(sc) {
    if (!this.keymap[sc]) return;
    delete this.keymap[sc];
    this.net?.changeKeymap([{ key: sc, type: 0, action: 0 }]);
    this.keyBar?.render(); this.statusBar?.render();
  }
  bindKey(sc, type, action) {
    if (type === 1 && this.skills && !this.skills.owns(action)) return;   // another job's skill has no key
    // a skill/item lives on one key only
    const changes = [];
    for (const [k, b] of Object.entries(this.keymap)) if (b.type === type && b.action === action && Number(k) !== sc) { delete this.keymap[k]; changes.push({ key: Number(k), type: 0, action: 0 }); }
    this.keymap[sc] = { type, action };
    changes.push({ key: sc, type, action });
    this.net?.changeKeymap(changes);
    this.keyBar?.render();
    if (type === 1) this.warmKeys();
  }
  /** Take other jobs' skills off the keys (and off the server's keymap, so they stay off). */
  dropForeignSkillKeys() {
    const changes = [];
    for (const [k, b] of Object.entries(this.keymap)) {
      if (b.type === 1 && !this.skills.owns(b.action)) { delete this.keymap[k]; changes.push({ key: Number(k), type: 0, action: 0 }); }
    }
    if (changes.length) { this.net?.changeKeymap(changes); this.keyBar?.render(); }
  }

  /**
   * Window / skill / item keys pressed this frame (type 4, 1, 2). Basic actions are polled in updatePlayer. The chat
   * target keys (all, whisper, party, buddy, guild, spouse, alliance) act when the key comes back up, as in the client;
   * Chat+ when it goes down.
   */
  handleHotkeys() {
    for (const e of this.input.events) {
      const k = !e.down && this.bindingOf(e.k);
      if (k?.type === 4 && CHAT_KEYS[k.action] && CHAT_KEYS[k.action] !== 'toggle') this.toggleMenu(k.action);
    }
    for (const code of this.input.pressed) {
      const k = this.bindingOf(code);
      if (!k) continue;
      if (k.type === 4 && CHAT_KEYS[k.action] && CHAT_KEYS[k.action] !== 'toggle') continue;
      if (k.type === 4) this.toggleMenu(k.action);
      else if (k.type === 6) this.emote(k.action - 99);
      else if (k.type === 3) this.useFaceItem(k.action);
      else if (k.type === 7) this.useItemEffect(k.action);
      else if (k.type === 8) this.runMacro(k.action);
      else if (k.type === 2) this.useItemById(k.action);
    }
  }

  /**
   * A skill macro's key: its skills are cast one after another, each once the one before has finished
   * (updatePlayer takes them from macroQueue); with SHOUT on, its name is said in the chat first.
   */
  runMacro(i) {
    const m = this.macros?.[i];
    const ids = (m?.skills || []).filter((id) => id && this.skills?.level(id));
    if (!ids.length || this.macroQueue?.length || this.dead) return;
    this.macroQueue = ids;
    if (m.shout && m.name) this.net?.chat(m.name);
  }

  /** Skill keys held down (repeat like the real client while held). */
  heldSkill() {
    for (const code of new Set([...this.input.held(), ...this.input.pressed])) {
      const k = this.bindingOf(code);
      if (k?.type === 1) { this.skillKeyPressed = this.input.hit(code); return k.action; }
    }
    return 0;
  }

  toggleMenu(m) {
    if (!this.hud) return;
    const chatKey = CHAT_KEYS[m];
    if (chatKey) { if (chatKey === 'toggle') this.statusBar?.toggleChat(); else this.statusBar?.openChat(chatKey); return; }
    if (settings.mobileUi && this.mobileHud?.sheet(m)) return;   // MOBILE UI: its sheets for these windows (Messenger: its panel over the window)
    if (m === MENU.ITEMS) this.windows.toggle('inventory');
    else if (m === MENU.EQUIP) this.windows.toggle('equip');
    else if (m === MENU.STATS) this.windows.toggle('stat');
    else if (m === MENU.SKILLS) this.toggleSkills();
    else if (m === MENU.QUESTS) this.toggleQuests();
    else if (m === MENU.MINIMAP) {
      // the window stays: the key cycles Max -> Min bar -> MinMap -> Max
      const w = this.windows.wins.minimap;
      if (!this.windows.order.includes(w)) this.windows.open('minimap', 'UI/MenuUp'); else w?.cycle();
    }
    // as BtMap: a notice where no world map lists this map; nothing on a fieldType 22 map
    else if (m === MENU.WORLDMAP) { if (Number(this.map?.info?.fieldType) !== 22) this.windows.wins.minimap?.openWorldMap(); }
    else if (m === MENU.KEYS) this.windows.toggle('keyconfig');
    else if (m === MENU.BUDDY) this.windows.toggle('userlist', 0);
    else if (m === MENU.PARTY) this.windows.toggle('userlist', 1);
    else if (m === MENU.GUILD) this.windows.toggle('userlist', 2);
    else if (m === MENU.MONSTERBOOK) this.windows.toggle('monsterbook');
    else if (m === MENU.MESSENGER) this.windows.toggle('messenger');
    else if (m === MENU.PARTY_SEARCH) this.windows.toggle('partysearch');
    else if (m === MENU.FAMILY) this.windows.toggle('family');
    // the ShortCut menu, as its status bar button; the quick slots shown / hidden, as their button
    else if (m === MENU.SHORTCUT) this.statusBar?.toggleMenu('ShortCut', this.statusBar.shortBtn);
    else if (m === MENU.QUICKSLOT) { const sb = this.statusBar; if (sb) sb.setQuickLevel(sb.quickLevel < 2 ? sb.quickLevel + 1 : 0); }
    // the Quest Helper, when it is open: minimised or back
    else if (m === MENU.QUEST_HELPER) { const q = this.windows.wins.questalarm; if (q && this.windows.isOpen('questalarm')) { q.state.min = !q.state.min; q.save(); } }
    else if (m === MENU.CASHSHOP) this.enterCashShop();
    else if (m === MENU.MEDAL) { if (this.quests) this.windows.toggle('medal'); }
  }

  toggleSkills() {
    if (!this.skills) return;
    this.windows.toggle('skill');
  }

  /**
   * OPEN_UI: a script opens one of your windows by its UI id (it only opens, never closes). On a fieldType 22 map
   * only the Quest window (6) opens. Ids without a window here (Ranking, GM Board, Maple Event) do nothing; 0xB is the
   * Guild BBS, 0x12 the Monster Carnival window (when none is up: on a Carnival field with its lists, elsewhere
   * empty), 0x14 the Energy Charge gauge, 0x17 the Maker, 0x1F the Medal window.
   */
  openUI(type) {
    if (!this.windows || (Number(this.map?.info?.fieldType) === 22 && type !== 6)) return;
    if (type === 0x17) { openMaker(this); return; }
    if (type === 0x12) {
      if (this.fieldMode?.openWindow) { this.fieldMode.openWindow(); return; }
      if (this.carnivalWin && this.windows.order.includes(this.carnivalWin)) return;
      const w = this.carnivalWin = new CarnivalWin(this.windows, this.carnivalSaved || {});
      this.assets.preload(w.frames()).then(() => { if (this.carnivalWin === w) this.windows.show(w, null); });
      return;
    }
    // UserInfo: an empty Character Info window, nothing sent; a later CHAR_INFO replaces it
    if (type === 10) {
      if (!this.infoWin || !this.windows.order.includes(this.infoWin)) this.infoWin = this.windows.show(new CharInfoWin(this.windows, { id: 0, name: '', level: 0, job: 0, fame: 0, guild: '', alliance: '', pets: [], wish: [] }), null);
      return;
    }
    const name = { 0: 'inventory', 1: 'equip', 2: 'stat', 3: 'skill', 5: 'keyconfig', 6: 'quest', 9: 'monsterbook', 0xb: 'guildbbs', 0x14: 'energybar', 0x16: 'partysearch', 0x1b: 'family', 0x1c: 'familytree', 0x1f: 'medal', 0x21: 'skill' }[type];
    if (!name || (name === 'skill' && !this.skills) || ((name === 'quest' || name === 'medal') && !this.quests) || this.windows.isOpen(name)) return;
    const w = this.windows.open(name);
    if (name === 'familytree') w?.load(this.player.name);
  }

  /** A skill double-clicked in the skill window: used next frame as if its key were pressed. */
  clickSkill(id) { this.pendingSkill = id; }
  /** The skill a key (or a double-click this frame) starts now. */
  pressedSkill() {
    if (this.clickedSkill) { this.skillKeyPressed = true; return this.clickedSkill; }
    return this.heldSkill();
  }
  /**
   * Seduce's pull on you (its value): 1 walk left, 2 right and jump, 3 jump, 4 down and jump, 6 left and jump, 7
   * right and jump, anything else stand; null when not seduced.
   */
  /** Down held as the movement keys read it (lying down): under Reverse that is the Up key. */
  downHeld() { return this.input.is(!this.seduceInput() && this.hasDisease(REVERSE) ? 'up' : 'down'); }

  handleClicks() {
    for (const c of this.input.clicks) {
      // a double-click on a window (or the status bar) is the window's, never the NPC behind it
      if (this.windows?.top(c.x / UI_SCALE, c.y / UI_SCALE) || this.statusBar?.contains?.(c.x / UI_SCALE, c.y / UI_SCALE)) continue;
      const [zx, zy] = this.unzoom(c.x, c.y), wx = zx + snapPx(this.cam.x), wy = zy + snapPx(this.cam.y);
      // a click on your own chalkboard puts it away
      const cr = this.player.chalk && this.player.chalkRect;
      if (cr && wx >= cr.x && wx < cr.x + cr.w && wy >= cr.y && wy < cr.y + cr.h) { this.closeChalkboard('The chalkboard has closed.'); return; }
      // the quest icon over an NPC's head opens it with one click
      for (const e of this.vfx?.questIcons.keys() || []) {
        const r = this.vfx.questIconRect(e);
        if (r && e.oid !== null && wx >= r.x && wx < r.x + r.w && wy >= r.y && wy < r.y + r.h) { this.interactNpc(e); return; }
      }
      if (c.single) continue;
      // a mini room's sign (a game's balloon, a shop's signboard, a merchant's stall) takes the double-click, as your
      // chalkboard does: the room opens (the field's double-click), never the NPC behind it
      if (this.gameSignAt(wx, wy) || this.shopSignAt(wx, wy) || this.boards?.at(wx, wy)?.merchant) continue;
      for (const e of this.map.life) {
        if (e.kind !== 'Npc' || e.oid === null) continue;
        const b = e.pickBox();
        if (b && wx >= b.left && wx < b.right && wy >= b.top && wy < b.bottom) { this.interactNpc(e); return; }
      }
    }
  }
}
