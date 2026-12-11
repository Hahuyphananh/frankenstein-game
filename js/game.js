import {
  Analytics,
  analyticsOptedOut,
  loadAnalyticsConsent,
  saveAnalyticsConsent,
} from './analytics.js';
import {
  CAMPAIGN_STAGES,
  CHAPTERS,
  CREATURE_RULES,
  DEFAULT_PLAYER_NAME,
  DIFFICULTIES,
  FINISH_TIMING,
  PLAYER_CREATURE_PROFILE,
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
  cemeteryRng,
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
} from './maze.js';
import { MenuView } from './menu.js';
import { RunTimer } from './timer.js';
import { TouchControls } from './touch.js';
import {
  awardChapterWin,
  clearTutorialState,
  fastestTimeForDifficulty,
  loadLeaderboard,
  loadPlayerName,
  loadTutorialState,
  markChapterComplete,
  recordLeaderboardRun,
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
const COUNTDOWN_SECONDS = 5;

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

    this.view = new MenuView({
      onPlay: () => this.play(),
      onPlayAgain: () => this.advance(),
      onRestart: () => this.restart(),
      onBack: () => this.backToMenu(),
      onResume: () => this.resume(),
      onDifficulty: (id) => this.setDifficulty(id),
      onSound: () => this.toggleSound(),
      onLeaderboard: () => this.openLeaderboard(),
      onLeaderboardClosed: () => this.audio.play('close'),
      onNameSubmit: (name) => this.submitPlayerName(name),
      onCancelName: () => this.cancelNamePrompt(),
      onPrivacy: () => this.openPrivacy(),
      onConsent: (choice) => this.handleConsent(choice),
      onTutorialSkip: () => this.skipTutorial(),
      onReplayTutorial: () => this.replayTutorialNow(),
    });

    this.touch = new TouchControls({
      directionButtons: document.querySelectorAll('[data-touch-dir]'),
      dashButtons: document.querySelectorAll('[data-touch-dash]'),
      pauseButtons: document.querySelectorAll('[data-touch-pause]'),
      onDirection: (direction) => this.handleDirection(direction),
      onDash: () => this.handleDash(),
      onPause: () => this.togglePause(),
      isActive: () => this.screen === 'stage' && this.stageStatus === 'playing',
    });

    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: () => this.renderer.draw(),
    });
  }

  init() {
    this.view.applySettings(this.settings);
    this.view.showScreen('menu');
    this.renderer.setScreen('menu');
    this.keyboard.onKeyDown((event) => this.handleKey(event));
    // Orientation and window changes move the HUD and the touch cluster.
    window.addEventListener('resize', () => {
      if (this.screen !== 'stage') return;
      window.requestAnimationFrame(() => this.syncStageInsets());
    });
    if (this.consent === null) this.view.showConsentBanner();
    this.analytics.track('session_start');
    this.loop.start();
  }

  /** "Confidentialité": reopen the choice so consent can be withdrawn. */
  openPrivacy() {
    this.view.showConsentBanner();
    this.audio.play('open');
  }

  handleConsent(choice) {
    if (choice !== 'granted' && choice !== 'denied') return;

    this.consent = choice;
    saveAnalyticsConsent(choice);
    this.analytics.setConsent(choice === 'granted');
    this.view.hideConsentBanner();
    if (choice === 'granted') this.analytics.track('consent_granted');
    this.audio.play(choice === 'granted' ? 'confirm' : 'close');
  }

  update(dt) {
    this.renderer.update(dt);
    if (this.screen !== 'stage') return;

    // Five-second start countdown: the board is visible, the actors stay put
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

    this.view.setRunTime(this.chapterElapsedMs(this.runTimer.elapsed()), this.bestTimeMs);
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
    this.updateObjective(dt);
    // Patrol enemies read the Creature's fresh tile and update after the
    // objective, so an alarm outranks a pickup card when both land in a frame.
    for (const guard of this.guards) {
      guard.update(dt, { goal: creature, concealed });
    }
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
      this.endRun('lost', 'creatureCaught');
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
      this.endRun('lost', 'cloneCaught');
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
    this.renderer.refreshMaze();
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
      this.view.setObjective(objectiveStatus(this.currentStage, this.objective));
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
      this.view.setObjective(objectiveStatus(this.currentStage, this.objective));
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
    if (this.finalSprint || !this.objective) return;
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
    if (!objective) return Boolean(this.story?.creatureReachedElizabeth(creature));
    if (!objective.complete) return false;
    if (objective.kind === 'rescue') {
      return Boolean(this.story?.creatureReachedElizabeth(creature));
    }
    return objective.doorAt(creature.col, creature.row);
  }

  /** Play immediately; a name is only requested later, for a record. */
  play() {
    if (this.screen === 'stage') return;
    this.startGame();
  }

  startGame() {
    this.screen = 'stage';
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
    this.story = stage.characterId
      ? new StoryLevel({
          maze: this.maze,
          elizabeth: starts.elizabeth,
          protectedCharacter: PROTECTED_CHARACTERS[stage.characterId],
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
      chapter.id,
    );
    this.analytics.track('stage_started', {
      difficulty: difficulty.id,
      chapterId: chapter.id,
      mapId: map?.id ?? '',
      characterId: stage.characterId ?? '',
      stageIndex: position.index + 1,
      campaignStage: this.campaign.stageIndex + 1,
      guardCount: this.guards.length,
      boss: Boolean(this.boss),
    });
    this.runTimer.reset();
    this.view.setRunTime(this.chapterElapsedMs(), this.bestTimeMs);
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

  /** Show the five-second warning; the clock starts when it reaches zero. */
  beginCountdown() {
    this.countdownRemaining = COUNTDOWN_SECONDS;
    this.countdownShown = COUNTDOWN_SECONDS;

    // The first hunt of a chapter opens on its title card instead of a digit.
    this.chapterIntro = Boolean(this.currentStage && stagePosition(this.currentStage).index === 0);
    if (this.chapterIntro) {
      this.view.hideCountdown();
      this.view.showChapterIntro({
        chapter: this.currentChapter,
        stage: this.currentStage,
        index: stagePosition(this.currentStage).index,
        total: stagePosition(this.currentStage).total,
      });
    } else {
      this.view.showCountdown(COUNTDOWN_SECONDS);
    }
  }

  beginPlay() {
    this.stageStatus = 'playing';
    this.countdownRemaining = 0;
    this.view.hideCountdown();
    this.view.hideChapterIntro();
    this.chapterIntro = false;
    this.syncTouchControls();
    window.requestAnimationFrame(() => this.syncStageInsets());
    this.runTimer.start();
    this.view.setRunTime(this.totalTimeMs, this.bestTimeMs);
    this.audio.play('move');

    const firstStage = (this.campaign?.stageIndex ?? 0) === 0;
    const needsTutorial = !this.tutorialSeen || this.replayTutorial;
    if (firstStage && needsTutorial) this.tutorial.begin({ enabled: true });
  }

  /** The on-screen pad and swipe gestures share the keyboard's handlers. */
  handleDirection(direction) {
    if (this.stageStatus !== 'playing') return;
    this.movedThisRun = true;
    this.creature?.requestDirection(direction);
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
    this.startCampaign();
    this.audio.play('confirm');
  }

  /** Result button: continue the campaign, or start it over. */
  advance() {
    if (this.stageStatus !== 'won') return;

    if (this.pendingNextStage && this.campaign) {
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
    this.syncTouchControls();
    this.runTimer.pause();
    this.view.setRunTime(this.chapterElapsedMs(this.runTimer.elapsed()), this.bestTimeMs);
    this.freezeActors();
    this.view.showPause();
    this.audio.play('open');
  }

  resume() {
    if (this.stageStatus !== 'paused') return;

    this.stageStatus = 'playing';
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
    const victim = this.story?.elizabeth;
    if (!victim) {
      this.endRun('won', 'creatureWin');
      return;
    }

    this.stageStatus = 'finishing';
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

    this.analytics.track('stage_ended', {
      outcome: won ? 'won' : 'lost',
      cause: ending,
      difficulty: this.currentDifficulty?.id ?? 'normal',
      chapterId: chapter?.id ?? '',
      mapId: this.currentMap?.id ?? '',
      characterId: this.story?.protectedCharacter?.id ?? '',
      durationMs: stageTimeMs,
      stageIndex: stageNumber,
      campaignStage: stageIndex + 1,
      guardCount: this.guards.length,
      enemyCount: this.guards.length + (this.boss ? 1 : 0),
      hasBoss: Boolean(this.boss),
    });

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
      const character = this.story?.protectedCharacter;
      const run = {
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
      this.chapterReward = markChapterComplete(chapter?.id ?? 'village');
      rewards = awardChapterWin({
        chapterId: chapter?.id ?? 'village',
        chapterLabel: chapter?.label ?? 'Le Village',
        difficulty: this.currentDifficulty.id,
        timeMs: chapterTimeMs,
        isCampaignFinal,
      });
      if (this.playerName) record = recordLeaderboardRun(run);
      else this.pendingRun = run;
    }

    const campaignFinal = won && isCampaignFinal;
    const campaignStats = campaignFinal
      ? {
          chapters: CHAPTERS.length,
          stages: CHAPTERS.length * 3,
          totalTimeMs: this.totalTimeMs,
          difficulty: this.currentDifficulty?.label ?? 'Normal',
          campaigns: rewards?.campaigns ?? 1,
        }
      : null;

    this.pendingNextStage = won && !isCampaignFinal;

    this.lastResult = {
      outcome: won ? 'won' : 'lost',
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
    if (this.story?.elizabeth) this.story.elizabeth.moving = false;
    for (const guard of this.guards) guard.moving = false;
    if (this.boss) this.boss.moving = false;
  }

  /** Terrain changed; refresh the layers and the cached BFS fields. */
  wallBroken(wall) {
    this.maze.tiles[wall.row][wall.col] = TILE.EMPTY;
    this.renderer.refreshMaze();
    this.renderer.wallBreakEffect(wall.col, wall.row);
    this.creature?.invalidatePathing();
    this.player?.invalidatePathing();
    this.player?.clone?.invalidatePathing();
    this.story?.invalidatePathing();
    for (const guard of this.guards) guard.invalidatePathing?.();
    this.audio.play('shatter');
  }

  backToMenu() {
    if (this.screen === 'menu') return;

    // The closing beat is not interruptible: it ends in the result screen.
    if (this.stageStatus === 'finishing') return;

    const abandoned =
      this.stageStatus === 'countdown' ||
      this.stageStatus === 'playing' ||
      this.stageStatus === 'paused';
    if (abandoned) {
      this.analytics.track('run_abandoned', {
        difficulty: this.currentDifficulty?.id ?? 'normal',
        mapId: this.currentMap?.id ?? '',
        stageIndex: (this.campaign?.stageIndex ?? 0) + 1,
      });
    }

    this.screen = 'menu';
    this.stageStatus = 'idle';
    this.tutorial.stop();
    this.view.setTutorialTip(null);
    this.view.hideAlert();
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
      this.play();
    }
  }
}
