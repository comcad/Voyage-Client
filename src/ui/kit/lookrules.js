/**
 * What a look does to single things a window draws, beyond changing their pictures and colours: UI/CustomUI.img / places
 * / <window>. Voyage-Editor shows them by the same code (its src/editor/lookrules.js): keep the two the same.
 *
 * { size (the whole window's, percent), see (0 to 1), face (a font), pictures: { 0: ... } (yours on it, as
 * login-art.js draws them), pieces: { 0: a rule } }. A rule says which things it is for:
 *   pic:  the place of a picture or a button in the asset files, wherever this window draws it
 *   kind: 'text' or 'box' with at: [x, y] or [x, y, w, h], where the window writes it or fills it (from its corner)
 *   kind: 'area' with at: [x, y, w, h]: everything that is drawn wholly within it
 *   kind: 'spot' with at: [x, y, w, h]: a slot for an item, a row of a list or a tab: all that has its middle there, and
 *         where it is clicked and dropped on, empty or not. room: how many pixels around it take
 *         the mouse too. part (an area's too): only while the window is that way ('small' or 'full')
 *   group: a name of GROUPS: a thing drawn as many that is one to a look (a character with all that goes with it)
 * and what becomes of them: move [right, down], hide, size (percent), see, flip (pictures), ink, edge (an outline), font
 * (pixels), bold, face, say (words in place of the game's, {} where the game's go), apart (a character's lamp stays).
 * does (a pic that is a button's): what a click on it does in place of what the game has it do (DOES), and when: only then is it
 * there (WHEN; c.shown says whether it is so now).
 * On the bar, hold: 'left' or 'right' keeps a thing at that edge of a screen wider than the bar.
 * bar (the bar's only): { own: true (its background, gauges, name, level and buttons aren't drawn: only what the look
 * puts there), slots: { at: [x, y], hold, step: [across, down], panels (1 to 4, of 4 by 2 slots, side by side) },
 * chat: { at: [x, y], hold, w (how wide the log is), h (how tall, when it is first opened), back (its colour) } }.
 * layers: { 0: { put, over } } is the order things are drawn in, where it isn't the game's: `put` goes right over `over`,
 * or under everything (""), one after the other. Each is a picture's place, or "text:x,y", "box:x,y,w,h", "group:name" or
 * "own:0" (yours; "own:char:0" on a step of the login).
 */
export const FACES = ['Arial', 'Tahoma', 'Georgia', 'Verdana', 'Courier New', 'Impact', 'Comic Sans MS'];
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), pair = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);

/**
 * The groups, all on the login's character screen: the three places a character stands (with its lamp, its lights and
 * its name), and what is told of the one picked, which is told here as if that were the first. `box` is what an area has
 * to take in to have all of it, `foot` the point that stays where it is when it is made larger.
 */
export const GROUPS = {
  player1: { box: [232, 306, 40, 64], foot: [252, 370] }, player2: { box: [357, 306, 40, 64], foot: [377, 370] }, player3: { box: [482, 306, 40, 64], foot: [502, 370] },
  info: { box: [132, 135, 217, 158], foot: [240, 214] },
  // (who stands in the windows)
  'trade.them': { box: [11, 8, 100, 98], foot: [61, 100] }, 'trade.me': { box: [168, 8, 100, 98], foot: [218, 100] },
  'cashtrade.them': { box: [4, 8, 120, 96], foot: [64, 101] }, 'cashtrade.me': { box: [275, 8, 120, 96], foot: [335, 101] },
  'shop.npc': { box: [16, 4, 80, 72], foot: [56, 76] }, 'shop.me': { box: [255, 6, 60, 70], foot: [285, 76] },
  'storage.npc': { box: [13, 4, 80, 72], foot: [53, 76] }, 'storage.me': { box: [258, 5, 60, 70], foot: [288, 75] },
  'fredrick.npc': { box: [13, 4, 80, 72], foot: [53, 76] },
  'playershop.0': { box: [10, 32, 90, 100], foot: [55, 128] }, 'playershop.1': { box: [240, 32, 90, 100], foot: [285, 128] }, 'playershop.2': { box: [333, 32, 90, 100], foot: [378, 128] }, 'playershop.3': { box: [427, 32, 90, 100], foot: [472, 128] },
  'game.0': { box: [408, 71, 60, 70], foot: [438, 141] }, 'game.1': { box: [504, 71, 60, 70], foot: [534, 141] },
  'rps.me': { box: [22, 191, 60, 70], foot: [52, 261] }, 'rps.npc': { box: [216, 181, 80, 80], foot: [256, 261] },
  'messenger.0': { box: [6, 26, 92, 96], foot: [54, 118] }, 'messenger.1': { box: [100, 26, 92, 96], foot: [148, 118] }, 'messenger.2': { box: [194, 26, 92, 96], foot: [242, 118] },
  'npc.face': { box: [20, 42, 121, 92], foot: [80, 111] }, 'style.npc': { box: [10, 26, 90, 80], foot: [55, 106] }, 'style.me': { box: [177, 170, 60, 75], foot: [207, 245] },
  'charinfo.pet': { box: [8, 214, 90, 86], foot: [53, 299] }, 'charinfo.mount': { box: [31, 226, 44, 44], foot: [53, 270] },
  'charinfo.me': { box: [12, 50, 80, 83], foot: [52, 133] }, 'maplelife.me': { box: [55, 125, 80, 75], foot: [95, 200] },
  'minimap.map': { box: [6, 29, 172, 97], foot: [92, 78] }, 'worldmap.map': { box: [7, 33, 640, 470], foot: [327, 268] }, 'skill.book': { box: [10, 57, 32, 32], foot: [26, 87] }, 'game.cards': { box: [33, 39, 330, 330], foot: [200, 205] },
  'cashshop.me': { box: [47, 103, 60, 70], foot: [77, 173] }, 'mts.me': { box: [23, 34, 60, 89], foot: [51, 123] },
};
/** A layer's name read: what it is of. */
function layerRef(name, keysOf) {
  const m = /^(text|box|group|own):(.*)$/.exec(name);
  if (!m) return { kind: 'picture', keys: new Set(keysOf(name)) };
  return m[1] === 'text' || m[1] === 'box' ? { kind: m[1], at: m[2].split(',').map(Number) } : { kind: m[1], id: m[2] };
}
/** Whether a drawing ({ kind, key, x, y, w, h, group, own }, where the window has it) is of a layer. */
function isOf(l, d) {
  if (l.kind === 'group') return d.group === l.id;
  if (l.kind === 'own') return d.own === l.id;
  if (d.own !== undefined || d.kind !== l.kind) return false;
  if (l.kind === 'picture') return l.keys.has(d.key);
  return l.kind === 'text' ? near(l.at[0], d.x, 6) && near(l.at[1], d.y, 2) : l.at.every((v, i) => near(v, [d.x, d.y, d.w, d.h][i], 1));
}
/** Drawings in the order a look has them; those `mine` says no to stay where they are. */
export function inLayers(layers, draws, mine = () => true) {
  let all = draws;
  for (const { put, over } of layers) {
    const some = [], rest = [];
    for (const d of all) (mine(d) && isOf(put, d) ? some : rest).push(d);
    if (!some.length) continue;
    let at = 0;
    if (over) { for (let i = rest.length; i > 0 && !at; i--) if (mine(rest[i - 1]) && isOf(over, rest[i - 1])) at = i; if (!at) continue; }
    all = [...rest.slice(0, at), ...some, ...rest.slice(at)];
  }
  return all;
}

/** The jobs someone goes through to become `job`, itself the last: a Bishop's 0, 200, 230, 231 and 232. */
export function jobLine(job) {
  const kind = Math.floor(job / 100), out = [job >= 4000 ? 0 : kind === 22 || job === 2001 ? 2001 : Math.floor(job / 1000) * 1000];
  if (job % 1000 >= 100) out.push(kind * 100);
  if (job % 100 >= 10) out.push(Math.floor(job / 10) * 10);
  for (let j = Math.floor(job / 10) * 10 + 1; j <= job; j++) out.push(j);
  return [...new Set(out)];
}
/** A class's tabs on the Skills window as a look has them (places / SkillWin / jobs, by the class's last job), or null: [{ job, says }]. */
export const rowsOf = (jobs, last) => (isObj(jobs?.[last]) ? Object.keys(jobs[last]).sort((a, b) => a - b).map((k) => jobs[last][k]).filter((r) => isObj(r) && Number.isInteger(r.job)) : null);
/**
 * The tabs someone of `job` has, or null for the game's own. Every class has a set of its own. One of the class's jobs is there once
 * they have it, one a look added once they have the class's job before it. (An Explorer's 1st job isn't of one class yet.)
 */
export function tabsFor(jobs, job) {
  const last = Object.keys(jobs || {}).map(Number).find((k) => jobLine(k).includes(job) && job % 1000 !== 0 && (k === job || job % 100 >= 10 || [1, 2].includes(Math.floor(job / 1000)))), rows = last === undefined ? null : rowsOf(jobs, last);
  if (!rows?.length) return null;
  const line = jobLine(last), had = jobLine(job), out = [];
  let there = true;
  for (const r of rows) { if (line.includes(r.job)) there = had.includes(r.job); if (there && !out.some((o) => o.job === r.job)) out.push(r); }
  return out.length ? out : null;
}

/** A window's rules made ready; `keysOf(pic)`: what its pictures are told by. Null when there is nothing to do. */
export function readPlaces(t, keysOf) {
  if (!isObj(t)) return null;
  const c = { k: Math.max(0.5, Math.min(3, (Number(t.size) || 100) / 100)), see: typeof t.see === 'number' ? Math.max(0, Math.min(1, t.see)) : 1, face: FACES.includes(t.face) ? t.face : null, pics: new Map(), groups: new Map(), layers: [], text: [], box: [], area: [], spot: [], items: [], moved: false };
  for (const n of Object.keys(t.pieces || {}).sort((a, b) => a - b)) {
    const r = t.pieces[n];
    if (!isObj(r)) continue;
    if (typeof r.group === 'string') c.groups.set(r.group, r);
    else if (typeof r.pic === 'string') for (const k of keysOf(r.pic)) { if (!c.pics.has(k)) c.pics.set(k, []); if (!c.pics.get(k).length) c.pics.get(k).push(r); }   // (one picture used for two things goes by the first rule there is for it, not by both)
    else if (['text', 'box', 'area', 'spot'].includes(r.kind) && Array.isArray(r.at)) c[r.kind].push(r); else continue;
    if (r.hide || r.when || r.size || r.hold || (pair(r.move) && (r.move[0] || r.move[1]))) c.moved = true;
  }
  c.items = Object.keys(t.pictures || {}).sort((a, b) => a - b).filter((k) => isObj(t.pictures[k])).map((k) => ({ ...t.pictures[k], id: k }));
  for (const n of Object.keys(t.layers || {}).sort((a, b) => a - b)) { const l = t.layers[n]; if (typeof l?.put === 'string' && typeof l.over === 'string') c.layers.push({ put: layerRef(l.put, keysOf), over: l.over ? layerRef(l.over, keysOf) : null }); }
  c.bar = readBar(t.bar);
  c.petPage = t.pets === 'page';   // (the Equipment window: the pets' equipment on a page of the window, not beside it)
  c.jobs = isObj(t.jobs) ? t.jobs : null;   // (the Skills window: each class's tabs)
  c.rules = c.groups.size + c.pics.size + c.text.length + c.box.length + c.area.length + c.spot.length;
  return c.rules || c.layers.length || c.items.length || c.k !== 1 || c.see !== 1 || c.face || c.bar || c.petPage || c.jobs ? c : null;
}
/** How far a thing kept at an edge of the screen is from where it is on a screen no wider than the bar; edge: { l, r }, how far the screen's ends are from the bar's. */
export const heldBy = (hold, edge) => (edge && hold === 'left' ? edge.l : edge && hold === 'right' ? edge.r : 0);
/** Where a rule moves a thing: [right, down]. */
export const moveOf = (r, edge) => { const m = pair(r.move) ? r.move : [0, 0]; return [m[0] + heldBy(r.hold, edge), m[1]]; };
const NUM = (v, lo, hi, or) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
/**
 * What one of the bar's menus stands over, the first of these there is a button for: the one that opens it; on a bar that is all
 * the look's own also the one for the other menu, or for something that is in the game's menu (the options, most likely).
 */
export const menuOver = (does, own) => (own ? [does, does === 'menu' ? 'shortcut' : 'menu', 'gameopt', 'sysopt', 'quit'] : [does]);
/** The bar's own settings read; null: it is the game's. */
export function readBar(b) {
  if (!isObj(b)) return null;
  const s = isObj(b.slots) ? b.slots : null, c = isObj(b.chat) ? b.chat : null, m = isObj(b.menus) ? b.menus : null, far = (v) => ({ over: pair(v?.over) ? v.over : [0, 0], free: pair(v?.free) ? v.free : [0, 0] });
  return {
    own: b.own === true,
    slots: s && pair(s.at) ? { at: s.at, hold: s.hold, step: pair(s.step) ? s.step : [35, 33], panels: NUM(s.panels, 1, 4, 2) } : null,
    chat: c && pair(c.at) ? { at: c.at, hold: c.hold, w: NUM(c.w, 300, 900, 580), h: NUM(c.h, 26, 507, null), back: typeof c.back === 'string' ? c.back : null } : null,
    // how far each of its menus is moved, from the button that opens it (over) and, where the bar has none, from where the game has it (free)
    menus: m ? { menu: far(m.menu), shortcut: far(m.shortcut) } : null,
  };
}
const near = (a, b, d) => Math.abs(a - b) <= d;
const holds = ([ax, ay, aw, ah], x, y, w, h) => x >= ax - 1 && y >= ay - 1 && x + w <= ax + aw + 1 && y + h <= ay + ah + 1;
/**
 * Whether an area takes in a thing. g: the group it is of, { name, box, foot, body, lamp }: an area takes in all of a
 * group or, but for its body (the character, which is never torn apart), what there is of it inside.
 */
export function inArea(at, x, y, w, h, g = null) { const all = !!g?.box && holds(at, ...g.box); return all || (!g?.body && holds(at, x, y, w, h)); }
/** Whether a spot has a thing: its middle is on it, and it isn't far larger (what the window is on). A text is told by where it is written from. */
export const inSpot = ([ax, ay, aw, ah], x, y, w, h) => w <= aw + 24 && h <= ah + 24 && x + w / 2 >= ax && x + w / 2 < ax + aw && y + h / 2 >= ay && y + h / 2 < ay + ah;
/** Whether a rule goes for the window as it now is. */
export const forPart = (r, part) => !r.part || r.part === part;
/**
 * What becomes of one thing a window draws, null for nothing: { dx, dy, hide, size, see, ... }. x and y are from the
 * window's corner: a text's are where it is written from (its middle when it is centred), the others' a corner.
 */
export function ruleFor(c, kind, key, x, y, w = 0, h = 0, g = null) {
  let out = null;
  const add = (r) => {
    out ??= { dx: 0, dy: 0, size: 1, see: 1, hide: false };
    { const [mx, my] = moveOf(r, c.edge); out.dx += mx; out.dy += my; }
    if (r.hide || (r.when && c.shown && !c.shown(r.when))) out.hide = true;
    if (r.size) out.size *= r.size / 100;
    if (typeof r.see === 'number') out.see *= r.see;
    for (const k of ['flip', 'ink', 'edge', 'font', 'bold', 'face', 'say', 'align']) if (r[k] !== undefined && r.kind !== 'area' && r.kind !== 'spot') out[k] = r[k];
    if (r.tint && r.kind === 'area') out.tint = { ...out.tint, ...r.tint };
    if (/\/Bt[^/]*$/.test(r.pic || '')) out.button = true;
  };
  if (kind === 'picture') { for (const r of c.pics.get(key) || []) add(r); } else for (const r of c[kind]) {
    if (kind === 'text' ? near(r.at[0], x, 6) && near(r.at[1], y, 2) : near(r.at[0], x, 1) && near(r.at[1], y, 1) && (near(r.at[3], h, 1) || near(r.at[2], w, 1))) add(r);
  }
  for (const r of c.area) if (forPart(r, c.part) && inArea(r.at, x, y, w, h, g)) add(r);
  if (!g) for (const r of c.spot) if (forPart(r, c.part) && inSpot(r.at, x, y, w, h)) { add(r); break; }
  const all = g && c.groups.get(g.name);
  if (all && !(all.apart && g.lamp)) {
    const k = (all.size || 100) / 100, dx = out?.dx || 0, dy = out?.dy || 0;
    add(all);
    if (k !== 1) { out.dx += (x + w / 2 + dx - g.foot[0]) * (k - 1); out.dy += (y + h / 2 + dy - g.foot[1]) * (k - 1); }
    if (all.hide) out.button = true;
  }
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
