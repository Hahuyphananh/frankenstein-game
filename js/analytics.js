/**
 * First-party, consent-gated gameplay analytics.
 *
 * Privacy choices are enforced here rather than left to call sites:
 *   - nothing is queued until the player explicitly accepts;
 *   - no identifiers: no cookie or localStorage ID, no session ID;
 *   - no personal data: the player name never leaves the page;
 *   - only a fixed set of gameplay fields is accepted (allowlist below);
 *   - requests are cookie-less (`credentials: 'omit'`);
 *   - Do Not Track and Global Privacy Control count as a refusal.
 *
 * Events are batched in memory and sent as one POST on the way out. With
 * ANALYTICS_ENDPOINT empty the batch stays in memory, which is the default
 * until a collector exists.
 */

export const ANALYTICS_CONSENT_KEY = 'frankenstein:analytics-consent:v1';
export const ANALYTICS_CONSENT_VERSION = 1;

/** Set this to your collector URL to start sending. Events are anonymous. */
export const ANALYTICS_ENDPOINT = '';

const MAX_QUEUE = 40;

/** The only fields an event may carry. Anything else is dropped. */
const ALLOWED_PROPS = new Set([
  'difficulty',
  'mapId',
  'characterId',
  'outcome',
  'cause',
  'durationMs',
  'stageIndex',
]);

function sanitizeProps(props) {
  const safe = {};
  if (!props || typeof props !== 'object') return safe;

  for (const [key, value] of Object.entries(props)) {
    if (!ALLOWED_PROPS.has(key)) continue;
    if (typeof value === 'number' && Number.isFinite(value)) {
      safe[key] = Math.round(value);
    } else if (typeof value === 'string') {
      safe[key] = value.slice(0, 40);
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

export class Analytics {
  constructor({ consent = null, endpoint = ANALYTICS_ENDPOINT } = {}) {
    this.endpoint = endpoint;
    this.enabled = consent === 'granted';
    this.queue = [];

    this.handlePageHide = () => this.flush({ beacon: true });
    this.handleVisibility = () => {
      if (document.visibilityState === 'hidden') this.flush({ beacon: true });
    };

    window.addEventListener('pagehide', this.handlePageHide);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  setConsent(granted) {
    const next = Boolean(granted);
    if (this.enabled && !next) this.queue = [];
    this.enabled = next;
  }

  track(name, props = {}) {
    if (!this.enabled || typeof name !== 'string' || !name) return false;

    this.queue.push({ name: name.slice(0, 40), t: Date.now(), ...sanitizeProps(props) });
    if (this.queue.length >= MAX_QUEUE) this.flush();
    return true;
  }

  flush({ beacon = false } = {}) {
    if (!this.enabled || !this.endpoint || !this.queue.length) return;

    const events = this.queue;
    this.queue = [];
    const body = JSON.stringify({ events });

    try {
      if (beacon && navigator.sendBeacon) {
        navigator.sendBeacon(
          this.endpoint,
          new Blob([body], { type: 'application/json' }),
        );
        return;
      }

      fetch(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        credentials: 'omit',
        keepalive: true,
      }).catch(() => {});
    } catch {
      /* Analytics must never break the game. */
    }
  }

  destroy() {
    this.flush({ beacon: true });
    window.removeEventListener('pagehide', this.handlePageHide);
    document.removeEventListener('visibilitychange', this.handleVisibility);
  }
}
