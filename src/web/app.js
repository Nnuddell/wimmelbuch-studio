import { SceneViewer } from './viewer.js';
import { createNavStackController } from './nav-history.js';
import { showIntroComic } from './intro-comic.js';
import {
  SEEN_INTROS_STORAGE_KEY,
  getSharedAudioCtx,
  hasSeenWorldIntro,
  markWorldIntroSeen,
  unlockStoryAudio,
  showWorldIntroBriefing
} from './story-intro.js';
import { createTutorialCoach } from './tutorial-coach.js';
let qaMod = null;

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
  TRILOGY_MIGRATION_KEY,
  UNLOCKED_BOOKS_KEY,
  FREEPLAY_ALL_KEY,
  LAST_BOOK_KEY,
  INTRO_SEEN_KEY,
  TUTORIAL_COACH_DONE_KEY,
  getBookSeason,
  getSeasonGroups,
  parseProgressionQueryFlags,
  runTrilogyFreshStartMigration,
  sortBooksInCampaignOrder,
  computeBookCompletion,
  computeBookUnlockMap,
  pickInitialBookId,
  shouldAutoShowIntro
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
  buildUpdateBannerText,
  encodeProgressBackup,
  decodeProgressBackup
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
  sceneLoadSeq: 0,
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
  worldIntroHandle: null,
  seenIntros: new Set(),
  tutorialCoach: null,
  bossIntroHandle: null,
  bossVictoryHandle: null,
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

function playChime() {
  if (!state.soundEnabled) return;
  try {
    const ctx = unlockStoryAudio() || getSharedAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const playTone = (freq, start, dur) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };
    playTone(587.33, now, 0.22);
    playTone(880.0, now + 0.11, 0.34);
  } catch {
    // Audio optional
  }
}

function vibrateFeedback(pattern) {
  if (!state.soundEnabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Vibration optional
  }
}

function isStandalonePwa() {
  try {
    return (
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.navigator?.standalone === true
    );
  } catch {
    return false;
  }
}

function enterSearchFullscreen() {
  try {
    if (
      document.fullscreenEnabled &&
      document.documentElement?.requestFullscreen &&
      !document.fullscreenElement &&
      !isStandalonePwa()
    ) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  } catch {
    // Silent fallback (iOS Safari / restricted embeds)
  }
}

function exitSearchFullscreen() {
  try {
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      document.exitFullscreen().catch(() => {});
    }
  } catch {
    // Silent fallback
  }
}

function syncFullscreenButtonVisibility() {
  const fsBtn = document.getElementById('btn-fullscreen');
  if (!fsBtn) return;
  const supported = Boolean(document.fullscreenEnabled && document.documentElement?.requestFullscreen);
  const active = Boolean(document.fullscreenElement);
  const shouldShow = supported && !isStandalonePwa() && !active;
  fsBtn.classList.toggle('hidden', !shouldShow);
  fsBtn.classList.toggle('active', active);
  fsBtn.textContent = active ? '⤓' : '⛶';
}

function clearHudIdleTimer() {
  if (state.hudIdleTimer) {
    window.clearTimeout(state.hudIdleTimer);
    state.hudIdleTimer = 0;
  }
}

function wakeSearchHud() {
  const shell = document.getElementById('search-viewer-shell');
  if (!shell) return;
  shell.classList.remove('hud-idle');
  clearHudIdleTimer();
  if (state.currentView !== 'search') return;
  const sb = document.getElementById('search-sidebar');
  const sidebarOpen = isCompactViewport() && sb && !sb.classList.contains('collapsed');
  const overlayBlocking =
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
    Boolean(state.bossIntroHandle) ||
    Boolean(state.bossVictoryHandle);
  if (overlayBlocking) return;
  state.hudIdleTimer = window.setTimeout(() => {
    const sbNow = document.getElementById('search-sidebar');
    const openNow = isCompactViewport() && sbNow && !sbNow.classList.contains('collapsed');
    if (
      state.currentView === 'search' &&
      !openNow &&
      !state.resetModalOpen &&
      !state.backupModalOpen &&
      !state.lootModalOpen &&
      !state.lootRevealHandle &&
      !state.bookUnlockModalOpen &&
      !state.qaPinModalOpen &&
      !state.qaReportModalOpen &&
      !state.qaEnabled &&
      !state.introComicHandle &&
      !state.bossIntroHandle &&
      !state.bossVictoryHandle
    ) {
      shell.classList.add('hud-idle');
    }
  }, 3000);
}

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
    state.nav?.push('overlay', { id: 'settings-popover' });
  } else if (!fromHistory) {
    state.nav?.popFromUi();
  }
}

function updateSoundUi() {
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
      return localStorage.getItem(lastSceneStorageKey(state.bookId)) || '';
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

function openBackupModal() {
  setSettingsOpen(false, { fromHistory: true });
  const modal = document.getElementById('backup-modal');
  const exportTa = document.getElementById('backup-export-text');
  const importTa = document.getElementById('backup-import-text');
  if (!modal) return;
  const storageObj = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) storageObj[k] = localStorage.getItem(k);
    }
  } catch {
    // Storage optional
  }
  if (exportTa) exportTa.value = encodeProgressBackup(storageObj);
  if (importTa) importTa.value = '';
  const wasOpen = state.backupModalOpen;
  state.backupModalOpen = true;
  modal.classList.remove('hidden');
  if (!wasOpen) {
    state.nav?.push('overlay', { id: 'backup-modal' });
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
  if (!fromHistory) state.nav?.popFromUi();
  wakeSearchHud();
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
    state.qaUnlocked = localStorage.getItem(qaMod.QA_UNLOCKED_KEY) === '1' || hasFlag;
    state.qaEnabled = hasFlag || (state.qaUnlocked && localStorage.getItem(qaMod.QA_ENABLED_KEY) === '1');
    if (hasFlag) {
      localStorage.setItem(qaMod.QA_UNLOCKED_KEY, '1');
      localStorage.setItem(qaMod.QA_ENABLED_KEY, '1');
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
  if (!wasOpen) state.nav?.push('overlay', { id: 'qa-pin' });
  wakeSearchHud();
}

function closeQaPinModal({ fromHistory = false } = {}) {
  const modal = document.getElementById('qa-pin-modal');
  modal?.classList.add('hidden');
  state.qaPendingPin = null;
  if (!state.qaPinModalOpen) return;
  state.qaPinModalOpen = false;
  if (!fromHistory) state.nav?.popFromUi();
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
          await loadBook(p.bookId);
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
  if (!wasOpen) state.nav?.push('overlay', { id: 'qa-report' });
  wakeSearchHud();
}

function closeQaReportModal({ fromHistory = false } = {}) {
  const modal = document.getElementById('qa-report-modal');
  modal?.classList.add('hidden');
  if (!state.qaReportModalOpen) return;
  state.qaReportModalOpen = false;
  if (!fromHistory) state.nav?.popFromUi();
  wakeSearchHud();
}

function getActiveSceneForHints() {
  if (state.inBossMode && state.bossScene && state.bossBattle) {
    return { ...state.bossScene, targets: getPhaseTargets(state.bossScene, state.bossBattle.phase) };
  }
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
    renderBossChecklist(state.bossBattle?.phase || 1);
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
    const icon = document.getElementById('btn-notifications-icon');
    const stateLbl = document.getElementById('btn-notifications-state');
    if (icon) icon.textContent = enabled ? '🔔' : '🔕';
    if (stateLbl) stateLbl.textContent = enabled ? 'An' : 'Aus';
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
        const channelKeys = keys.filter((k) =>
          isDevChannel
            ? k.startsWith('wimmelbuch-pwa-dev-')
            : k.startsWith('wimmelbuch-pwa-') && !k.startsWith('wimmelbuch-pwa-dev-')
        );
        await Promise.all(channelKeys.map((k) => caches.delete(k)));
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
  if (!fromHistory) state.nav?.popFromUi();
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
    state.nav?.push('overlay', { id: 'reset-modal' });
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
  state.viewer3d?.pause();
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
  slot.querySelector('#btn-secret-boss-start')?.addEventListener('click', () => {
    enterSearchFullscreen();
    startBossBattle();
  });
  slot.querySelector('#btn-secret-boss-intro')?.addEventListener('click', () => triggerBossIntro());
  slot.querySelector('#btn-secret-boss-cert')?.addEventListener('click', async () => {
    const mod = await loadBossModule();
    const { total } = computeMainProgress(state.config?.scenes, state.foundByScene);
    state.nav?.push('overlay', { id: 'boss-victory' });
    state.bossVictoryHandle = mod.showBossVictoryOverlay({
      elapsedMs: bestMs || 0,
      bestMs: bestMs || 0,
      isNewRecord: false,
      totalMainTargets: total || 106,
      soundEnabled: state.soundEnabled,
      onReplayFight: () => {
        state.bossVictoryHandle = null;
        state.nav?.popFromUi();
        enterSearchFullscreen();
        startBossBattle();
      },
      onReplayIntro: () => {
        state.bossVictoryHandle = null;
        state.nav?.popFromUi();
        triggerBossIntro();
      },
      onBackOverview: () => {
        state.bossVictoryHandle = null;
        state.nav?.popFromUi();
        switchView('overview');
      }
    });
  });
}

function loadSeenIntros() {
  try {
    const raw = localStorage.getItem(SEEN_INTROS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveSeenIntros() {
  try {
    localStorage.setItem(SEEN_INTROS_STORAGE_KEY, JSON.stringify([...state.seenIntros]));
  } catch {
    // Storage optional
  }
}

function closeWorldIntroIfOpen({ silent = true, fromHistory = true } = {}) {
  if (!state.worldIntroHandle) return;
  const h = state.worldIntroHandle;
  state.worldIntroHandle = null;
  h.close({ silent });
  if (!fromHistory) state.nav?.popFromUi();
}

function openWorldIntroForScene(scene, { onDone = null, markSeen = true } = {}) {
  if (!scene?.storyIntro?.lines?.length) {
    if (typeof onDone === 'function') onDone();
    return;
  }
  closeWorldIntroIfOpen({ silent: true, fromHistory: true });
  unlockStoryAudio();
  state.nav?.push('overlay', { id: 'world-intro' });

  const finishIntro = ({ fromHistory = false } = {}) => {
    state.worldIntroHandle = null;
    if (markSeen) {
      state.seenIntros = markWorldIntroSeen(state.seenIntros, state.bookId, scene.id);
      saveSeenIntros();
    }
    if (!fromHistory) state.nav?.popFromUi();
    wakeSearchHud();
    if (typeof onDone === 'function') onDone();
  };

  state.worldIntroHandle = showWorldIntroBriefing({
    scene,
    bookId: state.bookId,
    resolveAsset: (p) => assetUrl(p),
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

async function triggerBossIntro() {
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
  state.nav?.push('overlay', { id: 'boss-intro' });
  state.bossIntroHandle = mod.runBlackHoleIntro({
    sourceCanvas: state.viewer?.getCanvasElement?.() || null,
    thermosImgUrl,
    worldThumbUrls,
    bossRevealImgUrl,
    bossArenaThumbUrl,
    revealEyes: state.bossScene.revealEyes || { left: [0.45, 0.36], right: [0.55, 0.36] },
    storyIntro: state.bossScene.storyIntro || null,
    resolveAsset: (p) => assetUrl(p),
    soundEnabled: state.soundEnabled,
    onStartBoss: () => {
      state.bossIntroHandle = null;
      state.nav?.popFromUi();
      enterSearchFullscreen();
      startBossBattle();
    },
    onClose: () => {
      state.bossIntroHandle = null;
      state.nav?.popFromUi();
      wakeSearchHud();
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
  state.nav?.push('search', { mode: 'boss' });
  if (isCompactViewport()) setSidebarCollapsed(true, { fromHistory: true });
  else setSidebarCollapsed(false, { fromHistory: true });

  state.inBossMode = true;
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
    const newlyUnlockedIds = recomputeBookUnlocks({ persistNewlyEarned: true });
    renderBooksShelf();
    const unlockAfterCertId = newlyUnlockedIds[0] || null;
    renderBossChecklist(res.newPhase);
    state.viewer.updateState({ foundIds: new Set(res.state.destroyedIds), hintTargetId: null });
    renderSecretBossSlot();
    const { total } = computeMainProgress(state.config?.scenes, state.foundByScene);
    state.nav?.push('overlay', { id: 'boss-victory' });
    state.bossVictoryHandle = mod.showBossVictoryOverlay({
      elapsedMs: res.state.elapsedMs,
      bestMs: rec.bestMs,
      isNewRecord: rec.isNewRecord,
      totalMainTargets: total || 106,
      soundEnabled: state.soundEnabled,
      onReplayFight: () => {
        state.bossVictoryHandle = null;
        state.nav?.popFromUi();
        enterSearchFullscreen();
        startBossBattle();
      },
      onReplayIntro: () => {
        state.bossVictoryHandle = null;
        state.nav?.popFromUi();
        triggerBossIntro();
      },
      onBackOverview: () => {
        state.bossVictoryHandle = null;
        state.nav?.popFromUi();
        switchView('overview');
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
  if (!isQaAllowed()) return false;
  try {
    return localStorage.getItem(FREEPLAY_ALL_KEY) === '1';
  } catch {
    return false;
  }
}

function updateFreeplayUi() {
  const btn = document.getElementById('btn-toggle-freeplay');
  const icon = document.getElementById('btn-freeplay-icon');
  const label = document.getElementById('btn-freeplay-state');
  if (icon) icon.textContent = state.freeplayAll ? '🔓' : '🔒';
  if (label) label.textContent = state.freeplayAll ? 'An' : 'Aus';
  if (btn) {
    btn.classList.toggle('is-active', state.freeplayAll);
    btn.setAttribute('aria-pressed', state.freeplayAll ? 'true' : 'false');
  }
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
      victories[b.id] = localStorage.getItem(getBossStorageKey(BOSS_VICTORY_PREFIX, b.id)) === '1';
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
  if (!state.soundEnabled) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    const now = audioCtx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.0001, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.15, now + i * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.34);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.36);
    });
  } catch {
    // Audio optional
  }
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
  if (!wasOpen) state.nav?.push('overlay', { id: 'book-unlock' });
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
  if (!fromHistory) state.nav?.popFromUi();
  wakeSearchHud();
}

function openIntroComicOverlay({ isFirstLaunch = false } = {}) {
  const panelUrls = Array.isArray(window.__OFFLINE_BUNDLE__?.introAssets) && window.__OFFLINE_BUNDLE__.introAssets.some(Boolean)
    ? window.__OFFLINE_BUNDLE__.introAssets
    : [1, 2, 3, 4].map((n) => `./assets/intro/panel-${n}.webp`);
  const markSeen = () => {
    try {
      localStorage.setItem(INTRO_SEEN_KEY, '1');
    } catch {
      // Storage optional
    }
  };
  state.nav?.push('overlay', { id: 'intro-comic' });
  state.introComicHandle = showIntroComic({
    panelUrls,
    voiceUrls: [1, 2, 3, 4].map((n) => `./assets/intro/voice-${n}.mp3`),
    soundEnabled: state.soundEnabled,
    isFirstLaunch,
    onToggleSound: () => {
      state.soundEnabled = !state.soundEnabled;
      updateSoundUi();
      return state.soundEnabled;
    },
    onFinish: async () => {
      markSeen();
      state.introComicHandle = null;
      state.nav?.popFromUi();
      if (isFirstLaunch) {
        const firstBook = state.books[0]?.id || 'herr-niemand-tutorial';
        if (state.bookId !== firstBook) await loadBook(firstBook);
        enterSearchFullscreen();
        state.currentSceneIdx = 0;
        switchView('search');
      } else {
        wakeSearchHud();
      }
    },
    onClose: () => {
      markSeen();
      state.introComicHandle = null;
      state.nav?.popFromUi();
      wakeSearchHud();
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
      return localStorage.getItem(TUTORIAL_COACH_DONE_KEY) === '1';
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
      localStorage.setItem(TUTORIAL_COACH_DONE_KEY, '1');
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

function switchView(viewName, { fromHistory = false } = {}) {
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
    exitSearchFullscreen();
    if (!fromHistory && prevView === 'search') {
      state.nav?.replaceCurrent('overview', null);
    }
    renderOverview();
  } else if (viewName === 'search') {
    if (prevView !== 'search' && !fromHistory) {
      state.nav?.push('search', { sceneIdx: state.currentSceneIdx });
    }
    if (isCompactViewport()) setSidebarCollapsed(true, { fromHistory: true });
    else setSidebarCollapsed(false, { fromHistory: true });
    state.storyExpanded = false;
    applyStoryDrawerUi();
    requestAnimationFrame(() => {
      activateViewerMode(false);
  state.viewer?.handleResize();
      syncFullscreenButtonVisibility();
    });
    openScene(state.currentSceneIdx);
    wakeSearchHud();
  } else if (viewName === 'editor' && state.studioMode) {
    stopTimer();
    teardownBossMode();
    state.viewer3d?.pause();
    clearHudIdleTimer();
    exitSearchFullscreen();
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

function openLootInventoryModal() {
  setSettingsOpen(false, { fromHistory: true });
  const modal = document.getElementById('loot-inventory-modal');
  const list = document.getElementById('loot-inventory-list');
  const summary = document.getElementById('loot-inventory-summary');
  if (!modal || !list) return;
  const trophies = listCollectedLootTrophies(state.lootInventory);
  if (summary) {
    summary.textContent = trophies.length
      ? `${trophies.length} ${trophies.length === 1 ? 'Müll-Trophäe' : 'Müll-Trophäen'} gesammelt · Gesamtwert: 0,00 €.`
      : 'Sammle versteckte Legendäre Lootboxen in den 3D-Welten, um absurde Müll-Trophäen freizuschalten.';
  }
  if (!trophies.length) {
    list.innerHTML = '<div class="loot-inventory-empty">Noch keine Lootbox geöffnet. Halt in Staffel 2 die Augen offen! 🎁</div>';
  } else {
    list.innerHTML = trophies.map((t) => `
      <div class="loot-trophy-card">
        <span class="loot-trophy-emoji" aria-hidden="true">${escapeHtml(t.emoji || '🎁')}</span>
        <strong class="loot-trophy-name">${escapeHtml(t.name)}</strong>
        <span class="loot-trophy-rarity">${escapeHtml(t.rarity || 'Legendär (wertlos)')}</span>
        <p class="loot-trophy-flavor">${escapeHtml(t.flavor || '')}</p>
        ${t.worldTitle ? `<span class="loot-trophy-world">${escapeHtml(t.worldTitle)}</span>` : ''}
      </div>
    `).join('');
  }
  modal.classList.remove('hidden');
  state.lootModalOpen = true;
  state.nav?.push('overlay', { id: 'loot-modal' });
}

function closeLootInventoryModal({ fromHistory = false } = {}) {
  const modal = document.getElementById('loot-inventory-modal');
  if (!modal || !state.lootModalOpen) return;
  modal.classList.add('hidden');
  state.lootModalOpen = false;
  if (!fromHistory) state.nav?.popFromUi();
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
  const handle = showLootboxRevealOverlay(entry, {
    onClose: () => {
      if (state.lootRevealHandle === handle) state.lootRevealHandle = null;
      if (!closedByNav) state.nav?.popFromUi();
      wakeSearchHud();
      if (!afterCalled) {
        afterCalled = true;
        if (typeof onAfterClose === 'function') onAfterClose();
      }
    }
  });
  state.lootRevealHandle = {
    closeFromHistory: () => {
      closedByNav = true;
      handle.close();
    }
  };
  state.nav?.push('overlay', { id: 'loot-reveal' });
  wakeSearchHud();
}

function closeLootboxReveal({ fromHistory = false } = {}) {
  if (!state.lootRevealHandle) return;
  const h = state.lootRevealHandle;
  state.lootRevealHandle = null;
  if (fromHistory) {
    h.closeFromHistory();
  }
  wakeSearchHud();
}

function renderBooksShelf() {
  const section = document.getElementById('books-shelf-section');
  const switcher = document.getElementById('season-switcher');
  const shelf = document.getElementById('books-shelf');
  const countEl = document.getElementById('books-shelf-count');
  if (!section || !shelf) return;

  if (!Array.isArray(state.books) || state.books.length <= 1) {
    section.classList.add('hidden');
    switcher?.classList.add('hidden');
    shelf.innerHTML = '';
    return;
  }

  recomputeBookUnlocks({ persistNewlyEarned: false });

  const seasonGroups = getSeasonGroups(state.books);
  const activeBookMeta = state.books.find((b) => b.id === state.bookId);
  const activeSeason = getBookSeason(activeBookMeta || state.books[0]);
  const activeGroup = seasonGroups.find((g) => g.season === activeSeason) || seasonGroups[0];
  const shelfBooks = activeGroup ? activeGroup.books : state.books;

  if (switcher) {
    if (seasonGroups.length >= 2) {
      switcher.classList.remove('hidden');
      switcher.innerHTML = '';
      for (const group of seasonGroups) {
        const isCurrent = group.season === activeGroup.season;
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = `season-tab-btn${isCurrent ? ' is-active' : ''}`;
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
        tab.textContent = group.title;
        tab.addEventListener('click', () => {
          if (isCurrent) return;
          const targetBookId = pickInitialBookId(group.books, state.bookUnlockMap, {
            defaultBookId: group.books[0]?.id
          });
          if (targetBookId) {
            try {
              localStorage.setItem(LAST_BOOK_KEY, targetBookId);
            } catch {
              // Storage optional
            }
            loadBook(targetBookId);
          }
        });
        switcher.appendChild(tab);
      }
    } else {
      switcher.classList.add('hidden');
      switcher.innerHTML = '';
    }
  }

  section.classList.remove('hidden');
  const unlockedCount = shelfBooks.filter((b) => state.bookUnlockMap[b.id]?.unlocked !== false).length;
  if (countEl) countEl.textContent = `${unlockedCount} / ${shelfBooks.length} freigeschaltet`;
  shelf.innerHTML = '';

  let activeCard = null;
  shelfBooks.forEach((b, idx) => {
    const isActive = b.id === state.bookId;
    const unlockInfo = state.bookUnlockMap[b.id] || { unlocked: true };
    const isLocked = unlockInfo.unlocked === false;
    const prog = computeBookStoredProgress(b);
    const sceneCount = Number(b.sceneCount || b.scenes?.length || 0);
    const sceneLabel = `${sceneCount} ${sceneCount === 1 ? 'Welt' : 'Welten'}`;
    const coverSrc = b.cover || '';

    const card = document.createElement('button');
    card.type = 'button';
    card.className = `book-shelf-card${isActive ? ' is-active' : ''}${isLocked ? ' is-locked' : ''}`;
    card.dataset.bookId = b.id;
    card.dataset.locked = isLocked ? 'true' : 'false';
    card.setAttribute('role', 'tab');
    card.setAttribute('aria-selected', isActive ? 'true' : 'false');
    card.setAttribute('aria-disabled', isLocked ? 'true' : 'false');

    const pillHtml = isLocked
      ? '<span class="book-shelf-pill is-locked">🔒 Gesperrt</span>'
      : isActive
        ? '<span class="book-shelf-pill is-active">Aktiv</span>'
        : (prog.total > 0 && prog.found === prog.total ? '<span class="book-shelf-pill is-done">✓</span>' : '');

    const metaText = isLocked
      ? (unlockInfo.requiresBoss
        ? `Erst Endboss in Buch ${idx} besiegen`
        : `Erst Buch ${idx} (${unlockInfo.requiresFound}/${unlockInfo.requiresTotal}) abschließen`)
      : `${sceneLabel}${prog.total > 0 ? ` · ${prog.found}/${prog.total}` : ''}`;

    card.innerHTML = `
      <div class="book-shelf-thumb${b.coverLayout === 'spread-wrap' ? ' is-spread-wrap' : ''}">
        ${coverSrc ? `<img src="${escapeHtml(coverSrc)}" alt="${escapeHtml(b.title || b.id)}" loading="lazy">` : ''}
        ${pillHtml}
      </div>
      <div class="book-shelf-body">
        <span class="book-shelf-title">${escapeHtml(b.title || b.id)}</span>
        <span class="book-shelf-meta">${escapeHtml(metaText)}</span>
        <div class="book-shelf-track"><div class="book-shelf-fill" style="width:${isLocked ? 0 : prog.pct}%"></div></div>
      </div>
    `;
    card.addEventListener('click', () => {
      if (isLocked) {
        card.classList.remove('is-shake');
        void card.offsetWidth;
        card.classList.add('is-shake');
        vibrateFeedback([30, 40, 30]);
        const freeplayHint = isQaAllowed() ? ' – oder aktiviere den Freispiel-Modus unter ⚙️.' : '.';
        showToast(
          unlockInfo.requiresBoss
            ? `🔒 Besiege erst den geheimen Endboss in „${unlockInfo.requiresBookTitle}“${freeplayHint}`
            : `🔒 Erst „${unlockInfo.requiresBookTitle}“ zu 100 % abschließen (${unlockInfo.requiresFound}/${unlockInfo.requiresTotal})${freeplayHint}`,
          'info'
        );
        return;
      }
      if (b.id !== state.bookId) {
        try {
          localStorage.setItem(LAST_BOOK_KEY, b.id);
        } catch {
          // Storage optional
        }
        loadBook(b.id);
      }
    });
    if (isActive) activeCard = card;
    shelf.appendChild(card);

    if (idx < shelfBooks.length - 1) {
      const nextBook = shelfBooks[idx + 1];
      const nextUnlocked = state.bookUnlockMap[nextBook.id]?.unlocked !== false;
      const arrow = document.createElement('span');
      arrow.className = `shelf-arrow${nextUnlocked ? ' is-unlocked' : ' is-locked'}`;
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '→';
      shelf.appendChild(arrow);
    }
  });

  if (activeCard && typeof activeCard.scrollIntoView === 'function') {
    requestAnimationFrame(() => {
      activeCard.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    });
  }
}

function renderCharacterDetailDrawer() {
  const drawer = document.getElementById('character-detail-drawer');
  if (!drawer) return;
  const ch = (state.config?.characters || []).find((c) => c.id === state.selectedCharId);
  if (!ch) {
    drawer.classList.add('hidden');
    drawer.innerHTML = '';
    return;
  }
  drawer.innerHTML = `
    <div class="char-detail-avatar" style="border-color:${escapeHtml(ch.markerColor || '#F97316')}">
      <img src="${escapeHtml(assetUrl(ch.avatar || ''))}" alt="${escapeHtml(ch.name)}">
    </div>
    <div class="char-detail-copy">
      <span class="char-role">${escapeHtml(ch.shortLabel || 'Figur')}</span>
      <h3>${escapeHtml(ch.name)}</h3>
      <p>${escapeHtml(ch.description || '')}</p>
    </div>
    <button type="button" class="btn-ghost btn-xs char-detail-close" id="btn-close-char-detail" aria-label="Steckbrief schließen">✕</button>
  `;
  drawer.querySelector('#btn-close-char-detail')?.addEventListener('click', () => {
    state.selectedCharId = null;
    document.querySelectorAll('#characters-grid .char-chip').forEach((el) => {
      el.classList.remove('is-selected');
      el.setAttribute('aria-expanded', 'false');
    });
    renderCharacterDetailDrawer();
  });
  drawer.classList.remove('hidden');
}

function renderOverview() {
  const cfg = state.config;
  if (!cfg) return;
  applyTheme();
  document.title = cfg.meta.title;
  document.getElementById('topbar-title').textContent = cfg.meta.title;

  renderBooksShelf();

  const heroBanner = document.getElementById('hero-banner');
  if (heroBanner) heroBanner.classList.toggle('is-spread-wrap', cfg.cover?.layout === 'spread-wrap');
  document.getElementById('cover-img').src = assetUrl(cfg.cover?.image || '');
  document.getElementById('cover-badge').textContent = cfg.cover?.badgeText || `${getMainScenes().length} Welten`;
  document.getElementById('meta-author').textContent = cfg.meta.author || 'Wimmelbuch Studio';
  document.getElementById('meta-title').textContent = cfg.meta.title;
  document.getElementById('meta-subtitle').textContent = cfg.meta.subtitle;
  document.getElementById('meta-dedication').textContent = cfg.meta.dedication || '';

  const prog = computeMainProgress(cfg.scenes, state.foundByScene);
  const heroPct = prog.total > 0 ? Math.round((prog.found / prog.total) * 100) : 0;
  const heroFill = document.getElementById('hero-progress-fill');
  const heroLbl = document.getElementById('hero-progress-label');
  if (heroFill) heroFill.style.width = `${heroPct}%`;
  if (heroLbl) heroLbl.textContent = `${prog.found} / ${prog.total} gefunden`;

  const charGrid = document.getElementById('characters-grid');
  charGrid.innerHTML = '';
  if (state.selectedCharId && !(cfg.characters || []).some((c) => c.id === state.selectedCharId)) {
    state.selectedCharId = null;
  }
  for (const ch of cfg.characters || []) {
    const isSelected = ch.id === state.selectedCharId;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `char-chip${isSelected ? ' is-selected' : ''}`;
    chip.dataset.charId = ch.id || '';
    chip.setAttribute('aria-expanded', isSelected ? 'true' : 'false');
    chip.innerHTML = `
      <span class="char-chip-avatar" style="border-color:${escapeHtml(ch.markerColor || '#F97316')}">
        <img src="${escapeHtml(assetUrl(ch.avatar || ''))}" alt="${escapeHtml(ch.name)}">
      </span>
      <span class="char-chip-name">${escapeHtml(ch.name)}</span>
    `;
    chip.addEventListener('click', () => {
      if (ch.id === 'thermos' && state.bossScene) {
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
          return;
        }
      }
      state.selectedCharId = state.selectedCharId === ch.id ? null : ch.id;
      document.querySelectorAll('#characters-grid .char-chip').forEach((el) => {
        const active = el.dataset.charId === state.selectedCharId;
        el.classList.toggle('is-selected', active);
        el.setAttribute('aria-expanded', active ? 'true' : 'false');
      });
      renderCharacterDetailDrawer();
    });
    charGrid.appendChild(chip);
  }
  renderCharacterDetailDrawer();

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
    const qaDone = state.qaEnabled && qaMod && Boolean(state.qaReviewed[qaMod.getSceneReviewKey(state.bookId, scene.id)]);
    const qaBadgeHtml = qaDone ? '<span class="scene-qa-badge">✓ QA</span>' : '';

    const card = document.createElement('article');
    card.className = 'scene-card';
    card.dataset.sceneId = scene.id;
    card.innerHTML = `
      <div class="scene-thumb">
        <img src="${escapeHtml(assetUrl(scene.thumb || scene.image))}" alt="${escapeHtml(scene.title)}">
        <span class="scene-num-badge">Szene ${mainIdx + 1}</span>
        ${done ? '<span class="scene-done-badge">✓ Komplett</span>' : ''}
        ${updateBadgeHtml}
        ${qaBadgeHtml}
      </div>
      <div class="scene-card-body">
        <div class="scene-card-tags">
          <span class="meta-tag">${escapeHtml(scene.world || 'Welt')}</span>
          <span class="meta-tag meta-tag-soft">${escapeHtml(scene.style || 'Wimmelbild')}</span>
        </div>
        <h3>${escapeHtml(scene.title)}</h3>
        <div class="scene-stars-row">
          <span class="stars">${renderStars(scene.difficulty)}</span>
          <span class="scene-count-label">${foundCount} / ${targets.length}</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      </div>
    `;
    card.addEventListener('click', () => {
      unlockStoryAudio();
      enterSearchFullscreen();
      state.currentSceneIdx = mainIdx;
      switchView('search');
    });
    sceneGrid.appendChild(card);
  });

  const startBtn = document.getElementById('btn-start-first');
  if (startBtn) {
    const resume = getResumeTargetScene();
    if (!resume.scene) {
      startBtn.textContent = '🔍 Jetzt suchen';
    } else if (resume.allDone) {
      startBtn.textContent = '🔍 Nochmal erkunden';
    } else if (resume.anyFound) {
      startBtn.textContent = `🔍 Weiter in Szene ${resume.idx + 1} (${resume.foundCount}/${resume.total})`;
    } else {
      startBtn.textContent = '🔍 Jetzt suchen';
    }
  }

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
    localStorage.setItem(lastSceneStorageKey(state.bookId), scene.id);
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
  document.getElementById('scene-diff-label').textContent = scene.difficultyLabel || '';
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
      await viewer3d.setScene(assetUrl(scene.glb), getEffectiveSceneTargets(scene, foundSet), {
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
      ? { ...scene.tiles, items: scene.tiles.items.map((p) => assetUrl(p)) }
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
      showToast('Szenenbild konnte nicht geladen werden.', 'error');
    }
  }

  if (mySeq !== state.sceneLoadSeq || state.currentView !== 'search' || state.inBossMode) return;

  const allDone = scene.targets.length > 0 && scene.targets.every((t) => foundSet.has(t.id));
  const afterSceneReady = () => {
    if (allDone) {
      stopTimer();
      document.getElementById('scene-complete-banner').classList.remove('hidden');
      document.getElementById('complete-stats').textContent = 'Du hast hier bereits alle Ziele entdeckt!';
    } else {
      startTimer();
    }
    ensureTutorialCoach(scene);
    syncQaUi();
  };

  if (
    hasVoiceIntro &&
    !skipIntro &&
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
  renderSecretBossSlot();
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
    renderBossChecklist(state.bossBattle?.phase || 1);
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
    if (openedLootReveal) {
      lootAfterClose = () => openBookUnlockModal(nextBookId);
    } else {
      window.setTimeout(() => {
        openBookUnlockModal(nextBookId);
      }, 600);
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
          wakeSearchHud();
          return;
        }
        if (oid === 'intro-comic' && state.introComicHandle) {
          state.introComicHandle.close();
          state.introComicHandle = null;
          wakeSearchHud();
          return;
        }
        if (oid === 'boss-intro' && state.bossIntroHandle) {
          state.bossIntroHandle.close();
          state.bossIntroHandle = null;
          wakeSearchHud();
          return;
        }
        if (oid === 'boss-victory' && state.bossVictoryHandle) {
          state.bossVictoryHandle.close();
          state.bossVictoryHandle = null;
          wakeSearchHud();
          return;
        }
        if (oid === 'sheet') {
          setSidebarCollapsed(true, { fromHistory: true });
          return;
        }
      }
      if (next?.level === 'overview' && state.currentView === 'search') {
        switchView('overview', { fromHistory: true });
      } else if (next?.level === 'search' && state.currentView !== 'search') {
        switchView('search', { fromHistory: true });
      }
    }
  });
  state.seenIntros = loadSeenIntros();
  state.lootInventory = readJsonStorage(LOOT_INVENTORY_STORAGE_KEY, {});
  updateLootInventoryUi();
  state.nav.init('overview', null);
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
      runTrilogyFreshStartMigration(
        typeof localStorage !== 'undefined' ? localStorage : null,
        { search: window.location.search, studioMode: false }
      );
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
        if (staticMeta.multiBook && Array.isArray(staticMeta.books) && staticMeta.books.length > 0) {
          state.staticMultiBook = true;
          state.books = sortBooksInCampaignOrder(staticMeta.books);
          recomputeBookUnlocks({ persistNewlyEarned: true });
          const flags = parseProgressionQueryFlags(window.location.search);
          const lastBookId = (() => {
            try {
              return localStorage.getItem(LAST_BOOK_KEY) || '';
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
        initPwaUpdater(staticMeta);
      }

      const introSeen = (() => {
        try {
          return localStorage.getItem(INTRO_SEEN_KEY) === '1';
        } catch {
          return false;
        }
      })();
      if (shouldAutoShowIntro({
        introSeen,
        studioMode: state.studioMode,
        offlineBundle: Boolean(window.__OFFLINE_BUNDLE__),
        search: window.location.search
      })) {
        openIntroComicOverlay({ isFirstLaunch: true });
      }
    }
  }
  updateFreeplayUi();

  // Events
  document.getElementById('btn-home').addEventListener('click', () => switchView('overview'));
  document.getElementById('btn-back-overview').addEventListener('click', () => switchView('overview'));
  document.getElementById('btn-start-first').addEventListener('click', () => {
    unlockStoryAudio();
    enterSearchFullscreen();
    const resume = getResumeTargetScene();
    state.currentSceneIdx = resume.idx;
    switchView('search');
  });

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.view === 'search') enterSearchFullscreen();
      switchView(btn.dataset.view);
    });
  });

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

  document.getElementById('btn-sound').addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    updateSoundUi();
    showToast(state.soundEnabled ? 'Sound & Haptik aktiviert.' : 'Sound & Haptik stumm.');
  });

  document.getElementById('btn-replay-intro')?.addEventListener('click', () => {
    setSettingsOpen(false, { fromHistory: true });
    openIntroComicOverlay({ isFirstLaunch: false });
  });

  document.getElementById('btn-toggle-freeplay')?.addEventListener('click', () => {
    if (!isQaAllowed()) return;
    state.freeplayAll = !state.freeplayAll;
    try {
      localStorage.setItem(FREEPLAY_ALL_KEY, state.freeplayAll ? '1' : '0');
    } catch {
      // Storage optional
    }
    updateFreeplayUi();
    recomputeBookUnlocks({ persistNewlyEarned: false });
    renderBooksShelf();
    showToast(
      state.freeplayAll
        ? '🔓 Freispiel-Modus aktiv – alle Bücher freigeschaltet!'
        : '🔒 Freispiel-Modus aus – Bücher folgen wieder der Reihe nach.',
      state.freeplayAll ? 'success' : 'info'
    );
  });

  document.getElementById('btn-unlock-open-book')?.addEventListener('click', async () => {
    const targetId = state.pendingUnlockBookId;
    closeBookUnlockModal();
    if (targetId) {
      try {
        localStorage.setItem(LAST_BOOK_KEY, targetId);
      } catch {
        // Storage optional
      }
      await loadBook(targetId);
      switchView('overview');
    }
  });
  document.getElementById('btn-unlock-stay')?.addEventListener('click', () => closeBookUnlockModal());
  document.getElementById('book-unlock-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeBookUnlockModal();
  });

  document.getElementById('btn-loot-inventory')?.addEventListener('click', () => openLootInventoryModal());
  document.getElementById('btn-close-loot-modal')?.addEventListener('click', () => closeLootInventoryModal());
  document.getElementById('loot-inventory-modal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeLootInventoryModal();
  });

  document.getElementById('btn-backup-open')?.addEventListener('click', () => openBackupModal());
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
    const res = decodeProgressBackup(ta?.value || '');
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    try {
      for (const [k, v] of Object.entries(res.entries)) {
        localStorage.setItem(k, v);
      }
      localStorage.setItem(TRILOGY_MIGRATION_KEY, '1');
    } catch {
      showToast('Speichern fehlgeschlagen (Speicher voll/gesperrt).', 'error');
      return;
    }
    state.freeplayAll = readFreeplayAll();
    updateFreeplayUi();
    loadProgress();
    state.lootInventory = readJsonStorage(LOOT_INVENTORY_STORAGE_KEY, {});
    updateLootInventoryUi();
    state.seenIntros = loadSeenIntros();
    recomputeBookUnlocks({ persistNewlyEarned: false });
    initBossStateForCurrentBook();
    renderOverview();
    closeBackupModal();
    showToast(`Spielstand geladen (${res.stats.totalFound} Funde wiederhergestellt)!`, 'success');
  });

  document.getElementById('btn-quick-pdf')?.addEventListener('click', triggerBuildPdf);

  document.getElementById('btn-reset-progress').addEventListener('click', () => {
    if (!window.confirm('Fortschritt für dieses Buch wirklich komplett zurücksetzen? (Bereits freigeschaltete Bücher bleiben offen.)')) return;
    state.foundByScene = {};
    state.hashesByScene = {};
    saveProgress();
    saveHashes();
    setSettingsOpen(false);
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

  // Swipe-down to close bottom-sheet via drag handle
  const dragHandle = document.getElementById('sheet-drag-handle');
  if (dragHandle) {
    let startY = null;
    dragHandle.addEventListener('pointerdown', (e) => {
      startY = e.clientY;
    });
    dragHandle.addEventListener('pointerup', (e) => {
      if (startY !== null && e.clientY - startY > 44) {
        setSidebarCollapsed(true);
      }
      startY = null;
    });
    dragHandle.addEventListener('pointercancel', () => {
      startY = null;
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
      verLabel.addEventListener('click', async () => {
        if (state.qaUnlocked) return;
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
            localStorage.setItem(mod.QA_UNLOCKED_KEY, '1');
            localStorage.setItem(mod.QA_ENABLED_KEY, '1');
          } catch {
            // Storage optional
          }
          syncQaUi();
          renderOverview();
          showToast('🛠️ Entwickler-Prüf-Modus freigeschaltet!', 'success');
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
      localStorage.setItem(mod.QA_ENABLED_KEY, state.qaEnabled ? '1' : '0');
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
  document.getElementById('btn-qa-clear-pins')?.addEventListener('click', () => {
    if (!state.qaPins.length) return;
    if (!window.confirm(`Alle ${state.qaPins.length} Fehler-Pins wirklich löschen?`)) return;
    state.qaPins = [];
    saveQaPins();
    syncQaUi();
    openQaReportModal();
  });

  const fsBtn = document.getElementById('btn-fullscreen');
  if (fsBtn && document.fullscreenEnabled && document.documentElement.requestFullscreen) {
    fsBtn.addEventListener('click', async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch {
        // Silent fallback
      }
      wakeSearchHud();
    });
    document.addEventListener('fullscreenchange', () => {
      syncFullscreenButtonVisibility();
      activateViewerMode(false);
  state.viewer?.handleResize();
      requestAnimationFrame(() => state.viewer?.handleResize());
    });
  }
  syncFullscreenButtonVisibility();

  window.addEventListener('resize', () => applyStoryDrawerUi());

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
  console.error(err);
  showToast(`Startfehler: ${err.message}`, 'error');
});
