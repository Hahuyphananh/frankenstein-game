import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COSMETICS,
  activeCosmetic,
  cosmeticCatalog,
  creatureFilter,
  dashColor,
  emptyCosmetics,
  equipCosmetic,
  isCosmeticUnlocked,
  normalizeCosmetics,
  profileTitle,
  unlockCosmetic,
} from '../js/cosmetics.js';

test('cosmetics start with neutral defaults and no gameplay modifiers', () => {
  const state = emptyCosmetics();
  assert.equal(activeCosmetic(state, 'creature').id, 'creature-natural');
  assert.equal(activeCosmetic(state, 'dash').id, 'dash-amber');
  assert.equal(activeCosmetic(state, 'title').id, 'title-none');
  assert.equal(creatureFilter(state), '');
  assert.equal(profileTitle(state), '');

  for (const cosmetic of COSMETICS) {
    for (const key of ['speed', 'damage', 'cooldown', 'vision', 'health', 'dashPower']) {
      assert.equal(cosmetic[key], undefined, `${cosmetic.id} must not change ${key}`);
    }
  }
});

test('XP and achievements unlock earned cosmetics without a purchase', () => {
  const state = emptyCosmetics();
  const low = cosmeticCatalog(state, { xp: 499, achievements: {} });
  assert.equal(low.find((item) => item.id === 'creature-ember').unlocked, false);

  const high = cosmeticCatalog(state, { xp: 500, achievements: {} });
  assert.equal(high.find((item) => item.id === 'creature-ember').unlocked, true);

  const campaign = cosmeticCatalog(state, {
    xp: 0,
    achievements: { campaign: '2026-12-11T00:00:00.000Z' },
  });
  assert.equal(campaign.find((item) => item.id === 'creature-ash').unlocked, true);
  assert.equal(campaign.find((item) => item.id === 'title-wanderer').unlocked, false);
});

test('a rewarded cosmetic stays locked until a completed ad unlocks it', () => {
  const state = emptyCosmetics();
  const rewards = { xp: 0, achievements: {} };
  const before = cosmeticCatalog(state, rewards).find((item) => item.id === 'creature-veil');
  assert.equal(before.unlocked, false);
  assert.equal(before.rewarded, true);

  const unlocked = unlockCosmetic(state, 'creature-veil');
  assert.ok(unlocked);
  assert.equal(
    isCosmeticUnlocked(
      COSMETICS.find((item) => item.id === 'creature-veil'),
      unlocked,
      rewards,
    ),
    true,
  );

  const equipped = equipCosmetic(unlocked, 'creature-veil', rewards);
  assert.equal(equipped.equipped.creature, 'creature-veil');
  assert.match(creatureFilter(equipped), /hue-rotate/);
});

test('locked cosmetics cannot be equipped and malformed saves fall back safely', () => {
  const state = normalizeCosmetics({
    unlocked: { 'creature-veil': 'now', 'not-a-cosmetic': 'now' },
    equipped: { creature: 'creature-ash', dash: 'dash-violet', title: 'title-wanderer' },
  });
  assert.equal(state.unlocked['creature-veil'], 'now');
  assert.equal(state.unlocked['not-a-cosmetic'], undefined);
  assert.equal(state.equipped.creature, 'creature-ash');
  assert.equal(state.equipped.dash, 'dash-violet');
  assert.equal(state.equipped.title, 'title-wanderer');

  const locked = equipCosmetic(emptyCosmetics(), 'creature-ash', { xp: 0, achievements: {} });
  assert.equal(locked, null);
});

test('dash and title cosmetics only change presentation', () => {
  const state = equipCosmetic(emptyCosmetics(), 'dash-violet', { xp: 1200, achievements: {} });
  assert.match(dashColor(state), /190, 150, 255/);

  const title = equipCosmetic(
    emptyCosmetics(),
    'title-wanderer',
    { xp: 0, achievements: { 'endless-180': 'now' } },
  );
  assert.equal(profileTitle(title), 'Celui qui tient');
});
