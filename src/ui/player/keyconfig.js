/**
 * Key Setting (UIWindow.img/KeyConfig): binding skills, items and functions to keys, and the quick slots.
 */
import { ControlTabs } from './keyconfig-tabs.js';
import { cloneControls, saveControls } from '../../input/controls.js';
import { itemKeyType } from '../../data/data.js';
import { sfx } from '../../data/audio.js';
import { UI_W, UI_H } from '../../render/view.js';
import { CODE_TO_SC, DEFAULT_QUICKSLOTS, DEFAULT_QUICKSLOTS2, DEFAULT_QUICKSLOTS3, saveQuickKeys2 } from '../../input/keymap.js';
import { Win, allCanvases } from '../kit/win.js';

// ==================================================================== Key config
/**
 * KeyConfig backgrnd 629x373 (origin at its centre, so it opens centred). Each bindable key is a 32x32
 * box at its spot below, holding the bound icon, with the key's KeyConfig/key label at +4,+4 (Shift +2,
 * Space +0) on top. The reserved pink keys (Esc, Tab, Screen Shot), '/' and the unlabelled keys cannot be
 * bound. The right Shift, Ctrl and Alt (54, 89, 90) show and take their left key's binding.
 * The palette below is 3 rows of 18 cells at (9 + 34c, 267 + 34r); each function keeps its own cell
 * (menus 0-27, then actions 50-54, then faces 100-106), empty while the function is on a key.
 */
const KEYCAPS = {
  59: [82, 27], 60: [116, 27], 61: [150, 27], 62: [184, 27], 63: [226, 27], 64: [260, 27], 65: [294, 27], 66: [328, 27],
  67: [370, 27], 68: [404, 27], 87: [438, 27], 88: [472, 27],
  41: [14, 66], 2: [48, 66], 3: [82, 66], 4: [116, 66], 5: [150, 66], 6: [184, 66], 7: [218, 66], 8: [252, 66], 9: [286, 66],
  10: [320, 66], 11: [354, 66], 12: [388, 66], 13: [422, 66], 82: [514, 66], 71: [548, 66], 73: [582, 66],
  16: [64, 99], 17: [98, 99], 18: [132, 99], 19: [166, 99], 20: [200, 99], 21: [234, 99], 22: [268, 99], 23: [302, 99],
  24: [336, 99], 25: [370, 99], 26: [404, 99], 27: [438, 99], 43: [472, 99], 83: [514, 99], 79: [548, 99], 81: [582, 99],
  30: [81, 132], 31: [115, 132], 32: [149, 132], 33: [183, 132], 34: [217, 132], 35: [251, 132], 36: [285, 132], 37: [319, 132],
  38: [353, 132], 39: [387, 132], 40: [421, 132],
  42: [38, 165], 44: [98, 165], 45: [132, 165], 46: [166, 165], 47: [200, 165], 48: [234, 165], 49: [268, 165], 50: [302, 165],
  51: [336, 165], 52: [370, 165], 54: [457, 165],
  29: [22, 198], 56: [122, 198], 57: [233, 198], 90: [348, 198], 89: [461, 198],
};
const KEY_TWIN = { 54: 42, 89: 29, 90: 56 };
const keyOf = (sc) => KEY_TWIN[sc] ?? sc;
const PALETTE = { x: 9, y: 267, step: 34, cols: 18 };
export const FUNCTIONS = [...Array.from({ length: 28 }, (_, i) => [4, i]), ...[50, 51, 52, 53, 54].map((a) => [5, a]), ...[100, 101, 102, 103, 104, 105, 106].map((a) => [6, a])];
const MACRO_TIP = 'Register the frequently-used skills for a quick access with a single button.';

/**
 * Key Setting's confirmations: the notice picture with KeyConfig's OK (160, 55) and Cancel (210, 55). Resetting to
 * the defaults (0) warns on OK, and leaving without saving (2) on Cancel when the quick slots were changed, that the
 * quick slots go with it.
 */
const QUICK_CANCEL_TIP = { title: "The changes you've made to the Quick Slot will also be canceled.", lines: [] };
class KeyConfigNotice extends Win {
  constructor(mgr, n, done, quickChanged = false) {
    const W = mgr.W.KeyConfig, bg = W.notice[n];
    super(mgr, bg, (UI_W - (bg?._w || 266)) >> 1, (UI_H - (bg?._h || 85)) >> 1);
    this.buttons = []; this.modal = true; this.done = done; this.closeSound = null;
    const ok = this.button(W.BtOK, 160, 55, () => this.finish(true));
    const cancel = this.button(W.BtCancel, 210, 55, () => this.finish(false));
    if (n === 0) ok.tip = () => QUICK_CANCEL_TIP;
    if (n === 2 && quickChanged) cancel.tip = () => QUICK_CANCEL_TIP;
  }
  finish(ok) { if (this.answered) return; this.answered = true; this.mgr.close(this); this.done(ok); }
  key(e) { if (e.key === 'Enter') this.finish(true); else if (e.key === 'Escape') this.finish(false); }
}

/**
 * CHANGE QUICK SLOTS: KeyConfig/quickslotConfig/backgrnd (266x238), centred, with the quick slots' eight keys as
 * BtQuickSetting buttons from (65, 113), 35px apart, the second row at y 147. Each shows what its key is bound to
 * and its key's label (quickslotConfig/key/<scancode>) 2px in. Click a slot, or Tab to it, then press a key: one
 * without a label there is disabled, and one already on a slot is in use. Arrows move between the slots, or between
 * OK (157, 208) and CANCEL (210, 208); Tab switches between the slots and the buttons; Escape drops the selection,
 * then cancels; Enter is OK. A click in the window off the slots drops the selection.
 * Arrows beside the slots (itemSearch BtLeft / BtRight) switch to the second panel's set, kept in this browser; a key
 * can be on one slot of either set.
 */
const QS_NUMPAD = { Numpad1: 2, Numpad2: 3, Numpad3: 4, Numpad4: 5, Numpad5: 6, Numpad6: 7, Numpad7: 8, Numpad8: 9, Numpad9: 10, Numpad0: 11 };
const qsPos = (i) => [65 + (i % 4) * 35, i < 4 ? 113 : 147];
class QuickSlotConfigWin extends Win {
  constructor(mgr, sets, keymap, iconFor, done) {
    const Q = mgr.W.KeyConfig.quickslotConfig, bg = Q.backgrnd, A = mgr.W.itemSearch;
    super(mgr, bg, (UI_W - bg._w) >> 1, (UI_H - bg._h) >> 1);
    this.buttons = []; this.modal = true; this.closeSound = null;
    Object.assign(this, { Q, sets: sets.map((k) => [...k]), page: 0, keymap, iconFor, done });
    this.focus = -1; this.slot = 0; this.btn = 0;   // focus: -1 nothing, 0 a slot, 1 OK / CANCEL
    this.slots = this.quick.map((_, i) => this.button(Q.BtQuickSetting, ...qsPos(i), () => { this.focus = 0; this.slot = i; }));
    this.ok = this.button(mgr.W.KeyConfig.BtOK, 157, 208, () => this.finish(true));
    this.cancel = this.button(mgr.W.KeyConfig.BtCancel, 210, 208, () => this.finish(false));
    this.prev = this.button(A.BtLeft, 44, 139, () => { this.page--; });
    this.next = this.button(A.BtRight, 210, 139, () => { this.page++; });
  }
  /** The set on show: the server's (page 0) or another panel's, as many as the bar has. */
  get quick() { return this.sets[this.page]; }
  frames() { return [...super.frames(), ...allCanvases(this.Q.key)]; }
  finish(ok) { if (this.answered) return; this.answered = true; this.mgr.close(this); this.done(ok ? this.sets : null); }
  key(e) {
    if (e.key === 'Enter') this.finish(true);
    else if (this.focus !== -1) { this.focus = -1; this.slot = 0; this.btn = 0; }
    else this.finish(false);
  }
  keys(e) {
    const f = this.focus, i = this.slot;
    switch (e.code) {
      case 'Tab': if (f === 0) { this.focus = 1; this.btn = 0; } else { this.focus = 0; this.slot = 0; } return true;
      case 'ArrowLeft': if (f === 0 && i !== 0 && i !== 4) this.slot--; else if (f === 1) this.btn = 0; return true;
      case 'ArrowRight': if (f === 0 && i !== 3 && i !== 7) this.slot++; else if (f === 1) this.btn = 1; return true;
      case 'ArrowUp': if (f === 0 && i > 3) this.slot -= 4; return true;
      case 'ArrowDown': if (f === 0 && i < 4) this.slot += 4; return true;
    }
    if (f === 0 && !e.repeat) this.assign(QS_NUMPAD[e.code] ?? CODE_TO_SC[e.code]);
    return true;
  }
  assign(sc) {
    if (!sc || !this.Q.key?.[sc]) { this.mgr.notice('The key you just pressed is a key that has been disabled.'); return; }
    if (this.sets.some((k) => k.includes(sc))) { this.mgr.notice('This key is already being used.'); return; }
    this.quick[this.slot] = sc;
  }
  up() {
    const { x, y } = this.mgr.mouse, lx = x - this.x, ly = y - this.y;
    if (this.contains(x, y) && !(lx >= 65 && lx <= 202 && ly >= 113 && ly <= 177)) this.focus = -1;
  }
  body(ctx) {
    const m = this.mgr;
    // the chosen slot stays lit with the mouse on it
    this.slots.forEach((b, i) => { b.focused = this.focus === 0 && this.slot === i; b.forceState = b.focused ? 'keyFocused' : null; });
    this.ok.focused = this.focus === 1 && this.btn === 0; this.cancel.focused = this.focus === 1 && this.btn === 1;
    this.prev.enabled = this.page > 0; this.next.enabled = this.page < this.sets.length - 1;
    this.text(ctx, `${this.page + 1}/${this.sets.length}`, 237, 140, { color: '#fff', size: 11, align: 'center' });
    this.quick.forEach((sc, i) => {
      const [x, y] = qsPos(i), icon = this.iconFor(this.keymap?.[sc === 54 ? 42 : sc]);
      if (icon && m.image(icon)) m.drawIcon(ctx, icon, x, y); else if (icon) m.assets.preload([icon]);
      const label = m.image(this.Q.key?.[sc]);
      if (label) ctx.drawImage(label, x + 2, y + 2);
    });
  }
}

export class KeyConfigWin extends Win {
  constructor(mgr) {
    const W = mgr.W.KeyConfig;
    super(mgr, W.backgrnd, (UI_W >> 1) - 314, (UI_H >> 1) - 186);
    this.buttons = [];
    this.W = W; this.draft = {}; this.picked = null; this.bindsKeys = true;
    // Keyboard / Controller / Touch tabs on the button strip; the controller and touch layouts stay in this browser
    this.tab = 'keyboard'; this.tabs = new ControlTabs(this); this.ctlDraft = cloneControls(mgr.game.controls);
    this.button(W.BtClose, 606, 7, () => mgr.close(this));
    this.button(W.BtOK, 8, 236, () => this.save());
    this.button(mgr.B.BtCancel2, 58, 236, () => this.discard());
    this.button(W.BtDefault, 112, 236, async () => {
      if (!(await this.ask(0))) return;
      if (this.tab !== 'keyboard') { this.tabs.reset(this.tab); return; }
      this.draft = (await import('../../input/keymap.js')).defaultKeymap(); this.picked = null; this.setQuickKeys(DEFAULT_QUICKSLOTS, DEFAULT_QUICKSLOTS2, DEFAULT_QUICKSLOTS3.slice(0, 8), DEFAULT_QUICKSLOTS3.slice(8));
    });
    this.button(W.BtDelete, 177, 236, async () => {   // the art reads CLEAR ALL
      if (!(await this.ask(1))) return;
      if (this.tab !== 'keyboard') { this.tabs.clear(this.tab); return; }
      this.draft = {}; this.picked = null;
    });
    // CHANGE QUICK SLOTS: its OK puts the keys on the quick slots at once; they are kept with this window's OK
    this.button(W.BtQuickSlot, 260, 236, () => {
      const w = new QuickSlotConfigWin(mgr, [this.g.quickKeys, this.g.quickKeys2, ...(this.mgr.bar.look?.slots?.panels > 2 ? [this.g.quickKeys3.slice(0, 8), this.g.quickKeys3.slice(8)] : [])], this.draft, (b) => this.iconFor(b), (sets) => { if (sets) this.setQuickKeys(...sets); });
      mgr.assets.preload(w.frames()).then(() => mgr.show(w));
    });
  }
  frames() { return [...super.frames(), ...allCanvases(this.W.icon), ...allCanvases(this.W.key)]; }
  onOpen() {
    this.draft = Object.fromEntries(Object.entries(this.g.keymap || {}).map(([k, v]) => [k, { ...v }])); this.picked = null;
    this.ctlDraft = cloneControls(this.g.controls); this.tabs.picked = null;
    this.g.touch?.suspend(true);
    this.quickBefore = [[...this.g.quickKeys], [...this.g.quickKeys2], [...this.g.quickKeys3]];
  }
  /** Leaving without OK puts the quick slots back as well. */
  onClose() { this.g.touch?.suspend(false); if (this.quickChanged()) this.setQuickKeys(...this.quickBefore); }
  setQuickKeys(keys, keys2 = this.g.quickKeys2, keys3 = this.g.quickKeys3, keys4 = []) { this.g.quickKeys3 = [...keys3, ...keys4]; this.g.quickKeys = [...keys]; this.g.quickKeys2 = [...keys2]; this.mgr.bar.render(); }
  quickChanged() {
    const b = this.quickBefore, g = this.g;
    return !!b && (g.quickKeys.some((k, i) => k !== b[0][i]) || g.quickKeys2.some((k, i) => k !== b[1][i]) || g.quickKeys3.some((k, i) => k !== b[2][i]));
  }

  /** KeyConfig/notice/<n> (0 reset, 1 delete all, 2 save changes) with OK / Cancel: true for OK. */
  ask(n) { return new Promise((r) => this.mgr.show(new KeyConfigNotice(this.mgr, n, r, this.quickChanged()))); }
  changed() {
    const before = this.g.keymap || {}, same = (a, b) => a?.type === b?.type && a?.action === b?.action;
    return this.quickChanged() || [...new Set([...Object.keys(before), ...Object.keys(this.draft)])].some((sc) => !same(before[sc], this.draft[sc]))
      || JSON.stringify(this.ctlDraft) !== JSON.stringify(this.g.controls);
  }
  /** Closed another way than OK / Cancel with changes made: "Save changes?" (OK saves); it closes either way. */
  async confirmClose() { if (this.changed() && await this.ask(2)) this.apply(); }
  discard() { this.closeOk = true; this.mgr.close(this); this.closeOk = false; }
  save() { this.apply(); this.discard(); }
  apply() {
    const g = this.g, before = g.keymap || {}, changes = [];
    for (const sc of new Set([...Object.keys(before), ...Object.keys(this.draft)])) {
      const a = before[sc], b = this.draft[sc];
      if (a?.type === b?.type && a?.action === b?.action) continue;
      changes.push({ key: Number(sc), type: b?.type || 0, action: b?.action || 0 });
    }
    if (changes.length) g.net?.changeKeymap(changes);
    g.net?.changeQuickslots(g.quickKeys);
    if (g.stats?.name) { saveQuickKeys2(g.stats.name, g.quickKeys2); saveQuickKeys2(g.stats.name, g.quickKeys3, 3); }
    this.quickBefore = [[...g.quickKeys], [...g.quickKeys2], [...g.quickKeys3]];
    g.keymap = { ...this.draft };
    this.mgr.bar.render();
    g.controls = cloneControls(this.ctlDraft);
    saveControls(g.controls);
    g.touch?.render();
  }

  /** The picture for a binding: function icon, skill icon or item icon. */
  iconFor(b) { return this.g.bindingIcon(b); }
  /** The palette cell's function, or null when the cell is empty or that function is on a key. */
  paletteFn(i) {
    const f = FUNCTIONS[i];
    if (!f || !this.W.icon[f[1]]) return null;
    const used = this.tab === 'keyboard' ? Object.values(this.draft) : this.tabs.bound(this.tab);
    return used.some((b) => b.type === f[0] && b.action === f[1]) ? null : f;
  }
  capAt(lx, ly) {
    for (const [sc, [x, y]] of Object.entries(KEYCAPS)) if (lx >= x && lx < x + 32 && ly >= y && ly < y + 32) return keyOf(Number(sc));
    return null;
  }
  paletteAt(lx, ly) {
    const c = Math.floor((lx - PALETTE.x) / PALETTE.step), r = Math.floor((ly - PALETTE.y) / PALETTE.step);
    if (c < 0 || c >= PALETTE.cols || r < 0 || r >= 3 || (lx - PALETTE.x) % PALETTE.step >= 32 || (ly - PALETTE.y) % PALETTE.step >= 32) return -1;
    return r * PALETTE.cols + c;
  }
  body(ctx) {
    const m = this.mgr;
    this.tabs.drawTabs(ctx, this.tab);
    if (this.tab !== 'keyboard') { this.tabs.draw(ctx, this.tab); this.drawPalette(ctx); return; }
    for (const [s, [x, y]] of Object.entries(KEYCAPS)) {
      const sc = keyOf(Number(s)), b = this.draft[sc];
      if (b && m.carry?.fromSc !== sc) {
        const icon = this.iconFor(b);
        if (icon && m.image(icon)) m.drawIcon(ctx, icon, x, y); else if (icon) m.assets.preload([icon]);
        if (b.type === 2) m.count(ctx, this.g.itemCount?.(b.action) || 0, x, y + 20);
      }
      // the key's own label stays readable on top of what is bound to it
      const label = m.image(this.W.key?.[sc]);
      if (label) ctx.drawImage(label, x + (sc === 42 ? 2 : sc === 57 ? 0 : 4), y + 4);
      if (this.picked === sc) { ctx.strokeStyle = '#ff0'; ctx.strokeRect(x + 0.5, y + 0.5, 31, 31); }
    }
    this.drawPalette(ctx);
  }
  drawPalette(ctx) {
    const m = this.mgr;
    FUNCTIONS.forEach((_, i) => {
      const f = this.paletteFn(i);
      if (f) m.drawIcon(ctx, this.W.icon[f[1]], PALETTE.x + (i % PALETTE.cols) * PALETTE.step, PALETTE.y + Math.floor(i / PALETTE.cols) * PALETTE.step);
    });
  }
  move(lx, ly) { if (this.tab === 'touch') this.tabs.move(lx, ly); }
  up() { this.tabs.up(); }
  down(lx, ly) {
    const tab = this.tabs.tabAt(lx, ly);
    if (tab) { if (tab !== this.tab) { this.tab = tab; this.picked = null; this.tabs.picked = null; sfx.play('UI/Tab'); } return; }
    if (this.tab !== 'keyboard') {
      if (this.tabs.down(lx, ly, this.tab)) return;
      const f = this.paletteFn(this.paletteAt(lx, ly));
      if (f) this.mgr.startCarry({ kind: 'bind', b: { type: f[0], action: f[1] } }, this.W.icon[f[1]]);
      return;
    }
    const sc = this.capAt(lx, ly);
    if (sc !== null) {
      this.picked = sc;
      const b = this.draft[sc];
      if (b) this.mgr.startCarry({ kind: 'bind', b, fromSc: sc }, this.iconFor(b));
      return;
    }
    const f = this.paletteFn(this.paletteAt(lx, ly));
    if (f) this.mgr.startCarry({ kind: 'bind', b: { type: f[0], action: f[1] } }, this.W.icon[f[1]]);
  }
  drop(lx, ly, c) {
    const sc = this.capAt(lx, ly);
    const it = c.kind === 'item' && itemKeyType(c.tab, c.id);
    const b = c.kind === 'bind' ? c.b : c.kind === 'skill' ? { type: 1, action: c.id } : it ? { type: it, action: c.id } : null;
    if (this.tab !== 'keyboard') { this.tabs.drop(lx, ly, b, c, this.tab); return; }
    if (!b) return;
    if (sc === null) { if (c.fromSc !== undefined) delete this.draft[c.fromSc]; return; } // dropped off the keys: unbind
    if (c.fromSc !== undefined && c.fromSc !== sc) delete this.draft[c.fromSc];
    // a function, skill or item lives on one key only
    for (const [k, v] of Object.entries(this.draft)) if (v.type === b.type && v.action === b.action && Number(k) !== sc) delete this.draft[k];
    this.draft[sc] = { ...b };
    this.picked = sc;
  }
  dropOutside(c) { if (c.kind === 'bind' && c.fromSc !== undefined) delete this.draft[c.fromSc]; this.tabs.dropOutside(c); }
  tooltip(lx, ly) {
    const g = this.g;
    const sc = this.tab === 'keyboard' ? this.capAt(lx, ly) : null;
    const b = this.tab === 'keyboard' ? (sc !== null ? this.draft[sc] : null) : this.tabs.bindingAt(lx, ly, this.tab);
    if (!b) return null;
    if (b.type === 2 || b.type === 7) {
      for (const tab of [2, 3, 4, 5]) for (const it of Object.values(g.inventory?.[tab] || {})) if (it?.id === b.action) return { item: it };
      return { item: { id: b.action } };
    }
    if (b.type === 1 && g.skills) return { skill: b.action };
    if (b.type === 8) {
      const mac = g.macros?.[b.action];
      if (!mac) return null;
      return { title: mac.name || `Macro ${b.action + 1}`, lines: [MACRO_TIP, '', ...mac.skills.filter(Boolean).map((id) => g.skills?.name(id) || '')] };
    }
    return null;
  }
}
