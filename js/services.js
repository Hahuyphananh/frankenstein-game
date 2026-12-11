/**
 * Public analytics configuration.
 *
 * This file is shipped to the browser. The PostHog project token is a public
 * client credential by design; never put a private key here. With an empty
 * token the game sends nothing and remains fully playable.
 *
 * A deployment can override the values without editing source by defining
 * `window.FRANKENSTEIN_SERVICES` before `js/main.js` loads:
 *
 *   <script>
 *     window.FRANKENSTEIN_SERVICES = {
 *       analytics: { projectKey: 'phc_...' }
 *     };
 *   </script>
 */

const DEFAULT_ANALYTICS = Object.freeze({
  provider: 'posthog',
  // US cloud by default. Use https://eu.i.posthog.com for the EU region.
  host: 'https://us.i.posthog.com',
  // Public PostHog project token (starts with phc_). Empty = disabled.
  projectKey: '',
  // Optional custom collector. When set, it receives { events } instead of
  // PostHog's batch shape. Useful for a first-party proxy.
  endpoint: '',
});

function runtimeOverrides() {
  try {
    return typeof window !== 'undefined' && window.FRANKENSTEIN_SERVICES
      ? window.FRANKENSTEIN_SERVICES
      : {};
  } catch {
    return {};
  }
}

function mergeAnalytics(base, override) {
  if (!override || typeof override !== 'object') return { ...base };
  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (typeof value === 'string') merged[key] = value.trim();
  }
  return Object.freeze(merged);
}

const overrides = runtimeOverrides();

export const SERVICES = Object.freeze({
  analytics: mergeAnalytics(DEFAULT_ANALYTICS, overrides.analytics),
});

export function analyticsConfig() {
  return SERVICES.analytics;
}

/** True only when a public PostHog token or a custom collector is present. */
export function isAnalyticsConfigured(config = analyticsConfig()) {
  if (!config) return false;
  if (typeof config.endpoint === 'string' && config.endpoint.length > 0) return true;
  return typeof config.projectKey === 'string' && config.projectKey.length > 0;
}
