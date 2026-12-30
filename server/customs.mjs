/**
 * The assets' customs folder (assets/customs), laid out like the assets: a file there is served in place of the
 * assets' own of the same name, and a file only it has is served as well. Voyage-Editor publishes there, and
 * Voyage-Server reads the same files, so players and the game server see the same game.
 *
 * The page asks for a changed file by its version (/config.json lists them), so a copy a browser kept of the one
 * before isn't used: the list is read again when it is asked for, at most every couple of seconds, which makes a
 * file published while the server runs reach players the next time they change maps.
 *
 * A pack is a great many things brought in at once (customs/_packs/<name>.json: `at`, when, and `imgs`, the .imgs it
 * brought, whose files are among the others). They aren't looked at one by one: such an .img is only listed once its
 * JSON is newer than the pack, and a picture of it changed by itself isn't noticed.
 */
import fs from 'fs';
import path from 'path';

export class Customs {
  constructor(assetsDir) {
    this.dir = path.join(assetsDir, 'customs');
    this.read = 0;
    this.list = { versions: {}, imgs: new Set() };
    this.packs = new Map();     // a pack's file -> { at: its date, pack }, as last read
    this.folders = new Map();   // a folder with .imgs of packs -> { at: its date, when it was looked through, what it has }
  }

  /** Which .imgs came in packs, each with when: read again when a pack's file changes. */
  packed() {
    const dir = path.join(this.dir, '_packs'), all = new Map();
    let names = [];
    try { names = fs.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { /* none */ }
    for (const f of names) {
      let at = 0;
      try { at = fs.statSync(path.join(dir, f)).mtimeMs; } catch { continue; }
      if (this.packs.get(f)?.at !== at) {
        let pack = null;
        try { pack = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { /* half written: read again the next time */ }
        if (!pack) continue;
        this.packs.set(f, { at, came: Number(pack.at) || 0, imgs: [...(pack.imgs || []), ...Object.keys(pack.nodes || {})] });
        this.folders.clear();
      }
      const p = this.packs.get(f);
      for (const img of p.imgs) all.set(img, p.came);
    }
    if (this.packs.size > names.length) for (const f of this.packs.keys()) if (!names.includes(f)) { this.packs.delete(f); this.folders.clear(); }
    return this.packs.size ? all : null;
  }

  /**
   * A folder many of whose .imgs came in packs, looked through: every file's date again only when something was put in it
   * or taken out (the editor writes that way), or after half a minute (a file changed where it is).
   */
  many(dir, rel, entries, packs) {
    let at = 0;
    try { at = fs.statSync(dir).mtimeMs; } catch { /* gone */ }
    const had = this.folders.get(rel), now = Date.now();
    if (had && had.at === at && now - had.looked < 30000) return had;
    const out = { at, looked: now, imgs: [], versions: {}, rest: [] };
    for (const e of entries) {
      const img = e.isDirectory() ? (e.name.endsWith('.img') ? e.name : '') : e.name.endsWith('.img.json') ? e.name.slice(0, -5) : '', came = img && packs.get(`${rel}/${img}`);
      if (!came) { out.rest.push(e); continue; }
      if (e.isDirectory()) continue;
      let mtime = 0;
      try { mtime = Math.floor(fs.statSync(path.join(dir, e.name)).mtimeMs); } catch { continue; }
      out.imgs.push(`${rel}/${img}`);
      if (mtime > came) out.versions[`${rel}/${img}`] = mtime;
    }
    this.folders.set(rel, out);
    return out;
  }

  /**
   * What the customs folder holds now: `versions`, a version for each .img it changes (its JSON or any of its
   * pictures: "Npc/9010000.img") and for each other file it has ("Npc/_custom/npcs/x.png"); `imgs`, the .imgs it
   * changes.
   */
  now() {
    if (Date.now() - this.read < 2000) return this.list;
    const versions = {}, imgs = new Set(), packs = this.packed(), holds = packs && new Set([...packs.keys()].map((img) => img.slice(0, img.lastIndexOf('/'))));
    const walk = (dir, rel) => {
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      if (holds?.has(rel)) {
        const found = this.many(dir, rel, entries, packs);
        for (const img of found.imgs) imgs.add(img);
        Object.assign(versions, found.versions);
        entries = found.rest;
      }
      for (const e of entries) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { walk(path.join(dir, e.name), r); continue; }
        let mtime = 0;
        try { mtime = fs.statSync(path.join(dir, e.name)).mtimeMs; } catch { continue; }
        // the .img a file belongs to: its JSON, or a picture in its folder
        const m = /^(.*?\.img)(?:\.json$|\/)/.exec(r);
        const key = m ? m[1] : r;
        if (m) imgs.add(key);
        versions[key] = Math.max(versions[key] || 0, Math.floor(mtime));
      }
    };
    walk(this.dir, '');
    for (const k of Object.keys(versions)) versions[k] = versions[k].toString(36);
    this.list = { versions, imgs };
    this.read = Date.now();
    return this.list;
  }

  /** Whether the customs folder changes this .img ("Npc/9010000.img"). */
  has(img) { return this.now().imgs.has(img); }
}

/**
 * Which assets these are: a short id from when each of the assets' top folders last changed. Extracting the assets
 * again gives a new one, and the page asks for files by it, so copies a browser kept of the old ones aren't used.
 */
export function assetsId(assetsDir) {
  let text = '';
  try {
    for (const e of fs.readdirSync(assetsDir, { withFileTypes: true })) {
      if (e.isDirectory() && e.name !== 'customs') text += `${e.name}:${Math.floor(fs.statSync(path.join(assetsDir, e.name)).mtimeMs)};`;
    }
  } catch { return ''; }
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  return text ? (h >>> 0).toString(36) : '';
}
