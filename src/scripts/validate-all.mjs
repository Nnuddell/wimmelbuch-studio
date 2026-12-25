import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverBooks } from './discover-books.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const validatorScript = path.join(__dirname, 'validate-book.mjs');
const webFlag = process.argv.includes('--web');

const discoveredBooks = await discoverBooks(PROJECT_ROOT);
if (!discoveredBooks.length) {
  console.error('Keine Bücher unter books/*/book.config.json gefunden.');
  process.exit(1);
}

for (const { id: bookId } of discoveredBooks) {
  const args = [validatorScript, '--book', bookId];
  if (webFlag) args.push('--web');
  const res = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

console.log(`ALLE ${discoveredBooks.length} BÜCHER GÜLTIG${webFlag ? ' (Web-Modus)' : ''}.`);
