import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ROOM_TOUR_DIRECT_SHELF_KEY,
  ROOM_TOUR_SIT_ANIM_KEY,
  ROOM_TOUR_PLAYED_SESSION_KEY,
  ROOM_TOUR_FADE_IN_MS,
  ROOM_TOUR_SKIP_FADE_OUT_MS,
  getRoomTourClipTiming,
  shouldTriggerEarlyHandoff,
  pickRoomTourVariant,
  getRoomTourAssetUrls,
  shouldShowDoorStartscreen,
  shouldPlaySitAnimation,
  shouldPlayStandAnimation,
  parseByteRangeHeader,
  createRoomTourController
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
  assert.equal(mobile.apartmentBg, './assets/shelf/apartment-bg-mobile.webp');
  assert.equal(mobile.sitBg, './assets/room-tour/sit-bg-mobile.webp');
  assert.equal(mobile.introVideo, './assets/room-tour/room-tour-intro-mobile.mp4');
  assert.equal(mobile.sitVideo, './assets/room-tour/room-tour-sit-mobile.mp4');
  assert.equal(mobile.standVideo, './assets/room-tour/room-tour-stand-mobile.mp4');

  const desktop = getRoomTourAssetUrls({ variant: 'desktop' });
  assert.equal(desktop.doorPoster, './assets/room-tour/door-poster-desktop.webp');
  assert.equal(desktop.apartmentBg, './assets/shelf/apartment-bg.webp');
  assert.equal(desktop.sitBg, './assets/room-tour/sit-bg-desktop.webp');
  assert.equal(desktop.introVideo, './assets/room-tour/room-tour-intro-desktop.mp4');
  assert.equal(desktop.sitVideo, './assets/room-tour/room-tour-sit-desktop.mp4');
  assert.equal(desktop.standVideo, './assets/room-tour/room-tour-stand-desktop.mp4');

  assert.ok(ROOM_TOUR_DIRECT_SHELF_KEY && ROOM_TOUR_SIT_ANIM_KEY && ROOM_TOUR_PLAYED_SESSION_KEY);
});

test('room-tour stand-up MP4 files exist on disk with valid sizes', async () => {
  for (const name of ['room-tour-stand-desktop.mp4', 'room-tour-stand-mobile.mp4']) {
    const stat = await fs.stat(path.join(PROJECT_ROOT, 'src', 'web', 'assets', 'room-tour', name));
    assert.ok(stat.size > 500_000, `${name} should be > 500 KB, got ${stat.size}`);
  }
});

test('shouldShowDoorStartscreen, shouldPlaySitAnimation and shouldPlayStandAnimation honor settings & deep links', () => {
  assert.equal(shouldShowDoorStartscreen({}), true);
  assert.equal(shouldShowDoorStartscreen({ directToShelf: true }), false);
  assert.equal(shouldShowDoorStartscreen({ alreadyPlayedThisSession: true }), false);
  assert.equal(shouldShowDoorStartscreen({ reducedMotion: true }), false);
  assert.equal(shouldShowDoorStartscreen({ offlineBundle: true }), false);
  assert.equal(shouldShowDoorStartscreen({ hasDeepLink: true }), false);

  for (const fn of [shouldPlaySitAnimation, shouldPlayStandAnimation]) {
    assert.equal(fn({}), true);
    assert.equal(fn({ sitEnabled: false }), false);
    assert.equal(fn({ reducedMotion: true }), false);
    assert.equal(fn({ offlineBundle: true }), false);
    assert.equal(fn({ fromHistory: true }), false);
  }
});

test('room-tour clip timings and early handoff guard behave deterministically', () => {
  assert.deepEqual(getRoomTourClipTiming('intro'), { leadSec: 0.65, fadeOutMs: 680 });
  assert.deepEqual(getRoomTourClipTiming('sit'), { leadSec: 0.45, fadeOutMs: 580 });
  assert.deepEqual(getRoomTourClipTiming('stand'), { leadSec: 0.55, fadeOutMs: 620 });
  assert.deepEqual(getRoomTourClipTiming('unknown'), { leadSec: 0.65, fadeOutMs: 680 });
  assert.ok(ROOM_TOUR_FADE_IN_MS > 0 && ROOM_TOUR_SKIP_FADE_OUT_MS > 0);

  assert.equal(shouldTriggerEarlyHandoff({ currentTime: 4.6, duration: 5.0, leadSec: 0.45, alreadyTriggered: true }), false);
  assert.equal(shouldTriggerEarlyHandoff({ currentTime: 0, duration: 5.0, leadSec: 0.45 }), false);
  assert.equal(shouldTriggerEarlyHandoff({ currentTime: 1.0, duration: 0, leadSec: 0.45 }), false);
  assert.equal(shouldTriggerEarlyHandoff({ currentTime: 0.4, duration: 0.55, leadSec: 0.45 }), false);
  assert.equal(shouldTriggerEarlyHandoff({ currentTime: 4.4, duration: 5.0, leadSec: 0.45 }), false);
  assert.equal(shouldTriggerEarlyHandoff({ currentTime: 4.56, duration: 5.0, leadSec: 0.45 }), true);
  assert.equal(shouldTriggerEarlyHandoff({ currentTime: 4.45, duration: 5.0, leadSec: 0.55 }), true);
});

test('createRoomTourController handles zero-flash fade-in, early overlap handoff, takeover, and 2-tap skip', async () => {
  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...xs) => xs.forEach((x) => set.add(x)),
      remove: (...xs) => xs.forEach((x) => set.delete(x)),
      contains: (x) => set.has(x)
    };
  };
  const makeEl = (initialClasses = []) => {
    const attrs = new Map();
    const styles = new Map();
    const listeners = new Map();
    return {
      classList: makeClassList(initialClasses),
      style: {
        setProperty: (k, v) => styles.set(k, v),
        removeProperty: (k) => styles.delete(k),
        getPropertyValue: (k) => styles.get(k) || ''
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      removeAttribute: (k) => attrs.delete(k),
      addEventListener: (ev, fn) => {
        const list = listeners.get(ev) || [];
        list.push(fn);
        listeners.set(ev, list);
      },
      dispatch: (ev, payload = {}) => {
        for (const fn of listeners.get(ev) || []) fn(payload);
      }
    };
  };

  const makeMockVideo = () => {
    let pauseCount = 0;
    let loadCount = 0;
    const el = makeEl();
    Object.assign(el, {
      src: '',
      currentTime: 0,
      duration: 5.0,
      muted: false,
      defaultMuted: false,
      playsInline: false,
      playbackRate: 1,
      defaultPlaybackRate: 1,
      onended: null,
      onerror: null,
      onplaying: null,
      ontimeupdate: null,
      play: () => Promise.resolve(),
      pause: () => { pauseCount += 1; },
      load: () => { loadCount += 1; },
      getStats: () => ({ pauseCount, loadCount })
    });
    return el;
  };

  const mockWin = {
    innerWidth: 1280,
    innerHeight: 720,
    requestAnimationFrame: (fn) => { fn(); return 1; },
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const stage = makeEl(['hidden']);
  const video = makeMockVideo();
  const skipHint = makeEl(['hidden']);
  const door = makeEl(['hidden']);
  const ctrl = createRoomTourController({
    doorScreenEl: door,
    videoStageEl: stage,
    videoEl: video,
    skipHintEl: skipHint,
    win: mockWin
  });

  // 1) sit clip: apartmentBg poster, is-entering cleared on playing, early handoff keeps video playing during fade
  const finishedEvents = [];
  ctrl.playClip('sit', { onFinished: (meta) => finishedEvents.push(meta) });
  assert.equal(ctrl.isActive(), true);
  assert.equal(ctrl.getActiveKind(), 'sit');
  assert.equal(video.getAttribute('poster'), './assets/shelf/apartment-bg.webp');
  assert.equal(video.src, './assets/room-tour/room-tour-sit-desktop.mp4');
  assert.equal(stage.classList.contains('is-entering'), true);
  assert.equal(stage.classList.contains('hidden'), false);

  video.onplaying();
  assert.equal(stage.classList.contains('is-entering'), false);

  video.currentTime = 4.56;
  video.ontimeupdate();
  assert.equal(finishedEvents.length, 1);
  assert.deepEqual(finishedEvents[0], { kind: 'sit', skipped: false, fallback: false });
  assert.equal(stage.style.getPropertyValue('--room-tour-fade-out-ms'), '580ms');
  assert.equal(stage.classList.contains('is-fading-out'), true);
  assert.equal(video.getStats().pauseCount, 0, 'video must keep rolling during overlap crossfade');

  // Calling ontimeupdate again must NOT fire a duplicate handoff
  video.currentTime = 4.8;
  video.ontimeupdate?.();
  assert.equal(finishedEvents.length, 1);
  await new Promise((r) => setTimeout(r, 660));
  assert.equal(stage.classList.contains('hidden'), true);
  assert.equal(video.getStats().pauseCount, 1);

  // 2) stand clip: sitBg poster, takeover callback fires after fade-in, 2-tap skip finishes cleanly
  let takeovers = 0;
  const standFinished = [];
  ctrl.playClip('stand', {
    onVisualTakeover: () => { takeovers += 1; },
    onFinished: (meta) => standFinished.push(meta)
  });
  assert.equal(ctrl.getActiveKind(), 'stand');
  assert.equal(video.getAttribute('poster'), './assets/room-tour/sit-bg-desktop.webp');
  assert.equal(video.src, './assets/room-tour/room-tour-stand-desktop.mp4');
  video.onplaying();
  await new Promise((r) => setTimeout(r, ROOM_TOUR_FADE_IN_MS + 60));
  assert.equal(takeovers, 1);

  // 1st tap arms hint, 2nd tap skips
  stage.dispatch('pointerdown');
  assert.equal(skipHint.classList.contains('hidden'), false);
  assert.equal(standFinished.length, 0);
  stage.dispatch('pointerdown');
  assert.equal(standFinished.length, 1);
  assert.deepEqual(standFinished[0], { kind: 'stand', skipped: true, fallback: false, skippedByPointer: true });
  assert.equal(stage.style.getPropertyValue('--room-tour-fade-out-ms'), `${ROOM_TOUR_SKIP_FADE_OUT_MS}ms`);
  await new Promise((r) => setTimeout(r, ROOM_TOUR_SKIP_FADE_OUT_MS + 80));
  assert.equal(stage.classList.contains('hidden'), true);
  ctrl.cancel();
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

test('index.html wires door startscreen, lazy viewport-matched door-poster, room-tour video stage, and 3 room-tour settings rows', async () => {
  const html = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<img[^>]*id="room-door-poster"[^>]*\ssrc=/i, 'room-door-poster must not eagerly load desktop poster');
  assert.match(html, /classList\.contains\('room-door-boot'\)/);
  assert.match(html, /door-poster-mobile\.webp/);
  assert.match(html, /door-poster-desktop\.webp/);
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
