import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HUB3D_REQUIRED_OFFLINE_ASSETS,
  HUB3D_REQUIRED_OFFLINE_MODULES
} from '../src/web/room-tour.js';
import {
  DIST_DIR,
  attachErrorCollectors,
  collectHealth,
  launchSmokeBrowser,
  readDistChannelMeta,
  startStaticServer
} from './_smoke-helpers.mjs';

test('Smoke Suite 2 (3D-Wohnzimmer-Hub, Hotspots, 360°-Inspektor, Fallbacks & True-Offline 3D PWA)', { timeout: 480000 }, async (t) => {
  const { isDev: distIsDev, lsPrefix } = await readDistChannelMeta(DIST_DIR);
  const srv = await startStaticServer(DIST_DIR);
  let browser;

  try {
    browser = await launchSmokeBrowser({ webgl: true });

    // 1) Shared live 3D session: Door-poster boot -> Intro skip -> 360° Hub -> Vitrine Hotspot Bounds (390x844) -> 360° Trophy Inspector -> Options Sync -> 3D<->2D Toggle -> Back over Reader
    await t.test('Shared 3D Hub E2E: door boot, intro skip, 390x844 hotspot bounds, 360° inspector, options sync, 3D<->2D & draw calls < 120', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 1280, height: 720 });
        const errs = attachErrorCollectors(page);
        const apartmentBgRequests = [];
        page.on('request', (req) => {
          if (req.url().includes('apartment-bg')) apartmentBgRequests.push(req.url());
        });

        await page.evaluateOnNewDocument((pfx) => {
          // Pre-complete tutorial book (with v3 migration already done) so an S1 trophy is unlocked for live 360° Trophy Inspector verification
          localStorage.setItem(`${pfx}wimmelbuch_trilogy_v3_migrated`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_room_sit_anim_v1`, '0');
          localStorage.setItem(
            `${pfx}wimmelbuch-progress:herr-niemand-tutorial`,
            JSON.stringify({
              '01-tag-1-treppenhaus': ['niemand', 'taube', 'thermos', 'kehrwoche', 'paketbote', 'toaster-nachbar']
            })
          );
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
        }, lsPrefix);

        await page.goto(srv.baseUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#room-door-screen:not(.hidden)', { timeout: 8000 });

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
            hasAllBootHashes: [...requiredAssets, './assets/room-hub/trophies-s1.glb'].every((rel) => /^[0-9a-f]{12}$/.test(media[rel] || '')),
            hasS2Hash: Boolean(media['./assets/room-hub/trophies-s2.glb']),
            hasBetaExit: Boolean(document.getElementById('btn-hub3d-exit')),
            hasPerfPill: Boolean(document.getElementById('hub3d-perf'))
          };
        }, HUB3D_REQUIRED_OFFLINE_ASSETS);

        assert.equal(bootCheck.doorVisible, true);
        assert.equal(bootCheck.doorDisplay, 'flex');
        assert.equal(bootCheck.hasDoorLoader, true);
        assert.equal(bootCheck.flashed, false, 'Bookshelf flashed before #room-door-screen');
        assert.equal(bootCheck.hasAllBootHashes, true, 'Missing synchronous bootMediaVersions hash');
        assert.equal(bootCheck.hasBetaExit, false);
        if (!distIsDev) {
          assert.equal(bootCheck.hasS2Hash, false, 'PROD must never expose trophies-s2.glb hash');
          assert.equal(bootCheck.hasPerfPill, false, 'PROD must never include #hub3d-perf');
        }

        // Wait for background 3D load + crossfade onto live 3D door
        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="door"]:not(.hidden)', { timeout: 60000 });
        await page.waitForSelector('#room-door-screen.hidden', { timeout: 30000 });
        assert.equal(
          apartmentBgRequests.length,
          0,
          `3D boot must not transfer unused apartment-bg*.webp (${apartmentBgRequests.join(', ')})`
        );

        // Intro -> 2x Escape -> 360° Hub -> Escape stays in Hub
        await page.click('#btn-hub3d-enter');
        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="intro"]', { timeout: 8000 });
        await page.keyboard.press('Escape');
        await page.waitForSelector('#hub3d-skip-hint:not(.hidden)', { timeout: 3000 });
        await page.keyboard.press('Escape');
        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]', { timeout: 8000 });

        await page.keyboard.press('Escape');
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const modeAfterEsc = await page.$eval('#hub3d-stage', (el) => el.dataset.hub3dMode);
        assert.equal(modeAfterEsc, 'hub', 'Escape in hub must keep 3D hub open');

        // Navigate to Vitrine -> check draw calls < 120 (DEV) and verify 3D Hotspot Viewport Bounds on Mobile Portrait 390x844
        await page.click('.hub3d-dock-btn[data-station="vitrine"]');
        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="station"][data-hub3d-station="vitrine"]', { timeout: 20000 });
        await new Promise((r) => setTimeout(r, 800));

        if (distIsDev) {
          const perf = await page.evaluate(() => window.__HUB3D__?.getPerfStats?.() || null);
          assert.ok(perf && perf.calls > 0 && perf.calls < 120, `Vitrine draw calls must be < 120, got ${perf?.calls}`);
        }

        // Resize live 3D session to Mobile Portrait 390x844 (keep hasTouch unchanged to avoid CDP reload)
        // and verify every visible 3D hotspot stays inside [0, width] x [0, height]
        await page.setViewport({ width: 390, height: 844 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const hotspotCheck = await page.evaluate(() => {
          const w = window.innerWidth;
          const h = window.innerHeight;
          const visible = [];
          const clipped = [];
          for (const btn of document.querySelectorAll('#hub3d-hotspots .hub3d-hotspot')) {
            const st = window.getComputedStyle(btn);
            if (Number(st.opacity) < 0.05 || st.pointerEvents === 'none') continue;
            const r = btn.getBoundingClientRect();
            const info = { station: btn.dataset.station, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) };
            visible.push(info);
            if (r.left < -1 || r.right > w + 1 || r.top < -1 || r.bottom > h + 1) clipped.push(info);
          }
          return { w, h, visible, clipped };
        });
        assert.deepEqual(
          hotspotCheck.clipped,
          [],
          `Clipped 3D hotspot(s) in Vitrine at 390x844: ${JSON.stringify(hotspotCheck.clipped)}`
        );

        // 600x800 dock fit check
        await page.setViewport({ width: 600, height: 800 });
        await page.waitForFunction(() => {
          const dock = document.getElementById('hub3d-dock');
          if (!dock || dock.classList.contains('hidden')) return false;
          const r = dock.getBoundingClientRect();
          return r.left >= -1 && r.right <= window.innerWidth + 1 && dock.scrollWidth <= dock.clientWidth + 2;
        }, { timeout: 5000 });
        await page.setViewport({ width: 1280, height: 720 });

        // 360° Trophy Inspector: open from Sammel-Archiv -> verify rendering + close button >=44px -> close -> reopen & verify return to intro closes inspector cleanly
        await page.click('#btn-hub3d-archive');
        await page.waitForSelector('#hub3d-collectibles-modal:not(.hidden) [data-inspect-trophy]', { timeout: 8000 });
        await page.click('[data-inspect-trophy="book-trophy:herr-niemand-tutorial"]');
        await page.waitForSelector('#hub3d-stage.is-inspecting-trophy #hub3d-collectible-card.is-inspecting', { timeout: 20000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const inspectState = await page.evaluate(() => {
          const hint = document.getElementById('hub3d-inspect-hint');
          const closeBtn = document.querySelector('#hub3d-collectible-card .hub3d-card-close');
          const cr = closeBtn?.getBoundingClientRect();
          return {
            hintVisible: Boolean(hint && !hint.classList.contains('hidden')),
            closeBox: cr ? { w: Math.round(cr.width), h: Math.round(cr.height) } : null
          };
        });
        assert.equal(inspectState.hintVisible, true, '360° inspector hint must be visible');
        assert.ok(
          inspectState.closeBox && inspectState.closeBox.w >= 44 && inspectState.closeBox.h >= 44,
          `.hub3d-card-close must be >= 44x44px, got ${JSON.stringify(inspectState.closeBox)}`
        );

        // Close inspector via Escape
        await page.keyboard.press('Escape');
        await page.waitForSelector('#hub3d-stage:not(.is-inspecting-trophy)', { timeout: 20000 });

        // Re-open inspector and jump straight to Bar/Options (triggers updateUiChrome -> closeTrophyInspector)
        await page.click('#btn-hub3d-archive');
        await page.waitForSelector('#hub3d-collectibles-modal:not(.hidden) [data-inspect-trophy]', { timeout: 8000 });
        await page.click('[data-inspect-trophy="book-trophy:herr-niemand-tutorial"]');
        await page.waitForSelector('#hub3d-stage.is-inspecting-trophy', { timeout: 20000 });

        // Navigate to bar (options) -> verifies updateUiChrome closed inspector cleanly AND initPwaUpdater synced Update buttons & version label
        await page.evaluate(() => {
          document.querySelector('.hub3d-dock-btn[data-station="bar"]')?.click();
        });
        await page.waitForSelector('#hub3d-options-panel:not(.hidden) [data-opt-action="toggle-hub3d"]', { timeout: 15000 });
        const barCheck = await page.evaluate(() => ({
          stillInspecting: document.getElementById('hub3d-stage')?.classList.contains('is-inspecting-trophy'),
          hasCheckUpdate: Boolean(document.querySelector('#hub3d-options-panel [data-opt-action="check-update"]')),
          hasNotifications: Boolean(document.querySelector('#hub3d-options-panel [data-opt-action="notifications"]')),
          versionFooter: document.querySelector('#hub3d-options-panel .hub3d-opt-footer')?.textContent?.trim() || ''
        }));
        assert.equal(barCheck.stillInspecting, false, 'Switching station/intro must close 360° trophy inspector');
        assert.equal(barCheck.hasCheckUpdate, true, '3D Options must show check-update button after initPwaUpdater sync');
        assert.equal(barCheck.hasNotifications, true, '3D Options must show notifications toggle after initPwaUpdater sync');
        assert.match(barCheck.versionFooter, /Installierte/i, `3D Options must show synced version label, got "${barCheck.versionFooter}"`);

        // 3D options reset opens #confirm-modal and Escape cancels safely
        await page.click('[data-opt-action="reset"]');
        await page.waitForSelector('#confirm-modal:not(.hidden)', { timeout: 5000 });
        const confirm3dText = await page.$eval('#confirm-modal-title', (el) => el.textContent || '');
        assert.match(confirm3dText, /Herr Niemand/i);
        await page.keyboard.press('Escape');
        await page.waitForSelector('#confirm-modal.hidden', { timeout: 5000 });

        // Browser/Android back while Book Reader is open over 3D hub must return camera to 'shelf'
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
          await page.evaluate(() => window.__HUB3D__?.goToStation('bar', { immediate: true }));
          await page.waitForSelector('#hub3d-options-panel:not(.hidden) [data-opt-action="toggle-hub3d"]', { timeout: 15000 });
        }

        // Toggle 3D off -> 2D shelf + #confirm-modal -> toggle back to 3D
        await page.click('[data-opt-action="toggle-hub3d"]');
        await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 8000 });
        const offState = await page.evaluate((pfx) => ({
          pref: localStorage.getItem(`${pfx}wimmelbuch_hub3d_enabled_v1`),
          hubHidden: document.getElementById('hub3d-stage')?.classList.contains('hidden')
        }), lsPrefix);
        assert.equal(offState.pref, '0');
        assert.equal(offState.hubHidden, true);

        await page.click('#btn-settings-menu');
        await page.waitForSelector('#settings-popover:not(.hidden) #btn-reset-progress', { timeout: 5000 });
        await page.click('#btn-reset-progress');
        await page.waitForSelector('#confirm-modal:not(.hidden)', { timeout: 5000 });
        await page.keyboard.press('Escape');
        await page.waitForSelector('#confirm-modal.hidden', { timeout: 5000 });

        await page.click('#btn-settings-menu');
        await page.waitForSelector('#settings-popover:not(.hidden) #btn-toggle-hub3d', { timeout: 5000 });
        await page.click('#btn-toggle-hub3d');
        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]:not(.hidden)', { timeout: 60000 });
        const onPref = await page.evaluate((pfx) => localStorage.getItem(`${pfx}wimmelbuch_hub3d_enabled_v1`), lsPrefix);
        assert.equal(onPref, '1');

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

    // 2) Mobile Portrait 390x844 seamless door-poster boot (lazy mobile poster only, 0 apartment-bg*.webp, 0 shelf flash)
    await t.test('Mobile Portrait 390x844: seamless mobile door-poster boot to 3D hub with zero desktop poster or apartment-bg transfer', async () => {
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      try {
        await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
        const errs = attachErrorCollectors(page);
        const posterRequests = [];
        const bgRequests = [];
        page.on('request', (req) => {
          if (req.url().includes('door-poster-')) posterRequests.push(req.url());
          if (req.url().includes('apartment-bg')) bgRequests.push(req.url());
        });

        await page.goto(srv.baseUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#room-door-screen:not(.hidden)', { timeout: 8000 });

        assert.equal(
          posterRequests.some((u) => u.includes('door-poster-desktop.webp')),
          false,
          `Mobile portrait must not load desktop door poster (${posterRequests.join(', ')})`
        );
        assert.equal(
          posterRequests.some((u) => u.includes('door-poster-mobile.webp')),
          true,
          'Mobile portrait must load mobile door poster'
        );

        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="door"]:not(.hidden)', { timeout: 60000 });
        await page.waitForSelector('#room-door-screen.hidden', { timeout: 30000 });
        await page.click('#btn-hub3d-direct');
        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]', { timeout: 8000 });

        assert.equal(bgRequests.length, 0, `Mobile 3D boot must not load apartment-bg*.webp (${bgRequests.join(', ')})`);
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

    // 3) Automatic 2D fallbacks (reduced-motion, no-WebGL, offline-uncached) — zero WebGL shader compile overhead!
    await t.test('Automatic 2D fallbacks: reduced-motion, no-WebGL, and offline-uncached', async () => {
      // (a) prefers-reduced-motion: reduce
      {
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        try {
          await page.setViewport({ width: 1280, height: 720 });
          await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
          const errs = attachErrorCollectors(page);
          await page.goto(srv.baseUrl, { waitUntil: 'networkidle0' });
          await page.waitForSelector('#bookshelf-cabinet.is-ready', { timeout: 8000 });
          assert.equal(await page.$eval('#hub3d-stage', (el) => el.classList.contains('hidden')), true);
          assert.deepEqual(errs.pageErrors, []);
          assert.deepEqual(errs.consoleErrors, []);
          assert.deepEqual(errs.httpErrors, []);
        } finally {
          await ctx.close();
        }
      }

      // (b) No WebGL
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
          assert.equal(await page.$eval('#hub3d-stage', (el) => el.classList.contains('hidden')), true);
          assert.deepEqual(errs.pageErrors, []);
          assert.deepEqual(errs.httpErrors, []);
        } finally {
          await ctx.close();
        }
      }

      // (c) Offline without GLB cache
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
          assert.equal(await page.$eval('#hub3d-stage', (el) => el.classList.contains('hidden')), true);
          assert.deepEqual(errs.pageErrors, []);
        } finally {
          await ctx.close();
        }
      }
    });

    // 4) Direct-to-hub splash + delayed apartment-hub.glb race + True-Offline 3D Hub PWA (MEDIA_CACHE v2 with server stopped)
    await t.test('Direct-to-hub splash, delayed GLB race & True-Offline 3D Hub PWA (compressed GLB + MeshoptDecoder + minified vendor/three)', async () => {
      const offlineSrv = await startStaticServer(DIST_DIR);
      const ctx = await browser.createBrowserContext();
      const page = await ctx.newPage();
      const pendingTimers = [];
      let offlineSrvClosed = false;
      try {
        await page.setViewport({ width: 1280, height: 720 });
        const v2MediaName = distIsDev ? 'wimmelbuch-media-dev-v2' : 'wimmelbuch-media-v2';

        // Seed preferences on origin before enabling SW + direct-to-hub boot
        await page.goto(`${offlineSrv.baseUrl}/static-mode.json`, { waitUntil: 'networkidle0' });
        await page.evaluate((pfx) => {
          localStorage.setItem(`${pfx}wimmelbuch_room_direct_shelf_v1`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_room_sit_anim_v1`, '0');
          localStorage.setItem(`${pfx}wimmelbuch_trilogy_v3_migrated`, '1');
          localStorage.setItem(`${pfx}wimmelbuch_intro_seen`, '1');
        }, lsPrefix);

        const errs = attachErrorCollectors(page);
        const posterRequests = [];
        let interceptActive = true;
        await page.setRequestInterception(true);
        page.on('request', (req) => {
          if (!interceptActive) return;
          if (req.url().includes('door-poster-')) posterRequests.push(req.url());
          if (req.url().includes('apartment-hub.glb')) {
            const id = setTimeout(() => {
              if (!req.isInterceptResolutionHandled?.()) req.continue().catch(() => {});
            }, 450);
            pendingTimers.push(id);
          } else if (!req.isInterceptResolutionHandled?.()) {
            req.continue().catch(() => {});
          }
        });

        // Online load 1: direct splash (0 door posters), delayed apartment-hub.glb, SW activates & warms MEDIA_CACHE v2
        await page.goto(offlineSrv.baseUrl, { waitUntil: 'domcontentloaded' });
        const splashInfo = await page.evaluate(() => ({
          hasCard: Boolean(document.querySelector('#hub3d-loading .hub3d-splash-card')),
          hasTrack: Boolean(document.querySelector('#hub3d-loading .hub3d-progress-track')),
          visibleInitially: Boolean(document.getElementById('hub3d-loading') && window.getComputedStyle(document.getElementById('hub3d-loading')).display !== 'none')
        }));
        assert.equal(splashInfo.hasCard, true);
        assert.equal(splashInfo.hasTrack, true);
        assert.equal(splashInfo.visibleInitially, true);

        await page.evaluate(async () => {
          const reg = await navigator.serviceWorker.ready;
          if (!reg.active) throw new Error('SW not active');
        });
        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]:not(.hidden)', { timeout: 60000 });
        await page.waitForSelector('#hub3d-loading.hidden', { timeout: 8000 });
        assert.equal(posterRequests.length, 0, `Direct 3D boot must not request door posters (${posterRequests.join(', ')})`);

        if (distIsDev) {
          await page.waitForFunction(() => {
            const v = window.__HUB3D__?.getVitrineSummary?.();
            return Boolean(v && v.s1Loaded && v.s2Loaded && v.trophyCount >= 12 && v.tierCounts?.[0] >= 4 && v.tierCounts?.[1] >= 8);
          }, { timeout: 15000 });
        }

        // Wait until all 7 room-hub binary assets + trophies-s1 (even with delayed apartment-hub.glb) + all 13 required 3D runtime modules (incl. meshopt_decoder) are in MEDIA_CACHE v2
        await page.waitForFunction(
          async (cacheName, requiredAssets, requiredModules) => {
            const c = await caches.open(cacheName);
            const urls = (await c.keys()).map((k) => k.url);
            const hasAssets = [...requiredAssets, './assets/room-hub/trophies-s1.glb'].every((rel) => {
              const name = rel.split('/').pop();
              return urls.some((u) => u.includes(`/assets/room-hub/${name}`) && /\?v=[0-9a-f]{12}/.test(u));
            });
            const hasMods = requiredModules.every((rel) => {
              const clean = rel.replace(/^\.\//, '');
              return urls.some((u) => u.endsWith(`/${clean}`));
            });
            return hasAssets && hasMods;
          },
          { timeout: 25000 },
          v2MediaName,
          HUB3D_REQUIRED_OFFLINE_ASSETS,
          HUB3D_REQUIRED_OFFLINE_MODULES
        );

        // Confirm SHELL_CACHE still has ZERO vendor/three or apartment-3d.js
        const shellHasThree = await page.evaluate(async () => {
          const names = await caches.keys();
          const shellName = names.find((n) => n.startsWith('wimmelbuch-pwa-'));
          if (!shellName) return false;
          const shell = await caches.open(shellName);
          return (await shell.keys()).some((k) => k.url.includes('/vendor/three/') || k.url.includes('apartment-3d.js'));
        });
        assert.equal(shellHasThree, false, 'SHELL_CACHE must never contain vendor/three or apartment-3d.js');
        assert.deepEqual(errs.pageErrors, []);
        assert.deepEqual(errs.consoleErrors, []);
        assert.deepEqual(errs.httpErrors, []);

        // TRUE OFFLINE: disable interception, stop HTTP server completely & reload 3D Hub offline!
        interceptActive = false;
        await page.setRequestInterception(false);
        await offlineSrv.close();
        offlineSrvClosed = true;
        await page.setOfflineMode(true);
        const offlineErrs = attachErrorCollectors(page);

        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForSelector('#hub3d-stage[data-hub3d-mode="hub"]:not(.hidden)', { timeout: 60000 });
        const toastAfter3d = await page.evaluate(() => document.getElementById('toast-container')?.textContent || '');
        assert.equal(toastAfter3d.toLowerCase().includes('offline'), false, `Cached 3D hub must not show offline fallback toast: ${toastAfter3d}`);
        assert.deepEqual(offlineErrs.pageErrors, []);
        assert.deepEqual(offlineErrs.consoleErrors, []);
      } finally {
        for (const id of pendingTimers) clearTimeout(id);
        await page.setOfflineMode(false).catch(() => {});
        await ctx.close();
        if (!offlineSrvClosed) await offlineSrv.close();
      }
    });
  } finally {
    if (browser) await browser.close();
    await srv.close();
  }
});
