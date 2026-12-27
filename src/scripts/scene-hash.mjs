import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

function round4(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : 0;
}

/**
 * Computes a deterministic 12-char SHA-256 content hash for a single scene.
 * Includes only visual tile/image bytes and sorted target geometry/IDs so
 * copy edits (story, hints, labels, difficulty labels) never trigger resets.
 */
export async function computeSceneContentHash(bookDir, scene) {
  const hash = createHash('sha256');
  const tileItems = scene?.glb
    ? [scene.glb]
    : Array.isArray(scene?.tiles?.items) && scene.tiles.items.length > 0
      ? scene.tiles.items
      : scene?.image
        ? [scene.image]
        : [];

  for (const rel of tileItems) {
    hash.update(String(rel));
    hash.update('\0');
    const filePath = path.join(bookDir, rel);
    try {
      const data = await fs.readFile(filePath);
      hash.update(data);
    } catch {
      hash.update('MISSING');
    }
    hash.update('\n');
  }

  const normalizedTargets = (Array.isArray(scene?.targets) ? scene.targets : [])
    .map((t) => {
      const entry = {
        id: String(t?.id || ''),
        x: round4(t?.x),
        y: round4(t?.y),
        r: round4(t?.radius)
      };
      if (t?.rx !== undefined && t?.rx !== null) entry.rx = round4(t.rx);
      if (t?.ry !== undefined && t?.ry !== null) entry.ry = round4(t.ry);
      if (t?.rot !== undefined && t?.rot !== null && Number(t.rot) !== 0) entry.rot = round4(t.rot);
      if (t?.nodeName) entry.nodeName = String(t.nodeName);
      if (t?.zoneId) entry.zoneId = String(t.zoneId);
      return entry;
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  hash.update(JSON.stringify(normalizedTargets));
  return hash.digest('hex').slice(0, 12);
}
