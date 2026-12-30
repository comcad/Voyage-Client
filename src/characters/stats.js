/**
 * Your stats and condition: HP and MP, level-ups, death and reviving, stat formulas, buffs, riding rules and fame.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { Footholds } from '../world/physics.js';
import { composeMounted, mountCanvases } from './character.js';
import { weaponMultiplier, itemInfo, EXP } from '../data/data.js';
import { DeathNotice, SkillUpNotice } from '../ui/npc/dialogs.js';
import { pad } from '../data/assets.js';
import { sfx } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { PET_WEAR_PARTS, DARK_SIGHTS, WIND_WALK, MONSTER_RIDERS, BATTLESHIP, isSkillVehicle, DASHES, masterySkills, SLOW } from '../game/shared.js';
import { Game } from '../game/game.js';
import { beginnerOf, isMadeJob, isThief } from '../data/jobs.js';

/** The cash item the death notice offers to revive you on the spot. */
const WHEEL_OF_DESTINY = 5510000;
const SKILL_VEHICLE_SKILLS = new Set([1013, 1017, 1018, 1019, 10001014, 10001019, 10001022, 10001023, 20001019, 20001022, 20001023,
  ...[1027, 1028, 1029, 1030, 1031].flatMap((n) => [n, 10000000 + n, 20000000 + n, 20010000 + n])]);
/** Usable on a mount: Space Dash (on a skill vehicle), Space Beam, and on the Battleship its skills, Maple Warrior and Hero's Will. */
const SPACE_DASHES = new Set([1014, 10001015]), SPACE_BEAMS = new Set([1015, 10001016]);
const RIDE_SHIP_SKILLS = new Set([5201002, 5201003, 5211001, 5211002, 5211004, 5211005, 5220002, 5221000, 5221007, 5221008, 5221010,
  14111006, 21121008, 22171004]);

export class GameStats {
  /** Over a kite: its owner's name and the item's msg. */
  /** The tooltip over a buff icon: a skill's (its name, icon, master level and description - no level lines), an item's. */
  buffTip(ux, uy) {
    const b = this.vfx?.buffAt(ux, uy);
    if (!b) return null;
    if (b.source > 0) return { skill: b.source, noLevels: true };
    if (b.source < 0) return { item: { id: -b.source } };
    return null;
  }
  /** Your Dark Sight buff, if it is on. */
  darkSight() { const now = Date.now(); return this.buffs?.find((b) => DARK_SIGHTS.includes(b.source) && b.until > now) || null; }
  /** In Dark Sight or Wind Walk: monsters don't touch you, you don't regenerate or pick up, and you're drawn see-through. */
  hidden() { const now = Date.now(); return !!this.buffs?.some((b) => (DARK_SIGHTS.includes(b.source) || b.source === WIND_WALK) && b.until > now); }
  /**
   * Your Speed and Jump as fractions of the base walk / jump: 100 plus your equipment's plus the strongest buff
   * (Haste, Nimble Feet, a speed potion...), held to 80-140 and 80-123 as the client does (openms, docs/skills.md).
   */
  moveStats() {
    // a normal or hide morph: its own speed and jump, nothing from equipment or buffs
    const mt = this.morphTpl();
    if (mt && !mt.superman && !this.player.morphView?.dropped) {
      const water = !!this.map?.swimming(this.player.x, this.player.y);
      if (!((mt.type === 0 && water) || (mt.type === 1 && !water))) return { speed: Math.min(Math.max(80, mt.speed), 140) / 100, jump: Math.min(123, Math.max(80, mt.jump)) / 100, morphSwim: mt.swim };
    }
    const now = Date.now(), active = (this.buffs || []).filter((b) => b.until > now);
    // the last speed buff given sets it, a slowing one too (Dark Sight's -30); jump takes the strongest
    const buff = (k) => (k === 'speed' ? active.findLast((b) => b.speed)?.speed || 0 : Math.max(0, ...active.filter((b) => b[k]).map((b) => b[k])));
    // on a mount: the mount's speed / jump (TamingMob/<n>.img/info, at least 80)
    // plus the incSpeed / incJump of the two mount-slot items (the mount and its saddle), plus the buffs' speed / jump
    // only on the skill mounts 1932001-1932005 and 1932007-1932011; then at most 190 / 123. Your other
    // equipment doesn't count.
    const ride = this.riding && this.mountData(this.riding.item)?.stats;
    if (ride) {
      const worn = this.inventory?.equipped || {}, inc = (k) => [-18, -19].reduce((t, s) => t + (Number(this.windows?.info?.(worn[s]?.id)?.[k]) || 0), 0);
      const skillMount = isSkillVehicle(this.riding.item);
      const speed = inc('incSpeed') + (skillMount ? buff('speed') : 0) + Math.max(80, Number(ride.speed) || 100);
      const jump = inc('incJump') + (skillMount ? buff('jump') : 0) + Math.max(80, Number(ride.jump) || 100);
      return { speed: Math.min(190, speed) / 100, jump: Math.min(123, jump) / 100 };
    }
    // a map that holds your speed / jump sets them in place of 100 plus your equipment's, and may lower the speed cap
    const pct = (k, max) => Math.max(80, Math.min(max, (this.forced(k) || 100 + this.equipStat(k)) + buff(k))) / 100, top = this.forced('speedMax') || 140;
    const slow = (this.diseases || []).find((d) => d.skill === SLOW);   // Slow: down to its x%
    return { speed: slow ? Math.min(pct('speed', top), (slow.x || 80) / 100) : pct('speed', top), jump: pct('jump', 123) };
  }

  /**
   * After a level-up: the first skill you have learned (in the order the client keeps them: by its id turned 5 bits
   * right, modulo 31) whose CharLevel tiers include exactly the new level opens the SkillUp notice with that level and
   * the skill's name, or rewrites the one already up. Only the Explorers' first-job attacks have tiers (10, 15, 20,
   * 25); Evan skills are never looked at.
   */
  async skillUpNotice(level) {
    const book = this.skills;
    if (!book?.levels) return;
    const order = (id) => (((id >>> 5) | (id << 27)) >>> 0) % 31;
    const ids = Object.entries(book.levels).filter(([, v]) => (v?.level || 0) >= 1).map(([id]) => Number(id))
      .filter((id) => Math.floor(id / 1000000) !== 22 && Math.floor(id / 10000) !== 2001)
      .sort((a, b) => order(a) - order(b) || a - b);
    for (const id of ids) {
      const node = await book.ensure(id);
      if (!Object.keys(node?.CharLevel || {}).some((k) => Number(k) === level)) continue;
      const wm = this.windows;
      let w = this.skillUpWin;
      if (!w || !wm.order.includes(w)) {
        w = this.skillUpWin = new SkillUpNotice(wm);
        await this.assets.preload(w.frames());
        wm.show(w, null);
        wm.keyHolder = w;   // it takes the keyboard as it opens (not when it is only rewritten)
      }
      w.set(level, book.name(id));
      return;
    }
  }
  onStats(s, enable) {
    if (!this.stats) return;
    if (enable) { this.apPending = false; this.scriptPending = 0; this.cashBusy = false; }
    const before = this.stats.level, exp0 = this.stats.exp, job0 = this.stats.job;
    const restyled = ['skin', 'face', 'hair'].some((k) => s[k] !== undefined && s[k] !== this.stats[k]);
    Object.assign(this.stats, s);
    // a new skin, face or hair (a stylist, a coupon, KIN) shows on you at once, not only after the next equip change
    if (restyled && this.inventory) this.rebuildLook();
    if (s.level > before) this.petEvent('e_levelup');
    else if (s.exp > exp0 && s.exp >= (EXP[this.stats.level] || Infinity) * 0.9 && performance.now() - (this.petPreLevelT ?? -Infinity) >= 420000) { this.petPreLevelT = performance.now(); this.petEvent('e_prelevelup'); }
    this.petAutoPot('mp');
    if (s.meso !== undefined) { const was = this.meso; this.meso = s.meso; this.questMesoChanged(was); }
    this.questAlert?.statsChanged();
    if (s.level > before) {
      this.levelUpEffect(); sfx.play('Game/LevelUp');
      if (s.level < 11) this.statusBar?.blinkTab(2);   // the Stat tab blinks
      this.partyQuestInvites(s.level); this.refreshQuestBlink();
      this.skillUpNotice(s.level);
    }
    if (s.level === 2 && before === 1) this.skillGuide();
    if (s.job !== undefined) {
      this.vfx?.play('JobChanged', this.player); sfx.play('Game/JobChanged');
      if (this.skills && s.job !== this.skills.job) this.skills.loadJob(s.job).then(() => this.skillWin?.render());
      // the first job advancement opens the Stat window
      if ([0, 1000, 2000, 2001].includes(job0) && !this.windows.isOpen('stat')) this.statGuide(this.stats.job);
    }
    // levelling up with AP piled past 199
    if (s.level > before && this.stats.ap > 199 && Math.floor((this.stats.job % 1000) / 100) !== 9) {
      this.windows.notice("If you do not use your AP when you level up, \r\nthen you won't be able to receive any additional AP.\r\nPlease use your AP.");
    }
    if (s.sp !== undefined || s.level !== undefined) this.skillWin?.render();
    if (this.stats.hp <= 0 && !this.dead) this.die();
    if (this.stats.hp > 0 && this.dead) this.revive();
    this.hud.update(this.stats);
  }

  /**
   * HP 0: the character turns into its ghost over a tombstone, and a little over 2.2s later the death notice asks.
   * fresh is false when you come back to a map already dead (the stone is lying there, no sound).
   * With a Wheel of Destiny on a map that allows it, the notice offers it: the item is announced as the notice
   * opens (the stone glows, Effect/BasicEff.img/TombUpgrade), and Yes revives you here. Left open 10 minutes, the
   * notice sends you to the town.
   */
  async die(fresh = true) {
    this.dead = true;
    const p = this.player, death = this.death = {};
    p.action = 'dead'; p.frame = 0; p.frameT = 0; p.attack = null; p.seat = null; p.ladder = null;
    this.charging = null; this.endKeydown(); this.macroQueue = null;
    const at = this.tombPoint(p.x, p.y);
    this.vfx?.tomb(p, at.x, at.y, fresh);
    if (fresh) sfx.play('Game/Tombstone');
    await new Promise((r) => setTimeout(r, 2200));
    if (this.death !== death) return;   // brought back meanwhile
    // a Wheel of Destiny asks to use it (Notice/2); playing from an Internet café asks to revive here (Notice/1), but
    // not on a map with a forcedReturn
    const wheel = this.wheelRevivable(), fr = this.map?.info?.forcedReturn, cafe = this.cafe && (fr === undefined || Number(fr) === 999999999);
    const answer = await new Promise((done) => {
      const w = death.notice = new DeathNotice(this.windows, wheel ? 'wheel' : cafe ? 'cafe' : 'ok', (yes) => done({ yes }));
      death.cancel = () => done(null);
      this.assets.preload(w.frames()).then(() => {
        if (this.death !== death) return;
        this.windows.show(w);
        if (wheel) { this.net.useDeathItem(WHEEL_OF_DESTINY, at.x, at.y); this.vfx?.play('TombUpgrade', { x: at.x, y: at.y }); }
      });
      setTimeout(() => { if (this.death === death) w.finish(false); }, 600000);
    });
    if (answer && this.death === death) this.net.respawn(answer.yes);
  }
  /**
   * Whether the death notice offers a Wheel of Destiny: you hold one, and the map isn't an event field (field types
   * 1, 3-5, 7, 10, 11, 15), a 9xxxxxxxx map, the ship rides (200090xxx) or 390xxxxxx.
   */
  wheelRevivable() {
    const type = Number(this.map?.info?.fieldType) || 0, id = this.map?.id || 0;
    if ([1, 3, 4, 5, 7, 10, 11, 15].includes(type)) return false;
    if (Math.floor(id / 100000000) === 9 || Math.floor(id / 1000) === 200090 || Math.floor(id / 1000000) === 390) return false;
    return this.itemCount(WHEEL_OF_DESTINY) >= 1;
  }
  /**
   * HP back while dead (Resurrection): the notice closes unanswered, the stone and ghost go, and you stand on the floor
   * under the stone.
   */
  revive() {
    this.dead = false;
    const p = this.player, t = this.tombOf(p), d = this.death;
    this.death = null;
    if (d?.notice) { d.notice.answered = true; this.windows.close(d.notice); }
    d?.cancel?.();
    this.vfx?.untomb(p);
    p.action = this.look.standAction(); p.frame = 0; p.frameT = 0;
    if (!t) return;
    p.x = t.x; p.y = t.y - 5; p.vx = 0; p.vy = 0; p.ladder = null;
    p.fh = this.map.fh.below(p.x, p.y, 40);
    if (p.fh) p.y = Footholds.yAt(p.fh, p.x);
  }

  levelUpEffect() { this.vfx?.play('LevelUp', this.player); }

  /**
   * Max HP / MP as the client shows them (Character.recalcLocalStats): base + equipment, then
   * Hyper Body's percentage, capped at 30000. The server's MAXHP / MAXMP stats are only the base.
   */
  maxHpShown() { return this.shownMax('maxHp', 'hp', 'hbHp'); }
  maxMpShown() { return this.shownMax('maxMp', 'mp', 'hbMp'); }
  shownMax(stat, equipKey, buffKey) {
    const s = this.stats;
    if (!s) return 0;
    let max = s[stat] || 0;
    for (const it of Object.values(this.inventory?.equipped || {})) max += it[equipKey] || 0;
    const now = Date.now();
    const pct = Math.max(0, ...this.buffs.filter((b) => b.until > now && b[buffKey]).map((b) => b[buffKey]));
    if (pct) max += Math.floor((pct / 100) * max);
    for (const p of this.skills?.madePassives(this.weaponId()) || []) max += Math.floor((max * (Number(p[stat]) || 0)) / 100);   // (a made passive's maxHp / maxMp %)
    return Math.min(30000, max);
  }

  watk() {
    if (this.forced('watk')) return this.forced('watk');
    let w = 0;
    for (const it of Object.values(this.inventory?.equipped || {})) w += it.watk || 0;
    return w + this.madePassive('pad');
  }

  /** Character.calculateMaxBaseDamage, so damage stays inside the server's sanity checks. */
  maxDamage(pose = null) {
    const s = this.stats, weapon = this.inventory?.equipped[-11];
    const cat = Math.floor((weapon?.id || 0) / 10000) % 100, thiefDagger = cat === 33 && isThief(s.job);
    const mult = thiefDagger ? 3.6 : weaponMultiplier(weapon?.id, pose);   // a thief's dagger counts for less
    if (!mult) return 1;
    const str = this.totalStat('str'), dex = this.totalStat('dex'), luk = this.totalStat('luk');   // equipment counts
    let main = str, sec = dex;
    if (cat === 45 || cat === 46 || cat === 49) { main = dex; sec = str; }
    else if (cat === 47 || thiefDagger) { main = luk; sec = dex + str; }
    return Math.max(1, Math.ceil(((mult * main + sec) / 100) * this.watk()));
  }
  /** Monster Rider for your job's branch: 1004, 10001004, 20001004 or 20011004. */
  riderSkill() {
    return beginnerOf(this.stats?.job || 0) * 10000 + 1004;
  }
  /** Riding a tamed monster, a mount or saddle (190xxxx / 191xxxx) taken off or dropped calls the ride off instead: true. */
  rideFirst(id) {
    if (Math.floor((this.riding?.item || 0) / 10000) !== 190 || ![190, 191].includes(Math.floor(id / 10000))) return false;
    this.net?.cancelBuff(this.riderSkill());
    return true;
  }
  /** Items can be handled: not out of breath (5s after a blow; unless only being dead counts) nor dead - else said. */
  handsFree(breath = true) {
    if (breath && this.outOfBreath()) { this.windows.notice("You can't do it right now.\r\nCatch your breath and then try again."); return false; }
    if (this.dead) { this.windows.notice("You can't do it once you're dead."); return false; }
    return true;
  }

  /**
   * Whether you are riding (a 190xxxx monster or a 193xxxx vehicle), saying so in chat as the client does: such
   * items can't be used then.
   */
  ridingRefusal() {
    const type = Math.floor((this.riding?.item || 0) / 10000);
    if (type === 190) { this.hud.message('Not available while riding on the tamed monster.', CHAT_COLOR.error); return true; }
    if (type === 193) { this.hud.message('Not available during the ride.', CHAT_COLOR.error); return true; }
    return false;
  }

  /** FAME_RESPONSE lines, all light red. */
  onFame(f) {
    const me = this.player.name, say = (t) => this.hud.message(t, CHAT_COLOR.error);
    if (f.mode === 0) {
      say(f.up ? `You have raised '${f.name}''s level of fame.` : `You have dropped '${f.name}''s level of fame.`);
      // the open info window takes the new fame (On_FAME_RESPONSE__sub sets its +0x670)
      if (this.infoWin) this.infoWin.setFame(f.fame);
    }
    else if (f.mode === 5) say(f.up ? `'${f.name}' have raised '${me}''s level of fame.` : `'${f.name}' have dropped '${me}''s level of fame.`);
    else say({ 1: 'The user name is incorrectly entered.', 2: 'Users under level 15 are unable to toggle with fame.',
      3: "You can't raise or drop a level of fame anymore for today.", 4: "You can't raise or drop a level of fame of that character anymore for this month." }[f.mode]
      || 'The level of fame has neither been raised or dropped due to an unexpected error.');
  }

  /**
   * Natural regeneration is client-driven in v83 (HEAL_OVER_TIME). The game server rejects heals faster than
   * 1.5s apart and autobans HP heals above 77 * map recovery * 1.5, so stay at the classic +10 HP / 10s.
   */
  /**
   * Natural recovery, as the client does it (openms, docs/offline-combat.md): HP and MP on their own 10s timers.
   * HP only while you keep still, standing or sitting (moving, attacking or the alert pose start it over), and it
   * shows as a blue number over you; MP goes on through anything and shows no number. A map's info/recovery
   * multiplies both.
   */
  regen(dt) {
    const p = this.player, s = this.stats;
    if (this.dead || !s || this.hidden()) { this.hpRegenT = this.mpRegenT = 0; return; }
    const still = p.fh && !p.attack && p.x === this.regenX && p.y === this.regenY && /^(stand|sit)/.test(p.action || '');
    this.regenX = p.x; this.regenY = p.y;
    // Endure: more HP and MP a tick, and HP on a ladder or rope every its time seconds
    const endure = [4100002, 4200001].map((id) => this.skills?.level(id) && this.skills.levelData(id)).find(Boolean) || null;
    const climbing = !!p.ladder && !!endure;
    this.hpRegenT = still || climbing ? (this.hpRegenT || 0) + dt : 0;
    this.mpRegenT = (this.mpRegenT || 0) + dt;
    const k = Number(this.map?.info?.recovery) || 1;
    const maxHp = this.maxHpShown(), maxMp = this.maxMpShown();   // the server heals up to the same buffed max
    let hp = 0, mp = 0;
    const mage = Math.floor(((s.job || 0) % 1000) / 100) === 2;
    if (this.hpRegenT >= (climbing ? endure.time || 10 : 10)) { this.hpRegenT = 0; hp = s.hp < maxHp ? Math.min(Math.trunc((10 + (endure?.hp || 0)) * k), maxHp - s.hp) : 0; }
    if (this.mpRegenT >= 10) {
      this.mpRegenT = 0;
      const tick = mage ? 3 + Math.floor(s.int / 10) : 3 + (endure?.mp || 0);   // INT counts for a magician only
      mp = s.mp < maxMp ? Math.min(Math.trunc(tick * k), 100, maxMp - s.mp) : 0;
    }
    if (!hp && !mp) return;
    this.net.healOverTime(hp, mp);
    if (hp) this.vfx?.damage(p, [hp], 'blue');
  }
  // ------------------------------------------------------------------ death
  /**
   * Where the tombstone of someone dying at (x, y) lands: on the floor under x (looking from 20px over their feet)
   * if it is at most 80px down, else under x + 15 if that one is, else under x - 15 however far down. With no floor
   * under x it stays where they died.
   */
  tombPoint(x, y) {
    x = Math.round(x); y = Math.round(y);
    const floor = (fx) => {
      let best = null;
      for (const f of this.map.fh.floors) {
        if (fx < f.x1 || fx > f.x2) continue;
        const fy = Footholds.yAt(f, fx);
        if (fy >= y - 20 && (best === null || fy < best)) best = fy;
      }
      return best === null ? null : Math.round(best);
    };
    const a = floor(x);
    if (a === null) return { x, y };
    if (a <= y + 80) return { x, y: a };
    const b = floor(x + 15);
    if (b !== null && b <= y + 80) return { x: x + 15, y: b };
    const c = floor(x - 15);
    return c !== null ? { x: x - 15, y: c } : { x, y };
  }
  tombOf(ent) { return this.vfx?.tombs.find((t) => t.ent === ent) || null; }
  /**
   * A ghost goes round a 10px circle centred 20px over its tombstone, once every 2s from its left side, in whole
   * pixels; a fresh one fades in over 2.5s.
   */
  ghostAt(ent) {
    const t = this.tombOf(ent);
    if (!t) return null;
    const ms = performance.now() - t.t0, a = (2 * Math.PI * ms) / 2000;
    return { x: Math.round(t.x - 10 * Math.cos(a)), y: Math.round(t.y - 20 - 10 * Math.sin(a)), alpha: t.fresh ? Math.min(1, ms / 2500) : 1 };
  }
  /**
   * Someone else turning into a ghost gets a tombstone where they are, falling with the sound (quieter the further
   * off: full within 250px, 40% beyond 1000px); one already dead when you see them has it lying there; brought
   * back, it goes.
   */
  watchDeath(rp) {
    const dead = rp.state === 'dead';
    if (rp.wasDead === dead) return;
    const fresh = rp.wasDead === false;
    rp.wasDead = dead;
    if (!dead) { this.vfx?.untomb(rp); return; }
    const at = this.tombPoint(rp.x, rp.y);
    this.vfx?.tomb(rp, at.x, at.y, fresh);
    if (!fresh) return;
    sfx.play('Game/Tombstone', { volume: this.volumeAt(at.x, at.y) });
  }
  /** Dead: the body (unseen, but it's what is sent) keeps falling with no input, off a ladder or rope too. */
  updateDeadBody(dt) {
    const p = this.player;
    p.ladder = null; p.seat = null; p.attack = null;
    if (p.ignoreT > 0 && (p.ignoreT -= dt) <= 0) p.ignoreFh = null;
    if (p.fh) p.zMass = p.fh.zMass;
    this.coast(dt);
  }
  /** Dash on. */
  dashing() { const now = Date.now(); return (this.buffs || []).some((b) => DASHES.includes(b.source) && b.until > now); }
  /**
   * On a mount (a tamed monster, 190, or a vehicle, 193) a riding skill gets you off it (CANCEL_BUFF with that skill,
   * no SPECIAL_MOVE) when it is the kind for what you ride, and does nothing otherwise: it never starts a second ride.
   * Space Dash goes on a skill vehicle, Space Beam always, the Battleship's own skills on the Battleship; anything else
   * is refused with a notice. 'off', 'go' or null (refused).
   */
  rideRule(id) {
    const ride = this.riding?.item, kind = Math.floor((ride || 0) / 10000);
    if (kind !== 190 && kind !== 193) return 'go';
    const skillVehicle = isSkillVehicle(ride);
    const ship = kind === 193 && !skillVehicle;
    if (SKILL_VEHICLE_SKILLS.has(id)) return skillVehicle ? 'off' : null;
    if (MONSTER_RIDERS.has(id)) return kind === 190 ? 'off' : null;
    if (id === BATTLESHIP) return ship ? 'off' : null;
    if (SPACE_DASHES.has(id)) return skillVehicle ? 'go' : null;
    if (SPACE_BEAMS.has(id)) return 'go';
    if (RIDE_SHIP_SKILLS.has(id)) return ship ? 'go' : null;
    this.notice(kind === 190 ? 'Not available while riding on the tamed monster.' : 'Not available during the ride.');
    return null;
  }
  /**
   * Monster Rider's checks before getting on, in the client's order, each refusal with its notice: a tamed monster
   * (-18) and a saddle (-19) worn; a cash tamed monster (-118) only with a cash saddle (-119) made for it, and a cash
   * saddle only with one; a monster that can be ridden (info/tamingMob); the saddle's and the -20 gear's reqLevel no
   * higher than yours; not on a map that forbids riding (fieldLimit 0x200).
   */
  async rideChecks() {
    const worn = this.inventory?.equipped || {}, [mob, saddle, gear, cashMob, cashSaddle] = [-18, -19, -20, -118, -119].map((s) => worn[s]?.id || 0);
    if (!mob || !saddle) { this.notice('This skill requires a tamed monster and a saddle.'); return false; }
    if (cashMob ? !cashSaddle || !(await this.saddleFits(cashSaddle, cashMob)) : cashSaddle) {
      this.notice('You can ride the tamed cash monster when it is equipped with a Cash Saddle.');
      return false;
    }
    const [mi, si, gi] = await Promise.all([mob, saddle, gear].map((x) => (x ? itemInfo(this.assets, x) : null)));
    const lvl = this.stats?.level || 0, req = (i) => Number(i?.reqLevel) || 0;
    if (!Number(mi?.tamingMob) || req(si) > lvl || (gear && req(gi) > lvl) || (this.map?.info?.fieldLimit || 0) & 0x200) {
      this.notice('You cannot ride on this tamed monster.');
      return false;
    }
    return true;
  }
  /** A saddle (191) fits a tamed monster (190) when its art has a part for one with the same last two digits (under 64). */
  async saddleFits(saddle, mob) {
    if (Math.floor(saddle / 10000) !== 191 || Math.floor(mob / 10000) !== 190 || mob % 100 >= 64) return false;
    const img = await this.assets.json(`Character/TamingMob/${pad(saddle, 8)}.img`);
    return Object.keys(img || {}).some((k) => /^\d+$/.test(k) && Number(k) % 100 === mob % 100);
  }
  /**
   * How far a rider sits from where they would stand (unmirrored): the riding frame's navel less the plain frame's;
   * [0, 0] on foot. What hangs on the avatar (the head vector, a set effect) rides up with them.
   */
  mountRaise(ent = this.player, look = this.look) {
    const action = ent.action || look.standAction();
    const mountId = this.mountSeen(ent), mount = action !== 'dead' && this.mountData(mountId)?.img;
    if (!mount) return [0, 0];
    const riding = composeMounted(look, mount, mountId, action, null, 0, ent.mountTired), n = look.compose(action, 0).navel || [0, 0];
    return [riding.navel[0] - n[0], riding.navel[1] - n[1]];
  }

  // ------------------------------------------------------------------ mounts
  /** The mount somebody is seen on, or nothing: riding a tamed monster (190xxxx) it is the one they show as worn, a cash one over the other. */
  mountSeen(ent = this.player) {
    const local = ent === this.player, id = local ? this.riding?.item : ent.mount;
    if (Math.floor((id || 0) / 10000) !== 190) return id;
    const worn = this.inventory?.equipped || {};
    return (local ? (worn[-118] || worn[-18])?.id : ent.lookData?.equips?.[18]) || id;
  }
  /**
   * A mount's art (Character/TamingMob/<id>.img) and its riding stats (TamingMob/<info/tamingMob>.img/info: speed,
   * jump, fatigue), loaded once; null until ready.
   */
  mountData(id) {
    if (!id) return null;
    this.mounts ??= new Map();
    if (!this.mounts.has(id)) {
      this.mounts.set(id, null);
      (async () => {
        const img = await this.assets.json(`Character/TamingMob/${pad(id, 8)}.img`);
        if (!img) return;
        const tm = Number(img.info?.tamingMob) || 0;
        const stats = tm ? (await this.assets.json(`TamingMob/${pad(tm, 4)}.img`))?.info : null;
        await this.assets.preload(mountCanvases(img));
        this.mounts.set(id, { img, stats });
      })();
    }
    return this.mounts.get(id);
  }

  // ------------------------------------------------------------------ shots
  /** STR, DEX, INT or LUK with equipment and Maple Warrior. */
  totalStat(k) {
    const base = this.stats?.[k] || 0, now = Date.now();
    const mw = Math.max(0, ...(this.buffs || []).filter((b) => b.mapleWarrior && b.until > now).map((b) => b.mapleWarrior));
    return (this.forced(k) || base + this.equipStat(k)) + Math.floor((base * mw) / 100);
  }
  /** A stat the map holds you to (FORCED_STAT_SET), or 0. */
  forced(k) { return this.forcedStats?.[k] || 0; }
  /** While the map holds your stats, AP and equipment can't change: the refusal, shown, or false. */
  forcedRefusal(what) {
    if (!this.forcedStats || !Object.values(this.forcedStats).some((v) => v)) return false;
    this.windows.notice(`You cannot change your ${what} on this map.`);
    return true;
  }
  /** What your made passives give of `key`, added up; the best weapon mastery among them. */
  madePassive(key) { return (this.skills?.madePassives(this.weaponId()) || []).reduce((a, ld) => a + (Number(ld[key]) || 0), 0); }
  madeMastery() { return Math.max(0, ...(this.skills?.madePassives(this.weaponId()) || []).map((ld) => Number(ld.mastery) || 0)); }
  /** A learned passive skill's x / y / z, else 0. */
  passive(id, key) { return this.skills?.level(id) ? this.skills.levelData(id)?.[key] || 0 : 0; }
  /** Blessing of the Fairy for your job's branch (Explorer, Cygnus, Aran, Evan). */
  blessingId() {
    return beginnerOf(this.stats?.job || 0) * 10000 + 12;
  }
  /**
   * Accuracy without buffs: DEX x 0.8 + LUK x 0.5 (bowmen, thieves, pirates DEX x 0.6 + LUK x 0.3; Brawlers DEX x 0.9 +
   * LUK x 0.3), plus the equipment's, Blessing of the Fairy's z, the weapon mastery's x and the beginner passives' x.
   */
  accuracy() {
    const job = this.stats?.job || 0, cls = Math.floor((job % 1000) / 100), branch = Math.floor((isMadeJob(job) ? job % 1000 : job) / 10), dex = this.totalStat('dex'), luk = this.totalStat('luk');
    const base = Math.floor(cls === 5 && branch === 51 ? dex * 0.9 + luk * 0.3 : cls >= 3 && cls <= 5 ? dex * 0.6 + luk * 0.3 : dex * 0.8 + luk * 0.5);
    const ranged = cls === 3 || branch === 41 || branch === 52;
    const ms = masterySkills(Math.floor(this.weaponId() / 10000) % 100, ranged, 0, job);
    const mastery = (ms?.first || []).map((id) => this.passive(id, 'x')).find((v) => v) || 0;
    const passives = [3000000, ...Game.BEGINNER_PASSIVES].reduce((a, id) => a + this.passive(id, 'x'), 0);
    return this.forced('acc') || base + this.equipStat('acc') + this.passive(this.blessingId(), 'z') + mastery + passives;
  }
  /** Avoid without buffs: LUK / 2 + DEX / 4 (Brawlers DEX x 1.5, Gunslingers DEX / 8), the equipment's, Blessing's z, the beginner passives' y. */
  avoidability() {
    const job = this.stats?.job || 0, dex = this.totalStat('dex'), luk = this.totalStat('luk'), branch = Math.floor((isMadeJob(job) ? job % 1000 : job) / 10);
    const base = Math.trunc(luk / 2) + (branch === 51 ? Math.floor(dex * 1.5) : Math.trunc(dex / (branch === 52 ? 8 : 4)));
    return this.forced('avoid') || base + this.equipStat('avoid') + this.passive(this.blessingId(), 'z') + Game.BEGINNER_PASSIVES.reduce((a, id) => a + this.passive(id, 'y'), 0);
  }
  /** A stat request (AP): one at a time, 500ms apart, while alive; false when it can't go yet. */
  sendStatRequest(send) {
    const now = performance.now();
    if (this.apPending || now - (this.apSentAt ?? -Infinity) < 500 || this.dead || !(this.stats?.hp > 0)) return false;
    this.apPending = true; this.apSentAt = now;
    send();
    return true;
  }
  /** The largest live buff value of key k (0 without). */
  buffValue(k) { const now = Date.now(); return Math.max(0, ...(this.buffs || []).filter((b) => b[k] && b.until > now).map((b) => b[k])); }
  /**
   * The Stat window's numbers: [unbuffed, buff part] for weapon def., magic, magic def., accuracy, avoid and hands, the
   * attack range and speed / jump %.
   */
  statWindow() {
    const eq = (k) => this.equipStat(k), cap = (v, m) => Math.max(0, Math.min(m, v));
    const shield = this.inventory?.equipped?.[-10], shieldMastery = [1110001, 1210001, 4210000].map((id) => this.passive(id, 'x')).find((v) => v) || 100;
    const wdef = eq('wdef') - (shield?.wdef || 0) + Math.trunc(((shield?.wdef || 0) * shieldMastery) / 100);
    const blessing = (k) => this.passive(this.blessingId(), k), int = this.totalStat('int');
    const { speed, jump } = this.statSpeedJump(), f = (k) => this.forced(k);
    return {
      attack: this.statAttack(),
      wdef: [cap(f('wdef') || wdef, 1999), this.buffValue('wdef')],
      matk: [cap(f('matk') || int + eq('matk') + blessing('y'), 1999), this.buffValue('matk')],
      mdef: [cap(f('mdef') || int + eq('mdef'), 1999), this.buffValue('mdef')],
      acc: [cap(this.accuracy(), 999), this.buffValue('acc')],
      avoid: [cap(this.avoidability(), 999), this.buffValue('avoid')],
      hands: [this.totalStat('dex') + this.totalStat('luk') + int + eq('hands'), this.buffValue('hands')],
      speed, jump,
    };
  }
  /**
   * The Stat window's Speed and Jump %. Morphed: the morph's own (speed at least 80, jump 100-123). On a monster mount
   * (190xxxx / 193xxxx): the mount's (at least 80) plus the saddle's incSpeed / incJump, counted again when a third mount
   * item is worn, at most 190 / 123; on mounts 1932001-1932005 and 1932007-1932011 Dash's speed / jump count too.
   * Otherwise 100 plus your equipment's (mount items only while riding) and Thrust's, or the map's forced values, held
   * to 100 and the speed cap (140, or the map's) / 123, plus the buffs (the bigger of Dash's and the Speed / Jump buff's;
   * a negative Speed buff counts as it is); Slow sets the speed outright.
   */
  statSpeedJump() {
    const now = Date.now(), live = (this.buffs || []).filter((b) => b.until > now), top = this.forced('speedMax') || 140;
    const mb = live.find((b) => b.morph), morph = mb && this.morphInfo(mb.morph);
    if (morph && (!morph.superman || morph.hide)) return { speed: Math.min(Math.max(morph.speed, 80), top), jump: Math.min(Math.max(morph.jump, 100), 123) };
    const worn = this.inventory?.equipped || {}, info = (s) => this.windows?.info?.(worn[s]?.id) || {};
    const vehicle = this.riding?.item, tm = vehicle && [190, 193].includes(Math.floor(vehicle / 10000)) && this.mountData(vehicle)?.stats;
    const dash = { speed: live.findLast((b) => b.dashSpeed)?.dashSpeed || 0, jump: live.findLast((b) => b.dashJump)?.dashJump || 0 };
    if (tm) {
      const twice = worn[-20] ? 2 : 1, inc = (k) => (worn[-19] ? (Number(info(-19)[k]) || 0) * twice : 0);
      const dashes = (vehicle > 1932000 && vehicle < 1932006) || (vehicle > 1932006 && vehicle < 1932012);
      return { speed: Math.min(inc('incSpeed') + (dashes ? dash.speed : 0) + Math.max(Number(tm.speed) || 100, 80), 190),
        jump: Math.min(inc('incJump') + (dashes ? dash.jump : 0) + Math.max(Number(tm.jump) || 100, 80), 123) };
    }
    const riding = !!this.riding, job = this.stats?.job || 0;
    const equip = (k) => Object.entries(worn).reduce((t, [slot, it]) => t + ([-18, -19, -20].includes(Number(slot)) && !riding ? 0 : PET_WEAR_PARTS.includes(-slot % 100) ? 0 : it[k] || 0), 0);
    const thrust = [311, 312].includes(job) ? 3110000 : [321, 322].includes(job) ? 3210000 : job >= 1310 && job <= 1312 ? 13100004 : 0;
    const baseSpeed = Math.min(Math.max(this.forced('speed') || 100 + equip('speed') + (thrust ? this.passive(thrust, 'speed') : 0) + this.madePassive('speed'), 100), top);
    const baseJump = Math.max(100, Math.min(123, this.forced('jump') || 100 + equip('jump') + this.madePassive('jump')));
    const sb0 = live.findLast((b) => b.speed)?.speed || 0, sb = sb0 < 0 ? sb0 : Math.max(dash.speed, sb0);
    const jb = Math.max(dash.jump, ...live.filter((b) => b.jump).map((b) => b.jump), 0);
    const slow = (this.diseases || []).find((d) => d.skill === SLOW);
    return { speed: slow ? Math.min(slow.value || slow.x || 0, top) : Math.min(baseSpeed + sb, top), jump: Math.min(baseJump + jb, 123) };
  }
  /** The Stat window's attack range [min, max], or null without a weapon. */
  statAttack() {
    const job = this.stats?.job || 0, cat = Math.floor(this.weaponId() / 10000) % 100;
    const T = (k) => this.totalStat(k), str = T('str'), dex = T('dex'), luk = T('luk'), thief = Math.floor((job % 1000) / 100) === 4;
    const MULT = { 30: [4, 4], 31: [3.2, 4.4], 32: [3.2, 4.4], 37: [3.2, 4.4], 38: [3.2, 4.4], 40: [4.6, 4.6], 41: [3.4, 4.8], 42: [3.4, 4.8],
      43: [3, 5], 44: [3, 5], 45: [3.4, 3.4], 46: [3.6, 3.6], 47: [3.6, 3.6], 48: [4.8, 4.8], 49: [3.6, 3.6] };
    let mult = MULT[cat], main = str, other = dex;
    if (cat === 33) mult = thief ? [3.6, 3.6] : [4, 4];
    if (!mult) return null;
    if (cat === 45 || cat === 46 || cat === 49) { main = dex; other = str; } else if (cat === 47 || (cat === 33 && thief)) { main = luk; other = str + dex; }
    const ms = masterySkills(cat, [45, 46, 47, 49].includes(cat), 0, job) || {};
    const lv = (id, k) => this.passive(id, k);
    const over = (ms.over || []).find((id) => this.skills?.level(id));
    let mastery = over ? lv(over, 'mastery') : (ms.first || []).map((id) => lv(id, 'mastery')).find((v) => v) || 0;
    if (!over) for (const id of ms.plus || []) mastery += lv(id, 'mastery');
    const m = (Math.max(mastery, this.madeMastery()) * 5 + 10) * 0.009;
    let pad = this.watk() + this.passive(this.blessingId(), 'x') + (over ? lv(over, 'x') : 0) + this.buffValue('watk');
    const ammo = this.ammoItem();
    if (ammo) pad += this.windows?.info(ammo)?.incPAD || 0;
    pad = Math.max(0, Math.min(1999, pad));
    const clamp = (v) => Math.max(1, Math.min(199999, Math.trunc(v)));
    return [clamp(((main * m * mult[0] + other) * pad) / 100), clamp(((main * mult[1] + other) * pad) / 100)];
  }
}
