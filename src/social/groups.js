/**
 * People you play with: party, guild, alliance, family, messenger, whispers and finding someone, and weddings between players.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { GuildRankWin } from '../ui/social/guildrank.js';
import { familyResult } from '../ui/social/family.js';
import { notify, notifyLogin } from '../ui/hud/notifier.js';
import { GuildContractWin, GuildMarkWin, heracleSays } from '../ui/social/userlist.js';
import { WishListInputWin, WeddingGiftWin } from '../ui/social/weddinggifts.js';
import { ProposalWaitWin, InvitationWin } from '../ui/social/wedding.js';
import { CHAT_COLORS } from '../game/shared.js';

const MARRIAGE_RESULTS = { 0x0b: 'You are now engaged.', 0x0c: 'You are now married!', 0x0d: 'Your engagement has been broken.',
  0x0e: 'You are no longer married.', 0x10: 'Congratulations!\r\nYour reservation was successfully made!',
  0x12: 'You have entered the wrong character name.', 0x13: 'Your partner has to be in the same map.',
  0x14: 'Your ETC slot is full.\r\nPlease remove some items.', 0x15: "Your partner's ETC slots are full.",
  0x16: 'You cannot be engaged to the same gender.', 0x17: 'You are already engaged.', 0x18: 'She is already engaged.',
  0x19: 'You are already married.', 0x1a: 'This person is already married.', 0x1b: "You're already in middle or proposing a person.",
  0x1c: 'She is currently being asked by another suitor.',
  0x1d: 'Unfortunately, the man who proposed to you has withdrawn his request for an engagement.',
  0x1e: 'She has politely declined your engagement request.', 0x1f: 'The reservation has been canceled. Please try again later.',
  0x20: "You can't break the engagement after making reservations.", 0x22: 'This invitation is not valid.' };
/** GUILD_OPERATION result codes: a chat line, or Heracle saying it (npc). 0x35-0x37 name the other character. */
const GUILD_MESSAGES = {
  0x1F: ['npc', 'The problem has happened during the process of gathering agreement of forming the guild... Plese try again later...'],
  0x21: ['chat', 'Already joined the guild.'], 0x28: ['chat', 'Already joined the guild.'],
  0x23: ['chat', 'You cannot make a guild, due to the limitation of minimum level requirement.'],
  0x24: ['npc', 'Somebody has disagreed to form a guild...  Please come back to me when you meet with the right people...  You can only make a guild after getting agreement from all...'],
  0x26: ['npc', 'The problem has happened during the process of forming the guild... Plese try again later...'],
  0x29: ['chat', 'The guild, you are trying to join, has already reached the max number of users.'],
  0x2A: ['chat', 'The character cannot be found in the current channel.'],
  0x2D: ['chat', 'You are not in the guild.'], 0x30: ['chat', 'You are not in the guild.'],
  0x34: ['npc', 'The problem has happened during the process of disbanding the guild... Plese try again later...'],
  0x35: ['chat', '%s is currently not accepting guild invite message.'], 0x36: ['chat', "'%s' is taking care of another invitation."],
  0x37: ['chat', '%s has denied your guild invitation.'], 0x38: ['chat', 'Admin cannot make a guild.'],
  0x3B: ['npc', 'The problem has happened during the process of increasing the guild... Plese try again later...'],
  0x4A: ['chat', 'There are less than 6 members remaining, so the quest cannot continue. Your Guild Quest will end in 5 seconds.'],
  0x4B: ['chat', 'The user that registered has disconnected, so the quest cannot continue. Your Guild Quest will end in 5 seconds.'],
};
const GUILD_ERROR = 'The guild request has not been accepted, due to unknown reason.';

export class GameGroups {

  /** Family traffic: your info and the pedigree go to their windows; invitations and summons ask you. */
  async onFamily(e) {
    const line = (t) => this.hud?.message(t, CHAT_COLORS.guild), refresh = () => {
      if (this.windows.isOpen('family')) this.net?.familyOpen();
      const tree = this.windows.wins.familytree;
      if (this.windows.isOpen('familytree') && tree.chart) tree.load(tree.chart.members.find((m) => m.id === tree.chart.self)?.name || this.player.name);
    };
    if (e.op === 'privileges') this.familyPrivileges = e.list;
    else if (e.op === 'info') this.family = e.info;
    else if (e.op === 'chart') this.windows.wins.familytree.setChart(e);
    else if (e.op === 'result') {
      const [notices, lines] = familyResult(e.code, e.mesos, this.familySevered || '');
      for (const t of lines) line(t);
      for (const t of notices) await this.windows.notice(t);
      refresh();
    }
    else if (e.op === 'invite') {
      // Family invitations off in the Game Option, from someone on the Blacklist, or with another one up: declined at
      // once (ACCEPT_FAMILY with 0), as the client does, so the inviter hears of it
      const familyBusy = this.windows.order.some((w) => w.kind === 'family' && !w.closing);
      if (!this.optionAllowed('familyInvite') || this.windows.wins.userlist?.blacklisted(e.name) || familyBusy) { this.net?.familyAnswer(e.id, e.name, false); return; }
      const ok = await notify(this.windows, 'family', e.name);
      this.net?.familyAnswer(e.id, e.name, ok);
    } else if (e.op === 'joined') {
      if (e.ok) line(`You have added ${e.name} as a Junior. Please do your best to guide the Junior in his/her game play.`);
      else this.windows.notice(`${e.name} has declined your Junior request.`);
      refresh();
    } else if (e.op === 'senior') { line(`${e.name} has become your Senior. He/she will guide you in your game play.`); this.net?.familyOpen(); refresh(); }
    else if (e.op === 'rep') line(e.gain < 0 ? `You have used ${-e.gain} Rep Points.` : `Your Rep has increased (${e.from}, +${e.gain})`);
    else if (e.op === 'login') {
      if (e.online) notifyLogin(this.windows, e.name);
      // an open family tree lights or dims that member's plate
      const tree = this.windows.wins.familytree, m = this.windows.isOpen('familytree') && tree.chart?.members.find((x) => x.name === e.name);
      if (m) m.online = e.online;
    }
    else if (e.op === 'summon') {
      const ok = await notify(this.windows, 'familySummon', e.from);
      this.net?.familySummonAnswer(e.from, ok);   // the request's first string, as the client echoes it
    }
  }
  async familyAddJunior() {
    const name = (await this.windows.askText('Enter the name of the character you want as your junior.\n(They must be in this map, above level 10, and within 20 levels of you.)'))?.trim();
    if (name) this.net?.familyAdd(name);
  }

  /** Maple Messenger traffic: an invitation asks you; the rest goes to the window (opened when someone joins). */
  async onMessenger(e) {
    const win = this.windows.wins.messenger;
    if (e.op === 'invite') {
      // Messenger invitations off in the Game Option, or from someone on the Blacklist: turned down at once
      if (!this.optionAllowed('chatInvite') || this.windows.wins.userlist?.blacklisted(e.from)) { this.net?.messengerDecline(e.from, this.player.name, true); return; }
      if (await notify(this.windows, 'messenger', e.from)) win.accept(e.id);
      else this.net?.messengerDecline(e.from, this.player.name, false);
      return;
    }
    if (!win.active) return;
    win.event(e);
  }
  /** MARRIAGE_REQUEST 9: the couple's wish-list window (the bride's art for a female account). */
  async openWishListInput() {
    if (this.tradeOpen()) return;
    const w = new WishListInputWin(this.windows, (this.accountGender ?? 0) !== 0);
    await this.assets.preload(w.frames());
    this.windows.show(w, null);
  }
  /** WEDDING_GIFT_RESULT: the give / receive windows and their answers (one request at a time). */
  async onWeddingGifts(e) {
    const w = this.weddingGifts && this.windows.order.includes(this.weddingGifts) ? this.weddingGifts : null;
    if (e.mode === 9 || e.mode === 10) {
      if (w || this.tradeOpen()) return;
      const win = new WeddingGiftWin(this.windows, e.mode === 9, { names: e.names, items: e.block?.items });
      await this.assets.preload(win.frames());
      this.weddingGifts = this.windows.show(win, null);
      return;
    }
    if (!w) return;
    if (e.mode === 11 && w.give) {
      w.pending = false; w.names = e.names; w.merge(e.block);
      await this.windows.notice('You have sent a gift.');
      w.exit();
    } else if (e.mode === 12) this.windows.notice('You cannot give more than one present for each wishlist.');
    else if ((e.mode === 13 || e.mode === 14) && w.give) { w.pending = false; this.windows.notice('Failed to send the gift.'); }
    else if (e.mode === 15 && !w.give) {
      w.pending = false; w.merge(e.block);
      if (w.takeType >= 1 && w.takeType <= 5) w.tab = w.takeType - 1;
    } else if (e.mode === 16 && !w.give) w.pending = false;
  }
  /** Someone proposes: accept or not. */
  async onProposal(name, id) {
    const ok = await this.windows.confirm(`${name} has requested engagement.\r\nWill you accept this proposal?`);
    this.net?.answerProposal(ok, name, id);
  }
  /** MARRIAGE_RESULT: any of them closes the proposal's waiting window. */
  onMarriageResult(e) {
    for (const w of this.windows.order.filter((o) => o instanceof ProposalWaitWin)) this.windows.close(w);
    if (e.mode === 0x0b || e.mode === 0x0c) this.rings = { ...(this.rings || {}), marriage: e.record };
    if (e.mode === 0x0d || e.mode === 0x0e) this.rings = { ...(this.rings || {}), marriage: null };
    if (e.mode === 0x0f) { this.showSingle(new InvitationWin(this.windows, e.groom, e.bride, e.type)); return; }
    const t = e.mode === 0x24 ? e.text : MARRIAGE_RESULTS[e.mode];
    if (t) this.windows.notice(t);
  }
  /** A wedding invitation to send: only while engaged; the guest's name (not the couple's). */
  async inviteGuest(slot) {
    const m = this.rings?.marriage;
    if (!m || m.status !== 1) return;
    const name = (await this.windows.askText('Please enter the guest name.', '', { max: 12, minLen: 4 }))?.trim();
    if (!name) return;
    if (name === m.husband || name === m.wife) { this.windows.notice("You may not send the wedding invitation to yourself.\r\nYou're the one getting married!"); return; }
    this.net.inviteGuest(name, m.id, slot);
    this.lockExclusive();
  }
  /**
   * GUILD_OPERATION results: this.guild = { id, name, ranks[5], members[{ id, name, job, level, rank, online }],
   * capacity, emblem, notice, gp }, plus the prompts Heracle and inviters start.
   */
  /** No alliance (and none of its other guilds) any more. */
  leftAlliance() { this.alliance = null; this.allianceGuilds = []; }
  /**
   * Guild alliance packets: the alliance's record, the other guilds' records beside yours, and the changes to them.
   * Its lines go to the chat log as the guild's do.
   */
  onAlliance(d) {
    const me = this.player.id, msg = (t) => this.hud.message(t, CHAT_COLORS.guild), mine = this.guild;
    const others = () => (this.allianceGuilds ??= []), here = (aid) => !!this.alliance && this.alliance.id === aid;
    // a guild's record: yours replaces your guild's, another replaces its old record or joins the list
    const putGuild = (g) => {
      if (mine && g.id === mine.id) { this.guild = g; return; }
      const list = others(), i = list.findIndex((x) => x.id === g.id);
      if (i >= 0) list[i] = g; else list.push(g);
    };
    const everyone = () => [...(this.guild?.members || []), ...others().flatMap((g) => g.members)];
    switch (d.kind) {
      case 'info': this.alliance = d.alliance; break;
      case 'guilds': d.guilds.forEach(putGuild); break;
      case 'full': this.alliance = d.alliance; d.guilds.forEach(putGuild); break;
      case 'online': {
        if (d.id === me) break;
        const m = others().find((g) => g.id === d.gid)?.members.find((x) => x.id === d.id);
        if (!m) break;
        m.online = d.online;
        if (d.online) notifyLogin(this.windows, m.name);
        break;
      }
      case 'removed':
        if (!here(d.alliance.id)) break;
        if (mine && d.gid === mine.id) {
          this.leftAlliance(); this.guild = d.guild;
          msg(d.expelled ? 'You are dismissed from the guild alliance.' : 'You leaved the guild alliance.');
        } else {
          this.alliance = d.alliance;
          this.allianceGuilds = others().filter((g) => g.id !== d.gid);
        }
        break;
      case 'added':
        this.alliance = d.alliance;
        if (mine && d.gid === mine.id) {
          this.guild = d.guild;
          msg(`You joined [${d.alliance.name}] guild alliance.`);
          this.net?.allianceOp(1);
        } else {
          putGuild(d.guild);
          msg(`[${d.guild.name}] guild joined in your guild alliance.`);
        }
        break;
      case 'update': if (here(d.alliance.id)) this.alliance = d.alliance; break;
      case 'levelJob': {
        if (!here(d.aid) || (mine && d.gid === mine.id)) break;
        const m = others().find((g) => g.id === d.gid)?.members.find((x) => x.id === d.id);
        if (m) Object.assign(m, { level: d.level, job: d.job });
        break;
      }
      case 'leader':
        if (!here(d.aid)) break;
        for (const m of everyone()) { if (m.id === d.from) m.allianceRank = 2; if (m.id === d.to) m.allianceRank = 1; }
        break;
      case 'titles': if (here(d.aid)) this.alliance.ranks = d.ranks; break;
      case 'rank': { const m = everyone().find((x) => x.id === d.id); if (m) m.allianceRank = d.rank; break; }
      case 'notice': if (here(d.aid)) this.alliance.notice = d.notice; break;
      case 'disband':
        if (!here(d.aid)) break;
        this.leftAlliance();
        if (this.guild) { this.guild.alliance = 0; for (const m of this.guild.members) m.allianceRank = 3; }
        break;
      case 'guild': if (here(d.aid)) putGuild(d.guild); break;
      default: break;
    }
  }
  onGuild(d) {
    const me = this.player.id, g = this.guild, msg = (t) => this.hud.message(t, CHAT_COLORS.guild);
    const member = (id) => g?.members.find((m) => m.id === id), master = g?.members[0]?.id === me;
    switch (d.kind) {
      case 'askName': this.askGuildName(); break;
      case 'agreement':
        if (this.party?.leader === me) { heracleSays(this.windows, 'Now I am asking other guild members for the agreement of forming a guild~ Please hold on~...'); break; }
        this.showModal(new GuildContractWin(this.windows, d.master, d.name, (ok) => this.net.guildAgree(ok, this.player.id)));
        break;
      case 'invite': {
        // refused at once with guild invites off, from someone on the Blacklist (0x35) or while another is up (0x36)
        const busy = this.windows.order.some((w) => w.kind === 'guild');
        if (busy || !this.optionAllowed('guildInvite') || this.windows.wins.userlist?.blacklisted(d.from)) { this.net.guildDeny(d.from, busy ? 0x36 : 0x35, this.player.name); break; }
        notify(this.windows, 'guild', d.from)
          .then((ok) => (ok ? this.net.guildOp(6, d.id, me) : this.net.guildDeny(d.from, 0x37, this.player.name)));
        break;
      }
      case 'info':
        this.guild = d.guild;
        if (!d.guild) this.leftAlliance();
        else if (d.guild.alliance) this.net?.allianceOp(1);   // the client asks for its alliance's data on every guild info with one
        break;
      case 'join':
        if (d.member.id === me) { msg('You have entered the guild.'); this.net.guildOp(0); break; }
        if (!g) break;
        g.members = [...g.members.filter((m) => m.id !== d.member.id), d.member];
        msg(`'${d.member.name}' has joined the guild.`);
        break;
      case 'leave': case 'expel':
        if (d.id === me) { this.guild = null; this.leftAlliance(); msg(d.kind === 'expel' ? 'You have been expelled from the guild.' : 'You have quit the guild.'); break; }
        if (g) g.members = g.members.filter((m) => m.id !== d.id);
        if (d.kind === 'leave') msg(`'${d.name}' quitted the guild.`);
        else msg(d.name ? `'${d.name}' has been expelled from the guild.` : 'Deleted Chracters have been expelled.');
        break;
      case 'disband':
        this.guild = null; this.leftAlliance();
        if (master) heracleSays(this.windows, 'The guild has been disbanded..  Please come back to me when you want to make a guild, again..');
        else msg('The guild has been disbanded.');
        break;
      case 'capacity':
        if (g) g.capacity = d.capacity;
        if (master) heracleSays(this.windows, `Congratulation~  The number of guld members has now increased to ${d.capacity} ...  Please come back to me whenever you need to..`);
        break;
      case 'levelJob': { const m = member(d.id); if (m) Object.assign(m, { level: d.level, job: d.job }); break; }
      case 'online': { const m = member(d.id); if (m) { m.online = d.online; if (d.online && d.id !== me) notifyLogin(this.windows, m.name); } break; }
      case 'ranks': if (g) { g.ranks = d.ranks; if (master) this.windows.notice('It is saved.'); } break;
      case 'rank': { const m = member(d.id); if (m) { m.rank = d.rank; msg(`[${m.name}]'s position has been changed to [${g.ranks[d.rank - 1] || ''}].`); } break; }
      case 'emblem': if (g) { g.emblem = d.emblem; if (master) this.windows.notice('It is completed.'); } break;
      case 'notice': if (g) { g.notice = d.notice; if (d.notice) msg(`* Guild Notice : ${d.notice}`); } break;
      case 'gp': if (g) g.gp = d.gp; break;
      case 'board': this.showModal(new GuildRankWin(this.windows, d.list)); break;
      case 'makeMark':
        if (master) this.showModal(new GuildMarkWin(this.windows, g.emblem, (e) => { if (e) this.net.guildEmblem(e); }));
        break;
      case 'gpqQueue': {
        const ch = String(d.channel);
        msg(d.pos === 1 ? `Please go see the Guild Quest NPC at Channel ${ch} immediately to enter.`
          : d.pos === 2 ? `Your guild is up next. Please head to the Guild Quest map at Channel ${ch} and wait.`
            : `There's currently 1 guild participating in the Guild Quest, and your guild is number ${d.pos - 1} on the waitlist.`);
        break;
      }
      case 'message': {
        if (d.code === 0x1C) { heracleSays(this.windows, 'The name is already in use... Please try other ones....').then(() => this.askGuildName()); break; }
        if (d.code === 0x4E) { msg(d.ok && d.text ? d.text : GUILD_ERROR); break; }
        const [how, t] = GUILD_MESSAGES[d.code] || ['chat', GUILD_ERROR];
        if (how === 'npc') heracleSays(this.windows, t); else msg(t.replace('%s', d.name));
        break;
      }
      default: break;
    }
  }
  /** Heracle's guild name prompt: 4-12 characters; Cancel sends nothing. */
  /**
   * The guild's name, asked until it passes or is cancelled: 4-12 characters (fewer is refused in the box itself), then
   * guildNameOk, else "It cannot be used. Please check it again." and the question again.
   */
  async askGuildName() {
    for (;;) {
      const name = await this.windows.askText('Please type the name of the guild.', '', { max: 12, minLen: 4 });
      if (name == null) return;
      if (await this.guildNameOk(name)) { this.net.guildOp(2, name); return; }
      await this.windows.notice('It cannot be used. Please check it again.');
    }
  }
  /**
   * A guild name as the client checks it: 4-12 long, no space, letters and digits only, no forbidden name
   * (Etc/ForbiddenName.img) or curse (Etc/Curse.img, up to its comma, trimmed) anywhere in it ignoring case, and
   * fewer than four I / l.
   */
  async guildNameOk(name) {
    if (name.length < 4 || name.length > 12 || name.includes(' ') || !/^[A-Za-z0-9]+$/.test(name)) return false;
    this.badWords ??= await Promise.all([this.assets.json('Etc/ForbiddenName.img'), this.assets.json('Etc/Curse.img')]).then(([f, c]) => [
      ...Object.values(f || {}).filter((w) => typeof w === 'string').map((w) => w.toLowerCase()),
      ...Object.values(c || {}).filter((w) => typeof w === 'string').map((w) => w.split(',')[0].trim().toLowerCase()),
    ].filter(Boolean));
    const low = name.toLowerCase();
    if (this.badWords.some((w) => low.includes(w))) return false;
    return (name.match(/[Il]/g) || []).length < 4;
  }

  /**
   * Invite someone to your party from their menu, as the client does it: not as a beginner (Beginner, Noblesse,
   * Legend) below Lv. 10, not yourself, and in a party only as its leader with room left. With no party the invite
   * alone goes: the server makes the party.
   */
  partyInvite(name) {
    const job = this.stats?.job ?? 0;
    if ([0, 1000, 2000, 2001].includes(job) && (this.stats?.level ?? 0) < 10) { this.notice('Characters whose level is below Lv. 10, such as Beginners, Noblesses, and Legends cannot form a party.'); return; }
    if (name === this.player.name) { this.notice('You may not invite yourself to the party.'); return; }
    if (this.party && this.party.leader !== this.player.id) { this.notice('You are not the master of the party.'); return; }
    if (this.party && this.party.members.length >= 6) { this.notice('It is impossible to invite someone to the party.'); return; }
    this.net?.partyOp(4, name);
  }
  /** The search forgotten, and the server told (PARTY_SEARCH_UPDATE). */
  partySearchClear() {
    Object.assign(this.partySearch, { state: 0, min: 0, max: 0, members: 0, mask: 0 });
    this.net?.partySearchStop();
  }
  /**
   * What ends a Party Search (making a party, joining one, quitting as its leader, someone joining once the party has
   * the members it looked for, a map change on the same channel): with its window open, as its STOP (while a search
   * is on); closed, the search is forgotten and the server told, even when none was on.
   */
  partySearchEnd() {
    const w = this.windows.wins.partysearch;
    if (w && this.windows.isOpen('partysearch')) { if (this.partySearch.state) w.stop(); return; }
    this.partySearchClear();
  }
  /** On each new map: after a channel change or the Cash Shop a search that was on goes out again; otherwise it ends. */
  partySearchEntered() {
    const s = this.partySearch;
    if (s.restore) {
      s.restore = false;
      if (s.state === 1) this.net?.partySearchStart(s.min, s.max, s.members, s.mask);
      return;
    }
    this.partySearchEnd();
  }
  /** PARTY_OPERATION results: keep this.party = { id, leader, members[] } in step with the server. */
  onParty(p) {
    const me = this.player.id, msg = (t) => this.hud.message(t, CHAT_COLORS.party);
    const keepHp = (members) => members.map((m) => ({ ...this.party?.members.find((o) => o.id === m.id), ...m }));
    if (p.kind === 'created') {
      this.party = { id: p.id, leader: me, members: [{ id: me, name: this.player.name, job: this.stats.job, level: this.stats.level, channel: this.channel, map: this.map?.id }] };
      msg('You have created a new party.');
    } else if (p.kind === 'update' || p.kind === 'join') {
      if (p.kind === 'join') msg(p.name === this.player.name ? 'You have joined the party.' : `'${p.name}' has joined the party.`);
      this.party = { id: p.id, leader: p.leader, members: keepHp(p.members) };
    } else if (p.kind === 'leave' || p.kind === 'expel') {
      const out = p.kind === 'expel';
      if (p.target === me) { this.party = null; msg(out ? 'You have been expelled from the party.' : 'You have left the party.'); }
      else { this.party = { id: p.id, leader: p.leader, members: keepHp(p.members) }; msg(out ? `'${p.name}' have been expelled from the party.` : `'${p.name}' have left the party.`); }
    } else if (p.kind === 'disband') {
      this.party = null; msg(p.target === me ? 'You have quit as the leader of the party. The party has been disbanded.' : 'You have left the party since the party leader quit.');
    } else if (p.kind === 'leader' && this.party) {
      this.party.leader = p.leader;
      const m = this.party.members.find((x) => x.id === p.leader);
      if (m) msg(p.reason ? `Due to the party leader disconnecting from the game, ${m.name} has been assigned as the new leader.` : `\t${m.name} has become the leader of the party.`);
    } else if (p.kind === 'levelJob') {
      const m = this.party?.members.find((x) => x.id === p.id);
      if (m) Object.assign(m, { level: p.level, job: p.job });
    } else if (p.kind === 'door' && this.party?.doors && p.slot < 6) {
      this.party.doors[p.slot] = p.door;
      this.refreshTownDoors(true);
      return;
    }
    // the party block carries each slot's id, name, map and Mystic Door
    if (this.party && p.slots) { this.party.slots = p.slots; this.party.doors = p.doors || this.party.doors || null; }
    if (['update', 'join', 'leave', 'expel', 'disband', 'created'].includes(p.kind)) this.refreshTownDoors(false);
    this.windows.wins.partyhp?.sync();
    // a search ends when you make a party, join one, quit as its leader, or someone joins once it has the members it
    // looked for
    const joined = p.kind === 'join' && p.name !== this.player.name && this.partySearch.members <= (this.party?.members.length || 0);
    if (p.kind === 'created' || (p.kind === 'join' && p.name === this.player.name) || (p.kind === 'disband' && p.target === me) || joined) this.partySearchEnd();
  }

  /** A whisper with your own whispers off in the Game Option warns you that the answer may not come (chat type 9). */
  whisperTo(name, text) {
    this.pendingWhisper = { name, text };
    this.net.whisper(name, text);
    if (text && !this.optionAllowed('whisper')) this.hud.message('Since the character has the whispers blocked at this point, you may not receive an answer.', CHAT_COLOR.result);
  }
  onWhisper(w) {
    // whispers off in the Game Option, or from someone on the Blacklist: not shown, and they are told so (a GM's
    // always shows)
    if (!w.gm && (!this.optionAllowed('whisper') || this.windows.wins.userlist?.blacklisted(w.from))) { this.net?.whisperBlock(w.from); return; }
    // who whispered you is your latest contact (what /whisper alone goes to, and first in the Whisper box's list)
    const sb = this.statusBar;
    if (sb) sb.whisperNames = [w.from, ...(sb.whisperNames || []).filter((n) => n !== w.from)].slice(0, 10);
    const ch = w.channel === this.channel ? '' : `[${this.channelNames?.[w.channel] || `Ch. ${w.channel + 1}`}]`;
    this.hud.message(`${w.from}${ch}>> ${this.masked(w.text)}`, CHAT_COLORS.whisper);
  }
  onWhisperResult(r) {
    const p = this.pendingWhisper;
    if (r.ok && p) this.hud.message(`${r.to}<< ${p.text}`, CHAT_COLORS.whisper);
    else if (!r.ok) this.hud.message(`Unable to find '${r.to}'`, CHAT_COLORS.notice);
    this.pendingWhisper = null;
  }
  /**
   * A /find answer, in the client's words: a map is "'name' is currently at 'street : map'." in grey (a GM also sees
   * the map's nine-digit id), an event map (millions mod 100 of 9, as 109xxxxxx) just "is at the event map." for
   * anyone but a GM; the Cash Shop and another channel (by its name) say so; anything else is "Unable to find". All
   * but the map line are in the error colour.
   */
  async onFindResult(f) {
    if (f.buddy) { this.windows.wins.userlist?.located(f); return; }
    const say = (t, color = CHAT_COLOR.error) => this.hud.message(t, color);
    if (f.type === 2) return say(`'${f.name}' is at the Cash Shop.`);
    if (f.type === 3) { const ch = this.channelNames?.[f.where]; return say(ch ? `'${f.name}' is at '${ch}'.` : `Unable to find '${f.name}'`); }
    if (f.type !== 1) return say(`Unable to find '${f.name}'`);
    if (Math.floor(f.where / 1000000) % 100 === 9 && !this.gm) return say(`'${f.name}' is at the event map.`);
    const id = this.gm ? ` (${String(f.where).padStart(9, '0')})` : '';
    say(`'${f.name}' is currently at '${await this.mapName(f.where)}'.${id}`, CHAT_COLORS.find);
  }
}
