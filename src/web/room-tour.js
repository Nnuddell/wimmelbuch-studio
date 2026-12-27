import { createTwoTapSkipGuard } from './intro-comic.js';

export const ROOM_TOUR_DIRECT_SHELF_KEY = 'wimmelbuch_room_direct_shelf_v1';
export const ROOM_TOUR_SIT_ANIM_KEY = 'wimmelbuch_room_sit_anim_v1';
export const ROOM_TOUR_PLAYED_SESSION_KEY = 'wimmelbuch_room_intro_played_v1';

export function pickRoomTourVariant({ width = 1280, height = 720 } = {}) {
  return Number(height) > Number(width) ? 'mobile' : 'desktop';
}

export function getRoomTourAssetUrls({ variant = 'desktop' } = {}) {
  const isMobile = variant === 'mobile';
  return {
    doorPoster: isMobile
      ? './assets/room-tour/door-poster-mobile.webp'
      : './assets/room-tour/door-poster-desktop.webp',
    introVideo: isMobile
      ? './assets/room-tour/room-tour-intro-mobile.mp4'
      : './assets/room-tour/room-tour-intro-desktop.mp4',
    sitVideo: isMobile
      ? './assets/room-tour/room-tour-sit-mobile.mp4'
      : './assets/room-tour/room-tour-sit-desktop.mp4'
  };
}

export function shouldShowDoorStartscreen({
  directToShelf = false,
  alreadyPlayedThisSession = false,
  reducedMotion = false,
  offlineBundle = false,
  hasDeepLink = false
} = {}) {
  if (offlineBundle || hasDeepLink || reducedMotion) return false;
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

export function parseByteRangeHeader(rangeHeader, totalLength) {
  const total = Number(totalLength);
  if (!Number.isFinite(total) || total <= 0) return null;
  const raw = String(rangeHeader || '').trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(raw);
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;

  let start = 0;
  let end = total - 1;
  if (!startStr && endStr) {
    const suffix = Number(endStr);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(startStr);
    if (!Number.isFinite(start) || start < 0 || start >= total) return null;
    if (endStr) {
      end = Number(endStr);
      if (!Number.isFinite(end) || end < start) return null;
      end = Math.min(end, total - 1);
    }
  }
  return { start, end };
}

export function createRoomTourController({
  doorScreenEl = null,
  doorPosterEl = null,
  enterBtnEl = null,
  directBtnEl = null,
  videoStageEl = null,
  videoEl = null,
  skipHintEl = null,
  onUnlockMedia = () => {},
  onEnterComplete = () => {},
  onDirectShelf = () => {}
} = {}) {
  let doorOpen = false;
  let clipActive = false;
  let currentKind = '';
  let finishCallback = null;
  let fadeTimer = 0;
  let startTimeoutTimer = 0;
  let skipHintTimer = 0;
  let resizeBound = false;
  let doorBound = false;
  const skipGuard = createTwoTapSkipGuard({ windowMs: 2600 });

  function currentVariant() {
    return pickRoomTourVariant({
      width: window.innerWidth || 1280,
      height: window.innerHeight || 720
    });
  }

  function syncDoorPoster() {
    if (!doorPosterEl) return;
    const assets = getRoomTourAssetUrls({ variant: currentVariant() });
    if (doorPosterEl.getAttribute('src') !== assets.doorPoster) {
      doorPosterEl.setAttribute('src', assets.doorPoster);
    }
  }

  function hideSkipHint() {
    if (skipHintTimer) {
      window.clearTimeout(skipHintTimer);
      skipHintTimer = 0;
    }
    skipGuard.reset();
    skipHintEl?.classList.add('hidden');
  }

  function clearStartTimer() {
    if (startTimeoutTimer) {
      window.clearTimeout(startTimeoutTimer);
      startTimeoutTimer = 0;
    }
  }

  function detachVideoListeners() {
    if (!videoEl) return;
    videoEl.onended = null;
    videoEl.onerror = null;
    videoEl.onplaying = null;
    videoEl.ontimeupdate = null;
  }

  function finishClip({ skipped = false, fallback = false, instant = false } = {}) {
    if (!clipActive && !finishCallback) return;
    clipActive = false;
    const kind = currentKind;
    currentKind = '';
    clearStartTimer();
    hideSkipHint();
    detachVideoListeners();
    window.removeEventListener('keydown', onKeyDown, true);

    const cb = finishCallback;
    finishCallback = null;

    if (videoEl) {
      try {
        videoEl.pause();
      } catch {
        // Video optional
      }
    }

    const finalizeDom = () => {
      if (fadeTimer) {
        window.clearTimeout(fadeTimer);
        fadeTimer = 0;
      }
      videoStageEl?.classList.add('hidden');
      videoStageEl?.classList.remove('is-fading-out');
      doorScreenEl?.classList.add('hidden');
      doorScreenEl?.classList.remove('is-fading-out');
      if (videoEl) {
        videoEl.removeAttribute('src');
        try {
          videoEl.load();
        } catch {
          // Video optional
        }
      }
    };

    if (instant || fallback) {
      finalizeDom();
      cb?.({ kind, skipped, fallback });
      return;
    }

    // Start crossfade while showing underlying target screen cleanly
    cb?.({ kind, skipped, fallback });
    videoStageEl?.classList.add('is-fading-out');
    if (fadeTimer) window.clearTimeout(fadeTimer);
    fadeTimer = window.setTimeout(finalizeDom, 420);
  }

  function handleSkipTap(e) {
    if (!clipActive) return;
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    const res = skipGuard.tap();
    if (res.confirmed) {
      finishClip({ skipped: true });
      return;
    }
    skipHintEl?.classList.remove('hidden');
    if (skipHintTimer) window.clearTimeout(skipHintTimer);
    skipHintTimer = window.setTimeout(() => hideSkipHint(), 2600);
  }

  function onKeyDown(e) {
    if (!clipActive) return;
    if (e.key === 'Escape') {
      handleSkipTap(e);
    }
  }

  function hideDoorImmediate() {
    doorOpen = false;
    doorScreenEl?.classList.add('hidden');
    doorScreenEl?.classList.remove('is-fading-out');
  }

  function onResize() {
    if (doorOpen) syncDoorPoster();
  }

  function bindEventsOnce() {
    if (!resizeBound) {
      resizeBound = true;
      window.addEventListener('resize', onResize, { passive: true });
    }
    if (!doorBound) {
      doorBound = true;
      enterBtnEl?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!doorOpen) return;
        onUnlockMedia();
        doorOpen = false;
        doorScreenEl?.classList.add('is-fading-out');
        playClip('intro', {
          onFinished: (meta) => onEnterComplete(meta)
        });
      });
      directBtnEl?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!doorOpen) return;
        onUnlockMedia();
        hideDoorImmediate();
        onDirectShelf();
      });
      videoStageEl?.addEventListener('pointerdown', (e) => {
        if (!clipActive) return;
        handleSkipTap(e);
      });
    }
  }

  function showDoor() {
    bindEventsOnce();
    if (clipActive) finishClip({ skipped: true, instant: true });
    if (fadeTimer) {
      window.clearTimeout(fadeTimer);
      fadeTimer = 0;
    }
    syncDoorPoster();
    doorOpen = true;
    doorScreenEl?.classList.remove('is-fading-out');
    doorScreenEl?.classList.remove('hidden');
  }

  function playClip(kind = 'intro', { onFinished = () => {} } = {}) {
    bindEventsOnce();
    if (clipActive) finishClip({ skipped: true, instant: true });
    if (fadeTimer) {
      window.clearTimeout(fadeTimer);
      fadeTimer = 0;
    }
    if (!videoStageEl || !videoEl) {
      hideDoorImmediate();
      onFinished({ kind, skipped: false, fallback: true });
      return;
    }

    const assets = getRoomTourAssetUrls({ variant: currentVariant() });
    const src = kind === 'sit' ? assets.sitVideo : assets.introVideo;
    const poster = kind === 'intro' ? assets.doorPoster : '';

    currentKind = kind;
    clipActive = true;
    finishCallback = onFinished;
    hideSkipHint();

    videoStageEl.classList.remove('is-fading-out');
    videoStageEl.classList.remove('hidden');

    videoEl.muted = true;
    videoEl.defaultMuted = true;
    videoEl.playsInline = true;
    videoEl.setAttribute('playsinline', '');
    videoEl.setAttribute('muted', '');
    if (poster) videoEl.setAttribute('poster', poster);
    else videoEl.removeAttribute('poster');
    videoEl.src = src;

    let started = false;
    const markStarted = () => {
      if (started) return;
      started = true;
      clearStartTimer();
      doorScreenEl?.classList.add('hidden');
      doorScreenEl?.classList.remove('is-fading-out');
    };

    videoEl.onplaying = markStarted;
    videoEl.ontimeupdate = () => {
      if (videoEl.currentTime > 0.02) markStarted();
    };
    videoEl.onended = () => finishClip({ skipped: false, fallback: false });
    videoEl.onerror = () => finishClip({ skipped: false, fallback: true });
    window.addEventListener('keydown', onKeyDown, true);

    startTimeoutTimer = window.setTimeout(() => {
      if (clipActive && !started) {
        finishClip({ skipped: false, fallback: true });
      }
    }, 3500);

    try {
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          finishClip({ skipped: false, fallback: true });
        });
      }
    } catch {
      finishClip({ skipped: false, fallback: true });
    }
  }

  function cancel() {
    hideDoorImmediate();
    if (clipActive) {
      finishClip({ skipped: true, instant: true });
    }
  }

  return {
    showDoor,
    playClip,
    cancel,
    isActive: () => clipActive,
    isDoorOpen: () => doorOpen
  };
}
