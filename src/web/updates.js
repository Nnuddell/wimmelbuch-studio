export const SEEN_SNAPSHOT_KEY = 'wimmelbuch_seen_snapshot_v1';
export const NOTIFY_OPTIN_KEY = 'wimmelbuch_notify_optin';

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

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
