import { pad, isCanvas, frames } from '../data/assets.js';
import { snapPx } from '../render/view.js';
import { isOwnFace, isOwnHair, isOwnSkin, plainFace, plainHair, changedExpressions, withChanged } from './own-looks.js';
import { frameMaker } from './framemaker.js';

/**
 * Character avatar assembly (body + head + face + hair + equips).
 *
 * Every part canvas has an `origin` and a `map` of named anchor points (navel, neck,
 * hand, brow, ...) relative to that origin. Body is placed at the root; every other
 * part is shifted so one of its anchors lands on the same anchor already placed.
 * Draw order comes from Base/zmap.img (first entry = front-most).
 */

const EQUIP_DIRS = {
  100: 'Cap', 101: 'Accessory', 102: 'Accessory', 103: 'Accessory', 104: 'Coat', 105: 'Longcoat',
  106: 'Pants', 107: 'Shoes', 108: 'Glove', 109: 'Shield', 110: 'Cape', 111: 'Ring',
};

export function equipPath(id) {
  const cat = Math.floor(id / 10000);
  const dir = cat >= 130 && cat <= 170 ? 'Weapon' : EQUIP_DIRS[cat];
  return dir ? `Character/${dir}/${pad(id, 8)}.img` : null;
}

let ZINDEX = null, SMAP = null;
export async function loadZmap(assets) {
  const [z, s] = await Promise.all([assets.json('Base/zmap.img'), assets.json('Base/smap.img')]);
  ZINDEX = new Map(Object.keys(z || {}).map((k, i) => [k, i]));
  // Base/smap.img: the slots (two letters each) a layer of each kind can take; a part's layer takes those of them
  // its item's info/vslot names
  SMAP = new Map(Object.entries(s || {}).filter(([, v]) => typeof v === 'string'));
}
/** A slot list ("CpH1H5") as its two-letter slots. */
const slotList = (s) => (typeof s === 'string' ? s.match(/../g) || [] : []);

const BACK_ACTIONS = new Set(['ladder', 'rope']);

const PING_PONG = new Set(['stand1', 'stand2', 'alert']);

/**
 * Basic attack poses by weapon info/attack, one picked at random: 1 one-handed, 2 spear / polearm, 3 bow, 4 crossbow,
 * 5 two-handed, 6 wand / staff, 7 claw, 8 knuckle, 9 gun. A bow, crossbow, claw or gun swings like this at a monster
 * right in front of it (or with nothing to shoot), and otherwise shoots with its SHOOT_POSES.
 */
const ATTACK_POSES = {
  1: ['swingO1', 'swingO2', 'swingO3', 'stabO1', 'stabO2'],
  2: ['swingT2', 'swingP1', 'swingP2', 'stabT1', 'stabT2'],
  3: ['swingT1', 'swingT3'],
  4: ['swingT1', 'stabT1'],
  5: ['swingT1', 'swingT2', 'swingT3', 'stabO1', 'stabO2'],
  6: ['swingO2'],
  7: ['stabO1', 'stabO2'],
  8: ['stabO1', 'stabO2'],
  9: ['swingT1', 'swingT2', 'swingT2'],
};
const SHOOT_POSES = { 3: ['shoot1'], 4: ['shoot2'], 7: ['swingO1', 'swingO2', 'swingO3'], 9: ['shot'] };

/**
 * A ghost's body pose for each avatar pose (anything else stands; the dead stay dead), and the plain pose its head,
 * face, hair and the headgear left on take for each ghost pose.
 */
const GHOST_POSE = { walk1: 'ghostwalk', walk2: 'ghostwalk', jump: 'ghostjump', prone: 'ghostproneStab', proneStab: 'ghostproneStab', fly: 'ghostfly', ladder: 'ghostladder', rope: 'ghostrope', sit: 'ghostsit' };
const GHOST_PLAIN = { ghostwalk: 'walk1', ghoststand: 'stand1', ghostjump: 'jump', ghostproneStab: 'proneStab', ghostfly: 'fly', ghostladder: 'ladder', ghostrope: 'rope', ghostsit: 'sit' };

export class CharacterLook {
  constructor(assets, { skin = 0, face = 20000, hair = 30030, equips = [], gender = null } = {}) {
    this.assets = assets; this.gender = gender;
    this.skin = skin; this.faceId = face; this.hairId = hair; this.equipIds = equips;
    this.equips = [];
  }

  async load() {
    const a = this.assets;
    this.loaded = false; this.composed = null;
    let base, changed;
    [this.body, this.head, this.face, this.hair, base, changed] = await Promise.all([
      a.json(`Character/${pad(2000 + this.skin, 8)}.img`),
      a.json(`Character/${pad(12000 + this.skin, 8)}.img`),
      a.json(`Character/Face/${pad(this.faceId, 8)}.img`),
      a.json(`Character/Hair/${pad(this.hairId, 8)}.img`),
      this.skin ? a.json('Character/00002000.img') : null,
      changedExpressions(a),
    ]);
    // one made in the editor that was taken out of the game since: the game's first one is drawn, never nothing
    const first = (id) => a.json(`Character/${pad(id, 8)}.img`);
    if (!this.body && isOwnSkin(this.skin)) [this.body, this.head] = await Promise.all([first(2000), first(12000)]);
    if (!this.face && isOwnFace(this.faceId)) this.face = await a.json(`Character/Face/${pad(plainFace(this.gender), 8)}.img`);
    this.face = withChanged(this.face, this.faceId, changed);
    if (!this.hair && isOwnHair(this.hairId)) this.hair = await a.json(`Character/Hair/${pad(plainHair(this.gender), 8)}.img`);
    // only the first skin's body has the skill poses (alert2, somersault, brandish1...): frames pointing at the basic
    // poses, which every skin has, so another skin takes them from there and draws them in its own colour
    if (base && this.body) this.body = { ...base, ...this.body };
    const load = (id) => equipPath(id) && a.json(equipPath(id));
    const ids = [...this.equipIds], medal = ids.find((id) => Math.floor(id / 10000) === 114) || 0;
    const [eq, medalInfo] = await Promise.all([Promise.all(ids.map(load)), medal && a.json(`Character/Accessory/${pad(medal, 8)}.img`)]);
    // the medal worn, and its tag art (UI/NameTag.img/medal/<medalTag>)
    this.medal = medal; this.medalTag = Number(medalInfo?.info?.medalTag) || 0;
    // the top and pants shown: an overall over pants hides them, unless the overall is a normal one and the pants
    // are cash - then the pants show with the undershirt; nothing on top / bottom shows the Blue-Striped Undershirt /
    // Boxers (when the gender is known)
    const k = (id) => Math.floor(id / 10000), cash = (i) => Number(eq[i]?.info?.cash) === 1;
    let ti = ids.findIndex((id) => k(id) === 104 || k(id) === 105), bi = ids.findIndex((id) => k(id) === 106);
    let needTop = ti < 0;
    if (ti >= 0 && bi >= 0 && k(ids[ti]) === 105) {
      const drop = cash(ti) || !cash(bi) ? bi : ti;
      if (drop === ti) needTop = true;
      ids.splice(drop, 1); eq.splice(drop, 1);
      ti = ids.findIndex((id) => k(id) === 104 || k(id) === 105); bi = ids.findIndex((id) => k(id) === 106);
    }
    const g = this.gender, add = [];
    if (g === 0 || g === 1) {
      if (needTop) add.push(g ? 1041046 : 1040036);
      if (bi < 0 && !(ti >= 0 && k(ids[ti]) === 105)) add.push(g ? 1061039 : 1060026);
    }
    ids.push(...add); eq.push(...(await Promise.all(add.map(load))));
    this.shownIds = ids;
    const cat = (i) => Math.floor(ids[i] / 10000);
    const wi = eq.findIndex((n, i) => n && cat(i) >= 130 && cat(i) < 170), ci = eq.findIndex((n, i) => n && cat(i) === 170);
    this.weapon = eq[wi];
    // a cash weapon (170) is drawn in the weapon's place, with its art for that kind of weapon (its 30, 33, 47... node);
    // with no art for it, neither is drawn
    const drawn = [...eq];
    if (ci >= 0 && wi >= 0) { drawn[ci] = null; drawn[wi] = eq[ci][cat(wi) % 100] || null; }
    else if (ci >= 0) {   // no weapon under it: the first kind of weapon it has art for
      drawn[ci] = null;
      const k = Object.keys(eq[ci] || {}).find((x) => /^\d+$/.test(x));
      if (k) { drawn[ci] = eq[ci][k]; this.weapon = eq[ci][k]; }
    }
    this.equips = drawn.filter(Boolean);
    // what a rider doesn't show: the weapon (and a cash weapon over it) and the shield (body parts 10 and 11 on a mount)
    this.handNodes = new Set([drawn[wi], ci >= 0 ? drawn[ci] : null, eq[ids.findIndex((id) => Math.floor(id / 10000) === 109)]].filter(Boolean));
    // which of them are face / eye accessories (101 / 102): drawn by expression rather than by action
    this.faceAcc = new Set(eq.map((n, i) => n && [101, 102].includes(cat(i)) ? n : null).filter(Boolean));
    // what stays on a dead character: the headgear (cap, face / eye accessory, earrings); clothes and weapon come off
    this.deadKeep = new Set(eq.map((n, i) => n && [100, 101, 102, 103].includes(Math.floor(ids[i] / 10000)) ? n : null).filter(Boolean));
    // what a ghost keeps on: the cap, eye accessory and earrings (and its hair)
    this.ghostKeep = new Set(eq.map((n, i) => n && [100, 102, 103].includes(Math.floor(ids[i] / 10000)) ? n : null).filter(Boolean));
    // the cap, and the slots it takes (its info/vslot)
    const capAt = ids.findIndex((id) => Math.floor(id / 10000) === 100);
    this.cap = capAt >= 0 ? eq[capAt] : null;
    this.capSlots = new Set(slotList(this.cap?.info?.vslot));
    // a label / quote ring changes the name tag / chat balloon (the last ring with one wins); some equips (the effect
    // rings) carry an effect of their own
    this.nameTag = 0; this.chatBalloon = 0; this.equipFx = [];
    eq.forEach((n, i) => {
      const info = n?.info;
      if (!info) return;
      if (cat(i) === 111 && Number(info.nameTag)) this.nameTag = Number(info.nameTag);
      if (cat(i) === 111 && Number(info.chatBalloon)) this.chatBalloon = Number(info.chatBalloon);
      if (info.effect?.path && !this.equipFx.some((f) => f.id === ids[i])) this.equipFx.push({ id: ids[i], effect: info.effect });
    });
    // the face's expressions (blink, smile...) load in the background, last; until a frame is ready the default shows
    const exprs = [this.face, ...this.faceAcc].flatMap((n) => Object.entries(n || {}).filter(([k]) => k !== 'info')
      .flatMap(([, e]) => [e, ...Object.values(e || {})]).flatMap((f) => [f, ...Object.values(f || {})]));
    a.preload(exprs, null, 2);
    this.loaded = true;
  }

  /** An expression frame (the canvas, or the frame holding it) whose art has loaded. */
  exprReady(n) { return !!n && (isCanvas(n) ? this.assets.ready(n) : Object.values(n).filter(isCanvas).every((c) => this.assets.ready(c))); }
  /**
   * The body's frames for an avatar pose. A ghost (`ghost`: 1 the Ghost Candy's, 2 the spaceship) takes its ghost*
   * pose, the child named by its value.
   */
  bodyFrames(action) {
    if (!this.ghost || action === 'dead') return this.body?.[action];
    return this.body?.[GHOST_POSE[action] || 'ghoststand']?.[this.ghost];
  }
  has(action) { return !!this.bodyFrames(action)?.[0]; }
  /** Body actions in WZ order (attack packets number them by ACTIONS instead). */
  actionList() { return (this._actions ??= Object.keys(this.body || {}).filter((k) => k !== 'info')); }
  frameCount(action) { return frames(this.bodyFrames(action)).length; }
  /**
   * When an attack in this pose lands, in ms from its start (before attack speed): a pose made of frames that point at
   * other poses lands once its frames with a negative delay have played (at once if none); any other pose at the
   * start of its last frame.
   */
  attackDelay(action) {
    const fr = frames(this.bodyFrames(action));
    if (fr.some((f) => f?.action)) return fr.reduce((t, f) => t + (f.delay < 0 ? -f.delay : 0), 0);
    let t = 0; for (let i = 0; i < fr.length - 1; i++) t += this.delay(action, i);
    return t;
  }
  /** A frame's delay: a negative one counts as its length, a missing one is the client's 150ms. */
  delay(action, frame) { const d = this.bodyFrames(action)?.[frame]?.delay; return d === undefined ? 150 : Math.abs(d); }
  /**
   * The frame after `frame`. The client plays stand1, stand2 and alert forward and back (0,1,2,1,0...), so standing
   * breathes smoothly; every other action loops. `back` is which way a back-and-forth one is going; `wrapped`
   * says it has come round to its first frame again.
   */
  nextFrame(action, frame, back) {
    const n = this.frameCount(action);
    if (!PING_PONG.has(action) || n < 3) { const f = frame + 1; return f >= n ? { frame: 0, back: false, wrapped: true } : { frame: f, back: false, wrapped: false }; }
    if ((back && frame > 0) || frame >= n - 1) { const f = Math.min(frame, n - 1) - 1; return { frame: f, back: f > 0, wrapped: f === 0 }; }
    const f = frame + 1;
    return { frame: f, back: f >= n - 1, wrapped: false };
  }

  /** Attack animation for the equipped weapon (weapon.img/info/attack -> body action). */
  attackAction() {
    const poses = ATTACK_POSES[this.weapon?.info?.attack] || ['swingO1', 'swingO2', 'swingO3', 'stabO1'];
    const options = poses.filter((a) => this.has(a) && (!this.weapon || this.weapon[a]));
    return options[Math.floor(Math.random() * options.length)] || 'swingO1';
  }
  /** Shooting pose for a bow, crossbow, claw or gun (null for anything else). */
  shootAction() {
    const options = (SHOOT_POSES[this.weapon?.info?.attack] || []).filter((a) => this.has(a));
    return options[Math.floor(Math.random() * options.length)] || null;
  }
  weaponId() { return this.equipIds.find((id) => id >= 1300000 && id < 1700000) || 0; }
  standAction() { return this.weapon?.stand2 && !this.weapon?.stand1 ? 'stand2' : 'stand1'; }
  walkAction() { return this.weapon?.walk2 && !this.weapon?.walk1 ? 'walk2' : 'walk1'; }

  /**
   * Returns [{node, x, y, z}] in local coordinates (feet at 0,0, facing left).
   * expr = { name, frame }: a Face.img expression (smile, cry, blink...) in place of its default.
   * The same pose, frame, expression and ghost always give the same parts, and every character on screen asks for its
   * frame every frame, so each is worked out once and kept (512 at most, then they start over). Not kept: one asked
   * for before the look has loaded, or one that fell back to the default face while the expression's art loads.
   * What comes back is shared: read it, don't change it.
   */
  compose(action, frame, expr = null, mounted = false) {
    const key = `${this.ghost || 0}|${action}|${frame}|${expr ? `${expr.name}|${expr.frame}` : ''}|${mounted ? 1 : 0}`;
    const kept = this.composed?.get(key);
    if (kept) return kept;
    this.unready = false;
    const out = this.build(action, frame, expr, mounted);
    // an expression whose art is still loading shows the default face: the frame without one, which is kept
    if (expr && this.unready && this.loaded) return this.compose(action, frame, null, mounted);
    if (this.loaded && !this.unready) {
      if (!this.composed || this.composed.size >= 512) { dropFrames(this); this.composed = new Map(); }   // (the frames worked out afresh: the old ones' images go)
      this.composed.set(key, out);
      // kept and lasting: drawParts may draw it from one image. One with an expression lasts a blink, so no.
      if (!expr) out.still = true;
    }
    return out;
  }
  /** Works out a frame's parts (compose keeps them). */
  build(action, frame, expr, mounted) {
    // a ghost's body is its ghost pose; its head, face, hair and headgear take that pose's plain counterpart
    const ghost = this.ghost && action !== 'dead' ? GHOST_POSE[action] || 'ghoststand' : null;
    let bf = ghost ? this.body?.[ghost]?.[this.ghost]?.[frame] : this.body?.[action]?.[frame];
    if (!bf) return [];
    if (ghost) action = GHOST_PLAIN[ghost];
    // a frame that points at another pose's frame (alert2, shot, brandish1...) draws that one, turned clockwise about
    // the feet, maybe mirrored, then moved (drawParts does it)
    const ref = !ghost && bf.action && this.body[bf.action]?.[bf.frame] ? bf : null;
    if (ref) { action = ref.action; frame = ref.frame; bf = this.body[action][frame]; }
    const back = BACK_ACTIONS.has(action);
    const parts = [];
    const add = (container, filter) => {
      if (!container) return;
      for (const [name, v] of Object.entries(container)) {
        if (isCanvas(v) && (!filter || filter(v, name))) parts.push(v);
      }
    };

    add(bf);
    // dead: the body's own dead pose, with the head, hair and headgear of the jump pose (the client's composition)
    const dead = action === 'dead', ha = dead ? 'jump' : action, hf = dead ? 0 : frame;
    add(this.head?.[ha]?.[hf] ?? (back ? this.head?.back : this.head?.front));
    if (bf.face !== 0 && !back) {
      const ex = expr && (this.face?.[expr.name] || expr.node), node = ex?.[expr.frame] ?? (ex && Object.values(ex).some(isCanvas) ? ex : null);
      const ready = this.exprReady(node);
      if (node && !ready) this.unready = true;   // the default face until the expression's art is in
      add(ready ? node : this.face?.default);
    }
    // the cap outranks the hair: a layer of the hair is left out where the cap's own layers in this frame take its
    // slot. A headband (CpH5) leaves the hair over the head; most caps (CpH1H5) take it and the back hair, which
    // leaves the hair under them (hair, backHairBelowCap); a full one takes all of it
    const taken = new Set(), capFrame = this.cap?.[ha]?.[hf];
    if (capFrame) for (const v of Object.values(capFrame)) if (isCanvas(v)) for (const s of slotList(SMAP?.get(v.z))) if (this.capSlots.has(s)) taken.add(s);
    const hairFrame = this.hair?.[ha]?.[hf] ?? this.hair?.default;
    const behind = back || Object.values(bf || {}).some((v) => v?.z === 'backBody');   // (a swing can turn its back for a frame)
    add(hairFrame, (v) => {
      const z = v.z || '';
      if (z === 'hairShade' || z.startsWith('back') !== behind) return false;
      return !slotList(SMAP?.get(z)).some((s) => taken.has(s));
    });
    for (const eq of this.equips) {
      if (mounted && this.handNodes?.has(eq)) continue;
      if (dead && !this.deadKeep?.has(eq)) continue;
      if (ghost && !this.ghostKeep?.has(eq)) continue;
      let node = eq[ha]?.[hf];
      // a face / eye accessory follows the face: its art for the expression (smile, cry...) or its default;
      // like the face it isn't drawn from behind (on a ladder / rope)
      if (!node && this.faceAcc?.has(eq) && !back && bf.face !== 0) {
        const ex = expr && eq[expr.name];
        node = ex?.[expr.frame] ?? (ex && Object.values(ex).some(isCanvas) ? ex : null);
        if (!this.exprReady(node)) { if (node) this.unready = true; node = eq.default; }
      }
      add(node);
    }

    // anchor placement
    const anchors = new Map();
    const placed = new Map();
    const place = (node, pos) => {
      placed.set(node, pos);
      for (const [k, v] of Object.entries(node.map || {})) {
        if (!anchors.has(k)) anchors.set(k, [pos[0] + v[0], pos[1] + v[1]]);
      }
    };
    const body = parts.find((p) => p.z === 'body' || p.z === 'backBody') || parts[0];
    place(body, [0, 0]);
    let progress = true;
    while (progress) {
      progress = false;
      for (const p of parts) {
        if (placed.has(p)) continue;
        const map = p.map || {};
        const key = Object.keys(map).find((k) => anchors.has(k));
        if (!key && Object.keys(map).length) continue;
        const a = key ? anchors.get(key) : [0, 0];
        const m = key ? map[key] : [0, 0];
        place(p, [a[0] - m[0], a[1] - m[1]]);
        progress = true;
      }
    }

    const out = [];
    for (const [node, pos] of placed) {
      const o = node.origin || [0, 0];
      out.push({ node, x: pos[0] - o[0], y: pos[1] - o[1], z: ZINDEX?.get(node.z) ?? 60 });
    }
    // zmap lists front-most first, so draw highest index first
    out.sort((a, b) => b.z - a.z);
    if (ref?.flip) out.flip = true;
    if (ref?.move) out.move = [Number(ref.move[0]) || 0, Number(ref.move[1]) || 0];
    if (ref?.rotate) out.rotate = Number(ref.rotate) || 0;
    out.brow = anchors.get('brow');
    out.navel = anchors.get('navel');
    out.muzzle = anchors.get('muzzle');   // a gun's barrel end
    return out;
  }
}

const MOUNT_BASIC = new Set(['walk1', 'walk2', 'stand1', 'stand2', 'tired', 'prone', 'fly', 'jump']);
const SKILL_MOUNT_CLIMBERS = new Set([1932003, 1932004, 1932005, 1932007, 1932008, 1932009, 1932010, 1932011]);

/**
 * The mount's own pose for its rider's action: alert counts as stand1; walk1/2,
 * stand1/2, tired, prone, fly and jump are kept; a mount item (190) also keeps ladder / rope; a skill mount (193)
 * keeps fireburner, coolingeffect, alert2, alert3, cannon and torpedo, ladder / rope only on 1932003-5 and 1932007-11,
 * float only on 1932001-2; anything else is stand1. A tired mount stands in its tired pose.
 */
export function mountPose(mountId, action, tired) {
  const kind = Math.floor(mountId / 10000), climb = action === 'ladder' || action === 'rope';
  if (action === 'alert') action = 'stand1';
  let keep = MOUNT_BASIC.has(action);
  if (!keep && kind === 190) keep = climb;
  if (!keep && kind === 193) {
    keep = ['fireburner', 'coolingeffect', 'alert2', 'alert3', 'cannon', 'torpedo'].includes(action)
      || (climb && SKILL_MOUNT_CLIMBERS.has(mountId)) || (action === 'float' && (mountId === 1932001 || mountId === 1932002));
  }
  const pose = keep ? action : 'stand1';
  return tired && (pose === 'stand1' || pose === 'stand2') ? 'tired' : pose;
}

/**
 * A rider on a mount: the mount's frame for its pose, then (a mount item, 190) the
 * saddle's and the mount equipment's art for that mount, pose and frame (Character/TamingMob/<saddle>.img/<mount>/...);
 * the rider sits (body pose sit) - on a ladder or rope they take the rope pose - without weapon or shield. Every part
 * hangs on the mount frame's navel and they all sort together by Base/zmap. The frame follows the mount's own delays;
 * ms is the time in this pose. gear: the saddle / mount equipment images (or null).
 */
export function composeMounted(look, mount, mountId, action, expr, ms, tired = false, gear = []) {
  const pose = mountPose(mountId, action, tired);
  const rider = look.compose(action === 'ladder' || action === 'rope' ? 'rope' : 'sit', 0, expr, true);
  const anim = frames(mount[pose] || mount.stand1);
  if (!anim.length) return rider;
  const total = anim.reduce((t, f) => t + (Number(f.delay) || 100), 0);
  let t = ms % total, index = 0;
  for (let i = 0; i < anim.length; i++) { const d = Number(anim[i].delay) || 100; if (t < d) { index = i; break; } t -= d; }
  const canvases = Object.values(anim[index]).filter(isCanvas);
  if (Math.floor(mountId / 10000) === 190) {
    for (const g of gear) {
      const gf = g?.[mountId]?.[mount[pose] ? pose : 'stand1']?.[index];
      if (gf) canvases.push(...Object.values(gf).filter(isCanvas));
    }
  }
  const ref = canvases.find((c) => c.map?.navel) || canvases[0];
  const navel = ref?.map?.navel || [0, 0];
  const out = [];
  for (const c of canvases) {
    const o = c.origin || [0, 0], n = c.map?.navel;
    const [px, py] = n ? [navel[0] - n[0], navel[1] - n[1]] : [0, 0];   // each part's navel on the same point
    out.push({ node: c, x: px - o[0], y: py - o[1], z: ZINDEX?.get(c.z) ?? 60 });
  }
  const rn = rider.navel || [0, 0], dx = navel[0] - rn[0], dy = navel[1] - rn[1];
  for (const p of rider) out.push({ ...p, x: p.x + dx, y: p.y + dy });
  out.sort((a, b) => b.z - a.z);
  out.brow = rider.brow && [rider.brow[0] + dx, rider.brow[1] + dy];
  out.navel = navel;
  out.pose = pose;
  return out;
}

/** Every canvas a mount can draw, for preloading. */
export function mountCanvases(mount) {
  // a mount is pose / frame / part; a saddle or mount equipment is mount id / pose / frame / part
  const out = [], walk = (n, depth) => {
    for (const [k, v] of Object.entries(n || {})) {
      if (k === 'info' || !v || typeof v !== 'object') continue;
      if (isCanvas(v)) out.push(v); else if (depth < 4) walk(v, depth + 1);
    }
  };
  walk(mount, 0);
  return out;
}

/**
 * whole: snap to the canvas's pixel grid (crisp: whole game pixels at scale 1, finer above it); false lets slow drifts
 * like a ghost's circle move freely.
 */
export function drawParts(ctx, assets, parts, x, y, facingRight, alpha = 1, whole = true, held = null) {
  ctx.save();
  ctx.translate(whole ? snapPx(x) : x, whole ? snapPx(y) : y);
  if (facingRight) ctx.scale(-1, 1);
  if (parts.move) ctx.translate(parts.move[0], parts.move[1]);
  if (parts.flip) ctx.scale(-1, 1);
  if (parts.rotate) ctx.rotate((parts.rotate * Math.PI) / 180);
  if (alpha !== 1) ctx.globalAlpha = alpha;
  // held: the frame's own image, kept by whoever is drawn (it may have gone from the kept ones since)
  const sprite = held || (charSprites && parts.still ? partsSprite(parts, assets) : null);
  if (sprite) ctx.drawImage(sprite.c, sprite.x, sprite.y);
  else {
    for (const p of parts) {
      const s = assets.slice(p.node);   // (its own image, or its place in its file's sheet)
      if (s) ctx.drawImage(s.img, s.x, s.y, s.w, s.h, p.x, p.y, s.w, s.h);
    }
  }
  ctx.restore();
}

/**
 * A character's frame drawn from one image (a Voyage matter, for crowds): its parts, all loaded, put together once at
 * game resolution into a canvas of their own and drawn with one call instead of one a part (about 18). The game's
 * canvas draws game pixels as blocks (no smoothing), so the one image scaled up shows the same pixels. A see-through
 * character (Dark Sight, hidden) is see-through as a whole now rather than part over part. Up to SPRITE_PX pixels
 * are kept, the longest unused going first. A frame wanted on screen now is made on the page, a few ms a frame at
 * most (makeSprite), and a character whose frame isn't made yet keeps its last one up meanwhile (Game.drawChar);
 * frames made ahead of their first use are made off the page's thread where the browser can (framemaker.js).
 *
 * A look's frames are only ever drawn for that look, so they go with it: when its player leaves the map or dresses
 * differently (dropFrames), and everyone's but your own on a new map (dropOtherFrames). Left to fill up instead, a
 * crowd passing through for an hour keeps thousands of images nobody will be drawn from again, and a browser that
 * draws off the page's thread gets slower for every one it holds. What is let go is given back at once (free).
 */
export let charSprites = true;
const SPRITE_PX = 24e6, SPRITE_MS = 3, ARRIVAL_MS = 4;
const sprites = new Map();   // parts -> sprite, the longest unused first
const asking = new Set();    // frames the frame maker has in hand
let spritePx = 0, spent = 0, arriving = 0;   // ms gone this frame on making frame images: for frames drawn, for arrivals
let madeHere = 0, gone = 0;   // for /fps copy: frame images made on the page, and let go, since the page opened
/** /fps sprites: drawn from one image a frame (on) or part by part. */
export function setCharSprites(on) {
  charSprites = !!on;
  if (!charSprites) { for (const [k, v] of sprites) { delete k.sprite; letGo(v); } sprites.clear(); spritePx = 0; }
}
/** A new frame on the screen: frame images may be made again. */
export function spriteFrame() { spent = 0; arriving = 0; }
/** For /fps copy: how many frame images are kept, and their pixels. */
export function spriteStats() { return { on: charSprites, n: sprites.size, px: spritePx, here: madeHere, gone }; }
/** Keeps a frame's image (s.c: a canvas made here, or an image from the frame maker), letting go of the longest unused past SPRITE_PX. */
function keepSprite(parts, s) {
  parts.sprite = s; sprites.set(parts, s); spritePx += s.px;
  while (spritePx > SPRITE_PX && sprites.size > 1) {
    const [k, v] = sprites.entries().next().value;
    sprites.delete(k); delete k.sprite; spritePx -= v.px;
    letGo(v);
  }
}
/**
 * A frame's image is no longer kept. One from the frame maker holds memory the browser is slow to take back by
 * itself, so it is closed: now, or, while someone is still drawn from it (holdFrame), once they aren't.
 */
function letGo(s) {
  s.gone = true; gone++;
  if (!s.held) free(s);
}
/** Gives a frame image's memory back now, not whenever the browser gets round to it: one from the frame maker is closed, a canvas made here emptied. */
function free(s) { if (s.c.close) s.c.close(); else { s.c.width = 0; s.c.height = 0; } }
/** A frame's image goes from the kept ones. */
function drop(parts, s) { sprites.delete(parts); delete parts.sprite; spritePx -= s.px; letGo(s); }
/**
 * A look nobody will be drawn from again (its player left the map, or dresses differently now): its frames' images
 * are let go now, and one the frame maker still has in hand as it comes back. Should the look be drawn again after
 * all (a window still showing it), its frames are made again like any other.
 */
export function dropFrames(look) {
  if (!look?.composed) return;
  for (const parts of look.composed.values()) {
    if (asking.has(parts)) parts.dropped = true;
    if (parts.sprite) drop(parts, parts.sprite);
  }
}
/** A new map: everyone who was on the old one is gone, so every kept frame goes but those of `keep` (your own look). */
export function dropOtherFrames(keep) {
  const mine = new Set(keep?.composed?.values() || []);
  for (const parts of asking) if (!mine.has(parts)) parts.dropped = true;
  for (const [parts, s] of sprites) if (!mine.has(parts)) drop(parts, s);
}
/** `ent` is gone and will not be drawn again: the frame image they were drawn from (holdFrame) is no longer held. */
export function unholdFrame(ent) {
  const s = ent?.wholeSprite;
  if (!s) return;
  ent.wholeSprite = null; ent.wholeParts = null;
  s.held--;
  if (s.gone && !s.held) free(s);
}
/**
 * `ent` is drawn from this frame's image until their next whole frame is ready (Game.drawChar): they keep it
 * themselves, since it may be let go from the kept ones meanwhile, and nobody is ever to go unseen (or be drawn from
 * an image that has been closed) because their next frame isn't ready.
 */
export function holdFrame(ent, parts) {
  const s = parts.sprite, old = ent.wholeSprite;
  ent.wholeParts = parts;
  if (old === s) return;
  if (old) { old.held--; if (old.gone && !old.held) free(old); }
  s.held = (s.held || 0) + 1;
  ent.wholeSprite = s;
}

/**
 * What the frame maker needs to put a frame together: its size, and for each piece the image it is cut from (its
 * file's sheet, or its own image), the rectangle cut out and where it goes. 'no': not a size that is kept. Null: a
 * piece's size isn't known, so it is made on the page.
 */
function frameJob(parts, assets) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const urls = [], index = new Map(), cuts = [];
  for (const p of parts) {
    const n = p.node, sheet = assets.sheetOf(n), at = sheet ? n._at : null;
    const w = at ? at[3] : n._w, h = at ? at[4] : n._h, src = (sheet || n)._canvas;
    if (!(w > 0 && h > 0)) return null;
    let i = index.get(src);
    if (i === undefined) { i = urls.length; urls.push(`${assets.base}/${src}`); index.set(src, i); }
    cuts.push(i, at ? at[1] : 0, at ? at[2] : 0, w, h, p.x, p.y);
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + w); y1 = Math.max(y1, p.y + h);
  }
  const w = Math.ceil(x1 - x0), h = Math.ceil(y1 - y0);
  if (!(w > 0 && h > 0) || w * h > 1e6) return 'no';
  for (let i = 0; i < cuts.length; i += 7) { cuts[i + 5] -= x0; cuts[i + 6] -= y0; }
  return { w, h, x: x0, y: y0, urls, cuts };
}
/**
 * Makes a kept frame's image if it can be made now. 'made': it is there.
 *
 * Mode 'warm' is a frame made ahead of its first use (Game.warmSprites): the frame maker makes those off the page's
 * thread (framemaker.js), 'asked', and nothing is drawn here for them. Every other frame is wanted on
 * screen now and is made here, where its art already is: sent off, it came back a frame or two late (a crowd
 * arriving took half as long again). One made here while the maker has it in hand stays; one the maker can't make
 * is made here from then on.
 *
 * Made here: 'missing': some of its art hasn't loaded (every part is asked for, so what is wanted on screen now loads
 * first). 'wait': this frame's time for making them is used up (the first draw of each part costs, so they are
 * rationed by time, not number): SPRITE_MS for frames as they are drawn, and ARRIVAL_MS of its own for mode 'arrival'
 * (someone waiting to be added: they don't queue behind what is drawn); mode 'force' makes it anyway, as while a map
 * loads and nothing is on screen.
 *
 * 'no': not a frame that is kept (an expression, a rider), too big, or /fps sprites is off.
 */
export function makeSprite(parts, assets, mode = '') {
  if (!charSprites || !parts?.still) return 'no';
  if (parts.sprite) return 'made';
  if (mode === 'warm') {
    if (parts.asked) return 'asked';
    if (!parts.here && frameMaker.on) {
      const job = frameJob(parts, assets);
      if (job === 'no') return 'no';
      if (job) {
        parts.asked = true; asking.add(parts);
        frameMaker.ask(job, (image) => {
          const dropped = parts.dropped;
          parts.asked = false; parts.dropped = false; asking.delete(parts);
          if (!image) parts.here = true;   // (it couldn't be made there: here, the next time it is wanted)
          else if (!charSprites || parts.sprite || dropped) image.close();   // switched off, made here meanwhile, or its look is gone
          else keepSprite(parts, { c: image, x: job.x, y: job.y, px: job.w * job.h });
        });
        return 'asked';
      }
    }
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, missing = false;
  for (const p of parts) {
    const s = assets.slice(p.node);
    if (!s) { missing = true; continue; }
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + s.w); y1 = Math.max(y1, p.y + s.h);
  }
  if (missing) return 'missing';
  if (mode !== 'force' && (mode === 'arrival' ? arriving >= ARRIVAL_MS : spent >= SPRITE_MS)) return 'wait';
  const w = Math.ceil(x1 - x0), h = Math.ceil(y1 - y0);
  if (!(w > 0 && h > 0) || w * h > 1e6) return 'no';
  const t0 = performance.now();
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const o = c.getContext('2d');
  for (const p of parts) { const s = assets.slice(p.node); o.drawImage(s.img, s.x, s.y, s.w, s.h, p.x - x0, p.y - y0, s.w, s.h); }
  keepSprite(parts, { c, x: x0, y: y0, px: w * h }); madeHere++;
  if (mode === 'arrival') arriving += performance.now() - t0; else spent += performance.now() - t0;
  return 'made';
}
function partsSprite(parts, assets) {
  const s = parts.sprite;
  if (s) { sprites.delete(parts); sprites.set(parts, s); return s; }   // (used: to the back of the queue to go)
  return makeSprite(parts, assets) === 'made' ? parts.sprite : null;
}

/** Every canvas this look can draw for the given actions, for preloading. */
export function lookCanvases(look, actions) {
  const out = [];
  for (const a of actions) {
    for (let f = 0; f < look.frameCount(a); f++) for (const p of look.compose(a, f)) out.push(p.node);
  }
  return out;
}
