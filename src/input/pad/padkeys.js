/**
 * Typing with a controller: a small keyboard over the page for the text box that is chosen. The D-pad picks a key and the
 * lower button presses it; it types into the box as a real keyboard would, each key told of first, so a box that takes only
 * some keys goes on doing so. L2 and R2 make it smaller and larger, which is kept. A key on a real keyboard puts it away.
 */
import { PAD, buttonName } from './padkit.js';

const ABC = ['1234567890', 'qwertyuiop', 'asdfghjkl-', 'zxcvbnm_.@'], SIGNS = ['1234567890', '!?#$%&*()+', '-_=/\\|:;\'"', '<>[]{}~^,.'];
const LAST = [['shift', 'Shift', 2], ['signs', '#+=', 2], ['space', 'Space', 2], ['back', 'Delete', 2], ['enter', 'Enter', 2]], COLS = 10;
const SIZES = [0.6, 0.8, 1, 1.25, 1.5, 1.8, 2.2, 2.7], KEPT = 'maple.padKeys';
const sizeKept = () => { try { const n = Number(localStorage.getItem(KEPT)); return SIZES.includes(n) ? n : 1; } catch { return 1; } };
const KINDS = new Set(['text', 'password', 'search', 'number', 'email', 'tel', 'url']);
export const typeable = (n) => (n instanceof HTMLTextAreaElement || (n instanceof HTMLInputElement && KINDS.has(n.type))) && !n.readOnly && !n.disabled;

const CSS = `
#pad-keys { position: fixed; left: 50%; bottom: 10px; transform: translateX(-50%); transform-origin: 50% 100%; z-index: 2147483000; display: none; width: min(560px, 96vw); box-sizing: border-box; padding: 10px;
  border-radius: 10px; border: 1px solid #ffd34d; background: rgba(17, 22, 38, 0.96); color: #fff; font: 600 16px/1 Arial, sans-serif; user-select: none; -webkit-user-select: none; }
#pad-keys.up { bottom: auto; top: 10px; transform-origin: 50% 0; }
#pad-keys .said { height: 30px; line-height: 30px; margin-bottom: 8px; padding: 0 10px; border-radius: 5px; background: #070a14; white-space: pre; overflow: hidden; font-weight: 400; }
#pad-keys .said::after { content: ''; display: inline-block; width: 2px; height: 16px; margin-left: 2px; vertical-align: -3px; background: #ffd34d; }
#pad-keys .all { display: grid; grid-template-columns: repeat(${COLS}, 1fr); gap: 4px; }
#pad-keys .all div { height: 34px; line-height: 34px; text-align: center; border-radius: 5px; background: #2b3145; }
#pad-keys .all div.f { background: #1e2436; font-size: 13px; }
#pad-keys .all div.lit { background: #53618f; }
#pad-keys .all div.on { background: #ffd34d; color: #141828; }
#pad-keys .help { margin-top: 8px; white-space: pre; text-align: center; color: #aab3cc; font-size: 12px; font-weight: 400; }
.pad-on:focus { outline: 3px solid #ffd34d !important; outline-offset: 2px; }
`;

export class PadKeys {
  constructor() {
    this.box = null; this.row = 1; this.col = 0; this.shift = false; this.signs = false;
    this.size = 1;
    addEventListener('resize', () => { if (this.box) this.fit(); });
    addEventListener('keydown', (e) => { if (e.isTrusted) this.close(); }, true);
  }
  get shown() { return !!this.box; }
  /** enter: what Enter does in place of telling the box of the key. */
  open(box, family = 'xbox', enter = null) {
    if (!this.el) {
      const style = document.createElement('style');
      style.textContent = CSS; document.head.append(style);
      this.el = document.createElement('div'); this.el.id = 'pad-keys';
      // (it can be clicked too, and the text box keeps its place)
      for (const t of ['pointerdown', 'pointerup', 'mousedown', 'click']) this.el.addEventListener(t, (e) => {
        e.preventDefault(); e.stopPropagation();
        const k = t === 'click' && e.target.dataset?.at;
        if (k) { [this.row, this.col] = k.split(',').map(Number); this.press(); }
      });
    }
    document.body.append(this.el);
    this.family = family; this.enter = enter; this.size = sizeKept();
    if (this.box !== box) { this.box = box; this.row = 1; this.col = 0; this.shift = this.signs = false; }
    if (document.activeElement !== box) box.focus({ preventScroll: true });
    const r = box.getBoundingClientRect();
    this.el.classList.toggle('up', r.top + r.height / 2 > innerHeight / 2);
    this.el.style.display = 'block';
    this.render();
  }
  /** As large as was chosen, and no larger than the page has room for. */
  fit() { const most = Math.min((innerWidth - 12) / this.el.offsetWidth, (innerHeight - 20) / this.el.offsetHeight), k = Math.min(this.size, most); this.el.style.transform = `translateX(-50%) scale(${k})`; return most; }
  /** One size smaller (-1) or larger (1). */
  resize(d) {
    const most = this.fit();
    let i = SIZES.indexOf(this.size);
    while (d < 0 && i > 0 && SIZES[i - 1] >= most) i--;   // (one that had no room is as the largest that has)
    if (d > 0 && this.size >= most) return;
    this.size = SIZES[Math.max(0, Math.min(SIZES.length - 1, i + d))];
    try { localStorage.setItem(KEPT, this.size); } catch { /* not kept */ }
    this.fit();
  }
  close() { if (!this.box) return; this.box = null; this.enter = null; this.el.style.display = 'none'; }

  keysOf(row) {
    const rows = this.signs ? SIGNS : ABC;
    if (row < rows.length) return [...rows[row]].map((c, i) => ({ text: this.shift ? c.toUpperCase() : c, at: i, wide: 1 }));
    let at = 0;
    return LAST.map(([does, text, wide]) => { const k = { does, text, at, wide }; at += wide; return k; });
  }
  get key() { return this.keysOf(this.row).find((k) => this.col >= k.at && this.col < k.at + k.wide); }
  render() {
    const on = this.key, out = [], n = (b) => buttonName(this.family, b), div = (cls, text) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; return d; };
    for (let r = 0; r <= ABC.length; r++) for (const k of this.keysOf(r)) {
      const d = div(`${k.does ? 'f' : ''}${(k.does === 'shift' && this.shift) || (k.does === 'signs' && this.signs) ? ' lit' : ''}${r === this.row && k.at === on.at ? ' on' : ''}`, k.text);
      d.style.gridColumn = `span ${k.wide}`; d.dataset.at = `${r},${k.at}`; out.push(d);
    }
    const all = div('all', ''), v = this.box.value;
    all.append(...out);
    this.el.replaceChildren(div('said', (this.box.type === 'password' ? '\u2022'.repeat(v.length) : v).slice(-48)), all,
      div('help', `${n(PAD.CROSS)} press    ${n(PAD.SQUARE)} delete    ${n(PAD.TRIANGLE)} space    ${n(PAD.L1)} shift    ${n(PAD.OPTIONS)} enter    ${n(PAD.L2)} ${n(PAD.R2)} size    ${n(PAD.CIRCLE)} close`));
    this.fit();
  }

  /** A frame of the controller, which is all the keyboard's while it is open. */
  step(pad) {
    if (!this.box?.isConnected) { this.close(); return; }
    if (pad.go === 'up' || pad.go === 'down') { this.row = (this.row + (pad.go === 'up' ? ABC.length : 1)) % (ABC.length + 1); this.render(); }
    else if (pad.go) { const k = this.key; this.col = ((pad.go === 'left' ? k.at - 1 : k.at + k.wide) + COLS) % COLS; this.render(); }
    for (const b of pad.pressed) {
      if (b === PAD.CIRCLE) { this.close(); return; }
      if (b === PAD.L2 || b === PAD.R2) { this.resize(b === PAD.L2 ? -1 : 1); continue; }
      if (b === PAD.CROSS) this.press();
      else this.act({ [PAD.SQUARE]: 'back', [PAD.TRIANGLE]: 'space', [PAD.L1]: 'shift', [PAD.R1]: 'signs', [PAD.OPTIONS]: 'enter' }[b]);
      if (!this.box) return;
    }
  }
  press() { const k = this.key; if (k.does) this.act(k.does); else this.type(k.text); }
  act(a) {
    if (a === 'shift') this.shift = !this.shift;
    else if (a === 'signs') this.signs = !this.signs;
    else if (a === 'space') { this.type(' '); return; }
    else if (a === 'back') { if (this.tell('Backspace')) this.put(this.box.value.slice(0, -1)); }
    else if (a === 'enter') { const b = this.box, f = this.enter; this.close(); if (f) f(); else if (b.isConnected) this.tell('Enter', b); return; }
    if (this.box) this.render();
  }
  type(c) {
    const b = this.box;
    if (!this.tell(c)) { this.close(); return; }   // (a box with keys of its own, the PIN's, has those up now)
    if (b.maxLength < 0 || b.value.length < b.maxLength) this.put(b.value + c);
    this.render();
  }
  put(v) { this.box.value = v; this.box.dispatchEvent(new InputEvent('input', { bubbles: true })); }
  tell(key, b = this.box) {
    const o = { key, bubbles: true, cancelable: true }, goes = b.dispatchEvent(new KeyboardEvent('keydown', o));
    b.dispatchEvent(new KeyboardEvent('keyup', o));
    return goes && b.isConnected;
  }
}
