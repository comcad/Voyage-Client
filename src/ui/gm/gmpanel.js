/**
 * GM panel: an admin console for GMs, opened from the chat bar with /gmpanel (or /gm).
 *
 * No password. The panel asks the server for the character's GM level (!checkgm — a rank-0 command that
 * replies "GM level: N"; detectLevel below): a character below GM 1 is told the panel is for GMs and
 * nothing opens, and no answer at all keeps it closed too. Commands above the character's level stay
 * hidden, and every row is tagged with the rank the server requires,
 * so a GM only ever sees what they can run. Tabs:
 *   - Commands: the server commands the level allows, grouped by category, arguments as labelled fields,
 *     a Send button that puts the line out as chat ("@warp 100000000"); dangerous commands ask first.
 *   - Warp: warp by map id, or search every map's name (String/Map.img) and warp from the list. GM 2+.
 *   - Debug: live character, session and map info with one-click info commands. Above GM 6.
 *   - Log: what the panel has sent, with times.
 *
 * Commands go out exactly as typing them in the chat bar would (net.chat), so the server sees no
 * difference. Everything the panel shows is read from the game's own state.
 */
import { el, modal, toast } from '../kit/dom.js';
import { jobName } from '../../data/data.js';

const RECENT_KEY = 'voyage.gmpanel.recent'; // localStorage: the last warps
const CHECK_TIMEOUT = 4000;                 // !checkgm unanswered this long → level unknown, panel stays closed
const CHECK_RE = /GM level:\s*(\d+)/;       // CheckGmCommand's fixed reply format
const WARP_MIN_LEVEL = 2;                   // !warp is a level-2 command — the Warp tab shows at this level and above
const DEBUG_MIN_LEVEL = 7;                  // the Debug tab shows above GM level 6

/**
 * Asks the server for a character's GM level: sends @checkgm (rank 0 — the USER heading '@', which
 * isCommand passes for every character; '!' is only command-treated from GM 2 up — replies
 * "GM level: N" as a yellow message) and reads the answer off the wire. The reply does not travel on
 * one stream: yellowMessage goes out as SET_WEEK_EVENT_MESSAGE → the session's
 * 'yellowTip'(again, text, extra) event; dropMessage goes out as SERVERMESSAGE → 'notice'({type, msg});
 * plain chat → 'chat'({text}). ChannelSession has no addEventListener — it dispatches to its handler
 * object — so the check wraps those three handler methods, reads the text, and hands every event on
 * to the game untouched. Resolves the level (0..6), or null when no answer arrives (server without
 * the command, jail, silence, no handler). The GM panel asks on every open (nothing cached); the
 * /fps tools' GM gate asks on every use. `game` is the game object (the chat class's `this`).
 */
export function probeGmLevel(game) {
  return new Promise((resolve) => {
    const net = game.net;
    if (!net || typeof net.chat !== 'function' || !net.h || typeof net.h !== 'object') { resolve(null); return; }
    const STREAMS = ['yellowTip', 'notice', 'chat'];
    const originals = {};
    const seen = [];   // what the streams did carry — for the console when no answer matches
    let settled = false, timer = 0;
    const onEvent = (stream, args) => {
      if (settled) return;
      const text = stream === 'yellowTip' ? String(args[1] ?? '')
        : stream === 'notice' ? String(args[0]?.msg ?? '')
        : String(args[0]?.text ?? '');
      if (text) { seen.push(`${stream}: ${text.slice(0, 80)}`); if (seen.length > 6) seen.shift(); }
      const m = CHECK_RE.exec(text);
      if (m) finish(parseInt(m[1], 10));
    };
    const finish = (lvl) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (lvl == null) console.warn('[gmpanel] @checkgm got no usable answer; the streams carried:', seen);
      for (const stream of STREAMS) {
        const orig = originals[stream];
        if (typeof orig === 'function') net.h[stream] = orig; else delete net.h[stream];
      }
      resolve(lvl);
    };
    for (const stream of STREAMS) {
      originals[stream] = net.h[stream];
      const orig = originals[stream];
      net.h[stream] = (...args) => { onEvent(stream, args); if (typeof orig === 'function') orig(...args); };
    }
    net.chat('@checkgm');   // the USER heading: isCommand passes '@' for every character
    timer = setTimeout(() => finish(null), CHECK_TIMEOUT);   // silence → unknown; callers fail closed
  });
}

/**
 * The server's own rank for every command (CommandsExecutor's addCommand(name, rank, class) registrations:
 * the GM level a character needs, 0 = any player). A GM only sees the commands their level allows, and
 * every row is tagged with its rank.
 */
const RANKS = {"help":0,"commands":0,"droplimit":0,"time":0,"credits":0,"uptime":0,"gacha":0,"dispose":0,"changel":0,"equiplv":0,"showrates":0,"rates":0,"online":0,"gm":0,"reportbug":0,"points":0,"joinevent":0,"leaveevent":0,"ranks":0,"str":0,"dex":0,"int":0,"luk":0,"enableauth":0,"toggleexp":0,"mylawn":0,"bosshp":0,"mobhp":0,"whatdropsfrom":1,"whodrops":1,"buffme":1,"goto":1,"recharge":2,"whereami":2,"hide":2,"unhide":2,"sp":2,"ap":2,"empowerme":2,"buffmap":2,"buff":2,"bomb":2,"dc":2,"cleardrops":2,"clearslot":2,"clearsavelocs":2,"warp":2,"warphere":2,"summon":2,"warpto":2,"reach":2,"follow":2,"gmshop":2,"heal":2,"item":2,"drop":2,"level":2,"levelpro":2,"setslot":2,"setstat":2,"maxstat":2,"maxskill":2,"resetskill":2,"search":2,"jail":2,"unjail":2,"job":2,"unbug":2,"id":2,"gachalist":0,"loot":0,"mobskill":0,"debuff":3,"fly":3,"spawn":3,"mutemap":3,"checkdmg":3,"inmap":3,"reloadevents":3,"reloaddrops":3,"reloadportals":3,"reloadmap":3,"reloadshops":3,"hpmp":3,"maxhpmp":3,"music":3,"monitor":3,"monitors":3,"ignore":3,"ignored":3,"pos":3,"togglecoupon":3,"togglewhitechat":3,"fame":3,"givenx":3,"givevp":3,"givems":3,"giverp":3,"expeds":3,"kill":3,"seed":3,"maxenergy":3,"killall":3,"notice":3,"rip":3,"openportal":3,"closeportal":3,"pe":3,"startevent":3,"endevent":3,"startmapevent":3,"stopmapevent":3,"online2":3,"ban":3,"unban":3,"healmap":3,"healperson":3,"hurt":3,"killmap":3,"night":3,"npc":3,"face":3,"hair":3,"startquest":3,"completequest":3,"resetquest":3,"timer":3,"timermap":3,"timerall":3,"warpmap":3,"warparea":3,"servermessage":4,"proitem":4,"seteqstat":4,"exprate":4,"mesorate":4,"droprate":4,"bossdroprate":4,"questrate":4,"travelrate":4,"fishrate":4,"itemvac":4,"forcevac":4,"zakum":4,"horntail":4,"pinkbean":4,"pap":4,"pianus":4,"cake":4,"playernpc":4,"playernpcremove":4,"pnpc":4,"pnpcremove":4,"pmob":4,"pmobremove":4,"debug":5,"set":5,"showpackets":5,"showmovelife":5,"showsessions":5,"iplist":5,"setgmlevel":6,"warpworld":6,"saveall":6,"dcall":6,"mapplayers":6,"getacc":6,"shutdown":6,"clearquestcache":6,"clearquest":6,"supplyratecoupon":6,"spawnallpnpcs":6,"eraseallpnpcs":6,"addchannel":6,"addworld":6,"removechannel":6,"removeworld":6,"devtest":6};

/**
 * The level check: !checkgm is registered at rank 0 (CommandsExecutor's registerLv0Commands), so every
 * character can ask, and it answers "GM level: N" from the character's own gm level — the same value
 * the server enforces command ranks with. One request, one fixed-format answer: no guessing.
 */

// ---------------------------------------------------------------- the command list
/** A command: c('warp', 'Warp to a map', N('map id')) — args are [label, default] pairs; danger asks first. */
/**
 * A command definition. Args are variadic: each is a [label, default] pair (from N()/T()), or a LIST of such pairs,
 * and a trailing boolean sets the danger flag. (Older callers passed one array; both shapes are accepted.)
 */
const c = (cmd, desc, ...rest) => {
  let danger = false;
  const args = [];
  for (const r of rest) {
    if (typeof r === 'boolean') { danger = r; continue; }
    if (!Array.isArray(r)) continue;
    if (Array.isArray(r[0])) args.push(...r);   // a list of [label, def] pairs
    else args.push(r);                           // a single [label, def] pair
  }
  return { cmd, desc, args: args.length ? args : null, danger };
};
/** A numeric argument field with its default ('' = leave blank). */
const N = (label, def = '') => [label, def];
/** A free-form text argument field. */
const T = (label = 'text', def = '') => [label, def];

/** Every command the dev server's handbook lists, by category. Descriptions are the handbook's. */
const SECTIONS = [
  { name: 'Character', cmds: [
    c('heal', 'Fully heal your HP/MP'),
    c('recharge', 'Recharge and refill all USE items'),
    c('sp', 'Set available SP', N('SP')),
    c('ap', 'Set available AP', N('AP')),
    c('level', 'Set your level', N('level')),
    c('levelpro', 'Set your level, one by one', N('level')),
    c('job', 'Change job', N('job id')),
    c('setstat', 'Set all primary stats to a value', N('value')),
    c('maxstat', 'Max out all character stats'),
    c('maxskill', 'Max out all job skills'),
    c('resetskill', 'Set all skill levels to 0'),
    c('setslot', 'Set inventory slots in all tabs', N('slots')),
    c('empowerme', 'Activate all useful buffs'),
    c('buffme', 'Activate GM buffs on self'),
    c('buff', 'Activate a buff', N('skill id')),
    c('mobskill', 'Apply a mob skill to all mobs on the map', N('skill id'), N('level')),
    c('unbug', 'Unbug self'),
    c('hide', 'Hide from players'),
    c('unhide', 'Toggle hide'),
    c('fly', 'Enable/disable fly'),
    c('gmshop', 'Open the GM shop'),
    c('id', 'Search in handbook', T('search')),
    c('search', 'Search String.wz', T('search')),
    c('loot', 'Loot all items that belong to you'),
    c('str', 'Assign AP into STR'), c('dex', 'Assign AP into DEX'),
    c('int', 'Assign AP into INT'), c('luk', 'Assign AP into LUK'),
    c('toggleexp', 'Toggle exp gain'),
  ] },
  { name: 'Items & spawns', cmds: [
    c('item', 'Spawn an item into your inventory', N('item id'), N('qty', 1)),
    c('drop', 'Spawn an item onto the ground', N('item id'), N('qty', 1)),
    c('spawn', 'Spawn mob(s) at your location', N('mob id'), N('qty', 1)),
    c('npc', 'Spawn an NPC at your location', N('npc id')),
    c('proitem', 'Spawn an item with custom stats', T('arguments')),
    c('cleardrops', 'Clear drops by a player', T('player name')),
    c('clearslot', 'Clear all items in an inventory tab', N('tab')),
    c('clearsavelocs', 'Clear saved locations for a player'),
  ] },
  { name: 'Map', cmds: [
    c('killall', 'Kill all mobs in the map'),
    c('healmap', 'Heal all HP/MP of all players in the map'),
    c('buffmap', 'Give GM buffs to the whole map'),
    c('itemvac', 'Loot all drops on the map'),
    c('forcevac', 'Loot all drops on the map (force)'),
    c('whereami', 'Show info about objects on the current map'),
    c('pos', 'Show current position and foothold'),
    c('inmap', 'Show all players in the map'),
    c('mapplayers', 'Show all players on the map'),
    c('bosshp', 'Show HP of bosses on the current map'),
    c('mobhp', 'Show HP of mobs on the current map'),
    c('droplimit', 'Check drop limit of the current map'),
    c('night', 'Set sky background to black'),
    c('mutemap', 'Toggle mute players in the map'),
    c('seed', 'Drop all seeds inside Henesys PQ'),
    c('music', 'Play a song', T('track')),
    c('openportal', 'Open a portal on the map', N('portal')),
    c('closeportal', 'Close a portal', N('portal')),
    c('warpmap', 'Warp all characters on the map', N('map id')),
    c('warparea', 'Warp all nearby players', N('map id')),
    c('maxenergy', 'Set dojo energy to max'),
    c('togglecoupon', 'Toggle a coupon'),
    c('togglewhitechat', 'Toggle white GM chat'),
    c('reloadevents', 'Reload all event data'),
    c('reloaddrops', 'Reload all drop data'),
    c('reloadportals', 'Reload all portal scripts'),
    c('reloadmap', 'Reload the map'),
    c('reloadshops', 'Reload popup shops and NPC shops'),
    c('startevent', 'Start an event on the map', T('arguments')),
    c('endevent', 'Close entry for an ongoing event'),
    c('startmapevent', 'Start a classic event on the map', T('arguments')),
    c('stopmapevent', 'Stop an ongoing classic event'),
  ] },
  { name: 'Bosses', cmds: [
    c('zakum', 'Spawn Zakum at your location'),
    c('horntail', 'Spawn Horntail at your location'),
    c('pinkbean', 'Spawn Pink Bean at your location'),
    c('pap', 'Spawn Papulatus at your location'),
    c('pianus', 'Spawn Pianus (R) at your location'),
    c('cake', 'Spawn a Cake boss with set HP', N('HP')),
  ] },
  { name: 'Players', cmds: [
    c('dc', 'Disconnect a player', T('name')),
    c('jail', 'Move a player to the jail', T('name')),
    c('unjail', 'Free a player from jail', T('name')),
    c('summon', 'Move a player to your location', T('name')),
    c('warphere', 'Move a player to your location', T('name')),
    c('warpto', 'Warp to a player', T('name')),
    c('reach', 'Warp to a player', T('name')),
    c('follow', 'Warp to a player (follow)', T('name')),
    c('bomb', 'Bomb a player, dealing damage', T('name')),
    c('hurt', 'Nearly kill a player', T('name')),
    c('kill', 'Kill a player', T('name')),
    c('killmap', 'Kill all players in the map', null, true),
    c('healperson', 'Heal all HP/MP of a player', T('name')),
    c('checkdmg', 'Show stats and damage of a player', T('name')),
    c('debuff', 'Put a debuff on all nearby players', T('arguments')),
    c('face', 'Change face', N('face')),
    c('hair', 'Change hair', N('hair')),
  ] },
  { name: 'Give & fame', cmds: [
    c('givems', 'Give mesos', N('amount')),
    c('givenx', 'Give NX', N('amount')),
    c('giverp', 'Give reward points', N('amount')),
    c('givevp', 'Give vote points', N('amount')),
    c('fame', 'Set fame value', T('arguments')),
    c('points', 'Show point total'),
  ] },
  { name: 'Timers & quests', cmds: [
    c('timer', 'Set a timer on a player', T('player'), N('seconds', 60)),
    c('timermap', 'Set a timer on all players in the map', N('seconds', 60)),
    c('timerall', 'Set a server-wide timer', N('seconds', 60)),
    c('startquest', 'Start a quest', N('quest id')),
    c('completequest', 'Complete an active quest', N('quest id')),
    c('resetquest', 'Reset a completed quest', N('quest id')),
    c('joinevent', 'Join an active event'),
    c('leaveevent', 'Leave an active event'),
    c('expeds', 'Show all ongoing boss expeditions'),
  ] },
  { name: 'Server & info', cmds: [
    c('notice', 'Send a blue message to everyone', T('message')),
    c('rip', 'Send a RIP notice', T('message')),
    c('servermessage', 'Set the scrolling server message', T('message')),
    c('online', 'Show all online players'),
    c('online2', 'Show all online players'),
    c('uptime', 'Show server online time'),
    c('time', 'Show current server time'),
    c('credits', 'Show credits'),
    c('rates', 'Show your rates'),
    c('showrates', 'Show all world/character rates'),
    c('ranks', 'Show player rankings'),
    c('help', 'Show available commands'),
    c('commands', 'Show available commands'),
    c('showpackets', 'Toggle showing received packets'),
    c('showmovelife', 'Toggle showing move life'),
    c('showsessions', 'Show online sessions'),
    c('iplist', 'Show IP of all players'),
    c('monitor', 'Toggle monitored packet logging of a character'),
    c('monitors', 'Show all monitored characters'),
    c('ignore', 'Toggle ignore from auto-ban alerts'),
    c('ignored', 'Show all ignored characters'),
    c('saveall', 'Save all characters'),
    c('gacha', 'Show gachapon rewards'),
    c('gachalist', 'Show gachapon rewards list'),
    c('equiplv', 'Show levels of all equipped items'),
    c('changel', 'Change language'),
    c('dispose', 'Dispose to fix NPC chat'),
    c('mylawn', 'Claim ownership of the current map'),
    c('reportbug', 'Send a bug report', T('report')),
    c('gm', 'Message the game masters', T('message')),
  ] },
  { name: 'World rates', cmds: [
    c('exprate', 'Set world exp rate', N('rate')),
    c('mesorate', 'Set world meso rate', N('rate')),
    c('droprate', 'Set world drop rate', N('rate')),
    c('bossdroprate', 'Set world boss drop rate', N('rate')),
    c('questrate', 'Set world quest rate', N('rate')),
    c('travelrate', 'Set world travel rate', N('rate')),
    c('fishrate', 'Set fishing rate', N('rate')),
  ] },
  { name: 'Admin', cmds: [
    c('setgmlevel', 'Set GM level of a player', T('name'), N('level'), true),
    c('warpworld', 'Warp to a different world', N('world'), true),
    c('ban', 'Ban a player', T('name'), true),
    c('unban', 'Unban a player', T('name'), true),
    c('shutdown', 'Shut down the server', null, true),
    c('dcall', 'Disconnect all players', null, true),
    c('addchannel', 'Add a new channel to a world', N('channel')),
    c('addworld', 'Add a new world', N('world')),
    c('removechannel', 'Remove a channel from a world', N('channel'), true),
    c('removeworld', 'Remove a world', N('world'), true),
    c('getacc', 'Show account name of an online player', T('name')),
    c('clearquest', 'Clear cache of a quest', N('quest id')),
    c('clearquestcache', 'Clear all quest cache'),
    c('supplyratecoupon', 'Set coupon availability in the Cash Shop'),
    c('spawnallpnpcs', 'Spawn player NPCs of all existing players'),
    c('eraseallpnpcs', 'Remove all player NPCs'),
    c('playernpc', 'Spawn a player NPC of an online player', T('name')),
    c('playernpcremove', 'Remove a player NPC', T('name')),
    c('pnpc', 'Spawn a permanent NPC at your location', N('npc id')),
    c('pnpcremove', 'Remove a permanent NPC on the map', N('npc id')),
    c('pmob', 'Spawn a permanent mob at your location', N('mob id')),
    c('pmobremove', 'Remove permanent mobs of the same type', N('mob id')),
    c('seteqstat', 'Set stats of all equips in inventory', T('arguments')),
    c('pe', 'Handle synthesized packets from a file', T('file'), true),
    c('debug', 'Show a debug message', T('message')),
    c('set', 'Store a value in an array (testing)', T('arguments')),
    c('devtest', 'Run devtest.js', null, true),
  ] },
];

// ---------------------------------------------------------------- the panel
export class GmPanel {
  /** game: the Game (chat's `this`); the panel reads its state and sends its commands through its net. */
  constructor(game) {
    this.g = game;
    this.root = null; this.tab = 'commands';
    this.entries = [];          // the log: {t, line}
    this.timer = 0;             // the Debug tab's refresh
    this.maps = null;           // String/Map.img flattened, once loaded: [{id, name}]
    this.filter = '';
    this.lvl = undefined;       // the character's GM level: undefined = not worked out yet
    this.detecting = false;
    this.lvlNode = null;
  }

  // ---------------------------------------------------------------- opening
  /** /gmpanel: close when open, otherwise ask the server for the GM level and open for GMs. */
  toggle() {
    if (this.root && !this.root.classList.contains('gmp-hidden')) this.close();
    else this.requestOpen();
  }
  async requestOpen() {
    if (this.detecting) return;
    // The level is asked of the server on EVERY open — nothing is cached, so promotions and
    // demotions apply immediately. The cost is one @checkgm round trip per open.
    this.detecting = true;
    this.setStrip('checking your GM level with the server…');
    let lvl = null;
    try { lvl = await this.detectLevel(); } catch { lvl = null; }
    this.detecting = false;
    this.lvl = lvl;
    this.updateLvlBadge();
    if (lvl == null) {
      // Fail closed: no confirmed level keeps the panel shut (server without !checkgm, jail, silence) —
      // the old fail-open is what let every player open it. The notice says what to do about it.
      this.say('GM panel: the server did not confirm your GM level — update the server, then type /gmpanel again.');
      this.setStrip('GM level unconfirmed — panel stays closed');
      return;
    }
    if (lvl < 1) {
      console.info(`[gmpanel] ${this.g.player?.name || '?'}: GM level ${lvl} (@checkgm answer) — panel stays closed`);
      this.say('The GM panel is for GMs only.');
      this.setStrip('not a GM — panel stays closed');
      return;
    }
    this.build();
    this.root.classList.remove('gmp-hidden');
    this.selectTab(this.tab);   // re-render: which commands show depends on the current level
    this.refresh();
  }
  close() { this.root?.classList.add('gmp-hidden'); this.stopDebug(); }
  say(m) { if (typeof this.g.notice === 'function') this.g.notice(m); else this.g.hud?.message?.(m); }
  setStrip(t) { if (this.strip) this.strip.textContent = t; }
  /** The shared @checkgm probe — see probeGmLevel; the panel and the /fps GM gate both use it. */
  detectLevel() { return probeGmLevel(this.g); }
  /** Re-probe the server and re-render (the ↻ button). Every open already re-probes; nothing is cached. */
  reprobe() { this.requestOpen(); }
  updateLvlBadge() { if (this.lvlNode) this.lvlNode.textContent = this.lvl == null ? 'GM ?' : `GM ${this.lvl}`; }

  // ---------------------------------------------------------------- building
  build() {
    if (this.root) return;
    injectCss();
    const tabs = el('div', { class: 'gmp-tabs' },
      ...[['commands', 'Commands'], ['warp', 'Warp'], ['debug', 'Debug'], ['log', 'Log']].map(([id, label]) =>
        el('button', { class: 'gmp-tab', 'data-tab': id, onclick: () => this.selectTab(id) }, label)));
    this.lvlNode = el('span', { class: 'gmp-lvl', title: 'the GM level the server\'s own rank checks allow — commands above it stay hidden' }, this.lvl == null ? 'GM ?' : `GM ${this.lvl}`);
    this.root = el('div', { class: 'gmp gmp-hidden', id: 'gmpanel' },
      el('div', { class: 'gmp-head' },
        el('span', { class: 'gmp-title' }, 'GM PANEL'), tabs, this.lvlNode,
        el('button', { class: 'gmp-mini', title: 'Re-check the GM level with the server', onclick: () => this.reprobe() }, '↻'),
        el('button', { class: 'gmp-mini', title: 'Close', onclick: () => this.close() }, '✕')),
      el('div', { class: 'gmp-body' }),
      el('div', { class: 'gmp-strip' }, el('span', { class: 'gmp-strip-text' }, 'Ready.')));
    this.body = this.root.querySelector('.gmp-body');
    this.strip = this.root.querySelector('.gmp-strip-text');
    makeDraggable(this.root, this.root.querySelector('.gmp-head'));
    // keys inside the panel are the panel's: they never reach the game's hotkeys
    this.root.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' && !document.querySelector('.modal-overlay')) this.close();
    });
    document.body.append(this.root);
    this.selectTab(this.tab);
  }
  /** Whether a tab is available at the current GM level: Warp needs level 2+ (that is !warp's rank),
   *  Debug only above level 6. Commands and Log are always available. */
  tabAllowed(id) {
    const lvl = typeof this.lvl === 'number' ? this.lvl : 0;
    if (id === 'warp') return lvl >= WARP_MIN_LEVEL;
    if (id === 'debug') return lvl >= DEBUG_MIN_LEVEL;
    return true;
  }
  selectTab(id) {
    if (!this.tabAllowed(id)) id = 'commands';   // the level dropped under an open tab (↻ re-probe)
    this.tab = id;
    this.root.querySelectorAll('.gmp-tab').forEach((b) => {
      b.style.display = this.tabAllowed(b.dataset.tab) ? '' : 'none';
      b.classList.toggle('on', b.dataset.tab === id);
    });
    this.stopDebug();
    this.body.replaceChildren();
    if (id === 'commands') this.body.append(this.buildCommands());
    else if (id === 'warp') this.body.append(this.buildWarp());
    else if (id === 'debug') { this.body.append(this.buildDebug()); this.startDebug(); }
    else this.body.append(this.buildLog());
  }

  // ---------------------------------------------------------------- sending
  /** Puts a command line out as chat — exactly as typing it in the chat bar would. */
  send(line, note) {
    if (!this.g.net) { toast('Not connected to a channel.'); return false; }
    this.g.net.chat(line);
    this.log(`${new Date().toLocaleTimeString()}  ${line}`);
    this.strip.textContent = note || `sent ${line}`;
    return true;
  }
  /** Builds and sends one listed command, after a confirm when it is dangerous. Everything goes out with
   *  the '@' heading: isCommand only passes '!' for characters where isGM() is true, and isGM() is
   *  gmLevel > 1 — at GM level 1 a '!command' would fall through to plain chat. '@' passes for every
   *  character, and the server's own rank check (gmLevel < rank → deny) does the real gating. */
  async runCmd(def, inputs) {
    const args = (def.args || []).map((_, i) => inputs[i]?.value.trim() ?? '');
    let line = `@${def.cmd}` + (args.some((a) => a !== '') ? ' ' + args.filter((a) => a !== '').join(' ') : '');
    if (def.danger && !(await confirmSend(line))) return;
    this.send(line);
  }
  log(text) {
    this.entries.push({ t: Date.now(), text });
    if (this.entries.length > 300) this.entries.shift();
    if (this.tab === 'log') this.renderLog();
  }

  // ---------------------------------------------------------------- Commands tab
  buildCommands() {
    const wrap = el('div', { class: 'gmp-col' });
    const free = el('input', { class: 'gmp-free', placeholder: 'any command, e.g.  @warp 100000000  — press Enter to send' });
    const go = () => {
      let t = free.value.trim(); if (!t) return;
      t = '@' + t.replace(/^[!@]/, '');   // normalise the heading to '@' — see runCmd
      this.send(t); free.value = '';
    };
    free.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
    wrap.append(el('div', { class: 'gmp-freebox' }, free, el('button', { class: 'gmp-btn', onclick: go }, 'Send')));
    const search = el('input', { class: 'gmp-search', placeholder: 'filter commands…' });
    search.addEventListener('input', () => { this.filter = search.value.trim().toLowerCase(); this.renderCommandList(); });
    wrap.append(search);
    this.lvlHint = el('div', { class: 'gmp-hint' });
    wrap.append(this.lvlHint);
    this.cmdList = el('div', { class: 'gmp-cmdlist' });
    wrap.append(this.cmdList);
    this.renderCommandList();
    return wrap;
  }
  renderCommandList() {
    if (!this.cmdList) return;
    const f = this.filter;
    const cap = this.lvl;   // undefined/null: level unknown — show everything rather than hide working commands
    const allowed = (d) => cap == null || (RANKS[d.cmd] ?? 0) <= cap;
    let shown = 0, total = 0;
    this.cmdList.replaceChildren(...SECTIONS.map((sec) => {
      const cmds = sec.cmds.filter((d) => { total += 1; return allowed(d) && (!f || d.cmd.includes(f) || d.desc.toLowerCase().includes(f)); });
      shown += cmds.length;
      if (!cmds.length) return null;
      return el('div', { class: 'gmp-sec' },
        el('div', { class: 'gmp-secname' }, sec.name),
        ...cmds.map((def) => this.cmdRow(def)));
    }).filter(Boolean));
    if (this.lvlHint) this.lvlHint.textContent = cap == null
      ? `showing all ${total} commands — GM level not known`
      : `showing the ${shown} of ${total} commands a GM level ${cap} is allowed to run`;
  }
  cmdRow(def) {
    const inputs = [];
    const fields = (def.args || []).filter((a) => Array.isArray(a)).map(([label, dflt]) => { const i = el('input', { class: 'gmp-in', placeholder: label, value: String(dflt ?? '') }); inputs.push(i); return i; });
    const rank = RANKS[def.cmd] ?? 0;
    const row = el('div', { class: 'gmp-cmd' + (def.danger ? ' gmp-danger' : '') },
      el('code', { class: 'gmp-cmdname' }, `@${def.cmd}`),
      el('span', { class: 'gmp-rank', title: `the server requires GM level ${rank} for this command` }, String(rank)),
      el('span', { class: 'gmp-cmddesc' }, def.desc),
      ...fields,
      el('button', { class: 'gmp-btn', onclick: () => this.runCmd(def, inputs) }, 'Send'));
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter') row.querySelector('.gmp-btn').click(); });
    return row;
  }

  // ---------------------------------------------------------------- Warp tab
  buildWarp() {
    const wrap = el('div', { class: 'gmp-col' });
    const cur = this.g.map;
    wrap.append(el('div', { class: 'gmp-warpline' },
      el('span', { class: 'gmp-curmap' }, cur ? `Current: ${cur.id} — ${cur.name || ''}` : 'Current: —'),
      cur ? el('button', { class: 'gmp-btn', onclick: () => this.warpTo(cur.id) }, 'Warp here') : null));
    const idIn = el('input', { class: 'gmp-in gmp-wide', placeholder: 'map id, e.g. 100000000' });
    const warpBtn = el('button', { class: 'gmp-btn primary', onclick: () => this.warpTo(Number(idIn.value)) }, 'Warp');
    idIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') warpBtn.click(); });
    wrap.append(el('div', { class: 'gmp-warpline' }, idIn, warpBtn));
    const recents = this.recents();
    if (recents.length) wrap.append(el('div', { class: 'gmp-warpline gmp-recent' },
      el('span', { class: 'gmp-hint' }, 'Recent: '),
      ...recents.map((r) => el('button', { class: 'gmp-chip', onclick: () => this.warpTo(r.id) }, `${r.id}`))));
    const q = el('input', { class: 'gmp-search gmp-wide', placeholder: 'search map names (loads String/Map.img)…' });
    const results = el('div', { class: 'gmp-maplist' });
    let debounced = 0;
    q.addEventListener('input', () => {
      clearTimeout(debounced);
      debounced = setTimeout(async () => {
        const term = q.value.trim().toLowerCase();
        if (term.length < 2) { results.replaceChildren(); return; }
        results.replaceChildren(el('div', { class: 'gmp-hint' }, 'Searching…'));
        const maps = await this.mapNames();
        const hits = maps.filter((m) => m.name.toLowerCase().includes(term)).slice(0, 80);
        results.replaceChildren(...(hits.length ? hits.map((m) => el('div', { class: 'gmp-maprow' },
          el('span', {}, `${m.id} — ${m.name}`),
          el('button', { class: 'gmp-btn', onclick: () => this.warpTo(m.id) }, 'Warp')))
          : [el('div', { class: 'gmp-hint' }, 'No maps match.')]));
      }, 350);
    });
    wrap.append(q, results);
    return wrap;
  }
  async warpTo(id) {
    if (!id || Number.isNaN(id)) { toast('Enter a map id.'); return; }
    const name = (this.maps || []).find((m) => m.id === id)?.name;
    if (this.send(`@warp ${id}`, `warping to ${id}${name ? ` (${name})` : ''}`)) this.rememberWarp(id, name);
  }
  recents() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } }
  rememberWarp(id, name) {
    const list = [{ id, name: name || '' }, ...this.recents().filter((r) => r.id !== id)].slice(0, 8);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* */ }
  }
  /** Every map's [id, name], flattened from String/Map.img (its regions hold the maps), loaded once. */
  async mapNames() {
    if (this.maps) return this.maps;
    const str = await this.g.assets.json('String/Map.img').catch(() => null);
    const out = [];
    for (const region of Object.values(str || {})) {
      for (const [id, m] of Object.entries(region || {})) {
        if (m && typeof m === 'object' && m.mapName) out.push({ id: Number(id), name: m.streetName ? `${m.streetName} : ${m.mapName}` : String(m.mapName) });
      }
    }
    out.sort((a, b) => a.id - b.id);
    this.maps = out;
    return out;
  }

  // ---------------------------------------------------------------- Debug tab
  buildDebug() {
    const wrap = el('div', { class: 'gmp-col' });
    this.dbg = {
      who: kv('Character'), where: kv('Session'), stats: kv('Stats'), world: kv('World'),
    };
    wrap.append(...Object.values(this.dbg).map((n) => n.box));
    this.dbgPlayers = el('div', { class: 'gmp-deeps' }, el('div', { class: 'gmp-secname' }, `Players on the map (${this.g.others?.size || 0})`), el('div', { class: 'gmp-hint' }, '—'));
    this.dbgMobs = el('div', { class: 'gmp-deeps' }, el('div', { class: 'gmp-secname' }, 'Mobs on the map'), el('div', { class: 'gmp-hint' }, '—'));
    wrap.append(this.dbgPlayers, this.dbgMobs);
    const btn = (cmd, label) => el('button', { class: 'gmp-btn', onclick: () => this.send(`@${cmd}`) }, label || `@${cmd}`);
    wrap.append(el('div', { class: 'gmp-warpline' },
      btn('whereami'), btn('pos'), btn('inmap'), btn('online'), btn('mobhp'), btn('bosshp'), btn('showpackets'), btn('monitor')));
    return wrap;
  }
  startDebug() { this.stopDebug(); this.refresh(); this.timer = setInterval(() => this.refresh(), 500); }
  stopDebug() { if (this.timer) clearInterval(this.timer); this.timer = 0; }
  refresh() {
    if (!this.dbg || this.root?.classList.contains('gmp-hidden')) return;
    const g = this.g, s = g.stats || {}, p = g.player || {}, map = g.map;
    this.dbg.who.set('Name', p.name || '—', 'Id', p.id ?? '—', 'Level', s.level ?? '—', 'Job', s.job != null ? `${s.job} (${safeJobName(s.job)})` : '—');
    this.dbg.stats.set('HP', `${s.hp ?? '—'} / ${s.maxHp ?? '—'}`, 'MP', `${s.mp ?? '—'} / ${s.maxMp ?? '—'}`,
      'EXP', s.exp ?? '—', 'Meso', g.meso ?? '—', 'AP', s.ap ?? '—', 'SP', s.sp ?? '—', 'Fame', s.fame ?? '—');
    this.dbg.where.set('Server', g.server ?? '—', 'World', g.worldId ?? '—', 'Channel', g.channel ?? '—',
      'GM', g.gm ? 'yes' : 'no', 'GM lvl', this.lvl ?? '?', 'Admin', g.admin || 0, 'Buffs', (g.buffs || []).length);
    this.dbg.world.set('Map', map ? `${map.id}${map.name ? ` — ${map.name}` : ''}` : '—',
      'Position', map ? `${Math.round(p.x ?? 0)}, ${Math.round(p.y ?? 0)}` : '—', 'FPS', Math.round(g.fps || 0));
    const others = [...(g.others?.values() || [])];
    this.dbgPlayers.replaceChildren(el('div', { class: 'gmp-secname' }, `Players on the map (${others.length})`),
      ...(others.length ? others.map((o) => el('div', { class: 'gmp-hint' }, `${o.name}  lv.${o.level ?? '?'}  ${o.job != null ? safeJobName(o.job) : ''}`))
        : [el('div', { class: 'gmp-hint' }, '—')]));
    const mobs = (map?.life || []).filter((e) => e.kind === 'Mob' || (e.spawn?.id ?? 0) >= 9000000);
    this.dbgMobs.replaceChildren(el('div', { class: 'gmp-secname' }, `Mobs on the map (${mobs.length})`),
      ...(mobs.length ? mobs.slice(0, 12).map((e) => el('div', { class: 'gmp-hint' }, `${e.name || e.spawn?.id || '?'}`))
        : [el('div', { class: 'gmp-hint' }, '—')]));
  }

  // ---------------------------------------------------------------- Log tab
  buildLog() {
    const wrap = el('div', { class: 'gmp-col' });
    this.logPre = el('pre', { class: 'gmp-logpre' });
    wrap.append(el('div', { class: 'gmp-warpline' },
      el('button', { class: 'gmp-btn', onclick: () => { this.entries.length = 0; this.renderLog(); } }, 'Clear'),
      el('span', { class: 'gmp-hint' }, 'every command the panel sent this session')),
      this.logPre);
    this.renderLog();
    return wrap;
  }
  renderLog() { if (this.logPre) this.logPre.textContent = this.entries.map((e) => e.text).join('\n') || '(nothing sent yet)'; }
}

// ---------------------------------------------------------------- little helpers
function kv(title) {
  const box = el('div', { class: 'gmp-kvbox' }, el('div', { class: 'gmp-secname' }, title), el('div', { class: 'gmp-kvs' }));
  const ks = box.querySelector('.gmp-kvs');
  return { box, set(...pairs) { ks.replaceChildren(...pairs.map((v, i) => i % 2 ? el('span', { class: 'gmp-kvv' }, String(v)) : el('span', { class: 'gmp-kvk' }, String(v)))); } };
}
function safeJobName(job) { try { return jobName(job); } catch { return `Job ${job}`; } }
async function confirmSend(line) {
  const i = await modal({ title: 'GM command', body: `Send "${line}"?`, buttons: ['Send', 'Cancel'] });
  return i === 0;
}
/** Drags a window by its header (pointer events; the game canvas never sees these). */
function makeDraggable(root, head) {
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = root.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => { root.style.left = `${Math.max(-r.width + 60, Math.min(innerWidth - 40, ev.clientX - dx))}px`; root.style.top = `${Math.max(0, Math.min(innerHeight - 30, ev.clientY - dy))}px`; root.style.right = 'auto'; root.style.bottom = 'auto'; };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
    e.preventDefault();
  });
}
let cssDone = false;
function injectCss() {
  if (cssDone || document.getElementById('gmpanel-css')) { cssDone = true; return; }
  cssDone = true;
  const css = `
.gmp { position: fixed; top: 60px; right: 24px; width: 760px; max-width: calc(100vw - 24px); z-index: 150;
  display: flex; flex-direction: column; background: rgba(16,14,20,0.96); color: #e8e2d0;
  border: 2px solid #8b7a55; border-radius: 8px; box-shadow: 0 10px 40px rgba(0,0,0,0.7);
  font: 12px/1.45 -apple-system, "Segoe UI", system-ui, Arial, sans-serif; }
.gmp.gmp-hidden { display: none; }
.gmp-head { display: flex; align-items: center; gap: 10px; padding: 7px 10px; background: linear-gradient(#3a2f1d, #2a2115);
  border-bottom: 1px solid #8b7a55; border-radius: 6px 6px 0 0; cursor: move; user-select: none; }
.gmp-title { font-weight: 700; letter-spacing: 2px; color: #f0d98c; }
.gmp-tabs { display: flex; gap: 4px; flex: 1; }
.gmp-tab { background: #241d12; color: #cfc6ae; border: 1px solid #5c4f33; border-radius: 4px; padding: 3px 12px; cursor: pointer; font: inherit; }
.gmp-tab.on { background: #6b551f; color: #fff3cf; border-color: #a8893c; }
.gmp-mini { background: none; border: none; color: #cfc6ae; cursor: pointer; font-size: 13px; padding: 2px 5px; }
.gmp-mini:hover { color: #fff; }
.gmp-body { padding: 10px; max-height: min(70vh, 640px); overflow-y: auto; }
.gmp-col { display: flex; flex-direction: column; gap: 8px; }
.gmp-freebox, .gmp-warpline { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.gmp-free, .gmp-search { flex: 1; min-width: 200px; background: #14110c; color: #efe9d8; border: 1px solid #5c4f33; border-radius: 4px; padding: 5px 8px; font: inherit; }
.gmp-in { width: 90px; background: #14110c; color: #efe9d8; border: 1px solid #5c4f33; border-radius: 4px; padding: 4px 6px; font: inherit; }
.gmp-in.gmp-wide { flex: 1; min-width: 160px; width: auto; }
.gmp-btn { background: linear-gradient(#5a4a26, #443718); color: #f5ecd2; border: 1px solid #8b7a55; border-radius: 4px; padding: 4px 10px; cursor: pointer; font: inherit; white-space: nowrap; }
.gmp-btn:hover { background: linear-gradient(#6d5a2e, #55451d); }
.gmp-btn.primary { background: linear-gradient(#7a6226, #5d4a1a); }
.gmp-chip { background: #241d12; color: #e8d9a0; border: 1px solid #5c4f33; border-radius: 10px; padding: 2px 10px; cursor: pointer; font: inherit; }
.gmp-sec { margin-top: 4px; }
.gmp-secname { font-weight: 700; color: #f0d98c; letter-spacing: 1px; margin: 6px 0 4px; border-bottom: 1px solid #4a3f28; padding-bottom: 2px; }
.gmp-cmd { display: flex; gap: 6px; align-items: center; padding: 3px 4px; border-radius: 4px; }
.gmp-cmd:hover { background: rgba(255,240,200,0.06); }
.gmp-cmdname { color: #9fd4ff; font-family: ui-monospace, Consolas, monospace; min-width: 130px; }
.gmp-cmddesc { color: #b8b09a; flex: 1; }
.gmp-cmd.gmp-danger .gmp-cmdname { color: #ff9f7a; }
.gmp-cmdlist { display: flex; flex-direction: column; }
.gmp-maplist, .gmp-deeps { background: rgba(0,0,0,0.25); border: 1px solid #3a3222; border-radius: 6px; padding: 6px 8px; max-height: 220px; overflow-y: auto; }
.gmp-maprow { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 2px 0; }
.gmp-kvbox { background: rgba(0,0,0,0.25); border: 1px solid #3a3222; border-radius: 6px; padding: 6px 8px; }
.gmp-kvs { display: grid; grid-template-columns: 90px 1fr 90px 1fr; gap: 2px 8px; }
.gmp-kvk { color: #9a917a; }
.gmp-kvv { color: #efe9d8; font-family: ui-monospace, Consolas, monospace; }
.gmp-hint { color: #8d8570; font-size: 11px; }
.gmp-curmap { color: #cfe8a0; }
.gmp-logpre { background: #0c0a07; border: 1px solid #3a3222; border-radius: 6px; padding: 8px; margin: 0; min-height: 200px;
  max-height: 46vh; overflow-y: auto; color: #c9e3a0; font: 11px/1.5 ui-monospace, Consolas, monospace; white-space: pre-wrap; }
.gmp-strip { border-top: 1px solid #4a3f28; padding: 4px 10px; color: #9a917a; font-size: 11px; }
.gmp-rank { color: #6f6752; font: 10px ui-monospace, Consolas, monospace; border: 1px solid #3a3222; border-radius: 3px; padding: 0 4px; flex: none; }
.gmp-lvl { color: #cfe8a0; font-weight: 700; letter-spacing: 1px; }
`;
  const s = document.createElement('style'); s.id = 'gmpanel-css'; s.textContent = css;
  document.head.append(s);
}