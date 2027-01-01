import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { discoverBooks } from '../src/scripts/discover-books.mjs';
import {
  AUTO_UPDATE_GUARD_KEY,
  canAttemptStartupAutoUpdate,
  markStartupAutoUpdateAttempt,
  runStartupAutoUpdate
} from '../src/web/settings-backup-ui.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() { return map.size; },
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(String(k)),
    key: (i) => Array.from(map.keys())[i] ?? null
  };
}

function createFakeSwContainer({ waiting = null, installing = null, hasRegistration = true } = {}) {
  const listeners = new Map();
  const messages = [];
  const state = { registerCalls: 0, getRegistrationCalls: 0 };
  const reg = {
    waiting,
    installing,
    updateCalls: 0,
    update: async () => { reg.updateCalls += 1; },
    addEventListener: () => {}
  };
  return {
    messages,
    reg,
    state,
    container: {
      getRegistration: async () => {
        state.getRegistrationCalls += 1;
        return hasRegistration ? reg : null;
      },
      register: async () => {
        state.registerCalls += 1;
        return reg;
      },
      addEventListener: (ev, cb) => {
        const list = listeners.get(ev) || [];
        list.push(cb);
        listeners.set(ev, list);
      },
      removeEventListener: (ev, cb) => {
        const list = listeners.get(ev) || [];
        listeners.set(ev, list.filter((fn) => fn !== cb));
      },
      emit(ev) {
        for (const cb of [...(listeners.get(ev) || [])]) cb();
      }
    }
  };
}

test('runStartupAutoUpdate reloads on newer remote version, activates waiting SW, and respects loop guard', async () => {
  const sessionStore = createMemoryStorage();
  const statusUpdates = [];
  let reloadCount = 0;

  let swHolder = null;
  const waitingWorker = {
    state: 'installed',
    postMessage(msg) {
      swHolder.messages.push(msg);
      if (msg?.type === 'SKIP_WAITING') {
        queueMicrotask(() => swHolder.container.emit('controllerchange'));
      }
    }
  };
  swHolder = createFakeSwContainer({ waiting: waitingWorker });

  const res1 = await runStartupAutoUpdate({
    currentVersion: 'dev-100',
    swContainer: swHolder.container,
    sessionStore,
    fetchFn: async () => ({ ok: true, json: async () => ({ version: 'dev-200' }) }),
    onStatus: (msg) => statusUpdates.push(msg),
    reloadFn: () => { reloadCount += 1; },
    isOnline: true,
    isSecureSwOrigin: true
  });

  assert.equal(res1.reloading, true);
  assert.equal(reloadCount, 1);
  assert.deepEqual(statusUpdates, ['Neue Version wird geladen …']);
  assert.deepEqual(swHolder.messages, [{ type: 'SKIP_WAITING' }]);
  assert.equal(swHolder.reg.updateCalls, 1);
  assert.ok(sessionStore.getItem(AUTO_UPDATE_GUARD_KEY));

  // Second attempt for exact same version pair must be blocked by loop guard
  const res2 = await runStartupAutoUpdate({
    currentVersion: 'dev-100',
    swContainer: swHolder.container,
    sessionStore,
    fetchFn: async () => ({ ok: true, json: async () => ({ version: 'dev-200' }) }),
    onStatus: (msg) => statusUpdates.push(msg),
    reloadFn: () => { reloadCount += 1; },
    isOnline: true,
    isSecureSwOrigin: true
  });

  assert.equal(res2.reloading, false);
  assert.equal(reloadCount, 1, 'Loop guard must prevent second auto-reload for same version pair');
});

test('runStartupAutoUpdate silently activates waiting SW matching already-fresh HTML without reloading', async () => {
  const sessionStore = createMemoryStorage();
  let reloadCount = 0;
  let swHolder = null;
  const waitingWorker = {
    state: 'installed',
    postMessage(msg) {
      swHolder.messages.push(msg);
      if (msg?.type === 'SKIP_WAITING') {
        queueMicrotask(() => swHolder.container.emit('controllerchange'));
      }
    }
  };
  swHolder = createFakeSwContainer({ waiting: waitingWorker });

  const res = await runStartupAutoUpdate({
    currentVersion: 'dev-200',
    swContainer: swHolder.container,
    sessionStore,
    fetchFn: async () => ({ ok: true, json: async () => ({ version: 'dev-200' }) }),
    queryVersionFn: async () => 'dev-200',
    reloadFn: () => { reloadCount += 1; },
    isOnline: true,
    isSecureSwOrigin: true
  });

  assert.equal(res.reloading, false);
  assert.equal(res.silentActivated, true);
  assert.equal(reloadCount, 0);
  assert.deepEqual(swHolder.messages, [{ type: 'SKIP_WAITING' }]);
});

test('runStartupAutoUpdate skips immediately offline and aborts cleanly on hung version.json fetch', async () => {
  const sessionStore = createMemoryStorage();
  let fetchCalled = false;

  const offRes = await runStartupAutoUpdate({
    currentVersion: 'dev-100',
    swContainer: null,
    sessionStore,
    fetchFn: async () => {
      fetchCalled = true;
      return { ok: true, json: async () => ({ version: 'dev-999' }) };
    },
    isOnline: false,
    isSecureSwOrigin: true
  });
  assert.equal(offRes.reloading, false);
  assert.equal(fetchCalled, false);

  const firstVisitSw = createFakeSwContainer({ hasRegistration: false });
  const firstVisitRes = await runStartupAutoUpdate({
    currentVersion: 'dev-100',
    swContainer: firstVisitSw.container,
    sessionStore,
    fetchFn: async () => ({ ok: true, json: async () => ({ version: 'dev-100' }) }),
    isOnline: true,
    isSecureSwOrigin: true
  });
  assert.equal(firstVisitRes.reloading, false);
  assert.equal(firstVisitSw.state.getRegistrationCalls, 1);
  assert.equal(firstVisitSw.state.registerCalls, 0, 'Pre-boot must not call register() on first visit when version is current');

  const timeoutRes = await runStartupAutoUpdate({
    currentVersion: 'dev-100',
    swContainer: createFakeSwContainer().container,
    sessionStore,
    fetchFn: (_url, opts) => new Promise((_resolve, reject) => {
      opts?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    }),
    timeoutMs: 40,
    isOnline: true,
    isSecureSwOrigin: true
  });
  assert.equal(timeoutRes.reloading, false);
  assert.equal(timeoutRes.remote, null);
});

test('canAttemptStartupAutoUpdate enforces cooldown across differing targets', () => {
  const s = createMemoryStorage();
  assert.equal(canAttemptStartupAutoUpdate(s, 'v1', 'v2', 1000, 60_000), true);
  markStartupAutoUpdateAttempt(s, 'v1', 'v2', 1000);
  assert.equal(canAttemptStartupAutoUpdate(s, 'v1', 'v2', 120_000, 60_000), false, 'same pair stays blocked in session');
  assert.equal(canAttemptStartupAutoUpdate(s, 'v1', 'v3', 30_000, 60_000), false, 'cooldown blocks rapid reload');
  assert.equal(canAttemptStartupAutoUpdate(s, 'v1', 'v3', 70_000, 60_000), true, 'new version allowed after cooldown');
});

test('build-pages.mjs SW exposes GET_VERSION while keeping install free of skipWaiting', async () => {
  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), 'utf8');
  assert.match(code, /event\.data\.type === 'GET_VERSION'/);
  assert.match(code, /event\.ports\[0\]\.postMessage\(\{ version: APP_VERSION, channel: CHANNEL \}\)/);
  const installBlock = code.match(/self\.addEventListener\('install'[\s\S]*?\}\);/);
  assert.ok(installBlock);
  assert.equal(installBlock[0].includes('skipWaiting'), false);
});

test('gaming-1 content hygiene, W01 hero portraits, and plaque adaptive font sizing', async () => {
  const cfgRaw = await fs.readFile(path.join(PROJECT_ROOT, 'books', 'herr-niemand-gaming-1', 'book.config.json'), 'utf8');
  assert.equal(cfgRaw.includes('powerrustung-panne'), false, 'typo powerrustung-panne must be gone');
  const cfg = JSON.parse(cfgRaw);

  const w1 = cfg.scenes.find((s) => s.id === '01-pilzkoenigreich-kart-stau');
  assert.ok(w1);
  assert.equal(w1.variantTag, 'Pilzkönigreich-Kart-Look');
  for (const heroId of ['niemand', 'thermos', 'lootbox', 'navibot']) {
    const t = w1.targets.find((x) => x.id === heroId);
    assert.ok(t?.avatar, `W01 hero ${heroId} must have avatar`);
    assert.ok(t?.variantNote, `W01 hero ${heroId} must have variantNote`);
    const p = path.join(PROJECT_ROOT, 'books', 'herr-niemand-gaming-1', t.avatar);
    const st = await fs.stat(p);
    const meta = await sharp(p).metadata();
    assert.equal(meta.width, 512, `${heroId} width must be 512`);
    assert.equal(meta.height, 512, `${heroId} height must be 512`);
    assert.ok(st.size < 350 * 1024, `${heroId} must be < 350 KB (got ${st.size})`);
  }

  const w2 = cfg.scenes.find((s) => s.id === '02-atom-oedland-bunker-buerokratie');
  assert.ok(w2.targets.find((t) => t.id === 'powerruestung-panne'));
  assert.equal(w2.targets.find((t) => t.id === 'fusionskern-dieb')?.requiresTargetId, 'powerruestung-panne');

  const w6 = cfg.scenes.find((s) => s.id === '06-wildwest-saloon-zugueberfall');
  for (const t of w6.targets) {
    assert.doesNotMatch(t.label, /\((?:Crossover|Bonus 1|Micro)\)/i, `Internal tag left in W06 label: ${t.label}`);
  }

  const plaqueCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-collectibles-3d.js'), 'utf8');
  assert.equal(plaqueCode.includes('.slice(0, 18)'), false, 'Hard 18-char plaque truncation must be replaced by adaptive sizing');
  assert.match(plaqueCode, /maxWidth = 236/);
});

test('all avatar/speaker PNGs stay <= 400 KB and stray --after/--scene dirs are removed', async () => {
  for (const d of ['--after', '--scene']) {
    await assert.rejects(() => fs.access(path.join(PROJECT_ROOT, d)), `${d} must not exist`);
  }
  const books = await discoverBooks(PROJECT_ROOT);
  const oversized = [];
  for (const b of books) {
    const bookDir = path.join(PROJECT_ROOT, 'books', b.id);
    const cfg = JSON.parse(await fs.readFile(path.join(bookDir, 'book.config.json'), 'utf8'));
    const rels = new Set();
    for (const ch of cfg.characters || []) if (ch.avatar) rels.add(ch.avatar);
    for (const sc of cfg.scenes || []) {
      for (const t of sc.targets || []) if (t.avatar) rels.add(t.avatar);
      for (const l of sc.storyIntro?.lines || []) if (l.avatar) rels.add(l.avatar);
    }
    for (const rel of rels) {
      if (!rel.toLowerCase().endsWith('.png')) continue;
      const st = await fs.stat(path.join(bookDir, rel));
      if (st.size > 400 * 1024) oversized.push(`${b.id}/${rel} (${Math.round(st.size / 1024)} KB)`);
    }
  }
  assert.deepEqual(oversized, [], `Oversized avatar/speaker PNGs remain: ${oversized.join(', ')}`);
});

test('hub3d dock follows clockwise order and enables station-to-station 3D hotspots', async () => {
  const html = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'index.html'), 'utf8');
  const dockMatch = html.match(/<nav[^>]*id="hub3d-dock"[\s\S]*?<\/nav>/);
  assert.ok(dockMatch, '#hub3d-dock missing in index.html');
  const stations = [...dockMatch[0].matchAll(/data-station="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(stations, ['hub', 'shelf', 'desk', 'bar', 'door', 'vitrine']);

  const code = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-3d.js'), 'utf8');
  assert.match(code, /function areHotspotsActive\(\)\s*\{\s*return mode === 'hub' \|\| \(mode === 'station' && activeStation !== 'chair'\);/);
  assert.match(code, /if \(mode === 'station' && sid === activeStation\)/);
  assert.match(code, /if \(\(mode === 'hub' \|\| mode === 'station'\) && st\.id !== activeStation\) goToStation\(st\.id\);/);

  const css = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '11-hub3d.css'), 'utf8');
  assert.match(css, /body\.hub3d-reader-open #hub3d-hotspots/);
});

