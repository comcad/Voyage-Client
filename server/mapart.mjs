import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { eachImage, fits } from './sheets.mjs';

/**
 * Which pieces of map art go in a sheet together. A file of objects or backgrounds has pieces for many maps, and a map
 * uses some pieces of many files: packed whole, a map would get several times what it shows. So the maps say it: the
 * pieces of a file that exactly the same maps use are one group, and two groups are put together where that costs
 * less than it saves, over all maps: a map that uses both saves a request, one that uses only one of them gets the
 * other for nothing.
 */

/** What a request is worth, in bytes: about what comes in during the time one takes. */
const REQUEST = 30000;
/** The most pixels in a group. */
const GROUP_PX = 2e6;
/** Raise when the way of grouping changes. */
const PLAN = 1;

const names = (dir) => { try { return fs.readdirSync(dir).filter((f) => f.endsWith('.img.json')).sort(); } catch { return []; } };

/** { <file>: { id, groups: { <picture's path>: its group } } } for every file of map art a map uses; kept in the cache folder. */
export function planMapArt(assetsDir, cacheDir) {
  const art = ['Obj', 'Back'].flatMap((k) => names(path.join(assetsDir, 'Map', k)).map((f) => `Map/${k}/${f}`));
  const maps = Array.from({ length: 10 }, (_, i) => `Map/Map/Map${i}`).flatMap((d) => names(path.join(assetsDir, d)).map((f) => `${d}/${f}`));
  const sum = crypto.createHash('sha1').update(`${PLAN}|${REQUEST}|${GROUP_PX}`);
  for (const f of [...art, ...maps]) { const st = fs.statSync(path.join(assetsDir, f)); sum.update(`${f}|${st.size}|${Math.floor(st.mtimeMs)};`); }
  const id = sum.digest('hex').slice(0, 10), kept = path.join(cacheDir, 'mapart.json');
  try { const had = JSON.parse(fs.readFileSync(kept, 'utf8')); if (had.id === id) return had.files; } catch { /* worked out below */ }

  const files = new Map(), read = (rel) => JSON.parse(fs.readFileSync(path.join(assetsDir, rel), 'utf8'));
  const set = (rel) => { if (!files.has(rel)) { let tree = {}; try { tree = read(`${rel}.json`); } catch { /* a map can name one that isn't there */ } files.set(rel, { tree, used: new Map() }); } return files.get(rel); };
  maps.forEach((rel, no) => {
    let map;
    try { map = read(rel); } catch { return; }
    const use = (file, node) => { if (node) eachImage(node, (n) => { if (!fits(n)) return; let u = file.used.get(n._canvas); if (!u) file.used.set(n._canvas, (u = { px: n._w * n._h, maps: [] })); if (u.maps[u.maps.length - 1] !== no) u.maps.push(no); }); };
    for (let l = 0; l < 8; l++) for (const o of Object.values(map[l]?.obj || {})) if (o?.oS) { const f = set(`Map/Obj/${o.oS}.img`); use(f, f.tree[o.l0]?.[o.l1]?.[o.l2]); }
    for (const b of Object.values(map.back || {})) if (b?.bS && b.ani !== 2) { const f = set(`Map/Back/${b.bS}.img`); use(f, f.tree[b.ani === 1 ? 'ani' : 'back']?.[b.no]); }
  });

  const out = {};
  for (const [rel, f] of files) {
    if (!f.used.size) continue;
    const same = new Map();
    for (const [pic, u] of f.used) {
      const k = u.maps.join(',');
      if (!same.has(k)) same.set(k, { maps: u.maps, pics: [], px: 0, bytes: 0 });
      const g = same.get(k);
      g.pics.push(pic); g.px += u.px;
      try { g.bytes += fs.statSync(path.join(assetsDir, 'Map', pic)).size; } catch { /* not there: it won't be packed */ }
    }
    const groups = {};
    merge([...same.values()]).forEach((g, i) => { for (const p of g.pics) groups[p] = i + 1; });
    out[rel] = { id: crypto.createHash('sha1').update(JSON.stringify(groups)).digest('hex').slice(0, 10), groups };
  }
  try { fs.writeFileSync(`${kept}.tmp`, JSON.stringify({ id, files: out })); fs.renameSync(`${kept}.tmp`, kept); } catch { /* worked out again next time */ }
  return out;
}

/** How many of two sorted lists' entries are in both. */
function shared(a, b) {
  let i = 0, j = 0, n = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { n++; i++; j++; } else if (a[i] < b[j]) i++; else j++; }
  return n;
}
/** Puts groups together, the pair that saves the most first, until no pair saves anything. */
function merge(list) {
  const saves = (a, b) => {
    if (a.px + b.px > GROUP_PX) return 0;
    const n = shared(a.maps, b.maps);
    return n * REQUEST - (a.maps.length - n) * b.bytes - (b.maps.length - n) * a.bytes;
  };
  const best = list.map(() => null);
  const look = (i) => { const r = { saves: 0, with: -1 }; for (let j = 0; j < list.length; j++) if (j !== i && list[j]) { const v = saves(list[i], list[j]); if (v > r.saves) { r.saves = v; r.with = j; } } best[i] = r; };
  for (let i = 0; i < list.length; i++) look(i);
  for (;;) {
    let i = -1;
    for (let k = 0; k < list.length; k++) if (list[k] && best[k].with >= 0 && (i < 0 || best[k].saves > best[i].saves)) i = k;
    if (i < 0) return list.filter(Boolean);
    const j = best[i].with, a = list[i], b = list[j];
    list[i] = { maps: [...new Set([...a.maps, ...b.maps])].sort((x, y) => x - y), pics: [...a.pics, ...b.pics], px: a.px + b.px, bytes: a.bytes + b.bytes };
    list[j] = null;
    look(i);
    for (let k = 0; k < list.length; k++) {
      if (!list[k] || k === i) continue;
      if (best[k].with === i || best[k].with === j) look(k);
      else { const v = saves(list[k], list[i]); if (v > best[k].saves) best[k] = { saves: v, with: i }; }
    }
  }
}
