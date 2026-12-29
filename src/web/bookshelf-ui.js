import { escapeHtml as esc, renderAllowedBoldHtml } from './utils/html.js';

function renderStars(count) {
  const n = Math.max(0, Math.min(5, Math.round(Number(count) || 0)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

export function getShelfPlaqueTitle(season, seasonTitle = '') {
  const s = Number(season) || 1;
  const clean = String(seasonTitle || '').trim();
  if (clean) return clean;
  if (s === 1) return 'Staffel I · Die Bademantel-Akten';
  if (s === 2) return 'Staffel II · Die Glitch-Akten';
  if (s === 99) return 'Werkstatt · 3D-Archiv (DEV)';
  return `Staffel ${s}`;
}

export function getSeasonSpineMural(season) {
  const s = Number(season) || 1;
  if (s === 1) {
    return { image: './assets/shelf/season1-spines.webp', totalSlots: 3 };
  }
  if (s === 2) {
    return { image: './assets/shelf/season2-spines.webp', totalSlots: 3 };
  }
  return null;
}

export function computeSpineMuralSlices(books = [], { totalSlots = 3 } = {}) {
  const list = Array.isArray(books) ? books : [];
  const slots = Math.max(1, Number(totalSlots) || 1, list.length);
  return list.map((_, idx) => ({
    slotIndex: idx,
    totalSlots: slots,
    bgSizeX: slots * 100,
    bgPosX: slots > 1 ? Number(((idx / (slots - 1)) * 100).toFixed(4)) : 0
  }));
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

export const BOOKSHELF_COVER_RECTS = {
  desktop: {
    imageAspect: 16 / 9,
    left: 0.3289,
    right: 0.6703,
    top: 0.1222,
    bottomPlank: 0.8333,
    legsBottom: 0.9167
  },
  mobile: {
    imageAspect: 9 / 16,
    left: 0.1333,
    right: 0.8653,
    top: 0.2453,
    bottomPlank: 0.722,
    legsBottom: 0.7813
  }
};

export function computeBookshelfCoverLayout({
  viewportW = 1280,
  viewportH = 720,
  minWidthPx = 286,
  isDevChannel = false
} = {}) {
  const vw = Math.max(1, Number(viewportW) || 1280);
  const vh = Math.max(1, Number(viewportH) || 720);
  if (vh <= 540) {
    const rect = BOOKSHELF_COVER_RECTS.desktop;
    const renderW = vw / vh > rect.imageAspect ? vw : vh * rect.imageAspect;
    const rawW = (rect.right - rect.left) * renderW;
    const width = Math.round(Math.max(Math.min(minWidthPx, vw - 16), Math.min(340, Math.min(vw - 16, rawW))));
    const left = Math.round(Math.max(8, (vw - width) / 2));
    return { useCoverLock: false, variant: 'landscape-compact', left, top: 0, width, height: vh, legHeight: 24 };
  }
  const isPortrait = vh > vw;
  const variant = isPortrait ? 'mobile' : 'desktop';
  const rect = BOOKSHELF_COVER_RECTS[variant];
  const vpAspect = vw / vh;

  let renderW = vw;
  let renderH = vh;
  if (vpAspect > rect.imageAspect) {
    renderW = vw;
    renderH = vw / rect.imageAspect;
  } else {
    renderH = vh;
    renderW = vh * rect.imageAspect;
  }
  const offsetX = (vw - renderW) / 2;
  const offsetY = (vh - renderH) / 2;

  const rawW = (rect.right - rect.left) * renderW;
  const rawTop = offsetY + rect.top * renderH;
  const rawBot = offsetY + rect.legsBottom * renderH;
  const rawPlankBot = offsetY + rect.bottomPlank * renderH;
  const rawH = rawBot - rawTop;
  const legFrac = (rect.legsBottom - rect.bottomPlank) / (rect.legsBottom - rect.top);

  const width = Math.round(Math.max(Math.min(minWidthPx, vw - 12), Math.min(vw - 12, rawW)));
  const minTop = isDevChannel ? 36 : 8;
  const top = Math.round(Math.max(minTop, Math.min(vh - 300, rawTop)));
  const maxHeight = Math.max(280, vh - top - 6);
  const height = Math.round(Math.max(280, Math.min(maxHeight, rawH)));
  const legHeight = Math.round(Math.max(18, Math.min(72, Math.max(rawBot - rawPlankBot, height * legFrac))));
  const left = Math.round(Math.max(6, Math.min(vw - width - 6, offsetX + rect.left * renderW - (width - rawW) / 2)));

  return { useCoverLock: true, variant, left, top, width, height, legHeight };
}

export function buildShelfTierSlots(books = [], { minTiers = 3 } = {}) {
  const realTiers = groupBooksIntoShelfTiers(books);
  const slots = realTiers.map((tier) => ({ ...tier, isEmpty: false }));
  const targetCount = Math.max(realTiers.length, Number(minTiers) || 3);
  while (slots.length < targetCount) {
    const slotIdx = slots.length;
    slots.push({
      season: -(slotIdx + 1),
      slotIdx,
      title: slotIdx === 1 ? 'Staffel II · Demnächst' : 'Sammlung',
      books: [],
      isEmpty: true
    });
  }
  return slots;
}

export function getBookSpineWidthPx(sceneCount = 1) {
  const n = Math.max(1, Number(sceneCount) || 1);
  return Math.max(42, Math.min(58, 40 + n * 2));
}

export function isSinglePageReaderViewport({ width = 1280, height = 720 } = {}) {
  const w = Number(width) || 1280;
  const h = Number(height) || 720;
  return h > w && w <= 760;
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

export function buildBookPages(config, { bossScene = null, bossUnlocked = false, singlePage = false } = {}) {
  if (!singlePage) {
    return buildBookSpreads(config, { bossScene, bossUnlocked });
  }
  const mainScenes = (Array.isArray(config?.scenes) ? config.scenes : []).filter((s) => !s?.secretBonus);
  const pages = [
    { type: 'cover', label: 'Cover' },
    { type: 'intro', label: 'Intro' },
    { type: 'guests', label: 'Gäste' }
  ];
  mainScenes.forEach((scene, idx) => {
    pages.push({
      type: 'scene',
      sceneIndex: idx,
      scene,
      label: String(idx + 1)
    });
  });
  if (bossScene) {
    pages.push({
      type: 'boss',
      scene: bossScene,
      unlocked: Boolean(bossUnlocked),
      label: 'Boss'
    });
  }
  return pages;
}

export function mapBookPageIndexOnModeChange(oldPages = [], oldIdx = 0, newPages = []) {
  if (!Array.isArray(newPages) || newPages.length === 0) return 0;
  const oldPage = Array.isArray(oldPages) ? oldPages[clampSpreadIndex(oldIdx, oldPages.length)] : null;
  if (!oldPage) return clampSpreadIndex(oldIdx, newPages.length);
  if (oldPage.type === 'cover') {
    const target = newPages.findIndex((p) => p.type === 'cover');
    return target >= 0 ? target : 0;
  }
  if (oldPage.type === 'guests') {
    const exact = newPages.findIndex((p) => p.type === 'guests');
    if (exact >= 0) return exact;
    const intro = newPages.findIndex((p) => p.type === 'intro');
    return intro >= 0 ? intro : Math.min(1, newPages.length - 1);
  }
  if (oldPage.type === 'intro') {
    const target = newPages.findIndex((p) => p.type === 'intro');
    return target >= 0 ? target : Math.min(1, newPages.length - 1);
  }
  if (oldPage.type === 'scene') {
    const target = newPages.findIndex((p) => p.type === 'scene' && p.sceneIndex === oldPage.sceneIndex);
    if (target >= 0) return target;
  }
  if (oldPage.type === 'boss') {
    const target = newPages.findIndex((p) => p.type === 'boss');
    if (target >= 0) return target;
  }
  return clampSpreadIndex(oldIdx, newPages.length);
}

export function getBookLockSvg() {
  return `<svg class="book-spine-lock-svg" viewBox="0 0 24 26" aria-hidden="true">
    <path class="lock-shackle" d="M7 12V8.2a5 5 0 0 1 10 0V12" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>
    <rect class="lock-body" x="4.5" y="11.5" width="15" height="11.5" rx="2.8" fill="currentColor"/>
    <circle cx="12" cy="16.4" r="1.5" fill="#1e150e"/>
    <path d="M12 17.6v2.3" stroke="#1e150e" stroke-width="1.4" stroke-linecap="round"/>
  </svg>`;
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
    // Golden ?-cube bookend + retro gamepad silhouette (flush to matte-black L-bracket)
    return `
      <svg class="shelf-prop-svg" viewBox="0 0 88 76" aria-hidden="true">
        <defs>
          <linearGradient id="wb-qbox" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f2d384"/>
            <stop offset="100%" stop-color="#b7832f"/>
          </linearGradient>
        </defs>
        <rect x="2" y="24" width="44" height="50" rx="5" fill="url(#wb-qbox)" stroke="#4f3618" stroke-width="1.4"/>
        <circle cx="9" cy="31" r="1.8" fill="#6b4a20"/>
        <circle cx="39" cy="31" r="1.8" fill="#6b4a20"/>
        <circle cx="9" cy="67" r="1.8" fill="#6b4a20"/>
        <circle cx="39" cy="67" r="1.8" fill="#6b4a20"/>
        <text x="24" y="58" text-anchor="middle" font-family="Georgia,serif" font-size="27" font-weight="800" fill="#faf5ec" stroke="#6b4a20" stroke-width="1.1" paint-order="stroke">?</text>
        <rect x="50" y="53" width="34" height="21" rx="10" fill="#2c2824" stroke="#181512" stroke-width="1.2"/>
        <path d="M59 63.5h6.5M62.2 60.3v6.4" stroke="#e8dfd1" stroke-width="2" stroke-linecap="round"/>
        <circle cx="73" cy="61" r="2" fill="#c25144"/>
        <circle cx="77" cy="65" r="2" fill="#5b8a67"/>
      </svg>`;
  }
  if (s >= 99) {
    // Minimal brushed-brass / cyan wireframe cube trophy (flush to bracket)
    return `
      <svg class="shelf-prop-svg" viewBox="0 0 68 76" aria-hidden="true">
        <polygon points="32,12 60,27 60,57 32,73 4,57 4,27" fill="rgba(125,211,252,0.16)" stroke="#7dd3fc" stroke-width="1.7" stroke-linejoin="round"/>
        <polyline points="4,27 32,42 60,27" fill="none" stroke="#bae6fd" stroke-width="1.5"/>
        <line x1="32" y1="42" x2="32" y2="73" stroke="#bae6fd" stroke-width="1.5"/>
        <circle cx="32" cy="42" r="4" fill="#d5ab59"/>
      </svg>`;
  }
  // Season 1: Warm mustard thermos flask + cream coffee cup + brass magnifier (flush to bracket)
  return `
    <svg class="shelf-prop-svg" viewBox="0 0 112 84" aria-hidden="true">
      <defs>
        <linearGradient id="wb-thermos" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#c99628"/>
          <stop offset="48%" stop-color="#ebd074"/>
          <stop offset="100%" stop-color="#a8791c"/>
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="16" height="8" rx="2.5" fill="#23201c" stroke="#181512" stroke-width="1.2"/>
      <rect x="3" y="15" width="26" height="10" rx="2.5" fill="#3a332b" stroke="#181512" stroke-width="1.2"/>
      <rect x="2" y="24" width="28" height="58" rx="5.5" fill="url(#wb-thermos)" stroke="#3d2c14" stroke-width="1.3"/>
      <path d="M16 42l8 15H8z" fill="#231c15"/>
      <text x="16" y="55" text-anchor="middle" font-family="Arial,sans-serif" font-size="11" font-weight="900" fill="#ebd074">!</text>
      <path d="M40 53c-2-5 2-7 0-12M47 52c-2-5 2-7 0-12" stroke="rgba(250,245,236,0.72)" stroke-width="1.8" stroke-linecap="round" fill="none"/>
      <path d="M56 61h5a5 5 0 0 1 0 10h-5" fill="none" stroke="#8a7a67" stroke-width="2"/>
      <rect x="35" y="56" width="22" height="26" rx="4" fill="#faf5ec" stroke="#8a7a67" stroke-width="1.3"/>
      <ellipse cx="46" cy="58" rx="8.5" ry="2.2" fill="#4f2f18"/>
      <circle cx="84" cy="49" r="15.5" fill="rgba(220,235,238,0.28)" stroke="#c79a44" stroke-width="3.6"/>
      <circle cx="84" cy="49" r="17.3" fill="none" stroke="#5b4320" stroke-width="1.1"/>
      <path d="M75 42a10 10 0 0 1 11-3" stroke="rgba(255,252,244,0.78)" stroke-width="2.1" stroke-linecap="round" fill="none"/>
      <line x1="95" y1="61" x2="107" y2="79" stroke="#261a11" stroke-width="6.5" stroke-linecap="round"/>
      <line x1="95" y1="61" x2="107" y2="79" stroke="#6f4623" stroke-width="4" stroke-linecap="round"/>
    </svg>`;
}

function getEmptyShelfPropSvg(slotIdx = 1) {
  if (slotIdx === 1) {
    // Minimal oak/brass bookend & warm linen mug silhouette (neutral teaser shelf)
    return `
      <svg class="shelf-prop-svg is-subtle-prop" viewBox="0 0 96 68" aria-hidden="true">
        <rect x="10" y="22" width="12" height="42" rx="2" fill="#8b6236" stroke="#3a2513" stroke-width="1.1"/>
        <rect x="24" y="30" width="9" height="34" rx="2" fill="#4b6350" stroke="#233026" stroke-width="1"/>
        <rect x="35" y="18" width="10" height="46" rx="2" fill="#d8cbb4" stroke="#5c4e3b" stroke-width="1"/>
        <path d="M77 45h4.5a4.5 4.5 0 0 1 0 9H77" fill="none" stroke="#b9934d" stroke-width="1.8"/>
        <rect x="59" y="40" width="18" height="24" rx="3.5" fill="#f3ebdc" stroke="#7d6d58" stroke-width="1.1"/>
      </svg>`;
  }
  // Minimal ceramic bud vase + stacked neutral art books matching the 3D apartment
  return `
    <svg class="shelf-prop-svg is-subtle-prop" viewBox="0 0 112 68" aria-hidden="true">
      <rect x="12" y="51" width="52" height="12" rx="2" fill="#ded2bc" stroke="#5e503d" stroke-width="1.1"/>
      <rect x="16" y="40" width="44" height="11" rx="2" fill="#526a58" stroke="#243328" stroke-width="1"/>
      <rect x="21" y="32" width="34" height="8" rx="1.8" fill="#c79e54" stroke="#5e461d" stroke-width="1"/>
      <ellipse cx="86" cy="54" rx="10" ry="11" fill="#f4ede0" stroke="#857561" stroke-width="1.1"/>
      <rect x="82.5" y="30" width="7" height="16" rx="3" fill="#f4ede0" stroke="#857561" stroke-width="1.1"/>
      <path d="M86 31c-2-9-8-14-12-16M86 31c1-11 6-16 11-18" stroke="#4f6d52" stroke-width="1.7" stroke-linecap="round" fill="none"/>
      <ellipse cx="74" cy="15" rx="4.5" ry="2.2" transform="rotate(-24 74 15)" fill="#5c7f5f"/>
      <ellipse cx="97" cy="13" rx="4.5" ry="2.2" transform="rotate(20 97 13)" fill="#4f6d52"/>
    </svg>`;
}

export function createBookshelfBootController({
  durationMs = 1450,
  reducedMotion = false,
  instant = false
} = {}) {
  let completed = Boolean(instant || reducedMotion);
  let running = false;
  let timerId = null;
  let finishCb = null;

  function settle(overviewEl, cabinetEl) {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    running = false;
    completed = true;
    overviewEl?.classList.remove('is-camera-panning');
    overviewEl?.classList.add('is-camera-settled');
    cabinetEl?.classList.remove('is-booting', 'is-video-handoff');
    cabinetEl?.classList.add('is-ready');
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
    start({ overviewEl, cabinetEl, mode = 'boot', onComplete } = {}) {
      if (completed) {
        overviewEl?.classList.remove('is-camera-panning');
        overviewEl?.classList.add('is-camera-settled');
        cabinetEl?.classList.remove('is-booting', 'is-video-handoff');
        cabinetEl?.classList.add('is-ready');
        onComplete?.();
        return;
      }
      if (running) return;
      running = true;
      finishCb = onComplete || null;
      const isHandoff = mode === 'video-handoff';
      overviewEl?.classList.remove('is-camera-settled');
      if (isHandoff) {
        overviewEl?.classList.add('is-camera-settled');
      } else {
        overviewEl?.classList.add('is-camera-panning');
      }
      cabinetEl?.classList.remove('is-ready', 'is-booting', 'is-video-handoff');
      cabinetEl?.classList.add(isHandoff ? 'is-video-handoff' : 'is-booting');

      timerId = setTimeout(() => {
        if (running) settle(overviewEl, cabinetEl);
      }, isHandoff ? Math.min(durationMs, 550) : durationMs);
    },
    skip({ overviewEl, cabinetEl } = {}) {
      if (!running && completed) return;
      settle(overviewEl, cabinetEl);
    }
  };
}

export function renderBookshelfCabinet(tiersEl, {
  books = [],
  activeBookId = '',
  starterBookId = '',
  freshUnlockBookId = '',
  unlockingBookIds = null,
  unlockMap = {},
  getBookProgress = () => ({ found: 0, total: 0, pct: 0, isComplete: false }),
  hasBookUpdate = () => false,
  onSelectBook = () => {},
  onLockedTap = () => {}
} = {}) {
  if (!tiersEl) return;
  const tiers = buildShelfTierSlots(books, { minTiers: 3 });
  const unlockingSet = unlockingBookIds instanceof Set
    ? unlockingBookIds
    : new Set(Array.isArray(unlockingBookIds) ? unlockingBookIds : []);
  tiersEl.innerHTML = '';

  let spineGlobalIdx = 0;
  tiers.forEach((tier, tierIdx) => {
    if (tier.isEmpty) {
      const tierEl = document.createElement('section');
      tierEl.className = 'shelf-tier is-empty-tier';
      tierEl.dataset.slot = String(tierIdx);
      tierEl.style.setProperty('--tier-idx', String(tierIdx));
      tierEl.setAttribute('aria-label', tier.title);

      const led = document.createElement('div');
      led.className = 'shelf-led-bar';
      led.setAttribute('aria-hidden', 'true');
      tierEl.appendChild(led);

      const bay = document.createElement('div');
      bay.className = 'shelf-bay is-empty-bay';
      const propWrap = document.createElement('div');
      propWrap.className = 'shelf-prop is-empty-prop';
      propWrap.setAttribute('aria-hidden', 'true');
      propWrap.innerHTML = getEmptyShelfPropSvg(tierIdx);
      bay.appendChild(propWrap);
      tierEl.appendChild(bay);

      const plank = document.createElement('div');
      plank.className = 'shelf-plank';
      if (tierIdx === 1) {
        const plaque = document.createElement('div');
        plaque.className = 'shelf-plaque is-quiet-plaque';
        plaque.innerHTML = `
          <span class="shelf-plaque-rivet" aria-hidden="true"></span>
          <span class="shelf-plaque-title">${esc(tier.title)}</span>
          <span class="shelf-plaque-rivet" aria-hidden="true"></span>
        `;
        plank.appendChild(plaque);
      } else {
        plank.setAttribute('aria-hidden', 'true');
      }
      tierEl.appendChild(plank);

      tiersEl.appendChild(tierEl);
      return;
    }

    const mural = getSeasonSpineMural(tier.season);
    const slices = mural ? computeSpineMuralSlices(tier.books, { totalSlots: mural.totalSlots }) : null;
    const bookProgs = tier.books.map((b) => ({
      book: b,
      isLocked: (unlockMap[b.id] || { unlocked: true }).unlocked === false,
      prog: getBookProgress(b)
    }));
    const doneCount = bookProgs.filter((x) => !x.isLocked && x.prog.isComplete).length;
    const muralComplete = Boolean(mural && doneCount >= mural.totalSlots);
    const unlockedInTier = bookProgs.filter((x) => !x.isLocked).length;

    const tierEl = document.createElement('section');
    tierEl.className = `shelf-tier${mural ? ' has-mural' : ''}${muralComplete ? ' is-mural-complete' : ''}`;
    tierEl.dataset.season = String(tier.season);
    tierEl.style.setProperty('--tier-idx', String(tierIdx));
    tierEl.setAttribute('aria-label', tier.title);

    const led = document.createElement('div');
    led.className = 'shelf-led-bar';
    led.setAttribute('aria-hidden', 'true');
    tierEl.appendChild(led);

    const bay = document.createElement('div');
    bay.className = 'shelf-bay';

    const booksRow = document.createElement('div');
    booksRow.className = 'shelf-books-row';
    booksRow.setAttribute('role', 'list');

    bookProgs.forEach(({ book: b, isLocked, prog }, idxInTier) => {
      const unlockInfo = unlockMap[b.id] || { unlocked: true };
      const isActive = b.id === activeBookId;
      const isDone = !isLocked && Boolean(prog.isComplete);
      const isInProgress = !isLocked && !isDone;
      const isUpdated = !isLocked && Boolean(hasBookUpdate(b));
      const isFreshUnlock = !isLocked && Boolean(freshUnlockBookId && b.id === freshUnlockBookId);
      const isUnlocking = !isLocked && unlockingSet.has(b.id);
      const isStarterHint = !isLocked && !isFreshUnlock && Boolean(starterBookId && b.id === starterBookId && prog.found === 0);
      const spineW = getBookSpineWidthPx(b.sceneCount || b.scenes?.length || 1);
      const primary = b.primaryColor || '#881337';
      const accent = b.accentColor || '#D97706';
      const spineTitle = b.spineTitle || b.title || b.id;
      const spineTag = b.spineTag || (b.isTutorial ? 'TUTORIAL' : b.devOnly ? 'DEV' : '');
      const statusText = isLocked
        ? 'gesperrt'
        : `${prog.found}/${prog.total}`;
      const slice = slices ? slices[idxInTier] : null;
      const muralArtHtml = mural && slice
        ? `<span class="book-spine-art" aria-hidden="true" style="background-image:url('${esc(mural.image)}');background-size:${slice.bgSizeX}% 100%;background-position:${slice.bgPosX}% 0%;"></span>`
        : '';
      const ribbonHtml = isFreshUnlock
        ? '<span class="book-spine-ribbon is-fresh-unlock-ribbon" aria-label="Frisch freigeschaltet">✨ FREI</span>'
        : isStarterHint
          ? '<span class="book-spine-ribbon is-starter-ribbon" aria-label="Hier starten">▶ START</span>'
          : isUpdated
            ? '<span class="book-spine-ribbon" aria-label="Aktualisiert">✨ NEU</span>'
            : '';
      const unlockFxHtml = isUnlocking
        ? `<span class="book-spine-unlock-fx" aria-hidden="true"><span class="book-spine-unlock-flash"></span>${getBookLockSvg()}</span>`
        : '';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `book-spine${mural ? ' has-mural' : ''}${isActive ? ' is-active' : ''}${isLocked ? ' is-locked' : isDone ? ' is-done' : isInProgress ? ' is-in-progress' : ''}${isUpdated ? ' has-update' : ''}${isFreshUnlock ? ' is-fresh-unlock' : ''}${isUnlocking ? ' is-unlocking' : ''}${isStarterHint ? ' is-starter-hint' : ''}`;
      btn.dataset.bookId = b.id;
      btn.dataset.locked = isLocked ? 'true' : 'false';
      btn.dataset.muralState = isLocked ? 'locked' : isDone ? 'done' : 'in-progress';
      btn.style.setProperty('--spine-primary', primary);
      btn.style.setProperty('--spine-accent', accent);
      if (!mural) btn.style.setProperty('--spine-w', `${spineW}px`);
      btn.style.setProperty('--spine-idx', String(spineGlobalIdx++));
      btn.setAttribute('role', 'listitem');
      btn.setAttribute('aria-label', `${b.title || b.id}${isLocked ? ' (gesperrt)' : isDone ? ' (100% abgeschlossen)' : `, ${prog.found} von ${prog.total} gefunden`}`);
      btn.title = isLocked
        ? `${b.title || b.id} — gesperrt`
        : `${b.title || b.id} (${prog.found}/${prog.total})`;

      btn.innerHTML = `
        ${muralArtHtml}
        <span class="book-spine-sheen" aria-hidden="true"></span>
        ${ribbonHtml}
        <span class="book-spine-band book-spine-band-top" aria-hidden="true"></span>
        ${spineTag ? `<span class="book-spine-tag">${esc(spineTag)}</span>` : ''}
        <span class="book-spine-title">${esc(spineTitle)}</span>
        <span class="book-spine-band book-spine-band-bot" aria-hidden="true"></span>
        <span class="book-spine-foot">
          ${isLocked
            ? `<span class="book-spine-lock" aria-hidden="true">${getBookLockSvg()}</span>`
            : isDone
              ? '<span class="book-spine-check" aria-hidden="true">✓</span>'
              : `<span class="book-spine-prog-bar"><span style="width:${prog.pct}%"></span></span><span class="book-spine-prog-txt">${esc(statusText)}</span>`}
        </span>
        ${isLocked ? '<span class="book-spine-strap" aria-hidden="true"></span>' : ''}
        ${unlockFxHtml}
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

    const bookendWrap = document.createElement('div');
    bookendWrap.className = 'shelf-bookend';
    bookendWrap.setAttribute('aria-hidden', 'true');
    bookendWrap.innerHTML = `
      <span class="shelf-bookend-bracket"></span>
      <span class="shelf-bookend-prop">${getShelfPropSvg(tier.season)}</span>
    `;
    booksRow.appendChild(bookendWrap);

    bay.appendChild(booksRow);
    tierEl.appendChild(bay);

    const plaqueMetaText = muralComplete
      ? '★ Sammelbild komplett'
      : mural
        ? `${doneCount}/${mural.totalSlots}`
        : `${unlockedInTier}/${tier.books.length}`;
    const plank = document.createElement('div');
    plank.className = 'shelf-plank';
    const plaque = document.createElement('div');
    plaque.className = 'shelf-plaque';
    plaque.innerHTML = `
      <span class="shelf-plaque-rivet" aria-hidden="true"></span>
      <span class="shelf-plaque-title">${esc(tier.title)}</span>
      <span class="shelf-plaque-meta">${esc(plaqueMetaText)}</span>
      <span class="shelf-plaque-rivet" aria-hidden="true"></span>
    `;
    plank.appendChild(plaque);
    tierEl.appendChild(plank);

    tiersEl.appendChild(tierEl);
  });
}

export function renderBookReaderContent({
  stageEl,
  config,
  spreads,
  spreadIdx,
  singlePage = null,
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
  const isSingle = singlePage === null ? spreads.some((sp) => sp.type === 'guests') : Boolean(singlePage);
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
  stageEl.style.setProperty('--book-paper', !darkPaper && config.theme?.paperColor ? config.theme.paperColor : '#fbf5e8');
  stageEl.dataset.bookSeason = String(config.meta?.season || 1);
  stageEl.classList.toggle('is-dark-paper', darkPaper);
  stageEl.classList.toggle('is-single-page', isSingle);
  stageEl.classList.toggle('is-cover-view', spread.type === 'cover');
  stageEl.classList.toggle('is-spread-view', !isSingle && spread.type !== 'cover');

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

  const renderIntroBlock = (folioText = 'I') => {
    const resumeLabel = resumeInfo?.allDone
      ? '🔍 Nochmal erkunden'
      : resumeInfo?.anyFound
        ? `🔍 Weiter in Welt ${resumeInfo.idx + 1}`
        : '🔍 Erste Welt öffnen';
    return `
      <div class="book-page-inner book-page-intro">
        <span class="book-page-eyebrow">${esc(config.meta?.author || 'Wimmelbuch Studio')}</span>
        <h2 class="book-page-title">${esc(config.meta?.title || '')}</h2>
        <p class="book-page-sub">${esc(config.meta?.subtitle || '')}</p>
        ${config.meta?.dedication ? `<blockquote class="book-page-quote">„${esc(config.meta.dedication)}“</blockquote>` : ''}
        <div class="book-page-rules">
          <strong>${esc(config.intro?.rulesTitle || 'So spielst du:')}</strong>
          <p>${renderAllowedBoldHtml(config.intro?.rules || '')}</p>
        </div>
        <div class="book-page-prog-block">
          <div class="book-page-prog-track"><div style="width:${totalPct}%"></div></div>
          <span>${foundMain} / ${totalMain} Suchziele gefunden (${totalPct}%)</span>
        </div>
        <div class="book-page-actions">
          <button type="button" class="btn-primary book-open-scene-btn" id="btn-book-start-resume">${esc(resumeLabel)}</button>
          <button type="button" class="btn-ghost btn-xs book-link-action" id="btn-book-browse-worlds">Welten durchblättern&nbsp;›</button>
        </div>
        <span class="book-folio book-folio-left">${esc(folioText)}</span>
      </div>
    `;
  };

  const wireIntroActions = (container) => {
    container?.querySelector('#btn-book-start-resume')?.addEventListener('click', () => {
      onOpenScene(resumeInfo?.idx ?? 0);
    });
    container?.querySelector('#btn-book-browse-worlds')?.addEventListener('click', () => {
      const firstSceneSpread = spreads.findIndex((s) => s.type === 'scene');
      if (firstSceneSpread >= 0) onOpenSpread(firstSceneSpread, 'forward');
    });
  };

  const renderGuestsBlock = (folioText = 'II') => {
    const chars = Array.isArray(config.characters) ? config.characters : [];
    const activeChar = chars.find((c) => c.id === selectedCharId) || null;
    return `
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
        <span class="book-folio book-folio-right">${esc(folioText)}</span>
      </div>
    `;
  };

  const wireGuestsActions = (container) => {
    container?.querySelectorAll('.book-char-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.charId || '';
        if (id === 'thermos') onThermosTap();
        onSelectChar(id);
      });
    });
  };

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

    if (isSingle && leftPage) {
      if (rightPage) rightPage.innerHTML = '';
      if (spread.type === 'intro') {
        leftPage.innerHTML = renderIntroBlock('I');
        wireIntroActions(leftPage);
      } else if (spread.type === 'guests') {
        leftPage.innerHTML = renderGuestsBlock('II');
        wireGuestsActions(leftPage);
      } else if (spread.type === 'scene') {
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
          <div class="book-page-inner book-page-single-scene">
            <div class="book-scene-top-tags">
              <span class="chapter-pill">Welt ${spread.sceneIndex + 1}</span>
              ${badgeState === 'new' ? '<span class="scene-update-badge is-new">NEU</span>' : badgeState === 'updated' ? '<span class="scene-update-badge is-updated">AKTUALISIERT</span>' : ''}
              ${qaDone ? '<span class="scene-qa-badge">✓ QA</span>' : ''}
              <span class="book-scene-stars-inline"><span class="stars">${renderStars(sc.difficulty)}</span></span>
            </div>
            <h2 class="book-page-title">${esc(sc.title || sc.id)}</h2>
            <button type="button" class="book-art-frame book-art-frame-single" id="btn-book-art-open" aria-label="Welt ${esc(sc.title || '')} öffnen">
              ${imgSrc ? `<img src="${esc(imgSrc)}" alt="${esc(sc.title || sc.id)}" loading="lazy">` : ''}
              <span class="book-art-ribbon">${done ? '✓ Komplett' : `${foundCnt} / ${targets.length}`}</span>
            </button>
            <p class="book-scene-story">${esc(sc.story || '')}</p>
            <div class="book-page-prog-block">
              <div class="book-page-prog-track"><div style="width:${pct}%"></div></div>
              <span>${done ? '✓ Komplett! ' : ''}${foundCnt} / ${targets.length} gefunden</span>
            </div>
            <div class="book-page-actions">
              <button type="button" class="btn-primary book-open-scene-btn" id="btn-book-play-scene">🔍 Welt öffnen</button>
            </div>
            <span class="book-folio book-folio-right">${spread.sceneIndex + 1}</span>
          </div>
        `;
        leftPage.querySelector('#btn-book-play-scene')?.addEventListener('click', () => onOpenScene(spread.sceneIndex));
        leftPage.querySelector('#btn-book-art-open')?.addEventListener('click', () => onOpenScene(spread.sceneIndex));
      } else if (spread.type === 'boss') {
        const sc = spread.scene;
        const thumbSrc = sc?.thumb ? assetUrl(sc.thumb) : '';
        leftPage.innerHTML = `
          <div class="book-page-inner book-page-single-scene book-page-boss-text">
            <span class="book-page-eyebrow">${bossUnlocked ? '⚡ Freigeschaltet' : '🔒 Versiegelte Akte'}</span>
            <h2 class="book-page-title">${bossUnlocked ? esc(sc.title || 'MECHA-TAUBE 4700') : 'Geheime Bonus-Welt'}</h2>
            ${bossUnlocked && thumbSrc
              ? `<button type="button" class="book-art-frame book-art-frame-single is-boss" id="btn-book-boss-art"><img src="${esc(thumbSrc)}" alt="Endboss"><span class="book-art-play-hint">⚔️ Arena betreten</span></button>`
              : '<div class="book-boss-seal is-single-seal" aria-hidden="true"><span>🔒</span><small>GEHEIM</small></div>'}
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
            <span class="book-folio book-folio-right">★</span>
          </div>
        `;
        leftPage.querySelector('#btn-book-boss-start')?.addEventListener('click', () => onStartBoss());
        leftPage.querySelector('#btn-book-boss-art')?.addEventListener('click', () => onStartBoss());
        leftPage.querySelector('#btn-book-boss-intro')?.addEventListener('click', () => onReplayBossIntro());
        leftPage.querySelector('#btn-book-boss-cert')?.addEventListener('click', () => onShowBossCert());
        leftPage.querySelector('#btn-book-go-guests')?.addEventListener('click', () => {
          const guestIdx = spreads.findIndex((s) => s.type === 'guests');
          onOpenSpread(guestIdx >= 0 ? guestIdx : 1, 'backward');
        });
      }
    } else if (spread.type === 'intro' && leftPage && rightPage) {
      leftPage.innerHTML = renderIntroBlock('I');
      wireIntroActions(leftPage);
      rightPage.innerHTML = renderGuestsBlock('II');
      wireGuestsActions(rightPage);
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
            <button type="button" class="btn-primary book-open-scene-btn" id="btn-book-play-scene">🔍 Welt öffnen</button>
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
      const ariaName = sp.type === 'cover'
        ? 'Cover'
        : sp.type === 'intro'
          ? (isSingle ? 'Buch-Einleitung' : 'Einleitung & Stammgäste')
          : sp.type === 'guests'
            ? 'Stammgäste'
            : sp.type === 'boss'
              ? (bossUnlocked ? 'Bosskampf' : 'Geheime Bonus-Welt')
              : `Welt ${sp.sceneIndex + 1}: ${sp.scene?.title || sp.label}${done ? ' (komplett)' : ''}`;
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = `book-page-dot${i === idx ? ' is-active' : ''}${done ? ' is-done' : ''}${sp.type === 'boss' ? ' is-boss' : ''}`;
      tab.innerHTML = '<span class="book-page-dot-pip" aria-hidden="true"></span>';
      tab.setAttribute('aria-label', ariaName);
      tab.title = ariaName;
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
