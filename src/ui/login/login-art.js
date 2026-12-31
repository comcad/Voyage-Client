/**
 * What a login screen of your own is drawn as: its background, its pictures and its texts (all but a background are placed on the
 * screen as it is sized, see viewOf). Voyage-Editor shows them by the same code (its src/editor/loginart.js): keep the two the same.
 *
 * A screen: { back: a picture, fit, colour, scenery: false (none of the game's signs), sky: false (none of its sky),
 * pictures: { 0: { frames: { 0: a picture with its delay... } or text, x, y (its top left corner), size (percent), see
 * (0 to 1), flip, hide, at: 'sky' (behind the signs), 'back' (behind the buttons, when left out) or 'front', drift: [right, down] in pixels a second, bob:
 * [pixels, seconds], link } }, boxes: { id: [right, down]... } } (the boxes: the title's sign with all that is on it, id, pw and check on it; a
 * new character's name board with all that is on it, looks its other board, name the box to type in, who the character).
 *
 * One on a window or the bar can also have hold: 'left', 'right' (kept at that edge of the screen), 'across' (from edge to edge, x from
 * both), 'log' or 'line' (goes with the chat log, or the line typed in); align: 'center' or 'right' (x is its middle or its right end);
 * shows: 'hp', 'mp' or 'exp' (only as much of it, from the left, as there is of that) or 'me' (the character, standing at x, y); in a text
 * {name}, {level}, {job}... (WORDS) or any of the game's values by its name, {party.1.name}, which `shows` can have too for a bar, or
 * after 'icon:' for its picture (32 across); glyphs: { 0: a picture... } with gap, a text written with pictures (GLYPHS); does: what a click on it
 * does (DOES), with over and down, its pictures under the mouse and pressed; when: only shown while that is so (WHEN); and part: 'small' or 'full', only while its window is that way.
 * jobs: [4200], a tab of the Skills window that is for that job (placeOfTab).
 */
export const W = 800, H = 600;
export const WORDS = ['name', 'level', 'job', 'guild', 'alliance', 'fame', 'hp', 'maxhp', 'mp', 'maxmp', 'exp', 'maxexp', 'exp%', 'str', 'dex', 'int', 'luk', 'ap', 'mesos', 'channel', 'slots', 'maxslots'];
export const DOES = ['inventory', 'equip', 'stat', 'skill', 'quest', 'questalarm', 'userlist', 'friends', 'party', 'guild', 'monsterbook', 'messenger', 'medal', 'worldmap', 'minimap', 'keyconfig', 'gameopt', 'sysopt', 'channel', 'cashshop', 'mts', 'report', 'menu', 'shortcut', 'slots', 'exp', 'quit', 'chat-all', 'chat-party', 'chat-buddy', 'chat-guild', 'chat-alliance', 'chat-whisper', 'chat-talk', 'chat-notice', ...Array.from({ length: 24 }, (_, i) => `tab-${i + 1}`), 'page-0', 'page-1', 'page-2', 'page-3', 'page-4', 'close', 'nothing'];
export const WHEN = ['typing', 'log', 'slots', 'noslots', 'chat-all', 'chat-party', 'chat-buddy', 'chat-guild', 'not-chat-all', 'not-chat-party', 'not-chat-buddy', 'not-chat-guild', ...['alliance', 'whisper', 'talk', 'notice'].flatMap((k) => [`chat-${k}`, `not-chat-${k}`]), ...[0, 1, 2, 3, 4].flatMap((n) => [`page-${n}`, `not-page-${n}`]), ...['', 'not-'].flatMap((k) => Array.from({ length: 24 }, (_, i) => `${k}tab-${i + 1}`))];
/**
 * Which of the Skills window's tabs one of a look's own is for: [the number it was made with, the one it has now], null when it is no
 * tab there. The game's own (tab-1...) are for the jobs of the character's line by number, those with `jobs` for that job; either goes
 * where that job is among the tabs (V.books), and has no place (0) when it isn't. V.line: the line's own jobs.
 */
export function placeOfTab(item, V) {
  const m = V.books && /^(?:not-)?tab-(\d+)$/.exec(item.when || item.does || '');
  if (!m) return null;
  const n = Number(m[1]), job = item.jobs?.length ? item.jobs.find((j) => V.books.includes(j)) : V.line?.[n - 1];
  return [n, job === undefined ? 0 : V.books.indexOf(job) + 1];
}
/** How far one tab of a look's own is from the next. */
export function tabStep(items) {
  const x = [1, 2].map((n) => items.find((i) => i.when === `tab-${n}` && !i.jobs)?.x);
  return x[0] === undefined || x[1] === undefined ? 0 : x[1] - x[0];
}
/** Whether one of a look's own is there to see: V.part and V.tab are which way its window is and which of its tabs is open. */
export function isShown(item, V) {
  if (item.hide || (item.part && V.part && item.part !== V.part) || (MENUS.includes(item.at) && !V.on?.[item.at])) return false;
  const w = item.when, tab = /^(not-)?tab-(\d+)$/.exec(w || ''), page = /^(not-)?page-(\d)$/.exec(w || '');
  const place = placeOfTab(item, V), n = place ? place[1] : tab && Number(tab[2]);
  if (place && !n) return false;
  if (page) return !V.live?.when || ((V.page || 0) === Number(page[2])) !== !!page[1];   // (a page of the look's own is open: none of the window's tabs is)
  if (tab && V.tabs && n > V.tabs) return false;   // (a tab this window hasn't got now)
  if (tab && V.live?.when) return (V.tab === n) !== !!tab[1];
  return !w || !V.live?.when || V.live.when(w);
}
/** The names of glyphs in a look for the signs that can't be one there. */
export const GLYPHS = { '/': 'slash', '.': 'dot', '%': 'percent', '[': 'open', ']': 'close', ',': 'comma', ' ': 'space' };
/** Whether an item is the picture of something of the game's: shows: 'icon:' and what (the client's ui/kit/lookvalues.js). */
export const isIcon = (item) => typeof item.shows === 'string' && item.shows.startsWith('icon:');
/** A text with what it tells put in; `live.words`: { name: text }. */
export const saysNow = (text, live) => text.replace(/\{([a-z]+%?|[a-z]+(?:\.[a-z0-9]+)+%?)\}/g, (all, k) => { const v = live?.words?.[k] ?? (k.includes('.') ? live?.value?.(k) : undefined); return v === undefined ? all : String(v); });
const glyphsOf = (item, text) => [...text].map((ch) => item.glyphs[GLYPHS[ch] || ch]).filter(Boolean), gapOf = (item) => item.gap ?? 1;
/**
 * The screen a login is drawn on: { w, h, z, ox, oy, plain }. It is 800x600 unless it has a `size` ([across, down]) of
 * its own; its signs, buttons and boards are then `zoom` percent of their size, in the middle (from ox, oy), what is
 * on the left border stays at the left, and the game's sky and frame fill all of it.
 */
export function viewOf(t) {
  const [w, h] = Array.isArray(t?.size) && t.size.length === 2 && t.size.every((v) => v >= 480 && v <= 3840) ? t.size : [W, H], z = Math.max(0.5, Math.min(5, (t?.zoom || 100) / 100));
  return { w, h, z, ox: Math.round((w - W * z) / 2), oy: Math.round((h - H * z) / 2), plain: w === W && h === H && z === 1 };
}
const PLAIN = viewOf(null);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const inOrder = (o) => Object.keys(o || {}).sort((a, b) => a - b);
/** The steps of the login, by how far down the scene the camera is on each. */
export const STEP_AT = { title: 0, world: -600, char: -1200, race: -1800, knight: -2400, explorer: -3000, aran: -3600 };
/** A step's screen with what is for every screen (and, making a character, for all three kinds) under it; null: nothing. */
export function screenOf(screens, step) {
  const names = ['all', ...(step === 'knight' || step === 'explorer' || step === 'aran' ? ['create'] : []), step].filter((k) => isObj(screens?.[k])), parts = names.map((k) => screens[k]);
  if (!parts.length) return null;
  const out = { pictures: [], boxes: {} };
  for (const [i, p] of parts.entries()) {
    // (a background or a colour for this screen goes in place of the one for every screen, whichever that is)
    if (p.back || p.colour) { delete out.back; delete out.fit; delete out.colour; }
    for (const k of ['back', 'fit', 'colour', 'scenery', 'sky']) if (p[k] !== undefined) out[k] = p[k];
    for (const k of inOrder(p.pictures)) if (isObj(p.pictures[k])) out.pictures.push({ ...p.pictures[k], id: `${names[i]}:${k}` });   // (which it is, for the order of the layers)
    Object.assign(out.boxes, p.boxes);
  }
  return out;
}
/** Whether the game's own sky is behind a screen. */
export const hasSky = (s) => !s || (!s.back && !s.colour && s.sky !== false);
export const hasScenery = (s) => !s || s.scenery !== false;

/** Draws a picture over a box by `fit`: cover (when left out), stretch, whole or tile. */
export function drawFit(ctx, img, fit, w = W, h = H) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (fit === 'tile') { for (let y = 0; y < h; y += ih) for (let x = 0; x < w; x += iw) ctx.drawImage(img, x, y); return; }
  const k = fit === 'whole' ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih), dw = fit === 'stretch' ? w : iw * k, dh = fit === 'stretch' ? h : ih * k;
  const smooth = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = dw !== iw || dh !== ih;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  ctx.imageSmoothingEnabled = smooth;
}
/** The frame of an item that shows at `t` ms. */
export function frameOf(item, t) {
  const f = inOrder(item.frames).map((k) => item.frames[k]).filter((x) => x?._canvas);
  if (f.length < 2) return f[0] || null;
  let at = t % f.reduce((n, x) => n + (x.delay || 100), 0);
  for (const x of f) { at -= x.delay || 100; if (at < 0) return x; }
  return f[0];
}
const fontOf = (item) => `${item.bold ? 'bold ' : ''}${item.font || 14}px "${item.face || 'Arial'}", Arial, sans-serif`;
/** Where an item is at `t` ms: { x, y, w, h }. */
export function boxOf(ctx, item, t, V = PLAIN) {
  const k = (item.size || 100) / 100;
  let w = 0, h = 0, x = item.x || 0, y = item.y || 0;
  if (item.shows === 'me') { w = 60 * k; h = 80 * k; x -= w / 2; y -= h; } else if (isIcon(item)) { w = h = 32 * k; }
  else if (item.glyphs && typeof item.text === 'string') { const g = glyphsOf(item, saysNow(item.text, V.live)); w = g.reduce((n, f) => n + f._w + gapOf(item), 0) * k; h = Math.max(1, ...g.map((f) => f._h)) * k; }
  else if (typeof item.text === 'string' && item.text) {
    ctx.save(); ctx.font = fontOf(item);
    const lines = saysNow(item.text, V.live).split('\n');
    w = Math.max(1, ...lines.map((l) => ctx.measureText(l).width)) * k; h = lines.length * (item.font || 14) * 1.25 * k;
    ctx.restore();
  } else { const f = frameOf(item, t); if (!f) return null; w = f._w * k; h = f._h * k; }
  const place = V.step ? placeOfTab(item, V) : null;
  if (place?.[1]) x += (place[1] - place[0]) * V.step;   // (the tabs before it aren't all there, or there are more)
  if (item.align === 'center') x -= w / 2; else if (item.align === 'right') x -= w;
  const on = V.on?.[item.at], e = on ? null : V.edge;
  if (on) { x += on[0]; y += on[1]; }
  if (on) { /* (it goes with its menu) */ } else if (item.hold === 'across') { if (e) { x += e.l; w = V.w + e.r - (item.x || 0) - x; } else w = V.w - 2 * x; } else if (e && item.hold) { const by = { left: [e.l, 0], right: [e.r, 0], log: e.log, line: e.line }[item.hold]; if (by) { x += by[0]; y += by[1]; } }
  // one that drifts comes in again at the other side
  const round = (v, by, size, all) => { if (!by) return v; const span = all + size, p = (v + size + by * t / 1000) % span; return (p < 0 ? p + span : p) - size; };
  if (Array.isArray(item.drift)) { x = round(x, item.drift[0], w, V.w); y = round(y, item.drift[1], h, V.h); }
  if (Array.isArray(item.bob) && item.bob[1] > 0) y += Math.sin(t / 1000 / item.bob[1] * 2 * Math.PI) * item.bob[0];
  return { x: Math.round(x), y: Math.round(y), w, h };
}
/** Draws one of a screen's own pictures or texts; `image(frame)` gives a picture, or null while it comes in. */
export function drawItem(ctx, item, t, image, V = PLAIN) {
  const b = boxOf(ctx, item, t, V), k = (item.size || 100) / 100;
  if (!b || !isShown(item, V)) return;
  if (item.shows === 'me') { V.live?.me?.(ctx, b.x + b.w / 2, b.y + b.h, k, item); return; }
  if (isIcon(item)) { ctx.save(); ctx.globalAlpha *= item.see ?? 1; ctx.translate(b.x, b.y); ctx.scale(k, k); V.live?.icon?.(ctx, item.shows.slice(5)); ctx.restore(); return; }
  const part = item.shows ? Math.max(0, Math.min(1, V.live?.parts?.[item.shows] ?? (item.shows.includes('.') ? V.live?.part?.(item.shows) : null) ?? 1)) : 1, hot = V.live?.hot?.(item);
  ctx.save();
  ctx.globalAlpha *= item.see ?? 1;
  ctx.translate(b.x, b.y);
  if (item.glyphs && typeof item.text === 'string') {
    ctx.scale(k, k); ctx.imageSmoothingEnabled = k % 1 !== 0;
    let x = 0;
    for (const f of glyphsOf(item, saysNow(item.text, V.live))) { const img = image(f); if (img) ctx.drawImage(img, x - (f.origin?.[0] || 0), -(f.origin?.[1] || 0)); x += f._w + gapOf(item); }
  } else if (typeof item.text === 'string' && item.text) {
    ctx.scale(k, k); ctx.font = fontOf(item); ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
    saysNow(item.text, V.live).split('\n').forEach((line, i) => {
      const y = i * (item.font || 14) * 1.25;
      if (item.edge) { ctx.lineWidth = Math.max(2, (item.font || 14) / 6); ctx.strokeStyle = item.edge; ctx.strokeText(line, 0, y); }
      ctx.fillStyle = item.ink || '#ffffff'; ctx.fillText(line, 0, y);
    });
  } else {
    const img = image(frameOf(hot === 'down' && item.down ? { frames: item.down } : hot && item.over ? { frames: item.over } : item, t));
    if (img && part < 1) { const w = Math.round(b.w * part); ctx.imageSmoothingEnabled = false; if (w > 0) ctx.drawImage(img, 0, 0, (img.width * w) / b.w, img.height, 0, 0, w, b.h); } else if (img) { if (item.flip) { ctx.translate(b.w, 0); ctx.scale(-1, 1); } ctx.imageSmoothingEnabled = k !== 1 && k !== 2 && k !== 3; ctx.drawImage(img, 0, 0, b.w, b.h); }
  }
  ctx.restore();
}
/** What is behind everything of a screen: its colour and its background. */
export function drawBehind(ctx, s, image, V = PLAIN) {
  if (s.colour) { ctx.fillStyle = s.colour; ctx.fillRect(0, 0, V.w, V.h); }
  const img = s.back && image(s.back);
  if (img) drawFit(ctx, img, s.fit, V.w, V.h);
}
export const layerOf = (i) => (i.at === 'front' || i.at === 'sky' || MENUS.includes(i.at) ? i.at : 'back');
/** The bar's menus: what is at one of them is counted from its corner, and there while it is open (V.on: { menu: [x, y] }). */
export const MENUS = ['menu', 'shortcut'];
const HEAD = 24, FOOT = 12, ROW = 26, HAS = { menu: 4, shortcut: 8 };   // (what is over a menu's first row and under its last, from one row to the next, and how many of its own it has)
/** How many of its own buttons a look (its rules for the bar) has taken out of a menu. */
export const menuGone = (pieces, at) => Object.values(pieces || {}).filter((r) => r.hide && r.pic?.includes(at === 'menu' ? '/GameMenu/Bt' : '/ShortCut/Bt')).length;
/** How many rows of a menu one of a look's own takes: none unless it is a button. */
export function menuRows(ctx, i) { const b = i.does && !i.hide ? boxOf(ctx, i, 0) : null; return b ? Math.max(1, Math.ceil(b.h / ROW)) : 0; }
/** How much taller a menu h high gets for the buttons a look has in it: for how many there are, wherever they are put. */
export function menuMore(ctx, items, at, h, gone = 0) {
  const rows = items.filter((i) => i.at === at).reduce((n, i) => n + menuRows(ctx, i), 0);
  return rows ? Math.max(0, HAS[at] - gone + rows - Math.floor((h - HEAD - FOOT) / ROW)) * ROW : 0;
}
const taller = new WeakMap();
/** A menu's background that much taller: its last row over again. */
export function menuGrown(img, more) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, cut = h - FOOT - 4;
  if (!more || !w || cut < ROW) return img;
  let c = taller.get(img);
  if (c?.height === h + more) return c;
  c = Object.assign(document.createElement('canvas'), { width: w, height: h + more }); c.lookKey = img.lookKey;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0, w, cut, 0, 0, w, cut);
  for (let y = 0; y < more; y += ROW) g.drawImage(img, 0, cut - ROW, w, ROW, 0, cut + y, w, ROW);
  g.drawImage(img, 0, cut, w, h - cut, 0, cut + more, w, h - cut);
  taller.set(img, c);
  return c;
}
export const drawItems = (ctx, s, layer, t, image, V = PLAIN, each = (i, draw) => draw()) => { for (const i of s.pictures) if (layerOf(i) === layer) each(i, () => drawItem(ctx, i, t, image, V)); };
/** Whether anything of a screen moves by itself. */
export const moves = (s) => !!s && s.pictures.some((i) => i.drift || i.bob || Object.keys(i.frames || {}).length > 1);
