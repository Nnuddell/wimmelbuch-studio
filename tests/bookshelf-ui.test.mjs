import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getShelfPlaqueTitle,
  getSeasonSpineMural,
  computeSpineMuralSlices,
  groupBooksIntoShelfTiers,
  getBookLockSvg,
  getBookSpineWidthPx,
  createBookshelfBootController
} from '../src/web/bookshelf-ui.js';
import {
  isSinglePageReaderViewport,
  buildBookSpreads,
  buildBookPages,
  mapBookPageIndexOnModeChange,
  clampSpreadIndex,
  getInitialSpreadForBook,
  isDarkPaperColor
} from '../src/web/book-reader-ui.js';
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

test('build-pages.mjs precaches bookshelf-ui.js and book-reader-ui.js, isolates season2 mural, and uses fullscreen manifest', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), 'utf8');
  assert.match(code, /'\.\/bookshelf-ui\.js'/);
  assert.match(code, /'\.\/book-reader-ui\.js'/);
  assert.match(code, /display:\s*'fullscreen'/);
  assert.match(code, /display_override:\s*\['fullscreen',\s*'standalone'\]/);
  assert.match(code, /season2-spines\.webp/);
  for (const field of ['primaryColor', 'accentColor', 'paperColor', 'spineTitle', 'spineTag', 'author', 'devOnly']) {
    assert.equal(code.includes(`${field}:`), true, `build-pages.mjs must export ${field}`);
  }
});

test('getSeasonSpineMural and computeSpineMuralSlices map 3 collector spines seamlessly', () => {
  assert.equal(getSeasonSpineMural(1)?.totalSlots, 3);
  assert.equal(getSeasonSpineMural(2)?.image, './assets/shelf/season2-spines.webp');
  assert.equal(getSeasonSpineMural(99), null);
  assert.equal(getShelfPlaqueTitle(1), 'Staffel I · Die Bademantel-Akten');
  assert.equal(getShelfPlaqueTitle(2), 'Staffel II · Die Glitch-Akten');
  assert.equal(getShelfPlaqueTitle(99), 'Werkstatt · 3D-Archiv (DEV)');

  const slices = computeSpineMuralSlices([{ id: 'a' }, { id: 'b' }, { id: 'c' }], { totalSlots: 3 });
  assert.deepEqual(slices.map((s) => ({ size: s.bgSizeX, pos: s.bgPosX })), [
    { size: 300, pos: 0 },
    { size: 300, pos: 50 },
    { size: 300, pos: 100 }
  ]);
  const single = computeSpineMuralSlices([{ id: 'p1' }], { totalSlots: 3 });
  assert.deepEqual(single, [{ slotIndex: 0, totalSlots: 3, bgSizeX: 300, bgPosX: 0 }]);
});

test('createBookshelfBootController drives room camera pan classes and skips cleanly', () => {
  const makeEl = () => {
    const set = new Set();
    return {
      classList: {
        add: (...c) => c.forEach((x) => set.add(x)),
        remove: (...c) => c.forEach((x) => set.delete(x)),
        contains: (c) => set.has(c)
      }
    };
  };
  const overviewEl = makeEl();
  const cabinetEl = makeEl();
  const ctrl = createBookshelfBootController({ durationMs: 5000, reducedMotion: false, instant: false });
  let done = false;
  ctrl.start({ overviewEl, cabinetEl, onComplete: () => { done = true; } });
  assert.equal(ctrl.isRunning(), true);
  assert.equal(overviewEl.classList.contains('is-camera-panning'), true);
  assert.equal(cabinetEl.classList.contains('is-booting'), true);
  ctrl.skip({ overviewEl, cabinetEl });
  assert.equal(done, true);
  assert.equal(ctrl.hasCompleted(), true);
  assert.equal(overviewEl.classList.contains('is-camera-settled'), true);
  assert.equal(cabinetEl.classList.contains('is-ready'), true);
});

test('index.html removes boot bar and embeds settings menu inside bookshelf cabinet', async () => {
  const html = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'index.html'), 'utf8');
  assert.equal(html.includes('bookshelf-boot-bar'), false);
  const cabIdx = html.indexOf('id="bookshelf-cabinet"');
  const setIdx = html.indexOf('id="btn-settings-menu"');
  assert.ok(cabIdx > 0 && setIdx > cabIdx, 'settings menu button must live inside #bookshelf-cabinet');
  assert.match(html, /id="library-room-pan"/);
  assert.match(html, /class="book-bookmark-ribbon"/);
});

test('buildBookPages splits intro/guests for portrait single-page mode and maps indices across orientation changes', () => {
  assert.equal(isSinglePageReaderViewport({ width: 390, height: 844 }), true);
  assert.equal(isSinglePageReaderViewport({ width: 844, height: 390 }), false);
  assert.equal(isSinglePageReaderViewport({ width: 1280, height: 720 }), false);
  assert.equal(isSinglePageReaderViewport({ width: 900, height: 1200 }), false);

  const cfg = {
    meta: { title: 'Testbuch' },
    scenes: [
      { id: 's1', title: 'Welt 1', targets: [{ id: 'a' }] },
      { id: 's2', title: 'Welt 2', targets: [{ id: 'b' }] },
      { id: 'boss', secretBonus: true, title: 'Boss', targets: [] }
    ]
  };
  const spreadPages = buildBookPages(cfg, { bossScene: cfg.scenes[2], bossUnlocked: false, singlePage: false });
  assert.deepEqual(spreadPages, buildBookSpreads(cfg, { bossScene: cfg.scenes[2], bossUnlocked: false }));

  const singlePages = buildBookPages(cfg, { bossScene: cfg.scenes[2], bossUnlocked: true, singlePage: true });
  assert.deepEqual(singlePages.map((p) => p.type), ['cover', 'intro', 'guests', 'scene', 'scene', 'boss']);
  assert.deepEqual(singlePages.map((p) => p.label), ['Cover', 'Intro', 'Gäste', '1', '2', 'Boss']);

  // Orientation change preserves exact page/world
  assert.equal(mapBookPageIndexOnModeChange(singlePages, 0, spreadPages), 0);
  assert.equal(mapBookPageIndexOnModeChange(singlePages, 1, spreadPages), 1);
  assert.equal(mapBookPageIndexOnModeChange(singlePages, 2, spreadPages), 1);
  assert.equal(mapBookPageIndexOnModeChange(singlePages, 4, spreadPages), 3);
  assert.equal(mapBookPageIndexOnModeChange(singlePages, 5, spreadPages), 4);
  assert.equal(mapBookPageIndexOnModeChange(spreadPages, 3, singlePages), 4);
  assert.equal(mapBookPageIndexOnModeChange(spreadPages, 4, singlePages), 5);
});

test('getBookLockSvg renders separable shackle and body for unlock animation', () => {
  const svg = getBookLockSvg();
  assert.match(svg, /class="book-spine-lock-svg"/);
  assert.match(svg, /class="lock-shackle"/);
  assert.match(svg, /class="lock-body"/);
});
