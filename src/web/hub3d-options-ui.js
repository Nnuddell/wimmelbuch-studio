import { escapeHtml as esc } from './utils/html.js';

export function createHub3dOptionsUi({
  panelEl = null,
  actions = {}
} = {}) {
  let visible = false;
  let lastState = {};

  function rowHtml({ id, icon, label, stateText = '', active = false, danger = false, pressed = null }) {
    const cls = `hub3d-opt-row${active ? ' is-active' : ''}${danger ? ' is-danger' : ''}`;
    const ariaPressed = pressed === null ? '' : ` aria-pressed="${pressed ? 'true' : 'false'}"`;
    return `
      <button type="button" class="${cls}" data-opt-action="${esc(id)}"${ariaPressed}>
        <span class="hub3d-opt-icon" aria-hidden="true">${esc(icon)}</span>
        <span class="hub3d-opt-label">${esc(label)}</span>
        ${stateText ? `<span class="hub3d-opt-state">${esc(stateText)}</span>` : ''}
      </button>
    `;
  }

  function render() {
    if (!panelEl) return;
    const st = lastState || {};
    const soundOn = st.soundEnabled !== false;
    const fsSupported = Boolean(st.fullscreenSupported);
    const fsActive = Boolean(st.fullscreenActive);
    const directOn = Boolean(st.directToShelf);
    const sitAnimOn = st.sitAnimEnabled !== false;
    const notifyOn = Boolean(st.notifyEnabled);
    const devAllowed = Boolean(st.isDevAllowed);
    const freeplayOn = Boolean(st.freeplayAll);
    const qaUnlocked = Boolean(st.qaUnlocked);
    const qaOn = Boolean(st.qaEnabled);

    panelEl.innerHTML = `
      <div class="hub3d-opt-head">
        <div>
          <span class="hub3d-opt-eyebrow">☕ Kaffee- &amp; Vinyl-Bar</span>
          <strong>Optionen</strong>
        </div>
        <button type="button" class="hub3d-card-close" data-opt-action="close-panel" aria-label="Optionen schließen">✕</button>
      </div>
      <div class="hub3d-opt-scroll">
        <div class="hub3d-opt-group">
          <div class="hub3d-opt-group-title">🎵 Audio &amp; Plattenspieler</div>
          ${rowHtml({ id: 'sound', icon: soundOn ? '🔊' : '🔇', label: 'Sound & Haptik', stateText: soundOn ? 'An' : 'Aus', active: soundOn, pressed: soundOn })}
          ${fsSupported ? rowHtml({ id: 'fullscreen', icon: fsActive ? '⤓' : '⛶', label: 'Vollbildmodus', stateText: fsActive ? 'An' : 'Aus', active: fsActive, pressed: fsActive }) : ''}
          ${rowHtml({ id: 'story-intro', icon: '🎬', label: 'Story-Intro abspielen' })}
        </div>

        <div class="hub3d-opt-group">
          <div class="hub3d-opt-group-title">🏡 Wohnung &amp; Steuerung</div>
          ${rowHtml({ id: 'replay-intro', icon: '🎥', label: 'Flur-Intro nochmal' })}
          ${rowHtml({ id: 'direct-shelf', icon: '🚪', label: 'Direkt ins Zimmer', stateText: directOn ? 'An' : 'Aus', active: directOn, pressed: directOn })}
          ${rowHtml({ id: 'sit-anim', icon: '🛋️', label: 'Kamerafahrt Sessel & Regal', stateText: sitAnimOn ? 'An' : 'Aus', active: sitAnimOn, pressed: sitAnimOn })}
        </div>

        <div class="hub3d-opt-group">
          <div class="hub3d-opt-group-title">💾 Spielstand &amp; Updates</div>
          ${rowHtml({ id: 'backup', icon: '💾', label: 'Spielstand sichern / laden' })}
          ${st.hasUpdates ? rowHtml({ id: 'notifications', icon: notifyOn ? '🔔' : '🔕', label: 'Update-Hinweise', stateText: notifyOn ? 'An' : 'Aus', active: notifyOn, pressed: notifyOn }) : ''}
          ${st.hasUpdates ? rowHtml({ id: 'check-update', icon: '🔄', label: 'Nach Updates suchen' }) : ''}
          ${rowHtml({ id: 'reset', icon: '🗑️', label: 'Fortschritt zurücksetzen', danger: true })}
        </div>

        ${devAllowed ? `
          <div class="hub3d-opt-group is-dev-group">
            <div class="hub3d-opt-group-title">🛠️ DEV</div>
            ${rowHtml({ id: 'freeplay', icon: freeplayOn ? '🔓' : '🔒', label: 'Alle Bücher freischalten', stateText: freeplayOn ? 'An' : 'Aus', active: freeplayOn, pressed: freeplayOn })}
            ${qaUnlocked ? rowHtml({ id: 'qa', icon: '🛠️', label: 'Prüf-Modus', stateText: qaOn ? 'An' : 'Aus', active: qaOn, pressed: qaOn }) : ''}
            ${rowHtml({ id: 'exit-beta', icon: '↩️', label: 'Zurück zum 2D-Regal' })}
          </div>
        ` : ''}
      </div>
    `;

    panelEl.querySelectorAll('[data-opt-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = btn.dataset.optAction;
        if (act === 'close-panel') {
          actions.onClose?.();
          return;
        }
        const map = {
          sound: actions.onToggleSound,
          fullscreen: actions.onToggleFullscreen,
          'story-intro': actions.onPlayStoryIntro,
          'replay-intro': actions.onReplayRoomIntro,
          'direct-shelf': actions.onToggleDirectShelf,
          'sit-anim': actions.onToggleSitAnim,
          backup: actions.onOpenBackup,
          notifications: actions.onToggleNotifications,
          'check-update': actions.onCheckUpdate,
          reset: actions.onResetProgress,
          freeplay: actions.onToggleFreeplay,
          qa: actions.onToggleQa,
          'exit-beta': actions.onExitBeta
        };
        map[act]?.();
      });
    });
  }

  function update(optionsState = {}) {
    lastState = optionsState || {};
    if (visible) render();
  }

  function setVisible(nextVisible) {
    visible = Boolean(nextVisible);
    if (!panelEl) return;
    panelEl.classList.toggle('hidden', !visible);
    if (visible) render();
  }

  function dispose() {
    visible = false;
    if (panelEl) {
      panelEl.classList.add('hidden');
      panelEl.innerHTML = '';
    }
  }

  return {
    update,
    setVisible,
    isVisible: () => visible,
    dispose
  };
}
