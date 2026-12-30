/**
 * How characters look: morphs and ghosts, faces and emotes, item, set, ring and equipment effects, name tags, hearts and chalkboards.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { nameTag, artTag } from '../render/nametags.js';
import { Anim } from '../world/anim.js';
import { CharacterLook, drawParts, lookCanvases, dropFrames } from './character.js';
import { itemInfo } from '../data/data.js';
import { EquipEffect } from '../combat/effects.js';
import { pad, frames } from '../data/assets.js';
import { sfx } from '../data/audio.js';
import { CHAT_COLOR } from '../ui/hud/statusbar.js';
import { allCanvases } from '../ui/kit/win.js';
import { drawGuildTag, drawTeamTag } from '../ui/social/social.js';
import { uiText } from '../ui/kit/wzui.js';
import { ownEmoteName } from './own-looks.js';
import { morphTemplate, morphTemplateNow, MorphView } from './morph.js';
import { snapPx } from '../render/view.js';
import { readSets, wornSet } from './seteff.js';
import { mapLook, dressed } from '../fields/mapdress.js';
import { PRELOAD_ACTIONS, MORPH, wrap, isPetPart, WEDDING_RINGS } from '../game/shared.js';
import { EMOTES, setExpression, drawnRight, Game, equippedIds } from '../game/game.js';

export class GameLooks {
  // ------------------------------------------------------------------ morphs
  /** A character's morph template (null when not morphed or not loaded). */
  morphTpl(ent = this.player) { return ent?.morph ? morphTemplateNow(ent.morph) : null; }
  /**
   * A morph comes or goes. An unknown morph changes nothing; a jump-only morph is refused in water and a fly-only one
   * out of it; morphing stands the character up. The Oak Barrel (1002) goes in after 240ms and out after 600ms, with
   * its skill's effect / affected art. Otherwise the change plays Transform (or TransformOnLadder - the client picks
   * them the other way round from their names) with the Transform sound (not for 1000 / 1001). `init` (spawning,
   * entering a map) plays nothing. A morph whose morphEffect is on shows item 5010999's character effect.
   */
  async setMorph(ent, id, init = false) {
    const local = ent === this.player;
    let tpl = null;
    if (id) {
      tpl = await morphTemplate(this.assets, id);
      if (!tpl) return;
      const water = !!this.map?.swimming(ent.x, ent.y);
      if ((tpl.type === 0 && water) || (tpl.type === 1 && !water)) return;
      if (local) this.leaveSeat(); else ent.chair = 0;
    }
    const prev = ent.morph || 0;
    if (prev === id && !ent.morphView?.dropped) return;
    const onRope = local ? !!this.player.ladder : ent.action === 'ladder' || ent.action === 'rope';
    const apply = async () => {
      ent.morph = id;
      ent.morphView = tpl ? new MorphView(tpl) : null;
      if (ent.morphView) await this.assets.preload(ent.morphView.frames());
      if (tpl?.morphEffect) { if (ent.fxBeforeMorph === undefined) ent.fxBeforeMorph = ent.itemFxId || 0; this.setItemEffect(ent, 5010999); }
      else if (ent.fxBeforeMorph !== undefined) { const own = ent.fxBeforeMorph; delete ent.fxBeforeMorph; this.setItemEffect(ent, own); }
    };
    if (id === 1002 || (prev === 1002 && !id)) {
      if (!onRope && !init) {
        this.playSkillEffect(5101007, ent, false, id ? 'effect' : 'affected');
        clearTimeout(ent.barrelTimer);
        ent.barrelTimer = setTimeout(apply, id ? 240 : 600);
        if (local) this.barrelUntil = performance.now() + (id ? 840 : 240);
        if (local && !id) sfx.play('Skill/5101007/Use2');   // coming out
        return;
      }
      await apply();
      if (!init) this.transformFx(ent, onRope, true);
      return;
    }
    await apply();
    if (!init) this.transformFx(ent, onRope, id !== 1000 && id !== 1001);
  }
  /**
   * Ghost (its buff's value: 1 the Ghost Candy's ghost, 2 the spaceship; 0 none): the body takes the ghost poses, and
   * only the hair, cap, eye accessory and earrings stay on; the set effect, item effects and hearts go, and a ghost (1)
   * wears item 5010999's effect. A change, but not on spawning, plays Transform as a morph's does.
   */
  setGhost(ent, v, init = false) {
    v = Number(v) || 0;
    const prev = ent.ghost || 0, local = ent === this.player;
    if (prev === v) return;
    ent.ghost = v;
    if (local && v) this.leaveSeat();   // becoming a ghost puts you off your seat, with nothing sent
    const look = local ? this.look : ent.look;
    if (look) look.ghost = v;
    if (v === 1) { if (ent.fxBeforeGhost === undefined) ent.fxBeforeGhost = ent.itemFxId || 0; this.setItemEffect(ent, 5010999); }
    else if (ent.fxBeforeGhost !== undefined) { const own = ent.fxBeforeGhost; delete ent.fxBeforeGhost; this.setItemEffect(ent, own); }
    if (!init) this.transformFx(ent, local ? !!this.player.ladder : ent.action === 'ladder' || ent.action === 'rope', true);
  }
  transformFx(ent, onRope, sound) {
    this.vfx?.play(onRope ? 'Transform' : 'TransformOnLadder', ent);
    if (sound) sfx.play('Game/Transform');
  }
  /**
   * A chalkboard over a character's head: ChatBalloon.img/adboard/0 stretched round the text (white, up to
   * four wrapped lines), its arrow pointing down at them. Remembers where it was drawn for double-clicks.
   */
  drawChalkboard(ctx, ent, sx, sy) {
    const A = this.chalkArt;
    if (!A) { if (!this.chalkLoading) { this.chalkLoading = true; this.assets.json('UI/ChatBalloon.img').then((cb) => { const a = cb?.adboard?.[0]; if (a) this.assets.preload(Object.values(a).filter((n) => n?._canvas)).then(() => { this.chalkArt = a; }); }); } return; }
    const im = (k) => this.assets.image(A[k]);
    ctx.save(); ctx.font = '12px Arial, sans-serif';
    const lines = wrap(ctx, ent.chalk, 150).slice(0, 4);
    const w = Math.max(70, Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width)))), h = lines.length * 15;
    const x = Math.round(sx - w / 2), y = Math.round(sy - 82 - h - 19);
    const put = (k, px, py, pw, ph) => { const i = im(k); if (i) { if (pw) ctx.drawImage(i, px, py, pw, ph); else ctx.drawImage(i, px, py); } };
    put('c', x, y, w, h);
    put('n', x, y - 19, w, 19); put('s', x, y + h, w, 19); put('w', x - 18, y, 18, h); put('e', x + w, y, 18, h);
    put('nw', x - 18, y - 19); put('ne', x + w, y - 19); put('sw', x - 18, y + h); put('se', x + w, y + h);
    put('arrow', Math.round(sx - 7), y + h + 10);
    lines.forEach((l, i) => uiText(ctx, l, sx, y + i * 15, { color: '#fff', size: 12, align: 'center' }));
    ctx.restore();
    ent.chalkRect = { x: x - 18 + this.cam.x, y: y - 19 + this.cam.y, w: w + 36, h: h + 38 };
  }

  /** A face expression from its key (F1-F7 = 1 hit .. 7 stunned): shown here and sent to the map. */
  emote(n) {
    if (!EMOTES[n - 1] && !ownEmoteName(n)) return;   // a ghost can make faces too
    if (this.player.morph) return;   // no faces while morphed
    const now = performance.now();
    if (now - (this.lastEmote || 0) < 2000) return;   // one every 2s
    this.lastEmote = now;
    setExpression(this.player, n);
    this.emotionEffect(this.player, n);
    this.net?.faceExpression(n);
  }
  /** A facial expression item (516xxxx) from its key or a double-click: expression 8 + the last two digits of its id. */
  useFaceItem(id) { if (this.itemCount(id) > 0) this.emote((id % 100) + 8); }
  /** Etc/EmotionEffect.img/<expression>: art some expressions show beside the face. */
  async emotionEffect(ent, n) {
    const node = (this.emotionFx ??= await this.assets.json('Etc/EmotionEffect.img'))?.[EMOTES[n - 1]];
    if (frames(node).length) this.pushEffect(node, ent, 1, false, null, false, true);
  }

  /**
   * An Effect item (501xxxx, or 429xxxx in Etc) from its key or a double-click turns its effect on, or off when it is
   * the one already on; nothing within 2s of turning one on.
   */
  useItemEffect(id) {
    if (!this.itemCount(id)) return;
    if (this.player.morph) { this.transformRefusal(); return; }
    const now = performance.now();
    if (now - (this.itemEffectT || 0) < 2000) return;
    if (this.player.itemFxId === id) id = 0; else this.itemEffectT = now;
    this.setItemEffect(this.player, id);
    this.net?.useItemEffect(id);
  }
  /**
   * The effect an Effect item puts on a character, from the item's effect node: one animation (default, or the one
   * named after the character's action when it has `action`), up to five trailing ones (`follow`), or fading copies
   * of the character (`spectrum`).
   */
  /** A consumable's effect (Effect/ItemEff.img/<item>) loops on them until another (or 0) comes; not while morphed. */
  async setConsumeEffect(ent, id) {
    ent.consumeFxId = id;
    if (!id) return;
    const node = (await this.assets.json('Effect/ItemEff.img'))?.[id], fx = Game.fxNode(node);
    if (!fx || ent.consumeFxId !== id) return;
    const anim = new Anim(fx, true);
    await this.assets.preload(anim.frames);
    const here = () => ent === this.player || this.others.get(ent.id) === ent;
    this.fx.push({ anim, follow: ent, keep: () => ent.consumeFxId === id && here() && !ent.morph && !ent.ghost });
  }
  /**
   * Heart-Shaped Chocolates (5110000): n % 10 small hearts (ItemEff.img/5110000/0) and n / 10 big ones (/1) over their
   * head, the small ones in rows of five 10px apart, the big ones above them 15px apart, each circling its place 5px
   * out from a random start, once every 2 seconds. Not while morphed. (The client's anchor point isn't read: 65px
   * over the feet here.)
   */
  async setHearts(ent, n) {
    ent.hearts = null;
    if (!n) return;
    const node = (await this.assets.json('Effect/ItemEff.img'))?.[5110000];
    if (!node?.[0] || !node?.[1]) return;
    await this.assets.preload([node[0], node[1]]);
    const small = n % 10, big = Math.floor(n / 10), list = [];
    for (let i = 0; i < small + big; i++) {
      let x, y;
      if (i < small) {
        x = small % 10 < 6 ? ((i % 5) * 2 - small + 1) * 5 : i % 10 > 4 ? ((i % 5) * 2 - (small % 5) + 1) * 5 : ((i % 5) - 2) * 10;
        y = (-2 - Math.floor(i / 5)) * 10;
      } else {
        x = ((i - small) % 5) * 15 + (big % 5) * -7 + 7;
        y = Math.floor((small - 1) / 5) * -10 + Math.floor((i - small) / 5) * -15 - 35;
      }
      list.push({ node: i < small ? node[0] : node[1], x, y, a: Math.random() * Math.PI * 2 });
    }
    ent.hearts = list;
  }
  drawHearts(ctx, cam, ent, dt) {
    if (!ent.hearts || ent.morph || ent.ghost) return;
    for (const h of ent.hearts) {
      h.a += (dt || 0) * Math.PI;   // once round every 2000ms
      const img = this.assets.image(h.node);
      if (!img) continue;
      const o = h.node.origin || [0, 0], x = ent.x + h.x + Math.cos(h.a) * 5, y = ent.y - 65 + h.y + Math.sin(h.a) * 5;
      ctx.drawImage(img, snapPx(x - o[0] - cam.x), snapPx(y - o[1] - cam.y));
    }
  }
  async setItemEffect(ent, id) {
    ent.itemFxId = id; ent.itemFx = null;
    if (!id) return;
    const img = await this.assets.json(Math.floor(id / 10000) === 429 ? 'Item/Etc/0429.img' : 'Item/Cash/0501.img');
    const node = img?.[pad(id, 8)]?.effect;
    if (node && ent.itemFxId === id) ent.itemFx = { node, layers: null, action: null };
  }
  itemFxLayers(e, action) {
    const layer = (n) => {
      const anim = new Anim(n);
      this.assets.preload(anim.frames);
      return { anim, z: Number(n.z) || 0, head: Number(n.pos) === 1 || Number(e.follow) === 1, fixed: !!Number(n.fixed), loose: Number(n.loose) || 0 };
    };
    if (Number(e.follow)) {
      const out = [];
      for (let i = 0; i < 5 && frames(e[i]).length; i++) out.push(layer(e[i]));
      return out;
    }
    let n = Number(e.action) ? e[action] : null;
    if (!frames(n).length) n = e.default;
    if (!frames(n).length && frames(e).length) n = e;
    return frames(n).length ? [layer(n)] : [];
  }
  stepItemFx(ent, dt) {
    const fx = ent.itemFx;
    if (!fx) return;
    if (!fx.layers || (Number(fx.node.action) && fx.action !== ent.action)) { fx.action = ent.action; fx.layers = this.itemFxLayers(fx.node, ent.action); }
    for (const l of fx.layers) l.anim.update(dt * 1000);
  }
  /**
   * The set `ent` wears (Effect/SetEff.img, see seteff.js), worked out again whenever what shows on it changes: the
   * set's effect and backgrnd loop on it. The art is found by the set's place in the file.
   */
  stepSetFx(ent, dt) {
    if (!this.setEffImg) {
      this.setEffLoading ??= this.assets.json('Effect/SetEff.img').then((img) => { this.setEffSets = readSets(img); this.setEffImg = img || {}; });
      return;
    }
    const now = performance.now();
    if (ent.setFx && now < ent.setFx.checkAt) { for (const l of ent.setFx.layers) l.anim.update(dt * 1000); return; }
    const look = ent === this.player ? this.localLookSlots() : ent.lookData;
    if (!look) return;
    const key = JSON.stringify([look.equips, look.hair, look.cashWeapon, look.pets]);
    if (ent.setFx) ent.setFx.checkAt = now + 250;
    if (ent.setFx?.key !== key) {
      const index = wornSet(this.setEffSets, { ...look.equips, 0: look.hair }, look.cashWeapon, look.pets), layers = [];
      for (const branch of ['effect', 'backgrnd']) {
        const n = index >= 0 ? this.setEffImg[index]?.[branch] : null;
        if (!frames(n).length) continue;
        const anim = new Anim(n, true);
        this.assets.preload(anim.frames);
        layers.push({ anim, z: Number(n.z) || 0, fixed: !!Number(n.fixed) });
      }
      ent.setFx = { key, layers, checkAt: now + 250 };
    }
    for (const l of ent.setFx.layers) l.anim.update(dt * 1000);
  }
  /** What shows in each of your look slots (a cash cover over what it covers; pets' parts left out), your hair and pets. */
  localLookSlots() {
    const eq = this.inventory?.equipped, s = this.stats;
    if (!eq || !s) return null;
    const equips = {};
    for (const [k, it] of Object.entries(eq)) { const n = -Number(k); if (n > 0 && n < 100 && !isPetPart(n)) equips[n] ??= it.id; }
    for (const [k, it] of Object.entries(eq)) { const n = -Number(k) - 100; if (n > 0 && n !== 11 && !isPetPart(n)) equips[n] = it.id; }
    const pets = [0, 1, 2].map((i) => this.petsOf(this.player.id)?.[i]?.id || 0);
    return { equips, hair: s.hair, cashWeapon: eq[-111]?.id || 0, pets };
  }
  /** The set effect's layers behind `ent` (z < 0) or in front, from its feet (raised with it on a mount), mirrored with it unless fixed. */
  drawSetFx(ctx, cam, ent, front, dx = 0, dy = 0) {
    const layers = ent.setFx?.layers;
    if (!layers?.length || ent.ghost) return;   // a ghost shows no set effect
    const right = drawnRight(ent), look = ent === this.player ? this.look : ent.look;
    const [rx, ry] = look ? this.mountRaise(ent, look) : [0, 0];   // on a mount it rides up with you
    for (const l of layers) {
      if ((l.z >= 0) !== front) continue;
      this.drawFxNode(ctx, cam, l.anim.node, ent.x + dx + (ent.facingRight ? -rx : rx), ent.y + dy + ry, right && !l.fixed, l.anim.alpha);
    }
  }
  /**
   * A character's item effect behind it (z < 0, and the spectrum's copies) or in front. pos 1 (and the trailing
   * ones) hang from the head (the brow), the rest from the feet; a `loose` one lags behind by its loose %.
   */
  drawItemFx(ctx, cam, ent, parts, front, dx = 0, dy = 0) {
    const fx = ent.itemFx;
    if (!fx?.layers) return;
    const right = drawnRight(ent);
    const now = performance.now(), e = fx.node, dir = right ? -1 : 1, brow = parts.brow || [0, -55];
    if (!front && Number(e.spectrum)) {
      const life = Number(e.delay) || 1000, a = (e.alpha ?? 128) / 255;
      if (now - (fx.ghostT || 0) >= (Number(e.interval) || 100)) { fx.ghostT = now; (fx.ghosts ??= []).push({ parts, x: ent.x + dx, y: ent.y + dy, right, t: now }); }
      fx.ghosts = (fx.ghosts || []).filter((g) => now - g.t < life);
      for (const g of fx.ghosts) drawParts(ctx, this.assets, g.parts, g.x - cam.x, g.y - cam.y, g.right, a * (1 - (now - g.t) / life));
    }
    for (const l of fx.layers) {
      if ((l.z >= 0) !== front) continue;
      let x = ent.x + dx + (l.head ? brow[0] * dir : 0), y = ent.y + dy + (l.head ? brow[1] : 0);
      if (l.loose) {
        if (l.x === undefined || Math.hypot(x - l.x, y - l.y) > 600) { l.x = x; l.y = y; }
        const k = 1 - (l.loose / 100) ** (Math.min(100, now - (l.t || now)) / 16);
        l.t = now; l.x += (x - l.x) * k; l.y += (y - l.y) * k;
        x = l.x; y = l.y;
      }
      const node = l.anim.node;
      if (!node || !this.assets.ready(node)) continue;
      const o = node.origin || [0, 0];
      ctx.save();
      ctx.globalAlpha = l.anim.alpha;
      ctx.translate(snapPx(x - cam.x), snapPx(y - cam.y));
      if (right && !l.fixed) ctx.scale(-1, 1);
      this.assets.draw(ctx, node, -o[0], -o[1]);
      ctx.restore();
    }
  }
  /** Your avatar look as the server sends others': what shows in each slot, what's hidden under cash, the cash weapon, your pets. */
  myLookData() {
    const s = this.stats || {}, eq = this.inventory?.equipped || {}, equips = {}, masked = {};
    for (const [k, it] of Object.entries(eq)) {
      const n = -Number(k);
      if (n > 0 && n < 100) { if (eq[-(n + 100)]) masked[n] = it.id; else equips[n] ??= it.id; }
      else if (n > 100 && n !== 111) { equips[n - 100] = it.id; }
    }
    return { gender: s.gender ?? 0, skin: s.skin ?? 0, face: s.face, hair: s.hair, mega: false, equips, masked, cashWeapon: eq[-111]?.id || 0,
      pets: this.petsOf(this.player.id).map((p) => p?.id || 0) };
  }

  /** The look the map you are on puts on you, or null (fields/mapdress.js). */
  ownMapLook() {
    if (!this.map?.data?.user) return null;
    const s = this.stats || {};
    return mapLook(this.map, { job: s.job, gender: s.gender, team: this.player?.team, self: true, count: (id) => this.itemCount(id) });
  }

  async rebuildLook() {
    const s = this.stats, seq = this.ownLookSeq = (this.ownLookSeq || 0) + 1;
    const look = new CharacterLook(this.assets, { skin: s.skin, face: s.face, hair: s.hair, gender: s.gender, equips: this.forcedEquips || dressed(equippedIds(this.inventory.equipped), this.mapDress = this.ownMapLook()) });
    await look.load();
    await this.assets.preload(lookCanvases(look, PRELOAD_ACTIONS));
    if (seq !== this.ownLookSeq) return;   // changed again while this one loaded
    const old = this.look;
    this.look = look;
    if (old && old !== look) dropFrames(old);   // (the frame you are drawn from now stays until the new look's is up)
    this.assets.preload(lookCanvases(look, look.actionList()), null, 1); // skill animations, in the background
  }
  /**
   * The rings you wear, as others see them: a couple (1112001-1112099) or friendship ring (1112800-1112802,
   * 1112810-1112812) by its serial and its partner ring's, a wedding ring by the spouse's id.
   */
  ownRings() {
    const eq = this.inventory?.equipped || {}, r = this.rings || {};
    const worn = (test) => [-112, -113, -115, -116, -12, -13, -15, -16].map((s) => eq[s]).find((it) => it && test(it.id));
    const pair = (it, list) => { const x = it && list?.find((p) => p.ring === it.cashId); return x ? { ring: x.ring, partner: x.partnerRing, item: it.id } : null; };
    const wed = worn((id) => WEDDING_RINGS.includes(id)), m = r.marriage;
    return {
      couple: pair(worn((id) => Math.floor(id / 100) === 11120 && id !== 1112000), r.couple),
      friend: pair(worn((id) => Math.floor(id / 100) === 11128 && id % 10 < 3), r.friend),
      marriage: wed && m ? { id: this.player.id, partner: m.husbandId === this.player.id ? m.wifeId : m.husbandId, item: wed.id } : null,
    };
  }
  /**
   * Ring effects: two characters on the map wearing the halves of a couple, friendship or wedding ring each show
   * Effect/ItemEff.img/<ring>/0 while within 700 x 500px of each other, and /1 plays between them (20px over the
   * middle of their feet) while within 100 x 100. Two on a chair for two (chairPairs) show the chair's the same way.
   */
  updateRingFx(dt) {
    const fx = (this.ringFx ??= new Map()), seen = new Set();
    if (!this.itemEff) { this.itemEff = this.assets.json('Effect/ItemEff.img').then((j) => { this.itemEff = j || null; }); return; }
    if (this.itemEff instanceof Promise) return;
    this.player.rings = this.ownRings();
    const ents = [this.player, ...this.others.values()];
    const anim = (n) => { const a = n && frames(n).length ? new Anim(n) : null; if (a) this.assets.preload(a.frames); return a; };
    for (const kind of ['couple', 'friend', 'marriage']) {
      // only those wearing a ring of this kind can make a pair: a crowd wearing none is one look each, not every pair
      const worn = ents.filter((e) => e.rings?.[kind]);
      for (let i = 0; i < worn.length; i++) {
        for (let j = i + 1; j < worn.length; j++) {
          const a = worn[i], b = worn[j], ra = a.rings[kind], rb = b.rings[kind];
          const paired = kind === 'marriage' ? (ra.partner && ra.partner === b.id) || (rb.partner && rb.partner === a.id)
            : (ra.ring && ra.partner === rb.ring) || (rb.ring && rb.partner === ra.ring);
          const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
          if (!paired || dx >= 700 || dy >= 500) continue;
          const key = `${kind}:${a.id}:${b.id}`, node = this.itemEff?.[ra.item || rb.item];
          if (!node) continue;
          seen.add(key);
          let p = fx.get(key);
          if (!p) fx.set(key, (p = { a, b, on: [anim(node[0]), anim(node[0])], mid: null }));
          const close = dx < 100 && dy < 100;
          if (close && !p.mid) p.mid = anim(node[1]);
          else if (!close) p.mid = null;
          for (const x of [...p.on, p.mid]) x?.update(dt * 1000);
        }
      }
    }
    for (const { a, b, item } of this.chairPairs(ents)) {
      const key = `chair:${a.id}:${b.id}:${item}`, node = this.itemEff?.[item];
      if (!node) continue;
      seen.add(key);
      let p = fx.get(key);
      if (!p) fx.set(key, (p = { a, b, on: [anim(node[0]), anim(node[0])], mid: anim(node[1]) }));
      for (const x of [...p.on, p.mid]) x?.update(dt * 1000);
    }
    for (const k of fx.keys()) if (!seen.has(k)) fx.delete(k);
  }
  /**
   * Two people on the same chair for two (3012xxx: the Amorian Loveseat and the like): as far apart as the chair says
   * (its distanceX and distanceY, give or take maxDiff) and turned as it says (`direction`: 21 is the left one facing
   * right and the right one facing left), neither morphed nor a ghost. Nobody is in two pairs: [{ a, b, item }].
   */
  chairPairs(ents) {
    const out = [], on = [], taken = new Set();
    for (const e of ents) {
      const item = e === this.player ? e.seat?.item : e.action === 'sit' && e.chair;
      if (item && Math.floor(item / 1000) === 3012 && !e.ghost && !(e === this.player ? this.morphed() : e.morph)) on.push({ e, item });
    }
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      const { e: a, item } = on[i], b = on[j].e, rule = on[j].item === item && this.chairRules?.get(item);
      if (!rule || taken.has(a) || taken.has(b)) continue;
      const off = (d, want) => Math.abs(Math.abs(d) - want) > rule.maxDiff;
      if (off(a.x - b.x, rule.x) || off(a.y - b.y, rule.y)) continue;
      const [l, r] = a.x < b.x ? [a, b] : [b, a], lr = !!l.facingRight, rr = !!r.facingRight;
      const turned = { 0: true, 3: lr === rr, 11: !lr && !rr, 12: !lr && rr, 21: lr && !rr, 22: lr && rr }[rule.direction];
      if (!turned) continue;
      taken.add(a); taken.add(b);
      out.push({ a, b, item });
    }
    return out;
  }
  /** One character's ring effects (/0, at its feet, in front of it), or with no character the ones between two. */
  drawRingFx(ctx, cam, ent = null) {
    const draw = (a, x, y, flip) => {
      const node = a?.node;
      if (!node || !this.assets.ready(node)) return;
      const o = node.origin || [0, 0];
      ctx.save();
      ctx.globalAlpha = a.alpha;
      ctx.translate(snapPx(x - cam.x), snapPx(y - cam.y));
      if (flip) ctx.scale(-1, 1);
      this.assets.draw(ctx, node, -o[0], -o[1]);
      ctx.restore();
    };
    for (const p of this.ringFx?.values() || []) {
      if (!ent) draw(p.mid, (p.a.x + p.b.x) / 2, (p.a.y + p.b.y) / 2 - 20, false);
      else if (p.a === ent || p.b === ent) draw(p.on[p.a === ent ? 0 : 1], ent.x, ent.y, ent.facingRight);
    }
  }
  /** UI/NameTag.img (label rings, pet labels, medals), or null while it loads. */
  nameTagArt() {
    this.nameTags ??= this.assets.json('UI/NameTag.img').then(async (n) => { this.nameTags = n || {}; if (n?.pet) await this.assets.preload(allCanvases(n.pet)); return n; });
    return this.nameTags instanceof Promise ? null : this.nameTags;
  }
  /** A label ring's name tag for a look wearing one (White Label, or UI/NameTag.img/<n>); its height, 0 for the plain tag. */
  drawLabelTag(ctx, look, text, x, y) {
    if (look?.nameTag === 1) return nameTag(ctx, text, x, y, '#000', { white: true }).h;
    if (!look?.nameTag) return 0;
    return Math.max(0, artTag(ctx, this.assets, this.nameTagArt()?.[look.nameTag], text, x, y));
  }
  /** A character's tags from y down, 1px apart: name, guild, medal. */
  drawCharTags(ctx, ent, look, local, x, y) {
    y += (this.drawLabelTag(ctx, look, ent.name, x, y) || nameTag(ctx, ent.name, x, y).h) + 1;
    const guild = local ? this.guild?.name : ent.guild, team = this.carnivalTag(ent, local);
    if (team !== null) y += drawTeamTag(ctx, this, team, x, y) + 1;   // a Monster Carnival team takes the guild line's place
    else if (guild) y += drawGuildTag(ctx, this, guild, local ? this.guild.emblem : ent.emblem, x, y) + 1;
    const name = look?.medal ? (this.windows.itemName(look.medal) || '').replace("'s Medal", '') : '', art = name && this.nameTagArt();
    if (art && artTag(ctx, this.assets, art.medal?.[look.medalTag], name, x, y) < 0) nameTag(ctx, name, x, y);
  }
  /** A character's equip effects (EquipEffect), kept in step with what its look wears. */
  stepEquipFx(ent, look, dt) {
    const want = look?.equipFx || [];
    if (!want.length && !ent.equipFx?.length) return;
    if (!this.charEff) { this.charEff = this.assets.json('Effect/CharacterEff.img').then((j) => { this.charEff = j || null; }); return; }
    if (this.charEff instanceof Promise) return;
    if (want.length !== ent.equipFx?.length || want.some((w, i) => w.id !== ent.equipFx[i].id)) {
      ent.equipFx = want.map((w) => ent.equipFx?.find((f) => f.id === w.id)
        || new EquipEffect(w.id, w.effect, String(w.effect.path).split('/').slice(2).reduce((n, k) => n?.[k], this.charEff)));
    }
    const moving = ent.equipFxX !== undefined && Math.abs(ent.x - ent.equipFxX) > 0.5;
    ent.equipFxX = ent.x;
    const right = drawnRight(ent);
    for (const f of ent.equipFx) f.update(dt, f.head ? ent.browAt || { x: ent.x, y: ent.y - 55 } : ent, right, moving);
  }
  drawEquipFx(ctx, cam, ent, parts, front, dx = 0, dy = 0) {
    const brow = parts.brow || [0, -55], x = ent.x + dx, y = ent.y + dy, right = drawnRight(ent);
    ent.browAt = { x: x + brow[0] * (right ? -1 : 1), y: y + brow[1] };
    for (const f of ent.equipFx || []) {
      const at = f.head ? ent.browAt : { x, y };
      f.draw(ctx, this.assets, { x: at.x - cam.x, y: at.y - cam.y }, right, front, cam.x, cam.y);
    }
  }
  /**
   * End an item's buff early (right-click its icon). Like the other requests it waits for an answer pending (200ms
   * apart, alive), but takes no lock. While transformed, a morph potion (221) marked noCancelMouse refuses.
   */
  async cancelItemEffect(itemId) {
    if (!this.canExclusive(200)) return;
    if (Math.floor(itemId / 10000) === 221 && this.morphed() && Number((await itemInfo(this.assets, itemId))?.noCancelMouse)) {
      this.hud.message('You may not cancel the transformation.', CHAT_COLOR.error);
      return;
    }
    this.net?.cancelItemEffect(itemId);
  }
  /** Transformed: a buff with the Morph stat is on. */
  morphed() {
    const now = Date.now();
    return (this.buffs || []).some((b) => b.until > now && (BigInt.asUintN(64, BigInt(b.m2 ?? 0)) & MORPH) !== 0n);
  }

  /**
   * The avatar's head vector, where an effect with pos 1 hangs (the QuestAlert bulb): the brow of the current
   * action's first frame, mirrored with the facing; on a mount it rides up with the rider - plus the riding
   * frame's navel less the plain frame's.
   */
  headAnchor(ent = this.player, look = this.look) {
    const action = ent.action || look.standAction(), base = look.compose(action, 0);
    const [rx, ry] = this.mountRaise(ent, look), bx = (base.brow?.[0] || 0) + rx, by = (base.brow?.[1] || 0) + ry;
    return { x: ent.x + (ent.facingRight ? -bx : bx), y: ent.y + by };
  }
  /** A morph you can't sit or stand up in: one that hides you, or isn't a superman one. */
  morphBlocks() { const mt = this.morphTpl(); return !!mt && (!!Number(mt.hide) || !mt.superman); }
  /** Morph/<id>.img/info: speed (80-140), jump (up to 123), superman and hide; null until loaded. */
  morphInfo(id) {
    this.morphInfos ??= new Map();
    if (!this.morphInfos.has(id)) {
      this.morphInfos.set(id, null);
      this.assets.json(`Morph/${pad(id, 4)}.img`).then((m) => {
        const i = m?.info || {}, num = (v, d) => (v === undefined ? d : Number(v) || 0);
        this.morphInfos.set(id, { speed: Math.max(80, Math.min(140, num(i.speed, 100))), jump: Math.min(123, num(i.jump, 100)), superman: !!Number(i.superman), hide: !!Number(i.hide) });
      });
    }
    return this.morphInfos.get(id);
  }
  /** How tall your character's current frame is (from the feet to the top of its highest part). */
  avatarHeight() {
    const p = this.player, parts = this.look.compose(p.action, p.frame) || [];
    return -Math.min(0, ...parts.map((q) => q.y));
  }
}
