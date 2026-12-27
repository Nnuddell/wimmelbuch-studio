import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TRILOGY_MIGRATION_KEY,
  UNLOCKED_BOOKS_KEY,
  FREEPLAY_ALL_KEY,
  LAST_BOOK_KEY,
  INTRO_SEEN_KEY,
  TUTORIAL_COACH_DONE_KEY,
  parseProgressionQueryFlags,
  runTrilogyFreshStartMigration,
  sortBooksInCampaignOrder,
  computeBookCompletion,
  computeBookUnlockMap,
  pickInitialBookId,
  shouldAutoShowPostTutorialIntro
} from '../src/web/progression.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    dump() {
      return Object.fromEntries(map.entries());
    }
  };
}

const SAMPLE_BOOKS = [
  {
    id: 'herr-niemand-weltreise',
    order: 3,
    title: 'Herr Niemand 2.0',
    totalTargets: 2,
    scenes: [{ id: 'w1' }, { id: 'w2' }]
  },
  {
    id: 'herr-niemand-tutorial',
    order: 1,
    title: 'Herr Niemand: Tag 1',
    totalTargets: 2,
    scenes: [{ id: 't1' }]
  },
  {
    id: 'herr-niemand',
    order: 2,
    title: 'Wo ist Herr Niemand?',
    totalTargets: 2,
    scenes: [{ id: 'b1' }]
  }
];

test('runTrilogyFreshStartMigration resets legacy progress once, keeps notify opt-in, and skips studio', () => {
  const store = createMemoryStorage({
    'wimmelbuch-progress:wo-steckt-leo': '{"01-stadtpark":["a"]}',
    'wimmelbuch-progress:herr-niemand-weltreise': '{"01-rom":["x"]}',
    'wimmelbuch_hashes_herr-niemand': '{"01":"h1"}',
    'wimmelbuch_scene_badges_herr-niemand': '{"01":"new"}',
    'wimmelbuch_seen_snapshot_v1': '{"version":"v1"}',
    'wimmelbuch_trilogy_v2_migrated': '1',
    'wimmelbuch-seen-intros-v1': '["herr-niemand:01-flohmarkt"]',
    'wimmelbuch_loot_inventory_v1': '{"t1":true}',
    'boss_unlocked_herr_niemand_weltreise': '1',
    'boss_best_time_herr_niemand_weltreise': '12345',
    'wimmelbuch_notify_optin': '1',
    'wimmelbuch_sound_enabled': '0',
    [INTRO_SEEN_KEY]: '1',
    [TUTORIAL_COACH_DONE_KEY]: '1'
  });

  // Skipped in studioMode
  assert.equal(runTrilogyFreshStartMigration(store, { studioMode: true }).migrated, false);
  // Skipped when skipMigration=1
  assert.equal(runTrilogyFreshStartMigration(store, { search: '?skipMigration=1' }).migrated, false);

  const first = runTrilogyFreshStartMigration(store);
  assert.equal(first.migrated, true);
  assert.equal(first.removedKeysCount, 12);
  assert.equal(TRILOGY_MIGRATION_KEY, 'wimmelbuch_trilogy_v3_migrated');
  assert.equal(store.getItem(TRILOGY_MIGRATION_KEY), '1');
  assert.equal(store.getItem('wimmelbuch_trilogy_v2_migrated'), null);
  assert.equal(store.getItem('wimmelbuch-seen-intros-v1'), null);
  assert.equal(store.getItem('wimmelbuch_loot_inventory_v1'), null);
  assert.equal(store.getItem('wimmelbuch_notify_optin'), '1');
  assert.equal(store.getItem('wimmelbuch_sound_enabled'), '0');
  assert.equal(store.getItem('wimmelbuch-progress:wo-steckt-leo'), null);
  assert.equal(store.getItem(INTRO_SEEN_KEY), null);

  // Idempotent on second launch
  store.setItem('wimmelbuch-progress:herr-niemand-tutorial', '{"t1":["a"]}');
  const second = runTrilogyFreshStartMigration(store);
  assert.equal(second.migrated, false);
  assert.equal(store.getItem('wimmelbuch-progress:herr-niemand-tutorial'), '{"t1":["a"]}');
});

test('sortBooksInCampaignOrder and computeBookUnlockMap enforce strict 100% progression', () => {
  const ordered = sortBooksInCampaignOrder(SAMPLE_BOOKS);
  assert.deepEqual(ordered.map((b) => b.id), [
    'herr-niemand-tutorial',
    'herr-niemand',
    'herr-niemand-weltreise'
  ]);

  assert.deepEqual(computeBookCompletion(ordered[0], { t1: ['a', 'a'] }), {
    found: 1,
    total: 2,
    pct: 50,
    isComplete: false
  });

  // Fresh state: only Book 1 unlocked
  const m0 = computeBookUnlockMap(SAMPLE_BOOKS, { progressByBook: {} });
  assert.equal(m0['herr-niemand-tutorial'].unlocked, true);
  assert.equal(m0['herr-niemand'].unlocked, false);
  assert.equal(m0['herr-niemand-weltreise'].unlocked, false);

  // Book 1 complete -> Book 2 newlyEarned, Book 3 still locked
  const m1 = computeBookUnlockMap(SAMPLE_BOOKS, {
    progressByBook: { 'herr-niemand-tutorial': { t1: ['a', 'b'] } }
  });
  assert.equal(m1['herr-niemand'].unlocked, true);
  assert.equal(m1['herr-niemand'].newlyEarned, true);
  assert.equal(m1['herr-niemand-weltreise'].unlocked, false);

  // Persisted unlock stays open without re-triggering newlyEarned
  const m1p = computeBookUnlockMap(SAMPLE_BOOKS, {
    progressByBook: {},
    persistedUnlocked: ['herr-niemand']
  });
  assert.equal(m1p['herr-niemand'].unlocked, true);
  assert.equal(m1p['herr-niemand'].newlyEarned, false);

  // Book 2 complete -> Book 3 unlocked
  const m2 = computeBookUnlockMap(SAMPLE_BOOKS, {
    progressByBook: {
      'herr-niemand-tutorial': { t1: ['a', 'b'] },
      'herr-niemand': { b1: ['x', 'y'] }
    },
    persistedUnlocked: ['herr-niemand']
  });
  assert.equal(m2['herr-niemand-weltreise'].unlocked, true);
  assert.equal(m2['herr-niemand-weltreise'].newlyEarned, true);

  // Freeplay & query overrides
  const mFree = computeBookUnlockMap(SAMPLE_BOOKS, { freeplayAll: true });
  assert.equal(mFree['herr-niemand'].unlocked, true);
  assert.equal(mFree['herr-niemand-weltreise'].unlocked, true);

  const mQuery = computeBookUnlockMap(SAMPLE_BOOKS, { search: '?unlockAll=1' });
  assert.equal(mQuery['herr-niemand-weltreise'].unlocked, true);

  const mBoss = computeBookUnlockMap(SAMPLE_BOOKS, { search: '?testBlackHole=1' });
  assert.equal(mBoss['herr-niemand-weltreise'].unlocked, true);
  assert.equal(mBoss['herr-niemand'].unlocked, false);
});

test('pickInitialBookId respects locks and shouldAutoShowPostTutorialIntro only triggers on Akte 01 unlock', () => {
  const lockedMap = computeBookUnlockMap(SAMPLE_BOOKS, {});
  assert.equal(
    pickInitialBookId(SAMPLE_BOOKS, lockedMap, { requestedBookId: 'herr-niemand-weltreise' }),
    'herr-niemand-tutorial'
  );
  assert.equal(
    pickInitialBookId(SAMPLE_BOOKS, computeBookUnlockMap(SAMPLE_BOOKS, { search: '?unlockAll=1' }), {
      requestedBookId: 'herr-niemand',
      lastBookId: 'herr-niemand-weltreise'
    }),
    'herr-niemand'
  );

  assert.deepEqual(parseProgressionQueryFlags('?unlockAll=1&noIntro=1&book=herr-niemand'), {
    unlockAll: true,
    unlockBoss: false,
    testBlackHole: false,
    noIntro: true,
    skipMigration: false,
    book: 'herr-niemand'
  });

  assert.equal(shouldAutoShowPostTutorialIntro({ newlyUnlockedIds: ['herr-niemand'], introSeen: false }), true);
  assert.equal(shouldAutoShowPostTutorialIntro({ newlyUnlockedIds: [], introSeen: false }), false);
  assert.equal(shouldAutoShowPostTutorialIntro({ newlyUnlockedIds: ['herr-niemand-weltreise'], introSeen: false }), false);
  assert.equal(shouldAutoShowPostTutorialIntro({ newlyUnlockedIds: ['herr-niemand'], introSeen: true }), false);
  assert.equal(shouldAutoShowPostTutorialIntro({ newlyUnlockedIds: ['herr-niemand'], introSeen: false, studioMode: true }), false);
  assert.equal(shouldAutoShowPostTutorialIntro({ newlyUnlockedIds: ['herr-niemand'], introSeen: false, offlineBundle: true }), false);
  assert.equal(shouldAutoShowPostTutorialIntro({ newlyUnlockedIds: ['herr-niemand'], introSeen: false, search: '?testBlackHole=1' }), false);
  assert.equal(shouldAutoShowPostTutorialIntro({ newlyUnlockedIds: ['herr-niemand'], introSeen: false, search: '?unlockBoss=1' }), false);
  assert.equal(shouldAutoShowPostTutorialIntro({ newlyUnlockedIds: ['herr-niemand'], introSeen: false, search: '?noIntro=1' }), false);
  assert.equal(shouldAutoShowPostTutorialIntro({ newlyUnlockedIds: ['herr-niemand'], introSeen: false, search: '?book=herr-niemand-tutorial' }), true);

  // Ensure constants exported cleanly for backup sync
  assert.ok(UNLOCKED_BOOKS_KEY && FREEPLAY_ALL_KEY && LAST_BOOK_KEY);
});

test('hasBoss books require boss victory before unlocking Book 4', () => {
  const fourBooks = [
    ...SAMPLE_BOOKS.map((b) => (b.id === 'herr-niemand-weltreise' ? { ...b, hasBoss: true } : b)),
    {
      id: 'herr-niemand-buch-4',
      order: 4,
      title: 'Herr Niemand 3.0',
      totalTargets: 10,
      scenes: [{ id: 's1' }]
    }
  ];

  // Book 3 at 100% main targets, boss NOT beaten yet -> Book 4 stays locked with requiresBoss=true
  const withoutBoss = computeBookUnlockMap(fourBooks, {
    progressByBook: {
      'herr-niemand-tutorial': { t1: ['a', 'b'] },
      'herr-niemand': { b1: ['x', 'y'] },
      'herr-niemand-weltreise': { w1: ['1'], w2: ['2'] }
    },
    bossVictoryByBook: { 'herr-niemand-weltreise': false },
    persistedUnlocked: ['herr-niemand', 'herr-niemand-weltreise']
  });
  assert.equal(withoutBoss['herr-niemand-buch-4'].unlocked, false);
  assert.equal(withoutBoss['herr-niemand-buch-4'].requiresBoss, true);

  // Book 3 at 100% main targets AND boss beaten -> Book 4 newlyEarned=true!
  const withBoss = computeBookUnlockMap(fourBooks, {
    progressByBook: {
      'herr-niemand-tutorial': { t1: ['a', 'b'] },
      'herr-niemand': { b1: ['x', 'y'] },
      'herr-niemand-weltreise': { w1: ['1'], w2: ['2'] }
    },
    bossVictoryByBook: { 'herr-niemand-weltreise': true },
    persistedUnlocked: ['herr-niemand', 'herr-niemand-weltreise']
  });
  assert.equal(withBoss['herr-niemand-buch-4'].unlocked, true);
  assert.equal(withBoss['herr-niemand-buch-4'].requiresBoss, false);
  assert.equal(withBoss['herr-niemand-buch-4'].newlyEarned, true);
});
