import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SMOKE_TESTS = new Set([
  'browser-smoke.test.mjs',
  'smoke-2d-pwa.test.mjs',
  'smoke-hub3d.test.mjs'
]);
const files = readdirSync(__dirname)
  .filter((f) => f.endsWith('.test.mjs') && !SMOKE_TESTS.has(f))
  .sort()
  .map((f) => path.join(__dirname, f));

const res = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(res.status ?? 1);
