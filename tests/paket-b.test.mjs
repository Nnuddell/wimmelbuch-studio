import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfirmModalController } from '../src/web/confirm-modal.js';
import { createOverlayManager } from '../src/web/overlay-manager.js';
import { createNavStackController } from '../src/web/nav-history.js';
import { createHub3dOptionsUi } from '../src/web/hub3d-options-ui.js';
import { playPigeonCooSfx } from '../src/web/story-intro.js';
import { resetSharedAudioCtxForTests } from '../src/web/audio.js';
import { vibrateSafe } from '../src/web/boss-mode.js';
import { triggerBookPageTurnFx } from '../src/web/book-reader-ui.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

function makeClassList() {
  const set = new Set();
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    toggle: (c, force) => {
      const next = force === undefined ? !set.has(c) : Boolean(force);
      if (next) set.add(c);
      else set.delete(c);
      return next;
    },
    contains: (c) => set.has(c)
  };
}

function makeFakeElement(tag = 'div') {
  const listeners = new Map();
  const attrs = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    textContent: '',
    innerHTML: '',
    classList: makeClassList(),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    getAttribute(k) {
      return attrs.get(k) ?? null;
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    click() {
      const ev = { target: el, stopPropagation() {}, preventDefault() {} };
      for (const fn of [...(listeners.get('click') || [])]) fn(ev);
    },
    focus() {}
  };
  return el;
}

function makeFakeConfirmDom() {
  const card = makeFakeElement('div');
  const eyebrow = makeFakeElement('span');
  const title = makeFakeElement('h2');
  const message = makeFakeElement('p');
  const okBtn = makeFakeElement('button');
  const cancelBtn = makeFakeElement('button');
  const closeBtn = makeFakeElement('button');
  const modal = makeFakeElement('div');
  modal.classList.add('hidden');
  const map = {
    '.confirm-modal-card': card,
    '#confirm-modal-eyebrow': eyebrow,
    '#confirm-modal-title': title,
    '#confirm-modal-message': message,
    '#btn-confirm-ok': okBtn,
    '#btn-confirm-cancel': cancelBtn,
    '#btn-confirm-close': closeBtn
  };
  modal.querySelector = (sel) => map[sel] || null;
  return { modal, card, eyebrow, title, message, okBtn, cancelBtn, closeBtn };
}

test('confirm-modal resolves true/false across ok, cancel, backdrop, Escape, history-back, transitionOverlay, and re-entrancy', async () => {
  const nav = createNavStackController({ historyApi: null });
  nav.init('overview', null);

  const docListeners = new Map();
  const fakeDoc = {
    activeElement: null,
    body: {},
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatch(type, ev) {
      for (const fn of [...(docListeners.get(type) || [])]) fn(ev);
    }
  };
  const overlays = createOverlayManager({ nav, doc: fakeDoc });
  overlays.bindGlobalEscape();

  const dom = makeFakeConfirmDom();
  const changes = [];
  const ctrl = createConfirmModalController({
    modalEl: dom.modal,
    overlays,
    onStateChange: (v) => changes.push(v)
  });

  // 1) Confirm -> true + danger styling + concrete title
  const p1 = ctrl.confirmAction({
    eyebrow: '🗑️ Reset',
    title: '„Band 1“ zurücksetzen?',
    message: 'Test',
    confirmLabel: 'Löschen',
    cancelLabel: 'Nein',
    danger: true
  });
  assert.equal(ctrl.isOpen(), true);
  assert.equal(dom.modal.classList.contains('hidden'), false);
  assert.equal(dom.title.textContent, '„Band 1“ zurücksetzen?');
  assert.equal(dom.card.classList.contains('is-danger'), true);
  assert.equal(dom.okBtn.classList.contains('is-danger'), true);
  dom.okBtn.click();
  assert.equal(await p1, true);
  assert.equal(ctrl.isOpen(), false);
  assert.equal(dom.modal.classList.contains('hidden'), true);

  // 2) Cancel button -> false
  const p2 = ctrl.confirmAction({ title: 'Abbrechen-Test', danger: false });
  assert.equal(dom.card.classList.contains('is-danger'), false);
  dom.cancelBtn.click();
  assert.equal(await p2, false);

  // 3) Escape via overlay-manager -> false
  const p3 = ctrl.confirmAction({ title: 'Escape-Test' });
  fakeDoc.dispatch('keydown', {
    key: 'Escape',
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopImmediatePropagation() {}
  });
  assert.equal(await p3, false);
  assert.equal(overlays.isOpen('confirm-modal'), false);

  // 4) History back -> cancelFromHistory -> false
  const p4 = ctrl.confirmAction({ title: 'History-Test' });
  ctrl.cancelFromHistory();
  assert.equal(await p4, false);
  assert.equal(overlays.isOpen('confirm-modal'), false);

  // 5) Re-entrancy resolves previous promise to false before opening next
  const p5a = ctrl.confirmAction({ title: 'Alt' });
  const p5b = ctrl.confirmAction({ title: 'Neu' });
  assert.equal(await p5a, false);
  assert.equal(dom.title.textContent, 'Neu');
  dom.okBtn.click();
  assert.equal(await p5b, true);

  // 6) transitionOverlay from settings-popover avoids ghost stack
  let settingsClosed = 0;
  overlays.openOverlay('settings-popover', { onClose: () => { settingsClosed += 1; } });
  const p6 = ctrl.confirmAction({ title: 'Aus Einstellungen', fromOverlayId: 'settings-popover' });
  assert.equal(settingsClosed, 1);
  assert.equal(overlays.isOpen('settings-popover'), false);
  assert.equal(nav.getCurrent()?.payload?.id, 'confirm-modal');
  dom.closeBtn.click();
  assert.equal(await p6, false);
  assert.equal(nav.getCurrent()?.level, 'overview');

  assert.equal(changes.includes(true), true);
  assert.equal(changes.at(-1), false);
  ctrl.dispose();
  overlays.destroy();
});

test('hub3d-options-ui patches switch state in-place without rebuilding panel innerHTML', () => {
  const makeNode = () => {
    const el = makeFakeElement('button');
    el.dataset = {};
    const sw = makeFakeElement('span');
    const icon = makeFakeElement('span');
    const sub = makeFakeElement('span');
    const map = {
      '.hub3d-switch': sw,
      '.hub3d-opt-tile-icon, .hub3d-opt-icon': icon,
      '.hub3d-opt-tile-sub, .hub3d-opt-sub': sub
    };
    el.querySelector = (sel) => map[sel] || null;
    el.__parts = { sw, icon, sub };
    return el;
  };

  const nodes = {
    sound: makeNode(),
    'direct-shelf': makeNode(),
    'sit-anim': makeNode(),
    notifications: makeNode()
  };
  const footer = makeFakeElement('div');
  const scroll = { scrollTop: 42 };
  let innerHtmlWrites = 0;
  let storedHtml = '';

  const panelEl = {
    classList: makeClassList(),
    addEventListener() {},
    removeEventListener() {},
    contains: () => true,
    get innerHTML() {
      return storedHtml;
    },
    set innerHTML(val) {
      innerHtmlWrites += 1;
      storedHtml = val;
    },
    querySelector(sel) {
      if (sel === '.hub3d-opt-scroll') return scroll;
      if (sel === '.hub3d-opt-footer') return footer;
      const m = sel.match(/\[data-opt-action="([^"]+)"\]/);
      if (m) return nodes[m[1]] || null;
      return null;
    }
  };

  const ui = createHub3dOptionsUi({ panelEl });
  ui.update({
    soundEnabled: true,
    fullscreenSupported: false,
    directToShelf: false,
    sitAnimEnabled: true,
    hasUpdates: true,
    notifyEnabled: false,
    isDevAllowed: false,
    versionLabel: 'Stand v1'
  });
  ui.setVisible(true);
  assert.equal(innerHtmlWrites, 1);

  // Toggle sound, direct-shelf, sit-anim -> MUST NOT rewrite innerHTML
  ui.update({
    soundEnabled: false,
    fullscreenSupported: false,
    directToShelf: true,
    sitAnimEnabled: false,
    hasUpdates: true,
    notifyEnabled: true,
    isDevAllowed: false,
    versionLabel: 'Stand v2'
  });
  assert.equal(innerHtmlWrites, 1, 'state updates with unchanged structure must patch in-place');
  assert.equal(nodes.sound.getAttribute('aria-checked'), 'false');
  assert.equal(nodes.sound.__parts.sw.classList.contains('is-on'), false);
  assert.equal(nodes.sound.__parts.icon.textContent, '🔇');
  assert.equal(nodes.sound.__parts.sub.textContent, 'Stumm');
  assert.equal(nodes['direct-shelf'].getAttribute('aria-checked'), 'true');
  assert.equal(nodes['direct-shelf'].__parts.sw.classList.contains('is-on'), true);
  assert.equal(nodes['sit-anim'].getAttribute('aria-checked'), 'false');
  assert.equal(nodes.notifications.__parts.icon.textContent, '🔔');
  assert.equal(footer.textContent, 'Stand v2');
  ui.dispose();
});

test('playPigeonCooSfx guards suspended AudioContext and boss vibrateSafe respects soundEnabled', () => {
  const oscCalls = [];
  resetSharedAudioCtxForTests({
    state: 'suspended',
    currentTime: 0,
    destination: {},
    resume: () => Promise.resolve(),
    createOscillator: () => {
      oscCalls.push(1);
      return { type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, start() {}, stop() {} };
    },
    createGain: () => ({ gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} })
  });
  try {
    assert.deepEqual(playPigeonCooSfx(true), []);
    assert.equal(oscCalls.length, 0);
  } finally {
    resetSharedAudioCtxForTests(null);
  }

  let vibrated = 0;
  const origNav = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      vibrate: () => { vibrated += 1; return true; },
      userActivation: { hasBeenActive: true }
    }
  });
  try {
    vibrateSafe(40, false);
    assert.equal(vibrated, 0);
    vibrateSafe(40, true);
    assert.equal(vibrated, 1);
  } finally {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
  }
});

test('triggerBookPageTurnFx cancels prior timer cleanly on rapid flips', () => {
  const origWin = globalThis.window;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const cleared = [];
  let nextId = 100;
  const pending = new Map();
  globalThis.window = {
    matchMedia: () => ({ matches: false })
  };
  globalThis.setTimeout = (fn) => {
    const id = nextId++;
    pending.set(id, fn);
    return id;
  };
  globalThis.clearTimeout = (id) => {
    cleared.push(id);
    pending.delete(id);
  };
  try {
    const leaf = { classList: makeClassList(), offsetWidth: 1 };
    const stageEl = { querySelector: (s) => (s === '#book-turn-leaf' ? leaf : null) };
    triggerBookPageTurnFx(stageEl, 'forward');
    triggerBookPageTurnFx(stageEl, 'backward');
    assert.deepEqual(cleared, [100]);
    assert.equal(leaf.classList.contains('is-turning-backward'), true);
    assert.equal(leaf.classList.contains('is-turning-forward'), false);
    pending.get(101)?.();
    assert.equal(leaf.classList.contains('is-turning-backward'), false);
  } finally {
    globalThis.window = origWin;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
});

test('Paket B regression checks: zero window.confirm in app.js, CSS contrast/layer/badge fixes, and fullscreen ignoreSelector', async () => {
  const appCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'app.js'), 'utf8');
  assert.equal(appCode.includes('window.confirm('), false, 'app.js must not call window.confirm()');
  assert.match(appCode, /ignoreSelector:\s*'#btn-fullscreen,\s*#btn-toggle-fullscreen,\s*\[data-opt-action="fullscreen"\]'/);

  const modalCss = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '08-modals-settings.css'), 'utf8');
  assert.match(modalCss, /\.modal-backdrop\s*\{[^}]*z-index:\s*120;/s);
  assert.match(modalCss, /@keyframes\s+fadeIn\s*\{/);
  assert.match(modalCss, /\.loot-trophy-card\s*\{[^}]*color:\s*#faf5ec;/s);
  assert.match(modalCss, /\.loot-trophy-name\s*\{[^}]*color:\s*#faf5ec;/s);

  const searchCss = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '06-search-viewer.css'), 'utf8');
  assert.match(searchCss, /\.boss-hp-seg\.is-flash\s*\{/);
  assert.doesNotMatch(searchCss, /\.boss-hp-track\.is-flash/);

  const baseCss = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '02-base-layout.css'), 'utf8');
  const updBadgeBlock = baseCss.match(/\.scene-update-badge\s*\{[^}]*\}/s)?.[0] || '';
  assert.equal(updBadgeBlock.includes('position: absolute'), false);
  assert.match(baseCss, /\.toast-container\s*\{[^}]*z-index:\s*270;/s);

  const qaCss = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '09-editor-qa.css'), 'utf8');
  const qaBadgeBlock = qaCss.match(/\.scene-qa-badge\s*\{[^}]*\}/s)?.[0] || '';
  assert.equal(qaBadgeBlock.includes('position: absolute'), false);

  const hubCss = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '11-hub3d.css'), 'utf8');
  assert.match(hubCss, /body\.in-hub3d-mode\s*\{[^}]*overscroll-behavior:\s*contain;/s);
  assert.match(hubCss, /body\.in-hub3d-mode\s+\.toast-container\s*\{[^}]*top:\s*auto;/s);

  const respCss = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'styles', '10-responsive.css'), 'utf8');
  assert.equal((respCss.match(/body\.in-search-view\s+\.update-banner/g) || []).length, 1);

  const viewerCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'viewer.js'), 'utf8');
  assert.match(viewerCode, /webkitfullscreenchange/);

  const bookReaderCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'book-reader-ui.js'), 'utf8');
  assert.match(bookReaderCode, /stripLeadingStars\(/);
});
