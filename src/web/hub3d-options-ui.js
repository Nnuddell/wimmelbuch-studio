import { escapeHtml as esc } from './utils/html.js';

export function createHub3dOptionsUi({
  panelEl = null,
  actions = {}
} = {}) {
  let visible = false;
  let lastState = {};
  let currentStructKey = '';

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

  function normalizeState(st) {
    const soundOn = st.soundEnabled !== false;
    const fsSupported = Boolean(st.fullscreenSupported);
    const fsActive = Boolean(st.fullscreenActive);
    const directOn = Boolean(st.directToShelf);
    const sitAnimOn = st.sitAnimEnabled !== false;
    const notifyOn = Boolean(st.notifyEnabled);
    const hasUpdates = Boolean(st.hasUpdates);
    const devAllowed = Boolean(st.isDevAllowed);
    const freeplayOn = Boolean(st.freeplayAll);
    const qaUnlocked = Boolean(st.qaUnlocked);
    const qaOn = Boolean(st.qaEnabled);
    const versionLabel = String(st.versionLabel || '').trim();
    return {
      soundOn,
      fsSupported,
      fsActive,
      directOn,
      sitAnimOn,
      notifyOn,
      hasUpdates,
      devAllowed,
      freeplayOn,
      qaUnlocked,
      qaOn,
      versionLabel
    };
  }

  function getStructKey(n) {
    return `${n.fsSupported}|${n.hasUpdates}|${n.devAllowed}|${n.qaUnlocked}|${Boolean(n.versionLabel)}`;
  }

  function patchSwitchEl(btn, { checked, icon, sub }) {
    if (!btn) return;
    btn.classList?.toggle('is-active', Boolean(checked));
    btn.setAttribute?.('aria-checked', checked ? 'true' : 'false');
    const sw = btn.querySelector?.('.hub3d-switch');
    sw?.classList?.toggle('is-on', Boolean(checked));
    const iconEl = btn.querySelector?.('.hub3d-opt-tile-icon, .hub3d-opt-icon');
    if (iconEl && icon !== undefined) iconEl.textContent = icon;
    const subEl = btn.querySelector?.('.hub3d-opt-tile-sub, .hub3d-opt-sub');
    if (subEl && sub !== undefined) subEl.textContent = sub;
  }

  function patchInPlace(n) {
    if (!panelEl) return;
    const q = (id) => panelEl.querySelector?.(`[data-opt-action="${id}"]`);
    patchSwitchEl(q('sound'), {
      checked: n.soundOn,
      icon: n.soundOn ? '🔊' : '🔇',
      sub: n.soundOn ? 'Plattenspieler an' : 'Stumm'
    });
    if (n.fsSupported) {
      patchSwitchEl(q('fullscreen'), {
        checked: n.fsActive,
        icon: n.fsActive ? '⤓' : '⛶',
        sub: n.fsActive ? 'Aktiv' : 'Fenster'
      });
    }
    patchSwitchEl(q('direct-shelf'), {
      checked: n.directOn,
      icon: '🚪',
      sub: n.directOn ? 'Direkt ins Zimmer' : 'An der Tür'
    });
    patchSwitchEl(q('sit-anim'), {
      checked: n.sitAnimOn,
      icon: '🛋️',
      sub: n.sitAnimOn ? 'Sanft animiert' : 'Direkt'
    });
    if (n.hasUpdates) {
      patchSwitchEl(q('notifications'), {
        checked: n.notifyOn,
        icon: n.notifyOn ? '🔔' : '🔕',
        sub: n.notifyOn ? 'Benachrichtigungen aktiv' : 'Stummgeschaltet'
      });
    }
    if (n.devAllowed) {
      patchSwitchEl(q('freeplay'), {
        checked: n.freeplayOn,
        icon: n.freeplayOn ? '🔓' : '🔒',
        sub: n.freeplayOn ? 'Freispiel aktiv' : 'Kampagnen-Reihenfolge'
      });
      if (n.qaUnlocked) {
        patchSwitchEl(q('qa'), {
          checked: n.qaOn,
          icon: '🛠️',
          sub: n.qaOn ? 'QA-Overlay sichtbar' : 'Ausgeblendet'
        });
      }
    }
    const footerEl = panelEl.querySelector?.('.hub3d-opt-footer');
    if (footerEl && n.versionLabel) footerEl.textContent = n.versionLabel;
  }

  function renderFull(n) {
    if (!panelEl) return;
    const prevScroll = panelEl.querySelector?.('.hub3d-opt-scroll')?.scrollTop || 0;
    const tiles = [
      tileHtml({
        id: 'sound',
        icon: n.soundOn ? '🔊' : '🔇',
        label: 'Sound & Haptik',
        sub: n.soundOn ? 'Plattenspieler an' : 'Stumm',
        checked: n.soundOn
      }),
      ...(n.fsSupported
        ? [tileHtml({
            id: 'fullscreen',
            icon: n.fsActive ? '⤓' : '⛶',
            label: 'Vollbild',
            sub: n.fsActive ? 'Aktiv' : 'Fenster',
            checked: n.fsActive
          })]
        : []),
      tileHtml({
        id: 'direct-shelf',
        icon: '🚪',
        label: 'Direktstart',
        sub: n.directOn ? 'Direkt ins Zimmer' : 'An der Tür',
        checked: n.directOn
      }),
      tileHtml({
        id: 'sit-anim',
        icon: '🛋️',
        label: 'Kamerafahrt',
        sub: n.sitAnimOn ? 'Sanft animiert' : 'Direkt',
        checked: n.sitAnimOn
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
            ${n.hasUpdates ? rowHtml({ id: 'notifications', icon: n.notifyOn ? '🔔' : '🔕', label: 'Update-Hinweise', sub: n.notifyOn ? 'Benachrichtigungen aktiv' : 'Stummgeschaltet', checked: n.notifyOn }) : ''}
            ${n.hasUpdates ? rowHtml({ id: 'check-update', icon: '🔄', label: 'Nach Updates suchen', sub: 'Auf neue Welten prüfen' }) : ''}
            ${rowHtml({ id: 'reset', icon: '🗑️', label: 'Fortschritt zurücksetzen', sub: 'Aktuelles Buch neu starten', danger: true })}
          </div>
        </section>

        ${n.devAllowed ? `
          <section class="hub3d-opt-group is-dev-group">
            <h3 class="hub3d-opt-group-title">🛠️ Entwickler (DEV)</h3>
            <div class="hub3d-opt-card is-dev-card">
              ${rowHtml({ id: 'freeplay', icon: n.freeplayOn ? '🔓' : '🔒', label: 'Alle Bücher freischalten', sub: n.freeplayOn ? 'Freispiel aktiv' : 'Kampagnen-Reihenfolge', checked: n.freeplayOn })}
              ${n.qaUnlocked ? rowHtml({ id: 'qa', icon: '🛠️', label: 'Prüf-Modus', sub: n.qaOn ? 'QA-Overlay sichtbar' : 'Ausgeblendet', checked: n.qaOn }) : ''}
            </div>
          </section>
        ` : ''}

        ${n.versionLabel ? (n.devAllowed
          ? `<button type="button" class="hub3d-opt-footer is-dev-tappable" data-opt-action="version-tap">${esc(n.versionLabel)}</button>`
          : `<div class="hub3d-opt-footer">${esc(n.versionLabel)}</div>`) : ''}
      </div>
    `;
    const nextScroll = panelEl.querySelector?.('.hub3d-opt-scroll');
    if (nextScroll && prevScroll > 0) nextScroll.scrollTop = prevScroll;
    currentStructKey = getStructKey(n);
  }

  function render() {
    if (!panelEl) return;
    const n = normalizeState(lastState || {});
    const structKey = getStructKey(n);
    if (!currentStructKey || structKey !== currentStructKey) {
      renderFull(n);
    } else {
      patchInPlace(n);
    }
  }

  const actionMap = {
    'close-panel': () => actions.onClose?.(),
    sound: () => actions.onToggleSound?.(),
    fullscreen: () => actions.onToggleFullscreen?.(),
    'toggle-hub3d': () => actions.onToggleHub3d?.(),
    'story-intro': () => actions.onPlayStoryIntro?.(),
    'replay-intro': () => actions.onReplayRoomIntro?.(),
    'direct-shelf': () => actions.onToggleDirectShelf?.(),
    'sit-anim': () => actions.onToggleSitAnim?.(),
    backup: () => actions.onOpenBackup?.(),
    notifications: () => actions.onToggleNotifications?.(),
    'check-update': () => actions.onCheckUpdate?.(),
    reset: () => actions.onResetProgress?.(),
    freeplay: () => actions.onToggleFreeplay?.(),
    qa: () => actions.onToggleQa?.(),
    'version-tap': () => actions.onVersionTap?.()
  };

  const onPanelClick = (e) => {
    const btn = e?.target?.closest?.('[data-opt-action]');
    if (!btn || !panelEl?.contains?.(btn)) return;
    e.stopPropagation?.();
    const act = btn.dataset?.optAction;
    if (act && actionMap[act]) actionMap[act]();
  };

  panelEl?.addEventListener?.('click', onPanelClick);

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
    currentStructKey = '';
    panelEl?.removeEventListener?.('click', onPanelClick);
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
