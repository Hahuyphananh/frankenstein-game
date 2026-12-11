import { GridActor } from './actor.js';
import {
  VICTOR_POWER,
  VICTOR_POWER_CYCLE,
  VICTOR_POWER_EFFECTS,
} from './config.js';
import { DIRECTIONS, isWalkableTile, walkableNeighbors, walkableTiles } from './maze.js';
import { buildDistanceField, fieldDistance } from './pathing.js';
import { hasLineOfSight } from './perception.js';

// Kept exported from here for the modules that already imported it.
export { hasLineOfSight };

const OPPOSITE = Object.freeze({
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
});

function manhattan(a, b) {
  return Math.abs(a.col - b.col) + Math.abs(a.row - b.row);
}

/**
 * Shared perception helpers now live in perception.js; this re-export keeps
 * the old import path working.
 */

/**
 * Victor Frankenstein, now entirely AI-controlled.
 *
 * He follows the shortest route to the Creature's current tile at a slightly
 * lower speed than the player. He is always under exactly one of his powers
 * and switches to the next when the current phase expires:
 *
 *   rage    pure pursuit at top speed ("maddening rage")
 *   eclair  blinks several tiles toward the Creature (the spark of life)
 *   clone   splits off a second hunter that pursues with no powers and is
 *           dissolved when the phase ends
 *
 * Perception keeps him fair and readable: he only locks onto the Creature
 * when he can see it (line of sight) or hear it nearby, remembers the last
 * known tile for a few seconds, and otherwise patrols the village. Powers
 * that need a target (Éclair, Clone) only fire while he has a lead.
 */
export class VictorHunter extends GridActor {
  constructor({
    maze,
    spawn,
    speed,
    surgeSpeed,
    power = VICTOR_POWER,
    powerCycle = VICTOR_POWER_CYCLE,
    powerEffects = VICTOR_POWER_EFFECTS,
    perception = {},
    onBlink = null,
    rng = Math.random,
  }) {
    super({ maze, spawn, speed });
    this.huntSpeed = speed;
    this.surgeSpeed = surgeSpeed;
    this.powerInterval = power.interval;
    this.powerDuration = power.duration;
    this.windupFor = power.windup ?? 1.5;
    this.powerCycle = powerCycle.length ? powerCycle : ['rage'];
    this.powerEffects = powerEffects;
    this.sightRange = perception.sight ?? 9;
    this.hearRange = perception.hearing ?? 5;
    this.memoryFor = perception.memory ?? 2;
    this.patrolPause = perception.patrolPause ?? 1;
    this.onBlink = onBlink;
    this.rng = rng;
    this.goalKey = null;
    this.goalField = null;
    this.visibilityScale = 1;
    this.reset();
  }

  reset() {
    super.reset();
    this.goalKey = null;
    this.goalField = null;
    // GridActor's constructor calls reset() before Victor's own fields are
    // assigned, so every read here must tolerate the first, incomplete pass.
    this.powerCooldownFor = 0;
    this.powerIndex = 1;
    this.activePower = this.powerCycle?.[0] ?? 'rage';
    this.clone = null;
    this.blinks = 0;
    this.aware = false;
    this.seesCreature = false;
    this.heardCreature = false;
    this.visibilityScale = 1;
    this.alertFor = 0;
    this.lastKnown = null;
    this.patrolTarget = null;
    this.patrolWait = 0;
    const effect = this.powerEffects?.[this.activePower] ?? {};
    this.powerSpeedScale = effect.speedScale ?? 1;
    this.surgeFor =
      this.powerDuration !== undefined
        ? this.powerDuration * (effect.durationScale ?? 1)
        : 0;
    if (this.huntSpeed !== undefined) this.speed = this.speedForPower();
  }

  /** 'hunt' while locked, 'search' while following a memory, 'patrol' blind. */
  get alertState() {
    if (this.seesCreature) return 'hunt';
    return this.aware ? 'search' : 'patrol';
  }

  /** Seconds left before he gives up on the last known tile. */
  get searchRemaining() {
    return this.alertFor;
  }

  get surging() {
    return this.surgeFor > 0;
  }

  get surgeRemaining() {
    return this.surgeFor;
  }

  get powerCooldown() {
    return 0;
  }

  /** There is no idle window any more; a power is always active. */
  get warning() {
    return false;
  }

  /** The power that takes over when the current phase ends. */
  get nextPower() {
    return this.powerCycle[this.powerIndex % this.powerCycle.length] ?? 'rage';
  }

  /** Phase length of the active power. */
  get activePowerDuration() {
    const effect = this.powerEffects?.[this.activePower] ?? {};
    return this.powerDuration * (effect.durationScale ?? 1);
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;

    this.updateAwareness(dt, context);
    this.updatePatrol(dt, context);

    this.surgeFor = Math.max(0, this.surgeFor - dt);
    if (this.surgeFor === 0) this.advancePower(context);
    this.speed = this.speedForPower();

    super.update(dt, context);
    if (this.clone) this.clone.update(dt, context);
  }

  /**
   * A guard's whistle hands him the Creature's tile. He does not gain a new
   * behaviour for it: the tile becomes his last known position and the normal
   * search memory takes over, so the alarm plugs into his existing AI.
   */
  investigate(tile, { memory = this.memoryFor } = {}) {
    if (!tile) return false;
    this.lastKnown = Object.freeze({ col: tile.col, row: tile.row });
    this.alertFor = Math.max(this.alertFor, memory);
    this.aware = true;
    this.patrolTarget = null;
    this.patrolWait = 0;
    return true;
  }

  /**
   * Sight needs a clear line and is blocked by walls; hearing works through
   * walls but only very close. Any contact refreshes the memory of where the
   * Creature was, so a hunter who loses sight keeps closing on that tile.
   */
  updateAwareness(dt, context) {
    const goal = context?.goal ?? null;
    this.seesCreature = false;
    this.heardCreature = false;
    if (!goal) return;

    const scale = this.visibilityScale ?? 1;
    const distance = Math.hypot(goal.x - this.x, goal.y - this.y);
    const concealed = Boolean(context?.concealed);
    const heard = !concealed && distance <= this.hearRange * scale;
    const seen =
      !concealed &&
      distance <= this.sightRange * scale &&
      hasLineOfSight(this.maze, this.x, this.y, goal.x, goal.y);

    if (seen || heard) {
      this.lastKnown = Object.freeze({ col: goal.col, row: goal.row });
      this.alertFor = this.memoryFor;
      this.aware = true;
      this.seesCreature = seen;
      this.heardCreature = heard && !seen;
      return;
    }

    this.alertFor = Math.max(0, this.alertFor - dt);
    if (this.alertFor === 0) this.aware = false;
  }

  /** Blind movement: walk a beat across the village, pausing at each stop. */
  updatePatrol(dt, context) {
    if (this.aware) {
      this.patrolTarget = null;
      this.patrolWait = 0;
      return;
    }

    this.patrolWait = Math.max(0, this.patrolWait - dt);

    if (
      this.patrolTarget &&
      this.col === this.patrolTarget.col &&
      this.row === this.patrolTarget.row
    ) {
      this.patrolTarget = null;
      this.patrolWait = this.patrolPause;
    }
    if (this.patrolTarget || this.patrolWait > 0) return;

    this.patrolTarget = this.choosePatrolTarget(context);
  }

  /**
   * Half of his beats sweep near the protected person, so sneaking to the
   * target still crosses his path; the rest roam the village.
   */
  choosePatrolTarget(context) {
    const streets = walkableTiles(this.maze);
    if (!streets.length) return null;

    const guarded = context?.protected ?? null;
    const nearTarget = guarded
      ? streets.filter((tile) => manhattan(tile, guarded) <= 8)
      : [];
    const pool =
      nearTarget.length && this.rng() < 0.5 ? nearTarget : streets;
    const candidates = pool.filter((tile) => manhattan(tile, this) >= 4);
    const list = candidates.length ? candidates : pool;

    return Object.freeze(list[Math.floor(this.rng() * list.length)]);
  }

  /** What he is walking toward right now: the Creature or his next beat. */
  currentTarget(context) {
    if (this.aware && this.lastKnown) return this.lastKnown;
    return this.patrolTarget ?? null;
  }

  /** Rage is the only power that pushes Victor past his surge speed. */
  speedForPower() {
    if (this.activePower === 'rage') return this.surgeSpeed * this.powerSpeedScale;
    return this.huntSpeed * this.powerSpeedScale;
  }

  advancePower(context) {
    // The previous double dissolves the moment the next power begins.
    this.clone = null;

    this.activePower = this.nextPower;
    this.powerIndex += 1;

    const effect = this.powerEffects[this.activePower] ?? {};
    this.powerSpeedScale = effect.speedScale ?? 1;
    this.surgeFor = this.powerDuration * (effect.durationScale ?? 1);

    if (this.activePower === 'eclair' && context?.goal && this.aware) {
      this.blinkToward(
        context.goal,
        effect.blinkSteps ?? 3,
        effect.blinkStop ?? 3,
      );
    }

    if (this.activePower === 'clone' && this.aware) {
      this.clone = this.createClone(context?.goal);
    }
  }

  /** A powerless duplicate that tears itself off Victor's own tile. */
  createClone(goal = null) {
    const clone = new VictorClone({
      maze: this.maze,
      spawn: { col: this.col, row: this.row },
      speed: this.huntSpeed ?? this.speed,
      rng: this.rng,
    });
    this.separateClone(clone, goal);
    return clone;
  }

  /**
   * The double is born on Victor's square and is already half a step into a
   * neighbouring tile when the phase begins, so it visibly peels away from
   * him instead of appearing elsewhere on the map.
   */
  separateClone(clone, goal) {
    const options = walkableNeighbors(this.maze, this.col, this.row);
    if (!options.length) return;

    // Split sideways: never step into the tile Victor is himself heading for,
    // unless that is the only way out of the corner.
    const apart = options.filter((option) => option.name !== this.direction?.name);
    const pool = apart.length ? apart : options;

    const distanceToGoal = (direction) =>
      goal
        ? Math.abs(this.col + direction.x - goal.col) +
          Math.abs(this.row + direction.y - goal.row)
        : 0;

    let start = pool[0];
    for (const option of pool) {
      if (distanceToGoal(option) < distanceToGoal(start)) start = option;
    }

    clone.direction = start;
    clone.offset = 0.5;
    clone.moving = true;
    if (start.x !== 0) clone.facing = start.x > 0 ? 'right' : 'left';
  }

  chooseDirection(context) {
    const target = this.currentTarget(context);
    const options = walkableNeighbors(this.maze, this.col, this.row);
    if (!options.length) {
      this.direction = null;
      return;
    }

    if (!target) {
      this.wander(options);
      return;
    }

    const field = this.fieldFor(target);

    let best = Infinity;
    const bestDirections = [];

    for (const direction of options) {
      const distance = fieldDistance(
        field,
        this.maze,
        this.col + direction.x,
        this.row + direction.y,
      );
      if (distance < 0) continue;

      // Victor always commits to the shortest route without hesitation.
      const score = distance;
      if (score < best) {
        best = score;
        bestDirections.length = 0;
        bestDirections.push(direction);
      } else if (Math.abs(score - best) < 1e-9) {
        bestDirections.push(direction);
      }
    }

    const pool = bestDirections.length ? bestDirections : options;
    this.direction = pool[Math.floor(this.rng() * pool.length)];
  }

  /** Random legal movement when no target is known yet. */
  wander(options) {
    const straight = this.direction
      ? options.find((option) => option.name === this.direction.name)
      : null;

    if (straight && this.rng() < 0.5) {
      this.direction = straight;
      return;
    }

    const pool = this.direction
      ? options.filter((option) => option.name !== OPPOSITE[this.direction.name])
      : options;

    this.direction = pool[Math.floor(this.rng() * pool.length)] ?? options[0];
  }

  /**
   * Follow the shortest walkable route toward the target for a few tiles,
   * stopping several tiles short so the surge never teleports into contact.
   */
  blinkToward(goal, maxSteps = 3, stopDistance = 3) {
    const field = buildDistanceField(this.maze, goal);
    let col = this.col;
    let row = this.row;

    for (let step = 0; step < maxSteps; step += 1) {
      let best = null;
      for (const direction of Object.values(DIRECTIONS)) {
        const nextCol = col + direction.x;
        const nextRow = row + direction.y;
        const distance = fieldDistance(field, this.maze, nextCol, nextRow);
        if (distance < 0) continue;
        if (!best || distance < best.distance) {
          best = { col: nextCol, row: nextRow, distance };
        }
      }

      if (!best || best.distance <= stopDistance) break;
      col = best.col;
      row = best.row;
    }

    if (col === this.col && row === this.row) return false;

    const from = Object.freeze({ x: this.x, y: this.y });
    this.teleportTo({ col, row });
    this.blinks += 1;
    this.onBlink?.(from, Object.freeze({ x: this.x, y: this.y }));
    return true;
  }

  /** BFS is cached per target tile, so it runs at most once per tile change. */
  fieldFor(goal) {
    const key = `${goal.col},${goal.row}`;
    if (this.goalKey !== key || !this.goalField) {
      this.goalField = buildDistanceField(this.maze, goal);
      this.goalKey = key;
    }
    return this.goalField;
  }

  invalidatePathing() {
    this.goalKey = null;
    this.goalField = null;
  }
}

/**
 * Victor's double. It carries no power: no rage speed, no blink, no guard
 * post. It simply walks the shortest route to the Creature, which makes it a
 * second, slower threat to account for while the phase lasts.
 */
export class VictorClone extends GridActor {
  constructor({ maze, spawn, speed, rng = Math.random }) {
    super({ maze, spawn, speed });
    this.rng = rng;
    this.goalKey = null;
    this.goalField = null;
  }

  chooseDirection(context) {
    const goal = context?.goal ?? null;
    const options = walkableNeighbors(this.maze, this.col, this.row);
    if (!options.length) {
      this.direction = null;
      return;
    }

    if (!goal) {
      this.wander(options);
      return;
    }

    const field = this.fieldFor(goal);
    let best = Infinity;
    const bestDirections = [];

    for (const direction of options) {
      const distance = fieldDistance(
        field,
        this.maze,
        this.col + direction.x,
        this.row + direction.y,
      );
      if (distance < 0) continue;

      if (distance < best) {
        best = distance;
        bestDirections.length = 0;
        bestDirections.push(direction);
      } else if (Math.abs(distance - best) < 1e-9) {
        bestDirections.push(direction);
      }
    }

    const pool = bestDirections.length ? bestDirections : options;
    this.direction = pool[Math.floor(this.rng() * pool.length)];
  }

  wander(options) {
    this.direction = options[Math.floor(this.rng() * options.length)] ?? options[0];
  }

  fieldFor(goal) {
    const key = `${goal.col},${goal.row}`;
    if (this.goalKey !== key || !this.goalField) {
      this.goalField = buildDistanceField(this.maze, goal);
      this.goalKey = key;
    }
    return this.goalField;
  }

  invalidatePathing() {
    this.goalKey = null;
    this.goalField = null;
  }
}
