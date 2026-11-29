/**
 * Quests and NPC talk: quest records and timers, progress messages, scripted NPCs, NPC conversations and party quest values.
 *
 * These are ChannelSession's own methods, kept in a class of their own by subject: channel.js copies them onto
 * ChannelSession, so `this` in them is the session.
 */
import { PacketWriter } from '../packet.js';
import { C, S } from '../opcodes.js';

export class ChannelQuests {
  /** What the server sends about this part of the game: each packet's reader, registered on the connection. */
  _registerQuests() {
    const on = (op, fn) => this.conn.on(op, fn);
    // quest start / end dates the server overrides (SET_QUEST_TIME), or all of them dropped (SET_QUEST_CLEAR)
    on(S.SET_QUEST_CLEAR, () => this.emit('questTimes', null));
    on(S.SET_QUEST_TIME, (r) => {
      const list = [];
      for (let n = r.ubyte(); n > 0; n--) { const id = r.int(); list.push({ id, start: r.long(), end: r.long() }); }
      this.emit('questTimes', list);
    });
    // party-raid values: PRaid_Point (PARTY_VALUE); Red_Stage / Blue_Stage / Bamboo_Used (FIELD_SET_VARIABLE)
    on(S.PARTY_VALUE, (r) => { const key = r.string(); this.emit('partyValue', key, r.string()); });
    on(S.NPC_TALK, (r) => {
      r.ubyte();
      // speaker: bit 1 no END CHAT, bit 2 you are speaking, bit 4 (say) another NPC speaks - its id comes first
      let npc = r.int();
      const type = r.ubyte(), speaker = r.ubyte();
      if (type === 0 && speaker & 4) npc = r.int();
      // a slide menu (0x0E) names its art set (UIWindow.img/SlideMenu/<n>) before the text
      const slide = type === 0x0E ? r.int() : null;
      const d = { npc, type, speaker, text: r.string() };
      if (slide !== null) d.slide = slide;
      if (type === 0) { d.prev = r.ubyte() === 1; d.next = r.ubyte() === 1; }
      else if (type === 2) { d.def = r.string(); d.min = r.available >= 2 ? r.short() : 0; d.max = r.available >= 2 ? r.short() : 0; }
      else if (type === 3) { d.def = r.int(); d.min = r.int(); d.max = r.int(); }
      else if (type === 7 || type === 8) { d.styles = []; for (let k = r.ubyte(); k > 0; k--) d.styles.push(r.int()); d.type = 7; d.wire = type; }
      this.emit('npcTalk', d);
    });
    // 6 start timers (qid, ms each), 7 remove them, 8 success (npc, next quest), 0x10 reset one; the rest are errors
    on(S.UPDATE_QUEST_INFO, (r) => {
      const mode = r.ubyte();
      if (mode === 8) { const id = r.ushort(), npc = r.int(); this.emit('questResult', { ok: true, id, npc, next: r.available >= 2 ? r.ushort() : 0 }); }
      else if (mode === 6) for (let n = r.ushort(); n > 0; n--) { const id = r.ushort(); this.emit('questTimer', id, r.int()); }
      else if (mode === 7) for (let n = r.ushort(); n > 0; n--) this.emit('questTimer', r.ushort(), 0);
      else this.emit('questResult', { ok: false, mode, id: r.available >= 2 ? r.ushort() : 0 });
    });
    on(S.QUEST_CLEAR, (r) => this.emit('questClear', r.ushort()));
    on(S.SCRIPT_PROGRESS_MESSAGE, (r) => this.emit('scriptProgress', r.string()));
    // NPCs whose talk runs a server script (shown under ETC in their quest menu): id, name, start, end
    on(S.SET_NPC_SCRIPTABLE, (r) => {
      const list = [];
      for (let n = r.ubyte(); n > 0; n--) { const id = r.int(), name = r.string(); list.push({ id, name, start: r.int(), end: r.int() }); }
      this.emit('npcScripts', list);
    });
  }
  npcTalk(oid, pos) { this.send(new PacketWriter(C.NPC_TALK).int(oid).pos(pos)); }
  /** action: 1 next/yes/ok, 0 back/no, -1 end. selection for menus / numbers. */
  npcReply(lastType, action, selection) {
    const w = new PacketWriter(C.NPC_TALK_MORE).byte(lastType).byte(action);
    if (lastType === 7 || lastType === 8) { if (action === 1) w.byte(selection ?? 0); }   // a style choice: one byte, and none on a cancel
    else if (typeof selection === 'string') w.string(selection);
    else if (selection !== undefined && selection !== null) w.int(selection);
    this.send(w);
  }
  /** QUEST_ACTION: 1 start, 2 complete (reward choice, -1 none), 3 forfeit, 4 scripted start, 5 scripted end. */
  questAction(action, questId, npcId, pos, selection = -1) {
    const w = new PacketWriter(C.QUEST_ACTION).byte(action).short(questId);
    if (action !== 3) {
      w.int(npcId);
      if (pos) w.pos(pos);
      if (action === 2) w.int(selection);
    }
    this.send(w);
  }
  /** QUEST_ACTION 0: get back the quest items you lost. */
  questRestore(questId, itemIds) {
    const w = new PacketWriter(C.QUEST_ACTION).byte(0).short(questId).int(itemIds.length);
    for (const id of itemIds) w.int(id);
    this.send(w);
  }
}
