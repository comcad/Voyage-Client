/**
 * The controller in the game's windows. While one is open the D-pad goes from thing to thing in it and the buttons act on
 * the chosen one, with real presses of the mouse's kind, so every window works by it; what is done differently (a bag's
 * slots, an NPC's choices) a window tells of itself:
 *
 *   padSpots()         more to choose than its buttons: [{ key, x, y, w, h, ...}] from the window's corner, with
 *                      act (the lower button; a click when there is none), drop (the upper one), grab (the left one:
 *                      what it carries), put (what goes on a button of the controller: {type, action}), hints ([button, words]) and list (the window's chief things: where it begins)
 *   padMove(way, key)  where that direction leads from there: a key, true (it did something itself), or nothing: the nearest
 *   padHome()          the key to begin at
 *   padTab(d)          the next or last tab (L1 / R1)
 *
 * With the left stick walking, a touch of it gives the buttons back to the game with the window still open, and the D-pad
 * takes them again. Pressing the right stick in brings up a cursor for everything else, which that stick moves, and
 * puts it away again (so does choosing with the D-pad). A mouse or a keyboard ends all of it until the
 * controller is used again.
 */
import { PAD, PadReader, towards, nearestTo, drawFrame, drawHints, pageBox } from './padkit.js';
import { PadKeys, typeable } from './padkeys.js';
import { onScreen, ownThings, doingOf } from '../../ui/kit/lookplaces.js';
import { UI_W, UI_H, UI_SCALE, snapPx } from '../../render/view.js';
import { saveControls } from '../controls.js';
import { sfx } from '../../data/audio.js';

/** Windows that stand in a corner of the screen and aren't gone into. */
const ASIDE = ['minimap', 'questalarm', 'energybar', 'partyhp'];
const ARMS = [PAD.UP, PAD.DOWN, PAD.LEFT, PAD.RIGHT];
/** The buttons a window takes from the game. */
const TAKES = new Set([PAD.CROSS, PAD.CIRCLE, PAD.SQUARE, PAD.TRIANGLE, PAD.L1, PAD.R1, ...ARMS]);
const FACE = new Set([PAD.CROSS, PAD.CIRCLE, PAD.SQUARE, PAD.TRIANGLE]);
/** After a question is answered the next may be on its way: as long the buttons aren't the game's yet (ms). */
const GRACE = 450, CURSOR_SPEED = 620;
const ESC = { key: 'Escape', type: 'keydown', preventDefault() {}, stopImmediatePropagation() {} }, ENTER = { ...ESC, key: 'Enter' };

export class GamePad {
  constructor(game) {
    this.g = game; this.pad = new PadReader(); this.keys = new PadKeys();
    this.on = false; this.focus = false; this.win = null; this.sel = null; this.taken = new Set(); this.stick = false;
    this.was = new WeakMap();   // window -> the key it was left at
    this.cursor = null; this.graceTo = 0; this.usedAt = -Infinity; this.newest = 0;
    addEventListener('pointermove', (e) => { if (e.isTrusted && (e.movementX || e.movementY)) this.rest(); }, true);
    addEventListener('keydown', (e) => { if (e.isTrusted) this.rest(); }, true);
    // a text box that comes up by a button of the controller brings the keyboard for it
    addEventListener('focusin', (e) => { if (this.on && performance.now() - this.usedAt < 1200 && typeable(e.target) && !this.counting(e.target) && !document.querySelector('.modal-overlay')) this.keys.open(e.target, this.pad.family); });
  }
  get wm() { return this.g.windows; }
  /** The mouse or the keyboard is being used: nothing of this shows. */
  rest() { this.on = false; this.cursor = null; }
  skip(w) { return w.padSkip || ASIDE.some((k) => this.wm.wins[k] === w) || this.wm.skin?.(w); }
  open() { return this.wm.order.filter((w) => !this.skip(w)); }

  /** What the controller is for now: { menu } the bar's open menu, { win }, or null. */
  target() {
    const wm = this.wm, modal = wm.modal, all = this.open();
    const over = all.filter((w) => w.overDialogs).pop();
    if (over) return over;
    if (modal) return this.skip(modal) ? null : modal;
    if (!this.g.inCashShop && this.g.statusBar?.menu) return this.menuWin();
    return all[all.length - 1] || null;
  }
  /** The bar's menu, made to look like a window. */
  menuWin() {
    const sb = this.g.statusBar, m = sb.menu;
    if (this.menuOf !== m) {
      this.menuOf = m;
      this.menuAs = { barMenu: true, modal: true, buttons: m.buttons, lookName: sb.lookName, get lookPart() { return sb.lookWin.lookPart; } };
    }
    return this.menuAs;
  }

  /** A frame of the controller (PadInput asks before the game reads it). After it: taken, the buttons, and stick, that aren't the game's. */
  step(p) {
    const wm = this.wm, pad = this.pad, now = performance.now();
    if (!p || !wm?.W) { this.taken.clear(); this.stick = false; pad.read(null); return; }
    const w = this.target(), walks = (this.g.controls?.padMove || 'ls') === 'ls', all = !!w?.modal || !!this.g.inCashShop;
    pad.read(p, all || !walks || this.keys.shown || !!document.querySelector('.modal-overlay'));
    for (const b of [...this.taken]) if (!pad.held.has(b)) this.taken.delete(b);
    this.stick = false;
    if (pad.used) { this.on = true; if (pad.pressed.size) this.usedAt = now; }
    if (!this.on) return;
    const take = (only = null) => { for (const b of pad.pressed) if (!only || only.has(b)) this.taken.add(b); };

    if (this.keys.shown) { take(); this.stick = true; this.keys.step(pad); return; }
    if (pageBox(pad, this.keys)) { take(); this.stick = true; return; }
    if (pad.pressed.has(PAD.R3)) { this.taken.add(PAD.R3); pad.pressed.delete(PAD.R3); this.toggleCursor(); }
    this.moveCursor(now);

    if (w !== this.win) {
      // one just opened is gone into at once; one that was under it is as it was left
      if (this.win && this.sel) this.was.set(this.win, this.sel.key);
      this.win = w; this.sel = null; this.putting = null; pad.fresh = true; pad.go = null;
      if (w && (all || (w.openedSeq || 0) > this.newest || this.focus)) this.focus = true;
      this.newest = Math.max(this.newest, w?.openedSeq || 0);
    }
    if (!w) {
      this.focus = false;
      if (now < this.graceTo) take(FACE);
      if (this.cursor && this.byCursor(null)) { take(TAKES); return; }
      this.openMenu(take);
      return;
    }
    if (all) { this.focus = true; this.stick = true; }
    else if (walks && Math.hypot(...pad.left) > 0.5) this.focus = false;
    if (!this.focus) {
      if (this.cursor && this.byCursor(w)) { take(TAKES); return; }
      if (![...pad.pressed].some((b) => ARMS.includes(b))) return;
      this.focus = true; pad.go = null; this.cursor = null;   // (the first press shows where you are)
    }
    take(all ? null : this.open().length > 1 ? new Set([...TAKES, PAD.L2, PAD.R2]) : TAKES);
    if (this.cursor) { if (pad.go) { this.sel = nearestTo({ ...this.cursor, w: 0, h: 0 }, this.spots(w)); this.cursor = null; this.point(); } else { this.byCursor(w); return; } }

    const spots = this.spots(w);
    if (!this.sel || !(this.sel = spots.find((s) => s.key === this.sel.key) || (this.sel.win === w ? nearestTo(this.sel, spots) : null))) {
      const home = this.was.get(w) ?? w.padHome?.();
      this.sel = spots.find((s) => s.key === home) || spots.find((s) => s.list) || spots[0] || null;
      if (this.sel) this.sel.win = w;
      this.point();
    }
    if (this.putting) { take(); this.put(); return; }
    if (this.sel?.put && pad.pressed.has(PAD.L3)) this.taken.add(PAD.L3);
    if (pad.go) this.move(w, pad.go, spots);
    for (const b of pad.pressed) { if (this.press(w, b)) break; }
  }

  // ------------------------------------------------------------------ what there is
  /** Everything to choose in a window, each with where it is on the screen. */
  spots(w) {
    const out = [], win = w.barMenu ? this.g.statusBar.lookWin : w, sb = this.g.statusBar;
    const add = (s, r) => { const at = onScreen(w.lookName, win, r); if (at) out.push({ ...s, ...at, lx: r.x + r.w / 2, ly: r.y + r.h / 2, win: w }); };
    if (!w.barMenu) for (const s of w.padSpots?.() || []) add(s, s);
    w.buttons.forEach((b, i) => {
      if (!b.visible || !b.enabled || b === w.closeBtn || b.padSkip) return;
      const r = b.rect();
      if (!r.w) return;
      add({ key: `b${i}`, button: b }, w.barMenu ? { ...r, x: r.x + sb.ox - win.x, y: r.y - win.y } : r);
    });
    if (!w.barMenu) {
      for (const [i, f] of (w.textFields?.() || []).entries()) {
        if (f.gone || !f.el.isConnected) continue;
        out.push({ key: `f${i}`, field: f, x: f.rect.x - 2, y: f.rect.y - 1, w: f.rect.w, h: f.rect.h + 2, win: w, hints: this.fieldHints(w, f) });
      }
      // (what a look has added; its tabs where L1 and R1 don't turn them)
      for (const o of ownThings(w.lookName, w)) if (!/^tab-/.test(o.does) || !(w.padTab || w.nextTab)) out.push({ ...o, key: `o${o.id}`, win: w, tap: true });
    } else {
      // (and what it has added to this menu)
      const on = sb.menu?.name === 'GameMenu' ? 'menu' : 'shortcut';
      for (const o of ownThings(w.lookName, win)) if (o.at === on) out.push({ ...o, key: `o${o.id}`, win: w, tap: true });
    }
    return out.filter((s) => s.x + s.w > 0 && s.y + s.h > 0 && s.x < UI_W && s.y < UI_H);
  }
  /** Whether a text box is for a number the D-pad can count to: { min, max }, or null. */
  counting(el) {
    const w = this.target();
    if (!w || w.barMenu || !(w.textFields?.() || []).some((f) => f.el === el)) return null;
    if (w.kind === 'quantity') return { min: w.opts?.min ?? 1, max: w.opts?.max ?? 1e9 };
    return w.d?.type === 3 && w.field ? { min: w.d.min, max: w.d.max } : null;
  }
  fieldHints(w, f) {
    const n = this.counting(f.el);
    return n ? [[20, 'Less / more'], [21, '10 at a time'], ...(n.max < 1e8 ? [[PAD.TRIANGLE, `All (${n.max})`]] : []), [PAD.CROSS, 'OK']] : [[PAD.CROSS, 'Type']];
  }

  // ------------------------------------------------------------------ going about
  move(w, way, spots) {
    const s = this.sel, n = s?.field && this.counting(s.field.el);
    if (n && (way === 'left' || way === 'right')) { this.count(s.field, n, (way === 'left' ? -1 : 1) * (this.pad.turns > 25 ? 10 : 1)); return; }
    let to = w.padMove?.(way, s?.key);
    if (to === true) { this.sel = null; if (s) this.was.set(w, s.key); return; }
    if (to !== undefined && to !== null) to = this.spots(w).find((x) => x.key === to);
    to ||= s && towards(s, spots, way);
    if (!to) { if ((way === 'up' || way === 'down') && w.wheel) { const d = way === 'up' ? -1 : 1; for (let i = 0; i < (w.d ? 3 : 1); i++) w.wheel(d); } return; }
    if (to.key === s?.key && to.button === undefined) { this.sel = to; this.point(); return; }
    this.sel = to; to.win = w;
    sfx.play('UI/BtMouseOver');
    this.point();
  }
  /** The mouse goes where the chosen thing is: what shows under a mouse (a lit button, an item's box) shows for it. */
  point() {
    const s = this.sel;
    if (!s) return;
    const x = s.x + s.w / 2, y = s.y + s.h / 2;
    if (s.win?.barMenu) {
      const sb = this.g.statusBar;
      if (s.tap) sb.pointer('move', x, y); else sb.pointer('move', -1, -1);
      for (const b of s.win.buttons) b.hover = b === s.button;
    } else this.wm.pointer('move', x, y);
  }
  count(f, n, d) {
    const v = Math.max(n.min, Math.min(n.max, (Number(f.value) || 0) + d));
    f.value = String(v); f.el.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }
  tab(w, d) {
    if (w.padTab) { w.padTab(d); sfx.play('UI/Tab'); } else if (d > 0 && w.nextTab) { w.nextTab(); sfx.play('UI/Tab'); } else return;
    this.sel = null; this.was.delete(w);
  }

  // ------------------------------------------------------------------ the buttons
  /** True when what there is may have changed by it. */
  press(w, b) {
    const s = this.sel, wm = this.wm, n = s?.field && this.counting(s.field.el);
    if (w.modal) this.graceTo = performance.now() + GRACE;
    if (b === PAD.CROSS) {
      if (wm.carry) { this.point(); wm.placeCarry(s.x + s.w / 2, s.y + s.h / 2); return true; }
      if (!s) { if (typeof w.key === 'function') w.key(ENTER); return true; }
      if (n) w.key?.(ENTER);
      else if (s.field) this.keys.open(s.field.el, this.pad.family);
      else if (s.act) s.act();
      else this.click(s);
      return true;
    }
    if (b === PAD.CIRCLE) { this.back(w); return true; }
    if (b === PAD.TRIANGLE) {
      if (wm.carry) { const c = wm.carry; wm.carry = null; c.source?.dropOutside?.(c, 0, 0); return true; }
      if (n && n.max < 1e8) { this.count(s.field, n, n.max); return false; }
      if (s?.drop) { s.drop(); return true; }
      return false;
    }
    if (b === PAD.L3 && s?.put) { this.putting = s.put; return true; }
    if (b === PAD.SQUARE) {
      if (s?.put && !s.grab) { this.putting = s.put; return true; }
      if (wm.carry || !s?.grab) return false;
      s.grab();
      if (wm.carry) Object.assign(wm.carry, { source: w, x: s.x + s.w / 2, y: s.y + s.h / 2, at: performance.now(), sticky: true });
      this.point();
      return true;
    }
    if (b === PAD.L1 || b === PAD.R1) { const d = b === PAD.L1 ? -1 : 1; if (n) this.count(s.field, n, d * 10); else this.tab(w, d); return false; }
    if (b === PAD.L2 || b === PAD.R2) {
      const all = this.open();
      if (all.length < 2 || w.modal) return false;
      // round the open windows: R2 to the one longest out of use, L2 back to the one before
      wm.raise(b === PAD.R2 ? all[0] : all[all.length - 2]);
      return true;
    }
    return false;
  }
  /** A skill or an item waits for the button it is to go on: the next one pressed (the right one: none). */
  put() {
    const c = this.g.controls;
    for (const b of this.pad.pressed) {
      const at = this.putting;
      this.putting = null;
      if (b === PAD.CIRCLE || (ARMS.includes(b) && c.padMove === 'dpad')) return;
      for (const [k, v] of Object.entries(c.pad)) if (v?.type === at.type && v.action === at.action) delete c.pad[k];   // (on one button only)
      c.pad[b] = { ...at };
      saveControls(c); sfx.play('UI/DragEnd');
      return;
    }
  }
  click(s) {
    const x = s.x + s.w / 2, y = s.y + s.h / 2, wm = this.wm;
    if (s.button) {
      // (a look may have it do something else)
      const sb = this.g.statusBar, instead = doingOf(s.win.lookName, s.win.barMenu ? sb.lookWin : s.win, s.button);
      if (instead) sb.doOwn(instead, { x, y }); else s.button.onClick();
      return;
    }
    if (s.win.barMenu) { const sb = this.g.statusBar; sb.pointer('down', x, y); sb.pointer('up', x, y); return; }
    wm.lastDown = null;
    wm.pointer('down', x, y); wm.pointer('up', x, y);
  }
  /** Out of it: what is carried goes back first; then as Escape does, and a window Escape doesn't close closes as by its button. */
  back(w) {
    const wm = this.wm;
    if (w.barMenu) { this.g.statusBar.menu = null; return; }
    if (wm.carry) { wm.carry = null; return; }
    if (wm.keyHolder === w) { w.key?.(ENTER); return; }
    if (w.padBack) w.padBack();
    else if (typeof w.key === 'function' && w.key.length) w.key(ESC);
    else if (w.close) w.close();
    else if (w.keepOnEscape) { if (w.closeBtn?.visible && w.closeBtn.enabled) w.closeBtn.onClick(); }
    else if (!w.modal) { sfx.play('UI/MenuUp'); wm.close(w); }
  }
  /** Nothing open: the D-pad's up and down arms, where nothing is put on them, bring up the bar's two menus. */
  openMenu(take) {
    const g = this.g, c = g.controls, sb = g.statusBar;
    if (c?.padMove === 'dpad' || g.inCashShop || g.uiLocked || g.uiDisabled || !sb || sb.hidden || this.wm.modal) return;
    for (const [arm, name] of [[PAD.UP, 'ShortCut'], [PAD.DOWN, 'GameMenu']]) {
      if (!this.pad.pressed.has(arm) || c?.pad?.[arm]) continue;
      sb.openMenu(name); take(new Set([arm]));
      return;
    }
  }

  // ------------------------------------------------------------------ the cursor
  toggleCursor() {
    if (this.cursor) { this.cursor = null; this.point(); return; }
    const s = this.focus && this.sel, c = s ? { x: s.x + s.w / 2, y: s.y + s.h / 2 } : this.lastCursor || { x: UI_W / 2, y: UI_H / 2 };
    this.cursor = this.lastCursor = { x: Math.max(0, Math.min(UI_W - 1, c.x)), y: Math.max(0, Math.min(UI_H - 1, c.y)) };
    this.route('move', this.cursor.x, this.cursor.y);
  }
  moveCursor(now) {
    const [x, y] = this.pad.right, far = Math.hypot(x, y), dt = Math.min(0.05, (now - (this.cursorT || now)) / 1000);
    this.cursorT = now;
    if (this.cursor && far > 0.2) {
      const c = this.cursor, v = CURSOR_SPEED * Math.min(1, (far - 0.15) / 0.85) ** 1.6 * dt / far;
      c.x = Math.max(0, Math.min(UI_W - 1, c.x + x * v)); c.y = Math.max(0, Math.min(UI_H - 1, c.y + y * v));
      this.lastCursor = c;
      this.route('move', c.x, c.y);
    }
    if (this.cursorDown && !this.pad.held.has(PAD.CROSS)) { this.cursorDown = false; const c = this.cursor || this.lastCursor; this.route('up', c.x, c.y); }
  }
  /** As the mouse does: the windows first, then the bar; what neither takes is the field's. */
  route(type, x, y, dy = 0) { return this.wm.pointer(type, x, y, dy) || (!this.g.inCashShop && !!this.g.statusBar?.pointer(type, x, y)); }
  onField(c) { return this.g.unzoom(c.x * UI_SCALE, c.y * UI_SCALE); }
  npcUnder(c) { const g = this.g, [x, y] = this.onField(c), at = [x + snapPx(g.cam.x), y + snapPx(g.cam.y)]; return g.map && (g.npcIconAt(...at) || g.npcAt(...at)); }
  /** What the buttons do with who is under the cursor: with an NPC a player stands before, Cross talks and Square is the player's. */
  cursorHints() {
    const g = this.g, c = this.cursor;
    if (g.inCashShop || this.wm.top(c.x, c.y) || g.statusBar?.contains(c.x, c.y)) return null;
    const p = this.onField(c), npc = this.npcUnder(c), who = g.playerAt(...p);
    if (npc) return [[PAD.CROSS, 'Talk'], ...(who ? [[PAD.SQUARE, 'Menu']] : [])];
    return who ? [[PAD.CROSS, 'Info'], [PAD.SQUARE, 'Menu']] : g.player && g.hitsChar(g.player, ...p) ? [[PAD.CROSS, 'Info']] : null;
  }
  /** The buttons while the cursor is up. True when they were its. */
  byCursor(w) {
    const c = this.cursor, { pressed } = this.pad;
    if (!pressed.size) return false;
    const t = this.wm.top(c.x, c.y), g = this.g;   // (what has nothing to do there is left to the game)
    if (pressed.has(PAD.CROSS)) {
      this.cursorDown = true;
      if (!this.route('down', c.x, c.y)) { this.g.input.clicks.push({ x: c.x * UI_SCALE, y: c.y * UI_SCALE }); if (!this.g.inCashShop && !this.npcUnder(c)) this.g.doubleAt([c.x, c.y], this.onField(c)); }   // (an NPC, a character, a shop: as a double-click)
    } else if (pressed.has(PAD.TRIANGLE)) { if (!t) return false; this.wm.lastDown = null; for (let i = 0; i < 2; i++) { this.wm.pointer('down', c.x, c.y); this.wm.pointer('up', c.x, c.y); } }
    else if (pressed.has(PAD.SQUARE)) { const p = this.onField(c); if (!t && !g.vfx?.buffAt(c.x, c.y) && (g.inCashShop || !g.playerAt(...p))) return false; g.rightAt([c.x, c.y], p); }
    else if (pressed.has(PAD.CIRCLE)) { if (!w) return false; this.back(w); }
    else if (t && (pressed.has(PAD.L1) || pressed.has(PAD.R1))) this.wm.pointer('wheel', c.x, c.y, pressed.has(PAD.L1) ? -100 : 100);
    else return false;
    return true;
  }

  // ------------------------------------------------------------------ drawing (over all the windows)
  draw(ctx) {
    if (!this.on || !this.pad.family || document.hidden) return;
    const s = this.sel, w = this.win;
    if (this.cursor) {
      const n = this.wm.B?.Cursor?.['0'], f = n?.['0'] || n, im = f && this.wm.image(f);
      if (im) ctx.drawImage(im, Math.round(this.cursor.x - (f.origin?.[0] || 0)), Math.round(this.cursor.y - (f.origin?.[1] || 0)));
      else { ctx.fillStyle = '#ffd34d'; ctx.beginPath(); ctx.arc(this.cursor.x, this.cursor.y, 4, 0, 7); ctx.fill(); }
      drawHints(ctx, this.pad.family, this.cursorHints(), { ...this.cursor, w: 20, h: 20 }, UI_W, UI_H);
      return;
    }
    if (!w || !this.focus || !s || this.keys.shown || !(w.barMenu ? this.g.statusBar.menu : this.wm.order.includes(w))) return;
    // (where it is now: a window may have moved)
    const at = this.spots(w).find((x) => x.key === s.key);
    if (!at) return;
    Object.assign(s, { x: at.x, y: at.y, w: at.w, h: at.h, hints: at.hints, act: at.act, drop: at.drop, grab: at.grab, put: at.put });
    drawFrame(ctx, s);
    const c = this.wm.carry;
    drawHints(ctx, this.pad.family, c ? [[PAD.CROSS, 'Put here'], ...(c.kind === 'item' && typeof c.tab === 'number' ? [[PAD.TRIANGLE, 'Drop']] : []), [PAD.CIRCLE, 'Put back']] : this.putting ? [[22, 'Press the button for it'], [PAD.CIRCLE, 'Never mind']] : s.hints, s, UI_W, UI_H);
  }
}
