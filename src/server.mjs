import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPdf } from './pdf/build-pdf.mjs';
import { discoverBooks } from './scripts/discover-books.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const WEB_DIR = path.join(PROJECT_ROOT, 'src', 'web');
const BOOKS_DIR = path.join(PROJECT_ROOT, 'books');
const PORT = Number(process.env.PORT || 3000);
const MAX_BODY_BYTES = 30 * 1024 * 1024;
const ALLOWED_SEC_FETCH_SITES = new Set(['same-origin', 'same-site', 'none']);
const activePdfBuilds = new Set();

export const MIME_TYPES = {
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
  '.pdf': 'application/pdf',
  '.ico': 'image/x-icon'
};

export function isAllowedLocalOrigin(originHeader) {
  if (!originHeader) return true;
  try {
    const u = new URL(String(originHeader));
    return (u.protocol === 'http:' || u.protocol === 'https:')
      && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]');
  } catch {
    return false;
  }
}

export function isAllowedLocalHost(hostHeader) {
  const raw = String(hostHeader || '').trim();
  if (!raw) return true;
  if (!/^[a-zA-Z0-9.\[\]:-]+$/.test(raw)) return false;
  try {
    const u = new URL(`http://${raw}`);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  } catch {
    return false;
  }
}

export function validateMutatingRequest(req, { requireJsonContentType = true } = {}) {
  const origin = req?.headers?.origin;
  if (origin && !isAllowedLocalOrigin(origin)) {
    return { ok: false, status: 403, error: 'Unzulässiger Origin-Header.' };
  }
  const secFetchSite = String(req?.headers?.['sec-fetch-site'] || '').trim().toLowerCase();
  if (secFetchSite && !ALLOWED_SEC_FETCH_SITES.has(secFetchSite)) {
    return { ok: false, status: 403, error: 'Cross-Site-Anfrage blockiert.' };
  }
  const host = req?.headers?.host;
  if (host !== undefined && String(host).trim() && !isAllowedLocalHost(host)) {
    return { ok: false, status: 403, error: 'Unzulässiger Host-Header.' };
  }
  if (requireJsonContentType) {
    const ct = String(req?.headers?.['content-type'] || '').toLowerCase();
    if (!ct.includes('application/json')) {
      return { ok: false, status: 415, error: 'Content-Type application/json erforderlich.' };
    }
  }
  return { ok: true };
}

function sendJson(res, status, data, { extraHeaders = {}, onDone = null } = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
    ...extraHeaders
  });
  if (onDone) res.end(payload, onDone);
  else res.end(payload);
}

function sendError(res, status, message, opts) {
  sendJson(res, status, { ok: false, error: message }, opts);
}

function sendMethodNotAllowed(res, allowHeader) {
  sendError(res, 405, `Methode nicht erlaubt. Erlaubt: ${allowHeader}`, {
    extraHeaders: { Allow: allowHeader }
  });
}

function sanitizeId(raw) {
  const id = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!id || id.length > 64) return null;
  return id;
}

function sanitizeRelPath(raw) {
  const normalized = path.posix.normalize('/' + String(raw || '').replace(/\\/g, '/')).replace(/^\/+/, '');
  if (normalized.includes('..')) return null;
  return normalized;
}

function resolveInside(baseDir, relPath) {
  const resolved = path.resolve(baseDir, relPath);
  const rel = path.relative(baseDir, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return resolved;
}

async function readJsonBody(req) {
  const rawCl = Number(req?.headers?.['content-length']);
  if (Number.isFinite(rawCl) && rawCl > MAX_BODY_BYTES) {
    req.pause();
    throw new Error('PAYLOAD_TOO_LARGE');
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        req.pause();
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

async function serveFile(res, filePath, { headOnly = false } = {}) {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end(headOnly ? undefined : 'Nicht gefunden');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = headOnly ? null : await fs.readFile(filePath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': String(stat.size),
      'Cache-Control': ext === '.json' || ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=300'
    });
    res.end(headOnly ? undefined : data);
  } catch (err) {
    if (err.code === 'ENOENT') {
      res.writeHead(404);
      res.end(headOnly ? undefined : 'Nicht gefunden');
    } else {
      res.writeHead(500);
      res.end(headOnly ? undefined : 'Serverfehler');
    }
  }
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function listBooks() {
  await fs.mkdir(BOOKS_DIR, { recursive: true });
  const discovered = await discoverBooks(PROJECT_ROOT);
  return discovered.map(({ id, season, order, config: cfg }) => {
    const mainScenes = (Array.isArray(cfg.scenes) ? cfg.scenes : []).filter((s) => !s?.secretBonus);
    const totalTargets = mainScenes.reduce((sum, s) => sum + (Array.isArray(s.targets) ? s.targets.length : 0), 0);
    const lootTrophies = [];
    for (const sc of mainScenes) {
      for (const t of Array.isArray(sc.targets) ? sc.targets : []) {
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
    return {
      id,
      season,
      seasonTitle: cfg.meta?.seasonTitle || '',
      order,
      isTutorial: Boolean(cfg.meta?.isTutorial),
      hasBoss: Boolean((cfg.scenes || []).some((s) => s?.secretBonus && s?.boss)),
      title: cfg.meta?.title || id,
      subtitle: cfg.meta?.subtitle || '',
      badgeText: cfg.cover?.badgeText || '',
      coverLayout: cfg.cover?.layout || 'full',
      primaryColor: cfg.theme?.primaryColor || '#881337',
      accentColor: cfg.theme?.accentColor || '#D97706',
      paperColor: cfg.theme?.paperColor || '#FAF8F3',
      spineTitle: cfg.cover?.spineTitle || cfg.meta?.title || id,
      spineTag: cfg.cover?.spineTag || '',
      author: cfg.meta?.author || '',
      devOnly: Boolean(cfg.meta?.devOnly),
      sceneCount: mainScenes.length,
      totalTargets,
      scenes: mainScenes.map((s) => ({ id: s.id })),
      cover: cfg.cover?.image ? `/books/${encodeURIComponent(id)}/${cfg.cover.image}` : '',
      ...(lootTrophies.length > 0 ? { lootTrophies } : {})
    };
  });
}

async function copyDirRecursive(src, dest, excludeTop = new Set()) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (excludeTop.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

export const server = http.createServer(async (req, res) => {
  try {
    const rawHost = req.headers.host;
    if (rawHost !== undefined) {
      const hostStr = String(rawHost).trim();
      if (!hostStr || !/^[a-zA-Z0-9.\[\]:-]+$/.test(hostStr)) {
        return sendError(res, 400, 'Ungültiger Host-Header.');
      }
      if (!isAllowedLocalHost(hostStr)) {
        return sendError(res, 403, 'Unzulässiger Host-Header.');
      }
    }

    let parsedUrl;
    let pathname;
    try {
      parsedUrl = new URL(req.url || '/', `http://${rawHost || 'localhost'}`);
      pathname = decodeURIComponent(parsedUrl.pathname);
    } catch {
      return sendError(res, 400, 'Ungültige Anfrage-URL.');
    }
    const method = (req.method || 'GET').toUpperCase();
    const isReadMethod = method === 'GET' || method === 'HEAD';
    const headOnly = method === 'HEAD';

    // API-Routen
    if (pathname === '/api/health') {
      if (method !== 'GET') return sendMethodNotAllowed(res, 'GET');
      return sendJson(res, 200, { ok: true, mode: 'studio' });
    }

    if (pathname === '/api/books') {
      if (method !== 'GET') return sendMethodNotAllowed(res, 'GET');
      const books = await listBooks();
      return sendJson(res, 200, { ok: true, books });
    }

    const configMatch = pathname.match(/^\/api\/books\/([^/]+)\/config$/);
    if (configMatch) {
      if (method !== 'GET' && method !== 'PUT') return sendMethodNotAllowed(res, 'GET, PUT');
      const bookId = sanitizeId(configMatch[1]);
      if (!bookId) return sendError(res, 400, 'Ungültige Buch-ID.');
      const cfgPath = resolveInside(BOOKS_DIR, path.join(bookId, 'book.config.json'));
      if (!cfgPath) return sendError(res, 400, 'Ungültiger Pfad.');

      if (method === 'GET') {
        try {
          const cfg = JSON.parse(await fs.readFile(cfgPath, 'utf8'));
          return sendJson(res, 200, cfg);
        } catch {
          return sendError(res, 404, 'Buchkonfiguration nicht gefunden.');
        }
      }

      if (method === 'PUT') {
        const guard = validateMutatingRequest(req, { requireJsonContentType: true });
        if (!guard.ok) return sendError(res, guard.status, guard.error);
        if (!(await pathExists(cfgPath))) {
          return sendError(res, 404, 'Buch nicht gefunden.');
        }
        const body = await readJsonBody(req);
        if (!body || typeof body !== 'object' || !body.meta?.title || !Array.isArray(body.characters) || !Array.isArray(body.scenes)) {
          return sendError(res, 400, 'Ungültige Buchkonfiguration: meta.title, characters und scenes erforderlich.');
        }
        body.id = bookId;
        const tmpPath = `${cfgPath}.tmp.${process.pid}.${Date.now()}`;
        try {
          await fs.writeFile(tmpPath, JSON.stringify(body, null, 2) + '\n', 'utf8');
          await fs.rename(tmpPath, cfgPath);
        } catch (writeErr) {
          await fs.rm(tmpPath, { force: true }).catch(() => {});
          throw writeErr;
        }
        return sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
      }
    }

    const uploadMatch = pathname.match(/^\/api\/books\/([^/]+)\/upload$/);
    if (uploadMatch) {
      if (method !== 'POST') return sendMethodNotAllowed(res, 'POST');
      const guard = validateMutatingRequest(req, { requireJsonContentType: true });
      if (!guard.ok) return sendError(res, guard.status, guard.error);
      const bookId = sanitizeId(uploadMatch[1]);
      if (!bookId) return sendError(res, 400, 'Ungültige Buch-ID.');
      const cfgPath = resolveInside(BOOKS_DIR, path.join(bookId, 'book.config.json'));
      if (!cfgPath || !(await pathExists(cfgPath))) {
        return sendError(res, 404, 'Buch nicht gefunden.');
      }
      const body = await readJsonBody(req);
      const { subdir = 'uploads', filename, dataUrl } = body || {};
      if (!filename || !dataUrl || typeof dataUrl !== 'string') {
        return sendError(res, 400, 'filename und dataUrl erforderlich.');
      }

      const dataMatch = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!dataMatch) {
        return sendError(res, 400, 'Nur PNG-, JPG- oder WebP-Bilder erlaubt.');
      }

      const ext = dataMatch[1] === 'jpeg' ? 'jpg' : dataMatch[1];
      const cleanSubdir = sanitizeRelPath(subdir) || 'uploads';
      const baseName = path.basename(String(filename), path.extname(String(filename)))
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, '-')
        .replace(/-+/g, '-')
        .slice(0, 48) || 'image';
      const finalName = `${baseName}-${Date.now()}.${ext}`;

      const assetsDir = resolveInside(BOOKS_DIR, path.join(bookId, 'assets'));
      const targetDir = resolveInside(assetsDir, cleanSubdir);
      if (!assetsDir || !targetDir) return sendError(res, 400, 'Ungültiger Zielpfad.');

      await fs.mkdir(targetDir, { recursive: true });
      const buffer = Buffer.from(dataMatch[2], 'base64');
      await fs.writeFile(path.join(targetDir, finalName), buffer);

      const relAssetPath = path.posix.join('assets', cleanSubdir, finalName);
      return sendJson(res, 200, { ok: true, path: relAssetPath });
    }

    const duplicateMatch = pathname.match(/^\/api\/books\/([^/]+)\/duplicate$/);
    if (duplicateMatch) {
      if (method !== 'POST') return sendMethodNotAllowed(res, 'POST');
      const guard = validateMutatingRequest(req, { requireJsonContentType: true });
      if (!guard.ok) return sendError(res, guard.status, guard.error);
      const sourceId = sanitizeId(duplicateMatch[1]);
      if (!sourceId) return sendError(res, 400, 'Ungültige Quell-Buch-ID.');
      const body = await readJsonBody(req);
      const newId = sanitizeId(body?.newId);
      const newTitle = String(body?.newTitle || '').trim();
      if (!newId) return sendError(res, 400, 'Bitte eine gültige neue Buch-ID angeben.');

      const srcDir = resolveInside(BOOKS_DIR, sourceId);
      const dstDir = resolveInside(BOOKS_DIR, newId);
      if (!srcDir || !dstDir) return sendError(res, 400, 'Ungültiger Pfad.');

      if (!(await pathExists(path.join(srcDir, 'book.config.json')))) {
        return sendError(res, 404, 'Quell-Buch nicht gefunden.');
      }

      if (await pathExists(dstDir)) {
        return sendError(res, 409, `Ein Buch mit der ID "${newId}" existiert bereits.`);
      }

      try {
        await copyDirRecursive(srcDir, dstDir, new Set(['output']));
        const cfgPath = path.join(dstDir, 'book.config.json');
        const cfg = JSON.parse(await fs.readFile(cfgPath, 'utf8'));
        cfg.id = newId;
        if (newTitle) {
          cfg.meta = cfg.meta || {};
          cfg.meta.title = newTitle;
        }
        await fs.writeFile(cfgPath, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
      } catch (dupErr) {
        await fs.rm(dstDir, { recursive: true, force: true }).catch(() => {});
        throw dupErr;
      }

      return sendJson(res, 200, { ok: true, id: newId });
    }

    const pdfMatch = pathname.match(/^\/api\/books\/([^/]+)\/build-pdf$/);
    if (pdfMatch) {
      if (method !== 'POST') return sendMethodNotAllowed(res, 'POST');
      const guard = validateMutatingRequest(req, { requireJsonContentType: false });
      if (!guard.ok) return sendError(res, guard.status, guard.error);
      const bookId = sanitizeId(pdfMatch[1]);
      if (!bookId) return sendError(res, 400, 'Ungültige Buch-ID.');
      const cfgPath = resolveInside(BOOKS_DIR, path.join(bookId, 'book.config.json'));
      if (!cfgPath || !(await pathExists(cfgPath))) {
        return sendError(res, 404, 'Buch nicht gefunden.');
      }
      if (activePdfBuilds.has(bookId)) {
        return sendError(res, 409, 'PDF-Export für dieses Buch läuft bereits.');
      }
      activePdfBuilds.add(bookId);
      try {
        const result = await buildPdf(bookId, { preview: false });
        return sendJson(res, 200, {
          ok: true,
          pdfUrl: `/books/${encodeURIComponent(bookId)}/output/${encodeURIComponent(bookId)}-druckfertig.pdf?t=${Date.now()}`,
          pages: result.pages,
          sizeKb: result.sizeKb
        });
      } finally {
        activePdfBuilds.delete(bookId);
      }
    }

    if (pathname.startsWith('/api/')) {
      return sendError(res, 404, 'API-Route nicht gefunden.');
    }

    if (!isReadMethod) {
      return sendMethodNotAllowed(res, 'GET, HEAD');
    }

    // Studio-Fallback für generierte PWA-Icons (/icons/icon-192.png, /icons/icon-512.png)
    if (pathname === '/icons/icon-192.png' || pathname === '/icons/icon-512.png') {
      const staticIcon = resolveInside(WEB_DIR, pathname.slice(1));
      if (staticIcon) {
        try {
          const st = await fs.stat(staticIcon);
          if (st.isFile()) return serveFile(res, staticIcon, { headOnly });
        } catch {
          // Weiter zum Studio-Fallback
        }
      }
      const fallbackAvatar = resolveInside(BOOKS_DIR, 'herr-niemand-tutorial/assets/characters/niemand-avatar.png');
      if (fallbackAvatar) {
        try {
          const st = await fs.stat(fallbackAvatar);
          if (st.isFile()) return serveFile(res, fallbackAvatar, { headOnly });
        } catch {
          // Weiter zum Inline-SVG-Fallback
        }
      }
      const svgIcon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="36" fill="#7F1D1D"/><text x="96" y="122" text-anchor="middle" font-size="92" font-family="sans-serif" fill="#FAF5EC">🔍</text></svg>';
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Length': String(Buffer.byteLength(svgIcon)),
        'Cache-Control': 'public, max-age=300'
      });
      res.end(headOnly ? undefined : svgIcon);
      return;
    }

    // Statische Buch-Assets (/books/<id>/...)
    if (pathname.startsWith('/books/')) {
      const rel = sanitizeRelPath(pathname.slice('/books/'.length));
      if (!rel) return sendError(res, 400, 'Ungültiger Pfad.');
      const target = resolveInside(BOOKS_DIR, rel);
      if (!target) return sendError(res, 403, 'Zugriff verweigert.');
      return serveFile(res, target, { headOnly });
    }

    // Web-App (/app/... oder /)
    let webRel = 'index.html';
    if (pathname === '/' || pathname === '/app' || pathname === '/app/') {
      webRel = 'index.html';
    } else if (pathname.startsWith('/app/')) {
      webRel = sanitizeRelPath(pathname.slice('/app/'.length)) || 'index.html';
    } else {
      webRel = sanitizeRelPath(pathname.slice(1)) || 'index.html';
    }

    const target = resolveInside(WEB_DIR, webRel);
    if (!target) return sendError(res, 403, 'Zugriff verweigert.');
    return serveFile(res, target, { headOnly });
  } catch (err) {
    if (err.message === 'PAYLOAD_TOO_LARGE') {
      return sendError(res, 413, 'Datei zu groß (max. 30 MB).', {
        extraHeaders: { Connection: 'close' },
        onDone: () => {
          setTimeout(() => req.destroy(), 250).unref?.();
        }
      });
    }
    if (err.message === 'INVALID_JSON') return sendError(res, 400, 'Ungültiges JSON.');
    console.error('[Server-Fehler]', err);
    return sendError(res, 500, err.message || 'Interner Serverfehler.');
  }
});

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`\nWimmelbuch Studio läuft auf http://localhost:${PORT}`);
    console.log(`Buch-Ordner: ${BOOKS_DIR}\n`);
  });
}
