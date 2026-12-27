import { encodeProgressBackup, isBackupStorageKey } from './updates.js';

export const TRILOGY_ORDER = [
  'herr-niemand-tutorial',
  'herr-niemand',
  'herr-niemand-weltreise'
];

export const DEFAULT_SEASON_TITLES = {
  1: 'Staffel I · Die Bademantel-Akten',
  2: 'Staffel II · Die Glitch-Akten'
};

export function getBookSeason(book) {
  const n = Number(book?.season ?? book?.meta?.season);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export const TRILOGY_MIGRATION_KEY = 'wimmelbuch_trilogy_v3_migrated';
export const PRE_V3_AUTO_BACKUP_KEY = 'wimmelbuch_pre_v3_auto_backup';
export const UNLOCKED_BOOKS_KEY = 'wimmelbuch_unlocked_books';
export const FREEPLAY_ALL_KEY = 'wimmelbuch_freeplay_all';
export const LAST_BOOK_KEY = 'wimmelbuch_last_book';
export const INTRO_SEEN_KEY = 'wimmelbuch_intro_seen';
export const TUTORIAL_COACH_DONE_KEY = 'wimmelbuch_tutorial_coach_done';

const MIGRATION_CLEAR_PREFIXES = [
  'wimmelbuch-progress:',
  'wimmelbuch_hashes_',
  'wimmelbuch_scene_badges_',
  'wimmelbuch_last_scene_',
  'wimmelbuch_seen_snapshot_',
  'boss_unlocked_',
  'boss_victory_',
  'boss_best_time_',
  'wimmelbuch_boss_'
];

const MIGRATION_CLEAR_EXACT = new Set([
  'wimmelbuch_trilogy_v2_migrated',
  'wimmelbuch-seen-intros-v1',
  'wimmelbuch_loot_inventory_v1',
  LAST_BOOK_KEY,
  INTRO_SEEN_KEY,
  TUTORIAL_COACH_DONE_KEY,
  UNLOCKED_BOOKS_KEY,
  FREEPLAY_ALL_KEY
]);

function isTruthyQueryFlag(val) {
  const s = String(val || '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes';
}

export function parseProgressionQueryFlags(search = '') {
  const params = new URLSearchParams(String(search || ''));
  return {
    unlockAll: isTruthyQueryFlag(params.get('unlockAll')),
    unlockBoss: isTruthyQueryFlag(params.get('unlockBoss')),
    testBlackHole: isTruthyQueryFlag(params.get('testBlackHole')),
    noIntro: isTruthyQueryFlag(params.get('noIntro')),
    skipMigration: isTruthyQueryFlag(params.get('skipMigration')),
    book: params.get('book') || ''
  };
}

export function runTrilogyFreshStartMigration(storage, { search = '', studioMode = false } = {}) {
  if (!storage || studioMode) return { migrated: false, removedKeysCount: 0, autoBackupSaved: false, reason: studioMode ? 'studio' : 'no-storage' };
  const flags = parseProgressionQueryFlags(search);
  if (flags.skipMigration) return { migrated: false, removedKeysCount: 0, autoBackupSaved: false, reason: 'skip-flag' };

  try {
    if (storage.getItem(TRILOGY_MIGRATION_KEY) === '1') {
      return { migrated: false, removedKeysCount: 0, autoBackupSaved: false, reason: 'already-migrated' };
    }
    const keysToRemove = [];
    const backupSnapshot = {};
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || k === PRE_V3_AUTO_BACKUP_KEY) continue;
      const val = storage.getItem(k);
      if (isBackupStorageKey(k) && typeof val === 'string') {
        backupSnapshot[k] = val;
      }
      if (MIGRATION_CLEAR_EXACT.has(k) || MIGRATION_CLEAR_PREFIXES.some((p) => k.startsWith(p))) {
        keysToRemove.push(k);
      }
    }
    let autoBackupSaved = false;
    if (Object.keys(backupSnapshot).length > 0 && !storage.getItem(PRE_V3_AUTO_BACKUP_KEY)) {
      const autoCode = encodeProgressBackup(backupSnapshot);
      storage.setItem(PRE_V3_AUTO_BACKUP_KEY, autoCode);
      autoBackupSaved = true;
    }
    for (const k of keysToRemove) {
      storage.removeItem(k);
    }
    storage.setItem(TRILOGY_MIGRATION_KEY, '1');
    return { migrated: true, removedKeysCount: keysToRemove.length, autoBackupSaved, reason: 'fresh-start' };
  } catch {
    return { migrated: false, removedKeysCount: 0, autoBackupSaved: false, reason: 'storage-error' };
  }
}

export function sortBooksInCampaignOrder(books) {
  if (!Array.isArray(books)) return [];
  return [...books].sort((a, b) => {
    const seasonA = getBookSeason(a);
    const seasonB = getBookSeason(b);
    if (seasonA !== seasonB) return seasonA - seasonB;

    const orderA = Number.isFinite(Number(a?.order)) ? Number(a.order) : 999;
    const orderB = Number.isFinite(Number(b?.order)) ? Number(b.order) : 999;
    if (orderA !== orderB) return orderA - orderB;

    const idxA = TRILOGY_ORDER.indexOf(a?.id);
    const idxB = TRILOGY_ORDER.indexOf(b?.id);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;

    return String(a?.id || '').localeCompare(String(b?.id || ''), 'de');
  });
}

export function getSeasonGroups(books) {
  const ordered = sortBooksInCampaignOrder(books);
  const bySeason = new Map();
  for (const book of ordered) {
    const season = getBookSeason(book);
    if (!bySeason.has(season)) {
      bySeason.set(season, {
        season,
        title: book?.seasonTitle || DEFAULT_SEASON_TITLES[season] || `Staffel ${season}`,
        books: []
      });
    } else if (book?.seasonTitle && !bySeason.get(season).books.some((b) => b?.seasonTitle)) {
      bySeason.get(season).title = book.seasonTitle;
    }
    bySeason.get(season).books.push(book);
  }
  return [...bySeason.values()].sort((a, b) => a.season - b.season);
}

export function computeBookCompletion(bookMeta, progressByScene) {
  const total = Number(bookMeta?.totalTargets || 0);
  const allowedScenes =
    Array.isArray(bookMeta?.scenes) && bookMeta.scenes.length > 0
      ? new Set(bookMeta.scenes.map((s) => s.id))
      : null;

  let found = 0;
  if (progressByScene && typeof progressByScene === 'object') {
    for (const [sceneId, ids] of Object.entries(progressByScene)) {
      if (allowedScenes && !allowedScenes.has(sceneId)) continue;
      if (Array.isArray(ids)) found += new Set(ids).size;
    }
  }
  if (total > 0 && found > total) found = total;
  const pct = total > 0 ? Math.round((found / total) * 100) : 0;
  return {
    found,
    total,
    pct,
    isComplete: total > 0 && found >= total
  };
}

export function computeBookUnlockMap(
  books,
  {
    progressByBook = {},
    bossVictoryByBook = {},
    persistedUnlocked = [],
    freeplayAll = false,
    studioMode = false,
    search = ''
  } = {}
) {
  const seasonGroups = getSeasonGroups(books);
  const flags = parseProgressionQueryFlags(search);
  const persistedSet = new Set(Array.isArray(persistedUnlocked) ? persistedUnlocked : []);
  const map = {};

  for (const group of seasonGroups) {
    const ordered = group.books;
    for (let i = 0; i < ordered.length; i++) {
      const book = ordered[i];
      if (i === 0) {
        map[book.id] = {
          unlocked: true,
          reason: 'starter',
          requiresBookId: null,
          requiresBookTitle: '',
          requiresFound: 0,
          requiresTotal: 0,
          requiresBoss: false,
          newlyEarned: false
        };
        continue;
      }

      const prev = ordered[i - 1];
      const prevComp = computeBookCompletion(prev, progressByBook?.[prev.id] || {});
      const prevNeedsBoss = Boolean(prev?.hasBoss);
      const prevBossCleared = Boolean(bossVictoryByBook?.[prev.id]);
      const prevEarned = prevComp.isComplete && (!prevNeedsBoss || prevBossCleared);
      const isBossDeepLink = (flags.unlockBoss || flags.testBlackHole) && book.id === 'herr-niemand-weltreise';

      let unlocked = false;
      let reason = 'locked';
      let newlyEarned = false;

      if (studioMode) {
        unlocked = true;
        reason = 'studio';
      } else if (freeplayAll) {
        unlocked = true;
        reason = 'freeplay';
      } else if (flags.unlockAll) {
        unlocked = true;
        reason = 'query';
      } else if (isBossDeepLink) {
        unlocked = true;
        reason = 'boss-deeplink';
      } else if (prevEarned) {
        unlocked = true;
        reason = 'earned';
        newlyEarned = !persistedSet.has(book.id);
      } else if (persistedSet.has(book.id)) {
        unlocked = true;
        reason = 'persisted';
      }

      map[book.id] = {
        unlocked,
        reason,
        requiresBookId: prev.id,
        requiresBookTitle: prev.title || prev.id,
        requiresFound: prevComp.found,
        requiresTotal: prevComp.total,
        requiresBoss: Boolean(!unlocked && prevNeedsBoss && prevComp.isComplete && !prevBossCleared),
        newlyEarned
      };
    }
  }

  return map;
}

export function pickInitialBookId(
  books,
  unlockMap,
  { requestedBookId = '', lastBookId = '', defaultBookId = 'herr-niemand-tutorial' } = {}
) {
  const ordered = sortBooksInCampaignOrder(books);
  if (!ordered.length) return defaultBookId;

  const isOpen = (id) => {
    if (!id) return false;
    const exists = ordered.some((b) => b.id === id);
    if (!exists) return false;
    return unlockMap?.[id]?.unlocked !== false;
  };

  if (isOpen(requestedBookId)) return requestedBookId;
  if (isOpen(lastBookId)) return lastBookId;
  if (isOpen(defaultBookId)) return defaultBookId;
  const firstOpen = ordered.find((b) => unlockMap?.[b.id]?.unlocked !== false);
  return firstOpen ? firstOpen.id : ordered[0].id;
}

export function shouldAutoShowPostTutorialIntro({
  newlyUnlockedIds = [],
  introSeen = false,
  studioMode = false,
  offlineBundle = false,
  search = ''
} = {}) {
  if (!Array.isArray(newlyUnlockedIds) || !newlyUnlockedIds.includes('herr-niemand')) {
    return false;
  }
  if (introSeen || studioMode || offlineBundle) return false;
  const flags = parseProgressionQueryFlags(search);
  if (flags.noIntro || flags.testBlackHole || flags.unlockBoss) {
    return false;
  }
  return true;
}
