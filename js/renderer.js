import { Camera } from './camera.js';
import { FINISH_TIMING, VICTOR_POWERS } from './config.js';
import { TILE, isWalkableTile } from './maze.js';
import {
  drawAbomination,
  drawCreature,
  drawElizabeth,
  drawExperiment,
  drawGuard,
  drawHenry,
  drawVictor,
  drawWilliam,
} from './sprites.js';

const TAU = Math.PI * 2;
const PROTECTED_SPRITES = Object.freeze({
  elizabeth: drawElizabeth,
  henry: drawHenry,
  william: drawWilliam,
});

/** Wall-mounted gas lamps are picked from wall tiles that face a street. */
const LAMP_COUNT = 8;

function noise(a, b, salt = 0) {
  let value = (a * 374761393 + b * 668265263 + salt * 2147483647) >>> 0;
  value = ((value ^ (value >>> 13)) * 1274126177) >>> 0;
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}

/**
 * Lamps sit on walls that face a street. A farthest-point spread over those
 * walls gives each generated village its own well-spaced light pattern.
 */
function collectLampCells(maze) {
  const { tiles, columns, rows } = maze;
  const candidates = [];

  for (let row = 1; row < rows - 1; row += 1) {
    for (let col = 1; col < columns - 1; col += 1) {
      if (tiles[row][col] !== TILE.WALL) continue;
      const facesStreet =
        tiles[row - 1][col] !== TILE.WALL ||
        tiles[row + 1][col] !== TILE.WALL ||
        tiles[row][col - 1] !== TILE.WALL ||
        tiles[row][col + 1] !== TILE.WALL;
      if (facesStreet) candidates.push({ col, row });
    }
  }

  if (!candidates.length) return [];

  const chosen = [candidates[Math.floor(candidates.length * 0.37)]];
  const wanted = Math.min(LAMP_COUNT, candidates.length);

  while (chosen.length < wanted) {
    let best = null;
    let bestDistance = -1;

    for (const cell of candidates) {
      if (chosen.some((lamp) => lamp.col === cell.col && lamp.row === cell.row)) continue;
      const distance = Math.min(
        ...chosen.map(
          (lamp) => Math.abs(lamp.col - cell.col) + Math.abs(lamp.row - cell.row),
        ),
      );
      if (distance > bestDistance) {
        bestDistance = distance;
        best = cell;
      }
    }

    if (!best) break;
    chosen.push(best);
  }

  return chosen.map((cell) =>
    Object.freeze({ ...cell, phase: noise(cell.col, cell.row, 9) * TAU }),
  );
}

/**
 * Canvas renderer: moonlit stone maze, cobbled streets, gaslight, pixel actors
 * and short-lived hit effects. It never mutates actors or game state.
 */
export class StageRenderer {
  constructor(canvas, { maze } = {}) {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('StageRenderer: canvas required.');
    if (!maze) throw new Error('StageRenderer: maze required.');

    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.maze = maze;
    this.screen = 'menu';
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.camera = new Camera();
    // Measured insets for the HUD and the touch cluster (see setStageInsets).
    this.hudInset = 0;
    this.touchInset = 0;
    this.touchInsetLeft = 0;
    this.touchInsetRight = 0;
    this.sideLayout = false;
    this.player = null;
    this.creature = null;
    this.story = null;
    this.theme = 'village';
    this.objective = null;
    this.guards = [];
    this.storySealed = false;
    this.playerFacing = 'down';
    this.creatureFacing = 'down';
    this.elizabethFacing = 'down';
    // Cosmetic-only values; never read by movement, damage or AI code.
    this.cosmetics = {
      creatureFilter: '',
      dashColor: 'rgba(214, 179, 106, 0.8)',
    };
    this.backdrop = null;
    this.moonGlow = null;
    this.bolts = null;
    this.floorLayer = null;
    this.wallLayer = null;
    this.effects = [];
    this.finisher = null;
    this.flash = 0;
    this.damage = 0;
    this.arcs = [];
    this.arcClock = 2.2;
    this.time = 0;
    this.animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.wallCells = [];
    maze.tiles.forEach((row, r) => {
      row.forEach((tile, c) => {
        if (tile === TILE.WALL) this.wallCells.push({ c, r });
      });
    });
    this.lampCells = collectLampCells(this.maze);
    // A wall break mid-dash must not rebuild the two baked layers inside the
    // simulation step: it is marked dirty and rebuilt once, before the next
    // frame is drawn.
    this.mazeDirty = false;

    this.particles = Array.from({ length: 46 }, () => ({
      x: Math.random(),
      y: Math.random(),
      radius: 0.5 + Math.random() * 1.8,
      speed: 0.008 + Math.random() * 0.02,
      sway: 8 + Math.random() * 20,
      phase: Math.random() * TAU,
    }));

    this.onResize = () => this.resize();
    window.addEventListener('resize', this.onResize);
    this.resize();
  }

  /**
   * Closing beat: the camera pushes in on the victim, the impact flashes and
   * the board cuts to black while the result card fades in over it.
   */
  finishStart(x, y) {
    this.finisher = { x, y, t: 0, sparked: false };
    this.flash = Math.max(this.flash, 0.24);
  }

  /** The game owns the timeline; the renderer only reads it. */
  finishUpdate(t) {
    const finisher = this.finisher;
    if (!finisher) return;
    finisher.t = t;

    if (!finisher.sparked && t >= FINISH_TIMING.impact) {
      finisher.sparked = true;
      // A short, stylised blade cut: the board keeps its pixel language, but
      // the finishing beat reads as a clean slice rather than a generic burst.
      this.catchEffect(finisher.x, finisher.y, { final: true, slice: true });
      this.flash = Math.max(this.flash, 0.7);
    }
  }

  finishEnd() {
    this.finisher = null;
    this.flash = 0;
    this.damage = 0;
  }

  setScreen(screen) {
    if (screen !== 'menu' && screen !== 'stage') return;
    if (this.screen === screen) return;
    this.screen = screen;
    // The menu shows the village backdrop; a cemetery theme is set again by
    // the game as soon as the next stage is built.
    if (screen === 'menu') this.theme = 'village';
    this.computeCamera();
    this.buildFloorLayer();
    this.buildWallLayer();
  }

  /** 'village', 'cemetery', 'laboratory' or 'arctic'. Rebuilds the layers. */
  setTheme(theme) {
    const next =
      theme === 'cemetery'
        ? 'cemetery'
        : theme === 'laboratory'
          ? 'laboratory'
          : theme === 'arctic'
            ? 'arctic'
            : 'village';
    if (next === this.theme) return;
    this.theme = next;
    this.buildBackdrop();
    this.buildFloorLayer();
    this.buildWallLayer();
  }

  /** Chapter II objective markers: relics, doors, mist and crypt mouths. */
  setObjective(objective) {
    this.objective = objective ?? null;
  }

  setStorySealed(sealed) {
    this.storySealed = Boolean(sealed);
  }

  /** Patrol enemies for the current stage; the renderer only reads them. */
  setGuards(guards) {
    this.guards = Array.isArray(guards) ? guards : [];
  }

  /** Rebuild terrain after a dash breaks a wall. */
  refreshMaze() {
    this.mazeDirty = false;
    this.bolts = null;
    this.wallCells = [];
    this.maze.tiles.forEach((row, r) => {
      row.forEach((tile, c) => {
        if (tile === TILE.WALL) this.wallCells.push({ c, r });
      });
    });
    this.lampCells = collectLampCells(this.maze);
    this.buildFloorLayer();
    this.buildWallLayer();
  }

  /**
   * Terrain changed during the simulation. The baked floor and wall layers are
   * rebuilt once before the next frame instead of synchronously inside the
   * step, so a dash that breaks several walls never stalls the game loop.
   */
  invalidateMaze() {
    this.mazeDirty = true;
  }

  setPlayer(player) {
    this.player = player;
  }

  setCreature(creature) {
    this.creature = creature;
  }

  setStory(story) {
    this.story = story;
  }

  /** Visual burst at a collision point, in tile units. */
  catchEffect(x, y, { final = false, slice = false } = {}) {
    const count = final ? 26 : 12;
    const sparks = Array.from({ length: count }, (_, index) => {
      const angle = (index / count) * TAU + Math.random() * 0.5;
      const speed = 1.1 + Math.random() * (final ? 3.4 : 2.3);
      return {
        x: 0,
        y: 0,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.3,
        size: 1 + Math.floor(Math.random() * 3),
      };
    });

    this.effects.push({
      x,
      y,
      life: 0,
      ttl: slice ? 1.15 : final ? 0.75 : 0.45,
      final,
      slice,
      kind: 'catch',
      sparks,
    });
    this.flash = Math.max(this.flash, final ? 0.6 : 0.2);
  }

  /** Two cyan bursts when Victor's Éclair power blinks him across the village. */
  blinkEffect(from, to) {
    const sparks = () =>
      Array.from({ length: 14 }, (_, index) => {
        const angle = (index / 14) * TAU + Math.random() * 0.4;
        const speed = 0.8 + Math.random() * 2.2;
        return {
          x: 0,
          y: 0,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.2,
          size: 1 + Math.floor(Math.random() * 3),
        };
      });

    this.effects.push({ x: from.x, y: from.y, life: 0, ttl: 0.42, kind: 'blink', sparks: sparks() });
    this.effects.push({ x: to.x, y: to.y, life: 0, ttl: 0.42, kind: 'blink', sparks: sparks() });
    this.flash = Math.max(this.flash, 0.18);
  }

  /** Cold red pulse the moment Victor locks onto the Creature's tile. */
  detectEffect(x, y) {
    this.effects.push({ x, y, life: 0, ttl: 0.55, kind: 'detect', sparks: [] });
    this.flash = Math.max(this.flash, 0.1);
  }

  /** Warm shout ring where a sentinel raises the alarm. */
  guardAlertEffect(x, y) {
    this.effects.push({ x, y, life: 0, ttl: 0.6, kind: 'guard', sparks: [] });
    this.flash = Math.max(this.flash, 0.12);
  }

  /** Green ring on the console when a laboratory lever is thrown. */
  switchEffect(tile) {
    this.effects.push({
      x: tile.col + 0.5,
      y: tile.row + 0.5,
      life: 0,
      ttl: 0.5,
      kind: 'switch',
      sparks: [],
    });
    this.flash = Math.max(this.flash, 0.1);
  }

  /** The plant goes dark: one cold pulse from the Creature's tile. */
  powerEffect() {
    const x = this.creature?.x ?? this.maze.columns / 2;
    const y = this.creature?.y ?? this.maze.rows / 2;
    this.effects.push({ x, y, life: 0, ttl: 0.9, kind: 'power', sparks: [] });
    this.flash = Math.max(this.flash, 0.26);
  }

  /** A red burst when the Abomination leaves its tank. */
  bossWakeEffect(x, y) {
    const sparks = Array.from({ length: 18 }, (_, index) => {
      const angle = (index / 18) * TAU + Math.random() * 0.4;
      const speed = 0.8 + Math.random() * 2.2;
      return {
        x: 0,
        y: 0,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.4,
        size: 1 + Math.floor(Math.random() * 3),
      };
    });
    this.effects.push({ x, y, life: 0, ttl: 0.85, kind: 'wake', sparks });
    this.flash = Math.max(this.flash, 0.34);
  }

  /** Ring under the Creature as its Ruée starts. */
  dashEffect(x, y) {
    this.effects.push({
      x,
      y,
      life: 0,
      ttl: 0.36,
      kind: 'dash',
      sparks: [],
      color: this.cosmetics.dashColor,
    });
  }

  /** Apply the equipped cosmetic slots. Purely visual. */
  setCosmetics({ creatureFilter = '', dashColor = 'rgba(214, 179, 106, 0.8)' } = {}) {
    this.cosmetics = {
      creatureFilter: typeof creatureFilter === 'string' ? creatureFilter : '',
      dashColor: typeof dashColor === 'string' ? dashColor : 'rgba(214, 179, 106, 0.8)',
    };
  }

  /** Gold burst where a relic was taken. */
  relicEffect(tile) {
    const sparks = Array.from({ length: 12 }, (_, index) => {
      const angle = (index / 12) * TAU + Math.random() * 0.4;
      const speed = 0.6 + Math.random() * 1.6;
      return {
        x: 0,
        y: 0,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.6,
        size: 1 + Math.floor(Math.random() * 2),
      };
    });
    this.effects.push({
      x: tile.col + 0.5,
      y: tile.row + 0.5,
      life: 0,
      ttl: 0.55,
      kind: 'relic',
      sparks,
    });
    this.flash = Math.max(this.flash, 0.12);
  }

  /** Cold rings along the crypt door as its bars sink into the ground. */
  gateEffect(tiles = []) {
    for (const tile of tiles) {
      this.effects.push({
        x: tile.col + 0.5,
        y: tile.row + 0.5,
        life: 0,
        ttl: 0.7,
        kind: 'gate',
        sparks: [],
      });
    }
    this.flash = Math.max(this.flash, 0.22);
  }

  /** Violet collapse at both ends of a crypt passage. */
  cryptEffect(from, to) {
    this.effects.push({
      x: from.col + 0.5,
      y: from.row + 0.5,
      life: 0,
      ttl: 0.5,
      kind: 'crypt',
      sparks: [],
    });
    this.effects.push({
      x: to.col + 0.5,
      y: to.row + 0.5,
      life: 0,
      ttl: 0.5,
      kind: 'crypt',
      sparks: [],
    });
    this.flash = Math.max(this.flash, 0.16);
  }

  /** Stone chips and a brief flash when a dash breaks a wall. */
  wallBreakEffect(col, row) {
    const count = 20;
    const sparks = Array.from({ length: count }, (_, index) => {
      const angle = (index / count) * TAU + Math.random() * 0.4;
      const speed = 0.9 + Math.random() * 2.2;
      return {
        x: 0,
        y: 0,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.4,
        size: 1 + Math.floor(Math.random() * 3),
      };
    });

    this.effects.push({
      x: col + 0.5,
      y: row + 0.5,
      life: 0,
      ttl: 0.62,
      kind: 'stone',
      sparks,
    });
    this.flash = Math.max(this.flash, 0.2);
  }

  /** Red edge flare and a brief screen shudder cue for a lost life. */
  lifeLost() {
    this.damage = Math.max(this.damage, 0.55);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, Math.round(rect.width || window.innerWidth));
    this.height = Math.max(1, Math.round(rect.height || window.innerHeight));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.imageSmoothingEnabled = false;

    this.buildBackdrop();
    this.computeCamera();
    this.buildFloorLayer();
    this.buildWallLayer();
  }

  /**
   * Insets measured from the real page chrome. Portrait keeps the touch
   * cluster below the board; landscape puts it in the side margins instead,
   * so the board can use the full height.
   */
  setStageInsets({ top = null, bottom = null, left = null, right = null, side = null } = {}) {
    if (Number.isFinite(top)) this.hudInset = top;
    if (Number.isFinite(bottom)) this.touchInset = bottom;
    if (Number.isFinite(left)) this.touchInsetLeft = left;
    if (Number.isFinite(right)) this.touchInsetRight = right;
    if (typeof side === 'boolean') this.sideLayout = side;
    this.computeCamera();
  }

  /** Keep the board clear of the HUD and the touch controls. */
  computeCamera() {
    const stage = this.screen === 'stage';
    // The board keeps the framing it shipped with. The measured HUD edge may
    // push it down, but never past the old fixed inset by more than a hair:
    // letting a tall HUD reserve whatever it liked is what made the map look
    // so much smaller than before. 84px below is the original command-bar
    // allowance; touch controls still get their real height.
    const insets = stage
      ? {
          top: Math.max(
            Math.min(132, Math.round(this.height * 0.18)),
            Math.min(this.hudInset + 12, 140),
          ),
          right: Math.max(20, this.touchInsetRight + 12),
          // In side layout the controls sit in the margins, so the board may
          // use the full height instead of reserving room below it.
          bottom: Math.max(
            this.sideLayout ? 12 : Math.min(84, Math.round(this.height * 0.12)),
            this.touchInset + 12,
          ),
          left: Math.max(20, this.touchInsetLeft + 12),
        }
      : { top: 0, right: 0, bottom: 0, left: 0 };

    this.camera.fit({
      viewportWidth: this.width,
      viewportHeight: this.height,
      columns: this.maze.columns,
      rows: this.maze.rows,
      maxCell: 44,
      insets,
    });
    this.bolts = null;
  }

  buildBackdrop() {
    const gradient = this.ctx.createRadialGradient(
      this.width * 0.48,
      this.height * 0.3,
      0,
      this.width * 0.5,
      this.height * 0.52,
      Math.max(this.width, this.height) * 0.82,
    );
    const cemetery = this.theme === 'cemetery';
    const laboratory = this.theme === 'laboratory';
    const arctic = this.theme === 'arctic';
    gradient.addColorStop(
      0,
      arctic
        ? '#1b2c34'
        : laboratory
          ? '#0a1512'
          : cemetery
            ? '#0b171c'
            : '#0b1519',
    );
    gradient.addColorStop(
      0.5,
      arctic
        ? '#0a1419'
        : laboratory
          ? '#040b09'
          : cemetery
            ? '#050b0d'
            : '#060b0e',
    );
    gradient.addColorStop(1, '#020304');
    this.backdrop = gradient;

    // One gradient per resize instead of one per frame: this fills the whole
    // canvas every frame and was pure allocation churn.
    const moonRadius = Math.max(this.width, this.height) * 0.42;
    const moon = this.ctx.createRadialGradient(
      this.width * 0.78,
      this.height * 0.08,
      0,
      this.width * 0.78,
      this.height * 0.08,
      moonRadius,
    );
    moon.addColorStop(0, 'rgba(190, 208, 207, 0.07)');
    moon.addColorStop(1, 'rgba(190, 208, 207, 0)');
    this.moonGlow = moon;
  }

  buildFloorLayer() {
    const { columns, rows, tiles } = this.maze;
    const cell = this.camera.cell;
    this.floorLayer = null;
    if (!cell) return;

    const canvas = document.createElement('canvas');
    canvas.width = columns * cell;
    canvas.height = rows * cell;
    const ctx = canvas.getContext('2d');
    // The cemetery floor is packed earth and half-buried slabs: greyer and
    // greener than the village cobbles, so the two chapters read apart fast.
    const cemetery = this.theme === 'cemetery';
    const laboratory = this.theme === 'laboratory';
    const arctic = this.theme === 'arctic';
    const stones = arctic
      ? ['#a7bcc2', '#bccfd3', '#ccdcdd', '#ddebeb', '#8fa6ad']
      : laboratory
        ? ['#2b413d', '#354d47', '#405a53', '#4b6860', '#22322f']
        : cemetery
          ? ['#39443d', '#454f46', '#505b4f', '#5b6555', '#2e3731']
          : ['#3c5157', '#475d63', '#526d72', '#5f7c81', '#314247'];
    const divisions = cell >= 30 ? 3 : 2;
    const step = cell / divisions;

    tiles.forEach((row, r) => {
      row.forEach((tile, c) => {
        if (tile === TILE.WALL) return;
        const x = c * cell;
        const y = r * cell;
        ctx.fillStyle = arctic
          ? '#4a6169'
          : laboratory
            ? '#0e1a17'
            : cemetery
              ? '#111b18'
              : '#16262b';
        ctx.fillRect(x, y, cell, cell);

        for (let sy = 0; sy < divisions; sy += 1) {
          for (let sx = 0; sx < divisions; sx += 1) {
            const pick = noise(c * 17 + sx, r * 19 + sy, 5);
            const sx0 = x + Math.floor(sx * step) + 1;
            const sy0 = y + Math.floor(sy * step) + 1;
            const sw = Math.max(1, Math.ceil(step) - 2);
            const sh = Math.max(1, Math.ceil(step) - 2);
            ctx.fillStyle = stones[Math.floor(pick * stones.length)];
            ctx.fillRect(sx0, sy0, sw, sh);
            ctx.fillStyle = arctic
              ? 'rgba(255, 255, 255, 0.22)'
              : 'rgba(221, 234, 226, 0.1)';
            ctx.fillRect(sx0, sy0, sw, 1);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
            ctx.fillRect(sx0, sy0 + sh - 1, sw, 1);
          }
        }

        if (noise(c, r, 11) > 0.88) {
          ctx.fillStyle = 'rgba(109, 132, 90, 0.18)';
          ctx.fillRect(
            x + Math.floor(cell * 0.2),
            y + Math.floor(cell * 0.72),
            Math.max(2, Math.floor(cell * 0.24)),
            1,
          );
        }

        // Cemetery ground: moss between the slabs and a broken flagstone.
        if (cemetery && noise(c, r, 23) > 0.62) {
          const moss = ctx.createRadialGradient(
            x + cell * 0.62,
            y + cell * 0.68,
            0,
            x + cell * 0.62,
            y + cell * 0.68,
            cell * 0.45,
          );
          moss.addColorStop(0, 'rgba(86, 112, 78, 0.24)');
          moss.addColorStop(1, 'rgba(86, 112, 78, 0)');
          ctx.fillStyle = moss;
          ctx.fillRect(x, y, cell, cell);
        }
        // Laboratory deck: rivets on the plate corners and a hazard stripe
        // along a few tiles, kept faint so it never reads as a wall.
        if (laboratory) {
          ctx.fillStyle = 'rgba(189, 209, 199, 0.16)';
          for (const [rx, ry] of [
            [0.16, 0.16],
            [0.84, 0.16],
            [0.16, 0.84],
            [0.84, 0.84],
          ]) {
            ctx.fillRect(
              x + Math.floor(cell * rx),
              y + Math.floor(cell * ry),
              Math.max(1, Math.floor(cell * 0.06)),
              Math.max(1, Math.floor(cell * 0.06)),
            );
          }
          if (noise(c, r, 17) > 0.9) {
            ctx.save();
            ctx.fillStyle = 'rgba(196, 158, 58, 0.13)';
            ctx.fillRect(x + 2, y + cell * 0.74, cell - 4, Math.max(2, cell * 0.1));
            ctx.fillStyle = 'rgba(18, 20, 16, 0.4)';
            for (let sx = 3; sx < cell - 3; sx += 6) {
              ctx.fillRect(x + sx, y + cell * 0.74, 3, Math.max(2, cell * 0.1));
            }
            ctx.restore();
          }
        }

        // Arctic paths: wind-packed snow, a pale drift line and a little
        // sparkle, kept faint so the ice overlays stay the loudest signal.
        if (arctic) {
          if (noise(c, r, 19) > 0.46) {
            ctx.strokeStyle = 'rgba(241, 249, 250, 0.34)';
            ctx.lineWidth = Math.max(1, cell * 0.035);
            ctx.beginPath();
            ctx.moveTo(x + cell * 0.12, y + cell * 0.72);
            ctx.quadraticCurveTo(
              x + cell * 0.48,
              y + cell * 0.58,
              x + cell * 0.9,
              y + cell * 0.76,
            );
            ctx.stroke();
          }
          if (noise(c, r, 37) > 0.82) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
            ctx.fillRect(
              x + Math.floor(cell * 0.28),
              y + Math.floor(cell * 0.3),
              Math.max(1, cell * 0.04),
              Math.max(1, cell * 0.04),
            );
          }
        }

        if (cemetery && noise(c, r, 31) > 0.78) {
          ctx.strokeStyle = 'rgba(8, 12, 12, 0.55)';
          ctx.lineWidth = Math.max(1, Math.round(cell * 0.04));
          ctx.beginPath();
          ctx.moveTo(x + cell * 0.18, y + cell * 0.22);
          ctx.lineTo(x + cell * 0.44, y + cell * 0.48);
          ctx.lineTo(x + cell * 0.6, y + cell * 0.42);
          ctx.lineTo(x + cell * 0.82, y + cell * 0.74);
          ctx.stroke();
        }
      });
    });

    this.floorLayer = canvas;
  }

  buildWallLayer() {
    const { columns, rows, tiles } = this.maze;
    const cell = this.camera.cell;
    this.wallLayer = null;
    if (!cell) return;

    const pad = Math.ceil(cell * 0.8);
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(columns * cell + pad * 2);
    canvas.height = Math.ceil(rows * cell + pad * 2);
    const ctx = canvas.getContext('2d');
    ctx.translate(pad, pad);
    ctx.imageSmoothingEnabled = false;

    const isWall = (c, r) =>
      c >= 0 && r >= 0 && c < columns && r < rows && tiles[r][c] === TILE.WALL;

    const brickW = Math.max(6, Math.floor(cell * 0.55));
    const brickH = Math.max(5, Math.floor(cell * 0.3));
    const cemetery = this.theme === 'cemetery';
    const laboratory = this.theme === 'laboratory';
    const arctic = this.theme === 'arctic';

    tiles.forEach((row, r) => {
      row.forEach((tile, c) => {
        if (tile !== TILE.WALL) return;

        const x = c * cell;
        const y = r * cell;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, cell, cell);
        ctx.clip();

        ctx.fillStyle = '#080d10';
        ctx.fillRect(x, y, cell, cell);

        for (let by = 0; by < cell; by += brickH) {
          const offset = (Math.floor(by / brickH) % 2) * Math.floor(brickW / 2);
          for (let bx = -brickW; bx < cell + brickW; bx += brickW) {
            const bx2 = x + bx + offset;
            const by2 = y + by;
            const pick = noise(c * 13 + Math.floor(bx / brickW), r * 17 + Math.floor(by / brickH), 7);
            const base = arctic
              ? pick > 0.68
                ? '#61767d'
                : pick > 0.34
                  ? '#4c616a'
                  : '#3b4e56'
              : pick > 0.68
                ? '#2b373d'
                : pick > 0.34
                  ? '#202b30'
                  : '#192328';
            const width = Math.max(3, brickW - 2);
            const height = Math.max(3, brickH - 2);

            ctx.fillStyle = base;
            ctx.fillRect(bx2 + 1, by2 + 1, width, height);
            ctx.fillStyle = 'rgba(140, 168, 175, 0.13)';
            ctx.fillRect(bx2 + 1, by2 + 1, width, 1);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
            ctx.fillRect(bx2 + 1, by2 + height, width, 1);

            if (pick > 0.9) {
              ctx.fillStyle = 'rgba(5, 8, 9, 0.65)';
              ctx.fillRect(bx2 + Math.floor(width * 0.6), by2 + 2, 1, Math.max(2, height - 3));
            } else if (pick < 0.1) {
              ctx.fillStyle = 'rgba(91, 113, 77, 0.28)';
              ctx.fillRect(bx2 + 2, by2 + Math.max(2, height - 3), Math.max(2, width - 5), 2);
            }
          }
        }

        if (arctic) {
          // Snow sits on every wall top and spills over the street edge.
          if (!isWall(c, r - 1)) {
            ctx.fillStyle = 'rgba(236, 246, 248, 0.78)';
            ctx.fillRect(x, y, cell, Math.max(2, Math.floor(cell * 0.13)));
            ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
            ctx.beginPath();
            ctx.ellipse(
              x + cell * 0.35,
              y + cell * 0.1,
              cell * 0.26,
              cell * 0.1,
              0,
              0,
              TAU,
            );
            ctx.fill();
          }
          if (!isWall(c, r + 1)) {
            ctx.strokeStyle = 'rgba(218, 238, 242, 0.55)';
            ctx.lineWidth = Math.max(1, cell * 0.035);
            for (let icicle = 1; icicle <= 3; icicle += 1) {
              const ix = x + cell * (icicle / 4);
              ctx.beginPath();
              ctx.moveTo(ix, y + cell * 0.96);
              ctx.lineTo(ix + cell * 0.03, y + cell * (1.08 + (icicle % 2) * 0.08));
              ctx.stroke();
            }
          }
        }

        if (!isWall(c, r - 1)) {
          ctx.fillStyle = arctic
            ? 'rgba(241, 250, 251, 0.6)'
            : 'rgba(190, 211, 207, 0.46)';
          ctx.fillRect(x, y, cell, Math.max(2, Math.floor(cell * 0.07)));
          ctx.fillStyle = 'rgba(190, 211, 207, 0.16)';
          ctx.fillRect(x, y + 2, cell, Math.max(1, Math.floor(cell * 0.06)));
        }
        if (!isWall(c, r + 1)) {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
          ctx.fillRect(
            x,
            y + cell - Math.max(2, Math.floor(cell * 0.1)),
            cell,
            Math.max(2, Math.floor(cell * 0.1)),
          );
        }
        if (!isWall(c - 1, r)) {
          ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
          ctx.fillRect(x, y, Math.max(1, Math.floor(cell * 0.05)), cell);
        }
        if (!isWall(c + 1, r)) {
          ctx.fillStyle = 'rgba(170, 192, 193, 0.2)';
          ctx.fillRect(x + cell - Math.max(1, Math.floor(cell * 0.04)), y, 1, cell);
        }

        if (
          !isWall(c - 1, r) ||
          !isWall(c + 1, r) ||
          !isWall(c, r - 1) ||
          !isWall(c, r + 1)
        ) {
          ctx.strokeStyle = 'rgba(181, 202, 199, 0.24)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
        }

        if (cemetery) this.drawCemeteryMonument(ctx, { c, r, x, y, cell, isWall });
        if (laboratory) {
          this.drawLaboratoryFixture(ctx, { c, r, x, y, cell, isWall });
        }
        if (arctic) {
          this.drawArcticFixture(ctx, { c, r, x, y, cell, isWall });
        }

        ctx.restore();
      });
    });

    this.wallLayer = { canvas, pad };
  }

  /**
   * Baked cemetery props, drawn inside the wall cell's clip: gravestones,
   * crosses, dead trees and short iron fences. They only appear on walls that
   * touch a street, so decoration never hides where the Creature can walk.
   */
  drawCemeteryMonument(ctx, { c, r, x, y, cell, isWall }) {
    const facesStreet =
      !isWall(c - 1, r) || !isWall(c + 1, r) || !isWall(c, r - 1) || !isWall(c, r + 1);
    if (!facesStreet) return;

    const pick = noise(c * 29 + 7, r * 23 + 3, 41);
    const stone = '#3d4643';
    const edge = 'rgba(206, 220, 210, 0.22)';
    const baseY = y + cell * 0.9;
    ctx.save();
    ctx.globalAlpha = 0.92;

    if (pick > 0.86) {
      // Dead tree: a leaning trunk with two bare forks.
      ctx.strokeStyle = 'rgba(9, 13, 13, 0.9)';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.5, cell * 0.09);
      ctx.beginPath();
      ctx.moveTo(x + cell * 0.58, baseY);
      ctx.quadraticCurveTo(x + cell * 0.52, y + cell * 0.5, x + cell * 0.42, y + cell * 0.18);
      ctx.stroke();
      ctx.lineWidth = Math.max(1, cell * 0.05);
      ctx.beginPath();
      ctx.moveTo(x + cell * 0.47, y + cell * 0.52);
      ctx.lineTo(x + cell * 0.2, y + cell * 0.34);
      ctx.moveTo(x + cell * 0.44, y + cell * 0.4);
      ctx.lineTo(x + cell * 0.7, y + cell * 0.22);
      ctx.stroke();
    } else if (pick > 0.66) {
      // Cross on a plinth.
      const cx = x + cell * 0.5;
      const top = y + cell * 0.22;
      const arm = y + cell * 0.4;
      ctx.fillStyle = stone;
      ctx.fillRect(cx - cell * 0.06, top, cell * 0.12, cell * 0.52);
      ctx.fillRect(cx - cell * 0.19, arm, cell * 0.38, cell * 0.1);
      ctx.fillStyle = edge;
      ctx.fillRect(cx - cell * 0.06, top, Math.max(1, cell * 0.03), cell * 0.5);
      ctx.fillStyle = 'rgba(10, 14, 14, 0.5)';
      ctx.fillRect(cx - cell * 0.24, baseY - cell * 0.06, cell * 0.48, cell * 0.06);
    } else if (pick > 0.34) {
      // Rounded gravestone.
      const w = cell * 0.48;
      const h = cell * 0.46;
      const gx = x + (cell - w) / 2;
      const gy = baseY - h;
      ctx.fillStyle = stone;
      ctx.beginPath();
      ctx.moveTo(gx, baseY);
      ctx.lineTo(gx, gy + w / 2);
      ctx.arc(gx + w / 2, gy + w / 2, w / 2, Math.PI, 0);
      ctx.lineTo(gx + w, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = edge;
      ctx.fillRect(gx + 1, gy + h * 0.62, Math.max(1, w - 2), 1);
      ctx.fillStyle = 'rgba(9, 13, 13, 0.55)';
      ctx.fillRect(gx - 1, baseY - 1, w + 2, Math.max(1, cell * 0.05));
      ctx.strokeStyle = 'rgba(160, 180, 168, 0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx + w * 0.5, gy + h * 0.72);
      ctx.lineTo(gx + w * 0.5, gy + h * 0.86);
      ctx.stroke();
    } else if (pick > 0.16) {
      // A short iron fence: the cemetery's other wall.
      const railY = baseY - cell * 0.2;
      ctx.strokeStyle = 'rgba(16, 22, 23, 0.9)';
      ctx.lineWidth = Math.max(1, cell * 0.035);
      ctx.beginPath();
      for (let i = 0; i < 4; i += 1) {
        const bx = x + cell * (0.18 + i * 0.22);
        ctx.moveTo(bx, baseY);
        ctx.lineTo(bx, railY - cell * 0.16);
      }
      ctx.moveTo(x + cell * 0.12, railY);
      ctx.lineTo(x + cell * 0.9, railY);
      ctx.stroke();
    }

    ctx.restore();
  }

  /** Mist, relics, crypt mouths and the sealed doors, all under the actors. */
  drawObjective() {
    const objective = this.objective;
    if (!objective) return;
    const { ctx } = this;
    const cell = this.camera.cell;
    const pulse = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 3) : 0.7;
    const laboratory = this.theme === 'laboratory';
    const arctic = this.theme === 'arctic';

    // Chapter III machinery: electrified floor banks and their wall levers.
    if (laboratory) {
      for (const tile of objective.currentTiles ?? []) this.drawCurrentFloor(tile);
      for (const tile of objective.switches ?? []) this.drawLabSwitch(tile);
    }

    // Chapter IV terrain: lake ice, cracked thin ice and the rare shelter.
    if (arctic) {
      for (const tile of objective.iceTiles ?? []) this.drawArcticIce(tile);
      for (const tile of objective.thinIce ?? []) this.drawArcticThinIce(tile);
      for (const tile of objective.shelterTiles ?? []) this.drawArcticShelter(tile);
    }

    // Consecrated mist: a sickly green patch, deliberately low-contrast so it
    // is a warning rather than a hole in the floor.
    for (const tile of objective.hazardTiles ?? []) {
      const point = this.camera.toScreen(tile.col + 0.5, tile.row + 0.5);
      const radius = cell * 0.66;
      const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius);
      glow.addColorStop(0, `rgba(164, 214, 150, ${0.3 + pulse * 0.14})`);
      glow.addColorStop(1, 'rgba(164, 214, 150, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = `rgba(196, 224, 182, ${0.2 + pulse * 0.14})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(point.x, point.y, cell * 0.3, Math.PI * 0.15, Math.PI * 1.05);
      ctx.stroke();
    }

    for (const passage of objective.passageTiles ?? []) {
      if (laboratory) {
        this.drawVent(passage.from, 'in');
        this.drawVent(passage.to, 'out');
      } else if (arctic) {
        this.drawArcticCrevasse(passage.from, 'in');
        this.drawArcticCrevasse(passage.to, 'out');
      } else {
        this.drawCryptArch(passage.from, 'in');
        this.drawCryptArch(passage.to, 'out');
      }
    }

    for (const relic of objective.outstanding ?? []) {
      if (laboratory) {
        this.drawLabRelic(relic, pulse);
        continue;
      }
      if (arctic) {
        this.drawArcticRelic(relic, pulse);
        continue;
      }
      const point = this.camera.toScreen(relic.col + 0.5, relic.row + 0.5);
      const bob = this.animate ? Math.sin(this.time * 3 + relic.col) * cell * 0.05 : 0;
      const y = point.y - cell * 0.12 + bob;
      const size = cell * 0.2;

      const glow = ctx.createRadialGradient(point.x, y, 0, point.x, y, size * 2.9);
      glow.addColorStop(0, `rgba(255, 214, 126, ${0.55 + pulse * 0.25})`);
      glow.addColorStop(1, 'rgba(255, 214, 126, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(point.x, y, size * 2.9, 0, TAU);
      ctx.fill();

      // A dark rim keeps the relic readable on the brighter floor.
      ctx.beginPath();
      ctx.moveTo(point.x, y - size * 1.2);
      ctx.lineTo(point.x + size * 0.92, y);
      ctx.lineTo(point.x, y + size * 1.2);
      ctx.lineTo(point.x - size * 0.92, y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(5, 9, 11, 0.85)';
      ctx.fill();

      ctx.fillStyle = '#ffe6a8';
      ctx.beginPath();
      ctx.moveTo(point.x, y - size);
      ctx.lineTo(point.x + size * 0.72, y);
      ctx.lineTo(point.x, y + size);
      ctx.lineTo(point.x - size * 0.72, y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 250, 226, 0.95)';
      ctx.lineWidth = Math.max(1, cell * 0.04);
      ctx.stroke();
    }

    if (!objective.doorsOpen) {
      for (const door of objective.doorTiles ?? []) {
        if (laboratory) this.drawChamberDoor(door, pulse);
        else if (arctic) this.drawArcticDoor(door, pulse);
        else this.drawCryptDoor(door, pulse);
      }
    }
  }

  /** A locked gate: iron bars sunk into the boundary wall. */
  drawCryptDoor(tile, pulse) {
    const { ctx } = this;
    const cell = this.camera.cell;
    const x = this.camera.x + tile.col * cell;
    const y = this.camera.y + tile.row * cell;

    ctx.save();
    ctx.strokeStyle = 'rgba(20, 26, 27, 0.95)';
    ctx.lineWidth = Math.max(1.5, cell * 0.06);
    ctx.beginPath();
    for (let index = 1; index <= 4; index += 1) {
      const bx = x + cell * (index / 5);
      ctx.moveTo(bx, y + cell * 0.12);
      ctx.lineTo(bx, y + cell * 0.95);
    }
    ctx.stroke();

    ctx.strokeStyle = `rgba(219, 172, 104, ${0.3 + pulse * 0.28})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x + cell / 2, y + cell * 0.52, cell * 0.42, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
  }

  /** A crypt mouth: a black arch with a violet rim (entrance brighter). */
  drawCryptArch(tile, kind = 'out') {
    const { ctx } = this;
    const cell = this.camera.cell;
    const point = this.camera.toScreen(tile.col + 0.5, tile.row + 0.5);
    const beat = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 2.4) : 0.7;
    const bright = kind === 'in' ? 0.42 + beat * 0.22 : 0.2 + beat * 0.12;

    ctx.save();
    ctx.fillStyle = 'rgba(5, 7, 9, 0.6)';
    ctx.beginPath();
    ctx.ellipse(point.x, point.y + cell * 0.05, cell * 0.3, cell * 0.2, 0, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = `rgba(158, 137, 236, ${bright})`;
    ctx.lineWidth = Math.max(1, cell * 0.04);
    ctx.beginPath();
    ctx.arc(point.x, point.y + cell * 0.05, cell * 0.3, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Baked laboratory dressing on walls that face the deck: boiler tanks, pipe
   * runs with valves, chemical shelves and Tesla coils. Like the cemetery
   * props, it is clipped inside the wall cell, so it can never hide a route.
   */
  drawLaboratoryFixture(ctx, { c, r, x, y, cell, isWall }) {
    const facesFloor =
      !isWall(c - 1, r) || !isWall(c + 1, r) || !isWall(c, r - 1) || !isWall(c, r + 1);
    if (!facesFloor) return;

    const pick = noise(c * 31 + 5, r * 19 + 11, 53);
    ctx.save();
    ctx.globalAlpha = 0.95;

    if (pick > 0.79) {
      // Boiler tank with a gauge.
      const w = cell * 0.5;
      const h = cell * 0.56;
      const gx = x + (cell - w) / 2;
      const gy = y + cell * 0.34;
      ctx.fillStyle = '#37433f';
      ctx.fillRect(gx, gy, w, h);
      ctx.fillStyle = 'rgba(202, 222, 210, 0.16)';
      ctx.fillRect(gx, gy, Math.max(1, w * 0.2), h);
      ctx.fillStyle = 'rgba(12, 17, 15, 0.7)';
      ctx.fillRect(gx - 2, gy + h, w + 4, Math.max(2, cell * 0.06));
      ctx.strokeStyle = 'rgba(216, 184, 106, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(gx + w * 0.55, gy + h * 0.3, cell * 0.09, 0, TAU);
      ctx.stroke();
    } else if (pick > 0.57) {
      // Pipe run with a brass valve wheel.
      const py = y + cell * 0.44;
      ctx.strokeStyle = 'rgba(94, 122, 116, 0.85)';
      ctx.lineWidth = Math.max(2, cell * 0.08);
      ctx.beginPath();
      ctx.moveTo(x, py);
      ctx.lineTo(x + cell, py);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(18, 26, 23, 0.8)';
      ctx.lineWidth = 1;
      for (let joint = 0.2; joint < 1; joint += 0.36) {
        ctx.beginPath();
        ctx.moveTo(x + cell * joint, py - cell * 0.08);
        ctx.lineTo(x + cell * joint, py + cell * 0.08);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(200, 162, 84, 0.7)';
      ctx.beginPath();
      ctx.arc(x + cell * 0.52, py, cell * 0.13, 0, TAU);
      ctx.stroke();
    } else if (pick > 0.34) {
      // Chemical shelf: a row of green vials.
      const sy = y + cell * 0.46;
      ctx.fillStyle = 'rgba(18, 25, 22, 0.9)';
      ctx.fillRect(x + cell * 0.1, sy, cell * 0.8, Math.max(2, cell * 0.06));
      ctx.fillRect(x + cell * 0.1, sy + cell * 0.26, cell * 0.8, Math.max(1, cell * 0.04));
      for (let vial = 0; vial < 3; vial += 1) {
        const vx = x + cell * (0.18 + vial * 0.24);
        ctx.fillStyle = 'rgba(126, 196, 138, 0.5)';
        ctx.fillRect(vx, sy - cell * 0.15, Math.max(2, cell * 0.1), cell * 0.15);
        ctx.fillStyle = 'rgba(200, 238, 190, 0.6)';
        ctx.fillRect(vx, sy - cell * 0.17, Math.max(2, cell * 0.1), 1);
      }
    } else if (pick > 0.16) {
      // Tesla coil: copper windings, a sphere and a cold baked glow.
      const cx = x + cell * 0.5;
      const base = y + cell * 0.84;
      ctx.strokeStyle = 'rgba(170, 128, 68, 0.85)';
      ctx.lineWidth = Math.max(1, cell * 0.045);
      for (let coil = 0; coil < 5; coil += 1) {
        const cy = base - cell * (0.12 + coil * 0.07);
        ctx.beginPath();
        ctx.moveTo(cx - cell * 0.09, cy);
        ctx.lineTo(cx + cell * 0.09, cy);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(148, 214, 184, 0.22)';
      ctx.beginPath();
      ctx.arc(cx, base - cell * 0.5, cell * 0.22, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(198, 236, 214, 0.55)';
      ctx.beginPath();
      ctx.arc(cx, base - cell * 0.5, cell * 0.07, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }

  /** A live current grate: dark copper when off, arcing when live. */
  drawCurrentFloor(tile) {
    const objective = this.objective;
    if (!objective) return;

    const { ctx } = this;
    const cell = this.camera.cell;
    const point = this.camera.toScreen(tile.col + 0.5, tile.row + 0.5);
    const inset = cell * 0.16;
    const live = objective.isCurrentLive(tile);
    const warning = objective.currentWarningAt(tile.col, tile.row);
    const x = point.x - cell / 2 + inset;
    const y = point.y - cell / 2 + inset;
    const size = cell - inset * 2;

    ctx.save();
    ctx.fillStyle = live
      ? 'rgba(112, 196, 168, 0.2)'
      : 'rgba(118, 150, 140, 0.09)';
    ctx.fillRect(x, y, size, size);

    ctx.strokeStyle = live
      ? 'rgba(176, 232, 208, 0.5)'
      : 'rgba(128, 152, 142, 0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);

    // The grate itself: three copper bars per axis.
    ctx.strokeStyle = live
      ? 'rgba(198, 240, 220, 0.55)'
      : 'rgba(118, 140, 130, 0.32)';
    const step = size / 4;
    ctx.beginPath();
    for (let bar = 1; bar <= 3; bar += 1) {
      ctx.moveTo(x, y + step * bar);
      ctx.lineTo(x + size, y + step * bar);
      ctx.moveTo(x + step * bar, y);
      ctx.lineTo(x + step * bar, y + size);
    }
    ctx.stroke();

    if (live) {
      const pulse = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 26 + tile.col) : 0.8;
      const glow = ctx.createRadialGradient(
        point.x,
        point.y,
        0,
        point.x,
        point.y,
        cell * 0.62,
      );
      glow.addColorStop(0, `rgba(150, 240, 208, ${0.22 + pulse * 0.14})`);
      glow.addColorStop(1, 'rgba(150, 240, 208, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(point.x, point.y, cell * 0.62, 0, TAU);
      ctx.fill();

      // Two short arcs, deterministic per tile so they flicker, not crawl.
      ctx.strokeStyle = `rgba(228, 255, 238, ${0.55 + pulse * 0.4})`;
      ctx.lineWidth = Math.max(1, cell * 0.035);
      for (let arc = 0; arc < 2; arc += 1) {
        const seed = noise(tile.col + arc * 3, tile.row, 61) * TAU;
        ctx.beginPath();
        ctx.moveTo(point.x - cell * 0.2, point.y + cell * 0.18);
        ctx.lineTo(
          point.x - cell * 0.02 + Math.cos(seed) * cell * 0.12,
          point.y + Math.sin(seed) * cell * 0.12,
        );
        ctx.lineTo(point.x + cell * 0.18, point.y - cell * 0.16);
        ctx.stroke();
      }
    } else if (warning) {
      // About to arc: a warm wash behind the grate, not just a thin rim, so
      // the warning survives a small phone board.
      const blink = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 22) : 0.8;
      ctx.fillStyle = `rgba(228, 184, 92, ${0.1 + blink * 0.1})`;
      ctx.fillRect(x + 2, y + 2, size - 4, size - 4);
      ctx.strokeStyle = `rgba(236, 192, 98, ${0.4 + blink * 0.45})`;
      ctx.lineWidth = Math.max(1, cell * 0.03);
      ctx.strokeRect(x + 2.5, y + 2.5, size - 5, size - 5);
    }

    ctx.restore();
  }

  /** A wall console with a lever; green when the circuit is cut. */
  drawLabSwitch(tile) {
    const { ctx } = this;
    const cell = this.camera.cell;
    const point = this.camera.toScreen(tile.col + 0.5, tile.row + 0.5);
    const pressed = Boolean(tile.pressed);
    const w = cell * 0.56;
    const h = cell * 0.34;

    ctx.save();
    ctx.fillStyle = 'rgba(12, 18, 16, 0.7)';
    ctx.fillRect(point.x - w / 2, point.y + cell * 0.16, w, cell * 0.12);
    ctx.fillStyle = pressed ? '#244433' : '#2e3330';
    ctx.fillRect(point.x - w / 2, point.y - h / 2, w, h);
    ctx.strokeStyle = pressed
      ? 'rgba(142, 226, 170, 0.7)'
      : 'rgba(196, 176, 116, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(point.x - w / 2 + 0.5, point.y - h / 2 + 0.5, w - 1, h - 1);

    // Lever: up when untouched, thrown down when pressed.
    const top = pressed ? cell * 0.12 : -cell * 0.16;
    ctx.strokeStyle = 'rgba(214, 220, 212, 0.85)';
    ctx.lineWidth = Math.max(1.5, cell * 0.05);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(point.x, point.y + cell * 0.04);
    ctx.lineTo(point.x, point.y + top);
    ctx.stroke();
    ctx.fillStyle = pressed ? '#8ee2aa' : '#d9b968';
    ctx.beginPath();
    ctx.arc(point.x, point.y + top, Math.max(2, cell * 0.09), 0, TAU);
    ctx.fill();

    ctx.fillStyle = pressed
      ? 'rgba(142, 226, 170, 0.9)'
      : 'rgba(228, 196, 110, 0.85)';
    ctx.beginPath();
    ctx.arc(point.x + w * 0.28, point.y - h * 0.2, Math.max(1.5, cell * 0.045), 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  /** Laboratory relic: a sealed fuse canister with a glowing filament. */
  drawLabRelic(relic, pulse) {
    const { ctx } = this;
    const cell = this.camera.cell;
    const point = this.camera.toScreen(relic.col + 0.5, relic.row + 0.5);
    const bob = this.animate ? Math.sin(this.time * 3 + relic.col) * cell * 0.04 : 0;
    const y = point.y - cell * 0.08 + bob;
    const w = cell * 0.26;
    const h = cell * 0.4;

    const glow = ctx.createRadialGradient(point.x, y, 0, point.x, y, cell * 0.5);
    glow.addColorStop(0, `rgba(250, 206, 120, ${0.32 + pulse * 0.2})`);
    glow.addColorStop(1, 'rgba(250, 206, 120, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(point.x, y, cell * 0.5, 0, TAU);
    ctx.fill();

    ctx.fillStyle = 'rgba(248, 214, 148, 0.35)';
    ctx.fillRect(point.x - w / 2, y - h / 2, w, h);
    ctx.strokeStyle = 'rgba(255, 240, 200, 0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(point.x - w / 2 + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
    ctx.fillStyle = '#d8b869';
    ctx.fillRect(point.x - w / 2, y - h / 2, w, Math.max(1, cell * 0.06));
    ctx.fillRect(point.x - w / 2, y + h / 2 - Math.max(1, cell * 0.06), w, Math.max(1, cell * 0.06));
    ctx.strokeStyle = `rgba(255, 248, 220, ${0.7 + pulse * 0.3})`;
    ctx.beginPath();
    ctx.moveTo(point.x - w * 0.2, y - h * 0.18);
    ctx.lineTo(point.x + w * 0.2, y + h * 0.18);
    ctx.stroke();
  }

  /** A maintenance vent: the laboratory's secret shortcut. */
  drawVent(tile, kind = 'out') {
    const { ctx } = this;
    const cell = this.camera.cell;
    const point = this.camera.toScreen(tile.col + 0.5, tile.row + 0.5);
    const beat = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 2.2) : 0.7;
    const bright = kind === 'in' ? 0.4 + beat * 0.24 : 0.18 + beat * 0.1;
    const w = cell * 0.6;
    const h = cell * 0.44;

    ctx.save();
    ctx.fillStyle = 'rgba(8, 12, 11, 0.85)';
    ctx.fillRect(point.x - w / 2, point.y - h / 2, w, h);
    ctx.strokeStyle = `rgba(132, 214, 178, ${bright})`;
    ctx.lineWidth = 1;
    ctx.strokeRect(point.x - w / 2 + 0.5, point.y - h / 2 + 0.5, w - 1, h - 1);
    ctx.strokeStyle = 'rgba(160, 180, 168, 0.35)';
    for (let slit = 0; slit < 3; slit += 1) {
      const sy = point.y - h * 0.3 + slit * h * 0.28;
      ctx.beginPath();
      ctx.moveTo(point.x - w * 0.34, sy);
      ctx.lineTo(point.x + w * 0.34, sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** A steel chamber door: hazard stripes and a lock lamp. */
  drawChamberDoor(tile, pulse) {
    const { ctx } = this;
    const cell = this.camera.cell;
    const x = this.camera.x + tile.col * cell;
    const y = this.camera.y + tile.row * cell;

    ctx.save();
    ctx.fillStyle = 'rgba(34, 42, 39, 0.96)';
    ctx.fillRect(x + cell * 0.08, y + cell * 0.1, cell * 0.84, cell * 0.82);
    ctx.strokeStyle = 'rgba(150, 172, 160, 0.4)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + cell * 0.08 + 0.5, y + cell * 0.1 + 0.5, cell * 0.84 - 1, cell * 0.82 - 1);

    // Hazard stripes across the top third.
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + cell * 0.1, y + cell * 0.14, cell * 0.8, cell * 0.18);
    ctx.clip();
    ctx.fillStyle = 'rgba(196, 158, 58, 0.5)';
    ctx.fillRect(x + cell * 0.1, y + cell * 0.14, cell * 0.8, cell * 0.18);
    ctx.strokeStyle = 'rgba(20, 22, 18, 0.7)';
    ctx.lineWidth = Math.max(2, cell * 0.06);
    for (let stripe = -1; stripe < 4; stripe += 1) {
      ctx.beginPath();
      ctx.moveTo(x + cell * (0.1 + stripe * 0.24), y + cell * 0.32);
      ctx.lineTo(x + cell * (0.3 + stripe * 0.24), y + cell * 0.14);
      ctx.stroke();
    }
    ctx.restore();

    // Lock wheel and a pulsing red lamp.
    ctx.strokeStyle = 'rgba(206, 214, 204, 0.45)';
    ctx.lineWidth = Math.max(1, cell * 0.035);
    ctx.beginPath();
    ctx.arc(x + cell * 0.5, y + cell * 0.56, cell * 0.16, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = `rgba(232, 92, 84, ${0.4 + pulse * 0.4})`;
    ctx.beginPath();
    ctx.arc(x + cell * 0.5, y + cell * 0.8, Math.max(1.5, cell * 0.05), 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  /** Low cemetery fog: two drifting bands, under the actors. */
  drawGraveMist() {
    const { ctx } = this;
    const drift = this.animate ? (this.time * 9) % (this.width + 400) : 120;

    ctx.save();
    for (let index = 0; index < 2; index += 1) {
      const y = this.camera.y + this.camera.height * (0.42 + index * 0.28);
      const gradient = ctx.createLinearGradient(0, y - 40, 0, y + 90);
      gradient.addColorStop(0, 'rgba(196, 212, 204, 0)');
      gradient.addColorStop(0.45, `rgba(196, 212, 204, ${0.045 - index * 0.015})`);
      gradient.addColorStop(1, 'rgba(196, 212, 204, 0)');
      ctx.fillStyle = gradient;
      const offset = index === 0 ? drift : this.width - drift;
      ctx.fillRect(offset - 400, y - 40, 800, 130);
    }
    ctx.restore();
  }

  /** Cardinal facing -> radians on the board (screen y grows downward). */
  facingAngle(facing) {
    if (facing === 'up') return -Math.PI / 2;
    if (facing === 'left') return Math.PI;
    if (facing === 'right') return 0;
    return Math.PI / 2;
  }

  /**
   * A sentinel's vision wedge, clipped by walls exactly the way detection is:
   * each ray stops at the first wall tile. The fan is the readable version of
   * the controller's cone, not decoration.
   */
  drawGuardVision() {
    if (!this.guards.length) return;
    const { ctx } = this;
    const cell = this.camera.cell;
    const rays = 13;

    ctx.save();
    for (const guard of this.guards) {
      const vision = guard.vision;
      if (!vision) continue;
      if (guard.dormant) continue;
      const center = this.camera.toScreen(guard.x, guard.y);
      const base = this.facingAngle(vision.facing);
      const segments = Math.max(4, Math.ceil(vision.range / 0.25));
      const points = [];

      for (let ray = 0; ray <= rays; ray += 1) {
        const angle = base - vision.halfAngle + (ray / rays) * vision.halfAngle * 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        let reach = 0.5;

        for (let step = 1; step <= segments; step += 1) {
          const distance = (step / segments) * vision.range;
          const col = Math.floor(guard.x + cos * distance);
          const row = Math.floor(guard.y + sin * distance);
          if (!isWalkableTile(this.maze, col, row)) {
            // A guard mid-step may straddle a wall for a pixel; ignore that.
            if (distance > 0.5) break;
            continue;
          }
          reach = distance;
        }

        points.push({
          x: center.x + cos * reach * cell,
          y: center.y + sin * reach * cell,
        });
      }

      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      for (const point of points) ctx.lineTo(point.x, point.y);
      ctx.closePath();
      ctx.fillStyle = vision.alerted
        ? 'rgba(255, 104, 118, 0.14)'
        : 'rgba(236, 200, 128, 0.075)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (const point of points) ctx.lineTo(point.x, point.y);
      ctx.strokeStyle = vision.alerted
        ? 'rgba(255, 122, 136, 0.4)'
        : 'rgba(232, 198, 132, 0.18)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Sentinels: lantern glow, sprite, and a local, loud alarm cue. */
  drawGuardSprites() {
    if (!this.guards.length) return;
    const { ctx } = this;
    const cell = this.camera.cell;
    const beat = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 9) : 0.8;

    for (const guard of this.guards) {
      const point = this.camera.toScreen(guard.x, guard.y);
      const direction = guard.direction?.name ?? guard.facing;
      const frame = guard.moving ? Math.floor(this.time * 9) % 2 : 0;
      const alarmed = guard.alerted && !guard.dormant;
      const experiment = guard.kind === 'experiment' || guard.kind === 'abomination';
      const tint = experiment ? '158, 214, 168' : '255, 214, 140';

      if (!guard.dormant) {
        const glow = ctx.createRadialGradient(
          point.x,
          point.y,
          0,
          point.x,
          point.y,
          cell * 1.05,
        );
        glow.addColorStop(0, `rgba(${tint}, ${alarmed ? 0.3 : 0.16})`);
        glow.addColorStop(1, `rgba(${tint}, 0)`);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(point.x, point.y, cell * 1.05, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      const drawEnemy =
        guard.kind === 'abomination'
          ? drawAbomination
          : guard.kind === 'experiment'
            ? drawExperiment
            : drawGuard;
      ctx.save();
      if (guard.dormant) ctx.globalAlpha = 0.55;
      drawEnemy(ctx, { x: point.x, y: point.y, cell, direction, frame });
      ctx.restore();

      if (alarmed) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(point.x, point.y, cell * (0.72 + beat * 0.08), 0, TAU);
        ctx.strokeStyle = `rgba(255, 108, 120, ${0.4 + beat * 0.32})`;
        ctx.lineWidth = Math.max(1, cell * 0.05);
        ctx.stroke();
        ctx.font = `700 ${Math.max(10, Math.round(cell * 0.4))}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = `rgba(255, 138, 148, ${0.78 + beat * 0.22})`;
        ctx.fillText('!', point.x, point.y - cell * (0.92 + beat * 0.04));
        ctx.restore();
      } else if (guard.searching && !guard.dormant) {
        ctx.save();
        ctx.font = `700 ${Math.max(9, Math.round(cell * 0.34))}px ui-monospace, monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(238, 206, 154, 0.55)';
        ctx.fillText('?', point.x, point.y - cell * 0.86);
        ctx.restore();
      }
    }
  }

  /**
   * Victor's memory: while he is searching, the last tile he saw is ringed in
   * amber and linked to him by a dashed trail, so "he lost me but knows where
   * I was" is readable without reading the HUD.
   */
  drawSearchMarker() {
    const victor = this.player;
    if (!victor || victor.alertState !== 'search' || !victor.lastKnown) return;

    const { ctx } = this;
    const cell = this.camera.cell;
    const tile = victor.lastKnown;
    const point = this.camera.toScreen(tile.col + 0.5, tile.row + 0.5);
    const victorPoint = this.camera.toScreen(victor.x, victor.y);
    const beat = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 5) : 0.7;

    ctx.save();
    ctx.setLineDash([cell * 0.12, cell * 0.16]);
    ctx.lineDashOffset = this.animate ? -this.time * cell * 0.6 : 0;
    ctx.strokeStyle = `rgba(240, 173, 109, ${0.14 + beat * 0.16})`;
    ctx.lineWidth = Math.max(1, cell * 0.04);
    ctx.beginPath();
    ctx.moveTo(victorPoint.x, victorPoint.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath();
    ctx.arc(point.x, point.y, cell * (0.34 + beat * 0.06), 0, TAU);
    ctx.strokeStyle = `rgba(247, 190, 120, ${0.34 + beat * 0.34})`;
    ctx.lineWidth = Math.max(1, cell * 0.05);
    ctx.stroke();

    ctx.fillStyle = `rgba(255, 208, 150, ${0.6 + beat * 0.3})`;
    ctx.font = `700 ${Math.max(9, Math.round(cell * 0.4))}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', point.x, point.y - cell * 0.02);
    ctx.restore();
  }

  update(dt) {
    this.updateEffects(dt);
    if (!this.animate) return;

    this.time += dt;
    this.updateParticles(dt);
    this.updateArcs(dt);
  }

  updateEffects(dt) {
    this.flash = Math.max(0, this.flash - dt * 2.6);
    this.damage = Math.max(0, this.damage - dt * 1.9);

    for (const effect of this.effects) {
      effect.life += dt;
      for (const spark of effect.sparks) {
        spark.x += spark.vx * dt;
        spark.y += spark.vy * dt;
        spark.vx *= 0.92;
        spark.vy = spark.vy * 0.92 + 0.7 * dt;
      }
    }
    this.effects = this.effects.filter((effect) => effect.life < effect.ttl);
  }

  draw() {
    if (!this.backdrop) return;
    if (this.finisher) {
      this.drawFinishFrame();
      return;
    }
    this.drawWorld();
  }

  /** Zoom, shake and fade wrapped around the normal board pass. */
  drawFinishFrame() {
    const { ctx } = this;
    const finisher = this.finisher;
    const t = finisher.t;
    const point = this.camera.toScreen(finisher.x, finisher.y);
    const reduced = !this.animate;

    // Ease the push-in, then add a short extra shove on impact.
    const eased = 1 - Math.pow(1 - Math.min(1, t / FINISH_TIMING.impact), 3);
    const shove = Math.max(0, Math.min(1, (t - FINISH_TIMING.impact) / 0.22));
    const zoom = 1 + (eased * 0.12 + shove * 0.1) * (reduced ? 0.35 : 1);

    // Impact shake decays quickly; reduced motion never shakes.
    const sinceImpact = t - FINISH_TIMING.impact;
    const shake = reduced || sinceImpact < 0 || sinceImpact > 0.26
      ? 0
      : (1 - sinceImpact / 0.26) * 6;

    ctx.save();
    ctx.translate(point.x + Math.sin(t * 94) * shake, point.y + Math.cos(t * 71) * shake);
    ctx.scale(zoom, zoom);
    ctx.translate(-point.x, -point.y);
    this.drawWorld();
    ctx.restore();

    // The edges close in while the board pushes forward.
    const vignette = Math.min(1, t / 0.5) * 0.45;
    if (vignette > 0) {
      const radius = Math.max(this.width, this.height) * 0.72;
      const gradient = ctx.createRadialGradient(
        this.width / 2,
        this.height / 2,
        radius * 0.34,
        this.width / 2,
        this.height / 2,
        radius,
      );
      gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
      gradient.addColorStop(1, `rgba(0, 0, 0, ${vignette})`);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // One white burn at the moment of contact.
    if (sinceImpact >= 0) {
      const burn = Math.max(0, 1 - sinceImpact / 0.18);
      if (burn > 0) {
        ctx.fillStyle = `rgba(255, 240, 214, ${burn * 0.55})`;
        ctx.fillRect(0, 0, this.width, this.height);
      }
    }

    if (sinceImpact >= 0) {
      this.drawSliceFinish(ctx, point, this.camera.cell * zoom, sinceImpact);
    }

    // Cut to black before the result card appears.
    const fade = Math.max(
      0,
      Math.min(1, (t - FINISH_TIMING.blackout) / (FINISH_TIMING.total - FINISH_TIMING.blackout)),
    );
    if (fade > 0) {
      ctx.fillStyle = `rgba(3, 4, 6, ${fade})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  /**
   * The finishing cut: a bright blade line, a detached cap lifted from the
   * head, a pale bone cross-section and a short red pixel spray. It is drawn
   * in screen space so the gore stays legible at every board size.
   */
  drawSliceFinish(ctx, point, cell, sinceImpact) {
    const p = Math.min(1, sinceImpact / 0.48);
    const fade = Math.max(0, Math.min(1, (sinceImpact - 0.55) / 0.38));
    const alpha = (1 - fade) * Math.min(1, sinceImpact / 0.04);
    if (alpha <= 0) return;

    const cutY = point.y - cell * 0.36;
    const rise = cell * 0.58 * (1 - Math.pow(1 - p, 2));
    ctx.save();
    ctx.globalAlpha = alpha;

    // The blade flash, then the thin red seam left on the neck.
    ctx.strokeStyle = `rgba(255, 250, 232, ${0.9 - p * 0.55})`;
    ctx.lineWidth = Math.max(1.5, cell * 0.055);
    ctx.beginPath();
    ctx.moveTo(point.x - cell * 0.92, cutY + cell * 0.04);
    ctx.lineTo(point.x + cell * 0.94, cutY - cell * 0.1);
    ctx.stroke();
    ctx.fillStyle = 'rgba(126, 20, 30, 0.9)';
    ctx.fillRect(point.x - cell * 0.42, cutY, cell * 0.84, Math.max(2, cell * 0.07));

    // The open stump left on the body: dark blood, then a clearly white bone
    // ring. This is what makes the silhouette read as a slice, not a pop.
    ctx.fillStyle = 'rgba(92, 14, 22, 0.96)';
    ctx.beginPath();
    ctx.ellipse(point.x, cutY + cell * 0.055, cell * 0.27, cell * 0.075, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#f2e8d4';
    ctx.lineWidth = Math.max(1.5, cell * 0.07);
    ctx.beginPath();
    ctx.ellipse(point.x, cutY + cell * 0.055, cell * 0.17, cell * 0.045, 0, 0, TAU);
    ctx.stroke();

    // A handful of pixel droplets, deterministic so the beat reads cleanly.
    ctx.fillStyle = 'rgba(177, 34, 44, 0.9)';
    for (let drop = 0; drop < 7; drop += 1) {
      const dx = (drop - 3) * cell * 0.11;
      const fall = ((sinceImpact * 1.8 + drop * 0.37) % 1) * cell * 0.55;
      const size = Math.max(1, cell * (0.045 + (drop % 3) * 0.012));
      ctx.fillRect(point.x + dx, cutY + cell * 0.06 + fall, size, size * 1.8);
    }

    // The detached cap: skin, hair and a clean bone cross-section.
    ctx.save();
    ctx.translate(point.x, cutY - rise);
    ctx.rotate(-0.24 * p);
    ctx.fillStyle = '#c9aa82';
    ctx.beginPath();
    ctx.ellipse(0, -cell * 0.16, cell * 0.4, cell * 0.31, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#3c3026';
    ctx.beginPath();
    ctx.ellipse(0, -cell * 0.32, cell * 0.4, cell * 0.17, 0, Math.PI, TAU);
    ctx.fill();
    ctx.fillStyle = '#761923';
    ctx.beginPath();
    ctx.ellipse(0, -cell * 0.02, cell * 0.36, cell * 0.1, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#f1e7d3';
    ctx.lineWidth = Math.max(1.5, cell * 0.085);
    ctx.beginPath();
    ctx.ellipse(0, -cell * 0.02, cell * 0.22, cell * 0.085, 0, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#b89472';
    ctx.beginPath();
    ctx.ellipse(0, -cell * 0.02, cell * 0.1, cell * 0.045, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  drawWorld() {
    const { ctx } = this;

    if (this.mazeDirty) this.refreshMaze();

    ctx.fillStyle = this.backdrop;
    ctx.fillRect(0, 0, this.width, this.height);
    this.drawMoonGlow();

    const stage = this.screen === 'stage';

    if (this.floorLayer) {
      ctx.save();
      ctx.globalAlpha = stage ? 1 : 0.36;
      ctx.drawImage(this.floorLayer, this.camera.x, this.camera.y);
      ctx.restore();
    }

    if (this.wallLayer) {
      ctx.save();
      ctx.globalAlpha = stage ? 1 : 0.48;
      ctx.drawImage(
        this.wallLayer.canvas,
        this.camera.x - this.wallLayer.pad,
        this.camera.y - this.wallLayer.pad,
      );
      ctx.restore();
    }

    this.drawBolts();
    if (stage) {
      this.drawLampLights();
      this.drawLampFixtures();
    }
    if (stage && this.theme === 'cemetery') this.drawGraveMist();
    if (stage) this.drawGuardVision();
    if (stage) this.drawObjective();
    if (stage && this.animate) this.drawSweep();
    if (this.animate) {
      this.drawParticles();
      this.drawArcs();
    }

    if (stage && !this.storySealed && (this.story?.activeTargets?.length || this.story?.elizabeth)) {
      this.drawProtectedPersonSprite();
    }
    if (stage) this.drawGuardSprites();
    if (stage && this.creature) this.drawCreatureSprite();
    if (stage && this.player?.clone) this.drawClone();
    if (stage && this.player) this.drawPlayer();
    if (stage) this.drawSearchMarker();
    if (stage) {
      this.drawEffects();
      this.drawScreenEffects();
      if (this.theme === 'arctic') this.drawArcticWeather();
    }
  }

  drawMoonGlow() {
    const { ctx } = this;
    if (!this.moonGlow) return;
    ctx.fillStyle = this.moonGlow;
    ctx.fillRect(0, 0, this.width, this.height);
  }

  /** Victor's double: the same sprite, translucent, ringed in cold violet. */
  drawClone() {
    const clone = this.player?.clone;
    if (!clone) return;

    const point = this.camera.toScreen(clone.x, clone.y);
    const direction = clone.direction?.name ?? 'down';
    const frame = clone.moving ? Math.floor(this.time * 9) % 2 : 0;
    const { ctx } = this;
    const cell = this.camera.cell;
    const pulse = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 6) : 0.7;

    ctx.save();
    ctx.globalAlpha = 0.5;
    drawVictor(ctx, { x: point.x, y: point.y, cell, direction, frame });
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(point.x, point.y, cell * (0.62 + pulse * 0.06), 0, TAU);
    ctx.strokeStyle = `rgba(185, 167, 255, ${0.26 + pulse * 0.22})`;
    ctx.lineWidth = Math.max(1, cell * 0.04);
    ctx.stroke();
    ctx.restore();
  }

  drawPlayer() {
    const point = this.camera.toScreen(this.player.x, this.player.y);
    const direction = this.player.direction?.name ?? this.playerFacing;
    this.playerFacing = direction;
    const frame = this.player.moving ? Math.floor(this.time * 9) % 2 : 0;

    const activePower = this.player.activePower ?? 'rage';
    const powerRgb = VICTOR_POWERS[activePower]?.rgb ?? '255, 92, 122';

    // A thin red ring charges around Victor during the wind-up, so the cue is
    // visible on the board and not only in the HUD.
    if (this.player.warning) {
      const charge = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 12) : 1;
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.arc(point.x, point.y, this.camera.cell * 0.72, 0, TAU);
      this.ctx.strokeStyle = `rgba(216, 51, 79, ${0.22 + charge * 0.34})`;
      this.ctx.lineWidth = Math.max(1, this.camera.cell * 0.06);
      this.ctx.stroke();
      this.ctx.restore();
    }

    // Victor's lock-on: a red ring and an exclamation, so "he sees you" is a
    // board cue as well as a HUD line.
    if (this.player.seesCreature) {
      const cell = this.camera.cell;
      const beat = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 10) : 0.8;
      this.ctx.save();
      this.ctx.beginPath();
      this.ctx.arc(point.x, point.y, cell * (0.78 + beat * 0.08), 0, TAU);
      this.ctx.strokeStyle = `rgba(216, 51, 79, ${0.42 + beat * 0.3})`;
      this.ctx.lineWidth = Math.max(1, cell * 0.05);
      this.ctx.stroke();
      this.ctx.font = `700 ${Math.max(10, Math.round(cell * 0.4))}px ui-monospace, monospace`;
      this.ctx.textAlign = 'center';
      this.ctx.textBaseline = 'middle';
      this.ctx.fillStyle = `rgba(255, 122, 141, ${0.75 + beat * 0.25})`;
      this.ctx.fillText('!', point.x, point.y - cell * (0.92 + beat * 0.04));
      this.ctx.restore();
    }

    // Each visible power gets its own aura.
    if (this.player.surging) {
      const pulse = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 8) : 0.8;
      const radius = this.camera.cell * (0.9 + pulse * 0.3);
      const glow = this.ctx.createRadialGradient(
        point.x,
        point.y,
        0,
        point.x,
        point.y,
        radius,
      );
      const auraAlpha = 0.28 + pulse * 0.14;
      glow.addColorStop(0, `rgba(${powerRgb}, ${auraAlpha})`);
      glow.addColorStop(1, `rgba(${powerRgb}, 0)`);
      this.ctx.save();
      this.ctx.globalCompositeOperation = 'lighter';
      this.ctx.fillStyle = glow;
      this.ctx.beginPath();
      this.ctx.arc(point.x, point.y, radius, 0, TAU);
      this.ctx.fill();
      this.ctx.restore();
    }

    // Rage leaves a hot pink wake of afterimages and speed lines behind him.
    if (activePower === 'rage') {
      const drift = {
        left: { x: -1, y: 0 },
        right: { x: 1, y: 0 },
        up: { x: 0, y: -1 },
        down: { x: 0, y: 1 },
      }[direction] ?? { x: 0, y: 1 };
      const cell = this.camera.cell;
      const ctx = this.ctx;
      const phase = this.animate ? (this.time * 2.6) % 1 : 0.55;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const [back, alpha] of [
        [cell * 0.24, 0.16],
        [cell * 0.43, 0.09],
      ]) {
        ctx.globalAlpha = alpha;
        drawVictor(ctx, {
          x: point.x - drift.x * back,
          y: point.y - drift.y * back,
          cell,
          direction,
          frame,
        });
      }

      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = `rgba(${powerRgb}, 0.72)`;
      ctx.lineWidth = Math.max(1, cell * 0.045);
      ctx.lineCap = 'round';
      const perpX = -drift.y;
      const perpY = drift.x;
      for (let line = 0; line < 3; line += 1) {
        const offset = (line - 1) * cell * 0.17;
        const start = cell * (0.34 + phase * 0.34 + line * 0.06);
        const length = cell * (0.3 - line * 0.05);
        ctx.beginPath();
        ctx.moveTo(
          point.x - drift.x * start + perpX * offset,
          point.y - drift.y * start + perpY * offset,
        );
        ctx.lineTo(
          point.x - drift.x * (start + length) + perpX * offset,
          point.y - drift.y * (start + length) + perpY * offset,
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    this.ctx.save();
    drawVictor(this.ctx, {
      x: point.x,
      y: point.y,
      cell: this.camera.cell,
      direction,
      frame,
    });
    this.ctx.restore();
  }

  drawCreatureSprite() {
    const creature = this.creature;
    const point = this.camera.toScreen(creature.x, creature.y);
    const direction = creature.direction?.name ?? this.creatureFacing;
    this.creatureFacing = direction;
    const frame = creature.moving ? Math.floor(this.time * 9) % 2 : 0;
    const { ctx } = this;
    const cell = this.camera.cell;

    if (creature.dashing) {
      const drift = {
        left: { x: -1, y: 0 },
        right: { x: 1, y: 0 },
        up: { x: 0, y: -1 },
        down: { x: 0, y: 1 },
      }[direction] ?? { x: 0, y: 1 };

      ctx.save();
      if (this.cosmetics.creatureFilter) ctx.filter = this.cosmetics.creatureFilter;
      for (const [back, alpha] of [
        [cell * 0.28, 0.22],
        [cell * 0.54, 0.11],
      ]) {
        ctx.globalAlpha = alpha;
        drawCreature(ctx, {
          x: point.x - drift.x * back,
          y: point.y - drift.y * back,
          cell,
          direction,
          frame,
        });
      }
      ctx.globalAlpha = 0.7;
      ctx.strokeStyle = this.cosmetics.dashColor;
      ctx.lineWidth = Math.max(1, cell * 0.04);
      ctx.beginPath();
      ctx.arc(point.x, point.y, cell * 0.6, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    if (this.cosmetics.creatureFilter) ctx.filter = this.cosmetics.creatureFilter;
    if (creature.invulnerableFor > 0) {
      ctx.globalAlpha = Math.floor(creature.invulnerableFor * 6) % 2 === 0 ? 0.28 : 1;
    }
    drawCreature(ctx, {
      x: point.x,
      y: point.y,
      cell: this.camera.cell,
      direction,
      frame,
    });
    ctx.restore();
  }

  /** Chapter I draws all three people at once; later chapters draw one. */
  drawProtectedPersonSprite() {
    const { story } = this;
    const targets = story?.activeTargets?.length
      ? story.activeTargets
      : story?.elizabeth
        ? [{ character: story.protectedCharacter, actor: story.elizabeth }]
        : [];
    for (const target of targets) {
      this.drawOneProtectedPerson(target.actor, target.character);
    }
  }

  drawOneProtectedPerson(person, protectedCharacter) {
    const { ctx } = this;
    const character =
      protectedCharacter ?? { tag: 'PROTÉGÉ', sprite: 'elizabeth' };
    const point = this.camera.toScreen(person.x, person.y);
    const cell = this.camera.cell;
    const direction = person.direction?.name ?? this.elizabethFacing;
    this.elizabethFacing = direction;
    const frame = person.moving ? Math.floor(this.time * 6) % 2 : 0;
    const drawPerson = PROTECTED_SPRITES[character.sprite] ?? drawElizabeth;
    const pulse = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 2.6) : 0.7;

    ctx.save();
    const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, cell * 1.35);
    glow.addColorStop(0, `rgba(255, 193, 165, ${0.1 + pulse * 0.05})`);
    glow.addColorStop(1, 'rgba(255, 193, 165, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(point.x - cell * 1.35, point.y - cell * 1.35, cell * 2.7, cell * 2.7);

    ctx.beginPath();
    ctx.arc(point.x, point.y, cell * (0.52 + pulse * 0.12), 0, TAU);
    ctx.strokeStyle = `rgba(255, 207, 172, ${0.2 + pulse * 0.24})`;
    ctx.lineWidth = 1;
    ctx.stroke();

    drawPerson(ctx, {
      x: point.x,
      y: point.y,
      cell,
      direction,
      frame,
    });

    if (cell >= 20) {
      ctx.font = `${Math.max(6, Math.round(cell * 0.17))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255, 222, 193, 0.94)';
      ctx.fillText(character.tag ?? 'PROTÉGÉ', point.x, point.y - cell * 0.88);
    }
    ctx.restore();
  }

  drawLampLights() {
    const { ctx } = this;
    const cell = this.camera.cell;
    if (!cell) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const lamp of this.lampCells) {
      const point = this.camera.toScreen(lamp.col + 0.5, lamp.row + 0.5);
      const flicker = 0.86 + 0.14 * Math.sin(this.time * 4.8 + lamp.phase);
      const radius = cell * 2.8;
      const gradient = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, radius);
      gradient.addColorStop(0, `rgba(255, 186, 92, ${0.2 * flicker})`);
      gradient.addColorStop(0.43, `rgba(244, 158, 68, ${0.07 * flicker})`);
      gradient.addColorStop(1, 'rgba(230, 140, 52, 0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  drawLampFixtures() {
    const { ctx } = this;
    const cell = this.camera.cell;
    if (!cell) return;

    for (const lamp of this.lampCells) {
      const point = this.camera.toScreen(lamp.col + 0.5, lamp.row + 0.5);
      const flicker = 0.78 + 0.22 * Math.sin(this.time * 5.1 + lamp.phase);
      const x = Math.round(point.x);
      const y = Math.round(point.y);
      const w = Math.max(2, Math.round(cell * 0.08));

      ctx.fillStyle = '#07090a';
      ctx.fillRect(x - w / 2, y - cell * 0.2, w, cell * 0.34);
      ctx.fillStyle = '#2b2318';
      ctx.fillRect(x - cell * 0.13, y - cell * 0.28, cell * 0.26, cell * 0.23);
      ctx.fillStyle = `rgba(255, 198, 104, ${flicker})`;
      ctx.fillRect(x - cell * 0.075, y - cell * 0.23, cell * 0.15, cell * 0.14);
      ctx.strokeStyle = 'rgba(15, 14, 11, 0.8)';
      ctx.lineWidth = 1;
      ctx.strokeRect(
        Math.round(x - cell * 0.13),
        Math.round(y - cell * 0.28),
        Math.round(cell * 0.26),
        Math.round(cell * 0.23),
      );
    }
  }

  drawBolts() {
    const { cell } = this.camera;
    if (!cell) return;

    // The street dots only move when the camera or the terrain does, so the
    // hundreds of arcs are baked once instead of every frame.
    if (!this.bolts) this.buildBolts();
    const { ctx } = this;
    const stage = this.screen === 'stage';

    ctx.fillStyle = stage ? 'rgba(216, 200, 168, 0.58)' : 'rgba(216, 200, 168, 0.18)';
    ctx.fill(this.bolts.path);

    for (const { cx, cy } of this.bolts.powerCells) {
      const radius = Math.max(1.5, cell * 0.2 * (1 + 0.16 * Math.sin(this.time * 2.1)));
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.fillStyle = stage ? 'rgba(244, 190, 96, 0.9)' : 'rgba(244, 190, 96, 0.3)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(3, cell * 0.36), 0, TAU);
      ctx.strokeStyle = stage ? 'rgba(244, 190, 96, 0.22)' : 'rgba(244, 190, 96, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  buildBolts() {
    const { cell, x, y } = this.camera;
    const dot = Math.max(1, Math.round(cell * 0.075));
    const path = new Path2D();
    const powerCells = [];

    this.maze.tiles.forEach((row, r) => {
      row.forEach((tile, c) => {
        const cx = x + c * cell + cell / 2;
        const cy = y + r * cell + cell / 2;
        if (tile === TILE.PELLET) {
          path.moveTo(cx + dot, cy);
          path.arc(cx, cy, dot, 0, TAU);
        } else if (tile === TILE.POWER) {
          powerCells.push({ cx, cy });
        }
      });
    });

    this.bolts = { path, powerCells };
  }

  drawParticles() {
    const { ctx } = this;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(190, 205, 207, ${this.screen === 'stage' ? 0.12 : 0.07})`;

    for (const particle of this.particles) {
      const px = particle.x * this.width + Math.sin(this.time * 0.55 + particle.phase) * particle.sway;
      const py = particle.y * this.height;
      ctx.beginPath();
      ctx.arc(px, py, particle.radius, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  updateParticles(dt) {
    for (const particle of this.particles) {
      particle.y -= particle.speed * dt;
      if (particle.y < -0.05) {
        particle.y = 1.05;
        particle.x = Math.random();
      }
    }
  }

  updateArcs(dt) {
    this.arcClock -= dt;
    if (this.arcClock <= 0) {
      this.spawnArc();
      this.arcClock = 2.4 + Math.random() * 3.2;
    }
    for (const arc of this.arcs) arc.life -= dt;
    this.arcs = this.arcs.filter((arc) => arc.life > 0);
  }

  spawnArc() {
    const { cell, x, y } = this.camera;
    if (this.arcs.length >= 2 || !this.wallCells.length || !cell) return;

    const origin = this.wallCells[Math.floor(Math.random() * this.wallCells.length)];
    const start = {
      x: x + origin.c * cell + cell / 2,
      y: y + origin.r * cell + cell / 2,
    };
    const segments = 3 + Math.floor(Math.random() * 3);
    const spanX = (Math.random() - 0.5) * cell * 8;
    const spanY = (Math.random() - 0.5) * cell * 5;
    const points = [start];

    for (let index = 1; index <= segments; index += 1) {
      const t = index / segments;
      points.push({
        x: start.x + spanX * t + (Math.random() - 0.5) * cell * 0.7,
        y: start.y + spanY * t + (Math.random() - 0.5) * cell * 0.7,
      });
    }
    this.arcs.push({ points, life: 0.18, ttl: 0.18 });
  }

  drawArcs() {
    if (!this.arcs.length) return;
    const { ctx } = this;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    for (const arc of this.arcs) {
      const alpha = (arc.life / arc.ttl) * (this.screen === 'stage' ? 0.4 : 0.2);
      ctx.beginPath();
      arc.points.forEach((point, index) => {
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      });
      ctx.strokeStyle = `rgba(184, 216, 226, ${alpha * 0.2})`;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = `rgba(226, 240, 244, ${alpha})`;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSweep() {
    const { ctx, maze } = this;
    const { cell, x, y } = this.camera;
    if (!cell) return;

    const progress = ((this.time * 0.05) % 1.2) - 0.1;
    const sweepY = y + progress * maze.rows * cell;
    const gradient = ctx.createLinearGradient(0, sweepY - cell * 1.6, 0, sweepY + cell * 1.6);
    gradient.addColorStop(0, 'rgba(170, 200, 208, 0)');
    gradient.addColorStop(0.5, 'rgba(170, 200, 208, 0.026)');
    gradient.addColorStop(1, 'rgba(170, 200, 208, 0)');

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, maze.columns * cell, maze.rows * cell);
    ctx.clip();
    ctx.fillStyle = gradient;
    ctx.fillRect(x, sweepY - cell * 1.6, maze.columns * cell, cell * 3.2);
    ctx.restore();
  }

  drawEffects() {
    if (!this.effects.length) return;
    const { ctx } = this;
    const cell = this.camera.cell;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const effect of this.effects) {
      const progress = effect.life / effect.ttl;
      const point = this.camera.toScreen(effect.x, effect.y);
      const alpha = 1 - progress;
      const stone = effect.kind === 'stone';
      const blink = effect.kind === 'blink';
      const detect = effect.kind === 'detect';
      const guard = effect.kind === 'guard';
      const lever = effect.kind === 'switch';
      const powerCut = effect.kind === 'power';
      const wake = effect.kind === 'wake';
      const dash = effect.kind === 'dash';
      const relic = effect.kind === 'relic';
      const gate = effect.kind === 'gate';
      const crypt = effect.kind === 'crypt';
      const ice = effect.kind === 'ice';
      const radius = cell * (0.22 + progress * (effect.final ? 1.7 : 1.1));

      ctx.beginPath();
      ctx.arc(point.x, point.y, radius, 0, TAU);
      ctx.strokeStyle = detect
        ? `rgba(255, 92, 122, ${alpha * 0.9})`
        : guard
          ? `rgba(255, 186, 120, ${alpha * 0.9})`
          : lever
            ? `rgba(142, 226, 170, ${alpha * 0.9})`
            : powerCut
              ? `rgba(160, 244, 212, ${alpha * 0.85})`
              : wake
                ? `rgba(255, 96, 84, ${alpha})`
                : dash
          ? (effect.color ?? `rgba(214, 179, 106, ${alpha * 0.8})`)
          : relic
            ? `rgba(250, 214, 138, ${alpha * 0.95})`
            : gate
              ? `rgba(178, 212, 220, ${alpha * 0.85})`
              : crypt
                ? `rgba(171, 148, 246, ${alpha * 0.9})`
                : ice
                  ? `rgba(186, 238, 248, ${alpha * 0.9})`
                  : blink
                  ? `rgba(127, 183, 176, ${alpha * 0.85})`
                  : stone
                    ? `rgba(205, 220, 216, ${alpha * 0.72})`
                    : effect.final
                      ? `rgba(255, 225, 154, ${alpha * 0.9})`
                      : `rgba(244, 190, 96, ${alpha * 0.7})`;
      ctx.lineWidth = Math.max(1, cell * 0.055 * alpha);
      ctx.stroke();

      if (effect.final) {
        ctx.beginPath();
        ctx.arc(point.x, point.y, radius * 0.62, 0, TAU);
        ctx.strokeStyle = `rgba(232, 112, 92, ${alpha * 0.55})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      for (const spark of effect.sparks) {
        ctx.fillStyle = relic
          ? `rgba(255, 232, 176, ${alpha})`
          : crypt
            ? `rgba(196, 176, 255, ${alpha})`
            : gate
              ? `rgba(206, 232, 236, ${alpha})`
              : blink
                ? `rgba(168, 226, 219, ${alpha})`
                : stone
                  ? `rgba(191, 207, 203, ${alpha * 0.9})`
                  : effect.final
                    ? `rgba(255, 220, 150, ${alpha})`
                    : `rgba(240, 184, 92, ${alpha * 0.9})`;
        ctx.fillRect(
          Math.round(point.x + spark.x * cell),
          Math.round(point.y + spark.y * cell),
          spark.size,
          spark.size,
        );
      }
    }

    ctx.restore();
  }

  /** Baked Arctic dressing: a frozen mast, a supply crate or ice shards. */
  drawArcticFixture(ctx, { c, r, x, y, cell, isWall }) {
    const facesStreet =
      !isWall(c - 1, r) || !isWall(c + 1, r) || !isWall(c, r - 1) || !isWall(c, r + 1);
    if (!facesStreet) return;

    const pick = noise(c * 31 + 11, r * 27 + 5, 53);
    ctx.save();
    if (pick > 0.74) {
      // A frozen mast, its flag stiff with ice.
      const mx = x + cell * 0.62;
      ctx.strokeStyle = 'rgba(34, 42, 45, 0.9)';
      ctx.lineWidth = Math.max(1.5, cell * 0.05);
      ctx.beginPath();
      ctx.moveTo(mx, y + cell * 0.9);
      ctx.lineTo(mx, y + cell * 0.12);
      ctx.stroke();
      ctx.fillStyle = 'rgba(158, 186, 196, 0.5)';
      ctx.beginPath();
      ctx.moveTo(mx, y + cell * 0.16);
      ctx.lineTo(mx + cell * 0.3, y + cell * 0.22);
      ctx.lineTo(mx + cell * 0.2, y + cell * 0.3);
      ctx.lineTo(mx + cell * 0.3, y + cell * 0.38);
      ctx.lineTo(mx, y + cell * 0.36);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(238, 248, 250, 0.55)';
      ctx.fillRect(mx - cell * 0.03, y + cell * 0.1, cell * 0.06, cell * 0.04);
    } else if (pick > 0.38) {
      // An expedition crate, half buried.
      const bx = x + cell * 0.24;
      const by = y + cell * 0.52;
      const bw = cell * 0.52;
      const bh = cell * 0.36;
      ctx.fillStyle = 'rgba(60, 48, 36, 0.95)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = 'rgba(146, 128, 96, 0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
      ctx.fillStyle = 'rgba(216, 230, 232, 0.7)';
      ctx.fillRect(bx, by - cell * 0.04, bw, cell * 0.08);
      ctx.fillStyle = 'rgba(29, 35, 36, 0.6)';
      ctx.fillRect(bx + bw * 0.42, by + bh * 0.2, bw * 0.16, bh * 0.6);
    } else {
      // Wind-carved ice shards.
      ctx.fillStyle = 'rgba(182, 222, 233, 0.4)';
      for (let shard = 0; shard < 3; shard += 1) {
        const sx = x + cell * (0.26 + shard * 0.2);
        const base = y + cell * 0.88;
        ctx.beginPath();
        ctx.moveTo(sx, base);
        ctx.lineTo(sx + cell * 0.05, base - cell * (0.3 + shard * 0.08));
        ctx.lineTo(sx + cell * 0.11, base);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** Lake ice: a blue pane with a few hairline cracks, under everything else. */
  drawArcticIce(tile) {
    const { ctx } = this;
    const cell = this.camera.cell;
    const point = this.camera.toScreen(tile.col + 0.5, tile.row + 0.5);
    const w = cell * 0.96;
    const h = cell * 0.96;
    const x = point.x - w / 2;
    const y = point.y - h / 2;

    ctx.save();
    ctx.fillStyle = 'rgba(104, 178, 199, 0.18)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(186, 232, 242, 0.38)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // A cold sheen and two cracks, deterministic per tile.
    ctx.strokeStyle = 'rgba(232, 249, 252, 0.2)';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.12, y + h * 0.78);
    ctx.lineTo(x + w * 0.5, y + h * 0.56);
    ctx.lineTo(x + w * 0.88, y + h * 0.66);
    ctx.stroke();

    const seed = noise(tile.col, tile.row, 71);
    ctx.strokeStyle = 'rgba(214, 242, 248, 0.24)';
    ctx.beginPath();
    ctx.moveTo(x + w * (0.2 + seed * 0.2), y + h * 0.1);
    ctx.lineTo(x + w * (0.36 + seed * 0.2), y + h * 0.48);
    ctx.lineTo(x + w * (0.3 + seed * 0.2), y + h * 0.9);
    ctx.stroke();
    ctx.restore();
  }

  /** Thin ice warns while it cracks, then shows the black water. */
  drawArcticThinIce(tile) {
    const objective = this.objective;
    const state = objective?.thinIceAt?.(tile.col, tile.row) ?? tile;
    const { ctx } = this;
    const cell = this.camera.cell;
    const point = this.camera.toScreen(tile.col + 0.5, tile.row + 0.5);
    const w = cell * 0.9;
    const h = cell * 0.9;
    const x = point.x - w / 2;
    const y = point.y - h / 2;
    const pulse = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 7) : 0.6;

    ctx.save();
    if (state?.brokenFor > 0) {
      ctx.fillStyle = 'rgba(8, 28, 38, 0.94)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(126, 196, 214, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      ctx.strokeStyle = `rgba(148, 216, 230, ${0.2 + pulse * 0.16})`;
      for (let ring = 1; ring <= 2; ring += 1) {
        ctx.beginPath();
        ctx.ellipse(
          point.x,
          point.y,
          cell * 0.14 * ring,
          cell * 0.07 * ring,
          0,
          0,
          TAU,
        );
        ctx.stroke();
      }
      ctx.restore();
      return;
    }

    const load = Math.max(0, Math.min(1, state?.load ?? 0));
    ctx.fillStyle = `rgba(204, 232, 238, ${0.18 + load * 0.14})`;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = `rgba(174, 224, 234, ${0.34 + load * 0.4})`;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // Cracks grow with the load, so standing still visibly commits you.
    ctx.strokeStyle = `rgba(246, 252, 253, ${0.24 + load * 0.55})`;
    const cracks = 2 + Math.floor(load * 4);
    for (let crack = 0; crack < cracks; crack += 1) {
      const seed = noise(tile.col + crack * 3, tile.row, 83);
      const sx = x + w * (0.16 + seed * 0.2);
      const sy = y + h * (0.16 + ((crack * 37) % 60) / 100);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + w * (0.16 + seed * 0.2), sy + h * (0.18 + seed * 0.22));
      ctx.lineTo(sx + w * (0.1 + seed * 0.36), sy + h * (0.34 + seed * 0.28));
      ctx.stroke();
    }
    if (load > 0.12) {
      ctx.strokeStyle = `rgba(236, 192, 98, ${0.2 + pulse * 0.45})`;
      ctx.lineWidth = Math.max(1, cell * 0.03);
      ctx.strokeRect(x + 2.5, y + 2.5, w - 5, h - 5);
    }
    ctx.restore();
  }

  /** A low timber shelter: the only roof in the whiteout. */
  drawArcticShelter(tile) {
    const { ctx } = this;
    const cell = this.camera.cell;
    const point = this.camera.toScreen(tile.col + 0.5, tile.row + 0.5);
    const w = cell * 0.7;
    const h = cell * 0.56;
    const x = point.x - w / 2;
    const y = point.y - h * 0.36;

    ctx.save();
    const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, cell * 0.85);
    glow.addColorStop(0, 'rgba(250, 214, 146, 0.16)');
    glow.addColorStop(1, 'rgba(250, 214, 146, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(point.x, point.y, cell * 0.85, 0, TAU);
    ctx.fill();

    ctx.fillStyle = 'rgba(28, 30, 28, 0.7)';
    ctx.fillRect(x + cell * 0.08, y + h * 0.5, w, h * 0.5);
    ctx.fillStyle = 'rgba(72, 58, 43, 0.98)';
    ctx.fillRect(x + cell * 0.12, y + h * 0.48, w - cell * 0.08, h * 0.52);
    ctx.strokeStyle = 'rgba(146, 122, 88, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + cell * 0.12, y + h * 0.48, w - cell * 0.08, h * 0.52);

    ctx.fillStyle = 'rgba(226, 240, 242, 0.9)';
    ctx.beginPath();
    ctx.moveTo(x - cell * 0.02, y + h * 0.5);
    ctx.lineTo(point.x, y - h * 0.2);
    ctx.lineTo(x + w + cell * 0.04, y + h * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(110, 138, 146, 0.5)';
    ctx.stroke();

    ctx.fillStyle = `rgba(255, 196, 104, ${0.7 + (this.animate ? 0.2 * Math.sin(this.time * 4) : 0)})`;
    ctx.fillRect(point.x - cell * 0.08, y + h * 0.62, cell * 0.16, cell * 0.13);
    ctx.strokeStyle = 'rgba(48, 34, 22, 0.8)';
    ctx.strokeRect(point.x - cell * 0.08, y + h * 0.62, cell * 0.16, cell * 0.13);

    ctx.strokeStyle = 'rgba(150, 220, 232, 0.36)';
    ctx.beginPath();
    ctx.arc(point.x, point.y, cell * 0.46, 0, TAU);
    ctx.stroke();
    if (cell >= 26) {
      ctx.fillStyle = 'rgba(198, 232, 238, 0.8)';
      ctx.font = `600 ${Math.max(6, Math.round(cell * 0.14))}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('ABRI', point.x, point.y - cell * 0.62);
    }
    ctx.restore();
  }

  /** A chart canister: parchment, folds and a red route. */
  drawArcticRelic(relic, pulse) {
    const { ctx } = this;
    const cell = this.camera.cell;
    const point = this.camera.toScreen(relic.col + 0.5, relic.row + 0.5);
    const bob = this.animate ? Math.sin(this.time * 3 + relic.col) * cell * 0.045 : 0;
    const y = point.y - cell * 0.08 + bob;
    const w = cell * 0.34;
    const h = cell * 0.42;

    const glow = ctx.createRadialGradient(point.x, y, 0, point.x, y, cell * 0.52);
    glow.addColorStop(0, `rgba(246, 222, 166, ${0.3 + pulse * 0.18})`);
    glow.addColorStop(1, 'rgba(246, 222, 166, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(point.x, y, cell * 0.52, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.translate(point.x, y);
    ctx.rotate(-0.08);
    ctx.fillStyle = 'rgba(226, 206, 160, 0.96)';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = 'rgba(110, 86, 52, 0.8)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-w / 2 + 0.5, -h / 2 + 0.5, w - 1, h - 1);
    ctx.strokeStyle = 'rgba(126, 100, 62, 0.55)';
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 2, -h * 0.08);
    ctx.lineTo(w / 2 - 2, -h * 0.14);
    ctx.moveTo(-w / 2 + 2, h * 0.16);
    ctx.lineTo(w / 2 - 2, h * 0.1);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(176, 58, 46, 0.9)';
    ctx.beginPath();
    ctx.moveTo(-w * 0.24, h * 0.28);
    ctx.lineTo(-w * 0.02, h * 0.02);
    ctx.lineTo(w * 0.2, -h * 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w * 0.2, -h * 0.2, Math.max(1.5, cell * 0.035), 0, TAU);
    ctx.fillStyle = 'rgba(176, 58, 46, 0.95)';
    ctx.fill();
    ctx.restore();
  }

  /** A barrier of packed ice and iron: it opens only with the charts. */
  drawArcticDoor(tile, pulse) {
    const { ctx } = this;
    const cell = this.camera.cell;
    const x = this.camera.x + tile.col * cell;
    const y = this.camera.y + tile.row * cell;

    ctx.save();
    ctx.fillStyle = 'rgba(120, 178, 194, 0.34)';
    ctx.fillRect(x + cell * 0.06, y + cell * 0.06, cell * 0.88, cell * 0.88);
    ctx.strokeStyle = `rgba(204, 240, 248, ${0.34 + pulse * 0.28})`;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + cell * 0.06 + 0.5, y + cell * 0.06 + 0.5, cell * 0.88 - 1, cell * 0.88 - 1);

    ctx.strokeStyle = 'rgba(232, 250, 253, 0.55)';
    for (let shard = 1; shard <= 3; shard += 1) {
      const sx = x + cell * (shard / 4);
      ctx.beginPath();
      ctx.moveTo(sx, y + cell * 0.12);
      ctx.lineTo(sx + cell * 0.06, y + cell * 0.5);
      ctx.lineTo(sx - cell * 0.03, y + cell * 0.88);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(22, 31, 33, 0.82)';
    ctx.fillRect(x + cell * 0.38, y + cell * 0.42, cell * 0.24, cell * 0.2);
    ctx.strokeStyle = `rgba(232, 196, 110, ${0.5 + pulse * 0.35})`;
    ctx.lineWidth = Math.max(1, cell * 0.04);
    ctx.strokeRect(x + cell * 0.38, y + cell * 0.42, cell * 0.24, cell * 0.2);
    ctx.beginPath();
    ctx.arc(x + cell * 0.5, y + cell * 0.42, cell * 0.08, Math.PI, 0);
    ctx.stroke();
    ctx.restore();
  }

  /** A crevasse shortcut: a black split in the snow with a cold rim. */
  drawArcticCrevasse(tile, kind = 'out') {
    const { ctx } = this;
    const cell = this.camera.cell;
    const point = this.camera.toScreen(tile.col + 0.5, tile.row + 0.5);
    const beat = this.animate ? 0.5 + 0.5 * Math.sin(this.time * 2.2) : 0.7;
    const bright = kind === 'in' ? 0.4 + beat * 0.22 : 0.18 + beat * 0.1;
    const w = cell * 0.7;
    const h = cell * 0.46;

    ctx.save();
    ctx.fillStyle = 'rgba(4, 18, 25, 0.92)';
    ctx.beginPath();
    ctx.ellipse(point.x, point.y, w * 0.48, h * 0.46, 0.06, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = `rgba(140, 214, 230, ${bright})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(point.x, point.y, w * 0.48, h * 0.46, 0.06, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(224, 244, 248, 0.4)';
    ctx.beginPath();
    ctx.moveTo(point.x - w * 0.34, point.y - h * 0.1);
    ctx.lineTo(point.x - w * 0.1, point.y + h * 0.16);
    ctx.lineTo(point.x + w * 0.16, point.y - h * 0.04);
    ctx.stroke();
    ctx.restore();
  }

  /** Snowstorm overlay: a white curtain, drifting snow and a cold vignette. */
  drawArcticWeather() {
    const objective = this.objective;
    if (!objective?.storm) return;
    const active = objective.stormActive();
    const warning = objective.stormWarning();
    if (!active && !warning) return;

    const { ctx } = this;
    const animate = this.animate;
    const time = animate ? this.time : 0;
    const cell = this.camera.cell || 1;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';

    if (active) {
      // A cold curtain first; the flakes then drift across it in two depths.
      ctx.fillStyle = 'rgba(205, 225, 230, 0.28)';
      ctx.fillRect(0, 0, this.width, this.height);

      const layers = [
        { count: 60, speed: 0.34, size: 0.55, alpha: 0.54, phase: 0 },
        { count: 44, speed: 0.62, size: 1, alpha: 0.76, phase: 1.7 },
        { count: 24, speed: 0.9, size: 1.45, alpha: 0.54, phase: 3.1 },
      ];
      for (const layer of layers) {
        ctx.fillStyle = `rgba(247, 253, 254, ${layer.alpha})`;
        for (let flake = 0; flake < layer.count; flake += 1) {
          const seed = flake * 137 + layer.phase * 211;
          const x = ((seed * 3.7 + time * (18 + layer.speed * 18)) % (this.width + 80)) - 40;
          const sway = Math.sin(time * layer.speed + seed) * cell * 0.45;
          const y = ((seed * 7.3 + time * (24 + layer.speed * 34)) % (this.height + 60)) - 30;
          const radius = Math.max(0.7, cell * 0.055 * layer.size);
          ctx.beginPath();
          ctx.arc(x + sway, y, radius, 0, TAU);
          ctx.fill();
        }
      }

      // A thin horizontal gust band; no diagonal rain-like streaks.
      const gust = ctx.createLinearGradient(0, this.height * 0.42, 0, this.height * 0.72);
      gust.addColorStop(0, 'rgba(246, 252, 253, 0)');
      gust.addColorStop(0.5, 'rgba(246, 252, 253, 0.12)');
      gust.addColorStop(1, 'rgba(246, 252, 253, 0)');
      ctx.fillStyle = gust;
      ctx.fillRect(0, this.height * 0.36, this.width, this.height * 0.42);

      const vignette = ctx.createRadialGradient(
        this.width / 2,
        this.height / 2,
        Math.min(this.width, this.height) * 0.22,
        this.width / 2,
        this.height / 2,
        Math.max(this.width, this.height) * 0.72,
      );
      vignette.addColorStop(0, 'rgba(224, 240, 244, 0)');
      vignette.addColorStop(1, 'rgba(196, 218, 225, 0.4)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, this.width, this.height);
    } else {
      // The warning is a sparse ground drift: enough to read the sky, not a
      // whiteout. The flakes share the active storm's seed pattern.
      ctx.fillStyle = 'rgba(240, 250, 252, 0.22)';
      for (let flake = 0; flake < 30; flake += 1) {
        const seed = flake * 191;
        const x = ((seed * 2.3 + time * 16) % (this.width + 70)) - 35;
        const y = ((seed * 5.1 + time * 20) % (this.height + 50)) - 25;
        const radius = Math.max(0.6, cell * 0.045 * (0.55 + (flake % 3) * 0.18));
        ctx.beginPath();
        ctx.arc(x + Math.sin(time * 0.35 + seed) * cell * 0.3, y, radius, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  /** A short blue splash when a thin-ice patch gives way. */
  thinIceBreakEffect(x, y) {
    const sparks = Array.from({ length: 10 }, (_, index) => {
      const angle = (index / 10) * TAU + Math.random() * 0.3;
      const speed = 0.7 + Math.random() * 1.8;
      return {
        x: 0,
        y: 0,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.2,
        size: 1 + Math.floor(Math.random() * 2),
      };
    });
    this.effects.push({ x, y, life: 0, ttl: 0.65, kind: 'ice', sparks });
    this.flash = Math.max(this.flash, 0.12);
  }

  drawScreenEffects() {
    const { ctx } = this;

    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255, 226, 170, ${this.flash * 0.16})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    if (this.damage > 0) {
      const radius = Math.max(this.width, this.height) * 0.78;
      const gradient = ctx.createRadialGradient(
        this.width / 2,
        this.height / 2,
        radius * 0.32,
        this.width / 2,
        this.height / 2,
        radius,
      );
      gradient.addColorStop(0, 'rgba(120, 12, 22, 0)');
      gradient.addColorStop(1, `rgba(134, 18, 27, ${this.damage * 0.42})`);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  destroy() {
    window.removeEventListener('resize', this.onResize);
  }
}
