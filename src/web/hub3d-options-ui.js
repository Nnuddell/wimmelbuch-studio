import { escapeHtml as esc } from './utils/html.js';

export function createHub3dOptionsUi({
  panelEl = null,
  actions = {}
} = {}) {
  let visible = false;
  let lastState = {};

  function switchHtml(checked) {
    return `<span class="hub3d-switch${checked ? ' is-on' : ''}" aria-hidden="true"><span class="hub3d-switch-thumb"></span></span>`;
  }

  function tileHtml({ id, icon, label, sub, checked }) {
    return `
      <button type="button" class="hub3d-opt-tile${checked ? ' is-active' : ''}" data-opt-action="${esc(id)}" role="switch" aria-checked="${checked ? 'true' : 'false'}">
        <div class="hub3d-opt-tile-top">
          <span class="hub3d-opt-tile-icon" aria-hidden="true">${esc(icon)}</span>
          ${switchHtml(checked)}
        </div>
        <div class="hub3d-opt-tile-copy">
          <span class="hub3d-opt-tile-label">${esc(label)}</span>
          <span class="hub3d-opt-tile-sub">${esc(sub)}</span>
        </div>
      </button>
    `;
  }

  function rowHtml({ id, icon, label, sub = '', checked = null, danger = false }) {
    const isSwitch = checked !== null;
    const roleAttr = isSwitch ? ` role="switch" aria-checked="${checked ? 'true' : 'false'}"` : '';
    const cls = `hub3d-opt-row${checked ? ' is-active' : ''}${danger ? ' is-danger' : ''}`;
    return `
      <button type="button" class="${cls}" data-opt-action="${esc(id)}"${roleAttr}>
        <span class="hub3d-opt-icon" aria-hidden="true">${esc(icon)}</span>
        <span class="hub3d-opt-row-copy">
          <span class="hub3d-opt-label">${esc(label)}</span>
          ${sub ? `<span class="hub3d-opt-sub">${esc(sub)}</span>` : ''}
        </span>
        ${isSwitch ? switchHtml(checked) : '<span class="hub3d-opt-chevron" aria-hidden="true">›</span>'}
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
    const versionLabel = String(st.versionLabel || '').trim();

    const tiles = [
      tileHtml({
        id: 'sound',
        icon: soundOn ? '🔊' : '🔇',
        label: 'Sound & Haptik',
        sub: soundOn ? 'Plattenspieler an' : 'Stumm',
        checked: soundOn
      }),
      ...(fsSupported
        ? [tileHtml({
            id: 'fullscreen',
            icon: fsActive ? '⤓' : '⛶',
            label: 'Vollbild',
            sub: fsActive ? 'Aktiv' : 'Fenster',
            checked: fsActive
          })]
        : []),
      tileHtml({
        id: 'direct-shelf',
        icon: '🚪',
        label: 'Direktstart',
        sub: directOn ? 'Direkt ins Zimmer' : 'An der Tür',
        checked: directOn
      }),
      tileHtml({
        id: 'sit-anim',
        icon: '🛋️',
        label: 'Kamerafahrt',
        sub: sitAnimOn ? 'Sanft animiert' : 'Direkt',
        checked: sitAnimOn
      })
    ].join('');

    panelEl.innerHTML = `
      <div class="hub3d-opt-sheet-grip" aria-hidden="true"><span></span></div>
      <div class="hub3d-opt-head">
        <div>
          <span class="hub3d-opt-eyebrow">☕ Kaffee- &amp; Vinyl-Bar</span>
          <strong>Einstellungen</strong>
        </div>
        <button type="button" class="hub3d-card-close" data-opt-action="close-panel" aria-label="Optionen schließen">✕</button>
      </div>
      <div class="hub3d-opt-scroll">
        <div class="hub3d-opt-tiles">${tiles}</div>

        <section class="hub3d-opt-group">
          <h3 class="hub3d-opt-group-title">Wohnung &amp; Geschichte</h3>
          <div class="hub3d-opt-card">
            ${rowHtml({ id: 'toggle-hub3d', icon: '🏡', label: '3D-Wohnzimmer', sub: 'Echtzeit-3D · Aus für 2D-Regal', checked: true })}
            ${rowHtml({ id: 'story-intro', icon: '🎬', label: 'Story-Intro abspielen', sub: '4-Tafel-Comic von Staffel I' })}
            ${rowHtml({ id: 'replay-intro', icon: '🎥', label: 'Flur-Intro nochmal', sub: 'Durch die Wohnungstür eintreten' })}
          </div>
        </section>

        <section class="hub3d-opt-group">
          <h3 class="hub3d-opt-group-title">Spielstand &amp; App</h3>
          <div class="hub3d-opt-card">
            ${rowHtml({ id: 'backup', icon: '💾', label: 'Spielstand sichern / laden', sub: 'Offline-Backup-Code WB1-…' })}
            ${st.hasUpdates ? rowHtml({ id: 'notifications', icon: notifyOn ? '🔔' : '🔕', label: 'Update-Hinweise', sub: notifyOn ? 'Benachrichtigungen aktiv' : 'Stummgeschaltet', checked: notifyOn }) : ''}
            ${st.hasUpdates ? rowHtml({ id: 'check-update', icon: '🔄', label: 'Nach Updates suchen', sub: 'Auf neue Welten prüfen' }) : ''}
            ${rowHtml({ id: 'reset', icon: '🗑️', label: 'Fortschritt zurücksetzen', sub: 'Aktuelles Buch neu starten', danger: true })}
          </div>
        </section>

        ${devAllowed ? `
          <section class="hub3d-opt-group is-dev-group">
            <h3 class="hub3d-opt-group-title">🛠️ Entwickler (DEV)</h3>
            <div class="hub3d-opt-card is-dev-card">
              ${rowHtml({ id: 'freeplay', icon: freeplayOn ? '🔓' : '🔒', label: 'Alle Bücher freischalten', sub: freeplayOn ? 'Freispiel aktiv' : 'Kampagnen-Reihenfolge', checked: freeplayOn })}
              ${qaUnlocked ? rowHtml({ id: 'qa', icon: '🛠️', label: 'Prüf-Modus', sub: qaOn ? 'QA-Overlay sichtbar' : 'Ausgeblendet', checked: qaOn }) : ''}
            </div>
          </section>
        ` : ''}

        ${versionLabel ? (devAllowed
          ? `<button type="button" class="hub3d-opt-footer is-dev-tappable" data-opt-action="version-tap">${esc(versionLabel)}</button>`
          : `<div class="hub3d-opt-footer">${esc(versionLabel)}</div>`) : ''}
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
          'toggle-hub3d': actions.onToggleHub3d,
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
          'version-tap': actions.onVersionTap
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
