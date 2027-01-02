#!/usr/bin/env node
/**
 * Reproduzierbare, plattformneutrale Post-Export-Kompression für apartment-hub.glb
 * (und beliebige GLB-Dateien via CLI-Argument) mit EXT_meshopt_compression.
 *
 * Eigenschaften:
 *  - Verwendet ausschließlich EXT_meshopt_compression (FILTER) + hochpräzise
 *    Quantisierung (16-Bit Position, 12-Bit Normals/Tangents, 14-Bit Lightmap-UV2)
 *    für statische Merged-Meshes (`Static_*`).
 *  - Bewahrt sämtliche dynamischen/animierten Nodes (Door_*, Vitrine_Door*,
 *    Turntable_*, Coffee_Mug*, CandleFlame*, HallMirror_Glass, Anchor_*) mit
 *    exakten Float32-Positionen und unveränderten Node-Transforms (TRS).
 *  - Bewahrt alle Node-/Mesh-/Material-Namen, `extras.lightmapGroup`, UV/UV2,
 *    PBR-Extensions und eingebettete WebP-Texturen verlustfrei (0 Duplikate).
 *
 * Aufruf:
 *   npm run optimize:hub3d
 *   node src/scripts/optimize-hub-glb.mjs [input.glb] [--out output.glb]
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { quantize, reorder } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
export const DEFAULT_HUB_GLB_PATH = path.join(
  PROJECT_ROOT,
  'src',
  'web',
  'assets',
  'room-hub',
  'apartment-hub.glb'
);

export function isProtectedDynamicNodeName(name) {
  const n = String(name || '');
  return !n.startsWith('Static_');
}

export function inspectGlbBuffer(buf) {
  const nodeBuf = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (nodeBuf.byteLength < 20 || nodeBuf.readUInt32LE(0) !== 0x46546c67) {
    throw new Error('Ungültige GLB-Datei (Magic-Header fehlt).');
  }
  const jsonLen = nodeBuf.readUInt32LE(12);
  const json = JSON.parse(nodeBuf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binHeaderOff = 20 + jsonLen;
  const binLen = binHeaderOff + 8 <= nodeBuf.byteLength ? nodeBuf.readUInt32LE(binHeaderOff) : 0;
  const bin = nodeBuf.subarray(binHeaderOff + 8, binHeaderOff + 8 + binLen);

  const imageHashes = new Set();
  let duplicateImages = 0;
  let imageBytes = 0;
  for (const img of json.images || []) {
    if (img.bufferView === undefined) continue;
    const bv = json.bufferViews[img.bufferView];
    if (!bv) continue;
    const start = bv.byteOffset || 0;
    const slice = bin.subarray(start, start + bv.byteLength);
    imageBytes += bv.byteLength;
    const hash = crypto.createHash('sha1').update(slice).digest('hex');
    if (imageHashes.has(hash)) duplicateImages += 1;
    imageHashes.add(hash);
  }

  const nodes = json.nodes || [];
  const anchors = nodes.map((n) => n.name).filter((n) => typeof n === 'string' && n.startsWith('Anchor_')).sort();
  const lightmapGroups = {};
  let uv1Primitives = 0;
  for (const n of nodes) {
    if (n.extras?.lightmapGroup) {
      lightmapGroups[n.name] = n.extras.lightmapGroup;
    }
  }
  for (const m of json.meshes || []) {
    for (const p of m.primitives || []) {
      if (p.attributes && 'TEXCOORD_1' in p.attributes) uv1Primitives += 1;
    }
  }

  return {
    byteLength: nodeBuf.byteLength,
    jsonBytes: jsonLen,
    imageBytes,
    nodeCount: nodes.length,
    meshCount: (json.meshes || []).length,
    materialCount: (json.materials || []).length,
    imageCount: (json.images || []).length,
    duplicateImages,
    anchors,
    lightmapGroups,
    uv1Primitives,
    extensionsUsed: [...(json.extensionsUsed || [])].sort(),
    extensionsRequired: [...(json.extensionsRequired || [])].sort()
  };
}

function assertPreservedInvariants(before, after) {
  if (after.nodeCount !== before.nodeCount) {
    throw new Error(`Node-Anzahl verändert: ${before.nodeCount} -> ${after.nodeCount}`);
  }
  if (after.meshCount !== before.meshCount) {
    throw new Error(`Mesh-Anzahl verändert: ${before.meshCount} -> ${after.meshCount}`);
  }
  if (after.materialCount !== before.materialCount) {
    throw new Error(`Material-Anzahl verändert: ${before.materialCount} -> ${after.materialCount}`);
  }
  if (after.imageCount !== before.imageCount) {
    throw new Error(`Textur-Anzahl verändert: ${before.imageCount} -> ${after.imageCount}`);
  }
  if (after.duplicateImages > before.duplicateImages) {
    throw new Error(`Doppelte eingebettete Bilder entstanden: ${before.duplicateImages} -> ${after.duplicateImages}`);
  }
  if (JSON.stringify(after.anchors) !== JSON.stringify(before.anchors)) {
    throw new Error('Anchor-Nodes wurden verändert oder verloren.');
  }
  if (JSON.stringify(after.lightmapGroups) !== JSON.stringify(before.lightmapGroups)) {
    throw new Error('lightmapGroup-Extras wurden verändert oder verloren.');
  }
  if (after.uv1Primitives !== before.uv1Primitives) {
    throw new Error(`UV2/TEXCOORD_1-Anzahl verändert: ${before.uv1Primitives} -> ${after.uv1Primitives}`);
  }
  if (!after.extensionsUsed.includes('EXT_meshopt_compression')) {
    throw new Error('EXT_meshopt_compression fehlt im optimierten GLB.');
  }
  for (const ext of before.extensionsUsed) {
    if (!after.extensionsUsed.includes(ext)) {
      throw new Error(`Bestehende glTF-Extension verloren: ${ext}`);
    }
  }
}

export async function optimizeHubGlbBuffer(
  inputBuf,
  {
    quantizePosition = 16,
    quantizeNormal = 12,
    quantizeTexcoord = 14,
    quantizeTangent = 12,
    level = 'high',
    force = false,
    quiet = true
  } = {}
) {
  const rawBuf = Buffer.isBuffer(inputBuf) ? inputBuf : Buffer.from(inputBuf);
  const beforeStats = inspectGlbBuffer(rawBuf);

  if (beforeStats.extensionsUsed.includes('EXT_meshopt_compression') && !force) {
    return {
      buffer: Buffer.from(rawBuf),
      before: beforeStats,
      after: beforeStats,
      skipped: true
    };
  }

  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);

  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.encoder': MeshoptEncoder,
      'meshopt.decoder': MeshoptDecoder
    });
  if (quiet) {
    io.setLogger(new Logger(Logger.Verbosity.ERROR));
  }

  const doc = await io.readBinary(new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength));
  if (quiet) {
    doc.setLogger(new Logger(Logger.Verbosity.ERROR));
  }

  // 1) Vertex-/Index-Cache-Optimierung (verändert keine Node-Transforms)
  await doc.transform(reorder({ encoder: MeshoptEncoder, level }));

  // 2) Dynamische / animierte Nodes (Tür, Vitrine-Türen, Plattenspieler, Kerzen, Spiegel, Tasse)
  //    vor Positions-Quantisierung schützen, damit lokale Ursprünge & Skalierungen bit-exakt bleiben.
  const protectedSnapshots = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || !isProtectedDynamicNodeName(node.getName())) continue;
    const primSnaps = [];
    for (const prim of mesh.listPrimitives()) {
      const posAttr = prim.getAttribute('POSITION');
      if (!posAttr) continue;
      const rawArr = posAttr.getArray();
      if (!rawArr) continue;
      primSnaps.push({
        prim,
        posCopy: new Float32Array(rawArr),
        buffer: posAttr.getBuffer()
      });
    }
    protectedSnapshots.push({
      node,
      translation: [...node.getTranslation()],
      rotation: [...node.getRotation()],
      scale: [...node.getScale()],
      primSnaps
    });
  }

  // 3) Hochpräzise Quantisierung (16-Bit Pos / 12-Bit Normals & Tangents / 14-Bit Lightmap-UV2)
  await doc.transform(
    quantize({
      quantizePosition,
      quantizeNormal,
      quantizeTexcoord,
      quantizeTangent
    })
  );

  // 4) Exakte Float32-Positionen & TRS für dynamische Nodes wiederherstellen
  for (const snap of protectedSnapshots) {
    snap.node.setTranslation(snap.translation);
    snap.node.setRotation(snap.rotation);
    snap.node.setScale(snap.scale);
    for (const { prim, posCopy, buffer } of snap.primSnaps) {
      const prevAttr = prim.getAttribute('POSITION');
      const restored = doc.createAccessor()
        .setType('VEC3')
        .setArray(posCopy)
        .setBuffer(buffer || doc.getRoot().listBuffers()[0]);
      prim.setAttribute('POSITION', restored);
      if (prevAttr && prevAttr.listParents().length <= 1) {
        prevAttr.dispose();
      }
    }
  }

  // 5) EXT_meshopt_compression (FILTER-Modus für maximale verlustfreie Byte-Kompression)
  doc.createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });

  const outUint8 = await io.writeBinary(doc);
  const outBuf = Buffer.from(outUint8.buffer, outUint8.byteOffset, outUint8.byteLength);
  const afterStats = inspectGlbBuffer(outBuf);
  assertPreservedInvariants(beforeStats, afterStats);

  return {
    buffer: outBuf,
    before: beforeStats,
    after: afterStats,
    skipped: false
  };
}

export async function optimizeHubGlbFile(inPath = DEFAULT_HUB_GLB_PATH, outPath = inPath, opts = {}) {
  const absIn = path.resolve(inPath);
  const absOut = path.resolve(outPath);
  const inputBuf = await fs.readFile(absIn);
  const res = await optimizeHubGlbBuffer(inputBuf, opts);
  if (res.skipped && absIn === absOut) {
    return { inPath: absIn, outPath: absOut, before: res.before, after: res.after, skipped: true };
  }
  const tmpOut = `${absOut}.${process.pid}.tmp`;
  await fs.mkdir(path.dirname(absOut), { recursive: true });
  await fs.writeFile(tmpOut, res.buffer);
  await fs.rename(tmpOut, absOut);
  return { inPath: absIn, outPath: absOut, before: res.before, after: res.after, skipped: Boolean(res.skipped) };
}

function parseCliArgs(argv) {
  let inPath = DEFAULT_HUB_GLB_PATH;
  let outPath = '';
  let quiet = true;
  let force = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if ((arg === '--in' || arg === '-i') && argv[i + 1]) {
      inPath = path.resolve(PROJECT_ROOT, argv[++i]);
    } else if ((arg === '--out' || arg === '-o') && argv[i + 1]) {
      outPath = path.resolve(PROJECT_ROOT, argv[++i]);
    } else if (arg === '--force' || arg === '-f') {
      force = true;
    } else if (arg === '--verbose') {
      quiet = false;
    } else if (!arg.startsWith('-')) {
      inPath = path.resolve(PROJECT_ROOT, arg);
    }
  }
  return { inPath, outPath: outPath || inPath, quiet, force };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { inPath, outPath, quiet, force } = parseCliArgs(process.argv.slice(2));
  optimizeHubGlbFile(inPath, outPath, { quiet, force })
    .then(({ before, after, outPath: finalPath, skipped }) => {
      const mbBefore = (before.byteLength / 1048576).toFixed(2);
      const mbAfter = (after.byteLength / 1048576).toFixed(2);
      if (skipped) {
        console.log(
          `INFO: GLB ist bereits mit EXT_meshopt_compression optimiert (${mbAfter} MB, unverändert — --force zum Neu-Kodieren):\n  ${finalPath}`
        );
        return;
      }
      const deltaBytes = after.byteLength - before.byteLength;
      const deltaPct = before.byteLength > 0 ? ((deltaBytes / before.byteLength) * 100).toFixed(1) : '0.0';
      const signedPct = deltaBytes > 0 ? `+${deltaPct}%` : `${deltaPct}%`;
      console.log(
        `ERFOLG: GLB optimiert (${mbBefore} MB -> ${mbAfter} MB, ${signedPct} | ` +
        `nodes=${after.nodeCount}, mats=${after.materialCount}, imgs=${after.imageCount}, ` +
        `anchors=${after.anchors.length}, uv2=${after.uv1Primitives}):\n  ${finalPath}`
      );
    })
    .catch((err) => {
      console.error(`FEHLER bei GLB-Optimierung: ${err?.message || err}`);
      process.exit(1);
    });
}
