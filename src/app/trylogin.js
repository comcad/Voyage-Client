/**
 * The login by itself (the address with ?ui=login): the game's own login screens, from the title to the characters, with
 * nobody asked: any name and password gets in, the worlds and characters are made up here, a character can be made and
 * deleted. Voyage-Editor's Login screens tab shows it in a frame, with the login being made there on it (Try it).
 * Nothing done here is kept.
 *
 * What the editor sends (postMessage): { ui: 'look', tree, pictures, open: the step to begin at }, { ui: 'open', id: a step },
 * { ui: 'pick', on }, { ui: 'top' }. What it
 * is told: { ui: 'waiting' }, { ui: 'ready' }, { ui: 'again', open } (load the page anew and send it again), { ui: 'step', id },
 * { ui: 'picked', ... } and { ui: 'top', ... } as in tryui.js. Selecting a character to play does nothing.
 */
import { config } from './config.js';
import { LoginScene } from '../ui/login/login-scene.js';
import { loadLook } from '../ui/kit/look.js';

const STEPS = ['title', 'world', 'char'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let next = 1;
function person(name, job, level, look, worn, rank = null) {
  const id = next++;
  return {
    stats: { id, name, gender: look.gender, skin: look.skin || 0, face: look.face, hair: look.hair, pets: [0n, 0n, 0n], level, job, str: 35, dex: 25, int: 4, luk: 4, hp: 500, maxHp: 500, mp: 200, maxMp: 200, ap: 0, sp: 0, exp: 0, fame: 12, gachaExp: 0, mapId: 100000000, portal: 0 },
    look: { gender: look.gender, skin: look.skin || 0, face: look.face, hair: look.hair, equips: { ...worn }, cashWeapon: 0, pets: [0, 0, 0] }, rank, family: false,
  };
}
const people = () => [
  person('Player', 112, 120, { gender: 0, face: 20000, hair: 30030 }, { 1: 1002357, 5: 1040002, 6: 1060002, 7: 1072001, 8: 1082002, 9: 1102000, 11: 1302007 }, { world: 25, worldMove: 3, job: 7, jobMove: -1 }),
  person('Mapler', 211, 45, { gender: 1, face: 21000, hair: 31000 }, { 5: 1041002, 6: 1061002, 7: 1072001, 11: 1372005 }),
  person('Archer', 0, 8, { gender: 0, face: 20001, hair: 30020 }, { 5: 1040002, 6: 1060002, 7: 1072001, 11: 1302000 }),
];
const WORLDS = [['Scania', 0], ['Bera', 1], ['Broa', 2]].map(([name, id]) => ({
  id, name, flag: id === 1 ? 2 : 0, event: 'Welcome to the world!',   // (as in the editor's own picture of this screen: the Events scroll shows it)
  expRate: 100, dropRate: 100, blockCreate: false,
  channels: Array.from({ length: id ? 8 : 15 }, (_, i) => ({ name: `${name}-${i + 1}`, load: (i * 173) % 800, world: id, id: i })),
}));

/** Answers as a login server does (net/login.js), a moment later. */
class Nobody {
  constructor(chars) { this.all = chars; this.lastWorld = 0; this.recommended = []; this.worldBalloons = []; this.picFlag = 2; }
  async ready() {}
  close() {}
  async login(user) { await wait(150); this.account = { id: 1, name: user, gender: 0, pinMode: 1, picMode: 2, slots: 6, gm: false, admin: 0 }; return { ok: true, regStatus: 0, account: this.account }; }
  async worlds() { return WORLDS; }
  async serverStatus() { await wait(60); return { status: 0, channel: -1 }; }
  async chars(world) { await wait(120); return { chars: this.of(world), picFlag: 2, slots: 6 }; }
  of(world) { return (this.all[world] ??= world ? [] : people()); }
  async checkName(name) { return Object.values(this.all).flat().some((c) => c.stats.name.toLowerCase() === name.toLowerCase()) ? 1 : 0; }
  async createChar({ name, job = 1, face, hair, hairColor = 0, skin = 0, top, bottom, shoes, weapon, gender }) {
    const c = person(name, { 0: 1000, 2: 2000 }[job] ?? 0, 1, { gender, face, hair: hair + hairColor, skin }, { 5: top, ...(bottom ? { 6: bottom } : {}), 7: shoes, 11: weapon });
    Object.assign(c.stats, { str: 12, dex: 5, hp: 50, maxHp: 50, mp: 5, maxMp: 5, fame: 0 });
    return c;   // (the character screen puts it in its list, which is the one kept here)
  }
  async deleteChar() { return 0; }
  async viewAll() { await wait(200); const chars = Object.entries(this.all).flatMap(([w, l]) => l.map((c) => ({ ...c, world: Number(w) }))); return chars.length ? { chars } : { error: 'none' }; }
  async leaveViewAll() { return WORLDS; }
  async selectFromAll(charId) { return { ip: '', port: 0, charId, cafe: 0 }; }
  async selectChar(charId) { return { ip: '', port: 0, charId, cafe: 0 }; }
}

class TryLogin extends LoginScene {
  constructor(root, assets, from, all, told) { super(root, assets); this.from = from; this.all = all; this.told = told; this.of(0); }
  of(world) { return new Nobody(this.all).of(world); }
  draw() { super.draw(); this.drew?.(); }
  /** Which of the editor's screens this is. */
  get screenId() {
    const s = this.step, race = { '-2400': 'knight', '-3000': 'normal', '-3600': 'aran' }[this.camTarget];
    if (this.dialogs.length && s === 0) return 'login.notice';
    return s === 1 ? (this.screen?.buttons?.length > 20 ? 'login.world.open' : 'login.world') : s === 4 ? `login.create.${race || 'normal'}` : ['login.title', '', 'login.char', 'login.race', '', 'login.viewall'][s] || 'login.title';
  }
  connect() { return new Nobody(this.all); }
  setScreen(layer, step, ...more) {
    this.told({ ui: 'step', id: step });
    const first = this.step === undefined, r = super.setScreen(layer, step, ...more);
    if (first) r.then(() => { if (!this.pan) this.camY = this.camTarget; });   // (begun further in: there at once, not at the title)
    return r;
  }
  /** Asked for before a character is played: null, as if it was closed, so nothing comes of Select here. */
  async picFor() { return null; }
  /** What is asked for on the title is filled in, so that Login alone gets in. */
  field(x, y, w, h, opts) {
    const f = super.field(x, y, w, h, opts);
    if (this.titling && opts?.password) f.value = 'player';
    return f;
  }
  async titleScreen() {
    if (this.from !== 'title') return { user: 'player', password: 'player', server: this.servers[0] };
    this.titling = true;
    if (!localStorage.getItem('maple.user')) localStorage.setItem('maple.user', 'player');   // (the name last used: this page's own memory, not the browser's)
    try { return await super.titleScreen(); } finally { this.titling = false; }
  }
  /** Begun at the characters: the first world's, whose Back goes to the worlds as ever. */
  async worldSelect(server) {
    const at = this.from;
    this.from = 'title';
    if (at !== 'char') return super.worldSelect(server);
    await this.charSelect(server, this.worlds[0], this.worlds[0].channels[0]);
    return 'again';
  }
}

export async function tryLogin(assets, hooks, { wear, tell, noteDrawings, pickOn }) {
  hooks.onLoading(true, 'Loading the login...');
  let given = null, on = false, scene = null, picks = null, step = 'title', from = 'title';
  addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== parent || !m?.ui) return;
    if (m.ui === 'look' && given) { given(m); given = null; } else if (m.ui === 'look' && on) tell({ ui: 'again', open: [STEPS.includes(step) ? step : 'char'] });
    else if (m.ui === 'pick') picks?.set(!!m.on);
    else if (m.ui === 'top' && scene) tell({ ui: 'top', cls: 'Login', id: scene.screenId, x: 0, y: 0 });
    else if (m.ui === 'open' && STEPS.includes(m.id) && m.id !== step) { if (on) tell({ ui: 'again', open: [m.id] }); else from = m.id; }
  });
  const m = parent === window ? null : await new Promise((r) => { given = r; tell({ ui: 'waiting', custom: Object.keys(config.custom).filter((k) => /^(UI|Map)\//.test(k)) }); setTimeout(() => r(null), 20000); });
  given = null;
  if (m) { await wear(m); if (STEPS.includes(m.open?.[0])) [from] = m.open; } else await loadLook(assets);
  hooks.onLoading(false);
  document.body.classList.add('at-login');
  on = true;
  noteDrawings();
  picks = pickOn({
    on: () => scene,
    under: (hits, px, py) => { const d = hits[hits.length - 1], v = scene.view; return d ? { d, x: (px - v.ox) / v.z, y: (py - v.oy) / v.z } : null; },
    picked: (u) => ({ cls: 'Login', id: scene.screenId, dx: u.x, dy: u.y }),
  });
  scene = window.login = new TryLogin(document.getElementById('login-root'), assets, from, {}, (x) => { if (x.ui === 'step') step = x.id; tell(x); });
  scene.drew = () => picks.frame();
  setTimeout(() => tell({ ui: 'ready' }), 300);
  await scene.run();
}
