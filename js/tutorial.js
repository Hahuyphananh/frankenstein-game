/**
 * First-run onboarding: four short tips shown over the board during the first
 * hunt, each one tied to what the player is actually doing.
 *
 * The module is pure state: it never touches the DOM. The game feeds it a
 * snapshot of the run every frame and renders `tip`, which keeps the copy and
 * the trigger rules in one readable place.
 */

/**
 * Each step is done when its `done` predicate returns true, or after `hold`
 * seconds so a confused player is never stuck on one tip.
 */
export const TUTORIAL_STEPS = Object.freeze([
  Object.freeze({
    id: 'move',
    kicker: 'Premier pas',
    title: 'Déplacer la Créature',
    copy: 'ZQSD ou les flèches au clavier, ou glissez le doigt sur le plateau.',
    hold: 9,
    done: (snapshot) => snapshot.moved,
  }),
  Object.freeze({
    id: 'goal',
    kicker: 'Objectif',
    title: 'Rejoindre la personne protégée',
    copy: 'Elle brille dans les ruelles. Atteignez-la avant que Victor ne vous touche.',
    hold: 7,
    done: () => false,
  }),
  Object.freeze({
    id: 'dash',
    kicker: 'Votre pouvoir',
    title: 'La Ruée brise les murs',
    copy: 'Espace ou le bouton Ruée : une charge droite qui traverse la pierre. 5 secondes de recharge.',
    hold: 10,
    done: (snapshot) => snapshot.dashed,
  }),
  Object.freeze({
    id: 'threat',
    kicker: 'Danger',
    title: 'Victor vous traque',
    copy: 'Il vous poursuit à vue. Coupez la ligne de mire : un mur suffit à le semer.',
    hold: 9,
    done: (snapshot, elapsed) => snapshot.alert === 'hunt' && elapsed >= 1.2,
  }),
]);

export class Tutorial {
  constructor({ onTip = null, onFinish = null } = {}) {
    this.onTip = onTip;
    this.onFinish = onFinish;
    this.active = false;
    this.index = 0;
    this.elapsed = 0;
    this.snapshot = null;
  }

  /** Called at the start of the first hunt, only for players who need it. */
  begin({ enabled = true } = {}) {
    this.active = Boolean(enabled);
    this.index = 0;
    this.elapsed = 0;
    this.snapshot = null;
    this.emit();
  }

  get step() {
    return TUTORIAL_STEPS[this.index] ?? null;
  }

  get tip() {
    if (!this.active) return null;
    const step = this.step;
    if (!step) return null;
    return Object.freeze({
      id: step.id,
      kicker: step.kicker,
      title: step.title,
      copy: step.copy,
      index: this.index + 1,
      total: TUTORIAL_STEPS.length,
    });
  }

  update(dt, snapshot = {}) {
    if (!this.active) return;
    if (!Number.isFinite(dt) || dt <= 0) return;

    this.snapshot = snapshot;
    this.elapsed += dt;

    const step = this.step;
    if (!step) {
      this.finish('done');
      return;
    }

    if (this.elapsed >= step.hold || step.done(snapshot, this.elapsed)) {
      this.advance();
    }
  }

  advance() {
    this.index += 1;
    this.elapsed = 0;
    if (this.index >= TUTORIAL_STEPS.length) {
      this.finish('done');
      return;
    }
    this.emit();
  }

  /** "Passer" ends the whole sequence, not just the current tip. */
  skip() {
    if (!this.active) return;
    this.finish('skipped');
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    this.onTip?.(null);
  }

  finish(state) {
    if (!this.active) return;
    this.active = false;
    this.onTip?.(null);
    this.onFinish?.(state);
  }

  emit() {
    this.onTip?.(this.tip);
  }
}
