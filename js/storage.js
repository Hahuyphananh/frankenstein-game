/**
 * Guarded, offline persistence. Settings, the player's name, chapter progress
 * and the per-difficulty records are stored in cookies; old localStorage data
 * is read once and migrated so existing local records are not lost.
 */

import {
  COSMETICS_COOKIE,
  DEFAULT_SETTINGS,
  DIFFICULTY_ORDER,
  LEADERBOARD_COOKIE_PREFIX,
  LEADERBOARD_LIMIT,
  LEGACY_LEADERBOARD_KEY,
  LEGACY_SETTINGS_KEY,
  MODE_COOKIE,
  PLAYER_NAME_COOKIE,
  PROGRESS_COOKIE,
  REWARDS_COOKIE,
  RUN_BOARD_ID,
  SETTINGS_COOKIE,
  TUTORIAL_COOKIE,
  isDifficulty,
  sanitizePlayerName,
} from './config.js';
import { applyChapterWin, applyModeRewards, normalizeRewards } from './rewards.js';
import { normalizeCosmetics } from './cosmetics.js';
import { endlessXpFor, normalizeModeState } from './modes.js';

const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function cookieSuffix() {
  const secure =
    typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
  return `Max-Age=${COOKIE_MAX_AGE}; Path=/; SameSite=Lax${secure}`;
}

function readCookie(name) {
  try {
    if (typeof document === 'undefined' || typeof document.cookie !== 'string') return null;
    const prefix = `${name}=`;
    const part = document.cookie.split('; ').find((entry) => entry.startsWith(prefix));
    return part ? decodeURIComponent(part.slice(prefix.length)) : null;
  } catch (error) {
    console.warn('[FRANKENSTEIN] Cookie could not be read.', error);
    return null;
  }
}

function writeCookie(name, value) {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; ${cookieSuffix()}`;
    return true;
  } catch (error) {
    console.warn('[FRANKENSTEIN] Cookie could not be saved.', error);
    return false;
  }
}

function readLegacyStorage(key) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function leaderboardCookie(difficulty) {
  return `${LEADERBOARD_COOKIE_PREFIX}${difficulty}`;
}

export function loadSettings() {
  const raw = readCookie(SETTINGS_COOKIE) ?? readLegacyStorage(LEGACY_SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_SETTINGS };

  try {
    const parsed = JSON.parse(raw);
    const settings = {
      difficulty: isDifficulty(parsed?.difficulty)
        ? parsed.difficulty
        : DEFAULT_SETTINGS.difficulty,
      sound: typeof parsed?.sound === 'boolean' ? parsed.sound : DEFAULT_SETTINGS.sound,
    };
    if (readCookie(SETTINGS_COOKIE) === null) saveSettings(settings);
    return settings;
  } catch (error) {
    console.warn('[FRANKENSTEIN] Settings could not be read, using defaults.', error);
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  writeCookie(
    SETTINGS_COOKIE,
    JSON.stringify({
      difficulty: settings.difficulty,
      sound: settings.sound,
    }),
  );
}

/** Null means no name has been saved yet, so the game should ask before playing. */
export function loadPlayerName() {
  const raw = readCookie(PLAYER_NAME_COOKIE);
  if (!raw) return null;
  return sanitizePlayerName(raw);
}

export function savePlayerName(name) {
  const safeName = sanitizePlayerName(name);
  writeCookie(PLAYER_NAME_COOKIE, safeName);
  return safeName;
}

/**
 * Onboarding state. Null means the player has never been shown the tutorial,
 * which is the only case in which it starts automatically.
 */
export function loadTutorialState() {
  const raw = readCookie(TUTORIAL_COOKIE);
  return raw === 'done' || raw === 'skipped' ? raw : null;
}

export function saveTutorialState(state) {
  if (state !== 'done' && state !== 'skipped') return false;
  return writeCookie(TUTORIAL_COOKIE, state);
}

/** "Rejouer le tutoriel" forgets the completion so the next run shows it. */
export function clearTutorialState() {
  try {
    document.cookie = `${TUTORIAL_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
    return true;
  } catch {
    return false;
  }
}

function cleanText(value, maxLength = 80) {
  return typeof value === 'string' ? value.slice(0, maxLength) : '';
}

/** One validated, immutable leaderboard entry. */
export function normalizeLeaderboardEntry(entry) {
  if (!entry || !isDifficulty(entry.difficulty)) return null;
  const timeMs = Number(entry.timeMs);
  const at = cleanText(entry.at, 40);
  if (!Number.isFinite(timeMs) || timeMs <= 0 || !Number.isFinite(Date.parse(at))) {
    return null;
  }

  // Older entries were recorded before Chapter II existed; they are village
  // records and must keep competing only against other village records.
  const chapterId = cleanText(entry.chapterId, 40) || 'village';

  return Object.freeze({
    difficulty: entry.difficulty,
    chapterId,
    chapterLabel: cleanText(entry.chapterLabel, 80),
    timeMs: Math.round(timeMs),
    name: sanitizePlayerName(entry.name),
    characterId: cleanText(entry.characterId, 40),
    characterName: cleanText(entry.characterName, 80),
    mapId: cleanText(entry.mapId, 40),
    mapLabel: cleanText(entry.mapLabel, 80),
    at,
  });
}

function compareRuns(a, b) {
  return a.timeMs - b.timeMs || a.at.localeCompare(b.at);
}

/** Board order: every difficulty, then each chapter, then the whole run. */
const CHAPTER_BOARD_ORDER = Object.freeze([
  'village',
  'cemetery',
  'laboratory',
  'arctic',
  RUN_BOARD_ID,
]);

const boardKey = (difficulty, chapterId) => `${difficulty}:${chapterId}`;

/** Keep the fastest five entries for each difficulty and chapter board. */
export function normalizeLeaderboard(value) {
  const entries = Array.isArray(value)
    ? value.map(normalizeLeaderboardEntry).filter(Boolean)
    : [];

  const boards = new Map();
  for (const entry of entries) {
    const key = boardKey(entry.difficulty, entry.chapterId);
    if (!boards.has(key)) boards.set(key, []);
    boards.get(key).push(entry);
  }

  const keys = DIFFICULTY_ORDER.flatMap((difficulty) =>
    CHAPTER_BOARD_ORDER.map((chapterId) => boardKey(difficulty, chapterId)),
  );
  for (const key of boards.keys()) if (!keys.includes(key)) keys.push(key);

  return keys.flatMap((key) =>
    (boards.get(key) ?? []).sort(compareRuns).slice(0, LEADERBOARD_LIMIT),
  );
}

/**
 * Insert a run and return the stored entry plus its rank on its difficulty
 * board. A run outside the top five is returned with rank 0 and is not stored.
 */
export function insertLeaderboardRun(runs, run, limit = LEADERBOARD_LIMIT) {
  const existing = normalizeLeaderboard(runs);
  const entry = normalizeLeaderboardEntry(run);
  if (!entry) {
    return { runs: existing, rank: 0, isBest: false, entry: null };
  }

  const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : LEADERBOARD_LIMIT;
  const isSameBoard = (candidate) =>
    candidate.difficulty === entry.difficulty && candidate.chapterId === entry.chapterId;
  const sameBoard = [...existing.filter(isSameBoard), entry]
    .sort(compareRuns)
    .slice(0, safeLimit);
  const rank = sameBoard.indexOf(entry) + 1;
  const next = [...existing.filter((candidate) => !isSameBoard(candidate)), ...sameBoard];

  return {
    runs: normalizeLeaderboard(next),
    rank,
    isBest: rank === 1,
    entry: rank > 0 ? entry : null,
  };
}

export function loadLeaderboard() {
  let foundCookie = false;
  const entries = [];

  for (const difficulty of DIFFICULTY_ORDER) {
    const raw = readCookie(leaderboardCookie(difficulty));
    if (raw === null) continue;
    foundCookie = true;
    if (!raw) continue;

    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) entries.push(...parsed);
    } catch (error) {
      console.warn(`[FRANKENSTEIN] ${difficulty} records could not be read.`, error);
    }
  }

  // Old boards are deliberately not migrated: the story run is timed as one
  // run now, so every earlier time is incomparable and the table starts empty.
  return normalizeLeaderboard(entries);
}

export function saveLeaderboard(runs) {
  const normalized = normalizeLeaderboard(runs);
  for (const difficulty of DIFFICULTY_ORDER) {
    writeCookie(
      leaderboardCookie(difficulty),
      JSON.stringify(normalized.filter((entry) => entry.difficulty === difficulty)),
    );
  }
}

export function recordLeaderboardRun(run) {
  const result = insertLeaderboardRun(loadLeaderboard(), run);
  if (result.entry) saveLeaderboard(result.runs);
  return result;
}

/** "Effacer les records": every local time and mode best starts over. */
export function clearLeaderboard() {
  saveLeaderboard([]);
  try {
    // Expire the retired board versions too, so "purge" really removes them.
    for (const difficulty of DIFFICULTY_ORDER) {
      document.cookie = `frankenstein_leaderboard_v2_${difficulty}=; Max-Age=0; Path=/; SameSite=Lax`;
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(LEGACY_LEADERBOARD_KEY);
    }
  } catch {
    // A blocked localStorage is not a reason to fail the reset.
  }
  return loadLeaderboard();
}

/** Wipe the Endless bests, keeping the rest of the save untouched. */
export function clearModeRecords() {
  const mode = loadModeState();
  mode.endless = { bestScore: 0, bestTimeMs: 0, runs: 0, lastScore: 0 };
  saveModeState(mode);
  return mode;
}

/** Fastest stored time for one difficulty and chapter, for the HUD race. */
export function fastestTimeForDifficulty(runs, difficulty, chapterId = 'village') {
  const entries = normalizeLeaderboard(runs).filter(
    (entry) => entry.difficulty === difficulty && entry.chapterId === chapterId,
  );
  return entries.length ? entries[0].timeMs : null;
}

/**
 * Chapter completion, the campaign's only progression state. It is stored
 * beside the records and survived the Chapter II update: an existing save
 * simply has no completed chapter yet.
 */
export function loadProgress() {
  const raw = readCookie(PROGRESS_COOKIE);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((value) => typeof value === 'string' && value.length <= 40)
      .slice(0, 12);
  } catch {
    return [];
  }
}

export function saveProgress(chapters) {
  return writeCookie(PROGRESS_COOKIE, JSON.stringify(chapters));
}

/* ------------------------------------------------------------- rewards */

export function loadRewards() {
  const raw = readCookie(REWARDS_COOKIE);
  if (!raw) return normalizeRewards(null);
  try {
    return normalizeRewards(JSON.parse(raw));
  } catch {
    return normalizeRewards(null);
  }
}

export function saveRewards(rewards) {
  return writeCookie(REWARDS_COOKIE, JSON.stringify(normalizeRewards(rewards)));
}

/** Award one chapter win and persist XP/achievements atomically. */
export function awardChapterWin(event = {}) {
  const result = applyChapterWin(loadRewards(), event);
  saveRewards(result.rewards);
  return result;
}

/* --------------------------------------------------------------- modes */

export function loadModeState() {
  const raw = readCookie(MODE_COOKIE);
  if (!raw) return normalizeModeState(null);
  try {
    return normalizeModeState(JSON.parse(raw));
  } catch {
    return normalizeModeState(null);
  }
}

export function saveModeState(state) {
  return writeCookie(MODE_COOKIE, JSON.stringify(normalizeModeState(state)));
}

/**
 * Endless XP is paid only for a new personal best, and never for a run under
 * five seconds. This removes the obvious restart-farming loop.
 */
export function recordEndlessRun({ score = 0, timeMs = 0, encounters = 0 } = {}) {
  const mode = loadModeState();
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  const safeTime = Number.isFinite(timeMs) ? Math.max(0, Math.round(timeMs)) : 0;
  const counted = safeTime >= 5000;
  const isBest = counted && safeScore > mode.endless.bestScore;

  mode.endless.runs += 1;
  mode.endless.lastScore = safeScore;
  if (isBest) {
    mode.endless.bestScore = safeScore;
    mode.endless.bestTimeMs = safeTime;
  }
  saveModeState(mode);

  const achievementIds = [];
  if (safeTime >= 60000) achievementIds.push('endless-60');
  if (safeTime >= 180000) achievementIds.push('endless-180');
  const xp = endlessXpFor(safeScore, isBest, safeTime);
  const award = applyModeRewards(loadRewards(), { xp, achievementIds });
  saveRewards(award.rewards);

  return {
    mode,
    isBest,
    counted,
    encounters: Math.max(0, Math.floor(Number(encounters) || 0)),
    xpGained: award.xpGained,
    newAchievements: award.newAchievements,
    totalXp: award.totalXp,
    bestScore: mode.endless.bestScore,
    bestTimeMs: mode.endless.bestTimeMs,
  };
}

/**
 * A daily record is local by design. Only the first completion of a UTC day
 * pays XP; later attempts still update the local best score and time.
 */
export function recordDailyRun({
  key,
  score = 0,
  timeMs = 0,
  rewardXp = 0,
} = {}) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    return { mode: loadModeState(), isBest: false, firstCompletion: false, xpGained: 0, newAchievements: [], totalXp: loadRewards().xp };
  }

  const mode = loadModeState();
  const previous = mode.daily.records[key];
  const firstCompletion = !previous?.completed;
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  const safeTime = Number.isFinite(timeMs) ? Math.max(0, Math.round(timeMs)) : 0;
  const isBest = !previous || safeScore > previous.score;

  if (isBest || firstCompletion) {
    mode.daily.records[key] = {
      completed: true,
      score: isBest ? safeScore : previous.score,
      timeMs: isBest ? safeTime : previous.timeMs,
      at: new Date().toISOString(),
    };
  }
  mode.daily.completions = Object.keys(mode.daily.records).length;
  saveModeState(mode);

  const achievementIds = [];
  if (firstCompletion) achievementIds.push('daily-first');
  if (mode.daily.completions >= 5) achievementIds.push('daily-five');
  const xp = firstCompletion ? Math.max(0, Math.min(300, Math.floor(Number(rewardXp) || 0))) : 0;
  const award = applyModeRewards(loadRewards(), { xp, achievementIds });
  saveRewards(award.rewards);

  return {
    mode,
    isBest,
    firstCompletion,
    xpGained: award.xpGained,
    newAchievements: award.newAchievements,
    totalXp: award.totalXp,
    bestScore: mode.daily.records[key]?.score ?? 0,
    completions: mode.daily.completions,
  };
}

/* ------------------------------------------------------------ cosmetics */

export function loadCosmetics() {
  const raw = readCookie(COSMETICS_COOKIE);
  if (!raw) return normalizeCosmetics(null);
  try {
    return normalizeCosmetics(JSON.parse(raw));
  } catch {
    return normalizeCosmetics(null);
  }
}

export function saveCosmetics(state) {
  return writeCookie(COSMETICS_COOKIE, JSON.stringify(normalizeCosmetics(state)));
}

/** Mark a chapter finished; firstTime tells the result card it is new. */
export function markChapterComplete(chapterId) {
  const safeId = typeof chapterId === 'string' && chapterId ? chapterId : 'village';
  const completed = loadProgress();
  const firstTime = !completed.includes(safeId);
  if (firstTime) {
    completed.push(safeId);
    saveProgress(completed);
  }
  return { chapterId: safeId, firstTime, completed };
}
