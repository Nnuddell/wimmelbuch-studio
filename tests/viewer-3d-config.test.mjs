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

  const expectedWorlds = [
    {
      id: '01-pilzkoenigreich-kart-stau',
      variantTag: 'Pilzkönigreich-Kart-Look',
      lootId: 'sternen-tuev',
      chainTarget: 'warp-auswurf',
      chainReq: 'warp-stau',
      forbidTpose: false
    },
    {
      id: '02-atom-oedland-bunker-buerokratie',
      variantTag: 'Ödland-Bürokratie-Look',
      lootId: 'kronkorken-quittung',
      chainTarget: 'fusionskern-dieb',
      chainReq: 'powerruestung-panne',
      forbidTpose: false
    },
    {
      id: '03-pool-ohne-leiter-kuechenbrand',
      variantTag: 'Vorstadt-Lebenssim-Look',
      lootId: 'dlc-staubsauger-pack',
      chainTarget: 'poolleiter-dieb',
      chainReq: 'pool-ohne-leiter',
      forbidTpose: true
    },
    {
      id: '04-taschenmonster-arena-zucht-skandal',
      variantTag: 'Monster-Trainer & Fabrik-Inspektor-Look',
      lootId: 'gacha-fangball-defekt',
      chainTarget: 'doping-dealer',
      chainReq: 'arena-doping-zwerg',
      forbidTpose: true
    },
    {
      id: '05-drachenschrei-taverne-glitch-berg',
      variantTag: 'Nord-Drachenblut & Zwergen-Look',
      lootId: 'pfeil-fuers-knie',
      chainTarget: 'kaeserad-dieb',
      chainReq: 'eimer-haendler',
      forbidTpose: true
    },
    {
      id: '06-wildwest-saloon-zugueberfall',
      variantTag: 'Outlaw-Bademantel & Messing-Dampflok-Look',
      lootId: 'ehren-bohnen',
      chainTarget: 'teer-und-federn',
      chainReq: 'poker-falschspieler',
      forbidTpose: true
    },
    {
      id: '07-luxus-modenschau-unfaelle',
      variantTag: 'Riviera-Gala-Bademantel & Agenten-Koffer-Look',
      lootId: 'glatzen-peruecke',
      chainTarget: 'glatzen-topmodel',
      chainReq: 'waeschetruhe-model',
      forbidTpose: true
    },
    {
      id: '08-goetter-pruegelei-weltenbaum',
      variantTag: 'Nordischer Götter-Bademantel & Runen-Schmiede-Look',
      lootId: 'quassel-kopf',
      chainTarget: 'frostaxt-im-zuber',
      chainReq: 'axtlose-wut',
      forbidTpose: true,
      targetCount: 16
    }
  ];

  assert.ok(cfg.scenes.length >= expectedWorlds.length, `expected >= ${expectedWorlds.length} scenes`);
  for (let i = 0; i < expectedWorlds.length; i++) {
    const exp = expectedWorlds[i];
    const sc = cfg.scenes[i];
    assert.ok(sc, `missing scene ${i + 1}`);
    assert.equal(sc.id, exp.id);
    if (i === 0) assert.equal(sc.type, undefined);
    assert.equal(sc.variantTag, exp.variantTag);
    assert.equal(sc.tiles?.items?.length, 8);
    assert.equal(sc.tiles?.width, 6400);
    assert.equal(sc.tiles?.height, 3600);
    assert.equal(sc.targets?.length, exp.targetCount ?? 15);
    if (exp.forbidTpose) {
      assert.equal(sc.targets.some((t) => t.id === 'tpose'), false, `${exp.id} must not have tpose target`);
    }
    const lootbox = sc.targets.find((t) => t.id === 'lootbox');
    assert.equal(lootbox?.lootTrophy?.id, exp.lootId, `${exp.id} lootbox mismatch`);
    const chained = sc.targets.find((t) => t.id === exp.chainTarget);
    assert.equal(chained?.requiresTargetId, exp.chainReq, `${exp.id} chain mismatch`);
    for (const heroId of ['niemand', 'thermos', 'lootbox', 'navibot']) {
      const hero = sc.targets.find((t) => t.id === heroId);
      assert.ok(hero?.avatar?.includes(`${exp.id}/avatar-`), `missing avatar for ${heroId} in ${exp.id}`);
    }
  }

  for (let i = expectedWorlds.length; i < cfg.scenes.length; i++) {
    const sc = cfg.scenes[i];
    assert.equal(sc.tiles?.items?.length, 8);
    assert.equal(sc.tiles?.width, 6400);
    assert.equal(sc.tiles?.height, 3600);
    assert.ok((sc.targets?.length || 0) >= 14, `unexpected target count in ${sc.id}`);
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
