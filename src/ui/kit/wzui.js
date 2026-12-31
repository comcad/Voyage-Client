import { fieldPlace } from './lookplaces.js';
import { isCanvas, frames } from '../../data/assets.js';
import { Anim } from '../../world/anim.js';
import { UI_W } from '../../render/view.js';
import { fontFor, glyphs, hasEmoji } from '../../social/emoji.js';
import { unspaced, word } from '../../data/locale.js';

/**
 * Minimal canvas UI built from UI.wz sprites, like the v83 client:
 *   WzButton  - node with normal / mouseOver / pressed / disabled (/ keyFocused) frame lists
 *   WzSprite  - one canvas or an animation
 *   TextField - a real <input> laid over the canvas (keeps IME, paste, password managers)
 * Coordinates are in the 800x600 login space; `origin` is honoured like the client does.
 */

export class WzSprite {
  constructor(node, x = 0, y = 0, { loop = true, alpha = 1 } = {}) {
    this.anim = new Anim(node, loop); this.x = x; this.y = y; this.alpha = alpha; this.visible = true;
  }
  frames() { return this.anim.frames; }
  update(ms) { this.anim.update(ms); }
  draw(ctx, assets, ox = 0, oy = 0) {
    const n = this.anim.node;
    const img = n && this.visible ? assets.image(n) : null;
    if (!img) return;
    const o = n.origin || [0, 0];
    ctx.save();
    ctx.globalAlpha *= this.alpha * this.anim.alpha;   // inside a fading dialog too
    if (this.anim.blend) ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(img, Math.round(this.x + ox - o[0]), Math.round(this.y + oy - o[1]));
    ctx.restore();
  }
}

/** MOBILE UI: how far (interface pixels) outside its art a button still takes a tap. */
export const TAP_PAD = 6;
/** The visible button whose art is nearest (x, y), within pad of it, or null (taps on small buttons with a finger). */
export function nearButton(buttons, x, y, pad = TAP_PAD) {
  let best = null, bd = pad + 1;
  for (const b of buttons) {
    if (!b?.visible) continue;
    const r = b.rect();
    if (!r.w || !r.h) continue;
    const d = Math.max(r.x - x, 0, x - (r.x + r.w - 1), r.y - y, y - (r.y + r.h - 1));
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

export class WzButton {
  constructor(node, x, y, onClick) {
    this.node = node; this.x = x; this.y = y; this.onClick = onClick;
    this.enabled = true; this.visible = true; this.hover = false; this.down = false; this.focused = false;
    this.anims = {};
    // state animations play once and hold their last frame (e.g. a world tag swings, then hangs still)
    // the keyboard-focus art (e.g. a bobbing leaf) loops
    for (const s of ['normal', 'mouseOver', 'pressed', 'disabled', 'keyFocused']) if (node?.[s]) this.anims[s] = new Anim(firstFrames(node[s]), s === 'keyFocused');
  }
  get state() {
    if (this.forceState) return this.forceState;
    if (!this.enabled) return 'disabled';
    if (this.down && this.hover) return 'pressed';
    if (this.hover) return 'mouseOver';
    if (this.focused && this.anims.keyFocused) return 'keyFocused';
    return 'normal';
  }
  frames() { return Object.values(this.anims).flatMap((a) => a.frames); }
  rect() {
    const n = this.anims.normal?.node || this.anims[this.state]?.node;
    const o = n?.origin || [0, 0];
    return { x: this.x - o[0], y: this.y - o[1], w: n?._w || 0, h: n?._h || 0 };
  }
  hit(px, py) {
    if (!this.visible) return false;
    const r = this.rect();
    return px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
  }
  update(ms) {
    const a = this.anims[this.state] || this.anims.normal;
    if (a !== this.shown) { a?.reset(); this.shown = a; } // replay on every state change
    a?.update(ms);
  }
  draw(ctx, assets) {
    if (!this.visible) return;
    const st = this.state, ring = this.focusRing && st === 'keyFocused';
    const put = (a) => {
      const n = a?.node, img = n && assets.image(n);
      if (!img) return;
      // fixedOrigin: every state sits where the normal state does (for art whose states disagree)
      const o = (this.fixedOrigin && a !== this.anims.keyFocused ? this.anims.normal?.node?.origin : n.origin) || [0, 0];
      const x = Math.round(this.x - o[0]), y = Math.round(this.y - o[1]);
      // sharp: a picture made for how large the canvas is (emojipicker.js: faceFor)
      const k = this.sharp ? Math.abs(ctx.getTransform().a) : 1, fine = k === 1 ? null : this.sharp(n, Math.round(n._w * k));
      if (fine) ctx.drawImage(fine, x, y, n._w, n._h); else ctx.drawImage(img, x, y);
    };
    put((ring ? this.anims.normal : this.anims[st]) || this.anims.normal);
    if (ring) put(this.anims.keyFocused);   // an outline-only focus frame goes over the button
  }
}

/** A state node is either a canvas list ("0","1"...) or a canvas itself. */
function firstFrames(node) {
  if (isCanvas(node)) return node;
  if (frames(node).some(isCanvas)) return node;
  return frames(node)[0] || node;
}

export class TextField {
  /**
   * autocomplete: what the browser may fill in. Only the login screen's ID box is a 'username'; every other text box
   * (chat, whispers, shop and trade chat, dialogs...) is 'off', so the browser's saved logins don't pop up over it.
   */
  constructor(layer, x, y, w, h, { password = false, max = 12, color = '#000', font = '12px Arial', autocomplete = null } = {}) {
    this.rect = { x, y, w, h };
    this.el = document.createElement('input');
    this.el.type = password ? 'password' : 'text';
    this.el.maxLength = max;
    this.el.autocomplete = autocomplete || (password ? 'current-password' : 'off');
    this.el.autocapitalize = 'off'; this.el.autocorrect = 'off';
    this.el.spellcheck = false;
    Object.assign(this.el.style, {
      position: 'absolute', background: 'transparent', border: 'none', outline: 'none', padding: '0 3px',
      color, font, caretColor: color, margin: 0,
    });
    layer.append(this.el);
  }
  get value() { return this.el.value; }
  set value(v) { this.el.value = v; }
  focus() { this.el.focus(); }
  show(v) { this.el.style.display = v ? '' : 'none'; }
  remove() { this.el.remove(); }
  /** Place the input over its canvas rect, given the canvas' on-screen box and scale (sy: the height's, when stretched). */
  layout(box, scale, sy = scale * TextField.stretchY) {
    const { w, h } = this.rect, [x, y, big, gone] = fieldPlace(this.rect.x, this.rect.y);
    if (big !== 1) { scale *= big; sy *= big; }
    if (gone !== !!this.gone) { this.gone = gone; this.el.style.visibility = gone ? 'hidden' : ''; }
    Object.assign(this.el.style, {
      left: `${box.left + (x * scale) / big}px`, top: `${box.top + (y * sy) / big}px`,
      width: `${w * scale}px`, height: `${h * sy}px`, fontSize: `${Math.max(9, 12 * Math.min(scale, sy))}px`,
    });
  }
}
/** How much taller than wide the game canvas is drawn (FIT TO SCREEN stretches it); set by Game. */
TextField.stretchY = 1;

/** Draws text the way the client's UI does: small Arial with an optional 1px dark outline. */
export function uiText(ctx, text, x, y, { color = '#fff', size = 12, align = 'left', bold = false, outline = null, base = 'top', font = null } = {}) {
  ctx.save();
  ctx.font = fontFor(text, `${bold ? 'bold ' : ''}${size}px ${font ? `${font}, ` : ''}Arial, "Segoe UI", sans-serif`);
  // (some browsers begin a line with a heart or the like at x, however it is aligned; its width they get right)
  if (align !== 'left' && hasEmoji(text)) { x -= ctx.measureText(text).width / (align === 'center' ? 2 : 1); align = 'left'; }
  ctx.textAlign = align; ctx.textBaseline = base;
  if (outline) { ctx.lineWidth = 3; ctx.strokeStyle = outline; ctx.strokeText(text, x, y); }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Seconds under a minute, m:ss under an hour, then hours. */
export function timeLeft(ms) {
  const s = Math.ceil(ms / 1000);
  if (s >= 3600) return `${Math.floor(s / 3600)}h`;
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s);
}
/** A number over an icon or a bar: bold white with a black outline, centred on x. */
export function overlayText(ctx, text, x, y, base) {
  uiText(ctx, text, x, y, { bold: true, size: 11, align: 'center', base, outline: '#000' });
}

/** Word-wrap helper for dialog text. */
export function wrapText(ctx, text, width, size = 12) {
  ctx.save(); ctx.font = fontFor(text, `${size}px Arial`);
  const out = [];
  for (const para of String(word(text)).split('\n')) {
    let line = '';
    for (const next of para.split(' ')) {
      const t = line ? `${line} ${next}` : next;
      if (ctx.measureText(t).width > width && line) { out.push(line); line = next; } else line = t;
      // (emojis come in long runs without a space, and so does some writing: broken where the line ends)
      if (ctx.measureText(line).width > width && (hasEmoji(line) || unspaced(line))) {
        const all = glyphs(line);
        line = '';
        for (const g of all) { if (line && ctx.measureText(line + g).width > width) { out.push(line); line = ''; } line += g; }
      }
    }
    out.push(line);
  }
  ctx.restore();
  return out;
}

/**
 * Input widgets drawn like the client's: a text box placed over the canvas, and a drop-down ComboBox.
 */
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
