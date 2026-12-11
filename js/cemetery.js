import { isWalkableTile, walkableNeighbors, walkableTiles } from './maze.js';
import { buildDistanceField, fieldDistance } from './pathing.js';

/**
 * Stage objectives for Chapters II and III.
 *
 * The village hunt is "reach the person Victor loves". Later chapters use
 * small objectives without touching movement, collision, pathing or AI: the
 * creature collects relics on street tiles, and the relics / switches open
 * doors that were walls until then. Opening a door writes EMPTY into the live
 * maze, so every actor and every cached path already understands the new
 * route without a second collision model.
 *
 *   cemetery    relics open the crypt doors; mist slows the walk
 *   laboratory  relics + switches (power cut) open the chamber; electrified
 *               floor banks pulse on a shared clock and slow the walk
 *
 * Placements are derived from the live maze, so a stage always plays on its
 * own layout and the objective can never be sealed off.
 */

/** Standing in consecrated mist slows the creature; dashing ignores it. */
export const HAZARD_SPEED_SCALE = 0.66;

/** Live current: slower than mist, and it also refuses the dash. */
export const CURRENT_SPEED_SCALE = 0.48;
/** Every floor bank runs off one clock: 1.34 s live, 1.86 s dark. */
export const CURRENT_PERIOD = 3.2;
export const CURRENT_DUTY = 0.42;
/** The last stretch of the dark phase flickers as a warning. */
export const CURRENT_WARNING = 0.7;

/** Chapter IV: thin ice cracks under a Creature that lingers. */
export const THIN_ICE_CRACK_TIME = 1.1;
export const THIN_ICE_BROKEN_TIME = 3.2;
export const THIN_ICE_SPEED_SCALE = 0.35;

/** Storm visibility is applied to every hunter's effective sight. */
export const STORM_VISIBILITY = 0.58;

export const OBJECTIVE_LIMITS = Object.freeze({
  relicMax: 6,
  hazardMax: 40,
  passageMax: 3,
  guardMax: 3,
  currentMax: 24,
  switchMax: 3,
  iceMax: 30,
  thinIceMax: 14,
  shelterMax: 5,
});

const keyOf = (col, row) => `${col},${row}`;
const tileKey = (tile) => keyOf(tile.col, tile.row);
const span = (a, b) => Math.max(Math.abs(a.col - b.col), Math.abs(a.row - b.row));

/** Small deterministic RNG so a stage's layout is stable between reloads. */
export function cemeteryRng(seedText) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seedText.length; index += 1) {
    hash ^= seedText.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }

  let state = hash || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rng) {
  const copy = list.slice();
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

/** Pick up to `count` tiles that stay at least `minGap` apart. */
function pickSpread(pool, count, minGap) {
  const picked = [];
  for (const tile of pool) {
    if (picked.length >= count) break;
    if (picked.every((other) => span(other, tile) >= minGap)) picked.push(tile);
  }
  return picked;
}

/**
 * Guard beats for one stage.
 *
 * A guard gets a short ordered route instead of a single post so it turns as
 * it walks and its vision cone sweeps the street. Routes are kept off dead
 * ends, relics, mist, crypt mouths and the tiles in front of a crypt door, so
 * a sentinel can never occupy the only tile that wins the stage. Counts come
 * from the stage's own config; no stage inherits guards automatically.
 */
function planGuardRoutes({
  maze,
  count = 0,
  spawn,
  reserved = [],
  avoid = [],
  focus = [],
  taken,
  rng,
}) {
  if (count <= 0) return [];

  const blocked = new Set([...taken, ...reserved.map(tileKey)]);
  const spawnField = buildDistanceField(maze, spawn);
  const streets = walkableTiles(maze);

  const nearAvoid = (tile) =>
    avoid.some((other) => span(other, tile) <= 1) ||
    focus.some((other) => span(other, tile) <= 1);

  const eligible = streets.filter((tile) => {
    if (blocked.has(tileKey(tile))) return false;
    if (walkableNeighbors(maze, tile.col, tile.row).length < 2) return false;
    if (nearAvoid(tile)) return false;
    return fieldDistance(spawnField, maze, tile.col, tile.row) >= 6;
  });

  // Guards are posted near what matters, then spread out to cover the stage.
  const focusDistance = (tile) =>
    focus.length
      ? Math.min(...focus.map((other) => span(other, tile)))
      : 0;
  const ranked = shuffle(eligible, rng).sort(
    (a, b) =>
      focusDistance(a) - focusDistance(b) +
      (rng() - rng()) * 1.5,
  );

  const anchors = [];
  const anchorKeys = new Set();
  for (const minGap of [7, 5, 3, 0]) {
    for (const tile of ranked) {
      if (anchors.length >= count) break;
      const key = tileKey(tile);
      if (anchorKeys.has(key)) continue;
      if (anchors.some((anchor) => span(anchor, tile) < minGap)) continue;
      anchors.push(tile);
      anchorKeys.add(key);
    }
    if (anchors.length >= count) break;
  }

  const plans = [];
  for (const anchor of anchors) {
    const legs = shuffle(
      streets.filter((tile) => {
        const distance = span(anchor, tile);
        if (distance < 1 || distance > 4) return false;
        if (blocked.has(tileKey(tile))) return false;
        if (nearAvoid(tile)) return false;
        if (walkableNeighbors(maze, tile.col, tile.row).length < 2) return false;
        return fieldDistance(spawnField, maze, tile.col, tile.row) >= 4;
      }),
      rng,
    );

    const route = [anchor];
    for (const minGap of [2, 1]) {
      for (const tile of legs) {
        if (route.length >= 4) break;
        if (route.some((point) => span(point, tile) < minGap)) continue;
        if (route.some((point) => point.col === tile.col && point.row === tile.row)) {
          continue;
        }
        route.push(tile);
      }
      if (route.length >= 4) break;
    }

    // A single-tile "route" is a sentry post, not a patrol: skip it.
    if (route.length < 2) continue;
    route.forEach((tile) => blocked.add(tileKey(tile)));
    plans.push({
      route: route.map((tile) => ({ col: tile.col, row: tile.row })),
    });
  }

  return plans;
}

/**
 * Build one stage's objective on top of the live maze.
 *
 * @param {object} options
 * @param {object} options.maze       live maze (walls already restored)
 * @param {object} options.config     stage.objective
 * @param {object} options.spawn      creature spawn tile
 * @param {Array}  options.reserved   tiles the objective must not occupy
 * @param {Function} options.rng
 */
export function planCemeteryObjective({
  maze,
  config = {},
  spawn,
  reserved = [],
  rng = Math.random,
} = {}) {
  const tiles = walkableTiles(maze);
  const field = buildDistanceField(maze, spawn);
  const distanceOf = (tile) => fieldDistance(field, maze, tile.col, tile.row);

  const taken = new Set([tileKey(spawn), ...reserved.map(tileKey)]);
  const relics = [];
  const doors = [];
  const hazardTiles = [];
  const passages = [];

  // --- Relics: spread out along the streets, never next to the spawn. ------
  const relicCount = Math.min(config.relics ?? 0, OBJECTIVE_LIMITS.relicMax);
  const relicPool = shuffle(
    tiles.filter((tile) => distanceOf(tile) >= 5 && !taken.has(tileKey(tile))),
    rng,
  );
  for (const minGap of [6, 4, 2, 0]) {
    if (relics.length >= relicCount) break;
    relics.length = 0;
    const picked = pickSpread(relicPool, relicCount, minGap);
    if (picked.length > relics.length) relics.push(...picked);
  }
  relics.forEach((tile) => taken.add(tileKey(tile)));

  // --- Doors: wall tiles with a street in front, far from the spawn. ------
  // Preference goes to niches (a single street neighbour) so a door reads as
  // a threshold cut into the boundary wall rather than a hole in a corridor.
  const doorCount = Math.max(0, config.doors ?? 0);
  const wallCandidates = [];
  for (let row = 0; row < maze.rows; row += 1) {
    for (let col = 0; col < maze.columns; col += 1) {
      if (isWalkableTile(maze, col, row)) continue;
      const streets = walkableNeighbors(maze, col, row).map((direction) => ({
        col: col + direction.x,
        row: row + direction.y,
      }));
      if (!streets.length) continue;
      const reach = Math.max(...streets.map(distanceOf));
      if (reach < 8) continue;
      wallCandidates.push({
        tile: { col, row },
        reach,
        niches: streets.length,
      });
    }
  }

  const preferred = shuffle(
    wallCandidates.filter((candidate) => candidate.niches <= 2),
    rng,
  );
  const fallback = shuffle(
    wallCandidates.filter((candidate) => candidate.niches > 2),
    rng,
  );
  const doorPool = [...preferred, ...fallback];

  while (doors.length < doorCount && doorPool.length) {
    let picked = null;
    // A wide gate: after the first leaf, prefer an adjacent wall tile.
    if (doors.length) {
      const neighbour = doorPool.find(
        (candidate) =>
          !taken.has(tileKey(candidate.tile)) &&
          doors.some((door) => span(door, candidate.tile) === 1),
      );
      if (neighbour) picked = neighbour;
    }

    const entry = picked ?? doorPool.shift();
    if (!entry) break;
    if (picked) doorPool.splice(doorPool.indexOf(entry), 1);
    if (taken.has(tileKey(entry.tile))) continue;

    // Keep the gate itself away from the relics so collecting and escaping
    // are two separate trips.
    if (relics.some((relic) => span(relic, entry.tile) <= 1)) continue;

    doors.push(entry.tile);
    taken.add(tileKey(entry.tile));
  }

  // --- Hazards: consecrated mist in clusters, on corridor tiles. -----------
  const hazardCount = Math.min(config.hazards ?? 0, OBJECTIVE_LIMITS.hazardMax);
  const hazardKeys = new Set();
  const corridorFirst = shuffle(tiles, rng).sort((a, b) => {
    const corridors = (tile) => (walkableNeighbors(maze, tile.col, tile.row).length === 2 ? 0 : 1);
    return corridors(a) - corridors(b);
  });

  for (const seed of corridorFirst) {
    if (hazardKeys.size >= hazardCount) break;
    if (taken.has(tileKey(seed))) continue;

    const cluster = [
      seed,
      ...walkableNeighbors(maze, seed.col, seed.row).map((direction) => ({
        col: seed.col + direction.x,
        row: seed.row + direction.y,
      })),
    ];
    for (const tile of cluster) {
      if (hazardKeys.size >= hazardCount) break;
      const key = tileKey(tile);
      if (hazardKeys.has(key) || taken.has(key)) continue;
      hazardKeys.add(key);
      hazardTiles.push(tile);
    }
  }
  hazardTiles.forEach((tile) => taken.add(tileKey(tile)));

  // --- Crypt passages: one-way mouths that spit the creature out across
  // the cemetery. They are the reward for knowing the layout.
  const passageCount = Math.min(config.passages ?? 0, OBJECTIVE_LIMITS.passageMax);
  for (let index = 0; index < passageCount; index += 1) {
    const entrances = shuffle(
      tiles.filter(
        (tile) => !taken.has(tileKey(tile)) && distanceOf(tile) >= 4,
      ),
      rng,
    );
    const from = entrances[0];
    if (!from) break;

    const fromField = buildDistanceField(maze, from);
    const exits = shuffle(
      tiles.filter((tile) => {
        if (taken.has(tileKey(tile))) return false;
        if (tile.col === from.col && tile.row === from.row) return false;
        return fieldDistance(fromField, maze, tile.col, tile.row) >= 10;
      }),
      rng,
    );
    const to = exits[0];
    if (!to) break;

    passages.push({ from, to });
    taken.add(tileKey(from));
    taken.add(tileKey(to));
  }

  // --- Arctic ice: broad frozen patches on the open lake fields. ----------
  const iceCount = Math.min(config.ice ?? 0, OBJECTIVE_LIMITS.iceMax);
  const iceTiles = [];
  const iceKeys = new Set();
  const nearDoor = (tile) => doors.some((door) => span(door, tile) <= 1);
  const lakeFirst = shuffle(
    tiles.filter(
      (tile) =>
        !taken.has(tileKey(tile)) &&
        !nearDoor(tile) &&
        distanceOf(tile) >= 4 &&
        walkableNeighbors(maze, tile.col, tile.row).length >= 3,
    ),
    rng,
  );

  for (const seed of lakeFirst) {
    if (iceKeys.size >= iceCount) break;
    const cluster = [
      seed,
      ...walkableNeighbors(maze, seed.col, seed.row).map((direction) => ({
        col: seed.col + direction.x,
        row: seed.row + direction.y,
      })),
    ];
    for (const tile of cluster) {
      if (iceKeys.size >= iceCount) break;
      const key = tileKey(tile);
      if (taken.has(key) || iceKeys.has(key) || nearDoor(tile)) continue;
      iceKeys.add(key);
      iceTiles.push({ col: tile.col, row: tile.row });
    }
  }
  iceTiles.forEach((tile) => taken.add(tileKey(tile)));

  // --- Thin ice: the cracked edge of a lake. Crossing is safe; standing is
  // not, and the warning is visible on the tile before it gives way. --------
  const thinIceCount = Math.min(config.thinIce ?? 0, OBJECTIVE_LIMITS.thinIceMax);
  const thinIce = [];
  const thinKeys = new Set();
  const edgeFirst = shuffle(
    tiles.filter(
      (tile) =>
        !taken.has(tileKey(tile)) &&
        distanceOf(tile) >= 4 &&
        walkableNeighbors(maze, tile.col, tile.row).length >= 2 &&
        walkableNeighbors(maze, tile.col, tile.row).some((direction) =>
          iceKeys.has(keyOf(tile.col + direction.x, tile.row + direction.y)),
        ),
    ),
    rng,
  );
  for (const seed of [...edgeFirst, ...corridorFirst]) {
    if (thinKeys.size >= thinIceCount) break;
    const key = tileKey(seed);
    if (taken.has(key) || thinKeys.has(key)) continue;
    const cluster = [
      seed,
      ...walkableNeighbors(maze, seed.col, seed.row)
        .slice(0, 2)
        .map((direction) => ({
          col: seed.col + direction.x,
          row: seed.row + direction.y,
        })),
    ];
    for (const tile of cluster) {
      if (thinKeys.size >= thinIceCount) break;
      const tileId = tileKey(tile);
      if (taken.has(tileId) || thinKeys.has(tileId)) continue;
      thinKeys.add(tileId);
      thinIce.push({ col: tile.col, row: tile.row });
    }
  }
  thinIce.forEach((tile) => taken.add(tileKey(tile)));

  // --- Shelters: the only roof in the whiteout, spread across the stage. ---
  const shelterCount = Math.min(config.shelters ?? 0, OBJECTIVE_LIMITS.shelterMax);
  const shelterTiles = [];
  const shelterPool = shuffle(
    tiles.filter(
      (tile) =>
        !taken.has(tileKey(tile)) &&
        distanceOf(tile) >= 5 &&
        !nearDoor(tile),
    ),
    rng,
  );
  for (const minGap of [7, 5, 3, 0]) {
    if (shelterTiles.length >= shelterCount) break;
    const picked = pickSpread(shelterPool, shelterCount, minGap);
    if (picked.length > shelterTiles.length) {
      shelterTiles.length = 0;
      shelterTiles.push(...picked);
    }
  }
  shelterTiles.forEach((tile) => taken.add(tileKey(tile)));

  // --- Laboratory floor banks: electrified patches that pulse together. -----
  const currentCount = Math.min(config.currents ?? 0, OBJECTIVE_LIMITS.currentMax);
  const currentTiles = [];
  const currentKeys = new Set();
  let bank = 0;

  for (const seed of corridorFirst) {
    if (currentKeys.size >= currentCount) break;
    if (taken.has(tileKey(seed)) || currentKeys.has(tileKey(seed))) continue;
    if (nearDoor(seed)) continue;

    const cluster = [
      seed,
      ...walkableNeighbors(maze, seed.col, seed.row).map((direction) => ({
        col: seed.col + direction.x,
        row: seed.row + direction.y,
      })),
    ];
    // Banks alternate their phase, so a hall lights in waves rather than all
    // at once. Three banks fit evenly into the 3.2 s period.
    const phase = ((bank % 3) * CURRENT_PERIOD) / 3;
    let placed = 0;

    for (const tile of cluster) {
      if (currentKeys.size >= currentCount) break;
      const key = tileKey(tile);
      if (taken.has(key) || currentKeys.has(key) || nearDoor(tile)) continue;
      currentKeys.add(key);
      currentTiles.push({ col: tile.col, row: tile.row, phase });
      placed += 1;
    }
    if (placed) bank += 1;
  }
  currentTiles.forEach((tile) => taken.add(tileKey(tile)));

  // --- Switches: the levers that cut the plant's power. --------------------
  const switchCount = Math.min(config.switches ?? 0, OBJECTIVE_LIMITS.switchMax);
  const switches = [];
  const switchPool = shuffle(
    tiles.filter((tile) => !taken.has(tileKey(tile)) && distanceOf(tile) >= 5),
    rng,
  );
  for (const minGap of [8, 6, 4, 0]) {
    if (switches.length >= switchCount) break;
    const picked = pickSpread(switchPool, switchCount, minGap);
    if (picked.length > switches.length) {
      switches.length = 0;
      switches.push(...picked);
    }
  }
  switches.forEach((tile) => taken.add(tileKey(tile)));

  // --- Guards: planned last, so their beats avoid every marker above. ------
  const guards = planGuardRoutes({
    maze,
    count: Math.min(config.guards ?? 0, OBJECTIVE_LIMITS.guardMax),
    spawn,
    reserved,
    avoid: [
      ...doors,
      ...switches,
      ...shelterTiles,
      ...passages.flatMap((passage) => [passage.from, passage.to]),
    ],
    focus: relics,
    taken,
    rng,
  });

  // The finale's main threat gets its own beat near the extraction door, kept
  // separate from the normal patrols so the two never share a body of tiles.
  let bossRoute = null;
  if (config.boss && doors.length) {
    const occupied = new Set([
      ...taken,
      ...guards.flatMap((guard) => guard.route.map(tileKey)),
    ]);
    const [plan] = planGuardRoutes({
      maze,
      count: 1,
      spawn,
      reserved,
      avoid: passages.flatMap((passage) => [passage.from, passage.to]),
      focus: doors,
      taken: occupied,
      rng,
    });
    bossRoute = plan?.route ?? null;
  }

  return {
    kind:
      config.kind === 'rescue'
        ? 'rescue'
        : config.kind === 'laboratory'
          ? 'laboratory'
          : config.kind === 'arctic'
            ? 'arctic'
            : 'crypt',
    relicPlural: config.relicPlural ?? 'Reliques',
    switchPlural: config.switchPlural ?? 'Leviers',
    relics: relics.map((tile) => ({ col: tile.col, row: tile.row })),
    doors: doors.map((tile) => ({ col: tile.col, row: tile.row })),
    hazards: hazardTiles.map((tile) => ({ col: tile.col, row: tile.row })),
    ice: iceTiles.map((tile) => ({ ...tile })),
    thinIce: thinIce.map((tile) => ({ ...tile })),
    shelters: shelterTiles.map((tile) => ({ ...tile })),
    storm: config.storm ? { ...config.storm } : null,
    currents: currentTiles.map((tile) => ({ ...tile })),
    switches: switches.map((tile) => ({ col: tile.col, row: tile.row })),
    passages: passages.map((passage) => ({
      from: { col: passage.from.col, row: passage.from.row },
      to: { col: passage.to.col, row: passage.to.row },
    })),
    guards,
    bossRoute: bossRoute ? bossRoute.map((tile) => ({ ...tile })) : null,
  };
}

/** Runtime state for one stage's objective. */
export class CemeteryObjective {
  constructor(plan) {
    this.kind = plan?.kind ?? 'crypt';
    this.relicPlural = plan?.relicPlural ?? 'Reliques';
    this.switchPlural = plan?.switchPlural ?? 'Leviers';
    this.relics = (plan?.relics ?? []).map((tile) => ({ ...tile, taken: false }));
    this.totalRelics = this.relics.length;
    this.hasDoors = (plan?.doors ?? []).length > 0;
    this.doorsOpen = false;

    this.doorKeys = new Set((plan?.doors ?? []).map(tileKey));
    this.hazardKeys = new Set((plan?.hazards ?? []).map(tileKey));
    this.passageMap = new Map(
      (plan?.passages ?? []).map((passage) => [
        keyOf(passage.from.col, passage.from.row),
        { col: passage.to.col, row: passage.to.row },
      ]),
    );
    this.doorTiles = (plan?.doors ?? []).map((tile) => ({ ...tile }));
    this.hazardTiles = (plan?.hazards ?? []).map((tile) => ({ ...tile }));
    this.passageTiles = (plan?.passages ?? []).map((passage) => ({ ...passage }));
    this.guardPlans = (plan?.guards ?? []).map((guard) => ({
      route: guard.route.map((tile) => ({ ...tile })),
    }));

    // Chapter III: a shared clock for the electrified floor, levers that cut
    // the power, and the finale's single boss beat.
    this.clock = 0;
    this.switches = (plan?.switches ?? []).map((tile) => ({ ...tile, pressed: false }));
    this.currentTiles = (plan?.currents ?? []).map((tile) => ({ ...tile }));
    this.currentKeys = new Map(
      this.currentTiles.map((tile) => [keyOf(tile.col, tile.row), tile]),
    );
    this.powerCut = false;
    this.bossRoute = (plan?.bossRoute ?? []).map((tile) => ({ ...tile }));

    // Chapter IV: Arctic terrain and weather. The storm shares the stage
    // clock; thin ice keeps its own crack/refreeze timers.
    this.iceTiles = (plan?.ice ?? []).map((tile) => ({ ...tile }));
    this.iceKeys = new Set(this.iceTiles.map(tileKey));
    this.thinIce = (plan?.thinIce ?? []).map((tile) => ({
      ...tile,
      load: 0,
      brokenFor: 0,
    }));
    this.thinIceKeys = new Map(
      this.thinIce.map((tile) => [keyOf(tile.col, tile.row), tile]),
    );
    this.shelterTiles = (plan?.shelters ?? []).map((tile) => ({ ...tile }));
    this.shelterKeys = new Set(this.shelterTiles.map(tileKey));
    this.storm = plan?.storm ? { ...plan.storm } : null;
    this.stormLocked = false;
  }

  get totalSwitches() {
    return this.switches.length;
  }

  get switchesPressed() {
    return this.switches.filter((tile) => tile.pressed).length;
  }

  /** True when every lever is thrown (or the stage has none). */
  get switchReady() {
    return this.totalSwitches === 0 || this.switchesPressed === this.totalSwitches;
  }

  /** Both halves of a laboratory objective: relics placed and power cut. */
  get readyToOpen() {
    return this.complete && this.switchReady;
  }

  tick(dt) {
    if (Number.isFinite(dt) && dt > 0) this.clock += dt;
  }

  /** Step on a lever. The last one cuts the plant's power. */
  pressSwitchAt(col, row) {
    const lever = this.switches.find(
      (tile) => !tile.pressed && tile.col === col && tile.row === row,
    );
    if (!lever) return null;

    lever.pressed = true;
    const cutPower = this.switchReady && !this.powerCut;
    if (cutPower) this.powerCut = true;
    return { tile: lever, cutPower };
  }

  currentAt(col, row) {
    return this.currentKeys.get(keyOf(col, row)) ?? null;
  }

  /** Normalised position in the bank's cycle, 0 = just went live. */
  currentPhase(tile) {
    const raw = (this.clock + (tile.phase ?? 0)) % CURRENT_PERIOD;
    return (raw + CURRENT_PERIOD) % CURRENT_PERIOD;
  }

  isCurrentLive(tile) {
    if (!tile || this.powerCut) return false;
    return this.currentPhase(tile) <= CURRENT_PERIOD * CURRENT_DUTY;
  }

  /** Live current on a tile: it slows the Creature and refuses the dash. */
  currentLiveAt(col, row) {
    return this.isCurrentLive(this.currentAt(col, row));
  }

  /** Dark, but about to fire: the renderer flickers a warning. */
  currentWarningAt(col, row) {
    const tile = this.currentAt(col, row);
    if (!tile || this.powerCut) return false;
    const phase = this.currentPhase(tile);
    const live = CURRENT_PERIOD * CURRENT_DUTY;
    return phase > live && phase >= CURRENT_PERIOD - CURRENT_WARNING;
  }

  /* ---------------------------------------------------------- Arctic ---- */

  iceAt(col, row) {
    return this.iceKeys.has(keyOf(col, row));
  }

  thinIceAt(col, row) {
    return this.thinIceKeys.get(keyOf(col, row)) ?? null;
  }

  /** Water under a broken patch: passable, but it drags the Creature down. */
  brokenThinIceAt(col, row) {
    const tile = this.thinIceAt(col, row);
    return Boolean(tile && tile.brokenFor > 0);
  }

  shelterAt(col, row) {
    return this.shelterKeys.has(keyOf(col, row));
  }

  /** Advance crack/refreeze timers; returns the patches that just gave way. */
  updateThinIce(dt, actorTile) {
    const broken = [];
    if (!Number.isFinite(dt) || dt <= 0) return broken;

    for (const tile of this.thinIce) {
      if (tile.brokenFor > 0) {
        tile.brokenFor = Math.max(0, tile.brokenFor - dt);
        tile.load = 0;
        continue;
      }

      const under =
        actorTile && actorTile.col === tile.col && actorTile.row === tile.row;
      const delta = under ? dt / THIN_ICE_CRACK_TIME : -dt / THIN_ICE_CRACK_TIME;
      tile.load = Math.max(0, Math.min(1, tile.load + delta));
      if (tile.load >= 1) {
        tile.load = 0;
        tile.brokenFor = THIN_ICE_BROKEN_TIME;
        broken.push(tile);
      }
    }
    return broken;
  }

  /** Position in the storm cycle; the stage starts clear. */
  stormPhase() {
    if (!this.storm?.period) return 0;
    return this.clock % this.storm.period;
  }

  stormActive() {
    if (!this.storm) return false;
    if (this.stormLocked) return true;
    const active = this.storm.active ?? 0;
    return this.stormPhase() >= Math.max(0, this.storm.period - active);
  }

  stormWarning() {
    if (!this.storm || this.stormActive()) return false;
    const start = this.storm.period - (this.storm.active ?? 0) - (this.storm.warning ?? 0);
    return this.stormPhase() >= Math.max(0, start);
  }

  /** Seconds until the current storm ends, or until the next one starts. */
  stormRemaining() {
    if (!this.storm) return 0;
    const phase = this.stormPhase();
    if (this.stormLocked) return Infinity;
    if (this.stormActive()) return this.storm.period - phase;
    return Math.max(0, this.storm.period - (this.storm.active ?? 0) - phase);
  }

  get total() {
    return this.totalRelics;
  }

  get collected() {
    return this.relics.filter((relic) => relic.taken).length;
  }

  get remaining() {
    return this.totalRelics - this.collected;
  }

  /** Every relic gathered: doors may open, the rescue may count. */
  get complete() {
    return this.totalRelics === 0 || this.remaining === 0;
  }

  get outstanding() {
    return this.relics.filter((relic) => !relic.taken);
  }

  relicAt(col, row) {
    return (
      this.relics.find(
        (relic) => !relic.taken && relic.col === col && relic.row === row,
      ) ?? null
    );
  }

  takeRelic(col, row) {
    const relic = this.relicAt(col, row);
    if (!relic) return null;
    relic.taken = true;
    return relic;
  }

  hazardAt(col, row) {
    return this.hazardKeys.has(keyOf(col, row));
  }

  doorAt(col, row) {
    return this.doorKeys.has(keyOf(col, row));
  }

  passageAt(col, row) {
    return this.passageMap.get(keyOf(col, row)) ?? null;
  }
}

/**
 * The one line the HUD shows for the current objective. Kept next to the
 * placement code so a stage's wording and its mechanics cannot drift apart.
 */
export function objectiveStatus(stage, objective) {
  if (!objective) {
    return stage?.objective?.copy ?? 'Rejoignez la personne protégée.';
  }

  const config = stage?.objective ?? {};
  const relicLabel = config.relicPlural ?? 'reliques';

  if (objective.kind === 'rescue' || objective.kind === 'crypt') {
    if (!objective.complete) {
      return `Étape 1 · ${relicLabel} : ${objective.collected}/${objective.totalRelics}. Ensuite, la porte du caveau.`;
    }
    if (objective.hasDoors && !objective.doorsOpen) {
      return 'Étape 2 · Franchissez la porte du caveau : elle vient de s’ouvrir.';
    }
    if (objective.kind === 'rescue') {
      return 'Étape 3 · Rejoignez Elizabeth derrière la grille avant que Victor ne vous rattrape.';
    }
    return 'Étape 2 · La porte est ouverte : franchissez le caveau pour sortir.';
  }

  if (objective.kind === 'laboratory') {
    const switchLabel = config.switchPlural ?? 'leviers';
    if (objective.readyToOpen) {
      return 'Étape 2 · La chambre est ouverte — gagnez la sortie avant que Victor ne vous rattrape.';
    }
    return `Étape 1 · ${relicLabel} ${objective.collected}/${objective.totalRelics} · ${switchLabel} ${objective.switchesPressed}/${objective.totalSwitches}.`;
  }

  if (objective.kind === 'arctic') {
    const parts = [`Étape 1 · ${relicLabel} ${objective.collected}/${objective.totalRelics}`];
    if (objective.stormActive()) {
      parts.push('tempête en cours');
    } else if (objective.stormWarning()) {
      parts.push(`tempête dans ${Math.max(1, Math.ceil(objective.stormRemaining()))} s`);
    }
    if (objective.readyToOpen) {
      return 'Étape 2 · La barrière cède — courez vers le navire avant que Victor ne vous rejoigne.';
    }
    return `${parts.join(' · ')}.`;
  }

  if (!objective.complete) {
    return `Étape 1 · ${relicLabel} : ${objective.collected}/${objective.totalRelics}.`;
  }

  return objective.hasDoors
    ? 'Étape 2 · Franchissez la porte avant que Victor ne vous rattrape.'
    : config.copy ?? '';
}

/** The player-facing name of the thing to walk to next. */
const GUIDE_NOUNS = Object.freeze({
  crypt: 'Relique',
  rescue: 'Relique',
  laboratory: 'Fusible',
  arctic: 'Carte',
});

/**
 * The next concrete thing to walk to: a relic, a lever, then the exit door.
 * This is what makes the cemetery and the Arctic readable: the HUD and the
 * direction line always name one tile, not a vague goal.
 */
export function guideTarget(objective, from) {
  if (!objective || !from) return null;
  const candidates = [];

  for (const relic of objective.outstanding ?? []) {
    candidates.push({ tile: relic, label: GUIDE_NOUNS[objective.kind] ?? 'Relique' });
  }

  if (objective.kind === 'laboratory') {
    for (const lever of objective.switches ?? []) {
      if (!lever.pressed) candidates.push({ tile: lever, label: 'Levier' });
    }
  }

  // The exit only becomes the target once it can actually be used.
  if (
    objective.hasDoors &&
    (objective.readyToOpen || (objective.complete && objective.switchReady))
  ) {
    const doorLabel =
      objective.kind === 'arctic'
        ? 'Barrière de glace'
        : objective.kind === 'laboratory'
          ? 'Sortie'
          : 'Porte de sortie du caveau';
    for (const door of objective.doorTiles ?? []) {
      candidates.push({ tile: door, label: doorLabel });
    }
  }

  if (!candidates.length) return null;

  let best = null;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const distance = Math.max(
      Math.abs(candidate.tile.col - from.col),
      Math.abs(candidate.tile.row - from.row),
    );
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }

  return best ? { ...best, distance: bestDistance } : null;
}

/** Plain-language direction and distance between two tiles. */
export function bearingLabel(from, to) {
  if (!from || !to) return '';
  const dx = to.col - from.col;
  const dy = to.row - from.row;
  const distance = Math.max(Math.abs(dx), Math.abs(dy));
  const parts = [];
  if (dy < 0) parts.push('au nord');
  else if (dy > 0) parts.push('au sud');
  if (dx > 0) parts.push('à l’est');
  else if (dx < 0) parts.push('à l’ouest');
  const where = parts.join(' ') || 'sur place';
  return `${where}, à ${distance} case${distance > 1 ? 's' : ''}`;
}
