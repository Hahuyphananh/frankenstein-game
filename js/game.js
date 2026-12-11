import {
  Analytics,
  analyticsOptedOut,
  loadAnalyticsConsent,
  saveAnalyticsConsent,
} from './analytics.js';
import { AdService } from './ads/index.js';
import {
  cosmeticById,
  cosmeticCatalog,
  creatureFilter,
  dashColor,
  equipCosmetic,
  unlockCosmetic,
} from './cosmetics.js';
import { PORTAL_CONFIG } from './portal-config.js';
import {
  shareText as buildShareText,
  shareUrl as buildShareUrl,
  trafficSource as detectTrafficSource,
} from './share.js';
import {
  CAMPAIGN_STAGES,
  CHAPTERS,
  CREATURE_RULES,
  DEFAULT_PLAYER_NAME,
  DIFFICULTIES,
  FINISH_TIMING,
  PLAYER_CREATURE_PROFILE,
  RUN_BOARD_ID,
  RUN_BOARD_LABEL,
  VICTOR_POWERS,
  chapterForStage,
  difficultyForStage,
  isDifficulty,
  stagePosition,
} from './config.js';
import {
  CemeteryObjective,
  CURRENT_SPEED_SCALE,
  HAZARD_SPEED_SCALE,
  STORM_VISIBILITY,
  THIN_ICE_SPEED_SCALE,
  bearingLabel,
  cemeteryRng,
  guideTarget,
  objectiveStatus,
  planCemeteryObjective,
} from './cemetery.js';
import { Abomination, FailedExperiment, Guard } from './enemy.js';
import { directionForKey } from './input.js';
import { GameLoop } from './loop.js';
import {
  CORNER_SPAWNS,
  TILE,
  VILLAGE_MAPS,
  chooseHuntStartPositions,
  mapById,
  restoreMaze,
  walkableTiles,
} from './maze.js';
import { MenuView } from './menu.js';
import {
  ENDLESS_ARENAS,
  endlessArenaForRun,
  endlessScore,
  endlessTierFor,
} from './modes.js';
import { RunTimer, formatRunTime } from './timer.js';
import { TouchControls } from './touch.js';
import {
  awardChapterWin,
  clearLeaderboard,
  clearModeRecords,
  clearTutorialState,
  fastestTimeForDifficulty,
  loadCosmetics,
  loadLeaderboard,
  loadModeState,
  loadPlayerName,
  loadRewards,
  loadProgress,
  loadTutorialState,
  markChapterComplete,
  recordEndlessRun,
  recordLeaderboardRun,
  saveCosmetics,
  savePlayerName,
  saveTutorialState,
} from './storage.js';
import {
  PROTECTED_CHARACTERS,
  PlayerCreature,
  STORY_RULES,
  StoryLevel,
} from './story.js';
import { Tutorial } from './tutorial.js';
import { VictorHunter } from './victor.js';

/** Start-of-run countdown shown over the board before the clock starts. */
const COUNTDOWN_SECONDS = 3;

/** Result copy for a cemetery stage, which has no protected person. */
const CRYPT_WIN = Object.freeze({
  label: 'La Créature gagne',
  title: 'Le caveau se referme sur Victor.',
  copy: 'Vous franchissez la grille du caveau et disparaissez dans les galeries. Victor reste seul entre les tombes de Plainpalais.',
  epilogue: 'La Créature a encore une longueur d’avance.',
  ending: 'creatureWin',
});

const CRYPT_LOSS = Object.freeze({
  label: 'Victor gagne',
  title: 'Victor vous rattrape entre les tombes.',
  copy: 'Victor vous touche avant la grille du caveau. À Plainpalais, la traque ne s’arrête jamais vraiment.',
  epilogue: '',
  ending: 'creatureCaught',
});

/** Chapter III result copy: the laboratory wins by escaping, not by a kill. */
const LAB_WIN = Object.freeze({
  label: 'La Créature gagne',
  title: 'La chambre s’ouvre sur la nuit.',
  copy: 'Vous coupez le courant, franchissez la porte et laissez l’atelier tourner à vide derrière vous. Victor reste sous Ingolstadt avec ses machines.',
  epilogue: 'La Créature a encore une longueur d’avance.',
  ending: 'creatureWin',
});

const LAB_LOSS = Object.freeze({
  label: 'Victor gagne',
  title: 'Victor vous rattrape dans l’atelier.',
  copy: 'Victor vous touche avant la sortie. Sous Ingolstadt, les machines continuent de tourner sans personne pour les arrêter.',
  epilogue: '',
  ending: 'creatureCaught',
});

/** The Abomination brought the finale to an end. */
const LAB_BOSS_LOSS = Object.freeze({
  label: 'L’Abomination gagne',
  title: 'L’Abomination vous attrape.',
  copy: 'La chose que vous avez laissée dans la cuve vous rejoint avant la porte. L’atelier a enfin son gardien.',
  epilogue: '',
  ending: 'abominationCaught',
});

/** Chapter IV result copy. The campaign ends on the ice, as in the novel. */
const ARCTIC_WIN = Object.freeze({
  label: 'La Créature gagne',
  title: 'La mer de glace vous garde.',
  copy: 'Vous franchissez la barrière et disparaissez dans la tempête. Victor s’agenouille dans la neige, à bout de forces, tandis que la trace de la Créature se referme derrière elle.',
  epilogue: 'La chasse s’achève loin des hommes. Le froid ne rend personne meilleur.',
  ending: 'creatureWin',
});

const ARCTIC_LOSS = Object.freeze({
  label: 'Victor gagne',
  title: 'Victor vous rejoint dans la neige.',
  copy: 'Victor vous touche avant la barrière de glace. Le vent efface vos pas, et l’Arctique ne rendra ni l’un ni l’autre à la lumière.',
  epilogue: '',
  ending: 'creatureCaught',
});

/**
 * Application state machine. Owns the menu ⇄ stage transition, actors, the
 * pause state and results. The player is the Creature; Victor is AI.
 */
export class Game {
  constructor({ settings, audio, renderer, keyboard, maze, persist }) {
    this.settings = settings;
    this.audio = audio;
    this.renderer = renderer;
    this.keyboard = keyboard;
    this.maze = maze;
    this.persist = persist;
    this.screen = 'menu';
    this.stageStatus = 'idle';
    this.finisher = null;
    this.player = null;
    this.creature = null;
    this.story = null;
    this.currentDifficulty = null;
    this.lastResult = null;
    this.lastStarts = null;
    this.warningPlayed = false;
    this.countdownRemaining = 0;
    this.countdownShown = 0;
    this.runTimer = new RunTimer();
    this.playerName = loadPlayerName();
    // Onboarding only runs for a player who has never seen it, or who asked
    // to replay it from the menu. It lives over the board, never in a dialog.
    this.tutorial = new Tutorial({
      onTip: (tip) => this.view?.setTutorialTip(tip),
      onFinish: (state) => this.finishTutorial(state),
    });
    this.tutorialSeen = loadTutorialState();
    this.replayTutorial = false;
    this.movedThisRun = false;
    this.dashedThisRun = false;
    this.victorAlert = 'patrol';
    this.alertCooldown = 0;
    this.pendingRun = null;
    // Do Not Track / Global Privacy Control win over any stored choice.
    this.consent = analyticsOptedOut() ? 'denied' : loadAnalyticsConsent();
    this.analytics = new Analytics({ consent: this.consent });
    this.tutorialStartedAt = 0;
    this.bestTimeMs = null;
    this.mapIndex = 0;
    this.currentMap = null;
    this.currentStage = null;
    this.currentChapter = null;
    this.objective = null;
    this.guards = [];
    this.boss = null;
    this.bossAwake = false;
    this.currentLive = false;
    this.storySealed = false;
    this.stormActive = false;
    this.stormWarned = false;
    this.stormAlertCooldown = 0;
    this.shelterAnnounced = false;
    this.iceAnnounced = false;
    this.lastCreatureTile = null;
    this.finalSprint = false;
    this.passageCooldown = 0;
    this.chapterIntro = false;
    this.campaign = null;
    this.pendingNextStage = false;
    this.totalTimeMs = 0;
    this.mode = 'campaign';
    this.modeRun = null;
    this.modeState = loadModeState();
    this.modeHudTimer = 0;
    this.modeTierKey = '';
    // Endless map choice; null falls back to the deterministic rotation.
    this.modeArenaId = null;
    this.guideCooldown = 0;
    this.cosmetics = loadCosmetics();
    this.adBusy = false;
    this.adPausedStage = false;
    this.ads = new AdService({
      config: PORTAL_CONFIG.ads,
      hooks: {
        pause: () => this.onAdPause(),
        resume: () => this.onAdResume(),
      },
    });

    this.view = new MenuView({
      onPlay: () => this.showModes('campaign'),
      onModes: () => this.showModes('campaign'),
      onModesEndless: () => this.showModes('endless'),
      onModeCampaign: () => this.play(),
      onModeEndless: () => this.startMode('endless'),
      onArena: (id) => this.selectArena(id),
      onModesBack: () => this.backToMenu(),
      onPlayAgain: () => this.advance(),
      onRestart: () => this.restart(),
      onBack: () => this.backToMenu(),
      onResume: () => this.resume(),
      onDifficulty: (id) => this.setDifficulty(id),
      onSound: () => this.toggleSound(),
      onLeaderboard: () => this.openLeaderboard(),
      onLeaderboardClosed: () => this.audio.play('close'),
      onResetRecords: () => this.resetRecords(),
      onNameSubmit: (name) => this.submitPlayerName(name),
      onCancelName: () => this.cancelNamePrompt(),
      onPrivacy: () => this.openPrivacy(),
      onConsent: (choice) => this.handleConsent(choice),
      onTutorialSkip: () => this.skipTutorial(),
      onReplayTutorial: () => this.replayTutorialNow(),
      onCosmetics: () => this.openCosmetics(),
      onCosmeticAction: (id, action) => this.handleCosmeticAction(id, action),
      onShareResult: () => this.shareResult(),
    });

    this.touch = new TouchControls({
      directionButtons: document.querySelectorAll('[data-touch-dir]'),
      dashButtons: document.querySelectorAll('[data-touch-dash]'),
      pauseButtons: document.querySelectorAll('[data-touch-pause]'),
      onDirection: (direction) => this.handleDirection(direction),
      onDash: () => this.handleDash(),
      onPause: () => this.togglePause(),
      onTap: (x, y) => this.handleTap(x, y),
      isActive: () => this.screen === 'stage' && this.stageStatus === 'playing',
    });

    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: () => this.renderer.draw(),
    });
  }

  init() {
    this.view.applySettings(this.settings);
    this.applyCosmetics();
    this.view.setSponsor(PORTAL_CONFIG.sponsor);
    this.trackLanding();
    this.ads.loadingStart();
    this.ads.init().then((ready) => {
      this.ads.loadingStop();
      if (ready) this.ads.gameplayStop();
      if (this.view.cosmeticsDialog.open) this.refreshCosmetics();
    });
    this.view.showScreen('menu');
    this.renderer.setScreen('menu');
    this.keyboard.onKeyDown((event) => this.handleKey(event));
    // Orientation and window changes move the HUD and the touch cluster.
    window.addEventListener('resize', () => {
      if (this.screen !== 'stage') return;
      window.requestAnimationFrame(() => this.syncStageInsets());
    });
    if (this.consent === null) this.view.showConsentBanner();
    this.refreshModes();
    // A UTC day can turn over while the mode screen is open.
    window.setInterval(() => {
      if (this.screen === 'modes') this.refreshModes();
    }, 60000);
    this.loop.start();
  }

  /** "Confidentialité": reopen the choice so consent can be withdrawn. */
  openPrivacy() {
    this.view.showConsentBanner();
    this.audio.play('open');
  }

  /**
   * Marketing attribution without storing a full referrer URL. Only the
   * campaign source or the referring hostname leaves the page.
   */
  trafficSource() {
    return detectTrafficSource({
      href: window.location.href,
      referrer: document.referrer,
      hostname: window.location.hostname,
    });
  }

  trackLanding() {
    this.analytics.track('landing_view', { trafficSource: this.trafficSource() });
  }

  shareUrl() {
    return buildShareUrl(window.location.href);
  }

  /** No player name, account or free text is included in a shared result. */
  shareText(result = this.lastResult) {
    return buildShareText(result);
  }

  async shareResult() {
    const result = this.lastResult;
    if (!result) return;

    const outcome = await this.view.shareResult(this.shareText(result), this.shareUrl());
    this.analytics.track('share_result', {
      mode: result.mode ?? this.mode,
      outcome: result.outcome,
      method: outcome.method,
      shared: outcome.shared,
    });

    if (outcome.shared) {
      this.view.setResultShareStatus(
        outcome.method === 'native'
          ? 'Résultat partagé.'
          : 'Résultat copié. Collez-le où vous voulez.',
      );
    } else if (outcome.method !== 'cancelled') {
      this.view.setResultShareStatus(
        'Partage indisponible dans ce navigateur. Le résultat reste sur cet appareil.',
      );
    }
  }

  /** Cosmetic slots are visual only; no gameplay value is read here. */
  applyCosmetics() {
    this.renderer.setCosmetics({
      creatureFilter: creatureFilter(this.cosmetics),
      dashColor: dashColor(this.cosmetics),
    });
  }

  cosmeticViewModel(status = '') {
    const rewards = loadRewards();
    return {
      items: cosmeticCatalog(this.cosmetics, rewards),
      xp: rewards.xp,
      rewardedSupported: this.ads.supported,
      status,
    };
  }

  openCosmetics() {
    this.view.showCosmetics(this.cosmeticViewModel());
    this.audio.play('open');
  }

  refreshCosmetics(status = '') {
    if (!this.view.cosmeticsDialog.open) return;
    this.view.renderCosmetics(this.cosmeticViewModel(status));
  }

  handleCosmeticAction(id, action) {
    if (action === 'equip') {
      const next = equipCosmetic(this.cosmetics, id, loadRewards());
      if (!next) {
        this.refreshCosmetics('Cette apparence n’est pas encore débloquée.');
        return;
      }
      this.cosmetics = next;
      saveCosmetics(this.cosmetics);
      this.applyCosmetics();
      this.analytics.track('cosmetic_equipped', {
        cosmeticId: id,
        slot: cosmeticById(id)?.slot ?? '',
      });
      this.refreshCosmetics('Apparence équipée.');
      this.audio.play('confirm');
      return;
    }

    if (action === 'rewarded') this.unlockCosmeticWithAd(id);
  }

  /** A rewarded unlock is granted only after the SDK's completion callback. */
  async unlockCosmeticWithAd(id) {
    if (this.adBusy) return;
    const cosmetic = cosmeticById(id);
    if (!cosmetic?.requirement?.rewarded) return;
    if (!this.ads.supported) {
      this.refreshCosmetics('La publicité n’est pas disponible sur cette version.');
      return;
    }

    this.adBusy = true;
    // The dialog is a top-layer element; close it so the blocking ad overlay
    // is visible and the player cannot click through the request.
    this.view.cosmeticsDialog.close();
    this.view.showAdOverlay();
    let status = '';
    try {
      const result = await this.ads.requestRewarded('cosmetic');
      this.analytics.track('ad_rewarded', {
        placement: 'cosmetic',
        completed: result.completed,
        reason: result.reason,
        provider: this.ads.providerId,
      });

      if (!result.completed) {
        status = 'La publicité n’a pas été terminée. Aucun déblocage.';
        return;
      }

      const next = unlockCosmetic(this.cosmetics, id);
      if (!next) {
        status = 'Ce déblocage n’est pas disponible.';
        return;
      }
      this.cosmetics = next;
      saveCosmetics(this.cosmetics);
      this.applyCosmetics();
      this.analytics.track('cosmetic_unlocked', {
        cosmeticId: id,
        slot: cosmetic.slot,
        provider: this.ads.providerId,
      });
      status = 'Apparence débloquée. Vous pouvez l’équiper.';
      this.audio.play('confirm');
    } catch (error) {
      console.warn('[FRANKENSTEIN] Rewarded cosmetic failed.', error);
      status = 'La publicité n’a pas pu être affichée. Aucun déblocage.';
    } finally {
      this.adBusy = false;
      this.onAdResume();
      this.view.hideAdOverlay();
      this.view.showCosmetics(this.cosmeticViewModel(status));
    }
  }

  /** Portal pause: stop the clock, freeze actors and mute the game. */
  onAdPause() {
    if (this.adPausedStage) return;
    this.adPausedStage = this.stageStatus === 'playing';
    if (this.adPausedStage) {
      this.stageStatus = 'ad';
      this.runTimer.pause();
      this.freezeActors();
      this.syncTouchControls();
      this.ads.gameplayStop();
    }
    this.audio.setEnabled(false);
  }

  /** Portal resume: restore the exact state the ad interrupted. */
  onAdResume() {
    if (this.adPausedStage) {
      this.adPausedStage = false;
      if (this.screen === 'stage') {
        this.stageStatus = 'playing';
        this.runTimer.resume();
        this.syncTouchControls();
        this.ads.gameplayStart();
      }
    }
    this.audio.setEnabled(this.settings.sound);
    this.view.hideAdOverlay();
  }

  /**
   * Interstitials are requested only from a result screen, never while the
   * player can move. A failure or frequency cap simply continues the flow.
   */
  async maybeInterstitial(placement) {
    if (this.adBusy || !this.ads.supported) return false;
    if (!this.ads.canShowInterstitial()) return false;

    this.adBusy = true;
    this.view.showAdOverlay();
    try {
      const result = await this.ads.requestInterstitial(placement);
      this.analytics.track('ad_interstitial', {
        placement,
        completed: result.completed,
        reason: result.reason,
        provider: this.ads.providerId,
      });
      return result.completed;
    } catch (error) {
      console.warn('[FRANKENSTEIN] Interstitial failed.', error);
      return false;
    } finally {
      this.adBusy = false;
      this.onAdResume();
      this.view.hideAdOverlay();
    }
  }

  handleConsent(choice) {
    if (choice !== 'granted' && choice !== 'denied') return;
    // Global Privacy Control / Do Not Track is a binding opt-out; an explicit
    // click cannot override the browser signal.
    if (choice === 'granted' && analyticsOptedOut()) choice = 'denied';

    this.consent = choice;
    saveAnalyticsConsent(choice);
    this.analytics.setConsent(choice === 'granted');
    this.view.hideConsentBanner();
    if (choice === 'granted') {
      this.analytics.track('consent_granted');
      this.trackLanding();
    }
    this.audio.play(choice === 'granted' ? 'confirm' : 'close');
  }

  update(dt) {
    this.renderer.update(dt);
    if (this.screen !== 'stage') return;

    // Three-second start countdown: the board is visible, the actors stay put
    // and the run clock has not started yet.
    if (this.stageStatus === 'countdown') {
      this.countdownRemaining = Math.max(0, this.countdownRemaining - dt);
      const shown = Math.ceil(this.countdownRemaining);
      if (shown > 0 && shown !== this.countdownShown && !this.chapterIntro) {
        this.countdownShown = shown;
        this.view.showCountdown(shown);
      }
      if (this.countdownRemaining <= 0) this.beginPlay();
      return;
    }

    if (this.stageStatus === 'finishing') {
      this.updateFinisher(dt);
      return;
    }

    if (this.stageStatus !== 'playing') return;
    if (!this.player || !this.creature) return;

    // The story is timed as one run from the first hunt to the last; chapters
    // still keep their own split for the chapter records.
    this.view.setRunTime(this.runElapsedMs(), this.bestTimeMs);
    const creature = this.creature;
    // Chapter III's floor banks and Chapter IV's weather run on one stage
    // clock; sample them before the step.
    this.objective?.tick(dt);
    const arctic = this.objective?.kind === 'arctic';
    const live = Boolean(
      this.objective?.currentLiveAt(creature.col, creature.row),
    );
    this.currentLive = live;

    // A snowstorm shortens every hunter's sight. The storm is on a fixed
    // cycle and warns before it rises, so it never feels random.
    const storm = Boolean(arctic && this.objective?.stormActive());
    const visibility = storm ? STORM_VISIBILITY : 1;
    if (this.player) this.player.visibilityScale = visibility;
    for (const guard of this.guards) guard.visibilityScale = visibility;
    this.syncStorm(storm, dt);

    // An abandoned shelter is the one place Victor and his patrols lose the
    // Creature: they cannot see or hear into it, though contact still counts.
    const concealed = Boolean(
      arctic && this.objective?.shelterAt(creature.col, creature.row),
    );
    this.syncShelter(concealed);

    // Consecrated mist slows the walk and a dash cuts through it. Live current
    // is nastier: it slows more and refuses the dash. Broken ice drags hardest.
    const misty = Boolean(this.objective?.hazardAt(creature.col, creature.row));
    const thinBroken = Boolean(
      arctic && this.objective?.brokenThinIceAt(creature.col, creature.row),
    );
    creature.terrainScale = live
      ? CURRENT_SPEED_SCALE
      : thinBroken
        ? THIN_ICE_SPEED_SCALE
        : misty
          ? HAZARD_SPEED_SCALE
          : 1;

    this.trackArcticIce(creature);

    // Victor hunts the Creature; the Creature responds to player input and
    // the protected person flees from the Creature. Victor also needs the
    // protected person's tile: half his patrol beats sweep around her.
    this.player.update(dt, {
      goal: creature,
      protected: this.storySealed ? null : this.story?.elizabeth ?? null,
      concealed,
    });
    creature.update(dt);
    if (!this.storySealed) this.story?.update(dt, { creature });
    if (!this.storySealed) {
      const reached = this.story?.takeReached(creature);
      if (reached) this.onStoryTargetReached(reached);
    }
    this.updateObjective(dt);
    this.syncGuide(dt);
    // Patrol enemies read the Creature's fresh tile and update after the
    // objective, so an alarm outranks a pickup card when both land in a frame.
    for (const guard of this.activeGuards()) {
      guard.update(dt, { goal: creature, concealed });
    }
    if (this.mode !== 'campaign' && this.updateMode(dt)) return;
    if (this.bossAwake && this.boss) this.boss.update(dt, { goal: creature });
    // After the enemies, so the wake-up card cannot be overwritten by a shout
    // that happened in the same frame.
    this.checkBossWake();

    if (arctic) {
      const broke = this.objective?.updateThinIce(dt, creature) ?? [];
      if (broke.length) this.iceBroke(broke);
    }
    this.syncCreaturePower();
    this.syncVictorPower();
    this.syncVictorAlert(dt);
    // Last, so the finale card outranks a same-frame sighting or weather card.
    this.checkArcticFinale();
    this.updateTutorial(dt);
    this.syncDashFeedback();

    // Reaching the target wins before a same-frame catch.
    if (this.stageWon()) {
      this.beginFinisher();
      return;
    }
    if (creature.touches(this.player)) {
      if (this.mode !== 'campaign') this.endMode('lost', 'creatureCaught');
      else this.endRun('lost', 'creatureCaught');
      return;
    }
    // Walking into a sentinel or a failed experiment costs the alarm, never
    // the run. The finale's Abomination is the exception: once awake and
    // hunting, its touch ends the chase.
    for (const guard of this.guards) {
      if (guard.touches(creature)) guard.startle(creature);
    }
    if (this.bossAwake && this.boss && this.boss.touches(creature)) {
      if (this.boss.alerted) {
        this.endRun('lost', 'abominationCaught');
        return;
      }
      this.boss.startle(creature);
    }
    if (this.player.clone && creature.touches(this.player.clone)) {
      if (this.mode !== 'campaign') this.endMode('lost', 'cloneCaught');
      else this.endRun('lost', 'cloneCaught');
    }
  }

  /**
   * Chapter II/III bookkeeping, read after the creature's step: relics are
   * taken on contact, levers are thrown by standing on them, the doors open
   * once their condition is met, and a vent/passage teleports the creature
   * with a short cooldown.
   */
  updateObjective(dt) {
    this.passageCooldown = Math.max(0, this.passageCooldown - dt);
    const objective = this.objective;
    if (!objective || this.stageStatus !== 'playing' || !this.creature) return;
    const creature = this.creature;
    const laboratory = objective.kind === 'laboratory';
    const config = this.currentStage?.objective ?? {};

    const relic = objective.takeRelic(creature.col, creature.row);
    if (relic) {
      this.audio.play('pickup');
      this.renderer.relicEffect(relic);
      this.view.setObjective(objectiveStatus(this.currentStage, objective));
      this.view.setRelics(objective);
      const noun = config.relicLabel ?? 'relique';
      const plural = config.relicPlural ?? 'reliques';
      this.view.showAlert({
        tone: 'good',
        title: objective.complete
          ? laboratory
            ? 'Tous les fusibles sont posés'
            : 'Le sceau cède'
          : `${noun.charAt(0).toUpperCase()}${noun.slice(1)} trouvé${noun.endsWith('s') ? 's' : ''}`,
        copy: objective.complete
          ? laboratory
            ? 'Le circuit est complet. Il reste à couper le courant.'
            : 'Toutes les reliques sont réunies. Le caveau s’ouvre.'
          : `${plural} : ${objective.collected}/${objective.totalRelics}.`,
      });
    }

    const lever = objective.pressSwitchAt(creature.col, creature.row);
    if (lever) {
      this.audio.play(lever.cutPower ? 'power' : 'switch');
      this.renderer.switchEffect(lever.tile);
      if (lever.cutPower) this.renderer.powerEffect();
      this.view.setObjective(objectiveStatus(this.currentStage, objective));
      this.view.setRelics(objective);
      this.view.showAlert({
        tone: 'good',
        title: lever.cutPower ? 'Le courant tombe' : 'Levier actionné',
        copy: lever.cutPower
          ? 'Les arcs s’éteignent et la chambre se déverrouille. La sortie est ouverte.'
          : `Levier : ${objective.switchesPressed}/${objective.totalSwitches}.`,
        duration: lever.cutPower ? 3200 : 2400,
      });
      this.analytics.track('lab_switch', {
        cutPower: lever.cutPower,
        pressed: objective.switchesPressed,
        total: objective.totalSwitches,
        stageIndex: (this.campaign?.stageIndex ?? 0) + 1,
      });
    }

    if (!objective.doorsOpen && objective.readyToOpen && objective.hasDoors) {
      this.openCryptDoors();
    }

    if (this.passageCooldown <= 0) {
      const target = objective.passageAt(creature.col, creature.row);
      if (target) this.enterCryptPassage(creature, target);
    }
  }

  /** The relics have all been found: turn every door tile into a real street. */
  openCryptDoors() {
    const objective = this.objective;
    if (!objective || objective.doorsOpen) return;
    objective.doorsOpen = true;

    for (const door of objective.doorTiles) {
      this.maze.tiles[door.row][door.col] = TILE.EMPTY;
    }
    this.renderer.invalidateMaze();
    this.renderer.gateEffect(objective.doorTiles);
    this.audio.play('gate');

    // Opening the crypt changes the walkable graph: every cached path is now
    // suspect, including the ones Victor and the protected person are using.
    this.player?.invalidatePathing?.();
    this.creature?.invalidatePathing?.();
    this.story?.elizabeth?.invalidatePathing?.();
    for (const guard of this.guards) guard.invalidatePathing?.();
    this.boss?.invalidatePathing?.();
    this.view.setObjective(objectiveStatus(this.currentStage, objective));
    this.view.setRelics(objective);

    if (this.storySealed && this.story?.elizabeth) {
      const door = objective.doorTiles[0];
      if (door) this.story.elizabeth.teleportTo(door);
      this.storySealed = false;
      this.renderer.setStorySealed(false);
      this.view.showAlert({
        tone: 'good',
        title: 'Le caveau est ouvert',
        copy: 'Elizabeth est là. Atteignez-la avant que Victor ne vous rattrape.',
        duration: 3600,
      });
    } else if (objective.kind === 'laboratory') {
      this.view.showAlert({
        tone: 'good',
        title: 'La chambre s’ouvre',
        copy: 'Les vérins cèdent. La sortie est ouverte — Victor est toujours derrière vous.',
        duration: 3600,
      });
    } else if (objective.kind === 'arctic') {
      this.view.showAlert({
        tone: 'good',
        title: 'La barrière de glace cède',
        copy: 'Le passage est ouvert. Le navire n’est plus loin — ne laissez pas Victor vous rejoindre.',
        duration: 3600,
      });
    } else {
      this.view.showAlert({
        tone: 'good',
        title: 'La grille s’ouvre',
        copy: 'Franchissez la porte du caveau pour échapper à Victor.',
        duration: 3600,
      });
    }
  }

  /** The finale's main threat wakes the moment its exit is unsealed. */
  checkBossWake() {
    const objective = this.objective;
    if (!this.boss || this.bossAwake || !objective) return;
    if (objective.kind !== 'laboratory' || !objective.readyToOpen) return;

    this.bossAwake = true;
    this.boss.dormant = false;
    this.audio.play('experimentAlarm');
    this.renderer.bossWakeEffect?.(this.boss.x, this.boss.y);
    this.view.setObjective(objectiveStatus(this.currentStage, objective));
    this.view.showAlert({
      tone: 'danger',
      title: 'L’Abomination s’éveille',
      copy: 'La cuve se vide. Gagnez la sortie avant qu’elle ne vous rejoigne.',
      duration: 3800,
    });
    this.analytics.track('boss_awake', {
      stageIndex: (this.campaign?.stageIndex ?? 0) + 1,
      difficulty: this.currentDifficulty?.id ?? 'normal',
    });
  }

  /** Weather cards, once per transition, never every frame. */
  syncStorm(active, dt) {
    if (!this.objective?.storm) return;
    this.stormAlertCooldown = Math.max(0, this.stormAlertCooldown - dt);
    const warning = !active && this.objective.stormWarning();

    if (warning && !this.stormWarned) {
      this.stormWarned = true;
      if (this.mode === 'campaign') {
        this.view.setObjective(objectiveStatus(this.currentStage, this.objective));
      }
      if (this.stormAlertCooldown <= 0) {
        this.stormAlertCooldown = 2.5;
        this.view.showAlert({
          title: 'La tempête monte',
          copy: 'Le vent va réduire la vue de tous. Repérez un abri avant la rafale.',
          tone: 'muted',
          duration: 2400,
        });
        this.audio.play('storm');
      }
    } else if (!warning) {
      this.stormWarned = false;
    }

    if (active !== this.stormActive) {
      this.stormActive = active;
      if (this.mode === 'campaign') {
        this.view.setObjective(objectiveStatus(this.currentStage, this.objective));
      }
      if (this.stormAlertCooldown <= 0) {
        this.stormAlertCooldown = 2.5;
        this.view.showAlert({
          title: active ? 'La tempête vous aveugle' : 'Le vent tombe',
          copy: active
            ? 'Victor ne voit plus loin que quelques pas. Avancez, ou mettez-vous à l’abri.'
            : 'La neige retombe. La traque reprend son cours.',
          tone: active ? 'danger' : 'safe',
          duration: 2200,
        });
        this.audio.play('storm');
      }
    }
  }

  /** One card when the Creature enters or leaves a shelter. */
  syncShelter(concealed) {
    if (!this.objective?.shelterAt) return;
    if (concealed && !this.shelterAnnounced) {
      this.shelterAnnounced = true;
      this.view.showAlert({
        title: 'À l’abri du vent',
        copy: 'Sous le toit, Victor et ses patrouilles ne peuvent ni vous voir ni vous entendre.',
        tone: 'safe',
        duration: 2200,
      });
      this.audio.play('confirm');
    } else if (!concealed) {
      this.shelterAnnounced = false;
    }
  }

  /** Ice keeps one tile of momentum; the card explains the first slide. */
  trackArcticIce(creature) {
    if (!this.objective?.iceAt) return;
    const key = `${creature.col},${creature.row}`;
    if (key === this.lastCreatureTile) return;
    this.lastCreatureTile = key;
    if (!this.objective.iceAt(creature.col, creature.row)) return;
    if (!creature.direction || creature.dashing) return;

    creature.slipFor = 1;
    if (!this.iceAnnounced) {
      this.iceAnnounced = true;
      this.view.showAlert({
        title: 'La glace ne pardonne pas',
        copy: 'Sur la plaque gelée, la Créature garde son élan une case de plus. Anticipez vos virages.',
        tone: 'muted',
        duration: 2400,
      });
    }
  }

  iceBroke(tiles) {
    const first = tiles?.[0];
    if (first) this.renderer.thinIceBreakEffect?.(first.col + 0.5, first.row + 0.5);
    this.audio.play('shatter');
    this.view.showAlert({
      title: 'La glace cède',
      copy: 'L’eau noire ralentit la Créature. Ne vous attardez pas sur une plaque fissurée.',
      tone: 'danger',
      duration: 2300,
    });
  }

  /** The final map earns a locked storm once the last barrier opens. */
  checkArcticFinale() {
    if (this.mode !== 'campaign' || this.finalSprint || !this.objective) return;
    if (this.objective.kind !== 'arctic' || !this.objective.readyToOpen) return;
    if (!this.currentStage || !stagePosition(this.currentStage).isChapterFinal) return;

    this.finalSprint = true;
    this.objective.stormLocked = true;
    // The storm is now permanent; mark it seen so the generic weather card
    // does not overwrite the finale card on the next frame.
    this.stormActive = true;
    this.stormAlertCooldown = 4;
    this.view.showAlert({
      title: 'La dernière course',
      copy: 'La barrière cède et la tempête se referme. Le navire est droit devant — courez.',
      tone: 'danger',
      duration: 4200,
    });
    this.audio.play('storm');
    this.analytics.track('arctic_final_sprint', {
      difficulty: this.currentDifficulty?.id ?? 'normal',
    });
  }

  /**
   * A patrol enemy spotted the Creature. The shout is the alert system: it
   * plays a distinct sound, paints a ring, shows one plain-language card, and
   * hands the tile to Victor through investigate() — his own search AI does
   * the rest, so no enemy needs a copy of his controller.
   */
  enemyAlerted(tile, enemy) {
    if (this.modeRun?.encounters) this.modeRun.encounters.add(enemy);
    const kind = enemy?.kind ?? 'guard';
    const experiment = kind === 'experiment' || kind === 'abomination';
    this.audio.play(experiment ? 'experimentAlarm' : 'guardAlarm');
    this.renderer.guardAlertEffect(
      enemy?.x ?? tile.col + 0.5,
      enemy?.y ?? tile.row + 0.5,
    );
    this.player?.investigate?.(tile, {
      memory: this.currentDifficulty?.victorMemory ?? 1.3,
    });
    this.view.showAlert({
      tone: 'danger',
      title:
        kind === 'abomination'
          ? 'L’Abomination vous a vu'
          : experiment
            ? 'Une créature ratée vous a entendu'
            : 'Une sentinelle vous a vu',
      copy: experiment
        ? 'Son cri roule dans les couloirs et Victor sait où vous êtes. Coupez la ligne de vue.'
        : 'Son sifflet prévient Victor : il connaît votre position. Brisez la ligne de vue.',
      duration: 2800,
    });
    this.analytics.track('enemy_alert', {
      kind,
      difficulty: this.currentDifficulty?.id ?? 'normal',
      stageIndex: (this.campaign?.stageIndex ?? 0) + 1,
      guardCount: this.guards.length,
    });
  }

  /** A crypt mouth: one-way, with a cooldown so it cannot bounce twice. */
  enterCryptPassage(creature, target) {
    const from = { col: creature.col, row: creature.row };
    if (!creature.teleportTo(target)) return;
    this.passageCooldown = 0.9;
    creature.invalidatePathing?.();
    this.renderer.cryptEffect(from, target);
    this.audio.play('crypt');
    const arctic = this.objective?.kind === 'arctic';
    this.view.showAlert({
      tone: 'info',
      title: arctic ? 'La fissure vous avale' : 'Passage du caveau',
      copy: arctic
        ? 'La crevasse vous recrache plus loin sur la glace.'
        : 'Les galeries vous recrachent plus loin dans le cimetière.',
      duration: 1800,
    });
  }

  /** Chapter II wins on the opened crypt door; a rescue wins on Elizabeth. */
  stageWon() {
    const objective = this.objective;
    const creature = this.creature;
    if (!creature) return false;
    if (this.mode === 'endless') return false;
    if (!objective) return Boolean(this.story?.allReached);
    if (!objective.complete) return false;
    if (objective.kind === 'rescue') return Boolean(this.story?.allReached);
    return objective.doorAt(creature.col, creature.row);
  }

  /** One clock for the whole story run, not one per stage. */
  runElapsedMs() {
    const stage = this.runTimer.elapsed();
    return this.mode === 'campaign' ? this.totalTimeMs + stage : stage;
  }

  /**
   * One of the village's three people has been reached. The others stay on
   * the board, so the hunt continues until all three are found.
   */
  onStoryTargetReached(target) {
    const story = this.story;
    if (!story) return;
    const remaining = story.activeTargets;
    this.audio.play('pickup');
    this.view.setObjective(this.storyObjectiveText());
    this.view.showAlert({
      tone: 'good',
      title: `${target.character.name} rejoint`,
      copy: remaining.length
        ? `Encore ${remaining.length} personne${remaining.length > 1 ? 's' : ''} dans la nuit : ${remaining.map((entry) => entry.character.name).join(', ')}.`
        : 'Les trois sont là. La nuit du village est terminée — la suite vous attend.',
      duration: 2800,
    });
    this.renderer.relicEffect?.({ col: target.actor.col, row: target.actor.row });
    this.analytics.track('story_target_reached', {
      characterId: target.character.id,
      remaining: remaining.length,
      stageId: this.currentStage?.id ?? '',
    });
  }

  /** Clear, numbered instructions for the village hunt. */
  storyObjectiveText() {
    const targets = this.story?.targets ?? [];
    if (!targets.length) return '';
    const remaining = targets.filter((target) => !target.reached);
    const done = targets.length - remaining.length;
    if (!remaining.length) return `Les ${targets.length} personnes sont atteintes.`;
    return `Étape ${done + 1} sur ${targets.length} · Rejoignez ${remaining.map((entry) => entry.character.name).join(', ')} (${done}/${targets.length} atteints).`;
  }

  /** Names, distance and compass side of the next thing to walk to. */
  syncGuide(dt = 0) {
    this.guideCooldown = Math.max(0, this.guideCooldown - dt);
    if (this.guideCooldown > 0) return;
    this.guideCooldown = 0.25;

    const creature = this.creature;
    if (this.mode !== 'campaign' || !creature) {
      this.view.setGuide('');
      return;
    }

    // The village has no objective: guide to the nearest of its three people.
    // The cemetery rescue only reveals Elizabeth once the crypt is open, so
    // before that the relic/door guide stays authoritative.
    // Always name the same person until they are reached, so the direction
    // line does not flicker between two equally valid targets.
    const storyTarget =
      !this.storySealed && (!this.objective || this.objective.doorsOpen)
        ? this.story?.activeTargets[0] ?? null
        : null;
    if (storyTarget) {
      this.view.setGuide(
        `Prochaine cible · ${storyTarget.character.name} — ${bearingLabel(creature, storyTarget.actor)}`,
      );
      return;
    }

    const guide = guideTarget(this.objective, creature);
    this.view.setGuide(
      guide ? `${guide.label} — ${bearingLabel(creature, guide.tile)}` : '',
    );
  }

  /** The story is the normal mode: one click starts the campaign. */
  play() {
    if (this.screen === 'stage') return;
    this.analytics.track('play_click', { mode: 'campaign', source: 'menu' });
    this.startGame();
  }

  /**
   * Both modes open the same screen: the difficulty and, for the endless
   * hunt, the map are chosen there, right before the run starts.
   */
  showModes(focus = 'campaign') {
    if (this.screen === 'stage') return;
    this.screen = 'modes';
    this.view.showScreen('modes');
    this.renderer.setScreen('menu');
    this.view.setModeFocus(focus);
    this.refreshModes();
    this.audio.play('open');
  }

  refreshModes() {
    const modeState = loadModeState();
    this.modeState = modeState;

    this.view.renderModes({
      campaign: {
        completedChapters: loadProgress().length,
        totalChapters: CHAPTERS.length,
      },
      endless: {
        bestScore: modeState.endless.bestScore,
        bestTimeMs: modeState.endless.bestTimeMs,
      },
      arenas: ENDLESS_ARENAS.map((arena) => ({
        id: arena.id,
        label: arena.label,
        copy: arena.copy,
      })),
      arenaId: this.modeArenaId ?? ENDLESS_ARENAS[0].id,
      difficulty: this.settings.difficulty,
    });
  }

  /** Endless map choice; the run keeps it, the fallback is the rotation. */
  selectArena(id) {
    if (!ENDLESS_ARENAS.some((arena) => arena.id === id)) return;
    this.modeArenaId = id;
    this.refreshModes();
    this.audio.play('move');
  }

  /** Enter an additional mode without touching campaign progress. */
  startMode(mode, force = false) {
    if (mode !== 'endless') return;
    if (this.screen === 'stage' && !force) return;
    const source =
      this.screen === 'menu' ? 'menu' : this.screen === 'modes' ? 'modes' : 'result';
    this.analytics.track('play_click', { mode, source });
    this.screen = 'stage';
    this.mode = mode;
    this.modeRun = null;
    this.campaign = null;
    this.analytics.track('game_mode_selected', { mode });
    this.analytics.track('game_started', {
      mode,
      difficulty: this.settings.difficulty,
    });
    this.pendingNextStage = false;
    this.totalTimeMs = 0;
    this.view.showScreen('stage');
    this.renderer.setScreen('stage');
    this.startEndlessRun();
    window.requestAnimationFrame(() => this.syncStageInsets());
    this.audio.play('confirm');
  }

  startEndlessRun() {
    const modeState = loadModeState();
    this.modeState = modeState;
    const arena =
      ENDLESS_ARENAS.find((entry) => entry.id === this.modeArenaId) ??
      endlessArenaForRun(modeState.endless.runs);
    const map = mapById(arena.mapId);
    const base = DIFFICULTIES[this.settings.difficulty] ?? DIFFICULTIES.normal;
    const tier = endlessTierFor(0);
    const difficulty = this.modeDifficulty(base, tier);
    const stage = {
      id: `endless-${arena.id}`,
      title: `Tenir dans la nuit · ${arena.label}`,
      chapterId: 'endless',
      objective: { ...arena.objective, guards: 3 },
    };

    this.startModeStage({
      mode: 'endless',
      map,
      stage,
      difficulty,
      objectiveConfig: stage.objective,
      label: `Chasse sans fin · ${arena.label}`,
      title: 'Tenir dans la nuit',
      objective: 'Survivez. La pression monte par paliers : patrouilles, vision et mémoire, jamais seulement la vitesse.',
      bestTimeMs: modeState.endless.bestTimeMs,
    });

    this.modeRun = {
      kind: 'endless',
      arena,
      baseDifficulty: base,
      tier,
      activeGuardCount: Math.min(tier.guards, this.guards.length),
      encounters: new Set(),
      bestScore: modeState.endless.bestScore,
      bestTimeMs: modeState.endless.bestTimeMs,
      mapLabel: map.label,
      elapsedMs: 0,
    };
    this.applyEndlessTier(tier, false);
    this.view.setModeHud({ mode: 'endless', score: 0, bestScore: this.modeRun.bestScore });
    this.analytics.track('mode_started', { mode: 'endless', arena: arena.id });
  }

  modeDifficulty(base, tier) {
    return {
      ...base,
      victorSpeed: base.victorSpeed * tier.speed,
      victorSurgeSpeed: base.victorSurgeSpeed * tier.speed,
      victorSight: base.victorSight * tier.sight,
      victorHearing: base.victorHearing * tier.hearing,
      victorMemory: base.victorMemory * tier.memory,
      victorPatrolPause: base.victorPatrolPause * tier.pause,
    };
  }

  /** One stage builder shared by both additional modes. */
  startModeStage({
    mode,
    map,
    stage,
    difficulty,
    objectiveConfig,
    label,
    title,
    objective,
    bestTimeMs = null,
  }) {
    this.mode = mode;
    this.currentStage = { ...stage, objective: objectiveConfig };
    this.currentChapter = null;
    this.currentMap = map;
    this.currentDifficulty = difficulty;
    restoreMaze(this.maze, map.layout);
    this.renderer.setTheme(map.theme ?? 'village');
    this.renderer.refreshMaze();
    this.audio.setAmbience(
      map.theme === 'cemetery'
        ? 'cemetery'
        : map.theme === 'laboratory'
          ? 'laboratory'
          : map.theme === 'arctic'
            ? 'arctic'
            : null,
    );
    this.stageStatus = 'countdown';
    this.finisher = null;
    this.warningPlayed = false;
    this.view.setFinishing(false);
    this.renderer.finishEnd();

    const starts = chooseHuntStartPositions(this.maze, {
      previous: mode === 'endless' ? this.lastStarts : null,
      rng: cemeteryRng(`${mode}:${map.id}:${this.currentStage.id}:starts`),
    });
    this.lastStarts = starts;
    this.objective = new CemeteryObjective(
      planCemeteryObjective({
        maze: this.maze,
        config: objectiveConfig,
        spawn: starts.creature,
        reserved: [starts.victor, starts.elizabeth],
        rng: cemeteryRng(`${mode}:${map.id}:${this.currentStage.id}`),
      }),
    );

    const EnemyClass = map.theme === 'laboratory' ? FailedExperiment : Guard;
    this.guards = (this.objective.guardPlans ?? []).map((plan, index) => {
      const guard = new EnemyClass({
        maze: this.maze,
        route: plan.route,
        rng: cemeteryRng(`${mode}:${map.id}:${this.currentStage.id}:guard:${index}`),
        onAlert: (tile, enemy) => this.enemyAlerted(tile, enemy),
      });
      guard.modeIndex = index;
      guard.dormant = mode === 'endless' && index > 0;
      return guard;
    });
    this.boss = null;
    this.bossAwake = false;
    this.story = null;
    this.storySealed = false;
    this.passageCooldown = 0;
    this.currentLive = false;
    this.stormActive = false;
    this.stormWarned = false;
    this.stormAlertCooldown = 0;
    this.shelterAnnounced = false;
    this.iceAnnounced = false;
    this.lastCreatureTile = null;
    this.finalSprint = false;

    this.player = new VictorHunter({
      maze: this.maze,
      spawn: starts.victor,
      speed: difficulty.victorSpeed,
      surgeSpeed: difficulty.victorSurgeSpeed,
      power: { duration: difficulty.victorPowerDuration },
      perception: {
        sight: difficulty.victorSight,
        hearing: difficulty.victorHearing,
        memory: difficulty.victorMemory,
        patrolPause: difficulty.victorPatrolPause,
      },
      onBlink: (from, to) => this.renderer.blinkEffect(from, to),
      rng: cemeteryRng(`${mode}:${map.id}:${this.currentStage.id}:victor`),
    });
    this.creature = new PlayerCreature({
      maze: this.maze,
      spawn: starts.creature,
      spawnPoints: CORNER_SPAWNS,
      profile: { ...PLAYER_CREATURE_PROFILE, speed: difficulty.creatureSpeed },
      rules: CREATURE_RULES,
      onWallBreak: (wall) => this.wallBroken(wall),
    });

    this.analytics.track('stage_started', {
      mode,
      difficulty: difficulty.id,
      chapterId: mode,
      stageId: stage.id,
      mapId: map.id,
      stageIndex: 1,
      campaignStage: 0,
      guardCount: this.guards.length,
      boss: false,
    });

    this.view.hidePause();
    this.view.hideStageResult();
    this.view.setDifficulty(difficulty.id);
    this.view.setModeStage({ mode, label, title, objective });
    this.bestTimeMs = bestTimeMs;
    this.view.setRunTime(0, this.bestTimeMs);
    this.syncCreaturePower();
    this.syncVictorPower();
    this.syncTouchControls();
    this.renderer.setPlayer(this.player);
    this.renderer.setCreature(this.creature);
    this.renderer.setStory(null);
    this.renderer.setObjective(this.objective);
    this.renderer.setGuards(this.activeGuards());
    this.renderer.setStorySealed(false);
    this.runTimer.reset();
    this.movedThisRun = false;
    this.dashedThisRun = false;
    this.victorAlert = 'patrol';
    this.alertCooldown = 0;
    this.tutorial.stop();
    this.view.hideAlert();
    this.view.setThreat({ state: 'patrol' });
    this.beginCountdown(3);
  }

  activeGuards() {
    if (this.mode === 'endless') {
      return this.guards.slice(0, Math.max(1, this.modeRun?.activeGuardCount ?? 1));
    }
    return this.guards;
  }

  applyEndlessTier(tier, announce = true) {
    if (this.mode !== 'endless' || !this.modeRun || !this.player) return;
    const base = this.modeRun.baseDifficulty;
    this.modeRun.tier = tier;
    this.modeRun.activeGuardCount = Math.min(
      Math.max(1, tier.guards),
      Math.max(1, this.guards.length),
    );
    this.guards.forEach((guard, index) => {
      guard.dormant = index >= this.modeRun.activeGuardCount;
      if (guard.dormant) guard.moving = false;
    });
    this.player.huntSpeed = base.victorSpeed * tier.speed;
    this.player.surgeSpeed = base.victorSurgeSpeed * tier.speed;
    this.player.sightRange = base.victorSight * tier.sight;
    this.player.hearRange = base.victorHearing * tier.hearing;
    this.player.memoryFor = base.victorMemory * tier.memory;
    this.player.patrolPause = base.victorPatrolPause * tier.pause;
    this.player.speed = this.player.speedForPower();
    this.renderer.setGuards(this.activeGuards());

    if (announce && this.stageStatus === 'playing') {
      this.view.showAlert({
        title: tier.label,
        copy:
          tier.guards > 1
            ? `${tier.guards} patrouilles battent maintenant la nuit. La chasse se resserre.`
            : 'Victor connaît mieux vos habitudes. La nuit s’allonge.',
        tone: 'danger',
        duration: 2600,
      });
      this.audio.play('guardAlarm');
    }
  }

  /** Returns true when the mode has just ended and the frame must stop. */
  updateMode(dt) {
    if (!this.modeRun) return false;
    const elapsed = this.runTimer.elapsed();
    this.modeRun.elapsedMs = elapsed;

    if (this.modeRun.kind === 'endless') {
      const tier = endlessTierFor(elapsed);
      if (tier.at !== this.modeRun.tier?.at) this.applyEndlessTier(tier, true);
      for (const guard of this.activeGuards()) {
        if (guard.alerted) this.modeRun.encounters.add(guard);
      }
      if (this.player?.seesCreature) this.modeRun.encounters.add(this.player);
      this.modeHudTimer -= dt;
      if (this.modeHudTimer <= 0) {
        this.modeHudTimer = 0.2;
        this.view.setModeHud({
          mode: 'endless',
          score: endlessScore(elapsed, this.modeRun.encounters.size),
          bestScore: this.modeRun.bestScore,
        });
      }
    }

    return false;
  }

  endMode(outcome, cause = 'creatureCaught') {
    if (this.stageStatus !== 'playing') return;
    const won = outcome === 'won';
    const elapsed = Math.max(10, Math.round(this.runTimer.stop() / 10) * 10);
    this.stageStatus = won ? 'won' : 'lost';
    this.ads.gameplayStop();
    this.syncTouchControls();
    this.freezeActors();
    this.renderer.finishEnd();
    this.view.setFinishing(false);
    if (!won) this.renderer.catchEffect(this.creature.x, this.creature.y, { final: true });

    const run = this.modeRun;
    let story;
    let modeResult;
    let rewards;

    if (run?.kind === 'endless') {
      const score = endlessScore(elapsed, run.encounters.size);
      const record = recordEndlessRun({
        score,
        timeMs: elapsed,
        encounters: run.encounters.size,
      });
      this.modeState = record.mode;
      const encounters = run.encounters.size;
      story = {
        label: 'Chasse sans fin',
        title: score > 0 ? 'La nuit vous engloutit.' : 'Victor vous a eu trop vite.',
        copy: 'Une chasse sans fin ne se gagne pas : elle se prolonge. Votre temps et les patrouilles qui vous ont trouvé restent dans la nuit.',
        epilogue: `${encounters} rencontre${encounters > 1 ? 's' : ''} · ${formatRunTime(elapsed)} de survie · record ${record.bestScore} points.`,
      };
      modeResult = {
        label: 'Chasse sans fin',
        score,
        bestScore: record.bestScore,
        encounters,
        xpGained: record.xpGained,
        rewardText: record.isBest
          ? `Nouveau record · ${encounters} rencontre${encounters > 1 ? 's' : ''} · +${record.xpGained} XP`
          : `${encounters} rencontre${encounters > 1 ? 's' : ''} · le XP n’est versé que sur un nouveau record.`,
        replayLabel: 'Nouvelle chasse',
      };
      rewards = {
        xpGained: record.xpGained,
        newAchievements: record.newAchievements,
        totalXp: record.totalXp,
      };
    } else {
      return;
    }

    this.lastResult = {
      outcome: won ? 'won' : 'lost',
      mode: this.mode,
      cause,
      timeMs: elapsed,
      score: modeResult.score,
      rewards,
      story,
    };

    const modeEventProps = {
      mode: this.mode,
      outcome: won ? 'won' : 'lost',
      win: won,
      cause,
      difficulty: this.currentDifficulty?.id ?? 'normal',
      stageId: this.currentStage?.id ?? '',
      score: modeResult.score,
      durationMs: elapsed,
    };
    this.analytics.track(won ? 'stage_completed' : 'stage_failed', modeEventProps);
    this.trackAchievements(rewards?.newAchievements, {
      mode: this.mode,
      difficulty: this.currentDifficulty?.id ?? 'normal',
    });

    this.view.showStageResult({
      outcome: won ? 'won' : 'lost',
      story,
      timeMs: elapsed,
      mapLabel: run.mapLabel,
      rewards,
      modeResult,
    });
    this.audio.play(won ? 'win' : 'lose');
  }

  startGame() {
    this.mode = 'campaign';
    this.modeRun = null;
    this.screen = 'stage';
    this.analytics.track('game_mode_selected', { mode: 'campaign' });
    this.analytics.track('game_started', {
      mode: 'campaign',
      difficulty: this.settings.difficulty,
    });
    this.startCampaign();
    this.view.showScreen('stage');
    this.renderer.setScreen('stage');
    window.requestAnimationFrame(() => this.syncStageInsets());
    this.audio.play('confirm');
  }

  submitPlayerName(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) {
      this.view.showNameError('Entrez un nom pour signer le record.');
      return;
    }
    this.playerName = savePlayerName(raw);
    // Commit before closing: the dialog's close event also resolves the run,
    // so the second call is the harmless no-op.
    this.commitPendingRecord();
    this.view.hideNamePrompt();
  }

  /** "Plus tard" still keeps the run: it is recorded without a name. */
  cancelNamePrompt() {
    this.commitPendingRecord();
  }

  /** Start a fresh campaign: chapter I, then chapter II, three hunts each. */
  startCampaign() {
    this.mode = 'campaign';
    this.modeRun = null;
    this.campaign = {
      stageIndex: 0,
      mapOffset: this.mapIndex,
      stageTimes: [],
    };
    this.mapIndex = (this.mapIndex + 1) % VILLAGE_MAPS.length;
    this.totalTimeMs = 0;
    this.pendingNextStage = false;
    this.startStage();
  }

  /** Time on the clock for the current chapter, plus the running stage. */
  chapterElapsedMs(extraMs = 0) {
    if (!this.campaign || !this.currentChapter) return this.totalTimeMs + extraMs;
    const settled = this.campaign.stageTimes
      .filter((entry) => entry.chapterId === this.currentChapter.id)
      .reduce((sum, entry) => sum + entry.timeMs, 0);
    return settled + extraMs;
  }

  /** Build one hunt: its map, its objective and the ramped difficulty. */
  startStage() {
    this.mode = 'campaign';
    this.modeRun = null;
    const stage = CAMPAIGN_STAGES[this.campaign.stageIndex];
    const chapter = chapterForStage(stage);
    const position = stagePosition(stage);
    const base = DIFFICULTIES[this.settings.difficulty] ?? DIFFICULTIES.normal;
    const difficulty = difficultyForStage(base, stage);

    // Chapter I rotates through the village; Chapters II and III pin each
    // stage to its own layout so every hunt reads as its own place.
    const map =
      (stage.mapId ? mapById(stage.mapId) : null) ??
      VILLAGE_MAPS[
        (this.campaign.mapOffset + this.campaign.stageIndex) % VILLAGE_MAPS.length
      ];
    this.currentStage = stage;
    this.currentChapter = chapter;
    this.currentMap = map;
    restoreMaze(this.maze, map.layout);
    this.renderer.setTheme(map.theme ?? 'village');
    this.renderer.refreshMaze();
    this.audio.setAmbience(
      map.theme === 'cemetery'
        ? 'cemetery'
        : map.theme === 'laboratory'
          ? 'laboratory'
          : map.theme === 'arctic'
            ? 'arctic'
            : null,
    );
    this.currentDifficulty = difficulty;
    this.stageStatus = 'countdown';
    this.finisher = null;
    this.warningPlayed = false;
    this.view.setFinishing(false);
    this.renderer.finishEnd();

    const starts = chooseHuntStartPositions(this.maze, { previous: this.lastStarts });
    this.lastStarts = starts;

    // Chapters II and III: relics, doors, mist/currents, levers, passages and
    // patrol beats are placed on the live maze, away from every opening tile.
    this.objective = stage.objective
      ? new CemeteryObjective(
          planCemeteryObjective({
            maze: this.maze,
            config: stage.objective,
            spawn: starts.creature,
            reserved: [starts.victor, starts.elizabeth],
            rng: cemeteryRng(`${map.id}:${stage.id}`),
          }),
        )
      : null;
    // Patrol enemies are planned with the objective (their beats avoid the
    // relics, mist, currents, levers, passages and doorfronts) and built from
    // config only. The chapter decides which shared enemy family patrols.
    const laboratory = chapter.id === 'laboratory';
    const EnemyClass = laboratory ? FailedExperiment : Guard;
    this.guards = (this.objective?.guardPlans ?? []).map((plan, index) =>
      new EnemyClass({
        maze: this.maze,
        route: plan.route,
        rng: cemeteryRng(`${map.id}:${stage.id}:guard:${index}`),
        onAlert: (tile, enemy) => this.enemyAlerted(tile, enemy),
      }),
    );

    // The finale's main threat: one extra enemy with its own beat by the exit,
    // asleep until the power is cut. No phase machine, no scripted fight.
    this.boss =
      laboratory && this.objective?.bossRoute?.length
        ? new Abomination({
            maze: this.maze,
            route: this.objective.bossRoute,
            rng: cemeteryRng(`${map.id}:${stage.id}:boss`),
            onAlert: (tile, enemy) => this.enemyAlerted(tile, enemy),
          })
        : null;
    this.bossAwake = false;
    if (this.boss) this.boss.dormant = true;

    // A rescue target waits inside the still-sealed crypt: she is neither
    // drawn nor simulated until the relics open the door.
    this.storySealed = this.objective?.kind === 'rescue';
    this.passageCooldown = 0;
    this.currentLive = false;
    this.stormActive = false;
    this.stormWarned = false;
    this.stormAlertCooldown = 0;
    this.shelterAnnounced = false;
    this.iceAnnounced = false;
    this.lastCreatureTile = null;
    this.finalSprint = false;

    this.player = new VictorHunter({
      maze: this.maze,
      spawn: starts.victor,
      speed: difficulty.victorSpeed,
      surgeSpeed: difficulty.victorSurgeSpeed,
      power: { duration: difficulty.victorPowerDuration },
      perception: {
        sight: difficulty.victorSight,
        hearing: difficulty.victorHearing,
        memory: difficulty.victorMemory,
        patrolPause: difficulty.victorPatrolPause,
      },
      onBlink: (from, to) => this.renderer.blinkEffect(from, to),
    });
    this.creature = new PlayerCreature({
      maze: this.maze,
      spawn: starts.creature,
      spawnPoints: CORNER_SPAWNS,
      profile: { ...PLAYER_CREATURE_PROFILE, speed: difficulty.creatureSpeed },
      rules: CREATURE_RULES,
      onWallBreak: (wall) => this.wallBroken(wall),
    });
    // Chapter I puts William, Henri and Elizabeth on the same map. The single
    // character form is still used by the cemetery rescue.
    const characterIds = stage.characterIds?.length
      ? stage.characterIds
      : stage.characterId
        ? [stage.characterId]
        : [];
    const characters = characterIds
      .map((id) => PROTECTED_CHARACTERS[id])
      .filter(Boolean);
    const storySpawns =
      characters.length > 1
        ? this.pickStorySpawns(starts.creature, characters.length)
        : [starts.elizabeth];
    this.story = characters.length
      ? new StoryLevel({
          maze: this.maze,
          elizabeth: storySpawns,
          characters,
          rules: { ...STORY_RULES, elizabethSpeed: difficulty.elizabethSpeed },
        })
      : null;

    this.view.hidePause();
    this.view.hideStageResult();
    this.view.setStage(this.story?.protectedCharacter ?? null, difficulty, {
      index: position.index,
      total: position.total,
      stage,
      chapter,
      objective: this.objective,
      objectiveCopy: objectiveStatus(stage, this.objective),
      characterNames: characters.map((character) => character.name),
      storySteps: this.story ? this.storyObjectiveText() : '',
    });
    this.syncCreaturePower();
    this.syncVictorPower();
    this.renderer.setPlayer(this.player);
    this.renderer.setCreature(this.creature);
    this.renderer.setStory(this.story);
    this.renderer.setObjective(this.objective);
    this.renderer.setGuards(
      this.boss ? [...this.guards, this.boss] : this.guards,
    );
    this.renderer.setStorySealed(this.storySealed);
    this.bestTimeMs = fastestTimeForDifficulty(
      loadLeaderboard(),
      difficulty.id,
      RUN_BOARD_ID,
    );
    this.analytics.track('stage_started', {
      mode: 'campaign',
      difficulty: difficulty.id,
      chapterId: chapter.id,
      chapterLabel: chapter.label,
      stageId: stage.id,
      mapId: map?.id ?? '',
      characterId: characterIds.join(','),
      stageIndex: position.index + 1,
      campaignStage: this.campaign.stageIndex + 1,
      campaignTotal: CAMPAIGN_STAGES.length,
      guardCount: this.guards.length,
      boss: Boolean(this.boss),
    });
    this.runTimer.reset();
    this.guideCooldown = 0;
    this.view.setRunTime(this.runElapsedMs(), this.bestTimeMs);
    this.movedThisRun = false;
    this.dashedThisRun = false;
    this.victorAlert = 'patrol';
    this.alertCooldown = 0;
    this.tutorial.stop();
    this.view.hideAlert();
    this.view.setThreat({ state: 'patrol' });
    this.syncTouchControls();
    window.requestAnimationFrame(() => this.syncStageInsets());
    this.beginCountdown();
  }

  /**
   * Spread the village's three people across the map, away from the Creature
   * and from each other, so no hunt starts with them stacked on one junction.
   */
  pickStorySpawns(creature, count) {
    const pool = walkableTiles(this.maze)
      .filter((tile) => tile.col !== creature.col || tile.row !== creature.row)
      .map((tile) => ({
        tile,
        distance: Math.max(
          Math.abs(tile.col - creature.col),
          Math.abs(tile.row - creature.row),
        ),
      }))
      .sort((a, b) => b.distance - a.distance);

    const picked = [];
    for (const entry of pool) {
      if (picked.length >= count) break;
      const farEnough = picked.every(
        (tile) =>
          Math.max(Math.abs(tile.col - entry.tile.col), Math.abs(tile.row - entry.tile.row)) >=
          4,
      );
      if (farEnough) picked.push(entry.tile);
    }
    for (const entry of pool) {
      if (picked.length >= count) break;
      if (!picked.includes(entry.tile)) picked.push(entry.tile);
    }
    return picked.slice(0, count);
  }

  /** Show the five-second warning; the clock starts when it reaches zero. */
  beginCountdown(seconds = COUNTDOWN_SECONDS) {
    this.countdownRemaining = seconds;
    this.countdownShown = seconds;

    // The first hunt of a chapter opens on its title card instead of a digit.
    this.chapterIntro =
      this.mode === 'campaign' &&
      Boolean(this.currentStage && stagePosition(this.currentStage).index === 0);
    if (this.chapterIntro) {
      this.view.hideCountdown();
      this.view.showChapterIntro({
        chapter: this.currentChapter,
        stage: this.currentStage,
        index: stagePosition(this.currentStage).index,
        total: stagePosition(this.currentStage).total,
      });
    } else {
      this.view.showCountdown(seconds);
    }
  }

  beginPlay() {
    this.stageStatus = 'playing';
    this.ads.gameplayStart();
    this.countdownRemaining = 0;
    this.view.hideCountdown();
    this.view.hideChapterIntro();
    this.chapterIntro = false;
    this.syncTouchControls();
    window.requestAnimationFrame(() => this.syncStageInsets());
    this.runTimer.start();
    this.view.setRunTime(this.runElapsedMs(), this.bestTimeMs);
    this.syncGuide(0);
    this.audio.play('move');

    const firstStage =
      this.mode === 'campaign' && (this.campaign?.stageIndex ?? 0) === 0;
    const needsTutorial = !this.tutorialSeen || this.replayTutorial;
    if (firstStage && needsTutorial) {
      this.tutorialStartedAt = Date.now();
      this.analytics.track('tutorial_started', {
        mode: 'campaign',
        difficulty: this.currentDifficulty?.id ?? 'normal',
        stageId: this.currentStage?.id ?? '',
        stageIndex: 1,
      });
      this.tutorial.begin({ enabled: true });
    }
  }

  /** The on-screen pad and swipe gestures share the keyboard's handlers. */
  handleDirection(direction) {
    if (this.stageStatus !== 'playing') return;
    this.movedThisRun = true;
    this.creature?.requestDirection(direction);
  }

  /**
   * A click or tap on the board steers toward the clicked side of the
   * Creature. Mouse players click instead of dragging, and a plain click used
   * to do nothing at all, which read as a dropped input.
   */
  handleTap(clientX, clientY) {
    const creature = this.creature;
    if (this.stageStatus !== 'playing' || !creature) return;

    const camera = this.renderer.camera;
    // Only clicks on the board steer; the HUD keeps its own clicks.
    if (
      clientX < camera.x ||
      clientX > camera.x + camera.width ||
      clientY < camera.y ||
      clientY > camera.y + camera.height
    ) {
      return;
    }

    const point = camera.toScreen(creature.x, creature.y);
    const dx = clientX - point.x;
    const dy = clientY - point.y;
    // A click on the Creature itself is not a direction.
    if (Math.hypot(dx, dy) < camera.cell * 0.6) return;

    this.handleDirection(
      Math.abs(dx) > Math.abs(dy)
        ? dx > 0
          ? 'right'
          : 'left'
        : dy > 0
          ? 'down'
          : 'up',
    );
  }

  handleDash() {
    if (this.stageStatus !== 'playing') return;

    const creature = this.creature;
    if (!creature) return;

    // Live current welds the Creature to the floor: no dash out of it.
    if (this.currentLive) {
      this.view.showAlert({
        title: 'Le courant bloque la Ruée',
        copy: 'Sortez de la grille électrifiée avant de charger.',
        tone: 'muted',
        duration: 1600,
      });
      this.audio.play('back');
      return;
    }

    if (creature.requestDash()) {
      this.dashedThisRun = true;
      this.renderer.dashEffect?.(creature.x, creature.y);
      this.audio.play('confirm');
      return;
    }

    // A refused dash must explain itself: recharge, or no heading yet.
    if (creature.dashCooldownRemaining > 0.05) {
      const wait = Math.ceil(creature.dashCooldownRemaining);
      this.view.showAlert({
        title: 'Ruée en recharge',
        copy: `Encore ${wait} seconde${wait > 1 ? 's' : ''}.`,
        tone: 'muted',
        duration: 1500,
      });
      this.audio.play('back');
    } else if (creature.direction || creature.nextDirection) {
      // The charge is refused between two tiles: it would snap sideways.
      this.view.showAlert({
        title: 'Ruée indisponible',
        copy: 'Attendez la prochaine case : la charge ne s’engage pas en plein virage.',
        tone: 'muted',
        duration: 1700,
      });
    } else {
      this.view.showAlert({
        title: 'Choisissez une direction',
        copy: 'La Ruée part droit devant vous.',
        tone: 'muted',
        duration: 1600,
      });
    }
  }

  /** Victor's perception drives both the HUD and the detection feedback. */
  syncVictorAlert(dt) {
    const victor = this.player;
    if (!victor) return;

    this.alertCooldown = Math.max(0, this.alertCooldown - dt);
    const state = victor.alertState ?? 'patrol';
    this.view.setThreat({ state, remaining: victor.searchRemaining ?? 0 });

    if (state === this.victorAlert || this.alertCooldown > 0) {
      this.victorAlert = state;
      return;
    }

    const previous = this.victorAlert;
    this.victorAlert = state;
    this.alertCooldown = 2.2;

    if (state === 'hunt' && previous !== 'hunt') {
      this.view.showAlert({
        title: 'Victor vous a repéré',
        copy: 'Il connaît votre position. Coupez sa ligne de mire.',
        tone: 'danger',
        duration: 2600,
      });
      this.renderer.detectEffect(victor.x, victor.y);
      this.audio.play('alarm');
    } else if (previous === 'hunt' && state !== 'hunt') {
      this.view.showAlert({
        title: 'Vous avez semé Victor',
        copy: 'Il cherche encore votre dernière position.',
        tone: 'safe',
        duration: 2200,
      });
    }
  }

  /** Dash cues on the touch button and a ready pulse once it recharges. */
  syncDashFeedback() {
    const creature = this.creature;
    if (!creature) return;

    const dashing = creature.dashing;
    const ready = creature.dashCooldownRemaining <= 0.05 && !dashing;
    this.view.setDashState({
      ready,
      remaining: creature.dashCooldownRemaining,
      dashing,
    });
  }

  /** Touch controls only appear while the player can actually act. */
  syncTouchControls() {
    this.view.setTouchControls(
      this.screen === 'stage' && this.stageStatus === 'playing',
    );
  }

  /** Keep the board inside the space the HUD and touch cluster leave. */
  syncStageInsets() {
    if (this.screen !== 'stage') return;
    const insets = this.view.stageInsets();
    if (insets) this.renderer.setStageInsets(insets);
  }

  restart() {
    if (this.screen !== 'stage') return;
    if (this.mode !== 'campaign') {
      this.startMode(this.mode, true);
      this.audio.play('confirm');
      return;
    }
    this.startCampaign();
    this.audio.play('confirm');
  }

  /** Result button: continue the campaign, or replay the current mode. */
  async advance() {
    if (this.adBusy) return;

    if (this.mode !== 'campaign') {
      if (this.stageStatus === 'won' || this.stageStatus === 'lost') {
        if (this.mode === 'endless') await this.maybeInterstitial('after-endless');
        if (this.screen !== 'stage') return;
        if (this.stageStatus !== 'won' && this.stageStatus !== 'lost') return;
        this.startMode(this.mode, true);
      }
      return;
    }
    if (this.stageStatus !== 'won') return;

    if (this.pendingNextStage && this.campaign) {
      const nextStage = CAMPAIGN_STAGES[this.campaign.stageIndex + 1];
      const nextChapter = nextStage ? chapterForStage(nextStage) : null;
      const placement =
        nextChapter && nextChapter.id !== this.currentChapter?.id
          ? 'between-chapters'
          : 'between-stages';
      await this.maybeInterstitial(placement);
      if (this.screen !== 'stage' || this.stageStatus !== 'won') return;

      this.pendingNextStage = false;
      this.campaign.stageIndex += 1;
      this.startStage();
      this.audio.play('confirm');
      return;
    }

    this.restart();
  }

  /** Keep the dash meter in the stage HUD. */
  syncCreaturePower() {
    const creature = this.creature;
    if (!creature) return;
    this.view.setCreaturePower({
      enabled: Boolean(creature.profile.dashCooldown),
      cooldown: creature.dashCooldownRemaining,
      limit: creature.profile.dashCooldown ?? 0,
      dashing: creature.dashing,
    });
  }

  /** Keep Victor's active power and its remaining phase visible. */
  syncVictorPower() {
    const victor = this.player;
    if (!victor) return;

    this.view.setVictorPower({
      warning: victor.warning,
      windup: victor.windupFor,
      surging: victor.surging,
      remaining: victor.surgeRemaining,
      cooldown: victor.powerCooldown,
      interval: victor.powerInterval,
      duration: victor.activePowerDuration,
      speed: victor.speed,
      power: VICTOR_POWERS[victor.activePower] ?? VICTOR_POWERS.rage,
      next: VICTOR_POWERS[victor.nextPower] ?? null,
    });
  }

  pause() {
    if (this.stageStatus !== 'playing') return;

    this.stageStatus = 'paused';
    this.ads.gameplayStop();
    this.syncTouchControls();
    this.runTimer.pause();
    this.view.setRunTime(this.runElapsedMs(), this.bestTimeMs);
    this.freezeActors();
    this.view.showPause();
    this.audio.play('open');
  }

  resume() {
    if (this.stageStatus !== 'paused') return;

    this.stageStatus = 'playing';
    this.ads.gameplayStart();
    this.syncTouchControls();
    window.requestAnimationFrame(() => this.syncStageInsets());
    this.runTimer.resume();
    this.view.hidePause();
    this.audio.play('close');
  }

  togglePause() {
    if (this.stageStatus === 'playing') this.pause();
    else if (this.stageStatus === 'paused') this.resume();
  }

  /**
   * The Creature has reached its target: stop the clock, hold the actors and
   * play the closing beat. The result card only appears once it finishes.
   */
  beginFinisher() {
    if (this.stageStatus !== 'playing') return;
    const victim = this.story?.lastReached?.actor ?? this.story?.elizabeth;
    if (!victim) {
      this.endRun('won', 'creatureWin');
      return;
    }

    this.stageStatus = 'finishing';
    this.ads.gameplayStop();
    this.finisher = { t: 0, struck: false };
    this.runTimer.pause();
    this.syncTouchControls();
    this.freezeActors();
    this.view.setFinishing(true);
    this.renderer.finishStart(victim.x, victim.y);
  }

  updateFinisher(dt) {
    if (!this.finisher) return;
    this.finisher.t += dt;
    this.renderer.finishUpdate(this.finisher.t);

    if (!this.finisher.struck && this.finisher.t >= FINISH_TIMING.impact) {
      this.finisher.struck = true;
      this.audio.play('shatter');
    }
    if (this.finisher.t < FINISH_TIMING.total) return;

    this.finisher = null;
    this.endRun('won', 'creatureWin');
  }

  /** Resolve the run from the Creature's point of view. */
  endRun(outcome, ending = 'creatureCaught') {
    if (this.stageStatus !== 'playing' && this.stageStatus !== 'finishing') return;

    this.renderer.finishEnd();
    this.view.setFinishing(false);
    const won = outcome === 'won';
    this.stageStatus = won ? 'won' : 'lost';
    this.ads.gameplayStop();
    this.syncTouchControls();
    const stageTimeMs = Math.max(10, Math.round(this.runTimer.stop() / 10) * 10);
    this.totalTimeMs += stageTimeMs;
    const chapter = this.currentChapter ?? chapterForStage(this.currentStage);
    if (this.campaign) {
      this.campaign.stageTimes.push({
        chapterId: chapter?.id ?? 'village',
        timeMs: stageTimeMs,
      });
    }
    const chapterTimeMs = this.chapterElapsedMs(0);
    this.view.setRunTime(chapterTimeMs, this.bestTimeMs);
    const chapterId = this.currentStage?.chapterId;
    const story =
      this.story?.resolve(ending) ??
      (chapterId === 'cemetery'
        ? won
          ? CRYPT_WIN
          : CRYPT_LOSS
        : chapterId === 'laboratory'
          ? won
            ? LAB_WIN
            : ending === 'abominationCaught'
              ? LAB_BOSS_LOSS
              : LAB_LOSS
          : chapterId === 'arctic'
            ? won
              ? ARCTIC_WIN
              : ARCTIC_LOSS
            : null);

    const stageIndex = this.campaign?.stageIndex ?? 0;
    const stageTotal = CAMPAIGN_STAGES.length;
    const position = this.currentStage
      ? stagePosition(this.currentStage)
      : { index: 0, total: 1, isChapterFinal: true };
    const stageNumber = position.index + 1;
    const isChapterFinal = position.isChapterFinal;
    const isCampaignFinal = stageIndex >= stageTotal - 1;
    const nextStage = isCampaignFinal ? null : CAMPAIGN_STAGES[stageIndex + 1];
    const nextChapter = nextStage ? chapterForStage(nextStage) : null;

    const stageEventProps = {
      mode: 'campaign',
      outcome: won ? 'won' : 'lost',
      win: won,
      cause: ending,
      difficulty: this.currentDifficulty?.id ?? 'normal',
      chapterId: chapter?.id ?? '',
      chapterLabel: chapter?.label ?? '',
      stageId: this.currentStage?.id ?? '',
      mapId: this.currentMap?.id ?? '',
      characterId: this.story?.protectedCharacter?.id ?? '',
      durationMs: stageTimeMs,
      stageIndex: stageNumber,
      campaignStage: stageIndex + 1,
      campaignTotal: stageTotal,
      guardCount: this.guards.length,
      enemyCount: this.guards.length + (this.boss ? 1 : 0),
      hasBoss: Boolean(this.boss),
    };
    this.analytics.track('stage_ended', stageEventProps);
    this.analytics.track(won ? 'stage_completed' : 'stage_failed', stageEventProps);

    this.freezeActors();
    if (!won) {
      this.renderer.catchEffect(this.creature.x, this.creature.y, { final: true });
      this.renderer.lifeLost();
    }

    // A chapter is timed as one run, so a chapter record stays comparable with
    // the three-hunt village records already on the device. A first-time
    // player is never stopped before playing: a winning run is held, and the
    // name is only asked for now, when it actually signs the record.
    let record = null;
    let rewards = null;
    this.pendingRun = null;
    this.chapterReward = null;
    if (won && isChapterFinal) {
      const character = this.story?.lastReached?.character ?? this.story?.protectedCharacter;
      const chapterRun = {
        name: this.playerName ?? DEFAULT_PLAYER_NAME,
        difficulty: this.currentDifficulty.id,
        chapterId: chapter?.id ?? 'village',
        chapterLabel: chapter?.label ?? 'Le Village',
        timeMs: chapterTimeMs,
        characterId: character?.id ?? '',
        characterName: character?.name ?? '',
        mapId: this.currentMap?.id ?? '',
        mapLabel: this.currentMap?.label ?? '',
        at: new Date().toISOString(),
      };
      // The story run is the headline record: one clock for all four chapters.
      const runEntry = isCampaignFinal
        ? {
            ...chapterRun,
            chapterId: RUN_BOARD_ID,
            chapterLabel: RUN_BOARD_LABEL,
            timeMs: this.totalTimeMs,
            characterId: '',
            characterName: '',
            mapId: '',
            mapLabel: `${CHAPTERS.length} chapitres`,
          }
        : chapterRun;
      this.chapterReward = markChapterComplete(chapter?.id ?? 'village');
      rewards = awardChapterWin({
        chapterId: chapter?.id ?? 'village',
        chapterLabel: chapter?.label ?? 'Le Village',
        difficulty: this.currentDifficulty.id,
        timeMs: chapterTimeMs,
        isCampaignFinal,
      });
      if (this.playerName) {
        record = recordLeaderboardRun(chapterRun);
        if (isCampaignFinal) record = recordLeaderboardRun(runEntry);
      } else {
        this.pendingRun = runEntry;
      }
    }

    const campaignFinal = won && isCampaignFinal;
    const campaignStats = campaignFinal
      ? {
          chapters: CHAPTERS.length,
          stages: CAMPAIGN_STAGES.length,
          totalTimeMs: this.totalTimeMs,
          difficulty: this.currentDifficulty?.label ?? 'Normal',
          campaigns: rewards?.campaigns ?? 1,
        }
      : null;

    if (campaignFinal) {
      this.analytics.track('campaign_completed', {
        mode: 'campaign',
        difficulty: this.currentDifficulty?.id ?? 'normal',
        chapterId: chapter?.id ?? '',
        durationMs: this.totalTimeMs,
        campaignTotal: stageTotal,
        win: true,
      });
    }
    this.trackAchievements(rewards?.newAchievements, {
      mode: 'campaign',
      difficulty: this.currentDifficulty?.id ?? 'normal',
      chapterId: chapter?.id ?? '',
    });

    this.pendingNextStage = won && !isCampaignFinal;

    this.lastResult = {
      outcome: won ? 'won' : 'lost',
      mode: 'campaign',
      difficulty: this.currentDifficulty.id,
      cause: ending,
      story: story?.ending ?? null,
      stageTimeMs,
      chapterTimeMs,
      totalTimeMs: this.totalTimeMs,
      stage: {
        index: stageNumber,
        total: position.total,
        isFinal: isCampaignFinal,
        isChapterFinal,
        campaignStage: stageIndex + 1,
        campaignTotal: stageTotal,
      },
      chapter,
      mapId: this.currentMap?.id ?? null,
      record,
      rewards,
      campaignStats,
      campaignFinal,
    };
    this.view.showStageResult({
      outcome: won ? 'won' : 'lost',
      story,
      timeMs: won && isChapterFinal ? chapterTimeMs : stageTimeMs,
      record,
      mapLabel: this.currentMap?.label ?? '',
      stage: this.lastResult.stage,
      chapter,
      nextChapter,
      chapterCompleted: Boolean(this.chapterReward?.firstTime),
      campaignTimeMs: this.totalTimeMs,
      campaignFinal,
      campaignStats,
      rewards,
      nextTargetName: nextStage?.characterId
        ? PROTECTED_CHARACTERS[nextStage.characterId]?.name ?? ''
        : nextStage?.characterIds?.length
          ? nextStage.characterIds
              .map((id) => PROTECTED_CHARACTERS[id]?.name)
              .filter(Boolean)
              .join(', ')
          : '',
    });
    this.audio.play(won ? 'win' : 'lose');

    if (this.pendingRun) {
      this.view.showNamePrompt({
        title: 'Signer votre record',
        copy: isCampaignFinal
          ? 'Votre campagne est terminée. Ce nom signera le temps de la dernière chasse et restera sur cet appareil.'
          : 'Votre chapitre est terminé. Ce nom signera le temps du chapitre et restera sur cet appareil.',
        submit: 'Enregistrer',
      });
    }
  }

  /** Store a held run, with or without a name, then refresh the result card. */
  commitPendingRecord() {
    const run = this.pendingRun;
    this.pendingRun = null;
    if (!run) return;

    const record = recordLeaderboardRun({
      ...run,
      name: this.playerName ?? DEFAULT_PLAYER_NAME,
    });
    if (this.lastResult) this.lastResult.record = record;
    this.view.setResultRecord(record);
  }

  /** First-run tips. They read the run state, never change it. */
  updateTutorial(dt) {
    if (!this.tutorial.active) return;
    this.tutorial.update(dt, {
      moved: this.movedThisRun,
      dashed: this.dashedThisRun,
      alert: this.player?.alertState ?? 'patrol',
    });
  }

  skipTutorial() {
    this.tutorial.skip();
  }

  finishTutorial(state) {
    saveTutorialState(state);
    this.tutorialSeen = state;
    this.replayTutorial = false;
    this.view.setTutorialTip(null);
    this.analytics.track('tutorial_completed', {
      mode: 'campaign',
      difficulty: this.currentDifficulty?.id ?? 'normal',
      stageId: this.currentStage?.id ?? '',
      tutorialState: state,
      tutorialStep: this.tutorial.index,
      durationMs: this.tutorialStartedAt ? Date.now() - this.tutorialStartedAt : 0,
    });
    this.tutorialStartedAt = 0;
  }

  /** Menu action: forget completion and show the tips again next run. */
  replayTutorialNow() {
    clearTutorialState();
    this.tutorialSeen = null;
    this.replayTutorial = true;
    this.tutorial.stop();
    this.view.setTutorialTip(null);
    this.view.setSettingsStatus('Le tutoriel revient à la prochaine partie.');
  }

  freezeActors() {
    if (this.player) this.player.moving = false;
    if (this.player?.clone) this.player.clone.moving = false;
    if (this.creature) this.creature.moving = false;
    for (const actor of this.story?.actors ?? []) actor.moving = false;
    for (const guard of this.guards) guard.moving = false;
    if (this.boss) this.boss.moving = false;
  }

  /** Terrain changed; refresh the layers and the cached BFS fields. */
  wallBroken(wall) {
    this.maze.tiles[wall.row][wall.col] = TILE.EMPTY;
    // Deferred: the baked layers are rebuilt once before the next frame, so
    // a dash that breaks several walls cannot stall the simulation.
    this.renderer.invalidateMaze();
    this.renderer.wallBreakEffect(wall.col, wall.row);
    this.creature?.invalidatePathing();
    this.player?.invalidatePathing();
    this.player?.clone?.invalidatePathing();
    this.story?.invalidatePathing();
    for (const guard of this.guards) guard.invalidatePathing?.();
    this.boss?.invalidatePathing?.();
    this.audio.play('shatter');
  }

  backToMenu() {
    if (this.screen === 'menu') return;

    // The closing beat is not interruptible: it ends in the result screen.
    if (this.stageStatus === 'finishing') return;
    if (this.adBusy) return;

    // An Endless session gets one optional interstitial when the player leaves
    // its result screen, never during the hunt itself.
    if (
      this.screen === 'stage' &&
      this.mode === 'endless' &&
      (this.stageStatus === 'won' || this.stageStatus === 'lost')
    ) {
      this.maybeInterstitial('after-endless').finally(() => this.returnToMenu());
      return;
    }

    this.returnToMenu();
  }

  returnToMenu() {
    if (this.screen === 'menu') return;

    const abandoned =
      this.stageStatus === 'countdown' ||
      this.stageStatus === 'playing' ||
      this.stageStatus === 'paused';
    if (abandoned) {
      this.analytics.track('run_abandoned', {
        mode: this.mode,
        difficulty: this.currentDifficulty?.id ?? 'normal',
        chapterId: this.currentChapter?.id ?? '',
        stageId: this.currentStage?.id ?? '',
        mapId: this.currentMap?.id ?? '',
        stageIndex: (this.campaign?.stageIndex ?? 0) + 1,
      });
    }

    this.screen = 'menu';
    this.stageStatus = 'idle';
    this.adPausedStage = false;
    this.ads.gameplayStop();
    this.mode = 'campaign';
    this.modeRun = null;
    this.modeState = loadModeState();
    this.tutorial.stop();
    this.view.setTutorialTip(null);
    this.view.hideAlert();
    this.view.setGuide('');
    this.pendingRun = null;
    this.syncTouchControls();
    this.runTimer.stop();
    this.currentMap = null;
    this.player = null;
    this.creature = null;
    this.story = null;
    this.currentDifficulty = null;
    this.currentStage = null;
    this.currentChapter = null;
    this.objective = null;
    this.guards = [];
    this.boss = null;
    this.bossAwake = false;
    this.currentLive = false;
    this.storySealed = false;
    this.stormActive = false;
    this.stormWarned = false;
    this.stormAlertCooldown = 0;
    this.shelterAnnounced = false;
    this.iceAnnounced = false;
    this.lastCreatureTile = null;
    this.finalSprint = false;
    this.chapterIntro = false;
    this.chapterReward = null;
    this.campaign = null;
    this.pendingNextStage = false;
    this.totalTimeMs = 0;
    this.renderer.setPlayer(null);
    this.renderer.setCreature(null);
    this.renderer.setStory(null);
    this.renderer.setObjective(null);
    this.renderer.setGuards([]);
    this.countdownRemaining = 0;
    this.audio.setAmbience(null);
    this.view.hideChapterIntro();
    this.view.hideCountdown();
    this.view.hidePause();
    this.view.hideStageResult();
    this.view.hideAdOverlay();
    this.view.showScreen('menu');
    this.renderer.setScreen('menu');
    if (this.consent === null) this.view.showConsentBanner();
    this.audio.play('back');
  }

  setDifficulty(id) {
    if (!isDifficulty(id) || !DIFFICULTIES[id]) return;
    this.settings.difficulty = id;
    this.view.setDifficulty(id);
    this.audio.play('move');
    this.persist(this.settings);
    if (this.screen === 'modes') this.refreshModes();
  }

  toggleSound() {
    this.settings.sound = !this.settings.sound;
    this.audio.setEnabled(this.settings.sound);
    this.view.setSound(this.settings.sound);
    this.persist(this.settings);
    if (this.settings.sound) this.audio.play('toggle');
  }

  openLeaderboard() {
    this.audio.play('open');
    this.view.showLeaderboard(loadLeaderboard());
  }

  /** "Effacer les records": every local time and Endless best starts over. */
  resetRecords() {
    clearLeaderboard();
    clearModeRecords();
    this.modeState = loadModeState();
    this.bestTimeMs = null;
    this.view.showLeaderboard(loadLeaderboard(), {
      status: 'Records effacés. La table est vide.',
    });
    this.refreshModes();
    this.audio.play('confirm');
    this.analytics.track('records_cleared');
  }

  trackAchievements(achievements, props = {}) {
    if (!Array.isArray(achievements) || !achievements.length) return;
    for (const achievement of achievements) {
      if (!achievement?.id) continue;
      this.analytics.track('achievement_unlocked', {
        ...props,
        achievementId: achievement.id,
        achievementCount: achievements.length,
      });
    }
  }

  handleKey(event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (this.view.isDialogOpen()) return;

    if (this.screen === 'stage') {
      // Once an overlay is open its focused buttons own Enter/Space; while
      // playing, Space stays the dash even if a HUD button kept focus.
      const eventTarget = event.target;
      if (
        this.stageStatus !== 'playing' &&
        eventTarget instanceof Element &&
        Boolean(
          eventTarget.closest('button, a, input, select, textarea, [contenteditable]'),
        )
      ) {
        return;
      }

      if (event.code === 'KeyP') {
        event.preventDefault();
        this.togglePause();
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        this.backToMenu();
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        this.handleDash();
        return;
      }

      const direction = directionForKey(event.code);
      if (direction) {
        event.preventDefault();
        this.handleDirection(direction);
      }
      return;
    }

    const target = event.target;
    const onControl =
      target instanceof Element &&
      Boolean(target.closest('button, a, input, select, textarea, [contenteditable]'));

    if (event.key === 'Enter' && !onControl) {
      event.preventDefault();
      this.showModes('campaign');
    }
  }
}
