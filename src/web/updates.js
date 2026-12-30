import { escapeHtml } from './utils/html.js';

export const SEEN_SNAPSHOT_KEY = 'wimmelbuch_seen_snapshot_v1';
export const NOTIFY_OPTIN_KEY = 'wimmelbuch_notify_optin';

export { escapeHtml };

export function getHashesStorageKey(bookId) {
  return `wimmelbuch_hashes_${bookId}`;
}

export function getBadgesStorageKey(bookId) {
  return `wimmelbuch_scene_badges_${bookId}`;
}

export function buildBooksSnapshot(version, books) {
  const snapshotBooks = {};
  for (const book of Array.isArray(books) ? books : []) {
    if (!book?.id) continue;
    const sceneMap = {};
    for (const sc of Array.isArray(book.scenes) ? book.scenes : []) {
      if (!sc?.id) continue;
      sceneMap[sc.id] = sc.contentHash || '';
    }
    snapshotBooks[book.id] = sceneMap;
  }
  return {
    version: version || '',
    books: snapshotBooks
  };
}

export function diffBooksSnapshot(prevSnapshot, currentBooks) {
  if (!prevSnapshot || !prevSnapshot.books || typeof prevSnapshot.books !== 'object') {
    return { isInitial: true, newScenes: [], updatedScenes: [], totalChanges: 0 };
  }

  const newScenes = [];
  const updatedScenes = [];

  for (const book of Array.isArray(currentBooks) ? currentBooks : []) {
    if (!book?.id) continue;
    const prevBook = prevSnapshot.books[book.id];
    const hasPrevBook = Boolean(prevBook && typeof prevBook === 'object');
    for (const sc of Array.isArray(book.scenes) ? book.scenes : []) {
      if (!sc?.id) continue;
      if (!hasPrevBook || !Object.prototype.hasOwnProperty.call(prevBook, sc.id)) {
        newScenes.push({
          bookId: book.id,
          bookTitle: book.title || book.id,
          sceneId: sc.id,
          sceneTitle: sc.title || sc.id,
          status: 'new'
        });
      } else if (prevBook[sc.id] && sc.contentHash && prevBook[sc.id] !== sc.contentHash) {
        updatedScenes.push({
          bookId: book.id,
          bookTitle: book.title || book.id,
          sceneId: sc.id,
          sceneTitle: sc.title || sc.id,
          status: 'updated'
        });
      }
    }
  }

  return {
    isInitial: false,
    newScenes,
    updatedScenes,
    totalChanges: newScenes.length + updatedScenes.length
  };
}

export function backfillPlayedSceneHashes(scenes, foundByScene, storedHashes) {
  const next = { ...(storedHashes && typeof storedHashes === 'object' ? storedHashes : {}) };
  let changed = false;
  for (const sc of Array.isArray(scenes) ? scenes : []) {
    if (!sc?.id || !sc.contentHash) continue;
    const foundIds = Array.isArray(foundByScene?.[sc.id]) ? foundByScene[sc.id] : [];
    if (foundIds.length > 0 && !next[sc.id]) {
      next[sc.id] = sc.contentHash;
      changed = true;
    }
  }
  return { hashes: next, changed };
}

export function findChangedPlayedScenes(scenes, foundByScene, storedHashes) {
  const changedScenes = [];
  for (const sc of Array.isArray(scenes) ? scenes : []) {
    if (!sc?.id || !sc.contentHash) continue;
    const foundIds = Array.isArray(foundByScene?.[sc.id]) ? foundByScene[sc.id] : [];
    if (foundIds.length === 0) continue;
    const prevHash = storedHashes?.[sc.id];
    if (!prevHash || prevHash === sc.contentHash) continue;

    const targets = Array.isArray(sc.targets) ? sc.targets : [];
    const validIds = new Set(targets.map((t) => t.id));
    const uniqueFound = [...new Set(foundIds)];
    const keptCount = uniqueFound.filter((id) => validIds.has(id)).length;
    const removedCount = uniqueFound.length - keptCount;
    const remainingTargets = Math.max(0, targets.length - keptCount);

    changedScenes.push({
      sceneId: sc.id,
      title: sc.title || sc.id,
      contentHash: sc.contentHash,
      foundCount: uniqueFound.length,
      totalTargets: targets.length,
      keptCount,
      removedCount,
      remainingTargets
    });
  }
  return changedScenes;
}

export function applySceneResetChoice(foundByScene, storedHashes, scene, choice) {
  const nextFound = {};
  for (const [k, v] of Object.entries(foundByScene && typeof foundByScene === 'object' ? foundByScene : {})) {
    nextFound[k] = Array.isArray(v) ? [...v] : [];
  }
  const nextHashes = { ...(storedHashes && typeof storedHashes === 'object' ? storedHashes : {}) };

  if (!scene?.id) {
    return { foundByScene: nextFound, storedHashes: nextHashes };
  }

  if (choice === 'reset-scene') {
    nextFound[scene.id] = [];
  } else if (choice === 'keep-progress') {
    const validIds = new Set((Array.isArray(scene.targets) ? scene.targets : []).map((t) => t.id));
    const current = Array.isArray(nextFound[scene.id]) ? nextFound[scene.id] : [];
    nextFound[scene.id] = [...new Set(current)].filter((id) => validIds.has(id));
  }

  if (scene.contentHash) {
    nextHashes[scene.id] = scene.contentHash;
  }

  return { foundByScene: nextFound, storedHashes: nextHashes };
}

export function recordSceneHashOnFind(storedHashes, scene) {
  const current = storedHashes && typeof storedHashes === 'object' ? storedHashes : {};
  if (scene?.id && scene?.contentHash && !current[scene.id]) {
    return {
      hashes: { ...current, [scene.id]: scene.contentHash },
      changed: true
    };
  }
  return { hashes: current, changed: false };
}

export function mergeSceneBadges(existingBadges, diff, bookId) {
  const next = { ...(existingBadges && typeof existingBadges === 'object' ? existingBadges : {}) };
  for (const item of diff?.newScenes || []) {
    if (item.bookId === bookId) next[item.sceneId] = 'new';
  }
  for (const item of diff?.updatedScenes || []) {
    if (item.bookId === bookId && next[item.sceneId] !== 'new') {
      next[item.sceneId] = 'updated';
    }
  }
  return next;
}

export function buildUpdateBannerText(remote, currentSnapshot) {
  if (Array.isArray(remote?.books) && remote.books.length > 0 && currentSnapshot) {
    const diff = diffBooksSnapshot(currentSnapshot, remote.books);
    if (diff.totalChanges > 0) {
      const parts = [];
      if (diff.newScenes.length > 0) {
        parts.push(diff.newScenes.length === 1 ? '1 neue Welt' : `${diff.newScenes.length} neue Welten`);
      }
      if (diff.updatedScenes.length > 0) {
        parts.push(diff.updatedScenes.length === 1 ? '1 aktualisiert' : `${diff.updatedScenes.length} aktualisiert`);
      }
      return `Neue Version verfügbar (${parts.join(', ')}) – jetzt aktualisieren!`;
    }
  }
  const sceneHint = Number(remote?.totalScenes) > 0 ? ` (${remote.totalScenes} Welten)` : '';
  return `Neue Version verfügbar${sceneHint} – jetzt aktualisieren!`;
}

export const BACKUP_PREFIX = 'WB1-';

export function isBackupStorageKey(key) {
  const k = String(key || '');
  return (
    k.startsWith('wimmelbuch-progress:') ||
    k.startsWith('wimmelbuch_hashes_') ||
    k.startsWith('wimmelbuch_scene_badges_') ||
    k.startsWith('wimmelbuch_last_scene_') ||
    k.startsWith('boss_unlocked_') ||
    k.startsWith('boss_victory_') ||
    k.startsWith('boss_best_time_') ||
    k.startsWith('wimmelbuch_boss_') ||
    /^wimmelbuch_trilogy_v\d+_migrated$/.test(k) ||
    k === 'wimmelbuch_unlocked_books' ||
    k === 'wimmelbuch_freeplay_all' ||
    k === 'wimmelbuch_last_book' ||
    k === 'wimmelbuch_intro_seen' ||
    k === 'wimmelbuch_tutorial_coach_done' ||
    k === 'wimmelbuch-seen-intros-v1' ||
    k === 'wimmelbuch_loot_inventory_v1'
  );
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa === 'function'
    ? btoa(binary)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(str) {
  const normalized = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

export function encodeProgressBackup(storageObj) {
  const data = {};
  if (storageObj && typeof storageObj === 'object') {
    for (const [k, v] of Object.entries(storageObj)) {
      if (isBackupStorageKey(k) && typeof v === 'string') {
        data[k] = v;
      }
    }
  }
  const payload = JSON.stringify({ v: 1, ts: new Date().toISOString(), data });
  const bytes = new TextEncoder().encode(payload);
  return BACKUP_PREFIX + bytesToBase64Url(bytes);
}

export function decodeProgressBackup(code) {
  const trimmed = String(code || '').trim().replace(/\s+/g, '');
  if (!trimmed.startsWith(BACKUP_PREFIX)) {
    return { ok: false, error: 'Ungültiger Code – muss mit „WB1-“ beginnen.' };
  }
  let parsed;
  try {
    const raw = trimmed.slice(BACKUP_PREFIX.length);
    if (!raw) throw new Error('leer');
    const json = new TextDecoder().decode(base64UrlToBytes(raw));
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: 'Backup-Code konnte nicht gelesen werden (beschädigt oder unvollständig).' };
  }
  if (!parsed || typeof parsed !== 'object' || parsed.v !== 1 || !parsed.data || typeof parsed.data !== 'object') {
    return { ok: false, error: 'Backup-Format wird nicht unterstützt.' };
  }
  const entries = {};
  let keysCount = 0;
  let totalFound = 0;
  for (const [k, v] of Object.entries(parsed.data)) {
    if (!isBackupStorageKey(k) || typeof v !== 'string') continue;
    entries[k] = v;
    keysCount++;
    if (k.startsWith('wimmelbuch-progress:')) {
      try {
        const map = JSON.parse(v);
        if (map && typeof map === 'object') {
          for (const ids of Object.values(map)) {
            if (Array.isArray(ids)) totalFound += ids.length;
          }
        }
      } catch {
        return { ok: false, error: `Ungültige Fortschrittsdaten in Schlüssel „${k}“.` };
      }
    }
  }
  if (keysCount === 0) {
    return { ok: false, error: 'Der Backup-Code enthält keine gültigen Spielstandsdaten.' };
  }
  return {
    ok: true,
    entries,
    stats: {
      keysCount,
      totalFound,
      createdAt: typeof parsed.ts === 'string' ? parsed.ts : ''
    }
  };
}

export function withAssetVersion(url, version) {
  if (!url || !version) return url || '';
  const str = String(url);
  if (str.startsWith('data:')) return str;
  if (/(?:[?&])v=/.test(str)) return str;
  const sep = str.includes('?') ? '&' : '?';
  return `${str}${sep}v=${encodeURIComponent(String(version))}`;
}
