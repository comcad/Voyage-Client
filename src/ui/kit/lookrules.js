/**
 * What a look does to single things a window draws, beyond changing their pictures and colours: UI/CustomUI.img / places
 * / <window>. Voyage-Editor shows them by the same code (its src/editor/lookrules.js): keep the two the same.
 *
 * { size (the whole window's, percent), see (0 to 1), face (a font), pictures: { 0: ... } (yours on it, as
 * login-art.js draws them), pieces: { 0: a rule } }. A rule says which things it is for:
 *   pic:  the place of a picture or a button in the asset files, wherever this window draws it
 *   kind: 'text' or 'box' with at: [x, y] or [x, y, w, h], where the window writes it or fills it (from its corner)
 *   kind: 'area' with at: [x, y, w, h]: everything that is drawn wholly within it
 * and what becomes of them: move [right, down], hide, size (percent), see, flip (pictures), ink, edge (an outline), font
 * (pixels), bold, face, say (words in place of the game's, {} where the game's go).
 */
export const FACES = ['Arial', 'Tahoma', 'Georgia', 'Verdana', 'Courier New', 'Impact', 'Comic Sans MS'];
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), pair = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);

/** A window's rules made ready; `keysOf(pic)`: what its pictures are told by. Null when there is nothing to do. */
export function readPlaces(t, keysOf) {
  if (!isObj(t)) return null;
  const c = { k: Math.max(0.5, Math.min(3, (Number(t.size) || 100) / 100)), see: typeof t.see === 'number' ? Math.max(0, Math.min(1, t.see)) : 1, face: FACES.includes(t.face) ? t.face : null, pics: new Map(), text: [], box: [], area: [], items: [], moved: false };
  for (const n of Object.keys(t.pieces || {}).sort((a, b) => a - b)) {
    const r = t.pieces[n];
    if (!isObj(r)) continue;
    if (typeof r.pic === 'string') for (const k of keysOf(r.pic)) { if (!c.pics.has(k)) c.pics.set(k, []); c.pics.get(k).push(r); }
    else if (['text', 'box', 'area'].includes(r.kind) && Array.isArray(r.at)) c[r.kind].push(r); else continue;
    if (r.hide || r.size || (pair(r.move) && (r.move[0] || r.move[1]))) c.moved = true;
  }
  c.items = Object.keys(t.pictures || {}).sort((a, b) => a - b).map((k) => t.pictures[k]).filter(isObj);
  c.rules = c.pics.size + c.text.length + c.box.length + c.area.length;
  return c.rules || c.items.length || c.k !== 1 || c.see !== 1 || c.face ? c : null;
}
const near = (a, b, d) => Math.abs(a - b) <= d;
/**
 * What becomes of one thing a window draws, null for nothing: { dx, dy, hide, size, see, ... }. x and y are from the
 * window's corner: a text's are where it is written from (its middle when it is centred), the others' a corner.
 */
export function ruleFor(c, kind, key, x, y, w = 0, h = 0) {
  let out = null;
  const add = (r) => {
    out ??= { dx: 0, dy: 0, size: 1, see: 1, hide: false };
    if (pair(r.move)) { out.dx += r.move[0]; out.dy += r.move[1]; }
    if (r.hide) out.hide = true;
    if (r.size) out.size *= r.size / 100;
    if (typeof r.see === 'number') out.see *= r.see;
    for (const k of ['flip', 'ink', 'edge', 'font', 'bold', 'face', 'say']) if (r[k] !== undefined && r.kind !== 'area') out[k] = r[k];
    if (/\/Bt[^/]*$/.test(r.pic || '')) out.button = true;
  };
  if (kind === 'picture') { for (const r of c.pics.get(key) || []) add(r); } else for (const r of c[kind]) {
    if (kind === 'text' ? near(r.at[0], x, 6) && near(r.at[1], y, 2) : near(r.at[0], x, 1) && near(r.at[1], y, 1) && (near(r.at[3], h, 1) || near(r.at[2], w, 1))) add(r);
  }
  for (const r of c.area) { const [ax, ay, aw, ah] = r.at; if (x >= ax - 1 && y >= ay - 1 && x + w <= ax + aw + 1 && y + h <= ay + ah + 1) add(r); }
  return out;
}
/** A canvas font ("bold 12px Arial") as a rule, and the window's own font, have it. */
export function fontFor(font, r, face) {
  const m = /^(.*?)(\d+(?:\.\d+)?)px\s*(.*)$/.exec(font), to = r?.face || face;
  if (!m || (!to && !r?.font && r?.bold === undefined && (r?.size || 1) === 1)) return font;
  const bold = r?.bold ?? /bold|[6-9]00/.test(m[1]);
  return `${/italic/.test(m[1]) ? 'italic ' : ''}${bold ? 'bold ' : ''}${Math.round((r?.font || Number(m[2])) * (r?.size || 1) * 100) / 100}px ${to ? `"${to}", ` : ''}${m[3]}`;
}
export const wordsFor = (text, r) => (typeof r?.say === 'string' ? r.say.replaceAll('{}', text) : text);
/** Whether a picture is so large that it is what the window is on. (`deep`: how tall that is, for the bar, which is but the foot of its screen.) */
export const isGround = (c, w, h) => w * h >= 0.3 * c.w * (c.deep || c.h);
/**
 * Which of a window's versions goes on a screen of w by h: the bar has one for every size ("StatusBar") and can have
 * more, each from a size up ("StatusBar@1280x720"). The largest that fits is the one.
 */
export function versionFor(names, name, w, h) {
  let best = name, most = 0;
  for (const n of names) { const m = /^(.+)@(\d+)x(\d+)$/.exec(n); if (m && m[1] === name && m[2] <= w && m[3] <= h && m[2] * m[3] > most) { best = n; most = m[2] * m[3]; } }
  return best;
}
