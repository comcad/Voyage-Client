/**
 * Settings kept on this device: in the browser's storage and in a cookie. The storage belongs to one address and
 * port, so the same client on another port (or the server's name in place of its address) starts from nothing; the
 * cookie is shared by every port of the host, so the newest copy is read from it first. A cookie lasts 400 days
 * (the most a browser keeps one) and is renewed each time it is read or written. Values too big for a cookie stay in
 * storage only.
 */
const MAX_AGE = 400 * 24 * 3600;
const COOKIE_MAX = 3800;

// base64 of the UTF-8 text: a cookie value can't hold the quotes, commas and semicolons JSON is full of
const encode = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));

function readCookie(key) {
  try {
    const hit = document.cookie.split('; ').find((p) => p.startsWith(`${key}=`));
    return hit ? decode(hit.slice(key.length + 1)) : null;
  } catch { return null; }
}
function writeCookie(key, text) {
  try {
    const v = encode(text);
    if (v.length > COOKIE_MAX) return;
    document.cookie = `${key}=${v}; Max-Age=${MAX_AGE}; Path=/; SameSite=Lax`;
  } catch { /* cookies off */ }
}

/** The kept text for key (the cookie's, else the storage's), or null; found in storage only, it is copied to the cookie. */
export function readKept(key) {
  const c = readCookie(key);
  if (c !== null) { writeCookie(key, c); return c; }
  let s = null;
  try { s = localStorage.getItem(key); } catch { /* storage off */ }
  if (s !== null) writeCookie(key, s);
  return s;
}

/** Keeps text under key in both places. */
export function writeKept(key, text) {
  try { localStorage.setItem(key, text); } catch { /* storage off */ }
  writeCookie(key, text);
}

/**
 * System Option choices, kept on this device (storage and a cookie, as above):
 *   quality   0..1  canvas density, NORMAL (1 pixel per game pixel) .. BEST (the screen's own density)
 *   hpAlert / mpAlert  0 .. 0.95 in steps of 0.05: the gauge flashes, and a pet with the potion pouch drinks, below
 *              this share (0 = never)
 *   shake     shake the screen with skills that do
 *   mobInfo   0 nothing / 1 HP bar / 2 name and HP bar, over monsters you hit
 *   resolution  the game's screen size, 'WxH'
 *   uiScale   the interface's size, 1 .. 1.8 in tenths (held to what the screen size allows)
 *   zoom      how close the view is on your character, 1 .. 2 in tenths (the interface keeps its size)
 *   fit       stretch the game to fill the window, without black bars (on unless turned off)
 *   fps       'vsync' (every screen refresh), 60 or 30: how many frames a second are drawn
 *   fpsMeter  the /fps performance meter is shown
 *   mobileUi  MOBILE UI: an HTML interface for phones in place of the status bar (ui/mobilehud.js), and window buttons
 *             taking taps just outside their art (wzui.js nearButton)
 *   language  the code of the language picked ('pt-BR'); '' = the one everybody starts in, or the browser's (data/locale.js)
 */

const KEY = 'maple.sysopt';
export const DEFAULTS = { quality: 1, hpAlert: 0.5, mpAlert: 0.5, shake: true, mobInfo: 2, resolution: '800x600', uiScale: 1, zoom: 1, fit: true, fps: 'vsync', fpsMeter: false, mobileUi: false, language: '' };
export const MOB_INFO = ['Do not mark', 'Mark HP only', 'Mark name and HP'];
/** FRAME RATE's choices, in the order the list shows them. */
export const FPS_CHOICES = [['vsync', 'VSync'], [60, '60 FPS'], [30, '30 FPS']];

export const settings = { ...DEFAULTS };
try { Object.assign(settings, JSON.parse(readKept(KEY) || '{}')); } catch { /* bad data: the defaults */ }
// an alert outside 0 .. 95% (one kept from before it stopped at 95%) is the default again
for (const k of ['hpAlert', 'mpAlert']) if (!(settings[k] >= 0 && settings[k] <= 0.95)) settings[k] = DEFAULTS[k];

export function saveSettings() {
  writeKept(KEY, JSON.stringify(settings));
}
