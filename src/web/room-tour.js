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

const DEFAULT_ENTER_LABEL = '🚪 Eintreten';
const DEFAULT_DIRECT_LABEL = 'Direkt ins Zimmer ›';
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

export function detectWebGlSupport(
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null
) {
  if (!doc || !win) return false;
  try {
    if (!win.WebGLRenderingContext) return false;
    const canvas = doc.createElement('canvas');
    if (!canvas || typeof canvas.getContext !== 'function') return false;
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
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
  if (isOffline && !glbCachedOffline) return { enabled: false, reason: 'offline-uncached' };
  if (queryMode === '1') return { enabled: true, reason: 'query-3d' };
  if (prefRaw === '0') return { enabled: false, reason: 'user-disabled' };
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
  baseHref = typeof window !== 'undefined' ? window.location.href : 'http://localhost/'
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
    doorScreenEl?.classList.add('hidden');
    doorScreenEl?.classList.remove('is-fading-out', 'is-waiting-3d');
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
      doorScreenEl.classList.add('hidden');
      doorScreenEl.classList.remove('is-fading-out', 'is-waiting-3d');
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
    doorOpen = true;
    doorScreenEl?.classList.remove('is-fading-out', 'is-waiting-3d');
    doorScreenEl?.style?.removeProperty?.('--room-door-fade-ms');
    doorScreenEl?.classList.remove('hidden');
  }

  return {
    showDoor,
    setWaitingState,
    crossfadeOut,
    hideImmediate,
    isDoorOpen: () => doorOpen,
    getPendingAction: () => pendingAction,
    clearPendingAction
  };
}
