/**
 * The map you're on: changing map, portals, doors, mists, the ship, clocks, chairs, scripted scenes and the map's own rules.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { GameMap, mapPath } from './map.js';
import { nameTag } from '../render/nametags.js';
import { Anim } from './anim.js';
import { Footholds } from './physics.js';
import { CharacterLook, lookCanvases } from '../characters/character.js';
import { itemInfo } from '../data/data.js';
import { dismissTalks, localTalk, openTalks } from '../ui/npc/dialogs.js';
import { loadFieldMode, GuildBossField } from '../fields/fieldmodes.js';
import { Guide } from '../companions/guide.js';
import { pad } from '../data/assets.js';
import { music, sfx } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { UI_W, snapPx } from '../render/view.js';
import { refreshPublished } from '../app/config.js';
import { changedVersion } from '../characters/own-looks.js';
import { DirectionScene } from './direction.js';
import { TELEPORT_DELAY, PRELOAD_ACTIONS, HIT_FACE_TIME, KNOCKBACK, HIT_PROTECTION, isSkillVehicle, STUN } from '../game/shared.js';
import { setExpression } from '../game/game.js';

const FADE_MS = 600;
/** Where the server moves those whose map has been taken out of the game. */
const HENESYS = 100000000;
/** A map lights up once what came with it is in, or after this long: a bigger crowd comes in as it loads. */
const ARRIVALS_MS = 4000;

export class GameField {
  /** GMEVENT_INSTRUCTIONS: this map's String/Map.img help<n> in the NPC dialog, OK only (\n in the text a line break). */
  async eventHelp(i) {
    const s = await this.assets.json('String/Map.img'), id = this.map?.id;
    let node = null;
    for (const r of Object.values(s || {})) if (r?.[id]) { node = r[id]; break; }
    const text = node?.[`help${i}`];
    if (typeof text !== 'string') return;
    localTalk(this.windows, 0, text.replace(/\\n/g, '\r\n'), ['OK']);
  }
  /**
   * FIELD_SET_VARIABLE (party raids): Red_Stage / Blue_Stage as your team's stage and the other's (by PRaid_Team), and
   * Bamboo_Used. Kept for the party-raid field, which Voyage doesn't draw yet.
   */
  fieldVariable(key, value) {
    const n = parseInt(value, 10) || 0;
    if (key === 'Red_Stage') { if (this.praidTeam === 0) this.praidStage = n; else if (this.praidTeam === 1) this.praidOtherStage = n; }
    else if (key === 'Blue_Stage') { if (this.praidTeam === 1) this.praidStage = n; else if (this.praidTeam === 0) this.praidOtherStage = n; }
    else if (key === 'Bamboo_Used') this.bambooUsed = n;
  }
  /**
   * A monster's speak table: info/speak/0, 1... (action -1), then each action's speak in the client's action order
   * (move, stand, jump, fly, regen, bomb, hit1, hit2, hitF, die1, die2, dieF, attack1-8, attackF, skill1-16, skillF,
   * chase, miss); each with its lines "0", "1"... up to the first missing or empty one.
   */
  speakTable(m) {
    const src = m.src || {};
    if (src._speak) return src._speak;
    const acts = ['move', 'stand', 'jump', 'fly', 'regen', 'bomb', 'hit1', 'hit2', 'hitF', 'die1', 'die2', 'dieF',
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `attack${n}`), 'attackF', ...Array.from({ length: 16 }, (_, n) => `skill${n + 1}`), 'skillF', 'chase', 'miss'];
    const lines = (n) => { const out = []; for (let i = 0; typeof n?.[i] === 'string' && n[i]; i++) out.push(n[i]); return out; };
    const t = [], info = src.info?.speak;
    for (let i = 0; info?.[i] && typeof info[i] === 'object'; i++) t.push({ action: -1, lines: lines(info[i]) });
    acts.forEach((a, k) => { const sp = src[a]?.speak; if (sp) t.push({ action: k, lines: lines(sp) }); });
    Object.defineProperty(src, '_speak', { value: t, enumerable: false });
    return t;
  }
  /** info/speak/con: the words are clear when one of your pets out is the one named, or a quest is in the state named. */
  speakClear(m) {
    const con = Object.entries(m.src?.info?.speak?.con || {}).filter(([k]) => /^\d+$/.test(k)).map(([, v]) => v);
    if (!con.length) return true;
    const pets = new Set(this.myPets?.().map((p) => p.id));
    const state = (id) => { const s = this.quests?.status(id) ?? 0; return s === 1 || s === 2 ? s : this.quests?.canStart(id, this.textCtx()) ? 0 : -1; };
    return con.some((c) => (c.quest && state(Number(c.quest.questID)) === Number(c.quest.state)) || (c.pet && pets.has(Number(c.pet))));
  }

  // ------------------------------------------------------------------ map
  /** Says that the map you were on is gone; answered once OK is clicked. */
  async sayMapGone() {
    this.hooks.onLoading?.(false);
    await this.hooks.onMapGone?.();
    this.hooks.onLoading?.(true, 'Moving to Henesys...');
  }

  /**
   * You come in on another map than the one you left (logging in, changing channel): when that is because yours has
   * been taken out of the game, says so before the new one loads.
   */
  async checkMapGone(was, now) {
    if (was > 0 && was !== now && await this.assets.isGone(mapPath(was))) await this.sayMapGone();
  }

  /**
   * The server has you on a map that is gone: says so, then asks to be moved, and waits until you are there. False when
   * no answer comes.
   */
  async leaveGoneMap() {
    await this.sayMapGone();
    const there = new Promise((r) => { this.goneLeft = r; });
    this.net.mapLoaded();   // (until then the server takes you to be on your way, and moves you nowhere)
    this.net.directionField(HENESYS);
    return Promise.race([there.then(() => true), new Promise((r) => setTimeout(() => r(this.loadingId === HENESYS ? there.then(() => true) : false), 10000))]);
  }

  /**
   * The map `id`, loaded. One that can't be had (a dropped download) is asked for again 1s later and once more 3s after
   * that; not one that is gone. Null when a newer map change came meanwhile.
   */
  async loadMap(id, current, onStatus) {
    for (const wait of [1000, 3000, 0]) {
      const map = new GameMap(this.assets, id);
      try { await map.load(onStatus, { life: !this.net }); return map; } catch (e) {
        if (!current()) return null;
        if (!wait || await this.assets.isGone(mapPath(id))) throw e;
      }
      await new Promise((r) => setTimeout(r, wait));
      if (!current()) return null;
      this.assets.forget(mapPath(id));   // (an error for an answer is kept, too)
    }
  }

  async changeMap(id, { portal = null, portalIdx = null, pos = null } = {}) {
    this.petPotSaid = { hp: 0, mp: 0 };   // the pet's "no potions" lines start again on each map
    if (this.loading && this.loadingId === id) return;
    // A newer SET_FIELD can arrive while a map is still loading: only the latest load wins.
    const seq = this.loadSeq = (this.loadSeq || 0) + 1;
    const current = () => seq === this.loadSeq;
    this.petMpArmed = false;
    this.releaseExclusive();   // (a request still waiting on its answer is let go, and the next one spaced from here)
    this.doorAsked = null;
    this.loading = true; this.loadingId = id; this.objVisQueue = null;
    // an NPC's box left open doesn't come along to the next map (it holds back every key); one that opens on the way does
    const talks = openTalks(this.windows);
    // a scene ends with its map; the next map's scene comes while that one loads
    this.direction = null;
    if (this.directionDressed) { this.directionDressed = false; this.rebuildLook(); }
    if (this.forcedEquips) { this.forcedEquips = null; this.rebuildLook(); }
    // the old map fades to black while the new one loads; the loading screen only shows if that takes a while
    this.fadeOut();
    const fadeStart = this.fade.t0;
    let status = `Loading map ${id}...`, slow = false;
    const slowTimer = setTimeout(() => { if (current()) { slow = true; this.hooks.onLoading?.(true, status); } }, 1500);
    let map = null;
    try {
      // a map published to the customs folder (or taken out of it) since the page loaded: the new one
      const faces = changedVersion();
      await refreshPublished((path) => this.assets.forget(path));
      this.vfx?.renewNumbers();
      const refaced = faces !== changedVersion();   // (the game's expressions were changed: everyone else's face is loaded with the map)
      if (!current()) return;
      [map] = await Promise.all([
        this.loadMap(id, current, (s) => { status = s; if (slow && current()) this.hooks.onLoading?.(true, s); }),
        new Promise((r) => setTimeout(r, Math.max(0, FADE_MS - (performance.now() - fadeStart)))),
      ]);
      if (!current()) return;
      const fieldMode = await loadFieldMode(this, map);   // an event field's own game
      if (!current()) return;
      this.fieldMode?.leave?.();
      this.map = map; this.fieldMode = fieldMode;
      this.carnivalTeam = undefined;   // a Monster Carnival says it again on each of its maps
      dismissTalks(this.windows, talks);
      // the clothes this map puts on you, or your own again after the last map's; on before it lights up
      const dressing = (map.data?.user || this.mapDress || refaced) && this.stats && this.inventory?.equipped ? this.rebuildLook().catch((e) => console.error(e)) : null;
      this.questLayerTags();
      for (const { tag, on } of this.objVisQueue || []) map.setObjectVisible(tag, on);
      this.objVisQueue = null;
      this.scriptPortalIn = this.scriptPortalLast = null; this.scriptPending = 0;   // script touch portals start fresh on each map
      this.touchedBoxPortal = undefined;   // arriving inside a touch portal doesn't take it
      this.charging = null;   // a skill being charged doesn't carry over
      this.keydown = null;
      this.grenades = [];
      this.rush = null;
      this.weather.stop(false);   // weather belongs to the map it fell on
      // a chalkboard can't be held up where stores open
      if (this.player.chalk && Number(map.info?.personalShop)) this.closeChalkboard('You cannot use the chalkboard here.');
      this.vfx?.mapChanged();
      this.clearOthers(); this.clearDrops(); this.lifeByOid.clear(); this.deadMobs?.clear(); this.partsIn?.clear(); this.pets.clear(); this.summons.clear(); this.dragons.clear(); this.boards.clear(); this.kites.clear(); this.jukebox = null; clearTimeout(this.jukeboxTimer); this.cycleRaise(); this.reactors?.clear();
      if (this.owlResult) this.windows.close(this.owlResult);
      this.witchTower = this.witchTowerLoad = null; this.guildBoss = null;
      if (this.carnivalWin) { this.windows.close(this.carnivalWin); this.carnivalWin = null; }   // an OPEN_UI Carnival window goes with the map, as the field one does
      if (Number(map.info?.fieldType) === 8 && (map.data?.healer || map.data?.pulley)) {
        const gb = new GuildBossField(this, map);
        gb.load().then(() => { if (this.map === map) this.guildBoss = gb; });
      }
      this.doors?.clear(); this.mists?.clear(); this.clock = null; this.fieldClock = null; this.dojo?.mapChanged(); this.imitated = new Map(); this.pyramid?.mapChanged(); this.touch?.mapChanged();
      this.mapEnteredAt = performance.now(); this.setupShip(); this.refreshQuestBlink();
      // a spawn portal with 0x80 set is a Mystic Door's slot: in town its door portal, elsewhere where the door was opened
      const door = !pos && portalIdx !== null && portalIdx & 0x80 ? this.doorLanding(map, portalIdx & 0x7f) : null;
      if (pos) this.placeAt(pos.x, pos.y);
      else if (door) this.placeAt(door.x, door.y);
      else this.placeAtPortal(portalIdx !== null ? map.portalById(portalIdx & 0x7f) : map.spawnPortal(portal));
      // a new map: where you stood on the old one is no "tick before" for the touch check (or monsters' attacks)
      this.lastPos = this.prevPos = null;
      this.refreshTownDoors(false);
      if (this.dead) { const at = this.tombPoint(this.player.x, this.player.y); this.vfx?.tomb(this.player, at.x, at.y, false); }   // still a ghost here
      if (this.guideSkill) this.guide = new Guide(this, this.guideSkill, this.guide);   // the guide comes along to every map
      this.snapCamera();
      if (!this.net) history.replaceState(null, '', `?map=${id}`);
      this.hooks.onMap?.(map);
      this.hud?.setMap(map);
      if (this.pendingNotes?.length) this.showNotes(this.pendingNotes);   // notes still waiting: the balloon on every map
      this.fieldBgm = null;
      music.play(map.info.bgm);
      this.net?.mapLoaded();
      // the players, NPCs, monsters and drops that came with the map are set up before it lights up, as the client has
      // them from its first frame
      status = 'Loading characters...';
      if (slow) this.hooks.onLoading?.(true, status);
      await Promise.all([this.settleArrivals(current, ARRIVALS_MS), dressing && Promise.race([dressing, new Promise((r) => setTimeout(r, ARRIVALS_MS))])]);
      if (!current()) return;
      this.fade = { dir: 'in', t0: performance.now() };
    } catch (e) {
      console.error(e);
      if (current() && this.net && await this.assets.isGone(mapPath(id)) && current()) {
        clearTimeout(slowTimer);
        this.queue = [];   // (who and what is on it is not needed)
        if (!await this.leaveGoneMap() && current()) { this.hooks.onLoading?.(false); this.hooks.onError?.('You could not be moved to Henesys. Please log in again.').then(() => this.leave()); }
      } else if (current()) {
        if (!map || this.map !== map) this.queue = [];   // (the map never came in: nor does who and what is on it)
        this.hooks.onError?.(e.message);
      }
    } finally {
      clearTimeout(slowTimer);
      if (!current()) return; // eslint-disable-line no-unsafe-finally
      this.loading = false;
      if (this.fade?.dir === 'out') this.fade = { dir: 'in', t0: performance.now() };   // a failed load still lights up again
      this.hooks.onLoading?.(false);
      const q = this.queue; this.queue = [];
      for (const fn of q) fn();
      this.goneLeft?.(); this.goneLeft = null;
      this.questAlert?.refresh();   // what this map, your items and your level offer
      if (this.net) this.partySearchEntered();
    }
  }

  /**
   * While a map is still dark: handles what has come in for it (spawns wait in this.queue while it loads), and what
   * comes in meanwhile, until all of it is set up or `ms` is up. Whatever is still loading then shows when it's in.
   */
  async settleArrivals(current, ms) {
    const until = performance.now() + ms;
    let open = 0;
    const run = () => {
      const q = this.queue; this.queue = [];
      for (const fn of q) {
        let r;
        try { r = fn(); } catch (e) { console.error(e); continue; }
        if (r && typeof r.then === 'function') { open++; r.then(() => open--, () => open--); }
      }
    };
    run();
    while (current() && (open > 0 || this.queue.length) && performance.now() < until) {
      await new Promise((res) => setTimeout(res, 50));
      run();
    }
  }

  /**
   * Arriving by a portal you drop from it to the floor, as the client does: those watching were told you are at the
   * portal, and your first path carries the fall from there (on the floor at once, they'd see you glide down to it).
   */
  placeAtPortal(portal) { this.placeAt(portal.x, portal.y - 10, true); }

  placeAt(x, y, fall = false) {
    const p = this.player;
    p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.ladder = null; p.seat = null;
    p.fh = fall ? null : this.map.fh.below(p.x, p.y, 400);
    if (p.fh) p.y = Footholds.yAt(p.fh, p.x);
    this.moveBuf = []; this.moveTotal = 0; this.lastSent = null; this.movePos = null; this.downOfh = 0; this.moveEvent = null; this.wings = null; this.wasAirborne = fall; this.playerZ = null;
  }

  /**
   * BLOCKED_MAP / BLOCKED_SERVER: why a move, door, channel change or shop was turned down. Most go to chat in red;
   * BLOCKED_MAP 4 and 7 come up as a notice.
   */
  blocked(kind, type) {
    const say = (t) => this.hud.message(t, CHAT_COLOR.error), ground = 'Unable to approach due to the force of the ground.';
    if (kind === 'map') {
      // a door that stays shut: the picture comes back at once from as dark as it got
      this.relight();
      const chat = { 1: 'The portal is closed for now.', 2: 'You cannot go to that place.', 3: ground, 5: ground, 6: 'This map can only be entered by party members.' }[type];
      const notice = { 4: 'You cannot teleport to or on this map.', 7: 'The cash shop is currently\r\nnot available.\r\nStay tuned...' }[type];
      if (chat) say(chat); else if (notice) this.windows.notice(notice);
      return;
    }
    const chat = {
      1: 'You cannot move that channel. Please try again later.', 2: 'You cannot go into the cash shop. Please try again later.',
      3: 'The Item-Trading Shop is currently unavailable. Please try again later.',
      4: 'You cannot go into the trade shop, due to the limitation of user count.',
      5: 'You do not meet the minimum level requirement to access the Trade Shop.',
    }[type];
    if (chat) say(chat);
  }

  /**
   * FORCED_MAP_EQUIP: the map dresses you, until you leave it. On a fieldType 82 map, the Training Headgear for
   * Beginners and Training Uniform for Beginners with your own weapon; in the sauna (fieldType 1001), nothing but the
   * bathrobe for your gender if you have it on. Other maps keep your own look.
   */
  forceMapEquip() {
    const t = Number(this.map?.info?.fieldType), eq = this.inventory?.equipped || {};
    const shown = (slot) => eq[-(slot + 100)]?.id ?? eq[-slot]?.id;
    let equips;
    if (t === 82) equips = [1002562, 1052081, eq[-11]?.id];
    else if (t === 1001) { const robe = this.stats?.gender ? 1051098 : 1050100; equips = [shown(5) === robe ? robe : 0]; }
    else return;
    this.forcedEquips = equips.filter(Boolean);
    this.rebuildLook();
  }

  /** User effect 0x12: a scene over the screen (the job previews, the boat to Lith Harbor...). */
  async playDirection(path) {
    const seq = this.loadSeq;
    // several asked for together start together, when all are loaded
    if (this.directionLoads?.seq !== seq) this.directionLoads = { seq, list: [] };
    const loads = this.directionLoads;
    const n = loads.list.push(DirectionScene.load(this, path));
    const scenes = (await Promise.all(loads.list)).filter(Boolean);
    if (seq !== this.loadSeq || n !== loads.list.length) return;   // (the last one asked for starts them)
    this.directionLoads = null;
    for (const scene of scenes) { if (this.direction) this.direction.join(scene); else this.direction = scene; }
    if (scenes.length) this.player.facingRight = false;   // played facing left
  }
  directionField(id) { this.net?.directionField(id); }
  /** A scene's costume: only these items (slot: id), until the next map. */
  async directionLook(slots) {
    const s = this.stats;
    if (!s) return;
    // no medal: its tag doesn't show in a scene
    const equips = Object.values(slots).filter((id) => Math.floor(id / 10000) !== 114);
    const look = new CharacterLook(this.assets, { skin: s.skin, face: s.face, hair: s.hair, gender: s.gender, equips });
    await look.load();
    await this.assets.preload(lookCanvases(look, PRELOAD_ACTIONS));
    if (!this.direction) return;
    this.look = look; this.directionDressed = true;
    this.assets.preload(lookCanvases(look, look.actionList()), null, 1);
  }
  directionAction(action) {
    const p = this.player;
    if (!this.look.has(action)) return;
    p.attack = action; p.action = action; p.frame = 0; p.frameT = 0; p.seat = null;
  }
  /**
   * LOCK_UI: the windows close and the status bar and minimap are gone until it is unlocked. Notification balloons
   * are kept, held back until then.
   */
  setUiLock(on) {
    this.uiLocked = on;
    const wm = this.windows;
    if (on && wm) {
      const keep = (w) => w === wm.wins.minimap || w === wm.wins.questalarm || typeof w.holdOnLock === 'function';
      for (const w of wm.order) w.holdOnLock?.();
      for (const w of wm.order) if (!keep(w)) w.onClose?.();
      wm.order = wm.order.filter(keep); wm.drag = null; wm.carry = null; wm.tip = null;
    }
    this.statusBar?.setHidden?.(on);
  }

  /** Map id prefix (map / 10,000,000) -> area, from Map/Map/AreaCode.img. */
  async areaCodes() {
    if (!this._areaCodes) {
      const n = await this.assets.json('Map/Map/AreaCode.img');
      this._areaCodes = new Map(Object.entries(n || {}).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [Number(k), Number(v)]));
    }
    return this._areaCodes;
  }
  /**
   * Whether a return scroll may take you from one map to another: never to or from the 9xxxxxxx-style event maps
   * ((id / 1,000,000) % 100 === 9) or 20009xxxx, and only within the same area of AreaCode.img.
   */
  async sameArea(from, to) {
    if (Math.floor(from / 1000000) % 100 === 9 || Math.floor(to / 1000000) % 100 === 9) return false;
    if (Math.floor(from / 10000) === 20009 || Math.floor(to / 10000) === 20009) return false;
    const codes = await this.areaCodes(), a = codes.get(Math.floor(from / 10000000)), b = codes.get(Math.floor(to / 10000000));
    return a !== undefined && b !== undefined && a === b;
  }
  /** A map's "street : map" name (just the street when it has no map name). */
  async mapName(id) {
    const s = await this.assets.json('String/Map.img');
    for (const r of Object.values(s || {})) if (r?.[id]) return r[id].mapName ? `${r[id].streetName} : ${r[id].mapName}` : String(r[id].streetName ?? id);
    return String(id);
  }

  /**
   * Through a portal, as the client does (openms, docs/ingame-portals.md): within the map you are moved at once,
   * BasicEff's Teleport sparkling where you left and where you land, the camera gliding across, and can go again
   * after 600ms; to another map the screen starts fading to black and another request waits 500ms. A request the
   * server turns down fades back in once it says so (see doorAnswered), or after 3 seconds without a word.
   */
  usePortal(portal) {
    const map = this.map;
    this.flushMovement();   // the server and everyone else see where you were before you go
    // a script portal with no target map only asks the server to run its script (types 7, 8, 11; no sound, no fade);
    // any other with none does nothing, and Up then goes to a Mystic Door
    if (portal.tm === 999999999) {
      if (![7, 8, 11].includes(portal.pt)) return false;
      if (!this.net) return true;
      this.portalCooldown = 0.5;
      this.net.scriptPortal(portal.pn, { x: Math.round(this.player.x), y: Math.round(this.player.y) });
      return true;
    }
    // the portal sound once the move has gone out; types 4 and 5 go without it (and never within the map)
    const sound = portal.pt !== 4 && portal.pt !== 5;
    if (portal.tm === map.id && sound) {
      // a portal within the map and Teleport share one wait: neither goes within 600ms of the last one landing (3s
      // after Meteor Shower, Blizzard or Genesis); a refused one does nothing
      if (performance.now() < (this.teleportLock || 0)) return true;
      this.teleportLock = performance.now() + TELEPORT_DELAY;
      this.innerTeleport(portal, map.spawnPortal(portal.tn)); sfx.play('Game/Portal'); return true;
    }
    this.portalCooldown = 0.5;
    this.fadeOut();
    this.doorAsked = map;
    this.after(3000, () => { if (this.map === map) this.relight(); });
    if (!this.net) this.changeMap(portal.tm, { portal: portal.tn });
    else this.net.enterPortal(portal.pn);   // the server runs a portal's script, if it has one, from here too
    if (sound) sfx.play('Game/Portal');
    return true;
  }
  /**
   * The server moving you through a portal of this map (Mu Lung Dojo's way up, a stage cleared): the portal by its
   * place among the map's portals, type 6 ones not counted, to the one it names as a portal within the map takes you
   * (nothing when there is no such portal); a non-zero `free` also lets go of the wait on your last request.
   */
  warpUp(free, idx) {
    if (free) this.releaseExclusive();
    const map = this.map, portal = map?.portals.filter((p) => p.pt !== 6)[idx];
    const t = portal && map.portals.find((p) => p.pn === portal.tn);
    if (!t) return;
    this.flushMovement();
    this.innerTeleport(portal, t);
  }
  /** Through `portal` to `t` within the map: moved at once, sparkling at both ends, and can go again after 600ms. */
  innerTeleport(portal, t) {
    this.portalCooldown = 0.6;
    const map = this.map, p = this.player, from = { x: Math.round(p.x), y: Math.round(p.y) };
    this.playTeleportEffect(from.x, from.y);
    // for those watching: the portal (4), a tick there, then the jump (3) to 10px over the other one, which you
    // fall from as after any move
    const fhId = p.fh?.id || 0, stance = this.currentStance();
    this.moveBuf.push({ cmd: 4, ...from, fh: fhId, stance, duration: 0 }, { cmd: 0, ...from, vx: 0, vy: 0, fh: fhId, stance, duration: 30 });
    p.x = t.x; p.y = t.y - 10; p.vx = 0; p.vy = 0; p.fh = null; p.ladder = null; p.seat = null;
    this.moveBuf.push({ cmd: 3, x: Math.round(p.x), y: Math.round(p.y), fh: 0, stance, duration: 0 });
    this.moveTotal += 30; this.movePos = { x: p.x, y: p.y }; this.wasAirborne = true; this.downOfh = 0;
    this.touchedBoxPortal = map.boxPortalAt(p.x, p.y, 3) || null;
    this.playTeleportEffect(p.x, p.y);
    this.net?.innerPortal(portal.pn, from, { x: t.x, y: t.y });
  }
  /**
   * Touch portals (type 3) take you as soon as you are inside their hRange x vRange box: on a floor, in the air or on
   * a ladder or rope (some sit on a rope, for climbing to the next map). Once per entry.
   */
  touchPortal() {
    if (this.portalCooldown > 0) return;
    const p = this.player, portal = this.map.boxPortalAt(p.x, p.y, 3);
    const enter = portal && this.touchedBoxPortal !== undefined && portal !== this.touchedBoxPortal && portal.tm !== 999999999;
    this.touchedBoxPortal = portal || null;   // undefined only until the first check on a map
    if (enter) this.usePortal(portal);
  }
  /**
   * Type 9 portals run their script when you walk into them, with no sound or fade and no map change: one request
   * at a time (until the server enables actions again), after the portal's delay, and an onlyOnce portal not
   * twice in a row.
   */
  scriptTouch() {
    const p = this.player;
    if (!this.net || !(this.stats?.hp > 0)) return;
    const portal = this.map.scriptPortalAt(p.x, p.y);
    if (portal === this.scriptPortalIn) return;
    const now = performance.now();
    if (portal) {
      if (this.scriptPending && now - this.scriptPending < 5000) return;   // try again once the last one is answered
      if (now - (this.scriptPortalT ?? -Infinity) < (portal.delay || 0)) return;
      if (!(portal.onlyOnce && this.scriptPortalLast === portal.idx)) {
        this.scriptPending = now; this.scriptPortalT = now; this.scriptPortalLast = portal.idx;
        this.net.scriptPortal(portal.pn, { x: Math.round(p.x), y: Math.round(p.y) });
      }
    }
    this.scriptPortalIn = portal;
  }

  /** Map changes go dark over 600ms and light up over 600ms on the new map (the client's global brightness fade). */
  /** Still on the old map: the picture comes back from as dark as it got. */
  relight() { if (this.fade?.dir === 'out' && !this.loading) this.fade = { dir: 'in', t0: performance.now() - (1 - this.darkness) * FADE_MS }; }
  /** The server answered the last request. After a door's, a new map comes first or never: none by now means it stays shut. */
  doorAnswered() {
    const map = this.doorAsked;
    this.doorAsked = null;
    if (map) this.after(100, () => { if (this.map === map) this.relight(); });
  }
  fadeOut() { if (this.fade?.dir !== 'out') this.fade = { dir: 'out', t0: performance.now() }; }
  get darkness() {
    const f = this.fade;
    if (!f) return 0;
    const k = (performance.now() - f.t0) / FADE_MS;
    if (f.dir === 'out') return Math.min(1, k);
    if (k >= 1) { this.fade = null; return 0; }
    return 1 - k;
  }
  /**
   * Spring portals, while you stand on a floor in one's box. Type 12 throws you 2300 up and 200 the way you face, 100
   * more or less with an arrow held. Type 13 throws you by its horizontalImpact and verticalImpact, only on the maps
   * that have them (field types 19, 20, 21 and 25, and the GM room) and, when it names a reactor, while that one is
   * in state 1. Both show BasicEff's VerticalJump; those watching see the throw (movement 18, or 19).
   */
  springPortal(held) {
    const p = this.player, map = this.map;
    if (!p.fh || p.ladder || this.dead) return;
    const tp = map.touchPortalAt(p.x, p.y);
    if (!tp || (tp.pt !== 12 && tp.pt !== 13)) return;
    let vx, vy, flip;
    if (tp.pt === 12) {
      vx = (p.facingRight ? 200 : -200) + (held('left') ? -100 : 0) + (held('right') ? 100 : 0); vy = -2300; flip = p.facingRight;
    } else {
      if (![19, 20, 21, 25].includes(Number(map.info?.fieldType)) && map.id !== 180000002) return;
      if (tp.reactorName) { const r = [...(this.reactors?.values() || [])].find((e) => e.name === tp.reactorName); if (r?.cur !== 1) return; }
      vx = Number(tp.horizontalImpact) || 0; vy = -(Number(tp.verticalImpact) || 0); flip = vx !== 0;
    }
    const impact = (v, k) => (k > 0 ? (v < k ? Math.min(v + k, k) : v) : (v > k ? Math.max(v + k, k) : v));
    p.y = Math.floor(p.y - 1); p.fh = null;
    p.vx = impact(p.vx || 0, vx); p.vy = impact(p.vy || 0, vy);
    this.moveEvent = { kind: 'jump', cmd: tp.pt === 12 ? 18 : 19, vx: p.vx, vy: p.vy };
    this.playBasicEff('VerticalJump', p.x, p.y, flip);
  }

  /** On the Battleship (a vehicle mount that isn't a skill vehicle). */
  onShip() {
    const ride = this.riding?.item;
    return Math.floor((ride || 0) / 10000) === 193 && !isSkillVehicle(ride);
  }

  // ------------------------------------------------------------------ the field's timer
  async loadClockArt() {
    if (this.clockArt) return;
    const etc = await this.assets.json('Map/Obj/etc.img');
    const art = { box: etc?.timer?.backgrnd, boxHour: etc?.timer?.backgrndhour, digits: etc?.clock?.fontTime };
    await this.assets.preload([art.box, art.boxHour, ...Object.values(art.digits || {})].filter(Boolean));
    this.clockArt = art;
  }
  /**
   * Map/Obj/etc.img/timer at the top centre: "Time Left" with minutes and seconds (clock/fontTime digits, its
   * comma between), or from an hour up the Hr / Min box with hours and minutes. It stays on 00:00 at the end until
   * the server takes it away.
   */
  drawClock(ctx) {
    const art = this.clockArt;
    if (!this.clock || !art?.digits) return;
    const left = Math.max(0, Math.ceil((this.clock.end - performance.now()) / 1000));
    const hours = left >= 3600, box = this.assets.image(hours ? art.boxHour : art.box);
    if (!box) return;
    const bx = Math.round((UI_W - box.width) / 2), by = 22;   // under the server's scrolling notice
    ctx.drawImage(box, bx, by);
    const two = (n) => String(n).padStart(2, '0');
    const put = (ch, x) => { const img = this.assets.image(art.digits[ch]); if (img) ctx.drawImage(img, bx + x, by + 11); return img?.width || 0; };
    if (hours) {
      const [h, m] = [two(Math.min(99, Math.floor(left / 3600))), two(Math.floor(left / 60) % 60)];
      put(h[0], 98); put(h[1], 124); put(m[0], 176); put(m[1], 202);
    } else {
      const [m, s] = [two(Math.floor(left / 60)), two(left % 60)];
      let x = 105;
      for (const ch of [m[0], m[1], 'comma', s[0], s[1]]) x += put(ch, x);
    }
  }

  // ------------------------------------------------------------------ ships and the station clock
  /**
   * The map's shipObj: the ship at a station (shipKind 0) or the Balrog's ship on a voyage (1). It is drawn at x
   * when in; it sails in from x0 and back out there over tMove seconds. A voyage's ship has no x0: it comes from
   * 800px behind the way it faces (art faces left, f flips it) - our reading, not recovered.
   */
  async setupShip() {
    const o = this.map?.data?.shipObj;
    this.ship = null;
    if (!o?.shipObj) return;
    const map = this.map, x0 = o.x0 ?? o.x + (o.f ? -800 : 800);
    // z: the page it is drawn in (0 when the map names none)
    const ship = { kind: Number(o.shipKind) || 0, x: o.x, y: o.y, x0, flip: !!o.f, tMove: (o.tMove || 1) * 1000, state: 'gone', from: x0, to: x0, t0: 0, node: null,
      page: Math.max(0, Math.min(7, Math.trunc(Number(o.z) || 0))) };
    this.ship = ship;
    // Map/Obj/<image>[.img]/<path...>: usually vehicle.img (written with or without .img), the Genie's in acc8.img
    const [, img, path] = String(o.shipObj).match(/^Map\/Obj\/([^/]+?)(?:\.img)?\/(.+)$/) || [];
    if (!img) return;
    let node = await this.assets.json(`Map/Obj/${img}.img`);
    for (const k of path.split('/')) node = node?.[k];
    node = node?.[0] || node;
    if (!node) return;
    await this.assets.preload([node]);
    if (this.map === map) ship.node = node;
  }
  /**
   * The server moves the map's ship. A ship (shipKind 0) comes in ('in': from x0 to x) or goes ('out': from x to x0)
   * over tMove, sounding its whistle (Sound/Object.img/Whistle) either way. The Balrog's ship (shipKind 1) comes
   * ('enemyIn', with Bgm04/ArabPirate) or goes ('enemyOut'); on arriving at the map it is already where it is.
   */
  shipMove(move) {
    const s = this.ship;
    if (!s) return;
    const now = performance.now();
    if (s.kind === 1) {
      if (move !== 'enemyIn' && move !== 'enemyOut') return;
      const here = move === 'enemyIn', entering = now - (this.mapEnteredAt || 0) < 1500, at = this.shipX();
      s.state = here ? 'in' : 'gone';
      s.from = entering ? (here ? s.x : s.x0) : at; s.to = here ? s.x : s.x0; s.t0 = entering ? now - s.tMove : now;
      if (here) music.play('Bgm04/ArabPirate', { fadeOut: 0, fadeIn: 0 });
      return;
    }
    if (move !== 'in' && move !== 'out') return;
    const here = move === 'in';
    s.state = here ? 'in' : 'gone';
    s.from = here ? s.x0 : s.x; s.to = here ? s.x : s.x0; s.t0 = now;
    sfx.play('Object/Whistle');
  }
  shipX() {
    const s = this.ship;
    if (!s) return 0;
    const k = Math.min(1, (performance.now() - s.t0) / s.tMove), e = k * k * (3 - 2 * k);   // eased in and out
    return s.from + (s.to - s.from) * e;
  }
  drawShip(ctx, cam) {
    const s = this.ship, img = s?.node && this.assets.image(s.node);
    if (!img || (s.state === 'gone' && performance.now() - s.t0 >= s.tMove)) return;
    const o = s.node.origin || [0, 0], x = snapPx(this.shipX() - cam.x), y = snapPx(s.y - cam.y);
    if (!s.flip) { ctx.drawImage(img, x - o[0], y - o[1]); return; }
    ctx.save(); ctx.translate(x + o[0], y - o[1]); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0); ctx.restore();
  }
  /** A station's clock (the map's clock box): the time of day, am / pm and hours, its comma, minutes, centred. */
  drawFieldClock(ctx, cam) {
    const c = this.map?.data?.clock, art = this.clockArt;
    if (!c || !this.fieldClock || !art?.digits) return;
    const t = Math.floor(this.fieldClock.secs + (performance.now() - this.fieldClock.at) / 1000) % 86400;
    const h24 = Math.floor(t / 3600), h = h24 % 12 || 12, m = Math.floor(t / 60) % 60;
    const parts = [h24 < 12 ? 'am' : 'pm', ...String(h).padStart(2, '0'), 'comma', ...String(m).padStart(2, '0')];
    const imgs = parts.map((p) => this.assets.image(art.digits[p]));
    if (imgs.some((i) => !i)) return;
    const w = imgs.reduce((a, i) => a + i.width, 0);
    let x = snapPx(c.x + (c.width - w) / 2 - cam.x);
    const cy = c.y + c.height / 2 - cam.y;
    for (const img of imgs) { ctx.drawImage(img, x, Math.round(cy - img.height / 2)); x += img.width; }
  }

  // ------------------------------------------------------------------ mists
  /**
   * A mist over a box of the map: the skill's `tile` clouds (a monster's from MobSkill.img/<skill>/level/<n>), each
   * pulsing on its own, spread as the client spreads them (On_SPAWN_MIST's layout): columns from the box's left edge,
   * 35-54px apart; in each, a random cloud every 0.8 of its height from the top down, within a diamond (a column |dx|
   * from the middle keeps h * |dx| / w / 2 clear at the top and the bottom). Each starts at a random point of its pulse.
   */
  async addMist(d) {
    this.mists ??= new Map();
    // it acts from its delay x 100ms on (the client's start time, at least 1); type 3 is an item's (5281xxx), its tiles
    // from Item/Cash/0528.img/<id>/tile
    const start = performance.now() + (d.delay || 0) * 100;
    const lv = d.kind === 0 ? await this.mobSkillLevel(d.skill, d.level) : null;
    if (d.skill === 131 || d.skill === 130) d.hurts = Number(lv?.x) || 0;   // (what it costs who stands in a monster's cloud: cloudHurt)
    const node = d.kind === 0 ? lv?.tile
      : d.kind === 3 ? (await this.assets.json('Item/Cash/0528.img'))?.[pad(d.skill, 8)]?.tile
        : (await this.skills?.ensure(d.skill))?.tile;
    const kinds = Object.keys(node || {}).filter((k) => /^\d+$/.test(k)).map((k) => node[k]);
    if (!kinds.length) { this.mists.set(d.oid, { ...d, start, tiles: [] }); return; }
    const w = d.right - d.left, h = d.bottom - d.top, mid = Math.trunc((d.left + d.right) / 2);
    const tiles = [];
    for (let x = d.left; x < d.right; x += 35 + Math.floor(Math.random() * 20)) {
      const cut = w > 0 ? h * (Math.abs(x - mid) / w) * 0.5 : 0;
      for (let y = Math.trunc(d.top + cut); y < d.bottom - cut;) {
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        const anim = new Anim(kind, true);
        anim.update(Math.random() * 1500);
        tiles.push({ anim, x, y });
        y = Math.trunc(y + (Number(kind[0]?._h) || 70) * 0.8);
      }
    }
    await this.assets.preload(tiles.flatMap((t) => t.anim.frames));
    this.mists.set(d.oid, { ...d, start, tiles });
  }
  drawMists(ctx, cam) {
    const now = performance.now();
    for (const m of this.mists?.values() || []) {
      // nothing shows before its start (its delay x 100ms): Poison Mist's 800ms is the caster's book and frog
      if (now < m.start) continue;
      for (const t of m.tiles) {
        const n = t.anim.node, img = n && this.assets.image(n);
        if (!img) continue;
        const o = n.origin || [0, 0];
        ctx.save(); ctx.globalAlpha *= t.anim.alpha;
        ctx.drawImage(img, snapPx(t.x - o[0] - cam.x), snapPx(t.y - o[1] - cam.y));
        ctx.restore();
      }
    }
  }

  // ------------------------------------------------------------------ Mystic Door
  /**
   * A Mystic Door's end on this map (Skill/231.img/skill/2311002): out in the field the pulsing mDoor, in town the
   * opening cDoor (openms's pairing). One just opened can't be used for 3s (the game server's deployment).
   */
  async addDoor(key, x, y, town, launched, to = 0) {
    this.doors ??= new Map();
    const d = { owner: key === 'town' ? this.player.id : key, x, y, town, to, readyAt: performance.now() + (launched ? 0 : 3000), anim: null };
    this.doors.set(key, d);
    const sk = await this.skills?.ensure(2311002);
    // a field door just opened plays cDoor once, then pulses as mDoor
    const open = !launched && sk?.cDoor, node = sk?.mDoor;
    if (!node) return;
    const loop = new Anim(node, true), first = open ? new Anim(sk.cDoor, false) : null;
    await this.assets.preload([...loop.frames, ...(first?.frames || [])]);
    d.anim = first || loop; d.next = first ? loop : null;
  }
  /** The record of a party slot's (or, alone, your own) Mystic Door, when its town and field are real. */
  doorRecord(slot) {
    const bad = (v) => !v || v === 999999999;
    const rec = this.party ? (this.party.slots?.[slot]?.id ? this.party.doors?.[slot] : null) : slot === 0 ? this.ownDoor : null;
    return rec && !bad(rec.town) && !bad(rec.area) ? rec : null;
  }
  /** Entering by a Mystic Door's slot: in a town its door portal (type 6, in load order), elsewhere the door's place. */
  doorLanding(map, slot) {
    const rec = slot < 6 && this.doorRecord(slot);
    if (!rec) return null;
    if (!Number(map.info?.town)) return { x: rec.x, y: rec.y };
    const pts = map.portals.filter((q) => q.pt === 6);
    return pts[slot] || map.portals[Math.floor(Math.random() * map.portals.length)] || null;
  }
  /**
   * The town ends of Mystic Doors, on this map's door portals (type 6, in load order): alone, yours on the first
   * when it leads here; in a party, member i's on the i-th when their door's town is this map (and they are on a map),
   * with their name 136px above it. Each is the pulsing mDoor over its Frame, set on the floor under it. A door no
   * longer wanted fades out over a second when a door packet took it away, else goes at once.
   */
  async refreshTownDoors(fade) {
    if (!this.map) return;
    this.doors ??= new Map();
    const pts = this.map.portals.filter((q) => q.pt === 6), want = new Map(), here = this.map.id;
    if (pts.length) {
      if (!this.party) {
        if (this.ownDoor && this.ownDoor.town === here) want.set('tdoor0', { slot: 0, owner: this.player.id, name: null });
      } else {
        for (let i = 0; i < 6; i++) {
          const s = this.party.slots?.[i], d = this.party.doors?.[i];
          if (s?.id && s.map !== 999999999 && d?.town === here) want.set(`tdoor${i}`, { slot: i, owner: s.id, name: s.name });
        }
      }
    }
    for (const [k, d] of this.doors) {
      if (!d.town || want.has(k)) continue;
      if (fade) { d.fadeFrom = performance.now(); d.fadeKey = k; } else this.doors.delete(k);
    }
    const sk = want.size ? await this.skills?.ensure(2311002) : null;
    for (const [k, w] of want) {
      const old = this.doors.get(k);
      if (old && old.owner === w.owner && !old.fadeFrom) continue;
      const p = pts[w.slot] || this.map.portals[Math.floor(Math.random() * this.map.portals.length)];
      if (!p || !sk?.mDoor) continue;
      const fh = this.map.fh.below(p.x, p.y - 5, Infinity), y = fh ? Footholds.yAt(fh, p.x) : p.y;
      const anim = new Anim(sk.mDoor, true), frame = sk.Frame || null;
      await this.assets.preload([...anim.frames, ...(frame ? [frame] : [])]);
      this.doors.set(k, { owner: w.owner, x: p.x, y, town: true, name: w.name, frame, anim, readyAt: 0 });
    }
  }
  /** Up within 20px across and 50px up or down of a door takes you through it (to town, or back out). */
  useDoorAt(p) {
    for (const d of this.doors?.values() || []) {
      if (d.fadeFrom || Math.abs(p.x - d.x) >= 20 || Math.abs(p.y - d.y) >= 50) continue;
      if (performance.now() < d.readyAt) return true;
      this.net?.useDoor(d.owner, d.town);
      return true;
    }
    return false;
  }
  /**
   * A Mystic Door's page: that of the floor under it (looked for from 5px above its feet), or, with none under it, of
   * the floor (8px wide at least) whose middle is nearest.
   */
  doorPage(d) {
    if (d.page === undefined || d.pageMap !== this.map) {
      const fh = this.map?.fh;
      let f = fh?.below(d.x, d.y - 5) || null;
      if (!f && fh) {
        let best = Infinity;
        for (const c of fh.floors) {
          if (c.x1 + 8 > c.x2) continue;
          const dx = (c.x1 + c.x2) / 2 - d.x, dy = (c.y1 + c.y2) / 2 - d.y, q = dx * dx + dy * dy;
          if (q < best) { best = q; f = c; }
        }
      }
      d.page = f ? f.layer : 7; d.pageMap = this.map;
    }
    return d.page;
  }
  /** The Mystic Doors in a page (doorPage). */
  drawDoors(ctx, cam, page) {
    const at = (n, d) => { const o = n?.origin || [0, 0]; if (n) this.assets.draw(ctx, n, snapPx(d.x - o[0] - cam.x), snapPx(d.y - o[1] - cam.y)); };
    for (const d of this.doors?.values() || []) {
      if (!d.anim?.node || this.doorPage(d) !== page) continue;
      ctx.save();
      // a town door being taken away fades over a second
      if (d.fadeFrom) ctx.globalAlpha *= Math.max(0, 1 - (performance.now() - d.fadeFrom) / 1000);
      if (d.frame) at(d.frame, d);   // a town door's frame, just behind it
      ctx.save(); ctx.globalAlpha *= d.anim.alpha; at(d.anim.node, d); ctx.restore();
      // a party member's door has their name over it (its box's fill and colour were lost: drawn as a name tag)
      if (d.name) nameTag(ctx, d.name, snapPx(d.x - cam.x), snapPx(d.y - 136 - cam.y));
      ctx.restore();
    }
  }
  /**
   * The Sit key, as the client takes it: nothing with a skill held down, stunned or seduced; riding or morphed (a
   * ghost too) it says why; then one request at a time (200ms, alive). Seated (a chair or a map seat), it asks to
   * stand up and you stay seated until the answer. Standing, it needs no skill held, 5s since a blow or attack and
   * standing still on a floor, then asks for the map's first seat within 10px across and 30px up or down (the right and
   * bottom edges left out); with none, nothing. There is no sitting on the bare floor.
   */
  sitKey() {
    const p = this.player;
    if (this.holdingSkill() || this.hasDisease(STUN) || this.seduceInput()) return;
    if (this.ridingRefusal()) return;
    if (p.ghost || this.morphBlocks()) { this.transformRefusal(); return; }
    if (!this.canExclusive(200)) return;
    if (p.seat) { this.net?.cancelChair(-1); this.lockExclusive(); return; }
    if (this.outOfBreath() || !this.standingStill()) return;
    const id = this.seatAt(p.x, p.y);
    if (id < 0) return;
    this.net?.cancelChair(id);
    this.lockExclusive();
  }
  /** The first of the map's seats (in its order) whose box, 10px either side and 30px up and down, holds x, y; or -1. */
  seatAt(x, y) {
    for (const [id, s] of Object.entries(this.map.data?.seat || {})) if (x >= s[0] - 10 && x < s[0] + 10 && y >= s[1] - 30 && y < s[1] + 30) return Number(id);
    return -1;
  }
  /**
   * A chair item (double-clicked, or on a key), in the client's order: one request at a time (200ms, alive); not
   * seated already (a chair or a map seat: nothing), with a skill held down, within 5s of a blow or attack, nor
   * unless standing still on a floor; not morphed (it says why; a ghost with no morph, the spaceship, may sit and
   * shows ghostsit); not riding (it says why); not on a photo-booth map (field type 61: "It is not appropriate to use
   * it here."); not below the chair's reqLevel (silently). USE_CHAIR then goes, and you sit where you stand with the
   * chair under you at once.
   */
  async sitChair(itemId) {
    const p = this.player;
    if (!this.canExclusive(200) || p.seat || this.holdingSkill() || this.outOfBreath() || !this.standingStill()) return;
    if (this.morphBlocks()) { this.transformRefusal(); return; }
    if (this.ridingRefusal()) return;
    if (!this.map || Number(this.map.info?.fieldType) === 61) { this.hud.message('It is not appropriate to use it here.', CHAT_COLOR.error); return; }
    if ((this.stats?.level || 0) < (Number((await itemInfo(this.assets, itemId))?.reqLevel) || 0)) return;
    if (p.seat || !this.canExclusive(200)) return;
    this.net?.useChair(itemId);
    this.lockExclusive();
    p.seat = { id: null, item: itemId }; p.vx = 0;
    this.chairArt(itemId);
  }
  /**
   * Asks to stand up (CANCEL_CHAIR -1) when no other request waits and `wait` ms have passed since the last: Left or
   * Right and Jump while seated (200ms), a blow that does damage and the last chair leaving your inventory (no wait).
   * You stay seated until the server answers.
   */
  askStandUp(wait) {
    if (!this.player.seat || !this.canExclusive(wait)) return;
    this.net?.cancelChair(-1);
    this.lockExclusive();
  }
  /** Off the seat or chair, here and now (the server's answer, becoming a ghost or taking a morph). */
  leaveSeat() {
    const p = this.player;
    if (!p.seat) return;
    p.seat = null;
    if (p.fh) p.y = Footholds.yAt(p.fh, p.x);
  }
  /**
   * The server's answer to CANCEL_CHAIR (it lets the next request go): stand up, or a map seat - yours if you are
   * still within its box (you move onto its spot), otherwise you ask straight away to stand up again.
   */
  chairAnswer(seat) {
    this.releaseExclusive();
    const p = this.player;
    if (seat < 0) { this.leaveSeat(); return; }
    const s = this.map.data?.seat?.[seat];
    if (s && p.x >= s[0] - 10 && p.x < s[0] + 10 && p.y >= s[1] - 30 && p.y < s[1] + 30) { p.seat = { id: seat, item: 0 }; p.x = s[0]; p.y = s[1]; p.vx = 0; return; }
    p.seat = null;
    this.net?.cancelChair(-1);
  }
  /**
   * The map's own effect on everyone in it (info/effect: Aqua Road's Bubbling), looping from their feet in front of
   * them, from when they are first seen on the map.
   */
  drawMapEffect(ctx, ent, sx, sy) {
    const fr = this.map?.mapEffFrames;
    if (!fr?.length) return;
    if (ent.mapEffMap !== this.map.id) { ent.mapEffMap = this.map.id; ent.mapEffT0 = performance.now(); }
    const delay = (f) => Number(f.delay) || 100, total = fr.reduce((t, f) => t + delay(f), 0);
    let t = (performance.now() - ent.mapEffT0) % total, n = fr[0];
    for (const f of fr) { if (t < delay(f)) { n = f; break; } t -= delay(f); }
    const o = n.origin || [0, 0];
    this.assets.draw(ctx, n, Math.round(sx - o[0]), Math.round(sy - o[1]));
  }
  /**
   * Item/Install/0301.img/<id>: the chair's pictures (loaded once per chair) - its effect and, on twelve chairs,
   * effect2 - each looping (120ms a frame unless it says), in front of its sitter when its z is 0 or more (3 when
   * unset), behind them below 0.
   */
  chairArt(id) {
    this.chairs ??= new Map();
    if (!this.chairs.has(id)) {
      this.chairs.set(id, null);
      this.assets.json('Item/Install/0301.img').then(async (img) => {
        const c = img?.[pad(id, 8)], layers = [], n = (k) => Number(c?.info?.[k]) || 0;
        if (Math.floor(id / 1000) === 3012) (this.chairRules ??= new Map()).set(id, { x: n('distanceX'), y: n('distanceY'), maxDiff: n('maxDiff'), direction: n('direction') });   // (looks.js chairPairs)
        for (const k of ['effect', 'effect2']) {
          const node = c?.[k];
          if (!node) continue;
          const anim = new Anim(node, true);
          anim.defaultDelay = 120;
          if (!anim.frames.length) continue;
          layers.push({ anim, front: Number(node.z ?? 3) >= 0 });
        }
        await this.assets.preload(layers.flatMap((l) => l.anim.frames));
        this.chairs.set(id, layers.length ? layers : null);
      });
    }
    return this.chairs.get(id);
  }
  /**
   * A chair's layers behind its sitter (front false) or in front of them, flipped with them. Every layer of a chair
   * hangs on one point, each by its own origin; that point sits so the first layer's first picture rests its bottom
   * on their feet (openms's reading: the canvas's height less its origin lifts every chair onto the floor; not a
   * recovered rule).
   */
  drawChair(ctx, id, sx, sy, facingRight, front = false) {
    const layers = this.chairArt(id);
    if (!layers) return;
    const n0 = layers[0].anim.frames[0], img0 = this.assets.image(n0);
    if (!img0) return;
    const ay = sy - (img0.height - (n0.origin?.[1] || 0));
    for (const { anim, front: f } of layers) {
      if (f !== front) continue;
      const delay = (fr) => (fr.delay ?? anim.defaultDelay) || anim.defaultDelay;
      const total = anim.frames.reduce((t, fr) => t + delay(fr), 0);
      let t = performance.now() % total, n = anim.frames[0];
      for (const fr of anim.frames) { if (t < delay(fr)) { n = fr; break; } t -= delay(fr); }
      const img = this.assets.image(n);
      if (!img) continue;
      const ox = n.origin?.[0] || 0, top = Math.round(ay - (n.origin?.[1] || 0));
      if (!facingRight) { ctx.drawImage(img, Math.round(sx - ox), top); continue; }
      ctx.save(); ctx.translate(Math.round(sx + ox), top); ctx.scale(-1, 1); ctx.drawImage(img, 0, 0); ctx.restore();
    }
  }
  /** A trap's new state, with its sound (Sound/Field.img/<sfx>) where it stands. */
  setObjectState(name, state) {
    const st = this.map?.setObjectState(name, state), o = this.map?.namedObjs.get(String(name));
    if (st?.sfx && o) sfx.play(`Field/${st.sfx}`, { volume: this.volumeAt(o.x, o.y) });
  }
  /**
   * A monster whose body touches an obstacle with mobdamage takes it (over 10: give or take a tenth), at most once a
   * second per monster, sent as FIELD_DAMAGE_MOB.
   */
  obstaclesHitMobs() {
    const obs = this.map.obstacles().filter((o) => Number(o.info.mobdamage) > 0);
    if (!obs.length) return;
    const now = performance.now();
    for (const m of this.map.life) {
      if (m.kind !== 'Mob' || !m.alive || m.dying || m.oid == null || now - (m.fieldHitAt ?? -Infinity) < 1000) continue;
      const b = m.hitBox(true);
      for (let i = obs.length - 1; i >= 0; i--) {
        const r = obs[i].rect;
        if (!(b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom)) continue;
        let d = Number(obs[i].info.mobdamage);
        if (d > 10) { const t = Math.trunc(d / 10); d = d - t + Math.floor(Math.random() * (t * 2 + 1)); }
        if (d > 0) { this.net.fieldDamageMob(m.oid, d); m.fieldHitAt = now; }
        break;
      }
    }
  }
  /**
   * SESSION_VALUE: a number the map keeps for you, by name. `energy`: Mu Lung Dojo energy. The Pyramid's
   * `massacre_hit` / `_miss` / `_cool` / `_skill`: a cool hit going up shows CoolHit/cool over your head, a skill
   * point (Rage of Pharaoh) going up plays GetParao on you. `PRaid_Team`: redTeam 0, blueTeam 1, else 0xff.
   */
  sessionValue(key, value) {
    const n = parseInt(value, 10) || 0, p = this.player, m = (this.massacre ??= { hit: 0, miss: 0, cool: 0, skill: 0 });
    if (key === 'energy') this.dojoEnergy = n;
    else if (key === 'massacre_hit') m.hit = n;
    else if (key === 'massacre_miss') m.miss = n;
    else if (key === 'massacre_cool') {
      if (n > m.cool && p) this.vfx.flash(this.vfx.E?.CoolHit?.cool, p.x, p.y - this.avatarHeight(), 400, 600);
      m.cool = n;
    } else if (key === 'massacre_skill') {
      if (n > m.skill && p) this.vfx.play('GetParao', p);
      m.skill = n;
    } else if (key === 'PRaid_Team') this.praidTeam = value === 'redTeam' ? 0 : value === 'blueTeam' ? 1 : 0xff;
  }
  /**
   * An obstacle (a trap whose current state has `obstacle`) touching your body hurts you: its damage (over 10: give or
   * take a tenth), or with forceHP everything above that (all of it when you have no more); thrown along its dir
   * (90 - dir x 30 degrees, 270 strong; mirrored when the trap is), or on the way you were moving when it has none. Sent as
   * TAKE_DAMAGE -3 with its disease (skill << 8 | level); its targetField then takes you there. Returns whether it hit.
   */
  obstacleHurt(pb, dx, dy) {
    const obs = this.map?.obstacles() || [];
    for (let i = obs.length - 1; i >= 0; i--) {
      const { rect: r, info, obj } = obs[i];
      if (!(pb.left < r.right && r.left < pb.right && pb.top < r.bottom && r.top < pb.bottom)) continue;
      let d = Number(info.damage) || 0;
      if (d > 10) { const t = Math.trunc(d / 10); d = d - t + Math.floor(Math.random() * (t * 2 + 1)); }
      const force = info.forceHP === undefined ? -1 : Number(info.forceHP), hp = this.stats?.hp || 0;
      if (force >= 0) d = force < hp ? hp - force : hp;
      const disease = Number(info.disease) && Number(info.level) ? ((Number(info.disease) & 0xff) << 8) | (Number(info.level) & 0xff) : 0;
      if (d > 0) {
        const dir = Number(info.dir) || 0;
        // the push: along dir, or 270 the way you were moving (and 270 up unless you were falling)
        let vx, vy;
        if (dir) { const a = ((90 - dir * 30) * Math.PI) / 180; vx = Math.round(Math.cos(a) * KNOCKBACK); vy = -Math.round(Math.sin(a) * KNOCKBACK); if (obj.f) vx = -vx; }
        else { vx = dx < 0 ? -KNOCKBACK : dx > 0 ? KNOCKBACK : 0; vy = dy < 1 ? -KNOCKBACK : 0; }
        this.fieldHurt(d, vx, vy, disease);
      }
      const target = Number(info.targetField) || 0;
      if (target && target !== 999999999) this.net.directionField(target);
      return true;
    }
    return false;
  }
  /**
   * A blow from the field itself (an obstacle, a Snowball snowman): TAKE_DAMAGE -3 with its disease, shown in violet,
   * and you're thrown (vx, vy) - Power Stance doesn't hold against it; then the usual protection after a hit.
   */
  fieldHurt(d, vx, vy, disease = 0) {
    const p = this.player;
    this.net.takeObstacleDamage(d, disease);
    this.petHitPots(null, d, -2);
    this.vfx?.damage(p, [d], 'violet');
    setExpression(p, 1, HIT_FACE_TIME);
    if (d > 0) this.askStandUp(0);   // a blow that does damage asks to stand up
    if (vx || vy) {   // (no stance roll: that is only for monsters' blows)
      if (vy < 0 && p.fh) p.y = Math.floor(p.y - 1);
      if (vy < 0) { p.fh = null; p.ladder = null; }
      p.vx = vx; if (vy) p.vy = vy;
    }
    // (an attack under way goes on: being hit neither ends it nor lets you turn before it's over)
    this.invincible = HIT_PROTECTION; this.missed = false;
  }
}
