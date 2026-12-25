import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeSceneTargets, scanSeamAnomalies } from '../src/scripts/qa-audit.mjs';

test('analyzeSceneTargets flags overlap, edge-clip, big-circle, and low-contrast accurately', () => {
  const scene = {
    id: '01-test',
    targets: [
      { id: 'a', label: 'A', x: 0.5, y: 0.5, radius: 0.05 }, // big circle (>0.042 on W>=5000) & overlaps b
      { id: 'b', label: 'B', x: 0.51, y: 0.5, rx: 0.02, ry: 0.02, radius: 0.02 },
      { id: 'edge', label: 'Edge', x: 0.005, y: 0.5, rx: 0.03, ry: 0.02, radius: 0.02 },
      { id: 'ok', label: 'Ok', x: 0.8, y: 0.5, rx: 0.015, ry: 0.025, radius: 0.02, rot: 30 }
    ]
  };

  const res = analyzeSceneTargets(scene, 6400, 3600, (t) => ({
    edgeScore: t.id === 'ok' ? 18 : 1,
    lowContrast: t.id === 'b'
  }));

  assert.equal(res.find((r) => r.id === 'a').bigCircle, true);
  assert.deepEqual(res.find((r) => r.id === 'a').overlapWith, ['b']);
  assert.equal(res.find((r) => r.id === 'b').lowContrast, true);
  assert.equal(res.find((r) => r.id === 'edge').edgeClip, true);
  assert.deepEqual(res.find((r) => r.id === 'ok').flags, []);
});

test('scanSeamAnomalies detects a hard synthetic vertical stitch discontinuity', () => {
  const W = 2688;
  const H = 1512;
  const rgb = Buffer.alloc(W * H * 3, 120);
  // Inject sharp dark->bright jump right along vertical 2x2 seam x = 1344
  for (let y = 400; y < 520; y++) {
    for (let x = 1344; x < W; x++) {
      const i = (y * W + x) * 3;
      rgb[i] = 240;
      rgb[i + 1] = 240;
      rgb[i + 2] = 240;
    }
  }
  const anomalies = scanSeamAnomalies(rgb, W, H);
  assert.ok(anomalies.length >= 1, 'Should detect synthetic seam discontinuity');
  assert.equal(anomalies[0].axis, 'vertical');
  assert.ok(Math.abs(anomalies[0].px - 1344) <= 10);
  assert.ok(anomalies[0].score > 50);
});
