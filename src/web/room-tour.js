import { createTwoTapSkipGuard } from './intro-comic.js';
import { withAssetVersion } from './updates.js';

export const ROOM_TOUR_DIRECT_SHELF_KEY = 'wimmelbuch_room_direct_shelf_v1';
export const ROOM_TOUR_SIT_ANIM_KEY = 'wimmelbuch_room_sit_anim_v1';
export const ROOM_TOUR_PLAYED_SESSION_KEY = 'wimmelbuch_room_intro_played_v1';
export const ROOM_TOUR_FADE_IN_MS = 260;
export const ROOM_TOUR_SKIP_FADE_OUT_MS = 260;
export const ROOM_TOUR_CLIP_TIMINGS = Object.freeze({
  intro: Object.freeze({ leadSec: 0.65, fadeOutMs: 680 }),
  sit: Object.freeze({ leadSec: 0.45, fadeOutMs: 580 }),
  stand: Object.freeze({ leadSec: 0.55, fadeOutMs: 620 })
});

export function getRoomTourClipTiming(kind = 'intro') {
  return ROOM_TOUR_CLIP_TIMINGS[kind] || ROOM_TOUR_CLIP_TIMINGS.intro;
}

export function shouldTriggerEarlyHandoff({
  currentTime = 0,
  duration = 0,
  leadSec = 0.5,
  alreadyTriggered = false
} = {}) {
  if (alreadyTriggered) return false;
  const dur = Number(duration);
  const cur = Number(currentTime);
  const lead = Number(leadSec);
  if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(cur) || cur <= 0) return false;
  if (!Number.isFinite(lead) || lead <= 0) return false;
  if (dur <= lead + 0.15) return false;
  return dur - cur <= lead;
}

export function pickRoomTourVariant({ width = 1280, height = 720 } = {}) {
  return Number(height) > Number(width) ? 'mobile' : 'desktop';
}

export function getRoomTourAssetUrls({ variant = 'desktop', mediaVersions = null } = {}) {
  const isMobile = variant === 'mobile';
  const versions = mediaVersions && typeof mediaVersions === 'object' ? mediaVersions : null;
  const versioned = (rel) => (versions?.[rel] ? withAssetVersion(rel, versions[rel]) : rel);
  const introRaw = isMobile
    ? './assets/room-tour/room-tour-intro-mobile.mp4'
    : './assets/room-tour/room-tour-intro-desktop.mp4';
  const sitRaw = isMobile
    ? './assets/room-tour/room-tour-sit-mobile.mp4'
    : './assets/room-tour/room-tour-sit-desktop.mp4';
  const standRaw = isMobile
    ? './assets/room-tour/room-tour-stand-mobile.mp4'
    : './assets/room-tour/room-tour-stand-desktop.mp4';
  return {
    doorPoster: isMobile
      ? './assets/room-tour/door-poster-mobile.webp'
      : './assets/room-tour/door-poster-desktop.webp',
    apartmentBg: isMobile
      ? './assets/shelf/apartment-bg-mobile.webp'
      : './assets/shelf/apartment-bg.webp',
    sitBg: isMobile
      ? './assets/room-tour/sit-bg-mobile.webp'
      : './assets/room-tour/sit-bg-desktop.webp',
    introVideo: versioned(introRaw),
    sitVideo: versioned(sitRaw),
    standVideo: versioned(standRaw)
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

export function shouldPlayStandAnimation({
  sitEnabled = true,
  reducedMotion = false,
  offlineBundle = false,
  fromHistory = false
} = {}) {
  return shouldPlaySitAnimation({ sitEnabled, reducedMotion, offlineBundle, fromHistory });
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
  win = typeof window !== 'undefined' ? window : null,
  getMediaVersions = null,
  onUnlockMedia = () => {},
  onEnterComplete = () => {},
  onDirectShelf = () => {}
} = {}) {
  let doorOpen = false;
  let clipActive = false;
  let clipStarted = false;
  let currentKind = '';
  let finishCallback = null;
  let takeoverCallback = null;
  let earlyHandoffTriggered = false;
  let fadeTimer = 0;
  let startTimeoutTimer = 0;
  let revealFallbackTimer = 0;
  let takeoverTimer = 0;
  let skipHintTimer = 0;
  let resizeBound = false;
  let doorBound = false;
  const skipGuard = createTwoTapSkipGuard({ windowMs: 2600 });
  const scheduleRaf = (fn) => {
    if (win && typeof win.requestAnimationFrame === 'function') {
      return win.requestAnimationFrame(fn);
    }
    return setTimeout(fn, 0);
  };

  function currentVariant() {
    return pickRoomTourVariant({
      width: win?.innerWidth || 1280,
      height: win?.innerHeight || 720
    });
  }

  function syncDoorPoster() {
    if (!doorPosterEl) return;
    const mediaVersions = typeof getMediaVersions === 'function'
      ? getMediaVersions()
      : (win?.__WIMMEL_MEDIA_VERSIONS__ || null);
    const assets = getRoomTourAssetUrls({ variant: currentVariant(), mediaVersions });
    if (doorPosterEl.getAttribute('src') !== assets.doorPoster) {
      doorPosterEl.setAttribute('src', assets.doorPoster);
    }
  }

  function hideSkipHint() {
    if (skipHintTimer) {
      clearTimeout(skipHintTimer);
      skipHintTimer = 0;
    }
    skipGuard.reset();
    skipHintEl?.classList.add('hidden');
  }

  function clearTransitionTimers() {
    if (startTimeoutTimer) {
      clearTimeout(startTimeoutTimer);
      startTimeoutTimer = 0;
    }
    if (revealFallbackTimer) {
      clearTimeout(revealFallbackTimer);
      revealFallbackTimer = 0;
    }
    if (takeoverTimer) {
      clearTimeout(takeoverTimer);
      takeoverTimer = 0;
    }
  }

  function clearFadeTimer() {
    if (fadeTimer) {
      clearTimeout(fadeTimer);
      fadeTimer = 0;
    }
  }

  function detachVideoListeners() {
    if (!videoEl) return;
    videoEl.onended = null;
    videoEl.onerror = null;
    videoEl.onplaying = null;
    videoEl.ontimeupdate = null;
  }

  function pauseAndResetVideo() {
    if (!videoEl) return;
    try {
      videoEl.pause();
    } catch {
      // Video optional
    }
    videoEl.removeAttribute?.('src');
    videoEl.removeAttribute?.('poster');
    try {
      videoEl.load();
    } catch {
      // Video optional
    }
  }

  function finishClip({ skipped = false, fallback = false, instant = false, skippedByPointer = false } = {}) {
    if (!clipActive && !finishCallback) return;
    const wasStarted = clipStarted;
    clipActive = false;
    clipStarted = false;
    earlyHandoffTriggered = false;
    const kind = currentKind;
    currentKind = '';
    clearTransitionTimers();
    hideSkipHint();
    detachVideoListeners();
    win?.removeEventListener?.('keydown', onKeyDown, true);

    const cb = finishCallback;
    finishCallback = null;
    takeoverCallback = null;

    const meta = skippedByPointer
      ? { kind, skipped, fallback, skippedByPointer: true }
      : { kind, skipped, fallback };

    const finalizeDom = () => {
      clearFadeTimer();
      videoStageEl?.classList.add('hidden');
      videoStageEl?.classList.remove('is-entering', 'is-fading-out');
      videoStageEl?.style?.removeProperty?.('--room-tour-fade-out-ms');
      doorScreenEl?.classList.add('hidden');
      doorScreenEl?.classList.remove('is-fading-out', 'is-starting');
      pauseAndResetVideo();
    };

    if (instant || fallback || !wasStarted) {
      finalizeDom();
      cb?.(meta);
      return;
    }

    const fadeOutMs = skipped ? ROOM_TOUR_SKIP_FADE_OUT_MS : getRoomTourClipTiming(kind).fadeOutMs;
    doorScreenEl?.classList.add('hidden');
    doorScreenEl?.classList.remove('is-fading-out', 'is-starting');

    // Hand off immediately so the target view appears under the dissolving video
    cb?.(meta);
    videoStageEl?.style?.setProperty?.('--room-tour-fade-out-ms', `${fadeOutMs}ms`);
    videoStageEl?.classList.remove('is-entering');
    videoStageEl?.classList.add('is-fading-out');
    clearFadeTimer();
    fadeTimer = setTimeout(finalizeDom, fadeOutMs + 40);
  }

  function handleSkipTap(e, { fromPointer = false } = {}) {
    if (!clipActive) return;
    if (e) {
      e.stopPropagation?.();
      e.preventDefault?.();
    }
    const res = skipGuard.tap();
    if (res.confirmed) {
      finishClip({ skipped: true, skippedByPointer: fromPointer });
      return;
    }
    skipHintEl?.classList.remove('hidden');
    if (skipHintTimer) clearTimeout(skipHintTimer);
    skipHintTimer = setTimeout(() => hideSkipHint(), 2600);
  }

  function onKeyDown(e) {
    if (!clipActive) return;
    if (e.key === 'Escape') {
      handleSkipTap(e, { fromPointer: false });
    }
  }

  function hideDoorImmediate() {
    doorOpen = false;
    doorScreenEl?.classList.add('hidden');
    doorScreenEl?.classList.remove('is-fading-out', 'is-starting');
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
      enterBtnEl?.addEventListener('click', (e) => {
        e.stopPropagation?.();
        if (!doorOpen) return;
        onUnlockMedia();
        doorOpen = false;
        // Keep door poster opaque behind video stage while fading only the dock UI
        doorScreenEl?.classList.add('is-starting');
        playClip('intro', {
          onFinished: (meta) => onEnterComplete(meta)
        });
      });
      directBtnEl?.addEventListener('click', (e) => {
        e.stopPropagation?.();
        if (!doorOpen) return;
        onUnlockMedia();
        hideDoorImmediate();
        onDirectShelf();
      });
      videoStageEl?.addEventListener('pointerdown', (e) => {
        if (!clipActive) return;
        handleSkipTap(e, { fromPointer: true });
      });
    }
  }

  function showDoor() {
    bindEventsOnce();
    if (clipActive) finishClip({ skipped: true, instant: true });
    clearFadeTimer();
    syncDoorPoster();
    doorOpen = true;
    doorScreenEl?.classList.remove('is-fading-out', 'is-starting');
    doorScreenEl?.classList.remove('hidden');
  }

  function playClip(kind = 'intro', { onFinished = () => {}, onVisualTakeover = null } = {}) {
    bindEventsOnce();
    if (clipActive) finishClip({ skipped: true, instant: true });
    if (fadeTimer) {
      clearFadeTimer();
      videoStageEl?.classList.remove('is-fading-out', 'is-entering');
      videoStageEl?.style?.removeProperty?.('--room-tour-fade-out-ms');
      pauseAndResetVideo();
    }
    if (!videoStageEl || !videoEl) {
      hideDoorImmediate();
      onVisualTakeover?.({ kind });
      onFinished({ kind, skipped: false, fallback: true });
      return;
    }

    const mediaVersions = typeof getMediaVersions === 'function'
      ? getMediaVersions()
      : (win?.__WIMMEL_MEDIA_VERSIONS__ || null);
    const assets = getRoomTourAssetUrls({ variant: currentVariant(), mediaVersions });
    const timing = getRoomTourClipTiming(kind);
    const src = kind === 'sit'
      ? assets.sitVideo
      : kind === 'stand'
        ? assets.standVideo
        : assets.introVideo;
    const poster = kind === 'sit'
      ? assets.apartmentBg
      : kind === 'stand'
        ? assets.sitBg
        : assets.doorPoster;

    currentKind = kind;
    clipActive = true;
    clipStarted = false;
    earlyHandoffTriggered = false;
    finishCallback = onFinished;
    takeoverCallback = onVisualTakeover;
    hideSkipHint();

    videoStageEl.style?.removeProperty?.('--room-tour-fade-out-ms');
    videoStageEl.classList.remove('is-fading-out', 'hidden');
    videoStageEl.classList.add('is-entering');

    videoEl.muted = true;
    videoEl.defaultMuted = true;
    videoEl.playsInline = true;
    videoEl.playbackRate = 1;
    videoEl.defaultPlaybackRate = 1;
    videoEl.setAttribute?.('playsinline', '');
    videoEl.setAttribute?.('muted', '');
    if (poster) videoEl.setAttribute?.('poster', poster);
    else videoEl.removeAttribute?.('poster');
    videoEl.src = src;

    const revealVideo = () => {
      if (clipStarted || !clipActive) return;
      clipStarted = true;
      if (startTimeoutTimer) {
        clearTimeout(startTimeoutTimer);
        startTimeoutTimer = 0;
      }
      if (revealFallbackTimer) {
        clearTimeout(revealFallbackTimer);
        revealFallbackTimer = 0;
      }
      scheduleRaf(() => {
        if (clipActive) {
          videoStageEl.classList.remove('is-entering');
        }
      });
      takeoverTimer = setTimeout(() => {
        takeoverTimer = 0;
        if (!clipActive) return;
        if (kind === 'intro') {
          doorScreenEl?.classList.add('hidden');
          doorScreenEl?.classList.remove('is-fading-out', 'is-starting');
        }
        const tk = takeoverCallback;
        takeoverCallback = null;
        tk?.({ kind });
      }, ROOM_TOUR_FADE_IN_MS + 20);
    };

    videoEl.onplaying = () => {
      if (typeof videoEl.requestVideoFrameCallback === 'function') {
        videoEl.requestVideoFrameCallback(() => revealVideo());
        if (!revealFallbackTimer) {
          revealFallbackTimer = setTimeout(() => revealVideo(), 120);
        }
      } else {
        revealVideo();
      }
    };
    videoEl.ontimeupdate = () => {
      if (!clipStarted && videoEl.currentTime > 0.01) {
        revealVideo();
      }
      if (
        clipStarted &&
        shouldTriggerEarlyHandoff({
          currentTime: videoEl.currentTime,
          duration: videoEl.duration,
          leadSec: timing.leadSec,
          alreadyTriggered: earlyHandoffTriggered
        })
      ) {
        earlyHandoffTriggered = true;
        finishClip({ skipped: false, fallback: false });
      }
    };
    videoEl.onended = () => finishClip({ skipped: false, fallback: false });
    videoEl.onerror = () => finishClip({ skipped: false, fallback: true, instant: true });
    win?.addEventListener?.('keydown', onKeyDown, true);

    startTimeoutTimer = setTimeout(() => {
      if (clipActive && !clipStarted) {
        finishClip({ skipped: false, fallback: true, instant: true });
      }
    }, 3500);

    try {
      const p = videoEl.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          finishClip({ skipped: false, fallback: true, instant: true });
        });
      }
    } catch {
      finishClip({ skipped: false, fallback: true, instant: true });
    }
  }

  function cancel() {
    hideDoorImmediate();
    if (clipActive) {
      finishClip({ skipped: true, instant: true });
    } else if (fadeTimer) {
      clearFadeTimer();
      videoStageEl?.classList.add('hidden');
      videoStageEl?.classList.remove('is-entering', 'is-fading-out');
      videoStageEl?.style?.removeProperty?.('--room-tour-fade-out-ms');
      pauseAndResetVideo();
    }
  }

  return {
    showDoor,
    playClip,
    cancel,
    isActive: () => clipActive,
    getActiveKind: () => currentKind,
    isDoorOpen: () => doorOpen
  };
}
