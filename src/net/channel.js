import { inLanguage } from '../data/locale.js';
import { Connection } from './connection.js';
import { PacketWriter } from './packet.js';
import { C, S, S_NAMES } from './opcodes.js';
import { readCharacterInfo } from './proto.js';
import { ChannelField } from './channel/field.js';
import { ChannelEvents } from './channel/events.js';
import { ChannelPlayers } from './channel/players.js';
import { ChannelLife } from './channel/life.js';
import { ChannelCharacter } from './channel/character.js';
import { ChannelSocial } from './channel/social.js';
import { ChannelTrade } from './channel/trade.js';
import { ChannelCashShop } from './channel/cashshop.js';
import { ChannelQuests } from './channel/quests.js';

/** STAT_CHANGED mask bits (client/Stat.java). */
export const STAT = {
  SKIN: 0x1, FACE: 0x2, HAIR: 0x4, LEVEL: 0x10, JOB: 0x20, STR: 0x40, DEX: 0x80, INT: 0x100, LUK: 0x200,
  HP: 0x400, MAXHP: 0x800, MP: 0x1000, MAXMP: 0x2000, AP: 0x4000, SP: 0x8000, EXP: 0x10000, FAME: 0x20000,
  MESO: 0x40000, PET: 0x180008, GACHAEXP: 0x200000,
};

/** SET_FIELD's last 8 bytes, the server's clock, whatever was left unread before them; undefined when too short. */
function tailTime(r) {
  if (r.available < 8) return undefined;
  r.pos = r.b.length - 8;
  return r.long();
}

/**
 * Channel server session. Decodes in-game packets into calls on `handler`
 * (methods named after the event, all optional) and exposes typed senders.
 */
export class ChannelSession {
  constructor(transport, handler = {}) {
    this.conn = new Connection(transport);
    this.h = handler;
    this.moveId = 1;
    this.unhandled = {};
    this.conn.onUnhandled = (op) => { const n = S_NAMES[op] || `0x${op.toString(16)}`; this.unhandled[n] = (this.unhandled[n] || 0) + 1; };
    this.conn.onClose = () => this.h.disconnected?.();
    this._register();
  }
  ready() { return this.conn.ready; }
  close() { this.conn.close(); }
  send(w) { this.conn.send(w); }
  emit(name, ...a) {
    const said = inLanguage(name, a);   // (what the server says, in the language the game is in)
    if (this.buffering) this.buffer.push([name, said]);
    else this.h[name]?.(...said);
  }

  /** Deliver events received between enter() and the game attaching its handlers. */
  flush() {
    this.buffering = false;
    const b = this.buffer; this.buffer = [];
    for (const [name, a] of b) this.h[name]?.(...a);
  }

  /** PLAYER_LOGGEDIN and wait for the first SET_FIELD (full character data). Events are buffered until flush(). */
  async enter(charId) {
    this.buffering = true; this.buffer = [];
    const p = this.conn.expect(S.SET_FIELD, 20000);
    this.send(new PacketWriter(C.PLAYER_LOGGEDIN).int(charId).zero(2));
    const r = await p;
    return this._setField(r, true);
  }

  _setField(r, first = false) {
    const channel = r.int();
    r.ubyte();
    const charData = r.ubyte();
    if (charData) {
      r.short(); r.int(); r.int(); r.int();
      const info = readCharacterInfo(r);
      this.job = info.stats.job;
      const out = { channel, charData: true, info, mapId: info.stats.mapId, portal: info.stats.spawnPoint, hp: info.stats.hp };
      out.serverTime = tailTime(r);   // the server's clock (a FILETIME), the packet's last 8 bytes
      if (!first) this.emit('setField', out);
      return out;
    }
    r.skip(3);
    const out = { channel, charData: false, mapId: r.int(), portal: r.ubyte(), hp: r.short() };
    if (r.bool()) out.pos = { x: r.int(), y: r.int() };
    out.serverTime = tailTime(r);
    this.emit('setField', out);
    return out;
  }

  _register() {
    this._registerField();
    this._registerEvents();
    this._registerPlayers();
    this._registerLife();
    this._registerCharacter();
    this._registerSocial();
    this._registerTrade();
    this._registerCashShop();
    this._registerQuests();
  }

  // ------------------------------------------------------------------ senders
  /** Tells the game server the field finished loading; it ignores portals until this arrives. */
  mapLoaded() { this.send(new PacketWriter(C.PLAYER_MAP_TRANSFER)); }
}

/**
 * The rest of ChannelSession's methods, kept by subject in their own files (each part's import is above): every part is
 * a class whose methods are copied onto ChannelSession, so they are ChannelSession's own.
 */
for (const part of [ChannelField, ChannelEvents, ChannelPlayers, ChannelLife, ChannelCharacter, ChannelSocial, ChannelTrade, ChannelCashShop, ChannelQuests]) {
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(part.prototype))) if (key !== 'constructor') Object.defineProperty(ChannelSession.prototype, key, d);
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(part))) if (!['length', 'name', 'prototype'].includes(key)) Object.defineProperty(ChannelSession, key, d);
}
