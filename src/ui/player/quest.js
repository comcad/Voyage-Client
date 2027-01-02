/**
 * The Quest window (UIWindow.img/Quest): available, in progress and completed quests, and their details.
 */
import { isCanvas } from '../../data/assets.js';
import { sfx } from '../../data/audio.js';
import { uiText } from '../kit/wzui.js';
import { richText, drawRich, QUEST_STATES } from '../kit/richtext.js';
import { isPartyQuest, questSort, TITLE_AREA } from '../../quests/quests.js';
import { drawTabStrip, tabAt, CLOSE_INSET, Win, lineTip, allCanvases } from '../kit/win.js';

// ==================================================================== Quest
/**
 * Quest.img backgrnd 245x396 (list): tabs Available / In Progress / Completed, rows from y 50 at 22px, grouped by
 * area (Etc/QuestCategory) under bands you fold. The detail panel docks on its right: backgrnd2, or backgrnd4 when an
 * in-progress quest has a summary (summary / demandSummary / rewardSummary in the lower pane). The panel shows the
 * quest's start NPC (Maple Administrator when it has none), standing, its level line and its QuestInfo text. A chain
 * (quests sharing a parent) is one row named after the parent; its text is each part's name and words so far.
 */
const QROW_Y = 50, QROW_H = 22, QROWS = 13, QFONT = 12;
const QDETAIL = { x: 18, y: 127, w: 263, h: 237, hSum: 114, line: 8 }, QLINE = 18;
const QSUM = { x: 18, y: 249, w: 263, h: 108 };
/**
 * The detail panel is a window of its own behind the list, as tall and 305 wide. Made at the list's left edge, it
 * slides out until it is 244 past it, 1px a millisecond; hidden, it slides back to 4 and goes once it gets there
 * (the selection with it). Dragging the list puts it 240 past the list's left edge.
 */
const QPANEL = { w: 305, open: 244, shut: 4, moved: 240 };
const MAPLE_ADMIN = 9010000;
export class QuestWin extends Win {
  constructor(mgr) {
    const W = mgr.W.Quest;
    super(mgr, W.backgrnd, 168, 168);
    this.W = W; this.tab = 0; this.first = 0; this.sel = null; this.lines = { lines: [], height: 0 }; this.sum = null; this.dfirst = 0; this.sfirst = 0;
    this.folded = [new Set(), new Set(), new Set()];
    this.seen = new Set();          // looked at this session (Available loses its NEW badge)
    const by = 372, U = mgr.W.UtilDlgEx;   // the detail panel's buttons, placed on the panel
    this.findBtn = this.button(W.BtMarkNpc, 217, by, () => this.findNpc());
    this.giveup = this.button(U.BtQGiveup, 242, by, () => {
      const id = this.sel;
      if (!id || this.g.quests.status(id) !== 1) return;
      mgr.confirm('Are you sure you want to quit?').then((ok) => {
        if (!ok) return;
        mgr.wins.questalarm?.remove(id);
        this.g.net?.questAction(3, id);
      });
    });
    this.alert = this.button(W.BtAlert, 150, by, () => { if (this.sel) { mgr.wins.questalarm?.track(this.sel); } });
    this.alert.tip = () => (this.alarmTip ? { title: this.alarmTip.Title || 'Quest Helper', lines: [String(this.alarmTip.Desc || '')] } : null);
    this.hideBtn = this.button(mgr.B.BtHide || mgr.B.BtClose, QPANEL.w - 17, 6, () => this.showDetail(false));
    this.detailBtns = [this.findBtn, this.giveup, this.alert, this.hideBtn];
    // under the list only the part out from under it takes the mouse
    for (const b of this.detailBtns) { b.visible = false; b.rx = b.x; const hit = b.hit.bind(b); b.hit = (px, py) => px >= this.w && hit(px, py); }
    this.dAlive = false; this.dOpen = false; this.dx = 0; this.slide = null; this.dLeft = 0;
    const a = mgr.assets;
    Promise.all(['Mob', 'Npc', 'Map'].map((k) => a.json(`String/${k}.img`))).then(([mob, npc, map]) => { this.str = { mob, npc, map }; });
    a.json('String/ToolTipHelp.img').then((t) => { this.alarmTip = t?.Game?.Button?.QuestAlarm; });
    a.json('Etc/QuestCategory.img').then((c) => { this.areas = c || {}; });
    a.json('Etc/NpcLocation.img').then((l) => { this.npcMaps = l || {}; });
    this.portraits = new Map();
  }
  /** Everything available at login counts as seen: NEW marks the ones that open up afterwards. */
  markAllSeen() { const t = this.tab; this.tab = 0; for (const e of this.entries()) this.seen.add(e.id); this.tab = t; this.rowCache = null; }
  frames() {
    const W = this.W;
    return [...super.frames(), W.backgrnd2, W.backgrnd4, W.Gauge?.frame, W.Gauge?.gauge, W.Gauge?.spot, W.icon0, W.icon4, W.summary, W.reward, W.prob, W.select, W.basic,
      ...['icon2', 'icon3', 'icon5', 'icon6', 'icon7', 'icon8', 'icon9'].flatMap((k) => allCanvases(W[k])), W.notice0, W.notice1, W.notice2, ...allCanvases(W.Tab)].filter(isCanvas);
  }
  get wide() { return this.dAlive ? Math.max(this.w, this.detailX() + QPANEL.w) : this.w; }
  contains(x, y) { return x >= this.x && x < this.x + this.wide && y >= this.y && y < this.y + this.h; }

  /** Opened by its key: In Progress on the quest that moved last, else Available on the first new one. */
  onOpen() {
    const book = this.g.quests;
    this.dAlive = false; this.dOpen = false; this.slide = null; this.tickAt = null;
    if (!book) return;
    this.tab = 1; this.first = 0;
    const prog = this.rows().filter((r) => r.id);
    const pick = [book.recent, this.lastProgress].find((id) => id && prog.some((r) => r.id === id)) ?? prog[0]?.id;
    if (pick) { this.select(pick); this.scrollTo(pick); return; }
    this.tab = 0;
    const avail = this.rows().filter((r) => r.id && !this.tooLow(r.id));
    const first = avail.find((r) => !this.seen.has(r.id)) || avail[0];
    if (first) { this.select(first.id); this.scrollTo(first.id); } else this.sel = null;
  }
  scrollTo(id) { const i = this.rows().findIndex((r) => r.id === id); this.first = i >= 9 ? Math.max(0, Math.min(i, this.rows().length - QROWS)) : 0; }

  // ---------------------------------------------------------------- what is listed
  /** The quests of the tab: plain ones (with a start NPC, no titles), and chains as one entry each. */
  entries() {
    const book = this.g.quests, ctx = this.g.textCtx(), tab = this.tab;
    if (!book) return [];
    const ids = tab === 0 ? book.available(ctx) : Object.keys(tab === 1 ? book.started : book.completed).map(Number).filter((id) => book.status(id) === tab && book.checkPos.has(id))
      .sort((x, y) => book.checkPos.get(x) - book.checkPos.get(y));
    const out = ids.filter((id) => book.info[id] && !book.info[id].parent && book.check[id]?.['0']?.npc && book.area(id) !== TITLE_AREA)
      .map((id) => ({ id, name: book.name(id), area: book.area(id) }));
    for (const parent of book.chainParents) {
      const e = this.chainEntry(parent, book.chains.get(parent), ctx);
      if (e && e.tab === tab && e.area !== TITLE_AREA) out.push(e);
    }
    return out;
  }
  /**
   * A chain: Available while its first part can be taken; otherwise each part under way or done adds its name and
   * words (1 / 2). In Progress until every part is done, then Completed. Its quest is the part under way, else the
   * last one done.
   */
  chainEntry(parent, parts, ctx) {
    const book = this.g.quests, first = parts[0], area = book.area(first);
    if (book.canStart(first, ctx)) return { id: first, name: parent, chain: true, tab: 0, area, texts: [[book.name(first), book.info[first]?.['0']]], first, done: 0, count: parts.length };
    let current = 0, last = 0, done = 0;
    const texts = [];
    for (const id of parts) {
      const st = book.status(id);
      if (st === 1) { current = id; texts.push([book.name(id), book.info[id]?.['1']]); }
      else if (st === 2) { last = id; done++; texts.push([book.name(id), book.info[id]?.['2']]); }
    }
    if (!current && !done) return null;
    return { id: current || last, name: parent, chain: true, tab: done === parts.length ? 2 : 1, area, texts, first, current, ended: done === parts.length ? last : 0, done, count: parts.length };
  }
  entry(id) { return this.rows().find((r) => r.id === id)?.e || { id, name: this.g.quests.name(id) }; }
  areaName(code) { const n = this.areas?.[code]; return n && n !== 'empty' ? n : 'Etc.'; }
  /** Outgrown: an Available quest 20 levels under you with no end date, drawn small and grey. */
  tooLow(id) {
    const c = this.g.quests.check[id]?.['0'] || {};
    return this.tab === 0 && !c.end && (c.lvmin || 0) + 20 <= (this.g.stats?.level || 0);
  }
  /** The rows shown: per area (in area order) a header, then its quests by sortkey and level unless folded. */
  rows() {
    const now = performance.now(), c = this.rowCache, folds = this.folded[this.tab].size;
    if (c && c.tab === this.tab && c.folds === folds && now - c.at < 250) return c.rows;
    const rows = this.buildRows();
    this.rowCache = { tab: this.tab, folds, at: now, rows };
    return rows;
  }
  buildRows() {
    // by area, then sortkey, then level - with the log's own (unstable) sort, so equal quests keep its order
    const book = this.g.quests, list = this.entries();
    for (const e of list) { e.sort = Number(book.info[e.id]?.sortkey) || 0; e.lv = Number(book.check[e.id]?.['0']?.lvmin) || 0; }
    questSort(list, (x, y) => (x.area !== y.area ? x.area < y.area : x.sort !== y.sort ? x.sort < y.sort : x.lv <= y.lv));
    const out = [], folded = this.folded[this.tab], counts = new Map();
    for (const e of list) counts.set(e.area, (counts.get(e.area) || 0) + 1);
    let area = null;
    for (const e of list) {
      if (e.area !== area) { area = e.area; out.push({ head: area, count: counts.get(area) }); }
      if (!folded.has(area)) out.push({ id: e.id, e });
    }
    return out;
  }
  get visibleRows() { return this.rows().length - this.first > QROWS ? QROWS + 1 : QROWS; }

  rowAt(lx, ly) {
    if (lx < 13 || lx > 223 || ly < QROW_Y) return -1;
    const i = Math.floor((ly - QROW_Y) / QROW_H);
    return i < this.visibleRows && this.first + i < this.rows().length ? this.first + i : -1;
  }
  select(id) {
    this.sel = id;
    if (this.tab === 0) this.seen.add(id);
    if (this.tab === 1) this.lastProgress = id;
    // no panel: one slides out with it; an open one shows it; one sliding away is left to go
    if (!this.dAlive) this.showDetail(true);
    else if (this.dOpen) this.fillDetail();
  }
  /** What the panel shows: the selection, as its tab has it. */
  fillDetail() {
    this.did = this.sel; this.dtab = this.tab; this.dfirst = 0; this.sfirst = 0; this.selEntry = this.entry(this.sel);
    this.layoutDetail();
    this.portrait(this.questNpc(this.sel));
  }
  /** The panel's left edge, from the list's, now. */
  detailX(now = performance.now()) {
    const s = this.slide;
    if (!s) return this.dx;
    if (now >= s.t0 + s.dur) { this.slide = null; return this.dx; }
    return Math.round(s.from + (s.to - s.from) * (now - s.t0) / s.dur);
  }
  /** Slides the panel the other way from where it is: out, or back under the list. */
  slideDetail() {
    if (!this.dAlive) return;
    const from = this.detailX(), to = this.dOpen ? QPANEL.shut : QPANEL.open;
    this.dLeft = Math.abs(from - to);
    this.slide = { from, to, t0: performance.now(), dur: this.dLeft };
    this.dx = to; this.dOpen = !this.dOpen;
  }
  /** Shows the selection on the panel (made and slid out first when there is none), or slides the panel away. */
  showDetail(open) {
    if (!this.sel) open = false;
    if (!open) { this.slideDetail(); return; }
    if (!this.dAlive) {
      this.dAlive = true; this.dOpen = false; this.dx = 0; this.slide = null; this.px = this.x; this.py = this.y;
      this.slideDetail();
    }
    this.fillDetail();
  }
  /** The NPC shown for a quest: the one who starts it, or the Maple Administrator. */
  questNpc(id) { return Number(this.g.quests.check[id]?.['0']?.npc) || MAPLE_ADMIN; }
  async portrait(npcId) {
    if (!npcId || this.portraits.has(npcId)) return;
    this.portraits.set(npcId, null);
    const a = this.mgr.assets;
    let node = await a.json(`Npc/${String(npcId).padStart(7, '0')}.img`);
    if (node?.info?.link) node = await a.json(`Npc/${String(node.info.link).padStart(7, '0')}.img`);
    // info/default when it has one; else, looping, its first own action when it has more than two, or its stand
    const framesOf = (act) => Object.keys(act || {}).filter((k) => /^\d+$/.test(k)).sort((x, y) => x - y).map((k) => act[k]).filter((f) => f?._canvas);
    const extras = Object.keys(node || {}).filter((k) => !['info', 'stand', 'move'].includes(k) && framesOf(node[k]).length);
    const list = node?.info?.default?._canvas ? [node.info.default] : framesOf(extras.length > 2 ? node[extras[0]] : node?.stand);
    if (list.length) { await a.preload(list); this.portraits.set(npcId, list); }
  }
  /** "Over Level 10" / "Under Level 30" ("No limit" with no start requirements), or for a finished one when it ended. */
  levelLine(e) {
    const book = this.g.quests, id = e.chain ? e.first : e.id, c = book.check[id]?.['0'];
    if (this.dtab === 2 || e.ended) {
      const ft = book.completed[e.ended || e.id];
      try {
        const d = new Date(Number(BigInt(ft) / 10000n - 11644473600000n));
        if (!Number.isNaN(d.getTime())) return `Ended at ${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()} at ${String(d.getUTCHours()).padStart(2, '0')}:00`;
      } catch { /* no time */ }
      return '';
    }
    if (!c) return 'No limit';
    let s = c.lvmin ? `Over Level ${c.lvmin}` : '';
    if (c.lvmax) s = `${s ? `${s} ` : ''} Under Level ${c.lvmax}`;
    return s;
  }
  /** The detail text: the quest's own words for where you are with it - grey, black while it is under way. */
  layoutDetail() {
    const book = this.g.quests, e = this.selEntry || this.entry(this.did), id = e.chain ? e.current || e.id : this.did, info = book.info[id] || {}, tab = this.dtab;
    const ctx = document.createElement('canvas').getContext('2d');
    const text = e.chain ? e.texts.map(([n, t]) => (t ? `${n}\n${t}` : n)).join('\n') : String(info[String(tab)] ?? '');
    const base = tab === 1 ? '#000' : '#666666';
    const sumText = tab === 1 ? [info.summary && `#Wsummary#\n${info.summary}`, info.demandSummary, (info.rewardSummary) && ` \n#Wreward#\n${info.rewardSummary}`].filter(Boolean).join('\n') : '';
    this.sum = sumText ? richText(ctx, sumText, QSUM.w, this.ref(), { base, size: QFONT, lineH: QLINE }) : null;
    this.lines = richText(ctx, text, QDETAIL.w, this.ref(), { base, size: QFONT, lineH: QLINE });
    this.laidOut = this.mgr.namesVersion;
    this.ticks = /#[QDj][a-zA-Z]+#/.test(text) ? Math.floor(performance.now() / 1000) : null;   // counts on, or down
  }
  ref() {
    const m = this.mgr, s = this.str || {}, W = this.W;
    const mapName = (id) => { for (const r of Object.values(s.map || {})) if (r?.[id]) return r[id].mapName; return id; };
    return {
      player: this.g.player.name, item: (id) => m.itemName(id) || `item ${id}`, mob: (id) => s.mob?.[id]?.name || `monster ${id}`,
      npc: (id) => s.npc?.[id]?.name || `NPC ${id}`, map: (id) => mapName(id), count: (id) => this.g.itemCount(id), icon: (id) => m.icon(id),
      skill: (id) => { const g = this.g; if (!g.skills?.strings) return ''; return g.skills.name(id); },
      quest: (id) => this.g.quests?.name(id) ?? '', questState: (id) => QUEST_STATES[this.g.quests?.status(id) ?? 0],
      kills: (n) => this.g.quests?.killText(n) ?? '', record: (id) => this.g.quests?.recordText(id) ?? '',
      j: (key) => (this.did ? this.g.quests?.jValue(this.did, key, { fame: this.g.stats?.fame ?? 0, level: this.g.stats?.level ?? 0 }) : null),
      time: (kind, key) => (this.did ? this.g.quests?.timeText(this.did, kind, key) ?? '' : ''),
      skillIcon: (id) => { const g = this.g, n = g.skills?.icon(id); if (!n) g.skills?.ensure(id)?.then?.(() => { m.namesVersion++; }); return n; },
      image: (path) => { if (!path.includes('/')) return W[path] || null; const [, file, ...rest] = path.split('/'); let n = file === 'UIWindow.img' ? m.W : file === 'Basic.img' ? m.B : null; for (const k of rest) n = n?.[k]; return n?._canvas ? n : null; },
    };
  }
  /**
   * Mark NPC: the World Map, opened on its own over everything, marking the spots where the quest's NPC stands
   * (its maps from Etc/NpcLocation.img); "This NPC is located at a spot not available through the World Map." when
   * no world map lists them.
   */
  async findNpc() {
    if (!this.sel) return;
    const maps = Object.values(this.npcMaps?.[this.questNpc(this.sel)] || {}).map(Number).filter(Boolean);
    const WorldMap = this.mgr.wins.worldmap?.constructor;
    if (!maps.length || !(await WorldMap?.searchNpc(this.mgr, maps))) this.mgr.notice('This NPC is located at a spot not\navailable through the World Map.');
  }

  // ---------------------------------------------------------------- frame
  draw(ctx) {
    const book = this.g.quests, now = performance.now();
    const row = this.sel && this.rows().find((r) => r.id === this.sel);
    if (this.sel && !row) { this.sel = null; this.showDetail(false); }   // gone from the tab: the panel goes too
    else if (row && this.dOpen && this.did === this.sel) {
      const was = this.selEntry;
      this.selEntry = row.e;
      if (was?.texts?.length !== row.e.texts?.length || was?.id !== row.e.id) this.layoutDetail();
    }
    // a panel sliding away goes when its slide is over; a selection with no panel gets one
    if (this.dAlive && !this.dOpen) {
      this.dLeft -= now - (this.tickAt ?? now);
      if (this.dLeft < 0) { this.dAlive = false; this.slide = null; this.sel = null; }
    }
    this.tickAt = now;
    if (!this.dAlive && this.sel) this.showDetail(true);
    if (this.dAlive && (this.x !== this.px || this.y !== this.py)) { this.slide = null; this.dx = QPANEL.moved; }
    this.px = this.x; this.py = this.y;
    const shown = this.dAlive, id = this.did, st = shown && id ? book.status(id) : -1, dx = shown ? this.detailX(now) : 0;
    for (const b of this.detailBtns) b.x = b.rx + dx;
    this.findBtn.visible = shown && this.dtab === 0;
    this.giveup.visible = this.alert.visible = shown && this.dtab !== 0;
    this.giveup.enabled = st === 1 && !isPartyQuest(id);
    this.alert.enabled = st === 1 && !!this.mgr.wins.questalarm?.canAdd(id);
    this.hideBtn.visible = shown;
    if (shown) this.bg2 = this.dtab === 1 && this.sum ? this.W.backgrnd4 : this.W.backgrnd2;
    if (this.closeBtn && !this.closePinned) this.closeBtn.x = this.w - CLOSE_INSET;
    ctx.save(); ctx.translate(this.x, this.y);
    if (shown) { this.drawDetail(ctx, dx); for (const b of this.detailBtns) b.draw(ctx, this.mgr.assets); }
    const bg = this.mgr.image(this.bg);
    if (bg) ctx.drawImage(bg, 0, 0);
    this.body(ctx);
    for (const b of this.buttons) if (!this.detailBtns.includes(b)) b.draw(ctx, this.mgr.assets);
    ctx.restore();
  }
  body(ctx) {
    const m = this.mgr, book = this.g.quests;
    if (!book) return;
    this.tabRects = drawTabStrip(ctx, m, this.W.Tab, 3, this.tab, 200, 24);
    const rows = this.rows(), qctx = this.g.textCtx(), now = performance.now(), alarm = m.wins.questalarm;
    this.first = Math.min(this.first, Math.max(0, rows.length - QROWS));
    const anim = (node) => { const f = node && Object.keys(node).filter((k) => /^\d+$/.test(k)); return f?.length ? node[f[Math.floor(now / 150) % f.length]] : node; };
    for (let i = 0; i < this.visibleRows; i++) {
      const r = rows[this.first + i];
      if (!r) break;
      const y = QROW_Y + i * QROW_H;
      if (r.head !== undefined) {
        ctx.fillStyle = '#9fb5ce'; ctx.fillRect(8, y + 1, 214, 19);
        const fold = m.image(this.folded[this.tab].has(r.head) ? m.B.BtMax?.normal?.[0] : m.B.BtMin?.normal?.[0]);
        if (fold) ctx.drawImage(fold, 12, y + 4);
        uiText(ctx, `${this.areaName(r.head)} (${r.count})`, 30, y + 3, { color: '#fff', size: QFONT });
        continue;
      }
      const e = r.e, id = r.id, name = e.name, type = id === this.sel ? book.info[id]?.type || '' : '';
      ctx.font = `bold ${QFONT}px Arial, sans-serif`;
      const tw = type ? ctx.measureText(type).width + 2 : 0;
      if (id === this.sel) { ctx.fillStyle = '#396093'; ctx.fillRect(28, y + 1, 194, 19); }
      let icon, dy = 2;
      if (this.tab === 0) icon = this.seen.has(id) ? this.W.icon0 : anim(this.W.icon5);
      else if (this.tab === 1) {
        const q = e.chain ? e.current : id, tracked = alarm?.tracked(q);
        if (q && book.info[q]?.timeLimit) { icon = anim(this.W.icon7); dy = 4; }
        else if (q && book.canComplete(q, qctx)) icon = anim(this.W.icon3);
        else if (e.chain) { icon = anim(tracked ? this.W.icon9 : this.W.icon8); dy = 4; }
        else { icon = anim(tracked ? this.W.icon6 : this.W.icon2); dy = 4; }
      } else icon = !e.chain && book.canStart(id, qctx) ? this.W.icon0 : this.W.icon4;
      const ic = m.image(icon);
      if (ic) ctx.drawImage(ic, 11, y + dy);
      ctx.save(); ctx.beginPath(); ctx.rect(28, y, 198, QROW_H); ctx.clip();
      if (type) uiText(ctx, type, 30, y + 3, { color: '#ff2020', bold: true, size: QFONT });
      const low = this.tooLow(id);
      uiText(ctx, name, 30 + tw, y + 3, { color: id === this.sel ? '#fff' : low ? '#b2b2b2' : '#000', size: low ? 11 : QFONT });
      ctx.restore();
    }
    if (!rows.length) {
      const n = m.image(this.W[`notice${this.tab}`]);
      if (n) ctx.drawImage(n, ((210 - n.width) >> 1) - 2, ((309 - n.height) >> 1) + 50);
    }
    this.scrollbar(ctx, 229, 46, 324, this.first, rows.length, QROWS);
  }
  drawDetail(ctx, dx) {
    if (this.laidOut !== this.mgr.namesVersion || (this.ticks !== null && this.ticks !== Math.floor(performance.now() / 1000)) || (!this.laidStr && this.str)) { this.laidStr = !!this.str; this.layoutDetail(); }
    const bg = this.mgr.image(this.bg2), book = this.g.quests, id = this.did, m = this.mgr;
    ctx.save(); ctx.translate(dx, 0);
    if (bg) ctx.drawImage(bg, 0, 0);
    ctx.font = `bold ${QFONT}px Arial, sans-serif`;
    const e = this.selEntry || this.entry(id);
    let name = e.name;
    if (ctx.measureText(name).width > 150) { while (name.length > 1 && ctx.measureText(`${name}..`).width > 150) name = name.slice(0, -1); name = `${name}..`; }
    ctx.fillStyle = '#d9f7c6'; ctx.beginPath(); ctx.arc(24, 47, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4dbb2b'; ctx.beginPath(); ctx.arc(24, 47, 3, 0, Math.PI * 2); ctx.fill();
    uiText(ctx, name, 35, 40, { color: '#fff', bold: true, size: QFONT });
    const lv = this.levelLine(e);
    if (lv) uiText(ctx, lv, 23, 60, { color: '#fff', size: QFONT });
    this.drawChainGauge(ctx, e);
    // the start NPC standing (animated), feet at (242, 100) - a tall one rises over the box
    const fr = this.portraits.get(this.questNpc(id));
    if (fr?.length) {
      const total = fr.reduce((t, x) => t + (Number(x.delay) || 120), 0);
      let t = performance.now() % total, f = fr[0];
      for (const x of fr) { f = x; if ((t -= Number(x.delay) || 120) < 0) break; }
      const pi = m.image(f);
      if (pi) { const o = f.origin || [pi.width / 2, pi.height]; ctx.drawImage(pi, Math.round(242 - o[0]), Math.round(100 - o[1])); }
    }
    const drawIcon = (n, x, y) => m.drawIcon(ctx, n, x, y), drawImage = (n, x, y) => { const i = m.image(n); if (i) ctx.drawImage(i, x, y); };
    const h = this.sum ? QDETAIL.hSum : QDETAIL.h;
    ctx.save(); ctx.beginPath(); ctx.rect(QDETAIL.x, QDETAIL.y, QDETAIL.w, h); ctx.clip();
    drawRich(ctx, this.lines, QDETAIL.x, QDETAIL.y - this.dfirst * QDETAIL.line, { size: QFONT, drawIcon, drawImage });
    ctx.restore();
    this.scrollbar(ctx, 285, QDETAIL.y, h, this.dfirst, Math.ceil(this.lines.height / QDETAIL.line), Math.floor(h / QDETAIL.line));
    if (this.sum) {
      ctx.save(); ctx.beginPath(); ctx.rect(QSUM.x, QSUM.y, QSUM.w, QSUM.h); ctx.clip();
      drawRich(ctx, this.sum, QSUM.x, QSUM.y - this.sfirst * QDETAIL.line, { size: QFONT, drawIcon, drawImage });
      ctx.restore();
      this.scrollbar(ctx, 285, QSUM.y, QSUM.h, this.sfirst, Math.ceil(this.sum.height / QDETAIL.line), Math.floor(QSUM.h / QDETAIL.line));
    }
    const t = this.g.questTimers?.get(id);
    if (t && this.dtab === 1) {
      const left = Math.max(0, Math.round((t.end - performance.now()) / 1000));
      uiText(ctx, `Time Left ${Math.floor(left / 3600)}:${Math.floor(left / 60) % 60}:${left % 60}`, 17, 375, { color: '#ff2020', bold: true, size: QFONT });
    }
    ctx.restore();
  }
  /**
   * A chain of more than one part not yet finished: Quest/Gauge/frame centred on (100, 105), Gauge/gauge filling it
   * from x 15 to the mark after the parts done, and Gauge/spot at each mark between parts (part k of n at
   * 15 + (width - 15) x k / n, rounded down). Pointing at it says "Chain Quest ( done / parts )".
   */
  drawChainGauge(ctx, e) {
    this.gaugeRect = null;
    if (!e?.chain || !(e.count > 1) || !(e.done >= 0) || e.done >= e.count) return;
    const G = this.W.Gauge, m = this.mgr, frame = m.image(G?.frame), fill = m.image(G?.gauge), spot = m.image(G?.spot);
    if (!frame) return;
    const fw = frame.width, fh = frame.height, x = 100 - (fw >> 1), y = 105 - (fh >> 1);
    const marks = Array.from({ length: e.count - 1 }, (_, k) => Math.trunc(((fw - 15) * (k + 1)) / e.count + 15));
    ctx.drawImage(frame, x, y);
    if (e.done > 0 && fill) for (let i = 15; i < marks[e.done - 1]; i++) ctx.drawImage(fill, x + i, y + 1);
    if (spot) for (const k of marks) ctx.drawImage(spot, x + k, y + 1);
    this.gaugeRect = { x, y, w: fw, h: fh, done: e.done, count: e.count };
  }
  tooltip(lx, ly) {
    const r = this.gaugeRect, dl = lx - this.detailX();
    if (this.dAlive && lx >= this.w && r && dl >= r.x && dl < r.x + r.w && ly >= r.y && ly < r.y + r.h) return lineTip(`Chain Quest ( ${r.done} / ${r.count} )`, 6, 2);
    return null;
  }
  /** Another tab (Available, In Progress, Completed): its first quest picked (In Progress: the last one you looked at). */
  setTab(t) {
    if (t === this.tab) return;
    this.tab = t; this.first = 0; this.sel = null;
    const first = this.rows().find((r) => r.id && (t !== 0 || !this.tooLow(r.id)));
    const keep = t === 1 && this.lastProgress && this.rows().some((r) => r.id === this.lastProgress) ? this.lastProgress : first?.id;
    if (keep) { this.select(keep); this.scrollTo(keep); } else this.showDetail(false);
  }
  /** Tab: Available, In Progress, Completed, then Available again. */
  nextTab() { this.setTab((this.tab + 1) % 3); }
  // ---- with a controller (input/pad/gamepad.js): the list's rows
  padSpots() {
    return this.rows().slice(this.first, this.first + this.visibleRows).map((r, i) => {
      const y = QROW_Y + i * QROW_H;
      return { key: `q${this.first + i}`, x: 13, y, w: 211, h: QROW_H, list: true, act: () => this.down(60, y + QROW_H / 2), hints: [[0, r.head !== undefined ? 'Open / fold' : 'Read']] };
    });
  }
  padMove(way, key) {
    if (key?.[0] !== 'q' || (way !== 'up' && way !== 'down')) return null;
    const n = Number(key.slice(1)) + (way === 'up' ? -1 : 1), v = this.visibleRows;
    if (n < 0 || n >= this.rows().length) return null;
    if (n < this.first) this.first = n; else if (n >= this.first + v) this.first = n - v + 1;
    return `q${n}`;
  }
  padTab(d) { this.setTab((this.tab + d + 3) % 3); }
  down(lx, ly) {
    const t = tabAt(this.tabRects, lx, ly);
    if (t >= 0) {
      if (t !== this.tab) { this.setTab(t); sfx.play('UI/Tab'); }
      return;
    }
    if (lx >= this.w) {
      if (!this.dAlive) return;
      const dl = lx - this.detailX(), sh = this.sum ? QDETAIL.hSum : QDETAIL.h;
      let s = this.scrollClick(dl, ly, 285, QDETAIL.y, sh, this.dfirst, Math.ceil(this.lines.height / QDETAIL.line), Math.floor(sh / QDETAIL.line));
      if (s !== null) { this.dfirst = s; return; }
      if (this.sum) { s = this.scrollClick(dl, ly, 285, QSUM.y, QSUM.h, this.sfirst, Math.ceil(this.sum.height / QDETAIL.line), Math.floor(QSUM.h / QDETAIL.line)); if (s !== null) this.sfirst = s; }
      return;
    }
    const rows = this.rows();
    const s = this.scrollClick(lx, ly, 229, 46, 324, this.first, rows.length, QROWS);
    if (s !== null) { this.first = s; return; }
    const i = this.rowAt(lx, ly), r = rows[i];
    if (!r) { if (ly >= 40 && lx < 228 && this.sel) { this.sel = null; this.showDetail(false); } return; }
    if (r.head !== undefined) {
      const f = this.folded[this.tab];
      if (f.has(r.head)) f.delete(r.head); else f.add(r.head);
      sfx.play('UI/BtMouseClick');
    } else if (r.id !== this.sel) this.select(r.id);
  }
  dblclick(lx, ly) {
    // the NPC's picture: find it
    // the NPC's frame, centred on x 242 with its bottom at 100
    const dl = lx - this.detailX(), f = this.portraits.get(this.questNpc(this.did))?.[0], pi = f && this.mgr.image(f);
    if (!pi || !this.dAlive || lx < this.w || !this.sel || this.tab === 2) return;   // the list's tab: Available or In Progress
    if (dl >= 242 - (pi.width >> 1) && dl < 242 + (pi.width >> 1) && ly >= 100 - pi.height && ly < 100) this.findNpc();
  }
  wheel(dy) {
    const lx = this.mgr.mouse.x - this.x, ly = this.mgr.mouse.y - this.y;
    if (lx >= this.w && this.dAlive) {
      const step = Math.sign(dy) * 2;
      if (this.sum && ly >= QSUM.y) this.sfirst = Math.max(0, Math.min(Math.ceil(this.sum.height / QDETAIL.line) - Math.floor(QSUM.h / QDETAIL.line), this.sfirst + step));
      else { const h = this.sum ? QDETAIL.hSum : QDETAIL.h; this.dfirst = Math.max(0, Math.min(Math.ceil(this.lines.height / QDETAIL.line) - Math.floor(h / QDETAIL.line), this.dfirst + step)); }
    } else this.first = Math.max(0, Math.min(this.rows().length - QROWS, this.first + Math.sign(dy)));
  }
}
