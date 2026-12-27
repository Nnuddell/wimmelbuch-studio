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

test('build-pages.mjs precaches room-tour.js & door posters (not mp4s) and handles Range/206', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), 'utf8');
  assert.match(code, /'\.\/room-tour\.js'/);
  assert.match(code, /door-poster-mobile\.webp/);
  assert.match(code, /door-poster-desktop\.webp/);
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
