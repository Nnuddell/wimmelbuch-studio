import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

import {
  BOSS_UNLOCK_PREFIX,
  getBossStorageKey,
  computeMainProgress,
  parseBossQueryFlags,
  getDefaultBossScene,
  resolveBossScene,
  shouldUnlockBoss,
  createBossBattleState,
  getPhaseTargets,
  applyBossHit,
  updateBestTime,
  formatBossDuration
} from '../src/web/boss-logic.js';

test('computeMainProgress excludes secretBonus scenes', () => {
  const scenes = [
    { id: 's1', targets: [{ id: 'a' }, { id: 'b' }] },
    { id: 's2', targets: [{ id: 'c' }] },
    { id: 'boss', secretBonus: true, targets: [{ id: 'p1' }, { id: 'p2' }] }
  ];
  const p1 = computeMainProgress(scenes, { s1: ['a', 'b'], s2: [] });
  assert.deepEqual(p1, { found: 2, total: 3, allFound: false });

  const p2 = computeMainProgress(scenes, { s1: ['a', 'b'], s2: ['c'] });
  assert.deepEqual(p2, { found: 3, total: 3, allFound: true });
});

test('shouldUnlockBoss & query flags work strictly for Book 3', () => {
  assert.equal(getBossStorageKey(BOSS_UNLOCK_PREFIX, 'herr-niemand-weltreise'), 'boss_unlocked_herr_niemand_weltreise');
  assert.deepEqual(parseBossQueryFlags('?unlockBoss=1&foo=bar'), { unlockBoss: true, testBlackHole: false });
  assert.deepEqual(parseBossQueryFlags('?testBlackHole=1'), { unlockBoss: false, testBlackHole: true });

  const mainScenes = [{ id: 's1', targets: [{ id: 'a' }] }];
  assert.equal(shouldUnlockBoss('herr-niemand', mainScenes, { s1: ['a'] }, true, '?unlockBoss=1'), false);
  assert.equal(shouldUnlockBoss('herr-niemand-tutorial', mainScenes, { s1: ['a'] }, true, '?testBlackHole=1'), false);
  assert.equal(shouldUnlockBoss('herr-niemand-weltreise', mainScenes, { s1: [] }, false, ''), false);
  assert.equal(shouldUnlockBoss('herr-niemand-weltreise', mainScenes, { s1: [] }, true, ''), true);
  assert.equal(shouldUnlockBoss('herr-niemand-weltreise', mainScenes, { s1: [] }, false, '?unlockBoss=1'), true);
  assert.equal(shouldUnlockBoss('herr-niemand-weltreise', mainScenes, { s1: [] }, false, '?testBlackHole=1'), true);
  assert.equal(shouldUnlockBoss('herr-niemand-weltreise', mainScenes, { s1: ['a'] }, false, ''), true);
});

test('full 3-phase 15-HP boss playthrough rejects out-of-phase/duplicate hits and reaches victory', () => {
  const bossScene = resolveBossScene('herr-niemand-weltreise', []);
  assert.ok(bossScene && bossScene.targets.length === 15);
  assert.equal(getDefaultBossScene('herr-niemand'), null);

  let st = createBossBattleState(bossScene);
  assert.equal(st.hp, 15);
  assert.equal(st.phase, 1);

  const p1 = getPhaseTargets(bossScene, 1);
  const p2 = getPhaseTargets(bossScene, 2);
  const p3 = getPhaseTargets(bossScene, 3);
  assert.equal(p1.length, 5);
  assert.equal(p2.length, 5);
  assert.equal(p3.length, 5);

  // Reject Phase 2 target during Phase 1
  const outOfPhase = applyBossHit(bossScene, st, p2[0].id, 1000);
  assert.equal(outOfPhase.hitApplied, false);

  // Clear Phase 1
  let t = 1000;
  let lastRes;
  for (let i = 0; i < p1.length; i++) {
    lastRes = applyBossHit(bossScene, st, p1[i].id, t);
    assert.equal(lastRes.hitApplied, true);
    st = lastRes.state;
    t += 500;
  }
  assert.equal(st.hp, 10);
  assert.equal(st.phase, 2);
  assert.equal(lastRes.phaseChanged, true);
  assert.equal(lastRes.victory, false);
  assert.equal(st.startedAtMs, 1000);

  // Duplicate hit rejected
  assert.equal(applyBossHit(bossScene, st, p1[0].id, t).hitApplied, false);

  // Clear Phase 2
  for (let i = 0; i < p2.length; i++) {
    lastRes = applyBossHit(bossScene, st, p2[i].id, t);
    assert.equal(lastRes.hitApplied, true);
    st = lastRes.state;
    t += 500;
  }
  assert.equal(st.hp, 5);
  assert.equal(st.phase, 3);
  assert.equal(lastRes.phaseChanged, true);
  assert.equal(lastRes.victory, false);

  // Clear Phase 3 -> Victory!
  for (let i = 0; i < p3.length; i++) {
    lastRes = applyBossHit(bossScene, st, p3[i].id, t);
    assert.equal(lastRes.hitApplied, true);
    st = lastRes.state;
    t += 500;
  }
  assert.equal(st.hp, 0);
  assert.equal(lastRes.victory, true);
  assert.equal(st.isVictory, true);
  assert.equal(st.elapsedMs, 7000);

  // Further hits after victory rejected
  assert.equal(applyBossHit(bossScene, st, p3[0].id, t + 1000).hitApplied, false);
});

test('updateBestTime and formatBossDuration', () => {
  assert.deepEqual(updateBestTime(null, 42350), { bestMs: 42350, isNewRecord: true });
  assert.deepEqual(updateBestTime(42350, 50000), { bestMs: 42350, isNewRecord: false });
  assert.deepEqual(updateBestTime(42350, 31200), { bestMs: 31200, isNewRecord: true });
  assert.equal(formatBossDuration(42350), '00:42.3');
  assert.equal(formatBossDuration(125900), '02:05.9');
});

test('real Book 3 config wires 6400x3600 8-tile MECHA-TAUBE 4700 secret boss without changing 106 main targets', async () => {
  const cfgPath = path.join(PROJECT_ROOT, 'books', 'herr-niemand-weltreise', 'book.config.json');
  const cfg = JSON.parse(await fs.readFile(cfgPath, 'utf8'));
  assert.deepEqual(computeMainProgress(cfg.scenes, {}), { found: 0, total: 106, allFound: false });

  const boss = resolveBossScene('herr-niemand-weltreise', cfg.scenes);
  assert.ok(boss);
  assert.equal(boss.id, '09-mecha-taube-bosskampf');
  assert.equal(boss.secretBonus, true);
  assert.equal(boss.isPrototype, undefined);
  assert.equal(boss.tiles?.width, 6400);
  assert.equal(boss.tiles?.height, 3600);
  assert.equal(boss.tiles?.items?.length, 8);
  assert.equal(getPhaseTargets(boss, 1).length, 5);
  assert.equal(getPhaseTargets(boss, 2).length, 5);
  assert.equal(getPhaseTargets(boss, 3).length, 5);
});
