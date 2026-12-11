import { DIRECTIONS, isWalkableTile } from './maze.js';

/**
 * Lightweight grid pathing helpers used by the Creature AI.
 * BFS over a 21×15 maze is a few hundred nodes, so fields are cheap to build
 * and are cached by the caller per Victor tile.
 */

const CARDINALS = Object.values(DIRECTIONS);

export function buildDistanceField(maze, origin) {
  const size = maze.columns * maze.rows;
  const distances = new Int16Array(size).fill(-1);

  if (!isWalkableTile(maze, origin.col, origin.row)) return distances;

  const start = origin.row * maze.columns + origin.col;
  distances[start] = 0;
  const queue = [start];

  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head];
    const col = index % maze.columns;
    const row = (index - col) / maze.columns;
    const nextDistance = distances[index] + 1;

    for (const direction of CARDINALS) {
      const nextCol = col + direction.x;
      const nextRow = row + direction.y;
      if (!isWalkableTile(maze, nextCol, nextRow)) continue;

      const nextIndex = nextRow * maze.columns + nextCol;
      if (distances[nextIndex] !== -1) continue;

      distances[nextIndex] = nextDistance;
      queue.push(nextIndex);
    }
  }

  return distances;
}

export function fieldDistance(field, maze, col, row) {
  if (!isWalkableTile(maze, col, row)) return -1;
  return field[row * maze.columns + col];
}

/**
 * Dijkstra field from a goal, where entering a street near a threat costs
 * more than a normal step. This lets Normal and Hard find the fastest route
 * to Elizabeth that also keeps a safe distance from Victor.
 */
export function buildRiskField(
  maze,
  origin,
  threatField,
  { radius = 0, weight = 0 } = {},
) {
  const size = maze.columns * maze.rows;
  const costs = new Float32Array(size).fill(Infinity);
  if (!isWalkableTile(maze, origin.col, origin.row)) return costs;

  const riskAt = (index) => {
    const threatDistance = threatField[index];
    if (threatDistance < 0) return 0;
    const closeness = Math.max(0, radius - threatDistance + 1);
    return closeness * closeness * weight;
  };

  const start = origin.row * maze.columns + origin.col;
  costs[start] = 0;
  const open = [start];
  const settled = new Uint8Array(size);

  while (open.length) {
    let bestIndex = 0;
    for (let index = 1; index < open.length; index += 1) {
      if (costs[open[index]] < costs[open[bestIndex]]) bestIndex = index;
    }

    const index = open.splice(bestIndex, 1)[0];
    if (settled[index]) continue;
    settled[index] = 1;

    const col = index % maze.columns;
    const row = (index - col) / maze.columns;

    for (const direction of CARDINALS) {
      const nextCol = col + direction.x;
      const nextRow = row + direction.y;
      if (!isWalkableTile(maze, nextCol, nextRow)) continue;

      const nextIndex = nextRow * maze.columns + nextCol;
      const nextCost = costs[index] + 1 + riskAt(nextIndex);
      if (nextCost + 1e-9 < costs[nextIndex]) {
        costs[nextIndex] = nextCost;
        open.push(nextIndex);
      }
    }
  }

  return costs;
}

/**
 * Highest distance-from-origin value reachable within `depth` steps of a
 * tile. Used to judge whether a candidate move leads to an escape route or
 * into a pocket.
 */
export function buildDashField(maze, origin) {
  const size = maze.columns * maze.rows;
  const distances = new Int16Array(size).fill(-1);
  if (
    !origin ||
    origin.col <= 0 ||
    origin.row <= 0 ||
    origin.col >= maze.columns - 1 ||
    origin.row >= maze.rows - 1
  ) {
    return distances;
  }

  const start = origin.row * maze.columns + origin.col;
  distances[start] = 0;
  const queue = [start];

  for (let head = 0; head < queue.length; head += 1) {
    const index = queue[head];
    const col = index % maze.columns;
    const row = (index - col) / maze.columns;
    const nextDistance = distances[index] + 1;

    for (const direction of CARDINALS) {
      const nextCol = col + direction.x;
      const nextRow = row + direction.y;
      if (
        nextCol <= 0 ||
        nextRow <= 0 ||
        nextCol >= maze.columns - 1 ||
        nextRow >= maze.rows - 1
      ) {
        continue;
      }

      const nextIndex = nextRow * maze.columns + nextCol;
      if (distances[nextIndex] !== -1) continue;

      distances[nextIndex] = nextDistance;
      queue.push(nextIndex);
    }
  }

  return distances;
}

/**
 * One BFS field at a time, remembered per target tile. Patrol enemies use it
 * to walk toward a waypoint, the Creature or a lost trail without rebuilding
 * the same field every frame.
 */
export class FieldCache {
  constructor(maze) {
    this.maze = maze;
    this.key = null;
    this.field = null;
  }

  for(tile) {
    if (!tile) return null;
    const key = `${tile.col},${tile.row}`;
    if (key !== this.key || !this.field) {
      this.field = buildDistanceField(this.maze, tile);
      this.key = key;
    }
    return this.field;
  }

  distanceAt(tile) {
    const field = this.for(tile);
    if (!field || !tile) return -1;
    return fieldDistance(field, this.maze, tile.col, tile.row);
  }

  clear() {
    this.key = null;
    this.field = null;
  }
}

export function maxDistanceInRange(maze, field, start, depth) {
  if (depth <= 0) return fieldDistance(field, maze, start.col, start.row);

  const visited = new Uint8Array(field.length);
  const startIndex = start.row * maze.columns + start.col;
  if (field[startIndex] < 0) return -1;

  visited[startIndex] = 1;
  let best = field[startIndex];
  let frontier = [startIndex];

  for (let step = 0; step < depth && frontier.length; step += 1) {
    const nextFrontier = [];

    for (const index of frontier) {
      const col = index % maze.columns;
      const row = (index - col) / maze.columns;

      for (const direction of CARDINALS) {
        const nextCol = col + direction.x;
        const nextRow = row + direction.y;
        if (!isWalkableTile(maze, nextCol, nextRow)) continue;

        const nextIndex = nextRow * maze.columns + nextCol;
        if (visited[nextIndex] || field[nextIndex] < 0) continue;

        visited[nextIndex] = 1;
        if (field[nextIndex] > best) best = field[nextIndex];
        nextFrontier.push(nextIndex);
      }
    }

    frontier = nextFrontier;
  }

  return best;
}
