import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { computeFileContentHash } from '../src/scripts/build-pages.mjs';
import { HUB3D_REQUIRED_OFFLINE_ASSETS } from '../src/web/room-tour.js';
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

test('build-pages.mjs uses MEDIA_CACHE v2 without MP4 Range/206 code and embeds bootMediaVersions', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), 'utf8');
  assert.match(code, /'wimmelbuch-media-dev-v2'/);
  assert.match(code, /'wimmelbuch-media-v2'/);
  assert.match(code, /k\.startsWith\('wimmelbuch-media-dev-'\) && k !== MEDIA_CACHE/);
  assert.match(code, /k\.startsWith\('wimmelbuch-media-'\) && !k\.startsWith\('wimmelbuch-media-dev-'\) && k !== MEDIA_CACHE/);
  assert.match(code, /caches\.open\(SHELL_CACHE\)\s*\.then\(\(shell\) => shell\.match\(req\)\)/);
  assert.match(code, /ku\.pathname === url\.pathname && ku\.search !== url\.search/);
  assert.match(code, /pruneStaleVersionedMedia\(media, url\)/);
  assert.match(code, /event\.waitUntil\(store\)/);
  assert.match(code, /window\.__WIMMEL_MEDIA_VERSIONS__=\$\{JSON\.stringify\(bootMediaVersions\)\}/);
  assert.match(code, /line\.audioHash = audioHash/);

  // MP4 & dead Range/206 warming code must be completely gone
  assert.doesNotMatch(code, /ROOM_TOUR_VIDEO_FILES|\.mp4|warmingUrls|buildRangeResponse|parseByteRangeHeader/);
  assert.doesNotMatch(code, /precacheUrls\.add\([^)]*room-hub/);
  assert.doesNotMatch(code, /precacheUrls\.add\([^)]*\.glb/);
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

test('all required room-hub assets and trophies-s1.glb exist with valid 12-char content hashes', async () => {
  const allAssets = [...HUB3D_REQUIRED_OFFLINE_ASSETS, './assets/room-hub/trophies-s1.glb'];
  for (const rel of allAssets) {
    const full = path.join(PROJECT_ROOT, 'src', 'web', ...rel.replace(/^\.\//, '').split('/'));
    const hash = await computeFileContentHash(full);
    assert.match(hash, /^[0-9a-f]{12}$/, `Invalid hash for ${rel}`);
  }
});
