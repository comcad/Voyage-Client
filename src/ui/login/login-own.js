import { config } from '../../app/config.js';
import { placesOf, beginPlaces, endPlaces, asOwn } from '../kit/lookplaces.js';
import { STEP_AT, W, H, viewOf, screenOf, hasSky, hasScenery, drawBehind, drawItems, boxOf } from './login-art.js';

/**
 * A login screen made in the editor (UI/CustomLogin.img in the customs folder): what it has of its own beside the
 * changed pictures of the login's files, which come in as any customs file does. With no such file there is none of
 * this. Its colours are swapped by ui/kit/look.js.
 */
const FILE = 'UI/CustomLogin.img';
export async function ownLogin(assets) {
  if (!config.custom?.[FILE]) return null;
  const t = await assets.json(FILE).catch(() => null);
  return t && typeof t === 'object' ? new OwnLogin(t, assets) : null;
}

class OwnLogin {
  constructor(t, assets) {
    this.t = t; this.assets = assets; this.image = (n) => assets.image(n); this.t0 = performance.now(); this.view = viewOf(t);
    this.steps = Object.entries(STEP_AT).map(([step, y]) => ({ name: step, y, s: screenOf(t.screens, step) }));
  }
  get music() { return this.t.music; }
  get version() { return this.t.version !== false; }
  now() { return performance.now() - this.t0; }
  /** The pictures of the first screen are brought in before it shows; the others' come after. */
  async load() {
    const of = (s) => (s ? [s.back, ...s.pictures.flatMap((i) => Object.values(i.frames || {}))].filter((n) => n?._canvas) : []);
    await this.assets.preload(of(this.steps[0].s));
    this.assets.preload(this.steps.slice(1).flatMap(({ s }) => of(s)));
  }
  /** The screens in view with the camera at camY: { s, name, step: where it is in the scene, y: how far down the canvas it begins }. */
  inView(camY) { const { h } = this.view; return this.steps.map(({ s, y, name }) => ({ s, name, step: y, y: Math.round((y - camY) / H * h) })).filter(({ y }) => y > -h && y < h); }
  /** Draws in each screen in view, from its top left corner and no further than its edges. */
  each(ctx, camY, draw) { const { w, h } = this.view; for (const v of this.inView(camY)) { ctx.save(); ctx.beginPath(); ctx.rect(0, v.y, w, h); ctx.clip(); ctx.translate(0, v.y); draw(v); ctx.restore(); } }
  at(ctx, camY, draw) { this.each(ctx, camY, ({ s }) => { if (s) draw(s); }); }
  behind(ctx, camY) {
    this.at(ctx, camY, (s) => {
      if (!s.back) { drawBehind(ctx, s, this.image, this.view); return; }
      // (made as large as the screen once, not again every frame)
      if (!s.made && this.image(s.back)) s.made = this.sheet((g) => drawBehind(g, s, this.image, this.view));
      if (s.made) ctx.drawImage(s.made, 0, 0);
    });
  }
  /** A picture as large as the screen. */
  sheet(draw) { const c = document.createElement('canvas'); c.width = this.view.w; c.height = this.view.h; draw(c.getContext('2d')); return c; }
  items(ctx, camY, layer) { const t = this.now(); this.each(ctx, camY, ({ s, name }) => { if (s) drawItems(ctx, s, layer, t, this.image, this.view, (i, draw) => asOwn(`Login.${name}`, i.id, draw)); }); }
  /** Draws the game's sky (or its signs) only on the screens that have it. */
  theirs(ctx, camY, sky, draw) {
    const all = this.inView(camY), some = all.filter(({ s }) => (sky ? hasSky(s) : hasScenery(s)));
    if (!some.length) return;
    // (one with things of the scene's moved or hidden is drawn by itself, by its rules)
    if (some.some((v) => placesOf(`Login.${v.name}`))) {
      this.each(ctx, camY, (v) => { if (!some.some((q) => q.step === v.step)) return; beginPlaces(`Login.${v.name}`, ctx, { x: 0, y: 0, w: W, h: H }); try { draw(v.step); } finally { endPlaces(); } });
      return;
    }
    if (some.length === all.length) { draw(); return; }
    ctx.save(); ctx.beginPath(); for (const { y } of some) ctx.rect(0, y, this.view.w, this.view.h); ctx.clip(); draw(); ctx.restore();
  }
  /** How far one of a step's boxes was moved: [right, down]. */
  box(step, name) { const b = this.steps[Object.keys(STEP_AT).indexOf(step)]?.s?.boxes[name]; return Array.isArray(b) && b.every(Number.isFinite) ? b : [0, 0]; }
  /** The address of the picture under a point, if it has one. */
  linkAt(ctx, camY, x, y) {
    const v = this.inView(camY).find((q) => q.y === 0), t = this.now();
    for (const i of (v?.s?.pictures || []).slice().reverse()) { if (i.hide || !/^https?:\/\//.test(i.link || '')) continue; const b = boxOf(ctx, i, t, this.view); if (b && x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h) return i.link; }
    return null;
  }
  /** A login of another size than the game's: how large it is on the window. */
  fit(root, canvas) {
    const { w, h } = this.view;
    canvas.width = w; canvas.height = h;
    if (w === W && h === H) return;
    root.style.setProperty('--login-w', `min(100vw, calc(var(--screen-h) * ${w} / ${h}))`);
    Object.assign(canvas.style, { height: `calc(var(--login-w) * ${h} / ${w})`, imageRendering: 'auto' });
  }
  /** What is around the login on a window of another shape. */
  around(root) {
    const a = this.t.around;
    if (!a) return;
    if (typeof a.colour === 'string') root.style.backgroundColor = a.colour;
    if (a.picture?._canvas) Object.assign(root.style, { backgroundImage: `url("${this.assets.instead?.(a.picture._canvas) || `${this.assets.base}/${a.picture._canvas}?v=${encodeURIComponent(config.custom[FILE])}`}")`, backgroundPosition: 'center', backgroundRepeat: a.fit === 'tile' ? 'repeat' : 'no-repeat', backgroundSize: { stretch: '100% 100%', whole: 'contain', tile: 'auto' }[a.fit] || 'cover' });
  }
}
