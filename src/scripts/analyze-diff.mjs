import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const [basePath, scenePath, outDir] = process.argv.slice(2);

if (!basePath || !scenePath || !outDir) {
  console.error('Nutzung: node src/scripts/analyze-diff.mjs <base.png> <scene.png> <outDir>');
  process.exit(1);
}

function buildGridSvg(width, height, clusters) {
  const s = Math.max(1, height / 900);
  const lines = [];
  for (let i = 1; i < 10; i++) {
    const x = Math.round((width * i) / 10);
    const y = Math.round((height * i) / 10);
    lines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${height}" stroke="rgba(255,255,255,0.45)" stroke-width="${(1.5 * s).toFixed(1)}" stroke-dasharray="${Math.round(6 * s)},${Math.round(6 * s)}"/>`);
    lines.push(`<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="rgba(255,255,255,0.45)" stroke-width="${(1.5 * s).toFixed(1)}" stroke-dasharray="${Math.round(6 * s)},${Math.round(6 * s)}"/>`);
    lines.push(`<text x="${x + Math.round(4 * s)}" y="${Math.round(20 * s)}" fill="#ffffff" stroke="#000000" stroke-width="${(3 * s).toFixed(1)}" paint-order="stroke" font-size="${Math.round(16 * s)}" font-family="Arial, sans-serif" font-weight="bold">0.${i}</text>`);
    lines.push(`<text x="${Math.round(6 * s)}" y="${y - Math.round(4 * s)}" fill="#ffffff" stroke="#000000" stroke-width="${(3 * s).toFixed(1)}" paint-order="stroke" font-size="${Math.round(16 * s)}" font-family="Arial, sans-serif" font-weight="bold">0.${i}</text>`);
  }

  clusters.forEach((c, idx) => {
    const x1 = Math.round(c.minX * width);
    const y1 = Math.round(c.minY * height);
    const w = Math.max(Math.round(12 * s), Math.round((c.maxX - c.minX) * width));
    const h = Math.max(Math.round(12 * s), Math.round((c.maxY - c.minY) * height));
    const cx = Math.round(c.x * width);
    const cy = Math.round(c.y * height);
    const r = Math.max(Math.round(12 * s), Math.round(c.radius * height));
    const boxW = Math.round(126 * s);
    const boxH = Math.round(22 * s);

    lines.push(`<rect x="${x1}" y="${y1}" width="${w}" height="${h}" fill="none" stroke="#EF4444" stroke-width="${(3 * s).toFixed(1)}"/>`);
    lines.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#FACC15" stroke-width="${(2.5 * s).toFixed(1)}" stroke-dasharray="${Math.round(6 * s)},${Math.round(4 * s)}"/>`);
    lines.push(`<rect x="${x1}" y="${Math.max(0, y1 - Math.round(24 * s))}" width="${boxW}" height="${boxH}" rx="${Math.round(4 * s)}" fill="#EF4444"/>`);
    lines.push(`<text x="${x1 + Math.round(6 * s)}" y="${Math.max(Math.round(16 * s), y1 - Math.round(8 * s))}" fill="#FFFFFF" font-size="${Math.round(14 * s)}" font-family="Arial, sans-serif" font-weight="bold">#${idx + 1} (${c.x.toFixed(2)},${c.y.toFixed(2)})</text>`);
  });

  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${lines.join('')}</svg>`);
}

async function run() {
  await fs.mkdir(outDir, { recursive: true });

  const baseMeta = await sharp(basePath).metadata();
  const sceneMeta = await sharp(scenePath).metadata();
  const W = sceneMeta.width;
  const H = sceneMeta.height;

  // Arbeitsraster (960px bei 23MP-A0, 720px bei 4K, sonst 480px) für rauscharme Diff-Analyse
  const isMegaA0 = W >= 5000;
  const isHiRes = W >= 3000;
  const aw = isMegaA0 ? 960 : isHiRes ? 720 : 480;
  const ah = Math.max(1, Math.round((H / W) * aw));
  const blurSigma = isMegaA0 ? 1.0 : isHiRes ? 1.2 : 2.0;

  const baseRaw = await sharp(basePath)
    .resize(aw, ah, { fit: 'fill' })
    .removeAlpha()
    .blur(blurSigma)
    .raw()
    .toBuffer();

  const sceneRaw = await sharp(scenePath)
    .resize(aw, ah, { fit: 'fill' })
    .removeAlpha()
    .blur(blurSigma)
    .raw()
    .toBuffer();

  const count = aw * ah;
  const diff = new Float32Array(count);
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const p = i * 3;
    const d =
      Math.abs(baseRaw[p] - sceneRaw[p]) +
      Math.abs(baseRaw[p + 1] - sceneRaw[p + 1]) +
      Math.abs(baseRaw[p + 2] - sceneRaw[p + 2]);
    diff[i] = d;
    sum += d;
  }

  const mean = sum / count;
  let variance = 0;
  for (let i = 0; i < count; i++) {
    const delta = diff[i] - mean;
    variance += delta * delta;
  }
  const stdDev = Math.sqrt(variance / count);
  const threshold = Math.max(40, mean + 2.8 * stdDev);

  // Binärmaske + leichte Dilatation damit einzelne Figuren zusammenhängend bleiben
  const mask = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (diff[i] > threshold) mask[i] = 1;
  }

  const dilated = new Uint8Array(count);
  for (let y = 0; y < ah; y++) {
    for (let x = 0; x < aw; x++) {
      let hit = 0;
      for (let dy = -2; dy <= 2 && !hit; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= ah) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= aw) continue;
          if (mask[ny * aw + nx]) {
            hit = 1;
            break;
          }
        }
      }
      dilated[y * aw + x] = hit;
    }
  }

  // 4-Connected-Component-Clustering
  const visited = new Uint8Array(count);
  const clusters = [];
  const queue = new Int32Array(count);

  for (let i = 0; i < count; i++) {
    if (!dilated[i] || visited[i]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    visited[i] = 1;

    let minX = aw;
    let maxX = 0;
    let minY = ah;
    let maxY = 0;
    let area = 0;
    let energy = 0;
    let wx = 0;
    let wy = 0;

    while (head < tail) {
      const idx = queue[head++];
      const px = idx % aw;
      const py = (idx - px) / aw;
      const weight = Math.max(1, diff[idx]);

      area++;
      energy += diff[idx];
      wx += px * weight;
      wy += py * weight;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;

      const neighbors = [
        px > 0 ? idx - 1 : -1,
        px < aw - 1 ? idx + 1 : -1,
        py > 0 ? idx - aw : -1,
        py < ah - 1 ? idx + aw : -1
      ];
      for (const n of neighbors) {
        if (n >= 0 && dilated[n] && !visited[n]) {
          visited[n] = 1;
          queue[tail++] = n;
        }
      }
    }

    const minArea = isMegaA0 ? 18 : isHiRes ? 22 : 30;
    const minRadius = isMegaA0 ? 0.012 : isHiRes ? 0.016 : 0.025;
    if (area < minArea) continue; // Kleinstes Rauschen ignorieren
    const cx = wx / energy / aw;
    const cy = wy / energy / ah;
    const bw = (maxX - minX + 1) / aw;
    const bh = (maxY - minY + 1) / ah;
    const radius = Math.min(0.18, Math.max(minRadius, Math.max(bh, (bw * W) / H) * 0.55));

    clusters.push({
      x: Number(cx.toFixed(4)),
      y: Number(cy.toFixed(4)),
      radius: Number(radius.toFixed(4)),
      minX: Number((minX / aw).toFixed(4)),
      minY: Number((minY / ah).toFixed(4)),
      maxX: Number(((maxX + 1) / aw).toFixed(4)),
      maxY: Number(((maxY + 1) / ah).toFixed(4)),
      area,
      energy: Math.round(energy)
    });
  }

  clusters.sort((a, b) => b.energy - a.energy);
  const topClusters = clusters.slice(0, 8);

  // Overlay auf Originalbild erzeugen
  const overlaySvg = buildGridSvg(W, H, topClusters);
  await sharp(scenePath)
    .composite([{ input: overlaySvg, top: 0, left: 0 }])
    .png()
    .toFile(path.join(outDir, 'diff-overlay.png'));

  // Zoom-Crops der Top-Kandidaten (jeweils 360x360)
  for (let i = 0; i < Math.min(6, topClusters.length); i++) {
    const c = topClusters[i];
    const sideFactor = isMegaA0 ? 0.09 : isHiRes ? 0.13 : 0.24;
    const side = Math.min(W, H, Math.max(160, Math.round(Math.max(c.radius * H * 4.0, H * sideFactor))));
    let left = Math.round(c.x * W - side / 2);
    let top = Math.round(c.y * H - side / 2);
    left = Math.max(0, Math.min(W - side, left));
    top = Math.max(0, Math.min(H - side, top));

    await sharp(scenePath)
      .extract({ left, top, width: side, height: side })
      .resize(360, 360)
      .png()
      .toFile(path.join(outDir, `candidate-${i + 1}.png`));
  }

  console.log(JSON.stringify({
    baseSize: { width: baseMeta.width, height: baseMeta.height },
    sceneSize: { width: W, height: H },
    diffStats: { mean: Number(mean.toFixed(2)), stdDev: Number(stdDev.toFixed(2)), threshold: Number(threshold.toFixed(2)) },
    clusters: topClusters
  }, null, 2));
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
