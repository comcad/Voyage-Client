/**
 * Your pets, summons and beginner guide: pets coming out, their equipment, talk, looting and potions; summons striking; the guide.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { nameTag } from '../render/nametags.js';
import { Anim } from '../world/anim.js';
import { forPet, itemInfo, itemSpec, madeTool } from '../data/data.js';
import { localTalk } from '../ui/npc/dialogs.js';
import { lineDelay } from '../combat/effects.js';
import { Guide } from './guide.js';
import { pad, frames } from '../data/assets.js';
import { sfx } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { allCanvases } from '../ui/kit/win.js';
import { Pet, pickReaction, NO_LOOT_MAP } from './pets.js';
import { MAGIC_SUMMONS } from './summons.js';
import { settings } from '../app/settings.js';
import { MAGIC_GUARDS, POWER_GUARDS, DRAGON_SOUL, TICK, BULLSEYE, WEAPON_IMMUNE, MAGIC_IMMUNE, immuneTo, guarded, skillHurts, CHAT_COLORS } from '../game/shared.js';
import { PET_SLOTS, SHARED_PET_SLOTS, MESO_ID, equipSlotFor } from '../game/game.js';

const PET_CANT_WEAR = 'The pet is unable to wear the equipment.';
const PET_FLAGS = ['pickupMeso', 'pickupItem', 'pickupOthers', 'longRange', 'sweepForDrop', 'consumeHP', 'consumeMP', 'ignorePickup'];
const PET_GONE = { 1: "The pet went back home because it's hungry.", 2: "The pet's magical time has run out, and so it has turned back into a doll.", 3: 'You cannot use pet here.' };
const PET_DOLL_TIME = 0x0217E646BB058000n;   // a dateDead from 2079 on: a doll
const FOLLOW_THE_LEAD = { 0: 8, 1: 10000018, 2: 20000024 };

/** Summons whose first monster gets hit/0 and every other one hit/1: Phoenix, Frostprey, Gaviota. */
const FIRST_OTHER_HIT = new Set([3121006, 3221005, 5211002]);

export class GameCompanions {


  // ------------------------------------------------------------------ pets
  /** A pet comes out at its index: one there already is replaced, or pushed along with those after it. */
  addPet(d) {
    if (!this.petDialog) this.petDialog = this.assets.json('String/PetDialog.img').then((s) => { this.petDialog = s; return s; });
    this.petEff ??= this.assets.json('Effect/PetEff.img').then(async (n) => { this.petEff = n; if (n?.Basic) await this.assets.preload(allCanvases(n.Basic)); return n; });
    this.nameTagArt();
    const pet = new Pet(this, d), list = this.petsOf(d.owner);
    if (d.replace) list[d.slot] = pet; else list.splice(d.slot, 0, pet);
    this.setPets(d.owner, list);
    if (pet.mine) {
      const it = this.petItem(pet), ms = this.moveStats();
      if (it?.pet?.attribute & 1) { pet.speed = ms.speed; pet.jump = ms.jump; }   // keeps up with its owner
    }
  }
  /** A pet goes home: those after it move up. */
  removePet(owner, slot, reason = 0) {
    const list = this.petsOf(owner);
    if (!list[slot]) return;
    list.splice(slot, 1);
    this.setPets(owner, list);
    if (owner !== this.player.id) return;
    const msg = PET_GONE[reason];
    if (msg) this.hud.message(msg, CHAT_COLORS.notice);
  }
  petsOf(owner) { const a = []; for (const p of this.pets.values()) if (p.owner === owner) a[p.slot] = p; return a; }
  setPets(owner, list) {
    for (const [k, p] of this.pets) if (p.owner === owner) this.pets.delete(k);
    list.slice(0, 3).forEach((p, i) => { if (p) { p.slot = i; this.pets.set(p.key, p); } });
    if (owner !== this.player.id) return;
    // their places in the line: one pet stays on you; of two, the lead stays and the other runs ahead; of three, one ahead, one behind
    const mine = this.petsOf(owner).filter(Boolean), places = mine.length === 1 ? [0] : mine.length === 2 ? [1, 2] : [5, 3, 4];
    mine.forEach((p, i) => { p.formation = places[i] ?? 0; });
    this.petFlagCache = null;
  }
  myPets() { return this.petsOf(this.player.id).filter(Boolean); }
  /** The pet's own cash item (level, closeness, fullness...). */
  petItem(pet) { return Object.values(this.inventory?.[5] || {}).find((i) => i.pet && Number(BigInt.asIntN(32, BigInt(i.cashId ?? 0))) === pet.uid) || null; }
  petLevel(pet) { return this.petItem(pet)?.pet?.level || 1; }

  /** What a pet's equipment lets it do, from Character/PetEquip/<id>.img/info: its own slots and the shared potion pouches. */
  petFlags(pet) {
    if (!pet.mine) return {};
    const c = (this.petFlagCache ??= new Map());
    if (c.has(pet.slot)) return c.get(pet.slot);
    const f = {}, eq = this.inventory?.equipped || {}, s = PET_SLOTS[pet.slot];
    if (pet.mine && s) {
      let pending = false;
      for (const pos of [...s.ability, ...SHARED_PET_SLOTS]) {
        const it = eq[pos];
        if (!it) continue;
        const info = this.petEquipInfo(it.id);
        if (!info) { pending = true; continue; }
        if (!forPet(info, pet.id)) continue;   // (it stands where another wore it)
        for (const k of PET_FLAGS) if (Number(info[k])) f[k] = true;
      }
      if (pending) return f;
    }
    c.set(pet.slot, f);
    return f;
  }
  petEquipInfo(id) {
    const m = (this.petEquipInfos ??= new Map());
    if (!m.has(id)) { m.set(id, null); this.assets.json(`Character/PetEquip/${pad(id, 8)}.img`).then((n) => { m.set(id, n?.info || {}); this.petFlagCache = null; }); }
    return m.get(id);
  }
  petRing(pet, ring) {
    if (!pet.mine) return ring === 'label' ? pet.nameTagOn : pet.balloonOn;
    const it = this.inventory?.equipped?.[PET_SLOTS[pet.slot]?.[ring]];
    return !!it && forPet(this.petEquipInfo(it.id), pet.id);
  }

  /**
   * Double-click a pet: send it home, or summon it (with Follow the Lead, asking whether it becomes the Boss Pet).
   * One request at a time (200ms apart, alive), not on a ladder, not out of breath (said); the lock until the answer.
   */
  async summonPet(slot, it) {
    if (!this.canExclusive(200) || this.player.ladder) return;
    if (this.outOfBreath()) { this.windows.notice("You can't do it right now.\r\nCatch your breath and then try again."); return; }
    const n = await this.assets.json(`Item/Pet/${it.id}.img`), info = n?.info || {};
    const dead = Number(info.limitedLife) ? it.pet.life < 1 : BigInt(it.pet.dead ?? 0) >= PET_DOLL_TIME;
    if (dead) {
      if (!Number(info.noRevive)) { this.windows.notice("The time has run out, so it can't move."); return; }
      if (await this.windows.confirm('You cannot revive this pet.\r\nYou can purchase a new pet\r\nin the Cash Shop. Would you like\r\nto move to the Cash Shop?')) this.enterCashShop?.();
      return;
    }
    const mine = this.myPets(), out = mine.some((p) => Number(BigInt.asIntN(32, BigInt(it.cashId ?? 0))) === p.uid);
    const follow = this.skills?.level(FOLLOW_THE_LEAD[Math.floor((this.stats?.job || 0) / 1000)] ?? 8) > 0;
    let lead = false;
    if (!out && follow && mine.length) {
      if (mine.length >= 3) { this.windows.notice('You have exceeded the maximum number\r\n of pets that can accompany you.\r\nPlease try again after \r\nyou change the living pet back into a doll.'); return; }
      lead = await this.windows.confirm('Would you like to change your Boss Pet?\r\n (The "Item Ignore" skill, as well as \r\nthe stats for speed and jump will \r\nfollow that of the Lead Pet)');
    }
    this.net.spawnPet(slot, lead);
    this.lockExclusive();
  }
  /** Cash pet food (524xxxx): the lead pet must be out; the server picks the pet that eats it. */
  useCashPetFood(slot, id) {
    if (!this.cashFree()) return;
    if (!this.petsOf(this.player.id)[0]) { this.hud.message('This item can only be used with a pet.', '#ffafaf'); return; }
    this.sendCashItem(slot, id);
  }

  /** Pet food: one request at a time (200ms apart, alive), then the lock; the server feeds the hungriest, the one heard eating. */
  feedPet(slot, id) {
    if (!this.canExclusive(200)) return;
    this.net.petFood(slot, id);
    this.lockExclusive();
    let pet = null;
    for (const p of this.myPets()) if (!pet || (this.petItem(p)?.pet?.fullness ?? 100) < (this.petItem(pet)?.pet?.fullness ?? 100)) pet = p;
    if (pet) sfx.play(`Pet/${pet.id}/eat`);
  }

  /**
   * A chat line said to your pets: each one standing still (and not busy) checks it, after its name if it has been
   * named, against the command words of its level; a match asks the server how it went. Out of breath, they don't listen.
   */
  petCommandWord(text) {
    if (typeof this.petDialog !== 'object' || !this.petDialog || this.dead || this.outOfBreath()) return;
    for (const pet of this.myPets()) {
      if (pet.forced || pet.cmdWaiting || pet.idleMs <= 499 || !pet.data) continue;
      let line = text.trim(), called = false;
      const def = this.windows.itemName(pet.id);
      if (def && pet.name !== def && line.length > pet.name.length && line.startsWith(pet.name)) {
        line = line.slice(pet.name.length).trim();
        while (/^[!,~]/.test(line)) line = line.slice(1).trim();
        called = true;
      }
      const lv = this.petLevel(pet), words = this.petDialog[pet.id] || {};
      for (const [n, c] of Object.entries(pet.data.interact || {})) {
        if (lv < (c.l0 ?? 1) || lv > (c.l1 ?? 30)) continue;
        if (String(words[c.command] || '').split('|').map((w) => w.trim()).includes(line)) { this.net.petCommand(pet.sn, called, Number(n)); pet.cmdWaiting = true; break; }
      }
    }
  }
  /** PET_COMMAND: how your command (0) or food (1) went; your pet answers and everyone sees it through PET_CHAT. */
  onPetCommand(owner, slot, type, cmd, ok, balloon) {
    const pet = this.pets.get(`${owner}:${slot}`);
    if (!pet?.mine || !pet.data) return;
    const lv = this.petLevel(pet);
    let entry;
    if (type === 0) { pet.cmdWaiting = false; entry = pet.data.interact?.[cmd]; if (!entry || lv < entry.l0 || lv > entry.l1) return; }
    else entry = Object.values(pet.data.food || {}).find((f) => lv >= f.l0 && lv <= f.l1);
    const { act, text } = pickReaction(entry?.[ok ? 'success' : 'fail'], this.petDialog, pet.id);
    this.petSay(pet, type, act ? pet.actionIndex(act) : -1, text, balloon || this.petRing(pet, 'quote'));
  }
  /** Your pet does something and says it, for everyone (idle chatter, type 3, stays yours). */
  petSay(pet, type, action, text, balloon = this.petRing(pet, 'quote')) {
    pet.react(type, action, text, balloon);
    if (pet.mine && type !== 3 && this.net) this.net.petChat(pet.sn, type, action >= 9 ? action : 0, text);
  }
  /**
   * /pet <text>: each pet of level 15 or more repeats a clean line; a line with a word from Etc/Curse.img in it (looked
   * for with spaces and _-:^.,*\/;!'"`+ taken out) gets each one's slang answer instead (one not busy acting, with a
   * slang entry for its level), never the line itself.
   */
  async petTalk(text) {
    await this.maskCurses('');
    const bare = text.replace(/[ _\-:\t^.,*\/;!'"`+]/g, '').toLowerCase();
    const curse = (this.curses || []).some((w) => bare.includes(w));
    for (const pet of this.myPets()) {
      const lv = this.petLevel(pet);
      if (!pet.data || lv < 15) continue;
      if (!curse) { this.petSay(pet, 2, -1, text); continue; }
      if (pet.forced || typeof this.petDialog !== 'object' || !this.petDialog) continue;
      const e = Object.values(pet.data.slang || {}).find((s) => s && lv >= s.l0 && lv <= s.l1);
      if (!e) continue;
      const { act, text: line } = pickReaction({ 0: e }, this.petDialog, pet.id);
      if (act || line) this.petSay(pet, 2, act ? pet.actionIndex(act) : -1, line);
    }
  }
  /** Standing about: an idle line from randAction (whatever its level). */
  petIdleChat(pet) {
    const list = Object.values(pet.data?.randAction || {}).filter((e) => e && typeof e === 'object');
    if (!list.length) return;
    const { act, text } = pickReaction({ 0: list[Math.floor(Math.random() * list.length)] }, this.petDialog, pet.id);
    this.petSay(pet, 3, act ? pet.actionIndex(act) : -1, text);
  }
  petMonolog(pet) {
    const lines = Object.values(this.petDialog?.[pet.id]?.autoSpekaing || {}).filter((t) => typeof t === 'string');
    if (lines.length) pet.react(3, -1, lines[Math.floor(Math.random() * lines.length)]);
  }
  /** Things your pets remark on (with the auto-speech skill): your level up, nearly levelling, resting, potions. */
  petEvent(key) {
    for (const pet of this.myPets()) {
      if (!((this.petItem(pet)?.pet?.skill || 0) & 0x100)) continue;
      const text = this.petDialog?.[pet.id]?.[key];
      if (typeof text === 'string' && text) pet.react(3, -1, text);
    }
  }
  /** autoReact pets: when you attack, now and then they get cross. */
  petAttackReact() {
    for (const pet of this.myPets()) if (Number(pet.info.autoReact) && Math.random() * 10 < 2) pet.react(3, pet.actionIndex('angry_short'), '');
  }
  /** Effect/PetEff.img: 0 level up, 1 teleport, 2 its own warp (where it was), 3 evolution. */
  async petEffect(pet, kind, at = null) {
    const E = this.petEff instanceof Promise ? await this.petEff : this.petEff;
    const node = kind === 2 ? E?.[pad(pet.id, 7)]?.warp : E?.Basic?.[['LevelUp', 'Teleport', null, 'Evolution'][kind]];
    if (!node) return;
    const anim = new Anim(node, false);
    await this.assets.preload(anim.frames);
    if (at) this.fx.push({ anim, x: at.x, y: at.y, flip: !pet.facingLeft });
    else this.fx.push({ anim, follow: pet, flip: false });
    if (kind === 0 || kind === 3) sfx.play('Game/LevelUp');
  }
  /** The name under a pet: a Label Ring gives it NameTag.img/pet/<its nameTag> instead of the plain tag. */
  drawPetName(ctx, pet, x, y) {
    const N = this.petRing(pet, 'label') && !(this.nameTags instanceof Promise) && this.nameTags?.pet?.[pet.info.nameTag];
    const w = N && this.assets.image(N.w), c = N && this.assets.image(N.c), e = N && this.assets.image(N.e);
    if (!w || !c || !e) { nameTag(ctx, pet.name, x, y + 2, '#fff'); return; }
    ctx.save();
    ctx.font = '12px "Segoe UI", system-ui, sans-serif';
    // the middle piece is tiled (whole pieces, wide enough for the name), not stretched; the name centred on it
    const tw = Math.ceil(ctx.measureText(pet.name).width), mid = Math.max(1, Math.ceil(tw / c.width)) * c.width;
    const x0 = Math.round(x - mid / 2), top = y + 2 + 5;
    ctx.drawImage(w, x0 - (N.w.origin?.[0] ?? w.width), top - (N.w.origin?.[1] ?? 0));
    for (let k = 0; k < mid; k += c.width) ctx.drawImage(c, x0 + k, top - (N.c.origin?.[1] ?? 0));
    ctx.drawImage(e, x0 + mid - (N.e.origin?.[0] ?? 0), top - (N.e.origin?.[1] ?? 0));
    ctx.fillStyle = `#${((N.clr >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(pet.name, x0 + Math.floor((mid - tw) / 2), top - 3);
    ctx.restore();
  }
  /** Its accessory, from Character/PetEquip/<id>.img/<pet id>/<action>/<frame>, over the pet's frame. */
  drawPetEquip(ctx, pet, x, y, o, node) {
    const id = pet.mine ? this.inventory?.equipped?.[PET_SLOTS[pet.slot]?.acc]?.id : this.others.get(pet.owner)?.lookData?.equips?.[[14, 30, 38][pet.slot]];
    if (!id || pet.drawAct() === 'basket') return;
    const m = (this.petEquipArt ??= new Map()), k = `${id}`;
    if (!m.has(k)) { m.set(k, null); this.assets.json(`Character/PetEquip/${pad(id, 8)}.img`).then(async (n) => { if (n) await this.assets.preload(allCanvases(n)); m.set(k, n); }); }
    if (!forPet(m.get(k)?.info, pet.id)) return;
    const fr = frames(m.get(k)?.[pet.id]?.[pet.drawAct()]), f = fr[pet.frame];
    if (!f || !this.assets.ready(f)) return;
    const eo = f.origin || [0, 0];
    ctx.save();
    if (!pet.facingLeft && pet.act !== 'hang') { ctx.translate(x, y); ctx.scale(-1, 1); this.assets.draw(ctx, f, -eo[0], -eo[1]); }
    else this.assets.draw(ctx, f, x - eo[0], y - eo[1]);
    ctx.restore();
  }

  /**
   * Pet looting, every 30ms step: each pet takes the first drop in its reach (25px either side, 50 up, 10 down) that
   * its pouch / magnet lets it, that is its owner's (or anyone's after 15s with Magic Scales), has landed, isn't
   * ignored and wasn't tried in the last 3s. With Wing Boots it also walks toward drops near you.
   */
  petLootStep(dt) {
    if ((this.petLootAcc = (this.petLootAcc || 0) + dt * 1000) < TICK) return;
    this.petLootAcc %= TICK;
    const mine = this.myPets();
    if (!mine.length || this.dead || this.map?.id === NO_LOOT_MAP) { for (const p of mine) p.lootDir = 0; return; }
    const now = performance.now();
    const can = (pet, d, f) => {
      if (d.pickedBy || !d.landed || d.petOk === false) return false;
      if (d.meso ? !f.pickupMeso : (!f.pickupItem && !(f.sweep && f.pickupOthers)) || Number(this.windows.info(d.id)?.pickUpBlock)) return false;
      const me = this.player.id;
      const ours = (f.pickupOthers && now - (d.freeAt ?? d.born ?? 0) > 15000) || !d.dropper || (d.type === 0 && d.owner === me) || (d.type === 1 && d.owner === this.party?.id) || d.type >= 2;
      return ours && now - (d.petTry || -Infinity) >= 3000 && !this.petIgnores(d);
    };
    for (const pet of mine) {
      const f = this.petFlags(pet);
      if (pet.lootPauseAt && now - pet.lootPauseAt >= 500) continue;
      for (const d of this.drops.values()) {
        if (!can(pet, d, f)) continue;
        if (!(d.x >= pet.x - 25 && d.x < pet.x + 25 && d.y >= pet.y - 50 && d.y < pet.y + 10)) continue;
        d.petTry = now;
        this.net.petLoot(pet.sn, Math.round(pet.x), Math.round(pet.y), d.oid, f);
        break;
      }
    }
    // Wing Boots: each drop near you goes to the nearest sweeping pet without one
    const sweepers = mine.filter((p) => this.petFlags(p).sweepForDrop);
    for (const p of sweepers) p.lootDir = 0;
    if (!sweepers.length) return;
    const p = this.player;
    for (const d of this.drops.values()) {
      let best = null;
      for (const pet of sweepers) {
        const f = this.petFlags(pet), reach = f.longRange ? 275 : 125;
        if (pet.lootDir || Math.abs(d.x - p.x) >= reach || !(d.y > pet.y - 50 && d.y < pet.y + 10)) continue;
        if (!can(pet, d, { ...f, sweep: true })) continue;
        if (!best || Math.abs(d.x - pet.x) < Math.abs(d.x - best.x)) best = pet;
      }
      if (best) best.lootDir = d.x <= best.x ? -1 : 1;
    }
  }
  /** The ignore list counts while the lead pet wears an Item Ignore Pendant: anything on any pendant-wearing pet's list. */
  petIgnores(d) {
    const mine = this.myPets();
    if (!mine[0] || mine[0].slot !== 0 || !this.petFlags(mine[0]).ignorePickup) return false;
    const id = d.meso ? MESO_ID : d.id;
    return mine.some((pet) => this.petFlags(pet).ignorePickup && (this.petExcluded?.get(pet.uid) || []).includes(id));
  }

  /**
   * A blow (a monster's, a trap's or an obstacle's) sets the pet's potions off: HP is checked against what the blow will
   * take from it, and a blow that also went elsewhere (Power Guard's reflected share, Meso Guard's share paid in mesos,
   * Magic Guard's share to MP: flag 1, 2 or 4, the first that applies) starts the MP checks. So does any skill that goes
   * off. Once started, MP is checked every frame and on every stat update until an MP potion goes. m: the monster (none
   * for a trap); meso: the share Meso Guard took (already off damage).
   */
  petHitPots(m, damage, from, meso = 0) {
    const now = Date.now(), on = (ids) => ids.find((id) => this.buffs?.some((b) => b.source === id && b.until > now));
    let hp = damage, flag = 0;
    const pg = from === -1 && damage > 0 && on(POWER_GUARDS);
    if (pg) {
      let back = Math.min(Math.trunc((damage * (this.skills.levelData(pg)?.powerGuard || this.skills.levelData(pg)?.x || 0)) / 100), Math.trunc((m.maxHp || Infinity) / 10));
      if (m.src?.info?.boss) back = Math.trunc(back / 2);
      if (back > 0) { hp -= back; flag = 1; }
    }
    if (meso > 0) flag ||= 2;
    const mg = damage > 0 && on(MAGIC_GUARDS);
    if (mg) {
      const mp = Math.min(Math.trunc((damage * (this.skills.levelData(mg)?.magicGuard || this.skills.levelData(mg)?.x || 0)) / 100), this.stats?.mp || 0);
      if (mp > 0) { hp -= mp; flag ||= 4; }
    }
    this.petAutoPot('hp', Math.max(0, hp), flag);
    if (flag) { this.petMpArmed = true; this.petAutoPot('mp'); }
  }
  /**
   * Auto HP / MP Potion Pouch: the lead pet drinks the set potion when HP (MP) is under your alert setting (HP counting
   * the blow just taken). Without one left it says so (and the pet does, its first three times; an HP potion that goes
   * lets it say so again). A pouch potion is a request like the others: none goes while another waits for its answer,
   * and it then holds them back until its own answer (the game server always gives one); it also waits 200ms from the
   * last HP potion, the MP one too. On a map that forbids potions nothing goes.
   */
  petAutoPot(kind, pending = 0, flag = 0) {
    if (kind === 'mp' && !this.petMpArmed) return;
    const lead = this.myPets()[0], s = this.stats;
    if (!lead || lead.slot !== 0 || !this.net || !s) return;
    if (!this.petFlags(lead)[kind === 'hp' ? 'consumeHP' : 'consumeMP']) return;
    if (this.seduceInput()) return;   // not while seduced
    const max = kind === 'hp' ? this.maxHpShown() : this.maxMpShown(), alert = Math.round((settings[`${kind}Alert`] || 0) * 100);
    if (!alert || !max || ((kind === 'hp' ? s.hp - pending : s.mp) * 100) / max >= alert) return;
    const id = this.petPotions?.[kind];
    if (!id) return;
    const slot = Object.entries(this.inventory?.[2] || {}).find(([, it]) => it.id === id)?.[0];
    const said = (this.petPotSaid ??= { hp: 0, mp: 0 });
    if (!slot) {
      if (said[kind] < 3) { said[kind]++; this.petEvent(kind === 'hp' ? 'e_NOHPPotion' : 'e_NOMPPotion'); }
      this.hud.message(`You are lacking the ${kind === 'hp' ? 'HP' : 'MP'} Potion that your pet is supposed to use.`, CHAT_COLOR.error);   // every time
      return;
    }
    if (kind === 'hp') said.hp = 0;   // a potion found lets the pet say so again, whether or not it goes now
    if ((this.map?.info?.fieldLimit || 0) & 0x400 || this.excl?.busy || (kind === 'hp' && s.hp <= 0)) return;
    const t = (this.petPotT ??= { hp: -Infinity, mp: -Infinity }), now = performance.now();
    if (now - t.hp < 200) return;
    t[kind] = now;
    this.net.petAutoPot(lead.sn, Number(slot), id, flag);
    this.excl = { busy: true, at: this.excl?.at ?? -Infinity };   // until the server's answer
    sfx.play(`Item/${pad(id, 8)}/Use`);
    if (kind === 'mp') this.petMpArmed = false;
  }
  /**
   * Whether the lead pet wears the HP (MP) Potion Pouch; null while what it wears is still being read. No lead pet
   * here: false.
   */
  petPouch(kind) {
    const lead = this.myPets()[0];
    if (!lead || lead.slot !== 0) return false;
    const f = this.petFlags(lead);
    return this.petFlagCache?.has(lead.slot) ? !!f[kind === 'hp' ? 'consumeHP' : 'consumeMP'] : null;
  }
  /** The pet's HP (MP) potion is let go: the server is told, and nothing is drunk until another is set. */
  clearPetPotion(kind) {
    if (!this.petPotions?.[kind] || !this.net) return;
    this.net.petPotion(kind === 'hp' ? 1 : 2, 0);
    this.petPotions[kind] = null;
  }
  /**
   * Set the potion a pet drinks (dropped on PET HP / PET MP): the lead pet needs the pouch, the potion must restore it;
   * the potion already set does nothing.
   */
  async setPetPotion(kind, id) {
    const lead = this.myPets()[0];
    if (!lead || !this.petFlags(lead)[kind === 'hp' ? 'consumeHP' : 'consumeMP']) return false;
    const spec = await itemSpec(this.assets, id);
    const ok = kind === 'hp' ? Number(spec?.hp) || Number(spec?.hpR) : Number(spec?.mp) || Number(spec?.mpR);
    if (!ok) { this.windows.notice(`Only usable on Auto ${kind === 'hp' ? 'HP' : 'MP'} Potion Pouch.`); return false; }
    if (this.petPotions?.[kind] === id) return false;
    this.net.petPotion(kind === 'hp' ? 1 : 2, id);
    (this.petPotions ??= {})[kind] = id;
    this.hud.message(`Your pet will consume the Potion once when your ${kind === 'hp' ? 'HP' : 'MP'} goes below ${kind === 'hp' ? 'HP' : 'MP'} alert setting.`, CHAT_COLORS.notice);
    return true;
  }
  /** Standing about for 10 minutes (then every 2), your pets remark on it. */
  petRestCheck(dt) {
    const p = this.player, m = this.map?.id || 0, still = this.restAt && Math.abs(p.x - this.restAt.x) < 1 && Math.abs(p.y - this.restAt.y) < 1;
    if (!still) { this.restAt = { x: p.x, y: p.y }; this.restMs = 0; this.restNext = 600000; return; }
    if ((this.restMs += dt * 1000) < this.restNext) return;
    this.restNext += 120000;
    if (m < 910000000 || m > 910000022) this.petEvent('e_rest');
  }
  /** Change a pet's ignore list (at most 10, mesos as 2147483647) and tell the server. */
  setPetExcluded(pet, ids) {
    const list = [...new Set(ids)].slice(0, 10);
    (this.petExcluded ??= new Map()).set(pet.uid, list);
    this.net?.petExcludeItems(pet.sn, list);
  }

  /**
   * Entering the game with a fresh character (level 1, no EXP) opens the Maple Administrator's key guide, a
   * dialog the client makes itself: nothing is sent when it closes.
   */
  basicGuide() {
    if (this.stats?.level !== 1 || this.stats?.exp !== 0) return;
    localTalk(this.windows, 9010000, '#eBasic Configuration for MapleStory#n\r\n\r\n#fUI/UIWindow.img/UtilDlgEx/notice#', ['OK', 'End Chat']);
  }

  /**
   * SPAWN_GUIDE: any guide goes at once (no die animation); on, a new one appears on you: 10001013 for the Cygnus jobs,
   * else 20001013. It is made again on every map until the server takes it away.
   */
  spawnGuide(on) {
    this.guide = null; this.guideSkill = 0;
    if (!on || !this.player) return;
    this.guideSkill = Math.floor((this.stats?.job || 0) / 1000) === 1 ? 10001013 : 20001013;
    this.guide = new Guide(this, this.guideSkill);
  }

  /** Level 2: the skill window opens with its guide balloons, unless it is already open (Evan's skill window aside). */
  async skillGuide() {
    const job = this.stats?.job ?? 0;
    if (Math.floor(job / 100) === 22 || job === 2001) return;
    if (this.windows.order.includes(this.windows.wins.skill)) return;
    this.loginUi ??= await this.assets.json('UI/Login.img');
    const B = this.loginUi?.WorldNotice?.Balloon;
    if (B) await this.assets.preload(Object.values(B).filter((n) => n?._canvas));
    const w = this.windows.open('skill');
    if (w) w.guide = true;
  }

  /** The first job advancement: the Stat window opens with its guide balloons for the new job. */
  async statGuide(job) {
    this.loginUi ??= await this.assets.json('UI/Login.img');
    const B = this.loginUi?.WorldNotice?.Balloon;
    if (B) await this.assets.preload(Object.values(B).filter((n) => n?._canvas));
    const w = this.windows.open('stat');
    w?.showGuide?.(job);
  }

  petSlots(i) { return PET_SLOTS[i] || PET_SLOTS[0]; }
  /**
   * Double-click pet equipment: it goes on the lead pet; with two or more out, on one of the pets it can go on (an
   * accessory made for it, an ability item, the Label / Quote Ring), picked in the pet dialog when there are several.
   * The potion pouches are shared.
   */
  async equipPet(slot, it) {
    const id = it.id, pets = this.petsOf(this.player.id);
    const made = madeTool(id) ? await itemInfo(this.assets, id) : null;
    let dst = equipSlotFor(id, 0, made);
    if (!dst) return;
    if (pets[1] && !SHARED_PET_SLOTS.includes(dst)) {
      const cat = Math.floor(id / 10000), ks = [], info = await itemInfo(this.assets, id);
      for (let k = 0; k < 3; k++) if (pets[k] && ((await this.petWears(id, pets[k])) || ((cat === 181 || id === 1822000 || id === 1832000) && forPet(info, pets[k].id)))) ks.push(k);
      if (!ks.length) { if (info?.forPets) this.windows.notice(PET_CANT_WEAR); return; }
      let k = ks[0];
      if (ks.length > 1) {
        const i = await this.windows.selectPet('Please select the pet you would like to put the pet equipment on.', ks.map((k) => {
          const p = pets[k], own = this.petItem(p)?.pet;
          return { name: p.name, level: own?.level ?? this.petLevel(p), closeness: own?.closeness ?? 0, stand: p.data?.stand0 };
        }));
        if (i == null) return;
        k = ks[i];
      }
      dst = equipSlotFor(id, k, made);
    }
    this.equipChecked(slot, it, dst);
  }
  /** Pet equipment dropped on a cell of the Equip window's pet panel: it only goes into the cell it belongs in, for the pet shown. */
  equipPetCell(slot, it, cell, pet) {
    if (!this.handsFree()) return;
    if (madeTool(it.id)) itemInfo(this.assets, it.id).then((info) => { if (equipSlotFor(it.id, pet, info) === cell) this.equipChecked(slot, it, cell); });
    else if (equipSlotFor(it.id, pet) === cell) this.equipChecked(slot, it, cell);
  }
  /** Whether an accessory (1802000-1802099) is made for a pet: its Character/PetEquip img has a node for one with the same id % 1000. */
  async petWears(id, pet) {
    if (!pet || Math.floor(id / 10000) !== 180 || id % 1000 >= 100 || Math.floor(pet.id / 10000) !== 500) return false;
    const art = await this.assets.json(`Character/PetEquip/${pad(id, 8)}.img`);
    return forPet(art?.info, pet.id) && Object.keys(art || {}).some((k) => Math.floor(k / 10000) === 500 && k % 1000 === pet.id % 1000);
  }
  /**
   * What stops pet equipment going into pet slot `dst`, or null: the accessory must be made for that pet, the rings
   * need its name tag / balloon, the pouch, magnet and Item Ignore Pendant need it out. Wing Boots, Binocular and
   * Magic Scales need no pet; going on one that is out, they pause its looting.
   */
  async petSlotRefusal(id, dst) {
    const k = PET_SLOTS.findIndex((s) => Object.values(s).includes(dst));
    if (k < 0 && !SHARED_PET_SLOTS.includes(dst)) return null;
    const S = PET_SLOTS[k], pet = this.petsOf(this.player.id)[Math.max(k, 0)];   // (the potion pouches are the lead pet's)
    if (pet && dst !== S?.acc && !forPet(await itemInfo(this.assets, id), pet.id)) return PET_CANT_WEAR;
    if (k < 0) return null;
    const none = 'You do not currently have a pet that is alive.', cant = PET_CANT_WEAR;
    if (dst === S.acc) return (await this.petWears(id, pet)) ? null : cant;
    if (dst === S.label || dst === S.quote) return !pet ? none : Number(pet.info[dst === S.label ? 'nameTag' : 'chatBalloon']) ? null : cant;
    if (dst === S.boots || dst === S.binocular || dst === S.scales) { if (pet) pet.lootPauseAt = performance.now(); return null; }
    return pet ? null : none;
  }

  /**
   * A summon's blow on monster m, as the client works it out: a physical one misses by your accuracy (x 0.7-1.3
   * against its avoid), else (main stat x 0.7-1.0 x 2.5 + second stat) x the skill's pad% - DEX and STR, the Dawn
   * Warrior's and Thunder Breaker's STR and DEX, the Wind Archer's DEX and STR, the Night Walker's LUK and DEX; a magic
   * one (Elquines, Ifrit, Summon Dragon, Bahamut, Flame) misses by your magic accuracy (x 0.5-1.2), else (3.3 x a roll
   * of magic x mastery to magic + INT / 2 + (0.058 x magic)^2) x its mad%, mastery being (the skill's x 5 + 10) x 0.9%.
   * A guard stops either, immunity lets 1 through; then the monster's element and Bullseye. A monster with a fixed
   * damage takes that instead; one hurt only by plain attacks, or only by other skills, takes nothing.
   */
  summonDamage(sm, m) {
    const info = m.src?.info || {}, sb = this.skills, ld = sb.levelData(sm.skill, sm.level) || {}, magic = MAGIC_SUMMONS.has(sm.skill);
    const over = Math.max(0, (info.level || 0) - (this.stats?.level || 1)), num = (v) => Number(v) || 0, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const rand = (a, b) => { const lo = Math.min(a, b), hi = Math.max(a, b); return lo + Math.random() * (hi - lo); };
    let d;
    if (!magic) {
      if (this.accuracyMiss(info, over, m) || guarded(m)) d = 0;
      else if (immuneTo(m, WEAPON_IMMUNE)) d = 1;
      else {
        const job = this.stats?.job || 0, cyg = Math.floor(job / 1000) === 1 ? Math.floor((job % 1000) / 100) : 0;
        const [main, second] = cyg === 1 || cyg === 5 ? ['str', 'dex'] : cyg === 3 ? ['dex', 'str'] : cyg === 4 ? ['luk', 'dex'] : ['dex', 'str'];
        d = this.summonElement((this.totalStat(main) * (0.7 + Math.random() * 0.3) * 2.5 + this.totalStat(second)) * num(ld.pad) * 0.01, sm.skill, m);
      }
    } else {
      const INT = this.totalStat('int'), LUK = this.totalStat('luk'), acc = ((Math.floor(INT / 10) + Math.floor(LUK / 10)) * 5 * 100) / (over * 10 + 255);
      if (rand(acc * 0.5, acc * 1.2) < clamp(info.eva || 0, 0, 999) || guarded(m)) d = 0;
      else if (immuneTo(m, MAGIC_IMMUNE)) d = 1;
      else {
        const now = Date.now(), buff = Math.max(0, ...(this.buffs || []).filter((b) => b.matk && b.until > now).map((b) => b.matk));
        const soul = sb.level(DRAGON_SOUL) ? num(sb.levelData(DRAGON_SOUL)?.mad) : 0;
        const MAD = clamp(clamp(INT + this.equipStat('matk') + soul, 0, 1999) + buff, 0, 1999), k = (num(ld.mastery) * 5 + 10) * 0.009;
        d = this.summonElement((rand(MAD * k, MAD) * 3.3 + INT * 0.5 + (MAD * 0.058) ** 2) * num(ld.mad) * 0.01, sm.skill, m);
      }
    }
    if (d > 1 && m === this.beaconMob && sb.level(BULLSEYE)) d *= (num(sb.levelData(BULLSEYE)?.x) + 100) * 0.01;
    d = Math.trunc(d);
    if (d > 0 && num(info.fixedDamage) > 0) d = num(info.fixedDamage);
    if (!skillHurts(m, sm.skill)) d = 0;
    return d;
  }
  /** A summon's damage against m's element: its skill's element (weak x1.5, strong x0.5, immune x0). */
  summonElement(d, skillId, m) {
    const elem = String(this.skills.node(skillId)?.elemAttr || 'p').toUpperCase();
    const a = Number(new RegExp(`${elem}(\\d)`).exec(m.src?.info?.elemAttr || '')?.[1]) || 0;
    return a === 1 ? 0 : a === 2 ? d * 0.5 : a === 3 ? Math.min(Math.max(d, d * 1.5), 199999) : d;
  }

  /**
   * Phoenix and Frostprey: their `tile` laid over the attack's box (its range on the side it faces, 100px deeper)
   * from 200ms after the attack's delay, as the client lays it after each of their attacks.
   */
  summonTiles(sm, info, left, after) {
    const r = info?.range;
    if ((sm.skill !== 3121006 && sm.skill !== 3221005) || !r?.lt || !r?.rb) return;
    const sx = Math.trunc(sm.x), sy = Math.trunc(sm.y);
    const box = left ? { left: sx + r.lt[0], right: sx + r.rb[0] } : { left: sx - r.rb[0], right: sx - r.lt[0] };
    this.skills?.ensure(sm.skill).then((n) => this.scatterTiles(n, { ...box, top: sy + r.lt[1], bottom: sy + r.rb[1] + 100 }, after + 200));
  }
  /**
   * A summon's blow landing: the monster flinches, the numbers show and the summon skill's own `hit` plays on it, as a
   * player's attack's does (the art under the summon's pose is never used). Phoenix, Frostprey and Gaviota: hit/0 on
   * the first monster of the attack (`index` 0), hit/1 on the rest.
   */
  async summonHit(sm, mob, dmgs, mine, which = 'attack1', index = 0) {
    if (mine) {
      if (--mob.pendingHits <= 0 && !mob.queuedKill) this.releaseDrops(mob);
      const kill = mob.pendingHits <= 0 && mob.queuedKill, last = lineDelay(0, dmgs.length - 1);
      this.linesLanded(mob, last);
      mob.hit(dmgs.reduce((a, b) => a + b, 0), sm.x > mob.x);
      this.damageNumbers(mob, dmgs, true);
      if (kill) this.after(last, () => { if (mob.queuedKill) this.finishKill(mob); });
    } else { mob.hit(dmgs.reduce((a, b) => a + b, 0), sm.x > mob.x); this.damageNumbers(mob, dmgs, false, 0, [], 0, 1, this.others.get(sm.owner)); }
    dmgs.forEach((d, line) => this.hitSound(sm.skill, mob, d, line));
    await this.playHitEffect(sm.skill, mob, sm, dmgs, FIRST_OTHER_HIT.has(sm.skill) ? (index ? 1 : 0) : null, 0, null, 'art');
  }
  /** SUMMON_SKILL: another player's summon plays a pose (0 stand ... 6-11 skill1-skill6, 12 hit, 13 die, 14 say), facing by bit 7. */
  summonPose(owner, oid, action) {
    const POSES = ['stand', 'move', 'fly', 'summoned', 'attack1', 'attack2', 'skill1', 'skill2', 'skill3', 'skill4', 'skill5', 'skill6', 'hit', 'die', 'say'];
    for (const sm of this.summons.values()) {
      if (sm.oid !== oid || sm.owner !== owner) continue;
      sm.facingRight = !(action & 0x80);
      const pose = POSES[action & 0x7f];
      if (pose) sm.play(pose);
    }
  }
}
