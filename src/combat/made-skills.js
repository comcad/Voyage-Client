/**
 * Skills made in Voyage-Editor. The game knows what its own skills do by their numbers, in the tables beside the code
 * that uses them; a made skill says it in its data instead, in a node the game's own never have:
 *   own: { type, shape, noAmmo, each, uses, ammo, takes, throws, air, weapon, sound: { use, hit } }
 * type: attack (up close), shot, magic, buff, heal, passive, teleport or jump; shape: how an attack picks its monsters
 * (see the tables' own words); each: a shot
 * flies a ball for each of its hits, not one for all; uses: what it uses up ("star,bullet,arrow"), ammo: only these items of them, takes:
 * how many each time, throws: that item is seen flying; weapon: the weapon types it works with ("30,40"; none: any); sound: other sounds by
 * their path. When its book is loaded, each made skill joins the tables it belongs in, and from there it is drawn,
 * aimed and counted by the same code as the game's.
 */
const joins = [];
const joined = new Set();
/** The tables a file keeps: join(id, own, node) puts a made skill in those it belongs in. */
export const onMadeSkill = (join) => joins.push(join);

/** A skill book was read: its made skills join the tables, once each. */
export function meetMadeSkills(book) {
  for (const [k, node] of Object.entries(book?.skill || {})) {
    const id = Number(k);
    if (!node?.own || joined.has(id)) continue;
    joined.add(id);
    for (const join of joins) join(id, node.own, node);
  }
}

/** What a made skill can use up: is an item of that kind? (A capsule only when it is named.) */
const AMMO = { star: (id) => Math.floor(id / 10000) === 207, bullet: (id) => Math.floor(id / 10000) === 233 && ![2331, 2332].includes(Math.floor(id / 1000)), arrow: (id) => Math.floor(id / 10000) === 206 };
const FIRST = { star: 2070000, bullet: 2330000, arrow: 2060000 };
const namedAmmo = (own) => Object.entries(own.ammo || {}).filter(([k]) => /^\d+$/.test(k)).map(([, v]) => Number(v));
/** Whether a made skill takes that item. */
export function madeTakes(own, id) { const named = namedAmmo(own); return named.length ? named.includes(id) : String(own.uses).split(',').some((k) => AMMO[k]?.(id)); }
/** What someone else's is drawn throwing when their attack doesn't say. */
export const madeThrown = (own) => namedAmmo(own)[0] || FIRST[String(own.uses).split(',')[0]] || 0;
/** What to say when you have none of it. */
export const madeOut = (own) => `You don't have enough ${String(own.uses).split(',').map((k) => ({ star: 'throwing stars', bullet: 'bullets', arrow: 'arrows' }[k])).filter(Boolean).join(' or ')} that this skill can use.`;

const KINDS = { attack: 'melee', shot: 'ranged', magic: 'magic', passive: 'passive' };
/** How SkillBook.kind names a made skill. */
export const madeKind = (own) => KINDS[own.type] || 'special';

/** Whether a made skill works with a weapon of that type (item number / 10000 % 100; 0 none held). */
export const madeWeaponOk = (own, type) => !own.weapon || String(own.weapon).split(',').map(Number).includes(type);
