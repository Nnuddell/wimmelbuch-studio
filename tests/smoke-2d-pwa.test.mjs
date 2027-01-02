import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { server as studioServer } from '../src/server.mjs';
import {
  DIST_DIR,
  PROJECT_ROOT,
  attachErrorCollectors,
  collectHealth,
  execFileAsync,
  launchSmokeBrowser,
  measureContrastInPage,
  readDistChannelMeta,
  startStaticServer
} from './_smoke-helpers.mjs';

test('Smoke Suite 1 (2D, Responsive, Touch/Contrast, World 7/8, True-Offline 2D PWA & Studio Server)', { timeout: 180000 }, async (t) => {
  const { isDev: distIsDev, lsPrefix } = await readDistChannelMeta(DIST_DIR);
  const srv = await startStaticServer(DIST_DIR);
  let browser;
  let tempDevDir = '';
  let devSrv = null;

  try {
    browser = await launchSmokeBrowser({ webgl: false });

    // 1) Mobile Portrait 390x844: exact 343x570 reader frame, >=44px coarse touch targets, readable >=9px spines, inactive .filter-tab contrast >=4.5:1, lazy door poster, 0 vendor/three on 2D
    await t.test('Mobile Portrait 390x844: 343x570 reader, >=44px touch targets, >=9px 2D spines, >=4.5:1 inactive .filter-tab, 0 vendor/three', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        const errs = attachErrorCollectors(page);
        const posterRequests = [];
        const threeRequests = [];
        page.on('request', (req) => {
          if (req.url().includes('door-poster-')) posterRequests.push(req.url());
          if (req.url().includes('/vendor/three/') || req.url().includes('apartment-3d.js')) threeRequests.push(req.url());
        });
        await page.evaluateOnNewDocument((pfx) => {
          localStorage.setItem(`${pfx}wimmelbuch_hub3d_enabled_v1`, '0');
          localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_room_sit_anim_v1`, '0');
          localStorage.setItem(`${pfx}wimmelbuch_intro_seen`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_tutorial_coach_done`, '1');
          localStorage.setItem(`${pfx}wimmelbuch-seen-intros-v1`, JSON.stringify(['herr-niemand-tutorial:01-tag-1-treppenhaus']));
        }, lsPrefix);
        await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
        await page.waitForSelector('#bookshelf-cabinet.is-ready .book-spine[data-book-id="herr-niemand-tutorial"]', { timeout: 8000 });

        assert.equal(posterRequests.length, 0, `direct_shelf=1 must not fetch any door-poster (${posterRequests.join(', ')})`);
        assert.equal(threeRequests.length, 0, `2D fallback must never request vendor/three or apartment-3d.js (${threeRequests.join(', ')})`);

        // Check 2D spine titles are >= 9px and never clip vertically on Mobile Portrait 390x844
        const spineChecks = await page.evaluate(() =>
          [...document.querySelectorAll('.book-spine-title')].map((el) => ({
            text: (el.textContent || '').trim(),
            fontSize: parseFloat(window.getComputedStyle(el).fontSize) || 0,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight
          }))
        );
        assert.ok(spineChecks.length >= 1, 'Expected 2D book spines');
        for (const s of spineChecks) {
          assert.ok(s.fontSize >= 9, `2D book spine title "${s.text}" font-size must be >= 9px on mobile, got ${s.fontSize}px`);
          assert.ok(
            s.scrollHeight <= s.clientHeight + 1,
            `2D book spine title "${s.text}" clipped vertically on 390x844 (scrollHeight=${s.scrollHeight} > clientHeight=${s.clientHeight})`
          );
        }

        // Open tutorial book -> cover frame size 343x570 (+/- 1px)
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

        // Open cover -> Intro page -> check spread board 343x570 (+/- 1px) & >=44px reader touch targets
        await page.click('#btn-book-open-cover');
        await page.waitForSelector('#btn-book-start-resume', { timeout: 5000 });

        const metrics = await page.evaluate(() => {
          const rect = (el) => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { w: Math.round(r.width), h: Math.round(r.height) };
          };
          const board = document.querySelector('.book-spread-board')?.getBoundingClientRect();
          return {
            board: board ? { width: board.width, height: board.height } : null,
            backBtn: rect(document.getElementById('btn-close-book-reader')),
            startBtn: rect(document.getElementById('btn-book-start-resume')),
            browseBtn: rect(document.getElementById('btn-book-browse-worlds')),
            dots: [...document.querySelectorAll('.book-page-dot')].map(rect)
          };
        });

        assert.ok(metrics.board, 'spread board must exist');
        assert.ok(Math.abs(metrics.board.width - 343) <= 1, `Expected reader width ~343px, got ${metrics.board.width}`);
        assert.ok(Math.abs(metrics.board.height - 570) <= 1, `Expected reader height ~570px, got ${metrics.board.height}`);
        for (const [name, box] of [['backBtn', metrics.backBtn], ['startBtn', metrics.startBtn], ['browseBtn', metrics.browseBtn]]) {
          assert.ok(box && box.w >= 44 && box.h >= 44, `Reader ${name} touch target < 44px: ${JSON.stringify(box)}`);
        }
        assert.ok(metrics.dots.length >= 3, 'expected at least 3 page dots');
        for (const d of metrics.dots) {
          assert.ok(d.w >= 44 && d.h >= 44, `book-page-dot touch target < 44px: ${JSON.stringify(d)}`);
        }

        // Enter Search view -> open sidebar -> verify >=44px touch targets & inactive .filter-tab contrast >= 4.5:1
        await page.click('#btn-book-start-resume');
        await page.waitForSelector('#view-search.active #btn-toggle-sidebar', { timeout: 8000 });
        await page.click('#btn-toggle-sidebar');
        await page.waitForSelector('#search-sidebar:not(.collapsed) .hint-btn', { timeout: 5000 });

        const searchMetrics = await page.evaluate(() => {
          const box = (sel) => {
            const el = document.querySelector(sel);
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { w: Math.round(r.width), h: Math.round(r.height) };
          };
          return {
            closeSidebar: box('#btn-close-sidebar'),
            backOverview: box('#btn-back-overview'),
            filterOpen: box('#filter-open'),
            filterAll: box('#filter-all'),
            hintBtn: box('.search-sidebar .hint-btn'),
            storyToggle: box('#btn-toggle-story'),
            prevScene: box('#btn-prev-scene'),
            nextScene: box('#btn-next-scene')
          };
        });
        for (const [name, b] of Object.entries(searchMetrics)) {
          assert.ok(b && b.w >= 44 && b.h >= 44, `Mobile search sidebar ${name} touch target < 44px: ${JSON.stringify(b)}`);
        }

        const filterContrast = await measureContrastInPage(page, {
          inactiveFilterTab: '.filter-tab:not(.active)'
        });
        assert.ok(
          filterContrast.inactiveFilterTab >= 4.5,
          `Inactive .filter-tab contrast must be >= 4.5:1, got ${filterContrast.inactiveFilterTab}:1`
        );

        assert.deepEqual(errs.pageErrors, []);
        assert.deepEqual(errs.consoleErrors, []);
        assert.deepEqual(errs.httpErrors, []);
      } finally {
        await ctx.close();
      }
    });

    // 2) Mobile Landscape 844x390: settings reachable, book spread margin clearance (no overlap with close btn / dots), non-blocking info toast, Escape closes modals
    await t.test('Mobile Landscape 844x390: settings, reader margin clearance, non-blocking info toasts & Escape', async () => {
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

        // Open tutorial book -> Cover -> Intro spread
        await page.click('.book-spine[data-book-id="herr-niemand-tutorial"]');
        await page.waitForSelector('#book-reader-stage:not(.hidden)', { timeout: 5000 });
        await page.click('#btn-book-open-cover');
        await page.waitForSelector('#btn-book-browse-worlds', { timeout: 5000 });

        // Verify book spread margins do not touch close button above or page dots below on 844x390
        // and sticky CTA does not overlap progressLabel on the Intro page
        const readerSpacing = await page.evaluate(() => {
          const closeR = document.getElementById('btn-close-book-reader')?.getBoundingClientRect();
          const boardR = document.querySelector('.book-spread-board')?.getBoundingClientRect();
          const stripR = document.getElementById('book-page-strip')?.getBoundingClientRect();
          const progBlockR = document.querySelector('.book-page-prog-block')?.getBoundingClientRect();
          const progLabelR = document.querySelector('.book-page-prog-block > span')?.getBoundingClientRect() || progBlockR;
          const startBtnR = document.getElementById('btn-book-start-resume')?.getBoundingClientRect();
          return {
            topGap: closeR && boardR ? Number((boardR.top - closeR.bottom).toFixed(1)) : -1,
            bottomGap: stripR && boardR ? Number((stripR.top - boardR.bottom).toFixed(1)) : -1,
            stripBottomOk: stripR ? stripR.bottom <= window.innerHeight + 1 : false,
            progLabelBottom: progLabelR ? Number(progLabelR.bottom.toFixed(1)) : -1,
            progBlockBottom: progBlockR ? Number(progBlockR.bottom.toFixed(1)) : -1,
            startBtnTop: startBtnR ? Number(startBtnR.top.toFixed(1)) : -1
          };
        });
        assert.ok(readerSpacing.topGap >= 4, `844x390 reader top gap to close btn must be >= 4px, got ${readerSpacing.topGap}px`);
        assert.ok(readerSpacing.bottomGap >= 4, `844x390 reader bottom gap to page strip must be >= 4px, got ${readerSpacing.bottomGap}px`);
        assert.equal(readerSpacing.stripBottomOk, true, '844x390 page strip must fit inside viewport');
        assert.ok(
          readerSpacing.progLabelBottom > 0 && readerSpacing.startBtnTop > 0 && readerSpacing.progLabelBottom <= readerSpacing.startBtnTop,
          `844x390 sticky CTA must not overlap progressLabel (progressLabel.bottom=${readerSpacing.progLabelBottom}, startBtn.top=${readerSpacing.startBtnTop})`
        );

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

    // 3) Boot 2-tap skip must NOT click through to underlying book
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

    // 4) v2 -> v3 migration creates auto-backup, shows friendly notice, and restores cleanly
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

    // 5) Escape behavior: 1x Escape arms 2-tap skip in intro-comic; 1x Escape over Book Reader closes ONLY modal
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

    // 6) True-Offline 2D PWA check: 2D device precaches ZERO vendor/three or apartment-3d.js, runs 8/8 tiles offline with server stopped, never caches version.json
    await t.test('True-Offline 2D PWA: zero vendor/three in SHELL_CACHE, 8/8 tiles offline with server stopped, thumb + toast for unvisited', async () => {
      const offlineSrv = await startStaticServer(DIST_DIR);
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      let offlineSrvClosed = false;
      try {
        await page.setViewport({ width: 1280, height: 720 });
        const staleV1Name = distIsDev ? 'wimmelbuch-media-dev-v1' : 'wimmelbuch-media-v1';
        const v2MediaName = distIsDev ? 'wimmelbuch-media-dev-v2' : 'wimmelbuch-media-v2';
        const threeRequests = [];
        page.on('request', (req) => {
          if (req.url().includes('/vendor/three/') || req.url().includes('apartment-3d.js')) threeRequests.push(req.url());
        });

        await page.goto(`${offlineSrv.baseUrl}/static-mode.json`, { waitUntil: 'networkidle0' });
        await page.evaluate(async (staleName, pfx) => {
          const c = await caches.open(staleName);
          await c.put('./stale-tile.webp', new Response('old'));
          localStorage.setItem(`${pfx}wimmelbuch_hub3d_enabled_v1`, '0');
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

        await page.goto(offlineSrv.baseUrl, { waitUntil: 'networkidle0' });
        await page.evaluate(async () => {
          const reg = await navigator.serviceWorker.ready;
          if (!reg.active) throw new Error('SW not active');
        });

        const swAudit = await page.evaluate(async (staleName) => {
          const names = await caches.keys();
          const shellName = names.find((n) => n.startsWith('wimmelbuch-pwa-')) || '';
          const shell = shellName ? await caches.open(shellName) : null;
          const shellKeys = shell ? (await shell.keys()).map((k) => k.url) : [];
          return {
            hasStaleV1: names.includes(staleName),
            shellName,
            hasDoubleDevPrefix: shellName.includes('dev-dev-'),
            hasThreeInShell: shellKeys.some((u) => u.includes('/vendor/three/') || u.includes('apartment-3d.js')),
            hasTrophyThumbInShell: shellKeys.some((u) => /\/assets\/trophies\/s1\/mecha-taube\.webp\?v=[0-9a-f]{12}/.test(u))
          };
        }, staleV1Name);
        assert.equal(swAudit.hasStaleV1, false, `Stale ${staleV1Name} must be deleted on SW activate`);
        assert.equal(swAudit.hasDoubleDevPrefix, false, `SHELL_CACHE must not have double dev-dev- prefix: ${swAudit.shellName}`);
        assert.equal(swAudit.hasThreeInShell, false, '2D PRECACHE_URLS / SHELL_CACHE must NEVER include vendor/three or apartment-3d.js');
        assert.equal(swAudit.hasTrophyThumbInShell, true, 'Versioned trophy thumbnail must be precached in SHELL_CACHE');
        assert.equal(threeRequests.length, 0, `2D device must never fetch vendor/three (${threeRequests.join(', ')})`);

        // Reload online so SW controls page, then open Band 1 Welt 1 to cache 8/8 tiles
        await page.reload({ waitUntil: 'networkidle0' });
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
            return keys.filter((k) => k.url.includes('/01-flohmarkt/tiles/') && /\?v=[0-9a-f]{12}/.test(k.url)).length === 8;
          },
          { timeout: 12000 },
          v2MediaName
        );

        const versionJsonCached = await page.evaluate(async () => {
          for (const n of await caches.keys()) {
            const c = await caches.open(n);
            if ((await c.keys()).some((k) => k.url.includes('version.json'))) return n;
          }
          return '';
        });
        assert.equal(versionJsonCached, '', `version.json must never be cached (found in ${versionJsonCached})`);

        // Shut down server + go offline -> reload 2D completely offline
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

        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#bookshelf-cabinet.is-ready .book-spine[data-book-id="herr-niemand"]', { timeout: 10000 });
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
        assert.equal(offlineTileOk.length, 8);
        assert.equal(threeRequests.length, 0, 'Offline 2D session must never request vendor/three');

        await page.click('#btn-next-scene');
        await page.waitForFunction(
          () => (document.getElementById('toast-container')?.textContent || '').includes('offline'),
          { timeout: 8000 }
        );
        assert.ok(offlineThumbOk.length >= 1, 'Unvisited scene must serve precached thumb.webp offline');
      } finally {
        await page.setOfflineMode(false).catch(() => {});
        await ctx.close();
        if (!offlineSrvClosed) await offlineSrv.close();
      }
    });

    // 7) --channel dev: Staffel-2 WCAG contrast, Welt 7 (15 targets) & Welt 8 (16 targets + Gold-Weiß-Silhouetten-Glow), DEV-Pill clearance in #view-search
    await t.test('DEV channel: Staffel-2 Welt 1, Welt 7 (15 Ziele) & Welt 8 (16 Ziele + Silhouetten-Glow), WCAG contrast >=4.5:1 & DEV-Pill clearance', async () => {
      const gamingCfg = JSON.parse(
        await fs.readFile(path.join(PROJECT_ROOT, 'books', 'herr-niemand-gaming-1', 'book.config.json'), 'utf8')
      );
      const firstWorld = gamingCfg.scenes?.[0];
      const world7 = gamingCfg.scenes?.find((s) => s.id === '07-luxus-modenschau-unfaelle');
      const world8 = gamingCfg.scenes?.find((s) => s.id === '08-goetter-pruegelei-weltenbaum');
      assert.ok(firstWorld && world7 && world8, 'Expected Welt 1, Welt 7 and Welt 8 in herr-niemand-gaming-1');
      assert.equal(world7.targets?.length, 15, 'Welt 7 must have 15 targets');
      assert.equal(world8.targets?.length, 16, 'Welt 8 must have 16 targets');
      assert.ok(
        world8.targets.some((tgt) => Array.isArray(tgt.contours) && tgt.contours.length > 0),
        'Welt 8 must include silhouette contours for gold-white glow'
      );

      const seenIntroIds = gamingCfg.scenes.map((s) => `herr-niemand-gaming-1:${s.id}`);
      const w8ContourIds = world8.targets
        .filter((tgt) => Array.isArray(tgt.contours) && tgt.contours.length > 0)
        .slice(0, 3)
        .map((tgt) => tgt.id);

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
        await page.setViewport({ width: 1440, height: 900 });
        const errs = attachErrorCollectors(page);
        await page.evaluateOnNewDocument((introIds, w8Found) => {
          localStorage.setItem('wimmelbuch-progress:prod-sentinel', '{"keep":"yes"}');
          localStorage.setItem('dev:wimmelbuch_hub3d_enabled_v1', '0');
          localStorage.setItem('dev:wimmelbuch_room_direct_shelf_v1', '1');
          localStorage.setItem('dev:wimmelbuch_room_sit_anim_v1', '0');
          localStorage.setItem('dev:wimmelbuch_trilogy_v3_migrated', '1');
          localStorage.setItem('dev:wimmelbuch_intro_seen', '1');
          localStorage.setItem('dev:wimmelbuch_tutorial_coach_done', '1');
          localStorage.setItem('dev:wimmelbuch-seen-intros-v1', JSON.stringify(introIds));
          // Pre-mark 3 Welt-8 targets with silhouette contours as found to exercise gold-white glow rendering live
          localStorage.setItem(
            'dev:wimmelbuch-progress:herr-niemand-gaming-1',
            JSON.stringify({ '08-goetter-pruegelei-weltenbaum': w8Found })
          );
        }, seenIntroIds, w8ContourIds);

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

        const verifyWorld = async (worldLabel, sceneObj) => {
          await page.waitForSelector('#view-search.active .target-name', { timeout: 8000 });
          await page.waitForFunction(
            (t) => (document.getElementById('scene-title')?.textContent || '').includes(t),
            { timeout: 8000 },
            sceneObj.title
          );
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

          const targetCount = await page.evaluate(() => document.querySelectorAll('#targets-list .target-item').length);
          assert.equal(targetCount, sceneObj.targets.length, `${worldLabel} target count mismatch`);

          const contrast = await measureContrastInPage(page, {
            targetName: '.target-name',
            storyToggle: '#btn-toggle-story',
            inactiveFilterTab: '.filter-tab:not(.active)'
          });
          assert.ok(contrast.targetName >= 4.5, `${worldLabel} .target-name contrast < 4.5:1 (${contrast.targetName})`);
          assert.ok(contrast.storyToggle >= 4.5, `${worldLabel} .story-toggle-btn contrast < 4.5:1 (${contrast.storyToggle})`);
          assert.ok(contrast.inactiveFilterTab >= 4.5, `${worldLabel} inactive .filter-tab contrast < 4.5:1 (${contrast.inactiveFilterTab})`);

          const health = await collectHealth(page);
          assert.deepEqual(health.brokenImgs, [], `Broken images in ${worldLabel}: ${health.brokenImgs.join(', ')}`);
        };

        // Open herr-niemand-gaming-1 -> Welt 1
        await page.click('.book-spine[data-book-id="herr-niemand-gaming-1"]');
        await page.waitForSelector('#book-reader-stage:not(.hidden) #btn-book-open-cover', { timeout: 5000 });
        await page.click('#btn-book-open-cover');
        await page.waitForSelector('#btn-book-start-resume', { timeout: 5000 });
        await page.click('#btn-book-start-resume');
        await verifyWorld('Welt 1', firstWorld);

        // Trigger a hint chip on Desktop 1440x900 and verify DEV-Pill does NOT collide with #floating-hint-chip
        await page.click('.search-sidebar .hint-btn');
        await page.waitForSelector('#floating-hint-chip:not(.hidden)', { timeout: 5000 });
        const devPillDesktop = await page.evaluate(() => {
          const pill = document.getElementById('dev-channel-pill')?.getBoundingClientRect();
          const chip = document.getElementById('floating-hint-chip')?.getBoundingClientRect();
          return {
            hasPill: Boolean(pill),
            clear: Boolean(pill && chip && chip.top >= pill.bottom + 2),
            pillBottom: pill?.bottom,
            chipTop: chip?.top
          };
        });
        assert.equal(devPillDesktop.hasPill, true, 'DEV channel pill must be present');
        assert.equal(
          devPillDesktop.clear,
          true,
          `DEV pill must not overlap #floating-hint-chip on 1440x900 (pillBottom=${devPillDesktop.pillBottom}, chipTop=${devPillDesktop.chipTop})`
        );

        // Jump via Reader to Welt 7 (index -2) and verify 15 targets
        await page.click('#btn-back-overview');
        await page.waitForSelector('#book-reader-stage:not(.hidden) .book-page-dot', { timeout: 5000 });
        await page.evaluate(() => {
          const dots = [...document.querySelectorAll('#book-page-strip .book-page-dot')];
          dots.at(-2)?.click();
        });
        await page.waitForSelector('#btn-book-play-scene', { timeout: 5000 });
        await page.click('#btn-book-play-scene');
        await verifyWorld('Welt 7', world7);

        // Next scene -> Welt 8 (16 targets + Gold-Weiß-Silhouetten-Glow rendered on canvas)
        await page.click('#btn-next-scene');
        await verifyWorld('Welt 8', world8);
        const w8CanvasOk = await page.evaluate(() => {
          const c = document.querySelector('#search-viewer canvas');
          return Boolean(c && c.width > 0 && c.height > 0);
        });
        assert.equal(w8CanvasOk, true, 'Welt 8 canvas with gold-white silhouette glow must render');

        // Verify DEV-Pill does NOT collide with Ziele 0/15 on Mobile Portrait 390x844 (keep hasTouch unchanged to avoid CDP reload)
        await page.setViewport({ width: 390, height: 844 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const devPillMobile = await page.evaluate(() => {
          const pill = document.getElementById('dev-channel-pill')?.getBoundingClientRect();
          const hud = document.querySelector('.viewer-hud-top-left')?.getBoundingClientRect();
          return {
            clear: Boolean(pill && hud && hud.top >= pill.bottom + 2),
            pillBottom: pill?.bottom,
            hudTop: hud?.top
          };
        });
        assert.equal(
          devPillMobile.clear,
          true,
          `DEV pill must not overlap Ziele HUD on 390x844 (pillBottom=${devPillMobile.pillBottom}, hudTop=${devPillMobile.hudTop})`
        );

        assert.deepEqual(errs.pageErrors, []);
        assert.deepEqual(errs.consoleErrors, []);
        assert.deepEqual(errs.httpErrors, []);
      } finally {
        await ctx.close();
      }
    });

    // 8) Studio-Server (src/server.mjs): HTTP 200 on /, /styles.css, all @import partials, all CSS url(...) assets & /icons/icon-192.png (0 x 404)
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
