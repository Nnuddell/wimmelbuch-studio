import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const validatorScript = path.join(__dirname, 'validate-book.mjs');
const webFlag = process.argv.includes('--web');

const BOOKS = ['herr-niemand-tutorial', 'herr-niemand', 'herr-niemand-weltreise'];

for (const bookId of BOOKS) {
  const args = [validatorScript, '--book', bookId];
  if (webFlag) args.push('--web');
  const res = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

console.log(`ALLE ${BOOKS.length} BÜCHER GÜLTIG${webFlag ? ' (Web-Modus)' : ''}.`);
