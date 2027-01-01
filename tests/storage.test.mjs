import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEV_STORAGE_PREFIX,
  detectStorageChannel,
  createChannelStorage
} from '../src/web/storage.js';
import {
  TRILOGY_MIGRATION_KEY,
  runTrilogyFreshStartMigration
} from '../src/web/progression.js';
import {
  encodeProgressBackup,
  decodeProgressBackup
} from '../src/web/updates.js';
import { applyProgressBackupToStorage } from '../src/web/settings-backup-ui.js';

function createRawMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key(i) { return [...map.keys()][i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    dump() { return Object.fromEntries(map.entries()); }
  };
}

test('detectStorageChannel reads wimmelbuch-channel meta tag accurately', () => {
  const makeDoc = (val) => ({
    querySelector: (sel) => (sel === 'meta[name="wimmelbuch-channel"]' && val !== null
      ? { getAttribute: () => val }
      : null)
  });
  assert.equal(detectStorageChannel(makeDoc('dev')), 'dev');
  assert.equal(detectStorageChannel(makeDoc('PROD')), 'prod');
  assert.equal(detectStorageChannel(makeDoc(null)), 'default');
  assert.equal(detectStorageChannel(null), 'default');
});

test('createChannelStorage strictly isolates dev: prefix from prod keys & snapshot', () => {
  assert.equal(DEV_STORAGE_PREFIX, 'dev:');
  const raw = createRawMemoryStorage({
    'wimmelbuch-progress:herr-niemand': '{"01":["a"]}',
    'wimmelbuch_loot_inventory_v1': '{"prod":true}'
  });

  const devStore = createChannelStorage({ rawStorage: raw, channel: 'dev' });
  const prodStore = createChannelStorage({ rawStorage: raw, channel: 'prod' });

  assert.equal(devStore.isDev, true);
  assert.equal(prodStore.isDev, false);
  assert.equal(devStore.length, 0);
  assert.equal(devStore.getItem('wimmelbuch-progress:herr-niemand'), null);

  devStore.setItem('wimmelbuch-progress:herr-niemand', '{"01":["dev-x"]}');
  devStore.setItem('wimmelbuch_freeplay_all', '1');
  devStore.setItem('wimmelbuch_loot_inventory_v1', '{"sternen-tuev":1}');

  // Raw storage holds separate prefixed keys
  assert.equal(raw.getItem('dev:wimmelbuch_freeplay_all'), '1');
  assert.equal(raw.getItem('wimmelbuch-progress:herr-niemand'), '{"01":["a"]}');

  // Prod never sees or removes dev keys
  assert.equal(prodStore.length, 2);
  assert.equal(prodStore.getItem('wimmelbuch_freeplay_all'), null);
  assert.equal(prodStore.getItem('dev:wimmelbuch_freeplay_all'), null);
  prodStore.removeItem('dev:wimmelbuch_freeplay_all');
  assert.equal(devStore.getItem('wimmelbuch_freeplay_all'), '1');
  assert.deepEqual(Object.keys(prodStore.snapshot()).sort(), [
    'wimmelbuch-progress:herr-niemand',
    'wimmelbuch_loot_inventory_v1'
  ]);

  // Dev snapshot returns unprefixed logical keys for portable WB1- backups
  const devSnap = devStore.snapshot();
  assert.equal(devSnap['wimmelbuch_freeplay_all'], '1');
  assert.equal(devSnap['dev:wimmelbuch_freeplay_all'], undefined);

  // Removing logical key in dev leaves prod untouched
  devStore.removeItem('wimmelbuch-progress:herr-niemand');
  assert.equal(devStore.getItem('wimmelbuch-progress:herr-niemand'), null);
  assert.equal(prodStore.getItem('wimmelbuch-progress:herr-niemand'), '{"01":["a"]}');
});

test('migration & WB1 backup replace stay channel-isolated and portable across dev/prod', () => {
  const raw = createRawMemoryStorage({
    'wimmelbuch-progress:herr-niemand-tutorial': '{"01-tag-1-treppenhaus":["prod1"]}',
    [TRILOGY_MIGRATION_KEY]: '1',
    'dev:wimmelbuch-progress:herr-niemand-tutorial': '{"01-tag-1-treppenhaus":["old-dev"]}'
  });

  const devStore = createChannelStorage({ rawStorage: raw, channel: 'dev' });
  const prodStore = createChannelStorage({ rawStorage: raw, channel: 'prod' });

  // Running v3 migration in DEV touches ONLY dev: keys
  const mig = runTrilogyFreshStartMigration(devStore, { studioMode: false });
  assert.equal(mig.migrated, true);
  assert.equal(raw.getItem('dev:wimmelbuch_trilogy_v3_migrated'), '1');
  assert.equal(raw.getItem('dev:wimmelbuch-progress:herr-niemand-tutorial'), null);
  assert.equal(prodStore.getItem('wimmelbuch-progress:herr-niemand-tutorial'), '{"01-tag-1-treppenhaus":["prod1"]}');

  // WB1 export from prod imports cleanly into dev under dev: prefix without overwriting prod
  const code = encodeProgressBackup(prodStore.snapshot());
  const decoded = decodeProgressBackup(code);
  assert.equal(decoded.ok, true);
  assert.equal(decoded.entries['dev:wimmelbuch-progress:herr-niemand-tutorial'], undefined);

  applyProgressBackupToStorage(devStore, decoded.entries, { replaceExisting: true });
  assert.equal(devStore.getItem('wimmelbuch-progress:herr-niemand-tutorial'), '{"01-tag-1-treppenhaus":["prod1"]}');
  assert.equal(raw.getItem('dev:wimmelbuch-progress:herr-niemand-tutorial'), '{"01-tag-1-treppenhaus":["prod1"]}');
  assert.equal(prodStore.getItem('wimmelbuch-progress:herr-niemand-tutorial'), '{"01-tag-1-treppenhaus":["prod1"]}');
});
