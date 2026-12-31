/**
 * Everything of the game a look can show by its name (Voyage-Editor's src/editor/lookvalues.js lists them, with what each is):
 * valueOf gives it as text, partOf how much of it there is (0 to 1, for a bar that fills), iconOf the picture of it. A name is
 * its parts with dots between: "mesos", "party.2.name", "worn.weapon.watk", "item.2000000.count".
 */
import { EXP, jobName } from '../../data/data.js';
import { critical } from '../../combat/skills.js';

const SLOT = { hat: 1, face: 2, eye: 3, earrings: 4, top: 5, bottom: 6, shoes: 7, gloves: 8, cape: 9, shield: 10, weapon: 11, ring1: 12, ring2: 13, ring3: 15, ring4: 16, pendant: 17, mount: 18, saddle: 19, medal: 49, belt: 50 };
for (const k of ['hat', 'face', 'eye', 'earrings', 'top', 'bottom', 'shoes', 'gloves', 'cape', 'shield', 'weapon', 'ring1', 'ring2', 'ring3', 'ring4']) SLOT[`cash${k}`] = SLOT[k] + 100;
const TAB = { equip: 1, use: 2, setup: 3, etc: 4, cash: 5 }, STATS = ['str', 'dex', 'int', 'luk'];
const n = (v) => Number(v || 0).toLocaleString('en-US'), two = (v) => String(v).padStart(2, '0'), share = (a, b) => (b > 0 ? Math.max(0, Math.min(1, a / b)) : 0), pct = (a, b) => Math.floor(share(a, b) * 100);
const lasts = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`; };
const wm = (g) => g.windows, itemNamed = (g, id) => (id ? wm(g)?.itemName(id) || '' : ''), mobName = (g, id) => wm(g)?.strings?.mob?.[id]?.name || '';
/** What the game says of an item, without its signs for colours. */
const said = (g, id) => (wm(g)?.desc(id) || '').replace(/\\r/g, '').replace(/\\n/g, '\n').replace(/#\w?/g, '');
let maps = null;
/** A map's name and street, [name, street], once the list of them is in. */
function mapOf(g, id) {
  const all = wm(g)?.strings?.map;
  if (!maps && all) { maps = new Map(); for (const r of Object.values(all)) for (const [k, m] of Object.entries(r || {})) if (m?.mapName) maps.set(Number(k), [m.mapName, m.streetName || '']); }
  return maps?.get(Number(id)) || ['', ''];
}

// ---------------------------------------------------------------- what each is about
const memo = { at: 0, by: new Map() };
/** `make()`'s answer, kept for a tenth of a second (many of a look's own ask for the same). */
function once(key, make) { const now = performance.now(); if (now - memo.at > 100) { memo.at = now; memo.by.clear(); } if (!memo.by.has(key)) memo.by.set(key, make()); return memo.by.get(key); }
const detail = (g) => once('detail', () => g.statWindow()), crit = (g) => once('crit', () => critical(g, Math.floor((g.weaponId() || 0) / 10000)));
const partyOf = (g) => once('party', () => (g.party?.members || []).map((m) => (m.id === g.player.id ? { ...m, level: g.stats?.level ?? m.level, job: g.stats?.job ?? m.job, hp: g.stats?.hp, maxHp: g.maxHpShown(), channel: g.channel } : m)));
const buddiesOf = (g) => once('buddies', () => [...(g.buddies || [])].sort((a, b) => (b.channel >= 0) - (a.channel >= 0)));
const matesOf = (g) => once('mates', () => [...(g.guild?.members || [])].sort((a, b) => !!b.online - !!a.online || a.rank - b.rank));
const questsOf = (g) => once('quests', () => { const book = g.quests, seen = wm(g)?.wins.questalarm?.state?.ids || []; return book ? [...new Set([...seen.filter((id) => book.status(id) === 1), ...Object.keys(book.started).map(Number).filter((id) => book.info[id]?.name)])] : []; });
const buffsOf = (g) => once('buffs', () => g.vfx?.buffList?.().filter((b) => b.source) || []);
const bagOf = (g, tab) => Object.values(g.inventory?.[TAB[tab]] || {}), roomOf = (g, tab) => g.inventory?.limits?.[TAB[tab]] || 24;
/** What a quest still asks for: [{ what, have, need }]. */
function needsOf(g, id) {
  return once(`needs${id}`, () => {
    const book = g.quests, r = book?.requirements(id);
    if (!r || book.status(id) !== 1) return [];
    return [...r.mobs.map((m) => ({ what: mobName(g, m.id), have: m.have, need: m.need })), ...r.items.filter((i) => (i.count ?? 0) > 0).map((i) => ({ what: itemNamed(g, i.id), have: g.itemCount(i.id), need: i.count })), ...(r.meso ? [{ what: 'Mesos', have: g.meso, need: r.meso }] : [])];
  });
}
/** Of a quest: its name, how it stands and what is still to do, a line for each. */
function quest(g, id, f) {
  const book = g.quests;
  if (!book) return '';
  const all = needsOf(g, id), line = (r) => (r ? `${r.what} ${Math.min(r.have, r.need)} / ${r.need}` : '');
  if (/^need\d$/.test(f)) return line(all[Number(f[4]) - 1]);
  return { id, name: book.name(id), state: ['Not started', 'In progress', 'Done'][book.status(id)], needs: all.map(line).join('\n'), 'done%': all.length ? Math.floor((all.reduce((s, r) => s + share(r.have, r.need), 0) / all.length) * 100) : book.status(id) === 2 ? 100 : 0, record: book.started[id] || '' }[f];
}
/** Of an item one has: its name, how many, and what an equip has on it. */
function thing(g, it, f) {
  if (!it) return f === 'count' ? 0 : '';
  const by = { name: () => itemNamed(g, it.id), id: () => it.id, count: () => n(it.quantity ?? 1), upgrades: () => it.level ?? 0, slots: () => it.slots ?? 0, owner: () => it.owner || '', level: () => it.itemLevel ?? 0, need: () => wm(g)?.info(it.id)?.reqLevel ?? 0, about: () => said(g, it.id) };
  return by[f] ? by[f]() : it[f] ?? '';
}
const skill = (g, id, f) => { const s = g.skills; if (!s) return ''; s.ensure?.(id); return { id, name: s.strings ? s.name(id) : '', level: s.level(id), max: s.maxLevel(id) || 0, cooldown: s.cooldownLeft(id) ? Math.ceil(s.cooldownLeft(id) / 1000) : '' }[f]; };
/** The skill, item or action a key or quick slot is for. */
const keyed = (g, i) => { const code = g.quickKeys?.[i - 1]; return code === undefined ? null : g.keymap?.[code] || null; };
const petOf = (g, i) => g.myPets?.()[i - 1] || null, ofPet = (g, p) => (p && g.petItem(p)?.pet) || null;
const mateOf = (g, m, f) => (!m ? '' : { name: m.name, level: m.level, job: jobName(m.job), channel: m.channel >= 0 ? m.channel + 1 : '-', where: m.map ? mapOf(g, m.map)[0] : '', hp: m.hp ?? '', maxhp: m.maxHp ?? '', 'hp%': m.maxHp ? pct(m.hp, m.maxHp) : '', online: m.online || m.channel >= 0 ? 'Online' : 'Offline', rank: g.guild?.ranks?.[m.rank - 1] || '' }[f]);
const life = (g, kind) => (g.map?.life || []).filter((e) => e.kind === kind && !e.dying && !e.removed && e.online !== false);
const boss = (g) => g.vfx?.boss || null, bossId = (g) => { const b = boss(g); return b ? once(`boss${b.oid}`, () => Number((g.map?.life || []).find((e) => e.kind === 'Mob' && Number(e.oid) === b.oid)?.spawn?.id || b.oid)) : 0; };
const clockLeft = (g) => (g.clock ? Math.max(0, g.clock.end - performance.now()) : 0);
function bookLevel(g) { let level = 0, next = 1; const have = Object.keys(g.monsterBook?.cards || {}).length; do { level++; next += level * 10; } while (have >= next); return level; }
const came = performance.now();

/** By the first part of a name: (g, the parts after it) -> text. */
const TELLS = {
  exp: (g, [f]) => { const need = EXP[g.stats.level] || 0; return { left: n(Math.max(0, need - g.stats.exp)) }[f]; },
  base: (g, [k]) => (STATS.includes(k) ? g.stats[k] : undefined), added: (g, [k]) => (STATS.includes(k) ? g.totalStat(k) - g.stats[k] : undefined), total: (g, [k]) => (STATS.includes(k) ? g.totalStat(k) : undefined),
  attack: (g, [f]) => { const a = detail(g).attack || [0, 0]; return { min: a[0], max: a[1], range: `${a[0]} ~ ${a[1]}`, power: g.watk() }[f]; },
  combat: (g, [f]) => { const d = detail(g), v = d[f]; if (f === 'crit') return crit(g)?.rate || 0; if (f === 'critdamage') return crit(g)?.dmg || 0; if (f === 'combo') return g.comboValue?.() || 0; if (f === 'arancombo') return g.aranCombo || 0; if (f === 'energy') return Math.floor((g.energy || 0) / 100); return Array.isArray(v) ? v[0] + v[1] : f === 'speed' || f === 'jump' ? v : undefined; },
  me: (g, [f]) => ({ id: g.player.id, gender: g.stats.gender ? 'Female' : 'Male', sp: g.stats.sp, 'hp%': pct(g.stats.hp, g.maxHpShown()), 'mp%': pct(g.stats.mp, g.maxMpShown()), x: Math.round(g.player.x), y: Math.round(g.player.y), chair: g.player.chair ? itemNamed(g, g.player.chair) : '' }[f]),
  bag: (g, [tab, a, f]) => (!TAB[tab] ? undefined : f ? thing(g, g.inventory?.[TAB[tab]]?.[Number(a)], f) : { used: bagOf(g, tab).length, max: roomOf(g, tab), free: roomOf(g, tab) - bagOf(g, tab).length }[a]),
  worn: (g, [slot, f]) => (SLOT[slot] ? thing(g, g.inventory?.equipped?.[-SLOT[slot]], f) : undefined),
  item: (g, [id, f]) => ({ name: itemNamed(g, Number(id)), count: n(g.itemCount(Number(id))), about: said(g, Number(id)) }[f]),
  skill: (g, [id, f]) => skill(g, Number(id), f),
  quick: (g, [i, f]) => { const k = keyed(g, Number(i)); if (!k) return ''; return { name: k.type === 1 ? skill(g, k.action, 'name') : k.type === 8 ? g.macros?.[k.action]?.name || '' : [2, 3, 7].includes(k.type) ? itemNamed(g, k.action) : '', count: [2, 3, 7].includes(k.type) ? n(g.itemCount(k.action)) : '' }[f]; },
  macro: (g, [i, f]) => (f === 'name' ? g.macros?.[Number(i) - 1]?.name || '' : undefined),
  buffs: (g, [f]) => (f === 'count' ? buffsOf(g).length : undefined),
  buff: (g, [i, f]) => { const b = buffsOf(g)[Number(i) - 1]; if (!b) return ''; return { name: b.source > 0 ? skill(g, b.source, 'name') : itemNamed(g, -b.source), left: b.noClock ? '' : lasts(b.until - Date.now()) }[f]; },
  pets: (g, [f]) => (f === 'count' ? g.myPets?.().length || 0 : undefined),
  pet: (g, [i, f]) => { const p = petOf(g, Number(i)), o = ofPet(g, p); if (!p) return ''; return { name: p.name || o?.name || '', kind: itemNamed(g, p.id), level: o?.level ?? 1, closeness: n(o?.closeness), fullness: o?.fullness ?? 100 }[f]; },
  mount: (g, [f]) => { const m = g.mountInfo, it = g.inventory?.equipped?.[-18]; return { name: it ? itemNamed(g, it.id) : '', level: m?.level ?? '', exp: m?.exp ?? '', tired: m?.tired ?? '' }[f]; },
  quests: (g, [f]) => ({ doing: questsOf(g).length, done: g.quests?.completedCount?.() ?? 0 }[f]),
  quest: (g, [id, f]) => quest(g, Number(id), f), doing: (g, [i, f]) => { const id = questsOf(g)[Number(i) - 1]; return id ? quest(g, id, f) : ''; },
  party: (g, [a, f]) => (f ? mateOf(g, partyOf(g)[Number(a) - 1], f) : { count: partyOf(g).length, leader: partyOf(g).find((m) => m.id === g.party.leader)?.name || '' }[a]),
  buddies: (g, [f]) => ({ count: g.buddies?.length || 0, online: (g.buddies || []).filter((b) => b.channel >= 0).length, max: g.buddyCapacity || 0 }[f]), buddy: (g, [i, f]) => mateOf(g, buddiesOf(g)[Number(i) - 1], f),
  guild: (g, [f]) => { const G = g.guild, me = G?.members?.find((m) => m.id === g.player.id); return { name: G?.name || '', rank: G ? G.ranks?.[(me?.rank || 5) - 1] || '' : '', members: G?.members?.length || 0, online: (G?.members || []).filter((m) => m.online).length, max: G?.capacity || 0, points: n(G?.gp), notice: G?.notice || '', master: G?.members?.find((m) => m.rank === 1)?.name || '' }[f]; },
  mate: (g, [i, f]) => mateOf(g, matesOf(g)[Number(i) - 1], f), alliance: (g, [f]) => ({ name: g.alliance?.name || '', notice: g.alliance?.notice || '', guilds: g.allianceGuilds?.length || 0 }[f]),
  family: (g, [f]) => { const F = g.family; return { name: F?.name || '', precepts: F?.message || '', rep: n(F?.rep), total: n(F?.totalRep), today: n(F?.todayRep), juniors: F?.juniors ?? 0 }[f]; },
  map: (g, [f]) => { const id = g.map?.id, [name, street] = mapOf(g, id); return { name, street, id: id ?? '', players: (g.others?.size || 0) + 1, monsters: life(g, 'Mob').length, npcs: life(g, 'Npc').length, drops: g.drops?.size || 0, left: g.clock ? lasts(clockLeft(g)) : '' }[f]; },
  boss: (g, [f]) => { const b = boss(g); return b ? { name: mobName(g, bossId(g)), hp: n(b.hp), maxhp: n(b.maxHp), 'hp%': pct(b.hp, b.maxHp) }[f] : ''; },
  book: (g, [f]) => { const c = Object.entries(g.monsterBook?.cards || {}); return { level: bookLevel(g), kinds: c.length, cards: c.reduce((s, [, v]) => s + v, 0), special: c.filter(([id]) => Number(id) >= 2388000).length, full: c.filter(([, v]) => v >= 5).length }[f]; },
  now: (g, [f]) => { const d = new Date(), h = d.getHours(); return { time: `${two(h)}:${two(d.getMinutes())}`, seconds: `${two(h)}:${two(d.getMinutes())}:${two(d.getSeconds())}`, ampm: `${h % 12 || 12}:${two(d.getMinutes())} ${h < 12 ? 'AM' : 'PM'}`, date: d.toLocaleDateString(), day: d.toLocaleDateString('en-US', { weekday: 'long' }), played: lasts(performance.now() - came) }[f]; },
  game: (g, [f]) => ({ fps: Math.round(g.fps || 0), channels: g.channelCount || '' }[f]),
};
/** What `key` is now, as text; undefined: there is nothing by that name. */
export function valueOf(g, key) {
  if (!g?.stats) return '';
  const [head, ...rest] = key.split('.'), of = Object.hasOwn(TELLS, head) && rest.length ? TELLS[head] : null;
  try { return of?.(g, rest); } catch { return ''; }   // (something of it isn't there yet)
}

const SHARES = {
  skill: (g, [id]) => { const left = g.skills?.cooldownLeft(Number(id)) || 0; return left ? share(left, g.skills.cooldownTotal?.[Number(id)] || left) : 0; },
  buff: (g, [i]) => { const b = buffsOf(g)[Number(i) - 1]; return !b ? 0 : b.noClock ? 1 : share(b.until - Date.now(), b.dur || b.until - Date.now()); },
  pet: (g, [i]) => { const p = petOf(g, Number(i)); return p ? share(ofPet(g, p)?.fullness ?? 100, 100) : 0; }, mount: (g) => share(g.mountInfo?.tired || 0, 100),
  bag: (g, [tab]) => share(bagOf(g, tab).length, roomOf(g, tab)), combat: (g, [f]) => (f === 'energy' ? share(g.energy || 0, 10000) : 0),
  party: (g, [i]) => { const m = partyOf(g)[Number(i) - 1]; return m?.maxHp ? share(m.hp, m.maxHp) : 0; },
  quest: (g, [id]) => share(Number(quest(g, Number(id), 'done%')), 100), doing: (g, [i]) => { const id = questsOf(g)[Number(i) - 1]; return id ? share(Number(quest(g, id, 'done%')), 100) : 0; },
  boss: (g) => { const b = boss(g); return b ? share(b.hp, b.maxHp) : 0; }, map: (g) => (g.clock ? share(clockLeft(g), g.clock.dur) : 0),
  guild: (g) => share(g.guild?.members?.length || 0, g.guild?.capacity || 0), buddies: (g) => share(g.buddies?.length || 0, g.buddyCapacity || 0),
};
/** How much of it there is, 0 to 1. */
export function partOf(g, key) { const [head, ...rest] = key.split('.'); try { return (g?.stats && Object.hasOwn(SHARES, head) && SHARES[head](g, rest)) || 0; } catch { return 0; } }

const PICTURES = {
  worn: (g, [slot]) => { const it = g.inventory?.equipped?.[-SLOT[slot]]; return it && wm(g).icon(it.id); }, bag: (g, [tab, i]) => { const it = g.inventory?.[TAB[tab]]?.[Number(i)]; return it && wm(g).icon(it.id); }, item: (g, [id]) => wm(g).icon(Number(id)),
  skill: (g, [id]) => { g.skills?.ensure?.(Number(id)); return g.skills?.icon(Number(id)); }, pet: (g, [i]) => { const p = petOf(g, Number(i)); return p && wm(g).icon(p.id); }, mount: (g) => { const it = g.inventory?.equipped?.[-18]; return it && wm(g).icon(it.id); },
  buff: (g, [i]) => { const b = buffsOf(g)[Number(i) - 1]; if (b?.source > 0) g.skills?.ensure?.(b.source); return b && (b.source > 0 ? g.skills?.icon(b.source) : wm(g).icon(-b.source)); }, quick: (g, [i]) => g.statusBar?.quick?.[Number(i) - 1]?.node,
};
/** The picture of it (a node of the game's files), or null while there is none. */
export function iconOf(g, key) { const [head, ...rest] = key.split('.'); try { return (g?.stats && Object.hasOwn(PICTURES, head) && PICTURES[head](g, rest)) || null; } catch { return null; } }
