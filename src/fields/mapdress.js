/**
 * The looks a map puts on the players in it, from its `user` node: a list of entries, each with conditions (cond) and
 * the items worn (look). Everyone the conditions fit is drawn in them while they are on that map, on top of what they
 * wear: a slot the look leaves out keeps their own item, 0 takes it off. Their own weapon stays unless it names one.
 * (The Forest of Poison Haze turns each job into a hero of old; the Aran tutorial puts the hero's armour on you.)
 */
import { isMadeJob } from '../data/jobs.js';
const KIND = { cap: [100], faceAcc: [101], eyeAcc: [102], earAcc: [103], clothes: [104, 105], pants: [106], shoes: [107], gloves: [108], shield: [109], cape: [110] };
const kind = (id) => Math.floor(id / 10000);
const covers = (slot, id) => (slot === 'weapon' ? kind(id) >= 130 && kind(id) <= 170 : KIND[slot].includes(kind(id)));

/**
 * Whether an entry's conditions fit someone: who = { job, gender, team, self, count(itemId) }.
 * jobCategory: their job's hundreds; target: 1 yourself, 2 everyone else, 3 both; an item is only looked for on you
 * (itemCount: at least that many, 0: none).
 */
function fits(cond, who) {
  if (!cond) return false;
  const n = (k) => (cond[k] === undefined ? null : Number(cond[k]));
  if (n('job') && n('job') !== who.job) return false;
  if (n('jobCategory') && n('jobCategory') !== Math.floor((isMadeJob(who.job) ? who.job % 1000 : who.job) / 100)) return false;
  if (n('gender') !== null && n('gender') !== who.gender) return false;
  if (n('battleFieldTeam') !== null && n('battleFieldTeam') !== who.team) return false;
  if (n('target') && !(n('target') & (who.self ? 1 : 2))) return false;
  if (n('itemId')) {
    if (!who.self) return false;
    const have = who.count(n('itemId')), need = n('itemCount') || 0;
    if (need > 0 ? have < need : have > 0) return false;
  }
  return true;
}

/** The look a map puts on someone, or null for their own. */
export function mapLook(map, who) {
  for (const e of Object.values(map?.data?.user || {})) if (e?.look && fits(e.cond, who)) return e.look;
  return null;
}

/** Item ids as worn, with a map's look over them. */
export function dressed(ids, look) {
  if (!look) return ids;
  let out = [...ids];
  for (const slot of [...Object.keys(KIND), 'weapon']) {
    if (look[slot] === undefined || Number(look[slot]) < 0) continue;
    out = out.filter((id) => !covers(slot, id));
    if (Number(look[slot])) out.push(Number(look[slot]));
  }
  return out;
}
