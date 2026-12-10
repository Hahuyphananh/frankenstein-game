/**
 * Touch and pointer input for the stage.
 *
 * Swiping anywhere on the board steers the Creature: a swipe past the
 * threshold emits one direction and the origin is reset, so a single long drag
 * can produce several turns. The on-screen pad mirrors the same directions and
 * the dash button mirrors Space. Both paths call the same callbacks the
 * keyboard uses, so the game rules stay in one place.
 *
 * Mouse drags use the same swipe logic, which makes the controls usable on
 * convertible laptops without a separate code path.
 */

/**
 * The swipe distance follows the screen width so a long phone and a wide
 * tablet feel the same: roughly 5.5% of the viewport, bounded so it can never
 * become a twitch or a drag.
 */
export const SWIPE_THRESHOLD = Object.freeze({ min: 20, max: 32, ratio: 0.055 });

/** Short, low-amplitude taps so the pad confirms input without buzzing. */
const HAPTICS = Object.freeze({ direction: 8, dash: 24, pause: 16, minInterval: 45 });

const DIRECTIONS = Object.freeze({
  up: Object.freeze({ x: 0, y: -1 }),
  down: Object.freeze({ x: 0, y: 1 }),
  left: Object.freeze({ x: -1, y: 0 }),
  right: Object.freeze({ x: 1, y: 0 }),
});

/** Swipes that start on a control are left to that control. */
function isInteractive(target) {
  return (
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    Boolean(
      target.closest('button, a, input, select, textarea, label, dialog, [contenteditable]'),
    )
  );
}

/** Screen-relative swipe distance, with a sane fallback for odd roots. */
function swipeThresholdFor(root) {
  const width =
    typeof root?.innerWidth === 'number'
      ? root.innerWidth
      : typeof window !== 'undefined'
        ? window.innerWidth
        : 0;
  if (!width) return Math.round((SWIPE_THRESHOLD.min + SWIPE_THRESHOLD.max) / 2);

  return Math.round(
    Math.min(
      SWIPE_THRESHOLD.max,
      Math.max(SWIPE_THRESHOLD.min, width * SWIPE_THRESHOLD.ratio),
    ),
  );
}

export class TouchControls {
  constructor({
    root = window,
    directionButtons = [],
    dashButtons = [],
    pauseButtons = [],
    onDirection,
    onDash,
    onPause,
    isActive = () => true,
    haptics = true,
    threshold = null,
  } = {}) {
    this.root = root;
    this.onDirection = onDirection;
    this.onDash = onDash;
    this.onPause = onPause;
    this.isActive = isActive;
    this.haptics = haptics !== false;
    // A caller-supplied threshold wins; otherwise it follows the viewport and
    // is re-resolved at the start of every gesture, so rotation is handled.
    this.fixedThreshold = Number.isFinite(threshold) ? threshold : null;
    this.threshold = this.fixedThreshold ?? swipeThresholdFor(root);
    this.lastHapticAt = 0;
    this.directionButtons = [...directionButtons];
    this.dashButtons = [...dashButtons];
    this.pauseButtons = [...pauseButtons];
    this.pointerId = null;
    this.originX = 0;
    this.originY = 0;

    this.handlePointerDown = (event) => {
      if (this.pointerId !== null || event.button > 0) return;
      if (!this.isActive() || isInteractive(event.target)) return;
      if (this.fixedThreshold === null) this.threshold = swipeThresholdFor(this.root);
      this.pointerId = event.pointerId;
      this.originX = event.clientX;
      this.originY = event.clientY;
    };

    this.handlePointerMove = (event) => {
      if (event.pointerId !== this.pointerId) return;

      const dx = event.clientX - this.originX;
      const dy = event.clientY - this.originY;
      if (Math.hypot(dx, dy) < this.threshold) return;

      this.originX = event.clientX;
      this.originY = event.clientY;
      if (!this.isActive()) return;

      event.preventDefault();
      const horizontal = Math.abs(dx) > Math.abs(dy);
      this.emitDirection(
        horizontal ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up',
      );
    };

    this.handlePointerEnd = (event) => {
      if (event.pointerId !== this.pointerId) return;
      this.pointerId = null;
    };

    this.handleDirectionClick = (event) => {
      if (!this.isActive()) return;
      const direction = event.currentTarget.dataset.touchDir;
      if (!DIRECTIONS[direction]) return;
      this.emitDirection(direction);
    };

    this.handleDashClick = (event) => {
      if (!this.isActive()) return;
      this.haptic('dash');
      this.onDash?.();
    };

    this.handlePauseClick = (event) => {
      if (!this.isActive()) return;
      this.haptic('pause');
      this.onPause?.();
    };

    root.addEventListener('pointerdown', this.handlePointerDown);
    // Not passive: an accepted swipe must not start a page pan or selection.
    root.addEventListener('pointermove', this.handlePointerMove, { passive: false });
    root.addEventListener('pointerup', this.handlePointerEnd);
    root.addEventListener('pointercancel', this.handlePointerEnd);

    // Buttons answer on pointerdown so a tap never waits for the browser's
    // tap delay; click stays bound for keyboard activation.
    this.buttonListeners = [];
    const bindPress = (buttons, handler) => {
      for (const button of buttons) {
        const onPointerDown = (event) => {
          if (event.pointerType === 'mouse') return;
          event.preventDefault();
          handler(event);
        };
        const onClick = (event) => {
          if (event.detail !== 0) return;
          handler(event);
        };
        button.addEventListener('pointerdown', onPointerDown);
        button.addEventListener('click', onClick);
        this.buttonListeners.push({ button, onPointerDown, onClick });
      }
    };
    bindPress(this.directionButtons, this.handleDirectionClick);
    bindPress(this.dashButtons, this.handleDashClick);
    bindPress(this.pauseButtons, this.handlePauseClick);
  }

  emitDirection(direction) {
    // Throttled in haptic(): a long drag emits many steps in quick succession.
    this.haptic('direction');
    this.onDirection?.(direction);
  }

  /**
   * A short confirmation buzz. Browsers without the Vibration API simply do
   * nothing, and rapid repeats are dropped so swiping stays quiet.
   */
  haptic(kind) {
    if (!this.haptics) return;
    const pattern = HAPTICS[kind];
    if (!pattern) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;

    // Only direction ticks are throttled: a dash or pause must always answer,
    // even right after a swipe.
    const now = Date.now();
    if (kind === 'direction' && now - this.lastHapticAt < HAPTICS.minInterval) return;
    this.lastHapticAt = now;

    try {
      navigator.vibrate(pattern);
    } catch {
      /* Haptics are a nicety and never break input. */
    }
  }

  destroy() {
    this.root.removeEventListener('pointerdown', this.handlePointerDown);
    this.root.removeEventListener('pointermove', this.handlePointerMove);
    this.root.removeEventListener('pointerup', this.handlePointerEnd);
    this.root.removeEventListener('pointercancel', this.handlePointerEnd);
    for (const { button, onPointerDown, onClick } of this.buttonListeners) {
      button.removeEventListener('pointerdown', onPointerDown);
      button.removeEventListener('click', onClick);
    }
    this.buttonListeners = [];
    this.pointerId = null;
  }
}
