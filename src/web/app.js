import { SceneViewer } from './viewer.js';
import {
  SEEN_SNAPSHOT_KEY,
  NOTIFY_OPTIN_KEY,
  escapeHtml,
  getHashesStorageKey,
  getBadgesStorageKey,
  buildBooksSnapshot,
  diffBooksSnapshot,
  backfillPlayedSceneHashes,
  findChangedPlayedScenes,
  applySceneResetChoice,
  recordSceneHashOnFind,
  mergeSceneBadges,
  buildUpdateBannerText
} from './updates.js';
import {
  BOSS_UNLOCK_PREFIX,
  BOSS_BEST_TIME_PREFIX,
  BOSS_VICTORY_PREFIX,
  getBossStorageKey,
  isMainScene,
  computeMainProgress,
  parseBossQueryFlags,
  resolveBossScene,
  shouldUnlockBoss,
  createBossBattleState,
  getPhaseTargets,
  applyBossHit,
  updateBestTime,
  formatBossDuration
} from './boss-logic.js';

const state = {
  studioMode: false,
  staticMode: false,
  staticMultiBook: false,
  books: [],
  bookId: 'wo-steckt-leo',
  config: null,
  currentView: 'overview',
  currentSceneIdx: 0,
  foundByScene: {},
  hashesByScene: {},
  badgesByScene: {},
  whatsNewItems: [],
  pendingChangedScenes: [],
  currentSnapshot: null,
  hintStages: {},
  showSolutions: false,
  soundEnabled: true,
  timerInterval: null,
  elapsedSeconds: 0,
  viewer: null,
  editor: null,
  bossScene: null,
  bossUnlocked: false,
  inBossMode: false,
  bossBattle: null,
  bossTimerInterval: 0,
  bossSplatLayer: null,
  bossArenaUrl: null,
  bossModuleCache: null,
  thermosTapCount: 0,
  thermosLastTapAt: 0,
  didAutoTestBlackHole: false
};

let audioCtx = null;

function playChime() {
  if (!state.soundEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const now = audioCtx.currentTime;
    const playTone = (freq, start, dur) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };
    playTone(587.33, now, 0.22);
    playTone(880.0, now + 0.11, 0.34);
  } catch {
    // Audio optional
  }
}

function showToast(message, type = 'info', link = null, action = null) {
  const container = document.getElementById('toast-container');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  if (link) {
    const a = document.createElement('a');
    a.href = link.href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = link.text;
    el.appendChild(a);
  }
  if (action && typeof action.onClick === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action-btn';
    btn.textContent = action.label || 'Ausführen';
    btn.addEventListener('click', () => {
      el.remove();
      action.onClick();
    });
    el.appendChild(btn);
  }
  container.appendChild(el);
  setTimeout(() => el.remove(), link ? 8000 : action ? 6500 : 3200);
}

function formatBuiltAt(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(d);
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

function initPwaUpdater(initialMeta) {
  const currentVersion =
    document.querySelector('meta[name="wimmelbuch-version"]')?.getAttribute('content') ||
    initialMeta?.version ||
    '';
  const builtAt =
    document.querySelector('meta[name="wimmelbuch-built-at"]')?.getAttribute('content') ||
    initialMeta?.builtAt ||
    '';

  const checkBtn = document.getElementById('btn-check-update');
  const notifyBtn = document.getElementById('btn-notifications');
  const overviewBtn = document.getElementById('btn-overview-update');
  const versionLabel = document.getElementById('app-version-label');
  const banner = document.getElementById('update-banner');
  const bannerText = document.getElementById('update-banner-text');
  const applyBtn = document.getElementById('btn-apply-update');
  const dismissBtn = document.getElementById('btn-dismiss-update');

  checkBtn?.classList.remove('hidden');
  notifyBtn?.classList.remove('hidden');
  overviewBtn?.classList.remove('hidden');
  if (versionLabel) {
    const formattedDate = formatBuiltAt(builtAt);
    if (formattedDate) {
      versionLabel.textContent = `Installierter Stand: ${formattedDate}`;
      versionLabel.classList.remove('hidden');
    } else if (currentVersion) {
      versionLabel.textContent = `Installierte Version: ${currentVersion}`;
      versionLabel.classList.remove('hidden');
    }
  }

  let swRegistration = null;
  let isCheckingUpdate = false;
  let isApplyingUpdate = false;
  let lastAutoCheckAt = 0;
  let dismissedVersion = null;
  let lastHiddenNotifiedVersion = null;
  const hadController = !!(navigator.serviceWorker && navigator.serviceWorker.controller);

  function isNotifyOptedIn() {
    try {
      return (
        localStorage.getItem(NOTIFY_OPTIN_KEY) === '1' &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      );
    } catch {
      return false;
    }
  }

  function updateNotifyButtonUi() {
    if (!notifyBtn) return;
    const enabled = isNotifyOptedIn();
    notifyBtn.textContent = enabled ? '🔔' : '🔕';
    notifyBtn.classList.toggle('is-active', enabled);
    notifyBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    notifyBtn.title = enabled
      ? 'Update-Benachrichtigungen aktiv (zum Deaktivieren tippen)'
      : 'Update-Benachrichtigungen aktivieren';
  }

  async function syncPeriodicRegistration(enable) {
    const reg = swRegistration || (await navigator.serviceWorker?.ready?.catch(() => null));
    if (!reg || !('periodicSync' in reg)) return false;
    try {
      if (enable) {
        await reg.periodicSync.register('wimmelbuch-version-check', {
          minInterval: 12 * 60 * 60 * 1000
        });
      } else {
        await reg.periodicSync.unregister('wimmelbuch-version-check');
      }
      return true;
    } catch {
      return false;
    }
  }

  async function toggleNotifications() {
    if (isNotifyOptedIn()) {
      try {
        localStorage.setItem(NOTIFY_OPTIN_KEY, '0');
      } catch {
        // Storage optional
      }
      await syncPeriodicRegistration(false);
      updateNotifyButtonUi();
      showToast('Update-Benachrichtigungen deaktiviert.');
      return;
    }

    if (typeof Notification === 'undefined') {
      showToast(
        'Dieser Browser unterstützt keine System-Benachrichtigungen. Du siehst Updates aber immer direkt als Banner & Badge beim Öffnen.',
        'info'
      );
      return;
    }

    let permission = Notification.permission;
    if (permission === 'default') {
      try {
        permission = await Notification.requestPermission();
      } catch {
        permission = 'denied';
      }
    }

    if (permission !== 'granted') {
      try {
        localStorage.setItem(NOTIFY_OPTIN_KEY, '0');
      } catch {
        // Storage optional
      }
      updateNotifyButtonUi();
      showToast('Benachrichtigungen blockiert – in den Browser-Einstellungen freigeben. In-App-Badges bleiben aktiv.', 'error');
      return;
    }

    try {
      localStorage.setItem(NOTIFY_OPTIN_KEY, '1');
    } catch {
      // Storage optional
    }
    updateNotifyButtonUi();

    const periodicOk = await syncPeriodicRegistration(true);
    if (periodicOk) {
      showToast('Update-Benachrichtigungen aktiviert! (Hintergrund-Prüfung ca. 1–2× täglich)', 'success');
    } else {
      showToast(
        'Benachrichtigungen erlaubt! Hinweis: Safari/iOS unterstützt keine automatische Hintergrund-Prüfung – In-App-Banner & „NEU“-Badges erscheinen beim Öffnen.',
        'info'
      );
    }
  }

  updateNotifyButtonUi();

  function showUpdateBanner(remote = null) {
    if (!banner) return;
    if (remote?.version && remote.version === dismissedVersion) return;
    if (bannerText) {
      bannerText.textContent = buildUpdateBannerText(remote, state.currentSnapshot);
    }
    banner.classList.remove('hidden');
    if (remote?.version) banner.dataset.remoteVersion = remote.version;
  }

  async function maybeNotifyHiddenUpdate(remote) {
    if (!remote?.version || remote.version === lastHiddenNotifiedVersion) return;
    if (document.visibilityState !== 'hidden' || !isNotifyOptedIn()) return;
    if (!swRegistration?.showNotification) return;
    lastHiddenNotifiedVersion = remote.version;
    try {
      const msg = buildUpdateBannerText(remote, state.currentSnapshot);
      await swRegistration.showNotification('Wimmelbuch Studio · Update', {
        body: msg,
        icon: './icons/icon-192.png',
        badge: './icons/icon-192.png',
        tag: 'wimmelbuch-update',
        data: { url: './', version: remote.version }
      });
    } catch {
      // Optional
    }
  }

  async function applyAppUpdate({ forceClear = false } = {}) {
    if (isApplyingUpdate) return;
    isApplyingUpdate = true;
    try {
      const probe = await fetch(`./version.json?ts=${Date.now()}`, { cache: 'no-store' });
      if (!probe.ok) throw new Error(`HTTP ${probe.status}`);
    } catch {
      isApplyingUpdate = false;
      showToast('Keine Verbindung – Offline-Daten bleiben geschützt.', 'error');
      return;
    }

    showToast('App wird aktualisiert…', 'info');
    try {
      if (swRegistration?.waiting) {
        swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      if (forceClear && 'caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.startsWith('wimmelbuch-pwa-')).map((k) => caches.delete(k)));
      }
      await swRegistration?.update().catch(() => {});
    } catch {
      // Reload holt aktuelle App-Shell über Network-First nach
    }
    window.location.reload();
  }

  async function checkForAppUpdate({ manual = false } = {}) {
    if (isCheckingUpdate || isApplyingUpdate) return;
    if (!navigator.onLine) {
      if (manual) {
        showToast('Du bist offline – zum Aktualisieren kurz mit dem Internet verbinden.', 'error');
      }
      return;
    }

    isCheckingUpdate = true;
    lastAutoCheckAt = Date.now();
    checkBtn?.classList.add('is-checking');

    try {
      const [, remote] = await Promise.all([
        swRegistration?.update().catch(() => {}),
        fetch(`./version.json?ts=${Date.now()}`, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      ]);

      const versionChanged = Boolean(remote?.version && currentVersion && remote.version !== currentVersion);
      const hasWaitingWorker = Boolean(swRegistration?.waiting);

      if (versionChanged || hasWaitingWorker) {
        if (manual) {
          await applyAppUpdate({ forceClear: true });
        } else {
          showUpdateBanner(remote);
          await maybeNotifyHiddenUpdate(remote);
        }
      } else if (manual) {
        showToast('App ist bereits auf dem neuesten Stand.', 'success', null, {
          label: 'Trotzdem neu laden',
          onClick: () => applyAppUpdate({ forceClear: true })
        });
      }
    } finally {
      isCheckingUpdate = false;
      checkBtn?.classList.remove('is-checking');
    }
  }

  notifyBtn?.addEventListener('click', () => toggleNotifications());
  checkBtn?.addEventListener('click', () => checkForAppUpdate({ manual: true }));
  overviewBtn?.addEventListener('click', () => checkForAppUpdate({ manual: true }));
  applyBtn?.addEventListener('click', () => applyAppUpdate({ forceClear: true }));
  dismissBtn?.addEventListener('click', () => {
    dismissedVersion = banner?.dataset?.remoteVersion || dismissedVersion;
    banner?.classList.add('hidden');
  });

  if (
    'serviceWorker' in navigator &&
    (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  ) {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        swRegistration = reg;
        if (isNotifyOptedIn()) {
          syncPeriodicRegistration(true);
        }
        if (reg.waiting && hadController) {
          showUpdateBanner();
        }
        reg.addEventListener('updatefound', () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener('statechange', () => {
            if (nw.state === 'installed' && hadController) {
              showUpdateBanner();
            }
          });
        });
      })
      .catch(() => {});

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !isApplyingUpdate) {
        showUpdateBanner();
      }
    });
  }

  setTimeout(() => checkForAppUpdate({ manual: false }), 4000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastAutoCheckAt >= 30000) {
      checkForAppUpdate({ manual: false });
    }
  });
  window.addEventListener('online', () => {
    checkForAppUpdate({ manual: false });
  });
}

function assetUrl(rel) {
  if (!rel) return '';
  if (/^(https?:|data:|\/)/.test(rel)) return rel;
  const offlineAssets = window.__OFFLINE_BUNDLE__?.assets;
  if (offlineAssets && offlineAssets[rel]) return offlineAssets[rel];
  if (state.staticMultiBook) return `./books/${encodeURIComponent(state.bookId)}/${rel}`;
  if (state.staticMode) return `./book/${rel}`;
  return `/books/${encodeURIComponent(state.bookId)}/${rel}`;
}

function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage voll/gesperrt ignorieren
  }
}

function storageKey() {
  return `wimmelbuch-progress:${state.bookId}`;
}

function loadProgress() {
  state.foundByScene = readJsonStorage(storageKey(), {});
  state.hashesByScene = readJsonStorage(getHashesStorageKey(state.bookId), {});
  state.badgesByScene = readJsonStorage(getBadgesStorageKey(state.bookId), {});
  if (state.config?.scenes) {
    const backfill = backfillPlayedSceneHashes(state.config.scenes, state.foundByScene, state.hashesByScene);
    if (backfill.changed) {
      state.hashesByScene = backfill.hashes;
      saveHashes();
    }
  }
}

function saveProgress() {
  writeJsonStorage(storageKey(), state.foundByScene);
}

function saveHashes() {
  writeJsonStorage(getHashesStorageKey(state.bookId), state.hashesByScene);
}

function saveBadges() {
  writeJsonStorage(getBadgesStorageKey(state.bookId), state.badgesByScene);
}

function clearAppBadgeIfAllRead() {
  const hasCurrentUnread = Object.keys(state.badgesByScene || {}).length > 0;
  if (!hasCurrentUnread && state.whatsNewItems.length === 0 && typeof navigator?.clearAppBadge === 'function') {
    navigator.clearAppBadge().catch(() => {});
  }
}

function renderWhatsNewPanel() {
  const panel = document.getElementById('whats-new-panel');
  const list = document.getElementById('whats-new-list');
  if (!panel || !list) return;

  if (!Array.isArray(state.whatsNewItems) || state.whatsNewItems.length === 0) {
    panel.classList.add('hidden');
    list.innerHTML = '';
    return;
  }

  list.innerHTML = '';
  for (const item of state.whatsNewItems) {
    const li = document.createElement('li');
    const isNew = item.status === 'new';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'whats-new-item';
    btn.innerHTML = `
      <span class="whats-new-pill ${isNew ? 'is-new' : 'is-updated'}">${isNew ? 'NEU' : 'AKTUALISIERT'}</span>
      <span class="whats-new-item-main">
        <strong>${escapeHtml(item.sceneTitle)}</strong>
        <span>${escapeHtml(item.bookTitle)}</span>
      </span>
      <span class="whats-new-arrow" aria-hidden="true">→</span>
    `;
    btn.addEventListener('click', async () => {
      if (item.bookId && item.bookId !== state.bookId) {
        const select = document.getElementById('book-switcher');
        if (select) select.value = item.bookId;
        await loadBook(item.bookId);
      }
      const targetIdx = getMainScenes().findIndex((s) => s.id === item.sceneId);
      if (targetIdx >= 0) {
        state.currentSceneIdx = targetIdx;
        switchView('search');
      }
    });
    li.appendChild(btn);
    list.appendChild(li);
  }
  panel.classList.remove('hidden');
}

function closeResetModal() {
  document.getElementById('scene-reset-modal')?.classList.add('hidden');
}

function renderResetModal(changedScenes) {
  const modal = document.getElementById('scene-reset-modal');
  const list = document.getElementById('reset-scene-list');
  if (!modal || !list) return;

  state.pendingChangedScenes = changedScenes;
  if (!changedScenes || changedScenes.length === 0) {
    list.innerHTML = '';
    modal.classList.add('hidden');
    return;
  }

  list.innerHTML = '';
  for (const item of changedScenes) {
    const scene = (state.config?.scenes || []).find((s) => s.id === item.sceneId);
    if (!scene) continue;
    const card = document.createElement('div');
    card.className = 'reset-scene-item';
    const detailParts = [`${item.foundCount} / ${item.totalTargets} bisher gefunden`];
    if (item.removedCount > 0) detailParts.push(`${item.removedCount} entfernt`);
    if (item.remainingTargets > 0) detailParts.push(`${item.remainingTargets} noch offen`);
    card.innerHTML = `
      <div>
        <h3>${escapeHtml(item.title)}</h3>
        <p class="reset-scene-meta">${escapeHtml(detailParts.join(' · '))}</p>
      </div>
      <div class="reset-scene-actions">
        <button type="button" class="btn-primary btn-sm" data-scene-id="${escapeHtml(item.sceneId)}" data-choice="reset-scene">Welt zurücksetzen</button>
        <button type="button" class="btn-secondary btn-sm" data-scene-id="${escapeHtml(item.sceneId)}" data-choice="keep-progress">Fortschritt behalten</button>
      </div>
    `;
    card.querySelectorAll('button[data-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const choice = btn.dataset.choice;
        const next = applySceneResetChoice(state.foundByScene, state.hashesByScene, scene, choice);
        state.foundByScene = next.foundByScene;
        state.hashesByScene = next.storedHashes;
        saveProgress();
        saveHashes();

        if (state.badgesByScene[scene.id] === 'updated') {
          delete state.badgesByScene[scene.id];
          saveBadges();
        }
        state.whatsNewItems = state.whatsNewItems.filter(
          (w) => !(w.bookId === state.bookId && w.sceneId === scene.id)
        );
        clearAppBadgeIfAllRead();

        showToast(
          choice === 'reset-scene'
            ? `„${scene.title}“ zurückgesetzt – viel Spaß beim Neuentdecken!`
            : `Fortschritt für „${scene.title}“ aktualisiert und behalten.`,
          'success'
        );

        const remaining = state.pendingChangedScenes.filter((c) => c.sceneId !== scene.id);
        renderResetModal(remaining);
        renderOverview();
        if (state.currentView === 'search') {
          const curScene = state.config?.scenes?.[state.currentSceneIdx];
          if (curScene && curScene.id === scene.id) {
            openScene(state.currentSceneIdx, { skipResetPrompt: true });
          }
        }
      });
    });
    list.appendChild(card);
  }
  modal.classList.remove('hidden');
}

function checkAndPromptChangedScenes(onlySceneId = null) {
  if (!state.config?.scenes) return;
  let changed = findChangedPlayedScenes(state.config.scenes, state.foundByScene, state.hashesByScene);
  if (onlySceneId) {
    changed = changed.filter((c) => c.sceneId === onlySceneId);
  }
  if (changed.length > 0) {
    renderResetModal(changed);
  }
}

function processStartupSnapshot(staticMeta) {
  if (!Array.isArray(staticMeta?.books) || staticMeta.books.length === 0) return;
  const currentVersion =
    document.querySelector('meta[name="wimmelbuch-version"]')?.getAttribute('content') ||
    staticMeta.version ||
    '';
  const prevSnapshot = readJsonStorage(SEEN_SNAPSHOT_KEY, null);
  const diff = diffBooksSnapshot(prevSnapshot, staticMeta.books);
  const nextSnapshot = buildBooksSnapshot(currentVersion, staticMeta.books);
  state.currentSnapshot = nextSnapshot;
  writeJsonStorage(SEEN_SNAPSHOT_KEY, nextSnapshot);

  if (!diff.isInitial && diff.totalChanges > 0) {
    const affectedBooks = new Set([
      ...diff.newScenes.map((x) => x.bookId),
      ...diff.updatedScenes.map((x) => x.bookId)
    ]);
    for (const bId of affectedBooks) {
      const existing = readJsonStorage(getBadgesStorageKey(bId), {});
      const merged = mergeSceneBadges(existing, diff, bId);
      writeJsonStorage(getBadgesStorageKey(bId), merged);
      if (bId === state.bookId) state.badgesByScene = merged;
    }
    state.whatsNewItems = [...diff.newScenes, ...diff.updatedScenes];
    renderOverview();
  }
  clearAppBadgeIfAllRead();
}

function renderStars(difficulty) {
  const full = Math.round(Number(difficulty) || 1);
  return '★'.repeat(Math.max(1, Math.min(5, full))) + '☆'.repeat(Math.max(0, 5 - Math.max(1, Math.min(5, full))));
}

function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function applyTheme() {
  const t = state.config?.theme;
  if (!t) return;
  if (t.primaryColor) document.documentElement.style.setProperty('--primary', t.primaryColor);
  if (t.accentColor) document.documentElement.style.setProperty('--accent', t.accentColor);
  if (t.paperColor) document.documentElement.style.setProperty('--paper', t.paperColor);
}

function getColorForTarget(target) {
  if (target.markerColor) return target.markerColor;
  const ch = (state.config?.characters || []).find((c) => c.id === target.characterId);
  return ch?.markerColor || '#F97316';
}

function getMainScenes() {
  return (state.config?.scenes || []).filter(isMainScene);
}

function updateGlobalProgress() {
  const { found, total } = computeMainProgress(state.config?.scenes, state.foundByScene);
  document.getElementById('global-progress').textContent = `${found} / ${total} gefunden`;
}

function readBossStorage(prefix) {
  try {
    return localStorage.getItem(getBossStorageKey(prefix, state.bookId));
  } catch {
    return null;
  }
}

function writeBossStorage(prefix, value) {
  try {
    localStorage.setItem(getBossStorageKey(prefix, state.bookId), String(value));
  } catch {
    // Storage optional
  }
}

async function loadBossModule() {
  if (window.__WIMMEL_BOSS_MODE__) return window.__WIMMEL_BOSS_MODE__;
  if (state.bossModuleCache) return state.bossModuleCache;
  const mod = await import('./boss-mode.js');
  state.bossModuleCache = mod;
  return mod;
}

function stopBossTimer() {
  if (state.bossTimerInterval) {
    window.clearInterval(state.bossTimerInterval);
    state.bossTimerInterval = 0;
  }
}

function teardownBossMode() {
  state.inBossMode = false;
  stopBossTimer();
  state.bossSplatLayer?.stop();
  document.getElementById('boss-hud')?.classList.add('hidden');
  document.getElementById('boss-phase-banner')?.classList.add('hidden');
  document.getElementById('search-viewer-shell')?.classList.remove('boss-shake');
  state.viewer?.setOverlayDrawer?.(null, { animated: false });
}

function unlockBossAndPersist() {
  if (!state.bossScene) return false;
  const wasUnlocked = state.bossUnlocked;
  state.bossUnlocked = true;
  writeBossStorage(BOSS_UNLOCK_PREFIX, '1');
  renderSecretBossSlot();
  return !wasUnlocked;
}

function initBossStateForCurrentBook() {
  state.bossScene = resolveBossScene(state.bookId, state.config?.scenes);
  if (!state.bossScene) {
    state.bossUnlocked = false;
    renderSecretBossSlot();
    return;
  }
  const persisted = readBossStorage(BOSS_UNLOCK_PREFIX) === '1';
  state.bossUnlocked = shouldUnlockBoss(
    state.bookId,
    state.config?.scenes,
    state.foundByScene,
    persisted,
    window.location.search
  );
  if (state.bossUnlocked && !persisted) {
    writeBossStorage(BOSS_UNLOCK_PREFIX, '1');
  }
  renderSecretBossSlot();

  if (parseBossQueryFlags(window.location.search).testBlackHole && !state.didAutoTestBlackHole) {
    state.didAutoTestBlackHole = true;
    window.setTimeout(() => {
      triggerBossIntro();
    }, 120);
  }
}

function renderSecretBossSlot() {
  const slot = document.getElementById('secret-boss-slot');
  if (!slot) return;
  if (!state.bossScene || !state.bossUnlocked) {
    slot.classList.add('hidden');
    slot.innerHTML = '';
    return;
  }
  const victorious = readBossStorage(BOSS_VICTORY_PREFIX) === '1';
  const bestMs = Number(readBossStorage(BOSS_BEST_TIME_PREFIX) || 0);
  const hasBest = victorious && Number.isFinite(bestMs) && bestMs > 0;
  const thumbHtml = state.bossScene.thumb
    ? `<div class="secret-boss-thumb"><img src="${escapeHtml(assetUrl(state.bossScene.thumb))}" alt="${escapeHtml(state.bossScene.title || 'MECHA-TAUBE 4700')}"></div>`
    : '';
  slot.classList.remove('hidden');
  slot.innerHTML = `
    <article class="secret-boss-card">
      ${thumbHtml}
      <div class="secret-boss-content">
        <span class="secret-boss-eyebrow">⚡ Geheime Bonus-Welt 9 · Freigeschaltet</span>
        <h3>${escapeHtml(state.bossScene.title || 'MECHA-TAUBE 4700')}</h3>
        <p>${escapeHtml(state.bossScene.subtitle || 'Plot-Twist aus der Thermoskanne · 3-Phasen-Bosskampf')}</p>
        ${hasBest ? `<span class="secret-boss-record">🏆 Bestzeit: ${escapeHtml(formatBossDuration(bestMs))}</span>` : ''}
      </div>
      <div class="secret-boss-actions">
        <button type="button" class="btn-primary btn-sm" id="btn-secret-boss-start">⚔️ Bosskampf starten</button>
        <button type="button" class="btn-secondary btn-sm" id="btn-secret-boss-intro">🌀 Intro nochmal abspielen</button>
        ${victorious ? '<button type="button" class="btn-ghost btn-sm" id="btn-secret-boss-cert">📜 Urkunde ansehen</button>' : ''}
      </div>
    </article>
  `;
  slot.querySelector('#btn-secret-boss-start')?.addEventListener('click', () => startBossBattle());
  slot.querySelector('#btn-secret-boss-intro')?.addEventListener('click', () => triggerBossIntro());
  slot.querySelector('#btn-secret-boss-cert')?.addEventListener('click', async () => {
    const mod = await loadBossModule();
    const { total } = computeMainProgress(state.config?.scenes, state.foundByScene);
    mod.showBossVictoryOverlay({
      elapsedMs: bestMs || 0,
      bestMs: bestMs || 0,
      isNewRecord: false,
      totalMainTargets: total || 106,
      soundEnabled: state.soundEnabled,
      onReplayFight: () => startBossBattle(),
      onReplayIntro: () => triggerBossIntro(),
      onBackOverview: () => switchView('overview')
    });
  });
}

async function triggerBossIntro() {
  if (!state.bossScene) return;
  const mod = await loadBossModule();
  const thermosChar = (state.config?.characters || []).find((c) => c.id === 'thermos');
  const thermosImgUrl = thermosChar?.avatar ? assetUrl(thermosChar.avatar) : '';
  mod.runBlackHoleIntro({
    sourceCanvas: state.viewer?.getCanvasElement?.() || null,
    thermosImgUrl,
    soundEnabled: state.soundEnabled,
    onStartBoss: () => startBossBattle()
  });
}

function updateBossHud(flash = false) {
  const hud = document.getElementById('boss-hud');
  const battle = state.bossBattle;
  const bossScene = state.bossScene;
  if (!hud || !battle || !bossScene) return;

  const phases = bossScene.boss?.phases || [];
  const totalPhases = phases.length || 3;
  const curPhaseInfo = phases.find((p) => p.phase === battle.phase);
  const phaseTitleText = curPhaseInfo?.name
    ? curPhaseInfo.name.replace(/^Phase\s+\d+:\s*/i, '')
    : `Phase ${battle.phase}`;

  const phaseEl = document.getElementById('boss-hud-phase');
  const titleEl = document.getElementById('boss-hud-phase-title');
  const hpTextEl = document.getElementById('boss-hud-hp-text');
  const timerEl = document.getElementById('boss-hud-timer');
  const trackEl = document.getElementById('boss-hp-track');

  if (phaseEl) phaseEl.textContent = `Phase ${battle.phase}/${totalPhases}`;
  if (titleEl) titleEl.textContent = phaseTitleText;
  if (hpTextEl) hpTextEl.textContent = `${battle.hp} / ${battle.maxHp} HP`;
  if (timerEl) {
    const elapsed = battle.startedAtMs != null
      ? (battle.isVictory ? battle.elapsedMs : Math.max(0, Date.now() - battle.startedAtMs))
      : 0;
    timerEl.textContent = `⏱ ${formatBossDuration(elapsed)}`;
  }
  if (trackEl) {
    const lost = battle.maxHp - battle.hp;
    trackEl.innerHTML = Array.from({ length: battle.maxHp }, (_, idx) => {
      const isLost = idx >= battle.hp;
      const isFlash = flash && idx === battle.hp;
      return `<span class="boss-hp-seg${isLost ? ' is-lost' : ''}${isFlash ? ' is-flash' : ''}" data-seg="${idx}" data-lost="${lost}"></span>`;
    }).join('');
  }
}

function showBossBurstWord(text) {
  const shell = document.getElementById('search-viewer-shell');
  if (!shell || !text) return;
  const pop = document.createElement('span');
  pop.className = 'boss-burst-word';
  pop.textContent = text;
  pop.style.left = `${34 + Math.random() * 32}%`;
  pop.style.top = `${36 + Math.random() * 24}%`;
  shell.appendChild(pop);
  window.setTimeout(() => pop.remove(), 680);
}

function flashBossPhaseBanner(text) {
  const banner = document.getElementById('boss-phase-banner');
  if (!banner) return;
  banner.textContent = text;
  banner.classList.remove('hidden');
  window.setTimeout(() => {
    if (banner.textContent === text) banner.classList.add('hidden');
  }, 1800);
}

function renderBossChecklist(phase) {
  if (!state.bossScene || !state.bossBattle) return;
  const phaseTargets = getPhaseTargets(state.bossScene, phase);
  const destroyedSet = new Set(state.bossBattle.destroyedIds);
  const pseudoScene = {
    ...state.bossScene,
    id: state.bossScene.id,
    targets: phaseTargets
  };
  renderTargetChecklist(pseudoScene, destroyedSet);
}

async function startBossBattle() {
  if (!state.bossScene) return;
  const mod = await loadBossModule();
  stopTimer();
  teardownBossMode();

  state.currentView = 'search';
  document.body.classList.add('in-search-view');
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById('view-search')?.classList.add('active');
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === 'search'));
  if (isCompactViewport()) setSidebarCollapsed(true);
  else setSidebarCollapsed(false);

  state.inBossMode = true;
  state.showSolutions = false;
  state.hintStages = {};
  state.bossBattle = createBossBattleState(state.bossScene);

  document.getElementById('btn-toggle-solutions').textContent = '👁 Alle Lösungen zeigen';
  document.getElementById('hint-box').classList.add('hidden');
  document.getElementById('scene-complete-banner').classList.add('hidden');

  document.getElementById('scene-chapter').textContent = 'Geheimer Bosskampf';
  document.getElementById('scene-title').textContent = state.bossScene.title;
  document.getElementById('scene-world').textContent = state.bossScene.world || 'Thermos-Dimension';
  document.getElementById('scene-style').textContent = state.bossScene.style || 'Ab 18';
  const variantPill = document.getElementById('scene-variant-pill');
  if (variantPill) {
    variantPill.textContent = '🤖 Endboss';
    variantPill.classList.remove('hidden');
  }
  document.getElementById('scene-stars').textContent = renderStars(state.bossScene.difficulty || 5);
  document.getElementById('scene-diff-label').textContent = state.bossScene.difficultyLabel || 'Geheimer Endboss';
  document.getElementById('scene-story').textContent = state.bossScene.story || '';
  document.getElementById('btn-prev-scene').disabled = true;
  document.getElementById('btn-next-scene').disabled = true;

  state.viewer?.handleResize();
  const hasRealArt = !state.bossScene.isPrototype && Boolean(state.bossScene.tiles?.items?.length || state.bossScene.image);
  let bossSrc = '';
  let bossTiles = null;
  if (hasRealArt) {
    bossSrc = assetUrl(state.bossScene.thumb || state.bossScene.image);
    bossTiles = state.bossScene.tiles?.items?.length
      ? { ...state.bossScene.tiles, items: state.bossScene.tiles.items.map((p) => assetUrl(p)) }
      : null;
  } else {
    if (!state.bossArenaUrl) {
      state.bossArenaUrl = mod.createPrototypeBossArenaDataUrl(state.bossScene);
    }
    bossSrc = state.bossArenaUrl;
  }
  const phase1Targets = getPhaseTargets(state.bossScene, 1);
  renderBossChecklist(1);

  document.getElementById('boss-hud')?.classList.remove('hidden');
  updateBossHud(false);

  const splatEl = document.getElementById('boss-splat-layer');
  state.bossSplatLayer = new mod.BossCounterAttackLayer(splatEl, {
    soundEnabled: () => state.soundEnabled
  });
  state.bossSplatLayer.start();

  try {
    await state.viewer.setScene(bossSrc, phase1Targets, {
      foundIds: new Set(),
      showAllSolutions: false,
      getColor: getColorForTarget,
      tiles: bossTiles,
      overlayDrawer: mod.createBossDamageDrawer(state.bossScene, () => state.bossBattle?.destroyedIds || []),
      animatedOverlay: true
    });
  } catch {
    showToast('Boss-Arena konnte nicht geladen werden.', 'error');
  }

  state.bossTimerInterval = window.setInterval(() => {
    if (!state.inBossMode || !state.bossBattle) return;
    const timerEl = document.getElementById('boss-hud-timer');
    if (!timerEl) return;
    const elapsed = state.bossBattle.startedAtMs != null
      ? Math.max(0, Date.now() - state.bossBattle.startedAtMs)
      : 0;
    timerEl.textContent = `⏱ ${formatBossDuration(elapsed)}`;
  }, 100);
}

async function handleBossTargetHit(target) {
  if (!state.bossScene || !state.bossBattle) return;
  const res = applyBossHit(state.bossScene, state.bossBattle, target.id, Date.now());
  if (!res.hitApplied) return;

  state.bossBattle = res.state;
  const mod = await loadBossModule();

  const shell = document.getElementById('search-viewer-shell');
  if (shell) {
    shell.classList.remove('boss-shake');
    void shell.offsetWidth;
    shell.classList.add('boss-shake');
    window.setTimeout(() => shell.classList.remove('boss-shake'), 190);
  }
  showBossBurstWord(res.burstText);
  mod.vibrateSafe(45);
  mod.playBossSfx('hit', state.soundEnabled);
  updateBossHud(true);

  if (res.victory) {
    stopBossTimer();
    state.bossSplatLayer?.stop();
    const prevBest = Number(readBossStorage(BOSS_BEST_TIME_PREFIX) || 0);
    const rec = updateBestTime(prevBest, res.state.elapsedMs);
    writeBossStorage(BOSS_VICTORY_PREFIX, '1');
    writeBossStorage(BOSS_BEST_TIME_PREFIX, rec.bestMs);
    renderBossChecklist(res.newPhase);
    state.viewer.updateState({ foundIds: new Set(res.state.destroyedIds), hintTargetId: null });
    renderSecretBossSlot();
    const { total } = computeMainProgress(state.config?.scenes, state.foundByScene);
    mod.showBossVictoryOverlay({
      elapsedMs: res.state.elapsedMs,
      bestMs: rec.bestMs,
      isNewRecord: rec.isNewRecord,
      totalMainTargets: total || 106,
      soundEnabled: state.soundEnabled,
      onReplayFight: () => startBossBattle(),
      onReplayIntro: () => triggerBossIntro(),
      onBackOverview: () => switchView('overview')
    });
    return;
  }

  if (res.phaseChanged) {
    const nextTargets = getPhaseTargets(state.bossScene, res.newPhase);
    const phases = state.bossScene.boss?.phases || [];
    const info = phases.find((p) => p.phase === res.newPhase);
    flashBossPhaseBanner(info?.name || `PHASE ${res.newPhase}!`);
    mod.playBossSfx('phase', state.soundEnabled);
    mod.vibrateSafe([80, 40, 120]);
    state.bossSplatLayer?.spawnWave(3);
    renderBossChecklist(res.newPhase);
    state.viewer.updateState({
      targets: nextTargets,
      foundIds: new Set(res.state.destroyedIds),
      showAllSolutions: state.showSolutions,
      hintTargetId: null
    });
    state.viewer.fitToContainer?.('contain');
    return;
  }

  const destroyedSet = new Set(res.state.destroyedIds);
  state.viewer.updateState({ foundIds: destroyedSet, hintTargetId: null });
  renderBossChecklist(res.state.phase);
}

function isCompactViewport() {
  return window.matchMedia('(max-width: 920px), (max-height: 540px)').matches;
}

function setSidebarCollapsed(collapsed) {
  const sb = document.getElementById('search-sidebar');
  const bd = document.getElementById('sidebar-backdrop');
  if (sb) sb.classList.toggle('collapsed', collapsed);
  if (bd) bd.classList.toggle('hidden', collapsed || !isCompactViewport());
}

function switchView(viewName) {
  state.currentView = viewName;
  document.body.classList.toggle('in-search-view', viewName === 'search');
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById(`view-${viewName}`).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === viewName));

  if (viewName === 'overview') {
    stopTimer();
    teardownBossMode();
    document.getElementById('sidebar-backdrop')?.classList.add('hidden');
    renderOverview();
  } else if (viewName === 'search') {
    if (isCompactViewport()) setSidebarCollapsed(true);
    else setSidebarCollapsed(false);
    requestAnimationFrame(() => state.viewer?.handleResize());
    openScene(state.currentSceneIdx);
  } else if (viewName === 'editor' && state.studioMode) {
    stopTimer();
    teardownBossMode();
    document.getElementById('sidebar-backdrop')?.classList.add('hidden');
    if (state.editor) state.editor.load(state.bookId, state.config, state.currentSceneIdx);
  }
}

function renderOverview() {
  const cfg = state.config;
  if (!cfg) return;
  applyTheme();
  document.title = cfg.meta.title;
  document.getElementById('topbar-title').textContent = cfg.meta.title;

  const heroCard = document.querySelector('.hero-card');
  if (heroCard) heroCard.classList.toggle('is-spread-wrap', cfg.cover?.layout === 'spread-wrap');
  document.getElementById('cover-img').src = assetUrl(cfg.cover?.image || '');
  document.getElementById('cover-badge').textContent = cfg.cover?.badgeText || `${cfg.scenes.length} Welten`;
  document.getElementById('meta-author').textContent = cfg.meta.author || 'Wimmelbuch Studio';
  document.getElementById('meta-title').textContent = cfg.meta.title;
  document.getElementById('meta-subtitle').textContent = cfg.meta.subtitle;
  document.getElementById('meta-dedication').textContent = cfg.meta.dedication || '';

  const charGrid = document.getElementById('characters-grid');
  charGrid.innerHTML = '';
  for (const ch of cfg.characters || []) {
    const card = document.createElement('div');
    card.className = 'char-card';
    card.dataset.charId = ch.id || '';
    card.innerHTML = `
      <div class="char-avatar-wrap" style="border-color:${escapeHtml(ch.markerColor || '#F97316')}">
        <img src="${escapeHtml(assetUrl(ch.avatar || ''))}" alt="${escapeHtml(ch.name)}">
      </div>
      <div>
        <span class="char-role">${escapeHtml(ch.shortLabel || 'Figur')}</span>
        <h3>${escapeHtml(ch.name)}</h3>
        <p>${escapeHtml(ch.description || '')}</p>
      </div>
    `;
    if (ch.id === 'thermos' && state.bossScene) {
      card.addEventListener('click', () => {
        const now = Date.now();
        if (now - state.thermosLastTapAt > 2500) {
          state.thermosTapCount = 0;
        }
        state.thermosLastTapAt = now;
        state.thermosTapCount += 1;
        if (state.thermosTapCount >= 5) {
          state.thermosTapCount = 0;
          unlockBossAndPersist();
          triggerBossIntro();
        }
      });
    }
    charGrid.appendChild(card);
  }

  renderWhatsNewPanel();

  const sceneGrid = document.getElementById('scenes-grid');
  sceneGrid.innerHTML = '';
  getMainScenes().forEach((scene, mainIdx) => {
    const targets = scene.targets || [];
    const foundSet = new Set(state.foundByScene[scene.id] || []);
    const foundCount = targets.filter((t) => foundSet.has(t.id)).length;
    const pct = targets.length > 0 ? Math.round((foundCount / targets.length) * 100) : 0;
    const done = targets.length > 0 && foundCount === targets.length;
    const badgeState = state.badgesByScene?.[scene.id] || '';
    const updateBadgeHtml = badgeState === 'new'
      ? '<span class="scene-update-badge is-new">NEU</span>'
      : badgeState === 'updated'
        ? '<span class="scene-update-badge is-updated">AKTUALISIERT</span>'
        : '';

    const card = document.createElement('article');
    card.className = 'scene-card';
    card.dataset.sceneId = scene.id;
    card.innerHTML = `
      <div class="scene-thumb">
        <img src="${escapeHtml(assetUrl(scene.thumb || scene.image))}" alt="${escapeHtml(scene.title)}">
        <span class="scene-num-badge">Szene ${mainIdx + 1}</span>
        ${done ? '<span class="scene-done-badge">✓ Komplett</span>' : ''}
        ${updateBadgeHtml}
      </div>
      <div class="scene-card-body">
        <div class="scene-card-tags">
          <span class="meta-tag">${escapeHtml(scene.world || 'Welt')}</span>
          <span class="meta-tag meta-tag-soft">${escapeHtml(scene.style || 'Wimmelbild')}</span>
        </div>
        <h3>${escapeHtml(scene.title)}</h3>
        <div class="scene-stars-row">
          <span class="stars">${renderStars(scene.difficulty)}</span>
          <span style="color:var(--muted);font-weight:700">${foundCount} / ${targets.length} gefunden</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      </div>
    `;
    card.addEventListener('click', () => {
      state.currentSceneIdx = mainIdx;
      switchView('search');
    });
    sceneGrid.appendChild(card);
  });

  renderSecretBossSlot();
  updateGlobalProgress();
}

function startTimer() {
  stopTimer();
  state.elapsedSeconds = 0;
  const el = document.getElementById('scene-timer');
  el.textContent = '⏱ 00:00';
  state.timerInterval = setInterval(() => {
    state.elapsedSeconds++;
    el.textContent = `⏱ ${formatTime(state.elapsedSeconds)}`;
  }, 1000);
}

function stopTimer() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
}

async function openScene(idx, { skipResetPrompt = false } = {}) {
  const scenes = getMainScenes();
  if (!scenes.length) return;
  if (state.inBossMode) {
    teardownBossMode();
  }
  state.currentSceneIdx = Math.max(0, Math.min(scenes.length - 1, idx));
  const scene = scenes[state.currentSceneIdx];

  if (state.badgesByScene?.[scene.id]) {
    delete state.badgesByScene[scene.id];
    saveBadges();
    state.whatsNewItems = state.whatsNewItems.filter(
      (w) => !(w.bookId === state.bookId && w.sceneId === scene.id)
    );
    clearAppBadgeIfAllRead();
  }

  state.showSolutions = false;
  state.hintStages = {};
  document.getElementById('btn-toggle-solutions').textContent = '👁 Alle Lösungen zeigen';
  document.getElementById('hint-box').classList.add('hidden');
  document.getElementById('scene-complete-banner').classList.add('hidden');

  document.getElementById('scene-chapter').textContent = `Szene ${state.currentSceneIdx + 1} / ${scenes.length}`;
  document.getElementById('scene-title').textContent = scene.title;
  document.getElementById('scene-world').textContent = scene.world || 'Wimmelwelt';
  document.getElementById('scene-style').textContent = scene.style || 'Illustration';
  const variantPill = document.getElementById('scene-variant-pill');
  if (variantPill) {
    variantPill.textContent = scene.variantTag ? `🎭 ${scene.variantTag}` : '';
    variantPill.classList.toggle('hidden', !scene.variantTag);
  }
  document.getElementById('scene-stars').textContent = renderStars(scene.difficulty);
  document.getElementById('scene-diff-label').textContent = scene.difficultyLabel || '';
  document.getElementById('scene-story').textContent = scene.story || '';

  document.getElementById('btn-prev-scene').disabled = state.currentSceneIdx <= 0;
  document.getElementById('btn-next-scene').disabled = state.currentSceneIdx >= scenes.length - 1;

  const foundSet = new Set(state.foundByScene[scene.id] || []);
  renderTargetChecklist(scene, foundSet);

  if (!skipResetPrompt) {
    checkAndPromptChangedScenes(scene.id);
  }

  const resolvedTiles = scene.tiles?.items?.length
    ? { ...scene.tiles, items: scene.tiles.items.map((p) => assetUrl(p)) }
    : null;

  try {
    await state.viewer.setScene(assetUrl(scene.thumb || scene.image), scene.targets || [], {
      foundIds: foundSet,
      showAllSolutions: false,
      getColor: getColorForTarget,
      tiles: resolvedTiles
    });
  } catch {
    showToast('Szenenbild konnte nicht geladen werden.', 'error');
  }

  const allDone = scene.targets.length > 0 && scene.targets.every((t) => foundSet.has(t.id));
  if (allDone) {
    stopTimer();
    document.getElementById('scene-complete-banner').classList.remove('hidden');
    document.getElementById('complete-stats').textContent = 'Du hast hier bereits alle Ziele entdeckt!';
  } else {
    startTimer();
  }
}

function renderTargetChecklist(scene, foundSet) {
  const list = document.getElementById('targets-list');
  list.innerHTML = '';
  const charMap = new Map((state.config.characters || []).map((c) => [c.id, c]));

  const targets = scene.targets || [];
  list.classList.toggle('is-dense', targets.length >= 11);

  let foundCount = 0;
  for (const t of targets) {
    const isFound = foundSet.has(t.id);
    if (isFound) foundCount++;
    const ch = t.characterId ? charMap.get(t.characterId) : null;
    const avatarRel = t.avatar || ch?.avatar;
    const color = getColorForTarget(t);
    const stage = state.hintStages[t.id] || 0;

    const item = document.createElement('div');
    item.className = `target-item ${isFound ? 'found' : ''}`;
    item.innerHTML = `
      <div class="target-icon" style="border-color:${escapeHtml(isFound ? '#16A34A' : color)}">
        ${avatarRel ? `<img src="${escapeHtml(assetUrl(avatarRel))}" alt="${escapeHtml(t.label)}">` : (t.tier === 'micro' ? '🔬' : '🔎')}
      </div>
      <div class="target-info">
        <span class="target-name">${escapeHtml(t.label)}${t.tier === 'micro' ? '<span class="target-tier-pill">Mikro</span>' : ''}</span>
        ${t.variantNote ? `<span class="target-variant">${escapeHtml(t.variantNote)}</span>` : ''}
        <span class="target-status">${isFound ? '✓ Gefunden!' : (stage > 0 ? `Tipp ${stage}/3 aktiv` : 'Noch versteckt')}</span>
      </div>
      ${!isFound ? `<button class="hint-btn" data-hint-id="${escapeHtml(t.id)}">💡 Tipp${stage > 0 ? ` ${stage + 1}` : ''}</button>` : ''}
    `;

    const hintBtn = item.querySelector('[data-hint-id]');
    if (hintBtn) {
      hintBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerHint(scene, t);
      });
    }
    list.appendChild(item);
  }

  document.getElementById('scene-found-count').textContent = `${foundCount} / ${targets.length}`;
  const hudCount = document.getElementById('hud-found-count');
  if (hudCount) hudCount.textContent = `${foundCount}/${targets.length}`;
  renderSecretBossSlot();
  updateGlobalProgress();
}

function triggerHint(scene, target) {
  const current = state.hintStages[target.id] || 0;
  const next = current >= 3 ? 3 : current + 1;
  state.hintStages[target.id] = next;

  const box = document.getElementById('hint-box');
  const title = document.getElementById('hint-box-title');
  const text = document.getElementById('hint-box-text');
  box.classList.remove('hidden');

  if (next === 1) {
    title.textContent = `Tipp 1/3 · ${target.label}`;
    text.textContent = target.hint || 'Halte die Augen offen!';
    state.viewer.updateState({ hintTargetId: null });
    if (isCompactViewport()) showToast(`💡 ${target.label}: ${target.hint || 'Halte die Augen offen!'}`);
  } else if (next === 2) {
    title.textContent = `Tipp 2/3 · Suchbereich für ${target.label}`;
    text.textContent = `${target.hint || ''} Der pulsierende Kreis zeigt dir den ungefähren Bereich!`;
    state.viewer.updateState({ hintTargetId: target.id });
    if (isCompactViewport()) showToast(`💡 Suchbereich für ${target.label} markiert!`);
  } else {
    title.textContent = `Tipp 3/3 · Direkt-Zoom auf ${target.label}`;
    text.textContent = 'Die Kamera zoomt dich direkt heran – schau in den Kreis!';
    state.viewer.updateState({ hintTargetId: target.id });
    state.viewer.flyTo(target.x, target.y, 3.2);
  }

  if (isCompactViewport()) setSidebarCollapsed(true);
  if (state.inBossMode) {
    renderBossChecklist(state.bossBattle?.phase || 1);
  } else {
    renderTargetChecklist(scene, new Set(state.foundByScene[scene.id] || []));
  }
}

function handleTargetHit(target) {
  if (state.inBossMode) {
    handleBossTargetHit(target);
    return;
  }
  const scene = state.config.scenes[state.currentSceneIdx];
  if (!scene) return;

  if (!Array.isArray(state.foundByScene[scene.id])) state.foundByScene[scene.id] = [];
  if (!state.foundByScene[scene.id].includes(target.id)) {
    state.foundByScene[scene.id].push(target.id);
    saveProgress();
  }
  const hashRec = recordSceneHashOnFind(state.hashesByScene, scene);
  if (hashRec.changed) {
    state.hashesByScene = hashRec.hashes;
    saveHashes();
  }

  const foundSet = new Set(state.foundByScene[scene.id]);
  state.viewer.updateState({ foundIds: foundSet, hintTargetId: null });
  renderTargetChecklist(scene, foundSet);
  playChime();
  showToast(`Gefunden: ${target.label}!`, 'success');

  if (state.bossScene && !state.bossUnlocked && computeMainProgress(state.config?.scenes, state.foundByScene).allFound) {
    unlockBossAndPersist();
    showToast('⚡ Geheime Bonus-Welt 9 freigeschaltet!', 'success');
    window.setTimeout(() => triggerBossIntro(), 500);
    return;
  }

  const allDone = scene.targets.every((t) => foundSet.has(t.id));
  if (allDone) {
    stopTimer();
    const banner = document.getElementById('scene-complete-banner');
    banner.classList.remove('hidden');
    document.getElementById('complete-stats').textContent = `Alle ${scene.targets.length} Ziele in ${formatTime(state.elapsedSeconds)} entdeckt!`;
    document.getElementById('btn-complete-next').textContent =
      state.currentSceneIdx < getMainScenes().length - 1 ? 'Nächste Szene →' : 'Zur Übersicht';
  }
}

async function triggerBuildPdf() {
  if (!state.studioMode) return;
  showToast('Erstelle druckfertiges A4-PDF …');
  try {
    const res = await fetch(`/api/books/${encodeURIComponent(state.bookId)}/build-pdf`, { method: 'POST' });
    const json = await res.json();
    if (!res.ok || !json.ok) throw new Error(json.error || 'PDF-Erstellung fehlgeschlagen');
    showToast(`PDF fertig (${json.pages} Seiten, ${json.sizeKb} KB)!`, 'success', {
      href: json.pdfUrl,
      text: 'PDF öffnen'
    });
  } catch (err) {
    showToast(`PDF-Fehler: ${err.message}`, 'error');
  }
}

async function loadBook(bookId) {
  teardownBossMode();
  state.bossArenaUrl = null;
  state.bookId = bookId;
  const cfgUrl = state.staticMultiBook
    ? `./books/${encodeURIComponent(bookId)}/book.config.json`
    : state.staticMode
      ? './book/book.config.json'
      : `/api/books/${encodeURIComponent(bookId)}/config`;
  const res = await fetch(cfgUrl);
  if (!res.ok) throw new Error('Buch konnte nicht geladen werden.');
  state.config = await res.json();
  state.currentSceneIdx = 0;
  loadProgress();
  state.bossScene = resolveBossScene(state.bookId, state.config?.scenes);
  renderOverview();
  initBossStateForCurrentBook();
  if (!window.__OFFLINE_BUNDLE__ && state.currentView === 'overview') {
    checkAndPromptChangedScenes();
  }
  if (state.currentView === 'editor' && state.editor) {
    state.editor.load(state.bookId, state.config, 0);
  } else if (state.currentView === 'search') {
    openScene(0);
  }
}

async function refreshBookSwitcher() {
  if (!state.studioMode) return;
  const res = await fetch('/api/books');
  const json = await res.json();
  state.books = json.books || [];
  const select = document.getElementById('book-switcher');
  select.innerHTML = state.books.map((b) => `<option value="${b.id}" ${b.id === state.bookId ? 'selected' : ''}>${b.title}</option>`).join('');
  select.classList.toggle('hidden', state.books.length === 0);
}

async function init() {
  state.viewer = new SceneViewer(document.getElementById('search-viewer'), {
    editMode: false,
    onTargetHit: handleTargetHit,
    onZoomChange: (pct) => {
      document.getElementById('zoom-readout').textContent = `${pct}%`;
    }
  });

  // Einzeldatei-Offline-Bundle direkt laden (kein fetch, funktioniert per file:// auf Handy & PC!)
  if (window.__OFFLINE_BUNDLE__) {
    state.staticMode = true;
    state.studioMode = false;
    state.bookId = window.__OFFLINE_BUNDLE__.bookId || 'herr-niemand';
    state.config = window.__OFFLINE_BUNDLE__.config;
    state.currentSceneIdx = 0;
    loadProgress();
    state.bossScene = resolveBossScene(state.bookId, state.config?.scenes);
    renderOverview();
    initBossStateForCurrentBook();
  } else {
    // Studio-Modus erkennen, sonst statischen Export laden (auf GitHub Pages ohne /api/health-404)
    const forcedStatic = document.querySelector('meta[name="wimmelbuch-mode"]')?.content === 'static';
    if (!forcedStatic) {
      try {
        const health = await fetch('/api/health', { cache: 'no-store' });
        if (health.ok) {
          const info = await health.json();
          if (info.mode === 'studio') state.studioMode = true;
        }
      } catch {
        state.studioMode = false;
      }
    }

    if (state.studioMode) {
      const { StudioEditor } = await import('./editor.js');
      document.getElementById('nav-editor').classList.remove('hidden');
      document.getElementById('btn-quick-pdf').classList.remove('hidden');
      state.editor = new StudioEditor({
        assetUrl,
        toast: showToast,
        onBuildPdf: triggerBuildPdf,
        onConfigSaved: (updated) => {
          state.config = updated;
          renderOverview();
          refreshBookSwitcher();
        },
        onBookCloned: async (newId) => {
          await refreshBookSwitcher();
          await loadBook(newId);
        }
      });
      await refreshBookSwitcher();
      const params = new URLSearchParams(window.location.search);
      const requested = params.get('book');
      const availableIds = new Set(state.books.map((b) => b.id));
      let initialId = 'wo-steckt-leo';
      if (requested && availableIds.has(requested)) initialId = requested;
      else if (availableIds.has('herr-niemand')) initialId = 'herr-niemand';
      else if (state.books[0]?.id) initialId = state.books[0].id;
      await loadBook(initialId);
      const select = document.getElementById('book-switcher');
      if (select) select.value = initialId;
    } else {
      state.staticMode = true;
      let initialId = 'wo-steckt-leo';
      let staticMeta = null;
      try {
        staticMeta = await fetch('./static-mode.json').then((r) => r.json());
        if (staticMeta.multiBook && Array.isArray(staticMeta.books) && staticMeta.books.length > 0) {
          state.staticMultiBook = true;
          state.books = staticMeta.books;
          const availableIds = new Set(state.books.map((b) => b.id));
          const params = new URLSearchParams(window.location.search);
          const requested = params.get('book');
          if (requested && availableIds.has(requested)) initialId = requested;
          else if (staticMeta.defaultBook && availableIds.has(staticMeta.defaultBook)) initialId = staticMeta.defaultBook;
          else initialId = state.books[0].id;
          const select = document.getElementById('book-switcher');
          if (select) {
            select.innerHTML = state.books.map((b) => `<option value="${b.id}" ${b.id === initialId ? 'selected' : ''}>${b.title}</option>`).join('');
            select.classList.toggle('hidden', state.books.length <= 1);
          }
        } else {
          initialId = staticMeta.bookId || 'wo-steckt-leo';
        }
      } catch {
        initialId = 'wo-steckt-leo';
      }
      state.bookId = initialId;
      await loadBook(initialId);

      if (!window.__OFFLINE_BUNDLE__) {
        processStartupSnapshot(staticMeta);
        initPwaUpdater(staticMeta);
      }
    }
  }

  // Events
  document.getElementById('btn-home').addEventListener('click', () => switchView('overview'));
  document.getElementById('btn-back-overview').addEventListener('click', () => switchView('overview'));
  document.getElementById('btn-start-first').addEventListener('click', () => switchView('search'));

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('book-switcher').addEventListener('change', (e) => {
    loadBook(e.target.value);
  });

  document.getElementById('btn-sound').addEventListener('click', (e) => {
    state.soundEnabled = !state.soundEnabled;
    e.currentTarget.textContent = state.soundEnabled ? '🔊' : '🔇';
  });

  document.getElementById('btn-quick-pdf').addEventListener('click', triggerBuildPdf);

  document.getElementById('btn-reset-progress').addEventListener('click', () => {
    state.foundByScene = {};
    state.hashesByScene = {};
    saveProgress();
    saveHashes();
    renderOverview();
    showToast('Fortschritt zurückgesetzt.');
  });

  document.getElementById('btn-dismiss-whats-new')?.addEventListener('click', () => {
    state.whatsNewItems = [];
    renderWhatsNewPanel();
    clearAppBadgeIfAllRead();
  });

  document.getElementById('btn-close-reset-modal')?.addEventListener('click', () => closeResetModal());
  document.getElementById('scene-reset-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeResetModal();
  });

  document.getElementById('btn-mobile-back')?.addEventListener('click', () => switchView('overview'));
  document.getElementById('btn-close-sidebar')?.addEventListener('click', () => setSidebarCollapsed(true));
  document.getElementById('sidebar-backdrop')?.addEventListener('click', () => setSidebarCollapsed(true));

  document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
    const sb = document.getElementById('search-sidebar');
    const willCollapse = !sb.classList.contains('collapsed');
    setSidebarCollapsed(willCollapse);
    if (!isCompactViewport()) {
      setTimeout(() => state.viewer.fitToContainer(), 240);
    }
  });

  document.querySelectorAll('.viewer-controls, .viewer-hud-top-left, .boss-hud').forEach((el) => {
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
  });

  document.getElementById('btn-zoom-in').addEventListener('click', () => state.viewer.zoomBy(1.3));
  document.getElementById('btn-zoom-out').addEventListener('click', () => state.viewer.zoomBy(1 / 1.3));
  document.getElementById('btn-zoom-fit').addEventListener('click', () => state.viewer.toggleFitMode());

  const fsBtn = document.getElementById('btn-fullscreen');
  if (fsBtn && document.fullscreenEnabled && document.documentElement.requestFullscreen) {
    fsBtn.classList.remove('hidden');
    fsBtn.addEventListener('click', async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch {
        showToast('Vollbild wird von diesem Browser nicht unterstützt.', 'error');
      }
    });
    document.addEventListener('fullscreenchange', () => {
      const active = !!document.fullscreenElement;
      fsBtn.classList.toggle('active', active);
      fsBtn.textContent = active ? '⤓' : '⛶';
      state.viewer?.handleResize();
      requestAnimationFrame(() => state.viewer?.handleResize());
    });
  }

  document.getElementById('btn-toggle-solutions').addEventListener('click', (e) => {
    state.showSolutions = !state.showSolutions;
    e.currentTarget.textContent = state.showSolutions ? '🙈 Lösungen ausblenden' : '👁 Alle Lösungen zeigen';
    state.viewer.updateState({ showAllSolutions: state.showSolutions });
    if (isCompactViewport()) setSidebarCollapsed(true);
  });

  document.getElementById('btn-prev-scene').addEventListener('click', () => {
    if (isCompactViewport()) setSidebarCollapsed(true);
    openScene(state.currentSceneIdx - 1);
  });
  document.getElementById('btn-next-scene').addEventListener('click', () => {
    if (isCompactViewport()) setSidebarCollapsed(true);
    openScene(state.currentSceneIdx + 1);
  });

  document.getElementById('btn-complete-next').addEventListener('click', () => {
    if (state.currentSceneIdx < getMainScenes().length - 1) {
      openScene(state.currentSceneIdx + 1);
    } else {
      switchView('overview');
    }
  });
}

init().catch((err) => {
  console.error(err);
  showToast(`Startfehler: ${err.message}`, 'error');
});
