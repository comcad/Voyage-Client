import { asIs } from '../data/locale.js';
import { isCanvas, frames } from '../data/assets.js';
import { Anim } from '../world/anim.js';
import { TAG_FONT } from '../render/nametags.js';
import { itemIcon } from '../data/data.js';
import { uiText, timeLeft, overlayText } from '../ui/kit/wzui.js';
import { richText } from '../ui/kit/richtext.js';
import { textRef } from '../ui/npc/dialogs.js';
import { settings } from '../app/settings.js';
import { UI_W, VIEW_W, VIEW_H, snapPx, PIXEL_SCALE } from '../render/view.js';
import { config } from '../app/config.js';
import { changedNumbers, loadNumbers, numbersVersion, withNumbers } from './hit-numbers.js';
import { fontFor, glyphs } from '../social/emoji.js';

/**
 * World-space effects from the original art:
 *   damage numbers   Effect/BasicEff NoRed / NoCri / NoViolet / NoBlue (1 = big first digit, 0 = the rest)
 *   character fx     BasicEff LevelUp / JobChanged / QuestClear, anchored at the feet
 *   chat balloons    UI/ChatBalloon.img/0 (9-slice + arrow)
 *   quest icons      UI/UIWindow.img/QuestIcon (2 book: quest to hand in, 0 bulb: quest to start, 1 bubble: in progress)
 *   boss HP          UI/UIWindow.img/MobGage (icon frame, [ track ], Gage/<colour> fill)
 *   buffs            skill / item icons at the top right, shaded clockwise as they run out
 *   tombstone        Effect/Tomb.img fall (spins down 600px in 880ms, then lands)
 */
const SETS = { red: ['NoRed1', 'NoRed0'], crit: ['NoCri1', 'NoCri0'], violet: ['NoViolet1', 'NoViolet0'], blue: ['NoBlue1', 'NoBlue0'] };
// damage numbers, as openms recovered the original: opaque for 400ms, fading over the next 600, rising 30px
const NUM_MS = 1000, NUM_OPAQUE = 400, NUM_RISE = 30, LINE_GAP = 30;
/**
 * How long each damage line waits before it shows (ms), per skill; the rest wait 120 per line. Brandish, Assassinate
 * and Boomerang Step wait 80ms more per line and their second line longer still: 160 (Brandish with a one-handed
 * weapon) or 240. Vampire's four land 0, 60, 420 and 660ms in, Barrage's six 450, 720, 990, 1260, 1710 and 1980ms
 * (counted from the attack itself, as Double Uppercut's 80 and 350 + 120 and Corkscrew Blow's all at once are)
 * and Demolition's eight 0, 180, 450, 720, 900, 990, 1080 and 1170ms, at the attack's speed (scale); Demolition's
 * lines also keep the usual 120 per line on top.
 */
export function lineDelay(skillId, line, weaponId = 0, scale = 1) {
  if (skillId === 14101006) return Math.round([0, 60, 420, 660][Math.min(line, 3)] * scale);
  if (skillId === 5121007 || skillId === 15111004) return Math.trunc([450, 720, 990, 1260, 1710, 1980][Math.min(line, 5)] * scale);
  if (skillId === 5101003) return [80, 350][Math.min(line, 1)] + line * 120;   // Double Uppercut, from the attack itself
  if (skillId === 5121004) return Math.trunc([0, 180, 450, 720, 900, 990, 1080, 1170][Math.min(line, 7)] * scale) + line * 120;
  if ([5101004, 15101003].includes(skillId)) return 0;   // these all show at once
  if ([3111006, 3211006, 13111001].includes(skillId)) return line * 60;   // Strafe and the like run faster
  const brandish = skillId === 1121008 || skillId === 11111004;
  if (brandish || skillId === 4221001 || skillId === 4221007) {
    const second = brandish && ![140, 141].includes(Math.floor(weaponId / 10000)) ? 160 : 240;
    return 80 * (line + 1) + line * 120 + (line ? second - 80 : 0);
  }
  return line * 120;
}
const FOREIGN = { 0: 'LevelUp', 8: 'JobChanged', 9: 'QuestClear', 0x0d: 'MonsterBook/cardGet', 0x0f: 'ItemLevelUp' };

/** A balloon's lines: words wrapped at `max` px, and a word wider than that split across lines. */
/** Room round a kept balloon's text box for its corners, edges and arrow (see WorldFx.drawBalloon). */
const BALLOON_PAD = 32;
let balloonIds = 0;

function balloonLines(ctx, text, max) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? `${line} ${word}` : word;
      if (ctx.measureText(t).width <= max) { line = t; continue; }
      if (line) out.push(line);
      line = '';
      for (const ch of glyphs(word)) {
        if (line && ctx.measureText(line + ch).width > max) { out.push(line); line = ''; }
        line += ch;
      }
    }
    out.push(line);
  }
  return out;
}

export class WorldFx {
  constructor(game) {
    this.game = game; this.assets = game.assets;
    this.sets = new Map();   // hit numbers made in the editor: item -> its set (null until its pictures are in)
    this.nums = []; this.anims = []; this.tombs = []; this.boss = null; this.questIcons = new Map(); this.questT = 0;
  }

  async load() {
    const a = this.assets;
    [this.E, this.T, this.CB, this.W, this.B] = await Promise.all([
      a.json('Effect/BasicEff.img'), a.json('Effect/Tomb.img'), a.json('UI/ChatBalloon.img'), a.json('UI/UIWindow.img'), a.json('UI/Basic.img')]);
    this.own = this.E;   // the game's own numbers, as they are
    this.N = withNumbers(this.own, await changedNumbers(a)); this.numbersAt = numbersVersion();
    const sets = Object.values(SETS).flat().flatMap((k) => canvases(this.N[k]));
    this.bulb = new Anim(this.W.QuestIcon[0]); this.book = new Anim(this.W.QuestIcon[2]); this.bubble = new Anim(this.W.QuestIcon[1]);
    await a.preload([...sets, ...deepCanvases(this.E.Combo), ...deepCanvases(this.E.ComboCommand), this.N.NoCri1?.effect, ...canvases(this.CB[0]), ...canvases(this.CB.npc), ...this.bulb.frames, ...this.book.frames, ...this.bubble.frames,
      ...deep(this.W.MobGage, 3), ...deep(this.B?.ShowLevel, 2), ...canvases(this.W.PartySearch?.icon0), this.W.PartySearch?.icon1, ...canvases(this.T.fall), this.W.IconBase?.[0], ...frames(this.W.Skill?.CoolTime)].filter(isCanvas));
  }

  // ---------------------------------------------------------------- triggers
  /**
   * values: one number per hit line (0 = MISS). kind: red (yours), blue (others'), violet (taken), crit.
   * Each line is placed when it shows, LINE_GAP (Demolition 15) above the last, over where the target is by then; a
   * monster's 15px above its head, your own right at your head.
   */
  damage(target, values, kind = 'red', skillId = 0, crits = [], weaponId = 0, scale = 1, set = 0) {
    const lift = target.kind === 'Mob' ? 15 : 0;
    const gap = skillId === 5121004 ? 15 : LINE_GAP;   // Demolition's eight stack closer
    values.forEach((v, line) => this.nums.push({ v, kind: crits[line] && v && kind === 'red' ? 'crit' : kind, set: kind === 'red' ? set : 0, target, lift, line, gap, t: -lineDelay(skillId, line, weaponId, scale) }));
  }
  /** An item's hit numbers, asked for once: the game's own show until its pictures are in. */
  wantNumbers(id) {
    if (!id || this.sets.has(id)) return;
    this.sets.set(id, null);
    loadNumbers(this.assets, id).then((set) => { if (set) this.sets.set(id, set); }, () => this.sets.delete(id));
  }
  /** On the way to another map: numbers published, changed or taken out since are the new ones from here on. */
  async renewNumbers() {
    for (const id of [...this.sets.keys()]) loadNumbers(this.assets, id).then((set) => { if (this.sets.has(id)) this.sets.set(id, set); }, () => {});
    if (this.numbersAt === numbersVersion()) return;
    this.numbersAt = numbersVersion();
    const N = withNumbers(this.own, await changedNumbers(this.assets));
    await this.assets.preload([...Object.values(SETS).flat().flatMap((k) => canvases(N[k])), N.NoCri1?.effect].filter(isCanvas));
    this.N = N;
  }
  foreign(effect) { return FOREIGN[effect]; }
  /** BasicEff animation that follows an entity (player or remote player). */
  play(name, ent) {
    const node = name.split('/').reduce((n, k) => n?.[k], this.E);   // a name, or a path under BasicEff
    if (!node) return;
    const anim = new Anim(node, false);
    this.assets.preload(anim.frames);
    this.anims.push({ anim, ent });
  }
  /** An animation node played once at a spot on the map, placed by its own origin. */
  async at(node, x, y) {
    if (!node) return;
    const anim = new Anim(node, false);
    await this.assets.preload(anim.frames);
    this.anims.push({ anim, ent: { x, y } });
  }
  /** Any WZ animation by path ("UI/tutorial.img/28"), played once on `ent`, placed by its own origin. */
  async playPath(path, ent) {
    const at = path.indexOf('.img');
    if (at < 0) return;
    let node = await this.assets.json(path.slice(0, at + 4));
    for (const seg of path.slice(at + 5).split('/').filter(Boolean)) node = node?.[seg];
    if (!node) return;
    const anim = new Anim(node, false);
    await this.assets.preload(anim.frames);
    this.anims.push({ anim, ent });
  }
  /**
   * PLAYER_HINT: a WorldNotice/Balloon over your head ("Once you leave this area..."), wrapped to the server's
   * width, for its seconds.
   */
  async hint(text, width, seconds, ent) {
    this.L ??= await this.assets.json('UI/Login.img');
    const node = this.L?.WorldNotice?.Balloon;
    if (!node) return;
    this.hints = [{ text, wrap: Math.max(40, width), until: performance.now() + Math.max(1, seconds) * 1000, ent, node }];
  }
  /**
   * A tombstone for `ent` at (x, y). Fresh, it spins down from 600px above, landing 880ms later (its frames on their
   * own clock); otherwise it is lying there already (its last frame).
   */
  tomb(ent, x, y, fresh = true) {
    this.untomb(ent);
    const anim = new Anim(this.T.fall, false);
    if (!fresh) { anim.i = anim.frames.length - 1; anim.done = true; }
    this.tombs.push({ anim, ent, x, y, fresh, t0: performance.now() });
  }
  untomb(ent) { const i = this.tombs.findIndex((t) => t.ent === ent); if (i >= 0) this.tombs.splice(i, 1); }
  clearTombs() { this.tombs.length = 0; }
  bossHp(d) { this.boss = d.hp > 0 ? d : null; }
  /** Map/Effect.img/<name> played once on the screen, centred at (400, 260) by its own origin (as on 800x600). */
  /** Art over the whole view: Map/Effect.img/<name> 40px above its middle, or a skill's `node` (`centre`) at its middle. */
  async screen(name, node = null, centre = false) {
    if (!node) { this.mapFx ??= await this.assets.json('Map/Effect.img'); node = name.split('/').reduce((n, k) => n?.[k], this.mapFx); }
    if (!node) return;
    const anim = new Anim(node, false);
    anim.centre = centre;
    await this.assets.preload(anim.frames);
    (this.screens ??= []).push(anim);
  }
  drawScreen(ctx) {
    const im = (n) => this.assets.image(n);
    for (const a of this.screens || []) drawAt(ctx, im, a.node, VIEW_W / 2, VIEW_H / 2 - (a.centre ? 0 : 40), a.alpha);
  }
  /** A canvas shown at a spot on the map, whole for `hold` ms, then fading out over `fade` ms. */
  flash(node, x, y, hold, fade) {
    if (!node) return;
    this.assets.preload([node]);
    (this.flashes ??= []).push({ node, x, y, t: 0, hold, fade });
  }
  mapChanged() { this.flashes = []; this.screens = []; this.nums.length = 0; this.anims.length = 0; this.tombs.length = 0; this.boss = null; this.questIcons.clear(); this.hints = []; this.questT = 0; }   // NPC quest icons right away on a new map

  /** Where an NPC's quest icon is (world coordinates); clicking it opens the NPC. */
  questIconRect(e) {
    const anim = this.questIcons.get(e), n = anim?.node, img = n && this.assets.image(n);
    if (!img) return null;
    const o = n.origin || [img.width / 2, img.height / 2], b = e.box();
    return { img, x: e.x - o[0], y: b.top - 26 - o[1], w: img.width, h: img.height };
  }

  // ---------------------------------------------------------------- frame
  update(dt) {
    for (const n of this.nums) n.t += dt * 1000;
    this.nums = this.nums.filter((n) => n.t < NUM_MS);
    for (const a of this.anims) a.anim.update(dt * 1000);
    if (this.screens?.length) {
      for (const a of this.screens) a.update(dt * 1000);
      this.screens = this.screens.filter((a) => !a.done);
    }
    if (this.flashes?.length) {
      for (const f of this.flashes) f.t += dt * 1000;
      this.flashes = this.flashes.filter((f) => f.t < f.hold + f.fade);
    }
    this.anims = this.anims.filter((a) => !a.anim.done);
    for (const t of this.tombs) t.anim.update(dt * 1000);
    this.bulb?.update(dt * 1000); this.book?.update(dt * 1000); this.bubble?.update(dt * 1000);
    // which NPCs have quests to hand in / start / in progress, in that order of priority (refreshed every second)
    if ((this.questT -= dt) <= 0 && this.game.quests && this.game.map) {
      this.questT = 1;
      const ctx = this.game.textCtx();
      this.questIcons.clear();
      for (const e of this.game.map.life) {
        if (e.kind !== 'Npc') continue;
        const q = this.game.quests.npcQuests(Number(e.spawn.id), ctx);
        const icon = q.complete.length ? this.book : q.start.length ? this.bulb : q.progress.length ? this.bubble : null;
        e.questIcon = !!icon;
        if (icon) this.questIcons.set(e, icon);
      }
    }
  }

  drawWorld(ctx, cam) {
    const im = (n) => this.assets.image(n);
    // a monster you attacked shows its HP bar and its level and name for 5s from your last attack on it (System
    // Option MONSTER INFO: none / HP / name and HP), once the server has sent its HP (the bar then lasts those 5s, and
    // a later HP is needed after them), a dying one too until it is gone; one that other monsters can hurt always
    // shows its bar, in red, and never a name
    const now = performance.now();
    for (const e of this.game.map.life) {
      if (e.kind !== 'Mob' || e.removed || (!e.alive && e.state !== 'die1') || Number(e.spawn.id) === this.boss?.oid) continue;
      const info = e.src?.info || {}, escort = !!Number(info.damagedByMob), shown = e.hpShownUntil > now;
      if (!escort && !shown) e.hpBar = false;
      if (!escort && (!shown || !e.hpBar || !settings.mobInfo)) continue;
      // the bar shows the HP % the server last sent (an escort starts full), not what our own hits took off
      const pct = e.hpPct ?? (escort ? 100 : null);
      if (pct !== null && (escort || !(Number(info.hideHP) || Number(info.HPgaugeHide)))) mobHpBar(ctx, e, cam, pct, escort ? '#f00' : '#0f0');
      if (!escort && settings.mobInfo === 2 && !Number(info.hideName) && e.name) mobNameTag(ctx, e, cam, info, this);
    }
    // quest icons above NPC heads
    for (const [e] of this.questIcons) {
      const r = this.questIconRect(e);
      if (r) ctx.drawImage(r.img, snapPx(r.x - cam.x), snapPx(r.y - cam.y));
    }
    // level up / job change / quest clear, following their character
    for (const a of this.anims) drawAt(ctx, im, a.anim.node, a.ent.x - cam.x, a.ent.y - cam.y, a.anim.alpha);
    for (const f of this.flashes || []) drawAt(ctx, im, f.node, f.x - cam.x, f.y - cam.y, f.t < f.hold ? 1 : 1 - (f.t - f.hold) / f.fade);
    for (const n of this.nums) this.drawNumber(ctx, n, cam);
    if (this.hints?.length) {
      this.hints = this.hints.filter((h) => performance.now() < h.until);
      for (const h of this.hints) this.drawBalloon(ctx, cam, h.ent, h.text, null, { node: h.node, width: h.wrap, arrowDx: 24, rich: true });
    }
  }
  /** A tombstone (the game draws each just behind its ghost, in the ghost's page: Game.drawOrder). */
  drawTomb(ctx, cam, t) {
    const im = (n) => this.assets.image(n);
    const drop = t.fresh ? Math.round(600 * Math.max(0, 1 - (performance.now() - t.t0) / 880)) : 0;
    drawAt(ctx, im, t.anim.node, t.x - cam.x, t.y - drop - cam.y, 1);
  }

  drawNumber(ctx, n, cam) {
    if (n.t < 0) return;
    if (!n.glyphs && !this.layoutNumber(n)) return;
    ctx.save();
    ctx.globalAlpha = n.t <= NUM_OPAQUE ? 1 : (NUM_MS - n.t) / (NUM_MS - NUM_OPAQUE);
    const x = snapPx(n.x - cam.x), y = snapPx(n.y - cam.y - (NUM_RISE * n.t) / NUM_MS);
    for (const g of n.glyphs) {
      if (g.clip) ctx.drawImage(g.img, 0, 0, g.clip, g.img.height, x + g.x, y + g.y, g.clip, g.img.height);
      else ctx.drawImage(g.img, x + g.x, y + g.y);
    }
    ctx.restore();
  }
  /**
   * Fixed once, when the number first shows (as the original builds its canvas): the first digit from the
   * set's big row (NoRed1), the rest from the small (NoRed0); each starts 3/5 of the way across the one before
   * (by its width less its origin), their bottoms alternating 4 and 1px up with a random extra pixel. A critical
   * starts its digits 30px in, over NoCri1/effect cut to the number's width. MISS sits on the spot, centred.
   */
  layoutNumber(n) {
    const own = n.set && this.sets.get(n.set), E = own ? withNumbers(this.N, own) : this.N, gap = E.gap || 0;
    const im = (node) => node && this.assets.image(node), [bigK, smallK] = SETS[n.kind] || SETS.red;
    // a monster's numbers stand on its current frame's head point (mirrored as it faces; its feet in a frame without
    // one); anyone else's over the body struck - its own lt/rb, else its picture
    const node = n.target.kind === 'Mob' ? n.target.node : null;
    if (node) {
      const head = node.head || [0, 0];
      n.x = Math.round(n.target.x + (n.target.facesRight ? -head[0] : head[0]));
      n.y = n.target.y + head[1] - n.lift - (n.gap ?? LINE_GAP) * n.line;
    } else {
      const body = typeof n.target.bodyBox === 'function' ? n.target.bodyBox() : null;
      const top = body ? body.top : typeof n.target.box === 'function' ? n.target.box().top : n.target.y - 60;
      n.x = body ? Math.round((body.left + body.right) / 2) : n.target.x; n.y = top - n.lift - (n.gap ?? LINE_GAP) * n.line;
    }
    if (!n.v) {
      const img = im((n.kind === 'violet' ? E.NoViolet0 : E.NoRed0)?.Miss);
      if (!img) return false;
      n.glyphs = [{ img, x: -Math.trunc(img.width / 2), y: -img.height }];
      return true;
    }
    const crit = n.kind === 'crit', glyphs = [];
    let width = crit ? 30 : 0, overlap = 0;
    for (const [i, ch] of [...String(n.v)].entries()) {
      const node = E[i === 0 ? bigK : smallK]?.[ch], img = im(node);
      if (!img) return false;
      const x = width - overlap + (i ? gap : 0);
      glyphs.push({ img, x, y: 57 - (i % 2 === 0 ? 4 : 1) - Math.trunc(Math.random() * 2) - img.height });
      width = x + img.width;
      overlap = Math.trunc(((img.width - (node.origin?.[0] || 0)) * 3) / 5);
    }
    const fx = crit && im(E.NoCri1?.effect);
    if (fx) glyphs.unshift({ img: fx, x: 0, y: 0, clip: Math.min(width, fx.width) });
    for (const g of glyphs) { g.x -= Math.trunc(width / 2); g.y -= 47; }
    n.glyphs = glyphs;
    return true;
  }

  /** ChatBalloon.img/0 (or /npc, /pet/<n>): a 9-slice around the text with the arrow under it, pointing at the speaker. */
  drawBalloon(ctx, cam, ent, text, style = '0', { node = null, wrap = 89, width = 0, arrowDx = null, rich = false } = {}) {
    if (!node && String(style).startsWith('pet/') && !this.CB?.pet?.[style.slice(4)]) style = 'pet/0';
    const B = node || String(style).split('/').reduce((n, k) => n?.[k], this.CB), im = (n) => this.assets.image(n);
    if (B && !B._loaded) { B._loaded = true; this.assets.preload(canvases(B)); }
    // drawn once into a canvas of its own at the canvas's density and copied from then on: a crowd's balloons wrapped
    // and drawn piece by piece every frame were much of the text the game drew. A rich one's text can name things
    // still loading, so it is drawn afresh each time. The oldest go once 64 are kept.
    const S = PIXEL_SCALE, key = !rich && B ? `${S}|${(B._bid ??= ++balloonIds)}|${wrap}|${width}|${arrowDx}|${text}` : null;
    let sprite = key && this.balloons?.get(key);
    if (!sprite) {
      const p = Object.fromEntries(['nw', 'n', 'ne', 'w', 'c', 'e', 'sw', 's', 'se', 'arrow'].map((k) => [k, im(B?.[k])]));
      const tail = arrowDx !== null && B?.slArrow ? im(B.slArrow) : null;   // a hint's tail: slArrow, pointing down-left
      if (Object.values(p).some((v) => !v)) return style !== '0' && style !== 'npc' ? this.drawBalloon(ctx, cam, ent, text) : false;   // a quote ring's, until its art is in
      sprite = this.balloonSprite(B, p, tail, text, { wrap, width, arrowDx, rich });
      if (key) {
        this.balloons ??= new Map();
        if (this.balloons.size >= 64) this.balloons.delete(this.balloons.keys().next().value);
        this.balloons.set(key, sprite);
      }
    }
    const cx = snapPx(ent.x - cam.x), y0 = snapPx(ent.y - cam.y - 86 - sprite.H - 6);
    ctx.drawImage(sprite.c, cx - sprite.cx, y0 - BALLOON_PAD, sprite.c.width / S, sprite.c.height / S);
    return true;
  }
  /**
   * A balloon drawn into a canvas of its own (drawBalloon keeps and copies it): its text box BALLOON_PAD in from the
   * top-left, cx its centre, H its text's height.
   */
  balloonSprite(...a) { return asIs(() => this.balloonDrawn(...a)); }   // (what somebody says)
  balloonDrawn(B, p, tail, text, { wrap, width, arrowDx, rich }) {
    const m = (this.balloonMeasure ??= document.createElement('canvas').getContext('2d'));
    m.font = fontFor(text, '12px Arial, sans-serif');
    // centred 14px lines wrapped at 89px (a word too long for a line is broken up), in the balloon's clr; the arrow
    // laid over the bottom edge at the centre so the tail grows out of it
    // width: a fixed outer width (the server's hint width), the text wrapped inside the 9px sides
    const inner = width ? width - 18 : 0;
    const color = B.clr === undefined ? '#000' : `#${((B.clr >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;
    // rich: the text's # codes (#b blue, #e bold, #k / #n back...) laid out as the client's text does, each line centred
    let lines, W, H;
    const lh = 14;
    if (rich) {
      lines = richText(m, text, inner || wrap, textRef(this.game.windows), { base: color, size: 12, lineH: lh }).lines;
      for (const l of lines) l.w = Math.max(0, ...l.runs.map((r) => { m.font = `${r.bold ? 'bold ' : ''}12px Arial, sans-serif`; return r.x + (r.t ? m.measureText(r.t).width : 0); }));
      m.font = '12px Arial, sans-serif';
      W = inner || Math.max(30, Math.ceil(Math.max(...lines.map((l) => l.w))) - 2); H = lines.length * lh;
    } else {
      lines = balloonLines(m, text, inner || wrap);
      W = inner || Math.max(30, Math.ceil(Math.max(...lines.map((l) => m.measureText(l).width))) - 2); H = lines.length * lh;
    }
    const P = BALLOON_PAD, S = PIXEL_SCALE, x0 = P, y0 = P, cx = P + Math.round(W / 2);
    const c = document.createElement('canvas');
    c.width = (W + 2 * P) * S; c.height = (H + 2 * P) * S;
    const ctx = c.getContext('2d');
    ctx.scale(S, S); ctx.imageSmoothingEnabled = false;   // as the game's canvas draws
    ctx.font = '12px Arial, sans-serif';
    // each piece sits by its origin round the text box (x0, y0, W, H): corners at its corners, edges stretched along it
    const o = (k) => B[k]?.origin || [0, 0];
    ctx.drawImage(p.c, x0, y0, W, H);
    ctx.drawImage(p.n, x0, y0 - o('n')[1], W, p.n.height); ctx.drawImage(p.s, x0, y0 + H - o('s')[1], W, p.s.height);
    ctx.drawImage(p.w, x0 - o('w')[0], y0, p.w.width, H); ctx.drawImage(p.e, x0 + W - o('e')[0], y0, p.e.width, H);
    ctx.drawImage(p.nw, x0 - o('nw')[0], y0 - o('nw')[1]); ctx.drawImage(p.ne, x0 + W - o('ne')[0], y0 - o('ne')[1]);
    ctx.drawImage(p.sw, x0 - o('sw')[0], y0 + H - o('sw')[1]); ctx.drawImage(p.se, x0 + W - o('se')[0], y0 + H - o('se')[1]);
    const ao = o('arrow');
    // the arrow is laid over the bottom edge (it covers the border there and grows the tail below it): at the centre,
    // or arrowDx right of it (a hint's)
    const ax = cx + (arrowDx ?? 1 - ao[0]), ay = y0 + H - ao[1];
    if (tail) {
      // a hint's is see-through: its tail, laid over the bottom band (its row 8 is the border, open where the tail
      // joins), replaces what is there rather than blending over it, which would show a brighter square
      ctx.clearRect(ax, ay, tail.width, tail.height);
      ctx.drawImage(tail, ax, ay);
    } else ctx.drawImage(p.arrow, ax, ay);
    if (rich) lines.forEach((l, i) => { const lx = cx - Math.round(l.w / 2); for (const r of l.runs) if (r.t) uiText(ctx, r.t, lx + r.x, y0 + i * lh, { color: r.color, bold: r.bold, size: 12 }); });
    else lines.forEach((l, i) => uiText(ctx, l, cx, y0 + i * lh, { color, size: 12, align: 'center' }));
    return { c, cx, H };
  }

  // ---------------------------------------------------------------- screen-space
  drawHud(ctx) { this.drawBuffs(ctx); }

  /** MobGage: the boss's icon in its frame, then [ track ] filled with Gage/<tag colour>. */
  drawBoss(ctx) {
    const d = this.boss, G = this.W?.MobGage, im = (n) => this.assets.image(n);
    if (!d || !G) return;
    const frame = im(G.backgrnd), l = im(G.backgrnd2), tile = im(G.backgrnd3), r = im(G.backgrnd4);
    if (!frame || !l || !tile || !r) return;
    const mobId = this.game.lifeByOid.get(d.oid)?.spawn?.id ?? d.oid;
    ctx.drawImage(frame, 4, 4);
    const icon = im(G.Mob?.[String(mobId)]);
    if (icon) ctx.drawImage(icon, 4 + 5, 4 + 6);
    const x = 42, y = 12, w = UI_W - x - 12;
    ctx.drawImage(l, x, y); ctx.drawImage(tile, x + l.width, y, w - l.width - r.width, tile.height); ctx.drawImage(r, x + w - r.width, y);
    // the filled part in Gage/<tag colour>, the rest in Gage/<background colour>; /0 is the 1px cap before it
    const gage = (c) => G.Gage?.[String(Math.min(7, Math.max(1, c || 1)))], fg = gage(d.tag), bg = gage(d.bg);
    const inner = w - l.width - r.width, k = Math.max(0, Math.min(1, d.hp / Math.max(1, d.maxHp))), n = Math.round(inner * k);
    const cap = im((n > 0 ? fg : bg)?.[0]), on = im(fg?.[1]), off = im(bg?.[1]);
    if (cap) ctx.drawImage(cap, x + 3, y + 4);
    if (on && n > 0) ctx.drawImage(on, x + l.width, y + 4, n, on.height);
    if (off && n < inner) ctx.drawImage(off, x + l.width + n, y + 4, inner - n, off.height);
    if (config.bossHpPercent) overlayText(ctx, `${(k * 100).toFixed(2)}%`, x + w / 2, y + 10, 'middle');
  }

  /**
   * Buff icons, as the client lays them out: a row of 32px slots ending 3px from the right edge, 23px down (under the
   * scrolling notice), the oldest on the left and each new one (a buff cast again too) joining at the right end; one
   * slot further left while the Party Search marker shows. The icon under (x, y), or null.
   */
  buffAt(x, y) {
    const list = this.buffList(), n = list.length, top = this.buffTop, right = UI_W - 3 - (this.searchMarker() ? 32 : 0);
    if (!(y > top - 1 && y < top + 32)) return null;
    const i = Math.floor((x - (right - 32 * n)) / 32);
    return x >= right - 32 * n && i >= 0 && i < n ? list[i] : null;
  }
  /** Whether the Party Search marker shows: a search running (1) or paused (2). */
  searchMarker() { const st = this.game.partySearch?.state; return st === 1 || st === 2; }
  /**
   * The Party Search marker, in the row's rightmost slot: UIWindow.img/PartySearch/icon0 frames 0-4, 200ms each, while
   * the search runs, icon1 while it is paused. It fades in over 300ms when it first shows; a pause or a restart after
   * that switches it at once. Nothing happens on a click.
   */
  drawSearchMarker(ctx) {
    const now = performance.now();
    if (!this.searchMarker()) { this.searchShownAt = 0; return; }
    this.searchShownAt ||= now;
    const P = this.W?.PartySearch, paused = this.game.partySearch.state === 2;
    const node = paused ? P?.icon1 : P?.icon0?.[Math.floor((now - this.searchShownAt) / 200) % 5];
    const img = node && this.assets.image(node);
    if (!img) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (now - this.searchShownAt) / 300);
    ctx.drawImage(img, UI_W - 35, this.buffTop);
    ctx.restore();
  }
  buffList() {
    const now = Date.now(), fp = this.game.familyPrivilege;
    // (no icon for Space Dash, the Explorer's or the Cygnus')
    // (and none whose stats a later buff's icon has all taken)
    // (an icon stays until a cancel takes it away, its time run out or not: the clock takes none)
    const list = this.game.buffs.filter((b) => b.iconFlags !== 0n && !(b.source === 5221006 && this.game.battleshipHp === 0) && b.source !== 1014 && b.source !== 10001015);
    // a family privilege in use: UIWindow.img/Family/RightIcon/<type>, timed like a buff (no source: nothing ends it)
    if (fp && fp.until > now) list.push({ source: 0, family: fp.type, until: fp.until, dur: fp.dur });
    return list;
  }
  get buffTop() { return this.boss ? 65 : 23; }
  drawBuffs(ctx) {
    const g = this.game, now = Date.now(), right = UI_W - 3 - (this.searchMarker() ? 32 : 0);
    this.drawSearchMarker(ctx);
    const list = this.buffList(), n = list.length;
    list.forEach((b, i) => {
      const node = b.family !== undefined ? this.W?.Family?.RightIcon?.[b.family] : b.source > 0 ? g.skills?.icon(b.source) : this.itemIcon(-b.source);
      if (b.source > 0 && !node) g.skills?.ensure(b.source);
      const img = node && this.assets.image(node);
      if (!img) { if (node) this.assets.preload([node]); return; }
      const x = right - 32 * (n - i), y = this.buffTop;
      // the Battleship's icon shows its HP (from COOLDOWN 5221999; full until the first), not time:
      // its most is (level - 120 + 2 x skill level) x 200
      const ship = b.source === 5221006;
      const shipMax = ship ? Math.max(1, ((g.stats?.level || 0) - 120 + 2 * (g.skills?.level(5221006) || 0)) * 200) : 0;
      // (an icon that the clock doesn't take, Energy Charge's, with no time of its own: its cover at 0, the darkest)
      const left = ship ? (g.battleshipHp ?? shipMax) : Math.max(0, b.until - now), total = ship ? shipMax : b.noClock && !b.dur ? 0 : Math.max(1, b.dur || left);
      // (a buff of 3s or less doesn't blink: it starts there, never crossing into its last 3s)
      const low = ship ? left <= Math.floor(total / 16) : (b.dur || 0) > 3000 && left <= 3000;
      ctx.save();
      // an icon is one 500ms frame fading from 210 to 64: shown still (at 210) until it runs low, then played over and
      // over, its shade with it
      ctx.globalAlpha = (low ? 210 - (146 * (now % 500)) / 500 : 210) / 255;
      // an item's buff: its raw icon centred on UIWindow.img/IconBase/0; a skill's icon is its own box
      const base = b.source < 0 && this.assets.image(this.W?.IconBase?.[0]);
      // (each centred in its slot, as the client places them)
      if (b.source < 0) {
        if (base) ctx.drawImage(base, x, y);
        ctx.drawImage(img, x + Math.trunc((32 - img.width) / 2), y + Math.trunc((32 - img.height) / 2));
      } else ctx.drawImage(img, x + Math.trunc((32 - img.width) / 2), y + Math.trunc((32 - img.height) / 2));
      // the time left on UIWindow.img/Skill/CoolTime, the quick slots' cover: 15 (clear) at the start down to 0 as it runs out
      const step = total ? Math.max(0, Math.min(15, Math.floor(left / (total / 16)))) : 0, cool = this.W?.Skill?.CoolTime?.[step], cim = cool && this.assets.image(cool);
      if (cim) ctx.drawImage(cim, x, y);
      ctx.restore();
      if (config.buffTimeLeft && !ship && total) overlayText(ctx, timeLeft(left), x + 16, y + 33, 'bottom');
    });
  }
  itemIcon(id) {
    this.icons ??= new Map();
    if (!this.icons.has(id)) { this.icons.set(id, null); itemIcon(this.assets, id, true).then((n) => this.icons.set(id, n)); }
    return this.icons.get(id);
  }
}

/**
 * An equip's own effect (its info/effect: the effect rings and a few others), from the art at `path`
 * (Effect/CharacterEff.img/<id>). With `animate` that art just plays on the character. Otherwise every `interval` ms
 * one of its animations, picked at random, appears and lives `delay` ms, fading out: at a random spot of the
 * left/top/right/bottom box drifting (dx..dx1, dy..dy1), or with `emission` thrown out from the middle - at a
 * (dx..dx1) radius on an angle that turns `theta` degrees each time (random without one), or from its `genPoint`s in
 * turn - moving (dy..dy1) further out. `follow` ones move with the character; `genOnMove` ones only come while it
 * moves; z < 0 is behind it. A ring's, a cap's or an accessory's hangs from the head, the rest from the feet.
 */
export class EquipEffect {
  constructor(id, e, art) {
    const n = (k, d) => (e[k] === undefined ? d : Number(e[k]) || 0);
    this.id = id; this.art = art;
    this.follow = !!n('follow', 0); this.emission = !!n('emission', 0); this.genOnMove = !!n('genOnMove', 0);
    this.noFlip = !!n('noFlip', 1); this.fixed = !!n('fixed', 0); this.z = n('z', 0);
    this.box = [n('left', -25), n('top', -25), n('right', 25), n('bottom', 25)];
    this.dx = n('dx', 0); this.dy = n('dy', this.follow ? 0 : -20); this.dx1 = n('dx1', this.dx); this.dy1 = n('dy1', this.dy);
    this.delay = n('delay', 1000) || 1000; this.interval = n('interval', 250) || 250; this.theta = n('theta', 0);
    this.genPoint = frames(e.genPoint);
    const cat = Math.floor(id / 10000);
    this.head = this.emission || [100, 101, 102, 103, 110, 111].includes(cat);
    this.anim = n('animate', 0) && frames(art).length ? new Anim(frames(art)[0]) : null;
    this.parts = []; this.t = 0; this.next = 0; this.angle = Math.floor(Math.random() * 360); this.gi = 0;
  }
  update(dt, at, right, moving) {
    const ms = dt * 1000;
    this.t += ms;
    if (this.anim) { this.anim.update(ms); return; }
    for (const p of this.parts) { p.age += ms; p.anim.update(ms); }
    this.parts = this.parts.filter((p) => p.age < this.delay);
    if (this.t < this.next) return;
    this.next += this.interval;
    if (this.genOnMove && !moving) return;
    const art = frames(this.art);
    if (!art.length) return;
    const rnd = (a, b) => (b > a ? a + Math.floor(Math.random() * (b - a)) : a);
    const ddx = rnd(this.dx, this.dx1), ddy = rnd(this.dy, this.dy1), g = this.genPoint.length ? this.genPoint[this.gi++ % this.genPoint.length] : null;
    let a;
    if (g) a = Math.atan2(g[1], g[0]);
    else if (this.theta) { a = this.angle; this.angle = (this.angle + 360 + this.theta) % 360; } else a = Math.floor(Math.random() * 360);
    if (!g) a *= Math.PI / 180;
    let x, y, mx, my;
    const [l, t, r, b] = this.box, flip = !this.noFlip && right;
    if (!this.emission) { x = l + rnd(0, r - l); y = t + rnd(0, b - t); mx = flip ? -ddx : ddx; my = ddy; }
    else { [x, y] = g || [ddx * Math.cos(a), ddx * Math.sin(a)]; y += 10; mx = ddy * Math.cos(a); my = ddy * Math.sin(a); }
    const anim = new Anim(art[Math.floor(Math.random() * art.length)]);
    this.parts.push({ anim, age: 0, x: this.follow ? x : at.x + x, y: this.follow ? y : at.y + y, mx, my, flip });
  }
  /** Behind the character (front false) or in front of it; `at` is where it hangs from, on screen. */
  draw(ctx, assets, at, right, front, camX = 0, camY = 0) {
    if ((this.z >= 0) !== front) return;
    const one = (node, x, y, flip, alpha) => {
      if (!node || alpha <= 0 || !assets.ready(node)) return;
      const o = node.origin || [0, 0];
      ctx.save(); ctx.globalAlpha = alpha; ctx.translate(Math.round(x), Math.round(y));
      if (flip) ctx.scale(-1, 1);
      assets.draw(ctx, node, -o[0], -o[1]); ctx.restore();
    };
    if (this.anim) { one(this.anim.node, at.x, at.y, right && !this.fixed, this.anim.alpha); return; }
    for (const p of this.parts) {
      const k = p.age / this.delay, x = (this.follow ? at.x : -camX) + p.x + p.mx * k, y = (this.follow ? at.y : -camY) + p.y + p.my * k;
      one(p.anim.node, x, y, p.flip, p.anim.alpha * (1 - k));
    }
  }
}

function drawAt(ctx, im, node, x, y, alpha) {
  const i = node && im(node);
  if (!i) return;
  const o = node.origin || [i.width / 2, i.height];
  ctx.save(); ctx.globalAlpha *= alpha ?? 1;
  ctx.drawImage(i, Math.round(x - o[0]), Math.round(y - o[1]));
  ctx.restore();
}
/** Every canvas under a node, however deep (the Aran combo counter's tiers, digits and frames). */
function deepCanvases(node) { return !node || typeof node !== 'object' ? [] : isCanvas(node) ? [node] : Object.values(node).flatMap(deepCanvases); }
function canvases(node) { return node ? frames(node).filter(isCanvas).concat(Object.values(node).filter(isCanvas)) : []; }
function deep(node, depth) {
  if (!node || typeof node !== 'object') return [];
  if (isCanvas(node)) return [node];
  return depth ? Object.entries(node).filter(([k]) => !k.startsWith('_')).flatMap(([, v]) => deep(v, depth - 1)) : [];
}

/**
 * A monster's HP bar, as the client draws it: a 52x10 box centred over its body, 30px above its top - black, white,
 * black - holding the HP (46px at full) in 3 rows of its colour over a row of dark red.
 */
function mobHpBar(ctx, e, cam, pct, color) {
  const b = e.hitBox(), x = snapPx((b.left + b.right) / 2 - cam.x) - 26, y = snapPx(b.top - cam.y) - 30;
  const w = Math.floor((Math.max(0, Math.min(100, pct)) * 46) / 100);
  ctx.fillStyle = '#000'; ctx.fillRect(x, y, 52, 10);
  ctx.fillStyle = '#fff'; ctx.fillRect(x + 1, y + 1, 50, 8);
  ctx.fillStyle = '#000'; ctx.fillRect(x + 2, y + 2, 48, 6);
  ctx.fillStyle = color; ctx.fillRect(x + 3, y + 3, w, 3);
  ctx.fillStyle = '#a00300'; ctx.fillRect(x + 3, y + 6, w, 1);
}
/**
 * Its name in a dark tag (1px cut corners) centred under its feet, 2px down, and joined on its left, 1px apart, its
 * level in the UI/Basic.img ShowLevel art: "Lv." (left), its digits and Bracket/right, 2px down. Set 2 for a monster 20
 * or more levels over you, set 1 for one 20 or more under you, set 0 otherwise; the name is in that set's colour
 * (12px Arial: white, ffff20, be3c03). No level for a boss, one with hideLevel, hideHP or hideName, or a 9xxxxxx
 * monster outside 94xxxxx and 96xxxxx.
 */
function mobNameTag(ctx, e, cam, info, fx) {
  const lv = Number(info.level) || 0, me = fx.game.stats?.level || 1;
  const set = lv >= me + 20 ? 2 : lv <= me - 20 ? 1 : 0;
  const id = Number(e.spawn?.id) || 0, series = Math.floor(id / 100000);
  const withLevel = !(Number(info.hideLevel) || Number(info.hideHP) || Number(info.hideName) || Number(info.boss)
    || (Math.floor(id / 1000000) === 9 && series !== 94 && series !== 96));
  const t = mobTagSprite(fx, e.name, withLevel ? lv : -1, set);
  if (!t) return;
  const x = snapPx(e.x - cam.x), y = snapPx(e.y - cam.y) + 2;
  ctx.drawImage(t.c, x - Math.floor((t.w + t.lw) / 2), y, t.w, t.h);   // the name's box centred on its feet
}
const MOB_TAG_COLORS = ['#ffffff', '#ffff20', '#be3c03'];
/** Each monster tag drawn once into a canvas of its own at the canvas's density, then copied, as a name tag is. */
const mobTags = new Map();
let mobTagMeasure = null;
function mobTagSprite(fx, name, level, set) {
  const S = PIXEL_SCALE, key = `${S}|${set}|${level}|${name}`;
  let t = mobTags.get(key);
  if (t) return t;
  const L = fx.B?.ShowLevel, nodes = level < 0 ? [] : [L?.[set]?.left, ...String(level).split('').map((d) => L?.[set]?.[d]), L?.Bracket?.right];
  const parts = nodes.map((n) => (n ? fx.assets.image(n) : null));
  if (parts.some((p) => !p)) return null;   // its art still loading
  mobTagMeasure ??= document.createElement('canvas').getContext('2d');
  mobTagMeasure.font = TAG_FONT;
  const nw = Math.ceil(mobTagMeasure.measureText(name).width);
  const lw = parts.length ? parts.reduce((w, p) => w + p.width, 0) + 1 : 0, w = lw + nw + 5, h = 16;
  const c = document.createElement('canvas');
  c.width = w * S; c.height = h * S;
  const o = c.getContext('2d');
  o.scale(S, S); o.imageSmoothingEnabled = false;
  o.fillStyle = 'rgba(0,0,0,0.667)';
  o.fillRect(lw + 1, 0, w - lw - 2, 1); o.fillRect(lw, 1, w - lw, h - 2); o.fillRect(lw + 1, h - 1, w - lw - 2, 1);
  let x = 0;
  for (const p of parts) { o.drawImage(p, x, 2); x += p.width; }
  o.font = TAG_FONT; o.fillStyle = MOB_TAG_COLORS[set];
  o.textAlign = 'left'; o.textBaseline = 'alphabetic';
  o.fillText(name, lw + 2, 13);
  t = { c, w, h, lw };
  if (mobTags.size >= 400) mobTags.delete(mobTags.keys().next().value);
  mobTags.set(key, t);
  return t;
}
