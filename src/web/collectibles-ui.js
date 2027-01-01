import { escapeHtml as esc } from './utils/html.js';
import { getSeasonSpineMural, getShelfPlaqueTitle } from './bookshelf-ui.js';
import { formatBossDuration } from './boss-logic.js';
import { withAssetVersion } from './updates.js';

export const TROPHY_THUMB_MAP = Object.freeze({
  'book-trophy:herr-niemand-tutorial': './assets/trophies/s1/akte-00.webp',
  'book-trophy:herr-niemand': './assets/trophies/s1/akte-01.webp',
  'book-trophy:herr-niemand-weltreise': './assets/trophies/s1/akte-02.webp',
  'boss-mecha-taube': './assets/trophies/s1/mecha-taube.webp',
  'sternen-tuev': './assets/trophies/s2/sternen-tuev.webp',
  'kronkorken-quittung': './assets/trophies/s2/kronkorken-quittung.webp',
  'dlc-staubsauger-pack': './assets/trophies/s2/dlc-staubsauger-pack.webp',
  'gacha-fangball-defekt': './assets/trophies/s2/gacha-fangball-defekt.webp',
  'pfeil-fuers-knie': './assets/trophies/s2/pfeil-fuers-knie.webp',
  'ehren-bohnen': './assets/trophies/s2/ehren-bohnen.webp'
});

export function getTrophyThumbPath(item) {
  if (!item || !item.unlocked) return '';
  if (TROPHY_THUMB_MAP[item.id]) return TROPHY_THUMB_MAP[item.id];
  if (item.trophyId && TROPHY_THUMB_MAP[item.trophyId]) return TROPHY_THUMB_MAP[item.trophyId];
  return '';
}

function resolveTrophyThumbUrl(relPath) {
  if (!relPath) return '';
  const versions = typeof window !== 'undefined' ? window.__WIMMEL_MEDIA_VERSIONS__ : null;
  return versions?.[relPath] ? withAssetVersion(relPath, versions[relPath]) : relPath;
}

function attachThumbFallbackListeners(container) {
  if (!container) return;
  container.querySelectorAll('img[data-thumb-fallback="1"]').forEach((img) => {
    img.addEventListener('error', () => {
      img.classList.add('hidden');
      const fallback = img.nextElementSibling;
      if (fallback?.classList?.contains('is-thumb-fallback')) {
        fallback.classList.remove('hidden');
      }
    }, { once: true });
  });
}

function computeBookProgSafe(book, progressMap) {
  const scenes = Array.isArray(book?.scenes) ? book.scenes : [];
  const total = Number(book?.totalTargets) || 0;
  let found = 0;
  if (progressMap && typeof progressMap === 'object') {
    for (const sc of scenes) {
      const list = progressMap[sc.id];
      if (Array.isArray(list)) found += list.length;
    }
  }
  const capped = total > 0 ? Math.min(total, found) : found;
  const pct = total > 0 ? Math.round((capped / total) * 100) : 0;
  return { found: capped, total, pct, isComplete: total > 0 && capped >= total };
}

export function buildCollectiblesModel({
  books = [],
  progressByBook = {},
  bossVictoryByBook = {},
  bossBestTimeByBook = {},
  lootInventory = {},
  unlockMap = {}
} = {}) {
  const activeBooks = (Array.isArray(books) ? books : [])
    .filter((b) => b && b.id && Number(b.season ?? 1) !== 99)
    .sort((a, b) => (Number(a.season ?? 1) - Number(b.season ?? 1)) || (Number(a.order ?? 99) - Number(b.order ?? 99)));

  const s1Books = activeBooks.filter((b) => Number(b.season ?? 1) === 1);
  const s2Books = activeBooks.filter((b) => Number(b.season ?? 1) === 2);
  const bossBook = activeBooks.find((b) => b.hasBoss) || null;
  const safeInv = lootInventory && typeof lootInventory === 'object' ? lootInventory : {};

  const trophies = [];

  // Tier 0 (oberstes Glasfach): Staffel-I Buch-Trophäen + geheimer Endboss-Ehrenplatz
  for (const b of s1Books) {
    const prog = computeBookProgSafe(b, progressByBook?.[b.id]);
    const entry = {
      id: `book-trophy:${b.id}`,
      category: 'trophy',
      kind: 'book-trophy',
      tier: 0,
      bookId: b.id,
      season: 1,
      unlocked: prog.isComplete,
      isBoss: false,
      emoji: prog.isComplete ? '🏅' : '📘',
      title: prog.isComplete ? (b.spineTitle || b.title || b.id) : (b.spineTag || b.title || b.id),
      subtitle: prog.isComplete ? `${b.spineTag || 'Staffel I'} · Abgeschlossen` : `${prog.found}/${prog.total} Ziele gefunden`,
      rarity: 'Staffel-I-Auszeichnung',
      flavor: prog.isComplete
        ? `Alle ${prog.total} Suchziele in „${b.title || b.id}“ aufgedeckt.`
        : `Noch ${Math.max(0, prog.total - prog.found)} Suchziele in „${b.title || b.id}“ offen.`,
      hint: `Schließe „${b.title || b.id}“ zu 100 % ab (${prog.found}/${prog.total}).`,
      accentColor: b.accentColor || '#d5ab59',
      primaryColor: b.primaryColor || '#7f1d1d'
    };
    entry.thumbPath = getTrophyThumbPath(entry);
    trophies.push(entry);
  }

  if (bossBook) {
    const defeated = Boolean(bossVictoryByBook?.[bossBook.id]);
    const rawBest = Number(bossBestTimeByBook?.[bossBook.id] || 0);
    const bestText = defeated && Number.isFinite(rawBest) && rawBest > 0 ? formatBossDuration(rawBest) : '';
    const bossEntry = {
      id: 'boss-mecha-taube',
      category: 'trophy',
      kind: 'boss-trophy',
      tier: 0,
      bookId: bossBook.id,
      season: Number(bossBook.season ?? 1),
      unlocked: defeated,
      isBoss: true,
      emoji: defeated ? '🏆' : '🔒',
      title: defeated ? 'MECHA-TAUBE 4700' : '???',
      subtitle: defeated
        ? (bestText ? `Endboss besiegt · Bestzeit ${bestText}` : 'Endboss besiegt')
        : 'Geheime Trophäe',
      rarity: defeated ? 'Legendäre Ehren-Skulptur' : 'Versiegelt',
      flavor: defeated
        ? 'Die goldene Ehren-Skulptur vom Dachboden der Bürokratie. Offiziell abgestempelt.'
        : 'Ein versiegeltes Geheimnis wartet am Ende von Staffel I…',
      hint: 'Ein versiegeltes Geheimnis wartet am Ende von Staffel I…',
      bestText,
      canOpenFullCert: defeated,
      accentColor: '#f5c542',
      primaryColor: '#2a1d11'
    };
    bossEntry.thumbPath = getTrophyThumbPath(bossEntry);
    trophies.push(bossEntry);
  }

  // Tier 1..3: Staffel-2-Lootbox-Trophäen nach Buch sortiert
  s2Books.forEach((b, bookIdx) => {
    const tier = Math.min(3, 1 + bookIdx);
    const lootList = Array.isArray(b.lootTrophies) ? b.lootTrophies : [];
    for (const item of lootList) {
      if (!item?.id || !item?.name) continue;
      const invKey = `${b.id}:${item.sceneId}:${item.id}`;
      const collected = safeInv[invKey] || null;
      const isUnlocked = Boolean(collected);
      const lootEntry = {
        id: `loot:${invKey}`,
        trophyId: String(item.id),
        category: 'trophy',
        kind: 'loot-trophy',
        tier,
        bookId: b.id,
        sceneId: item.sceneId,
        season: 2,
        unlocked: isUnlocked,
        isBoss: false,
        emoji: isUnlocked ? (collected.emoji || item.emoji || '🎁') : '?',
        title: isUnlocked ? (collected.name || item.name) : 'Unbekannte Trophäe',
        subtitle: isUnlocked ? (collected.rarity || item.rarity || 'Legendär (wertlos)') : (b.spineTag || 'Staffel II'),
        rarity: isUnlocked ? (collected.rarity || item.rarity || 'Legendär (wertlos)') : 'Noch versteckt',
        flavor: isUnlocked
          ? (collected.flavor || item.flavor || '')
          : `Versteckte Legendäre Lootbox in „${item.worldTitle || item.sceneId}“.`,
        hint: `Versteckte Legendäre Lootbox in „${item.worldTitle || item.sceneId}“.`,
        worldTitle: item.worldTitle || item.sceneId || '',
        accentColor: b.accentColor || '#d97706',
        primaryColor: b.primaryColor || '#3b2416'
      };
      lootEntry.thumbPath = getTrophyThumbPath(lootEntry);
      trophies.push(lootEntry);
    }
  });

  // Pinnwand-Säule: Staffel-Sammelbilder + Buch-Abschluss-Urkunden + geheime Endboss-Urkunde
  const murals = [];
  const seasonsPresent = [...new Set(activeBooks.map((b) => Number(b.season ?? 1)))].sort((a, b) => a - b);
  for (const season of seasonsPresent) {
    const muralSpec = getSeasonSpineMural(season);
    if (!muralSpec) continue;
    const seasonBooks = activeBooks.filter((b) => Number(b.season ?? 1) === season);
    const segments = seasonBooks.map((b) => {
      const prog = computeBookProgSafe(b, progressByBook?.[b.id]);
      const locked = unlockMap?.[b.id]?.unlocked === false;
      const stateKey = locked ? 'locked' : prog.isComplete ? 'done' : 'in-progress';
      return {
        bookId: b.id,
        title: b.title || b.id,
        spineTag: b.spineTag || '',
        state: stateKey,
        found: prog.found,
        total: prog.total
      };
    });
    const doneCount = segments.filter((s) => s.state === 'done').length;
    const isComplete = doneCount >= muralSpec.totalSlots;
    murals.push({
      id: `mural:s${season}`,
      category: 'pinboard',
      kind: 'mural',
      season,
      unlocked: isComplete,
      image: muralSpec.image,
      totalSlots: muralSpec.totalSlots,
      doneCount,
      segments,
      emoji: isComplete ? '🖼️' : '🧩',
      title: `Sammelbild · Staffel ${season === 1 ? 'I' : season === 2 ? 'II' : season}`,
      subtitle: getShelfPlaqueTitle(season, seasonBooks[0]?.seasonTitle || ''),
      flavor: isComplete
        ? 'Alle Buchrücken dieser Staffel erstrahlen im vollen Sammelbild!'
        : `${doneCount} von ${muralSpec.totalSlots} Bänden dieser Staffel auf 100 % abgeschlossen.`,
      hint: `Schließe alle ${muralSpec.totalSlots} Bände von Staffel ${season === 1 ? 'I' : season === 2 ? 'II' : season} auf 100 % ab.`
    });
  }

  const certificates = [];
  for (const b of activeBooks) {
    const prog = computeBookProgSafe(b, progressByBook?.[b.id]);
    certificates.push({
      id: `cert:${b.id}`,
      category: 'pinboard',
      kind: 'book-cert',
      bookId: b.id,
      season: Number(b.season ?? 1),
      unlocked: prog.isComplete,
      isBoss: false,
      emoji: prog.isComplete ? '📜' : '📝',
      title: prog.isComplete ? `Urkunde: ${b.spineTitle || b.title}` : `${b.spineTag || b.title}`,
      subtitle: prog.isComplete ? `100 % · ${prog.total}/${prog.total} Ziele` : `${prog.found}/${prog.total} Ziele`,
      flavor: prog.isComplete
        ? `Offiziell bescheinigt: Alle ${prog.total} Suchziele in „${b.title || b.id}“ erfolgreich gefunden.`
        : `Noch ${Math.max(0, prog.total - prog.found)} Suchziele bis zur Abschluss-Urkunde.`,
      hint: `Finde alle ${prog.total} Suchziele in „${b.title || b.id}“.`,
      accentColor: b.accentColor || '#d5ab59',
      primaryColor: b.primaryColor || '#3d6349'
    });
  }

  if (bossBook) {
    const defeated = Boolean(bossVictoryByBook?.[bossBook.id]);
    const rawBest = Number(bossBestTimeByBook?.[bossBook.id] || 0);
    const bestText = defeated && Number.isFinite(rawBest) && rawBest > 0 ? formatBossDuration(rawBest) : '';
    certificates.push({
      id: 'cert:boss-mecha-taube',
      category: 'pinboard',
      kind: 'boss-cert',
      bookId: bossBook.id,
      season: Number(bossBook.season ?? 1),
      unlocked: defeated,
      isBoss: true,
      canOpenFullCert: defeated,
      bestText,
      emoji: defeated ? '🏅' : '🔒',
      title: defeated ? 'Sieger-Urkunde · Endboss' : '???',
      subtitle: defeated
        ? (bestText ? `Bestzeit ${bestText}` : 'Endlich genehmigt')
        : 'Versiegelte Urkunde',
      flavor: defeated
        ? 'Du hast den geheimen Endboss von Staffel I in die Flucht geschlagen!'
        : 'Ein versiegeltes Geheimnis wartet am Ende von Staffel I…',
      hint: 'Ein versiegeltes Geheimnis wartet am Ende von Staffel I…',
      accentColor: '#f5c542',
      primaryColor: '#7f1d1d'
    });
  }

  const trophiesCollected = trophies.filter((t) => t.unlocked).length;
  const pinItems = [...murals, ...certificates];
  const pinboardCollected = pinItems.filter((p) => p.unlocked).length;

  let foundTargets = 0;
  let totalTargets = 0;
  let booksCompleted = 0;
  for (const b of activeBooks) {
    const prog = computeBookProgSafe(b, progressByBook?.[b.id]);
    foundTargets += prog.found;
    totalTargets += prog.total;
    if (prog.isComplete) booksCompleted += 1;
  }
  const booksTotal = activeBooks.length;
  const pct = totalTargets > 0 ? Math.round((foundTargets / totalTargets) * 100) : 0;
  const isAllComplete = totalTargets > 0 && foundTargets >= totalTargets;

  const statusCard = {
    id: 'pin:status-summary',
    category: 'pinboard',
    kind: 'status-card',
    unlocked: true,
    foundTargets,
    totalTargets,
    pct,
    booksCompleted,
    booksTotal,
    trophiesCollected,
    trophiesTotal: trophies.length,
    archiveCollected: trophiesCollected + pinboardCollected,
    archiveTotal: trophies.length + pinItems.length,
    isAllComplete,
    emoji: isAllComplete ? '🏅' : '📋',
    title: 'Ermittlungsstand',
    subtitle: `${foundTargets}/${totalTargets} Suchziele (${pct}%)`,
    rarity: 'Live-Aktenübersicht',
    flavor: `${booksCompleted} von ${booksTotal} Bänden abgeschlossen · ${trophiesCollected} von ${trophies.length} Trophäen in der Vitrine.`,
    hint: ''
  };

  return {
    trophies,
    pinboard: {
      murals,
      certificates,
      statusCard
    },
    summary: {
      trophiesCollected,
      trophiesTotal: trophies.length,
      pinboardCollected,
      pinboardTotal: pinItems.length,
      collected: trophiesCollected + pinboardCollected,
      total: trophies.length + pinItems.length
    }
  };
}

export function createCollectiblesArchiveUi({
  detailCardEl = null,
  modalEl = null,
  archiveBtnEl = null,
  overlays = null,
  onOpenBossCert = null,
  onInspectTrophy3D = null,
  onCloseDetail = null
} = {}) {
  let latestModel = buildCollectiblesModel();
  let activeTab = 'trophies';
  let activeItem = null;
  let activeInspecting = false;
  let modalOpen = false;

  const listEl = modalEl?.querySelector('#hub3d-collectibles-list') || null;
  const summaryEl = modalEl?.querySelector('#hub3d-collectibles-summary') || null;
  const closeBtn = modalEl?.querySelector('#btn-close-hub3d-collectibles') || null;
  const tabBtns = modalEl ? [...modalEl.querySelectorAll('[data-collectibles-tab]')] : [];

  function renderArchiveBtn() {
    if (!archiveBtnEl) return;
    const { collected, total } = latestModel.summary;
    archiveBtnEl.textContent = `🏆 Sammel-Archiv (${collected}/${total})`;
  }

  function renderModalContent() {
    if (!modalEl || !listEl) return;
    const s = latestModel.summary;
    if (summaryEl) {
      summaryEl.textContent = activeTab === 'trophies'
        ? `${s.trophiesCollected} von ${s.trophiesTotal} Trophäen in der Glas-Vitrine freigeschaltet.`
        : `${s.pinboardCollected} von ${s.pinboardTotal} Sammelbildern & Urkunden an der Pinnwand freigeschaltet.`;
    }
    tabBtns.forEach((btn) => {
      const match = btn.dataset.collectiblesTab === activeTab;
      btn.classList.toggle('is-active', match);
      btn.setAttribute('aria-selected', match ? 'true' : 'false');
    });

    if (activeTab === 'trophies') {
      const byTier = new Map();
      for (const t of latestModel.trophies) {
        const k = t.tier || 0;
        if (!byTier.has(k)) byTier.set(k, []);
        byTier.get(k).push(t);
      }
      const tiers = [...byTier.keys()].sort((a, b) => a - b);
      listEl.innerHTML = tiers.map((tierIdx) => {
        const tierLabel = tierIdx === 0
          ? 'Fach 1 · Staffel I & Ehrenplatz'
          : `Fach ${tierIdx + 1} · Staffel II · Band ${tierIdx}`;
        const cards = byTier.get(tierIdx).map((t) => {
          const thumbUrl = resolveTrophyThumbUrl(getTrophyThumbPath(t));
          const mediaHtml = thumbUrl
            ? `<div class="hub3d-archive-thumb-wrap"><img class="hub3d-archive-thumb" src="${esc(thumbUrl)}" alt="${esc(t.title)}" loading="lazy" decoding="async" data-thumb-fallback="1"><div class="hub3d-archive-emoji is-thumb-fallback hidden" aria-hidden="true">${esc(t.emoji || '?')}</div></div>`
            : `<div class="hub3d-archive-emoji" aria-hidden="true">${esc(t.emoji || '?')}</div>`;
          const actions = [
            t.unlocked && onInspectTrophy3D ? `<button type="button" class="btn-primary btn-xs" data-inspect-trophy="${esc(t.id)}">🔍 3D ansehen</button>` : '',
            t.canOpenFullCert ? '<button type="button" class="btn-secondary btn-xs" data-open-boss-cert="1">📜 Urkunde</button>' : ''
          ].filter(Boolean).join('');
          return `
          <div class="hub3d-archive-card${t.unlocked ? ' is-unlocked' : ' is-locked'}${t.isBoss ? ' is-boss' : ''}">
            ${mediaHtml}
            <strong class="hub3d-archive-title">${esc(t.title)}</strong>
            <span class="hub3d-archive-sub">${esc(t.subtitle || '')}</span>
            <p class="hub3d-archive-flavor">${esc(t.unlocked ? t.flavor : t.hint)}</p>
            ${actions ? `<div class="hub3d-archive-card-actions">${actions}</div>` : ''}
          </div>
        `;
        }).join('');
        return `
          <section class="hub3d-archive-tier">
            <h3 class="hub3d-archive-tier-title">${esc(tierLabel)}</h3>
            <div class="hub3d-archive-grid">${cards}</div>
          </section>
        `;
      }).join('') || '<div class="loot-inventory-empty">Noch keine Trophäen konfiguriert.</div>';
    } else {
      const muralsHtml = latestModel.pinboard.murals.map((m) => `
        <div class="hub3d-archive-mural${m.unlocked ? ' is-unlocked' : ''}">
          <div class="hub3d-archive-mural-head">
            <strong>${esc(m.title)}</strong>
            <span>${m.doneCount}/${m.totalSlots}</span>
          </div>
          <div class="hub3d-archive-mural-strip" style="grid-template-columns:repeat(${Math.max(1, m.totalSlots)},minmax(0,1fr))">
            ${Array.from({ length: m.totalSlots }, (_, idx) => {
              const seg = m.segments[idx];
              const st = seg?.state || 'locked';
              const bgPos = m.totalSlots > 1 ? (idx / (m.totalSlots - 1)) * 100 : 0;
              return `<span class="hub3d-archive-mural-seg is-${esc(st)}" style="background-image:url('${esc(m.image)}');background-size:${m.totalSlots * 100}% 100%;background-position:${bgPos.toFixed(2)}% 0%;"></span>`;
            }).join('')}
          </div>
          <p class="hub3d-archive-flavor">${esc(m.flavor)}</p>
        </div>
      `).join('');

      const certsHtml = latestModel.pinboard.certificates.map((c) => `
        <div class="hub3d-archive-card${c.unlocked ? ' is-unlocked' : ' is-locked'}${c.isBoss ? ' is-boss' : ''}">
          <div class="hub3d-archive-emoji" aria-hidden="true">${esc(c.emoji || '📜')}</div>
          <strong class="hub3d-archive-title">${esc(c.title)}</strong>
          <span class="hub3d-archive-sub">${esc(c.subtitle || '')}</span>
          <p class="hub3d-archive-flavor">${esc(c.unlocked ? c.flavor : c.hint)}</p>
          ${c.canOpenFullCert ? '<button type="button" class="btn-secondary btn-xs" data-open-boss-cert="1">📜 Große Urkunde</button>' : ''}
        </div>
      `).join('');

      listEl.innerHTML = `
        <section class="hub3d-archive-tier">
          <h3 class="hub3d-archive-tier-title">Staffel-Sammelbilder</h3>
          <div class="hub3d-archive-murals">${muralsHtml}</div>
        </section>
        <section class="hub3d-archive-tier">
          <h3 class="hub3d-archive-tier-title">Abschluss- &amp; Ehren-Urkunden</h3>
          <div class="hub3d-archive-grid">${certsHtml}</div>
        </section>
      `;
    }

    attachThumbFallbackListeners(listEl);
    listEl.querySelectorAll('[data-inspect-trophy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tid = btn.dataset.inspectTrophy || '';
        if (tid) onInspectTrophy3D?.(tid);
      });
    });
    listEl.querySelectorAll('[data-open-boss-cert]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeModal({ fromHistory: true });
        onOpenBossCert?.({ replaceNav: true });
      });
    });
  }

  function hideDetail() {
    activeItem = null;
    activeInspecting = false;
    if (detailCardEl) {
      detailCardEl.classList.add('hidden');
      detailCardEl.classList.remove('is-inspecting');
      detailCardEl.innerHTML = '';
    }
  }

  function showDetail(item, { inspecting = false } = {}) {
    if (!detailCardEl || !item) return;
    activeItem = item;
    activeInspecting = Boolean(inspecting);
    const isMural = item.kind === 'mural';
    const thumbUrl = !isMural ? resolveTrophyThumbUrl(getTrophyThumbPath(item)) : '';
    const iconHtml = thumbUrl
      ? `<div class="hub3d-detail-thumb-wrap"><img class="hub3d-detail-thumb" src="${esc(thumbUrl)}" alt="${esc(item.title)}" data-thumb-fallback="1"><span class="hub3d-detail-emoji is-thumb-fallback hidden" aria-hidden="true">${esc(item.emoji || '?')}</span></div>`
      : `<span class="hub3d-detail-emoji" aria-hidden="true">${esc(item.emoji || '?')}</span>`;
    const previewHtml = isMural
      ? `<div class="hub3d-archive-mural-strip is-mini" style="grid-template-columns:repeat(${Math.max(1, item.totalSlots)},minmax(0,1fr))">${Array.from({ length: item.totalSlots }, (_, idx) => {
          const seg = item.segments?.[idx];
          const bgPos = item.totalSlots > 1 ? (idx / (item.totalSlots - 1)) * 100 : 0;
          return `<span class="hub3d-archive-mural-seg is-${esc(seg?.state || 'locked')}" style="background-image:url('${esc(item.image)}');background-size:${item.totalSlots * 100}% 100%;background-position:${bgPos.toFixed(2)}% 0%;"></span>`;
        }).join('')}</div>`
      : '';

    detailCardEl.classList.toggle('is-inspecting', activeInspecting);
    detailCardEl.innerHTML = `
      <div class="hub3d-detail-head">
        ${iconHtml}
        <div class="hub3d-detail-copy">
          <span class="hub3d-detail-tag">${esc(item.unlocked ? (item.rarity || 'Freigeschaltet') : 'Noch versteckt')}</span>
          <strong>${esc(item.title)}</strong>
          <span class="hub3d-detail-sub">${esc(item.subtitle || '')}</span>
        </div>
        <button type="button" class="hub3d-card-close" data-close-detail="1" aria-label="Schließen">✕</button>
      </div>
      ${previewHtml}
      <p class="hub3d-detail-flavor">${esc(item.unlocked ? (item.flavor || '') : (item.hint || ''))}</p>
      <div class="hub3d-detail-actions">
        ${item.canOpenFullCert ? '<button type="button" class="btn-primary btn-xs" data-detail-boss-cert="1">📜 Große Boss-Urkunde</button>' : ''}
        ${activeInspecting ? '<button type="button" class="btn-secondary btn-xs" data-close-detail="1">✕ Schließen</button>' : '<button type="button" class="btn-secondary btn-xs" data-detail-archive="1">🏆 Sammel-Archiv</button>'}
      </div>
    `;
    detailCardEl.classList.remove('hidden');
    attachThumbFallbackListeners(detailCardEl);
    detailCardEl.querySelectorAll('[data-close-detail]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onCloseDetail) onCloseDetail();
        else hideDetail();
      });
    });
    detailCardEl.querySelector('[data-detail-boss-cert]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (onCloseDetail) onCloseDetail();
      else hideDetail();
      onOpenBossCert?.();
    });
    detailCardEl.querySelector('[data-detail-archive]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (onCloseDetail) onCloseDetail();
      openModal(item.category === 'pinboard' ? 'pinboard' : 'trophies');
    });
  }

  function openModal(tab = null) {
    if (!modalEl) return;
    if (tab === 'trophies' || tab === 'pinboard') activeTab = tab;
    renderModalContent();
    modalEl.classList.remove('hidden');
    const wasOpen = modalOpen;
    modalOpen = true;
    if (!wasOpen) {
      overlays?.openOverlay('hub3d-collectibles', {
        element: modalEl,
        autoFocus: true,
        onClose: () => {
          modalOpen = false;
          modalEl.classList.add('hidden');
        }
      });
    }
  }

  function closeModal({ fromHistory = false } = {}) {
    if (!modalEl || !modalOpen) {
      modalEl?.classList.add('hidden');
      return;
    }
    modalOpen = false;
    modalEl.classList.add('hidden');
    if (overlays?.isOpen('hub3d-collectibles')) {
      overlays.closeOverlay('hub3d-collectibles', { fromHistory, invokeOnClose: false });
    }
  }

  const onBackdropClick = (e) => {
    if (e.target === modalEl) closeModal({ fromHistory: false });
  };
  const onArchiveBtnClick = (e) => {
    e.stopPropagation();
    openModal(activeTab);
  };
  const onCloseBtnClick = () => closeModal({ fromHistory: false });
  const tabHandlers = tabBtns.map((btn) => {
    const fn = () => {
      activeTab = btn.dataset.collectiblesTab === 'pinboard' ? 'pinboard' : 'trophies';
      renderModalContent();
    };
    btn.addEventListener('click', fn);
    return { btn, fn };
  });

  modalEl?.addEventListener('click', onBackdropClick);
  closeBtn?.addEventListener('click', onCloseBtnClick);
  archiveBtnEl?.addEventListener('click', onArchiveBtnClick);

  function update(model) {
    latestModel = model || buildCollectiblesModel();
    renderArchiveBtn();
    if (modalOpen) renderModalContent();
    if (activeItem) {
      const pool = [
        ...latestModel.trophies,
        ...latestModel.pinboard.murals,
        ...latestModel.pinboard.certificates,
        ...(latestModel.pinboard.statusCard ? [latestModel.pinboard.statusCard] : [])
      ];
      const fresh = pool.find((x) => x.id === activeItem.id);
      if (fresh) showDetail(fresh, { inspecting: activeInspecting });
    }
  }

  function dispose() {
    hideDetail();
    closeModal({ fromHistory: true });
    modalEl?.removeEventListener('click', onBackdropClick);
    closeBtn?.removeEventListener('click', onCloseBtnClick);
    archiveBtnEl?.removeEventListener('click', onArchiveBtnClick);
    for (const { btn, fn } of tabHandlers) {
      btn.removeEventListener('click', fn);
    }
  }

  renderArchiveBtn();

  return {
    update,
    showDetail,
    hideDetail,
    openModal,
    closeModal,
    isModalOpen: () => modalOpen,
    hasActiveDetail: () => Boolean(activeItem),
    dispose
  };
}
