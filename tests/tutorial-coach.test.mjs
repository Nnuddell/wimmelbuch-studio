import test from 'node:test';
import assert from 'node:assert/strict';
import { createTutorialCoach } from '../src/web/tutorial-coach.js';
import { makeEl } from './_helpers.mjs';

function makeCoachContainer() {
  const container = makeEl('div', ['hidden']);
  const origDoc = globalThis.document;
  const skipBtn = makeEl('button');
  const nextBtn = makeEl('button');
  let activeCard = null;

  globalThis.document = {
    createElement(tag) {
      const el = makeEl(tag);
      el.querySelector = (sel) => {
        if (sel === '#btn-coach-skip') return skipBtn;
        if (sel === '#btn-coach-next') return nextBtn;
        return null;
      };
      activeCard = el;
      return el;
    }
  };

  const restore = () => {
    globalThis.document = origDoc;
  };

  return {
    container,
    skipBtn,
    nextBtn,
    getCard: () => activeCard,
    restore
  };
}

test('createTutorialCoach handles null container safely', () => {
  const coach = createTutorialCoach({ containerEl: null });
  assert.equal(coach.isActive(), false);
  assert.equal(coach.getStepId(), null);
  coach.start();
  assert.equal(coach.isActive(), true);
  assert.equal(coach.getStepId(), 'zoom');
  coach.notifyZoom(150);
  assert.equal(coach.getStepId(), 'find');
  coach.destroy();
  assert.equal(coach.isActive(), false);
});

test('createTutorialCoach walks all 4 steps via gameplay events and calls onComplete once', () => {
  const env = makeCoachContainer();
  try {
    let completed = 0;
    let skipped = 0;
    const coach = createTutorialCoach({
      containerEl: env.container,
      onComplete: () => { completed += 1; },
      onSkip: () => { skipped += 1; }
    });

    coach.start();
    assert.equal(coach.isActive(), true);
    assert.equal(coach.getStepId(), 'zoom');
    assert.equal(env.container.classList.contains('hidden'), false);
    assert.equal(env.getCard().dataset.step, 'zoom');

    // First initial zoom below 128% stays on zoom step
    coach.notifyZoom(100);
    assert.equal(coach.getStepId(), 'zoom');
    coach.notifyZoom(127);
    assert.equal(coach.getStepId(), 'zoom');

    // Zoom >= 128% advances to find
    coach.notifyZoom(135);
    assert.equal(coach.getStepId(), 'find');
    assert.equal(env.getCard().dataset.step, 'find');

    // Found target advances to hint
    coach.notifyFound();
    assert.equal(coach.getStepId(), 'hint');

    // Opening sidebar advances to finish
    coach.notifySidebarOpened();
    assert.equal(coach.getStepId(), 'finish');

    // Toggling markers on finish completes tutorial once
    coach.notifyMarkersToggled();
    assert.equal(coach.isActive(), false);
    assert.equal(coach.getStepId(), null);
    assert.equal(env.container.classList.contains('hidden'), true);
    assert.equal(completed, 1);
    assert.equal(skipped, 0);

    // Extra signals after completion do nothing
    coach.notifyAllFound();
    coach.notifyMarkersToggled();
    assert.equal(completed, 1);
  } finally {
    env.restore();
  }
});

test('createTutorialCoach supports hint button, next button flow, skip button, clamping, and destroy', () => {
  const env = makeCoachContainer();
  try {
    let completed = 0;
    let skipped = 0;
    const coach = createTutorialCoach({
      containerEl: env.container,
      onComplete: () => { completed += 1; },
      onSkip: () => { skipped += 1; }
    });

    // Clamping startStep
    coach.start({ startStep: -5 });
    assert.equal(coach.getStepId(), 'zoom');
    coach.start({ startStep: 99 });
    assert.equal(coach.getStepId(), 'finish');

    // Clicking next on finish completes
    env.nextBtn.click();
    assert.equal(completed, 1);
    assert.equal(coach.isActive(), false);

    // Alternative hint flow via notifyHintUsed + notifyAllFound
    coach.start({ startStep: 2 });
    assert.equal(coach.getStepId(), 'hint');
    coach.notifyHintUsed();
    assert.equal(coach.getStepId(), 'finish');
    coach.notifyAllFound();
    assert.equal(completed, 2);

    // Skip button fires onSkip once and hides container
    coach.start({ startStep: 1 });
    env.skipBtn.click();
    assert.equal(skipped, 1);
    assert.equal(coach.isActive(), false);
    assert.equal(env.container.classList.contains('hidden'), true);

    // destroy() deactivates without calling callbacks
    coach.start({ startStep: 0 });
    coach.destroy();
    assert.equal(coach.isActive(), false);
    assert.equal(env.container.classList.contains('hidden'), true);
    assert.equal(completed, 2);
    assert.equal(skipped, 1);
  } finally {
    env.restore();
  }
});
