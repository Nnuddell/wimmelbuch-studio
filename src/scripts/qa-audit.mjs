import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { discoverBooks } from './discover-books.mjs';
import { GRIDS } from './tile-upscale.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapLines(text, maxChars = 54, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return ['(kein Tipp)'];
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if (cur.length + 1 + w.length <= maxChars) {
      cur += ` ${w}`;
    } else {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  const usedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
  const remaining = words.slice(usedWords).join(' ');
  if (remaining) {
    lines.push(remaining.length > maxChars ? `${remaining.slice(0, maxChars - 1)}…` : remaining);
  }
  return lines.slice(0, maxLines);
}

export function getSeamGridForSize(W) {
  if (W >= 5000) return GRIDS['5x5'];
  if (W >= 3500) return GRIDS['3x3'];
  if (W >= 2400) return GRIDS['2x2'];
  return null;
}

/**
 * Pure diagnostic helper for target hitboxes (overlap, edge-clip, big-circle, optional low-contrast).
 */
export function analyzeSceneTargets(scene, imgW, imgH, contrastFn = null) {
  const targets = Array.isArray(scene?.targets) ? scene.targets : [];
  const results = [];

  for (let i = 0; i < targets.length; i++) {
    const a = targets[i];
    const rxNormH = a.rx !== undefined && a.rx !== null ? Number(a.rx) : Number(a.radius);
    const ryNormH = a.ry !== undefined && a.ry !== null ? Number(a.ry) : Number(a.radius);
    const rxPx = rxNormH * imgH;
    const ryPx = ryNormH * imgH;
    const rotDeg = Number(a.rot) || 0;
    const rotRad = (rotDeg * Math.PI) / 180;
    const cosR = Math.abs(Math.cos(rotRad));
    const sinR = Math.abs(Math.sin(rotRad));
    const extX = (rxPx * cosR + ryPx * sinR) / imgW;
    const extY = (rxPx * sinR + ryPx * cosR) / imgH;

    const overlapWith = [];
    const rA = (rxPx + ryPx) * 0.5;
    for (let j = 0; j < targets.length; j++) {
      if (i === j) continue;
      const b = targets[j];
      if (scene.secretBonus && (Number(a.phase) || 1) !== (Number(b.phase) || 1)) continue;
      const rxB = (b.rx !== undefined && b.rx !== null ? Number(b.rx) : Number(b.radius)) * imgH;
      const ryB = (b.ry !== undefined && b.ry !== null ? Number(b.ry) : Number(b.radius)) * imgH;
      const rB = (rxB + ryB) * 0.5;
      const dist = Math.hypot((Number(a.x) - Number(b.x)) * imgW, (Number(a.y) - Number(b.y)) * imgH);
      if (dist < (rA + rB) * 0.92) {
        overlapWith.push(b.id);
      }
    }

    const edgeClip = a.x - extX < -0.002 || a.x + extX > 1.002 || a.y - extY < -0.002 || a.y + extY > 1.002;
    const bigCircle = imgW >= 5000 && a.rx === undefined && a.ry === undefined && Number(a.radius) > 0.042;
    const cInfo = typeof contrastFn === 'function' ? contrastFn(a) : null;
    const edgeScore = cInfo ? Number(cInfo.edgeScore.toFixed(2)) : null;
    const lowContrast = Boolean(cInfo?.lowContrast);

    const flags = [];
    if (overlapWith.length > 0) flags.push('OVERLAP');
    if (edgeClip) flags.push('EDGE-CLIP');
    if (bigCircle) flags.push('BIG-CIRCLE');
    if (lowContrast) flags.push('LOW-CONTRAST');

    results.push({
      id: a.id,
      index: i + 1,
      label: a.label || a.id,
      x: a.x,
      y: a.y,
      rx: rxNormH,
      ry: ryNormH,
      rot: rotDeg,
      overlapWith,
      edgeClip,
      bigCircle,
      lowContrast,
      edgeScore,
      flags
    });
  }

  return results;
}

/**
 * Computes seam step-discontinuity scores along internal stitch seams of 2x2 / 3x3 / 5x5 worlds.
 * Returns Top-8 anomalies with non-maximum suppression (>= 240 px apart).
 */
export function scanSeamAnomalies(rgbBuf, W, H, gridOverride = null) {
  const grid = gridOverride || getSeamGridForSize(W);
  if (!grid || !rgbBuf || W < 2400) return [];

  const getLumaRgb = (x, y) => {
    const cx = Math.max(0, Math.min(W - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(H - 1, Math.round(y)));
    const i = (cy * W + cx) * 3;
    return [rgbBuf[i], rgbBuf[i + 1], rgbBuf[i + 2]];
  };

  const candidates = [];
  const stepAlong = 48;
  const bandHalf = 22;
  const winHalf = 24;

  // Vertical internal seams (midpoint of column overlap)
  const vSeams = [];
  for (let c = 1; c < grid.cols.length; c++) {
    vSeams.push(Math.round(grid.cols[c] + grid.overlapW / 2));
  }
  for (let si = 0; si < vSeams.length; si++) {
    const sx = vSeams[si];
    for (let y = winHalf + 16; y < H - winHalf - 16; y += stepAlong) {
      let bestScore = 0;
      let bestX = sx;
      // Search ±28px around expected seam center (smart-seam wanders inside overlap)
      for (let ox = -28; ox <= 28; ox += 4) {
        const px = sx + ox;
        if (px < 4 || px >= W - 4) continue;
        let stepSum = 0;
        let localSum = 0;
        let count = 0;
        for (let wy = -winHalf; wy <= winHalf; wy += 4) {
          const [r0, g0, b0] = getLumaRgb(px - 2, y + wy);
          const [r1, g1, b1] = getLumaRgb(px + 2, y + wy);
          const [rL, gL, bL] = getLumaRgb(px - 6, y + wy);
          const [rR, gR, bR] = getLumaRgb(px + 6, y + wy);
          const jump = (Math.abs(r1 - r0) + Math.abs(g1 - g0) + Math.abs(b1 - b0)) / 3;
          const natL = (Math.abs(r0 - rL) + Math.abs(g0 - gL) + Math.abs(b0 - bL)) / 3;
          const natR = (Math.abs(rR - r1) + Math.abs(gR - g1) + Math.abs(bR - b1)) / 3;
          stepSum += jump;
          localSum += (natL + natR) * 0.5;
          count++;
        }
        const meanJump = stepSum / count;
        const meanLocal = localSum / count;
        // High score only when sharp jump across the seam exceeds surrounding texture
        const score = Math.max(0, meanJump - meanLocal * 0.65) * (meanJump > 18 ? 1 : 0.2);
        if (score > bestScore) {
          bestScore = score;
          bestX = px;
        }
      }
      if (bestScore > 6) {
        candidates.push({
          axis: 'vertical',
          seamIdx: si,
          px: bestX,
          py: y,
          cx: Number((bestX / W).toFixed(4)),
          cy: Number((y / H).toFixed(4)),
          score: Number(bestScore.toFixed(1)),
          bandHalf
        });
      }
    }
  }

  // Horizontal internal seams (midpoint of row overlap)
  const hSeams = [];
  for (let r = 1; r < grid.rows.length; r++) {
    hSeams.push(Math.round(grid.rows[r] + grid.overlapH / 2));
  }
  for (let si = 0; si < hSeams.length; si++) {
    const sy = hSeams[si];
    for (let x = winHalf + 16; x < W - winHalf - 16; x += stepAlong) {
      let bestScore = 0;
      let bestY = sy;
      for (let oy = -28; oy <= 28; oy += 4) {
        const py = sy + oy;
        if (py < 4 || py >= H - 4) continue;
        let stepSum = 0;
        let localSum = 0;
        let count = 0;
        for (let wx = -winHalf; wx <= winHalf; wx += 4) {
          const [r0, g0, b0] = getLumaRgb(x + wx, py - 2);
          const [r1, g1, b1] = getLumaRgb(x + wx, py + 2);
          const [rU, gU, bU] = getLumaRgb(x + wx, py - 6);
          const [rD, gD, bD] = getLumaRgb(x + wx, py + 6);
          const jump = (Math.abs(r1 - r0) + Math.abs(g1 - g0) + Math.abs(b1 - b0)) / 3;
          const natU = (Math.abs(r0 - rU) + Math.abs(g0 - gU) + Math.abs(b0 - bU)) / 3;
          const natD = (Math.abs(rD - r1) + Math.abs(gD - g1) + Math.abs(bD - b1)) / 3;
          stepSum += jump;
          localSum += (natU + natD) * 0.5;
          count++;
        }
        const meanJump = stepSum / count;
        const meanLocal = localSum / count;
        const score = Math.max(0, meanJump - meanLocal * 0.65) * (meanJump > 18 ? 1 : 0.2);
        if (score > bestScore) {
          bestScore = score;
          bestY = py;
        }
      }
      if (bestScore > 6) {
        candidates.push({
          axis: 'horizontal',
          seamIdx: si,
          px: x,
          py: bestY,
          cx: Number((x / W).toFixed(4)),
          cy: Number((bestY / H).toFixed(4)),
          score: Number(bestScore.toFixed(1)),
          bandHalf
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const c of candidates) {
    if (picked.some((p) => Math.hypot(p.px - c.px, p.py - c.py) < 240)) continue;
    picked.push(c);
    if (picked.length >= 8) break;
  }
  return picked;
}

function buildContrastSampler(rgbBuf, W, H) {
  // Sample scene median gradient magnitude on coarse grid for baseline
  const samples = [];
  const stepX = Math.max(4, Math.floor(W / 120));
  const stepY = Math.max(4, Math.floor(H / 68));
  const gradAt = (x, y) => {
    const cx = Math.max(1, Math.min(W - 2, Math.round(x)));
    const cy = Math.max(1, Math.min(H - 2, Math.round(y)));
    const iL = (cy * W + (cx - 1)) * 3;
    const iR = (cy * W + (cx + 1)) * 3;
    const iU = ((cy - 1) * W + cx) * 3;
    const iD = ((cy + 1) * W + cx) * 3;
    const gx = Math.abs(rgbBuf[iR] - rgbBuf[iL]) + Math.abs(rgbBuf[iR + 1] - rgbBuf[iL + 1]) + Math.abs(rgbBuf[iR + 2] - rgbBuf[iL + 2]);
    const gy = Math.abs(rgbBuf[iD] - rgbBuf[iU]) + Math.abs(rgbBuf[iD + 1] - rgbBuf[iU + 1]) + Math.abs(rgbBuf[iD + 2] - rgbBuf[iU + 2]);
    return (gx + gy) / 6;
  };
  for (let y = stepY; y < H - stepY; y += stepY) {
    for (let x = stepX; x < W - stepX; x += stepX) {
      samples.push(gradAt(x, y));
    }
  }
  samples.sort((a, b) => a - b);
  const median = samples.length ? samples[Math.floor(samples.length * 0.5)] : 10;

  return (target) => {
    const rxPx = (target.rx ?? target.radius) * H;
    const ryPx = (target.ry ?? target.radius) * H;
    const rotRad = ((Number(target.rot) || 0) * Math.PI) / 180;
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    let sum = 0;
    let cnt = 0;
    for (let uy = -0.8; uy <= 0.81; uy += 0.27) {
      for (let ux = -0.8; ux <= 0.81; ux += 0.27) {
        if (ux * ux + uy * uy > 0.85) continue;
        const lx = ux * rxPx;
        const ly = uy * ryPx;
        const px = target.x * W + lx * cosR - ly * sinR;
        const py = target.y * H + lx * sinR + ly * cosR;
        sum += gradAt(px, py);
        cnt++;
      }
    }
    const edgeScore = cnt ? sum / cnt : 0;
    return {
      edgeScore,
      lowContrast: median > 2 && edgeScore < median * 0.35
    };
  };
}

async function loadFullSceneImage(bookDir, scene) {
  const fullPath = scene.image ? path.join(bookDir, scene.image) : '';
  if (fullPath) {
    try {
      await fs.access(fullPath);
      const { data, info } = await sharp(fullPath).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      return { rgbBuf: data, W: info.width, H: info.height, source: 'scene.png' };
    } catch {
      // Fallback: reconstruct from 4x2 tiles
    }
  }

  if (scene.tiles?.items?.length > 0) {
    const { cols, rows, width: W, height: H, tileWidth, tileHeight, items } = scene.tiles;
    const composites = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const rel = items[idx];
        if (!rel) continue;
        composites.push({
          input: path.join(bookDir, rel),
          left: c * tileWidth,
          top: r * tileHeight
        });
      }
    }
    const { data, info } = await sharp({
      create: { width: W, height: H, channels: 3, background: { r: 255, g: 255, b: 255 } }
    })
      .composite(composites)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { rgbBuf: data, W: info.width, H: info.height, source: 'tiles' };
  }

  throw new Error(`Kein Szenenbild oder Kachelset gefunden für ${scene.id}`);
}

async function writeTargetsSheet(rgbBuf, W, H, scene, targetDiags, charMap, outPath) {
  const cols = 4;
  const rows = Math.max(1, Math.ceil(scene.targets.length / cols));
  const cellW = 420;
  const cellH = 472;
  const imgBoxH = 360;
  const pad = 12;

  const sheetW = cols * cellW + (cols + 1) * pad;
  const sheetH = rows * cellH + (rows + 1) * pad;
  const composites = [];

  for (let idx = 0; idx < scene.targets.length; idx++) {
    const t = scene.targets[idx];
    const diag = targetDiags[idx];
    const ch = t.characterId ? charMap.get(t.characterId) : null;
    const color = t.markerColor || ch?.markerColor || '#F97316';
    const rxPx = (t.rx ?? t.radius) * H;
    const ryPx = (t.ry ?? t.radius) * H;
    const rPx = Math.max(rxPx, ryPx);
    const sideFactor = H >= 3000 ? 0.085 : H >= 2000 ? 0.115 : 0.165;
    const side = Math.min(W, H, Math.max(150, Math.round(Math.max(rPx * 3.8, H * sideFactor))));
    const tx = t.x * W;
    const ty = t.y * H;
    let left = Math.max(0, Math.min(W - side, Math.round(tx - side / 2)));
    let top = Math.max(0, Math.min(H - side, Math.round(ty - side / 2)));

    const cropBuf = await sharp(rgbBuf, { raw: { width: W, height: H, channels: 3 } })
      .extract({ left, top, width: side, height: side })
      .resize(cellW - 12, imgBoxH, { fit: 'cover' })
      .png()
      .toBuffer();

    const scaleX = (cellW - 12) / side;
    const scaleY = imgBoxH / side;
    const ex = (tx - left) * scaleX;
    const ey = (ty - top) * scaleY;
    const erx = rxPx * scaleX;
    const ery = ryPx * scaleY;
    const rotDeg = Number(t.rot) || 0;
    const rotAttr = rotDeg !== 0 ? ` transform="rotate(${rotDeg} ${ex} ${ey})"` : '';

    const flagBg = diag.flags.length > 0 ? '#dc2626' : '#0f172a';
    const flagTxt = diag.flags.length > 0 ? `⚠ ${diag.flags.join(' · ')}` : '';
    const dimTxt = t.rx !== undefined || t.ry !== undefined
      ? `rx=${Number(t.rx ?? t.radius).toFixed(3)} ry=${Number(t.ry ?? t.radius).toFixed(3)}${rotDeg ? ` rot=${rotDeg}°` : ''}`
      : `r=${Number(t.radius).toFixed(3)}${rotDeg ? ` rot=${rotDeg}°` : ''}`;
    const hintLines = wrapLines(t.hint, 52, 2);

    const cardSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cellW}" height="${cellH}">
      <rect width="${cellW}" height="${cellH}" rx="12" fill="#faf6ec" stroke="${diag.flags.length ? '#dc2626' : '#1e293b'}" stroke-width="2.5"/>
      <rect x="6" y="6" width="${cellW - 12}" height="44" rx="8" fill="${flagBg}"/>
      <text x="14" y="24" fill="#ffffff" font-size="13.5" font-family="Arial, sans-serif" font-weight="bold">#${idx + 1} ${escapeXml((t.label || t.id).slice(0, 38))}</text>
      <text x="14" y="42" fill="#fde68a" font-size="11" font-family="Arial, sans-serif">x=${t.x.toFixed(3)} y=${t.y.toFixed(3)} · ${dimTxt}</text>
      ${flagTxt ? `<text x="${cellW - 14}" y="24" text-anchor="end" fill="#fef08a" font-size="10.5" font-family="Arial, sans-serif" font-weight="bold">${escapeXml(flagTxt)}</text>` : ''}
      <g transform="translate(6, 54)">
        <rect width="${cellW - 12}" height="${imgBoxH}" fill="none"/>
        <ellipse cx="${ex}" cy="${ey}" rx="${erx}" ry="${ery}"${rotAttr} fill="none" stroke="#ffffff" stroke-width="3.4" opacity="0.95"/>
        <ellipse cx="${ex}" cy="${ey}" rx="${erx}" ry="${ery}"${rotAttr} fill="none" stroke="${color}" stroke-width="2.1" stroke-dasharray="6,4"/>
        <line x1="${ex - 7}" y1="${ey}" x2="${ex + 7}" y2="${ey}" stroke="#ffffff" stroke-width="2.6"/>
        <line x1="${ex}" y1="${ey - 7}" x2="${ex}" y2="${ey + 7}" stroke="#ffffff" stroke-width="2.6"/>
        <line x1="${ex - 6}" y1="${ey}" x2="${ex + 6}" y2="${ey}" stroke="${color}" stroke-width="1.5"/>
        <line x1="${ex}" y1="${ey - 6}" x2="${ex}" y2="${ey + 6}" stroke="${color}" stroke-width="1.5"/>
      </g>
      <rect x="6" y="418" width="${cellW - 12}" height="48" rx="7" fill="#ffffff" stroke="#cbd5e1" stroke-width="1"/>
      <text x="13" y="437" fill="#1e293b" font-size="11.5" font-family="Arial, sans-serif">${escapeXml(hintLines[0] || '')}</text>
      <text x="13" y="454" fill="#475569" font-size="11.5" font-family="Arial, sans-serif">${escapeXml(hintLines[1] || '')}</text>
    </svg>`);

    // Composite cell image FIRST under an SVG overlay with transparent window for crop
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const ox = pad + c * (cellW + pad);
    const oy = pad + r * (cellH + pad);
    const frameBg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cellW}" height="${cellH}">
      <rect width="${cellW}" height="${cellH}" rx="12" fill="#faf6ec" stroke="${diag.flags.length ? '#dc2626' : '#1e293b'}" stroke-width="2.5"/>
      <rect x="6" y="6" width="${cellW - 12}" height="44" rx="8" fill="${flagBg}"/>
      <text x="14" y="24" fill="#ffffff" font-size="13.5" font-family="Arial, sans-serif" font-weight="bold">#${idx + 1} ${escapeXml((t.label || t.id).slice(0, 36))}</text>
      <text x="14" y="42" fill="#fde68a" font-size="11" font-family="Arial, sans-serif">x=${t.x.toFixed(3)} y=${t.y.toFixed(3)} · ${dimTxt}</text>
      ${flagTxt ? `<text x="${cellW - 14}" y="42" text-anchor="end" fill="#fef08a" font-size="10.5" font-family="Arial, sans-serif" font-weight="bold">${escapeXml(flagTxt)}</text>` : ''}
      <rect x="6" y="418" width="${cellW - 12}" height="48" rx="7" fill="#ffffff" stroke="#cbd5e1" stroke-width="1"/>
      <text x="13" y="437" fill="#1e293b" font-size="11.5" font-family="Arial, sans-serif">${escapeXml(hintLines[0] || '')}</text>
      <text x="13" y="454" fill="#475569" font-size="11.5" font-family="Arial, sans-serif">${escapeXml(hintLines[1] || '')}</text>
    </svg>`);
    const ringOverlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cellW - 12}" height="${imgBoxH}">
      <ellipse cx="${ex}" cy="${ey}" rx="${erx}" ry="${ery}"${rotAttr} fill="none" stroke="#ffffff" stroke-width="3.6" opacity="0.95"/>
      <ellipse cx="${ex}" cy="${ey}" rx="${erx}" ry="${ery}"${rotAttr} fill="none" stroke="${color}" stroke-width="2.1" stroke-dasharray="6,4"/>
      <line x1="${ex - 7}" y1="${ey}" x2="${ex + 7}" y2="${ey}" stroke="#ffffff" stroke-width="2.6"/>
      <line x1="${ex}" y1="${ey - 7}" x2="${ex}" y2="${ey + 7}" stroke="#ffffff" stroke-width="2.6"/>
      <line x1="${ex - 6}" y1="${ey}" x2="${ex + 6}" y2="${ey}" stroke="${color}" stroke-width="1.5"/>
      <line x1="${ex}" y1="${ey - 6}" x2="${ex}" y2="${ey + 6}" stroke="${color}" stroke-width="1.5"/>
    </svg>`);
    void cardSvg;
    const cropWithRing = await sharp(cropBuf).composite([{ input: ringOverlay, top: 0, left: 0 }]).png().toBuffer();
    composites.push({ input: frameBg, left: ox, top: oy });
    composites.push({ input: cropWithRing, left: ox + 6, top: oy + 54 });
  }

  await sharp({
    create: { width: sheetW, height: sheetH, channels: 4, background: { r: 30, g: 41, b: 59, alpha: 1 } }
  })
    .composite(composites)
    .png()
    .toFile(outPath);
}

async function writeSeamsTopSheet(rgbBuf, W, H, anomalies, outPath) {
  if (!anomalies.length) return false;
  const cols = 4;
  const rows = 2;
  const box = 380;
  const headH = 34;
  const pad = 10;
  const sheetW = cols * box + (cols + 1) * pad;
  const sheetH = rows * (box + headH) + (rows + 1) * pad;
  const composites = [];

  for (let i = 0; i < Math.min(8, anomalies.length); i++) {
    const a = anomalies[i];
    const side = Math.min(box, W, H);
    const left = Math.max(0, Math.min(W - side, Math.round(a.px - side / 2)));
    const top = Math.max(0, Math.min(H - side, Math.round(a.py - side / 2)));
    const relX = a.px - left;
    const relY = a.py - top;

    const crop = await sharp(rgbBuf, { raw: { width: W, height: H, channels: 3 } })
      .extract({ left, top, width: side, height: side })
      .resize(box, box)
      .png()
      .toBuffer();

    const tickSvg = a.axis === 'vertical'
      ? `<line x1="${relX}" y1="0" x2="${relX}" y2="26" stroke="#ec4899" stroke-width="3"/><line x1="${relX}" y1="${box - 26}" x2="${relX}" y2="${box}" stroke="#ec4899" stroke-width="3"/>`
      : `<line x1="0" y1="${relY}" x2="26" y2="${relY}" stroke="#06b6d4" stroke-width="3"/><line x1="${box - 26}" y1="${relY}" x2="${box}" y2="${relY}" stroke="#06b6d4" stroke-width="3"/>`;

    const hdr = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${box}" height="${headH}">
      <rect width="${box}" height="${headH}" fill="${a.score >= 30 ? '#991b1b' : '#0f172a'}"/>
      <text x="10" y="22" fill="#fef08a" font-size="13" font-family="Arial, sans-serif" font-weight="bold">#${i + 1} ${a.axis[0].toUpperCase()}-Naht S=${a.score} (${a.cx.toFixed(3)}, ${a.cy.toFixed(3)})</text>
    </svg>`);

    const cropOverlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${box}" height="${box}">${tickSvg}</svg>`);
    const cropAnnotated = await sharp(crop).composite([{ input: cropOverlay, top: 0, left: 0 }]).png().toBuffer();

    const r = Math.floor(i / cols);
    const c = i % cols;
    const ox = pad + c * (box + pad);
    const oy = pad + r * (box + headH + pad);
    composites.push({ input: hdr, left: ox, top: oy });
    composites.push({ input: cropAnnotated, left: ox, top: oy + headH });
  }

  await sharp({
    create: { width: sheetW, height: sheetH, channels: 4, background: { r: 15, g: 23, b: 42, alpha: 1 } }
  })
    .composite(composites)
    .png()
    .toFile(outPath);
  return true;
}

async function writeInteriorGrids(rgbBuf, W, H, outDir) {
  const gCols = 4;
  const gRows = 3;
  const overlap = 0.08;
  const cellW = Math.round(W / gCols * (1 + overlap));
  const cellH = Math.round(H / gRows * (1 + overlap));
  const tileW = 640;
  const tileH = 480;
  const outFiles = [];

  const buildSheet = async (cells, fileName) => {
    const scols = 3;
    const srows = 2;
    const pad = 8;
    const sw = scols * tileW + (scols + 1) * pad;
    const sh = srows * tileH + (srows + 1) * pad;
    const comps = [];
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const buf = await sharp(rgbBuf, { raw: { width: W, height: H, channels: 3 } })
        .extract({ left: cell.left, top: cell.top, width: cell.width, height: cell.height })
        .resize(tileW, tileH, { fit: 'cover' })
        .png()
        .toBuffer();
      const lbl = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${tileW}" height="${tileH}">
        <rect x="6" y="6" width="178" height="24" rx="5" fill="rgba(15,23,42,0.82)"/>
        <text x="14" y="22" fill="#fde68a" font-size="13" font-family="Arial, sans-serif" font-weight="bold">G${cell.num} (${cell.cx.toFixed(2)}, ${cell.cy.toFixed(2)})</text>
      </svg>`);
      const stamped = await sharp(buf).composite([{ input: lbl, top: 0, left: 0 }]).png().toBuffer();
      const rr = Math.floor(i / scols);
      const cc = i % scols;
      comps.push({ input: stamped, left: pad + cc * (tileW + pad), top: pad + rr * (tileH + pad) });
    }
    const fp = path.join(outDir, fileName);
    await sharp({
      create: { width: sw, height: sh, channels: 3, background: { r: 15, g: 23, b: 42 } }
    })
      .composite(comps)
      .jpeg({ quality: 84 })
      .toFile(fp);
    outFiles.push(fileName);
  };

  const allCells = [];
  for (let r = 0; r < gRows; r++) {
    for (let c = 0; c < gCols; c++) {
      const width = Math.min(W, cellW);
      const height = Math.min(H, cellH);
      const left = Math.max(0, Math.min(W - width, Math.round((c / gCols) * W - width * overlap * 0.5)));
      const top = Math.max(0, Math.min(H - height, Math.round((r / gRows) * H - height * overlap * 0.5)));
      allCells.push({
        num: r * gCols + c + 1,
        left,
        top,
        width,
        height,
        cx: (left + width / 2) / W,
        cy: (top + height / 2) / H
      });
    }
  }
  await buildSheet(allCells.slice(0, 6), 'interior-grid-1.jpg');
  await buildSheet(allCells.slice(6, 12), 'interior-grid-2.jpg');
  return outFiles;
}

function parseCli(argv) {
  const args = { book: '', scene: '', out: '', noInterior: false, strict: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--book' && argv[i + 1]) args.book = argv[++i];
    else if (a === '--scene' && argv[i + 1]) args.scene = argv[++i];
    else if (a === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (a === '--no-interior') args.noInterior = true;
    else if (a === '--strict') args.strict = true;
  }
  return args;
}

async function runCli() {
  const args = parseCli(process.argv.slice(2));
  const outRoot = args.out
    ? path.resolve(args.out)
    : path.join(PROJECT_ROOT, 'scratch', 'qa-audit');

  await fs.mkdir(outRoot, { recursive: true });
  const discovered = await discoverBooks(PROJECT_ROOT);
  const selectedBooks = args.book ? discovered.filter((b) => b.id === args.book) : discovered;

  const summary = { generatedAt: new Date().toISOString(), outRoot, scenes: [] };
  let totalFlags = 0;

  for (const book of selectedBooks) {
    const charMap = new Map((book.config.characters || []).map((c) => [c.id, c]));
    const scenes = args.scene
      ? (book.config.scenes || []).filter((s) => s.id === args.scene)
      : (book.config.scenes || []);

    for (const scene of scenes) {
      const sceneOut = path.join(outRoot, book.id, scene.id);
      await fs.mkdir(sceneOut, { recursive: true });

      const { rgbBuf, W, H, source } = await loadFullSceneImage(book.dir, scene);
      const contrastSampler = buildContrastSampler(rgbBuf, W, H);
      const targetDiags = analyzeSceneTargets(scene, W, H, contrastSampler);
      const seamAnomalies = W >= 2400 ? scanSeamAnomalies(rgbBuf, W, H) : [];

      await writeTargetsSheet(rgbBuf, W, H, scene, targetDiags, charMap, path.join(sceneOut, 'targets-sheet.png'));
      const wroteSeams = seamAnomalies.length > 0
        ? await writeSeamsTopSheet(rgbBuf, W, H, seamAnomalies, path.join(sceneOut, 'seams-top.png'))
        : false;
      const interiorFiles = !args.noInterior && W >= 2400
        ? await writeInteriorGrids(rgbBuf, W, H, sceneOut)
        : [];

      const counts = {
        overlaps: targetDiags.filter((d) => d.overlapWith.length > 0).length,
        edgeClips: targetDiags.filter((d) => d.edgeClip).length,
        bigCircles: targetDiags.filter((d) => d.bigCircle).length,
        lowContrast: targetDiags.filter((d) => d.lowContrast).length
      };
      const flagTotal = counts.overlaps + counts.edgeClips + counts.bigCircles + counts.lowContrast;
      totalFlags += flagTotal;
      const maxSeamScore = seamAnomalies[0]?.score ?? 0;

      summary.scenes.push({
        bookId: book.id,
        sceneId: scene.id,
        title: scene.title || scene.id,
        size: `${W}x${H}`,
        source,
        targetCount: scene.targets.length,
        ...counts,
        maxSeamScore,
        topSeams: seamAnomalies,
        flaggedTargets: targetDiags.filter((d) => d.flags.length > 0),
        files: {
          targetsSheet: 'targets-sheet.png',
          seamsTop: wroteSeams ? 'seams-top.png' : null,
          interiorGrids: interiorFiles
        }
      });

      console.log(
        `${book.id.padEnd(23)} ${scene.id.padEnd(26)} ${(`${W}x${H}`).padEnd(10)} Z=${String(scene.targets.length).padStart(2)} ` +
        `OVL=${counts.overlaps} EDGE=${counts.edgeClips} BIG=${counts.bigCircles} LOW=${counts.lowContrast} SEAM=${String(maxSeamScore).padStart(5)}`
      );
    }
  }

  await fs.writeFile(path.join(outRoot, 'qa-summary.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  console.log(`\nQA-Audit fertig (${summary.scenes.length} Szenen, ${totalFlags} Rahmen-Warnungen) → ${outRoot}`);
  if (args.strict && totalFlags > 0) process.exit(1);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  runCli().catch((err) => {
    console.error('QA-Audit fehlgeschlagen:', err);
    process.exit(1);
  });
}
