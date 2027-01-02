import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { computeSceneContentHash } from './scene-hash.mjs';
import { discoverBooks } from './discover-books.mjs';

export async function computeFileContentHash(filePath) {
  const data = await fs.readFile(filePath);
  return createHash('sha256').update(data).digest('hex').slice(0, 12);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function parseBuildArgs(argv) {
  let channel = 'prod';
  let outDir = path.join(PROJECT_ROOT, 'dist', 'pages');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--channel' && argv[i + 1]) {
      const val = String(argv[++i]).trim().toLowerCase();
      if (val !== 'prod' && val !== 'dev') {
        throw new Error(`Ungültiger --channel "${val}" (erlaubt: prod, dev).`);
      }
      channel = val;
    } else if (argv[i] === '--out' && argv[i + 1]) {
      outDir = path.resolve(PROJECT_ROOT, argv[++i]);
    }
  }
  return { channel, outDir, isDev: channel === 'dev' };
}

const BUILD_OPTS = parseBuildArgs(process.argv.slice(2));
const OUT_DIR = BUILD_OPTS.outDir;

export const DEV_ONLY_WEB_FILES = new Set([
  'qa-mode.js',
  'viewer-3d.js'
]);

export const HUB3D_WEB_FILES = new Set([
  'apartment-3d.js',
  'apartment-3d-env.js',
  'apartment-bookshelf-3d.js',
  'apartment-collectibles-3d.js',
  'trophy-inspector-3d.js',
  'collectibles-ui.js',
  'hub3d-options-ui.js'
]);

export const PROD_VENDOR_THREE_FILES = new Set([
  'vendor/three/three.core.js',
  'vendor/three/three.module.js',
  'vendor/three/addons/libs/meshopt_decoder.module.js',
  'vendor/three/addons/loaders/GLTFLoader.js',
  'vendor/three/addons/utils/BufferGeometryUtils.js',
  'vendor/three/addons/utils/SkeletonUtils.js'
]);

export const DEV_ONLY_ROOM_HUB_FILES = new Set([
  'trophies-s2.glb'
]);

async function writePwaIcon(iconSrc, destPath, size, isDev) {
  const base = sharp(iconSrc).resize(size, size, { fit: 'cover' });
  if (!isDev) {
    await base.png().toFile(destPath);
    return;
  }
  const badgeW = Math.round(size * 0.62);
  const badgeH = Math.round(size * 0.28);
  const fontSize = Math.round(size * 0.175);
  const radius = Math.round(size * 0.055);
  const pad = Math.round(size * 0.05);
  const svgOverlay = Buffer.from(
    `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect x="${size - badgeW - pad}" y="${size - badgeH - pad}" width="${badgeW}" height="${badgeH}" rx="${radius}" fill="#d97706" stroke="#ffffff" stroke-width="${Math.max(2, Math.round(size * 0.016))}"/>` +
      `<text x="${size - pad - badgeW / 2}" y="${size - pad - badgeH / 2 + fontSize * 0.35}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="${fontSize}" fill="#ffffff" letter-spacing="1">DEV</text>` +
    `</svg>`
  );
  await base.composite([{ input: svgOverlay, top: 0, left: 0 }]).png().toFile(destPath);
}

async function writeMaskablePwaIcon(iconSrc, destPath, size, isDev) {
  const innerSize = Math.round(size * 0.78);
  const innerBuf = await sharp(iconSrc)
    .resize(innerSize, innerSize, { fit: 'cover' })
    .png()
    .toBuffer();
  const composites = [{ input: innerBuf, gravity: 'center' }];
  if (isDev) {
    const badgeW = Math.round(size * 0.44);
    const badgeH = Math.round(size * 0.15);
    const fontSize = Math.round(size * 0.1);
    const radius = Math.round(size * 0.04);
    const x = Math.round((size - badgeW) / 2);
    const y = Math.round(size * 0.66);
    const svgOverlay = Buffer.from(
      `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">` +
        `<rect x="${x}" y="${y}" width="${badgeW}" height="${badgeH}" rx="${radius}" fill="#d97706" stroke="#ffffff" stroke-width="${Math.max(2, Math.round(size * 0.014))}"/>` +
        `<text x="${x + badgeW / 2}" y="${y + badgeH / 2 + fontSize * 0.35}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="${fontSize}" fill="#ffffff" letter-spacing="1">DEV</text>` +
      `</svg>`
    );
    composites.push({ input: svgOverlay, top: 0, left: 0 });
  }
  await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: 255, g: 255, b: 255, alpha: 1 }
    }
  })
    .composite(composites)
    .png()
    .toFile(destPath);
}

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
  const hasGlb = entries.some((e) => !e.isDirectory() && e.name.toLowerCase().endsWith('.glb'));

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
      if (entry.name === 'scene.png' && (hasTilesDir || hasGlb)) {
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

export function stripChannelOnlyHtml(html, { isDev = false, includeStudio = false } = {}) {
  let out = String(html || '');
  const processGroup = (group, keep) => {
    const blockRe = new RegExp(
      `[ \\t]*<!--\\s*${group}:START:([\\w-]+)\\s*-->([\\s\\S]*?)<!--\\s*${group}:END:\\1\\s*-->[ \\t]*\\r?\\n?`,
      'g'
    );
    out = out.replace(blockRe, (_, _name, inner) => (keep ? inner : ''));
  };
  processGroup('STUDIO-ONLY', includeStudio);
  processGroup('DEV-ONLY', isDev);
  out = out.replace(/\n{3,}/g, '\n\n');
  return out;
}

export function rewriteCssPartialUrls(cssText, partialDir, entryDir) {
  const relDir = path.posix.relative(
    entryDir.split(path.sep).join('/'),
    partialDir.split(path.sep).join('/')
  );
  if (!relDir || relDir === '.') return cssText;
  return String(cssText || '').replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (full, quote, rawUrl) => {
    const trimmed = rawUrl.trim();
    if (/^(?:data:|https?:|#|\/)/i.test(trimmed)) return full;
    const resolved = path.posix.normalize(path.posix.join(relDir, trimmed));
    const outUrl = resolved.startsWith('.') ? resolved : `./${resolved}`;
    return `url(${quote}${outUrl}${quote})`;
  });
}

export async function bundleCssImports(cssEntryPath, { exclude = [] } = {}) {
  const dir = path.dirname(cssEntryPath);
  const raw = await fs.readFile(cssEntryPath, 'utf8');
  const excludeSet = new Set(Array.isArray(exclude) ? exclude : []);
  const importRe = /^[ \t]*@import\s+['"](\.\/[^'"]+\.css)['"]\s*;\s*$/gm;
  const chunks = [];
  let lastIndex = 0;
  for (const match of raw.matchAll(importRe)) {
    const before = raw.slice(lastIndex, match.index);
    if (before.trim()) chunks.push(before.trimEnd());
    const relImport = match[1];
    if (excludeSet.has(relImport)) {
      lastIndex = match.index + match[0].length;
      continue;
    }
    const targetPath = path.resolve(dir, relImport);
    const relCheck = path.relative(dir, targetPath);
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
      throw new Error(`Ungültiger CSS-Import außerhalb von src/web/: ${relImport}`);
    }
    const partial = rewriteCssPartialUrls(
      await fs.readFile(targetPath, 'utf8'),
      path.dirname(targetPath),
      dir
    );
    chunks.push(`/* === ${relImport} === */\n${partial.trimEnd()}`);
    lastIndex = match.index + match[0].length;
  }
  const tail = raw.slice(lastIndex);
  if (tail.trim()) chunks.push(tail.trimEnd());
  return `${chunks.join('\n\n')}\n`;
}

async function buildPages() {
  const { channel, isDev } = BUILD_OPTS;
  await fs.rm(OUT_DIR, { recursive: true, force: true });
  await fs.mkdir(OUT_DIR, { recursive: true });

  // 1) Web-App kopieren (index.html wird nach dem Bücher-Scan mit Versions-Metatags geschrieben)
  const webSrc = path.join(PROJECT_ROOT, 'src', 'web');
  let rawIndexHtml = '';
  const copiedWebJs = [];
  const copiedVendorJs = [];
  for (const entry of await fs.readdir(webSrc, { withFileTypes: true })) {
    const s = path.join(webSrc, entry.name);
    const d = path.join(OUT_DIR, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'preview' || entry.name === 'previews' || entry.name === 'styles') continue;
      if (entry.name === 'vendor') {
        if (isDev) {
          const copied = await copyDirFiltered(s, d, entry.name);
          for (const rel of copied) {
            if (rel.endsWith('.js')) copiedVendorJs.push(rel);
          }
        } else {
          for (const relPosix of PROD_VENDOR_THREE_FILES) {
            const srcFile = path.join(webSrc, ...relPosix.split('/'));
            const destFile = path.join(OUT_DIR, ...relPosix.split('/'));
            await fs.mkdir(path.dirname(destFile), { recursive: true });
            await fs.copyFile(srcFile, destFile);
            copiedVendorJs.push(relPosix);
          }
        }
        continue;
      }
      const copied = await copyDirFiltered(s, d, entry.name);
      for (const rel of copied) {
        if (rel.endsWith('.js')) copiedWebJs.push(rel);
      }
    } else if (entry.name === 'index.html') {
      rawIndexHtml = stripChannelOnlyHtml(await fs.readFile(s, 'utf8'), { isDev, includeStudio: false });
    } else if (entry.name === 'styles.css') {
      const bundledCss = await bundleCssImports(s, {
        exclude: isDev ? [] : ['./styles/09-editor-qa.css']
      });
      await fs.writeFile(d, bundledCss, 'utf8');
    } else if (entry.name === 'editor.js') {
      // Studio-Editor wird in der statischen PWA nicht benötigt (nur lokal im Studio-Modus dynamisch geladen)
      continue;
    } else if (DEV_ONLY_WEB_FILES.has(entry.name) && !isDev) {
      // Prüf-Modus & eingefrorener 3D-Archiv-Viewer werden im PROD-Kanal strikt nicht ausgeliefert
      continue;
    } else {
      await fs.copyFile(s, d);
      if (entry.name.endsWith('.js')) copiedWebJs.push(entry.name);
    }
  }
  if (!isDev) {
    for (const devHubFile of DEV_ONLY_ROOM_HUB_FILES) {
      await fs.rm(path.join(OUT_DIR, 'assets', 'room-hub', devHubFile), { force: true });
    }
    await fs.rm(path.join(OUT_DIR, 'assets', 'trophies', 's2'), { recursive: true, force: true });
  }

  // 2) Alle Bücher schlank nach dist/pages/books/<id>/ kopieren & Precache-Liste sammeln
  //    WICHTIG: Dynamische Hub3D-Module & vendor/three/* liegen NICHT in PRECACHE_URLS
  //    (2D-Geräte laden 0 KB 3D-Engine), sondern werden für 3D-Geräte in MEDIA_CACHE v2 gehalten.
  const hub3dRuntimeUrls = new Set([
    ...[...HUB3D_WEB_FILES].map((f) => `./${f}`),
    ...copiedVendorJs.map((p) => `./${p}`),
    ...(isDev ? ['./viewer-3d.js'] : [])
  ]);

  const booksMeta = [];
  let totalScenes = 0;
  const precacheUrls = new Set([
    './',
    './index.html',
    './styles.css',
    './storage.js',
    './utils/html.js',
    './audio.js',
    './fullscreen.js',
    './overlay-manager.js',
    './confirm-modal.js',
    './settings-actions.js',
    './settings-backup-ui.js',
    './hub3d-controller.js',
    './boss-controller.js',
    './updates.js',
    './progression.js',
    './intro-comic.js',
    './story-intro.js',
    './season2-mechanics.js',
    './tutorial-coach.js',
    ...(isDev ? ['./qa-mode.js'] : []),
    './nav-history.js',
    './bookshelf-ui.js',
    './book-reader-ui.js',
    './room-tour.js',
    './boss-logic.js',
    './boss-mode.js',
    './app.js',
    './viewer.js',
    './static-mode.json',
    './manifest.webmanifest',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-192.png',
    './icons/icon-maskable-512.png'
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

  // Regal- & Sammelbild-Assets: Wohnung + Staffel I überall, Staffel II strikt NUR in DEV
  if (!isDev) {
    await fs.rm(path.join(OUT_DIR, 'assets', 'shelf', 'season2-spines.webp'), { force: true });
  }
  for (const shelfAsset of ['apartment-bg.webp', 'apartment-bg-mobile.webp', 'season1-spines.webp', ...(isDev ? ['season2-spines.webp'] : [])]) {
    const shelfRel = `assets/shelf/${shelfAsset}`;
    if (await exists(path.join(OUT_DIR, shelfRel))) {
      precacheUrls.add(`./${shelfRel}`);
    }
  }
  for (const tourAsset of ['door-poster-mobile.webp', 'door-poster-desktop.webp', 'sit-bg-desktop.webp', 'sit-bg-mobile.webp']) {
    const tourRel = `assets/room-tour/${tourAsset}`;
    if (await exists(path.join(OUT_DIR, tourRel))) {
      precacheUrls.add(`./${tourRel}`);
    }
  }

  const mediaVersions = {};
  const bootMediaVersions = {};
  const hubDir = path.join(OUT_DIR, 'assets', 'room-hub');
  if (await exists(hubDir)) {
    const hubEntries = await fs.readdir(hubDir, { withFileTypes: true });
    for (const entry of hubEntries) {
      if (!entry.isFile()) continue;
      const rel = `./assets/room-hub/${entry.name}`;
      const hash = await computeFileContentHash(path.join(hubDir, entry.name));
      mediaVersions[rel] = hash;
      bootMediaVersions[rel] = hash;
    }
  }
  for (const seasonSub of isDev ? ['s1', 's2'] : ['s1']) {
    const trophyDir = path.join(OUT_DIR, 'assets', 'trophies', seasonSub);
    if (!(await exists(trophyDir))) continue;
    const entries = await fs.readdir(trophyDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.webp')) continue;
      const rel = `./assets/trophies/${seasonSub}/${entry.name}`;
      const hash = await computeFileContentHash(path.join(trophyDir, entry.name));
      mediaVersions[rel] = hash;
      bootMediaVersions[rel] = hash;
      precacheUrls.add(`${rel}?v=${hash}`);
    }
  }

  const discoveredBooks = (await discoverBooks(PROJECT_ROOT)).filter((b) => isDev || !b.config?.meta?.devOnly);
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

    const basePrefix = `./books/${encodeURIComponent(bookId)}`;
    const scenesMeta = [];
    const lootTrophies = [];
    let totalMainTargets = 0;
    for (const sc of cfg.scenes || []) {
      const contentHash = await computeSceneContentHash(bookDest, sc);
      sc.contentHash = contentHash;
      for (const line of sc.storyIntro?.lines || []) {
        if (line?.audio) {
          const audioPath = path.join(bookDest, line.audio);
          if (await exists(audioPath)) {
            const audioHash = await computeFileContentHash(audioPath);
            line.audioHash = audioHash;
            mediaVersions[`${basePrefix}/${line.audio}`] = audioHash;
          }
        }
      }
      if (!sc.secretBonus) {
        scenesMeta.push({ id: sc.id, title: sc.title || sc.id, contentHash });
        const targets = Array.isArray(sc.targets) ? sc.targets : [];
        totalMainTargets += targets.length;
        for (const t of targets) {
          if (t?.lootTrophy?.id && t?.lootTrophy?.name) {
            lootTrophies.push({
              sceneId: sc.id,
              worldTitle: sc.title || sc.id,
              id: String(t.lootTrophy.id),
              name: String(t.lootTrophy.name),
              rarity: String(t.lootTrophy.rarity || 'Legendär (wertlos)'),
              emoji: String(t.lootTrophy.emoji || '🎁'),
              flavor: String(t.lootTrophy.flavor || '')
            });
          }
        }
      }
    }

    await fs.writeFile(path.join(bookDest, 'book.config.json'), `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
    booksMeta.push({
      id: bookId,
      season: Number.isFinite(Number(cfg.meta?.season)) ? Number(cfg.meta.season) : 1,
      seasonTitle: cfg.meta?.seasonTitle || '',
      order: Number.isFinite(Number(cfg.meta?.order)) ? Number(cfg.meta.order) : 99,
      isTutorial: Boolean(cfg.meta?.isTutorial),
      hasBoss: Boolean((cfg.scenes || []).some((s) => s?.secretBonus && s?.boss)),
      title: cfg.meta?.title || bookId,
      subtitle: cfg.meta?.subtitle || '',
      badgeText: cfg.cover?.badgeText || '',
      cover: cfg.cover?.image ? `${basePrefix}/${cfg.cover.image}` : '',
      coverLayout: cfg.cover?.layout || 'full',
      primaryColor: cfg.theme?.primaryColor || '#881337',
      accentColor: cfg.theme?.accentColor || '#D97706',
      paperColor: cfg.theme?.paperColor || '#FAF8F3',
      spineTitle: cfg.cover?.spineTitle || cfg.meta?.title || bookId,
      spineTag: cfg.cover?.spineTag || '',
      author: cfg.meta?.author || '',
      devOnly: Boolean(cfg.meta?.devOnly),
      sceneCount: scenesMeta.length,
      totalTargets: totalMainTargets,
      scenes: scenesMeta,
      ...(lootTrophies.length > 0 ? { lootTrophies } : {})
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
      }
    }
  }

  // 3) Versionierung, index.html, static-mode.json & version.json
  const now = new Date();
  const builtAt = now.toISOString();
  const pad = (n) => String(n).padStart(2, '0');
  const rawVersion = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}-s${totalScenes}`;
  const appVersion = isDev ? `dev-${rawVersion}` : rawVersion;

  const taggedIndexHtml = rawIndexHtml
    .replace(
      '<title>Wimmelbuch Studio</title>',
      () =>
        `<title>Wimmelbuch Studio</title>\n  <meta name="wimmelbuch-mode" content="static">\n  <meta name="wimmelbuch-channel" content="${channel}">\n  <meta name="wimmelbuch-version" content="${appVersion}">\n  <meta name="wimmelbuch-built-at" content="${builtAt}">`
    )
    .replace(
      '</head>',
      () => `  <script>window.__WIMMEL_MEDIA_VERSIONS__=${JSON.stringify(bootMediaVersions)};</script>\n</head>`
    );
  await fs.writeFile(path.join(OUT_DIR, 'index.html'), taggedIndexHtml, 'utf8');

  await fs.writeFile(
    path.join(OUT_DIR, 'static-mode.json'),
    JSON.stringify({
      static: true,
      channel,
      multiBook: true,
      defaultBook: DEFAULT_BOOK,
      books: booksMeta,
      mediaVersions,
      totalScenes,
      version: appVersion,
      builtAt
    }, null, 2),
    'utf8'
  );

  await fs.writeFile(
    path.join(OUT_DIR, 'version.json'),
    JSON.stringify({
      channel,
      version: appVersion,
      builtAt,
      defaultBook: DEFAULT_BOOK,
      totalScenes,
      books: booksMeta,
      mediaVersions
    }, null, 2),
    'utf8'
  );

  // 4) PWA-Icons (192x192 & 512x512)
  const iconSrc = path.join(PROJECT_ROOT, 'books', DEFAULT_BOOK, 'assets', 'characters', 'niemand-avatar.png');
  const iconsDir = path.join(OUT_DIR, 'icons');
  await fs.mkdir(iconsDir, { recursive: true });
  await writePwaIcon(iconSrc, path.join(iconsDir, 'icon-192.png'), 192, isDev);
  await writePwaIcon(iconSrc, path.join(iconsDir, 'icon-512.png'), 512, isDev);
  await writeMaskablePwaIcon(iconSrc, path.join(iconsDir, 'icon-maskable-192.png'), 192, isDev);
  await writeMaskablePwaIcon(iconSrc, path.join(iconsDir, 'icon-maskable-512.png'), 512, isDev);

  // 5) Web-App-Manifest
  await fs.writeFile(
    path.join(OUT_DIR, 'manifest.webmanifest'),
    JSON.stringify({
      id: isDev ? '/wimmelbuch-studio-dev/' : '/wimmelbuch-studio/',
      name: isDev ? 'Herr Niemand – DEV Vorschau' : 'Herr Niemand – Wimmelbücher',
      short_name: isDev ? 'Niemand DEV' : 'Herr Niemand',
      description: 'Interaktive Wimmelbücher – auch offline im Vollbild spielbar.',
      lang: 'de',
      display: 'fullscreen',
      display_override: ['fullscreen', 'standalone'],
      orientation: 'any',
      start_url: './',
      scope: './',
      theme_color: isDev ? '#b45309' : '#201812',
      background_color: '#201812',
      icons: [
        { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: './icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
        { src: './icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
      ]
    }, null, 2),
    'utf8'
  );

  // 5b) Sicherstellen, dass jeder statische relative ESM-Import der 2D-/Core-App in PRECACHE_URLS steht
  //     und sämtliche dynamischen 3D-/Vendor-Module vollständig in dist/pages/ & HUB3D_RUNTIME_URLS liegen.
  const staticAppGraph = new Set();
  const importQueue = ['app.js'];
  while (importQueue.length > 0) {
    const relJs = importQueue.shift();
    if (staticAppGraph.has(relJs)) continue;
    staticAppGraph.add(relJs);
    const code = await fs.readFile(path.join(OUT_DIR, relJs), 'utf8');
    for (const relImport of extractStaticRelativeImports(code)) {
      const normalized = path.posix.normalize(path.posix.join(path.posix.dirname(relJs), relImport));
      const precacheEntry = normalized.startsWith('./') ? normalized : `./${normalized}`;
      if (!(await exists(path.join(OUT_DIR, normalized)))) {
        throw new Error(`PWA-Build-Fehler: Statischer Import "${relImport}" aus "${relJs}" fehlt in dist/pages/.`);
      }
      if (!precacheUrls.has(precacheEntry)) {
        throw new Error(
          `PWA-Build-Fehler: Statischer Core-Import "${relImport}" aus "${relJs}" fehlt in PRECACHE_URLS (${precacheEntry}).`
        );
      }
      if (!staticAppGraph.has(normalized)) importQueue.push(normalized);
    }
  }
  for (const dynUrl of hub3dRuntimeUrls) {
    if (precacheUrls.has(dynUrl)) {
      throw new Error(`PWA-Build-Fehler: Dynamisches 3D-/Vendor-Modul "${dynUrl}" darf nicht in PRECACHE_URLS stehen.`);
    }
  }
  for (const jsFile of [...copiedWebJs, ...copiedVendorJs]) {
    const jsPath = path.join(OUT_DIR, jsFile);
    const code = await fs.readFile(jsPath, 'utf8');
    for (const relImport of extractStaticRelativeImports(code)) {
      const normalized = path.posix.normalize(path.posix.join(path.posix.dirname(jsFile), relImport));
      const entry = normalized.startsWith('./') ? normalized : `./${normalized}`;
      const targetPath = path.join(OUT_DIR, normalized);
      if (!(await exists(targetPath))) {
        throw new Error(`PWA-Build-Fehler: Statischer Import "${relImport}" aus "${jsFile}" fehlt in dist/pages/.`);
      }
      if (!precacheUrls.has(entry) && !hub3dRuntimeUrls.has(entry)) {
        throw new Error(
          `PWA-Build-Fehler: Statischer Import "${relImport}" aus "${jsFile}" fehlt in PRECACHE_URLS und HUB3D_RUNTIME_URLS (${entry}).`
        );
      }
    }
  }

  // 6) Service Worker (Zweistufiger Cache: SHELL_CACHE wird bei Updates erneuert, MEDIA_CACHE für Kacheln/MP3/GLB bleibt erhalten)
  const cachePrefix = isDev ? 'wimmelbuch-pwa-dev-' : 'wimmelbuch-pwa-';
  const shellCacheName = `${cachePrefix}${rawVersion}`;
  const mediaCacheName = isDev ? 'wimmelbuch-media-dev-v2' : 'wimmelbuch-media-v2';
  const notifyStateCacheName = isDev ? 'wimmelbuch-notify-state-dev-v1' : 'wimmelbuch-notify-state-v1';
  const notifyTitlePrefix = isDev ? 'Wimmelbuch Studio DEV · Update' : 'Wimmelbuch Studio · Update';
  const notifyTag = isDev ? 'wimmelbuch-update-dev' : 'wimmelbuch-update';
  const activateFilterExpr = isDev
    ? `(k.startsWith('wimmelbuch-pwa-dev-') && k !== SHELL_CACHE) || (k.startsWith('wimmelbuch-media-dev-') && k !== MEDIA_CACHE)`
    : `(k.startsWith('wimmelbuch-pwa-') && !k.startsWith('wimmelbuch-pwa-dev-') && k !== SHELL_CACHE) || (k.startsWith('wimmelbuch-media-') && !k.startsWith('wimmelbuch-media-dev-') && k !== MEDIA_CACHE)`;

  const swSource = `const CHANNEL = ${JSON.stringify(channel)};
const APP_VERSION = ${JSON.stringify(appVersion)};
const CACHE_PREFIX = ${JSON.stringify(cachePrefix)};
const SHELL_CACHE = ${JSON.stringify(shellCacheName)};
const MEDIA_CACHE = ${JSON.stringify(mediaCacheName)};
const NOTIFY_STATE_CACHE = ${JSON.stringify(notifyStateCacheName)};
const LAST_NOTIFIED_KEY = './__last_notified_version';
const PRECACHE_URLS = ${JSON.stringify([...precacheUrls], null, 2)};
const HUB3D_RUNTIME_URLS = ${JSON.stringify([...hub3dRuntimeUrls], null, 2)};
const HUB3D_RUNTIME_PATHNAMES = new Set(HUB3D_RUNTIME_URLS.map((u) => new URL(u, self.location.href).pathname));
const INSTALL_BATCH_SIZE = 8;

function isHub3dRuntimeRequest(url) {
  return HUB3D_RUNTIME_PATHNAMES.has(url.pathname);
}

async function warmHub3dRuntimeCache(extraAssets) {
  try {
    const media = await caches.open(MEDIA_CACHE);
    const candidates = [...HUB3D_RUNTIME_URLS];
    for (const rel of Array.isArray(extraAssets) ? extraAssets : []) {
      if (typeof rel !== 'string' || !rel.startsWith('./')) continue;
      candidates.push(rel);
    }
    const unique = [...new Set(candidates)];
    for (let i = 0; i < unique.length; i += INSTALL_BATCH_SIZE) {
      const batch = unique.slice(i, i + INSTALL_BATCH_SIZE);
      await Promise.all(
        batch.map(async (rel) => {
          try {
            const full = new URL(rel, self.location.href);
            if (full.origin !== self.location.origin) return;
            const hit = await media.match(full.href);
            if (hit && hit.status === 200) return;
            const res = await fetch(new Request(full.href, { cache: 'default' }));
            if (res && res.status === 200) {
              await media.put(full.href, res);
              await pruneStaleVersionedMedia(media, full);
            }
          } catch {
            // Optional warm item
          }
        })
      );
    }
  } catch {
    // Ignore cache warm errors
  }
}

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

async function fetchWithRetry(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(new Request(url, { cache: 'reload' }));
      if (res && res.status === 200) return res;
    } catch {
      // Kurz warten und 1× wiederholen
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  return null;
}

async function precacheInBatches(cache, urls) {
  const failed = [];
  for (let i = 0; i < urls.length; i += INSTALL_BATCH_SIZE) {
    const batch = urls.slice(i, i + INSTALL_BATCH_SIZE);
    await Promise.all(
      batch.map(async (url) => {
        const res = await fetchWithRetry(url);
        if (res) {
          await cache.put(url, res);
        } else {
          failed.push(url);
        }
      })
    );
  }
  if (failed.length > 0) {
    throw new Error('Precache fehlgeschlagen für ' + failed.length + ' Datei(en): ' + failed.slice(0, 5).join(', '));
  }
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
    await self.registration.showNotification(${JSON.stringify(notifyTitlePrefix)} + total, {
      body: 'Neue Inhalte im Wimmelbuch verfügbar – jetzt entdecken!',
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag: ${JSON.stringify(notifyTag)},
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
    caches.open(SHELL_CACHE)
      .then((cache) => precacheInBatches(cache, PRECACHE_URLS))
  );
});

async function purgeStaleHub3dRuntimeFromMedia() {
  try {
    const media = await caches.open(MEDIA_CACHE);
    const keys = await media.keys();
    await Promise.all(
      keys
        .filter((k) => {
          try {
            const u = new URL(k.url);
            return u.origin === self.location.origin && HUB3D_RUNTIME_PATHNAMES.has(u.pathname);
          } catch {
            return false;
          }
        })
        .map((k) => media.delete(k))
    );
  } catch {
    // Ignore media cache cleanup errors
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ${activateFilterExpr}).map((k) => caches.delete(k))))
      .then(() => purgeStaleHub3dRuntimeFromMedia())
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data && event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: APP_VERSION, channel: CHANNEL });
  } else if (event.data && event.data.type === 'CACHE_HUB3D_RUNTIME') {
    event.waitUntil(warmHub3dRuntimeCache(event.data.assets));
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

function pruneStaleVersionedMedia(media, url) {
  if (!url.searchParams.has('v')) return Promise.resolve();
  return media.keys().then((keys) =>
    Promise.all(
      keys
        .filter((k) => {
          const ku = new URL(k.url);
          return ku.origin === url.origin && ku.pathname === url.pathname && ku.search !== url.search;
        })
        .map((k) => media.delete(k))
    )
  );
}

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

  if (isHub3dRuntimeRequest(url)) {
    event.respondWith(
      fetch(new Request(req, { cache: 'no-cache' }))
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            const store = caches.open(MEDIA_CACHE).then((c) => c.put(req, copy));
            event.waitUntil(store);
          }
          return res;
        })
        .catch(() =>
          caches.open(MEDIA_CACHE)
            .then((c) => c.match(req))
            .then((hit) => hit || caches.open(SHELL_CACHE).then((s) => s.match(req)))
        )
    );
    return;
  }

  if (isNetworkFirstRequest(req, url)) {
    const cacheKey = req.mode === 'navigate' ? './index.html' : req;
    event.respondWith(
      fetch(new Request(req, { cache: 'no-cache' }))
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            const store = caches.open(SHELL_CACHE).then((c) => c.put(cacheKey, copy));
            event.waitUntil(store);
          }
          return res;
        })
        .catch(() =>
          caches.open(SHELL_CACHE).then((c) => c.match(req)).then((hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined))
        )
    );
    return;
  }

  event.respondWith(
    caches.open(SHELL_CACHE)
      .then((shell) => shell.match(req))
      .then((shellHit) => {
        if (shellHit) return shellHit;
        return caches.open(MEDIA_CACHE).then((media) =>
          media.match(req).then((mediaHit) => {
            if (mediaHit) return mediaHit;
            return fetch(req).then((res) => {
              if (res && res.status === 200) {
                const copy = res.clone();
                const store = media.put(req, copy).then(() => pruneStaleVersionedMedia(media, url));
                event.waitUntil(store);
              }
              return res;
            });
          })
        );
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildPages().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
