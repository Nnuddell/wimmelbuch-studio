export function createNavStackController({
  historyApi = null,
  onNavigate = null,
  onExitGuardToast = null,
  now = () => Date.now(),
  exitWindowMs = 2000
} = {}) {
  const canUseHistory = Boolean(
    historyApi &&
    typeof historyApi.pushState === 'function' &&
    typeof historyApi.replaceState === 'function' &&
    typeof historyApi.back === 'function'
  );

  let useHistory = canUseHistory;
  let seq = 0;
  let fallbackStack = [];
  let currentEntry = null;
  let lastGuardToastAt = 0;
  let suppressNextPop = false;
  let exitBypass = false;

  function makeEntry(level, payload = null) {
    seq += 1;
    return { __wbNav: true, seq, level, payload };
  }

  function safeReplace(entry) {
    if (!useHistory) {
      fallbackStack = [entry];
      currentEntry = entry;
      return;
    }
    try {
      historyApi.replaceState(entry, '', '');
      currentEntry = entry;
    } catch {
      useHistory = false;
      fallbackStack = [entry];
      currentEntry = entry;
    }
  }

  function safePush(entry) {
    if (!useHistory) {
      fallbackStack.push(entry);
      currentEntry = entry;
      return;
    }
    try {
      historyApi.pushState(entry, '', '');
      currentEntry = entry;
    } catch {
      useHistory = false;
      fallbackStack.push(entry);
      currentEntry = entry;
    }
  }

  function init(initialLevel = 'overview', initialPayload = null) {
    seq = 0;
    lastGuardToastAt = 0;
    suppressNextPop = false;
    exitBypass = false;

    const guardEntry = makeEntry('guard', null);
    const initialEntry = makeEntry(initialLevel, initialPayload);
    if (useHistory) {
      safeReplace(guardEntry);
      if (useHistory) {
        safePush(initialEntry);
      } else {
        fallbackStack = [guardEntry, initialEntry];
        currentEntry = initialEntry;
      }
    } else {
      fallbackStack = [guardEntry, initialEntry];
      currentEntry = initialEntry;
    }
  }

  function push(level, payload = null) {
    const entry = makeEntry(level, payload);
    if (currentEntry && currentEntry.level === level) {
      const sameOverlay = level === 'overlay'
        && currentEntry.payload?.id
        && currentEntry.payload?.id === payload?.id;
      if (sameOverlay) return currentEntry;
    }
    safePush(entry);
    return entry;
  }

  function replaceCurrent(level, payload = null) {
    const entry = makeEntry(level, payload);
    if (useHistory) {
      safeReplace(entry);
    } else if (fallbackStack.length > 0) {
      fallbackStack[fallbackStack.length - 1] = entry;
      currentEntry = entry;
    } else {
      fallbackStack.push(entry);
      currentEntry = entry;
    }
    return entry;
  }

  function popFromUi() {
    if (useHistory) {
      if (!currentEntry || currentEntry.level === 'guard' || currentEntry.level === 'overview') {
        return false;
      }
      suppressNextPop = true;
      historyApi.back();
      return true;
    }
    if (fallbackStack.length <= 2) return false;
    fallbackStack.pop();
    currentEntry = fallbackStack[fallbackStack.length - 1] || null;
    return true;
  }

  function triggerBackAction() {
    if (useHistory) {
      historyApi.back();
      return true;
    }
    if (fallbackStack.length <= 1) return false;
    const prev = fallbackStack.pop();
    const next = fallbackStack[fallbackStack.length - 1] || null;
    handlePopState(next, prev);
    return true;
  }

  function handlePopState(stateObj, explicitPrev = null) {
    if (exitBypass) {
      exitBypass = false;
      return { action: 'exit-bypass' };
    }

    const prevEntry = explicitPrev || currentEntry;
    if (suppressNextPop) {
      suppressNextPop = false;
      if (stateObj && stateObj.__wbNav) {
        currentEntry = stateObj;
      }
      return { action: 'suppressed', prev: prevEntry, next: currentEntry };
    }

    if (!stateObj || !stateObj.__wbNav) {
      return { action: 'ignored' };
    }

    // Ignore forward navigation
    if (prevEntry && typeof prevEntry.seq === 'number' && stateObj.seq > prevEntry.seq) {
      currentEntry = stateObj;
      return { action: 'forward', prev: prevEntry, next: stateObj };
    }

    // Hit the guard entry from Overview -> 2-second double-back exit protection
    if (stateObj.level === 'guard') {
      const t = now();
      if (lastGuardToastAt > 0 && t - lastGuardToastAt < exitWindowMs) {
        lastGuardToastAt = 0;
        exitBypass = true;
        currentEntry = stateObj;
        if (useHistory) historyApi.back();
        return { action: 'exit-allowed' };
      }
      lastGuardToastAt = t;
      const rePushed = makeEntry('overview', null);
      safePush(rePushed);
      if (typeof onExitGuardToast === 'function') onExitGuardToast();
      return { action: 'exit-guarded' };
    }

    currentEntry = stateObj;
    if (typeof onNavigate === 'function') {
      onNavigate({ prev: prevEntry, next: stateObj });
    }
    return { action: 'back', prev: prevEntry, next: stateObj };
  }

  function getCurrent() {
    return currentEntry;
  }

  function isUsingHistoryApi() {
    return useHistory;
  }

  return {
    init,
    push,
    replaceCurrent,
    popFromUi,
    triggerBackAction,
    handlePopState,
    getCurrent,
    isUsingHistoryApi
  };
}
