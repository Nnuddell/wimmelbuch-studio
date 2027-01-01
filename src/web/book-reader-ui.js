import { escapeHtml as esc, renderAllowedBoldHtml, sanitizeHexColor, stripLeadingStars } from './utils/html.js';

function renderStars(count) {
  const n = Math.max(0, Math.min(5, Math.round(Number(count) || 0)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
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
  const primary = sanitizeHexColor(config.theme?.primaryColor, '#881337');
  const accent = sanitizeHexColor(config.theme?.accentColor, '#D97706');
  const darkPaper = isDarkPaperColor(config.theme?.paperColor);
  const safePaper = !darkPaper && config.theme?.paperColor ? sanitizeHexColor(config.theme.paperColor, '#fbf5e8') : '#fbf5e8';
  const totalMain = (config.scenes || []).filter((s) => !s?.secretBonus).reduce((acc, s) => acc + (s.targets?.length || 0), 0);
  const foundMain = (config.scenes || []).filter((s) => !s?.secretBonus).reduce((acc, s) => {
    const fSet = new Set(foundByScene[s.id] || []);
    return acc + (s.targets || []).filter((t) => fSet.has(t.id)).length;
  }, 0);
  const totalPct = totalMain > 0 ? Math.round((foundMain / totalMain) * 100) : 0;

  stageEl.style.setProperty('--book-primary', primary);
  stageEl.style.setProperty('--book-accent', accent);
  stageEl.style.setProperty('--book-paper', safePaper);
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
              <span class="book-char-avatar" style="border-color:${esc(sanitizeHexColor(ch.markerColor, '#F97316'))}">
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
            <span>${esc(stripLeadingStars(sc.difficultyLabel || ''))}</span>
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

const pageTurnTimers = new WeakMap();

export function triggerBookPageTurnFx(stageEl, direction = 'forward') {
  if (!stageEl) return;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
    return;
  }
  const leaf = stageEl.querySelector('#book-turn-leaf');
  if (!leaf) return;
  const prevTimer = pageTurnTimers.get(leaf);
  if (prevTimer) {
    clearTimeout(prevTimer);
    pageTurnTimers.delete(leaf);
  }
  leaf.classList.remove('is-turning-forward', 'is-turning-backward');
  void leaf.offsetWidth;
  leaf.classList.add(direction === 'backward' ? 'is-turning-backward' : 'is-turning-forward');
  const timer = setTimeout(() => {
    pageTurnTimers.delete(leaf);
    leaf.classList.remove('is-turning-forward', 'is-turning-backward');
  }, 460);
  pageTurnTimers.set(leaf, timer);
}
