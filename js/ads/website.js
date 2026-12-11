import { BaseAdProvider } from './base.js';

/**
 * The game's own website.
 *
 * No third-party video network is loaded here. The website build can show a
 * first-party sponsor card in the menu (see `portal-config.js`), which never
 * covers the board and keeps working when an ad blocker is active.
 */
export class WebsiteProvider extends BaseAdProvider {
  constructor({ hooks = {} } = {}) {
    super({ hooks });
    this.id = 'website';
    this.supported = false;
  }

  async init() {
    return false;
  }
}
