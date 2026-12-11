import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ANALYTICS_ANON_KEY,
  ANALYTICS_CONSENT_KEY,
  ANALYTICS_VISITS_KEY,
  Analytics,
  analyticsOptedOut,
  clearAnalyticsIdentity,
  loadAnalyticsConsent,
  saveAnalyticsConsent,
} from '../js/analytics.js';

class MemoryStorage {
  constructor(seed = {}) {
    this.map = new Map(Object.entries(seed));
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
}

function installBrowser({ storage = new MemoryStorage(), gpc = false, beacon = null } = {}) {
  const listeners = new Map();
  const windowObject = {
    localStorage: storage,
    doNotTrack: '0',
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: (name) => listeners.delete(name),
  };
  const documentObject = {
    visibilityState: 'visible',
    addEventListener: (name, handler) => listeners.set(`doc:${name}`, handler),
    removeEventListener: (name) => listeners.delete(`doc:${name}`),
  };
  const navigatorObject = {
    globalPrivacyControl: gpc,
    doNotTrack: '0',
    msDoNotTrack: '0',
    sendBeacon: beacon,
  };
  Object.defineProperty(globalThis, 'window', { value: windowObject, configurable: true });
  Object.defineProperty(globalThis, 'document', { value: documentObject, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: navigatorObject, configurable: true });
  return { storage, listeners };
}

function response(ok = true, status = 200) {
  return { ok, status };
}

test('analytics sends nothing before consent', async () => {
  installBrowser();
  let calls = 0;
  const analytics = new Analytics({
    consent: null,
    config: { endpoint: 'https://collector.test/events' },
    fetchImpl: async () => {
      calls += 1;
      return response();
    },
  });

  assert.equal(analytics.track('stage_started', { mode: 'campaign' }), false);
  assert.equal(await analytics.flush(), false);
  assert.equal(calls, 0);
  assert.equal(analytics.queue.length, 0);
});

test('consent sends an anonymous PostHog batch and drops non-allowlisted fields', async () => {
  installBrowser();
  const bodies = [];
  const analytics = new Analytics({
    consent: 'granted',
    config: { projectKey: 'phc_public_test', host: 'https://us.i.posthog.com' },
    fetchImpl: async (_url, options) => {
      bodies.push(JSON.parse(options.body));
      return response();
    },
    createId: () => 'anon-test-id',
  });

  assert.equal(
    analytics.track('stage_started', {
      mode: 'campaign',
      difficulty: 'normal',
      score: 120,
      playerName: 'Alice',
      email: 'alice@example.com',
    }),
    true,
  );
  assert.equal(analytics.track('not_an_event', { mode: 'campaign' }), false);
  assert.equal(await analytics.flush(), true);

  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].api_key, 'phc_public_test');
  assert.equal(bodies[0].batch.length, 2);
  const started = bodies[0].batch.find((event) => event.event === 'stage_started');
  assert.equal(started.properties.distinct_id, 'anon-test-id');
  assert.equal(started.properties.mode, 'campaign');
  assert.equal(started.properties.score, 120);
  assert.equal(started.properties.playerName, undefined);
  assert.equal(started.properties.email, undefined);
  assert.ok(started.timestamp);
});

test('consent without a configured provider stays silent', async () => {
  installBrowser();
  let calls = 0;
  const analytics = new Analytics({
    consent: 'granted',
    config: { projectKey: '', endpoint: '' },
    fetchImpl: async () => {
      calls += 1;
      return response();
    },
  });
  assert.equal(analytics.enabled, false);
  assert.equal(analytics.track('stage_started', { mode: 'campaign' }), false);
  assert.equal(await analytics.flush(), false);
  assert.equal(calls, 0);
  assert.equal(analytics.queue.length, 0);
});

test('Global Privacy Control is treated as a refusal', () => {
  installBrowser({ gpc: true });
  assert.equal(analyticsOptedOut(), true);
});

test('withdrawing consent clears the queue and the anonymous identity', async () => {
  const { storage } = installBrowser();
  storage.setItem(ANALYTICS_ANON_KEY, 'old-id');
  storage.setItem(ANALYTICS_VISITS_KEY, '4');
  const analytics = new Analytics({
    consent: 'granted',
    config: { endpoint: 'https://collector.test/events' },
    fetchImpl: async () => response(),
  });
  analytics.track('stage_started', { mode: 'campaign' });
  analytics.setConsent(false);

  assert.equal(analytics.queue.length, 0);
  assert.equal(storage.getItem(ANALYTICS_ANON_KEY), null);
  assert.equal(storage.getItem(ANALYTICS_VISITS_KEY), null);
  assert.equal(await analytics.flush(), false);
});

test('a returning visit emits player_returned and increments the session count', async () => {
  const { storage } = installBrowser();
  storage.setItem(ANALYTICS_VISITS_KEY, '2');
  const bodies = [];
  const analytics = new Analytics({
    consent: 'granted',
    config: { endpoint: 'https://collector.test/events' },
    fetchImpl: async (_url, options) => {
      bodies.push(JSON.parse(options.body));
      return response();
    },
    createId: () => 'returning-id',
  });
  await analytics.flush();

  const events = bodies[0].events;
  const start = events.find((event) => event.event === 'session_start');
  const returned = events.find((event) => event.event === 'player_returned');
  assert.equal(start.properties.firstSession, false);
  assert.equal(start.properties.sessionCount, 3);
  assert.equal(returned.properties.sessionCount, 3);
  assert.equal(storage.getItem(ANALYTICS_VISITS_KEY), '3');
});

test('a failed delivery is re-queued and can be retried without breaking the game', async () => {
  installBrowser();
  let fail = true;
  const analytics = new Analytics({
    consent: 'granted',
    config: { endpoint: 'https://collector.test/events' },
    fetchImpl: async () => {
      if (fail) throw new Error('offline');
      return response();
    },
  });
  analytics.track('stage_started', { mode: 'campaign' });
  assert.equal(await analytics.flush(), false);
  assert.ok(analytics.queue.length >= 1);

  fail = false;
  assert.equal(await analytics.flush(), true);
  assert.equal(analytics.queue.length, 0);
});

test('session end carries duration and uses the beacon transport', async () => {
  installBrowser();
  let beaconBody = '';
  const analytics = new Analytics({
    consent: 'granted',
    config: { endpoint: 'https://collector.test/events' },
    now: (() => {
      let value = 1000;
      return () => {
        value += 5000;
        return value;
      };
    })(),
    beacon: async (_url, blob) => {
      beaconBody = await blob.text();
      return true;
    },
    fetchImpl: async () => response(),
  });
  analytics.track('stage_started', { mode: 'campaign' });
  await analytics.endSession();

  const body = JSON.parse(beaconBody);
  const end = body.events.find((event) => event.event === 'session_end');
  assert.ok(end);
  assert.ok(end.properties.sessionDurationMs >= 5000);
});

test('marketing events are allowlisted and drop personal fields', () => {
  installBrowser();
  const analytics = new Analytics({
    consent: 'granted',
    config: { endpoint: 'https://collector.test/events' },
    fetchImpl: async () => response(),
  });

  assert.equal(
    analytics.track('landing_view', {
      trafficSource: 'tiktok',
      referrer: 'https://private.example/path',
    }),
    true,
  );
  assert.equal(
    analytics.track('play_click', { mode: 'campaign', source: 'menu', playerName: 'Alice' }),
    true,
  );
  assert.equal(
    analytics.track('share_result', {
      mode: 'endless',
      outcome: 'won',
      method: 'native',
      shared: true,
      email: 'alice@example.com',
    }),
    true,
  );

  const byEvent = Object.fromEntries(
    analytics.queue.map((entry) => [entry.event, entry.properties]),
  );
  const landing = byEvent.landing_view;
  const play = byEvent.play_click;
  const share = byEvent.share_result;
  assert.equal(landing.trafficSource, 'tiktok');
  assert.equal(landing.referrer, undefined);
  assert.equal(play.source, 'menu');
  assert.equal(play.playerName, undefined);
  assert.equal(share.method, 'native');
  assert.equal(share.shared, true);
  assert.equal(share.email, undefined);
});

test('consent storage is versioned and identity removal is safe', () => {
  const { storage } = installBrowser();
  assert.equal(loadAnalyticsConsent(), null);
  assert.equal(saveAnalyticsConsent('granted'), true);
  assert.equal(loadAnalyticsConsent(), 'granted');
  storage.setItem(ANALYTICS_CONSENT_KEY, JSON.stringify({ version: 0, choice: 'granted' }));
  assert.equal(loadAnalyticsConsent(), null);
  assert.equal(clearAnalyticsIdentity(storage), true);
});
