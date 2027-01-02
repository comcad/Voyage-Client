/**
 * The Equipment window (UIWindow.img/Equip): what you wear, and your pets' equipment.
 */
import { isScroll } from '../../data/data.js';
import { sfx } from '../../data/audio.js';
import { Win } from '../kit/win.js';
import { ownTabs, petsOnPage } from '../kit/lookplaces.js';
import { beginnerOf } from '../../data/jobs.js';
import { hitSetsOf, isHitNumbers, wearHits, wornHits } from '../../combat/hit-numbers.js';

// ==================================================================== Equipment
/**
 * Equip.img backgrnd 175x304: a 5-column grid of 33px cells, columns from x 5, rows from y 35
 * (separators at x 4/37/70/103/136/169 and y 34/67/100/...). Slot cell = [column, row].
 */
const EQUIP_CELLS = {
  [-1]: [1, 0], [-49]: [0, 1], [-2]: [1, 1], [-12]: [3, 1], [-13]: [4, 1], [-3]: [2, 2], [-4]: [3, 2],
  [-9]: [0, 3], [-5]: [1, 3], [-17]: [2, 3], [-11]: [3, 3], [-10]: [4, 3],
  [-8]: [0, 4], [-6]: [1, 4], [-50]: [2, 4], [-15]: [3, 4], [-16]: [4, 4], [-7]: [2, 5],
  [-18]: [0, 6], [-19]: [1, 6], [-20]: [2, 6], [-14]: [3, 6],
};
/**
 * Equip.img pet (177x181), opened beside the window by BtPetEquipShow: a 4-column grid of 33px cells from
 * (13, 12), labelled HP POC / PET HP / MP POC / PET MP, ITEM POC / MESO MAG, ITEM IGNORE / PICK UP / POS /
 * PET EQUIP, MOVE UP / PET RING x2. BtPet1-3 below pick whose equipment it shows. PET HP / PET MP hold the
 * potions the lead pet drinks.
 */
const PET_CELL = { pouchHp: [0, 0], potionHp: [1, 0], pouchMp: [2, 0], potionMp: [3, 0], pouch: [0, 1], magnet: [1, 1],
  ignore: [0, 2], scales: [1, 2], binocular: [2, 2], acc: [3, 2], boots: [0, 3], label: [2, 3], quote: [3, 3] };
/**
 * Voyage's own cell, for hit numbers made in the editor: a free place of the grid, seen only by who has a set. A set
 * isn't worn in a slot of the game's (it stays in the Cash tab), so the cell is no slot either: slotAt() never gives it,
 * and what is done with slots can't be done with it.
 */
const HIT_CELL = [4, 0], HIT_X = 5 + HIT_CELL[0] * 33, HIT_Y = 35 + HIT_CELL[1] * 33;
/** Its label, in the small letters of the other cells' labels. */
const HIT_LABEL = ['X..X.X.XXXXX', 'X..X.X...X..', 'XXXX.X...X..', 'X..X.X...X..', 'X..X.X...X..', '', 'X..X..XX....', 'XX.X.X..X...', 'X.XX.X..X...', 'X..X.X..X...', 'X..X..XX..X.'];
/**
 * A look can have the pets on a page of the window (its second tab) in place of the panel beside it. The page is as large
 * as the window, its cells begin at its corner, and all three pets are on it: under the panel's own rows, which are of
 * the chosen pet, there is a row for each with the pet itself, PET EQUIP and the two rings.
 */
const PAGE_OWN = ['acc', 'label', 'quote'], PAGE_ROW = 4;
export class EquipWin extends Win {
  constructor(mgr) {
    super(mgr, mgr.W.Equip.backgrnd, 420, 90);
    const E = mgr.W.Equip;
    this.closePinned = true; this.closeBtn.x = this.petX - 17;
    this.petOpen = false; this.petSel = 0;
    this.petShow = this.button(E.BtPetEquipShow, this.petX - 60, (this.bg?._h || 304) - 21, () => this.togglePet());
    this.petHide = this.button(E.BtPetEquipHide, this.petX - 60, (this.bg?._h || 304) - 21, () => this.togglePet());
    this.petTabs = [E.BtPet1, E.BtPet2, E.BtPet3].map((n, k) => this.button(n, this.petX + 13 + 15 + k * 33, 148 + 13, () => { this.petSel = k; }));
    this.togglePet(false);
  }
  /** Whether the pets have a page, and then: which page is open, as any window with tabs tells of its own (kit/lookplaces.js). */
  get paged() { return petsOnPage(); }
  get tab() { return this.paged ? (this.petOpen ? 2 : 1) : undefined; }
  get tabsFrom() { return 1; }
  get tabCount() { return this.paged ? 2 : undefined; }
  get lookPart() { return this.paged ? (this.petOpen ? 'pet' : 'worn') : undefined; }
  setTab(n) { this.togglePet(n === 2); }
  /** Where the pets' cells begin: on the panel beside the window, or on the page. */
  get petLeft() { return this.paged ? 0 : this.petX; }
  /** Whether a point is among the pets' things, and whether it can be among yours. */
  onPets(lx) { return this.petOpen && lx >= this.petLeft; }
  /** Where the pet panel begins: the window's right edge (175, or a look's own width). */
  get petX() { return this.bg?._w || 175; }
  frames() { return [...super.frames(), this.mgr.W.Equip.pet]; }
  togglePet(open = !this.petOpen) {
    this.petOpen = open;
    this.w = this.petX + (open && !this.paged ? 177 : 0);
    this.petTabs.forEach((b, k) => { if (this.paged) { b.x = 13; b.y = 12 + (PAGE_ROW + k) * 33; } });   // (on the page each is the pet's own cell: its ring when it is the chosen one)
    const tabs = this.paged && ownTabs('EquipWin');   // (a look's own tabs go from page to page in place of the button)
    this.petShow.visible = !open && !tabs; this.petHide.visible = open && !tabs;
  }
  /** The pet panel's cells for the chosen pet: [slot or potion kind, column, row]. */
  petCells() {
    const S = this.g.petSlots(this.petSel);
    if (this.paged) return [...this.panelCells(S).filter(([k]) => !PAGE_OWN.some((o) => S[o] === k)),
      ...[0, 1, 2].flatMap((k) => [[`pet${k}`, 0, PAGE_ROW + k], ...PAGE_OWN.map((o, i) => [this.g.petSlots(k)[o], i + 1, PAGE_ROW + k])])];
    return this.panelCells(S);
  }
  panelCells(S) {
    return Object.entries(PET_CELL).map(([k, [c, r]]) => [k === 'pouchHp' ? -124 : k === 'pouchMp' ? -125 : k === 'potionHp' ? 'hp' : k === 'potionMp' ? 'mp' : S[k], c, r]);
  }
  slotAt(lx, ly) {
    if (this.onPets(lx)) {
      const c = Math.floor((lx - this.petLeft - 13) / 33), r = Math.floor((ly - 12) / 33);
      return this.petCells().find(([, cc, rr]) => cc === c && rr === r)?.[0] || 0;
    }
    const c = Math.floor((lx - 5) / 33), r = Math.floor((ly - 35) / 33);
    return this.shown(Number(Object.entries(EQUIP_CELLS).find(([, p]) => p[0] === c && p[1] === r)?.[0]) || 0);
  }
  /** A cell shows (and drags, takes off...) the cash item worn over its slot, 100 below it, when there is one. */
  shown(slot) {
    const cash = slot - 100;
    return slot && slot !== -14 && slot > -100 && this.g.inventory?.equipped?.[cash] ? cash : slot;
  }
  /** Whether (lx, ly) is on the cell of the hit numbers, for one who has any. */
  onHits(lx, ly) { return !(this.paged && this.petOpen) && lx >= HIT_X && lx < HIT_X + 32 && ly >= HIT_Y && ly < HIT_Y + 32 && hitSetsOf(this.g).length > 0; }
  /** The cell, made of the plain part of the ring cell under it (so it goes with a window drawn anew), and the set that is on. */
  drawHits(ctx) {
    if (!hitSetsOf(this.g).length) return;
    const m = this.mgr, bg = m.image(m.W.Equip.backgrnd), on = wornHits(this.g)?.[1];
    if (bg && this.petX === 175) for (const [from, to, h] of [[68, 0, 1], [79, 1, 10], [79, 11, 21]]) ctx.drawImage(bg, HIT_X, from, 32, h, HIT_X, HIT_Y + to, 32, h);
    // (a window drawn anew has its own words on the cell)
    ctx.fillStyle = '#7799aa';
    if (this.petX === 175) HIT_LABEL.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === 'X') ctx.fillRect(HIT_X + 2 + x, HIT_Y + 2 + y, 1, 1); });
    if (on && m.carry?.kind !== 'hits') m.drawIcon(ctx, m.icon(on.id), HIT_X, HIT_Y, on.id);
  }
  body(ctx) {
    const page = this.paged && this.petOpen;
    if (!page) this.drawHits(ctx);
    const eq = this.g.inventory?.equipped || {}, m = this.mgr;
    const cells = page ? [] : [...Object.entries(EQUIP_CELLS).map(([s, [c, r]]) => [s, 5 + c * 33, 35 + r * 33])];
    const pets = this.g.myPets().length;
    this.petTabs.forEach((b, k) => { b.visible = this.petOpen; b.enabled = k < Math.max(1, pets); b.forceState = k === this.petSel ? 'pressed' : null; });
    if (this.petOpen) {
      const panel = m.image(m.W.Equip.pet);
      if (panel) ctx.drawImage(panel, this.petLeft, 0);
      cells.push(...this.petCells().map(([s, c, r]) => [s, this.petLeft + 13 + c * 33, 12 + r * 33]));
    }
    for (const [cell, x, y] of cells) {
      if (cell === 'hp' || cell === 'mp') {
        // without the lead pet wearing its pouch the cell is red, and a potion set in it is let go (with no pet here
        // yet, as just after a map change, it is only red: the pets come back a moment later)
        const pouch = this.g.petPouch(cell);
        if (pouch !== false) { const id = this.g.petPotions?.[cell]; if (id) m.drawIcon(ctx, m.icon(id), x, y); continue; }   // (null: still being read)
        ctx.fillStyle = 'rgba(255,0,0,0.25)'; ctx.fillRect(x, y, 32, 32);
        if (pouch === false && this.g.myPets()[0]) this.g.clearPetPotion(cell);
        continue;
      }
      if (/^pet/.test(cell)) { const id = this.g.petsOf(this.g.player.id)[cell[3]]?.id; if (id) m.drawIcon(ctx, m.icon(id), x, y, id); continue; }
      const slot = this.shown(Number(cell)), it = eq[slot];
      if (!it || (m.carry?.tab === 'equip' && m.carry.slot === slot)) continue;
      m.drawIcon(ctx, m.icon(it.id), x, y, it.id);
      m.drawLockMark(ctx, it, x, y);
    }
    if (page) return;
    // cells that can't be used now are tinted red, and so is a worn item whose requirements you no longer meet
    ctx.fillStyle = 'rgba(255,0,0,0.25)';
    for (const cell of this.unusable(eq)) { const [c, r] = EQUIP_CELLS[cell]; ctx.fillRect(5 + c * 33, 35 + r * 33, 32, 32); }
    for (const [cell, [c, r]] of Object.entries(EQUIP_CELLS)) {
      const it = eq[this.shown(Number(cell))];
      if (it && this.g.canEquip?.(it.id) === false) ctx.fillRect(5 + c * 33, 35 + r * 33, 32, 32);
    }
  }
  /**
   * The shield cell under a two-handed weapon (14xxxxx) with no shield, the pants cell under an overall (the cash one
   * over it first) with no pants, and the taming mob cells without the job's Monster Rider skill.
   */
  unusable(eq) {
    const out = [], job = this.g.stats?.job || 0;
    if (eq[-11] && Math.floor(eq[-11].id / 100000) === 14 && !eq[-10]) out.push(-10);
    const top = eq[-105] || eq[-5], bottom = eq[-106] || eq[-6];
    if (top && Math.floor(top.id / 10000) === 105 && !bottom) out.push(-6);
    const group = beginnerOf(job);
    if (!(this.g.skills?.level(group * 10000 + 1004) > 0)) out.push(-18, -19, -20);
    return out;
  }
  down(lx, ly) {
    if (this.onHits(lx, ly)) { const [slot, it] = wornHits(this.g) || []; if (it) this.mgr.startCarry({ kind: 'hits', slot, id: it.id }, this.mgr.icon(it.id)); return; }
    const slot = this.slotAt(lx, ly), it = typeof slot === 'number' && slot && this.g.inventory?.equipped?.[slot];
    if (it) this.mgr.startCarry({ kind: 'item', tab: 'equip', slot, id: it.id }, this.mgr.icon(it.id));
  }
  /**
   * Double-click: taken off into the first free equip slot (not when dead; the 1902040-1902042 mounts never), with
   * the put-down sound.
   */
  dblclick(lx, ly) {
    if (this.onHits(lx, ly)) { const [slot, it] = wornHits(this.g) || []; if (it) { sfx.play('UI/DragEnd'); wearHits(this.g, slot, it, false); } return; }
    const slot = this.slotAt(lx, ly), it = typeof slot === 'number' && slot && this.g.inventory?.equipped?.[slot];
    if (!it || !this.g.handsFree(false)) return;
    if (slot === -18 && it.id >= 1902040 && it.id <= 1902042) return;
    sfx.play('UI/DragEnd');
    this.g.unequip(slot);
  }
  /** Something you wear dragged onto the field (hit numbers only stay on: they are no equip to drop): dropped as the inventory's are (see Game.dropItem). */
  // ---- with a controller (input/pad/gamepad.js): what is worn
  padSpots() {
    const out = [], worn = this.g.inventory?.equipped || {}, at = (key, x, y, more) => out.push({ key, x, y, w: 32, h: 32, list: true, ...more });
    const wear = (slot, x, y) => {
      const it = typeof slot === 'number' && worn[slot];
      if (it) at(`e${slot}`, x, y, { act: () => this.dblclick(x + 16, y + 16), drop: () => this.g.dropItem(1, slot), hints: [[0, 'Take off'], [3, 'Drop']] });
    };
    if (!(this.paged && this.petOpen)) {
      for (const [s, [c, r]] of Object.entries(EQUIP_CELLS)) wear(this.shown(Number(s)), 5 + c * 33, 35 + r * 33);
      if (wornHits(this.g)) at('hits', HIT_X, HIT_Y, { act: () => this.dblclick(HIT_X + 16, HIT_Y + 16), hints: [[0, 'Take off']] });
    }
    if (this.petOpen) for (const [s, c, r] of this.petCells()) wear(s, this.petLeft + 13 + c * 33, 12 + r * 33);
    return out;
  }
  padTab(d) { if (this.paged) this.setTab(this.petOpen ? 1 : 2); else this.togglePet(); }
  dropOutside(c) { if (c.kind === 'item' && c.tab === 'equip' && typeof c.slot === 'number') this.g.dropItem(1, c.slot); }
  drop(lx, ly, c) {
    if (c.kind !== 'item') return;
    if (this.onHits(lx, ly)) { if (c.tab === 5 && isHitNumbers(c.id)) wearHits(this.g, c.slot, this.g.inventory[5][c.slot]); return; }
    const slot = this.slotAt(lx, ly);
    if ((slot === 'hp' || slot === 'mp') && c.tab === 2) { this.g.setPetPotion(slot, c.id); return; }
    if (c.tab === 2 && isScroll(c.id)) { if (typeof slot === 'number' && slot) this.g.useScroll(c.slot, slot); return; }   // a scroll onto what you wear
    if (c.tab === 5 && Math.floor(c.id / 10000) === 550) { if (typeof slot === 'number' && slot < 0) this.g.useSandglass(c.slot, c.id, slot); return; }   // a Magical Sandglass onto what you wear
    if (c.tab === 5 && c.id === 5060000) { if (typeof slot === 'number' && slot < 0) this.g.useItemTag(c.slot, slot); return; }   // an Item Tag onto what you wear
    if (c.tab !== 1) return;
    const it = this.g.inventory[1][c.slot], cat = Math.floor((it?.id || 0) / 10000);
    if (this.onPets(lx)) { const k = [0, 1, 2].find((n) => PAGE_OWN.some((o) => this.g.petSlots(n)[o] === slot)); if (it && typeof slot === 'number' && slot) this.g.equipPetCell(c.slot, it, slot, this.paged ? k ?? this.petSel : this.petSel); return; }
    if (cat >= 180 && cat <= 183) return;   // pet equipment goes in none of your own cells
    // a ring dropped on one of the ring cells goes into that one
    const col = Math.floor((lx - 5) / 33), row = Math.floor((ly - 35) / 33);
    const cell = Number(Object.entries(EQUIP_CELLS).find(([, p]) => p[0] === col && p[1] === row)?.[0]) || 0;
    if (it && cat === 111 && [-12, -13, -15, -16].includes(cell)) this.g.equipRing(c.slot, it, cell);
    else this.g.useInventoryItem(1, c.slot, it);
  }
  tooltip(lx, ly) {
    if (this.onHits(lx, ly)) { const [, it] = wornHits(this.g) || []; return it ? { item: it } : null; }
    const slot = this.slotAt(lx, ly);
    if (slot === 'hp' || slot === 'mp') { const id = this.g.petPotions?.[slot]; return id ? { item: { id } } : null; }
    const it = slot && this.g.inventory?.equipped?.[slot];
    return it ? { item: it } : null;
  }
}
