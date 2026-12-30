import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ROOM_TOUR_VIDEO_FILES, computeFileContentHash } from '../src/scripts/build-pages.mjs';
import { createRoomTourController, getRoomTourAssetUrls } from '../src/web/room-tour.js';
import { withAssetVersion } from '../src/web/updates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('withAssetVersion appends version query safely, is idempotent, and skips data URIs or empty versions', () => {
  assert.equal(withAssetVersion('./books/x/tiles/t-0-0.webp', '452adcd6d202'), './books/x/tiles/t-0-0.webp?v=452adcd6d202');
  assert.equal(withAssetVersion('./books/x/tiles/t-0-0.webp?v=already', 'new123'), './books/x/tiles/t-0-0.webp?v=already');
  assert.equal(withAssetVersion('./books/x/tiles/t-0-0.webp?foo=1', 'abc 123'), './books/x/tiles/t-0-0.webp?foo=1&v=abc%20123');
  assert.equal(withAssetVersion('data:image/png;base64,AAAA', 'abc'), 'data:image/png;base64,AAAA');
  assert.equal(withAssetVersion('./books/x/tiles/t-0-0.webp', ''), './books/x/tiles/t-0-0.webp');
  assert.equal(withAssetVersion('', 'abc'), '');
});

test('build-pages.mjs bumps MEDIA_CACHE to v2, checks SHELL_CACHE first, isolates cleanup, prunes stale ?v= entries, and frees warmingUrls on non-200', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), 'utf8');
  assert.match(code, /'wimmelbuch-media-dev-v2'/);
  assert.match(code, /'wimmelbuch-media-v2'/);
  assert.match(code, /k\.startsWith\('wimmelbuch-media-dev-'\) && k !== MEDIA_CACHE/);
  assert.match(code, /k\.startsWith\('wimmelbuch-media-'\) && !k\.startsWith\('wimmelbuch-media-dev-'\) && k !== MEDIA_CACHE/);
  assert.match(code, /caches\.open\(SHELL_CACHE\)\s*\.then\(\(shell\) => shell\.match\(req\)\)/);
  assert.match(code, /ku\.pathname === url\.pathname && ku\.search !== url\.search/);
  assert.match(code, /pruneStaleVersionedMedia\(c, url\)/);
  assert.match(code, /pruneStaleVersionedMedia\(media, url\)/);
  assert.match(code, /event\.waitUntil\(store\)/);
  assert.match(code, /const mediaCache = await caches\.open\(MEDIA_CACHE\);/);
  assert.match(code, /\.finally\(\(\) => \{\s*warmingUrls\.delete\(req\.url\);\s*\}\)/);
  assert.match(code, /window\.__WIMMEL_MEDIA_VERSIONS__/);
  assert.match(code, /line\.audioHash = audioHash/);
});

test('settings-backup-ui.js forceClear deletes channel-scoped media caches only', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'settings-backup-ui.js'), 'utf8');
  assert.match(code, /k\.startsWith\('wimmelbuch-pwa-dev-'\) \|\| k\.startsWith\('wimmelbuch-media-dev-'\)/);
  assert.match(code, /k\.startsWith\('wimmelbuch-media-'\) && !k\.startsWith\('wimmelbuch-media-dev-'\)/);
});

test('app.js and boss-controller.js version scene tiles, boss tiles, glb, and TTS audio while keeping thumb unversioned', async () => {
  const appCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'app.js'), 'utf8');
  assert.match(appCode, /function sceneAssetUrl\(rel, scene\)\s*\{\s*return withAssetVersion\(assetUrl\(rel\), scene\?\.contentHash\);/);
  assert.match(appCode, /function mediaAssetUrl\(rel, fallbackVersion = ''\)/);
  assert.match(appCode, /viewer3d\.setScene\(sceneAssetUrl\(scene\.glb, scene\)/);
  assert.match(appCode, /scene\.tiles\.items\.map\(\(p\) => sceneAssetUrl\(p, scene\)\)/);
  assert.match(appCode, /state\.viewer\.setScene\(assetUrl\(scene\.thumb \|\| scene\.image\)/);
  assert.match(appCode, /resolveAsset:\s*\(p\) => mediaAssetUrl\(p\)/);

  const bossCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'boss-controller.js'), 'utf8');
  assert.match(bossCode, /items:\s*state\.bossScene\.tiles\.items\.map\(\(p\) => withAssetVersion\(assetUrl\(p\), state\.bossScene\?\.contentHash\)\)/);
  assert.equal(bossCode.includes("p?.includes('/tiles/')"), false, 'dead /tiles/ condition must be removed from triggerBossIntro');
  assert.match(bossCode, /resolveAsset:\s*\(p\) => mediaAssetUrl\(p\)/);

  const storyCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'story-intro.js'), 'utf8');
  assert.match(storyCode, /loadBuffer\(audioUrl, line\?\.audioHash \|\| ''\)/);
  assert.match(storyCode, /player\.preload\(lines\[curIdx \+ 1\]\.audio, lines\[curIdx \+ 1\]\.audioHash \|\| ''\)/);
});

test('all 6 room-tour MP4s are tracked for content-hash versioning and wired into room-tour playback', async () => {
  assert.deepEqual(ROOM_TOUR_VIDEO_FILES, [
    'room-tour-intro-desktop.mp4',
    'room-tour-intro-mobile.mp4',
    'room-tour-sit-desktop.mp4',
    'room-tour-sit-mobile.mp4',
    'room-tour-stand-desktop.mp4',
    'room-tour-stand-mobile.mp4'
  ]);

  const versions = {};
  for (const file of ROOM_TOUR_VIDEO_FILES) {
    const full = path.join(PROJECT_ROOT, 'src', 'web', 'assets', 'room-tour', file);
    const hash = await computeFileContentHash(full);
    assert.match(hash, /^[0-9a-f]{12}$/);
    versions[`./assets/room-tour/${file}`] = hash;
  }

  const desktop = getRoomTourAssetUrls({ variant: 'desktop', mediaVersions: versions });
  assert.equal(desktop.introVideo, `./assets/room-tour/room-tour-intro-desktop.mp4?v=${versions['./assets/room-tour/room-tour-intro-desktop.mp4']}`);
  assert.equal(desktop.sitVideo, `./assets/room-tour/room-tour-sit-desktop.mp4?v=${versions['./assets/room-tour/room-tour-sit-desktop.mp4']}`);
  assert.equal(desktop.standVideo, `./assets/room-tour/room-tour-stand-desktop.mp4?v=${versions['./assets/room-tour/room-tour-stand-desktop.mp4']}`);

  const mobile = getRoomTourAssetUrls({ variant: 'mobile', mediaVersions: versions });
  assert.equal(mobile.introVideo, `./assets/room-tour/room-tour-intro-mobile.mp4?v=${versions['./assets/room-tour/room-tour-intro-mobile.mp4']}`);
  assert.equal(mobile.sitVideo, `./assets/room-tour/room-tour-sit-mobile.mp4?v=${versions['./assets/room-tour/room-tour-sit-mobile.mp4']}`);
  assert.equal(mobile.standVideo, `./assets/room-tour/room-tour-stand-mobile.mp4?v=${versions['./assets/room-tour/room-tour-stand-mobile.mp4']}`);

  // Verify controller applies getMediaVersions to stand clip src
  const makeClassList = () => ({
    add() {},
    remove() {},
    contains: () => false
  });
  const videoEl = {
    src: '',
    setAttribute() {},
    removeAttribute() {},
    pause() {},
    load() {},
    play() {
      this.onended?.();
      return Promise.resolve();
    }
  };
  const ctrl = createRoomTourController({
    videoStageEl: { classList: makeClassList(), style: { setProperty() {}, removeProperty() {} }, addEventListener() {} },
    videoEl,
    win: { innerWidth: 390, innerHeight: 844, addEventListener() {}, removeEventListener() {} },
    getMediaVersions: () => versions
  });
  let seenSrc = '';
  const origPlay = videoEl.play;
  videoEl.play = function () {
    seenSrc = this.src;
    return origPlay.call(this);
  };
  ctrl.playClip('stand');
  assert.equal(seenSrc, mobile.standVideo);
});
