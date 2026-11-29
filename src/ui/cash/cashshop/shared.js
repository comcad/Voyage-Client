/**
 * What several parts of the Cash Shop window, and its dialogs, use: its layout, tables and small helpers.
 */
import { fmt } from '../../../data/data.js';


/**
 * The Cash Shop (UI/CashShop.img), a full 800x600 screen. Its parts, by their top-left corner:
 *   preview (0,0), Cash Inventory (-1,318), Item Inventory (0,426), tabs (272,17), item list (275,95),
 *   SEARCH ITEM (690,97), Best Item (690,157), NX amounts and buttons (254,530).
 * Tabs are numbered by Etc/Category.img's Category: 1 EVENT, 2 EQUIP, 3 USE, 4 SET-UP, 5 ETC, 6 PET, 7 PACKAGE,
 * 8 MAIN (the how-to pictures), 9 WISH LIST, 10 search results. An SN's 1st digit is its tab, the 2nd-3rd its
 * sub-category; 8xxxxxxx SNs are meso items.
 */
export const MAIN = 8, WISH = 9, SEARCH = 10;
/** CSTab/Tab/<n> per tab, and each tab's hit x (when left / right of the selected one), 51 wide, y 22-52. */
export const TAB_IMG = (t) => (t === MAIN || t === SEARCH ? 1 : t === WISH ? 9 : t + 1);
export const TABS_X = 272, TABS_Y = 17, SUB_X = 280, SUB_Y = 76;
export const LIST_X = 275, LIST_Y = 95, PER_PAGE = 10, PAGE_Y = 501;
export const BEST_X = 690, BEST_Y = 157, BEST_ROW = 69;
export const LOCKER = { x: 21, y: 349, cols: 6, rows: 2, bar: [228, 347, 67] };
export const ITEMS = { x: 23, y: 481, cols: 4, rows: 3, bar: [160, 480, 102] };
export const SLOT = 35;
/** Preview backdrop tabs: a Basic.img/Tab4 strip at (141, 11), 115 wide - three 25px tabs at x 151 / 188 / 225. */
export const BACKDROP_X = [151, 188, 225], BACKDROP_Y = 11;
/**
 * The preview's little map (UI/CashShopPreview.img): one foothold at y -125 from x -380 to -160 and a ladder at
 * x -229 from y -205 to -127. Map (0, 0) sits at (379, 258) in the 212x165 picture.
 */
export const PV_MAP = { ox: 379, oy: 258, ground: -125, left: -372, right: -172, ladderX: -229, ladderTop: -205, ladderBottom: -127 };
export const ERRORS = {
  0xA3: 'Request timed out.\nPlease try again.', 0xA5: "You don't have enough cash.",
  0xA6: "You can't buy someone a cash item gift if you're under 14.", 0xA7: 'You have exceeded the allotted limit of price for gifts.',
  0xA8: 'You cannot send a gift to your own account. Please purchase it after logging in with the related character.',
  0xA9: "Please confirm whether the character's name is correct.", 0xAA: 'This item has a gender restriction. Please confirm the gender of the recipient.',
  0xAB: "The gift cannot be sent because the recipient's Inventory is full.", 0xAC: 'Please check and see if you have exceeded the number of cash items you can have.',
  0xAD: 'Please check and see if the name of the character is wrong, or if the item has gender restrictions.',
  0xB0: 'Please check and see if the coupon number is right.', 0xB1: 'You are disconnected from Cash Shop because you put wrong Coupon numbers three times.',
  0xB2: 'This coupon has expired.', 0xB3: 'This coupon was already used.',
  0xB7: 'This is the NX coupon number. Register your coupon at www.nexon.net.', 0xB8: 'Due to gender restrictions, the coupon is unavailable for use.',
  0xB9: "This coupon is only for regular items, and it's unavailable to give away as a gift.", 0xBA: 'This coupon is only for MapleStory, and it cannot be gifted to others.',
  0xBB: 'Please check if your inventory is full or not.', 0xBC: 'This item is only available for purchase by a user at the premium service internet cafe.',
  0xBD: 'You are sending a gift to an invalid recipient. Please check the character name and gender.', 0xBE: 'Please check the name of the receiver.',
  0xBF: 'Items are not available for purchase at this hour.', 0xC0: 'The item is out of stock, and therefore not available for sale.',
  0xC1: 'You have exceeded the spending limit of NX.', 0xC2: 'You do not have enough mesos.',
  0xC3: 'The Cash Shop is unavailable during the beta-test phase. We apologize for your inconvenience.', 0xC4: 'Check your birthday code and please try again.',
  0xC7: 'This coupon is only available to the users buying cash item for the first time.', 0xC8: 'You have already applied for this.',
  0xCD: 'You have reached the daily maximum purchase limit for the Cash Shop.', 0xD3: "This item can only be used 15 days after the account's registration.",
  0xB4: "This coupon can only be used at\nNexon-affiliated Internet Cafe's.\nPlease use the Nexon-affiliated Internet Cafe's.",
  0xB5: 'This coupon is a Nexon-affiliated Internet Cafe-only coupon,\nand it had already been used.',
  0xB6: 'This coupon is a Nexon-affiliated Internet Cafe-only coupon,\nand it had already been expired.',
  0xD0: 'You have exceeded the maximum number\nof usage per account\\for this account.\nPlease check the coupon for detail.',
  0xD2: 'The coupon system will be available soon.',
  0xD4: 'You do not have enough Gift Tokens \nin your account. Please charge your account \nwith Nexon Game Cards to receive \nGift Tokens to gift this item.',
  0xD5: 'Due to technical difficulties,\nthis item cannot be sent at this time.\nPlease try again.',
  0xD6: 'You may not gift items for \nit has been less than two weeks \nsince you first charged your account.',
  0xD7: 'Users with history of illegal activities\n may not gift items to others. Please make sure \nyour account is neither previously blocked, \nnor illegally charged with NX.',
  0xD8: 'Due to limitations, \nyou may not gift this item as this time. \nPlease try again later.',
  0xD9: 'You have exceeded the amount of time \nyou can gift items to other characters.',
  0xDA: 'This item cannot be gifted \ndue to technical difficulties. \nPlease try again later.',
  0xDB: 'You cannot transfer a character under level 20.', 0xDC: 'You cannot transfer a character \nto the same world it is currently in.',
  0xDD: 'You cannot transfer a character \ninto the new server world.', 0xDE: 'You may not transfer out of this \nworld at this time.',
  0xDF: 'You cannot transfer a character into \na world that has no empty character slots.',
  0xE0: 'The event has either ended or this item is not available for free testing.', 0xE6: 'This item cannot be purchased with MaplePoints.',
  0xE7: 'Sorry for inconvinence. please try again.', 0xE8: 'This item cannot be purchased by anyone under 7.', 0xE9: 'This item cannot be received by anyone under 7.',
};
/** A pet accessory (1802xxx, not the Pet Collar): the one piece of pet equipment the preview pet can try on. */
export const isPetAcc = (id) => Math.floor(id / 10000) === 180 && id !== 1802100;
export const INV_SHORT = ['', 'Eqp', 'Use', 'Setup', 'Etc'];
export const isMesoSN = (sn) => Math.floor(sn / 10000000) === 8;
export const priceText = (c) => (isMesoSN(c.SN) ? `${fmt(c.Price)}meso` : `${fmt(c.Price)} NX`) + (c.Count > 1 ? `(${c.Count})` : '');
/** Clip text to a width, ending it with "..". */
export function clipText(ctx, text, width, size = 12) {
  ctx.save(); ctx.font = `${size}px Arial, "Segoe UI", sans-serif`;
  let t = text;
  if (ctx.measureText(t).width > width) { while (t && ctx.measureText(`${t}..`).width > width) t = t.slice(0, -1); t += '..'; }
  ctx.restore();
  return t;
}
/** The Nexon ID as shown: 2 letters, then a star, then a star and the rest from the 5th letter ("admin" -> "ad**n"). */
export const maskId = (s) => (s || '').slice(0, 2) + (s.length > 2 ? '*' : '') + (s.length > 3 ? `*${s.slice(4)}` : '');
