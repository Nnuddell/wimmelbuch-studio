import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ROOM_TOUR_DIRECT_SHELF_KEY,
  ROOM_TOUR_SIT_ANIM_KEY,
  ROOM_TOUR_PLAYED_SESSION_KEY,
  pickRoomTourVariant,
  getRoomTourAssetUrls,
  shouldShowDoorStartscreen,
  shouldPlaySitAnimation,
  parseByteRangeHeader
} from '../src/web/room-tour.js';
import {
  computeBookshelfCoverLayout,
  buildShelfTierSlots,
  createBookshelfBootController
} from '../src/web/bookshelf-ui.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('room-tour variant & asset selection matches portrait vs landscape viewports', () => {
  assert.equal(pickRoomTourVariant({ width: 390, height: 844 }), 'mobile');
  assert.equal(pickRoomTourVariant({ width: 1280, height: 720 }), 'desktop');
  assert.equal(pickRoomTourVariant({ width: 800, height: 800 }), 'desktop');

  const mobile = getRoomTourAssetUrls({ variant: 'mobile' });
  assert.equal(mobile.doorPoster, './assets/room-tour/door-poster-mobile.webp');
  assert.equal(mobile.introVideo, './assets/room-tour/room-tour-intro-mobile.mp4');
  assert.equal(mobile.sitVideo, './assets/room-tour/room-tour-sit-mobile.mp4');

  const desktop = getRoomTourAssetUrls({ variant: 'desktop' });
  assert.equal(desktop.doorPoster, './assets/room-tour/door-poster-desktop.webp');
  assert.equal(desktop.introVideo, './assets/room-tour/room-tour-intro-desktop.mp4');
  assert.equal(desktop.sitVideo, './assets/room-tour/room-tour-sit-desktop.mp4');

  assert.ok(ROOM_TOUR_DIRECT_SHELF_KEY && ROOM_TOUR_SIT_ANIM_KEY && ROOM_TOUR_PLAYED_SESSION_KEY);
});

test('shouldShowDoorStartscreen and shouldPlaySitAnimation honor settings & deep links', () => {
  assert.equal(shouldShowDoorStartscreen({}), true);
  assert.equal(shouldShowDoorStartscreen({ directToShelf: true }), false);
  assert.equal(shouldShowDoorStartscreen({ alreadyPlayedThisSession: true }), false);
  assert.equal(shouldShowDoorStartscreen({ reducedMotion: true }), false);
  assert.equal(shouldShowDoorStartscreen({ offlineBundle: true }), false);
  assert.equal(shouldShowDoorStartscreen({ hasDeepLink: true }), false);

  assert.equal(shouldPlaySitAnimation({}), true);
  assert.equal(shouldPlaySitAnimation({ sitEnabled: false }), false);
  assert.equal(shouldPlaySitAnimation({ reducedMotion: true }), false);
  assert.equal(shouldPlaySitAnimation({ offlineBundle: true }), false);
  assert.equal(shouldPlaySitAnimation({ fromHistory: true }), false);
});

test('parseByteRangeHeader parses standard, open-ended, suffix, and invalid ranges', () => {
  assert.deepEqual(parseByteRangeHeader('bytes=0-99', 1000), { start: 0, end: 99 });
  assert.deepEqual(parseByteRangeHeader('bytes=500-', 1000), { start: 500, end: 999 });
  assert.deepEqual(parseByteRangeHeader('bytes=-200', 1000), { start: 800, end: 999 });
  assert.deepEqual(parseByteRangeHeader('bytes=900-5000', 1000), { start: 900, end: 999 });
  assert.equal(parseByteRangeHeader('bytes=1000-1200', 1000), null);
  assert.equal(parseByteRangeHeader('bytes=400-300', 1000), null);
  assert.equal(parseByteRangeHeader('items=0-10', 1000), null);
  assert.equal(parseByteRangeHeader('bytes=-', 1000), null);
  assert.equal(parseByteRangeHeader('bytes=0-10', 0), null);
});

test('build-pages.mjs precaches room-tour.js, door posters & UI backdrops (not mp4s) and handles Range/206', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), 'utf8');
  assert.match(code, /'\.\/room-tour\.js'/);
  assert.match(code, /apartment-bg-mobile\.webp/);
  assert.match(code, /door-poster-mobile\.webp/);
  assert.match(code, /door-poster-desktop\.webp/);
  assert.match(code, /sit-bg-desktop\.webp/);
  assert.match(code, /sit-bg-mobile\.webp/);
  assert.match(code, /Content-Range/);
  assert.match(code, /status:\s*206/);
  assert.match(code, /status\s*===\s*200/);
  assert.doesNotMatch(code, /precacheUrls\.add\([^)]*\.mp4/);
});

test('index.html wires door startscreen, room-tour video stage, and 3 room-tour settings rows', async () => {
  const html = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'index.html'), 'utf8');
  for (const id of [
    'room-door-screen',
    'room-door-poster',
    'btn-room-enter',
    'btn-room-enter-direct',
    'room-tour-stage',
    'room-tour-video',
    'room-tour-skip-hint',
    'btn-replay-room-tour',
    'btn-toggle-direct-shelf',
    'btn-toggle-sit-anim'
  ]) {
    assert.equal(html.includes(`id="${id}"`), true, `index.html must include #${id}`);
  }
});

test('computeBookshelfCoverLayout aligns 1:1 on desktop/portrait and disables on short landscape', () => {
  const d = computeBookshelfCoverLayout({ viewportW: 1280, viewportH: 720 });
  assert.equal(d.useCoverLock, true);
  assert.equal(d.variant, 'desktop');
  assert.ok(d.left >= 6 && d.left + d.width <= 1274);
  assert.ok(d.top >= 8 && d.top + d.height <= 714);
  assert.ok(d.legHeight >= 18);

  const m = computeBookshelfCoverLayout({ viewportW: 390, viewportH: 844 });
  assert.equal(m.useCoverLock, true);
  assert.equal(m.variant, 'mobile');
  assert.ok(m.left >= 6 && m.left + m.width <= 384);
  assert.ok(m.top >= 8 && m.top + m.height <= 838);

  const land = computeBookshelfCoverLayout({ viewportW: 844, viewportH: 390 });
  assert.equal(land.useCoverLock, false);
  assert.equal(land.variant, 'landscape-compact');
  assert.ok(land.width >= 280 && land.width <= 320, `expected sleek 3D shelf width, got ${land.width}`);
});

test('buildShelfTierSlots always pads to 3 illuminated compartments without leaking dev assets', () => {
  const prodSlots = buildShelfTierSlots([
    { id: 'herr-niemand-tutorial', season: 1, order: 1, title: 'Treppenhaus' }
  ], { minTiers: 3 });
  assert.equal(prodSlots.length, 3);
  assert.equal(prodSlots[0].isEmpty, false);
  assert.equal(prodSlots[1].isEmpty, true);
  assert.equal(prodSlots[1].title, 'Staffel II · Demnächst');
  assert.equal(prodSlots[2].isEmpty, true);
  assert.equal(prodSlots[1].books.length, 0);

  const devSlots = buildShelfTierSlots([
    { id: 'b1', season: 1, order: 1 },
    { id: 'b2', season: 2, order: 1 },
    { id: 'b3', season: 99, order: 1 }
  ], { minTiers: 3 });
  assert.equal(devSlots.length, 3);
  assert.equal(devSlots.every((s) => !s.isEmpty), true);
});

test('createBookshelfBootController supports video-handoff mode and settles cleanly', () => {
  const makeCls = () => {
    const set = new Set();
    return {
      add: (...xs) => xs.forEach((x) => set.add(x)),
      remove: (...xs) => xs.forEach((x) => set.delete(x)),
      has: (x) => set.has(x)
    };
  };
  const overviewEl = { classList: makeCls() };
  const cabinetEl = { classList: makeCls() };
  const ctrl = createBookshelfBootController({ durationMs: 1200, reducedMotion: false, instant: false });
  ctrl.start({ overviewEl, cabinetEl, mode: 'video-handoff' });
  assert.equal(cabinetEl.classList.has('is-video-handoff'), true);
  assert.equal(cabinetEl.classList.has('is-booting'), false);
  assert.equal(overviewEl.classList.has('is-camera-settled'), true);

  ctrl.skip({ overviewEl, cabinetEl });
  assert.equal(cabinetEl.classList.has('is-video-handoff'), false);
  assert.equal(cabinetEl.classList.has('is-ready'), true);
});
