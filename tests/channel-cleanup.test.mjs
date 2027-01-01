import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripChannelOnlyHtml, bundleCssImports } from '../src/scripts/build-pages.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

test('stripChannelOnlyHtml keeps Hub3D core & player settings on prod and removes DEV/QA/Studio/perf/beta', async () => {
  const raw = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'index.html'), 'utf8');
  const prod = stripChannelOnlyHtml(raw, { isDev: false, includeStudio: false });

  for (const forbidden of [
    'hub3d-perf',
    'btn-hub3d-exit',
    'btn-open-hub3d',
    'btn-toggle-qa',
    'btn-toggle-freeplay',
    'btn-toggle-solutions',
    'btn-replay-tutorial',
    'btn-reset-intros',
    'qa-toolbar',
    'qa-pin-modal',
    'qa-report-modal',
    'btn-loot-inventory',
    'loot-inventory-modal',
    'search-viewer-3d',
    'viewer-3d-zones',
    'Staffel 2',
    'room-tour-video',
    'view-editor',
    'nav-editor',
    'btn-quick-pdf',
    'DEV-ONLY:',
    'STUDIO-ONLY:'
  ]) {
    assert.equal(prod.includes(forbidden), false, `prod HTML must not include "${forbidden}"`);
  }

  for (const required of [
    'type="importmap"',
    'hub3d-stage',
    'hub3d-collectibles-modal',
    'hub3d-inspect-backdrop',
    'confirm-modal',
    'btn-toggle-hub3d',
    'btn-sound',
    'btn-notifications',
    'btn-check-update',
    'btn-replay-intro',
    'btn-backup-open',
    'btn-reset-progress'
  ]) {
    assert.equal(prod.includes(required), true, `prod HTML must keep "${required}"`);
  }
});

test('stripChannelOnlyHtml keeps DEV/QA tools & hub3d-perf on dev and removes Studio/Beta/video blocks', async () => {
  const raw = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'index.html'), 'utf8');
  const dev = stripChannelOnlyHtml(raw, { isDev: true, includeStudio: false });

  for (const required of [
    'hub3d-perf',
    'btn-toggle-qa',
    'hub3d-stage',
    'hub3d-collectibles-modal',
    'hub3d-book-card',
    'hub3d-inspect-backdrop',
    'hub3d-inspect-hint',
    'hub3d-collectible-card',
    'hub3d-options-panel',
    'confirm-modal',
    'btn-toggle-hub3d',
    'btn-toggle-freeplay',
    'btn-toggle-solutions',
    'qa-toolbar',
    'qa-pin-modal',
    'qa-report-modal',
    'btn-loot-inventory',
    'loot-inventory-modal',
    'search-viewer-3d',
    'viewer-3d-zones'
  ]) {
    assert.equal(dev.includes(required), true, `dev HTML must keep "${required}"`);
  }

  for (const forbidden of [
    'btn-hub3d-exit',
    'btn-open-hub3d',
    'room-tour-video',
    'view-editor',
    'nav-editor',
    'btn-quick-pdf',
    'btn-replay-tutorial',
    'btn-reset-intros',
    'DEV-ONLY:',
    'STUDIO-ONLY:'
  ]) {
    assert.equal(dev.includes(forbidden), false, `dev HTML must not include "${forbidden}"`);
  }
});

test('app.js and hub3d-controller.js dynamically import qa-mode.js and apartment-3d.js so 2D fallback never parses Three.js', async () => {
  const appCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'app.js'), 'utf8');
  const hubCtrlCode = await fs.readFile(path.join(PROJECT_ROOT, 'src', 'web', 'hub3d-controller.js'), 'utf8');
  assert.doesNotMatch(appCode, /^\s*import\s+[\s\S]*?\bfrom\s+['"]\.\/qa-mode\.js['"]/m);
  assert.match(appCode, /import\(['"]\.\/qa-mode\.js['"]\)/);
  assert.match(appCode, /from\s+['"]\.\/hub3d-controller\.js['"]/);
  assert.match(appCode, /from\s+['"]\.\/settings-actions\.js['"]/);
  for (const modName of [
    'three',
    './apartment-3d.js',
    './apartment-3d-env.js',
    './apartment-bookshelf-3d.js',
    './apartment-collectibles-3d.js',
    './trophy-inspector-3d.js',
    './collectibles-ui.js',
    './hub3d-options-ui.js'
  ]) {
    const escaped = modName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`^\\s*import\\s+[\\s\\S]*?\\bfrom\\s+['"]${escaped}['"]`, 'm');
    assert.doesNotMatch(appCode, re, `app.js must not statically import ${modName}`);
    assert.doesNotMatch(hubCtrlCode, re, `hub3d-controller.js must not statically import ${modName}`);
  }
  assert.match(hubCtrlCode, /import\(['"]\.\/apartment-3d\.js['"]\)/);
});

test('bundleCssImports excludes 09-editor-qa.css cleanly in prod while keeping Hub3D styles', async () => {
  const prodCss = await bundleCssImports(path.join(PROJECT_ROOT, 'src', 'web', 'styles.css'), {
    exclude: ['./styles/09-editor-qa.css']
  });
  assert.equal(prodCss.includes('.hub3d-stage'), true);
  assert.equal(prodCss.includes('.editor-layout'), false);
  assert.equal(prodCss.includes('.qa-toolbar'), false);
  assert.equal(prodCss.includes('.qa-pin-row'), false);
  assert.equal(prodCss.includes('.qa-pin-row-thumb'), false);
  assert.equal(prodCss.includes('.qa-empty-state'), false);
});
