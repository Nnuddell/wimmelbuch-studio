import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripChannelOnlyHtml } from '../src/scripts/build-pages.mjs';
import { discoverBooks } from '../src/scripts/discover-books.mjs';
import { isDarkPaperColor } from '../src/web/book-reader-ui.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const PROTO_DIR = path.join(PROJECT_ROOT, 'books', 'herr-niemand-3d-prototyp');
const S2_2D_DIR = path.join(PROJECT_ROOT, 'books', 'herr-niemand-gaming-1');
const GLB_REL = 'assets/scenes/01-pilzkoenigreich-kart-stau/world.glb';

test('herr-niemand-3d-prototyp config archives frozen devOnly 3D world accurately', async () => {
  const cfg = JSON.parse(await fs.readFile(path.join(PROTO_DIR, 'book.config.json'), 'utf8'));
  assert.equal(cfg.id, 'herr-niemand-3d-prototyp');
  assert.equal(cfg.meta?.season, 99);
  assert.equal(cfg.meta?.devOnly, true);

  const scene = cfg.scenes?.[0];
  assert.ok(scene, 'missing first scene');
  assert.equal(scene.type, '3d-glb');
  assert.equal(scene.glb, GLB_REL);
  assert.equal(scene.cameraZones?.length, 5);
  assert.equal(scene.targets?.length, 14);

  const zoneIds = new Set(scene.cameraZones.map((z) => z.id));
  for (const t of scene.targets) {
    assert.ok(t.nodeName && t.nodeName.startsWith('TARGET_'), `bad nodeName for ${t.id}`);
    assert.ok(zoneIds.has(t.zoneId), `unknown zoneId "${t.zoneId}" for ${t.id}`);
  }

  const lootbox = scene.targets.find((t) => t.id === 'lootbox');
  assert.equal(lootbox?.lootTrophy?.id, 'sternen-tuev');

  const first = scene.targets.find((t) => t.id === 'erstplatzierter');
  assert.equal(first?.requiresTargetId, 'werfer');
});

test('herr-niemand-gaming-1 config defines Season 2 2D Pixar-look world accurately', async () => {
  const cfg = JSON.parse(await fs.readFile(path.join(S2_2D_DIR, 'book.config.json'), 'utf8'));
  assert.equal(cfg.id, 'herr-niemand-gaming-1');
  assert.equal(cfg.meta?.season, 2);
  assert.equal(cfg.meta?.devOnly, true);
  assert.equal(isDarkPaperColor(cfg.theme?.paperColor), false, 'Season 2 books must use bright warm paper, not dark paper');

  const scene = cfg.scenes?.[0];
  assert.ok(scene, 'missing first scene');
  assert.equal(scene.type, undefined);
  assert.equal(scene.variantTag, 'Pilzkönigreich-Kart-Look');
  assert.equal(scene.tiles?.items?.length, 8);
  assert.equal(scene.tiles?.width, 6400);
  assert.equal(scene.tiles?.height, 3600);
  assert.equal(scene.targets?.length, 15);
  for (const heroId of ['niemand', 'thermos', 'lootbox', 'navibot']) {
    const hero = scene.targets.find((t) => t.id === heroId);
    assert.ok(hero?.avatar?.includes('01-pilzkoenigreich-kart-stau/avatar-'), `missing world-1 avatar for ${heroId}`);
  }

  const lootbox = scene.targets.find((t) => t.id === 'lootbox');
  assert.equal(lootbox?.lootTrophy?.id, 'sternen-tuev');

  const eject = scene.targets.find((t) => t.id === 'warp-auswurf');
  assert.equal(eject?.requiresTargetId, 'warp-stau');

  const scene2 = cfg.scenes?.[1];
  assert.ok(scene2, 'missing second scene');
  assert.equal(scene2.id, '02-atom-oedland-bunker-buerokratie');
  assert.equal(scene2.variantTag, 'Ödland-Bürokratie-Look');
  assert.equal(scene2.tiles?.items?.length, 8);
  assert.equal(scene2.tiles?.width, 6400);
  assert.equal(scene2.tiles?.height, 3600);
  assert.equal(scene2.targets?.length, 15);

  const lootbox2 = scene2.targets.find((t) => t.id === 'lootbox');
  assert.equal(lootbox2?.lootTrophy?.id, 'kronkorken-quittung');

  const thief = scene2.targets.find((t) => t.id === 'fusionskern-dieb');
  assert.equal(thief?.requiresTargetId, 'powerruestung-panne');

  for (const heroId of ['niemand', 'thermos', 'lootbox', 'navibot']) {
    const hero = scene2.targets.find((t) => t.id === heroId);
    assert.ok(hero?.avatar?.includes('02-atom-oedland-bunker-buerokratie/avatar-'), `missing world avatar for ${heroId}`);
  }

  const scene3 = cfg.scenes?.[2];
  assert.ok(scene3, 'missing third scene');
  assert.equal(scene3.id, '03-pool-ohne-leiter-kuechenbrand');
  assert.equal(scene3.variantTag, 'Vorstadt-Lebenssim-Look');
  assert.equal(scene3.tiles?.items?.length, 8);
  assert.equal(scene3.tiles?.width, 6400);
  assert.equal(scene3.tiles?.height, 3600);
  assert.equal(scene3.targets?.length, 15);
  assert.equal(scene3.targets.some((t) => t.id === 'tpose'), false);

  const lootbox3 = scene3.targets.find((t) => t.id === 'lootbox');
  assert.equal(lootbox3?.lootTrophy?.id, 'dlc-staubsauger-pack');

  const ladderThief = scene3.targets.find((t) => t.id === 'poolleiter-dieb');
  assert.equal(ladderThief?.requiresTargetId, 'pool-ohne-leiter');

  for (const heroId of ['niemand', 'thermos', 'lootbox', 'navibot']) {
    const hero = scene3.targets.find((t) => t.id === heroId);
    assert.ok(hero?.avatar?.includes('03-pool-ohne-leiter-kuechenbrand/avatar-'), `missing world-3 avatar for ${heroId}`);
  }

  const scene4 = cfg.scenes?.[3];
  assert.ok(scene4, 'missing fourth scene');
  assert.equal(scene4.id, '04-taschenmonster-arena-zucht-skandal');
  assert.equal(scene4.variantTag, 'Monster-Trainer & Fabrik-Inspektor-Look');
  assert.equal(scene4.tiles?.items?.length, 8);
  assert.equal(scene4.tiles?.width, 6400);
  assert.equal(scene4.tiles?.height, 3600);
  assert.equal(scene4.targets?.length, 15);
  assert.equal(scene4.targets.some((t) => t.id === 'tpose'), false);

  const lootbox4 = scene4.targets.find((t) => t.id === 'lootbox');
  assert.equal(lootbox4?.lootTrophy?.id, 'gacha-fangball-defekt');

  const dealer = scene4.targets.find((t) => t.id === 'doping-dealer');
  assert.equal(dealer?.requiresTargetId, 'arena-doping-zwerg');

  for (const heroId of ['niemand', 'thermos', 'lootbox', 'navibot']) {
    const hero = scene4.targets.find((t) => t.id === heroId);
    assert.ok(hero?.avatar?.includes('04-taschenmonster-arena-zucht-skandal/avatar-'), `missing world-4 avatar for ${heroId}`);
  }

  const scene5 = cfg.scenes?.[4];
  assert.ok(scene5, 'missing fifth scene');
  assert.equal(scene5.id, '05-drachenschrei-taverne-glitch-berg');
  assert.equal(scene5.variantTag, 'Nord-Drachenblut & Zwergen-Look');
  assert.equal(scene5.tiles?.items?.length, 8);
  assert.equal(scene5.tiles?.width, 6400);
  assert.equal(scene5.tiles?.height, 3600);
  assert.equal(scene5.targets?.length, 15);
  assert.equal(scene5.targets.some((t) => t.id === 'tpose'), false);

  const lootbox5 = scene5.targets.find((t) => t.id === 'lootbox');
  assert.equal(lootbox5?.lootTrophy?.id, 'pfeil-fuers-knie');

  const cheeseThief = scene5.targets.find((t) => t.id === 'kaeserad-dieb');
  assert.equal(cheeseThief?.requiresTargetId, 'eimer-haendler');

  for (const heroId of ['niemand', 'thermos', 'lootbox', 'navibot']) {
    const hero = scene5.targets.find((t) => t.id === heroId);
    assert.ok(hero?.avatar?.includes('05-drachenschrei-taverne-glitch-berg/avatar-'), `missing world-5 avatar for ${heroId}`);
  }

  const scene6 = cfg.scenes?.[5];
  assert.ok(scene6, 'missing sixth scene');
  assert.equal(scene6.id, '06-wildwest-saloon-zugueberfall');
  assert.equal(scene6.variantTag, 'Outlaw-Bademantel & Messing-Dampflok-Look');
  assert.equal(scene6.tiles?.items?.length, 8);
  assert.equal(scene6.tiles?.width, 6400);
  assert.equal(scene6.tiles?.height, 3600);
  assert.equal(scene6.targets?.length, 15);
  assert.equal(scene6.targets.some((t) => t.id === 'tpose'), false);

  const lootbox6 = scene6.targets.find((t) => t.id === 'lootbox');
  assert.equal(lootbox6?.lootTrophy?.id, 'ehren-bohnen');

  const tarred = scene6.targets.find((t) => t.id === 'teer-und-federn');
  assert.equal(tarred?.requiresTargetId, 'poker-falschspieler');

  for (const heroId of ['niemand', 'thermos', 'lootbox', 'navibot']) {
    const hero = scene6.targets.find((t) => t.id === heroId);
    assert.ok(hero?.avatar?.includes('06-wildwest-saloon-zugueberfall/avatar-'), `missing world-6 avatar for ${heroId}`);
  }
});

test('archived world.glb is valid WebP-compressed GLB under 15 MB with all 14 TARGET_* nodes', async () => {
  const cfg = JSON.parse(await fs.readFile(path.join(PROTO_DIR, 'book.config.json'), 'utf8'));
  const glbBuf = await fs.readFile(path.join(PROTO_DIR, GLB_REL));
  assert.equal(glbBuf.subarray(0, 4).toString('ascii'), 'glTF');
  assert.ok(glbBuf.length < 15 * 1024 * 1024, `world.glb too big: ${glbBuf.length} bytes`);

  const jsonChunkLen = glbBuf.readUInt32LE(12);
  const jsonChunkType = glbBuf.subarray(16, 20).toString('ascii');
  assert.equal(jsonChunkType, 'JSON');
  const gltfJson = JSON.parse(glbBuf.subarray(20, 20 + jsonChunkLen).toString('utf8'));
  assert.ok(gltfJson.extensionsUsed?.includes('EXT_texture_webp'), 'expected EXT_texture_webp');

  const nodeNames = new Set((gltfJson.nodes || []).map((n) => n.name).filter(Boolean));
  for (const t of cfg.scenes[0].targets) {
    assert.ok(nodeNames.has(t.nodeName), `GLB missing node "${t.nodeName}"`);
  }
});

test('3D prototype viewer and extra addons stay dev-only while minimal Three.js importmap powers prod Hub3D', async () => {
  const appCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'app.js'), 'utf8');
  assert.doesNotMatch(appCode, /^\s*import\s+[\s\S]*?\bfrom\s+['"]\.\/viewer-3d\.js['"]/m);
  assert.match(appCode, /import\(['"]\.\/viewer-3d\.js['"]\)/);

  const rawHtml = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'index.html'), 'utf8');
  const prodHtml = stripChannelOnlyHtml(rawHtml, { isDev: false, includeStudio: false });
  const devHtml = stripChannelOnlyHtml(rawHtml, { isDev: true, includeStudio: false });
  assert.equal(prodHtml.includes('type="importmap"'), true);
  assert.equal(devHtml.includes('type="importmap"'), true);
  assert.equal(prodHtml.includes('viewer-3d.js'), false);

  const books = await discoverBooks(PROJECT_ROOT);
  assert.equal(books[0]?.id, 'herr-niemand-tutorial');

  const vendorRoot = path.join(PROJECT_ROOT, 'src', 'web', 'vendor', 'three');
  const requiredVendor = [
    'three.core.js',
    'three.module.js',
    'addons/controls/OrbitControls.js',
    'addons/environments/RoomEnvironment.js',
    'addons/loaders/GLTFLoader.js',
    'addons/utils/BufferGeometryUtils.js',
    'addons/utils/SkeletonUtils.js'
  ];
  for (const rel of requiredVendor) {
    await fs.access(path.join(vendorRoot, rel));
  }
});
