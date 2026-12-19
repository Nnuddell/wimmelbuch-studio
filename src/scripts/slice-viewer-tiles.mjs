import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function parseArgs(argv) {
  const args = { book: 'herr-niemand', scene: '', cols: 4, rows: 2, quality: 82 };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--book' && argv[i + 1]) args.book = argv[++i];
    else if (argv[i] === '--scene' && argv[i + 1]) args.scene = argv[++i];
    else if (argv[i] === '--cols' && argv[i + 1]) args.cols = Math.max(1, Number(argv[++i]) || 4);
    else if (argv[i] === '--rows' && argv[i + 1]) args.rows = Math.max(1, Number(argv[++i]) || 2);
    else if (argv[i] === '--quality' && argv[i + 1]) args.quality = Math.max(50, Math.min(98, Number(argv[++i]) || 82));
  }
  return args;
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.scene) {
    console.error('Nutzung: node src/scripts/slice-viewer-tiles.mjs --book <id> --scene <sceneId> [--cols 4 --rows 2 --quality 82]');
    process.exit(1);
  }

  const sceneDir = path.join(PROJECT_ROOT, 'books', args.book, 'assets', 'scenes', args.scene);
  const scenePath = path.join(sceneDir, 'scene.png');
  const tilesDir = path.join(sceneDir, 'tiles');

  const meta = await sharp(scenePath).metadata();
  const W = meta.width;
  const H = meta.height;
  if (!W || !H) throw new Error(`Konnte Bildgröße nicht lesen: ${scenePath}`);
  if (W % args.cols !== 0 || H % args.rows !== 0) {
    throw new Error(`Bildgröße ${W}x${H} ist nicht glatt durch ${args.cols}x${args.rows} teilbar.`);
  }

  const tileWidth = W / args.cols;
  const tileHeight = H / args.rows;

  await fs.rm(tilesDir, { recursive: true, force: true });
  await fs.mkdir(tilesDir, { recursive: true });

  const relBase = `assets/scenes/${args.scene}`;
  const items = [];
  for (let r = 0; r < args.rows; r++) {
    for (let c = 0; c < args.cols; c++) {
      const fileName = `t-${r}-${c}.webp`;
      await sharp(scenePath)
        .extract({ left: c * tileWidth, top: r * tileHeight, width: tileWidth, height: tileHeight })
        .webp({ quality: args.quality, effort: 5, smartSubsample: true })
        .toFile(path.join(tilesDir, fileName));
      items.push(`${relBase}/tiles/${fileName}`);
    }
  }

  const thumbPath = path.join(sceneDir, 'thumb.webp');
  await sharp(scenePath)
    .resize(960, 540, { fit: 'cover' })
    .webp({ quality: args.quality, effort: 5, smartSubsample: true })
    .toFile(thumbPath);

  const output = {
    thumb: `${relBase}/thumb.webp`,
    tiles: {
      width: W,
      height: H,
      cols: args.cols,
      rows: args.rows,
      tileWidth,
      tileHeight,
      items
    }
  };
  console.log(JSON.stringify(output, null, 2));
}

run().catch((err) => {
  console.error('slice-viewer-tiles Fehler:', err);
  process.exit(1);
});
