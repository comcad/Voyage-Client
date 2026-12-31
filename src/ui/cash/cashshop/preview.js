/**
 * The Cash Shop's preview: trying items, faces, rings and effects on your character, walking it about, and your pet.
 *
 * These are CashShopWin's own methods, kept in a class of their own by subject: cashshop.js copies them onto
 * CashShopWin, so `this` in them is the Cash Shop window.
 */
import { forPet, invType, itemInfo } from '../../../data/data.js';
import { CharacterLook, drawParts, lookCanvases } from '../../../characters/character.js';
import { isHitNumbers } from '../../../combat/hit-numbers.js';
import { couponGives, isOwnCoupon, ownEmoteName } from '../../../characters/own-looks.js';
import { pad } from '../../../data/assets.js';
import { PHYS } from '../../../world/physics.js';
import { ACTION } from '../../../input/keymap.js';
import { nameTag } from '../../../render/nametags.js';
import { EMOTES, setExpression, stepExpression } from '../../../game/game.js';
import { uiText } from '../../kit/wzui.js';
import { allCanvases } from '../../kit/win.js';
import { UI_W } from '../../../render/view.js';
import { PV_MAP, isPetAcc, maskId } from './shared.js';
import { figure } from '../../kit/lookplaces.js';

const PREVIEW = { x: 24, y: 40, w: 212, h: 165 };

export class CsPreview {

  // ---------------------------------------------------------------- preview
  /** Put the preview back in your own clothes (null), take everything off ([]), or wear a list of items. */
  async dress(equips) {
    const base = this.g.look;
    if (!base) return;
    this.tried.clear();
    this.pvPet = null; this.pvFx = null; this.pvNums = null; this.av.expr = null; this.pvRings = [0, 0]; this.pvStyle = null;   // both put the pet, effect, face and rings away too
    this.worn = equips === null ? [...base.equipIds] : equips;
    this.pkgPreview = false;
    if (this.btBuyAvatar) this.btBuyAvatar.enabled = true;
    await this.redress();
  }
  async redress() {
    const base = this.g.look, seq = (this.dressSeq = (this.dressSeq || 0) + 1);
    const equips = [...this.worn, ...(this.pvRings || []).filter(Boolean)];
    const look = new CharacterLook(this.mgr.assets, { skin: base.skin, face: base.faceId, hair: base.hairId, ...this.pvStyle, equips, gender: this.stats.gender ?? 0 });
    await look.load();
    await this.mgr.assets.preload(lookCanvases(look, [look.standAction(), look.walkAction(), 'jump', 'ladder', ...look.actionList().filter((x) => /^(swing|stab|shoot)/.test(x))]));
    if (seq === this.dressSeq) this.preview = look;
  }
  /** Try an item on (double-click its icon): an equip goes on, or comes off again; a package puts on its equips. */
  async tryOn(c) {
    if (!c || !this.worn) return;
    const kind = Math.floor(c.ItemId / 10000);
    if (kind === 500) { this.togglePet(c.ItemId); return; }
    if (kind === 516) { this.tryFace(c.ItemId); return; }
    if (kind === 501) { this.tryEffect(c.ItemId); return; }
    if (isHitNumbers(c.ItemId)) { this.tryNumbers(c.ItemId); return; }
    if (isOwnCoupon(c.ItemId)) { await this.tryStyle(c.ItemId); return; }
    if (kind === 111) { this.tryRing(c.ItemId); return; }
    if (kind >= 180 && kind <= 183 && !isPetAcc(c.ItemId)) return;   // of the pet equipment only the accessories go on
    const pkg = this.isPackage(c), g = this.stats.gender ?? 0;
    const forMe = (id) => { const d = Math.floor(id / 1000) % 10; return d > 1 || d === g; };
    const ids = pkg ? this.contents(c).map((x) => x.ItemId).filter((id) => invType(id) === 1 && forMe(id)) : [c.ItemId];
    if (!ids.length || ids.some((id) => invType(id) !== 1)) return;
    for (const id of ids) if (isPetAcc(id)) this.loadPetAcc(id);
    if (!pkg && this.tried.has(c.ItemId)) {   // worn already: take it off, back to what you had there
      this.tried.delete(c.ItemId);
      const cat = Math.floor(c.ItemId / 10000);
      this.worn = this.worn.filter((id) => id !== c.ItemId);
      const own = this.g.look.equipIds.find((id) => Math.floor(id / 10000) === cat);
      if (own) this.worn.push(own);
    } else {
      for (const id of ids) {
        const cat = Math.floor(id / 10000);
        const clash = (x) => { const k = Math.floor(x / 10000); return k === cat || (cat === 105 && (k === 104 || k === 106)) || ((cat === 104 || cat === 106) && k === 105); };
        for (const x of this.worn.filter(clash)) this.tried.delete(x);
        this.worn = [...this.worn.filter((x) => !clash(x)), id];
        if (!pkg) this.tried.set(id, c);
      }
    }
    this.pkgPreview = pkg;
    if (this.btBuyAvatar) this.btBuyAvatar.enabled = !pkg;
    await this.redress();
  }
  /**
   * With the preview on, the arrow keys and the jump key move the character about its little map: walk along the
   * floor, jump, and climb the ladder (up / down on it, a jump with a direction leaves it).
   */
  moveAvatar() {
    const now = performance.now(), dt = Math.min(0.05, (now - (this.avAt || now)) / 1000), a = this.av, M = PV_MAP, look = this.preview;
    this.avAt = now;
    const g = this.g, inp = g.input, on = this.previewOn && !this.mgr.modal;
    const is = (k) => on && !!inp?.is(k);
    const dir = (is('right') ? 1 : 0) - (is('left') ? 1 : 0);
    const jump = on && (g.keysFor?.(5, ACTION.JUMP) || []).some((c) => inp?.is(c));
    const jumpHit = jump && !this.avJump;
    this.avJump = jump;
    // the attack key swings the weapon's basic attack (a shooting pose for ranged weapons), standing still
    const attack = on && (g.keysFor?.(5, ACTION.ATTACK) || []).some((c) => inp?.is(c));
    if (attack && !this.avAttack && a.ground && !a.ladder && !a.attack) { a.attack = look.shootAction?.() || look.attackAction(); a.vx = 0; }
    this.avAttack = attack;
    let moving = false;
    if (a.ladder) {
      const v = (is('down') ? 1 : 0) - (is('up') ? 1 : 0);
      if (jumpHit && dir) { a.ladder = false; a.vx = dir * PHYS.walk; a.vy = -PHYS.jump / 2; a.right = dir > 0; }
      else {
        a.y = Math.max(M.ladderTop, a.y + v * PHYS.climb * dt);
        moving = v !== 0;
        if (a.y >= M.ground) { a.y = M.ground; a.ladder = false; a.ground = true; }
      }
    } else {
      const nearLadder = Math.abs(a.x - M.ladderX) <= 12 && a.y >= M.ladderTop && a.y <= M.ground;
      if (is('up') && nearLadder && !a.attack) {
        a.ladder = true; a.ground = false; a.x = M.ladderX; a.vx = a.vy = 0; a.y = Math.min(a.y, M.ladderBottom);
      } else if (a.ground && a.attack) a.vx = 0;
      else if (a.ground) {
        a.vx = dir * PHYS.walk;
        if (dir) a.right = dir > 0;
        if (jumpHit) { a.vy = -PHYS.jump; a.ground = false; }
      } else {
        a.vy = Math.min(PHYS.maxFall, a.vy + PHYS.gravity * dt);
        a.y += a.vy * dt;
        if (a.y >= M.ground) { a.y = M.ground; a.vy = 0; a.ground = true; }
      }
      a.x = Math.max(M.left, Math.min(M.right, a.x + a.vx * dt));
    }
    const action = a.attack || (a.ladder ? 'ladder' : !a.ground ? 'jump' : a.vx ? look.walkAction() : look.standAction());
    if (action !== a.action) { a.action = action; a.frame = 0; a.t = 0; }
    if (a.ladder && !moving) return;
    a.t += dt * 1000;
    const n = Math.max(1, look.frameCount(action));
    while (a.t >= look.delay(action, a.frame)) {
      a.t -= look.delay(action, a.frame);
      if (a.attack && a.frame + 1 >= n) { a.attack = null; break; }   // the swing plays once
      a.frame = (a.frame + 1) % n;
    }
  }
  /** A coupon for hair, a face or a skin made in the editor: put on, and off again the next time. */
  async tryStyle(id) {
    const base = this.g.look, gives = await couponGives(id, { hair: base.hairId, face: base.faceId, gender: this.stats.gender ?? 0 });
    if (!gives) return;
    const on = Object.entries(gives).every(([k, v]) => this.pvStyle?.[k] === v);
    this.pvStyle = { ...this.pvStyle };
    for (const [k, v] of Object.entries(gives)) if (on) delete this.pvStyle[k]; else this.pvStyle[k] = v;
    await this.redress();
  }
  /** A facial expression item: the preview character makes the face (expression 8 + the id's last two digits). */
  async tryFace(id) {
    const n = (id % 100) + 8, node = this.preview?.face?.[EMOTES[n - 1] || ownEmoteName(n)];
    if (!node) { if (ownEmoteName(n)) setExpression(this.av, n); return; }
    await this.mgr.assets.preload(allCanvases(node));
    setExpression(this.av, n);
  }
  /**
   * A ring: only a quote, label or effect ring shows, kept in one of two places (a quote ring in the first, a label
   * ring in the second, an effect ring in the first unless that already holds one with an effect); trying it again
   * takes it off.
   */
  async tryRing(id) {
    const r = (this.pvRings ??= [0, 0]), a = this.mgr.assets;
    if (r[0] === id || r[1] === id) r[r.indexOf(id)] = 0;
    else {
      const info = await itemInfo(a, id);
      if (!info) return;
      if (Number(info.chatBalloon)) r[0] = id;
      if (Number(info.nameTag)) r[1] = id;
      if (info.effect) {
        if (!r[0] || !(await itemInfo(a, r[0]))?.effect) r[0] = id;
        else r[1] = id;
      }
      if (!r.includes(id)) return;
    }
    await this.redress();
  }
  /** An effect item: its effect plays round the preview character; trying it again takes it off. */
  tryEffect(id) {
    if (this.pvFx?.itemFxId === id) { this.pvFx = null; return; }
    const ent = { x: 0, y: 0, facingRight: false, action: 'stand1' };
    this.pvFx = ent;
    this.g.setItemEffect?.(ent, id);
  }
  /** Hit numbers made in the editor: hits of theirs rise over the preview character; trying them again takes them off. */
  tryNumbers(id) {
    this.pvNums = this.pvNums?.id === id ? null : { id, list: [], next: 0, n: 0 };
    if (this.pvNums) this.g.vfx?.wantNumbers(id);
  }
  drawNumbers(ctx, dt, x, y) {
    const p = this.pvNums, fx = this.g.vfx;
    if (!p || !fx?.sets.get(p.id)) return;
    if ((p.next -= dt * 1000) <= 0) {
      p.next = 1100; p.n++;
      const v = p.n % 5 === 0 ? 0 : Math.floor(10 ** (1 + (p.n % 4)) * (1 + Math.random() * 8.9));
      p.list.push({ v, kind: v && p.n % 2 === 0 ? 'crit' : 'red', set: p.id, target: { x, y }, lift: 20, line: 0, t: 0 });
    }
    for (const n of p.list) { n.t += dt * 1000; if (n.t < 1000) fx.drawNumber(ctx, n, { x: 0, y: 0 }); }
    p.list = p.list.filter((n) => n.t < 1000);
  }
  /** A pet tried on walks beside the character (one at a time); trying the same pet again puts it away. */
  async togglePet(id) {
    if (this.pvPet?.id === id) { this.pvPet = null; return; }
    const seq = (this.petSeq = (this.petSeq || 0) + 1), a = this.mgr.assets;
    const node = await a.json(`Item/Pet/${id}.img`);
    if (!node || seq !== this.petSeq) return;
    await a.preload(allCanvases({ stand0: node.stand0, move: node.move }));
    const av = this.av, M = PV_MAP;
    this.pvPet = { id, node, x: Math.max(M.left, Math.min(M.right, av.x + 70)), right: false, action: 'stand0', frame: 0, t: 0, hello: performance.now() + 3000 };
  }
  /** A pet accessory's art (Character/PetEquip/<id>.img), loaded once. */
  loadPetAcc(id) {
    const m = (this.petAccArt ??= new Map()), a = this.mgr.assets;
    if (!m.has(id)) { m.set(id, null); a.json(`Character/PetEquip/${pad(id, 8)}.img`).then(async (n) => { if (n) await a.preload(allCanvases(n)); m.set(id, n); }); }
    return m.get(id);
  }
  /** A lone pet aims for the character's x: it walks once more than 80px off and stops within 80px. */
  movePet(dt) {
    const p = this.pvPet, av = this.av;
    if (!p) return;
    const gap = av.x - p.x, far = Math.abs(gap) > 80;
    if (far) { p.x += Math.sign(gap) * Math.min(Math.abs(gap) - 79, 125 * dt); p.right = gap > 0; }
    else if (Math.abs(gap) > 4) p.right = gap > 0;
    const action = far && p.node.move ? 'move' : 'stand0';
    if (action !== p.action) { p.action = action; p.frame = 0; p.t = 0; }
    const n = []; for (let i = 0; p.node[action]?.[i]; i++) n.push(p.node[action][i]);
    if (!n.length) return;
    p.t += dt * 1000;
    while (p.t >= (Number(n[p.frame % n.length]?.delay) || 150)) { p.t -= Number(n[p.frame % n.length]?.delay) || 150; p.frame = (p.frame + 1) % n.length; }
  }
  drawPet(ctx) {
    const p = this.pvPet, m = this.mgr;
    if (!p) return;
    const f = p.node[p.action]?.[p.frame] || p.node.stand0?.[0], img = f && m.image(f);
    const x = PREVIEW.x + PV_MAP.ox + p.x, y = PREVIEW.y + PV_MAP.oy + PV_MAP.ground;
    if (img) {
      const o = f.origin || [img.width / 2, img.height];
      ctx.save();
      if (p.right) { ctx.translate(x, y); ctx.scale(-1, 1); ctx.drawImage(img, -o[0], -o[1]); } else ctx.drawImage(img, x - o[0], y - o[1]);
      ctx.restore();
      // the accessory tried on, if it has art for this pet
      const acc = this.worn?.find(isPetAcc), art = acc && this.loadPetAcc(acc), af = art && forPet(art.info, p.id) && art[p.id]?.[p.action]?.[p.frame], ai = af && m.image(af);
      if (ai) {
        const eo = af.origin || [0, 0];
        ctx.save();
        if (p.right) { ctx.translate(x, y); ctx.scale(-1, 1); ctx.drawImage(ai, -eo[0], -eo[1]); } else ctx.drawImage(ai, x - eo[0], y - eo[1]);
        ctx.restore();
      }
    }
    nameTag(ctx, m.itemName(p.id) || '', x, y + 2);
    if (performance.now() < p.hello) this.g.vfx?.drawBalloon(ctx, { x: 0, y: 0 }, { x, y: y - (Number(p.node.stand0?.[0]?.origin?.[1]) || 33) + 77 }, 'Hello!', 'npc');
  }
  drawPreview(ctx) {
    const m = this.mgr, im = (n) => m.image(n), C = this.C;
    const pv = im(C.Base.Preview[this.backdrop]);
    if (pv) ctx.drawImage(pv, PREVIEW.x, PREVIEW.y);
    if (this.preview) {
      const before = this.avAt || performance.now();
      this.moveAvatar();
      const dt = Math.min(0.05, (this.avAt - before) / 1000);
      this.movePet(dt);
      const a = this.av, x = PREVIEW.x + PV_MAP.ox + a.x, y = PREVIEW.y + PV_MAP.oy + a.y, fx = this.pvFx, cam = { x: 0, y: 0 };
      stepExpression(a, this.preview, dt);
      const parts = this.preview.compose(a.action, a.frame, a.expr);
      if (fx) { Object.assign(fx, { x, y, facingRight: a.right, action: a.action }); this.g.stepItemFx?.(fx, dt); }
      const eq = Object.assign((this.pvEq ??= {}), { x, y, facingRight: a.right });
      this.g.stepEquipFx?.(eq, this.preview, dt);
      ctx.save(); ctx.beginPath(); ctx.rect(PREVIEW.x, PREVIEW.y, PREVIEW.w, PREVIEW.h); ctx.clip();
      this.drawPet(ctx);
      if (fx) this.g.drawItemFx?.(ctx, cam, fx, parts, false);
      this.g.drawEquipFx?.(ctx, cam, eq, parts, false);
      figure('cashshop.me', () => drawParts(ctx, m.assets, parts, x, y, a.right), { box: [x - 30, y - 70, 60, 70], foot: [x, y] });
      if (fx) this.g.drawItemFx?.(ctx, cam, fx, parts, true);
      this.g.drawEquipFx?.(ctx, cam, eq, parts, true);
      this.drawNumbers(ctx, dt, x, y);
      if (!this.g.drawLabelTag?.(ctx, this.preview, this.g.player?.name || '', x, y + 2)) nameTag(ctx, this.g.player?.name || '', x, y + 2);
      ctx.restore();
      if (this.avChat && performance.now() < this.avChat.until) this.g.vfx?.drawBalloon(ctx, { x: 0, y: 0 }, { x, y }, this.avChat.text, String(this.preview.chatBalloon || 0));
    }
    if (this.chatField) {
      this.chatField.rect.x = this.x + 50; this.chatField.rect.y = this.y + 214;
      this.chatField.layout({ left: 0, top: 0 }, this.mgr.game.canvas.clientWidth / UI_W);
    }
    if (this.previewOn) { const on = im(C.Base.PreviewOnOff.On[0]); if (on) ctx.drawImage(on, 13, 9); }
    else { const off = im(C.Base.PreviewOnOff.Off[0]); if (off) ctx.drawImage(off, 90, 10); }
    this.drawBackdropTabs(ctx);
    // Character ID / Nexon ID
    uiText(ctx, this.g.player?.name || '', 225, 268, { color: '#000', align: 'right' });
    uiText(ctx, this.available ? maskId(this.account) : '-', 225, 287, { color: '#000', align: 'right' });
  }
}
