import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const args = process.argv.slice(2);
const cmd = args[0];

function usage() {
  console.error('Nutzung:');
  console.error('  node src/scripts/patch-blend.mjs extract <scene.png> <cx> <cy> <patchPx> <outPatch.png>');
  console.error('  node src/scripts/patch-blend.mjs compare <baseScene.png> <editedPatch.png> <meta.json> <outCompare.png> [--feather 22]');
  console.error('  node src/scripts/patch-blend.mjs blend <baseScene.png> <editedPatch.png> <meta.json> <outScene.png> [--feather 22]');
  process.exit(1);
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function cmdCompare() {
  const [, baseScene, editedPatch, metaPath, outCompare] = args;
  if (!baseScene || !editedPatch || !metaPath || !outCompare) usage();

  let feather = 22;
  const fIdx = args.indexOf('--feather');
  if (fIdx !== -1 && args[fIdx + 1]) feather = Math.max(2, Number(args[fIdx + 1]) || 22);

  const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
  const { left, top, width, height, imgW, imgH, cx, cy } = meta;

  const baseMeta = await sharp(baseScene).metadata();
  if (baseMeta.width !== imgW || baseMeta.height !== imgH) {
    throw new Error(`Bildgröße stimmt nicht überein: ${baseMeta.width}x${baseMeta.height} vs ${imgW}x${imgH}`);
  }

  const [beforeBuf, afterBuf] = await Promise.all([
    sharp(baseScene).extract({ left, top, width, height }).removeAlpha().raw().toBuffer(),
    sharp(editedPatch).resize(width, height, { fit: 'fill', kernel: 'lanczos3' }).removeAlpha().raw().toBuffer()
  ]);

  const diffBuf = Buffer.alloc(width * height * 3);
  const fadeLeft = left > 0;
  const fadeRight = left + width < imgW;
  const fadeTop = top > 0;
  const fadeBottom = top + height < imgH;

  let diffSum = 0;
  let changedCnt = 0;
  let edgeDiffSum = 0;
  let edgeCnt = 0;
  const totalPx = width * height;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const d = (
        Math.abs(afterBuf[i] - beforeBuf[i]) +
        Math.abs(afterBuf[i + 1] - beforeBuf[i + 1]) +
        Math.abs(afterBuf[i + 2] - beforeBuf[i + 2])
      ) / 3;
      diffSum += d;
      if (d > 22) changedCnt++;

      const onEdge = (fadeLeft && x < feather)
        || (fadeRight && x >= width - feather)
        || (fadeTop && y < feather)
        || (fadeBottom && y >= height - feather);
      if (onEdge) {
        edgeDiffSum += d;
        edgeCnt++;
      }

      // Diff heatmap: neutral gray base, cyan for subtle changes, magenta/yellow for strong changes
      const baseGray = Math.round((beforeBuf[i] * 0.299 + beforeBuf[i + 1] * 0.587 + beforeBuf[i + 2] * 0.114) * 0.42);
      if (d <= 8) {
        diffBuf[i] = baseGray;
        diffBuf[i + 1] = baseGray;
        diffBuf[i + 2] = baseGray;
      } else if (d <= 28) {
        const t = (d - 8) / 20;
        diffBuf[i] = Math.round(baseGray * (1 - t));
        diffBuf[i + 1] = Math.round(baseGray + (220 - baseGray) * t);
        diffBuf[i + 2] = Math.round(baseGray + (255 - baseGray) * t);
      } else {
        const t = Math.min(1, (d - 28) / 48);
        diffBuf[i] = Math.round(235 + 20 * t);
        diffBuf[i + 1] = Math.round(45 + 165 * t * (d > 65 ? 1 : 0));
        diffBuf[i + 2] = Math.round(180 * (1 - t * 0.8));
      }
    }
  }

  const meanDiff = Number((diffSum / Math.max(1, totalPx)).toFixed(2));
  const changedPct = Number(((changedCnt / Math.max(1, totalPx)) * 100).toFixed(1));
  const edgeDiff = Number((edgeDiffSum / Math.max(1, edgeCnt)).toFixed(2));
  const edgeWarn = edgeDiff > 18;

  const panelW = Math.min(540, Math.max(320, width));
  const panelH = Math.round((height / width) * panelW);
  const pad = 12;
  const hdrH = 54;
  const sheetW = panelW * 3 + pad * 4;
  const sheetH = hdrH + panelH + 34 + pad;

  const [beforePng, afterPng, diffPng] = await Promise.all([
    sharp(beforeBuf, { raw: { width, height, channels: 3 } }).resize(panelW, panelH, { fit: 'fill' }).png().toBuffer(),
    sharp(afterBuf, { raw: { width, height, channels: 3 } }).resize(panelW, panelH, { fit: 'fill' }).png().toBuffer(),
    sharp(diffBuf, { raw: { width, height, channels: 3 } }).resize(panelW, panelH, { fit: 'fill' }).png().toBuffer()
  ]);

  const hdrColor = edgeWarn ? '#991b1b' : '#0f172a';
  const hdrTitle = `Patch (${Number(cx).toFixed(3)}, ${Number(cy).toFixed(3)}) · ${width}×${height} px · feather=${feather}px`;
  const hdrStats = `meanDiff=${meanDiff} · changed=${changedPct}% · edgeDiff=${edgeDiff}${edgeWarn ? ' ⚠ HOHER RAND-SPRUNG!' : ' ✓ Rand OK'}`;

  const overlaySvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${sheetH}">
    <rect width="${sheetW}" height="${sheetH}" fill="#1e293b"/>
    <rect x="${pad}" y="8" width="${sheetW - pad * 2}" height="42" rx="8" fill="${hdrColor}"/>
    <text x="${pad + 14}" y="26" fill="#ffffff" font-size="14" font-family="Arial, sans-serif" font-weight="bold">${escapeXml(hdrTitle)}</text>
    <text x="${pad + 14}" y="44" fill="${edgeWarn ? '#fef08a' : '#86efac'}" font-size="12" font-family="Arial, sans-serif" font-weight="bold">${escapeXml(hdrStats)}</text>
    <text x="${pad + panelW / 2}" y="${hdrH + panelH + 22}" text-anchor="middle" fill="#cbd5e1" font-size="13" font-family="Arial, sans-serif" font-weight="bold">VORHER (Original)</text>
    <text x="${pad * 2 + panelW * 1.5}" y="${hdrH + panelH + 22}" text-anchor="middle" fill="#86efac" font-size="13" font-family="Arial, sans-serif" font-weight="bold">NACHHER (Neu)</text>
    <text x="${pad * 3 + panelW * 2.5}" y="${hdrH + panelH + 22}" text-anchor="middle" fill="#f472b6" font-size="13" font-family="Arial, sans-serif" font-weight="bold">DIFF-HEATMAP (Cyan/Magenta)</text>
  </svg>`);

  await fs.mkdir(path.dirname(outCompare), { recursive: true });
  await sharp({ create: { width: sheetW, height: sheetH, channels: 4, background: { r: 30, g: 41, b: 59, alpha: 1 } } })
    .composite([
      { input: overlaySvg, left: 0, top: 0 },
      { input: beforePng, left: pad, top: hdrH },
      { input: afterPng, left: pad * 2 + panelW, top: hdrH },
      { input: diffPng, left: pad * 3 + panelW * 2, top: hdrH }
    ])
    .png()
    .toFile(outCompare);

  console.log(JSON.stringify({ ok: true, outCompare, meanDiff, changedPct, edgeDiff, edgeWarn, feather }));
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
  const tmpMetaPath = `${metaPath}.tmp.${process.pid}.${Date.now()}`;
  const patchMeta = { left, top, width: size, height: size, imgW, imgH, cx, cy };
  try {
    await fs.writeFile(tmpMetaPath, JSON.stringify(patchMeta, null, 2) + '\n', 'utf8');
    await fs.rename(tmpMetaPath, metaPath);
  } catch (err) {
    await fs.rm(tmpMetaPath, { force: true }).catch(() => {});
    throw err;
  }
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

  // Über temporären Buffer & atomares Rename schreiben, damit baseScene === outScene sicher funktioniert
  await fs.mkdir(path.dirname(outScene), { recursive: true });
  const composited = await sharp(baseScene)
    .composite([{ input: patchRgbaPng, left, top }])
    .png()
    .toBuffer();
  const tmpOut = `${outScene}.tmp.${process.pid}.${Date.now()}`;
  try {
    await fs.writeFile(tmpOut, composited);
    await fs.rename(tmpOut, outScene);
  } catch (err) {
    await fs.rm(tmpOut, { force: true }).catch(() => {});
    throw err;
  }

  console.log(JSON.stringify({ ok: true, outScene, left, top, width, height, feather }));
}

(async () => {
  if (cmd === 'extract') await cmdExtract();
  else if (cmd === 'compare') await cmdCompare();
  else if (cmd === 'blend') await cmdBlend();
  else usage();
})().catch((err) => {
  console.error('patch-blend Fehler:', err);
  process.exit(1);
});
