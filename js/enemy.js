import { GridActor } from './actor.js';
import { walkableNeighbors } from './maze.js';
import { FieldCache, fieldDistance } from './pathing.js';
import { seesTarget } from './perception.js';

/**
 * Reusable patrol-enemy core.
 *
 * Everything an enemy that walks a route needs lives here, separated by
 * concern so future enemy types (a hound, a failed experiment) can subclass
 * this instead of copying Victor:
 *
 *   detection   seesTarget() from perception.js, called by sense()
 *   movement    GridActor (tile centres, walls, animation) + FieldCache pathing
 *   patrol      an ordered list of waypoints, with a pause at each one
 *   alert       a short reaction beat, then a leashed chase with a memory
 *   collision   touches(), read by the stage
 *   rendering   the stage reads state/facing; the class never draws
 */

export const ENEMY_STATE = Object.freeze({
  patrol: 'patrol',
  alert: 'alert',
  chase: 'chase',
  return: 'return',
});

/** A Victorian cemetery watchman: slow, short-sighted through walls, leashed. */
export const GUARD_RULES = Object.freeze({
  speed: 2.4,
  chaseSpeed: 3.6,
  sight: 4.5,
  halfAngle: Math.PI / 3,
  closeRange: 1.3,
  hearing: 0,
  memory: 2.4,
  reaction: 0.65,
  chaseLimit: 2.6,
  leash: 7,
  patrolPause: 1.15,
  alertInterval: 6,
  hitDistance: 0.7,
});

/**
 * A failed experiment: a stitched thing that never learned to walk quietly.
 * It sees less precisely than a guard but reacts to nearby sounds through
 * walls, holds a post longer and pursues a little further before giving up.
 */
export const EXPERIMENT_RULES = Object.freeze({
  speed: 2.1,
  chaseSpeed: 3.5,
  sight: 5.2,
  halfAngle: Math.PI / 2,
  closeRange: 1.5,
  hearing: 2.4,
  memory: 3.2,
  reaction: 0.75,
  chaseLimit: 3.4,
  leash: 9,
  patrolPause: 1.8,
  alertInterval: 7,
  hitDistance: 0.8,
});

/** The finale's main threat: slower than the Creature, but relentless. */
export const ABOMINATION_RULES = Object.freeze({
  speed: 1.7,
  chaseSpeed: 2.9,
  sight: 6.5,
  halfAngle: Math.PI / 2,
  closeRange: 1.8,
  hearing: 3.2,
  memory: 4,
  reaction: 0.9,
  chaseLimit: 5,
  leash: 12,
  patrolPause: 2.2,
  alertInterval: 8,
  hitDistance: 0.95,
});

const manhattan = (a, b) => Math.abs(a.col - b.col) + Math.abs(a.row - b.row);

export class PatrolEnemy extends GridActor {
  constructor({
    maze,
    route,
    speed = GUARD_RULES.speed,
    chaseSpeed = GUARD_RULES.chaseSpeed,
    sight = GUARD_RULES.sight,
    halfAngle = GUARD_RULES.halfAngle,
    closeRange = GUARD_RULES.closeRange,
    hearing = GUARD_RULES.hearing,
    memory = GUARD_RULES.memory,
    reaction = GUARD_RULES.reaction,
    chaseLimit = GUARD_RULES.chaseLimit,
    leash = GUARD_RULES.leash,
    patrolPause = GUARD_RULES.patrolPause,
    alertInterval = GUARD_RULES.alertInterval,
    hitDistance = GUARD_RULES.hitDistance,
    rng = Math.random,
    onAlert = null,
  } = {}) {
    const waypoints = (route ?? []).map((tile) =>
      Object.freeze({ col: tile.col, row: tile.row }),
    );
    if (!waypoints.length) {
      throw new Error('PatrolEnemy: a patrol route is required.');
    }

    super({ maze, spawn: waypoints[0], speed });

    this.route = Object.freeze(waypoints);
    this.fields = new FieldCache(maze);
    this.rng = rng;
    this.onAlert = onAlert;
    this.baseSpeed = speed;
    this.chaseSpeed = chaseSpeed;
    this.sight = sight;
    this.halfAngle = halfAngle;
    this.closeRange = closeRange;
    this.hearing = hearing;
    this.memory = memory;
    this.reaction = reaction;
    this.chaseLimit = chaseLimit;
    this.leash = leash;
    this.patrolPause = patrolPause;
    this.alertInterval = alertInterval;
    this.hitDistance = hitDistance;
    this.visibilityScale = 1;

    this.reset();
    if (this.route[1]) this.faceToward(this.route[1]);
  }

  reset() {
    super.reset();
    this.state = ENEMY_STATE.patrol;
    this.routeIndex = 0;
    this.returnIndex = 0;
    this.waitFor = 0;
    this.alertHold = 0;
    this.chaseFor = 0;
    this.memoryFor = 0;
    this.lastKnown = null;
    this.alertCooldownFor = 0;
    this.alertCount = 0;
    this.contactCooldownFor = 0;
    this.speed = this.baseSpeed ?? this.speed;
    this.visibilityScale = 1;
    this.fields?.clear();
  }

  get alerted() {
    return this.state === ENEMY_STATE.alert || this.state === ENEMY_STATE.chase;
  }

  get searching() {
    return this.state === ENEMY_STATE.return;
  }

  /** True while the enemy is shouting or actively running the Creature down. */
  get alarmLevel() {
    if (this.state === ENEMY_STATE.chase) return 2;
    return this.state === ENEMY_STATE.alert ? 1 : 0;
  }

  update(dt, context) {
    if (!Number.isFinite(dt) || dt <= 0) return;

    this.alertCooldownFor = Math.max(0, this.alertCooldownFor - dt);
    this.contactCooldownFor = Math.max(0, this.contactCooldownFor - dt);
    if (this.memoryFor > 0) this.memoryFor = Math.max(0, this.memoryFor - dt);
    if (this.waitFor > 0) this.waitFor = Math.max(0, this.waitFor - dt);

    this.sense(context?.goal ?? null, context?.concealed);
    this.updateState(dt);

    this.speed =
      this.state === ENEMY_STATE.chase ? this.chaseSpeed : this.baseSpeed;
    super.update(dt, context);
  }

  /**
   * Detection: sight is a cone with a clear line and never crosses a wall.
   * Hearing (experiments only) works through walls but is very short-ranged,
   * which is what makes a failed experiment react before it can see you.
   */
  sense(target, concealed = false) {
    if (!target || concealed) return;

    const range = this.sight * (this.visibilityScale ?? 1);
    const hearing = this.hearing * (this.visibilityScale ?? 1);
    const spotted = seesTarget(
      this.maze,
      { x: this.x, y: this.y, facing: this.facing },
      target,
      { range, halfAngle: this.halfAngle, closeRange: this.closeRange },
    );
    const heard =
      !spotted &&
      hearing > 0 &&
      Math.hypot(target.x - this.x, target.y - this.y) <= hearing;
    if (!spotted && !heard) return;

    this.lastKnown = { col: target.col, row: target.row };
    this.memoryFor = this.memory;

    if (this.state === ENEMY_STATE.patrol || this.state === ENEMY_STATE.return) {
      this.beginAlert(target);
    } else if (this.state === ENEMY_STATE.chase) {
      this.chaseFor = Math.max(this.chaseFor, this.chaseLimit * 0.6);
    }
  }

  /** Stop, turn and shout once; the cooldown keeps one episode to one alarm. */
  beginAlert(target) {
    this.state = ENEMY_STATE.alert;
    this.alertHold = this.reaction;
    this.chaseFor = this.chaseLimit;
    // Never clear the in-progress step: GridActor finishes it, then
    // chooseDirection plants the guard for the shout.
    this.faceToward(target);

    this.raiseAlarm(target);
  }

  /** One shout per cooldown; the stage turns it into sound, card and Victor. */
  raiseAlarm(target) {
    if (this.alertCooldownFor > 0) return false;
    this.alertCooldownFor = this.alertInterval;
    this.alertCount += 1;
    this.onAlert?.(
      Object.freeze({ col: target.col, row: target.row }),
      this,
    );
    return true;
  }

  updateState(dt) {
    if (this.state === ENEMY_STATE.alert) {
      this.alertHold = Math.max(0, this.alertHold - dt);
      if (this.alertHold === 0) {
        this.state = ENEMY_STATE.chase;
        this.chaseFor = this.chaseLimit;
      }
      return;
    }

    if (this.state === ENEMY_STATE.chase) {
      this.chaseFor = Math.max(0, this.chaseFor - dt);
      const away = this.route.reduce(
        (best, tile) => Math.min(best, manhattan(tile, this)),
        Infinity,
      );
      if (this.memoryFor === 0 || this.chaseFor === 0 || away > this.leash) {
        this.beginReturn();
      }
      return;
    }

    if (this.state === ENEMY_STATE.return) {
      const home = this.route[this.returnIndex];
      if (home && this.col === home.col && this.row === home.row) {
        this.state = ENEMY_STATE.patrol;
        this.routeIndex = this.returnIndex;
        this.waitFor = this.patrolPause * 0.5;
      }
    }
  }

  /** Give up, walk back to the nearest post, then resume the beat. */
  beginReturn() {
    this.state = ENEMY_STATE.return;
    this.chaseFor = 0;
    this.memoryFor = 0;
    this.lastKnown = null;

    let bestIndex = 0;
    let bestDistance = Infinity;
    this.route.forEach((tile, index) => {
      const distance = manhattan(tile, this);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });
    this.returnIndex = bestIndex;
  }

  currentTarget() {
    if (this.state === ENEMY_STATE.chase) return this.lastKnown;
    if (this.state === ENEMY_STATE.return) return this.route[this.returnIndex] ?? null;
    if (this.state === ENEMY_STATE.patrol) return this.route[this.routeIndex] ?? null;
    return null;
  }

  chooseDirection() {
    // A shouting guard plants their feet: that pause is the escape window.
    if (this.state === ENEMY_STATE.alert || this.waitFor > 0) {
      this.direction = null;
      return;
    }

    const target = this.currentTarget();
    if (!target) {
      this.direction = null;
      return;
    }

    if (this.col === target.col && this.row === target.row) {
      if (this.state === ENEMY_STATE.patrol) {
        this.waitFor = this.patrolPause;
        this.routeIndex = (this.routeIndex + 1) % this.route.length;
      }
      this.direction = null;
      return;
    }

    const next = this.stepToward(target);
    this.direction = next;
    if (next) this.faceDirection(next);
  }

  /** Follow the shortest walkable route to one tile, breaking ties on heading. */
  stepToward(tile) {
    const field = this.fields.for(tile);
    if (!field) return null;

    const options = walkableNeighbors(this.maze, this.col, this.row);
    if (!options.length) return null;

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
      } else if (distance === best) {
        bestDirections.push(direction);
      }
    }

    if (!bestDirections.length) return null;
    const straight = bestDirections.find(
      (direction) => direction.name === this.direction?.name,
    );
    if (straight) return straight;
    return bestDirections[Math.floor(this.rng() * bestDirections.length)];
  }

  faceDirection(direction) {
    if (direction?.name) this.facing = direction.name;
  }

  faceToward(tile) {
    if (!tile) return;
    const dx = tile.col - this.col;
    const dy = tile.row - this.row;
    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx !== 0) this.facing = dx > 0 ? 'right' : 'left';
    } else if (dy !== 0) {
      this.facing = dy > 0 ? 'down' : 'up';
    }
  }

  /** Rendered as the guard's vision wedge; the engine uses the same values. */
  get vision() {
    return {
      range: this.sight * (this.visibilityScale ?? 1),
      halfAngle: this.halfAngle,
      facing: this.facing,
      alerted: this.alerted,
    };
  }

  /**
   * Contact with the Creature. Sentinels never end a run: a sentinel that has
   * not noticed the Creature is startled into its shout, and an alert sentinel
   * re-shouts once its cooldown allows. The damage is the alarm itself — it
   * hands Victor the tile — so guards reveal while Victor stays the killer.
   * The recovery window keeps a bump from sounding twice.
   */
  startle(target) {
    if (this.contactCooldownFor > 0) return 'grace';
    this.contactCooldownFor = 1.2;

    if (!this.alerted) {
      this.beginAlert(target);
      return 'alarmed';
    }

    return this.raiseAlarm(target) ? 'alarmed' : 'grace';
  }

  /** Contact test, shared with the stage's collision loop. */
  touches(actor, distance = this.hitDistance) {
    const dx = actor.x - this.x;
    const dy = actor.y - this.y;
    return dx * dx + dy * dy <= distance * distance + 1e-9;
  }

  /** Terrain changes (a crypt door, a broken wall) invalidate the BFS cache. */
  invalidatePathing() {
    this.fields?.clear();
  }
}

/** The cemetery watchman. Its identity is entirely configuration. */
export class Guard extends PatrolEnemy {
  constructor(options = {}) {
    super({ ...GUARD_RULES, ...options });
    this.kind = 'guard';
    this.label = 'Sentinelle';
    this.scale = 1;
  }
}

/** Chapter III's patrolling failed experiment. */
export class FailedExperiment extends PatrolEnemy {
  constructor(options = {}) {
    super({ ...EXPERIMENT_RULES, ...options });
    this.kind = 'experiment';
    this.label = 'Créature ratée';
    this.scale = 1.08;
  }
}

/**
 * The Laboratory's main threat. It is not a boss phase machine: it is one
 * bigger, slower patrol enemy that wakes once the power is cut and guards the
 * only exit, so the finale is a chase, not a scripted fight.
 */
export class Abomination extends PatrolEnemy {
  constructor(options = {}) {
    super({ ...ABOMINATION_RULES, ...options });
    this.kind = 'abomination';
    this.label = 'L’Abomination';
    this.scale = 1.5;
    this.lethal = true;
  }
}
