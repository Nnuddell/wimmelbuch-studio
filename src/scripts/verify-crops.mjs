import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function parseArgs(argv) {
  const args = { book: 'herr-niemand-tutorial', scene: '', out: '' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--book' && argv[i + 1]) args.book = argv[++i];
    else if (argv[i] === '--scene' && argv[i + 1]) args.scene = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

function escapeXml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.scene || !args.out) {
    console.error('Nutzung: node src/scripts/verify-crops.mjs --book <id> --scene <sceneId> --out <outDir>');
    process.exit(1);
  }

  const bookDir = path.join(PROJECT_ROOT, 'books', args.book);
  const config = JSON.parse(await fs.readFile(path.join(bookDir, 'book.config.json'), 'utf8'));
  const scene = config.scenes.find((s) => s.id === args.scene);
  if (!scene) {
    console.error(`Szene "${args.scene}" nicht gefunden in book.config.json.`);
    process.exit(1);
  }

  const charMap = new Map((config.characters || []).map((c) => [c.id, c]));
  const imgPath = path.join(bookDir, scene.image);
  const meta = await sharp(imgPath).metadata();
  const W = meta.width;
  const H = meta.height;

  await fs.mkdir(args.out, { recursive: true });

  // Gesamtbild mit 10%-Raster und allen Zielkreisen (exakte radius * H Konvention)
  const s = Math.max(1, H / 900);
  const svgParts = [];
  for (let i = 1; i < 10; i++) {
    const x = Math.round((W * i) / 10);
    const y = Math.round((H * i) / 10);
    svgParts.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="rgba(255,255,255,0.45)" stroke-width="${(1.5 * s).toFixed(1)}" stroke-dasharray="${Math.round(6 * s)},${Math.round(6 * s)}"/>`);
    svgParts.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="rgba(255,255,255,0.45)" stroke-width="${(1.5 * s).toFixed(1)}" stroke-dasharray="${Math.round(6 * s)},${Math.round(6 * s)}"/>`);
    svgParts.push(`<text x="${x + Math.round(4 * s)}" y="${Math.round(22 * s)}" fill="#fff" stroke="#000" stroke-width="${(3 * s).toFixed(1)}" paint-order="stroke" font-size="${Math.round(16 * s)}" font-family="Arial, sans-serif" font-weight="bold">0.${i}</text>`);
    svgParts.push(`<text x="${Math.round(6 * s)}" y="${y - Math.round(4 * s)}" fill="#fff" stroke="#000" stroke-width="${(3 * s).toFixed(1)}" paint-order="stroke" font-size="${Math.round(16 * s)}" font-family="Arial, sans-serif" font-weight="bold">0.${i}</text>`);
  }

  scene.targets.forEach((t, idx) => {
    const cx = t.x * W;
    const cy = t.y * H;
    const rx = (t.rx ?? t.radius) * H;
    const ry = (t.ry ?? t.radius) * H;
    const rotDeg = Number(t.rot) || 0;
    const rotRad = (rotDeg * Math.PI) / 180;
    const maxR = Math.max(rx, ry);
    const ch = t.characterId ? charMap.get(t.characterId) : null;
    const color = t.markerColor || ch?.markerColor || '#F97316';
    const num = idx + 1;
    const rotAttr = rotDeg !== 0 ? ` transform="rotate(${rotDeg} ${cx} ${cy})"` : '';
    const shapeAttr = t.rx !== undefined || t.ry !== undefined || rotDeg !== 0
      ? `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"${rotAttr}`
      : `<circle cx="${cx}" cy="${cy}" r="${maxR}"`;
    const bx = cx + Math.cos(rotRad) * rx * 0.72 - Math.sin(rotRad) * (-ry * 0.72);
    const by = cy + Math.sin(rotRad) * rx * 0.72 + Math.cos(rotRad) * (-ry * 0.72);

    svgParts.push(`${shapeAttr} fill="none" stroke="#FFFFFF" stroke-width="${(4.5 * s).toFixed(1)}"/>`);
    svgParts.push(`${shapeAttr} fill="none" stroke="${color}" stroke-width="${(2.6 * s).toFixed(1)}"/>`);
    svgParts.push(`<circle cx="${bx}" cy="${by}" r="${Math.round(11 * s)}" fill="${color}" stroke="#FFFFFF" stroke-width="${(2 * s).toFixed(1)}"/>`);
    svgParts.push(`<text x="${bx}" y="${by + 4 * s}" text-anchor="middle" fill="#FFFFFF" font-size="${Math.round(12 * s)}" font-family="Arial, sans-serif" font-weight="bold">${num}</text>`);
    svgParts.push(`<text x="${cx}" y="${cy + maxR + 16 * s}" text-anchor="middle" fill="#FFFFFF" stroke="#000000" stroke-width="${(3.5 * s).toFixed(1)}" paint-order="stroke" font-size="${Math.round(13 * s)}" font-family="Arial, sans-serif" font-weight="bold">${escapeXml(t.label)}</text>`);
  });

  const gridPath = path.join(args.out, `${scene.id}-grid-verify.png`);
  await sharp(imgPath)
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${svgParts.join('')}</svg>`), top: 0, left: 0 }])
    .png()
    .toFile(gridPath);

  // Einzelne 360x360 Zoom-Crops pro Ziel mit gestricheltem Zielring + Fadenkreuz
  const cropPaths = [];
  for (let idx = 0; idx < scene.targets.length; idx++) {
    const t = scene.targets[idx];
    const ch = t.characterId ? charMap.get(t.characterId) : null;
    const color = t.markerColor || ch?.markerColor || '#F97316';
    const rxPx = (t.rx ?? t.radius) * H;
    const ryPx = (t.ry ?? t.radius) * H;
    const rPx = Math.max(rxPx, ryPx);
    const sideFactor = H >= 3000 ? 0.08 : H >= 2000 ? 0.11 : 0.16;
    const side = Math.min(W, H, Math.max(160, Math.round(Math.max(rPx * 4.2, H * sideFactor))));
    const tx = t.x * W;
    const ty = t.y * H;

    let left = Math.round(tx - side / 2);
    let top = Math.round(ty - side / 2);
    left = Math.max(0, Math.min(W - side, left));
    top = Math.max(0, Math.min(H - side, top));

    const outSize = 420;
    const scale = outSize / side;
    const rx = (tx - left) * scale;
    const ry = (ty - top) * scale;
    const erx = rxPx * scale;
    const ery = ryPx * scale;
    const rotDeg = Number(t.rot) || 0;
    const rotAttr = rotDeg !== 0 ? ` transform="rotate(${rotDeg} ${rx} ${ry})"` : '';
    const dimTag = t.rx !== undefined || t.ry !== undefined
      ? `rx=${(t.rx ?? t.radius).toFixed(3)},ry=${(t.ry ?? t.radius).toFixed(3)}${rotDeg ? `,rot=${rotDeg}` : ''}`
      : `r=${t.radius.toFixed(3)}${rotDeg ? `,rot=${rotDeg}` : ''}`;

    const cropSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${outSize}" height="${outSize}">
      <ellipse cx="${rx}" cy="${ry}" rx="${erx}" ry="${ery}"${rotAttr} fill="none" stroke="#FFFFFF" stroke-width="3.2" opacity="0.9"/>
      <ellipse cx="${rx}" cy="${ry}" rx="${erx}" ry="${ery}"${rotAttr} fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="6,4"/>
      <line x1="${rx - 8}" y1="${ry}" x2="${rx + 8}" y2="${ry}" stroke="#FFFFFF" stroke-width="2.5"/>
      <line x1="${rx}" y1="${ry - 8}" x2="${rx}" y2="${ry + 8}" stroke="#FFFFFF" stroke-width="2.5"/>
      <line x1="${rx - 7}" y1="${ry}" x2="${rx + 7}" y2="${ry}" stroke="${color}" stroke-width="1.5"/>
      <line x1="${rx}" y1="${ry - 7}" x2="${rx}" y2="${ry + 7}" stroke="${color}" stroke-width="1.5"/>
      <rect x="8" y="8" width="404" height="28" rx="6" fill="rgba(15,23,42,0.78)"/>
      <text x="16" y="27" fill="#FFFFFF" font-size="13" font-family="Arial, sans-serif" font-weight="bold">#${idx + 1} ${escapeXml(t.label)} (${t.x.toFixed(3)}, ${t.y.toFixed(3)}, ${dimTag})</text>
    </svg>`);

    const cropPath = path.join(args.out, `${scene.id}-crop-${idx + 1}-${t.id}.png`);
    await sharp(imgPath)
      .extract({ left, top, width: side, height: side })
      .resize(outSize, outSize)
      .composite([{ input: cropSvg, top: 0, left: 0 }])
      .png()
      .toFile(cropPath);
    cropPaths.push(cropPath);
  }

  console.log(`Grid-Prüfbild erstellt: ${gridPath}`);
  console.log(`Zoom-Crops erstellt (${cropPaths.length}):`);
  for (const p of cropPaths) console.log(`  - ${p}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
