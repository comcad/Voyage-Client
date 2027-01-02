/**
 * The login screens with a controller. One that is connected is found by itself (a browser tells of it at its first button):
 * the D-pad or the left stick goes from thing to thing, the lower button presses, the right one goes back, and a text box
 * brings a keyboard to type with. A mouse or a real keyboard puts the frame away until the controller is used again.
 *
 * A step or a dialog (login-scene.js) can tell of more than its buttons and text boxes, and where to begin:
 *   padSpots() [{ key, x, y, w, h, act, chosen (as the frame comes to it), hints }], padHome() a key or a button, padStage()
 *   (another one: begin anew; null: wait), padMove(way, key), padBack(), padEnter() (Enter on the keyboard; the box to go on with)
 */
import { PAD, PadReader, firstPad, towards, nearestTo, drawFrame, drawHints, pageBox } from '../../input/pad/padkit.js';
import { PadKeys } from '../../input/pad/padkeys.js';
import { onScreen } from '../kit/lookplaces.js';
import { sfx } from '../../data/audio.js';

const W = 800, H = 600;

export class LoginPad {
  constructor(scene) {
    this.s = scene; this.pad = new PadReader(); this.keys = new PadKeys(); this.on = false; this.sel = null; this.layer = null; this.stage = undefined;
    const signal = scene.listening.signal;
    addEventListener('gamepadconnected', () => { this.on = true; }, { signal });
    addEventListener('pointermove', (e) => { if (e.isTrusted && (e.movementX || e.movementY)) this.on = false; }, { signal, capture: true });
    addEventListener('keydown', (e) => { if (e.isTrusted) this.on = false; }, { signal, capture: true });
  }

  /** Everything to choose on the layer on top, where it is on the 800x600 the windows are placed on. */
  spots(top) {
    const s = this.s, out = [], V = s.view, name = s.lookName(), di = s.dialogs.length - 1, win = s.lookWin(di >= 0 ? `dialog${di}` : `main${s.camTarget}`);
    const add = (spot, r, side = false) => {
      const at = onScreen(name, side ? s.lookWin('over') : win, r);
      if (at) out.push({ ...spot, ...at, x: at.x - (side ? V.ox / V.z : 0) });
    };
    for (const r of top.padSpots?.() || []) add(r, r);
    (top.buttons || []).forEach((b, i) => { const r = b.rect(); if (b.visible && b.enabled && r.w) add({ key: `b${i}`, button: b }, r, di < 0 && !!s.screen?.over?.includes(b)); });
    if (!top.padSpots) (top.hotspots || []).forEach((r, i) => add({ key: `h${i}` }, r));
    const box = s.canvas.getBoundingClientRect(), k = V.w / box.width, m = V.h / box.height;
    s.fields.forEach((f, i) => {
      // (one under a dialog isn't the dialog's, which says whose its own is)
      if (f.hidden || f.gone || f.el.style.display === 'none' || (di >= 0 && f.padLayer !== top)) return;
      const r = f.el.getBoundingClientRect();
      out.push({ key: `f${i}`, field: f, x: ((r.left - box.left) * k - V.ox) / V.z, y: ((r.top - box.top) * m - V.oy) / V.z, w: (r.width * k) / V.z, h: (r.height * m) / V.z });
    });
    return out.filter((r) => r.x + r.w > -V.ox / V.z && r.y + r.h > 0 && r.y < H);
  }

  step() {
    const s = this.s, pad = this.pad, p = firstPad();
    pad.read(p, true);
    if (!p) { this.keys.close(); this.on = false; return; }
    if (pad.used) this.on = true;
    if (!this.on) return;
    if (this.keys.shown) { this.keys.step(pad); return; }
    if (pageBox(pad, this.keys)) return;
    const top = s.topLayer();
    if (!top || (s.panning() && !s.dialogs.length)) return;
    const stage = top.padStage?.();
    if (top !== this.layer || (stage !== undefined && stage !== null && stage !== this.stage)) { this.layer = top; this.sel = null; }
    if (stage !== undefined) { if (stage === null) { this.sel = null; return; } this.stage = stage; }
    const spots = this.spots(top);
    const now = this.sel && spots.find((r) => r.key === this.sel.key && r.button === this.sel.button);
    if (now) this.sel = now; else this.choose((this.sel && nearestTo(this.sel, spots)) || this.home(top, spots), true);
    if (pad.go) this.move(top, pad.go, spots);
    if (pad.pressed.has(PAD.CROSS)) this.press(top);
    else if (pad.pressed.has(PAD.CIRCLE)) this.back(top);
    else if (pad.pressed.has(PAD.OPTIONS)) top.onEnter?.();
    else if (pad.pressed.has(PAD.TRIANGLE)) this.sel?.drop?.();
  }
  home(top, spots) {
    const h = top.padHome?.();
    return (h && spots.find((r) => r.key === h || r.button === h || r.field === h)) || spots[0] || null;
  }
  choose(r, quiet = false) {
    this.sel = r;
    if (!r) return;
    if (!quiet) sfx.play('UI/BtMouseOver');
    r.chosen?.();
    this.point();
  }
  /** The mouse goes there too, so that a button shows it is the one. */
  point() { const s = this.s, r = this.sel; s.holding = false; s.point({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, false); const was = s.hovered; s.hovered = r.button || was; s.hover(); }
  move(top, way, spots) {
    const r = this.sel, key = top.padMove?.(way, r?.key);
    if (key) { const to = this.spots(top).find((x) => x.key === key); if (to) { this.choose(to); return; } }
    const to = r && towards(r, spots, way);
    if (to) this.choose(to);
    else if (top.onWheel && (way === 'up' || way === 'down')) top.onWheel(way === 'up' ? -1 : 1);
  }
  press(top) {
    const r = this.sel, s = this.s, b = r?.button;
    if (!r) { top.onEnter?.(); return; }
    if (r.field) {
      if (r.field.padOwn) { r.field.padOwn(); return; }
      const type = (f) => this.keys.open(f.el, this.pad.family, top.padEnter ? () => { const next = top.padEnter(); if (next) setTimeout(() => type(next), 0); } : null);
      type(r.field);
    } else if (b) {
      sfx.play(b.downSound || b.sound || 'UI/BtMouseClick');
      if (b.alsoSound) sfx.play(b.alsoSound);
      (b.padAct || b.onClick)?.();
    } else if (r.act) r.act();
    else { this.point(); top.onPointer?.(s.mouse.x, s.mouse.y); }
  }
  back(top) {
    if (top.padBack) top.padBack();
    else if (top.onEscape) top.onEscape();
    else if (this.s.dialogs.length) { const b = top.buttons?.filter((x) => x.visible && x.enabled) || []; b[b.length - 1]?.onClick?.(); }
  }

  /** Over everything, on the 800x600 the windows are placed on. */
  draw(ctx) {
    const s = this.s, r = this.sel;
    if (!this.on || !r || this.keys.shown || this.layer !== s.topLayer() || (s.panning() && !s.dialogs.length)) return;
    const d = s.dialogs[s.dialogs.length - 1];
    if (d?.slide && d.fade === undefined && d.t < 250) return;   // (still sliding in)
    drawFrame(ctx, r);
    drawHints(ctx, this.pad.family, r.hints, r, W, H);
  }
}
