/**
 * Your items: the inventory, equipping, scrolls, using and dropping items, sorting, and ammunition.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { Anim } from '../world/anim.js';
import { equipPath } from '../characters/character.js';
import { itemSpec, itemReward, itemInfo, invType, isScroll, scrollFits } from '../data/data.js';
import { localTalk } from '../ui/npc/dialogs.js';
import { NO_AMMO_SHOTS } from '../combat/skills.js';
import { madeTakes } from '../combat/made-skills.js';
import { pad } from '../data/assets.js';
import { sfx } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { permanent } from '../ui/trade/itemguard.js';
import { BookWin } from '../ui/npc/book.js';
import { ProposalWaitWin } from '../ui/social/wedding.js';
import { NewYearCardViewWin } from '../ui/social/newyear.js';
import { RaiseWin, IncubatorWin, TreasureBoxWin } from '../ui/player/etc-items.js';
import { PET_WEAR_PARTS, SOUL_ARROWS, CAPSULES, NO_PARTNER, CHAT_COLORS, WEDDING_RINGS } from '../game/shared.js';
import { PET_SLOTS, equipSlotFor } from '../game/game.js';

/** What a made passive's data calls the stats equipment adds to. */
const MADE_STATS = { wdef: 'pdd', mdef: 'mdd', matk: 'mad', acc: 'acc', avoid: 'eva', speed: 'speed', jump: 'jump' };

const isPetFood = (id) => Math.floor(id / 10000) === 212;
const isPetEquip = (id) => { const c = Math.floor(id / 10000); return c === 180 || c === 181 || c === 182 || c === 183; };
/** Wedding rings, the reservation receipts, the Parent's Blessing, the Officiator's Permission and the Admin's Candle: never dropped. */
const NO_DROP_WEDDING = new Set([1112803, 1112806, 1112807, 1112809, 4031481, 4031376, 4031480, 4031375, 4031373, 4031374, 3994085]);
/** Use types (id / 10000) used with a plain USE_ITEM: potions, food, elixirs, cures, morph potions, cards... */
const PLAIN_USE = new Set([200, 201, 202, 205, 221, 236, 238, 245]);
/** Use types with a request of their own (catch items, Solomon's writs, the Use-tab teleport rock, scripted items...). */
const USE_ROUTED = new Set([227, 232, 237, 243]);

export class GameInventory {

  // ------------------------------------------------------------------ rings, invitations and New Year cards
  /** Free slots in an inventory tab. */
  freeSlots(t) {
    const inv = this.inventory?.[t] || {}, limit = this.inventory?.limits?.[t] || 24;
    let n = 0; for (let s = 1; s <= limit; s++) if (!inv[s]) n++;
    return n;
  }
  /** An engagement ring box: a free Etc slot, a male account, no engagement or marriage yet; then the partner's name. */
  async useRingBox(slot, id) {
    if (this.freeSlots(4) < 1) { this.windows.notice('Your ETC slot is full.\r\nPlease remove some items.'); return; }
    if (this.accountGender) return;
    const m = this.rings?.marriage;
    if (m) { this.windows.notice(m.status === 3 ? 'You are already married.' : 'You are already engaged.'); return; }
    if (this.tradeOpen()) return;
    const name = (await this.windows.askText("Please enter your partner's name.", '', { max: 12, minLen: 4 }))?.trim();
    if (!name) return;
    this.net.propose(name, id);
    this.showSingle(new ProposalWaitWin(this.windows));
  }
  /** The Etc tab's own items; whether it was one. */
  useEtcItem(slot, it) {
    const id = it.id, type = Math.floor(id / 10000);
    if (id === 4031377 || id === 4031395) { if (this.canExclusive(200)) this.inviteGuest(Number(slot)); return true; }
    if (id === 4031406 || id === 4031407) {
      if (!this.canExclusive(200)) return true;
      if ((this.map?.info?.fieldLimit || 0) & 0x2000) this.hud.message("You can't use it here in this map.", CHAT_COLOR.error);
      else this.net.openInvitation(Number(slot), id);
      return true;
    }
    if (type === 408) { if (this.canExclusive(500)) this.createGame(it.id); return true; }
    if (Math.floor(id / 1000) === 4220) { this.openRaise(id); return true; }
    if (type === 428) { this.useTreasureBox(Number(slot), id); return true; }
    if (type === 417) {
      if (!this.canExclusive(200)) return true;
      if (this.tradeOpen()) { this.hud.message('Not available', CHAT_COLOR.error); return true; }
      const inc = Object.entries(this.inventory?.[5] || {}).sort((a, b) => a[0] - b[0]).find(([, x]) => x.id === 5060002);
      if (!inc) { this.windows.notice('To hatch Pigmy Egg, you need to\r\npurchase the incubator from the Cash Shop.'); return true; }
      this.showSingle(new IncubatorWin(this.windows, Number(inc[0]), 5060002, { tab: 4, slot: Number(slot), id }));
      return true;
    }
    if (type === 429) { if (this.morphed()) this.transformRefusal(); else this.useItemEffect(id); return true; }
    if (type === 430) {
      if (this.canExclusive(200) && !this.tradeOpen()) {
        const cardId = parseInt(it.owner, 10) || 0;
        this.showSingle(new NewYearCardViewWin(this.windows, (this.newYearCards || []).find((c) => c.id === cardId)));
      }
      return true;
    }
    return false;
  }
  /** A flowerpot's window (only those with a quest and a picture set), where it was last left. */
  async openRaise(id) {
    if (this.windows.order.some((w) => w instanceof RaiseWin && w.itemId === id)) return;
    const info = await itemInfo(this.assets, id);
    if (!Number(info?.questId) || !info.uiData || (Number(info.exp) && !Number(info.grade))) return;
    const at = (this.raisePos ??= {})[id] || [0, 150];
    const w = new RaiseWin(this.windows, id, info, ...at);
    await this.assets.preload(w.frames());
    this.windows.show(w, null);
    const rec = this.quests?.started?.[info.questId];
    if (rec !== undefined) w.setValue(parseInt(String(rec).split(':')[0], 10) || 0);
  }
  /** A map change takes the flowerpot windows down and puts them back up where they were (with any the Cash Shop took down). */
  cycleRaise() {
    if (!this.windows) return;   // (the offline map viewer has no windows)
    const ids = this.windows.order.filter((w) => w instanceof RaiseWin).map((w) => w.itemId);
    for (const id of ids) this.closeRaise(id);
    ids.push(...(this.raiseKept || []).filter((id) => !ids.includes(id))); this.raiseKept = null;
    for (const id of ids) this.openRaise(id);
  }
  closeRaise(id) {
    for (const w of this.windows.order.filter((o) => o instanceof RaiseWin && o.itemId === id)) { (this.raisePos ??= {})[id] = [w.x, w.y]; this.windows.close(w); }
  }
  /** A Gold / Silver box: with the Gold Master Key its window asks; without, it says so; OK sends. */
  async useTreasureBox(slot, id) {
    const key = Object.values(this.inventory?.[5] || {}).some((x) => x.id === 5490000);
    if (await this.openStep(TreasureBoxWin, key ? 0 : 2, id === 4280000 || id === 4280002)) this.net.useTreasureBox(slot, id);
  }
  /** INCUBATOR_RESULT: what hatched, in the chat log and from Pigmi and Etran. */
  async onIncubated(id, count) {
    if (id < 1) { this.windows.notice('Your inventory is full.\r\nPlease try again later.'); return; }
    const tab = ['', 'Eqp', 'Use', 'Setup', 'Etc', 'Cash'][invType(id)] || '', name = this.windows.itemName(id) || '';
    this.hud.message(count < 2 ? `You have gained an item in the ${tab} tab (${name})` : `You have gained items in the ${tab} tab (${name} ${count})`, CHAT_COLOR.result);
    localTalk(this.windows, 9050008, `An item is found inside the Pigmy Egg.#w\r\n\r\n#fUI/UIWindow.img/QuestIcon/4/0#\r\n#v${id}:# #t${id}:# ${count}\r\n\r\n`, ['OK']);
  }

  /**
   * An item on a key: only these kinds, silently, once nothing is waiting (200ms apart): reward boxes, the Maplemas
   * Party Potion, the plain Use types, pet food, mount food, catch items, the 2109xxx summoning sacks and 2100067,
   * chairs, cash pet food and morphs. The first stack of it that isn't sealed is used.
   */
  async useItemById(id) {
    if (this.hidden() || this.dead || !this.canExclusive(200) || this.seduceInput()) return;
    const type = Math.floor(id / 10000);
    const bag = Math.floor(id / 1000) === 2109 || id === 2100067;
    if (!PLAIN_USE.has(type) && ![212, 524, 301, 530, 226, 227].includes(type) && !bag) return;
    const t = type === 301 ? 3 : type === 524 || type === 530 ? 5 : 2;
    const entry = Object.entries(this.inventory?.[t] || {}).sort((a, b) => a[0] - b[0]).find(([, it]) => it.id === id && !(it.flag & 1));
    if (!entry) return;
    const slot = Number(entry[0]);
    if (await itemReward(this.assets, id)) this.useItemReward(slot, id);
    else if (type === 221 && Math.floor((id % 10000) / 1000) === 2) this.openTransform(slot, id);
    else if (PLAIN_USE.has(type)) this.usePlainItem(slot, id);
    else if (type === 212) this.feedPet(slot, id);
    else if (type === 226) this.useMountFood(slot, id);
    else if (type === 524) this.useCashPetFood(slot, id);
    else if (type === 530) { if (this.cashFree()) this.useMorphItem(slot, id); }
    else if (type === 301) this.sitChair(id);
    else if (type === 227) this.useCatchItem(slot, id);
    else if (bag) this.useSummonBag(slot, id);
  }

  weaponId() { return this.inventory?.equipped[-11]?.id || 0; }
  weaponOf(who) { return who === this.player ? this.weaponId() : who?.look?.weaponId?.() || 0; }
  /** What your worn equipment adds to a stat; the second and third pets' accessory, label and quote slots don't count. */
  equipStat(key) {
    return this.wornStat(key) + (MADE_STATS[key] ? this.madePassive(MADE_STATS[key]) : 0);
  }
  wornStat(key) {
    let v = 0;
    for (const [slot, it] of Object.entries(this.inventory?.equipped || {})) if (!PET_WEAR_PARTS.includes(-slot % 100)) v += it[key] || 0;
    return v;
  }

  itemCount(id) {
    const t = invType(id);
    let n = 0;
    for (const it of Object.values(this.inventory?.[t] || {})) if (it.id === id) n += it.quantity ?? 1;
    return n;
  }

  onInventory(ops) {
    const inv = this.inventory;
    let lookChanged = false;
    const box = (t, pos) => (pos < 0 ? inv.equipped : inv[t]);
    // counts before the change, for the quest progress lines
    const was = new Map();
    for (const op of ops) for (const id of [op.item?.id, box(op.inv, op.pos)?.[op.pos]?.id]) if (id && !was.has(id)) was.set(id, this.itemCount(id));
    // where each item an op touched now sits, for the new-item mark (a move only for the marked item)
    const touched = [];
    for (const op of ops) {
      if (op.pos <= 0) continue;
      const id = op.mode === 0 ? op.item?.id : box(op.inv, op.pos)?.[op.pos]?.id;
      if (!id) continue;
      if (op.mode === 0 || op.mode === 1 || op.mode === 3) touched.push([id, op.pos]);
      else if (op.mode === 2 && this.newItem?.id === id && this.newItem.pos === op.pos) touched.push([id, op.to]);
    }
    for (const op of ops) {
      if (op.mode === 0) {
        const old = box(op.inv, op.pos)[op.pos];
        box(op.inv, op.pos)[op.pos] = { ...op.item, pos: op.pos };
        // a pet's item refreshed: how its closeness changed
        const d = old?.pet && op.item.pet && old.cashId === op.item.cashId ? op.item.pet.closeness - old.pet.closeness : 0;
        if (d > 0) this.hud.message(`The closeness increased (+${d})`, CHAT_COLORS.notice);
        else if (d < 0) this.hud.message(`The closeness decreased (${d})`, CHAT_COLORS.notice);
      }
      else if (op.mode === 1) { const it = box(op.inv, op.pos)[op.pos]; if (it) it.quantity = op.quantity; }
      else if (op.mode === 2) {
        const from = box(op.inv, op.pos), to = box(op.inv, op.to);
        const a = from[op.pos], b = to[op.to];
        if (b) from[op.pos] = b; else delete from[op.pos];
        if (a) to[op.to] = a; else delete to[op.to];
        if (op.pos < 0 || op.to < 0) lookChanged = true;
      } else if (op.mode === 3) {
        const gone = box(op.inv, op.pos)[op.pos], chair = this.player.seat?.item;
        // the last chair you sit on taken away: you ask to stand up
        if (chair && gone?.id === chair && Object.values(inv[op.inv] || {}).filter((it) => it?.id === chair).length === 1) this.askStandUp(0);
        delete box(op.inv, op.pos)[op.pos];
        if (op.pos < 0) lookChanged = true;
      }
    }
    if (lookChanged || this.ownMapLook() !== (this.mapDress ?? null)) this.rebuildLook();   // (a map's look can hang on what you carry)
    for (const [id, pos] of touched) {
      const now = this.itemCount(id), before = was.get(id) ?? now, mark = this.newItem;
      if (now > before) this.newItem = { id, pos };
      else if (now < before) { if (mark?.id === id && mark.pos === pos) this.newItem = null; }
      else if (mark?.id === id && mark.pos !== pos) this.newItem = pos < 0 ? null : { id, pos };
    }
    this.petFlagCache = null;
    for (const p of this.myPets()) p.lootPauseAt = 0;
    this.hud.renderInventory();
    this.questWin?.render();
    for (const [id, n] of was) this.questItemLines(id, n);
    for (const id of was.keys()) this.questAlert?.itemChanged(id, false);
    for (const op of ops) if (op.pos < 0 || op.to < 0) for (const id of [op.item?.id, box(op.inv, op.to ?? op.pos)?.[op.to ?? op.pos]?.id]) if (id) this.questAlert?.itemChanged(id, true);
  }

  useInventoryItem(tab, slot, it) {
    if (this.dead) { this.windows.notice("You can't do it once you're dead."); return; }
    if (tab === 5 && it.id === 5170000) { this.useNameTag(slot, it.id); return; }                  // Pet Name Tag
    if (tab === 5 && it.id === 5180000) { if (this.cashGate()) this.net.waterOfLife(); return; }   // Water of Life: the fairy does the rest
    if (tab === 5 && Math.floor(it.id / 10000) === 524) { this.useCashPetFood(slot, it.id); return; }
    if (tab === 5 && this.useCashTabItem(slot, it.id)) return;
    if (tab === 5 && it.id === 5060002) {
      if (this.tradeOpen()) this.hud.message('Not available', CHAT_COLOR.error); else this.showSingle(new IncubatorWin(this.windows, Number(slot), it.id));
      return;
    }
    if (tab === 5 && Math.floor(it.id / 10000) === 512) { this.useWeather(slot, it.id); return; }
    if (tab === 5 && it.id === 5050000) { this.useApReset(slot, it.id); return; }
    if (tab === 5 && (it.id === 5060001 || Math.floor(it.id / 1000) === 5061)) { this.useItemGuard(slot, it.id); return; }
    if (tab === 5 && it.id > 5050000 && it.id <= 5050004) { this.useSpReset(slot, it.id); return; }
    if (tab === 5 && Math.floor(it.id / 10000) === 545 && Math.floor(it.id / 1000) !== 5451) { this.useMiuMiu(slot, it.id); return; }
    if (tab === 5 && it.pet) { this.summonPet(slot, it); return; }        // summon / send the pet home
    if (tab === 5 && Math.floor(it.id / 10000) === 514) { this.openShop(it.id); return; }      // a Shop Permit
    if (tab === 5 && Math.floor(it.id / 10000) === 503) { this.openMerchant(it.id); return; }   // a Hired Merchant
    if (tab === 5 && (Math.floor(it.id / 10000) === 507 || Math.floor(it.id / 10000) === 539)) { this.openMegaphone(slot, it.id); return; }
    if (tab === 5 && Math.floor(it.id / 10000) === 504) { this.openRock(slot, it.id); return; }          // a Teleport Rock
    if (tab === 5 && Math.floor(it.id / 10000) === 537) { this.openChalkboard(slot, it.id); return; }    // a Chalkboard
    if (tab === 5 && Math.floor(it.id / 10000) === 516) { this.useFaceItem(it.id); return; }             // a facial expression
    if (tab === 5 && Math.floor(it.id / 10000) === 501) { this.useItemEffect(it.id); return; }           // a character effect
    if (tab === 3 && Math.floor(it.id / 10000) === 301) { this.sitChair(it.id); return; }        // a chair
    if (tab === 4 && Math.floor(it.id / 10000) === 416) { this.openBook(it.id); return; }        // a book (the Beginner's Guide)
    if (tab === 4 && this.useEtcItem(slot, it)) return;
    if (tab === 2 && isPetFood(it.id)) { this.feedPet(slot, it.id); return; }
    if (tab === 2) { this.useConsume(slot, it.id); return; }
    else if (tab === 1) {
      if (!this.handsFree()) return;
      if (isPetEquip(it.id)) { this.equipPet(slot, it); return; }
      const dst = this.equipDest(it.id, it.cash);
      if (!dst) return;
      this.equipChecked(slot, it, dst);
    }
  }

  /** A book item's pages (Item/Etc/0416.img/<id>/book) in UIWindow.img/Book; the client opens it by itself. */
  async openBook(id) {
    const items = await this.assets.json(`Item/Etc/${pad(Math.floor(id / 10000), 4)}.img`);
    const book = items?.[pad(id, 8)]?.book;
    if (!book) return;
    const old = this.windows.order.find((w) => w instanceof BookWin);
    if (old) this.windows.close(old);
    const win = new BookWin(this.windows, Object.values(book));
    await this.windows.assets.preload(win.frames());
    this.windows.show(win, 'UI/MenuUp');
  }
  /**
   * Your level, stats and fame as an equip's requirements see them: your own stats plus the bonuses of what you would
   * still be wearing once it is on (not its own, nor those of what it takes off: the piece in its slot, a top and
   * bottom for an overall, a shield for a two-handed weapon...).
   */
  equipStats(id) {
    const s = this.stats || {}, worn = this.inventory?.equipped || {}, dst = this.equipDest(id), cat = Math.floor(id / 10000);
    const off = new Set([dst]);
    if (cat === 105) off.add(-6);
    if (cat === 106 && Math.floor((worn[-5]?.id || 0) / 10000) === 105) off.add(-5);
    if (cat >= 140 && cat < 150) off.add(-10);
    const weapon = Math.floor((worn[-11]?.id || 0) / 10000);
    if (cat === 109 && weapon >= 140 && weapon < 150) off.add(-11);
    const out = { level: s.level || 0, str: s.str || 0, dex: s.dex || 0, int: s.int || 0, luk: s.luk || 0, fame: s.fame || 0 };
    for (const [slot, it] of Object.entries(worn)) {
      // what a pet wears adds nothing
      if (off.has(Number(slot)) || Number(slot) <= -114) continue;
      for (const k of ['str', 'dex', 'int', 'luk']) out[k] += it[k] || 0;
    }
    return out;
  }
  /** The slot an equip goes to: a cash one (info/cash) covers the regular slot from its cash slot, 100 below. */
  /** A ring put on a ring slot of your choice (dragged onto its cell): the cash slot over it for a cash ring. */
  async equipRing(slot, it, cell) {
    if (!this.handsFree()) return;
    if (this.forcedRefusal('equipment')) return;
    if (await this.itemGone(it.id)) { this.windows.notice('This item cannot be equipped.'); return; }
    const cash = it.cash || !!this.windows?.info(it.id)?.cash, dst = cash ? cell - 100 : cell, clash = this.ringClash(it.id, dst, true);
    if (clash) { this.windows.notice(clash); return; }
    if (!this.canEquip(it.id)) { this.windows.notice('Your stats are too low to equip this item.'); return; }
    this.itemMove(1, slot, dst, 1);
  }
  /** ITEM_MOVE: one request at a time (500ms apart, alive), then the lock until the inventory answers. */
  itemMove(tab, from, to, qty) {
    if (!this.canExclusive(500)) return false;
    this.net?.moveItem(tab, from, to, qty);
    this.lockExclusive();
    return true;
  }
  /** An item dragged to another slot of its tab: not out of breath nor dead (said), then ITEM_MOVE with the whole stack (-1). */
  moveSlot(tab, from, to) {
    if (!this.handsFree()) return;
    this.itemMove(tab, from, to, -1);
  }
  /**
   * Putting on an equip from the inventory (double-click / drop), in this order: one of each Unique Equipped Item,
   * one couple / friendship / wedding ring, a cash weapon needs a weapon it has art for (and a weapon must suit the
   * cash weapon worn), a cash shield needs a shield, pet equipment needs its pet (petSlotRefusal), the requirements, a
   * cash taming mob / saddle needs a real one, and an item that can't be traded once worn asks first.
   */
  /** An item the game has no data for (a custom item taken back out of the game): it can only be dropped. */
  async itemGone(id) { return !(await itemInfo(this.assets, id)); }
  async equipChecked(slot, it, dst) {
    if (this.forcedRefusal('equipment')) return;
    if (await this.itemGone(it.id)) { this.windows.notice('This item cannot be equipped.'); return; }
    const id = it.id, cat = Math.floor(id / 10000), worn = this.inventory?.equipped || {}, info = this.windows?.info(id) || {};
    const refuse = (t) => { this.windows.notice(t); };
    if (Number(info.onlyEquip) && Object.values(worn).some((w) => w?.id === id)) return refuse('You can only be equipped with 1 Unique Equipped Item.');
    const clash = this.ringClash(id, dst);
    if (clash) return refuse(clash);
    const fits = async (cashWeapon, weapon) => !!(await this.assets.json(equipPath(cashWeapon)))?.[Math.floor(weapon / 10000) % 100];
    if (cat === 170) {
      if (!worn[-11]) return refuse('You need to equip yourself with an item\nto use it.');
      if (!(await fits(id, worn[-11].id))) return refuse("This item is not available with the weapon\nyou're currenly using.");
    } else if (dst === -11 && worn[-111] && !(await fits(worn[-111].id, id))) {
      return refuse("You may not use the item with the\ncash item you're currently equipped with.\nPlease unequip that item and try again.");
    }
    if (dst === -110 && !worn[-10]) return refuse('You are able to use this only\nwhen you are wearing a shield.');
    const petMsg = await this.petSlotRefusal(id, dst);
    if (petMsg) return refuse(petMsg);
    // an accessory is checked against the level of the pet it goes on
    const acc = cat === 180 && id !== 1802100, ai = PET_SLOTS.findIndex((s) => s.acc === dst), accPet = ai >= 0 ? this.petsOf(this.player.id)[ai] : null;
    const wears = acc && (await this.petWears(id, accPet));
    if ((acc && !wears) || !this.canEquip(id, wears ? this.petLevel(accPet) : undefined)) {
      return refuse(acc && !wears ? 'This item cannot be equipped with your current pet.' : 'Your stats are too low to equip this item.');
    }
    if (dst === -118 && !worn[-18]) return refuse('You must have a tamed monster\nin order to equip this.');
    if (dst === -119 && !worn[-19]) return refuse('You must be equipped with a saddle\nto equip this.');
    if (Number(info.equipTradeBlock) && !(it.flag & 0x08) && !(await this.windows.confirm("You cannot trade this item after equipping.\n Do you still wish to equip?"))) return;
    this.itemMove(1, slot, dst, 1);
  }
  /**
   * Only one couple ring, one friendship ring and one wedding ring can be worn: the refusal, or null. Put on by
   * double-click, couple / friendship rings are checked against the cash ring slots and a wedding ring against the
   * other normal ring slots; dragged onto a cell, all against the cash ring slots, the target cell included, so a
   * worn couple / friendship ring can't be swapped for another.
   */
  ringClash(id, dst, dragged = false) {
    const kind = (x) => (Math.floor(x / 100) === 11120 && x !== 1112000 ? 'couple'
      : Math.floor(x / 100) === 11128 && x % 10 < 3 ? 'friend' : WEDDING_RINGS.includes(x) ? 'wedding' : null);
    const k = kind(id), worn = this.inventory?.equipped || {}, CASH = [-112, -113, -115, -116];
    if (!k) return null;
    const slots = dragged || k !== 'wedding' ? CASH : [-12, -13, -15, -16].filter((s) => s !== dst);
    if (!slots.some((s) => worn[s] && kind(worn[s].id) === k)) return null;
    return { couple: 'Only one couple-ring can be equipped.', friend: 'You may only equip\none Friendship Ring at a time.', wedding: 'You may only equip ONE wedding ring.' }[k];
  }
  equipDest(id, cash = !!this.windows?.info(id)?.cash) {
    // a ring takes the first free one of the four ring slots (12, 13, 15, 16); with all four worn it can't go on
    if (Math.floor(id / 10000) === 111) {
      const worn = this.inventory?.equipped || {};
      for (const s of [12, 13, 15, 16]) { const d = -(s + (cash ? 100 : 0)); if (!worn[d]) return d; }
      return null;
    }
    const dst = equipSlotFor(id, 0, this.windows?.info(id));
    return dst && cash && dst > -100 ? dst - 100 : dst;
  }
  /** The most levels a 559xxxx item in the Cash tab lets you equip above your own (its incLEV). */
  equipLevelBonus() {
    let n = 0;
    for (const it of Object.values(this.inventory?.[5] || {})) if (Math.floor(it.id / 10000) === 559) n = Math.max(n, Number(this.windows?.info(it.id)?.incLEV) || 0);
    return n;
  }
  /**
   * Whether you can wear an item: its gender, its level (plus equipLevelBonus), STR, DEX, INT, LUK and fame (when not 0)
   * requirements (against equipStats) and its jobs (reqJob: 0 anyone, -1 beginners, else a bit per branch: 1 warrior, 2 magician, 4 bowman,
   * 8 thief, 16 pirate). A GM (jobs 800 / 900) can wear anything.
   */
  canEquip(id, level) {
    const s = this.stats, info = this.windows?.info(id);
    if (!s || !info) return true;
    const branch = Math.floor((s.job % 1000) / 100);
    if (branch === 8 || branch === 9) return true;
    const g = Math.floor(id / 1000) % 10, gender = Math.floor(id / 1000000) === 1 && g < 2 ? g : 2;
    if (s.gender !== 2 && gender !== 2 && gender !== s.gender) return false;
    const have = this.equipStats(id);
    have.level = level ?? have.level + this.equipLevelBonus();
    const reqs = [['reqLevel', 'level'], ['reqSTR', 'str'], ['reqDEX', 'dex'], ['reqINT', 'int'], ['reqLUK', 'luk']];
    if (reqs.some(([k, stat]) => (info[k] || 0) > have[stat])) return false;
    if (Number(info.reqPOP) && info.reqPOP > have.fame) return false;
    const job = info.reqJob || 0, bit = branch ? 1 << (branch - 1) : 0;
    return job === 0 || (job === -1 && !bit) || (job > 0 && (job & bit) !== 0);
  }

  /**
   * Scroll an equip: worn ones (negative slot), or ones in the inventory with Legendary Spirit. Checked
   * here as ScrollHandler would (fit, upgrades left) so a bad drop gets a message instead of nothing; with
   * a White Scroll in the bag you are asked whether to use it too. The server answers with the new item
   * (MODIFY_INVENTORY) and SHOW_SCROLL_EFFECT.
   */
  /**
   * A scroll dropped on an equip: on what you wear (a negative slot), or in the Legendary Spirit window (`win`, an
   * Equip-tab slot). The client's checks: dead; the reuse gate; a sealed scroll; the item; whether it fits (nothing is
   * said when it doesn't, and the upgrade slots are the server's business); a sealed item's warning. Then the White
   * Scroll: asked on the normal path, the window's box with Legendary Spirit - never for the six scrolls that take
   * none, or with no White Scroll in Use. True once it went.
   */
  async useScroll(scrollSlot, equipSlot, win = null) {
    const inv = this.inventory, scroll = inv?.[2]?.[scrollSlot];
    if (this.dead) { this.notice("You can't do it once you're dead."); return false; }
    if (!this.canExclusive(500) || !scroll || !isScroll(scroll.id)) return false;
    if (scroll.flag & 1) { this.notice('Sealed items cannot be\r\nsold, traded, or dropped.'); return false; }
    if (win?.locked) return false;
    const eq = win ? inv?.[1]?.[equipSlot] : inv?.equipped?.[equipSlot];
    if (!eq || !scrollFits(scroll.id, eq.id)) return false;
    if (eq.flag & 1 && !(await this.windows.confirm('Due to the potency of the scroll,\r\nthe sealed item might be destroyed.\r\nAre you sure you still want to use the scroll?'))) return false;
    // Spikes, Cold Protection and Clean Slate scrolls never take a White Scroll
    const hasWhite = Object.values(inv[2]).some((x) => x.id === 2340000) && ![2040727, 2041058, 2049000, 2049001, 2049002, 2049003].includes(scroll.id);
    const white = win ? hasWhite && win.checked : hasWhite && (await this.windows.confirm('Would you like to use the White Scroll?'));
    if (inv[2][scrollSlot] !== scroll || (win && (win.locked || inv[1][equipSlot] !== eq))) return false;   // it moved while you were deciding
    if (!this.canExclusive(500)) return false;
    this.net?.useScroll(scrollSlot, equipSlot, white, !!win);
    this.lockExclusive();
    return true;
  }

  /** SHOW_SCROLL_EFFECT: BasicEff Enchant Success / Failure over whoever scrolled, with its sound. */
  /**
   * SHOW_SCROLL_EFFECT. Yours says how it went in the chat log; with Legendary Spirit the client shows it in its
   * window instead (the Enchant sound, the line once its art is done) and nothing plays on you. Anyone else's (and
   * your own otherwise): Enchant Success / Failure on them with its sound.
   */
  /**
   * SHOW_SCROLL_EFFECT. Your own Legendary Spirit result goes to its window. Otherwise: your own line, then the
   * success / failure sound and art on whoever scrolled; someone else's Legendary Spirit result plays the _Delay sound
   * and shows its art 3120ms later, when their window's animation ends.
   */
  async onScrollEffect(e) {
    const ent = e.id === this.player.id ? this.player : this.others.get(e.id);
    if (!ent) return;
    const mine = ent === this.player, ok = e.success !== 0;
    if (mine && e.legendary) {
      const w = this.legendaryWin;
      if (w && this.windows.order.includes(w)) w.result(e.success, e.cursed);
      return;
    }
    const line = !mine ? null
      : ok ? (e.white ? ' The item was successfully upgraded, and the white scroll was used in the process.'
        : 'The scroll lights up, and then its mysterious power has been transferred to the item.')
        : e.cursed ? 'The item is destroyed due to the overwhelming power of the scroll.'
          : e.white ? 'The item upgrade failed, but since the White Scroll was used, the number of item upgrade slots remained in tact.'
            : 'The scroll lights up, but the item winds up as if nothing happened';
    if (line) this.hud.message(line, CHAT_COLOR.error);
    if (e.legendary) { sfx.play(ok ? 'Game/EnchantSuccess_Delay' : 'Game/EnchantFailure_Delay'); this.enchantArt(ent, ok, 3120); return; }
    sfx.play(ok ? 'Game/EnchantSuccess' : 'Game/EnchantFailure');
    this.enchantArt(ent, ok);
  }
  /** Effect/BasicEff.img/Enchant/Success or Failure on someone, `delay` ms from now (if still on this map). */
  async enchantArt(ent, ok, delay = 0) {
    const node = (this.basicEff ??= await this.assets.json('Effect/BasicEff.img'))?.Enchant?.[ok ? 'Success' : 'Failure'];
    if (!node) return;
    const anim = new Anim(node, false), map = this.map;
    await this.assets.preload(anim.frames);
    this.after(delay, () => { if (this.map === map) this.fx.push({ anim, follow: ent, flip: false }); });
  }

  /**
   * Take off what you wear in slot (negative) into equip slot `to`: the cell it was dropped on (0: none, nothing
   * happens), or with null (a double-click, MOBILE UI's Take off) the first free one (none: nothing happens). Not
   * with a shop-type window open, out of breath or dead (said), with a request still out, while the map holds your
   * stats (said); the mount or saddle you are riding on calls the ride off instead. Onto a cell already taken the
   * client would try a swap, which the game server never makes: nothing goes.
   */
  unequip(slot, to = null) {
    if (this.tradeOpen() || !this.handsFree() || !this.canExclusive(500)) return;
    const inv = this.inventory[1], limit = this.inventory.limits[1] || 24;
    if (to === null) { to = 0; for (let s = 1; s <= limit; s++) if (!inv[s]) { to = s; break; } }
    const it = this.inventory.equipped?.[slot];
    if (!to || !it || this.rideFirst(it.id) || this.forcedRefusal('equipment') || inv[to]) return;
    this.net?.moveItem(1, slot, to, -1);
    this.lockExclusive();
  }
  /**
   * An item dragged onto the field, from the inventory (tab, slot) or from what you wear (tab 1, a negative slot), in
   * the client's order: not with a shop-type window open; out of breath or dead (said); one request at a time; worn
   * items stay on an everlast map; the mount you ride calls the ride off; wedding items stay; an engagement ring asks
   * and breaks it off; cash items refuse; a quest item (unless it carries Karma's mark), an untradeable one and an
   * account-sharable one ask first (on an everlast map quest and untradeable items just stay); sealed items refuse;
   * a New Year card asks; then how many, for a stack of Use, Set-up or Etc that doesn't expire (not stars or bullets).
   */
  async dropItem(tab, slot) {
    const worn = slot < 0, everlast = !!Number(this.map?.info?.everlast);
    if (this.tradeOpen() || !this.handsFree() || !this.canExclusive(500)) return;
    if (worn && everlast) return;
    const it = worn ? this.inventory?.equipped?.[slot] : this.inventory?.[tab]?.[slot];
    if (!it || this.rideFirst(it.id)) return;
    const W = this.windows, id = it.id;
    if (Math.floor(id / 10000) === 224 || NO_DROP_WEDDING.has(id)) return;
    if (id >= 4031357 && id <= 4031364) {
      const married = this.rings?.marriage?.status === 3;
      if (await W.confirm(married ? 'You will not be able to receive the wedding ring.\r\nIs that okay?'
        : 'Dropping this item will break your engagement.\r\nDo you still wish to drop this item?')) this.net?.breakEngagement(id);
      return;
    }
    const info = (await itemInfo(this.assets, id)) || {}, n = (k) => Number(info[k]) || 0;
    const karma = !!(it.flag & (it.type === 1 ? 0x10 : 0x02)), gone = "This item can't be taken back once \r\nthrown away. Will you still drop it?";
    if (n('cash') || BigInt(it.cashId ?? 0) !== 0n || Math.floor(id / 1000) === 4220) { W.notice("You can't drop this item."); return; }
    if (n('quest') && !karma) { if (everlast || !(await W.confirm(gone))) return; }
    if (Math.floor(id / 10000) !== 430 && ((it.type === 1 && it.flag & 0x08) || n('tradeBlock'))) {
      if (everlast || !(await W.confirm(karma ? 'Once dropped, the item cannot be traded.\r\nWould you still like to drop it?' : gone))) return;
    }
    if (n('accountSharable') && !(await W.confirm('This item cannot be recovered once dropped. However, It is possible to transfer it to a different character on the same account by using the storage system. \r\n\r\nDo you really want to drop this item?'))) return;
    if (it.type !== 3 && it.flag & 1) { W.notice('Sealed items cannot be\r\nsold, traded, or dropped.'); return; }
    if (Math.floor(id / 10000) === 430 && !(await W.confirm('Would you like to throw\r\naway this card?'))) return;
    let qty = 1;
    if ([2, 3, 4].includes(invType(id)) && ![207, 233].includes(Math.floor(id / 10000)) && permanent(it.expiration) && it.quantity > 1) {
      qty = await W.askNumber('How many will you drop?', it.quantity, 1, it.quantity);
      if (!(qty >= 1)) return;
    }
    if (!this.canExclusive(500)) return;
    if ((this.map?.info?.fieldLimit || 0) & 0x400000) { this.notice('You cannot drop the item here.'); return; }
    if ((worn ? this.inventory?.equipped?.[slot] : this.inventory?.[tab]?.[slot]) !== it) return;
    this.net?.moveItem(worn ? 1 : tab, slot, 0, qty);
    this.lockExclusive();
  }

  /**
   * A return scroll (203xxxx): spec/moveTo (999999999: the nearest town) and spec/ignoreContinent. A map whose
   * fieldLimit has 0x20 refuses all of them, and 0x100 those with a set destination; a set destination elsewhere
   * in the world needs ignoreContinent. Then USE_RETURN_SCROLL, as an exclusive request (500ms apart).
   */
  async useReturnScroll(slot, id) {
    if (!this.canExclusive(500)) return;
    const spec = await itemSpec(this.assets, id) || {};
    const moveTo = Number(spec.moveTo ?? 999999999), ignoreContinent = Number(spec.ignoreContinent) || 0;
    const limit = this.map?.info?.fieldLimit || 0;
    if (limit & 0x20 || (moveTo !== 999999999 && limit & 0x100)) { this.windows.notice("You can't use it here in this map."); return; }
    if (moveTo !== 999999999 && !ignoreContinent && !(await this.sameArea(this.map?.id ?? 0, moveTo))) { this.windows.notice('You cannot go to that place.'); return; }
    if (!this.canExclusive(500)) return;
    this.net.useReturnScroll(slot, id);
    this.lockExclusive();
    sfx.play(`Item/${pad(id, 8)}/Use`);
  }

  /**
   * The inventory's Gather (ITEM_SORT) and Sort (ITEM_SORT2) buttons, for tabs 1-5: not while dead or under a
   * dialog, as an exclusive request (500ms apart).
   */
  gatherItems(tab) { this.sortRequest(tab, () => this.net.itemGather(tab)); }
  sortItems(tab) { this.sortRequest(tab, () => this.net.itemSort(tab)); }
  sortRequest(tab, send) {
    if (tab < 1 || tab > 5 || this.dead || this.windows?.modal || !this.canExclusive(500)) return;
    send();
    this.lockExclusive();
  }

  /**
   * A Use item, routed as the v83 client does: a reward box (an item with a reward list) opens with
   * USE_ITEM_REWARD; then by type 203 return scroll, 210 summoning sack, 226 mount food, 228/229 skill book,
   * 243 scripted item; anything else goes as USE_ITEM.
   */
  async useConsume(slot, id) {
    const type = Math.floor(id / 10000);
    if (await itemReward(this.assets, id)) { this.useItemReward(slot, id); return; }
    if (type === 237) { this.useSolomonItem(slot, id); return; }
    if (type === 203) { this.useReturnScroll(slot, id); return; }
    if (type === 210) { this.useSummonBag(slot, id); return; }
    // the Maplemas Party Potion (221x2xxx) opens its Transform window, once nothing is waiting (200ms apart)
    if (type === 221 && Math.floor((id % 10000) / 1000) === 2) { if (this.canExclusive(200)) this.openTransform(slot, id); return; }
    if (type === 232) { if (this.canExclusive(200)) this.openRock(slot, id); return; }
    if (type === 224) { if (this.canExclusive(200)) this.useRingBox(slot, id); return; }
    if (type === 231) { if (this.canExclusive(200)) this.openOwl({ kind: 'use', slot, id }); return; }
    if (type === 216) { if (this.canExclusive(200)) this.openNewYearCard(slot, id); return; }
    if (type === 226) { this.useMountFood(slot, id); return; }
    if (type === 228 || type === 229) { this.useSkillBook(slot, id); return; }
    // only these Use types are used with a plain USE_ITEM, once nothing is waiting (200ms apart); the Maplemas Party
    // Potion (221x2xxx) opens its own window, not built yet; other types without a route of their own do nothing
    if (!USE_ROUTED.has(type)) {
      if (!PLAIN_USE.has(type) || (type === 221 && Math.floor((id % 10000) / 1000) === 2)) return;
    } else if (!this.canExclusive(200)) return;
    if (type === 243) { this.useScriptedItem(slot, id); return; }
    if (type === 227) { this.useCatchItem(slot, id); return; }
    this.usePlainItem(slot, id);
  }

  /**
   * USE_ITEM. On a map whose fieldLimit has 0x400 only the map's info/allowedItem go ("This item cannot be used
   * here."); not while riding a tamed monster, and a 221 / 236 item not on a 193xxxx vehicle either. Then, once
   * nothing is waiting, as an exclusive request (200ms apart), with the item's Use sound.
   */
  usePlainItem(slot, id) {
    const type = Math.floor(id / 10000), ride = Math.floor((this.riding?.item || 0) / 10000);
    const allowed = Object.values(this.map?.info?.allowedItem || {}).map(Number);
    if ((this.map?.info?.fieldLimit || 0) & 0x400 && !allowed.includes(id)) { this.hud.message('This item cannot be used here.', CHAT_COLOR.error); return; }
    if (ride === 190) { this.hud.message('Not available while riding on the tamed monster.', CHAT_COLOR.error); return; }
    if ((type === 221 || type === 236) && (ride === 193 || this.player.morph || this.player.ghost)) return;   // not on a vehicle, morphed or a ghost
    if (!this.canExclusive(200)) return;
    this.net.useItem(slot, id);
    this.lockExclusive();
    sfx.play(`Item/${pad(id, 8)}/Use`);   // Sound/Item.img: a potion's gulp...
  }

  /**
   * A catch item (227xxxx: jars, Element Rock, nets...): not while riding a tamed monster. The item's info names
   * the monster (mob), what it turns into (create) and a box around you (left/top/right/bottom). There must be room
   * for create (a free slot, or a stack of it under its slotMax, 100 if unset); then the first living monster of
   * that kind whose body touches the box is the target. With none, bridleMsgType picks the message: 0 no tamable
   * monster here, 1 the ghost is too far, 2 the monster is too far, 3 the item's nomobMsg. Then USE_CATCH_ITEM, as
   * an exclusive request (200ms apart).
   */
  async useCatchItem(slot, id) {
    if (Math.floor((this.riding?.item || 0) / 10000) === 190) return;
    if (!this.canExclusive(200)) return;
    const info = await itemInfo(this.assets, id);
    if (!info) return;
    const create = Number(info.create) || 0, t = invType(create), inv = this.inventory?.[t] || {};
    const limit = this.inventory?.limits?.[t] || 24;
    let room = false;
    if (t === 1) {
      for (let s = 1; s <= limit && !room; s++) room = !inv[s];
      if (!room) { this.hud.message('You do not have enough slots in your item inventory.', CHAT_COLOR.error); return; }
    } else {
      const max = Number((await itemInfo(this.assets, create))?.slotMax) || 100;
      for (let s = 1; s <= limit && !room; s++) room = !inv[s] || (inv[s].id === create && (inv[s].quantity ?? 1) < max);
      if (!room) {
        this.hud.message(`${{ 2: 'Use', 3: 'Setup', 4: 'Etc' }[t] || ''} item inventory is full.`, CHAT_COLOR.error);
        return;
      }
    }
    const p = this.player, n = (k) => Number(info[k]) || 0;
    const area = { left: p.x + n('left'), top: p.y + n('top'), right: p.x + n('right'), bottom: p.y + n('bottom') };
    const mobId = n('mob');
    const target = this.map.life.find((m) => {
      if (m.kind !== 'Mob' || !m.alive || m.dying || Number(m.spawn?.id) !== mobId) return false;
      const b = m.hitBox();
      return b.left < area.right && area.left < b.right && b.top < area.bottom && area.top < b.bottom;
    });
    if (!target) {
      const type = n('bridleMsgType');
      const msg = type === 0 ? 'Unable to find a tamable monster in this area.'
        : type === 1 ? 'Unable to capture the monster; the ghost is too far.'
          : type === 2 ? 'Unable to capture the monster; the monster is too far.'
            : type === 3 ? info.nomobMsg : '';
      if (msg) this.hud.message(msg, CHAT_COLOR.error);
      return;
    }
    this.net.useCatchItem(slot, id, target.oid);
    this.lockExclusive();
  }

  /** A reward box: USE_ITEM_REWARD (slot, item), as an exclusive request (200ms apart). */
  useItemReward(slot, id) {
    if (!this.canExclusive(200)) return;
    this.net.useItemReward(slot, id);
    this.lockExclusive();
  }

  /**
   * A Writ of Solomon (237xxxx) stores EXP to charge later. Not while riding a tamed monster; nothing below the
   * item's reqLevel; "too high" above its maxLevel; and only once the EXP from the last one is used up. Then
   * USE_SOLOMON_ITEM, as an exclusive request (500ms apart).
   */
  async useSolomonItem(slot, id) {
    const say = (t) => this.hud.message(t, CHAT_COLOR.error);
    if (Math.floor((this.riding?.item || 0) / 10000) === 190) { say('Not available while riding on the tamed monster.'); return; }
    const info = await itemInfo(this.assets, id), level = this.stats?.level || 0;
    if (level < (Number(info?.reqLevel) || 0)) return;
    if ((Number(info?.maxLevel) || 0) < level) { say('Your level is too high to use the selected item.'); return; }
    if (this.stats?.gachaExp) { say("You'll need to use all your remaining EXP in order to use a new Writ of Solomon."); return; }
    if (!this.canExclusive(500)) return;
    this.net.useSolomonItem(slot, id);
    this.lockExclusive();
  }
  /**
   * Clicking the EXP gauge below level 51 with EXP stored from Writs of Solomon asks whether to charge it, then
   * sends USE_GACHA_EXP (not while riding a tamed monster; an exclusive request, 500ms apart). Returns whether the
   * click was taken.
   */
  chargeGachaExp() {
    const level = this.stats?.level || 0;
    if (level >= 51 || !(this.stats?.gachaExp > 0)) return false;
    this.windows.confirm('Do you wish to charge the EXP \r\nearned from The Writs of Solomon?').then((yes) => {
      if (!yes) return;
      if (Math.floor((this.riding?.item || 0) / 10000) === 190) { this.hud.message('Not available while riding on the tamed monster.', CHAT_COLOR.error); return; }
      if ((this.stats?.level || 0) >= 51) { this.hud.message('Your level is too high to use the selected item.', CHAT_COLOR.error); return; }
      if (!this.canExclusive(500)) return;
      this.net.useGachaExp();
      this.lockExclusive();
    });
    return true;
  }

  /**
   * A summoning sack (210xxxx): not while riding. Unless you are a GM: on a map whose fieldLimit has 0x4 it must be
   * in the map's info/allowedItem ("You can't use it here in this map."), and anything but the 2109xxx sacks and
   * 2100067 asks first whether to summon. Then USE_SUMMON_BAG, as an exclusive request (500ms, then 200ms apart).
   */
  async useSummonBag(slot, id) {
    if (!this.canExclusive(500) || this.ridingRefusal()) return;
    if (!this.gm) {
      const allowed = Object.values(this.map?.info?.allowedItem || {}).map(Number);
      if ((this.map?.info?.fieldLimit || 0) & 0x4 && !allowed.includes(id)) { this.windows.notice("You can't use it here in this map."); return; }
      if (Math.floor(id / 1000) !== 2109 && id !== 2100067
        && !(await this.windows.confirm('Too much interest can hinder your process of leveling up.\r\n\r\nwill you really summon the monster?'))) return;
    }
    if (!this.canExclusive(200)) return;
    this.net.useSummonBag(slot, id);
    this.lockExclusive();
  }

  /** Mount food (226xxxx): only while riding a 190xxxx monster; USE_MOUNT_FOOD, as an exclusive request (200ms apart). */
  useMountFood(slot, id) {
    if (Math.floor((this.riding?.item || 0) / 10000) !== 190 || !this.canExclusive(200)) return;
    this.net.useMountFood(slot, id);
    this.lockExclusive();
  }

  /** A scripted item (243xxxx): SCRIPTED_ITEM, as an exclusive request (500ms apart). */
  useScriptedItem(slot, id) {
    if (!this.canExclusive(500)) return;
    this.net.useScriptedItem(slot, id);
    this.lockExclusive();
  }

  /** A skill book (228xxxx) or mastery book (229xxxx): USE_SKILL_BOOK, as an exclusive request (200ms apart). */
  useSkillBook(slot, id) {
    if (!this.canExclusive(200)) return;
    this.net.useSkillBook(slot, id);
    this.lockExclusive();
  }

  /**
   * SKILL_LEARN_ITEM_RESULT: a book that could be used shows SkillBook/Success or Failure (layers 0 and 1) on whoever
   * read it. Your own frees the exclusive request, plays Game/EnchantSuccess or EnchantFailure and says how it went.
   */
  onSkillBookResult({ id, mastery, canUse, success }) {
    const me = id === this.player.id, ent = me ? this.player : this.others.get(id);
    if (!ent) return;
    if (canUse) for (const layer of [0, 1]) this.vfx?.playPath(`Effect/BasicEff.img/SkillBook/${success ? 'Success' : 'Failure'}/${layer}`, ent);
    if (!me) return;
    this.releaseExclusive();
    sfx.play(`Game/${success ? 'EnchantSuccess' : 'EnchantFailure'}`);
    const book = mastery ? 'Mastery Book' : 'Skill Book';
    const text = !canUse ? `You cannot use ${book}.`
      : !success ? `Despite using ${book}, the effect was nowhere to be found.`
      : mastery ? 'The Book of Mastery glows brightly, and the current skills have gone through an upgrade.'
      : 'The Skill Book glows brightly, and new skills have now been added.';
    this.hud.message(text, CHAT_COLOR.error);
  }

  /** Load the item data of every arrow, star, bullet and capsule you carry, so a shot counts its attack from the first. */
  warmAmmoInfo() {
    for (const it of Object.values(this.inventory?.[2] || {})) if ([206, 207, 233].includes(Math.floor(it.id / 10000))) this.windows?.info(it.id);
  }
  /**
   * The first ammo in USE for the weapon with at least `count` left, within your level. Flamethrower and Ice Splitter take their own
   * capsule (2331xxx / 2332xxx) first and any bullet otherwise; nothing else ever takes a capsule.
   */
  ammoItem(count = 1, skillId = 0) {
    const cat = Math.floor(this.weaponId() / 10000);
    const ok = { 145: (id) => Math.floor(id / 1000) === 2060, 146: (id) => Math.floor(id / 1000) === 2061,
      147: (id) => Math.floor(id / 10000) === 207, 149: (id) => Math.floor(id / 10000) === 233 && ![2331, 2332].includes(Math.floor(id / 1000)) }[cat];
    if (!ok) return 0;
    const use = this.inventory?.[2] || {}, slots = Object.keys(use).map(Number).sort((a, b) => a - b);
    const capsule = CAPSULES[skillId];
    // and none above your level
    const usable = (id) => { const info = this.windows?.info(id); return !info || (Number(info.reqLevel) || 0) <= (this.stats?.level || 0); };
    if (cat === 149 && capsule) for (const k of slots) if (Math.floor(use[k].id / 1000) === capsule && use[k].quantity >= count && usable(use[k].id)) return use[k].id;
    for (const k of slots) if (ok(use[k].id) && use[k].quantity >= count && usable(use[k].id)) return use[k].id;
    return 0;
  }
  /** What a made skill uses up: the first in USE it takes with enough left, within your level (the game server takes the same); 0 for none. */
  madeAmmo(own) {
    const use = this.inventory?.[2] || {}, need = Math.max(1, Number(own.takes) || 1), level = this.stats?.level || 0;
    for (const k of Object.keys(use).map(Number).sort((a, b) => a - b)) {
      if (k > 0 && madeTakes(own, use[k].id) && use[k].quantity >= need && (Number(this.windows?.info(use[k].id)?.reqLevel) || 0) <= level) return use[k].id;
    }
    return 0;
  }
  /**
   * The Use slot of the star, arrow or bullet your next shot throws (marked in the inventory), or 0: under Shadow Stars
   * the star it names; otherwise the first that suits the weapon (Magical Mitten takes arrows), with enough left,
   * within your level and not a Flamethrower / Ice Splitter capsule.
   */
  ammoSlot(count = 1) {
    const weapon = this.weaponId(), cat = Math.floor(weapon / 10000), use = this.inventory?.[2] || {};
    if (![145, 146, 147, 149].includes(cat)) return 0;
    const slots = Object.keys(use).map(Number).sort((a, b) => a - b), now = Date.now();
    const stars = this.buffs?.find((b) => b.shadowStars >= 1 && b.until > now)?.shadowStars;
    if (stars) return slots.find((k) => use[k].id === stars + 2069999 && use[k].quantity >= 1) || 0;
    const ok = cat === 145 || weapon === 1472063 ? (id) => Math.floor(id / 1000) === 2060 : cat === 146 ? (id) => Math.floor(id / 1000) === 2061
      : cat === 147 ? (id) => Math.floor(id / 10000) === 207 : (id) => Math.floor(id / 10000) === 233;
    return slots.find((k) => {
      const id = use[k].id, info = this.windows?.info(id);
      return ok(id) && use[k].quantity >= count && info && (Number(info.reqLevel) || 0) <= (this.stats?.level || 0) && ![2331, 2332].includes(Math.floor(id / 1000));
    }) || 0;
  }
  /** The first cash bullet in the cash inventory that suits the weapon (bow / crossbow 5020, claw 5021, gun 5022). */
  cashBullet() {
    const kind = { 145: 5020, 146: 5020, 147: 5021, 149: 5022 }[Math.floor(this.weaponId() / 10000)];
    const cash = this.inventory?.[5] || {};
    if (!kind) return 0;
    for (const k of Object.keys(cash).map(Number).sort((a, b) => a - b)) if (Math.floor(cash[k].id / 1000) === kind) return cash[k].id;
    return 0;
  }
  hasAmmo(skillId) {
    if (skillId % 10000000 === 1000 || NO_AMMO_SHOTS.has(skillId)) return true; // Three Snails, Soul Blade, Shark Wave
    const noAmmoBuffs = [...SOUL_ARROWS, 4121006]; // Soul Arrow x3, Shadow Claw
    if (this.buffs.some((b) => noAmmoBuffs.includes(b.source))) return true;
    const ld = skillId && this.skills.levelData(skillId), sp = !NO_PARTNER.has(skillId) && this.partner();
    return !!this.ammoItem((ld?.bulletConsume || ld?.bulletCount || 1) * (sp ? 2 : 1), skillId);
  }
}
