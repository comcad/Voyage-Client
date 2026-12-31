/**
 * Chat: sending and showing lines, slash commands, the curse filter and masking, chat faces and MapleTips.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { charSprites, setCharSprites } from '../characters/character.js';
import { CHAT_COLOR, CHAT_BAR } from '../ui/hud/statusbar.js';
import { settings, saveSettings } from '../app/settings.js';
import { config } from '../app/config.js';
import { frameMaker } from '../characters/framemaker.js';
import { PerfMeter } from '../debug/perfmeter.js';
import { CHAT_COLORS, GROUP_KEYS } from '../game/shared.js';
import { GmPanel, probeGmLevel } from '../ui/gm/gmpanel.js';

/** What /? and /Help print. */
const SLASH_HELP = [
  "----------------- HELP -----------------",
  "/partyinfo : Show the current party information.",
  "/makeparty : create a new party",
  "/leaveparty : If you are a member of the party, it'll let you leave..",
  "/partyinvite character-name : invite to our party (only for the party leader)",
  "/partyexpel character-name: Expel someone from the party (only for the party leader)",
  "/guildinfo : Give information about the guild",
  "/leaveguild : Quit the guild",
  "/guildinvite : Invite the user to the guild (only available to the master)",
  "/guildexpel : Expel the user from the guild (only available to the master)",
  "/find CharacterName : Give information about the chracter whether he or she is on-line or not.",
  "/gametrade charactername: Request to trade game items.",
  "/tradecash Charactername: Request to trade cash items.",
  "/buddy: Talk to your buddy.",
  "/party: Talk to party members.",
  "/guild: Talk to your guild members.",
  "/whisper charactername: Send a whisper (if no name is written, it'll be directed to your last contact).",
  "/all: Regular chat, not a whisper.",
  "* Open up the chat window and press tab, or close the chat window and",
  "press 1, 2, or 3 to change the group you'd like to talk to.",
  "/gmpanel : open the GM panel (GMs only — shows the commands your GM level allows).",
];

export class GameChat {
  /** The status bar's chat line is a page element over the canvas: hide it while the shop screen is up. */
  showChatBox(on) {
    const sb = this.statusBar;
    if (sb?.chat) sb.chat.el.style.visibility = on ? '' : 'hidden';
    if (!on) sb?.emoji?.close();
  }
  /** Whether a line holds a word from Etc/Curse.img (ignoring case), or a control character. */
  async cursed(text) {
    if (/[\x00-\x09\x0b\x0c\x0e-\x1f]/.test(text)) return true;
    await this.maskCurses('');
    return this.maskPlain(text) !== text;
  }
  /** Words from Etc/Curse.img in a line, ignoring case, replaced with '*'. */
  async maskCurses(text) {
    this.curses ??= await this.assets.json('Etc/Curse.img').then((l) => Object.values(l || {}).filter((w) => typeof w === 'string').map((w) => w.trim().toLowerCase()).filter(Boolean));
    return this.masked(text);
  }
  /** Your own line's check: a plain search for each word, ignoring case. */
  maskPlain(text) {
    let out = text;
    for (const w of this.curses || []) {
      for (let i = out.toLowerCase().indexOf(w); i >= 0; i = out.toLowerCase().indexOf(w, i + w.length)) out = out.slice(0, i) + '*'.repeat(w.length) + out.slice(i + w.length);
    }
    return out;
  }
  /**
   * The same for a line that came in (others' chat, whispers, group and spouse chat, chalkboards), as the client shows
   * them; the word list is loaded as the game starts.
   */
  /** A room chat line ("name : text") from someone else: the text after the name masked. */
  maskedLine(line) {
    const at = line.indexOf(' : ');
    return at < 0 ? this.masked(line) : line.slice(0, at + 3) + this.masked(line.slice(at + 3));
  }
  /**
   * An incoming line masked as the client masks it: left alone with a control character (other than CR / LF) or at
   * 1023 or more letters; otherwise the characters " _-:\t^.,*\/;!\\'\"+" and line breaks are set aside, each word is
   * searched for in what is left (ignoring case) and starred until none is left, and the set-aside characters go
   * back in their places - so "an alpha" becomes "** **pha".
   */
  masked(text) {
    const words = this.curses || [];
    if (!text || !words.length || /[\x00-\x09\x0b\x0c\x0e-\x1f]/.test(text) || text.length >= 0x3ff) return text;
    const set = ' _-:\t^.,*/;!\\\'"+\r\n', map = [], chars = [];
    for (let i = 0; i < text.length; i++) if (!set.includes(text[i])) { map.push(i); chars.push(text[i]); }
    let low = chars.join('').toLowerCase(), changed = false;
    for (const w of words) {
      for (let at = low.indexOf(w); at >= 0; at = low.indexOf(w)) {
        for (let k = 0; k < w.length; k++) chars[at + k] = '*';
        low = low.slice(0, at) + '*'.repeat(w.length) + low.slice(at + w.length);
        changed = true;
      }
    }
    if (!changed) return text;
    const out = text.split('');
    map.forEach((i, k) => { out[i] = chars[k]; });
    return out.join('');
  }
  /** A megaphone's "name : text": the text masked unless the name is yours (the whole line with no name in it). */
  megaphoneMasked(line) {
    const at = line.indexOf(' : ');
    if (at < 0) return this.masked(line);
    return line.slice(0, at).toLowerCase() === String(this.player?.name || '').toLowerCase() ? line : line.slice(0, at + 3) + this.masked(line.slice(at + 3));
  }
  /**
   * Etc/Swindle.img: a megaphone or Gachapon line holding one of a group's words (its ignored characters set aside)
   * logs one of that group's warnings in yellow, at most once in 10 seconds.
   */
  async swindleCheck(text) {
    this.swindle ??= await this.assets.json('Etc/Swindle.img');
    const now = performance.now();
    if (now - (this.swindleAt ?? -Infinity) < 10000) return;
    const flat = String(text).replace(/[ _\-:\t^.,*/;!\\'"+\r\n]/g, '').toLowerCase();
    for (const g of Object.values(this.swindle || {})) {
      const words = Object.values(g?.word || {}).filter((w) => typeof w === 'string');
      if (!words.some((w) => w && flat.includes(w.replace(/[ _\-:\t^.,*/;!\\'"+\r\n]/g, '').toLowerCase()))) continue;
      const warns = Object.values(g?.warn || {}).filter((w) => typeof w === 'string');
      if (warns.length) { this.swindleAt = now; this.hud.message(warns[Math.floor(Math.random() * warns.length)], CHAT_COLOR.yellow); }
      return;
    }
  }

  onChat(c) {
    const ent = c.id === this.player.id ? this.player : this.others.get(c.id);
    const name = ent?.name || '?';
    // another player's line has its curse words masked; your own was checked as you sent it
    if (c.id !== this.player.id) c = { ...c, text: this.masked(c.text) };
    if (ent) ent.chat = { text: c.text, t: 5 };
    // kept for a conversation report: who said what, the last 64 lines
    (this.chatLog ??= []).push({ name, line: `${name} : ${c.text}` });
    if (this.chatLog.length > 64) this.chatLog.shift();
    if (c.show) return;   // a balloon only
    if (c.gm) this.statusBar?.message(`${name} : ${c.text}`, CHAT_BAR.gm.color, { bg: CHAT_BAR.gm.bg });
    else this.hud.message(`${name} : ${c.text}`, CHAT_COLOR.all);
  }

  /**
   * Chat line from the status bar. Commands as in the client: /w <name> <text> whispers, /r <text>
   * answers the last whisper, /find <name> locates a player; anything else goes to the chat target
   * (All / Buddy / Party / Guild / Alliance). GM commands (!...) always go to All.
   */
  /**
   * [MapleTip] lines (yellow): every 12 s the first Etc/Tips.img/info row for your level and job group is checked;
   * once its interval has passed since the last tip, its `all` percent picks a tip from `all`, else from its own list.
   */
  mapleTip() {
    const now = performance.now(), s = this.stats;
    if (!s || now < (this.tipCheckAt ??= now + 12000)) return;
    this.tipCheckAt = now + 12000;
    if (!this.tips) { this.tips = 'loading'; this.assets.json('Etc/Tips.img').then((t) => { this.tips = t || {}; }); return; }
    if (this.tips === 'loading') return;
    const group = Math.floor((s.job % 1000) / 100), bit = 2 ** ((group - 1 + 32) % 32);
    const row = Object.values(this.tips.info || {}).find((r) => s.level >= r.levelMin && s.level <= r.levelMax
      && (r.job === undefined || (Number(r.job) & bit) !== 0));
    if (!row || now - (this.lastTipAt ?? -Infinity) < (row.interval || 0)) return;
    const list = Object.values((Math.random() * 100 < (row.all || 0) ? this.tips.all : this.tips[row.tip]) || {});
    if (!list.length) return;
    this.lastTipAt = now;
    this.hud.message(`[MapleTip] ${list[Math.floor(Math.random() * list.length)]}`, CHAT_COLOR.yellow);
  }
  /** Laughing or crying words in your own line show on your face. */
  chatFace(text) {
    const t = text.toLowerCase();
    if (/haha|hoho|hehe|harhar|wahaha/.test(t)) this.emote(2);
    else if (/sob|tears|cry|sniff/.test(t)) this.emote(4);
  }
  /** The Game Option switches for buddy, guild and alliance chat. */
  chatAllowed(mode) {
    let allow = {};
    try { allow = JSON.parse(localStorage.getItem('maple.gameopt') || '{}'); } catch { allow = {}; }
    // (the Game Option row stored as allianceTournament is the alliance chat switch)
    return !(mode === 0 && allow.friends === false) && !(mode === 2 && allow.guildChat === false) && !(mode === 3 && allow.allianceTournament === false);
  }
  /**
   * A chat line starting with '/', as the client reads it (case doesn't matter; a command with a name takes the rest
   * of the line after one space). The commands are those /? lists, plus /petcome, /pet, /couple, /alliance and
   * /partysearch; /petcome, /pet and anything else then go on to the expression items (/<an expression item's name>
   * makes that face when you have it), and a line that is no command is dropped without a word (a GM's goes out as
   * chat, as typed).
   */
  slashCommand(t) {
    const l = t.toLowerCase(), is = (...cs) => cs.includes(l), say = (m) => this.notice(m);
    const arg = (c) => (l.startsWith(`${c} `) && t.length > c.length + 1 ? t.slice(c.length + 1) : null);
    const me = this.player.name, sb = this.statusBar, party = this.party, guild = this.guild;
    let a;
    if (is('/?', '/help')) { for (const line of SLASH_HELP) this.hud.message(line, CHAT_COLORS.notice); return; }
    if (is('/gmpanel', '/gm')) { (this.gmPanel ??= new GmPanel(this)).toggle(); return; }
    if (is('/petcome')) {
      // the pets with that skill come to you, each with PetEff's teleport (the server isn't told)
      const p = this.player;
      for (const pet of this.myPets()) {
        if (!((this.petItem(pet)?.pet?.skill || 0) & 0x80)) continue;
        pet.x = p.x; pet.y = p.y; pet.vx = 0; pet.vy = 0; pet.fh = null; pet.ladder = null;
        pet.event(3); pet.event(4);
        this.petEffect(pet, 1);
      }
    } else if (is('/whisper')) {
      // your last contact, if any
      const name = sb?.whisperNames?.[0] || '';
      if (sb) { sb.whisperTo = name; if (name) sb.chatTarget = 'whisper'; }
      return;
    } else if ((a = arg('/whisper')) !== null) {
      if (a.toLowerCase() === me.toLowerCase()) { say("You can't whisper to yourself."); return; }
      // 4-12 letters and digits, with no more than three of I and l between them
      if (!/^[A-Za-z0-9]{4,12}$/.test(a) || (a.match(/[Il]/g) || []).length >= 4) { say('Incorrect ID.'); return; }
      if (sb) { sb.whisperNames = [a, ...(sb.whisperNames || []).filter((n) => n !== a)].slice(0, 10); sb.whisperTo = a; sb.chatTarget = 'whisper'; }
      return;
    } else if (is('/buddy', '/party', '/guild', '/alliance', '/couple', '/all')) {
      if (sb) { sb.chatTarget = { '/buddy': 'buddy', '/party': 'party', '/guild': 'guild', '/alliance': 'alliance', '/couple': 'spouse', '/all': 'all' }[l]; sb.whisperTo = ''; }
      return;
    } else if ((a = arg('/find')) !== null) {
      if (a !== me) this.net.find(a);
      return;
    } else if ((a = arg('/cashtrade')) !== null) {
      // a cash trade (Cash Shop items): the birthday, then the server's go-ahead
      if (this.player.morph) { this.transformRefusal(); return; }
      if (this.gm) { say('Not available with an Admin account.'); return; }
      if (this.tradeWin || this.playerShop || (this.gameRoom && this.windows.order.includes(this.gameRoom))) { say('Not available'); return; }
      const rp = [...this.others.values()].find((o) => o.name?.toLowerCase() === a.toLowerCase());
      if (!rp) { say('Unable to find the character.'); return; }
      this.askBirthday().then((b) => { if (b !== null) this.net.cashTradeAsk(rp.id); });
      return;
    } else if ((a = arg('/trade') ?? arg('/game trade')) !== null) {
      if (this.player.morph) { this.transformRefusal(); return; }
      if (this.gm) { say('Not available with an Admin account.'); return; }
      const rp = [...this.others.values()].find((o) => o.name?.toLowerCase() === a.toLowerCase());
      if (!rp) { say('Unable to find the character.'); return; }
      this.net.tradeStart(rp.id);
      return;
    } else if (is('/partyinfo')) {
      if (!party) { say('You have yet to join a party.'); return; }
      say(`Party member:${Array.from({ length: 6 }, (_, i) => ` ${party.members[i]?.name || ''}`).join('')}`);
      if (party.leader === this.player.id) say("You're the leader of the party.");
      return;
    } else if (is('/makeparty')) {
      if (party) { say('Already have joined a party.'); return; }
      if ([0, 1000, 2000, 2001].includes(this.stats?.job ?? 0) && (this.stats?.level ?? 0) < 10) { say('Characters whose level is below Lv. 10, such as Beginners, Noblesses, and Legends cannot form a party.'); return; }
      this.net.partyOp(1);
      return;
    } else if (is('/leaveparty')) {
      if (!party) { say('You have yet to join a party.'); return; }
      this.net.partyLeave();
      return;
    } else if ((a = arg('/partyinvite')) !== null) {
      this.partyInvite(a);
      return;
    } else if ((a = arg('/partyexpel')) !== null) {
      if (!party || party.leader !== this.player.id) { say('You are not the master of the party.'); return; }
      const m = party.members.find((x) => x?.name === a);
      if (!m) { say(`'${a}'is not a member of your party.`); return; }
      this.net.partyOp(5, m.id);
      return;
    } else if (is('/partysearch')) {
      this.windows.toggle('partysearch');
      return;
    } else if (is('/guildinfo')) {
      if (!guild) { say('You are not in the guild.'); return; }
      say(`Guild Member:${guild.members.map((x) => ` ${x.name}`).join('')}`);
      if (guild.members[0]?.id === this.player.id) say('You are the guild master.');
      return;
    } else if (is('/leaveguild')) {
      if (!guild) { say('You are not in the guild.'); return; }
      if (guild.members[0]?.id === this.player.id) { say('You cannot quit the guild, since you are the master of the guild.'); return; }
      this.windows.confirm('Would you like to quit the guild?').then((ok) => { if (ok) this.net?.guildOp(7, this.player.id, me); });
      return;
    } else if ((a = arg('/guildinvite')) !== null) {
      if (a === me) { say('You cannot invite yourself to the guild.'); return; }
      if (!guild) { say('You are not in the guild.'); return; }
      const mine = guild.members.find((x) => x.id === this.player.id);
      if (guild.members[0]?.id !== this.player.id && mine?.rank !== 2) { say('You are not the master of the guild.'); return; }
      if (guild.members.length >= guild.capacity) { say('You cannot invite more people to the guild.'); return; }
      this.net.guildOp(5, a);
      return;
    } else if ((a = arg('/guildexpel')) !== null) {
      if (!guild) { say('You are not in the guild.'); return; }
      const m = guild.members.find((x) => x.name === a), mine = guild.members.find((x) => x.id === this.player.id);
      if (!m) { say(`'${a}' is not the member of the guild.`); return; }
      if (mine?.rank === 2 && m.rank === 2) { say('Only Guild Master can expel Jr.Masters.'); return; }
      if (m.rank === 1) { say('You may not ban the Guild Master.'); return; }
      this.windows.confirm(`Expel '${a}' from the guild?`).then((ok) => { if (ok) this.net?.guildOp(8, m.id, a); });
      return;
    } else if ((a = arg('/pet')) !== null) {
      this.petTalk(a);
    }
    // an expression item's name after the slash: that face, when you have the item
    if (t.length > 1) {
      const name = l.slice(1);
      for (let id = 5160000; id <= 5160099; id++) if ((id <= 5160014 || id >= 5160020) && (this.windows.itemName(id) || '').toLowerCase() === name && this.itemCount(id) > 0) { this.useFaceItem(id); break; }
    }
    if (this.gm) this.net.chat(t);
  }
  sendChat(text) {
    // /fps family: the performance tools are GM level 6 and up only. The level is asked of the server
    // (@checkgm — probeGmLevel) on every use, never cached, so the gate is async: while a probe is in
    // flight further /fps lines are ignored; once the level is confirmed the command is re-sent and
    // falls through to the handlers below (the pass is consumed, so the next use asks again).
    if (/^\/fps(\s+\w+)?$/i.test(text.trim())) {
      const key = text.trim().toLowerCase();
      if (this._fpsGate && this._fpsGate.key === key && Date.now() - this._fpsGate.at < 2000) {
        this._fpsGate = null;   // consume — fall through to the handlers below
      } else if (this._fpsGate?.pending) {
        return;   // a probe is already in flight
      } else {
        const token = {};
        this._fpsGate = { pending: true, token };
        const say = (m) => this.hud?.message?.(m, CHAT_COLORS.notice);
        probeGmLevel(this).catch(() => null).then((lvl) => {
          if (this._fpsGate?.token !== token) return;   // a newer probe replaced this one
          this._fpsGate = null;
          if (lvl == null) {
            say('The performance tools are a GM feature, but the server did not confirm a GM level — try again.');
            return;
          }
          if (lvl < 6) {
            say(`The performance tools are for GMs only — this character is GM level ${lvl}; level 6 or above is needed.`);
            return;
          }
          this._fpsGate = { key, at: Date.now() };
          this.sendChat(text);   // re-run now that the gate is passed
        });
        return;
      }
    }
    // /fps: the performance meter on or off (a Voyage tool, kept with the System Option choices)
    if (/^\/fps$/i.test(text.trim())) {
      settings.fpsMeter = !settings.fpsMeter; saveSettings();
      if (!settings.fpsMeter) { this.perf?.detach(this); this.perf = null; }
      this.hud?.message?.(settings.fpsMeter ? 'The performance meter is on. Type /fps again to hide it.' : 'The performance meter is off. Type /fps again to show it.', CHAT_COLORS.notice);
      return;
    }
    // /fps sprites: characters drawn from one kept image a frame (on, the default) or part by part, to compare
    if (/^\/fps\s+sprites$/i.test(text.trim())) {
      setCharSprites(!charSprites);
      this.hud?.message?.(charSprites ? 'Characters are drawn from one kept image a frame. Type /fps sprites again to switch.' : 'Characters are drawn part by part. Type /fps sprites again to switch.', CHAT_COLORS.notice);
      return;
    }
    // /fps worker: frames made ahead of their first use made off the page's thread (on, where the browser can) or on the page, to compare
    if (/^\/fps\s+worker$/i.test(text.trim())) {
      const on = frameMaker.toggle();
      this.hud?.message?.(frameMaker.broken ? 'This browser can\'t make character frames off the page\'s thread: they are made on the page.'
        : on ? 'Character frames made ahead of time are made off the page\'s thread from now on. Type /fps worker again to switch.'
          : 'Character frames made ahead of time are made on the page from now on. Type /fps worker again to switch.', CHAT_COLORS.notice);
      return;
    }
    // /fps sheets: packed images (characters, NPCs, monsters, tiles) drawn from the server's sheets (on, the default) or each from its own file, to compare
    if (/^\/fps\s+sheets$/i.test(text.trim())) {
      if (config.sheets) this.assets.useSheets = !this.assets.useSheets;
      this.hud?.message?.(!config.sheets ? 'This server sends every image on its own (Server.Sheets is off, or its cache folder can\'t be written to).'
        : this.assets.useSheets ? 'Characters, NPCs, monsters and tiles come in sheets from now on. Type /fps sheets again to switch.'
          : 'Characters, NPCs, monsters and tiles come image by image from now on. Type /fps sheets again to switch.', CHAT_COLORS.notice);
      return;
    }
    // /fps deep: the meter's draw times wait for the browser's own drawing too (perfmeter.js), to see what each part of
    // a frame really costs; it slows the game while it is on
    if (/^\/fps\s+deep$/i.test(text.trim())) {
      if (!settings.fpsMeter || !this.perf) { settings.fpsMeter = true; saveSettings(); this.perf ??= new PerfMeter(); }
      this.perf.setDeep(!this.perf.deep);
      this.hud?.message?.(this.perf.deep ? 'Deep timing is on: the meter\'s draw times now include the browser\'s own drawing. It slows the game: after half a minute type /fps copy, then /fps deep again to switch it off.'
        : 'Deep timing is off.', CHAT_COLORS.notice);
      return;
    }
    // /fps copy: the meter's report of recent hitches onto the clipboard (and into the browser console)
    if (/^\/fps\s+copy$/i.test(text.trim())) {
      const say = (m) => this.hud?.message?.(m, CHAT_COLORS.notice);
      if (!settings.fpsMeter || !this.perf) {
        settings.fpsMeter = true; saveSettings();
        say('The performance meter is on now. Play until it hitches, then type /fps copy again.');
        return;
      }
      const report = this.perf.report(this);
      console.log(report);
      const fallback = () => {
        const ta = document.createElement('textarea');
        ta.value = report; ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
        document.body.appendChild(ta); ta.select();
        let ok = false;
        try { ok = document.execCommand('copy'); } catch { /* blocked */ }
        ta.remove();
        say(ok ? 'Copied the /fps report.' : "Couldn't copy the /fps report: it's in the browser console (F12).");
      };
      if (navigator.clipboard?.writeText && window.isSecureContext) navigator.clipboard.writeText(report).then(() => say('Copied the /fps report.'), fallback);
      else fallback();
      return;
    }
    if (!this.net) { this.player.chat = { text, t: 5 }; return; }
    if (text.trim().startsWith('/')) { this.slashCommand(text.trim()); return; }
    if (!text.startsWith('/')) { this.petCommandWord(text); this.chatFace(text); }   // your pets hear every line
    // the chat target from the drop-up list beside the chat line
    const target = this.statusBar?.chatTarget || 'all', note = (t) => this.hud.message(t, CHAT_COLORS.notice);
    if (target === 'all' || text.startsWith('!')) { this.net.chat(text); return; }
    if (target === 'whisper') { const to = this.statusBar.whisperTo; if (to) this.whisperTo(to, text); else note('There is no one to whisper to.'); return; }
    if (target === 'spouse') { this.net.spouseChat(text); return; }
    const mode = { buddy: 0, group: 0, party: 1, guild: 2, alliance: 3 }[target];
    if (mode === 1 && !this.party) { note("Either the party doesn't exist or no member of your party is logged on."); return; }
    if (mode === 2 && !this.guild) { note('You are not in a guild yet or none of your guild member is online.'); return; }
    if (mode === 3 && !this.guild) { note('There are no guild alliance you joined OR no one online in your guild alliance.'); return; }
    if (mode === 0) {
      // buddy chat reaches the buddies online (To Group: those in the group picked on the Buddy tab), not blocked ones
      const ul = this.windows.wins.userlist, group = target === 'group' ? this.statusBar.chatGroup : null;
      const ids = (this.buddies || []).filter((b) => b.channel >= 0 && !b.pending && !ul?.isBlocked(b) && (!group || (b.group || 'Default Group') === group)).map((b) => b.id);
      if (!ids.length) { note('You have no buddy available for chat.'); return; }
      this.net.groupChat(0, text, ids);
    } else this.net.groupChat(mode, text);
    // the server only echoes group chat to the others, so show your own line here
    this.hud.message(`${this.player.name} : ${text}`, CHAT_COLORS[GROUP_KEYS[mode]]);
  }
}
