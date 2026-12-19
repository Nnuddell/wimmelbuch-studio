import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

export const GRIDS = {
  '2x2': {
    canvasW: 2688,
    canvasH: 1512,
    tileW: 1536,
    tileH: 864,
    overlapW: 384,
    overlapH: 216,
    cols: [0, 1152],
    rows: [0, 648],
    tiles: {
      TL: { left: 0, top: 0, width: 1536, height: 864, featherLeft: 0, featherTop: 0 },
      TR: { left: 1152, top: 0, width: 1536, height: 864, featherLeft: 180, featherTop: 0 },
      BL: { left: 0, top: 648, width: 1536, height: 864, featherLeft: 0, featherTop: 120 },
      BR: { left: 1152, top: 648, width: 1536, height: 864, featherLeft: 180, featherTop: 120 }
    },
    seams: [
      { name: 'seam-center.png', left: 1024, top: 436, width: 640, height: 640 },
      { name: 'seam-vertical.png', left: 1024, top: 100, width: 640, height: 480 },
      { name: 'seam-horizontal.png', left: 320, top: 516, width: 640, height: 480 }
    ]
  },
  '3x3': {
    canvasW: 4032,
    canvasH: 2268,
    tileW: 1536,
    tileH: 864,
    overlapW: 288,
    overlapH: 162,
    cols: [0, 1248, 2496],
    rows: [0, 702, 1404],
    tiles: Object.fromEntries(
      [0, 1, 2].flatMap((r) =>
        [0, 1, 2].map((c) => {
          const cols = [0, 1248, 2496];
          const rows = [0, 702, 1404];
          return [
            `R${r}C${c}`,
            {
              left: cols[c],
              top: rows[r],
              width: 1536,
              height: 864,
              featherLeft: c > 0 ? 150 : 0,
              featherTop: r > 0 ? 90 : 0
            }
          ];
        })
      )
    ),
    seams: [
      { name: 'junction-00.png', left: 1072, top: 463, width: 640, height: 640 },
      { name: 'junction-01.png', left: 2320, top: 463, width: 640, height: 640 },
      { name: 'junction-10.png', left: 1072, top: 1165, width: 640, height: 640 },
      { name: 'junction-11.png', left: 2320, top: 1165, width: 640, height: 640 }
    ]
  },
  '5x5': {
    canvasW: 6400,
    canvasH: 3600,
    tileW: 1536,
    tileH: 864,
    overlapW: 320,
    overlapH: 180,
    cols: [0, 1216, 2432, 3648, 4864],
    rows: [0, 684, 1368, 2052, 2736],
    tiles: Object.fromEntries(
      [0, 1, 2, 3, 4].flatMap((r) =>
        [0, 1, 2, 3, 4].map((c) => {
          const cols = [0, 1216, 2432, 3648, 4864];
          const rows = [0, 684, 1368, 2052, 2736];
          return [
            `R${r}C${c}`,
            {
              left: cols[c],
              top: rows[r],
              width: 1536,
              height: 864,
              featherLeft: c > 0 ? 160 : 0,
              featherTop: r > 0 ? 90 : 0
            }
          ];
        })
      )
    ),
    seams: [0, 1, 2, 3].flatMap((r) =>
      [0, 1, 2, 3].map((c) => {
        const cols = [0, 1216, 2432, 3648, 4864];
        const rows = [0, 684, 1368, 2052, 2736];
        const cx = cols[c + 1] + 160;
        const cy = rows[r + 1] + 90;
        return {
          name: `junction-${r}${c}.png`,
          left: Math.max(0, Math.min(6400 - 640, cx - 320)),
          top: Math.max(0, Math.min(3600 - 640, cy - 320)),
          width: 640,
          height: 640
        };
      })
    )
  }
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstepCos(t) {
  const u = clamp(t, 0, 1);
  return 0.5 - 0.5 * Math.cos(Math.PI * u);
}

/**
 * Fast separable 1D box blur (O(1) per pixel via running sum) applied twice for a Gaussian-like halo.
 */
function boxBlur2D(src, width, height, radius, passes = 2) {
  let cur = new Float32Array(src);
  const tmp = new Float32Array(width * height);
  const out = new Float32Array(width * height);

  for (let p = 0; p < passes; p++) {
    // Horizontal pass
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      let sum = 0;
      let count = 0;
      for (let x = 0; x <= Math.min(radius, width - 1); x++) {
        sum += cur[rowOff + x];
        count++;
      }
      for (let x = 0; x < width; x++) {
        tmp[rowOff + x] = sum / count;
        const addX = x + radius + 1;
        const remX = x - radius;
        if (addX < width) {
          sum += cur[rowOff + addX];
          count++;
        }
        if (remX >= 0) {
          sum -= cur[rowOff + remX];
          count--;
        }
      }
    }
    // Vertical pass
    for (let x = 0; x < width; x++) {
      let sum = 0;
      let count = 0;
      for (let y = 0; y <= Math.min(radius, height - 1); y++) {
        sum += tmp[y * width + x];
        count++;
      }
      for (let y = 0; y < height; y++) {
        out[y * width + x] = sum / count;
        const addY = y + radius + 1;
        const remY = y - radius;
        if (addY < height) {
          sum += tmp[addY * width + x];
          count++;
        }
        if (remY >= 0) {
          sum -= tmp[remY * width + x];
          count--;
        }
      }
    }
    cur = out.slice();
  }
  return out;
}

function buildForegroundMask(rgbBuf, emptyBuf, width, height) {
  const n = width * height;
  const raw = new Float32Array(n);
  if (!emptyBuf) return raw;
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const diff = (
      Math.abs(rgbBuf[o] - emptyBuf[o]) +
      Math.abs(rgbBuf[o + 1] - emptyBuf[o + 1]) +
      Math.abs(rgbBuf[o + 2] - emptyBuf[o + 2])
    ) / 3;
    raw[i] = diff > 20 ? Math.min(255, (diff - 20) * 3.5) : 0;
  }
  return boxBlur2D(raw, width, height, 14, 2);
}

function smooth1D(arr, radius, minVal, maxVal) {
  const n = arr.length;
  const out = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let cnt = 0;
    const lo = Math.max(0, i - radius);
    const hi = Math.min(n - 1, i + radius);
    for (let j = lo; j <= hi; j++) {
      sum += arr[j];
      cnt++;
    }
    out[i] = clamp(Math.round(sum / cnt), minVal, maxVal);
  }
  return out;
}

/**
 * Computes minimum-energy vertical seam x(y) across band [margin, bandW - 1 - margin].
 */
function computeVerticalSeam(bufA, bufB, fgA, fgB, tileW, tileH, bandW, margin = 14) {
  const maxX = bandW - 1 - margin;
  const minX = margin;
  const dp = new Float64Array(tileH * bandW);
  const back = new Int8Array(tileH * bandW);
  const mid = bandW / 2;
  const edgeSpanB = Math.min(22, bandW - 1);
  const edgeSpanA = Math.min(22, bandW - 1);

  for (let y = 0; y < tileH; y++) {
    let hasStubB = false;
    let hasStubA = false;
    const rOff = y * tileW;
    for (let x = 0; x < edgeSpanB; x++) {
      if (fgB[rOff + x] > 40) { hasStubB = true; break; }
    }
    for (let x = bandW - edgeSpanA; x < bandW; x++) {
      if (fgA[rOff + x] > 40) { hasStubA = true; break; }
    }

    const rowDpOff = y * bandW;
    for (let x = 0; x < bandW; x++) {
      if (x < minX || x > maxX) {
        dp[rowDpOff + x] = 1e15;
        continue;
      }
      const pIdx = rOff + x;
      const o = pIdx * 3;
      const diffAB = (
        Math.abs(bufA[o] - bufB[o]) +
        Math.abs(bufA[o + 1] - bufB[o + 1]) +
        Math.abs(bufA[o + 2] - bufB[o + 2])
      ) / 3;
      const fgPen = 4.5 * Math.max(fgA[pIdx], fgB[pIdx]);
      const centerBias = 0.08 * Math.abs(x - mid);
      let stubPen = 0;
      if (hasStubB && x < 28) stubPen += 420;
      if (hasStubA && x > bandW - 29) stubPen += 420;
      const cost = diffAB + fgPen + centerBias + stubPen;

      if (y === 0) {
        dp[rowDpOff + x] = cost;
      } else {
        const prevOff = (y - 1) * bandW;
        let best = 1e18;
        let bestDx = 0;
        for (let dx = -3; dx <= 3; dx++) {
          const px = x + dx;
          if (px < minX || px > maxX) continue;
          const cand = dp[prevOff + px] + 12 * dx * dx;
          if (cand < best) {
            best = cand;
            bestDx = dx;
          }
        }
        dp[rowDpOff + x] = cost + best;
        back[rowDpOff + x] = bestDx;
      }
    }
  }

  let endX = Math.round(mid);
  let bestEnd = 1e18;
  const lastOff = (tileH - 1) * bandW;
  for (let x = minX; x <= maxX; x++) {
    if (dp[lastOff + x] < bestEnd) {
      bestEnd = dp[lastOff + x];
      endX = x;
    }
  }

  const rawPath = new Int32Array(tileH);
  let cx = endX;
  for (let y = tileH - 1; y >= 0; y--) {
    rawPath[y] = cx;
    if (y > 0) cx += back[y * bandW + cx];
  }
  const seam = smooth1D(rawPath, 4, minX, maxX);
  return { seam, avgCost: bestEnd / tileH };
}

/**
 * Computes minimum-energy horizontal seam y(x) across band [margin, bandH - 1 - margin].
 */
function computeHorizontalSeam(bufA, bufB, fgA, fgB, tileW, tileH, bandH, margin = 14) {
  const maxY = bandH - 1 - margin;
  const minY = margin;
  const dp = new Float64Array(tileW * bandH);
  const back = new Int8Array(tileW * bandH);
  const mid = bandH / 2;
  const edgeSpanB = Math.min(18, bandH - 1);
  const edgeSpanA = Math.min(18, bandH - 1);

  for (let x = 0; x < tileW; x++) {
    let hasStubB = false;
    let hasStubA = false;
    for (let y = 0; y < edgeSpanB; y++) {
      if (fgB[y * tileW + x] > 40) { hasStubB = true; break; }
    }
    for (let y = bandH - edgeSpanA; y < bandH; y++) {
      if (fgA[y * tileW + x] > 40) { hasStubA = true; break; }
    }

    const colDpOff = x * bandH;
    for (let y = 0; y < bandH; y++) {
      if (y < minY || y > maxY) {
        dp[colDpOff + y] = 1e15;
        continue;
      }
      const pIdx = y * tileW + x;
      const o = pIdx * 3;
      const diffAB = (
        Math.abs(bufA[o] - bufB[o]) +
        Math.abs(bufA[o + 1] - bufB[o + 1]) +
        Math.abs(bufA[o + 2] - bufB[o + 2])
      ) / 3;
      const fgPen = 4.5 * Math.max(fgA[pIdx], fgB[pIdx]);
      const centerBias = 0.08 * Math.abs(y - mid);
      let stubPen = 0;
      if (hasStubB && y < 24) stubPen += 420;
      if (hasStubA && y > bandH - 25) stubPen += 420;
      const cost = diffAB + fgPen + centerBias + stubPen;

      if (x === 0) {
        dp[colDpOff + y] = cost;
      } else {
        const prevOff = (x - 1) * bandH;
        let best = 1e18;
        let bestDy = 0;
        for (let dy = -3; dy <= 3; dy++) {
          const py = y + dy;
          if (py < minY || py > maxY) continue;
          const cand = dp[prevOff + py] + 12 * dy * dy;
          if (cand < best) {
            best = cand;
            bestDy = dy;
          }
        }
        dp[colDpOff + y] = cost + best;
        back[colDpOff + y] = bestDy;
      }
    }
  }

  let endY = Math.round(mid);
  let bestEnd = 1e18;
  const lastOff = (tileW - 1) * bandH;
  for (let y = minY; y <= maxY; y++) {
    if (dp[lastOff + y] < bestEnd) {
      bestEnd = dp[lastOff + y];
      endY = y;
    }
  }

  const rawPath = new Int32Array(tileW);
  let cy = endY;
  for (let x = tileW - 1; x >= 0; x--) {
    rawPath[x] = cy;
    if (x > 0) cy += back[x * bandH + cy];
  }
  const seam = smooth1D(rawPath, 4, minY, maxY);
  return { seam, avgCost: bestEnd / tileW };
}

function medianValue(arr) {
  if (!arr.length) return 0;
  arr.sort((a, b) => a - b);
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

function computeToneOffset(bufA, bufB, fgA, fgB, tileW, tileH, seamX, seamY) {
  const rs = [];
  const gs = [];
  const bs = [];
  const seen = new Uint8Array(tileW * tileH);

  const samplePx = (x, y) => {
    if (x < 0 || x >= tileW || y < 0 || y >= tileH) return;
    const pIdx = y * tileW + x;
    if (seen[pIdx]) return;
    seen[pIdx] = 1;
    if (fgA[pIdx] >= 25 || fgB[pIdx] >= 25) return;
    const o = pIdx * 3;
    const dr = bufA[o] - bufB[o];
    const dg = bufA[o + 1] - bufB[o + 1];
    const db = bufA[o + 2] - bufB[o + 2];
    const diffAB = (Math.abs(dr) + Math.abs(dg) + Math.abs(db)) / 3;
    if (diffAB < 35) {
      rs.push(dr);
      gs.push(dg);
      bs.push(db);
    }
  };

  if (seamX) {
    for (let y = 0; y < tileH; y++) {
      const sx = seamX[y];
      if (seamY && y < seamY[sx]) continue;
      for (let d = -6; d <= 6; d++) samplePx(sx + d, y);
    }
  }
  if (seamY) {
    for (let x = 0; x < tileW; x++) {
      const sy = seamY[x];
      if (seamX && x < seamX[sy]) continue;
      for (let d = -6; d <= 6; d++) samplePx(x, sy + d);
    }
  }

  if (rs.length < 150) return [0, 0, 0];
  return [
    Math.round(clamp(medianValue(rs), -14, 14)),
    Math.round(clamp(medianValue(gs), -14, 14)),
    Math.round(clamp(medianValue(bs), -14, 14))
  ];
}

/**
 * In-memory smart seam stitcher operating directly on a full canvas RGB buffer (`canvasW * canvasH * 3`).
 * Mutates `canvasRgb` in place and returns diagnostics.
 */
export function stitchTileBuffer({
  canvasRgb,
  canvasW,
  emptyRgb = null,
  spec,
  tileRgb,
  overlapW,
  overlapH,
  smartSeam = true,
  featherHalf = 10,
  toneMatch = true
}) {
  const { left, top, width: w, height: h, featherLeft, featherTop } = spec;
  const hasLeft = featherLeft > 0;
  const hasTop = featherTop > 0;

  if (!hasLeft && !hasTop) {
    for (let y = 0; y < h; y++) {
      const dstOff = ((top + y) * canvasW + left) * 3;
      const srcOff = y * w * 3;
      canvasRgb.set(tileRgb.subarray(srcOff, srcOff + w * 3), dstOff);
    }
    return { mode: smartSeam ? 'smart-seam' : 'legacy', toneOffset: [0, 0, 0], avgSeamCost: 0 };
  }

  if (!smartSeam) {
    for (let y = 0; y < h; y++) {
      let ay = 1;
      if (featherTop > 0 && y < featherTop) ay = Math.min(ay, y / featherTop);
      const dstRow = ((top + y) * canvasW + left) * 3;
      const srcRow = y * w * 3;
      for (let x = 0; x < w; x++) {
        let ax = 1;
        if (featherLeft > 0 && x < featherLeft) ax = Math.min(ax, x / featherLeft);
        const alpha = smoothstepCos(Math.min(ax, ay));
        const inv = 1 - alpha;
        const d = dstRow + x * 3;
        const s = srcRow + x * 3;
        canvasRgb[d] = Math.round(canvasRgb[d] * inv + tileRgb[s] * alpha);
        canvasRgb[d + 1] = Math.round(canvasRgb[d + 1] * inv + tileRgb[s + 1] * alpha);
        canvasRgb[d + 2] = Math.round(canvasRgb[d + 2] * inv + tileRgb[s + 2] * alpha);
      }
    }
    return { mode: 'legacy', toneOffset: [0, 0, 0], avgSeamCost: 0 };
  }

  // Extract patch A (existing canvas) and optional patch E (empty architecture)
  const bufA = Buffer.allocUnsafe(w * h * 3);
  const bufE = emptyRgb ? Buffer.allocUnsafe(w * h * 3) : null;
  for (let y = 0; y < h; y++) {
    const cOff = ((top + y) * canvasW + left) * 3;
    const pOff = y * w * 3;
    bufA.set(canvasRgb.subarray(cOff, cOff + w * 3), pOff);
    if (bufE) bufE.set(emptyRgb.subarray(cOff, cOff + w * 3), pOff);
  }

  const fgA = buildForegroundMask(bufA, bufE, w, h);
  const fgB = buildForegroundMask(tileRgb, bufE, w, h);

  let seamX = null;
  let seamY = null;
  const costs = [];

  if (hasLeft) {
    const resX = computeVerticalSeam(bufA, tileRgb, fgA, fgB, w, h, overlapW, 14);
    seamX = resX.seam;
    costs.push(resX.avgCost);
  }
  if (hasTop) {
    const resY = computeHorizontalSeam(bufA, tileRgb, fgA, fgB, w, h, overlapH, 14);
    seamY = resY.seam;
    costs.push(resY.avgCost);
  }

  const toneOffset = toneMatch
    ? computeToneOffset(bufA, tileRgb, fgA, fgB, w, h, seamX, seamY)
    : [0, 0, 0];
  const [dR, dG, dB] = toneOffset;
  const hasToneShift = dR !== 0 || dG !== 0 || dB !== 0;

  const half = Math.max(1, Number(featherHalf) || 10);
  const invSpan = 1 / (2 * half);
  const toneDecay = 180;

  for (let y = 0; y < h; y++) {
    const dstRow = ((top + y) * canvasW + left) * 3;
    const srcRow = y * w * 3;
    const sx = seamX ? seamX[y] : -1e9;
    for (let x = 0; x < w; x++) {
      const sy = seamY ? seamY[x] : -1e9;
      const alphaX = seamX ? smoothstepCos((x - (sx - half)) * invSpan) : 1;
      const alphaY = seamY ? smoothstepCos((y - (sy - half)) * invSpan) : 1;
      const alpha = alphaX * alphaY;
      if (alpha <= 0) continue;

      const s = srcRow + x * 3;
      const d = dstRow + x * 3;

      let br = tileRgb[s];
      let bg = tileRgb[s + 1];
      let bb = tileRgb[s + 2];

      if (hasToneShift) {
        const distX = seamX ? Math.max(0, x - sx) : 1e9;
        const distY = seamY ? Math.max(0, y - sy) : 1e9;
        const dist = Math.min(distX, distY);
        if (dist < toneDecay) {
          const wTone = 0.5 + 0.5 * Math.cos(Math.PI * (dist / toneDecay));
          br = clamp(br + dR * wTone, 0, 255);
          bg = clamp(bg + dG * wTone, 0, 255);
          bb = clamp(bb + dB * wTone, 0, 255);
        }
      }

      if (alpha >= 1) {
        canvasRgb[d] = Math.round(br);
        canvasRgb[d + 1] = Math.round(bg);
        canvasRgb[d + 2] = Math.round(bb);
      } else {
        const inv = 1 - alpha;
        canvasRgb[d] = Math.round(canvasRgb[d] * inv + br * alpha);
        canvasRgb[d + 1] = Math.round(canvasRgb[d + 1] * inv + bg * alpha);
        canvasRgb[d + 2] = Math.round(canvasRgb[d + 2] * inv + bb * alpha);
      }
    }
  }

  return {
    mode: 'smart-seam',
    toneOffset,
    avgSeamCost: costs.length ? Number((costs.reduce((a, b) => a + b, 0) / costs.length).toFixed(2)) : 0
  };
}

function makeLabelSvg(width, height, text, fontSize = 16) {
  const boxW = Math.max(66, Math.round(text.length * fontSize * 0.68 + 18));
  const boxH = fontSize + 12;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<rect x="6" y="6" width="${boxW}" height="${boxH}" rx="5" fill="rgba(0,0,0,0.78)"/>` +
    `<text x="${6 + boxW / 2}" y="${6 + fontSize + 2}" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="${fontSize}" font-weight="bold">${text}</text>` +
    `</svg>`
  );
}

/**
 * Generates junction PNGs + labeled `audit-16-junctions.jpg`, `audit-vertical-seams.jpg`, and `audit-horizontal-seams.jpg`.
 */
export async function generateFullSeamAudit(canvasPath, outDir, gridKey = '5x5') {
  const grid = GRIDS[gridKey];
  if (!grid) throw new Error(`Unbekanntes Grid "${gridKey}"`);
  await fs.mkdir(outDir, { recursive: true });

  // Cache decoded full canvas in memory once for fast extraction
  const baseImg = sharp(canvasPath);

  for (const s of grid.seams) {
    await baseImg.clone()
      .extract({ left: s.left, top: s.top, width: s.width, height: s.height })
      .png()
      .toFile(path.join(outDir, s.name));
  }

  const outputs = [...grid.seams.map((s) => s.name)];

  if (gridKey === '5x5') {
    // 1) audit-16-junctions.jpg (4x4 grid J-00..J-33, 1460x1460)
    const jTiles = [];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const lbl = `J-${r}${c}`;
        const buf = await sharp(path.join(outDir, `junction-${r}${c}.png`))
          .resize(360, 360)
          .composite([{ input: makeLabelSvg(360, 360, lbl, 15), top: 0, left: 0 }])
          .png()
          .toBuffer();
        jTiles.push({ input: buf, left: c * 364 + 4, top: r * 364 + 4 });
      }
    }
    await sharp({ create: { width: 1460, height: 1460, channels: 4, background: '#111111' } })
      .composite(jTiles)
      .jpeg({ quality: 90 })
      .toFile(path.join(outDir, 'audit-16-junctions.jpg'));
    outputs.push('audit-16-junctions.jpg');
  }

  // 2) Full vertical seam strips (all internal column overlaps, split into Top / Bottom halves)
  const vCount = grid.cols.length - 1;
  if (vCount > 0) {
    const halfH = Math.ceil(grid.canvasH / 2);
    const panelW = 240;
    const panelH = Math.round(halfH * (panelW / grid.overlapW));
    const vTiles = [];
    const totalW = vCount * 2 * (panelW + 6) + 6;
    const totalH = panelH + 12;

    for (let i = 0; i < vCount; i++) {
      const left = grid.cols[i + 1];
      for (let halfIdx = 0; halfIdx < 2; halfIdx++) {
        const top = halfIdx === 0 ? 0 : grid.canvasH - halfH;
        const lbl = `V${i}-${halfIdx === 0 ? 'T' : 'B'}`;
        const buf = await baseImg.clone()
          .extract({ left, top, width: grid.overlapW, height: halfH })
          .resize(panelW, panelH)
          .composite([{ input: makeLabelSvg(panelW, panelH, lbl, 15), top: 0, left: 0 }])
          .png()
          .toBuffer();
        vTiles.push({ input: buf, left: (i * 2 + halfIdx) * (panelW + 6) + 6, top: 6 });
      }
    }
    await sharp({ create: { width: totalW, height: totalH, channels: 4, background: '#111111' } })
      .composite(vTiles)
      .jpeg({ quality: 88 })
      .toFile(path.join(outDir, 'audit-vertical-seams.jpg'));
    outputs.push('audit-vertical-seams.jpg');
  }

  // 3) Full horizontal seam strips (all internal row overlaps, split into Left / Right halves stacked)
  const hCount = grid.rows.length - 1;
  if (hCount > 0) {
    const halfW = Math.ceil(grid.canvasW / 2);
    const stripW = 1920;
    const stripH = Math.max(84, Math.round(grid.overlapH * (stripW / halfW)));
    const hTiles = [];
    const totalW = stripW + 12;
    const totalH = hCount * 2 * (stripH + 6) + 6;

    for (let i = 0; i < hCount; i++) {
      const top = grid.rows[i + 1];
      for (let halfIdx = 0; halfIdx < 2; halfIdx++) {
        const left = halfIdx === 0 ? 0 : grid.canvasW - halfW;
        const lbl = `H${i}-${halfIdx === 0 ? 'L' : 'R'}`;
        const buf = await baseImg.clone()
          .extract({ left, top, width: halfW, height: grid.overlapH })
          .resize(stripW, stripH)
          .composite([{ input: makeLabelSvg(stripW, stripH, lbl, 15), top: 0, left: 0 }])
          .png()
          .toBuffer();
        hTiles.push({ input: buf, left: 6, top: (i * 2 + halfIdx) * (stripH + 6) + 6 });
      }
    }
    await sharp({ create: { width: totalW, height: totalH, channels: 4, background: '#111111' } })
      .composite(hTiles)
      .jpeg({ quality: 88 })
      .toFile(path.join(outDir, 'audit-horizontal-seams.jpg'));
    outputs.push('audit-horizontal-seams.jpg');
  }

  return outputs;
}

function parseCli(rawArgs) {
  let gridKey = '2x2';
  let smartSeam = false;
  let emptyPath = null;
  let featherHalf = 10;
  let toneMatch = true;
  const pos = [];

  for (let i = 0; i < rawArgs.length; i++) {
    const a = rawArgs[i];
    if (a === '--grid' && rawArgs[i + 1]) {
      gridKey = rawArgs[++i];
    } else if (a.startsWith('--grid=')) {
      gridKey = a.slice('--grid='.length);
    } else if (a === '--smart-seam') {
      smartSeam = true;
    } else if (a === '--empty' && rawArgs[i + 1]) {
      emptyPath = rawArgs[++i];
    } else if (a.startsWith('--empty=')) {
      emptyPath = a.slice('--empty='.length);
    } else if (a === '--feather-half' && rawArgs[i + 1]) {
      featherHalf = Number(rawArgs[++i]);
    } else if (a.startsWith('--feather-half=')) {
      featherHalf = Number(a.slice('--feather-half='.length));
    } else if (a === '--no-tone-match') {
      toneMatch = false;
    } else {
      pos.push(a);
    }
  }
  const grid = GRIDS[gridKey];
  if (!grid) {
    throw new Error(`Unbekanntes Grid "${gridKey}". Erlaubt: 2x2, 3x3, 5x5`);
  }
  return { gridKey, grid, smartSeam, emptyPath, featherHalf, toneMatch, pos };
}

function usage(gridKey, grid) {
  console.error('Nutzung:');
  console.error('  node src/scripts/tile-upscale.mjs init <base.png> <canvas.png> [--grid 2x2|3x3|5x5]');
  console.error('  node src/scripts/tile-upscale.mjs extract <canvas.png> <TILE> <outTile.png> [--grid 2x2|3x3|5x5]');
  console.error('  node src/scripts/tile-upscale.mjs stitch <canvas.png> <TILE> <refinedTile.png> <outCanvas.png> [--grid 2x2|3x3|5x5] [--smart-seam] [--empty <empty.png>] [--feather-half 10] [--no-tone-match]');
  console.error('  node src/scripts/tile-upscale.mjs check-seams <canvas.png> <outDir> [--grid 2x2|3x3|5x5]');
  console.error(`  Erlaubte Kacheln (${gridKey}): ${Object.keys(grid.tiles).join(', ')}`);
  process.exit(1);
}

async function runCli() {
  const { gridKey, grid, smartSeam, emptyPath, featherHalf, toneMatch, pos: args } = parseCli(process.argv.slice(2));
  const cmd = args[0];

  if (cmd === 'init') {
    const [, basePath, canvasPath] = args;
    if (!basePath || !canvasPath) usage(gridKey, grid);
    await fs.mkdir(path.dirname(canvasPath), { recursive: true });
    await sharp(basePath)
      .resize(grid.canvasW, grid.canvasH, { fit: 'fill', kernel: 'lanczos3' })
      .png()
      .toFile(canvasPath);
    console.log(JSON.stringify({ ok: true, grid: gridKey, canvasPath, width: grid.canvasW, height: grid.canvasH }));
  } else if (cmd === 'extract') {
    const [, canvasPath, tileId, outTile] = args;
    const spec = grid.tiles[tileId];
    if (!canvasPath || !spec || !outTile) usage(gridKey, grid);
    await fs.mkdir(path.dirname(outTile), { recursive: true });
    await sharp(canvasPath)
      .extract({ left: spec.left, top: spec.top, width: spec.width, height: spec.height })
      .png()
      .toFile(outTile);
    console.log(JSON.stringify({ ok: true, grid: gridKey, tile: tileId, outTile, ...spec }));
  } else if (cmd === 'stitch') {
    const [, canvasPath, tileId, refinedPath, outCanvas] = args;
    const spec = grid.tiles[tileId];
    if (!canvasPath || !spec || !refinedPath || !outCanvas) usage(gridKey, grid);

    const canvasRgb = await sharp(canvasPath)
      .resize(grid.canvasW, grid.canvasH, { fit: 'fill' })
      .removeAlpha()
      .raw()
      .toBuffer();
    const emptyRgb = emptyPath
      ? await sharp(emptyPath).resize(grid.canvasW, grid.canvasH, { fit: 'fill' }).removeAlpha().raw().toBuffer()
      : null;
    const tileRgb = await sharp(refinedPath)
      .resize(spec.width, spec.height, { fit: 'fill', kernel: 'lanczos3' })
      .removeAlpha()
      .raw()
      .toBuffer();

    const stats = stitchTileBuffer({
      canvasRgb,
      canvasW: grid.canvasW,
      emptyRgb,
      spec,
      tileRgb,
      overlapW: grid.overlapW,
      overlapH: grid.overlapH,
      smartSeam,
      featherHalf,
      toneMatch
    });

    await fs.mkdir(path.dirname(outCanvas), { recursive: true });
    const tmpOut = `${outCanvas}.tmp.png`;
    await sharp(canvasRgb, { raw: { width: grid.canvasW, height: grid.canvasH, channels: 3 } })
      .png()
      .toFile(tmpOut);
    await fs.rename(tmpOut, outCanvas);
    console.log(JSON.stringify({
      ok: true,
      grid: gridKey,
      tile: tileId,
      outCanvas,
      ...stats
    }));
  } else if (cmd === 'check-seams') {
    const [, canvasPath, outDir] = args;
    if (!canvasPath || !outDir) usage(gridKey, grid);
    const strips = await generateFullSeamAudit(canvasPath, outDir, gridKey);
    console.log(JSON.stringify({ ok: true, grid: gridKey, outDir, strips }));
  } else {
    usage(gridKey, grid);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  runCli().catch((err) => {
    console.error('tile-upscale Fehler:', err);
    process.exit(1);
  });
}
