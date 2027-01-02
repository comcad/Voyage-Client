/**
 * The Skill window (UIWindow.img/Skill): your skill books, levels and SP.
 */
import { sfx } from '../../data/audio.js';
import { TextField, uiText } from '../kit/wzui.js';
import { UI_W } from '../../render/view.js';
import { drawTabStrip, tabAt, Win, cutText, lineTip, allCanvases } from '../kit/win.js';
import { isMadeJob } from '../../data/jobs.js';
import { figure, skillTabs, ownTabs } from '../kit/lookplaces.js';

// ==================================================================== Skill inventory
/**
 * Skill.img backgrnd 175x289: tab strip y 22-40 (Tab ● I II III IV), the book's icon at (10, 57) and its
 * name (Tahoma 11 white) centred on x 105 at y 66. Four rows every 40px from y 99: skill1 (requirements met)
 * or skill0 at x 7, icon at (9, y + 2), name and level (Arial 12) at (47, y + 1) / (47, y + 19), BtSpUp at
 * (131, y + 20), a line under each row but the last. VScr4 scrollbar at (153, 99), SP right-aligned at x 110.
 */
const SKILL_ROW_Y = 99, SKILL_ROW_H = 40;
/** Text lands 2px under its v83 coordinate when drawn from a canvas 'top' baseline. */
const SKILL_TEXT_DY = 2;
const SKILL_BAR = [153, 99, 156];
/** Skills a double-click doesn't cast: the ones held down, and Aran's combo / hidden skills. */
const NO_DBLCLICK = new Set([1121001, 1221001, 1321001, 2121001, 2221001, 2321001, 3121004, 3221001, 5101004, 5201002, 5221004,
  13111002, 14111006, 15101003, 22121000, 22151001, 20000014, 20000015, 20000016, 21000002, 21100001, 21100002, 21100004,
  21100005, 21110003, 21110004, 21110006, 21110007, 21110008, 21120005, 21120006, 21120007, 21120009, 21120010]);
const SP_SHORT = ["You're lacking Level 1 Skills.", "You're lacking Level 1 or 2 Skills.", 'You are lacking in either 1st, 2nd, or 3rd level skills.'];
/**
 * The Skill Macro editor (UIWindow.img/SkillMacro, 207x289), attached to the skill window's right side
 * by its MACRO button (Basic.img/BtMacro at 120,265), laid out as openms recovered it: three of the five
 * macros show at a time (rows at y 56 + 45n, scrollbar at 185,54): macroslot (skill cells 1-2-3 at x 20 +
 * 37n) and macroslot1 holding the macro's own icon (Macroicon/<n>, x 146), macroslot2 behind the chosen
 * one. Below line02 sits macroname: its icon (22,200), the name field (59,215, 12 letters) and the SHOUT
 * SKILL NAME check box (166,241). Save (BtOK2 154,265) checks the names for cursing ("Cursing is not allowed."),
 * sends SKILL_MACRO and says "It is saved.", the editor staying open; there is no Cancel (the MACRO button closes it,
 * edits not saved dropped). Skills are dragged in from the list; right-click empties a cell; the macro icon is
 * dragged onto a key (key type 8) or a quick slot.
 */
const MACRO_W = 207, MACRO_ROWS = 3;
const emptyMacro = () => ({ name: '', shout: false, skills: [0, 0, 0] });
/** Skill/tip<n> (an Aran's locked tab): shown from the screen's top-left corner until clicked. */
class AranTipWin extends Win {
  constructor(mgr, tip) { super(mgr, tip, 0, 0); this.buttons = []; this.closeBtn = null; }
  down() { this.mgr.close(this); }
}
/**
 * AranSkillGuide/<n> (an Aran's tab not reached yet: that job advancement's guide, as the original shows it), from the
 * screen's top-left corner, closed by its own close button, which sits on the X drawn in every page (733, 35).
 */
class AranGuideWin extends Win {
  constructor(mgr, page, close) {
    super(mgr, page, 0, 0);
    this.buttons = []; this.closeBtn = null;
    if (close) this.button(close, 733, 35, () => mgr.close(this));
  }
}

const SKILL_GUIDE = [
  { box: { x: -162, y: -2, w: 158, h: 77 }, arrow: 'seArrow', tip: [11, 103], lines: ['Place the mouse cursor', 'over the skill icon', 'for details about', 'a specific skill.'] },
  { box: { x: 159, y: 20, w: 115, h: 80 }, arrow: 'swArrow', tip: [143, 125], lines: ['Click on the', 'button to assign', 'the SP and raise', 'the skill level.'] },
  { box: { x: -59, y: 300, w: 139, h: 80 }, arrow: 'neArrow', tip: [106, 280], lines: ['You may raise', 'your skill levels', 'by assigning the SP', 'you have on the skills.'] },
];
export class SkillWin extends Win {
  constructor(mgr) {
    const W = mgr.W.Skill;
    super(mgr, W.backgrnd, 200, 90);
    this.W = W; this.first = 0;
    this.spUp = [0, 1, 2, 3].map((i) => this.button(W.BtSpUp, 131, SKILL_ROW_Y + i * SKILL_ROW_H + 20, () => this.raise(i)));
    mgr.assets.json('Etc/RecommendSkill.img').then((r) => { this.recommendData = r || {}; }, () => { this.recommendData = {}; });
    this.skillW = this.w; this.closePinned = true; this.closeBtn.x = this.skillW - 17;
    this.M = mgr.W.SkillMacro; this.mSel = -1; this.mFirst = 0;
    const macro = this.button(mgr.B.BtMacro, 120, 265, () => this.toggleMacro());
    macro.tip = () => lineTip('You may open/close your own skill window.');
    // an Aran's tabs not reached yet: Tab/AranButton/Bt<i>, each opening that job's guide (AranSkillGuide/<i - 1>;
    // Skill/tip<i - 1> without one)
    this.aranBtns = [1, 2, 3, 4].map((i) => {
      const b = W.Tab.AranButton?.[`Bt${i}`] && this.button(W.Tab.AranButton[`Bt${i}`], 3 + 34 * i, 23, () => this.aranTip(i));
      if (b) b.visible = false;
      return b;
    });
    this.mSave = this.button(mgr.B.BtOK2, this.skillW + 154, 265, () => this.saveMacros());
    this.toggleMacro(false);
  }
  frames() {
    const M = this.M;
    return [...super.frames(), this.W.skill0, this.W.skill1, this.W.line, this.W.recommend?.[0], ...allCanvases(this.mgr.B.VScr4),
      ...allCanvases(this.W.Tab.enabled), ...allCanvases(this.W.Tab.disabled),
      M.backgrnd, M.macroslot, M.macroslot1, M.macroslot2, M.macroname, M.line01, M.line02, ...allCanvases(M.Macroicon), ...allCanvases(this.mgr.B.CheckBox)];
  }

  // ---------------------------------------------------------------- skill macros
  toggleMacro(open = !this.macroOpen) {
    this.macroOpen = open;
    this.w = this.skillW + (open ? MACRO_W : 0);
    this.mSave.visible = open;
    if (open) { this.draft = (this.g.macros || []).map((m) => ({ ...m, skills: [...m.skills] })); this.mSel = Math.max(0, this.mSel); }
    while (open && this.draft.length < 5) this.draft.push(emptyMacro());
    if (open && !this.nameField) {
      this.nameField = new TextField(this.g.statusBar.layer, 0, 0, 117, 16, { max: 12, color: '#000' });
      this.nameField.el.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') this.nameField.el.blur(); });
      this.nameField.el.addEventListener('input', () => { const m = this.draft?.[this.mSel]; if (m) m.name = this.nameField.value; });
    }
    if (this.nameField) { this.nameField.show(open); if (open) this.nameField.value = this.draft[this.mSel]?.name || ''; }
  }
  onClose() { this.nameField?.show(false); this.macroOpen && this.toggleMacro(false); }
  aranTip(i) {
    const guide = this.mgr.W.AranSkillGuide, page = guide?.[i - 1];
    if (page) {
      const g = new AranGuideWin(this.mgr, page, guide.BtClose);
      this.mgr.assets.preload(g.frames()).then(() => this.mgr.show(g, null));
      return;
    }
    const tip = this.W[`tip${i - 1}`];
    if (!tip) return;
    const w = new AranTipWin(this.mgr, tip);
    this.mgr.assets.preload(w.frames()).then(() => this.mgr.show(w, null));
  }
  async saveMacros() {
    const list = this.draft || [];
    for (const m of list) if (m.name && await this.g.cursed?.(m.name)) { this.mgr.notice('Cursing is not allowed.'); return; }
    this.g.macros = list.map((m) => ({ ...m, skills: [...m.skills] }));
    this.g.net?.skillMacros(list);
    this.g.statusBar?.render();
    this.mgr.notice('It is saved.');
  }
  /** Which macro row / part is under (lx, ly): { row, slot 0-2 } or { row, icon: true }. */
  macroAt(lx, ly) {
    const x = lx - this.skillW;
    for (let r = 0; r < MACRO_ROWS; r++) {
      const y = 56 + 45 * r, row = this.mFirst + r;
      if (ly < y - 3 || ly >= y + 35) continue;
      if (x >= 143 && x < 181) return { row, icon: true };
      for (let s = 0; s < 3; s++) if (x >= 18 + 37 * s && x < 18 + 37 * s + 35) return { row, slot: s };
    }
    return null;
  }
  drawMacros(ctx) {
    const M = this.M, m = this.mgr, im = (n) => m.image(n), sb = this.g.skills, X = this.skillW;
    const bg = im(M.backgrnd);
    if (bg) ctx.drawImage(bg, X, 0);
    for (const [k, x, y] of [['line01', 17, 49], ['line02', 7, 190], ['macroname', 17, 195]]) { const i = im(M[k]); if (i) ctx.drawImage(i, X + x, y); }
    for (let r = 0; r < MACRO_ROWS; r++) {
      const row = this.mFirst + r, y = 56 + 45 * r, mac = this.draft[row];
      if (row === this.mSel) { const s = im(M.macroslot2); if (s) ctx.drawImage(s, X + 15, y - 5); }
      for (const [k, x] of [['macroslot', 17], ['macroslot1', 143]]) { const i = im(M[k]); if (i) ctx.drawImage(i, X + x, y - 3); }
      const icon = im(M.Macroicon?.[row]?.icon);
      if (icon) ctx.drawImage(icon, X + 146, y);
      mac?.skills.forEach((id, s) => { if (id) m.drawIcon(ctx, sb?.icon(id), X + 20 + 37 * s, y); });
    }
    this.scrollbar(ctx, X + 185, 54, 125, this.mFirst, 5, MACRO_ROWS);
    const sel = this.draft[this.mSel];
    if (sel) {
      const icon = im(M.Macroicon?.[this.mSel]?.icon);
      if (icon) ctx.drawImage(icon, X + 22, 200);
      const box = im(m.B.CheckBox[sel.shout ? 1 : 0]);
      if (box) ctx.drawImage(box, X + 166, 241);
    }
    const f = this.nameField;
    if (f) { f.rect.x = this.x + X + 59; f.rect.y = this.y + 215; f.layout({ left: 0, top: 0 }, this.g.canvas.clientWidth / UI_W); }
  }
  macroDown(lx, ly) {
    const X = this.skillW;
    const s = this.scrollClick(lx, ly, X + 185, 54, 125, this.mFirst, 5, MACRO_ROWS);
    if (s !== null) { this.mFirst = s; return; }
    if (lx - X >= 42 && lx - X < 178 && ly >= 239 && ly < 255 && this.draft[this.mSel]) { this.draft[this.mSel].shout = !this.draft[this.mSel].shout; return; }
    const hit = this.macroAt(lx, ly);
    if (!hit) return;
    if (hit.row !== this.mSel) { this.mSel = hit.row; if (this.nameField) this.nameField.value = this.draft[hit.row].name; }
    if (hit.icon) this.mgr.startCarry({ kind: 'bind', b: { type: 8, action: hit.row } }, this.M.Macroicon?.[hit.row]?.icon);
  }
  onOpen() { const b = this.books; this.book ??= b[b.length - 1]; this.guide = false; }

  /**
   * Reaching level 2 opens the window with three WorldNotice/Balloon guides, their tails ending at the first skill's
   * icon (11, 103), its + button (143, 125) and the SKILL POINT box (106, 280); the boxes sit where the client puts
   * them (measured).
   */
  draw(ctx) {
    super.draw(ctx);
    if (!this.guide) return;
    const B = this.mgr.game.loginUi?.WorldNotice?.Balloon;
    if (!B) return;
    ctx.save(); ctx.translate(this.x, this.y);
    for (const g of SKILL_GUIDE) this.guideBalloon(ctx, B, g);
    ctx.restore();
  }
  guideBalloon(ctx, B, g) {
    const im = (k) => this.mgr.image(B[k]);
    const [nw, ne, sw, se] = ['nw', 'ne', 'sw', 'se'].map(im);
    if (!nw || !ne || !sw || !se) return;
    const { x, y, w, h } = g.box, l = nw.width, t = nw.height, r = ne.width, b = sw.height;
    const put = (k, dx, dy, dw, dh) => { const i = im(k); if (i && dw > 0 && dh > 0) ctx.drawImage(i, x + dx, y + dy, dw, dh); };
    put('c', l, t, w - l - r, h - t - b);
    put('n', l, 0, w - l - r, t); put('s', l, h - b, w - l - r, b);
    put('w', 0, t, l, h - t - b); put('e', w - r, t, r, h - t - b);
    ctx.drawImage(nw, x, y); ctx.drawImage(ne, x + w - r, y); ctx.drawImage(sw, x, y + h - b); ctx.drawImage(se, x + w - r, y + h - b);
    // the tail runs from the box to its tip: seArrow's tip is its bottom right, swArrow's bottom left, neArrow's top right
    const arrow = im(g.arrow);
    if (arrow) {
      const ax = g.arrow === 'swArrow' ? g.tip[0] : g.tip[0] - arrow.width + 1, ay = g.arrow === 'neArrow' ? g.tip[1] : g.tip[1] - arrow.height + 1;
      ctx.drawImage(arrow, ax, ay);
    }
    g.lines.forEach((ln, i) => uiText(ctx, ln, x + w / 2, y + Math.round((h - g.lines.length * 15) / 2) + i * 15, { color: '#000', size: 12, align: 'center' }));
  }
  /** Your job's books (a GM's 900, a Super GM's 900 and 910, as ordinary tabs). */
  /** Its tabs as a look's own have them (kit/lookplaces.js): the books, the first being 0. */
  get tab() { return Math.max(0, this.books.indexOf(this.book)); }
  get tabCount() { return this.books.length; }
  setTab(i) { const b = this.books[i]; if (b !== undefined && b !== this.book) { this.book = b; this.first = 0; } }
  /** The jobs whose skills it has: your own line's, or those a look gives your class. */
  get books() {
    const sb = this.g.skills, own = this.line, all = this.rows?.map((r) => r.job) || own;
    for (const b of all) if (sb && !(b in sb.books)) sb.book(b);
    if (this.book !== undefined && this.book !== null && all.length && !all.includes(this.book) && own.length) this.book = all[all.length - 1];
    return all;
  }
  get line() { return this.g.skills?.jobBookIds || []; }
  get rows() { return skillTabs(this.g.skills?.job); }
  /** What is on the game's own tabs: a job's by its place in your line, wherever its tab is. */
  labels(books) {
    const at = books.map((b) => this.line.indexOf(b)), T = this.W.Tab;
    if (at.every((n, i) => n === i)) return T;
    return Object.fromEntries(['enabled', 'disabled'].map((k) => [k, at.map((n) => (n < 0 ? null : T[k]?.[n]))]));
  }
  get list() {
    const sb = this.g.skills;
    return (sb?.bookSkills(this.book) || []).filter((id) => sb.maxLevel(id));
  }
  get sp() {
    const g = this.g, b = this.book;
    // the beginner book: a point a level up to 7, less what every beginner's Three Snails / Recovery / Nimble Feet hold
    if (b % 1000 === 0 || b === 2001) {
      let used = 0;
      for (const base of [0, 1000, 2000, 2001]) for (let i = 0; i < 3; i++) used += g.skills.level(base * 10000 + 1000 + i);
      return Math.max(0, Math.min(g.stats.level, 7) - 1 - used);
    }
    return g.stats.sp || 0;
  }
  canRaise(id) {
    const sb = this.g.skills;
    return !sb.node(id)?.disable && this.sp > 0 && sb.raiseState(id) === 'ok';
  }
  /**
   * A + click: one request at a time; past the first job, the SP already in that job step's skills must be
   * under 3 x level - 89 (2nd), 3 x level - 209 (3rd) or 3 x (level - 119) (4th).
   */
  raise(i) { this.raiseId(this.list[this.first + i]); }
  /** The same for a skill by its id (MOBILE UI's skill sheet). */
  raiseId(id) {
    const g = this.g, sb = g.skills;
    if (!id || !this.canRaise(id)) return;
    const book = Math.floor(id / 10000), step = book % 10, L = g.stats.level;
    // (a made class's jobs come at levels of their own: the server alone counts their points)
    if (book % 100 !== 0 && book !== 2001 && step <= 2 && !isMadeJob(g.stats.job) && !isMadeJob(book)) {
      let spent = 0;
      for (const [k, s] of Object.entries(sb.levels)) {
        const kb = Math.floor(k / 10000);
        if (kb % 10 === step && (step !== 0 || kb % 100 !== 0)) spent += s.level || 0;
      }
      if (spent >= [3 * L - 89, 3 * L - 209, 3 * (L - 119)][step]) { this.mgr.notice(SP_SHORT[step]); return; }
    }
    g.sendStatRequest(() => g.net?.distributeSp(id));
  }
  /** The row under (lx, ly), or with `icon` only over its icon; -1 for none. */
  rowAt(lx, ly, icon = false) {
    const i = Math.floor((ly - SKILL_ROW_Y) / SKILL_ROW_H), dy = ly - SKILL_ROW_Y - i * SKILL_ROW_H;
    if (i < 0 || i > 3) return -1;
    if (icon ? lx < 10 || lx >= 42 || dy < 3 || dy >= 35 : lx < 7 || lx >= 161 || dy >= 38) return -1;
    return this.first + i < this.list.length ? this.first + i : -1;
  }
  /** Etc/RecommendSkill.img: the book's skill for the SP spent in it (0 for none). */
  recommended(list) {
    const r = this.recommendData?.[this.book], sb = this.g.skills;
    if (!r) return 0;
    const spent = list.reduce((a, id) => a + sb.level(id), 0), ts = Object.keys(r).map(Number).sort((a, b) => a - b);
    const i = ts.findIndex((t) => t >= spent);
    if (i < 0) return 0;
    return Number(ts[i] === spent ? r[ts[i]] : i > 0 ? r[ts[i - 1]] : 0) || 0;
  }
  body(ctx) {
    const g = this.g, sb = g.skills, m = this.mgr;
    if (!sb || !g.stats) return;
    if (this.macroOpen) this.drawMacros(ctx);
    const books = this.books, sel = books.indexOf(this.book);
    this.tabRects = drawTabStrip(ctx, m, this.labels(books), books.length, sel, 34 * Math.min(5, books.length), 23, 0, (i) => (this.line.includes(books[i]) || ownTabs('SkillWin') ? null : this.rows?.[i]?.says));
    const job = g.stats.job || 0, aran = Math.floor(job / 1000) === 2 && Math.floor((job % 1000) / 100) === 1;
    this.aranBtns.forEach((b, k) => { if (b) b.visible = aran && k + 1 >= books.length; });
    const bookId = this.book;
    const book = sb.books[bookId], bi = book && !(book instanceof Promise) ? book.info?.icon : null;
    const bim = m.image(bi);
    if (bim) figure('skill.book', () => ctx.drawImage(bim, 10, 57));
    else if (bi) m.assets.preload([bi]);
    // the book's name centred on x 105, or from x 45 cut to 125px when it is 126px or wider
    ctx.save(); ctx.font = '11px Tahoma, Arial, "Segoe UI", sans-serif';
    const bn = sb.bookName(this.book), wide = ctx.measureText(bn).width >= 126;
    const bookName = wide ? cutText(ctx, bn, 125) : bn;
    ctx.restore();
    this.text(ctx, bookName, wide ? 45 : 105, 66 + SKILL_TEXT_DY, { color: '#fff', align: wide ? 'left' : 'center', size: 11, font: 'Tahoma' });
    const list = this.list, rec = this.recommended(list), R = this.W.recommend?.[0];
    this.first = Math.min(this.first, Math.max(0, list.length - 4));
    const mx = m.mouse.x - this.x, my = m.mouse.y - this.y, hover = m.top(m.mouse.x, m.mouse.y) === this ? this.rowAt(mx, my) : -1;
    ctx.save(); ctx.font = '12px Arial, "Segoe UI", sans-serif';
    for (let i = 0; i < 4; i++) {
      const id = list[this.first + i];
      this.spUp[i].visible = !!id;
      if (!id) continue;
      const y = SKILL_ROW_Y + i * SKILL_ROW_H, lv = sb.level(id), state = sb.raiseState(id), n = sb.node(id);
      const row = m.image(state === 'req' ? this.W.skill0 : this.W.skill1);
      if (row) ctx.drawImage(row, 7, y);
      if (id === rec && m.image(R)) ctx.drawImage(m.image(R), 43, y);
      const icon = state === 'req' ? n?.iconDisabled || sb.icon(id) : hover === this.first + i ? n?.iconMouseOver || sb.icon(id) : sb.icon(id);
      const im = m.image(icon);
      if (im) ctx.drawImage(im, 9, y + 2); else if (icon) m.assets.preload([icon]);
      this.text(ctx, cutText(ctx, sb.name(id), 104), 47, y + 1 + SKILL_TEXT_DY, { size: 12 });
      this.text(ctx, lv, 47, y + 19 + SKILL_TEXT_DY, { size: 12 });
      if (i < 3 && list[this.first + i + 1]) { const line = m.image(this.W.line); if (line) ctx.drawImage(line, 7, y + 37); }
      this.spUp[i].enabled = this.canRaise(id);
    }
    ctx.restore();
    this.scrollbar(ctx, ...SKILL_BAR, this.first, list.length, 4, m.B.VScr4);
    this.text(ctx, this.sp, 110, 265 + SKILL_TEXT_DY, { align: 'right', size: 12 });
  }
  /** Tab: the next of your skill books, after the last the first. */
  nextTab() {
    const b = this.books || [];
    if (!b.length) return;
    this.book = b[(b.indexOf(this.book) + 1) % b.length]; this.first = 0;
  }
  // ---- with a controller (input/pad/gamepad.js): the skills, down the list
  padSpots() {
    const sb = this.g.skills;
    return this.list.slice(this.first, this.first + 4).map((id, i) => {
      const kind = Math.floor(id / 1000) % 10, x = 7, y = SKILL_ROW_Y + i * SKILL_ROW_H, mine = sb.level(id) > 0 && kind !== 0 && kind !== 9;
      return { key: `k${this.first + i}`, x, y, w: 122, h: 36, list: true, act: () => this.dblclick(26, y + 18),
        ...(mine && { put: { type: 1, action: id }, hints: [...(NO_DBLCLICK.has(id) ? [] : [[0, 'Use']]), [2, 'Put on a button']] }) };
    });
  }
  padMove(way, key) {
    if (key?.[0] !== 'k' || (way !== 'up' && way !== 'down')) return null;
    const n = Number(key.slice(1)) + (way === 'up' ? -1 : 1);
    if (n < 0 || n >= this.list.length) return null;
    if (n < this.first) this.first = n; else if (n > this.first + 3) this.first = n - 3;
    return `k${n}`;
  }
  padTab(d) { const b = this.books || []; if (b.length) { this.book = b[(b.indexOf(this.book) + d + b.length) % b.length]; this.first = 0; } }
  down(lx, ly) {
    if (this.macroOpen && lx >= this.skillW) { this.macroDown(lx, ly); return; }
    const hit = tabAt(this.tabRects, lx, ly);
    if (hit >= 0) { if (this.book !== this.books[hit]) { this.book = this.books[hit]; this.first = 0; sfx.play('UI/Tab'); } return; }
    const s = this.scrollClick(lx, ly, ...SKILL_BAR, this.first, this.list.length, 4, this.mgr.B.VScr4);
    if (s !== null) { this.first = s; return; }
    const r = this.rowAt(lx, ly, true);
    if (r < 0) return;
    const id = this.list[r], sb = this.g.skills, kind = Math.floor(id / 1000) % 10;
    // a learned skill's icon goes onto a key, except the x0xxx passives and the x9xxx ones
    if (kind !== 0 && kind !== 9 && sb.level(id) > 0) this.mgr.startCarry({ kind: 'skill', id, alpha: 0.5 }, sb.icon(id));
  }
  dblclick(lx, ly) {
    if (this.macroOpen && lx >= this.skillW) return;
    const r = this.rowAt(lx, ly, true), id = r >= 0 ? this.list[r] : 0;   // (its icon only)
    if (id && this.g.skills.level(id) > 0 && !NO_DBLCLICK.has(id)) this.g.clickSkill(id);
  }
  wheel(dy) {
    if (this.macroOpen && this.mgr.mouse.x - this.x >= this.skillW) { this.mFirst = Math.max(0, Math.min(5 - MACRO_ROWS, this.mFirst + Math.sign(dy))); return; }
    this.first = Math.max(0, Math.min(this.list.length - 4, this.first + Math.sign(dy)));
  }
  /** A skill dropped on a macro's cell goes into it (attack and buff skills only, as in the client). */
  drop(lx, ly, c) {
    const hit = this.macroOpen && c.kind === 'skill' && this.macroAt(lx, ly);
    if (!hit || hit.icon) return;
    this.draft[hit.row].skills[hit.slot] = c.id; this.mSel = hit.row;
    if (this.nameField) this.nameField.value = this.draft[hit.row].name;
  }
  rclick(lx, ly) { const hit = this.macroOpen && this.macroAt(lx, ly); if (hit && !hit.icon) this.draft[hit.row].skills[hit.slot] = 0; }
  tooltip(lx, ly) {
    if (this.macroOpen && lx >= this.skillW) return null;
    const r = this.rowAt(lx, ly);
    return r < 0 ? null : { skill: this.list[r] };
  }
}
