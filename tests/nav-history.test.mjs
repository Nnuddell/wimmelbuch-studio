import test from 'node:test';
import assert from 'node:assert/strict';

import { createNavStackController } from '../src/web/nav-history.js';
import { encodeProgressBackup, decodeProgressBackup } from '../src/web/updates.js';

function createMockHistory() {
  const stack = [null];
  let idx = 0;
  return {
    get length() { return stack.length; },
    get state() { return stack[idx]; },
    pushState(s) {
      stack.splice(idx + 1);
      stack.push(s);
      idx = stack.length - 1;
    },
    replaceState(s) {
      stack[idx] = s;
    },
    back() {
      if (idx > 0) idx -= 1;
    },
    dump() { return { idx, stack: [...stack] }; }
  };
}

test('createNavStackController enforces overlay -> search -> overview -> guard exit protection', () => {
  const mock = createMockHistory();
  const events = [];
  let clock = 1000;

  const nav = createNavStackController({
    historyApi: mock,
    now: () => clock,
    exitWindowMs: 2000,
    onNavigate: ({ prev, next }) => events.push({ type: 'nav', prev: prev?.level, prevId: prev?.payload?.id || null, next: next?.level }),
    onExitGuardToast: () => events.push({ type: 'guard-toast' })
  });

  nav.init('overview', null);
  assert.equal(nav.getCurrent().level, 'overview');

  // Open search world, then mobile bottom sheet
  nav.push('search', { sceneIdx: 7 });
  nav.push('overlay', { id: 'sheet' });
  assert.equal(nav.getCurrent().level, 'overlay');
  assert.equal(nav.getCurrent().payload.id, 'sheet');

  // Simulate Android/iOS back swipe 1: closes sheet -> search
  mock.back();
  const r1 = nav.handlePopState(mock.state);
  assert.equal(r1.action, 'back');
  assert.equal(nav.getCurrent().level, 'search');

  // Simulate back swipe 2: leaves search -> overview
  mock.back();
  const r2 = nav.handlePopState(mock.state);
  assert.equal(r2.action, 'back');
  assert.equal(nav.getCurrent().level, 'overview');

  // Simulate back swipe 3 in overview: triggers 2s guard toast and keeps user in overview
  mock.back();
  const r3 = nav.handlePopState(mock.state);
  assert.equal(r3.action, 'exit-guarded');
  assert.equal(nav.getCurrent().level, 'overview');
  assert.equal(events.at(-1).type, 'guard-toast');

  // Wait > 2s -> another back press STILL guards
  clock += 2500;
  mock.back();
  assert.equal(nav.handlePopState(mock.state).action, 'exit-guarded');

  // Within 2s -> allows exiting!
  clock += 800;
  mock.back();
  assert.equal(nav.handlePopState(mock.state).action, 'exit-allowed');
});

test('createNavStackController popFromUi suppresses duplicate popstate handling', () => {
  const mock = createMockHistory();
  let navCalls = 0;
  const nav = createNavStackController({
    historyApi: mock,
    onNavigate: () => { navCalls++; }
  });
  nav.init('overview', null);
  nav.push('search', { sceneIdx: 0 });
  nav.push('overlay', { id: 'sheet' });

  assert.equal(nav.popFromUi(), true);
  const res = nav.handlePopState(mock.state);
  assert.equal(res.action, 'suppressed');
  assert.equal(navCalls, 0);
  assert.equal(nav.getCurrent().level, 'search');
});

test('createNavStackController works in fallback mode when History API throws (file://)', () => {
  const brokenHistory = {
    pushState() { throw new Error('SecurityError'); },
    replaceState() { throw new Error('SecurityError'); },
    back() { throw new Error('SecurityError'); }
  };
  const navEvents = [];
  const nav = createNavStackController({
    historyApi: brokenHistory,
    onNavigate: ({ prev, next }) => navEvents.push(`${prev?.level}->${next?.level}`)
  });
  nav.init('overview', null);
  assert.equal(nav.isUsingHistoryApi(), false);
  nav.push('search', { sceneIdx: 2 });
  nav.push('overlay', { id: 'backup-modal' });
  assert.equal(nav.triggerBackAction(), true);
  assert.equal(nav.getCurrent().level, 'search');
  assert.equal(nav.triggerBackAction(), true);
  assert.equal(nav.getCurrent().level, 'overview');
  assert.deepEqual(navEvents, ['overlay->search', 'search->overview']);
});

test('encodeProgressBackup & decodeProgressBackup round-trip and reject invalid payloads', () => {
  const source = {
    'wimmelbuch-progress:herr-niemand-weltreise': JSON.stringify({
      '01-rom-streitwagen-stau': ['niemand', 'taube'],
      '08-cyberpunk-amt': ['mini-holzstempel']
    }),
    'wimmelbuch_hashes_herr-niemand-weltreise': JSON.stringify({ '01-rom-streitwagen-stau': 'abcdef123456' }),
    'wimmelbuch_last_scene_herr-niemand-weltreise': '08-cyberpunk-amt',
    'boss_unlocked_herr_niemand_weltreise': '1',
    'unrelated_secret_key': 'MUST_NOT_BE_INCLUDED'
  };

  const code = encodeProgressBackup(source);
  assert.ok(code.startsWith('WB1-'));

  const decoded = decodeProgressBackup(`  ${code.slice(0, 20)}\n${code.slice(20)}  `);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.stats.totalFound, 3);
  assert.equal(decoded.entries['unrelated_secret_key'], undefined);
  assert.equal(decoded.entries['wimmelbuch_last_scene_herr-niemand-weltreise'], '08-cyberpunk-amt');
  assert.equal(decoded.entries['boss_unlocked_herr_niemand_weltreise'], '1');

  assert.equal(decodeProgressBackup('INVALID-123').ok, false);
  assert.equal(decodeProgressBackup('WB1-!!!not-base64!!!').ok, false);
  assert.equal(decodeProgressBackup('WB1-' + Buffer.from(JSON.stringify({ v: 1, data: { evil: 'x' } })).toString('base64url')).ok, false);
});

test('createNavStackController defers push after popFromUi without race and clears stack on popToOverviewFromUi', () => {
  const stack = [null];
  let idx = 0;
  const mock = {
    get length() { return stack.length; },
    get state() { return stack[idx]; },
    pushState(s) {
      stack.splice(idx + 1);
      stack.push(s);
      idx = stack.length - 1;
    },
    replaceState(s) { stack[idx] = s; },
    back() { if (idx > 0) idx -= 1; },
    go(delta) { idx = Math.max(0, Math.min(stack.length - 1, idx + delta)); }
  };

  let navCalls = 0;
  const nav = createNavStackController({
    historyApi: mock,
    onNavigate: () => { navCalls += 1; }
  });
  nav.init('overview', null);
  nav.push('book-open', { bookId: 'b1' });
  nav.push('overlay', { id: 'boss-intro' });

  // Simulate popFromUi followed immediately (before async popstate) by push('search')
  // Note: mock.back() is called synchronously inside popFromUi()
  assert.equal(nav.popFromUi(), true);
  nav.push('search', { mode: 'boss' });
  const suppressed = nav.handlePopState(mock.state);
  assert.equal(suppressed.action, 'suppressed');
  assert.equal(nav.getCurrent().level, 'search');
  assert.equal(mock.state.level, 'search');
  assert.equal(navCalls, 0);

  // Now unwind straight back to overview (clearing both book-open and search ghost entries)
  assert.equal(nav.popToOverviewFromUi(), true);
  const unwound = nav.handlePopState(mock.state);
  assert.equal(unwound.action, 'suppressed');
  assert.equal(mock.state.level, 'overview');
  assert.equal(nav.getCurrent().level, 'overview');
  assert.equal(navCalls, 0);
});
