import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCollectiblesModel, getTrophyThumbPath, TROPHY_THUMB_MAP } from '../src/web/collectibles-ui.js';
import {
  bundleCssImports,
  DEV_ONLY_WEB_FILES,
  HUB3D_WEB_FILES,
  PROD_VENDOR_THREE_FILES,
  DEV_ONLY_ROOM_HUB_FILES
} from '../src/scripts/build-pages.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('buildCollectiblesModel aggregates season 1, spoiler-free locked boss, season 2 loot trophies, and hides season 99', () => {
  const books = [
    {
      id: 'herr-niemand-tutorial',
      season: 1,
      order: 1,
      title: 'Tutorial',
      spineTitle: 'Treppenhaus',
      spineTag: 'AKTE 00',
      totalTargets: 6,
      scenes: [{ id: 's0' }]
    },
    {
      id: 'herr-niemand',
      season: 1,
      order: 2,
      title: 'Band 1',
      spineTitle: 'Ausnahmezustand',
      spineTag: 'AKTE 01',
      totalTargets: 10,
      scenes: [{ id: 's1' }]
    },
    {
      id: 'herr-niemand-weltreise',
      season: 1,
      order: 3,
      hasBoss: true,
      title: 'Weltreise',
      spineTitle: 'Raum, Zeit & Bürokratie',
      spineTag: 'AKTE 02',
      totalTargets: 12,
      scenes: [{ id: 's2' }]
    },
    {
      id: 'herr-niemand-gaming-1',
      season: 2,
      order: 1,
      title: 'Spieler Eins',
      spineTag: 'PATCH 01',
      totalTargets: 30,
      scenes: [{ id: 'w1' }, { id: 'w2' }],
      lootTrophies: [
        { sceneId: 'w1', worldTitle: 'Kart-Stau', id: 'sternen-tuev', name: 'Sternen-TÜV', rarity: 'Legendär', emoji: '⭐', flavor: 'Abgelaufen.' },
        { sceneId: 'w2', worldTitle: 'Bunker', id: 'kronkorken', name: 'Kronkorken', rarity: 'Legendär', emoji: '🧾', flavor: 'Steuerpflichtig.' }
      ]
    },
    {
      id: 'herr-niemand-3d-prototyp',
      season: 99,
      order: 1,
      title: '3D-Werkstatt',
      totalTargets: 14,
      scenes: [{ id: 'p1' }],
      lootTrophies: [{ sceneId: 'p1', worldTitle: 'Proto', id: 'proto-loot', name: 'Ignorieren', rarity: 'DEV', emoji: '🧪', flavor: '' }]
    }
  ];

  const lockedModel = buildCollectiblesModel({
    books,
    progressByBook: {
      'herr-niemand-tutorial': { s0: ['a', 'b', 'c', 'd', 'e', 'f'] },
      'herr-niemand': { s1: ['x'] }
    },
    bossVictoryByBook: { 'herr-niemand-weltreise': false },
    bossBestTimeByBook: { 'herr-niemand-weltreise': 0 },
    lootInventory: {
      'herr-niemand-gaming-1:w1:sternen-tuev': { id: 'sternen-tuev', name: 'Sternen-TÜV', emoji: '⭐', rarity: 'Legendär', flavor: 'Abgelaufen.' }
    }
  });

  // Season 99 completely excluded
  assert.equal(lockedModel.trophies.some((t) => t.bookId === 'herr-niemand-3d-prototyp'), false);
  assert.equal(lockedModel.pinboard.certificates.some((c) => c.bookId === 'herr-niemand-3d-prototyp'), false);

  // Locked boss is strictly spoiler-free
  const lockedBossTrophy = lockedModel.trophies.find((t) => t.isBoss);
  assert.ok(lockedBossTrophy);
  assert.equal(lockedBossTrophy.unlocked, false);
  assert.equal(lockedBossTrophy.title, '???');
  assert.doesNotMatch(`${lockedBossTrophy.title} ${lockedBossTrophy.subtitle} ${lockedBossTrophy.hint} ${lockedBossTrophy.flavor}`, /mecha|taube|thermos/i);

  const lockedBossCert = lockedModel.pinboard.certificates.find((c) => c.isBoss);
  assert.ok(lockedBossCert);
  assert.equal(lockedBossCert.unlocked, false);
  assert.doesNotMatch(`${lockedBossCert.title} ${lockedBossCert.subtitle} ${lockedBossCert.hint} ${lockedBossCert.flavor}`, /mecha|taube|thermos/i);

  // Collected loot trophy unlocked, uncollected stays locked
  const loot1 = lockedModel.trophies.find((t) => t.id.includes('sternen-tuev'));
  const loot2 = lockedModel.trophies.find((t) => t.id.includes('kronkorken'));
  assert.equal(loot1.unlocked, true);
  assert.equal(loot1.tier, 1);
  assert.equal(loot2.unlocked, false);
  assert.equal(loot2.emoji, '?');

  // Tutorial book completed -> trophy + cert unlocked
  assert.equal(lockedModel.trophies.find((t) => t.bookId === 'herr-niemand-tutorial').unlocked, true);
  assert.equal(lockedModel.pinboard.certificates.find((c) => c.bookId === 'herr-niemand-tutorial').unlocked, true);

  // Investigation pinboard statusCard aggregates accurately & excludes season 99
  const statusLocked = lockedModel.pinboard.statusCard;
  assert.ok(statusLocked);
  assert.equal(statusLocked.id, 'pin:status-summary');
  assert.equal(statusLocked.kind, 'status-card');
  assert.equal(statusLocked.unlocked, true);
  assert.equal(statusLocked.foundTargets, 7);
  assert.equal(statusLocked.totalTargets, 58);
  assert.equal(statusLocked.pct, Math.round((7 / 58) * 100));
  assert.equal(statusLocked.booksCompleted, 1);
  assert.equal(statusLocked.booksTotal, 4);
  assert.equal(statusLocked.trophiesCollected, 2);
  assert.equal(statusLocked.trophiesTotal, 6);
  assert.equal(statusLocked.archiveCollected, lockedModel.summary.collected);
  assert.equal(statusLocked.archiveTotal, lockedModel.summary.total);
  assert.equal(statusLocked.isAllComplete, false);
  assert.equal(lockedModel.summary.pinboardTotal, 7);

  // Unlocked boss reveals name & formatted best time
  const wonModel = buildCollectiblesModel({
    books,
    progressByBook: {
      'herr-niemand-tutorial': { s0: ['a', 'b', 'c', 'd', 'e', 'f'] },
      'herr-niemand': { s1: Array.from({ length: 10 }, (_, i) => `k${i}`) },
      'herr-niemand-weltreise': { s2: Array.from({ length: 12 }, (_, i) => `w${i}`) },
      'herr-niemand-gaming-1': { w1: Array.from({ length: 15 }, (_, i) => `g${i}`), w2: Array.from({ length: 15 }, (_, i) => `h${i}`) }
    },
    bossVictoryByBook: { 'herr-niemand-weltreise': true },
    bossBestTimeByBook: { 'herr-niemand-weltreise': 75400 },
    lootInventory: {}
  });
  const wonBoss = wonModel.trophies.find((t) => t.isBoss);
  assert.equal(wonBoss.unlocked, true);
  assert.equal(wonBoss.title, 'MECHA-TAUBE 4700');
  assert.match(wonBoss.bestText, /01:15/);
  assert.equal(wonBoss.canOpenFullCert, true);
  assert.equal(wonModel.pinboard.statusCard.isAllComplete, true);
  assert.equal(wonModel.pinboard.statusCard.pct, 100);
  assert.equal(wonModel.pinboard.statusCard.booksCompleted, 4);
});

test('buildCollectiblesModel works cleanly for prod book list (no season 2)', () => {
  const prodBooks = [
    { id: 'herr-niemand-tutorial', season: 1, order: 1, title: 'Tut', totalTargets: 6, scenes: [{ id: 's0' }] },
    { id: 'herr-niemand', season: 1, order: 2, title: 'B1', totalTargets: 6, scenes: [{ id: 's1' }] }
  ];
  const m = buildCollectiblesModel({ books: prodBooks, progressByBook: { 'herr-niemand-tutorial': { s0: ['1', '2', '3'] } } });
  assert.equal(m.trophies.length, 2);
  assert.equal(m.pinboard.murals.length, 1);
  assert.equal(m.pinboard.murals[0].season, 1);
  assert.equal(m.summary.trophiesTotal, 2);
  assert.equal(m.pinboard.statusCard.foundTargets, 3);
  assert.equal(m.pinboard.statusCard.totalTargets, 12);
  assert.equal(m.pinboard.statusCard.pct, 25);
  assert.equal(m.pinboard.statusCard.booksTotal, 2);
  assert.equal(m.pinboard.statusCard.trophiesTotal, 2);
  assert.equal(m.pinboard.statusCard.isAllComplete, false);
});

test('bundleCssImports includes 11-hub3d.css and build channel sets isolate dev-only modules & Three.js addons', async () => {
  const cssEntry = path.join(PROJECT_ROOT, 'src', 'web', 'styles.css');
  const bundledCss = await bundleCssImports(cssEntry);

  assert.equal(bundledCss.includes('.hub3d-stage'), true);
  assert.equal(bundledCss.includes('.hub3d-options-panel'), true);
  assert.equal(bundledCss.includes('.hub3d-inspect-backdrop'), true);

  assert.deepEqual([...DEV_ONLY_WEB_FILES].sort(), ['qa-mode.js', 'viewer-3d.js']);
  for (const fname of [
    'apartment-3d.js',
    'apartment-3d-env.js',
    'apartment-bookshelf-3d.js',
    'apartment-collectibles-3d.js',
    'trophy-inspector-3d.js',
    'collectibles-ui.js',
    'hub3d-options-ui.js'
  ]) {
    assert.equal(HUB3D_WEB_FILES.has(fname), true, `HUB3D_WEB_FILES missing ${fname}`);
    assert.equal(DEV_ONLY_WEB_FILES.has(fname), false, `${fname} must no longer be dev-only`);
  }

  assert.deepEqual(
    [...PROD_VENDOR_THREE_FILES].sort(),
    [
      'vendor/three/addons/libs/meshopt_decoder.module.js',
      'vendor/three/addons/loaders/GLTFLoader.js',
      'vendor/three/addons/utils/BufferGeometryUtils.js',
      'vendor/three/addons/utils/SkeletonUtils.js',
      'vendor/three/three.core.js',
      'vendor/three/three.module.js'
    ]
  );
  assert.equal(PROD_VENDOR_THREE_FILES.has('vendor/three/addons/controls/OrbitControls.js'), false);
  assert.equal(PROD_VENDOR_THREE_FILES.has('vendor/three/addons/environments/RoomEnvironment.js'), false);
  assert.equal(DEV_ONLY_ROOM_HUB_FILES.has('trophies-s2.glb'), true);
  assert.equal(DEV_ONLY_ROOM_HUB_FILES.has('trophies-s1.glb'), false);
});

test('getTrophyThumbPath strictly hides locked/boss thumbs and maps all 4 S1 + 8 S2 WebP assets with emoji fallback', () => {
  // Locked boss & locked loot must never expose thumbnail path (spoiler-free)
  assert.equal(getTrophyThumbPath({ id: 'boss-mecha-taube', isBoss: true, unlocked: false }), '');
  assert.equal(getTrophyThumbPath({ id: 'book-trophy:herr-niemand-tutorial', unlocked: false }), '');
  assert.equal(getTrophyThumbPath({ id: 'loot:b:s:sternen-tuev', trophyId: 'sternen-tuev', unlocked: false }), '');
  assert.equal(getTrophyThumbPath({ id: 'loot:b:w7:glatzen-peruecke', trophyId: 'glatzen-peruecke', unlocked: false }), '');
  assert.equal(getTrophyThumbPath({ id: 'loot:b:w8:quassel-kopf', trophyId: 'quassel-kopf', unlocked: false }), '');
  assert.equal(getTrophyThumbPath(null), '');

  // Unlocked S1 + S2 trophies map cleanly
  assert.equal(Object.keys(TROPHY_THUMB_MAP).length, 12);
  const expectedPairs = [
    [{ id: 'book-trophy:herr-niemand-tutorial', unlocked: true }, './assets/trophies/s1/akte-00.webp'],
    [{ id: 'book-trophy:herr-niemand', unlocked: true }, './assets/trophies/s1/akte-01.webp'],
    [{ id: 'book-trophy:herr-niemand-weltreise', unlocked: true }, './assets/trophies/s1/akte-02.webp'],
    [{ id: 'boss-mecha-taube', isBoss: true, unlocked: true }, './assets/trophies/s1/mecha-taube.webp'],
    [{ id: 'loot:b:w1:sternen-tuev', trophyId: 'sternen-tuev', unlocked: true }, './assets/trophies/s2/sternen-tuev.webp'],
    [{ id: 'loot:b:w2:kronkorken-quittung', trophyId: 'kronkorken-quittung', unlocked: true }, './assets/trophies/s2/kronkorken-quittung.webp'],
    [{ id: 'loot:b:w3:dlc-staubsauger-pack', trophyId: 'dlc-staubsauger-pack', unlocked: true }, './assets/trophies/s2/dlc-staubsauger-pack.webp'],
    [{ id: 'loot:b:w4:gacha-fangball-defekt', trophyId: 'gacha-fangball-defekt', unlocked: true }, './assets/trophies/s2/gacha-fangball-defekt.webp'],
    [{ id: 'loot:b:w5:pfeil-fuers-knie', trophyId: 'pfeil-fuers-knie', unlocked: true }, './assets/trophies/s2/pfeil-fuers-knie.webp'],
    [{ id: 'loot:b:w6:ehren-bohnen', trophyId: 'ehren-bohnen', unlocked: true }, './assets/trophies/s2/ehren-bohnen.webp'],
    [{ id: 'loot:b:w7:glatzen-peruecke', trophyId: 'glatzen-peruecke', unlocked: true }, './assets/trophies/s2/glatzen-peruecke.webp'],
    [{ id: 'loot:b:w8:quassel-kopf', trophyId: 'quassel-kopf', unlocked: true }, './assets/trophies/s2/quassel-kopf.webp']
  ];
  for (const [item, expected] of expectedPairs) {
    assert.equal(getTrophyThumbPath(item), expected);
  }

  // Future unknown world 9 loot trophy falls back cleanly to empty string (emoji fallback)
  assert.equal(getTrophyThumbPath({ id: 'loot:b:w9:future-item', trophyId: 'future-item', unlocked: true }), '');

  // buildCollectiblesModel attaches thumbPath only when unlocked
  const m = buildCollectiblesModel({
    books: [
      { id: 'herr-niemand-tutorial', season: 1, order: 1, totalTargets: 6, scenes: [{ id: 's0' }] },
      { id: 'herr-niemand-weltreise', season: 1, order: 2, hasBoss: true, totalTargets: 6, scenes: [{ id: 's1' }] }
    ],
    progressByBook: { 'herr-niemand-tutorial': { s0: ['1', '2', '3', '4', '5', '6'] } },
    bossVictoryByBook: { 'herr-niemand-weltreise': false }
  });
  assert.equal(m.trophies.find((t) => t.bookId === 'herr-niemand-tutorial').thumbPath, './assets/trophies/s1/akte-00.webp');
  assert.equal(m.trophies.find((t) => t.isBoss).thumbPath, '');
});
