import { achievementById } from './rewards.js';

/**
 * Cosmetic-only progression. Nothing here changes speed, damage, cooldowns,
 * vision or any other gameplay value.
 */

export const COSMETIC_SLOTS = Object.freeze(['creature', 'dash', 'title']);

export const COSMETICS = Object.freeze([
  Object.freeze({
    id: 'creature-natural',
    slot: 'creature',
    label: 'La Créature',
    copy: 'L’apparence d’origine, telle qu’elle sort du laboratoire.',
    requirement: null,
    style: null,
  }),
  Object.freeze({
    id: 'creature-ember',
    slot: 'creature',
    label: 'Braises',
    copy: 'Une peau chaude, comme si la foudre n’avait jamais cessé de courir.',
    requirement: Object.freeze({ xp: 500 }),
    style: Object.freeze({ filter: 'hue-rotate(-18deg) saturate(1.35) brightness(1.06)' }),
  }),
  Object.freeze({
    id: 'creature-ash',
    slot: 'creature',
    label: 'Cendre',
    copy: 'Le gris des toits de Plainpalais, après la pluie.',
    requirement: Object.freeze({ achievement: 'campaign' }),
    style: Object.freeze({ filter: 'grayscale(0.72) contrast(1.12) brightness(1.04)' }),
  }),
  Object.freeze({
    id: 'creature-veil',
    slot: 'creature',
    label: 'Voile de glace',
    copy: 'Un éclat bleu pris dans la tempête de l’Arctique.',
    requirement: Object.freeze({ rewarded: true }),
    style: Object.freeze({ filter: 'hue-rotate(148deg) saturate(0.9) brightness(1.08)' }),
  }),
  Object.freeze({
    id: 'dash-amber',
    slot: 'dash',
    label: 'Éclat ambré',
    copy: 'La traînée d’origine, couleur de lanterne.',
    requirement: null,
    color: 'rgba(214, 179, 106, 0.8)',
  }),
  Object.freeze({
    id: 'dash-violet',
    slot: 'dash',
    label: 'Traînée violette',
    copy: 'Une ruée plus froide, comme une fissure dans la nuit.',
    requirement: Object.freeze({ xp: 1200 }),
    color: 'rgba(190, 150, 255, 0.82)',
  }),
  Object.freeze({
    id: 'title-none',
    slot: 'title',
    label: 'Sans titre',
    copy: 'Aucun titre affiché.',
    requirement: null,
    title: '',
  }),
  Object.freeze({
    id: 'title-wanderer',
    slot: 'title',
    label: 'Celui qui tient',
    copy: 'Un titre gagné dans la Chasse sans fin, pas acheté.',
    requirement: Object.freeze({ achievement: 'endless-180' }),
    title: 'Celui qui tient',
  }),
]);

const BY_ID = new Map(COSMETICS.map((entry) => [entry.id, entry]));
const DEFAULT_BY_SLOT = Object.freeze({
  creature: 'creature-natural',
  dash: 'dash-amber',
  title: 'title-none',
});

export function cosmeticById(id) {
  return BY_ID.get(id) ?? null;
}

export function emptyCosmetics() {
  return {
    unlocked: {},
    equipped: { ...DEFAULT_BY_SLOT },
  };
}

export function normalizeCosmetics(value) {
  const base = emptyCosmetics();
  if (!value || typeof value !== 'object') return base;

  const unlocked = value.unlocked && typeof value.unlocked === 'object' ? value.unlocked : {};
  for (const [id, at] of Object.entries(unlocked)) {
    const cosmetic = cosmeticById(id);
    if (!cosmetic || !cosmetic.requirement?.rewarded) continue;
    base.unlocked[id] = typeof at === 'string' ? at : new Date().toISOString();
  }

  const equipped = value.equipped && typeof value.equipped === 'object' ? value.equipped : {};
  for (const slot of COSMETIC_SLOTS) {
    const id = equipped[slot];
    const cosmetic = cosmeticById(id);
    if (cosmetic?.slot === slot) base.equipped[slot] = id;
  }

  return base;
}

export function isCosmeticUnlocked(cosmetic, state, rewards = {}) {
  if (!cosmetic) return false;
  if (!cosmetic.requirement) return true;
  if (state?.unlocked?.[cosmetic.id]) return true;
  if (Number.isFinite(cosmetic.requirement.xp)) {
    return (Number(rewards?.xp) || 0) >= cosmetic.requirement.xp;
  }
  if (cosmetic.requirement.achievement) {
    return Boolean(rewards?.achievements?.[cosmetic.requirement.achievement]);
  }
  return false;
}

export function cosmeticRequirementLabel(cosmetic) {
  if (!cosmetic?.requirement) return 'Disponible';
  if (cosmetic.requirement.rewarded) return 'Publicité facultative';
  if (Number.isFinite(cosmetic.requirement.xp)) {
    return `Débloqué à ${cosmetic.requirement.xp} XP`;
  }
  if (cosmetic.requirement.achievement) {
    const achievement = achievementById(cosmetic.requirement.achievement);
    return achievement ? `Succès : ${achievement.label}` : 'Succès de campagne';
  }
  return 'À débloquer';
}

export function cosmeticCatalog(state, rewards = {}) {
  const safe = normalizeCosmetics(state);
  return COSMETICS.map((cosmetic) => ({
    ...cosmetic,
    unlocked: isCosmeticUnlocked(cosmetic, safe, rewards),
    equipped: safe.equipped[cosmetic.slot] === cosmetic.id,
    requirementLabel: cosmeticRequirementLabel(cosmetic),
    rewarded: Boolean(cosmetic.requirement?.rewarded),
  }));
}

export function equipCosmetic(state, id, rewards = {}) {
  const safe = normalizeCosmetics(state);
  const cosmetic = cosmeticById(id);
  if (!cosmetic || !isCosmeticUnlocked(cosmetic, safe, rewards)) return null;
  safe.equipped[cosmetic.slot] = cosmetic.id;
  return safe;
}

export function unlockCosmetic(state, id) {
  const safe = normalizeCosmetics(state);
  const cosmetic = cosmeticById(id);
  if (!cosmetic?.requirement?.rewarded) return null;
  safe.unlocked[cosmetic.id] = new Date().toISOString();
  return safe;
}

export function activeCosmetic(state, slot) {
  const safe = normalizeCosmetics(state);
  return cosmeticById(safe.equipped[slot]) ?? null;
}

export function creatureFilter(state) {
  return activeCosmetic(state, 'creature')?.style?.filter ?? '';
}

export function dashColor(state) {
  return activeCosmetic(state, 'dash')?.color ?? 'rgba(214, 179, 106, 0.8)';
}

export function profileTitle(state) {
  return activeCosmetic(state, 'title')?.title ?? '';
}
