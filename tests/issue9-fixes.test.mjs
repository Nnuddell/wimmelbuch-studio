import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { escapeHtml, stripLeadingStars, renderAllowedBoldHtml, sanitizeHexColor as sanitizeWebHexColor } from '../src/web/utils/html.js';
import {
  playCelebrationFanfare,
  playChime,
  resetSharedAudioCtxForTests
} from '../src/web/audio.js';
import { createFullscreenController } from '../src/web/fullscreen.js';
import { createOverlayManager, suppressNextClick } from '../src/web/overlay-manager.js';
import { createNavStackController } from '../src/web/nav-history.js';
import {
  TRILOGY_MIGRATION_KEY,
  PRE_V3_AUTO_BACKUP_KEY,
  runTrilogyFreshStartMigration
} from '../src/web/progression.js';
import { decodeProgressBackup } from '../src/web/updates.js';
import { applyProgressBackupToStorage } from '../src/web/settings-backup-ui.js';
import {
  MIME_TYPES,
  isAllowedLocalOrigin,
  validateMutatingRequest,
  server as studioServer
} from '../src/server.mjs';
import { resolveInside, sanitizeHexColor, renderAllowedPdfHtml } from '../src/pdf/build-pdf.mjs';
import {
  TILE_SUM_WARN_BYTES,
  SINGLE_TILE_WARN_BYTES,
  RAW_AVATAR_PNG_WARN_BYTES
} from '../src/scripts/validate-book.mjs';
import { bundleCssImports, rewriteCssPartialUrls } from '../src/scripts/build-pages.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    dump() {
      return Object.fromEntries(map.entries());
    }
  };
}

test('utils/html.js escapes XSS, strips leading stars, and only permits bare <b> tags', () => {
  assert.equal(escapeHtml(`<img src="x" onerror='alert(1)'> &`), '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt; &amp;');
  assert.equal(stripLeadingStars('★★★☆☆ Mittel'), 'Mittel');
  assert.equal(stripLeadingStars('  ⭐ Einstieg  '), 'Einstieg');
  assert.equal(stripLeadingStars('Normal'), 'Normal');

  assert.equal(
    renderAllowedBoldHtml('Finde <b>6 Suchziele</b> und <script>alert(1)</script> <b onclick="x">nope</b>'),
    'Finde <b>6 Suchziele</b> und &lt;script&gt;alert(1)&lt;/script&gt; &lt;b onclick=&quot;x&quot;&gt;nope&lt;/b&gt;'
  );
  assert.equal(renderAllowedBoldHtml('<b>unclosed'), '&lt;b&gt;unclosed');
  assert.equal(sanitizeWebHexColor('#F97316'), '#F97316');
  assert.equal(sanitizeWebHexColor('red; background:url(x)', '#F97316'), '#F97316');
});

test('audio.js runs playCelebrationFanfare and playChime on shared AudioContext without ReferenceError', async () => {
  const startedOscs = [];
  const fakeCtx = {
    state: 'running',
    currentTime: 1.5,
    destination: {},
    resume: () => Promise.resolve(),
    createOscillator: () => ({
      type: 'sine',
      frequency: { setValueAtTime() {} },
      connect() {},
      start(t) {
        startedOscs.push(t);
      },
      stop() {}
    }),
    createGain: () => ({
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect() {}
    })
  };
  resetSharedAudioCtxForTests(fakeCtx);
  try {
    playCelebrationFanfare({ enabled: true });
    assert.equal(startedOscs.length, 4);
    playChime({ enabled: true });
    assert.equal(startedOscs.length, 6);

    // Suspended context must not schedule oscillators
    fakeCtx.state = 'suspended';
    playCelebrationFanfare({ enabled: true });
    assert.equal(startedOscs.length, 6);
  } finally {
    resetSharedAudioCtxForTests(null);
  }

  // Ensure intro-comic.js and boss-mode.js use the shared audio hub instead of creating own contexts
  const introCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'intro-comic.js'), 'utf8');
  const bossCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'boss-mode.js'), 'utf8');
  assert.match(introCode, /from '\.\/audio\.js'/);
  assert.doesNotMatch(introCode, /new Ctx\(\)/);
  assert.match(bossCode, /from '\.\/audio\.js'/);
  assert.doesNotMatch(bossCode, /new Ctx\(\)/);
});

test('overlay-manager.js avoids ghost history on transitionOverlay, handles Escape, and suppresses click-through', () => {
  const nav = createNavStackController({ historyApi: null });
  nav.init('overview', null);

  const listeners = new Map();
  const fakeDoc = {
    activeElement: null,
    body: {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, ev) {
      for (const fn of [...(listeners.get(type) || [])]) fn(ev);
    }
  };

  const overlays = createOverlayManager({ nav, doc: fakeDoc });
  overlays.bindGlobalEscape();

  let settingsClosed = 0;
  let backupClosed = 0;
  overlays.openOverlay('settings-popover', {
    onClose: () => {
      settingsClosed += 1;
    }
  });
  assert.equal(nav.getCurrent()?.payload?.id, 'settings-popover');

  // Transition from settings -> backup replaces history entry instead of pushing a ghost
  overlays.transitionOverlay('settings-popover', 'backup-modal', {
    onClose: () => {
      backupClosed += 1;
    }
  });
  assert.equal(settingsClosed, 1);
  assert.equal(nav.getCurrent()?.payload?.id, 'backup-modal');
  assert.equal(overlays.isOpen('settings-popover'), false);
  assert.equal(overlays.isOpen('backup-modal'), true);

  // Escape closes top overlay, stops immediate propagation, and returns straight to overview (no ghost settings entry!)
  let prevented = false;
  let stoppedImmediate = false;
  let secondListenerCalled = false;
  fakeDoc.addEventListener('keydown', (ev) => {
    if (!ev.defaultPrevented) secondListenerCalled = true;
  });
  fakeDoc.dispatch('keydown', {
    key: 'Escape',
    defaultPrevented: false,
    preventDefault() {
      prevented = true;
      this.defaultPrevented = true;
    },
    stopImmediatePropagation() {
      stoppedImmediate = true;
    }
  });
  assert.equal(prevented, true);
  assert.equal(stoppedImmediate, true);
  assert.equal(secondListenerCalled, false);
  assert.equal(backupClosed, 1);
  assert.equal(nav.getCurrent()?.level, 'overview');

  // Custom handleEscape also stops immediate propagation (protects 2-tap skip from double-counting)
  let customEscapes = 0;
  let customStopped = false;
  overlays.openOverlay('intro-comic', {
    handleEscape: () => {
      customEscapes += 1;
    }
  });
  fakeDoc.dispatch('keydown', {
    key: 'Escape',
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopImmediatePropagation() {
      customStopped = true;
    }
  });
  assert.equal(customEscapes, 1);
  assert.equal(customStopped, true);
  overlays.closeOverlay('intro-comic', { fromHistory: true, invokeOnClose: false });

  // suppressNextClick blocks synthetic click
  suppressNextClick(500, fakeDoc);
  let clickBlocked = false;
  fakeDoc.dispatch('click', {
    preventDefault: () => {
      clickBlocked = true;
    },
    stopPropagation() {},
    stopImmediatePropagation() {}
  });
  assert.equal(clickBlocked, true);
  overlays.destroy();
});

test('fullscreen.js detects manual fullscreen exit via fullscreenchange and stops re-forcing', () => {
  let reqCount = 0;
  const listeners = new Map();
  const fakeDoc = {
    fullscreenEnabled: true,
    fullscreenElement: null,
    documentElement: {
      requestFullscreen() {
        reqCount += 1;
        fakeDoc.fullscreenElement = fakeDoc.documentElement;
        return Promise.resolve();
      }
    },
    exitFullscreen() {
      fakeDoc.fullscreenElement = null;
      return Promise.resolve();
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    }
  };

  const fsCtrl = createFullscreenController({ doc: fakeDoc, respectManualExit: true });
  const stop = fsCtrl.initFullscreenLifecycle({ autoOnPointerDown: false });

  fsCtrl.requestAppFullscreen();
  assert.equal(reqCount, 1);
  fsCtrl.handleFullscreenChange();

  // Simulate user exiting fullscreen via Escape / OS gesture
  fakeDoc.fullscreenElement = null;
  fsCtrl.handleFullscreenChange();
  assert.equal(fsCtrl.getUserExitedFullscreen(), true);

  // Non-forced auto request must respect manual exit
  assert.equal(fsCtrl.requestAppFullscreen(), false);
  assert.equal(reqCount, 1);

  // Explicit user toggle forces fullscreen again
  assert.equal(fsCtrl.requestAppFullscreen({ force: true }), true);
  assert.equal(reqCount, 2);
  stop();
});

test('progression.js saves WB1- auto-backup before v3 migration and backup replace clears stale keys', () => {
  const store = createMemoryStorage({
    'wimmelbuch-progress:herr-niemand': '{"01-flohmarkt":["t1","t2"]}',
    'wimmelbuch_trilogy_v2_migrated': '1',
    'wimmelbuch_sound_enabled': '0'
  });

  const mig = runTrilogyFreshStartMigration(store);
  assert.equal(mig.migrated, true);
  assert.equal(mig.autoBackupSaved, true);
  assert.equal(store.getItem(TRILOGY_MIGRATION_KEY), '1');
  assert.equal(store.getItem('wimmelbuch-progress:herr-niemand'), null);

  const autoCode = store.getItem(PRE_V3_AUTO_BACKUP_KEY);
  assert.ok(autoCode && autoCode.startsWith('WB1-'));
  const decoded = decodeProgressBackup(autoCode);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.stats.totalFound, 2);
  assert.equal(decoded.entries['wimmelbuch-progress:herr-niemand'], '{"01-flohmarkt":["t1","t2"]}');

  // Seed unrelated book progress, then import with replaceExisting=true -> stale key must be cleared!
  store.setItem('wimmelbuch-progress:herr-niemand-weltreise', '{"01-rom":["stale"]}');
  applyProgressBackupToStorage(store, decoded.entries, { replaceExisting: true });
  assert.equal(store.getItem('wimmelbuch-progress:herr-niemand-weltreise'), null);
  assert.equal(store.getItem('wimmelbuch-progress:herr-niemand'), '{"01-flohmarkt":["t1","t2"]}');
  assert.equal(store.getItem(TRILOGY_MIGRATION_KEY), '1');
  assert.equal(store.getItem('wimmelbuch_sound_enabled'), '0');
});

test('server.mjs defines media MIME types and enforces Origin & Content-Type on mutating API calls', () => {
  assert.equal(MIME_TYPES['.mp3'], 'audio/mpeg');
  assert.equal(MIME_TYPES['.mp4'], 'video/mp4');
  assert.equal(MIME_TYPES['.webmanifest'], 'application/manifest+json; charset=utf-8');
  assert.equal(MIME_TYPES['.glb'], 'model/gltf-binary');

  assert.equal(isAllowedLocalOrigin('http://localhost:3000'), true);
  assert.equal(isAllowedLocalOrigin('http://127.0.0.1:3000'), true);
  assert.equal(isAllowedLocalOrigin('https://evil.example.com'), false);
  assert.equal(isAllowedLocalOrigin('not-a-url'), false);

  assert.equal(
    validateMutatingRequest({ headers: { origin: 'https://evil.example.com', 'content-type': 'application/json' } }).ok,
    false
  );
  assert.equal(
    validateMutatingRequest({ headers: { origin: 'http://localhost:3000', 'content-type': 'text/plain' } }).ok,
    false
  );
  assert.equal(
    validateMutatingRequest({ headers: { origin: 'http://localhost:3000', 'content-type': 'application/json; charset=utf-8' } }).ok,
    true
  );
});

test('build-pdf.mjs resolveInside prevents traversal & prefix bypass and sanitizeHexColor blocks CSS injection', () => {
  const base = path.resolve('/tmp/wb-book');
  assert.equal(resolveInside(base, 'assets/cover.png'), path.join(base, 'assets', 'cover.png'));
  assert.equal(resolveInside(base, '../wb-book-evil/secret.png'), null);
  assert.equal(resolveInside(base, '../../etc/passwd'), null);

  assert.equal(sanitizeHexColor('#9F1239'), '#9F1239');
  assert.equal(sanitizeHexColor('#fff'), '#fff');
  assert.equal(sanitizeHexColor('red; } body { display:none', '#0F766E'), '#0F766E');
  assert.equal(sanitizeHexColor('javascript:alert(1)', '#F97316'), '#F97316');

  assert.equal(
    renderAllowedPdfHtml('<b>Fett</b>, <strong>Stark</strong>, <em>Kursiv</em><br>Zeile 2 <script>x()</script> <b onclick="evil()">nope</b>'),
    '<b>Fett</b>, <strong>Stark</strong>, <em>Kursiv</em><br>Zeile 2 &lt;script&gt;x()&lt;/script&gt; &lt;b onclick=&quot;evil()&quot;&gt;nope&lt;/b&gt;'
  );
  assert.equal(
    renderAllowedPdfHtml('<b>Äußere <em>innere</em></b><br/>Ende'),
    '<b>Äußere <em>innere</em></b><br>Ende'
  );
});

test('editor.js hygiene, validate-book soft budgets, and Studio server /icons/icon-192.png fallback', async () => {
  assert.equal(TILE_SUM_WARN_BYTES, Math.round(6.5 * 1024 * 1024));
  assert.equal(SINGLE_TILE_WARN_BYTES, 950 * 1024);
  assert.equal(RAW_AVATAR_PNG_WARN_BYTES, 400 * 1024);

  const editorCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'editor.js'), 'utf8');
  assert.match(editorCode, /delete t\.characterId;/);
  assert.match(editorCode, /delete scene\.tiles;\s*delete scene\.thumb;/);
  assert.match(editorCode, /src="\$\{escapeHtml\(this\._assetUrl\(this\.config\.cover\?\.image \|\| ''\)\)\}"/);
  assert.match(editorCode, /src="\$\{escapeHtml\(this\._assetUrl\(ch\.avatar \|\| ''\)\)\}"/);
  assert.match(editorCode, /sanitizeHexColor/);

  await new Promise((resolve) => studioServer.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = studioServer.address();
    const iconRes = await fetch(`http://127.0.0.1:${port}/icons/icon-192.png`);
    assert.equal(iconRes.status, 200);
    assert.match(iconRes.headers.get('content-type') || '', /^image\/(png|svg\+xml)/);
  } finally {
    await new Promise((resolve) => studioServer.close(resolve));
  }
});

test('CSS partial bundler rewrites ../assets URLs cleanly, Studio server serves apartment-bg 200, and legacy previews/ stays absent', async () => {
  const rewritten = rewriteCssPartialUrls(
    `a{background:url('../assets/a.webp')} b{background:url("../assets/b.webp")} c{background:url(../assets/c.webp)} d{background:url(data:image/png;base64,AA)}`,
    '/repo/src/web/styles',
    '/repo/src/web'
  );
  assert.match(rewritten, /url\('\.\/assets\/a\.webp'\)/);
  assert.match(rewritten, /url\("\.\/assets\/b\.webp"\)/);
  assert.match(rewritten, /url\(\.\/assets\/c\.webp\)/);
  assert.match(rewritten, /url\(data:image\/png;base64,AA\)/);

  const partialCss = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '04-bookshelf.css'), 'utf8');
  assert.match(partialCss, /url\('\.\.\/assets\/shelf\/apartment-bg\.webp'\)/);

  const bundled = await bundleCssImports(path.join(PROJECT_ROOT, 'src', 'web', 'styles.css'));
  assert.ok(bundled.length > 80_000);
  assert.doesNotMatch(bundled, /^@import\s+/m);
  assert.doesNotMatch(bundled, /url\(['"]?\.\.\/assets\//);
  assert.match(bundled, /url\('\.\/assets\/shelf\/apartment-bg\.webp'\)/);
  assert.match(bundled, /\.room-door-screen/);
  assert.match(bundled, /html\.room-door-boot/);
  await assert.rejects(fs.access(path.join(PROJECT_ROOT, 'previews')));

  // Verify local Studio server resolves /styles/04-bookshelf.css and /assets/shelf/apartment-bg.webp with HTTP 200
  await new Promise((resolve) => studioServer.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = studioServer.address();
    const cssRes = await fetch(`http://127.0.0.1:${port}/styles/04-bookshelf.css`);
    assert.equal(cssRes.status, 200);
    const bgRes = await fetch(`http://127.0.0.1:${port}/assets/shelf/apartment-bg.webp`);
    assert.equal(bgRes.status, 200);
    assert.equal(bgRes.headers.get('content-type'), 'image/webp');
  } finally {
    await new Promise((resolve) => studioServer.close(resolve));
  }
});
