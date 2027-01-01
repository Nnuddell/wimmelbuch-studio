import { SceneViewer } from './viewer.js';
import { createNavStackController } from './nav-history.js';
import { showIntroComic, createTwoTapSkipGuard } from './intro-comic.js';
import {
  SEEN_INTROS_STORAGE_KEY,
  hasSeenWorldIntro,
  markWorldIntroSeen,
  showWorldIntroBriefing
} from './story-intro.js';
import {
  unlockStoryAudio,
  setSoundEnabled,
  playChime as playHubChime,
  playCelebrationFanfare as playHubFanfare,
  vibrateFeedback as vibrateHub
} from './audio.js';
import { createFullscreenController } from './fullscreen.js';
import { createOverlayManager } from './overlay-manager.js';
import { createConfirmModalController } from './confirm-modal.js';
import { initPwaUpdater, createSettingsBackupController, runStartupAutoUpdate } from './settings-backup-ui.js';
import { createBossController } from './boss-controller.js';
import { escapeHtml, stripLeadingStars, sanitizeHexColor } from './utils/html.js';
import { getAppStorage, getAppSessionStorage } from './storage.js';
import { createTutorialCoach } from './tutorial-coach.js';
import {
  computeBookshelfCoverLayout,
  createBookshelfBootController,
  renderBookshelfCabinet
} from './bookshelf-ui.js';
import {
  isDarkPaperColor,
  isSinglePageReaderViewport,
  buildBookPages,
  mapBookPageIndexOnModeChange,
  clampSpreadIndex,
  renderBookReaderContent,
  triggerBookPageTurnFx
} from './book-reader-ui.js';
import {
  ROOM_TOUR_PLAYED_SESSION_KEY,
  HUB3D_ENABLED_KEY,
  ROOM_DOOR_CROSSFADE_MS,
  detectWebGlSupport,
  parseHub3dQueryOverride,
  resolveHub3dMode,
  shouldShowDoorStartscreen,
  isHub3dCachedOffline,
  createRoomDoorController
} from './room-tour.js';
let qaMod = null;
let hub3dHandle = null;
let hub3dPausedForSearch = false;

function buildHub3dSnapshot() {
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

function syncHub3dBodyClasses() {
  const active = Boolean(hub3dHandle) && !hub3dPausedForSearch;
  document.body.classList.toggle('in-hub3d-mode', active);
  const readerOpen = Boolean(state.bookReaderOpen || state.bookReaderClosing);
  document.body.classList.toggle('hub3d-reader-open', active && readerOpen);
  const readerEl = document.getElementById('book-reader-stage');
  readerEl?.classList.toggle('is-hub3d-backdrop', active && readerOpen);
}

function syncHub3dState() {
  if (!hub3dHandle) return;
  hub3dHandle.syncState(buildHub3dSnapshot());
}

function pauseHub3dForSearch() {
  if (!hub3dHandle) return;
  hub3dPausedForSearch = true;
  hub3dHandle.pause?.();
  document.getElementById('hub3d-stage')?.classList.add('hidden');
  syncHub3dBodyClasses();
}

function resumeHub3dFromSearch({ keepBookOpen = false } = {}) {
  if (!hub3dHandle) return;
  hub3dPausedForSearch = false;
  document.getElementById('hub3d-stage')?.classList.remove('hidden');
  hub3dHandle.resume?.();
  syncHub3dState();
  if (keepBookOpen && state.bookReaderOpen) {
    hub3dHandle.goToStation('chair', { immediate: true });
  } else {
    hub3dHandle.goToStation('shelf', { immediate: true });
    if (state.freshUnlockBookId) {
      hub3dHandle.triggerBookUnlockFx?.(state.freshUnlockBookId);
    }
  }
  syncHub3dBodyClasses();
}

async function openBossCertificateOverlay({ replaceNav = false } = {}) {
  const bossBook = (state.books || []).find((b) => b.hasBoss) || (state.bossScene ? { id: state.bookId } : null);
  if (!bossBook) return;
  if (bossBook.id !== state.bookId) {
    const loaded = await loadBook(bossBook.id);
    if (!loaded) return;
  }
  const mod = await loadBossModule();
  const bestMs = Number(readBossStorage(BOSS_BEST_TIME_PREFIX) || 0);
  const { total } = computeMainProgress(state.config?.scenes, state.foundByScene);
  const certOverlayOpts = {
    allowEscape: true,
    onClose: ({ transitioningTo = null } = {}) => {
      if (state.bossVictoryHandle) {
        const h = state.bossVictoryHandle;
        state.bossVictoryHandle = null;
        h.close();
      }
      if (transitioningTo) return;
      if (state.currentView === 'search') {
        state.nav?.popToOverviewFromUi?.();
        switchView('overview', { fromHistory: true, keepBookOpen: false });
      }
    }
  };
  if (replaceNav) {
    overlays?.closeOverlay?.('boss-victory', { fromHistory: true, invokeOnClose: false });
    overlays?.openOverlay?.('boss-victory', { ...certOverlayOpts, replaceNav: true });
  } else {
    overlays?.openOverlay?.('boss-victory', certOverlayOpts);
  }
  state.bossVictoryHandle = mod.showBossVictoryOverlay({
    elapsedMs: bestMs || 0,
    bestMs: bestMs || 0,
    isNewRecord: false,
    totalMainTargets: total || 106,
    soundEnabled: state.soundEnabled,
    onReplayFight: () => {
      state.bossVictoryHandle = null;
      overlays?.closeOverlay?.('boss-victory', { fromHistory: true, invokeOnClose: false });
      enterSearchFullscreen();
      startBossBattle({ replaceNav: true });
    },
    onReplayIntro: () => {
      state.bossVictoryHandle = null;
      triggerBossIntro({ replaceNav: true });
    },
    onBackOverview: () => {
      state.bossVictoryHandle = null;
      overlays?.closeOverlay?.('boss-victory', { fromHistory: true, invokeOnClose: false });
      state.nav?.popToOverviewFromUi?.();
      switchView('overview', { fromHistory: true, keepBookOpen: false });
    }
  });
}

function setHub3dUserPreference(enabled) {
  state.hub3dPrefRaw = enabled ? '1' : '0';
  state.hub3dUserEnabled = Boolean(enabled);
  try {
    getAppStorage().setItem(HUB3D_ENABLED_KEY, state.hub3dPrefRaw);
  } catch {
    // Storage optional
  }
}

async function evaluateHub3dStartupMode({ isStudio = false } = {}) {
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

function clearHub3dBootClasses() {
  document.documentElement.classList.remove('room-door-boot', 'hub3d-direct-boot');
}

function fallbackTo2dShelf({ toastMessage = '' } = {}) {
  state.hub3dOpening = false;
  state.hub3dReady = false;
  state.hub3dRuntimeFallback = true;
  closeApartmentHub3D();
  state.roomDoor?.hideImmediate?.();
  state.roomTourWaitingForDoor = false;
  clearHub3dBootClasses();
  renderOverview();
  syncBookshelfCoverLayout();
  skipBookshelfBoot();
  if (toastMessage) {
    showToast(toastMessage, 'info');
  }
}

async function handleDevVersionTap() {
  if (!isQaAllowed() || state.qaUnlocked) return;
  const now = Date.now();
  if (now - state.qaLastTapAt > 3000) state.qaTapCount = 0;
  state.qaLastTapAt = now;
  state.qaTapCount += 1;
  if (state.qaTapCount >= 5) {
    state.qaTapCount = 0;
    const mod = await ensureQaModule();
    if (!mod) return;
    state.qaUnlocked = true;
    state.qaEnabled = true;
    try {
      getAppStorage().setItem(mod.QA_UNLOCKED_KEY, '1');
      getAppStorage().setItem(mod.QA_ENABLED_KEY, '1');
    } catch {
      // Storage optional
    }
    syncQaUi();
    renderOverview();
    syncHub3dState();
    showToast('🛠️ Entwickler-Prüf-Modus freigeschaltet!', 'success');
  }
}

function switchHub3dOffTo2d() {
  setHub3dUserPreference(false);
  closeApartmentHub3D();
  state.roomDoor?.hideImmediate?.();
  state.roomTourWaitingForDoor = false;
  clearHub3dBootClasses();
  settingsBackup?.updateRoomTourSettingsUi?.();
  renderOverview();
  syncBookshelfCoverLayout();
  skipBookshelfBoot();
  showToast('📚 2D-Bücherregal aktiv – jederzeit unter ⚙️ wieder auf 3D umschaltbar.', 'info');
}

async function toggleHub3dFrom2dSettings() {
  if (hub3dHandle) {
    switchHub3dOffTo2d();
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
  setHub3dUserPreference(true);
  setSettingsOpen(false);
  await openApartmentHub3D({ startMode: 'hub', behindPoster: false });
}

function setHub3dDirectSplashProgress(percent, label = '') {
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

function resetHub3dLoadingSplash() {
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

async function openApartmentHub3D({ startMode = 'hub', behindPoster = false } = {}) {
  if (hub3dHandle || state.hub3dOpening) return;
  const stageEl = document.getElementById('hub3d-stage');
  if (!stageEl) return;
  setSettingsOpen(false);
  const mySeq = ++state.hub3dOpenSeq;
  state.hub3dOpening = true;
  state.hub3dReady = false;
  state.hub3dRuntimeFallback = false;
  if (behindPoster) {
    state.roomDoor?.setProgress?.(3, '3D-Engine wird gestartet …');
  } else {
    stageEl.classList.remove('hidden');
    setHub3dDirectSplashProgress(3, '3D-Engine wird gestartet …');
  }
  try {
    const mod = await import('./apartment-3d.js');
    if (mySeq !== state.hub3dOpenSeq || state.currentView !== 'overview' || !state.hub3dOpening) {
      if (mySeq === state.hub3dOpenSeq) state.hub3dOpening = false;
      stageEl.classList.add('hidden');
      return;
    }
    if (!mod.isWebGlAvailable()) {
      fallbackTo2dShelf({ toastMessage: 'WebGL wird auf diesem Gerät nicht unterstützt – klassisches 2D-Regal aktiv.' });
      return;
    }
    hub3dPausedForSearch = false;
    hub3dHandle = mod.createApartmentHub3D({
      stageEl,
      overlays,
      startMode,
      behindPoster,
      getSnapshot: buildHub3dSnapshot,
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
        confirmModal?.isOpen?.()
      ),
      onDoorEnter: () => {
        unlockStoryAudio();
        requestAppFullscreen();
        markRoomTourPlayedThisSession();
      },
      onDoorDirect: () => {
        unlockStoryAudio();
        requestAppFullscreen();
        markRoomTourPlayedThisSession();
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
        const immediate = !state.sitAnimEnabled || reducedMotion;
        let bookReady = false;
        let arrived = false;
        const maybeOpen = () => {
          if (
            bookReady &&
            arrived &&
            openSeq === state.bookOpenSeq &&
            state.currentView === 'overview' &&
            !state.bookReaderClosing &&
            hub3dHandle &&
            !hub3dPausedForSearch &&
            hub3dHandle.getState?.()?.activeStation === 'chair'
          ) {
            openBookReader({ spreadIdx: 0, fromSitVideo: true });
            syncHub3dBodyClasses();
          }
        };
        hub3dHandle?.goToStation('chair', {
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
          hub3dHandle?.goToStation('shelf', { immediate: true });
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
      onToggleSound: () => {
        state.soundEnabled = !state.soundEnabled;
        updateSoundUi();
        showToast(state.soundEnabled ? 'Sound & Haptik aktiviert.' : 'Sound & Haptik stumm.');
      },
      onShowBossCert: (opts) => openBossCertificateOverlay(opts),
      optionsActions: {
        onToggleFullscreen: () => {
          fullscreen.toggleAppFullscreen();
          syncHub3dState();
        },
        onToggleHub3d: () => switchHub3dOffTo2d(),
        onPlayStoryIntro: () => openIntroComicOverlay({ mode: 'replay', fromSettings: false }),
        onToggleDirectShelf: () => {
          state.directToShelf = !state.directToShelf;
          try {
            getAppStorage().setItem('wimmelbuch_room_direct_shelf_v1', state.directToShelf ? '1' : '0');
          } catch {
            // Storage optional
          }
          settingsBackup?.updateRoomTourSettingsUi?.();
          syncHub3dState();
          showToast(state.directToShelf ? '🚪 Beim Start geht es direkt ins Wohnzimmer.' : '🚪 Beim Start erscheint wieder die Wohnungstür.', 'info');
        },
        onToggleSitAnim: () => {
          state.sitAnimEnabled = !state.sitAnimEnabled;
          try {
            getAppStorage().setItem('wimmelbuch_room_sit_anim_v1', state.sitAnimEnabled ? '1' : '0');
          } catch {
            // Storage optional
          }
          settingsBackup?.updateRoomTourSettingsUi?.();
          syncHub3dState();
          showToast(state.sitAnimEnabled ? '🛋️ Kamerafahrt zwischen Regal & Sessel aktiviert.' : '🛋️ Bücher öffnen sich jetzt direkt ohne Kamerafahrt.', 'info');
        },
        onOpenBackup: () => settingsBackup?.openBackupModal?.({ useTransition: false }),
        onToggleNotifications: () => {
          state.pwaUpdater?.toggleNotifications?.().then?.(() => syncHub3dState());
        },
        onCheckUpdate: () => state.pwaUpdater?.checkForAppUpdate?.({ manual: true }),
        onResetProgress: async () => {
          const bookTitle = state.config?.meta?.title || 'dieses Buch';
          const ok = await confirmModal.confirmAction({
            eyebrow: '🗑️ Fortschritt zurücksetzen',
            title: `„${bookTitle}“ zurücksetzen?`,
            message: `Alle gefundenen Suchziele in „${bookTitle}“ werden gelöscht. Bereits freigeschaltete Bücher bleiben offen.`,
            confirmLabel: 'Zurücksetzen',
            cancelLabel: 'Abbrechen',
            danger: true
          });
          if (!ok) return;
          state.foundByScene = {};
          state.hashesByScene = {};
          saveProgress();
          saveHashes();
          renderOverview();
          syncHub3dState();
          showToast('Fortschritt zurückgesetzt.');
        },
        onToggleFreeplay: () => {
          if (!isQaAllowed()) return;
          state.freeplayAll = !state.freeplayAll;
          try {
            getAppStorage().setItem(FREEPLAY_ALL_KEY, state.freeplayAll ? '1' : '0');
          } catch {
            // Storage optional
          }
          updateFreeplayUi();
          recomputeBookUnlocks({ persistNewlyEarned: false });
          renderBooksShelf();
          syncHub3dState();
          showToast(state.freeplayAll ? '🔓 Freispiel-Modus aktiv – alle Bücher freigeschaltet!' : '🔒 Freispiel-Modus aus.', state.freeplayAll ? 'success' : 'info');
        },
        onToggleQa: async () => {
          const qa = await ensureQaModule();
          if (!qa) return;
          state.qaEnabled = !state.qaEnabled;
          if (!state.qaEnabled) state.qaPinMode = false;
          try {
            getAppStorage().setItem(qa.QA_ENABLED_KEY, state.qaEnabled ? '1' : '0');
          } catch {
            // Storage optional
          }
          syncQaUi();
          syncHub3dState();
          showToast(state.qaEnabled ? '🛠️ Prüf-Modus aktiv' : 'Prüf-Modus deaktiviert.');
        },
        onVersionTap: () => handleDevVersionTap()
      },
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
        syncHub3dState();
        settingsBackup?.updateRoomTourSettingsUi?.();
        const pending = state.roomDoor?.getPendingAction?.() || '';
        if (pending === 'enter') {
          state.roomDoor.clearPendingAction();
          hub3dHandle?.startIntro?.();
          state.roomDoor.crossfadeOut({ durationMs: 320 });
        } else if (pending === 'direct') {
          state.roomDoor.clearPendingAction();
          hub3dHandle?.enterHubImmediate?.();
          state.roomDoor.crossfadeOut({ durationMs: 320 });
        } else if (behindPoster) {
          state.roomDoor?.crossfadeOut({ durationMs: ROOM_DOOR_CROSSFADE_MS });
        }
        state.roomTourWaitingForDoor = false;
        clearHub3dBootClasses();
      },
      onError: () => {
        fallbackTo2dShelf({ toastMessage: '3D-Wohnzimmer konnte nicht geladen werden – klassisches 2D-Regal aktiv.' });
      }
    });
    if (!behindPoster) {
      document.documentElement.classList.remove('hub3d-direct-boot');
    }
    syncHub3dBodyClasses();
    if (hub3dHandle && isQaAllowed()) {
      window.__HUB3D__ = hub3dHandle;
    }
  } catch {
    fallbackTo2dShelf({ toastMessage: '3D-Wohnzimmer konnte nicht geladen werden – klassisches 2D-Regal aktiv.' });
  }
}

function closeApartmentHub3D() {
  const stageEl = document.getElementById('hub3d-stage');
  state.hub3dOpenSeq += 1;
  hub3dPausedForSearch = false;
  state.hub3dActive = false;
  state.hub3dOpening = false;
  state.hub3dReady = false;
  if (hub3dHandle) {
    hub3dHandle.dispose();
    hub3dHandle = null;
  }
  if (typeof window !== 'undefined' && window.__HUB3D__) {
    delete window.__HUB3D__;
  }
  resetHub3dLoadingSplash();
  stageEl?.classList.add('hidden');
  syncHub3dBodyClasses();
  settingsBackup?.updateRoomTourSettingsUi?.();
}

function getAppChannel() {
  if (state.studioMode) return 'studio';
  return document.querySelector('meta[name="wimmelbuch-channel"]')?.getAttribute('content') || 'prod';
}

function isQaAllowed() {
  return state.studioMode || getAppChannel() === 'dev';
}

async function ensureQaModule() {
  if (!isQaAllowed()) return null;
  if (!qaMod) {
    qaMod = await import('./qa-mode.js');
  }
  return qaMod;
}
import {
  UNLOCKED_BOOKS_KEY,
  FREEPLAY_ALL_KEY,
  LAST_BOOK_KEY,
  INTRO_SEEN_KEY,
  TUTORIAL_COACH_DONE_KEY,
  getBookSeason,
  parseProgressionQueryFlags,
  runTrilogyFreshStartMigration,
  sortBooksInCampaignOrder,
  computeBookCompletion,
  computeBookUnlockMap,
  pickInitialBookId,
  shouldAutoShowPostTutorialIntro
} from './progression.js';
import {
  LOOT_INVENTORY_STORAGE_KEY,
  isTargetChainUnlocked,
  getUnlockedSceneTargets,
  getNewlyUnlockedChainTargets,
  collectLootTrophy,
  listCollectedLootTrophies,
  showLootboxRevealOverlay
} from './season2-mechanics.js';
import {
  getHashesStorageKey,
  getBadgesStorageKey,
  backfillPlayedSceneHashes,
  recordSceneHashOnFind,
  withAssetVersion
} from './updates.js';
import {
  BOSS_BEST_TIME_PREFIX,
  BOSS_VICTORY_PREFIX,
  getBossStorageKey,
  isMainScene,
  computeMainProgress,
  resolveBossScene,
  formatBossDuration
} from './boss-logic.js';

const state = {
  studioMode: false,
  staticMode: false,
  staticMultiBook: false,
  mediaVersions: typeof window !== 'undefined' && window.__WIMMEL_MEDIA_VERSIONS__
    ? { ...window.__WIMMEL_MEDIA_VERSIONS__ }
    : {},
  books: [],
  bookUnlockMap: {},
  freeplayAll: false,
  bookId: 'herr-niemand-tutorial',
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
  activeHintTargetId: null,
  targetFilter: 'all',
  storyExpanded: false,
  selectedCharId: null,
  showFoundMarkers: true,
  settingsOpen: false,
  backupModalOpen: false,
  lootModalOpen: false,
  lootRevealHandle: null,
  lootInventory: {},
  resetModalOpen: false,
  bookUnlockModalOpen: false,
  bookReaderOpen: false,
  bookReaderClosing: false,
  bookReaderCloseTimer: 0,
  bookReaderTriggerEl: null,
  bookReaderSinglePage: false,
  bookSpreadIdx: 0,
  bookshelfBoot: null,
  roomDoor: null,
  roomTourWaitingForDoor: false,
  directToShelf: false,
  sitAnimEnabled: true,
  hub3dPrefRaw: null,
  hub3dUserEnabled: true,
  hub3dActive: false,
  hub3dOpening: false,
  hub3dReady: false,
  hub3dRuntimeFallback: false,
  freshUnlockBookId: '',
  animatedFreshUnlockId: '',
  prevLockedBookIds: null,
  unlockingBookIds: new Set(),
  unlockAnimTimers: new Map(),
  bootSkipGuard: createTwoTapSkipGuard({ windowMs: 2600 }),
  bootSkipHintTimer: 0,
  sceneLoadSeq: 0,
  bookLoadSeq: 0,
  bookOpenSeq: 0,
  hub3dOpenSeq: 0,
  qaUnlocked: false,
  qaEnabled: false,
  qaShowFrames: true,
  qaShowSeams: false,
  qaPinMode: false,
  qaPins: [],
  qaReviewed: {},
  qaPinModalOpen: false,
  qaReportModalOpen: false,
  qaReportScope: 'all',
  qaPendingPin: null,
  qaTapCount: 0,
  qaLastTapAt: 0,
  introComicHandle: null,
  introComicMode: 'replay',
  introComicFinishPostTutorial: null,
  worldIntroHandle: null,
  seenIntros: new Set(),
  tutorialCoach: null,
  bossIntroHandle: null,
  bossVictoryHandle: null,
  pwaUpdater: null,
  pendingUnlockBookId: null,
  hudIdleTimer: 0,
  nav: null,
  showSolutions: false,
  soundEnabled: true,
  timerInterval: null,
  elapsedSeconds: 0,
  viewer: null,
  viewer2d: null,
  viewer3d: null,
  is3dScene: false,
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

const fullscreen = createFullscreenController({ respectManualExit: true });
let overlays = null;
let confirmModal = null;
let settingsBackup = null;
let bossCtrl = null;

function playChime() {
  playHubChime({ enabled: state.soundEnabled });
}

function vibrateFeedback(pattern) {
  vibrateHub(pattern, { enabled: state.soundEnabled });
}

function requestAppFullscreen(opts) {
  return fullscreen.requestAppFullscreen(opts);
}

function enterSearchFullscreen() {
  fullscreen.requestAppFullscreen();
}

function syncFullscreenButtonVisibility() {
  const supported = fullscreen.isFullscreenSupported();
  const active = fullscreen.isFullscreenActive();
  const fsBtn = document.getElementById('btn-fullscreen');
  if (fsBtn) {
    fsBtn.classList.toggle('hidden', !supported);
    fsBtn.classList.toggle('active', active);
    fsBtn.textContent = active ? '⤓' : '⛶';
    fsBtn.title = active ? 'Vollbild beenden' : 'Vollbild aktivieren';
    fsBtn.setAttribute('aria-label', fsBtn.title);
  }
  const settingsFsBtn = document.getElementById('btn-toggle-fullscreen');
  const settingsFsState = document.getElementById('btn-fullscreen-state');
  if (settingsFsBtn) {
    settingsFsBtn.classList.toggle('hidden', !supported);
    settingsFsBtn.classList.toggle('is-active', active);
    settingsFsBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  if (settingsFsState) settingsFsState.textContent = active ? 'An' : 'Aus';
}

function clearHudIdleTimer() {
  if (state.hudIdleTimer) {
    window.clearTimeout(state.hudIdleTimer);
    state.hudIdleTimer = 0;
  }
}

function isSearchOverlayBlocking() {
  const sb = document.getElementById('search-sidebar');
  const sidebarOpen = isCompactViewport() && sb && !sb.classList.contains('collapsed');
  return (
    sidebarOpen ||
    state.resetModalOpen ||
    state.backupModalOpen ||
    state.lootModalOpen ||
    Boolean(state.lootRevealHandle) ||
    state.bookUnlockModalOpen ||
    state.qaPinModalOpen ||
    state.qaReportModalOpen ||
    state.qaEnabled ||
    state.settingsOpen ||
    Boolean(state.introComicHandle) ||
    Boolean(state.worldIntroHandle) ||
    Boolean(state.bossIntroHandle) ||
    Boolean(state.bossVictoryHandle) ||
    Boolean(confirmModal?.isOpen?.())
  );
}

function wakeSearchHud() {
  const shell = document.getElementById('search-viewer-shell');
  if (!shell) return;
  shell.classList.remove('hud-idle');
  clearHudIdleTimer();
  if (state.currentView !== 'search') return;
  if (isSearchOverlayBlocking()) return;
  state.hudIdleTimer = window.setTimeout(() => {
    if (state.currentView === 'search' && !isSearchOverlayBlocking()) {
      shell.classList.add('hud-idle');
    }
  }, 3000);
}

function setSettingsOpen(open, opts) {
  settingsBackup?.setSettingsOpen(open, opts);
}

function updateSoundUi() {
  setSoundEnabled(state.soundEnabled);
  settingsBackup?.updateSoundUi();
  hub3dHandle?.setSoundVisualState?.(state.soundEnabled);
  syncHub3dState();
}

function updateFoundMarkersButtonUi() {
  const btn = document.getElementById('btn-toggle-found-markers');
  if (!btn) return;
  btn.classList.toggle('is-active', state.showFoundMarkers);
  btn.setAttribute('aria-pressed', state.showFoundMarkers ? 'true' : 'false');
  btn.title = state.showFoundMarkers ? 'Fund-Markierungen ausblenden' : 'Fund-Markierungen einblenden';
}

function lastSceneStorageKey(bookId = state.bookId) {
  return `wimmelbuch_last_scene_${bookId}`;
}

function getResumeTargetScene() {
  const scenes = getMainScenes();
  if (!scenes.length) return { idx: 0, scene: null, foundCount: 0, total: 0, allDone: false, anyFound: false };
  const anyFound = scenes.some((s) => (state.foundByScene[s.id] || []).length > 0);
  const lastId = (() => {
    try {
      return getAppStorage().getItem(lastSceneStorageKey(state.bookId)) || '';
    } catch {
      return '';
    }
  })();
  let chosenIdx = -1;
  if (lastId) {
    const li = scenes.findIndex((s) => s.id === lastId);
    if (li >= 0) {
      const fs = new Set(state.foundByScene[scenes[li].id] || []);
      const done = scenes[li].targets.length > 0 && scenes[li].targets.every((t) => fs.has(t.id));
      if (!done) chosenIdx = li;
    }
  }
  if (chosenIdx < 0) {
    chosenIdx = scenes.findIndex((s) => {
      const fs = new Set(state.foundByScene[s.id] || []);
      return s.targets.length > 0 && !s.targets.every((t) => fs.has(t.id));
    });
  }
  const allDone = chosenIdx < 0;
  if (chosenIdx < 0) chosenIdx = 0;
  const scene = scenes[chosenIdx];
  const fs = new Set(state.foundByScene[scene.id] || []);
  const foundCount = (scene.targets || []).filter((t) => fs.has(t.id)).length;
  return { idx: chosenIdx, scene, foundCount, total: (scene.targets || []).length, allDone, anyFound };
}

function closeBackupModal(opts) {
  settingsBackup?.closeBackupModal(opts);
}

function loadQaState() {
  if (!isQaAllowed() || !qaMod) {
    state.qaUnlocked = false;
    state.qaEnabled = false;
    state.qaPinMode = false;
    state.qaPins = [];
    state.qaReviewed = {};
    return;
  }
  const hasFlag = qaMod.parseQaQueryFlag(window.location.search);
  try {
    state.qaUnlocked = getAppStorage().getItem(qaMod.QA_UNLOCKED_KEY) === '1' || hasFlag;
    state.qaEnabled = hasFlag || (state.qaUnlocked && getAppStorage().getItem(qaMod.QA_ENABLED_KEY) === '1');
    if (hasFlag) {
      getAppStorage().setItem(qaMod.QA_UNLOCKED_KEY, '1');
      getAppStorage().setItem(qaMod.QA_ENABLED_KEY, '1');
    }
  } catch {
    state.qaUnlocked = hasFlag;
    state.qaEnabled = state.qaUnlocked;
  }
  const pins = readJsonStorage(qaMod.QA_PINS_KEY, []);
  state.qaPins = Array.isArray(pins) ? pins : [];
  const rev = readJsonStorage(qaMod.QA_REVIEWED_KEY, {});
  state.qaReviewed = rev && typeof rev === 'object' ? rev : {};
}

function saveQaPins() {
  if (!isQaAllowed() || !qaMod) return;
  writeJsonStorage(qaMod.QA_PINS_KEY, state.qaPins);
}

function saveQaReviewed() {
  if (!isQaAllowed() || !qaMod) return;
  writeJsonStorage(qaMod.QA_REVIEWED_KEY, state.qaReviewed);
}

function getCurrentSceneIdForQa() {
  if (state.inBossMode && state.bossScene) return state.bossScene.id;
  return getMainScenes()[state.currentSceneIdx]?.id || '';
}

function syncQaUi() {
  const settingsBtn = document.getElementById('btn-toggle-qa');
  const settingsState = document.getElementById('btn-qa-state');
  const toolbar = document.getElementById('qa-toolbar');
  const framesBtn = document.getElementById('btn-qa-frames');
  const seamsBtn = document.getElementById('btn-qa-seams');
  const pinBtn = document.getElementById('btn-qa-pin');
  const revBtn = document.getElementById('btn-qa-reviewed');
  const countEl = document.getElementById('qa-pin-count');

  settingsBtn?.classList.toggle('hidden', !state.qaUnlocked);
  if (settingsBtn) {
    settingsBtn.classList.toggle('is-active', state.qaEnabled);
    settingsBtn.setAttribute('aria-pressed', state.qaEnabled ? 'true' : 'false');
  }
  if (settingsState) settingsState.textContent = state.qaEnabled ? 'An' : 'Aus';

  toolbar?.classList.toggle('hidden', !state.qaEnabled || state.is3dScene);
  framesBtn?.classList.toggle('is-active', state.qaShowFrames);
  seamsBtn?.classList.toggle('is-active', state.qaShowSeams);
  pinBtn?.classList.toggle('is-active', state.qaPinMode);
  const sceneId = getCurrentSceneIdForQa();
  const revKey = (sceneId && qaMod) ? qaMod.getSceneReviewKey(state.bookId, sceneId) : '';
  revBtn?.classList.toggle('is-active', Boolean(revKey && state.qaReviewed[revKey]));
  if (countEl) countEl.textContent = String(state.qaPins.length);

  const scenePins = sceneId
    ? state.qaPins.filter((p) => p.bookId === state.bookId && p.sceneId === sceneId)
    : [];
  const activeSc = !state.inBossMode ? getMainScenes()[state.currentSceneIdx] : null;
  if (activeSc && !state.inBossMode) {
    const foundSet = new Set(state.foundByScene[activeSc.id] || []);
    state.viewer?.updateState?.({
      targets: getEffectiveSceneTargets(activeSc, foundSet)
    });
  }
  if (!state.is3dScene) {
    state.viewer?.setQaState?.({
      active: state.qaEnabled,
      showAllFrames: state.qaShowFrames,
      showSeams: state.qaShowSeams,
      pinMode: state.qaPinMode,
      pins: scenePins
    });
  }
}

function openQaPinModal({ nx, ny }) {
  if (!isQaAllowed() || !qaMod) return;
  const modal = document.getElementById('qa-pin-modal');
  if (!modal) return;
  const activeSc = state.inBossMode && state.bossScene
    ? state.bossScene
    : getMainScenes()[state.currentSceneIdx];
  if (!activeSc) return;
  const W = state.viewer?.naturalW || 1344;
  const H = state.viewer?.naturalH || 756;
  const nearest = qaMod.findNearestTargetForQa(activeSc.targets || [], nx, ny, W, H);
  const thumb = state.viewer?.captureRegionDataUrl?.(nx, ny, 88) || '';

  state.qaPendingPin = {
    bookId: state.bookId,
    sceneId: activeSc.id,
    x: Number(nx.toFixed(4)),
    y: Number(ny.toFixed(4)),
    targetId: nearest?.target?.id || '',
    targetLabel: nearest?.target?.label || '',
    category: nearest ? 'frame' : 'image',
    thumb
  };

  const thumbEl = document.getElementById('qa-pin-thumb');
  const coordsEl = document.getElementById('qa-pin-coords');
  const targetInfoEl = document.getElementById('qa-pin-target-info');
  const noteEl = document.getElementById('qa-pin-note');
  const catGrid = document.getElementById('qa-cat-grid');

  if (thumbEl) thumbEl.src = thumb;
  if (coordsEl) coordsEl.textContent = `x=${nx.toFixed(4)}, y=${ny.toFixed(4)} · ${activeSc.id}`;
  if (targetInfoEl) {
    if (nearest) {
      targetInfoEl.textContent = `🎯 Nahes Ziel: #${nearest.index} ${nearest.target.label}`;
      targetInfoEl.classList.remove('hidden');
    } else {
      targetInfoEl.textContent = '';
      targetInfoEl.classList.add('hidden');
    }
  }
  if (noteEl) noteEl.value = '';
  if (catGrid) {
    catGrid.innerHTML = qaMod.QA_CATEGORIES.map((c) => `
      <button type="button" class="qa-cat-btn${c.id === state.qaPendingPin.category ? ' is-active' : ''}" data-qa-cat="${escapeHtml(c.id)}">
        ${escapeHtml(c.icon)} ${escapeHtml(c.label)}
      </button>
    `).join('');
    catGrid.querySelectorAll('.qa-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!state.qaPendingPin) return;
        state.qaPendingPin.category = btn.dataset.qaCat || 'image';
        catGrid.querySelectorAll('.qa-cat-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      });
    });
  }

  const wasOpen = state.qaPinModalOpen;
  state.qaPinModalOpen = true;
  modal.classList.remove('hidden');
  if (!wasOpen) {
    overlays?.openOverlay('qa-pin', {
      element: modal,
      autoFocus: true,
      onClose: () => {
        state.qaPinModalOpen = false;
        state.qaPendingPin = null;
        modal.classList.add('hidden');
        wakeSearchHud();
      }
    });
  }
  wakeSearchHud();
}

function closeQaPinModal({ fromHistory = false } = {}) {
  const modal = document.getElementById('qa-pin-modal');
  modal?.classList.add('hidden');
  state.qaPendingPin = null;
  if (!state.qaPinModalOpen) return;
  state.qaPinModalOpen = false;
  if (overlays?.isOpen('qa-pin')) {
    overlays.closeOverlay('qa-pin', { fromHistory, invokeOnClose: false });
  } else if (!fromHistory) {
    state.nav?.popFromUi();
  }
  wakeSearchHud();
}

function getActiveQaReportPins() {
  if (state.qaReportScope === 'scene') {
    const activeScene = getActiveSceneForHints();
    if (activeScene?.id) {
      return state.qaPins.filter((p) => p.bookId === state.bookId && p.sceneId === activeScene.id);
    }
  }
  return state.qaPins;
}

function openQaReportModal() {
  if (!isQaAllowed() || !qaMod) return;
  const modal = document.getElementById('qa-report-modal');
  const list = document.getElementById('qa-pins-list');
  const issueLink = document.getElementById('btn-qa-github-issue');
  const scopeAllBtn = document.getElementById('btn-qa-scope-all');
  const scopeSceneBtn = document.getElementById('btn-qa-scope-scene');
  if (!modal || !list) return;

  const activeScene = getActiveSceneForHints();
  const scenePins = activeScene?.id
    ? state.qaPins.filter((p) => p.bookId === state.bookId && p.sceneId === activeScene.id)
    : [];
  if (state.qaReportScope === 'scene' && !activeScene?.id) state.qaReportScope = 'all';

  if (scopeAllBtn) {
    scopeAllBtn.textContent = `Alle (${state.qaPins.length})`;
    scopeAllBtn.classList.toggle('is-active', state.qaReportScope === 'all');
    scopeAllBtn.setAttribute('aria-selected', state.qaReportScope === 'all' ? 'true' : 'false');
  }
  if (scopeSceneBtn) {
    scopeSceneBtn.textContent = `Aktuelle Welt (${scenePins.length})`;
    scopeSceneBtn.disabled = !activeScene?.id;
    scopeSceneBtn.classList.toggle('is-active', state.qaReportScope === 'scene');
    scopeSceneBtn.setAttribute('aria-selected', state.qaReportScope === 'scene' ? 'true' : 'false');
  }

  const visiblePins = getActiveQaReportPins();
  const appVersion = document.querySelector('meta[name="wimmelbuch-version"]')?.getAttribute('content') || '';
  if (issueLink) issueLink.href = qaMod.buildGitHubIssueUrl(visiblePins, { appVersion });

  if (!visiblePins.length) {
    list.innerHTML = state.qaReportScope === 'scene' && state.qaPins.length
      ? '<div class="qa-empty-state">In dieser Welt gibt es noch keine Pins. Wechsle auf <strong>Alle</strong>, um alle gespeicherten Pins zu sehen.</div>'
      : '<div class="qa-empty-state">Noch keine Fehler-Pins gesetzt. Aktiviere oben <strong>📌 Pinnen</strong> und tippe direkt auf eine fehlerhafte Stelle im Bild.</div>';
  } else {
    const catMap = new Map(qaMod.QA_CATEGORIES.map((c) => [c.id, `${c.icon} ${c.label}`]));
    list.innerHTML = '';
    visiblePins.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = 'qa-pin-row';
      row.innerHTML = `
        ${p.thumb ? `<img class="qa-pin-row-thumb" src="${escapeHtml(p.thumb)}" alt="Pin ${idx + 1}">` : '<div class="qa-pin-row-thumb"></div>'}
        <button type="button" class="qa-pin-row-body">
          <strong>#${idx + 1} ${escapeHtml(catMap.get(p.category) || p.category)}</strong>
          <span>${escapeHtml(p.sceneId)} · (${Number(p.x).toFixed(3)}, ${Number(p.y).toFixed(3)})${p.targetId ? ` · ${escapeHtml(p.targetId)}` : ''}</span>
          ${p.note ? `<span>„${escapeHtml(p.note)}“</span>` : ''}
        </button>
        <button type="button" class="btn-ghost btn-xs" data-del-pin="${escapeHtml(p.id)}" aria-label="Pin löschen">🗑️</button>
      `;
      row.querySelector('.qa-pin-row-body')?.addEventListener('click', async () => {
        closeQaReportModal({ fromHistory: true });
        if (p.bookId && p.bookId !== state.bookId) {
          try {
            const loaded = await loadBook(p.bookId);
            if (!loaded) return;
          } catch (err) {
            showToast(`Buch konnte nicht geladen werden: ${err?.message || err}`, 'error');
            return;
          }
        }
        const sIdx = getMainScenes().findIndex((s) => s.id === p.sceneId);
        if (sIdx >= 0) {
          state.currentSceneIdx = sIdx;
          if (state.currentView !== 'search') switchView('search');
          else await openScene(sIdx);
          window.setTimeout(() => state.viewer?.flyTo(p.x, p.y, 4.0), 180);
        }
      });
      row.querySelector('[data-del-pin]')?.addEventListener('click', () => {
        state.qaPins = state.qaPins.filter((x) => x.id !== p.id);
        saveQaPins();
        syncQaUi();
        openQaReportModal();
      });
      list.appendChild(row);
    });
  }

  const wasOpen = state.qaReportModalOpen;
  state.qaReportModalOpen = true;
  modal.classList.remove('hidden');
  if (!wasOpen) {
    overlays?.openOverlay('qa-report', {
      element: modal,
      autoFocus: true,
      onClose: () => {
        state.qaReportModalOpen = false;
        modal.classList.add('hidden');
        wakeSearchHud();
      }
    });
  }
  wakeSearchHud();
}

function closeQaReportModal({ fromHistory = false } = {}) {
  const modal = document.getElementById('qa-report-modal');
  modal?.classList.add('hidden');
  if (!state.qaReportModalOpen) return;
  state.qaReportModalOpen = false;
  if (overlays?.isOpen('qa-report')) {
    overlays.closeOverlay('qa-report', { fromHistory, invokeOnClose: false });
  } else if (!fromHistory) {
    state.nav?.popFromUi();
  }
  wakeSearchHud();
}

function getActiveSceneForHints() {
  const bossActive = bossCtrl?.getActiveBossSceneForHints();
  if (bossActive) return bossActive;
  return getMainScenes()[state.currentSceneIdx] || null;
}

function renderFloatingHintChip(scene, target) {
  const chip = document.getElementById('floating-hint-chip');
  const titleEl = document.getElementById('hint-chip-title');
  const textEl = document.getElementById('hint-chip-text');
  const nextBtn = document.getElementById('btn-hint-chip-next');
  if (!chip || !titleEl || !textEl || !nextBtn) return;

  if (!scene || !target) {
    chip.classList.add('hidden');
    return;
  }
  const stage = state.hintStages[target.id] || 0;
  if (stage <= 0) {
    chip.classList.add('hidden');
    return;
  }
  titleEl.textContent = `💡 Tipp ${stage}/3 · ${target.label}`;
  textEl.textContent = stage === 1
    ? (target.hint || 'Halte die Augen offen!')
    : stage === 2
      ? `${target.hint || ''} (Suchbereich markiert)`
      : 'Direkt-Zoom aktiv – schau in den Kreis!';
  nextBtn.textContent = stage === 1 ? 'Tipp 2/3' : stage === 2 ? 'Hinzoomen (3/3)' : 'Nochmal zoomen';
  chip.classList.remove('hidden');
}

function clearActiveHint() {
  state.activeHintTargetId = null;
  document.getElementById('hint-box')?.classList.add('hidden');
  document.getElementById('floating-hint-chip')?.classList.add('hidden');
  state.viewer?.updateState({ hintTargetId: null });
}

function applyStoryDrawerUi() {
  const drawer = document.getElementById('scene-story-drawer');
  const btn = document.getElementById('btn-toggle-story');
  if (!drawer || !btn) return;
  const expanded = isCompactViewport() ? state.storyExpanded : true;
  drawer.classList.toggle('is-collapsed', !expanded);
  btn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  btn.textContent = expanded ? '📖 Weniger' : '📖 Story';
}

function setTargetFilter(filter) {
  state.targetFilter = filter === 'open' ? 'open' : 'all';
  document.getElementById('filter-open')?.classList.toggle('active', state.targetFilter === 'open');
  document.getElementById('filter-open')?.setAttribute('aria-selected', state.targetFilter === 'open' ? 'true' : 'false');
  document.getElementById('filter-all')?.classList.toggle('active', state.targetFilter === 'all');
  document.getElementById('filter-all')?.setAttribute('aria-selected', state.targetFilter === 'all' ? 'true' : 'false');
  if (state.inBossMode) {
    bossCtrl?.renderBossChecklist(state.bossBattle?.phase || 1);
  } else {
    const sc = getMainScenes()[state.currentSceneIdx];
    if (sc) renderTargetChecklist(sc, new Set(state.foundByScene[sc.id] || []));
  }
}

function showToast(message, type = 'info', link = null, action = null) {
  const container = document.getElementById('toast-container');
  // Avoid stacking multiple transient toasts over the sheet/scene
  if (!link && !action) {
    container.querySelectorAll('.toast:not(.has-action)').forEach((n) => n.remove());
  }
  const el = document.createElement('div');
  el.className = `toast ${type}${link || action ? ' has-action' : ''}`;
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
  setTimeout(() => el.remove(), link ? 8000 : action ? 6500 : 2800);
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

function sceneAssetUrl(rel, scene) {
  return withAssetVersion(assetUrl(rel), scene?.contentHash);
}

function mediaAssetUrl(rel, fallbackVersion = '') {
  const url = assetUrl(rel);
  const version = state.mediaVersions?.[url] || fallbackVersion || '';
  return withAssetVersion(url, version);
}

function readJsonStorage(key, fallback) {
  try {
    const raw = getAppStorage().getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    getAppStorage().setItem(key, JSON.stringify(value));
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
  settingsBackup?.renderWhatsNewPanel();
}

function closeResetModal(opts) {
  settingsBackup?.closeResetModal(opts);
}

function checkAndPromptChangedScenes(onlySceneId = null) {
  settingsBackup?.checkAndPromptChangedScenes(onlySceneId);
}

function processStartupSnapshot(staticMeta) {
  settingsBackup?.processStartupSnapshot(staticMeta);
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
  const root = document.documentElement;
  if (t.primaryColor) {
    const safePrimary = sanitizeHexColor(t.primaryColor, '#0F766E');
    root.style.setProperty('--primary', safePrimary);
    root.style.setProperty('--primary-dark', `color-mix(in srgb, ${safePrimary} 80%, #000000)`);
  }
  if (t.accentColor) {
    const safeAccent = sanitizeHexColor(t.accentColor, '#F97316');
    root.style.setProperty('--accent', safeAccent);
    root.style.setProperty('--accent-dark', `color-mix(in srgb, ${safeAccent} 82%, #000000)`);
  }
  const safePaper = t.paperColor && !isDarkPaperColor(t.paperColor) ? sanitizeHexColor(t.paperColor, '#FAF8F3') : '#FAF8F3';
  root.style.setProperty('--paper', safePaper);
  root.dataset.bookSeason = String(getBookSeason(state.config));
}

function getColorForTarget(target) {
  if (target.markerColor) return sanitizeHexColor(target.markerColor, '#F97316');
  const ch = (state.config?.characters || []).find((c) => c.id === target.characterId);
  return sanitizeHexColor(ch?.markerColor, '#F97316');
}

function getMainScenes() {
  return (state.config?.scenes || []).filter(isMainScene);
}

function updateGlobalProgress() {
  const { found, total } = computeMainProgress(state.config?.scenes, state.foundByScene);
  document.getElementById('global-progress').textContent = `${found} / ${total} gefunden`;
}

function readBossStorage(prefix) {
  return bossCtrl?.readBossStorage(prefix) ?? null;
}

async function loadBossModule() {
  return bossCtrl?.loadBossModule();
}

function teardownBossMode() {
  bossCtrl?.teardownBossMode();
}

function unlockBossAndPersist() {
  return bossCtrl?.unlockBossAndPersist() ?? false;
}

function initBossStateForCurrentBook() {
  bossCtrl?.initBossStateForCurrentBook();
}

async function triggerBossIntro() {
  return bossCtrl?.triggerBossIntro();
}

async function startBossBattle() {
  return bossCtrl?.startBossBattle();
}

async function handleBossTargetHit(target) {
  return bossCtrl?.handleBossTargetHit(target);
}

function loadSeenIntros() {
  try {
    const raw = getAppStorage().getItem(SEEN_INTROS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveSeenIntros() {
  try {
    getAppStorage().setItem(SEEN_INTROS_STORAGE_KEY, JSON.stringify([...state.seenIntros]));
  } catch {
    // Storage optional
  }
}

function closeWorldIntroIfOpen({ silent = true, fromHistory = true } = {}) {
  if (!state.worldIntroHandle) return;
  const h = state.worldIntroHandle;
  state.worldIntroHandle = null;
  h.close({ silent });
  if (overlays?.isOpen?.('world-intro')) {
    overlays.closeOverlay('world-intro', { fromHistory, invokeOnClose: false });
  } else if (!fromHistory) {
    state.nav?.popFromUi();
  }
}

function openWorldIntroForScene(scene, { onDone = null, markSeen = true } = {}) {
  if (!scene?.storyIntro?.lines?.length) {
    if (typeof onDone === 'function') onDone();
    return;
  }
  closeWorldIntroIfOpen({ silent: true, fromHistory: true });
  unlockStoryAudio();

  const finishIntro = ({ fromHistory = false } = {}) => {
    state.worldIntroHandle = null;
    if (markSeen) {
      state.seenIntros = markWorldIntroSeen(state.seenIntros, state.bookId, scene.id);
      saveSeenIntros();
    }
    if (overlays?.isOpen?.('world-intro')) {
      overlays.closeOverlay('world-intro', { fromHistory, invokeOnClose: false });
    } else if (!fromHistory) {
      state.nav?.popFromUi();
    }
    wakeSearchHud();
    if (typeof onDone === 'function') onDone();
  };

  overlays?.openOverlay?.('world-intro', {
    allowEscape: true,
    onClose: () => {
      if (state.worldIntroHandle) {
        const h = state.worldIntroHandle;
        state.worldIntroHandle = null;
        h.close({ silent: true });
      }
      if (markSeen) {
        state.seenIntros = markWorldIntroSeen(state.seenIntros, state.bookId, scene.id);
        saveSeenIntros();
      }
      wakeSearchHud();
      if (typeof onDone === 'function') onDone();
    }
  });

  state.worldIntroHandle = showWorldIntroBriefing({
    scene,
    bookId: state.bookId,
    resolveAsset: (p) => mediaAssetUrl(p),
    soundEnabled: state.soundEnabled,
    onToggleSound: () => {
      state.soundEnabled = !state.soundEnabled;
      updateSoundUi();
      return state.soundEnabled;
    },
    onFinish: () => finishIntro({ fromHistory: false }),
    onClose: ({ fromHistory = false } = {}) => finishIntro({ fromHistory })
  });
}

function isCompactViewport() {
  return window.matchMedia('(max-width: 920px), (max-height: 540px)').matches;
}

function setSidebarCollapsed(collapsed, { fromHistory = false } = {}) {
  const sb = document.getElementById('search-sidebar');
  const bd = document.getElementById('sidebar-backdrop');
  if (!sb) return;
  const wasCollapsed = sb.classList.contains('collapsed');
  const next = Boolean(collapsed);
  sb.classList.toggle('collapsed', next);
  if (bd) bd.classList.toggle('hidden', next || !isCompactViewport());
  if (isCompactViewport() && state.currentView === 'search' && wasCollapsed !== next) {
    if (!next) {
      state.nav?.push('overlay', { id: 'sheet' });
    } else if (!fromHistory) {
      state.nav?.popFromUi();
    }
  }
  if (!next) {
    clearHudIdleTimer();
    document.getElementById('search-viewer-shell')?.classList.remove('hud-idle');
    state.tutorialCoach?.notifySidebarOpened();
  } else {
    wakeSearchHud();
  }
}

function getPersistedUnlockedBooks() {
  const list = readJsonStorage(UNLOCKED_BOOKS_KEY, []);
  return Array.isArray(list) ? list : [];
}

function savePersistedUnlockedBooks(ids) {
  writeJsonStorage(UNLOCKED_BOOKS_KEY, [...new Set(ids)]);
}

function readFreeplayAll() {
  return settingsBackup?.readFreeplayAll() ?? false;
}

function updateFreeplayUi() {
  settingsBackup?.updateFreeplayUi();
}

function collectProgressByBook() {
  const progressByBook = {};
  for (const b of state.books || []) {
    if (!b?.id) continue;
    progressByBook[b.id] = b.id === state.bookId
      ? state.foundByScene
      : readJsonStorage(`wimmelbuch-progress:${b.id}`, {});
  }
  return progressByBook;
}

function collectBossVictoryByBook() {
  const victories = {};
  for (const b of state.books || []) {
    if (!b?.id) continue;
    try {
      victories[b.id] = getAppStorage().getItem(getBossStorageKey(BOSS_VICTORY_PREFIX, b.id)) === '1';
    } catch {
      victories[b.id] = false;
    }
  }
  return victories;
}

function recomputeBookUnlocks({ persistNewlyEarned = false } = {}) {
  state.books = sortBooksInCampaignOrder(state.books);
  const persisted = getPersistedUnlockedBooks();
  const unlockMap = computeBookUnlockMap(state.books, {
    progressByBook: collectProgressByBook(),
    bossVictoryByBook: collectBossVictoryByBook(),
    persistedUnlocked: persisted,
    freeplayAll: isQaAllowed() ? state.freeplayAll : false,
    studioMode: state.studioMode,
    search: isQaAllowed() ? window.location.search : ''
  });
  state.bookUnlockMap = unlockMap;

  const newlyEarnedIds = [];
  if (persistNewlyEarned) {
    const nextPersisted = new Set(persisted);
    for (const [bId, info] of Object.entries(unlockMap)) {
      if (info?.newlyEarned && info.reason === 'earned' && !nextPersisted.has(bId)) {
        nextPersisted.add(bId);
        newlyEarnedIds.push(bId);
      }
    }
    if (newlyEarnedIds.length > 0) {
      savePersistedUnlockedBooks([...nextPersisted]);
    }
  }
  return newlyEarnedIds;
}

function playCelebrationFanfare() {
  playHubFanfare({ enabled: state.soundEnabled });
}

function launchUnlockConfetti(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
  canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
  const colors = ['#f59e0b', '#16a34a', '#9f1239', '#0ea5e9', '#a855f7', '#fde047'];
  const pieces = Array.from({ length: 56 }, (_, i) => ({
    x: canvas.width * 0.5,
    y: canvas.height * 0.42,
    vx: (Math.random() - 0.5) * 16 * dpr,
    vy: (-10 - Math.random() * 12) * dpr,
    rot: Math.random() * Math.PI,
    size: (6 + Math.random() * 7) * dpr,
    color: colors[i % colors.length]
  }));
  const t0 = performance.now();
  const tick = (now) => {
    const dt = now - t0;
    if (dt > 2100 || !state.bookUnlockModalOpen) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.34 * dpr;
      p.rot += 0.09;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - dt / 2100);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      ctx.restore();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function openBookUnlockModal(bookId) {
  const meta = (state.books || []).find((b) => b.id === bookId);
  const modal = document.getElementById('book-unlock-modal');
  if (!meta || !modal) return;
  state.pendingUnlockBookId = meta.id;
  state.freshUnlockBookId = meta.id;
  const coverEl = document.getElementById('book-unlock-cover');
  const wrapEl = document.getElementById('book-unlock-cover-wrap');
  const titleEl = document.getElementById('book-unlock-title');
  const subEl = document.getElementById('book-unlock-subtitle');
  const openBtn = document.getElementById('btn-unlock-open-book');
  if (coverEl) {
    coverEl.src = meta.cover || '';
    coverEl.alt = meta.title || meta.id;
  }
  if (wrapEl) wrapEl.classList.toggle('is-spread-wrap', meta.coverLayout === 'spread-wrap');
  if (titleEl) titleEl.textContent = meta.title || meta.id;
  if (subEl) subEl.textContent = meta.subtitle || 'Das nächste Kapitel von Herr Niemand wartet auf dich!';
  const idx = state.books.findIndex((b) => b.id === meta.id);
  if (openBtn) openBtn.textContent = `📚 Buch ${idx >= 0 ? idx + 1 : ''} jetzt öffnen →`.replace(/\s+/g, ' ');

  const wasOpen = state.bookUnlockModalOpen;
  state.bookUnlockModalOpen = true;
  modal.classList.remove('hidden');
  if (!wasOpen) {
    overlays?.openOverlay('book-unlock', {
      element: modal,
      autoFocus: true,
      onClose: () => {
        state.bookUnlockModalOpen = false;
        modal.classList.add('hidden');
        wakeSearchHud();
      }
    });
  }
  playCelebrationFanfare();
  vibrateFeedback([50, 40, 120]);
  launchUnlockConfetti(document.getElementById('book-unlock-confetti'));
  wakeSearchHud();
}

function closeBookUnlockModal({ fromHistory = false } = {}) {
  const modal = document.getElementById('book-unlock-modal');
  if (!modal || !state.bookUnlockModalOpen) {
    modal?.classList.add('hidden');
    return;
  }
  state.bookUnlockModalOpen = false;
  modal.classList.add('hidden');
  if (overlays?.isOpen('book-unlock')) {
    overlays.closeOverlay('book-unlock', { fromHistory, invokeOnClose: false });
  } else if (!fromHistory) {
    state.nav?.popFromUi();
  }
  wakeSearchHud();
}

function openIntroComicOverlay({ mode = 'replay', unlockBookId = '', fromSettings = false } = {}) {
  skipBookshelfBoot();
  const isPostTutorial = mode === 'post-tutorial';
  state.introComicMode = isPostTutorial ? 'post-tutorial' : 'replay';
  const panelUrls = Array.isArray(window.__OFFLINE_BUNDLE__?.introAssets) && window.__OFFLINE_BUNDLE__.introAssets.some(Boolean)
    ? window.__OFFLINE_BUNDLE__.introAssets
    : [1, 2, 3, 4].map((n) => `./assets/intro/panel-${n}.webp`);
  const markSeen = () => {
    try {
      getAppStorage().setItem(INTRO_SEEN_KEY, '1');
    } catch {
      // Storage optional
    }
  };
  let postTutorialDone = false;
  const finishPostTutorial = ({ fromHistory = false } = {}) => {
    if (postTutorialDone) return;
    postTutorialDone = true;
    markSeen();
    state.introComicHandle = null;
    state.introComicFinishPostTutorial = null;
    if (overlays?.isOpen('intro-comic')) {
      overlays.closeOverlay('intro-comic', { fromHistory: true, invokeOnClose: false });
    }
    state.freshUnlockBookId = unlockBookId || 'herr-niemand';
    cancelPendingBookReaderClose();
    state.bookReaderOpen = false;
    const readerEl = document.getElementById('book-reader-stage');
    readerEl?.classList.add('hidden');
    readerEl?.classList.remove('is-direct-open', 'is-closing');
    if (!fromHistory) {
      state.nav?.popToOverviewFromUi?.();
    }
    switchView('overview', { fromHistory: true, keepBookOpen: false });
    if (hub3dHandle && !hub3dPausedForSearch) {
      hub3dHandle.goToStation('shelf', { immediate: true });
      syncHub3dState();
      hub3dHandle.triggerBookUnlockFx?.(state.freshUnlockBookId);
    }
    playCelebrationFanfare();
    vibrateFeedback([50, 40, 120]);
    showToast('✨ Akte 01 freigeschaltet – zieh sie aus dem Regal!', 'success');
  };
  state.introComicFinishPostTutorial = isPostTutorial ? finishPostTutorial : null;

  const closeReplay = ({ fromHistory = false } = {}) => {
    markSeen();
    state.introComicHandle = null;
    state.introComicFinishPostTutorial = null;
    if (overlays?.isOpen('intro-comic')) {
      overlays.closeOverlay('intro-comic', { fromHistory, invokeOnClose: false });
    } else if (!fromHistory) {
      state.nav?.popFromUi();
    }
    wakeSearchHud();
  };

  const overlayOpts = {
    allowEscape: true,
    handleEscape: (e) => {
      e?.preventDefault?.();
      if (state.introComicHandle?.handleBackTap?.()) {
        if (isPostTutorial) finishPostTutorial({ fromHistory: false });
        else closeReplay({ fromHistory: false });
      }
    },
    onClose: () => {
      if (state.introComicHandle) {
        const h = state.introComicHandle;
        state.introComicHandle = null;
        h.close();
      }
    }
  };

  if (fromSettings && overlays?.isOpen('settings-popover')) {
    overlays.transitionOverlay('settings-popover', 'intro-comic', overlayOpts);
  } else {
    setSettingsOpen(false, { fromHistory: true });
    overlays?.openOverlay('intro-comic', overlayOpts);
  }

  state.introComicHandle = showIntroComic({
    panelUrls,
    voiceUrls: [1, 2, 3, 4].map((n) => `./assets/intro/voice-${n}.mp3`),
    soundEnabled: state.soundEnabled,
    mode: isPostTutorial ? 'post-tutorial' : 'replay',
    onToggleSound: () => {
      state.soundEnabled = !state.soundEnabled;
      updateSoundUi();
      return state.soundEnabled;
    },
    onFinish: () => {
      if (isPostTutorial) {
        finishPostTutorial({ fromHistory: false });
      } else {
        closeReplay({ fromHistory: false });
      }
    },
    onClose: () => {
      if (isPostTutorial) {
        finishPostTutorial({ fromHistory: false });
      } else {
        closeReplay({ fromHistory: false });
      }
    }
  });
}

function ensureTutorialCoach(scene, { force = false } = {}) {
  const slot = document.getElementById('tutorial-coach-slot');
  if (!slot) return;
  if (!scene?.isTutorial || state.inBossMode) {
    state.tutorialCoach?.destroy();
    return;
  }
  const doneBefore = (() => {
    try {
      return getAppStorage().getItem(TUTORIAL_COACH_DONE_KEY) === '1';
    } catch {
      return false;
    }
  })();
  const foundSet = new Set(state.foundByScene[scene.id] || []);
  const allFound = (scene.targets || []).length > 0 && scene.targets.every((t) => foundSet.has(t.id));
  if (!force && (doneBefore || allFound)) {
    state.tutorialCoach?.destroy();
    return;
  }
  const markCoachDone = () => {
    try {
      getAppStorage().setItem(TUTORIAL_COACH_DONE_KEY, '1');
    } catch {
      // Storage optional
    }
  };
  if (!state.tutorialCoach) {
    state.tutorialCoach = createTutorialCoach({
      containerEl: slot,
      onComplete: () => {
        markCoachDone();
        showToast('Tutorial abgeschlossen – viel Spaß beim Suchen!', 'success');
      },
      onSkip: () => {
        markCoachDone();
      }
    });
  }
  state.tutorialCoach.start({ startStep: 0 });
}

function switchView(viewName, { fromHistory = false, keepBookOpen = false } = {}) {
  const prevView = state.currentView;
  setSettingsOpen(false, { fromHistory: true });
  closeWorldIntroIfOpen({ silent: true, fromHistory: true });
  state.currentView = viewName;
  document.body.classList.toggle('in-search-view', viewName === 'search');
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.getElementById(`view-${viewName}`).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === viewName));

  if (viewName === 'overview') {
    stopTimer();
    teardownBossMode();
    state.viewer3d?.pause();
    state.tutorialCoach?.destroy();
    clearHudIdleTimer();
    clearActiveHint();
    document.getElementById('search-viewer-shell')?.classList.remove('hud-idle');
    document.getElementById('sidebar-backdrop')?.classList.add('hidden');
    if (hub3dHandle && hub3dPausedForSearch) {
      // Ensure hub3dPausedForSearch is cleared even before renderOverview runs
      resumeHub3dFromSearch({ keepBookOpen: Boolean(keepBookOpen && state.bookReaderOpen) });
    }
    if (!keepBookOpen && (state.bookReaderOpen || state.bookReaderClosing)) {
      cancelPendingBookReaderClose();
      state.bookReaderOpen = false;
      const readerEl = document.getElementById('book-reader-stage');
      readerEl?.classList.add('hidden');
      readerEl?.classList.remove('is-direct-open', 'is-closing');
    } else if (keepBookOpen && state.bookReaderOpen) {
      cancelPendingBookReaderClose();
      const spreads = getActiveBookSpreads();
      const targetSpread = spreads.findIndex((sp) => sp.type === 'scene' && sp.sceneIndex === state.currentSceneIdx);
      if (targetSpread >= 0) state.bookSpreadIdx = targetSpread;
      const readerEl = document.getElementById('book-reader-stage');
      readerEl?.classList.remove('hidden', 'is-closing');
    }
    if (!fromHistory && prevView === 'search') {
      if (state.bookReaderOpen) {
        state.nav?.replaceCurrent('book-open', { bookId: state.bookId });
      } else {
        state.nav?.popToOverviewFromUi?.();
      }
    }
    renderOverview();
  } else if (viewName === 'search') {
    cancelPendingBookReaderClose();
    if (hub3dHandle && !hub3dPausedForSearch) pauseHub3dForSearch();
    if (prevView !== 'search' && !fromHistory) {
      state.nav?.push('search', { sceneIdx: state.currentSceneIdx });
    }
    if (isCompactViewport()) setSidebarCollapsed(true, { fromHistory: true });
    else setSidebarCollapsed(false, { fromHistory: true });
    state.storyExpanded = false;
    applyStoryDrawerUi();
    requestAnimationFrame(() => {
      if (state.currentView !== 'search') return;
      state.viewer?.handleResize?.();
      syncFullscreenButtonVisibility();
    });
    openScene(state.currentSceneIdx);
    wakeSearchHud();
  } else if (viewName === 'editor' && state.studioMode) {
    stopTimer();
    teardownBossMode();
    state.viewer3d?.pause();
    clearHudIdleTimer();
    cancelPendingBookReaderClose();
    if (hub3dHandle) closeApartmentHub3D();
    state.bookReaderOpen = false;
    const readerEl = document.getElementById('book-reader-stage');
    readerEl?.classList.add('hidden');
    readerEl?.classList.remove('is-direct-open', 'is-closing');
    document.getElementById('sidebar-backdrop')?.classList.add('hidden');
    if (state.editor) state.editor.load(state.bookId, state.config, state.currentSceneIdx);
  }
}

function computeBookStoredProgress(bookMeta) {
  if (!bookMeta?.id) return { found: 0, total: 0, pct: 0, isComplete: false };
  if (bookMeta.id === state.bookId && state.config?.scenes) {
    const p = computeMainProgress(state.config.scenes, state.foundByScene);
    const pct = p.total > 0 ? Math.round((p.found / p.total) * 100) : 0;
    return { found: p.found, total: p.total, pct, isComplete: p.total > 0 && p.found >= p.total };
  }
  const stored = readJsonStorage(`wimmelbuch-progress:${bookMeta.id}`, {});
  return computeBookCompletion(bookMeta, stored);
}

function getEffectiveSceneTargets(scene, foundSet) {
  if (!scene) return [];
  if (state.showSolutions || (state.qaEnabled && state.qaShowFrames)) {
    return scene.targets || [];
  }
  return getUnlockedSceneTargets(scene, foundSet);
}

function updateLootInventoryUi() {
  const btn = document.getElementById('btn-loot-inventory');
  const countEl = document.getElementById('btn-loot-inventory-count');
  const trophies = listCollectedLootTrophies(state.lootInventory);
  const inSeason2 = getBookSeason(state.config) >= 2 || getBookSeason(state.books?.find((b) => b.id === state.bookId)) >= 2;
  if (btn) btn.classList.toggle('hidden', !inSeason2 && trophies.length === 0);
  if (countEl) countEl.textContent = String(trophies.length);
}

function resolveLootThumbUrl(trophyId) {
  if (!isQaAllowed() || !trophyId) return '';
  const rel = `./assets/trophies/s2/${encodeURIComponent(String(trophyId))}.webp`;
  if (state.staticMultiBook) {
    const hash = state.mediaVersions?.[rel];
    return hash ? withAssetVersion(rel, hash) : '';
  }
  return rel;
}

function openLootInventoryModal() {
  const modal = document.getElementById('loot-inventory-modal');
  const list = document.getElementById('loot-inventory-list');
  const summary = document.getElementById('loot-inventory-summary');
  if (!modal || !list) return;
  const trophies = listCollectedLootTrophies(state.lootInventory);
  if (summary) {
    summary.textContent = trophies.length
      ? `${trophies.length} ${trophies.length === 1 ? 'Müll-Trophäe' : 'Müll-Trophäen'} gesammelt · Gesamtwert: 0,00 €.`
      : 'Sammle versteckte Legendäre Lootboxen in den Gaming-Welten, um absurde Müll-Trophäen freizuschalten.';
  }
  if (!trophies.length) {
    list.innerHTML = '<div class="loot-inventory-empty">Noch keine Lootbox geöffnet. Halt in Staffel 2 die Augen offen! 🎁</div>';
  } else {
    list.innerHTML = trophies.map((t) => {
      const thumbUrl = resolveLootThumbUrl(t.id);
      const mediaHtml = thumbUrl
        ? `<img class="loot-trophy-thumb" src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(t.name)}" loading="lazy" decoding="async" data-loot-fallback="1"><span class="loot-trophy-emoji is-thumb-fallback hidden" aria-hidden="true">${escapeHtml(t.emoji || '🎁')}</span>`
        : `<span class="loot-trophy-emoji" aria-hidden="true">${escapeHtml(t.emoji || '🎁')}</span>`;
      return `
      <div class="loot-trophy-card">
        ${mediaHtml}
        <strong class="loot-trophy-name">${escapeHtml(t.name)}</strong>
        <span class="loot-trophy-rarity">${escapeHtml(t.rarity || 'Legendär (wertlos)')}</span>
        <p class="loot-trophy-flavor">${escapeHtml(t.flavor || '')}</p>
        ${t.worldTitle ? `<span class="loot-trophy-world">${escapeHtml(t.worldTitle)}</span>` : ''}
      </div>
    `;
    }).join('');
    list.querySelectorAll('img[data-loot-fallback="1"]').forEach((img) => {
      img.addEventListener('error', () => {
        img.classList.add('hidden');
        img.nextElementSibling?.classList.remove('hidden');
      }, { once: true });
    });
  }
  modal.classList.remove('hidden');
  state.lootModalOpen = true;
  const overlayOpts = {
    element: modal,
    autoFocus: true,
    onClose: () => {
      modal.classList.add('hidden');
      state.lootModalOpen = false;
      wakeSearchHud();
    }
  };
  if (overlays?.isOpen('settings-popover')) {
    overlays.transitionOverlay('settings-popover', 'loot-modal', overlayOpts);
  } else {
    setSettingsOpen(false, { fromHistory: true });
    overlays?.openOverlay('loot-modal', overlayOpts);
  }
}

function closeLootInventoryModal({ fromHistory = false } = {}) {
  const modal = document.getElementById('loot-inventory-modal');
  if (!modal || !state.lootModalOpen) return;
  modal.classList.add('hidden');
  state.lootModalOpen = false;
  if (overlays?.isOpen('loot-modal')) {
    overlays.closeOverlay('loot-modal', { fromHistory, invokeOnClose: false });
  } else if (!fromHistory) {
    state.nav?.popFromUi();
  }
  wakeSearchHud();
}

function openLootboxReveal(entry, { onAfterClose = null } = {}) {
  if (!entry) {
    if (typeof onAfterClose === 'function') onAfterClose();
    return;
  }
  closeLootboxReveal({ fromHistory: true });
  let closedByNav = false;
  let afterCalled = false;
  let wrapper = null;
  const finishAfter = () => {
    if (afterCalled) return;
    afterCalled = true;
    if (typeof onAfterClose === 'function') onAfterClose();
  };
  const handle = showLootboxRevealOverlay(entry, {
    thumbUrl: resolveLootThumbUrl(entry.id),
    onClose: () => {
      if (state.lootRevealHandle === wrapper) state.lootRevealHandle = null;
      if (overlays?.isOpen?.('loot-reveal')) {
        overlays.closeOverlay('loot-reveal', { fromHistory: closedByNav, invokeOnClose: false });
      } else if (!closedByNav) {
        state.nav?.popFromUi();
      }
      wakeSearchHud();
      finishAfter();
    }
  });
  wrapper = {
    close: () => handle.close(),
    closeFromHistory: () => {
      closedByNav = true;
      handle.close();
    }
  };
  state.lootRevealHandle = wrapper;
  overlays?.openOverlay?.('loot-reveal', {
    allowEscape: true,
    onClose: () => {
      closedByNav = true;
      if (state.lootRevealHandle === wrapper) state.lootRevealHandle = null;
      handle.close({ silent: true });
      wakeSearchHud();
      finishAfter();
    }
  });
  wakeSearchHud();
}

function closeLootboxReveal({ fromHistory = false } = {}) {
  if (!state.lootRevealHandle) return;
  const h = state.lootRevealHandle;
  state.lootRevealHandle = null;
  if (fromHistory) {
    h.closeFromHistory();
  } else {
    h.close();
  }
  wakeSearchHud();
}

function getShelfBooksList() {
  if (Array.isArray(state.books) && state.books.length > 0) return state.books;
  if (!state.config) return [];
  const mainScenes = getMainScenes();
  const totalTargets = mainScenes.reduce((acc, s) => acc + (s.targets?.length || 0), 0);
  return [{
    id: state.bookId,
    season: getBookSeason(state.config),
    seasonTitle: state.config.meta?.seasonTitle || '',
    order: Number.isFinite(Number(state.config.meta?.order)) ? Number(state.config.meta.order) : 1,
    isTutorial: Boolean(state.config.meta?.isTutorial),
    title: state.config.meta?.title || state.bookId,
    spineTitle: state.config.cover?.spineTitle || state.config.meta?.title || state.bookId,
    spineTag: state.config.cover?.spineTag || '',
    primaryColor: state.config.theme?.primaryColor || '#881337',
    accentColor: state.config.theme?.accentColor || '#D97706',
    paperColor: state.config.theme?.paperColor || '#FAF8F3',
    devOnly: Boolean(state.config.meta?.devOnly),
    sceneCount: mainScenes.length,
    totalTargets,
    scenes: mainScenes.map((s) => ({ id: s.id }))
  }];
}

function readRoomTourSettings() {
  settingsBackup?.readRoomTourSettings();
}

function updateRoomTourSettingsUi() {
  settingsBackup?.updateRoomTourSettingsUi();
}

function markRoomTourPlayedThisSession() {
  try {
    getAppSessionStorage().setItem(ROOM_TOUR_PLAYED_SESSION_KEY, '1');
  } catch {
    // sessionStorage optional
  }
}

function hasPlayedRoomTourThisSession() {
  try {
    return getAppSessionStorage().getItem(ROOM_TOUR_PLAYED_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function hasRoomTourDeepLink() {
  try {
    const params = new URLSearchParams(window.location.search);
    return Boolean(
      params.get('book') ||
      params.get('scene') ||
      params.get('qa') === '1'
    );
  } catch {
    return false;
  }
}

function ensureRoomDoor() {
  if (state.roomDoor) return state.roomDoor;
  state.roomDoor = createRoomDoorController({
    doorScreenEl: document.getElementById('room-door-screen'),
    doorPosterEl: document.getElementById('room-door-poster'),
    enterBtnEl: document.getElementById('btn-room-enter'),
    directBtnEl: document.getElementById('btn-room-enter-direct'),
    loaderEl: document.getElementById('room-door-loader'),
    progressTrackEl: document.getElementById('room-door-progress-track'),
    progressFillEl: document.getElementById('room-door-progress-fill'),
    progressLabelEl: document.getElementById('room-door-loader-label'),
    progressPctEl: document.getElementById('room-door-loader-pct'),
    onUnlockMedia: () => {
      unlockStoryAudio();
      requestAppFullscreen();
      markRoomTourPlayedThisSession();
    },
    onEnterRequest: () => {
      if (state.hub3dReady && hub3dHandle) {
        state.roomTourWaitingForDoor = false;
        hub3dHandle.startIntro?.();
        state.roomDoor.crossfadeOut({ durationMs: 280 });
        clearHub3dBootClasses();
      } else {
        state.roomDoor.setWaitingState('enter');
      }
    },
    onDirectRequest: () => {
      if (state.hub3dReady && hub3dHandle) {
        state.roomTourWaitingForDoor = false;
        hub3dHandle.enterHubImmediate?.();
        state.roomDoor.crossfadeOut({ durationMs: 280 });
        clearHub3dBootClasses();
      } else {
        state.roomDoor.setWaitingState('direct');
      }
    }
  });
  return state.roomDoor;
}

function getBookshelfBootDom() {
  return {
    overviewEl: document.getElementById('view-overview'),
    cabinetEl: document.getElementById('bookshelf-cabinet')
  };
}

function syncBookshelfCoverLayout() {
  const overviewEl = document.getElementById('view-overview');
  const cabinetEl = document.getElementById('bookshelf-cabinet');
  if (!overviewEl || !cabinetEl) return;
  const layout = computeBookshelfCoverLayout({
    viewportW: window.innerWidth || 1280,
    viewportH: window.innerHeight || 720,
    isDevChannel: document.body.classList.contains('is-dev-channel')
  });
  overviewEl.classList.toggle('is-cover-locked', layout.useCoverLock);
  overviewEl.style.setProperty('--shelf-cover-w', `${layout.width}px`);
  if (layout.useCoverLock) {
    overviewEl.style.setProperty('--shelf-cover-left', `${layout.left}px`);
    overviewEl.style.setProperty('--shelf-cover-top', `${layout.top}px`);
    overviewEl.style.setProperty('--shelf-cover-h', `${layout.height}px`);
    overviewEl.style.setProperty('--shelf-leg-h', `${layout.legHeight}px`);
  } else {
    overviewEl.style.removeProperty('--shelf-cover-left');
    overviewEl.style.removeProperty('--shelf-cover-top');
    overviewEl.style.removeProperty('--shelf-cover-h');
    overviewEl.style.removeProperty('--shelf-leg-h');
  }
}

function ensureBookshelfBoot() {
  if (state.bookshelfBoot) return state.bookshelfBoot;
  const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  state.bookshelfBoot = createBookshelfBootController({
    durationMs: 1100,
    reducedMotion,
    instant: Boolean(window.__OFFLINE_BUNDLE__)
  });
  return state.bookshelfBoot;
}

function queueUnlockAnimation(bookIds = []) {
  const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  if (reducedMotion) return;
  for (const rawId of bookIds) {
    const bookId = String(rawId || '');
    if (!bookId) continue;
    state.unlockingBookIds.add(bookId);
    const prevTimer = state.unlockAnimTimers.get(bookId);
    if (prevTimer) window.clearTimeout(prevTimer);
    const timer = window.setTimeout(() => {
      state.unlockingBookIds.delete(bookId);
      state.unlockAnimTimers.delete(bookId);
      document.querySelectorAll('#bookshelf-tiers .book-spine').forEach((el) => {
        if (el.dataset.bookId === bookId) {
          el.classList.remove('is-unlocking');
          el.querySelector('.book-spine-unlock-fx')?.remove();
        }
      });
    }, 1050);
    state.unlockAnimTimers.set(bookId, timer);
  }
}

function hideBootSkipHint() {
  if (state.bootSkipHintTimer) {
    window.clearTimeout(state.bootSkipHintTimer);
    state.bootSkipHintTimer = 0;
  }
  state.bootSkipGuard?.reset();
  document.getElementById('boot-skip-hint')?.classList.add('hidden');
}

function skipBookshelfBoot({ fromUserTap = false } = {}) {
  hideBootSkipHint();
  state.bookshelfBoot?.skip(getBookshelfBootDom());
  if (fromUserTap) {
    overlays?.suppressNextClick(350);
  }
}

function getReaderSinglePageMode() {
  return isSinglePageReaderViewport({
    width: window.innerWidth || 1280,
    height: window.innerHeight || 720
  });
}

function getActiveBookSpreads(singlePage = getReaderSinglePageMode()) {
  return buildBookPages(state.config, {
    bossScene: state.bossScene,
    bossUnlocked: state.bossUnlocked,
    singlePage
  });
}

function renderCurrentBookReader() {
  const stageEl = document.getElementById('book-reader-stage');
  if (!stageEl || !state.config) return;
  const singlePage = getReaderSinglePageMode();
  state.bookReaderSinglePage = singlePage;
  const spreads = getActiveBookSpreads(singlePage);
  state.bookSpreadIdx = clampSpreadIndex(state.bookSpreadIdx, spreads.length);
  const victorious = readBossStorage(BOSS_VICTORY_PREFIX) === '1';
  const bestMs = Number(readBossStorage(BOSS_BEST_TIME_PREFIX) || 0);
  const bossBestText = victorious && Number.isFinite(bestMs) && bestMs > 0 ? formatBossDuration(bestMs) : '';

  renderBookReaderContent({
    stageEl,
    config: state.config,
    spreads,
    spreadIdx: state.bookSpreadIdx,
    singlePage,
    foundByScene: state.foundByScene,
    badgesByScene: state.badgesByScene,
    selectedCharId: state.selectedCharId,
    qaReviewed: state.qaReviewed,
    qaEnabled: Boolean(state.qaEnabled && qaMod),
    getReviewKey: qaMod ? (sceneId) => qaMod.getSceneReviewKey(state.bookId, sceneId) : null,
    bossUnlocked: state.bossUnlocked,
    bossVictorious: victorious,
    bossBestText,
    resumeInfo: getResumeTargetScene(),
    assetUrl,
    onOpenSpread: (nextIdx, direction) => turnBookSpread(nextIdx, direction),
    onClose: () => closeBookReader(),
    onOpenScene: (sceneIdx) => {
      unlockStoryAudio();
      enterSearchFullscreen();
      state.currentSceneIdx = sceneIdx;
      switchView('search');
    },
    onSelectChar: (charId) => {
      state.selectedCharId = state.selectedCharId === charId ? null : charId;
      renderCurrentBookReader();
    },
    onThermosTap: () => {
      if (!state.bossScene) return;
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
    },
    onStartBoss: () => {
      enterSearchFullscreen();
      startBossBattle();
    },
    onReplayBossIntro: () => triggerBossIntro(),
    onShowBossCert: async ({ replaceNav = false } = {}) => {
      const mod = await loadBossModule();
      const { total } = computeMainProgress(state.config?.scenes, state.foundByScene);
      const certOverlayOpts = {
        allowEscape: true,
        onClose: ({ transitioningTo = null } = {}) => {
          if (state.bossVictoryHandle) {
            const h = state.bossVictoryHandle;
            state.bossVictoryHandle = null;
            h.close();
          }
          if (transitioningTo) return;
          if (state.currentView === 'search') {
            state.nav?.popToOverviewFromUi?.();
            switchView('overview', { fromHistory: true, keepBookOpen: false });
          }
        }
      };
      if (replaceNav) {
        overlays?.closeOverlay?.('boss-victory', { fromHistory: true, invokeOnClose: false });
        overlays?.openOverlay?.('boss-victory', { ...certOverlayOpts, replaceNav: true });
      } else {
        overlays?.openOverlay?.('boss-victory', certOverlayOpts);
      }
      state.bossVictoryHandle = mod.showBossVictoryOverlay({
        elapsedMs: bestMs || 0,
        bestMs: bestMs || 0,
        isNewRecord: false,
        totalMainTargets: total || 106,
        soundEnabled: state.soundEnabled,
        onReplayFight: () => {
          state.bossVictoryHandle = null;
          overlays?.closeOverlay?.('boss-victory', { fromHistory: true, invokeOnClose: false });
          enterSearchFullscreen();
          startBossBattle({ replaceNav: true });
        },
        onReplayIntro: () => {
          state.bossVictoryHandle = null;
          triggerBossIntro({ replaceNav: true });
        },
        onBackOverview: () => {
          state.bossVictoryHandle = null;
          overlays?.closeOverlay?.('boss-victory', { fromHistory: true, invokeOnClose: false });
          state.nav?.popToOverviewFromUi?.();
          switchView('overview', { fromHistory: true, keepBookOpen: false });
        }
      });
    }
  });
}

function cancelPendingBookReaderClose() {
  if (state.bookReaderCloseTimer) {
    window.clearTimeout(state.bookReaderCloseTimer);
    state.bookReaderCloseTimer = 0;
  }
  state.bookReaderClosing = false;
  const stageEl = document.getElementById('book-reader-stage');
  stageEl?.classList.remove('is-closing');
}

function restoreBookReaderTriggerFocus(prevTrigger) {
  if (prevTrigger && prevTrigger.isConnected !== false) {
    try {
      prevTrigger.focus?.({ preventScroll: true });
    } catch {
      // Focus restore optional
    }
  }
}

function openBookReader({ spreadIdx = 0, fromHistory = false, triggerEl = null, fromSitVideo = false } = {}) {
  if (!state.config) return;
  cancelPendingBookReaderClose();
  skipBookshelfBoot();
  const wasOpen = state.bookReaderOpen;
  if (!wasOpen) {
    state.bookReaderTriggerEl = triggerEl || (document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
  }
  state.bookReaderOpen = true;
  const spreads = getActiveBookSpreads();
  state.bookSpreadIdx = clampSpreadIndex(spreadIdx, spreads.length);
  const stageEl = document.getElementById('book-reader-stage');
  stageEl?.classList.toggle('is-direct-open', !fromSitVideo);
  stageEl?.classList.toggle('is-hub3d-backdrop', Boolean(hub3dHandle && !hub3dPausedForSearch));
  stageEl?.classList.remove('hidden');
  renderCurrentBookReader();
  syncHub3dBodyClasses();
  if (!wasOpen) {
    const closeBtn = document.getElementById('btn-close-book-reader');
    closeBtn?.focus?.({ preventScroll: true });
  }
  if (!fromHistory && !wasOpen) {
    state.nav?.push('book-open', { bookId: state.bookId });
  }
}

function closeBookReader({ fromHistory = false, instant = false } = {}) {
  const stageEl = document.getElementById('book-reader-stage');
  const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  if (instant || fromHistory) {
    if (!state.bookReaderOpen && !state.bookReaderClosing) return;
    const wasOpen = state.bookReaderOpen;
    cancelPendingBookReaderClose();
    state.bookReaderOpen = false;
    stageEl?.classList.add('hidden');
    stageEl?.classList.remove('is-direct-open', 'is-closing', 'is-hub3d-backdrop');
    syncHub3dBodyClasses();
    const prevTrigger = state.bookReaderTriggerEl;
    state.bookReaderTriggerEl = null;
    if (!instant && hub3dHandle && !hub3dPausedForSearch) {
      hub3dHandle.goToStation('shelf', {
        immediate: !state.sitAnimEnabled || reducedMotion,
        onArrive: () => {
          syncHub3dState();
          if (state.freshUnlockBookId) hub3dHandle?.triggerBookUnlockFx?.(state.freshUnlockBookId);
        }
      });
      syncHub3dState();
    }
    restoreBookReaderTriggerFocus(prevTrigger);
    if (!fromHistory && wasOpen) {
      state.nav?.popFromUi();
    }
    return;
  }

  if (!state.bookReaderOpen || state.bookReaderClosing) return;
  state.bookReaderOpen = false;
  state.bookReaderClosing = true;
  const prevTrigger = state.bookReaderTriggerEl;
  state.bookReaderTriggerEl = null;
  state.nav?.popFromUi();

  // Im 3D-Wohnzimmer-Hub fährt die Kamera live zurück ans 3D-Regal
  if (hub3dHandle && !hub3dPausedForSearch) {
    cancelPendingBookReaderClose();
    stageEl?.classList.add('hidden');
    stageEl?.classList.remove('is-direct-open', 'is-closing', 'is-hub3d-backdrop');
    syncHub3dBodyClasses();
    hub3dHandle.goToStation('shelf', {
      immediate: !state.sitAnimEnabled || reducedMotion,
      onArrive: () => {
        syncHub3dState();
        if (state.freshUnlockBookId) hub3dHandle?.triggerBookUnlockFx?.(state.freshUnlockBookId);
      }
    });
    syncHub3dState();
    restoreBookReaderTriggerFocus(prevTrigger);
    return;
  }

  const finalizeClose = () => {
    cancelPendingBookReaderClose();
    stageEl?.classList.add('hidden');
    stageEl?.classList.remove('is-direct-open', 'is-closing');
    restoreBookReaderTriggerFocus(prevTrigger);
  };

  if (reducedMotion || !stageEl) {
    finalizeClose();
    return;
  }

  stageEl.classList.remove('is-direct-open');
  stageEl.classList.add('is-closing');
  state.bookReaderCloseTimer = window.setTimeout(() => finalizeClose(), 220);
}

function turnBookSpread(nextIdx, direction = 'forward') {
  const spreads = getActiveBookSpreads();
  const clamped = clampSpreadIndex(nextIdx, spreads.length);
  if (clamped === state.bookSpreadIdx) return;
  const dir = direction || (clamped > state.bookSpreadIdx ? 'forward' : 'backward');
  state.bookSpreadIdx = clamped;
  const stageEl = document.getElementById('book-reader-stage');
  triggerBookPageTurnFx(stageEl, dir);
  renderCurrentBookReader();
}

function renderBooksShelf() {
  const tiersEl = document.getElementById('bookshelf-tiers');
  if (!tiersEl) return;
  syncBookshelfCoverLayout();
  const shelfBooks = getShelfBooksList();
  recomputeBookUnlocks({ persistNewlyEarned: false });
  const currentLocked = new Set(
    shelfBooks
      .filter((b) => b?.id && state.bookUnlockMap[b.id]?.unlocked === false)
      .map((b) => b.id)
  );
  const newlyUnlockedIds = [];
  if (state.prevLockedBookIds instanceof Set) {
    for (const prevId of state.prevLockedBookIds) {
      if (!currentLocked.has(prevId)) newlyUnlockedIds.push(prevId);
    }
  }
  if (state.freshUnlockBookId && state.freshUnlockBookId !== state.animatedFreshUnlockId && !currentLocked.has(state.freshUnlockBookId)) {
    state.animatedFreshUnlockId = state.freshUnlockBookId;
    if (!newlyUnlockedIds.includes(state.freshUnlockBookId)) {
      newlyUnlockedIds.push(state.freshUnlockBookId);
    }
  }
  state.prevLockedBookIds = currentLocked;
  if (newlyUnlockedIds.length > 0) {
    queueUnlockAnimation(newlyUnlockedIds);
  }
  const tutorialMeta = shelfBooks.find((b) => b.id === 'herr-niemand-tutorial');
  const tutorialProg = tutorialMeta ? computeBookStoredProgress(tutorialMeta) : null;
  const starterBookId = tutorialMeta
    && state.bookUnlockMap['herr-niemand-tutorial']?.unlocked !== false
    && state.bookUnlockMap['herr-niemand']?.unlocked === false
    && (tutorialProg?.found || 0) === 0
    ? 'herr-niemand-tutorial'
    : '';

  renderBookshelfCabinet(tiersEl, {
    books: shelfBooks,
    activeBookId: state.bookId,
    starterBookId,
    freshUnlockBookId: state.freshUnlockBookId,
    unlockingBookIds: state.unlockingBookIds,
    unlockMap: state.bookUnlockMap,
    getBookProgress: (b) => computeBookStoredProgress(b),
    hasBookUpdate: (b) => state.whatsNewItems.some((w) => w.bookId === b.id)
      || (b.id === state.bookId && Object.keys(state.badgesByScene || {}).length > 0),
    onLockedTap: (b, unlockInfo) => {
      vibrateFeedback([30, 40, 30]);
      const freeplayHint = isQaAllowed() ? ' – oder aktiviere den Freispiel-Modus unter ⚙️.' : '.';
      showToast(
        unlockInfo.requiresBoss
          ? `🔒 Besiege erst den geheimen Endboss in „${unlockInfo.requiresBookTitle}“${freeplayHint}`
          : `🔒 Erst „${unlockInfo.requiresBookTitle}“ zu 100 % abschließen (${unlockInfo.requiresFound}/${unlockInfo.requiresTotal})${freeplayHint}`,
        'info'
      );
    },
    onSelectBook: async (b) => {
      if (state.bookReaderClosing) return;
      skipBookshelfBoot();
      if (state.freshUnlockBookId && b.id === state.freshUnlockBookId) {
        state.freshUnlockBookId = '';
        renderBooksShelf();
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
        : Promise.resolve();

      try {
        await loadPromise;
      } catch (err) {
        showToast(`Buch konnte nicht geladen werden: ${err?.message || err}`, 'error');
        return;
      }
      openBookReader({ spreadIdx: 0 });
    }
  });
}

function renderOverview() {
  const cfg = state.config;
  if (!cfg) return;
  applyTheme();
  document.title = cfg.meta.title;
  document.getElementById('topbar-title').textContent = cfg.meta.title;

  renderBooksShelf();
  renderWhatsNewPanel();
  if (state.bookReaderOpen) {
    renderCurrentBookReader();
  }
  updateGlobalProgress();

  if (hub3dHandle || state.hub3dOpening) {
    syncHub3dState();
    return;
  }

  const boot = ensureBookshelfBoot();
  if (
    !state.roomTourWaitingForDoor
    && !state.introComicHandle
    && !state.bookReaderOpen
    && !boot.isRunning()
  ) {
    boot.start({
      ...getBookshelfBootDom(),
      onComplete: () => hideBootSkipHint()
    });
  }
  clearHub3dBootClasses();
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

async function ensureViewer3D() {
  if (state.viewer3d) return state.viewer3d;
  const host = document.getElementById('search-viewer-3d');
  if (!host) return null;
  const { SceneViewer3D } = await import('./viewer-3d.js');
  state.viewer3d = new SceneViewer3D(host, {
    onTargetHit: handleTargetHit,
    onZoomChange: (pct) => {
      const readout = document.getElementById('zoom-readout');
      if (readout) readout.textContent = `${pct}%`;
    },
    onUserActivity: () => wakeSearchHud()
  });
  return state.viewer3d;
}

function activateViewerMode(is3d) {
  state.is3dScene = Boolean(is3d);
  document.getElementById('search-viewer')?.classList.toggle('hidden', state.is3dScene);
  document.getElementById('search-viewer-3d')?.classList.toggle('hidden', !state.is3dScene);
  document.getElementById('viewer-3d-zones')?.classList.toggle('hidden', !state.is3dScene);
  document.getElementById('search-viewer-shell')?.classList.toggle('is-3d-scene', state.is3dScene);
  if (state.is3dScene && state.viewer3d) {
    state.viewer = state.viewer3d;
    state.viewer3d.resume();
  } else {
    state.viewer3d?.pause();
    if (state.viewer2d) state.viewer = state.viewer2d;
  }
}

async function openScene(idx, { skipResetPrompt = false, skipIntro = false } = {}) {
  const mySeq = ++state.sceneLoadSeq;
  unlockStoryAudio();
  const scenes = getMainScenes();
  if (!scenes.length) return;
  closeWorldIntroIfOpen({ silent: true, fromHistory: true });
  if (state.inBossMode) {
    teardownBossMode();
  }
  state.currentSceneIdx = Math.max(0, Math.min(scenes.length - 1, idx));
  const scene = scenes[state.currentSceneIdx];

  try {
    getAppStorage().setItem(lastSceneStorageKey(state.bookId), scene.id);
  } catch {
    // Storage optional
  }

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
  clearActiveHint();
  state.storyExpanded = false;
  applyStoryDrawerUi();
  const solBtn = document.getElementById('btn-toggle-solutions');
  if (solBtn) solBtn.textContent = '👁 Alle Lösungen zeigen';
  document.getElementById('scene-complete-banner').classList.add('hidden');
  wakeSearchHud();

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
  document.getElementById('scene-diff-label').textContent = stripLeadingStars(scene.difficultyLabel || '');
  document.getElementById('scene-story').textContent = scene.story || '';
  const hasVoiceIntro = Boolean(scene.storyIntro?.lines?.length);
  document.getElementById('btn-replay-story-intro')?.classList.toggle('hidden', !hasVoiceIntro);
  document.getElementById('btn-drawer-replay-intro')?.classList.toggle('hidden', !hasVoiceIntro);

  document.getElementById('btn-prev-scene').disabled = state.currentSceneIdx <= 0;
  document.getElementById('btn-next-scene').disabled = state.currentSceneIdx >= scenes.length - 1;

  const foundSet = new Set(state.foundByScene[scene.id] || []);
  renderTargetChecklist(scene, foundSet);

  if (!skipResetPrompt) {
    checkAndPromptChangedScenes(scene.id);
  }

  const is3d = scene.type === '3d-glb' && Boolean(scene.glb);
  if (is3d) {
    try {
      const viewer3d = await ensureViewer3D();
      if (!viewer3d) throw new Error('3D-Container fehlt.');
      activateViewerMode(true);
      await viewer3d.setScene(sceneAssetUrl(scene.glb, scene), getEffectiveSceneTargets(scene, foundSet), {
        foundIds: foundSet,
        showAllSolutions: false,
        getColor: getColorForTarget,
        zones: scene.cameraZones || [],
        zonesEl: document.getElementById('viewer-3d-zones'),
        isDev: isQaAllowed()
      });
      viewer3d.setShowFoundMarkers?.(state.showFoundMarkers);
    } catch (err) {
      console.error('3D-Viewer-Fehler:', err);
      activateViewerMode(false);
      showToast('3D-Welt konnte nicht geladen werden.', 'error');
    }
  } else {
    activateViewerMode(false);
    const resolvedTiles = scene.tiles?.items?.length
      ? { ...scene.tiles, items: scene.tiles.items.map((p) => sceneAssetUrl(p, scene)) }
      : null;

    try {
      await state.viewer.setScene(assetUrl(scene.thumb || scene.image), getEffectiveSceneTargets(scene, foundSet), {
        foundIds: foundSet,
        showAllSolutions: false,
        getColor: getColorForTarget,
        tiles: resolvedTiles
      });
      state.viewer.setShowFoundMarkers?.(state.showFoundMarkers);
    } catch {
      const offlineMsg = typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'Du bist offline – diese Welt wurde noch nicht in voller Auflösung gespeichert.'
        : 'Szenenbild konnte nicht geladen werden.';
      showToast(offlineMsg, 'error');
    }
  }

  if (mySeq !== state.sceneLoadSeq || state.currentView !== 'search' || state.inBossMode) return;

  const allDone = scene.targets.length > 0 && scene.targets.every((t) => foundSet.has(t.id));
  const afterSceneReady = () => {
    if (allDone) {
      stopTimer();
      document.getElementById('scene-complete-banner').classList.remove('hidden');
      document.getElementById('complete-stats').textContent = 'Du hast hier bereits alle Ziele entdeckt!';
      const nextBtn = document.getElementById('btn-complete-next');
      if (nextBtn) {
        nextBtn.textContent = state.currentSceneIdx < getMainScenes().length - 1 ? 'Nächste Szene →' : 'Zur Übersicht';
      }
    } else {
      startTimer();
    }
    ensureTutorialCoach(scene);
    syncQaUi();
  };

  if (
    hasVoiceIntro &&
    !skipIntro &&
    !state.resetModalOpen &&
    !window.__OFFLINE_BUNDLE__ &&
    !hasSeenWorldIntro(state.seenIntros, state.bookId, scene.id)
  ) {
    stopTimer();
    state.elapsedSeconds = 0;
    const timerEl = document.getElementById('scene-timer');
    if (timerEl) timerEl.textContent = '⏱ 00:00';
    openWorldIntroForScene(scene, { onDone: afterSceneReady, markSeen: true });
  } else {
    afterSceneReady();
  }
}

function renderTargetChecklist(scene, foundSet) {
  const list = document.getElementById('targets-list');
  list.innerHTML = '';
  const charMap = new Map((state.config.characters || []).map((c) => [c.id, c]));

  const targets = scene.targets || [];
  list.classList.toggle('is-dense', targets.length >= 11);

  const foundCount = targets.filter((t) => foundSet.has(t.id)).length;
  const openCount = Math.max(0, targets.length - foundCount);

  const filterOpenBtn = document.getElementById('filter-open');
  const filterAllBtn = document.getElementById('filter-all');
  if (filterOpenBtn) {
    filterOpenBtn.textContent = `Offen (${openCount})`;
    filterOpenBtn.classList.toggle('active', state.targetFilter === 'open');
    filterOpenBtn.setAttribute('aria-selected', state.targetFilter === 'open' ? 'true' : 'false');
  }
  if (filterAllBtn) {
    filterAllBtn.textContent = `Alle (${targets.length})`;
    filterAllBtn.classList.toggle('active', state.targetFilter === 'all');
    filterAllBtn.setAttribute('aria-selected', state.targetFilter === 'all' ? 'true' : 'false');
  }

  const ordered = [
    ...targets.filter((t) => !foundSet.has(t.id)),
    ...(state.targetFilter === 'open' ? [] : targets.filter((t) => foundSet.has(t.id)))
  ];

  if (state.targetFilter === 'open' && ordered.length === 0 && targets.length > 0) {
    const empty = document.createElement('div');
    empty.className = 'targets-empty-note';
    empty.textContent = '🎉 Alle Suchziele in dieser Szene gefunden!';
    list.appendChild(empty);
  }

  for (const t of ordered) {
    const isFound = foundSet.has(t.id);
    const isLockedChain = !isFound && !isTargetChainUnlocked(t, foundSet);
    const ch = t.characterId ? charMap.get(t.characterId) : null;
    const avatarRel = t.avatar || ch?.avatar;
    const color = getColorForTarget(t);
    const stage = state.hintStages[t.id] || 0;

    if (isLockedChain) {
      const reqTarget = targets.find((x) => x.id === t.requiresTargetId);
      const lockedItem = document.createElement('div');
      lockedItem.className = 'target-item is-chain-locked';
      lockedItem.dataset.targetId = t.id;
      lockedItem.innerHTML = `
        <div class="target-icon" style="border-color:rgba(168,85,247,0.55)">🔒</div>
        <div class="target-info">
          <span class="target-name">${escapeHtml(t.lockedLabel || 'Bonus-Suchkette')}</span>
          <span class="target-status">Finde zuerst „${escapeHtml(reqTarget?.label || 'Hinweis')}“</span>
        </div>
      `;
      list.appendChild(lockedItem);
      continue;
    }

    const item = document.createElement('div');
    item.className = `target-item ${isFound ? 'found' : ''}`;
    item.dataset.targetId = t.id;
    item.innerHTML = `
      <div class="target-icon" style="border-color:${escapeHtml(isFound ? '#16A34A' : color)}">
        ${avatarRel ? `<img src="${escapeHtml(assetUrl(avatarRel))}" alt="${escapeHtml(t.label)}">` : (t.tier === 'micro' ? '🔬' : '🔎')}
      </div>
      <div class="target-info">
        <span class="target-name">${escapeHtml(t.label)}${t.tier === 'micro' ? '<span class="target-tier-pill">Mikro</span>' : ''}</span>
        ${t.variantNote ? `<span class="target-variant">${escapeHtml(t.variantNote)}</span>` : ''}
        <span class="target-status">${isFound ? '✓ Gefunden! (Tippen zum Hinzoomen)' : (stage > 0 ? `Tipp ${stage}/3 aktiv` : 'Noch versteckt')}</span>
      </div>
      ${!isFound ? `<button class="hint-btn" data-hint-id="${escapeHtml(t.id)}">💡 Tipp${stage > 0 ? ` ${stage + 1}` : ''}</button>` : ''}
    `;

    if (isFound) {
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');
      const jumpToFound = () => {
        if (isCompactViewport()) setSidebarCollapsed(true);
        if (!state.showFoundMarkers) {
          state.showFoundMarkers = true;
          state.viewer.setShowFoundMarkers?.(true);
          updateFoundMarkersButtonUi();
        }
        if (state.is3dScene) {
          state.viewer.flyToTarget?.(t);
        } else {
          state.viewer.flyTo(t.x, t.y, 3.0);
        }
        state.viewer.triggerFoundFlash?.(t);
        wakeSearchHud();
      };
      item.addEventListener('click', jumpToFound);
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          jumpToFound();
        }
      });
    }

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
  bossCtrl?.renderSecretBossSlot();
  updateGlobalProgress();
}

function triggerHint(scene, target) {
  const current = state.hintStages[target.id] || 0;
  const next = current >= 3 ? 3 : current + 1;
  state.hintStages[target.id] = next;
  state.activeHintTargetId = target.id;

  const box = document.getElementById('hint-box');
  const title = document.getElementById('hint-box-title');
  const text = document.getElementById('hint-box-text');
  box.classList.remove('hidden');

  if (next === 1) {
    title.textContent = `Tipp 1/3 · ${target.label}`;
    text.textContent = target.hint || 'Halte die Augen offen!';
    state.viewer.updateState({ hintTargetId: null, hintStage: 1 });
  } else if (next === 2) {
    title.textContent = `Tipp 2/3 · Suchbereich für ${target.label}`;
    text.textContent = `${target.hint || ''} Der pulsierende Kreis zeigt dir den ungefähren Bereich!`;
    state.viewer.updateState({ hintTargetId: target.id, hintStage: 2 });
    if (state.is3dScene && target.zoneId) {
      state.viewer.flyToZone?.(target.zoneId);
    }
  } else {
    title.textContent = `Tipp 3/3 · Direkt-Zoom auf ${target.label}`;
    text.textContent = 'Die Kamera zoomt dich direkt heran – schau in den Kreis!';
    state.viewer.updateState({ hintTargetId: target.id, hintStage: 3 });
    if (state.is3dScene) {
      state.viewer.flyToTarget?.(target);
    } else {
      state.viewer.flyTo(target.x, target.y, 3.2);
    }
  }

  renderFloatingHintChip(scene, target);
  state.tutorialCoach?.notifyHintUsed();
  if (isCompactViewport()) setSidebarCollapsed(true);
  if (state.inBossMode) {
    bossCtrl?.renderBossChecklist(state.bossBattle?.phase || 1);
  } else {
    renderTargetChecklist(scene, new Set(state.foundByScene[scene.id] || []));
  }
  wakeSearchHud();
}

function handleTargetHit(target) {
  if (state.inBossMode) {
    handleBossTargetHit(target);
    return;
  }
  const scene = getMainScenes()[state.currentSceneIdx];
  if (!scene) return;

  if (!Array.isArray(state.foundByScene[scene.id])) state.foundByScene[scene.id] = [];
  const prevFoundSet = new Set(state.foundByScene[scene.id]);
  if (!isTargetChainUnlocked(target, prevFoundSet)) {
    showToast('🔒 Finde zuerst den zugehörigen Hinweis dieser Bonus-Kette!', 'info');
    return;
  }
  if (!prevFoundSet.has(target.id)) {
    state.foundByScene[scene.id].push(target.id);
    saveProgress();
  }
  const hashRec = recordSceneHashOnFind(state.hashesByScene, scene);
  if (hashRec.changed) {
    state.hashesByScene = hashRec.hashes;
    saveHashes();
  }

  if (state.activeHintTargetId === target.id) {
    clearActiveHint();
  }

  const foundSet = new Set(state.foundByScene[scene.id]);
  const newlyUnlockedChain = getNewlyUnlockedChainTargets(scene, prevFoundSet, foundSet);
  state.viewer.updateState({
    targets: getEffectiveSceneTargets(scene, foundSet),
    foundIds: foundSet,
    hintTargetId: state.activeHintTargetId
  });
  state.viewer.triggerFoundFlash?.(target);
  renderTargetChecklist(scene, foundSet);
  playChime();
  vibrateFeedback(25);
  showToast(`Gefunden: ${target.label}!`, 'success');
  for (const unlocked of newlyUnlockedChain) {
    showToast(`🔗 Bonus-Kette freigeschaltet: ${unlocked.label}!`, 'info');
  }
  let openedLootReveal = false;
  let lootAfterClose = null;
  if (target.lootTrophy) {
    const lootRes = collectLootTrophy(state.lootInventory, state.bookId, scene.id, target.lootTrophy, {
      worldTitle: scene.title
    });
    if (lootRes.isNew) {
      state.lootInventory = lootRes.inventory;
      writeJsonStorage(LOOT_INVENTORY_STORAGE_KEY, state.lootInventory);
      updateLootInventoryUi();
      openedLootReveal = true;
      window.setTimeout(() => {
        openLootboxReveal(lootRes.entry, {
          onAfterClose: () => {
            if (typeof lootAfterClose === 'function') lootAfterClose();
          }
        });
      }, 280);
    }
  }
  state.tutorialCoach?.notifyFound(target);
  wakeSearchHud();

  const newlyUnlockedIds = recomputeBookUnlocks({ persistNewlyEarned: true });
  renderBooksShelf();

  if (state.bossScene && !state.bossUnlocked && computeMainProgress(state.config?.scenes, state.foundByScene).allFound) {
    unlockBossAndPersist();
    showToast('⚡ Geheime Bonus-Welt 9 freigeschaltet!', 'success');
    if (openedLootReveal) {
      lootAfterClose = () => triggerBossIntro();
    } else {
      window.setTimeout(() => triggerBossIntro(), 500);
    }
    return;
  }

  const allDone = scene.targets.every((t) => foundSet.has(t.id));
  if (allDone) {
    stopTimer();
    state.tutorialCoach?.notifyAllFound();
    vibrateFeedback([35, 35, 70]);
    const banner = document.getElementById('scene-complete-banner');
    banner.classList.remove('hidden');
    document.getElementById('complete-stats').textContent = `Alle ${scene.targets.length} Ziele in ${formatTime(state.elapsedSeconds)} entdeckt!`;
    document.getElementById('btn-complete-next').textContent =
      state.currentSceneIdx < getMainScenes().length - 1 ? 'Nächste Szene →' : 'Zur Übersicht';
  }

  if (newlyUnlockedIds.length > 0) {
    const nextBookId = newlyUnlockedIds[0];
    const introSeen = (() => {
      try {
        return getAppStorage().getItem(INTRO_SEEN_KEY) === '1';
      } catch {
        return false;
      }
    })();
    const openUnlockOrIntro = shouldAutoShowPostTutorialIntro({
      newlyUnlockedIds,
      introSeen,
      studioMode: state.studioMode,
      offlineBundle: Boolean(window.__OFFLINE_BUNDLE__),
      search: window.location.search
    })
      ? () => openIntroComicOverlay({ mode: 'post-tutorial', unlockBookId: 'herr-niemand' })
      : () => openBookUnlockModal(nextBookId);
    if (openedLootReveal) {
      lootAfterClose = openUnlockOrIntro;
    } else {
      window.setTimeout(openUnlockOrIntro, 600);
    }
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
  const mySeq = ++state.bookLoadSeq;
  const cfgUrl = state.staticMultiBook
    ? `./books/${encodeURIComponent(bookId)}/book.config.json`
    : state.staticMode
      ? './book/book.config.json'
      : `/api/books/${encodeURIComponent(bookId)}/config`;
  const res = await fetch(cfgUrl);
  if (!res.ok) throw new Error('Buch konnte nicht geladen werden.');
  const nextConfig = await res.json();
  if (mySeq !== state.bookLoadSeq) return false;
  teardownBossMode();
  state.bossArenaUrl = null;
  state.bookId = bookId;
  state.config = nextConfig;
  state.currentSceneIdx = 0;
  loadProgress();
  state.bossScene = resolveBossScene(state.bookId, state.config?.scenes);
  state.selectedCharId = null;
  updateLootInventoryUi();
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
  return true;
}

async function refreshBookSwitcher() {
  if (!state.studioMode) return;
  const res = await fetch('/api/books');
  const json = await res.json();
  state.books = json.books || [];
  renderBooksShelf();
}

async function init() {
  const edgeIndicator = document.getElementById('edge-back-indicator');
  state.nav = createNavStackController({
    historyApi: typeof window !== 'undefined' ? window.history : null,
    onExitGuardToast: () => showToast('Nochmal zurück zum Beenden', 'info'),
    onNavigate: ({ prev, next }) => {
      if (prev?.level === 'overlay') {
        const oid = prev.payload?.id;
        if (oid === 'settings-popover') {
          setSettingsOpen(false, { fromHistory: true });
          return;
        }
        if (oid === 'backup-modal') {
          closeBackupModal({ fromHistory: true });
          return;
        }
        if (oid === 'loot-modal') {
          closeLootInventoryModal({ fromHistory: true });
          return;
        }
        if (oid === 'loot-reveal') {
          closeLootboxReveal({ fromHistory: true });
          return;
        }
        if (oid === 'reset-modal') {
          closeResetModal({ fromHistory: true });
          return;
        }
        if (oid === 'book-unlock') {
          closeBookUnlockModal({ fromHistory: true });
          return;
        }
        if (oid === 'hub3d-collectibles') {
          hub3dHandle?.closeCollectiblesArchive?.({ fromHistory: true });
          return;
        }
        if (oid === 'hub3d-trophy-inspector') {
          hub3dHandle?.closeTrophyInspector?.({ fromHistory: true });
          return;
        }
        if (oid === 'confirm-modal') {
          confirmModal?.cancelFromHistory?.();
          return;
        }
        if (oid === 'qa-pin') {
          closeQaPinModal({ fromHistory: true });
          return;
        }
        if (oid === 'qa-report') {
          closeQaReportModal({ fromHistory: true });
          return;
        }
        if (oid === 'world-intro' && state.worldIntroHandle) {
          state.worldIntroHandle.close({ silent: false, fromHistory: true });
          state.worldIntroHandle = null;
          overlays?.closeOverlay?.('world-intro', { fromHistory: true, invokeOnClose: false });
          wakeSearchHud();
          return;
        }
        if (oid === 'intro-comic' && state.introComicHandle) {
          if (state.introComicMode === 'post-tutorial') {
            const confirmed = state.introComicHandle.handleBackTap?.();
            if (!confirmed) {
              state.nav?.push('overlay', { id: 'intro-comic' });
              showToast('Nochmal zurück zum Überspringen', 'info');
              return;
            }
            state.introComicFinishPostTutorial?.({ fromHistory: true });
            return;
          }
          state.introComicHandle.close();
          state.introComicHandle = null;
          overlays?.closeOverlay('intro-comic', { fromHistory: true, invokeOnClose: false });
          wakeSearchHud();
          return;
        }
        if (oid === 'boss-intro' && state.bossIntroHandle) {
          state.bossIntroHandle.close();
          state.bossIntroHandle = null;
          overlays?.closeOverlay?.('boss-intro', { fromHistory: true, invokeOnClose: false });
          wakeSearchHud();
          return;
        }
        if (oid === 'boss-victory' && state.bossVictoryHandle) {
          state.bossVictoryHandle.close();
          state.bossVictoryHandle = null;
          overlays?.closeOverlay?.('boss-victory', { fromHistory: true, invokeOnClose: false });
          wakeSearchHud();
          return;
        }
        if (oid === 'sheet') {
          setSidebarCollapsed(true, { fromHistory: true });
          return;
        }
      }
      if (prev?.level === 'book-open' && next?.level === 'overview') {
        closeBookReader({ fromHistory: true });
        return;
      }
      if (prev?.level === 'search' && next?.level === 'book-open') {
        switchView('overview', { fromHistory: true, keepBookOpen: true });
        return;
      }
      if (next?.level === 'overview' && state.currentView === 'search') {
        switchView('overview', { fromHistory: true, keepBookOpen: false });
      } else if (next?.level === 'book-open' && state.currentView === 'search') {
        switchView('overview', { fromHistory: true, keepBookOpen: true });
      } else if (next?.level === 'search' && state.currentView !== 'search') {
        switchView('search', { fromHistory: true });
      }
    }
  });
  state.seenIntros = loadSeenIntros();
  state.lootInventory = readJsonStorage(LOOT_INVENTORY_STORAGE_KEY, {});
  updateLootInventoryUi();
  state.nav.init('overview', null);
  overlays = createOverlayManager({ nav: state.nav });
  overlays.bindGlobalEscape();
  confirmModal = createConfirmModalController({
    modalEl: document.getElementById('confirm-modal'),
    overlays,
    onStateChange: () => wakeSearchHud()
  });
  settingsBackup = createSettingsBackupController({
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
    replaceBackupOnImport: true,
    onFreeplayToggled: () => {
      recomputeBookUnlocks({ persistNewlyEarned: false });
      renderBooksShelf();
      syncHub3dState();
    },
    onAfterBackupImport: () => {
      state.freeplayAll = readFreeplayAll();
      updateFreeplayUi();
      loadProgress();
      state.lootInventory = readJsonStorage(LOOT_INVENTORY_STORAGE_KEY, {});
      updateLootInventoryUi();
      state.seenIntros = loadSeenIntros();
      recomputeBookUnlocks({ persistNewlyEarned: false });
      initBossStateForCurrentBook();
      renderOverview();
      syncHub3dState();
    }
  });
  bossCtrl = createBossController({
    state,
    overlays,
    assetUrl,
    mediaAssetUrl,
    getMainScenes,
    getColorForTarget,
    renderStars,
    renderTargetChecklist,
    renderCurrentBookReader,
    renderBooksShelf,
    recomputeBookUnlocks,
    openBookUnlockModal,
    switchView,
    stopTimer,
    isCompactViewport,
    setSidebarCollapsed,
    applyStoryDrawerUi,
    clearActiveHint,
    wakeSearchHud,
    activateViewerMode,
    enterSearchFullscreen,
    showToast,
    onEnterSearch: () => pauseHub3dForSearch()
  });
  window.addEventListener('popstate', (e) => {
    state.nav?.handlePopState(e.state);
  });

  state.viewer2d = new SceneViewer(document.getElementById('search-viewer'), {
    editMode: false,
    onTargetHit: handleTargetHit,
    onZoomChange: (pct) => {
      document.getElementById('zoom-readout').textContent = `${pct}%`;
      state.tutorialCoach?.notifyZoom(pct);
    },
    onUserActivity: () => wakeSearchHud(),
    onEdgeSwipeProgress: (ratio) => {
      if (!edgeIndicator) return;
      const r = Math.max(0, Math.min(1, ratio));
      edgeIndicator.style.opacity = r > 0.05 ? String(0.3 + r * 0.7) : '0';
      edgeIndicator.style.transform = `translate(${Math.round(-18 + r * 30)}px, -50%) scale(${(0.75 + r * 0.25).toFixed(2)})`;
    },
    onEdgeSwipeBack: () => {
      if (edgeIndicator) {
        edgeIndicator.style.opacity = '0';
        edgeIndicator.style.transform = 'translate(-18px, -50%) scale(0.75)';
      }
      if (state.currentView === 'search') {
        state.nav?.triggerBackAction();
      }
    },
    onQaTap: ({ nx, ny }) => {
      if (isQaAllowed() && qaMod && state.qaEnabled && state.qaPinMode) {
        openQaPinModal({ nx, ny });
      }
    }
  });
  state.viewer = state.viewer2d;
  updateSoundUi();
  updateFoundMarkersButtonUi();
  readRoomTourSettings();
  updateRoomTourSettingsUi();

  const startHub3dIfEnabled = async ({ isStudio = false } = {}) => {
    const decision = await evaluateHub3dStartupMode({ isStudio });
    if (decision.enabled) {
      const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      const showDoor = shouldShowDoorStartscreen({
        directToShelf: state.directToShelf,
        alreadyPlayedThisSession: hasPlayedRoomTourThisSession(),
        reducedMotion,
        offlineBundle: false,
        hasDeepLink: hasRoomTourDeepLink(),
        hub3dEnabled: true
      });
      if (showDoor) {
        state.roomTourWaitingForDoor = true;
        ensureRoomDoor().showDoor();
      } else {
        state.roomTourWaitingForDoor = false;
      }
      // Run 3D boot in parallel with static-mode.json / book.config.json loading
      openApartmentHub3D({ startMode: showDoor ? 'door' : 'hub', behindPoster: showDoor });
      return true;
    }
    state.roomTourWaitingForDoor = false;
    state.roomDoor?.hideImmediate?.();
    clearHub3dBootClasses();
    if (decision.reason === 'offline-uncached') {
      window.setTimeout(() => {
        showToast('Offline ohne 3D-Cache – das klassische 2D-Regal ist aktiv.', 'info');
      }, 250);
    }
    return false;
  };

  // Einzeldatei-Offline-Bundle direkt laden (kein fetch, funktioniert per file:// auf Handy & PC!)
  if (window.__OFFLINE_BUNDLE__) {
    clearHub3dBootClasses();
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
    const currentAppVersion = document.querySelector('meta[name="wimmelbuch-version"]')?.getAttribute('content') || '';
    const updateStartupLoaderText = (msg) => {
      state.roomDoor?.setProgress?.(12, msg);
      setHub3dDirectSplashProgress(12, msg);
      const doorLbl = document.getElementById('room-door-progress-label');
      if (doorLbl) doorLbl.textContent = msg;
    };
    let startupPwa = null;
    if (forcedStatic) {
      if (currentAppVersion) {
        startupPwa = await runStartupAutoUpdate({
          currentVersion: currentAppVersion,
          onStatus: updateStartupLoaderText
        });
        if (startupPwa.reloading) return;
      }
      await startHub3dIfEnabled({ isStudio: false });
    } else {
      try {
        const health = await fetch('/api/health', { cache: 'no-store' });
        if (health.ok) {
          const info = await health.json();
          if (info.mode === 'studio') state.studioMode = true;
        }
      } catch {
        state.studioMode = false;
      }
      await startHub3dIfEnabled({ isStudio: state.studioMode });
    }

    if (state.studioMode) {
      document.body.classList.add('in-studio-mode');
      const { StudioEditor } = await import('./editor.js');
      document.getElementById('nav-editor')?.classList.remove('hidden');
      document.getElementById('btn-quick-pdf')?.classList.remove('hidden');
      await ensureQaModule();
      loadQaState();
      syncQaUi();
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
      state.books = sortBooksInCampaignOrder(state.books);
      recomputeBookUnlocks({ persistNewlyEarned: false });
      const params = new URLSearchParams(window.location.search);
      const requested = params.get('book');
      const availableIds = new Set(state.books.map((b) => b.id));
      let initialId = 'herr-niemand-tutorial';
      if (requested && availableIds.has(requested)) initialId = requested;
      else if (availableIds.has('herr-niemand-weltreise')) initialId = 'herr-niemand-weltreise';
      else if (state.books[0]?.id) initialId = state.books[0].id;
      await loadBook(initialId);
    } else {
      state.staticMode = true;
      const migRes = runTrilogyFreshStartMigration(
        getAppStorage(),
        { search: window.location.search, studioMode: false }
      );
      if (migRes.migrated && migRes.autoBackupSaved) {
        window.setTimeout(() => {
          showToast(
            'Neustart zur finalen Staffel 1 – dein bisheriger Spielstand wurde automatisch gesichert und lässt sich bei Bedarf unter ⚙️ → Spielstand sichern / laden wiederherstellen.',
            'info',
            null,
            {
              label: 'Sicherung öffnen',
              onClick: () => settingsBackup?.openBackupModal({ useTransition: false })
            }
          );
        }, 450);
      } else if (migRes.migrated && migRes.removedKeysCount > 0) {
        window.setTimeout(() => {
          showToast('Neustart zur finalen Staffel 1 – viel Spaß beim Neuentdecken!', 'info');
        }, 450);
      }
      state.freeplayAll = isQaAllowed() && (readFreeplayAll() || parseProgressionQueryFlags(window.location.search).unlockAll);
      updateFreeplayUi();
      if (isQaAllowed()) {
        await ensureQaModule();
        loadQaState();
        syncQaUi();
      }

      let initialId = 'herr-niemand-tutorial';
      let staticMeta = null;
      try {
        staticMeta = await fetch('./static-mode.json').then((r) => r.json());
        if (staticMeta?.mediaVersions && typeof staticMeta.mediaVersions === 'object') {
          state.mediaVersions = { ...state.mediaVersions, ...staticMeta.mediaVersions };
          if (typeof window !== 'undefined') {
            window.__WIMMEL_MEDIA_VERSIONS__ = {
              ...(window.__WIMMEL_MEDIA_VERSIONS__ || {}),
              ...state.mediaVersions
            };
          }
        }
        if (staticMeta.multiBook && Array.isArray(staticMeta.books) && staticMeta.books.length > 0) {
          state.staticMultiBook = true;
          state.books = sortBooksInCampaignOrder(staticMeta.books);
          recomputeBookUnlocks({ persistNewlyEarned: true });
          const flags = parseProgressionQueryFlags(window.location.search);
          const lastBookId = (() => {
            try {
              return getAppStorage().getItem(LAST_BOOK_KEY) || '';
            } catch {
              return '';
            }
          })();
          initialId = pickInitialBookId(state.books, state.bookUnlockMap, {
            requestedBookId: flags.book,
            lastBookId,
            defaultBookId: staticMeta.defaultBook || 'herr-niemand-tutorial'
          });
        } else {
          initialId = staticMeta.bookId || 'herr-niemand-tutorial';
        }
      } catch {
        initialId = 'herr-niemand-tutorial';
      }
      state.bookId = initialId;
      await loadBook(initialId);

      if (!window.__OFFLINE_BUNDLE__) {
        processStartupSnapshot(staticMeta);
        state.pwaUpdater = initPwaUpdater(staticMeta, {
          getCurrentSnapshot: () => state.currentSnapshot,
          showToast,
          initialRegistration: startupPwa?.registration || null,
          isStartupLoading: () => Boolean(
            (state.hub3dOpening || state.roomTourWaitingForDoor) &&
            !state.hub3dReady &&
            state.currentView === 'overview' &&
            !state.bookReaderOpen &&
            !overlays?.hasAnyOpen?.()
          ),
          onStartupAutoUpdating: updateStartupLoaderText
        });
      }
    }
  }
  updateFreeplayUi();
  readRoomTourSettings();
  updateRoomTourSettingsUi();

  // Events: Zwei Tipps innerhalb von 2,6 s überspringen die laufende Regal-/Kamerafahrt
  document.getElementById('view-overview')?.addEventListener('pointerdown', (e) => {
    if (state.bookshelfBoot?.isRunning()) {
      e.stopPropagation();
      e.preventDefault();
      overlays?.suppressNextClick(350);
      const res = state.bootSkipGuard.tap();
      if (res.confirmed) {
        skipBookshelfBoot({ fromUserTap: true });
      } else {
        document.getElementById('boot-skip-hint')?.classList.remove('hidden');
        if (state.bootSkipHintTimer) window.clearTimeout(state.bootSkipHintTimer);
        state.bootSkipHintTimer = window.setTimeout(() => {
          hideBootSkipHint();
        }, 2600);
      }
    }
  }, { capture: true });
  document.getElementById('book-reader-backdrop')?.addEventListener('click', () => closeBookReader());
  document.getElementById('btn-book-prev-page')?.addEventListener('click', () => {
    turnBookSpread(state.bookSpreadIdx - 1, 'backward');
  });
  document.getElementById('btn-book-next-page')?.addEventListener('click', () => {
    turnBookSpread(state.bookSpreadIdx + 1, 'forward');
  });

  const bookStageBody = document.getElementById('book-stage-body');
  if (bookStageBody) {
    let swipeStartX = null;
    let swipeStartY = null;
    let swipeStartTarget = null;
    bookStageBody.addEventListener('pointerdown', (e) => {
      if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (e.target.closest?.('.book-nav-arrow')) return;
      swipeStartX = e.clientX;
      swipeStartY = e.clientY;
      swipeStartTarget = e.target;
    });
    bookStageBody.addEventListener('pointerup', (e) => {
      if (swipeStartX === null || swipeStartY === null) return;
      const dx = e.clientX - swipeStartX;
      const dy = e.clientY - swipeStartY;
      const startTarget = swipeStartTarget;
      swipeStartX = null;
      swipeStartY = null;
      swipeStartTarget = null;
      if (Math.abs(dx) >= 32 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        overlays?.suppressNextClick?.(280);
        if (dx < 0) turnBookSpread(state.bookSpreadIdx + 1, 'forward');
        else turnBookSpread(state.bookSpreadIdx - 1, 'backward');
        return;
      }
      if (Math.hypot(dx, dy) < 10 && !startTarget?.closest?.('button, a, input, [role="button"]')) {
        const spreadWrap = document.getElementById('book-spread-wrap');
        if (spreadWrap && !spreadWrap.classList.contains('hidden')) {
          const rect = spreadWrap.getBoundingClientRect();
          if (rect.width > 0) {
            const relX = (e.clientX - rect.left) / rect.width;
            if (relX >= 0 && relX <= 0.16) {
              turnBookSpread(state.bookSpreadIdx - 1, 'backward');
            } else if (relX >= 0.84 && relX <= 1) {
              turnBookSpread(state.bookSpreadIdx + 1, 'forward');
            }
          }
        }
      }
    });
    bookStageBody.addEventListener('pointercancel', () => {
      swipeStartX = null;
      swipeStartY = null;
      swipeStartTarget = null;
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || overlays?.hasAnyOpen?.()) return;
    if (state.currentView !== 'overview' || !state.bookReaderOpen) return;
    if (
      state.introComicHandle ||
      state.worldIntroHandle ||
      state.bossIntroHandle ||
      state.bossVictoryHandle ||
      confirmModal?.isOpen?.() ||
      state.settingsOpen ||
      state.backupModalOpen ||
      state.lootModalOpen ||
      state.bookUnlockModalOpen ||
      state.resetModalOpen ||
      state.qaPinModalOpen ||
      state.qaReportModalOpen
    ) return;
    if (e.key === 'ArrowRight') {
      turnBookSpread(state.bookSpreadIdx + 1, 'forward');
    } else if (e.key === 'ArrowLeft') {
      turnBookSpread(state.bookSpreadIdx - 1, 'backward');
    } else if (e.key === 'Escape') {
      closeBookReader();
    }
  });

  document.getElementById('btn-home').addEventListener('click', () => {
    if (state.currentView === 'overview' && state.bookReaderOpen) closeBookReader();
    else switchView('overview', { keepBookOpen: false });
  });
  document.getElementById('btn-back-overview').addEventListener('click', () => {
    closeWorldIntroIfOpen({ silent: true, fromHistory: true });
    if (state.bookReaderOpen) {
      switchView('overview', { fromHistory: true, keepBookOpen: true });
      state.nav?.popFromUi();
    } else {
      switchView('overview', { keepBookOpen: false });
    }
  });

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.view === 'search') enterSearchFullscreen();
      if (btn.dataset.view === 'overview') {
        if (state.currentView === 'overview' && state.bookReaderOpen) closeBookReader();
        else switchView('overview', { keepBookOpen: false });
        return;
      }
      switchView(btn.dataset.view);
    });
  });

  settingsBackup.bindSettingsEvents({
    onReplayIntro: () => {
      openIntroComicOverlay({ mode: 'replay', fromSettings: true });
    },
    onToggleHub3d: () => {
      toggleHub3dFrom2dSettings();
    },
    onOpenLoot: () => openLootInventoryModal(),
    onResetProgress: async () => {
      const bookTitle = state.config?.meta?.title || 'dieses Buch';
      const ok = await confirmModal.confirmAction({
        eyebrow: '🗑️ Fortschritt zurücksetzen',
        title: `„${bookTitle}“ zurücksetzen?`,
        message: `Alle gefundenen Suchziele in „${bookTitle}“ werden gelöscht. Bereits freigeschaltete Bücher bleiben offen.`,
        confirmLabel: 'Zurücksetzen',
        cancelLabel: 'Abbrechen',
        danger: true,
        fromOverlayId: 'settings-popover'
      });
      if (!ok) return;
      state.foundByScene = {};
      state.hashesByScene = {};
      saveProgress();
      saveHashes();
      renderOverview();
      showToast('Fortschritt zurückgesetzt.');
    }
  });

  document.getElementById('btn-unlock-open-book')?.addEventListener('click', async () => {
    const targetId = state.pendingUnlockBookId;
    closeBookUnlockModal();
    if (targetId) {
      try {
        getAppStorage().setItem(LAST_BOOK_KEY, targetId);
      } catch {
        // Storage optional
      }
      try {
        const loaded = await loadBook(targetId);
        if (!loaded) return;
      } catch (err) {
        showToast(`Buch konnte nicht geladen werden: ${err?.message || err}`, 'error');
        return;
      }
      switchView('overview', { keepBookOpen: false });
      if (hub3dHandle && !hub3dPausedForSearch) {
        hub3dHandle.goToStation('chair', { immediate: true });
      }
      openBookReader({ spreadIdx: 0 });
    }
  });
  document.getElementById('btn-unlock-stay')?.addEventListener('click', () => closeBookUnlockModal());
  document.getElementById('book-unlock-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeBookUnlockModal();
  });

  document.getElementById('btn-close-loot-modal')?.addEventListener('click', () => closeLootInventoryModal());
  document.getElementById('loot-inventory-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeLootInventoryModal();
  });

  document.getElementById('btn-quick-pdf')?.addEventListener('click', triggerBuildPdf);

  document.getElementById('btn-mobile-back')?.addEventListener('click', () => {
    closeWorldIntroIfOpen({ silent: true, fromHistory: true });
    if (state.bookReaderOpen) {
      switchView('overview', { fromHistory: true, keepBookOpen: true });
      state.nav?.popFromUi();
    } else {
      switchView('overview', { keepBookOpen: false });
    }
  });
  document.getElementById('btn-close-sidebar')?.addEventListener('click', () => setSidebarCollapsed(true));
  document.getElementById('sidebar-backdrop')?.addEventListener('click', () => setSidebarCollapsed(true));

  // Swipe-down to close bottom-sheet via drag handle
  const dragHandle = document.getElementById('sheet-drag-handle');
  if (dragHandle) {
    let startY = null;
    let activeHandlePointerId = null;
    dragHandle.addEventListener('pointerdown', (e) => {
      if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return;
      startY = e.clientY;
      activeHandlePointerId = e.pointerId;
      try {
        dragHandle.setPointerCapture?.(e.pointerId);
      } catch {
        // Optional
      }
    });
    dragHandle.addEventListener('pointerup', (e) => {
      if (activeHandlePointerId !== null && e.pointerId !== activeHandlePointerId) return;
      try {
        if (activeHandlePointerId !== null) dragHandle.releasePointerCapture?.(activeHandlePointerId);
      } catch {
        // Optional
      }
      if (startY !== null && e.clientY - startY > 44) {
        setSidebarCollapsed(true);
      }
      startY = null;
      activeHandlePointerId = null;
    });
    dragHandle.addEventListener('pointercancel', (e) => {
      if (activeHandlePointerId !== null && e.pointerId !== activeHandlePointerId) return;
      try {
        if (activeHandlePointerId !== null) dragHandle.releasePointerCapture?.(activeHandlePointerId);
      } catch {
        // Optional
      }
      startY = null;
      activeHandlePointerId = null;
    });
  }

  document.getElementById('btn-replay-story-intro')?.addEventListener('click', () => {
    const activeScene = state.inBossMode ? state.bossScene : getMainScenes()[state.currentSceneIdx];
    if (!activeScene?.storyIntro?.lines?.length) return;
    unlockStoryAudio();
    openWorldIntroForScene(activeScene, { markSeen: true });
  });

  document.getElementById('btn-drawer-replay-intro')?.addEventListener('click', () => {
    const activeScene = state.inBossMode ? state.bossScene : getMainScenes()[state.currentSceneIdx];
    if (!activeScene?.storyIntro?.lines?.length) return;
    unlockStoryAudio();
    openWorldIntroForScene(activeScene, { markSeen: true });
  });

  document.getElementById('btn-toggle-story')?.addEventListener('click', () => {
    state.storyExpanded = !state.storyExpanded;
    applyStoryDrawerUi();
  });
  document.getElementById('filter-open')?.addEventListener('click', () => setTargetFilter('open'));
  document.getElementById('filter-all')?.addEventListener('click', () => setTargetFilter('all'));

  document.getElementById('btn-hint-chip-next')?.addEventListener('click', () => {
    const sc = getActiveSceneForHints();
    const target = sc?.targets?.find((t) => t.id === state.activeHintTargetId);
    if (sc && target) triggerHint(sc, target);
  });
  document.getElementById('btn-hint-chip-close')?.addEventListener('click', () => {
    clearActiveHint();
    wakeSearchHud();
  });

  document.getElementById('btn-toggle-sidebar').addEventListener('click', () => {
    const sb = document.getElementById('search-sidebar');
    const willCollapse = !sb.classList.contains('collapsed');
    setSidebarCollapsed(willCollapse);
    if (!isCompactViewport()) {
      setTimeout(() => state.viewer.fitToContainer(), 240);
    }
  });

  document.querySelectorAll('.viewer-controls, .viewer-hud-top-left, .viewer-3d-zones, .floating-hint-chip, .boss-hud').forEach((el) => {
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      wakeSearchHud();
    });
  });

  document.getElementById('btn-zoom-in').addEventListener('click', () => {
    state.viewer.zoomBy(1.3);
    wakeSearchHud();
  });
  document.getElementById('btn-zoom-out').addEventListener('click', () => {
    state.viewer.zoomBy(1 / 1.3);
    wakeSearchHud();
  });
  document.getElementById('btn-zoom-fit').addEventListener('click', () => {
    state.viewer.toggleFitMode();
    wakeSearchHud();
  });
  document.getElementById('btn-toggle-found-markers')?.addEventListener('click', () => {
    state.showFoundMarkers = !state.showFoundMarkers;
    state.viewer.setShowFoundMarkers?.(state.showFoundMarkers);
    updateFoundMarkersButtonUi();
    state.tutorialCoach?.notifyMarkersToggled();
    wakeSearchHud();
    showToast(state.showFoundMarkers ? 'Fund-Markierungen eingeblendet.' : 'Fund-Markierungen ausgeblendet.');
  });

  // Geheimer 5×-Tippen-Entwickler-Unlock für QA-Prüf-Modus (strikt nur dev / lokales Studio)
  const verLabel = document.getElementById('app-version-label');
  if (verLabel) {
    if (!isQaAllowed()) {
      verLabel.removeAttribute('role');
      verLabel.removeAttribute('tabindex');
    } else {
      verLabel.addEventListener('click', () => handleDevVersionTap());
      verLabel.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleDevVersionTap();
        }
      });
    }
  }

  document.getElementById('btn-toggle-qa')?.addEventListener('click', async () => {
    const mod = await ensureQaModule();
    if (!mod) return;
    state.qaEnabled = !state.qaEnabled;
    if (!state.qaEnabled) state.qaPinMode = false;
    try {
      getAppStorage().setItem(mod.QA_ENABLED_KEY, state.qaEnabled ? '1' : '0');
    } catch {
      // Storage optional
    }
    syncQaUi();
    renderOverview();
    wakeSearchHud();
    showToast(state.qaEnabled ? '🛠️ Prüf-Modus aktiv' : 'Prüf-Modus deaktiviert.');
  });

  document.getElementById('btn-qa-frames')?.addEventListener('click', () => {
    state.qaShowFrames = !state.qaShowFrames;
    syncQaUi();
  });
  document.getElementById('btn-qa-seams')?.addEventListener('click', () => {
    state.qaShowSeams = !state.qaShowSeams;
    syncQaUi();
  });
  document.getElementById('btn-qa-pin')?.addEventListener('click', () => {
    state.qaPinMode = !state.qaPinMode;
    syncQaUi();
    showToast(state.qaPinMode ? '📌 Tippe jetzt auf eine Stelle im Bild zum Pinnen.' : 'Pin-Modus aus.');
  });
  document.getElementById('btn-qa-reviewed')?.addEventListener('click', () => {
    if (!isQaAllowed() || !qaMod) return;
    const scId = getCurrentSceneIdForQa();
    if (!scId) return;
    const key = qaMod.getSceneReviewKey(state.bookId, scId);
    if (state.qaReviewed[key]) delete state.qaReviewed[key];
    else state.qaReviewed[key] = true;
    saveQaReviewed();
    syncQaUi();
    renderOverview();
    showToast(state.qaReviewed[key] ? '✅ Welt als geprüft markiert.' : 'QA-Haken entfernt.');
  });
  document.getElementById('btn-qa-report')?.addEventListener('click', () => openQaReportModal());

  document.getElementById('btn-close-qa-pin')?.addEventListener('click', () => closeQaPinModal());
  document.getElementById('btn-cancel-qa-pin')?.addEventListener('click', () => closeQaPinModal());
  document.getElementById('qa-pin-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeQaPinModal();
  });
  document.getElementById('btn-save-qa-pin')?.addEventListener('click', () => {
    if (!state.qaPendingPin) return;
    const note = document.getElementById('qa-pin-note')?.value?.trim() || '';
    state.qaPins.push({
      ...state.qaPendingPin,
      id: `pin-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      note,
      createdAt: new Date().toISOString()
    });
    saveQaPins();
    closeQaPinModal();
    syncQaUi();
    showToast(`📌 Pin #${state.qaPins.length} gespeichert!`, 'success');
  });

  document.getElementById('btn-close-qa-report')?.addEventListener('click', () => closeQaReportModal());
  document.getElementById('qa-report-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeQaReportModal();
  });
  document.getElementById('btn-qa-scope-all')?.addEventListener('click', () => {
    state.qaReportScope = 'all';
    openQaReportModal();
  });
  document.getElementById('btn-qa-scope-scene')?.addEventListener('click', () => {
    state.qaReportScope = 'scene';
    openQaReportModal();
  });
  document.getElementById('btn-qa-copy-report')?.addEventListener('click', async () => {
    if (!isQaAllowed() || !qaMod) return;
    const activePins = getActiveQaReportPins();
    const appVersion = document.querySelector('meta[name="wimmelbuch-version"]')?.getAttribute('content') || '';
    const md = qaMod.formatQaReportMarkdown(activePins, { appVersion });
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(md);
      else throw new Error('no-clipboard');
      showToast('📋 QA-Bericht für Chat kopiert!', 'success');
    } catch {
      window.prompt('QA-Bericht kopieren (Strg+C):', md);
    }
  });
  document.getElementById('btn-qa-github-issue')?.addEventListener('click', () => {
    if (!isQaAllowed() || !qaMod) return;
    const activePins = getActiveQaReportPins();
    const appVersion = document.querySelector('meta[name="wimmelbuch-version"]')?.getAttribute('content') || '';
    if (qaMod.isQaIssueUrlTruncated(activePins, { appVersion })) {
      const md = qaMod.formatQaReportMarkdown(activePins, { appVersion });
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(md).catch(() => {});
      }
      showToast('Bericht ist lang – komplette Pin-Liste in die Zwischenablage kopiert! Im Issue einfach einfügen.', 'info');
    }
  });
  document.getElementById('btn-qa-clear-pins')?.addEventListener('click', async () => {
    if (!state.qaPins.length) return;
    const count = state.qaPins.length;
    const ok = await confirmModal.confirmAction({
      eyebrow: '🛠️ Prüf-Modus',
      title: 'Alle Fehler-Pins löschen?',
      message: `Alle ${count} gespeicherten Fehler-Pins wirklich unwiderruflich löschen?`,
      confirmLabel: 'Alle löschen',
      cancelLabel: 'Abbrechen',
      danger: true
    });
    if (!ok) return;
    state.qaPins = [];
    saveQaPins();
    syncQaUi();
    openQaReportModal();
  });

  // Zentraler Vollbild-Controller
  fullscreen.subscribe(() => {
    syncFullscreenButtonVisibility();
    syncHub3dState();
    state.viewer?.handleResize();
    requestAnimationFrame(() => state.viewer?.handleResize());
  });
  fullscreen.initFullscreenLifecycle({
    autoOnPointerDown: true,
    ignoreSelector: '#btn-fullscreen, #btn-toggle-fullscreen, [data-opt-action="fullscreen"]'
  });

  const fsBtn = document.getElementById('btn-fullscreen');
  if (fsBtn && fullscreen.isFullscreenSupported()) {
    fsBtn.addEventListener('click', () => {
      fullscreen.toggleAppFullscreen();
      wakeSearchHud();
    });
  }
  const settingsFsBtn = document.getElementById('btn-toggle-fullscreen');
  if (settingsFsBtn && fullscreen.isFullscreenSupported()) {
    settingsFsBtn.addEventListener('click', () => {
      fullscreen.toggleAppFullscreen();
    });
  }
  syncFullscreenButtonVisibility();

  window.addEventListener('resize', () => {
    applyStoryDrawerUi();
    syncBookshelfCoverLayout();
    if (!isCompactViewport()) {
      document.getElementById('sidebar-backdrop')?.classList.add('hidden');
    }
    if (state.bookReaderOpen && state.config) {
      const nextSingle = getReaderSinglePageMode();
      if (nextSingle !== state.bookReaderSinglePage) {
        const oldPages = getActiveBookSpreads(state.bookReaderSinglePage);
        const newPages = getActiveBookSpreads(nextSingle);
        state.bookSpreadIdx = mapBookPageIndexOnModeChange(oldPages, state.bookSpreadIdx, newPages);
        state.bookReaderSinglePage = nextSingle;
        renderCurrentBookReader();
      }
    }
  }, { passive: true });

  document.getElementById('btn-toggle-solutions')?.addEventListener('click', (e) => {
    state.showSolutions = !state.showSolutions;
    e.currentTarget.textContent = state.showSolutions ? '🙈 Lösungen ausblenden' : '👁 Alle Lösungen zeigen';
    const sc = !state.inBossMode ? getMainScenes()[state.currentSceneIdx] : null;
    const foundSet = sc ? new Set(state.foundByScene[sc.id] || []) : new Set();
    state.viewer.updateState({
      ...(sc ? { targets: getEffectiveSceneTargets(sc, foundSet) } : {}),
      showAllSolutions: state.showSolutions
    });
    if (isCompactViewport()) setSidebarCollapsed(true);
    wakeSearchHud();
  });

  document.getElementById('btn-prev-scene').addEventListener('click', () => {
    unlockStoryAudio();
    if (isCompactViewport()) setSidebarCollapsed(true);
    openScene(state.currentSceneIdx - 1);
  });
  document.getElementById('btn-next-scene').addEventListener('click', () => {
    unlockStoryAudio();
    if (isCompactViewport()) setSidebarCollapsed(true);
    openScene(state.currentSceneIdx + 1);
  });

  document.getElementById('btn-complete-next').addEventListener('click', () => {
    unlockStoryAudio();
    if (state.currentSceneIdx < getMainScenes().length - 1) {
      openScene(state.currentSceneIdx + 1);
    } else {
      switchView('overview');
    }
  });
}

init().catch((err) => {
  clearHub3dBootClasses();
  console.error(err);
  showToast(`Startfehler: ${err.message}`, 'error');
});
