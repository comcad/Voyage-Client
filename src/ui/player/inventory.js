/**
 * The Item window (UIWindow.img/Item): the five tabs, mesos, dragging, sorting and gathering.
 */
import { isCanvas } from '../../data/assets.js';
import { sfx } from '../../data/audio.js';
import { bagOf, wearHits } from '../../combat/hit-numbers.js';
import { drawTabStrip, tabAt, Win, lineTip, allCanvases } from '../kit/win.js';

// ==================================================================== Item inventory
/**
 * Item.img backgrnd 175x289 (small) or FullBackgrnd 603x289 (full, every slot at once): tab strip at y 23, slots 32x32
 * every 36px across from x 8 and every 34px down from y 50 (full: four blocks of 4 x 6, each 149px on), mesos box
 * with BtCoin at its left. BtFull / BtSmall switch between them; the choice is kept per character.
 */
const FULL_W = 603, SMALL_W = 175;
/** BtCashshop's Cash Shop item, by tab: the slot expansion for Equip, Use and Etc. */
const SLOT_ITEM_SN = { 1: 50200093, 2: 50200094, 4: 50200095 };

export class InventoryWin extends Win {
  constructor(mgr) {
    const W = mgr.W.Item;
    super(mgr, W.backgrnd, 600, 90);
    this.W = W; this.tab = 2; this.first = 0; this.full = false;
    this.button(W.BtCoin, 7, 266, () => this.dropMesos());
    // buttons sit by their top-left corner; each tab shows Gather until it has been gathered, then Sort until sorted
    const at = (n, x, y) => [x + (n?.normal?.[0]?.origin?.[0] || 0), y + (n?.normal?.[0]?.origin?.[1] || 0)];
    this.place = (b, n, x, y) => { [b.x, b.y] = at(n, x, y); };
    this.sortModes = [0, 0, 0, 0, 0, 0];
    this.gatherBtn = this.button(W.BtGather, 0, 0, () => this.g.gatherItems(this.tab));
    this.sortBtn = this.button(W.BtSort, 0, 0, () => this.g.sortItems(this.tab));
    this.fullBtn = this.button(W.BtFull, 0, 0, () => this.setFull(true));
    this.smallBtn = this.button(W.BtSmall, 0, 0, () => this.setFull(false));
    this.shopBtn = this.button(W.BtCashshop, 0, 0, () => this.toCashShop());
    this.gatherBtn.tip = () => lineTip('Slot Merger'); this.sortBtn.tip = () => lineTip('Item Sort');
    this.fullBtn.tip = () => lineTip('Expand Inventory'); this.smallBtn.tip = () => lineTip('Collapse Inventory');
    this.shopBtn.tip = () => lineTip('You can expand the Inventory slot with cash items.');
    this.newT = 0;
    this.layout();
  }
  /** Which of the two it is, for a look that has them differently (kit/lookrules.js). */
  get tabsFrom() { return 1; }
  get lookPart() { return this.full ? 'full' : 'small'; }
  onOpen() {
    let full = false;
    try { full = localStorage.getItem(`inventoryExpanded:${this.g.stats?.name}`) === '1'; } catch { /* storage blocked */ }
    if (full !== this.full) { this.full = full; this.layout(); }
  }
  tick(ms) { this.newT += ms; }
  /** The window shuts: the new-item mark goes with it. */
  onClose() { this.g.newItem = null; }
  setFull(full) {
    this.full = full;
    try { localStorage.setItem(`inventoryExpanded:${this.g.stats?.name}`, full ? '1' : '0'); } catch { /* storage blocked */ }
    this.layout();
    this.mgr.fit(this);
  }
  layout() {
    const W = this.W, full = this.full;
    this.bg = full ? W.FullBackgrnd : W.backgrnd; this.w = this.bg?._w || (full ? FULL_W : SMALL_W); this.h = this.bg?._h || 289;
    const right = this.w - 20;
    if (full) this.first = 0;
    this.place(this.fullBtn, W.BtFull, right - 30, 6); this.place(this.smallBtn, W.BtSmall, right - 30, 6);
    this.place(this.gatherBtn, W.BtGather, right - 15, 6); this.place(this.sortBtn, W.BtSort, right - 15, 6);
    this.place(this.shopBtn, W.BtCashshop, 495, 266);
    this.fullBtn.visible = !full; this.smallBtn.visible = full; this.shopBtn.visible = full;
    this.showSortButton();
  }
  /** GATHER_ITEM_RESULT (mode 1: Sort next) / SORT_ITEM_RESULT (mode 0: Gather next) for an inventory. */
  setSortMode(inv, mode) { this.sortModes[inv] = mode; this.showSortButton(); }
  showSortButton() {
    const sort = this.sortModes[this.tab] === 1;
    this.gatherBtn.visible = !sort; this.sortBtn.visible = sort;
  }
  /** BtCashshop: off for Set-up and Cash, and once a tab has its 96 slots; takes you to the tab's slot expansion. */
  toCashShop() {
    this.g.csPreselect = SLOT_ITEM_SN[this.tab] || 0;
    this.g.enterCashShop();
  }
  /** The coin button: drop 10 ~ 50,000 mesos (at most what you have); one request at a time, 200ms apart. */
  async dropMesos() {
    if (!this.g.handsFree(false)) return;
    if (this.g.admin & 0x80) { this.mgr.notice("The Admin account can't throw away the money."); return; }
    const max = Math.min(50000, this.g.meso || 0);
    const v = await this.mgr.askNumber('How many will you drop? (A portion of the amount may be lost if picked up by another user.)', 10, 10, max);
    if (!(v >= 10) || !this.g.canExclusive(200)) return;
    // a map that forbids dropping refuses mesos too, as they go (the server would take them and leave nothing)
    if ((this.g.map?.info?.fieldLimit || 0) & 0x400000) { this.g.notice('You cannot drop the item here.'); return; }
    this.g.net?.dropMeso(v);
    this.g.lockExclusive();
  }
  frames() {
    const W = this.W;
    return [...super.frames(), W.FullBackgrnd, W.activeIcon, W.disabled, ...allCanvases(W.Tab.enabled), ...allCanvases(W.Tab.disabled), ...allCanvases(W.New)].filter(isCanvas);
  }
  wantsArg(tab) { return tab !== undefined && tab !== this.tab; }
  setArg(tab) { if (tab !== undefined && tab !== this.tab) this.setTab(tab); }
  setTab(tab) { this.tab = tab; this.first = 0; this.showSortButton(); }
  /** Tab: Equip, Use, Set-up, Etc, Cash, then Equip again. */
  nextTab() { this.setTab((this.tab % 5) + 1); }
  get limit() { return this.g.inventory?.limits?.[this.tab] || 24; }
  get rows() { return Math.ceil(this.limit / 4); }
  /** A slot's 32x32 cell (top-left), or null when it isn't on show. */
  cell(slot) {
    let i = slot - 1 - this.first * 4;
    if (i < 0 || (!this.full && (i >= 24 || slot > this.limit)) || (this.full && i >= 96)) return null;
    let row = Math.floor(i / 4), col = i % 4, x = 0;
    if (this.full && row > 5) { const b = Math.floor(row / 6); row %= 6; col += 4 * b; x = 5 * b; }
    return { x: x + 36 * col + 8, y: 50 + 34 * row };
  }
  /** The slot under (lx, ly); in the full view also the locked cells past the tab's size (empty). */
  slotAt(lx, ly) {
    const last = this.full ? 96 : Math.min(this.first * 4 + 24, this.limit);
    for (let s = this.first * 4 + 1; s <= last; s++) {
      const c = this.cell(s);
      if (c && lx >= c.x && lx < c.x + 32 && ly >= c.y && ly < c.y + 32) return s;
    }
    return 0;
  }
  body(ctx) {
    const g = this.g, m = this.mgr;
    this.shopBtn.enabled = [1, 2, 4].includes(this.tab) && this.limit < 96;
    this.tabRects = drawTabStrip(ctx, m, this.W.Tab, 5, this.tab - 1, 170);
    const items = bagOf(g, this.tab);
    for (let slot = 1; slot <= (this.full ? 96 : this.limit); slot++) {
      const c = this.cell(slot);
      if (!c) continue;
      if (slot > this.limit) { const d = m.image(this.W.disabled); if (d) ctx.drawImage(d, c.x, c.y); continue; }
      const it = items[slot];
      if (!it || (m.carry?.slot === slot && m.carry.tab === this.tab)) continue;
      m.drawIcon(ctx, m.icon(it.id), c.x, c.y, it.id);
      m.drawLockMark(ctx, it, c.x, c.y);
      // Use, Set-up and Etc items show their count even at 1; Cash ones only when stacked
      if (this.tab !== 1 && (it.quantity > 1 || (this.tab !== 5 && it.quantity >= 1))) m.count(ctx, it.quantity, c.x, c.y + 20);
    }
    // the star, arrow or bullet the next shot throws
    const ammo = this.tab === 2 && g.ammoSlot?.(), ac = ammo && this.cell(ammo), active = ac && m.image(this.W.activeIcon);
    if (active) ctx.drawImage(active, ac.x - 2, ac.y - 2);
    if (!this.full) this.scrollbar(ctx, 156, 51, 201, this.first, this.rows, 6);
    this.text(ctx, (g.meso || 0).toLocaleString('en-US'), 135, 268, { align: 'right' });
    this.drawNew(ctx);
  }
  /**
   * The item last gained: its tab flashes (New/Tab1 over the open tab, New/Tab0 over another, with the tab's label kept
   * on top) and its slot blinks (New/inventory) while that tab is open.
   */
  drawNew(ctx) {
    const n = this.g.newItem, m = this.mgr;
    if (!n) return;
    const t = Math.floor(n.id / 1000000), selected = t === this.tab, c = selected ? this.cell(n.pos) : null;
    // the slot it was in no longer holds it
    if (c && bagOf(this.g, t)[n.pos]?.id !== n.id) { this.g.newItem = null; return; }
    const frame = (node) => { const fs = Object.keys(node || {}).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b); return fs.length ? node[fs[Math.floor(this.newT / 100) % fs.length]] : null; };
    const flash = m.image(frame(this.W.New?.[selected ? 'Tab1' : 'Tab0']));
    if (flash) ctx.drawImage(flash, 34 * t - 31, selected ? 23 : 24);
    const label = m.image(this.W.Tab.disabled?.[t - 1]);
    if (label) ctx.drawImage(label, 34 * t - 25, t === 1 || t === 3 ? 27 : 28);
    const mark = c && frame(this.W.New?.inventory), mi = mark && m.image(mark);
    if (mi) ctx.drawImage(mi, c.x - 1 - (mark.origin?.[0] || 0), c.y - 1 - (mark.origin?.[1] || 0));
  }
  down(lx, ly) {
    const hit = tabAt(this.tabRects, lx, ly);
    if (hit >= 0) { if (this.tab !== hit + 1) { this.setTab(hit + 1); sfx.play('UI/Tab'); } return; }
    const s = this.full ? null : this.scrollClick(lx, ly, 156, 51, 201, this.first, this.rows, 6);
    if (s !== null) { this.first = s; return; }
    const slot = this.slotAt(lx, ly), it = slot && bagOf(this.g, this.tab)[slot];
    if (it) this.mgr.startCarry({ kind: 'item', tab: this.tab, slot, id: it.id }, this.mgr.icon(it.id));
  }
  dblclick(lx, ly) {
    const slot = this.slotAt(lx, ly), it = slot && bagOf(this.g, this.tab)[slot];
    if (it) this.g.useInventoryItem(this.tab, slot, it);
  }
  // ---- with a controller (input/pad/gamepad.js): the slots
  padSpots() {
    const items = bagOf(this.g, this.tab), out = [], does = { 1: 'Equip', 2: 'Use', 3: 'Use', 5: 'Use' }[this.tab];
    for (let slot = this.first * 4 + 1; slot <= this.limit; slot++) {
      const c = this.cell(slot), it = items[slot];
      if (!c) break;
      out.push({ key: `s${slot}`, x: c.x, y: c.y, w: 32, h: 32, list: true, act: () => { if (it) this.g.useInventoryItem(this.tab, slot, it); },
        ...(it && { drop: () => this.g.dropItem(this.tab, slot), grab: () => this.mgr.startCarry({ kind: 'item', tab: this.tab, slot, id: it.id }, this.mgr.icon(it.id)),
          ...(this.tab === 2 && { put: { type: 2, action: it.id } }),
          hints: [...(does ? [[0, does]] : []), [3, 'Drop'], [2, 'Move'], ...(this.tab === 2 ? [[10, 'Put on a button']] : [])] }) });
    }
    return out;
  }
  padMove(way, key) {
    if (this.full || key?.[0] !== 's') return null;
    const s = Number(key.slice(1)) + { up: -4, down: 4 }[way];
    if (!(s >= 1 && s <= this.limit)) return null;
    while (s <= this.first * 4) this.first--;
    while (s > this.first * 4 + 24) this.first++;
    return `s${s}`;
  }
  padTab(d) { this.setTab(((this.tab - 1 + d + 5) % 5) + 1); }
  drop(lx, ly, c) {
    // a shop row the owner dragged here: taken back when this shows its tab (not when dead), otherwise its tab opens
    if (c.kind === 'shoprow') {
      if (this.g.dead) { this.mgr.notice("You can't do it once you're dead."); return; }
      if (this.tab !== c.tab) { this.setTab(c.tab); return; }
      this.g.playerShop?.takeBack(c.idx);
      return;
    }
    // hit numbers dragged off the Equipment window: taken off, and shown here again
    if (c.kind === 'hits') { const it = this.g.inventory?.[5]?.[c.slot]; if (it) { sfx.play('UI/DragEnd'); wearHits(this.g, c.slot, it, false); } return; }
    if (c.kind !== 'item') return;
    const to = this.slotAt(lx, ly) <= this.limit ? this.slotAt(lx, ly) : 0;
    // something you wear: into the cell it was dropped on; over another tab, the Equip tab opens with it still in hand
    if (c.tab === 'equip') {
      if (this.tab !== 1) { this.setTab(1); this.mgr.carry = c; return; }
      this.g.unequip(c.slot, to || 0);
      return;
    }
    if (c.tab === this.tab && to && to !== c.slot) this.g.moveSlot(this.tab, c.slot, to);
  }
  /** Dragged onto the field: dropped, after the client's checks and questions (see Game.dropItem). */
  dropOutside(c) { if (c.kind === 'item' && typeof c.tab === 'number') this.g.dropItem(c.tab, c.slot); }
  wheel(dy) { if (!this.full) this.first = Math.max(0, Math.min(this.rows - 6, this.first + Math.sign(dy))); }
  tooltip(lx, ly) {
    const slot = this.slotAt(lx, ly), it = slot && bagOf(this.g, this.tab)[slot];
    return it ? { item: it } : null;
  }
}
