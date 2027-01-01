import { escapeHtml } from './utils/html.js';

export const LOOT_INVENTORY_STORAGE_KEY = 'wimmelbuch_loot_inventory_v1';

export function isTargetChainUnlocked(target, foundIds) {
  if (!target?.requiresTargetId) return true;
  const foundSet = foundIds instanceof Set ? foundIds : new Set(foundIds || []);
  return foundSet.has(target.requiresTargetId);
}

export function getUnlockedSceneTargets(scene, foundIds) {
  const targets = Array.isArray(scene?.targets) ? scene.targets : [];
  const foundSet = foundIds instanceof Set ? foundIds : new Set(foundIds || []);
  return targets.filter((t) => isTargetChainUnlocked(t, foundSet));
}

export function getNewlyUnlockedChainTargets(scene, prevFoundIds, nextFoundIds) {
  const targets = Array.isArray(scene?.targets) ? scene.targets : [];
  const prevSet = prevFoundIds instanceof Set ? prevFoundIds : new Set(prevFoundIds || []);
  const nextSet = nextFoundIds instanceof Set ? nextFoundIds : new Set(nextFoundIds || []);
  return targets.filter((t) => t?.requiresTargetId && !isTargetChainUnlocked(t, prevSet) && isTargetChainUnlocked(t, nextSet));
}

export function collectLootTrophy(inventoryMap, bookId, sceneId, trophy, { worldTitle = '' } = {}) {
  const safeInv = inventoryMap && typeof inventoryMap === 'object' && !Array.isArray(inventoryMap)
    ? { ...inventoryMap }
    : {};
  if (!trophy?.id || !trophy?.name) {
    return { inventory: safeInv, isNew: false, entry: null };
  }
  const key = `${String(bookId || '')}:${String(sceneId || '')}:${String(trophy.id)}`;
  if (safeInv[key]) {
    return { inventory: safeInv, isNew: false, entry: safeInv[key] };
  }
  const entry = {
    key,
    bookId: String(bookId || ''),
    sceneId: String(sceneId || ''),
    id: String(trophy.id),
    name: String(trophy.name),
    rarity: String(trophy.rarity || 'Legendär (wertlos)'),
    emoji: String(trophy.emoji || '🎁'),
    flavor: String(trophy.flavor || 'Streng limitierter Sammler-Schrott.'),
    worldTitle: String(worldTitle || trophy.worldTitle || sceneId || ''),
    collectedAt: new Date().toISOString()
  };
  safeInv[key] = entry;
  return { inventory: safeInv, isNew: true, entry };
}

export function listCollectedLootTrophies(inventoryMap) {
  if (!inventoryMap || typeof inventoryMap !== 'object' || Array.isArray(inventoryMap)) return [];
  return Object.values(inventoryMap)
    .filter((item) => item && item.id && item.name)
    .sort((a, b) => String(b.collectedAt || '').localeCompare(String(a.collectedAt || '')));
}

let activeLootboxRevealCleanup = null;

export function showLootboxRevealOverlay(trophy, { onClose = null, thumbUrl = '' } = {}) {
  if (!trophy || typeof document === 'undefined') return { close: () => {} };
  if (activeLootboxRevealCleanup) {
    activeLootboxRevealCleanup();
    activeLootboxRevealCleanup = null;
  }
  document.getElementById('lootbox-reveal-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'lootbox-reveal-overlay';
  overlay.className = 'lootbox-reveal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', `Lootbox geöffnet: ${trophy.name}`);

  const mediaHtml = thumbUrl
    ? `<div class="lootbox-reveal-media"><img class="lootbox-reveal-thumb" src="${escapeHtml(thumbUrl)}" alt="${escapeHtml(trophy.name)}"><div class="lootbox-reveal-emoji is-thumb-fallback hidden" aria-hidden="true">${escapeHtml(trophy.emoji || '🎁')}</div></div>`
    : `<div class="lootbox-reveal-emoji" aria-hidden="true">${escapeHtml(trophy.emoji || '🎁')}</div>`;

  overlay.innerHTML = `
    <div class="lootbox-reveal-card">
      <div class="lootbox-reveal-eyebrow">✨ LEGENDÄRE LOOTBOX GEÖFFNET!</div>
      <div class="lootbox-reveal-subvalue">Marktwert: 0,00 € · Sammlerwert: unbezahlbar</div>
      ${mediaHtml}
      <span class="lootbox-rarity-pill">${escapeHtml(trophy.rarity || 'Legendär (wertlos)')}</span>
      <h2 class="lootbox-reveal-title">${escapeHtml(trophy.name)}</h2>
      <p class="lootbox-reveal-flavor">${escapeHtml(trophy.flavor || '')}</p>
      ${trophy.worldTitle ? `<div class="lootbox-reveal-world">Fundort: ${escapeHtml(trophy.worldTitle)}</div>` : ''}
      <button type="button" class="btn-primary btn-sm lootbox-reveal-btn" id="btn-lootbox-collect">🎒 Ins Loot-Inventar</button>
    </div>
  `;

  if (thumbUrl) {
    const img = overlay.querySelector('.lootbox-reveal-thumb');
    img?.addEventListener('error', () => {
      img.classList.add('hidden');
      overlay.querySelector('.lootbox-reveal-emoji.is-thumb-fallback')?.classList.remove('hidden');
    }, { once: true });
  }

  let closed = false;
  const close = ({ silent = false } = {}) => {
    if (closed) return;
    closed = true;
    if (activeLootboxRevealCleanup === cleanup) activeLootboxRevealCleanup = null;
    document.removeEventListener('keydown', onKey);
    overlay.classList.add('is-closing');
    window.setTimeout(() => overlay.remove(), 160);
    if (!silent && typeof onClose === 'function') onClose();
  };
  const cleanup = () => close({ silent: true });
  activeLootboxRevealCleanup = cleanup;

  const onKey = (e) => {
    if (closed || e.defaultPrevented) return;
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      close();
    }
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector('#btn-lootbox-collect')?.addEventListener('click', close);
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  return { close };
}
