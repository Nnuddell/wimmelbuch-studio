import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { withAssetVersion } from '../src/web/updates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('withAssetVersion appends version query safely and skips data URIs or empty versions', () => {
  assert.equal(withAssetVersion('./books/x/tiles/t-0-0.webp', '452adcd6d202'), './books/x/tiles/t-0-0.webp?v=452adcd6d202');
  assert.equal(withAssetVersion('./books/x/tiles/t-0-0.webp?foo=1', 'abc 123'), './books/x/tiles/t-0-0.webp?foo=1&v=abc%20123');
  assert.equal(withAssetVersion('data:image/png;base64,AAAA', 'abc'), 'data:image/png;base64,AAAA');
  assert.equal(withAssetVersion('./books/x/tiles/t-0-0.webp', ''), './books/x/tiles/t-0-0.webp');
  assert.equal(withAssetVersion('', 'abc'), '');
});

test('build-pages.mjs bumps MEDIA_CACHE to v2, checks SHELL_CACHE first, isolates cleanup, and prunes stale ?v= entries', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), 'utf8');
  assert.match(code, /'wimmelbuch-media-dev-v2'/);
  assert.match(code, /'wimmelbuch-media-v2'/);
  assert.match(code, /k\.startsWith\('wimmelbuch-media-dev-'\) && k !== MEDIA_CACHE/);
  assert.match(code, /k\.startsWith\('wimmelbuch-media-'\) && !k\.startsWith\('wimmelbuch-media-dev-'\) && k !== MEDIA_CACHE/);
  assert.match(code, /caches\.open\(SHELL_CACHE\)\s*\.then\(\(shell\) => shell\.match\(req\)\)/);
  assert.match(code, /ku\.pathname === url\.pathname && ku\.search !== url\.search/);
  assert.match(code, /event\.waitUntil\(store\)/);
  assert.match(code, /const mediaCache = await caches\.open\(MEDIA_CACHE\);/);
});

test('settings-backup-ui.js forceClear deletes channel-scoped media caches only', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'settings-backup-ui.js'), 'utf8');
  assert.match(code, /k\.startsWith\('wimmelbuch-pwa-dev-'\) \|\| k\.startsWith\('wimmelbuch-media-dev-'\)/);
  assert.match(code, /k\.startsWith\('wimmelbuch-media-'\) && !k\.startsWith\('wimmelbuch-media-dev-'\)/);
});

test('app.js versions scene tiles and glb URLs via contentHash while keeping thumb unversioned', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'app.js'), 'utf8');
  assert.match(code, /function sceneAssetUrl\(rel, scene\)\s*\{\s*return withAssetVersion\(assetUrl\(rel\), scene\?\.contentHash\);/);
  assert.match(code, /viewer3d\.setScene\(sceneAssetUrl\(scene\.glb, scene\)/);
  assert.match(code, /scene\.tiles\.items\.map\(\(p\) => sceneAssetUrl\(p, scene\)\)/);
  assert.match(code, /state\.viewer\.setScene\(assetUrl\(scene\.thumb \|\| scene\.image\)/);
});
