/**
 * The Cash Shop's small dialogs: notices and alerts, gift and wish-gift forms, the item search, partner and coupon boxes,
 * name and world transfer.
 */
import { uiText } from '../../kit/wzui.js';
import { Win, allCanvases } from '../../kit/win.js';
import { UI_W, UI_H } from '../../../render/view.js';
import { isMesoSN, clipText } from './shared.js';
import { editBox, placeBox, ComboBox } from '../../kit/inputs.js';

/**
 * The purchase dialog, CSNotice/0 (286 wide), centred: item rows (icon, name, "3100 NX"), the message, then the
 * three wallet checkboxes (Maple Points, NX Prepaid, NX Credit; only those that can pay are enabled, and a lone
 * one is ticked) and OK / Cancel. Mode 0 buy, 1 several items, 2 gift, 3 no items.
 */
export class CsNoticeDialog extends Win {
  constructor(shop, { mode, items, text, wallets }, done) {
    const mgr = shop.mgr, n = items.length;
    const H = mode === 3 ? 170 : 40 * n + [156, 175, 194][mode];
    super(mgr, null, Math.round((UI_W - 286) / 2), Math.round((UI_H - H) / 2));
    this.buttons = [];
    this.shop = shop; this.mode = mode; this.items = items; this.message = text; this.wallets = wallets; this.done = done;
    this.w = 286; this.h = H; this.modal = true;
    this.boxes = [[2, H - 95], [4, H - 80], [1, H - 65]];
    const allowed = this.boxes.filter(([bit]) => wallets & bit);
    this.picked = new Set(allowed.length === 1 ? [allowed[0][0]] : []);
    this.button(mgr.B.BtOK2, 157, H - 37, () => this.ok());
    this.button(mgr.B.BtCancel2, 207, H - 37, () => this.finish(0));
  }
  ok() {
    if (!this.wallets) { this.finish(true); return; }
    if (this.picked.size !== 1) { this.alert('You should choose only one\nof the three options.'); return; }
    this.finish([...this.picked][0]);
  }
  finish(v) { if (this.answered) return; this.answered = true; this.mgr.close(this); this.done(v); }
  key(e) { if (e.key === 'Enter') this.ok(); else if (e.key === 'Escape') this.finish(0); }
  down(lx, ly) {
    for (const [bit, y] of this.boxes) {
      if (!(this.wallets & bit) || lx < 25 || lx >= 185 || ly < y - 1 || ly >= y + 14) continue;
      if (this.picked.has(bit)) this.picked.delete(bit); else this.picked.add(bit);
    }
  }
  body(ctx) {
    const m = this.mgr, im = (n) => m.image(n), P = this.shop.C.CSNotice[0], H = this.h, n = this.items.length;
    const put = (node, y, h) => { const img = im(node); if (img) ctx.drawImage(img, 0, y, img.width, h ?? img.height); };
    put(P[0], 0);
    for (let i = 0; i < n; i++) put(P[1], 21 + 40 * i);
    // no items: rows of 3 from the top; else 2 under the items and 3 once, plus once per mode; then 4 at H - 111
    if (this.mode === 3) for (let y = 21; y < H - 111; y += 19) put(P[3], y);
    else {
      put(P[2], 21 + 40 * n);
      for (let i = 0; i <= this.mode; i++) put(P[3], 26 + 40 * n + 19 * i);
    }
    put(P[4], H - 111);
    this.items.forEach((c, i) => {
      const icon = m.icon(c.ItemId);
      if (icon) m.drawIcon(ctx, icon, 22, 21 + 40 * i + 4);
      uiText(ctx, clipText(ctx, this.shop.nameOf(c), 200), 63, 27 + 40 * i - 4, { color: '#fff' });
      uiText(ctx, isMesoSN(c.SN) ? `${c.Price} mesos` : `${c.Price} NX`, 63, 43 + 40 * i - 4, { color: '#fff' });
    });
    const lines = String(this.message).split('\n').length;
    const start = H - (this.mode === 3 && lines === 3 ? 152 : [123, 142, 158, 144][this.mode]);
    String(this.message).split('\n').forEach((line, i) => uiText(ctx, line, 143, start + i * 16, { color: '#fff', align: 'center' }));
    if (this.wallets) {
      for (const [bit, y] of this.boxes) {
        const on = this.picked.has(bit), enabled = !!(this.wallets & bit);
        const img = im(m.B.CheckBox[enabled ? (on ? 1 : 0) : (on ? 3 : 2)]) || im(m.B.CheckBox[on ? 1 : 0]);
        if (img) ctx.drawImage(img, 27, y + 1);
      }
    }
  }
}

/**
 * A Cash Shop message box from CSNotice/4: the blue panel (top, a stretched middle, the rounded bottom from the
 * first 12 rows of 4/4) round the centred text, then 4/4's grey band (its last 42 rows) with OK (and CANCEL).
 */
/**
 * The wish-list gift's message (CashShop.img/CSNotice/2, 266x142, centred): the receiver's name at (84, 25), two
 * message lines of 34 letters (72 at most in all) and OK / Cancel. The lines and buttons sit as in CSGift, whose art
 * is the same 27px lower.
 */
export class CsWishGiftDialog extends Win {
  constructor(shop, to, done) {
    const mgr = shop.mgr, N = shop.C.CSNotice?.[2] || shop.C.CSNotice?.['2'];
    super(mgr, N?.backgrnd, (UI_W - 266) >> 1, (UI_H - 142) >> 1);
    this.buttons = [];
    this.shop = shop; this.to = to; this.done = done; this.w = 266; this.h = 142; this.modal = true;
    this.lines = [editBox(shop, 210, 13, 34), editBox(shop, 210, 13, 34)];
    this.focus = this.lines[0];
    this.lines.forEach((f, i) => {
      f.el.addEventListener('focus', () => { this.focus = f; });
      f.el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Tab') { e.preventDefault(); this.lines[1 - i].focus(); }
      });
    });
    this.button(mgr.B.BtOK2, 168, 112, () => this.ok());
    this.button(mgr.B.BtCancel2, 210, 112, () => this.finish(null));
  }
  async ok() {
    const l1 = this.lines[0].value.trim(), l2 = this.lines[1].value.trim(), message = `${l1}\n${l2}`;
    if ((await this.shop.g.cursed(l1)) || (await this.shop.g.cursed(l2))) { this.shop.alert('Cursing is not allowed.'); return; }
    if (!l1 && !l2) { this.shop.alert('Please enter the message.'); return; }
    if (message.length > 72) { this.shop.alert('The message can be no longer than 72 characters long.'); return; }
    this.finish(message);
  }
  finish(v) { if (this.answered) return; this.answered = true; for (const f of this.lines) f.remove(); this.mgr.close(this); this.done(v); }
  /** Enter on the first line moves to an empty second one; otherwise it sends. */
  key(e) {
    if (e.key === 'Escape') { this.finish(null); return; }
    if (e.key !== 'Enter') return;
    if (this.focus === this.lines[0] && !this.lines[1].value) this.lines[1].focus();
    else this.ok();
  }
  body(ctx) {
    placeBox(this, this.lines[0], 26, 49); placeBox(this, this.lines[1], 26, 65);
    if (!this.focused) { this.focused = true; setTimeout(() => this.lines[0].focus(), 0); }
    uiText(ctx, this.to, 84, 25, { color: '#000', size: 12 });
    // the art's "Enter your message here." sits on the first line: covered once there is a message
    if (this.lines.some((f) => f.value)) { ctx.fillStyle = '#fff'; ctx.fillRect(22, 46, 220, 17); }
  }
}

/**
 * A gift's thank-you note (CashShop.img/CSNotice/3, 266x250, centred): the item at twice its size on the white box,
 * standing on (26, 88); its name in black and the sender in blue, centred in 134px from x 103, at y 26 / 53 (both
 * lost: taken from the values pushed before the width call); "sent you a present." in white at (107, 71); the gift's
 * message, split at its first line break, at (25, 105) / (25, 121); the reply box (25, 174), 210 wide and up to 200
 * long; OK (203, 220). OK checks the reply for curses and answers with it (an empty one too); Esc leaves it unanswered.
 */
export class CsGiftNoteDialog extends Win {
  constructor(shop, g, done) {
    const mgr = shop.mgr, N = shop.C.CSNotice?.[3] || shop.C.CSNotice?.['3'];
    super(mgr, N?.backgrnd, (UI_W - 266) >> 1, (UI_H - 250) >> 1);
    this.buttons = []; this.closeBtn = null;
    this.shop = shop; this.gift = g; this.done = done; this.w = 266; this.h = 250; this.modal = true;
    this.box = editBox(shop, 210, 13, 200);
    this.box.el.addEventListener('keydown', (e) => e.stopPropagation());
    this.button(mgr.B.BtOK2, 203, 220, () => this.ok());
    const msg = String(g.message || ''), at = msg.indexOf('\n');
    this.msg = at < 0 ? [msg, ''] : [msg.slice(0, at).replace(/\r$/, ''), msg.slice(at + 1)];
  }
  async ok() {
    const t = this.box.value;
    if (t.length > 200) return;
    if (await this.shop.g.cursed(t)) { this.shop.alert('Cursing is not allowed.'); return; }
    this.finish(t);
  }
  finish(v) { if (this.answered) return; this.answered = true; this.box.remove(); this.mgr.close(this); this.done(v); }
  key(e) { if (e.key === 'Escape') this.finish(null); else if (e.key === 'Enter') this.ok(); }
  body(ctx) {
    placeBox(this, this.box, 25, 174);
    if (!this.focused) { this.focused = true; setTimeout(() => this.box.focus(), 0); }
    this.shop.drawBigIcon(ctx, { ItemId: this.gift.itemId }, 26, 88);
    const centred = (t, y, color) => {
      ctx.save(); ctx.font = '12px Arial'; const w = Math.min(134, ctx.measureText(t).width); ctx.beginPath(); ctx.rect(103, y - 2, 134, 18); ctx.clip();
      uiText(ctx, t, ((134 - Math.round(w)) >> 1) + 103, y, { color, size: 12 }); ctx.restore();
    };
    centred(this.mgr.itemName(this.gift.itemId) || '', 26, '#000');
    centred(this.gift.from || '', 53, '#2000ff');
    uiText(ctx, 'sent you a present.', 107, 71, { color: '#fff', size: 12 });
    this.msg.forEach((l, i) => { ctx.save(); ctx.beginPath(); ctx.rect(25, 103 + 16 * i, 216, 16); ctx.clip(); uiText(ctx, l, 25, 105 + 16 * i, { color: '#000', size: 12 }); ctx.restore(); });
  }
}

/**
 * SEARCH ITEM's pop-up (CSItemSearch/PopUp, 265x135, centred): the item name box at (103, 27) 140x16, the price
 * range combo box at (103, 52) 140x16 (blank, then each CSItemSearch/Price range as "%d ~ %d") and OK / CANCEL.
 * Tab moves between the name and the combo box, Enter is OK and Escape CANCEL. Resolves with { name, range } or null.
 */
export class SearchPopup extends Win {
  constructor(shop, done) {
    const P = shop.C.CSItemSearch.PopUp, mgr = shop.mgr;
    super(mgr, P.backgrnd, (UI_W - 265) >> 1, (UI_H - 135) >> 1);
    this.buttons = [];
    this.shop = shop; this.done = done; this.w = 265; this.h = 135; this.modal = true; this.mouse = { x: -1, y: -1 };
    this.ranges = Object.values(shop.C.CSItemSearch.Price || {}).map((r) => [Number(r[0]), Number(r[1])]);
    this.combo = new ComboBox(mgr, mgr.B.ComboBox4, 103, 52, 140, 16, ['', ...this.ranges.map(([a, b]) => `${a} ~ ${b}`)],
      { back: '#eeeeee', hover: '#a5a198', frame: '#999999' });
    this.focus = 'name';
    this.field = editBox(shop, 140, 16, 0xffff);
    this.field.el.addEventListener('focus', () => { this.focus = 'name'; this.combo.open = false; });
    this.field.el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Tab') { e.preventDefault(); this.focusCombo(); }
    });
    this.button(mgr.B.BtOK2, 58, 104, () => this.finish(true));
    this.cancel = this.button(mgr.B.BtCancel2, 159, 104, () => this.finish(false));
  }
  frames() { return [this.bg, ...allCanvases(this.mgr.B.ComboBox4), ...this.buttons.flatMap((b) => b.frames())]; }
  focusCombo() { this.focus = 'combo'; this.field.el.blur(); }
  finish(ok) {
    if (this.answered) return;
    this.answered = true; this.field.remove(); this.mgr.close(this);
    this.done(ok ? { name: this.field.value.trim(), range: this.ranges[this.combo.value - 1] || null } : null);
  }
  key(e) {
    if (e.key === 'Enter' && this.focus === 'combo' && this.combo.key('Enter')) return;
    if (e.key === 'Enter') this.finish(true); else if (e.key === 'Escape') this.finish(false);
  }
  /** The other keys while the combo box has the focus (the name box takes its own). */
  keys(e) {
    if (this.focus !== 'combo') return false;
    if (e.key === 'Tab') { this.combo.open = false; this.field.focus(); return true; }
    return this.combo.key(e.key);
  }
  down(lx, ly) {
    const c = this.combo;
    if (c.inList(lx, ly)) return;
    if (c.inBox(lx, ly)) { this.focusCombo(); c.toggle(); return; }
    c.open = false;
  }
  dblclick(lx, ly) { this.down(lx, ly); }
  move(lx, ly) { this.mouse = { x: lx, y: ly }; this.combo.move(lx, ly); }
  up() {
    const c = this.combo, { x, y } = this.mouse;
    if (c.inList(x, y)) { c.pick(c.rowAt(y)); this.focus = 'combo'; }
  }
  body(ctx) {
    placeBox(this, this.field, 103, 27);
    if (!this.focused) { this.focused = true; setTimeout(() => this.field.focus(), 0); }
    this.combo.draw(ctx);
    // the open list lies over CANCEL and below the pop-up's bottom edge, and takes the clicks there
    this.h = this.combo.open ? Math.max(135, this.combo.listY + this.combo.listH) : 135;
    this.cancel.visible = !this.combo.open;
  }
  draw(ctx) {
    super.draw(ctx);
    ctx.save(); ctx.translate(this.x, this.y); this.combo.drawList(ctx); ctx.restore();
  }
}

/**
 * A ring's partner (CSNotice/2/backgrnd, 266x142, centred): after "To :" the name box at (84, 25) 122x13 (12
 * letters), the message on two lines at (26, 49) and (26, 65), 210x13 (34 letters each), OK at (168, 112) and
 * CANCEL at (210, 112). A faint "Please enter a message." sits at (55, 50) while both lines are empty and neither
 * has the focus. Enter in the name goes on to an empty first line, in the first line to an empty second line, and
 * is OK otherwise. Resolves with { to, message } (the two lines joined by a line break) or null.
 */
export class CsPartnerDialog extends Win {
  constructor(shop, done) {
    const mgr = shop.mgr;
    super(mgr, shop.C.CSNotice[2].backgrnd, (UI_W - 266) >> 1, (UI_H - 142) >> 1);
    this.buttons = [];
    this.shop = shop; this.done = done; this.w = 266; this.h = 142; this.modal = true;
    this.fields = [editBox(shop, 122, 13, 12), editBox(shop, 210, 13, 34), editBox(shop, 210, 13, 34)];
    [this.to, this.line1, this.line2] = this.fields;
    this.focus = this.to;
    this.fields.forEach((f, i) => {
      f.el.addEventListener('focus', () => { this.focus = f; });
      f.el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Tab') { e.preventDefault(); this.fields[(i + (e.shiftKey ? 2 : 1)) % 3].focus(); }
      });
    });
    this.button(mgr.B.BtOK2, 168, 112, () => this.ok());
    this.button(mgr.B.BtCancel2, 210, 112, () => this.finish(null));
  }
  frames() { return [this.bg, ...this.buttons.flatMap((b) => b.frames())]; }
  say(text) { this.shop.alert(text); }
  async ok() {
    const to = this.to.value.trim(), l1 = this.line1.value.trim(), l2 = this.line2.value.trim();
    if (to.length < 4 || to.length > 12) { this.say('Please enter the name of \nthe receiving character.'); return; }
    if (to.toLowerCase() === (this.shop.g.player?.name || '').toLowerCase()) { this.say('You cannot send gifts to yourself.'); return; }
    if ((await this.shop.g.cursed(l1)) || (await this.shop.g.cursed(l2))) { this.say('Cursing is not allowed.'); return; }
    if (!l1 && !l2) { this.say('Please enter the message.'); return; }
    const message = `${l1}\n${l2}`;
    if (message.length > 72) { this.say('The message can be no longer than 72 characters long.'); return; }
    this.finish({ to, message });
  }
  finish(v) { if (this.answered) return; this.answered = true; for (const f of this.fields) f.remove(); this.mgr.close(this); this.done(v); }
  key(e) {
    if (e.key === 'Escape') { this.finish(null); return; }
    if (e.key !== 'Enter') return;
    if (this.focus === this.to && !this.line1.value) this.line1.focus();
    else if (this.focus === this.line1 && !this.line2.value) this.line2.focus();
    else this.ok();
  }
  body(ctx) {
    placeBox(this, this.to, 84, 25); placeBox(this, this.line1, 26, 49); placeBox(this, this.line2, 26, 65);
    if (!this.focused) { this.focused = true; setTimeout(() => this.to.focus(), 0); }
    if (this.focus !== this.line1 && this.focus !== this.line2 && !this.line1.value.trim() && !this.line2.value.trim()) {
      ctx.save(); ctx.globalAlpha = 0x37 / 255;
      uiText(ctx, 'Please enter a message.', 55, 50, { color: '#000' });
      ctx.restore();
    }
  }
}

/**
 * The coupon dialog (UIWindow.img/Coupon/backgrnd, 266x125, centred): the code box at (17, 53) 230x15 (32
 * letters, a "-" typed at the end is dropped), OK at (159, 95) and CANCEL at (209, 95). Resolves with the code or null.
 */
export class CouponDialog extends Win {
  constructor(shop, done) {
    const mgr = shop.mgr;
    super(mgr, mgr.W.Coupon.backgrnd, (UI_W - 266) >> 1, (UI_H - 125) >> 1);
    this.buttons = [];
    this.shop = shop; this.done = done; this.w = 266; this.h = 125; this.modal = true;
    this.field = editBox(shop, 230, 15, 32, 1);
    this.field.el.addEventListener('keydown', (e) => e.stopPropagation());
    this.field.el.addEventListener('input', () => { if (this.field.value.endsWith('-')) this.field.value = this.field.value.slice(0, -1); });
    this.button(mgr.B.BtOK2, 159, 95, () => this.finish(this.field.value));
    this.button(mgr.B.BtCancel2, 209, 95, () => this.finish(null));
  }
  frames() { return [this.bg, ...this.buttons.flatMap((b) => b.frames())]; }
  finish(v) { if (this.answered) return; this.answered = true; this.field.remove(); this.mgr.close(this); this.done(v); }
  key(e) { if (e.key === 'Enter') this.finish(this.field.value); else if (e.key === 'Escape') this.finish(null); }
  body() {
    placeBox(this, this.field, 17, 53);
    if (!this.focused) { this.focused = true; setTimeout(() => this.field.focus(), 0); }
  }
}

/** A vertical scrollbar in the given Basic.img VScr art (Win.scrollbar's layout). */
function drawVScr(win, ctx, V, x, y, h, first, rows, visible) {
  const on = rows > visible, S = on ? V.enabled : V.disabled, im = (n) => win.mgr.image(n);
  const base = im(S.base), prev = im(on ? S.prev0 : S.prev), next = im(on ? S.next0 : S.next);
  if (base) ctx.drawImage(base, x, y + 12, 12, h - 24);
  if (prev) ctx.drawImage(prev, x, y);
  if (next) ctx.drawImage(next, x, y + h - 12);
  const thumb = on && im(S.thumb0);
  if (thumb) ctx.drawImage(thumb, x, y + 12 + Math.round((h - 36) * first / Math.max(1, rows - visible)));
}

/**
 * The rules before a name change / world transfer (CSChangeName or CSTransferWorld/Base/backgrndnotice, 406x424 at
 * (197, 48)): every String/NameChange.img/NameChange (TransferWorld.img/TransferWorld) Text%02d run together, in
 * black Arial 10 (#e bold Arial 11), wrapped at 350 from x 7, 13px apart, shown in (29, 51) 353x315 and scrolled 5px
 * a step by a VScr6 bar at (384, 47), 324 long. OK at (275, 395) only comes on at the last step; CANCEL at (340, 395).
 * Enter and Escape do nothing. Resolves with true for OK.
 */
export class CsRulesNotice extends Win {
  constructor(shop, kind, done) {
    const mgr = shop.mgr, B = kind === 'name' ? shop.C.CSChangeName.Base : shop.C.CSTransferWorld.Base;
    super(mgr, B.backgrndnotice, 197, 48);
    this.buttons = [];
    this.shop = shop; this.done = done; this.w = 406; this.h = 424; this.modal = true; this.pos = 0; this.steps = 0; this.last = 0; this.lines = [];
    this.btOK = this.button(mgr.B.BtOK2, 275, 395, () => this.finish(true));
    this.btOK.enabled = false;
    this.button(mgr.B.BtCancel2, 340, 395, () => this.finish(false));
    const [img, key] = kind === 'name' ? ['NameChange', 'NameChange'] : ['TransferWorld', 'TransferWorld'];
    mgr.assets.json(`String/${img}.img`).then((d) => {
      const node = d?.[key] || {}, n = Object.keys(node).length;
      let text = '';
      for (let i = 0; i < n; i++) text += node[`Text${String(i).padStart(2, '0')}`] ?? '';
      this.layout(text);
    });
  }
  frames() { return [this.bg, ...allCanvases(this.mgr.B.VScr6), ...this.buttons.flatMap((b) => b.frames())]; }
  font(bold) { return bold ? 'bold 11px Arial, sans-serif' : '10px Arial, sans-serif'; }
  layout(text) {
    const ctx = (CsRulesNotice.scratch ??= document.createElement('canvas').getContext('2d'));
    const lines = [[]];
    let x = 7, bold = false;
    for (const tk of String(text).replace(/\\[rR]\\[nN]|\r\n|\n/g, '\n').split(/(#[a-zA-Z]|\n|\s+)/)) {
      if (!tk) continue;
      if (tk === '\n') { lines.push([]); x = 7; continue; }
      if (/^#[a-zA-Z]$/.test(tk)) { if (tk[1] === 'e') bold = true; else if (tk[1] === 'n') bold = false; continue; }
      ctx.font = this.font(bold);
      const w = ctx.measureText(tk).width;
      if (!tk.trim()) { if (x > 7) x += w; continue; }
      if (x + 7 + w > 350 && x > 7) { lines.push([]); x = 7; }
      lines[lines.length - 1].push({ t: tk, x, bold });
      x += w;
    }
    this.lines = lines;
    // 16px lines 2px apart inside 7px of padding; the bar's last step is (height - 317) / 7 - 15
    const H = 7 + lines.length * 18 + 7;
    this.last = Math.trunc((H - 317) / 7) - 15;
    const range = this.last + 1 + (this.last < 1 ? 1 : 0);
    this.steps = range < 2 ? 0 : range;
  }
  scrollTo(p) { this.pos = Math.max(0, Math.min(Math.max(0, this.steps - 1), p)); this.btOK.enabled = this.steps > 0 && this.last <= this.pos; }
  /** The wheel, over the bar or up to 355px left of it: a step a notch. */
  wheel(dy) {
    const lx = this.mgr.mouse.x - this.x, ly = this.mgr.mouse.y - this.y;
    if (this.steps && lx >= 384 - 355 && lx < 384 + 12 && ly >= 47 && ly < 47 + 324) this.scrollTo(this.pos + Math.sign(dy));
  }
  finish(ok) { if (this.answered) return; this.answered = true; this.mgr.close(this); this.done(ok); }
  key() {}
  /** The bar: an arrow moves a step; the track above or below the thumb pages by max(steps / 16, 16). */
  down(lx, ly) {
    const p = this.scrollClick(lx, ly, 384, 47, 324, this.pos, this.steps, 1);
    if (p === null || !this.steps) return;
    const thumb = 47 + 12 + Math.round((324 - 36) * this.pos / Math.max(1, this.steps - 1));
    if (ly < 47 + 12 || ly >= 47 + 324 - 12 || (ly >= thumb && ly < thumb + 12)) { this.scrollTo(p); return; }
    this.scrollTo(this.pos + Math.max(Math.trunc(this.steps / 16), 16) * (ly < thumb ? -1 : 1));
  }
  body(ctx) {
    ctx.save(); ctx.beginPath(); ctx.rect(29, 51, 353, 315); ctx.clip();
    this.lines.forEach((runs, i) => {
      const y = 7 + 13 * i - this.pos * 5;
      if (y <= -49 || y >= 341) return;
      for (const r of runs) {
        ctx.font = this.font(r.bold); ctx.fillStyle = '#000'; ctx.textBaseline = 'top';
        ctx.fillText(r.t, 29 + r.x, 51 + y + 3);
      }
    });
    ctx.restore();
    drawVScr(this, ctx, this.mgr.B.VScr6, 384, 47, 324, this.pos, this.steps, 1);
  }
}

/**
 * The new name (CSChangeName/Base/backgrnd, 266x124, centred): the name box at (26, 51) 212x13 on white (12 letters),
 * CHECK at (195, 26), OK at (161, 93) (off until a name has been checked free) and CANCEL at (210, 93). OK sends
 * the change and the window stays until the purchase comes back. Enter checks the name then does the same.
 */
export class CsNameDialog extends Win {
  constructor(shop) {
    const mgr = shop.mgr, C = shop.C.CSChangeName;
    super(mgr, C.Base.backgrnd, (UI_W - 266) >> 1, (UI_H - 124) >> 1);
    this.buttons = [];
    this.shop = shop; this.w = 266; this.h = 124; this.modal = true; this.checked = ''; this.sn = shop.transferSN;
    this.field = editBox(shop, 212, 13, 12);
    this.field.el.addEventListener('keydown', (e) => e.stopPropagation());
    this.button(C.BtCheck, 195, 26, () => this.check());
    this.btOK = this.button(mgr.B.BtOK2, 161, 93, () => this.ok());
    this.btOK.enabled = false;
    this.button(mgr.B.BtCancel2, 210, 93, () => this.finish());
  }
  frames() { return [this.bg, ...this.buttons.flatMap((b) => b.frames())]; }
  get me() { return this.shop.g.player?.name || ''; }
  say(t) { this.shop.alert(t); }
  check() {
    const t = this.field.value;
    if (t === this.checked) return;
    this.checked = '';
    if (t === this.me) { this.say('This name is same as your current name. \nPlease use another name.'); return; }
    if (this.shop.begin()) this.shop.g.net?.checkNewName(t);
  }
  /** The server says the name is free: OK comes on for it. */
  accept(name) { this.checked = name; this.btOK.enabled = true; }
  send() { if (this.shop.begin()) this.shop.g.net?.csNameChange(this.sn, this.me, this.field.value); }
  async ok() {
    if (await this.shop.g.cursed(this.field.value.trim())) { this.say('Cursing is not allowed.'); return; }
    if (this.field.value === this.checked) this.send();
    else this.say('Press the CHECK button \nto check if you can use\nthe name of the character.');
  }
  async key(e) {
    if (e.key === 'Escape') { this.finish(); return; }
    if (e.key !== 'Enter') return;
    const t = this.field.value.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
    const press = 'Press the CHECK button \nto check if you can use\nthe name of the character.';
    if (t.length < 4 || t.length > 12) { this.say(press); return; }
    if (t === this.me) { this.say('This name is same as your current name. \nPlease use another name.'); return; }
    if (await this.shop.g.cursed(t)) { this.say('Cursing is not allowed.'); return; }
    if (this.field.value !== this.checked) { this.say(press); return; }
    this.send();
    this.finish();
  }
  finish() { if (this.answered) return; this.answered = true; this.field.remove(); this.mgr.close(this); if (this.shop.nameWin === this) this.shop.nameWin = null; }
  body(ctx) {
    ctx.fillStyle = '#fff'; ctx.fillRect(26, 51, 212, 13);
    placeBox(this, this.field, 26, 51);
    if (!this.focused) { this.focused = true; setTimeout(() => this.field.focus(), 0); }
  }
}

/**
 * The world to move to (CSTransferWorld/Base/backgrnd, 209x101, centred): the character's name at (105, 33) (cut to
 * 95px), a Basic.img/ComboBox combo box at (103, 50) 100x17 of the server's worlds in Tahoma 9 (the first chosen),
 * OK at (107, 77), CANCEL at (156, 77) and a close box at (190, 6). Resolves with the index picked, or null.
 */
export class CsWorldDialog extends Win {
  constructor(shop, worlds, done) {
    const mgr = shop.mgr;
    super(mgr, shop.C.CSTransferWorld.Base.backgrnd, (UI_W - 209) >> 1, (UI_H - 101) >> 1);
    this.buttons = [];
    this.shop = shop; this.done = done; this.w = 209; this.h = 101; this.modal = true; this.mouse = { x: -1, y: -1 };
    this.combo = new ComboBox(mgr, mgr.B.ComboBox, 103, 50, 100, 17, worlds, { back: '#eeeeee', hover: '#a5a198', frame: '#999999' },
      { face: 'Tahoma', size: 9, hoverText: '#000', listDy: 2 });
    this.button(mgr.B.BtOK2, 107, 77, () => this.finish(this.combo.value));
    this.button(mgr.B.BtCancel2, 156, 77, () => this.finish(null));
    this.button(mgr.B.BtClose, 190, 6, () => this.finish(null));
  }
  frames() { return [this.bg, ...allCanvases(this.mgr.B.ComboBox), ...this.buttons.flatMap((b) => b.frames())]; }
  finish(v) { if (this.answered) return; this.answered = true; this.mgr.close(this); this.done(v); }
  key(e) {
    if (e.key === 'Enter' && this.combo.key('Enter')) return;
    if (e.key === 'Enter') this.finish(this.combo.value); else if (e.key === 'Escape') this.finish(null);
  }
  keys(e) { return this.combo.key(e.key); }
  down(lx, ly) {
    const c = this.combo;
    if (c.inList(lx, ly)) return;
    if (c.inBox(lx, ly)) { c.toggle(); return; }
    c.open = false;
  }
  dblclick(lx, ly) { this.down(lx, ly); }
  move(lx, ly) { this.mouse = { x: lx, y: ly }; this.combo.move(lx, ly); }
  up() { const c = this.combo, { x, y } = this.mouse; if (c.inList(x, y)) c.pick(c.rowAt(y)); }
  body(ctx) {
    uiText(ctx, clipText(ctx, this.shop.g.player?.name || '', 95), 105, 33, { color: '#000' });
    this.combo.draw(ctx);
    this.h = this.combo.open ? Math.max(101, this.combo.listY + this.combo.listH) : 101;
  }
  draw(ctx) { super.draw(ctx); ctx.save(); ctx.translate(this.x, this.y); this.combo.drawList(ctx); ctx.restore(); }
}

/**
 * The gift window (CSGift/backgrnd, 266x169 at (267, 215); backgrnd1, 473 wide, while a picker is open): after "To :"
 * the recipients box at (84, 52) 122x13 ("a;b;c"), the message on two lines at (26, 76) and (26, 92), 210x13 (34
 * letters each), with a faint "Please enter a message." at (55, 77) while both are empty and neither has the focus;
 * GUILD (56, 139), BUDDY (110, 139), OK (168, 139), CANCEL (210, 139). BUDDY / GUILD open a picker of your buddies /
 * guild members sorted by name: 3 rows from (293, 55) 18px apart, the chosen one on 0xff244768 in white, a VScr4
 * bar at (439, 52) 55 long, "None" at (337, 55) when empty, and BtHide at (439, 139) to shut it. A click picks a
 * row, a double-click adds it to the recipients. Resolves with { to: [names], message } or null.
 */
export class CsGiftDialog extends Win {
  constructor(shop, done) {
    const mgr = shop.mgr, G = shop.C.CSGift;
    super(mgr, G.backgrnd, 267, 215);
    this.buttons = [];
    this.shop = shop; this.done = done; this.G = G; this.w = 266; this.h = 169; this.modal = true;
    this.mode = 0; this.list = []; this.sel = null; this.first = 0; this.mouse = { x: -1, y: -1 };
    this.fields = [editBox(shop, 122, 13, 0xffff), editBox(shop, 210, 13, 34), editBox(shop, 210, 13, 34)];
    [this.to, this.line1, this.line2] = this.fields;
    this.focus = this.to;
    this.fields.forEach((f, i) => {
      f.el.addEventListener('focus', () => { this.focus = f; });
      f.el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Tab') { e.preventDefault(); this.fields[(i + (e.shiftKey ? 2 : 1)) % 3].focus(); }
      });
    });
    this.button(mgr.B.BtOK2, 168, 139, () => this.ok());
    this.button(mgr.B.BtCancel2, 210, 139, () => this.finish(null));
    this.button(G.BtBuddy, 110, 139, () => this.setMode(1));
    this.button(G.BtGuild, 56, 139, () => this.setMode(2));
    this.btHide = this.button(G.BtHide, 439, 139, () => this.setMode(0));
    this.btHide.visible = false;
  }
  frames() { return [this.G.backgrnd, this.G.backgrnd1, ...allCanvases(this.mgr.B.VScr4), ...this.buttons.flatMap((b) => b.frames())]; }
  /** 0 the window alone, 1 with the buddy picker, 2 with the guild picker. */
  setMode(m) {
    if (m === this.mode) return;
    this.mode = m; this.sel = null; this.first = 0;
    this.bg = m ? this.G.backgrnd1 : this.G.backgrnd; this.w = m ? 473 : 266;
    this.btHide.visible = !!m;
    const g = this.shop.g, src = m === 1 ? g.buddies || [] : m === 2 ? g.guild?.members || [] : [];
    this.list = src.filter((x) => x.id).map((x) => ({ id: x.id, name: x.name })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }
  /** The scrollbar's steps: 0 to (rows - 3). */
  get steps() { const r = this.list.length - 2; return r < 2 ? 0 : r; }
  rowAt(lx, ly) {
    if (!this.mode) return null;
    for (let i = 0; i < 3; i++) {
      const e = this.list[this.first + i], y = 55 + 18 * i;
      if (e && lx >= 283 && lx < 436 && ly >= y - 2 && ly < y + 16) return e;
    }
    return null;
  }
  say(t) { this.shop.alert(t); }
  async ok() {
    const me = (this.shop.g.player?.name || '').toLowerCase(), to = [], l1 = this.line1.value.trim(), l2 = this.line2.value.trim();
    let rest = this.to.value;
    for (;;) {
      rest = rest.replace(/^;+|;+$/g, '').trim();
      if (!rest) { this.say('Please enter the name of \nthe receiving character.'); return; }
      const k = rest.indexOf(';');
      if (k < 0) { to.push(rest); break; }
      const t = rest.slice(0, k);
      if (t.length < 4 || t.length > 12) { this.say('Please enter the name of \nthe receiving character.'); return; }
      if (t.toLowerCase() === me) { this.say('You cannot send gifts to yourself.'); return; }
      if (to.includes(t)) { this.say('There are repeating character names.'); return; }
      to.push(t);
      rest = rest.slice(k + 1);
    }
    const message = `${l1}\n${l2}`;
    if ((await this.shop.g.cursed(l1)) || (await this.shop.g.cursed(l2))) { this.say('Cursing is not allowed.'); return; }
    if (!l1 && !l2) { this.say('Please enter the message.'); return; }
    if (message.length > 72) { this.say('The message can be no longer than 72 characters long.'); return; }
    this.finish({ to, message });
  }
  finish(v) { if (this.answered) return; this.answered = true; for (const f of this.fields) f.remove(); this.mgr.close(this); this.done(v); }
  key(e) {
    if (e.key === 'Escape') { this.finish(null); return; }
    if (e.key !== 'Enter') return;
    if (this.focus === this.to && !this.line1.value) this.line1.focus();
    else if (this.focus === this.line1 && !this.line2.value) this.line2.focus();
    else this.ok();
  }
  down(lx, ly) {
    if (!this.mode) return;
    const p = this.scrollClick(lx, ly, 439, 52, 55, this.first, this.steps, 1);
    if (p !== null && this.steps) this.first = p;
  }
  move(lx, ly) { this.mouse = { x: lx, y: ly }; }
  up() { const e = this.rowAt(this.mouse.x, this.mouse.y); if (e) this.sel = e.id; }
  dblclick(lx, ly) {
    const e = this.rowAt(lx, ly);
    if (!e) return;
    this.sel = e.id;
    if (e.name) this.to.value = this.to.value ? `${this.to.value};${e.name}` : e.name;
  }
  body(ctx) {
    placeBox(this, this.to, 84, 52); placeBox(this, this.line1, 26, 76); placeBox(this, this.line2, 26, 92);
    if (!this.focused) { this.focused = true; setTimeout(() => this.to.focus(), 0); }
    const faint = (t, x, y) => { ctx.save(); ctx.globalAlpha = 0x37 / 255; uiText(ctx, t, x, y, { color: '#000' }); ctx.restore(); };
    if (this.focus !== this.line1 && this.focus !== this.line2 && !this.line1.value.trim() && !this.line2.value.trim()) faint('Please enter a message.', 55, 77);
    if (!this.mode) return;
    if (!this.list.length) faint('None', 337, 55);
    for (let i = 0; i < 3; i++) {
      const e = this.list[this.first + i], y = 55 + 18 * i;
      if (!e) continue;
      const on = e.id === this.sel;
      if (on) { ctx.fillStyle = '#244768'; ctx.fillRect(283, y - 2, 153, 18); }
      uiText(ctx, e.name, 293, y, { color: on ? '#fff' : '#000' });
    }
    drawVScr(this, ctx, this.mgr.B.VScr4, 439, 52, 55, this.first, this.steps, 1);
  }
}
