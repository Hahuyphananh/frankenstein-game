import { adResult } from './base.js';
import { CrazyGamesProvider } from './crazygames.js';
import { GameDistributionProvider } from './gamedistribution.js';
import { WebsiteProvider } from './website.js';

export const AD_PROVIDERS = Object.freeze(['website', 'crazygames', 'gamedistribution']);

export const DEFAULT_AD_CONFIG = Object.freeze({
  provider: 'website',
  gameId: '',
  // Interstitials are capped per session and spaced out. Rewarded ads are
  // player-initiated and are not counted against this cap.
  minIntervalMs: 120000,
  maxPerSession: 8,
  timeoutMs: 60000,
});

export function normalizeAdConfig(value = {}) {
  const source = value && typeof value === 'object' ? value : {};
  const provider = AD_PROVIDERS.includes(source.provider) ? source.provider : 'website';
  const number = (input, fallback, min, max) =>
    Number.isFinite(input) ? Math.min(max, Math.max(min, Math.floor(input))) : fallback;

  return Object.freeze({
    provider,
    gameId: typeof source.gameId === 'string' ? source.gameId.trim() : '',
    minIntervalMs: number(source.minIntervalMs, DEFAULT_AD_CONFIG.minIntervalMs, 0, 3600000),
    maxPerSession: number(source.maxPerSession, DEFAULT_AD_CONFIG.maxPerSession, 0, 100),
    timeoutMs: number(source.timeoutMs, DEFAULT_AD_CONFIG.timeoutMs, 1000, 180000),
  });
}

export function createAdProvider(config, hooks = {}, env = {}) {
  switch (config.provider) {
    case 'crazygames':
      return new CrazyGamesProvider({
        hooks,
        win: env.window ?? globalThis.window,
        doc: env.document ?? globalThis.document,
        timeoutMs: config.timeoutMs,
        loadScriptImpl: env.loadScriptImpl,
      });
    case 'gamedistribution':
      return new GameDistributionProvider({
        gameId: config.gameId,
        hooks,
        win: env.window ?? globalThis.window,
        doc: env.document ?? globalThis.document,
        timeoutMs: config.timeoutMs,
        readyTimeoutMs: env.readyTimeoutMs,
        loadScriptImpl: env.loadScriptImpl,
      });
    case 'website':
    default:
      return new WebsiteProvider({ hooks });
  }
}

/**
 * Portal-neutral facade used by the game.
 *
 * The game only calls this API; it never touches a portal SDK directly. That
 * keeps CrazyGames, GameDistribution and the website build independent.
 */
export class AdService {
  constructor({
    config = {},
    hooks = {},
    provider = null,
    env = {},
    now = () => Date.now(),
  } = {}) {
    this.config = normalizeAdConfig(config);
    this.hooks = hooks;
    this.now = now;
    this.provider = provider ?? createAdProvider(this.config, hooks, env);
    this.initialized = false;
    this.interstitials = 0;
    this.lastInterstitialAt = null;
  }

  async init() {
    try {
      this.initialized = Boolean(await this.provider.init());
    } catch (error) {
      console.warn('[FRANKENSTEIN] Ad provider failed to initialise.', error);
      this.initialized = false;
    }
    return this.initialized;
  }

  get supported() {
    return Boolean(this.initialized && this.provider.supported);
  }

  get providerId() {
    return this.provider.id;
  }

  canShowInterstitial() {
    if (!this.supported) return false;
    if (this.interstitials >= this.config.maxPerSession) return false;
    if (this.lastInterstitialAt === null) return true;
    return this.now() - this.lastInterstitialAt >= this.config.minIntervalMs;
  }

  async requestInterstitial(placement = 'unknown') {
    if (!this.supported) return adResult({ reason: 'unsupported' });
    if (!this.canShowInterstitial()) return adResult({ reason: 'frequency-cap' });

    this.interstitials += 1;
    this.lastInterstitialAt = this.now();
    return this.provider.requestInterstitial(placement);
  }

  async requestRewarded(placement = 'unknown') {
    if (!this.supported) return adResult({ reason: 'unsupported' });
    return this.provider.requestRewarded(placement);
  }

  gameplayStart() {
    try {
      this.provider.gameplayStart?.();
    } catch {
      // Portal telemetry must never break gameplay.
    }
  }

  gameplayStop() {
    try {
      this.provider.gameplayStop?.();
    } catch {
      // Portal telemetry must never break gameplay.
    }
  }

  loadingStart() {
    try {
      this.provider.loadingStart?.();
    } catch {
      // Portal telemetry must never break gameplay.
    }
  }

  loadingStop() {
    try {
      this.provider.loadingStop?.();
    } catch {
      // Portal telemetry must never break gameplay.
    }
  }

  happytime() {
    try {
      this.provider.happytime?.();
    } catch {
      // Portal telemetry must never break gameplay.
    }
  }
}
