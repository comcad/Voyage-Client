import { beginPlaces, doingOf, endPlaces, lightOwn, onWindow, ownAt, pageOf, sizeOf, windowPoint } from './lookplaces.js';
import { itemIcon, itemName, itemInfo, invType } from '../../data/data.js';
import { sfx } from '../../data/audio.js';
import { nearButton } from './wzui.js';
import { settings } from '../../app/settings.js';
import { UI_W, UI_H } from '../../render/view.js';
import { drawTip, allCanvases } from './win.js';
import { wearing, dressFields } from './look.js';
import { InventoryWin } from '../player/inventory.js';
import { EquipWin } from '../player/equip.js';
import { StatWin } from '../player/stat.js';
import { SkillWin } from '../player/skill.js';
import { QuestWin } from '../player/quest.js';
import { MiniMapWin } from '../hud/minimap.js';
import { KeyConfigWin } from '../player/keyconfig.js';

/**
 * In-game windows from UI/UIWindow.img, drawn on the game canvas like the v83 client:
 * draggable by the title bar, raised on click, closed with the "X CLOSE" tab, with tooltips,
 * double-click actions and drag-and-drop (inventory slots, skills/items onto the quick slots).
 * Positions inside each window are measured from its background art (see each class).
 */
const WHEEL_STEP = 100;

const NO_DROP_WEDDING = new Set([1112803, 1112806, 1112807, 1112809, 4031481, 4031376, 4031480, 4031375, 4031373, 4031374, 3994085]);

/** Bought only with NX Prepaid: name change, world transfer, 520000x, 549xxxx, 5221001, 5222000. */
export const prepaidOnly = (id) => id === 5400000 || id === 5401000 || Math.floor(id / 10) === 520000 || Math.floor(id / 10000) === 549 || id === 5221001 || id === 5222000;

export class WindowManager {
  constructor(game, statusBar) {
    this.game = game; this.assets = game.assets; this.bar = statusBar;
    this.wins = {}; this.order = [];
    this.mouse = { x: -1, y: -1 }; this.drag = null; this.carry = null; this.tip = null;
    this.slop = 4;   // how far a press may move and still be a click: 4px for a mouse, more for a finger (see pointer)
    this.icons = new Map(); this.names = new Map(); this.infos = new Map(); this.descs = new Map(); this.lastDown = null; this.namesVersion = 0;
    this.strings = {};
    // modal dialogs take the keyboard: Enter / Escape go to them and the game's keys are held back
    addEventListener('keydown', (e) => this.keydown(e), true);
  }

  async load() {
    const a = this.assets;
    [this.W, this.B, this.CS] = await Promise.all([a.json('UI/UIWindow.img'), a.json('UI/Basic.img'), a.json('UI/CashShop.img')]);
    if (this.CS?.CashItem) a.preload(allCanvases(this.CS.CashItem));
    const make = { inventory: InventoryWin, equip: EquipWin, stat: StatWin, skill: SkillWin, quest: QuestWin, minimap: MiniMapWin, keyconfig: KeyConfigWin };
    for (const [k, C] of Object.entries(make)) this.wins[k] = new C(this);
    await a.preload([...Object.values(this.wins).flatMap((w) => w.frames()), ...allCanvases(this.B.VScr), ...allCanvases(this.B.ItemNo),
      ...allCanvases(this.W.UtilDlgEx), ...allCanvases(this.B.YesNo3), ...allCanvases(this.W.ItemProtector?.Icon), ...allCanvases(this.W.ToolTip),
      ...['BtOK', 'BtOK2', 'BtCancel', 'BtCancel2'].flatMap((k) => allCanvases(this.B[k]))]);
    Promise.all(['Mob', 'Npc', 'Map'].map((k) => a.json(`String/${k}.img`))).then(([mob, npc, map]) => { this.strings = { mob, npc, map }; this.namesVersion++; });
  }

  isOpen(name) { return this.order.includes(this.wins[name]); }
  /** Opened from a hotkey, a menu or Esc (sound): MenuUp. Opened by the game itself: silent, unless it has its own. */
  open(name, sound = null) {
    const w = this.wins[name];
    if (!w) return null;
    if (!this.order.includes(w)) { this.order.push(w); w.openedSeq = this.openSeq = (this.openSeq || 0) + 1; w.onOpen?.(); this.middle(w); this.fit(w); const s = w.openSound || sound; if (s) sfx.play(s); } else this.raise(w);
    return w;
  }
  /** A window that opens in the middle does so at the size a look gives it, too. */
  middle(w) {
    const k = sizeOf(w.lookName);
    if (k === 1 || Math.abs(w.x + w.w / 2 - UI_W / 2) > 2) return;
    w.x = Math.round(w.x - (w.w * (k - 1)) / 2); w.y = Math.max(0, Math.round(w.y - (w.h * (k - 1)) / 2));
  }
  /**
   * Brings a window into view as it opens or the screen size changes: wholly, when it fits; one too big for the
   * view keeps its corner on screen.
   */
  fit(w) {
    if (!w) return;
    const into = (v, size, view) => Math.round(size <= view ? Math.max(0, Math.min(view - size, v)) : Math.max(0, Math.min(view - 40, v)));
    const k = sizeOf(w.lookName);
    w.x = into(w.x, w.w * k, UI_W); w.y = into(w.y, w.h * k, UI_H);
    // MOBILE UI: a window opening under its top panels (your gauges, the buttons) goes down below them, as far as it fits
    for (const r of this.game?.mobileHud?.reserved?.() || []) {
      if (w.x < r.x + r.w && w.x + w.w > r.x && w.y < r.y + r.h && w.y + w.h > r.y) w.y = Math.max(w.y, Math.min(Math.ceil(r.y + r.h + 2), Math.max(0, UI_H - w.h)));
    }
  }
  close(w) {
    // a window may ask first (Key Setting's "Save changes?"); it closes once that is answered
    if (w.confirmClose && !w.closeOk && this.order.includes(w)) {
      if (w.asking) return;
      w.asking = true;
      w.confirmClose().then(() => { w.asking = false; w.closeOk = true; this.close(w); w.closeOk = false; });
      return;
    }
    const i = this.order.indexOf(w);
    // closing (its X, the game) makes no sound of its own: only a hotkey or menu closing it plays MenuDown
    if (i >= 0) { this.order.splice(i, 1); if (w.closeSound) sfx.play(w.closeSound); this.tip = null; w.onClose?.(); }
  }
  toggle(name, arg) {
    const w = this.wins[name];
    if (!w) return;
    if (this.isOpen(name) && !w.wantsArg?.(arg)) { if (w.closeSound === undefined) sfx.play('UI/MenuDown'); this.close(w); return; }
    this.open(name, 'UI/MenuUp');
    w.setArg?.(arg);
  }
  /** Esc: the window opened last goes, with MenuUp. False when there is none to close. */
  closeTop() {
    let top = null;
    for (const w of this.order) {
      if (w.modal || w.keepOnEscape || w === this.wins.minimap || w === this.wins.questalarm) continue;
      if (!top || (w.openedSeq || 0) > (top.openedSeq || 0)) top = w;
    }
    if (!top) return false;
    sfx.play('UI/MenuUp');
    this.close(top);
    return true;
  }
  /**
   * Tab: the newest window still open of those the client keeps a list of (Equipment, Item, Stat, Skill, Quest,
   * Medal, the user list, Character Info, Key Setting, Family and its tree, Maker, Party Search) moves on to its next
   * tab, from its last back to its first, when it has tabs (Item, Skill, Quest, Medal, the user list); for the others
   * nothing happens. No sound. False when nothing moved.
   */
  tabNext() {
    const listed = new Set(['inventory', 'equip', 'stat', 'skill', 'quest', 'keyconfig', 'medal', 'userlist', 'family', 'familytree', 'partysearch'].map((k) => this.wins[k]));
    let last = null;
    for (const w of this.order) if ((w.tabListed || listed.has(w)) && (!last || (w.openedSeq || 0) > (last.openedSeq || 0))) last = w;
    if (!last?.nextTab) return false;
    last.nextTab();
    return true;
  }
  /**
   * The window that has the keyboard (the SkillUp notice, as it opens): Enter goes to it, Esc and Tab do nothing, and
   * the game's own keys wait (the arrows still walk) until it closes or a click lands anywhere but on it.
   */
  get keyHolder() { return this.holder && this.order.includes(this.holder) && !this.modal ? this.holder : null; }
  set keyHolder(w) { this.holder = w; }
  /** A transient window (dialog, shop) on top of everything; its onOpen runs as it comes up, as open()'s does. */
  show(w, sound = 'UI/DlgNotice') {
    const fresh = !this.order.includes(w);
    this.middle(w);
    this.order.push(w); w.openedSeq = this.openSeq = (this.openSeq || 0) + 1;
    if (fresh) w.onOpen?.();
    this.fit(w);
    if (sound) sfx.play(sound);
    return w;
  }
  get modal() { for (let i = this.order.length - 1; i >= 0; i--) if (this.order[i].modal) return this.order[i]; return null; }
  keydown(e) {
    // Escape puts back an item held by a click
    if (e.key === 'Escape' && this.carry?.sticky) { e.preventDefault(); e.stopImmediatePropagation(); this.carry = null; return; }
    const holder = this.keyHolder;
    if (holder) {
      if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); if (e.key === 'Enter') holder.key?.(e); }
      return;
    }
    // (`key` is a window's own keys only when it is a function: the Quest Helper's is a name it keeps its list under)
    const last = this.order[this.order.length - 1];
    const top = this.modal || (e.key === 'Escape' && typeof last?.key === 'function' ? last : null);
    if (!top) return;
    if (this.skin?.(top) && e.target?.closest?.('.mhud')) return;   // MOBILE UI's own boxes take their keys
    const typing = e.target instanceof HTMLInputElement;
    if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (typeof top.key === 'function') top.key(e); return; }
    if (!typing && top === this.modal && top.keys?.(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }   // a dialog's own keys (arrows, Tab)
    if (!typing && this.modal) e.stopImmediatePropagation();   // no walking or attacking under a dialog
  }
  raise(w) { const i = this.order.indexOf(w); if (i >= 0 && i !== this.order.length - 1) { this.order.splice(i, 1); this.order.push(w); } }
  top(x, y) { for (let i = this.order.length - 1; i >= 0; i--) { const w = this.order[i]; if (!this.skin?.(w) && (onWindow(w.lookName, w, x, y) ?? w.contains(x, y))) return w; } return null; }
  /**
   * MOBILE UI shows some windows as its own HTML (ui/mobileskins.js sets skin(w) to say which): they stay open and do
   * all their work, but aren't drawn here nor take the pointer; a dialog among them still holds the rest back.
   */
  skin = null;

  // ---------------------------------------------------------------- shared helpers
  /** Item icon node, loaded on first use (null until ready). */
  icon(id) {
    if (!this.icons.has(id)) {
      this.icons.set(id, null);
      itemIcon(this.assets, id).then(async (n) => {
        if (n) { await this.assets.preload([n]); this.icons.set(id, n); } else (this.noIcon ??= new Set()).add(id);
        this.namesVersion++;
      });
    }
    return this.icons.get(id);
  }
  itemName(id) {
    if (!this.names.has(id)) { this.names.set(id, ''); itemName(this.assets, id).then((n) => { this.names.set(id, n); this.namesVersion++; }); }
    return this.names.get(id);
  }
  /** An item's info node (requirements, base stats, price...), null until loaded. */
  info(id) {
    if (!this.infos.has(id)) { this.infos.set(id, null); itemInfo(this.assets, id).then((n) => { this.infos.set(id, n); this.namesVersion++; }); }
    return this.infos.get(id);
  }
  /** An item's description from String.wz. */
  desc(id) {
    if (!this.descs.has(id)) {
      this.descs.set(id, '');
      const t = invType(id), pet = Math.floor(id / 10000) === 500, file = pet ? 'Pet' : { 1: 'Eqp', 2: 'Consume', 3: 'Ins', 4: 'Etc', 5: 'Cash' }[t];
      this.assets.json(`String/${file}.img`).then((s) => {
        let n = null;
        if (t === 1) { for (const cat of Object.values(s?.Eqp || {})) if (cat?.[id]) n = cat[id]; } else n = t === 4 ? s?.Etc?.[id] : s?.[id];
        this.descs.set(id, n?.desc || ''); this.namesVersion++;
      });
    }
    return this.descs.get(id);
  }
  image(n) { return n ? this.assets.image(n) : null; }
  /** Item / skill icon in the 32x32 box at (x, y), placed by its origin like the client; a cash item gets its coin. */
  drawIcon(ctx, node, x, y, id = 0) {
    const im = this.image(node);
    if (!im) { if (!node && id && this.noIcon?.has(id)) this.drawNoIcon(ctx, x, y); return; }
    const o = node.origin || [0, 32];
    ctx.drawImage(im, x - o[0], y + 32 - o[1]);
    if (id) this.drawCashMark(ctx, id, x + 32, y + 32);
  }
  /**
   * An item the game has no data for (a custom item taken back out of the game): a plain box with a question mark in
   * its icon's place, so it can still be seen, carried and dropped.
   */
  drawNoIcon(ctx, x, y) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(x + 3, y + 3, 26, 26);
    ctx.strokeStyle = '#8c8c8c'; ctx.lineWidth = 1; ctx.strokeRect(x + 3.5, y + 3.5, 25, 25);
    ctx.fillStyle = '#707070'; ctx.font = 'bold 17px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('?', x + 16, y + 17);
    ctx.restore();
  }
  isCash(id) { return Number(this.info(id)?.cash) === 1; }
  /** UIWindow.img/ItemProtector/Icon/0: the lock on a sealed item's icon, hung from its bottom-right corner like the coin. */
  drawLockMark(ctx, it, x, y) {
    const n = it?.flag & 1 && this.W.ItemProtector?.Icon?.[0], im = n && this.image(n);
    if (!im) return;
    const o = n.origin || [im.width, im.height];
    ctx.drawImage(im, x + 32 - o[0], y + 32 - o[1]);
  }
  /**
   * CashShop.img/CashItem/0: the gold coin on a cash item's icon, hung from the icon's bottom-right corner;
   * PrepaidCashItem/0 instead on an item bought only with NX Prepaid (placed the same way).
   */
  drawCashMark(ctx, id, x, y, scale = 1) {
    const n = (prepaidOnly(id) ? this.CS?.PrepaidCashItem : this.CS?.CashItem)?.[0], im = n && this.isCash(id) && this.image(n);
    if (!im) return;
    const o = n.origin || [im.width, im.height];
    ctx.drawImage(im, Math.round(x - o[0] * scale), Math.round(y - o[1] * scale), im.width * scale, im.height * scale);
  }

  /** Basic.img/ItemNo digits: item counts on icons. */
  count(ctx, n, x, y) {
    let cx = x;
    for (const ch of String(n)) { const im = this.image(this.B.ItemNo[ch]); if (im) { ctx.drawImage(im, cx, y); cx += im.width; } }
  }

  /** Anything picked up makes the drag sound; an item put down in a window, the drop sound (not a key binding). */
  startCarry(payload, node) { this.carry = { ...payload, node }; sfx.play('UI/DragStart'); }
  /**
   * Put down what is being carried at (x, y): on the window there, on the quick slots, or outside
   * (the source decides - an item is dropped on the field). Returns whether a window took the event.
   */
  placeCarry(x, y) {
    const c = this.carry, w = this.top(x, y);
    this.carry = null;
    if (w) {
      ({ x, y } = windowPoint(w.lookName, w, x, y));
      w.drop?.(x - w.x, y - w.y, c);
      // an item put down in the inventory or on the equipment window makes the drop sound
      if (c.kind === 'item' && (w === this.wins.inventory || w === this.wins.equip)) sfx.play('UI/DragEnd');
    }
    else if (this.bar.contains?.(x, y)) this.bar.dropOnQuickSlot?.(x, y, c);
    else c.source?.dropOutside?.(c, x, y);
    return !!w;
  }

  // ---------------------------------------------------------------- input (canvas coordinates)
  pointer(type, x, y, dy = 0) {
    this.mouse = this.at = { x, y };   // (mouse: as the window under it has it, where a look moved things; at: on the screen)
    if (type === 'down' && this.holder && this.top(x, y) !== this.holder) this.holder = null;   // a click elsewhere takes the keyboard back
    if (this.drag) {
      const d = this.drag;
      d.win.x = Math.round(Math.max(-d.win.w * sizeOf(d.win.lookName) + 40, Math.min(UI_W - 40, x - d.dx)));
      d.win.y = Math.round(Math.max(Math.min(0, UI_H - d.win.h), Math.min(UI_H - 40, y - d.dy)));   // a window taller than the screen goes up to its bottom
      if (type === 'up') { this.drag = null; d.win.dragged?.(); }
      return true;
    }
    const modal = this.modal;
    let w = this.top(x, y);
    // a dialog takes every click while it is open, but for a notice of death lying over it
    if (modal && w !== modal && !(w?.overDialogs && this.order.indexOf(w) > this.order.indexOf(modal))) w = null;
    // (a look may have moved what is under the mouse: from here on x and y are where the window has it)
    const sx = x, sy = y, p = w ? windowPoint(w.lookName, w, x, y, type !== 'down' && !!this.pressed) : null;
    if (p) { x = p.x; y = p.y; this.mouse = { x, y }; }
    if (type !== 'move' && type !== 'wheel') this.pressed = type === 'down';
    for (const o of this.order) for (const b of o.buttons) b.hover = false;
    // (one of a look's own that does something when it is pressed: it comes before what the window has there)
    const own = w && !this.carry ? ownAt(w.lookName, w, sx, sy) : null;
    // (on a page of a look's own there is nothing of the window's but its close button)
    const shut = w && pageOf(w) > 0 && !(w.closeBtn?.visible && w.closeBtn.hit(x - w.x, y - w.y));
    if ((p?.dead || shut) && !own) { this.hovered = null; this.tip = null; if (type === 'down' && !this.carry) { this.raise(w); if ((sy - w.y) / sizeOf(w.lookName) < (w.dragH ?? 20) && !w.fixed) this.drag = { win: w, dx: sx - w.x, dy: sy - w.y }; return true; } if (type === 'down') { this.placeCarry(sx, sy); return true; } if (type === 'up') for (const o of this.order) if (typeof o.up === 'function') o.up(); if (type === 'move' || shut) return true; }
    if (type === 'down') this.ownDown = own;
    if (own || this.ownLit) { lightOwn(own, !!own && this.ownDown?.id === own.id); if (own && own.id !== this.ownLit) sfx.play('UI/BtMouseOver'); this.ownLit = own?.id; }
    if (own && type !== 'wheel') {
      this.hovered = null; this.tip = null;
      if (type === 'down') this.raise(w);
      // (a tab opens as it is pressed, as the game's do; a button as it is let go)
      const tab = /^(tab|page)-/.test(own.does), press = tab ? type === 'down' : type === 'up' && this.ownDown?.id === own.id;
      if (type === 'up') { this.ownDown = null; for (const b of w.buttons) b.down = false; }
      if (press) this.bar.doOwn(own, { x: sx, y: sy });
      return true;
    }
    let over = null;
    if (w) {
      // (MOBILE UI: a tap just off a button's art still takes the nearest one)
      over = w.buttons.find((b) => b.visible && b.hit(x - w.x, y - w.y)) || (settings.mobileUi ? nearButton(w.buttons, x - w.x, y - w.y) : null) || null;
      if (over) over.hover = true;
      if (over && over !== this.hovered && over.enabled && !over.down) sfx.play('UI/BtMouseOver');   // not a disabled or held one
    }
    this.hovered = over;
    // the wheel slides rows under a still cursor: keep the tooltip down until the mouse itself moves,
    // or it would pop from item to item (a flicker) as the list scrolls
    if (type === 'wheel') this.tipHeld = true;
    else if (type === 'move' && (x !== this.tipAt?.x || y !== this.tipAt?.y)) this.tipHeld = false;
    this.tipAt = { x, y };
    this.tip = this.carry || this.tipHeld ? null : w ? (over ? over.tip?.() ?? null : w.tooltip?.(x - w.x, y - w.y)) : this.bar?.quickTip?.(x, y) ?? this.game?.buffTip?.(x, y) ?? this.game?.kiteTip?.(x, y) ?? null;
    if (w) w.move?.(x - w.x, y - w.y);

    if (type === 'down') {
      // menus close on any click outside them
      for (const o of [...this.order]) if (o.transient && o !== w) this.close(o);
      // anything held by a click goes where the next click is (a quick second click on it is a double-click)
      const held = this.carry?.sticky ? this.carry : null, quick = held && performance.now() - held.at < 350 && Math.abs(held.x - sx) < this.slop && Math.abs(held.y - sy) < this.slop;
      if (held && !quick) { this.lastDown = null; if (!modal || w === modal) this.placeCarry(sx, sy); return true; }
      if (!w) return !!modal;
      this.raise(w);
      const lx = x - w.x, ly = y - w.y;
      for (const b of w.buttons) b.down = b === over;
      // pulled up past the top, a window is dragged by the top of what is still on screen
      if (!over && ly - Math.max(0, -w.y) < (w.dragH ?? 20) && !w.fixed) { this.drag = { win: w, dx: sx - w.x, dy: sy - w.y }; return true; }
      const now = performance.now(), last = this.lastDown;
      this.lastDown = { w, x, y, t: now };
      if (last && last.w === w && now - last.t < 350 && Math.abs(last.x - x) < this.slop && Math.abs(last.y - y) < this.slop) {
        this.lastDown = null; this.carry = null; w.dblclick?.(lx, ly); return true;
      }
      if (!over) {
        w.down?.(lx, ly);
        if (this.carry) Object.assign(this.carry, { source: w, x: sx, y: sy, at: now });
      }
      return true;
    }
    if (type === 'up') {
      for (const o of this.order) if (typeof o.up === 'function') o.up();   // the mouse-up hook (sliders, drags)
      if (this.carry) {
        const c = this.carry;
        if (c.sticky) return !!w;
        // released where it was picked up: a click, not a drag - keep holding it until the next click
        if (Math.abs(c.x - sx) < this.slop && Math.abs(c.y - sy) < this.slop) { c.sticky = true; return true; }
        return this.placeCarry(sx, sy);
      }
      if (!w) return false;
      const target = w.buttons.find((b) => b.down && b === over);
      for (const b of w.buttons) b.down = false;
      const instead = target && doingOf(w.lookName, w, target);   // (a look may have it do something else)
      if (instead) this.bar.doOwn(instead, { x: sx, y: sy }); else if (target?.enabled) target.onClick();
      return true;
    }
    if (type === 'wheel') {
      if (!w) return !!modal;
      // one row per WHEEL_STEP of scroll: a row per mouse notch (~100), a trackpad glides through several
      if (this.wheelWin !== w) { this.wheelWin = w; this.wheelAcc = 0; }
      this.wheelAcc += dy;
      while (Math.abs(this.wheelAcc) >= WHEEL_STEP) {
        const s = Math.sign(this.wheelAcc);
        this.wheelAcc -= s * WHEEL_STEP;
        w.wheel?.(s);
      }
      return true;
    }
    return !!w || !!modal;
  }

  update(dt) { for (const w of this.order) { for (const b of w.buttons) b.update(dt * 1000); w.tick?.(dt * 1000); } }

  draw(ctx) {
    for (const w of this.order) {
      if (this.skin?.(w)) continue;   // shown by MOBILE UI instead
      wearing(w.lookName);
      beginPlaces(w.lookName, ctx, w);
      try { w.draw(ctx); endPlaces(); } catch (e) {
        endPlaces();
        // a window that throws mid-draw would leave saves / clips open and blank everything after it:
        // report it once, put the canvas back and go on with the rest
        if (!w.drawFailed) { w.drawFailed = true; console.error(`${w.constructor.name} failed to draw`, e); }
        for (let i = 0; i < 32; i++) ctx.restore();   // surplus restores are no-ops; this unwinds whatever it left open
        this.game.fitBacking?.();
      }
    }
    wearing(null);
    // text boxes sit over the canvas: under a question box they hide, let clicks through and let go of the keyboard
    const modal = this.modal, top = modal ? this.order.indexOf(modal) : -1;
    this.order.forEach((w, i) => {
      const covered = i < top || pageOf(w) > 0;
      dressFields(w.lookName, w.textFields?.() || []);
      for (const f of w.textFields?.() || []) {
        f.el.style.opacity = covered ? '0' : ''; f.el.style.pointerEvents = covered ? 'none' : '';
        if (covered && document.activeElement === f.el) f.el.blur();
      }
    });
    if (this.carry?.node || (this.carry?.id && this.noIcon?.has(this.carry.id))) {
      ctx.globalAlpha = this.carry.alpha ?? 0.7; this.drawIcon(ctx, this.carry.node, this.at.x - 16, this.at.y - 16, this.carry.node ? 0 : this.carry.id); ctx.globalAlpha = 1;
    }
    wearing('Tip');
    beginPlaces('Tip', ctx, null);
    const ty = this.tip?.above ? { bottom: this.tip.above } : null;
    if (this.tip?.item) this.drawItemTip?.(ctx, this, this.tip.item, this.at.x + 14, ty ?? this.at.y + 18);
    else if (this.tip?.skill) this.drawSkillTip?.(ctx, this, this.tip.skill, this.at.x, ty ?? this.at.y + 20, !!this.tip.noLevels);
    else if (this.tip?.draw) this.tip.draw(ctx, this.at.x + 14, this.at.y + 18);   // a tooltip that draws itself
    else if (this.tip) drawTip(ctx, this.tip, this.at.x + 14, this.at.y + 18);
    endPlaces();
    wearing(null);
    this.game.gamePad?.draw(ctx);
  }
}

