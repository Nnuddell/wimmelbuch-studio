import * as THREE from 'three';
import { GLTFLoader } from './vendor/three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/three/addons/libs/meshopt_decoder.module.js';
import { createTwoTapSkipGuard } from './intro-comic.js';
import { escapeHtml } from './utils/html.js';
import {
  HUB3D_ASSET_FALLBACK_BYTES,
  createHub3dProgressTracker,
  detectWebGlSupport
} from './room-tour.js';
import {
  HUB3D_ASSETS,
  HUB3D_LM_SCALE,
  HUB3D_LM_INTENSITY,
  HUB3D_ROOM_HDR_MAX,
  HUB3D_SKY_HDR_MAX,
  resolveHub3dAssetUrl,
  applyLightmapOnlyIblPatch,
  loadTextureAsync,
  loadGlbAsync,
  loadHdrWebpEnvTexture,
  computeTightIndexedBounds,
  computeEnvMapIntensity,
  createCoffeeSteam,
  createPlanarMirror,
  createSunDustMotes,
  buildMergedMeshesByMaterial,
  disposeSceneResources
} from './apartment-3d-env.js';
import { createBookshelf3D } from './apartment-bookshelf-3d.js';
import { createCollectibles3D } from './apartment-collectibles-3d.js';
import { createTrophyInspector3D } from './trophy-inspector-3d.js';
import { buildCollectiblesModel, createCollectiblesArchiveUi } from './collectibles-ui.js';
import { createHub3dOptionsUi } from './hub3d-options-ui.js';

export { HUB3D_ASSETS, HUB3D_LM_SCALE, HUB3D_LM_INTENSITY, HUB3D_ROOM_HDR_MAX, HUB3D_SKY_HDR_MAX };
export const HUB3D_HUB_ORIGIN = Object.freeze({ x: 0.0, y: 1.28, z: -0.5 });
export const HUB3D_HUB_TARGET = Object.freeze({ x: 0.0, y: 1.22, z: -4.97 });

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
    label: 'Pinnwand',
    icon: '📌',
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
    id: 'vitrine',
    label: 'Vitrine',
    icon: '🏆',
    anchor: 'Anchor_Cam_Vitrine',
    targetAnchor: 'Anchor_Cam_Vitrine_Target',
    hotspotAnchor: 'Anchor_Hotspot_Vitrine',
    durationMs: 2350
  }),
  Object.freeze({
    id: 'chair',
    label: 'Cloud-Sessel',
    icon: '🛋️',
    anchor: 'Anchor_Cam_Chair',
    targetAnchor: 'Anchor_Cam_Chair_Target',
    hotspotAnchor: null,
    durationMs: 2500
  })
]);

const STATION_MAP = new Map(HUB3D_STATIONS.map((s) => [s.id, s]));

export const isWebGlAvailable = detectWebGlSupport;

export function isHub3dRequested(search = typeof window !== 'undefined' ? window.location.search : '') {
  try {
    return new URLSearchParams(search).get('hub3d') === '1';
  } catch {
    return false;
  }
}

export function computeHotspotScreenPlacement({
  ndcX = 0,
  ndcY = 0,
  ndcZ = 0,
  width = 1280,
  height = 720,
  pillWidth = 132,
  minMarginX = 68,
  topMargin = 68,
  bottomMargin = 88
} = {}) {
  const w = Math.max(1, Number(width) || 1280);
  const h = Math.max(1, Number(height) || 720);
  if (ndcZ < -1 || ndcZ > 1) {
    return { visible: false, x: 0, y: 0 };
  }
  const x = (ndcX * 0.5 + 0.5) * w;
  const y = (-ndcY * 0.5 + 0.5) * h;
  const marginX = Math.max(minMarginX, Math.ceil((Number(pillWidth) || 0) * 0.5) + 8);
  const maxX = w - marginX;
  const maxY = h - bottomMargin;
  const visible = maxX >= marginX && maxY >= topMargin && x >= marginX && x <= maxX && y >= topMargin && y <= maxY;
  return { visible, x, y };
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

function getCameraFov(width, height) {
  return height > width ? 68 : 52;
}

function getDoorCameraFov(width, height) {
  const w = Math.max(1, Number(width) || 1280);
  const h = Math.max(1, Number(height) || 720);
  const aspect = w / h;
  if (h > w) {
    // door-poster-mobile.webp: 9:16, lens=21mm, sensor_fit=AUTO (vertical 36mm -> vFov=81.20°)
    const posterAspect = 9 / 16;
    const baseHalfTanV = 18 / 21;
    const halfTanV = aspect > posterAspect ? (baseHalfTanV * posterAspect) / aspect : baseHalfTanV;
    return THREE.MathUtils.radToDeg(2 * Math.atan(halfTanV));
  }
  // door-poster-desktop.webp: 16:9, lens=17.5mm, sensor_fit=HORIZONTAL (36mm -> vFov=60.10° @ 16:9)
  const posterAspect = 16 / 9;
  const baseHalfTanH = 18 / 17.5;
  const halfTanV = aspect >= posterAspect ? baseHalfTanH / aspect : baseHalfTanH / posterAspect;
  return THREE.MathUtils.radToDeg(2 * Math.atan(halfTanV));
}

function makePose(pos, target) {
  const m = new THREE.Matrix4().lookAt(pos, target, new THREE.Vector3(0, 1, 0));
  const quat = new THREE.Quaternion().setFromRotationMatrix(m);
  return { pos: pos.clone(), target: target.clone(), quat };
}

export function createApartmentHub3D({
  stageEl = null,
  overlays = null,
  startMode = 'door',
  behindPoster = false,
  getSnapshot = () => ({}),
  isExternalOverlayOpen = () => false,
  onDoorEnter = null,
  onDoorDirect = null,
  onStationChange = () => {},
  onOpenBook = () => {},
  onLockedBookTap = () => {},
  onToggleSound = () => {},
  onShowBossCert = () => {},
  optionsActions = {},
  onProgress = () => {},
  onReady = () => {},
  onError = () => {}
} = {}) {
  if (!stageEl || !detectWebGlSupport()) {
    onError(new Error('WebGL nicht verfügbar.'));
    return null;
  }

  const canvasHost = stageEl.querySelector('#hub3d-canvas-host') || stageEl;
  const doorEl = stageEl.querySelector('#hub3d-door-overlay');
  const enterBtn = stageEl.querySelector('#btn-hub3d-enter');
  const directBtn = stageEl.querySelector('#btn-hub3d-direct');
  const backHubBtn = stageEl.querySelector('#btn-hub3d-back');
  const archiveBtn = stageEl.querySelector('#btn-hub3d-archive');
  const hotspotLayer = stageEl.querySelector('#hub3d-hotspots');
  const dockEl = stageEl.querySelector('#hub3d-dock');
  const statusEl = stageEl.querySelector('#hub3d-loading');
  const loadingLabelEl = statusEl?.querySelector('#hub3d-loading-label') || null;
  const loadingPctEl = statusEl?.querySelector('#hub3d-loading-pct') || null;
  const loadingTrackEl = statusEl?.querySelector('#hub3d-loading-track') || null;
  const loadingFillEl = statusEl?.querySelector('#hub3d-loading-fill') || null;
  const perfEl = stageEl.querySelector('#hub3d-perf');
  const skipHintEl = stageEl.querySelector('#hub3d-skip-hint');
  const bookCardEl = stageEl.querySelector('#hub3d-book-card');
  const detailCardEl = stageEl.querySelector('#hub3d-collectible-card');
  const optionsPanelEl = stageEl.querySelector('#hub3d-options-panel');
  const collectiblesModalEl = document.getElementById('hub3d-collectibles-modal');

  let disposed = false;
  let paused = false;
  let hiddenPaused = false;
  let hiddenAt = 0;
  let contextLost = false;
  let contextLostTimer = 0;
  let contextResumeCheckTimer = 0;
  let rafId = 0;
  let mode = 'loading'; // 'loading' | 'door' | 'intro' | 'outro' | 'hub' | 'travel' | 'station'
  let activeStation = 'hub';
  let introStartAt = 0;
  let outroStartAt = 0;
  let skipHintTimer = 0;
  let loadingFadeTimer = 0;
  let stageW = 1280;
  let stageH = 720;
  let activePointerId = null;
  let lastBookshelfSig = '';
  let lastCollectibles3dSig = '';
  let lastCollectiblesArchiveSig = '';
  let mirrorDynamicDirty = true;
  const uiCleanups = [];
  const skipGuard = createTwoTapSkipGuard({ windowMs: 2600 });

  // Orbit look state for 360 hub & all stations (YXZ yaw/pitch)
  let hubOrigin = new THREE.Vector3(HUB3D_HUB_ORIGIN.x, HUB3D_HUB_ORIGIN.y, HUB3D_HUB_ORIGIN.z);
  let stationRestYaw = 0;
  let stationRestPitch = -0.02;
  let targetYaw = 0;
  let targetPitch = -0.02;
  let curYaw = 0;
  let curPitch = -0.02;
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragMoved = 0;
  let lastEmptyTapAt = 0;
  let lastEmptyTapX = 0;
  let lastEmptyTapY = 0;

  // Transition state
  let travelFromPos = new THREE.Vector3();
  let travelFromQuat = new THREE.Quaternion();
  let travelToPos = new THREE.Vector3();
  let travelToQuat = new THREE.Quaternion();
  let travelStartAt = 0;
  let travelDurMs = 1200;
  let travelTargetStation = 'hub';
  let travelOnArrive = null;

  // Performance counter
  let fpsFrames = 0;
  let fpsLastAt = performance.now();
  let lastFps = 0;
  let loadTimeMs = 0;
  let lastFrameAt = performance.now();

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.domElement.className = 'hub3d-canvas';
  canvasHost.innerHTML = '';
  canvasHost.appendChild(renderer.domElement);
  const maxAnisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy?.() || 4);

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x201812);
  const dustMotes = createSunDustMotes(scene);
  const camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.08, 60);
  camera.rotation.order = 'YXZ';

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const anchors = new Map();
  let roomRoot = null;
  let doorPivot = null;
  let handlePivot = null;
  let handleLever = null;
  let heroMug = null;
  let heroMugBasePos = null;
  let heroMugBaseRot = null;
  let vitrineDoorL = null;
  let vitrineDoorR = null;
  let vitrineDoorDeg = 0;
  let vitrineDoorTargetDeg = 0;
  const turntableMeshes = [];
  let turntableSpeed = 1.15;
  let turntableTargetSpeed = 1.15;
  let planarMirror = null;
  let coffeeSteam = null;
  let introSpline = null;
  let introTargetSpline = null;
  let introStartFov = 52;
  let introEndFov = 52;
  let outroSpline = null;
  let outroStartPos = new THREE.Vector3();
  let outroDoorPos = new THREE.Vector3(0, 1.24, 4.36);
  let outroDoorTgt = new THREE.Vector3(0, 1.18, 2.40);
  let outroEndQuat = new THREE.Quaternion();
  let outroStartFov = 52;
  let outroEndFov = 60.1;
  const candleFlames = [];
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const hotspotButtons = new Map();
  const projVec = new THREE.Vector3();
  const tmpHotspotPos = new THREE.Vector3();
  const HOTSPOT_FALLBACK = new THREE.Vector3(0, 1.5, -4.5);
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Dynamic Etappe-2 subsystems
  let bookshelf3d = null;
  let collectibles3d = null;
  let trophyInspector = null;
  const closeTrophyInspector = ({ immediate = false, fromHistory = false, fromOverlay = false } = {}) => {
    trophyInspector?.close({ immediate });
    collectiblesArchive.hideDetail();
    collectibles3d?.clearSelection();
    if (!fromOverlay && overlays?.isOpen?.('hub3d-trophy-inspector')) {
      overlays.closeOverlay('hub3d-trophy-inspector', { fromHistory, invokeOnClose: false });
    }
  };
  const openTrophyInspectorOverlay = ({ fromArchive = false } = {}) => {
    const opts = {
      allowEscape: true,
      onClose: () => closeTrophyInspector({ fromOverlay: true })
    };
    if (fromArchive && overlays?.isOpen?.('hub3d-collectibles')) {
      overlays.transitionOverlay('hub3d-collectibles', 'hub3d-trophy-inspector', opts);
    } else {
      overlays?.openOverlay?.('hub3d-trophy-inspector', opts);
    }
  };
  const inspectTrophyById = (trophyId) => {
    if (!collectibles3d || !trophyInspector) return false;
    const entry = collectibles3d.getTrophyEntry(trophyId);
    if (!entry?.item?.unlocked || !entry?.group) return false;
    const fromArchive = Boolean(overlays?.isOpen?.('hub3d-collectibles'));
    if (!fromArchive) {
      collectiblesArchive.closeModal({ fromHistory: false });
    }
    const started = trophyInspector.open(entry.group, entry.item, {
      onClose: () => {
        collectibles3d?.clearSelection();
      }
    });
    if (started) {
      collectiblesArchive.showDetail(entry.item, { inspecting: true });
      openTrophyInspectorOverlay({ fromArchive });
    }
    return started;
  };
  const collectiblesArchive = createCollectiblesArchiveUi({
    detailCardEl,
    modalEl: collectiblesModalEl,
    archiveBtnEl: archiveBtn,
    overlays,
    onOpenBossCert: onShowBossCert,
    onInspectTrophy3D: (id) => inspectTrophyById(id),
    onCloseDetail: () => closeTrophyInspector()
  });
  const optionsUi = createHub3dOptionsUi({
    panelEl: optionsPanelEl,
    actions: {
      ...optionsActions,
      onToggleSound,
      onReplayRoomIntro: () => startIntro(),
      onClose: () => goToStation('hub')
    }
  });

  function clearLoadingFadeTimer() {
    if (loadingFadeTimer) {
      clearTimeout(loadingFadeTimer);
      loadingFadeTimer = 0;
    }
  }

  function updateLoadingUi({ percent = 0, label = '', phase = 'assets', errorText = '' } = {}) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    if (statusEl) {
      if (errorText) {
        statusEl.classList.add('is-error');
        statusEl.classList.remove('hidden', 'is-fading-out');
        if (loadingLabelEl) loadingLabelEl.textContent = errorText;
        else statusEl.textContent = errorText;
        if (loadingPctEl) loadingPctEl.textContent = '!';
        return;
      }
      statusEl.classList.remove('is-error');
      if (loadingFillEl?.style) loadingFillEl.style.width = `${pct}%`;
      loadingTrackEl?.setAttribute('aria-valuenow', String(pct));
      if (loadingPctEl) loadingPctEl.textContent = `${pct} %`;
      if (label) {
        if (loadingLabelEl) loadingLabelEl.textContent = label;
        else statusEl.textContent = label;
      }
      if (!behindPoster) {
        clearLoadingFadeTimer();
        statusEl.classList.remove('hidden', 'is-fading-out');
      } else {
        statusEl.classList.add('hidden');
        statusEl.classList.remove('is-fading-out');
      }
    }
    if (!errorText) {
      onProgress({ percent: pct, label, phase });
    }
  }

  function hideLoadingSplash({ immediate = false } = {}) {
    if (!statusEl) return;
    clearLoadingFadeTimer();
    if (behindPoster || immediate || reducedMotion) {
      statusEl.classList.add('hidden');
      statusEl.classList.remove('is-fading-out');
      return;
    }
    statusEl.classList.add('is-fading-out');
    loadingFadeTimer = setTimeout(() => {
      loadingFadeTimer = 0;
      if (disposed) return;
      statusEl.classList.add('hidden');
      statusEl.classList.remove('is-fading-out');
    }, 340);
  }

  function getStageSize() {
    const rect = stageEl.getBoundingClientRect();
    return {
      w: Math.max(1, Math.round(rect.width || window.innerWidth)),
      h: Math.max(1, Math.round(rect.height || window.innerHeight))
    };
  }

  function applyFov(nextFov) {
    if (!Number.isFinite(nextFov)) return;
    if (Math.abs(camera.fov - nextFov) > 0.01) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
  }

  function resolveDoorPose() {
    const { w, h } = getStageSize();
    if (h > w) {
      return {
        pos: new THREE.Vector3(0, 1.24, 4.16),
        tgt: new THREE.Vector3(0, 1.24 - Math.tan(THREE.MathUtils.degToRad(2.0)) * 1.76, 2.40),
        fov: getDoorCameraFov(w, h)
      };
    }
    return {
      pos: new THREE.Vector3(0, 1.24, 4.36),
      tgt: new THREE.Vector3(0, 1.24 - Math.tan(THREE.MathUtils.degToRad(1.8)) * 1.96, 2.40),
      fov: getDoorCameraFov(w, h)
    };
  }

  function rebuildIntroSplines() {
    const { w, h } = getStageSize();
    const doorPose = resolveDoorPose();
    const hubPos = new THREE.Vector3(HUB3D_HUB_ORIGIN.x, HUB3D_HUB_ORIGIN.y, HUB3D_HUB_ORIGIN.z);
    const hubTgt = new THREE.Vector3(HUB3D_HUB_TARGET.x, HUB3D_HUB_TARGET.y, HUB3D_HUB_TARGET.z);
    const wpPoints = [
      doorPose.pos.clone(),
      new THREE.Vector3(0.0, 1.25, 2.10),
      new THREE.Vector3(0.0, 1.26, 0.45),
      hubPos
    ];
    const tgtPoints = [
      doorPose.tgt.clone(),
      new THREE.Vector3(0.0, 1.20, -0.50),
      new THREE.Vector3(0.0, 1.22, -3.20),
      hubTgt
    ];
    introSpline = new THREE.CatmullRomCurve3(wpPoints, false, 'centripetal', 0.45);
    introTargetSpline = new THREE.CatmullRomCurve3(tgtPoints, false, 'centripetal', 0.45);
    introStartFov = doorPose.fov;
    introEndFov = getCameraFov(w, h);
    return doorPose;
  }

  function resize() {
    if (disposed) return;
    const { w, h } = getStageSize();
    stageW = w;
    stageH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (mode === 'door') {
      const doorPose = resolveDoorPose();
      const pose = makePose(doorPose.pos, doorPose.tgt);
      camera.position.copy(pose.pos);
      camera.quaternion.copy(pose.quat);
      camera.fov = doorPose.fov;
    } else if (mode === 'intro') {
      const doorPose = resolveDoorPose();
      introStartFov = doorPose.fov;
      introEndFov = getCameraFov(w, h);
    } else if (mode === 'outro') {
      const doorPose = resolveDoorPose();
      outroStartFov = getCameraFov(w, h);
      outroEndFov = doorPose.fov;
      outroDoorPos.copy(doorPose.pos);
      outroDoorTgt.copy(doorPose.tgt);
      outroEndQuat.copy(makePose(outroDoorPos, outroDoorTgt).quat);
    } else if (mode === 'station' && STATION_MAP.has(activeStation)) {
      camera.fov = getCameraFov(w, h);
      const st = STATION_MAP.get(activeStation);
      const relYaw = targetYaw - stationRestYaw;
      const relPitch = targetPitch - stationRestPitch;
      const rawPos = getWorldPos(st.anchor, camera.position);
      const rawTgt = getWorldPos(st.targetAnchor, new THREE.Vector3(0, 1.2, -4.97));
      const resolved = resolveStationPose(st.id, rawPos, rawTgt);
      const pose = makePose(resolved.pos, resolved.tgt);
      camera.position.copy(pose.pos);
      tmpEuler.setFromQuaternion(pose.quat, 'YXZ');
      stationRestYaw = tmpEuler.y;
      stationRestPitch = clamp(tmpEuler.x, -0.58, 0.48);
      targetYaw = stationRestYaw + relYaw;
      targetPitch = clamp(stationRestPitch + relPitch, -0.58, 0.48);
      curYaw = targetYaw;
      curPitch = targetPitch;
      camera.rotation.set(curPitch, curYaw, 0, 'YXZ');
    } else {
      camera.fov = getCameraFov(w, h);
    }
    camera.updateProjectionMatrix();
    planarMirror?.markDirty?.();
  }

  function getWorldPos(name, fallback) {
    const obj = anchors.get(name);
    if (!obj) return fallback.clone();
    const v = new THREE.Vector3();
    obj.getWorldPosition(v);
    return v;
  }

  function areHotspotsActive() {
    return mode === 'hub' || (mode === 'station' && activeStation !== 'chair');
  }

  function updateUiChrome() {
    stageEl.dataset.hub3dMode = mode;
    stageEl.dataset.hub3dStation = activeStation;
    const inHub = mode === 'hub';
    const inStation = mode === 'station';
    const showArchive = inHub || (inStation && (activeStation === 'vitrine' || activeStation === 'desk'));
    const showHotspots = areHotspotsActive();
    doorEl?.classList.toggle('hidden', mode !== 'door');
    dockEl?.classList.toggle('hidden', !inHub && !inStation && mode !== 'travel');
    backHubBtn?.classList.toggle('hidden', !inStation || activeStation === 'chair');
    archiveBtn?.classList.toggle('hidden', !showArchive);
    hotspotLayer?.classList.toggle('hidden', !showHotspots);
    if (showHotspots) updateHotspotPositions();
    optionsUi.setVisible(inStation && activeStation === 'bar');
    if (!(inStation && activeStation === 'shelf')) {
      bookshelf3d?.clearSelection();
    }
    if (!(inStation && (activeStation === 'vitrine' || activeStation === 'desk'))) {
      closeTrophyInspector({ immediate: true });
    }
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

  function setVitrineDoorPose(deg = 0) {
    vitrineDoorDeg = deg;
    if (vitrineDoorL) vitrineDoorL.rotation.y = THREE.MathUtils.degToRad(deg);
    if (vitrineDoorR) vitrineDoorR.rotation.y = -THREE.MathUtils.degToRad(deg);
  }

  function resetHeroMug() {
    if (!heroMug || !heroMugBasePos || !heroMugBaseRot) return;
    heroMug.visible = true;
    heroMug.position.copy(heroMugBasePos);
    heroMug.rotation.copy(heroMugBaseRot);
  }

  function setSoundVisualState(enabled) {
    turntableTargetSpeed = enabled && !reducedMotion ? 1.15 : 0.0;
    if (reducedMotion) turntableSpeed = 0.0;
  }

  function buildBookshelfSig(snap) {
    const books = Array.isArray(snap?.books) ? snap.books : [];
    const unlockMap = snap?.unlockMap || {};
    const progMap = snap?.progressByBook || {};
    const badgesKey = Object.keys(snap?.badgesByScene || {}).sort().join(',');
    const whatsNewKey = (snap?.whatsNewItems || []).map((w) => `${w.bookId || ''}:${w.sceneId || ''}`).sort().join(',');
    const bookKeys = books.map((b) => {
      const unlocked = unlockMap[b.id]?.unlocked === false ? 0 : 1;
      const p = snap?.getBookProgress
        ? snap.getBookProgress(b)
        : (() => {
            const bm = progMap[b.id] || {};
            let f = 0;
            for (const sc of b.scenes || []) {
              if (Array.isArray(bm[sc.id])) f += bm[sc.id].length;
            }
            return { found: f, total: Number(b.totalTargets) || 0, isComplete: false };
          })();
      return `${b.id}:${unlocked}:${p.found}/${p.total}:${p.isComplete ? 1 : 0}`;
    }).join('|');
    return `${snap?.activeBookId || ''}|${snap?.starterBookId || ''}|${snap?.freshUnlockBookId || ''}|${badgesKey}|${whatsNewKey}|${bookKeys}`;
  }

  function buildCollectiblesSig(model) {
    const tKey = (model?.trophies || []).map((t) => `${t.id}:${t.unlocked ? 1 : 0}:${t.bestText || ''}:${t.subtitle || ''}`).join('|');
    const mKey = (model?.pinboard?.murals || []).map((m) => `${m.id}:${m.doneCount}/${m.totalSlots}`).join('|');
    const cKey = (model?.pinboard?.certificates || []).map((c) => `${c.id}:${c.unlocked ? 1 : 0}:${c.bestText || ''}`).join('|');
    const sc = model?.pinboard?.statusCard;
    const sKey = sc ? `${sc.foundTargets}/${sc.totalTargets}:${sc.booksCompleted}/${sc.booksTotal}:${sc.trophiesCollected}/${sc.trophiesTotal}:${sc.archiveCollected}/${sc.archiveTotal}` : '';
    return `${tKey}#${mKey}#${cKey}#${sKey}`;
  }

  function syncState(nextSnapshot = null) {
    if (disposed) return;
    const snap = nextSnapshot || getSnapshot() || {};
    const soundOn = snap.soundEnabled !== false;
    setSoundVisualState(soundOn);
    const shelfSig = buildBookshelfSig(snap);
    if (bookshelf3d && shelfSig !== lastBookshelfSig) {
      lastBookshelfSig = shelfSig;
      bookshelf3d.rebuild(snap);
      mirrorDynamicDirty = true;
      planarMirror?.markDirty?.();
    }
    const model = buildCollectiblesModel({
      books: snap.books,
      progressByBook: snap.progressByBook,
      bossVictoryByBook: snap.bossVictoryByBook,
      bossBestTimeByBook: snap.bossBestTimeByBook,
      lootInventory: snap.lootInventory,
      unlockMap: snap.unlockMap
    });
    const colSig = buildCollectiblesSig(model);
    if (collectibles3d && colSig !== lastCollectibles3dSig) {
      lastCollectibles3dSig = colSig;
      collectibles3d.rebuild(model);
      mirrorDynamicDirty = true;
      planarMirror?.markDirty?.();
    }
    if (colSig !== lastCollectiblesArchiveSig) {
      lastCollectiblesArchiveSig = colSig;
      collectiblesArchive.update(model);
    }
    optionsUi.update(snap.optionsState || { soundEnabled: soundOn });
  }

  function initLookFromPose(pos, quat) {
    camera.position.copy(pos);
    tmpEuler.setFromQuaternion(quat, 'YXZ');
    stationRestYaw = curYaw = targetYaw = tmpEuler.y;
    stationRestPitch = curPitch = targetPitch = clamp(tmpEuler.x, -0.58, 0.48);
    camera.rotation.set(curPitch, curYaw, 0, 'YXZ');
    camera.updateMatrixWorld();
  }

  function recenterCurrentView() {
    if (disposed || (mode !== 'hub' && mode !== 'station')) return false;
    const delta = Math.atan2(Math.sin(stationRestYaw - curYaw), Math.cos(stationRestYaw - curYaw));
    targetYaw = curYaw + delta;
    targetPitch = stationRestPitch;
    if (reducedMotion) {
      curYaw = targetYaw;
      curPitch = targetPitch;
      camera.rotation.set(curPitch, curYaw, 0, 'YXZ');
    }
    return true;
  }

  function resolveStationPose(stationId, basePos, baseTgt) {
    const pos = basePos.clone();
    const tgt = baseTgt.clone();
    const isPortrait = camera.aspect < 0.85;
    if (stationId === 'shelf') {
      pos.set(0.0, isPortrait ? 1.18 : 1.16, isPortrait ? -2.26 : -2.28);
      tgt.set(0.0, isPortrait ? 1.15 : 1.11, -4.82);
    } else if (stationId === 'desk') {
      pos.set(isPortrait ? 1.42 : 1.96, 1.44, -3.92);
      tgt.set(2.82, 1.44, -3.92);
    } else if (stationId === 'vitrine') {
      pos.set(isPortrait ? -1.48 : -1.50, 1.18, isPortrait ? -2.48 : -2.26);
      tgt.set(-1.52, 1.14, -0.255);
    } else if (stationId === 'bar') {
      if (isPortrait) {
        pos.set(0.68, 1.32, -1.36);
        tgt.set(2.48, 0.56, -1.36);
      } else {
        pos.set(0.98, 1.24, -1.46);
        tgt.set(2.48, 1.10, -1.60);
      }
    }
    return { pos, tgt };
  }

  function enterDoorImmediate() {
    if (disposed) return;
    mode = 'door';
    activeStation = 'door';
    vitrineDoorTargetDeg = 0;
    hideSkipHint();
    setDoorPose(0, 0);
    setVitrineDoorPose(0);
    resetHeroMug();
    const doorPose = resolveDoorPose();
    const pose = makePose(doorPose.pos, doorPose.tgt);
    camera.position.copy(pose.pos);
    camera.quaternion.copy(pose.quat);
    applyFov(doorPose.fov);
    updateUiChrome();
    onStationChange('door');
  }

  function enterHubImmediate() {
    if (disposed) return;
    mode = 'hub';
    activeStation = 'hub';
    vitrineDoorTargetDeg = 0;
    travelOnArrive = null;
    hideSkipHint();
    setDoorPose(0, 0);
    resetHeroMug();
    const { w, h } = getStageSize();
    applyFov(getCameraFov(w, h));
    hubOrigin = new THREE.Vector3(HUB3D_HUB_ORIGIN.x, HUB3D_HUB_ORIGIN.y, HUB3D_HUB_ORIGIN.z);
    const lookTgt = new THREE.Vector3(HUB3D_HUB_TARGET.x, HUB3D_HUB_TARGET.y, HUB3D_HUB_TARGET.z);
    const pose = makePose(hubOrigin, lookTgt);
    initLookFromPose(hubOrigin, pose.quat);
    updateUiChrome();
    onStationChange('hub');
  }

  function startIntro() {
    if (disposed) return;
    if (reducedMotion) {
      enterHubImmediate();
      return;
    }
    mode = 'intro';
    activeStation = 'intro';
    vitrineDoorTargetDeg = 0;
    travelOnArrive = null;
    const doorPose = rebuildIntroSplines();
    const startPose = makePose(doorPose.pos, doorPose.tgt);
    camera.position.copy(startPose.pos);
    camera.quaternion.copy(startPose.quat);
    applyFov(introStartFov);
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
    closeTrophyInspector({ immediate: true });
    if (reducedMotion) {
      enterDoorImmediate();
      return true;
    }
    vitrineDoorTargetDeg = 0;
    travelOnArrive = null;
    setDoorPose(0, 0);
    resetHeroMug();
    const { w, h } = getStageSize();
    const doorPose = resolveDoorPose();
    outroStartPos.copy(camera.position);
    outroDoorPos.copy(doorPose.pos);
    outroDoorTgt.copy(doorPose.tgt);
    outroEndQuat.copy(makePose(outroDoorPos, outroDoorTgt).quat);
    outroStartFov = getCameraFov(w, h);
    outroEndFov = doorPose.fov;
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

  function goToStation(stationId, { immediate = false, onArrive = null } = {}) {
    if (disposed || mode === 'loading' || mode === 'door') return;
    if (stationId === 'door') {
      startExitToStairwell();
      return;
    }
    const { w, h } = getStageSize();
    applyFov(getCameraFov(w, h));
    hideSkipHint();
    closeTrophyInspector({ immediate: true });
    bookshelf3d?.clearSelection();
    collectibles3d?.clearSelection();
    collectiblesArchive.hideDetail();

    if (stationId === 'hub') {
      vitrineDoorTargetDeg = 0;
      if (immediate || reducedMotion) {
        enterHubImmediate();
        onArrive?.();
        return;
      }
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
      travelOnArrive = onArrive || null;
      activeStation = 'hub';
      mode = 'travel';
      updateUiChrome();
      return;
    }

    const st = STATION_MAP.get(stationId);
    if (!st) return;
    const rawPos = getWorldPos(st.anchor, camera.position);
    const rawTgt = getWorldPos(st.targetAnchor, new THREE.Vector3(0, 1.2, -4.97));
    const { pos, tgt } = resolveStationPose(st.id, rawPos, rawTgt);
    const p = makePose(pos, tgt);

    vitrineDoorTargetDeg = st.id === 'vitrine' ? 105 : 0;
    activeStation = st.id;
    resetHeroMug();
    setDoorPose(0, 0);

    if (immediate || reducedMotion) {
      initLookFromPose(p.pos, p.quat);
      if (st.id === 'vitrine') setVitrineDoorPose(105);
      mode = 'station';
      travelOnArrive = null;
      updateUiChrome();
      onStationChange(activeStation);
      onArrive?.();
      return;
    }

    travelFromPos.copy(camera.position);
    travelFromQuat.copy(camera.quaternion);
    travelToPos.copy(p.pos);
    travelToQuat.copy(p.quat);
    travelDurMs = computeTravelDurationMs(st.durationMs);
    travelStartAt = performance.now();
    travelTargetStation = st.id;
    travelOnArrive = onArrive || null;
    mode = 'travel';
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
        if ((mode === 'hub' || mode === 'station') && st.id !== activeStation) goToStation(st.id);
      });
      hotspotLayer.appendChild(btn);
      hotspotButtons.set(st.id, { btn, anchorName: st.hotspotAnchor });
    }
    const doorBtn = document.createElement('button');
    doorBtn.type = 'button';
    doorBtn.className = 'hub3d-hotspot';
    doorBtn.dataset.station = 'door';
    doorBtn.setAttribute('aria-label', 'Hausflur');
    doorBtn.innerHTML = '<span class="hub3d-hotspot-dot" aria-hidden="true">🚪</span><span class="hub3d-hotspot-label">Hausflur</span>';
    doorBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (mode === 'hub' || mode === 'station') startExitToStairwell();
    });
    hotspotLayer.appendChild(doorBtn);
    hotspotButtons.set('door', { btn: doorBtn, anchorName: 'Anchor_Hotspot_Door' });
  }

  function updateHotspotPositions() {
    if (!areHotspotsActive() || !hotspotButtons.size) return;
    camera.updateMatrixWorld();
    const w = stageW || window.innerWidth;
    const h = stageH || window.innerHeight;
    for (const [sid, { btn, anchorName }] of hotspotButtons.entries()) {
      if (mode === 'station' && sid === activeStation) {
        btn.style.opacity = '0';
        btn.style.pointerEvents = 'none';
        continue;
      }
      const anchorObj = anchors.get(anchorName);
      if (anchorObj) anchorObj.getWorldPosition(tmpHotspotPos);
      else tmpHotspotPos.copy(HOTSPOT_FALLBACK);
      projVec.copy(tmpHotspotPos).project(camera);
      const placement = computeHotspotScreenPlacement({
        ndcX: projVec.x,
        ndcY: projVec.y,
        ndcZ: projVec.z,
        width: w,
        height: h,
        pillWidth: btn.offsetWidth || 132
      });
      if (!placement.visible) {
        btn.style.opacity = '0';
        btn.style.pointerEvents = 'none';
        continue;
      }
      btn.style.opacity = '1';
      btn.style.pointerEvents = 'auto';
      btn.style.transform = `translate3d(${placement.x.toFixed(1)}px, ${placement.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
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
    if (tSec >= 10.0) {
      enterHubImmediate();
      return;
    }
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

    const moveT = tSec < 1.15 ? 0 : easeInOutCubic(clamp((tSec - 1.15) / 8.5, 0, 1));
    if (introSpline && introTargetSpline) {
      camera.position.copy(introSpline.getPoint(moveT));
      camera.lookAt(introTargetSpline.getPoint(moveT));
      applyFov(introStartFov + (introEndFov - introStartFov) * moveT);
    }
  }

  function updateOutro(now) {
    const tSec = (now - outroStartAt) / 1000;
    if (tSec >= 9.0) {
      enterDoorImmediate();
      return;
    }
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

    if (outroSpline) {
      const moveU = easeInOutCubic(clamp(tSec / 6.5, 0, 1));
      const pos = outroSpline.getPoint(moveU);
      camera.position.copy(pos);
      const lookTarget = outroSpline.getPoint(Math.min(1, moveU + 0.14));
      if (lookTarget.distanceToSquared(pos) < 0.0001) lookTarget.set(0, 1.22, 4.8);
      const walkPoseQuat = makePose(pos, lookTarget).quat;
      if (tSec < 6.5) {
        camera.quaternion.copy(walkPoseQuat);
      } else {
        const blend = easeInOutQuart(clamp((tSec - 6.5) / 2.05, 0, 1));
        camera.quaternion.slerpQuaternions(walkPoseQuat, outroEndQuat, blend);
        applyFov(outroStartFov + (outroEndFov - outroStartFov) * blend);
      }
    }
  }

  function setRaycasterFromEvent(e) {
    const rect = stageEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointerNdc, camera);
    return true;
  }

  function onPointerDown(e) {
    if (paused || isExternalOverlayOpen()) return;
    if (e.isPrimary === false) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (dragging && activePointerId !== null && activePointerId !== e.pointerId) return;
    if (mode === 'intro' || mode === 'outro') {
      handleIntroTapSkip(e);
      return;
    }
    if (mode !== 'hub' && mode !== 'station') return;
    if (e.target.closest?.('button, .hub3d-book-card, .hub3d-collectible-card, .hub3d-options-panel, .modal-backdrop')) return;
    dragging = true;
    activePointerId = e.pointerId;
    dragMoved = 0;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    try {
      renderer.domElement.setPointerCapture?.(e.pointerId);
    } catch {
      // Optional
    }
  }

  function onPointerMove(e) {
    if (paused) return;
    if (dragging && activePointerId !== null && e.pointerId !== activePointerId) return;
    if (dragging && trophyInspector?.isActive()) {
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragMoved += Math.hypot(dx, dy);
      trophyInspector.rotateByDelta(dx, dy);
      renderer.domElement.style.cursor = 'grabbing';
      return;
    }
    if (trophyInspector?.isActive()) {
      renderer.domElement.style.cursor = 'grab';
      return;
    }
    if (dragging && (mode === 'hub' || mode === 'station')) {
      const dx = e.clientX - dragStartX;
      const dy = e.clientY - dragStartY;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragMoved += Math.hypot(dx, dy);
      const sens = camera.fov > 60 ? 0.0024 : 0.0019;
      targetYaw += dx * sens;
      targetPitch = clamp(targetPitch + dy * sens, -0.58, 0.48);
      return;
    }
    if (mode === 'station' && e.pointerType === 'mouse' && setRaycasterFromEvent(e)) {
      let hit = false;
      if (activeStation === 'shelf') hit = bookshelf3d?.handlePointerMove(raycaster) || false;
      else if (activeStation === 'vitrine' || activeStation === 'desk') hit = collectibles3d?.handlePointerMove(raycaster, activeStation) || false;
      else if (activeStation === 'bar' && turntableMeshes.length) hit = raycaster.intersectObjects(turntableMeshes, false).length > 0;
      renderer.domElement.style.cursor = hit ? 'pointer' : '';
    } else if (renderer.domElement.style.cursor) {
      renderer.domElement.style.cursor = '';
    }
  }

  function isDescendantOf(obj, ancestor) {
    let cur = obj;
    while (cur) {
      if (cur === ancestor) return true;
      cur = cur.parent;
    }
    return false;
  }

  function onPointerCancel(e) {
    if (!dragging) return;
    if (activePointerId !== null && e?.pointerId !== undefined && e.pointerId !== activePointerId) return;
    const pid = activePointerId;
    dragging = false;
    activePointerId = null;
    dragMoved = 0;
    try {
      if (pid !== null) renderer.domElement.releasePointerCapture?.(pid);
    } catch {
      // Optional
    }
  }

  function onPointerUp(e) {
    if (!dragging) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    dragging = false;
    activePointerId = null;
    try {
      renderer.domElement.releasePointerCapture?.(e.pointerId);
    } catch {
      // Optional
    }
    if (dragMoved >= 8 || e.target?.closest?.('button, .hub3d-book-card, .hub3d-collectible-card, .hub3d-options-panel, .modal-backdrop')) return;
    if (trophyInspector?.isActive()) {
      lastEmptyTapAt = 0;
      closeTrophyInspector();
      return;
    }
    if (!setRaycasterFromEvent(e)) return;

    if (mode === 'station' && activeStation === 'shelf') {
      if (bookshelf3d?.handlePointerTap(raycaster)) {
        lastEmptyTapAt = 0;
        return;
      }
    }
    if (mode === 'station' && (activeStation === 'vitrine' || activeStation === 'desk')) {
      if (collectibles3d?.handlePointerTap(raycaster, activeStation)) {
        lastEmptyTapAt = 0;
        return;
      }
      collectiblesArchive.hideDetail();
    }
    if (turntableMeshes.length && (mode === 'hub' || activeStation === 'bar')) {
      const ttHits = raycaster.intersectObjects(turntableMeshes, false);
      if (ttHits.length > 0 && ttHits[0].distance < 5.5) {
        lastEmptyTapAt = 0;
        onToggleSound();
        return;
      }
    }
    if ((mode === 'hub' || mode === 'station') && activeStation !== 'vitrine' && doorPivot) {
      const roomHits = roomRoot ? raycaster.intersectObject(roomRoot, true) : raycaster.intersectObject(doorPivot, true);
      const firstOpaque = roomHits.find((hit) => {
        const mats = Array.isArray(hit.object?.material) ? hit.object.material : hit.object?.material ? [hit.object.material] : [];
        return !mats.length || mats.some((m) => !m?.transparent || (m.opacity ?? 1) >= 0.5);
      });
      if (firstOpaque && firstOpaque.distance < 7.5 && isDescendantOf(firstOpaque.object, doorPivot)) {
        lastEmptyTapAt = 0;
        startExitToStairwell();
        return;
      }
    }
    const now = performance.now();
    if (now - lastEmptyTapAt < 340 && Math.hypot(e.clientX - lastEmptyTapX, e.clientY - lastEmptyTapY) < 28) {
      lastEmptyTapAt = 0;
      recenterCurrentView();
    } else {
      lastEmptyTapAt = now;
      lastEmptyTapX = e.clientX;
      lastEmptyTapY = e.clientY;
    }
  }

  function onKeyDown(e) {
    if (disposed || paused || e.defaultPrevented || isExternalOverlayOpen()) return;
    if (e.key !== 'Escape') return;
    if (collectiblesArchive.isModalOpen()) return;
    if (mode === 'intro' || mode === 'outro') {
      handleIntroTapSkip(e);
    } else if (trophyInspector?.isActive()) {
      closeTrophyInspector();
    } else if (collectiblesArchive.hasActiveDetail()) {
      collectiblesArchive.hideDetail();
      collectibles3d?.clearSelection();
    } else if (bookshelf3d?.hasSelection()) {
      bookshelf3d.clearSelection();
    } else if (mode === 'station') {
      goToStation('hub');
    }
  }

  function animate(now) {
    if (disposed || paused || hiddenPaused || contextLost) {
      rafId = 0;
      return;
    }
    rafId = requestAnimationFrame(animate);
    const dt = Math.min(0.08, Math.max(0.001, (now - lastFrameAt) / 1000));
    lastFrameAt = now;

    if (mode !== 'door') {
      // Smooth turntable spin/coast coupled to Sound & Haptik
      turntableSpeed += (turntableTargetSpeed - turntableSpeed) * (1 - Math.exp(-dt * 4.5));
      if (Math.abs(turntableSpeed) > 0.004) {
        for (const m of turntableMeshes) {
          m.rotation.y += dt * turntableSpeed;
        }
      }

      // Smooth double vitrine door swing (0° <-> ±105°)
      if (vitrineDoorL || vitrineDoorR) {
        const nextDeg = reducedMotion
          ? vitrineDoorTargetDeg
          : vitrineDoorDeg + (vitrineDoorTargetDeg - vitrineDoorDeg) * (1 - Math.exp(-dt * 5.2));
        const clampedDeg = Math.abs(vitrineDoorTargetDeg - nextDeg) < 0.05 ? vitrineDoorTargetDeg : nextDeg;
        if (Math.abs(clampedDeg - vitrineDoorDeg) > 0.01) mirrorDynamicDirty = true;
        setVitrineDoorPose(clampedDeg);
      }

      bookshelf3d?.update(dt);
      collectibles3d?.setVitrineFocus((mode === 'station' && activeStation === 'vitrine') || vitrineDoorTargetDeg > 1);
      collectibles3d?.update(dt);
      trophyInspector?.update(dt);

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
        const cb = travelOnArrive;
        travelOnArrive = null;
        if (travelTargetStation === 'hub') {
          enterHubImmediate();
        } else {
          initLookFromPose(travelToPos, travelToQuat);
          mode = 'station';
          activeStation = travelTargetStation;
          updateUiChrome();
          onStationChange(activeStation);
        }
        cb?.();
      }
    } else if (mode === 'hub' || mode === 'station') {
      const k = 1 - Math.exp(-dt * 4.8);
      curYaw += (targetYaw - curYaw) * k;
      curPitch += (targetPitch - curPitch) * k;
      if (mode === 'hub') camera.position.copy(hubOrigin);
      camera.rotation.set(curPitch, curYaw, 0, 'YXZ');
      if (areHotspotsActive()) updateHotspotPositions();
    }

    if (mode !== 'door') {
      const forceMirror = mirrorDynamicDirty || mode === 'intro' || mode === 'outro';
      planarMirror?.update(renderer, scene, camera, { force: forceMirror });
      mirrorDynamicDirty = false;
    }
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

  function pause() {
    if (disposed || paused) return;
    paused = true;
    if (contextLostTimer) {
      clearTimeout(contextLostTimer);
      contextLostTimer = 0;
    }
    if (contextResumeCheckTimer) {
      clearTimeout(contextResumeCheckTimer);
      contextResumeCheckTimer = 0;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function resume() {
    if (disposed || !paused) return;
    paused = false;
    lastFrameAt = performance.now();
    resize();
    if (contextLost || renderer.getContext?.()?.isContextLost?.()) {
      contextLost = true;
      if (contextResumeCheckTimer) clearTimeout(contextResumeCheckTimer);
      contextResumeCheckTimer = setTimeout(() => {
        contextResumeCheckTimer = 0;
        if (!disposed && !paused && contextLost) {
          onError(new Error('WebGL-Kontext verloren.'));
        }
      }, 400);
      return;
    }
    if (!hiddenPaused && !rafId && mode !== 'loading') {
      rafId = requestAnimationFrame(animate);
    }
  }

  function onVisibilityChange() {
    if (disposed) return;
    if (document.hidden) {
      if (!hiddenPaused) {
        hiddenPaused = true;
        hiddenAt = performance.now();
      }
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      return;
    }
    if (!hiddenPaused) return;
    const delta = Math.max(0, performance.now() - hiddenAt);
    hiddenPaused = false;
    hiddenAt = 0;
    introStartAt += delta;
    outroStartAt += delta;
    travelStartAt += delta;
    trophyInspector?.shiftTimestamps?.(delta);
    lastFrameAt = performance.now();
    fpsLastAt = lastFrameAt;
    fpsFrames = 0;
    if (!paused && !contextLost && !rafId && mode !== 'loading') {
      rafId = requestAnimationFrame(animate);
    }
  }

  function setupLights() {
    // Cool sky / warm parquet hemisphere bounce for dynamic meshes (plants, books, trophies, door, detail props)
    const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x8b6745, 0.55);
    scene.add(hemi);
    // Golden-hour window sun matching Blender's Sun_GoldenHour direction (diffuse suppressed on lightmapped meshes)
    const sunDir = new THREE.DirectionalLight(0xffcf94, 1.35);
    sunDir.position.set(-4.8, 2.5, -2.2);
    scene.add(sunDir);
    const stairwellFill = new THREE.PointLight(0xffbe74, 0.55, 2.2, 2);
    stairwellFill.position.set(0.0, 2.02, 3.28);
    scene.add(stairwellFill);
  }

  function onContextLost(e) {
    e?.preventDefault?.();
    contextLost = true;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (disposed || paused) return;
    if (contextLostTimer) clearTimeout(contextLostTimer);
    contextLostTimer = setTimeout(() => {
      contextLostTimer = 0;
      if (!disposed && !paused && contextLost) {
        onError(new Error('WebGL-Kontext verloren.'));
      }
    }, 1500);
  }

  function onContextRestored() {
    if (contextLostTimer) {
      clearTimeout(contextLostTimer);
      contextLostTimer = 0;
    }
    if (contextResumeCheckTimer) {
      clearTimeout(contextResumeCheckTimer);
      contextResumeCheckTimer = 0;
    }
    contextLost = false;
    if (disposed) return;
    planarMirror?.markDirty?.();
    resize();
    if (!paused && !hiddenPaused && !rafId && mode !== 'loading') {
      lastFrameAt = performance.now();
      rafId = requestAnimationFrame(animate);
    }
  }

  function listen(target, type, fn, opts) {
    if (!target?.addEventListener) return;
    target.addEventListener(type, fn, opts);
    uiCleanups.push(() => target.removeEventListener(type, fn, opts));
  }

  function bindUi() {
    listen(enterBtn, 'click', (e) => {
      e.stopPropagation();
      onDoorEnter?.();
      startIntro();
    });
    listen(directBtn, 'click', (e) => {
      e.stopPropagation();
      onDoorDirect?.();
      enterHubImmediate();
    });
    listen(backHubBtn, 'click', () => goToStation('hub'));
    dockEl?.querySelectorAll('.hub3d-dock-btn').forEach((btn) => {
      listen(btn, 'click', () => {
        const sid = btn.dataset.station;
        if (!sid) return;
        if (sid === activeStation && (mode === 'hub' || mode === 'station')) {
          recenterCurrentView();
        } else {
          goToStation(sid);
        }
      });
    });
    listen(stageEl, 'pointerdown', onPointerDown);
    listen(renderer.domElement, 'webglcontextlost', onContextLost, false);
    listen(renderer.domElement, 'webglcontextrestored', onContextRestored, false);
    listen(window, 'pointermove', onPointerMove, { passive: true });
    listen(window, 'pointerup', onPointerUp, { passive: true });
    listen(window, 'pointercancel', onPointerCancel, { passive: true });
    listen(window, 'resize', resize, { passive: true });
    listen(window, 'keydown', onKeyDown, false);
    listen(document, 'visibilitychange', onVisibilityChange, false);
  }

  function disposeDetachedLoad(gltf, textures) {
    for (const tex of textures) {
      tex?.dispose?.();
    }
    if (!gltf?.scene) return;
    const geos = new Set();
    const mats = new Set();
    const texs = new Set();
    gltf.scene.traverse((obj) => {
      if (obj.geometry && !geos.has(obj.geometry)) {
        geos.add(obj.geometry);
        obj.geometry.dispose?.();
      }
      const list = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of list) {
        if (!m || mats.has(m)) continue;
        mats.add(m);
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'lightMap', 'aoMap', 'alphaMap']) {
          if (m[k] && !texs.has(m[k])) {
            texs.add(m[k]);
            m[k].dispose?.();
          }
        }
        m.dispose?.();
      }
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    paused = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (contextLostTimer) {
      clearTimeout(contextLostTimer);
      contextLostTimer = 0;
    }
    if (contextResumeCheckTimer) {
      clearTimeout(contextResumeCheckTimer);
      contextResumeCheckTimer = 0;
    }
    clearLoadingFadeTimer();
    hideSkipHint();
    while (uiCleanups.length) {
      uiCleanups.pop()();
    }
    if (hotspotLayer) hotspotLayer.innerHTML = '';
    hotspotButtons.clear();
    if (overlays?.isOpen?.('hub3d-trophy-inspector')) {
      overlays.closeOverlay('hub3d-trophy-inspector', { fromHistory: true, invokeOnClose: false });
    }
    bookshelf3d?.dispose();
    trophyInspector?.dispose();
    trophyInspector = null;
    collectibles3d?.dispose();
    collectiblesArchive.dispose();
    optionsUi.dispose();
    planarMirror?.dispose();
    planarMirror = null;
    if (coffeeSteam) {
      coffeeSteam.geo?.dispose?.();
      coffeeSteam.mat?.dispose?.();
      coffeeSteam.tex?.dispose?.();
      coffeeSteam = null;
    }
    roomRoot = null;
    disposeSceneResources(scene, renderer, pmrem);
    canvasHost.innerHTML = '';
  }

  stageEl.classList.remove('hidden');
  resize();
  const progress = createHub3dProgressTracker({
    weights: HUB3D_ASSET_FALLBACK_BYTES,
    basePercent: 6,
    downloadMaxPercent: 90,
    onUpdate: updateLoadingUi
  });
  progress.setStage(6, 'assets');
  setupLights();
  buildHotspots();
  bindUi();
  updateUiChrome();

  const t0 = performance.now();
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const texLoader = new THREE.TextureLoader();

  Promise.all([
    loadGlbAsync(gltfLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.glb), {
      onProgress: (evt) => progress.reportByteProgress('glb', evt?.loaded || 0, evt?.lengthComputable ? evt.total : 0)
    }).then((gltf) => {
      progress.markAssetDone('glb');
      return gltf;
    }),
    loadTextureAsync(texLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.lmArchMain), { flipY: false, colorSpace: THREE.SRGBColorSpace, channel: 1, clampEdges: true })
      .then((tex) => { progress.markAssetDone('lmArchMain'); return tex; }),
    loadTextureAsync(texLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.lmArchTrim), { flipY: false, colorSpace: THREE.SRGBColorSpace, channel: 1, clampEdges: true })
      .then((tex) => { progress.markAssetDone('lmArchTrim'); return tex; }),
    loadTextureAsync(texLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.lmFurnHero), { flipY: false, colorSpace: THREE.SRGBColorSpace, channel: 1, clampEdges: true })
      .then((tex) => { progress.markAssetDone('lmFurnHero'); return tex; }),
    loadTextureAsync(texLoader, resolveHub3dAssetUrl(HUB3D_ASSETS.lmFurnProps), { flipY: false, colorSpace: THREE.SRGBColorSpace, channel: 1, clampEdges: true })
      .then((tex) => { progress.markAssetDone('lmFurnProps'); return tex; }),
    loadHdrWebpEnvTexture(resolveHub3dAssetUrl(HUB3D_ASSETS.envRoomHdr), HUB3D_ROOM_HDR_MAX)
      .then((tex) => { progress.markAssetDone('envRoomHdr'); return tex; }),
    loadHdrWebpEnvTexture(resolveHub3dAssetUrl(HUB3D_ASSETS.envSunset), HUB3D_SKY_HDR_MAX)
      .then((tex) => { progress.markAssetDone('envSunset'); return tex; })
  ])
    .then(([gltf, lmArchMain, lmArchTrim, lmFurnHero, lmFurnProps, roomHdrTex, envSkyTex]) => {
      if (disposed) {
        disposeDetachedLoad(gltf, [lmArchMain, lmArchTrim, lmFurnHero, lmFurnProps, roomHdrTex, envSkyTex]);
        return;
      }
      loadTimeMs = Math.round(performance.now() - t0);
      progress.setStage(92, 'setup');

      const envMap = pmrem.fromEquirectangular(roomHdrTex).texture;
      roomHdrTex.dispose();
      scene.environment = envMap;
      if (scene.environmentRotation) scene.environmentRotation.y = 0;

      envSkyTex.mapping = THREE.EquirectangularReflectionMapping;
      scene.background = envSkyTex;
      scene.backgroundIntensity = 0.58;
      if (scene.backgroundRotation) scene.backgroundRotation.y = THREE.MathUtils.degToRad(129);

      const lmMap = {
        arch_main: lmArchMain,
        arch_trim: lmArchTrim,
        furn_hero: lmFurnHero,
        furn_props: lmFurnProps
      };
      const root = gltf.scene;
      roomRoot = root;
      scene.add(root);

      const matVariants = new Map();
      const origMatsSeen = new Set();
      const assignedMats = new Set();
      root.traverse((obj) => {
        if (obj.name.startsWith('Anchor_')) anchors.set(obj.name, obj);
        if (obj.name === 'Door_Pivot') doorPivot = obj;
        else if (obj.name === 'Door_Handle_Pivot') handlePivot = obj;
        else if (obj.name === 'Door_Lever_Hall') handleLever = obj;
        else if (obj.name === 'Vitrine_DoorL_Pivot') vitrineDoorL = obj;
        else if (obj.name === 'Vitrine_DoorR_Pivot') vitrineDoorR = obj;
        else if (obj.name === 'Coffee_Mug_Hero_Root') {
          heroMug = obj;
          heroMugBasePos = obj.position.clone();
          heroMugBaseRot = obj.rotation.clone();
        } else if (
          obj.name === 'Turntable_Platter' ||
          obj.name === 'Turntable_Vinyl' ||
          obj.name === 'Turntable_Label' ||
          obj.name === 'Turntable_Spindle'
        ) {
          turntableMeshes.push(obj);
        }

        if (!obj.isMesh) return;
        computeTightIndexedBounds(obj.geometry);
        if (/CandleFlame/i.test(obj.name)) candleFlames.push({ mesh: obj, phase: candleFlames.length * 1.73 });
        if (obj.name === 'HallMirror_Glass') {
          const prevMats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
          for (const pm of prevMats) origMatsSeen.add(pm);
          planarMirror = createPlanarMirror(obj, renderer);
          return;
        }
        const lmGroup = obj.userData?.lightmapGroup || obj.parent?.userData?.lightmapGroup || '';
        const lmTex = lmMap[lmGroup] || null;
        const hasUv1 = Boolean(obj.geometry?.attributes?.uv1);
        const variant = lmTex && hasUv1 ? lmGroup : 'dyn';
        const isVitrineGlass =
          obj.name === 'Static_VitrineGlass_Merged' ||
          obj.name === 'Vitrine_DoorL_Glass' ||
          obj.name === 'Vitrine_DoorR_Glass';
        if (obj.name === 'Static_VitrineGlass_Merged') obj.renderOrder = 2;
        else if (obj.name === 'Vitrine_DoorL_Glass' || obj.name === 'Vitrine_DoorR_Glass') obj.renderOrder = 3;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const nextMats = mats.map((origMat) => {
          if (!origMat) return origMat;
          origMatsSeen.add(origMat);
          const variantKey = isVitrineGlass ? 'vitrine_glass' : variant;
          const key = `${origMat.uuid}:${variantKey}`;
          if (!matVariants.has(key)) {
            let mat = origMat;
            if (isVitrineGlass || (origMat.userData?.hub3dAssigned && origMat.userData.hub3dAssigned !== variantKey)) {
              mat = origMat.clone();
            }
            mat.userData.hub3dAssigned = variantKey;
            if (variant !== 'dyn' && !isVitrineGlass && lmTex) {
              mat.lightMap = lmTex;
              mat.lightMapIntensity = HUB3D_LM_INTENSITY;
              applyLightmapOnlyIblPatch(mat);
            }
            mat.envMapIntensity = computeEnvMapIntensity(mat, variant);
            if (isVitrineGlass) {
              mat.side = THREE.FrontSide;
              mat.transparent = true;
              mat.opacity = 0.10;
              mat.depthWrite = false;
              mat.roughness = 0.06;
              mat.clearcoat = 0.65;
              mat.clearcoatRoughness = 0.06;
              mat.envMapIntensity = 0.95;
              mat.polygonOffset = true;
              mat.polygonOffsetFactor = 1;
              mat.polygonOffsetUnits = 1;
            } else if (String(mat.name || '').startsWith('Mat_WindowGlass')) {
              mat.side = THREE.FrontSide;
              mat.transparent = true;
              mat.opacity = 0.09;
              mat.depthWrite = false;
              mat.roughness = 0.04;
              mat.clearcoat = 0.85;
              mat.clearcoatRoughness = 0.04;
              mat.envMapIntensity = 1.25;
            } else if ((Number(mat.transmission) || 0) > 0) {
              mat.transmission = 0;
              mat.transparent = true;
              mat.opacity = 0.24;
              mat.depthWrite = false;
              mat.roughness = 0.05;
              mat.clearcoat = 1.0;
              mat.clearcoatRoughness = 0.04;
              mat.envMapIntensity = 1.35;
            }
            mat.needsUpdate = true;
            matVariants.set(key, mat);
          }
          const finalMat = matVariants.get(key);
          assignedMats.add(finalMat);
          return finalMat;
        });
        obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
      });

      // Dispose original GLB materials that were replaced (e.g. HallMirror_Glass, cloned vitrine glass)
      const activeTextures = new Set();
      for (const m of assignedMats) {
        for (const tk of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'lightMap', 'aoMap', 'alphaMap']) {
          if (m?.[tk]) activeTextures.add(m[tk]);
        }
      }
      for (const origMat of origMatsSeen) {
        if (!origMat || assignedMats.has(origMat)) continue;
        for (const tk of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'lightMap', 'aoMap', 'alphaMap']) {
          if (origMat[tk] && !activeTextures.has(origMat[tk])) {
            origMat[tk].dispose?.();
          }
        }
        origMat.dispose?.();
      }

      // Merge redundant static sub-meshes inside moving door pivots by material (cuts ~35+ draw calls)
      const mergeStaticPivotChildren = (pivotObj, { excludeFn = () => false, namePrefix = 'PivotMerged' } = {}) => {
        if (!pivotObj) return;
        pivotObj.updateWorldMatrix(true, true);
        const pivotInv = pivotObj.matrixWorld.clone().invert();
        const candidates = [];
        const walk = (node) => {
          if (excludeFn(node)) return;
          if (node.isMesh && !Array.isArray(node.material) && !node.material?.normalMap) {
            candidates.push(node);
          }
          for (const child of node.children) walk(child);
        };
        for (const child of [...pivotObj.children]) walk(child);
        if (candidates.length < 3) return;
        const merged = buildMergedMeshesByMaterial(candidates, { targetInvMatrix: pivotInv, namePrefix });
        if (!merged.length || merged.length >= candidates.length) {
          for (const m of merged) m.geometry?.dispose?.();
          return;
        }
        const replacedGeos = new Set();
        for (const oldMesh of candidates) {
          if (oldMesh.geometry) replacedGeos.add(oldMesh.geometry);
          oldMesh.parent?.remove(oldMesh);
        }
        for (const g of replacedGeos) g.dispose?.();
        for (const m of merged) pivotObj.add(m);
      };
      mergeStaticPivotChildren(doorPivot, {
        excludeFn: (n) => n === handlePivot || n === handleLever || n.name === 'Door_Handle_Pivot',
        namePrefix: 'DoorPivot_Merged'
      });
      mergeStaticPivotChildren(vitrineDoorL, {
        excludeFn: (n) => n.name === 'Vitrine_DoorL_Glass',
        namePrefix: 'VitrineDoorL_Merged'
      });
      mergeStaticPivotChildren(vitrineDoorR, {
        excludeFn: (n) => n.name === 'Vitrine_DoorR_Glass',
        namePrefix: 'VitrineDoorR_Merged'
      });

      const doorPose = rebuildIntroSplines();
      const startPose = makePose(doorPose.pos, doorPose.tgt);
      camera.position.copy(startPose.pos);
      camera.quaternion.copy(startPose.quat);
      applyFov(doorPose.fov);

      if (!reducedMotion) {
        const steamOrigins = [];
        if (heroMugBasePos) steamOrigins.push(heroMugBasePos.clone());
        steamOrigins.push(new THREE.Vector3(-0.492, 0.519, -3.202));
        coffeeSteam = createCoffeeSteam(scene, steamOrigins);
      }

      // Initialize dynamic 3D bookshelf + vitrine + pinboard from live app snapshot
      bookshelf3d = createBookshelf3D({
        scene,
        getAnchorPos: (name) => getWorldPos(name, new THREE.Vector3(-0.74, 1.5, -4.97)),
        cardEl: bookCardEl,
        maxAnisotropy,
        onOpenBook,
        onLockedTap: onLockedBookTap
      });
      trophyInspector = createTrophyInspector3D({
        scene,
        camera,
        stageEl,
        reducedMotion,
        onSetHiddenTrophy: (id) => collectibles3d?.setHiddenTrophyId(id)
      });
      collectibles3d = createCollectibles3D({
        scene,
        getAnchorPos: (name) => getWorldPos(name, new THREE.Vector3(-1.52, 1.2, -0.255)),
        maxAnisotropy,
        onPackLoaded: () => {
          if (!disposed && !contextLost) {
            renderer.compile(scene, camera);
            mirrorDynamicDirty = true;
            planarMirror?.markDirty?.();
          }
        },
        onSelectItem: (item, group) => {
          if (item?.category === 'trophy' && item.unlocked && group) {
            const started = trophyInspector.open(group, item, {
              onClose: () => collectibles3d?.clearSelection()
            });
            collectiblesArchive.showDetail(item, { inspecting: started });
            if (started) openTrophyInspectorOverlay({ fromArchive: false });
          } else {
            collectiblesArchive.showDetail(item, { inspecting: false });
          }
        }
      });
      progress.setStage(97, 'finalize');
      syncState();

      if (startMode === 'hub') {
        enterHubImmediate();
      } else {
        enterDoorImmediate();
      }
      // Pre-compile all room/hall/mirror shaders & allocate mirror FBO before first visible frame (eliminates first-look hitch!)
      renderer.compile(scene, camera);
      planarMirror?.warmup?.(renderer, scene, camera);
      // Synchronous initial frame prevents any dark flash during poster crossfade
      if (mode !== 'door') planarMirror?.update(renderer, scene, camera);
      renderer.render(scene, camera);
      progress.setStage(100, 'ready');
      hideLoadingSplash({ immediate: Boolean(behindPoster) });
      onReady({ loadTimeMs });
      lastFrameAt = performance.now();
      if (!paused) rafId = requestAnimationFrame(animate);
    })
    .catch((err) => {
      if (disposed) return;
      updateLoadingUi({ errorText: `Fehler beim Laden: ${err?.message || err}` });
      onError(err);
    });

  function snapToAnchor(anchorName, { openDoor = null, showMug = null, showHotspots = false } = {}) {
    if (disposed) return false;
    if (!anchors.get(anchorName)) return false;
    const pos = getWorldPos(anchorName, camera.position);
    const tgt = getWorldPos(`${anchorName}_Target`, new THREE.Vector3(0, 1.2, -4.9));
    hideSkipHint();
    if (anchorName === 'Anchor_Cam_Door') {
      setDoorPose(openDoor === true ? 98 : 0, 0);
      setVitrineDoorPose(0);
      vitrineDoorTargetDeg = 0;
      if (heroMug) heroMug.visible = showMug !== false;
      mode = 'door';
      activeStation = 'door';
      const doorPose = resolveDoorPose();
      pos.copy(doorPose.pos);
      tgt.copy(doorPose.tgt);
      applyFov(doorPose.fov);
    } else if (anchorName === 'Anchor_Cam_Hub') {
      setDoorPose(openDoor === true ? 98 : 0, 0);
      setVitrineDoorPose(0);
      vitrineDoorTargetDeg = 0;
      if (heroMug) heroMug.visible = Boolean(showMug);
      enterHubImmediate();
      return true;
    } else {
      const { w, h } = getStageSize();
      applyFov(getCameraFov(w, h));
      setDoorPose(openDoor === true ? 98 : 0, 0);
      if (heroMug) heroMug.visible = Boolean(showMug);
      mode = 'station';
      activeStation = anchorName.replace('Anchor_Cam_', '').toLowerCase();
      vitrineDoorTargetDeg = activeStation === 'vitrine' ? 105 : 0;
      setVitrineDoorPose(vitrineDoorTargetDeg);
      const resolved = resolveStationPose(activeStation, pos, tgt);
      pos.copy(resolved.pos);
      tgt.copy(resolved.tgt);
    }
    const pose = makePose(pos, tgt);
    if (mode === 'station') {
      initLookFromPose(pose.pos, pose.quat);
    } else {
      camera.position.copy(pose.pos);
      camera.quaternion.copy(pose.quat);
    }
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
    curPitch = targetPitch = clamp(THREE.MathUtils.degToRad(pitchDeg), -0.58, 0.48);
    camera.position.copy(hubOrigin);
    camera.rotation.set(curPitch, curYaw, 0, 'YXZ');
    updateHotspotPositions();
    if (mode !== 'door') planarMirror?.update(renderer, scene, camera);
    renderer.render(scene, camera);
    return true;
  }

  function setStationLookDeg(yawOffsetDeg = 0, pitchOffsetDeg = 0) {
    if (disposed || (mode !== 'hub' && mode !== 'station')) return false;
    curYaw = targetYaw = stationRestYaw + THREE.MathUtils.degToRad(yawOffsetDeg);
    curPitch = targetPitch = clamp(stationRestPitch + THREE.MathUtils.degToRad(pitchOffsetDeg), -0.58, 0.48);
    camera.rotation.set(curPitch, curYaw, 0, 'YXZ');
    if (areHotspotsActive()) updateHotspotPositions();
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

  function selectBookForTest(bookId) {
    const ids = bookshelf3d?.getBookIds?.() || [];
    if (!ids.includes(bookId)) return false;
    const snap = getSnapshot() || {};
    const book = (snap.books || []).find((b) => b.id === bookId);
    if (!book) return false;
    const unlock = snap.unlockMap?.[bookId];
    if (unlock && unlock.unlocked === false) return false;
    // Project book position through camera and synthesize raycaster tap
    const obj = scene.getObjectByName(`Book3D_${bookId}`);
    if (!obj) return false;
    const wp = new THREE.Vector3();
    obj.getWorldPosition(wp);
    camera.updateMatrixWorld();
    const ndc = wp.clone().project(camera);
    raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
    return bookshelf3d?.handlePointerTap(raycaster) || false;
  }

  return {
    startIntro,
    startExitToStairwell,
    enterDoorImmediate,
    enterHubImmediate,
    goToStation,
    snapToAnchor,
    setHubLookDeg,
    setStationLookDeg,
    recenterCurrentView,
    getLookDeg: () => ({
      yaw: Number(THREE.MathUtils.radToDeg(curYaw).toFixed(2)),
      pitch: Number(THREE.MathUtils.radToDeg(curPitch).toFixed(2))
    }),
    setDoorPose,
    setVitrineDoorPose,
    setSoundVisualState,
    syncState,
    triggerBookUnlockFx: (bookId) => bookshelf3d?.triggerUnlockFx(bookId),
    openCollectiblesArchive: (tab) => collectiblesArchive.openModal(tab),
    closeCollectiblesArchive: (opts) => collectiblesArchive.closeModal(opts),
    inspectTrophyById,
    closeTrophyInspector,
    isInspectingTrophy: () => Boolean(trophyInspector?.isActive()),
    getTrophyInspectorState: () => trophyInspector?.getState() || { active: false, phase: 'idle', itemId: '' },
    getVitrineSummary: () => collectibles3d?.getVitrineSummary() || null,
    selectBookForTest,
    pause,
    resume,
    getDoorAngleDeg: () => (doorPivot ? Number(THREE.MathUtils.radToDeg(doorPivot.rotation.y).toFixed(2)) : null),
    getVitrineDoorDeg: () => Number(vitrineDoorDeg.toFixed(2)),
    getTurntableSpeed: () => Number(turntableSpeed.toFixed(3)),
    getTurntableTargetSpeed: () => Number(turntableTargetSpeed.toFixed(3)),
    getHandleTipY,
    getPerfStats: () => ({
      fps: lastFps,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      loadTimeMs,
      mode,
      activeStation,
      paused
    }),
    getState: () => ({
      mode,
      activeStation,
      paused,
      vitrineDoorDeg: Number(vitrineDoorDeg.toFixed(2)),
      turntableSpeed: Number(turntableSpeed.toFixed(3)),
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
