import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  drawGlowingTargetEllipse,
  drawGlowingTargetHighlight,
  findBestTargetHit,
  getContourBadgeAnchor,
  getTargetRadiiPx,
  traceSmoothPolygonPath
} from '../src/web/viewer.js';
import { computeSceneContentHash } from '../src/scripts/scene-hash.mjs';

test('getTargetRadiiPx supports circular radius and optional rx/ry ellipses scaled by height', () => {
  const circle = getTargetRadiiPx({ radius: 0.02 }, 3600);
  assert.deepEqual(circle, { rx: 72, ry: 72, rotDeg: 0, rotRad: 0 });

  const ellipse = getTargetRadiiPx({ radius: 0.02, rx: 0.014, ry: 0.028 }, 3600);
  assert.equal(Math.round(ellipse.rx), 50);
  assert.equal(Math.round(ellipse.ry), 101);
});

test('findBestTargetHit grants generous mobile touch tolerance without stealing adjacent unfound targets', () => {
  const W = 6400;
  const H = 3600;
  const targets = [
    { id: 'papier-stempel-roboter', x: 0.523, y: 0.491, radius: 0.0165 },
    { id: 'mini-holzstempel', x: 0.530, y: 0.517, radius: 0.007 }
  ];

  // Dead-center hits
  const hitRob = findBestTargetHit(targets, new Set(), 0.523 * W, 0.491 * H, W, H, 0.2);
  assert.equal(hitRob?.id, 'papier-stempel-roboter');

  const hitStamp = findBestTargetHit(targets, new Set(), 0.530 * W, 0.517 * H, W, H, 0.2);
  assert.equal(hitStamp?.id, 'mini-holzstempel');

  // Touching slightly below mini-holzstempel (outside its tight 25px contour) still hits it generously
  const nearStamp = findBestTargetHit(targets, new Set(), 0.530 * W, 0.517 * H + 34, W, H, 0.2);
  assert.equal(nearStamp?.id, 'mini-holzstempel');

  // Already-found targets are ignored so neighbor underneath is always reachable
  const afterRobotFound = findBestTargetHit(
    targets,
    new Set(['papier-stempel-roboter']),
    0.530 * W,
    0.517 * H,
    W,
    H,
    0.2
  );
  assert.equal(afterRobotFound?.id, 'mini-holzstempel');
});

test('findBestTargetHit respects elongated ellipses on tall heroes', () => {
  const W = 6400;
  const H = 3600;
  const targets = [
    { id: 'niemand', x: 0.5, y: 0.5, radius: 0.014, rx: 0.009, ry: 0.019 }
  ];
  // Tall hit at top of hat (within ry=68px * 1.25) hits, far side (outside rx=32px) misses when zoomed in
  assert.equal(findBestTargetHit(targets, new Set(), 0.5 * W, 0.5 * H - 62, W, H, 1.0)?.id, 'niemand');
  assert.equal(findBestTargetHit(targets, new Set(), 0.5 * W + 62, 0.5 * H, W, H, 1.0), null);
});

test('computeSceneContentHash changes when rx or ry ellipse dimensions change', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-hash-ellipse-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'tiles'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'tiles/t-0-0.webp'), Buffer.from('tile-v1'));
    const base = {
      id: '01-test',
      tiles: { items: ['tiles/t-0-0.webp'] },
      targets: [{ id: 'hero', x: 0.5, y: 0.5, radius: 0.02 }]
    };
    const hBase = await computeSceneContentHash(tmpDir, base);
    const hEllipse = await computeSceneContentHash(tmpDir, {
      ...base,
      targets: [{ id: 'hero', x: 0.5, y: 0.5, radius: 0.02, rx: 0.014, ry: 0.028 }]
    });
    assert.notEqual(hEllipse, hBase);

    // rot: 0 stays hash-compatible with omitted rot; non-zero rot changes hash
    const hRot0 = await computeSceneContentHash(tmpDir, {
      ...base,
      targets: [{ id: 'hero', x: 0.5, y: 0.5, radius: 0.02, rot: 0 }]
    });
    assert.equal(hRot0, hBase);
    const hRot45 = await computeSceneContentHash(tmpDir, {
      ...base,
      targets: [{ id: 'hero', x: 0.5, y: 0.5, radius: 0.02, rot: 45 }]
    });
    assert.notEqual(hRot45, hBase);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('findBestTargetHit supports rotated ellipses (rot degrees)', () => {
  const W = 4000;
  const H = 2000;
  const targets = [
    { id: 'broom', x: 0.5, y: 0.5, radius: 0.05, rx: 0.1, ry: 0.02, rot: 45 }
  ];
  // Along 45° diagonal (distance ~140px from center, well inside rx*1.25 = 250px)
  const d = 100; // (d, d) has dist = 141px along major axis
  assert.equal(findBestTargetHit(targets, new Set(), 0.5 * W + d, 0.5 * H + d, W, H, 1.0)?.id, 'broom');
  // Perpendicular to 45° diagonal (d, -d) has minor offset = 141px >> ry*1.25 = 50px -> miss!
  assert.equal(findBestTargetHit(targets, new Set(), 0.5 * W + d, 0.5 * H - d, W, H, 1.0), null);
});

test('drawGlowingTargetEllipse isolates shadowBlur via save/restore and renders soft halo + contour', () => {
  const makeMockCtx = () => {
    const stack = [];
    const state = { shadowBlur: 0, shadowColor: '', strokeStyle: '', fillStyle: '', lineWidth: 0, globalCompositeOperation: 'source-over', globalAlpha: 1, lineJoin: 'miter', lineCap: 'butt' };
    const calls = { save: 0, restore: 0, ellipse: [], curves: 0, clips: 0, stroke: 0, fill: 0, shadowBlurs: [], ops: [] };
    const ctx = {
      set shadowBlur(v) { state.shadowBlur = v; calls.shadowBlurs.push(v); },
      get shadowBlur() { return state.shadowBlur; },
      set shadowColor(v) { state.shadowColor = v; },
      get shadowColor() { return state.shadowColor; },
      set strokeStyle(v) { state.strokeStyle = v; },
      get strokeStyle() { return state.strokeStyle; },
      set fillStyle(v) { state.fillStyle = v; },
      get fillStyle() { return state.fillStyle; },
      set lineWidth(v) { state.lineWidth = v; },
      get lineWidth() { return state.lineWidth; },
      set globalCompositeOperation(v) { state.globalCompositeOperation = v; calls.ops.push(v); },
      get globalCompositeOperation() { return state.globalCompositeOperation; },
      set globalAlpha(v) { state.globalAlpha = v; },
      get globalAlpha() { return state.globalAlpha; },
      set lineJoin(v) { state.lineJoin = v; },
      get lineJoin() { return state.lineJoin; },
      set lineCap(v) { state.lineCap = v; },
      get lineCap() { return state.lineCap; },
      save() { calls.save++; stack.push({ ...state }); },
      restore() { calls.restore++; Object.assign(state, stack.pop()); },
      beginPath() {},
      moveTo() {},
      quadraticCurveTo() { calls.curves++; },
      closePath() {},
      clip() { calls.clips++; },
      setLineDash() {},
      ellipse(cx, cy, rx, ry, rotRad) { calls.ellipse.push([cx, cy, rx, ry, rotRad]); },
      fill() { calls.fill++; },
      stroke() { calls.stroke++; }
    };
    return { ctx, calls, state };
  };

  // Ellipse fallback via legacy wrapper
  const e = makeMockCtx();
  drawGlowingTargetEllipse(e.ctx, { cx: 120, cy: 200, rx: 40, ry: 60, rotRad: 0.25, strokeUnit: 1.5, dpr: 2 });
  assert.equal(e.calls.save, e.calls.restore);
  assert.equal(e.calls.fill, 2);
  assert.equal(e.calls.clips, 1);
  assert.equal(e.calls.stroke, 5);
  assert.ok(e.calls.ops.includes('screen'));
  assert.ok(e.calls.ops.includes('lighter'));
  assert.deepEqual(e.calls.ellipse[0], [120, 200, 40, 60, 0.25]);
  assert.ok(e.calls.shadowBlurs.some((b) => b > 0));
  assert.equal(e.state.shadowBlur, 0);
  assert.equal(e.state.globalCompositeOperation, 'source-over');

  // Multi-polygon smooth contour highlight + badge anchor
  const polys = [
    [[10, 10], [40, 10], [40, 60], [10, 60]],
    [[100, 20], [140, 20], [140, 80], [100, 80]]
  ];
  const m = makeMockCtx();
  drawGlowingTargetHighlight(m.ctx, { contours: polys, style: 'found', strokeUnit: 1, dpr: 1 });
  assert.equal(m.calls.save, m.calls.restore);
  assert.equal(m.calls.ellipse.length, 0);
  assert.ok(m.calls.curves > 0);
  assert.equal(m.calls.clips, 1);
  assert.equal(m.state.shadowBlur, 0);

  const anchor = getContourBadgeAnchor(polys);
  assert.equal(anchor.x, 140);
  assert.equal(Math.round(anchor.y), Math.round(10 + 0.16 * 70));

  const traceMock = makeMockCtx();
  traceSmoothPolygonPath(traceMock.ctx, polys[0]);
  assert.equal(traceMock.calls.curves, 4);
});
