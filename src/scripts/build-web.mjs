import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function parseArgs(argv) {
  const args = { book: 'wo-steckt-leo' };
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
  await fs.copyFile(path.join(bookSrc, 'book.config.json'), path.join(bookDest, 'book.config.json'));
  await copyBookAssetsFiltered(path.join(bookSrc, 'assets'), path.join(bookDest, 'assets'));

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
