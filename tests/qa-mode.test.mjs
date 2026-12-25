import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseQaQueryFlag,
  findNearestTargetForQa,
  formatQaReportMarkdown,
  buildGitHubIssueUrl,
  getSceneReviewKey
} from '../src/web/qa-mode.js';

test('parseQaQueryFlag and getSceneReviewKey', () => {
  assert.equal(parseQaQueryFlag(''), false);
  assert.equal(parseQaQueryFlag('?qa=0'), false);
  assert.equal(parseQaQueryFlag('?qa=1'), true);
  assert.equal(parseQaQueryFlag('?book=herr-niemand&qa=true'), true);
  assert.equal(getSceneReviewKey('herr-niemand', '01-flohmarkt'), 'herr-niemand:01-flohmarkt');
});

test('findNearestTargetForQa respects rotated ellipses and returns nearest target info', () => {
  const targets = [
    { id: 't1', label: 'Schräger Besen', x: 0.5, y: 0.5, radius: 0.04, rx: 0.08, ry: 0.02, rot: 45 },
    { id: 't2', label: 'Eimer', x: 0.8, y: 0.8, radius: 0.03 }
  ];
  const hit = findNearestTargetForQa(targets, 0.52, 0.535, 4000, 2000);
  assert.equal(hit?.target.id, 't1');
  assert.equal(hit?.index, 1);
  assert.equal(hit?.inside, true);

  assert.equal(findNearestTargetForQa(targets, 0.1, 0.1, 4000, 2000), null);
});

test('formatQaReportMarkdown and buildGitHubIssueUrl produce valid copy/issue outputs', () => {
  const pins = [
    {
      id: 'p1',
      bookId: 'herr-niemand-weltreise',
      sceneId: '08-cyberpunk-amt',
      x: 0.408812,
      y: 0.501744,
      category: 'frame',
      targetId: 'niemand',
      note: 'Links leicht verschoben | bitte prüfen'
    },
    {
      id: 'p2',
      bookId: 'herr-niemand-weltreise',
      sceneId: '08-cyberpunk-amt',
      x: 0.72,
      y: 0.31,
      category: 'image',
      targetId: '',
      note: 'Naht über dem Schild'
    }
  ];

  const md = formatQaReportMarkdown(pins, { appVersion: '20261225-test' });
  assert.match(md, /QA-Fehlerbericht \(2 Pins\)/);
  assert.match(md, /herr-niemand-weltreise \/ 08-cyberpunk-amt/);
  assert.match(md, /\(0\.4088, 0\.5017\)/);
  assert.match(md, /`niemand`/);
  assert.match(md, /Links leicht verschoben \/ bitte prüfen/);

  const url = buildGitHubIssueUrl(pins, { repo: 'Nnuddell/wimmelbuch-studio', appVersion: '20261225-test' });
  assert.ok(url.startsWith('https://github.com/Nnuddell/wimmelbuch-studio/issues/new?title='));
  assert.ok(decodeURIComponent(url).includes('0.4088'));
});
