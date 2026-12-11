import test from 'node:test';
import assert from 'node:assert/strict';

import { PLAYER_CREATURE_PROFILE } from '../js/config.js';
import { buildMaze, isWalkableTile } from '../js/maze.js';
import { PlayerCreature, StoryLevel } from '../js/story.js';

const LAYOUT = [
  '#######',
  '#.#..##',
  '#.#..##',
  '#.#..##',
  '#######',
];

function creatureAtOne() {
  const maze = buildMaze(LAYOUT);
  const creature = new PlayerCreature({
    maze,
    spawn: { col: 1, row: 1 },
    profile: { ...PLAYER_CREATURE_PROFILE, speed: 5.2 },
  });
  return { maze, creature };
}

test('normal movement stops at a wall instead of entering it', () => {
  const { maze, creature } = creatureAtOne();
  creature.direction = { x: 1, y: 0, name: 'right' };
  creature.update(0.5, {});
  assert.equal(creature.col, 1, 'the Creature must stop before the wall');
  assert.equal(creature.row, 1);
  assert.equal(creature.direction, null);
  assert.equal(isWalkableTile(maze, creature.col, creature.row), true);
});

test('a turn tapped just after a junction is taken at once, not a tile later', () => {
  const maze = buildMaze([
    '#####',
    '#...#',
    '#.#.#',
    '#...#',
    '#####',
  ]);
  const creature = new PlayerCreature({
    maze,
    spawn: { col: 1, row: 1 },
    profile: { ...PLAYER_CREATURE_PROFILE, speed: 5.2 },
  });

  creature.requestDirection('right');
  creature.update(0.03, {});
  assert.ok(creature.offset > 0.05 && creature.offset < 0.4, 'a fraction into the step');

  creature.requestDirection('down');
  assert.equal(creature.direction.name, 'down', 'the late tap steers immediately');
  assert.equal(creature.offset, 0, 'the Creature snaps back to the junction');
  assert.equal(creature.col, 1);
  assert.equal(creature.row, 1);
  assert.equal(isWalkableTile(maze, creature.col, creature.row), true);
});

test('a dash breaks the wall in front and then keeps moving', () => {
  const { maze, creature } = creatureAtOne();
  creature.direction = { x: 1, y: 0, name: 'right' };
  assert.equal(creature.requestDash(), true);
  creature.update(0.28, {});
  assert.equal(maze.tiles[1][2], ' ', 'the first wall is broken');
  assert.ok(creature.col >= 2, `the Creature should be in the opened wall, not before it (col ${creature.col})`);
  assert.equal(isWalkableTile(maze, creature.col, creature.row), true);
});

test('a sideways dash breaks the wall right beside the Creature', () => {
  const { maze, creature } = creatureAtOne();
  // Walking down, mid-step, the player taps right: a wall is there.
  creature.direction = { x: 0, y: 1, name: 'down' };
  creature.offset = 0.3;
  creature.requestDirection('right');
  assert.equal(creature.requestDash(), true, 'the charge is accepted between tiles');
  creature.update(0.2, {});
  assert.equal(maze.tiles[1][2], ' ', 'the adjacent wall is broken');
  assert.equal(isWalkableTile(maze, creature.col, creature.row), true);
});

test('the village puts three people on one map and reaches them one by one', () => {
  const maze = buildMaze([
    '#######',
    '#.....#',
    '#.....#',
    '#.....#',
    '#######',
  ]);
  const story = new StoryLevel({
    maze,
    characters: ['william', 'henry', 'elizabeth'],
    elizabeth: [
      { col: 3, row: 1 },
      { col: 1, row: 3 },
      { col: 5, row: 1 },
    ],
  });

  assert.equal(story.targets.length, 3);
  assert.equal(story.activeTargets.length, 3);

  const first = story.takeReached({ x: 3.5, y: 1.5, invulnerable: false });
  assert.equal(first.character.id, 'william');
  assert.equal(story.allReached, false, 'one person is not the whole hunt');
  assert.equal(story.protectedCharacter.id, 'william');
  assert.equal(story.activeTargets.length, 2);

  story.takeReached({ x: 1.5, y: 3.5, invulnerable: false });
  story.takeReached({ x: 5.5, y: 1.5, invulnerable: false });
  assert.equal(story.allReached, true);
  assert.equal(story.takeReached({ x: 5.5, y: 1.5, invulnerable: false }), null);
});

test('a dash never ends inside a solid tile', () => {
  const { maze, creature } = creatureAtOne();
  for (const name of ['up', 'down', 'left', 'right']) {
    const direction = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } }[name];
    creature.teleportTo({ col: 1, row: 1 });
    creature.direction = { ...direction, name };
    creature.dashFor = 0;
    creature.dashCooldownFor = 0;
    if (creature.requestDash()) {
      creature.update(0.4, {});
      assert.equal(
        isWalkableTile(maze, creature.col, creature.row),
        true,
        `${name}: dash ended inside a wall at ${creature.col},${creature.row}`,
      );
    }
  }
});
