/**
 * Consent-gated, anonymous gameplay analytics.
 *
 * Delivery is PostHog's public batch endpoint by default, or a first-party
 * collector when `analytics.endpoint` is configured. Nothing is sent until the
 * player explicitly accepts, and Do Not Track / Global Privacy Control always
 * count as a refusal.
 *
 * Privacy rules enforced here, not at call sites:
 *   - no player name, email, account or free text is accepted;
 *   - only a fixed event list and a fixed property allowlist leave the page;
 *   - the only identifier is a random local ID, created after consent, used to
 *     count repeat visits and session duration; withdrawing consent deletes it;
 *   - requests are cookie-less (`credentials: 'omit'`);
 *   - analytics failure never affects gameplay.
 */

import { analyticsConfig, isAnalyticsConfigured } from './services.js';

export const ANALYTICS_CONSENT_KEY = 'frankenstein:analytics-consent:v1';
export const ANALYTICS_CONSENT_VERSION = 1;
export const ANALYTICS_ANON_KEY = 'frankenstein:analytics-anon:v1';
export const ANALYTICS_VISITS_KEY = 'frankenstein:analytics-visits:v1';

const MAX_QUEUE = 40;
const MAX_VISITS = 9999;

/** Fixed event vocabulary. Unknown names are dropped. */
const ALLOWED_EVENTS = new Set([
  'session_start',
  'session_end',
  'player_returned',
  'consent_granted',
  'game_started',
  'game_mode_selected',
  'tutorial_started',
  'tutorial_completed',
  'stage_started',
  'stage_completed',
  'stage_failed',
  'stage_ended',
  'campaign_completed',
  'daily_challenge_completed',
  'achievement_unlocked',
  'run_abandoned',
  'enemy_alert',
  'boss_awake',
  'lab_switch',
  'arctic_final_sprint',
  'ad_interstitial',
  'ad_rewarded',
  'cosmetic_equipped',
  'cosmetic_unlocked',
  'landing_view',
  'play_click',
  'share_result',
]);

/** The only fields an event may carry. Anything else is dropped. */
const ALLOWED_PROPS = new Set([
  'mode',
  'difficulty',
  'chapterId',
  'chapterLabel',
  'stageId',
  'stageIndex',
  'campaignStage',
  'campaignTotal',
  'mapId',
  'characterId',
  'outcome',
  'win',
  'cause',
  'durationMs',
  'sessionDurationMs',
  'sessionCount',
  'firstSession',
  'returning',
  'score',
  'scoreType',
  'tutorialState',
  'tutorialStep',
  'achievementId',
  'achievementCount',
  'guardCount',
  'enemyCount',
  'hasBoss',
  'boss',
  'cutPower',
  'pressed',
  'total',
  'challengeKey',
  'challengeType',
  'kind',
  'arena',
  'day',
  'type',
  'placement',
  'completed',
  'reason',
  'provider',
  'cosmeticId',
  'slot',
  'trafficSource',
  'source',
  'method',
  'shared',
]);

function safeStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function sanitizeProps(props) {
  const safe = {};
  if (!props || typeof props !== 'object') return safe;

  for (const [key, value] of Object.entries(props)) {
    if (!ALLOWED_PROPS.has(key)) continue;
    if (typeof value === 'number' && Number.isFinite(value)) {
      safe[key] = Math.round(value);
    } else if (typeof value === 'string') {
      safe[key] = value.slice(0, 80);
    } else if (typeof value === 'boolean') {
      safe[key] = value;
    }
  }

  return safe;
}

/** Browsers can signal an opt-out before we ever ask. Treat it as a refusal. */
export function analyticsOptedOut() {
  try {
    return Boolean(
      navigator.globalPrivacyControl === true ||
        navigator.doNotTrack === '1' ||
        window.doNotTrack === '1' ||
        navigator.msDoNotTrack === '1',
    );
  } catch {
    return false;
  }
}

/** Null means the player has not decided yet. */
export function loadAnalyticsConsent() {
  try {
    const raw = window.localStorage.getItem(ANALYTICS_CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.version !== ANALYTICS_CONSENT_VERSION) return null;
    return parsed.choice === 'granted' || parsed.choice === 'denied' ? parsed.choice : null;
  } catch {
    return null;
  }
}

export function saveAnalyticsConsent(choice) {
  try {
    window.localStorage.setItem(
      ANALYTICS_CONSENT_KEY,
      JSON.stringify({
        version: ANALYTICS_CONSENT_VERSION,
        choice,
        at: new Date().toISOString(),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Withdrawing consent also removes the random ID and visit counter. */
export function clearAnalyticsIdentity(storage = safeStorage()) {
  try {
    storage?.removeItem(ANALYTICS_ANON_KEY);
    storage?.removeItem(ANALYTICS_VISITS_KEY);
    return true;
  } catch {
    return false;
  }
}

function randomId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `anon-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function readVisits(storage) {
  try {
    const value = Number.parseInt(storage?.getItem(ANALYTICS_VISITS_KEY) ?? '0', 10);
    return Number.isFinite(value) && value > 0 ? Math.min(MAX_VISITS, value) : 0;
  } catch {
    return 0;
  }
}

function writeVisits(storage, count) {
  try {
    storage?.setItem(ANALYTICS_VISITS_KEY, String(Math.min(MAX_VISITS, count)));
  } catch {
    /* storage can be unavailable in private mode */
  }
}

function getOrCreateId(storage, createId) {
  try {
    const existing = storage?.getItem(ANALYTICS_ANON_KEY);
    if (existing && existing.length <= 80) return existing;
    const created = createId();
    storage?.setItem(ANALYTICS_ANON_KEY, created);
    return created;
  } catch {
    return createId();
  }
}

export class Analytics {
  constructor({
    consent = null,
    config = analyticsConfig(),
    storage = safeStorage(),
    fetchImpl = typeof fetch === 'function' ? fetch.bind(globalThis) : null,
    beacon = typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
      ? navigator.sendBeacon.bind(navigator)
      : null,
    now = () => Date.now(),
    createId = randomId,
  } = {}) {
    this.config = config ?? {};
    this.storage = storage;
    this.fetchImpl = fetchImpl;
    this.beacon = beacon;
    this.now = now;
    this.createId = createId;
    this.provider = this.config.endpoint ? 'collector' : 'posthog';
    this.endpoint = this.config.endpoint
      ? this.config.endpoint
      : this.config.projectKey
        ? `${String(this.config.host ?? 'https://us.i.posthog.com').replace(/\/$/, '')}/batch/`
        : '';
    this.enabled = consent === 'granted' && isAnalyticsConfigured(this.config);
    this.queue = [];
    this.anonymousId = null;
    this.sessionStarted = false;
    this.sessionStartedAt = 0;
    this.sessionCount = 0;
    this.firstSession = false;

    this.handlePageHide = () => this.endSession();
    this.handleVisibility = () => {
      if (document.visibilityState === 'hidden') this.flush({ beacon: true });
    };

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', this.handlePageHide);
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this.handleVisibility);
    }

    if (this.enabled) this.beginSession();
  }

  get configured() {
    return isAnalyticsConfigured(this.config);
  }

  get sessionDurationMs() {
    return this.sessionStarted ? Math.max(0, this.now() - this.sessionStartedAt) : 0;
  }

  setConsent(granted) {
    const next = Boolean(granted);
    if (!next) {
      this.queue = [];
      this.enabled = false;
      this.sessionStarted = false;
      this.anonymousId = null;
      clearAnalyticsIdentity(this.storage);
      return;
    }

    this.enabled = this.configured;
    if (this.enabled) this.beginSession();
  }

  /** Idempotent for one page load; a returning visit is counted once. */
  beginSession() {
    if (!this.enabled || this.sessionStarted) return false;

    this.anonymousId = getOrCreateId(this.storage, this.createId);
    const previousVisits = readVisits(this.storage);
    this.firstSession = previousVisits === 0;
    this.sessionCount = previousVisits + 1;
    writeVisits(this.storage, this.sessionCount);
    this.sessionStarted = true;
    this.sessionStartedAt = this.now();

    this.track('session_start', {
      firstSession: this.firstSession,
      returning: !this.firstSession,
      sessionCount: this.sessionCount,
    });
    if (!this.firstSession) {
      this.track('player_returned', { sessionCount: this.sessionCount });
    }
    return true;
  }

  track(name, props = {}) {
    if (!this.enabled || typeof name !== 'string' || !ALLOWED_EVENTS.has(name)) return false;
    if (!this.sessionStarted) this.beginSession();
    if (!this.anonymousId) return false;

    this.queue.push({
      event: name,
      properties: {
        distinct_id: this.anonymousId,
        ...sanitizeProps(props),
      },
      t: this.now(),
    });
    if (this.queue.length >= MAX_QUEUE) this.flush();
    return true;
  }

  /**
   * Send the queued batch. Returns a promise that resolves to whether the
   * transport accepted it; failures are re-queued for the next attempt.
   */
  flush({ beacon = false } = {}) {
    if (!this.enabled || !this.endpoint || !this.queue.length) {
      return Promise.resolve(false);
    }

    const events = this.queue;
    this.queue = [];
    const body = JSON.stringify(
      this.provider === 'posthog'
        ? {
            api_key: this.config.projectKey,
            batch: events.map((entry) => ({
              event: entry.event,
              properties: entry.properties,
              timestamp: new Date(entry.t).toISOString(),
            })),
          }
        : { events },
    );

    try {
      if (beacon && this.beacon) {
        const accepted = this.beacon(
          this.endpoint,
          new Blob([body], { type: 'application/json' }),
        );
        if (accepted && typeof accepted.then === 'function') {
          return Promise.resolve(accepted).then((ok) =>
            ok ? true : this.sendFetch(body, events),
          );
        }
        if (accepted) return Promise.resolve(true);
      }

      return this.sendFetch(body, events);
    } catch {
      this.queue = events.concat(this.queue).slice(-MAX_QUEUE);
      return Promise.resolve(false);
    }
  }

  sendFetch(body, events) {
    if (!this.fetchImpl) {
      this.queue = events.concat(this.queue).slice(-MAX_QUEUE);
      return Promise.resolve(false);
    }

    return this.fetchImpl(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      credentials: 'omit',
      keepalive: true,
    })
      .then((response) => {
        if (!response?.ok) throw new Error(`Analytics HTTP ${response?.status ?? 'error'}`);
        return true;
      })
      .catch(() => {
        this.queue = events.concat(this.queue).slice(-MAX_QUEUE);
        return false;
      });
  }

  /** Called on pagehide: one final session duration event, then a beacon. */
  endSession() {
    if (!this.sessionStarted) return Promise.resolve(false);
    const durationMs = this.sessionDurationMs;
    this.track('session_end', { sessionDurationMs: durationMs });
    this.sessionStarted = false;
    return this.flush({ beacon: true });
  }

  destroy() {
    this.endSession();
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', this.handlePageHide);
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this.handleVisibility);
    }
  }
}
