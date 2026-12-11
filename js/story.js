import { Creature } from './creature.js';
import { GridActor } from './actor.js';
import {
  DIRECTIONS,
  ELIZABETH_SPAWN,
  TILE,
  canMove,
  isWalkableTile,
  walkableNeighbors,
  walkableTiles,
} from './maze.js';
import {
  buildDashField,
  buildDistanceField,
  buildRiskField,
  fieldDistance,
} from './pathing.js';

/**
 * Story layer for the single village level.
 *
 * The protected person is a normal GridActor who wanders slowly and uses a
 * BFS field from the Creature to flee when it gets close. StoryCreature
 * follows that moving tile, with difficulty-specific path recognition and
 * Victor avoidance. Rendering, input, collision and the timer remain outside
 * this module.
 */

export const STORY_RULES = Object.freeze({
  reachDistance: 0.64,
  elizabethSpeed: 3.2,
  fleeRadius: 7,
  wanderContinueChance: 0.55,
});

const OPPOSITE = Object.freeze({
  up: 'down',
  down: 'up',
  left: 'right',
  right: 'left',
});

/**
 * How far past a junction a tap can still take the turn, in tiles. Without
 * this window a turn tapped a few pixels late waits for the next junction,
 * which players read as the input being dropped.
 */
const LATE_TURN_WINDOW = 0.5;

function pick(list, rng) {
  if (!list.length) return null;
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

/**
 * The three possible targets. Each one carries the genuine novel event that
 * its ending describes, so a win reports what really happens to that person
 * and a loss reports what Victor really does in the book.
 */
export const PROTECTED_CHARACTERS = Object.freeze({
  elizabeth: Object.freeze({
    id: 'elizabeth',
    name: 'Elizabeth',
    tag: 'ELIZABETH',
    role: 'Fiancée de Victor',
    sprite: 'elizabeth',
    feminine: true,
    winCopy:
      'La créature avait suivi Victor jusqu’à son mariage. Après la mort de sa bien-aimée, Victor jure de poursuivre la créature jusqu’aux fins fonds du monde.',
    winEpilogue: '',
    safeTitle: 'Elizabeth vit un autre jour.',
    safeCopy:
      'Dans le roman, Elizabeth s’était fait étrangler par toi la nuit de noces, à Evian, mais cette fois, elle ressort saine et sauve.',
    safeEpilogue:
      'Cette nuit-là, Elizabeth reste auprès de Victor. La menace qu’il a lancée sur le Montanvert reste sans effet.',
  }),
  henry: Object.freeze({
    id: 'henry',
    name: 'Henri Clerval',
    tag: 'HENRI',
    role: 'Ami de Victor',
    sprite: 'henry',
    feminine: false,
    winCopy:
      'La créature étrangle Henri en Irlande, et c’est Victor qui prend le blâme.',
    winEpilogue: '',
    safeTitle: 'Henri Clerval vit un autre jour.',
    safeCopy:
      'Dans le roman, Clerval s’était fait étrangler par toi, mais cette fois, il ressort sain et sauf.',
    safeEpilogue:
      'Henri repart vers l’Écosse, comme il l’avait promis à Victor.',
  }),
  william: Object.freeze({
    id: 'william',
    name: 'William Frankenstein',
    tag: 'WILLIAM',
    role: 'Jeune frère de Victor',
    sprite: 'william',
    feminine: false,
    winCopy:
      'La créature l’étrangle dans le bois de Plainpalais. C’est Justine Moritz, la servante chargée de s’occuper de William, qui est blâmée et condamnée à mort pour un crime qu’elle n’a pas commis.',
    winEpilogue: '',
    safeTitle: 'William Frankenstein vit un autre jour.',
    safeCopy:
      'Dans le roman, le petit William s’était fait étrangler par toi dans le bois de Plainpalais, mais cette fois, il ressort sain et sauf.',
    safeEpilogue:
      'William retrouve Ernest et Justine, et le portrait de Caroline reste à sa place.',
  }),
});

const PROTECTED_LIST = Object.freeze(Object.values(PROTECTED_CHARACTERS));

/** Pick the person to protect for a fresh run. */
export function pickProtectedCharacter(rng = Math.random) {
  return PROTECTED_LIST[Math.floor(rng() * PROTECTED_LIST.length)] ?? PROTECTED_CHARACTERS.elizabeth;
}

function storyOutcome(ending, character) {
  const name = character.name;
  const safeWord = character.feminine ? 'sauve' : 'sauvé';
  const deadWord = character.feminine ? 'morte' : 'mort';
  const safeTitle = character.safeTitle ?? `${name} est ${safeWord}.`;
  const deadTitle = `${name} est ${deadWord}.`;

  const outcomes = {
    caught: {
      label: 'Victor gagne',
      title: safeTitle,
      copy: character.safeCopy,
      epilogue: character.safeEpilogue,
    },
    elizabeth: {
      label: 'La Créature gagne',
      title: deadTitle,
      copy: character.winCopy,
      epilogue: character.winEpilogue,
    },
    creatureWin: {
      label: 'La Créature gagne',
      title: deadTitle,
      copy: character.winCopy,
      epilogue: character.winEpilogue,
    },
    creatureCaught: {
      label: 'Victor gagne',
      title: safeTitle,
      copy: character.safeCopy,
      epilogue: character.safeEpilogue,
    },
    cloneCaught: {
      label: 'Victor gagne',
      title: safeTitle,
      copy: character.safeCopy,
      epilogue: character.safeEpilogue,
    },
    creatureTimeout: {
      label: 'Temps écoulé',
      title: safeTitle,
      copy: character.safeCopy,
      epilogue: character.safeEpilogue,
    },
    timeout: {
      label: 'Temps écoulé',
      title: deadTitle,
      copy: character.winCopy,
      epilogue: character.winEpilogue,
    },
  };

  const outcome = outcomes[ending];
  return outcome ? Object.freeze({ ending, ...outcome }) : null;
}

/** The protected person's small, cautious movement loop. */
export class Elizabeth extends GridActor {
  constructor({ maze, spawn = ELIZABETH_SPAWN, speed = STORY_RULES.elizabethSpeed, rng = Math.random }) {
    super({ maze, spawn, speed });
    this.rng = rng;
    this.fieldKey = null;
    this.creatureField = null;
  }

  chooseDirection(context) {
    const options = walkableNeighbors(this.maze, this.col, this.row);
    if (!options.length) {
      this.direction = null;
      return;
    }

    const creature = context?.creature;
    if (creature && this.distanceTo(creature) <= STORY_RULES.fleeRadius) {
      this.flee(options, creature);
      return;
    }

    this.wander(options);
  }

  distanceTo(actor) {
    return Math.hypot(actor.x - this.x, actor.y - this.y);
  }

  /** Pick the legal move that puts the most walkable distance behind the person. */
  flee(options, creature) {
    const field = this.fieldFor(creature);
    let best = -Infinity;
    const bestDirections = [];

    for (const direction of options) {
      const distance = fieldDistance(
        field,
        this.maze,
        this.col + direction.x,
        this.row + direction.y,
      );
      if (distance < 0) continue;

      const score = distance + this.rng() * 0.3;
      if (score > best) {
        best = score;
        bestDirections.length = 0;
        bestDirections.push(direction);
      } else if (Math.abs(score - best) < 1e-9) {
        bestDirections.push(direction);
      }
    }

    this.direction = pick(bestDirections.length ? bestDirections : options, this.rng);
  }

  wander(options) {
    const straight = this.direction
      ? options.find((option) => option.name === this.direction.name)
      : null;

    if (straight && this.rng() < STORY_RULES.wanderContinueChance) {
      this.direction = straight;
      return;
    }

    const pool = this.direction
      ? options.filter((option) => option.name !== OPPOSITE[this.direction.name])
      : options;

    this.direction = pick(pool.length ? pool : options, this.rng);
  }

  fieldFor(creature) {
    const key = `${creature.col},${creature.row}`;
    if (this.fieldKey !== key || !this.creatureField) {
      this.creatureField = buildDistanceField(this.maze, creature);
      this.fieldKey = key;
    }
    return this.creatureField;
  }

  invalidatePathing() {
    this.fieldKey = null;
    this.creatureField = null;
  }
}

export class StoryLevel {
  /**
   * `characters` puts several protected people on the same map at once (the
   * first chapter's three). `elizabeth`/`protectedCharacter` remain the
   * single-person form used by the cemetery rescue.
   */
  constructor({
    maze,
    elizabeth = null,
    protectedCharacter = pickProtectedCharacter(),
    characters = null,
    rules = STORY_RULES,
    rng = Math.random,
  } = {}) {
    if (!maze) throw new Error('StoryLevel: maze is required.');

    const roster =
      Array.isArray(characters) && characters.length ? characters : [protectedCharacter];
    const spawns = Array.isArray(elizabeth)
      ? elizabeth
      : [elizabeth ?? walkableTiles(maze)[0]];

    this.rules = rules;
    this.targets = roster.map((entry, index) => {
      const character =
        typeof entry === 'string' ? PROTECTED_CHARACTERS[entry] : entry;
      if (!character) throw new Error('StoryLevel: unknown protected character.');
      const spawn = spawns[index] ?? spawns[0];
      if (!spawn || !isWalkableTile(maze, spawn.col, spawn.row)) {
        throw new Error('StoryLevel: protected person must start on a walkable tile.');
      }
      return {
        character,
        reached: false,
        actor: new Elizabeth({
          maze,
          spawn,
          speed: rules.elizabethSpeed,
          rng,
        }),
      };
    });

    this.resolved = false;
    this.outcome = null;
    this.lastReached = null;
  }

  /** People still on the board, in the order they were placed. */
  get activeTargets() {
    return this.targets.filter((target) => !target.reached);
  }

  /** Every protected actor, reached or not. */
  get actors() {
    return this.targets.map((target) => target.actor);
  }

  /** Nearest person still to reach, for the direction line. */
  nearestTarget(from) {
    let best = null;
    let bestDistance = Infinity;
    for (const target of this.activeTargets) {
      const distance = Math.hypot(target.actor.x - from.x, target.actor.y - from.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = target;
      }
    }
    return best;
  }

  /** True once every person on the map has been reached. */
  get allReached() {
    return this.targets.every((target) => target.reached);
  }

  get goal() {
    return this.activeTargets[0]?.actor ?? null;
  }

  /** The person whose result copy should be reported for this ending. */
  get protectedCharacter() {
    return (
      this.lastReached?.character ??
      this.activeTargets[0]?.character ??
      this.targets[this.targets.length - 1].character
    );
  }

  get protectedName() {
    return this.protectedCharacter.name;
  }

  get elizabeth() {
    return this.activeTargets[0]?.actor ?? null;
  }

  update(dt, context) {
    if (this.resolved) return;
    for (const target of this.activeTargets) target.actor.update(dt, context);
  }

  /**
   * Marks the first person within reach and returns them. The caller decides
   * whether the hunt ends (everyone reached) or continues.
   */
  takeReached(creature) {
    if (!creature || creature.invulnerable || this.resolved) return null;
    for (const target of this.activeTargets) {
      const dx = creature.x - target.actor.x;
      const dy = creature.y - target.actor.y;
      if (Math.hypot(dx, dy) > this.rules.reachDistance) continue;
      target.reached = true;
      this.lastReached = target;
      return target;
    }
    return null;
  }

  /** Read-only proximity check; movement and collision remain separate. */
  creatureReachedElizabeth(creature) {
    if (!creature || creature.invulnerable || this.resolved) return false;
    return this.takeReached(creature) !== null;
  }

  invalidatePathing() {
    for (const target of this.targets) target.actor.invalidatePathing();
  }

  /** First ending wins, so a level can never resolve twice. */
  resolve(ending) {
    if (this.resolved) return this.outcome;

    const outcome = storyOutcome(ending, this.protectedCharacter);
    if (!outcome) throw new Error(`StoryLevel: unknown ending "${ending}".`);

    this.outcome = outcome;
    this.resolved = true;
    return outcome;
  }
}

/**
 * Village Creature: follows Elizabeth's current tile, with a difficulty
 * profile that controls path recognition and how strongly it avoids Victor.
 * A dash always opens the shortest available route, breaking every wall it
 * enters along the way.
 */
export class StoryCreature extends Creature {
  constructor(options) {
    const { onWallBreak, ...creatureOptions } = options;
    super(creatureOptions);
    this.goalKey = null;
    this.goalField = null;
    this.victorKey = null;
    this.victorField = null;
    this.riskKey = null;
    this.riskField = null;
    this.dashKey = null;
    this.dashField = null;
    this.onWallBreak = onWallBreak;
  }

  invalidatePathing() {
    super.invalidatePathing();
    this.goalKey = null;
    this.goalField = null;
    this.victorKey = null;
    this.victorField = null;
    this.riskKey = null;
    this.riskField = null;
    this.dashKey = null;
    this.dashField = null;
  }

  chooseDirection(context) {
    const goal = context?.goal;
    if (!goal) {
      super.chooseDirection(context);
      return;
    }

    // A dash has no range gate: it follows the shortest geometric route to
    // Elizabeth and shatters every wall standing on that route.
    if (this.dashing && this.profile.destroyWalls) {
      this.dashThrough(goal);
      return;
    }

    const options = walkableNeighbors(this.maze, this.col, this.row);
    if (!options.length) {
      this.direction = null;
      return;
    }

    // Easy has no path recognition: it simply steps toward Elizabeth's
    // current position. Normal reads the maze with a BFS field. Hard adds
    // Victor risk on top of that same shortest-path search.
    if (!this.profile.pathRecognition) {
      this.pursueDirect(options, goal);
      return;
    }

    const victor = context?.victor;
    const riskAware = this.profile.pathRecognition >= 2;
    const awareness = riskAware ? (this.profile.victorAwareness ?? 0) : 0;
    const nearVictor =
      riskAware &&
      victor &&
      awareness > 0 &&
      Math.hypot(victor.x - this.x, victor.y - this.y) <= awareness + 2;
    const threatField = nearVictor ? this.victorFieldFor(victor) : null;
    const field = nearVictor ? this.riskFieldFor(goal, victor) : this.goalFieldFor(goal);

    // Hard and Normal refuse a step that leaves them right next to Victor
    // when another exit exists. The risk field then finds the fastest safe
    // route through the rest of the village.
    let candidates = options;
    if (threatField) {
      const minimum = this.profile.victorMinDistance ?? 0;
      const safer = options.filter((direction) => {
        const distance = fieldDistance(
          threatField,
          this.maze,
          this.col + direction.x,
          this.row + direction.y,
        );
        return distance >= minimum;
      });
      if (minimum > 0 && safer.length) candidates = safer;
    }

    let best = Infinity;
    const bestDirections = [];

    for (const direction of candidates) {
      const nextCol = this.col + direction.x;
      const nextRow = this.row + direction.y;
      const distance = fieldDistance(field, this.maze, nextCol, nextRow);
      if (distance < 0 || !Number.isFinite(distance)) continue;

      if (distance < best) {
        best = distance;
        bestDirections.length = 0;
        bestDirections.push(direction);
      } else if (Math.abs(distance - best) < 1e-9) {
        bestDirections.push(direction);
      }
    }

    const pool = bestDirections.length ? bestDirections : candidates;
    this.direction = pool[Math.floor(this.rng() * pool.length)];
  }

  /** Easy mode's deliberately simple, memoryless pursuit. */
  pursueDirect(options, goal) {
    let best = Infinity;
    const bestDirections = [];

    for (const direction of options) {
      const x = this.col + direction.x + 0.5;
      const y = this.row + direction.y + 0.5;
      const distance = Math.hypot(goal.x - x, goal.y - y);
      const score = distance - (this.direction?.name === direction.name ? 0.15 : 0);

      if (score < best) {
        best = score;
        bestDirections.length = 0;
        bestDirections.push(direction);
      } else if (Math.abs(score - best) < 1e-9) {
        bestDirections.push(direction);
      }
    }

    this.direction = pick(bestDirections.length ? bestDirections : options, this.rng);
  }

  victorFieldFor(victor) {
    const key = `${victor.col},${victor.row}`;
    if (this.victorKey !== key || !this.victorField) {
      this.victorField = buildDistanceField(this.maze, victor);
      this.victorKey = key;
    }
    return this.victorField;
  }

  /**
   * Fastest route to Elizabeth with a cost for entering streets near Victor.
   * The risk field is cached until either actor changes tile.
   */
  riskFieldFor(goal, victor) {
    const key = `${goal.col},${goal.row}|${victor.col},${victor.row}`;
    if (this.riskKey !== key || !this.riskField) {
      const threat = this.victorFieldFor(victor);
      this.riskField = buildRiskField(this.maze, goal, threat, {
        radius: this.profile.victorAwareness,
        weight: this.profile.victorAvoidWeight,
      });
      this.riskKey = key;
    }
    return this.riskField;
  }

  dashFieldFor(goal) {
    const key = `${goal.col},${goal.row}`;
    if (this.dashKey !== key || !this.dashField) {
      // Build the field from the goal so each step chooses a neighbour with a
      // lower distance, even when the chosen route cuts through walls.
      this.dashField = buildDashField(this.maze, goal);
      this.dashKey = key;
    }
    return this.dashField;
  }

  /** Follow the dash field through walls, shattering each wall entered. */
  dashThrough(goal) {
    const field = this.dashFieldFor(goal);
    const directions = Object.values(DIRECTIONS);
    let best = Infinity;
    const bestDirections = [];

    for (const direction of directions) {
      const col = this.col + direction.x;
      const row = this.row + direction.y;
      if (
        col <= 0 ||
        row <= 0 ||
        col >= this.maze.columns - 1 ||
        row >= this.maze.rows - 1
      ) {
        continue;
      }

      const distance = field[row * this.maze.columns + col];
      if (distance < 0) continue;

      if (distance < best) {
        best = distance;
        bestDirections.length = 0;
        bestDirections.push(direction);
      } else if (distance === best) {
        bestDirections.push(direction);
      }
    }

    const direction = pick(bestDirections, this.rng);
    if (!direction) {
      this.direction = null;
      return;
    }

    const col = this.col + direction.x;
    const row = this.row + direction.y;
    if (this.maze.tiles[row][col] === TILE.WALL) {
      this.breakWall(col, row);
    }
    this.direction = direction;
  }

  breakWall(col, row) {
    if (this.maze.tiles[row]?.[col] !== TILE.WALL) return false;

    this.maze.tiles[row][col] = TILE.EMPTY;
    this.wallsBrokenThisDash += 1;
    this.invalidatePathing();
    this.onWallBreak?.({ col, row });
    return true;
  }

  goalFieldFor(goal) {
    const key = `${goal.col},${goal.row}`;
    if (this.goalKey !== key || !this.goalField) {
      this.goalField = buildDistanceField(this.maze, goal);
      this.goalKey = key;
    }
    return this.goalField;
  }
}

/** A human-controlled Creature for the local two-player duel. */
export class PlayerCreature extends StoryCreature {
  constructor(options) {
    super(options);
    this.nextDirection = null;
    this.dashDirection = null;
    this.dashCooldownFor = 0;
    // Set by the Arctic when the Creature steps onto a frozen lake: one
    // extra tile of momentum, then control returns.
    this.slipFor = 0;
  }

  reset() {
    super.reset();
    this.nextDirection = null;
    this.dashDirection = null;
    this.dashCooldownFor = 0;
    this.slipFor = 0;
  }

  /** The duel dash is manual: Space starts it, never the automatic AI loop. */
  canDash() {
    return false;
  }

  requestDash() {
    if (
      !(this.profile?.dashCooldown > 0) ||
      !(this.profile?.dashDuration > 0) ||
      this.dashFor > 0 ||
      this.dashCooldownFor > 0
    ) {
      return false;
    }

    const direction = this.nextDirection ?? this.direction;
    if (!direction) return false;

    // The charge is always available, even between two tiles or on a new
    // heading: snapping to the nearest tile centre first keeps the burst on
    // the grid, so a sideways dash never tears diagonally through a corner.
    if (this.offset > 1e-6 || (this.direction && direction.name !== this.direction.name)) {
      this.snapToCentre();
    }

    this.dashDirection = direction;
    this.direction = direction;
    this.nextDirection = null;
    this.beginDash();
    return true;
  }

  /**
   * Align an in-progress step to a tile centre. Moving forward is preferred
   * when the next tile is open, so a dash never pulls the player backwards.
   */
  snapToCentre() {
    if (this.offset <= 1e-6) {
      this.offset = 0;
      return;
    }
    if (
      this.direction &&
      this.offset >= 0.5 &&
      canMove(this.maze, this.col, this.row, this.direction)
    ) {
      this.col += this.direction.x;
      this.row += this.direction.y;
    }
    this.offset = 0;
    this.moving = false;
  }

  requestDirection(nameOrDirection) {
    const direction =
      typeof nameOrDirection === 'string' ? DIRECTIONS[nameOrDirection] : nameOrDirection;
    if (!direction) return;

    // Steering away from the locked heading aborts the charge immediately.
    if (
      this.dashing &&
      this.dashDirection &&
      direction.name !== this.dashDirection.name
    ) {
      this.cancelDash();
    }
    this.nextDirection = direction;

    // Cornering: take a turn tapped just after a junction right away instead
    // of one whole tile later. The target tile is checked first, so this can
    // never put the Creature inside a wall.
    if (
      !this.dashing &&
      this.slipFor <= 0 &&
      this.offset > 0 &&
      this.offset <= LATE_TURN_WINDOW &&
      this.direction &&
      direction.name !== this.direction.name &&
      canMove(this.maze, this.col, this.row, direction)
    ) {
      this.offset = 0;
      this.direction = direction;
      this.nextDirection = null;
      this.moving = false;
    }
  }

  chooseDirection() {
    if (this.dashing && this.profile.destroyWalls) {
      this.dashInLockedDirection();
      return;
    }

    const wanted = this.nextDirection;
    // Ice: keep the old heading for one more tile. The queued turn is kept
    // and applied at the next centre, so steering stays predictable.
    if (!this.dashing && this.slipFor > 0 && this.direction) {
      this.slipFor -= 1;
      this.nextDirection = wanted;
      if (canMove(this.maze, this.col, this.row, this.direction)) return;
    }

    if (wanted && canMove(this.maze, this.col, this.row, wanted)) {
      this.direction = wanted;
      this.nextDirection = null;
    }
  }

  cancelDash() {
    this.dashFor = 0;
    this.speed = this.baseSpeed;
    this.dashDirection = null;
    // A cancelled charge leaves the Creature on the grid, never straddling a
    // wall it just failed to break.
    this.offset = 0;
  }

  /**
   * The dash keeps one heading and shatters consecutive walls in that line,
   * including a wall in the very next tile. After the profile's limit it stops
   * at the next wall instead of breaking through.
   */
  dashInLockedDirection() {
    const direction = this.dashDirection;
    if (!direction) {
      this.cancelDash();
      this.direction = null;
      return;
    }

    const col = this.col + direction.x;
    const row = this.row + direction.y;
    if (
      col <= 0 ||
      row <= 0 ||
      col >= this.maze.columns - 1 ||
      row >= this.maze.rows - 1
    ) {
      this.cancelDash();
      this.direction = null;
      return;
    }

    if (this.maze.tiles[row][col] === TILE.WALL) {
      const maxWalls = this.profile.dashMaxWalls ?? 4;
      if (this.wallsBrokenThisDash >= maxWalls || !this.breakWall(col, row)) {
        this.cancelDash();
        this.direction = null;
        return;
      }
    }

    this.direction = direction;
    this.nextDirection = null;
  }
}
