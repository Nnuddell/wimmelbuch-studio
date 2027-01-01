/**
 * Bosskampf-Controller: kapselt HUD, Phasenwechsel, Intro, Sieg-Zertifikat
 * und Boss-Speicherzustand aus app.js.
 */

import {
  BOSS_UNLOCK_PREFIX,
  BOSS_VICTORY_PREFIX,
  BOSS_BEST_TIME_PREFIX,
  getBossStorageKey,
  resolveBossScene,
  computeMainProgress,
  shouldUnlockBoss,
  parseBossQueryFlags,
  getPhaseTargets,
  createBossBattleState,
  applyBossHit,
  formatBossDuration,
  updateBestTime
} from './boss-logic.js';
import { withAssetVersion } from './updates.js';
import { getAppStorage } from './storage.js';

export function createBossController({
  state,
  overlays = null,
  assetUrl,
  mediaAssetUrl = assetUrl,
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
  onEnterSearch = null
}) {
  function readBossStorage(prefix) {
    try {
      return getAppStorage().getItem(getBossStorageKey(prefix, state.bookId));
    } catch {
      return null;
    }
  }

  function writeBossStorage(prefix, value) {
    try {
      getAppStorage().setItem(getBossStorageKey(prefix, state.bookId), String(value));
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
    document.body.classList.remove('in-boss-mode');
    stopBossTimer();
    state.bossSplatLayer?.stop();
    document.getElementById('boss-hud')?.classList.add('hidden');
    document.getElementById('boss-phase-banner')?.classList.add('hidden');
    document.getElementById('search-viewer-shell')?.classList.remove('boss-shake');
    state.viewer3d?.pause();
    state.viewer?.setOverlayDrawer?.(null, { animated: false });
  }

  function renderSecretBossSlot() {
    if (state.bookReaderOpen) {
      renderCurrentBookReader();
    }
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

  async function triggerBossIntro({ replaceNav = false } = {}) {
    if (!state.bossScene) return;
    stopTimer();
    const mod = await loadBossModule();
    const thermosChar = (state.config?.characters || []).find((c) => c.id === 'thermos');
    const thermosImgUrl = thermosChar?.avatar ? assetUrl(thermosChar.avatar) : '';
    const worldThumbUrls = getMainScenes()
      .map((s) => (s.thumb ? assetUrl(s.thumb) : ''))
      .filter(Boolean);
    const bossRevealImgUrl = state.bossScene.revealImage ? assetUrl(state.bossScene.revealImage) : '';
    const bossArenaThumbUrl = state.bossScene.thumb ? assetUrl(state.bossScene.thumb) : '';
    const closeIntroOverlay = ({ fromHistory = false } = {}) => {
      state.bossIntroHandle = null;
      if (overlays?.isOpen?.('boss-intro')) {
        overlays.closeOverlay('boss-intro', { fromHistory, invokeOnClose: false });
      } else if (!fromHistory) {
        state.nav?.popFromUi?.();
      }
      wakeSearchHud();
    };
    const introOverlayOpts = {
      allowEscape: true,
      onClose: () => {
        if (state.bossIntroHandle) {
          const h = state.bossIntroHandle;
          state.bossIntroHandle = null;
          h.close();
        }
        wakeSearchHud();
      }
    };
    if (replaceNav && overlays?.isOpen?.('boss-victory')) {
      overlays.transitionOverlay('boss-victory', 'boss-intro', introOverlayOpts);
    } else if (replaceNav) {
      overlays?.closeOverlay?.('boss-intro', { fromHistory: true, invokeOnClose: false });
      overlays?.openOverlay?.('boss-intro', { ...introOverlayOpts, replaceNav: true });
    } else {
      overlays?.openOverlay?.('boss-intro', introOverlayOpts);
    }
    state.bossIntroHandle = mod.runBlackHoleIntro({
      sourceCanvas: state.viewer?.getCanvasElement?.() || null,
      thermosImgUrl,
      worldThumbUrls,
      bossRevealImgUrl,
      bossArenaThumbUrl,
      revealEyes: state.bossScene.revealEyes || { left: [0.45, 0.36], right: [0.55, 0.36] },
      storyIntro: state.bossScene.storyIntro || null,
      resolveAsset: (p) => mediaAssetUrl(p),
      soundEnabled: state.soundEnabled,
      onStartBoss: () => {
        state.bossIntroHandle = null;
        if (overlays?.isOpen?.('boss-intro')) {
          overlays.closeOverlay('boss-intro', { fromHistory: true, invokeOnClose: false });
        }
        enterSearchFullscreen();
        startBossBattle({ replaceNav: true });
      },
      onClose: () => {
        closeIntroOverlay({ fromHistory: false });
      }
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

  async function startBossBattle({ replaceNav = false } = {}) {
    if (!state.bossScene) return;
    const mod = await loadBossModule();
    stopTimer();
    teardownBossMode();

    state.currentView = 'search';
    document.body.classList.add('in-search-view');
    onEnterSearch?.();
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.getElementById('view-search')?.classList.add('active');
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b.dataset.view === 'search'));
    if (replaceNav) state.nav?.replaceCurrent('search', { mode: 'boss' });
    else state.nav?.push('search', { mode: 'boss' });
    if (isCompactViewport()) setSidebarCollapsed(true, { fromHistory: true });
    else setSidebarCollapsed(false, { fromHistory: true });

    state.inBossMode = true;
    document.body.classList.add('in-boss-mode');
    state.showSolutions = false;
    state.hintStages = {};
    state.storyExpanded = false;
    applyStoryDrawerUi();
    clearActiveHint();
    state.bossBattle = createBossBattleState(state.bossScene);

    const solBtn = document.getElementById('btn-toggle-solutions');
    if (solBtn) solBtn.textContent = '👁 Alle Lösungen zeigen';
    document.getElementById('scene-complete-banner').classList.add('hidden');
    wakeSearchHud();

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
    const bossHasVoice = Boolean(state.bossScene.storyIntro?.lines?.length);
    document.getElementById('btn-replay-story-intro')?.classList.toggle('hidden', !bossHasVoice);
    document.getElementById('btn-drawer-replay-intro')?.classList.toggle('hidden', !bossHasVoice);
    document.getElementById('btn-prev-scene').disabled = true;
    document.getElementById('btn-next-scene').disabled = true;

    activateViewerMode(false);
    state.viewer?.handleResize();
    const hasRealArt = !state.bossScene.isPrototype && Boolean(state.bossScene.tiles?.items?.length || state.bossScene.image);
    let bossSrc = '';
    let bossTiles = null;
    if (hasRealArt) {
      bossSrc = assetUrl(state.bossScene.thumb || state.bossScene.image);
      bossTiles = state.bossScene.tiles?.items?.length
        ? {
            ...state.bossScene.tiles,
            items: state.bossScene.tiles.items.map((p) => withAssetVersion(assetUrl(p), state.bossScene?.contentHash))
          }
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

    if (!state.inBossMode || !state.bossBattle) return;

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
    mod.vibrateSafe(45, state.soundEnabled);
    mod.playBossSfx('hit', state.soundEnabled);
    updateBossHud(true);

    if (res.victory) {
      stopBossTimer();
      state.bossSplatLayer?.stop();
      const prevBest = Number(readBossStorage(BOSS_BEST_TIME_PREFIX) || 0);
      const rec = updateBestTime(prevBest, res.state.elapsedMs);
      writeBossStorage(BOSS_VICTORY_PREFIX, '1');
      writeBossStorage(BOSS_BEST_TIME_PREFIX, rec.bestMs);
      const newlyUnlockedIds = recomputeBookUnlocks({ persistNewlyEarned: true });
      renderBooksShelf();
      const unlockAfterCertId = newlyUnlockedIds[0] || null;
      renderBossChecklist(res.newPhase);
      state.viewer.updateState({ foundIds: new Set(res.state.destroyedIds), hintTargetId: null });
      renderSecretBossSlot();
      const { total } = computeMainProgress(state.config?.scenes, state.foundByScene);
      const victoryOverlayOpts = {
        allowEscape: true,
        onClose: ({ transitioningTo = null } = {}) => {
          if (state.bossVictoryHandle) {
            const h = state.bossVictoryHandle;
            state.bossVictoryHandle = null;
            h.close();
          }
          if (transitioningTo) return;
          state.nav?.popToOverviewFromUi?.();
          switchView('overview', { fromHistory: true, keepBookOpen: false });
          if (unlockAfterCertId) {
            window.setTimeout(() => openBookUnlockModal(unlockAfterCertId), 220);
          }
        }
      };
      overlays?.openOverlay?.('boss-victory', victoryOverlayOpts);
      state.bossVictoryHandle = mod.showBossVictoryOverlay({
        elapsedMs: res.state.elapsedMs,
        bestMs: rec.bestMs,
        isNewRecord: rec.isNewRecord,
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
          if (unlockAfterCertId) {
            window.setTimeout(() => openBookUnlockModal(unlockAfterCertId), 220);
          }
        }
      });
      return;
    }

    if (res.phaseChanged) {
      const nextTargets = getPhaseTargets(state.bossScene, res.newPhase);
      const phases = state.bossScene.boss?.phases || [];
      const info = phases.find((p) => p.phase === res.newPhase);
      flashBossPhaseBanner(info?.name || `PHASE ${res.newPhase}!`);
      mod.playBossSfx('phase', state.soundEnabled);
      mod.vibrateSafe([80, 40, 120], state.soundEnabled);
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

  function getActiveBossSceneForHints() {
    if (state.inBossMode && state.bossScene && state.bossBattle) {
      return { ...state.bossScene, targets: getPhaseTargets(state.bossScene, state.bossBattle.phase) };
    }
    return null;
  }

  return {
    readBossStorage,
    writeBossStorage,
    loadBossModule,
    stopBossTimer,
    teardownBossMode,
    unlockBossAndPersist,
    initBossStateForCurrentBook,
    renderSecretBossSlot,
    renderBossChecklist,
    getActiveBossSceneForHints,
    triggerBossIntro,
    updateBossHud,
    startBossBattle,
    handleBossTargetHit
  };
}
