/**
 * The game in another language. Voyage-Editor publishes a language into the assets' customs folder:
 *   Locale/languages.img        which there are: { <id>: { code, name, first } }; id 1 is the game's own English, changed
 *   Locale/<id>/<a file>.img    the words changed in that file (String/Mob.img), by where they are: { "100100/name": "..." }
 *   Locale/<id>/Server.img      what the game server says (NPCs' scripts, notices), by the English: { "Hello, {1}!": "..." }
 *   Locale/<id>/Client.img      the client's own words, the same way
 * None of it changes a file of the assets: it is laid over what they say as each is read (assets.js), as the server's
 * lines come in (net/channel.js), and as the client's own are drawn. The English changed goes first, the language over it.
 *
 * Which one: ?lang=<code>, else the one picked in System Option, else the one everybody starts in, else the browser's.
 */
import { config } from '../app/config.js';
import { settings } from '../app/settings.js';

const DIR = 'Locale', INDEX = `${DIR}/languages.img`, ENGLISH = '1';
const PLACE = /\{(\d{1,2})\}/g;
/** What stands between the parts of what an NPC says: ends of lines, choices, and the codes for colours at either end. */
const BETWEEN = /(\\r\\n|\\n|\r\n|\n|\r|#L\d+#|#l)/;
const EDGE = /^(?:\\r\\n|\\n|#[bdegklnr](?![a-z])|#L\d+#|\s)+|(?:\\r\\n|\\n|#[bdegklnr]|\s)+$/g;
/** The least letters in a row a line with places in it needs, for it to be told from others. */
const LEAST = 3, KEPT = 4000, RUN = 12;

const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isIn = (v) => /\p{L}/u.test(v);
/** A text without what is around its words: [before, the words, after]. */
export function core(text) {
  let a = 0, b = text.length;
  EDGE.lastIndex = 0;
  for (const m of text.matchAll(EDGE)) { if (m.index === 0) a = m[0].length; else if (m.index + m[0].length === text.length) b = m.index; }
  return a >= b ? [text, '', ''] : [text.slice(0, a), text.slice(a, b), text.slice(b)];
}

/** Texts found by what they say in English, those with places ({1}, {2}) for what changes among them. */
export class Words {
  constructor(lists, names = null) {
    this.exact = new Map(); this.lines = []; this.kept = new Map(); this.names = names;
    for (const list of lists) for (const [from, to] of Object.entries(list || {})) if (typeof to === 'string' && to !== '') this.exact.set(core(from)[1] || from, core(to)[1] || to);
    for (const [from, to] of this.exact) {
      const parts = from.split(PLACE);   // (words, a place's number, words ...)
      if (parts.length < 3) continue;
      const words = parts.filter((_, i) => i % 2 === 0), most = words.reduce((a, b) => (b.length > a.length ? b : a), '');
      if (!new RegExp(`\\p{L}{${LEAST}}`, 'u').test(most)) continue;
      const at = parts.filter((_, i) => i % 2 === 1);
      this.lines.push({ most, at, to, letters: words.join('').length, is: new RegExp(`^${parts.map((p, i) => (i % 2 ? '([\\s\\S]*?)' : escaped(p))).join('')}$`) });
    }
    this.lines.sort((a, b) => b.letters - a.letters);   // (the one that says the most of it)
  }
  get size() { return this.exact.size; }
  /** What a text says in the language; the same text when nothing is known of it. */
  say(text) {
    if (typeof text !== 'string' || !text || !this.exact.size) return text;
    let out = this.kept.get(text);
    if (out === undefined) {
      out = this.find(text, 0);
      if (this.kept.size >= KEPT) this.kept.clear();
      this.kept.set(text, out);
    }
    return out;
  }
  one(text, some, deep) {
    const hit = this.exact.get(text);
    if (hit !== undefined) return hit;
    for (const l of some) {
      const m = l.is.exec(text);
      if (!m) continue;
      const got = {};
      l.at.forEach((n, i) => { const v = m[i + 1]; got[n] = isIn(v) ? this.names?.get(v) ?? (deep < 3 ? this.find(v, deep + 1) : v) : v; });
      return l.to.replace(PLACE, (all, n) => got[n] ?? all);
    }
    return null;
  }
  find(text, deep) {
    if (!isIn(text)) return text;
    const some = this.lines.filter((l) => text.includes(l.most)), [a, words, b] = core(text), whole = this.one(words, some, deep);
    if (whole !== null) return a + whole + b;
    // put together from more than one: the longest run of its parts that is known, then on from there
    const parts = text.split(BETWEEN);
    if (parts.length < 2) return text;
    let out = '';
    for (let i = 0; i < parts.length;) {
      let hit = null, j = Math.min(parts.length, i + RUN);
      if (isIn(parts[i]) && !(i % 2)) for (; j > i; j--) { const [x, w, y] = core(parts.slice(i, j).join('')), s = w ? this.one(w, some, deep) : null; if (s !== null) { hit = x + s + y; break; } }
      if (hit === null) { out += parts[i]; i++; } else { out += hit; i = j; }
    }
    return out;
  }
}

/** The language the game is in: `layers`, the ids laid over the assets' text in order; `all`: [[code, name]]. */
export const locale = { id: ENGLISH, code: 'en', layers: [], all: [], server: null, client: null, names: new Map() };

const addressOf = (rel) => `/assets/${rel}.json?v=${config.custom?.[rel] || ''}`;
const file = (rel) => (config.custom?.[rel] ? fetch(addressOf(rel)).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null));
const base = (code) => String(code).toLowerCase().split(/[-_]/)[0], same = (a, b) => String(a).toLowerCase().replace('_', '-') === String(b).toLowerCase().replace('_', '-');

/** Which of `list` ([[id, { code, first }]]) is meant by what was asked for, picked, set or the browser's. */
export function pickLanguage(list, asked, picked, browser) {
  const by = (code) => list.find(([, l]) => same(l.code, code)) || list.find(([, l]) => base(l.code) === base(code));
  for (const code of [asked, picked]) { const hit = code && by(code); if (hit) return hit; }
  const first = list.find(([, l]) => l.first);
  if (first) return first;
  for (const code of browser) { const hit = by(code); if (hit) return hit; }
  return list.find(([id]) => id === ENGLISH);
}

/** Finds the language to play in and what it says for the server and the client; before anything else is read. */
export async function loadLocale() {
  const index = await file(INDEX);
  if (!index) return;
  const list = Object.entries(index).filter(([k, l]) => /^\d+$/.test(k) && l && typeof l.code === 'string');
  if (!list.some(([id]) => id === ENGLISH)) list.unshift([ENGLISH, { code: 'en', name: 'English' }]);
  const [id, l] = pickLanguage(list, new URLSearchParams(location.search).get('lang'), settings.language, navigator.languages || [navigator.language || 'en']);
  Object.assign(locale, { id, code: l.code, all: list.map(([, o]) => [o.code, o.name || o.code]), layers: id === ENGLISH ? [ENGLISH] : [ENGLISH, id] });
  document.documentElement.lang = l.code;
  const [server, client] = await Promise.all(['Server', 'Client'].map((n) => Promise.all(locale.layers.map((k) => file(`${DIR}/${k}/${n}.img`)))));
  const words = (lists) => { const w = new Words(lists, locale.names); return w.size ? w : null; };
  locale.server = words(server); locale.client = words(client);
  if (locale.client) dressPage(locale.client);
}

/** What the languages say of an asset file, to be laid over it: read along with it; null when they say nothing. */
export function layersFor(path) {
  const some = locale.layers.map((id) => `${DIR}/${id}/${path}`).filter((rel) => config.custom?.[rel]);
  return some.length ? Promise.all(some.map(file)) : null;
}
/** The asset file a published language's file is of ("Locale/2/String/Mob.img": "String/Mob.img"), or itself. */
export const fileUnder = (rel) => (/^Locale\/\d+\/(.+)$/.exec(rel) || [rel, rel])[1];

/** Lays them over a file's tree: only where it has a text already, and, for [before, after], while that is what it says. Names are kept, for the server's lines that say them. */
export function layOver(tree, layers) {
  for (const layer of layers) for (const at in layer) {
    const keys = at.split('/'), last = keys.pop(), [was, to] = Array.isArray(layer[at]) ? layer[at] : [null, layer[at]];
    let n = tree;
    for (const k of keys) { n = n?.[k]; if (!n || typeof n !== 'object') break; }
    if (!n || typeof n !== 'object' || typeof n[last] !== 'string' || typeof to !== 'string' || (was !== null && was !== n[last])) continue;
    if (last === 'name' || last === 'mapName' || last === 'streetName') locale.names.set(n[last], to);
    n[last] = to;
  }
  return tree;
}

/** What the server says, in the language. */
export const said = (text) => (locale.server ? locale.server.say(text) : text);
/** The client's own words, in the language: for what is broken into lines before it is drawn. */
export const word = (text) => (locale.client ? locale.client.say(text) : text);

/** The server's lines among what comes in, by what each tells: the notices that players write themselves stay as they are. */
const SAYS = {
  notice: ([n, ...rest]) => ([0, 1, 4, 5, 6, 7].includes(n?.type) ? [{ ...n, msg: said(n.msg) }, ...rest] : [n, ...rest]),
  npcTalk: ([d, ...rest]) => [{ ...d, text: said(d.text) }, ...rest],
  family: ([d, ...rest]) => [d?.op === 'privileges' ? { ...d, list: d.list.map((p) => ({ ...p, name: said(p.name), desc: said(p.desc) })) } : d, ...rest],
  serverNotice: (a) => a.map(said), yellowTip: (a) => a.map(said), police: (a) => a.map(said), scriptProgress: (a) => a.map(said), guideSay: (a) => a.map(said),
  hint: (a) => a.map((v) => (v && typeof v === 'object' ? { ...v, text: said(v.text) } : said(v))), weather: (a) => a.map(said),
};
export function inLanguage(name, args) {
  if (locale.client && !SCENERY.test(name)) for (const a of args) meet(a, 0);
  return locale.server && Object.hasOwn(SAYS, name) ? SAYS[name](args) : args;
}

/** Who somebody is called: a player, pet or guild named like one of the client's words ("Hero") keeps the name. */
const people = new Set(), SCENERY = /mob|npc|move|drop|reactor|hp|damage|stat|mist|door/i, CALLED = /name|owner|leader|master|from|sender|guild|alliance|title/i;
export const known = (name) => { if (locale.client?.exact.has(name)) people.add(name); };
function meet(v, deep) {
  if (!v || typeof v !== 'object' || deep > 3) return;
  for (const k in v) { const x = v[k]; if (typeof x === 'string') { if (CALLED.test(k)) known(x); } else if (x && typeof x === 'object' && !ArrayBuffer.isView(x)) meet(x, deep + 1); }
}
/** Draws or measures what isn't to be looked up: what players write, and what is in the language already but comes in pieces. */
let asItIs = 0;
export function asIs(draw) { asItIs++; try { return draw(); } finally { asItIs--; } }

/** The client's words as they are drawn and measured, and those of the page around the game (its boxes, the phone's buttons). */
function dressPage(words) {
  const P = CanvasRenderingContext2D.prototype;
  for (const k of ['fillText', 'strokeText', 'measureText']) { const was = P[k]; P[k] = function (text, ...a) { return was.call(this, typeof text === 'string' && !asItIs && !people.has(text) ? words.say(text) : text, ...a); }; }
  const own = 'input, textarea, script, style, [contenteditable], [data-said]';   // (what players write is theirs)
  const text = (n) => { const v = n.data, m = v.trim(); if (!m || n.parentElement?.closest(own)) return; const to = words.say(m); if (to !== m) n.data = v.replace(m, () => to); };
  const named = (el) => { for (const k of ['title', 'placeholder', 'aria-label']) { const v = el.getAttribute?.(k); if (v) { const to = words.say(v); if (to !== v) el.setAttribute(k, to); } } };
  const all = (n) => {
    if (n.nodeType === 3) { text(n); return; }
    if (n.nodeType !== 1) return;
    named(n); for (const el of n.querySelectorAll('[title], [placeholder], [aria-label]')) named(el);
    const walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); while (walk.nextNode()) text(walk.currentNode);
  };
  all(document.body);
  new MutationObserver((list) => { for (const m of list) if (m.type === 'characterData') text(m.target); else for (const n of m.addedNodes) all(n); }).observe(document.body, { childList: true, subtree: true, characterData: true });
}

/** Writing whose words have no spaces between them (Chinese, Japanese, Thai): a line of it can end after any letter. */
const NO_SPACES = /[\u0e00-\u0eff\u3000-\u30ff\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
export const unspaced = (text) => NO_SPACES.test(text);
/** A paragraph's lines no wider than `width`, in the font set: broken at spaces, or anywhere in writing without them. */
export function linesOf(ctx, text, width) {
  const out = [];
  let line = '';
  for (const next of text.split(' ')) {
    const t = line ? `${line} ${next}` : next;
    if (line && ctx.measureText(t).width > width) { out.push(line); line = next; } else line = t;
    if (!unspaced(line) || ctx.measureText(line).width <= width) continue;
    const all = [...line]; line = '';
    for (const c of all) { if (line && ctx.measureText(line + c).width > width) { out.push(line); line = ''; } line += c; }
  }
  out.push(line);
  return out;
}
