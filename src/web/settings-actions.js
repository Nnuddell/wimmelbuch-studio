/**
 * Gemeinsame Einstellungs-Aktionen für 2D-Popover (settings-backup-ui.js)
 * und 3D-Wohnzimmer-Optionen-Bar (hub3d-options-ui.js).
 */
import { getAppStorage } from './storage.js';
import { FREEPLAY_ALL_KEY } from './progression.js';
import { ROOM_TOUR_DIRECT_SHELF_KEY, ROOM_TOUR_SIT_ANIM_KEY } from './room-tour.js';

export function createSettingsActions({
  state,
  fullscreen,
  confirmModal,
  getSettingsBackup,
  getHub3dCtrl,
  ensureQaModule,
  isQaAllowed,
  showToast,
  updateSoundUi,
  updateFreeplayUi,
  syncQaUi,
  renderOverview,
  renderBooksShelf,
  recomputeBookUnlocks,
  saveProgress,
  saveHashes,
  openIntroComicOverlay,
  handleDevVersionTap,
  wakeSearchHud
} = {}) {
  function syncAfterChange() {
    getHub3dCtrl?.()?.syncState?.();
  }

  function toggleSound() {
    state.soundEnabled = !state.soundEnabled;
    updateSoundUi();
    showToast(state.soundEnabled ? 'Sound & Haptik aktiviert.' : 'Sound & Haptik stumm.');
  }

  function toggleFullscreen({ wakeHud = false } = {}) {
    fullscreen.toggleAppFullscreen();
    if (wakeHud) wakeSearchHud?.();
    syncAfterChange();
  }

  function toggleDirectShelf() {
    state.directToShelf = !state.directToShelf;
    try {
      getAppStorage().setItem(ROOM_TOUR_DIRECT_SHELF_KEY, state.directToShelf ? '1' : '0');
    } catch {
      // Storage optional
    }
    getSettingsBackup?.()?.updateRoomTourSettingsUi?.();
    syncAfterChange();
    showToast(
      state.directToShelf
        ? '🚪 Beim Start geht es direkt ins Wohnzimmer.'
        : '🚪 Beim Start erscheint wieder die Wohnungstür.',
      'info'
    );
  }

  function toggleSitAnim() {
    state.sitAnimEnabled = !state.sitAnimEnabled;
    try {
      getAppStorage().setItem(ROOM_TOUR_SIT_ANIM_KEY, state.sitAnimEnabled ? '1' : '0');
    } catch {
      // Storage optional
    }
    getSettingsBackup?.()?.updateRoomTourSettingsUi?.();
    syncAfterChange();
    showToast(
      state.sitAnimEnabled
        ? '🛋️ Kamerafahrt zwischen Regal & Sessel aktiviert.'
        : '🛋️ Bücher öffnen & schließen sich jetzt direkt ohne Kamerafahrt.',
      'info'
    );
  }

  function toggleFreeplay() {
    if (!isQaAllowed()) return;
    state.freeplayAll = !state.freeplayAll;
    try {
      getAppStorage().setItem(FREEPLAY_ALL_KEY, state.freeplayAll ? '1' : '0');
    } catch {
      // Storage optional
    }
    updateFreeplayUi();
    recomputeBookUnlocks?.({ persistNewlyEarned: false });
    renderBooksShelf?.();
    syncAfterChange();
    showToast(
      state.freeplayAll
        ? '🔓 Freispiel-Modus aktiv – alle Bücher freigeschaltet!'
        : '🔒 Freispiel-Modus aus – Bücher folgen wieder der Reihe nach.',
      state.freeplayAll ? 'success' : 'info'
    );
  }

  async function toggleQa({ rerenderOverview = false, wakeHud = false } = {}) {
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
    if (rerenderOverview) renderOverview?.();
    if (wakeHud) wakeSearchHud?.();
    syncAfterChange();
    showToast(state.qaEnabled ? '🛠️ Prüf-Modus aktiv' : 'Prüf-Modus deaktiviert.');
  }

  function toggleNotifications() {
    const p = state.pwaUpdater?.toggleNotifications?.();
    if (p && typeof p.then === 'function') {
      p.then(() => syncAfterChange());
    }
  }

  function checkUpdate() {
    return state.pwaUpdater?.checkForAppUpdate?.({ manual: true });
  }

  function openBackup({ useTransition = true } = {}) {
    getSettingsBackup?.()?.openBackupModal?.({ useTransition });
  }

  function playStoryIntro({ fromSettings = false } = {}) {
    openIntroComicOverlay?.({ mode: 'replay', fromSettings });
  }

  async function resetProgress({ fromOverlayId = '' } = {}) {
    const bookTitle = state.config?.meta?.title || 'dieses Buch';
    const opts = {
      eyebrow: '🗑️ Fortschritt zurücksetzen',
      title: `„${bookTitle}“ zurücksetzen?`,
      message: `Alle gefundenen Suchziele in „${bookTitle}“ werden gelöscht. Bereits freigeschaltete Bücher bleiben offen.`,
      confirmLabel: 'Zurücksetzen',
      cancelLabel: 'Abbrechen',
      danger: true,
      ...(fromOverlayId ? { fromOverlayId } : {})
    };
    const ok = await confirmModal.confirmAction(opts);
    if (!ok) return false;
    state.foundByScene = {};
    state.hashesByScene = {};
    saveProgress();
    saveHashes();
    renderOverview?.();
    syncAfterChange();
    showToast('Fortschritt zurückgesetzt.');
    return true;
  }

  function versionTap() {
    return handleDevVersionTap?.();
  }

  function switchHub3dOff() {
    getHub3dCtrl?.()?.switchOffTo2d?.();
  }

  function toggleHub3dFrom2d() {
    return getHub3dCtrl?.()?.toggleFrom2dSettings?.();
  }

  function toHub3dOptionsActions() {
    return {
      onToggleFullscreen: () => toggleFullscreen({ wakeHud: false }),
      onToggleHub3d: () => switchHub3dOff(),
      onPlayStoryIntro: () => playStoryIntro({ fromSettings: false }),
      onToggleDirectShelf: () => toggleDirectShelf(),
      onToggleSitAnim: () => toggleSitAnim(),
      onOpenBackup: () => openBackup({ useTransition: false }),
      onToggleNotifications: () => toggleNotifications(),
      onCheckUpdate: () => checkUpdate(),
      onResetProgress: () => resetProgress({}),
      onToggleFreeplay: () => toggleFreeplay(),
      onToggleQa: () => toggleQa(),
      onVersionTap: () => versionTap()
    };
  }

  return {
    toggleSound,
    toggleFullscreen,
    toggleDirectShelf,
    toggleSitAnim,
    toggleFreeplay,
    toggleQa,
    toggleNotifications,
    checkUpdate,
    openBackup,
    playStoryIntro,
    resetProgress,
    versionTap,
    switchHub3dOff,
    toggleHub3dFrom2d,
    toHub3dOptionsActions
  };
}
