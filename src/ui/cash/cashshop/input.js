/**
 * The Cash Shop's mouse and keys: clicks and double clicks, the wheel, and keys in the list.
 *
 * These are CashShopWin's own methods, kept in a class of their own by subject: cashshop.js copies them onto
 * CashShopWin, so `this` in them is the Cash Shop window.
 */
import { sfx } from '../../../data/audio.js';
import { MAIN, WISH, TABS_X, TABS_Y, SUB_Y, PER_PAGE, PAGE_Y, LIST_X, LIST_Y, BEST_X, BEST_Y, BEST_ROW, LOCKER, ITEMS, SLOT, BACKDROP_X, BACKDROP_Y } from './shared.js';

const TAB_HIT = { 1: [57, 69], 2: [107, 119], 3: [157, 169], 4: [209, 220], 5: [260, 272], 6: [311, 323], 7: [362, 374], 8: [3, 3], 9: [451, 451] };

export class CsInput {

  // ---------------------------------------------------------------- mouse
  hit(lx, ly) {
    for (const [t, [l, r]] of Object.entries(TAB_HIT)) {
      const tab = Number(t), x = TABS_X + (tab < this.tab ? l : r);
      if (tab !== this.tab && ly >= TABS_Y + 22 && ly < TABS_Y + 52 && lx >= x && lx < x + 51) return { tab };
    }
    for (const [i, x, w] of this.subHits || []) if (ly >= SUB_Y - 1 && ly < SUB_Y + 15 && lx >= x && lx < x + w) return { sub: i };
    for (const [p, x, w] of this.pageHits || []) if (ly >= PAGE_Y - 1 && ly < PAGE_Y + 15 && lx >= x && lx < x + w) return { page: p };
    for (let i = 0; i < PER_PAGE; i++) {
      const { x, y } = this.cellAt(i), c = this.cellItem(i);
      if (c && this.tab !== MAIN && lx >= x && lx < x + 200 && ly >= y && ly < y + 80) return { cell: i, item: c, icon: lx >= x + 5 && lx < x + 69 && ly >= y + 5 && ly < y + 69 };
    }
    for (let i = 0; i < 5; i++) {
      const y = BEST_Y + BEST_ROW * i;
      if (lx >= BEST_X && lx < BEST_X + 90 && ly >= y && ly < y + 68) return { best: this.bestItems()[i] };
    }
    if (lx >= 90 && lx < 125 && ly >= 10 && ly < 31) return { onOff: true };   // the ON / OFF label
    for (let i = 0; i < 3; i++) if (lx >= BACKDROP_X[i] - 4 && lx < BACKDROP_X[i] + 29 && ly >= BACKDROP_Y && ly < BACKDROP_Y + 28) return { backdrop: i };
    const L = LOCKER, I = ITEMS;
    const grid = (G, lx2, ly2) => {
      if (lx2 < G.x || ly2 < G.y) return -1;
      const c = Math.floor((lx2 - G.x) / SLOT), r = Math.floor((ly2 - G.y) / SLOT);
      if (c >= G.cols || r >= G.rows || (lx2 - G.x) % SLOT > 31 || (ly2 - G.y) % SLOT > 31) return -1;
      return r * G.cols + c;
    };
    const ci = grid(L, lx, ly);
    if (ci >= 0) return { cash: this.inv[this.cfirst * L.cols + ci] || null };
    const ii = grid(I, lx, ly);
    if (ii >= 0) return { inv: (this.g.inventory?.[this.itab] || {})[this.ifirst[this.itab] * I.cols + ii + 1] || null };
    const t = (this.itemTabs || []).findIndex(([x, w, y]) => lx >= x && lx < x + w && ly >= y && ly < y + 21);
    if (t >= 0) return { itab: t + 1 };
    return null;
  }
  down(lx, ly) {
    if (!this.ready) return;
    const L = LOCKER, I = ITEMS;
    const cs = this.scrollClick(lx, ly, ...L.bar, this.cfirst, Math.ceil(this.inv.length / L.cols), L.rows);
    if (cs !== null) { this.cfirst = cs; return; }
    const limit = this.g.inventory?.limits?.[this.itab] || 24;
    const is = this.scrollClick(lx, ly, ...I.bar, this.ifirst[this.itab], Math.ceil(limit / I.cols), I.rows);
    if (is !== null) { this.ifirst[this.itab] = is; return; }
    const h = this.hit(lx, ly);
    if (!h) return;
    if (h.tab !== undefined) { this.setTab(h.tab); return; }
    if (h.onOff) { this.previewOn = !this.previewOn; this.focusBtn = null; sfx.play('UI/BtMouseClick'); return; }
    if (h.backdrop !== undefined) { this.backdrop = h.backdrop; return; }
    if (h.itab) { if (h.itab !== this.itab) { this.itab = h.itab; this.isel = null; sfx.play('UI/Tab'); } return; }
    if (h.cash !== undefined) { this.csel = h.cash; return; }
    if (h.inv !== undefined) { this.isel = h.inv?.cashId ? h.inv : null; return; }
    if (h.sub !== undefined || h.page !== undefined) { this.pendingLink = h; return; }
    if (h.cell !== undefined) this.selCell = h.cell;
  }
  /** Sub-category and page links act on release. */
  up() {
    if (!this.ready || !this.pendingLink) return;
    const p = this.pendingLink; this.pendingLink = null;
    sfx.play('UI/BtMouseClick');
    if (p.sub !== undefined) { this.sub = p.sub; this.page = 0; } else this.page = p.page;
  }
  dblclick(lx, ly) {
    const h = this.ready && this.hit(lx, ly);
    if (!h) return;
    if (h.cash && h.cash.itemId === 5222000) { this.openSurprise(h.cash); return; }   // Cash Shop Surprise opens, it isn't taken out
    if (h.cash) this.takeOut(h.cash);
    else if (h.inv) this.putIn(h.inv);
    else if (h.item && h.icon) this.tryOn(h.item);
    else if (h.best) this.buyBest(h.best);
  }
  wheel(dy) {
    const x = this.mgr.mouse.x - this.x, y = this.mgr.mouse.y - this.y, d = Math.sign(dy);
    if (x < 256 && y >= 318 && y < 422) this.cfirst = Math.max(0, Math.min(Math.ceil(this.inv.length / LOCKER.cols) - LOCKER.rows, this.cfirst + d));
    else if (x < 256 && y >= 426) {
      const limit = this.g.inventory?.limits?.[this.itab] || 24;
      this.ifirst[this.itab] = Math.max(0, Math.min(Math.ceil(limit / ITEMS.cols) - ITEMS.rows, this.ifirst[this.itab] + d));
    } else if (x >= LIST_X && x < LIST_X + 412 && y >= LIST_Y) this.setPage(this.page + d);
  }


  // ---------------------------------------------------------------- a controller (input/pad/gamepad.js)
  /** The goods (each as one thing, in place of its three buttons), your Cash locker and what you can put in it. */
  padSpots() {
    const out = [], bag = this.g.inventory?.[this.itab] || {}, L = LOCKER, I = ITEMS;
    this.cells.forEach((cell, i) => {
      const c = this.tab !== MAIN && this.cellItem(i), at = this.cellAt(i), third = this.tab === WISH ? cell.remove : cell.wish;
      for (const b of [cell.buy, cell.gift, cell.wish, cell.remove]) if (b) b.padSkip = this.tab !== MAIN;
      if (!c) return;
      const press = (b) => b?.enabled && b.visible && (() => { this.selCell = i; b.onClick(); });
      out.push({ key: `i${i}`, x: at.x, y: at.y, w: 200, h: 78, list: true, act: press(cell.buy) || (() => {}), drop: () => { this.selCell = i; this.tryOn(c); }, grab: press(third) || null,
        hints: [...(press(cell.buy) ? [[0, 'Buy']] : []), [3, 'Try on'], ...(press(third) ? [[2, this.tab === WISH ? 'Remove' : 'Wish list']] : [])] });
    });
    const slot = (G, key, n, it, more) => { if (it) out.push({ key, x: G.x + (n % G.cols) * SLOT, y: G.y + Math.floor(n / G.cols) * SLOT, w: 32, h: 32, ...more }); };
    for (let n = 0; n < L.rows * L.cols; n++) { const it = this.inv[this.cfirst * L.cols + n]; slot(L, `l${n}`, n, it, { act: () => (it.itemId === 5222000 ? this.openSurprise(it) : this.takeOut(it)), hints: [[0, it?.itemId === 5222000 ? 'Open' : 'Take out']] }); }
    for (let n = 0; n < I.rows * I.cols; n++) { const it = bag[this.ifirst[this.itab] * I.cols + n + 1]; slot(I, `p${n}`, n, it?.cashId ? it : null, { act: () => this.putIn(it), hints: [[0, 'Put in']] }); }
    return out;
  }
  /** Down past the last goods turns the page, and up past the first. */
  padMove(way, key) {
    const i = key?.[0] === 'i' ? Number(key.slice(1)) : -1, d = { up: -2, down: 2 }[way];
    if (i < 0 || !d) return null;
    if (this.cellItem(i + d) && i + d >= 0 && i + d < PER_PAGE) return `i${i + d}`;
    if (d > 0 ? this.page >= this.pages() - 1 : this.page <= 0) return null;
    this.setPage(this.page + Math.sign(d));
    return d > 0 ? `i${this.cellItem(i % 2) ? i % 2 : 0}` : `i${PER_PAGE - 2 + (i % 2)}`;
  }
  padTab(d) { const all = [MAIN, 1, 2, 3, 4, 5, 6, 7, WISH], n = all.indexOf(this.tab); this.setTab(all[(Math.max(0, n) + d + all.length) % all.length]); }

  // ---------------------------------------------------------------- keyboard
  key(e) {
    if (e.key !== 'Escape') return;
    if (this.chatField && document.activeElement === this.chatField.el) { this.chatField.el.blur(); return; }
    if (this.focusBtn !== null) { this.focusBtn = null; return; }
    this.alert('Are you sure you want to leave the Cash Shop?', true).then((ok) => { if (ok) this.g.leaveCashShop(); });
  }
  /**
   * With the preview off the keyboard works the list: the arrows move the yellow frame (wrapping round the page),
   * Enter tries the item on and puts the focus on BUY, Left / Right then go between BUY / GIFT / RESERVE and Enter
   * presses one. Held keys repeat every 300ms.
   */
  listKey(e) {
    const k = e.key, now = performance.now();
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter'].includes(k)) return false;
    if (e.repeat && now - this.navAt < 300) return true;
    this.navAt = now;
    const n = Math.min(PER_PAGE, Math.max(0, this.list().length - this.page * PER_PAGE));
    if (!n || this.tab === MAIN) return true;
    this.selCell = Math.min(this.selCell, n - 1);
    const cell = this.cells[this.selCell], btns = [cell.buy, cell.gift, this.tab === WISH ? cell.remove : cell.wish];
    if (this.focusBtn !== null) {
      if (k === 'ArrowLeft' || k === 'ArrowRight') {
        const d = k === 'ArrowLeft' ? 2 : 1;
        for (let i = 1; i <= 3; i++) { const j = (this.focusBtn + d * i) % 3; if (btns[j].enabled) { this.focusBtn = j; break; } }
      } else if (k === 'Enter') { const b = btns[this.focusBtn]; this.focusBtn = null; if (b.enabled) b.onClick(); }
      return true;
    }
    if (k === 'Enter') { this.tryOn(this.cellItem(this.selCell)); this.focusBtn = btns.findIndex((b) => b.enabled); if (this.focusBtn < 0) this.focusBtn = null; return true; }
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -2, ArrowDown: 2 }[k];
    this.selCell = (((this.selCell + step) % n) + n) % n;
    return true;
  }
  keyDown(e) {
    if (!this.ready || this.mgr.modal || e.target instanceof HTMLInputElement) return;
    const k = e.key;
    if (!this.previewOn && this.listKey(e)) { e.preventDefault(); e.stopPropagation(); return; }
    if (k === 'Enter' && this.previewOn && this.chatField) { e.preventDefault(); this.chatField.focus(); return; }
    let used = true;
    if (k === 'CapsLock') { this.previewOn = !this.previewOn; this.focusBtn = null; }
    else if (k === 'PageUp') this.setPage(this.page - 1);
    else if (k === 'PageDown') this.setPage(this.page + 1);
    else if (k === 'Home') this.setTab(1);
    else if (/^[1-9]$/.test(k)) this.setTab(Number(k));
    else if (k === '`') this.setTab(((this.tab - 1 + (e.shiftKey ? 7 : 1)) % 8) + 1);
    else if (k === 'Tab') { const n = this.subs().length; if (n) { this.sub = (this.sub + (e.shiftKey ? n - 1 : 1)) % n; this.page = 0; } }
    else if (k === 'F1') this.alert('Please visit the website to charge your account.');
    else if (k === 'F2') this.checkCash();
    else if (k === 'F3') this.enterCoupon();
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  }
}
