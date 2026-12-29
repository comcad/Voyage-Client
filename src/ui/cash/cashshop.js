import { TextField } from '../kit/wzui.js';
import { Win, allCanvases } from '../kit/win.js';
import { UI_W, UI_H } from '../../render/view.js';
import { refreshPublished } from '../../app/config.js';
import { commodities } from '../../data/commodity.js';
import { PER_PAGE, PV_MAP } from './cashshop/shared.js';
import { CsAnswers } from './cashshop/answers.js';
import { CsCatalog } from './cashshop/catalog.js';
import { CsBuying } from './cashshop/buying.js';
import { CsPreview } from './cashshop/preview.js';
import { CsDrawing } from './cashshop/drawing.js';
import { CsInput } from './cashshop/input.js';
import { CsNoticeDialog } from './cashshop/dialogs.js';

export class CashShopWin extends Win {
  constructor(mgr, d) {
    super(mgr, null, (UI_W - 800) >> 1, (UI_H - 600) >> 1);
    this.w = 800; this.h = 600; this.fixed = true; this.buttons = [];
    this.available = d.available !== 0; this.account = d.account || ''; this.bestTable = d.best || [];
    this.serverData = d; this.stock = d.stock || new Map(); this.limited = d.limited || [];
    this.limitAsked = new Set(); this.limitAnswers = new Map(); this.accountWide = null;
    this.cash = { credit: 0, prepaid: 0, maplePoint: 0 };
    this.inv = []; this.wish = []; this.storageSlots = null;
    this.tab = 1; this.sub = 0; this.page = 0; this.search = [];
    this.itab = 1; this.cfirst = 0; this.ifirst = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; this.csel = null; this.isel = null;
    this.previewOn = true; this.backdrop = 0; this.worn = null; this.tried = new Map();
    this.av = { x: -320, y: PV_MAP.ground, vx: 0, vy: 0, ground: true, ladder: false, right: false, action: 'stand1', frame: 0, t: 0 };
    this.busy = false; this.queue = []; this.rawIcons = new Map();
    this.selCell = 0; this.focusBtn = null; this.navAt = 0; this.avChat = null;
    this.ready = false;
    this.onKey = (e) => this.keyDown(e);
    addEventListener('keydown', this.onKey);
    this.init();
  }
  onClose() { removeEventListener('keydown', this.onKey); this.chatField?.remove(); }
  get stats() { return this.g.stats || {}; }

  async init() {
    const a = this.mgr.assets;
    await refreshPublished((path) => a.forget(path));   // (the shop may have been changed since the page loaded)
    const [C, com, pkg, cats, special, slotItems] = await Promise.all([a.json('UI/CashShop.img'), commodities(a), a.json('Etc/CashPackage.img'),
      a.json('Etc/Category.img'), a.json('Item/Special/0910.img'), a.json('Item/Special/0911.img')]);
    this.C = C; this.pkg = pkg || {}; this.special = special || {}; this.slotItems = slotItems || {};
    this.buildCatalog(com, cats || {});
    // every class gets the regular background (the client gives Cygnus backgrnd1 and Aran backgrnd2, each with its
    // own Cash Inventory panel; Voyage keeps the one look)
    this.bg = C.Base.backgrnd;
    await a.preload([this.bg, ...allCanvases(C.Base.Tab), ...allCanvases(C.Base.Tab2), ...allCanvases(C.Base.Preview), ...allCanvases(C.Base.PreviewOnOff),
      ...allCanvases(C.CSTab), C.CSList.Base, C.CSList.ItemIcon, ...allCanvases(C.CSEffect), ...allCanvases(C.CSIcon), ...allCanvases(C.GuideWords),
      ...allCanvases(C.CSDiscount), C.PicturePlate.HowTo, C.PicturePlate.HowToGift, C.PicturePlate.NoItem, ...allCanvases(C.CSNotice[0]),
      ...allCanvases(this.mgr.B.Tab5), ...allCanvases(this.mgr.B.CheckBox), ...allCanvases(this.mgr.B.BtOK2), ...allCanvases(this.mgr.B.BtCancel2)]);
    const L = C.CSList;
    this.cells = [];
    for (let i = 0; i < PER_PAGE; i++) {
      const { x, y } = this.cellAt(i);
      this.cells.push({
        buy: this.button(L.BtBuy, x + 80, y + 53, () => this.buy(this.cellItem(i))),
        gift: this.button(L.BtGift, x + 119, y + 53, () => this.gift(this.cellItem(i))),
        wish: this.button(L.BtReserve, x + 158, y + 53, () => this.addWish(this.cellItem(i))),
        remove: this.button(L.BtRemove, x + 158, y + 53, () => this.removeWish(this.cellItem(i))),
      });
      for (const b of Object.values(this.cells[i])) b.focusRing = true;
    }
    const A = C.CSChar;
    this.btBuyAvatar = this.button(A.BtBuyAvatar, 16, 237, () => this.buyWorn());
    this.button(A.BtDefaultAvatar, 101, 237, () => this.dress(null));
    this.button(A.BtTakeoffAvatar, 187, 237, () => this.dress([]));
    const I = C.CSInventory;
    this.slotBtns = [[I.BtExEquip, 1], [I.BtExConsume, 2], [I.BtExInstall, 3], [I.BtExEtc, 4], [I.BtExTrunk, 0]]
      .map(([n, type], k) => Object.assign(this.button(n, 176, 453 + 27 * k, () => this.addSlots(type)), { slotType: type, tip: () => this.slotTip(type) }));
    this.button(C.CSItemSearch.BtSearch, 690, 97, () => this.searchItems());
    const S = C.CSStatus;
    this.button(S.BtCharge, 502, 543, () => this.alert('Please visit the website to charge your account.'));
    this.button(S.BtCheck, 543, 543, () => this.checkCash());
    this.button(S.BtCoupon, 584, 543, () => this.enterCoupon());
    this.button(S.BtExit, 632, 545, () => this.g.leaveCashShop());
    await a.preload(this.buttons.flatMap((b) => b.frames()));
    // the preview's chat bar: what you say shows over the preview character only
    this.chatField = new TextField(this.mgr.game.statusBar.layer, 0, 0, 182, 15, { max: 70, color: '#000' });
    this.chatField.el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const t = this.chatField.value.trim();
        if (t) this.avChat = { text: t, until: performance.now() + 5000 };
        this.chatField.value = '';
      } else if (e.key === 'Escape') this.chatField.el.blur();
    });
    this.dress(null);
    this.ready = true;
    // opened from the inventory's BtCashshop: straight to that slot expansion
    if (this.g.csPreselect) { this.jumpTo(this.g.csPreselect); this.g.csPreselect = 0; }
  }
  frames() { return []; }

  /** The purchase dialog (CSNotice/0): resolves with the wallet chosen (or true when none is asked for), or 0. */
  dialog(opts) { return new Promise((done) => this.mgr.show(new CsNoticeDialog(this, opts, done))); }
  /** Within 14 days (20160 minutes) of the account's creation. */
  newAccount() { const t = this.g.created || 0; return t > 0 && (Date.now() - t) / 60000 < 20160; }
}

/**
 * The rest of CashShopWin's methods, kept by subject in their own files (each part's import is above): every part is
 * a class whose methods are copied onto CashShopWin, so they are CashShopWin's own.
 */
for (const part of [CsAnswers, CsCatalog, CsBuying, CsPreview, CsDrawing, CsInput]) {
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(part.prototype))) if (key !== 'constructor') Object.defineProperty(CashShopWin.prototype, key, d);
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(part))) if (!['length', 'name', 'prototype'].includes(key)) Object.defineProperty(CashShopWin, key, d);
}
