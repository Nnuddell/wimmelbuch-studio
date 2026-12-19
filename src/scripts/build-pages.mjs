import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const OUT_DIR = path.join(PROJECT_ROOT, 'dist', 'pages');

const BOOKS = ['herr-niemand-weltreise', 'herr-niemand', 'wo-steckt-leo'];
const DEFAULT_BOOK = 'herr-niemand-weltreise';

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
      if (entry.name === 'base.png' || entry.name === 'niemand-sheet.png' || entry.name.endsWith('.tmp.png')) {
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

async function buildPages() {
  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(OUT_DIR, { recursive: true });

  // 1) Web-App kopieren
  const webSrc = path.join(PROJECT_ROOT, 'src', 'web');
  for (const entry of await fs.readdir(webSrc, { withFileTypes: true })) {
    const s = path.join(webSrc, entry.name);
    const d = path.join(OUT_DIR, entry.name);
    if (entry.isDirectory()) await copyDirFiltered(s, d);
    else if (entry.name === 'index.html') {
      const html = await fs.readFile(s, 'utf8');
      const tagged = html.replace('</head>', '  <meta name="wimmelbuch-mode" content="static">\n</head>');
      await fs.writeFile(d, tagged, 'utf8');
    } else await fs.copyFile(s, d);
  }

  // 2) Alle Bücher schlank nach dist/pages/books/<id>/ kopieren & Precache-Liste sammeln
  const booksMeta = [];
  const precacheUrls = new Set([
    './',
    './index.html',
    './styles.css',
    './app.js',
    './viewer.js',
    './static-mode.json',
    './manifest.webmanifest',
    './icons/icon-192.png',
    './icons/icon-512.png'
  ]);

  for (const bookId of BOOKS) {
    const bookSrc = path.join(PROJECT_ROOT, 'books', bookId);
    const cfgPath = path.join(bookSrc, 'book.config.json');
    const cfg = JSON.parse(await fs.readFile(cfgPath, 'utf8'));
    const bookDest = path.join(OUT_DIR, 'books', bookId);
    await fs.mkdir(bookDest, { recursive: true });
    await fs.copyFile(cfgPath, path.join(bookDest, 'book.config.json'));

    const assetsDest = path.join(bookDest, 'assets');
    await copyDirFiltered(path.join(bookSrc, 'assets'), assetsDest);

    booksMeta.push({ id: bookId, title: cfg.meta?.title || bookId });

    const basePrefix = `./books/${encodeURIComponent(bookId)}`;
    precacheUrls.add(`${basePrefix}/book.config.json`);
    if (cfg.cover?.image) precacheUrls.add(`${basePrefix}/${cfg.cover.image}`);
    for (const ch of cfg.characters || []) {
      if (ch.avatar) precacheUrls.add(`${basePrefix}/${ch.avatar}`);
    }
    for (const sc of cfg.scenes || []) {
      if (sc.thumb && (await exists(path.join(bookDest, sc.thumb)))) {
        precacheUrls.add(`${basePrefix}/${sc.thumb}`);
      }
      for (const t of sc.targets || []) {
        if (t.avatar && (await exists(path.join(bookDest, t.avatar)))) {
          precacheUrls.add(`${basePrefix}/${t.avatar}`);
        }
      }
    }
  }

  // 3) static-mode.json (Multi-Book)
  const builtAt = new Date().toISOString();
  await fs.writeFile(
    path.join(OUT_DIR, 'static-mode.json'),
    JSON.stringify({
      static: true,
      multiBook: true,
      defaultBook: DEFAULT_BOOK,
      books: booksMeta,
      builtAt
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
      name: 'Herr Niemand 2.0 – Wimmelbuch',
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

  // 6) Service Worker (App-Shell + Configs/Cover/Avatare/Thumbs precached; Kacheln cache-first on demand)
  const cacheVersion = `wimmelbuch-pwa-${Date.now()}`;
  const swSource = `const CACHE_NAME = ${JSON.stringify(cacheVersion)};
const PRECACHE_URLS = ${JSON.stringify([...precacheUrls], null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html'))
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
