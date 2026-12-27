import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { computeSceneContentHash } from '../src/scripts/scene-hash.mjs';
import {
  escapeHtml,
  buildBooksSnapshot,
  diffBooksSnapshot,
  backfillPlayedSceneHashes,
  findChangedPlayedScenes,
  applySceneResetChoice,
  recordSceneHashOnFind,
  mergeSceneBadges,
  buildUpdateBannerText
} from '../src/web/updates.js';

test('computeSceneContentHash ignores copy edits and changes on geometry/tile edits', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-hash-test-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'tiles'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'tiles/t-0-0.webp'), Buffer.from('tile-bytes-v1'));

    const baseScene = {
      id: '01-test',
      title: 'Originaltitel',
      story: 'Alte Story',
      difficulty: 2,
      difficultyLabel: 'Leicht',
      tiles: { items: ['tiles/t-0-0.webp'] },
      targets: [
        { id: 'b', label: 'Ziel B', hint: 'Hinweis B', x: 0.25001, y: 0.5, radius: 0.02 },
        { id: 'a', label: 'Ziel A', hint: 'Hinweis A', x: 0.1, y: 0.2, radius: 0.03 }
      ]
    };

    const h1 = await computeSceneContentHash(tmpDir, baseScene);
    assert.match(h1, /^[0-9a-f]{12}$/);

    // Copy/order-only changes MUST keep identical hash
    const copyChanged = {
      ...baseScene,
      title: 'Neuer Titel',
      story: 'Tippfehler korrigiert',
      difficulty: 4,
      difficultyLabel: 'Schwer',
      targets: [
        { id: 'a', label: 'Anderes Label', hint: 'Neuer Tipp', x: 0.10002, y: 0.2, radius: 0.03 },
        { id: 'b', label: 'B neu', hint: 'B Tipp', x: 0.25004, y: 0.5, radius: 0.02 }
      ]
    };
    const hCopy = await computeSceneContentHash(tmpDir, copyChanged);
    assert.equal(hCopy, h1);

    // Target geometry change MUST change hash
    const coordChanged = {
      ...baseScene,
      targets: [
        { id: 'a', x: 0.15, y: 0.2, radius: 0.03 },
        { id: 'b', x: 0.25, y: 0.5, radius: 0.02 }
      ]
    };
    const hCoord = await computeSceneContentHash(tmpDir, coordChanged);
    assert.notEqual(hCoord, h1);

    // Target ID change MUST change hash
    const idChanged = {
      ...baseScene,
      targets: [
        { id: 'a', x: 0.1, y: 0.2, radius: 0.03 },
        { id: 'c', x: 0.25, y: 0.5, radius: 0.02 }
      ]
    };
    const hId = await computeSceneContentHash(tmpDir, idChanged);
    assert.notEqual(hId, h1);

    // Tile bytes change MUST change hash
    await fs.writeFile(path.join(tmpDir, 'tiles/t-0-0.webp'), Buffer.from('tile-bytes-v2'));
    const hTile = await computeSceneContentHash(tmpDir, baseScene);
    assert.notEqual(hTile, h1);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('diffBooksSnapshot handles initial visit, new scenes, and updated hashes', () => {
  const current = [
    {
      id: 'b1',
      title: 'Buch 1',
      scenes: [
        { id: 's1', title: 'Szene 1', contentHash: '111111111111' },
        { id: 's2', title: 'Szene 2', contentHash: '222222222222' },
        { id: 's3', title: 'Szene 3', contentHash: '333333333333' }
      ]
    }
  ];

  const initDiff = diffBooksSnapshot(null, current);
  assert.equal(initDiff.isInitial, true);
  assert.equal(initDiff.totalChanges, 0);

  const prev = buildBooksSnapshot('v1', [
    {
      id: 'b1',
      title: 'Buch 1',
      scenes: [
        { id: 's1', title: 'Szene 1', contentHash: '111111111111' },
        { id: 's2', title: 'Szene 2', contentHash: 'aaaaaaaaaaaa' }
      ]
    }
  ]);

  const diff = diffBooksSnapshot(prev, current);
  assert.equal(diff.isInitial, false);
  assert.equal(diff.totalChanges, 2);
  assert.deepEqual(diff.newScenes.map((x) => x.sceneId), ['s3']);
  assert.deepEqual(diff.updatedScenes.map((x) => x.sceneId), ['s2']);

  const badges = mergeSceneBadges({ s1: 'updated' }, diff, 'b1');
  assert.equal(badges.s3, 'new');
  assert.equal(badges.s2, 'updated');
  assert.equal(badges.s1, 'updated');
});

test('backfillPlayedSceneHashes only records hashes for played scenes without stored hash', () => {
  const scenes = [
    { id: 's1', contentHash: 'hash1' },
    { id: 's2', contentHash: 'hash2' },
    { id: 's3', contentHash: 'hash3' }
  ];
  const found = { s1: ['t1'], s2: [], s3: ['t2'] };
  const stored = { s3: 'oldhash3' };
  const res = backfillPlayedSceneHashes(scenes, found, stored);
  assert.equal(res.changed, true);
  assert.deepEqual(res.hashes, { s3: 'oldhash3', s1: 'hash1' });

  const res2 = backfillPlayedSceneHashes(scenes, found, res.hashes);
  assert.equal(res2.changed, false);
});

test('findChangedPlayedScenes and applySceneResetChoice handle reset and keep-progress', () => {
  const scenes = [
    {
      id: 's1',
      title: 'Welt 1',
      contentHash: 'newhash1',
      targets: [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    },
    {
      id: 's2',
      title: 'Welt 2',
      contentHash: 'newhash2',
      targets: [{ id: 'x' }, { id: 'y' }]
    },
    {
      id: 's3',
      title: 'Welt 3',
      contentHash: 'samehash3',
      targets: [{ id: 'm' }]
    },
    {
      id: 's4',
      title: 'Welt 4 (ungespielt)',
      contentHash: 'newhash4',
      targets: [{ id: 'u' }]
    }
  ];

  const found = {
    s1: ['a', 'removed-id'],
    s2: ['x'],
    s3: ['m'],
    s4: []
  };
  const hashes = {
    s1: 'oldhash1',
    s2: 'oldhash2',
    s3: 'samehash3',
    s4: 'oldhash4'
  };

  const changed = findChangedPlayedScenes(scenes, found, hashes);
  assert.deepEqual(changed.map((c) => c.sceneId), ['s1', 's2']);
  assert.equal(changed[0].keptCount, 1);
  assert.equal(changed[0].removedCount, 1);
  assert.equal(changed[0].remainingTargets, 2);

  // keep-progress on s1: drops removed-id, keeps a, leaves b & c unfound, updates hash
  const keepRes = applySceneResetChoice(found, hashes, scenes[0], 'keep-progress');
  assert.deepEqual(keepRes.foundByScene.s1, ['a']);
  assert.deepEqual(keepRes.foundByScene.s2, ['x']);
  assert.deepEqual(keepRes.foundByScene.s3, ['m']);
  assert.equal(keepRes.storedHashes.s1, 'newhash1');
  assert.equal(found.s1.length, 2, 'must not mutate input object');

  // reset-scene on s2: clears ONLY s2 & updates its hash
  const resetRes = applySceneResetChoice(keepRes.foundByScene, keepRes.storedHashes, scenes[1], 'reset-scene');
  assert.deepEqual(resetRes.foundByScene.s2, []);
  assert.deepEqual(resetRes.foundByScene.s1, ['a']);
  assert.deepEqual(resetRes.foundByScene.s3, ['m']);
  assert.equal(resetRes.storedHashes.s2, 'newhash2');
  assert.deepEqual(findChangedPlayedScenes(scenes, resetRes.foundByScene, resetRes.storedHashes), []);
});

test('recordSceneHashOnFind, buildUpdateBannerText, and escapeHtml', () => {
  const rec = recordSceneHashOnFind({}, { id: 's1', contentHash: 'abc123' });
  assert.equal(rec.changed, true);
  assert.deepEqual(rec.hashes, { s1: 'abc123' });
  assert.equal(recordSceneHashOnFind(rec.hashes, { id: 's1', contentHash: 'other' }).changed, false);

  assert.equal(
    buildUpdateBannerText({ version: 'v2', totalScenes: 99, books: [] }, null),
    'Neue Version verfügbar (99 Welten) – jetzt aktualisieren!'
  );

  const snap = buildBooksSnapshot('v1', [{ id: 'b', scenes: [{ id: 's1', contentHash: 'h1' }] }]);
  assert.equal(
    buildUpdateBannerText({
      version: 'v2',
      totalScenes: 2,
      books: [{ id: 'b', scenes: [{ id: 's1', contentHash: 'h2' }, { id: 's2', contentHash: 'h3' }] }]
    }, snap),
    'Neue Version verfügbar (1 neue Welt, 1 aktualisiert) – jetzt aktualisieren!'
  );

  assert.equal(escapeHtml('<img src="x" onerror=\'y\'>&'), '&lt;img src=&quot;x&quot; onerror=&#39;y&#39;&gt;&amp;');
});

import { isBackupStorageKey, encodeProgressBackup, decodeProgressBackup } from '../src/web/updates.js';

test('backup codec preserves trilogy progression, intro, and coach keys', () => {
  assert.equal(isBackupStorageKey('wimmelbuch_trilogy_v2_migrated'), true);
  assert.equal(isBackupStorageKey('wimmelbuch_trilogy_v3_migrated'), true);
  assert.equal(isBackupStorageKey('wimmelbuch_unlocked_books'), true);
  assert.equal(isBackupStorageKey('wimmelbuch_freeplay_all'), true);
  assert.equal(isBackupStorageKey('wimmelbuch_last_book'), true);
  assert.equal(isBackupStorageKey('wimmelbuch_intro_seen'), true);
  assert.equal(isBackupStorageKey('wimmelbuch_tutorial_coach_done'), true);

  const code = encodeProgressBackup({
    'wimmelbuch-progress:herr-niemand-tutorial': JSON.stringify({ '01-tag-1-treppenhaus': ['niemand', 'taube'] }),
    wimmelbuch_unlocked_books: '["herr-niemand"]',
    wimmelbuch_intro_seen: '1',
    wimmelbuch_trilogy_v3_migrated: '1',
    unrelated_secret: 'ignore-me'
  });
  const decoded = decodeProgressBackup(code);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.stats.totalFound, 2);
  assert.equal(decoded.entries.wimmelbuch_unlocked_books, '["herr-niemand"]');
  assert.equal(decoded.entries.wimmelbuch_intro_seen, '1');
  assert.equal(decoded.entries.wimmelbuch_trilogy_v3_migrated, '1');
  assert.equal(decoded.entries.unrelated_secret, undefined);
});
