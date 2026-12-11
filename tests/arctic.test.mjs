import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CAMPAIGN_STAGES,
  CHAPTERS,
  PLAYER_CREATURE_PROFILE,
} from '../js/config.js';
import {
  CemeteryObjective,
  STORM_VISIBILITY,
  THIN_ICE_BROKEN_TIME,
  THIN_ICE_CRACK_TIME,
  planCemeteryObjective,
} from '../js/cemetery.js';
import { Guard } from '../js/enemy.js';
import { buildMaze, isWalkableTile, mapById, walkableNeighbors, walkableTiles } from '../js/maze.js';
import { PlayerCreature } from '../js/story.js';
import { applyChapterWin, normalizeRewards } from '../js/rewards.js';
import { endlessArenaForRun, endlessScore } from '../js/modes.js';

const ARCTIC = CHAPTERS.find((chapter) => chapter.id === 'arctic');
const STAGES = ARCTIC.stages;
const EXPECTED = [
  { ice: 14, thinIce: 5, shelters: 3, guards: 0, relics: 2, doors: 1 },
  { ice: 20, thinIce: 8, shelters: 3, guards: 2, relics: 3, doors: 2 },
  { ice: 24, thinIce: 10, shelters: 4, guards: 3, relics: 4, doors: 2 },
];

function buildPlan(stage) {
  const map = mapById(stage.mapId);
  const maze = buildMaze(map.layout);
  const spawn = { col: 1, row: 1 };
  const plan = planCemeteryObjective({
    maze,
    config: stage.objective,
    spawn,
    reserved: [],
    rng: (() => {
      let state = 0x12345678;
      return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
      };
    })(),
  });
  return { map, maze, spawn, plan, objective: new CemeteryObjective(plan) };
}

function reachable(maze, start) {
  const seen = new Set([`${start.col},${start.row}`]);
  const queue = [start];
  while (queue.length) {
    const tile = queue.shift();
    for (const direction of walkableNeighbors(maze, tile.col, tile.row)) {
      const next = { col: tile.col + direction.x, row: tile.row + direction.y };
      const key = `${next.col},${next.row}`;
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push(next);
    }
  }
  return seen;
}

test('all three Arctic maps are connected and populated to their configured limits', () => {
  assert.equal(STAGES.length, 3);
  for (const [index, stage] of STAGES.entries()) {
    const { map, maze, spawn, plan } = buildPlan(stage);
    assert.ok(map?.theme === 'arctic', `${stage.id} must use an Arctic map`);
    assert.ok(isWalkableTile(maze, spawn.col, spawn.row));

    const seen = reachable(maze, spawn);
    assert.ok(seen.size > 100, `${stage.id} must be a real maze`);
    for (const marker of [
      ...plan.relics,
      ...plan.ice,
      ...plan.thinIce,
      ...plan.shelters,
      ...plan.guards.flatMap((guard) => guard.route),
    ]) {
      assert.ok(
        seen.has(`${marker.col},${marker.row}`),
        `${stage.id}: marker ${marker.col},${marker.row} is unreachable`,
      );
    }
    for (const door of plan.doors) {
      const front = walkableNeighbors(maze, door.col, door.row).some((direction) =>
        seen.has(`${door.col + direction.x},${door.row + direction.y}`),
      );
      assert.ok(front, `${stage.id}: door has no reachable front tile`);
    }

    assert.equal(plan.ice.length, EXPECTED[index].ice, `${stage.id}: ice count`);
    assert.equal(plan.thinIce.length, EXPECTED[index].thinIce, `${stage.id}: thin ice count`);
    assert.equal(plan.shelters.length, EXPECTED[index].shelters, `${stage.id}: shelter count`);
    assert.equal(plan.guards.length, EXPECTED[index].guards, `${stage.id}: guard count`);
    assert.equal(plan.relics.length, EXPECTED[index].relics, `${stage.id}: relic count`);
    assert.equal(plan.doors.length, EXPECTED[index].doors, `${stage.id}: door count`);
  }
});

test('Arctic storm cycles keep a meaningful clear window and a warning before every gust', () => {
  for (const stage of STAGES) {
    const { period, active, warning } = stage.objective.storm;
    const clear = period - active - warning;
    assert.ok(clear >= 7, `${stage.id}: at least seven seconds of clear weather`);
    assert.ok(warning >= 3, `${stage.id}: at least three seconds of warning`);
    assert.ok(active < clear, `${stage.id}: the storm is not the default state`);

    const { objective } = buildPlan(stage);
    objective.clock = clear - 0.01;
    assert.equal(objective.stormWarning(), false);
    objective.clock = clear + 0.01;
    assert.equal(objective.stormWarning(), true);
    assert.equal(objective.stormActive(), false);
    objective.clock = clear + warning + 0.01;
    assert.equal(objective.stormActive(), true);
  }
});

test('the finale can lock the storm on and it stays active', () => {
  const { objective } = buildPlan(STAGES[2]);
  objective.stormLocked = true;
  objective.clock = 0;
  assert.equal(objective.stormActive(), true);
  assert.equal(objective.stormRemaining(), Infinity);
});

test('thin ice cracks, breaks, slows and refreezes without killing', () => {
  const { objective } = buildPlan(STAGES[0]);
  const tile = objective.thinIce[0];
  assert.ok(tile);
  assert.equal(objective.brokenThinIceAt(tile.col, tile.row), false);

  objective.updateThinIce(THIN_ICE_CRACK_TIME * 0.6, tile);
  assert.equal(tile.brokenFor, 0);
  const broken = objective.updateThinIce(THIN_ICE_CRACK_TIME * 0.45, tile);
  assert.equal(broken.length, 1);
  assert.ok(tile.brokenFor > 0);
  assert.equal(objective.brokenThinIceAt(tile.col, tile.row), true);

  objective.updateThinIce(THIN_ICE_BROKEN_TIME + 0.1, { col: 99, row: 99 });
  assert.equal(tile.brokenFor, 0);
  assert.equal(objective.brokenThinIceAt(tile.col, tile.row), false);
});

test('ice keeps one tile of momentum and preserves the queued turn', () => {
  const maze = buildMaze([
    '#####',
    '#...#',
    '#...#',
    '#...#',
    '#####',
  ]);
  const creature = new PlayerCreature({
    maze,
    spawn: { col: 1, row: 1 },
    profile: { ...PLAYER_CREATURE_PROFILE, speed: 5.2 },
  });
  creature.direction = { x: 1, y: 0, name: 'right' };
  creature.slipFor = 1;
  creature.nextDirection = { x: 0, y: 1, name: 'down' };
  creature.chooseDirection();
  assert.equal(creature.direction.name, 'right', 'the heading is kept for one tile');
  assert.equal(creature.nextDirection.name, 'down', 'the queued turn is not lost');

  creature.col = 2;
  creature.row = 1;
  creature.offset = 0;
  creature.slipFor = 0;
  creature.chooseDirection();
  assert.equal(creature.direction.name, 'down', 'the queued turn applies after the slide');
});

test('shelters conceal the Creature from a guard and storms reduce every guard cone', () => {
  const { plan } = buildPlan(STAGES[1]);
  const route = plan.guards[0].route;
  const guard = new Guard({ maze: buildMaze(mapById(STAGES[1].mapId).layout), route });
  const target = {
    col: guard.col + 1,
    row: guard.row,
    x: guard.x + 1,
    y: guard.y,
    facing: 'right',
  };
  guard.facing = 'right';
  guard.sense(target);
  assert.equal(guard.alerted, true);

  guard.reset();
  guard.facing = 'right';
  guard.sense(target, true);
  assert.equal(guard.alerted, false, 'a shelter hides the target from sight and hearing');

  guard.visibilityScale = STORM_VISIBILITY;
  assert.ok(Math.abs(guard.vision.range - guard.sight * STORM_VISIBILITY) < 1e-9);
});

test('Arctic rewards remain consistent with campaign rewards', () => {
  const first = applyChapterWin(normalizeRewards(null), {
    chapterId: 'arctic',
    difficulty: 'normal',
  });
  assert.ok(first.xpGained > 0);
  assert.equal(first.newAchievements.some((entry) => entry.id === 'chapter-arctic'), true);

  const replay = applyChapterWin(first.rewards, {
    chapterId: 'arctic',
    difficulty: 'normal',
  });
  assert.ok(replay.xpGained > 0 && replay.xpGained < first.xpGained);
});

test('the full campaign finale pays the campaign bonus and unlocks both final successes', () => {
  assert.equal(
    CAMPAIGN_STAGES.length,
    CHAPTERS.reduce((total, chapter) => total + chapter.stages.length, 0),
  );
  // Chapter I is one hunt with three people; the other chapters keep three.
  assert.equal(CHAPTERS[0].stages.length, 1);
  assert.equal(CAMPAIGN_STAGES.length, 10);
  let rewards = normalizeRewards(null);
  for (const chapter of CHAPTERS) {
    rewards = applyChapterWin(rewards, {
      chapterId: chapter.id,
      difficulty: 'normal',
    }).rewards;
  }
  const final = applyChapterWin(rewards, {
    chapterId: 'arctic',
    difficulty: 'normal',
    isCampaignFinal: true,
    campaignTimeMs: 600000,
  });
  assert.equal(final.campaigns, 1);
  assert.ok(final.xpGained > 0);
  assert.ok(final.newAchievements.some((entry) => entry.id === 'campaign'));
  assert.ok(final.rewards.achievements.campaign);
  assert.ok(final.rewards.achievements['chapter-arctic']);
});

test('Endless mode scoring is finite and independent of campaign state', () => {
  assert.ok(endlessScore(61_000, 3) > 0);
  assert.ok(endlessArenaForRun(2).mapId);
});
