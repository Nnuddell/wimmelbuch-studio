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
    this.hintTargetId = null;
    this.selectedTargetId = null;
    this.addMode = false;
    this.overlayDrawer = null;
    this.hasAnimatedOverlay = false;
    this.getColor = (t) => t.markerColor || '#F97316';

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

  updateState({ targets, foundIds, showAllSolutions, hintTargetId, selectedTargetId, addMode, getColor } = {}) {
    if (targets !== undefined) this.targets = targets;
    if (foundIds !== undefined) this.foundIds = new Set(foundIds);
    if (showAllSolutions !== undefined) this.showAllSolutions = showAllSolutions;
    if (hintTargetId !== undefined) this.hintTargetId = hintTargetId;
    if (selectedTargetId !== undefined) this.selectedTargetId = selectedTargetId;
    if (addMode !== undefined) {
      this.addMode = addMode;
      this.container.classList.toggle('crosshair', !!addMode);
    }
    if (getColor) this.getColor = getColor;
    this._scheduleRender();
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

    if ((this._hasActiveHintPulse() || this.hasAnimatedOverlay) && this.naturalW > 0 && this.naturalH > 0) {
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

    // 2) Draw crisp target overlays & optional animated boss overlay
    this._renderOverlaysOnCanvas(ctx, now, destSceneX, destSceneY, effScale);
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
    if (!this.targets.length) return;
    const uiScale = Math.max(1, this.naturalH / 900);
    const minStroke = 1.6 * this.dpr;
    const strokeUnit = Math.max(effScale * uiScale, minStroke * 0.5);

    ctx.save();
    for (let idx = 0; idx < this.targets.length; idx++) {
      const t = this.targets[idx];
      const cx = t.x * this.naturalW * effScale + destSceneX;
      const cy = t.y * this.naturalH * effScale + destSceneY;
      const r = t.radius * this.naturalH * effScale;
      const color = this.getColor(t);
      const isFound = this.foundIds.has(t.id);
      const isHint = this.hintTargetId === t.id && !isFound;
      const isSelected = this.selectedTargetId === t.id;

      if (this.options.editMode) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = isSelected ? 'rgba(15, 118, 110, 0.22)' : 'rgba(255, 255, 255, 0.14)';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(minStroke * 1.4, (isSelected ? 6 : 4) * strokeUnit);
        ctx.setLineDash([]);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(minStroke, (isSelected ? 4 : 3) * strokeUnit);
        if (!isSelected) ctx.setLineDash([Math.max(4, 8 * strokeUnit), Math.max(3, 5 * strokeUnit)]);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(3 * this.dpr, 5 * strokeUnit), 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.2 * this.dpr, 2 * strokeUnit);
        ctx.stroke();

        const badgeX = cx + r * 0.7;
        const badgeY = cy - r * 0.7;
        const badgeR = Math.max(10 * this.dpr, 14 * strokeUnit);
        const label = String(idx + 1);
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.4 * this.dpr, 2.5 * strokeUnit);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold ${Math.round(badgeR * (label.length >= 2 ? 0.92 : 1.05))}px "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, badgeX, badgeY + 0.5 * this.dpr);
        continue;
      }

      if (isFound || this.showAllSolutions) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = isFound ? 'rgba(22, 163, 74, 0.14)' : 'rgba(249, 115, 22, 0.10)';
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(minStroke * 1.5, 6 * strokeUnit);
        ctx.setLineDash([]);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = isFound ? '#16A34A' : color;
        ctx.lineWidth = Math.max(minStroke, 3.5 * strokeUnit);
        ctx.stroke();

        const badgeX = cx + r * 0.72;
        const badgeY = cy - r * 0.72;
        const badgeR = Math.max(10 * this.dpr, 13 * strokeUnit);
        const label = isFound ? '✓' : String(idx + 1);
        ctx.beginPath();
        ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
        ctx.fillStyle = isFound ? '#16A34A' : color;
        ctx.fill();
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(1.4 * this.dpr, 2.5 * strokeUnit);
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = `bold ${Math.round(badgeR * (label.length >= 2 ? 0.92 : 1.05))}px "Segoe UI", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, badgeX, badgeY + 0.5 * this.dpr);
      } else if (isHint) {
        const phase = (now % 1400) / 1400;
        const wave = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
        const baseHr = Math.max(r * 2.5, this.naturalH * 0.08 * effScale);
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
    setTimeout(() => rip.remove(), 520);
  }

  _handleSceneClick(clientX, clientY) {
    const coords = this._clientToNormalized(clientX, clientY);
    if (!coords) return;
    const { nx, ny } = coords;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return;

    if (this.options.editMode) {
      if (this.addMode && this.options.onEditorClick) {
        this.options.onEditorClick(nx, ny);
      }
      return;
    }

    const px = nx * this.naturalW;
    const py = ny * this.naturalH;
    let bestTarget = null;
    let bestDist = Infinity;

    for (const t of this.targets) {
      if (this.foundIds.has(t.id)) continue;
      const dx = px - t.x * this.naturalW;
      const dy = py - t.y * this.naturalH;
      const dist = Math.hypot(dx, dy);
      const hitRadius = t.radius * this.naturalH * 1.15;
      if (dist <= hitRadius && dist < bestDist) {
        bestDist = dist;
        bestTarget = t;
      }
    }

    if (bestTarget && this.options.onTargetHit) {
      this.options.onTargetHit(bestTarget);
    } else {
      this._spawnMissRipple(clientX, clientY);
      if (this.options.onMiss) this.options.onMiss(nx, ny);
    }
  }

  _hitTestEditorTarget(clientX, clientY) {
    const coords = this._clientToNormalized(clientX, clientY);
    if (!coords) return null;
    const px = coords.nx * this.naturalW;
    const py = coords.ny * this.naturalH;
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i];
      const hitR = Math.max(t.radius * this.naturalH, 18 / this.scale);
      const dist = Math.hypot(px - t.x * this.naturalW, py - t.y * this.naturalH);
      if (dist <= hitR) return t;
    }
    return null;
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
      this._syncViewportMetrics(true);
      const factor = this.scale < this.initialScale * 1.6 ? 2.4 : this.initialScale / this.scale;
      this.zoomBy(factor, e.clientX - this.viewLeft, e.clientY - this.viewTop);
    });

    this.container.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this._flyAnim = null;
      this._inertiaActive = false;
      this._vx = 0;
      this._vy = 0;
      this._syncViewportMetrics(true);
      if (this.viewW <= 0 || this.viewH <= 0) this._syncViewportMetrics(false);

      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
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
    document.addEventListener('fullscreenchange', () => {
      this.handleResize();
      requestAnimationFrame(() => this.handleResize());
    });
  }
}
