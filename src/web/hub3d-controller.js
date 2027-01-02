/**
 * Orchestrierung des begehbaren Three.js-3D-Wohnzimmer-Hubs.
 * WICHTIG: Lädt `./apartment-3d.js` strikt dynamisch, damit 2D-Fallbacks
 * niemals Three.js parsen oder herunterladen.
 */
import { getAppStorage, getAppSessionStorage } from './storage.js';
import { LAST_BOOK_KEY } from './progression.js';
import { BOSS_BEST_TIME_PREFIX, getBossStorageKey } from './boss-logic.js';
import { unlockStoryAudio } from './audio.js';
import {
  ROOM_TOUR_PLAYED_SESSION_KEY,
  HUB3D_ENABLED_KEY,
  ROOM_DOOR_CROSSFADE_MS,
  HUB3D_REQUIRED_OFFLINE_ASSETS,
  detectWebGlSupport,
  parseHub3dQueryOverride,
  resolveHub3dMode,
  shouldShowDoorStartscreen,
  shouldPlaySitAnimation,
  isHub3dCachedOffline
} from './room-tour.js';
import { withAssetVersion } from './updates.js';

export function createHub3dController({
  state,
  fullscreen,
  getOverlays,
  getConfirmModal,
  getSettingsBackup,
  getOptionsActions,
  getShelfBooksList,
  recomputeBookUnlocks,
  collectProgressByBook,
  collectBossVictoryByBook,
  computeBookStoredProgress,
  isQaAllowed,
  setSettingsOpen,
  loadBook,
  openBookReader,
  openBossCertificateOverlay,
  requestAppFullscreen,
  renderOverview,
  syncBookshelfCoverLayout,
  skipBookshelfBoot,
  showToast,
  vibrateFeedback,
  onToggleSound
} = {}) {
  let handle = null;
  let pausedForSearch = false;

  function warmHub3dOfflineCache() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const versions = (typeof window !== 'undefined' && window.__WIMMEL_MEDIA_VERSIONS__) || state.mediaVersions || {};
    const assets = [...HUB3D_REQUIRED_OFFLINE_ASSETS, './assets/room-hub/trophies-s1.glb']
      .map((rel) => (versions[rel] ? withAssetVersion(rel, versions[rel]) : rel));
    if (versions['./assets/room-hub/trophies-s2.glb']) {
      assets.push(withAssetVersion('./assets/room-hub/trophies-s2.glb', versions['./assets/room-hub/trophies-s2.glb']));
    }
    navigator.serviceWorker.ready
      .then((reg) => {
        reg?.active?.postMessage?.({ type: 'CACHE_HUB3D_RUNTIME', assets });
      })
      .catch(() => {});
  }

  function clearBootClasses() {
    document.documentElement.classList.remove('room-door-boot', 'hub3d-direct-boot');
  }

  function markTourPlayedThisSession() {
    try {
      getAppSessionStorage().setItem(ROOM_TOUR_PLAYED_SESSION_KEY, '1');
    } catch {
      // sessionStorage optional
    }
  }

  function hasPlayedTourThisSession() {
    try {
      return getAppSessionStorage().getItem(ROOM_TOUR_PLAYED_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  }

  function hasDeepLink() {
    try {
      const params = new URLSearchParams(window.location.search);
      return Boolean(params.get('book') || params.get('scene') || params.get('qa') === '1');
    } catch {
      return false;
    }
  }

  function buildSnapshot() {
    const shelfBooks = getShelfBooksList();
    recomputeBookUnlocks({ persistNewlyEarned: false });
    const progressByBook = collectProgressByBook();
    const bossVictoryByBook = collectBossVictoryByBook();
    const bossBestTimeByBook = {};
    for (const b of shelfBooks) {
      if (!b?.id) continue;
      try {
        bossBestTimeByBook[b.id] = Number(getAppStorage().getItem(getBossStorageKey(BOSS_BEST_TIME_PREFIX, b.id)) || 0);
      } catch {
        bossBestTimeByBook[b.id] = 0;
      }
    }
    const tutorialMeta = shelfBooks.find((b) => b.id === 'herr-niemand-tutorial');
    const tutorialProg = tutorialMeta ? computeBookStoredProgress(tutorialMeta) : null;
    const starterBookId = tutorialMeta
      && state.bookUnlockMap['herr-niemand-tutorial']?.unlocked !== false
      && state.bookUnlockMap['herr-niemand']?.unlocked === false
      && (tutorialProg?.found || 0) === 0
      ? 'herr-niemand-tutorial'
      : '';
    return {
      books: shelfBooks,
      activeBookId: state.bookId,
      starterBookId,
      freshUnlockBookId: state.freshUnlockBookId,
      unlockMap: state.bookUnlockMap,
      progressByBook,
      bossVictoryByBook,
      bossBestTimeByBook,
      lootInventory: state.lootInventory,
      whatsNewItems: state.whatsNewItems,
      badgesByScene: state.badgesByScene,
      soundEnabled: state.soundEnabled,
      getBookProgress: (b) => computeBookStoredProgress(b),
      optionsState: {
        soundEnabled: state.soundEnabled,
        fullscreenSupported: fullscreen.isFullscreenSupported(),
        fullscreenActive: fullscreen.isFullscreenActive(),
        directToShelf: state.directToShelf,
        sitAnimEnabled: state.sitAnimEnabled,
        notifyEnabled: state.pwaUpdater?.isNotifyOptedIn?.() || false,
        hasUpdates: Boolean(state.pwaUpdater),
        isDevAllowed: isQaAllowed(),
        freeplayAll: state.freeplayAll,
        qaUnlocked: state.qaUnlocked,
        qaEnabled: state.qaEnabled,
        versionLabel: document.getElementById('app-version-label')?.textContent?.trim() || ''
      }
    };
  }

  function syncBodyClasses() {
    const active = Boolean(handle) && !pausedForSearch;
    document.body.classList.toggle('in-hub3d-mode', active);
    const readerOpen = Boolean(state.bookReaderOpen || state.bookReaderClosing);
    document.body.classList.toggle('hub3d-reader-open', active && readerOpen);
    const readerEl = document.getElementById('book-reader-stage');
    readerEl?.classList.toggle('is-hub3d-backdrop', active && readerOpen);
  }

  function syncState() {
    if (!handle) return;
    handle.syncState(buildSnapshot());
  }

  function pauseForSearch() {
    if (!handle) return;
    pausedForSearch = true;
    handle.pause?.();
    document.getElementById('hub3d-stage')?.classList.add('hidden');
    syncBodyClasses();
  }

  function resumeFromSearch({ keepBookOpen = false } = {}) {
    if (!handle) return;
    pausedForSearch = false;
    document.getElementById('hub3d-stage')?.classList.remove('hidden');
    handle.resume?.();
    syncState();
    if (keepBookOpen && state.bookReaderOpen) {
      handle.goToStation('chair', { immediate: true });
    } else {
      handle.goToStation('shelf', { immediate: true });
      if (state.freshUnlockBookId) {
        handle.triggerBookUnlockFx?.(state.freshUnlockBookId);
      }
    }
    syncBodyClasses();
  }

  function setUserPreference(enabled) {
    state.hub3dPrefRaw = enabled ? '1' : '0';
    state.hub3dUserEnabled = Boolean(enabled);
    try {
      getAppStorage().setItem(HUB3D_ENABLED_KEY, state.hub3dPrefRaw);
    } catch {
      // Storage optional
    }
  }

  async function evaluateStartupMode({ isStudio = false } = {}) {
    let prefRaw = null;
    try {
      prefRaw = getAppStorage().getItem(HUB3D_ENABLED_KEY);
    } catch {
      prefRaw = null;
    }
    state.hub3dPrefRaw = prefRaw;
    state.hub3dUserEnabled = prefRaw !== '0';
    const queryMode = parseHub3dQueryOverride(typeof window !== 'undefined' ? window.location.search : '');
    const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    const webgl = detectWebGlSupport();
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    let glbCachedOffline = false;
    if (isOffline && webgl && !window.__OFFLINE_BUNDLE__ && queryMode !== '0' && prefRaw !== '0') {
      glbCachedOffline = await isHub3dCachedOffline({ mediaVersions: state.mediaVersions });
    }
    return resolveHub3dMode({
      webgl,
      prefRaw,
      reducedMotion,
      offlineBundle: Boolean(window.__OFFLINE_BUNDLE__),
      studioMode: isStudio,
      queryMode,
      isOffline,
      glbCachedOffline
    });
  }

  function setDirectSplashProgress(percent, label = '') {
    const loadingEl = document.getElementById('hub3d-loading');
    if (!loadingEl) return;
    const pct = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    loadingEl.classList.remove('hidden', 'is-fading-out', 'is-error');
    const fillEl = document.getElementById('hub3d-loading-fill');
    if (fillEl) fillEl.style.width = `${pct}%`;
    document.getElementById('hub3d-loading-track')?.setAttribute('aria-valuenow', String(pct));
    const pctEl = document.getElementById('hub3d-loading-pct');
    if (pctEl) pctEl.textContent = `${pct} %`;
    const labelEl = document.getElementById('hub3d-loading-label');
    if (label && labelEl) labelEl.textContent = label;
  }

  function resetLoadingSplash() {
    const loadingEl = document.getElementById('hub3d-loading');
    if (!loadingEl) return;
    loadingEl.classList.add('hidden');
    loadingEl.classList.remove('is-fading-out', 'is-error');
    const fillEl = document.getElementById('hub3d-loading-fill');
    if (fillEl) fillEl.style.width = '0%';
    document.getElementById('hub3d-loading-track')?.setAttribute('aria-valuenow', '0');
    const pctEl = document.getElementById('hub3d-loading-pct');
    if (pctEl) pctEl.textContent = '0 %';
    const labelEl = document.getElementById('hub3d-loading-label');
    if (labelEl) labelEl.textContent = '3D-Wohnzimmer wird geladen …';
  }

  function close() {
    const stageEl = document.getElementById('hub3d-stage');
    state.hub3dOpenSeq += 1;
    pausedForSearch = false;
    state.hub3dActive = false;
    state.hub3dOpening = false;
    state.hub3dReady = false;
    if (handle) {
      handle.dispose();
      handle = null;
    }
    if (typeof window !== 'undefined' && window.__HUB3D__) {
      delete window.__HUB3D__;
    }
    resetLoadingSplash();
    stageEl?.classList.add('hidden');
    syncBodyClasses();
    getSettingsBackup?.()?.updateRoomTourSettingsUi?.();
  }

  function fallbackTo2dShelf({ toastMessage = '' } = {}) {
    state.hub3dOpening = false;
    state.hub3dReady = false;
    state.hub3dRuntimeFallback = true;
    close();
    state.roomDoor?.hideImmediate?.();
    state.roomTourWaitingForDoor = false;
    clearBootClasses();
    renderOverview();
    syncBookshelfCoverLayout();
    skipBookshelfBoot();
    if (toastMessage) {
      showToast(toastMessage, 'info');
    }
  }

  function switchOffTo2d() {
    setUserPreference(false);
    close();
    state.roomDoor?.hideImmediate?.();
    state.roomTourWaitingForDoor = false;
    clearBootClasses();
    getSettingsBackup?.()?.updateRoomTourSettingsUi?.();
    renderOverview();
    syncBookshelfCoverLayout();
    skipBookshelfBoot();
    showToast('📚 2D-Bücherregal aktiv – jederzeit unter ⚙️ wieder auf 3D umschaltbar.', 'info');
  }

  async function open({ startMode = 'hub', behindPoster = false } = {}) {
    if (handle || state.hub3dOpening) return;
    const stageEl = document.getElementById('hub3d-stage');
    if (!stageEl) return;
    setSettingsOpen(false);
    const mySeq = ++state.hub3dOpenSeq;
    state.hub3dOpening = true;
    state.hub3dReady = false;
    state.hub3dRuntimeFallback = false;
    if (!detectWebGlSupport()) {
      fallbackTo2dShelf({ toastMessage: 'WebGL wird auf diesem Gerät nicht unterstützt – klassisches 2D-Regal aktiv.' });
      return;
    }
    if (behindPoster) {
      state.roomDoor?.setProgress?.(3, '3D-Engine wird gestartet …');
    } else {
      stageEl.classList.remove('hidden');
      setDirectSplashProgress(3, '3D-Engine wird gestartet …');
    }
    try {
      const mod = await import('./apartment-3d.js');
      if (mySeq !== state.hub3dOpenSeq || state.currentView !== 'overview' || !state.hub3dOpening) {
        if (mySeq === state.hub3dOpenSeq) state.hub3dOpening = false;
        stageEl.classList.add('hidden');
        return;
      }
      pausedForSearch = false;
      handle = mod.createApartmentHub3D({
        stageEl,
        overlays: getOverlays?.(),
        startMode,
        behindPoster,
        getSnapshot: buildSnapshot,
        isExternalOverlayOpen: () => Boolean(
          state.currentView === 'search' ||
          state.bookReaderOpen ||
          state.bookReaderClosing ||
          state.introComicHandle ||
          state.worldIntroHandle ||
          state.bossIntroHandle ||
          state.bossVictoryHandle ||
          state.backupModalOpen ||
          state.lootModalOpen ||
          state.resetModalOpen ||
          state.bookUnlockModalOpen ||
          state.qaPinModalOpen ||
          state.qaReportModalOpen ||
          state.settingsOpen ||
          getConfirmModal?.()?.isOpen?.()
        ),
        onDoorEnter: () => {
          unlockStoryAudio();
          requestAppFullscreen();
          markTourPlayedThisSession();
        },
        onDoorDirect: () => {
          unlockStoryAudio();
          requestAppFullscreen();
          markTourPlayedThisSession();
        },
        onOpenBook: async (b) => {
          if (!b || state.bookReaderClosing) return;
          const openSeq = ++state.bookOpenSeq;
          if (state.freshUnlockBookId && b.id === state.freshUnlockBookId) {
            state.freshUnlockBookId = '';
          }
          const loadPromise = b.id !== state.bookId
            ? (() => {
                try {
                  getAppStorage().setItem(LAST_BOOK_KEY, b.id);
                } catch {
                  // Storage optional
                }
                return loadBook(b.id);
              })()
            : Promise.resolve(true);
          const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
          const immediate = !shouldPlaySitAnimation({
            sitEnabled: state.sitAnimEnabled,
            reducedMotion,
            offlineBundle: Boolean(window.__OFFLINE_BUNDLE__),
            fromHistory: false
          });
          let bookReady = false;
          let arrived = false;
          const maybeOpen = () => {
            if (
              bookReady &&
              arrived &&
              openSeq === state.bookOpenSeq &&
              state.currentView === 'overview' &&
              !state.bookReaderClosing &&
              handle &&
              !pausedForSearch &&
              handle.getState?.()?.activeStation === 'chair'
            ) {
              openBookReader({ spreadIdx: 0, fromSitVideo: true });
              syncBodyClasses();
            }
          };
          handle?.goToStation('chair', {
            immediate,
            onArrive: () => {
              arrived = true;
              maybeOpen();
            }
          });
          try {
            const loaded = await loadPromise;
            if (!loaded || openSeq !== state.bookOpenSeq) return;
            bookReady = true;
            maybeOpen();
          } catch (err) {
            if (openSeq !== state.bookOpenSeq) return;
            showToast(`Buch konnte nicht geladen werden: ${err?.message || err}`, 'error');
            handle?.goToStation('shelf', { immediate: true });
          }
        },
        onLockedBookTap: (_b, unlockInfo) => {
          vibrateFeedback([30, 40, 30]);
          const freeplayHint = isQaAllowed() ? ' – oder aktiviere den Freispiel-Modus unter ⚙️.' : '.';
          showToast(
            unlockInfo?.requiresBoss
              ? `🔒 Besiege erst den geheimen Endboss in „${unlockInfo.requiresBookTitle}“${freeplayHint}`
              : `🔒 Erst „${unlockInfo?.requiresBookTitle || 'den Vorgänger'}“ zu 100 % abschließen (${unlockInfo?.requiresFound || 0}/${unlockInfo?.requiresTotal || 0})${freeplayHint}`,
            'info'
          );
        },
        onToggleSound: () => onToggleSound?.(),
        onShowBossCert: (opts) => openBossCertificateOverlay(opts),
        optionsActions: getOptionsActions?.() || {},
        onProgress: ({ percent, label }) => {
          if (behindPoster) {
            state.roomDoor?.setProgress?.(percent, label);
          }
        },
        onReady: () => {
          state.hub3dOpening = false;
          state.hub3dReady = true;
          state.hub3dActive = true;
          state.roomDoor?.setProgress?.(100, 'Wohnzimmer ist bereit!');
          syncState();
          getSettingsBackup?.()?.updateRoomTourSettingsUi?.();
          const pending = state.roomDoor?.getPendingAction?.() || '';
          if (pending === 'enter') {
            state.roomDoor.clearPendingAction();
            handle?.startIntro?.();
            state.roomDoor.crossfadeOut({ durationMs: 320 });
          } else if (pending === 'direct') {
            state.roomDoor.clearPendingAction();
            handle?.enterHubImmediate?.();
            state.roomDoor.crossfadeOut({ durationMs: 320 });
          } else if (behindPoster) {
            state.roomDoor?.crossfadeOut({ durationMs: ROOM_DOOR_CROSSFADE_MS });
          }
          state.roomTourWaitingForDoor = false;
          clearBootClasses();
          warmHub3dOfflineCache();
        },
        onError: () => {
          fallbackTo2dShelf({ toastMessage: '3D-Wohnzimmer konnte nicht geladen werden – klassisches 2D-Regal aktiv.' });
        }
      });
      syncBodyClasses();
      if (!behindPoster) {
        document.documentElement.classList.remove('hub3d-direct-boot');
      }
      if (handle && isQaAllowed()) {
        window.__HUB3D__ = handle;
      }
    } catch {
      fallbackTo2dShelf({ toastMessage: '3D-Wohnzimmer konnte nicht geladen werden – klassisches 2D-Regal aktiv.' });
    }
  }

  async function toggleFrom2dSettings() {
    if (handle) {
      switchOffTo2d();
      return;
    }
    if (!detectWebGlSupport()) {
      showToast('WebGL wird auf diesem Gerät nicht unterstützt – das 2D-Regal bleibt aktiv.', 'info');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const cached = await isHub3dCachedOffline({ mediaVersions: state.mediaVersions });
      if (!cached) {
        showToast('Du bist offline – lade das 3D-Wohnzimmer einmal online, dann klappt es auch offline.', 'info');
        return;
      }
    }
    setUserPreference(true);
    setSettingsOpen(false);
    await open({ startMode: 'hub', behindPoster: false });
  }

  async function startIfEnabled({ isStudio = false, ensureRoomDoor } = {}) {
    const decision = await evaluateStartupMode({ isStudio });
    if (decision.enabled) {
      const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      const showDoor = shouldShowDoorStartscreen({
        directToShelf: state.directToShelf,
        alreadyPlayedThisSession: hasPlayedTourThisSession(),
        reducedMotion,
        offlineBundle: false,
        hasDeepLink: hasDeepLink(),
        hub3dEnabled: true
      });
      if (showDoor) {
        state.roomTourWaitingForDoor = true;
        ensureRoomDoor?.()?.showDoor?.();
      } else {
        state.roomTourWaitingForDoor = false;
      }
      open({ startMode: showDoor ? 'door' : 'hub', behindPoster: showDoor });
      return true;
    }
    state.roomTourWaitingForDoor = false;
    state.roomDoor?.hideImmediate?.();
    clearBootClasses();
    if (decision.reason === 'offline-uncached') {
      window.setTimeout(() => {
        showToast('Offline ohne 3D-Cache – das klassische 2D-Regal ist aktiv.', 'info');
      }, 250);
    }
    return false;
  }

  return {
    getHandle: () => handle,
    isActive: () => Boolean(handle),
    isPausedForSearch: () => pausedForSearch,
    buildSnapshot,
    syncBodyClasses,
    syncState,
    pauseForSearch,
    resumeFromSearch,
    setUserPreference,
    evaluateStartupMode,
    clearBootClasses,
    markTourPlayedThisSession,
    fallbackTo2dShelf,
    switchOffTo2d,
    toggleFrom2dSettings,
    setDirectSplashProgress,
    resetLoadingSplash,
    open,
    close,
    startIfEnabled,
    onSoundVisualChange: (enabled) => handle?.setSoundVisualState?.(enabled),
    goToStation: (stationId, opts) => handle?.goToStation?.(stationId, opts),
    triggerBookUnlockFx: (bookId) => handle?.triggerBookUnlockFx?.(bookId),
    closeCollectiblesArchive: (opts) => handle?.closeCollectiblesArchive?.(opts),
    closeTrophyInspector: (opts) => handle?.closeTrophyInspector?.(opts)
  };
}
