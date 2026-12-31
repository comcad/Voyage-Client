/**
 * What a job's number says. The classes made in Voyage-Editor are 4000-9999: T x 1000 + the kind they fight as x 100
 * (1 warrior, 2 magician, 3 bowman, 4 thief, 5 pirate) + 10 for each branch + 0, 1 or 2 for the 2nd, 3rd and 4th job.
 * They all start from the Beginner, whose skills they keep.
 */
export const isMadeJob = (job) => job >= 4000 && job <= 9999 && Math.floor(job / 100) % 10 >= 1 && Math.floor(job / 100) % 10 <= 5;

/** The job a line starts from, which its beginner skills are numbered by: 0, 1000 (Noblesse), 2000 (Legend) or 2001 (Evan). */
export function beginnerOf(job) {
  if (isMadeJob(job)) return 0;
  return Math.floor(job / 100) === 22 || job === 2001 ? 2001 : Math.floor(job / 1000) * 1000;
}

/** An Explorer thief's or a made one's: their daggers go by LUK. */
export const isThief = (job) => Math.floor((isMadeJob(job) ? job % 1000 : job) / 100) === 4;

/** The made classes' jobs by number: { name, class, from, level, quest } (Etc/CustomJobs.img in the customs folder). */
export const madeJobs = {};

/** Read once as the page starts, when the customs folder has any. */
export async function loadMadeJobs(assets, custom) {
  if (!custom?.['Etc/CustomJobs.img']) return;
  Object.assign(madeJobs, (await assets.json('Etc/CustomJobs.img').catch(() => null)) || {});
}

/** What an item's reqJob is of: a bit for each kind of the game's, beginners with one of their own here (alone they are -1, as in the game's items). */
const BEGINNERS = 32, kindBit = (job) => { const k = Math.floor((job % 1000) / 100); return k ? 1 << (k - 1) : BEGINNERS; };
/** The class a made job is of, by the number of its 1st job. */
export const classOf = (job) => Math.floor(job / 100) * 100;
/** The made classes there are: [{ id, name }]. */
export const madeClasses = () => Object.keys(madeJobs).map(Number).filter((id) => isMadeJob(id) && id % 100 === 0).sort((a, b) => a - b).map((id) => ({ id, name: madeJobs[id].class || madeJobs[id].name || `Class ${id}` }));
/**
 * Whether someone of `job` may wear an item with `info`: reqJob is 0 for everyone, -1 for beginners, else a bit for each
 * kind (1 warrior, 2 magician, 4 bowman, 8 thief, 16 pirate). A made class wears what beginners do and what the kind it
 * fights as does, unless it was told otherwise (its `wears`, bits again); an item that names classes itself (reqMade) is
 * for those of them and no other.
 */
export function jobWears(info, job) {
  const req = Number(info?.reqJob) || 0;
  if (req === 0) return true;
  const bits = req === -1 ? BEGINNERS : req;
  if (!isMadeJob(job)) return (bits & kindBit(job)) !== 0;
  const c = classOf(job), named = info.reqMade;
  if (named && typeof named === 'object') return Object.values(named).some((id) => Number(id) === c);
  return (bits & (Number(madeJobs[c]?.wears) || BEGINNERS | kindBit(job))) !== 0;
}

const EXPLORERS = [100, 200, 300, 400, 500];
/** Whether a quest that lists `jobs` takes someone of `job`: one for every Explorer class takes the made ones too. */
export const questTakes = (jobs, job) => jobs.includes(job) || (isMadeJob(job) && EXPLORERS.every((j) => jobs.includes(j)));
