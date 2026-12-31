import { Assets } from './data/assets.js';
import { CharacterLook, loadZmap, lookCanvases } from './characters/character.js';
import { ownLooksFrom } from './characters/own-looks.js';
import { Game, equippedIds } from './game/game.js';
import { bridgeUrl } from './ui/login/login-ui.js';
import { LoginScene } from './ui/login/login-scene.js';
import { ChannelSession } from './net/channel.js';
import { wsTransport } from './net/connection.js';
import { modal } from './ui/kit/dom.js';
import { setupTouchDevice } from './app/touchdevice.js';
import { setupSideFrames } from './ui/kit/sideframes.js';
import { config, loadConfig } from './app/config.js';
import { loadMadeJobs } from './data/jobs.js';
import { loadLocale } from './data/locale.js';
import { loadLook } from './ui/kit/look.js';
import { nameWindows } from './ui/kit/looknames.js';
import { tryUi } from './app/tryui.js';

setupTouchDevice();
setupSideFrames();   // the space beside the 4:3 login screens and Cash Shop

const PRELOAD = ['stand1', 'stand2', 'walk1', 'walk2', 'jump', 'prone', 'ladder', 'rope', 'alert',
  'swingO1', 'swingO2', 'swingO3', 'stabO1', 'swingT1', 'swingT2', 'swingT3', 'stabT1', 'swingP1', 'swingP2'];

// Firefox opens its menu bar when Alt is let go, and its File menu when F10 goes down: never, while the game is open
addEventListener('keyup', (e) => { if (e.key === 'Alt' || e.code === 'F10') e.preventDefault(); }, true);
addEventListener('keydown', (e) => { if (e.code === 'F10') e.preventDefault(); }, true);
// Alt + Enter switches between the window and full screen, as System Option's VIEWING MODE says
addEventListener('keydown', (e) => {
  if (!e.altKey || (e.code !== 'Enter' && e.code !== 'NumpadEnter')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}, true);

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const standalone = navigator.standalone
  || globalThis.matchMedia?.('(display-mode: standalone)').matches
  || globalThis.matchMedia?.('(display-mode: fullscreen)').matches;
if (standalone) addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
// ?b=: the address the game comes back by after a disconnect, so the browser has to ask the server for the page
// (Game.leave). It has done its work once the page is here: taken off the address again.
if (params.has('b')) { params.delete('b'); history.replaceState(null, '', location.pathname + (params.toString() ? `?${params}` : '') + location.hash); }

function loadingHooks() {
  const overlay = $('loading-overlay');
  return {
    onLoading: (on, text) => { overlay.classList.toggle('hidden', !on); if (text) $('loading-text').textContent = text; },
    onError: (msg) => modal({ title: 'Error', body: msg, buttons: ['OK'] }),
    onMapGone: () => modal({ title: 'Map removed', body: 'The map you were on is no longer in the game. You will be moved to Henesys.', buttons: ['OK'] }),
  };
}

async function online(assets) {
  $('loading-overlay').classList.add('hidden');
  document.body.classList.add('at-login');
  const pick = await new LoginScene($('login-root'), assets).run();
  $('login-root').replaceChildren();
  document.body.classList.remove('at-login');

  const hooks = loadingHooks();
  hooks.onLoading(true, 'Connecting to channel...');
  const net = new ChannelSession(wsTransport(bridgeUrl(pick.server, pick.port)));
  await net.ready();
  const entered = await net.enter(pick.charId);
  const s = entered.info.stats;
  hooks.onLoading(true, 'Loading character...');
  const look = new CharacterLook(assets, { skin: s.skin, face: s.face, hair: s.hair, gender: s.gender, equips: equippedIds(entered.info.inventory.equipped) });
  await look.load();
  await assets.preload(lookCanvases(look, PRELOAD));

  const game = new Game($('game-canvas'), assets, look, hooks, net);
  Object.assign(game, { server: pick.server, worldId: pick.world, channel: entered.channel ?? pick.channel, channelCount: pick.channels || 1, channelNames: pick.channelNames || [], gm: !!pick.gm, admin: pick.admin || 0, created: pick.created || 0, charSlots: pick.slots, charCount: pick.charCount, cafe: !!pick.cafe });
  if (new URLSearchParams(location.search).has('debug')) globalThis.maple = game; // inspect from the console
  await game.goOnline(entered, $('ui-root'), pick.stats?.mapId);
  game.start();
  // closing the tab, reloading or going back while in game asks first (the browser's own prompt)
  if (!standalone) addEventListener('beforeunload', (e) => { if (!game.leaving) { e.preventDefault(); e.returnValue = ''; } });
  assets.preload(lookCanvases(look, look.actionList())); // every body action, for skills
  window.game = game;
}

async function main() {
  const assets = new Assets('/assets');
  ownLooksFrom(assets);
  await Promise.all([loadZmap(assets), loadConfig()]);
  await loadLocale();
  await loadMadeJobs(assets, config.custom);
  nameWindows();
  if (params.has('ui')) { await tryUi(assets, PRELOAD, loadingHooks()); return; }   // (the interface by itself, for Voyage-Editor)
  await loadLook(assets);
  await online(assets);
}

main().catch((e) => {
  console.error(e);
  const overlay = $('loading-overlay');
  overlay.classList.remove('hidden');
  overlay.classList.add('error');
  $('loading-text').textContent = `Unable to start: ${e.message}. Check that the client server and game assets are reachable, then reload.`;
});
