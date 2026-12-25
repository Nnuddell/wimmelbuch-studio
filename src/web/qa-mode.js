export const QA_UNLOCKED_KEY = 'wimmelbuch_qa_unlocked_v1';
export const QA_ENABLED_KEY = 'wimmelbuch_qa_enabled_v1';
export const QA_PINS_KEY = 'wimmelbuch_qa_pins_v1';
export const QA_REVIEWED_KEY = 'wimmelbuch_qa_reviewed_v1';

export const QA_CATEGORIES = [
  { id: 'image', label: 'Bildfehler / Naht', icon: '🖼️' },
  { id: 'frame', label: 'Rahmen passt nicht', icon: '🎯' },
  { id: 'ghost', label: 'Geisterobjekt / Text', icon: '👻' },
  { id: 'text', label: 'Beschreibung falsch', icon: '📝' }
];

export function parseQaQueryFlag(search = '') {
  const params = new URLSearchParams(String(search || ''));
  const v = String(params.get('qa') || '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

export function findNearestTargetForQa(targets, nx, ny, naturalW, naturalH) {
  if (!Array.isArray(targets) || !targets.length || !naturalW || !naturalH) return null;
  const px = nx * naturalW;
  const py = ny * naturalH;
  let best = null;
  let bestNorm = Infinity;

  for (let idx = 0; idx < targets.length; idx++) {
    const t = targets[idx];
    const tx = Number(t.x) * naturalW;
    const ty = Number(t.y) * naturalH;
    const dx = px - tx;
    const dy = py - ty;
    const rx = (t.rx !== undefined && t.rx !== null ? Number(t.rx) : Number(t.radius)) * naturalH;
    const ry = (t.ry !== undefined && t.ry !== null ? Number(t.ry) : Number(t.radius)) * naturalH;
    const rotRad = ((Number(t.rot) || 0) * Math.PI) / 180;
    const cosR = Math.cos(-rotRad);
    const sinR = Math.sin(-rotRad);
    const ldx = dx * cosR - dy * sinR;
    const ldy = dx * sinR + dy * cosR;
    const normDist = Math.hypot(ldx / Math.max(1, rx), ldy / Math.max(1, ry));
    if (normDist <= 1.65 && normDist < bestNorm) {
      bestNorm = normDist;
      best = { target: t, index: idx + 1, inside: normDist <= 1.0, normDist };
    }
  }
  return best;
}

export function formatQaReportMarkdown(pins, { appVersion = '' } = {}) {
  const list = Array.isArray(pins) ? pins : [];
  if (!list.length) {
    return '# QA-Bericht\n\nKeine Fehler-Pins vorhanden.';
  }
  const catMap = new Map(QA_CATEGORIES.map((c) => [c.id, `${c.icon} ${c.label}`]));
  const groups = new Map();
  for (const p of list) {
    const key = `${p.bookId} / ${p.sceneId}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }

  const lines = [
    `# QA-Fehlerbericht (${list.length} ${list.length === 1 ? 'Pin' : 'Pins'})`,
    appVersion ? `_Stand: ${appVersion}_` : '',
    ''
  ].filter((l) => l !== '');

  for (const [key, items] of groups.entries()) {
    lines.push(`## ${key}`);
    lines.push('| # | Koordinaten (x, y) | Typ | Ziel | Notiz |');
    lines.push('| --- | --- | --- | --- | --- |');
    items.forEach((p, idx) => {
      const coords = `(${Number(p.x).toFixed(4)}, ${Number(p.y).toFixed(4)})`;
      const cat = catMap.get(p.category) || p.category || 'Sonstiges';
      const targetTxt = p.targetId ? `\`${p.targetId}\`` : '–';
      const note = String(p.note || '').replace(/\|/g, '/').replace(/\r?\n/g, ' ').trim() || '–';
      lines.push(`| ${idx + 1} | ${coords} | ${cat} | ${targetTxt} | ${note} |`);
    });
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function buildGitHubIssueUrl(pins, { repo = 'Nnuddell/wimmelbuch-studio', appVersion = '' } = {}) {
  const count = Array.isArray(pins) ? pins.length : 0;
  const title = `QA-Bericht: ${count} ${count === 1 ? 'Stelle' : 'Stellen'} prüfen`;
  let body = formatQaReportMarkdown(pins, { appVersion });
  if (body.length > 6200) {
    body = `${body.slice(0, 6100)}\n\n_(Gekürzt – vollständige Liste per „Für Chat kopieren“ einfügen.)_`;
  }
  return `https://github.com/${repo}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

export function getSceneReviewKey(bookId, sceneId) {
  return `${bookId}:${sceneId}`;
}
