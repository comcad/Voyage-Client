/**
 * The map's monsters, NPCs, reactors and drops: appearing, control, HP, dying, talking to NPCs and picking things up.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { Anim } from './anim.js';
import { CharacterLook, drawParts, lookCanvases } from '../characters/character.js';
import { itemIcon, itemRewardIcon, mesoIcon } from '../data/data.js';
import { lookEquipIds } from '../net/proto.js';
import { npcTalk, NpcDialog, SlideMenu } from '../ui/npc/dialogs.js';
import { npcQuestMenu } from '../ui/npc/quests-ui.js';
import { Reactor, loadReactorImg } from './reactors.js';
import { pad } from '../data/assets.js';
import { Footholds } from './physics.js';
import { sfx } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { drawnRight, Game } from '../game/game.js';

/**
 * Bosses whose body going (once its death is over) shakes the screen: [px, how much longer than the usual 2s it
 * lasts without easing, even with SHAKE UP off]. Zakum's third body and Balrog only with the option on.
 */
const BOSS_SHAKES = { 8800002: [30, 0, false], 8810026: [10, 4000, true], 8810018: [5, 3000, true], 8830003: [10, 3000, false] };
/** A summon's kind, as a monster's shot aimed at it names it: 1 the Puppets and Summon Dragon, 2 Silver Hawk and Golden Eagle, else 0. */
const summonKind = (skill) => ([2311006, 3111002, 3211002, 13111004].includes(skill) ? 1 : skill === 3111005 || skill === 3211005 ? 2 : 0);
/** Meso piles animate on fixed timings (the client overrides the WZ): four 80ms frames below 100, four 200ms below 1000, the bag 4000/120/120/120. */
function mesoTiming(node, amount) {
  const delays = amount < 100 ? [80, 80, 80, 80] : amount < 1000 ? [200, 200, 200, 200] : [4000, 120, 120, 120];
  const out = {};
  for (let i = 0; node[i]; i++) out[i] = { ...node[i], delay: delays[i] ?? delays[delays.length - 1] };
  return out;
}
/** The longest a boss's parts hold each other back while their art loads (ms). */
const PARTS_WAIT = 12000;
/** How long a pickup takes (s); see updateDrops. */
const PICKUP_TIME = 0.7;

export class GameLife {
  /**
   * A monster's line (MOB_SPEAKING s, l, or -1, -1 by itself as it dies): entry s's line l - an info/speak entry only
   * while no balloon of its is up - or, dying, the first entry for its death action and a random line. Unless its
   * conditions hold, every run of characters other than space, tab, newline and . , ! ' comes out as one x per two.
   * Its chatBalloon (ChatBalloon.img/mob/<n>) shows over it for 5s and fades over 0.6s (a death line for the death's
   * length, the last fifth fading), and the chat log gets "name : line" in yellow.
   */
  mobSay(m, s, l) {
    const t = this.speakTable(m);
    if (!t.length || s >= t.length) return;
    let e, line, life = 5.6, fade = 0.6;
    if (s < 0) {
      if (!m.dying || s !== -1 || l !== -1) return;
      e = t.find((x) => x.action === (m.dieAction ?? 9));
      if (!e?.lines.length) return;
      line = e.lines[Math.floor(Math.random() * e.lines.length)];
      const d = (m.anims?.die1?.frames || []).reduce((n, f) => n + (Number(f.delay) || 100), 0) / 1000;
      if (d > 0) { life = d; fade = d / 5; }
    } else {
      e = t[s];
      if (l < 0 || l >= e.lines.length || !(e.action === 0 || e.action > 0x27 || !m.chat)) return;
      line = e.lines[l];
    }
    if (!line) return;
    if (!this.speakClear(m)) line = line.replace(/[^ \t\n.,!']+/g, (w) => 'x'.repeat(Math.ceil(w.length / 2)));
    m.chat = { text: line, t: life, fade, style: Number(m.src?.info?.speak?.chatBalloon) || 0, at: performance.now() };
    const name = this.windows.strings.mob?.[Number(m.spawn?.id)]?.name || '';
    this.hud.message(`${name} : ${line}`, '#ffff00');
  }

  /** Click on an NPC: its quests first when it has any, else run its script. */
  interactNpc(npc) {
    if (this.windows.order.some((w) => w instanceof NpcDialog || w instanceof SlideMenu)) return;   // one conversation at a time: close it first
    const q = this.quests?.npcQuests(Number(npc.spawn.id), this.textCtx());
    if (q?.all) npcQuestMenu(this, npc, q);
    else this.net.npcTalk(npc.oid, { x: Math.round(npc.x), y: Math.round(npc.y) });
  }

  // ------------------------------------------------------------------ server entities
  async spawnLife(kind, d, controlled) {
    const map = this.map;
    if (!map || map.id !== this.loadingId) return;   // the map it is on couldn't be loaded: it isn't put into the one before
    // a new spawn is followed straight away by its control packet (not marked new): keep the mark across both
    const prev = this.lifeByOid.get(d.oid);
    const seq = prev?.pending ? prev.seq : (this.spawnSeq = (this.spawnSeq || 0) + 1);
    const entry = { pending: true, seq, spot: kind === 'Mob' && (d.newSpawn || prev?.newSpawn) ? `${d.x},${d.y}` : '', newSpawn: d.newSpawn || !!prev?.newSpawn,
      appearAs: d.appear >= 0 || d.appear === -3 ? { type: d.appear, option: d.option || 0 } : prev?.pending ? prev.appearAs : null };
    this.lifeByOid.set(d.oid, entry);
    // a part of a boss that shows once the one bringing it in has died: its parent waits for it while it loads
    if (kind === 'Mob' && entry.appearAs?.type === -3) this.partsLoading(entry.appearAs.option).add(entry);
    const spawn = kind === 'Npc'
      ? { id: d.id, oid: d.oid, x: d.x, cy: d.y, f: d.facingRight ? 1 : 0, fh: d.fh, rx0: d.rx0, rx1: d.rx1 }
      : { id: d.id, oid: d.oid, x: d.x, cy: d.y, f: d.stance & 1 ? 0 : 1, fh: d.fh, homeFh: d.homeFh, rx0: -Infinity, rx1: Infinity };
    let e = null;
    try { e = await map.createLife(kind, spawn); } finally { if (entry.appearAs?.type === -3) this.partsLoading(entry.appearAs.option).delete(entry); }
    // a boss that comes in as several monsters on one spot (Zakum and his arms) rises as one: each waits for the art of
    // the others that came with it
    if (entry.spot && Number(e?.src?.info?.boss)) {
      entry.loaded = true;
      const until = performance.now() + PARTS_WAIT, others = () => [...this.lifeByOid.values()].some((o) => o.pending && !o.loaded && o.spot === entry.spot);
      while (others() && this.map === map && this.lifeByOid.get(d.oid) === entry && performance.now() < until) await new Promise((r) => setTimeout(r, 30));
    }
    if (!e || this.map !== map || this.lifeByOid.get(d.oid) !== entry) return;
    if (kind === 'Mob') {
      // on the floor it was given it stands on that floor, whatever height came with it (the parts of one boss come a
      // pixel or two apart, and would show a gap between them). The game server gives none for a monster a script
      // brings in: then the floor just under it. A flyer, or one in the air, is where it was sent
      const given = map.fh.get(d.fh), floor = e.flying ? null : given || e.fh, fy = floor ? Math.trunc(Footholds.yAt(floor, e.x)) : d.y;   // (whole, as its moves send it)
      e.y = given || Math.abs(fy - d.y) <= 6 ? fy : d.y;
      e.facingRight = !(d.stance & 1);
    }
    e.spawnSeq = seq;
    // control taken away while it was still loading (stopControl marks the placeholder) stays taken away
    e.controlled = controlled && entry.controlled !== false; e.fly = null; e.moveWait = false; e.moveAggro = false; e.movedOnce = false;   // a flyer taken over starts its AI afresh; nothing is awaited yet
    if (kind === 'Mob') {
      e.onAttack = (m, a, lands) => this.mobAttackStart(m, a, lands); e.onAttackLand = (m, l) => this.mobAttackLand(m, l);
      e.onBall = (m, l, x, y) => this.mobBallAt(m, l, x, y);
      // for its pick: a target's body (yours as it is, unjoined), what a shot aimed at it carries, whether you are hidden
      e.bodyOf = (t) => (t === this.player ? this.playerBody() : t.hitBox?.() || null);
      e.aimData = (t) => (t.kind === 'Mob' ? ((t.oid << 2) | 3) : (((this.player?.id ?? 0) << 2) | (t === this.player ? 0 : summonKind(t.skill))));
      e.targetHidden = (t) => t === this.player && this.hidden();
      e.aimedBody = (data) => this.aimedBody(data);
      e.onDie = (m) => this.mobSay(m, -1, -1);   // a dying monster says its death line by itself
      e.onSkill = (m, s) => this.mobSkillStart(m, s);
      // one we control tells the server each path it plans, as it starts on it
      // each move sent waits for the server's answer before the next path is planned
      e.onPath = (m, start, moves, activity = -1) => { if (m.controlled && !m.dying && this.net) { this.net.moveMob(m.oid, start, moves, activity, 0, 0, m.flying ? m.fly : null, m.moveNibbles()); m.moveWait = true; } };
    }
    // an NPC we control asks the server what it does next, and does what comes back
    if (kind === 'Npc' && controlled) e.onNpcAction = (n, action, chat, start, moves) => this.net?.npcAction(n.oid, action, chat, start, moves);
    if (entry.newSpawn) { e.appear(); if (kind === 'Mob') sfx.play(`Mob/${pad(Number(d.id), 7)}/Regen`, { volume: this.volumeAt(e.x, e.y) }); }
    if (kind === 'Mob') {
      e.team = d.team || 0;
      e.isAlly = () => this.carnivalAlly(e);
      if (d.appear === -4 && Number(d.id) === 8800000) this.shakeScreen(30, false);   // Zakum's body coming in
      const ap = entry.appearAs;
      if (ap?.type >= 0) this.summonAppear(e, ap.type, ap.option);
      // -3: hidden until its parent (a part of the same boss) has finished dying
      else if (ap?.type === -3) { e.appearing = true; e.parentOid = ap.option; }
      e.bodyStays = () => this.partsComing(d.oid);
      this.loadRevives(e);
    }
    this.lifeByOid.set(d.oid, e);
    map.life.push(e);
    if (kind === 'Npc' && this.vfx) this.vfx.questT = 0;   // its quest icon at once
    if (kind === 'Npc') this.imitate(e);
    // a monster others can hurt (info/damagedByMob: the Watch Hog, Moon Bunny, Tylus...) is the field's friendly one
    if (kind === 'Mob' && Number(e.src?.info?.damagedByMob)) { this.friendlyMob = e; this.friendlyHitAt = performance.now(); }
  }

  /**
   * A monster brought in by a summon effect (appear 0 and up): Effect/Summon.img/<type> plays where it stands `option`
   * ms from now, and the monster shows the effect's delay after that, unseen and untouchable until then.
   */
  async summonAppear(e, type, option) {
    const now = performance.now();
    e.appearing = true;
    const node = (this.summonEff ??= await this.assets.json('Effect/Summon.img'))?.[type];
    const showAt = now + (Number(node?.delay) || 0) + option;
    this.after(Math.max(0, showAt - performance.now()), () => { e.appearing = false; });
    const fx = Game.fxNode(node);
    if (!fx) return;
    const anim = new Anim(fx, false);
    await this.assets.preload(anim.frames);
    this.after(Math.max(0, now + option - performance.now()), () => { if (this.map.life.includes(e)) this.fx.push({ anim, x: e.x, y: e.y, flip: false }); });
  }
  /**
   * Monsters waiting on a parent (appear -3: Horntail's parts, on the one that brings him in) show once the parent is
   * gone, all in the same frame: one whose art is still loading holds the rest back (and the parent's body: bodyStays),
   * so he doesn't come in piece by piece.
   */
  revealChildren() {
    const waiting = this.map.life.filter((m) => m.parentOid);
    if (!waiting.length) return;
    const here = new Set(this.map.life.filter((m) => m.kind === 'Mob' && !m.removed).map((m) => m.oid));
    for (const m of waiting) {
      if (here.has(m.parentOid) || this.lifeByOid.get(m.parentOid)?.pending || this.partsComing(m.parentOid)) continue;
      m.parentOid = 0; m.appearing = false;
    }
  }
  /** The parts still loading for the monster `oid` brings in. */
  partsLoading(oid) {
    const all = (this.partsIn ??= new Map());
    if (!all.has(oid)) all.set(oid, new Set());
    return all.get(oid);
  }
  /** Whether parts for `oid` are still loading (PARTS_WAIT at most from when it is first asked: art may never come). */
  partsComing(oid) {
    const set = this.partsIn?.get(oid);
    if (!set?.size) return false;
    return performance.now() - (set.since ??= performance.now()) < PARTS_WAIT;
  }
  /** What a monster turns into when it dies (info/revive) is loaded while it lives, so it is there the moment it is due. */
  async loadRevives(e) {
    const r = e.src?.info?.revive, ids = r && typeof r === 'object' ? Object.entries(r).filter(([k]) => /^\d+$/.test(k)).map(([, id]) => Number(id)) : [];
    for (const id of new Set(ids)) await this.fetchMobArt(id);
  }
  /** Fetches a monster's art ahead of its coming. */
  async fetchMobArt(id) {
    let src = await this.assets.json(`Mob/${pad(id, 7)}.img`);
    if (src?.info?.link) src = await this.assets.json(`Mob/${pad(src.info.link, 7)}.img`) || src;
    const nodes = [], walk = (n) => { if (!n || typeof n !== 'object') return; if (n._canvas) { nodes.push(n); return; } for (const k in n) walk(n[k]); };
    for (const k in src || {}) if (k !== 'info') walk(src[k]);
    this.assets.preload(nodes, null, 1);
  }
  /**
   * The HP bar of a boss that isn't on the map: it stands for several monsters and only comes in itself at the end
   * (Balrog, with his last words), so its art is fetched when its bar first shows.
   */
  bossBarSeen(id) {
    if (this.barArt === id || this.map?.life.some((e) => e.kind === 'Mob' && Number(e.spawn.id) === id)) return;
    this.barArt = id;
    this.fetchMobArt(id).catch(() => {});
  }
  /**
   * IMITATED_NPC_DATA: every NPC of each id on the map takes that name and is drawn as a character with that look,
   * standing (a ranking statue). Kept for the map, so one that is still loading takes it as it appears.
   */
  async imitateNpcs(list) {
    this.imitated ??= new Map();
    for (const d of list) {
      const l = d.look, look = new CharacterLook(this.assets, { skin: l.skin, face: l.face, hair: l.hair, gender: l.gender, equips: lookEquipIds(l) });
      await look.load();
      await this.assets.preload(lookCanvases(look, [look.standAction()]));
      this.imitated.set(d.id, { name: d.name, look });
      for (const e of this.map?.life || []) if (e.kind === 'Npc') this.imitate(e);
    }
  }
  /** An NPC whose id has an imitated look: its name, and its character drawn in place of its art. */
  imitate(e) {
    const d = this.imitated?.get(Number(e.spawn?.id));
    if (!d) return;
    e.name = d.name;
    e.avatar = { look: d.look, frame: 0, t: 0, at: performance.now() };
    e.drawAvatar = (ctx, sx, sy) => {
      const a = e.avatar, look = a.look, action = look.standAction(), now = performance.now();
      a.t += now - a.at; a.at = now;
      while (a.t >= look.delay(action, a.frame)) { a.t -= look.delay(action, a.frame); a.frame = look.nextFrame(action, a.frame, false).frame; }
      drawParts(ctx, this.assets, look.compose(action, a.frame), sx, sy, e.facingRight);
    };
  }

  killLife(oid, anim) {
    const e = this.lifeByOid.get(oid);
    this.lifeByOid.delete(oid);
    if (!e || e.pending) return;
    // the server says it died the moment our attack went out; let the swing (or shot) land first, and every line of
    // it show, so a blow of several lines that kills on its first still plays out before the monster dies
    if (e.pendingHits > 0) {
      e.queuedKill = { anim };
      (this.dying ??= new Map()).set(oid, e);
      this.after(1500, () => { if (e.queuedKill && e.pendingHits > 0) this.finishKill(e); });   // in case a shot never arrives
      return;
    }
    const wait = (e.linesUntil || 0) - performance.now();
    if (wait > 0) {
      e.queuedKill = { anim };
      (this.dying ??= new Map()).set(oid, e);
      this.after(wait, () => { if (e.queuedKill) this.finishKill(e); });
      return;
    }
    this.finishKill(e, anim);
  }
  /** A monster gone after dying, vanishing or being swallowed (leave types 0, 1 and 3): some bosses shake the screen (BOSS_SHAKES). */
  bossGone(e) {
    if (e.kind !== 'Mob' || !(e.leaveType < 2 || e.leaveType === 3)) return;
    const s = BOSS_SHAKES[Number(e.spawn?.id)];
    if (s) this.shakeScreen(s[0], false, 0, s[1], s[2]);
  }
  /** A blow landing on e: its last line shows `last` ms from now, and e can't die before then. */
  linesLanded(e, last) { e.linesUntil = Math.max(e.linesUntil || 0, performance.now() + last); }
  finishKill(e, anim = e.queuedKill?.anim) {
    e.queuedKill = null;
    this.dying?.delete(e.oid);
    this.releaseDrops(e);
    if (anim && e.kind === 'Mob') sfx.play(`Mob/${pad(Number(e.spawn.id), 7)}/Die`, { volume: this.volumeAt(e.x, e.y) });
    if (e.kind === 'Mob' && Number(e.spawn.id) === this.vfx?.boss?.oid) this.vfx.boss = null; // the gauge goes with its boss
    e.leaveType = anim ?? 0;   // how it went (see bossGone)
    if (anim) e.kill(anim); else e.removed = true;
  }

  /** Drops a monster let go of while our blow was still on its way: they come out as it dies. */
  releaseDrops(e) {
    const held = e.heldDrops;
    e.heldDrops = null;
    for (const d of held || []) this.spawnDrop(d);
  }
  /** Drops still held or loading belong to the map they fell on, and so do the monsters still dying there. */
  clearDrops() {
    this.drops.clear();
    this.dying?.clear();
    for (const d of this.pendingDrops.values()) d.gone = true;
    this.pendingDrops.clear();
  }
  async spawnDrop(d) {
    // the server announces a player's drop twice (mode 1, then 0): keep the first, even while its icon loads
    const pending = this.pendingDrops;
    // one announced again as 1 or 2 (after a 0) may be picked up from now on, as the client marks it
    const known = this.drops.get(d.oid) || (pending.get(d.oid) !== d ? pending.get(d.oid) : null);
    if (known && (d.mode === 1 || d.mode === 2)) known.pickable = true;
    if (d.gone || this.drops.has(d.oid) || (pending.has(d.oid) && pending.get(d.oid) !== d)) return;
    pending.set(d.oid, d);
    // it comes out at its arrival plus the packet's delay (a monster's loot: the blow's own delay), from where its
    // monster stood when it arrived
    const arrived = performance.now(), src = this.lifeByOid.get(d.dropper) || this.dying?.get(d.dropper);
    const from = src?.kind === 'Mob' ? { x: src.x, y: src.y } : null, delay = d.mode !== 2 ? d.delay || 0 : 0;
    // an item with info/iconReward lies on the ground as that animation (the item with a key sign over it)
    const reward = d.meso ? null : await itemRewardIcon(this.assets, d.id);
    let node = d.meso ? await mesoIcon(this.assets, d.id) : reward || await itemIcon(this.assets, d.id, true);
    if (d.meso && node) node = mesoTiming(node, d.id);
    const anim = new Anim(node || null);
    await this.assets.preload(anim.frames);
    const wait = arrived + delay - performance.now();
    if (wait > 0) await new Promise((res) => this.after(wait, res));
    if (d.gone) return;   // picked up or expired meanwhile, or we left the map
    pending.delete(d.oid);
    if (!this.map) return;
    const y = d.y;
    const fromX = from ? from.x : d.fromX ?? d.x, fromY = from ? from.y : d.fromY ?? y;
    if (d.mode === 1 && performance.now() - (this.dropSoundAt || 0) > 300) { this.dropSoundAt = performance.now(); sfx.play('Game/DropItem', { volume: this.volumeAt(fromX, fromY) }); }
    // explosive drops (type 3) go higher and stay up longer; onto higher ground the flight is cut short
    const big = d.type === 3, k = big ? 1.8 : 1, speed = big ? 720 : 400, up = fromY - y, top = big ? 180 : 100;
    const flight = up > 0 ? Math.min(k, ((up < top ? Math.floor(Math.sqrt((top - up) * 2.5)) : 0) + 1) * 0.03 + k / 2) : k;
    // freeAt: when anyone may take it after 15s counts from (its arrival plus the packet's delay, as the client)
    this.drops.set(d.oid, { ...d, y, anim, landed: d.mode === 2, age: 0, born: performance.now(), freeAt: arrived + (d.delay || 0), cx: fromX, cy: fromY, fromX, fromY, alpha: 1, phase: 0,
      spin: !d.meso && !reward, angle: 0, speed, flight });
  }

  removeDrop(oid, anim, chr, petSlot = -1, delay = 0) {
    const d = this.drops.get(oid);
    // still held or loading: it stays in pendingDrops, marked gone, so a repeat announcement of it is ignored too
    if (!d) { const p = this.pendingDrops.get(oid); if (p) p.gone = true; return; }
    if (anim === 4) { this.explodeMeso(oid, delay); return; }
    const pet = anim === 5 && this.pets.get(`${chr}:${petSlot}`);
    if (pet) { if (chr === this.player.id) sfx.play('Game/PickUpItem'); this.pickUp(d, pet); return; }
    // a pet's pickup without that pet flies to its owner
    if (anim === 2 || anim === 5) {
      const target = chr === this.player.id ? this.player : this.others.get(chr);
      if (chr === this.player.id) sfx.play('Game/PickUpItem');
      if (target) { this.pickUp(d, target); return; }
    }
    // expired: it stops floating on its first frame and fades out over 1s
    if (anim === 0 && d.landed) { d.expire = 0; d.anim.reset?.(); return; }
    this.drops.delete(oid);
  }

  // ------------------------------------------------------------------ NPC dialog
  /** NPC_TALK: the canvas UtilDlgEx dialog, then NPC_TALK_MORE with the answer. */
  async showNpcDialog(d) {
    const r = await npcTalk(this.windows, d);
    this.net.npcReply(d.wire ?? d.type, r.action, r.sel);
  }

  /**
   * Drops:
   *   flight: Y = Ys - V*t + 400*t^2 (t in s, V = 400, or 720 for explosive drops) while X covers half the way
   *     in the first 500ms and the rest by the end; a destination below the source is then reached by falling
   *     straight down at V
   *   items (not mesos) spin a full turn every 300ms until they land
   *   resting: Y = Yg + 3*sin(phase), phase starting at 0 on landing and advancing pi per second
   *   pickup (700ms): straight from the landing spot to the middle of the looter's body, lifted by a
   *     40px arc, -40 + (ms-350)^2 * 160/490000; fully opaque until 420ms, then fading to 63/255
   */
  pickUp(d, looter) {
    if (!d.landed) { d.landed = true; d.cx = d.x; d.cy = d.y; }
    d.pickedBy = looter; d.age = 0; d.angle = 0;
    d.sx = d.x; d.sy = d.y;
  }
  updateDrops(dt) {
    for (const [oid, d] of this.drops) {
      if (d.expire !== undefined) {
        d.expire += dt; d.alpha = Math.max(0, 1 - d.expire);
        if (d.expire >= 1) this.drops.delete(oid);
        continue;
      }
      d.anim.update(dt * 1000);
      d.age += dt;
      if (d.pickedBy) {
        const L = d.pickedBy, u = Math.min(PICKUP_TIME, d.age), k = u / PICKUP_TIME, ms = u * 1000;
        // a character: half its frame's height up (a morph's own frame; otherwise the 64px body box); a pet: its feet
        const ch = L === this.player || this.others.has(L.id), box = ch && L.morphView?.box(L.x, L.y, drawnRight(L));
        const tx = L.x, ty = !ch ? L.y : box ? L.y - Math.trunc((box.bottom - box.top) / 2) : L.y - 32;
        d.cx = d.sx + (tx - d.sx) * k;
        d.cy = d.sy + (ty - d.sy) * k - 40 + ((ms - 350) ** 2 * 160) / 490000;
        d.alpha = ms < 420 ? 1 : (255 - ((ms - 420) * 192) / 280) / 255;
        if (d.age >= PICKUP_TIME) this.drops.delete(oid);
        continue;
      }
      if (d.landed) {
        d.phase += dt * Math.PI;
        // mode 3: an item that cannot be dropped (untradeable / quest) lands, fades and is gone
        if (d.mode === 3 && (d.vanish = (d.vanish || 0) + dt) > 0) {
          d.alpha = Math.max(0, 1 - d.vanish / 0.5);
          if (d.vanish >= 0.5) this.drops.delete(oid);
        }
        continue;
      }
      const V = d.speed, t = d.age;
      if (d.falling) {                                  // straight down to a lower floor
        d.cx = d.x; d.cy = d.fromY + V * (t - d.flight);
        if (d.cy >= d.y) this.land(d);
      } else if (t < d.flight) {
        const k = Math.min(1, t * 2) + (t > 0.5 ? Math.min(1, (t - 0.5) / (d.flight - 0.5)) : 0);
        d.cx = d.fromX + (d.x - d.fromX) * k / 2;
        d.cy = d.fromY - V * t + 400 * t * t;
      } else if (d.y > d.fromY) d.falling = true;
      else this.land(d);
      if (d.spin && !d.landed) d.angle += (2 * Math.PI / 0.3) * dt;
    }
  }

  // ------------------------------------------------------------------ reactors
  async spawnReactor(d) {
    (this.reactors ??= new Map());
    const map = this.map, loaded = await loadReactorImg(this.assets, d.id);
    if (!loaded || this.map !== map) return;
    const r = new Reactor(d, loaded.img, loaded.info, map, loaded.quest);
    r.volumeAt = (x, y) => this.volumeAt(x, y);
    await this.assets.preload(r.frames());
    if (this.map === map) this.reactors.set(d.oid, r);
  }
  /** The stance a reactor hit carries: on a floor (2), facing left (1). */
  reactorStance() { const p = this.player; return (p.fh ? 2 : 0) | (p.facingRight ? 0 : 1); }
  /**
   * The attack key with a reactor in reach: the plain swing goes at the reactors that can be hit (their current
   * frame's box) and only at them - no monster is struck that time. The one it takes (DAMAGE_REACTOR: no skill, your
   * stance, when the swing lands) starts its hit here when the swing lands; one that needs a quest you aren't on takes
   * nothing. False when none is in reach, for the usual attack.
   */
  reactorAttack() {
    if (!this.net || !this.reactors?.size) return false;
    const list = [...this.reactors.values()].filter((r) => r.hittable && r.box());
    if (!list.length) return false;
    const res = this.fieldAttack(list.map((r) => r.box()), true);
    if (!res) return false;
    const r = list[res.hit];
    if (r.quest && this.quests?.status(r.quest) !== 1) return true;
    const stance = this.reactorStance();
    r.struck(stance, res.delay);
    this.net.damageReactor(r.oid, 0, stance, res.delay, 0);
    return true;
  }
  /**
   * After a skill: each idle reactor with an event of type 5 for that skill whose box (lt / rb from it) holds you is
   * set off (DAMAGE_REACTOR with the skill, its hit 800ms on). Every such event of its state goes, each sent (the
   * last one's the hit shown).
   */
  skillReactors(skillId) {
    if (!this.reactors?.size) return;
    const p = this.player, x = Math.round(p.x), y = Math.round(p.y), now = performance.now(), stance = this.reactorStance();
    for (const r of this.reactors.values()) {
      if (r.phase !== 0 || now < r.noHitUntil) continue;
      r.events(r.cur).forEach((e, i) => {
        if (Number(e?.type) !== 5 || !Object.values(e.activeSkillID || {}).map(Number).includes(skillId)) return;
        const lt = e.lt || [0, 0], rb = e.rb || [0, 0];
        if (!(x >= r.x + lt[0] && x < r.x + rb[0] && y >= r.y + lt[1] && y < r.y + rb[1])) return;
        r.skillStruck(stance, i);
        this.net.damageReactor(r.oid, 1, stance, 800, skillId);
      });
    }
  }
  /** Touch reactors hear when your feet go into their current frame and out again, checked once a second. */
  touchReactors() {
    if (!this.reactors?.size) return;
    const now = performance.now();
    if (now - (this.touchCheckAt || 0) <= 999) return;
    this.touchCheckAt = now;
    const p = this.player, x = Math.round(p.x), y = Math.round(p.y);
    for (const r of this.reactors.values()) {
      if (!r.touch) continue;
      const b = r.box();
      if (!b || b.right <= b.left || b.bottom <= b.top) continue;
      const inside = x >= b.left && x < b.right && y >= b.top && y < b.bottom;
      if (inside !== r.touching) { r.touching = inside; this.net.touchReactor(r.oid, inside); }
    }
  }

  talkToNearestNpc() {
    const p = this.player;
    const npc = this.map.life.filter((e) => e.kind === 'Npc' && e.oid !== null && Math.abs(e.x - p.x) < 150 && Math.abs(e.y - p.y) < 100)
      .sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x))[0];
    if (npc) this.interactNpc(npc);
  }

  /**
   * SHOW_MONSTER_HP: ignored for a boss (info/boss) without HPgaugeHide; a 0 first drops what is still waiting. The %
   * waits keyed 500ms ahead and the monster's next update takes it (takeMobHp). The small bar shows only for 5s after
   * your own last hit, so this alone shows nothing.
   */
  onMobHp(oid, pct) {
    const e = this.lifeByOid.get(oid);
    if (!e || e.pending) return;
    const info = e.src?.info || {};
    if (Number(info.boss) && !Number(info.HPgaugeHide)) return;
    if (pct === 0) e.hpQueue = [];
    (e.hpQueue ??= []).push({ at: performance.now() + 500, pct });
  }
  /**
   * A monster's update taking its waiting HP %: the first waiting, and any whose time has passed, the latest of them
   * applied (none for a monster only monsters hurt). With HPgaugeHide it goes to the tagged gauge at the top instead
   * (hpTagColor / hpTagBgcolor), which goes 20s after your own last hit on it.
   */
  takeMobHp(e, now) {
    const info = e.src?.info || {};
    if (Number(info.damagedByMob)) { e.hpQueue = []; return; }
    let at = -Infinity, pct = null;
    e.hpQueue = (e.hpQueue || []).filter((q, i) => {
      if (i > 0 && q.at >= now) return true;
      if (q.at > at) { at = q.at; pct = q.pct; }
      return false;
    });
    const gauge = Number(info.HPgaugeHide);
    if (pct !== null) {
      e.hpPct = pct; e.hp = Math.round((e.maxHp * pct) / 100); e.hpBar = true;
      if (gauge) { this.vfx?.bossHp({ oid: Number(e.spawn.id), hp: Math.floor((e.maxHp * pct) / 100), maxHp: e.maxHp, tag: Number(info.hpTagColor) || 0, bg: Number(info.hpTagBgcolor) || 0 }); e.hpGauge = true; }
    }
    if (e.hpGauge && now - (e.myHitAt ?? -Infinity) > 20000) {
      e.hpGauge = false;
      if (this.vfx?.boss?.oid === Number(e.spawn.id)) this.vfx.bossHp({ oid: Number(e.spawn.id), hp: -1 });
    }
  }
  /**
   * An NPC is on the map by SPAWN_NPC (flag 1) and/or because we control it (flag 2, SPAWN_NPC_REQUEST_CONTROLLER); it
   * goes when neither is left. SPAWN_NPC for one we already have only marks it.
   */
  npcSeen(n) {
    const e = this.lifeByOid.get(n.oid);
    if (e && !e.pending) { e.npcFlags = (e.npcFlags || 0) | 1; return; }
    this.spawnLife('Npc', n, false).then(() => { const s = this.lifeByOid.get(n.oid); if (s && !s.pending) s.npcFlags = (s.npcFlags || 0) | 1; });
  }
  npcGone(oid, flag) {
    const e = this.lifeByOid.get(oid);
    if (!e || e.pending) { if (flag === 1) this.killLife(oid, 0); return; }
    e.npcFlags = (e.npcFlags || 1) & ~flag;
    if (!e.npcFlags) this.killLife(oid, 0);
  }
  /**
   * SPAWN_NPC_REQUEST_CONTROLLER: we run this NPC's actions and walks now (each sent to the server, done when it comes
   * back) - one already here changes hands, its stand-in starting again from where it stands - or no longer.
   */
  controlNpc(on, n) {
    const e = this.lifeByOid.get(n.oid);
    if (!on) {
      if (e && !e.pending && e.controlled) { e.controlled = false; e.onNpcAction = null; e.npcSim = null; e.npcWaiting = false; }
      this.npcGone(n.oid, 2);
      return;
    }
    if (e && !e.pending) {
      e.npcFlags = (e.npcFlags || 1) | 2;
      e.controlled = true; e.npcSim = null; e.npcWaiting = false;
      e.onNpcAction = (m, action, chat, start, moves) => this.net?.npcAction(m.oid, action, chat, start, moves);
      return;
    }
    this.spawnLife('Npc', n, true).then(() => { const s = this.lifeByOid.get(n.oid); if (s && !s.pending) s.npcFlags = (s.npcFlags || 0) | 2; });
  }
  /**
   * An escort (info/damagedByMob) struck for `dmg`: at its pushed or more its hit pose plays, as it faces - not
   * mid-attack, mid-skill or already reeling, and a boss not within 10s of its last one's end.
   */
  escortHitPose(e, dmg) {
    if (!(dmg >= (Number(e.src?.info?.pushed) || 1)) || e.attacking || e.state === 'hit1') return;
    const now = performance.now();
    if (Number(e.src?.info?.boss) && now <= (e.escortPoseEnd ?? -Infinity) + 10000) return;
    e.hitPose(e.facingRight);
    e.escortPoseEnd = now + e.hitPoseMs();
  }

  /** Pick up the item you are standing on: your feet within its width, on the same ground. */
  /**
   * The pickup key: the shared one request at a time (alive, 30ms after the last answer), then the lock until the
   * server answers; an admin account is refused, hidden is silent. It goes for the first drop in arrival order whose
   * landing point is within x-25..x+25, y-50..y+10 of your feet, that has landed, came as a pickable drop, isn't
   * pickUpBlock, is yours (or your party's, or anyone's, or 15s old) and wasn't asked for in the last 3s.
   */
  tryPickup() {
    if (!this.canExclusive(30)) return;
    if (this.admin & 0x80) { this.hud.message('Not available with an Admin account.', CHAT_COLOR.error); return; }
    if (this.hidden()) return;
    const now = performance.now();
    const p = this.player, me = p.id;
    for (const [oid, d] of this.drops) {
      if (d.pickedBy || !d.landed || (d.mode !== 1 && d.mode !== 2 && !d.pickable)) continue;
      if (d.x < p.x - 25 || d.x >= p.x + 25 || d.y < p.y - 50 || d.y >= p.y + 10) continue;
      if (now - (d.tryAt || -Infinity) < 3000) continue;
      if (!d.meso && Number(this.windows.info(d.id)?.pickUpBlock)) continue;
      const ours = !d.dropper || d.type >= 2 || (d.type === 0 && d.owner === me) || (d.type === 1 && d.owner === this.party?.id) || now - (d.freeAt ?? d.born ?? 0) > 15000;
      if (!ours) continue;
      d.tryAt = now;
      this.net.pickup(oid, { x: Math.round(p.x), y: Math.round(p.y) });
      this.lockExclusive();
      return;
    }
  }
}
