import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPrintableScenes } from '../src/pdf/build-pdf.mjs';
import { isTargetChainUnlocked } from '../src/web/season2-mechanics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('blender scripts contain zero hardcoded personal paths or session IDs', async () => {
  const blenderRoot = path.join(PROJECT_ROOT, 'src', 'scripts', 'blender');
  async function walk(dir) {
    const out = [];
    for (const e of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== '__pycache__') out.push(...(await walk(full)));
      } else if (e.name.endsWith('.py')) {
        out.push(full);
      }
    }
    return out;
  }
  const files = await walk(blenderRoot);
  assert.ok(files.length >= 4);
  for (const file of files) {
    const content = await fs.readFile(file, 'utf8');
    assert.equal(content.includes('Jannik'), false, `hardcoded username in ${file}`);
    assert.equal(content.includes('a73d61e7'), false, `hardcoded session id in ${file}`);
  }
});

test('legacy previews/ folder and previews/PUBLISH build code are removed', async () => {
  await assert.rejects(fs.access(path.join(PROJECT_ROOT, 'previews')));
  const buildCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'scripts', 'build-pages.mjs'), 'utf8');
  assert.equal(buildCode.includes('parsePublishedPreviewNames'), false);
  assert.equal(buildCode.includes('--include-previews'), false);
  assert.equal(buildCode.includes('INCLUDE_PREVIEWS'), false);
});

test('getPrintableScenes excludes secretBonus boss scene from Book 3 print PDF', async () => {
  const cfg = JSON.parse(
    await fs.readFile(path.join(PROJECT_ROOT, 'books', 'herr-niemand-weltreise', 'book.config.json'), 'utf8')
  );
  const printable = getPrintableScenes(cfg);
  assert.equal(printable.length, 8);
  assert.equal(printable.some((s) => s.id === '09-mecha-taube-bosskampf'), false);
  assert.equal(printable.some((s) => s.secretBonus), false);
});

test('index.html allows pinch-zoom outside canvas and story-intro guards audio state', async () => {
  const html = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'index.html'), 'utf8');
  const vpMatch = html.match(/<meta\s+name="viewport"\s+content="([^"]+)"/i);
  assert.ok(vpMatch);
  assert.equal(vpMatch[1].includes('user-scalable=no'), false);
  assert.equal(vpMatch[1].includes('maximum-scale=1.0'), false);

  const storyCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'story-intro.js'), 'utf8');
  assert.match(storyCode, /export function getSharedAudioCtx/);
  assert.match(storyCode, /ctx\.state !== 'running'/);
  assert.match(storyCode, /activeOscs/);

  assert.equal(isTargetChainUnlocked({ id: 'a' }, new Set()), true);
  assert.equal(isTargetChainUnlocked({ id: 'b', requiresTargetId: 'a' }, new Set()), false);
  assert.equal(isTargetChainUnlocked({ id: 'b', requiresTargetId: 'a' }, new Set(['a'])), true);

  const appCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'app.js'), 'utf8');
  assert.match(appCode, /LOOT_INVENTORY_STORAGE_KEY/);
  assert.match(appCode, /loadSeenIntros\(/);
  assert.match(appCode, /isTargetChainUnlocked\(/);
  assert.match(appCode, /isQaAllowed\(\)/);
  assert.match(appCode, /state\.sceneLoadSeq/);
});
