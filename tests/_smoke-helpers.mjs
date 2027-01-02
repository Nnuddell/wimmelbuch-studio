import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

export const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');
export const DIST_DIR = path.join(PROJECT_ROOT, 'dist', 'pages');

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

export async function findChromeExecutable() {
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

export async function launchSmokeBrowser({ webgl = true } = {}) {
  const executablePath = await findChromeExecutable();
  const args = [
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage'
  ];
  if (webgl) {
    args.push(
      '--enable-webgl',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader'
    );
  }
  return puppeteer.launch({ executablePath, headless: true, args });
}

export async function readDistChannelMeta(distDir = DIST_DIR) {
  try {
    await fs.access(path.join(distDir, 'index.html'));
  } catch {
    throw new Error('dist/pages/index.html fehlt – bitte zuerst `npm run build` ausführen.');
  }
  const meta = JSON.parse(await fs.readFile(path.join(distDir, 'static-mode.json'), 'utf8'));
  const isDev = meta.channel === 'dev';
  return { meta, isDev, lsPrefix: isDev ? 'dev:' : '' };
}

export async function startStaticServer(rootDir) {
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

export function attachErrorCollectors(page) {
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
}

export async function collectHealth(page) {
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

export async function measureContrastInPage(page, selectors) {
  return page.evaluate((selMap) => {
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
      for (let i = layers.length - 1; i >= 0; i -= 1) acc = blend(layers[i], acc);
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
    const out = {};
    for (const [k, sel] of Object.entries(selMap)) {
      out[k] = ratio(document.querySelector(sel));
    }
    return out;
  }, selectors);
}
