import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const FRIENDLY_NAMES = {
  'herr-niemand-tutorial': 'herr-niemand-tag-1-offline.html',
  'herr-niemand': 'wo-ist-herr-niemand-offline.html',
  'herr-niemand-weltreise': 'herr-niemand-2-0-offline.html'
};

function parseArgs(argv) {
  const args = { book: 'herr-niemand', all: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--book' && argv[i + 1]) args.book = argv[++i];
    else if (argv[i] === '--all') args.all = true;
  }
  return args;
}

function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/^export\s+(?=(class|function|const|let|var)\s)/gm, '');
}

async function encodeImageDataUrl(filePath, { maxWidth = 4096, maxHeight = 4096, quality = 84 } = {}) {
  const buf = await sharp(filePath)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .resize({ width: maxWidth, height: maxHeight, fit: 'inside', withoutEnlargement: true })
    .webp({ quality, effort: 5, smartSubsample: true })
    .toBuffer();
  return `data:image/webp;base64,${buf.toString('base64')}`;
}

export async function buildOffline(bookId) {
  const bookDir = path.join(PROJECT_ROOT, 'books', bookId);
  const configPath = path.join(bookDir, 'book.config.json');
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));

  const assets = {};
  const jobs = [];

  if (config.cover?.image) {
    jobs.push({ rel: config.cover.image, maxWidth: 4096, maxHeight: 4096, quality: 84 });
  }
  for (const ch of config.characters || []) {
    if (ch.avatar) {
      jobs.push({ rel: ch.avatar, maxWidth: 256, maxHeight: 256, quality: 86 });
    }
  }
  for (const scene of config.scenes || []) {
    if (scene.tiles?.items?.length > 0) {
      if (scene.thumb) {
        jobs.push({ rel: scene.thumb, directWebp: true, maxWidth: 960, maxHeight: 540, quality: 82 });
      } else if (scene.image) {
        jobs.push({ rel: scene.image, maxWidth: 960, maxHeight: 540, quality: 82 });
      }
      for (const tileRel of scene.tiles.items) {
        jobs.push({ rel: tileRel, directWebp: true, maxWidth: 2048, maxHeight: 2048, quality: 82 });
      }
    } else if (scene.image) {
      jobs.push({ rel: scene.image, maxWidth: 4096, maxHeight: 4096, quality: 84 });
    }
    if (scene.revealImage) {
      jobs.push({ rel: scene.revealImage, directWebp: true, maxWidth: 1600, maxHeight: 900, quality: 82 });
    }
    for (const t of scene.targets || []) {
      if (t?.avatar) {
        jobs.push({ rel: t.avatar, maxWidth: 256, maxHeight: 256, quality: 86 });
      }
    }
  }

  const seen = new Set();
  for (const job of jobs) {
    if (seen.has(job.rel)) continue;
    seen.add(job.rel);
    const fullPath = path.join(bookDir, job.rel);
    if (job.preserveTransparency) {
      const ext = path.extname(fullPath).toLowerCase();
      if (ext === '.svg') {
        const svgBuf = await fs.readFile(fullPath);
        assets[job.rel] = `data:image/svg+xml;base64,${svgBuf.toString('base64')}`;
      } else {
        const pngBuf = await sharp(fullPath)
          .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
          .png()
          .toBuffer();
        assets[job.rel] = `data:image/png;base64,${pngBuf.toString('base64')}`;
      }
    } else if (job.directWebp && path.extname(fullPath).toLowerCase() === '.webp') {
      const webpBuf = await fs.readFile(fullPath);
      assets[job.rel] = `data:image/webp;base64,${webpBuf.toString('base64')}`;
    } else {
      assets[job.rel] = await encodeImageDataUrl(fullPath, job);
    }
  }

  const webDir = path.join(PROJECT_ROOT, 'src', 'web');
  const introAssets = [];
  for (let i = 1; i <= 4; i++) {
    const p = path.join(webDir, 'assets', 'intro', `panel-${i}.webp`);
    try {
      const buf = await fs.readFile(p);
      introAssets.push(`data:image/webp;base64,${buf.toString('base64')}`);
    } catch {
      introAssets.push('');
    }
  }
  let html = await fs.readFile(path.join(webDir, 'index.html'), 'utf8');
  const css = await fs.readFile(path.join(webDir, 'styles.css'), 'utf8');
  const updatesJs = stripModuleSyntax(await fs.readFile(path.join(webDir, 'updates.js'), 'utf8'));
  const progressionJs = stripModuleSyntax(await fs.readFile(path.join(webDir, 'progression.js'), 'utf8'));
  const introComicJs = stripModuleSyntax(await fs.readFile(path.join(webDir, 'intro-comic.js'), 'utf8'));
  const tutorialCoachJs = stripModuleSyntax(await fs.readFile(path.join(webDir, 'tutorial-coach.js'), 'utf8'));
  const qaModeJs = stripModuleSyntax(await fs.readFile(path.join(webDir, 'qa-mode.js'), 'utf8'));
  const navHistoryJs = stripModuleSyntax(await fs.readFile(path.join(webDir, 'nav-history.js'), 'utf8'));
  const bossLogicJs = stripModuleSyntax(await fs.readFile(path.join(webDir, 'boss-logic.js'), 'utf8'));
  const bossModeJs = stripModuleSyntax(await fs.readFile(path.join(webDir, 'boss-mode.js'), 'utf8'));
  const viewerJs = stripModuleSyntax(await fs.readFile(path.join(webDir, 'viewer.js'), 'utf8'));
  const appJs = stripModuleSyntax(await fs.readFile(path.join(webDir, 'app.js'), 'utf8'));

  const bundle = { bookId, config, assets, introAssets };
  const safeBundleJson = JSON.stringify(bundle).replace(/<\/script/gi, '<\\/script');

  // CSS direkt einbetten
  html = html.replace(
    /<link\s+rel="stylesheet"\s+href="\.\/styles\.css"\s*\/?>/i,
    () => `<style>\n${css}\n</style>`
  );

  // Titel setzen
  html = html.replace(
    /<title>[^<]*<\/title>/i,
    () => `<title>${String(config.meta?.title || bookId).replace(/</g, '&lt;')}</title>`
  );

  // Module-Script durch klassisches Offline-Inline-Script ersetzen (kein fetch, file://-tauglich!)
  const inlineScript = `<script>
window.__OFFLINE_BUNDLE__ = ${safeBundleJson};
</script>
<script>
(function() {
${updatesJs}
${progressionJs}
${introComicJs}
${tutorialCoachJs}
${qaModeJs}
${navHistoryJs}
${bossLogicJs}
${bossModeJs}
window.__WIMMEL_BOSS_MODE__ = {
  playBossSfx,
  vibrateSafe,
  createPrototypeBossArenaDataUrl,
  runBlackHoleIntro,
  createBossDamageDrawer,
  BossCounterAttackLayer,
  showBossVictoryOverlay
};
${viewerJs}
${appJs}
})();
</script>`;

  html = html.replace(
    /<script\s+type="module"\s+src="\.\/app\.js"\s*><\/script>/i,
    () => inlineScript
  );

  const outDir = path.join(PROJECT_ROOT, 'dist', 'offline');
  await fs.mkdir(outDir, { recursive: true });
  const fileName = FRIENDLY_NAMES[bookId] || `${bookId}-offline.html`;
  const outPath = path.join(outDir, fileName);
  await fs.writeFile(outPath, html, 'utf8');

  const stat = await fs.stat(outPath);
  const sizeKb = Math.round(stat.size / 1024);
  const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
  console.log(`ERFOLG: Offline-HTML erstellt (${Object.keys(assets).length} Bilder eingebettet, ${sizeKb} KB / ${sizeMb} MB):`);
  console.log(`  ${outPath}`);
  return { bookId, fileName, outPath, sizeKb, sizeMb };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const args = parseArgs(process.argv.slice(2));
  (async () => {
    if (args.all) {
      const booksRoot = path.join(PROJECT_ROOT, 'books');
      const entries = await fs.readdir(booksRoot, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        try {
          await fs.access(path.join(booksRoot, entry.name, 'book.config.json'));
          await buildOffline(entry.name);
        } catch {
          // kein gültiges Buch
        }
      }
    } else {
      await buildOffline(args.book);
    }
  })().catch((err) => {
    console.error('Offline-Build fehlgeschlagen:', err);
    process.exit(1);
  });
}
