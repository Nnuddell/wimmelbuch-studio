import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function parseArgs(argv) {
  const args = { book: 'herr-niemand-tutorial', web: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--book' && argv[i + 1]) {
      args.book = argv[i + 1];
      i++;
    } else if (argv[i] === '--web') {
      args.web = true;
    }
  }
  return args;
}

export const TILE_SUM_WARN_BYTES = Math.round(6.5 * 1024 * 1024);
export const SINGLE_TILE_WARN_BYTES = 950 * 1024;
export const RAW_AVATAR_PNG_WARN_BYTES = 400 * 1024;

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function validateBook(bookId, { web = false, throwOnError = false } = {}) {
  const bookDir = path.join(PROJECT_ROOT, 'books', bookId);
  const configPath = path.join(bookDir, 'book.config.json');
  const errors = [];
  const warnings = [];
  const summaryRows = [];
  const warnedLargeAvatars = new Set();

  async function warnIfLargeAvatarPng(relPath) {
    if (!relPath || typeof relPath !== 'string' || !relPath.toLowerCase().endsWith('.png')) return;
    if (warnedLargeAvatars.has(relPath)) return;
    const absPath = path.join(bookDir, relPath);
    try {
      const st = await fs.stat(absPath);
      if (st.size > RAW_AVATAR_PNG_WARN_BYTES) {
        warnedLargeAvatars.add(relPath);
        warnings.push(
          `Großes Roh-Avatar-/Speaker-PNG (${Math.round(st.size / 1024)} KB > 400 KB Soft-Budget): ${relPath}`
        );
      }
    } catch {
      // Fehlende Dateien werden bereits als Fehler gemeldet
    }
  }

  if (!(await exists(configPath))) {
    const msg = `FEHLER: Konfigurationsdatei fehlt: ${configPath}`;
    if (throwOnError) throw new Error(msg);
    console.error(msg);
    process.exit(1);
  }

  let config;
  try {
    config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  } catch (err) {
    const msg = `FEHLER: Ungültiges JSON in ${configPath}: ${err.message}`;
    if (throwOnError) throw new Error(msg);
    console.error(msg);
    process.exit(1);
  }

  // Pflichtfelder prüfen
  if (!config.id || typeof config.id !== 'string') errors.push('Feld "id" fehlt oder ist kein String.');
  if (!config.meta?.title) errors.push('Feld "meta.title" fehlt.');
  if (!config.meta?.subtitle) errors.push('Feld "meta.subtitle" fehlt.');
  if (config.meta?.season !== undefined) {
    const sn = Number(config.meta.season);
    if (!Number.isInteger(sn) || sn < 1) {
      errors.push(`Ungültige meta.season: "${config.meta.season}" (erlaubt: positive Ganzzahl >= 1).`);
    }
  }
  if (!config.cover?.image) errors.push('Feld "cover.image" fehlt.');
  if (!Array.isArray(config.characters) || config.characters.length === 0) {
    errors.push('Feld "characters" fehlt oder ist leer.');
  }
  if (!Array.isArray(config.scenes) || config.scenes.length === 0) {
    errors.push('Feld "scenes" fehlt oder ist leer.');
  }

  // Cover-Bild & Layout prüfen
  if (config.cover?.layout && !['full', 'spread-wrap'].includes(config.cover.layout)) {
    errors.push(`Ungültiges cover.layout: "${config.cover.layout}" (erlaubt: "full", "spread-wrap").`);
  }
  if (config.cover?.spineWidthMm !== undefined) {
    const sw = Number(config.cover.spineWidthMm);
    if (!Number.isFinite(sw) || sw < 4 || sw > 24) {
      errors.push(`Ungültige cover.spineWidthMm: ${config.cover.spineWidthMm} (erlaubt: 4 bis 24 mm).`);
    }
  }
  if (config.cover?.image) {
    const coverPath = path.join(bookDir, config.cover.image);
    if (!(await exists(coverPath))) {
      errors.push(`Cover-Bild fehlt: ${config.cover.image}`);
    } else {
      try {
        const meta = await sharp(coverPath).metadata();
        if (!meta.width || !meta.height) {
          errors.push(`Cover-Dimensionen nicht lesbar: ${config.cover.image}`);
        } else {
          if (meta.width <= meta.height) {
            errors.push(`Cover ist nicht im Querformat (${meta.width}x${meta.height}).`);
          }
          if (meta.width < 1000) {
            errors.push(`Cover-Breite unter 1000px (${meta.width}px).`);
          }
          summaryRows.push(['Cover', config.cover.image, `${meta.width}x${meta.height}`, 'OK']);
        }
      } catch (err) {
        errors.push(`Cover-Bild nicht lesbar: ${err.message}`);
      }
    }
  }

  // Figuren prüfen
  const charIds = new Set();
  for (const ch of config.characters || []) {
    if (!ch.id) {
      errors.push('Eine Figur hat keine "id".');
      continue;
    }
    if (charIds.has(ch.id)) {
      errors.push(`Doppelte Figuren-ID: "${ch.id}"`);
    }
    charIds.add(ch.id);

    if (!ch.name) errors.push(`Figur "${ch.id}" hat keinen "name".`);
    if (ch.avatar) {
      const avatarPath = path.join(bookDir, ch.avatar);
      if (!(await exists(avatarPath))) {
        errors.push(`Avatar fehlt für Figur "${ch.id}": ${ch.avatar}`);
      } else {
        try {
          const meta = await sharp(avatarPath).metadata();
          summaryRows.push([`Figur: ${ch.name}`, ch.avatar, `${meta.width}x${meta.height}`, 'OK']);
          await warnIfLargeAvatarPng(ch.avatar);
        } catch (err) {
          errors.push(`Avatar nicht lesbar für "${ch.id}": ${err.message}`);
        }
      }
    } else {
      warnings.push(`Figur "${ch.id}" hat keinen Avatar.`);
    }

    if (ch.referenceSheet) {
      const refPath = path.join(bookDir, ch.referenceSheet);
      if (!(await exists(refPath))) {
        warnings.push(`Referenz-Sheet fehlt für Figur "${ch.id}": ${ch.referenceSheet}`);
      }
    }
  }

  // Szenen prüfen
  const sceneIds = new Set();
  for (const scene of config.scenes || []) {
    if (!scene.id) {
      errors.push('Eine Szene hat keine "id".');
      continue;
    }
    if (sceneIds.has(scene.id)) {
      errors.push(`Doppelte Szenen-ID: "${scene.id}"`);
    }
    sceneIds.add(scene.id);

    if (!scene.title) errors.push(`Szene "${scene.id}" hat keinen "title".`);
    if (typeof scene.difficulty !== 'number' || scene.difficulty < 1 || scene.difficulty > 5) {
      errors.push(`Szene "${scene.id}": "difficulty" muss zwischen 1 und 5 liegen.`);
    }
    if (!scene.image) {
      errors.push(`Szene "${scene.id}" hat kein "image".`);
      continue;
    }

    const hasTiles = Array.isArray(scene.tiles?.items) && scene.tiles.items.length > 0;
    const is3dScene = scene.type === '3d-glb';
    const imgPath = path.join(bookDir, scene.image);
    const imgExists = await exists(imgPath);

    if (scene.tiles !== undefined) {
      const tiles = scene.tiles;
      if (!tiles || typeof tiles !== 'object') {
        errors.push(`Szene "${scene.id}": "tiles" muss ein Objekt sein.`);
      } else {
        for (const dimKey of ['cols', 'rows', 'width', 'height', 'tileWidth', 'tileHeight']) {
          if (!Number.isInteger(tiles[dimKey]) || tiles[dimKey] <= 0) {
            errors.push(`Szene "${scene.id}": tiles.${dimKey} (${tiles[dimKey]}) muss eine positive Ganzzahl sein.`);
          }
        }
        if (Number.isInteger(tiles.width) && Number.isInteger(tiles.height)) {
          if (tiles.width <= tiles.height) {
            errors.push(`Szene "${scene.id}": tiles ist nicht im Querformat (${tiles.width}x${tiles.height}).`);
          }
          if (tiles.width < 1000) {
            errors.push(`Szene "${scene.id}": tiles.width unter 1000px (${tiles.width}px).`);
          }
        }
        if (!Array.isArray(tiles.items) || tiles.items.length === 0) {
          errors.push(`Szene "${scene.id}": tiles.items muss ein nicht-leeres Array sein.`);
        } else if (Number.isInteger(tiles.cols) && Number.isInteger(tiles.rows) && tiles.cols > 0 && tiles.rows > 0) {
          const expectedCount = tiles.cols * tiles.rows;
          if (tiles.items.length !== expectedCount) {
            errors.push(`Szene "${scene.id}": tiles.items.length (${tiles.items.length}) muss cols * rows (${expectedCount}) entsprechen.`);
          }
        }
      }
    }

    if (scene.revealImage !== undefined) {
      if (typeof scene.revealImage !== 'string' || !scene.revealImage.trim()) {
        errors.push(`Szene "${scene.id}": "revealImage" muss ein nicht-leerer String sein.`);
      } else {
        const revPath = path.join(bookDir, scene.revealImage);
        if (!(await exists(revPath))) {
          errors.push(`revealImage fehlt für "${scene.id}": ${scene.revealImage}`);
        } else {
          try {
            const rm = await sharp(revPath).metadata();
            if (!rm.width || !rm.height) errors.push(`revealImage nicht lesbar für "${scene.id}": ${scene.revealImage}`);
          } catch (err) {
            errors.push(`revealImage nicht lesbar für "${scene.id}": ${err.message}`);
          }
        }
      }
    }

    if (scene.worldAvatars !== undefined) {
      const waList = Array.isArray(scene.worldAvatars)
        ? scene.worldAvatars.map((item, idx) => ({
            key: `[${idx}]`,
            rel: typeof item === 'string' ? item : item?.avatar
          }))
        : scene.worldAvatars && typeof scene.worldAvatars === 'object'
          ? Object.entries(scene.worldAvatars).map(([key, val]) => ({ key, rel: val }))
          : null;
      if (!waList) {
        errors.push(`Szene "${scene.id}": "worldAvatars" muss ein Array oder Objekt sein.`);
      } else {
        for (const entry of waList) {
          if (typeof entry.rel !== 'string' || !entry.rel.trim()) {
            errors.push(`Szene "${scene.id}": worldAvatars.${entry.key} ist kein gültiger Dateipfad.`);
            continue;
          }
          const waPath = path.join(bookDir, entry.rel);
          if (!(await exists(waPath))) {
            errors.push(`worldAvatars.${entry.key} fehlt für "${scene.id}": ${entry.rel}`);
          } else {
            try {
              const wm = await sharp(waPath).metadata();
              if (!wm.width || !wm.height) {
                errors.push(`worldAvatars.${entry.key} nicht lesbar für "${scene.id}": ${entry.rel}`);
              } else {
                await warnIfLargeAvatarPng(entry.rel);
              }
            } catch (err) {
              errors.push(`worldAvatars.${entry.key} nicht lesbar für "${scene.id}": ${err.message}`);
            }
          }
        }
      }
    }

    if (web && hasTiles) {
      if (scene.thumb) {
        const thumbPath = path.join(bookDir, scene.thumb);
        if (!(await exists(thumbPath))) {
          errors.push(`Thumbnail fehlt für "${scene.id}": ${scene.thumb}`);
        } else {
          try {
            const tm = await sharp(thumbPath).metadata();
            if (!tm.width || !tm.height) errors.push(`Thumbnail nicht lesbar für "${scene.id}": ${scene.thumb}`);
          } catch (err) {
            errors.push(`Thumbnail nicht lesbar für "${scene.id}": ${err.message}`);
          }
        }
      }
      let tilesOk = 0;
      let tileSumBytes = 0;
      for (const tileRel of scene.tiles.items) {
        const tilePath = path.join(bookDir, tileRel);
        if (!(await exists(tilePath))) {
          errors.push(`Kachel fehlt für "${scene.id}": ${tileRel}`);
        } else {
          try {
            const [meta, st] = await Promise.all([sharp(tilePath).metadata(), fs.stat(tilePath)]);
            if (!meta.width || !meta.height) {
              errors.push(`Kachel-Dimensionen nicht lesbar: ${tileRel}`);
            } else {
              tilesOk++;
              tileSumBytes += st.size;
              if (st.size > SINGLE_TILE_WARN_BYTES) {
                warnings.push(
                  `Szene "${scene.id}": Einzeltile ${tileRel} ist ${Math.round(st.size / 1024)} KB (> 950 KB Soft-Budget).`
                );
              }
            }
          } catch (err) {
            errors.push(`Kachel nicht lesbar für "${scene.id}": ${err.message}`);
          }
        }
      }
      if (tileSumBytes > TILE_SUM_WARN_BYTES) {
        warnings.push(
          `Szene "${scene.id}": Kachel-Summe ist ${(tileSumBytes / (1024 * 1024)).toFixed(2)} MB (> 6,5 MB Soft-Budget).`
        );
      }
      if (tilesOk === scene.tiles.items.length) {
        summaryRows.push([
          `Szene: ${scene.title}`,
          `${tilesOk} Kacheln (${scene.tiles.cols}x${scene.tiles.rows})`,
          `${scene.tiles.width}x${scene.tiles.height}`,
          `${(scene.targets || []).length} Ziele`
        ]);
      }
    } else if (web && is3dScene) {
      if (!scene.thumb) {
        errors.push(`Thumbnail fehlt in 3D-Szene "${scene.id}" (Feld "thumb").`);
      } else {
        const thumbPath = path.join(bookDir, scene.thumb);
        if (!(await exists(thumbPath))) {
          errors.push(`Thumbnail fehlt für "${scene.id}": ${scene.thumb}`);
        } else {
          try {
            const tm = await sharp(thumbPath).metadata();
            if (!tm.width || !tm.height) errors.push(`Thumbnail nicht lesbar für "${scene.id}": ${scene.thumb}`);
            else summaryRows.push([`Szene: ${scene.title}`, scene.thumb, `${tm.width}x${tm.height}`, `${(scene.targets || []).length} Ziele`]);
          } catch (err) {
            errors.push(`Thumbnail nicht lesbar für "${scene.id}": ${err.message}`);
          }
        }
      }
    } else if (!imgExists) {
      errors.push(`Szenenbild fehlt für "${scene.id}": ${scene.image}`);
    } else {
      try {
        const meta = await sharp(imgPath).metadata();
        if (!meta.width || !meta.height) {
          errors.push(`Szenenbild-Dimensionen nicht lesbar: ${scene.image}`);
        } else {
          if (meta.width <= meta.height) {
            errors.push(`Szene "${scene.id}" ist nicht im Querformat (${meta.width}x${meta.height}).`);
          }
          if (meta.width < 1000) {
            errors.push(`Szene "${scene.id}" ist schmaler als 1000px (${meta.width}px).`);
          }
          summaryRows.push([
            `Szene: ${scene.title}`,
            scene.image,
            `${meta.width}x${meta.height}`,
            `${(scene.targets || []).length} Ziele`
          ]);
        }
      } catch (err) {
        errors.push(`Szenenbild nicht lesbar für "${scene.id}": ${err.message}`);
      }
    }

    if (scene.baseImage && !web) {
      const basePath = path.join(bookDir, scene.baseImage);
      if (!(await exists(basePath))) {
        warnings.push(`Basisbild (baseImage) fehlt für "${scene.id}": ${scene.baseImage}`);
      }
    }

    const validZoneIds = new Set();
    if (is3dScene) {
      if (!scene.glb || typeof scene.glb !== 'string') {
        errors.push(`3D-Szene "${scene.id}" braucht ein "glb"-Feld.`);
      } else {
        const glbPath = path.join(bookDir, scene.glb);
        if (!(await exists(glbPath))) {
          errors.push(`GLB-Datei fehlt für 3D-Szene "${scene.id}": ${scene.glb}`);
        } else {
          const st = await fs.stat(glbPath);
          if (st.size <= 50_000) {
            errors.push(`GLB-Datei zu klein für "${scene.id}": ${st.size} Bytes (${scene.glb}).`);
          }
          const fh = await fs.open(glbPath, 'r');
          try {
            const magicBuf = Buffer.alloc(4);
            await fh.read(magicBuf, 0, 4, 0);
            if (magicBuf.toString('ascii') !== 'glTF') {
              errors.push(`GLB-Datei hat keinen gültigen glTF-Header: ${scene.glb}`);
            }
          } finally {
            await fh.close();
          }
          summaryRows.push([
            `3D-Modell: ${scene.title}`,
            scene.glb,
            `${(st.size / (1024 * 1024)).toFixed(2)} MB`,
            'OK'
          ]);
        }
      }

      if (!Array.isArray(scene.cameraZones) || scene.cameraZones.length === 0) {
        errors.push(`3D-Szene "${scene.id}" braucht ein nicht-leeres "cameraZones"-Array.`);
      } else {
        for (let zi = 0; zi < scene.cameraZones.length; zi++) {
          const z = scene.cameraZones[zi];
          if (!z?.id || !String(z.id).trim()) {
            errors.push(`3D-Szene "${scene.id}": cameraZones[${zi}] hat keine "id".`);
            continue;
          }
          if (validZoneIds.has(z.id)) {
            errors.push(`3D-Szene "${scene.id}": doppelte cameraZones-ID "${z.id}".`);
          }
          validZoneIds.add(z.id);
          if (!z.label || !String(z.label).trim()) {
            errors.push(`3D-Szene "${scene.id}": cameraZones[${zi}] ("${z.id}") hat kein "label".`);
          }
          const okVec3 = (arr) => Array.isArray(arr) && arr.length === 3 && arr.every((v) => typeof v === 'number' && Number.isFinite(v));
          if (!okVec3(z.pos)) {
            errors.push(`3D-Szene "${scene.id}": cameraZones["${z.id}"].pos muss 3 endliche Zahlen enthalten.`);
          }
          if (!okVec3(z.target)) {
            errors.push(`3D-Szene "${scene.id}": cameraZones["${z.id}"].target muss 3 endliche Zahlen enthalten.`);
          }
        }
      }
    }

    // Optionales storyIntro prüfen
    if (scene.storyIntro !== undefined) {
      const validFx = new Set([
        'none',
        'pa-intercom',
        'outdoor-stage',
        'helmet',
        'hall',
        'megaphone',
        'magic-reverb',
        'walkie-talkie',
        'space-comms',
        'cyber-intercom',
        'mecha-robot'
      ]);
      const lines = scene.storyIntro?.lines;
      if (!Array.isArray(lines) || lines.length === 0) {
        errors.push(`Szene "${scene.id}": storyIntro.lines muss ein nicht-leeres Array sein.`);
      } else {
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const label = `storyIntro.lines[${i}] in "${scene.id}"`;
          if (!line?.speakerName || !String(line.speakerName).trim()) {
            errors.push(`${label}: "speakerName" fehlt.`);
          }
          if (!line?.text || !String(line.text).trim()) {
            errors.push(`${label}: "text" fehlt.`);
          }
          if (line?.fx !== undefined && !validFx.has(line.fx)) {
            errors.push(`${label}: unbekanntes fx-Preset "${line.fx}".`);
          }
          if (line?.avatar) {
            const avatarPath = path.join(bookDir, line.avatar);
            if (!(await exists(avatarPath))) {
              errors.push(`${label}: Avatar fehlt (${line.avatar}).`);
            } else {
              try {
                const meta = await sharp(avatarPath).metadata();
                if (!meta.width || !meta.height) {
                  errors.push(`${label}: Avatar nicht lesbar (${line.avatar}).`);
                } else {
                  await warnIfLargeAvatarPng(line.avatar);
                }
              } catch (err) {
                errors.push(`${label}: Avatar nicht lesbar (${line.avatar}): ${err.message}`);
              }
            }
          }
          if (line?.audio) {
            const audioPath = path.join(bookDir, line.audio);
            if (!(await exists(audioPath))) {
              errors.push(`${label}: Audio-Datei fehlt (${line.audio}).`);
            } else {
              const st = await fs.stat(audioPath);
              if (st.size <= 1024) {
                errors.push(`${label}: Audio-Datei zu klein (${st.size} Bytes, ${line.audio}).`);
              }
            }
          }
        }
      }
    }

    // Targets prüfen
    if (!Array.isArray(scene.targets) || scene.targets.length === 0) {
      errors.push(`Szene "${scene.id}" hat keine Suchziele ("targets").`);
      continue;
    }

    const targetIds = new Set();
    for (const t of scene.targets) {
      if (!t.id) {
        errors.push(`Ein Ziel in Szene "${scene.id}" hat keine "id".`);
        continue;
      }
      if (targetIds.has(t.id)) {
        errors.push(`Doppelte Ziel-ID "${t.id}" in Szene "${scene.id}".`);
      }
      targetIds.add(t.id);

      if (!t.label || !String(t.label).trim()) {
        errors.push(`Ziel "${t.id}" in "${scene.id}" hat kein "label".`);
      }
      if (!t.hint || !String(t.hint).trim()) {
        errors.push(`Ziel "${t.id}" in "${scene.id}" hat keinen "hint".`);
      }
      if (typeof t.x !== 'number' || t.x < 0 || t.x > 1) {
        errors.push(`Ziel "${t.id}" in "${scene.id}": x (${t.x}) muss in [0, 1] liegen.`);
      }
      if (typeof t.y !== 'number' || t.y < 0 || t.y > 1) {
        errors.push(`Ziel "${t.id}" in "${scene.id}": y (${t.y}) muss in [0, 1] liegen.`);
      }
      if (typeof t.radius !== 'number' || t.radius < 0.005 || t.radius > 0.25) {
        errors.push(`Ziel "${t.id}" in "${scene.id}": radius (${t.radius}) muss in [0.005, 0.25] liegen.`);
      }
      if (t.rx !== undefined && (typeof t.rx !== 'number' || t.rx < 0.005 || t.rx > 0.25)) {
        errors.push(`Ziel "${t.id}" in "${scene.id}": rx (${t.rx}) muss in [0.005, 0.25] liegen.`);
      }
      if (t.ry !== undefined && (typeof t.ry !== 'number' || t.ry < 0.005 || t.ry > 0.25)) {
        errors.push(`Ziel "${t.id}" in "${scene.id}": ry (${t.ry}) muss in [0.005, 0.25] liegen.`);
      }
      if (t.rot !== undefined && (typeof t.rot !== 'number' || !Number.isFinite(t.rot) || t.rot < -180 || t.rot > 180)) {
        errors.push(`Ziel "${t.id}" in "${scene.id}": rot (${t.rot}) muss in [-180, 180] liegen.`);
      }
      if (t.contours !== undefined) {
        if (!Array.isArray(t.contours) || t.contours.length === 0) {
          errors.push(`Ziel "${t.id}" in "${scene.id}": contours muss ein nicht-leeres Array von Polygonen sein.`);
        } else {
          for (let pi = 0; pi < t.contours.length; pi++) {
            const poly = t.contours[pi];
            if (!Array.isArray(poly) || poly.length < 3) {
              errors.push(`Ziel "${t.id}" in "${scene.id}": contours[${pi}] braucht mindestens 3 Punkte.`);
              continue;
            }
            for (let ki = 0; ki < poly.length; ki++) {
              const pt = poly[ki];
              const ok = Array.isArray(pt) && pt.length === 2
                && typeof pt[0] === 'number' && Number.isFinite(pt[0]) && pt[0] >= 0 && pt[0] <= 1
                && typeof pt[1] === 'number' && Number.isFinite(pt[1]) && pt[1] >= 0 && pt[1] <= 1;
              if (!ok) {
                errors.push(`Ziel "${t.id}" in "${scene.id}": contours[${pi}][${ki}] muss [x, y] in [0, 1] sein.`);
                break;
              }
            }
          }
        }
      }
      if (t.characterId && !charIds.has(t.characterId)) {
        errors.push(`Ziel "${t.id}" in "${scene.id}" verweist auf unbekannte characterId "${t.characterId}".`);
      }
      if (is3dScene) {
        if (!t.nodeName || !String(t.nodeName).trim()) {
          errors.push(`3D-Ziel "${t.id}" in "${scene.id}" braucht ein "nodeName".`);
        }
        if (!t.zoneId || !validZoneIds.has(t.zoneId)) {
          errors.push(`3D-Ziel "${t.id}" in "${scene.id}" hat eine ungültige zoneId "${t.zoneId}".`);
        }
      }
      if (t.tier !== undefined && !['hero', 'gag', 'micro', 'boss-weakpoint', 'final-blow'].includes(t.tier)) {
        errors.push(`Ungültiges target.tier "${t.tier}" in Szene "${scene.id}" (erlaubt: "hero", "gag", "micro", "boss-weakpoint", "final-blow").`);
      }
      if (t.phase !== undefined && ![1, 2, 3].includes(Number(t.phase))) {
        errors.push(`Ungültiges target.phase "${t.phase}" in Szene "${scene.id}" (erlaubt: 1, 2, 3).`);
      }
      if (t.lootTrophy !== undefined) {
        if (!t.lootTrophy || typeof t.lootTrophy !== 'object' || !String(t.lootTrophy.id || '').trim() || !String(t.lootTrophy.name || '').trim()) {
          errors.push(`Ziel "${t.id}" in "${scene.id}": lootTrophy braucht nicht-leeres "id" und "name".`);
        }
      }
      if (t.avatar) {
        const targetAvatarPath = path.join(bookDir, t.avatar);
        if (!(await exists(targetAvatarPath))) {
          errors.push(`Welt-Avatar fehlt für Ziel "${t.id}" in "${scene.id}": ${t.avatar}`);
        } else {
          try {
            const meta = await sharp(targetAvatarPath).metadata();
            if (!meta.width || !meta.height) {
              errors.push(`Welt-Avatar nicht lesbar für Ziel "${t.id}" in "${scene.id}": ${t.avatar}`);
            } else {
              await warnIfLargeAvatarPng(t.avatar);
            }
          } catch (err) {
            errors.push(`Welt-Avatar nicht lesbar für Ziel "${t.id}" in "${scene.id}": ${err.message}`);
          }
        }
      }
    }

    // Bonus-Suchketten (requiresTargetId) prüfen: Ziel existiert, keine Selbstreferenz, kein Zyklus
    const targetById = new Map(scene.targets.filter((t) => t?.id).map((t) => [t.id, t]));
    for (const t of scene.targets) {
      if (!t?.id || t.requiresTargetId === undefined || t.requiresTargetId === '') continue;
      if (t.requiresTargetId === t.id) {
        errors.push(`Ziel "${t.id}" in "${scene.id}": requiresTargetId darf nicht auf sich selbst zeigen.`);
        continue;
      }
      if (!targetById.has(t.requiresTargetId)) {
        errors.push(`Ziel "${t.id}" in "${scene.id}": requiresTargetId "${t.requiresTargetId}" existiert nicht in dieser Szene.`);
        continue;
      }
      const seen = new Set([t.id]);
      let cur = t.requiresTargetId;
      while (cur) {
        if (seen.has(cur)) {
          errors.push(`Zyklische requiresTargetId-Kette bei Ziel "${t.id}" in "${scene.id}".`);
          break;
        }
        seen.add(cur);
        cur = targetById.get(cur)?.requiresTargetId || '';
      }
    }
  }

  console.log(`\n=== Validierung: ${bookId}${web ? ' (Web-Modus)' : ''} ===`);
  console.log(`Titel: ${config.meta?.title || '(fehlt)'}`);
  console.log(`Figuren: ${(config.characters || []).length} | Szenen: ${(config.scenes || []).length}\n`);

  for (const [label, file, dim, status] of summaryRows) {
    console.log(`  ${label.padEnd(36)} ${dim.padEnd(12)} ${status.padEnd(10)} ${file}`);
  }

  if (warnings.length > 0) {
    console.log(`\nWARNUNGEN (${warnings.length}):`);
    for (const w of warnings) console.log(`  - ${w}`);
  }

  if (errors.length > 0) {
    if (throwOnError) {
      const err = new Error(`Validierung fehlgeschlagen (${errors.length}): ${errors.join(' | ')}`);
      err.validationErrors = errors;
      err.validationWarnings = warnings;
      throw err;
    }
    console.error(`\nFEHLER (${errors.length}):`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log('\nERFOLG: Buchkonfiguration und Assets sind vollständig gültig.\n');
  return { ok: true, errors, warnings };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const args = parseArgs(process.argv.slice(2));
  validateBook(args.book, { web: args.web }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
