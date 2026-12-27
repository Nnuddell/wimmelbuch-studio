import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getBookSeason,
  getSeasonGroups,
  sortBooksInCampaignOrder,
  computeBookUnlockMap
} from '../src/web/progression.js';
import {
  LOOT_INVENTORY_STORAGE_KEY,
  isTargetChainUnlocked,
  getUnlockedSceneTargets,
  getNewlyUnlockedChainTargets,
  collectLootTrophy,
  listCollectedLootTrophies
} from '../src/web/season2-mechanics.js';
import {
  encodeProgressBackup,
  decodeProgressBackup,
  isBackupStorageKey
} from '../src/web/updates.js';

test('getSeasonGroups and computeBookUnlockMap isolate Season 1 and Season 2 progression', () => {
  const books = [
    { id: 's2-b2', season: 2, order: 2, title: 'Nebenquest', totalTargets: 10, scenes: [{ id: 'a' }] },
    { id: 's1-b1', order: 1, title: 'Tutorial', totalTargets: 6, scenes: [{ id: 't' }] },
    { id: 's1-b2', order: 2, title: 'Buch 1', totalTargets: 10, scenes: [{ id: 'b' }] },
    { id: 's2-b1', season: 2, seasonTitle: 'Staffel 2: Gaming (3D)', order: 1, title: 'Spieler Eins', totalTargets: 10, scenes: [{ id: 'm' }] }
  ];

  assert.equal(getBookSeason(books[1]), 1);
  assert.equal(getBookSeason(books[3]), 2);

  const ordered = sortBooksInCampaignOrder(books);
  assert.deepEqual(ordered.map((b) => b.id), ['s1-b1', 's1-b2', 's2-b1', 's2-b2']);

  const groups = getSeasonGroups(books);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].season, 1);
  assert.equal(groups[1].season, 2);
  assert.equal(groups[1].title, 'Staffel 2: Gaming (3D)');

  const unlockMap = computeBookUnlockMap(books, { progressByBook: {} });
  assert.equal(unlockMap['s1-b1'].unlocked, true);
  assert.equal(unlockMap['s1-b1'].reason, 'starter');
  assert.equal(unlockMap['s1-b2'].unlocked, false);
  // Season 2 Book 1 is immediately playable regardless of Season 1
  assert.equal(unlockMap['s2-b1'].unlocked, true);
  assert.equal(unlockMap['s2-b1'].reason, 'starter');
  // Season 2 Book 2 still requires Season 2 Book 1 at 100%
  assert.equal(unlockMap['s2-b2'].unlocked, false);
  assert.equal(unlockMap['s2-b2'].requiresBookId, 's2-b1');
});

test('bonus search chains unlock targets strictly after prerequisite is found', () => {
  const scene = {
    id: 'hitman',
    targets: [
      { id: 'falle', label: 'Kronleuchter-Seil' },
      { id: 'ziel', label: 'Unfall-Model', requiresTargetId: 'falle', lockedLabel: 'Geheime Pointe' },
      { id: 'niemand', label: 'Herr Niemand' }
    ]
  };

  assert.equal(isTargetChainUnlocked(scene.targets[1], new Set()), false);
  assert.equal(isTargetChainUnlocked(scene.targets[1], new Set(['falle'])), true);
  assert.deepEqual(getUnlockedSceneTargets(scene, new Set()).map((t) => t.id), ['falle', 'niemand']);
  assert.deepEqual(getNewlyUnlockedChainTargets(scene, new Set(), new Set(['falle'])).map((t) => t.id), ['ziel']);
  assert.deepEqual(getNewlyUnlockedChainTargets(scene, new Set(['falle']), new Set(['falle', 'niemand'])), []);
});

test('loot trophies collect idempotently, sort newest-first, and survive backup round-trip', () => {
  const first = collectLootTrophy({}, 's2-b3', 'warhammer-40k', {
    id: 'imperator-toaster',
    name: 'Gesegneter Toaster des Imperators',
    emoji: '🍞',
    rarity: 'Legendär (wertlos)',
    flavor: 'Röstet Ketzer gleichmäßig auf Stufe 3.'
  }, { worldTitle: 'Warhammer 40k' });
  assert.equal(first.isNew, true);
  assert.ok(first.entry);

  const dup = collectLootTrophy(first.inventory, 's2-b3', 'warhammer-40k', {
    id: 'imperator-toaster',
    name: 'Andere Beschreibung'
  });
  assert.equal(dup.isNew, false);
  assert.equal(dup.entry.name, 'Gesegneter Toaster des Imperators');

  const second = collectLootTrophy(dup.inventory, 's2-b1', 'skyrim', {
    id: 'knie-pfeil',
    name: 'Pfeil fürs Knie',
    emoji: '🏹'
  });
  const list = listCollectedLootTrophies(second.inventory);
  assert.equal(list.length, 2);

  assert.equal(isBackupStorageKey(LOOT_INVENTORY_STORAGE_KEY), true);
  const code = encodeProgressBackup({
    [LOOT_INVENTORY_STORAGE_KEY]: JSON.stringify(second.inventory)
  });
  const decoded = decodeProgressBackup(code);
  assert.equal(decoded.ok, true);
  assert.equal(Object.keys(JSON.parse(decoded.entries[LOOT_INVENTORY_STORAGE_KEY])).length, 2);
});
