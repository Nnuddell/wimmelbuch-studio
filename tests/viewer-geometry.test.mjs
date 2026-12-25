import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { findBestTargetHit, getTargetRadiiPx } from '../src/web/viewer.js';
import { computeSceneContentHash } from '../src/scripts/scene-hash.mjs';

test('getTargetRadiiPx supports circular radius and optional rx/ry ellipses scaled by height', () => {
  const circle = getTargetRadiiPx({ radius: 0.02 }, 3600);
  assert.deepEqual(circle, { rx: 72, ry: 72 });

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
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
