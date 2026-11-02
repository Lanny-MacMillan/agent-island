// Which agent a worker belongs to. Loaded as a plain script by the page (global `Kinds`) and required
// by the bridge, agents and tests, so the allowlist lives in one place. Claude Code is the default:
// its hooks send no kind, and already-installed hooks keep working.
(function (root) {
  const KINDS = {
    claude: { badge: 'C', name: 'Claude Code', color: '#d97757' },
    codex: { badge: 'X', name: 'Codex', color: '#2f9e7f' },
    gemini: { badge: 'G', name: 'Gemini CLI', color: '#4a7fe0' },
  };
  const DEFAULT = 'claude';

  const isKind = (value) => typeof value === 'string' && Object.hasOwn(KINDS, value);
  // Anything unknown, missing or malformed is Claude Code.
  const kindOf = (value) => (isKind(value) ? value : DEFAULT);
  // Badges only help when there is something to tell apart: two or more kinds on the island at once.
  const showBadges = (kinds) => new Set([...kinds].filter(isKind)).size >= 2;

  const api = { KINDS, DEFAULT, isKind, kindOf, showBadges };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Kinds = api;
})(typeof window !== 'undefined' ? window : globalThis);
