import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';

import { analyzeTileQualityGrid, analyzeBaseDrift } from '../src/scripts/qa-audit.mjs';

const execFileAsync = promisify(execFile);

function makeCheckerSceneBuffer(W, H) {
  const buf = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Macro shapes (24px blocks) so stdLuma stays high even under blur, plus crisp 2px outlines
      const macro = ((Math.floor(x / 24) + Math.floor(y / 24)) % 2) === 0;
      const border = (x % 24 < 2) || (y % 24 < 2);
      const innerLine = ((x % 12 === 6) || (y % 12 === 6)) && !border;
      const i = (y * W + x) * 3;
      if (border) {
        buf[i] = 28;
        buf[i + 1] = 24;
        buf[i + 2] = 36;
      } else if (innerLine) {
        buf[i] = 245;
        buf[i + 1] = 235;
        buf[i + 2] = 195;
      } else if (macro) {
        buf[i] = 45;
        buf[i + 1] = 175;
        buf[i + 2] = 95;
      } else {
        buf[i] = 225;
        buf[i + 1] = 120;
        buf[i + 2] = 65;
      }
    }
  }
  return buf;
}

test('analyzeTileQualityGrid flags a blurred tile as TILE_SOFT while sharp tiles pass', async () => {
  const W = 1000;
  const H = 560;
  const baseBuf = makeCheckerSceneBuffer(W, H);
  // Blur cell R2C3 (row 2, col 3 of 5x5 -> x: 600..800, y: 224..336)
  const cw = W / 5;
  const ch = H / 5;
  const left = 3 * cw;
  const top = 2 * ch;
  const blurredPatch = await sharp(baseBuf, { raw: { width: W, height: H, channels: 3 } })
    .extract({ left, top, width: cw, height: ch })
    .blur(2.4)
    .raw()
    .toBuffer();

  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const sIdx = (y * cw + x) * 3;
      const dIdx = ((top + y) * W + (left + x)) * 3;
      baseBuf[dIdx] = blurredPatch[sIdx];
      baseBuf[dIdx + 1] = blurredPatch[sIdx + 1];
      baseBuf[dIdx + 2] = blurredPatch[sIdx + 2];
    }
  }

  const report = analyzeTileQualityGrid(baseBuf, W, H, { cols: 5, rows: 5 });
  const softIds = report.softCells.map((c) => c.id);
  assert.deepEqual(softIds, ['R2C3']);
  assert.equal(report.driftCells.length, 0);
});

test('analyzeTileQualityGrid flags a heavily desaturated/brightened tile as STYLE_DRIFT', () => {
  const W = 1000;
  const H = 560;
  const buf = makeCheckerSceneBuffer(W, H);
  const cw = W / 5;
  const ch = H / 5;
  const left = 1 * cw;
  const top = 0;
  // Wash out R0C1 (desaturated and bright)
  for (let y = top; y < top + ch; y++) {
    for (let x = left; x < left + cw; x++) {
      const i = (y * W + x) * 3;
      const gray = Math.round(0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2]);
      const bright = Math.min(255, gray + 75);
      buf[i] = bright;
      buf[i + 1] = bright;
      buf[i + 2] = bright;
    }
  }

  const report = analyzeTileQualityGrid(buf, W, H, { cols: 5, rows: 5 });
  assert.ok(report.driftCells.some((c) => c.id === 'R0C1'), 'Should flag R0C1 for STYLE_DRIFT');
});

test('analyzeBaseDrift detects localized major changes between base.png and scene.png', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-qa-base-'));
  try {
    const W = 500;
    const H = 280;
    const baseBuf = Buffer.alloc(W * H * 3, 60);
    const sceneBuf = Buffer.from(baseBuf);
    // Paint huge bright block in R4C4
    for (let y = 224; y < 280; y++) {
      for (let x = 400; x < 500; x++) {
        const i = (y * W + x) * 3;
        sceneBuf[i] = 240;
        sceneBuf[i + 1] = 230;
        sceneBuf[i + 2] = 40;
      }
    }
    const basePath = path.join(tmpDir, 'base.png');
    await sharp(baseBuf, { raw: { width: W, height: H, channels: 3 } }).png().toFile(basePath);
    const res = await analyzeBaseDrift(basePath, sceneBuf, W, H, { cols: 5, rows: 5, threshold: 34 });
    assert.ok(res);
    assert.deepEqual(res.driftCells.map((c) => c.id), ['R4C4']);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('patch-blend.mjs compare writes 3-column PNG and reports edgeDiff/meanDiff accurately', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-patch-cmp-'));
  try {
    const W = 600;
    const H = 400;
    const scenePath = path.join(tmpDir, 'scene.png');
    const patchPath = path.join(tmpDir, 'patch.png');
    const editedPath = path.join(tmpDir, 'edited.png');
    const comparePath = path.join(tmpDir, 'compare.png');

    const baseBuf = makeCheckerSceneBuffer(W, H);
    await sharp(baseBuf, { raw: { width: W, height: H, channels: 3 } }).png().toFile(scenePath);

    await execFileAsync('node', ['src/scripts/patch-blend.mjs', 'extract', scenePath, '0.5', '0.5', '200', patchPath]);
    // Edit center only -> edgeDiff should be near 0, meanDiff > 0
    const meta = JSON.parse(await fs.readFile(`${patchPath}.meta.json`, 'utf8'));
    const patchBuf = await sharp(patchPath).removeAlpha().raw().toBuffer();
    const pW = meta.width * 2;
    const pH = meta.height * 2;
    for (let y = 120; y < 280; y++) {
      for (let x = 120; x < 280; x++) {
        const i = (y * pW + x) * 3;
        patchBuf[i] = 250;
        patchBuf[i + 1] = 20;
        patchBuf[i + 2] = 220;
      }
    }
    await sharp(patchBuf, { raw: { width: pW, height: pH, channels: 3 } }).png().toFile(editedPath);

    const { stdout } = await execFileAsync('node', [
      'src/scripts/patch-blend.mjs', 'compare', scenePath, editedPath, `${patchPath}.meta.json`, comparePath, '--feather', '24'
    ]);
    const out = JSON.parse(stdout.trim());
    assert.equal(out.ok, true);
    assert.ok(out.meanDiff > 5, 'Should report meaningful center change');
    assert.ok(out.edgeDiff < out.meanDiff * 0.6, 'Border diff should stay far below edited center diff');
    assert.equal(out.edgeWarn, false);
    const cmpMeta = await sharp(comparePath).metadata();
    assert.ok(cmpMeta.width > 900 && cmpMeta.height > 300);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
