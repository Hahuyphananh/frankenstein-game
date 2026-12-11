import test from 'node:test';
import assert from 'node:assert/strict';

import { shareText, shareUrl, trafficSource } from '../js/share.js';

test('campaign shares describe the result without a player name', () => {
  const text = shareText({
    outcome: 'won',
    mode: 'campaign',
    campaignFinal: true,
    totalTimeMs: 72400,
    campaignStats: { difficulty: 'Difficile' },
    playerName: 'Alice',
  });
  assert.match(text, /campagne/);
  assert.match(text, /1:12,4/);
  assert.match(text, /Difficile/);
  assert.doesNotMatch(text, /Alice/);
});

test('chapter, stage, Endless and Daily shares are specific', () => {
  assert.match(
    shareText({
      outcome: 'won',
      mode: 'campaign',
      stage: { index: 3, total: 3, isChapterFinal: true },
      chapter: { number: 2 },
      chapterTimeMs: 65000,
    }),
    /chapitre 2/,
  );
  assert.match(
    shareText({
      outcome: 'lost',
      mode: 'campaign',
      stage: { index: 1, total: 3, isChapterFinal: false },
    }),
    /Victor m’a rattrapé/,
  );
  assert.match(
    shareText({
      outcome: 'lost',
      mode: 'campaign',
      stage: { index: 3, total: 3, isChapterFinal: true },
      chapter: { number: 2 },
    }),
    /Victor m’a rattrapé/,
  );
  assert.match(
    shareText({ outcome: 'won', mode: 'endless', timeMs: 90000, score: 450 }),
    /Chasse sans fin/,
  );
  assert.match(
    shareText({ outcome: 'won', mode: 'daily', timeMs: 45000, score: 800 }),
    /Défi du jour/,
  );
});

test('shared URLs drop query strings and fragments', () => {
  assert.equal(
    shareUrl('https://example.com/frankenstein/?utm_source=tiktok#result'),
    'https://example.com/frankenstein/',
  );
  assert.equal(shareUrl('not a url'), '');
});

test('traffic attribution uses a campaign source or a hostname only', () => {
  assert.equal(
    trafficSource({ href: 'https://example.com/?utm_source=tiktok' }),
    'tiktok',
  );
  assert.equal(
    trafficSource({ href: 'https://example.com/?ref=reddit' }),
    'reddit',
  );
  assert.equal(
    trafficSource({
      href: 'https://example.com/',
      referrer: 'https://www.reddit.com/r/WebGames/',
      hostname: 'example.com',
    }),
    'reddit.com',
  );
  assert.equal(
    trafficSource({
      href: 'https://example.com/',
      referrer: 'https://example.com/other',
      hostname: 'example.com',
    }),
    'internal',
  );
  assert.equal(trafficSource({ href: 'https://example.com/' }), 'direct');
});
