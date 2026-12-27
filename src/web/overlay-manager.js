/**
 * Zentraler Overlay-/Modal-Stack auf Basis von nav-history.js.
 * Verwaltet Öffnen, Schließen, ghost-freie Übergänge (replaceCurrent),
 * globales Escape, Fokus-Management und Click-Through-Schutz.
 */

const FOCUSABLE_SELECTOR = [
  'button:not([disabled]):not([tabindex="-1"])',
  'a[href]:not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

export function suppressNextClick(ms = 350, doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || typeof doc.addEventListener !== 'function') return () => {};
  let active = true;
  let timer = 0;
  const cleanup = () => {
    if (!active) return;
    active = false;
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    doc.removeEventListener('click', blocker, true);
  };
  const blocker = (e) => {
    if (!active) return;
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.stopImmediatePropagation === 'function') {
      e.stopImmediatePropagation();
    }
    cleanup();
  };
  doc.addEventListener('click', blocker, true);
  timer = setTimeout(cleanup, Math.max(0, Number(ms) || 350));
  return cleanup;
}

function focusElementCleanly(element) {
  if (!element) return;
  try {
    const focusable = element.querySelector?.(FOCUSABLE_SELECTOR);
    const target = focusable || element;
    if (target === element && !element.hasAttribute?.('tabindex')) {
      element.setAttribute?.('tabindex', '-1');
    }
    target.focus?.({ preventScroll: true });
  } catch {
    // Focus optional
  }
}

export function createOverlayManager({
  nav = null,
  doc = typeof document !== 'undefined' ? document : null,
  onStackChange = null
} = {}) {
  const stack = [];
  let keydownBound = false;

  function emitChange() {
    if (typeof onStackChange === 'function') {
      onStackChange(stack.map((s) => s.id));
    }
  }

  function openOverlay(
    id,
    {
      element = null,
      triggerEl = null,
      onClose = null,
      allowEscape = true,
      handleEscape = null,
      pushNav = true,
      replaceNav = false,
      navLevel = 'overlay',
      navPayload = null,
      autoFocus = false
    } = {}
  ) {
    const existingIdx = stack.findIndex((item) => item.id === id);
    if (existingIdx >= 0) {
      stack.splice(existingIdx, 1);
    }

    const savedTrigger = triggerEl || (doc?.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null);
    const entry = {
      id,
      element,
      triggerEl: savedTrigger,
      onClose,
      allowEscape,
      handleEscape,
      pushedNav: Boolean(pushNav || replaceNav),
      navLevel
    };
    stack.push(entry);

    const payload = navPayload !== null ? navPayload : { id };
    if (replaceNav) {
      nav?.replaceCurrent?.(navLevel, payload);
    } else if (pushNav) {
      nav?.push?.(navLevel, payload);
    }

    if (autoFocus && element) {
      focusElementCleanly(element);
    }
    emitChange();
    return entry;
  }

  function closeOverlay(id, { fromHistory = false, restoreFocus = true, invokeOnClose = true } = {}) {
    const idx = stack.findIndex((item) => item.id === id);
    if (idx < 0) return false;
    const [entry] = stack.splice(idx, 1);

    if (invokeOnClose && typeof entry.onClose === 'function') {
      entry.onClose({ fromHistory });
    }
    if (!fromHistory && entry.pushedNav) {
      nav?.popFromUi?.();
    }
    if (restoreFocus && entry.triggerEl && entry.triggerEl.isConnected !== false) {
      try {
        entry.triggerEl.focus?.({ preventScroll: true });
      } catch {
        // Focus restore optional
      }
    }
    emitChange();
    return true;
  }

  function transitionOverlay(fromId, toId, toOpts = {}) {
    const idx = stack.findIndex((item) => item.id === fromId);
    let inheritedTrigger = toOpts.triggerEl || null;
    let hadNavEntry = false;
    if (idx >= 0) {
      const [prev] = stack.splice(idx, 1);
      hadNavEntry = prev.pushedNav;
      if (!inheritedTrigger) inheritedTrigger = prev.triggerEl;
      if (typeof prev.onClose === 'function') {
        prev.onClose({ fromHistory: true, transitioningTo: toId });
      }
    }
    return openOverlay(toId, {
      ...toOpts,
      triggerEl: inheritedTrigger,
      pushNav: !hadNavEntry,
      replaceNav: hadNavEntry
    });
  }

  function getTopOverlay() {
    return stack.length > 0 ? stack[stack.length - 1] : null;
  }

  function isOpen(id) {
    return stack.some((item) => item.id === id);
  }

  function hasAnyOpen() {
    return stack.length > 0;
  }

  function handleKeyDown(e) {
    if (!e || e.key !== 'Escape') return false;
    const top = getTopOverlay();
    if (!top) return false;
    if (typeof top.handleEscape === 'function') {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
      top.handleEscape(e);
      return true;
    }
    if (top.allowEscape === false) return false;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    closeOverlay(top.id, { fromHistory: false });
    return true;
  }

  function bindGlobalEscape() {
    if (keydownBound || !doc || typeof doc.addEventListener !== 'function') return;
    keydownBound = true;
    doc.addEventListener('keydown', handleKeyDown);
  }

  function destroy() {
    if (keydownBound && doc && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('keydown', handleKeyDown);
    }
    keydownBound = false;
    stack.length = 0;
  }

  return {
    openOverlay,
    closeOverlay,
    transitionOverlay,
    getTopOverlay,
    isOpen,
    hasAnyOpen,
    getStack: () => [...stack],
    handleKeyDown,
    bindGlobalEscape,
    destroy,
    suppressNextClick: (ms = 350) => suppressNextClick(ms, doc)
  };
}
