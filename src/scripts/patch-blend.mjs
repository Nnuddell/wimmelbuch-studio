import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const args = process.argv.slice(2);
const cmd = args[0];

function usage() {
  console.error('Nutzung:');
  console.error('  node src/scripts/patch-blend.mjs extract <scene.png> <cx> <cy> <patchPx> <outPatch.png>');
  console.error('  node src/scripts/patch-blend.mjs blend <baseScene.png> <editedPatch.png> <meta.json> <outScene.png> [--feather 22]');
  process.exit(1);
}

async function cmdExtract() {
  const [, scenePath, cxStr, cyStr, patchPxStr, outPatch] = args;
  if (!scenePath || !cxStr || !cyStr || !patchPxStr || !outPatch) usage();

  const cx = Number(cxStr);
  const cy = Number(cyStr);
  const reqSize = Math.round(Number(patchPxStr));
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(reqSize) || reqSize < 64) {
    throw new Error('Ungültige Parameter für extract.');
  }

  const meta = await sharp(scenePath).metadata();
  const imgW = meta.width;
  const imgH = meta.height;
  const size = Math.min(reqSize, imgW, imgH);

  let left = Math.round(cx * imgW - size / 2);
  let top = Math.round(cy * imgH - size / 2);
  left = Math.max(0, Math.min(imgW - size, left));
  top = Math.max(0, Math.min(imgH - size, top));

  await fs.mkdir(path.dirname(outPatch), { recursive: true });
  await sharp(scenePath)
    .extract({ left, top, width: size, height: size })
    .resize(size * 2, size * 2, { kernel: 'lanczos3' })
    .png()
    .toFile(outPatch);

  const metaPath = `${outPatch}.meta.json`;
  const patchMeta = { left, top, width: size, height: size, imgW, imgH, cx, cy };
  await fs.writeFile(metaPath, JSON.stringify(patchMeta, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ ok: true, outPatch, metaPath, ...patchMeta }));
}

async function cmdBlend() {
  const [, baseScene, editedPatch, metaPath, outScene] = args;
  if (!baseScene || !editedPatch || !metaPath || !outScene) usage();

  let feather = 22;
  const fIdx = args.indexOf('--feather');
  if (fIdx !== -1 && args[fIdx + 1]) feather = Math.max(2, Number(args[fIdx + 1]) || 22);

  const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
  const { left, top, width, height, imgW, imgH } = meta;

  const baseMeta = await sharp(baseScene).metadata();
  if (baseMeta.width !== imgW || baseMeta.height !== imgH) {
    throw new Error(`Bildgröße stimmt nicht überein: ${baseMeta.width}x${baseMeta.height} vs ${imgW}x${imgH}`);
  }

  // Editiertes Patch sauber auf Original-Pixelgröße zurückskalieren
  const rgbBuf = await sharp(editedPatch)
    .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer();

  // Weiche Rand-Alpha-Maske (respektiert echte Bildkanten ohne unnötiges Ausblenden)
  const fadeLeft = left > 0;
  const fadeRight = left + width < imgW;
  const fadeTop = top > 0;
  const fadeBottom = top + height < imgH;

  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    let ay = 1;
    if (fadeTop && y < feather) ay = Math.min(ay, y / feather);
    if (fadeBottom && y >= height - feather) ay = Math.min(ay, (height - 1 - y) / feather);

    for (let x = 0; x < width; x++) {
      let ax = 1;
      if (fadeLeft && x < feather) ax = Math.min(ax, x / feather);
      if (fadeRight && x >= width - feather) ax = Math.min(ax, (width - 1 - x) / feather);

      // Sanfte Cosine-Rampen für komplett unsichtbare Übergänge
      const t = Math.max(0, Math.min(1, Math.min(ax, ay)));
      const alpha = Math.round((0.5 - 0.5 * Math.cos(Math.PI * t)) * 255);

      const srcIdx = (y * width + x) * 3;
      const dstIdx = (y * width + x) * 4;
      rgba[dstIdx] = rgbBuf[srcIdx];
      rgba[dstIdx + 1] = rgbBuf[srcIdx + 1];
      rgba[dstIdx + 2] = rgbBuf[srcIdx + 2];
      rgba[dstIdx + 3] = alpha;
    }
  }

  const patchRgbaPng = await sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer();

  // Über temporären Buffer schreiben, damit baseScene === outScene sicher funktioniert
  await fs.mkdir(path.dirname(outScene), { recursive: true });
  const composited = await sharp(baseScene)
    .composite([{ input: patchRgbaPng, left, top }])
    .png()
    .toBuffer();
  await fs.writeFile(outScene, composited);

  console.log(JSON.stringify({ ok: true, outScene, left, top, width, height, feather }));
}

(async () => {
  if (cmd === 'extract') await cmdExtract();
  else if (cmd === 'blend') await cmdBlend();
  else usage();
})().catch((err) => {
  console.error('patch-blend Fehler:', err);
  process.exit(1);
});
