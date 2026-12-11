/**
 * Portal configuration.
 *
 * A portal build sets `window.FRANKENSTEIN_PORTAL` before `js/main.js` loads:
 *
 *   <script>
 *     window.FRANKENSTEIN_PORTAL = { provider: 'crazygames' };
 *   </script>
 *
 * GameDistribution also needs the game id from its dashboard:
 *
 *   window.FRANKENSTEIN_PORTAL = {
 *     provider: 'gamedistribution',
 *     gameId: 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'
 *   };
 *
 * With no override the game runs as the website build: no portal SDK, no
 * third-party video network, and an optional first-party sponsor card.
 */

function runtimePortal() {
  try {
    return typeof window !== 'undefined' && window.FRANKENSTEIN_PORTAL
      ? window.FRANKENSTEIN_PORTAL
      : {};
  } catch {
    return {};
  }
}

function cleanText(value, maxLength) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function safeUrl(value) {
  const raw = cleanText(value, 500);
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function normalizeSponsor(value) {
  if (!value || typeof value !== 'object') return null;
  const label = cleanText(value.label, 40) || 'Soutien';
  const text = cleanText(value.text, 180);
  const url = safeUrl(value.url);
  if (!text || !url) return null;
  return Object.freeze({
    label,
    text,
    url,
    cta: cleanText(value.cta, 30) || 'Découvrir',
  });
}

const runtime = runtimePortal();
const provider = ['crazygames', 'gamedistribution', 'website'].includes(runtime.provider)
  ? runtime.provider
  : 'website';

export const PORTAL_CONFIG = Object.freeze({
  provider,
  gameId: cleanText(runtime.gameId, 80),
  ads: Object.freeze({
    provider,
    gameId: cleanText(runtime.gameId, 80),
    minIntervalMs: Number.isFinite(runtime.ads?.minIntervalMs)
      ? runtime.ads.minIntervalMs
      : 120000,
    maxPerSession: Number.isFinite(runtime.ads?.maxPerSession)
      ? runtime.ads.maxPerSession
      : 8,
  }),
  sponsor: provider === 'website' ? normalizeSponsor(runtime.sponsor) : null,
});
