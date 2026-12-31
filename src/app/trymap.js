/**
 * A map by itself (the address with ?ui=map): the game running on it with a character made up here (tryui.js), no sign-in and
 * no server. Voyage-Editor's Maps tab shows it in a frame, with the map as it is being made there. What the server does for a
 * map is done here, as far as it goes without scripts: who and what is on it comes in, monsters are fought and come again,
 * reactors break, seats are sat on, portals lead on to the next map.
 *
 * What the editor sends besides (tryui.js): { ui: 'map', id, name: { streetName, mapName }, at: { x, y } or null, again } (go there, the map
 * asked for anew: to `at`, else staying where you stand on it, or with `again` from where players arrive), { ui: 'file', n, tree, pictures: address -> Blob } (the answer to 'want'; no tree: as the game has it),
 * { ui: 'where' }. What it is told: { ui: 'want', n, rel } (does the editor have its own of this file?), { ui: 'moved', id },
 * { ui: 'where', ... }, { ui: 'said', text } (something a server would have done).
 */
import { prepare } from '../data/assets.js';
import { mapPath } from '../world/map.js';

/** The files the editor may have its own of: maps, what they are made of, and who is on them. */
const THEIRS = /^(?:Map\/(?:Map|Obj|Tile|Back)|Npc|Mob|Reactor)\/|^String\/(?:Map|Npc|Mob)\.img$/, NONE = 999999999, AGAIN_MS = 7000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Has the files a map is made of asked of the editor first. Returns { answer(m): its answers, forget(): all of them asked again, name(id, words) }. */
export function filesFrom(assets, tell) {
  const plain = assets.json.bind(assets), asked = new Map(), had = new Set(), pictures = new Map(), names = new Map();
  let n = 0;
  assets.instead = (canvas) => pictures.get(canvas)?.url || null;
  async function get(rel) {
    const got = await new Promise((r) => { const k = ++n; asked.set(k, r); tell({ ui: 'want', n: k, rel }); setTimeout(() => { asked.delete(k); r(null); }, 15000); });
    if (!got?.tree) {
      // (as the game has it: the same way as ever, under a name of its own for the moment)
      assets.jsonCache.delete(rel);
      const own = await plain(rel);
      return rel === 'String/Map.img' ? named(own) : own;
    }
    for (const [at, blob] of Object.entries(got.pictures || {})) {
      const was = pictures.get(at);
      if (was?.size === blob.size) continue;
      if (was) { URL.revokeObjectURL(was.url); assets.imgCache.delete(at); }
      pictures.set(at, { url: URL.createObjectURL(blob), size: blob.size });
    }
    const tree = prepare(got.tree, rel.split('/')[0], rel);
    return rel === 'String/Map.img' ? named(tree) : tree;
  }
  /** The maps' names, with those being made. */
  function named(tree) {
    const out = { ...tree };
    for (const [id, words] of names) { for (const [k, v] of Object.entries(out)) if (v?.[id]) { out[k] = { ...v }; delete out[k][id]; } out.made = { ...out.made, [id]: words }; }
    return out;
  }
  assets.json = (rel) => {
    if (!THEIRS.test(rel) || assets.jsonCache.has(rel)) return plain(rel);
    had.add(rel);
    const p = get(rel).then((tree) => { assets.jsonCache.set(rel, Promise.resolve(tree)); return tree; });
    assets.jsonCache.set(rel, p);
    return p;
  };
  return {
    answer(m) { asked.get(m.n)?.(m); asked.delete(m.n); },
    forget() { for (const rel of had) assets.jsonCache.delete(rel); had.clear(); },
    name(id, words) { if (words) names.set(String(id), words); },
  };
}

/** Does on `net` (a connection to nobody) what the server would for the map `game()` is on. */
export function mapServer(net, assets, game, tell) {
  let here = new Map(), oid = 1000, on = null;   // here: oid -> what is on the map ({ kind, l, hp, ... }); on: the map it is of
  const emit = (name, ...a) => net.emit(name, ...a), free = () => setTimeout(() => emit('exclusiveAnswered'), 60);
  const say = (text) => { tell({ ui: 'said', text }); };
  const floor = (l) => { const f = on.fh.get(Number(l.fh)) || on.fh.below(Number(l.x), Number(l.cy ?? l.y) - 5, 400); return f?.id || 0; };

  async function mob(l, first) {
    const m = on, src = await assets.json(`Mob/${String(Number(l.id)).padStart(7, '0')}.img`), max = Number(src?.info?.maxHP) || 100, id = ++oid, fh = floor(l);
    if (!src || on !== m) return;
    here.set(id, { kind: 'm', l, hp: max, max, mp: Number(src.info?.maxMP) || 0, after: false });
    const d = { oid: id, id: Number(l.id), x: Number(l.x), y: Number(l.cy ?? l.y), stance: Number(l.f) ? 0 : 1, fh, homeFh: fh, newSpawn: !first, appear: first ? -1 : -2, option: 0, team: 0, statuses: [] };
    emit('spawnMob', d); emit('controlMob', d, false);
  }
  function reactor(l) {
    const id = ++oid;
    here.set(id, { kind: 'r', l, state: 0 });
    emit('reactorSpawn', { oid: id, id: Number(l.id), state: 0, x: Number(l.x), y: Number(l.y), flip: !!Number(l.f), name: l.name || '' });
  }
  const later = (ms, fn) => { const m = on; setTimeout(() => { if (on === m && game()?.map === m) fn(); }, ms); };
  net.mapLoaded = () => {
    on = game().map; here = new Map();
    for (const l of Object.values(on.data?.life || {})) {
      if (!l?.id || Number(l.hide)) continue;
      if (l.type === 'm') { mob(l, true); continue; }
      const id = ++oid, n = { oid: id, id: Number(l.id), x: Number(l.x), y: Number(l.cy ?? l.y), facingRight: !!Number(l.f), fh: floor(l), rx0: Number(l.rx0 ?? l.x), rx1: Number(l.rx1 ?? l.x) };
      here.set(id, { kind: 'n', l });
      emit('spawnNpc', n); emit('controlNpc', true, n);
    }
    for (const l of Object.values(on.data?.reactor || {})) if (l?.id) reactor(l);
    tell({ ui: 'moved', id: on.id });
  };

  // ---- portals
  const field = (mapId, portal) => emit('setField', { mapId, portal, serverTime: BigInt(Date.now()) * 10000n + 116444736000000000n });
  net.enterPortal = async (name) => {
    const p = game().map.portals.find((x) => x.pn === name), to = Number(p?.tm);
    if (p && to !== NONE) {
      const next = to === game().map.id ? game().map.data : await assets.json(mapPath(to));
      if (next) { const at = Object.entries(next.portal || {}).find(([, x]) => x?.pn === p.tn); field(to, at ? Number(at[0]) : 0); if (p.script) say(`In the game this portal also runs its script, ${p.script}.`); return; }
      say(`This portal leads to map ${to}, which there is none of.`);
    }
    emit('blocked', 'map', 1); free();
  };
  net.scriptPortal = (name) => { const p = game().map.portals.find((x) => x.pn === name); say(`This portal runs a script on the server${p?.script ? `, ${p.script}` : ''}: nothing comes of it here.`); free(); };

  // ---- people
  net.npcTalk = (id) => {
    const n = here.get(id);
    free();
    if (n) emit('npcTalk', { npc: Number(n.l.id), speaker: 0, type: 0, text: 'Hello! What I say, sell or do in the game is kept on the server, so there is nothing more to me here.', prev: false, next: false });
  };
  net.npcReply = free;

  // ---- monsters
  function hurt(id, damage) {
    const m = here.get(id);
    if (m?.kind !== 'm' || !(damage > 0) || m.hp <= 0) return;
    m.hp -= damage; m.after = true;
    emit('mobHp', id, Math.max(0, Math.ceil((m.hp * 100) / m.max)));
    if (m.hp > 0) return;
    here.delete(id);
    emit('killMob', id, 1);   // (the game lets the blow land first)
    const every = Number(m.l.mobTime) || 0;
    if (every >= 0) later(Math.min(30000, Math.max(AGAIN_MS, every * 1000)), () => mob(m.l, false));
  }
  const sum = (list) => list.reduce((s, d) => s + (Number(d) > 0 ? Number(d) : 0), 0);
  net.attack = (kind, o) => { for (const t of o.targets || []) hurt(t.oid, sum(t.dmg || [])); };
  net.touchAttack = (o) => hurt(o.mob, sum([o.dmg].flat()));
  net.summonAttack = (s, owner, hits) => { for (const t of hits || []) hurt(t.oid ?? t.mob, sum([t.dmg].flat())); };
  net.fieldDamageMob = (id, damage) => hurt(id, damage);
  net.moveMob = (id) => { const m = here.get(id); if (m) setTimeout(() => emit('mobMoveResponse', id, { aggro: m.after, mp: m.mp, stale: false }), 30); };
  // (a blow never kills: all your HP is back instead)
  net.takeDamage = ({ damage }) => { const s = game().stats, left = s.hp - Math.max(0, damage); emit('stats', { hp: left > 0 ? left : s.maxHp }, false); };

  // ---- reactors and seats
  net.damageReactor = async (id, bySkill, stance) => {
    const r = here.get(id), it = game().reactors?.get(id);
    if (!r || !it) return;
    const evs = it.events(r.state), k = Math.max(0, evs.findIndex((e) => Number(e?.type) >= 0 && Number(e?.type) <= 4)), to = Number(evs[k]?.state);
    if (!Number.isFinite(to)) return;
    r.state = to;
    const at = { oid: id, state: to, x: Number(r.l.x), y: Number(r.l.y) };
    if (it.events(to).length) { emit('reactorHit', { ...at, delay: 0, index: k, block: 0 }); return; }
    here.delete(id);
    emit('reactorDestroy', at);
    later(Math.min(30000, Math.max(AGAIN_MS, (Number(r.l.reactorTime) || 0) * 1000)), () => reactor(r.l));
  };
  net.cancelChair = (id) => setTimeout(() => emit('cancelChair', id), 60);
}

/** Goes to a map as it is now, at a place or where players arrive; false when it can't be. */
export async function goTo(g, id, at, again) {
  while (g.loading) await wait(80);
  const had = g.map;
  if (!at && !again && had?.id === id) at = { x: g.player.x, y: g.player.y - 5 };
  await g.changeMap(id, at ? { pos: at } : { portal: 'sp' });
  if (at && !g.player.fh && g.map !== had) { const f = g.map.fh.below(at.x, at.y, 4000); if (!f) g.placeAtPortal(g.map.spawnPortal('sp')); }   // (over nothing at all: where players arrive)
  return g.map !== had;
}
