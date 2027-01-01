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
  let depth = 1;
  let fallbackStack = [];
  let currentEntry = null;
  let lastGuardToastAt = 0;
  let suppressNextPop = false;
  let pendingAfterPop = null;
  let exitBypass = false;

  function makeEntry(level, payload = null) {
    seq += 1;
    return { __wbNav: true, seq, level, payload };
  }

  function safeReplace(entry) {
    if (!useHistory) {
      if (fallbackStack.length > 0) {
        fallbackStack[fallbackStack.length - 1] = entry;
      } else {
        fallbackStack = [entry];
      }
      currentEntry = entry;
      depth = Math.max(1, fallbackStack.length - 1);
      return;
    }
    try {
      historyApi.replaceState(entry, '', '');
      currentEntry = entry;
    } catch {
      useHistory = false;
      fallbackStack = [entry];
      currentEntry = entry;
      depth = 1;
    }
  }

  function safePush(entry) {
    if (!useHistory) {
      fallbackStack.push(entry);
      currentEntry = entry;
      depth = Math.max(1, fallbackStack.length - 1);
      return;
    }
    try {
      historyApi.pushState(entry, '', '');
      currentEntry = entry;
    } catch {
      useHistory = false;
      fallbackStack.push(entry);
      currentEntry = entry;
      depth = Math.max(1, fallbackStack.length - 1);
    }
  }

  function init(initialLevel = 'overview', initialPayload = null) {
    seq = 0;
    depth = 1;
    lastGuardToastAt = 0;
    suppressNextPop = false;
    pendingAfterPop = null;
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
    if (useHistory && suppressNextPop) {
      pendingAfterPop = { mode: 'push', entry };
      currentEntry = entry;
      depth += 1;
      return entry;
    }
    safePush(entry);
    depth += 1;
    return entry;
  }

  function replaceCurrent(level, payload = null) {
    const entry = makeEntry(level, payload);
    if (useHistory && suppressNextPop) {
      pendingAfterPop = { mode: 'replace', entry };
      currentEntry = entry;
      return entry;
    }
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
      depth = Math.max(1, depth - 1);
      historyApi.back();
      return true;
    }
    if (fallbackStack.length <= 2) return false;
    fallbackStack.pop();
    currentEntry = fallbackStack[fallbackStack.length - 1] || null;
    depth = Math.max(1, fallbackStack.length - 1);
    return true;
  }

  function popToOverviewFromUi() {
    if (useHistory) {
      pendingAfterPop = null;
      if (depth <= 1) {
        if (currentEntry?.level !== 'overview') {
          replaceCurrent('overview', null);
        }
        return false;
      }
      const steps = depth - 1;
      depth = 1;
      currentEntry = makeEntry('overview', null);
      suppressNextPop = true;
      if (steps > 1 && typeof historyApi.go === 'function') {
        historyApi.go(-steps);
      } else {
        historyApi.back();
      }
      return true;
    }
    if (fallbackStack.length <= 2) {
      if (fallbackStack.length === 2) {
        fallbackStack[1] = makeEntry('overview', null);
        currentEntry = fallbackStack[1];
      }
      depth = 1;
      return false;
    }
    fallbackStack.length = 2;
    fallbackStack[1] = makeEntry('overview', null);
    currentEntry = fallbackStack[1];
    depth = 1;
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
    depth = Math.max(1, fallbackStack.length - 1);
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
      const pending = pendingAfterPop;
      pendingAfterPop = null;
      if (pending) {
        if (pending.mode === 'replace') safeReplace(pending.entry);
        else safePush(pending.entry);
      } else if (stateObj && stateObj.__wbNav) {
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
      depth += 1;
      return { action: 'forward', prev: prevEntry, next: stateObj };
    }

    // Hit the guard entry from Overview -> 2-second double-back exit protection
    if (stateObj.level === 'guard') {
      const t = now();
      if (lastGuardToastAt > 0 && t - lastGuardToastAt < exitWindowMs) {
        lastGuardToastAt = 0;
        exitBypass = true;
        currentEntry = stateObj;
        depth = 0;
        if (useHistory) historyApi.back();
        return { action: 'exit-allowed' };
      }
      lastGuardToastAt = t;
      const rePushed = makeEntry('overview', null);
      safePush(rePushed);
      depth = 1;
      if (typeof onExitGuardToast === 'function') onExitGuardToast();
      return { action: 'exit-guarded' };
    }

    currentEntry = stateObj;
    depth = stateObj.level === 'overview' ? 1 : Math.max(1, depth - 1);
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
    popToOverviewFromUi,
    triggerBackAction,
    handlePopState,
    getCurrent,
    isUsingHistoryApi
  };
}
