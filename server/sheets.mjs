import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { fork } from 'child_process';
import { decodePng, encodePng } from './png.mjs';
import { planMapArt } from './mapart.mjs';

/**
 * Sheets. A character file (a coat, a hair, a body) is a few to a few hundred small images, one for each piece of
 * each frame of each pose, and a crowd arriving asks for many thousands of them; a town is hundreds more (its houses
 * and trees, its NPCs), a skill a few dozen each time a new one is seen. Here each file's images are packed into a few
 * bigger images, its sheets, made from the assets when the server starts and kept in the cache folder (the assets
 * themselves are never written to, and nothing made from them is part of the client).
 *
 * A character file (Character/...):
 *   <file>/1.png   what anyone needs to stand, walk, jump, climb, sit and blink: asked for when they arrive
 *   <file>/2.png   every other pose and expression: asked for the first time one is needed
 * A file with numbered groups of its own (a cash weapon's art for each kind of weapon, a saddle's for each mount)
 * gets the two for each group (30.1.png, 30.2.png...).
 *
 * The rest have sheets numbered from 1:
 *   An NPC, a monster, a tile set, a pet, a pet's clothes, a reactor, a morph: used whole, so all of it is one sheet;
 *   a monster too large for one (a boss) gets several, a few poses in each.
 *   A skill file, an effect file, a weapon's swings: one for each skill, effect or swing.
 *   Map objects and backgrounds: a file has the pieces of many maps, and a map uses some of many files. Pieces that
 *   the same maps use go together (mapart.mjs), so a map gets few files and next to nothing it has no use for.
 *   The windows (UI/), and the portals and map marks of Map/MapHelper.img: one for each window, several for a large
 *   one's parts, one for a few small ones or for a small file (byWindow).
 *   The monsters' cards (Item/Consume/0238.img): one for each category of the Monster Book.
 *
 * Left as they are: icons and whatever else is under info; the items' icons; an image of BIG_PX
 * or more, or longer than SIDE on a side (a sheet saves nothing on it).
 *
 * What the customs folder has goes before the assets' own, for the files and for the pictures in them, as it does
 * everywhere else: a file changed or added there has sheets like any other, made again when it changes.
 *
 * Next to the sheets goes a copy of the file's tree (gzipped: it is mostly the same names over and over) in which
 * every packed image says where it is:
 *   "_at": ["<sheet>.<version>", x, y, w, h]
 * The client asks for that tree (/assets/_sheets/<file>.json) and for the sheets it names
 * (/assets/_sheets/<file>/<sheet>.<version>.png). The version is the file's size and date (and those of what else
 * went into it), so a sheet's address never means anything else and browsers may keep it for good.
 */

const BIG_PX = 512 * 512, SIDE = 1024;
/** The most pixels in one sheet: of a file that is used whole, and of a part of one. */
const SHEET_PX = 4e6, PART_PX = 2e6, WINDOW_PX = 3e5;   // (WINDOW_PX: of the windows' art, where it can be split)
/** Poses (and a face's or hair's own entries) that go in a file's first sheet. */
const FIRST = new Set(['stand1', 'stand2', 'walk1', 'walk2', 'jump', 'ladder', 'rope', 'sit', 'dead',
  'default', 'backDefault', 'blink', 'front', 'back']);
/** Character folders the avatar isn't put together from. */
const LEFT_OUT = new Set(['Afterimage', 'Dragon', 'PetEquip']);
const SHEET = /^(?:\d+\.)?\d+$/, VERSION = /^[0-9a-f]{10}$/;
const TREE = 'tree.json.gz';
const NAME = '[A-Za-z0-9_.-]+';
/**
 * What is packed: the folder, which files in it, and how: `sheet` names the sheet each image goes in, `group` says
 * what goes together (sheets are numbered then), `shared` leaves that to which maps use it. `packing`: raise it when
 * that kind's packing changes, and its sheets are made again.
 */
const KINDS = [
  { root: 'Character/Afterimage', packing: 1, group: (keys) => keys[0] },
  { root: 'Character/PetEquip', packing: 1, group: whole },
  { root: 'Character', deep: true, packing: 2, sheet: characterSheet },
  { root: 'Npc', packing: 2, group: whole },
  { root: 'Mob', packing: 3, group: whole, parts: (keys) => keys[0] },
  { root: 'Map/Tile', packing: 2, group: whole },
  { root: 'Map/Obj', packing: 1, shared: true, group: (keys) => keys.slice(0, 2).join('/') },
  { root: 'Map/Back', packing: 1, shared: true, group: (keys) => keys[0] },
  { root: 'Skill', packing: 1, group: skillGroup },
  { root: 'Effect', packing: 1, group: (keys) => keys.slice(0, keys[0] === 'effect' ? 3 : 1).join('/') },
  { root: 'Reactor', packing: 1, group: whole },
  { root: 'Morph', packing: 1, group: whole },
  { root: 'Item/Pet', packing: 1, group: whole },
  { root: 'Item/Consume/0238', packing: 2, group: cardGroup, file: /^Item\/Consume\/0238\.img$/ },
  { root: 'UI', packing: 1, windows: true },
  { root: 'Map/MapHelper', packing: 1, windows: true, file: /^Map\/MapHelper\.img$/ },
];
for (const k of KINDS) k.file ??= new RegExp(`^${k.root}/${k.deep ? `(?:${NAME}/)*` : ''}${NAME}\\.img$`);

/** How everything is packed now, in short: a page asks for files by it, so none a browser kept from before is used. */
export const LAYOUT = KINDS.map((k) => k.packing).join('');

const hash = (text) => crypto.createHash('sha1').update(text).digest('hex').slice(0, 10);
/** The kind of file this is, or null for one that isn't packed. */
function kindOf(rel) {
  const parts = rel.split('/');
  if (parts.some((s) => s === '.' || s === '..')) return null;
  return KINDS.find((k) => k.file.test(rel) && !(k.root === 'Character' && LEFT_OUT.has(parts[1]))) || null;
}

/** A character file's sheet for an image, from its place in the file (the keys leading to it); null for one left as it is. */
function characterSheet(keys) {
  const group = /^\d+$/.test(keys[0]) && keys.length > 2 ? keys[0] : null, pose = group ? keys[1] : keys[0];
  if (pose === 'info' || keys[0] === 'info') return null;
  const tier = FIRST.has(pose) ? 1 : 2;
  return group ? `${group}.${tier}` : String(tier);
}
/** All of a file together, but what is under info. */
function whole(keys) { return keys[0] === 'info' ? null : 'all'; }
/** The monsters' cards by the Monster Book's categories (the fifth digit of 0238xxxx), the pictures the book shows. */
function cardGroup(keys) { return keys[1] === 'info' && keys[2] === 'iconRaw' ? keys[0].slice(0, 5) : null; }
/** A skill's own art together (skill/<number>/...), its icons left as they are; what isn't a player's skill by its first name. */
function skillGroup(keys) {
  if (keys[0] === 'info' || keys.some((k) => k.startsWith('icon'))) return null;
  return keys[0] === 'skill' ? keys[1] : keys[0];
}

/** Whether an image can go in a sheet: a big one is left as it is, and so is one whose size the tree doesn't give. */
export const fits = (node) => node._w > 0 && node._h > 0 && node._w * node._h < BIG_PX && node._w <= SIDE && node._h <= SIDE;
/** Every image in a tree, with the keys leading to it. */
export function eachImage(tree, fn) {
  (function walk(node, keys) {
    if (!node || typeof node !== 'object') return;
    if (typeof node._canvas === 'string') fn(node, keys);
    for (const k in node) if (k[0] !== '_') walk(node[k], [...keys, k]);
  })(tree, []);
}

/**
 * The windows' art (and the like of it: portals, map marks), as lists of { node, keys } for a sheet each: a file goes
 * by its windows, a large window by its parts and a large part by its own, down to what WINDOW_PX holds. What is
 * small beside that is put together with its neighbours: it costs less to have along than to ask for.
 */
function byWindow(list, depth) {
  const area = (l) => l.reduce((px, { node }) => px + node._w * node._h, 0);
  if (!list.length) return [];
  if (area(list) <= WINDOW_PX || !list.some(({ keys }) => keys.length > depth + 1)) return [list];
  const parts = new Map(), out = [];
  for (const i of list) { const k = i.keys[depth] ?? ''; if (!parts.has(k)) parts.set(k, []); parts.get(k).push(i); }
  let rest = [];
  for (const part of parts.values()) {
    if (area(part) > WINDOW_PX / 8) { out.push(...byWindow(part, depth + 1)); continue; }
    if (area(rest) + area(part) > WINDOW_PX) { out.push(rest); rest = []; }
    rest = [...rest, ...part];
  }
  if (rest.length) out.push(rest);
  return out;
}

/** Which images go in which sheet: the sheet's name -> its nodes. `plan`: the group of each map picture, by its path. */
function sheetsOf(kind, tree, plan) {
  const sheets = new Map(), put = (name, node) => { if (!sheets.has(name)) sheets.set(name, []); sheets.get(name).push(node); };
  if (kind.sheet) {
    eachImage(tree, (node, keys) => { const name = kind.sheet(keys); if (name && fits(node)) put(name, node); });
    return sheets;
  }
  if (kind.windows) {
    const all = [];
    eachImage(tree, (node, keys) => { if (keys[0] !== 'info' && fits(node)) all.push({ node, keys }); });
    byWindow(all, 0).forEach((list, i) => { for (const { node } of list) put(String(i + 1), node); });
    return sheets;
  }
  const groups = new Map();   // what goes together -> its parts, each kept in one sheet where it can be
  eachImage(tree, (node, keys) => {
    let g = kind.group(keys);
    if (g === null || g === undefined || !fits(node)) return;
    if (plan?.[node._canvas] !== undefined) g = `plan ${plan[node._canvas]}`;
    const part = kind.parts?.(keys) ?? '';
    if (!groups.has(g)) groups.set(g, new Map());
    if (!groups.get(g).has(part)) groups.get(g).set(part, []);
    groups.get(g).get(part).push(node);
  });
  const area = (list) => list.reduce((px, n) => px + n._w * n._h, 0);
  let no = 0;
  for (const parts of groups.values()) {
    const all = [...parts.values()].flat();
    if (area(all) <= (kind.shared ? PART_PX : SHEET_PX)) { no++; for (const n of all) put(String(no), n); continue; }
    let px = Infinity;
    for (const list of parts.values()) {
      if (px + area(list) > PART_PX) { no++; px = 0; }
      for (const n of list) {
        if (px > 0 && px + n._w * n._h > PART_PX) { no++; px = 0; }
        put(String(no), n); px += n._w * n._h;
      }
    }
  }
  return sheets;
}

/**
 * Places images in rows, tallest first, each with a border of one pixel all round (its own edge repeated, so an
 * image drawn scaled is as soft at its edges as it is alone, with nothing of its neighbours). Sets each one's x, y.
 */
function pack(images) {
  const cells = images.slice().sort((a, b) => b.h - a.h || b.w - a.w);
  let area = 0, widest = 0;
  for (const c of cells) { area += (c.w + 2) * (c.h + 2); widest = Math.max(widest, c.w + 2); }
  let best = null;
  for (const k of [0.75, 1, 1.35]) {   // a few widths tried: the smallest sheet wins
    const limit = Math.max(widest, Math.ceil(Math.sqrt(area) * k)), at = [];
    let x = 0, y = 0, row = 0, w = 0;
    for (const c of cells) {
      if (x + c.w + 2 > limit) { x = 0; y += row; row = 0; }
      at.push(x + 1, y + 1);
      x += c.w + 2; row = Math.max(row, c.h + 2); w = Math.max(w, x);
    }
    if (!best || w * (y + row) < best.w * best.h) best = { w, h: y + row, at };
  }
  cells.forEach((c, i) => { c.x = best.at[i * 2]; c.y = best.at[i * 2 + 1]; });
  return best;
}

function blit(sheet, sheetW, img) {
  const { w, h, data, x, y } = img, row = w * 4;
  for (let r = -1; r <= h; r++) {
    const src = Math.min(h - 1, Math.max(0, r)) * row, dst = ((y + r) * sheetW + x) * 4;
    data.copy(sheet, dst, src, src + row);
    data.copy(sheet, dst - 4, src, src + 4);
    data.copy(sheet, dst + row, src + row - 4, src + row);
  }
}

/**
 * Makes a file's sheets and its tree in the cache folder, unless they are there. `from`: the folders it is read from,
 * the first that has a file or a picture counting. Returns whether it has sheets (a ring has nothing to pack).
 */
export function makeSheets(from, cacheDir, rel, ver, plan) {
  const home = path.join(cacheDir, rel), dir = path.join(home, ver);
  if (fs.existsSync(path.join(dir, TREE))) return { packed: true, made: false };
  if (fs.existsSync(path.join(dir, 'none'))) return { packed: false, made: false };
  const kind = kindOf(rel);
  if (!kind) throw new Error('not a file that is packed');
  const read = (name) => { for (const d of from) { try { return fs.readFileSync(path.join(d, name)); } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e; } } throw new Error(`${name} isn't there`); };
  const tree = JSON.parse(read(`${rel}.json`).toString('utf8')), sheets = sheetsOf(kind, tree, plan), root = rel.split('/')[0];
  const tmp = `${dir}.${process.pid}.tmp`;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  let packed = false;
  for (const [name, nodes] of sheets) {
    if (nodes.reduce((px, n) => px + n._w * n._h, 0) > SHEET_PX) continue;   // too much for one sheet: left as they are
    const images = new Map();   // (a picture used more than once goes in once)
    for (const node of nodes) {
      const had = images.get(node._canvas);
      if (had) { had.nodes.push(node); continue; }
      // (one that can't be read is left as its own image)
      try { images.set(node._canvas, { nodes: [node], ...decodePng(read(path.join(root, node._canvas))) }); } catch { /* left */ }
    }
    if (images.size < 2) continue;   // nothing gained by a sheet of one
    const list = [...images.values()], { w, h } = pack(list), sheet = Buffer.alloc(w * h * 4);
    for (const img of list) blit(sheet, w, img);
    fs.writeFileSync(path.join(tmp, `${name}.png`), encodePng(w, h, sheet));
    for (const img of list) for (const node of img.nodes) node._at = [`${name}.${ver}`, img.x, img.y, img.w, img.h];
    packed = true;
  }
  fs.writeFileSync(path.join(tmp, packed ? TREE : 'none'), packed ? zlib.gzipSync(JSON.stringify(tree), { level: 6 }) : '');
  try { fs.renameSync(tmp, dir); } catch { fs.rmSync(tmp, { recursive: true, force: true }); }   // (made by another meanwhile)
  // sheets of the file as it was before
  for (const old of fs.readdirSync(home)) if (old !== ver && VERSION.test(old)) fs.rmSync(path.join(home, old), { recursive: true, force: true });
  return { packed, made: true };
}

const MAKER = '--make-sheets';   // how a maker is started: this file, by itself
const REST_MS = 10000;   // how long a maker with nothing to do is kept

/**
 * The sheets as server.js uses them. Sheets are made in processes of their own, so the relay never waits on one and their memory goes with them; one that is
 * asked for goes ahead of the rest of the start-up run.
 */
export class SheetStore {
  /** A store, or null (with the reason logged) when the cache folder can't be written to. */
  static open(assetsDir, cacheDir, customs = null, log = console.log) {
    try {
      makeDir(cacheDir);
      fs.accessSync(cacheDir, fs.constants.W_OK);
    } catch (e) {
      log(`Sheets are off: can't write to ${cacheDir} (${e.code || e.message}). Every image is sent on its own.`);
      return null;
    }
    return new SheetStore(assetsDir, cacheDir, customs);
  }

  constructor(assetsDir, cacheDir, customs) {
    this.assetsDir = assetsDir; this.cacheDir = cacheDir; this.customs = customs;
    this.own = new Map();       // a file of the customs folder -> { at, pics }: its pictures of its own, as of that version of it
    this.plan = null;           // which map pictures go together, once asked for (mapart.mjs)
    this.known = new Map();     // file -> { ver, packed }, as last looked at
    this.asked = new Map();     // file -> the look in progress
    this.urgent = []; this.later = [];
    this.workers = []; this.idle = [];
    this.size = Math.max(1, Math.min(8, Math.floor(os.cpus().length / 2)));
    this.made = 0;
  }

  /** The file's tree with its images' places (gzipped), or null: it has no sheets, or isn't a file that is packed. */
  async tree(rel) {
    const s = await this.look(rel, true);
    return s?.packed ? path.join(this.cacheDir, rel, s.ver, TREE) : null;
  }

  /** A sheet's file, or null: not one of this file's as it is now. */
  async sheet(rel, name, ver) {
    if (!SHEET.test(name) || !VERSION.test(ver)) return null;
    const s = await this.look(rel, true);
    if (!s?.packed || s.ver !== ver) return null;
    const file = path.join(this.cacheDir, rel, ver, `${name}.png`);
    return (await exists(file)) ? file : null;
  }

  /** Where a file stands, making its sheets if they aren't there (ahead of the start-up run when `urgent`). */
  look(rel, urgent) {
    if (!kindOf(rel)) return Promise.resolve(null);
    let p = this.asked.get(rel);
    if (!p) {
      p = this.find(rel, urgent).finally(() => this.asked.delete(rel));
      this.asked.set(rel, p);
    }
    return p;
  }

  /** A file's version: its own size and date, and those of what else goes into its sheets. Null: no such file. */
  async version(rel, kind) {
    const own = this.customs?.has(rel) ? this.customs : null;
    const st = await (own ? fs.promises.stat(path.join(own.dir, `${rel}.json`)).catch(() => null) : null) || await fs.promises.stat(path.join(this.assetsDir, `${rel}.json`)).catch(() => null);
    if (!st?.isFile()) return null;
    let text = `${kind.packing}|${st.size}|${Math.floor(st.mtimeMs)}`;
    if (own) {
      const now = own.now().versions, at = `${st.size}|${st.mtimeMs}`;
      let had = this.own.get(rel);
      if (had?.at !== at) {
        const pics = new Set(), root = rel.split('/')[0];
        const file = await fs.promises.readFile(path.join(own.dir, `${rel}.json`), 'utf8').catch(() => null);
        // (one that can't be read has no pictures to follow: it is left as it is until it changes)
        try { if (file) eachImage(JSON.parse(file), (n) => { if (!n._canvas.includes('.img/')) pics.add(`${root}/${n._canvas}`); }); } catch { pics.clear(); }
        this.own.set(rel, (had = { at, pics: [...pics].sort() }));
      }
      text += `|own|${now[rel]}|${had.pics.map((p) => now[p] || '').join(',')}`;
    }
    if (kind.shared) text += `|${(await this.shared())[rel]?.id || ''}`;
    return hash(text);
  }

  /** Which map pictures go together: worked out once, from which maps use them. */
  shared() {
    return (this.plan ??= this.send({ plan: true }, true).then((m) => m.plan).catch((e) => { console.log(`Sheets: map art is packed by its files alone (${e.message})`); return {}; }));
  }

  async find(rel, urgent) {
    const kind = kindOf(rel), ver = await this.version(rel, kind), known = this.known.get(rel);
    if (!ver) return null;
    if (known?.ver === ver) return known;
    const dir = path.join(this.cacheDir, rel, ver);
    let state = (await exists(path.join(dir, TREE))) ? { ver, packed: true } : (await exists(path.join(dir, 'none'))) ? { ver, packed: false } : null;
    if (!state) {
      const from = this.customs?.has(rel) ? [this.customs.dir, this.assetsDir] : [this.assetsDir];
      // (one that can't be made is left as it is, and not tried again until the file changes)
      const made = await this.send({ rel, ver, from, plan: kind.shared ? (await this.shared())[rel]?.groups : null }, urgent).catch((e) => { console.log(`Sheets: ${rel} left as it is (${e.message})`); return null; });
      if (made?.made) this.made++;
      state = { ver, packed: !!made?.packed };
    }
    this.known.set(rel, state);
    return state;
  }

  send(what, urgent) {
    return new Promise((resolve, reject) => {
      (urgent ? this.urgent : this.later).push({ what, resolve, reject });
      this.pump();
    });
  }

  pump() {
    while (this.urgent.length || this.later.length) {
      let w = this.idle.pop();
      if (!w && this.workers.length < this.size) w = this.hire();
      if (!w) return;
      const job = this.urgent.shift() || this.later.shift();
      clearTimeout(w.rest);
      w.job = job;
      w.send(job.what, (e) => { if (e) this.fail(w, e); });
    }
  }

  hire() {
    const w = fork(fileURLToPath(import.meta.url), [MAKER, this.assetsDir, this.cacheDir], { execArgv: [] });
    w.on('message', (m) => { const job = w.job; w.job = null; if (m.error) job?.reject(new Error(m.error)); else job?.resolve(m); this.idle.push(w); this.pump(); if (!w.job) this.rest(w); });
    w.on('error', (e) => this.fail(w, e));
    w.on('exit', () => this.fail(w, new Error('the sheet maker stopped')));
    w.unref(); w.channel.unref();
    this.workers.push(w);
    return w;
  }

  /** A maker that is gone: what it was at has failed, and the next in line gets another. */
  fail(w, e) {
    const job = w.job, had = this.workers.includes(w);
    w.job = null;
    this.retire(w);
    job?.reject(e);
    if (had) this.pump();
  }

  /** A maker with nothing to do goes after a while: it holds on to the memory the pictures took. */
  rest(w) {
    clearTimeout(w.rest);
    w.rest = setTimeout(() => { if (!w.job) { this.retire(w); w.kill(); } }, REST_MS);
    w.rest.unref();
  }

  retire(w) {
    this.workers = this.workers.filter((x) => x !== w);
    this.idle = this.idle.filter((x) => x !== w);
  }

  /**
   * The start-up run: every packed file's sheets, made now if they aren't there (the first start with these
   * assets, or after the assets changed). Resolves with how many files there are and how many were made.
   */
  async makeAll(log = console.log) {
    const t0 = Date.now(), files = [];
    const walk = async (dir, rel) => {
      for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (e.isDirectory()) { if (!e.name.endsWith('.img')) await walk(path.join(dir, e.name), `${rel}/${e.name}`); }
        else if (e.name.endsWith('.img.json') && kindOf(`${rel}/${e.name.slice(0, -5)}`)) files.push(`${rel}/${e.name.slice(0, -5)}`);
      }
    };
    for (const root of new Set(KINDS.map((k) => k.root.split('/')[0]))) for (const from of [this.assetsDir, this.customs?.dir]) if (from) await walk(path.join(from, root), root);
    files.splice(0, files.length, ...new Set(files));   // (one the customs folder changes is in both)
    const before = this.made;
    let next = 0, said = Date.now();
    const one = async () => {
      while (next < files.length) {
        await this.look(files[next++], false);
        if (Date.now() - said > 10000 && this.made > before) { said = Date.now(); log(`Sheets: ${next} of ${files.length} files...`); }
      }
    };
    await Promise.all(Array.from({ length: this.size * 2 }, one));
    const made = this.made - before;
    log(made ? `Sheets ready: ${files.length} files, ${made} made in ${((Date.now() - t0) / 1000).toFixed(1)}s (kept in ${this.cacheDir}).`
      : `Sheets ready: ${files.length} files.`);
    // the run is over: at most two makers at a time for what is asked for later (a file added or changed while the server is up)
    this.size = Math.min(this.size, 2);
    return { files: files.length, made };
  }
}

const exists = (file) => fs.promises.access(file).then(() => true, () => false);

/** A folder and those above it, made one by one (fs.mkdirSync's own `recursive` can go round for ever on a path that can never be made). */
function makeDir(dir) {
  if (fs.existsSync(dir)) return;
  const up = path.dirname(dir);
  if (up !== dir) makeDir(up);
  fs.mkdirSync(dir);
}

if (process.argv[2] === MAKER && process.send) {
  const [, , , assetsDir, cacheDir] = process.argv;
  process.on('message', (what) => {
    try {
      if (what.plan === true) process.send({ plan: planMapArt(assetsDir, cacheDir) });
      else process.send(makeSheets(what.from, cacheDir, what.rel, what.ver, what.plan));
    } catch (e) { process.send({ error: e.message || String(e) }); }
  });
}
