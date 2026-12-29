/**
 * Event maps and their games: the wedding hall, the Witch Tower, the Monster Carnival, the Dojo and Rock-Paper-Scissors.
 *
 * These are Game's own methods, kept in a class of their own by subject: game.js copies them onto
 * Game, so `this` in them is the game.
 */
import { Anim } from '../world/anim.js';
import { localTalk, NpcDialog } from '../ui/npc/dialogs.js';
import { CODE_TO_SC } from '../input/keymap.js';
import { RpsWin, RPS_TEXT } from '../ui/events/rps.js';
import { frames } from '../data/assets.js';
import { music } from '../data/audio.js';
import { snapPx } from '../render/view.js';
import { WitchTowerScore } from './fieldmodes.js';

export class GameEvents {
  /** WITCH_TOWER_SCORE: only on a Witch Tower map (fieldType 21); the first one opens the key count. */
  async onWitchTowerScore(score) {
    if (Number(this.map?.info?.fieldType) !== 21) return;
    const map = this.map, w = await (this.witchTowerLoad ??= new WitchTowerScore(this).load());
    if (this.map !== map) return;
    this.witchTower = w; w.score = score;
  }

  /** The chapel (680000110, its officiant 9201011) or the cathedral (680000210, 9201002), on their wedding field. */
  weddingHall() {
    const id = this.map?.id;
    if (Number(this.map?.info?.fieldType) !== 60) return null;
    return id === 680000110 ? { npc: 9201011, bgm: 'BgmGL/chapel', cathedral: false } : id === 680000210 ? { npc: 9201002, bgm: 'BgmGL/cathedral', cathedral: true } : null;
  }
  /** Closes the ceremony's dialog still up from the last step, as with its Next (yes / no: No). */
  closeWeddingDialog(next = true) {
    const d = this.weddingDlg;
    this.weddingDlg = null;
    if (!d || !this.windows.order.includes(d)) return;
    this.windows.close(d);
    d.done?.({ action: next ? 1 : 0 });
  }
  /**
   * WEDDING_PROGRESS, in a wedding hall: the step and the couple. Step 0 starts the hall's music and clears the last
   * ending. In the cathedral at step 2 a guest is asked "Do you want to bless this couple?" (yes: WEDDING_TALK_MORE)
   * and the couple see nothing; any other step shows everyone the officiant's line (String/Npc.img/<npc>/wedding<step>),
   * and when the couple close it they send WEDDING_TALK with the step.
   */
  async weddingProgress(step, groom, bride) {
    const hall = this.weddingHall();
    if (!hall) return;
    this.closeWeddingDialog(false);
    this.wedding = { step, groom, bride };
    if (step === 0) { this.weddingFx = null; this.fieldBgm = hall.bgm; music.play(hall.bgm); }
    const me = this.player?.id, couple = me === groom || me === bride;
    if (hall.cathedral && step === 2) {
      if (couple) return;
      const asked = localTalk(this.windows, hall.npc, 'Do you want to bless this couple?', ['Yes', 'No']);
      this.weddingDlg = this.windows.order.findLast((w) => w instanceof NpcDialog) || null;
      if ((await asked) === 'Yes') this.net?.weddingBless();
      return;
    }
    const text = (await this.assets.json('String/Npc.img'))?.[hall.npc]?.[`wedding${step}`];
    if (!text) return;
    const said = localTalk(this.windows, hall.npc, text, ['Next']);
    this.weddingDlg = this.windows.order.findLast((w) => w instanceof NpcDialog) || null;
    await said;
    if (couple) this.net?.weddingTalk(step);
  }
  /**
   * WEDDING_CEREMONY_END: the officiant's line still up closes (a yes / no stays), and Effect/BasicEff.img/Wedding
   * plays between the groom and the bride, following them, until the next ceremony starts or you leave.
   */
  weddingEnd() {
    const d = this.weddingDlg;
    if (d && d.d?.type === 0) this.closeWeddingDialog(true);
    const w = this.wedding, node = this.vfx?.E?.Wedding;
    if (!w || !node || !this.weddingHall()) return;
    this.assets.preload(frames(node));
    this.weddingFx = { anim: new Anim(node, true) };
  }
  /** The wedding's ending between the couple (both must be here). */
  drawWeddingFx(ctx, cam, dt) {
    const fx = this.weddingFx, w = this.wedding;
    if (!fx || !w || !this.weddingHall()) { this.weddingFx = null; return; }
    const who = (id) => (id === this.player?.id ? this.player : this.others.get(id));
    const a = who(w.groom), b = who(w.bride);
    if (!a || !b) return;
    fx.anim.update(dt * 1000);
    const n = fx.anim.node, img = n && this.assets.image(n);
    if (!img) return;
    const o = n.origin || [0, 0], x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    ctx.drawImage(img, snapPx(x - o[0] - cam.x), snapPx(y - o[1] - cam.y));
  }
  /**
   * Mu Lung Dojo (fieldType 14) with full energy (10000): Ctrl and Alt pressed one after the other casts a Dojo skill
   * by the arrow held: Up Bamboo Rain (1009), Left Invincibility (1010), Right Power Explosion (1011), for your job.
   * The first of the two is held back until the next key, or 50ms; anything else lets it through.
   * True when the press is held back or taken.
   */
  dojoKey(k, down) {
    const sc = CODE_TO_SC[k], mod = sc === 0x1d || sc === 0x38, prev = this.dojoMod;
    this.dojoMod = null;
    const on = [14, 23].includes(Number(this.map?.info?.fieldType)) && (this.dojoEnergy || 0) >= 10000 && this.player && !this.dead;
    if (on && down && mod) {
      if (prev && CODE_TO_SC[prev.k] !== sc) return this.dojoSkill();
      this.dojoMod = { k, t: performance.now() };
      return true;
    }
    if (prev) this.input.inject(prev.k, !(!down && prev.k === k));
    return false;
  }
  /** The Dojo skill for the arrow held (none: nothing). */
  dojoSkill() {
    const inp = this.input, base = this.jobSkillBase() * 10000;
    const id = inp.is('up') ? base + 1009 : inp.is('left') ? base + 1010 : inp.is('right') ? base + 1011 : 0;
    if (!id) return false;
    this.skillKeyPressed = true;
    this.useSkill(id);
    this.skillKeyPressed = false;
    return true;
  }
  /**
   * RPS_GAME: 8 opens Rock-Paper-Scissors for an NPC (its notice first, then the window, not while one is open);
   * 6, 7 and 9-14 only reach an open window. Anything else is ignored.
   */
  async rpsGame(mode, d) {
    if (mode < 6 || mode > 14) return;
    const open = this.rps && this.windows.order.includes(this.rps) ? this.rps : null;
    if (mode === 8) {
      if (open) return;
      await localTalk(this.windows, d.npc, RPS_TEXT.notice, ['OK']);
      const w = new RpsWin(this.windows, d.npc);
      await this.assets.preload(w.frames());
      this.rps = this.windows.show(w, null);
      return;
    }
    open?.game(mode, d);
  }
  /**
   * Its attack lands (attackAfter into it): if you are in reach then, it hurts you - straight away, or for a ball
   * (type 2) when the ball, flying from its start point, reaches you. Whoever controls the monster, each client
   * checks itself, as in the original.
   */
  setCarnivalTeam(team) { this.carnivalTeam = team; }
  /** The Monster Carnival team (0 red, 1 blue) someone wears the tag of, on its fields (types 10, 11, 15); or null. */
  carnivalTag(ent, local) {
    if (![10, 11, 15].includes(Number(this.map?.info?.fieldType))) return null;
    const team = local ? this.carnivalTeam : ent.team;
    return team === 0 || team === 1 ? team : null;
  }
  /** A monster on your Monster Carnival team: your attacks pass it by, and it is drawn half see-through. */
  carnivalAlly(m) {
    const type = Number(this.map?.info?.fieldType);
    return (type === 10 || type === 15) && this.carnivalTeam !== undefined && m.team === this.carnivalTeam;
  }
}
