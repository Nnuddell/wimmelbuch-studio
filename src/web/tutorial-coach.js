import { escapeHtml } from './utils/html.js';

const STEPS = [
  {
    id: 'zoom',
    title: 'Schritt 1/4 · Reinzoomen',
    text: 'Tippe doppelt ins Bild, ziehe mit zwei Fingern auf oder nutze „+“, um Details ganz nah zu sehen.',
    actionLabel: 'Weiter →'
  },
  {
    id: 'find',
    title: 'Schritt 2/4 · Suchen & Finden',
    text: 'Schiebe das Bild herum und tippe Herrn Niemand im roten Bademantel (oder ein anderes Ziel) an!',
    actionLabel: 'Weiter →'
  },
  {
    id: 'hint',
    title: 'Schritt 3/4 · Suchliste & Tipp',
    text: 'Öffne links oben „☰ Ziele“ und probiere bei einem offenen Ziel „💡 Tipp“ aus, falls du mal festhängst.',
    actionLabel: 'Verstanden →'
  },
  {
    id: 'finish',
    title: 'Schritt 4/4 · Markierungen & Zurück',
    text: 'Mit „👁“ blendest du Fund-Kreise aus, und mit „←“ (oder Zurückwischen) kommst du zurück. Finde alle 6 Ziele, um Akte 01 freizuschalten!',
    actionLabel: 'Los geht’s! ✓'
  }
];

export function createTutorialCoach({ containerEl, onComplete = null, onSkip = null } = {}) {
  let active = false;
  let stepIdx = 0;
  let cardEl = null;
  let initialZoomSeen = false;

  const ensureCard = () => {
    if (!containerEl) return null;
    if (!cardEl) {
      cardEl = document.createElement('div');
      cardEl.className = 'tutorial-coach-card';
      cardEl.id = 'tutorial-coach-card';
      cardEl.setAttribute('role', 'region');
      cardEl.setAttribute('aria-live', 'polite');
      containerEl.innerHTML = '';
      containerEl.appendChild(cardEl);
    }
    return cardEl;
  };

  const render = () => {
    if (!active || !containerEl) {
      if (containerEl) {
        containerEl.classList.add('hidden');
        containerEl.innerHTML = '';
      }
      cardEl = null;
      return;
    }

    const step = STEPS[stepIdx];
    const card = ensureCard();
    if (!card || !step) return;

    containerEl.classList.remove('hidden');
    card.dataset.step = step.id;
    card.innerHTML = `
      <div class="coach-head">
        <div class="coach-title-group">
          <span class="coach-badge">TUTORIAL</span>
          <strong>${escapeHtml(step.title)}</strong>
        </div>
        <button type="button" class="coach-skip-btn" id="btn-coach-skip" aria-label="Tutorial überspringen">Überspringen</button>
      </div>
      <p class="coach-text">${escapeHtml(step.text)}</p>
      <div class="coach-foot">
        <div class="coach-dots" aria-hidden="true">
          ${STEPS.map((_, i) => `<span class="coach-dot${i === stepIdx ? ' is-active' : i < stepIdx ? ' is-done' : ''}"></span>`).join('')}
        </div>
        <button type="button" class="coach-action-btn" id="btn-coach-next">${escapeHtml(step.actionLabel)}</button>
      </div>
    `;

    card.querySelector('#btn-coach-skip')?.addEventListener('click', (e) => {
      e.stopPropagation();
      skip();
    });
    card.querySelector('#btn-coach-next')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (stepIdx < STEPS.length - 1) {
        advanceTo(stepIdx + 1);
      } else {
        complete();
      }
    });
  };

  const advanceTo = (idx) => {
    if (!active) return;
    if (idx >= STEPS.length) {
      complete();
      return;
    }
    stepIdx = Math.max(stepIdx, idx);
    render();
  };

  const start = ({ startStep = 0 } = {}) => {
    active = true;
    stepIdx = Math.max(0, Math.min(STEPS.length - 1, startStep));
    initialZoomSeen = false;
    render();
  };

  const complete = () => {
    if (!active) return;
    active = false;
    render();
    if (typeof onComplete === 'function') onComplete();
  };

  const skip = () => {
    if (!active) return;
    active = false;
    render();
    if (typeof onSkip === 'function') onSkip();
  };

  const destroy = () => {
    active = false;
    if (containerEl) {
      containerEl.classList.add('hidden');
      containerEl.innerHTML = '';
    }
    cardEl = null;
  };

  return {
    start,
    destroy,
    isActive: () => active,
    getStepId: () => (active ? STEPS[stepIdx]?.id || null : null),
    notifyZoom: (zoomPct) => {
      if (!active || stepIdx !== 0) return;
      const pct = Number(zoomPct) || 0;
      if (!initialZoomSeen) {
        initialZoomSeen = true;
        if (pct < 128) return;
      }
      if (pct >= 128) advanceTo(1);
    },
    notifyFound: () => {
      if (!active) return;
      if (stepIdx <= 1) advanceTo(2);
    },
    notifySidebarOpened: () => {
      if (!active) return;
      if (stepIdx === 2) advanceTo(3);
    },
    notifyHintUsed: () => {
      if (!active) return;
      if (stepIdx === 2) advanceTo(3);
    },
    notifyMarkersToggled: () => {
      if (!active) return;
      if (stepIdx === 3) complete();
    },
    notifyAllFound: () => {
      if (!active) return;
      complete();
    }
  };
}
