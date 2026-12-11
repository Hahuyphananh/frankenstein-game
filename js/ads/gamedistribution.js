import { BaseAdProvider, adResult } from './base.js';

const SDK_URL = 'https://html5.api.gamedistribution.com/main.min.js';
const SDK_ID = 'gamedistribution-jssdk';

function loadScript(doc, src, id) {
  return new Promise((resolve, reject) => {
    if (!doc?.head || typeof doc.createElement !== 'function') {
      reject(new Error('No document available for the GameDistribution SDK.'));
      return;
    }

    const existing = doc.getElementById?.(id);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('GameDistribution SDK failed to load.')), {
        once: true,
      });
      return;
    }

    const script = doc.createElement('script');
    script.id = id;
    script.src = src;
    script.async = true;
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener(
      'error',
      () => reject(new Error('GameDistribution SDK failed to load.')),
      { once: true },
    );
    doc.head.appendChild(script);
  });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * GameDistribution HTML5 SDK.
 *
 * The SDK is event-driven. `SDK_GAME_PAUSE` / `SDK_GAME_START` pause and
 * resume the game, and a rewarded ad is only complete after
 * `SDK_REWARDED_WATCH_COMPLETE`. `showAd()` resolving is not proof that a
 * rewarded ad was watched, so it is never used as the reward signal.
 */
export class GameDistributionProvider extends BaseAdProvider {
  constructor({
    gameId = '',
    hooks = {},
    win = globalThis.window,
    doc = globalThis.document,
    timeoutMs = 60000,
    readyTimeoutMs = 15000,
    loadScriptImpl = loadScript,
  } = {}) {
    super({ hooks });
    this.id = 'gamedistribution';
    this.gameId = String(gameId || '').trim();
    this.win = win;
    this.doc = doc;
    this.timeoutMs = timeoutMs;
    this.readyTimeoutMs = readyTimeoutMs;
    this.loadScriptImpl = loadScriptImpl;
    this.sdk = null;
    this.ready = false;
    this.pending = null;
    this.adActive = false;
    this.rewardedComplete = false;
    this.resolveReady = null;
  }

  async init() {
    if (this.ready) return true;
    if (!this.win || !this.gameId) return false;

    const ready = new Promise((resolve) => {
      this.resolveReady = resolve;
    });

    try {
      this.win.GD_OPTIONS = {
        gameId: this.gameId,
        onEvent: (event) => this.handleEvent(event),
      };

      if (!this.win.gdsdk) {
        // A blocked or already-loaded script must not hang initialisation.
        await Promise.race([
          this.loadScriptImpl(this.doc, SDK_URL, SDK_ID),
          wait(this.readyTimeoutMs),
        ]);
      }

      if (!this.win.gdsdk) {
        await Promise.race([ready, wait(this.readyTimeoutMs)]);
      }

      if (!this.win.gdsdk) return false;
      this.sdk = this.win.gdsdk;
      this.ready = true;
      this.supported = true;
      this.preloadRewarded();
      return true;
    } catch (error) {
      console.warn('[FRANKENSTEIN] GameDistribution SDK unavailable.', error);
      this.sdk = null;
      this.ready = false;
      return false;
    }
  }

  preloadRewarded() {
    try {
      const preload = this.sdk?.preloadAd?.('rewarded');
      preload?.catch?.(() => {});
    } catch {
      // Preloading is an optimisation; a failure must not affect the game.
    }
  }

  handleEvent(event) {
    const name = event?.name;
    if (name === 'SDK_READY') {
      this.resolveReady?.();
      return;
    }
    if (name === 'SDK_GAME_PAUSE') {
      if (this.adActive) this.hooks.pause?.({ provider: this.id });
      return;
    }
    if (name === 'SDK_GAME_START') {
      if (!this.adActive) return;
      if (this.pending?.kind === 'rewarded' && !this.rewardedComplete) {
        this.finish(adResult({ reason: 'rewarded-incomplete' }));
        return;
      }
      this.finish(adResult({ shown: true, completed: true, reason: 'completed' }));
      return;
    }
    if (name === 'SDK_REWARDED_WATCH_COMPLETE') {
      this.rewardedComplete = true;
      return;
    }
    if (name === 'SDK_ERROR' && this.adActive) {
      this.finish(adResult({ reason: 'sdk-error' }));
    }
  }

  finish(result) {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    this.adActive = false;
    if (pending.timer) clearTimeout(pending.timer);
    this.hooks.resume?.({ provider: this.id, kind: pending.kind });
    pending.resolve(result);
  }

  request(kind, placement) {
    if (!this.ready || !this.sdk?.showAd) {
      return Promise.resolve(adResult({ reason: 'not-ready' }));
    }
    if (this.pending) {
      return Promise.resolve(adResult({ reason: 'busy' }));
    }

    this.adActive = true;
    this.rewardedComplete = false;

    return new Promise((resolve) => {
      const pending = { kind, placement, resolve, timer: null };
      this.pending = pending;
      pending.timer = setTimeout(
        () => this.finish(adResult({ reason: 'timeout' })),
        this.timeoutMs,
      );

      try {
        const shown = this.sdk.showAd(kind);
        shown?.catch?.(() => this.finish(adResult({ reason: 'error' })));
      } catch {
        this.finish(adResult({ reason: 'error' }));
      }
    });
  }

  requestInterstitial(placement) {
    return this.request('interstitial', placement);
  }

  requestRewarded(placement) {
    return this.request('rewarded', placement);
  }
}
