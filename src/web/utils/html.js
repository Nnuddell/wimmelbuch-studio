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
