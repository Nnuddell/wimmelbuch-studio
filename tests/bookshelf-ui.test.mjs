import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getShelfPlaqueTitle,
  groupBooksIntoShelfTiers,
  buildBookSpreads,
  clampSpreadIndex,
  getInitialSpreadForBook,
  getBookSpineWidthPx,
  isDarkPaperColor
} from '../src/web/bookshelf-ui.js';
import { createNavStackController } from '../src/web/nav-history.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('groupBooksIntoShelfTiers groups books by season and sorts tiers and books cleanly', () => {
  const tiers = groupBooksIntoShelfTiers([
    { id: 'g1', season: 2, seasonTitle: 'Staffel 2: Gaming', order: 1, title: 'Spieler Eins' },
    { id: 'b2', season: 1, order: 3, title: 'Band 2' },
    { id: 'd3', season: 99, seasonTitle: '3D-Prototyp (DEV)', order: 1, title: '3D Demo' },
    { id: 't1', season: 1, order: 1, title: 'Tutorial' },
    { id: 'b1', season: 1, order: 2, title: 'Band 1' }
  ]);

  assert.equal(tiers.length, 3);
  assert.deepEqual(tiers.map((t) => t.season), [1, 2, 99]);
  assert.deepEqual(tiers[0].books.map((b) => b.id), ['t1', 'b1', 'b2']);
  assert.equal(tiers[0].title, getShelfPlaqueTitle(1));
  assert.equal(tiers[1].title, 'Staffel 2: Gaming');
  assert.equal(tiers[2].title, '3D-Prototyp (DEV)');
});

test('buildBookSpreads orders cover, intro/guests, main scenes, and optional boss spread', () => {
  const cfg = {
    meta: { title: 'Testbuch' },
    scenes: [
      { id: 's1', title: 'Welt 1', targets: [{ id: 'a' }] },
      { id: 's2', title: 'Welt 2', targets: [{ id: 'b' }] },
      { id: 'boss', secretBonus: true, title: 'Boss', targets: [] }
    ]
  };
  const spreadsNoBoss = buildBookSpreads(cfg);
  assert.deepEqual(spreadsNoBoss.map((s) => s.type), ['cover', 'intro', 'scene', 'scene']);
  assert.deepEqual(spreadsNoBoss.map((s) => s.label), ['Cover', 'Gäste', '1', '2']);

  const spreadsWithBoss = buildBookSpreads(cfg, { bossScene: cfg.scenes[2], bossUnlocked: false });
  assert.deepEqual(spreadsWithBoss.map((s) => s.type), ['cover', 'intro', 'scene', 'scene', 'boss']);
  assert.equal(spreadsWithBoss[4].unlocked, false);

  assert.equal(clampSpreadIndex(-3, spreadsWithBoss.length), 0);
  assert.equal(clampSpreadIndex(99, spreadsWithBoss.length), 4);
  assert.equal(getInitialSpreadForBook(spreadsWithBoss, { openDirectlyToSpread: false }), 0);
  assert.equal(getInitialSpreadForBook(spreadsWithBoss, { openDirectlyToSpread: true, resumeSceneIdx: 1 }), 3);
  assert.ok(getBookSpineWidthPx(1) < getBookSpineWidthPx(8));
  assert.equal(isDarkPaperColor('#0F172A'), true);
  assert.equal(isDarkPaperColor('#FAF8F3'), false);
});

test('nav-history supports overview -> book-open -> search -> back to book-open -> back to overview -> exit guard', () => {
  const events = [];
  let toastCount = 0;
  let clock = 1000;
  const nav = createNavStackController({
    historyApi: null,
    now: () => clock,
    onNavigate: (ev) => events.push(`${ev.prev?.level}->${ev.next?.level}`),
    onExitGuardToast: () => { toastCount += 1; }
  });

  nav.init('overview', null);
  nav.push('book-open', { bookId: 'herr-niemand' });
  nav.push('search', { sceneIdx: 0 });

  assert.equal(nav.triggerBackAction(), true);
  assert.equal(events.at(-1), 'search->book-open');
  assert.equal(nav.triggerBackAction(), true);
  assert.equal(events.at(-1), 'book-open->overview');
  assert.equal(nav.triggerBackAction(), true);
  assert.equal(toastCount, 1);
});

test('build-pages.mjs precaches bookshelf-ui.js and exposes spine metadata fields', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), 'utf8');
  assert.match(code, /'\.\/bookshelf-ui\.js'/);
  for (const field of ['primaryColor', 'accentColor', 'paperColor', 'spineTitle', 'spineTag', 'author', 'devOnly']) {
    assert.equal(code.includes(`${field}:`), true, `build-pages.mjs must export ${field}`);
  }
});
