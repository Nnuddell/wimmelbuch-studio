import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { discoverBooks } from '../src/scripts/discover-books.mjs';
import {
  DEFAULT_HUB_GLB_PATH,
  inspectGlbBuffer,
  isProtectedDynamicNodeName,
  optimizeHubGlbBuffer
} from '../src/scripts/optimize-hub-glb.mjs';
import { HUB3D_WEB_FILES, PROD_VENDOR_THREE_FILES } from '../src/scripts/build-pages.mjs';
import { TROPHY_THUMB_MAP } from '../src/web/collectibles-ui.js';
import {
  HUB3D_REQUIRED_OFFLINE_MODULES,
  computeHotspotScreenPlacement
} from '../src/web/room-tour.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function parseGlbNodeNames(buf) {
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'Invalid GLB magic');
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  return new Set((json.nodes || []).map((n) => n.name).filter(Boolean));
}

function extractConstStringMap(code, constName) {
  const re = new RegExp(`const\\s+${constName}\\s*=\\s*\\{([\\s\\S]*?)\\};`);
  const m = code.match(re);
  assert.ok(m, `Could not locate ${constName} in source`);
  const map = {};
  for (const pair of m[1].matchAll(/['"]([^'"]+)['"]\s*:\s*['"]([^'"]+)['"]/g)) {
    map[pair[1]] = pair[2];
  }
  return map;
}

test('optimize-hub-glb helpers protect all dynamic nodes and apartment-hub.glb satisfies compressed GLB invariants', async () => {
  assert.equal(isProtectedDynamicNodeName('Static_ArchMain_Merged'), false);
  assert.equal(isProtectedDynamicNodeName('Static_FurnHero_Merged'), false);
  assert.equal(isProtectedDynamicNodeName('Door_Pivot'), true);
  assert.equal(isProtectedDynamicNodeName('Turntable_Platter'), true);
  assert.equal(isProtectedDynamicNodeName('Vitrine_DoorL_Pivot'), true);
  assert.equal(isProtectedDynamicNodeName('HallMirror_Glass'), true);
  assert.equal(isProtectedDynamicNodeName('Anchor_Cam_Hub'), true);

  const glbBuf = await fs.readFile(DEFAULT_HUB_GLB_PATH);
  const stats = inspectGlbBuffer(glbBuf);
  assert.ok(stats.byteLength < 8.5 * 1024 * 1024, `Compressed apartment-hub.glb must stay < 8.5 MB, got ${(stats.byteLength / 1048576).toFixed(2)} MB`);
  assert.equal(stats.extensionsUsed.includes('EXT_meshopt_compression'), true, 'apartment-hub.glb must use EXT_meshopt_compression');
  assert.equal(stats.extensionsUsed.includes('EXT_texture_webp'), true, 'apartment-hub.glb must preserve EXT_texture_webp');
  assert.equal(stats.duplicateImages, 0, 'apartment-hub.glb must have 0 duplicate embedded images');
  assert.equal(stats.nodeCount, 260, 'All 260 nodes must be preserved');
  assert.equal(stats.anchors.length, 34, 'All 34 Anchor_* nodes must be preserved');
  assert.equal(Object.keys(stats.lightmapGroups).length, 4, 'All 4 lightmapGroup extras must be preserved');
  assert.equal(stats.uv1Primitives, 92, 'All 92 UV2/TEXCOORD_1 lightmap primitives must be preserved');

  // Verify offline MeshoptDecoder exists under src/web/vendor/three
  const meshoptPath = path.join(PROJECT_ROOT, 'src', 'web', 'vendor', 'three', 'addons', 'libs', 'meshopt_decoder.module.js');
  const meshoptStat = await fs.stat(meshoptPath);
  assert.ok(meshoptStat.size > 10_000, 'Offline meshopt_decoder.module.js must exist');

  // Verify idempotency guard: re-running optimizeHubGlbBuffer on already-compressed GLB skips cleanly and stays byte-identical
  const secondPass = await optimizeHubGlbBuffer(glbBuf);
  assert.equal(secondPass.skipped, true, 'Already meshopt-compressed GLB must be skipped without --force');
  assert.equal(Buffer.compare(secondPass.buffer, glbBuf), 0, 'Skipped GLB buffer must remain byte-identical');
});

test('Dynamic trophy completeness check: strict 100% for Prod/S1 and zero-orphan dynamic validation for Dev/S2', async () => {
  const books = await discoverBooks(PROJECT_ROOT);
  const colCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-collectibles-3d.js'), 'utf8');
  const s1MeshMap = extractConstStringMap(colCode, 'S1_BOOK_MESH_MAP');
  const s2MeshMap = extractConstStringMap(colCode, 'S2_TROPHY_MESH_MAP');

  const s1Nodes = parseGlbNodeNames(
    await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'assets', 'room-hub', 'trophies-s1.glb'))
  );
  const s2Nodes = parseGlbNodeNames(
    await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'assets', 'room-hub', 'trophies-s2.glb'))
  );

  // 1) Strict 100% Prod / Season 1 completeness (every S1 book + boss has GLB mesh, mapping & existing WebP thumb)
  const s1Books = books.filter((b) => Number(b.config?.meta?.season ?? 1) === 1 && !b.config?.meta?.devOnly);
  assert.ok(s1Books.length >= 3, 'Expected >= 3 Season 1 books');
  for (const b of s1Books) {
    const meshName = s1MeshMap[b.id];
    assert.ok(meshName, `Missing S1_BOOK_MESH_MAP entry for ${b.id}`);
    assert.equal(s1Nodes.has(meshName), true, `Missing mesh ${meshName} in trophies-s1.glb for ${b.id}`);
    const thumbRel = TROPHY_THUMB_MAP[`book-trophy:${b.id}`];
    assert.ok(thumbRel, `Missing TROPHY_THUMB_MAP entry for book-trophy:${b.id}`);
    await fs.access(path.join(PROJECT_ROOT, 'src', 'web', ...thumbRel.replace(/^\.\//, '').split('/')));
  }
  assert.equal(s1Nodes.has('Trophy_mecha_taube'), true, 'Missing Trophy_mecha_taube in trophies-s1.glb');
  assert.equal(s1Nodes.has('Boss_Shroud'), true, 'Missing Boss_Shroud in trophies-s1.glb');
  assert.ok(TROPHY_THUMB_MAP['boss-mecha-taube'], 'Missing boss-mecha-taube thumb mapping');
  await fs.access(path.join(PROJECT_ROOT, 'src', 'web', ...TROPHY_THUMB_MAP['boss-mecha-taube'].replace(/^\.\//, '').split('/')));

  // 2) Dynamic Dev / Season 2 completeness against books/herr-niemand-gaming-1/book.config.json
  assert.equal(s2Nodes.has('Fallback_Lootbox'), true, 'trophies-s2.glb must include Fallback_Lootbox for WIP worlds');
  const s2Books = books.filter((b) => Number(b.config?.meta?.season ?? 1) === 2);
  const configuredS2LootIds = new Set();
  for (const b of s2Books) {
    for (const sc of b.config?.scenes || []) {
      for (const tgt of sc.targets || []) {
        if (tgt?.lootTrophy?.id) configuredS2LootIds.add(String(tgt.lootTrophy.id));
      }
    }
  }
  assert.ok(configuredS2LootIds.size >= 6, `Expected >= 6 configured S2 loot trophies, got ${configuredS2LootIds.size}`);

  // Every mapped S2 mesh must correspond to a real configured lootTrophy, exist in trophies-s2.glb, and have a real WebP thumb
  for (const [lootId, meshName] of Object.entries(s2MeshMap)) {
    assert.equal(configuredS2LootIds.has(lootId), true, `Orphaned S2_TROPHY_MESH_MAP key not in book.config.json: ${lootId}`);
    assert.equal(s2Nodes.has(meshName), true, `Missing mesh ${meshName} in trophies-s2.glb for mapped S2 trophy ${lootId}`);
    const thumbRel = TROPHY_THUMB_MAP[lootId];
    assert.ok(thumbRel, `Mapped S2 trophy ${lootId} is missing its TROPHY_THUMB_MAP entry`);
    await fs.access(path.join(PROJECT_ROOT, 'src', 'web', ...thumbRel.replace(/^\.\//, '').split('/')));
  }

  // Every S2 thumbnail mapping must correspond to a real configured lootTrophy, exist on disk, and have a matching mesh mapping
  for (const [key, thumbRel] of Object.entries(TROPHY_THUMB_MAP)) {
    if (!thumbRel.includes('/trophies/s2/')) continue;
    assert.equal(configuredS2LootIds.has(key), true, `Orphaned S2 TROPHY_THUMB_MAP key not in book.config.json: ${key}`);
    assert.ok(s2MeshMap[key], `S2 thumbnail ${key} has no matching S2_TROPHY_MESH_MAP entry`);
    await fs.access(path.join(PROJECT_ROOT, 'src', 'web', ...thumbRel.replace(/^\.\//, '').split('/')));
  }

  // Any newly added mesh node Trophy_* in trophies-s2.glb must be mapped (prevents silent unmapped meshes once PO exports W7/W8)
  const mappedS2Meshes = new Set(Object.values(s2MeshMap));
  for (const nodeName of s2Nodes) {
    if (nodeName.startsWith('Trophy_')) {
      assert.equal(mappedS2Meshes.has(nodeName), true, `Unmapped trophy mesh in trophies-s2.glb: ${nodeName}`);
    }
  }
});

test('computeHotspotScreenPlacement hides edge-clipped hotspots (e.g. Hausflur on 390x844) and keeps centered ones visible', () => {
  // Left-edge clipped "Hausflur" hotspot on 390x844 (ndcX=-0.92 -> x=15.6px) must be hidden
  const clippedLeft = computeHotspotScreenPlacement({ ndcX: -0.92, ndcY: 0.0, ndcZ: 0.5, width: 390, height: 844, pillWidth: 118 });
  assert.equal(clippedLeft.visible, false);

  // Right-edge clipped hotspot on 390x844 must be hidden
  const clippedRight = computeHotspotScreenPlacement({ ndcX: 0.90, ndcY: 0.0, ndcZ: 0.5, width: 390, height: 844, pillWidth: 118 });
  assert.equal(clippedRight.visible, false);

  // Behind camera (ndcZ > 1) must be hidden
  const behind = computeHotspotScreenPlacement({ ndcX: 0, ndcY: 0, ndcZ: 1.05, width: 390, height: 844 });
  assert.equal(behind.visible, false);

  // Overlapping bottom dock must be hidden
  const overDock = computeHotspotScreenPlacement({ ndcX: 0, ndcY: -0.92, ndcZ: 0.5, width: 390, height: 844 });
  assert.equal(overDock.visible, false);

  // Safe centered hotspot on 390x844 must be visible inside bounds
  const centered = computeHotspotScreenPlacement({ ndcX: 0.0, ndcY: 0.0, ndcZ: 0.4, width: 390, height: 844, pillWidth: 118 });
  assert.equal(centered.visible, true);
  assert.equal(centered.x, 195);
  assert.equal(centered.y, 422);
});

test('Issue #14 PR 1 code invariants: hotspot bounds, initPwaUpdater sync, updateUiChrome inspector close, setStationLookDeg & SW dev prefix', async () => {
  const aptCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-3d.js'), 'utf8');
  assert.match(aptCode, /export \{ computeHotspotScreenPlacement \};/);
  assert.match(aptCode, /closeTrophyInspector\(\{ immediate: true \}\)/);
  assert.match(aptCode, /if \(areHotspotsActive\(\)\) updateHotspotPositions\(\);/);
  assert.match(aptCode, /origMat\.dispose\?\.\(\);/);

  const appCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'app.js'), 'utf8');
  assert.match(appCode, /state\.pwaUpdater = initPwaUpdater\([\s\S]*?onStateChange:\s*\(\) => hub3dCtrl\?\.syncState\?\.\(\)[\s\S]*?\);\s*hub3dCtrl\?\.syncState\?\.\(\);/);

  const buildCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), 'utf8');
  assert.match(buildCode, /const shellCacheName = `\$\{cachePrefix\}\$\{rawVersion\}`;/);
  assert.match(buildCode, /const HUB3D_RUNTIME_URLS =/);
  assert.match(buildCode, /CACHE_HUB3D_RUNTIME/);
  assert.match(buildCode, /purgeStaleHub3dRuntimeFromMedia/);

  // Verify HUB3D_REQUIRED_OFFLINE_MODULES covers all 13 prod Hub3D + vendor/three runtime modules
  const expected13 = [...HUB3D_WEB_FILES, ...PROD_VENDOR_THREE_FILES].map((f) => `./${f}`).sort();
  assert.equal(HUB3D_REQUIRED_OFFLINE_MODULES.length, 13, 'Expected all 13 required 3D offline modules');
  assert.deepEqual([...HUB3D_REQUIRED_OFFLINE_MODULES].sort(), expected13);

  // Verify Clearcoat/Sheen physical preservation & activePlaqueAtlas dispose
  const envCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-3d-env.js'), 'utf8');
  assert.match(envCode, /hasPhysicalCoat[\s\S]*?MeshPhysicalMaterial[\s\S]*?clearcoat:/);
  const colCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-collectibles-3d.js'), 'utf8');
  assert.match(colCode, /activePlaqueAtlas\?\.dispose\?\.\(\);/);
});
