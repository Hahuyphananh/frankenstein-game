/**
 * Shared game constants and all difficulty tuning.
 * Speeds are in maze tiles per second. The player controls the Creature;
 * Victor is an AI hunter whose speed and periodic surge are profile-driven.
 */

export const SETTINGS_COOKIE = 'frankenstein_settings_v1';
export const PLAYER_NAME_COOKIE = 'frankenstein_player_name_v1';
// 'done' or 'skipped'. Null means the player has never seen onboarding.
export const TUTORIAL_COOKIE = 'frankenstein_tutorial_v1';
// Completed chapter ids, stored as a JSON array. See js/progress.js.
export const PROGRESS_COOKIE = 'frankenstein_progress_v1';
// Campaign XP, completed chapters and achievements.
export const REWARDS_COOKIE = 'frankenstein_rewards_v1';
// Endless Hunt and Daily Challenge records. Purely local to this device.
export const MODE_COOKIE = 'frankenstein_modes_v1';
// Equipped cosmetic slots and optional rewarded-ad unlocks.
export const COSMETICS_COOKIE = 'frankenstein_cosmetics_v1';
// v3: the story run is timed as one run and chapter I became a single hunt, so
// every older board is no longer comparable and starts empty.
export const LEADERBOARD_COOKIE_PREFIX = 'frankenstein_leaderboard_v3_';

/** The records board that holds the whole story run, not one chapter. */
export const RUN_BOARD_ID = 'run';
export const RUN_BOARD_LABEL = 'Run complet';

/** Closing beat: freeze, impact, cut to black, then the result card. */
export const FINISH_TIMING = Object.freeze({
  impact: 0.34,
  blackout: 0.86,
  total: 1.4,
});

// Read once to migrate records saved by the previous localStorage version.
export const LEGACY_SETTINGS_KEY = 'frankenstein:settings:v1';
export const LEGACY_LEADERBOARD_KEY = 'frankenstein:leaderboard:v1';

export const LEADERBOARD_LIMIT = 5;
export const DEFAULT_PLAYER_NAME = 'Anonyme';
export const PLAYER_NAME_MAX_LENGTH = 20;

export const DEFAULT_SETTINGS = Object.freeze({
  difficulty: 'normal',
  sound: true,
});

/** Keep a submitted player name short and non-empty. */
export function sanitizePlayerName(value) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  return name.slice(0, PLAYER_NAME_MAX_LENGTH) || DEFAULT_PLAYER_NAME;
}

/** A single touch from Victor ends the run. */
export const CREATURE_RULES = Object.freeze({
  lives: 1,
  respawnInvulnerability: 0,
  hitDistance: 0.7,
});

/**
 * The player-controlled Creature: a short straight burst that shatters the
 * walls on its line (up to four). It is deliberately shorter than a full
 * street so it reads as an escape, not a teleport.
 */
export const PLAYER_CREATURE_PROFILE = Object.freeze({
  strategy: 'evade',
  dashCooldown: 5,
  dashDuration: 0.75,
  dashMultiplier: 2.5,
  destroyWalls: true,
  dashMaxWalls: 3,
});

/** Victor always has a power active; duration is the default phase length. */
export const VICTOR_POWER = Object.freeze({
  duration: 3.5,
});

/**
 * Victor is permanently under one of these powers and switches to the next
 * when its phase ends. Each power has its own HUD and board colour.
 */
export const VICTOR_POWERS = Object.freeze({
  rage: Object.freeze({
    id: 'rage',
    label: 'Rage',
    color: '#ff5c7a',
    soft: 'rgba(255, 92, 122, 0.1)',
    rgb: '255, 92, 122',
    note: 'sa rage vengeresse accélère encore sa course sur vos traces',
  }),
  eclair: Object.freeze({
    id: 'eclair',
    label: 'Éclair',
    color: '#7fd7ff',
    soft: 'rgba(127, 215, 255, 0.1)',
    rgb: '127, 215, 255',
    note: 'l’étincelle de vie le téléporte de sept cases vers vous',
  }),
  clone: Object.freeze({
    id: 'clone',
    label: 'Clone',
    color: '#b9a7ff',
    soft: 'rgba(185, 167, 255, 0.12)',
    rgb: '185, 167, 255',
    note: 'il se dédouble et son double vous traque sans aucun pouvoir',
  }),
});

export const VICTOR_POWER_CYCLE = Object.freeze(['rage', 'eclair', 'clone']);

/**
 * Per-power movement adjustments.
 *
 *   rage    a small edge over his hunt speed (the "maddening rage")
 *   eclair  a long blink: seven tiles toward the Creature, stopping two short
 *   clone   splits off a double that hunts at plain chase speed with no power
 *           of its own; it vanishes when the phase ends
 */
export const VICTOR_POWER_EFFECTS = Object.freeze({
  rage: Object.freeze({ speedScale: 1.05 }),
  eclair: Object.freeze({ blinkSteps: 7, blinkStop: 2 }),
  clone: Object.freeze({ speedScale: 1 }),
});

export const DIFFICULTIES = Object.freeze({
  easy: Object.freeze({
    id: 'easy',
    label: 'Facile',
    creatureSpeed: 5.2,
    elizabethSpeed: 2.8,
    victorSpeed: 3.2,
    victorSurgeSpeed: 4.6,
    victorPowerDuration: 4.5,
    // Perception: short sight, short hearing, short memory. He loses you
    // quickly behind a wall, which is what makes Easy forgiving.
    victorSight: 5,
    victorHearing: 3,
    victorMemory: 0.9,
    victorPatrolPause: 1.6,
    hint: 'Victor voit à 5 cases, vous entend à 3, oublie votre trace en moins d’une seconde et change de pouvoir toutes les 4,5 secondes. Sa Rage accélère sa course.',
  }),
  normal: Object.freeze({
    id: 'normal',
    label: 'Normal',
    creatureSpeed: 5.2,
    elizabethSpeed: 3.5,
    victorSpeed: 4.6,
    victorSurgeSpeed: 6,
    victorPowerDuration: 3.5,
    victorSight: 7,
    victorHearing: 3.5,
    victorMemory: 1.3,
    victorPatrolPause: 1.25,
    hint: 'Victor voit à 7 cases, vous entend à 3,5, garde votre trace 1,3 seconde et change de pouvoir toutes les 3,5 secondes.',
  }),
  hard: Object.freeze({
    id: 'hard',
    label: 'Difficile',
    creatureSpeed: 5.2,
    elizabethSpeed: 4,
    victorSpeed: 4.6,
    victorSurgeSpeed: 6.2,
    victorPowerDuration: 2.5,
    victorSight: 10,
    victorHearing: 4.5,
    victorMemory: 2,
    victorPatrolPause: 0.9,
    hint: 'Victor voit à 10 cases, vous entend à 4,5, garde votre trace 2 secondes et change de pouvoir toutes les 2,5 secondes. Restez hors de vue.',
  }),
});

export const DIFFICULTY_ORDER = Object.freeze(['easy', 'normal', 'hard']);

/**
 * The campaign is a sequence of chapters, each three hunts long. The scales
 * are applied on top of the chosen difficulty, so the pressure rises from
 * the first stage of a chapter to its last, and again from chapter to chapter.
 *
 * Chapter I is the village hunt that shipped first; Chapter II moves the hunt
 * into the cemetery, where relics, crypt doors, mist and crypt passages take
 * over from the protected-person chase.
 */
function withChapter(chapterId, stages) {
  return Object.freeze(
    stages.map((stage) => Object.freeze({ ...stage, chapterId })),
  );
}

export const CHAPTERS = Object.freeze([
  Object.freeze({
    id: 'village',
    number: 'I',
    label: 'Le Village',
    title: 'Chapitre I · Le Village',
    intro:
      'La première nuit. William, Henri et Elizabeth sont dans les mêmes ruelles, et Victor vous cherche.',
    // One hunt, three people: all three protected characters share the map and
    // the hunt ends only when the Creature has reached every one of them.
    stages: withChapter('village', [
      {
        id: 'village',
        label: 'Le Village',
        title: 'La nuit du village',
        characterIds: Object.freeze(['william', 'henry', 'elizabeth']),
        victorSpeedScale: 0.96,
        victorPowerScale: 1,
        targetSpeedScale: 1,
      },
    ]),
  }),
  Object.freeze({
    id: 'cemetery',
    number: 'II',
    label: 'Le Cimetière',
    title: 'Chapitre II · Le Cimetière',
    intro:
      'Plainpalais, sous la lune. Les tombes de la famille attendent, et Victor sait pourquoi vous venez.',
    stages: withChapter('cemetery', [
      {
        id: 'grilles',
        label: 'Les grilles',
        title: 'Les grilles du caveau',
        mapId: 'cemetery-1',
        victorSpeedScale: 1.02,
        victorPowerScale: 0.98,
        victorSightScale: 0.62,
        victorHearingScale: 0.55,
        victorMemoryScale: 0.65,
        victorPatrolScale: 1.5,
        targetSpeedScale: 1,
        objective: Object.freeze({
          kind: 'crypt',
          relics: 1,
          doors: 1,
          hazards: 7,
          passages: 1,
          title: 'Forcer la grille du caveau',
          copy: 'Trouvez la clé de fer, puis franchissez la porte du caveau. Victor rôde déjà entre les tombes.',
        }),
      },
      {
        id: 'reliques',
        label: 'Les reliques',
        title: 'Les reliques profanées',
        mapId: 'cemetery-2',
        victorSpeedScale: 1.08,
        victorPowerScale: 0.92,
        victorSightScale: 0.58,
        victorHearingScale: 0.5,
        victorMemoryScale: 0.6,
        victorPatrolScale: 1.5,
        targetSpeedScale: 1,
        objective: Object.freeze({
          kind: 'crypt',
          relics: 2,
          doors: 2,
          hazards: 9,
          passages: 2,
          guards: 2,
          title: 'Rouvrir le caveau',
          copy: 'Deux reliques scellent la grille. Des sentinelles patrouillent entre les tombes : leur lanterne éclaire un cône de vision, un mur le brise.',
        }),
      },
      {
        id: 'caveau',
        label: 'Le caveau',
        title: 'Le caveau de la famille',
        mapId: 'cemetery-3',
        characterId: 'elizabeth',
        victorSpeedScale: 1.12,
        victorPowerScale: 0.86,
        victorSightScale: 0.5,
        victorHearingScale: 0.45,
        victorMemoryScale: 0.5,
        victorPatrolScale: 1.8,
        targetSpeedScale: 1.15,
        objective: Object.freeze({
          kind: 'rescue',
          relics: 3,
          doors: 1,
          hazards: 8,
          passages: 2,
          guards: 3,
          title: 'Arracher Elizabeth au caveau',
          copy: 'Trois reliques descellent le caveau. Trois sentinelles gardent les allées : rejoignez Elizabeth sans traverser leur regard.',
        }),
      },
    ]),
  }),
  Object.freeze({
    id: 'laboratory',
    number: 'III',
    label: 'Le Laboratoire',
    title: 'Chapitre III · Le Laboratoire',
    intro:
      'Sous Ingolstadt, les machines tournent encore. Vos propres expériences vous y attendent — et Victor a suivi.',
    stages: withChapter('laboratory', [
      {
        id: 'atelier',
        label: 'L’atelier',
        title: 'Rallumer l’atelier',
        mapId: 'laboratory-1',
        victorSpeedScale: 1.14,
        victorPowerScale: 0.9,
        victorSightScale: 0.62,
        victorHearingScale: 0.55,
        victorMemoryScale: 0.62,
        victorPatrolScale: 1.5,
        targetSpeedScale: 1,
        objective: Object.freeze({
          kind: 'laboratory',
          relics: 1,
          doors: 1,
          hazards: 0,
          currents: 6,
          switches: 1,
          passages: 1,
          guards: 1,
          relicLabel: 'fusible',
          relicPlural: 'fusibles',
          switchLabel: 'levier',
          switchPlural: 'leviers',
          title: 'Rallumer l’atelier',
          copy: 'Un fusible, un levier, puis la chambre s’ouvre. Le sol grésille par vagues : attendez le creux avant de traverser.',
        }),
      },
      {
        id: 'experiences',
        label: 'Les expériences',
        title: 'Couper les expériences',
        mapId: 'laboratory-2',
        victorSpeedScale: 1.2,
        victorPowerScale: 0.84,
        victorSightScale: 0.58,
        victorHearingScale: 0.5,
        victorMemoryScale: 0.58,
        victorPatrolScale: 1.6,
        targetSpeedScale: 1,
        objective: Object.freeze({
          kind: 'laboratory',
          relics: 2,
          doors: 2,
          hazards: 0,
          currents: 10,
          switches: 2,
          passages: 2,
          guards: 2,
          relicLabel: 'fusible',
          relicPlural: 'fusibles',
          switchLabel: 'disjoncteur',
          switchPlural: 'disjoncteurs',
          title: 'Couper les expériences',
          copy: 'Deux fusibles et deux disjoncteurs. Les cuves s’électrisent en cadence, et quelque chose vous entend arriver.',
        }),
      },
      {
        id: 'abomination',
        label: 'L’abomination',
        title: 'Éteindre l’abomination',
        mapId: 'laboratory-3',
        victorSpeedScale: 1.26,
        victorPowerScale: 0.78,
        victorSightScale: 0.52,
        victorHearingScale: 0.45,
        victorMemoryScale: 0.52,
        victorPatrolScale: 1.7,
        targetSpeedScale: 1,
        objective: Object.freeze({
          kind: 'laboratory',
          relics: 3,
          doors: 1,
          hazards: 0,
          currents: 12,
          switches: 3,
          passages: 2,
          guards: 2,
          boss: true,
          relicLabel: 'noyau',
          relicPlural: 'noyaux',
          switchLabel: 'disjoncteur',
          switchPlural: 'disjoncteurs',
          title: 'Éteindre l’abomination',
          copy: 'Trois noyaux, trois disjoncteurs, puis la sortie. Quand le courant tombe, l’abomination s’éveille dans le noir.',
        }),
      },
    ]),
  }),
  Object.freeze({
    id: 'arctic',
    number: 'IV',
    label: 'L’Arctique',
    title: 'Chapitre IV · L’Arctique',
    intro:
      'Au-delà d’Ingolstadt, la mer de glace. Victor vous suit depuis trop longtemps pour s’arrêter maintenant.',
    stages: withChapter('arctic', [
      {
        id: 'grand-froid',
        label: 'Le grand froid',
        title: 'Dans le grand froid',
        mapId: 'arctic-1',
        victorSpeedScale: 1.28,
        victorPowerScale: 0.82,
        victorSightScale: 0.55,
        victorHearingScale: 0.5,
        victorMemoryScale: 0.6,
        victorPatrolScale: 1.6,
        targetSpeedScale: 1,
        objective: Object.freeze({
          kind: 'arctic',
          relics: 2,
          doors: 1,
          hazards: 0,
          passages: 1,
          guards: 0,
          ice: 14,
          thinIce: 5,
          shelters: 3,
          // Longer clear windows and a longer warning keep the first storm
          // readable; the Arctic stays hard through navigation and objectives.
          storm: Object.freeze({ period: 20, active: 4.5, warning: 3.5 }),
          relicLabel: 'carte',
          relicPlural: 'cartes',
          title: 'Trouver la route de la mer',
          copy: 'Deux cartes marines ouvrent la barrière de glace. Le vent se lève par vagues : lisez le ciel, et marchez sur la glace sans vous y attarder.',
        }),
      },
      {
        id: 'poursuite',
        label: 'La poursuite',
        title: 'La poursuite dans la neige',
        mapId: 'arctic-2',
        victorSpeedScale: 1.34,
        victorPowerScale: 0.76,
        victorSightScale: 0.5,
        victorHearingScale: 0.46,
        victorMemoryScale: 0.56,
        victorPatrolScale: 1.7,
        targetSpeedScale: 1,
        objective: Object.freeze({
          kind: 'arctic',
          relics: 3,
          doors: 2,
          hazards: 0,
          passages: 1,
          guards: 2,
          ice: 20,
          thinIce: 8,
          shelters: 3,
          storm: Object.freeze({ period: 18, active: 5, warning: 3 }),
          relicLabel: 'carte',
          relicPlural: 'cartes',
          title: 'Rejoindre l’expédition',
          copy: 'Trois cartes et deux barrières de glace. Les patrouilles de Victor battent la neige, et les abris sont les seuls endroits où il perd votre trace.',
        }),
      },
      {
        id: 'derniere-course',
        label: 'La dernière course',
        title: 'La dernière course',
        mapId: 'arctic-3',
        victorSpeedScale: 1.42,
        victorPowerScale: 0.7,
        victorSightScale: 0.46,
        victorHearingScale: 0.42,
        victorMemoryScale: 0.5,
        victorPatrolScale: 1.8,
        targetSpeedScale: 1,
        objective: Object.freeze({
          kind: 'arctic',
          relics: 4,
          doors: 2,
          hazards: 0,
          passages: 2,
          guards: 3,
          ice: 24,
          thinIce: 10,
          shelters: 4,
          storm: Object.freeze({ period: 16, active: 5.5, warning: 3 }),
          relicLabel: 'carte',
          relicPlural: 'cartes',
          title: 'Atteindre le navire',
          copy: 'Quatre cartes, deux barrières, trois patrouilles. Quand la dernière carte est posée, la tempête se referme : courez vers le navire avant que la glace ne cède.',
        }),
      },
    ]),
  }),
]);

/** Flat list of every stage, in play order. Each stage knows its chapter. */
export const CAMPAIGN_STAGES = Object.freeze(
  CHAPTERS.flatMap((chapter) => chapter.stages),
);

/** The chapter a stage belongs to. */
export function chapterForStage(stage) {
  return (
    CHAPTERS.find((chapter) => chapter.id === stage?.chapterId) ?? CHAPTERS[0]
  );
}

/** The stages of one chapter, in order. */
export function stagesOfChapter(chapterId) {
  return CHAPTERS.find((chapter) => chapter.id === chapterId)?.stages ?? [];
}

/** Position of a stage inside its own chapter plus the chapter's length. */
export function stagePosition(stage) {
  const stages = stagesOfChapter(stage?.chapterId);
  const index = stages.findIndex((candidate) => candidate.id === stage?.id);
  return {
    index: Math.max(0, index),
    total: stages.length,
    isChapterFinal: index === stages.length - 1,
  };
}

/** A copy of a difficulty with the current campaign stage applied. */
export function difficultyForStage(difficulty, stage) {
  const base = difficulty ?? DIFFICULTIES.normal;
  const victor = stage?.victorSpeedScale ?? 1;
  const power = stage?.victorPowerScale ?? 1;
  const target = stage?.targetSpeedScale ?? 1;
  const sight = stage?.victorSightScale ?? 1;
  const hearing = stage?.victorHearingScale ?? 1;
  const memory = stage?.victorMemoryScale ?? 1;
  const patrol = stage?.victorPatrolScale ?? 1;

  return Object.freeze({
    ...base,
    victorSpeed: base.victorSpeed * victor,
    victorSurgeSpeed: base.victorSurgeSpeed * victor,
    victorPowerDuration: base.victorPowerDuration * power,
    victorSight: base.victorSight * sight,
    victorHearing: base.victorHearing * hearing,
    victorMemory: base.victorMemory * memory,
    victorPatrolPause: base.victorPatrolPause * patrol,
    elizabethSpeed: base.elizabethSpeed * target,
  });
}

export function isDifficulty(value) {
  return Object.prototype.hasOwnProperty.call(DIFFICULTIES, value);
}
