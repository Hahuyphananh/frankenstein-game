import { DIFFICULTIES, DIFFICULTY_ORDER, RUN_BOARD_ID, RUN_BOARD_LABEL } from './config.js';
import { formatRunTime } from './timer.js';

/**
 * Stand-in for an element the page no longer ships. It answers every DOM call
 * a view makes with an empty result, so one stale id cannot break boot.
 */
function inertElement(id = '') {
  const state = {
    id,
    textContent: '',
    innerHTML: '',
    value: '',
    hidden: true,
    open: false,
    disabled: false,
    offsetWidth: 0,
    offsetHeight: 0,
    style: {},
    dataset: {},
  };
  const inertClassList = {
    add() {},
    remove() {},
    toggle() {},
    contains() {
      return false;
    },
  };
  const noop = () => {};
  const inertChild = () => inertElement(`${id}:child`);

  return new Proxy(state, {
    get(target, property) {
      if (property in target) return target[property];
      if (property === 'classList') return inertClassList;
      if (property === 'querySelector') return inertChild;
      if (property === 'querySelectorAll') return () => [];
      if (property === 'closest') return () => null;
      if (property === 'getBoundingClientRect') {
        return () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 });
      }
      if (typeof property === 'string') return noop;
      return undefined;
    },
    set(target, property, value) {
      target[property] = value;
      return true;
    },
  });
}

/**
 * DOM controller for the menu and stage shell.
 * It knows nothing about game rules — callbacks are supplied by the Game.
 */
export class MenuView {
  constructor(handlers = {}) {
    this.handlers = handlers;

    // A missing element must never stop the game from booting: a stale cached
    // menu.js paired with a newer page used to throw here and leave a blank
    // screen. The placeholder absorbs the calls so the rest of the shell works.
    const byId = (id) => {
      const element = document.getElementById(id);
      if (element) return element;
      console.warn(`[FRANKENSTEIN] Missing #${id} — using an inert placeholder.`);
      return inertElement(id);
    };

    this.screens = {
      menu: byId('screen-menu'),
      modes: byId('screen-modes'),
      stage: byId('screen-stage'),
    };
    this.playButton = byId('btn-play');
    this.endlessButton = byId('btn-endless');
    this.difficultyChip = byId('stage-difficulty');
    this.stageProgress = byId('stage-progress');
    this.stageRelics = byId('stage-relics');
    this.chapterOverlay = byId('stage-chapter');
    this.chapterNumber = byId('stage-chapter-number');
    this.chapterTitle = byId('stage-chapter-title');
    this.chapterCopy = byId('stage-chapter-copy');
    this.chapterStage = byId('stage-chapter-stage');
    this.radios = [...document.querySelectorAll('input[name="difficulty"]')];
    this.hudLabel = byId('hud-mode-label');
    this.hudTitle = byId('stage-title');
    this.hudObjective = byId('stage-objective');
    this.hudGuide = byId('stage-guide');
    this.guideKey = null;
    this.stageMoveHint = byId('stage-move-hint');
    this.soundButtons = [...document.querySelectorAll('[data-sound-toggle]')];
    this.soundLabels = [...document.querySelectorAll('[data-sound-label]')];
    this.stageResult = byId('stage-result');
    this.playAgainButton = byId('btn-play-again');
    this.shareButton = byId('btn-share-result');
    this.shareStatus = byId('result-share-status');
    this.resultLabel = byId('result-label');
    this.resultEpilogue = byId('result-epilogue');
    this.resultStats = byId('result-stats');
    this.resultTime = byId('result-time');
    this.resultRecord = byId('result-record');
    this.resultReward = byId('result-reward');
    this.resultAchievements = byId('result-achievements');
    this.resultCampaignStats = byId('result-campaign-stats');
    this.resultCampaignTime = byId('result-campaign-time');
    this.resultCampaignDifficulty = byId('result-campaign-difficulty');
    this.resultCampaignXp = byId('result-campaign-xp');
    this.resultModeStats = byId('result-mode-stats');
    this.resultModeScore = byId('result-mode-score');
    this.resultModeBest = byId('result-mode-best');
    this.resultModeXp = byId('result-mode-xp');
    this.modeCampaignProgress = byId('mode-campaign-progress');
    this.modeEndlessBest = byId('mode-endless-best');
    this.modeEndlessTime = byId('mode-endless-time');
    this.modeLocalNote = byId('mode-local-note');
    this.modeArenaList = byId('mode-arena-list');
    this.modeArenaNote = byId('mode-arena-note');
    this.modeStoryCard = byId('mode-card-story');
    this.modeEndlessCard = byId('mode-card-endless');
    this.leaderboardStatus = byId('leaderboard-status');
    this.pauseOverlay = byId('stage-pause');
    this.pauseCopy = byId('pause-copy');
    this.resumeButton = byId('btn-resume');
    this.powerElement = byId('stage-power');
    this.powerValue = byId('stage-power-value');
    this.powerFill = byId('stage-power-fill');
    this.victorElement = byId('stage-victor');
    this.victorValue = byId('stage-victor-value');
    this.victorFill = byId('stage-victor-fill');
    this.victorSpeed = byId('stage-victor-speed');
    this.victorNext = byId('stage-victor-next');
    this.victorCycle = [...document.querySelectorAll('#stage-victor-cycle [data-power]')];
    this.countdownOverlay = byId('stage-countdown');
    this.countdownValue = byId('stage-countdown-value');
    this.countdownCopy = byId('stage-countdown-copy');
    this.threatElement = byId('stage-threat');
    this.threatValue = byId('stage-threat-value');
    this.alertElement = byId('stage-alert');
    this.alertTitle = byId('stage-alert-title');
    this.alertCopy = byId('stage-alert-copy');
    this.tutorialElement = byId('stage-tutorial');
    this.tutorialStep = byId('tutorial-step');
    this.tutorialTitle = byId('tutorial-title');
    this.tutorialCopy = byId('tutorial-copy');
    this.tutorialSkip = byId('btn-tutorial-skip');
    this.dashButtons = [...document.querySelectorAll('[data-touch-dash]')];
    this.touchDashState = document.getElementById('touch-dash-state');
    this.difficultyNote = byId('mode-difficulty-note');
    this.howtoDialog = byId('howto-dialog');
    this.settingsDialog = byId('settings-dialog');
    this.settingsStatus = byId('settings-status');
    this.nameTitle = byId('name-title');
    this.nameCopy = byId('name-copy');
    this.nameSubmit = byId('btn-name-submit');
    this.alertTimer = 0;
    this.threatKey = '';
    this.activeTip = null;
    this.timerElement = byId('stage-timer');
    this.timerValue = byId('stage-timer-value');
    this.timerRecord = byId('stage-timer-record');
    this.timerDelta = byId('stage-timer-delta');
    this.leaderboardButton = byId('btn-leaderboard');
    this.leaderboardDialog = byId('leaderboard-dialog');
    this.leaderboardGroups = byId('leaderboard-groups');
    this.leaderboardSource = byId('leaderboard-source');
    this.nameDialog = byId('name-dialog');
    this.nameForm = byId('name-form');
    this.nameInput = byId('player-name');
    this.nameError = byId('name-error');
    this.touchControls = byId('touch-controls');
    this.touchPad = this.touchControls.querySelector('.touch__pad');
    this.touchActions = this.touchControls.querySelector('.touch__actions');
    this.hud = document.querySelector('#screen-stage .hud');
    this.consentBanner = byId('consent-banner');
    this.privacyButton = byId('btn-privacy');
    this.cosmeticsButton = byId('btn-cosmetics');
    this.cosmeticsDialog = byId('cosmetics-dialog');
    this.cosmeticsList = byId('cosmetics-list');
    this.cosmeticsStatus = byId('cosmetics-status');
    this.cosmeticsXp = byId('cosmetics-xp');
    this.sponsorSlot = byId('sponsor-slot');
    this.sponsorLabel = byId('sponsor-label');
    this.sponsorText = byId('sponsor-text');
    this.sponsorLink = byId('sponsor-link');
    this.adOverlay = byId('ad-overlay');
    this.appShell = document.querySelector('.app');
    this.powerKey = '';
    this.victorKey = '';
    this.runTimeKey = '';

    this.bind(byId);
  }

  bind(byId) {
    const handlers = this.handlers;

    this.playButton.addEventListener('click', () => handlers.onPlay?.());
    this.playAgainButton.addEventListener('click', () => handlers.onPlayAgain?.());
    this.shareButton.addEventListener('click', () => handlers.onShareResult?.());
    this.endlessButton.addEventListener('click', () => handlers.onModesEndless?.());
    byId('btn-mode-campaign').addEventListener('click', () => handlers.onModeCampaign?.());
    byId('btn-mode-endless').addEventListener('click', () => handlers.onModeEndless?.());
    byId('btn-modes-back').addEventListener('click', () => handlers.onModesBack?.());
    byId('btn-reset-records').addEventListener('click', () => handlers.onResetRecords?.());
    this.modeArenaList.addEventListener('click', (event) => {
      const button = event.target.closest?.('[data-arena]');
      if (!button) return;
      handlers.onArena?.(button.dataset.arena);
    });
    byId('btn-result-menu').addEventListener('click', () => handlers.onBack?.());
    this.resumeButton.addEventListener('click', () => handlers.onResume?.());
    byId('btn-pause-restart').addEventListener('click', () => handlers.onRestart?.());
    byId('btn-pause-menu').addEventListener('click', () => handlers.onBack?.());
    byId('btn-back').addEventListener('click', () => handlers.onBack?.());
    this.leaderboardButton.addEventListener('click', () => handlers.onLeaderboard?.());
    this.privacyButton.addEventListener('click', () => handlers.onPrivacy?.());
    this.cosmeticsButton.addEventListener('click', () => handlers.onCosmetics?.());
    byId('btn-close-cosmetics').addEventListener('click', () => this.cosmeticsDialog.close());
    byId('btn-close-cosmetics-2').addEventListener('click', () => this.cosmeticsDialog.close());
    this.cosmeticsDialog.addEventListener('click', (event) => {
      if (event.target === this.cosmeticsDialog) this.cosmeticsDialog.close();
    });
    this.cosmeticsList.addEventListener('click', (event) => {
      const button = event.target.closest?.('[data-cosmetic-action]');
      if (!button) return;
      handlers.onCosmeticAction?.(button.dataset.cosmeticId, button.dataset.cosmeticAction);
    });
    byId('btn-consent-accept').addEventListener('click', () =>
      handlers.onConsent?.('granted'),
    );
    byId('btn-consent-refuse').addEventListener('click', () =>
      handlers.onConsent?.('denied'),
    );
    byId('btn-close-leaderboard').addEventListener('click', () => this.leaderboardDialog.close());
    byId('btn-close-leaderboard-2').addEventListener('click', () => this.leaderboardDialog.close());
    this.nameForm.addEventListener('submit', (event) => {
      event.preventDefault();
      handlers.onNameSubmit?.(this.nameInput.value);
    });
    byId('btn-cancel-name').addEventListener('click', () => this.nameDialog.close());
    // Escape (or any other native close) must still resolve a held run.
    this.nameDialog.addEventListener('close', () => handlers.onCancelName?.());
    this.nameDialog.addEventListener('click', (event) => {
      if (event.target === this.nameDialog) this.nameDialog.close();
    });

    this.radios.forEach((radio) => {
      radio.addEventListener('change', () => {
        if (radio.checked) handlers.onDifficulty?.(radio.value);
      });
    });

    byId('btn-howto').addEventListener('click', () => this.showHowTo());
    byId('btn-settings').addEventListener('click', () => this.showSettings());
    byId('btn-close-howto').addEventListener('click', () => this.howtoDialog.close());
    byId('btn-close-howto-2').addEventListener('click', () => this.howtoDialog.close());
    byId('btn-close-settings').addEventListener('click', () => this.settingsDialog.close());
    byId('btn-close-settings-2').addEventListener('click', () => this.settingsDialog.close());
    byId('btn-replay-tutorial').addEventListener('click', () => {
      handlers.onReplayTutorial?.();
      this.howtoDialog.close();
    });
    // Keep the settings dialog open so its status line confirms the choice.
    byId('btn-settings-tutorial').addEventListener('click', () => {
      handlers.onReplayTutorial?.();
    });
    byId('btn-settings-privacy').addEventListener('click', () => {
      this.settingsDialog.close();
      handlers.onPrivacy?.();
    });
    for (const dialog of [this.howtoDialog, this.settingsDialog]) {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      });
    }
    this.tutorialSkip.addEventListener('click', () => handlers.onTutorialSkip?.());

    this.soundButtons.forEach((button) => {
      button.addEventListener('click', () => handlers.onSound?.());
    });

    this.leaderboardDialog.addEventListener('close', () => handlers.onLeaderboardClosed?.());
    this.leaderboardDialog.addEventListener('click', (event) => {
      if (event.target === this.leaderboardDialog) this.leaderboardDialog.close();
    });
  }

  applySettings(settings) {
    this.radios.forEach((radio) => {
      radio.checked = radio.value === settings.difficulty;
    });
    this.setDifficulty(settings.difficulty);
    this.setSound(settings.sound);
  }

  /** Only shown when a completed campaign needs a name for its record. */
  showNamePrompt({
    title = 'Signer votre record',
    copy = 'Votre campagne est terminée. Ce nom signera le temps enregistré, et restera sur cet appareil.',
    submit = 'Enregistrer',
    value = '',
  } = {}) {
    this.nameTitle.textContent = title;
    this.nameCopy.textContent = copy;
    this.nameSubmit.textContent = submit;
    this.nameInput.value = value ?? '';
    this.nameError.textContent = '';
    this.nameError.hidden = true;
    if (!this.nameDialog.open) this.nameDialog.showModal();
    window.requestAnimationFrame(() => this.nameInput.focus({ preventScroll: true }));
  }

  /** Both modes share the screen; the clicked one is brought forward. */
  setModeFocus(focus = 'campaign') {
    const story = focus !== 'endless';
    this.modeStoryCard?.classList.toggle('is-focus', story);
    this.modeEndlessCard?.classList.toggle('is-focus', !story);
  }

  showHowTo() {
    if (!this.howtoDialog.open) this.howtoDialog.showModal();
  }

  showSettings() {
    this.settingsStatus.textContent = '';
    if (!this.settingsDialog.open) this.settingsDialog.showModal();
  }

  showCosmetics(viewModel = {}) {
    this.renderCosmetics(viewModel);
    if (!this.cosmeticsDialog.open) this.cosmeticsDialog.showModal();
  }

  renderCosmetics({ items = [], xp = 0, rewardedSupported = false, status = '' } = {}) {
    this.cosmeticsXp.textContent = `${Number(xp) || 0} XP`;
    this.cosmeticsList.replaceChildren();

    const slotLabels = {
      creature: 'Apparence',
      dash: 'Ruée',
      title: 'Titre',
    };

    for (const item of items) {
      const card = document.createElement('article');
      card.className = 'cosmetics__item';
      card.classList.toggle('is-equipped', Boolean(item.equipped));
      card.dataset.cosmeticId = item.id;

      const head = document.createElement('div');
      head.className = 'cosmetics__head';
      const name = document.createElement('span');
      name.className = 'cosmetics__name';
      name.textContent = item.label;
      const slot = document.createElement('span');
      slot.className = 'cosmetics__slot';
      slot.textContent = slotLabels[item.slot] ?? item.slot;
      head.append(name, slot);

      const copy = document.createElement('p');
      copy.className = 'cosmetics__copy';
      copy.textContent = item.copy;

      const meta = document.createElement('p');
      meta.className = 'cosmetics__meta';
      meta.textContent = item.requirementLabel;

      const actions = document.createElement('div');
      actions.className = 'cosmetics__actions';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn--ghost btn--small';
      button.dataset.cosmeticId = item.id;

      if (item.equipped) {
        button.textContent = 'Équipé';
        button.disabled = true;
      } else if (item.unlocked) {
        button.textContent = 'Équiper';
        button.dataset.cosmeticAction = 'equip';
      } else if (item.rewarded) {
        button.textContent = rewardedSupported ? 'Débloquer · pub' : 'Publicité indisponible';
        button.disabled = !rewardedSupported;
        if (rewardedSupported) button.dataset.cosmeticAction = 'rewarded';
      } else {
        button.textContent = 'Verrouillé';
        button.disabled = true;
      }

      actions.append(button);
      card.append(head, copy, meta, actions);
      this.cosmeticsList.append(card);
    }

    this.setCosmeticsStatus(status);
  }

  setCosmeticsStatus(message = '') {
    this.cosmeticsStatus.textContent = message;
  }

  setSponsor(sponsor = null) {
    if (!sponsor) {
      this.sponsorSlot.hidden = true;
      return;
    }
    this.sponsorLabel.textContent = sponsor.label;
    this.sponsorText.textContent = sponsor.text;
    this.sponsorLink.href = sponsor.url;
    this.sponsorLink.textContent = sponsor.cta;
    this.sponsorSlot.hidden = false;
  }

  showAdOverlay() {
    this.adOverlay.hidden = false;
    this.appShell?.setAttribute('inert', '');
    this.adOverlay.focus?.({ preventScroll: true });
  }

  hideAdOverlay() {
    this.adOverlay.hidden = true;
    this.appShell?.removeAttribute('inert');
  }

  setSettingsStatus(message) {
    this.settingsStatus.textContent = message;
  }

  /**
   * Victor's perception, stated plainly: patrolling, searching your last
   * known tile, or locked on. The lamp colour and the label carry the state.
   */
  setThreat({ state = 'patrol', remaining = 0 } = {}) {
    const key = `${state}|${Math.ceil(remaining)}`;
    if (key === this.threatKey) return;
    this.threatKey = key;

    const copy = {
      hunt: 'Vous traque',
      search: 'Vous cherche',
      patrol: 'Patrouille',
    }[state] ?? 'Patrouille';
    this.threatElement.dataset.state = state;
    this.threatValue.textContent = copy;
    this.threatElement.setAttribute(
      'aria-label',
      state === 'hunt'
        ? 'Victor vous a repéré et vous traque.'
        : state === 'search'
          ? `Victor cherche votre dernière position connue pendant ${Math.ceil(remaining)} secondes.`
          : 'Victor patrouille le village.',
    );
  }

  /**
   * One-line feedback beat that fades on its own. It borrows the tutorial's
   * slot, so the two can never cover each other on a small screen.
   */
  showAlert({ title = '', copy = '', tone = 'danger', duration = 2600 } = {}) {
    this.tutorialElement.hidden = true;
    this.alertTitle.textContent = title;
    this.alertCopy.textContent = copy;
    this.alertElement.dataset.tone = tone;
    this.alertElement.hidden = false;
    this.alertElement.classList.remove('is-in');
    // Restart the entrance animation when two alerts land in a row.
    void this.alertElement.offsetWidth;
    this.alertElement.classList.add('is-in');
    this.placeFeedbackSlot();

    window.clearTimeout(this.alertTimer);
    this.alertTimer = window.setTimeout(() => {
      this.alertElement.hidden = true;
      this.alertElement.classList.remove('is-in');
      this.renderTutorialTip();
    }, duration);
  }

  hideAlert() {
    window.clearTimeout(this.alertTimer);
    this.alertElement.hidden = true;
    this.renderTutorialTip();
  }

  /** Progressive onboarding tip; null hides the card. */
  setTutorialTip(tip = null) {
    this.activeTip = tip ?? null;
    // An alert in progress owns the slot; the tip comes back when it fades.
    if (!this.alertElement.hidden) return;
    this.renderTutorialTip();
  }

  renderTutorialTip() {
    const tip = this.activeTip;
    if (!tip) {
      this.tutorialElement.hidden = true;
      return;
    }
    this.tutorialStep.textContent = `${tip.index} / ${tip.total}`;
    this.tutorialTitle.textContent = tip.title;
    this.tutorialCopy.textContent = tip.copy;
    if (this.tutorialElement.hidden) {
      this.tutorialElement.hidden = false;
      this.tutorialElement.classList.remove('is-in');
      void this.tutorialElement.offsetWidth;
      this.tutorialElement.classList.add('is-in');
    }
    this.placeFeedbackSlot();
  }

  /**
   * Put the feedback card in the band the HUD leaves free, so it never covers
   * the HUD it explains and stays on screen on every viewport. On phones the
   * card is compact (title + Passer) and uses the same band.
   */
  placeFeedbackSlot() {
    const element = !this.alertElement.hidden
      ? this.alertElement
      : !this.tutorialElement.hidden
        ? this.tutorialElement
        : null;
    if (!element) return;

    const height = element.offsetHeight;
    const hudBottom = this.hud?.getBoundingClientRect().bottom ?? 0;
    const maxTop = Math.max(8, window.innerHeight - height - 8);
    const top = Math.min(Math.max(8, Math.round(hudBottom + 10)), maxTop);

    element.style.top = `${top}px`;
    element.style.bottom = 'auto';
  }

  /** The touch dash button mirrors the keyboard's Ruée state. */
  setDashState({ ready = true, remaining = 0, dashing = false } = {}) {
    const state = dashing ? 'active' : ready ? 'ready' : 'cooling';
    if (this.dashState === state && this.dashRemaining === Math.ceil(remaining)) return;
    this.dashState = state;
    this.dashRemaining = Math.ceil(remaining);

    const label = dashing ? 'Ruée !' : ready ? 'Prête' : `${Math.ceil(remaining)} s`;
    if (this.touchDashState) this.touchDashState.textContent = label;
    for (const button of this.dashButtons) {
      button.dataset.state = state;
      button.setAttribute('aria-disabled', String(state === 'cooling'));
      button.setAttribute('aria-label', `Déclencher la ruée (${label.toLowerCase()})`);
    }
  }

  /** The record line can arrive after the result card (deferred name). */
  setResultRecord(record = null) {
    this.resultRecord.hidden = !record?.entry;
    this.resultRecord.textContent = record?.entry
      ? record.isBest
        ? 'Nouveau record sur cette difficulté.'
        : `${record.rank}e temps sur cette difficulté.`
      : '';
  }

  hideNamePrompt() {
    if (this.nameDialog.open) this.nameDialog.close();
  }

  showNameError(message) {
    this.nameError.textContent = message;
    this.nameError.hidden = false;
    this.nameInput.focus({ preventScroll: true });
  }

  /** The stage objective, controls and power panels follow the level. */
  setStage(protectedCharacter = null, difficulty = null, campaign = null) {
    const protectedName = protectedCharacter?.name ?? 'la personne protégée';
    const phase = difficulty?.victorPowerDuration ?? 3.5;
    const fr = (value) => String(value).replace('.', ',');
    const total = campaign?.total ?? 1;
    const index = Math.min(total, (campaign?.index ?? 0) + 1);
    const stageTitle = campaign?.stage?.title ?? '';
    const chapter = campaign?.chapter ?? null;
    const objective = campaign?.stage?.objective ?? null;
    const objectiveTitle = objective?.title ?? '';

    this.hudLabel.textContent = total > 1
      ? `Frankenstein · ${chapter?.label ?? 'nuit'} · Étape ${index}/${total}`
      : 'Frankenstein · nuit';
    const names = campaign?.characterNames ?? [];
    this.hudTitle.textContent = objective
      ? objectiveTitle
      : names.length > 1
        ? stageTitle || 'Les trois du village'
        : `Atteindre ${protectedName}`;
    this.hudObjective.textContent = objective
      ? campaign?.objectiveCopy ?? objective.copy
      : names.length > 1
        ? campaign?.storySteps ?? `Rejoignez ${names.join(', ')} sans être touché par Victor.`
        : total > 1
          ? `Étape ${index} sur ${total}${stageTitle ? ` · ${stageTitle}` : ''}. Vous êtes la Créature : rejoignez ${protectedName} sans être touché par Victor, qui change de pouvoir toutes les ${fr(phase)} secondes environ.`
          : `Vous êtes la Créature. Rejoignez ${protectedName} sans être touché par Victor, qui change de pouvoir toutes les ${fr(phase)} secondes environ, sans pause.`;
    this.stageProgress.textContent = chapter
      ? `Chapitre ${chapter.number} · ${index}/${total}`
      : `Étape ${index}/${total}`;
    this.stageProgress.hidden = total <= 1;
    this.setRelics(campaign?.objective ?? null);
    this.pauseCopy.textContent = objective
      ? 'La partie est en pause. Victor vous cherche ; l’objectif vous attend.'
      : `La partie est en pause. ${protectedName} vous attend dans les ruelles.`;
    this.stageMoveHint.innerHTML =
      '<span class="stage-bar__keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span><span>ou les flèches pour déplacer la Créature</span><span class="stage-bar__keys"><kbd>Espace</kbd></span><span>ruée</span>';
    this.powerElement.hidden = false;
    this.victorElement.hidden = false;
  }

  /** A mode run has its own HUD: no chapter chip, a live score instead. */
  setModeStage({ label = '', title = '', objective = '' } = {}) {
    this.hudLabel.textContent = label;
    this.hudTitle.textContent = title;
    this.hudObjective.textContent = objective;
    this.stageProgress.hidden = false;
    this.stageProgress.textContent = 'Score 0';
    this.stageRelics.hidden = true;
    this.setGuide('');
    this.pauseCopy.textContent = 'La chasse est en pause. Victor attend, mais il n’oublie pas.';
    this.stageMoveHint.innerHTML =
      '<span class="stage-bar__keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span><span>ou les flèches pour déplacer la Créature</span><span class="stage-bar__keys"><kbd>Espace</kbd></span><span>ruée</span>';
    this.powerElement.hidden = false;
    this.victorElement.hidden = false;
    this.resultModeStats.hidden = true;
  }

  /** Live score/best in the campaign-progress slot during a mode run. */
  setModeHud({ score = 0, bestScore = 0 } = {}) {
    this.stageProgress.textContent = `Score ${score} · Record ${bestScore}`;
    this.stageProgress.hidden = false;
  }

  /** Cards on the mode screen: the story and one endless hunt per map. */
  renderModes({ endless = null, campaign = null, arenas = null, arenaId = '', difficulty = 'normal' } = {}) {
    if (campaign) {
      this.modeCampaignProgress.textContent = campaign.completedChapters
        ? `${campaign.completedChapters} / ${campaign.totalChapters} chapitres terminés`
        : `${campaign.totalChapters} chapitres · progression locale`;
    }
    if (endless) {
      this.modeEndlessBest.textContent = endless.bestScore > 0
        ? `Record ${endless.bestScore.toLocaleString('fr-FR')}`
        : 'Aucun record';
      this.modeEndlessTime.textContent = endless.bestTimeMs > 0
        ? `Meilleure survie ${formatRunTime(endless.bestTimeMs)}`
        : 'Survivez, puis recommencez';
    }
    if (Array.isArray(arenas)) {
      this.modeArenaList.replaceChildren();
      for (const arena of arenas) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'arena'; 
        button.dataset.arena = arena.id;
        button.setAttribute('aria-pressed', String(arena.id === arenaId));
        button.classList.toggle('is-active', arena.id === arenaId);
        const label = document.createElement('span');
        label.className = 'arena__label';
        label.textContent = arena.label;
        const copy = document.createElement('span');
        copy.className = 'arena__copy';
        copy.textContent = arena.copy ?? '';
        button.append(label, copy);
        this.modeArenaList.append(button);
      }
      const chosen = arenas.find((arena) => arena.id === arenaId) ?? arenas[0];
      this.modeArenaNote.textContent = chosen ? `Carte choisie · ${chosen.label}` : '';
    }
    this.setDifficulty(difficulty);
    this.modeLocalNote.textContent = 'Records locaux à cet appareil. Aucun classement en ligne.';
  }

  /** "prochaine cible : Henri — au nord-est, à 7 cases" */
  setGuide(text = '') {
    const value = text ?? '';
    if (value === this.guideKey) return;
    this.guideKey = value;
    this.hudGuide.textContent = value;
    this.hudGuide.hidden = !value;
  }

  /** Relic counter beside the stage chip; hidden on village hunts. */
  setRelics(objective = null) {
    const visible = Boolean(objective && objective.totalRelics > 0 && !objective.complete);
    this.stageRelics.hidden = !visible;
    if (!visible) return;
    this.stageRelics.textContent = `${objective.relicPlural ?? 'Reliques'} ${objective.collected}/${objective.totalRelics}`;
  }

  /** Swap the objective line after a relic was taken or a door opened. */
  setObjective(text = '') {
    if (!text || this.hudObjective.textContent === text) return;
    this.hudObjective.textContent = text;
  }

  /** Title card shown during the countdown at the start of a chapter. */
  showChapterIntro({ chapter = null, stage = null, index = 0, total = 1 } = {}) {
    this.chapterNumber.textContent = `Chapitre ${chapter?.number ?? 'I'}`;
    this.chapterTitle.textContent = chapter?.label ?? 'Le Village';
    this.chapterCopy.textContent = chapter?.intro ?? '';
    this.chapterStage.textContent = `Étape ${index + 1} sur ${total}${stage?.title ? ` · ${stage.title}` : ''}`;
    this.chapterOverlay.hidden = false;
    this.chapterOverlay.classList.remove('is-in');
    void this.chapterOverlay.offsetWidth;
    this.chapterOverlay.classList.add('is-in');
  }

  hideChapterIntro() {
    this.chapterOverlay.hidden = true;
  }

  setDifficulty(id) {
    const difficulty = DIFFICULTIES[id];
    if (!difficulty) return;
    this.difficultyChip.textContent = difficulty.label;
    this.difficultyChip.dataset.level = difficulty.id;
    this.difficultyNote.textContent = difficulty.hint;
    this.difficultyNote.dataset.level = difficulty.id;
  }

  setRunTime(elapsedMs = 0, bestTimeMs = null) {
    const label = formatRunTime(elapsedMs);
    const hasBest = Number.isFinite(bestTimeMs) && bestTimeMs > 0;
    const bestLabel = hasBest ? formatRunTime(bestTimeMs) : '';
    const deltaMs = hasBest ? elapsedMs - bestTimeMs : null;
    const deltaLabel = hasBest
      ? `${deltaMs <= 0 ? '-' : '+'}${formatRunTime(Math.abs(deltaMs))}`
      : '';
    const key = `${label}|${bestLabel}|${deltaLabel}`;
    if (key === this.runTimeKey) return;
    this.runTimeKey = key;
    this.timerValue.textContent = label;
    this.timerRecord.textContent = hasBest ? `Record ${bestLabel}` : 'Record —';
    this.timerDelta.textContent = deltaLabel;
    this.timerDelta.hidden = !hasBest;
    this.timerDelta.classList.toggle('is-ahead', hasBest && deltaMs <= 0);
    this.timerDelta.classList.toggle('is-behind', hasBest && deltaMs > 0);
    this.timerElement.setAttribute(
      'aria-label',
      hasBest
        ? `Temps de la partie : ${label}. Record : ${bestLabel}. Écart : ${deltaLabel}.`
        : `Temps de la partie : ${label}. Aucun record enregistré.`,
    );
  }

  setCreaturePower({ enabled = true, cooldown = 0, limit = 0, dashing = false } = {}) {
    this.powerElement.hidden = !enabled;
    if (!enabled) return;

    const remaining = Math.max(0, cooldown);
    const progress = dashing
      ? 1
      : limit > 0
        ? Math.max(0, Math.min(1, 1 - remaining / limit))
        : 1;
    const value = dashing ? 'Active' : remaining > 0.05 ? `${Math.ceil(remaining)} s` : 'Prêt';
    const state = dashing ? 'active' : remaining > 0.05 ? 'cooling' : 'ready';
    const key = `${value}|${state}|${Math.round(progress * 25)}`;
    if (key === this.powerKey) return;
    this.powerKey = key;

    this.powerValue.textContent = value;
    this.powerFill.style.width = `${Math.round(progress * 100)}%`;
    this.powerElement.classList.toggle('is-ready', state === 'ready');
    this.powerElement.classList.toggle('is-cooling', state === 'cooling');
    this.powerElement.classList.toggle('is-active', state === 'active');
    this.powerElement.setAttribute(
      'aria-label',
      `Ruée de la Créature : ${value.toLowerCase()}.`,
    );
  }

  /** Victor's surge cycle: a visible countdown, then a named power. */
  setVictorPower({
    surging = false,
    warning = false,
    remaining = 0,
    cooldown = 0,
    interval = 6,
    duration = 3,
    speed = 0,
    power = null,
    next = null,
  } = {}) {
    this.victorElement.hidden = false;

    const progress = surging
      ? Math.max(0, Math.min(1, remaining / duration))
      : Math.max(0, Math.min(1, 1 - cooldown / interval));
    const value = surging
      ? power?.label ?? 'Rage'
      : cooldown > 0.05
        ? `${Math.ceil(cooldown)} s`
        : 'Prêt';
    const warningLabel = next?.warning ?? 'Pouvoir imminent';
    const nextLabel = warning ? warningLabel : next?.label ? `Suivant : ${next.label}` : '';
    const speedLabel =
      Number.isFinite(speed) && speed > 0
        ? `${String(Math.round(speed * 10) / 10).replace('.', ',')} c/s`
        : '—';
    const key = `${value}|${surging}|${warning}|${Math.round(progress * 25)}|${nextLabel}|${speedLabel}`;
    if (key === this.victorKey) return;
    this.victorKey = key;

    const colorPower = surging ? power : next;
    this.victorElement.style.setProperty('--victor-color', colorPower?.color ?? '#ff5c7a');
    this.victorElement.style.setProperty('--victor-soft', colorPower?.soft ?? 'rgba(255, 92, 122, 0.1)');
    this.victorElement.dataset.power = colorPower?.id ?? 'rage';
    this.victorValue.textContent = value;
    this.victorSpeed.textContent = speedLabel;
    this.victorFill.style.width = `${Math.round(progress * 100)}%`;
    this.victorElement.classList.toggle('is-active', surging);
    this.victorElement.classList.toggle('is-warning', warning);
    this.victorElement.classList.toggle('is-cooling', !surging && cooldown > 0.05);
    this.victorElement.classList.toggle('is-ready', !surging && cooldown <= 0.05);
    this.victorNext.textContent = nextLabel;
    this.victorNext.hidden = !nextLabel;
    for (const item of this.victorCycle) {
      const id = item.dataset.power;
      item.classList.toggle('is-current', Boolean(surging && power?.id === id));
      item.classList.toggle('is-next', Boolean(!surging && next?.id === id));
      item.classList.toggle('is-warning', Boolean(warning && next?.id === id));
    }
    this.victorElement.setAttribute(
      'aria-label',
      surging
        ? `Pouvoir de Victor — ${power?.label ?? 'Rage'} (${speedLabel}) : ${power?.note ?? 'il vous traque à pleine vitesse'}.`
        : warning
          ? `${warningLabel} dans ${Math.ceil(cooldown)} secondes.`
          : `Prochain pouvoir de Victor : ${next?.label ?? 'Rage'} dans ${Math.ceil(cooldown)} secondes.`,
    );
  }

  /** Countdown overlay shown over the board before the run starts. */
  showCountdown(seconds = 5) {
    const value = Math.max(1, Math.ceil(seconds));
    this.countdownValue.textContent = String(value);
    this.countdownCopy.textContent = `La course commence dans ${value} seconde${value > 1 ? 's' : ''}.`;
    this.countdownOverlay.hidden = false;
    this.countdownValue.animate?.(
      [
        { transform: 'scale(0.72)', opacity: 0.2 },
        { transform: 'scale(1)', opacity: 1 },
      ],
      { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
  }

  hideCountdown() {
    this.countdownOverlay.hidden = true;
  }

  showPause() {
    this.pauseOverlay.hidden = false;
    window.requestAnimationFrame(() => this.resumeButton.focus({ preventScroll: true }));
  }

  hidePause() {
    this.pauseOverlay.hidden = true;
  }

  showStageResult({
    outcome = 'won',
    story = null,
    timeMs = null,
    record = null,
    mapLabel = '',
    stage = null,
    chapter = null,
    nextChapter = null,
    chapterCompleted = false,
    campaignTimeMs = null,
    campaignFinal = false,
    campaignStats = null,
    rewards = null,
    nextTargetName = '',
    modeResult = null,
  } = {}) {
    const lost = outcome === 'lost';
    const title = this.stageResult.querySelector('#stage-result-title');
    const copy = this.stageResult.querySelector('#stage-result-copy');

    if (story) {
      this.resultLabel.textContent = story.label;
      title.textContent = story.title;
      copy.textContent = story.copy;
      this.resultEpilogue.textContent = story.epilogue ?? '';
      this.resultEpilogue.hidden = !story.epilogue;
    } else {
      this.resultLabel.textContent = lost ? 'Victor gagne' : 'La Créature gagne';
      title.textContent = lost ? 'Victor vous rattrape.' : 'La Créature triomphe.';
      copy.textContent = lost
        ? 'Victor vous touche avant que vous n’atteigniez la personne protégée ; dans le roman, il ne capture jamais la Créature et la poursuit jusqu’aux glaces de l’Arctique.'
        : 'Vous atteignez la personne protégée avant que Victor ne puisse vous arrêter.';
      this.resultEpilogue.textContent = '';
      this.resultEpilogue.hidden = true;
    }

    // A win between hunts is a checkpoint, not the end of the campaign.
    const intermediate = outcome === 'won' && Boolean(stage) && !stage.isFinal;
    if (intermediate) {
      this.resultLabel.textContent = stage.isChapterFinal
        ? `Chapitre ${chapter?.number ?? ''} terminé`
        : `Étape ${stage.index}/${stage.total} réussie`;
    } else if (outcome === 'won' && stage?.isFinal) {
      this.resultLabel.textContent = 'Campagne terminée';
    }

    const chapterWin = outcome === 'won' && Boolean(stage?.isChapterFinal) && Boolean(chapter);
    const xpGained = Number.isFinite(rewards?.xpGained) ? rewards.xpGained : 0;
    this.resultReward.hidden = !chapterWin;
    this.resultReward.textContent = chapterWin
      ? [
          campaignFinal
            ? `Campagne terminée · ${campaignStats?.chapters ?? 4} chapitres · ${campaignStats?.stages ?? 12} étapes`
            : chapterCompleted
              ? `Chapitre ${chapter.number} validé · ${chapter.label}. Votre progression est enregistrée.`
              : `Chapitre ${chapter.number} validé · ${chapter.label}.`,
          xpGained > 0 ? `+${xpGained} XP` : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : '';

    const unlocked = Array.isArray(rewards?.newAchievements)
      ? rewards.newAchievements
      : [];
    this.resultAchievements.hidden = unlocked.length === 0;
    this.resultAchievements.replaceChildren();
    for (const achievement of unlocked) {
      const item = document.createElement('li');
      item.className = 'result-achievements__item';
      item.textContent = `Succès · ${achievement.label}`;
      this.resultAchievements.append(item);
    }

    const showMode = Boolean(modeResult);
    this.resultModeStats.hidden = !showMode;
    if (showMode) {
      this.resultLabel.textContent = modeResult.label;
      this.resultModeScore.textContent = String(modeResult.score ?? 0);
      this.resultModeBest.textContent = String(modeResult.bestScore ?? 0);
      this.resultModeXp.textContent = modeResult.xpGained > 0 ? `+${modeResult.xpGained}` : '—';
      this.resultReward.hidden = false;
      this.resultReward.textContent = modeResult.rewardText ?? '';
    }
    const showCampaign = Boolean(campaignFinal && campaignStats);
    this.resultCampaignStats.hidden = !showCampaign;
    if (showCampaign) {
      const total = Number.isFinite(campaignStats.totalTimeMs)
        ? formatRunTime(campaignStats.totalTimeMs)
        : formatRunTime(campaignTimeMs ?? 0);
      this.resultCampaignTime.textContent = total;
      this.resultCampaignDifficulty.textContent = campaignStats.difficulty ?? 'Normal';
      this.resultCampaignXp.textContent = String(
        rewards?.totalXp ?? campaignStats.xp ?? 0,
      );
    }

    const hasTime = Number.isFinite(timeMs) && timeMs >= 0;
    this.resultStats.hidden = !hasTime;
    this.resultTime.textContent = hasTime
      ? `${formatRunTime(timeMs)}${mapLabel ? ` · ${mapLabel}` : ''}`
      : '';
    this.setResultRecord(record);

    const nextChapterLabel = nextChapter?.number
      ? `Chapitre ${nextChapter.number} · ${nextChapter.label}`
      : '';
    const stageLabel = stage?.total > 1 ? `Étape ${stage.index}/${stage.total}` : '';
    this.playAgainButton.textContent = showMode
      ? modeResult.replayLabel ?? 'Rejouer'
      : campaignFinal
        ? 'Rejouer la campagne'
        : intermediate
        ? nextChapter && nextChapter.id !== chapter?.id
          ? nextChapterLabel
          : nextTargetName
            ? `Étape suivante · ${nextTargetName}`
            : stageLabel
              ? `Étape suivante · ${stageLabel}`
              : 'Étape suivante'
        : 'Recommencer';
    this.playAgainButton.dataset.campaignTime = Number.isFinite(campaignTimeMs)
      ? String(campaignTimeMs)
      : '';
    this.setResultShareStatus('');
    this.stageResult.hidden = false;
    window.requestAnimationFrame(() => this.playAgainButton.focus({ preventScroll: true }));
  }

  setResultShareStatus(message = '') {
    this.shareStatus.textContent = message;
  }

  /** Native share first, clipboard second. Never includes a player name. */
  async shareResult(text, url) {
    const payload = {
      title: 'Frankenstein — La Créature traquée',
      text,
      url,
    };

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share(payload);
        return { shared: true, method: 'native' };
      }
    } catch (error) {
      if (error?.name === 'AbortError') return { shared: false, method: 'cancelled' };
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        return { shared: true, method: 'clipboard' };
      }
    } catch {
      // Fall through to the visible status message.
    }

    return { shared: false, method: 'unsupported' };
  }

  showLeaderboard(runs = [], { status = '' } = {}) {
    const safeRuns = Array.isArray(runs) ? runs : [];
    this.leaderboardSource.textContent = 'Records enregistrés sur cet appareil.';
    this.leaderboardStatus.textContent = status;
    this.leaderboardGroups.replaceChildren();

    // Records are scoped to a chapter, so a village time never competes with a
    // cemetery time. The full story run has its own board.
    const boards = [
      { id: RUN_BOARD_ID, label: RUN_BOARD_LABEL },
      { id: 'village', label: 'Le Village' },
      { id: 'cemetery', label: 'Le Cimetière' },
      { id: 'laboratory', label: 'Le Laboratoire' },
      { id: 'arctic', label: 'L’Arctique' },
    ];
    let groups = 0;

    for (const difficulty of DIFFICULTY_ORDER) {
      for (const board of boards) {
        const entries = safeRuns
          .filter(
            (entry) =>
              entry?.difficulty === difficulty &&
              (entry?.chapterId ?? 'village') === board.id,
          )
          .slice(0, 5);
        if (!entries.length) continue;
        groups += 1;
        const group = document.createElement('section');
        group.className = 'leaderboard__group';
        group.dataset.level = difficulty;
        group.dataset.chapter = board.id;

        const heading = document.createElement('h3');
        heading.textContent = `${DIFFICULTIES[difficulty]?.label ?? difficulty} · ${board.label}`;
        group.append(heading);

        const list = document.createElement('ol');
        list.className = 'leaderboard__list';
        entries.forEach((entry, index) => {
          const item = document.createElement('li');
          item.className = 'leaderboard__item';

          const rank = document.createElement('span');
          rank.className = 'leaderboard__rank';
          rank.textContent = String(index + 1);

          const body = document.createElement('span');
          body.className = 'leaderboard__entry';
          const time = document.createElement('span');
          time.className = 'leaderboard__time';
          time.textContent = formatRunTime(entry.timeMs);
          const meta = document.createElement('span');
          meta.className = 'leaderboard__meta';
          meta.textContent =
            [entry.name, entry.characterName, entry.mapLabel]
              .filter(Boolean)
              .join(' · ') || 'Anonyme';
          body.append(time, meta);
          item.append(rank, body);
          list.append(item);
        });
        group.append(list);
        this.leaderboardGroups.append(group);
      }
    }

    if (!groups) {
      const empty = document.createElement('p');
      empty.className = 'leaderboard__empty';
      empty.textContent = 'Aucun temps enregistré. Terminez une nuit d’histoire pour ouvrir le tableau.';
      this.leaderboardGroups.append(empty);
    }

    if (!this.leaderboardDialog.open) this.leaderboardDialog.showModal();
  }

  hideStageResult() {
    this.stageResult.hidden = true;
  }

  /** Shown on touch devices by the stylesheet; hidden by the game state. */
  setTouchControls(visible) {
    this.touchControls.hidden = !visible;
  }

  /**
   * Real chrome sizes around the board. Null fields leave the renderer's
   * previous value alone, so hiding the controls mid-run never moves the
   * board and causes a jump.
   */
  stageInsets() {
    this.placeFeedbackSlot();

    // The inset is measured from the viewport top, so use the HUD's bottom
    // edge, not its height (the shell already offsets it). Every device gets
    // that measurement, so a tall HUD can never sit over the maze.
    const hud = this.hud?.getBoundingClientRect();
    const insets = { top: hud ? Math.round(hud.bottom) : null };

    // Desktops keep the rest of the fixed insets the HUD was designed around;
    // the measured chrome is only needed where the controls take space.
    if (!window.matchMedia('(hover: none) and (pointer: coarse)').matches) return insets;

    const cluster = this.touchControls;
    if (!cluster || cluster.hidden || getComputedStyle(cluster).display === 'none') {
      return insets;
    }

    if (window.innerWidth > window.innerHeight) {
      // Landscape: pad and actions sit in the margins, not under the board.
      insets.left = Math.round(this.touchPad.getBoundingClientRect().right);
      insets.right = Math.round(window.innerWidth - this.touchActions.getBoundingClientRect().left);
      insets.bottom = 0;
      insets.side = true;
    } else {
      insets.bottom = Math.round(cluster.getBoundingClientRect().height);
      insets.left = 0;
      insets.right = 0;
      insets.side = false;
    }

    return insets;
  }

  showConsentBanner() {
    this.consentBanner.hidden = false;
  }

  hideConsentBanner() {
    this.consentBanner.hidden = true;
  }

  setSound(enabled) {
    this.soundLabels.forEach((label) => {
      label.textContent = enabled ? 'Son activé' : 'Son coupé';
    });
    this.soundButtons.forEach((button) => {
      button.setAttribute('aria-pressed', String(enabled));
      button.classList.toggle('is-muted', !enabled);
    });
  }

  /** The chrome steps aside while the closing beat plays on the board. */
  setFinishing(active) {
    this.screens.stage.classList.toggle('is-finishing', Boolean(active));
  }

  showScreen(name) {
    for (const [key, element] of Object.entries(this.screens)) {
      element.hidden = key !== name;
    }
    // The consent banner belongs to the menu, never over the board.
    if (name === 'stage') this.hideConsentBanner();
    document.body.dataset.screen = name;

    const target =
      name === 'stage'
        ? this.screens.stage
        : name === 'modes'
          ? this.endlessButton
          : this.playButton;
    window.requestAnimationFrame(() => target.focus({ preventScroll: true }));
  }

  isDialogOpen() {
    return (
      this.leaderboardDialog.open ||
      this.nameDialog.open ||
      this.howtoDialog.open ||
      this.settingsDialog.open ||
      this.cosmeticsDialog.open
    );
  }
}
