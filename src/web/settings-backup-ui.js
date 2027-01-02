/**
 * Einstellungs-Popover (inkl. Raumfahrt-Optionen & Vollbild), Backup-Dialog,
 * Reset-Dialog für geänderte Welten, Was-ist-neu-Panel und PWA-Update-UI.
 */

import { escapeHtml } from './utils/html.js';
import { setSoundEnabled } from './audio.js';
import { getAppStorage, getAppSessionStorage } from './storage.js';
import {
  NOTIFY_OPTIN_KEY,
  SEEN_SNAPSHOT_KEY,
  getBadgesStorageKey,
  buildBooksSnapshot,
  diffBooksSnapshot,
  findChangedPlayedScenes,
  applySceneResetChoice,
  mergeSceneBadges,
  buildUpdateBannerText,
  encodeProgressBackup,
  decodeProgressBackup,
  isBackupStorageKey
} from './updates.js';
import {
  TRILOGY_MIGRATION_KEY,
  FREEPLAY_ALL_KEY,
  PRE_V3_AUTO_BACKUP_KEY
} from './progression.js';
import {
  ROOM_TOUR_DIRECT_SHELF_KEY,
  ROOM_TOUR_SIT_ANIM_KEY,
  HUB3D_ENABLED_KEY
} from './room-tour.js';

export function formatBuiltAt(iso) {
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

export const AUTO_UPDATE_GUARD_KEY = 'wimmelbuch_auto_update_guard_v1';
export const AUTO_UPDATE_COOLDOWN_MS = 60_000;

export function queryServiceWorkerVersion(worker, timeoutMs = 400) {
  if (!worker || typeof worker.postMessage !== 'function' || typeof MessageChannel === 'undefined') {
    return Promise.resolve('');
  }
  return new Promise((resolve) => {
    let done = false;
    let channel = null;
    const finish = (ver) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        channel?.port1?.close?.();
        channel?.port2?.close?.();
      } catch {
        // Port cleanup optional
      }
      resolve(typeof ver === 'string' ? ver : '');
    };
    const timer = setTimeout(() => finish(''), timeoutMs);
    try {
      channel = new MessageChannel();
      channel.port1.onmessage = (event) => finish(event?.data?.version || '');
      worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
    } catch {
      finish('');
    }
  });
}

export function canAttemptStartupAutoUpdate(
  sessionStore,
  fromVersion,
  targetVersion,
  now = Date.now(),
  cooldownMs = AUTO_UPDATE_COOLDOWN_MS
) {
  if (!fromVersion || !targetVersion || fromVersion === targetVersion) return false;
  if (!sessionStore || typeof sessionStore.getItem !== 'function') return true;
  try {
    const raw = sessionStore.getItem(AUTO_UPDATE_GUARD_KEY);
    if (!raw) return true;
    const prev = JSON.parse(raw);
    if (!prev || typeof prev !== 'object') return true;
    if (prev.from === fromVersion && prev.to === targetVersion) return false;
    const age = Number(now) - Number(prev.ts || 0);
    if (Number.isFinite(age) && age >= 0 && age < cooldownMs) return false;
    return true;
  } catch {
    return true;
  }
}

export function markStartupAutoUpdateAttempt(
  sessionStore,
  fromVersion,
  targetVersion,
  now = Date.now()
) {
  if (!sessionStore || typeof sessionStore.setItem !== 'function') return;
  try {
    sessionStore.setItem(
      AUTO_UPDATE_GUARD_KEY,
      JSON.stringify({ from: String(fromVersion || ''), to: String(targetVersion || ''), ts: Number(now) })
    );
  } catch {
    // Session storage optional
  }
}

function waitForWorkerInstalled(worker, timeoutMs = 4000) {
  if (!worker || worker.state === 'installed' || worker.state === 'activated') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker.removeEventListener?.('statechange', onState);
      resolve();
    };
    const onState = () => {
      if (worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') {
        finish();
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    worker.addEventListener?.('statechange', onState);
  });
}

function activateWaitingWorkerAndWait(swContainer, worker, timeoutMs = 2000) {
  if (!worker || typeof worker.postMessage !== 'function') {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (changed) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      swContainer?.removeEventListener?.('controllerchange', onControllerChange);
      resolve(changed);
    };
    const onControllerChange = () => finish(true);
    const timer = setTimeout(() => finish(false), timeoutMs);
    swContainer?.addEventListener?.('controllerchange', onControllerChange);
    try {
      worker.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      finish(false);
    }
  });
}

function defaultIsSecureSwOrigin() {
  if (typeof window === 'undefined') return false;
  return (
    window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
  );
}

export async function runStartupAutoUpdate({
  currentVersion = '',
  swContainer = typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : null,
  sessionStore = getAppSessionStorage(),
  fetchFn = typeof fetch !== 'undefined' ? fetch : null,
  onStatus = () => {},
  reloadFn = () => {
    if (typeof window !== 'undefined') window.location.reload();
  },
  queryVersionFn = queryServiceWorkerVersion,
  timeoutMs = 1500,
  installWaitMs = 4500,
  controllerWaitMs = 2000,
  isOnline = typeof navigator !== 'undefined' ? navigator.onLine !== false : false,
  isSecureSwOrigin = defaultIsSecureSwOrigin()
} = {}) {
  if (!currentVersion || !isOnline || !isSecureSwOrigin) {
    return { reloading: false, registration: null, remote: null, silentActivated: false };
  }

  const existingRegPromise =
    swContainer && typeof swContainer.getRegistration === 'function'
      ? swContainer.getRegistration().catch(() => null)
      : Promise.resolve(null);

  const remotePromise =
    typeof fetchFn === 'function'
      ? (async () => {
          const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : 0;
          try {
            const res = await fetchFn(`./version.json?ts=${Date.now()}`, {
              cache: 'no-store',
              ...(ac ? { signal: ac.signal } : {})
            });
            return res && res.ok ? await res.json().catch(() => null) : null;
          } catch {
            return null;
          } finally {
            if (timer) clearTimeout(timer);
          }
        })()
      : Promise.resolve(null);

  let [reg, remote] = await Promise.all([existingRegPromise, remotePromise]);
  const remoteVersion = typeof remote?.version === 'string' ? remote.version : '';

  if (remoteVersion && remoteVersion !== currentVersion) {
    if (canAttemptStartupAutoUpdate(sessionStore, currentVersion, remoteVersion)) {
      markStartupAutoUpdateAttempt(sessionStore, currentVersion, remoteVersion);
      onStatus('Neue Version wird geladen …');
      try {
        if (!reg && swContainer && typeof swContainer.register === 'function') {
          reg = await swContainer.register('./sw.js', { updateViaCache: 'none' }).catch(() => null);
        }
        await reg?.update?.().catch(() => {});
        if (reg?.installing) {
          await waitForWorkerInstalled(reg.installing, installWaitMs);
        }
        if (reg?.waiting) {
          await activateWaitingWorkerAndWait(swContainer, reg.waiting, controllerWaitMs);
        }
      } catch {
        // Reload pulls fresh Network-First shell while keeping MEDIA_CACHE v2 intact
      }
      reloadFn();
      return { reloading: true, registration: reg, remote, silentActivated: false };
    }
    return { reloading: false, registration: reg, remote, silentActivated: false };
  }

  if (reg?.waiting) {
    const waitingVer = await queryVersionFn(reg.waiting);
    if ((waitingVer && waitingVer === currentVersion) || (!waitingVer && remoteVersion && remoteVersion === currentVersion)) {
      await activateWaitingWorkerAndWait(swContainer, reg.waiting, 500);
      return { reloading: false, registration: reg, remote, silentActivated: true };
    }
    if (waitingVer && waitingVer !== currentVersion && canAttemptStartupAutoUpdate(sessionStore, currentVersion, waitingVer)) {
      markStartupAutoUpdateAttempt(sessionStore, currentVersion, waitingVer);
      onStatus('Neue Version wird geladen …');
      await activateWaitingWorkerAndWait(swContainer, reg.waiting, controllerWaitMs);
      reloadFn();
      return { reloading: true, registration: reg, remote, silentActivated: false };
    }
  }

  return { reloading: false, registration: reg, remote, silentActivated: false };
}

export function initPwaUpdater(
  initialMeta,
  {
    getCurrentSnapshot,
    showToast,
    initialRegistration = null,
    isStartupLoading = () => false,
    onStartupAutoUpdating = () => {},
    onStateChange = () => {}
  }
) {
  const appChannel =
    document.querySelector('meta[name="wimmelbuch-channel"]')?.getAttribute('content') ||
    initialMeta?.channel ||
    'prod';
  const isDevChannel = appChannel === 'dev';
  const currentVersion =
    document.querySelector('meta[name="wimmelbuch-version"]')?.getAttribute('content') ||
    initialMeta?.version ||
    '';
  const builtAt =
    document.querySelector('meta[name="wimmelbuch-built-at"]')?.getAttribute('content') ||
    initialMeta?.builtAt ||
    '';

  if (isDevChannel) {
    document.body.classList.add('is-dev-channel');
    if (!document.getElementById('dev-channel-pill')) {
      const pill = document.createElement('div');
      pill.id = 'dev-channel-pill';
      pill.className = 'dev-channel-pill';
      pill.setAttribute('aria-label', 'Entwicklerversion');
      pill.textContent = 'DEV';
      document.body.appendChild(pill);
    }
  }

  const checkBtn = document.getElementById('btn-check-update');
  const notifyBtn = document.getElementById('btn-notifications');
  const versionLabel = document.getElementById('app-version-label');
  const banner = document.getElementById('update-banner');
  const bannerText = document.getElementById('update-banner-text');
  const applyBtn = document.getElementById('btn-apply-update');
  const dismissBtn = document.getElementById('btn-dismiss-update');

  checkBtn?.classList.remove('hidden');
  notifyBtn?.classList.remove('hidden');
  if (versionLabel) {
    const devPrefix = isDevChannel ? 'DEV · ' : '';
    const formattedDate = formatBuiltAt(builtAt);
    if (formattedDate) {
      versionLabel.textContent = `${devPrefix}Installierter Stand: ${formattedDate}`;
      versionLabel.classList.remove('hidden');
    } else if (currentVersion) {
      versionLabel.textContent = `${devPrefix}Installierte Version: ${currentVersion}`;
      versionLabel.classList.remove('hidden');
    }
  }

  let swRegistration = initialRegistration || null;
  let isCheckingUpdate = false;
  let isApplyingUpdate = false;
  let isSilentSelfActivation = false;
  let lastAutoCheckAt = 0;
  let dismissedVersion = null;
  let lastHiddenNotifiedVersion = null;
  const hadController = !!(navigator.serviceWorker && navigator.serviceWorker.controller);

  function isNotifyOptedIn() {
    try {
      return (
        getAppStorage().getItem(NOTIFY_OPTIN_KEY) === '1' &&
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
    const icon = document.getElementById('btn-notifications-icon');
    const stateLbl = document.getElementById('btn-notifications-state');
    if (icon) icon.textContent = enabled ? '🔔' : '🔕';
    if (stateLbl) stateLbl.textContent = enabled ? 'An' : 'Aus';
    notifyBtn.classList.toggle('is-active', enabled);
    notifyBtn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    notifyBtn.title = enabled
      ? 'Update-Benachrichtigungen aktiv (zum Deaktivieren tippen)'
      : 'Update-Benachrichtigungen aktivieren';
    onStateChange();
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
        getAppStorage().setItem(NOTIFY_OPTIN_KEY, '0');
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
        getAppStorage().setItem(NOTIFY_OPTIN_KEY, '0');
      } catch {
        // Storage optional
      }
      updateNotifyButtonUi();
      showToast('Benachrichtigungen blockiert – in den Browser-Einstellungen freigeben. In-App-Badges bleiben aktiv.', 'error');
      return;
    }

    try {
      getAppStorage().setItem(NOTIFY_OPTIN_KEY, '1');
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
      bannerText.textContent = buildUpdateBannerText(remote, getCurrentSnapshot());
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
      const msg = buildUpdateBannerText(remote, getCurrentSnapshot());
      const title = isDevChannel ? 'Herr Niemand DEV · Update' : 'Wimmelbuch Studio · Update';
      const tag = isDevChannel ? 'wimmelbuch-update-dev' : 'wimmelbuch-update';
      await swRegistration.showNotification(title, {
        body: msg,
        icon: './icons/icon-192.png',
        badge: './icons/icon-192.png',
        tag,
        data: { url: './', version: remote.version }
      });
    } catch {
      // Optional
    }
  }

  async function applyAppUpdate({ forceClear = false, silentToast = false } = {}) {
    if (isApplyingUpdate) return;
    isApplyingUpdate = true;
    try {
      const probe = await fetch(`./version.json?ts=${Date.now()}`, { cache: 'no-store' });
      if (!probe.ok) throw new Error(`HTTP ${probe.status}`);
    } catch {
      isApplyingUpdate = false;
      if (!silentToast) {
        showToast('Keine Verbindung – Offline-Daten bleiben geschützt.', 'error');
      }
      return;
    }

    if (!silentToast) {
      showToast(forceClear ? 'Cache wird geleert & App neu geladen…' : 'App wird aktualisiert…', 'info');
    }
    try {
      await swRegistration?.update().catch(() => {});
      if (forceClear) {
        if ('caches' in window) {
          const keys = await caches.keys();
          const channelKeys = keys.filter((k) =>
            isDevChannel
              ? k.startsWith('wimmelbuch-pwa-dev-') || k.startsWith('wimmelbuch-media-dev-')
              : (k.startsWith('wimmelbuch-pwa-') && !k.startsWith('wimmelbuch-pwa-dev-')) ||
                (k.startsWith('wimmelbuch-media-') && !k.startsWith('wimmelbuch-media-dev-'))
          );
          await Promise.all(channelKeys.map((k) => caches.delete(k)));
        }
        await swRegistration?.unregister?.().catch(() => {});
        window.location.reload();
        return;
      }

      if (swRegistration?.installing) {
        await waitForWorkerInstalled(swRegistration.installing, 4000);
      }
      if (swRegistration?.waiting) {
        let reloaded = false;
        const doReload = () => {
          if (reloaded) return;
          reloaded = true;
          clearTimeout(fallbackTimer);
          navigator.serviceWorker?.removeEventListener?.('controllerchange', onControllerChange);
          window.location.reload();
        };
        const onControllerChange = () => doReload();
        const fallbackTimer = setTimeout(doReload, 2500);
        navigator.serviceWorker?.addEventListener?.('controllerchange', onControllerChange);
        swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
        return;
      }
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
          await applyAppUpdate({ forceClear: false });
        } else if (
          versionChanged &&
          isStartupLoading() &&
          canAttemptStartupAutoUpdate(getAppSessionStorage(), currentVersion, remote.version)
        ) {
          markStartupAutoUpdateAttempt(getAppSessionStorage(), currentVersion, remote.version);
          onStartupAutoUpdating('Neue Version wird geladen …');
          await applyAppUpdate({ forceClear: false, silentToast: true });
        } else if (!versionChanged && hasWaitingWorker) {
          await handleWaitingWorker(swRegistration.waiting);
        } else {
          showUpdateBanner(remote);
          await maybeNotifyHiddenUpdate(remote);
        }
      } else if (manual) {
        showToast('App ist bereits auf dem neuesten Stand.', 'success', null, {
          label: 'Cache leeren & neu laden',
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
  applyBtn?.addEventListener('click', () => applyAppUpdate({ forceClear: false }));
  dismissBtn?.addEventListener('click', () => {
    dismissedVersion = banner?.dataset?.remoteVersion || dismissedVersion;
    banner?.classList.add('hidden');
  });

  async function handleWaitingWorker(worker) {
    if (!worker) return;
    const workerVer = await queryServiceWorkerVersion(worker);
    if (workerVer && currentVersion && workerVer === currentVersion) {
      isSilentSelfActivation = true;
      try {
        worker.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        isSilentSelfActivation = false;
      }
      return;
    }
    const targetVer = workerVer || 'waiting';
    if (
      isStartupLoading() &&
      canAttemptStartupAutoUpdate(getAppSessionStorage(), currentVersion, targetVer)
    ) {
      markStartupAutoUpdateAttempt(getAppSessionStorage(), currentVersion, targetVer);
      onStartupAutoUpdating('Neue Version wird geladen …');
      await applyAppUpdate({ forceClear: false, silentToast: true });
      return;
    }
    if (hadController) {
      showUpdateBanner();
    }
  }

  let registrationBound = false;
  function bindRegistration(reg) {
    if (!reg) return;
    swRegistration = reg;
    if (isNotifyOptedIn()) {
      syncPeriodicRegistration(true);
    }
    if (reg.waiting) {
      handleWaitingWorker(reg.waiting);
    }
    if (!registrationBound) {
      registrationBound = true;
      reg.addEventListener?.('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener?.('statechange', () => {
          if (nw.state === 'installed') {
            handleWaitingWorker(nw);
          }
        });
      });
    }
  }

  if (
    'serviceWorker' in navigator &&
    (window.location.protocol === 'https:' || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  ) {
    if (swRegistration) {
      bindRegistration(swRegistration);
    }
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => bindRegistration(reg))
      .catch(() => {});

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (isSilentSelfActivation) {
        isSilentSelfActivation = false;
        return;
      }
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

  return {
    toggleNotifications,
    checkForAppUpdate,
    isNotifyOptedIn
  };
}

export function applyProgressBackupToStorage(storage, entries, { replaceExisting = false } = {}) {
  if (!storage) return false;
  if (replaceExisting) {
    const keysToRemove = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && isBackupStorageKey(k)) keysToRemove.push(k);
    }
    for (const k of keysToRemove) {
      storage.removeItem(k);
    }
  }
  for (const [k, v] of Object.entries(entries || {})) {
    storage.setItem(k, v);
  }
  storage.setItem(TRILOGY_MIGRATION_KEY, '1');
  return true;
}

export function createSettingsBackupController({
  state,
  overlays,
  showToast,
  wakeSearchHud,
  readJsonStorage,
  writeJsonStorage,
  saveProgress,
  saveHashes,
  saveBadges,
  clearAppBadgeIfAllRead,
  renderOverview,
  openScene,
  loadBook,
  getMainScenes,
  switchView,
  enterSearchFullscreen,
  isQaAllowed,
  onAfterBackupImport,
  onFreeplayToggled,
  replaceBackupOnImport = false
}) {
  function setSettingsOpen(open, { fromHistory = false } = {}) {
    const pop = document.getElementById('settings-popover');
    const btn = document.getElementById('btn-settings-menu');
    if (!pop || !btn) return;
    const next = Boolean(open);
    if (state.settingsOpen === next) return;
    state.settingsOpen = next;
    pop.classList.toggle('hidden', !next);
    btn.setAttribute('aria-expanded', next ? 'true' : 'false');
    if (next) {
      overlays.openOverlay('settings-popover', {
        element: pop,
        triggerEl: btn,
        onClose: ({ fromHistory: fh } = {}) => {
          state.settingsOpen = false;
          pop.classList.add('hidden');
          btn.setAttribute('aria-expanded', 'false');
          if (!fh) wakeSearchHud();
        }
      });
    } else if (overlays.isOpen('settings-popover')) {
      overlays.closeOverlay('settings-popover', { fromHistory, invokeOnClose: false });
    }
  }

  function updateSoundUi() {
    setSoundEnabled(state.soundEnabled);
    const icon = document.getElementById('btn-sound-icon');
    const label = document.getElementById('btn-sound-state');
    const btn = document.getElementById('btn-sound');
    if (icon) icon.textContent = state.soundEnabled ? '🔊' : '🔇';
    if (label) label.textContent = state.soundEnabled ? 'An' : 'Aus';
    if (btn) {
      btn.classList.toggle('is-active', state.soundEnabled);
      btn.setAttribute('aria-pressed', state.soundEnabled ? 'true' : 'false');
    }
  }

  function readRoomTourSettings() {
    const store = getAppStorage();
    try {
      state.directToShelf = store.getItem(ROOM_TOUR_DIRECT_SHELF_KEY) === '1';
      const rawSit = store.getItem(ROOM_TOUR_SIT_ANIM_KEY);
      state.sitAnimEnabled = rawSit === null ? true : rawSit !== '0';
      state.hub3dPrefRaw = store.getItem(HUB3D_ENABLED_KEY);
      state.hub3dUserEnabled = state.hub3dPrefRaw !== '0';
    } catch {
      state.directToShelf = false;
      state.sitAnimEnabled = true;
      state.hub3dPrefRaw = null;
      state.hub3dUserEnabled = true;
    }
  }

  function updateRoomTourSettingsUi() {
    const directBtn = document.getElementById('btn-toggle-direct-shelf');
    const directState = document.getElementById('btn-direct-shelf-state');
    if (directBtn) directBtn.setAttribute('aria-pressed', state.directToShelf ? 'true' : 'false');
    if (directState) directState.textContent = state.directToShelf ? 'An' : 'Aus';

    const sitBtn = document.getElementById('btn-toggle-sit-anim');
    const sitState = document.getElementById('btn-sit-anim-state');
    if (sitBtn) sitBtn.setAttribute('aria-pressed', state.sitAnimEnabled ? 'true' : 'false');
    if (sitState) sitState.textContent = state.sitAnimEnabled ? 'An' : 'Aus';

    const hub3dBtn = document.getElementById('btn-toggle-hub3d');
    const hub3dState = document.getElementById('btn-hub3d-state');
    const active3d = Boolean(state.hub3dActive);
    if (hub3dBtn) {
      hub3dBtn.classList.toggle('is-active', active3d);
      hub3dBtn.setAttribute('aria-pressed', active3d ? 'true' : 'false');
    }
    if (hub3dState) hub3dState.textContent = active3d ? 'An' : 'Aus';
  }

  function readFreeplayAll() {
    if (!isQaAllowed()) return false;
    try {
      return getAppStorage().getItem(FREEPLAY_ALL_KEY) === '1';
    } catch {
      return false;
    }
  }

  function updateFreeplayUi() {
    const btn = document.getElementById('btn-toggle-freeplay');
    const icon = document.getElementById('btn-freeplay-icon');
    const stateLbl = document.getElementById('btn-freeplay-state');
    if (btn) btn.classList.toggle('hidden', !isQaAllowed());
    if (icon) icon.textContent = state.freeplayAll ? '🔓' : '🔒';
    if (stateLbl) stateLbl.textContent = state.freeplayAll ? 'An' : 'Aus';
    if (btn) {
      btn.classList.toggle('is-active', state.freeplayAll);
      btn.setAttribute('aria-pressed', state.freeplayAll ? 'true' : 'false');
    }
  }

  function refreshAutoBackupUi() {
    const section = document.getElementById('backup-auto-section');
    if (!section) return;
    let code = '';
    try {
      code = getAppStorage().getItem(PRE_V3_AUTO_BACKUP_KEY) || '';
    } catch {
      code = '';
    }
    section.classList.toggle('hidden', !code);
  }

  function openBackupModal({ useTransition = true } = {}) {
    const modal = document.getElementById('backup-modal');
    const exportTa = document.getElementById('backup-export-text');
    const importTa = document.getElementById('backup-import-text');
    if (!modal) return;
    let storageObj = {};
    try {
      storageObj = getAppStorage().snapshot();
    } catch {
      storageObj = {};
    }
    if (exportTa) exportTa.value = encodeProgressBackup(storageObj);
    if (importTa) importTa.value = '';
    refreshAutoBackupUi();

    const wasOpen = state.backupModalOpen;
    state.backupModalOpen = true;
    modal.classList.remove('hidden');

    const overlayOpts = {
      element: modal,
      autoFocus: true,
      onClose: () => {
        state.backupModalOpen = false;
        modal.classList.add('hidden');
        wakeSearchHud();
      }
    };

    if (useTransition && overlays.isOpen('settings-popover')) {
      overlays.transitionOverlay('settings-popover', 'backup-modal', overlayOpts);
    } else {
      setSettingsOpen(false, { fromHistory: true });
      if (!wasOpen) {
        overlays.openOverlay('backup-modal', overlayOpts);
      }
    }
    wakeSearchHud();
  }

  function closeBackupModal({ fromHistory = false } = {}) {
    const modal = document.getElementById('backup-modal');
    if (!modal || !state.backupModalOpen) {
      modal?.classList.add('hidden');
      return;
    }
    state.backupModalOpen = false;
    modal.classList.add('hidden');
    if (overlays.isOpen('backup-modal')) {
      overlays.closeOverlay('backup-modal', { fromHistory, invokeOnClose: false });
    }
    wakeSearchHud();
  }

  function importBackupCode(rawCode) {
    const res = decodeProgressBackup(rawCode || '');
    if (!res.ok) {
      showToast(res.error, 'error');
      return false;
    }
    try {
      applyProgressBackupToStorage(getAppStorage(), res.entries, {
        replaceExisting: replaceBackupOnImport
      });
    } catch {
      showToast('Speichern fehlgeschlagen (Speicher voll/gesperrt).', 'error');
      return false;
    }
    onAfterBackupImport?.(res);
    closeBackupModal();
    showToast(`Spielstand geladen (${res.stats.totalFound} Funde wiederhergestellt)!`, 'success');
    return true;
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
        const unlock = item.bookId ? state.bookUnlockMap?.[item.bookId] : null;
        if (unlock && unlock.unlocked === false) {
          showToast(
            unlock.requiresBoss
              ? `🔒 Besiege erst den geheimen Endboss in „${unlock.requiresBookTitle}“, um dieses Buch freizuschalten.`
              : `🔒 Erst „${unlock.requiresBookTitle || 'den Vorgänger'}“ zu 100 % abschließen, um dieses Buch freizuschalten.`,
            'info'
          );
          return;
        }
        enterSearchFullscreen();
        if (item.bookId && item.bookId !== state.bookId) {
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

  function closeResetModal({ fromHistory = false } = {}) {
    const modal = document.getElementById('scene-reset-modal');
    modal?.classList.add('hidden');
    if (!state.resetModalOpen) return;
    state.resetModalOpen = false;
    if (overlays.isOpen('reset-modal')) {
      overlays.closeOverlay('reset-modal', { fromHistory, invokeOnClose: false });
    }
    wakeSearchHud();
  }

  function renderResetModal(changedScenes) {
    const modal = document.getElementById('scene-reset-modal');
    const list = document.getElementById('reset-scene-list');
    if (!modal || !list) return;

    state.pendingChangedScenes = changedScenes;
    if (!changedScenes || changedScenes.length === 0) {
      list.innerHTML = '';
      closeResetModal();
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
    const wasOpen = state.resetModalOpen;
    state.resetModalOpen = true;
    modal.classList.remove('hidden');
    if (!wasOpen) {
      overlays.openOverlay('reset-modal', {
        element: modal,
        autoFocus: true,
        onClose: () => {
          state.resetModalOpen = false;
          modal.classList.add('hidden');
          wakeSearchHud();
        }
      });
    }
    wakeSearchHud();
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

  function bindSettingsEvents({
    actions = null,
    onReplayIntro,
    onToggleHub3d,
    onOpenLoot,
    onResetProgress
  } = {}) {
    document.getElementById('btn-settings-menu')?.addEventListener('click', (e) => {
      e.stopPropagation();
      setSettingsOpen(!state.settingsOpen);
    });
    document.getElementById('btn-close-settings')?.addEventListener('click', () => setSettingsOpen(false));
    document.addEventListener('click', (e) => {
      if (!state.settingsOpen) return;
      const wrap = e.target.closest?.('.settings-menu-wrap');
      if (!wrap) setSettingsOpen(false);
    });

    document.getElementById('btn-sound')?.addEventListener('click', () => {
      if (actions?.toggleSound) {
        actions.toggleSound();
        return;
      }
      state.soundEnabled = !state.soundEnabled;
      updateSoundUi();
      showToast(state.soundEnabled ? 'Sound & Haptik aktiviert.' : 'Sound & Haptik stumm.');
    });

    document.getElementById('btn-toggle-hub3d')?.addEventListener('click', () => {
      if (actions?.toggleHub3dFrom2d) actions.toggleHub3dFrom2d();
      else onToggleHub3d?.();
    });

    document.getElementById('btn-replay-intro')?.addEventListener('click', () => {
      if (actions?.playStoryIntro) actions.playStoryIntro({ fromSettings: true });
      else onReplayIntro?.();
    });

    document.getElementById('btn-toggle-direct-shelf')?.addEventListener('click', () => {
      if (actions?.toggleDirectShelf) {
        actions.toggleDirectShelf();
        return;
      }
      state.directToShelf = !state.directToShelf;
      try {
        getAppStorage().setItem(ROOM_TOUR_DIRECT_SHELF_KEY, state.directToShelf ? '1' : '0');
      } catch {
        // Storage optional
      }
      updateRoomTourSettingsUi();
      showToast(
        state.directToShelf
          ? '🚪 Beim Start geht es direkt ins Wohnzimmer.'
          : '🚪 Beim Start erscheint wieder die Wohnungstür.',
        'info'
      );
    });

    document.getElementById('btn-toggle-sit-anim')?.addEventListener('click', () => {
      if (actions?.toggleSitAnim) {
        actions.toggleSitAnim();
        return;
      }
      state.sitAnimEnabled = !state.sitAnimEnabled;
      try {
        getAppStorage().setItem(ROOM_TOUR_SIT_ANIM_KEY, state.sitAnimEnabled ? '1' : '0');
      } catch {
        // Storage optional
      }
      updateRoomTourSettingsUi();
      showToast(
        state.sitAnimEnabled
          ? '🛋️ Kamerafahrt zwischen Regal & Sessel aktiviert.'
          : '🛋️ Bücher öffnen & schließen sich jetzt direkt ohne Kamerafahrt.',
        'info'
      );
    });

    document.getElementById('btn-toggle-freeplay')?.addEventListener('click', () => {
      if (actions?.toggleFreeplay) {
        actions.toggleFreeplay();
        return;
      }
      if (!isQaAllowed()) return;
      state.freeplayAll = !state.freeplayAll;
      try {
        getAppStorage().setItem(FREEPLAY_ALL_KEY, state.freeplayAll ? '1' : '0');
      } catch {
        // Storage optional
      }
      updateFreeplayUi();
      onFreeplayToggled?.();
      showToast(
        state.freeplayAll
          ? '🔓 Freispiel-Modus aktiv – alle Bücher freigeschaltet!'
          : '🔒 Freispiel-Modus aus – Bücher folgen wieder der Reihe nach.',
        state.freeplayAll ? 'success' : 'info'
      );
    });

    document.getElementById('btn-loot-inventory')?.addEventListener('click', () => onOpenLoot?.());

    document.getElementById('btn-backup-open')?.addEventListener('click', () => {
      if (actions?.openBackup) actions.openBackup({ useTransition: true });
      else openBackupModal();
    });
    document.getElementById('btn-close-backup-modal')?.addEventListener('click', () => closeBackupModal());
    document.getElementById('backup-modal')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeBackupModal();
    });
    document.getElementById('btn-backup-copy')?.addEventListener('click', async () => {
      const ta = document.getElementById('backup-export-text');
      if (!ta) return;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(ta.value);
        } else {
          ta.select();
          document.execCommand('copy');
        }
        showToast('Backup-Code in die Zwischenablage kopiert!', 'success');
      } catch {
        ta.select();
        showToast('Bitte den markierten Code manuell kopieren.', 'info');
      }
    });
    document.getElementById('btn-backup-import')?.addEventListener('click', () => {
      const ta = document.getElementById('backup-import-text');
      importBackupCode(ta?.value || '');
    });
    document.getElementById('btn-backup-restore-auto')?.addEventListener('click', () => {
      let code = '';
      try {
        code = getAppStorage().getItem(PRE_V3_AUTO_BACKUP_KEY) || '';
      } catch {
        code = '';
      }
      if (!code) {
        showToast('Keine automatische Sicherung gefunden.', 'error');
        return;
      }
      importBackupCode(code);
    });
    document.getElementById('btn-backup-copy-auto')?.addEventListener('click', async () => {
      let code = '';
      try {
        code = getAppStorage().getItem(PRE_V3_AUTO_BACKUP_KEY) || '';
      } catch {
        code = '';
      }
      if (!code) {
        showToast('Keine automatische Sicherung gefunden.', 'error');
        return;
      }
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(code);
          showToast('Automatische Sicherung in die Zwischenablage kopiert!', 'success');
          return;
        }
      } catch {
        // Fallback below
      }
      const importTa = document.getElementById('backup-import-text');
      if (importTa) {
        importTa.value = code;
        importTa.select();
      }
      showToast('Code unten eingefügt – bitte manuell kopieren.', 'info');
    });

    document.getElementById('btn-reset-progress')?.addEventListener('click', () => {
      if (actions?.resetProgress) actions.resetProgress({ fromOverlayId: 'settings-popover' });
      else onResetProgress?.();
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
  }

  return {
    setSettingsOpen,
    updateSoundUi,
    readRoomTourSettings,
    updateRoomTourSettingsUi,
    readFreeplayAll,
    updateFreeplayUi,
    openBackupModal,
    closeBackupModal,
    importBackupCode,
    renderWhatsNewPanel,
    renderResetModal,
    closeResetModal,
    checkAndPromptChangedScenes,
    processStartupSnapshot,
    bindSettingsEvents
  };
}
