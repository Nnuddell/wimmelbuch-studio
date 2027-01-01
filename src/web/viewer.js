export function getTargetRadiiPx(target, naturalH) {
  const fallbackR = Number.isFinite(Number(target?.radius)) ? Number(target.radius) : 0.045;
  const rx = (target?.rx !== undefined && target?.rx !== null && Number.isFinite(Number(target.rx)) ? Number(target.rx) : fallbackR) * naturalH;
  const ry = (target?.ry !== undefined && target?.ry !== null && Number.isFinite(Number(target.ry)) ? Number(target.ry) : fallbackR) * naturalH;
  const rawRot = Number(target?.rot);
  const rotDeg = Number.isFinite(rawRot) ? rawRot : 0;
  const rotRad = (rotDeg * Math.PI) / 180;
  return { rx, ry, rotDeg, rotRad };
}

export function findBestTargetHit(targets, foundIds, px, py, naturalW, naturalH, scale = 1) {
  if (!Array.isArray(targets) || !targets.length || !naturalW || !naturalH) return null;
  const found = foundIds instanceof Set ? foundIds : new Set(foundIds || []);
  const unfound = targets.filter((t) => !found.has(t.id));
  if (!unfound.length) return null;

  const minTouchPx = 22 / Math.max(scale || 1, 0.05);
  let bestTarget = null;
  let bestNormDist = Infinity;
  let bestPxDist = Infinity;

  for (let i = 0; i < unfound.length; i++) {
    const t = unfound[i];
    const tx = t.x * naturalW;
    const ty = t.y * naturalH;
    const dx = px - tx;
    const dy = py - ty;
    const dist = Math.hypot(dx, dy);

    const { rx, ry, rotRad } = getTargetRadiiPx(t, naturalH);
    let nearestDist = Infinity;
    for (let j = 0; j < unfound.length; j++) {
      if (i === j) continue;
      const other = unfound[j];
      const nd = Math.hypot(other.x * naturalW - tx, other.y * naturalH - ty);
      if (nd < nearestDist) nearestDist = nd;
    }

    const maxAllowed = nearestDist < Infinity ? nearestDist * 0.48 : Infinity;
    const hitRx = Math.min(
      Math.max(rx * 1.25, Math.min(minTouchPx, maxAllowed)),
      Math.max(rx * 1.15, maxAllowed)
    );
    const hitRy = Math.min(
      Math.max(ry * 1.25, Math.min(minTouchPx, maxAllowed)),
      Math.max(ry * 1.15, maxAllowed)
    );
    if (hitRx <= 0 || hitRy <= 0) continue;

    const cosR = Math.cos(-rotRad);
    const sinR = Math.sin(-rotRad);
    const ldx = dx * cosR - dy * sinR;
    const ldy = dx * sinR + dy * cosR;
    const normDist = Math.hypot(ldx / hitRx, ldy / hitRy);
    if (normDist <= 1.0 && (normDist < bestNormDist || (Math.abs(normDist - bestNormDist) < 1e-6 && dist < bestPxDist))) {
      bestNormDist = normDist;
      bestPxDist = dist;
      bestTarget = t;
    }
  }

  return bestTarget;
}

export function hitTestEditorTargets(targets, px, py, naturalW, naturalH, scale = 1) {
  if (!Array.isArray(targets) || !targets.length || !naturalW || !naturalH) return null;
  const minHitPx = 18 / Math.max(scale || 1, 0.05);
  for (let i = targets.length - 1; i >= 0; i--) {
    const t = targets[i];
    if (!t || !Number.isFinite(Number(t.x)) || !Number.isFinite(Number(t.y))) continue;
    const { rx, ry, rotRad } = getTargetRadiiPx(t, naturalH);
    const hitRx = Math.max(rx, minHitPx);
    const hitRy = Math.max(ry, minHitPx);
    const dx = px - Number(t.x) * naturalW;
    const dy = py - Number(t.y) * naturalH;
    const cosR = Math.cos(-rotRad);
    const sinR = Math.sin(-rotRad);
    const ldx = dx * cosR - dy * sinR;
    const ldy = dx * sinR + dy * cosR;
    if (Math.hypot(ldx / hitRx, ldy / hitRy) <= 1.0) return t;
  }
  return null;
}

export function traceSmoothPolygonPath(ctx, pts) {
  if (!Array.isArray(pts) || pts.length < 3) return;
  const n = pts.length;
  const startX = (pts[n - 1][0] + pts[0][0]) * 0.5;
  const startY = (pts[n - 1][1] + pts[0][1]) * 0.5;
  ctx.moveTo(startX, startY);
  for (let i = 0; i < n; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    const midX = (cur[0] + next[0]) * 0.5;
    const midY = (cur[1] + next[1]) * 0.5;
    ctx.quadraticCurveTo(cur[0], cur[1], midX, midY);
  }
  ctx.closePath();
}

export function getContourBadgeAnchor(contoursPx) {
  let minY = Infinity;
  let maxY = -Infinity;
  let maxX = -Infinity;
  let found = false;
  for (const poly of contoursPx || []) {
    if (!Array.isArray(poly)) continue;
    for (const pt of poly) {
      if (!Array.isArray(pt) || pt.length < 2) continue;
      if (pt[0] > maxX) maxX = pt[0];
      if (pt[1] < minY) minY = pt[1];
      if (pt[1] > maxY) maxY = pt[1];
      found = true;
    }
  }
  if (!found) return null;
  return { x: maxX, y: minY + 0.16 * (maxY - minY) };
}

export function drawGlowingTargetHighlight(
  ctx,
  { contours = null, cx = 0, cy = 0, rx = 0, ry = 0, rotRad = 0, style = 'found', strokeColor = '#FEF9C3', strokeUnit = 1, dpr = 1 }
) {
  const validContours = Array.isArray(contours) ? contours.filter((p) => Array.isArray(p) && p.length >= 3) : [];
  const tracePaths = () => {
    ctx.beginPath();
    if (validContours.length > 0) {
      for (const poly of validContours) {
        traceSmoothPolygonPath(ctx, poly);
      }
    } else {
      ctx.ellipse(cx, cy, rx, ry, rotRad, 0, Math.PI * 2);
    }
  };

  ctx.save();
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (style === 'found') {
    // 1) Full-surface warm gold-white illumination (preserves underlying 3D texture)
    tracePaths();
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = 'rgba(255, 240, 175, 0.24)';
    ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255, 226, 125, 0.09)';
    ctx.fill();
    ctx.restore();

    // 2) Inner rim highlight clipped strictly to the silhouette
    ctx.save();
    tracePaths();
    ctx.clip();
    tracePaths();
    ctx.strokeStyle = 'rgba(255, 250, 220, 0.45)';
    ctx.shadowColor = 'rgba(254, 240, 138, 0.72)';
    ctx.shadowBlur = Math.max(4.5 * dpr, 5.5 * strokeUnit);
    ctx.lineWidth = Math.max(3.6 * dpr, 4.4 * strokeUnit);
    ctx.stroke();
    ctx.restore();

    // 3) Soft outer golden halo & crisp warm white-gold contour
    tracePaths();
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.22)';
    ctx.lineWidth = Math.max(7.0 * dpr, 8.2 * strokeUnit);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(254, 240, 138, 0.44)';
    ctx.lineWidth = Math.max(3.6 * dpr, 4.2 * strokeUnit);
    ctx.stroke();

    ctx.save();
    ctx.shadowColor = 'rgba(250, 204, 21, 0.85)';
    ctx.shadowBlur = Math.max(6.5 * dpr, 7.5 * strokeUnit);
    ctx.strokeStyle = '#FEF9C3';
    ctx.lineWidth = Math.max(1.5 * dpr, 1.8 * strokeUnit);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = Math.max(0.8 * dpr, 1.0 * strokeUnit);
    ctx.stroke();
  } else {
    tracePaths();
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(7.2 * dpr, 8.2 * strokeUnit);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = 'rgba(249, 115, 22, 0.07)';
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.90)';
    ctx.lineWidth = Math.max(2.8 * dpr, 3.2 * strokeUnit);
    ctx.stroke();

    ctx.save();
    ctx.shadowColor = strokeColor;
    ctx.shadowBlur = Math.max(5 * dpr, 6 * strokeUnit);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = Math.max(1.8 * dpr, 2.1 * strokeUnit);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

export function drawGlowingTargetEllipse(
  ctx,
  { cx, cy, rx, ry, rotRad = 0, strokeColor = '#FEF9C3', strokeUnit = 1, dpr = 1 }
) {
  drawGlowingTargetHighlight(ctx, { cx, cy, rx, ry, rotRad, style: 'found', strokeColor, strokeUnit, dpr });
}

export class SceneViewer {
  constructor(container, options = {}) {
    this.container = container;
    this.options = {
      editMode: false,
      onTargetHit: null,
      onMiss: null,
      onEditorClick: null,
      onEditorSelect: null,
      onEditorDragEnd: null,
      onZoomChange: null,
      onUserActivity: null,
      onEdgeSwipeProgress: null,
      onEdgeSwipeBack: null,
      onQaTap: null,
      ...options
    };

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'viewer-surface';
    this.canvas.setAttribute('aria-label', 'Wimmelbild-Ansicht');
    this.canvas.dataset.naturalWidth = '0';
    this.canvas.dataset.naturalHeight = '0';
    this.canvas.dataset.tileCount = '0';
    this.canvas.dataset.usingTiles = 'false';

    this.container.innerHTML = '';
    this.container.appendChild(this.canvas);
    this.container.__sceneViewer = this;
    this.ctx = this.canvas.getContext('2d', { alpha: false }) || this.canvas.getContext('2d');

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.viewW = 0;
    this.viewH = 0;
    this.viewLeft = 0;
    this.viewTop = 0;

    this._sceneLoadSeq = 0;
    this.usingTiles = false;
    this.tileGridSpec = null;
    this.tileSources = [];
    this.singleSource = null;
    this.overviewSource = null;
    this.thumbSource = null;

    this.naturalW = 0;
    this.naturalH = 0;
    this.minScale = 0.2;
    this.fillScale = 1;
    this.initialScale = 1;
    this.currentFitMode = 'contain';
    this.maxScale = 28;
    this.scale = 1;
    this.tx = 0;
    this.ty = 0;
    this._lastRectW = 0;
    this._lastRectH = 0;
    this._lastReportedZoomPct = null;

    this.targets = [];
    this.foundIds = new Set();
    this.showAllSolutions = false;
    this.showFoundMarkers = true;
    this.hintTargetId = null;
    this.selectedTargetId = null;
    this.addMode = false;
    this.overlayDrawer = null;
    this.hasAnimatedOverlay = false;
    this.getColor = (t) => t.markerColor || '#F97316';
    this._foundFlashes = [];
    this.qaState = {
      active: false,
      showAllFrames: false,
      showSeams: false,
      pinMode: false,
      pins: []
    };

    this._lastTapTime = 0;
    this._lastTapX = 0;
    this._lastTapY = 0;
    this._lastTapHitTarget = false;
    this._lastMissRippleEl = null;
    this._edgeSwipeCandidate = false;
    this._edgeSwipeActive = false;
    this._edgeSwipeStartX = 0;
    this._edgeSwipeStartY = 0;
    this._edgeSwipePointerId = null;

    this.draggingPan = false;
    this.draggingTargetId = null;
    this.pointerMoved = false;
    this.startX = 0;
    this.startY = 0;
    this.startTx = 0;
    this.startTy = 0;
    this.activePointers = new Map();
    this.lastPinchDist = null;
    this.lastPinchMid = null;
    this.wasPinching = false;

    this._vx = 0;
    this._vy = 0;
    this._lastPanX = 0;
    this._lastPanY = 0;
    this._lastPanTime = 0;
    this._inertiaActive = false;
    this._flyAnim = null;

    this._rafId = 0;
    this._lastFrameTime = 0;
    this._needsRender = false;
    this._interacting = false;
    this._settleTimer = 0;

    this._renderCount = 0;
    this._lastRenderMs = 0;
    this._maxRenderMs = 0;
    this._renderTimes = [];

    this._syncViewportMetrics(false);
    this._bindEvents();
  }

  _closeSource(src) {
    if (src && typeof src.close === 'function') {
      try {
        src.close();
      } catch {
        // Ignore already-closed bitmap
      }
    }
  }

  _disposeSceneResources() {
    for (const tile of this.tileSources) {
      this._closeSource(tile?.source);
    }
    this.tileSources = [];
    this.tileGridSpec = null;

    this._closeSource(this.singleSource);
    this.singleSource = null;

    this._closeSource(this.overviewSource);
    this.overviewSource = null;

    this._closeSource(this.thumbSource);
    this.thumbSource = null;
  }

  _loadHtmlImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = async () => {
        if (typeof img.decode === 'function') {
          try {
            await img.decode();
          } catch {
            // Safari/Edge can reject decode() on already-usable images or SVGs
          }
        }
        resolve(img);
      };
      img.onerror = (err) => reject(err);
      img.src = src;
      if (img.complete && img.naturalWidth > 0) {
        img.onload = null;
        if (typeof img.decode === 'function') {
          img.decode().catch(() => {}).finally(() => resolve(img));
        } else {
          resolve(img);
        }
      }
    });
  }

  async _loadDecodedImage(src) {
    const img = await this._loadHtmlImage(src);
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(img);
        return { source: bmp, width: bmp.width, height: bmp.height };
      } catch {
        // Fallback to HTMLImageElement
      }
    }
    return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  }

  async _buildOverviewMipmap(tileEntries, spec) {
    const maxW = 1600;
    const maxH = 900;
    const ratio = Math.min(1, maxW / spec.width, maxH / spec.height);
    const ow = Math.max(1, Math.round(spec.width * ratio));
    const oh = Math.max(1, Math.round(spec.height * ratio));

    const off = document.createElement('canvas');
    off.width = ow;
    off.height = oh;
    const octx = off.getContext('2d', { alpha: false });
    if (!octx) return null;
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    octx.fillStyle = '#0f172a';
    octx.fillRect(0, 0, ow, oh);

    for (const tile of tileEntries) {
      const dx = tile.x0 * ratio;
      const dy = tile.y0 * ratio;
      const dw = tile.w * ratio + (tile.col < spec.cols - 1 ? 0.5 : 0);
      const dh = tile.h * ratio + (tile.row < spec.rows - 1 ? 0.5 : 0);
      octx.drawImage(tile.source, 0, 0, tile.w, tile.h, dx, dy, dw, dh);
    }

    if (typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(off);
      } catch {
        // Fallback to offscreen canvas
      }
    }
    return off;
  }

  setScene(src, targets = [], { foundIds = new Set(), showAllSolutions = false, getColor = null, tiles = null, overlayDrawer = null, animatedOverlay = false } = {}) {
    const seq = ++this._sceneLoadSeq;
    this._flyAnim = null;
    this._inertiaActive = false;
    this._vx = 0;
    this._vy = 0;
    this.draggingPan = false;
    this.draggingTargetId = null;
    this.activePointers.clear();

    this.targets = targets;
    this.foundIds = new Set(foundIds);
    this.showAllSolutions = showAllSolutions;
    this.hintTargetId = null;
    this._foundFlashes = [];
    this.overlayDrawer = typeof overlayDrawer === 'function' ? overlayDrawer : null;
    this.hasAnimatedOverlay = Boolean(this.overlayDrawer && animatedOverlay);
    if (getColor) this.getColor = getColor;

    this._disposeSceneResources();
    this._syncViewportMetrics(false);

    const hasTiles = !!(tiles && Array.isArray(tiles.items) && tiles.items.length > 0);
    this.usingTiles = hasTiles;
    this.canvas.dataset.usingTiles = hasTiles ? 'true' : 'false';
    this.canvas.dataset.tileCount = hasTiles ? String(tiles.items.length) : '0';

    const finishSetup = (w, h) => {
      this.naturalW = w;
      this.naturalH = h;
      this.canvas.dataset.naturalWidth = String(w);
      this.canvas.dataset.naturalHeight = String(h);
      this._syncViewportMetrics(false);
      this.fitToContainer('auto');
      return { width: this.naturalW, height: this.naturalH };
    };

    if (hasTiles) {
      const spec = {
        width: Number(tiles.width),
        height: Number(tiles.height),
        cols: Number(tiles.cols),
        rows: Number(tiles.rows),
        tileWidth: Number(tiles.tileWidth),
        tileHeight: Number(tiles.tileHeight)
      };

      // Quick thumb preview while full tiles decode
      if (src) {
        this._loadDecodedImage(src)
          .then((decoded) => {
            if (seq !== this._sceneLoadSeq || this.tileSources.length > 0) {
              this._closeSource(decoded.source);
              return;
            }
            this.thumbSource = decoded.source;
            if (!this.naturalW || !this.naturalH) {
              this.naturalW = spec.width;
              this.naturalH = spec.height;
              this._syncViewportMetrics(false);
              this.fitToContainer('auto');
            } else {
              this._scheduleRender();
            }
          })
          .catch(() => {});
      }

      const tilesPromise = Promise.all(
        tiles.items.map(async (tileSrc, i) => {
          const decoded = await this._loadDecodedImage(tileSrc);
          const col = i % spec.cols;
          const row = Math.floor(i / spec.cols);
          const x0 = col * spec.tileWidth;
          const y0 = row * spec.tileHeight;
          const w = Math.min(decoded.width || spec.tileWidth, spec.width - x0);
          const h = Math.min(decoded.height || spec.tileHeight, spec.height - y0);
          return { source: decoded.source, col, row, x0, y0, w, h };
        })
      );

      return tilesPromise.then(async (loadedTiles) => {
        if (seq !== this._sceneLoadSeq) {
          for (const t of loadedTiles) this._closeSource(t.source);
          return { width: this.naturalW, height: this.naturalH };
        }

        const overview = await this._buildOverviewMipmap(loadedTiles, spec);
        if (seq !== this._sceneLoadSeq) {
          for (const t of loadedTiles) this._closeSource(t.source);
          this._closeSource(overview);
          return { width: this.naturalW, height: this.naturalH };
        }

        this.tileGridSpec = spec;
        this.tileSources = loadedTiles;
        this.overviewSource = overview;
        this._closeSource(this.thumbSource);
        this.thumbSource = null;

        return finishSetup(spec.width, spec.height);
      });
    }

    return this._loadDecodedImage(src).then((decoded) => {
      if (seq !== this._sceneLoadSeq) {
        this._closeSource(decoded.source);
        return { width: this.naturalW, height: this.naturalH };
      }
      this.singleSource = decoded.source;
      return finishSetup(decoded.width, decoded.height);
    });
  }

  updateState({ targets, foundIds, showAllSolutions, showFoundMarkers, hintTargetId, selectedTargetId, addMode, getColor } = {}) {
    if (targets !== undefined) this.targets = targets;
    if (foundIds !== undefined) this.foundIds = new Set(foundIds);
    if (showAllSolutions !== undefined) this.showAllSolutions = showAllSolutions;
    if (showFoundMarkers !== undefined) this.showFoundMarkers = Boolean(showFoundMarkers);
    if (hintTargetId !== undefined) this.hintTargetId = hintTargetId;
    if (selectedTargetId !== undefined) this.selectedTargetId = selectedTargetId;
    if (addMode !== undefined) {
      this.addMode = addMode;
      this.container.classList.toggle('crosshair', !!addMode);
    }
    if (getColor) this.getColor = getColor;
    this._scheduleRender();
  }

  setShowFoundMarkers(visible) {
    this.showFoundMarkers = Boolean(visible);
    this._scheduleRender();
  }

  triggerFoundFlash(target) {
    if (!target || !this.naturalW || !this.naturalH) return;
    const { rx, ry, rotRad } = getTargetRadiiPx(target, this.naturalH);
    this._foundFlashes.push({
      x: target.x,
      y: target.y,
      rx,
      ry,
      rotRad,
      label: target.label || '',
      startedAt: performance.now(),
      duration: 1250
    });
    this._scheduleRender();
  }

  setQaState(next = {}) {
    this.qaState = {
      active: Boolean(next.active),
      showAllFrames: Boolean(next.showAllFrames),
      showSeams: Boolean(next.showSeams),
      pinMode: Boolean(next.pinMode),
      pins: Array.isArray(next.pins) ? next.pins : []
    };
    this._scheduleRender();
  }

  captureRegionDataUrl(nx, ny, size = 88) {
    try {
      if (!this.canvas || !this.naturalW || !this.naturalH || this.scale <= 0) return '';
      const dpr = this.dpr || 1;
      const effScale = this.scale * dpr;
      const cx = (nx * this.naturalW * this.scale + this.tx) * dpr;
      const cy = (ny * this.naturalH * this.scale + this.ty) * dpr;
      const srcSide = Math.max(40, Math.round(Math.min(this.canvas.width, this.canvas.height) * 0.28));
      const sx = Math.max(0, Math.min(this.canvas.width - srcSide, Math.round(cx - srcSide / 2)));
      const sy = Math.max(0, Math.min(this.canvas.height - srcSide, Math.round(cy - srcSide / 2)));
      const out = document.createElement('canvas');
      out.width = size;
      out.height = size;
      const octx = out.getContext('2d');
      if (!octx) return '';
      octx.drawImage(this.canvas, sx, sy, srcSide, srcSide, 0, 0, size, size);
      // Small red crosshair at tapped coordinate inside the thumbnail
      const rx = ((cx - sx) / srcSide) * size;
      const ry = ((cy - sy) / srcSide) * size;
      octx.strokeStyle = '#ffffff';
      octx.lineWidth = 3;
      octx.beginPath();
      octx.moveTo(rx - 7, ry); octx.lineTo(rx + 7, ry);
      octx.moveTo(rx, ry - 7); octx.lineTo(rx, ry + 7);
      octx.stroke();
      octx.strokeStyle = '#dc2626';
      octx.lineWidth = 1.6;
      octx.stroke();
      void effScale;
      return out.toDataURL('image/jpeg', 0.68);
    } catch {
      return '';
    }
  }

  renderOverlays() {
    this._scheduleRender();
  }

  _isCompactViewport() {
    return !this.options.editMode && window.matchMedia('(max-width: 920px), (max-height: 540px)').matches;
  }

  _syncViewportMetrics(updateOriginOnly = false) {
    const rect = this.container.getBoundingClientRect();
    this.viewLeft = rect.left;
    this.viewTop = rect.top;
    if (updateOriginOnly) return rect.width > 0 && rect.height > 0;

    const nextW = rect.width;
    const nextH = rect.height;
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (nextW <= 0 || nextH <= 0) return false;

    const targetPixelW = Math.max(1, Math.round(nextW * nextDpr));
    const targetPixelH = Math.max(1, Math.round(nextH * nextDpr));
    const sizeChanged =
      nextDpr !== this.dpr ||
      this.canvas.width !== targetPixelW ||
      this.canvas.height !== targetPixelH ||
      Math.abs(nextW - this.viewW) > 0.5 ||
      Math.abs(nextH - this.viewH) > 0.5;

    this.viewW = nextW;
    this.viewH = nextH;
    this.dpr = nextDpr;
    if (sizeChanged) {
      this.canvas.width = targetPixelW;
      this.canvas.height = targetPixelH;
    }
    return true;
  }

  handleResize() {
    if (!this._syncViewportMetrics(false)) return;
    if (!this.naturalW || !this.naturalH) return;

    const widthChanged = Math.abs(this.viewW - this._lastRectW) > 40;
    const heightChanged = Math.abs(this.viewH - this._lastRectH) > 40;
    const nearBase = Math.abs(this.scale - this.initialScale) <= this.minScale * 0.12;
    if (widthChanged || heightChanged || nearBase) {
      this.fitToContainer('auto');
    } else {
      const compact = this._isCompactViewport();
      const pad = compact ? 0 : 16;
      this.minScale = Math.min((this.viewW - pad) / this.naturalW, (this.viewH - pad) / this.naturalH);
      this.fillScale = Math.max(this.viewW / this.naturalW, this.viewH / this.naturalH);
      this._lastRectW = this.viewW;
      this._lastRectH = this.viewH;
      this._clampPan();
      this._scheduleRender();
    }
  }

  fitToContainer(mode = 'auto') {
    if (!this.naturalW || !this.naturalH) return;
    if (!this._syncViewportMetrics(false)) return;

    this._flyAnim = null;
    this._inertiaActive = false;
    this._vx = 0;
    this._vy = 0;

    const compact = this._isCompactViewport();
    const pad = compact ? 0 : 16;
    const sx = (this.viewW - pad) / this.naturalW;
    const sy = (this.viewH - pad) / this.naturalH;
    this.minScale = Math.min(sx, sy);
    this.fillScale = Math.max(this.viewW / this.naturalW, this.viewH / this.naturalH);

    const targetMode = mode === 'auto' ? (compact ? 'cover' : 'contain') : mode;
    this.currentFitMode = targetMode;
    this.initialScale = targetMode === 'cover' ? this.fillScale : this.minScale;
    this.scale = this.initialScale;
    this.tx = (this.viewW - this.naturalW * this.scale) / 2;
    this.ty = (this.viewH - this.naturalH * this.scale) / 2;
    this._lastRectW = this.viewW;
    this._lastRectH = this.viewH;
    this._interacting = false;
    this._scheduleRender();
  }

  toggleFitMode() {
    if (!this.naturalW || !this.naturalH) return;
    if (!this._isCompactViewport()) {
      this.fitToContainer('contain');
      return;
    }
    if (this.scale > this.fillScale * 1.15 || this.currentFitMode === 'contain') {
      this.fitToContainer('cover');
    } else {
      this.fitToContainer('contain');
    }
  }

  zoomBy(factor, anchorX = null, anchorY = null) {
    if (!this.naturalW || !this.naturalH) return;
    if (this.viewW <= 0 || this.viewH <= 0) {
      if (!this._syncViewportMetrics(false)) return;
    }
    this._flyAnim = null;
    this._inertiaActive = false;
    this._vx = 0;
    this._vy = 0;

    const ax = anchorX !== null ? anchorX : this.viewW / 2;
    const ay = anchorY !== null ? anchorY : this.viewH / 2;

    const maxAbs = Math.max(this.minScale * this.maxScale, 6.0);
    const nextScale = Math.max(this.minScale, Math.min(maxAbs, this.scale * factor));
    const ratio = nextScale / this.scale;

    this.tx = ax - (ax - this.tx) * ratio;
    this.ty = ay - (ay - this.ty) * ratio;
    this.scale = nextScale;
    this._clampPan();
    this._markInteracting();
    this.options.onUserActivity?.();
    this._scheduleRender();
  }

  flyTo(nx, ny, relativeZoom = 4.8) {
    if (!this.naturalW || !this.naturalH) return;
    if (this.viewW <= 0 || this.viewH <= 0) {
      if (!this._syncViewportMetrics(false)) return;
    }
    this._inertiaActive = false;
    this._vx = 0;
    this._vy = 0;

    const maxAbs = Math.max(this.minScale * this.maxScale, 6.0);
    const targetScale = Math.max(this.minScale, Math.min(maxAbs, this.minScale * relativeZoom));
    const rawTx = this.viewW / 2 - nx * this.naturalW * targetScale;
    const rawTy = this.viewH / 2 - ny * this.naturalH * targetScale;
    const clamped = this._getClampedPan(rawTx, rawTy, targetScale);

    this._flyAnim = {
      startTime: performance.now(),
      duration: 360,
      fromScale: this.scale,
      fromTx: this.tx,
      fromTy: this.ty,
      toScale: targetScale,
      toTx: clamped.tx,
      toTy: clamped.ty
    };
    this._markInteracting();
    this._scheduleRender();
  }

  _getClampedPan(tx, ty, scale) {
    const contentW = this.naturalW * scale;
    const contentH = this.naturalH * scale;
    const margin = this._isCompactViewport()
      ? (scale > this.fillScale * 1.08 ? 44 : 0)
      : 80;

    let cx = tx;
    let cy = ty;
    let hitX = false;
    let hitY = false;

    if (contentW <= this.viewW) {
      cx = (this.viewW - contentW) / 2;
      hitX = true;
    } else {
      const minX = this.viewW - contentW - margin;
      if (cx > margin) { cx = margin; hitX = true; }
      else if (cx < minX) { cx = minX; hitX = true; }
    }

    if (contentH <= this.viewH) {
      cy = (this.viewH - contentH) / 2;
      hitY = true;
    } else {
      const minY = this.viewH - contentH - margin;
      if (cy > margin) { cy = margin; hitY = true; }
      else if (cy < minY) { cy = minY; hitY = true; }
    }

    return { tx: cx, ty: cy, hitX, hitY };
  }

  _clampPan() {
    const res = this._getClampedPan(this.tx, this.ty, this.scale);
    this.tx = res.tx;
    this.ty = res.ty;
    return res;
  }

  _markInteracting() {
    this._interacting = true;
    if (this._settleTimer) clearTimeout(this._settleTimer);
    this._settleTimer = setTimeout(() => {
      this._settleTimer = 0;
      if (!this.draggingPan && this.activePointers.size === 0 && !this._inertiaActive && !this._flyAnim) {
        this._interacting = false;
        this._scheduleRender();
      }
    }, 90);
  }

  _hasActiveHintPulse() {
    return !!this.hintTargetId && !this.foundIds.has(this.hintTargetId) && this.targets.some((t) => t.id === this.hintTargetId);
  }

  _scheduleRender() {
    this._needsRender = true;
    if (!this._rafId) {
      this._rafId = requestAnimationFrame((now) => this._frame(now));
    }
  }

  _frame(now) {
    this._rafId = 0;
    const dtRaw = this._lastFrameTime ? now - this._lastFrameTime : 16.67;
    const dt = Math.max(1, Math.min(50, dtRaw));
    this._lastFrameTime = now;

    let keepAlive = false;

    if (this._flyAnim) {
      const p = Math.min(1, (now - this._flyAnim.startTime) / this._flyAnim.duration);
      const ease = 1 - Math.pow(1 - p, 3);
      this.scale = this._flyAnim.fromScale + (this._flyAnim.toScale - this._flyAnim.fromScale) * ease;
      this.tx = this._flyAnim.fromTx + (this._flyAnim.toTx - this._flyAnim.fromTx) * ease;
      this.ty = this._flyAnim.fromTy + (this._flyAnim.toTy - this._flyAnim.fromTy) * ease;
      this._needsRender = true;
      if (p >= 1) {
        this._flyAnim = null;
        this._markInteracting();
      } else {
        keepAlive = true;
      }
    } else if (this._inertiaActive && !this.draggingPan && this.activePointers.size === 0) {
      this.tx += this._vx * dt;
      this.ty += this._vy * dt;
      const clamped = this._clampPan();
      if (clamped.hitX) this._vx = 0;
      if (clamped.hitY) this._vy = 0;

      const decay = Math.pow(0.92, dt / 16.67);
      this._vx *= decay;
      this._vy *= decay;
      this._needsRender = true;

      if (Math.hypot(this._vx, this._vy) < 0.04) {
        this._inertiaActive = false;
        this._vx = 0;
        this._vy = 0;
        this._markInteracting();
      } else {
        keepAlive = true;
      }
    }

    if ((this._hasActiveHintPulse() || this.hasAnimatedOverlay || this._foundFlashes.length > 0) && this.naturalW > 0 && this.naturalH > 0) {
      this._needsRender = true;
      keepAlive = true;
    }

    if (this._needsRender) {
      this._needsRender = false;
      this._render(now);
    }

    if (this.options.onZoomChange && this.minScale > 0) {
      const pct = Math.round((this.scale / this.minScale) * 100);
      if (pct !== this._lastReportedZoomPct) {
        this._lastReportedZoomPct = pct;
        this.options.onZoomChange(pct);
      }
    }

    if (keepAlive && !this._rafId) {
      this._rafId = requestAnimationFrame((nextNow) => this._frame(nextNow));
    } else if (!keepAlive) {
      this._lastFrameTime = 0;
    }
  }

  _render(now) {
    const t0 = performance.now();
    const ctx = this.ctx;
    if (!ctx || this.viewW <= 0 || this.viewH <= 0) return;

    const dpr = this.dpr;
    const cw = this.canvas.width;
    const ch = this.canvas.height;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this._isCompactViewport() ? '#0f172a' : '#1e293b';
    ctx.fillRect(0, 0, cw, ch);

    if (!this.naturalW || !this.naturalH) return;

    const scale = this.scale;
    const tx = this.tx;
    const ty = this.ty;
    const effScale = scale * dpr;
    const destSceneX = tx * dpr;
    const destSceneY = ty * dpr;
    const destSceneW = this.naturalW * effScale;
    const destSceneH = this.naturalH * effScale;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = this._interacting ? 'medium' : 'high';

    // 1) Draw base scene (overview mipmap, culled tiles, or single image)
    if (this.usingTiles && this.tileSources.length > 0 && this.tileGridSpec) {
      if (effScale <= 0.25 && this.overviewSource) {
        ctx.drawImage(this.overviewSource, destSceneX, destSceneY, destSceneW, destSceneH);
      } else {
        const vw0 = Math.max(0, -tx / scale);
        const vh0 = Math.max(0, -ty / scale);
        const vw1 = Math.min(this.naturalW, (this.viewW - tx) / scale);
        const vh1 = Math.min(this.naturalH, (this.viewH - ty) / scale);
        const spec = this.tileGridSpec;

        for (let i = 0; i < this.tileSources.length; i++) {
          const tile = this.tileSources[i];
          const tx1 = tile.x0 + tile.w;
          const ty1 = tile.y0 + tile.h;
          if (tx1 <= vw0 || tile.x0 >= vw1 || ty1 <= vh0 || tile.y0 >= vh1) continue;

          const sx0 = Math.max(0, Math.floor(vw0 - tile.x0));
          const sy0 = Math.max(0, Math.floor(vh0 - tile.y0));
          const sx1 = Math.min(tile.w, Math.ceil(vw1 - tile.x0));
          const sy1 = Math.min(tile.h, Math.ceil(vh1 - tile.y0));
          const sw = sx1 - sx0;
          const sh = sy1 - sy0;
          if (sw <= 0 || sh <= 0) continue;

          const dx = (tile.x0 + sx0) * effScale + destSceneX;
          const dy = (tile.y0 + sy0) * effScale + destSceneY;
          const dw = sw * effScale + (tile.col < spec.cols - 1 ? 0.6 : 0);
          const dh = sh * effScale + (tile.row < spec.rows - 1 ? 0.6 : 0);
          ctx.drawImage(tile.source, sx0, sy0, sw, sh, dx, dy, dw, dh);
        }
      }
    } else if (this.usingTiles && this.thumbSource) {
      ctx.drawImage(this.thumbSource, destSceneX, destSceneY, destSceneW, destSceneH);
    } else if (this.singleSource) {
      const vw0 = Math.max(0, Math.floor(-tx / scale));
      const vh0 = Math.max(0, Math.floor(-ty / scale));
      const vw1 = Math.min(this.naturalW, Math.ceil((this.viewW - tx) / scale));
      const vh1 = Math.min(this.naturalH, Math.ceil((this.viewH - ty) / scale));
      const sw = vw1 - vw0;
      const sh = vh1 - vh0;
      if (sw > 0 && sh > 0) {
        ctx.drawImage(
          this.singleSource,
          vw0, vh0, sw, sh,
          vw0 * effScale + destSceneX,
          vh0 * effScale + destSceneY,
          sw * effScale,
          sh * effScale
        );
      }
    }

    // 2) Draw crisp target overlays, sparkle flashes & optional animated boss overlay
    this._renderOverlaysOnCanvas(ctx, now, destSceneX, destSceneY, effScale);
    this._renderFoundFlashes(ctx, now, destSceneX, destSceneY, effScale);
    if (this.overlayDrawer) {
      this.overlayDrawer(ctx, now, destSceneX, destSceneY, effScale, this.naturalW, this.naturalH, dpr);
    }

    const renderMs = performance.now() - t0;
    this._renderCount++;
    this._lastRenderMs = renderMs;
    if (renderMs > this._maxRenderMs) this._maxRenderMs = renderMs;
    this._renderTimes.push(renderMs);
    if (this._renderTimes.length > 120) this._renderTimes.shift();
  }

  _renderOverlaysOnCanvas(ctx, now, destSceneX, destSceneY, effScale) {
    const qaActive = Boolean(this.qaState?.active);
    const qaShowFrames = qaActive && Boolean(this.qaState?.showAllFrames);
    const qaShowSeams = qaActive && Boolean(this.qaState?.showSeams);
    const qaPins = qaActive && Array.isArray(this.qaState?.pins) ? this.qaState.pins : [];

    // Real stitch seam guide grid when QA seam overlay is enabled
    if (qaShowSeams && this.naturalW > 0 && this.naturalH > 0) {
      let xs = [];
      let ys = [];
      if (this.naturalW >= 5000) {
        xs = [0.215, 0.405, 0.595, 0.785];
        ys = [0.215, 0.405, 0.595, 0.785];
      } else if (this.naturalW >= 3500) {
        xs = [0.3452, 0.6548];
        ys = [0.3452, 0.6548];
      } else if (this.naturalW >= 2400) {
        xs = [0.5];
        ys = [0.5];
      }
      if (xs.length || ys.length) {
        const sw = this.naturalW * effScale;
        const sh = this.naturalH * effScale;
        ctx.save();
        ctx.strokeStyle = 'rgba(236, 72, 153, 0.78)';
        ctx.lineWidth = Math.max(1.4 * this.dpr, 2 * this.dpr);
        ctx.setLineDash([7 * this.dpr, 5 * this.dpr]);
        for (const nx of xs) {
          const x = destSceneX + nx * sw;
          ctx.beginPath();
          ctx.moveTo(x, destSceneY);
          ctx.lineTo(x, destSceneY + sh);
          ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(6, 182, 212, 0.78)';
        for (const ny of ys) {
          const y = destSceneY + ny * sh;
          ctx.beginPath();
          ctx.moveTo(destSceneX, y);
          ctx.lineTo(destSceneX + sw, y);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    if (!this.targets.length && !qaPins.length) return;
    const uiScale = Math.max(1, this.naturalH / 900);
    const minStroke = 1.4 * this.dpr;
    const strokeUnit = Math.max(effScale * uiScale, minStroke * 0.5);

    ctx.save();
    for (let idx = 0; idx < this.targets.length; idx++) {
      const t = this.targets[idx];
      const cx = t.x * this.naturalW * effScale + destSceneX;
      const cy = t.y * this.naturalH * effScale + destSceneY;
      const { rx: rxNat, ry: ryNat, rotRad } = getTargetRadiiPx(t, this.naturalH);
      const rx = rxNat * effScale;
      const ry = ryNat * effScale;
      const color = this.getColor(t);
      const isFound = this.foundIds.has(t.id);
      const isHint = this.hintTargetId === t.id && !isFound;
      const isSelected = this.selectedTargetId === t.id;
      const contoursPx = Array.isArray(t.contours) && t.contours.length > 0
        ? t.contours
            .filter((poly) => Array.isArray(poly) && poly.length >= 3)
            .map((poly) => poly.map((pt) => [
              pt[0] * this.naturalW * effScale + destSceneX,
              pt[1] * this.naturalH * effScale + destSceneY
            ]))
        : null;
      const contourAnchor = contoursPx?.length ? getContourBadgeAnchor(contoursPx) : null;
      const badgeX = contourAnchor ? contourAnchor.x : cx + Math.cos(rotRad) * rx * 0.72 - Math.sin(rotRad) * (-ry * 0.72);
      const badgeY = contourAnchor ? contourAnchor.y : cy + Math.sin(rotRad) * rx * 0.72 + Math.cos(rotRad) * (-ry * 0.72);

      if (this.options.editMode) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, rotRad, 0, Math.PI * 2);
        ctx.fillStyle = isSelected ? 'rgba(15, 118, 110, 0.22)' : 'rgba(255, 255, 255, 0.14)';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(minStroke * 1.4, (isSelected ? 5 : 3.5) * strokeUnit);
        ctx.setLineDash([]);
        ctx.stroke();

        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, rotRad, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(minStroke, (isSelected ? 3.5 : 2.5) * strokeUnit);
        if (!isSelected) ctx.setLineDash([Math.max(4, 8 * strokeUnit), Math.max(3, 5 * strokeUnit)]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(3 * this.dpr, 4.5 * strokeUnit), 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.2 * this.dpr, 2 * strokeUnit);
        ctx.stroke();

        const badgeR = Math.max(9 * this.dpr, 13 * strokeUnit);
        const label = String(idx + 1);
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.4 * this.dpr, 2.2 * strokeUnit);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold ${Math.round(badgeR * (label.length >= 2 ? 0.92 : 1.05))}px "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, badgeX, badgeY + 0.5 * this.dpr);
        continue;
      }

      if (this.showAllSolutions || qaShowFrames) {
        drawGlowingTargetHighlight(ctx, {
          contours: contoursPx,
          cx,
          cy,
          rx,
          ry,
          rotRad,
          style: isFound ? 'found' : 'solution',
          strokeColor: isFound ? '#FEF9C3' : color,
          strokeUnit,
          dpr: this.dpr
        });

        const badgeR = Math.max(8 * this.dpr, Math.min(13 * this.dpr, 11 * strokeUnit));
        const label = isFound && !qaShowFrames ? '✓' : String(idx + 1);
        ctx.save();
        if (isFound && !qaShowFrames) {
          ctx.shadowColor = 'rgba(250, 204, 21, 0.72)';
          ctx.shadowBlur = 5 * this.dpr;
        }
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = isFound && !qaShowFrames ? '#EAB308' : color;
        ctx.fill();
        ctx.restore();
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.2 * this.dpr, 1.8 * strokeUnit);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold ${Math.round(badgeR * (label.length >= 2 ? 0.92 : 1.05))}px "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, badgeX, badgeY + 0.5 * this.dpr);

        if (qaShowFrames && this.minScale > 0 && this.scale / this.minScale >= 1.35) {
          const tag = `#${idx + 1} ${t.label || t.id}`;
          ctx.font = `700 ${Math.round(10.5 * this.dpr)}px "Segoe UI", Arial, sans-serif`;
          const tw = ctx.measureText(tag).width + 10 * this.dpr;
          const th = 18 * this.dpr;
          const tx = cx - tw / 2;
          const ty = cy + Math.max(rx, ry) + 4 * this.dpr;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
          ctx.fillRect(tx, ty, tw, th);
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.2 * this.dpr;
          ctx.strokeRect(tx, ty, tw, th);
          ctx.fillStyle = '#f8fafc';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tag, cx, ty + th / 2 + 0.5 * this.dpr);
        }
      } else if (isFound && this.showFoundMarkers) {
        // Warm gold-white full-silhouette illumination + golden glow outline & checkmark pin
        drawGlowingTargetHighlight(ctx, {
          contours: contoursPx,
          cx,
          cy,
          rx,
          ry,
          rotRad,
          style: 'found',
          strokeColor: '#FEF9C3',
          strokeUnit,
          dpr: this.dpr
        });

        const badgeR = Math.max(6.5 * this.dpr, Math.min(11 * this.dpr, 8.5 * strokeUnit));
        ctx.save();
        ctx.shadowColor = 'rgba(250, 204, 21, 0.72)';
        ctx.shadowBlur = 5 * this.dpr;
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = '#EAB308';
        ctx.fill();
        ctx.restore();
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.2 * this.dpr, 1.4 * strokeUnit);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold ${Math.round(badgeR * 1.1)}px "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✓', badgeX, badgeY + 0.5 * this.dpr);
      } else if (isHint) {
        const phase = (now % 1400) / 1400;
        const wave = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
        const maxR = Math.max(rx, ry);
        const baseHr = Math.max(maxR * 2.5, this.naturalH * 0.075 * effScale);
        const hr = baseHr * (0.92 + 0.24 * wave);
        const alpha = 0.95 - 0.6 * wave;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(cx, cy, hr, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(249, 115, 22, 0.16)';
        ctx.fill();
        ctx.strokeStyle = '#F97316';
        ctx.lineWidth = Math.max(2 * this.dpr, 5 * strokeUnit);
        ctx.setLineDash([Math.max(6 * this.dpr, 12 * strokeUnit), Math.max(4 * this.dpr, 8 * strokeUnit)]);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Draw saved QA Pins for current scene
    for (let i = 0; i < qaPins.length; i++) {
      const pin = qaPins[i];
      const px = pin.x * this.naturalW * effScale + destSceneX;
      const py = pin.y * this.naturalH * effScale + destSceneY;
      const r = 11 * this.dpr;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = '#dc2626';
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.4 * this.dpr;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.round(10.5 * this.dpr)}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), px, py + 0.5 * this.dpr);
    }

    ctx.restore();
  }

  _renderFoundFlashes(ctx, now, destSceneX, destSceneY, effScale) {
    if (!this._foundFlashes.length) return;
    const dpr = this.dpr;
    this._foundFlashes = this._foundFlashes.filter((f) => now - f.startedAt < f.duration);
    if (!this._foundFlashes.length) return;

    ctx.save();
    for (const f of this._foundFlashes) {
      const p = Math.min(1, Math.max(0, (now - f.startedAt) / f.duration));
      const cx = f.x * this.naturalW * effScale + destSceneX;
      const cy = f.y * this.naturalH * effScale + destSceneY;
      const rx = f.rx * effScale;
      const ry = f.ry * effScale;
      const ringAlpha = p < 0.55 ? 1 - p / 0.55 : 0;

      if (ringAlpha > 0.01) {
        const expand = 1 + p * 1.15;
        ctx.save();
        ctx.globalAlpha = ringAlpha;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx * expand, ry * expand, f.rotRad || 0, 0, Math.PI * 2);
        ctx.strokeStyle = p < 0.25 ? '#FEF08A' : '#FACC15';
        ctx.lineWidth = Math.max(2.2 * dpr, (4.2 - p * 2.5) * dpr);
        ctx.stroke();

        // 6 small radial sparkle rays
        const baseR = Math.max(rx, ry);
        const r0 = baseR * (1.02 + p * 0.5);
        const r1 = r0 + Math.max(7 * dpr, 12 * dpr * (1 - p));
        ctx.strokeStyle = '#FEF08A';
        ctx.lineWidth = Math.max(1.6 * dpr, 2.4 * dpr);
        ctx.lineCap = 'round';
        for (let k = 0; k < 6; k++) {
          const ang = (k * Math.PI) / 3 + p * 0.35;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
          ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (f.label) {
        const labelAlpha = p < 0.7 ? 1 : Math.max(0, 1 - (p - 0.7) / 0.3);
        const lift = p * 26 * dpr;
        const text = `✓ ${f.label}`;
        const fontSize = Math.round(12.5 * dpr);
        ctx.save();
        ctx.globalAlpha = labelAlpha;
        ctx.font = `700 ${fontSize}px "Segoe UI", Arial, sans-serif`;
        const metrics = ctx.measureText(text);
        const padX = 9 * dpr;
        const pillW = metrics.width + padX * 2;
        const pillH = 24 * dpr;
        const rawX = cx - pillW / 2;
        const pillX = Math.max(8 * dpr, Math.min(this.canvas.width - pillW - 8 * dpr, rawX));
        const pillY = Math.max(10 * dpr, cy - ry - pillH - 8 * dpr - lift);
        const rad = pillH / 2;

        ctx.beginPath();
        ctx.moveTo(pillX + rad, pillY);
        ctx.lineTo(pillX + pillW - rad, pillY);
        ctx.arc(pillX + pillW - rad, pillY + rad, rad, -Math.PI / 2, Math.PI / 2);
        ctx.lineTo(pillX + rad, pillY + pillH);
        ctx.arc(pillX + rad, pillY + rad, rad, Math.PI / 2, (Math.PI * 3) / 2);
        ctx.closePath();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.90)';
        ctx.fill();
        ctx.strokeStyle = '#FACC15';
        ctx.lineWidth = 1.6 * dpr;
        ctx.stroke();

        ctx.fillStyle = '#FEF9C3';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, pillX + pillW / 2, pillY + pillH / 2 + 0.5 * dpr);
        ctx.restore();
      }
    }

    ctx.restore();
  }

  setOverlayDrawer(fn, { animated = false } = {}) {
    this.overlayDrawer = typeof fn === 'function' ? fn : null;
    this.hasAnimatedOverlay = Boolean(this.overlayDrawer && animated);
    this._scheduleRender();
  }

  getCanvasElement() {
    return this.canvas;
  }

  getSceneScreenRect() {
    return {
      left: this.viewLeft + this.tx,
      top: this.viewTop + this.ty,
      width: this.naturalW * this.scale,
      height: this.naturalH * this.scale
    };
  }

  getDebugMetrics() {
    const sorted = [...this._renderTimes].sort((a, b) => a - b);
    const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
    const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
    return {
      renderCount: this._renderCount,
      lastRenderMs: Number(this._lastRenderMs.toFixed(2)),
      medianRenderMs: Number(median.toFixed(2)),
      p95RenderMs: Number(p95.toFixed(2)),
      maxRenderMs: Number(this._maxRenderMs.toFixed(2)),
      scale: Number(this.scale.toFixed(4)),
      zoomPct: this.minScale > 0 ? Math.round((this.scale / this.minScale) * 100) : 100,
      tx: Number(this.tx.toFixed(1)),
      ty: Number(this.ty.toFixed(1)),
      viewW: Math.round(this.viewW),
      viewH: Math.round(this.viewH),
      dpr: this.dpr,
      usingTiles: this.usingTiles,
      tileCount: this.tileSources.length,
      activePointers: this.activePointers.size
    };
  }

  _clientToNormalized(clientX, clientY) {
    if (!this.naturalW || !this.naturalH || this.scale <= 0) return null;
    const lx = clientX - this.viewLeft;
    const ly = clientY - this.viewTop;
    const nx = (lx - this.tx) / (this.naturalW * this.scale);
    const ny = (ly - this.ty) / (this.naturalH * this.scale);
    return { nx, ny };
  }

  _spawnMissRipple(clientX, clientY) {
    const rip = document.createElement('div');
    rip.className = 'miss-ripple';
    rip.style.left = `${clientX - this.viewLeft}px`;
    rip.style.top = `${clientY - this.viewTop}px`;
    this.container.appendChild(rip);
    this._lastMissRippleEl = rip;
    setTimeout(() => {
      if (this._lastMissRippleEl === rip) this._lastMissRippleEl = null;
      rip.remove();
    }, 520);
  }

  _cycleDoubleTapZoom(clientX, clientY) {
    if (!this.naturalW || !this.naturalH || this.minScale <= 0) return;
    this._syncViewportMetrics(true);
    const rel = this.scale / this.minScale;
    let targetScale;
    if (rel < 1.8) targetScale = this.minScale * 2.5;
    else if (rel < 3.4) targetScale = this.minScale * 4.2;
    else {
      this.fitToContainer('auto');
      this.options.onUserActivity?.();
      return;
    }
    this.zoomBy(targetScale / this.scale, clientX - this.viewLeft, clientY - this.viewTop);
  }

  _handleSceneClick(clientX, clientY) {
    const coords = this._clientToNormalized(clientX, clientY);
    if (!coords) return false;
    const { nx, ny } = coords;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return false;

    if (this.options.editMode) {
      if (this.addMode && this.options.onEditorClick) {
        this.options.onEditorClick(nx, ny);
      }
      return false;
    }

    if (this.qaState?.active && this.qaState?.pinMode && this.options.onQaTap) {
      this.options.onQaTap({ nx, ny, clientX, clientY });
      return true;
    }

    const px = nx * this.naturalW;
    const py = ny * this.naturalH;
    const bestTarget = findBestTargetHit(
      this.targets,
      this.foundIds,
      px,
      py,
      this.naturalW,
      this.naturalH,
      this.scale
    );

    if (bestTarget && this.options.onTargetHit) {
      this.options.onTargetHit(bestTarget);
      return true;
    }
    this._spawnMissRipple(clientX, clientY);
    if (this.options.onMiss) this.options.onMiss(nx, ny);
    return false;
  }

  _hitTestEditorTarget(clientX, clientY) {
    const coords = this._clientToNormalized(clientX, clientY);
    if (!coords) return null;
    const px = coords.nx * this.naturalW;
    const py = coords.ny * this.naturalH;
    return hitTestEditorTargets(this.targets, px, py, this.naturalW, this.naturalH, this.scale);
  }

  _resetInteractionState() {
    this.activePointers.clear();
    this.lastPinchDist = null;
    this.lastPinchMid = null;
    this.wasPinching = false;
    this.draggingPan = false;
    this.draggingTargetId = null;
    this._inertiaActive = false;
    this._vx = 0;
    this._vy = 0;
    this._interacting = false;
    this.container.classList.remove('dragging');
  }

  _bindEvents() {
    if (typeof ResizeObserver === 'function') {
      this._resizeObserver = new ResizeObserver(() => this.handleResize());
      this._resizeObserver.observe(this.container);
    }

    // Prevent iOS Safari native pinch gesture hijack
    const preventGesture = (e) => e.preventDefault();
    this.container.addEventListener('gesturestart', preventGesture, { passive: false });
    this.container.addEventListener('gesturechange', preventGesture, { passive: false });

    this.container.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.viewW <= 0) this._syncViewportMetrics(false);
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      this.zoomBy(factor, e.clientX - this.viewLeft, e.clientY - this.viewTop);
    }, { passive: false });

    this.container.addEventListener('dblclick', (e) => {
      if (this.options.editMode) return;
      if (performance.now() - this._lastTapTime < 350) return;
      this._cycleDoubleTapZoom(e.clientX, e.clientY);
    });

    this.container.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.options.onUserActivity?.();
      this._flyAnim = null;
      this._inertiaActive = false;
      this._vx = 0;
      this._vy = 0;
      this._syncViewportMetrics(true);
      if (this.viewW <= 0 || this.viewH <= 0) this._syncViewportMetrics(false);

      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
        this._edgeSwipeCandidate = false;
        if (this._edgeSwipeActive) {
          this._edgeSwipeActive = false;
          this.options.onEdgeSwipeProgress?.(0);
        }
        const pts = [...this.activePointers.values()];
        this.wasPinching = true;
        this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.lastPinchMid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
        this.draggingPan = false;
        this.draggingTargetId = null;
        this.container.classList.remove('dragging');
        this._markInteracting();
        return;
      }

      if (
        !this.options.editMode &&
        this.options.onEdgeSwipeBack &&
        e.pointerType === 'touch' &&
        e.clientX <= 18
      ) {
        this._edgeSwipeCandidate = true;
        this._edgeSwipeActive = false;
        this._edgeSwipeStartX = e.clientX;
        this._edgeSwipeStartY = e.clientY;
        this._edgeSwipePointerId = e.pointerId;
      } else {
        this._edgeSwipeCandidate = false;
        this._edgeSwipeActive = false;
        this._edgeSwipePointerId = null;
      }

      if (this.options.editMode && !this.addMode) {
        const hit = this._hitTestEditorTarget(e.clientX, e.clientY);
        if (hit) {
          this.draggingTargetId = hit.id;
          this.selectedTargetId = hit.id;
          this.pointerMoved = false;
          if (this.options.onEditorSelect) this.options.onEditorSelect(hit.id);
          this._scheduleRender();
          return;
        }
      }

      this.draggingPan = true;
      this.pointerMoved = false;
      this.startX = e.clientX;
      this.startY = e.clientY;
      this.startTx = this.tx;
      this.startTy = this.ty;
      this._lastPanX = e.clientX;
      this._lastPanY = e.clientY;
      this._lastPanTime = performance.now();
      this.container.classList.add('dragging');
    });

    window.addEventListener('pointermove', (e) => {
      if (this.activePointers.has(e.pointerId)) {
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (this._edgeSwipeCandidate && e.pointerId === this._edgeSwipePointerId && this.activePointers.size === 1) {
        const edx = e.clientX - this._edgeSwipeStartX;
        const edy = e.clientY - this._edgeSwipeStartY;
        if (Math.abs(edy) >= 36 || edx < -6) {
          this._edgeSwipeCandidate = false;
          if (this._edgeSwipeActive) {
            this._edgeSwipeActive = false;
            this.options.onEdgeSwipeProgress?.(0);
          }
        } else if (edx > 14) {
          this._edgeSwipeActive = true;
          this.draggingPan = false;
          this.pointerMoved = true;
          this.container.classList.remove('dragging');
          this.options.onEdgeSwipeProgress?.(Math.min(1, edx / 76));
          return;
        }
      }

      // 2-finger pinch + pan coalesced in a single transform update
      if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;

        if (this.lastPinchMid) {
          this.tx += midX - this.lastPinchMid.x;
          this.ty += midY - this.lastPinchMid.y;
        }
        if (this.lastPinchDist && dist > 0) {
          const ax = midX - this.viewLeft;
          const ay = midY - this.viewTop;
          const maxAbs = Math.max(this.minScale * this.maxScale, 6.0);
          const nextScale = Math.max(this.minScale, Math.min(maxAbs, this.scale * (dist / this.lastPinchDist)));
          const ratio = nextScale / this.scale;
          this.tx = ax - (ax - this.tx) * ratio;
          this.ty = ay - (ay - this.ty) * ratio;
          this.scale = nextScale;
        }

        this.lastPinchDist = dist;
        this.lastPinchMid = { x: midX, y: midY };
        this._clampPan();
        this._markInteracting();
        this._scheduleRender();
        return;
      }

      if (this.draggingTargetId) {
        const coords = this._clientToNormalized(e.clientX, e.clientY);
        if (coords) {
          const target = this.targets.find((t) => t.id === this.draggingTargetId);
          if (target) {
            target.x = Number(Math.max(0, Math.min(1, coords.nx)).toFixed(4));
            target.y = Number(Math.max(0, Math.min(1, coords.ny)).toFixed(4));
            this.pointerMoved = true;
            this._scheduleRender();
          }
        }
        return;
      }

      if (!this.draggingPan) return;
      const dx = e.clientX - this.startX;
      const dy = e.clientY - this.startY;
      if (!this.pointerMoved && Math.hypot(dx, dy) > 6) {
        this.pointerMoved = true;
      }
      if (this.pointerMoved) {
        const now = performance.now();
        const dt = now - this._lastPanTime;
        if (dt > 0 && dt < 100) {
          const instVx = (e.clientX - this._lastPanX) / dt;
          const instVy = (e.clientY - this._lastPanY) / dt;
          this._vx = this._vx * 0.65 + instVx * 0.35;
          this._vy = this._vy * 0.65 + instVy * 0.35;
        }
        this._lastPanX = e.clientX;
        this._lastPanY = e.clientY;
        this._lastPanTime = now;

        this.tx = this.startTx + dx;
        this.ty = this.startTy + dy;
        this._clampPan();
        this._markInteracting();
        this._scheduleRender();
      }
    });

    const onPointerEnd = (e) => {
      const hadPointer = this.activePointers.has(e.pointerId);
      this.activePointers.delete(e.pointerId);

      if (this._edgeSwipeActive && e.pointerId === this._edgeSwipePointerId) {
        const edx = e.clientX - this._edgeSwipeStartX;
        const edy = e.clientY - this._edgeSwipeStartY;
        this._edgeSwipeCandidate = false;
        this._edgeSwipeActive = false;
        this._edgeSwipePointerId = null;
        this.options.onEdgeSwipeProgress?.(0);
        if (e.type === 'pointerup' && edx >= 68 && Math.abs(edy) < 36) {
          this.options.onEdgeSwipeBack?.();
        }
        return;
      }
      if (e.pointerId === this._edgeSwipePointerId) {
        this._edgeSwipeCandidate = false;
        this._edgeSwipePointerId = null;
      }

      if (this.activePointers.size < 2) {
        this.lastPinchDist = null;
        this.lastPinchMid = null;
      }

      if (this.draggingTargetId) {
        const draggedId = this.draggingTargetId;
        this.draggingTargetId = null;
        if (this.pointerMoved && this.options.onEditorDragEnd) {
          const t = this.targets.find((x) => x.id === draggedId);
          if (t) this.options.onEditorDragEnd(t);
        }
        return;
      }

      if (this.activePointers.size === 1 && this.wasPinching) {
        const [rem] = this.activePointers.values();
        this.draggingPan = true;
        this.pointerMoved = true;
        this.startX = rem.x;
        this.startY = rem.y;
        this.startTx = this.tx;
        this.startTy = this.ty;
        this._lastPanX = rem.x;
        this._lastPanY = rem.y;
        this._lastPanTime = performance.now();
        this._vx = 0;
        this._vy = 0;
        return;
      }

      const endedPinch = this.wasPinching;
      if (this.activePointers.size === 0) {
        this.wasPinching = false;
      }

      if (!this.draggingPan) return;
      this.draggingPan = false;
      this.container.classList.remove('dragging');

      if (!this.pointerMoved && !endedPinch && e.type === 'pointerup' && hadPointer) {
        if (e.pointerType !== 'mouse' && !this.options.editMode) {
          const nowMs = performance.now();
          const dtTap = nowMs - this._lastTapTime;
          const distTap = Math.hypot(e.clientX - this._lastTapX, e.clientY - this._lastTapY);
          if (!this._lastTapHitTarget && dtTap > 0 && dtTap < 280 && distTap < 26) {
            this._lastTapTime = 0;
            this._lastTapHitTarget = false;
            if (this._lastMissRippleEl) {
              this._lastMissRippleEl.remove();
              this._lastMissRippleEl = null;
            }
            this._cycleDoubleTapZoom(e.clientX, e.clientY);
            return;
          }
          const hit = this._handleSceneClick(e.clientX, e.clientY);
          this._lastTapTime = nowMs;
          this._lastTapX = e.clientX;
          this._lastTapY = e.clientY;
          this._lastTapHitTarget = hit;
          return;
        }
        this._handleSceneClick(e.clientX, e.clientY);
        return;
      }

      if (this.pointerMoved && !endedPinch && e.type === 'pointerup') {
        const sinceMove = performance.now() - this._lastPanTime;
        const speed = Math.hypot(this._vx, this._vy);
        if (sinceMove < 80 && speed > 0.14) {
          this._inertiaActive = true;
          this._scheduleRender();
          return;
        }
      }

      this._vx = 0;
      this._vy = 0;
      this._markInteracting();
    };

    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    window.addEventListener('blur', () => this._resetInteractionState());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this._resetInteractionState();
    });

    window.addEventListener('resize', () => this.handleResize());
    window.visualViewport?.addEventListener('resize', () => this.handleResize());
    const onFullscreenChange = () => {
      this.handleResize();
      requestAnimationFrame(() => this.handleResize());
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  }
}
