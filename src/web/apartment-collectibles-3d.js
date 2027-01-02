import * as THREE from 'three';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/three/addons/libs/meshopt_decoder.module.js';
import {
  HUB3D_ASSETS,
  buildMergedMeshesByMaterial,
  loadGlbAsync,
  resolveHub3dAssetUrl
} from './apartment-3d-env.js';

const DEFAULT_VITRINE_TIERS = [
  new THREE.Vector3(-1.52, 1.695, -0.255),
  new THREE.Vector3(-1.52, 1.275, -0.255),
  new THREE.Vector3(-1.52, 0.855, -0.255),
  new THREE.Vector3(-1.52, 0.435, -0.255)
];

const PEDESTAL_BASE_TOP_Y = 0.024;
const PEDESTAL_BOSS_TOP_Y = 0.036;
const RISER_TOP_Y = 0.065;
const SHELF_GLASS_EPSILON = 0.0018;
const RISER_SURFACE_EPSILON = 0.0010;
const PEDESTAL_TOP_EPSILON = 0.0008;
const RISER_Z_OFFSET = 0.068;
const FRONT_ROW_Z_OFFSET = -0.060;

const S1_BOOK_MESH_MAP = {
  'herr-niemand-tutorial': 'Trophy_akte_00',
  'herr-niemand': 'Trophy_akte_01',
  'herr-niemand-weltreise': 'Trophy_akte_02'
};

const S2_TROPHY_MESH_MAP = {
  'sternen-tuev': 'Trophy_sternen_tuev',
  'kronkorken-quittung': 'Trophy_kronkorken_quittung',
  'dlc-staubsauger-pack': 'Trophy_dlc_staubsauger_pack',
  'gacha-fangball-defekt': 'Trophy_gacha_fangball_defekt',
  'pfeil-fuers-knie': 'Trophy_pfeil_fuers_knie',
  'ehren-bohnen': 'Trophy_ehren_bohnen',
  'glatzen-peruecke': 'Trophy_glatzen_peruecke',
  'quassel-kopf': 'Trophy_quassel_kopf'
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawEngravedPlaqueToCtx(ctx, ox, oy, cellW, cellH, text, unlocked) {
  ctx.save();
  ctx.translate(ox, oy);
  ctx.fillStyle = unlocked ? '#cf9f44' : '#3a322b';
  ctx.fillRect(0, 0, cellW, cellH);
  ctx.strokeStyle = unlocked ? '#4e3512' : '#1b1612';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, cellW - 3, cellH - 3);
  ctx.fillStyle = unlocked ? '#221406' : '#b8aa95';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const raw = String(text || '').trim();
  const maxWidth = 236;
  let chosenFont = '800 12.5px Georgia, serif';
  for (const size of [18, 16, 14, 12.5]) {
    const font = `800 ${size}px Georgia, serif`;
    ctx.font = font;
    if (ctx.measureText(raw).width <= maxWidth) {
      chosenFont = font;
      break;
    }
  }
  ctx.font = chosenFont;
  let display = raw;
  if (ctx.measureText(display).width > cellW - 6) {
    const words = raw.split(/\s+/).filter(Boolean);
    let trimmed = '';
    for (const w of words) {
      const candidate = trimmed ? `${trimmed} ${w}` : w;
      if (ctx.measureText(`${candidate}…`).width <= maxWidth) {
        trimmed = candidate;
      } else {
        break;
      }
    }
    if (trimmed) {
      display = `${trimmed}…`;
    } else {
      display = raw;
      while (display.length > 1 && ctx.measureText(`${display}…`).width > maxWidth) {
        display = display.slice(0, -1);
      }
      display = `${display}…`;
    }
  }
  ctx.fillText(display, cellW / 2, cellH / 2 + 1, maxWidth);
  ctx.restore();
}

function createPlaqueAtlas(slotCount, maxAnisotropy = 4) {
  const cols = 4;
  const cellW = 256;
  const cellH = 48;
  const pad = 4;
  const strideW = cellW + pad * 2;
  const strideH = cellH + pad * 2;
  const rows = Math.max(1, Math.ceil(Math.max(1, slotCount) / cols));
  const canvas = document.createElement('canvas');
  canvas.width = cols * strideW;
  canvas.height = rows * strideH;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#3a322b';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.40, metalness: 0.25 });
  let nextIdx = 0;

  function allocatePlaqueGeometry(baseGeo, text, unlocked) {
    const idx = nextIdx++;
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = col * strideW + pad;
    const oy = row * strideH + pad;
    drawEngravedPlaqueToCtx(ctx, ox, oy, cellW, cellH, text, unlocked);
    tex.needsUpdate = true;

    const geo = baseGeo.clone();
    const uv = geo.attributes.uv;
    const u0 = (ox + 0.5) / canvas.width;
    const u1 = (ox + cellW - 0.5) / canvas.width;
    // Canvas Y=0 is top; CanvasTexture flipY=true maps v=1 to top
    const vTop = 1 - (oy + 0.5) / canvas.height;
    const vBot = 1 - (oy + cellH - 0.5) / canvas.height;
    for (let i = 0; i < uv.count; i += 1) {
      const u = uv.getX(i);
      const v = uv.getY(i);
      uv.setXY(i, u0 + u * (u1 - u0), vBot + v * (vTop - vBot));
    }
    uv.needsUpdate = true;
    return geo;
  }

  return {
    mat,
    tex,
    allocatePlaqueGeometry,
    dispose: () => {
      tex.dispose();
      mat.dispose();
    }
  };
}

function makeInvestigationStatusCard(status, width = 0.40, height = 0.36, maxAnisotropy = 4) {
  const cw = 1024;
  const ch = 920;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, cw, ch);
  bg.addColorStop(0, '#fcf7ea');
  bg.addColorStop(0.5, '#f6eed9');
  bg.addColorStop(1, '#ede1c4');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cw, ch);

  ctx.strokeStyle = 'rgba(130, 108, 76, 0.16)';
  ctx.lineWidth = 2;
  for (let y = 190; y < ch - 70; y += 64) {
    ctx.beginPath();
    ctx.moveTo(56, y);
    ctx.lineTo(cw - 56, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#5c462b';
  ctx.lineWidth = 6;
  ctx.strokeRect(20, 20, cw - 40, ch - 40);
  ctx.strokeStyle = 'rgba(92, 70, 43, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, cw - 64, ch - 64);

  ctx.fillStyle = '#6f5534';
  ctx.font = '700 26px "Courier New", Courier, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('AMT FÜR UNERKLÄRLICHES · AKTE H. N.', cw / 2, 74);

  ctx.fillStyle = '#1f150c';
  ctx.font = '900 56px "Courier New", Courier, monospace';
  ctx.fillText('ERMITTLUNGSSTAND', cw / 2, 114);

  ctx.fillStyle = '#2d1e10';
  ctx.fillRect(60, 178, cw - 120, 6);
  ctx.fillRect(60, 190, cw - 120, 2);

  const rows = [
    ['SUCHZIELE', `${status.foundTargets} / ${status.totalTargets}`],
    ['BÄNDE 100%', `${status.booksCompleted} / ${status.booksTotal}`],
    ['TROPHÄEN', `${status.trophiesCollected} / ${status.trophiesTotal}`]
  ];
  let rowY = 264;
  for (const [label, value] of rows) {
    ctx.fillStyle = '#4a3620';
    ctx.font = '700 44px "Courier New", Courier, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 68, rowY);

    ctx.fillStyle = '#1b1108';
    ctx.font = '900 54px Georgia, serif';
    ctx.textAlign = 'right';
    ctx.fillText(value, cw - 68, rowY);

    ctx.strokeStyle = 'rgba(74, 54, 32, 0.25)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(68, rowY + 48);
    ctx.lineTo(cw - 68, rowY + 48);
    ctx.stroke();
    ctx.setLineDash([]);
    rowY += 124;
  }

  const barX = 68;
  const barY = 634;
  const barW = cw - 136;
  const barH = 52;
  ctx.fillStyle = 'rgba(92, 70, 43, 0.18)';
  roundRect(ctx, barX, barY, barW, barH, 26);
  ctx.fill();
  ctx.strokeStyle = '#4d371e';
  ctx.lineWidth = 4;
  ctx.stroke();

  const ratio = Math.max(0, Math.min(1, (status.pct || 0) / 100));
  if (ratio > 0) {
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, '#3d6349');
    grad.addColorStop(1, '#c99b42');
    ctx.fillStyle = grad;
    roundRect(ctx, barX + 4, barY + 4, Math.max(36, (barW - 8) * ratio), barH - 8, 22);
    ctx.fill();
  }
  ctx.fillStyle = ratio > 0.52 ? '#fffaf0' : '#24170c';
  ctx.font = '900 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${status.pct || 0} % AUFGEDECKT`, cw / 2, barY + barH / 2 + 1);

  ctx.fillStyle = '#5c462b';
  ctx.font = '700 28px "Courier New", Courier, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`ARCHIV: ${status.archiveCollected}/${status.archiveTotal}`, 68, 792);

  const stampColor = status.isAllComplete ? '#2d6a4f' : '#9e261c';
  const stampText = status.isAllComplete ? 'ERLEDIGT' : 'IN ARBEIT';
  ctx.save();
  ctx.translate(cw - 248, 792);
  ctx.rotate(-0.14);
  ctx.strokeStyle = stampColor;
  ctx.lineWidth = 10;
  roundRect(ctx, -172, -52, 344, 104, 14);
  ctx.stroke();
  ctx.strokeStyle = stampColor;
  ctx.lineWidth = 3;
  roundRect(ctx, -160, -40, 320, 80, 9);
  ctx.stroke();
  ctx.fillStyle = stampColor;
  ctx.font = '900 50px "Courier New", Courier, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(stampText, 0, 2);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxAnisotropy;

  const g = new THREE.Group();
  g.name = 'Pinboard_StatusCard';
  const paperEdge = new THREE.MeshStandardMaterial({ color: 0xe6dac0, roughness: 0.92 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.005), paperEdge));
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78 })
  );
  face.position.z = 0.0026;
  g.add(face);
  const topTack = new THREE.Mesh(
    new THREE.SphereGeometry(0.0085, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xd5ab59, metalness: 0.72, roughness: 0.28 })
  );
  topTack.position.set(0, height * 0.464, 0.007);
  g.add(topTack);
  const stringPin = new THREE.Mesh(
    new THREE.SphereGeometry(0.0078, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xb82d22, metalness: 0.25, roughness: 0.35 })
  );
  stringPin.position.set(0.16, 0.155, 0.007);
  g.add(stringPin);
  return g;
}

function makeBossDossierCard(cert, width = 0.30, height = 0.25, maxAnisotropy = 4) {
  const cw = 960;
  const ch = 800;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');

  if (cert.unlocked) {
    const bg = ctx.createLinearGradient(0, 0, cw, ch);
    bg.addColorStop(0, '#fff9e6');
    bg.addColorStop(0.5, '#f6e8be');
    bg.addColorStop(1, '#ead296');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = '#9c6f1d';
    ctx.lineWidth = 18;
    ctx.strokeRect(20, 20, cw - 40, ch - 40);
    ctx.strokeStyle = '#4b3310';
    ctx.lineWidth = 4;
    ctx.strokeRect(42, 42, cw - 84, ch - 84);
    ctx.fillStyle = '#6f4c12';
    ctx.font = '800 32px "Courier New", Courier, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('AMTLICHE AUSZEICHNUNG · STAFFEL I', cw / 2, 74);
    ctx.fillStyle = '#241608';
    ctx.font = '900 72px Georgia, serif';
    ctx.fillText('EHREN-URKUNDE', cw / 2, 128);
    ctx.fillStyle = '#b8821c';
    ctx.fillRect(110, 226, cw - 220, 6);
    ctx.fillStyle = '#261708';
    ctx.font = '900 62px Georgia, serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('MECHA-TAUBE 4700', cw / 2, 336);
    ctx.fillStyle = '#2d6a4f';
    roundRect(ctx, 210, 408, cw - 420, 88, 18);
    ctx.fill();
    ctx.strokeStyle = '#f2d58f';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#fff9ee';
    ctx.font = '900 48px sans-serif';
    ctx.fillText('BESIEGT', cw / 2, 454);
    if (cert.bestText) {
      ctx.fillStyle = '#3a2610';
      ctx.font = '800 48px "Courier New", Courier, monospace';
      ctx.fillText(`Bestzeit ${cert.bestText}`, cw / 2, 578);
    }
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.arc(cw - 150, 650, 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f5d487';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.fillStyle = '#fff8eb';
    ctx.font = '900 68px sans-serif';
    ctx.fillText('✓', cw - 150, 654);
    ctx.fillStyle = '#5c3f18';
    ctx.font = '700 28px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('Tippen für große Urkunde ›', 76, 654);
  } else {
    const bg = ctx.createLinearGradient(0, 0, cw, ch);
    bg.addColorStop(0, '#dfc79b');
    bg.addColorStop(0.5, '#d2b483');
    bg.addColorStop(1, '#c3a16e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = '#3d2a18';
    ctx.lineWidth = 10;
    ctx.strokeRect(24, 24, cw - 48, ch - 48);
    ctx.strokeStyle = 'rgba(61, 42, 24, 0.55)';
    ctx.lineWidth = 4;
    ctx.setLineDash([16, 10]);
    ctx.strokeRect(46, 46, cw - 92, ch - 92);
    ctx.setLineDash([]);
    ctx.save();
    ctx.translate(cw / 2, 186);
    ctx.rotate(-0.08);
    ctx.strokeStyle = '#911f1a';
    ctx.lineWidth = 14;
    roundRect(ctx, -310, -68, 620, 136, 16);
    ctx.stroke();
    ctx.strokeStyle = '#911f1a';
    ctx.lineWidth = 4;
    roundRect(ctx, -292, -52, 584, 104, 10);
    ctx.stroke();
    ctx.fillStyle = '#911f1a';
    ctx.font = '900 72px "Courier New", Courier, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VERTRAULICH', 0, 4);
    ctx.restore();
    ctx.fillStyle = '#2d1e12';
    ctx.beginPath();
    ctx.arc(cw / 2, 356, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d5ab59';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#f2cf7e';
    ctx.font = '700 58px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🔒', cw / 2, 358);
    ctx.fillStyle = '#22150a';
    ctx.font = '900 74px Georgia, serif';
    ctx.fillText('AKTE ???', cw / 2, 488);
    ctx.fillStyle = '#402c18';
    ctx.font = '800 38px "Courier New", Courier, monospace';
    ctx.fillText('Geheimes Finale · Staffel I', cw / 2, 578);
    ctx.fillStyle = 'rgba(64, 44, 24, 0.72)';
    ctx.fillRect(140, 636, cw - 280, 4);
    ctx.font = '700 28px Georgia, serif';
    ctx.fillText('Versiegelt bis zum Abschluss', cw / 2, 688);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxAnisotropy;

  const g = new THREE.Group();
  g.name = 'Pinboard_BossDossier';
  const kraftEdge = new THREE.MeshStandardMaterial({ color: cert.unlocked ? 0xd9c28a : 0xb39463, roughness: 0.9 });
  g.add(new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.005), kraftEdge));
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.76 })
  );
  face.position.z = 0.0026;
  g.add(face);
  const tack = new THREE.Mesh(
    new THREE.SphereGeometry(0.0085, 12, 10),
    new THREE.MeshStandardMaterial({ color: cert.unlocked ? 0xd5ab59 : 0xb82d22, metalness: 0.4, roughness: 0.32 })
  );
  tack.position.set(0, height * 0.44, 0.007);
  g.add(tack);
  return g;
}

function makePinboardRedString() {
  const g = new THREE.Group();
  g.name = 'Pinboard_RedString';
  const mat = new THREE.MeshStandardMaterial({ color: 0x8f1d18, roughness: 0.78, metalness: 0.04 });
  const paths = [
    [new THREE.Vector3(2.802, 1.608, -3.64), new THREE.Vector3(2.800, 1.514, -3.662), new THREE.Vector3(2.800, 1.445, -3.685)],
    [new THREE.Vector3(2.802, 1.608, -3.64), new THREE.Vector3(2.799, 1.591, -3.78), new THREE.Vector3(2.800, 1.598, -3.92)]
  ];
  for (const pts of paths) {
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.0022, 8, false), mat));
  }
  return g;
}

function computeTierRowOffsets(count) {
  if (count <= 0) return [];
  if (count === 1) return [0];
  if (count === 2) return [0.105, -0.105];
  if (count === 3) return [0.21, 0, -0.21];
  return [0.285, 0.095, -0.095, -0.285];
}

function computeTierFrontOffsets(count) {
  if (count <= 0) return [];
  if (count === 1) return [0];
  if (count === 2) return [0.19, -0.19];
  if (count === 3) return [0.19, 0, -0.19];
  return [0.38, 0.19, -0.19, -0.38];
}

export function createCollectibles3D({
  scene,
  getAnchorPos,
  maxAnisotropy = 4,
  onSelectItem = () => {},
  onPackLoaded = () => {}
} = {}) {
  const root = new THREE.Group();
  root.name = 'Hub3D_DynamicCollectibles';
  scene.add(root);

  // Two lightweight shadowless interior lights positioned slightly forward to avoid walnut-slat hotspots
  const lightTop = new THREE.PointLight(0xffdfae, 0.48, 2.1, 2.0);
  lightTop.position.set(-1.52, 2.08, -0.68);
  lightTop.castShadow = false;
  const lightMid = new THREE.PointLight(0xffdfae, 0.48, 2.1, 2.0);
  lightMid.position.set(-1.52, 1.24, -0.68);
  lightMid.castShadow = false;
  scene.add(lightTop, lightMid);

  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const s1Templates = new Map();
  const s2Templates = new Map();
  const sharedResources = new Set();
  const canonicalMaterials = new Map();
  const plaqueGeoStd = new THREE.PlaneGeometry(0.094, 0.017);
  const plaqueGeoBoss = new THREE.PlaneGeometry(0.132, 0.020);
  sharedResources.add(plaqueGeoStd);
  sharedResources.add(plaqueGeoBoss);

  let s1Loaded = false;
  let s1Promise = null;
  let s2Loaded = false;
  let s2Promise = null;
  let lastModel = null;
  let disposed = false;
  let vitrineFocused = false;
  let hiddenTrophyId = '';
  let hoveredItemId = '';
  let selectedItemId = '';
  let lightIntensity = 0.48;

  const pickables = []; // { mesh, item, group, baseY }
  const trophyPickMeshes = [];
  const pinboardPickMeshes = [];
  const trophyGroups = new Map(); // item.id -> { group, item }
  const vitrineDecorGroups = [];
  const vitrineBatchGroup = new THREE.Group();
  vitrineBatchGroup.name = 'Hub3D_VitrineMergedBatch';
  let activePlaqueAtlas = null;
  let lastBatchKey = '__init__';

  function disposeDetachedGltf(gltfScene) {
    if (!gltfScene) return;
    const geos = new Set();
    const mats = new Set();
    const texs = new Set();
    gltfScene.traverse((obj) => {
      if (obj.geometry && !sharedResources.has(obj.geometry) && !geos.has(obj.geometry)) {
        geos.add(obj.geometry);
        obj.geometry.dispose?.();
      }
      const list = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of list) {
        if (!m || sharedResources.has(m) || mats.has(m)) continue;
        mats.add(m);
        for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap']) {
          if (m[k] && !sharedResources.has(m[k]) && !texs.has(m[k])) {
            texs.add(m[k]);
            m[k].dispose?.();
          }
        }
        m.dispose?.();
      }
    });
  }

  function getUntexturedMatKey(m) {
    if (!m || !m.isMeshStandardMaterial) return '';
    if (m.map || m.emissiveMap || m.normalMap || m.roughnessMap || m.metalnessMap || m.alphaMap) return '';
    const colorHex = m.color?.getHexString?.() || '';
    const emHex = m.emissive?.getHexString?.() || '';
    return [
      colorHex,
      emHex,
      Number(m.emissiveIntensity ?? 1).toFixed(3),
      Number(m.roughness ?? 1).toFixed(3),
      Number(m.metalness ?? 0).toFixed(3),
      Boolean(m.transparent),
      Number(m.opacity ?? 1).toFixed(3),
      m.side ?? 0
    ].join('|');
  }

  function registerPackTemplates(gltf, targetMap) {
    gltf.scene.traverse((obj) => {
      if (obj.isMesh) {
        if (obj.geometry) sharedResources.add(obj.geometry);
        const origMats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
        const dedupedMats = origMats.map((m) => {
          if (!m) return m;
          const sig = getUntexturedMatKey(m);
          if (sig) {
            const existing = canonicalMaterials.get(sig);
            if (existing && existing !== m) {
              if (!sharedResources.has(m)) m.dispose?.();
              return existing;
            }
            canonicalMaterials.set(sig, m);
          }
          sharedResources.add(m);
          if (typeof m.metalness === 'number') {
            m.envMapIntensity = m.metalness > 0.5 ? 1.15 : 0.72;
          }
          for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap']) {
            if (m[k]) {
              m[k].anisotropy = Math.min(maxAnisotropy, m[k].anisotropy || maxAnisotropy);
              sharedResources.add(m[k]);
            }
          }
          return m;
        });
        obj.material = Array.isArray(obj.material) ? dedupedMats : dedupedMats[0];
      }
      if (obj.name && obj.parent === gltf.scene) {
        targetMap.set(obj.name, obj);
      }
    });
  }

  function ensureS1Loaded() {
    if (s1Promise || disposed) return s1Promise;
    s1Promise = loadGlbAsync(gltfLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.trophiesS1))
      .then((gltf) => {
        if (disposed) {
          disposeDetachedGltf(gltf?.scene);
          return;
        }
        registerPackTemplates(gltf, s1Templates);
        s1Loaded = true;
        if (lastModel) rebuild(lastModel);
        onPackLoaded('s1');
      })
      .catch(() => {
        s1Loaded = false;
        s1Promise = null;
      });
    return s1Promise;
  }

  function ensureS2Loaded() {
    if (s2Promise || disposed) return s2Promise;
    s2Promise = loadGlbAsync(gltfLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.trophiesS2))
      .then((gltf) => {
        if (disposed) {
          disposeDetachedGltf(gltf?.scene);
          return;
        }
        registerPackTemplates(gltf, s2Templates);
        s2Loaded = true;
        if (lastModel) rebuild(lastModel);
        onPackLoaded('s2');
      })
      .catch(() => {
        s2Loaded = false;
        s2Promise = null;
      });
    return s2Promise;
  }

  function clearDynamicGroup(group) {
    const seenGeo = new Set();
    const seenMat = new Set();
    const seenTex = new Set();
    group.traverse((obj) => {
      if (obj.geometry && !sharedResources.has(obj.geometry) && !seenGeo.has(obj.geometry)) {
        seenGeo.add(obj.geometry);
        obj.geometry.dispose?.();
      }
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of mats) {
        if (sharedResources.has(m) || seenMat.has(m)) continue;
        seenMat.add(m);
        for (const k of ['map', 'emissiveMap']) {
          if (m[k] && !sharedResources.has(m[k]) && !seenTex.has(m[k])) {
            seenTex.add(m[k]);
            m[k].dispose?.();
          }
        }
        m.dispose?.();
      }
    });
    group.clear();
  }

  function cloneTemplate(map, name) {
    const src = map.get(name);
    if (!src) return null;
    const c = src.clone(true);
    c.position.set(0, 0, 0);
    c.rotation.set(0, 0, 0);
    c.scale.set(1, 1, 1);
    return c;
  }

  function resolveTrophyMesh(item) {
    if (item.isBoss) {
      return cloneTemplate(s1Templates, item.unlocked ? 'Trophy_mecha_taube' : 'Boss_Shroud');
    }
    if (!item.unlocked) return null;
    if (item.kind === 'book-trophy') {
      const meshName = S1_BOOK_MESH_MAP[item.bookId] || 'Trophy_akte_00';
      return cloneTemplate(s1Templates, meshName);
    }
    if (item.kind === 'loot-trophy') {
      const tid = item.trophyId || String(item.id || '').split(':').pop() || '';
      const meshName = S2_TROPHY_MESH_MAP[tid] || 'Fallback_Lootbox';
      return cloneTemplate(s2Templates, meshName) || cloneTemplate(s2Templates, 'Fallback_Lootbox');
    }
    return null;
  }

  function disposeBatchGroup() {
    const seenMat = new Set();
    vitrineBatchGroup.traverse((obj) => {
      if (obj.geometry && !sharedResources.has(obj.geometry)) {
        obj.geometry.dispose?.();
      }
      if (obj.material?.userData?.isOwnedBatchMaterial && !seenMat.has(obj.material)) {
        seenMat.add(obj.material);
        obj.material.dispose?.();
      }
    });
    vitrineBatchGroup.clear();
  }

  function rebuildVitrineBatch() {
    const excludeSet = new Set();
    if (hiddenTrophyId) excludeSet.add(hiddenTrophyId);
    if (selectedItemId && trophyGroups.has(selectedItemId)) excludeSet.add(selectedItemId);
    if (hoveredItemId && trophyGroups.has(hoveredItemId)) excludeSet.add(hoveredItemId);
    const batchKey = [...excludeSet].sort().join('|');
    if (batchKey === lastBatchKey && vitrineBatchGroup.parent === root) return;
    lastBatchKey = batchKey;

    disposeBatchGroup();
    if (vitrineBatchGroup.parent !== root) root.add(vitrineBatchGroup);
    root.updateMatrixWorld(true);

    const staticMeshes = [];
    for (const decor of vitrineDecorGroups) {
      decor.visible = false;
      decor.traverse((child) => {
        if (child.isMesh) staticMeshes.push(child);
      });
    }
    for (const [tid, entry] of trophyGroups.entries()) {
      const isHidden = tid === hiddenTrophyId;
      const isActive = !isHidden && (tid === selectedItemId || tid === hoveredItemId);
      if (isHidden) {
        entry.group.visible = false;
        continue;
      }
      if (isActive) {
        entry.group.visible = true;
        continue;
      }
      entry.group.position.y = entry.baseY;
      entry.group.scale.setScalar(1.0);
      entry.group.updateMatrixWorld(true);
      entry.group.visible = false;
      entry.group.traverse((child) => {
        if (child.isMesh) staticMeshes.push(child);
      });
    }

    if (staticMeshes.length > 0) {
      const merged = buildMergedMeshesByMaterial(staticMeshes, {
        namePrefix: 'VitrineBatch',
        bucketUntexturedByPbr: true
      });
      for (const m of merged) vitrineBatchGroup.add(m);
    }
  }

  function makeSlotGroup(item, { isBossSlot = false, isHeroScale = false } = {}) {
    const g = new THREE.Group();
    g.name = `Trophy3D_${item.id}`;
    g.rotation.y = Math.PI; // Vitrine opens toward -Z in Three.js!

    const pedName = isBossSlot ? 'Pedestal_Boss' : 'Pedestal_Base';
    const ped = cloneTemplate(s1Templates, pedName);
    const pedTopY = isBossSlot ? PEDESTAL_BOSS_TOP_Y : PEDESTAL_BASE_TOP_Y;
    const plaqueFrontZ = isBossSlot ? 0.0668 : (isHeroScale ? 0.0522 : 0.0475);
    if (ped) {
      if (isHeroScale && !isBossSlot) ped.scale.set(1.10, 1.0, 1.10);
      g.add(ped);
    }

    const figure = resolveTrophyMesh(item);
    if (figure) {
      figure.position.y = pedTopY + PEDESTAL_TOP_EPSILON;
      g.add(figure);
    }

    const plaqueLabel = item.unlocked
      ? (item.isBoss ? 'MECHA-TAUBE 4700' : item.title)
      : (item.isBoss ? '🔒 ???' : (item.kind === 'book-trophy' ? (item.subtitle?.split('·')[0]?.trim() || item.title) : '?'));
    const plaqueGeo = activePlaqueAtlas.allocatePlaqueGeometry(
      isBossSlot ? plaqueGeoBoss : plaqueGeoStd,
      plaqueLabel,
      item.unlocked
    );
    const plaque = new THREE.Mesh(plaqueGeo, activePlaqueAtlas.mat);
    plaque.userData.isDynamicSlotMesh = true;
    plaque.position.set(0, isBossSlot ? 0.014 : 0.0115, plaqueFrontZ);
    g.add(plaque);

    if (item.id === hiddenTrophyId) g.visible = false;
    return g;
  }

  function registerPickable(group, item, baseY) {
    if (item.category === 'trophy') {
      trophyGroups.set(item.id, { group, item, baseY });
    }
    const targetBucket = item.category === 'trophy' ? trophyPickMeshes : pinboardPickMeshes;
    group.traverse((child) => {
      if (child.isMesh) {
        child.userData.collectibleId = item.id;
        pickables.push({ mesh: child, item, group, baseY });
        targetBucket.push(child);
      }
    });
  }

  function rebuild(model) {
    if (disposed) return;
    lastModel = model;
    disposeBatchGroup();
    clearDynamicGroup(root);
    activePlaqueAtlas?.dispose?.();
    activePlaqueAtlas = null;
    vitrineDecorGroups.length = 0;
    lastBatchKey = '__init__';
    pickables.length = 0;
    trophyPickMeshes.length = 0;
    pinboardPickMeshes.length = 0;
    trophyGroups.clear();
    if (!model) return;

    ensureS1Loaded();
    const hasSeason2 = (model.trophies || []).some((t) => Number(t.season) >= 2);
    if (hasSeason2) ensureS2Loaded();
    activePlaqueAtlas = createPlaqueAtlas((model.trophies || []).length, maxAnisotropy);

    const tiersMap = new Map();
    for (let i = 0; i < 4; i += 1) tiersMap.set(i, []);
    for (const t of model.trophies || []) {
      const k = Math.max(0, Math.min(3, Number(t.tier) || 0));
      tiersMap.get(k).push(t);
    }

    for (let tierIdx = 0; tierIdx < 4; tierIdx += 1) {
      const anchor = getAnchorPos?.(`Anchor_Vitrine_Tier${tierIdx}`) || DEFAULT_VITRINE_TIERS[tierIdx];
      const items = tiersMap.get(tierIdx) || [];

      if (tierIdx === 0) {
        if (!items.length) continue;
        const bossItem = items.find((x) => x.isBoss) || null;
        const others = items.filter((x) => !x.isBoss);
        const arranged = bossItem ? [...others.slice(0, 2), bossItem, ...others.slice(2)] : others;
        const span = Math.min(0.675, Math.max(0.24, (arranged.length - 1) * 0.225));
        arranged.forEach((item, idx) => {
          const obj = makeSlotGroup(item, { isBossSlot: Boolean(item.isBoss), isHeroScale: true });
          const x = arranged.length === 1 ? anchor.x : (anchor.x + span / 2 - (idx / (arranged.length - 1)) * span);
          const z = anchor.z + (item.isBoss ? -0.012 : 0.0);
          const y = anchor.y + SHELF_GLASS_EPSILON;
          obj.position.set(x, y, z);
          root.add(obj);
          registerPickable(obj, item, y);
        });
      } else if (items.length === 0) {
        // Empty future tier: archival linen/taupe boxes + "Reserviert · Neue Akten" plaque
        const decor = cloneTemplate(s1Templates, 'Reserved_Tier_Decor');
        if (decor) {
          decor.rotation.y = Math.PI;
          decor.position.set(anchor.x, anchor.y + SHELF_GLASS_EPSILON, anchor.z);
          root.add(decor);
          vitrineDecorGroups.push(decor);
        }
      } else {
        // Occupied tier 2-4: slim 2-step walnut/brass riser (back 4 elevated, front 4 staggered)
        const riser = cloneTemplate(s1Templates, 'Vitrine_Riser_Tier');
        if (riser) {
          riser.rotation.y = Math.PI;
          riser.position.set(anchor.x, anchor.y + SHELF_GLASS_EPSILON, anchor.z + RISER_Z_OFFSET);
          root.add(riser);
          vitrineDecorGroups.push(riser);
        }
        const backItems = items.slice(0, 4);
        const frontItems = items.slice(4, 8);
        const backOffsets = computeTierRowOffsets(backItems.length);
        const frontOffsets = computeTierFrontOffsets(frontItems.length);
        backItems.forEach((item, idx) => {
          const obj = makeSlotGroup(item);
          const y = anchor.y + SHELF_GLASS_EPSILON + RISER_TOP_Y + RISER_SURFACE_EPSILON;
          obj.position.set(anchor.x + backOffsets[idx], y, anchor.z + RISER_Z_OFFSET);
          root.add(obj);
          registerPickable(obj, item, y);
        });
        frontItems.forEach((item, idx) => {
          const obj = makeSlotGroup(item);
          const y = anchor.y + SHELF_GLASS_EPSILON;
          obj.position.set(anchor.x + frontOffsets[idx], y, anchor.z + FRONT_ROW_Z_OFFSET);
          root.add(obj);
          registerPickable(obj, item, y);
        });
      }
    }

    // Investigation Cork Pinboard (unchanged visual layout)
    const pinX = 2.807;
    if (model.pinboard?.statusCard) {
      const statusCard = makeInvestigationStatusCard(model.pinboard.statusCard, 0.40, 0.36, maxAnisotropy);
      statusCard.rotation.order = 'YXZ';
      statusCard.rotation.y = -Math.PI / 2;
      statusCard.rotation.z = -0.018;
      statusCard.position.set(pinX, 1.445, -4.08);
      root.add(statusCard);
      registerPickable(statusCard, model.pinboard.statusCard, statusCard.position.y);
    }

    const certs = model.pinboard?.certificates || [];
    const bossCert = certs.find((c) => c.isBoss) || null;
    if (bossCert) {
      const bossCard = makeBossDossierCard(bossCert, 0.30, 0.25, maxAnisotropy);
      bossCard.rotation.order = 'YXZ';
      bossCard.rotation.y = -Math.PI / 2;
      bossCard.rotation.z = 0.024;
      bossCard.position.set(pinX, 1.335, -3.685);
      root.add(bossCard);
      registerPickable(bossCard, bossCert, bossCard.position.y);
    }
    if (model.pinboard?.statusCard || bossCert) {
      root.add(makePinboardRedString());
    }
    rebuildVitrineBatch();
  }

  function getCandidatesForStation(activeStation) {
    const src = activeStation === 'vitrine'
      ? trophyPickMeshes
      : activeStation === 'desk'
        ? pinboardPickMeshes
        : null;
    if (!src || !src.length) return null;
    return activeStation === 'vitrine'
      ? src.filter((m) => m.userData.collectibleId !== hiddenTrophyId)
      : src;
  }

  function handlePointerMove(raycaster, activeStation) {
    const candidates = getCandidatesForStation(activeStation);
    if (!candidates || !candidates.length) {
      if (hoveredItemId) {
        hoveredItemId = '';
        rebuildVitrineBatch();
      }
      return false;
    }
    const hits = raycaster.intersectObjects(candidates, false);
    const nextHover = hits.length > 0 ? hits[0].object.userData.collectibleId || '' : '';
    if (nextHover !== hoveredItemId) {
      hoveredItemId = nextHover;
      rebuildVitrineBatch();
    }
    return Boolean(hoveredItemId);
  }

  function handlePointerTap(raycaster, activeStation) {
    const candidates = getCandidatesForStation(activeStation);
    if (!candidates || !candidates.length) return false;
    const hits = raycaster.intersectObjects(candidates, false);
    if (!hits.length) {
      if (selectedItemId) {
        selectedItemId = '';
        rebuildVitrineBatch();
      }
      return false;
    }
    const id = hits[0].object.userData.collectibleId;
    const hit = pickables.find((p) => p.item.id === id);
    if (!hit) return false;
    selectedItemId = id;
    rebuildVitrineBatch();
    onSelectItem(hit.item, hit.group);
    return true;
  }

  function setHiddenTrophyId(id) {
    hiddenTrophyId = String(id || '');
    rebuildVitrineBatch();
  }

  function getTrophyEntry(id) {
    return trophyGroups.get(String(id || '')) || null;
  }

  function getVitrineSummary() {
    const tiers = [0, 1, 2, 3].map((idx) => (lastModel?.trophies || []).filter((t) => (Number(t.tier) || 0) === idx).length);
    return {
      s1Loaded,
      s2Loaded,
      tierCounts: tiers,
      reservedTiers: tiers.slice(1).filter((c) => c === 0).length + (tiers[0] === 0 ? 1 : 0),
      hiddenTrophyId,
      lightIntensity: Number(lightIntensity.toFixed(2)),
      trophyCount: trophyGroups.size
    };
  }

  function update(dt) {
    const targetLight = vitrineFocused ? 0.92 : 0.48;
    const lk = 1 - Math.exp(-dt * 6);
    lightIntensity += (targetLight - lightIntensity) * lk;
    lightTop.intensity = lightIntensity;
    lightMid.intensity = lightIntensity;

    const seen = new Set();
    const k = 1 - Math.exp(-dt * 12);
    for (const p of pickables) {
      if (seen.has(p.group)) continue;
      seen.add(p.group);
      const isActive = p.item.id === selectedItemId || p.item.id === hoveredItemId;
      const lift = p.item.category === 'trophy' ? (isActive ? 0.014 : 0) : 0;
      p.group.position.y += (p.baseY + lift - p.group.position.y) * k;
      const targetScale = isActive ? 1.04 : 1.0;
      const s = p.group.scale.x + (targetScale - p.group.scale.x) * k;
      p.group.scale.setScalar(s);
    }
  }

  function clearSelection() {
    const hadSel = Boolean(selectedItemId || hoveredItemId);
    selectedItemId = '';
    hoveredItemId = '';
    if (hadSel && !disposed) {
      for (const p of pickables) {
        if (p.item.category === 'trophy') {
          p.group.position.y = p.baseY;
          p.group.scale.setScalar(1.0);
        }
      }
      rebuildVitrineBatch();
    }
  }

  function dispose() {
    disposed = true;
    clearSelection();
    disposeBatchGroup();
    clearDynamicGroup(root);
    activePlaqueAtlas?.dispose?.();
    activePlaqueAtlas = null;
    vitrineDecorGroups.length = 0;
    scene.remove(root);
    scene.remove(lightTop, lightMid);
    lightTop.dispose?.();
    lightMid.dispose?.();
    for (const res of sharedResources) {
      res.dispose?.();
    }
    sharedResources.clear();
    canonicalMaterials.clear();
    s1Templates.clear();
    s2Templates.clear();
    trophyGroups.clear();
    pickables.length = 0;
    trophyPickMeshes.length = 0;
    pinboardPickMeshes.length = 0;
  }

  return {
    rebuild,
    handlePointerMove,
    handlePointerTap,
    clearSelection,
    setVitrineFocus: (focused) => { vitrineFocused = Boolean(focused); },
    setHiddenTrophyId,
    getTrophyEntry,
    getVitrineSummary,
    update,
    dispose
  };
}
