/**
 * The Stat window (UIWindow.img/Stat): your stats, AP and its auto-assign.
 */
import { EXP, jobName } from '../../data/data.js';
import { uiText } from '../kit/wzui.js';
import { Win, lineTip, helpTip, allCanvases } from '../kit/win.js';
import { isMadeJob } from '../../data/jobs.js';

// ==================================================================== Character stat
/**
 * Stat.img backgrnd 175x347, Arial 12 black at x 61 (font cell tops below). backgrnd2 (177x203) is the detail panel,
 * at (170, 144) behind the main one, values at x 77 every 18px from y 8.
 */
const AP = { hp: 0x800, mp: 0x2000, str: 0x40, dex: 0x80, int: 0x100, luk: 0x200 };
const AP_ROWS = { hp: 117, mp: 135, str: 247, dex: 265, int: 283, luk: 301 };
const STATS = ['str', 'dex', 'int', 'luk'];
/** The stats each branch doesn't use, shown with greyed labels. */
const GREY_STATS = { 0: ['int', 'luk'], 1: ['int', 'luk'], 2: ['str', 'dex'], 3: ['int', 'luk'], 4: ['str', 'int'], 5: ['int', 'luk'] };
const DETAIL_X = 170, DETAIL_Y = 144;
const HPMP_ASK = 'If you invest your AP in HP or MP, your character may have\ninsufficient stats to become as strong as it could be.\nDo you still wish to raise this skill?';
const isStarter = (job) => [0, 1000, 2000, 2001].includes(job);
/** Auto-Assign's two targets [[stat, target], [main stat, target]] for a job at level L, or null; flag 0 picks the gunslinger split at job 500. */
function autoTargets(job, L, flag) {
  const five = job === 500 || (isMadeJob(job) && job % 1000 === 500);
  const jm = job % 1000, branch = Math.floor(jm / 100), line = Math.floor(jm / 10);
  if (jm === 0 || job === 2001) return [['dex', L], ['str', 4 * L + 12]];
  if (branch === 1) { const d = L <= 30 ? 2 * L : L + 30; return [['dex', d], ['str', 5 * L - d + 12]]; }
  if (branch === 2) return [['luk', L + 3], ['int', 4 * L + 9]];
  if (jm === 300 || (jm >= 310 && jm <= 312)) return [['str', L + 5], ['dex', 5 * L - (L + 5) + 12]];
  if (jm >= 320 && jm <= 322) return [['str', L], ['dex', 4 * L + 12]];
  if (branch === 4) { const d = L <= 40 ? 2 * L : L + 40; return [['dex', d], ['luk', 5 * L - d + 12]]; }
  if (line === 51 || job === 1500 || (five && flag === 1)) { const d = L <= 20 ? 2 * L : L + 20; return [['dex', d], ['str', 5 * L - d + 12]]; }
  if (line === 52 || (five && flag === 0)) return [['str', L], ['dex', 4 * L + 12]];
  return null;
}
/**
 * The Stat window's guide balloons after the first job advancement (WorldNotice/Balloon, black Arial 12): one at the
 * automatic distribution button, and one (two for a Pirate) at the job's main stat's + button. Each is
 * [arrow type, x, y, lines]: 0 nel / 1 sel / 2 swl / 3 nwl arrows.
 */
const RAISE = 'You can raise the desired stat by pressing the arrow key.', MAIN = (j) => `The most important stat for a ${j} and`;
const STAT_GUIDE_AUTO = [2, 170, 197, ['If you press the automatic distribution button, the AP will be', 'distributed automatically as needed.']];
const STAT_GUIDE = {
  100: [[3, 164, 248, [RAISE, MAIN('Warrior is STR'), 'In addition, A bit of DEX is required.']]],
  // (the client's own Magician line has no stat in it)
  200: [[2, 164, 273, [RAISE, 'The most important stat for a Magician is and', 'In addition, A bit of LUK is required.']]],
  300: [[2, 164, 255, [RAISE, MAIN('Bowman is DEX'), 'In addition, A bit of STR is required.']]],
  400: [[2, 164, 291, [RAISE, MAIN('Thief is LUK'), 'In addition, A bit of DEX is required.']]],
  500: [[1, 153, 237, [RAISE, MAIN('knuckle using Pirate is STR'), 'In addition, a bit of DEX is required.']],
    [2, 164, 255, [MAIN('gun using Pirate is DEX'), 'In addition, a bit of STR is required.']]],
  1100: [[3, 164, 248, [RAISE, MAIN('Dawn Warrior is STR'), 'In addition, a bit of DEX is required.']]],
  1200: [[2, 164, 273, [RAISE, MAIN('Blaze Wizard is INT'), 'In addition, a bit of LUK is required.']]],
  1300: [[2, 164, 255, [RAISE, MAIN('Wind Archer is DEX'), 'In addition, a bit of STR is required.']]],
  1400: [[2, 164, 291, [RAISE, MAIN('Night Walker is LUK'), 'In addition, a bit of DEX is required.']]],
  1500: [[3, 164, 248, [RAISE, MAIN('Thunder Breaker is STR'), 'In addition, a bit of DEX is required.']]],
};
const STAT_ARROWS = ['nelArrow', 'selArrow', 'swlArrow', 'nwlArrow'];
export class StatWin extends Win {
  constructor(mgr) {
    const W = mgr.W.Stat;
    super(mgr, W.backgrnd, 10, 90);
    this.W = W; this.detail = false; this.panelX = 0;
    mgr.assets.json('String/ToolTipHelp.img').then((t) => { this.help = t?.Game?.UIWnd; });
    this.ap = Object.entries(AP_ROWS).map(([k, y]) => Object.assign(this.button(W.BtApUp, 153, y, () => this.raise(k)), { stat: k }));
    this.auto = [this.button(W.BtAuto, 97, 197, () => this.autoAssign(1)), this.button(W.BtAuto1, 97, 197, () => this.autoAssign(1)), this.button(W.BtAuto2, 97, 217, () => this.autoAssign(0))];
    this.button(W.BtDetail, 121, 324, () => { this.detail = !this.detail; });
    this.hideBtn = this.button(mgr.B.BtHide, DETAIL_X + 155, DETAIL_Y + 182, () => { this.detail = !this.detail; });
  }
  /** The first job advancement's guide balloons, for this opening only (job: the new job). */
  showGuide(job) { this.guide = [STAT_GUIDE_AUTO, ...(STAT_GUIDE[isMadeJob(job) ? job % 1000 : job] || [])]; }
  /**
   * A guide balloon: its box W = the widest line + 20 by 15 a line + 20, the 9-slice in it, and its arrow beside it:
   * nel / sel on the right (box at (0, 23) / (0, 0), arrow at (W - 8, 0) / (W - 8, 15n + 4)), swl / nwl on the left (box
   * at (23, 0) / (23, 23), arrow at (0, 15n + 4) / (0, 0)). North arrows hang from y, south ones stand on it; the arrow
   * end is at x (left arrows) or x - (W + 22) (right arrows) - that last part was lost: placed so the tip lands on x.
   * Lines are centred in the box from 10 down, 15px apart.
   */
  guideBalloon(ctx, B, [type, x, y, lines]) {
    const im = (k) => this.mgr.image(B[k]);
    const [nw, ne, sw, se] = ['nw', 'ne', 'sw', 'se'].map(im);
    if (!nw || !ne || !sw || !se) return;
    ctx.save(); ctx.font = '12px Arial';
    const widths = lines.map((l) => Math.ceil(ctx.measureText(l).width));
    ctx.restore();
    const W = Math.max(...widths) + 20, H = lines.length * 15 + 20, n = lines.length;
    const lx = type <= 1 ? x - (W + 22) : x, ly = type === 0 || type === 3 ? y : y - 23 - H;
    const box = [[0, 23], [0, 0], [23, 0], [23, 23]][type], arrow = [[W - 8, 0], [W - 8, n * 15 + 4], [0, n * 15 + 4], [0, 0]][type];
    const bx = lx + box[0], by = ly + box[1];
    const put = (k, dx, dy, dw, dh) => { const i = im(k); if (i && dw > 0 && dh > 0) ctx.drawImage(i, bx + dx, by + dy, dw, dh); };
    put('c', 9, 9, W - 18, H - 18);
    put('n', 9, 0, W - 18, 9); put('s', 9, H - 9, W - 18, 9); put('w', 0, 9, 9, H - 18); put('e', W - 9, 9, 9, H - 18);
    ctx.drawImage(nw, bx, by); ctx.drawImage(ne, bx + W - 9, by); ctx.drawImage(sw, bx, by + H - 9); ctx.drawImage(se, bx + W - 9, by + H - 9);
    const a = im(STAT_ARROWS[type]);
    if (a) ctx.drawImage(a, lx + arrow[0], ly + arrow[1]);
    lines.forEach((l, i) => uiText(ctx, l, bx + Math.round(W / 2 - widths[i] / 2), by + 10 + 15 * i, { color: '#000', size: 12 }));
  }
  /** The detail panel slides out from behind the window, or back, 1px a ms; reopened, it is where it was left. */
  tick(ms) {
    const to = this.detail ? DETAIL_X : 0;
    this.panelX = to > this.panelX ? Math.min(to, this.panelX + ms) : Math.max(to, this.panelX - ms);
  }
  onClose() { this.panelX = this.detail ? DETAIL_X : 0; this.guide = null; }
  get panelShown() { return this.detail || this.panelX > 0; }
  frames() { return [...super.frames(), this.W.backgrnd2, this.W.basicStat, ...allCanvases(this.W.Job), ...allCanvases(this.W.Disabled)]; }
  contains(x, y) {
    const lx = x - this.x, ly = y - this.y;
    return super.contains(x, y) || (this.panelShown && lx >= this.panelX && lx < this.panelX + 177 && ly >= DETAIL_Y && ly < DETAIL_Y + 203);
  }
  draw(ctx) {
    // the detail panel goes behind the main one, its BtHide with it
    const shown = this.panelShown, hide = this.hideBtn;
    hide.x = this.panelX + 155;
    hide.visible = false;
    if (shown) {
      ctx.save(); ctx.translate(this.x, this.y);
      const bg2 = this.mgr.image(this.W.backgrnd2);
      if (bg2) ctx.drawImage(bg2, this.panelX, DETAIL_Y);
      if (this.g.stats) this.drawDetail(ctx);
      hide.visible = true; hide.draw(ctx, this.mgr.assets); hide.visible = false;
      ctx.restore();
    }
    super.draw(ctx);
    // clickable only where the main panel doesn't cover it
    hide.visible = shown && hide.rect().x >= this.w;
    const B = this.guide && this.g.loginUi?.WorldNotice?.Balloon;
    if (B) { ctx.save(); ctx.translate(this.x, this.y); for (const b of this.guide) this.guideBalloon(ctx, B, b); ctx.restore(); }
  }
  /** ToolTipHelp's Stat (main panel) and StatDetail (detail panel) rects; the EXP row shows its figures. */
  tooltip(lx, ly) {
    const s = this.g.stats;
    if (!s) return null;
    const pick = (list, x, y, n = Infinity) => {
      const keys = Object.keys(list || {}).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b).slice(0, n);
      for (const k of keys) {
        const e = list[k], [l, t] = e.lt || [], [r, b] = e.rb || [];
        if (x >= l && x < r && y >= t && y < b) return e.Title || e.Desc ? helpTip(e.Title || '', e.Desc || '') : null;
      }
      return null;
    };
    if (super.contains(this.x + lx, this.y + ly)) {
      if (lx > 61 && lx < 172 && ly > 140 && ly < 155) return lineTip(`EXP : ${s.exp} / ${EXP[s.level] || 0}`, 6, 2);
      return pick(this.help?.Stat, lx, ly, isStarter(s.job) && s.level <= 10 ? 8 : Infinity);
    }
    return this.panelShown ? pick(this.help?.StatDetail, lx - this.panelX, ly - DETAIL_Y) : null;
  }
  /** Arial 12 with its font cell's top at y. */
  t(ctx, text, x, y, o = {}) { this.text(ctx, text, x, y + 11, { size: 12, base: 'alphabetic', ...o }); }
  body(ctx) {
    const g = this.g, s = g.stats;
    if (!s) return;
    const starter = isStarter(s.job) && s.level <= 10, gm = Math.floor((s.job % 1000) / 100) === 9;
    for (const b of this.ap) { b.visible = !starter; b.enabled = s.ap > 0 && (s.level >= 20 || (b.stat !== 'hp' && b.stat !== 'mp')); }
    this.auto.forEach((b, i) => { b.visible = !starter && !gm && (s.job === 500 || (isMadeJob(s.job) && s.job % 1000 === 500) ? i > 0 : i === 0); b.enabled = s.ap > 0; });
    const need = EXP[s.level] || 0;
    this.t(ctx, s.name, 61, 33);
    this.drawJob(ctx, s.job);
    this.t(ctx, s.level, 61, 79); this.t(ctx, g.guild?.name || '-', 61, 96);
    this.t(ctx, `${s.hp} / ${g.maxHpShown()}`, 61, 115); this.t(ctx, `${s.mp} / ${g.maxMpShown()}`, 61, 133);
    this.t(ctx, `${s.exp} (${need >= 1 ? Math.trunc((s.exp / need) * 100) : 0}%)`, 61, 151); this.t(ctx, s.fame, 61, 169);
    if (starter) { const n = this.mgr.image(this.W.basicStat); if (n) ctx.drawImage(n, 8, 195); }
    else {
      this.t(ctx, s.ap, 85, 215, { align: 'right' });
      const grey = gm || [1000, 2000, 2001].includes(s.job) ? [] : GREY_STATS[Math.floor((s.job % 1000) / 100)] || [];
      STATS.forEach((k, i) => {
        const off = grey.includes(k) && this.mgr.image(this.W.Disabled[k.toUpperCase()]);
        if (off) ctx.drawImage(off, 8, 244 + 18 * i);
        const total = g.totalStat(k), d = total - s[k];
        this.t(ctx, d ? `${total} (${s[k]}${d > 0 ? '+' : ''}${d})` : total, 61, 244 + 18 * i);
      });
    }
  }
  /** The job: the branch in caps over [JOB] (art), one line of text for Aran / Evan, "GM / gamemaster" for GMs. */
  drawJob(ctx, job) {
    const J = this.W.Job, kind = Math.floor(job / 1000), branch = Math.floor((job % 1000) / 100);
    const small = (text, x, y) => { ctx.save(); ctx.font = '9px Tahoma, sans-serif'; ctx.fillStyle = '#9c6563'; ctx.textBaseline = 'top'; ctx.fillText(text, x, y); ctx.restore(); };
    if (branch === 9) { small('GM', 62, 51); small('gamemaster', 62, 61); return; }
    const main = this.mgr.image(kind === 1 ? J.main.premium?.[branch] : J.main[branch]), subNode = (kind === 1 ? J.sub.premium?.[branch] : J.sub[branch])?.[job];
    const sub = this.mgr.image(subNode);
    if (kind > 1 || !main || !sub) { this.t(ctx, jobName(job), 61, 55); return; }
    ctx.drawImage(main, 62, 53);
    small('[', 62, 63); ctx.drawImage(sub, 65, 65); small(']', 62 + 4 + sub.width, 63);
  }
  drawDetail(ctx) {
    const g = this.g, d = g.statWindow(), x = this.panelX + 77, y = (i) => DETAIL_Y + 8 + 18 * i;
    const buffed = ([v, b]) => (b ? [`${v + b} (${v}${b > 0 ? '+' : ''}${b})`, b > 0 ? '#ff2020' : '#2000ff'] : [v, '#000']);
    const rows = [
      [d.attack ? `${d.attack[0]} ~ ${d.attack[1]}` : 0, g.buffValue('watk') ? '#ff2020' : '#000'],
      buffed(d.wdef), buffed(d.matk), buffed(d.mdef), buffed(d.acc), buffed(d.avoid), buffed(d.hands),
      [`${d.speed}%`, '#000'], [`${d.jump}%`, '#000'],
    ];
    rows.forEach(([text, color], i) => this.t(ctx, text, x, y(i), { color }));
  }
  async raise(k) {
    const g = this.g, s = g.stats;
    if (!s?.ap || g.apPending || g.forcedRefusal('stats')) return;
    if (k === 'hp' || k === 'mp') { if (s.level < 20 || !(await this.mgr.okCancel(HPMP_ASK))) return; }
    g.sendStatRequest(() => g.net?.distributeAp(AP[k]));
  }
  async autoAssign(flag) {
    const g = this.g, s = g.stats, targets = s && autoTargets(s.job, s.level, flag);
    if (!targets || !s.ap || g.apPending || g.forcedRefusal('stats')) return;
    let left = s.ap;
    const amounts = targets.map(([k, want]) => { const n = Math.min(left, Math.max(0, want - g.totalStat(k))); left -= n; return [k, n]; });
    amounts[1][1] += left;
    const add = (k) => amounts.filter(([a]) => a === k).reduce((n, [, v]) => n + v, 0);
    const text = `    Your AP will be distributed as follows:\n\n${STATS.map((k) => `     ${k.toUpperCase()} : +${add(k)}`).join('\n')}`;
    if (!(await this.mgr.okCancel(text, 'okcancelLeft'))) return;
    const total = amounts[0][1] + amounts[1][1];
    if (total > 0 && total <= (g.stats?.ap || 0)) g.sendStatRequest(() => g.net?.autoDistributeAp(amounts.map(([k, n]) => [AP[k], n])));
  }
}
