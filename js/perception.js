import { isWalkableTile } from './maze.js';

/**
 * Shared perception primitives for every enemy.
 *
 * Victor and the guards need the same two questions answered: "is there a
 * wall between us?" and "is the Creature inside my field of view?". Keeping
 * them here means a future enemy type inherits the same fair, wall-aware
 * detection instead of growing its own copy.
 */

/** Unit vectors for the four sprite facings. */
export const FACING_VECTORS = Object.freeze({
  up: Object.freeze({ x: 0, y: -1 }),
  down: Object.freeze({ x: 0, y: 1 }),
  left: Object.freeze({ x: -1, y: 0 }),
  right: Object.freeze({ x: 1, y: 0 }),
});

/**
 * True when the straight line between two points crosses no wall. Sampled
 * along the segment, so a hunter cannot see through a building corner.
 */
export function hasLineOfSight(maze, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 4));

  for (let step = 1; step < steps; step += 1) {
    const t = step / steps;
    const col = Math.floor(ax + dx * t);
    const row = Math.floor(ay + dy * t);
    if (!isWalkableTile(maze, col, row)) return false;
  }
  return true;
}

/**
 * A directional sight test: within range, inside a cone around `facing`, and
 * with a clear line. Standing right next to the observer always counts, so a
 * guard cannot be hugged from behind without being noticed.
 */
export function seesTarget(
  maze,
  observer,
  target,
  { range = 4.5, halfAngle = Math.PI / 3, closeRange = 1.3 } = {},
) {
  if (!observer || !target) return false;

  const dx = target.x - observer.x;
  const dy = target.y - observer.y;
  const distance = Math.hypot(dx, dy);
  if (distance > range) return false;

  if (distance > closeRange) {
    const facing = FACING_VECTORS[observer.facing] ?? FACING_VECTORS.down;
    if (distance > 1e-6) {
      const alignment = (dx * facing.x + dy * facing.y) / distance;
      if (alignment < Math.cos(halfAngle)) return false;
    }
  }

  return hasLineOfSight(maze, observer.x, observer.y, target.x, target.y);
}
