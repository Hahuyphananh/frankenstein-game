/**
 * Shared contract for portal ad providers.
 *
 * A provider may only report `completed: true` after the portal's own
 * completion callback. A missing SDK, an unfilled ad, an ad blocker or a
 * timeout is always a failure, never a simulated success.
 */

export function adResult({
  shown = false,
  completed = false,
  reason = 'unsupported',
} = {}) {
  return Object.freeze({
    shown: Boolean(shown),
    completed: Boolean(completed),
    reason: String(reason || 'unsupported'),
  });
}

export class BaseAdProvider {
  constructor({ hooks = {} } = {}) {
    this.hooks = hooks;
    this.id = 'none';
    this.supported = false;
  }

  async init() {
    return false;
  }

  async requestInterstitial() {
    return adResult({ reason: 'unsupported' });
  }

  async requestRewarded() {
    return adResult({ reason: 'unsupported' });
  }

  gameplayStart() {}
  gameplayStop() {}
  loadingStart() {}
  loadingStop() {}
  happytime() {}
  destroy() {}
}
