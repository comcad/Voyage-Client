/**
 * Quests in the game: starting and finishing them, progress lines, quest timers and clocks, party quest invites and NPC text.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { invType, itemName } from '../data/data.js';
import { TITLE_AREA } from './quests.js';
import { playQuestLines, questFlow } from '../ui/npc/quests-ui.js';
import { sfx } from '../data/audio.js';
import { allCanvases, lineTip } from '../ui/kit/win.js';
import { questNotice, dropQuestNotice, pqNotice } from '../ui/hud/notifier.js';
import { RaiseWin } from '../ui/player/etc-items.js';
import { UI_W } from '../render/view.js';
import { QUEST_GREY, TAB_NAMES } from '../game/shared.js';
import { questTakes } from '../data/jobs.js';

export class GameQuests {

  // ---------------------------------------------------------------- quests
  /** Map objects tagged with a quest's showLayerTag show only while that quest is in progress. */
  questLayerTags() {
    const tags = this.quests?.layerTags, map = this.map;
    if (!tags || !map?.objTags) return;
    for (const tag of map.objTags.keys()) { const q = tags.get(tag); if (q) map.setObjectVisible(tag, this.quests.started[q] !== undefined); }
  }

  /** SHOW_STATUS_INFO mode 1: a quest record. Nothing goes to the chat; progress shows as the yellow lines. */
  onQuest(id, status, data) {
    for (const w of this.windows.order) if (w instanceof RaiseWin && w.questId === id) {
      if (status === 1) w.setValue(parseInt(String(data ?? '').split(':')[0], 10) || 0);
      else if (status === 2) this.closeRaise(w.itemId);
    }
    const book = this.quests, old = book.started[id];
    book.update(id, status, data);
    this.questLayerTags(); this.refreshQuestBlink();
    this.questAlert?.recordChanged(id, status);
    const alarm = this.windows.wins.questalarm, ctx = this.textCtx();
    if (status === 1) {
      if (old !== data) this.questMobLines(id, old);
      alarm?.onRecord(id);
      // a quest whose only requirement is talking to someone can be handed in as soon as it starts
      if (old === undefined && book.info[id] && book.canComplete(id, ctx)) this.questCompleteNotice(id);
      // a record (or the counter kept under an infoNumber) can make a quest ready to hand in
      for (const q of Object.keys(book.started).map(Number)) {
        if ((Number(book.check[q]?.['1']?.infoNumber) || q) === id && book.info[q] && book.canComplete(q, ctx)) this.questCompleteNotice(q);
      }
    } else {
      alarm?.remove(id);
      if (status === 2) {
        for (const q of Object.keys(book.started).map(Number)) {
          if (!book.requirements(q).quests.some((r) => r.id === id)) continue;
          alarm?.offer(q);
          if (book.canComplete(q, ctx)) this.questCompleteNotice(q);
        }
      }
    }
    this.questWin?.render();
  }

  /** A monster count that changed (and isn't 0) gets its line: "Blue Snail 3 / 10". */
  questMobLines(id, old) {
    const was = this.quests.mobProgress(id, old);
    this.quests.mobProgress(id).forEach((m, i) => {
      const name = this.windows.strings.mob?.[m.id]?.name;
      if (m.have !== 0 && m.have !== was[i].have && name) this.questMsg.progress(id, `m${m.id}`, name, m.have, m.need);
    });
  }

  /** After an inventory change: the item's line for every quest still short of it, and the helper / notice. */
  async questItemLines(itemId, was) {
    const book = this.quests, quests = (book?.byItem.get(itemId) || []).filter((q) => book.status(q) === 1);
    if (!quests.length) return;
    const now = this.itemCount(itemId), name = await itemName(this.assets, itemId), ctx = this.textCtx();
    const alarm = this.windows.wins.questalarm;
    for (const q of quests) {
      const need = book.requirements(q).items.find((it) => it.id === itemId)?.count ?? 0;
      if (now !== was && was < need && name) this.questMsg.progress(q, `i${itemId}`, name, now, need);
      if (book.canComplete(q, ctx)) {
        alarm?.keep(q);
        if (was < need && need <= now) this.questCompleteNotice(q);
      }
      if (alarm?.tracked(q)) alarm.touch(q);
      else if (now > was) alarm?.offer(q);
    }
  }

  /** Mesos crossing a quest's endmeso. */
  questMesoChanged(was) {
    const book = this.quests, ctx = this.textCtx(), alarm = this.windows.wins.questalarm;
    if (!book || was === this.meso) return;
    for (const q of Object.keys(book.started).map(Number)) {
      const need = book.requirements(q).meso;
      if (!need) continue;
      if (alarm?.tracked(q)) alarm.touch(q); else if (this.meso > was) alarm?.offer(q);
      if (was < need && need <= this.meso && book.canComplete(q, ctx)) { alarm?.keep(q); this.questCompleteNotice(q); }
    }
  }

  questCompleteNotice(q) {
    const book = this.quests;
    const title = q === 0 ? 'New Quest!' : book.area(q) === TITLE_AREA ? 'You got a title!' : 'Quest Complete!';
    // O (or the body) opens the quest while it is still in progress
    questNotice(this.windows, q, title, q ? book.name(q) : '', (id) => { if (this.quests.status(id) === 1) this.openQuest(id); });
  }

  /** Open the quest log on a quest. */
  /** Party quests 1200-1399 that open at exactly this level (for your job): a balloon each, offering to show it. */
  async partyQuestInvites(level) {
    const [check, pq] = await Promise.all([this.assets.json('Quest/Check.img'), this.assets.json('Quest/PQuest.img')]);
    const job = this.stats?.job || 0, gm = Math.floor((job % 1000) / 100) === 9;
    for (let q = 1200; q <= 1399; q++) {
      const req = check?.[q]?.[0];
      if (!req || Number(req.lvmin) !== level) continue;
      const jobs = Object.values(req.job || {}).map(Number);
      if (jobs.length && !gm && !questTakes(jobs, job)) continue;
      const path = String(pq?.[q]?.mark || '').split('/'), img = path.length > 2 && (await this.assets.json(`${path[0]}/${path[1]}.img`));
      const mark = img ? path.slice(2).reduce((n, k) => n?.[k], img) : null;
      pqNotice(this.windows, q, mark, this.quests?.name(q) || '', (id) => {
        const open = this.windows.wins.quest;
        if (this.windows.isOpen('quest')) this.windows.close(open);
        const w = this.windows.open('quest');
        if (!w) return;
        w.tab = 0; w.first = 0;
        w.folded[0].delete(this.quests.area(id));
        if (w.rows().some((r) => r.id === id)) { w.select(id); w.scrollTo(id); }
      });
    }
  }
  openQuest(id) {
    if (this.mobileHud?.shown) { this.mobileHud.sheets.openQuest(id); return; }   // MOBILE UI: its Quests sheet
    const st = this.quests.status(id), w = this.windows.open('quest');
    if (!w) return;
    w.tab = st === 1 ? 1 : st === 2 ? 2 : 0; w.first = 0;
    w.folded[w.tab].delete(this.quests.area(id));
    if (w.rows().some((r) => r.id === id)) { w.select(id); w.scrollTo(id); }
  }

  /** UPDATE_QUEST_INFO: mode 8 is the server taking the quest; the rest are errors. */
  async onQuestResult(r) {
    const book = this.quests;
    if (r.ok) {
      // mode 8 also confirms a start: only a quest handed in loses its notice
      if (book.status(r.id) !== 1) dropQuestNotice(this.windows, r.id);
      const yes = book.dialogue(r.id, book.status(r.id) === 1 ? '0' : '1').yes;
      if (yes.length && !(await playQuestLines(this, r.npc, yes))) return;
      if (r.next) {
        const npc = this.map?.life.find((e) => e.kind === 'Npc' && Number(e.spawn.id) === r.npc) || { spawn: { id: r.npc } };
        await questFlow(this, npc, r.next);
      }
      return;
    }
    const say = (t) => this.windows.notice(t.replace(/\r\n/g, '\n'));
    if (r.mode === 9) say('The quest has ended\r\ndue to an unknown error.');
    else if (r.mode === 0x0a) say(this.questInventoryFull(r.id));
    else if (r.mode === 0x0b) say('You do not have enough mesos.');
    else if (r.mode === 0x0d) say('Unable to retrieve it due to the equipment\r\n currently being worn by the character.');
    else if (r.mode === 0x0e) say('You may not possess more than \r\none of this item.');
    else if (r.mode === 0x0f) {
      this.questTimer(r.id, 0);
      this.hud.message(`The [${book.name(r.id)}] quest expired because the time limit ended`, QUEST_GREY);
    } else if (r.mode === 0x10) this.questTimer(r.id, this.questTimers.get(r.id)?.total ?? 0);
  }
  /** "Eqp orUse item inventory is full.": the tabs of the items the quest gives you. */
  questInventoryFull(id) {
    const book = this.quests, a = book.act[id]?.[book.status(id) === 1 ? '1' : '0'] || {};
    const rw = book.rewards(id, this.stats);
    const tabs = [...new Set([...rw.fixed, ...rw.choose, ...rw.random].map((it) => invType(it.id)))].map((t) => TAB_NAMES[t]).filter(Boolean);
    const text = `${tabs.join(' or')} item inventory is full.`;
    return Number(a.money) < 0 ? `Either you don't have enough Mesos or ${text}` : text;
  }
  /**
   * Time-limited quests: TimeQuest/TimeBar from (700, 50), 50px apart, its gauge in 48 steps, and the quest's alarm
   * clock beside it (AlarmClock/<its QuestInfo timerUI, else default>), its top at the bar's y + 6 - half its first
   * frame's height - 1. Of the clock's n states the last is its ring-out; the others step by as the time runs down
   * (time gone / (total / (n - 1)), held at n - 2), each one's frames looping. A default clock loops
   * Sound/Game.img/questCount from its last ticking state. When the timer goes the clock rings out once (a default
   * one with clockBoom) while the bar fades away. Pointing at a bar shows the quest's name and "Time Left h:m:s".
   */
  drawQuestTimers(ctx) {
    if (!this.questTimers?.size) return;
    const T = this.windows.W.Quest?.TimeQuest, im = (n) => this.windows.image(n), now = performance.now();
    if (!T) return;
    const m = this.windows.mouse, x = UI_W - 100;
    let y = 50, tip = null;
    for (const [id, t] of this.questTimers) {
      const set = this.clockSet(t.ui), n = set.length, left = t.boomAt ? 0 : Math.max(0, t.end - now);
      let state = n - 1;
      if (!t.boomAt) {
        state = Math.max(0, Math.min(n - 2, Math.floor((t.total - left) / Math.max(1, Math.floor(t.total / Math.max(1, n - 1))))));
        if (state !== t.state) {
          t.state = state; t.stateAt = now;
          if (t.ui === 'default' && state === n - 2 && !t.stopCount) t.stopCount = sfx.loop('Game/questCount');
        }
      }
      ctx.save();
      if (t.boomAt) ctx.globalAlpha = Math.max(0, 1 - (now - t.boomAt) / t.boomLen);
      const bg = im(T.TimeBar?.backgrnd), g = T.TimeBar?.TimeGage || {};
      if (bg) ctx.drawImage(bg, x, y);
      const step = Math.min(48, Math.ceil((left / t.total) * 48));
      const l = im(g[0]), mid = im(g[2]), r = im(g[1]);
      if (step > 0 && mid) {
        if (l) ctx.drawImage(l, x + 2, y + 2);
        ctx.drawImage(mid, x + 4, y + 2, step - 1, mid.height);
        if (r) ctx.drawImage(r, x + 3 + step, y + 2);
      }
      ctx.restore();
      const fr = set[state] || [], first = im(set[0]?.[0]), top = y + 6 - ((first?.height || 0) >> 1) - 1;
      const delay = (f) => Number(f.delay) || 100, total = fr.reduce((s, f) => s + delay(f), 0);
      let e = t.boomAt ? Math.min(now - t.boomAt, total - 1) : total ? (now - (t.stateAt ?? now)) % total : 0, f = fr[0];
      for (const k of fr) { f = k; if ((e -= delay(k)) < 0) break; }
      const ci = f && im(f), o = f?.origin || [0, 0];
      if (ci) ctx.drawImage(ci, x + 52 - o[0], top - o[1]);
      if (m && !t.boomAt && m.x >= x && m.x < x + 52 && m.y >= y && m.y < y + 12) {
        const s = Math.trunc(left / 1000);
        tip = `${this.quests?.name(id) ?? ''}\nTime Left ${Math.trunc(s / 3600)}:${Math.trunc((s % 3600) / 60)}:${(s % 3600) % 60}`;
      }
      if (t.boomAt && now - t.boomAt >= t.boomLen) this.questTimers.delete(id);
      y += 50;
    }
    if (tip) lineTip(tip).draw(ctx, m.x + 20, m.y + 20);
  }
  /** A quest clock's states (AlarmClock/<ui>, else default), each its frames in order. */
  clockSet(ui) {
    const A = this.windows.W.Quest?.TimeQuest?.AlarmClock || {}, set = A[ui] || A.default || {};
    const num = (o) => Object.keys(o || {}).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b);
    return num(set).map((k) => num(set[k]).map((j) => set[k][j]));
  }
  /** A quest's time limit (ms left; 0 ends it: the clock rings out and the bar fades). */
  questTimer(id, ms) {
    const T = this.windows.W.Quest?.TimeQuest, old = this.questTimers.get(id), now = performance.now();
    if (ms > 0) {
      const ui = String(this.quests?.info?.[id]?.timerUI || 'default');
      if (T) this.assets.preload([...allCanvases(T.TimeBar), ...allCanvases(T.AlarmClock?.[ui] || T.AlarmClock?.default)]);
      old?.stopCount?.then((stop) => stop?.());
      this.questTimers.set(id, { end: now + ms, total: ms, ui, state: -1 });
      return;
    }
    if (!old || old.boomAt) return;
    old.stopCount?.then((stop) => stop?.()); old.stopCount = null;
    const set = this.clockSet(old.ui), last = set[set.length - 1] || [];
    old.boomAt = now; old.boomLen = Math.max(1, last.reduce((s, f) => s + (Number(f.delay) || 100), 0));
    if (old.ui === 'default') sfx.play('Game/clockBoom');
  }

  toggleQuests() {
    if (!this.quests) return;
    this.windows.toggle('quest');
  }

  /** Context for quest checks and NPC text (#c item counts). */
  textCtx() {
    const bookCards = Object.values(this.monsterBook?.cards || {}).filter((n) => n > 0).length;
    const worn = new Set(Object.values(this.inventory?.equipped || {}).map((i) => i.id));
    const first = this.player ? this.myPets()[0] : null, item = first && this.petItem(first);
    return {
      stats: this.stats, meso: this.meso, itemCount: (id) => this.itemCount(id), equipped: (id) => worn.has(id), bookCards,
      mapId: this.map?.id, skillLevel: (id) => this.skills?.levels?.[id]?.level || 0,
      pet: first ? { id: first.id, closeness: item?.pet?.closeness ?? 0, skill: item?.pet?.skill ?? 0 } : null,
      world: this.worldId, mountLevel: this.mountInfo?.level ?? 0, morph: this.player?.morph || 0, book: this.monsterBook?.cards || {},
      hasBuff: (src) => { const now = Date.now(); return (this.buffs || []).some((b) => b.source === src && b.until > now); },
    };
  }
  /**
   * The Quest Helper's BtQ blinks while there is a quest you could start (not begun, not done, its requirements met),
   * as the client works it out on entering a map, on a quest's change and on a level-up.
   */
  refreshQuestBlink() {
    const q = this.windows?.wins.questalarm;
    if (!q || !this.quests) return;
    try { q.blinkQ = !!q.state.opened && this.quests.available(this.textCtx()).length > 0; } catch { q.blinkQ = false; }
  }
}
