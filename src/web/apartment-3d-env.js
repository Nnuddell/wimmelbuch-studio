import * as THREE from 'three';
import { mergeGeometries } from './vendor/three/addons/utils/BufferGeometryUtils.js';
import { withAssetVersion } from './updates.js';

export const HUB3D_ASSETS = Object.freeze({
  glb: './assets/room-hub/apartment-hub.glb',
  trophiesS1: './assets/room-hub/trophies-s1.glb',
  trophiesS2: './assets/room-hub/trophies-s2.glb',
  lmArchMain: './assets/room-hub/hub-lm-arch-main.webp',
  lmArchTrim: './assets/room-hub/hub-lm-arch-trim.webp',
  lmFurnHero: './assets/room-hub/hub-lm-furn-hero.webp',
  lmFurnProps: './assets/room-hub/hub-lm-furn-props.webp',
  envRoomHdr: './assets/room-hub/hub-env-room-hdr.webp',
  envSunset: './assets/room-hub/hub-env-sunset.webp'
});

export const HUB3D_LM_SCALE = 8.0;
export const HUB3D_LM_INTENSITY = HUB3D_LM_SCALE * Math.PI;
export const HUB3D_ROOM_HDR_MAX = 24.0;
export const HUB3D_SKY_HDR_MAX = 8.0;

export function resolveHub3dAssetUrl(rel) {
  const versions = typeof window !== 'undefined' ? window.__WIMMEL_MEDIA_VERSIONS__ : null;
  return versions?.[rel] ? withAssetVersion(rel, versions[rel]) : rel;
}

const LIGHTMAP_ONLY_BEGIN_CHUNK = THREE.ShaderChunk.lights_fragment_begin
  .replace(
    'irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );',
    '/* Cycles lightMap already contains hemisphere sky/floor diffuse bounce */'
  )
  .replace(
    'directionalLightShadow = directionalLightShadows[ i ];\n\t\tdirectLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\t#endif\n\t\tRE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );',
    'directionalLightShadow = directionalLightShadows[ i ];\n\t\tdirectLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\t#endif\n\t\tvec3 _lmDirDiffBefore = reflectedLight.directDiffuse;\n\t\tRE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );\n\t\treflectedLight.directDiffuse = _lmDirDiffBefore;'
  );

const LIGHTMAP_ONLY_MAPS_CHUNK = THREE.ShaderChunk.lights_fragment_maps.replace(
  'irradiance += getIBLIrradiance( geometryNormal );',
  '/* Cycles lightMap already contains 100% direct + indirect diffuse */'
);

const LIGHTMAP_SPECULAR_OCCLUSION_SNIPPET = `
#ifdef USE_LIGHTMAP
  float _lmLum = dot( lightMapTexel.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  float _lmVis = smoothstep( 0.02, 0.35, _lmLum );
  float _lmSpecOcc = mix( mix( 0.18, 0.42, material.metalness ), 1.0, _lmVis );
  reflectedLight.indirectSpecular *= _lmSpecOcc;
  #if defined( USE_CLEARCOAT )
    clearcoatSpecularIndirect *= _lmSpecOcc;
  #endif
#endif
`;

const LIGHTMAP_SPECULAR_ONLY_AO_CHUNK = `${THREE.ShaderChunk.aomap_fragment
  .replace(
    'reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion( ambientOcclusion, material.diffuseContribution );',
    '/* Cycles lightMap already contains diffuse occlusion */'
  )
  .replace(
    'reflectedLight.indirectDiffuse *= ambientOcclusion;',
    '/* Cycles lightMap already contains diffuse occlusion */'
  )}\n${LIGHTMAP_SPECULAR_OCCLUSION_SNIPPET}`;

export function applyLightmapOnlyIblPatch(mat) {
  if (!mat) return;
  const patchBegin = LIGHTMAP_ONLY_BEGIN_CHUNK !== THREE.ShaderChunk.lights_fragment_begin;
  const patchMaps = LIGHTMAP_ONLY_MAPS_CHUNK !== THREE.ShaderChunk.lights_fragment_maps;
  const patchAo = LIGHTMAP_SPECULAR_ONLY_AO_CHUNK !== THREE.ShaderChunk.aomap_fragment;
  if (!patchBegin && !patchMaps && !patchAo) return;
  mat.onBeforeCompile = (shader) => {
    if (patchBegin) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_begin>',
        LIGHTMAP_ONLY_BEGIN_CHUNK
      );
    }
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
  mat.customProgramCacheKey = () => 'hub3d_lm_pbr_v3';
}

const FOLIAGE_MAT_RE = /potted_plant|pachira|calathea|fern|anthurium|cannabis|leaf|leaves|foliage/i;
const FOLIAGE_EXCL_RE = /(?:^|[^a-z])pot(?:$|[^a-z])|soil|dirt|bark|trunk|stem|wood|basket|pebble|vase/i;

export function disposeSceneResources(scene, renderer, pmrem) {
  const seenMats = new Set();
  const seenGeos = new Set();
  const seenTex = new Set();
  const texKeys = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'lightMap', 'aoMap', 'alphaMap', 'clearcoatNormalMap', 'specularMap', 'envMap'];
  scene.traverse((obj) => {
    if (obj.geometry && !seenGeos.has(obj.geometry)) {
      seenGeos.add(obj.geometry);
      obj.geometry.dispose?.();
    }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      if (seenMats.has(m)) continue;
      seenMats.add(m);
      for (const k of texKeys) {
        if (m[k] && !seenTex.has(m[k])) {
          seenTex.add(m[k]);
          m[k].dispose?.();
        }
      }
      m.dispose?.();
    }
  });
  if (scene.environment?.isTexture && !seenTex.has(scene.environment)) {
    seenTex.add(scene.environment);
    scene.environment.dispose?.();
  }
  scene.environment = null;
  if (scene.background?.isTexture && !seenTex.has(scene.background)) {
    seenTex.add(scene.background);
    scene.background.dispose?.();
  }
  scene.background = null;
  scene.clear?.();
  pmrem?.dispose?.();
  renderer?.dispose?.();
}

function toLoadError(err, url, label = 'Asset') {
  return err instanceof Error ? err : new Error(`${label} konnte nicht geladen werden: ${url}`);
}

export function loadTextureAsync(loader, url, { flipY = false, colorSpace = THREE.SRGBColorSpace, channel = 0, clampEdges = false } = {}) {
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
      (err) => reject(toLoadError(err, url, 'Textur'))
    );
  });
}

export function loadGlbAsync(loader, url, { onProgress = null } = {}) {
  return new Promise((resolve, reject) => {
    loader.load(url, resolve, onProgress || undefined, (err) => reject(toLoadError(err, url, '3D-Modell')));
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

export function loadHdrWebpEnvTexture(url, hdrMax = HUB3D_ROOM_HDR_MAX) {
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
    img.onerror = () => reject(new Error(`Umgebungstextur konnte nicht geladen werden: ${url}`));
    img.src = url;
  });
}

export function computeTightIndexedBounds(geo) {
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

export function computeEnvMapIntensity(mat, variant) {
  const name = String(mat?.name || '');
  if (name.startsWith('Mat_WindowGlass')) return 1.25;
  if (name.startsWith('Mat_MirrorGlass') || (Number(mat?.metalness) || 0) > 0.5) return 1.10;
  if (name.startsWith('Mat_ClearAcrylic') || name.startsWith('Mat_MagnifierGlass')) return 1.35;
  if (variant === 'dyn' && FOLIAGE_MAT_RE.test(name) && !FOLIAGE_EXCL_RE.test(name)) return 0.65;
  if (variant === 'dyn') return 0.78;
  if (name.startsWith('Mat_HerringboneOak')) return 0.85;
  if (name.startsWith('Mat_CognacLeather')) return 0.80;
  if (/^Mat_(WarmOak|DarkWalnut)/.test(name)) return 0.60;
  if (/^Mat_(DoorWhite|TrimWhite)/.test(name)) return 0.50;
  if (/^Mat_(Ceramic|Typewriter|BankerGreenGlass|Vinyl|CoffeeLiquid|Sunglasses|Easter|Thermos)/.test(name)) return 1.05;
  if ((Number(mat?.clearcoat) || 0) > 0.05 || ((Number(mat?.roughness) || 1) < 0.45 && !mat?.roughnessMap)) return 0.75;
  return 0.22;
}

export function createCoffeeSteam(scene, anchors) {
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

export function createPlanarMirror(mirrorMesh, renderer = null) {
  const supportsHalfFloat = Boolean(
    !renderer ||
    renderer.capabilities?.isWebGL2 ||
    renderer.extensions?.has?.('EXT_color_buffer_half_float') ||
    renderer.extensions?.has?.('OES_texture_half_float')
  );
  const mirrorRT = new THREE.WebGLRenderTarget(512, 512, {
    type: supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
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
  const lastCamPos = new THREE.Vector3();
  const lastCamQuat = new THREE.Quaternion();
  let lastFov = 0;
  let lastAspect = 0;
  let hasRendered = false;
  let forceDirty = true;

  function update(activeRenderer, scene, camera, { force = false } = {}) {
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

    if (
      hasRendered &&
      !forceDirty &&
      !force &&
      camera.fov === lastFov &&
      camera.aspect === lastAspect &&
      cameraWorldPosition.distanceToSquared(lastCamPos) < 1e-8 &&
      Math.abs(camera.quaternion.dot(lastCamQuat)) > 0.9999995
    ) {
      return false;
    }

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

    const prevRT = activeRenderer.getRenderTarget();
    const prevXr = activeRenderer.xr.enabled;
    const prevShadowAuto = activeRenderer.shadowMap.autoUpdate;
    const dustObj = scene.getObjectByName('GoldenHour_DustMotes');
    const steamObj = scene.getObjectByName('Coffee_Steam_Points');
    const prevDustVis = dustObj ? dustObj.visible : false;
    const prevSteamVis = steamObj ? steamObj.visible : false;
    if (dustObj) dustObj.visible = false;
    if (steamObj) steamObj.visible = false;
    mirrorMesh.visible = false;
    activeRenderer.xr.enabled = false;
    activeRenderer.shadowMap.autoUpdate = false;
    activeRenderer.setRenderTarget(mirrorRT);
    activeRenderer.state.buffers.depth.setMask(true);
    activeRenderer.clear();
    activeRenderer.render(scene, virtualCamera);
    activeRenderer.xr.enabled = prevXr;
    activeRenderer.shadowMap.autoUpdate = prevShadowAuto;
    activeRenderer.setRenderTarget(prevRT);
    mirrorMesh.visible = true;
    if (dustObj) dustObj.visible = prevDustVis;
    if (steamObj) steamObj.visible = prevSteamVis;
    lastCamPos.copy(cameraWorldPosition);
    lastCamQuat.copy(camera.quaternion);
    lastFov = camera.fov;
    lastAspect = camera.aspect;
    hasRendered = true;
    forceDirty = false;
    return true;
  }

  function warmup(activeRenderer, scene, templateCamera) {
    if (!activeRenderer || !scene || !templateCamera) return false;
    const warmCam = new THREE.PerspectiveCamera(
      templateCamera.fov || 52,
      templateCamera.aspect || 16 / 9,
      templateCamera.near || 0.08,
      templateCamera.far || 60
    );
    warmCam.position.set(-0.25, 1.38, 0.25);
    warmCam.lookAt(mirrorPos);
    warmCam.updateMatrixWorld();
    const didRender = update(activeRenderer, scene, warmCam, { force: true });
    hasRendered = false;
    forceDirty = true;
    return didRender;
  }

  return {
    update,
    warmup,
    markDirty: () => { forceDirty = true; },
    dispose: () => {
      mirrorRT.dispose();
      mirrorMat.dispose();
    }
  };
}

export function createSunDustMotes(scene) {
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

function toFloat32Attr(attr) {
  if (!attr) return null;
  if (attr.array instanceof Float32Array && !attr.normalized) {
    return attr.clone();
  }
  const count = attr.count;
  const itemSize = attr.itemSize;
  const out = new Float32Array(count * itemSize);
  for (let i = 0; i < count; i += 1) {
    const base = i * itemSize;
    out[base] = attr.getX(i);
    if (itemSize > 1) out[base + 1] = attr.getY(i);
    if (itemSize > 2) out[base + 2] = attr.getZ(i);
    if (itemSize > 3) out[base + 3] = attr.getW(i);
  }
  return new THREE.BufferAttribute(out, itemSize, false);
}

/**
 * Merges an array of single-material meshes into one merged THREE.Mesh per unique material
 * (or per PBR roughness/metalness bucket using vertex colors when `bucketUntexturedByPbr` is enabled),
 * safely de-normalizing quantized vertex attributes before applying relative transforms.
 * Never disposes input geometries or materials (caller controls lifecycle; any newly created
 * vertex-color materials are tagged `userData.isOwnedBatchMaterial = true`).
 */
export function buildMergedMeshesByMaterial(
  meshes,
  { targetInvMatrix = null, namePrefix = 'Merged', bucketUntexturedByPbr = false } = {}
) {
  const buckets = new Map();
  for (const mesh of meshes) {
    if (!mesh?.isMesh || !mesh.geometry || !mesh.material || Array.isArray(mesh.material)) continue;
    const mat = mesh.material;
    const geo = mesh.geometry;
    if (!geo.attributes?.position) continue;
    const usesTex = Boolean(
      mat.map || mat.normalMap || mat.roughnessMap || mat.metalnessMap ||
      mat.emissiveMap || mat.alphaMap || mat.lightMap || mat.aoMap
    );
    const hasNormal = Boolean(geo.attributes.normal);
    const hasUv = usesTex && Boolean(geo.attributes.uv);
    const hasUv1 = Boolean(mat.lightMap || mat.aoMap) && Boolean(geo.attributes.uv1);
    const canVColorBucket = Boolean(
      bucketUntexturedByPbr &&
      !usesTex &&
      mat.isMeshStandardMaterial &&
      !mat.transparent &&
      !mat.vertexColors
    );
    let key;
    if (canVColorBucket) {
      const rBin = Math.round((Number(mat.roughness ?? 1) || 0) * 4) / 4;
      const mBin = Math.round((Number(mat.metalness ?? 0) || 0) * 2) / 2;
      const emHex = mat.emissive?.getHexString?.() || '000000';
      const emInt = emHex === '000000' ? '0' : Number(mat.emissiveIntensity ?? 1).toFixed(2);
      const hasPhysicalCoat = Boolean(
        mat.isMeshPhysicalMaterial &&
        ((Number(mat.clearcoat) || 0) > 0.01 || (Number(mat.sheen) || 0) > 0.01)
      );
      if (hasPhysicalCoat) {
        const rawCc = Number(mat.clearcoat) || 0;
        const ccTier = rawCc > 0.45 ? 2 : rawCc > 0.01 ? 1 : 0;
        const ccVal = ccTier === 2 ? 0.85 : ccTier === 1 ? 0.28 : 0;
        const ccrVal = ccTier === 2 ? 0.06 : ccTier === 1 ? 0.18 : 0;
        const rawSh = Number(mat.sheen) || 0;
        const shTier = rawSh > 0.01 ? 1 : 0;
        const shVal = shTier ? 0.85 : 0;
        const shrVal = shTier ? 0.55 : 0;
        const shHex = shTier ? (mat.sheenColor?.getHexString?.() || 'ffffff') : '000000';
        const rPhys = (Number(mat.roughness ?? 0.35) || 0) < 0.28 ? 0.16 : 0.40;
        const mPhys = (Number(mat.metalness ?? 0) || 0) > 0.5 ? 0.9 : 0;
        key = `vcp|${rPhys.toFixed(2)}|${mPhys.toFixed(1)}|${ccTier}|${shTier}|${shHex}|${emHex}|${emInt}|${mat.side ?? 0}|${hasNormal ? 1 : 0}`;
        if (!buckets.has(key)) {
          const batchMat = new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            vertexColors: true,
            roughness: rPhys,
            metalness: mPhys,
            clearcoat: ccVal,
            clearcoatRoughness: ccrVal,
            sheen: shVal,
            sheenRoughness: shrVal,
            sheenColor: mat.sheenColor ? mat.sheenColor.clone() : new THREE.Color(0x000000),
            emissive: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
            emissiveIntensity: Number(mat.emissiveIntensity ?? 1),
            envMapIntensity: Number(mat.envMapIntensity ?? (mPhys > 0.5 ? 1.15 : 0.72)),
            side: mat.side ?? THREE.FrontSide
          });
          batchMat.userData.isOwnedBatchMaterial = true;
          buckets.set(key, { mat: batchMat, hasNormal, hasUv: false, hasUv1: false, useVertexColor: true, entries: [] });
        }
      } else {
        key = `vc|${rBin.toFixed(2)}|${mBin.toFixed(2)}|${emHex}|${emInt}|${mat.side ?? 0}|${hasNormal ? 1 : 0}`;
        if (!buckets.has(key)) {
          const batchMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            vertexColors: true,
            roughness: rBin,
            metalness: mBin,
            emissive: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
            emissiveIntensity: Number(mat.emissiveIntensity ?? 1),
            envMapIntensity: Number(mat.envMapIntensity ?? (mBin > 0.5 ? 1.15 : 0.72)),
            side: mat.side ?? THREE.FrontSide
          });
          batchMat.userData.isOwnedBatchMaterial = true;
          buckets.set(key, { mat: batchMat, hasNormal, hasUv: false, hasUv1: false, useVertexColor: true, entries: [] });
        }
      }
    } else {
      key = `${mat.uuid}|${hasNormal ? 1 : 0}|${hasUv ? 1 : 0}|${hasUv1 ? 1 : 0}`;
      if (!buckets.has(key)) {
        buckets.set(key, { mat, hasNormal, hasUv, hasUv1, useVertexColor: false, entries: [] });
      }
    }
    buckets.get(key).entries.push(mesh);
  }

  const mergedMeshes = [];
  const tmpMat = new THREE.Matrix4();
  let idx = 0;
  for (const bucket of buckets.values()) {
    const prepared = [];
    const allIndexed = bucket.entries.every((m) => Boolean(m.geometry.index));
    for (const mesh of bucket.entries) {
      const src = mesh.geometry;
      const g = new THREE.BufferGeometry();
      const posAttr = toFloat32Attr(src.attributes.position);
      g.setAttribute('position', posAttr);
      if (bucket.hasNormal) g.setAttribute('normal', toFloat32Attr(src.attributes.normal));
      if (bucket.hasUv) g.setAttribute('uv', toFloat32Attr(src.attributes.uv));
      if (bucket.hasUv1) g.setAttribute('uv1', toFloat32Attr(src.attributes.uv1));
      if (bucket.useVertexColor) {
        const col = mesh.material?.color || new THREE.Color(0xffffff);
        const count = posAttr.count;
        const colors = new Float32Array(count * 3);
        for (let i = 0; i < count; i += 1) {
          colors[i * 3] = col.r;
          colors[i * 3 + 1] = col.g;
          colors[i * 3 + 2] = col.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(colors, 3, false));
      }
      if (allIndexed && src.index) {
        g.setIndex(src.index.clone());
      } else if (src.index) {
        const nonIdx = g.toNonIndexed();
        g.dispose();
        tmpMat.copy(mesh.matrixWorld);
        if (targetInvMatrix) tmpMat.premultiply(targetInvMatrix);
        nonIdx.applyMatrix4(tmpMat);
        prepared.push(nonIdx);
        continue;
      }
      tmpMat.copy(mesh.matrixWorld);
      if (targetInvMatrix) tmpMat.premultiply(targetInvMatrix);
      g.applyMatrix4(tmpMat);
      prepared.push(g);
    }
    if (!prepared.length) continue;
    const mergedGeo = prepared.length === 1 ? prepared[0] : mergeGeometries(prepared, false);
    if (prepared.length > 1) {
      for (const pg of prepared) pg.dispose();
    }
    if (!mergedGeo) {
      if (bucket.mat?.userData?.isOwnedBatchMaterial) bucket.mat.dispose?.();
      continue;
    }
    computeTightIndexedBounds(mergedGeo);
    if (!mergedGeo.boundingSphere) mergedGeo.computeBoundingSphere();
    const outMesh = new THREE.Mesh(mergedGeo, bucket.mat);
    outMesh.name = `${namePrefix}_${idx++}`;
    mergedMeshes.push(outMesh);
  }
  return mergedMeshes;
}
