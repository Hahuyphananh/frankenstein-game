import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AdService,
  BaseAdProvider,
  CrazyGamesProvider,
  GameDistributionProvider,
  WebsiteProvider,
  adResult,
} from '../js/ads/index.js';

class FakeProvider extends BaseAdProvider {
  constructor() {
    super();
    this.id = 'fake';
    this.supported = true;
  }
  async init() {
    return true;
  }
  async requestInterstitial() {
    return adResult({ shown: true, completed: true, reason: 'completed' });
  }
}

test('the website build has no video ads and never fakes completion', async () => {
  const service = new AdService({
    config: { provider: 'website' },
    provider: new WebsiteProvider(),
  });
  assert.equal(await service.init(), false);
  assert.equal(service.supported, false);
  const result = await service.requestInterstitial('between-stages');
  assert.equal(result.completed, false);
  assert.equal(result.shown, false);
  assert.equal(result.reason, 'unsupported');
});

test('CrazyGames reports completion only from adFinished and pauses/resumes', async () => {
  const events = [];
  const sdk = {
    environment: 'local',
    async init() {},
    ad: {
      requestAd(kind, callbacks) {
        assert.equal(kind, 'midgame');
        callbacks.adStarted();
        callbacks.adFinished();
      },
    },
  };
  const provider = new CrazyGamesProvider({
    win: { CrazyGames: { SDK: sdk } },
    doc: {},
    hooks: {
      pause: () => events.push('pause'),
      resume: () => events.push('resume'),
    },
    loadScriptImpl: async () => {},
  });

  assert.equal(await provider.init(), true);
  const result = await provider.requestInterstitial('between-stages');
  assert.equal(result.completed, true);
  assert.equal(result.shown, true);
  assert.deepEqual(events, ['pause', 'resume']);
});

test('CrazyGames adError is a failure, not a reward', async () => {
  const events = [];
  const sdk = {
    environment: 'crazygames',
    async init() {},
    ad: {
      requestAd(_kind, callbacks) {
        callbacks.adError({ code: 'unfilled', message: 'No ad available' });
      },
    },
  };
  const provider = new CrazyGamesProvider({
    win: { CrazyGames: { SDK: sdk } },
    doc: {},
    hooks: {
      pause: () => events.push('pause'),
      resume: () => events.push('resume'),
    },
    loadScriptImpl: async () => {},
  });

  await provider.init();
  const result = await provider.requestRewarded('cosmetic');
  assert.equal(result.completed, false);
  assert.equal(result.reason, 'unfilled');
  assert.deepEqual(events, ['resume']);
});

test('CrazyGames disabled environment stays playable without ads', async () => {
  const sdk = {
    environment: 'disabled',
    async init() {},
    ad: { requestAd() {} },
  };
  const provider = new CrazyGamesProvider({
    win: { CrazyGames: { SDK: sdk } },
    doc: {},
    loadScriptImpl: async () => {},
  });
  assert.equal(await provider.init(), false);
  assert.equal(provider.supported, false);
});

test('GameDistribution rewarded ads require SDK_REWARDED_WATCH_COMPLETE', async () => {
  const events = [];
  const win = {
    gdsdk: {
      showAd: async () => {},
      preloadAd: async () => {},
    },
  };
  const provider = new GameDistributionProvider({
    gameId: 'test-game',
    win,
    doc: {},
    hooks: {
      pause: () => events.push('pause'),
      resume: () => events.push('resume'),
    },
    loadScriptImpl: async () => {},
  });

  assert.equal(await provider.init(), true);
  const pending = provider.requestRewarded('cosmetic');
  win.GD_OPTIONS.onEvent({ name: 'SDK_GAME_PAUSE' });
  win.GD_OPTIONS.onEvent({ name: 'SDK_GAME_START' });
  const result = await pending;

  assert.equal(result.completed, false);
  assert.equal(result.reason, 'rewarded-incomplete');
  assert.deepEqual(events, ['pause', 'resume']);
});

test('GameDistribution grants a rewarded ad only after the completion event', async () => {
  const win = {
    gdsdk: {
      showAd: async () => {},
      preloadAd: async () => {},
    },
  };
  const provider = new GameDistributionProvider({
    gameId: 'test-game',
    win,
    doc: {},
    loadScriptImpl: async () => {},
  });

  await provider.init();
  const pending = provider.requestRewarded('cosmetic');
  win.GD_OPTIONS.onEvent({ name: 'SDK_GAME_PAUSE' });
  win.GD_OPTIONS.onEvent({ name: 'SDK_REWARDED_WATCH_COMPLETE' });
  win.GD_OPTIONS.onEvent({ name: 'SDK_GAME_START' });
  const result = await pending;

  assert.equal(result.completed, true);
  assert.equal(result.shown, true);
});

test('GameDistribution interstitial completion is driven by SDK_GAME_START', async () => {
  const win = {
    gdsdk: {
      showAd: async () => {},
      preloadAd: async () => {},
    },
  };
  const provider = new GameDistributionProvider({
    gameId: 'test-game',
    win,
    doc: {},
    loadScriptImpl: async () => {},
  });

  await provider.init();
  const pending = provider.requestInterstitial('between-stages');
  win.GD_OPTIONS.onEvent({ name: 'SDK_GAME_PAUSE' });
  win.GD_OPTIONS.onEvent({ name: 'SDK_GAME_START' });
  const result = await pending;
  assert.equal(result.completed, true);
});

test('interstitials are capped by session count and a minimum interval', async () => {
  let now = 0;
  const service = new AdService({
    config: { provider: 'website', minIntervalMs: 1000, maxPerSession: 2 },
    provider: new FakeProvider(),
    now: () => now,
  });
  await service.init();

  assert.equal((await service.requestInterstitial('a')).completed, true);
  const capped = await service.requestInterstitial('b');
  assert.equal(capped.completed, false);
  assert.equal(capped.reason, 'frequency-cap');

  now = 1000;
  assert.equal((await service.requestInterstitial('c')).completed, true);
  const sessionCap = await service.requestInterstitial('d');
  assert.equal(sessionCap.reason, 'frequency-cap');
});

test('a provider that never calls back times out as a failure', async () => {
  const win = {
    gdsdk: {
      showAd: () => new Promise(() => {}),
      preloadAd: async () => {},
    },
  };
  const provider = new GameDistributionProvider({
    gameId: 'test-game',
    win,
    doc: {},
    timeoutMs: 10,
    loadScriptImpl: async () => {},
  });
  await provider.init();
  const result = await provider.requestInterstitial('between-stages');
  assert.equal(result.completed, false);
  assert.equal(result.reason, 'timeout');
});
