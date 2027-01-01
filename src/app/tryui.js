/**
 * The interface by itself (the address with ?ui): the game's own bar, menus and windows with a character made up here,
 * no sign-in and no server. Voyage-Editor's UI tab shows it in a frame, with the look being made there on it, to try it
 * as a player would. Nothing done here is kept: index.html gives the page a memory of its own in place of the browser's.
 *
 * What the editor sends (postMessage): { ui: 'look', tree: the UI's files as the look has them, pictures: name -> Blob },
 * { ui: 'open', id }, { ui: 'pick', on }. What it is told: { ui: 'waiting' }, { ui: 'ready' }, { ui: 'again', open } (the
 * look can't be put on as it runs: load the page anew and send it again), { ui: 'picked', ... }, { ui: 'open', wins }. A map by itself (?ui=map): trymap.js.
 */
import { prepare } from '../data/assets.js';
import { config } from './config.js';
import { settings } from './settings.js';
import { tryLogin } from './trylogin.js';
import { filesFrom, mapServer, goTo } from './trymap.js';
import { music, sfx } from '../data/audio.js';
import { UI_W, UI_H, setWholeScreen } from '../render/view.js';
import { loadLook, typedIn } from '../ui/kit/look.js';
import { ownDoing } from '../ui/kit/lookplaces.js';
import { CharacterLook, lookCanvases } from '../characters/character.js';
import { Game, equippedIds } from '../game/game.js';
import { ChannelSession } from '../net/channel.js';
import { NpcDialog, AvatarStyleDialog, UtilBox, DeathNotice, SkillUpNotice, ShopWin } from '../ui/npc/dialogs.js';
import { StorageWin } from '../ui/trade/storage.js';
import { TradeWin } from '../ui/trade/trade.js';
import { FredrickWin } from '../ui/trade/fredrick.js';
import { DueyWin } from '../ui/trade/duey.js';
import { PlayerShopWin } from '../ui/trade/playershop.js';
import { CharInfoWin, PlayerMenu } from '../ui/social/social.js';
import { MemoWin } from '../ui/social/memo.js';
import { MinigameCreateWin, MinigameRoomWin } from '../ui/events/minigame.js';
import { RpsWin } from '../ui/events/rps.js';
import { MakerWin } from '../ui/player/maker.js';
import { GuildRankWin } from '../ui/social/guildrank.js';
import { MessengerWin } from '../ui/social/messenger.js';
import { CashTradeWin } from '../ui/cash/cashtrade.js';
import { MemoSendWin, KiteInputWin } from '../ui/cash/forms.js';
import { KarmaWin, VegaWin, HammerWin } from '../ui/cash/item-tools.js';
import { MapleTVWin } from '../ui/cash/mapletv.js';
import { MegaphoneWin } from '../ui/cash/megaphone.js';
import { OwlWin } from '../ui/cash/owl.js';
import { TeleportWin } from '../ui/cash/teleport.js';
import { CarnivalWin } from '../ui/events/carnival.js';
import { BookWin } from '../ui/npc/book.js';
import { IncubatorWin } from '../ui/player/etc-items.js';
import { LegendaryWin } from '../ui/player/legendary.js';
import { ApResetWin } from '../ui/player/reset.js';
import { ClaimForm, ClaimNotice } from '../ui/social/claim.js';
import { NewYearCardWin } from '../ui/social/newyear.js';
import { GuildContractWin, GuildMarkWin } from '../ui/social/userlist.js';
import { ProposalWaitWin, InvitationWin, WeddingGiftWin } from '../ui/social/wedding.js';
import { ItemGuardWin } from '../ui/trade/itemguard.js';

// (?ui=login is the login by itself: trylogin.js; ?ui=map a map: trymap.js)
const LOGIN = new URLSearchParams(location.search).get('ui') === 'login', MAPS = new URLSearchParams(location.search).get('ui') === 'map', LOOK_FILE = LOGIN ? 'UI/CustomLogin.img' : 'UI/CustomUI.img', MAP = 100000100, FOREVER = 150842304000000000n;
const tell = (o, move) => { if (parent !== window) parent.postMessage(o, '*', move); };

// ---------------------------------------------------------------- the character
const STAT = { str: 0, dex: 0, int: 0, luk: 0, hp: 0, mp: 0, watk: 0, matk: 0, wdef: 0, mdef: 0, acc: 0, avoid: 0, hands: 0, speed: 0, jump: 0 };
const equip = (id, pos, more = {}) => ({ pos, type: 1, id, cash: false, expiration: FOREVER, slots: 7, level: 0, ...STAT, owner: '', flag: 0, itemLevel: 1, itemExp: 0, vicious: 0, ...more });
const item = (id, pos, quantity = 1) => ({ pos, type: 2, id, cash: false, expiration: FOREVER, quantity, owner: '', flag: 0 });
const inTab = (list) => Object.fromEntries(list.map((it) => [it.pos, it]));
const put = (list) => inTab(list.map(([id, n], i) => item(id, i + 1, n)));
/** What a player has as they come in (as ChannelSession.enter gives it). */
function entered() {
  const worn = [[1002357, -1], [1040002, -5], [1060002, -6], [1072001, -7], [1082002, -8], [1102000, -9], [1302007, -11], [1092003, -10]].map(([id, pos]) => equip(id, pos, !MAPS ? {} : pos === -11 ? { watk: 100, acc: 60 } : { wdef: 60, mdef: 40 }));   // (on a map there is fighting to do)
  const skills = {};
  for (const [id, level] of [[1000, 3], [1001, 3], [1002, 3], [1004, 1], [1000000, 10], [1000001, 5], [1000002, 3], [1001003, 12], [1001004, 20], [1001005, 20], [1100000, 10], [1100002, 15], [1101004, 20], [1101006, 9], [1111002, 30], [1110000, 5], [1121008, 15], [1120004, 10]]) skills[id] = { id, level, expiration: FOREVER, master: 30 };
  return {
    channel: 0, charData: true, mapId: MAP, portal: 0, hp: 3200, serverTime: BigInt(Date.now()) * 10000n + 116444736000000000n,
    info: {
      stats: { id: 1, name: 'Player', gender: 0, skin: 0, face: 20000, hair: 30030, pets: [0n, 0n, 0n], level: 120, job: 112, str: 420, dex: 80, int: 4, luk: 4, hp: 3200, maxHp: 4800, mp: 900, maxMp: 1400, ap: 5, sp: 3, exp: 9000000, fame: 12, gachaExp: 0, mapId: MAP, spawnPoint: 0 },
      buddyCapacity: 25, linked: '', meso: 1234567, cooldowns: {}, rocks: Array(15).fill(999999999), book: { cover: 0, cards: { 2380000: 5, 2380001: 3, 2380002: 1 } }, rings: { couple: [], friend: [], marriage: null }, questEx: {}, cards: [], skills,
      quests: { started: { 1021: '', 2000: '', 2001: '' }, completed: { 1000: FOREVER, 1001: FOREVER, 1008: FOREVER } },
      inventory: {
        1: inTab([1302000, 1332000, 1372005, 1452002, 1002001, 1040000, 1050000, 1072005, 1032000].map((id, i) => equip(id, i + 1))),
        2: put([[2000000, 120], [2000001, 80], [2000002, 45], [2000003, 60], [2000006, 30], [2010000, 12], [2020000, 5], [2030000, 9], [2040000, 2], [2060000, 800], [2070000, 500], [2120000, 20]]),
        3: put([[3010000], [3010001], [3010002]]), 4: put([[4000000, 34], [4000001, 71], [4000003, 100], [4000004, 12], [4000019, 55], [4010000, 6], [4020000, 3], [4003000, 40]]),
        5: put([[5072000, 3], [5010000, 1], [5160000, 1]]), limits: [null, 24, 24, 24, 24, 96], equipped: inTab(worn),
      },
    },
  };
}
/** The others who come up in the windows (as PEOPLE), and what they look like. */
const mates = [];
const MATES = [{ skin: 0, face: 21000, hair: 31000, gender: 1, equips: [1041046, 1061039, 1072001, 1332000] }, { skin: 1, face: 20001, hair: 30020, gender: 0, equips: [1040002, 1060002, 1072005, 1372005] }, { skin: 0, face: 20002, hair: 30030, gender: 0, equips: [1040013, 1060006, 1072001, 1452002] }];
const KEYS = { 2: [4, 10], 3: [4, 12], 4: [4, 13], 5: [4, 18], 6: [4, 24], 16: [4, 8], 17: [4, 5], 18: [4, 0], 19: [4, 4], 23: [4, 1], 25: [4, 19], 26: [4, 14], 27: [4, 15], 29: [5, 52], 31: [4, 2], 34: [4, 17], 35: [4, 11], 37: [4, 3], 38: [4, 20], 41: [4, 23], 44: [5, 50], 45: [5, 51], 46: [4, 6], 50: [4, 7], 56: [5, 53], 57: [5, 54] };
const PEOPLE = [['Friend', 112, 98], ['Mapler', 212, 77], ['Archer', 311, 64]].map(([name, job, level], i) => ({ id: 10 + i, name, job, level, rank: i + 1, online: i < 2, allianceRank: 3, channel: i < 2 ? i : -1, mapId: MAP }));

/** A connection to nobody: what is asked is let go at once, and what only moves things is done here. */
function alone() {
  const net = new ChannelSession({ send() {}, close() {}, onData: null, onClose: null });
  const free = () => setTimeout(() => net.emit('exclusiveAnswered'), 60);
  net.buffer = []; net.send = free;
  net.moveItem = (inv, pos, to, qty = 1) => {
    // (0: dropped on the ground, which here only takes it away)
    const have = window.game?.inventory?.[inv]?.[pos];
    setTimeout(() => net.emit('inventory', [to ? { mode: 2, inv, pos, to } : have && have.quantity > qty ? { mode: 1, inv, pos, quantity: have.quantity - qty } : { mode: 3, inv, pos }], true), 60);
  };
  return net;
}

// ---------------------------------------------------------------- the look
let assets = null, now = null;   // now: the look on it, each file as text
const blobs = new Map();         // the look's pictures by where the game asks for them (each given an address once it does: a look can have thousands)
/** Puts a look in place of the files the game would ask for. The first time all of it; after that only its rules, colours and own pieces (else false). */
async function wear({ tree, pictures }) {
  const text = new Map(Object.entries(tree).map(([rel, t]) => [rel, JSON.stringify(t)]));
  if (now && ([...text].some(([rel, t]) => rel !== LOOK_FILE && now.get(rel) !== t) || [...now.keys()].some((rel) => rel !== LOOK_FILE && !text.has(rel)))) return false;
  for (const [name, blob] of Object.entries(pictures || {})) { const at = `UI/_custom/ui/${name}.png`; if (blobs.has(at)) { if (blobs.get(at).size === blob.size) continue; if (now) return false; } blobs.set(at, { size: blob.size, get url() { return (this.at ??= URL.createObjectURL(blob)); } }); }
  assets.instead = (canvas) => blobs.get(canvas.replace(/^Map\//, 'UI/'))?.url || null;
  for (const [rel, t] of text) {
    if (now && rel !== LOOK_FILE) continue;
    // (where the game's own pictures are in the sheets, they are taken from there: hundreds of files otherwise)
    const packed = rel === LOOK_FILE ? null : await assets.json(rel).catch(() => null), at = new Map(), read = JSON.parse(t);
    (function walk(n) { if (!n || typeof n !== 'object' || at.has(n)) return; if (typeof n._canvas === 'string' && n._sheet) at.set(n._canvas.slice(rel.split('/')[0].length + 1), n); for (const [k, v] of Object.entries(n)) if (k[0] !== '_') walk(v); })(packed);
    (function walk(n) { if (!n || typeof n !== 'object') return; const p = typeof n._canvas === 'string' && at.get(n._canvas); if (p && p._w === n._w && p._h === n._h) n._at = p._at; else if (n._canvas) delete n._at; for (const [k, v] of Object.entries(n)) if (k[0] !== '_') walk(v); })(read);
    assets.jsonCache.set(rel, Promise.resolve(prepare(read, rel.split('/')[0], rel)));
    config.custom[rel] ||= 'look';
  }
  if (!text.has(LOOK_FILE)) { delete config.custom[LOOK_FILE]; assets.jsonCache.delete(LOOK_FILE); }
  now = text;
  await loadLook(assets);
  return true;
}

// ---------------------------------------------------------------- opening things
const HELLO = 'Hello there, traveller. What can I do for you today?';
const nothing = () => {};
/** Out of the Cash Shop or the MTS, back on the map (the game's own way goes through the server). */
async function outOfShop(g) {
  g.inCashShop = g.inMTS = false;
  for (const w of [g.csWin, g.mtsWin]) if (w) g.windows.close(w);
  g.csWin = g.mtsWin = null;
  setWholeScreen(false); g.setResolution();
  await g.changeMap(MAP, { portalIdx: 0 });
  g.windows.open('minimap'); g.showChatBox(true);
}
/** What the editor's list of windows calls each, and how it comes up here; the ones not here are opened by their own name. */
function screens(g, wm) {
  const look = Object.assign(g.look, { ready: true }), me = { slot: 0, name: 'Player', look }, mate = (slot, k = 0) => ({ slot, name: PEOPLE[k].name, look: mates[k] }), set = (w, more) => Object.assign(w, more), some = (ids) => Object.fromEntries(ids.map(([id, n], i) => [i + 1, item(id, i + 1, n)])),
    lines = (w) => { w.say?.('Friend : Hello! Is this what you were after?', '#000'); w.say?.('Player : Yes, thank you.', '#000'); return w; }, traded = (w) => { w.partner = { name: 'Friend', look: mates[0] }; w.items = [some([[2000000, 40], [4000019, 12], [2030000, 3]]), some([[2070000, 500], [4010000, 8], [2000003, 25], [4000001, 71]])]; w.meso = [15000, 250000]; return lines(w); },
    about = () => { const w = new CharInfoWin(wm, { id: 10, level: 98, job: 112, fame: 5, guild: 'Voyagers', alliance: 'Union', pets: [{ id: 5000000, name: 'Kitty', level: 8, closeness: 420, fullness: 90 }], mount: { level: 5, exp: 40, tiredness: 12 }, book: { level: 3, cover: 2380000, total: 24, normal: 20, special: 4 }, medalQuests: [29000, 29001], wish: [10000001, 10000003], medal: 1142000, medals: [], married: false, look: mates[0], name: 'Friend' }); w.panel = 'none'; w.layout(); return set(w, { who: { name: 'Friend', look: mates[0], lookData: { equips: { 1: 1002357, 5: 1041046, 6: 1061039, 7: 1072001, 11: 1332000, 18: 1902000, 19: 1912000 } } } }); },
    sold = [[2000000, 20], [2000001, 15], [2000003, 30], [2040000, 1], [4010000, 10], [2070000, 1]].map(([id, n], i) => ({ item: item(id, i + 1, n), bundles: n, perBundle: 1, price: 1200 * (i + 1) })), npc = (d) => new NpcDialog(wm, { npc: 9010000, speaker: 0, ...d }, nothing), box = (k, text, o = {}) => new UtilBox(wm, k, text, nothing, { def: '1', min: 1, max: 10, names: [], ...o });
  const tab = (name, n) => () => { const w = wm.open(name); if (w?.setTab) w.setTab(n); else if (w) w.tab = n; return w; };
  const room = (type) => ({ type, capacity: 2, mySlot: 0, users: [me, mate(1)], records: { 0: { wins: 1, ties: 0, losses: 0, points: 2000 }, 1: { wins: 4, ties: 1, losses: 2, points: 2150 } }, title: 'Come play', piece: 0, tournament: false });
  const goods = (id) => ({ ...item(id, 1), itemId: id, price: 50, max: 100 }), bar = g.statusBar;
  // (a look's own button for the menu is where it opens, else the game's)
  const plain = () => { bar.menu = null; bar.targetMenu = false; bar.setChatState(3); if (!bar.look?.slots) bar.setQuickLevel(0); else if (!bar.quickLevel) bar.setQuickLevel(1); };
  const menu = (name, at) => () => { plain(); const does = name === 'GameMenu' ? 'menu' : 'shortcut', mine = ownDoing(bar.lookName, bar.lookWin, does); { if (mine) bar.doOwn(mine); else bar.toggleMenu(name, bar[at]); } return null; };
  return {
    'bar.main': () => { plain(); return null; }, 'bar.menu': menu('GameMenu', 'menuBtn'), 'bar.shortcut': menu('ShortCut', 'shortBtn'), 'bar.target': () => { plain(); bar.targetMenu = true; return null; },
    'bar.quick': () => { plain(); if (!bar.look?.slots) bar.setQuickLevel(1); return null; }, 'bar.closed': () => { plain(); bar.setChatState(1); return null; },
    'inventory.full': () => { const w = wm.open('inventory'); w.setFull(true); wm.fit(w); return w; }, inventory: () => { const w = wm.open('inventory'); w.setFull(false); wm.fit(w); return w; },
    equip: () => { const w = wm.open('equip'); w.togglePet(false); return w; }, 'equip.pets': () => { const w = wm.open('equip'); w.togglePet(true); wm.fit(w); return w; },
    'userlist.friend': tab('userlist', 0), 'userlist.party': tab('userlist', 1), 'userlist.guild': tab('userlist', 2), 'userlist.alliance': tab('userlist', 3), 'userlist.blacklist': tab('userlist', 4), quest: tab('quest', 0), 'quest.1': tab('quest', 1),
    skill: () => { const w = wm.open('skill'); w.toggleMacro(false); return w; }, 'skill.macro': () => { const w = wm.open('skill'); w.toggleMacro(true); wm.fit(w); return w; },
    stat: () => { const w = wm.open('stat'); w.detail = false; return w; }, 'stat.detail': () => { const w = wm.open('stat'); w.detail = true; return w; },
    // (a tooltip is there while something is pointed at)
    'tip.item': () => wm.open('inventory'), 'tip.skill': () => wm.open('skill'), 'tip.text': () => null,
    cashshop: () => { g.openCashShop({ account: 'player', available: 1 }); return null; }, mts: () => { g.openCashShop({ account: 'player', mesoFee: 5000, pct: 7, flat: 100, minHours: 24, maxHours: 168 }, true); return null; },
    guildcontract: () => new GuildContractWin(wm, 'Player', 'Voyagers', nothing), newyear: () => new NewYearCardWin(wm, 1, 2160101), ProposalWaitWin: () => new ProposalWaitWin(wm), mapletv: () => new MapleTVWin(wm, 1, 5075000),
    owl: () => new OwlWin(wm, null), karma: () => new KarmaWin(wm, 1, 5520000), itemguard: () => new ItemGuardWin(wm, 5060001, 0, nothing), book: () => new BookWin(wm, ['Once upon a time...']),
    guildmark: () => new GuildMarkWin(wm, {}, nothing), invitation: () => new InvitationWin(wm, 'Groom', 'Bride', 0), wedgift: () => new WeddingGiftWin(wm, true, { names: ['A white scroll', 'Red potions'], items: [item(2000000, 1, 50), item(4010000, 2, 3)], wishes: [] }), teleport: () => new TeleportWin(wm, 1, 2320000),
    memosend: () => new MemoSendWin(wm, 'Friend', nothing), incubator: () => new IncubatorWin(wm, 1, 5060002), vega: () => new VegaWin(wm, 1, 5610000, []), megaphone: () => new MegaphoneWin(wm, 1, 5072000),
    kite: () => new KiteInputWin(wm, 'Write a message', nothing), hammer: () => new HammerWin(wm, 1, 5570000), apreset: () => new ApResetWin(wm, nothing, 1, nothing), claim: () => new ClaimForm(wm, ['Friend'], [], nothing),
    claimnotice: () => new ClaimNotice(wm, nothing), cashtrade: () => traded(new CashTradeWin(wm)), LegendaryWin: () => new LegendaryWin(wm), carnival: () => new CarnivalWin(wm),
    'npc.next': () => npc({ type: 0, text: HELLO, prev: true, next: true }), 'npc.ok': () => npc({ type: 0, text: HELLO }), 'npc.yesno': () => npc({ type: 1, text: HELLO }), 'npc.accept': () => npc({ type: 12, text: HELLO }),
    'npc.menu': () => npc({ type: 4, text: 'Where to?\r\n#L0#Henesys#l\r\n#L1#Ellinia#l\r\n#L2#Perion#l' }), 'npc.text': () => npc({ type: 2, text: 'What is your name?', def: '' }),
    'npc.style': () => new AvatarStyleDialog(wm, { npc: 9010000, text: 'Pick a hairstyle.', styles: [30000, 30020, 30030] }, nothing),
    'box.ok': () => box('ok', 'You cannot do that right now.'), 'box.okcancel': () => box('okcancel', 'Do you really want to drop this?'), 'box.quantity': () => box('quantity', 'How many will you drop?'), 'box.text': () => box('text', 'Who do you want to invite?', { def: '' }),
    'box.whisper': () => box('whisper', 'Please enter the person you want to whisper to.', { def: '' }), 'box.buddy': () => box('buddy', 'Enter the name of your buddy.', { groups: ['Default Group'], max: 12, def: '' }), 'box.group': () => box('group', 'Please select a group to whisper.', { groups: ['Default Group'], def: 'Default Group' }),
    death: () => new DeathNotice(wm, 0, nothing), skillup: () => new SkillUpNotice(wm),
    shop: () => (g.shopWin = new ShopWin(wm, { npc: 1012004, items: [2000000, 2000001, 2000002, 2000003, 2010000, 2060000, 2070000, 2120000].map(goods) })),
    storage: () => new StorageWin(wm, { npc: 1012009, slots: 16, meso: 12345, items: [item(2000000, 1, 5), item(2000003, 2, 9), item(4000019, 3, 40)] }), fredrick: () => new FredrickWin(wm, { npc: 9030000, slots: 16, mesos: 5000, items: [item(2000000, 1, 30), item(4000019, 2, 12), item(2070000, 3, 500)] }), 'duey.receive': () => set(new DueyWin(wm, [{ id: 1, sender: 'Friend', mesos: 50000, item: item(2000003, 1, 20), msg: 'A present for you', sent: BigInt(Date.now() + 9 * 864e5) * 10000n + 116444736000000000n }, { id: 2, sender: 'Mapler', mesos: 0, item: item(4010000, 1, 5), msg: '', sent: BigInt(Date.now() + 9 * 864e5) * 10000n + 116444736000000000n }], 0), { sel: 0 }),
    trade: () => traded(new TradeWin(wm)), playershop: () => lines(new PlayerShopWin(wm, { slot: 0, title: 'Cheap potions', items: sold, people: [me, mate(1), mate(2, 1), mate(3, 2)], merchant: false })), merchant: () => lines(new PlayerShopWin(wm, { slot: 1, title: 'Cheap potions', items: sold, people: [me, mate(2, 1), mate(3, 2)].map((p, i) => ({ ...p, slot: i + 1 })), merchant: true, owner: 'Friend', ownerName: 'Friend', sold: [], received: 0 })),
    charinfo: () => about(), 'charinfo.pet': () => { const w = about(); w.setPanel('pet'); return w; }, 'charinfo.taming': () => { const w = about(); w.setPanel('taming'); return w; }, 'charinfo.book': () => { const w = about(); w.setPanel('book'); return w; }, 'charinfo.item': () => { const w = about(); w.toggleSide('item'); return w; }, 'charinfo.wish': () => { const w = about(); w.toggleSide('wish'); return w; }, playermenu: () => new PlayerMenu(wm, { id: 10, name: 'Friend' }, 300, 200),
    memo: () => new MemoWin(wm, [{ id: 1, from: 'Friend', text: 'See you at the party quest!', time: Date.now(), fame: 0 }]), messenger: () => { const w = wm.wins.messenger || new MessengerWin(wm); w.tryAfter = () => { w.members = [{ ...me, me: true }, mate(1), mate(2, 1)]; w.myPos = 0; w.seated = true; lines(w); }; return w; }, maker: () => new MakerWin(wm), rps: () => new RpsWin(wm, 9000019), guildrank: () => new GuildRankWin(wm, ['Voyagers', 'Explorers', 'Night Owls', 'Snail Club'].map((name, i) => ({ name, gp: 5000 - 900 * i, emblem: {} }))),
    'omok.create': () => new MinigameCreateWin(wm, false, nothing), 'cards.create': () => new MinigameCreateWin(wm, true, nothing), omok: () => { const w = lines(new MinigameRoomWin(wm, room(1))); w.stones = [[7, 7, 1], [7, 8, 2], [8, 7, 1], [6, 7, 2]].map(([x, y, color]) => ({ x, y, color, anim: w.stoneAnim(color) })); return w; }, cards: () => { const w = lines(new MinigameRoomWin(wm, room(2))); w.cards = Array.from({ length: w.table.cols * (w.table.rows || 3) }, (_, i) => ({ id: i % 6, up: i % 5 === 0, flipAt: 0, pressed: false })); w.everTurn = true; return w; },
    guildbbs: () => { const w = wm.open('guildbbs'), at = BigInt(Date.now()) * 10000n + 116444736000000000n, t = (id, title, replies, icon) => ({ id, title, writer: 10, time: at, icon, replies }); if (w) { w.onPacket({ op: 'list', notice: t(0, 'Read this first', 1, 0), threads: [t(3, 'Zakum tonight?', 2, 1), t(2, 'Looking for scrolls', 0, 2)], total: 2 }); w.onPacket({ op: 'thread', thread: { ...t(3, 'Zakum tonight?', 0, 1), body: 'We start at eight.\nWho is coming?', replies: [{ id: 1, writer: 11, text: 'I am!', time: at }, { id: 2, writer: 12, text: 'Me too', time: at }] } }); } return w; },
    familytree: () => { const w = wm.open('familytree'), f = (id, name, level, job, senior, online = true) => ({ id, name, level, job, senior, online }); w?.setChart({ self: 1, counts: { '-1': 9 }, members: [f(20, 'Founder', 180, 112, 0), f(21, 'Grandpa', 170, 212, 20), f(22, 'Mapler', 150, 212, 21), f(1, 'Player', 120, 112, 22), f(23, 'Archer', 98, 311, 22, false), f(24, 'Friend', 90, 112, 1), f(25, 'Junior', 60, 110, 1), f(26, 'Tiny', 30, 100, 24), f(27, 'Little', 28, 200, 25)] }); return w; },
    family: () => { g.family ||= { name: 'Voyagers', message: 'Be kind to each other.', leader: 1, juniors: 1, maxJuniors: 2, rep: 1250, totalRep: 5400, todayRep: 30, used: {} }; if (!g.familyPrivileges?.length) g.familyPrivileges = [{ name: 'Family Reunion', cost: 300, limit: 1, desc: '[Target] Me\nTeleports you directly to a Family member.' }]; return wm.open('family'); },
  };
}
async function open(g, id) {
  const wm = g.windows, all = screens(g, wm);
  if (g.inCashShop) { await outOfShop(g); if (id === 'cashshop' || id === 'mts') await new Promise((r) => setTimeout(r, 50)); }
  // (one of the dialogs at a time)
  if (all[id] || wm.wins[id]) for (const w of [...wm.order]) if (!Object.values(wm.wins).includes(w)) wm.close(w);
  try {
    const own = all[id]?.();
    if (!own) { if (!all[id] && wm.wins[id]) wm.open(id); return !!all[id] || !!wm.wins[id]; }
    own.tryId = id;
    if (wm.order.includes(own)) { wm.raise(own); return true; }
    await g.assets.preload(own.frames?.() || []);
    wm.show(own, null);
    own.tryAfter?.();
    return true;
  } catch (e) { console.error(`${id} didn't open`, e); return false; }
}

// ---------------------------------------------------------------- picking a piece
let drawn = null, ctxOf = null;   // while pieces are picked: what this frame has drawn, and on which canvas
/** Has every drawing on the screen noted while pieces are picked. Before the game makes its canvas, which keeps the functions it finds. */
function noteDrawings() {
  const P = CanvasRenderingContext2D.prototype, picture = P.drawImage, text = P.fillText;
  const note = (ctx, x, y, w, h, key, t) => { const m = ctx.getTransform(), x0 = m.a * x + m.e, y0 = m.d * y + m.f, w0 = m.a * w, h0 = m.d * h; drawn.push({ x: Math.min(x0, x0 + w0), y: Math.min(y0, y0 + h0), w: Math.abs(w0), h: Math.abs(h0), key, text: t }); };
  P.drawImage = function (...a) {
    if (drawn && this === ctxOf) { const at = a.length > 5 ? 5 : 1; note(this, a[at], a[at + 1], a.length > 3 ? a[at + 2] : a[0].width, a.length > 3 ? a[at + 3] : a[0].height, a[0].lookKey, null); }
    return picture.apply(this, a);
  };
  P.fillText = function (...a) {
    if (drawn && this === ctxOf) { const w = this.measureText(a[0]).width, al = this.textAlign; note(this, al === 'center' ? a[1] - w / 2 : al === 'right' || al === 'end' ? a[1] - w : a[1], /top|hanging/.test(this.textBaseline) ? a[2] : a[2] - 10, w, 12, null, String(a[0])); }
    return text.apply(this, a);
  };
}
/**
 * Tells which piece is under the mouse, and the editor which one was clicked. `o`: { on: () => ({ ctx, canvas }), under(hits, px, py, e): what is
 * there ({ d: one of the drawings, ... }) or null, picked(u): what the editor is told of it }.
 */
function pickOn(o) {
  const mark = document.createElement('div');
  Object.assign(mark.style, { position: 'fixed', pointerEvents: 'none', outline: '2px solid #ffd400', background: 'rgba(255,212,0,0.16)', zIndex: 50, display: 'none' });
  document.body.append(mark);
  let on = false, last = [], at = null;
  const rect = () => { const c = o.on().canvas, r = c.getBoundingClientRect(); return { r, k: c.width / r.width }; };
  function under(e) { const { r, k } = rect(), px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k; return o.under(last.filter((d) => px >= d.x && py >= d.y && px < d.x + d.w && py < d.y + d.h && (d.key || d.text)), px, py, e); }
  function show() {
    const u = on && at ? under(at) : null;
    if (!u) { mark.style.display = 'none'; return; }
    const { r, k } = rect(), d = u.d;
    Object.assign(mark.style, { display: '', left: `${r.left + d.x / k}px`, top: `${r.top + d.y / k}px`, width: `${d.w / k}px`, height: `${d.h / k}px` });
  }
  for (const type of ['pointermove', 'pointerdown', 'pointerup', 'click', 'dblclick', 'contextmenu', 'wheel']) addEventListener(type, (e) => {
    if (!on) return;
    e.preventDefault(); e.stopImmediatePropagation(); at = e; show();
    const u = type === 'click' ? under(e) : null;
    if (u) tell({ ui: 'picked', ...o.picked(u), key: u.d.key || null, text: u.d.text || null });
  }, { capture: true, passive: false });
  return {
    set(v) { on = v; ctxOf = o.on().ctx; drawn = v ? [] : null; mark.style.display = 'none'; document.body.style.cursor = v ? 'crosshair' : ''; },
    /** A frame is done: the next is noted anew. */
    frame() { if (on) { ctxOf = o.on().ctx; last = drawn; drawn = []; show(); } },
  };
}
function picker(game) {
  function state(w) {
    const sb = game.statusBar, wm = game.windows;
    if (!w) return { cls: 'StatusBar', menu: sb.menu?.name || (typeof sb.menu === 'string' ? sb.menu : null), target: !!sb.targetMenu, chat: sb.chatState, size: [UI_W, UI_H], x: 0, y: 0 };
    return { cls: w.lookName || w.constructor.name, look: w.lookName, id: w.tryId || Object.keys(wm.wins).find((k) => wm.wins[k] === w) || null, tab: typeof w.tab === 'number' ? w.tab : null, part: w.lookPart || (w.petOpen ? 'pet' : null), detail: !!w.detail, macro: !!w.macroOpen, full: !!w.full, x: w.x, y: w.y };
  }
  const on = pickOn({
    on: () => game,
    /** The last thing drawn under a point, on a window or the bar. */
    under(hits, px, py, e) {
      const r = game.canvas.getBoundingClientRect(), ui = { x: (e.clientX - r.left) * UI_W / r.width, y: (e.clientY - r.top) * UI_H / r.height }, w = game.windows.top(ui.x, ui.y), d = hits[hits.length - 1];
      return !d || (!w && !game.statusBar.contains(ui.x, ui.y) && !(d.key || '').startsWith('UI/')) ? null : { d, w, ui };
    },
    picked: (u) => { const s = state(u.w); return { ...s, dx: u.ui.x - s.x, dy: u.ui.y - s.y }; },
  });
  return { ...on, state };
}

/** The frame put away by the editor (another tab, or Edit): nothing is drawn then, and nothing sounds. */
/** Told to by the editor, when it isn't looked at (it is still on the page then): no frame is drawn till it is again. */
function restWhenTold() {
  const next = requestAnimationFrame.bind(globalThis), stop = cancelAnimationFrame.bind(globalThis), held = new Map();
  let resting = false, n = 0;
  globalThis.requestAnimationFrame = (fn) => { if (!resting) return next(fn); held.set(--n, fn); return n; };
  globalThis.cancelAnimationFrame = (id) => { if (!held.delete(id)) stop(id); };
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.ui !== 'rest') return;
    resting = !!e.data.on;
    if (!resting) { const all = [...held.values()]; held.clear(); all.forEach((fn) => next(fn)); }
  });
}
function quietWhenHidden() {
  let last = performance.now(), was = null;
  (function beat() { last = performance.now(); if (was) { music.setMuted(was[0]); sfx.setMuted(was[1]); was = null; } requestAnimationFrame(beat); })();
  setInterval(() => { if (!was && performance.now() - last > 1200) { was = [music.muted, sfx.muted]; music.setMuted(true); sfx.setMuted(true); } }, 400);
}
// ---------------------------------------------------------------- the page
export async function tryUi(from, preload, hooks) {
  restWhenTold();
  assets = from;
  if (LOGIN) { quietWhenHidden(); await tryLogin(assets, hooks, { wear, tell, noteDrawings, pickOn }); return; }
  hooks.onLoading(true, MAPS ? 'Loading the map...' : 'Loading the interface...');
  const files = MAPS ? filesFrom(assets, tell) : null;
  let given = null, game = null, picks = null;
  const waiting = [];
  addEventListener('message', async (e) => {
    if (e.source !== parent || !e.data?.ui) return;
    const m = e.data;
    if (m.ui === 'rest') return;
    if (m.ui === 'file') { files?.answer(m); return; }
    if (m.ui === (MAPS ? 'map' : 'look') && given) { given(m); given = null; return; }
    if (!game) { waiting.push(m); return; }
    act(m);
  });
  async function act(m) {
    if (m.ui === 'map') {
      files?.forget(); files?.name(m.id, m.name);
      const ok = await goTo(game, Number(m.id), m.at, m.again);
      tell({ ui: 'went', id: m.id, ok });
    } else if (m.ui === 'where') tell({ ui: 'where', id: game.map?.id, x: game.player.x, y: game.player.y, cam: { x: game.cam.x, y: game.cam.y, w: game.cam.w, h: game.cam.h } });
    else if (m.ui === 'look') {
      if (await wear(m)) { const typed = game.statusBar.chat.el.style; typed.color = typed.caretColor = typedIn('StatusBar', '#000'); for (const w of game.windows.order) { for (const f of w.textFields?.() || []) f.wears = null; game.windows.fit(w); } tell({ ui: 'worn' }); } else tell({ ui: 'again', open: opened() });
    } else if (m.ui === 'open') tell({ ui: 'opened', id: m.id, ok: await open(game, m.id) });
    else if (m.ui === 'class') {
      // (the Skills window as someone of that job has it)
      const w = game.windows.wins.skill;
      game.stats.job = m.job; await game.skills.loadJob(m.job); w.book = null;
      if (game.windows.order.includes(w)) w.onOpen();
    } else if (m.ui === 'pick') picks.set(!!m.on);
    else if (m.ui === 'top') tell({ ui: 'top', ...picks.state([...game.windows.order].reverse().find((w) => w !== game.windows.wins.minimap && w.constructor.name !== 'QuestAlarmWin') || null) });
    else if (m.ui === 'close') for (const w of [...game.windows.order]) if (w !== game.windows.wins.minimap) game.windows.close(w);
  }
  const opened = () => game.windows.order.map((w) => [Object.keys(game.windows.wins).find((k) => game.windows.wins[k] === w), w.x, w.y]).filter(([k]) => k);
  // the look from the editor, or after a while (or by itself) the one that is published
  const m = parent === window ? null : await new Promise((r) => { given = r; tell({ ui: 'waiting', custom: Object.keys(config.custom).filter((k) => k.startsWith('UI/')) }); setTimeout(() => r(null), 20000); });
  given = null;
  if (m && !MAPS) await wear(m); else await loadLook(assets);
  if (MAPS && m) files.name(m.id, m.name);
  settings.fps = 'vsync'; settings.mobileUi = new URLSearchParams(location.search).has('phone');
  const e = entered(), s = e.info.stats, net = alone();
  if (MAPS) { e.mapId = s.mapId = Number(m?.id) || MAP; mapServer(net, assets, () => game, tell); }
  const look = new CharacterLook(assets, { skin: s.skin, face: s.face, hair: s.hair, gender: s.gender, equips: equippedIds(e.info.inventory.equipped) });
  await look.load();
  if (!MAPS) mates.push(...MATES.map((o) => Object.assign(new CharacterLook(assets, o), { ready: true })));
  await Promise.all(mates.map((l) => l.load()));
  await assets.preload([look, ...mates].flatMap((l) => lookCanvases(l, l === look ? preload : ['stand1', 'stand2'])));
  noteDrawings();
  game = window.game = new Game(document.getElementById('game-canvas'), assets, look, hooks, net);
  Object.assign(game, { server: location.hostname, worldId: 0, channel: 0, channelCount: 3, channelNames: [], gm: false, admin: 0, leave: nothing, account: { nexonCredit: 0, maplePoint: 0, prepaid: 0 } });
  game.hop = async (request, label, refused, fromShop) => { if (fromShop) await outOfShop(game); else game.windows.notice('There is one channel here: this is the interface by itself.'); };
  await game.goOnline(e, document.getElementById('ui-root'), 0);
  game.start();
  quietWhenHidden();
  net.emit('keymap', Object.fromEntries(Object.entries(KEYS).map(([k, [type, action]]) => [k, { type, action }])));
  net.emit('macros', [{ name: 'Rush', shout: false, skills: [1001004, 1001005, 0] }]);
  net.emit('buddies', PEOPLE.map((p) => ({ id: p.id, name: p.name, pending: false, channel: p.channel, group: 'Default Group', inShop: false })));
  picks = picker(game);
  const draw = game.windows.draw.bind(game.windows);
  game.windows.draw = (ctx) => { draw(ctx); picks.frame(); };
  hooks.onLoading(false);
  for (const [k, x, y] of m?.open || []) { const w = game.windows.open(k); if (w) { w.x = x; w.y = y; game.windows.fit(w); } }
  tell({ ui: 'ready' });
  for (const x of waiting.splice(0)) act(x);
}
