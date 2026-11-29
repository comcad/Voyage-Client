import { isCanvas, frames } from '../../data/assets.js';
import { Anim } from '../../world/anim.js';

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
      ctx.drawImage(img, Math.round(this.x - o[0]), Math.round(this.y - o[1]));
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
    const { x, y, w, h } = this.rect;
    Object.assign(this.el.style, {
      left: `${box.left + x * scale}px`, top: `${box.top + y * sy}px`,
      width: `${w * scale}px`, height: `${h * sy}px`, fontSize: `${Math.max(9, 12 * Math.min(scale, sy))}px`,
    });
  }
}
/** How much taller than wide the game canvas is drawn (FIT TO SCREEN stretches it); set by Game. */
TextField.stretchY = 1;

/** Draws text the way the client's UI does: small Arial with an optional 1px dark outline. */
export function uiText(ctx, text, x, y, { color = '#fff', size = 12, align = 'left', bold = false, outline = null, base = 'top', font = null } = {}) {
  ctx.save();
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${font ? `${font}, ` : ''}Arial, "Segoe UI", sans-serif`;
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
  ctx.save(); ctx.font = `${size}px Arial`;
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (ctx.measureText(t).width > width && line) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  ctx.restore();
  return out;
}
