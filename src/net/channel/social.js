/**
 * People: chat, whispers and server messages, buddies, party, guild and alliance, family, messenger, notes, the guild board, proposals and weddings, New Year cards, reports.
 *
 * These are ChannelSession's own methods, kept in a class of their own by subject: channel.js copies them onto
 * ChannelSession, so `this` in them is the session.
 */
import { PacketWriter } from '../packet.js';
import { C, S } from '../opcodes.js';
import { readMarriage, readNewYearCard, readCharLook, readItem } from '../proto.js';
import { readEmblem } from './shared.js';

const readGuildMember = (r) => ({ name: r.paddedString(13), job: r.int(), level: r.int(), rank: r.int(), online: r.int() === 1 });
/** A guild's record as GUILD_OPERATION 0x1A and the alliance packets carry it; a member's last field is their alliance rank. */
function readGuild(r) {
  const g = { id: r.int(), name: r.string(), ranks: [r.string(), r.string(), r.string(), r.string(), r.string()] };
  const ids = []; for (let n = r.ubyte(); n > 0; n--) ids.push(r.int());
  g.members = ids.map((id) => { const m = { id, ...readGuildMember(r) }; r.int(); m.allianceRank = r.int(); return m; });
  g.capacity = r.int(); g.emblem = readEmblem(r); g.notice = r.string(); g.gp = r.int(); g.alliance = r.int();
  return g;
}
/** A guild alliance's record: id, name, its five rank titles, its guilds' ids, capacity and notice. */
function readAlliance(r) {
  const a = { id: r.int(), name: r.string(), ranks: [r.string(), r.string(), r.string(), r.string(), r.string()] };
  a.guildIds = []; for (let n = r.ubyte(); n > 0; n--) a.guildIds.push(r.int());
  a.capacity = r.int(); a.notice = r.string();
  return a;
}

export class ChannelSocial {
  /** What the server sends about this part of the game: each packet's reader, registered on the connection. */
  _registerSocial() {
    const on = (op, fn) => this.conn.on(op, fn);
    // MEMO_RESULT 3: notes waiting for you (gift notices and the like): id, sender, text, time, fame
    on(S.MEMO_RESULT, (r) => {
      const mode = r.ubyte();
      if (mode === 4) { this.emit('memoSent'); return; }
      if (mode === 5) { this.emit('exclusiveAnswered'); this.emit('memoFailed', r.ubyte()); return; }
      if (mode !== 3) return;
      const notes = [];
      for (let n = r.ubyte(); n > 0; n--) notes.push({ id: r.int(), from: r.string().trim(), text: r.string(), time: r.long(), fame: r.ubyte() });
      this.emit('notes', notes);
    });
    // SERVERMESSAGE: 0 notice, 1 pop-up, 2 Megaphone, 3 Super Megaphone (+ channel, whisper ear), 4 the scrolling
    // header, 5 pink, 6 light blue, 7 an NPC's, 8 Item Megaphone (+ channel, ear, the item), 10 Triple Megaphone
    // (+ more lines, channels, ear), 11 a Gachapon prize ("name : got a(n)", the channel or -1 for the Cash Shop
    // Surprise, the town, the item)
    on(S.SERVERMESSAGE, (r) => {
      const type = r.ubyte();
      // the scrolling notice: a flag, and the text only when it is set (0 takes it down)
      if (type === 4) { const on = r.ubyte(); if (!on) { this.emit('notice', { type, msg: '' }); return; } }
      const n = { type, msg: r.string() };
      try {
        if (type === 6) n.item = r.int();          // a notice with an item attached
        else if (type === 7) n.npc = r.int();      // a notice in an NPC's dialog
        else if (type === 9) n.channel = r.ubyte() + 1;
        if (type === 3) { n.channel = r.ubyte() + 1; n.ear = r.bool(); }
        else if (type === 8) { n.channel = r.ubyte() + 1; n.ear = r.bool(); if (r.ubyte()) n.item = readItem(r, false); }
        else if (type === 0x0B) { n.channel = r.int(); n.town = r.string(); n.item = readItem(r, false); }
        else if (type === 10) {
          n.lines = [n.msg];
          for (let k = r.ubyte(); k > 1; k--) n.lines.push(r.string());
          // the channel, then the ear; a plain Cosmic server repeats the channel ten times, so its ear comes 9 later
          n.channel = r.ubyte() + 1; if (r.available > 1) r.skip(9); n.ear = r.bool();
        }
      } catch { /* an older server's shorter form: the text alone */ }
      // a server with USE_DEBUG on reports every hit ("Hitted MOB 100100, OID 1234"): not for the chat log
      if (type === 5 && /^Hitted (MOB|REACTOR) /.test(n.msg)) return;
      this.emit('notice', n);
    });
    // SPOUSE_CHAT: a line between husband and wife (5: from whom, 5, the text), echoed to both
    // 4: a byte, then your own line only when it is set (0: not married, or the spouse is offline); 5: from, a byte, the text
    on(S.SPOUSE_CHAT, (r) => {
      const mode = r.ubyte();
      if (mode === 5) { const from = r.string(); r.ubyte(); this.emit('spouseChat', from, r.string()); return; }
      if (r.ubyte()) this.emit('spouseChat', '', r.string());
      else this.emit('notice', { type: 5, msg: 'You are not married or your spouse is currently offline.' });
    });
    on(S.MARRIAGE_REQUEST, (r) => {
      const mode = r.ubyte();
      if (mode === 0) { const name = r.string(); this.emit('proposal', name, r.int()); }
      else if (mode === 9) this.emit('wishListInput');   // the couple writes their wish list
    });
    // WEDDING_GIFT_RESULT: 9 / 11 the couple's wishes (11 with what they were given), 10 / 15 what you were given, 12-14 / 16
    // answers. An item block: a mask (equip 4, use 8, setup 0x10, etc 0x20, cash 0x40), then for each type set a count
    // and the items; the types not set are kept as they were.
    on(S.WEDDING_GIFT_RESULT, (r) => {
      const mode = r.ubyte(), names = () => { const l = []; for (let n = r.ubyte(); n > 0; n--) l.push(r.string()); return l; };
      const block = () => {
        const mask = r.int(); r.int();
        const types = [], items = [];
        for (let t = 1; t <= 5; t++) {
          if (!(mask & (1 << (t + 1)))) continue;
          types.push(t);
          for (let n = r.ubyte(), i = 0; i < n; i++) items.push({ ...readItem(r, false), groupIndex: i });
        }
        return { types, items };
      };
      const e = { mode };
      if (mode === 9) e.names = names();
      else if (mode === 11) { e.names = names(); e.block = block(); }
      else if (mode === 10 || mode === 15) e.block = block();
      else if (![12, 13, 14, 16].includes(mode)) return;
      this.emit('weddingGifts', e);
    });
    // MARRIAGE_RESULT: 0x0b / 0x0c the record (engaged / married), 0x0f an invitation (groom, bride, type), 0x24 a message
    on(S.MARRIAGE_RESULT, (r) => {
      const mode = r.ubyte(), e = { mode };
      if (mode === 0x0b || mode === 0x0c) e.record = readMarriage(r);
      else if (mode === 0x0f) { e.groom = r.string(); e.bride = r.string(); e.type = r.short(); }
      else if (mode === 0x24 && r.ubyte()) e.text = r.string();
      this.emit('marriageResult', e);
    });
    // NEW_YEAR_CARD_RES: 4 sent / 6 received (the card), 5/7/9/0xb refused (reason), 8 deleted, 0xa / 0xc cards
    // waiting (id, sender), 0xd someone here holds a card, 0xe a card is gone; every answer frees the request
    on(S.NEW_YEAR_CARD_RES, (r) => {
      this.emit('exclusiveAnswered');
      const mode = r.ubyte(), e = { mode };
      if (mode === 4 || mode === 6) e.card = readNewYearCard(r);
      else if ([5, 7, 9, 0xb].includes(mode)) e.reason = r.ubyte();
      else if (mode === 8 || mode === 0xe) e.id = r.int();
      else if (mode === 0xa) {
        e.cards = [];
        const n = r.int();
        if (n > 0 && n < 100) for (let i = 0; i < n; i++) { const id = r.int(); r.int(); e.cards.push({ id, sender: r.string() }); }
      } else if (mode === 0xc) { const id = r.int(); e.cards = [{ id, sender: r.string() }]; }
      else if (mode === 0xd) { e.id = r.int(); e.charId = r.int(); }
      this.emit('newYearCard', e);
    });
    on(S.CHATTEXT, (r) => this.emit('chat', { id: r.int(), gm: r.bool(), text: r.string(), show: r.ubyte() }));
    // ---- buddy list (CWvsContext::OnFriendResult)
    const fixed = (r, n) => { const b = r.bytes(n); let s = ''; for (const c of b) { if (!c) break; s += String.fromCharCode(c); } return s; };
    // a buddy's 39-byte record; flag 1: a request still waiting for an answer
    const buddy = (r) => ({ id: r.int(), name: fixed(r, 13), pending: r.ubyte() === 1, channel: r.int(), group: fixed(r, 17) });
    on(S.BUDDYLIST, (r) => {
      const op = r.ubyte();
      if (op === 7 || op === 10 || op === 0x12) {
        // the records, then whether each one is in the Cash Shop
        const list = [];
        for (let n = r.ubyte(); n > 0 && r.available >= 39; n--) list.push(buddy(r));
        for (const b of list) b.inShop = r.available >= 4 && r.int() !== 0;
        this.emit('buddies', list);
      } else if (op === 8) {
        // one buddy's record again, and whether it is in the Cash Shop
        const id = r.int();
        if (r.available < 40) return;
        const entry = buddy(r);
        entry.inShop = r.ubyte() !== 0;
        this.emit('buddyUpdate', id, entry);
      } else if (op === 9) {
        // a request: who it's from, then their buddy record (the list keeps it as a pending entry) and an in-shop byte
        const id = r.int(), name = r.string();
        let entry = null;
        if (r.available >= 40) { entry = buddy(r); entry.inShop = r.ubyte() !== 0; }
        this.emit('buddyRequest', { id, name, entry });
      } else if (op === 0x14) {
        const id = r.int(), inShop = r.ubyte() !== 0;
        this.emit('buddyChannel', id, r.int(), inShop);
      } else if (op === 0x15) this.emit('buddyCapacity', r.ubyte());
      else if (op === 0x10 || op === 0x11 || op === 0x13 || op === 0x16) this.emit('buddyMessage', op, r.available && r.ubyte() ? r.string() : null);   // the server's reason, if it gives one
      else this.emit('buddyMessage', op);
    });
    // ---- party (CWvsContext::OnPartyResult)
    const partyStatus = (r) => {
      const ids = Array.from({ length: 6 }, () => r.int()), names = ids.map(() => fixed(r, 13));
      const jobs = ids.map(() => r.int()), levels = ids.map(() => r.int()), channels = ids.map(() => r.int());
      const leader = r.int(), maps = ids.map(() => r.int());
      // each slot's Mystic Door: its town, the field it was opened in, and where (16 bytes a slot)
      const doors = r.available >= 96 ? ids.map(() => ({ town: r.int(), area: r.int(), x: r.int(), y: r.int() })) : null;
      const members = ids.map((id, i) => ({ id, slot: i, name: names[i], job: jobs[i], level: levels[i], channel: channels[i], map: maps[i] })).filter((m) => m.id);
      return { leader, members, slots: ids.map((id, i) => ({ id, name: names[i], map: maps[i] })), doors };
    };
    // ---- guilds: GUILD_OPERATION sub-ops (GuildPackets); messages are bare codes, 53-55 add a name
    on(S.GUILD_OPERATION, (r) => {
      const op = r.ubyte(), e = (kind, d = {}) => this.emit('guild', { kind, ...d });
      const member = () => readGuildMember(r);
      if (op === 0x01) e('askName');
      else if (op === 0x03) { r.int(); e('agreement', { master: r.string(), name: r.string() }); }
      else if (op === 0x05) e('invite', { id: r.int(), from: r.string() });
      else if (op === 0x1A) {
        e('info', { guild: r.ubyte() ? readGuild(r) : null });
      } else if (op === 0x27) {
        const gid = r.int(), id = r.int(), m = { id, ...member() };
        if (r.available >= 8) { r.int(); m.allianceRank = r.int(); }
        e('join', { gid, member: m });
      }
      else if (op === 0x2C || op === 0x2F) e(op === 0x2F ? 'expel' : 'leave', { gid: r.int(), id: r.int(), name: r.string() });
      else if (op === 0x32) e('disband', { gid: r.int() });
      else if (op === 0x3A) e('capacity', { gid: r.int(), capacity: r.ubyte() });
      else if (op === 0x3C) e('levelJob', { gid: r.int(), id: r.int(), level: r.int(), job: r.int() });
      else if (op === 0x3D) e('online', { gid: r.int(), id: r.int(), online: r.bool() });
      else if (op === 0x3E) { r.int(); e('ranks', { ranks: [r.string(), r.string(), r.string(), r.string(), r.string()] }); }
      else if (op === 0x40) e('rank', { gid: r.int(), id: r.int(), rank: r.ubyte() });
      else if (op === 0x42) { r.int(); e('emblem', { emblem: readEmblem(r) }); }
      else if (op === 0x44) { r.int(); e('notice', { notice: r.string() }); }
      else if (op === 0x48) { r.int(); e('gp', { gp: r.int() }); }
      else if (op === 0x11) e('makeMark');
      else if (op === 0x49) {
        // the ranking board: the NPC's id, then each guild's name, GP and emblem (logo, its colour, background, its colour)
        r.int();
        const list = [];
        for (let n = r.int(); n > 0; n--) list.push({ name: r.string(), gp: r.int(), emblem: { logo: r.int(), logoColor: r.int(), bg: r.int(), bgColor: r.int() } });
        e('board', { list });
      }
      // the Guild Quest queue: channel, then place (an int; some servers send a byte)
      else if (op === 0x4C) { const channel = r.ubyte(); e('gpqQueue', { channel, pos: r.available >= 4 ? r.int() : r.ubyte() }); }
      else if (op === 0x4E) { const ok = r.ubyte(); e('message', { code: op, ok, text: r.available >= 2 ? r.string() : '' }); }
      else e('message', { code: op, name: op >= 53 && op <= 55 && r.available ? r.string() : '' });
    });
    on(S.GUILD_NAME_CHANGED, (r) => this.emit('guildName', r.int(), r.string()));
    on(S.GUILD_MARK_CHANGED, (r) => this.emit('guildMark', r.int(), readEmblem(r)));
    on(S.PARTY_OPERATION, (r) => {
      const op = r.ubyte();
      if (op === 8) this.emit('party', { kind: 'created', id: r.int() });
      else if (op === 4) { const id = r.int(), name = r.string(); this.emit('partyInvite', { id, name, autoJoin: r.available ? r.ubyte() : 0 }); }   // autoJoin: Party Search's byte, sent back as it came
      else if (op === 7 || op === 0x22) { const id = r.int(); this.emit('party', { kind: 'update', id, ...partyStatus(r) }); }
      else if (op === 0x0F) { const id = r.int(), name = r.string(); this.emit('party', { kind: 'join', id, name, ...partyStatus(r) }); }
      else if (op === 0x0C) {
        const id = r.int(), target = r.int();
        if (r.ubyte() === 0) this.emit('party', { kind: 'disband', id, target });
        else { const expel = r.ubyte() === 1, name = r.string(); this.emit('party', { kind: expel ? 'expel' : 'leave', id, target, name, ...partyStatus(r) }); }
      } else if (op === 0x1B) { const leader = r.int(); this.emit('party', { kind: 'leader', leader, reason: r.available ? r.ubyte() : 0 }); }
      else if (op === 0x23) { if (r.available >= 12) this.emit('party', { kind: 'levelJob', id: r.int(), level: r.int(), job: r.int() }); }
      else if (op === 0x24) { const ok = r.available ? r.ubyte() : 0; this.emit('partyMessage', op, ok && r.available >= 2 ? r.string() : ''); }
      // a member's Mystic Door: their slot, then its town, field and place
      else if (op === 0x25) { const slot = r.ubyte(), town = r.int(), area = r.int(); this.emit('party', { kind: 'door', slot, door: { town, area, x: r.short(), y: r.short() } }); }
      else this.emit('partyMessage', op, r.available >= 2 ? r.string() : '');
    });
    on(S.UPDATE_PARTYMEMBER_HP, (r) => this.emit('partyHp', r.int(), r.int(), r.int()));
    // NOTIFY_LEVELUP: a guildmate (2) or family member levelled
    on(S.NOTIFY_LEVELUP, (r) => { const type = r.ubyte(), level = r.int(); this.emit('notifyLevel', { type, level, name: r.string() }); });
    // a guildmate's (0) or family member's (1) job advancement and marriage
    on(S.NOTIFY_JOB_CHANGE, (r) => { const type = r.ubyte(), job = r.int(); this.emit('notifyJob', { type, job, name: r.string() }); });
    on(S.NOTIFY_MARRIAGE, (r) => { const type = r.ubyte(); this.emit('notifyMarriage', { type, name: r.string() }); });
    // UPDATE_CHAR_BOX: a character's shop / game sign changed (type 0 = taken down)
    // ---- Family (the game server's PacketCreator getFamilyInfo / showPedigree / loadFamily / sendFamily*)
    // FAMILY_PRIVILEGE_LIST (at login): per privilege its type, reputation cost, uses allowed, name and description
    on(S.FAMILY_PRIVILEGE_LIST, (r) => this.emit('family', { op: 'privileges', list: Array.from({ length: r.int() }, () => ({ type: r.ubyte(), cost: r.int(), limit: r.int(), name: r.string(), desc: r.string() })) }));
    // FAMILY_INFO_RESULT: your reputation (now, all-time, today), juniors (have / allowed), the leader, family name and precepts, uses per privilege
    on(S.FAMILY_INFO_RESULT, (r) => {
      const f = { rep: r.int(), totalRep: r.int(), todayRep: r.int(), juniors: r.short(), maxJuniors: r.short() };
      r.short();
      Object.assign(f, { leader: r.int(), name: r.string(), message: r.string(), used: {} });
      for (let n = r.int(); n > 0; n--) f.used[r.int()] = r.int();
      this.emit('family', { op: 'info', info: f });
    });
    // FAMILY_CHART_RESULT (the pedigree): whose it is, its members (id, senior id, job, level, online, reputation..., channel, name),
    // then counts (-1 = members in all, 0 = seniors above, else that member's juniors in all), privileges used, the Add flag
    on(S.FAMILY_CHART_RESULT, (r) => {
      const self = r.int(), members = [];
      for (let n = r.int(); n > 0; n--) {
        const m = { id: r.int(), senior: r.int(), job: r.short(), level: r.ubyte(), online: r.bool(), rep: r.int(), totalRep: r.int(), toSenior: r.int(), todayRep: r.int(), channel: r.int(), minutes: r.int() };
        m.name = r.string();
        members.push(m);
      }
      const counts = {};
      for (let n = r.int(); n > 0; n--) counts[r.int()] = r.int();
      for (let n = r.int(); n > 0; n--) { r.int(); r.int(); }
      this.emit('family', { op: 'chart', self, members, counts, canAdd: r.available >= 2 ? r.short() !== 0 : true });
    });
    on(S.FAMILY_RESULT, (r) => this.emit('family', { op: 'result', code: r.int(), mesos: r.int() }));
    // the guild BBS: 6 a page of the list (a notice flag and the notice, the total, then the threads), 7 a thread with its
    // replies, 8 the thread was deleted
    on(S.GUILD_BBS_PACKET, (r) => {
      const op = r.ubyte();
      const entry = () => ({ id: r.int(), writer: r.int(), title: r.string(), time: r.long(), icon: r.int(), replies: r.int() });
      if (op === 6) {
        const notice = r.ubyte() ? entry() : null, total = r.int(), threads = [];
        if (total > 0) for (let n = r.int(); n > 0; n--) threads.push(entry());
        this.emit('bbs', { op: 'list', notice, total, threads });
      } else if (op === 7) {
        const id = r.int(), writer = r.int(), time = r.long(), title = r.string(), body = r.string(), icon = r.int(), replies = [];
        for (let n = r.int(); n > 0; n--) replies.push({ id: r.int(), writer: r.int(), time: r.long(), text: r.string() });
        this.emit('bbs', { op: 'thread', thread: { id, writer, time, title, body, icon, replies } });
      } else if (op === 8) this.emit('bbs', { op: 'deleted' });
    });
    on(S.FAMILY_JOIN_REQUEST, (r) => this.emit('family', { op: 'invite', id: r.int(), name: r.string() }));
    on(S.FAMILY_JOIN_REQUEST_RESULT, (r) => this.emit('family', { op: 'joined', ok: r.bool(), name: r.string() }));
    on(S.FAMILY_JOIN_ACCEPTED, (r) => this.emit('family', { op: 'senior', name: r.string() }));
    on(S.FAMILY_REP_GAIN, (r) => this.emit('family', { op: 'rep', gain: r.int(), from: r.string() }));
    on(S.FAMILY_NOTIFY_LOGIN_OR_LOGOUT, (r) => this.emit('family', { op: 'login', online: r.bool(), name: r.string() }));
    on(S.FAMILY_SUMMON_REQUEST, (r) => this.emit('family', { op: 'summon', from: r.string(), family: r.string() }));
    // MESSENGER: 0 someone is in a spot (spot, look, name, channel), 1 your own spot, 2 a spot emptied,
    // 3 an invitation (from, messenger id), 4 your invitation went out (name, 1) or found no one (name, 0),
    // 5 it was declined (name), 6 a line of chat ("name : text"), 7 someone's look changed
    on(S.MESSENGER, (r) => {
      const op = r.ubyte();
      if (op === 0 || op === 7) {
        const pos = r.ubyte(), look = readCharLook(r), name = r.string(), channel = r.ubyte();
        this.emit('messenger', { op: op === 0 ? 'add' : 'update', pos, look, name, channel, announce: op === 0 && r.ubyte() !== 0 });
      }
      else if (op === 1) { const pos = r.ubyte(); this.emit('messenger', { op: 'join', pos: pos > 127 ? pos - 256 : pos }); }
      else if (op === 2) this.emit('messenger', { op: 'remove', pos: r.ubyte() });
      else if (op === 3) { const from = r.string(); r.ubyte(); this.emit('messenger', { op: 'invite', from, id: r.int() }); }
      else if (op === 4) { const name = r.string(); this.emit('messenger', { op: 'invited', name, ok: r.ubyte() === 1 }); }
      else if (op === 5) { const name = r.string(); this.emit('messenger', { op: 'declined', name, mode: r.ubyte() }); }
      else if (op === 6) this.emit('messenger', { op: 'chat', text: r.string() });
      // the whole room again: each spot 0 empty, 1 as it is, else who sits there (look, name, channel)
      else if (op === 8) {
        const seats = [];
        for (let i = 0; i < 3; i++) {
          const f = r.ubyte();
          seats.push(f === 0 ? null : f === 1 ? undefined : { look: readCharLook(r), name: r.string(), channel: r.ubyte() });
        }
        this.emit('messenger', { op: 'room', seats });
      }
    });
    // Report: whether it is open (sent at login), the hours it is open (0 and 0: always), the answer to one
    on(S.CLAIM_STATUS_CHANGED, (r) => this.emit('claimStatus', r.ubyte() !== 0));
    on(S.CLAIM_AVAILABLE_TIME, (r) => { const from = r.ubyte(); this.emit('claimHours', from, r.ubyte()); });
    on(S.SUE_CHARACTER_RESULT, (r) => this.emit('sueResult', r.ubyte()));
    // CLAIM_RESULT: a code; 2 (made) also carries whether you may report again today and the reports left this week
    on(S.CLAIM_RESULT, (r) => {
      const code = r.ubyte();
      if (code !== 2) { this.emit('claimResult', code); return; }
      const again = r.ubyte() !== 0;
      this.emit('claimResult', code, again, r.int());
    });
    // MULTICHAT mode: 0 buddy, 1 party, 2 guild, 3 alliance
    on(S.MULTICHAT, (r) => this.emit('groupChat', { mode: r.ubyte(), name: r.string(), text: r.string() }));
    // WHISPER (CField::OnWhisper): flags LOCATION 1, WHISPER 2, RESULT 8, RECEIVE 0x10, LOCATION_FRIEND 0x40
    on(S.WHISPER, (r) => {
      const flag = r.ubyte();
      if (flag === 0x12) { this.emit('whisper', { from: r.string(), channel: r.ubyte(), gm: r.bool(), text: r.string() }); return; }
      if (flag === 0x0A) { this.emit('whisperResult', { to: r.string(), ok: r.bool() }); return; }
      // the one you whispered had whispers off or you on their Blacklist (a plain Cosmic server never sends it)
      if (flag === 0x22) { this.emit('whisperBlocked', { name: r.string(), notFound: r.bool() }); return; }
      if (flag === 0x09 || flag === 0x48) {
        const name = r.string(), type = r.ubyte(), where = r.int();
        this.emit('findResult', { name, type, where, buddy: flag === 0x48 });
      }
    });
    on(S.FAMILY_SET_PRIVILEGE, (r) => {
      const type = r.ubyte();
      if (!type) { this.emit('familyPrivilege', null); return; }
      const a = r.int(), b = r.int(), c = r.int(), neg = r.ubyte() !== 0, ms = r.int();
      this.emit('familyPrivilege', { type, a, b, c, ms: neg ? -ms : ms });
    });
    // guild alliances: 3 an invitation (the alliance's id, who sent it, their guild's name); the rest keep the
    // alliance and its other guilds' records (0x0C the alliance, 0x0D guilds, 0x0F both, 0x10 a guild gone, 0x12 one
    // joined, 0x17 the alliance again, 0x1E one guild again) or change one thing in them
    on(S.ALLIANCE_OPERATION, (r) => {
      const op = r.ubyte(), e = (kind, d = {}) => this.emit('alliance', { kind, ...d });
      if (op === 0x03) {
        const id = r.int(), from = r.string(), guildName = r.available >= 2 ? r.string() : '';
        this.emit('allianceInvite', id, from, guildName);
      } else if (op === 0x0C) e('info', { alliance: r.ubyte() ? readAlliance(r) : null });
      else if (op === 0x0D) { const guilds = []; for (let n = r.int(); n > 0; n--) guilds.push(readGuild(r)); e('guilds', { guilds }); }
      else if (op === 0x0E) e('online', { aid: r.int(), gid: r.int(), id: r.int(), online: r.ubyte() !== 0 });
      else if (op === 0x0F) { const alliance = readAlliance(r); e('full', { alliance, guilds: alliance.guildIds.map(() => readGuild(r)) }); }
      else if (op === 0x10) { const alliance = readAlliance(r), gid = r.int(), guild = readGuild(r); e('removed', { alliance, gid, guild, expelled: r.ubyte() !== 0 }); }
      else if (op === 0x12) { const alliance = readAlliance(r), gid = r.int(); e('added', { alliance, gid, guild: readGuild(r) }); }
      else if (op === 0x17) e('update', { alliance: readAlliance(r) });
      else if (op === 0x18) e('levelJob', { aid: r.int(), gid: r.int(), id: r.int(), level: r.int(), job: r.int() });
      else if (op === 0x19) e('leader', { aid: r.int(), from: r.int(), to: r.int() });
      else if (op === 0x1A) { const aid = r.int(); e('titles', { aid, ranks: [r.string(), r.string(), r.string(), r.string(), r.string()] }); }
      else if (op === 0x1B) e('rank', { id: r.int(), rank: r.ubyte() });
      else if (op === 0x1C) e('notice', { aid: r.int(), notice: r.string() });
      else if (op === 0x1D) e('disband', { aid: r.int() });
      else if (op === 0x1E) { const aid = r.int(), gid = r.int(); e('guild', { aid, gid, guild: readGuild(r) }); }
    });
  }

  chat(text) { this.send(new PacketWriter(C.GENERAL_CHAT).string(text).byte(0)); }
  /** type: 0 buddy (recipients = buddy ids), 1 party, 2 guild, 3 alliance */
  groupChat(type, text, recipients = []) {
    const w = new PacketWriter(C.MULTI_CHAT).byte(type).byte(recipients.length);
    for (const id of recipients) w.int(id);
    this.send(w.string(text));
  }
  /** REPORT: 0 an illegal program, 1 a conversation (with its chat lines); the name, the reason and the description. */
  report(type, name, reason, text, chatLog = '') {
    const w = new PacketWriter(C.REPORT).byte(type).string(name).byte(reason).string(text);
    if (type) w.string(chatLog);
    this.send(w);
  }
  whisper(name, text) { this.send(new PacketWriter(C.WHISPER).byte(0x06).string(name).string(text)); }
  /** A whisper not taken (whispers off in the Game Option, or a Blacklisted sender): 0x22 and their name. */
  whisperBlock(name) { this.send(new PacketWriter(C.WHISPER).byte(0x22).string(name)); }
  find(name) { this.send(new PacketWriter(C.WHISPER).byte(0x05).string(name)); }
  /** Where a buddy is, for the Buddy tab's location line (answered with flag 0x48). */
  findBuddy(name) { this.send(new PacketWriter(C.WHISPER).byte(0x44).string(name)); }
  /** RING_ACTION: 0 propose (partner, ring box), 1 withdraw, 2 answer (accepted, proposer, their id), 5 invite a guest (name, marriage, slot), 6 open an invitation (slot, item) */
  propose(name, itemId) { this.send(new PacketWriter(C.RING_ACTION).byte(0).string(name).int(itemId)); }
  withdrawProposal() { this.send(new PacketWriter(C.RING_ACTION).byte(1)); }
  breakEngagement(itemId) { this.send(new PacketWriter(C.RING_ACTION).byte(3).int(itemId)); }
  /** RING_ACTION 9: the couple's wish list. WEDDING_ACTION 6 give (slot, item, count), 7 take (type, index), 8 close. */
  weddingWishList(list) { const w = new PacketWriter(C.RING_ACTION).byte(9).short(list.length); for (const s of list) w.string(s); this.send(w); }
  weddingGive(slot, itemId, qty) { this.send(new PacketWriter(C.WEDDING_ACTION).byte(6).short(slot).int(itemId).short(qty)); }
  weddingTake(type, index) { this.send(new PacketWriter(C.WEDDING_ACTION).byte(7).byte(type).byte(index)); }
  answerProposal(ok, name, id) { this.send(new PacketWriter(C.RING_ACTION).byte(2).byte(ok ? 1 : 0).string(name).int(id)); }
  inviteGuest(name, marriageId, slot) { this.send(new PacketWriter(C.RING_ACTION).byte(5).string(name).int(marriageId).int(slot)); }
  openInvitation(slot, itemId) { this.send(new PacketWriter(C.RING_ACTION).byte(6).int(slot).int(itemId)); }
  /** NEW_YEAR_CARD_REQUEST: 0 send (slot, item, to, message), 1 accept a card */
  sendNewYearCard(slot, itemId, to, text) { this.send(new PacketWriter(C.NEW_YEAR_CARD_REQUEST).byte(0).short(slot).int(itemId).string(to).string(text)); }
  acceptNewYearCard(id) { this.send(new PacketWriter(C.NEW_YEAR_CARD_REQUEST).byte(1).int(id)); }
  /** USE_CASH_ITEM for a Memo (509xxxx): who to, the note. */
  useMemo(slot, itemId, to, text) { this.useCashItem(slot, itemId, (w) => w.string(to).string(text)); }
  /** BUDDYLIST_MODIFY: 1 add (name, group), 2 accept (cid), 3 delete / deny (cid) */
  buddyAdd(name, group = 'Default Group') { this.send(new PacketWriter(C.BUDDYLIST_MODIFY).byte(1).string(name).string(group)); }
  buddyAccept(cid) { this.send(new PacketWriter(C.BUDDYLIST_MODIFY).byte(2).int(cid)); }
  buddyDelete(cid) { this.send(new PacketWriter(C.BUDDYLIST_MODIFY).byte(3).int(cid)); }
  /** PARTY_OPERATION: 1 create, 2 leave, 3 join (party id), 4 invite (name), 5 expel (cid), 6 make leader (cid) */
  partyOp(op, arg) {
    const w = new PacketWriter(C.PARTY_OPERATION).byte(op);
    if (typeof arg === 'string') w.string(arg); else if (arg !== undefined) w.int(arg);
    this.send(w);
  }
  /** PARTY_OPERATION 2, leave: the client sends a 0 byte after it. */
  partyLeave() { this.send(new PacketWriter(C.PARTY_OPERATION).byte(2).byte(0)); }
  // ---- your Hired Merchant: HIRED_MERCHANT_REQUEST asks whether one may open here (ENTRUSTED_SHOP_CHECK_RESULT answers);
  // in its room TAKE_ITEM_BACK 0x26, MERCHANT_ORGANIZE 0x28 (collect the mesos, drop sold-out rows), CLOSE_MERCHANT 0x29
  // (close it, the stock back to you), MAINTENANCE_OFF 0x27 (leave and reopen it)
  // ---- Family
  familyOpen() { this.send(new PacketWriter(C.OPEN_FAMILY)); }
  familyChart(name) { this.send(new PacketWriter(C.OPEN_FAMILY_PEDIGREE).string(name)); }
  familyAdd(name) { this.send(new PacketWriter(C.ADD_FAMILY).string(name)); }
  familyAnswer(inviterId, name, accept) { this.send(new PacketWriter(C.ACCEPT_FAMILY).int(inviterId).string(name).byte(accept ? 1 : 0)); }
  /** SEPARATE_FAMILY_BY_SENIOR: let a junior of yours go; SEPARATE_FAMILY_BY_JUNIOR: leave your senior */
  familyDropJunior(id) { this.send(new PacketWriter(C.SEPARATE_FAMILY_BY_SENIOR).int(id)); }
  familyLeaveSenior() { this.send(new PacketWriter(C.SEPARATE_FAMILY_BY_JUNIOR)); }
  /** USE_FAMILY: a privilege by index (Family Reunion / Summon Family name the member) */
  familyUse(index, name) { const w = new PacketWriter(C.USE_FAMILY).int(index); if (name) w.string(name); this.send(w); }
  familyPrecepts(text) { this.send(new PacketWriter(C.CHANGE_FAMILY_MESSAGE).string(text)); }
  familySummonAnswer(family, accept) { this.send(new PacketWriter(C.FAMILY_SUMMON_RESPONSE).string(family).byte(accept ? 1 : 0)); }
  /** SPOUSE_CHAT: to your husband or wife (the server finds them; the first string is ignored) */
  spouseChat(text) { this.send(new PacketWriter(C.SPOUSE_CHAT).string('').string(text)); }
  /** MESSENGER: 0 open one (id 0) or accept an invitation (its id), 2 leave, 3 invite, 5 decline, 6 chat ("name : text") */
  messengerJoin(id = 0) { this.send(new PacketWriter(C.MESSENGER).byte(0).int(id)); }
  messengerLeave() { this.send(new PacketWriter(C.MESSENGER).byte(2)); }
  messengerInvite(name) { this.send(new PacketWriter(C.MESSENGER).byte(3).string(name)); }
  /** A Messenger invitation turned down; one refused by the Game Option or the Blacklist adds your name and 1. */
  /** MESSENGER 5: who asked, your name, then 1 when turned down by itself (Game Option or Blacklist), 0 when you said no. */
  messengerDecline(from, me, auto) { this.send(new PacketWriter(C.MESSENGER).byte(5).string(from).string(me).byte(auto ? 1 : 0)); }
  messengerChat(text) { this.send(new PacketWriter(C.MESSENGER).byte(6).string(text)); }
  /** GUILD_OPERATION: 2 create, 5 invite, 6 join, 7 leave, 8 expel, 0xD rank titles, 0xE rank, 0xF emblem, 0x10 notice, 0x1E agree */
  guildOp(op, ...args) {
    const w = new PacketWriter(C.GUILD_OPERATION).byte(op);
    for (const a of args) if (typeof a === 'string') w.string(a); else w.int(a);
    this.send(w);
  }   // 0x1B: yes to the storing fee
  /** BBS_OPERATION 0: post (edit flag, the thread when editing, notice flag, title, text, emoticon). */
  bbsPost(edit, id, notice, title, text, icon) {
    const w = new PacketWriter(C.BBS_OPERATION).byte(0).byte(edit ? 1 : 0);
    if (edit) w.int(id);
    this.send(w.byte(notice ? 1 : 0).string(title).string(text).int(icon));
  }
  /** BBS_OPERATION 1 delete a thread, 2 a page of the list, 3 open a thread, 4 reply, 5 delete a reply. */
  bbsDelete(id) { this.send(new PacketWriter(C.BBS_OPERATION).byte(1).int(id)); }
  bbsList(page) { this.send(new PacketWriter(C.BBS_OPERATION).byte(2).int(page)); }
  bbsShow(id) { this.send(new PacketWriter(C.BBS_OPERATION).byte(3).int(id)); }
  bbsReply(id, text) { this.send(new PacketWriter(C.BBS_OPERATION).byte(4).int(id).string(text)); }
  bbsReplyDelete(id, reply) { this.send(new PacketWriter(C.BBS_OPERATION).byte(5).int(id).int(reply)); }
  guildRank(cid, rank) { this.send(new PacketWriter(C.GUILD_OPERATION).byte(0x0E).int(cid).byte(rank)); }
  guildEmblem(e) { this.send(new PacketWriter(C.GUILD_OPERATION).byte(0x0F).short(e.bg).byte(e.bgColor).short(e.logo).byte(e.logoColor)); }
  guildAgree(ok, charId) { this.send(new PacketWriter(C.GUILD_OPERATION).byte(0x1E).int(charId).byte(ok ? 1 : 0)); }
  /** ALLIANCE_OPERATION 4: take a guild alliance's invitation (its id, and the inviter's guild name). */
  allianceAccept(id, guildName = '') { this.send(new PacketWriter(C.ALLIANCE_OPERATION).byte(4).int(id).string(guildName)); }
  /**
   * ALLIANCE_OPERATION from the Alliance tab: 1 ask for the alliance again, 2 leave, 3 invite a guild (its name),
   * 0x0A the notice. allianceExpel 6 (guild, alliance), allianceLeader 7 (the new leader), allianceRank 9 (who, 1 up / 0 down).
   */
  allianceOp(mode, text = null) { const w = new PacketWriter(C.ALLIANCE_OPERATION).byte(mode); if (text !== null) w.string(text); this.send(w); }
  /** ALLIANCE_OPERATION 8: the alliance's five rank titles. */
  allianceTitles(ranks) { const w = new PacketWriter(C.ALLIANCE_OPERATION).byte(8); for (let i = 0; i < 5; i++) w.string(ranks[i] || ''); this.send(w); }
  allianceExpel(gid, aid) { this.send(new PacketWriter(C.ALLIANCE_OPERATION).byte(6).int(gid).int(aid)); }
  allianceLeader(cid) { this.send(new PacketWriter(C.ALLIANCE_OPERATION).byte(7).int(cid)); }
  allianceRank(cid, up) { this.send(new PacketWriter(C.ALLIANCE_OPERATION).byte(9).int(cid).byte(up ? 1 : 0)); }
  /** DENY_ALLIANCE_REQUEST 0x16: turn a guild alliance's invitation down (the inviter, your guild's name). */
  allianceDeny(from, guildName = '', reason = 0x16) { this.send(new PacketWriter(C.DENY_ALLIANCE_REQUEST).byte(reason).string(from).string(guildName)); }
  /** DENY_GUILD_REQUEST: 0x37 refused, 0x36 busy with another invitation, 0x35 not taking invitations. */
  guildDeny(from, code = 0x37, me = '') { this.send(new PacketWriter(C.DENY_GUILD_REQUEST).byte(code).string(from).string(me)); }
  /** PARTY_SEARCH_START: level range, how many members, the job bits; PARTY_SEARCH_UPDATE ends the search */
  partySearchStart(min, max, members, jobs) { this.send(new PacketWriter(C.PARTY_SEARCH_START).int(min).int(max).int(members).int(jobs)); }
  partySearchStop() { this.send(new PacketWriter(C.PARTY_SEARCH_UPDATE)); }
  /**
   * DENY_PARTY_REQUEST: why, who asked, your name. 0x15 turned down by itself (Game Option or Blacklist), 0x16 with a
   * party invitation already open, 0x17 you said no.
   */
  partyDeny(inviter, me, why) { this.send(new PacketWriter(C.DENY_PARTY_REQUEST).byte(why).string(inviter).string(me)); }
  /** PARTY_OPERATION 3, joining a party you were invited to: 0 from the invitation, or Party Search's byte. */
  partyJoin(partyId, b = 0) { this.send(new PacketWriter(C.PARTY_OPERATION).byte(3).int(partyId).byte(b)); }
}
