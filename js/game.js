import {
  Analytics,
  analyticsOptedOut,
  loadAnalyticsConsent,
  saveAnalyticsConsent,
} from './analytics.js';
import {
  CAMPAIGN_STAGES,
  CREATURE_RULES,
  DEFAULT_PLAYER_NAME,
  DIFFICULTIES,
  FINISH_TIMING,
  PLAYER_CREATURE_PROFILE,
  VICTOR_POWERS,
  difficultyForStage,
  isDifficulty,
} from './config.js';
import { directionForKey } from './input.js';
import { GameLoop } from './loop.js';
import {
  CORNER_SPAWNS,
  MAP_POOL,
  TILE,
  chooseHuntStartPositions,
  restoreMaze,
} from './maze.js';
import { MenuView } from './menu.js';
import { RunTimer } from './timer.js';
import { TouchControls } from './touch.js';
import {
  fastestTimeForDifficulty,
  loadLeaderboard,
  loadPlayerName,
  recordLeaderboardRun,
  savePlayerName,
} from './storage.js';
import {
  PROTECTED_CHARACTERS,
  PlayerCreature,
  STORY_RULES,
  StoryLevel,
} from './story.js';
import { VictorHunter } from './victor.js';

/** Start-of-run countdown shown over the board before the clock starts. */
const COUNTDOWN_SECONDS = 5;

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
    // Do Not Track / Global Privacy Control win over any stored choice.
    this.consent = analyticsOptedOut() ? 'denied' : loadAnalyticsConsent();
    this.analytics = new Analytics({ consent: this.consent });
    this.bestTimeMs = null;
    this.mapIndex = 0;
    this.currentMap = null;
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
      onPrivacy: () => this.openPrivacy(),
      onConsent: (choice) => this.handleConsent(choice),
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
      if (shown > 0 && shown !== this.countdownShown) {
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

    this.view.setRunTime(this.totalTimeMs + this.runTimer.elapsed(), this.bestTimeMs);
    const creature = this.creature;

    // Victor hunts the Creature; the Creature responds to player input and
    // the protected person flees from the Creature.
    this.player.update(dt, { goal: creature });
    creature.update(dt);
    this.story?.update(dt, { creature });
    this.syncCreaturePower();
    this.syncVictorPower();

    // Reaching the protected person wins before a same-frame catch.
    if (this.story?.creatureReachedElizabeth(creature)) {
      this.beginFinisher();
      return;
    }
    if (creature.touches(this.player)) {
      this.endRun('lost', 'creatureCaught');
      return;
    }
    if (this.player.clone && creature.touches(this.player.clone)) {
      this.endRun('lost', 'cloneCaught');
    }
  }

  play() {
    if (this.screen === 'stage') return;
    if (!this.playerName) {
      this.view.showNamePrompt();
      this.audio.play('open');
      return;
    }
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
      this.view.showNameError('Entrez un nom pour commencer.');
      return;
    }
    this.playerName = savePlayerName(raw);
    this.view.hideNamePrompt();
    this.startGame();
  }

  /** Start a fresh three-stage campaign in the first village. */
  startCampaign() {
    this.campaign = {
      stageIndex: 0,
      mapOffset: this.mapIndex,
      stageTimes: [],
    };
    this.mapIndex = (this.mapIndex + 1) % MAP_POOL.length;
    this.totalTimeMs = 0;
    this.pendingNextStage = false;
    this.startStage();
  }

  /** Build one hunt: its village, its target and the ramped difficulty. */
  startStage() {
    const stage = CAMPAIGN_STAGES[this.campaign.stageIndex];
    const base = DIFFICULTIES[this.settings.difficulty] ?? DIFFICULTIES.normal;
    const difficulty = difficultyForStage(base, stage);

    // Each stage advances to a different stable village, so a campaign never
    // repeats a map between its three hunts.
    const map =
      MAP_POOL[(this.campaign.mapOffset + this.campaign.stageIndex) % MAP_POOL.length];
    this.currentMap = map;
    restoreMaze(this.maze, map.layout);
    this.renderer.refreshMaze();
    this.currentDifficulty = difficulty;
    this.stageStatus = 'countdown';
    this.finisher = null;
    this.warningPlayed = false;
    this.view.setFinishing(false);
    this.renderer.finishEnd();

    const starts = chooseHuntStartPositions(this.maze, { previous: this.lastStarts });
    this.lastStarts = starts;

    this.player = new VictorHunter({
      maze: this.maze,
      spawn: starts.victor,
      speed: difficulty.victorSpeed,
      surgeSpeed: difficulty.victorSurgeSpeed,
      power: { duration: difficulty.victorPowerDuration },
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
    this.story = new StoryLevel({
      maze: this.maze,
      elizabeth: starts.elizabeth,
      protectedCharacter: PROTECTED_CHARACTERS[stage.characterId],
      rules: { ...STORY_RULES, elizabethSpeed: difficulty.elizabethSpeed },
    });

    this.view.hidePause();
    this.view.hideStageResult();
    this.view.setStage(this.story.protectedCharacter, difficulty, {
      index: this.campaign.stageIndex,
      total: CAMPAIGN_STAGES.length,
      stage,
    });
    this.syncCreaturePower();
    this.syncVictorPower();
    this.renderer.setPlayer(this.player);
    this.renderer.setCreature(this.creature);
    this.renderer.setStory(this.story);
    this.bestTimeMs = fastestTimeForDifficulty(loadLeaderboard(), difficulty.id);
    this.analytics.track('stage_started', {
      difficulty: difficulty.id,
      mapId: map?.id ?? '',
      characterId: stage.characterId,
      stageIndex: this.campaign.stageIndex + 1,
    });
    this.runTimer.reset();
    this.view.setRunTime(this.totalTimeMs, this.bestTimeMs);
    this.syncTouchControls();
    window.requestAnimationFrame(() => this.syncStageInsets());
    this.beginCountdown();
  }

  /** Show the five-second warning; the clock starts when it reaches zero. */
  beginCountdown() {
    this.countdownRemaining = COUNTDOWN_SECONDS;
    this.countdownShown = COUNTDOWN_SECONDS;
    this.view.showCountdown(COUNTDOWN_SECONDS);
  }

  beginPlay() {
    this.stageStatus = 'playing';
    this.countdownRemaining = 0;
    this.view.hideCountdown();
    this.syncTouchControls();
    window.requestAnimationFrame(() => this.syncStageInsets());
    this.runTimer.start();
    this.view.setRunTime(this.totalTimeMs, this.bestTimeMs);
    this.audio.play('move');
  }

  /** The on-screen pad and swipe gestures share the keyboard's handlers. */
  handleDirection(direction) {
    if (this.stageStatus !== 'playing') return;
    this.creature?.requestDirection(direction);
  }

  handleDash() {
    if (this.stageStatus !== 'playing') return;
    this.creature?.requestDash();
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
    if (!this.playerName) {
      this.backToMenu();
      this.play();
      return;
    }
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
    this.view.setRunTime(this.totalTimeMs + this.runTimer.elapsed(), this.bestTimeMs);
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
    if (this.campaign) this.campaign.stageTimes.push(stageTimeMs);
    this.view.setRunTime(this.totalTimeMs, this.bestTimeMs);
    const story = this.story?.resolve(ending) ?? null;

    const stageIndex = this.campaign?.stageIndex ?? 0;
    const stageNumber = stageIndex + 1;
    const stageTotal = CAMPAIGN_STAGES.length;
    const isFinalStage = stageIndex >= stageTotal - 1;
    const nextStage = isFinalStage ? null : CAMPAIGN_STAGES[stageIndex + 1];

    this.analytics.track('stage_ended', {
      outcome: won ? 'won' : 'lost',
      cause: ending,
      difficulty: this.currentDifficulty?.id ?? 'normal',
      mapId: this.currentMap?.id ?? '',
      characterId: this.story?.protectedCharacter?.id ?? '',
      durationMs: stageTimeMs,
      stageIndex: stageNumber,
    });

    this.freezeActors();
    if (!won) {
      this.renderer.catchEffect(this.creature.x, this.creature.y, { final: true });
      this.renderer.lifeLost();
    }

    // Only a campaign completed in one run enters the records, timed as one.
    let record = null;
    if (won && isFinalStage) {
      const character = this.story?.protectedCharacter;
      const run = {
        name: this.playerName ?? DEFAULT_PLAYER_NAME,
        difficulty: this.currentDifficulty.id,
        timeMs: this.totalTimeMs,
        characterId: character?.id ?? '',
        characterName: character?.name ?? '',
        mapId: this.currentMap?.id ?? '',
        mapLabel: this.currentMap?.label ?? '',
        at: new Date().toISOString(),
      };
      record = recordLeaderboardRun(run);
    }

    this.pendingNextStage = won && !isFinalStage;

    this.lastResult = {
      outcome: won ? 'won' : 'lost',
      difficulty: this.currentDifficulty.id,
      cause: ending,
      story: story?.ending ?? null,
      stageTimeMs,
      totalTimeMs: this.totalTimeMs,
      stage: { index: stageNumber, total: stageTotal, isFinal: isFinalStage },
      mapId: this.currentMap?.id ?? null,
      record,
    };
    this.view.showStageResult({
      outcome: won ? 'won' : 'lost',
      story,
      timeMs: won && !isFinalStage ? stageTimeMs : this.totalTimeMs,
      record,
      mapLabel: this.currentMap?.label ?? '',
      stage: this.lastResult.stage,
      nextTargetName: nextStage
        ? PROTECTED_CHARACTERS[nextStage.characterId]?.name ?? ''
        : '',
    });
    this.audio.play(won ? 'win' : 'lose');
  }

  freezeActors() {
    if (this.player) this.player.moving = false;
    if (this.player?.clone) this.player.clone.moving = false;
    if (this.creature) this.creature.moving = false;
    if (this.story?.elizabeth) this.story.elizabeth.moving = false;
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
    this.syncTouchControls();
    this.runTimer.stop();
    this.currentMap = null;
    this.player = null;
    this.creature = null;
    this.story = null;
    this.currentDifficulty = null;
    this.campaign = null;
    this.pendingNextStage = false;
    this.totalTimeMs = 0;
    this.renderer.setPlayer(null);
    this.renderer.setCreature(null);
    this.renderer.setStory(null);
    this.countdownRemaining = 0;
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
