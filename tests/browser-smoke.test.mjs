import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { HUB3D_REQUIRED_OFFLINE_ASSETS } from '../src/web/room-tour.js';
import { server as studioServer } from '../src/server.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(PROJECT_ROOT, 'dist', 'pages');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.glb': 'model/gltf-binary',
  '.ico': 'image/x-icon'
};

async function findPlaywrightChromiumCandidates() {
  const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    const entries = await fs.readdir(cacheDir, { withFileTypes: true });
    const revDirs = entries
      .filter((e) => e.isDirectory() && e.name.startsWith('chromium-'))
      .map((e) => e.name)
      .sort()
      .reverse();
    const out = [];
    for (const dir of revDirs) {
      out.push(path.join(cacheDir, dir, 'chrome-linux64', 'chrome'));
      out.push(path.join(cacheDir, dir, 'chrome-linux', 'chrome'));
    }
    return out;
  } catch {
    return [];
  }
}

async function findChromeExecutable() {
  const playwrightCandidates = await findPlaywrightChromiumCandidates();
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    ...playwrightCandidates
  ].filter(Boolean);

  for (const c of candidates) {
    try {
      await fs.access(c);
      return c;
    } catch {
      // Try next candidate
    }
  }
  throw new Error('Kein Chrome/Chromium für Browser-Smoke-Test gefunden (setze ggf. CHROME_PATH).');
}

async function startStaticServer(rootDir) {
  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let rel = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '');
      if (!rel || rel.endsWith('/')) rel += 'index.html';
      const target = path.resolve(rootDir, rel);
      const relCheck = path.relative(rootDir, target);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const data = await fs.readFile(target);
      const ext = path.extname(target).toLowerCase();
      const contentType = MIME[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': String(data.length),
        'Cache-Control': 'no-cache'
      });
      res.end(data);
    } catch (err) {
      res.writeHead(err?.code === 'ENOENT' ? 404 : 500);
      res.end('Not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections?.();
        server.close(resolve);
      })
  };
}

async function collectHealth(page) {
  return page.evaluate(async () => {
    const visibleImgs = () => [...document.querySelectorAll('img')].filter((img) => {
      const style = window.getComputedStyle(img);
      const rect = img.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    });
    const imgs = visibleImgs();
    await Promise.all(
      imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          const timer = setTimeout(resolve, 3000);
          img.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
          img.addEventListener('error', () => { clearTimeout(timer); resolve(); }, { once: true });
        });
      })
    );
    const brokenImgs = imgs
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.getAttribute('src') || img.id || 'unknown');
    const overflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    return {
      brokenImgs,
      overflowX,
      visibleImgCount: imgs.length
    };
  });
}

test('Headless browser responsive, UX, migration, contrast, Hub3D boot/fallback, Studio & true-offline PWA smoke suite', { timeout: 360000 }, async (t) => {
  try {
    await fs.access(path.join(DIST_DIR, 'index.html'));
  } catch {
    throw new Error('dist/pages/index.html fehlt – bitte zuerst `npm run build` ausführen.');
  }

  const distStaticMeta = JSON.parse(await fs.readFile(path.join(DIST_DIR, 'static-mode.json'), 'utf8'));
  const distIsDev = distStaticMeta.channel === 'dev';
  const lsPrefix = distIsDev ? 'dev:' : '';

  const executablePath = await findChromeExecutable();
  const srv = await startStaticServer(DIST_DIR);
  let browser;
  let tempDevDir = '';
  let devSrv = null;

  try {
    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--enable-webgl',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader'
      ]
    });

    const attachErrorCollectors = (page) => {
      const consoleErrors = [];
      const pageErrors = [];
      const httpErrors = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(String(err)));
      page.on('response', (res) => {
        if (res.status() >= 400) httpErrors.push(`${res.status()} ${res.url()}`);
      });
      return { consoleErrors, pageErrors, httpErrors };
    };

    // 1) Seamless door-poster boot -> Live 3D door crossfade -> 360° Hub (Desktop 1280x720 & Mobile Portrait 390x844)
    for (const vp of [
      { name: 'Desktop 1280x720', width: 1280, height: 720, isMobile: false, hasTouch: false },
      { name: 'Mobile Portrait 390x844', width: 390, height: 844, isMobile: true, hasTouch: true }
    ]) {
      await t.test(`${vp.name}: seamless door-poster boot to 3D hub, zero bookshelf flash, zero errors, zero overflow`, async () => {
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        try {
          await page.setViewport(vp);
          const errs = attachErrorCollectors(page);
          const posterRequests = [];
          page.on('request', (req) => {
            if (req.url().includes('door-poster-')) posterRequests.push(req.url());
          });

          await page.evaluateOnNewDocument(() => {
            window.__shelfFlashedBeforeDoor = false;
            window.__doorSeen = false;
            const inspect = () => {
              const door = document.getElementById('room-door-screen');
              const cab = document.getElementById('bookshelf-cabinet');
              if (door && !door.classList.contains('hidden')) {
                window.__doorSeen = true;
                return;
              }
              if (cab && !window.__doorSeen) {
                const st = window.getComputedStyle(cab);
                const rect = cab.getBoundingClientRect();
                if (st.visibility !== 'hidden' && Number(st.opacity) > 0.01 && rect.height > 0) {
                  window.__shelfFlashedBeforeDoor = true;
                }
              }
            };
            const obs = new MutationObserver(inspect);
            obs.observe(document, { childList: true, subtree: true, attributes: true });
            document.addEventListener('DOMContentLoaded', inspect);
          });

          await page.goto(srv.baseUrl, { waitUntil: 'domcontentloaded' });
          await page.waitForSelector('#room-door-screen:not(.hidden)', { timeout: 8000 });

          if (vp.isMobile) {
            assert.equal(
              posterRequests.some((u) => u.includes('door-poster-desktop.webp')),
              false,
              `Mobile portrait must not eagerly load desktop door poster (${posterRequests.join(', ')})`
            );
            assert.equal(
              posterRequests.some((u) => u.includes('door-poster-mobile.webp')),
              true,
              'Mobile portrait should load mobile door poster when door boot is active'
            );
          }

          const bootCheck = await page.evaluate((requiredAssets) => {
            const media = window.__WIMMEL_MEDIA_VERSIONS__ || {};
            const doorEl = document.getElementById('room-door-screen');
            const loader = document.getElementById('room-door-loader');
            const fill = document.getElementById('room-door-progress-fill');
            return {
              flashed: Boolean(window.__shelfFlashedBeforeDoor),
              doorVisible: !doorEl?.classList.contains('hidden'),
              doorDisplay: doorEl ? window.getComputedStyle(doorEl).display : '',
              hasDoorLoader: Boolean(loader && fill),
              hasAllBootHashes: [...requiredAssets].every((rel) => /^[0-9a-f]{12}$/.test(media[rel] || '')),
              hasS2Hash: Boolean(media['./assets/room-hub/trophies-s2.glb']),
              hasBetaExit: Boolean(document.getElementById('btn-hub3d-exit')),
              hasPerfPill: Boolean(document.getElementById('hub3d-perf'))
            };
          }, HUB3D_REQUIRED_OFFLINE_ASSETS);

          assert.equal(bootCheck.doorVisible, true);
          assert.equal(bootCheck.doorDisplay, 'flex', 'html.room-door-boot must override .hidden with display: flex !important');
          assert.equal(bootCheck.hasDoorLoader, true, 'Missing #room-door-loader / #room-door-progress-fill on door boot');
          assert.equal(bootCheck.flashed, false, 'Bookshelf flashed before #room-door-screen');
          assert.equal(bootCheck.hasAllBootHashes, true, 'Missing synchronous bootMediaVersions hash for room-hub or trophies-s1.glb');
          assert.equal(bootCheck.hasBetaExit, false, 'Beta exit button must be removed');
          if (!distIsDev) {
            assert.equal(bootCheck.hasS2Hash, false, 'PROD must never expose trophies-s2.glb hash');
            assert.equal(bootCheck.hasPerfPill, false, 'PROD must never include #hub3d-perf');
          }

          // Wait for background 3D load + seamless crossfade onto live 3D door
          await page.waitForSelector('#hub3d-stage[data-hub3d-mode="door"]:not(.hidden)', { timeout: 45000 });
          await page.waitForSelector('#room-door-screen.hidden', { timeout: 30000 });

          // Enter 360° hub directly
          await page.click('#btn-hub3d-direct');
          await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]', { timeout: 8000 });
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

          const health = await collectHealth(page);
          assert.deepEqual(errs.pageErrors, [], `Page errors on ${vp.name}`);
          assert.deepEqual(errs.consoleErrors, [], `Console errors on ${vp.name}`);
          assert.deepEqual(errs.httpErrors, [], `HTTP errors on ${vp.name}`);
          assert.deepEqual(health.brokenImgs, [], `Broken images on ${vp.name}`);
          assert.ok(health.overflowX <= 1, `Horizontal overflow on ${vp.name}: ${health.overflowX}px`);
        } finally {
          await ctx.close();
        }
      });
    }

    // 2) Mobile Portrait 390x844: exact 343x570 reader frame, >=40px touch targets, lazy door poster on direct_shelf=1
    await t.test('Mobile Portrait 390x844: 343x570 book reader, >=40px touch targets, no eager door-poster on direct_shelf=1', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        const errs = attachErrorCollectors(page);
        const posterRequests = [];
        page.on('request', (req) => {
          if (req.url().includes('door-poster-')) posterRequests.push(req.url());
        });
        await page.evaluateOnNewDocument((pfx) => {
          localStorage.setItem(`${pfx}wimmelbuch_hub3d_enabled_v1`, '0');
          localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_room_sit_anim_v1`, '0');
        }, lsPrefix);
        await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-cabinet.is-ready .book-spine[data-book-id="herr-niemand-tutorial"]', { timeout: 8000 });

        assert.equal(
          posterRequests.some((u) => u.includes('door-poster-desktop.webp')),
          false,
          `direct_shelf=1 must not fetch door-poster-desktop.webp (${posterRequests.join(', ')})`
        );
        assert.equal(posterRequests.length, 0, `direct_shelf=1 must not fetch any door-poster (${posterRequests.join(', ')})`);

        // Open tutorial book -> clear pointer hover & wait for bookPullOut animation -> check cover frame size 343x570 (+/- 1px)
        await page.click('.book-spine[data-book-id="herr-niemand-tutorial"]');
        await page.mouse.move(1, 1);
        await page.waitForSelector('#book-reader-stage:not(.hidden) #btn-book-open-cover', { timeout: 5000 });
        await page.evaluate(async () => {
          const shell = document.querySelector('.book-reader-shell');
          if (shell && typeof shell.getAnimations === 'function') {
            await Promise.all(shell.getAnimations().map((a) => a.finished.catch(() => {})));
          }
        });
        const coverRect = await page.$eval('#btn-book-open-cover', (el) => ({
          width: el.offsetWidth,
          height: el.offsetHeight
        }));
        assert.ok(Math.abs(coverRect.width - 343) <= 1, `Expected cover width ~343px, got ${coverRect.width}`);
        assert.ok(Math.abs(coverRect.height - 570) <= 1, `Expected cover height ~570px, got ${coverRect.height}`);

        // Open cover -> Intro page -> check spread board 343x570 (+/- 1px) & >=40px touch targets
        await page.click('#btn-book-open-cover');
        await page.waitForSelector('#btn-book-start-resume', { timeout: 5000 });

        const metrics = await page.evaluate(() => {
          const board = document.querySelector('.book-spread-board')?.getBoundingClientRect();
          const startBtn = document.getElementById('btn-book-start-resume')?.getBoundingClientRect();
          const browseBtn = document.getElementById('btn-book-browse-worlds')?.getBoundingClientRect();
          const dots = [...document.querySelectorAll('.book-page-dot')].map((el) => {
            const r = el.getBoundingClientRect();
            return { w: r.width, h: r.height };
          });
          return {
            board: board ? { width: board.width, height: board.height } : null,
            startBtn: startBtn ? { width: startBtn.width, height: startBtn.height } : null,
            browseBtn: browseBtn ? { width: browseBtn.width, height: browseBtn.height } : null,
            dots
          };
        });

        assert.ok(metrics.board, 'spread board must exist');
        assert.ok(Math.abs(metrics.board.width - 343) <= 1, `Expected reader width ~343px, got ${metrics.board.width}`);
        assert.ok(Math.abs(metrics.board.height - 570) <= 1, `Expected reader height ~570px, got ${metrics.board.height}`);
        assert.ok(metrics.startBtn && metrics.startBtn.height >= 40 && metrics.startBtn.width >= 40, `start-resume touch target < 40px: ${JSON.stringify(metrics.startBtn)}`);
        assert.ok(metrics.browseBtn && metrics.browseBtn.height >= 40 && metrics.browseBtn.width >= 40, `browse-worlds touch target < 40px: ${JSON.stringify(metrics.browseBtn)}`);
        assert.ok(metrics.dots.length >= 3, 'expected at least 3 page dots');
        for (const d of metrics.dots) {
          assert.ok(d.w >= 40 && d.h >= 40, `book-page-dot touch target < 40px: ${JSON.stringify(d)}`);
        }

        assert.deepEqual(errs.pageErrors, []);
        assert.deepEqual(errs.consoleErrors, []);
        assert.deepEqual(errs.httpErrors, []);
      } finally {
        await ctx.close();
      }
    });

    // 3) Mobile Landscape 844x390: settings reachable, book spread CTAs visible, non-blocking info toast, Escape closes modals
    await t.test('Mobile Landscape 844x390: settings reachable, non-blocking info toasts over #btn-book-browse-worlds, Escape closes modals', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true });
        const errs = attachErrorCollectors(page);
        await page.evaluateOnNewDocument((pfx) => {
          localStorage.setItem(`${pfx}wimmelbuch_hub3d_enabled_v1`, '0');
          localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_room_sit_anim_v1`, '0');
        }, lsPrefix);
        await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-cabinet.is-ready .book-spine', { timeout: 8000 });

        await page.click('#btn-settings-menu');
        await page.waitForSelector('#settings-popover:not(.hidden)', { timeout: 5000 });

        const settingsCheck = await page.evaluate(() => {
          const pop = document.getElementById('settings-popover');
          const ver = document.getElementById('app-version-label');
          const fsBtn = document.getElementById('btn-toggle-fullscreen');
          pop.scrollTop = pop.scrollHeight;
          const popRect = pop.getBoundingClientRect();
          const verRect = ver.getBoundingClientRect();
          const fsSupported = Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled);
          return {
            verVisibleInsidePop: verRect.bottom <= popRect.bottom + 2 && verRect.bottom <= window.innerHeight + 2,
            hasFsBtn: Boolean(fsBtn),
            fsHidden: fsBtn ? fsBtn.classList.contains('hidden') : true,
            fsSupported
          };
        });
        assert.equal(settingsCheck.verVisibleInsidePop, true, 'Version label must be reachable inside settings popover on 844x390');
        assert.equal(settingsCheck.hasFsBtn, true);
        if (settingsCheck.fsSupported) {
          assert.equal(settingsCheck.fsHidden, false, 'Fullscreen toggle should be visible when supported');
        }

        await page.click('#btn-backup-open');
        await page.waitForSelector('#backup-modal:not(.hidden)', { timeout: 5000 });
        await page.keyboard.press('Escape');
        await page.waitForSelector('#backup-modal.hidden', { timeout: 5000 });

        await page.click('#btn-settings-menu');
        await page.waitForSelector('#settings-popover:not(.hidden)', { timeout: 5000 });
        await page.keyboard.press('Escape');
        await page.waitForSelector('#settings-popover.hidden', { timeout: 5000 });

        // Open first unlocked book -> Cover -> Intro spread
        await page.click('.book-spine[data-book-id="herr-niemand-tutorial"]');
        await page.waitForSelector('#book-reader-stage:not(.hidden)', { timeout: 5000 });
        await page.click('#btn-book-open-cover');
        await page.waitForSelector('#btn-book-browse-worlds', { timeout: 5000 });

        // Trigger a live info toast and verify elementFromPoint on #btn-book-browse-worlds hits the button, not the toast
        const hitCheck = await page.evaluate(() => {
          const container = document.getElementById('toast-container');
          const toast = document.createElement('div');
          toast.className = 'toast info';
          toast.textContent = 'Info-Toast darf Buttons im Querformat nicht blockieren';
          container.appendChild(toast);

          const btn1 = document.getElementById('btn-book-start-resume');
          const btn2 = document.getElementById('btn-book-browse-worlds');
          const r1 = btn1.getBoundingClientRect();
          const r2 = btn2.getBoundingClientRect();
          const toastRect = toast.getBoundingClientRect();
          const hitEl = document.elementFromPoint(r2.left + r2.width / 2, r2.top + r2.height / 2);
          const toastStyle = window.getComputedStyle(toast);
          return {
            btn1Ok: r1.top >= 0 && r1.bottom <= window.innerHeight + 1,
            btn2Ok: r2.top >= 0 && r2.bottom <= window.innerHeight + 1,
            toastTopHalf: toastRect.top < window.innerHeight / 2,
            toastPointerEvents: toastStyle.pointerEvents,
            hitMatchesBrowseBtn: Boolean(hitEl && (hitEl === btn2 || btn2.contains(hitEl))),
            hitId: hitEl?.id || hitEl?.className || ''
          };
        });
        assert.equal(hitCheck.btn1Ok, true, 'Primary book CTA must stay inside 844x390 viewport');
        assert.equal(hitCheck.btn2Ok, true, 'Browse worlds CTA must stay inside 844x390 viewport');
        assert.equal(hitCheck.toastTopHalf, true, 'Landscape toast must sit in top half');
        assert.equal(hitCheck.toastPointerEvents, 'none', 'Info toast must use pointer-events: none');
        assert.equal(hitCheck.hitMatchesBrowseBtn, true, `elementFromPoint on #btn-book-browse-worlds hit "${hitCheck.hitId}" instead`);

        await page.click('#btn-book-browse-worlds');
        await page.waitForSelector('#btn-book-play-scene', { timeout: 5000 });
        const sceneCtaOk = await page.evaluate(() => {
          const btn = document.getElementById('btn-book-play-scene')?.getBoundingClientRect();
          return Boolean(btn && btn.top >= 0 && btn.bottom <= window.innerHeight + 1);
        });
        assert.equal(sceneCtaOk, true, 'Scene open CTA must stay inside 844x390 viewport');

        const health = await collectHealth(page);
        assert.deepEqual(errs.pageErrors, []);
        assert.deepEqual(errs.consoleErrors, []);
        assert.deepEqual(errs.httpErrors, []);
        assert.deepEqual(health.brokenImgs, []);
        assert.ok(health.overflowX <= 1);
      } finally {
        await ctx.close();
      }
    });

    // 4) Boot 2-tap skip must NOT click through to underlying book
    await t.test('Boot 2-tap skip prevents click-through to book spine', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        await page.evaluateOnNewDocument((pfx) => {
          localStorage.setItem(`${pfx}wimmelbuch_hub3d_enabled_v1`, '0');
          localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_room_sit_anim_v1`, '0');
        }, lsPrefix);
        await page.goto(srv.baseUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#bookshelf-cabinet.is-booting .book-spine[data-book-id="herr-niemand-tutorial"]', { timeout: 8000 });

        const box = await page.$eval('.book-spine[data-book-id="herr-niemand-tutorial"]', (el) => {
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });

        await page.mouse.click(box.x, box.y);
        await page.waitForSelector('#boot-skip-hint:not(.hidden)', { timeout: 2000 });
        await page.mouse.click(box.x, box.y);
        await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 4000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const stateAfter = await page.evaluate(() => ({
          isReady: document.getElementById('bookshelf-cabinet')?.classList.contains('is-ready'),
          readerHidden: document.getElementById('book-reader-stage')?.classList.contains('hidden')
        }));
        assert.equal(stateAfter.isReady, true, 'Boot should have skipped cleanly');
        assert.equal(stateAfter.readerHidden, true, 'Boot skip must NOT click through to open book reader');
      } finally {
        await ctx.close();
      }
    });

    // 5) v2 -> v3 migration creates auto-backup, shows friendly notice, and restores cleanly
    await t.test('v2 to v3 migration creates WB1 auto-backup and restores via 1-click button', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 1280, height: 720 });
        await page.evaluateOnNewDocument((pfx) => {
          localStorage.setItem(`${pfx}wimmelbuch_hub3d_enabled_v1`, '0');
          localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_room_sit_anim_v1`, '0');
        }, lsPrefix);
        await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });

        await page.evaluate((pfx) => {
          localStorage.clear();
          localStorage.setItem(`${pfx}wimmelbuch_hub3d_enabled_v1`, '0');
          localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_trilogy_v2_migrated`, '1');
          localStorage.setItem(`${pfx}wimmelbuch-progress:herr-niemand`, JSON.stringify({ '01-flohmarkt': ['niemand', 'taube'] }));
        }, lsPrefix);
        await page.reload({ waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 6000 });

        const migState = await page.evaluate((pfx) => ({
          v3: localStorage.getItem(`${pfx}wimmelbuch_trilogy_v3_migrated`),
          autoCode: localStorage.getItem(`${pfx}wimmelbuch_pre_v3_auto_backup`) || '',
          clearedProgress: localStorage.getItem(`${pfx}wimmelbuch-progress:herr-niemand`),
          toastText: document.getElementById('toast-container')?.textContent || ''
        }), lsPrefix);
        assert.equal(migState.v3, '1');
        assert.equal(migState.autoCode.startsWith('WB1-'), true);
        assert.equal(migState.clearedProgress, null);
        assert.match(migState.toastText, /Neustart zur finalen Staffel 1/i);

        await page.click('#btn-settings-menu');
        await page.waitForSelector('#settings-popover:not(.hidden)');
        await page.click('#btn-backup-open');
        await page.waitForSelector('#backup-auto-section:not(.hidden)');
        await page.click('#btn-backup-restore-auto');
        await page.waitForSelector('#backup-modal.hidden');

        const restored = await page.evaluate((pfx) => localStorage.getItem(`${pfx}wimmelbuch-progress:herr-niemand`), lsPrefix);
        assert.equal(restored, JSON.stringify({ '01-flohmarkt': ['niemand', 'taube'] }));
      } finally {
        await ctx.close();
      }
    });

    // 6) Escape behavior: 1x Escape arms 2-tap skip in intro-comic (2nd closes); 1x Escape over Book Reader closes ONLY modal
    await t.test('Escape honors 2-tap skip in intro-comic and closes only topmost modal over open Book Reader', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 1280, height: 720 });
        const errs = attachErrorCollectors(page);
        await page.evaluateOnNewDocument((pfx) => {
          localStorage.setItem(`${pfx}wimmelbuch_hub3d_enabled_v1`, '0');
          localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_room_sit_anim_v1`, '0');
        }, lsPrefix);
        await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 8000 });

        await page.click('#btn-settings-menu');
        await page.waitForSelector('#settings-popover:not(.hidden)', { timeout: 5000 });
        await page.click('#btn-replay-intro');
        await page.waitForSelector('#intro-comic-overlay', { timeout: 5000 });

        await page.keyboard.press('Escape');
        await page.waitForSelector('#btn-intro-skip.is-armed', { timeout: 3000 });
        const afterFirstEsc = await page.evaluate(() => {
          const ov = document.getElementById('intro-comic-overlay');
          const skipBtn = document.getElementById('btn-intro-skip');
          return {
            stillOpen: Boolean(ov && !ov.classList.contains('is-closing')),
            armed: Boolean(skipBtn?.classList.contains('is-armed'))
          };
        });
        assert.equal(afterFirstEsc.stillOpen, true, '1st Escape must keep #intro-comic-overlay open');
        assert.equal(afterFirstEsc.armed, true, '1st Escape must arm 2-tap skip button');

        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.getElementById('intro-comic-overlay'), { timeout: 5000 });

        await page.click('.book-spine[data-book-id="herr-niemand-tutorial"]');
        await page.waitForSelector('#book-reader-stage:not(.hidden)', { timeout: 5000 });
        await page.evaluate(() => {
          document.getElementById('btn-backup-open')?.click();
        });
        await page.waitForSelector('#backup-modal:not(.hidden)', { timeout: 5000 });

        await page.keyboard.press('Escape');
        await page.waitForSelector('#backup-modal.hidden', { timeout: 5000 });
        const readerStillOpen = await page.evaluate(
          () => !document.getElementById('book-reader-stage')?.classList.contains('hidden')
        );
        assert.equal(readerStillOpen, true, '1st Escape must leave Book Reader open when closing topmost modal');

        await page.keyboard.press('Escape');
        await page.waitForSelector('#book-reader-stage.hidden', { timeout: 5000 });

        assert.deepEqual(errs.pageErrors, []);
        assert.deepEqual(errs.consoleErrors, []);
        assert.deepEqual(errs.httpErrors, []);
      } finally {
        await ctx.close();
      }
    });

    // 7) 3D-Hub End-to-End, 3D<->2D switch & automatic 2D fallbacks
    await t.test('3D-Hub E2E: intro skip, Escape stays in hub, 3D<->2D toggle, and automatic 2D fallbacks', async () => {
      // (a) Intro -> 2x Escape -> hub -> Escape keeps hub -> options toggle -> 2D -> toggle back to 3D
      {
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        try {
          await page.setViewport({ width: 1280, height: 720 });
          const errs = attachErrorCollectors(page);
          await page.goto(srv.baseUrl, { waitUntil: 'domcontentloaded' });
          await page.waitForSelector('#hub3d-stage[data-hub3d-mode="door"]:not(.hidden)', { timeout: 45000 });
          await page.waitForSelector('#room-door-screen.hidden', { timeout: 30000 });

          await page.click('#btn-hub3d-enter');
          await page.waitForSelector('#hub3d-stage[data-hub3d-mode="intro"]', { timeout: 8000 });
          await page.keyboard.press('Escape');
          await page.waitForSelector('#hub3d-skip-hint:not(.hidden)', { timeout: 3000 });
          await page.keyboard.press('Escape');
          await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]', { timeout: 8000 });

          // Escape in hub must NOT close 3D hub
          await page.keyboard.press('Escape');
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          const modeAfterEsc = await page.$eval('#hub3d-stage', (el) => el.dataset.hub3dMode);
          assert.equal(modeAfterEsc, 'hub', 'Escape in hub must keep 3D hub open');

          // Switch to bar (options) and toggle off to 2D shelf
          await page.click('.hub3d-dock-btn[data-station="bar"]');
          await page.waitForSelector('#hub3d-options-panel:not(.hidden) [data-opt-action="toggle-hub3d"]', { timeout: 10000 });
          await page.click('[data-opt-action="toggle-hub3d"]');
          await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 8000 });
          const offState = await page.evaluate((pfx) => ({
            pref: localStorage.getItem(`${pfx}wimmelbuch_hub3d_enabled_v1`),
            hubHidden: document.getElementById('hub3d-stage')?.classList.contains('hidden')
          }), lsPrefix);
          assert.equal(offState.pref, '0');
          assert.equal(offState.hubHidden, true);

          // Toggle back on to 3D from 2D settings popover
          await page.click('#btn-settings-menu');
          await page.waitForSelector('#settings-popover:not(.hidden) #btn-reset-progress', { timeout: 5000 });
          await page.click('#btn-reset-progress');
          await page.waitForSelector('#confirm-modal:not(.hidden)', { timeout: 5000 });
          const confirm2dText = await page.$eval('#confirm-modal-title', (el) => el.textContent || '');
          assert.match(confirm2dText, /zurücksetzen\?/i);
          await page.keyboard.press('Escape');
          await page.waitForSelector('#confirm-modal.hidden', { timeout: 5000 });

          await page.click('#btn-settings-menu');
          await page.waitForSelector('#settings-popover:not(.hidden) #btn-toggle-hub3d', { timeout: 5000 });
          await page.click('#btn-toggle-hub3d');
          await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]:not(.hidden)', { timeout: 45000 });
          const onPref = await page.evaluate((pfx) => localStorage.getItem(`${pfx}wimmelbuch_hub3d_enabled_v1`), lsPrefix);
          assert.equal(onPref, '1');

          // 3D options reset opens #confirm-modal with concrete book title and Escape cancels safely
          await page.click('.hub3d-dock-btn[data-station="bar"]');
          await page.waitForSelector('#hub3d-options-panel:not(.hidden) [data-opt-action="reset"]', { timeout: 10000 });
          await page.click('[data-opt-action="reset"]');
          await page.waitForSelector('#confirm-modal:not(.hidden)', { timeout: 5000 });
          const confirm3dText = await page.$eval('#confirm-modal-title', (el) => el.textContent || '');
          assert.match(confirm3dText, /Herr Niemand/i);
          await page.keyboard.press('Escape');
          await page.waitForSelector('#confirm-modal.hidden', { timeout: 5000 });

          // 600px viewport: 3D dock fits horizontally without overflow
          await page.setViewport({ width: 600, height: 800 });
          await page.waitForFunction(() => {
            const dock = document.getElementById('hub3d-dock');
            if (!dock || dock.classList.contains('hidden')) return false;
            const r = dock.getBoundingClientRect();
            return r.left >= -1 && r.right <= window.innerWidth + 1 && dock.scrollWidth <= dock.clientWidth + 2;
          }, { timeout: 5000 });
          await page.setViewport({ width: 1280, height: 720 });

          // Browser/Android back while Book Reader is open over 3D hub must return camera to 'shelf' (not stranded on 'chair')
          if (distIsDev) {
            await page.evaluate(() => {
              window.__HUB3D__?.goToStation('shelf', { immediate: true });
              window.__HUB3D__?.selectBookForTest('herr-niemand-tutorial');
            });
            await page.waitForSelector('#hub3d-book-card:not(.hidden) [data-book-card-open]', { timeout: 5000 });
            await page.click('#hub3d-book-card [data-book-card-open]');
            await page.waitForSelector('#book-reader-stage:not(.hidden)', { timeout: 20000 });
            await page.evaluate(() => window.history.back());
            await page.waitForSelector('#book-reader-stage.hidden', { timeout: 5000 });
            await page.waitForFunction(
              () => window.__HUB3D__?.getState?.()?.activeStation === 'shelf',
              { timeout: 20000 }
            );
          }

          assert.deepEqual(errs.pageErrors, []);
          assert.deepEqual(errs.consoleErrors, []);
          assert.deepEqual(errs.httpErrors, []);
        } finally {
          await ctx.close();
        }
      }

      // (b) prefers-reduced-motion: reduce -> automatic 2D fallback
      {
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        try {
          await page.setViewport({ width: 1280, height: 720 });
          await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
          const errs = attachErrorCollectors(page);
          await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
          await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 8000 });
          const hubHidden = await page.$eval('#hub3d-stage', (el) => el.classList.contains('hidden'));
          assert.equal(hubHidden, true, 'reduced-motion must fall back to 2D shelf');
          assert.deepEqual(errs.pageErrors, []);
          assert.deepEqual(errs.consoleErrors, []);
          assert.deepEqual(errs.httpErrors, []);
        } finally {
          await ctx.close();
        }
      }

      // (c) No WebGL -> automatic 2D fallback
      {
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        try {
          await page.setViewport({ width: 1280, height: 720 });
          const errs = attachErrorCollectors(page);
          await page.evaluateOnNewDocument(() => {
            const orig = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...args) {
              if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
              return orig.call(this, type, ...args);
            };
          });
          await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
          await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 8000 });
          const hubHidden = await page.$eval('#hub3d-stage', (el) => el.classList.contains('hidden'));
          assert.equal(hubHidden, true, 'no-WebGL must fall back to 2D shelf');
          assert.deepEqual(errs.pageErrors, []);
          assert.deepEqual(errs.httpErrors, []);
        } finally {
          await ctx.close();
        }
      }

      // (d) Offline without GLB cache -> automatic 2D fallback with info toast
      {
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        try {
          await page.setViewport({ width: 1280, height: 720 });
          const errs = attachErrorCollectors(page);
          await page.evaluateOnNewDocument(() => {
            Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
          });
          await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
          await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 8000 });
          await page.waitForFunction(
            () => /offline/i.test(document.getElementById('toast-container')?.textContent || ''),
            { timeout: 5000 }
          );
          const hubHidden = await page.$eval('#hub3d-stage', (el) => el.classList.contains('hidden'));
          assert.equal(hubHidden, true, 'offline uncached must fall back to 2D shelf');
          assert.deepEqual(errs.pageErrors, []);
        } finally {
          await ctx.close();
        }
      }

      // (e) Direct-to-hub boot shows atmospheric #hub3d-loading splash without door-poster request, then fades out into hub
      {
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        try {
          await page.setViewport({ width: 1280, height: 720 });
          const errs = attachErrorCollectors(page);
          const posterRequests = [];
          page.on('request', (req) => {
            if (req.url().includes('door-poster-')) posterRequests.push(req.url());
          });
          await page.evaluateOnNewDocument((pfx) => {
            localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          }, lsPrefix);
          await page.goto(srv.baseUrl, { waitUntil: 'domcontentloaded' });
          const splashInfo = await page.evaluate(() => ({
            hasCard: Boolean(document.querySelector('#hub3d-loading .hub3d-splash-card')),
            hasTrack: Boolean(document.querySelector('#hub3d-loading .hub3d-progress-track')),
            visibleInitially: Boolean(document.getElementById('hub3d-loading') && window.getComputedStyle(document.getElementById('hub3d-loading')).display !== 'none')
          }));
          assert.equal(splashInfo.hasCard, true, 'Direct boot must include .hub3d-splash-card');
          assert.equal(splashInfo.hasTrack, true, 'Direct boot must include .hub3d-progress-track');
          assert.equal(splashInfo.visibleInitially, true, 'Direct boot splash must be visible on first paint');

          await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]:not(.hidden)', { timeout: 45000 });
          await page.waitForSelector('#hub3d-loading.hidden', { timeout: 8000 });
          assert.equal(posterRequests.length, 0, `Direct 3D boot must not request door posters (${posterRequests.join(', ')})`);

          const health = await collectHealth(page);
          assert.deepEqual(errs.pageErrors, []);
          assert.deepEqual(errs.consoleErrors, []);
          assert.deepEqual(errs.httpErrors, []);
          assert.ok(health.overflowX <= 1, `Horizontal overflow on direct splash boot: ${health.overflowX}px`);
        } finally {
          await ctx.close();
        }
      }

      // (f) Delayed apartment-hub.glb (simulating slow CDN): syncState() runs before collectibles3d exists,
      // yet trophies-s1.glb (and dev s2 + summary counts) must still load once hub GLB resolves.
      {
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        const pendingTimers = [];
        try {
          await page.setViewport({ width: 1280, height: 720 });
          const errs = attachErrorCollectors(page);
          let trophiesS1Ok = false;
          page.on('response', (res) => {
            if (res.status() === 200 && res.url().includes('trophies-s1.glb')) {
              trophiesS1Ok = true;
            }
          });
          await page.setRequestInterception(true);
          page.on('request', (req) => {
            if (req.url().includes('apartment-hub.glb')) {
              const id = setTimeout(() => {
                if (!req.isInterceptResolutionHandled?.()) {
                  req.continue().catch(() => {});
                }
              }, 450);
              pendingTimers.push(id);
            } else if (!req.isInterceptResolutionHandled?.()) {
              req.continue().catch(() => {});
            }
          });
          await page.evaluateOnNewDocument((pfx) => {
            localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          }, lsPrefix);
          await page.goto(srv.baseUrl, { waitUntil: 'domcontentloaded' });
          await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]:not(.hidden)', { timeout: 45000 });
          const mediaCacheName = distIsDev ? 'wimmelbuch-media-dev-v2' : 'wimmelbuch-media-v2';
          const deadline = Date.now() + 15000;
          let cacheHasS1 = false;
          while (!trophiesS1Ok && !cacheHasS1 && Date.now() < deadline) {
            cacheHasS1 = await page.evaluate(async (name) => {
              if (!('caches' in window)) return false;
              const c = await caches.open(name);
              const keys = await c.keys();
              return keys.some((k) => k.url.includes('/assets/room-hub/trophies-s1.glb'));
            }, mediaCacheName);
            if (!trophiesS1Ok && !cacheHasS1) {
              await new Promise((r) => setTimeout(r, 150));
            }
          }
          assert.equal(
            trophiesS1Ok || cacheHasS1,
            true,
            'trophies-s1.glb must load (HTTP 200 or MEDIA_CACHE v2 entry) even when apartment-hub.glb is delayed'
          );

          if (distIsDev) {
            await page.waitForFunction(() => {
              const v = window.__HUB3D__?.getVitrineSummary?.();
              return Boolean(v && v.s1Loaded && v.s2Loaded && v.trophyCount >= 12 && v.tierCounts?.[0] >= 4 && v.tierCounts?.[1] >= 8);
            }, { timeout: 15000 });
          }

          assert.deepEqual(errs.pageErrors, []);
          assert.deepEqual(errs.consoleErrors, []);
          assert.deepEqual(errs.httpErrors, []);
        } finally {
          for (const id of pendingTimers) clearTimeout(id);
          await ctx.close();
        }
      }
    });

    // 8) True-Offline (MEDIA_CACHE v2): deletes v1 cache, caches room-hub + trophies-s1 + 8/8 tiles, boots 3D & 2D offline with server stopped, never caches version.json
    await t.test('True-Offline MEDIA_CACHE v2: deletes v1 cache, runs 3D-Hub & 8/8 tiles offline with server stopped, shows thumb + toast for unvisited, never caches version.json', async () => {
      const offlineSrv = await startStaticServer(DIST_DIR);
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      let offlineSrvClosed = false;
      try {
        await page.setViewport({ width: 1280, height: 720 });
        const staleV1Name = distIsDev ? 'wimmelbuch-media-dev-v1' : 'wimmelbuch-media-v1';
        const v2MediaName = distIsDev ? 'wimmelbuch-media-dev-v2' : 'wimmelbuch-media-v2';

        // Step A: Visit static-mode.json first (same origin, before SW registration) to seed a stale v1 cache
        await page.goto(`${offlineSrv.baseUrl}/static-mode.json`, { waitUntil: 'networkidle0' });
        await page.evaluate(async (staleName, pfx) => {
          const c = await caches.open(staleName);
          await c.put('./stale-tile.webp', new Response('old'));
          localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_room_sit_anim_v1`, '0');
          localStorage.setItem(`${pfx}wimmelbuch_trilogy_v3_migrated`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_intro_seen`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_tutorial_coach_done`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_unlocked_books`, JSON.stringify(['herr-niemand-tutorial', 'herr-niemand']));
          localStorage.setItem(
            `${pfx}wimmelbuch-seen-intros-v1`,
            JSON.stringify(['herr-niemand:01-flohmarkt', 'herr-niemand:02-bahnhof-delay'])
          );
        }, staleV1Name, lsPrefix);

        // Step B: Navigate to app -> SW installs & activates -> deletes stale v1 cache
        await page.goto(offlineSrv.baseUrl, { waitUntil: 'domcontentloaded' });
        await page.evaluate(async () => {
          const reg = await navigator.serviceWorker.ready;
          if (!reg.active) throw new Error('SW not active');
        });
        const cachesAfterActivate = await page.evaluate(() => caches.keys());
        assert.equal(cachesAfterActivate.includes(staleV1Name), false, `Stale ${staleV1Name} cache must be deleted on SW activate`);

        // Verify versioned trophy thumbnail is precached directly in SHELL_CACHE (zero cache-miss on install)
        const trophyShellHit = await page.evaluate(async () => {
          const names = await caches.keys();
          const shellName = names.find((n) => n.startsWith('wimmelbuch-pwa-'));
          if (!shellName) return false;
          const shell = await caches.open(shellName);
          const keys = await shell.keys();
          return keys.some((k) => /\/assets\/trophies\/s1\/mecha-taube\.webp\?v=[0-9a-f]{12}/.test(k.url));
        });
        assert.equal(trophyShellHit, true, 'Versioned trophy thumbnail must be precached inside SHELL_CACHE');

        // Step C: Reload once online so SW controls the page -> 3D Hub caches room-hub + trophies-s1.glb in MEDIA_CACHE v2
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]:not(.hidden)', { timeout: 45000 });
        await page.waitForFunction(
          async (cacheName, requiredAssets) => {
            const c = await caches.open(cacheName);
            const keys = await c.keys();
            const urls = keys.map((k) => k.url);
            const needed = [...requiredAssets];
            return needed.every((rel) => {
              const name = rel.split('/').pop();
              return urls.some((u) => u.includes(`/assets/room-hub/${name}`) && /\?v=[0-9a-f]{12}/.test(u));
            });
          },
          { timeout: 15000 },
          v2MediaName,
          HUB3D_REQUIRED_OFFLINE_ASSETS
        );

        // Switch to 2D -> open Band 1 Welt 1 (01-flohmarkt) and wait for 8/8 versioned tiles in MEDIA_CACHE v2
        await page.click('.hub3d-dock-btn[data-station="bar"]');
        await page.waitForSelector('#hub3d-options-panel:not(.hidden) [data-opt-action="toggle-hub3d"]', { timeout: 10000 });
        await page.click('[data-opt-action="toggle-hub3d"]');
        await page.waitForSelector('#bookshelf-cabinet.is-ready .book-spine[data-book-id="herr-niemand"]', { timeout: 8000 });
        await page.click('.book-spine[data-book-id="herr-niemand"]');
        await page.waitForSelector('#book-reader-stage:not(.hidden) #btn-book-open-cover', { timeout: 5000 });
        await page.click('#btn-book-open-cover');
        await page.waitForSelector('#btn-book-start-resume', { timeout: 5000 });
        await page.click('#btn-book-start-resume');
        await page.waitForSelector('#view-search.active #scene-title', { timeout: 8000 });
        await page.waitForFunction(
          async (cacheName) => {
            const c = await caches.open(cacheName);
            const keys = await c.keys();
            const tiles = keys.filter((k) => k.url.includes('/01-flohmarkt/tiles/') && /\?v=[0-9a-f]{12}/.test(k.url));
            return tiles.length === 8;
          },
          { timeout: 12000 },
          v2MediaName
        );

        // Verify version.json is never stored in any cache
        const versionJsonCached = await page.evaluate(async () => {
          const names = await caches.keys();
          for (const n of names) {
            const c = await caches.open(n);
            const keys = await c.keys();
            if (keys.some((k) => k.url.includes('version.json'))) return n;
          }
          return '';
        });
        assert.equal(versionJsonCached, '', `version.json must never be cached (found in ${versionJsonCached})`);

        // Step D: TRUE OFFLINE — shut down HTTP server completely AND enable offline mode!
        await page.evaluate((pfx) => localStorage.setItem(`${pfx}wimmelbuch_hub3d_enabled_v1`, '1'), lsPrefix);
        await offlineSrv.close();
        offlineSrvClosed = true;
        await page.setOfflineMode(true);

        const offlineTileOk = [];
        const offlineThumbOk = [];
        let onAllTilesReady = null;
        page.on('response', (res) => {
          if (res.status() === 200 && res.url().includes('/01-flohmarkt/tiles/') && /\?v=[0-9a-f]{12}/.test(res.url())) {
            offlineTileOk.push(res.url());
            if (offlineTileOk.length >= 8 && onAllTilesReady) onAllTilesReady();
          }
          if (res.status() === 200 && res.url().includes('/02-bahnhof-delay/thumb.webp')) {
            offlineThumbOk.push(res.url());
          }
        });
        const waitForOfflineTiles = (timeoutMs = 8000) => {
          if (offlineTileOk.length >= 8) return Promise.resolve();
          return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              onAllTilesReady = null;
              reject(new Error(`Timed out waiting for 8 offline tiles (got ${offlineTileOk.length})`));
            }, timeoutMs);
            onAllTilesReady = () => {
              clearTimeout(timer);
              onAllTilesReady = null;
              resolve();
            };
          });
        };

        // 1) Reload app completely offline -> 3D-Wohnzimmer-Hub boots 100% offline!
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]:not(.hidden)', { timeout: 45000 });
        const toastAfter3d = await page.evaluate(() => document.getElementById('toast-container')?.textContent || '');
        assert.equal(toastAfter3d.toLowerCase().includes('offline'), false, `Cached 3D hub must not show offline fallback toast: ${toastAfter3d}`);

        // 2) Switch to 2D offline -> open visited world 01-flohmarkt -> 8/8 versioned tiles load from MEDIA_CACHE v2!
        await page.click('.hub3d-dock-btn[data-station="bar"]');
        await page.waitForSelector('#hub3d-options-panel:not(.hidden) [data-opt-action="toggle-hub3d"]', { timeout: 10000 });
        await page.click('[data-opt-action="toggle-hub3d"]');
        await page.waitForSelector('#bookshelf-cabinet.is-ready .book-spine[data-book-id="herr-niemand"]', { timeout: 8000 });
        await page.click('.book-spine[data-book-id="herr-niemand"]');
        await page.waitForSelector('#book-reader-stage:not(.hidden) #btn-book-open-cover', { timeout: 5000 });
        await page.click('#btn-book-open-cover');
        await page.waitForSelector('#btn-book-start-resume', { timeout: 5000 });
        await page.click('#btn-book-start-resume');
        await page.waitForFunction(
          () => document.getElementById('scene-title')?.textContent?.includes('Flohmarkt'),
          { timeout: 8000 }
        );
        await waitForOfflineTiles(8000);
        assert.equal(offlineTileOk.length, 8, `Expected 8/8 tiles loaded offline for visited world, got ${offlineTileOk.length}`);
        const toastAfterVisited = await page.evaluate(() => document.getElementById('toast-container')?.textContent || '');
        assert.equal(toastAfterVisited.includes('offline'), false, `Visited cached world must not trigger offline error toast: ${toastAfterVisited}`);

        // Switch to unvisited world 02-bahnhof-delay offline -> thumb.webp serves 200 from SHELL_CACHE + offline toast!
        await page.click('#btn-next-scene');
        await page.waitForFunction(
          () => (document.getElementById('toast-container')?.textContent || '').includes('offline'),
          { timeout: 8000 }
        );
        assert.ok(offlineThumbOk.length >= 1, 'Unvisited scene must still serve precached thumb.webp offline');
      } finally {
        await page.setOfflineMode(false).catch(() => {});
        await ctx.close();
        if (!offlineSrvClosed) await offlineSrv.close();
      }
    });

    // 9) --channel dev: Staffel-2 WCAG contrast (>= 4.5:1 on .target-name & .story-toggle-btn) & 0 broken images across first & latest world
    await t.test('DEV channel: Staffel-2 WCAG contrast >= 4.5:1 on .target-name & .story-toggle-btn and 0 broken images (first & latest world)', async () => {
      const gamingCfg = JSON.parse(
        await fs.readFile(path.join(PROJECT_ROOT, 'books', 'herr-niemand-gaming-1', 'book.config.json'), 'utf8')
      );
      const firstWorld = gamingCfg.scenes?.[0];
      const lastWorld = gamingCfg.scenes?.at(-1);
      assert.ok(firstWorld && lastWorld && gamingCfg.scenes.length >= 2, 'Expected >= 2 scenes in herr-niemand-gaming-1');
      const seenIntroIds = [
        `herr-niemand-gaming-1:${firstWorld.id}`,
        `herr-niemand-gaming-1:${lastWorld.id}`
      ];

      let devBaseUrl = srv.baseUrl;
      if (!distIsDev) {
        tempDevDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-smoke-dev-'));
        await execFileAsync(
          process.execPath,
          [path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), '--channel', 'dev', '--out', tempDevDir],
          { cwd: PROJECT_ROOT }
        );
        devSrv = await startStaticServer(tempDevDir);
        devBaseUrl = devSrv.baseUrl;
      }

      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 1280, height: 720 });
        const errs = attachErrorCollectors(page);
        await page.evaluateOnNewDocument((introIds) => {
          // Pre-seed an unprefixed PROD sentinel key to prove DEV never touches PROD storage
          localStorage.setItem('wimmelbuch-progress:prod-sentinel', '{"keep":"yes"}');
          localStorage.setItem('dev:wimmelbuch_hub3d_enabled_v1', '0');
          localStorage.setItem('dev:wimmelbuch_room_direct_shelf_v1', '1');
          localStorage.setItem('dev:wimmelbuch_room_sit_anim_v1', '0');
          localStorage.setItem('dev:wimmelbuch_trilogy_v3_migrated', '1');
          localStorage.setItem('dev:wimmelbuch_intro_seen', '1');
          localStorage.setItem('dev:wimmelbuch_tutorial_coach_done', '1');
          localStorage.setItem('dev:wimmelbuch-seen-intros-v1', JSON.stringify(introIds));
        }, seenIntroIds);

        await page.goto(`${devBaseUrl}/?unlockAll=1`, { waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-cabinet.is-ready .book-spine[data-book-id="herr-niemand-gaming-1"]', { timeout: 8000 });
        const devIsolation = await page.evaluate(() => ({
          prodSentinel: localStorage.getItem('wimmelbuch-progress:prod-sentinel'),
          devSnap: localStorage.getItem('dev:wimmelbuch_seen_snapshot_v1'),
          prodSnap: localStorage.getItem('wimmelbuch_seen_snapshot_v1')
        }));
        assert.equal(devIsolation.prodSentinel, '{"keep":"yes"}', 'DEV must never modify PROD localStorage keys');
        assert.ok(devIsolation.devSnap, 'DEV must persist snapshot under dev: prefix');
        assert.equal(devIsolation.prodSnap, null, 'DEV must never write unprefixed snapshot key');

        const measureContrastAndHealth = async (worldLabel, expectedTitle) => {
          await page.waitForSelector('#view-search.active .target-name', { timeout: 8000 });
          await page.waitForFunction(
            (t) => (document.getElementById('scene-title')?.textContent || '').includes(t),
            { timeout: 8000 },
            expectedTitle
          );
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

          const contrast = await page.evaluate(() => {
            const canvas = document.createElement('canvas');
            canvas.width = 1;
            canvas.height = 1;
            const ctx2d = canvas.getContext('2d', { willReadFrequently: true });
            const parseColor = (str) => {
              const raw = String(str || '').trim();
              if (!raw || raw === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
              ctx2d.clearRect(0, 0, 1, 1);
              ctx2d.fillStyle = raw;
              ctx2d.fillRect(0, 0, 1, 1);
              const d = ctx2d.getImageData(0, 0, 1, 1).data;
              return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
            };
            const blend = (fg, bg) => {
              const a = fg.a;
              return {
                r: fg.r * a + bg.r * (1 - a),
                g: fg.g * a + bg.g * (1 - a),
                b: fg.b * a + bg.b * (1 - a),
                a: 1
              };
            };
            const effectiveBg = (el) => {
              const layers = [];
              let cur = el;
              while (cur && cur.nodeType === 1) {
                const bg = parseColor(window.getComputedStyle(cur).backgroundColor);
                if (bg && bg.a > 0) layers.push(bg);
                cur = cur.parentElement;
              }
              let acc = { r: 255, g: 255, b: 255, a: 1 };
              for (let i = layers.length - 1; i >= 0; i--) acc = blend(layers[i], acc);
              return acc;
            };
            const relLum = ({ r, g, b }) => {
              const lin = [r, g, b].map((c) => {
                const s = c / 255;
                return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
              });
              return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
            };
            const ratio = (el) => {
              if (!el) return 0;
              const fgRaw = parseColor(window.getComputedStyle(el).color);
              const bg = effectiveBg(el);
              const fg = fgRaw && fgRaw.a < 1 ? blend(fgRaw, bg) : fgRaw;
              if (!fg) return 0;
              const l1 = Math.max(relLum(fg), relLum(bg));
              const l2 = Math.min(relLum(fg), relLum(bg));
              return Number(((l1 + 0.05) / (l2 + 0.05)).toFixed(2));
            };
            const targetNameEl = document.querySelector('.target-name');
            const storyBtnEl = document.getElementById('btn-toggle-story');
            return {
              sceneTitle: document.getElementById('scene-title')?.textContent || '',
              targetNameRatio: ratio(targetNameEl),
              storyToggleRatio: ratio(storyBtnEl),
              paperVar: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim()
            };
          });

          assert.ok(
            contrast.targetNameRatio >= 4.5,
            `Season 2 (${worldLabel}: ${contrast.sceneTitle}) .target-name contrast must be >= 4.5:1, got ${contrast.targetNameRatio}:1`
          );
          assert.ok(
            contrast.storyToggleRatio >= 4.5,
            `Season 2 (${worldLabel}: ${contrast.sceneTitle}) .story-toggle-btn contrast must be >= 4.5:1, got ${contrast.storyToggleRatio}:1`
          );

          const health = await collectHealth(page);
          assert.deepEqual(health.brokenImgs, [], `Broken images in Season 2 ${worldLabel}: ${health.brokenImgs.join(', ')}`);
          return contrast;
        };

        // Open herr-niemand-gaming-1 -> World 1
        await page.click('.book-spine[data-book-id="herr-niemand-gaming-1"]');
        await page.waitForSelector('#book-reader-stage:not(.hidden) #btn-book-open-cover', { timeout: 5000 });
        await page.click('#btn-book-open-cover');
        await page.waitForSelector('#btn-book-start-resume', { timeout: 5000 });
        await page.click('#btn-book-start-resume');
        const w1 = await measureContrastAndHealth('Welt 1', firstWorld.title);
        assert.ok(
          w1.sceneTitle.includes(firstWorld.title),
          `Expected first world title "${firstWorld.title}", got "${w1.sceneTitle}"`
        );

        // Return to reader -> select latest world (last dot) -> open latest world
        await page.click('#btn-back-overview');
        await page.waitForSelector('#book-reader-stage:not(.hidden) .book-page-dot', { timeout: 5000 });
        await page.evaluate(() => {
          const dots = [...document.querySelectorAll('#book-page-strip .book-page-dot')];
          dots.at(-1)?.click();
        });
        await page.waitForSelector('#btn-book-play-scene', { timeout: 5000 });
        await page.click('#btn-book-play-scene');
        const wLast = await measureContrastAndHealth(`Welt ${gamingCfg.scenes.length}`, lastWorld.title);
        assert.ok(
          wLast.sceneTitle.includes(lastWorld.title),
          `Expected latest world title "${lastWorld.title}", got "${wLast.sceneTitle}"`
        );

        assert.deepEqual(errs.pageErrors, []);
        assert.deepEqual(errs.consoleErrors, []);
        assert.deepEqual(errs.httpErrors, []);
      } finally {
        await ctx.close();
      }
    });

    // 10) Studio-Server (src/server.mjs): HTTP 200 on /, /styles.css, all @import partials, all CSS url(...) assets & /icons/icon-192.png (0 x 404)
    await t.test('Studio server serves /, /styles.css, all @import partials, all CSS url(...) assets, and /icons/icon-192.png with HTTP 200', async () => {
      await new Promise((resolve) => studioServer.listen(0, '127.0.0.1', resolve));
      try {
        const { port } = studioServer.address();
        const base = `http://127.0.0.1:${port}`;

        const rootRes = await fetch(`${base}/`);
        assert.equal(rootRes.status, 200);

        const iconRes = await fetch(`${base}/icons/icon-192.png`);
        assert.equal(iconRes.status, 200);

        const stylesRes = await fetch(`${base}/styles.css`);
        assert.equal(stylesRes.status, 200);
        const stylesCss = await stylesRes.text();

        const importMatches = [...stylesCss.matchAll(/@import\s+['"](\.\/[^'"]+\.css)['"]\s*;/g)];
        assert.ok(importMatches.length >= 8, `Expected CSS @import partials, got ${importMatches.length}`);

        const checkedAssets = new Set();
        for (const m of importMatches) {
          const partialUrl = new URL(m[1], `${base}/styles.css`);
          const pRes = await fetch(partialUrl);
          assert.equal(pRes.status, 200, `Partial ${partialUrl.pathname} returned ${pRes.status}`);
          const pCss = await pRes.text();

          for (const u of pCss.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)) {
            const raw = u[2].trim();
            if (/^(?:data:|https?:|#)/i.test(raw)) continue;
            const resolved = new URL(raw, partialUrl);
            if (checkedAssets.has(resolved.href)) continue;
            checkedAssets.add(resolved.href);
            const aRes = await fetch(resolved);
            assert.equal(aRes.status, 200, `CSS asset ${resolved.pathname} (from ${partialUrl.pathname}) returned ${aRes.status}`);
          }
        }
        assert.ok(checkedAssets.size >= 4, `Expected >= 4 resolved CSS url(...) assets, got ${checkedAssets.size}`);
      } finally {
        studioServer.closeAllConnections?.();
        await new Promise((resolve) => studioServer.close(resolve));
      }
    });
  } finally {
    if (browser) await browser.close();
    if (devSrv) await devSrv.close();
    if (tempDevDir) await fs.rm(tempDevDir, { recursive: true, force: true }).catch(() => {});
    await srv.close();
  }
});
