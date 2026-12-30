/**
 * The emoji button at the end of a chat line and the list that rises over it: the ones used last, then every group.
 * Page elements, so the emojis are the player's own system's. A click puts one where the cursor is and leaves the list
 * open for more; it closes with a click elsewhere, Escape, or as the line is sent.
 */
import { EMOJI_FONTS, EMOJI_GROUPS, insertEmoji, limitField } from '../../social/emoji.js';

const RECENT_KEY = 'maple.emoji', RECENT_MAX = 18;
const face = (skin, line, ink, more = '') => `<svg viewBox="0 0 16 16"${more}><circle cx="8" cy="8" r="6.7" fill="${skin}" stroke="${line}"/><circle cx="5.7" cy="6.5" r="1" fill="${ink}"/><circle cx="10.3" cy="6.5" r="1" fill="${ink}"/>`
  + `<path d="M4.6 9.3a3.8 3.8 0 0 0 6.8 0z" fill="${ink}"/></svg>`;
const FACE = face('#ffd34d', '#8a5a10', '#5a3608');
/** The bar's button, drawn on the canvas: its pictures, which a look can change (own/UI/Voyage.img). */
export const EMOJI_FILE = 'UI/Voyage.img';
const drawn = new Map();
/**
 * One of them as sharp as the canvas is, `size` of its pixels wide: the pictures are for a canvas that has one to each
 * of the game's. Null while it is being made, and for a picture that isn't the client's own.
 */
export function faceFor(node, size) {
  const own = /^UI\/Voyage\.img\/BtEmoji\/(\w+)\/0\.png$/.exec(node._canvas), key = `${own?.[1]} ${size}`;
  if (!own) return null;
  if (!drawn.has(key)) {
    const img = new Image(), more = ` xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"`;
    drawn.set(key, img);
    img.lookKey = node._canvas;   // (as Assets has it, for a look's rules)
    img.src = `data:image/svg+xml,${encodeURIComponent(own[1] === 'normal' ? face('#ffd34d', '#8a5a10', '#5a3608', `${more} opacity="0.85"`) : face('#ffec56', '#9b6512', '#653c09', more))}`;
  }
  const img = drawn.get(key);
  return img.complete && img.naturalWidth ? img : null;
}
// sizes in em: the list grows with the interface it stands in. Its look is the chat target list's
const CSS = `
.emo-btn { position: absolute; padding: 0; margin: 0; border: 0; background: none; line-height: 0; cursor: inherit; opacity: 0.85; }
.emo-btn svg { width: 100%; height: 100%; display: block; }
.emo-btn:hover, .emo-btn.emo-on { opacity: 1; filter: brightness(1.12); }
.emo-list { position: absolute; display: none; box-sizing: border-box; width: 19.6em; height: 15em; padding: 0 0.3em 0.3em; overflow-y: auto; overscroll-behavior: contain;
  background: #315574; border: 1px solid #9aa3ab; box-shadow: inset 0 0 0 1px #6d7d8a; color: #fff; user-select: none; -webkit-user-select: none; z-index: 5;
  scrollbar-width: thin; scrollbar-color: #9ab4c8 transparent; }
.emo-list.emo-open { display: block; }
.emo-list h4 { margin: 0; padding: 0.55em 0.3em 0.25em; font: bold 0.85em Arial, sans-serif; color: #cfe3f2; }
.emo-grid { display: grid; grid-template-columns: repeat(9, 1fr); }
.emo-grid span { display: grid; place-items: center; height: 1.6em; font: 1.3em/1 ${EMOJI_FONTS}, sans-serif; border-radius: 0.15em; cursor: inherit; }
.emo-grid span:hover { background: #569ab8; }
.emo-list.emo-full .emo-grid { opacity: 0.45; }
`;

function recent() {
  try { const l = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(l) ? l.filter((e) => typeof e === 'string').slice(0, RECENT_MAX) : []; } catch { return []; }
}

export class EmojiPicker {
  /**
   * field: the chat line's input; btnHost / listHost: where the button and the list go; cls: a class of the list's
   * own; tap(node, fn): how a press is listened for; keepFocus: a pick leaves the line as it was, focused or not (a
   * phone's keyboard stays down), where a mouse's puts the cursor in it. No btnHost: the button is on the canvas and is
   * someone else's, who calls toggle; onBtn(e) says whether a press is on it.
   */
  constructor({ field, btnHost = null, listHost, cls = '', btnCls = '', tap = (n, fn) => n.addEventListener('click', fn), keepFocus = false, onBtn = () => false }) {
    if (!document.getElementById('emoji-css')) document.head.append(Object.assign(document.createElement('style'), { id: 'emoji-css', textContent: CSS }));
    this.field = field; this.keepFocus = keepFocus;
    this.btn = btnHost && Object.assign(document.createElement('button'), { type: 'button', className: `emo-btn ${btnCls}`, title: 'Emojis', tabIndex: -1, innerHTML: FACE });
    this.list = Object.assign(document.createElement('div'), { className: `emo-list ${cls}` });
    this.list.dataset.scroll = 'y';
    btnHost?.append(this.btn); listHost.append(this.list);
    limitField(field);
    field.addEventListener('input', () => this.list.classList.remove('emo-full'));
    for (const n of [this.btn, this.list].filter(Boolean)) {
      // the chat line keeps the cursor, and nothing here reaches the game under it
      n.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
      for (const t of ['pointerdown', 'pointerup', 'mouseup', 'dblclick', 'wheel', 'contextmenu']) n.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    }
    if (this.btn) tap(this.btn, () => this.toggle());
    tap(this.list, (e) => { const s = e.target.closest?.('.emo-grid span'); if (s) this.pick(s.textContent); });
    this.away = (e) => { if (!this.list.contains(e.target) && !this.btn?.contains(e.target) && e.target !== this.field && !onBtn(e)) this.close(); };
  }
  get open() { return this.list.classList.contains('emo-open'); }
  toggle() { if (this.open) this.close(); else this.show(); }
  show() {
    this.fill();
    this.list.classList.remove('emo-full');
    this.list.classList.add('emo-open'); this.btn?.classList.add('emo-on');
    this.list.scrollTop = 0;
    addEventListener('pointerdown', this.away, true);
    if (!this.keepFocus) this.field.focus();
  }
  close() {
    if (!this.open) return;
    this.list.classList.remove('emo-open'); this.btn?.classList.remove('emo-on');
    removeEventListener('pointerdown', this.away, true);
  }
  /** The groups once, and the ones used last afresh each time it opens. */
  fill() {
    const group = (name, items) => {
      const h = document.createElement('h4'), g = document.createElement('div');
      h.textContent = name; g.className = 'emo-grid';
      for (const { emoji, code } of items) { const s = document.createElement('span'); s.textContent = emoji; if (code) s.title = `:${code}:`; g.append(s); }
      return [h, g];
    };
    if (!this.filled) { this.filled = true; this.list.append(...EMOJI_GROUPS.flatMap((g) => group(g.name, g.list))); }
    for (const n of this.last || []) n.remove();
    const used = recent();
    this.last = used.length ? group('Used last', used.map((emoji) => ({ emoji }))) : [];
    this.list.prepend(...this.last);
  }
  pick(emoji) {
    // (no room left in the line: the list fades until something is taken out)
    if (!insertEmoji(this.field, emoji)) { this.list.classList.add('emo-full'); return; }
    if (!this.keepFocus) this.field.focus();
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([emoji, ...recent().filter((e) => e !== emoji)].slice(0, RECENT_MAX))); } catch { /* not kept */ }
  }
}
