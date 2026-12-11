import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ENDLESS_ARENAS,
  ENDLESS_TIERS,
  dailyChallengeFor,
  dailyKey,
  dailyResetAt,
  dailyScore,
  endlessArenaForRun,
  endlessScore,
  endlessTierFor,
  endlessXpFor,
  normalizeModeState,
} from '../js/modes.js';

test('Endless pressure rises in readable tiers, not one speed spike', () => {
  assert.equal(endlessTierFor(0).guards, 1);
  assert.equal(endlessTierFor(34_999).guards, 1);
  assert.equal(endlessTierFor(35_000).guards, 2);
  assert.equal(endlessTierFor(80_000).guards, 3);
  assert.equal(endlessTierFor(210_000).guards, 3);

  let previous = ENDLESS_TIERS[0];
  for (const tier of ENDLESS_TIERS.slice(1)) {
    assert.ok(tier.at > previous.at, 'tier thresholds must be strictly increasing');
    assert.ok(tier.speed >= previous.speed, 'speed must not fall between tiers');
    assert.ok(tier.sight >= previous.sight, 'sight must not fall between tiers');
    assert.ok(tier.pause <= previous.pause, 'recovery must not grow between tiers');
    previous = tier;
  }
});

test('Endless arenas rotate deterministically and stay in the pool', () => {
  const first = endlessArenaForRun(0);
  assert.equal(first.id, ENDLESS_ARENAS[0].id);
  assert.equal(endlessArenaForRun(ENDLESS_ARENAS.length).id, first.id);
  for (let run = 0; run < 40; run += 1) {
    assert.ok(ENDLESS_ARENAS.includes(endlessArenaForRun(run)));
  }
});

test('Endless scoring counts time and unique encounters and cannot farm short runs', () => {
  assert.equal(endlessScore(4_999, 99), 0);
  assert.equal(endlessScore(5_000, 0), 50);
  assert.equal(endlessScore(10_000, 2), 150);
  assert.equal(endlessScore(10_000, 200), 100 + 99 * 25);
  assert.equal(endlessScore(10_000, -2), 100);
  assert.equal(endlessScore(3_600_000, 0), 1800 * 10);

  assert.equal(endlessXpFor(500, false, 60_000), 0, 'only a best pays XP');
  assert.equal(endlessXpFor(500, true, 4_999), 0, 'too-short runs never pay');
  assert.ok(endlessXpFor(500, true, 60_000) > 0);
  assert.ok(endlessXpFor(99_999, true, 60_000) <= 180);
});

test('Daily challenges are deterministic within a UTC date and change at midnight UTC', () => {
  const morning = new Date('2026-12-11T00:00:01Z');
  const evening = new Date('2026-12-11T23:59:59Z');
  const nextDay = new Date('2026-12-12T00:00:01Z');

  const a = dailyChallengeFor(morning);
  const b = dailyChallengeFor(evening);
  const c = dailyChallengeFor(nextDay);

  assert.equal(dailyKey(morning), '2026-12-11');
  assert.deepEqual(a, b);
  assert.equal(a.key, '2026-12-11');
  assert.equal(c.key, '2026-12-12');
  assert.notDeepEqual(
    { map: a.mapId, difficulty: a.difficulty, type: a.type },
    { map: c.mapId, difficulty: c.difficulty, type: c.type },
  );
  assert.ok(dailyResetAt(evening) > evening.getTime());
});

test('Daily generation produces a coherent objective and local-only reward', () => {
  for (let day = 1; day <= 12; day += 1) {
    const challenge = dailyChallengeFor(new Date(Date.UTC(2026, 0, day, 12)));
    assert.ok(challenge.mapId);
    assert.ok(challenge.title.length > 0);
    assert.ok(challenge.goal.length > 0);
    assert.ok(challenge.scoreRule.length > 0);
    assert.equal(challenge.localOnly, true);
    assert.ok(challenge.rewardXp > 0);
    assert.ok(challenge.limitMs > 0);
    assert.equal(challenge.objectives.relics, challenge.relics);
    assert.equal(challenge.objectives.doors, challenge.doors);
    assert.equal(challenge.objectives.guards, challenge.guards);

    if (challenge.type === 'survive') {
      assert.equal(challenge.relics, 0);
      assert.equal(challenge.doors, 0);
      assert.equal(challenge.surviveMs, challenge.limitMs);
    } else if (challenge.type === 'collect') {
      assert.equal(challenge.relics, 4);
      assert.equal(challenge.doors, 0);
    } else {
      assert.equal(challenge.doors, 1);
      assert.ok(challenge.relics >= 2);
    }
  }
});

test('Daily scoring rewards speed and collected indices, or pure survival', () => {
  assert.ok(dailyScore({ type: 'escape', timeMs: 10_000, relics: 3, limitMs: 150_000 }) >
    dailyScore({ type: 'escape', timeMs: 80_000, relics: 3, limitMs: 150_000 }));
  assert.equal(dailyScore({ type: 'survive', timeMs: 30_000 }), 600);
  assert.equal(dailyScore({ type: 'escape', timeMs: 500_000, relics: 0, limitMs: 150_000 }), 0);
});

test('Mode save normalisation rejects malformed data and counts completed days', () => {
  const state = normalizeModeState({
    endless: { bestScore: -4, bestTimeMs: 20_000, runs: 3, lastScore: 450 },
    daily: {
      records: {
        '2026-12-11': { completed: true, score: 900, timeMs: 50_000, at: 'x' },
        'not-a-date': { completed: true, score: 999 },
        '2026-12-12': { completed: false, score: 999 },
      },
    },
  });
  assert.equal(state.endless.bestScore, 0);
  assert.equal(state.endless.bestTimeMs, 20_000);
  assert.equal(state.endless.runs, 3);
  assert.equal(state.daily.completions, 1);
  assert.equal(state.daily.records['2026-12-11'].score, 900);
  assert.equal(state.daily.records['not-a-date'], undefined);
  assert.equal(state.daily.records['2026-12-12'], undefined);
});
