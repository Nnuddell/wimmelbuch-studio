/**
 * Zentraler Vollbild-Controller mit Fullscreen-Lifecycle-Sync und Listener-Abo.
 */

export function getFullscreenElement(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return null;
  return doc.fullscreenElement || doc.webkitFullscreenElement || null;
}

export function isFullscreenSupported(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return false;
  const el = doc.documentElement;
  return Boolean(
    (doc.fullscreenEnabled || doc.webkitFullscreenEnabled) &&
    (el?.requestFullscreen || el?.webkitRequestFullscreen)
  );
}

export function isFullscreenActive(doc = typeof document !== 'undefined' ? document : null) {
  return Boolean(getFullscreenElement(doc));
}

export function createFullscreenController({
  doc = typeof document !== 'undefined' ? document : null,
  respectManualExit = false
} = {}) {
  let userExitedFullscreen = false;
  let wasFullscreen = isFullscreenActive(doc);
  const listeners = new Set();

  function notify() {
    const info = {
      supported: isFullscreenSupported(doc),
      active: isFullscreenActive(doc),
      userExitedFullscreen
    };
    for (const fn of listeners) {
      try {
        fn(info);
      } catch {
        // Listener errors isolated
      }
    }
  }

  function requestAppFullscreen({ force = false } = {}) {
    try {
      if (!doc) return false;
      if (force) userExitedFullscreen = false;
      if (!force && userExitedFullscreen) return false;
      if (!isFullscreenSupported(doc) || getFullscreenElement(doc)) return false;
      const el = doc.documentElement;
      if (typeof el.requestFullscreen === 'function') {
        const p = el.requestFullscreen({ navigationUI: 'hide' });
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            try {
              const p2 = el.requestFullscreen();
              if (p2 && typeof p2.catch === 'function') p2.catch(() => {});
            } catch {
              // Silent fallback
            }
          });
        }
        return true;
      }
      if (typeof el.webkitRequestFullscreen === 'function') {
        el.webkitRequestFullscreen();
        return true;
      }
    } catch {
      // Silent fallback (iOS Safari / restricted embeds)
    }
    return false;
  }

  function exitAppFullscreen({ markUserExited = true } = {}) {
    try {
      if (markUserExited) userExitedFullscreen = true;
      if (!doc || !getFullscreenElement(doc)) return false;
      if (typeof doc.exitFullscreen === 'function') {
        const p = doc.exitFullscreen();
        if (p && typeof p.catch === 'function') p.catch(() => {});
        return true;
      }
      if (typeof doc.webkitExitFullscreen === 'function') {
        doc.webkitExitFullscreen();
        return true;
      }
    } catch {
      // Silent fallback
    }
    return false;
  }

  function toggleAppFullscreen() {
    if (isFullscreenActive(doc)) {
      exitAppFullscreen({ markUserExited: true });
      notify();
      return false;
    }
    userExitedFullscreen = false;
    requestAppFullscreen({ force: true });
    notify();
    return true;
  }

  function handleFullscreenChange() {
    const nowActive = isFullscreenActive(doc);
    if (respectManualExit && wasFullscreen && !nowActive) {
      userExitedFullscreen = true;
    }
    wasFullscreen = nowActive;
    notify();
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function initFullscreenLifecycle({
    autoOnPointerDown = true,
    ignoreSelector = '#btn-fullscreen, #btn-toggle-fullscreen'
  } = {}) {
    if (!doc) return () => {};
    wasFullscreen = isFullscreenActive(doc);
    const onPointerDown = (e) => {
      if (!autoOnPointerDown) return;
      if (ignoreSelector && e.target?.closest?.(ignoreSelector)) return;
      if (isFullscreenSupported(doc) && !getFullscreenElement(doc) && !userExitedFullscreen) {
        requestAppFullscreen();
      }
    };
    doc.addEventListener('fullscreenchange', handleFullscreenChange);
    doc.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    if (autoOnPointerDown) {
      doc.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    }
    notify();
    return () => {
      doc.removeEventListener('fullscreenchange', handleFullscreenChange);
      doc.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      if (autoOnPointerDown) {
        doc.removeEventListener('pointerdown', onPointerDown, { capture: true });
      }
    };
  }

  return {
    getFullscreenElement: () => getFullscreenElement(doc),
    isFullscreenSupported: () => isFullscreenSupported(doc),
    isFullscreenActive: () => isFullscreenActive(doc),
    getUserExitedFullscreen: () => userExitedFullscreen,
    setUserExitedFullscreen: (val) => {
      userExitedFullscreen = Boolean(val);
    },
    requestAppFullscreen,
    exitAppFullscreen,
    toggleAppFullscreen,
    handleFullscreenChange,
    subscribe,
    initFullscreenLifecycle
  };
}
