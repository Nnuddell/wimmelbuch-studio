function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderStars(count) {
  const n = Math.max(0, Math.min(5, Math.round(Number(count) || 0)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

export function getShelfPlaqueTitle(season, seasonTitle = '') {
  const s = Number(season) || 1;
  const clean = String(seasonTitle || '').trim();
  if (clean) return clean;
  if (s === 1) return 'Staffel 1 · Epochen';
  if (s === 2) return 'Staffel 2 · Gaming';
  if (s === 99) return '3D-Prototyp (DEV)';
  return `Staffel ${s}`;
}

export function groupBooksIntoShelfTiers(books = []) {
  const list = Array.isArray(books) ? books : [];
  const map = new Map();
  for (const b of list) {
    if (!b || !b.id) continue;
    const season = Number.isFinite(Number(b.season)) ? Number(b.season) : 1;
    if (!map.has(season)) {
      map.set(season, {
        season,
        title: getShelfPlaqueTitle(season, b.seasonTitle),
        books: []
      });
    }
    const bucket = map.get(season);
    if (!bucket.title && b.seasonTitle) {
      bucket.title = getShelfPlaqueTitle(season, b.seasonTitle);
    }
    bucket.books.push(b);
  }
  const tiers = [...map.values()].sort((a, b) => a.season - b.season);
  for (const tier of tiers) {
    tier.books.sort((a, b) => {
      const ao = Number.isFinite(Number(a.order)) ? Number(a.order) : 99;
      const bo = Number.isFinite(Number(b.order)) ? Number(b.order) : 99;
      return ao - bo || String(a.id).localeCompare(String(b.id), 'de');
    });
  }
  return tiers;
}

export function getBookSpineWidthPx(sceneCount = 1) {
  const n = Math.max(1, Number(sceneCount) || 1);
  return Math.max(68, Math.min(86, 62 + n * 3));
}

export function buildBookSpreads(config, { bossScene = null, bossUnlocked = false } = {}) {
  const mainScenes = (Array.isArray(config?.scenes) ? config.scenes : []).filter((s) => !s?.secretBonus);
  const spreads = [
    { type: 'cover', label: 'Cover' },
    { type: 'intro', label: 'Gäste' }
  ];
  mainScenes.forEach((scene, idx) => {
    spreads.push({
      type: 'scene',
      sceneIndex: idx,
      scene,
      label: String(idx + 1)
    });
  });
  if (bossScene) {
    spreads.push({
      type: 'boss',
      scene: bossScene,
      unlocked: Boolean(bossUnlocked),
      label: 'Boss'
    });
  }
  return spreads;
}

export function clampSpreadIndex(index, spreadsLength) {
  const len = Math.max(1, Number(spreadsLength) || 1);
  const n = Math.round(Number(index) || 0);
  return Math.max(0, Math.min(len - 1, n));
}

export function getInitialSpreadForBook(spreads, { openDirectlyToSpread = false, resumeSceneIdx = 0 } = {}) {
  if (!Array.isArray(spreads) || spreads.length === 0) return 0;
  if (!openDirectlyToSpread) return 0;
  if (Number.isInteger(resumeSceneIdx) && resumeSceneIdx >= 0) {
    const matchIdx = spreads.findIndex((sp) => sp.type === 'scene' && sp.sceneIndex === resumeSceneIdx);
    if (matchIdx >= 0) return matchIdx;
  }
  return Math.min(1, spreads.length - 1);
}

export function isDarkPaperColor(hex) {
  const raw = String(hex || '').trim().replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(raw)) return false;
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 110;
}

function getShelfPropSvg(season) {
  const s = Number(season) || 1;
  if (s === 2) {
    // Golden ?-cube bookend + retro gamepad silhouette
    return `
      <svg class="shelf-prop-svg" viewBox="0 0 92 78" aria-hidden="true">
        <defs>
          <linearGradient id="wb-qbox" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fde047"/>
            <stop offset="100%" stop-color="#d97706"/>
          </linearGradient>
        </defs>
        <rect x="6" y="24" width="44" height="48" rx="7" fill="url(#wb-qbox)" stroke="#78350f" stroke-width="2.5"/>
        <circle cx="13" cy="31" r="2.2" fill="#78350f"/>
        <circle cx="43" cy="31" r="2.2" fill="#78350f"/>
        <circle cx="13" cy="65" r="2.2" fill="#78350f"/>
        <circle cx="43" cy="65" r="2.2" fill="#78350f"/>
        <text x="28" y="57" text-anchor="middle" font-family="Georgia,serif" font-size="28" font-weight="900" fill="#fffbeb" stroke="#78350f" stroke-width="2" paint-order="stroke">?</text>
        <rect x="54" y="49" width="34" height="21" rx="10" fill="#334155" stroke="#0f172a" stroke-width="2"/>
        <path d="M63 59.5h7M66.5 56v7" stroke="#e2e8f0" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="77" cy="57" r="2.2" fill="#ef4444"/>
        <circle cx="81" cy="61.5" r="2.2" fill="#22c55e"/>
      </svg>`;
  }
  if (s >= 99) {
    // 3D wireframe cube trophy
    return `
      <svg class="shelf-prop-svg" viewBox="0 0 80 78" aria-hidden="true">
        <polygon points="40,12 68,27 68,57 40,72 12,57 12,27" fill="rgba(56,189,248,0.18)" stroke="#38bdf8" stroke-width="2.4" stroke-linejoin="round"/>
        <polyline points="12,27 40,42 68,27" fill="none" stroke="#7dd3fc" stroke-width="2.2"/>
        <line x1="40" y1="42" x2="40" y2="72" stroke="#7dd3fc" stroke-width="2.2"/>
        <circle cx="40" cy="42" r="4.5" fill="#fbbf24"/>
      </svg>`;
  }
  // Season 1: Yellow thermos flask + brass magnifying glass
  return `
    <svg class="shelf-prop-svg" viewBox="0 0 96 86" aria-hidden="true">
      <defs>
        <linearGradient id="wb-thermos" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#facc15"/>
          <stop offset="55%" stop-color="#fde047"/>
          <stop offset="100%" stop-color="#ca8a04"/>
        </linearGradient>
      </defs>
      <rect x="20" y="9" width="16" height="8" rx="3" fill="#1e293b"/>
      <rect x="15" y="16" width="26" height="10" rx="3" fill="#334155"/>
      <rect x="14" y="25" width="28" height="55" rx="7" fill="url(#wb-thermos)" stroke="#713f12" stroke-width="2"/>
      <path d="M28 42l8 15H20z" fill="#1e293b"/>
      <text x="28" y="55" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="900" fill="#fde047">!</text>
      <circle cx="67" cy="46" r="16" fill="rgba(186,230,253,0.34)" stroke="#d97706" stroke-width="4.5"/>
      <path d="M58 39a10 10 0 0 1 11-3" stroke="rgba(255,255,255,0.75)" stroke-width="2.5" stroke-linecap="round" fill="none"/>
      <line x1="78" y1="58" x2="90" y2="75" stroke="#92400e" stroke-width="6.5" stroke-linecap="round"/>
      <line x1="78" y1="58" x2="90" y2="75" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="1 24"/>
    </svg>`;
}

export function createBookshelfBootController({
  durationMs = 2650,
  reducedMotion = false,
  instant = false
} = {}) {
  let completed = Boolean(instant || reducedMotion);
  let running = false;
  let rafId = null;
  let timerId = null;
  let finishCb = null;

  function settle(cabinetEl, bootBarEl, fillEl, pctEl) {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    running = false;
    completed = true;
    cabinetEl?.classList.remove('is-booting');
    cabinetEl?.classList.add('is-ready');
    if (fillEl) fillEl.style.width = '100%';
    if (pctEl) pctEl.textContent = '100%';
    bootBarEl?.classList.add('is-done');
    if (bootBarEl) {
      setTimeout(() => {
        bootBarEl.classList.add('hidden');
      }, 280);
    }
    const cb = finishCb;
    finishCb = null;
    cb?.();
  }

  return {
    hasCompleted() {
      return completed;
    },
    isRunning() {
      return running;
    },
    start({ cabinetEl, bootBarEl, fillEl, pctEl, onComplete } = {}) {
      if (completed) {
        cabinetEl?.classList.remove('is-booting');
        cabinetEl?.classList.add('is-ready');
        bootBarEl?.classList.add('hidden');
        onComplete?.();
        return;
      }
      if (running) return;
      running = true;
      finishCb = onComplete || null;
      cabinetEl?.classList.remove('is-ready');
      cabinetEl?.classList.add('is-booting');
      bootBarEl?.classList.remove('hidden', 'is-done');

      const startedAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      const tick = () => {
        if (!running) return;
        const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        const t = Math.max(0, Math.min(1, (now - startedAt) / durationMs));
        const eased = 1 - Math.pow(1 - t, 2.2);
        const pct = Math.round(eased * 100);
        if (fillEl) fillEl.style.width = `${pct}%`;
        if (pctEl) pctEl.textContent = `${pct}%`;
        if (t >= 1) {
          settle(cabinetEl, bootBarEl, fillEl, pctEl);
          return;
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      timerId = setTimeout(() => {
        if (running) settle(cabinetEl, bootBarEl, fillEl, pctEl);
      }, durationMs + 160);
    },
    skip({ cabinetEl, bootBarEl, fillEl, pctEl } = {}) {
      if (!running && completed) return;
      settle(cabinetEl, bootBarEl, fillEl, pctEl);
    }
  };
}

export function renderBookshelfCabinet(tiersEl, {
  books = [],
  activeBookId = '',
  unlockMap = {},
  getBookProgress = () => ({ found: 0, total: 0, pct: 0, isComplete: false }),
  hasBookUpdate = () => false,
  onSelectBook = () => {},
  onLockedTap = () => {}
} = {}) {
  if (!tiersEl) return;
  const tiers = groupBooksIntoShelfTiers(books);
  tiersEl.innerHTML = '';

  let spineGlobalIdx = 0;
  tiers.forEach((tier, tierIdx) => {
    const tierEl = document.createElement('section');
    tierEl.className = 'shelf-tier';
    tierEl.dataset.season = String(tier.season);
    tierEl.style.setProperty('--tier-idx', String(tierIdx));
    tierEl.setAttribute('aria-label', tier.title);

    const unlockedInTier = tier.books.filter((b) => unlockMap[b.id]?.unlocked !== false).length;
    const plaque = document.createElement('div');
    plaque.className = 'shelf-plaque';
    plaque.innerHTML = `
      <span class="shelf-plaque-rivet" aria-hidden="true"></span>
      <span class="shelf-plaque-title">${esc(tier.title)}</span>
      <span class="shelf-plaque-meta">${unlockedInTier}/${tier.books.length} offen</span>
      <span class="shelf-plaque-rivet" aria-hidden="true"></span>
    `;
    tierEl.appendChild(plaque);

    const bay = document.createElement('div');
    bay.className = 'shelf-bay';

    const booksRow = document.createElement('div');
    booksRow.className = 'shelf-books-row';
    booksRow.setAttribute('role', 'list');

    tier.books.forEach((b) => {
      const unlockInfo = unlockMap[b.id] || { unlocked: true };
      const isLocked = unlockInfo.unlocked === false;
      const isActive = b.id === activeBookId;
      const prog = getBookProgress(b);
      const isUpdated = !isLocked && Boolean(hasBookUpdate(b));
      const spineW = getBookSpineWidthPx(b.sceneCount || b.scenes?.length || 1);
      const primary = b.primaryColor || '#881337';
      const accent = b.accentColor || '#D97706';
      const spineTitle = b.spineTitle || b.title || b.id;
      const spineTag = b.spineTag || (b.isTutorial ? 'TUTORIAL' : b.devOnly ? 'DEV' : '');
      const statusText = isLocked
        ? 'gesperrt'
        : `${prog.found}/${prog.total}`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `book-spine${isActive ? ' is-active' : ''}${isLocked ? ' is-locked' : ''}${prog.isComplete && !isLocked ? ' is-done' : ''}${isUpdated ? ' has-update' : ''}`;
      btn.dataset.bookId = b.id;
      btn.dataset.locked = isLocked ? 'true' : 'false';
      btn.style.setProperty('--spine-primary', primary);
      btn.style.setProperty('--spine-accent', accent);
      btn.style.setProperty('--spine-w', `${spineW}px`);
      btn.style.setProperty('--spine-idx', String(spineGlobalIdx++));
      btn.setAttribute('role', 'listitem');
      btn.setAttribute('aria-label', `${b.title || b.id}${isLocked ? ' (gesperrt)' : `, ${prog.found} von ${prog.total} gefunden`}`);
      btn.title = isLocked
        ? `${b.title || b.id} — gesperrt`
        : `${b.title || b.id} (${prog.found}/${prog.total})`;

      btn.innerHTML = `
        <span class="book-spine-sheen" aria-hidden="true"></span>
        ${isUpdated ? '<span class="book-spine-ribbon" aria-label="Aktualisiert">✨ NEU</span>' : ''}
        <span class="book-spine-band book-spine-band-top" aria-hidden="true"></span>
        ${spineTag ? `<span class="book-spine-tag">${esc(spineTag)}</span>` : ''}
        <span class="book-spine-title">${esc(spineTitle)}</span>
        <span class="book-spine-band book-spine-band-bot" aria-hidden="true"></span>
        <span class="book-spine-foot">
          ${isLocked
            ? '<span class="book-spine-lock" aria-hidden="true">🔒</span>'
            : prog.isComplete
              ? '<span class="book-spine-check" aria-hidden="true">✓</span>'
              : `<span class="book-spine-prog-bar"><span style="width:${prog.pct}%"></span></span><span class="book-spine-prog-txt">${esc(statusText)}</span>`}
        </span>
        ${isLocked ? '<span class="book-spine-strap" aria-hidden="true"></span>' : ''}
      `;

      btn.addEventListener('click', () => {
        if (isLocked) {
          btn.classList.remove('is-shake');
          void btn.offsetWidth;
          btn.classList.add('is-shake');
          onLockedTap(b, unlockInfo);
          return;
        }
        onSelectBook(b, btn);
      });
      booksRow.appendChild(btn);
    });

    bay.appendChild(booksRow);

    const propWrap = document.createElement('div');
    propWrap.className = 'shelf-prop';
    propWrap.setAttribute('aria-hidden', 'true');
    propWrap.innerHTML = getShelfPropSvg(tier.season);
    bay.appendChild(propWrap);

    tierEl.appendChild(bay);

    const plank = document.createElement('div');
    plank.className = 'shelf-plank';
    plank.setAttribute('aria-hidden', 'true');
    tierEl.appendChild(plank);

    tiersEl.appendChild(tierEl);
  });
}

export function renderBookReaderContent({
  stageEl,
  config,
  spreads,
  spreadIdx,
  foundByScene = {},
  badgesByScene = {},
  selectedCharId = null,
  qaReviewed = {},
  qaEnabled = false,
  getReviewKey = null,
  bossUnlocked = false,
  bossVictorious = false,
  bossBestText = '',
  resumeInfo = null,
  assetUrl = (p) => p,
  onOpenSpread = () => {},
  onClose = () => {},
  onOpenScene = () => {},
  onSelectChar = () => {},
  onThermosTap = () => {},
  onStartBoss = () => {},
  onReplayBossIntro = () => {},
  onShowBossCert = () => {}
} = {}) {
  if (!stageEl || !config || !Array.isArray(spreads) || !spreads.length) return;
  const idx = clampSpreadIndex(spreadIdx, spreads.length);
  const spread = spreads[idx];
  const primary = config.theme?.primaryColor || '#881337';
  const accent = config.theme?.accentColor || '#D97706';
  const darkPaper = isDarkPaperColor(config.theme?.paperColor);
  const totalMain = (config.scenes || []).filter((s) => !s?.secretBonus).reduce((acc, s) => acc + (s.targets?.length || 0), 0);
  const foundMain = (config.scenes || []).filter((s) => !s?.secretBonus).reduce((acc, s) => {
    const fSet = new Set(foundByScene[s.id] || []);
    return acc + (s.targets || []).filter((t) => fSet.has(t.id)).length;
  }, 0);
  const totalPct = totalMain > 0 ? Math.round((foundMain / totalMain) * 100) : 0;

  stageEl.style.setProperty('--book-primary', primary);
  stageEl.style.setProperty('--book-accent', accent);
  stageEl.classList.toggle('is-dark-paper', darkPaper);
  stageEl.classList.toggle('is-cover-view', spread.type === 'cover');

  const coverWrap = stageEl.querySelector('#book-cover-panel');
  const spreadWrap = stageEl.querySelector('#book-spread-wrap');
  const leftPage = stageEl.querySelector('#book-page-left');
  const rightPage = stageEl.querySelector('#book-page-right');
  const prevBtn = stageEl.querySelector('#btn-book-prev-page');
  const nextBtn = stageEl.querySelector('#btn-book-next-page');
  const stripEl = stageEl.querySelector('#book-page-strip');
  const counterEl = stageEl.querySelector('#book-page-counter');
  const titleBarEl = stageEl.querySelector('#book-reader-title');

  if (titleBarEl) titleBarEl.textContent = config.meta?.title || 'Buch';
  if (counterEl) counterEl.textContent = spread.type === 'cover' ? 'Cover' : `${idx} / ${spreads.length - 1}`;
  if (prevBtn) prevBtn.disabled = idx <= 0;
  if (nextBtn) nextBtn.disabled = idx >= spreads.length - 1;

  if (spread.type === 'cover') {
    coverWrap?.classList.remove('hidden');
    spreadWrap?.classList.add('hidden');
    if (coverWrap) {
      const coverSrc = assetUrl(config.cover?.image || '');
      coverWrap.innerHTML = `
        <button type="button" class="book-hardcover-card${config.cover?.layout === 'spread-wrap' ? ' is-spread-wrap' : ''}" id="btn-book-open-cover" aria-label="Buch aufschlagen">
          ${coverSrc ? `<img class="book-hardcover-img" src="${esc(coverSrc)}" alt="${esc(config.meta?.title || 'Cover')}">` : ''}
          <span class="book-hardcover-scrim" aria-hidden="true"></span>
          <span class="book-hardcover-badge">${esc(config.cover?.badgeText || '')}</span>
          <span class="book-hardcover-copy">
            <span class="book-hardcover-author">${esc(config.meta?.author || 'Wimmelbuch Studio')}</span>
            <strong class="book-hardcover-title">${esc(config.meta?.title || '')}</strong>
            <span class="book-hardcover-sub">${esc(config.meta?.subtitle || '')}</span>
            <span class="book-hardcover-prog">
              <span class="book-hardcover-prog-track"><span style="width:${totalPct}%"></span></span>
              <span>${foundMain} / ${totalMain} gefunden (${totalPct}%)</span>
            </span>
            <span class="book-hardcover-cta">📖 Buch aufschlagen →</span>
          </span>
          <span class="book-hardcover-edge" aria-hidden="true"></span>
        </button>
      `;
      coverWrap.querySelector('#btn-book-open-cover')?.addEventListener('click', () => {
        onOpenSpread(Math.min(1, spreads.length - 1), 'forward');
      });
    }
  } else {
    coverWrap?.classList.add('hidden');
    spreadWrap?.classList.remove('hidden');

    if (spread.type === 'intro' && leftPage && rightPage) {
      const resumeLabel = resumeInfo?.allDone
        ? '🔍 Nochmal erkunden'
        : resumeInfo?.anyFound
          ? `🔍 Weiter in Welt ${resumeInfo.idx + 1}`
          : '🔍 Erste Welt öffnen';
      leftPage.innerHTML = `
        <div class="book-page-inner book-page-intro">
          <span class="book-page-eyebrow">${esc(config.meta?.author || 'Wimmelbuch Studio')}</span>
          <h2 class="book-page-title">${esc(config.meta?.title || '')}</h2>
          <p class="book-page-sub">${esc(config.meta?.subtitle || '')}</p>
          ${config.meta?.dedication ? `<blockquote class="book-page-quote">„${esc(config.meta.dedication)}“</blockquote>` : ''}
          <div class="book-page-rules">
            <strong>${esc(config.intro?.rulesTitle || 'So spielst du:')}</strong>
            <p>${config.intro?.rules || ''}</p>
          </div>
          <div class="book-page-prog-block">
            <div class="book-page-prog-track"><div style="width:${totalPct}%"></div></div>
            <span>${foundMain} / ${totalMain} Suchziele gefunden (${totalPct}%)</span>
          </div>
          <div class="book-page-actions">
            <button type="button" class="btn-primary book-open-scene-btn" id="btn-book-start-resume">${esc(resumeLabel)}</button>
            <button type="button" class="btn-ghost btn-xs" id="btn-book-browse-worlds">Welten durchblättern ›</button>
          </div>
          <span class="book-folio book-folio-left">I</span>
        </div>
      `;
      leftPage.querySelector('#btn-book-start-resume')?.addEventListener('click', () => {
        onOpenScene(resumeInfo?.idx ?? 0);
      });
      leftPage.querySelector('#btn-book-browse-worlds')?.addEventListener('click', () => {
        const firstSceneSpread = spreads.findIndex((s) => s.type === 'scene');
        if (firstSceneSpread >= 0) onOpenSpread(firstSceneSpread, 'forward');
      });

      const chars = Array.isArray(config.characters) ? config.characters : [];
      const activeChar = chars.find((c) => c.id === selectedCharId) || null;
      rightPage.innerHTML = `
        <div class="book-page-inner book-page-guests">
          <span class="book-page-eyebrow">Steckbriefe</span>
          <h3 class="book-page-heading">Stammgäste</h3>
          <p class="book-page-hint">Tippe eine Figur an für ihren Steckbrief.</p>
          <div class="book-chars-grid">
            ${chars.map((ch) => `
              <button type="button" class="book-char-btn${ch.id === selectedCharId ? ' is-selected' : ''}" data-char-id="${esc(ch.id)}">
                <span class="book-char-avatar" style="border-color:${esc(ch.markerColor || '#F97316')}">
                  <img src="${esc(assetUrl(ch.avatar || ''))}" alt="${esc(ch.name)}">
                </span>
                <span class="book-char-name">${esc(ch.name)}</span>
              </button>
            `).join('')}
          </div>
          <div class="book-char-detail${activeChar ? '' : ' is-empty'}">
            ${activeChar ? `
              <span class="book-char-role">${esc(activeChar.shortLabel || 'Figur')}</span>
              <strong>${esc(activeChar.name)}</strong>
              <p>${esc(activeChar.description || '')}</p>
            ` : '<span>Wähle oben eine Figur aus, um mehr zu erfahren.</span>'}
          </div>
          <span class="book-folio book-folio-right">II</span>
        </div>
      `;
      rightPage.querySelectorAll('.book-char-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.charId || '';
          if (id === 'thermos') onThermosTap();
          onSelectChar(id);
        });
      });
    } else if (spread.type === 'scene' && leftPage && rightPage) {
      const sc = spread.scene;
      const targets = sc.targets || [];
      const foundSet = new Set(foundByScene[sc.id] || []);
      const foundCnt = targets.filter((t) => foundSet.has(t.id)).length;
      const pct = targets.length > 0 ? Math.round((foundCnt / targets.length) * 100) : 0;
      const done = targets.length > 0 && foundCnt === targets.length;
      const badgeState = badgesByScene[sc.id] || '';
      const qaKey = getReviewKey ? getReviewKey(sc.id) : '';
      const qaDone = Boolean(qaEnabled && qaKey && qaReviewed[qaKey]);
      const imgSrc = assetUrl(sc.thumb || sc.image || '');

      leftPage.innerHTML = `
        <div class="book-page-inner book-page-scene-text">
          <div class="book-scene-top-tags">
            <span class="chapter-pill">Welt ${spread.sceneIndex + 1}</span>
            ${badgeState === 'new' ? '<span class="scene-update-badge is-new">NEU</span>' : badgeState === 'updated' ? '<span class="scene-update-badge is-updated">AKTUALISIERT</span>' : ''}
            ${qaDone ? '<span class="scene-qa-badge">✓ QA</span>' : ''}
          </div>
          <h2 class="book-page-title">${esc(sc.title || sc.id)}</h2>
          <div class="book-scene-tags">
            <span class="meta-tag">${esc(sc.world || 'Welt')}</span>
            <span class="meta-tag meta-tag-soft">${esc(sc.style || 'Wimmelbild')}</span>
          </div>
          <div class="book-scene-stars">
            <span class="stars">${renderStars(sc.difficulty)}</span>
            <span>${esc(String(sc.difficultyLabel || '').replace(/^[★☆\s]+/, ''))}</span>
          </div>
          <p class="book-scene-story">${esc(sc.story || '')}</p>
          <div class="book-page-prog-block">
            <div class="book-page-prog-track"><div style="width:${pct}%"></div></div>
            <span>${done ? '✓ Komplett! ' : ''}${foundCnt} / ${targets.length} gefunden</span>
          </div>
          <div class="book-page-actions">
            <button type="button" class="btn-primary book-open-scene-btn" id="btn-book-play-scene">🔍 Diese Welt öffnen</button>
          </div>
          <span class="book-folio book-folio-left">${spread.sceneIndex * 2 + 1}</span>
        </div>
      `;
      leftPage.querySelector('#btn-book-play-scene')?.addEventListener('click', () => {
        onOpenScene(spread.sceneIndex);
      });

      rightPage.innerHTML = `
        <div class="book-page-inner book-page-scene-art">
          <button type="button" class="book-art-frame" id="btn-book-art-open" aria-label="Welt ${esc(sc.title || '')} öffnen">
            ${imgSrc ? `<img src="${esc(imgSrc)}" alt="${esc(sc.title || sc.id)}" loading="lazy">` : ''}
            <span class="book-art-ribbon">${done ? '✓ Komplett' : `${foundCnt} / ${targets.length}`}</span>
          </button>
          <span class="book-art-caption">🔍 Tippen zum Suchen</span>
          <span class="book-folio book-folio-right">${spread.sceneIndex * 2 + 2}</span>
        </div>
      `;
      rightPage.querySelector('#btn-book-art-open')?.addEventListener('click', () => {
        onOpenScene(spread.sceneIndex);
      });
    } else if (spread.type === 'boss' && leftPage && rightPage) {
      const sc = spread.scene;
      const thumbSrc = sc?.thumb ? assetUrl(sc.thumb) : '';
      leftPage.innerHTML = `
        <div class="book-page-inner book-page-boss-text">
          <span class="book-page-eyebrow">${bossUnlocked ? '⚡ Freigeschaltet' : '🔒 Versiegelte Akte'}</span>
          <h2 class="book-page-title">${bossUnlocked ? esc(sc.title || 'MECHA-TAUBE 4700') : 'Geheime Bonus-Welt'}</h2>
          <p class="book-scene-story">${bossUnlocked
            ? esc(sc.subtitle || 'Plot-Twist aus der Thermoskanne · 3-Phasen-Bosskampf')
            : 'Irgendwo zwischen den Stammgästen dieses Buches versteckt sich ein seltsames Artefakt. Tippe fünfmal hartnäckig auf die Thermoskanne…'}</p>
          ${bossUnlocked && bossBestText ? `<span class="secret-boss-record">🏆 Bestzeit: ${esc(bossBestText)}</span>` : ''}
          <div class="book-page-actions">
            ${bossUnlocked ? `
              <button type="button" class="btn-primary book-open-scene-btn" id="btn-book-boss-start">⚔️ Bosskampf starten</button>
              <button type="button" class="btn-secondary btn-xs" id="btn-book-boss-intro">🌀 Intro abspielen</button>
              ${bossVictorious ? '<button type="button" class="btn-ghost btn-xs" id="btn-book-boss-cert">📜 Urkunde</button>' : ''}
            ` : '<button type="button" class="btn-ghost btn-xs" id="btn-book-go-guests">‹ Zu den Stammgästen</button>'}
          </div>
          <span class="book-folio book-folio-left">★</span>
        </div>
      `;
      leftPage.querySelector('#btn-book-boss-start')?.addEventListener('click', () => onStartBoss());
      leftPage.querySelector('#btn-book-boss-intro')?.addEventListener('click', () => onReplayBossIntro());
      leftPage.querySelector('#btn-book-boss-cert')?.addEventListener('click', () => onShowBossCert());
      leftPage.querySelector('#btn-book-go-guests')?.addEventListener('click', () => onOpenSpread(1, 'backward'));

      rightPage.innerHTML = `
        <div class="book-page-inner book-page-scene-art">
          ${bossUnlocked && thumbSrc
            ? `<button type="button" class="book-art-frame is-boss" id="btn-book-boss-art"><img src="${esc(thumbSrc)}" alt="Endboss"><span class="book-art-play-hint">⚔️ Arena betreten</span></button>`
            : '<div class="book-boss-seal" aria-hidden="true"><span>🔒</span><small>GEHEIM</small></div>'}
          <span class="book-folio book-folio-right">Ω</span>
        </div>
      `;
      rightPage.querySelector('#btn-book-boss-art')?.addEventListener('click', () => onStartBoss());
    }
  }

  if (stripEl) {
    stripEl.innerHTML = '';
    spreads.forEach((sp, i) => {
      let done = false;
      if (sp.type === 'scene' && sp.scene) {
        const fSet = new Set(foundByScene[sp.scene.id] || []);
        done = sp.scene.targets?.length > 0 && sp.scene.targets.every((t) => fSet.has(t.id));
      }
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = `book-page-dot${i === idx ? ' is-active' : ''}${done ? ' is-done' : ''}${sp.type === 'boss' ? ' is-boss' : ''}`;
      tab.textContent = sp.type === 'boss' ? (bossUnlocked ? '⚡' : '🔒') : done ? `${sp.label}✓` : sp.label;
      tab.title = sp.type === 'scene' ? (sp.scene?.title || sp.label) : sp.label;
      tab.setAttribute('aria-current', i === idx ? 'page' : 'false');
      tab.addEventListener('click', () => {
        if (i === idx) return;
        onOpenSpread(i, i > idx ? 'forward' : 'backward');
      });
      stripEl.appendChild(tab);
    });
  }

  const closeBtn = stageEl.querySelector('#btn-close-book-reader');
  if (closeBtn) closeBtn.onclick = () => onClose();
}

export function triggerBookPageTurnFx(stageEl, direction = 'forward') {
  if (!stageEl) return;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
    return;
  }
  const leaf = stageEl.querySelector('#book-turn-leaf');
  if (!leaf) return;
  leaf.classList.remove('is-turning-forward', 'is-turning-backward');
  void leaf.offsetWidth;
  leaf.classList.add(direction === 'backward' ? 'is-turning-backward' : 'is-turning-forward');
  window.setTimeout(() => {
    leaf.classList.remove('is-turning-forward', 'is-turning-backward');
  }, 460);
}
