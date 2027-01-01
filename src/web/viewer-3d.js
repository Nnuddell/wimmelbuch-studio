import * as THREE from 'three';
import { OrbitControls } from './vendor/three/addons/controls/OrbitControls.js';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from './vendor/three/addons/environments/RoomEnvironment.js';
import { escapeHtml } from './utils/html.js';
import { getAppStorage } from './storage.js';

const ECO_STORAGE_KEY = 'wimmelbuch_3d_eco_mode';
const TARGET_CLAMP = {
  minX: -15,
  maxX: 15,
  minY: 0,
  maxY: 4.5,
  minZ: -12,
  maxZ: 12
};
const BASE_ZOOM_DISTANCE = 23.5;

function readEcoPref() {
  try {
    return getAppStorage().getItem(ECO_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeEcoPref(enabled) {
  try {
    getAppStorage().setItem(ECO_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Storage optional
  }
}

function disposeMaterial(mat) {
  if (!mat) return;
  for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap']) {
    if (mat[key] && typeof mat[key].dispose === 'function') {
      mat[key].dispose();
    }
  }
  if (typeof mat.dispose === 'function') mat.dispose();
}

function disposeObject3D(root) {
  if (!root) return;
  const seenMats = new Set();
  const seenGeos = new Set();
  root.traverse((obj) => {
    if (obj.geometry && !seenGeos.has(obj.geometry)) {
      seenGeos.add(obj.geometry);
      obj.geometry.dispose?.();
    }
    const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of mats) {
      if (!seenMats.has(m)) {
        seenMats.add(m);
        disposeMaterial(m);
      }
    }
  });
}

function createBadgeTexture(text, bgColor = '#16a34a', borderColor = '#ffffff') {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - 10, 0, Math.PI * 2);
  ctx.fillStyle = bgColor;
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = borderColor;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 68px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, size / 2, size / 2 + 4);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createLabelTexture(text, color = '#f59e0b') {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  const label = String(text || '').slice(0, 26);
  const padX = 22;
  const width = Math.max(96, Math.min(512, Math.ceil(ctx.measureText(label).width + padX * 2)));
  const height = 56;
  canvas.width = width;
  canvas.height = height;
  ctx.font = '700 28px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  const r = 16;
  ctx.beginPath();
  ctx.moveTo(r, 3);
  ctx.lineTo(width - r, 3);
  ctx.quadraticCurveTo(width - 3, 3, width - 3, r);
  ctx.lineTo(width - 3, height - r);
  ctx.quadraticCurveTo(width - 3, height - 3, width - r, height - 3);
  ctx.lineTo(r, height - 3);
  ctx.quadraticCurveTo(3, height - 3, 3, height - r);
  ctx.lineTo(3, r);
  ctx.quadraticCurveTo(3, 3, r, 3);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, width / 2, height / 2 + 1);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: width / height };
}

function createGlitterTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 240, 1)');
  grad.addColorStop(0.35, 'rgba(253, 224, 71, 0.95)');
  grad.addColorStop(0.7, 'rgba(245, 158, 11, 0.45)');
  grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class SceneViewer3D {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.ecoMode = readEcoPref();
    this.isDev = false;
    this.paused = true;
    this.wasRunningBeforeHide = false;
    this.destroyed = false;
    this.loadToken = 0;

    this.targets = [];
    this.foundIds = new Set();
    this.hintTargetId = null;
    this.hintStage = 0;
    this.showAllSolutions = false;
    this.showFoundMarkers = true;
    this.getColor = (t) => t?.markerColor || '#f59e0b';
    this.zones = [];
    this.zonesEl = null;
    this.activeZoneId = '';

    this.modelRoot = null;
    this.targetIndex = new Map();
    this.nodeToTargetId = new Map();
    this.animNodes = {
      navibot: null,
      blueShell: null,
      coins: [],
      blocks: []
    };
    this.activeBounces = new Map();
    this.activeBursts = [];
    this.markerGroup = new THREE.Group();
    this.solutionGroup = new THREE.Group();
    this.effectsGroup = new THREE.Group();
    this.hintRing = null;

    this.sharedCheckTex = createBadgeTexture('✓', '#16a34a', '#ffffff');
    this.sharedGlitterTex = createGlitterTexture();
    this.raycaster = new THREE.Raycaster();
    this.tmpVec = new THREE.Vector3();
    this.tmpNdc = new THREE.Vector3();

    this.cameraTween = null;
    this.rafId = 0;
    this.lastFrameTime = 0;
    this.elapsed = 0;
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.lastStatsUpdate = 0;
    this.lastZoomPct = -1;

    this.activePointers = new Map();
    this.downPointer = null;
    this.pinchOrDrag = false;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#6da3d8');
    this.scene.fog = new THREE.Fog('#7cb3e2', 42, 95);

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.2, 160);
    this.camera.position.set(0, 11.8, 23.5);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.ecoMode,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = !this.ecoMode;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.ecoMode ? 1.0 : 1.75));
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.className = 'viewer-surface viewer-3d-surface';

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xdff0ff, 0x3b6e35, 0.72);
    this.scene.add(hemi);

    this.dirLight = new THREE.DirectionalLight(0xfff4df, 1.35);
    this.dirLight.position.set(16, 26, 18);
    this.dirLight.castShadow = !this.ecoMode;
    this.dirLight.shadow.mapSize.set(1024, 1024);
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 70;
    this.dirLight.shadow.camera.left = -22;
    this.dirLight.shadow.camera.right = 22;
    this.dirLight.shadow.camera.top = 22;
    this.dirLight.shadow.camera.bottom = -22;
    this.dirLight.shadow.bias = -0.0005;
    this.scene.add(this.dirLight);

    this.scene.add(this.markerGroup);
    this.scene.add(this.solutionGroup);
    this.scene.add(this.effectsGroup);

    const ringGeo = new THREE.RingGeometry(0.72, 1.0, 48);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.hintRing = new THREE.Mesh(ringGeo, ringMat);
    this.hintRing.rotation.x = -Math.PI / 2;
    this.hintRing.visible = false;
    this.hintRing.renderOrder = 12;
    this.scene.add(this.hintRing);

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);
    this._buildOverlays();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 36;
    this.controls.minPolarAngle = 0.14;
    this.controls.maxPolarAngle = 1.42;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.75;
    this.controls.target.set(0, 0.8, 0.5);
    this.controls.update();

    this._onControlsStart = () => {
      this.cameraTween = null;
      this.callbacks.onUserActivity?.();
    };
    this.controls.addEventListener('start', this._onControlsStart);

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerCancel = this._handlePointerCancel.bind(this);
    this._onWindowResize = () => this.handleResize();
    this._onVisibilityChange = () => {
      if (document.hidden) {
        this.wasRunningBeforeHide = !this.paused;
        if (!this.paused) this.pause();
      } else if (this.wasRunningBeforeHide && !this.destroyed) {
        this.wasRunningBeforeHide = false;
        this.resume();
      }
    };
    this._onContextLost = (e) => {
      e.preventDefault();
      this.wasRunningBeforeHide = !this.paused;
      this.pause();
      this._setLoader(true, 100, '3D-Kontext pausiert — tippe zum Fortfahren…');
    };
    this._onContextRestored = () => {
      this._setLoader(false);
      this.handleResize();
      if (this.wasRunningBeforeHide && !this.destroyed) {
        this.wasRunningBeforeHide = false;
        this.resume();
      }
    };

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this._onPointerDown);
    dom.addEventListener('pointermove', this._onPointerMove);
    dom.addEventListener('pointerup', this._onPointerUp);
    dom.addEventListener('pointercancel', this._onPointerCancel);
    dom.addEventListener('webglcontextlost', this._onContextLost, false);
    dom.addEventListener('webglcontextrestored', this._onContextRestored, false);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    window.addEventListener('resize', this._onWindowResize);

    this.loader = new GLTFLoader();
  }

  _buildOverlays() {
    this.loaderEl = document.createElement('div');
    this.loaderEl.className = 'viewer-3d-loader hidden';
    this.loaderEl.innerHTML = `
      <div class="viewer-3d-loader-card">
        <div class="viewer-3d-loader-title">3D-Insel wird geladen…</div>
        <div class="viewer-3d-loader-bar"><div class="viewer-3d-loader-fill"></div></div>
        <div class="viewer-3d-loader-meta">0%</div>
      </div>
    `;
    this.loaderFillEl = this.loaderEl.querySelector('.viewer-3d-loader-fill');
    this.loaderMetaEl = this.loaderEl.querySelector('.viewer-3d-loader-meta');
    this.container.appendChild(this.loaderEl);

    this.hudEl = document.createElement('div');
    this.hudEl.className = 'viewer-3d-hud';
    this.hudEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.callbacks.onUserActivity?.();
    });

    this.statsEl = document.createElement('span');
    this.statsEl.className = 'viewer-3d-stats hidden';
    this.statsEl.textContent = '-- FPS · -- Calls';
    this.hudEl.appendChild(this.statsEl);

    this.ecoBtn = document.createElement('button');
    this.ecoBtn.type = 'button';
    this.ecoBtn.className = 'viewer-3d-eco-btn';
    this.ecoBtn.setAttribute('aria-label', 'Energiesparmodus umschalten');
    this.ecoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setEcoMode(!this.ecoMode);
      this.callbacks.onUserActivity?.();
    });
    this.hudEl.appendChild(this.ecoBtn);
    this._syncEcoUi();

    this.container.appendChild(this.hudEl);
  }

  _syncEcoUi() {
    if (!this.ecoBtn) return;
    this.ecoBtn.classList.toggle('is-active', this.ecoMode);
    this.ecoBtn.textContent = this.ecoMode ? '⚡ Eco' : '⚡';
    this.ecoBtn.title = this.ecoMode ? 'Eco-Modus aktiv (Schatten aus, geringere Auflösung)' : 'Eco-Modus aktivieren';
  }

  setEcoMode(enabled) {
    this.ecoMode = Boolean(enabled);
    writeEcoPref(this.ecoMode);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.ecoMode ? 1.0 : 1.75));
    this.renderer.shadowMap.enabled = !this.ecoMode;
    this.dirLight.castShadow = !this.ecoMode;
    this.renderer.shadowMap.needsUpdate = true;
    this.handleResize();
    this._syncEcoUi();
  }

  _setLoader(visible, pct = 0, text = '') {
    if (!this.loaderEl) return;
    this.loaderEl.classList.toggle('hidden', !visible);
    if (visible) {
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      this.loaderFillEl.style.width = `${clamped}%`;
      this.loaderMetaEl.textContent = text || `${clamped}%`;
    }
  }

  _clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children.pop();
      if (child.material?.map && child.material.map !== this.sharedCheckTex && child.material.map !== this.sharedGlitterTex) {
        child.material.map.dispose?.();
      }
      child.material?.dispose?.();
      child.geometry?.dispose?.();
    }
  }

  _disposeCurrentModel() {
    if (this.modelRoot) {
      this.scene.remove(this.modelRoot);
      disposeObject3D(this.modelRoot);
      this.modelRoot = null;
    }
    this._clearGroup(this.markerGroup);
    this._clearGroup(this.solutionGroup);
    this._clearGroup(this.effectsGroup);
    this.activeBursts = [];
    this.activeBounces.clear();
    this.targetIndex.clear();
    this.nodeToTargetId.clear();
    this.animNodes = { navibot: null, blueShell: null, coins: [], blocks: [] };
    this.hintRing.visible = false;
  }

  async setScene(glbUrl, targets, opts = {}) {
    const token = ++this.loadToken;
    this.targets = Array.isArray(targets) ? targets : [];
    this.foundIds = opts.foundIds instanceof Set ? new Set(opts.foundIds) : new Set(opts.foundIds || []);
    this.showAllSolutions = Boolean(opts.showAllSolutions);
    this.hintTargetId = null;
    this.hintStage = 0;
    if (typeof opts.getColor === 'function') this.getColor = opts.getColor;
    this.zones = Array.isArray(opts.zones) ? opts.zones : [];
    this.zonesEl = opts.zonesEl || document.getElementById('viewer-3d-zones');
    this.isDev = Boolean(opts.isDev);
    this.statsEl?.classList.toggle('hidden', !this.isDev);

    this._renderZones();
    this._disposeCurrentModel();
    this._setLoader(true, 4, 'Verbinde…');
    this.handleResize();

    const gltf = await new Promise((resolve, reject) => {
      this.loader.load(
        glbUrl,
        (data) => resolve(data),
        (evt) => {
          if (token !== this.loadToken || this.destroyed) return;
          if (evt.total > 0) {
            const pct = (evt.loaded / evt.total) * 100;
            const loadedMb = (evt.loaded / (1024 * 1024)).toFixed(1);
            const totalMb = (evt.total / (1024 * 1024)).toFixed(1);
            this._setLoader(true, pct, `${Math.round(pct)}% · ${loadedMb} / ${totalMb} MB`);
          } else {
            const loadedMb = (evt.loaded / (1024 * 1024)).toFixed(1);
            this._setLoader(true, 50, `${loadedMb} MB geladen…`);
          }
        },
        (err) => reject(err)
      );
    });

    if (token !== this.loadToken || this.destroyed) {
      disposeObject3D(gltf.scene);
      return;
    }

    this.modelRoot = gltf.scene;
    this.modelRoot.traverse((obj) => {
      if (obj.isMesh) {
        const mat = obj.material;
        const isEmissive = mat && mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.35);
        obj.receiveShadow = true;
        obj.castShadow = !isEmissive;
      }
      if (obj.name === 'TARGET_navibot') {
        this.animNodes.navibot = { node: obj, basePos: obj.position.clone() };
      } else if (obj.name === 'TARGET_blue_shell_crash') {
        this.animNodes.blueShell = { node: obj, baseScale: obj.scale.clone() };
      } else if (obj.name.startsWith('ANIM_w01_coin_')) {
        this.animNodes.coins.push({ node: obj, baseRotY: obj.rotation.y, idx: this.animNodes.coins.length });
      } else if (obj.name.startsWith('ANIM_blocks_')) {
        this.animNodes.blocks.push({ node: obj, basePos: obj.position.clone(), idx: this.animNodes.blocks.length });
      }
    });

    this.scene.add(this.modelRoot);
    this.modelRoot.updateMatrixWorld(true);
    this._indexTargets();
    this._rebuildMarkers();
    this._updateHintRing();

    const firstZone = this.zones.find((z) => z.id === 'overview') || this.zones[0];
    if (firstZone) {
      this._snapToZone(firstZone);
    }
    this._setLoader(false);
    this._reportZoomPct(true);
    this.resume();
    this._renderOnce();
  }

  _indexTargets() {
    this.targetIndex.clear();
    this.nodeToTargetId.clear();
    if (!this.modelRoot) return;

    const byName = new Map();
    this.modelRoot.traverse((obj) => {
      if (obj.name) byName.set(obj.name, obj);
    });

    for (const t of this.targets) {
      if (!t?.id) continue;
      const desiredName = t.nodeName || `TARGET_${t.id}`;
      const node = byName.get(desiredName);
      if (!node) continue;
      const box = new THREE.Box3().setFromObject(node);
      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(size);
      this.targetIndex.set(t.id, {
        node,
        nodeName: desiredName,
        box,
        center,
        size,
        basePos: node.position.clone(),
        baseScale: node.scale.clone()
      });
      this.nodeToTargetId.set(desiredName, t.id);
    }
  }

  _renderZones() {
    if (!this.zonesEl) return;
    this.zonesEl.innerHTML = '';
    for (const z of this.zones) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'zone-pill-btn';
      btn.dataset.zoneId = z.id;
      btn.innerHTML = `${z.emoji ? `<span aria-hidden="true">${escapeHtml(z.emoji)}</span> ` : ''}${escapeHtml(z.label || z.id)}`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.flyToZone(z.id);
        this.callbacks.onUserActivity?.();
      });
      this.zonesEl.appendChild(btn);
    }
    this._syncActiveZoneUi();
  }

  _syncActiveZoneUi() {
    if (!this.zonesEl) return;
    for (const btn of this.zonesEl.querySelectorAll('.zone-pill-btn')) {
      btn.classList.toggle('is-active', btn.dataset.zoneId === this.activeZoneId);
    }
  }

  _snapToZone(zone) {
    if (!zone || !Array.isArray(zone.pos) || !Array.isArray(zone.target)) return;
    this.cameraTween = null;
    this.camera.position.set(zone.pos[0], zone.pos[1], zone.pos[2]);
    this.controls.target.set(zone.target[0], zone.target[1], zone.target[2]);
    this.controls.update();
    this.activeZoneId = zone.id;
    this._syncActiveZoneUi();
  }

  updateState({ targets, foundIds, hintTargetId, hintStage, showAllSolutions } = {}) {
    let needsReindex = false;
    if (Array.isArray(targets)) {
      this.targets = targets;
      needsReindex = true;
    }
    if (foundIds instanceof Set) {
      this.foundIds = new Set(foundIds);
    } else if (Array.isArray(foundIds)) {
      this.foundIds = new Set(foundIds);
    }
    if (hintTargetId !== undefined) {
      this.hintTargetId = hintTargetId;
      if (!hintTargetId) this.hintStage = 0;
    }
    if (hintStage !== undefined) {
      this.hintStage = Number(hintStage) || 0;
    }
    if (showAllSolutions !== undefined) {
      this.showAllSolutions = Boolean(showAllSolutions);
    }
    if (needsReindex) this._indexTargets();
    this._rebuildMarkers();
    this._updateHintRing();
    this._renderOnce();
  }

  setShowFoundMarkers(show) {
    this.showFoundMarkers = Boolean(show);
    this.markerGroup.visible = this.showFoundMarkers;
    this._renderOnce();
  }

  _rebuildMarkers() {
    this._clearGroup(this.markerGroup);
    this._clearGroup(this.solutionGroup);
    this.markerGroup.visible = this.showFoundMarkers;

    for (const t of this.targets) {
      const info = this.targetIndex.get(t.id);
      if (!info) continue;
      if (this.foundIds.has(t.id)) {
        const mat = new THREE.SpriteMaterial({
          map: this.sharedCheckTex,
          transparent: true,
          depthTest: false
        });
        const sprite = new THREE.Sprite(mat);
        sprite.position.set(info.center.x, info.box.max.y + 0.55, info.center.z);
        sprite.scale.set(0.68, 0.68, 1);
        sprite.renderOrder = 20;
        this.markerGroup.add(sprite);
      } else if (this.showAllSolutions) {
        const color = this.getColor(t);
        const { tex, aspect } = createLabelTexture(t.label, color);
        const mat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthTest: false
        });
        const sprite = new THREE.Sprite(mat);
        sprite.position.set(info.center.x, info.box.max.y + 0.72, info.center.z);
        const h = 0.58;
        sprite.scale.set(h * aspect, h, 1);
        sprite.renderOrder = 21;
        this.solutionGroup.add(sprite);
      }
    }
  }

  _updateHintRing() {
    if (!this.hintRing) return;
    if (!this.hintTargetId || this.hintStage < 2 || this.foundIds.has(this.hintTargetId)) {
      this.hintRing.visible = false;
      return;
    }
    const info = this.targetIndex.get(this.hintTargetId);
    if (!info) {
      this.hintRing.visible = false;
      return;
    }
    const radius = Math.max(info.size.x, info.size.z) * 0.5;
    const scale = this.hintStage === 2 ? Math.max(1.8, radius * 2.1) : Math.max(0.95, radius * 1.25);
    this.hintRing.position.set(info.center.x, Math.max(0.08, info.box.min.y + 0.08), info.center.z);
    this.hintRing.scale.set(scale, scale, 1);
    this.hintRing.userData.baseScale = scale;
    this.hintRing.visible = true;
  }

  triggerFoundFlash(target) {
    const id = typeof target === 'string' ? target : target?.id;
    const info = id ? this.targetIndex.get(id) : null;
    if (!info) return;

    // 1) Elastic bounce on target node
    this.activeBounces.set(id, {
      node: info.node,
      baseScale: info.baseScale.clone(),
      start: performance.now(),
      duration: 520
    });

    // 2) Gold glitter particle burst
    const count = 28;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = info.center.x;
      positions[i * 3 + 1] = info.center.y + 0.2;
      positions[i * 3 + 2] = info.center.z;
      const theta = Math.random() * Math.PI * 2;
      const speed = 1.1 + Math.random() * 2.2;
      velocities[i * 3] = Math.cos(theta) * speed;
      velocities[i * 3 + 1] = 1.8 + Math.random() * 2.4;
      velocities[i * 3 + 2] = Math.sin(theta) * speed;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.sharedGlitterTex,
      color: 0xfde047,
      size: 0.48,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const points = new THREE.Points(geo, mat);
    points.renderOrder = 25;
    this.effectsGroup.add(points);
    this.activeBursts.push({
      points,
      geo,
      mat,
      velocities,
      start: performance.now(),
      duration: 760
    });
  }

  _startCameraTween(toPos, toTarget, duration = 650) {
    this.cameraTween = {
      start: performance.now(),
      duration,
      fromPos: this.camera.position.clone(),
      toPos: toPos.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: toTarget.clone()
    };
  }

  flyToZone(zoneId) {
    const zone = this.zones.find((z) => z.id === zoneId);
    if (!zone || !Array.isArray(zone.pos) || !Array.isArray(zone.target)) return;
    this.activeZoneId = zone.id;
    this._syncActiveZoneUi();
    this._startCameraTween(
      new THREE.Vector3(zone.pos[0], zone.pos[1], zone.pos[2]),
      new THREE.Vector3(zone.target[0], zone.target[1], zone.target[2]),
      650
    );
  }

  flyToTarget(target) {
    const id = typeof target === 'string' ? target : target?.id;
    const info = id ? this.targetIndex.get(id) : null;
    if (!info) {
      if (target?.zoneId) this.flyToZone(target.zoneId);
      return;
    }

    const boxRadius = Math.max(0.8, info.size.length() * 0.55);
    const dist = Math.max(4.4, Math.min(10.5, boxRadius * 3.1));

    const zone = target?.zoneId ? this.zones.find((z) => z.id === target.zoneId) : null;
    const dir = new THREE.Vector3();
    if (zone && Array.isArray(zone.pos) && Array.isArray(zone.target)) {
      dir.set(zone.pos[0] - zone.target[0], zone.pos[1] - zone.target[1], zone.pos[2] - zone.target[2]);
    } else {
      dir.subVectors(this.camera.position, this.controls.target);
    }
    dir.y = Math.max(0.35, Math.min(0.8, dir.y / Math.max(1, dir.length())));
    if (dir.lengthSq() < 0.001) dir.set(0, 0.55, 1);
    dir.normalize();

    const toTarget = info.center.clone();
    toTarget.x = Math.max(TARGET_CLAMP.minX, Math.min(TARGET_CLAMP.maxX, toTarget.x));
    toTarget.y = Math.max(TARGET_CLAMP.minY, Math.min(TARGET_CLAMP.maxY, toTarget.y));
    toTarget.z = Math.max(TARGET_CLAMP.minZ, Math.min(TARGET_CLAMP.maxZ, toTarget.z));

    const toPos = toTarget.clone().addScaledVector(dir, dist);
    toPos.y = Math.max(2.1, toPos.y);

    if (target?.zoneId) {
      this.activeZoneId = target.zoneId;
      this._syncActiveZoneUi();
    }
    this._startCameraTween(toPos, toTarget, 700);
  }

  flyTo(x, y, zoom) {
    if (x && typeof x === 'object') {
      this.flyToTarget(x);
      return;
    }
    const overview = this.zones.find((z) => z.id === 'overview') || this.zones[0];
    if (overview) {
      this.flyToZone(overview.id);
    } else {
      this._startCameraTween(new THREE.Vector3(0, 11.8, 23.5), new THREE.Vector3(0, 0.8, 0.5), 650);
    }
    void y;
    void zoom;
  }

  zoomBy(factor) {
    if (!Number.isFinite(factor) || factor <= 0) return;
    this.cameraTween = null;
    const offset = this.camera.position.clone().sub(this.controls.target);
    const nextLen = Math.max(
      this.controls.minDistance,
      Math.min(this.controls.maxDistance, offset.length() / factor)
    );
    offset.setLength(nextLen);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
    this._reportZoomPct(true);
    this._renderOnce();
  }

  toggleFitMode() {
    this.fitToContainer();
  }

  fitToContainer() {
    const firstZone = this.zones.find((z) => z.id === 'overview') || this.zones[0];
    if (firstZone) {
      this.flyToZone(firstZone.id);
    }
  }

  handleResize() {
    if (this.destroyed) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this._renderOnce();
  }

  pause() {
    this.paused = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  resume() {
    if (this.destroyed) return;
    if (!this.paused && this.rafId) return;
    this.paused = false;
    this.lastFrameTime = performance.now();
    this.fpsAccum = 0;
    this.fpsFrames = 0;
    this.lastStatsUpdate = this.lastFrameTime;
    const tick = (now) => {
      if (this.paused || this.destroyed) return;
      this.rafId = requestAnimationFrame(tick);
      this._stepFrame(now);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _clampTarget() {
    const t = this.controls.target;
    t.x = Math.max(TARGET_CLAMP.minX, Math.min(TARGET_CLAMP.maxX, t.x));
    t.y = Math.max(TARGET_CLAMP.minY, Math.min(TARGET_CLAMP.maxY, t.y));
    t.z = Math.max(TARGET_CLAMP.minZ, Math.min(TARGET_CLAMP.maxZ, t.z));
  }

  _reportZoomPct(force = false) {
    const dist = this.camera.position.distanceTo(this.controls.target);
    const pct = Math.max(25, Math.min(600, Math.round((BASE_ZOOM_DISTANCE / Math.max(0.5, dist)) * 100)));
    if (force || Math.abs(pct - this.lastZoomPct) >= 2) {
      this.lastZoomPct = pct;
      this.callbacks.onZoomChange?.(pct);
    }
  }

  _stepFrame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsed += dt;

    if (this.cameraTween) {
      const p = Math.min(1, (now - this.cameraTween.start) / this.cameraTween.duration);
      const ease = 1 - Math.pow(1 - p, 3);
      this.camera.position.lerpVectors(this.cameraTween.fromPos, this.cameraTween.toPos, ease);
      this.controls.target.lerpVectors(this.cameraTween.fromTarget, this.cameraTween.toTarget, ease);
      if (p >= 1) this.cameraTween = null;
    }

    this.controls.update();
    this._clampTarget();
    this._updateAnimations(now);
    this._reportZoomPct(false);
    this.renderer.render(this.scene, this.camera);

    if (this.isDev && this.statsEl) {
      this.fpsAccum += dt;
      this.fpsFrames += 1;
      if (now - this.lastStatsUpdate >= 500) {
        const fps = Math.round(this.fpsFrames / Math.max(0.001, this.fpsAccum));
        const calls = this.renderer.info.render.calls;
        this.statsEl.textContent = `${fps} FPS · ${calls} Calls`;
        this.fpsAccum = 0;
        this.fpsFrames = 0;
        this.lastStatsUpdate = now;
      }
    }
  }

  _renderOnce() {
    if (this.destroyed) return;
    this.controls.update();
    this._clampTarget();
    this.renderer.render(this.scene, this.camera);
  }

  _updateAnimations(now) {
    const t = this.elapsed;

    if (this.animNodes.navibot) {
      const { node, basePos } = this.animNodes.navibot;
      node.position.y = basePos.y + Math.sin(t * 2.4) * 0.14;
    }
    if (this.animNodes.blueShell && !this.activeBounces.has('blue_shell_crash')) {
      const { node, baseScale } = this.animNodes.blueShell;
      const pulse = 1 + Math.sin(t * 3.1) * 0.028;
      node.scale.copy(baseScale).multiplyScalar(pulse);
    }
    for (const c of this.animNodes.coins) {
      c.node.rotation.y = c.baseRotY + t * 2.1;
    }
    for (const b of this.animNodes.blocks) {
      b.node.position.y = b.basePos.y + Math.sin(t * 1.8 + b.idx * 1.7) * 0.08;
    }

    if (this.hintRing?.visible) {
      const base = this.hintRing.userData.baseScale || 1.2;
      const speed = this.hintStage >= 3 ? 5.0 : 2.6;
      const amp = this.hintStage >= 3 ? 0.16 : 0.1;
      const s = base * (1 + Math.sin(t * speed) * amp);
      this.hintRing.scale.set(s, s, 1);
      this.hintRing.material.opacity = this.hintStage >= 3 ? 0.72 + Math.sin(t * speed) * 0.2 : 0.56 + Math.sin(t * speed) * 0.16;
    }

    for (const [id, b] of this.activeBounces) {
      const p = (now - b.start) / b.duration;
      if (p >= 1) {
        b.node.scale.copy(b.baseScale);
        this.activeBounces.delete(id);
      } else {
        const bounce = 1 + Math.sin(p * Math.PI * 3) * (1 - p) * 0.26;
        b.node.scale.copy(b.baseScale).multiplyScalar(bounce);
      }
    }

    for (let i = this.activeBursts.length - 1; i >= 0; i--) {
      const burst = this.activeBursts[i];
      const p = (now - burst.start) / burst.duration;
      if (p >= 1) {
        this.effectsGroup.remove(burst.points);
        burst.geo.dispose();
        burst.mat.dispose();
        this.activeBursts.splice(i, 1);
        continue;
      }
      const posAttr = burst.geo.getAttribute('position');
      const arr = posAttr.array;
      const v = burst.velocities;
      for (let k = 0; k < arr.length; k += 3) {
        arr[k] += v[k] * 0.016;
        arr[k + 1] += (v[k + 1] - p * 3.8) * 0.016;
        arr[k + 2] += v[k + 2] * 0.016;
      }
      posAttr.needsUpdate = true;
      burst.mat.opacity = 1 - p * p;
    }
  }

  _handlePointerDown(e) {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.callbacks.onUserActivity?.();
    if (this.activePointers.size > 1) {
      this.pinchOrDrag = true;
      this.downPointer = null;
      return;
    }
    this.pinchOrDrag = false;
    this.downPointer = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: performance.now()
    };
  }

  _handlePointerMove(e) {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.downPointer && this.downPointer.id === e.pointerId) {
      if (Math.hypot(e.clientX - this.downPointer.x, e.clientY - this.downPointer.y) > 10) {
        this.pinchOrDrag = true;
      }
    }
  }

  _handlePointerCancel(e) {
    this.activePointers.delete(e.pointerId);
    if (this.downPointer?.id === e.pointerId) this.downPointer = null;
  }

  _handlePointerUp(e) {
    this.activePointers.delete(e.pointerId);
    const down = this.downPointer;
    if (!down || down.id !== e.pointerId) return;
    this.downPointer = null;

    const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const dur = performance.now() - down.time;
    if (this.pinchOrDrag || dist > 10 || dur >= 450) return;

    this._tryTapHit(e.clientX, e.clientY);
  }

  _tryTapHit(clientX, clientY) {
    if (!this.modelRoot) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const ndcX = (px / rect.width) * 2 - 1;
    const ndcY = -(py / rect.height) * 2 + 1;

    const unfoundById = new Map();
    for (const t of this.targets) {
      if (t?.id && !this.foundIds.has(t.id)) {
        unfoundById.set(t.id, t);
      }
    }
    if (unfoundById.size === 0) return;

    // 1) Direct raycast hitting any descendant of a TARGET_* node
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hits = this.raycaster.intersectObject(this.modelRoot, true);
    for (const hit of hits) {
      let cur = hit.object;
      while (cur) {
        const tid = this.nodeToTargetId.get(cur.name);
        if (tid && unfoundById.has(tid)) {
          this.callbacks.onTargetHit?.(unfoundById.get(tid));
          return;
        }
        cur = cur.parent;
      }
    }

    // 2) Touch-friendly 32px screen-space center fallback
    let bestTarget = null;
    let bestDist = 32;
    for (const [tid, target] of unfoundById) {
      const info = this.targetIndex.get(tid);
      if (!info) continue;
      this.tmpVec.copy(info.center);
      this.tmpNdc.copy(this.tmpVec).project(this.camera);
      if (this.tmpNdc.z < -1 || this.tmpNdc.z > 1) continue;
      const sx = (this.tmpNdc.x * 0.5 + 0.5) * rect.width;
      const sy = (-this.tmpNdc.y * 0.5 + 0.5) * rect.height;
      const d = Math.hypot(px - sx, py - sy);
      if (d <= bestDist) {
        bestDist = d;
        bestTarget = target;
      }
    }
    if (bestTarget) {
      this.callbacks.onTargetHit?.(bestTarget);
    }
  }

  destroy() {
    this.destroyed = true;
    this.pause();
    const dom = this.renderer?.domElement;
    if (dom) {
      dom.removeEventListener('pointerdown', this._onPointerDown);
      dom.removeEventListener('pointermove', this._onPointerMove);
      dom.removeEventListener('pointerup', this._onPointerUp);
      dom.removeEventListener('pointercancel', this._onPointerCancel);
      dom.removeEventListener('webglcontextlost', this._onContextLost, false);
      dom.removeEventListener('webglcontextrestored', this._onContextRestored, false);
    }
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    window.removeEventListener('resize', this._onWindowResize);
    this.controls?.removeEventListener('start', this._onControlsStart);
    this.controls?.dispose();
    this._disposeCurrentModel();
    this.hintRing?.geometry?.dispose();
    this.hintRing?.material?.dispose();
    this.sharedCheckTex?.dispose();
    this.sharedGlitterTex?.dispose();
    this.envRT?.dispose();
    this.renderer?.dispose();
  }
}
