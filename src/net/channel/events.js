/**
 * Event maps: the wedding hall, OX Quiz, Snowball, Coconut, the Ariant arena, the Monster Carnival, the Witch Tower, the guild boss, the Pyramid, the Dojo and Rock-Paper-Scissors.
 *
 * These are ChannelSession's own methods, kept in a class of their own by subject: channel.js copies them onto
 * ChannelSession, so `this` in them is the session.
 */
import { PacketWriter } from '../packet.js';
import { C, S } from '../opcodes.js';

export class ChannelEvents {
  /** What the server sends about this part of the game: each packet's reader, registered on the connection. */
  _registerEvents() {
    const on = (op, fn) => this.conn.on(op, fn);
    on(S.ARIANT_RESULT, (r) => this.emit('serverNotice', r.string()));
    // a proposal to you (0: who, their id); 9 the wedding wish list
    // a wedding hall's ceremony: the step reached (with the groom's and bride's ids), and its end
    on(S.WEDDING_PROGRESS, (r) => { const step = r.ubyte(), groom = r.int(), bride = r.int(); this.emit('weddingProgress', step, groom, bride); });
    on(S.WEDDING_CEREMONY_END, () => this.emit('weddingEnd'));
    // the field's timer: type 2 counts down from a number of seconds (a party quest, an event, a boat ride)
    // OX_QUIZ: question (1) or answer (0), the Etc/OXQuiz.img set and number (0 takes the quiz's notice down)
    on(S.OX_QUIZ, (r) => { const ask = r.ubyte(), set = r.ubyte(), id = r.ushort(); this.emit('oxQuiz', ask !== 0, set, id); });
    // the family privilege in use: its type (0: none), the privilege's index, two more values, then its time left
    // WITCH_TOWER_SCORE: the keys you hold; GUILD_BOSS_HEALER_MOVE: the healer's new y; GUILD_BOSS_PULLEY_STATE: the pulley's state
    on(S.WITCH_TOWER_SCORE, (r) => this.emit('witchTowerScore', r.ubyte()));
    on(S.GUILD_BOSS_HEALER_MOVE, (r) => this.emit('guildBossHealer', r.short()));
    on(S.GUILD_BOSS_PULLEY_STATE, (r) => this.emit('guildBossPulley', r.ubyte()));
    // the Snowball event's wall: thrown back left (and up)
    on(S.LEFT_KNOCK_BACK, () => this.emit('leftKnockBack'));
    // the Snowball event: its state, both snowmen's HP and each snowball's position and speed; the first one also
    // carries what a blow to a snowball and to a snowman (usual / 1 in 10) sends
    on(S.SNOWBALL_STATE, (r) => {
      const state = r.ubyte(), hp0 = r.int(), hp1 = r.int();
      const balls = [0, 1].map(() => ({ pos: r.short(), speed: r.ubyte() }));
      const extra = r.available >= 6 ? [r.ushort(), r.ushort(), r.ushort()] : null;
      this.emit('snowState', state, hp0, hp1, balls, extra);
    });
    // what was struck (0 / 1 a snowball, 2 / 3 a snowman), for how much, shown after how many ms
    on(S.HIT_SNOWBALL, (r) => { const what = r.ubyte(), damage = r.ushort(), delay = r.ushort(); this.emit('snowHit', what, damage, delay); });
    on(S.SNOWBALL_MESSAGE, (r) => { const team = r.ubyte(), msg = r.ubyte(); this.emit('snowMessage', team, msg); });
    // Coconut Harvest: a coconut (-1 every one) goes to a state after a delay; both teams' scores
    on(S.COCONUT_HIT, (r) => { const id = r.short(), delay = r.ushort(), state = r.ubyte(); this.emit('coconutHit', id, delay, state); });
    on(S.COCONUT_SCORE, (r) => { const a = r.ushort(), b = r.ushort(); this.emit('coconutScore', a, b); });
    // the Ariant Coliseum: each player's score (a negative one takes them off the board), and the result scroll
    on(S.ARIANT_ARENA_USER_SCORE, (r) => {
      const list = [];
      for (let n = r.ubyte(); n > 0; n--) list.push({ name: r.string(), score: r.int() });
      this.emit('ariantScores', list);
    });
    on(S.ARIANT_ARENA_SHOW_RESULT, () => this.emit('ariantResult'));
    // Rock-Paper-Scissors: 8 opens it for an NPC, 11 is the NPC's hand and how you did; the others are bare
    on(S.RPS_GAME, (r) => {
      const mode = r.ubyte(), d = {};
      if (mode === 8) d.npc = r.int();
      else if (mode === 11) { d.hand = r.ubyte(); d.result = r.byte(); }
      this.emit('rpsGame', mode, d);
    });
    // a Monster Carnival starts: your team, then (on the field itself) your CP, your team's and the other's (available,
    // earned), and a byte per monster: how many times it has been summoned
    on(S.MONSTER_CARNIVAL_START, (r) => {
      const team = r.ubyte(), cp = r.available >= 12 ? [0, 1, 2, 3, 4, 5].map(() => r.ushort()) : null;
      this.emit('carnivalStart', { team, cp, counts: Array.from(r.rest()) });
    });
    on(S.MONSTER_CARNIVAL_OBTAINED_CP, (r) => { const a = r.ushort(), b = r.ushort(); this.emit('carnivalCP', a, b); });
    on(S.MONSTER_CARNIVAL_PARTY_CP, (r) => { const t = r.ubyte(), a = r.ushort(), b = r.ushort(); this.emit('carnivalPartyCP', t, a, b); });
    on(S.MONSTER_CARNIVAL_SUMMON, (r) => { const tab = r.ubyte(), index = r.ubyte(); this.emit('carnivalSummon', tab, index, r.string()); });
    on(S.MONSTER_CARNIVAL_MESSAGE, (r) => this.emit('carnivalMessage', r.ubyte()));
    on(S.MONSTER_CARNIVAL_DIED, (r) => { const team = r.ubyte(), name = r.string(); this.emit('carnivalDied', team, name, r.ubyte()); });
    on(S.MONSTER_CARNIVAL_LEAVE, (r) => { const code = r.ubyte(), team = r.ubyte(); this.emit('carnivalLeave', code, team, r.string()); });
    on(S.MONSTER_CARNIVAL_RESULT, (r) => this.emit('carnivalResult', r.ubyte()));
    // the Pyramid: what you have earned back against its gauge; the result (rank 0 S .. 4 D, EXP gained)
    on(S.PYRAMID_GAUGE, (r) => this.emit('pyramidGauge', r.int()));
    on(S.PYRAMID_SCORE, (r) => this.emit('pyramidScore', r.byte(), r.int()));
    // Mu Lung Dojo, a stage cleared: through one of the map's portals, by its place among them (a non-zero first byte
    // also lets go of the wait on your last request)
    on(S.DOJO_WARP_UP, (r) => { const free = r.byte() !== 0; this.emit('warpUp', free, r.ubyte()); });
  }
  /** The guild boss field's pulley, struck while its state is 0: no body. */
  pullGuildBossPulley() { this.send(new PacketWriter(C.GUILD_BOSS_PULLEY_HIT)); }
  /** SNOWBALL: your swing reached a snowball (0 / 1) or a snowman (2 / 3), for `damage`, landing after `delay` ms. */
  snowball(what, damage, delay) { this.send(new PacketWriter(C.SNOWBALL).byte(what).short(damage).short(delay)); }
  /** LEFT_KNOCKBACK: you stand in a snowball's box. */
  leftKnockback() { this.send(new PacketWriter(C.LEFT_KNOCKBACK)); }
  /** COCONUT: your swing reached coconut `id`, landing after `delay` ms. */
  coconut(id, delay) { this.send(new PacketWriter(C.COCONUT).short(id).short(delay)); }
  /** RPS_ACTION: 0 START, 1 a hand (0 rock, 1 paper, 2 scissors), 2 time up, 3 CONTINUE, 4 EXIT, 5 RETRY. */
  /** MONSTER_CARNIVAL: summon / use / call the row (from 0) of a tab (0 monsters, 1 skills, 2 guardians). */
  carnival(tab, index) { this.send(new PacketWriter(C.MONSTER_CARNIVAL).byte(tab).int(index)); }
  rpsAction(mode, sel = 0) { const w = new PacketWriter(C.RPS_ACTION).byte(mode); if (mode === 1) w.byte(sel); this.send(w); }
  /** WEDDING_TALK: the couple read the officiant's line for this step. WEDDING_TALK_MORE: a guest blesses them. */
  weddingTalk(step) { this.send(new PacketWriter(C.WEDDING_TALK).byte(step)); }
  weddingAction(mode) { this.send(new PacketWriter(C.WEDDING_ACTION).byte(mode)); }
  weddingBless() { this.send(new PacketWriter(C.WEDDING_TALK_MORE)); }
}
