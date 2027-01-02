/**
 * Controller and touch-screen layouts. They live on this device (storage and a cookie, see app/settings.js), not on the server: a phone's
 * touch buttons and a PC's controller differ per device. Each slot holds a binding like the server key map's,
 * {type, action}: 1 skill, 2 item, 3 face item, 4 window, 5 basic action, 6 face, 7 effect item, 8 macro.
 */
import { ACTION, MENU } from './keymap.js';
import { readKept, writeKept } from '../app/settings.js';

const STORE = 'voyage.controls';

/**
 * Controller buttons in the standard Gamepad layout (Xbox names; PlayStation in brackets). The D-pad (12-15)
 * and the left stick always move.
 */
export const PAD_BUTTONS = [
  { i: 0, label: 'A', alt: 'Cross' }, { i: 1, label: 'B', alt: 'Circle' }, { i: 2, label: 'X', alt: 'Square' },
  { i: 3, label: 'Y', alt: 'Triangle' }, { i: 4, label: 'LB', alt: 'L1' }, { i: 5, label: 'RB', alt: 'R1' },
  { i: 6, label: 'LT', alt: 'L2' }, { i: 7, label: 'RT', alt: 'R2' }, { i: 8, label: 'Back', alt: 'Share' },
  { i: 9, label: 'Start', alt: 'Options' }, { i: 10, label: 'LS', alt: 'L3' }, { i: 11, label: 'RS', alt: 'R3' },
  { i: 12, label: 'Up', alt: 'D-pad' }, { i: 13, label: 'Down', alt: 'D-pad' }, { i: 14, label: 'Left', alt: 'D-pad' },
  { i: 15, label: 'Right', alt: 'D-pad' },
];
/**
 * The D-pad buttons and the directions they hold when the D-pad moves. Which one moves is the layout's padMove:
 * 'dpad' (the D-pad moves; the stick doesn't) or 'ls' (the left stick moves and the D-pad's buttons take bindings).
 */
export const PAD_MOVE = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' };

export function defaultPad() {
  return {
    0: { type: 5, action: ACTION.JUMP }, 2: { type: 5, action: ACTION.ATTACK }, 1: { type: 5, action: ACTION.PICKUP },
    3: { type: 5, action: ACTION.NPC_CHAT }, 9: { type: 4, action: MENU.ITEMS }, 8: { type: 4, action: MENU.MINIMAP },
  };
}

/** Touch layout: positions are fractions of the 800x600 view (the button's centre). Hidden until turned on in Key Setting. */
export function defaultTouch() {
  return {
    show: 'off', size: 1.5, opacity: 0.75,   // X-Large: big enough for a thumb on a phone
    stick: { x: 0.12, y: 0.74 },
    buttons: [
      // a triangle in the bottom-right corner: Attack and Pick Up side by side, Jump under and between them
      { id: 1, x: 0.89, y: 0.81, b: { type: 5, action: ACTION.JUMP } },
      { id: 2, x: 0.84, y: 0.66, b: { type: 5, action: ACTION.ATTACK } },
      { id: 3, x: 0.94, y: 0.65, b: { type: 5, action: ACTION.PICKUP } },
    ],
  };
}

export const TOUCH_MAX_BUTTONS = 10;

/** The words on Key Setting's function icons: windows and chat (type 4) and basic actions (type 5). */
const MENU_NAMES = ['Equipment', 'Item', 'Ability', 'Skill', 'Buddy', 'World Map', 'Messenger', 'Mini Map', 'Quest', 'Set Key',
  'To All', 'Whisper', 'To the Party', 'To a Friend', 'Shortcut', 'Quick Slot', 'Chat+', 'Guild', 'To Guild', 'Party', 'Helper',
  'To Spouse', 'Monster Book', 'Cash Shop', 'To Alliance', 'Party Search', 'Family', 'Medal'];
const ACTION_NAMES = { 50: 'Pick Up', 51: 'Sit', 52: 'Attack', 53: 'Jump', 54: 'NPC Chat' };

/** A function binding's name (shown as a word on touch and controller buttons), or null for skills, items and faces. */
export function bindingLabel(b) {
  if (b?.type === 4) return MENU_NAMES[b.action] || null;
  if (b?.type === 5) return ACTION_NAMES[b.action] || null;
  return null;
}

export function loadControls() {
  try {
    const c = JSON.parse(readKept(STORE) || 'null');
    if (c) return { pad: c.pad || defaultPad(), padMove: c.padMove === 'dpad' ? 'dpad' : 'ls', touch: { ...defaultTouch(), ...c.touch } };
  } catch { /* storage blocked or bad data: the defaults */ }
  return { pad: defaultPad(), padMove: 'ls', touch: defaultTouch() };
}

export function saveControls(c) {
  writeKept(STORE, JSON.stringify(c));
}

export const cloneControls = (c) => JSON.parse(JSON.stringify(c));

/** Whether the touch controls show: 'on', 'off', or 'auto' (a touch screen). */
export function touchShown(t) {
  if (t.show === 'on') return true;
  if (t.show === 'off') return false;
  return (navigator.maxTouchPoints || 0) > 0 || matchMedia?.('(pointer: coarse)').matches;
}

/**
 * The first connected controller, read once a frame (the Gamepad API has no events for buttons). Whichever moves
 * (the layout's padMove: the D-pad or the left stick) holds the arrow directions; every other pressed button,
 * the D-pad's too when the stick moves, holds `pad:<index>`, which Game resolves through the controller layout.
 */
const STICK_DEAD = 0.5;

export class PadInput {
  constructor(input, moveMode = () => 'ls') { this.input = input; this.moveMode = moveMode; this.pad = null; this.lastPressed = null; }

  /** The controller's name for the settings tab, or null. */
  get name() { return this.pad?.id || null; }

  poll() {
    const pads = navigator.getGamepads?.() || [];
    const p = [...pads].find((x) => x && x.connected) || null;
    this.pad = p;
    this.nav?.step(p);   // the windows' own use of it comes first (pad/gamepad.js)
    const taken = this.nav?.taken, stick = !this.nav?.stick;
    const held = new Set(), dpadMoves = this.moveMode() === 'dpad';
    if (p) {
      p.buttons.forEach((b, i) => {
        if (!(b.pressed || b.value > 0.5) || taken?.has(i)) return;
        if (dpadMoves && PAD_MOVE[i]) { held.add(PAD_MOVE[i]); return; }
        held.add(`pad:${i}`);
        this.lastPressed = i;
      });
      if (!dpadMoves && stick) {
        const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
        if (ax < -STICK_DEAD) held.add('left'); else if (ax > STICK_DEAD) held.add('right');
        if (ay < -STICK_DEAD) held.add('up'); else if (ay > STICK_DEAD) held.add('down');
      }
    }
    this.input.setHeld('pad', held);
  }
}
