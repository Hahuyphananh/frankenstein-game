import { BaseAdProvider, adResult } from './base.js';

const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
const SDK_ID = 'crazygames-sdk-v3';

function loadScript(doc, src, id) {
  return new Promise((resolve, reject) => {
    if (!doc?.head || typeof doc.createElement !== 'function') {
      reject(new Error('No document available for the CrazyGames SDK.'));
      return;
    }

    const existing = doc.getElementById?.(id);
    if (existing) {
      if (existing.dataset?.loaded === 'true') {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('CrazyGames SDK failed to load.')), {
        once: true,
      });
      return;
    }

    const script = doc.createElement('script');
    script.id = id;
    script.src = src;
    script.async = true;
    script.addEventListener(
      'load',
      () => {
        script.dataset.loaded = 'true';
        resolve();
      },
      { once: true },
    );
    script.addEventListener(
      'error',
      () => reject(new Error('CrazyGames SDK failed to load.')),
      { once: true },
    );
    doc.head.appendChild(script);
  });
}

/**
 * CrazyGames SDK v3.
 *
 * `environment === 'disabled'` means the build is running outside CrazyGames
 * (including the game's own site). Every SDK call throws there, so the adapter
 * reports unsupported and the game keeps running without ads.
 */
export class CrazyGamesProvider extends BaseAdProvider {
  constructor({
    hooks = {},
    win = globalThis.window,
    doc = globalThis.document,
    timeoutMs = 60000,
    loadScriptImpl = loadScript,
  } = {}) {
    super({ hooks });
    this.id = 'crazygames';
    this.win = win;
    this.doc = doc;
    this.timeoutMs = timeoutMs;
    this.loadScriptImpl = loadScriptImpl;
    this.sdk = null;
    this.ready = false;
    this.pendingLoading = false;
  }

  async init() {
    if (this.ready) return true;
    if (!this.win) return false;

    try {
      if (!this.win.CrazyGames?.SDK) {
        await this.loadScriptImpl(this.doc, SDK_URL, SDK_ID);
      }
      const sdk = this.win.CrazyGames?.SDK;
      if (!sdk) return false;

      await sdk.init();
      if (sdk.environment === 'disabled') {
        this.sdk = null;
        return false;
      }

      this.sdk = sdk;
      this.ready = true;
      this.supported = true;
      if (this.pendingLoading) this.safeGame('loadingStart');
      return true;
    } catch (error) {
      console.warn('[FRANKENSTEIN] CrazyGames SDK unavailable.', error);
      this.sdk = null;
      this.ready = false;
      return false;
    }
  }

  request(kind, placement) {
    if (!this.ready || !this.sdk?.ad?.requestAd) {
      return Promise.resolve(adResult({ reason: 'not-ready' }));
    }

    return new Promise((resolve) => {
      let settled = false;
      let timer = null;

      const finish = (result) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.hooks.resume?.({ placement, kind });
        resolve(result);
      };

      timer = setTimeout(
        () => finish(adResult({ reason: 'timeout' })),
        this.timeoutMs,
      );

      try {
        this.sdk.ad.requestAd(kind, {
          adStarted: () => {
            if (settled) return;
            this.hooks.pause?.({ placement, kind });
          },
          adFinished: () => {
            finish(adResult({ shown: true, completed: true, reason: 'completed' }));
          },
          adError: (error) => {
            finish(
              adResult({
                reason: typeof error?.code === 'string' ? error.code : 'error',
              }),
            );
          },
        });
      } catch (error) {
        finish(adResult({ reason: 'error' }));
      }
    });
  }

  requestInterstitial(placement) {
    return this.request('midgame', placement);
  }

  requestRewarded(placement) {
    return this.request('rewarded', placement);
  }

  safeGame(method) {
    try {
      this.sdk?.game?.[method]?.();
    } catch {
      // A disabled or partially loaded SDK must never break the game loop.
    }
  }

  gameplayStart() {
    this.safeGame('gameplayStart');
  }

  gameplayStop() {
    this.safeGame('gameplayStop');
  }

  loadingStart() {
    this.pendingLoading = true;
    this.safeGame('loadingStart');
  }

  loadingStop() {
    this.pendingLoading = false;
    this.safeGame('loadingStop');
  }

  happytime() {
    this.safeGame('happytime');
  }
}
