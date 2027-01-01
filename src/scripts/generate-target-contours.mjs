import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { discoverBooks } from './discover-books.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const DEFAULT_MODEL = 'gemini-4-hydrogen';

const SUBJECT_PROMPTS = {
  '08-goetter-pruegelei-weltenbaum': {
    'niemand': 'Only the single man standing in the center wearing a burgundy bathrobe with checkered cuffs, sunglasses, red eye war-stripe, fur shoulder strap, white socks/sandals, and holding a coffee mug. Exclude the penguin, trees, rocks, water, and man on the raft.',
    'thermos': 'Only the yellow thermos flask with an exclamation triangle sign, purple glitch crack, frosted brass collar, and icy-blue rune lid peeking behind the ice castle battlements. Exclude the stone wall and snow.',
    'lootbox': 'Only the golden treasure chest with question-mark lock, three glowing blue rune seals, and hanging 99,99 EUR price tag. Exclude the stone pillar, goblin, wooden crate, and gold coins.',
    'navibot': 'Only the floating bronze rune-compass orb robot with winking 404 visor, glowing rainbow crystal on top, and the small rainbow cloud directly under it. Exclude the lantern, stairs, and cliffs.',
    'krug-zerdepperer': 'Only the tiny elf-eared adventurer in green tunic and pointed cap swinging a sword (and the shards/broken pot directly at his feet). Exclude the potter dwarf, chicken, and rocks.',
    'spionage-rabe': 'Only the small glowing emerald-green crystal raven with the 404 camera-lens head perched on the dark basalt rock. Exclude the rocks, lava, and sword.',
    'axtlose-wut': 'Return 2 separate tight polygons: (1) the ash-grey bearded god yelling with his raised empty sparkling hand and talking belt head, and (2) the small boy with a bow standing right beside him pointing up-right. Exclude the cabin, snow, and fox.',
    'frostaxt-im-zuber': 'Only the group inside/attached to the foaming round golden wooden hot-tub: the foaming tub itself, the hungover red-haired thunder god, the glowing icy battle-axe sticking out, and the two giggling winged valkyries leaning over the rim. Exclude the pavilion beams and roof.',
    'goettervater-bettpanne': 'Only the startled one-eyed bearded god in the silk bed, the golden shield, and the two fluttering black ravens covering him (plus the bed headboard framing them). Exclude the outer wall, window, and side raven.',
    'riesen-statue-bauunfall': 'Return separate tight polygons ONLY for the 3 panicked construction dwarves on the scaffolding and the falling giant carved stone nose between them. Exclude the wooden scaffolding beams and the statue face.',
    'eisbruecken-troll-duell': 'Return 3 separate tight polygons: (1) the two charging Viking berserkers on the left (with axes/shields), (2) the giant blue ice troll wielding a stone club on the right, and (3) the severed grey stone troll head lying in the red puddle on the bridge. Exclude the bridge ropes, mountains, and waterfall.',
    'walhall-pruegelei': 'Return separate tight polygons for the brawling Viking warriors in the foreground, the flying roast chicken, and the flying axes/horns in the center brawl. Exclude the wooden arches, pillars, and walls.',
    'draugr-blut-schlacht': 'Return separate tight polygons for the glowing skeleton draugr warriors on the left/center and the two attacking Vikings with axe/flaming blades on the right. Exclude the stone wall, moss, and background cliffs.',
    'weltschlange-zahnweh': 'Return 2 separate tight polygons: (1) the colossal blue-white glacier sea serpent arch with its swollen red bandaged cheek rising out of the water, and (2) the tiny dentist dwarf standing in his wooden raft holding giant pliers. Exclude the lake water and distant trees.',
    'zwergen-schmiede-zoff': 'Return EXACTLY 2 separate tight polygons — DO NOT include the brown tree trunk or walls between them! Polygon 1 (left stone forge room): the blue-skinned bearded blacksmith dwarf, the anvil, and the glowing axe he is hammering. Polygon 2 (right white marble room): the white-bearded germaphobe dwarf in white coat wiping his hammer with a cloth (and the tall stack of white wipes directly beside him).',
    'feuer-arena-bosskampf': 'Return 2 separate tight polygons: (1) the huge blazing magma fire colossus swinging its flaming greatsword, and (2) the dodging warrior swinging glowing chained twin blades on the right. Exclude the sand floor, lava trenches, and arena walls.'
  }
};

function round4(v) {
  return Math.round(Math.max(0, Math.min(1, v)) * 10000) / 10000;
}

async function loadEnvKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  try {
    const envRaw = await fs.readFile(path.join(PROJECT_ROOT, '.env'), 'utf8');
    for (const line of envRaw.split(/\r?\n/)) {
      const m = line.match(/^\s*GEMINI_API_KEY\s*=\s*(.+?)\s*$/);
      if (m) return m[1].replace(/^['"]|['"]$/g, '');
    }
  } catch {
    // ignore missing .env
  }
  return '';
}

function parseArgs(argv) {
  const args = { book: '', scene: '', targets: [], model: DEFAULT_MODEL, thinking: 'low', timeoutMs: 60000, dryRun: false, maxCrop: 768 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--book' && argv[i + 1]) args.book = argv[++i];
    else if (a === '--scene' && argv[i + 1]) args.scene = argv[++i];
    else if (a === '--targets' && argv[i + 1]) args.targets = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--model' && argv[i + 1]) args.model = argv[++i];
    else if (a === '--thinking' && argv[i + 1]) args.thinking = argv[++i];
    else if (a === '--timeout-ms' && argv[i + 1]) args.timeoutMs = Number(argv[++i]) || 60000;
    else if (a === '--max-crop' && argv[i + 1]) args.maxCrop = Number(argv[++i]) || 768;
    else if (a === '--dry-run') args.dryRun = true;
  }
  return args;
}

function extractResponseText(data) {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) return data.output_text;
  if (Array.isArray(data?.outputs)) {
    const texts = data.outputs.filter((o) => o?.type === 'text' && typeof o.text === 'string').map((o) => o.text);
    if (texts.length) return texts.join('\n');
  }
  if (Array.isArray(data?.steps)) {
    const texts = data.steps
      .filter((s) => s.type === 'model_output')
      .flatMap((s) => s.content || [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text);
    if (texts.length) return texts.join('\n');
  }
  return '';
}

function polygonArea(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i][0] * pts[j][1] - pts[j][0] * pts[i][1];
  }
  return Math.abs(area) * 0.5;
}

function perpendicularDistance(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function rdpSimplify(pts, epsilon) {
  if (pts.length <= 3) return pts;
  let dmax = 0;
  let idx = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpendicularDistance(pts[i], pts[0], pts[end]);
    if (d > dmax) {
      dmax = d;
      idx = i;
    }
  }
  if (dmax > epsilon) {
    const left = rdpSimplify(pts.slice(0, idx + 1), epsilon);
    const right = rdpSimplify(pts.slice(idx), epsilon);
    return left.slice(0, -1).concat(right);
  }
  return [pts[0], pts[end]];
}

function simplifyClosedPolygon(pts, epsilon) {
  if (pts.length <= 6) return pts;
  const closed = pts.concat([pts[0]]);
  const simp = rdpSimplify(closed, epsilon);
  if (simp.length > 1) simp.pop();
  return simp.length >= 3 ? simp : pts;
}

/**
 * Pure Node + sharp fallback: traces external contours from a white-on-black binary mask PNG
 * using connected-component labeling + Moore-Neighbor boundary tracing + RDP simplification.
 */
export async function extractContoursFromBinaryMask(maskPath, cropRect, W, H, { threshold = 128, closeRadius = 0, minAreaPx = 120, epsilon = 2.0, maxPoints = 96 } = {}) {
  const { data, info } = await sharp(maskPath).grayscale().raw().toBuffer({ resolveWithObject: true });
  const mw = info.width;
  const mh = info.height;
  let bin = new Uint8Array(mw * mh);
  for (let i = 0; i < mw * mh; i++) {
    bin[i] = data[i] >= threshold ? 1 : 0;
  }

  // Optional morphological closing (dilate -> erode) to heal 1-2px hairline seams
  if (closeRadius > 0) {
    const r = Math.min(4, Math.floor(closeRadius));
    const dilated = new Uint8Array(mw * mh);
    for (let y = 0; y < mh; y++) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(mh - 1, y + r);
      for (let x = 0; x < mw; x++) {
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(mw - 1, x + r);
        let on = 0;
        for (let yy = y0; yy <= y1 && !on; yy++) {
          const row = yy * mw;
          for (let xx = x0; xx <= x1; xx++) {
            if (bin[row + xx]) { on = 1; break; }
          }
        }
        dilated[y * mw + x] = on;
      }
    }
    const eroded = new Uint8Array(mw * mh);
    for (let y = 0; y < mh; y++) {
      const y0 = Math.max(0, y - r);
      const y1 = Math.min(mh - 1, y + r);
      for (let x = 0; x < mw; x++) {
        const x0 = Math.max(0, x - r);
        const x1 = Math.min(mw - 1, x + r);
        let allOn = 1;
        for (let yy = y0; yy <= y1 && allOn; yy++) {
          const row = yy * mw;
          for (let xx = x0; xx <= x1; xx++) {
            if (!dilated[row + xx]) { allOn = 0; break; }
          }
        }
        eroded[y * mw + x] = allOn;
      }
    }
    bin = eroded;
  }

  // Connected components via BFS (4-connectivity)
  const labels = new Int32Array(mw * mh);
  const compAreas = [0];
  let nextLabel = 1;
  const qx = [];
  const qy = [];
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const idx = y * mw + x;
      if (!bin[idx] || labels[idx]) continue;
      const lbl = nextLabel++;
      let area = 0;
      labels[idx] = lbl;
      qx.length = 0;
      qy.length = 0;
      qx.push(x);
      qy.push(y);
      let head = 0;
      while (head < qx.length) {
        const cx = qx[head];
        const cy = qy[head];
        head++;
        area++;
        const nbrs = [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]];
        for (const [nx, ny] of nbrs) {
          if (nx < 0 || ny < 0 || nx >= mw || ny >= mh) continue;
          const nIdx = ny * mw + nx;
          if (bin[nIdx] && !labels[nIdx]) {
            labels[nIdx] = lbl;
            qx.push(nx);
            qy.push(ny);
          }
        }
      }
      compAreas.push(area);
    }
  }

  // 8-neighborhood clockwise starting from West
  const dirs = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]];
  const contours = [];

  for (let lbl = 1; lbl < nextLabel; lbl++) {
    if (compAreas[lbl] < minAreaPx) continue;
    // Find top-most left-most pixel of this component
    let sx = -1;
    let sy = -1;
    outer: for (let y = 0; y < mh; y++) {
      for (let x = 0; x < mw; x++) {
        if (labels[y * mw + x] === lbl) {
          sx = x;
          sy = y;
          break outer;
        }
      }
    }
    if (sx < 0) continue;

    // Moore-Neighbor tracing
    const boundary = [[sx, sy]];
    let cx = sx;
    let cy = sy;
    let backDir = 0; // came from West (outside)
    const maxSteps = mw * mh * 2;
    for (let step = 0; step < maxSteps; step++) {
      let found = false;
      for (let k = 0; k < 8; k++) {
        const d = (backDir + 1 + k) % 8;
        const nx = cx + dirs[d][0];
        const ny = cy + dirs[d][1];
        if (nx >= 0 && ny >= 0 && nx < mw && ny < mh && labels[ny * mw + nx] === lbl) {
          if (nx === sx && ny === sy && boundary.length > 2) {
            found = true;
            cx = nx;
            cy = ny;
            break;
          }
          boundary.push([nx, ny]);
          backDir = (d + 4) % 8;
          cx = nx;
          cy = ny;
          found = true;
          break;
        }
      }
      if (!found || (cx === sx && cy === sy)) break;
    }

    if (boundary.length < 6) continue;
    let eps = epsilon;
    let simp = simplifyClosedPolygon(boundary, eps);
    while (simp.length > maxPoints && eps < 12) {
      eps *= 1.35;
      simp = simplifyClosedPolygon(boundary, eps);
    }
    if (simp.length < 3) continue;

    const norm = simp.map(([px, py]) => [
      round4((cropRect.left + (px / mw) * cropRect.width) / W),
      round4((cropRect.top + (py / mh) * cropRect.height) / H)
    ]);
    contours.push(norm);
  }

  return contours;
}

export function computeSegmentationCropRect(target, W, H, maxCrop = 768) {
  const rxPx = (target.rx ?? target.radius) * H;
  const ryPx = (target.ry ?? target.radius) * H;
  const cropW = Math.min(W, Math.max(256, Math.round(rxPx * 3.0)));
  const cropH = Math.min(H, Math.max(256, Math.round(ryPx * 3.0)));
  const left = Math.max(0, Math.min(W - cropW, Math.round(target.x * W - cropW / 2)));
  const top = Math.max(0, Math.min(H - cropH, Math.round(target.y * H - cropH / 2)));
  const scale = Math.min(1, maxCrop / Math.max(cropW, cropH));
  return { left, top, width: cropW, height: cropH, outW: Math.round(cropW * scale), outH: Math.round(cropH * scale) };
}

async function callGeminiSegmentation(apiKey, model, pngBuf, subjectDesc, label, { thinking = 'low', timeoutMs = 60000 } = {}) {
  const prompt = [
    `Segment the EXACT target silhouette(s) in this illustrated 3D-CGI hidden-object scene.`,
    `Target label: "${label}".`,
    `What to include and exclude: ${subjectDesc}`,
    `Return JSON matching the schema with key "boxes".`,
    `For each separate character/object part, provide "box_2d" as [ymin, xmin, ymax, xmax] normalized 0-1000, a short "label", and "mask" as a CLOSED ordered polygon of [x, y] coordinate pairs (normalized 0-1000, x=horizontal, y=vertical).`,
    `CRITICAL PRECISION RULES:`,
    `- Trace tightly along the REAL outer silhouette contour (heads, hats, arms, legs, weapons, ears, shields, chest edges, tails).`,
    `- Use 35 to 75 vertices per polygon so curves follow the real body/object cleanly.`,
    `- Strictly EXCLUDE background ground, floor tiles, water, snow, walls, wooden pillars, tree trunks, and unrelated bystanders.`,
    `- When multiple separate actors belong to this gag (e.g. left dwarf and right dwarf separated by a tree trunk), output SEPARATE polygons in "boxes" — never bridge across the background gap!`
  ].join('\n');

  const schema = {
    type: 'object',
    properties: {
      boxes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            box_2d: { type: 'array', items: { type: 'integer' } },
            mask: {
              type: 'array',
              items: { type: 'array', items: { type: 'integer' } }
            },
            label: { type: 'string' }
          },
          required: ['box_2d', 'mask', 'label']
        }
      }
    },
    required: ['boxes']
  };

  const payload = {
    model,
    store: false,
    input: [
      { type: 'text', text: prompt },
      { type: 'image', data: pngBuf.toString('base64'), mime_type: 'image/png' }
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema
    },
    generation_config: {
      thinking_level: thinking
    }
  };

  const t0 = Date.now();
  const res = await fetch(GEMINI_INTERACTIONS_URL, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'Content-Type': 'application/json',
      'Api-Revision': '2026-05-20'
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs)
  });

  const bodyText = await res.text();
  const ms = Date.now() - t0;
  console.log(`  -> HTTP ${res.status} in ${(ms / 1000).toFixed(1)}s (${bodyText.length} bytes)`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} (${model}) for ${label}: ${bodyText.slice(0, 500)}`);
  }
  const data = JSON.parse(bodyText);
  const outText = extractResponseText(data);
  if (!outText) {
    throw new Error(`Empty output text for ${label}: ${bodyText.slice(0, 400)}`);
  }
  const cleaned = outText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  return JSON.parse(cleaned);
}

async function runCli() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.book || !args.scene) {
    throw new Error('Usage: node src/scripts/generate-target-contours.mjs --book <id> --scene <id> [--targets a,b] [--model gemini-4-hydrogen] [--dry-run]');
  }
  const apiKey = args.dryRun ? '' : await loadEnvKey();
  if (!args.dryRun && !apiKey) {
    throw new Error('GEMINI_API_KEY fehlt (in .env oder Umgebung).');
  }

  const discovered = await discoverBooks(PROJECT_ROOT);
  const book = discovered.find((b) => b.id === args.book);
  if (!book) throw new Error(`Buch nicht gefunden: ${args.book}`);
  const cfgPath = path.join(book.dir, 'book.config.json');
  const cfg = JSON.parse(await fs.readFile(cfgPath, 'utf8'));
  const scene = cfg.scenes.find((s) => s.id === args.scene);
  if (!scene) throw new Error(`Szene nicht gefunden: ${args.scene}`);

  const sceneImgPath = path.join(book.dir, scene.image);
  const meta = await sharp(sceneImgPath).metadata();
  const W = meta.width;
  const H = meta.height;

  const outDir = path.join(PROJECT_ROOT, 'scratch', 'contours', args.scene);
  await fs.mkdir(outDir, { recursive: true });

  const targetFilter = args.targets.length ? new Set(args.targets) : null;
  const scenePrompts = SUBJECT_PROMPTS[args.scene] || {};
  const list = scene.targets.filter((t) => !targetFilter || targetFilter.has(t.id));

  let updated = 0;
  for (const t of list) {
    const crop = computeSegmentationCropRect(t, W, H, args.maxCrop);
    const cropBuf = await sharp(sceneImgPath)
      .extract({ left: crop.left, top: crop.top, width: crop.width, height: crop.height })
      .resize(crop.outW, crop.outH)
      .png()
      .toBuffer();
    const cropFile = path.join(outDir, `${t.id}-crop.png`);
    await fs.writeFile(cropFile, cropBuf);

    if (args.dryRun) {
      console.log(`[DRY] ${t.id} crop=${crop.left},${crop.top} ${crop.width}x${crop.height} -> ${crop.outW}x${crop.outH}`);
      continue;
    }

    const desc = scenePrompts[t.id] || `Only the target described as: ${t.label}. Hint: ${t.hint}. Exclude surrounding ground, walls, and unrelated characters.`;
    console.log(`Segmentiere ${t.id} (${crop.outW}x${crop.outH}) mit ${args.model} (thinking=${args.thinking})...`);
    const parsed = await callGeminiSegmentation(apiKey, args.model, cropBuf, desc, t.label || t.id, { thinking: args.thinking, timeoutMs: args.timeoutMs });
    await fs.writeFile(path.join(outDir, `${t.id}-raw.json`), `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');

    const polys = [];
    for (const box of parsed.boxes || []) {
      const pts = Array.isArray(box?.mask) ? box.mask : [];
      if (pts.length < 3) continue;
      const mapped = pts
        .filter((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .map(([nx, ny]) => [
          round4((crop.left + (Math.max(0, Math.min(1000, nx)) / 1000) * crop.width) / W),
          round4((crop.top + (Math.max(0, Math.min(1000, ny)) / 1000) * crop.height) / H)
        ]);
      if (mapped.length < 3) continue;
      // Drop degenerate micro-slivers
      const areaPx = polygonArea(mapped.map(([x, y]) => [x * W, y * H]));
      if (areaPx < 250) continue;
      polys.push(mapped);
    }

    if (!polys.length) {
      console.warn(`  [WARN] Keine gültigen Polygone für ${t.id}!`);
      continue;
    }
    t.contours = polys;
    updated++;
    console.log(`  OK ${t.id}: ${polys.length} Polygon(e), Punkte=${polys.map((p) => p.length).join('+')}`);
  }

  if (!args.dryRun && updated > 0) {
    await fs.writeFile(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
    console.log(`Gespeichert: ${updated} Ziel(e) in ${cfgPath}`);
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  runCli().catch((err) => {
    console.error('Kontur-Generierung fehlgeschlagen:', err);
    process.exit(1);
  });
}
