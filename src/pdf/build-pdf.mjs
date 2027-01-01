import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderAllowedPdfHtml(value) {
  let out = escapeHtml(value);
  out = out.replace(/&lt;br\s*\/?&gt;/gi, '<br>');
  for (const tag of ['b', 'strong', 'em']) {
    const re = new RegExp(`&lt;${tag}&gt;([\\s\\S]*?)&lt;\\/${tag}&gt;`, 'gi');
    let prev;
    do {
      prev = out;
      out = out.replace(re, `<${tag}>$1</${tag}>`);
    } while (out !== prev);
  }
  return out;
}

function renderStars(difficulty) {
  const full = Math.max(1, Math.min(5, Math.round(Number(difficulty) || 1)));
  return '★'.repeat(full) + '☆'.repeat(5 - full);
}

async function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    // Windows
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    // macOS
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    // Linux
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge'
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Nächsten Pfad prüfen
    }
  }
  throw new Error('Kein Chromium-Browser (Chrome / Edge / Chromium) gefunden. Setze ggf. CHROME_PATH.');
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

export function sanitizeHexColor(value, fallback = '#0F766E') {
  const s = String(value ?? '').trim();
  return HEX_COLOR_RE.test(s) ? s : fallback;
}

export function resolveInside(baseDir, relPath) {
  const cleanRel = String(relPath ?? '').replace(/^\/+/, '');
  const resolved = path.resolve(baseDir, cleanRel);
  const rel = path.relative(baseDir, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return resolved;
}

export function getPrintableScenes(config) {
  return (Array.isArray(config?.scenes) ? config.scenes : []).filter((s) => !s?.secretBonus);
}

export async function resolveScenePrintSource(bookDir, scene, tempDir) {
  const relImage = String(scene?.image || '');
  const scenePath = relImage ? resolveInside(bookDir, relImage) : null;
  if (relImage && !scenePath) {
    throw new Error(`Ungültiger Szenenbild-Pfad für "${scene?.id || 'unbekannt'}": ${relImage}`);
  }
  if (scenePath) {
    try {
      await fs.access(scenePath);
      const meta = await sharp(scenePath).metadata();
      return { filePath: scenePath, width: meta.width, height: meta.height, fromTiles: false };
    } catch {
      // Fallback: aus 4x2-Kacheln rekonstruieren
    }
  }

  const tiles = scene?.tiles;
  if (tiles && Array.isArray(tiles.items) && tiles.items.length > 0) {
    const cols = Number(tiles.cols);
    const rows = Number(tiles.rows);
    const width = Number(tiles.width);
    const height = Number(tiles.height);
    const tileWidth = Number(tiles.tileWidth);
    const tileHeight = Number(tiles.tileHeight);
    if (
      !Number.isInteger(cols) || cols <= 0 ||
      !Number.isInteger(rows) || rows <= 0 ||
      !Number.isInteger(width) || width <= 0 ||
      !Number.isInteger(height) || height <= 0 ||
      !Number.isInteger(tileWidth) || tileWidth <= 0 ||
      !Number.isInteger(tileHeight) || tileHeight <= 0
    ) {
      throw new Error(`Ungültige Kachel-Dimensionen für "${scene?.id || 'unbekannt'}".`);
    }
    const composites = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const rel = tiles.items[r * cols + c];
        if (!rel) continue;
        const tilePath = resolveInside(bookDir, rel);
        if (!tilePath) {
          throw new Error(`Ungültiger Kachel-Pfad für "${scene?.id || 'unbekannt'}": ${rel}`);
        }
        composites.push({
          input: tilePath,
          left: c * tileWidth,
          top: r * tileHeight
        });
      }
    }
    const safeId = String(scene?.id || 'scene').replace(/[^a-zA-Z0-9._-]/g, '-');
    const outPath = resolveInside(tempDir, `reconstructed-${safeId}.png`);
    if (!outPath) throw new Error(`Ungültiger Temp-Pfad für "${safeId}".`);
    await sharp({
      create: { width, height, channels: 3, background: { r: 255, g: 255, b: 255 } }
    })
      .composite(composites)
      .png()
      .toFile(outPath);
    return { filePath: outPath, width, height, fromTiles: true };
  }

  throw new Error(`Kein druckbares Szenenbild oder Kachelset gefunden für "${scene?.id || 'unbekannt'}".`);
}

async function createLoupeCrop(scenePath, target, color, idx, outPath, zoomFactor = 4.0) {
  const meta = await sharp(scenePath).metadata();
  const W = meta.width;
  const H = meta.height;
  const rxPx = (target.rx ?? target.radius) * H;
  const ryPx = (target.ry ?? target.radius) * H;
  const rPx = Math.max(rxPx, ryPx);
  const effectiveZoom = H >= 3000 ? Math.max(zoomFactor, 8.8) : H >= 2000 ? Math.max(zoomFactor, 6.2) : zoomFactor;
  const baseSide = Math.round(Math.max(rPx * 3.6, H / Math.max(2.2, effectiveZoom)));
  const side = Math.min(W, H, Math.max(96, baseSide));

  const tx = target.x * W;
  const ty = target.y * H;
  let left = Math.round(tx - side / 2);
  let top = Math.round(ty - side / 2);
  left = Math.max(0, Math.min(W - side, left));
  top = Math.max(0, Math.min(H - side, top));

  const outSize = 360;
  const scale = outSize / side;
  const cx = (tx - left) * scale;
  const cy = (ty - top) * scale;
  const crx = rxPx * scale;
  const cry = ryPx * scale;
  const rotDeg = Number(target.rot) || 0;
  const rotAttr = rotDeg !== 0 ? ` transform="rotate(${rotDeg} ${cx} ${cy})"` : '';

  const ringSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${outSize}" height="${outSize}">
    <ellipse cx="${cx}" cy="${cy}" rx="${crx}" ry="${cry}"${rotAttr} fill="none" stroke="#FFFFFF" stroke-width="5" opacity="0.9"/>
    <ellipse cx="${cx}" cy="${cy}" rx="${crx}" ry="${cry}"${rotAttr} fill="none" stroke="${escapeHtml(color)}" stroke-width="3"/>
  </svg>`);

  await sharp(scenePath)
    .extract({ left, top, width: side, height: side })
    .resize(outSize, outSize)
    .composite([{ input: ringSvg, top: 0, left: 0 }])
    .png()
    .toFile(outPath);
}

function buildSolutionSvg(W, H, targets, charMap) {
  const parts = [];
  targets.forEach((t, idx) => {
    const ch = t.characterId ? charMap.get(t.characterId) : null;
    const color = sanitizeHexColor(t.markerColor || ch?.markerColor, '#F97316');
    const cx = t.x * W;
    const cy = t.y * H;
    const rx = (t.rx ?? t.radius) * H;
    const ry = (t.ry ?? t.radius) * H;
    const rotDeg = Number(t.rot) || 0;
    const rotRad = (rotDeg * Math.PI) / 180;
    const rotAttr = rotDeg !== 0 ? ` transform="rotate(${rotDeg} ${cx} ${cy})"` : '';
    const badgeR = Math.max(12, Math.round(H * 0.022));
    const bx = cx + Math.cos(rotRad) * rx * 0.72 - Math.sin(rotRad) * (-ry * 0.72);
    const by = cy + Math.sin(rotRad) * rx * 0.72 + Math.cos(rotRad) * (-ry * 0.72);

    parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"${rotAttr} fill="none" stroke="#FFFFFF" stroke-width="${Math.max(4, Math.round(H * 0.008))}"/>`);
    parts.push(`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"${rotAttr} fill="none" stroke="${escapeHtml(color)}" stroke-width="${Math.max(2.5, Math.round(H * 0.005))}"/>`);
    parts.push(`<circle cx="${bx}" cy="${by}" r="${badgeR}" fill="${escapeHtml(color)}" stroke="#FFFFFF" stroke-width="2.5"/>`);
    const fontSize = Math.round(badgeR * (idx >= 9 ? 0.94 : 1.15));
    parts.push(`<text x="${bx}" y="${by + badgeR * 0.34}" text-anchor="middle" fill="#FFFFFF" font-size="${fontSize}" font-family="Segoe UI, Arial, sans-serif" font-weight="bold">${idx + 1}</text>`);
  });

  return `<svg class="sol-map-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${parts.join('')}</svg>`;
}

function buildBarcodeSvg(seedText = '978-3-00-000047-2') {
  const str = String(seedText || '978-3-00-000047-2');
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const bars = [];
  const nextRand = () => {
    hash = (Math.imul(hash, 1664525) + 1013904223) >>> 0;
    return hash;
  };
  const pushGuard = (gx) => {
    bars.push(`<rect x="${gx.toFixed(1)}" y="0" width="1.6" height="32" fill="#0f172a"/>`);
    bars.push(`<rect x="${(gx + 3.2).toFixed(1)}" y="0" width="1.6" height="32" fill="#0f172a"/>`);
  };
  const fillBand = (startX, endX) => {
    let x = startX;
    while (x + 1.4 < endX) {
      const r = nextRand();
      const w = (r & 3) === 0 ? 2.6 : (r & 1) === 0 ? 1.8 : 1.1;
      const gap = ((r >>> 4) & 3) === 0 ? 2.2 : 1.4;
      const clampedW = Math.min(w, endX - x);
      if (clampedW < 0.9) break;
      bars.push(`<rect x="${x.toFixed(1)}" y="0" width="${clampedW.toFixed(1)}" height="27.5" fill="#0f172a"/>`);
      x += clampedW + gap;
    }
  };
  pushGuard(2);
  fillBand(8.6, 53.6);
  pushGuard(55.6);
  fillBand(62.2, 107.2);
  pushGuard(109.2);
  return `<svg class="cover-barcode-svg" viewBox="0 0 116 32" aria-hidden="true">${bars.join('')}</svg>`;
}

export function buildCoverPageHtml(config, { assetPrefix = '/book/' } = {}) {
  const scenes = getPrintableScenes(config);
  const isSpreadWrap = config.cover?.layout === 'spread-wrap';
  if (!isSpreadWrap) {
    return `
    <section class="book-page page-cover">
      <img class="cover-bg" src="${assetPrefix}${escapeHtml(config.cover.image)}" alt="Cover">
      <div class="cover-top-scrim"></div>
      <div class="cover-bottom-scrim"></div>
      <div class="cover-header">
        <div class="cover-badge">${escapeHtml(config.cover.badgeText || `${scenes.length} Welten`)}</div>
        <h1 class="cover-title">${escapeHtml(config.meta.title)}</h1>
        <p class="cover-subtitle">${escapeHtml(config.meta.subtitle)}</p>
      </div>
      <div class="cover-footer">
        <span>${escapeHtml(config.meta.author || 'Wimmelbuch Studio')}</span>
        <span>${scenes.length} ${scenes.length === 1 ? 'Wimmelbild' : 'Wimmelbilder'} · inkl. Auflösungen</span>
      </div>
    </section>
  `;
  }

  const spineMm = Math.max(4, Math.min(24, Number(config.cover?.spineWidthMm ?? 10)));
  const backCfg = config.backCover || {};
  const backEyebrow = config.cover?.backEyebrow || 'Über dieses Wimmelbuch';
  const backHeading = backCfg.heading || config.cover?.backHeadline || 'Adleraugen gesucht!';
  const backBlurb = backCfg.blurb || config.cover?.backBlurb || config.meta?.dedication || '';
  const backWorlds = Array.isArray(backCfg.worlds) && backCfg.worlds.length > 0
    ? backCfg.worlds
    : scenes.slice(0, 8).map((s, idx) => ({
        icon: `${idx + 1}.`,
        title: s.title,
        subtitle: s.world || ''
      }));
  const backWorldsHtml = backWorlds.map((w) => `
    <div class="cover-back-world">
      <strong>${escapeHtml(w.icon ? `${w.icon} ${w.title}` : w.title)}</strong>
      ${w.subtitle ? `<span>${escapeHtml(w.subtitle)}</span>` : ''}
    </div>
  `).join('');
  const backCharsHtml = (config.characters || []).slice(0, 3).map((ch) => `
    <div class="cover-back-char">
      <img src="${assetPrefix}${escapeHtml(ch.avatar || '')}" alt="${escapeHtml(ch.name || '')}">
      <div>
        <strong>${escapeHtml(ch.name || '')}</strong>
        <span>${escapeHtml(ch.shortLabel || 'Figur')}</span>
      </div>
    </div>
  `).join('');

  const spineTitle = config.cover?.spineTitle || config.meta?.title || '';
  const spineTag = config.cover?.spineTag || '2.0';
  const frontTitle = config.cover?.frontTitle || config.meta?.title || '';
  const frontSubtitle = config.cover?.frontSubtitle || config.meta?.subtitle || '';
  const frontFooterRight = config.cover?.frontFooterRight || `${scenes.length} ${scenes.length === 1 ? 'Wimmelbild' : 'Wimmelbilder'} · inkl. Auflösungen`;
  const barcodeCode = config.cover?.barcodeCode || '978-3-00-000047-2';
  const barcodeNote = config.cover?.barcodeNote || 'AB 18 · UNGEKÜRZTE AUSGABE';
  const backFooterLeft = backCfg.footerRight || config.cover?.backFooterLeft || '8 Wimmelwelten · inkl. Auflösungen';

  return `
    <section class="book-page page-cover cover-spread-wrap" style="--spine-w:${spineMm}mm">
      <img class="cover-bg" src="${assetPrefix}${escapeHtml(config.cover.image)}" alt="Buchumschlag">
      <div class="cover-spread-grid">
        <div class="cover-back">
          <div class="cover-back-scrim"></div>
          <div class="cover-back-card">
            <span class="cover-back-eyebrow">${escapeHtml(backEyebrow)}</span>
            <h2 class="cover-back-heading">${escapeHtml(backHeading)}</h2>
            <p class="cover-back-blurb">${renderAllowedPdfHtml(backBlurb)}</p>
            <div class="cover-back-worlds ${backWorlds.length > 4 ? 'is-compact-8' : ''}">${backWorldsHtml}</div>
            <div class="cover-back-chars">${backCharsHtml}</div>
          </div>
          <div class="cover-back-footer">
            <div class="cover-back-meta">
              <strong>${escapeHtml(config.meta?.author || 'Wimmelbuch Studio')}</strong>
              <span>${escapeHtml(backFooterLeft)}</span>
            </div>
            <div class="cover-barcode-box">
              ${buildBarcodeSvg(barcodeCode)}
              <div class="cover-barcode-code">${escapeHtml(barcodeCode)}</div>
              <div class="cover-barcode-note">${escapeHtml(barcodeNote)}</div>
            </div>
          </div>
        </div>

        <div class="cover-spine" aria-label="Buchrücken">
          <span class="spine-fold-mark spine-fold-top"></span>
          <div class="cover-spine-top-dot"></div>
          <div class="cover-spine-title">${escapeHtml(spineTitle)}</div>
          <div class="cover-spine-tag">${escapeHtml(spineTag)}</div>
          <span class="spine-fold-mark spine-fold-bottom"></span>
        </div>

        <div class="cover-front">
          <div class="cover-front-top-scrim"></div>
          <div class="cover-front-bottom-scrim"></div>
          <div class="cover-front-header">
            <div class="cover-badge">${escapeHtml(config.cover?.badgeText || `${scenes.length} Welten`)}</div>
            <h1 class="cover-title ${frontTitle.length > 26 ? 'is-long' : ''}">${escapeHtml(frontTitle)}</h1>
            <p class="cover-subtitle">${escapeHtml(frontSubtitle)}</p>
          </div>
          <div class="cover-front-footer">
            <span>${escapeHtml(config.meta?.author || 'Wimmelbuch Studio')}</span>
            <span>${escapeHtml(frontFooterRight)}</span>
          </div>
        </div>
      </div>
    </section>
  `;
}

export function buildScenePageHtml(scene, index, { assetPrefix = '/book/' } = {}) {
  const targets = scene.targets || [];
  const checkboxesHtml = targets.map((t) => `
      <span class="check-item ${t.tier === 'micro' ? 'is-micro' : ''}"><span class="checkbox-sq"></span>${escapeHtml(t.label)}</span>
    `).join('');
  const isMegaChecks = targets.length >= 12;
  const checkStripClass = isMegaChecks ? 'mega-checks' : targets.length >= 9 ? 'many-checks' : '';

  return `
      <section class="book-page page-scene">
        <header class="scene-header">
          <div class="scene-header-left">
            <span class="scene-num">Szene ${index + 1}</span>
            <h2 class="scene-heading">${escapeHtml(scene.title)}</h2>
          </div>
          <div class="scene-header-right">
            <span class="pill-world">${escapeHtml(scene.world || 'Wimmelwelt')}</span>
            <span class="pill-style">${escapeHtml(scene.style || 'Wimmelbild')}</span>
            ${scene.variantTag ? `<span class="pill-variant">🎭 ${escapeHtml(scene.variantTag)}</span>` : ''}
            <span class="stars">${renderStars(scene.difficulty)}</span>
          </div>
        </header>
        <div class="scene-image-frame">
          <img src="${assetPrefix}${escapeHtml(scene.image)}" alt="${escapeHtml(scene.title)}">
        </div>
        <footer class="scene-bottom-bar ${isMegaChecks ? 'has-mega-checks' : ''}">
          <div class="scene-story-copy">${escapeHtml(scene.story || '')}</div>
          <div class="scene-check-strip ${checkStripClass}">${checkboxesHtml}</div>
        </footer>
      </section>
    `;
}

export function buildSolutionPagesHtml(sceneMeta, config, charMap, { assetPrefix = '/book/', loupePrefix = '/__loupes/' } = {}) {
  const result = [];
  let i = 0;
  while (i < sceneMeta.length) {
    const cur = sceneMeta[i];
    const curCount = (cur.loupes || []).length;
    let pair;
    if (curCount >= 11) {
      pair = [cur];
      i += 1;
    } else if (i + 1 < sceneMeta.length && (sceneMeta[i + 1].loupes || []).length <= 10) {
      pair = [cur, sceneMeta[i + 1]];
      i += 2;
    } else {
      pair = [cur];
      i += 1;
    }
    const isSingle = pair.length === 1;
    const blocksHtml = pair.map(({ scene, index, width, height, loupes }) => {
      const svgOverlay = buildSolutionSvg(width, height, scene.targets || [], charMap);
      const loupesHtml = loupes.map((l) => `
          <div class="loupe-card">
            <div class="loupe-visual">
              <div class="loupe-circle-wrap" style="border-color:${escapeHtml(l.color)}">
                <img src="${loupePrefix}${encodeURIComponent(l.fileName)}" alt="${escapeHtml(l.label)}">
              </div>
              <span class="loupe-badge" style="background:${escapeHtml(l.color)}">${l.num}</span>
            </div>
            <span class="loupe-label">${escapeHtml(l.label)}</span>
          </div>
        `).join('');
      const gridClass = loupes.length >= 13 ? 'mega-targets' : loupes.length >= 9 ? 'ultra-targets' : loupes.length >= 7 ? 'many-targets' : '';

      return `
          <div class="sol-block ${isSingle ? 'single' : ''} ${loupes.length >= 13 ? 'has-mega-targets' : ''}">
            <div class="sol-scene-col">
              <div class="sol-scene-title">
                <span class="scene-num">Szene ${index + 1}</span>
                <span>${escapeHtml(scene.title)}</span>
              </div>
              <div class="sol-map-wrap">
                <div class="sol-map-inner" style="aspect-ratio:${width} / ${height}">
                  <img src="${assetPrefix}${escapeHtml(scene.image)}" alt="${escapeHtml(scene.title)}">
                  ${svgOverlay}
                </div>
              </div>
            </div>
            <div class="sol-loupes-col">
              <div class="sol-loupes-grid ${gridClass}">${loupesHtml}</div>
            </div>
          </div>
        `;
    }).join('');

    result.push(`
        <section class="book-page page-solutions">
          <div class="sol-page-head">
            <h2>Auflösungen &amp; Zoom-Lupen</h2>
            <span>${escapeHtml(config.meta.title)}</span>
          </div>
          <div class="sol-stack">${blocksHtml}</div>
        </section>
      `);
  }
  return result;
}

export async function buildPdf(bookId = 'herr-niemand-tutorial', { preview = false } = {}) {
  const booksRoot = path.join(PROJECT_ROOT, 'books');
  const bookDir = resolveInside(booksRoot, bookId);
  if (!bookDir || bookDir === booksRoot) {
    throw new Error(`Ungültige Buch-ID: "${bookId}"`);
  }
  const safeBookId = path.basename(bookDir);
  const configPath = resolveInside(bookDir, 'book.config.json');
  if (!configPath) throw new Error(`Ungültiger Konfigurationspfad für "${safeBookId}".`);
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));

  const outputDir = path.join(bookDir, 'output');
  const loupeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-pdf-loupes-'));
  const previewDir = path.join(outputDir, 'preview');
  await fs.mkdir(outputDir, { recursive: true });
  if (preview) {
    await fs.rm(previewDir, { recursive: true, force: true });
    await fs.mkdir(previewDir, { recursive: true });
  }

  const charMap = new Map((config.characters || []).map((c) => [c.id, c]));
  const zoomFactor = Number(config.pdf?.solutionZoomFactor || 4.0);

  // Dimensionen & Zoom-Lupen für alle druckbaren Hauptwelten (ohne geheime Bonus-/Boss-Szenen)
  const printableScenes = getPrintableScenes(config);
  const reconstructedScenes = new Map();
  const sceneMeta = [];
  let browser;
  let printServer;
  const pdfPath = path.join(outputDir, `${safeBookId}-druckfertig.pdf`);
  const tmpPdfPath = path.join(outputDir, `.${safeBookId}-druckfertig.${process.pid}.${Date.now()}.tmp.pdf`);
  let pagesCount = 0;

  try {
    for (let sIdx = 0; sIdx < printableScenes.length; sIdx++) {
      const scene = printableScenes[sIdx];
      const src = await resolveScenePrintSource(bookDir, scene, loupeDir);
      if (src.fromTiles && scene.image) {
        reconstructedScenes.set(String(scene.image).replace(/^\/+/, ''), src.filePath);
      }
      const loupes = [];
      const safeSceneId = String(scene.id || `scene-${sIdx + 1}`).replace(/[^a-zA-Z0-9._-]/g, '-');
      for (let tIdx = 0; tIdx < (scene.targets || []).length; tIdx++) {
        const t = scene.targets[tIdx];
        const ch = t.characterId ? charMap.get(t.characterId) : null;
        const color = sanitizeHexColor(t.markerColor || ch?.markerColor, '#F97316');
        const safeTargetId = String(t.id || `target-${tIdx + 1}`).replace(/[^a-zA-Z0-9._-]/g, '-');
        const fileName = `${safeSceneId}-${tIdx + 1}-${safeTargetId}.png`;
        const loupeOut = resolveInside(loupeDir, fileName);
        if (!loupeOut) throw new Error(`Ungültiger Lupen-Pfad: ${fileName}`);
        await createLoupeCrop(src.filePath, t, color, tIdx, loupeOut, zoomFactor);
        loupes.push({ fileName, label: t.label, color, num: tIdx + 1 });
      }
      sceneMeta.push({ scene, index: sIdx, width: src.width, height: src.height, loupes });
    }

  // HTML-Seiten bauen
  const pages = [];

  // 1. Cover
  pages.push(buildCoverPageHtml(config, { assetPrefix: '/book/' }));

  // 2. Willkommen & Steckbriefe
  const charCardsHtml = (config.characters || []).map((ch) => `
    <div class="intro-char-card">
      <div class="intro-char-avatar" style="border-color:${escapeHtml(sanitizeHexColor(ch.markerColor, '#F97316'))}">
        <img src="/book/${escapeHtml(ch.avatar || '')}" alt="${escapeHtml(ch.name)}">
      </div>
      <span class="intro-char-role">${escapeHtml(ch.shortLabel || 'Figur')}</span>
      <h3>${escapeHtml(ch.name)}</h3>
      <p>${escapeHtml(ch.description || '')}</p>
    </div>
  `).join('');

  const checklistRowsHtml = sceneMeta.map(({ scene, index }) => `
    <tr>
      <td><strong>#${index + 1}</strong></td>
      <td>${escapeHtml(scene.title)}</td>
      <td>${escapeHtml(scene.world || '')}</td>
      <td><span class="stars">${renderStars(scene.difficulty)}</span></td>
      <td>${(scene.targets || []).length} Ziele</td>
      <td>☐ Geschafft</td>
    </tr>
  `).join('');

  const introHeading = config.intro?.heading || 'Willkommen, Entdecker!';
  const introRulesHtml = config.intro?.rules || `In jedem Wimmelbild verstecken sich <b>genau einmal</b> unsere drei Freunde sowie lustige Extra-Details. Hake alles direkt auf der Seite ab – und wenn du feststeckst, warten ganz hinten alle Zoom-Auflösungen!`;

  pages.push(`
    <section class="book-page page-intro">
      <div class="intro-top">
        <div>
          <h2>${escapeHtml(introHeading)}</h2>
          <p class="intro-dedication">${escapeHtml(config.meta.dedication || '')}</p>
        </div>
        <div class="intro-rules">
          <strong>${escapeHtml(config.intro?.rulesTitle || 'So geht’s:')}</strong>
          ${renderAllowedPdfHtml(introRulesHtml)}
        </div>
      </div>

      <div class="intro-chars">${charCardsHtml}</div>

      <div class="intro-checklist">
        <h3>Deine Reise-Checkliste</h3>
        <table class="checklist-table">
          <thead>
            <tr>
              <th>Nr.</th>
              <th>Szene</th>
              <th>Themenwelt</th>
              <th>Schwierigkeit</th>
              <th>Suchziele</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${checklistRowsHtml}</tbody>
        </table>
      </div>
    </section>
  `);

  // 3..N Szenen-Seiten
  for (const { scene, index } of sceneMeta) {
    pages.push(buildScenePageHtml(scene, index, { assetPrefix: '/book/' }));
  }

  // Spoiler-Trennseite + Lösungsseiten
  const totalTargets = sceneMeta.reduce((acc, s) => acc + (s.scene.targets || []).length, 0);
  if (config.pdf?.includeSolutions !== false) {
    pages.push(`
      <section class="book-page page-divider">
        <div class="divider-card">
          <div class="divider-emoji">🔍</div>
          <h2>Achtung: Auflösungen!</h2>
          <p>Erst umblättern, wenn du wirklich nicht weiterkommst oder deine Funde vergleichen möchtest.<br>Auf den nächsten Seiten findest du alle Verstecke mit praktischen Zoom-Lupen.</p>
          <div class="score-box">Mein Ergebnis: _____ / ${totalTargets} Suchziele entdeckt!</div>
        </div>
      </section>
    `);

    pages.push(...buildSolutionPagesHtml(sceneMeta, config, charMap, { assetPrefix: '/book/', loupePrefix: '/__loupes/' }));
  }

  // Rückseite (Back Cover) — komplett datengetrieben über config.backCover
  const includeSeparateBackPage = config.cover?.layout !== 'spread-wrap' || config.cover?.includeSeparateBackPage === true;
  if (includeSeparateBackPage) {
    const backCfg = config.backCover || {};
    const backHeading = backCfg.heading || 'Adleraugen gesucht!';
    const backBlurb = backCfg.blurb || `Begleite <strong>${config.characters[0]?.name || 'die Hauptfigur'}</strong> durch volle Wimmelwelten voller versteckter Details und steigender Herausforderungen – vom entspannten Einstieg bis zum kniffligen Meister-Level!`;
    const backTip = backCfg.tip || '<strong>Tipp:</strong> Im zugehörigen <em>Wimmelbuch Studio</em> kannst du dieses Buch jederzeit interaktiv am Bildschirm spielen, Figuren oder Szenen austauschen und eine ganz eigene Ausgabe neu drucken.';
    const backWorlds = Array.isArray(backCfg.worlds) && backCfg.worlds.length > 0
      ? backCfg.worlds
      : [...new Set(printableScenes.map((s) => s.world).filter(Boolean))].slice(0, 4).map((w) => ({
          icon: '📍',
          title: w,
          subtitle: printableScenes.filter((s) => s.world === w).map((s) => s.title).join(' · ')
        }));
    const backWorldsHtml = backWorlds.map((w) => `
      <div class="world-box"><strong>${escapeHtml(w.icon ? `${w.icon} ${w.title}` : w.title)}</strong><span>${escapeHtml(w.subtitle || '')}</span></div>
    `).join('');
    const backFooterRight = backCfg.footerRight || 'Schwierigkeit: ★☆☆☆☆ Einstieg bis ★★★★★ Meister-Level · A4 Querformat';

    pages.push(`
      <section class="book-page page-back">
        <div class="back-main">
          <div>
            <h2>${escapeHtml(backHeading)}</h2>
            <p>${renderAllowedPdfHtml(backBlurb)}</p>
            <p style="font-size:10pt;color:#64748b">${renderAllowedPdfHtml(backTip)}</p>
          </div>
          <div class="back-worlds">${backWorldsHtml}</div>
        </div>
        <div class="back-footer">
          <div><strong>${escapeHtml(config.meta.title)}</strong> · ${escapeHtml(config.meta.author || 'Wimmelbuch Studio')}</div>
          <div>${escapeHtml(backFooterRight)}</div>
        </div>
      </section>
    `);
  }

  pagesCount = pages.length;
  const template = await fs.readFile(path.join(__dirname, 'template.html'), 'utf8');
  const html = template
    .replace('{{TITLE}}', () => escapeHtml(config.meta.title))
    .replace('{{PRIMARY_COLOR}}', () => sanitizeHexColor(config.theme?.primaryColor, '#0F766E'))
    .replace('{{ACCENT_COLOR}}', () => sanitizeHexColor(config.theme?.accentColor, '#F97316'))
    .replace('{{PAPER_COLOR}}', () => sanitizeHexColor(config.theme?.paperColor, '#FFFDF7'))
    .replace('{{PAGES_HTML}}', () => pages.join('\n'));

  // Ephemerer localhost-HTTP-Server (verhindert Windows file:// Umlaut-Probleme!)
  const printImgCache = new Map();
  printServer = http.createServer(async (req, res) => {
    try {
      const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (reqPath === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      if (reqPath === '/__pdf/print.css') {
        const css = await fs.readFile(path.join(__dirname, 'print.css'));
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
        res.end(css);
        return;
      }
      let filePath = null;
      if (reqPath.startsWith('/book/')) {
        const relBook = reqPath.slice('/book/'.length).replace(/^\/+/, '');
        filePath = reconstructedScenes.has(relBook)
          ? resolveInside(loupeDir, path.relative(loupeDir, reconstructedScenes.get(relBook)))
          : resolveInside(bookDir, relBook);
      } else if (reqPath.startsWith('/__loupes/')) {
        filePath = resolveInside(loupeDir, reqPath.slice('/__loupes/'.length));
      }
      if (!filePath) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      const isHeavyPrintPng =
        ext === '.png' &&
        (reqPath.startsWith('/book/assets/scenes/') || reqPath === '/book/assets/cover.png');
      if (isHeavyPrintPng) {
        if (printImgCache.has(filePath)) {
          const cached = printImgCache.get(filePath);
          res.writeHead(200, { 'Content-Type': cached.mime });
          res.end(cached.buf);
          return;
        }
        const stat = await fs.stat(filePath);
        if (stat.size > 1_200_000) {
          const jpgBuf = await sharp(filePath)
            .flatten({ background: { r: 255, g: 255, b: 255 } })
            .jpeg({ quality: 92, chromaSubsampling: '4:4:4', mozjpeg: true })
            .toBuffer();
          printImgCache.set(filePath, { buf: jpgBuf, mime: 'image/jpeg' });
          res.writeHead(200, { 'Content-Type': 'image/jpeg' });
          res.end(jpgBuf);
          return;
        }
      }
      const data = await fs.readFile(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  await new Promise((resolve) => printServer.listen(0, '127.0.0.1', resolve));
  const { port } = printServer.address();
  const executablePath = await findBrowserExecutable();

    browser = await puppeteer.launch({
      executablePath,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 1123, height: 794, deviceScaleFactor: 1.5 });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle0', timeout: 60000 });
    await page.evaluate(() => document.fonts?.ready);

    await page.pdf({
      path: tmpPdfPath,
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 }
    });
    await fs.rename(tmpPdfPath, pdfPath);

    if (preview) {
      const pageHandles = await page.$$('.book-page');
      for (let i = 0; i < pageHandles.length; i++) {
        await pageHandles[i].screenshot({
          path: path.join(previewDir, `page-${String(i + 1).padStart(2, '0')}.png`)
        });
      }
    }
  } catch (err) {
    await fs.rm(tmpPdfPath, { force: true }).catch(() => {});
    throw err;
  } finally {
    if (browser) await browser.close();
    if (printServer) {
      printServer.closeAllConnections?.();
      await new Promise((resolve) => printServer.close(resolve));
    }
    await fs.rm(loupeDir, { recursive: true, force: true });
  }

  const stat = await fs.stat(pdfPath);
  const result = {
    pdfPath,
    pages: pagesCount,
    sizeKb: Math.round(stat.size / 1024),
    previewDir: preview ? previewDir : null
  };
  console.log(`\nERFOLG: PDF erstellt (${result.pages} Seiten, ${result.sizeKb} KB):`);
  console.log(`  ${pdfPath}`);
  if (preview) console.log(`  Vorschau-PNGs: ${previewDir}`);
  return result;
}

// CLI-Aufruf erkennen
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  let bookId = 'herr-niemand-tutorial';
  let preview = false;
  for (let i = 2; i < process.argv.length; i++) {
    if (process.argv[i] === '--book' && process.argv[i + 1]) bookId = process.argv[++i];
    else if (process.argv[i] === '--preview') preview = true;
  }
  buildPdf(bookId, { preview }).catch((err) => {
    console.error('PDF-Build fehlgeschlagen:', err);
    process.exit(1);
  });
}
