import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

import {
  VOICE_FX_PRESETS,
  SEEN_INTROS_STORAGE_KEY,
  getSeenIntroKey,
  hasSeenWorldIntro,
  markWorldIntroSeen,
  estimateReadingDurationMs
} from '../src/web/story-intro.js';
import {
  encodeProgressBackup,
  decodeProgressBackup,
  isBackupStorageKey
} from '../src/web/updates.js';
import { computeSceneContentHash } from '../src/scripts/scene-hash.mjs';
import { discoverBooks } from '../src/scripts/discover-books.mjs';
import { INTRO_PAGES, createTwoTapSkipGuard } from '../src/web/intro-comic.js';
import { INTRO_COMIC_VOICE_LINES } from '../src/scripts/generate-story-audio.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('seen-intros helpers and estimateReadingDurationMs behave cleanly', () => {
  assert.equal(getSeenIntroKey('herr-niemand', '01-flohmarkt'), 'herr-niemand:01-flohmarkt');
  const s0 = new Set();
  assert.equal(hasSeenWorldIntro(s0, 'herr-niemand', '01-flohmarkt'), false);
  const s1 = markWorldIntroSeen(s0, 'herr-niemand', '01-flohmarkt');
  assert.equal(hasSeenWorldIntro(s1, 'herr-niemand', '01-flohmarkt'), true);
  assert.equal(hasSeenWorldIntro(s0, 'herr-niemand', '01-flohmarkt'), false);

  assert.equal(estimateReadingDurationMs(''), 2200);
  assert.equal(estimateReadingDurationMs('a'.repeat(500)), 5200);
  assert.ok(estimateReadingDurationMs('Kurzer Satz.') >= 2200);
  assert.ok(estimateReadingDurationMs('Kurzer Satz.') <= 5200);
});

test('backup codec preserves seen world intros key backwards-compatibly', () => {
  assert.equal(isBackupStorageKey(SEEN_INTROS_STORAGE_KEY), true);
  const code = encodeProgressBackup({
    'wimmelbuch-progress:herr-niemand': JSON.stringify({ '01-flohmarkt': ['niemand'] }),
    [SEEN_INTROS_STORAGE_KEY]: JSON.stringify(['herr-niemand:01-flohmarkt'])
  });
  const decoded = decodeProgressBackup(code);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.entries[SEEN_INTROS_STORAGE_KEY], JSON.stringify(['herr-niemand:01-flohmarkt']));
});

test('all 4 intro-comic voice MP3s exist and are valid (> 5 KB)', async () => {
  assert.equal(INTRO_COMIC_VOICE_LINES.length, 4);
  for (const line of INTRO_COMIC_VOICE_LINES) {
    const abs = path.join(PROJECT_ROOT, line.audio);
    const st = await fs.stat(abs);
    assert.ok(st.size > 5120, `Intro-Audio zu klein oder fehlt: ${line.audio}`);
  }
});

test('intro-comic captions and scene ttsText match displayed text verbatim', async () => {
  assert.equal(INTRO_PAGES.length, 4);
  assert.equal(INTRO_COMIC_VOICE_LINES.length, 4);
  for (let i = 0; i < INTRO_PAGES.length; i++) {
    assert.equal(INTRO_PAGES[i].id, INTRO_COMIC_VOICE_LINES[i].id);
    assert.equal(INTRO_PAGES[i].copy, INTRO_COMIC_VOICE_LINES[i].text);
  }

  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const discovered = await discoverBooks(PROJECT_ROOT);
  assert.ok(discovered.length >= 3, 'discoverBooks must find books');
  for (const { id: bookId, config: cfg } of discovered) {
    const isDevOnly = Boolean(cfg.meta?.devOnly);
    for (const sc of cfg.scenes || []) {
      for (const line of sc.storyIntro?.lines || []) {
        if (line.ttsText) {
          const cleanTts = norm(line.ttsText.replace(/<[^>]+>/g, ''));
          if (isDevOnly) {
            assert.ok(cleanTts.length > 0, `leerer ttsText in ${bookId}/${sc.id}/${line.speakerId}`);
          } else {
            assert.equal(
              cleanTts,
              norm(line.text),
              `ttsText weicht von text ab in ${bookId}/${sc.id}/${line.speakerId}`
            );
          }
        }
      }
    }
  }
});

test('all discovered books have valid storyIntro entries; productive books require MP3s while devOnly allows silent reading timers', async () => {
  const validFx = new Set(VOICE_FX_PRESETS);
  const discovered = await discoverBooks(PROJECT_ROOT);
  assert.ok(discovered.length >= 4, 'expected productive + devOnly books');
  let prodSceneCount = 0;
  let prodAudioCount = 0;
  let devSceneCount = 0;
  let devSilentCount = 0;

  for (const { id: bookId, dir: bookDir, config: cfg } of discovered) {
    const isDevOnly = Boolean(cfg.meta?.devOnly);
    for (const sc of cfg.scenes || []) {
      if (!isDevOnly) prodSceneCount++;
      else devSceneCount++;
      assert.ok(
        Array.isArray(sc.storyIntro?.lines) && sc.storyIntro.lines.length >= 2,
        `Fehlende storyIntro-Zeilen in ${bookId}/${sc.id}`
      );
      for (const line of sc.storyIntro.lines) {
        assert.ok(line.speakerName && line.text, `Unvollständige Zeile in ${bookId}/${sc.id}`);
        assert.ok(validFx.has(line.fx || 'none'), `Ungültiges FX "${line.fx}" in ${bookId}/${sc.id}`);
        if (line.audio) {
          const st = await fs.stat(path.join(bookDir, line.audio));
          assert.ok(st.size > 5120, `Audio zu klein: ${bookId}/${line.audio}`);
          if (!isDevOnly) prodAudioCount++;
        } else if (!isDevOnly) {
          assert.equal(line.sfx, 'pigeon-coo', `Zeile ohne audio braucht sfx pigeon-coo (${bookId}/${sc.id})`);
        } else {
          devSilentCount++;
        }
        if (line.avatar) {
          const absAvatar = path.join(bookDir, line.avatar);
          const meta = await sharp(absAvatar).metadata();
          assert.ok(meta.width > 0 && meta.height > 0, `Avatar nicht lesbar: ${absAvatar}`);
        }
      }
    }
  }

  assert.ok(prodSceneCount >= 17, `expected >= 17 productive scenes, got ${prodSceneCount}`);
  assert.ok(prodAudioCount >= prodSceneCount * 2, `expected >= 2 MP3 lines per productive scene (${prodAudioCount} < ${prodSceneCount * 2})`);
  assert.ok(devSceneCount >= 6, `expected >= 6 devOnly scenes, got ${devSceneCount}`);
  assert.ok(devSilentCount >= 0);
});

test('adding storyIntro copy does not affect computeSceneContentHash', async () => {
  const bookDir = path.join(PROJECT_ROOT, 'books', 'herr-niemand');
  const cfg = JSON.parse(await fs.readFile(path.join(bookDir, 'book.config.json'), 'utf8'));
  const sc = structuredClone(cfg.scenes[0]);
  const withIntro = await computeSceneContentHash(bookDir, sc);
  delete sc.storyIntro;
  const withoutIntro = await computeSceneContentHash(bookDir, sc);
  assert.equal(withIntro, withoutIntro);
});

test('createTwoTapSkipGuard requires two taps inside window and resets cleanly', () => {
  let clock = 1000;
  const guard = createTwoTapSkipGuard({ windowMs: 2600, now: () => clock });

  assert.equal(guard.isArmed(), false);
  assert.deepEqual(guard.tap(), { confirmed: false, armed: true });
  assert.equal(guard.isArmed(), true);

  clock = 2500;
  assert.deepEqual(guard.tap(), { confirmed: true, armed: false });
  assert.equal(guard.isArmed(), false);

  // Expiry re-arms on next tap instead of confirming
  assert.deepEqual(guard.tap(), { confirmed: false, armed: true });
  clock = 5500;
  assert.equal(guard.isArmed(), false);
  assert.deepEqual(guard.tap(), { confirmed: false, armed: true });

  guard.reset();
  assert.equal(guard.isArmed(), false);
  assert.deepEqual(guard.tap(), { confirmed: false, armed: true });
});
