import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ROOM_TOUR_DIRECT_SHELF_KEY,
  ROOM_TOUR_SIT_ANIM_KEY,
  ROOM_TOUR_PLAYED_SESSION_KEY,
  HUB3D_ENABLED_KEY,
  ROOM_DOOR_CROSSFADE_MS,
  HUB3D_REQUIRED_OFFLINE_ASSETS,
  HUB3D_ASSET_FALLBACK_BYTES,
  getHub3dLoadingPhaseLabel,
  createHub3dProgressTracker,
  pickRoomTourVariant,
  getRoomTourAssetUrls,
  parseHub3dQueryOverride,
  resolveHub3dMode,
  shouldShowDoorStartscreen,
  shouldPlaySitAnimation,
  isHub3dCachedOffline,
  createRoomDoorController
} from '../src/web/room-tour.js';
import {
  computeBookshelfCoverLayout,
  buildShelfTierSlots,
  createBookshelfBootController
} from '../src/web/bookshelf-ui.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('room-tour variant & asset selection returns WebP stills only (no MP4s)', async () => {
  assert.equal(pickRoomTourVariant({ width: 390, height: 844 }), 'mobile');
  assert.equal(pickRoomTourVariant({ width: 1280, height: 720 }), 'desktop');
  assert.equal(pickRoomTourVariant({ width: 800, height: 800 }), 'desktop');

  const mobile = getRoomTourAssetUrls({ variant: 'mobile' });
  assert.deepEqual(mobile, {
    doorPoster: './assets/room-tour/door-poster-mobile.webp',
    apartmentBg: './assets/shelf/apartment-bg-mobile.webp',
    sitBg: './assets/room-tour/sit-bg-mobile.webp'
  });

  const desktop = getRoomTourAssetUrls({ variant: 'desktop' });
  assert.deepEqual(desktop, {
    doorPoster: './assets/room-tour/door-poster-desktop.webp',
    apartmentBg: './assets/shelf/apartment-bg.webp',
    sitBg: './assets/room-tour/sit-bg-desktop.webp'
  });

  assert.ok(ROOM_TOUR_DIRECT_SHELF_KEY && ROOM_TOUR_SIT_ANIM_KEY && ROOM_TOUR_PLAYED_SESSION_KEY && HUB3D_ENABLED_KEY);
  assert.ok(ROOM_DOOR_CROSSFADE_MS > 0);
  assert.equal(HUB3D_REQUIRED_OFFLINE_ASSETS.length, 8);
  assert.equal(HUB3D_REQUIRED_OFFLINE_ASSETS.includes('./assets/room-hub/trophies-s1.glb'), true);

  const files = await fs.readdir(path.join(PROJECT_ROOT, 'src', 'web', 'assets', 'room-tour'));
  assert.equal(files.some((f) => f.toLowerCase().endsWith('.mp4')), false, `Unexpected MP4 files left behind: ${files.join(', ')}`);
  for (const required of ['door-poster-desktop.webp', 'door-poster-mobile.webp', 'sit-bg-desktop.webp', 'sit-bg-mobile.webp']) {
    assert.equal(files.includes(required), true, `Missing required WebP still: ${required}`);
  }
});

test('parseHub3dQueryOverride and resolveHub3dMode cover all 9 fallback & override paths', () => {
  assert.equal(parseHub3dQueryOverride('?hub3d=1'), '1');
  assert.equal(parseHub3dQueryOverride('?hub3d=0'), '0');
  assert.equal(parseHub3dQueryOverride('?hub3d=yes'), '');
  assert.equal(parseHub3dQueryOverride(''), '');

  assert.deepEqual(resolveHub3dMode({ offlineBundle: true }), { enabled: false, reason: 'offline-bundle' });
  assert.deepEqual(resolveHub3dMode({ webgl: false }), { enabled: false, reason: 'no-webgl' });
  assert.deepEqual(resolveHub3dMode({ queryMode: '0' }), { enabled: false, reason: 'query-2d' });
  assert.deepEqual(resolveHub3dMode({ isOffline: true, glbCachedOffline: false }), { enabled: false, reason: 'offline-uncached' });
  assert.deepEqual(resolveHub3dMode({ queryMode: '1', prefRaw: '0', reducedMotion: true, studioMode: true }), { enabled: true, reason: 'query-3d' });
  assert.deepEqual(resolveHub3dMode({ prefRaw: '0' }), { enabled: false, reason: 'user-disabled' });
  assert.deepEqual(resolveHub3dMode({ studioMode: true, prefRaw: null }), { enabled: false, reason: 'studio-default-2d' });
  assert.deepEqual(resolveHub3dMode({ studioMode: true, prefRaw: '1' }), { enabled: true, reason: 'default-3d' });
  assert.deepEqual(resolveHub3dMode({ reducedMotion: true, prefRaw: null }), { enabled: false, reason: 'reduced-motion' });
  assert.deepEqual(resolveHub3dMode({ reducedMotion: true, prefRaw: '1' }), { enabled: true, reason: 'default-3d' });
  assert.deepEqual(resolveHub3dMode({ isOffline: true, glbCachedOffline: true }), { enabled: true, reason: 'default-3d' });
  assert.deepEqual(resolveHub3dMode({}), { enabled: true, reason: 'default-3d' });
});

test('shouldShowDoorStartscreen and shouldPlaySitAnimation honor hub3dEnabled, settings & deep links', () => {
  assert.equal(shouldShowDoorStartscreen({}), true);
  assert.equal(shouldShowDoorStartscreen({ hub3dEnabled: false }), false);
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

test('isHub3dCachedOffline verifies all 7 versioned room-hub assets in Cache API', async () => {
  const baseHref = 'https://example.com/app/';
  const mediaVersions = Object.fromEntries(
    HUB3D_REQUIRED_OFFLINE_ASSETS.map((rel, idx) => [rel, `hash0000000${idx}`])
  );
  const fullUrls = HUB3D_REQUIRED_OFFLINE_ASSETS.map(
    (rel) => new URL(`${rel}?v=${mediaVersions[rel]}`, baseHref).href
  );

  const fullCache = {
    match: async (url) => (fullUrls.includes(url) ? { status: 200 } : undefined)
  };
  assert.equal(await isHub3dCachedOffline({ cachesApi: fullCache, mediaVersions, baseHref }), true);

  const missingOneCache = {
    match: async (url) => (url === fullUrls[3] ? undefined : { status: 200 })
  };
  assert.equal(await isHub3dCachedOffline({ cachesApi: missingOneCache, mediaVersions, baseHref }), false);

  const throwingCache = {
    match: async () => {
      throw new Error('blocked');
    }
  };
  assert.equal(await isHub3dCachedOffline({ cachesApi: throwingCache, mediaVersions, baseHref }), false);
  assert.equal(await isHub3dCachedOffline({ cachesApi: null, mediaVersions, baseHref }), false);
});

test('03-room-tour.css overrides .hidden with !important during room-door-boot', async () => {
  const css = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '03-room-tour.css'), 'utf8');
  assert.match(css, /html\.room-door-boot\s+#room-door-screen\.hidden\s*\{[^}]*display:\s*flex\s*!important/);
});

test('createRoomDoorController handles showDoor, waiting state queue, crossfadeOut, and hideImmediate', async () => {
  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...xs) => xs.forEach((x) => set.add(x)),
      remove: (...xs) => xs.forEach((x) => set.delete(x)),
      contains: (x) => set.has(x),
      toggle: (x, force) => {
        const next = force === undefined ? !set.has(x) : Boolean(force);
        if (next) set.add(x);
        else set.delete(x);
        return next;
      }
    };
  };
  const makeEl = (initialClasses = []) => {
    const attrs = new Map();
    const styles = new Map();
    const listeners = new Map();
    return {
      disabled: false,
      textContent: '',
      classList: makeClassList(initialClasses),
      style: {
        setProperty: (k, v) => styles.set(k, v),
        removeProperty: (k) => styles.delete(k),
        getPropertyValue: (k) => styles.get(k) || ''
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (ev, fn) => {
        const list = listeners.get(ev) || [];
        list.push(fn);
        listeners.set(ev, list);
      },
      dispatch: (ev) => {
        for (const fn of listeners.get(ev) || []) fn({ stopPropagation() {} });
      }
    };
  };

  const doorScreen = makeEl(['hidden']);
  const doorPoster = makeEl();
  const enterBtn = makeEl();
  const directBtn = makeEl();
  const loaderEl = makeEl();
  const progressTrackEl = makeEl();
  const progressFillEl = makeEl();
  const progressLabelEl = makeEl();
  const progressPctEl = makeEl();
  let unlocked = 0;
  let entered = 0;
  let directed = 0;

  const ctrl = createRoomDoorController({
    doorScreenEl: doorScreen,
    doorPosterEl: doorPoster,
    enterBtnEl: enterBtn,
    directBtnEl: directBtn,
    loaderEl,
    progressTrackEl,
    progressFillEl,
    progressLabelEl,
    progressPctEl,
    win: { innerWidth: 390, innerHeight: 844, addEventListener() {} },
    onUnlockMedia: () => { unlocked += 1; },
    onEnterRequest: () => { entered += 1; },
    onDirectRequest: () => { directed += 1; }
  });

  ctrl.showDoor();
  assert.equal(ctrl.isDoorOpen(), true);
  assert.equal(doorScreen.classList.contains('hidden'), false);
  assert.equal(doorScreen.classList.contains('is-loading-3d'), true);
  assert.equal(doorPoster.getAttribute('src'), './assets/room-tour/door-poster-mobile.webp');
  assert.equal(enterBtn.disabled, false);
  assert.equal(progressFillEl.style.width, '0%');
  assert.equal(progressTrackEl.getAttribute('aria-valuenow'), '0');
  assert.equal(progressPctEl.textContent, '0 %');

  ctrl.setProgress(42.4, 'Möbel werden geladen …');
  assert.equal(progressFillEl.style.width, '42%');
  assert.equal(progressTrackEl.getAttribute('aria-valuenow'), '42');
  assert.equal(progressPctEl.textContent, '42 %');
  assert.equal(progressLabelEl.textContent, 'Möbel werden geladen …');
  assert.equal(doorScreen.classList.contains('is-loading-3d'), true);
  assert.equal(loaderEl.classList.contains('is-ready'), false);

  ctrl.setProgress(-10);
  assert.equal(progressPctEl.textContent, '0 %');
  ctrl.setProgress(150, 'Wohnzimmer ist bereit!');
  assert.equal(progressFillEl.style.width, '100%');
  assert.equal(progressTrackEl.getAttribute('aria-valuenow'), '100');
  assert.equal(progressPctEl.textContent, '100 %');
  assert.equal(doorScreen.classList.contains('is-loading-3d'), false);
  assert.equal(loaderEl.classList.contains('is-ready'), true);

  ctrl.resetProgress();
  assert.equal(progressPctEl.textContent, '0 %');
  assert.equal(doorScreen.classList.contains('is-loading-3d'), true);
  assert.equal(loaderEl.classList.contains('is-ready'), false);

  enterBtn.dispatch('click');
  assert.equal(unlocked, 1);
  assert.equal(entered, 1);

  ctrl.setWaitingState('enter');
  assert.equal(ctrl.getPendingAction(), 'enter');
  assert.equal(enterBtn.disabled, true);
  assert.equal(directBtn.disabled, true);
  assert.match(enterBtn.textContent, /aufgeschlossen/i);
  assert.equal(doorScreen.classList.contains('is-waiting-3d'), true);
  assert.equal(doorScreen.classList.contains('is-loading-3d'), true);

  // Duplicate clicks while waiting must be ignored
  directBtn.dispatch('click');
  assert.equal(directed, 0);

  ctrl.clearPendingAction();
  assert.equal(ctrl.getPendingAction(), '');
  ctrl.crossfadeOut({ durationMs: 60 });
  assert.equal(ctrl.isDoorOpen(), false);
  assert.equal(doorScreen.style.getPropertyValue('--room-door-fade-ms'), '60ms');
  assert.equal(doorScreen.classList.contains('is-fading-out'), true);

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(doorScreen.classList.contains('hidden'), true);
  assert.equal(doorScreen.classList.contains('is-fading-out'), false);
  assert.equal(doorScreen.classList.contains('is-waiting-3d'), false);
  assert.equal(doorScreen.classList.contains('is-loading-3d'), false);
  assert.equal(enterBtn.disabled, false);
  assert.equal(enterBtn.textContent, '🚪 Eintreten');

  // Re-open and hideImmediate
  ctrl.showDoor();
  ctrl.setProgress(65, 'Lädt …');
  ctrl.setWaitingState('direct');
  assert.match(directBtn.textContent, /öffnet/i);
  ctrl.hideImmediate();
  assert.equal(ctrl.isDoorOpen(), false);
  assert.equal(ctrl.getPendingAction(), '');
  assert.equal(doorScreen.classList.contains('hidden'), true);
  assert.equal(doorScreen.classList.contains('is-loading-3d'), false);
  assert.equal(progressPctEl.textContent, '0 %');
  assert.equal(directBtn.textContent, 'Direkt ins Zimmer ›');
});

test('createHub3dProgressTracker & getHub3dLoadingPhaseLabel stay monotonic and hit 90/92/97/100', () => {
  assert.match(getHub3dLoadingPhaseLabel(3, 'init'), /3D-Engine/i);
  assert.match(getHub3dLoadingPhaseLabel(40, 'assets'), /Wohnzimmer wird geladen/i);
  assert.match(getHub3dLoadingPhaseLabel(78, 'assets'), /Möbel & Details/i);
  assert.match(getHub3dLoadingPhaseLabel(92, 'setup'), /Lichtstimmung/i);
  assert.match(getHub3dLoadingPhaseLabel(97, 'finalize'), /Bücherregal & Vitrine/i);
  assert.match(getHub3dLoadingPhaseLabel(100, 'ready'), /bereit/i);

  const updates = [];
  const tracker = createHub3dProgressTracker({
    weights: HUB3D_ASSET_FALLBACK_BYTES,
    basePercent: 6,
    downloadMaxPercent: 90,
    onUpdate: (ev) => updates.push(ev)
  });

  tracker.setStage(6, 'assets');
  assert.equal(tracker.getState().percent, 6);

  // lengthComputable=true
  tracker.reportByteProgress('glb', 8159218, 16318436);
  const midPct = tracker.getState().percent;
  assert.ok(midPct > 40 && midPct < 55, `Expected ~44%, got ${midPct}`);

  // Regression attempt must never lower progress
  tracker.reportByteProgress('glb', 1000, 16318436);
  assert.equal(tracker.getState().percent, midPct);

  // Fallback bytes when total=0
  tracker.reportByteProgress('glb', 16318436 * 2, 0);
  assert.ok(tracker.getState().percent >= 78 && tracker.getState().percent < 90);

  for (const key of Object.keys(HUB3D_ASSET_FALLBACK_BYTES)) {
    tracker.markAssetDone(key);
  }
  assert.equal(tracker.getState().percent, 90);

  tracker.setStage(92, 'setup');
  assert.equal(tracker.getState().percent, 92);
  tracker.setStage(97, 'finalize');
  assert.equal(tracker.getState().percent, 97);
  tracker.setStage(100, 'ready');
  assert.equal(tracker.getState().percent, 100);
  assert.match(tracker.getState().label, /bereit/i);

  for (let i = 1; i < updates.length; i++) {
    assert.ok(updates[i].percent >= updates[i - 1].percent, `Progress went backwards: ${updates[i - 1].percent} -> ${updates[i].percent}`);
  }
});

test('index.html wires lazy door-poster boot, hub3d-direct-boot, importmap, and #btn-toggle-hub3d without <video>', async () => {
  const html = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /<img[^>]*id="room-door-poster"[^>]*\ssrc=/i, 'room-door-poster must not eagerly load desktop poster');
  assert.doesNotMatch(html, /room-tour-video|room-tour-stage|btn-replay-room-tour|btn-open-hub3d|btn-hub3d-exit/i);
  assert.match(html, /classList\.contains\('room-door-boot'\)/);
  assert.match(html, /hub3d-direct-boot/);
  assert.match(html, /door-poster-mobile\.webp/);
  assert.match(html, /door-poster-desktop\.webp/);
  assert.match(html, /type="importmap"/);
  for (const id of [
    'room-door-screen',
    'room-door-poster',
    'room-door-loader',
    'room-door-progress-fill',
    'room-door-loader-pct',
    'btn-room-enter',
    'btn-room-enter-direct',
    'btn-toggle-hub3d',
    'btn-toggle-direct-shelf',
    'btn-toggle-sit-anim',
    'hub3d-stage',
    'hub3d-loading-fill',
    'hub3d-loading-pct',
    'hub3d-collectibles-modal'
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

test('createBookshelfBootController supports settle & skip cleanly', () => {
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
  ctrl.start({ overviewEl, cabinetEl, mode: 'boot' });
  assert.equal(cabinetEl.classList.has('is-booting'), true);

  ctrl.skip({ overviewEl, cabinetEl });
  assert.equal(cabinetEl.classList.has('is-booting'), false);
  assert.equal(cabinetEl.classList.has('is-ready'), true);
});
