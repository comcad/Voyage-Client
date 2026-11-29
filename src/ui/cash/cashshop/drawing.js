/**
 * Drawing the Cash Shop: the tabs, item list, prices, stickers and discounts, best items, the locker, and tooltips.
 *
 * These are CashShopWin's own methods, kept in a class of their own by subject: cashshop.js copies them onto
 * CashShopWin, so `this` in them is the Cash Shop window.
 */
import { uiText, wrapText } from '../../kit/wzui.js';
import { UI_W, UI_H } from '../../../render/view.js';
import { MAIN, WISH, SEARCH, TAB_IMG, TABS_X, TABS_Y, SUB_X, SUB_Y, LIST_X, LIST_Y, PER_PAGE, PAGE_Y, BEST_X, BEST_Y, BEST_ROW, LOCKER, ITEMS, SLOT, BACKDROP_X, BACKDROP_Y, isPetAcc, INV_SHORT, isMesoSN, priceText, clipText } from './shared.js';
import { fmt } from '../../../data/data.js';

/** The sub-category links' text: black (hover white) on the light bars, white (hover black) on the dark ones. */
const DARK_BAR = new Set([5, 6, 7, 9]);
const STICKERS = ['new', 'sale', 'hot', 'event'], STICKER_OFF = { new: 55, sale: 70, hot: 55, event: 63 };
/** A canvas node's frames, following _uol links. */
const frameAt = (node, i) => { const f = node?.[i]; return f?._uol !== undefined ? node[f._uol] : f; };
/** The frame of an animated node for now. */
function animFrame(node) {
  const n = []; for (let i = 0; node?.[i] !== undefined; i++) n.push(frameAt(node, i));
  const total = n.reduce((t, f) => t + (Number(f?.delay) || 100), 0);
  if (!total) return null;
  let t = performance.now() % total, i = 0;
  while (i < n.length - 1 && t >= (Number(n[i]?.delay) || 100)) t -= Number(n[i++]?.delay) || 100;
  return n[i];
}

/**
 * The Item Inventory's tab strip (Basic.img/Tab5, pink when chosen) at (17, 454), 156 wide, with
 * Base/Tab2's labels. Returns each tab's [x, width, y].
 */
function drawCsTabs(ctx, mgr, labels, selected) {
  const T = mgr.B.Tab5, im = (n) => mgr.image(n), rects = [], y = 454, count = 5;
  if (!T) return rects;
  const left = im(T[selected === 0 ? 'left1' : 'left0']);
  let x = 17;
  if (left) { ctx.drawImage(left, x, y); x += left.width; }
  const edges = (count - 1) * 12 + 6, width = Math.floor((156 - 6 - edges) / count);
  for (let i = 0; i < count; i++) {
    const on = i === selected, last = i === count - 1;
    const fill = im(T[on ? 'fill1' : 'fill0']);
    if (fill) ctx.drawImage(fill, x, y, width, fill.height);
    const edge = im(T[last ? (on ? 'right1' : 'right0') : `middle${on ? 1 : i + 1 === selected ? 2 : 0}`]);
    if (edge) ctx.drawImage(edge, x + width, y);
    const label = im(labels?.[on ? 'Enable' : 'Disable']?.[i]);
    if (label) ctx.drawImage(label, x + Math.trunc((width + 6) / 2) - Math.trunc(label.width / 2), y + 11 - Math.trunc(label.height / 2));
    rects.push([x - 6, width + 12, y]);
    x += width + (last ? 6 : 12);
  }
  return rects;
}

export class CsDrawing {

  // ---------------------------------------------------------------- frame
  body(ctx) {
    if (!this.ready) { this.text(ctx, 'Loading the Cash Shop...', 400, 300, { align: 'center', color: '#fff', size: 12 }); return; }
    this.drawPreview(ctx);
    this.drawTabs(ctx);
    this.drawList(ctx);
    this.drawBest(ctx);
    this.drawLocker(ctx);
    this.drawItems(ctx);
    // NX Credit, NX Prepaid, Maple Points
    [[this.cash.credit, 539, '#000'], [this.cash.prepaid, 553, '#000'], [this.cash.maplePoint, 568, '#ff2020']]
      .forEach(([v, y, color]) => uiText(ctx, fmt(v), 474, y, { color, size: 12, align: 'right' }));
  }
  /** The backdrop tabs: grey Tab4 tabs, the chosen one light; its icon is Base/Tab/Enable, the others Disable. */
  drawBackdropTabs(ctx) {
    const m = this.mgr, im = (n) => m.image(n), T = m.B.Tab4, sel = this.backdrop, y = BACKDROP_Y;
    if (!T) return;
    const put = (k, x) => { const img = im(T[k]); if (img) ctx.drawImage(img, x, y); };
    put(sel === 0 ? 'left1' : 'left0', 141);
    BACKDROP_X.forEach((x, i) => {
      const on = i === sel, fill = im(T[on ? 'fill1' : 'fill0']);
      if (fill) ctx.drawImage(fill, x, y, 25, fill.height);
      put(i === 2 ? (on ? 'right1' : 'right0') : `middle${on ? 1 : i + 1 === sel ? 2 : 0}`, x + 25);
      const icon = im(this.C.Base.Tab[on ? 'Enable' : 'Disable'][i]);
      if (icon) ctx.drawImage(icon, x, y + 27 - icon.height);
    });
  }
  drawTabs(ctx) {
    const m = this.mgr, strip = m.image(this.C.CSTab.Tab[TAB_IMG(this.tab)]);
    if (strip) ctx.drawImage(strip, TABS_X, TABS_Y);
    // the sub-category links (" |" between), or the tab's own line
    const dark = DARK_BAR.has(this.tab), mouse = { x: m.mouse.x - this.x, y: m.mouse.y - this.y };
    const [normal, hover] = dark ? ['#fff', '#000'] : ['#000', '#fff'];
    this.subHits = [];
    const names = this.tab === WISH || this.tab === SEARCH ? [] : this.subs();
    if (this.tab === WISH) { uiText(ctx, 'This is your wish list.', SUB_X, SUB_Y, { color: normal }); return; }
    if (this.tab === SEARCH) { uiText(ctx, 'This is your search result.', SUB_X, SUB_Y, { color: normal, bold: true }); return; }
    if (!names.length) {
      if (this.tab !== MAIN) uiText(ctx, this.tab === 1 ? 'Recommended Items' : "The item is being prepared. We're sorry for the inconvenience.", SUB_X, SUB_Y, { color: normal });
      return;
    }
    ctx.save();
    let x = SUB_X;
    names.forEach((name, i) => {
      if (name === undefined) return;
      const bold = i === this.sub;
      ctx.font = `${bold ? 'bold ' : ''}12px Arial, "Segoe UI", sans-serif`;
      const w = ctx.measureText(name).width, over = mouse.x >= x && mouse.x < x + w && mouse.y >= SUB_Y && mouse.y < SUB_Y + 14;
      uiText(ctx, name, x, SUB_Y, { color: over ? hover : normal, bold });
      this.subHits.push([i, x, w]);
      x += w;
      if (i < names.length - 1) { ctx.font = '12px Arial, "Segoe UI", sans-serif'; uiText(ctx, ' |', x, SUB_Y, { color: normal }); x += ctx.measureText(' |').width; }
    });
    ctx.restore();
  }
  drawList(ctx) {
    const m = this.mgr, im = (n) => m.image(n), C = this.C;
    for (const c of this.cells) c.buy.visible = c.gift.visible = c.wish.visible = c.remove.visible = false;
    this.pageHits = [];
    if (this.tab === MAIN) {
      const pic = im(C.PicturePlate[this.sub === 1 ? 'HowToGift' : 'HowTo']);
      if (pic) ctx.drawImage(pic, LIST_X + 2, LIST_Y + 2);
      return;
    }
    const list = this.list();
    if (!list.length) { const pic = im(C.PicturePlate.NoItem); if (pic) ctx.drawImage(pic, LIST_X + 2, LIST_Y + 83); return; }
    for (let i = 0; i < PER_PAGE; i++) {
      const c = this.cellItem(i);
      if (!c) continue;
      const { x, y } = this.cellAt(i), cell = this.cells[i], r = this.rules(c);
      const base = im(C.CSList.Base);
      if (base) ctx.drawImage(base, x, y);
      if (!this.previewOn && this.selCell === i) { const f = im(C.CSList.ItemIcon); if (f) ctx.drawImage(f, x + 4, y + 4); }
      this.drawBigIcon(ctx, c, x + 7, y + 73);
      // in the cell a pet accessory reads "[PET]<name>"
      uiText(ctx, clipText(ctx, `${isPetAcc(c.ItemId) ? '[PET]' : ''}${this.nameOf(c)}`, 112), x + 82, y + 6, { color: '#000' });
      this.drawSticker(ctx, c, x, y);
      const g = this.genderOf(c), gi = g >= 0 && im(C.CSIcon[g]);
      if (gi) ctx.drawImage(gi, x + 57, y + 58);
      this.drawPrice(ctx, c, x, y);
      if (c.Discount > 0) this.drawDiscount(ctx, c.Discount, x + 44, y + 64);
      cell.buy.visible = cell.gift.visible = true;
      cell.buy.enabled = r.buy; cell.gift.enabled = r.gift;
      const keyed = !this.previewOn && this.selCell === i ? this.focusBtn : null;
      cell.buy.focused = keyed === 0; cell.gift.focused = keyed === 1; cell.wish.focused = cell.remove.focused = keyed === 2;
      if (this.tab === WISH) cell.remove.visible = true;
      else { cell.wish.visible = true; cell.wish.enabled = r.wish; }
    }
    // page numbers, 10 to a group, centred under the list
    const n = this.pages(), group = Math.floor(this.page / 10), mouse = { x: m.mouse.x - this.x, y: m.mouse.y - this.y };
    const parts = [];
    if (group > 0) parts.push(['◀', (group - 1) * 10 + 9]);
    for (let p = group * 10; p < Math.min(n, group * 10 + 10); p++) parts.push([String(p + 1), p]);
    if (n > group * 10 + 10) parts.push(['▶', group * 10 + 10]);
    ctx.save();
    const font = (bold) => `${bold ? 'bold ' : ''}12px Arial, "Segoe UI", sans-serif`;
    const width = (t, bold) => { ctx.font = font(bold); return ctx.measureText(t).width; };
    const isBold = (t, p) => p === this.page && t !== '◀' && t !== '▶', sep = width(' |', false);
    const total = parts.reduce((a, [t, p], i) => a + width(t, isBold(t, p)) + (i < parts.length - 1 ? sep : 0), 0);
    let x = Math.round(LIST_X + 4 + 206 - total / 2);
    parts.forEach(([t, p], i) => {
      const bold = isBold(t, p), w = width(t, bold), over = mouse.x >= x && mouse.x < x + w && mouse.y >= PAGE_Y && mouse.y < PAGE_Y + 14;
      uiText(ctx, t, x, PAGE_Y, { color: over ? '#000' : '#fff', bold });
      this.pageHits.push([p, x, w]);
      x += w;
      if (i < parts.length - 1) { uiText(ctx, ' |', x, PAGE_Y, { color: '#fff' }); x += sep; }
    });
    ctx.restore();
  }
  /** The list's icon: the raw icon at twice its size, standing on (x, y) by its origin. */
  drawBigIcon(ctx, c, x, y) {
    const n = this.rawIcon(c.ItemId), img = n && this.mgr.image(n);
    if (!img) return;
    const o = n.origin || [0, img.height];
    ctx.save(); ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, Math.round(x - o[0] * 2), Math.round(y - o[1] * 2), img.width * 2, img.height * 2);
    ctx.restore();
  }
  drawSticker(ctx, c, x, y) {
    if (this.tab === WISH) return;
    const E = this.C.CSEffect, im = (n) => this.mgr.image(n);
    if (Number(c.Limit) > 0) { const f = animFrame(E.time), img = im(f); if (img) ctx.drawImage(img, x + 3, y + 3); return; }
    const kind = c.Discount > 0 ? 'event' : STICKERS[c.Class];
    if (!kind) return;
    const f = animFrame(E[kind]), img = im(f);
    if (!img) return;
    const o = f.origin || [0, 0];
    ctx.drawImage(img, x + 72 - STICKER_OFF[kind] - o[0], y - o[1]);
  }
  drawPrice(ctx, c, x, y) {
    const G = this.C.GuideWords, im = (n) => this.mgr.image(n), st = this.stock.get(c.SN);
    const guide = (k, gx, gy) => { const img = im(G[k]); if (img) ctx.drawImage(img, x + gx, y + gy); };
    if (this.slotsFull(c)) guide(3, 82, 31);
    else if (st === 1) guide(0, 82, 31);
    else if (st === 2) guide(1, 82, 31);
    else if (c.OnSale !== 1) guide(2, 79, 32);
    else uiText(ctx, priceText(c), x + 78, y + 32, { color: isMesoSN(c.SN) ? '#ff3399' : '#000' });
  }
  /** Slot items (inventory / storage / character slots) that can't add any more. */
  slotsFull(c) {
    if (Math.floor(c.ItemId / 10000) !== 911) return false;
    const type = Math.floor(c.ItemId / 1000) % 10, delta = Number(this.slotItems?.[c.ItemId]?.delta) || 0;
    if (type === 0) return this.storageSlots != null && this.storageSlots + delta > 48;
    return (this.g.inventory?.limits?.[type] || 0) + delta > 96;
  }
  drawDiscount(ctx, rate, x, y) {
    const D = this.C.CSDiscount, im = (n) => this.mgr.image(n);
    let cx = x;
    const put = (n) => { const img = im(n); if (img) { ctx.drawImage(img, cx, y); cx += img.width; } };
    put(D.w);
    if (rate >= 100) put(D[Math.floor(rate / 100) % 10]);
    if (rate >= 10) put(D[Math.floor(rate / 10) % 10]);
    put(D[rate % 10]);
    put(D.e);
  }
  drawBest(ctx) {
    this.bestItems().forEach((c, i) => {
      if (!c) return;
      const y = BEST_Y + BEST_ROW * i, n = this.mgr.icon(c.ItemId);
      if (n) this.mgr.drawIcon(ctx, n, BEST_X + 52, y + 2, c.ItemId);
      uiText(ctx, clipText(ctx, this.nameOf(c), 79), BEST_X + 8, y + 36, { color: '#000' });
      uiText(ctx, isMesoSN(c.SN) ? `${fmt(c.Price)}meso` : `${fmt(c.Price)} NX`, BEST_X + 8, y + 53, { color: '#fff' });
    });
  }
  drawLocker(ctx) {
    const m = this.mgr, L = LOCKER;
    this.inv.slice(this.cfirst * L.cols, (this.cfirst + L.rows) * L.cols).forEach((it, i) => {
      const x = L.x + (i % L.cols) * SLOT, y = L.y + Math.floor(i / L.cols) * SLOT;
      m.drawIcon(ctx, m.icon(it.itemId), x, y, it.itemId);
      if (it.quantity > 1) m.count(ctx, it.quantity, x, y + 20);
      if (this.csel === it) this.selBox(ctx, x, y, false);
    });
    this.scrollbar(ctx, ...L.bar, this.cfirst, Math.ceil(this.inv.length / L.cols), L.rows);
  }
  drawItems(ctx) {
    const m = this.mgr, I = ITEMS, inv = this.g.inventory?.[this.itab] || {}, limit = this.g.inventory?.limits?.[this.itab] || 24;
    this.itemTabs = drawCsTabs(ctx, m, this.C.Base.Tab2, this.itab - 1);
    const first = this.ifirst[this.itab] * I.cols;
    for (let k = 0; k < I.cols * I.rows; k++) {
      const slot = first + k + 1;
      if (slot > limit) break;
      const it = inv[slot];
      if (!it) continue;
      const x = I.x + (k % I.cols) * SLOT, y = I.y + Math.floor(k / I.cols) * SLOT;
      m.drawIcon(ctx, m.icon(it.id), x, y, it.id);
      if (this.itab !== 1 && it.quantity > 1) m.count(ctx, it.quantity, x, y + 20);
      if (!it.cashId) { ctx.fillStyle = 'rgba(54,54,54,0.45)'; ctx.fillRect(x, y, 32, 32); }
      if (this.isel === it) this.selBox(ctx, x, y, true);
    }
    this.scrollbar(ctx, ...I.bar, this.ifirst[this.itab], Math.ceil(limit / I.cols), I.rows);
    const lim = this.g.inventory?.limits || [];
    for (const b of this.slotBtns || []) b.enabled = b.slotType ? (lim[b.slotType] || 0) + 4 <= 96 : this.storageSlots == null || this.storageSlots + 4 <= 48;
  }
  selBox(ctx, x, y, fill) {
    if (fill) { ctx.fillStyle = 'rgba(16,48,204,0.25)'; ctx.fillRect(x, y, 32, 32); }
    ctx.strokeStyle = 'rgba(16,48,204,0.67)'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, 30, 30); ctx.lineWidth = 1;
  }
  tooltip(lx, ly) {
    const h = this.ready && this.hit(lx, ly);
    if (!h) return null;
    if (h.item && h.icon) {
      if (this.isPackage(h.item)) { const c = h.item; return { draw: (ctx, x, y) => this.drawPackageTip(ctx, c, x, y) }; }
      return { item: this.tipItem(h.item) };
    }
    if (h.best) return { item: this.tipItem(h.best) };
    if (h.cash) {
      const c = h.cash, pet = Math.floor(c.itemId / 10000) === 500;
      return { item: { id: c.itemId, quantity: c.quantity, cashId: c.cashId, from: c.from || '', ...(pet ? {} : { expiration: c.expiration }) } };
    }
    if (h.inv?.cashId) return { item: h.inv };
    return null;
  }
  /**
   * A package's tooltip on the tooltip panel: its name centred, its description, then a 53px row per item (two
   * columns past 9): the icon on CSDiscount/backgrnd, the name, the regular price struck through -> the package
   * price with its discount badge (or the one price), "AVAILABLE FOR n DAYS." and CSDiscount/Line under it; then
   * CSDiscount/total, both totals and the package's badge.
   */
  drawPackageTip(ctx, pkg, x, y) {
    const m = this.mgr, D = this.C.CSDiscount, im = (n) => m.image(n), items = this.contents(pkg).filter((c) => c.ItemId);
    const n = items.length, rows = n > 9 ? Math.ceil(n / 2) : n, rate = pkg.Discount || 0;
    ctx.save();
    ctx.font = '12px Arial, sans-serif';
    let w = 260, col2 = 0;
    items.forEach((c, i) => { if (n > 9 && i === rows) col2 = w; w = Math.max(w, ctx.measureText(m.itemName(c.ItemId) || '').width + (i >= rows ? col2 : 0) + 100); });
    w = Math.ceil(Math.max(220, w));
    if (n <= 9) col2 = w;
    const desc = this.special[pkg.ItemId]?.desc, descLines = desc ? wrapText(ctx, String(desc).replace(/\\n|\r?\n/g, '\n'), w - 21, 12) : [];
    const top = Math.max(1, descLines.length) * 18 + 30, h = rows * 53 + 65 + top - 30;
    x = Math.min(x, UI_W - w - 2); y = Math.min(y, UI_H - h - 2);
    ctx.fillStyle = 'rgba(0,0,64,0.627)';
    ctx.fillRect(x + 1, y, w - 2, 1); ctx.fillRect(x, y + 1, w, h - 2); ctx.fillRect(x + 1, y + h - 1, w - 2, 1);
    ctx.fillStyle = '#fff';
    ctx.fillRect(x + 1, y + 2, 1, h - 4); ctx.fillRect(x + w - 2, y + 2, 1, h - 4);
    ctx.fillRect(x + 2, y + 1, w - 4, 1); ctx.fillRect(x + 2, y + h - 2, w - 4, 1);
    const text = (t, tx, ty, o = {}) => uiText(ctx, t, x + tx, y + ty, { color: '#fff', size: 12, ...o });
    const struck = (t, tx, ty, color) => {
      text(t, tx, ty, { color });
      ctx.fillStyle = color; ctx.fillRect(x + tx, y + ty + 6, Math.ceil(ctx.measureText(t).width), 1);
      return ctx.measureText(t).width;
    };
    const arrow = im(D.arrow), aw = arrow?.width || 9;
    text(this.nameOf(pkg), w / 2, 10, { bold: true, align: 'center' });
    descLines.forEach((l, i) => text(l, 11, 35 + i * 18));
    let origTotal = 0, newTotal = 0;
    items.forEach((c, i) => {
      const cx = i < rows ? 0 : col2, right = i < rows ? col2 : w, ry = top + (i < rows ? i : i - rows) * 53, tx = cx + 55;
      const orig = this.regularPrice(c), now = Math.floor(((100 - rate) * c.Price) / 100), days = c.Period > 0 ? c.Period : 0;
      origTotal += orig; newTotal += now;
      const bg = im(D.backgrnd), line = im(D.Line), mp = c.ItemId >= 90000000 && c.ItemId <= 90999999;
      if (bg) ctx.drawImage(bg, x + cx + 13, y + ry + 13);
      m.drawIcon(ctx, mp ? this.maplePointIcon(c.Count) : m.icon(c.ItemId), x + cx + 14, y + ry + 14, c.ItemId);
      if (line) ctx.drawImage(line, x + cx + 13, y + ry + 53);
      const nameY = ry + (days ? 9 : 18), priceY = ry + (days ? 25 : 34);
      ctx.font = '12px Arial, sans-serif';
      text(mp ? 'MaplePoint' : m.itemName(c.ItemId) || '', tx, nameY);
      // Maple Points in a package (90000000-90999999): their own icon, "MaplePoint" and the points
      const fmtNX = (v) => (mp ? `${c.Count} Point` : c.Count > 1 ? `${c.Count} ${v} NX` : `${v} NX`);
      if (orig === now) text(fmtNX(now), tx, priceY);
      else {
        const ow = struck(fmtNX(orig), tx, priceY, '#fff');
        if (arrow) ctx.drawImage(arrow, x + tx + ow + 10, y + priceY + 2);
        text(fmtNX(now), tx + ow + 10 + aw + 5, priceY);
        this.drawDiscount(ctx, now ? Math.floor(((orig - now) * 100) / orig) : 100, x + right - 40, y + nameY - 1);
      }
      if (days) text(`AVAILABLE FOR ${days} DAYS.`, tx, ry + 40);
    });
    const ty = top + rows * 53 + 12, total = im(D.total), tw = total?.width || 39;
    if (total) ctx.drawImage(total, x + 8, y + ty + 2);
    ctx.font = '12px Arial, sans-serif';
    const ow = struck(`${origTotal} NX`, tw + 14, ty - 1, '#ff0000');
    if (arrow) ctx.drawImage(arrow, x + tw + 19 + ow, y + ty + 1);
    text(`${newTotal} NX`, tw + 19 + ow + aw + 5, ty - 1);
    this.drawDiscount(ctx, newTotal ? Math.floor(((origTotal - newTotal) * 100) / origTotal) : 100, x + w - 40, y + ty - 2);
    ctx.restore();
  }
  /** A catalogue item's tooltip: the item, with its period ("AVAILABLE FOR n DAYS."). */
  tipItem(c) {
    const t = { id: c.ItemId, price: c.Price, cs: true }, lim = this.limitedFor(c);
    if (lim) t.limited = lim;
    if (c.Period > 0) t.period = c.Period;
    if (c.Discount > 0) { t.discount = c.Discount; t.origPrice = c.OrigPrice; }
    // a slot expansion shows what it adds instead
    if (Math.floor(c.ItemId / 10000) === 911) {
      const type = Math.floor(c.ItemId / 1000) % 10;
      const delta = Number(this.slotItems?.[c.ItemId]?.delta) || 0;   // on the item itself, not under info
      if (type <= 4) t.slots = { type, delta, current: type ? this.g.inventory?.limits?.[type] || 0 : this.storageSlots ?? 0 };
    }
    // a character slot (5430xxx): how many you have, when the login told us
    if (Math.floor(c.ItemId / 1000) === 5430 && this.g.charSlots != null) t.slots = { type: 'char', current: this.g.charSlots };
    return t;
  }
  slotTip(type) {
    if (!type) return { title: 'Adding slots at the storage', lines: [`Add 4 slots for the storage (Current: ${this.storageSlots ?? 0} slots)`, 'Maximum of 48 slots available.4000 NX'] };
    const cur = this.g.inventory?.limits?.[type] || 0;
    return { title: `Add ${INV_SHORT[type]} slots`, lines: [`Add 4 slots for ${INV_SHORT[type]} inventory. (Current: ${cur} slots)`, 'Maximum of 96 slots available.4000 NX.'] };
  }
}
