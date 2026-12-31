/**
 * The MiniMap window (UIWindow.img/MiniMap): the map, where you and others are, and its portals.
 */
import { uiText } from '../kit/wzui.js';
import { Win, allCanvases } from '../kit/win.js';
import { figure } from '../kit/lookplaces.js';

// ==================================================================== Minimap
/**
 * MiniMap: three states - 0 MaxMap (72px header: title, street / map names, map mark), 1 MinMap (29px header, title
 * only) and 2 Min (a 20px bar with both names). The picture is the map's own miniMap canvas at its size: a world
 * point is at ((x + centerX) >> mag, (y + centerY) >> mag), the view at most 210 wide (past 279) and 112 tall (past
 * 149), centred on you and stopped at the canvas edges. Markers (Map/MapHelper.img/minimap) stand bottom-centre on
 * their point. A map with hideMinimap (not for GMs) or no miniMap node keeps the window as the Min bar with BtMin /
 * BtMax disabled; the chosen state comes back on the next map. State and position are kept between sessions.
 */
const MM_KEY = 'maple.minimap';
export class MiniMapWin extends Win {
  constructor(mgr) {
    const saved = (() => { try { return JSON.parse(localStorage.getItem(MM_KEY)) || {}; } catch { return {}; } })();
    super(mgr, null, Number.isFinite(saved.x) ? saved.x : 8, Number.isFinite(saved.y) ? saved.y : 8);
    this.buttons = [];                         // no close box: the minimap key cycles its states
    this.W = mgr.W.MiniMap;
    this.state = [0, 1, 2].includes(saved.state) ? saved.state : 1;
    this.dragH = 1e4;                          // dragged from anywhere that isn't a button
    const B = mgr.B;
    this.minBtn = this.button(B.BtMin, 0, 6, () => this.setState(this.state + 1));
    this.maxBtn = this.button(B.BtMax, 0, 6, () => this.setState(this.state - 1));
    this.worldBtn = this.button(this.W.BtMap, 0, 6, () => this.openWorldMap());
    mgr.assets.json('Map/MapHelper.img').then((h) => { this.helper = h; mgr.assets.preload([...allCanvases(h?.minimap), ...allCanvases(h?.mark)]); });
    mgr.assets.json('String/Map.img').then((s) => { this.strMap = s; });
    mgr.assets.json('String/ToolTipHelp.img').then((s) => { this.tips = s?.PortalTooltip; });
  }
  frames() { return [this.W.title, ...allCanvases(this.W.MinMap), ...allCanvases(this.W.MaxMap), ...allCanvases(this.W.Min), ...this.buttons.flatMap((b) => b.frames())]; }
  save() { try { localStorage.setItem(MM_KEY, JSON.stringify({ x: this.x, y: this.y, state: this.state })); } catch { /* ignore */ } }
  setState(st) { if (!this.available()) return; this.state = Math.max(0, Math.min(2, st)); this.save(); }
  /** The minimap key: Max -> Min bar -> MinMap -> Max; nothing on a map without a minimap. */
  cycle() { if (this.available()) { this.state = (this.state + 2) % 3; this.save(); } }
  /** hideMinimap (not for GMs) or no miniMap node: no minimap here; ADMIN_RESULT 0x1C turns it off until the next map. */
  available() {
    const g = this.g, map = g.map;
    if (!map?.data || g.minimapOff === map) return false;
    if (!g.gm && Number(map.info?.hideMinimap)) return false;
    if (!map.data.miniMap?.canvas) return false;
    if (!g.gm && g.minimapFlag === 0 && Number(map.info?.miniMapOnOff)) return false;
    return true;
  }
  /** The miniMap canvas and its view size. */
  view() {
    const mm = this.g.map?.data?.miniMap, c = mm?.canvas;
    if (!c?._canvas) return null;
    const cw = c._w || 0, ch = c._h || 0;
    return { mm, c, cw, ch, vw: cw > 279 ? 210 : cw, vh: ch > 149 ? 112 : ch, mag: Number(mm.mag) || 0, cx: Number(mm.centerX) || 0, cy: Number(mm.centerY) || 0, ww: Number(mm.width) || 0, wh: Number(mm.height) || 0 };
  }
  names() {
    const id = this.g.map?.id;
    for (const r of Object.values(this.strMap || {})) if (r?.[id]) return r[id];
    return { mapName: this.g.map?.name || '', streetName: '' };
  }
  mark() {
    const m = this.g.map?.info?.mapMark;
    return m && m !== 'None' ? this.helper?.mark?.[m] : null;
  }
  layout() {
    const st = this.available() ? this.state : 2, v = this.view(), n = this.names();
    this.shown = st;
    const key = `${n.streetName || ''}\n${n.mapName || ''}`;
    if (this.textW?.key !== key) {
      const ctx = (this.measure ??= document.createElement('canvas').getContext('2d'));
      ctx.font = 'bold 12px Arial, sans-serif';
      const streetW = Math.ceil(ctx.measureText(n.streetName || '').width), mapW = Math.ceil(ctx.measureText(n.mapName || '').width);
      ctx.font = '12px Arial, sans-serif';
      this.textW = { key, streetW, mapW, barMapW: Math.ceil(ctx.measureText(n.mapName || '').width), barStreetW: Math.ceil(ctx.measureText(n.streetName || '').width) };
    }
    const { streetW, mapW, barMapW, barStreetW } = this.textW;
    const vw = v?.vw || 0, vh = v?.vh || 0, m = this.mark() ? 40 : 0;
    if (st === 0) { this.w = Math.max(streetW + 5 + m, mapW + 5 + m, vw) + 12; this.w = Math.max(120, this.w); this.h = vh + 87; this.top = 72; }
    else if (st === 1) { this.w = Math.max(vw + 12, 120); this.h = vh + 43; this.top = 29; }
    else { this.barMapW = barMapW; this.w = barMapW + 5 + 80 + barStreetW + 5; this.h = 20; this.top = 0; }
    this.left = Math.floor((this.w - vw) / 2);
    const bar = st === 2;
    this.minBtn.x = this.w - (bar ? 71 : 69); this.maxBtn.x = this.w - (bar ? 58 : 56); this.worldBtn.x = this.w - (bar ? 44 : 42);
    for (const b of this.buttons) b.y = bar ? 4 : 6;
    const on = this.available();
    this.maxBtn.enabled = on && st !== 0; this.minBtn.enabled = on && st !== 2; this.worldBtn.enabled = true;
  }
  draw(ctx) { this.layout(); super.draw(ctx); }
  dragged() { this.save(); }
  /** BtMap: the world map that lists this map, or a notice when none does. */
  async openWorldMap() {
    const wm = this.mgr.wins.worldmap;
    if (!this.mgr.order.includes(wm) && wm?.find && !(await wm.find(this.g.map?.id))) {
      this.mgr.notice('You are currently at a place where\nthe world map is not available.');
      return;
    }
    this.mgr.toggle('worldmap');
  }

  /** Canvas pixel of a world point, and the scroll that centres the view on you (clamped to the canvas). */
  scroll(v) {
    const p = this.g.player, span = (n) => n << v.mag;
    const sx = Math.max(-v.cx, Math.min(v.ww - v.cx - span(v.vw), p.x - span(v.vw) / 2));
    const sy = Math.max(-v.cy, Math.min(v.wh - v.cy - span(v.vh), p.y - span(v.vh) / 2));
    return { x: Math.max(0, (Math.trunc(sx) + v.cx) >> v.mag), y: Math.max(0, (Math.trunc(sy) + v.cy) >> v.mag) };
  }
  at(v, sc, wx, wy) { return { x: this.left + ((Math.trunc(wx) + v.cx) >> v.mag) - sc.x, y: this.top + ((Math.trunc(wy) + v.cy) >> v.mag) - sc.y }; }

  body(ctx) {
    const m = this.mgr, im = (n) => m.image(n), st = this.shown, n = this.names();
    if (st === 2) {
      const [w, c, e] = ['w', 'c', 'e'].map((k) => im(this.W.Min[k]));
      if (w && c && e) { ctx.drawImage(w, 0, 0); ctx.drawImage(c, w.width, 0, this.w - w.width - e.width, 20); ctx.drawImage(e, this.w - e.width, 0); }
      uiText(ctx, n.mapName || '', 6, 3, { color: '#000', size: 12 });
      uiText(ctx, n.streetName || '', (this.barMapW || 0) + 12, 3, { color: '#000', size: 12 });
      return;
    }
    const F = st === 0 ? this.W.MaxMap : this.W.MinMap, v = this.view();
    // the map area is a see-through black (2/3), not the frame's light middle
    ctx.save();
    if (v) { ctx.beginPath(); ctx.rect(0, 0, this.w, this.h); ctx.rect(this.left, this.top, v.vw, v.vh); ctx.clip('evenodd'); }
    nineSlice(ctx, m, F, this.w, this.h);
    ctx.restore();
    const t = im(this.W.title);
    if (t) ctx.drawImage(t, 8, 10);
    if (st === 0) {
      const mark = this.mark(), x0 = mark ? 49 : 9;
      if (mark) { if (im(mark)) ctx.drawImage(im(mark), 8, 24); else m.assets.preload([mark]); }
      // white with a 1px #52759C outline on all eight sides
      for (const [text, y] of [[n.streetName || '', 28], [n.mapName || '', 44]]) {
        for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) uiText(ctx, text, x0 + dx, y + dy, { color: '#52759C', size: 12, bold: true });
        uiText(ctx, text, x0, y, { color: '#fff', size: 12, bold: true });
      }
    }
    if (v) figure('minimap.map', () => this.drawMap(ctx, v), { box: [this.left, this.top, v.vw, v.vh], foot: [this.left + v.vw / 2, this.top + v.vh / 2] });
  }
  drawMap(ctx, v) {
    const m = this.mgr;
    ctx.fillStyle = 'rgba(0,0,0,0.667)'; ctx.fillRect(this.left, this.top, v.vw, v.vh);
    const img = m.image(v.c);
    if (!img) { m.assets.preload([v.c]); return; }
    const sc = this.scroll(v);
    ctx.save();
    ctx.beginPath(); ctx.rect(this.left, this.top, v.vw, v.vh); ctx.clip();
    ctx.drawImage(img, sc.x, sc.y, v.vw, v.vh, this.left, this.top, v.vw, v.vh);
    this.drawMarkers(ctx, v, sc);
    ctx.restore();
  }

  /**
   * Markers bottom-centre on their point, in this order: others' hired merchants, strangers, your merchant,
   * portals, friends / guild / party, NPCs, you.
   */
  drawMarkers(ctx, v, sc) {
    const g = this.g, H = this.helper?.minimap || {}, im = (n) => this.mgr.image(n);
    const put = (node, wx, wy) => {
      const s = im(node);
      if (!s) return;
      const p = this.at(v, sc, wx, wy);
      ctx.drawImage(s, p.x - Math.floor(s.width / 2), p.y - s.height);
    };
    const lists = { friend: [], guild: [], guildmaster: [], party: [], partymaster: [], match: [] };
    const party = g.party, guild = g.guild, buddies = new Set((g.buddies || []).map((b) => b.id));
    const ring = g.rings?.marriage, me = g.player?.id, spouse = ring ? (ring.husbandId === me ? ring.wifeId : ring.husbandId) : 0;
    // hired merchants first: others' now, your own after the players
    const mine = [];
    for (const hm of g.boards?.merchants?.values() || []) { if (hm.owner === me) mine.push(hm); else put(H.anothertrader, hm.x, hm.y); }
    for (const o of g.others.values()) {
      const gm = guild?.members?.find((x) => x.name === o.name);
      const kind = spouse && o.id === spouse ? 'match'
        : party?.members?.some((x) => x.id === o.id) ? (party.leader === o.id ? 'partymaster' : 'party')
          : gm ? (gm.rank === 1 ? 'guildmaster' : 'guild')
            : buddies.has(o.id) ? 'friend' : null;
      if (kind) lists[kind].push(o); else put(H.another, o.x, o.y);
    }
    for (const hm of mine) put(H.usertrader, hm.x, hm.y);
    for (const p of g.map.portals) if (p.pt === 2 || p.pt === 7) put(H.portal, p.x, p.y);
    for (const k of ['friend', 'guild', 'guildmaster', 'party', 'partymaster', 'match']) for (const o of lists[k]) put(H[k], o.x, o.y);
    // NPCs from the map's own life list, marked by the spawned NPC's quests: plain, then can-complete, then can-start on top
    // (looked up once a second, as the marks over the NPCs' heads are: checking every quest of every NPC each frame
    // made a lot of garbage)
    const now = performance.now(), end = [], start = [];
    if (this.marks?.map !== g.map || now - this.marks.at >= 1000) {
      const q = g.quests, qctx = q && g.textCtx?.(), kind = new Map();
      for (const e of this.npcs()) {
        const mk = qctx ? q.npcQuests(e.id, qctx) : null;
        kind.set(e, mk?.complete?.length ? 'end' : mk?.start?.length ? 'start' : null);
      }
      this.marks = { map: g.map, at: now, kind };
    }
    for (const e of this.npcs()) {
      const k = this.marks.kind.get(e);
      if (k === 'end') end.push(e); else if (k === 'start') start.push(e); else put(H.npc, e.x, e.y);
    }
    for (const e of end) put(H.endnpc, e.x, e.y);
    for (const e of start) put(H.startnpc, e.x, e.y);
    put(H.user, g.player.x, g.player.y);
  }
  /** The map's WZ NPCs (type n, not hidden) at their WZ spot. */
  npcs() {
    const map = this.g.map;
    if (this.npcList?.map === map) return this.npcList.list;
    const list = Object.values(map?.data?.life || {}).filter((l) => l.type === 'n' && !Number(l.hide)).map((l) => ({ id: Number(l.id), x: Number(l.x), y: Number(l.y) }));
    this.npcList = { map, list };
    return list;
  }
  /** Hover: an NPC's name, or a visible portal's destination (PortalTooltip, else the target map's name). */
  tooltip(lx, ly) {
    if (this.shown === 2 || !this.available()) return null;
    const v = this.view();
    if (!v) return null;
    const sc = this.scroll(v), hit = (wx, wy) => { const p = this.at(v, sc, wx, wy); return lx >= p.x - 2 && lx < p.x + 3 && ly >= p.y - 5 && ly < p.y + 2; };
    for (const e of this.npcs()) if (hit(e.x, e.y)) { const name = this.mgr.strings?.npc?.[e.id]?.name; if (name) return { title: name, lines: [] }; }
    for (const p of this.g.map.portals) {
      if ((p.pt !== 2 && p.pt !== 7) || !p.tm || p.tm === 999999999 || !hit(p.x, p.y)) continue;
      const tip = this.tips?.[this.g.map.id]?.[p.pn];
      if (tip) return { title: String(tip), lines: [] };
      for (const r of Object.values(this.strMap || {})) if (r?.[p.tm]?.mapName) return { title: r[p.tm].mapName, lines: [] };
    }
    return null;
  }
}

function nineSlice(ctx, m, F, w, h) {
  const p = Object.fromEntries(['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se', 'c'].map((k) => [k, m.image(F[k])]));
  if (Object.values(p).some((v) => !v)) return;
  const top = p.nw.height, bot = p.sw.height, l = p.w.width, r = p.e.width;
  ctx.drawImage(p.c, l, top, w - l - r, h - top - bot);
  ctx.drawImage(p.nw, 0, 0); ctx.drawImage(p.n, p.nw.width, 0, w - p.nw.width - p.ne.width, top); ctx.drawImage(p.ne, w - p.ne.width, 0);
  ctx.drawImage(p.w, 0, top, l, h - top - bot); ctx.drawImage(p.e, w - r, top, r, h - top - bot);
  ctx.drawImage(p.sw, 0, h - bot); ctx.drawImage(p.s, p.sw.width, h - bot, w - p.sw.width - p.se.width, bot); ctx.drawImage(p.se, w - p.se.width, h - bot);
}
