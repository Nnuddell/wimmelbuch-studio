import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TROPHY_THUMB_MAP } from '../src/web/collectibles-ui.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function parseGlbJson(buf) {
  assert.equal(buf.readUInt32LE(0), 0x46546c67, 'Invalid GLB magic');
  const jsonLen = buf.readUInt32LE(12);
  const jsonStr = buf.subarray(20, 20 + jsonLen).toString('utf8');
  const json = JSON.parse(jsonStr);
  const binHeaderOff = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binHeaderOff);
  const bin = buf.subarray(binHeaderOff + 8, binHeaderOff + 8 + binLen);
  return { json, bin };
}

test('Hub3D lightmap & HDRI constants stay synced between Three.js and export_hub_glb.py', async () => {
  const envCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-3d-env.js'), 'utf8');
  assert.match(envCode, /^export const HUB3D_LM_SCALE = 8\.0;$/m);
  assert.match(envCode, /^export const HUB3D_ROOM_HDR_MAX = 24\.0;$/m);

  const py = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'blender', 'room_tour', 'export_hub_glb.py'), 'utf8');
  assert.match(py, /^LM_SCALE = 8\.0$/m);
  assert.match(py, /^ROOM_HDR_MAX = 24\.0$/m);
  assert.match(py, /def _strip_invisible_exterior_arch_faces/);
  assert.match(py, /def _inpaint_gutters_and_denoise/);
  assert.match(py, /Static_DetailProps_Merged/);
});

test('Hub3D mirror warmup, shader pre-compile & calibrated PBR envMapIntensity', async () => {
  const envCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-3d-env.js'), 'utf8');
  assert.match(envCode, /function warmup\(activeRenderer, scene, templateCamera\)/);
  assert.match(envCode, /getHemisphereLightIrradiance/);
  assert.match(envCode, /_lmDirDiffBefore/);
  assert.match(envCode, /_lmSpecOcc/);
  assert.match(envCode, /if \(name\.startsWith\('Mat_WindowGlass'\)\) return 1\.25;/);
  assert.match(envCode, /if \(variant === 'dyn' && FOLIAGE_MAT_RE\.test\(name\) && !FOLIAGE_EXCL_RE\.test\(name\)\) return 0\.65;/);
  assert.match(envCode, /if \(variant === 'dyn'\) return 0\.78;/);
  assert.match(envCode, /if \(name\.startsWith\('Mat_HerringboneOak'\)\) return 0\.85;/);
  assert.match(envCode, /if \(name\.startsWith\('Mat_CognacLeather'\)\) return 0\.80;/);
  assert.match(envCode, /if \(\/\^Mat_\(WarmOak\|DarkWalnut\)\/\.test\(name\)\) return 0\.60;/);
  assert.match(envCode, /if \(\/\^Mat_\(DoorWhite\|TrimWhite\)\/\.test\(name\)\) return 0\.50;/);
  assert.match(envCode, /return 0\.22;/);

  const aptCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-3d.js'), 'utf8');
  assert.match(aptCode, /renderer\.compile\(scene, camera\);/);
  assert.match(aptCode, /planarMirror\?\.warmup\?\.\(renderer, scene, camera\);/);
  assert.match(aptCode, /onPackLoaded:/);
  assert.match(aptCode, /mat\.side = THREE\.FrontSide/);
  assert.match(aptCode, /mat\.polygonOffset = true/);
  assert.match(aptCode, /Static_VitrineGlass_Merged/);
});

test('Vitrine anti-Z-fighting epsilons, plaque clearance & non-coplanar pedestal bottoms', async () => {
  const colCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-collectibles-3d.js'), 'utf8');
  assert.match(colCode, /const SHELF_GLASS_EPSILON = 0\.0018;/);
  assert.match(colCode, /const RISER_SURFACE_EPSILON = 0\.0010;/);
  assert.match(colCode, /const PEDESTAL_TOP_EPSILON = 0\.0008;/);
  assert.match(colCode, /isBossSlot \? 0\.0668 : \(isHeroScale \? 0\.0522 : 0\.0475\)/);
  assert.match(colCode, /figure\.position\.y = pedTopY \+ PEDESTAL_TOP_EPSILON;/);

  const propsPy = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'blender', 'trophies', 'shared_props.py'), 'utf8');
  // pb_body, pbo_low and riser_leg_* must all start at z=0.004 (above z=0..0.004 feet/brass trims), never z=0.000
  assert.match(propsPy, /"pb_body", \(0\.116, 0\.090, 0\.0175\), \(0\.0, 0\.0, 0\.01275\)/);
  assert.match(propsPy, /"pbo_low", \(0\.170, 0\.128, 0\.016\), \(0\.0, 0\.0, 0\.012\)/);
  assert.match(propsPy, /"riser_leg_l", \(0\.022, 0\.094, 0\.048\), \(-0\.41, 0\.0, 0\.028\)/);
});

test('Exported apartment-hub.glb has zero duplicate embedded images and no KHR_materials_transmission', async () => {
  const glbBuf = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'assets', 'room-hub', 'apartment-hub.glb'));
  const { json, bin } = parseGlbJson(glbBuf);

  assert.equal((json.extensionsUsed || []).includes('KHR_materials_transmission'), false);
  const hasTransmissionMat = (json.materials || []).some((m) => m.extensions?.KHR_materials_transmission);
  assert.equal(hasTransmissionMat, false);

  const seen = new Set();
  let dupes = 0;
  for (const img of json.images || []) {
    if (img.bufferView === undefined) continue;
    const bv = json.bufferViews[img.bufferView];
    const start = bv.byteOffset || 0;
    const slice = bin.subarray(start, start + bv.byteLength);
    const hash = crypto.createHash('sha1').update(slice).digest('hex');
    if (seen.has(hash)) dupes += 1;
    seen.add(hash);
  }
  assert.equal(dupes, 0, `Expected 0 duplicate embedded images in apartment-hub.glb, found ${dupes}`);
});

test('Hub3D guards collectibles3d rebuild signature until collectibles3d exists and marks mirror dirty on pack load', async () => {
  const aptCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-3d.js'), 'utf8');
  assert.match(aptCode, /let lastCollectibles3dSig = '';/);
  assert.match(aptCode, /let lastCollectiblesArchiveSig = '';/);
  assert.doesNotMatch(aptCode, /let lastCollectiblesSig = '';/);
  assert.match(aptCode, /if \(collectibles3d && colSig !== lastCollectibles3dSig\)/);
  assert.match(
    aptCode,
    /onPackLoaded:\s*\(\)\s*=>\s*\{[\s\S]*?mirrorDynamicDirty = true;[\s\S]*?planarMirror\?\.markDirty\?\.\(\);[\s\S]*?\}/
  );
});

test('Exported trophies-s2.glb covers all 8 Book-1 loot trophies with 0 duplicate images and all 12 WebP thumbnails exist', async () => {
  const glbPath = path.join(PROJECT_ROOT, 'src', 'web', 'assets', 'room-hub', 'trophies-s2.glb');
  const glbBuf = await fs.readFile(glbPath);
  assert.ok(glbBuf.length < 1_500_000, `trophies-s2.glb exceeds 1.5 MB budget (${glbBuf.length} bytes)`);
  const { json, bin } = parseGlbJson(glbBuf);

  const seen = new Set();
  let dupes = 0;
  for (const img of json.images || []) {
    if (img.bufferView === undefined) continue;
    const bv = json.bufferViews[img.bufferView];
    const start = bv.byteOffset || 0;
    const slice = bin.subarray(start, start + bv.byteLength);
    const hash = crypto.createHash('sha1').update(slice).digest('hex');
    if (seen.has(hash)) dupes += 1;
    seen.add(hash);
  }
  assert.equal(dupes, 0, `Expected 0 duplicate embedded images in trophies-s2.glb, found ${dupes}`);

  const nodeNames = new Set((json.nodes || []).map((n) => n.name).filter(Boolean));
  assert.equal(nodeNames.has('Fallback_Lootbox'), true, 'Missing Fallback_Lootbox node in trophies-s2.glb');

  const colCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'apartment-collectibles-3d.js'), 'utf8');
  const mapMatch = colCode.match(/const S2_TROPHY_MESH_MAP = \{([\s\S]*?)\};/);
  assert.ok(mapMatch, 'S2_TROPHY_MESH_MAP not found in apartment-collectibles-3d.js');
  const meshEntries = [...mapMatch[1].matchAll(/'([^']+)':\s*'([^']+)'/g)].map((m) => [m[1], m[2]]);
  const meshMap = Object.fromEntries(meshEntries);

  const gamingCfg = JSON.parse(
    await fs.readFile(path.join(PROJECT_ROOT, 'books', 'herr-niemand-gaming-1', 'book.config.json'), 'utf8')
  );
  const lootIds = [];
  for (const sc of gamingCfg.scenes || []) {
    for (const t of sc.targets || []) {
      if (t?.lootTrophy?.id) lootIds.push(t.lootTrophy.id);
    }
  }
  assert.equal(lootIds.length, 8, `Expected 8 lootTrophy ids in herr-niemand-gaming-1, found ${lootIds.length}`);

  for (const id of lootIds) {
    assert.ok(meshMap[id], `Missing S2_TROPHY_MESH_MAP entry for ${id}`);
    assert.equal(nodeNames.has(meshMap[id]), true, `Missing GLB node ${meshMap[id]} for ${id}`);
    assert.ok(TROPHY_THUMB_MAP[id], `Missing TROPHY_THUMB_MAP entry for ${id}`);
  }

  for (const [key, relPath] of Object.entries(TROPHY_THUMB_MAP)) {
    const full = path.join(PROJECT_ROOT, 'src', 'web', relPath.replace(/^\.\//, ''));
    const stat = await fs.stat(full);
    assert.ok(stat.size > 0, `Thumbnail for ${key} is empty: ${full}`);
  }
});
