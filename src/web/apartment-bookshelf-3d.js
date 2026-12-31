import * as THREE from 'three';
import { escapeHtml as esc, sanitizeHexColor } from './utils/html.js';
import {
  buildShelfTierSlots,
  getSeasonSpineMural,
  computeSpineMuralSlices
} from './bookshelf-ui.js';

const DEFAULT_TIER_ANCHORS = [
  new THREE.Vector3(-0.74, 1.502, -4.97),
  new THREE.Vector3(-0.74, 0.882, -4.97),
  new THREE.Vector3(-0.74, 0.262, -4.97)
];

const PLANK_EDGE_Y = [1.480, 0.860, 0.240];
const PLANK_FRONT_Z = -4.792;
const SPINE_FRONT_Z = -4.82;
const BOOK_HEIGHT = 0.39;
const BOOK_DEPTH = 0.255;
const BOOK_GAP = 0.006;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBookSpineCanvas(ctx, w, h, book, { isLocked, isDone, isStarter, isFresh, isUpdated, prog, muralImg, slice }) {
  const primary = sanitizeHexColor(book.primaryColor, '#7f1d1d');
  const accent = sanitizeHexColor(book.accentColor, '#d5ab59');
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, w, h);

  if (muralImg && slice && muralImg.naturalWidth > 0) {
    const iw = muralImg.naturalWidth;
    const ih = muralImg.naturalHeight;
    const sw = iw / slice.totalSlots;
    const sx = slice.slotIndex * sw;
    ctx.save();
    ctx.drawImage(muralImg, sx, 0, sw, ih, 0, 0, w, h);
    if (isLocked) {
      ctx.fillStyle = 'rgba(18, 13, 9, 0.66)';
      ctx.fillRect(0, 0, w, h);
    } else if (!isDone) {
      ctx.fillStyle = 'rgba(20, 14, 9, 0.28)';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }

  // Spine vertical sheen + cloth edge borders
  const sheen = ctx.createLinearGradient(0, 0, w, 0);
  sheen.addColorStop(0, 'rgba(0,0,0,0.42)');
  sheen.addColorStop(0.18, 'rgba(255,248,230,0.16)');
  sheen.addColorStop(0.5, 'rgba(255,248,230,0.04)');
  sheen.addColorStop(0.84, 'rgba(0,0,0,0.16)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.48)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Brass foil horizontal bands
  ctx.fillStyle = isLocked ? 'rgba(180,152,102,0.45)' : accent;
  ctx.fillRect(0, 52, w, 5);
  ctx.fillRect(0, h - 78, w, 5);

  // Ribbon badge at top
  const ribbonText = isFresh ? 'FREI' : isStarter ? 'START' : isUpdated ? 'NEU' : '';
  if (ribbonText) {
    ctx.fillStyle = isFresh ? '#2d6a4f' : isStarter ? '#d5ab59' : '#b45309';
    roundRect(ctx, 18, 12, w - 36, 28, 14);
    ctx.fill();
    ctx.fillStyle = isStarter ? '#23160a' : '#fff8eb';
    ctx.font = '800 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ribbonText, w / 2, 27);
  } else {
    const tag = String(book.spineTag || (book.isTutorial ? 'TUTORIAL' : book.devOnly ? 'DEV' : '')).slice(0, 12);
    if (tag) {
      ctx.fillStyle = 'rgba(20,14,10,0.64)';
      roundRect(ctx, 16, 14, w - 32, 26, 6);
      ctx.fill();
      ctx.fillStyle = isLocked ? 'rgba(240,224,190,0.62)' : '#f5e1b0';
      ctx.font = '800 15px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, w / 2, 28);
    }
  }

  // Vertical title plate
  const title = String(book.spineTitle || book.title || book.id);
  ctx.save();
  ctx.translate(w / 2, h * 0.48);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = isLocked ? 'rgba(22,16,12,0.58)' : 'rgba(20,14,10,0.46)';
  roundRect(ctx, -118, -30, 236, 60, 8);
  ctx.fill();
  ctx.fillStyle = isLocked ? 'rgba(242,232,214,0.66)' : '#fff9ee';
  ctx.font = '700 22px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const shortTitle = title.length > 22 ? `${title.slice(0, 21)}…` : title;
  ctx.fillText(shortTitle, 0, 1);
  ctx.restore();

  // Footer status area
  if (isLocked) {
    ctx.fillStyle = 'rgba(20,14,10,0.72)';
    roundRect(ctx, 32, h - 62, w - 64, 44, 10);
    ctx.fill();
    ctx.fillStyle = '#d5ab59';
    ctx.font = '800 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🔒', w / 2, h - 39);
  } else if (isDone) {
    ctx.fillStyle = '#2e6b4a';
    ctx.beginPath();
    ctx.arc(w / 2, h - 40, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ecd08e';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#fffaf0';
    ctx.font = '900 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('✓', w / 2, h - 39);
  } else {
    const pct = Math.max(0, Math.min(1, (prog?.pct || 0) / 100));
    ctx.fillStyle = 'rgba(18,12,8,0.68)';
    roundRect(ctx, 20, h - 62, w - 40, 16, 8);
    ctx.fill();
    ctx.fillStyle = accent;
    roundRect(ctx, 22, h - 60, Math.max(6, (w - 44) * pct), 12, 6);
    ctx.fill();
    ctx.fillStyle = '#fdf4e3';
    ctx.font = '700 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${prog?.found || 0}/${prog?.total || 0}`, w / 2, h - 28);
  }

  // Subtle gold frame around completed spines
  if (isDone) {
    ctx.strokeStyle = '#f1d38a';
    ctx.lineWidth = 5;
    ctx.strokeRect(2.5, 2.5, w - 5, h - 5);
  }
}

function makeBrassPlaqueMesh(title, metaText, width = 0.62) {
  const cw = 512;
  const ch = 48;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, ch);
  grad.addColorStop(0, '#edd08c');
  grad.addColorStop(0.5, '#d5ab59');
  grad.addColorStop(1, '#a97b2c');
  ctx.fillStyle = grad;
  roundRect(ctx, 1, 1, cw - 2, ch - 2, 10);
  ctx.fill();
  ctx.strokeStyle = '#4e3513';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Rivets
  ctx.fillStyle = '#5c3f18';
  ctx.beginPath();
  ctx.arc(16, ch / 2, 4, 0, Math.PI * 2);
  ctx.arc(cw - 16, ch / 2, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#24170c';
  ctx.font = '800 19px Georgia, serif';
  ctx.textAlign = metaText ? 'left' : 'center';
  ctx.textBaseline = 'middle';
  const cleanTitle = title.length > 32 ? `${title.slice(0, 31)}…` : title;
  ctx.fillText(cleanTitle, metaText ? 34 : cw / 2, ch / 2 + 1);
  if (metaText) {
    ctx.font = '800 17px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(metaText, cw - 34, ch / 2 + 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    metalness: 0.55,
    roughness: 0.32
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, 0.042), mat);
  mesh.name = 'Shelf3D_Plaque';
  return mesh;
}

function makeBookLock3D() {
  const g = new THREE.Group();
  g.name = 'Book3D_Lock';
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9ad57, metalness: 0.78, roughness: 0.28 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1510, metalness: 0.2, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.044, 0.018), brass);
  body.position.set(0, -0.014, 0.010);
  g.add(body);
  const keyhole = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 10), dark);
  keyhole.rotation.x = Math.PI / 2;
  keyhole.position.set(0, -0.014, 0.020);
  g.add(keyhole);

  const shacklePivot = new THREE.Group();
  shacklePivot.position.set(-0.016, 0.008, 0.010);
  const shackle = new THREE.Mesh(
    new THREE.TorusGeometry(0.016, 0.0042, 8, 16, Math.PI),
    brass
  );
  shackle.position.set(0.016, 0.0, 0.0);
  shacklePivot.add(shackle);
  g.add(shacklePivot);
  g.userData.shacklePivot = shacklePivot;
  return g;
}

function makeBookendAndProps(season, { isEmpty = false, slotIdx = 1 } = {}) {
  const g = new THREE.Group();
  g.name = `Shelf3D_Props_${isEmpty ? `empty_${slotIdx}` : season}`;
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x1f1d1a, metalness: 0.65, roughness: 0.42 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd5ab59, metalness: 0.78, roughness: 0.30 });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xf6efe1, roughness: 0.36 });

  if (!isEmpty) {
    // Flush matte-black L-steel bookend
    const vert = new THREE.Mesh(new THREE.BoxGeometry(0.010, 0.22, 0.16), steelMat);
    vert.position.set(0.005, 0.11, -0.08);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.008, 0.16), steelMat);
    foot.position.set(0.048, 0.004, -0.08);
    g.add(vert, foot);
  }

  if (isEmpty) {
    if (slotIdx === 1) {
      const colors = [0x8b6236, 0x4b6350, 0xd8cbb4];
      colors.forEach((col, i) => {
        const bh = 0.20 + (i === 2 ? 0.05 : i === 0 ? 0.02 : 0);
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(0.036, bh, 0.16),
          new THREE.MeshStandardMaterial({ color: col, roughness: 0.68 })
        );
        m.position.set(0.03 + i * 0.040, bh / 2, -0.09);
        g.add(m);
      });
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.030, 0.072, 18), creamMat);
      mug.position.set(0.22, 0.036, -0.08);
      g.add(mug);
    } else {
      const stackSpecs = [[0xded2bc, 0.18, 0.032], [0x526a58, 0.15, 0.028], [0xc79e54, 0.12, 0.024]];
      let y = 0;
      stackSpecs.forEach(([col, w, h]) => {
        const b = new THREE.Mesh(
          new THREE.BoxGeometry(w, h, 0.14),
          new THREE.MeshStandardMaterial({ color: col, roughness: 0.65 })
        );
        b.position.set(0.11, y + h / 2, -0.09);
        g.add(b);
        y += h;
      });
      const vase = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.036, 0.11, 18), creamMat);
      vase.position.set(0.28, 0.055, -0.09);
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x4f7354, roughness: 0.62 });
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.10, 6), leafMat);
      stem.position.set(0.28, 0.14, -0.09);
      stem.rotation.z = 0.16;
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), leafMat);
      leaf.scale.set(0.6, 1.4, 0.25);
      leaf.position.set(0.265, 0.19, -0.09);
      g.add(vase, stem, leaf);
    }
    return g;
  }

  const s = Number(season) || 1;
  if (s === 2) {
    // Golden ?-cube + compact retro gamepad silhouette
    const qMat = new THREE.MeshStandardMaterial({ color: 0xdca73c, metalness: 0.42, roughness: 0.34 });
    const qBox = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.115, 0.115), qMat);
    qBox.position.set(0.09, 0.058, -0.09);
    g.add(qBox);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.044, 0.055), steelMat);
    pad.position.set(0.22, 0.022, -0.08);
    g.add(pad);
    const btnR = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.01, 8), new THREE.MeshStandardMaterial({ color: 0xc25144, roughness: 0.35 }));
    btnR.position.set(0.245, 0.046, -0.075);
    g.add(btnR);
  } else if (s >= 99) {
    const wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.11, 0.11, 0.11)),
      new THREE.LineBasicMaterial({ color: 0x7dd3fc })
    );
    wire.position.set(0.10, 0.075, -0.09);
    wire.rotation.set(0.45, 0.62, 0.0);
    g.add(wire);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.022), brassMat);
    core.position.copy(wire.position);
    g.add(core);
  } else {
    // Season 1: Yellow thermos flask + coffee cup + brass magnifier
    const thermosMat = new THREE.MeshStandardMaterial({ color: 0xe3b63a, metalness: 0.25, roughness: 0.30 });
    const thermos = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.19, 20), thermosMat);
    thermos.position.set(0.068, 0.095, -0.09);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.037, 0.032, 18), steelMat);
    cap.position.set(0.068, 0.205, -0.09);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.026, 0.066, 18), creamMat);
    cup.position.set(0.155, 0.033, -0.08);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.006, 8, 20), brassMat);
    rim.position.set(0.24, 0.086, -0.09);
    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.031, 0.031, 0.004, 18),
      new THREE.MeshStandardMaterial({ color: 0xdbeafe, transparent: true, opacity: 0.35, roughness: 0.06 })
    );
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0.24, 0.086, -0.09);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.008, 0.066, 8), new THREE.MeshStandardMaterial({ color: 0x5c381c, roughness: 0.55 }));
    handle.position.set(0.264, 0.036, -0.09);
    handle.rotation.z = 0.42;
    g.add(thermos, cap, cup, rim, lens, handle);
  }
  return g;
}

export function createBookshelf3D({
  scene,
  getAnchorPos,
  cardEl = null,
  onOpenBook = () => {},
  onLockedTap = () => {}
} = {}) {
  const root = new THREE.Group();
  root.name = 'Hub3D_DynamicBookshelf';
  scene.add(root);

  const bookEntries = new Map(); // bookId -> entry
  const pickMeshes = [];
  const muralCache = new Map(); // url -> HTMLImageElement | 'loading'
  let latestSnapshot = null;
  let selectedBookId = '';
  let hoveredBookId = '';
  let disposed = false;

  function loadMural(url) {
    if (!url || muralCache.has(url)) return muralCache.get(url) instanceof Image ? muralCache.get(url) : null;
    muralCache.set(url, 'loading');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (disposed) return;
      muralCache.set(url, img);
      if (latestSnapshot) rebuild(latestSnapshot);
    };
    img.onerror = () => {
      muralCache.delete(url);
    };
    img.src = url;
    return null;
  }

  function clearGroup(group) {
    const seenGeo = new Set();
    const seenMat = new Set();
    const seenTex = new Set();
    group.traverse((obj) => {
      if (obj.geometry && !seenGeo.has(obj.geometry)) {
        seenGeo.add(obj.geometry);
        obj.geometry.dispose?.();
      }
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of mats) {
        if (seenMat.has(m)) continue;
        seenMat.add(m);
        for (const k of ['map', 'emissiveMap']) {
          if (m[k] && !seenTex.has(m[k])) {
            seenTex.add(m[k]);
            m[k].dispose?.();
          }
        }
        m.dispose?.();
      }
    });
    group.clear();
  }

  function computeBookProgressFromSnapshot(book, snap) {
    if (snap?.getBookProgress) return snap.getBookProgress(book);
    const progMap = snap?.progressByBook?.[book.id] || {};
    const scenes = Array.isArray(book.scenes) ? book.scenes : [];
    const total = Number(book.totalTargets) || 0;
    let found = 0;
    for (const sc of scenes) {
      if (Array.isArray(progMap[sc.id])) found += progMap[sc.id].length;
    }
    const capped = total > 0 ? Math.min(total, found) : found;
    const pct = total > 0 ? Math.round((capped / total) * 100) : 0;
    return { found: capped, total, pct, isComplete: total > 0 && capped >= total };
  }

  function renderBookCard(entry) {
    if (!cardEl) return;
    if (!entry) {
      cardEl.classList.add('hidden');
      cardEl.innerHTML = '';
      return;
    }
    const { book, prog } = entry;
    const tag = book.spineTag || (book.isTutorial ? 'TUTORIAL' : book.devOnly ? 'DEV' : `Staffel ${book.season || 1}`);
    cardEl.innerHTML = `
      <div class="hub3d-book-card-head">
        <div>
          <span class="hub3d-book-card-tag">${esc(tag)}</span>
          <strong class="hub3d-book-card-title">${esc(book.title || book.id)}</strong>
          ${book.subtitle ? `<p class="hub3d-book-card-sub">${esc(book.subtitle)}</p>` : ''}
        </div>
        <button type="button" class="hub3d-card-close" data-book-card-close="1" aria-label="Auswahl schließen">✕</button>
      </div>
      <div class="hub3d-book-card-prog">
        <div class="hub3d-book-card-track"><span style="width:${Math.max(0, Math.min(100, prog.pct || 0))}%"></span></div>
        <span>${prog.isComplete ? '✓ 100 % abgeschlossen' : `${prog.found}/${prog.total} Ziele (${prog.pct}%)`}</span>
      </div>
      <div class="hub3d-book-card-actions">
        <button type="button" class="btn-primary btn-sm" data-book-card-open="1">📖 Aufschlagen</button>
      </div>
    `;
    cardEl.classList.remove('hidden');
    cardEl.querySelector('[data-book-card-close]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      clearSelection();
    });
    cardEl.querySelector('[data-book-card-open]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetBook = book;
      clearSelection();
      onOpenBook(targetBook);
    });
  }

  function clearSelection() {
    selectedBookId = '';
    hoveredBookId = '';
    renderBookCard(null);
  }

  function rebuild(snapshot) {
    latestSnapshot = snapshot || {};
    clearGroup(root);
    bookEntries.clear();
    pickMeshes.length = 0;

    const books = Array.isArray(snapshot?.books) ? snapshot.books : [];
    const unlockMap = snapshot?.unlockMap || {};
    const tiers = buildShelfTierSlots(books, { minTiers: 3 });

    tiers.forEach((tier, tierIdx) => {
      if (tierIdx > 2) return;
      const anchor = getAnchorPos?.(`Anchor_Shelf_Tier${tierIdx}`) || DEFAULT_TIER_ANCHORS[tierIdx];
      const baseX = anchor.x;
      const baseY = anchor.y;
      const plankY = PLANK_EDGE_Y[tierIdx] ?? (baseY - 0.022);

      if (tier.isEmpty) {
        const props = makeBookendAndProps(0, { isEmpty: true, slotIdx: tierIdx });
        props.position.set(baseX + 0.14, baseY, SPINE_FRONT_Z - 0.02);
        root.add(props);
        if (tierIdx === 1) {
          const plaque = makeBrassPlaqueMesh(tier.title, '', 0.44);
          plaque.position.set(0.0, plankY, PLANK_FRONT_Z);
          root.add(plaque);
        }
        return;
      }

      const muralSpec = getSeasonSpineMural(tier.season);
      const muralImg = muralSpec ? loadMural(muralSpec.image) : null;
      const slices = muralSpec ? computeSpineMuralSlices(tier.books, { totalSlots: muralSpec.totalSlots }) : null;
      const count = tier.books.length;
      const bookW = Math.min(0.170, (1.12 - Math.max(0, count - 1) * BOOK_GAP) / Math.max(1, count));
      let curX = baseX + 0.04;
      let doneCount = 0;
      let unlockedCount = 0;

      const coverEdgeMatBase = (hex) => new THREE.MeshStandardMaterial({
        color: new THREE.Color(sanitizeHexColor(hex, '#7f1d1d')),
        roughness: 0.62,
        metalness: 0.06
      });
      const pagesMat = new THREE.MeshStandardMaterial({ color: 0xf3ead8, roughness: 0.85 });

      tier.books.forEach((b, idxInTier) => {
        const unlockInfo = unlockMap[b.id] || { unlocked: true };
        const isLocked = unlockInfo.unlocked === false;
        const prog = computeBookProgressFromSnapshot(b, snapshot);
        const isDone = !isLocked && Boolean(prog.isComplete);
        if (!isLocked) unlockedCount += 1;
        if (isDone) doneCount += 1;
        const isFresh = !isLocked && Boolean(snapshot?.freshUnlockBookId && b.id === snapshot.freshUnlockBookId);
        const isStarter = !isLocked && !isFresh && Boolean(snapshot?.starterBookId && b.id === snapshot.starterBookId && prog.found === 0);
        const isUpdated = !isLocked && Boolean(
          (snapshot?.whatsNewItems || []).some((w) => w.bookId === b.id) ||
          (b.id === snapshot?.activeBookId && Object.keys(snapshot?.badgesByScene || {}).length > 0)
        );

        const canvas = document.createElement('canvas');
        canvas.width = 192;
        canvas.height = 440;
        const ctx = canvas.getContext('2d');
        drawBookSpineCanvas(ctx, 192, 440, b, {
          isLocked,
          isDone,
          isStarter,
          isFresh,
          isUpdated,
          prog,
          muralImg,
          slice: slices ? slices[idxInTier] : null
        });
        const spineTex = new THREE.CanvasTexture(canvas);
        spineTex.colorSpace = THREE.SRGBColorSpace;
        spineTex.minFilter = THREE.LinearMipmapLinearFilter;

        const spineMat = new THREE.MeshStandardMaterial({
          map: spineTex,
          roughness: isLocked ? 0.82 : isDone ? 0.36 : 0.54,
          metalness: isDone ? 0.14 : 0.04,
          emissive: new THREE.Color(isFresh ? 0x2d6a4f : isDone ? 0x6b4b12 : 0x000000),
          emissiveIntensity: isFresh ? 0.35 : isDone ? 0.22 : 0.0
        });
        const coverMat = coverEdgeMatBase(b.primaryColor);

        const group = new THREE.Group();
        group.name = `Book3D_${b.id}`;
        const restZ = SPINE_FRONT_Z - BOOK_DEPTH * 0.5;
        group.position.set(curX + bookW * 0.5, baseY + BOOK_HEIGHT * 0.5, restZ);

        // Hardcover spine shell (+Z faces living room!)
        const mats = [coverMat, coverMat, coverMat, pagesMat, spineMat, pagesMat];
        const body = new THREE.Mesh(new THREE.BoxGeometry(bookW, BOOK_HEIGHT, BOOK_DEPTH), mats);
        body.userData.hub3dBookId = b.id;
        group.add(body);
        pickMeshes.push(body);

        // Recessed cream page block hint along top edge
        const pageTop = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.02, bookW - 0.016), 0.008, BOOK_DEPTH - 0.016), pagesMat);
        pageTop.position.set(0, BOOK_HEIGHT * 0.5 - 0.003, -0.004);
        group.add(pageTop);

        let lockGroup = null;
        if (isLocked) {
          lockGroup = makeBookLock3D();
          lockGroup.position.set(0, -BOOK_HEIGHT * 0.30, BOOK_DEPTH * 0.5);
          group.add(lockGroup);
        }

        root.add(group);
        bookEntries.set(b.id, {
          book: b,
          group,
          body,
          spineMat,
          lockGroup,
          isLocked,
          unlockInfo,
          prog,
          restX: curX + bookW * 0.5,
          restZ,
          pullOffset: 0,
          shakeTimer: 0,
          unlockAnimTimer: 0
        });

        curX += bookW + BOOK_GAP;
      });

      const props = makeBookendAndProps(tier.season, { isEmpty: false });
      props.position.set(curX + 0.002, baseY, SPINE_FRONT_Z);
      root.add(props);

      const metaText = muralSpec && doneCount >= muralSpec.totalSlots
        ? '★ Komplett'
        : muralSpec
          ? `${doneCount}/${muralSpec.totalSlots}`
          : `${unlockedCount}/${tier.books.length}`;
      const plaque = makeBrassPlaqueMesh(tier.title, metaText, 0.72);
      plaque.position.set(0.0, plankY, PLANK_FRONT_Z);
      root.add(plaque);
    });

    if (selectedBookId && bookEntries.has(selectedBookId) && !bookEntries.get(selectedBookId).isLocked) {
      renderBookCard(bookEntries.get(selectedBookId));
    } else if (selectedBookId) {
      clearSelection();
    }
  }

  function triggerUnlockFx(bookId) {
    const entry = bookEntries.get(bookId);
    if (!entry) return;
    entry.unlockAnimTimer = 1.1;
    if (!entry.lockGroup) {
      const fxLock = makeBookLock3D();
      fxLock.position.set(0, -BOOK_HEIGHT * 0.30, BOOK_DEPTH * 0.5);
      entry.group.add(fxLock);
      entry.lockGroup = fxLock;
    }
  }

  function handlePointerMove(raycaster) {
    if (!pickMeshes.length) {
      hoveredBookId = '';
      return false;
    }
    const hits = raycaster.intersectObjects(pickMeshes, false);
    const hitId = hits.length > 0 ? hits[0].object.userData.hub3dBookId || '' : '';
    hoveredBookId = hitId;
    return Boolean(hitId);
  }

  function handlePointerTap(raycaster) {
    if (!pickMeshes.length) {
      clearSelection();
      return false;
    }
    const hits = raycaster.intersectObjects(pickMeshes, false);
    if (!hits.length) {
      clearSelection();
      return false;
    }
    const id = hits[0].object.userData.hub3dBookId;
    const entry = bookEntries.get(id);
    if (!entry) return false;
    if (entry.isLocked) {
      entry.shakeTimer = 0.42;
      onLockedTap(entry.book, entry.unlockInfo);
      return true;
    }
    if (selectedBookId === id) {
      const targetBook = entry.book;
      clearSelection();
      onOpenBook(targetBook);
      return true;
    }
    selectedBookId = id;
    renderBookCard(entry);
    return true;
  }

  function update(dt) {
    const smooth = 1 - Math.exp(-dt * 10);
    for (const [id, e] of bookEntries.entries()) {
      const targetPull = id === selectedBookId ? 0.075 : id === hoveredBookId ? 0.015 : 0;
      e.pullOffset += (targetPull - e.pullOffset) * smooth;
      let shakeX = 0;
      if (e.shakeTimer > 0) {
        e.shakeTimer = Math.max(0, e.shakeTimer - dt);
        shakeX = Math.sin(e.shakeTimer * 52) * 0.012 * (e.shakeTimer / 0.42);
      }
      e.group.position.x = e.restX + shakeX;
      e.group.position.z = e.restZ + e.pullOffset;

      if (e.unlockAnimTimer > 0) {
        e.unlockAnimTimer = Math.max(0, e.unlockAnimTimer - dt);
        const p = 1 - e.unlockAnimTimer / 1.1;
        if (e.lockGroup) {
          const sh = e.lockGroup.userData.shacklePivot;
          if (sh) sh.rotation.z = Math.min(1, p * 2.2) * 0.85;
          e.lockGroup.position.y = -BOOK_HEIGHT * 0.30 + Math.max(0, p - 0.3) * 0.14;
          const sc = Math.max(0.01, 1 - Math.max(0, p - 0.5) * 2.0);
          e.lockGroup.scale.setScalar(sc);
          if (e.unlockAnimTimer === 0) {
            e.group.remove(e.lockGroup);
            e.lockGroup = null;
          }
        }
        e.spineMat.emissive.setHex(0xf1c761);
        e.spineMat.emissiveIntensity = Math.sin(p * Math.PI) * 0.65;
      }
    }
  }

  function dispose() {
    disposed = true;
    clearSelection();
    clearGroup(root);
    scene.remove(root);
    bookEntries.clear();
    pickMeshes.length = 0;
    muralCache.clear();
  }

  return {
    rebuild,
    handlePointerMove,
    handlePointerTap,
    clearSelection,
    triggerUnlockFx,
    hasSelection: () => Boolean(selectedBookId),
    getSelectedBookId: () => selectedBookId,
    getBookIds: () => [...bookEntries.keys()],
    update,
    dispose
  };
}
