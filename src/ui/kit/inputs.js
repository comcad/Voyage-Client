/**
 * Input widgets drawn like the client's: a text box placed over the canvas, and a drop-down ComboBox.
 */
import { TextField } from './wzui.js';
import { UI_W } from '../../render/view.js';

/** An edit box for a Cash Shop dialog: Arial 12 black, the text `margin` px in from the box's left edge. */
export function editBox(shop, w, h, max, margin = 0) {
  const f = new TextField(shop.mgr.game.statusBar.layer, 0, 0, w, h, { color: '#000', max });
  f.el.style.padding = `0 ${margin}px`;
  return f;
}
/** Keep an edit box over its place (x, y) in a dialog. */
export function placeBox(win, f, x, y) {
  f.rect.x = win.x + x; f.rect.y = win.y + y;
  f.layout({ left: 0, top: 0 }, win.mgr.game.canvas.clientWidth / UI_W);
}

/**
 * A combo box: the box from Basic.img/ComboBox4 (the left cap, the middle tiled, the end with the arrow; normal,
 * mouseOver, pressed while the list is open, selected after it is shut by the box) with the chosen text at (3, 3),
 * and its drop-down list 1px over the box's bottom edge: 16px rows, a frame round the background, the row under
 * the mouse (or keys) filled and its text white. A row is picked when the button comes up on it.
 */
export class ComboBox {
  constructor(mgr, art, x, y, w, h, items, colors, font = { face: 'Arial', size: 12, hoverText: '#fff', listDy: 0 }) {
    Object.assign(this, { mgr, art, x, y, w, h, items, colors, font });
    this.value = 0; this.hover = 0; this.open = false; this.state = 'normal'; this.inside = false; this.pressedAt = 0;
  }
  get listY() { return this.y + this.h - 1; }
  get listH() { return this.items.length * 16 + 1; }
  inBox(lx, ly) { return lx >= this.x && lx < this.x + this.w && ly >= this.y && ly < this.y + this.h; }
  inList(lx, ly) { return this.open && lx >= this.x && lx < this.x + this.w && ly >= this.listY && ly < this.listY + this.listH; }
  rowAt(ly) { return Math.max(0, Math.min(this.items.length - 1, Math.floor((ly - this.listY) / 16))); }
  /** A click on the box (or Left / Right / Down while it has the focus) opens the list, or shuts it. */
  toggle() {
    this.pressedAt = performance.now(); this.state = 'pressed';
    if (!this.open) { this.open = true; this.hover = this.value; } else { this.state = 'selected'; this.open = false; }
  }
  pick(i) { this.open = false; this.value = i; }
  move(lx, ly) {
    const inside = this.inBox(lx, ly);
    if (inside && !this.inside) this.state = 'mouseOver';
    else if (!inside && this.inside && this.state === 'mouseOver') this.state = 'normal';
    this.inside = inside;
    if (this.inList(lx, ly)) this.hover = this.rowAt(ly);
  }
  /** Keys while it has the focus; true when used. */
  key(k) {
    if (!this.open) { if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowDown') { this.toggle(); return true; } return false; }
    if (k === 'ArrowUp') this.hover = Math.max(0, this.hover - 1);
    else if (k === 'ArrowDown') this.hover = Math.min(this.items.length - 1, this.hover + 1);
    else if (k === 'Enter') this.pick(this.hover);
    else return false;
    return true;
  }
  draw(ctx) {
    if (this.state === 'pressed' && !this.open && performance.now() - this.pressedAt > 300) this.state = 'normal';
    const S = this.art?.[this.items.length ? this.state : 'disabled'] || this.art?.normal, im = (n) => this.mgr.image(n);
    const l = im(S?.[0]), m = im(S?.[1]), r = im(S?.[2]);
    if (!l || !m || !r) return;
    ctx.drawImage(l, this.x, this.y);
    let x = this.x + l.width;
    for (let n = Math.floor((this.w - l.width - r.width - 1) / m.width); n > 0; n--, x += m.width) ctx.drawImage(m, x, this.y);
    ctx.drawImage(r, x, this.y);
    const t = this.items[this.value];
    if (t) this.text(ctx, t, this.w - r.width, this.x + 3, this.y + 3, '#000');
  }
  /** Text in the box's font, cut to `width` with "..". */
  text(ctx, t, width, x, y, color) {
    ctx.save(); ctx.font = `${this.font.size}px ${this.font.face}, Arial, sans-serif`; ctx.textBaseline = 'top'; ctx.textAlign = 'left'; ctx.fillStyle = color;
    if (ctx.measureText(t).width > width) { while (t && ctx.measureText(`${t}..`).width > width) t = t.slice(0, -1); t += '..'; }
    ctx.fillText(t, x, y);
    ctx.restore();
  }
  drawList(ctx) {
    if (!this.open) return;
    const { x, w, colors: c } = this, y = this.listY, h = this.listH;
    ctx.fillStyle = c.frame; ctx.fillRect(x, y, w - 1, h);
    ctx.fillStyle = c.back; ctx.fillRect(x + 1, y + 1, w - 3, h - 2);
    this.items.forEach((t, i) => {
      const on = i === this.hover;
      if (on) { ctx.fillStyle = c.hover; ctx.fillRect(x + 1, y + i * 16 + 1, w - 2, 15); }
      if (t) this.text(ctx, t, w - 18, x + 7, y + i * 16 + 1 + (this.font.listDy || 0), on ? this.font.hoverText : '#000');
    });
  }
}
