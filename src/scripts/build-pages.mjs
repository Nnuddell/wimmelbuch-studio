import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { computeSceneContentHash } from './scene-hash.mjs';
import { discoverBooks } from './discover-books.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const OUT_DIR = path.join(PROJECT_ROOT, 'dist', 'pages');

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function copyDirFiltered(src, dest, relPrefix = '') {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  const copied = [];
  const hasTilesDir = entries.some((e) => e.isDirectory() && e.name === 'tiles');

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;

    if (entry.isDirectory()) {
      if (entry.name === 'output') continue;
      copied.push(...(await copyDirFiltered(srcPath, destPath, relPath)));
    } else {
      if (entry.name === 'base.png' || entry.name.endsWith('-sheet.png') || entry.name.endsWith('.tmp.png')) {
        continue;
      }
      if (entry.name === 'scene.png' && hasTilesDir) {
        continue;
      }
      await fs.copyFile(srcPath, destPath);
      copied.push(relPath);
    }
  }
  return copied;
}

async function generateWebCover(srcCoverPath, destCoverPath, maxBytes = 500_000) {
  for (const quality of [82, 76, 70, 64, 58]) {
    const buf = await sharp(srcCoverPath)
      .resize({ width: 1600, withoutEnlargement: true })
      .webp({ quality, effort: 5, smartSubsample: true })
      .toBuffer();
    if (buf.length < maxBytes) {
      await fs.writeFile(destCoverPath, buf);
      return buf.length;
    }
  }
  throw new Error(`Web-Cover überschreitet ${maxBytes} Bytes: ${srcCoverPath}`);
}

async function convertWebAvatar(srcPath, destPath) {
  await sharp(srcPath)
    .resize({ width: 256, height: 256, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82, alphaQuality: 90, effort: 5, smartSubsample: true })
    .toFile(destPath);
}

async function optimizeBookAvatars(bookSrc, bookDest, cfg) {
  const converted = new Map();

  async function convertRef(relPath) {
    if (!relPath || typeof relPath !== 'string') return relPath;
    if (!relPath.toLowerCase().endsWith('.png')) return relPath;
    if (converted.has(relPath)) return converted.get(relPath);

    const srcPath = path.join(bookSrc, relPath);
    if (!(await exists(srcPath))) return relPath;

    const webpRel = relPath.replace(/\.png$/i, '.webp');
    const destWebpPath = path.join(bookDest, webpRel);
    await fs.mkdir(path.dirname(destWebpPath), { recursive: true });
    await convertWebAvatar(srcPath, destWebpPath);
    await fs.rm(path.join(bookDest, relPath), { force: true });
    converted.set(relPath, webpRel);
    return webpRel;
  }

  for (const ch of cfg.characters || []) {
    if (ch.avatar) ch.avatar = await convertRef(ch.avatar);
  }
  for (const sc of cfg.scenes || []) {
    if (sc.worldAvatars && typeof sc.worldAvatars === 'object') {
      if (Array.isArray(sc.worldAvatars)) {
        for (let i = 0; i < sc.worldAvatars.length; i++) {
          const item = sc.worldAvatars[i];
          if (typeof item === 'string') sc.worldAvatars[i] = await convertRef(item);
          else if (item?.avatar) item.avatar = await convertRef(item.avatar);
        }
      } else {
        for (const [k, v] of Object.entries(sc.worldAvatars)) {
          if (typeof v === 'string') sc.worldAvatars[k] = await convertRef(v);
        }
      }
    }
    for (const t of sc.targets || []) {
      if (t.avatar) t.avatar = await convertRef(t.avatar);
    }
    for (const line of sc.storyIntro?.lines || []) {
      if (line.avatar) line.avatar = await convertRef(line.avatar);
    }
  }
}

async function dirStats(dir) {
  let count = 0;
  let bytes = 0;
  async function walk(d) {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else {
        count++;
        bytes += (await fs.stat(p)).size;
      }
    }
  }
  await walk(dir);
  return { count, bytes };
}

function extractStaticRelativeImports(code) {
  const imports = new Set();
  const fromRe = /^\s*(?:import|export)\s+[\s\S]*?\bfrom\s+['"](\.\.?\/[^'"]+)['"]/gm;
  const sideEffectRe = /^\s*import\s+['"](\.\.?\/[^'"]+)['"]/gm;
  for (const re of [fromRe, sideEffectRe]) {
    for (const match of code.matchAll(re)) {
      imports.add(match[1]);
    }
  }
  return [...imports];
}

async function buildPages() {
  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(OUT_DIR, { recursive: true });

  // 1) Web-App kopieren (index.html wird nach dem Bücher-Scan mit Versions-Metatags geschrieben)
  const webSrc = path.join(PROJECT_ROOT, 'src', 'web');
  let rawIndexHtml = '';
  const copiedWebJs = [];
  for (const entry of await fs.readdir(webSrc, { withFileTypes: true })) {
    const s = path.join(webSrc, entry.name);
    const d = path.join(OUT_DIR, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'preview' || entry.name === 'previews') continue;
      await copyDirFiltered(s, d);
    } else if (entry.name === 'index.html') {
      rawIndexHtml = await fs.readFile(s, 'utf8');
    } else if (entry.name === 'editor.js') {
      // Studio-Editor wird in der statischen PWA nicht benötigt (nur lokal im Studio-Modus dynamisch geladen)
      continue;
    } else {
      await fs.copyFile(s, d);
      if (entry.name.endsWith('.js')) copiedWebJs.push(entry.name);
    }
  }

  // 1b) Optionale Entwurfs-Vorschauen (previews/<slug>/ nur bei explizitem Opt-in, nie im SW-Precache)
  const previewsDir = path.join(PROJECT_ROOT, 'previews');
  const includePreviews =
    process.argv.includes('--include-previews') ||
    process.env.INCLUDE_PREVIEWS === '1' ||
    (await exists(path.join(previewsDir, 'PUBLISH')));
  if (includePreviews && (await exists(previewsDir))) {
    for (const entry of await fs.readdir(previewsDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        await copyDirFiltered(path.join(previewsDir, entry.name), path.join(OUT_DIR, 'preview', entry.name));
      }
    }
  }

  // 2) Alle Bücher schlank nach dist/pages/books/<id>/ kopieren & Precache-Liste sammeln
  const booksMeta = [];
  let totalScenes = 0;
  const precacheUrls = new Set([
    './',
    './index.html',
    './styles.css',
    './updates.js',
    './progression.js',
    './intro-comic.js',
    './story-intro.js',
    './tutorial-coach.js',
    './qa-mode.js',
    './nav-history.js',
    './boss-logic.js',
    './boss-mode.js',
    './app.js',
    './viewer.js',
    './static-mode.json',
    './manifest.webmanifest',
    './icons/icon-192.png',
    './icons/icon-512.png'
  ]);
  for (let i = 1; i <= 4; i++) {
    const rel = `assets/intro/panel-${i}.webp`;
    if (await exists(path.join(OUT_DIR, rel))) {
      precacheUrls.add(`./${rel}`);
    }
    const voiceRel = `assets/intro/voice-${i}.mp3`;
    if (await exists(path.join(OUT_DIR, voiceRel))) {
      precacheUrls.add(`./${voiceRel}`);
    }
  }

  const discoveredBooks = await discoverBooks(PROJECT_ROOT);
  const DEFAULT_BOOK = discoveredBooks[0]?.id || 'herr-niemand-tutorial';

  for (const bookEntry of discoveredBooks) {
    const bookId = bookEntry.id;
    const bookSrc = bookEntry.dir;
    const cfg = structuredClone(bookEntry.config);
    const bookDest = path.join(OUT_DIR, 'books', bookId);
    await fs.mkdir(bookDest, { recursive: true });

    const assetsDest = path.join(bookDest, 'assets');
    await copyDirFiltered(path.join(bookSrc, 'assets'), assetsDest);

    if (cfg.cover?.image) {
      const srcCoverPath = path.join(bookSrc, cfg.cover.image);
      const webCoverRel = 'assets/cover.webp';
      const webCoverDest = path.join(bookDest, webCoverRel);
      await generateWebCover(srcCoverPath, webCoverDest);
      if (cfg.cover.image !== webCoverRel) {
        await fs.rm(path.join(bookDest, cfg.cover.image), { force: true });
      }
      cfg.cover.image = webCoverRel;
    }

    await optimizeBookAvatars(bookSrc, bookDest, cfg);

    const scenesMeta = [];
    let totalMainTargets = 0;
    for (const sc of cfg.scenes || []) {
      const contentHash = await computeSceneContentHash(bookDest, sc);
      sc.contentHash = contentHash;
      if (!sc.secretBonus) {
        scenesMeta.push({ id: sc.id, title: sc.title || sc.id, contentHash });
        totalMainTargets += Array.isArray(sc.targets) ? sc.targets.length : 0;
      }
    }

    await fs.writeFile(path.join(bookDest, 'book.config.json'), `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');

    const basePrefix = `./books/${encodeURIComponent(bookId)}`;
    booksMeta.push({
      id: bookId,
      order: Number.isFinite(Number(cfg.meta?.order)) ? Number(cfg.meta.order) : 99,
      isTutorial: Boolean(cfg.meta?.isTutorial),
      hasBoss: Boolean((cfg.scenes || []).some((s) => s?.secretBonus && s?.boss)),
      title: cfg.meta?.title || bookId,
      subtitle: cfg.meta?.subtitle || '',
      badgeText: cfg.cover?.badgeText || '',
      cover: cfg.cover?.image ? `${basePrefix}/${cfg.cover.image}` : '',
      coverLayout: cfg.cover?.layout || 'full',
      sceneCount: scenesMeta.length,
      totalTargets: totalMainTargets,
      scenes: scenesMeta
    });
    totalScenes += scenesMeta.length;

    precacheUrls.add(`${basePrefix}/book.config.json`);
    if (cfg.cover?.image) precacheUrls.add(`${basePrefix}/${cfg.cover.image}`);
    for (const ch of cfg.characters || []) {
      if (ch.avatar) precacheUrls.add(`${basePrefix}/${ch.avatar}`);
    }
    for (const sc of cfg.scenes || []) {
      if (sc.thumb && (await exists(path.join(bookDest, sc.thumb)))) {
        precacheUrls.add(`${basePrefix}/${sc.thumb}`);
      }
      if (sc.revealImage && (await exists(path.join(bookDest, sc.revealImage)))) {
        precacheUrls.add(`${basePrefix}/${sc.revealImage}`);
      }
      if (sc.worldAvatars && typeof sc.worldAvatars === 'object') {
        const vals = Array.isArray(sc.worldAvatars)
          ? sc.worldAvatars.map((item) => (typeof item === 'string' ? item : item?.avatar))
          : Object.values(sc.worldAvatars);
        for (const rel of vals) {
          if (rel && (await exists(path.join(bookDest, rel)))) {
            precacheUrls.add(`${basePrefix}/${rel}`);
          }
        }
      }
      for (const t of sc.targets || []) {
        if (t.avatar && (await exists(path.join(bookDest, t.avatar)))) {
          precacheUrls.add(`${basePrefix}/${t.avatar}`);
        }
      }
      for (const line of sc.storyIntro?.lines || []) {
        if (line.avatar && (await exists(path.join(bookDest, line.avatar)))) {
          precacheUrls.add(`${basePrefix}/${line.avatar}`);
        }
        if (line.audio && (await exists(path.join(bookDest, line.audio)))) {
          precacheUrls.add(`${basePrefix}/${line.audio}`);
        }
      }
    }
  }

  // 3) Versionierung, index.html, static-mode.json & version.json
  const now = new Date();
  const builtAt = now.toISOString();
  const pad = (n) => String(n).padStart(2, '0');
  const appVersion = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}-s${totalScenes}`;

  const taggedIndexHtml = rawIndexHtml.replace(
    '</head>',
    `  <meta name="wimmelbuch-mode" content="static">\n  <meta name="wimmelbuch-version" content="${appVersion}">\n  <meta name="wimmelbuch-built-at" content="${builtAt}">\n</head>`
  );
  await fs.writeFile(path.join(OUT_DIR, 'index.html'), taggedIndexHtml, 'utf8');

  await fs.writeFile(
    path.join(OUT_DIR, 'static-mode.json'),
    JSON.stringify({
      static: true,
      multiBook: true,
      defaultBook: DEFAULT_BOOK,
      books: booksMeta,
      totalScenes,
      version: appVersion,
      builtAt
    }, null, 2),
    'utf8'
  );

  await fs.writeFile(
    path.join(OUT_DIR, 'version.json'),
    JSON.stringify({
      version: appVersion,
      builtAt,
      defaultBook: DEFAULT_BOOK,
      totalScenes,
      books: booksMeta
    }, null, 2),
    'utf8'
  );

  // 4) PWA-Icons (192x192 & 512x512)
  const iconSrc = path.join(PROJECT_ROOT, 'books', DEFAULT_BOOK, 'assets', 'characters', 'niemand-avatar.png');
  const iconsDir = path.join(OUT_DIR, 'icons');
  await fs.mkdir(iconsDir, { recursive: true });
  await sharp(iconSrc).resize(192, 192, { fit: 'cover' }).png().toFile(path.join(iconsDir, 'icon-192.png'));
  await sharp(iconSrc).resize(512, 512, { fit: 'cover' }).png().toFile(path.join(iconsDir, 'icon-512.png'));

  // 5) Web-App-Manifest
  await fs.writeFile(
    path.join(OUT_DIR, 'manifest.webmanifest'),
    JSON.stringify({
      name: 'Herr Niemand – Wimmelbücher',
      short_name: 'Herr Niemand',
      description: 'Interaktive Wimmelbücher – auch offline im Vollbild spielbar.',
      lang: 'de',
      display: 'standalone',
      orientation: 'any',
      start_url: './',
      scope: './',
      theme_color: '#7F1D1D',
      background_color: '#0f172a',
      icons: [
        { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
        { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
      ]
    }, null, 2),
    'utf8'
  );

  // 5b) Sicherstellen, dass jeder statische relative ESM-Import der PWA-Laufzeit existiert und in PRECACHE_URLS steht
  for (const jsFile of copiedWebJs) {
    const jsPath = path.join(OUT_DIR, jsFile);
    const code = await fs.readFile(jsPath, 'utf8');
    for (const relImport of extractStaticRelativeImports(code)) {
      const normalized = path.posix.normalize(path.posix.join(path.posix.dirname(jsFile), relImport));
      const precacheEntry = normalized.startsWith('./') ? normalized : `./${normalized}`;
      const targetPath = path.join(OUT_DIR, normalized);
      if (!(await exists(targetPath))) {
        throw new Error(`PWA-Build-Fehler: Statischer Import "${relImport}" aus "${jsFile}" fehlt in dist/pages/.`);
      }
      if (!precacheUrls.has(precacheEntry)) {
        throw new Error(
          `PWA-Build-Fehler: Statischer Import "${relImport}" aus "${jsFile}" fehlt in PRECACHE_URLS (${precacheEntry}).`
        );
      }
    }
  }

  // 6) Service Worker (Network-First für App-Shell & Configs, Network-Only für version.json, Cache-First für Bilder + Periodic Background Sync)
  const swSource = `const APP_VERSION = ${JSON.stringify(appVersion)};
const CACHE_NAME = 'wimmelbuch-pwa-' + APP_VERSION;
const NOTIFY_STATE_CACHE = 'wimmelbuch-notify-state-v1';
const LAST_NOTIFIED_KEY = './__last_notified_version';
const PRECACHE_URLS = ${JSON.stringify([...precacheUrls], null, 2)};

function isNetworkFirstRequest(req, url) {
  if (req.mode === 'navigate') return true;
  const p = url.pathname.toLowerCase();
  return (
    p.endsWith('.html') ||
    p.endsWith('.js') ||
    p.endsWith('.css') ||
    p.endsWith('/static-mode.json') ||
    p.endsWith('/book.config.json') ||
    p.endsWith('/manifest.webmanifest')
  );
}

async function checkRemoteUpdateInBackground() {
  try {
    const res = await fetch('./version.json?ts=' + Date.now(), { cache: 'no-store' });
    if (!res || !res.ok) return;
    const remote = await res.json();
    if (!remote || !remote.version || remote.version === APP_VERSION) return;

    const stateCache = await caches.open(NOTIFY_STATE_CACHE);
    const prevHit = await stateCache.match(LAST_NOTIFIED_KEY);
    const prevVersion = prevHit ? await prevHit.text() : '';
    if (prevVersion === remote.version) return;

    await stateCache.put(LAST_NOTIFIED_KEY, new Response(remote.version));

    const total = Number(remote.totalScenes) > 0 ? ' (' + remote.totalScenes + ' Welten)' : '';
    await self.registration.showNotification('Wimmelbuch Studio · Update' + total, {
      body: 'Neue Inhalte im Wimmelbuch verfügbar – jetzt entdecken!',
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: 'wimmelbuch-update',
      data: { url: './', version: remote.version }
    });
    if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
      await self.navigator.setAppBadge(1).catch(() => {});
    }
  } catch {
    // Offline oder fehlende Benachrichtigungsberechtigung still ignorieren
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE_URLS.map(async (url) => {
            const res = await fetch(new Request(url, { cache: 'reload' }));
            if (res && res.ok) {
              await cache.put(url, res);
            }
          })
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== NOTIFY_STATE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'wimmelbuch-version-check') {
    event.waitUntil(checkRemoteUpdateInBackground());
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(
    (async () => {
      if (self.navigator && typeof self.navigator.clearAppBadge === 'function') {
        await self.navigator.clearAppBadge().catch(() => {});
      }
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of list) {
        if ('focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/preview/')) return;

  if (url.pathname.endsWith('/version.json')) {
    event.respondWith(fetch(req, { cache: 'no-store' }));
    return;
  }

  if (isNetworkFirstRequest(req, url)) {
    const cacheKey = req.mode === 'navigate' ? './index.html' : req;
    event.respondWith(
      fetch(new Request(req, { cache: 'no-cache' }))
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(cacheKey, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined))
        )
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
`;
  await fs.writeFile(path.join(OUT_DIR, 'sw.js'), swSource, 'utf8');

  // 7) .nojekyll für GitHub Pages
  await fs.writeFile(path.join(OUT_DIR, '.nojekyll'), '', 'utf8');

  const stats = await dirStats(OUT_DIR);
  console.log(`ERFOLG: GitHub-Pages-PWA erstellt (${stats.count} Dateien, ${(stats.bytes / 1024 / 1024).toFixed(2)} MB):`);
  console.log(`  ${OUT_DIR}`);
}

buildPages().catch((err) => {
  console.error(err);
  process.exit(1);
});
