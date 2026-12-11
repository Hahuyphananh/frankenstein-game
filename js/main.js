import { AudioBus } from './audio.js';
import { Game } from './game.js';
import { Keyboard } from './input.js';
import { MAZE } from './maze.js';
import { StageRenderer } from './renderer.js';
import { loadSettings, saveSettings } from './storage.js';

function boot() {
  const canvas = document.getElementById('stage-canvas');
  if (!canvas) throw new Error('Missing #stage-canvas.');

  const settings = loadSettings();
  const audio = new AudioBus({ enabled: settings.sound });
  const keyboard = new Keyboard();
  const renderer = new StageRenderer(canvas, { maze: MAZE });
  const game = new Game({
    settings,
    audio,
    renderer,
    keyboard,
    maze: MAZE,
    persist: saveSettings,
  });

  game.init();

  // Opt-in handle for automated checks; never exposed for normal play.
  if (new URLSearchParams(window.location.search).has('debug')) {
    window.__FRANKENSTEIN_GAME__ = game;
    window.__FRANKENSTEIN_ANALYTICS__ = game.analytics;
  }

  document.documentElement.dataset.app = 'ready';
}

const BOOT_RELOAD_KEY = 'frankenstein:boot-reload';

/**
 * A stale cached module next to a fresh page used to throw during boot and
 * leave every button dead. The failure now gets one guarded reload (the usual
 * cause), then a visible way out instead of an uncaught error.
 */
function showStartupError(error) {
  document.documentElement.dataset.app = 'error';
  console.error('[FRANKENSTEIN] Failed to start.', error);
  if (document.getElementById('boot-error')) return;

  const panel = document.createElement('div');
  panel.id = 'boot-error';
  panel.setAttribute('role', 'alert');
  panel.style.cssText =
    'position:fixed;inset:auto 16px 16px;z-index:9999;padding:16px 18px;' +
    'border:1px solid rgba(214,179,106,0.5);background:#090d10;color:#ece3cf;' +
    'font:14px/1.5 system-ui,sans-serif;display:grid;gap:10px;';

  const title = document.createElement('p');
  title.style.cssText = 'margin:0;font-weight:600';
  title.textContent = 'Le jeu n’a pas pu démarrer.';

  const copy = document.createElement('p');
  copy.style.cssText = 'margin:0;color:#aaa18f';
  copy.textContent =
    'Une ancienne version est peut-être restée en cache. Rechargez la page ; si le problème reste, videz le cache du navigateur.';

  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Recharger';
  button.style.cssText =
    'justify-self:start;padding:10px 16px;border:1px solid rgba(214,179,106,0.6);' +
    'background:rgba(214,179,106,0.12);color:#ece3cf;font:inherit;cursor:pointer';
  button.addEventListener('click', () => window.location.reload());

  panel.append(title, copy, button);
  document.body.append(panel);
}

try {
  boot();
} catch (error) {
  showStartupError(error);

  let alreadyReloaded = true;
  try {
    alreadyReloaded = sessionStorage.getItem(BOOT_RELOAD_KEY) === '1';
    if (!alreadyReloaded) sessionStorage.setItem(BOOT_RELOAD_KEY, '1');
  } catch {
    // Storage can be blocked; the visible notice is still shown.
  }
  if (!alreadyReloaded) window.location.reload();
}
