import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function parseArgs(argv) {
  const args = { book: 'herr-niemand-tutorial' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--book' && argv[i + 1]) {
      args.book = argv[++i];
    }
  }
  return args;
}

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function copyBookAssetsFiltered(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  const hasTilesDir = entries.some((e) => e.isDirectory() && e.name === 'tiles');

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'output') continue;
      await copyBookAssetsFiltered(srcPath, destPath);
    } else {
      if (entry.name === 'base.png' || entry.name.endsWith('-sheet.png') || entry.name.endsWith('.tmp.png')) {
        continue;
      }
      if (entry.name === 'scene.png' && hasTilesDir) {
        continue;
      }
      await fs.copyFile(srcPath, destPath);
    }
  }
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
  }
}

async function buildWeb(bookId) {
  const webSrc = path.join(PROJECT_ROOT, 'src', 'web');
  const bookSrc = path.join(PROJECT_ROOT, 'books', bookId);
  const outDir = path.join(PROJECT_ROOT, 'dist', bookId);

  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });

  // Web-App kopieren
  await copyDir(webSrc, outDir);

  // Buch-Config und Assets gefiltert kopieren (ohne output/, base.png, *-sheet.png, *.tmp.png, gekachelte scene.png)
  const bookDest = path.join(outDir, 'book');
  await fs.mkdir(bookDest, { recursive: true });
  const cfg = JSON.parse(await fs.readFile(path.join(bookSrc, 'book.config.json'), 'utf8'));
  await copyBookAssetsFiltered(path.join(bookSrc, 'assets'), path.join(bookDest, 'assets'));
  await optimizeBookAvatars(bookSrc, bookDest, cfg);
  await fs.writeFile(path.join(bookDest, 'book.config.json'), `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');

  // Statische Modus-Marker-Datei
  await fs.writeFile(
    path.join(outDir, 'static-mode.json'),
    JSON.stringify({ bookId, static: true, builtAt: new Date().toISOString() }, null, 2),
    'utf8'
  );

  console.log(`ERFOLG: Statischer Web-Export erstellt unter: ${outDir}`);
}

const args = parseArgs(process.argv.slice(2));
buildWeb(args.book).catch((err) => {
  console.error(err);
  process.exit(1);
});
