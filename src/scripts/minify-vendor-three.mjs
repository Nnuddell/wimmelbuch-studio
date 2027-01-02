#!/usr/bin/env node
/**
 * Synchronisiert den Offline-MeshoptDecoder (aus devDependency `meshoptimizer`)
 * nach `src/web/vendor/three/addons/libs/meshopt_decoder.module.js` und
 * minifiziert alle vendored Three.js-ESM-Dateien reproduzierbar mit esbuild.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const VENDOR_THREE_DIR = path.join(PROJECT_ROOT, 'src', 'web', 'vendor', 'three');
const MESHOPT_SRC = path.join(PROJECT_ROOT, 'node_modules', 'meshoptimizer', 'meshopt_decoder.mjs');
const MESHOPT_DEST = path.join(VENDOR_THREE_DIR, 'addons', 'libs', 'meshopt_decoder.module.js');

async function collectJsFiles(dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collectJsFiles(full)));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out.sort();
}

async function syncMeshoptDecoder() {
  try {
    await fs.access(MESHOPT_SRC);
  } catch {
    return false;
  }
  await fs.mkdir(path.dirname(MESHOPT_DEST), { recursive: true });
  await fs.copyFile(MESHOPT_SRC, MESHOPT_DEST);
  return true;
}

export async function minifyVendorThree() {
  const synced = await syncMeshoptDecoder();
  const files = await collectJsFiles(VENDOR_THREE_DIR);
  let totalBefore = 0;
  let totalAfter = 0;
  const results = [];

  for (const filePath of files) {
    const src = await fs.readFile(filePath, 'utf8');
    const beforeBytes = Buffer.byteLength(src, 'utf8');
    const res = await transform(src, {
      loader: 'js',
      format: 'esm',
      target: 'es2022',
      minify: true,
      legalComments: 'eof',
      charset: 'utf8'
    });
    const outCode = res.code;
    const afterBytes = Buffer.byteLength(outCode, 'utf8');
    const tmp = `${filePath}.${process.pid}.tmp`;
    await fs.writeFile(tmp, outCode, 'utf8');
    await fs.rename(tmp, filePath);
    totalBefore += beforeBytes;
    totalAfter += afterBytes;
    results.push({
      rel: path.relative(PROJECT_ROOT, filePath).split(path.sep).join('/'),
      beforeBytes,
      afterBytes
    });
  }

  return { syncedMeshopt: synced, files: results, totalBefore, totalAfter };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  minifyVendorThree()
    .then(({ syncedMeshopt, files, totalBefore, totalAfter }) => {
      for (const f of files) {
        const kb0 = (f.beforeBytes / 1024).toFixed(1);
        const kb1 = (f.afterBytes / 1024).toFixed(1);
        console.log(`  ${f.rel}: ${kb0} KB -> ${kb1} KB`);
      }
      console.log(
        `ERFOLG: ${files.length} Three.js-Vendor-Dateien minifiziert ` +
        `(${(totalBefore / 1048576).toFixed(2)} MB -> ${(totalAfter / 1048576).toFixed(2)} MB, ` +
        `meshoptSynced=${syncedMeshopt}).`
      );
    })
    .catch((err) => {
      console.error(`FEHLER beim Minifizieren von vendor/three: ${err?.message || err}`);
      process.exit(1);
    });
}
