/**
 * Drawing the field: the camera, screen size and zoom, what is in view, the drawing order, characters, drops, balloons and map tips.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { drawScreenChat } from '../ui/screenchat.js';
import { drawParts, composeMounted, mountPose, makeSprite, holdFrame } from '../characters/character.js';
import { saveControls } from '../input/controls.js';
import { drawTip } from '../ui/kit/win.js';
import { settings, saveSettings } from '../app/settings.js';
import { VIEW_W, VIEW_H, UI_W, UI_H, UI_SCALE, applyResolution, snapPx, setPixelScale } from './view.js';
import { SHADOW_PARTNERS, wrap } from '../game/shared.js';
import { Anim } from '../world/anim.js';
import { drawnRight } from '../game/game.js';

// Teleport: F/P, I/L, Cleric, Blaze Wizard, Evan
// the camera's vertical slack (px you may rise / sink from its focus), its drift back to you (per second)
// and how long it takes to glide to a new focus height (s)
const CAM_LIFT = 50, CAM_DEADBAND = 28, CAM_DAMPING = 100;   // map changes: the old map dims to black over this, the new one lights up over it
/** A shop owner's place in their page's draw order: before everyone else in it (drawOrder). */
const SHOP_FIRST = -1e6;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export class GameDraw {

  // ------------------------------------------------------------------ camera / render
  /**
   * The original client's follow (Shape2D's filter, as openms recovered it): the camera aims at a point
   * CAM_LIFT above your feet. Each axis on its own: inside CAM_DEADBAND of that point it does not move at
   * all; past it, it is left (k * d) / (ms * d + k) behind (k = CAM_DAMPING * 1000), so it creeps after
   * small moves and closes long gaps fast. The point is filtered first and the map's edges applied after.
   * Kept in fractions, drawn at whole pixels so sprites don't shimmer.
   */
  updateCamera(dt) {
    const p = (this.dead && this.ghostAt(this.player)) || this.player, f = (this.camF ??= { x: p.x, y: p.y - CAM_LIFT });
    const ms = dt * 1000, k = CAM_DAMPING * 1000;
    const axis = (from, to) => {
      const d = Math.abs(to - from);
      const left = d > CAM_DEADBAND ? (k * d) / (ms * d + k) : d;
      return to < from ? to + left : to - left;
    };
    f.x = axis(f.x, p.x); f.y = axis(f.y, p.y - CAM_LIFT);
    this.placeCamera();
  }

  snapCamera() {
    const p = this.player;
    this.camF = { x: p.x, y: p.y - CAM_LIFT };
    this.placeCamera();
  }
  /**
   * Centre the view on the filtered point, held inside the map. It moves on the canvas's own pixel grid: whole game
   * pixels at scale 1, finer steps above it, so it glides instead of jumping a game pixel (2-4 screen pixels) at once.
   */
  placeCamera() {
    const c = { x: this.camF.x - VIEW_W / 2, y: this.camF.y - VIEW_H / 2 };
    this.clampCamera(c);
    this.cam.x = snapPx(c.x); this.cam.y = snapPx(c.y);
  }

  clampCamera(c = this.cam) {
    const b = this.map.bounds;
    c.x = b.right - b.left < VIEW_W ? (b.left + b.right - VIEW_W) / 2 : Math.max(b.left, Math.min(b.right - VIEW_W, c.x));
    c.y = b.bottom - b.top < VIEW_H ? (b.top + b.bottom - VIEW_H) / 2 : Math.max(b.top, Math.min(b.bottom - VIEW_H, c.y));
  }

  /**
   * Draw at the screen's own pixel density (as openms does), so text and scaled art are crisp instead of
   * an 800x600 image stretched to fit; every coordinate stays in the 800x600 game space.
   */
  fitBacking() {
    const c = this.canvas, dpr = window.devicePixelRatio || 1;
    // System Option PICTURE QUALITY: NORMAL draws one canvas pixel per game pixel, BEST the screen's density
    const best = Math.max(1, Math.min(4, ((c.clientWidth || VIEW_W) * dpr) / VIEW_W));
    const want = 1 + (best - 1) * Math.max(0, Math.min(1, settings.quality));
    // a whole number of canvas pixels per game pixel: at a fraction some columns of the art get one pixel more than
    // their neighbours, and which ones changes as the view moves (lines crawling over the picture)
    const k = want < 1.25 ? 1 : Math.min(4, Math.max(2, Math.round(want)));
    const w = VIEW_W * k, h = VIEW_H * k;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; this.ctx.resync?.(); }   // (a resized canvas starts its context over)
    this.ctx.setTransform(k, 0, 0, k, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    setPixelScale(k);
    // the last stretch to the window is smoothed unless it is one to one (stretched pixel for pixel by a fraction, the
    // columns would be uneven again)
    const mode = Math.abs((c.clientWidth || VIEW_W) * dpr - w) < 1 ? 'pixelated' : 'auto';
    if (c.style.imageRendering !== mode) c.style.imageRendering = mode;
  }

  /** System Option SCREEN SIZE / UI SIZE: the view, the bar and the open windows follow the new size. */
  /**
   * System Option MOBILE UI on or off: the HTML interface (ui/mobilehud.js) in place of the status bar, or the bar
   * again. On, it also shows the touch controls on a touch screen when they were off (Key Setting's AUTO) and puts the
   * minimap away (it sits where the interface's gauges go; the menu opens it); off, it puts both back as they were.
   */
  setMobileUi(on) {
    settings.mobileUi = !!on; saveSettings();
    const t = this.controls?.touch, wm = this.windows, mini = wm?.wins.minimap;
    // System Option open as it switches (where it is switched): MOBILE UI's sheet takes over from the window, or the
    // window from the sheet, carrying on with what CANCEL puts back
    const so = wm?.wins.sysopt, soWin = !!so && on && wm.isOpen('sysopt'), soSheet = !on && this.mobileHud?.sheets?.kind === 'sysopt';
    if (soWin) wm.close(so);
    if (t && on && t.show === 'off') { t.show = 'auto'; t.byMobileUi = true; saveControls(this.controls); }
    else if (t && !on && t.byMobileUi) { if (t.show === 'auto') t.show = 'off'; delete t.byMobileUi; saveControls(this.controls); }
    if (mini && on && wm.isOpen('minimap')) { wm.close(mini); this.miniByMobileUi = true; }
    else if (mini && !on && this.miniByMobileUi) { if (!wm.isOpen('minimap')) { wm.order.unshift(mini); wm.fit(mini); } this.miniByMobileUi = false; }
    this.statusBar?.showInput();
    this.touch?.render();
    this.mobileHud?.refresh();
    if (soWin) this.mobileHud?.openSheet('sysopt', true);
    if (soSheet) { const before = so.before; wm.open('sysopt'); so.before = before; }
  }
  setResolution() {
    applyResolution();
    this.cam.w = VIEW_W; this.cam.h = VIEW_H;
    this.statusBar?.layout(UI_W, UI_H);
    this.placeUi?.();
    this.touch?.render();
    for (const w of this.windows?.order || []) {
      if (w === this.csWin) { w.x = (UI_W - w.w) >> 1; w.y = (UI_H - w.h) >> 1; continue; }
      this.windows.fit(w);
    }
    if (this.map && this.camF) this.placeCamera();
  }

  /**
   * System Option ZOOM: the world drawn so far, closed in on your character. The part of the view around the camera's
   * point (held inside the view, so the map's edges stay put) is stretched over the whole screen, pixel for pixel;
   * the interface is drawn after it at its own size.
   */
  applyZoom() {
    const z = Math.max(1, Math.min(2, Number(settings.zoom) || 1));
    this.zoomCrop = null;
    if (z <= 1 || !this.camF) return;
    const c = this.canvas, kx = c.width / VIEW_W, ky = c.height / VIEW_H, cw = VIEW_W / z, ch = VIEW_H / z;
    const fx = this.camF.x - this.cam.x, fy = this.camF.y - this.cam.y;
    const sx = Math.max(0, Math.min(VIEW_W - cw, fx - cw / 2)), sy = Math.max(0, Math.min(VIEW_H - ch, fy - ch / 2));
    const buf = (this.zoomBuf ??= document.createElement('canvas'));
    if (buf.width !== c.width || buf.height !== c.height) { buf.width = c.width; buf.height = c.height; }
    const b = buf.getContext('2d');
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.drawImage(c, 0, 0);
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buf, sx * kx, sy * ky, cw * kx, ch * ky, 0, 0, c.width, c.height);
    ctx.restore();
    this.zoomCrop = { sx, sy, z };
  }
  /**
   * Map tooltips (the map's ToolTip rects). The rect under the mouse, when no window is there, shows its Title / Desc
   * 20px under the cursor; every rect whose Nchar rect you stand in shows it at the rect's (x2, y2), unless it is the
   * one under the mouse.
   */
  drawMapTips(ctx, cam) {
    const map = this.map, p = this.player;
    this.hoverTip = null;
    if (!map?.tips?.length || !p) return;
    const m = this.windows?.mouse, tipOf = (t) => ({ title: t.title, lines: t.desc ? t.desc.split(/\r?\n|\r/) : [] });
    let hover = null;
    if (m && m.x >= 0 && !this.windows.top(m.x, m.y) && !this.statusBar?.contains?.(m.x, m.y)) {
      const [vx, vy] = this.unzoom(m.x * UI_SCALE, m.y * UI_SCALE);
      hover = map.tipAt(vx + cam.x, vy + cam.y);
      if (hover && (hover.title || hover.desc)) this.hoverTip = { ...tipOf(hover), x: m.x, y: m.y + 20 };
    }
    for (const t of map.charTipsAt(Math.round(p.x), Math.round(p.y))) {
      if (t !== hover && (t.title || t.desc)) drawTip(ctx, tipOf(t), t.right - cam.x, t.bottom - cam.y, VIEW_W, VIEW_H);
    }
  }
  /** A point on the screen as the unzoomed view has it (System Option ZOOM). */
  unzoom(x, y) {
    const z = this.zoomCrop;
    return z ? [z.sx + x / z.z, z.sy + y / z.z] : [x, y];
  }

  /**
   * Whether something standing at (x, y) can show: reaching mx to either side, `up` above and `down` below. The world
   * is drawn whole each frame, so what is well off screen is skipped (a Voyage addition). No position: drawn.
   */
  inView(x, y, mx, up, down) {
    const v = this.viewBox;
    if (!v || !Number.isFinite(x) || !Number.isFinite(y)) return true;
    return x + mx > v.l && x - mx < v.r && y + down > v.t && y - up < v.b;
  }
  /** A monster's or NPC's frame, with room for what shows around it (status icons, name tags, a Maple TV's screens). */
  lifeInView(e) {
    if (e.tv || e.drawAvatar) return this.inView(e.x, e.y, 400, 450, 200);
    const v = this.viewBox, b = e.box?.();
    if (!v || !b || !Number.isFinite(b.left) || !Number.isFinite(b.top)) return true;
    return b.right + 100 > v.l && b.left - 100 < v.r && b.bottom + 100 > v.t && b.top - 150 < v.b;
  }

  /**
   * A character's or pet's place in the draw order: the page and zMass of the foothold it is on (a ladder or rope:
   * its page, zMass 0), kept while in the air; page 7 before it has stood anywhere.
   */
  zFrom(fhId, last) {
    // (the same place as last time is the same object: this is asked for every character every frame)
    const same = (page, zMass) => (last && last.page === page && last.zMass === zMass ? last : { page, zMass });
    if (fhId > 0) { const f = this.map?.fh?.get(fhId); if (f) return same(f.layer, f.zMass); }
    if (fhId < 0) { const l = this.map?.ladders?.find((x) => x.id === -fhId); if (l) return same(Number(l.page) || 0, 0); }
    return last || { page: 7, zMass: 0 };
  }
  /**
   * Characters, pets, NPCs, Hired Merchants and tombstones, each drawn in its own page (the one its floor is in; a
   * Hired Merchant's is merchantZ, a tombstone's its ghost's): a lower zMass in front, then other players, their
   * pets, NPCs and Hired Merchants (a merchant has an NPC's depth), you and your pets, in that order; a tombstone
   * right behind whoever died. A pet up a ladder on its owner's back goes on right after them. A
   * shop owner and their booth go down first in their page: everyone else there walks in front of the shop.
   *
   * None of these follows the page you are on: drawn in it, merchants and shops went behind or in front of the
   * ladders and platforms round them as you climbed from one platform to the next.
   */
  drawOrder(ctx, cam, inShop) {
    // (the list and its entries are kept from frame to frame, and say what to draw rather than carry a function for
    // it: a crowd's made hundreds of objects and functions every frame, all to be collected)
    const p = this.player, list = (this.orderList ??= []);
    let n = 0;
    const put = (page, zMass, slot, kind, ent) => { const o = (list[n] ??= {}); n++; o.page = page; o.k = -10 * zMass + slot; o.kind = kind; o.ent = ent; };
    for (const e of this.map.life) if (e.kind === 'Npc' && this.lifeInView(e)) put(e.fh ? e.fh.layer : 7, e.fh ? e.fh.zMass : 0, 5, 0, e);
    for (const m of this.boards.merchants.values()) {
      if (!this.inView(m.x, m.y, 350, 450, 200)) continue;
      const z = this.merchantZ(m);
      put(z.page, z.zMass, 5, 4, m);
    }
    for (const rp of this.others.values()) {
      rp.z = this.zFrom(rp.fhId, rp.z);
      if (!this.inView(rp.x, rp.y, 350, 450, 200)) continue;
      if (inShop(rp)) put(rp.z.page, 0, SHOP_FIRST, 1, rp); else put(rp.z.page, rp.z.zMass, 2, 1, rp);
    }
    for (const pet of this.pets.values()) {
      pet.z = pet.mine ? (pet.fh ? { page: pet.fh.layer, zMass: pet.fh.zMass } : pet.z || { page: 7, zMass: 0 }) : this.zFrom(pet.fhId, pet.z);
      if (!pet.onBack && this.inView(pet.x, pet.y, 200, 250, 120)) put(pet.z.page, pet.z.zMass, pet.mine ? 8 : 3, 2, pet);
    }
    this.playerZ = p.ladder ? { page: Number(p.ladder.page) || 0, zMass: 0 }
      : p.fh ? { page: p.fh.layer, zMass: p.fh.zMass } : this.playerZ || { page: 7, zMass: 0 };
    if (inShop(p)) put(this.playerZ.page, 0, SHOP_FIRST + 1, 3, p); else put(this.playerZ.page, this.playerZ.zMass, 7, 3, p);
    // a tombstone hangs just under whoever died: in their page, right behind them
    for (const t of this.vfx?.tombs || []) {
      const mine = t.ent === p, z = mine ? this.playerZ : t.ent?.z;
      if (z && this.inView(t.x, t.y, 200, 700, 200)) put(z.page, z.zMass, (mine ? 7 : 2) - 0.5, 5, t);
    }
    list.length = n;
    return list.sort((a, b) => a.k - b.k);
  }
  /**
   * A Hired Merchant's place in the draw order: the page and zMass of the foothold its spawn names. From a server
   * that names none (0, as the game server sends) it is on page 7, over every layer of the map, as anything placed without a
   * foothold is.
   */
  merchantZ(m) {
    if (!m.z || m.zMap !== this.map) {
      const f = m.fh > 0 ? this.map?.fh?.get(m.fh) : null;
      m.z = f ? { page: f.layer, zMass: f.zMass } : { page: 7, zMass: 0 };
      m.zMap = this.map;
    }
    return m.z;
  }
  /**
   * One of drawOrder's (0 an NPC, 1 another player, 2 a pet, 3 you, 4 a Hired Merchant, 5 a tombstone), with what is
   * drawn along with it.
   */
  drawOrdered(ctx, cam, o) {
    const e = o.ent;
    if (this.darkens?.length) this.drawDarkens(ctx, cam, e);   // a darkening that lies just behind this one
    if (o.kind === 0) { e.draw(ctx, cam, this.assets); return; }
    if (o.kind === 2) { e.draw(ctx, cam); return; }
    if (o.kind === 4) { this.boards.drawMerchant(ctx, cam, e); return; }
    if (o.kind === 5) { this.vfx.drawTomb(ctx, cam, e); return; }
    if (o.kind === 1) { this.drawChar(ctx, cam, e, e.look, false); this.drawDiseases(ctx, cam, e, e.diseases); this.drawHearts(ctx, cam, e, this.frameDt); }
    else { this.drawChar(ctx, cam, e, this.look, true); this.drawDiseases(ctx, cam); this.drawHearts(ctx, cam, e, this.frameDt); this.questAlert?.draw(ctx, cam); }
    for (const pet of this.pets.values()) if (pet.onBack && pet.owner === e.id) pet.draw(ctx, cam);   // a pet up a ladder on their back
  }

  /**
   * Shadow Partner: Skill/<id>/special/<your action>, on your frame, 30px behind you (50px under you on a ladder or
   * rope); nothing for an action it has no art for.
   */
  drawPartner(ctx, ent, sx, sy, local) {
    const job = local ? this.stats?.job : ent.job, id = Math.floor((job || 0) / 1000) === 1 ? SHADOW_PARTNERS[1] : SHADOW_PARTNERS[0];
    const node = this.skills?.node(id);
    if (!node) { this.skills?.ensure(id); return; }
    const frames = node.special?.[ent.action];
    if (!frames) return;
    if (!frames.loaded) { frames.loaded = true; this.assets.preload(Object.values(frames).filter((f) => f?._canvas)); }
    const keys = Object.keys(frames).filter((k) => /^\d+$/.test(k));
    const fr = keys.length && frames[keys[(ent.frame || 0) % keys.length]], img = fr && this.assets.image(fr);
    if (!img) return;
    const climbing = /^(ladder|rope)$/.test(ent.action), dir = ent.facingRight ? 1 : -1;
    const x = climbing ? sx : sx - dir * 30, y = climbing ? sy + 50 : sy, o = fr.origin || [0, 0];
    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); if (ent.facingRight) ctx.scale(-1, 1); ctx.drawImage(img, -o[0], -o[1]); ctx.restore();
  }
  /**
   * Shadow Partner going (its buff off or cancelled, or its holder dead): its special/dead once where the partner stood
   * (30px behind, 50px under on a ladder or rope), moving with them, turned as they faced, each frame 200ms.
   */
  async partnerEnd(ent, local) {
    const job = local ? this.stats?.job : ent.job, id = Math.floor((job || 0) / 1000) === 1 ? SHADOW_PARTNERS[1] : SHADOW_PARTNERS[0];
    const dead = (await this.skills?.ensure(id))?.special?.dead;
    const keys = dead ? Object.keys(dead).filter((k) => /^\d+$/.test(k)).sort((a, b) => a - b) : [];
    if (!keys.length) return;
    const node = Object.fromEntries(keys.map((k, i) => [i, { ...dead[k], delay: 200 }]));
    const anim = new Anim(node, false);
    await this.assets.preload(anim.frames);
    const climbing = /^(ladder|rope)2?$/.test(ent.action), right = !!ent.facingRight, ox = climbing ? 0 : right ? -30 : 30, oy = climbing ? 50 : 0;
    this.fx.push({ anim, pin: () => ({ x: ent.x + ox, y: ent.y + oy }), flip: right });
  }
  drawChar(ctx, cam, ent, look, local) {
    if (look) look.ghost = ent.ghost || 0;   // (a look built again carries it on)
    // on a mount (not as a ghost: dead clears it): the mount, its saddle and mount equipment, the rider
    // on it; the mount's frames run on their own clock from when its pose last changed
    const mountId = local ? this.riding?.item : ent.mount, mount = ent.action !== 'dead' && this.mountData(mountId)?.img;
    let parts;
    if (mount) {
      const worn = local ? this.inventory?.equipped || {} : null, eqs = ent.lookData?.equips || {};
      const gear = (local ? [worn[-19]?.id, worn[-20]?.id] : [eqs[19], eqs[20]]).map((g) => g && this.mountData(g)?.img).filter(Boolean);
      const tired = local ? this.player.mountTired : ent.mountTired, pose = mountPose(mountId, ent.action, tired);
      if (ent.mountPose !== pose) { ent.mountPose = pose; ent.mountT0 = performance.now(); }
      parts = composeMounted(look, mount, mountId, ent.action, ent.expr, performance.now() - ent.mountT0, tired, gear);
    } else parts = look.compose(ent.action, ent.frame, ent.expr);
    // dead: the ghost (body action "dead") circles over its tombstone, and all that is drawn of them goes with it
    const dead = ent.action === 'dead', ghost = dead ? this.ghostAt(ent) : null;
    const gx = ghost ? ghost.x - ent.x : 0, gy = ghost ? ghost.y - ent.y : 0;
    const sx = ent.x + gx - cam.x, sy = ent.y + gy - cam.y;
    const chair = local ? ent.seat?.item : ent.action === 'sit' && ent.chair;
    if (chair) this.drawChair(ctx, chair, sx, sy, ent.facingRight, parts);
    // while protected after a hit, alternate gray and normal every 60ms, as the original does (never a ghost)
    const blink = local && !dead && this.invincible > 0 && !this.missed && Math.floor(this.invincible / 0.06) % 2 === 0;
    if (performance.now() < ((local ? this.boomerangUntil : ent.boomerangUntil) || 0)) return;   // gone mid Boomerang Step
    // morphed: only the morph's frame (no body, equipment or their effects); its character effect stays
    const morphed = !mount && ent.morphView?.node();
    if (morphed) {
      this.drawSetFx(ctx, cam, ent, false, gx, gy);
      this.drawItemFx(ctx, cam, ent, parts, false, gx, gy);
      if (blink) { ctx.save(); ctx.filter = 'brightness(0.502)'; }
      ent.morphView.draw(ctx, this.assets, sx, sy, drawnRight(ent), (local ? this.hidden() || this.gmHidden : ent.hidden) ? 0.5 : 1);
      if (blink) ctx.restore();
      this.drawItemFx(ctx, cam, ent, parts, true, gx, gy);
      this.drawSetFx(ctx, cam, ent, true, gx, gy);
      if (ent.box?.type === 4) this.boards.drawShopBoard(ctx, this.cam, ent, sx, sy);
      else if (ent.box?.type === 1 || ent.box?.type === 2) this.boards.drawGameBoard(ctx, this.cam, ent, sx, sy);
      if (ent.chalk) this.drawChalkboard(ctx, ent, sx, sy); else ent.chalkRect = null;
      this.drawCharTags(ctx, ent, look, local, snapPx(sx), snapPx(sy) + 4);
      return;
    }
    this.drawSetFx(ctx, cam, ent, false, gx, gy);
    this.drawItemFx(ctx, cam, ent, parts, false, gx, gy);
    this.drawEquipFx(ctx, cam, ent, parts, false, gx, gy);
    this.drawUnderFx(ctx, cam, ent);
    if (blink) { ctx.save(); ctx.filter = 'brightness(0.502)'; }   // the client tints to 0x808080, not grey
    const seeThrough = local ? this.hidden() || this.gmHidden : ent.hidden;   // Dark Sight / Wind Walk / GM hide: half alpha
    const partnerOn = !dead && !!(local ? this.partner() : ent.partner);
    if (ent._partnerOn && !partnerOn) this.partnerEnd(ent, local);
    ent._partnerOn = partnerOn;
    if (partnerOn) this.drawPartner(ctx, ent, sx, sy, local);
    const mirror = drawnRight(ent);
    // a frame whose image isn't made yet (its art still loading, or this frame's time for making them used up) doesn't
    // go up half-drawn: the last frame of theirs that was whole stays until it is
    // (they keep that frame's image themselves: it may be let go from the kept ones meanwhile, and nobody is ever to
    // go unseen because their next frame isn't ready)
    let whole = parts, held = null;
    if (parts.still) {
      const made = makeSprite(parts, this.assets);
      if (made === 'made') holdFrame(ent, parts);
      else if (made !== 'no' && ent.wholeSprite) { whole = ent.wholeParts; held = ent.wholeSprite; }
    }
    drawParts(ctx, this.assets, whole, sx, sy, mirror, (seeThrough ? 0.5 : 1) * (ghost?.alpha ?? 1), !dead, held);
    if (blink) ctx.restore();
    if (chair) this.drawChair(ctx, chair, sx, sy, ent.facingRight, parts, true);   // its layers in front of them
    if (!dead) this.drawMapEffect(ctx, ent, sx, sy);
    this.drawItemFx(ctx, cam, ent, parts, true, gx, gy);
    this.drawEquipFx(ctx, cam, ent, parts, true, gx, gy);
    this.drawSetFx(ctx, cam, ent, true, gx, gy);
    this.drawRingFx(ctx, cam, ent);
    // a shop's sign: a booth around its owner (in front of them) or a board over the head; name tags on top
    if (ent.box?.type === 4) this.boards.drawShopBoard(ctx, this.cam, ent, sx, sy);
    else if (ent.box?.type === 1 || ent.box?.type === 2) this.boards.drawGameBoard(ctx, this.cam, ent, sx, sy);
    if (ent.chalk) this.drawChalkboard(ctx, ent, sx, sy); else ent.chalkRect = null;
    if (!dead) this.drawCombo(ctx, ent, sx, sy, local ? this.comboValue() : ent.combo || 0);
    this.drawCharTags(ctx, ent, look, local, snapPx(sx), snapPx(sy) + 4);
  }



  drawDrops(ctx, cam) {
    for (const d of this.drops.values()) {
      const node = d.anim.node;
      const img = this.assets.image(node);
      if (!img) continue;
      const x = d.cx, y = d.landed && !d.pickedBy ? Math.trunc(d.y + 3 * Math.sin(d.phase)) : d.cy;
      if (!this.inView(x, y, 80, 100, 60)) continue;
      // icons hang from their left edge (origin x ~0), so centre them on the spot they lie on
      const oy = node.origin?.[1] ?? img.height;
      ctx.globalAlpha = d.alpha;
      if (d.angle) {                            // spinning on its way down: turn about the icon's middle
        ctx.save(); ctx.translate(snapPx(x - cam.x), snapPx(y - oy + img.height / 2 - cam.y)); ctx.rotate(d.angle);
        ctx.drawImage(img, Math.round(-img.width / 2), Math.round(-img.height / 2));
        ctx.restore();
      } else ctx.drawImage(img, snapPx(x - img.width / 2 - cam.x), snapPx(y - oy - cam.y));
      ctx.globalAlpha = 1;
    }
  }

  /** The bosses' lines fixed on the screen (ui/screenchat.js), the newest over the rest. */
  drawScreenLines(ctx) {
    const said = this.map.life.filter((e) => e.kind === 'Mob' && e.chat && this.vfx?.CB?.mob?.[e.chat.style]?.screenChat);
    for (const e of said.sort((a, b) => (a.chat.at || 0) - (b.chat.at || 0))) {
      ctx.save(); ctx.globalAlpha *= Math.max(0, Math.min(1, e.chat.t / (e.chat.fade || 0.6)));
      drawScreenChat(ctx, this.assets, this.vfx.CB.mob[e.chat.style], e.chat.text);
      ctx.restore();
    }
  }

  drawBalloons(ctx, cam) {
    // pets talk from just over their heads, without a name in front
    // a pet's balloon sits on top of the pet: its standing frame's height, so a tall pet's is higher
    for (const pet of this.pets.values()) {
      if (!pet.chat || pet.hidden || !this.inView(pet.x, pet.y, 250, 350, 80)) continue;
      const at = pet.drawPos(), top = Number(pet.data?.stand0?.[0]?.origin?.[1]) || 33;
      this.vfx?.drawBalloon(ctx, cam, { x: at.x, y: at.y - top + 77 }, pet.chat.text, `pet/${pet.chat.style || 0}`);
    }
    // NPCs: the arrow just over the head; not while a quest icon is there
    for (const e of this.map.life) {
      if (!e.chat || this.vfx?.questIcons.has(e) || !this.inView(e.x, e.y, 300, 500, 100)) continue;
      // a monster's line: its ChatBalloon.img/mob/<n> over its body, fading at the end (the height over it is inferred)
      if (e.kind === 'Mob') {
        if (this.vfx?.CB?.mob?.[e.chat.style]?.screenChat) continue;   // on the screen itself (drawScreenLines)
        const b = e.hitBox?.();
        ctx.save(); ctx.globalAlpha *= Math.max(0, Math.min(1, e.chat.t / (e.chat.fade || 0.6)));
        this.vfx?.drawBalloon(ctx, cam, { x: e.x, y: (b ? b.top : e.y - 80) + 77 }, e.chat.text, `mob/${e.chat.style || 0}`);
        ctx.restore();
        continue;
      }
      const top = e.anims.stand?.frames[0]?.origin?.[1] ?? 80;
      this.vfx?.drawBalloon(ctx, cam, { x: e.x, y: e.y - top + 77 }, e.chat.text, 'npc');
    }
    const list = [this.player, ...this.others.values()].filter((e) => e.chat && (e === this.player || this.inView(e.x, e.y, 300, 450, 100)));
    ctx.font = '12px "Segoe UI", system-ui, sans-serif';
    for (const e of list) {
      const text = `${e.name} : ${e.chat.text}`, quote = (e === this.player ? this.look : e.look)?.chatBalloon;
      // a ghost speaks from where it floats, in the dead balloon
      const ghost = e.action === 'dead' ? this.ghostAt(e) : null, style = ghost ? 'dead' : quote ? String(quote) : '0';
      if (this.vfx?.drawBalloon(ctx, cam, ghost || e, text, style)) continue;   // a quote ring's balloon   // ChatBalloon.img; the drawn box is the offline fallback
      const lines = wrap(ctx, text, 160);
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14, h = lines.length * 15 + 8;
      const x = snapPx(e.x - cam.x - w / 2), y = snapPx(e.y - cam.y - 90 - h);
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.strokeStyle = '#555';
      roundRect(ctx, x, y, w, h, 6); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#222'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      lines.forEach((l, i) => ctx.fillText(l, x + 7, y + 5 + i * 15));
    }
  }
}
