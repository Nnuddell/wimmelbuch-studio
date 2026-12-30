import * as THREE from 'three';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { createTwoTapSkipGuard } from './intro-comic.js';
import { escapeHtml } from './utils/html.js';
import { withAssetVersion } from './updates.js';

export const HUB3D_ASSETS = Object.freeze({
  glb: './assets/room-hub/apartment-hub.glb',
  lmArchMain: './assets/room-hub/hub-lm-arch-main.webp',
  lmArchTrim: './assets/room-hub/hub-lm-arch-trim.webp',
  lmFurnHero: './assets/room-hub/hub-lm-furn-hero.webp',
  lmFurnProps: './assets/room-hub/hub-lm-furn-props.webp',
  envRoomHdr: './assets/room-hub/hub-env-room-hdr.webp',
  envSunset: './assets/room-hub/hub-env-sunset.webp'
});

export const HUB3D_HUB_ORIGIN = Object.freeze({ x: 0.0, y: 1.28, z: -0.5 });
export const HUB3D_HUB_TARGET = Object.freeze({ x: 0.0, y: 1.22, z: -4.97 });

function resolveHub3dAssetUrl(rel) {
  const versions = typeof window !== 'undefined' ? window.__WIMMEL_MEDIA_VERSIONS__ : null;
  return versions?.[rel] ? withAssetVersion(rel, versions[rel]) : rel;
}

export const HUB3D_LM_SCALE = 6.0;
export const HUB3D_LM_INTENSITY = HUB3D_LM_SCALE * Math.PI;
export const HUB3D_ROOM_HDR_MAX = 32.0;
export const HUB3D_SKY_HDR_MAX = 8.0;

const LIGHTMAP_ONLY_MAPS_CHUNK = THREE.ShaderChunk.lights_fragment_maps.replace(
  'irradiance += getIBLIrradiance( geometryNormal );',
  '/* Cycles lightMap already contains 100% direct + indirect diffuse */'
);

const LIGHTMAP_SPECULAR_ONLY_AO_CHUNK = THREE.ShaderChunk.aomap_fragment
  .replace(
    'reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion( ambientOcclusion, material.diffuseContribution );',
    '/* Cycles lightMap already contains diffuse occlusion */'
  )
  .replace(
    'reflectedLight.indirectDiffuse *= ambientOcclusion;',
    '/* Cycles lightMap already contains diffuse occlusion */'
  );

function applyLightmapOnlyIblPatch(mat) {
  if (!mat) return;
  const patchMaps = LIGHTMAP_ONLY_MAPS_CHUNK !== THREE.ShaderChunk.lights_fragment_maps;
  const patchAo = LIGHTMAP_SPECULAR_ONLY_AO_CHUNK !== THREE.ShaderChunk.aomap_fragment;
  if (!patchMaps && !patchAo) return;
  mat.onBeforeCompile = (shader) => {
    if (patchMaps) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_maps>',
        LIGHTMAP_ONLY_MAPS_CHUNK
      );
    }
    if (patchAo) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <aomap_fragment>',
        LIGHTMAP_SPECULAR_ONLY_AO_CHUNK
      );
    }
  };
  mat.customProgramCacheKey = () => 'hub3d_lm_no_ibl_diff_spec_ao_v2';
}

const FOLIAGE_MAT_RE = /potted_plant|pachira|calathea|fern|anthurium|cannabis|leaf|leaves|foliage/i;
const FOLIAGE_EXCL_RE = /(?:^|[^a-z])pot(?:$|[^a-z])|soil|dirt|bark|trunk|stem|wood|basket|pebble|vase/i;

export const HUB3D_STATIONS = Object.freeze([
  Object.freeze({
    id: 'shelf',
    label: 'Bücherregal',
    icon: '📚',
    anchor: 'Anchor_Cam_Shelf',
    targetAnchor: 'Anchor_Cam_Shelf_Target',
    hotspotAnchor: 'Anchor_Hotspot_Shelf',
    durationMs: 2200
  }),
  Object.freeze({
    id: 'desk',
    label: 'Sammel-Ecke',
    icon: '🏆',
    anchor: 'Anchor_Cam_Desk',
    targetAnchor: 'Anchor_Cam_Desk_Target',
    hotspotAnchor: 'Anchor_Hotspot_Desk',
    durationMs: 2350
  }),
  Object.freeze({
    id: 'bar',
    label: 'Optionen',
    icon: '⚙️',
    anchor: 'Anchor_Cam_Bar',
    targetAnchor: 'Anchor_Cam_Bar_Target',
    hotspotAnchor: 'Anchor_Hotspot_Bar',
    durationMs: 2250
  }),
  Object.freeze({
    id: 'chair',
    label: 'Cloud-Sessel',
    icon: '🛋️',
    anchor: 'Anchor_Cam_Chair',
    targetAnchor: 'Anchor_Cam_Chair_Target',
    hotspotAnchor: null,
    durationMs: 2600
  })
]);

const STATION_MAP = new Map(HUB3D_STATIONS.map((s) => [s.id, s]));

export function isWebGlAvailable() {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch {
    return false;
  }
}

export function isHub3dRequested(search = typeof window !== 'undefined' ? window.location.search : '') {
  try {
    return new URLSearchParams(search).get('hub3d') === '1';
  } catch {
    return false;
  }
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

function easeInOutQuart(t) {
  return t < 0.5 ? 8 * t * t * t * t : 1 - ((-2 * t + 2) ** 4) / 2;
}

function easeOutCubic(t) {
  return 1 - ((1 - t) ** 3);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function disposeSceneResources(scene, renderer, pmrem) {
  const seenMats = new Set();
  const seenGeos = new Set();
  const seenTex = new Set();
  scene.traverse((obj) => {
    if (obj.geometry && !seenGeos.has(obj.geometry)) {
      seenGeos.add(obj.geometry);
      obj.geometry.dispose?.();
    }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      if (seenMats.has(m)) continue;
      seenMats.add(m);
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'lightMap', 'aoMap', 'alphaMap']) {
        if (m[k] && !seenTex.has(m[k])) {
          seenTex.add(m[k]);
          m[k].dispose?.();
        }
      }
      m.dispose?.();
    }
  });
  pmrem?.dispose?.();
  renderer?.dispose?.();
}

function getCameraFov(width, height) {
  return height > width ? 68 : 52;
}

function makePose(pos, target) {
  const m = new THREE.Matrix4().lookAt(pos, target, new THREE.Vector3(0, 1, 0));
  const quat = new THREE.Quaternion().setFromRotationMatrix(m);
  return { pos: pos.clone(), target: target.clone(), quat };
}

function loadTextureAsync(loader, url, { flipY = false, colorSpace = THREE.SRGBColorSpace, channel = 0, clampEdges = false } = {}) {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.flipY = flipY;
        tex.colorSpace = colorSpace;
        tex.channel = channel;
        if (clampEdges) {
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
        }
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      (err) => reject(err)
    );
  });
}

function loadGlbAsync(loader, url) {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, undefined, reject);
  });
}

const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);

function floatToHalf(val) {
  _f32[0] = val;
  const x = _u32[0];
  let bits = (x >> 16) & 0x8000;
  let m = (x >> 12) & 0x07ff;
  const e = (x >> 23) & 0xff;
  if (e < 103) return bits;
  if (e > 142) {
    bits |= 0x7c00;
    bits |= ((e === 255 ? 0 : 1) && (x & 0x007fffff)) ? 1 : 0;
    return bits;
  }
  if (e < 113) {
    m |= 0x0800;
    bits |= (m >> (114 - e)) + ((m >> (113 - e)) & 1);
    return bits;
  }
  bits |= ((e - 112) << 10) | (m >> 1);
  bits += m & 1;
  return bits;
}

function loadHdrWebpEnvTexture(url, hdrMax = HUB3D_ROOM_HDR_MAX) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const bytes = ctx.getImageData(0, 0, w, h).data;
        const halfs = new Uint16Array(w * h * 4);
        for (let i = 0; i < w * h * 4; i += 4) {
          halfs[i] = floatToHalf(((bytes[i] / 255) ** 2.4) * hdrMax);
          halfs[i + 1] = floatToHalf(((bytes[i + 1] / 255) ** 2.4) * hdrMax);
          halfs[i + 2] = floatToHalf(((bytes[i + 2] / 255) ** 2.4) * hdrMax);
          halfs[i + 3] = 0x3c00;
        }
        const tex = new THREE.DataTexture(halfs, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
        tex.colorSpace = THREE.LinearSRGBColorSpace;
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.flipY = true;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        resolve(tex);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

function computeTightIndexedBounds(geo) {
  const idx = geo?.index;
  const pos = geo?.attributes?.position;
  if (!idx || !pos || idx.count === 0) return;
  const arr = idx.array;
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < arr.length; i += 1) {
    const vi = arr[i];
    const x = pos.getX(vi);
    const y = pos.getY(vi);
    const z = pos.getZ(vi);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) return;
  const box = new THREE.Box3(
    new THREE.Vector3(minX, minY, minZ),
    new THREE.Vector3(maxX, maxY, maxZ)
  );
  const center = box.getCenter(new THREE.Vector3());
  let maxR2 = 0;
  for (let i = 0; i < arr.length; i += 1) {
    const vi = arr[i];
    const dx = pos.getX(vi) - center.x;
    const dy = pos.getY(vi) - center.y;
    const dz = pos.getZ(vi) - center.z;
    const r2 = dx * dx + dy * dy + dz * dz;
    if (r2 > maxR2) maxR2 = r2;
  }
  geo.boundingBox = box;
  geo.boundingSphere = new THREE.Sphere(center, Math.sqrt(maxR2));
}

function computeEnvMapIntensity(mat, variant) {
  const name = String(mat?.name || '');
  if (name.startsWith('Mat_WindowGlass')) return 2.4;
  if (name.startsWith('Mat_MirrorGlass') || (Number(mat?.metalness) || 0) > 0.5) return 1.45;
  if (name.startsWith('Mat_ClearAcrylic') || name.startsWith('Mat_MagnifierGlass')) return 1.85;
  if (variant === 'dyn' && FOLIAGE_MAT_RE.test(name) && !FOLIAGE_EXCL_RE.test(name)) return 1.35;
  if (variant === 'dyn') return 0.90;
  if (name.startsWith('Mat_HerringboneOak')) return 2.6;
  if (/^Mat_(CognacLeather|WarmOak|DarkWalnut)/.test(name)) return 2.2;
  if (/^Mat_(DoorWhite|TrimWhite|Ceramic|Typewriter|BankerGreenGlass|Vinyl|CoffeeLiquid|Sunglasses|Easter|Thermos)/.test(name)) return 1.75;
  if ((Number(mat?.clearcoat) || 0) > 0.05 || ((Number(mat?.roughness) || 1) < 0.45 && !mat?.roughnessMap)) return 1.40;
  return 0.32;
}

function createCoffeeSteam(scene, anchors) {
  const origins = [];
  for (const a of anchors) {
    if (a) origins.push(a.clone());
  }
  if (!origins.length) return null;
  const perMug = 9;
  const count = origins.length * perMug;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const mugIdx = new Uint8Array(count);
  for (let m = 0; m < origins.length; m += 1) {
    for (let k = 0; k < perMug; k += 1) {
      const i = m * perMug + k;
      mugIdx[i] = m;
      phases[i] = k / perMug;
      positions[i * 3] = origins[m].x;
      positions[i * 3 + 1] = origins[m].y + phases[i] * 0.16;
      positions[i * 3 + 2] = origins[m].z;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const c = document.createElement('canvas');
  c.width = 48;
  c.height = 48;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
  grad.addColorStop(0, 'rgba(255, 248, 236, 0.72)');
  grad.addColorStop(0.45, 'rgba(255, 244, 226, 0.28)');
  grad.addColorStop(1, 'rgba(255, 244, 226, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 48, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.PointsMaterial({
    map: tex,
    size: 0.085,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.NormalBlending,
    sizeAttenuation: true
  });
  const pts = new THREE.Points(geo, mat);
  pts.name = 'Coffee_Steam_Points';
  pts.frustumCulled = false;
  scene.add(pts);
  return { pts, geo, mat, tex, origins, phases, mugIdx, count };
}

function createPlanarMirror(mirrorMesh) {
  const mirrorRT = new THREE.WebGLRenderTarget(512, 512, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter
  });
  const textureMatrix = new THREE.Matrix4();
  const mirrorMat = new THREE.ShaderMaterial({
    name: 'Mat_PlanarHallMirror',
    uniforms: {
      tDiffuse: { value: mirrorRT.texture },
      textureMatrix: { value: textureMatrix },
      tint: { value: new THREE.Color(0.92, 0.91, 0.89) }
    },
    vertexShader: `
      uniform mat4 textureMatrix;
      varying vec4 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vUv = textureMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform vec3 tint;
      varying vec4 vUv;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vec4 proj = texture2DProj(tDiffuse, vUv);
        vec3 vDir = normalize(cameraPosition - vWorldPos);
        float ndotv = clamp(abs(dot(normalize(vWorldNormal), vDir)), 0.0, 1.0);
        float fresnel = 0.08 + 0.92 * pow(1.0 - ndotv, 4.0);
        vec3 col = proj.rgb * mix(tint, vec3(1.0), fresnel * 0.25);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  mirrorMesh.material = mirrorMat;
  mirrorMesh.updateWorldMatrix(true, false);
  const box = new THREE.Box3().setFromObject(mirrorMesh);
  const mirrorPos = box.getCenter(new THREE.Vector3());
  const normal = new THREE.Vector3(-1, 0, 0);
  const virtualCamera = new THREE.PerspectiveCamera();
  const mirrorPlane = new THREE.Plane();
  const reflectorWorldPosition = new THREE.Vector3();
  const cameraWorldPosition = new THREE.Vector3();
  const rotationMatrix = new THREE.Matrix4();
  const lookAtPosition = new THREE.Vector3(0, 0, -1);
  const clipPlane = new THREE.Vector4();
  const view = new THREE.Vector3();
  const target = new THREE.Vector3();
  const q = new THREE.Vector4();
  const frustum = new THREE.Frustum();
  const projScreenMatrix = new THREE.Matrix4();

  function update(renderer, scene, camera) {
    mirrorMesh.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    reflectorWorldPosition.copy(mirrorPos);
    cameraWorldPosition.setFromMatrixPosition(camera.matrixWorld);
    if (cameraWorldPosition.z > 2.38) return false;
    if (cameraWorldPosition.x >= reflectorWorldPosition.x - 0.04) return false;
    if (cameraWorldPosition.distanceTo(reflectorWorldPosition) > 6.5) return false;
    projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreenMatrix);
    if (!frustum.intersectsBox(box)) return false;

    view.subVectors(reflectorWorldPosition, cameraWorldPosition);
    if (view.dot(normal) > 0) return false;
    view.reflect(normal).negate();
    view.add(reflectorWorldPosition);

    rotationMatrix.extractRotation(camera.matrixWorld);
    lookAtPosition.set(0, 0, -1).applyMatrix4(rotationMatrix).add(cameraWorldPosition);
    target.subVectors(reflectorWorldPosition, lookAtPosition);
    target.reflect(normal).negate().add(reflectorWorldPosition);

    virtualCamera.position.copy(view);
    virtualCamera.up.set(0, 1, 0).applyMatrix4(rotationMatrix).reflect(normal);
    virtualCamera.lookAt(target);
    virtualCamera.far = camera.far;
    virtualCamera.near = camera.near;
    virtualCamera.fov = camera.fov;
    virtualCamera.aspect = camera.aspect;
    virtualCamera.updateMatrixWorld();
    virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

    textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    textureMatrix.multiply(virtualCamera.projectionMatrix);
    textureMatrix.multiply(virtualCamera.matrixWorldInverse);
    textureMatrix.multiply(mirrorMesh.matrixWorld);

    mirrorPlane.setFromNormalAndCoplanarPoint(normal, reflectorWorldPosition);
    mirrorPlane.applyMatrix4(virtualCamera.matrixWorldInverse);
    clipPlane.set(mirrorPlane.normal.x, mirrorPlane.normal.y, mirrorPlane.normal.z, mirrorPlane.constant);
    const projectionMatrix = virtualCamera.projectionMatrix;
    q.x = (Math.sign(clipPlane.x) + projectionMatrix.elements[8]) / projectionMatrix.elements[0];
    q.y = (Math.sign(clipPlane.y) + projectionMatrix.elements[9]) / projectionMatrix.elements[5];
    q.z = -1.0;
    q.w = (1.0 + projectionMatrix.elements[10]) / projectionMatrix.elements[14];
    clipPlane.multiplyScalar(2.0 / clipPlane.dot(q));
    projectionMatrix.elements[2] = clipPlane.x;
    projectionMatrix.elements[6] = clipPlane.y;
    projectionMatrix.elements[10] = clipPlane.z + 1.0 - 0.004;
    projectionMatrix.elements[14] = clipPlane.w;

    const prevRT = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    mirrorMesh.visible = false;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(mirrorRT);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, virtualCamera);
    renderer.xr.enabled = prevXr;
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    renderer.setRenderTarget(prevRT);
    mirrorMesh.visible = true;
    return true;
  }

  return {
    update,
    dispose: () => {
      mirrorRT.dispose();
      mirrorMat.dispose();
    }
  };
}

function createSunDustMotes(scene) {
  const count = 55;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const baseX = new Float32Array(count);
  const baseY = new Float32Array(count);
  let seed = 4219;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i += 1) {
    const x = -2.3 + rand() * 2.1;
    const y = 0.55 + rand() * 1.8;
    const z = -3.7 + rand() * 2.8;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    baseX[i] = x;
    baseY[i] = y;
    phases[i] = rand() * Math.PI * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255, 224, 152, 1)');
  grad.addColorStop(0.45, 'rgba(255, 198, 112, 0.55)');
  grad.addColorStop(1, 'rgba(255, 180, 88, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.PointsMaterial({
    map: tex,
    size: 0.015,
    transparent: true,
    opacity: 0.20,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true
  });
  const pts = new THREE.Points(geo, mat);
  pts.name = 'GoldenHour_DustMotes';
  pts.frustumCulled = false;
  scene.add(pts);
  return { pts, geo, phases, baseX, baseY, count };
}

export function createApartmentHub3D({
  stageEl = null,
  onExit = () => {},
  onStationChange = () => {},
  onReady = () => {},
  onError = () => {}
} = {}) {
  if (!stageEl || !isWebGlAvailable()) {
    onError(new Error('WebGL nicht verfügbar.'));
    return null;
  }

  const canvasHost = stageEl.querySelector('#hub3d-canvas-host') || stageEl;
  const doorEl = stageEl.querySelector('#hub3d-door-overlay');
  const enterBtn = stageEl.querySelector('#btn-hub3d-enter');
  const directBtn = stageEl.querySelector('#btn-hub3d-direct');
  const backHubBtn = stageEl.querySelector('#btn-hub3d-back');
  const chairDemoBtn = stageEl.querySelector('#btn-hub3d-chair');
  const exitBtn = stageEl.querySelector('#btn-hub3d-exit');
  const hotspotLayer = stageEl.querySelector('#hub3d-hotspots');
  const dockEl = stageEl.querySelector('#hub3d-dock');
  const statusEl = stageEl.querySelector('#hub3d-loading');
  const perfEl = stageEl.querySelector('#hub3d-perf');
  const skipHintEl = stageEl.querySelector('#hub3d-skip-hint');

  let disposed = false;
  let rafId = 0;
  let mode = 'loading'; // 'loading' | 'door' | 'intro' | 'outro' | 'hub' | 'travel' | 'station'
  let activeStation = 'hub';
  let introStartAt = 0;
  let outroStartAt = 0;
  let skipHintTimer = 0;
  const skipGuard = createTwoTapSkipGuard({ windowMs: 2600 });

  // Orbit look state for 360 hub (YXZ yaw/pitch)
  let hubOrigin = new THREE.Vector3(HUB3D_HUB_ORIGIN.x, HUB3D_HUB_ORIGIN.y, HUB3D_HUB_ORIGIN.z);
  let targetYaw = 0;
  let targetPitch = -0.02;
  let curYaw = 0;
  let curPitch = -0.02;
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragMoved = 0;

  // Transition state
  let travelFromPos = new THREE.Vector3();
  let travelFromQuat = new THREE.Quaternion();
  let travelToPos = new THREE.Vector3();
  let travelToQuat = new THREE.Quaternion();
  let travelStartAt = 0;
  let travelDurMs = 1200;
  let travelTargetStation = 'hub';

  // Performance counter
  let fpsFrames = 0;
  let fpsLastAt = performance.now();
  let lastFps = 0;
  let loadTimeMs = 0;
  let lastFrameAt = performance.now();

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 0.84;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.domElement.className = 'hub3d-canvas';
  canvasHost.innerHTML = '';
  canvasHost.appendChild(renderer.domElement);

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x201812);
  const dustMotes = createSunDustMotes(scene);
  const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.08, 60);
  camera.rotation.order = 'YXZ';

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  // Named scene nodes filled after GLB load
  const anchors = new Map();
  let doorPivot = null;
  let handlePivot = null;
  let handleLever = null;
  let heroMug = null;
  let heroMugBasePos = null;
  let heroMugBaseRot = null;
  let turntablePlatter = null;
  let turntableVinyl = null;
  let planarMirror = null;
  let coffeeSteam = null;
  let introSpline = null;
  let introTargetSpline = null;
  let introTargets = [];
  let outroSpline = null;
  let outroStartPos = new THREE.Vector3();
  let outroDoorPos = new THREE.Vector3(0, 1.24, 4.16);
  let outroDoorTgt = new THREE.Vector3(0, 1.18, 2.40);
  let outroEndQuat = new THREE.Quaternion();
  const candleFlames = [];
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const hotspotButtons = new Map();
  const projVec = new THREE.Vector3();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  function setLoading(text, hidden = false) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.classList.toggle('hidden', hidden);
  }

  function resize() {
    if (disposed) return;
    const rect = stageEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || window.innerHeight));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = getCameraFov(w, h);
    camera.updateProjectionMatrix();
  }

  function getWorldPos(name, fallback) {
    const obj = anchors.get(name);
    if (!obj) return fallback.clone();
    const v = new THREE.Vector3();
    obj.getWorldPosition(v);
    return v;
  }

  function updateUiChrome() {
    const inHub = mode === 'hub';
    const inStation = mode === 'station';
    doorEl?.classList.toggle('hidden', mode !== 'door');
    dockEl?.classList.toggle('hidden', !inHub && !inStation && mode !== 'travel');
    backHubBtn?.classList.toggle('hidden', !inStation);
    chairDemoBtn?.classList.toggle('hidden', !(inStation && activeStation === 'shelf'));
    hotspotLayer?.classList.toggle('hidden', !inHub);
    dockEl?.querySelectorAll('.hub3d-dock-btn').forEach((btn) => {
      const sid = btn.dataset.station;
      btn.classList.toggle('is-active', (sid === 'hub' && activeStation === 'hub') || sid === activeStation);
    });
  }

  function hideSkipHint() {
    if (skipHintTimer) {
      clearTimeout(skipHintTimer);
      skipHintTimer = 0;
    }
    skipGuard.reset();
    skipHintEl?.classList.add('hidden');
  }

  function setDoorPose(openDeg = 0, handleDeg = 0) {
    if (doorPivot) doorPivot.rotation.y = THREE.MathUtils.degToRad(openDeg);
    if (handlePivot) handlePivot.rotation.z = THREE.MathUtils.degToRad(handleDeg);
  }

  function resetHeroMug() {
    if (!heroMug || !heroMugBasePos || !heroMugBaseRot) return;
    heroMug.visible = true;
    heroMug.position.copy(heroMugBasePos);
    heroMug.rotation.copy(heroMugBaseRot);
  }

  function enterDoorImmediate() {
    mode = 'door';
    activeStation = 'door';
    hideSkipHint();
    setDoorPose(0, 0);
    resetHeroMug();
    const doorPos = getWorldPos('Anchor_Cam_Door', new THREE.Vector3(0, 1.24, 4.16));
    const doorTgt = getWorldPos('Anchor_Cam_Door_Target', new THREE.Vector3(0, 1.18, 2.40));
    const pose = makePose(doorPos, doorTgt);
    camera.position.copy(pose.pos);
    camera.quaternion.copy(pose.quat);
    updateUiChrome();
    onStationChange('door');
  }

  function enterHubImmediate() {
    mode = 'hub';
    activeStation = 'hub';
    hideSkipHint();
    setDoorPose(0, 0);
    resetHeroMug();
    hubOrigin = new THREE.Vector3(HUB3D_HUB_ORIGIN.x, HUB3D_HUB_ORIGIN.y, HUB3D_HUB_ORIGIN.z);
    const lookTgt = new THREE.Vector3(HUB3D_HUB_TARGET.x, HUB3D_HUB_TARGET.y, HUB3D_HUB_TARGET.z);
    const pose = makePose(hubOrigin, lookTgt);
    tmpEuler.setFromQuaternion(pose.quat, 'YXZ');
    curYaw = targetYaw = tmpEuler.y;
    curPitch = targetPitch = clamp(tmpEuler.x, -0.45, 0.35);
    camera.position.copy(hubOrigin);
    camera.rotation.set(curPitch, curYaw, 0, 'YXZ');
    updateUiChrome();
    onStationChange('hub');
  }

  function startIntro() {
    mode = 'intro';
    activeStation = 'intro';
    introStartAt = performance.now();
    hideSkipHint();
    setDoorPose(0, 0);
    resetHeroMug();
    updateUiChrome();
  }

  function computeTravelDurationMs(baseDur) {
    const angle = travelFromQuat.angleTo(travelToQuat);
    const dist = travelFromPos.distanceTo(travelToPos);
    return Math.round(clamp(baseDur + angle * 520 + dist * 240, 1900, 4000));
  }

  function startExitToStairwell() {
    if (disposed || mode === 'loading' || mode === 'door' || mode === 'intro' || mode === 'outro') return false;
    hideSkipHint();
    setDoorPose(0, 0);
    resetHeroMug();
    outroStartPos.copy(camera.position);
    outroDoorPos = getWorldPos('Anchor_Cam_Door', new THREE.Vector3(0, 1.24, 4.16));
    outroDoorTgt = getWorldPos('Anchor_Cam_Door_Target', new THREE.Vector3(0, 1.18, 2.40));
    outroEndQuat.copy(makePose(outroDoorPos, outroDoorTgt).quat);
    outroSpline = new THREE.CatmullRomCurve3(
      [
        outroStartPos.clone(),
        new THREE.Vector3(0.0, 1.26, 0.35),
        new THREE.Vector3(0.06, 1.25, 1.48),
        new THREE.Vector3(0.06, 1.25, 2.52),
        outroDoorPos.clone()
      ],
      false,
      'centripetal',
      0.45
    );
    outroStartAt = performance.now();
    mode = 'outro';
    activeStation = 'door';
    updateUiChrome();
    return true;
  }

  function goToStation(stationId) {
    if (disposed || mode === 'loading' || mode === 'door') return;
    if (stationId === 'door') {
      startExitToStairwell();
      return;
    }
    hideSkipHint();
    if (stationId === 'hub') {
      const hubPos = new THREE.Vector3(HUB3D_HUB_ORIGIN.x, HUB3D_HUB_ORIGIN.y, HUB3D_HUB_ORIGIN.z);
      const hubTgt = new THREE.Vector3(HUB3D_HUB_TARGET.x, HUB3D_HUB_TARGET.y, HUB3D_HUB_TARGET.z);
      const p = makePose(hubPos, hubTgt);
      travelFromPos.copy(camera.position);
      travelFromQuat.copy(camera.quaternion);
      travelToPos.copy(p.pos);
      travelToQuat.copy(p.quat);
      travelDurMs = computeTravelDurationMs(2100);
      travelStartAt = performance.now();
      travelTargetStation = 'hub';
      mode = 'travel';
      updateUiChrome();
      return;
    }
    const st = STATION_MAP.get(stationId);
    if (!st) return;
    const pos = getWorldPos(st.anchor, camera.position);
    const tgt = getWorldPos(st.targetAnchor, new THREE.Vector3(0, 1.2, -4.97));
    // Give portrait screens breathing room around both vertical steel posts of the bookshelf
    if (st.id === 'shelf' && camera.aspect < 0.85) {
      const dir = pos.clone().sub(tgt).normalize();
      pos.addScaledVector(dir, 0.42);
    }
    const p = makePose(pos, tgt);
    travelFromPos.copy(camera.position);
    travelFromQuat.copy(camera.quaternion);
    travelToPos.copy(p.pos);
    travelToQuat.copy(p.quat);
    travelDurMs = computeTravelDurationMs(st.durationMs);
    travelStartAt = performance.now();
    travelTargetStation = st.id;
    activeStation = st.id;
    mode = 'travel';
    resetHeroMug();
    setDoorPose(0, 0);
    updateUiChrome();
  }

  function buildHotspots() {
    if (!hotspotLayer) return;
    hotspotLayer.innerHTML = '';
    hotspotButtons.clear();
    for (const st of HUB3D_STATIONS) {
      if (!st.hotspotAnchor) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hub3d-hotspot';
      btn.dataset.station = st.id;
      btn.setAttribute('aria-label', st.label);
      btn.innerHTML = `<span class="hub3d-hotspot-dot" aria-hidden="true">${escapeHtml(st.icon)}</span><span class="hub3d-hotspot-label">${escapeHtml(st.label)}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (mode === 'hub') goToStation(st.id);
      });
      hotspotLayer.appendChild(btn);
      hotspotButtons.set(st.id, { btn, anchorName: st.hotspotAnchor });
    }
    const doorBtn = document.createElement('button');
    doorBtn.type = 'button';
    doorBtn.className = 'hub3d-hotspot';
    doorBtn.dataset.station = 'door';
    doorBtn.setAttribute('aria-label', 'Hausflur');
    doorBtn.innerHTML = `<span class="hub3d-hotspot-dot" aria-hidden="true">🚪</span><span class="hub3d-hotspot-label">Hausflur</span>`;
    doorBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (mode === 'hub') startExitToStairwell();
    });
    hotspotLayer.appendChild(doorBtn);
    hotspotButtons.set('door', { btn: doorBtn, anchorName: 'Anchor_Hotspot_Door' });
  }

  function updateHotspotPositions() {
    if (mode !== 'hub' || !hotspotButtons.size) return;
    const rect = stageEl.getBoundingClientRect();
    const w = rect.width || window.innerWidth;
    const h = rect.height || window.innerHeight;
    for (const { btn, anchorName } of hotspotButtons.values()) {
      const worldPos = getWorldPos(anchorName, new THREE.Vector3(0, 1.5, -4.5));
      projVec.copy(worldPos).project(camera);
      const visible = projVec.z >= -1 && projVec.z <= 1 && Math.abs(projVec.x) <= 1.08 && Math.abs(projVec.y) <= 1.08;
      if (!visible) {
        btn.style.opacity = '0';
        btn.style.pointerEvents = 'none';
        continue;
      }
      const x = (projVec.x * 0.5 + 0.5) * w;
      const y = (-projVec.y * 0.5 + 0.5) * h;
      btn.style.opacity = '1';
      btn.style.pointerEvents = 'auto';
      btn.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }

  function handleIntroTapSkip(e) {
    if (mode !== 'intro' && mode !== 'outro') return;
    e?.stopPropagation?.();
    const res = skipGuard.tap();
    if (res.confirmed) {
      if (mode === 'outro') enterDoorImmediate();
      else enterHubImmediate();
    } else {
      skipHintEl?.classList.remove('hidden');
      if (skipHintTimer) clearTimeout(skipHintTimer);
      skipHintTimer = setTimeout(() => hideSkipHint(), 2600);
    }
  }

  function updateIntro(now) {
    const tSec = (now - introStartAt) / 1000;
    const totalSec = 10.0;
    if (tSec >= totalSec) {
      enterHubImmediate();
      return;
    }
    // 1) Door handle pushes DOWNWARD (+32°), swings open (0.50 -> 2.45s), then smoothly closes shut behind camera (6.20 -> 8.80s)
    let hDeg = 0;
    if (tSec >= 0.3 && tSec < 0.7) hDeg = 32 * easeOutCubic((tSec - 0.3) / 0.4);
    else if (tSec >= 0.7 && tSec < 1.15) hDeg = 32 * (1 - (tSec - 0.7) / 0.45);
    else if (tSec >= 8.65 && tSec < 8.85) hDeg = 8 * easeOutCubic((tSec - 8.65) / 0.2);
    else if (tSec >= 8.85 && tSec < 9.05) hDeg = 8 * (1 - (tSec - 8.85) / 0.2);

    let dDeg = 0;
    if (tSec >= 0.5 && tSec < 2.45) dDeg = 98 * easeInOutCubic((tSec - 0.5) / 1.95);
    else if (tSec >= 2.45 && tSec < 6.2) dDeg = 98;
    else if (tSec >= 6.2 && tSec < 8.8) dDeg = 98 * (1 - easeInOutCubic((tSec - 6.2) / 2.6));
    setDoorPose(dDeg, hDeg);

    // 2) Calm straight walk through the hallway and slightly into the living room (no coffee detour)
    const moveT = tSec < 1.15 ? 0 : easeInOutCubic(clamp((tSec - 1.15) / 8.5, 0, 1));
    if (introSpline && introTargetSpline) {
      const pos = introSpline.getPoint(moveT);
      const tgt = introTargetSpline.getPoint(moveT);
      camera.position.copy(pos);
      camera.lookAt(tgt);
    }
  }

  function updateOutro(now) {
    const tSec = (now - outroStartAt) / 1000;
    const totalSec = 9.0;
    if (tSec >= totalSec) {
      enterDoorImmediate();
      return;
    }
    // 1) Handle pushes DOWNWARD (1.90 -> 2.75s), door opens (2.15 -> 3.95s), swings shut behind us (6.50 -> 8.55s) + latch dip
    let hDeg = 0;
    if (tSec >= 1.9 && tSec < 2.3) hDeg = 32 * easeOutCubic((tSec - 1.9) / 0.4);
    else if (tSec >= 2.3 && tSec < 2.75) hDeg = 32 * (1 - (tSec - 2.3) / 0.45);
    else if (tSec >= 8.4 && tSec < 8.6) hDeg = 8 * easeOutCubic((tSec - 8.4) / 0.2);
    else if (tSec >= 8.6 && tSec < 8.8) hDeg = 8 * (1 - (tSec - 8.6) / 0.2);

    let dDeg = 0;
    if (tSec >= 2.15 && tSec < 3.95) dDeg = 98 * easeInOutCubic((tSec - 2.15) / 1.8);
    else if (tSec >= 3.95 && tSec < 6.5) dDeg = 98;
    else if (tSec >= 6.5 && tSec < 8.55) dDeg = 98 * (1 - easeInOutCubic((tSec - 6.5) / 2.05));
    setDoorPose(dDeg, hDeg);

    // 2) Walk out smoothly through hallway and doorway into stairwell, then turn to face closed front door
    if (outroSpline) {
      const moveU = easeInOutCubic(clamp(tSec / 6.5, 0, 1));
      const pos = outroSpline.getPoint(moveU);
      camera.position.copy(pos);
      const lookTarget = outroSpline.getPoint(Math.min(1, moveU + 0.14));
      if (lookTarget.distanceToSquared(pos) < 0.0001) {
        lookTarget.set(0, 1.22, 4.8);
      }
      const walkPoseQuat = makePose(pos, lookTarget).quat;
      if (tSec < 6.5) {
        camera.quaternion.copy(walkPoseQuat);
      } else {
        const turnU = easeInOutQuart(clamp((tSec - 6.5) / 2.05, 0, 1));
        camera.quaternion.slerpQuaternions(walkPoseQuat, outroEndQuat, turnU);
      }
    }
  }

  function onPointerDown(e) {
    if (mode === 'intro' || mode === 'outro') {
      handleIntroTapSkip(e);
      return;
    }
    if (mode !== 'hub' && mode !== 'station') return;
    if (e.target.closest?.('button')) return;
    dragging = true;
    dragMoved = 0;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    if (mode === 'hub') renderer.domElement.setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e) {
    if (!dragging || mode !== 'hub') return;
    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragMoved += Math.hypot(dx, dy);
    const sens = camera.fov > 60 ? 0.0024 : 0.0019;
    targetYaw += dx * sens;
    targetPitch = clamp(targetPitch + dy * sens, -0.46, 0.36);
  }

  function onPointerUp(e) {
    if (!dragging) return;
    dragging = false;
    try {
      renderer.domElement.releasePointerCapture?.(e.pointerId);
    } catch {
      // Optional
    }
    if (dragMoved < 6 && (mode === 'hub' || mode === 'station') && doorPivot && !e.target?.closest?.('button')) {
      const rect = stageEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObject(doorPivot, true);
        if (hits.length > 0 && hits[0].distance < 7.5) {
          startExitToStairwell();
        }
      }
    }
  }

  function onKeyDown(e) {
    if (disposed) return;
    if (e.key === 'Escape') {
      if (mode === 'intro' || mode === 'outro') {
        handleIntroTapSkip(e);
      } else if (mode === 'station') {
        goToStation('hub');
      } else {
        onExit();
      }
    }
  }

  function animate(now) {
    if (disposed) return;
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(0.08, Math.max(0.001, (now - lastFrameAt) / 1000));
    lastFrameAt = now;

    // Gentle living room motion: spinning vinyl platter & golden-hour dust motes
    if (turntablePlatter) turntablePlatter.rotation.y += dt * 1.15;
    if (turntableVinyl) turntableVinyl.rotation.y += dt * 1.15;
    if (dustMotes && !reducedMotion) {
      const t = now * 0.00045;
      const arr = dustMotes.geo.attributes.position.array;
      for (let i = 0; i < dustMotes.count; i += 1) {
        const ph = dustMotes.phases[i];
        arr[i * 3] = dustMotes.baseX[i] + Math.sin(t + ph) * 0.045;
        arr[i * 3 + 1] = dustMotes.baseY[i] + Math.sin(t * 0.72 + ph * 1.3) * 0.06;
      }
      dustMotes.geo.attributes.position.needsUpdate = true;
    }
    if (coffeeSteam && !reducedMotion) {
      const arr = coffeeSteam.geo.attributes.position.array;
      for (let i = 0; i < coffeeSteam.count; i += 1) {
        const ph = (coffeeSteam.phases[i] + now * 0.00022) % 1;
        const o = coffeeSteam.origins[coffeeSteam.mugIdx[i]];
        arr[i * 3] = o.x + Math.sin(ph * Math.PI * 2.5 + i * 0.9) * (0.012 + ph * 0.022);
        arr[i * 3 + 1] = o.y + 0.095 + ph * 0.17;
        arr[i * 3 + 2] = o.z + Math.cos(ph * Math.PI * 2.0 + i * 0.7) * (0.008 + ph * 0.016);
      }
      coffeeSteam.geo.attributes.position.needsUpdate = true;
    }
    if (candleFlames.length && !reducedMotion) {
      const t = now * 0.0075;
      for (let i = 0; i < candleFlames.length; i += 1) {
        const fl = candleFlames[i];
        const ph = fl.phase;
        const sy = 1.0 + Math.sin(t + ph) * 0.08 + Math.sin(t * 2.3 + ph * 1.7) * 0.05;
        const sxz = 1.0 + Math.cos(t * 1.4 + ph * 0.9) * 0.05;
        fl.mesh.scale.set(sxz, clamp(sy, 0.88, 1.15), sxz);
      }
    }

    if (mode === 'intro') {
      updateIntro(now);
    } else if (mode === 'outro') {
      updateOutro(now);
    } else if (mode === 'travel') {
      const u = clamp((now - travelStartAt) / travelDurMs, 0, 1);
      const e = easeInOutQuart(u);
      camera.position.lerpVectors(travelFromPos, travelToPos, e);
      camera.quaternion.slerpQuaternions(travelFromQuat, travelToQuat, e);
      if (u >= 1) {
        if (travelTargetStation === 'hub') {
          enterHubImmediate();
        } else {
          mode = 'station';
          activeStation = travelTargetStation;
          updateUiChrome();
          onStationChange(activeStation);
        }
      }
    } else if (mode === 'hub') {
      const k = 1 - Math.exp(-dt * 4.2);
      curYaw += (targetYaw - curYaw) * k;
      curPitch += (targetPitch - curPitch) * k;
      camera.position.copy(hubOrigin);
      camera.rotation.set(curPitch, curYaw, 0, 'YXZ');
      updateHotspotPositions();
    }

    if (mode !== 'door') planarMirror?.update(renderer, scene, camera);
    renderer.render(scene, camera);

    fpsFrames += 1;
    if (now - fpsLastAt >= 650) {
      lastFps = Math.round((fpsFrames * 1000) / (now - fpsLastAt));
      fpsFrames = 0;
      fpsLastAt = now;
      if (perfEl) {
        const info = renderer.info.render;
        perfEl.textContent = `${lastFps} FPS · ${info.calls} calls · ${Math.round(info.triangles / 1000)}k tris · ${loadTimeMs} ms`;
      }
    }
  }

  function setupLights() {
    // Living room & hallway are 100% Cycles-lightmapped + 360° Interior HDRI (zero unshadowed lights).
    // Only a tiny localized stairwell bulb outside the closed front door illuminates the dynamic door exterior.
    const stairwellFill = new THREE.PointLight(0xffbe74, 0.65, 2.2, 2);
    stairwellFill.position.set(0.0, 2.02, 3.28);
    scene.add(stairwellFill);
  }

  function bindUi() {
    enterBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      startIntro();
    });
    directBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      enterHubImmediate();
    });
    backHubBtn?.addEventListener('click', () => goToStation('hub'));
    chairDemoBtn?.addEventListener('click', () => goToStation('chair'));
    exitBtn?.addEventListener('click', () => onExit());
    dockEl?.querySelectorAll('.hub3d-dock-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.station;
        if (sid) goToStation(sid);
      });
    });
    stageEl.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('keydown', onKeyDown, true);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(rafId);
    hideSkipHint();
    stageEl.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', onKeyDown, true);
    planarMirror?.dispose();
    planarMirror = null;
    if (coffeeSteam) {
      coffeeSteam.geo?.dispose?.();
      coffeeSteam.mat?.dispose?.();
      coffeeSteam.tex?.dispose?.();
      coffeeSteam = null;
    }
    disposeSceneResources(scene, renderer, pmrem);
    canvasHost.innerHTML = '';
  }

  stageEl.classList.remove('hidden');
  resize();
  setLoading('3D-Wohnzimmer wird geladen …', false);
  setupLights();
  buildHotspots();
  bindUi();
  updateUiChrome();

  const t0 = performance.now();
  const gltfLoader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();

  Promise.all([
    loadGlbAsync(gltfLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.glb)),
    loadTextureAsync(texLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.lmArchMain), { flipY: false, colorSpace: THREE.SRGBColorSpace, channel: 1, clampEdges: true }),
    loadTextureAsync(texLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.lmArchTrim), { flipY: false, colorSpace: THREE.SRGBColorSpace, channel: 1, clampEdges: true }),
    loadTextureAsync(texLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.lmFurnHero), { flipY: false, colorSpace: THREE.SRGBColorSpace, channel: 1, clampEdges: true }),
    loadTextureAsync(texLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.lmFurnProps), { flipY: false, colorSpace: THREE.SRGBColorSpace, channel: 1, clampEdges: true }),
    loadHdrWebpEnvTexture(resolveHub3dAssetUrl(HUB3D_ASSETS.envRoomHdr), HUB3D_ROOM_HDR_MAX),
    loadHdrWebpEnvTexture(resolveHub3dAssetUrl(HUB3D_ASSETS.envSunset), HUB3D_SKY_HDR_MAX)
  ])
    .then(([gltf, lmArchMain, lmArchTrim, lmFurnHero, lmFurnProps, roomHdrTex, envSkyTex]) => {
      if (disposed) return;
      loadTimeMs = Math.round(performance.now() - t0);

      // True Cycles 360° interior HDRI drives indoor reflections (parquet, mirror, brass, espresso)!
      const envMap = pmrem.fromEquirectangular(roomHdrTex).texture;
      scene.environment = envMap;
      if (scene.environmentRotation) scene.environmentRotation.y = 0;

      // Rich HDR sunset sky stays strictly as window backdrop outside (twilight blue-violet clouds + golden horizon crack)
      envSkyTex.mapping = THREE.EquirectangularReflectionMapping;
      scene.background = envSkyTex;
      scene.backgroundIntensity = 0.26;
      if (scene.backgroundRotation) scene.backgroundRotation.y = THREE.MathUtils.degToRad(129);

      const lmMap = {
        arch_main: lmArchMain,
        arch_trim: lmArchTrim,
        furn_hero: lmFurnHero,
        furn_props: lmFurnProps
      };
      const root = gltf.scene;
      scene.add(root);

      const matVariants = new Map();
      root.traverse((obj) => {
        if (obj.name.startsWith('Anchor_')) anchors.set(obj.name, obj);
        if (obj.name === 'Door_Pivot') doorPivot = obj;
        else if (obj.name === 'Door_Handle_Pivot') handlePivot = obj;
        else if (obj.name === 'Door_Lever_Hall') handleLever = obj;
        else if (obj.name === 'Coffee_Mug_Hero_Root') {
          heroMug = obj;
          heroMugBasePos = obj.position.clone();
          heroMugBaseRot = obj.rotation.clone();
        } else if (obj.name === 'Turntable_Platter') turntablePlatter = obj;
        else if (obj.name === 'Turntable_Vinyl') turntableVinyl = obj;

        if (!obj.isMesh) return;
        computeTightIndexedBounds(obj.geometry);
        if (/CandleFlame/i.test(obj.name)) {
          candleFlames.push({ mesh: obj, phase: candleFlames.length * 1.73 });
        }
        if (obj.name === 'HallMirror_Glass') {
          planarMirror = createPlanarMirror(obj);
          return;
        }
        const lmGroup = obj.userData?.lightmapGroup || obj.parent?.userData?.lightmapGroup || '';
        const lmTex = lmMap[lmGroup] || null;
        const hasUv1 = Boolean(obj.geometry?.attributes?.uv1);
        const variant = lmTex && hasUv1 ? lmGroup : 'dyn';
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const nextMats = mats.map((origMat) => {
          if (!origMat) return origMat;
          const key = `${origMat.uuid}:${variant}`;
          if (!matVariants.has(key)) {
            let mat = origMat;
            if (origMat.userData?.hub3dAssigned && origMat.userData.hub3dAssigned !== variant) {
              mat = origMat.clone();
            }
            mat.userData.hub3dAssigned = variant;
            if (variant !== 'dyn' && lmTex) {
              mat.lightMap = lmTex;
              mat.lightMapIntensity = HUB3D_LM_INTENSITY;
              applyLightmapOnlyIblPatch(mat);
            }
            mat.envMapIntensity = computeEnvMapIntensity(mat, variant);
            if (String(mat.name || '').startsWith('Mat_WindowGlass')) {
              mat.transparent = true;
              mat.opacity = 0.14;
              mat.depthWrite = false;
              mat.roughness = 0.04;
              mat.clearcoat = 1.0;
              mat.clearcoatRoughness = 0.03;
              mat.envMapIntensity = 2.4;
            } else if ((Number(mat.transmission) || 0) > 0) {
              mat.transmission = 0;
              mat.transparent = true;
              mat.opacity = 0.24;
              mat.depthWrite = false;
              mat.roughness = 0.05;
              mat.clearcoat = 1.0;
              mat.clearcoatRoughness = 0.04;
              mat.envMapIntensity = 2.2;
            }
            mat.needsUpdate = true;
            matVariants.set(key, mat);
          }
          return matVariants.get(key);
        });
        obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
      });

      const doorPos = getWorldPos('Anchor_Cam_Door', new THREE.Vector3(0, 1.24, 4.16));
      const doorTgt = getWorldPos('Anchor_Cam_Door_Target', new THREE.Vector3(0, 1.18, 2.40));
      const hubPos = new THREE.Vector3(HUB3D_HUB_ORIGIN.x, HUB3D_HUB_ORIGIN.y, HUB3D_HUB_ORIGIN.z);
      const hubTgt = new THREE.Vector3(HUB3D_HUB_TARGET.x, HUB3D_HUB_TARGET.y, HUB3D_HUB_TARGET.z);
      const wpPoints = [
        doorPos,
        new THREE.Vector3(0.0, 1.25, 2.10),
        new THREE.Vector3(0.0, 1.26, 0.45),
        hubPos
      ];
      introTargets = [
        doorTgt,
        new THREE.Vector3(0.0, 1.20, -0.50),
        new THREE.Vector3(0.0, 1.22, -3.20),
        hubTgt
      ];
      introSpline = new THREE.CatmullRomCurve3(wpPoints, false, 'centripetal', 0.45);
      introTargetSpline = new THREE.CatmullRomCurve3(introTargets, false, 'centripetal', 0.45);

      // Pose camera right outside closed apartment door
      const startPose = makePose(wpPoints[0], introTargets[0]);
      camera.position.copy(startPose.pos);
      camera.quaternion.copy(startPose.quat);

      // Subtle rising coffee steam wisps over hero & side-table mugs (frozen/hidden on reduced motion)
      if (!reducedMotion) {
        const steamOrigins = [];
        if (heroMugBasePos) steamOrigins.push(heroMugBasePos.clone());
        steamOrigins.push(new THREE.Vector3(-0.492, 0.519, -3.202));
        coffeeSteam = createCoffeeSteam(scene, steamOrigins);
      }

      mode = 'door';
      setLoading('', true);
      updateUiChrome();
      onReady({ loadTimeMs });
      lastFrameAt = performance.now();
      rafId = requestAnimationFrame(animate);
    })
    .catch((err) => {
      if (disposed) return;
      setLoading(`Fehler beim Laden: ${err?.message || err}`, false);
      onError(err);
    });

  function snapToAnchor(anchorName, { openDoor = null, showMug = null, showHotspots = false } = {}) {
    if (disposed) return false;
    const posObj = anchors.get(anchorName);
    if (!posObj) return false;
    const pos = getWorldPos(anchorName, camera.position);
    const tgt = getWorldPos(`${anchorName}_Target`, new THREE.Vector3(0, 1.2, -4.9));
    hideSkipHint();
    if (anchorName === 'Anchor_Cam_Door') {
      setDoorPose(openDoor === true ? 98 : 0, 0);
      if (heroMug) heroMug.visible = showMug !== false;
      mode = 'door';
      activeStation = 'door';
    } else if (anchorName === 'Anchor_Cam_Hub') {
      setDoorPose(openDoor === true ? 98 : 0, 0);
      if (heroMug) heroMug.visible = Boolean(showMug);
      enterHubImmediate();
      return true;
    } else {
      setDoorPose(openDoor === true ? 98 : 0, 0);
      if (heroMug) heroMug.visible = Boolean(showMug);
      mode = 'station';
      activeStation = anchorName.replace('Anchor_Cam_', '').toLowerCase();
    }
    if (anchorName === 'Anchor_Cam_Shelf' && camera.aspect < 0.85) {
      const dir = pos.clone().sub(tgt).normalize();
      pos.addScaledVector(dir, 0.42);
    }
    const pose = makePose(pos, tgt);
    camera.position.copy(pose.pos);
    camera.quaternion.copy(pose.quat);
    updateUiChrome();
    if (showHotspots && hotspotLayer) hotspotLayer.classList.remove('hidden');
    if (mode !== 'door') planarMirror?.update(renderer, scene, camera);
    renderer.render(scene, camera);
    return true;
  }

  function setHubLookDeg(yawDeg = 0, pitchDeg = -2) {
    if (disposed) return false;
    enterHubImmediate();
    curYaw = targetYaw = THREE.MathUtils.degToRad(yawDeg);
    curPitch = targetPitch = clamp(THREE.MathUtils.degToRad(pitchDeg), -0.46, 0.36);
    camera.position.copy(hubOrigin);
    camera.rotation.set(curPitch, curYaw, 0, 'YXZ');
    updateHotspotPositions();
    if (mode !== 'door') planarMirror?.update(renderer, scene, camera);
    renderer.render(scene, camera);
    return true;
  }

  function getHandleTipY(pressDeg = null) {
    if (!handlePivot || !handleLever) return null;
    const prevZ = handlePivot.rotation.z;
    if (pressDeg !== null) handlePivot.rotation.z = THREE.MathUtils.degToRad(pressDeg);
    handlePivot.updateWorldMatrix(true, true);
    const tip = new THREE.Vector3(-0.06, 0, 0);
    handleLever.localToWorld(tip);
    if (pressDeg !== null) {
      handlePivot.rotation.z = prevZ;
      handlePivot.updateWorldMatrix(true, true);
    }
    return Number(tip.y.toFixed(4));
  }

  return {
    startIntro,
    startExitToStairwell,
    enterDoorImmediate,
    enterHubImmediate,
    goToStation,
    snapToAnchor,
    setHubLookDeg,
    setDoorPose,
    getDoorAngleDeg: () => (doorPivot ? Number(THREE.MathUtils.radToDeg(doorPivot.rotation.y).toFixed(2)) : null),
    getHandleTipY,
    getPerfStats: () => ({
      fps: lastFps,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      loadTimeMs,
      mode,
      activeStation
    }),
    getState: () => ({
      mode,
      activeStation,
      lastFps,
      loadTimeMs,
      camPos: {
        x: Number(camera.position.x.toFixed(3)),
        y: Number(camera.position.y.toFixed(3)),
        z: Number(camera.position.z.toFixed(3))
      }
    }),
    dispose
  };
}
