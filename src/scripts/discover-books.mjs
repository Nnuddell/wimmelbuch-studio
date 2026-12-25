import fs from 'node:fs/promises';
import path from 'node:path';

export async function discoverBooks(projectRoot) {
  const booksRoot = path.join(projectRoot, 'books');
  const entries = await fs.readdir(booksRoot, { withFileTypes: true });
  const books = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(booksRoot, entry.name);
    const configPath = path.join(dir, 'book.config.json');
    try {
      const raw = await fs.readFile(configPath, 'utf8');
      const config = JSON.parse(raw);
      const order = Number.isFinite(Number(config.meta?.order)) ? Number(config.meta.order) : 99;
      books.push({ id: entry.name, order, dir, configPath, config });
    } catch {
      // Unvollständige Ordner ohne gültige book.config.json überspringen
    }
  }

  books.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id, 'de'));
  return books;
}
