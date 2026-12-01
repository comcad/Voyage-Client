/**
 * Animation over numbered canvas frames, each with its own delay: what sprites, effects and map objects play.
 */
import { isCanvas, frames } from '../data/assets.js';

/**
 * Animation over numbered canvas frames, each with its own `delay`.
 * Frames may fade: alpha goes from `a0` to `a1` (0-255) across the frame's delay, and zoom from `z0` to `z1` (%).
 * A last frame without a delay is held as its fade ends (e.g. the title logo fades in once and stays); played once,
 * one that fades out to nothing ends there.
 */
export class Anim {
  constructor(node, loop = true) {
    this.frames = isCanvas(node) ? [node] : frames(node).filter(isCanvas);
    this.loop = loop; this.i = 0; this.t = 0; this.done = false;
    this.repeat = 0; this.loops = 0;   // repeat > 0: a looping animation plays that many times, then holds its last frame
    this.defaultDelay = 100;   // for frames without a delay (an NPC's is 180, set by Life)
    this.blend = !!node?.blend; // additive ("lighter") blending, used by some UI effects
    const last = this.frames[this.frames.length - 1];
    // only fades hold: plain looping animations often omit delay and rely on the default
    this.holdLast = this.frames.length > 1 && last && last.delay === undefined && (last.a0 !== undefined || last.a1 !== undefined);
  }
  get node() { return this.frames[this.i]; }
  get alpha() {
    const f = this.node;
    if (!f || (f.a0 === undefined && f.a1 === undefined)) return 1;
    const a0 = f.a0 ?? 255, a1 = f.a1 ?? a0;
    const k = Math.min(1, this.t / (f.delay || this.defaultDelay));
    return Math.max(0, Math.min(1, (a0 + (a1 - a0) * k) / 255));
  }
  /** Zoom: from `z0` to `z1` percent across the frame's delay (1 = actual size). */
  get zoom() {
    const f = this.node;
    if (!f || (f.z0 === undefined && f.z1 === undefined)) return 1;
    const z0 = f.z0 ?? 100, z1 = f.z1 ?? z0;
    const k = Math.min(1, this.t / (f.delay || this.defaultDelay));
    return Math.max(0, (z0 + (z1 - z0) * k) / 100);
  }
  update(dtMs) {
    // a single still frame only moves on when it plays once (then it ends after its delay, e.g. a
    // one-frame swing trail or death), a looping one just stays
    if (this.done || (this.frames.length < 2 && this.loop) || !this.frames.length) return;
    this.t += dtMs;
    while (this.t >= (this.node.delay || this.defaultDelay)) {
      // a held last frame stays as its fade left it (not started over: Focus's fade-out pulsed for ever); one played
      // once that fades out to nothing is over
      if (this.holdLast && this.i === this.frames.length - 1) {
        const f = this.node;
        if (!this.loop && (f.a1 ?? f.a0 ?? 255) === 0) { this.done = true; return; }
        this.t = f.delay || this.defaultDelay; return;
      }
      this.t -= this.node.delay || this.defaultDelay;
      if (this.i + 1 < this.frames.length) this.i++;
      else if (this.loop && !(this.repeat > 0 && ++this.loops >= this.repeat)) this.i = 0;
      else { this.done = true; return; }
    }
  }
  reset() { this.i = 0; this.t = 0; this.done = false; this.loops = 0; }
}
