/**
 * Campaign rewards: XP per chapter, permanent achievements and campaign
 * counters. Pure data and pure functions, so storage.js owns the cookie and
 * the result screen only has to render what comes back.
 *
 * XP is awarded once at full value for a chapter's first completion; replaying
 * a chapter is still worth a small amount so a long session is never wasted.
 */

export const CHAPTER_XP = Object.freeze({
  village: 200,
  cemetery: 250,
  laboratory: 300,
  arctic: 350,
});

export const CAMPAIGN_XP = 500;

const DIFFICULTY_XP = Object.freeze({
  easy: 0.8,
  normal: 1,
  hard: 1.3,
});

export const ACHIEVEMENTS = Object.freeze([
  Object.freeze({
    id: 'chapter-village',
    label: 'La première nuit',
    copy: 'Terminer le Chapitre I · Le Village.',
    xp: 0,
  }),
  Object.freeze({
    id: 'chapter-cemetery',
    label: 'Plainpalais',
    copy: 'Terminer le Chapitre II · Le Cimetière.',
    xp: 0,
  }),
  Object.freeze({
    id: 'chapter-laboratory',
    label: 'Ingolstadt',
    copy: 'Terminer le Chapitre III · Le Laboratoire.',
    xp: 0,
  }),
  Object.freeze({
    id: 'chapter-arctic',
    label: 'La mer de glace',
    copy: 'Terminer le Chapitre IV · L’Arctique.',
    xp: 0,
  }),
  Object.freeze({
    id: 'campaign',
    label: 'Jusqu’aux glaces',
    copy: 'Terminer les quatre chapitres de la campagne.',
    xp: 0,
  }),
  Object.freeze({
    id: 'campaign-hard',
    label: 'Sans pitié',
    copy: 'Terminer la campagne en Difficile.',
    xp: 0,
  }),
  Object.freeze({
    id: 'endless-60',
    label: 'La bête tient',
    copy: 'Survivre une minute dans la Chasse sans fin.',
    xp: 0,
  }),
  Object.freeze({
    id: 'endless-180',
    label: 'Trois minutes dans la nuit',
    copy: 'Survivre trois minutes dans la Chasse sans fin.',
    xp: 0,
  }),
  Object.freeze({
    id: 'daily-first',
    label: 'Le jour et la nuit',
    copy: 'Terminer un Défi du jour.',
    xp: 0,
  }),
  Object.freeze({
    id: 'daily-five',
    label: 'Cinq nuits, cinq défis',
    copy: 'Terminer cinq Défis du jour différents.',
    xp: 0,
  }),
]);

const KNOWN_ACHIEVEMENTS = new Set(ACHIEVEMENTS.map((entry) => entry.id));
const ALL_CHAPTERS = Object.freeze(Object.keys(CHAPTER_XP));

const clampCount = (value) =>
  Number.isFinite(value) && value > 0 ? Math.min(999, Math.floor(value)) : 0;

export function emptyRewards() {
  return {
    xp: 0,
    completed: {},
    achievements: {},
    campaigns: 0,
    bestCampaignMs: null,
  };
}

/** Tolerant reader: an older or hand-edited cookie never breaks a run. */
export function normalizeRewards(value) {
  const base = emptyRewards();
  if (!value || typeof value !== 'object') return base;

  base.xp = clampCount(value.xp);
  base.campaigns = clampCount(value.campaigns);
  if (Number.isFinite(value.bestCampaignMs) && value.bestCampaignMs > 0) {
    base.bestCampaignMs = Math.round(value.bestCampaignMs);
  }

  const completed = value.completed && typeof value.completed === 'object' ? value.completed : {};
  for (const id of ALL_CHAPTERS) {
    if (completed[id]) base.completed[id] = true;
  }

  const achievements =
    value.achievements && typeof value.achievements === 'object' ? value.achievements : {};
  for (const [id, at] of Object.entries(achievements)) {
    if (!KNOWN_ACHIEVEMENTS.has(id)) continue;
    base.achievements[id] = typeof at === 'string' ? at : new Date().toISOString();
  }

  return base;
}

export function achievementById(id) {
  return ACHIEVEMENTS.find((entry) => entry.id === id) ?? null;
}

/**
 * Apply one chapter win. Returns the new state plus what changed, so the
 * result screen can say "+250 XP" and list only the achievements earned now.
 */
export function applyChapterWin(rewards, event = {}) {
  const state = normalizeRewards(rewards);
  const chapterId = event.chapterId ?? 'village';
  const multiplier = DIFFICULTY_XP[event.difficulty] ?? 1;
  const first = !state.completed[chapterId];
  const base = CHAPTER_XP[chapterId] ?? 0;
  let xpGained = Math.round(base * multiplier * (first ? 1 : 0.25));

  const newAchievements = [];
  const award = (id) => {
    if (state.achievements[id]) return;
    const definition = achievementById(id);
    if (!definition) return;
    state.achievements[id] = new Date().toISOString();
    newAchievements.push(definition);
  };

  state.completed[chapterId] = true;
  award(`chapter-${chapterId}`);

  const campaignFinal = Boolean(event.isCampaignFinal);
  if (campaignFinal) {
    const firstCampaign = state.campaigns === 0;
    state.campaigns += 1;
    if (firstCampaign) xpGained += CAMPAIGN_XP;
    if (Number.isFinite(event.campaignTimeMs) && event.campaignTimeMs > 0) {
      state.bestCampaignMs = state.bestCampaignMs
        ? Math.min(state.bestCampaignMs, Math.round(event.campaignTimeMs))
        : Math.round(event.campaignTimeMs);
    }
    if (ALL_CHAPTERS.every((id) => state.completed[id])) award('campaign');
    if (event.difficulty === 'hard') award('campaign-hard');
  }

  state.xp += xpGained;

  return {
    rewards: state,
    xpGained,
    newAchievements,
    chapterFirst: first,
    campaigns: state.campaigns,
    totalXp: state.xp,
  };
}

/**
 * Additional modes share the campaign XP pool, but only through an explicit
 * award (a new Endless best, or the first completion of a daily challenge).
 */
export function applyModeRewards(rewards, { xp = 0, achievementIds = [] } = {}) {
  const state = normalizeRewards(rewards);
  const newAchievements = [];
  const safeXp = Number.isFinite(xp) ? Math.max(0, Math.min(500, Math.floor(xp))) : 0;

  for (const id of Array.isArray(achievementIds) ? achievementIds : []) {
    if (state.achievements[id]) continue;
    const definition = achievementById(id);
    if (!definition) continue;
    state.achievements[id] = new Date().toISOString();
    newAchievements.push(definition);
  }

  state.xp += safeXp;
  return { rewards: state, xpGained: safeXp, newAchievements, totalXp: state.xp };
}
