/**
 * Additional modes: Endless Hunt and the Daily Challenge.
 *
 * This module is deliberately pure. It owns arena choices, deterministic daily
 * generation, scoring and the shape of the local mode save, while the Game
 * reuses the campaign's maze, objective, AI, rendering and input systems. No
 * network or account is involved: every record is local to this device.
 */

export const MODE_IDS = Object.freeze(['campaign', 'endless', 'daily']);

export const ENDLESS_ARENAS = Object.freeze([
  Object.freeze({
    id: 'dedale',
    mapId: 'dedale',
    theme: 'village',
    label: 'Le Dédale',
    copy: 'Des ruelles sans fin, taillées pour perdre Victor — et pour vous y perdre.',
    objective: Object.freeze({ kind: 'crypt', relics: 0, doors: 0, hazards: 0, passages: 0 }),
  }),
  Object.freeze({
    id: 'plainpalais',
    mapId: 'cemetery-2',
    theme: 'cemetery',
    label: 'Plainpalais',
    copy: 'Les allées des tombes. Les lanternes des sentinelles découpent la brume.',
    objective: Object.freeze({ kind: 'crypt', relics: 0, doors: 0, hazards: 7, passages: 1 }),
  }),
  Object.freeze({
    id: 'atelier',
    mapId: 'laboratory-2',
    theme: 'laboratory',
    label: 'L’atelier',
    copy: 'Les halls d’Ingolstadt. Le courant pulse, les machines écoutent.',
    objective: Object.freeze({ kind: 'crypt', relics: 0, doors: 0, currents: 10 }),
  }),
  Object.freeze({
    id: 'mer-de-glace',
    mapId: 'arctic-2',
    theme: 'arctic',
    label: 'La mer de glace',
    copy: 'La neige ouvre la vue puis la referme. Les abris sont rares, le froid patient.',
    objective: Object.freeze({
      kind: 'arctic',
      relics: 0,
      doors: 0,
      ice: 18,
      thinIce: 6,
      shelters: 3,
      storm: Object.freeze({ period: 19, active: 5, warning: 3 }),
    }),
  }),
]);

/**
 * Endless pressure comes from more patrols, longer sight and shorter recovery,
 * not from a flat speed multiplier. Tiers are thresholds in survival seconds.
 */
export const ENDLESS_TIERS = Object.freeze([
  Object.freeze({
    at: 0,
    guards: 1,
    speed: 0.94,
    sight: 0.9,
    hearing: 0.9,
    memory: 0.85,
    pause: 1.2,
    label: 'La nuit s’installe',
  }),
  Object.freeze({
    at: 35,
    guards: 2,
    speed: 1,
    sight: 1,
    hearing: 1,
    memory: 1,
    pause: 1.05,
    label: 'Les pas se rapprochent',
  }),
  Object.freeze({
    at: 80,
    guards: 3,
    speed: 1.07,
    sight: 1.1,
    hearing: 1.08,
    memory: 1.1,
    pause: 0.9,
    label: 'La meute se déploie',
  }),
  Object.freeze({
    at: 135,
    guards: 3,
    speed: 1.14,
    sight: 1.2,
    hearing: 1.16,
    memory: 1.2,
    pause: 0.78,
    label: 'Plus de répit',
  }),
  Object.freeze({
    at: 210,
    guards: 3,
    speed: 1.22,
    sight: 1.3,
    hearing: 1.24,
    memory: 1.3,
    pause: 0.68,
    label: 'La fin de la nuit',
  }),
]);

/** Endless runs are scored by time and by the enemies that actually found you. */
export const ENDLESS_SCORE = Object.freeze({
  perSecond: 10,
  perEncounter: 25,
  maxCountedSeconds: 1800,
  minimumCountedMs: 5000,
});

export function endlessTierFor(elapsedMs = 0) {
  const seconds = Math.max(0, Number(elapsedMs) || 0) / 1000;
  let tier = ENDLESS_TIERS[0];
  for (const candidate of ENDLESS_TIERS) {
    if (seconds >= candidate.at) tier = candidate;
  }
  return tier;
}

export function endlessScore(elapsedMs = 0, encounters = 0) {
  const safeMs = Math.max(0, Number(elapsedMs) || 0);
  if (safeMs < ENDLESS_SCORE.minimumCountedMs) return 0;
  const seconds = Math.min(
    ENDLESS_SCORE.maxCountedSeconds,
    Math.floor(safeMs / 1000),
  );
  const unique = Math.min(99, Math.max(0, Math.floor(Number(encounters) || 0)));
  return seconds * ENDLESS_SCORE.perSecond + unique * ENDLESS_SCORE.perEncounter;
}

/** A new personal best is the only run that pays XP, so replays cannot farm it. */
export function endlessXpFor(score = 0, isBest = false, elapsedMs = 0) {
  if (!isBest || (Number(elapsedMs) || 0) < ENDLESS_SCORE.minimumCountedMs) return 0;
  return Math.min(180, 20 + Math.floor(Math.max(0, Number(score) || 0) / 12));
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC is the common clock; the browser never decides which challenge is live. */
export function dailyKey(date = new Date()) {
  const time = date instanceof Date ? date.getTime() : Number(date);
  const safe = Number.isFinite(time) ? time : Date.now();
  return new Date(safe).toISOString().slice(0, 10);
}

export function dailyResetAt(date = new Date()) {
  const time = date instanceof Date ? date.getTime() : Number(date);
  const safe = Number.isFinite(time) ? time : Date.now();
  return Math.floor(safe / DAY_MS) * DAY_MS + DAY_MS;
}

function hashSeed(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash || 0x9e3779b9;
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const DAILY_ARENAS = Object.freeze([
  Object.freeze({ mapId: 'cemetery-1', theme: 'cemetery', label: 'Plainpalais' }),
  Object.freeze({ mapId: 'laboratory-2', theme: 'laboratory', label: 'Ingolstadt' }),
  Object.freeze({ mapId: 'arctic-1', theme: 'arctic', label: 'La mer de glace' }),
  Object.freeze({ mapId: 'village-2', theme: 'village', label: 'Le Village' }),
  Object.freeze({ mapId: 'dedale', theme: 'village', label: 'Le Dédale' }),
]);

const DAILY_TYPES = Object.freeze(['escape', 'collect', 'survive']);
const DAILY_DIFFICULTIES = Object.freeze(['easy', 'normal', 'hard']);
const DAILY_TYPE_COPY = Object.freeze({
  escape: {
    title: 'Franchir la nuit',
    goal: 'Rassemblez les indices, puis franchissez la porte avant la limite.',
    rule: 'Score : temps restant × 15 + indices × 50.',
  },
  collect: {
    title: 'La cueillette des ombres',
    goal: 'Rassemblez tous les indices avant la limite.',
    rule: 'Score : temps restant × 15 + indices × 50.',
  },
  survive: {
    title: 'Tenir jusqu’à l’aube',
    goal: 'Survivez au temps imposé sans être touché.',
    rule: 'Score : secondes survécues × 20.',
  },
});

/**
 * One immutable challenge per UTC day. The same date always produces the same
 * map, difficulty, objective, limits and scoring rule.
 */
export function dailyChallengeFor(date = new Date()) {
  const key = dailyKey(date);
  const rng = seededRandom(hashSeed(`frankenstein-daily:${key}`));
  const arena = DAILY_ARENAS[Math.floor(rng() * DAILY_ARENAS.length)];
  const difficulty = DAILY_DIFFICULTIES[Math.floor(rng() * DAILY_DIFFICULTIES.length)];
  const type = DAILY_TYPES[Math.floor(rng() * DAILY_TYPES.length)];
  const copy = DAILY_TYPE_COPY[type];

  const relics = type === 'survive' ? 0 : type === 'collect' ? 4 : 2 + Math.floor(rng() * 2);
  const doors = type === 'escape' ? 1 : 0;
  const guards = type === 'survive' ? 2 : 1;
  const limitMs = type === 'survive' ? 60000 : type === 'collect' ? 90000 : 150000;
  const objectives = {
    kind: arena.theme === 'arctic' ? 'arctic' : 'crypt',
    relics,
    doors,
    hazards: arena.theme === 'cemetery' ? 7 : 0,
    passages: arena.theme === 'cemetery' ? 1 : 0,
    currents: arena.theme === 'laboratory' ? 9 : 0,
    ice: arena.theme === 'arctic' ? 11 : 0,
    thinIce: arena.theme === 'arctic' ? 4 : 0,
    shelters: arena.theme === 'arctic' ? 3 : 0,
    storm:
      arena.theme === 'arctic'
        ? {
            period: 18 + Math.floor(rng() * 4),
            active: 4 + Math.floor(rng() * 2),
            warning: 3,
          }
        : null,
    guards,
    relicLabel: 'indice',
    relicPlural: 'indices',
    title: copy.title,
    copy: copy.goal,
  };

  return Object.freeze({
    key,
    seed: hashSeed(`frankenstein-daily:${key}`),
    arena,
    mapId: arena.mapId,
    theme: arena.theme,
    arenaLabel: arena.label,
    difficulty,
    type,
    title: copy.title,
    goal: copy.goal,
    scoreRule: copy.rule,
    objectives: Object.freeze(objectives),
    relics,
    doors,
    guards,
    limitMs,
    surviveMs: type === 'survive' ? limitMs : 0,
    rewardXp: 120 + DAILY_DIFFICULTIES.indexOf(difficulty) * 40,
    localOnly: true,
  });
}

export function dailyScore({ type = 'escape', timeMs = 0, relics = 0, limitMs = 0 } = {}) {
  const seconds = Math.max(0, Number(timeMs) || 0) / 1000;
  if (type === 'survive') return Math.floor(seconds * 20);
  const remaining = Math.max(0, (Number(limitMs) || 0) / 1000 - seconds);
  return Math.round(remaining * 15 + Math.max(0, Number(relics) || 0) * 50);
}

export function emptyModeState() {
  return {
    endless: { bestScore: 0, bestTimeMs: 0, runs: 0, lastScore: 0 },
    daily: { records: {}, completions: 0 },
  };
}

/** Tolerant reader: a hand-edited or older cookie cannot break a mode. */
export function normalizeModeState(value) {
  const base = emptyModeState();
  if (!value || typeof value !== 'object') return base;

  const endless = value.endless && typeof value.endless === 'object' ? value.endless : {};
  base.endless.bestScore =
    Number.isFinite(endless.bestScore) && endless.bestScore > 0
      ? Math.min(999999, Math.floor(endless.bestScore))
      : 0;
  base.endless.bestTimeMs =
    Number.isFinite(endless.bestTimeMs) && endless.bestTimeMs > 0
      ? Math.min(86400000, Math.round(endless.bestTimeMs))
      : 0;
  base.endless.runs =
    Number.isFinite(endless.runs) && endless.runs > 0 ? Math.min(99999, Math.floor(endless.runs)) : 0;
  base.endless.lastScore =
    Number.isFinite(endless.lastScore) && endless.lastScore > 0
      ? Math.min(999999, Math.floor(endless.lastScore))
      : 0;

  const daily = value.daily && typeof value.daily === 'object' ? value.daily : {};
  const records = daily.records && typeof daily.records === 'object' ? daily.records : {};
  for (const [key, record] of Object.entries(records)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    if (!record || typeof record !== 'object' || !record.completed) continue;
    const score = Number(record.score);
    const timeMs = Number(record.timeMs);
    if (!Number.isFinite(score) || score < 0) continue;
    if (!Number.isFinite(timeMs) || timeMs < 0) continue;
    base.daily.records[key] = {
      completed: true,
      score: Math.min(999999, Math.floor(score)),
      timeMs: Math.min(86400000, Math.round(timeMs)),
      at: typeof record.at === 'string' ? record.at : '',
    };
  }
  base.daily.completions = Object.keys(base.daily.records).length;
  return base;
}

export function endlessPersonalBest(state) {
  const safe = normalizeModeState(state);
  return { score: safe.endless.bestScore, timeMs: safe.endless.bestTimeMs };
}

/**
 * Pick an arena deterministically from the number of previous runs. The menu
 * advertises this as a rotation, not a hidden random draw.
 */
export function endlessArenaForRun(runNumber = 0) {
  const index = Math.abs(Math.floor(Number(runNumber) || 0)) % ENDLESS_ARENAS.length;
  return ENDLESS_ARENAS[index];
}
