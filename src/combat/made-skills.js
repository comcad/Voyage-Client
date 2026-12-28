/**
 * Skills made in Voyage-Editor. The game knows what its own skills do by their numbers, in the tables beside the code
 * that uses them; a made skill says it in its data instead, in a node the game's own never have:
 *   own: { type, shape, noAmmo, each, air, weapon, sound: { use, hit } }
 * type: attack (up close), shot, magic, buff, heal, passive, teleport or jump; shape: how an attack picks its monsters
 * (see the tables' own words); each: a shot
 * flies a ball for each of its hits, not one for all; weapon: the weapon types it works with ("30,40"; none: any); sound: other sounds by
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

const KINDS = { attack: 'melee', shot: 'ranged', magic: 'magic', passive: 'passive' };
/** How SkillBook.kind names a made skill. */
export const madeKind = (own) => KINDS[own.type] || 'special';

/** Whether a made skill works with a weapon of that type (item number / 10000 % 100; 0 none held). */
export const madeWeaponOk = (own, type) => !own.weapon || String(own.weapon).split(',').map(Number).includes(type);
