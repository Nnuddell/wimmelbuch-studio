import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCollectiblesModel } from '../src/web/collectibles-ui.js';
import { bundleCssImports, DEV_ONLY_WEB_FILES } from '../src/scripts/build-pages.mjs';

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

test('bundleCssImports excludes 11-hub3d.css on prod and DEV_ONLY_WEB_FILES covers all Etappe-2 modules', async () => {
  const cssEntry = path.join(PROJECT_ROOT, 'src', 'web', 'styles.css');
  const prodCss = await bundleCssImports(cssEntry, { exclude: ['./styles/11-hub3d.css'] });
  const devCss = await bundleCssImports(cssEntry);

  assert.equal(prodCss.includes('.hub3d-stage'), false);
  assert.equal(prodCss.includes('.hub3d-options-panel'), false);
  assert.equal(devCss.includes('.hub3d-stage'), true);
  assert.equal(devCss.includes('.hub3d-options-panel'), true);

  for (const fname of [
    'qa-mode.js',
    'viewer-3d.js',
    'apartment-3d.js',
    'apartment-3d-env.js',
    'apartment-bookshelf-3d.js',
    'apartment-collectibles-3d.js',
    'collectibles-ui.js',
    'hub3d-options-ui.js'
  ]) {
    assert.equal(DEV_ONLY_WEB_FILES.has(fname), true, `DEV_ONLY_WEB_FILES missing ${fname}`);
  }
});
