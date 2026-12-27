import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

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
  '.mp4': 'video/mp4',
  '.glb': 'model/gltf-binary',
  '.ico': 'image/x-icon'
};

async function findChromeExecutable() {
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
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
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
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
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
    close: () => new Promise((resolve) => server.close(resolve))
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

test('Headless browser responsive, UX, migration & offline PWA smoke suite on dist/pages', { timeout: 90000 }, async (t) => {
  try {
    await fs.access(path.join(DIST_DIR, 'index.html'));
  } catch {
    throw new Error('dist/pages/index.html fehlt – bitte zuerst `npm run build` ausführen.');
  }

  const executablePath = await findChromeExecutable();
  const srv = await startStaticServer(DIST_DIR);
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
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

    // 1) Startup flash check + Desktop (1280x720) & Mobile Portrait (390x844) health
    for (const vp of [
      { name: 'Desktop 1280x720', width: 1280, height: 720, isMobile: false, hasTouch: false },
      { name: 'Mobile Portrait 390x844', width: 390, height: 844, isMobile: true, hasTouch: true }
    ]) {
      await t.test(`${vp.name}: zero startup bookshelf flash, zero errors, zero overflow`, async () => {
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        try {
          await page.setViewport(vp);
          const errs = attachErrorCollectors(page);

          // Record whether #bookshelf-cabinet was EVER visible before #room-door-screen became visible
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

          await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
          await page.waitForSelector('#room-door-screen:not(.hidden)', { timeout: 8000 });

          const flashCheck = await page.evaluate(() => ({
            flashed: Boolean(window.__shelfFlashedBeforeDoor),
            doorVisible: !document.getElementById('room-door-screen')?.classList.contains('hidden')
          }));
          assert.equal(flashCheck.doorVisible, true);
          assert.equal(flashCheck.flashed, false, 'Bookshelf flashed before #room-door-screen');

          // Click "Direkt ins Regal" and verify bookshelf renders cleanly
          await page.click('#btn-room-enter-direct');
          await page.waitForSelector('#bookshelf-tiers .book-spine', { timeout: 8000 });
          await new Promise((r) => setTimeout(r, 200));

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

    // 2) Mobile Landscape 844x390: settings popover scrollability, book spread CTAs, Escape & fullscreen toggle
    await t.test('Mobile Landscape 844x390: settings reachable, book spread CTAs visible, Escape closes modals', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true });
        const errs = attachErrorCollectors(page);
        await page.evaluateOnNewDocument(() => {
          localStorage.setItem('wimmelbuch_room_direct_shelf_v1', '1');
          localStorage.setItem('wimmelbuch_room_sit_anim_v1', '0');
        });
        await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-tiers .book-spine', { timeout: 8000 });
        await new Promise((r) => setTimeout(r, 1700));

        // Open Settings popover and verify fullscreen toggle + version label reachable via scroll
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
            popBottom: popRect.bottom,
            verBottom: verRect.bottom,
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

        // Open Backup modal from Settings, then press Escape to close Backup modal
        await page.click('#btn-backup-open');
        await page.waitForSelector('#backup-modal:not(.hidden)', { timeout: 5000 });
        await page.keyboard.press('Escape');
        await page.waitForSelector('#backup-modal.hidden', { timeout: 5000 });

        // Re-open Settings and verify Escape closes Settings popover
        await page.click('#btn-settings-menu');
        await page.waitForSelector('#settings-popover:not(.hidden)', { timeout: 5000 });
        await page.keyboard.press('Escape');
        await page.waitForSelector('#settings-popover.hidden', { timeout: 5000 });

        // Open first unlocked book (Akte 00) -> Cover -> Intro spread -> Scene spread
        await page.click('.book-spine[data-book-id="herr-niemand-tutorial"]');
        await page.waitForSelector('#book-reader-stage:not(.hidden)', { timeout: 5000 });
        await page.click('#btn-book-open-cover');
        await page.waitForSelector('#btn-book-start-resume', { timeout: 5000 });

        const introCtaCheck = await page.evaluate(() => {
          const btn1 = document.getElementById('btn-book-start-resume')?.getBoundingClientRect();
          const btn2 = document.getElementById('btn-book-browse-worlds')?.getBoundingClientRect();
          return {
            btn1Ok: Boolean(btn1 && btn1.top >= 0 && btn1.bottom <= window.innerHeight + 1),
            btn2Ok: Boolean(btn2 && btn2.top >= 0 && btn2.bottom <= window.innerHeight + 1)
          };
        });
        assert.equal(introCtaCheck.btn1Ok, true, 'Primary book CTA must stay inside 844x390 viewport');
        assert.equal(introCtaCheck.btn2Ok, true, 'Browse worlds CTA must stay inside 844x390 viewport');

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

    // 3) Boot 2-tap skip must NOT click through to underlying book
    await t.test('Boot 2-tap skip prevents click-through to book spine', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        await page.evaluateOnNewDocument(() => {
          localStorage.setItem('wimmelbuch_room_direct_shelf_v1', '1');
          localStorage.setItem('wimmelbuch_room_sit_anim_v1', '0');
        });
        await page.goto(srv.baseUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#bookshelf-cabinet.is-booting .book-spine[data-book-id="herr-niemand-tutorial"]', { timeout: 8000 });

        const box = await page.$eval('.book-spine[data-book-id="herr-niemand-tutorial"]', (el) => {
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });

        // Two rapid taps directly on the tutorial book spine while boot is running
        await page.mouse.click(box.x, box.y);
        await new Promise((r) => setTimeout(r, 80));
        await page.mouse.click(box.x, box.y);
        await new Promise((r) => setTimeout(r, 250));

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

    // 4) v2 -> v3 migration creates auto-backup, shows friendly notice, and restores cleanly
    await t.test('v2 to v3 migration creates WB1 auto-backup and restores via 1-click button', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 1280, height: 720 });
        await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });

        await page.evaluate(() => {
          localStorage.clear();
          localStorage.setItem('wimmelbuch_room_direct_shelf_v1', '1');
          localStorage.setItem('wimmelbuch_trilogy_v2_migrated', '1');
          localStorage.setItem('wimmelbuch-progress:herr-niemand', JSON.stringify({ '01-flohmarkt': ['niemand', 'taube'] }));
        });
        await page.reload({ waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 6000 });

        const migState = await page.evaluate(() => ({
          v3: localStorage.getItem('wimmelbuch_trilogy_v3_migrated'),
          autoCode: localStorage.getItem('wimmelbuch_pre_v3_auto_backup') || '',
          clearedProgress: localStorage.getItem('wimmelbuch-progress:herr-niemand'),
          toastText: document.getElementById('toast-container')?.textContent || ''
        }));
        assert.equal(migState.v3, '1');
        assert.equal(migState.autoCode.startsWith('WB1-'), true);
        assert.equal(migState.clearedProgress, null);
        assert.match(migState.toastText, /Neustart zur finalen Staffel 1/i);

        // Open backup modal and restore automatically saved v2 backup
        await page.click('#btn-settings-menu');
        await page.waitForSelector('#settings-popover:not(.hidden)');
        await page.click('#btn-backup-open');
        await page.waitForSelector('#backup-auto-section:not(.hidden)');
        await page.click('#btn-backup-restore-auto');
        await page.waitForSelector('#backup-modal.hidden');

        const restored = await page.evaluate(() => localStorage.getItem('wimmelbuch-progress:herr-niemand'));
        assert.equal(restored, JSON.stringify({ '01-flohmarkt': ['niemand', 'taube'] }));
      } finally {
        await ctx.close();
      }
    });

    // 5) Escape behavior: 1x Escape arms 2-tap skip in intro-comic (2nd closes); 1x Escape over Book Reader closes ONLY modal
    await t.test('Escape honors 2-tap skip in intro-comic and closes only topmost modal over open Book Reader', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 1280, height: 720 });
        const errs = attachErrorCollectors(page);
        await page.evaluateOnNewDocument(() => {
          localStorage.setItem('wimmelbuch_room_direct_shelf_v1', '1');
          localStorage.setItem('wimmelbuch_room_sit_anim_v1', '0');
        });
        await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 8000 });

        // Open Story-Intro-Comic from Settings
        await page.click('#btn-settings-menu');
        await page.waitForSelector('#settings-popover:not(.hidden)', { timeout: 5000 });
        await page.click('#btn-replay-intro');
        await page.waitForSelector('#intro-comic-overlay', { timeout: 5000 });

        // 1st Escape MUST only arm 2-tap skip, NOT close overlay
        await page.keyboard.press('Escape');
        await new Promise((r) => setTimeout(r, 120));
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

        // 2nd Escape closes #intro-comic-overlay cleanly
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.getElementById('intro-comic-overlay'), { timeout: 5000 });

        // Open Book Reader, then open Backup modal over Book Reader
        await page.click('.book-spine[data-book-id="herr-niemand-tutorial"]');
        await page.waitForSelector('#book-reader-stage:not(.hidden)', { timeout: 5000 });
        await page.evaluate(() => {
          document.getElementById('btn-backup-open')?.click();
        });
        await page.waitForSelector('#backup-modal:not(.hidden)', { timeout: 5000 });

        // 1st Escape MUST close ONLY #backup-modal and keep #book-reader-stage open
        await page.keyboard.press('Escape');
        await page.waitForSelector('#backup-modal.hidden', { timeout: 5000 });
        const readerStillOpen = await page.evaluate(
          () => !document.getElementById('book-reader-stage')?.classList.contains('hidden')
        );
        assert.equal(readerStillOpen, true, '1st Escape must leave Book Reader open when closing topmost modal');

        // 2nd Escape now closes Book Reader
        await page.keyboard.press('Escape');
        await page.waitForSelector('#book-reader-stage.hidden', { timeout: 5000 });

        assert.deepEqual(errs.pageErrors, []);
        assert.deepEqual(errs.consoleErrors, []);
        assert.deepEqual(errs.httpErrors, []);
      } finally {
        await ctx.close();
      }
    });

    // 6) Offline PWA: SW precache activates and bookshelf renders offline with 0 broken images
    await t.test('Offline PWA renders bookshelf with 0 broken images after SW activation', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        await page.evaluateOnNewDocument(() => {
          localStorage.setItem('wimmelbuch_room_direct_shelf_v1', '1');
        });
        await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });

        // Wait for Service Worker registration & activation
        await page.evaluate(async () => {
          const reg = await navigator.serviceWorker.ready;
          if (!reg.active) throw new Error('SW not active');
        });
        // Reload once online so SW controls the document
        await page.reload({ waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-tiers .book-spine', { timeout: 8000 });

        const errs = attachErrorCollectors(page);
        await page.setOfflineMode(true);
        await page.reload({ waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-tiers .book-spine', { timeout: 8000 });
        await new Promise((r) => setTimeout(r, 300));

        const health = await collectHealth(page);
        assert.deepEqual(errs.pageErrors, []);
        assert.deepEqual(health.brokenImgs, [], `Broken offline images: ${health.brokenImgs.join(', ')}`);
        assert.ok(health.visibleImgCount >= 0);
      } finally {
        await page.setOfflineMode(false).catch(() => {});
        await ctx.close();
      }
    });
  } finally {
    if (browser) await browser.close();
    await srv.close();
  }
});
