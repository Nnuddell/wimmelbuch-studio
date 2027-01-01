import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import { hitTestEditorTargets } from '../src/web/viewer.js';
import { detectWebGlSupport } from '../src/web/room-tour.js';
import { createSettingsActions } from '../src/web/settings-actions.js';
import {
  MIME_TYPES,
  isAllowedLocalHost,
  validateMutatingRequest,
  server as studioServer
} from '../src/server.mjs';
import { resolveScenePrintSource, resolveInside } from '../src/pdf/build-pdf.mjs';
import { validateBook } from '../src/scripts/validate-book.mjs';
import { createMemoryStorage } from './_helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('viewer.js hitTestEditorTargets supports rotated ellipses, missing radius, and small scale', () => {
  const W = 4000;
  const H = 2000;
  const targets = [
    { id: 'ell', x: 0.5, y: 0.5, rx: 0.08, ry: 0.02, rot: 45 },
    { id: 'tiny', x: 0.2, y: 0.2, radius: 0.005 }
  ];

  assert.equal(hitTestEditorTargets([], 0, 0, W, H, 1), null);
  assert.equal(hitTestEditorTargets(targets, 0.5 * W + 80, 0.5 * H + 80, W, H, 1)?.id, 'ell');
  assert.equal(hitTestEditorTargets(targets, 0.5 * W + 80, 0.5 * H - 80, W, H, 1), null);
  assert.equal(hitTestEditorTargets(targets, 0.2 * W + 30, 0.2 * H, W, H, 0.5)?.id, 'tiny');
});

test('editor.js supports ellipse fields, missing cover guard, and selectedTargetId reset on scene delete', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'editor.js'), 'utf8');
  assert.match(code, /if \(!this\.config\.cover\) this\.config\.cover = \{\};/);
  assert.match(code, /this\.selectedTargetId = this\.config\.scenes\[this\.selectedSceneIdx\]\?\.targets\?\.\[0\]\?\.id \|\| null;/);
  assert.match(code, /id="ed-t-rx"/);
  assert.match(code, /id="ed-t-ry"/);
  assert.match(code, /id="ed-t-rot"/);
  assert.match(code, /Number\(t\.x \|\| 0\)\.toFixed\(2\)/);
});

test('server.mjs hardens Host/Sec-Fetch-Site, 400/404/405/HEAD, no .mp4 MIME, and reuses discoverBooks', async () => {
  assert.equal(MIME_TYPES['.mp4'], undefined);
  assert.equal(isAllowedLocalHost('localhost:3000'), true);
  assert.equal(isAllowedLocalHost('127.0.0.1:8080'), true);
  assert.equal(isAllowedLocalHost('[::1]:3000'), true);
  assert.equal(isAllowedLocalHost('evil.example.com'), false);
  assert.equal(isAllowedLocalHost('bad host/x'), false);

  assert.equal(
    validateMutatingRequest({ headers: { host: 'localhost:3000', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' } }).status,
    403
  );
  assert.equal(
    validateMutatingRequest({ headers: { host: 'evil.example.com', 'content-type': 'application/json' } }).status,
    403
  );
  assert.equal(
    validateMutatingRequest({ headers: { host: 'localhost:3000', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' } }).ok,
    true
  );

  const serverCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'server.mjs'), 'utf8');
  assert.match(serverCode, /import \{ discoverBooks \} from '\.\/scripts\/discover-books\.mjs';/);
  assert.match(serverCode, /activePdfBuilds/);

  await new Promise((resolve) => studioServer.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = studioServer.address();
    const base = `http://127.0.0.1:${port}`;

    // HEAD returns 200 with Content-Length and empty body
    const headRes = await fetch(`${base}/`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.ok(Number(headRes.headers.get('content-length')) > 0);
    assert.equal(await headRes.text(), '');

    // 405 with Allow header
    const m405Api = await fetch(`${base}/api/health`, { method: 'POST' });
    assert.equal(m405Api.status, 405);
    assert.equal(m405Api.headers.get('allow'), 'GET');

    const m405Static = await fetch(`${base}/`, { method: 'DELETE' });
    assert.equal(m405Static.status, 405);
    assert.equal(m405Static.headers.get('allow'), 'GET, HEAD');

    // Unknown API -> 404 JSON
    const unk = await fetch(`${base}/api/does-not-exist`);
    assert.equal(unk.status, 404);
    assert.equal((await unk.json()).ok, false);

    // Malformed percent-encoding -> 400
    const badUrlStatus = await new Promise((resolve, reject) => {
      const sock = net.connect(port, '127.0.0.1', () => {
        sock.write(`GET /%E0%A4%A HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`);
      });
      let data = '';
      sock.on('data', (c) => { data += c.toString('utf8'); });
      sock.on('end', () => resolve(data.split('\r\n')[0]));
      sock.on('error', reject);
    });
    assert.match(badUrlStatus, /400/);

    // Invalid Host syntax -> 400; foreign Host -> 403
    const sendRawHost = (hostHeader) => new Promise((resolve, reject) => {
      const sock = net.connect(port, '127.0.0.1', () => {
        sock.write(`GET /api/health HTTP/1.1\r\nHost: ${hostHeader}\r\nConnection: close\r\n\r\n`);
      });
      let data = '';
      sock.on('data', (c) => { data += c.toString('utf8'); });
      sock.on('end', () => resolve(data.split('\r\n')[0]));
      sock.on('error', reject);
    });
    assert.match(await sendRawHost('bad host/evil'), /400/);
    assert.match(await sendRawHost('evil.example.com'), /403/);

    // Non-existent book -> 404 without orphan directories
    const missingId = 'nonexistent-paket-d-check';
    const putMissing = await fetch(`${base}/api/books/${missingId}/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meta: { title: 'X' }, characters: [], scenes: [] })
    });
    assert.equal(putMissing.status, 404);

    const upMissing = await fetch(`${base}/api/books/${missingId}/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: 'a.png', dataUrl: 'data:image/png;base64,AA==' })
    });
    assert.equal(upMissing.status, 404);

    const dupMissing = await fetch(`${base}/api/books/${missingId}/duplicate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newId: 'orphan-check-paket-d', newTitle: 'No' })
    });
    assert.equal(dupMissing.status, 404);
    await assert.rejects(() => fs.access(path.join(PROJECT_ROOT, 'books', 'orphan-check-paket-d')));

    const pdfMissing = await fetch(`${base}/api/books/${missingId}/build-pdf`, { method: 'POST' });
    assert.equal(pdfMissing.status, 404);

    // Oversized body (>30 MB) returns full HTTP 413 JSON before socket close
    const resp413 = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/api/books/herr-niemand-tutorial/config',
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': 31 * 1024 * 1024,
          Connection: 'close'
        }
      }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c.toString('utf8'); });
        res.on('end', () => resolve({ status: res.statusCode, body }));
      });
      req.on('error', (err) => {
        if (err.code !== 'ECONNRESET') reject(err);
      });
      req.flushHeaders();
      req.write('{"x":"');
    });
    assert.equal(resp413.status, 413);
    assert.equal(JSON.parse(resp413.body).ok, false);
  } finally {
    studioServer.closeAllConnections?.();
    await new Promise((resolve) => studioServer.close(resolve));
  }
});

test('build-pdf.mjs reconstructs missing scene.png from tiles, blocks traversal, and uses safe replacers & mkdtemp', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-pdf-src-'));
  try {
    sharp.cache({ files: 0 });
    const tilesDir = path.join(tmpDir, 'tiles');
    await fs.mkdir(tilesDir, { recursive: true });
    const tileBuf = await sharp({ create: { width: 50, height: 40, channels: 3, background: { r: 120, g: 80, b: 40 } } })
      .webp()
      .toBuffer();
    for (let i = 0; i < 4; i++) {
      await fs.writeFile(path.join(tilesDir, `t-${i}.webp`), tileBuf);
    }

    const src = await resolveScenePrintSource(
      tmpDir,
      {
        id: '01-tiled',
        image: 'missing-scene.png',
        tiles: {
          cols: 2,
          rows: 2,
          width: 100,
          height: 80,
          tileWidth: 50,
          tileHeight: 40,
          items: ['tiles/t-0.webp', 'tiles/t-1.webp', 'tiles/t-2.webp', 'tiles/t-3.webp']
        }
      },
      tmpDir
    );
    assert.equal(src.fromTiles, true);
    assert.equal(src.width, 100);
    assert.equal(src.height, 80);
    const meta = await sharp(src.filePath).metadata();
    assert.equal(meta.width, 100);
    assert.equal(meta.height, 80);

    await assert.rejects(
      () => resolveScenePrintSource(tmpDir, { id: 'evil', image: '../outside.png' }, tmpDir),
      /Ungültiger Szenenbild-Pfad/
    );
    assert.equal(resolveInside(tmpDir, '../escape.png'), null);
  } finally {
    sharp.cache({ files: 0 });
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }

  const pdfCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'pdf', 'build-pdf.mjs'), 'utf8');
  assert.match(pdfCode, /\.replace\('\{\{PAGES_HTML\}\}', \(\) => pages\.join\('\\n'\)\)/);
  assert.match(pdfCode, /fs\.mkdtemp\(path\.join\(os\.tmpdir\(\), 'wb-pdf-loupes-'\)\)/);
  assert.match(pdfCode, /await fs\.rename\(tmpPdfPath, pdfPath\)/);
  assert.match(pdfCode, /printServer\.closeAllConnections\?\.\(\)/);
});

test('validate-book.mjs checks revealImage, worldAvatars, and tiles consistency', async () => {
  const booksRoot = path.join(PROJECT_ROOT, 'books');
  const tmpId = `_tmp-validate-test-${Date.now()}`;
  const tmpBookDir = path.join(booksRoot, tmpId);
  try {
    await fs.mkdir(path.join(tmpBookDir, 'assets'), { recursive: true });
    const imgBuf = await sharp({ create: { width: 1200, height: 675, channels: 3, background: { r: 240, g: 230, b: 210 } } })
      .png()
      .toBuffer();
    await fs.writeFile(path.join(tmpBookDir, 'assets', 'cover.png'), imgBuf);
    await fs.writeFile(path.join(tmpBookDir, 'assets', 'avatar.png'), imgBuf);

    const badCfg = {
      id: tmpId,
      meta: { title: 'Test', subtitle: 'Sub' },
      cover: { image: 'assets/cover.png' },
      characters: [{ id: 'hero', name: 'Hero', avatar: 'assets/avatar.png' }],
      scenes: [{
        id: '01-bad',
        title: 'Bad',
        difficulty: 1,
        image: 'assets/cover.png',
        revealImage: 'assets/missing-reveal.webp',
        worldAvatars: ['assets/missing-wa.png'],
        tiles: {
          cols: 4,
          rows: 2,
          width: 1200,
          height: 675,
          tileWidth: 300,
          tileHeight: 337,
          items: ['assets/cover.png']
        },
        targets: [{ id: 't1', label: 'Ziel', hint: 'Tipp', x: 0.5, y: 0.5, radius: 0.05 }]
      }]
    };
    await fs.writeFile(path.join(tmpBookDir, 'book.config.json'), JSON.stringify(badCfg), 'utf8');

    await assert.rejects(
      () => validateBook(tmpId, { web: true, throwOnError: true }),
      (err) => {
        const msg = err.message || '';
        assert.match(msg, /revealImage fehlt/);
        assert.match(msg, /worldAvatars\.\[0\] fehlt/);
        assert.match(msg, /tiles\.items\.length \(1\) muss cols \* rows \(8\)/);
        return true;
      }
    );
  } finally {
    sharp.cache({ files: 0 });
    await fs.rm(tmpBookDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('qa-audit, patch-blend, package.json, detectWebGlSupport, settings-actions, and dead-code cleanup', async () => {
  const qaCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'qa-audit.mjs'), 'utf8');
  assert.match(qaCode, /scene\?\.type === '3d-glb'/);
  assert.equal(qaCode.includes('void cardSvg'), false);

  const patchCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'patch-blend.mjs'), 'utf8');
  assert.match(patchCode, /await fs\.rename\(tmpOut, outScene\)/);
  assert.match(patchCode, /await fs\.rename\(tmpMetaPath, metaPath\)/);

  const pkg = JSON.parse(await fs.readFile(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.devDependencies?.three, undefined);
  assert.equal(pkg.scripts?.['build:pages'], undefined);
  assert.ok(pkg.scripts?.build);

  // detectWebGlSupport releases probe WebGL context immediately
  let lostCount = 0;
  const fakeDoc = {
    createElement: () => ({
      getContext: (type) => (type === 'webgl2'
        ? { getExtension: (name) => (name === 'WEBGL_lose_context' ? { loseContext: () => { lostCount += 1; } } : null) }
        : null)
    })
  };
  assert.equal(detectWebGlSupport(fakeDoc, { WebGLRenderingContext: function WebGLRenderingContext() {} }), true);
  assert.equal(lostCount, 1);

  // settings-actions behavior
  const origLocalStorage = globalThis.localStorage;
  const mem = createMemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: mem });
  try {
    const state = {
      soundEnabled: true,
      directToShelf: false,
      sitAnimEnabled: true,
      freeplayAll: false,
      foundByScene: { s1: ['a'] },
      hashesByScene: { s1: 'h1' },
      config: { meta: { title: 'Testband' } }
    };
    const toasts = [];
    let syncs = 0;
    const actions = createSettingsActions({
      state,
      fullscreen: { toggleAppFullscreen() {} },
      confirmModal: { confirmAction: async () => true },
      getSettingsBackup: () => ({ updateRoomTourSettingsUi() {} }),
      getHub3dCtrl: () => ({ syncState: () => { syncs += 1; } }),
      ensureQaModule: async () => null,
      isQaAllowed: () => true,
      showToast: (m) => toasts.push(m),
      updateSoundUi() {},
      updateFreeplayUi() {},
      syncQaUi() {},
      renderOverview() {},
      renderBooksShelf() {},
      recomputeBookUnlocks() {},
      saveProgress() {},
      saveHashes() {},
      openIntroComicOverlay() {},
      handleDevVersionTap() {},
      wakeSearchHud() {}
    });
    actions.toggleSound();
    assert.equal(state.soundEnabled, false);
    actions.toggleDirectShelf();
    assert.equal(state.directToShelf, true);
    actions.toggleSitAnim();
    assert.equal(state.sitAnimEnabled, false);
    actions.toggleFreeplay();
    assert.equal(state.freeplayAll, true);
    assert.equal(await actions.resetProgress(), true);
    assert.deepEqual(state.foundByScene, {});
    assert.ok(syncs >= 4);
    assert.equal(typeof actions.toHub3dOptionsActions().onResetProgress, 'function');
    assert.ok(toasts.length >= 5);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origLocalStorage });
  }

  // app.js top-only imports & zero leftover hub3dHandle/hub3dPausedForSearch
  const appCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'app.js'), 'utf8');
  assert.doesNotMatch(appCode, /\bhub3dHandle\b|\bhub3dPausedForSearch\b|room-door-progress-label/);
  const lines = appCode.split(/\r?\n/);
  let seenCode = false;
  let inImport = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || t.startsWith('//')) continue;
    if (inImport) {
      if (t.includes(';') || t.includes("from '")) inImport = false;
      continue;
    }
    if (t.startsWith('import ')) {
      assert.equal(seenCode, false, `Mid-file import at app.js:${i + 1}: ${t}`);
      if (!t.includes(';')) inImport = true;
    } else {
      seenCode = true;
    }
  }

  // Dead code removed
  const apt3d = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-3d.js'), 'utf8');
  assert.equal(apt3d.includes('onExit = () => {}'), false);
  assert.equal(apt3d.includes('export const HUB3D_LM_SCALE = 6.0'), false);
  assert.match(apt3d, /export \{ HUB3D_ASSETS, HUB3D_LM_SCALE,/);

  const colUi = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'collectibles-ui.js'), 'utf8');
  assert.equal(colUi.includes('isMural'), false);

  const css11 = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '11-hub3d.css'), 'utf8');
  assert.equal(css11.includes('.hub3d-archive-mural-strip.is-mini'), false);
  const css02 = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '02-base-layout.css'), 'utf8');
  assert.equal(css02.includes('.book-select'), false);
  const css06 = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '06-search-viewer.css'), 'utf8');
  assert.equal(css06.includes('.secret-boss-slot'), false);
  const css07 = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '07-intro-story.css'), 'utf8');
  assert.equal(css07.includes('.scenes-grid'), false);
  assert.equal(css07.includes('.qa-pin-row-thumb'), false);
  assert.match(css07, /\.scene-update-badge/);
  const css09 = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '09-editor-qa.css'), 'utf8');
  assert.match(css09, /\.qa-pin-row-thumb/);
  assert.match(css09, /\.qa-empty-state/);
  const css10 = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '10-responsive.css'), 'utf8');
  assert.equal(css10.includes('is-closing-to-stand'), false);
});
