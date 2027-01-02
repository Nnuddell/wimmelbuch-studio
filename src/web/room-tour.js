import { withAssetVersion } from './updates.js';

export const ROOM_TOUR_DIRECT_SHELF_KEY = 'wimmelbuch_room_direct_shelf_v1';
export const ROOM_TOUR_SIT_ANIM_KEY = 'wimmelbuch_room_sit_anim_v1';
export const ROOM_TOUR_PLAYED_SESSION_KEY = 'wimmelbuch_room_intro_played_v1';
export const HUB3D_ENABLED_KEY = 'wimmelbuch_hub3d_enabled_v1';
export const ROOM_DOOR_CROSSFADE_MS = 420;

export const HUB3D_REQUIRED_OFFLINE_ASSETS = Object.freeze([
  './assets/room-hub/apartment-hub.glb',
  './assets/room-hub/hub-lm-arch-main.webp',
  './assets/room-hub/hub-lm-arch-trim.webp',
  './assets/room-hub/hub-lm-furn-hero.webp',
  './assets/room-hub/hub-lm-furn-props.webp',
  './assets/room-hub/hub-env-room-hdr.webp',
  './assets/room-hub/hub-env-sunset.webp'
]);

export const HUB3D_REQUIRED_OFFLINE_MODULES = Object.freeze([
  './apartment-3d.js',
  './apartment-3d-env.js',
  './apartment-bookshelf-3d.js',
  './apartment-collectibles-3d.js',
  './trophy-inspector-3d.js',
  './collectibles-ui.js',
  './hub3d-options-ui.js',
  './vendor/three/three.core.js',
  './vendor/three/three.module.js',
  './vendor/three/addons/libs/meshopt_decoder.module.js',
  './vendor/three/addons/loaders/GLTFLoader.js',
  './vendor/three/addons/utils/BufferGeometryUtils.js',
  './vendor/three/addons/utils/SkeletonUtils.js'
]);

export const HUB3D_ASSET_FALLBACK_BYTES = Object.freeze({
  glb: 7691176,
  lmArchMain: 136506,
  lmArchTrim: 300922,
  lmFurnHero: 477628,
  lmFurnProps: 327290,
  envRoomHdr: 27452,
  envSunset: 38598
});

export function getHub3dLoadingPhaseLabel(percent, phase = 'assets') {
  const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
  if (phase === 'init' || pct < 8) return '3D-Engine wird gestartet …';
  if (phase === 'ready' || pct >= 100) return 'Wohnzimmer ist bereit!';
  if (phase === 'finalize' || pct >= 97) return 'Bücherregal & Vitrine werden aufgebaut …';
  if (phase === 'setup' || pct >= 90) return 'Lichtstimmung wird eingerichtet …';
  if (pct >= 70) return 'Möbel & Details werden geladen …';
  return '3D-Wohnzimmer wird geladen …';
}

export function createHub3dProgressTracker({
  weights = HUB3D_ASSET_FALLBACK_BYTES,
  basePercent = 6,
  downloadMaxPercent = 90,
  onUpdate = () => {}
} = {}) {
  const safeWeights = Object.entries(weights || {}).reduce((acc, [key, value]) => {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) acc[key] = n;
    return acc;
  }, {});
  const keys = Object.keys(safeWeights);
  const totalWeight = keys.reduce((sum, key) => sum + safeWeights[key], 0) || 1;
  const ratios = Object.fromEntries(keys.map((key) => [key, 0]));
  const span = Math.max(0, Number(downloadMaxPercent) - Number(basePercent));

  let currentPercent = 0;
  let currentPhase = 'init';
  let currentLabel = getHub3dLoadingPhaseLabel(0, 'init');
  let emittedPercent = -1;
  let emittedLabel = '';

  function emitIfChanged() {
    if (currentPercent === emittedPercent && currentLabel === emittedLabel) return;
    emittedPercent = currentPercent;
    emittedLabel = currentLabel;
    onUpdate({ percent: currentPercent, phase: currentPhase, label: currentLabel });
  }

  function recomputeDownload() {
    let weighted = 0;
    for (const key of keys) {
      weighted += (ratios[key] || 0) * safeWeights[key];
    }
    const rawPct = Math.round(Number(basePercent) + (weighted / totalWeight) * span);
    const clamped = Math.max(currentPercent, Math.min(Math.round(Number(downloadMaxPercent)), rawPct));
    currentPercent = clamped;
    currentPhase = 'assets';
    currentLabel = getHub3dLoadingPhaseLabel(currentPercent, currentPhase);
    emitIfChanged();
  }

  function reportByteProgress(key, loaded, total = 0) {
    if (!(key in safeWeights)) return;
    const loadedBytes = Math.max(0, Number(loaded) || 0);
    const totalBytes = Number(total) || 0;
    const nextRatio = totalBytes > 0
      ? Math.min(1, loadedBytes / totalBytes)
      : Math.min(0.98, loadedBytes / safeWeights[key]);
    ratios[key] = Math.max(ratios[key] || 0, nextRatio);
    recomputeDownload();
  }

  function markAssetDone(key) {
    if (!(key in safeWeights)) return;
    ratios[key] = 1;
    recomputeDownload();
  }

  function setStage(percent, phase = 'assets', customLabel = '') {
    const clamped = Math.max(currentPercent, Math.max(0, Math.min(100, Math.round(Number(percent) || 0))));
    currentPercent = clamped;
    currentPhase = String(phase || 'assets');
    currentLabel = customLabel || getHub3dLoadingPhaseLabel(currentPercent, currentPhase);
    emitIfChanged();
  }

  return {
    reportByteProgress,
    markAssetDone,
    setStage,
    getState: () => ({ percent: currentPercent, phase: currentPhase, label: currentLabel })
  };
}

const DEFAULT_ENTER_LABEL = '🚪 Eintreten';
const DEFAULT_DIRECT_LABEL = 'Direkt ins Zimmer ›';
const DEFAULT_DOOR_LOADER_LABEL = '3D-Wohnzimmer wird vorbereitet …';
const WAITING_ENTER_LABEL = '🚪 Tür wird aufgeschlossen …';
const WAITING_DIRECT_LABEL = '🏡 Wohnzimmer öffnet …';

export function pickRoomTourVariant({ width = 1280, height = 720 } = {}) {
  return Number(height) > Number(width) ? 'mobile' : 'desktop';
}

export function getRoomTourAssetUrls({ variant = 'desktop' } = {}) {
  const isMobile = variant === 'mobile';
  return {
    doorPoster: isMobile
      ? './assets/room-tour/door-poster-mobile.webp'
      : './assets/room-tour/door-poster-desktop.webp',
    apartmentBg: isMobile
      ? './assets/shelf/apartment-bg-mobile.webp'
      : './assets/shelf/apartment-bg.webp',
    sitBg: isMobile
      ? './assets/room-tour/sit-bg-mobile.webp'
      : './assets/room-tour/sit-bg-desktop.webp'
  };
}

export function parseHub3dQueryOverride(search = '') {
  try {
    const val = new URLSearchParams(String(search || '')).get('hub3d');
    if (val === '1' || val === '0') return val;
    return '';
  } catch {
    return '';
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

export function detectWebGlSupport(
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null
) {
  if (!doc || !win) return false;
  try {
    if (!win.WebGLRenderingContext) return false;
    const canvas = doc.createElement('canvas');
    if (!canvas || typeof canvas.getContext !== 'function') return false;
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension?.('WEBGL_lose_context')?.loseContext?.();
    return true;
  } catch {
    return false;
  }
}

export function resolveHub3dMode({
  webgl = true,
  prefRaw = null,
  reducedMotion = false,
  offlineBundle = false,
  studioMode = false,
  queryMode = '',
  isOffline = false,
  glbCachedOffline = false
} = {}) {
  if (offlineBundle) return { enabled: false, reason: 'offline-bundle' };
  if (!webgl) return { enabled: false, reason: 'no-webgl' };
  if (queryMode === '0') return { enabled: false, reason: 'query-2d' };
  if (prefRaw === '0' && queryMode !== '1') return { enabled: false, reason: 'user-disabled' };
  if (isOffline && !glbCachedOffline) return { enabled: false, reason: 'offline-uncached' };
  if (queryMode === '1') return { enabled: true, reason: 'query-3d' };
  if (studioMode && prefRaw !== '1') return { enabled: false, reason: 'studio-default-2d' };
  if (reducedMotion && prefRaw !== '1') return { enabled: false, reason: 'reduced-motion' };
  return { enabled: true, reason: 'default-3d' };
}

export function shouldShowDoorStartscreen({
  directToShelf = false,
  alreadyPlayedThisSession = false,
  reducedMotion = false,
  offlineBundle = false,
  hasDeepLink = false,
  hub3dEnabled = true
} = {}) {
  if (!hub3dEnabled || offlineBundle || hasDeepLink || reducedMotion) return false;
  if (directToShelf || alreadyPlayedThisSession) return false;
  return true;
}

export function shouldPlaySitAnimation({
  sitEnabled = true,
  reducedMotion = false,
  offlineBundle = false,
  fromHistory = false
} = {}) {
  if (!sitEnabled || reducedMotion || offlineBundle || fromHistory) return false;
  return true;
}

export async function isHub3dCachedOffline({
  cachesApi = typeof caches !== 'undefined' ? caches : null,
  mediaVersions = null,
  baseHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/',
  requireModules = true
} = {}) {
  if (!cachesApi || typeof cachesApi.match !== 'function') return false;
  const versions = mediaVersions && typeof mediaVersions === 'object' ? mediaVersions : null;
  try {
    for (const rel of HUB3D_REQUIRED_OFFLINE_ASSETS) {
      const versioned = versions?.[rel] ? withAssetVersion(rel, versions[rel]) : rel;
      const fullUrl = new URL(versioned, baseHref).href;
      const hit = await cachesApi.match(fullUrl);
      if (!hit || hit.status !== 200) return false;
    }
    if (requireModules) {
      for (const modRel of HUB3D_REQUIRED_OFFLINE_MODULES) {
        const fullUrl = new URL(modRel, baseHref).href;
        const hit = await cachesApi.match(fullUrl);
        if (!hit || hit.status !== 200) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function createRoomDoorController({
  doorScreenEl = null,
  doorPosterEl = null,
  enterBtnEl = null,
  directBtnEl = null,
  loaderEl = null,
  progressTrackEl = null,
  progressFillEl = null,
  progressLabelEl = null,
  progressPctEl = null,
  win = typeof window !== 'undefined' ? window : null,
  onUnlockMedia = () => {},
  onEnterRequest = () => {},
  onDirectRequest = () => {}
} = {}) {
  let doorOpen = false;
  let pendingAction = '';
  let fadeTimer = 0;
  let resizeBound = false;
  let doorBound = false;

  function currentVariant() {
    return pickRoomTourVariant({
      width: win?.innerWidth || 1280,
      height: win?.innerHeight || 720
    });
  }

  function syncDoorPoster() {
    if (!doorPosterEl) return;
    const assets = getRoomTourAssetUrls({ variant: currentVariant() });
    if (doorPosterEl.getAttribute?.('src') !== assets.doorPoster) {
      doorPosterEl.setAttribute?.('src', assets.doorPoster);
    }
  }

  function clearFadeTimer() {
    if (fadeTimer) {
      clearTimeout(fadeTimer);
      fadeTimer = 0;
    }
  }

  function applyProgress(percent, label = '') {
    const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    if (progressFillEl?.style) {
      progressFillEl.style.width = `${pct}%`;
    }
    progressTrackEl?.setAttribute?.('aria-valuenow', String(pct));
    if (progressPctEl) {
      progressPctEl.textContent = `${pct} %`;
    }
    if (label && progressLabelEl) {
      progressLabelEl.textContent = label;
    }
    doorScreenEl?.classList?.toggle?.('is-loading-3d', pct < 100);
    loaderEl?.classList?.toggle?.('is-ready', pct >= 100);
  }

  function resetProgress() {
    applyProgress(0, DEFAULT_DOOR_LOADER_LABEL);
  }

  function resetButtons() {
    if (enterBtnEl) {
      enterBtnEl.disabled = false;
      enterBtnEl.textContent = DEFAULT_ENTER_LABEL;
    }
    if (directBtnEl) {
      directBtnEl.disabled = false;
      directBtnEl.textContent = DEFAULT_DIRECT_LABEL;
    }
  }

  function setWaitingState(action) {
    pendingAction = action === 'direct' ? 'direct' : 'enter';
    doorScreenEl?.classList.add('is-waiting-3d');
    if (enterBtnEl) {
      enterBtnEl.disabled = true;
      enterBtnEl.textContent = pendingAction === 'enter' ? WAITING_ENTER_LABEL : DEFAULT_ENTER_LABEL;
    }
    if (directBtnEl) {
      directBtnEl.disabled = true;
      directBtnEl.textContent = pendingAction === 'direct' ? WAITING_DIRECT_LABEL : DEFAULT_DIRECT_LABEL;
    }
  }

  function clearPendingAction() {
    pendingAction = '';
  }

  function hideImmediate() {
    clearFadeTimer();
    doorOpen = false;
    pendingAction = '';
    resetProgress();
    doorScreenEl?.classList.add('hidden');
    doorScreenEl?.classList.remove('is-fading-out', 'is-waiting-3d', 'is-loading-3d');
    doorScreenEl?.style?.removeProperty?.('--room-door-fade-ms');
    resetButtons();
  }

  function crossfadeOut({ durationMs = ROOM_DOOR_CROSSFADE_MS, immediate = false } = {}) {
    clearFadeTimer();
    doorOpen = false;
    if (immediate || !doorScreenEl) {
      hideImmediate();
      return;
    }
    const ms = Math.max(0, Number(durationMs) || 0);
    if (ms === 0) {
      hideImmediate();
      return;
    }
    doorScreenEl.style?.setProperty?.('--room-door-fade-ms', `${ms}ms`);
    doorScreenEl.classList.add('is-fading-out');
    fadeTimer = setTimeout(() => {
      fadeTimer = 0;
      resetProgress();
      doorScreenEl.classList.add('hidden');
      doorScreenEl.classList.remove('is-fading-out', 'is-waiting-3d', 'is-loading-3d');
      doorScreenEl.style?.removeProperty?.('--room-door-fade-ms');
      resetButtons();
    }, ms + 40);
  }

  function onResize() {
    if (doorOpen) syncDoorPoster();
  }

  function bindEventsOnce() {
    if (!resizeBound) {
      resizeBound = true;
      win?.addEventListener?.('resize', onResize, { passive: true });
    }
    if (!doorBound) {
      doorBound = true;
      enterBtnEl?.addEventListener?.('click', (e) => {
        e?.stopPropagation?.();
        if (!doorOpen || pendingAction) return;
        onUnlockMedia();
        onEnterRequest();
      });
      directBtnEl?.addEventListener?.('click', (e) => {
        e?.stopPropagation?.();
        if (!doorOpen || pendingAction) return;
        onUnlockMedia();
        onDirectRequest();
      });
    }
  }

  function showDoor() {
    bindEventsOnce();
    clearFadeTimer();
    syncDoorPoster();
    pendingAction = '';
    resetButtons();
    resetProgress();
    doorOpen = true;
    doorScreenEl?.classList.remove('is-fading-out', 'is-waiting-3d');
    doorScreenEl?.style?.removeProperty?.('--room-door-fade-ms');
    doorScreenEl?.classList.remove('hidden');
  }

  return {
    showDoor,
    setProgress: applyProgress,
    resetProgress,
    setWaitingState,
    crossfadeOut,
    hideImmediate,
    isDoorOpen: () => doorOpen,
    getPendingAction: () => pendingAction,
    clearPendingAction
  };
}
