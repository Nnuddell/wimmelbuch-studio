/**
 * Zentrale HTML-Sicherheits- & Text-Hilfsfunktionen für die Web-UI.
 */

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Entfernt führende Stern-Symbole (★, ☆, ⭐) und Whitespace aus Difficulty-Labels,
 * damit Sterne nicht doppelt angezeigt werden.
 */
export function stripLeadingStars(value) {
  return String(value ?? '').replace(/^[\s★☆⭐]+/, '').trim();
}

/**
 * Escaped einen String vollständig und erlaubt ausschließlich literale <b>...</b>-Tags
 * (ohne Attribute, keine anderen Tags).
 */
export function renderAllowedBoldHtml(value) {
  const escaped = escapeHtml(value);
  return escaped.replace(/&lt;b&gt;([\s\S]*?)&lt;\/b&gt;/gi, '<b>$1</b>');
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

/**
 * Validiert eine Hex-Farbe gegen Injection in Inline-Styles/CSS-Variablen.
 */
export function sanitizeHexColor(value, fallback = '#F97316') {
  const s = String(value ?? '').trim();
  return HEX_COLOR_RE.test(s) ? s : fallback;
}
