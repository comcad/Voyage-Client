import { config } from '../../app/config.js';
import { loadPlaces, hasPlaces, layOut } from './lookplaces.js';

/**
 * A look for the UI made in the editor changes pictures, which come in as any customs file does, and the colours the
 * client itself writes and fills boxes in, which are in a file of their own: UI/CustomUI.img, { every, windows: {
 * <window>: { "#000000": "#ffffff" } } }, each colour with the one drawn in its place. While a window is drawn
 * (wearing(its name)) its canvas swaps them. With no such file in the customs folder none of this is there at all.
 *
 * What it moves, hides, resizes or adds in a window (places) is lookplaces.js's.
 *
 * The login is no window of the UI's: it has the colours of the login screen (UI/CustomLogin.img / colours) and its rules.
 *
 * MOBILE UI is HTML, so a look changes its style sheets: mobile / colours is the same kind of list for every colour in
 * them, and mobile / rules has what a piece is given of its own, by the selector its sheet has it under
 * (".mh-tab.mh-on": { fill, ink, edge... }, see ruleCss). They come after the client's own sheets with the same
 * selectors, so whatever a look doesn't say (a tab picked, a button held down) stays as it was.
 */
const FILE = 'UI/CustomUI.img', LOGIN = 'UI/CustomLogin.img', COLOUR = /^(#[0-9a-f]{6}|rgba?\([0-9., ]{5,40}\))$/i;
let look = null, now = null;
const maps = new Map(), written = new Map();

/** Reads the look's colours, when there are some. */
export async function loadLook(assets) {
  look = null; maps.clear();
  const [t, login] = await Promise.all([FILE, LOGIN].map((f) => (config.custom?.[f] ? assets.json(f).catch(() => null) : null)));
  // (what is moved or changed on a step of the login goes by the same rules as a window's)
  const steps = Object.fromEntries(Object.entries(login?.screens || {}).filter(([, s]) => s?.pieces || s?.layers).map(([k, s]) => [`Login.${k}`, { pieces: s.pieces, layers: s.layers }])), has = (o) => !!o && typeof o === 'object';
  if (has(login?.colours) || Object.keys(steps).length) look = { every: {}, windows: {}, mobile: {}, login: login.colours || {} };
  await loadPlaces({ ...(has(t?.places) ? t.places : null), ...steps }, assets);
  if (!t || !['every', 'windows', 'mobile', 'places'].some((k) => t[k] && typeof t[k] === 'object')) return;
  look = { every: t.every || {}, windows: t.windows || {}, mobile: t.mobile || {}, login: login?.colours || {} };
  // (the loader puts the folder in front of a picture's name; the rules have it as the file does)
  if (look.mobile.rules) mobileRules(JSON.parse(JSON.stringify(look.mobile.rules).replaceAll('"UI/_custom/', '"_custom/')), (pic) => `${assets.base}/UI/${pic}?v=${encodeURIComponent(config.custom[FILE])}`);
}
export const hasLook = () => !!look;
function mapOf(name) {
  if (!maps.has(name)) {
    const m = new Map(Object.entries(name === 'Login' ? look.login : { ...look.every, ...look.windows[name] }).filter(([, to]) => typeof to === 'string' && COLOUR.test(to)));
    maps.set(name, m.size ? m : null);
  }
  return maps.get(name);
}
/** From here on, drawing is window `name`'s (null: nobody's). */
export function wearing(name) { if (look) now = name === null ? null : mapOf(name || ''); }

let pen = null;
/** A colour written as the canvas gives it back ("#rrggbb", or "rgba(r, g, b, a)"), by which a look has it. */
function plain(c) {
  let w = written.get(c);
  if (w === undefined) {
    pen ??= document.createElement('canvas').getContext('2d');
    pen.fillStyle = '#000'; pen.fillStyle = c; w = pen.fillStyle;
    if (written.size > 3000) written.clear();
    written.set(c, w);
  }
  return w;
}
/** A colour as window `name` has it. */
export function colourIn(name, c) { return (look && mapOf(name)?.get(plain(c))) || c; }

/** The colour of what is typed in window `name`'s text boxes ("typed" in its colours): `c`, or what the look writes that in, when it says none. */
export function typedIn(name, c) { return (look && mapOf(name)?.get('typed')) || colourIn(name, c); }

/** Makes a canvas swap the colours it is given for the look's. */
export function dress(ctx) {
  if (!look || ctx.dressed) return ctx;
  ctx.dressed = true;
  if (hasPlaces()) layOut(ctx);
  for (const pen of ['fillStyle', 'strokeStyle']) {
    let proto = ctx, own; while (!own && (proto = Object.getPrototypeOf(proto))) own = Object.getOwnPropertyDescriptor(proto, pen);
    Object.defineProperty(ctx, pen, {
      configurable: true, get() { return own.get.call(ctx); },
      set(c) { own.set.call(ctx, now && typeof c === 'string' ? now.get(plain(c)) || c : c); },
    });
  }
  return ctx;
}
/** The text boxes over a window, in its colours. */
export function dressFields(name, fields) {
  if (!look) return;
  for (const f of fields) if (f.wears !== name) { f.wears = name; f.plain ??= f.el.style.color; const c = typedIn(name, f.plain); f.el.style.color = c; f.el.style.caretColor = c; }
}

// ---------------------------------------------------------------- MOBILE UI
const IN_CSS = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|rgba?\([^)]*\)/gi;
/** A colour of a style sheet as a look has it: "#rrggbb", or "rgba(r, g, b, a)" when it is see-through. */
export function cssColour(c) {
  let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toLowerCase();
  if (c[0] === '#') return c.toLowerCase();
  m = (c.match(/[\d.]+/g) || []).map(Number);
  return m.length < 4 || m[3] >= 1 ? `#${m.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}` : `rgba(${m.join(', ')})`;
}
/** One of MOBILE UI's style sheets in the look's colours. */
export function mobileCss(css) {
  const to = look?.mobile.colours;
  return to ? css.replace(IN_CSS, (c) => { const v = to[cssColour(c)]; return typeof v === 'string' && COLOUR.test(v) ? v : c; }) : css;
}
/** A colour MOBILE UI writes in by itself (a chat line's), in the look's. */
export function mobileInk(c) { return look?.mobile.colours && typeof c === 'string' && /^(#[0-9a-f]{3}|#[0-9a-f]{6}|rgba?\(.*\))$/i.test(c) ? mobileCss(c) : c; }

const SELECTOR = /^(?=.*\.(?:mh|tc)-)[a-z.][a-z0-9.-]*(?::(?:active|disabled|focus)|::(?:before|after))?(?: (?:> )?[a-z.][a-z0-9.-]*(?::(?:active|disabled|focus)|::(?:before|after))?)*$/i;
const PICTURE = /^_custom\/ui\/[A-Za-z0-9_-]+\.png$/;
/**
 * What a rule of a look is as CSS: fill (a colour, or [top, bottom]), picture ({ _canvas }) with fit ('stretch', 'cover',
 * 'whole', 'tile' or 'frame', whose corners of `corner` px keep their size), ink (text and icons), edge and line (its
 * outline and how thick), round (corners), see (0 to 1), shadow (false: none), move ([right, down]), size (percent),
 * icon (a picture in place of the drawn one), hide.
 */
export function ruleCss(sel, r, urlOf) {
  if (!SELECTOR.test(sel) || !r || typeof r !== 'object') return '';
  const root = /(^| )\.tc-/.test(sel) ? '.touch-controls' : '.mhud', at = `${root} ${sel}`, out = [], more = [];
  const colour = (c) => typeof c === 'string' && COLOUR.test(c), num = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi, pic = (p) => typeof p?._canvas === 'string' && PICTURE.test(p._canvas);
  if (colour(r.fill)) out.push(`background: ${r.fill}`); else if (Array.isArray(r.fill) && r.fill.length === 2 && r.fill.every(colour)) out.push(`background: linear-gradient(180deg, ${r.fill[0]}, ${r.fill[1]})`);
  if (pic(r.picture)) {
    const url = `url("${urlOf(r.picture._canvas)}")`, n = num(r.corner, 1, 200) ? r.corner : 8;
    if (r.fit === 'frame') out.push('background: none', `border: ${n}px solid transparent`, `border-image: ${url} ${n} fill / ${n}px stretch`, 'box-shadow: none', '-webkit-backdrop-filter: none', 'backdrop-filter: none');
    else out.push(`background-image: ${url}`, `background-position: center`, `background-repeat: ${r.fit === 'tile' ? 'repeat' : 'no-repeat'}`, `background-size: ${{ cover: 'cover', whole: 'contain', tile: 'auto' }[r.fit] || '100% 100%'}`);
  }
  if (colour(r.ink)) out.push(`color: ${r.ink}`);
  if (colour(r.edge) || r.line === 0) { const w = num(r.line, 0, 20) ? r.line : 1; out.push('border-color: transparent', w ? `outline: ${w}px solid ${r.edge}` : 'outline: 0', `outline-offset: ${-w}px`); if (!w) out.push('box-shadow: none'); }
  if (num(r.round, 0, 200)) out.push(`border-radius: ${r.round}px`);
  if (num(r.see, 0, 1)) out.push(`opacity: ${r.see}`);
  if (r.shadow === false) out.push('box-shadow: none');
  if (Array.isArray(r.move) && r.move.length === 2 && r.move.every((v) => num(v, -2000, 2000))) out.push(`translate: ${r.move[0]}px ${r.move[1]}px`);
  if (num(r.size, 25, 400)) out.push(`zoom: ${r.size / 100}`);
  if (r.hide === true) out.push('display: none !important');
  if (pic(r.icon)) more.push(`${at} svg { background: url("${urlOf(r.icon._canvas)}") center / contain no-repeat; }`, `${at} svg > * { display: none; }`);
  return [out.length ? `${at} { ${out.join('; ')}; }` : '', ...more].filter(Boolean).join('\n');
}
/** The rules of a look as one sheet: what every panel has first, so that a panel's own comes over it. */
export function rulesCss(rules, urlOf) {
  return Object.entries(rules || {}).sort(([a], [b]) => (b === '.mh-glass') - (a === '.mh-glass')).map(([sel, r]) => ruleCss(sel, r, urlOf)).filter(Boolean).join('\n');
}
function mobileRules(rules, urlOf) {
  const s = document.createElement('style');
  s.id = 'mobile-look'; s.textContent = rulesCss(rules, urlOf);
  document.documentElement.append(s);   // (after the head, where the client's own sheets go as they are needed)
}
