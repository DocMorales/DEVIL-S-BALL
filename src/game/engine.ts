import { CHARACTER_PRESETS, GAME_CONFIG, type BotDifficulty } from '../config/gameConfig';
import { RUN_CONFIG, type GironeConfig, type MiniBossRuleId } from '../config/runConfig';
import {
  applyBounceObstacleIfIntersects,
  evaluateBallPosition,
  getEffectiveLanding,
} from './ballPath';
import { chooseBotDevilPower, planBotResponse } from './botAI';
import {
  canCollectChaosPowerup,
  getChaosPowerupLabel,
  pickChaosPowerup,
  rollNextChaosGlowThreshold,
} from './chaosPowerups';
import {
  canCastDevilPower,
  checkFlameZoneRebound,
  createDevilDisturbance,
  resolveDevilPowerBooking,
} from './devilPowers';
import {
  applyLifeLossToPlayer,
  cartesianToPolar,
  clampAimPoint,
  clampToSector,
  classifyAimZone,
  classifyArenaPoint,
  computeArenaTransform,
  computeFreeAimLanding,
  computeLandingPoint,
  computeNextFlightDurationSec,
  computeSectors,
  evaluateGroundLanding,
  isInPreparationWindow,
  isValidHitQuality,
  isWithinCatchRadius,
  judgeTiming,
  normalizeAngle,
  polarToCartesian,
  resolveTargetPlayer,
  sanitizeNickname,
  stepPlayerMovement,
} from './gameLogic';
import { InputController } from './inputController';
import {
  LocalNetworkSync,
  PositionSyncThrottler,
  interpolateRemotePosition,
  roundCoord,
  type NetworkSync,
  type OnlineCalloutPayload,
  type OnlineMatchSnapshot,
  type OnlineSfxPayload,
} from './networkSync';
import type {
  ActiveDisturbance,
  AimZoneKind,
  BallFlight,
  CurveType,
  DevilPowerType,
  FloatingCallout,
  HudSnapshot,
  LobbyConfig,
  MatchSummary,
  PlayerState,
  ScreenState,
  Sector,
  TimingQuality,
  UserSettings,
  Vec2,
} from './types';
import { ArenaRenderer } from '../theme/renderer';
import { SoundEngine } from '../theme/soundEngine';
import type { ComputedRunModifiers } from './modifierPipeline';
import { FINAL_BOSS_DATA, MINI_BOSS_RULE_BY_ID, RUN_CHARACTER_BY_ID, UPGRADE_BY_ID } from './relicsData';
import type { GironeMatchReport } from './runLogic';

export interface RunGironeLaunchConfig {
  gironeConfig: GironeConfig;
  characterId: string;
  humanName: string;
  lives: number;
  maxLives: number;
  anime: number;
  relicIds: string[];
  miniBossRuleId: MiniBossRuleId | null;
  modifiers: ComputedRunModifiers;
  seed: string;
}

interface ActiveRunMatchContext {
  config: RunGironeLaunchConfig;
  onFinished: (report: GironeMatchReport) => void;
  botDifficultyById: Map<string, BotDifficulty>;
  bossPlayerId: string | null;
  bossDisturbanceTimerSec: number;
  homeFlamesTimerSec: number;
  humanPerfectStreak: number;
  maxPerfectStreak: number;
  livesLostInGirone: number;
  truceSlowHitsLeft: number;
  spareHeartRemaining: number;
  spareHeartTriggered: boolean;
  freeFoulRemaining: number;
  doublePlayRemaining: number;
  echoTargetPlayerId: string | null;
  finishedDispatched: boolean;
}

export interface OnlineEngineCallbacks {
  onSendPos: (x: number, y: number) => void;
  onSendKick: (payload: { playerPos: Vec2; aimPos: Vec2; curve: CurveType }) => void;
  onSendDevilPower: (power: DevilPowerType) => void;
  onSendEmote: (label: string) => void;
}

export class DevilsBallEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private renderer: ArenaRenderer;
  public sound: SoundEngine;
  private input: InputController;
  private network: NetworkSync;
  private posThrottler: PositionSyncThrottler;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private simTimeMs = 0;
  private elapsedSec = 0;
  private matchStartMs = 0;

  private screen: ScreenState = 'title';
  private isDemo = true;
  private onlineMode = false;
  private localPlayerId: string | null = null;
  private onlineCallbacks: OnlineEngineCallbacks | null = null;
  private remoteTargetPos = new Map<string, Vec2>();
  private onlineCountdownActive = false;
  private onlineCountdownVal = 0;
  private onlineCountdownProg = 0;
  private lobby: LobbyConfig;
  private settings: UserSettings;

  private players: PlayerState[] = [];
  private sectors: Sector[] = [];
  private balls: BallFlight[] = [];
  private activeDisturbance: ActiveDisturbance | null = null;
  private callouts: FloatingCallout[] = [];
  private calloutSeq = 1;
  private ballSeq = 1;

  // Stato partita
  private baseFlightSec: number = GAME_CONFIG.ball.initialFlightSec;
  private rallyCount = 0;
  private bestRally = 0;
  private consecutiveNeutrals = 0;
  private eliminationCounter = 0;
  private lastLifeLossMs = -99999;

  // Transizioni & Conto alla rovescia
  private countdownTimer = 0;
  private lastCountdownInt = -1;
  private pauseTransitionTimer = 0;
  private pendingServeAfterPause = false;

  // Duello finale (2 giocatori)
  private duelActive = false;
  private duelElapsedSec = 0;
  private suddenDeath = false;

  // Modalità Caos
  private nextChaosGlowAtRally = 5;
  private fireballKicksLeft = 0;
  private doubleBallEndMs = 0;

  // Juice
  private hitstopSec = 0;
  private shakeTrauma = 0;
  private impactFlashAlpha = 0;
  private impactFlashPos: Vec2 | null = null;

  // Mira libera & effetto
  private aimPos: Vec2 = { x: 0, y: -0.68 };
  private keyboardCurve: CurveType = 'straight';

  // Tutorial interattivo 30s
  private tutorialActive = false;
  private tutorialTimeLeftSec = 0;
  private tutorialStep = 0;
  private tutorialMovedDone = false;
  private tutorialKicksDone = 0;
  private tutorialAimDone = false;

  // Snapshot HUD deduplicato
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private lastHudEmitMs = 0;
  private lastHudKey = '';
  private lastCalloutText: string | null = null;
  private matchSummary: MatchSummary | null = null;
  private endBeatTimer = 0;
  private pendingGameOver = false;
  private runContext: ActiveRunMatchContext | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    lobby: LobbyConfig,
    settings: UserSettings,
    onHudUpdate: (snapshot: HudSnapshot) => void
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.lobby = { ...lobby };
    this.settings = { ...settings };
    this.onHudUpdate = onHudUpdate;

    this.renderer = new ArenaRenderer();
    this.sound = new SoundEngine();
    this.sound.configure(settings);
    this.network = new LocalNetworkSync();
    this.posThrottler = new PositionSyncThrottler();

    this.input = new InputController(canvas, {
      getArenaTransform: () => {
        const w = this.canvas.clientWidth || window.innerWidth;
        const h = this.canvas.clientHeight || window.innerHeight;
        return computeArenaTransform(w, h, this.isDemo);
      },
      isDevilMode: () => {
        const human = this.getLocalPlayer();
        return Boolean(human && !human.isAlive);
      },
      onCheckNameplateTap: (screenPos) => this.handleNameplateTap(screenPos),
      onAimSet: (arenaPos) => {
        this.aimPos = clampAimPoint(arenaPos);
        this.tutorialAimDone = true;
      },
      onKickPress: (timeMs) => this.handleHumanPress(timeMs),
      onTabCycleTarget: () => this.cycleTabTarget(),
      onToggleCurve: (dir) => this.toggleCurve(dir),
      onResetCurve: () => {
        this.keyboardCurve = 'straight';
        this.emitHud(true);
      },
      onDevilPowerKey: (power) => this.triggerHumanDevilPower(power),
      onTogglePause: () => {
        if (this.screen === 'playing') this.pauseGame();
        else if (this.screen === 'paused') this.resumeGame();
      },
      onToggleMute: () => {
        this.settings.muted = !this.settings.muted;
        this.sound.configure(this.settings);
      },
    });

    this.startDemoScene();
    this.startLoop();
  }

  public updateSettings(next: UserSettings): void {
    this.settings = { ...next };
    this.sound.configure(next);
    if (!next.muted && this.screen === 'playing' && !this.isDemo) {
      this.sound.startMusic();
    }
    this.emitHud(true);
  }

  public updateLobby(next: LobbyConfig): void {
    this.lobby = { ...next };
  }

  public setVirtualMoveVector(vec: Vec2): void {
    this.input.setVirtualMoveVector(vec);
  }

  public triggerMobileKick(): void {
    this.handleHumanPress(performance.now());
  }

  public toggleCurve(dir: 'left' | 'right'): void {
    this.keyboardCurve = this.keyboardCurve === dir ? 'straight' : dir;
    this.tutorialAimDone = true;
    this.sound.playUiClick();
    this.emitHud(true);
  }

  private getLocalPlayer(): PlayerState | null {
    if (this.localPlayerId) {
      return this.players.find((p) => p.id === this.localPlayerId) ?? null;
    }
    return this.players.find((p) => p.isHuman) ?? null;
  }

  public isOnlineMatch(): boolean {
    return this.onlineMode;
  }

  public isRunMatch(): boolean {
    return this.runContext !== null;
  }

  public cycleTabTarget(): void {
    const human = this.getLocalPlayer();
    if (!human || !human.isAlive) return;
    const enemies = this.sectors.filter((s) => s.playerId !== human.id);
    if (enemies.length === 0) return;

    const currentZone = classifyArenaPoint(this.aimPos, this.sectors);
    const currentId = currentZone.zone === 'PLAYER' ? currentZone.playerId : null;
    const idx = enemies.findIndex((s) => s.playerId === currentId);
    const nextSec = enemies[(idx + 1) % enemies.length];

    this.aimPos = polarToCartesian(nextSec.centerAngle, 0.68);
    this.tutorialAimDone = true;
    this.sound.playUiClick();
    this.emitHud(true);
  }

  private handleNameplateTap(screenPos: Vec2): boolean {
    if (this.screen !== 'playing' || this.isDemo) return false;
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const enemyId = this.renderer.hitTestEnemyNameplate(screenPos, w, h, this.isDemo);
    if (!enemyId) return false;

    const sec = this.sectors.find((s) => s.playerId === enemyId);
    if (!sec) return false;

    this.aimPos = polarToCartesian(sec.centerAngle, 0.68);
    this.tutorialAimDone = true;
    this.sound.playUiClick();
    this.emitHud(true);
    return true;
  }

  public startDemoScene(): void {
    this.screen = 'title';
    this.isDemo = true;
    this.onlineMode = false;
    this.runContext = null;
    this.localPlayerId = null;
    this.onlineCallbacks = null;
    this.remoteTargetPos.clear();
    this.onlineCountdownActive = false;
    this.matchSummary = null;
    this.pendingGameOver = false;
    this.input.setEnabled(false);
    this.sound.stopMusic();

    this.setupPlayers(6, true);
    this.resetRoundVariables();
    this.countdownTimer = 0;
    this.spawnServeBall(true);
    this.syncBodyState();
    this.emitHud(true);
  }

  public startMatch(lobbyOverride?: LobbyConfig): void {
    if (lobbyOverride) {
      this.lobby = { ...lobbyOverride };
    }
    this.screen = 'playing';
    this.isDemo = false;
    this.onlineMode = false;
    this.runContext = null;
    this.localPlayerId = 'p0';
    this.onlineCallbacks = null;
    this.remoteTargetPos.clear();
    this.onlineCountdownActive = false;
    this.matchSummary = null;
    this.pendingGameOver = false;
    this.endBeatTimer = 0;
    this.matchStartMs = this.simTimeMs;

    this.sound.setIntensity(0);
    if (!this.settings.muted) {
      this.sound.startMusic();
    }

    this.setupPlayers(this.lobby.playerCount, false);
    this.resetRoundVariables();

    this.tutorialActive = this.lobby.showTutorial;
    this.tutorialTimeLeftSec = this.tutorialActive ? GAME_CONFIG.match.tutorialDurationSec : 0;
    this.tutorialStep = this.tutorialActive ? 1 : 0;
    this.tutorialMovedDone = false;
    this.tutorialKicksDone = 0;
    this.tutorialAimDone = false;

    this.countdownTimer = GAME_CONFIG.match.countdownSec + 0.55;
    this.lastCountdownInt = 4;

    this.posThrottler.reset();
    this.input.clearState();
    this.input.setEnabled(true);
    this.syncBodyState();
    this.emitHud(true);
  }

  /**
   * Avvia un girone della Modalità Run (single-player offline roguelike)
   * usando la stessa fisica e le stesse regole del gioco base + i modificatori della Run.
   */
  public startRunGirone(
    config: RunGironeLaunchConfig,
    onFinished: (report: GironeMatchReport) => void
  ): void {
    this.screen = 'playing';
    this.isDemo = false;
    this.onlineMode = false;
    this.localPlayerId = 'p0';
    this.onlineCallbacks = null;
    this.remoteTargetPos.clear();
    this.onlineCountdownActive = false;
    this.matchSummary = null;
    this.pendingGameOver = false;
    this.endBeatTimer = 0;
    this.matchStartMs = this.simTimeMs;

    // La Modalità Run usa i diavoletti attivi e Caos off (i potenziamenti sono le reliquie della Run)
    this.lobby = {
      ...this.lobby,
      devilsEnabled: true,
      chaosMode: false,
      showTutorial: false,
    };

    const botDifficultyById = new Map<string, BotDifficulty>();
    const charDef = RUN_CHARACTER_BY_ID[config.characterId];
    const humanPresetId = charDef ? charDef.presetId : 5;
    const humanName = sanitizeNickname(config.humanName || charDef?.name || 'NINA', charDef?.name ?? 'NINA');

    const players: PlayerState[] = [];
    // Giocatore umano (p0)
    players.push({
      id: 'p0',
      name: humanName,
      presetId: humanPresetId,
      isHuman: true,
      isAlive: true,
      lives: config.lives,
      maxLives: config.maxLives,
      hasShield: config.modifiers.startGironeShield,
      pos: { x: 0, y: 0 },
      vel: { x: 0, y: 0 },
      angle: 0,
      radius: GAME_CONFIG.arena.playerOrbitRadius,
      targetAngle: 0,
      targetRadius: GAME_CONFIG.arena.playerOrbitRadius,
      animState: 'idle',
      animTimer: 0,
      hitFlashTimer: 0,
      squashX: 1,
      squashY: 1,
      walkPhase: 0,
      devilCooldownSec: 0,
      devilNextBotActionSec: 5,
      queuedDevilPower: null,
      eliminationOrder: null,
      emoteText: null,
      emoteTimer: 0,
      perfectHits: 0,
      totalHits: 0,
    });

    const usedPresets = new Set<number>([humanPresetId]);
    let nextIdx = 1;
    let bossPlayerId: string | null = null;

    // Eventuale Boss Finale "Il Diavolo" (Girone 5)
    if (config.gironeConfig.isFinalBoss) {
      const bossId = `p${nextIdx++}`;
      bossPlayerId = bossId;
      botDifficultyById.set(bossId, 'hard');
      const bossPreset = FINAL_BOSS_DATA.presetId;
      usedPresets.add(bossPreset);
      players.push({
        id: bossId,
        name: config.gironeConfig.bossName ?? FINAL_BOSS_DATA.name,
        presetId: bossPreset,
        isHuman: false,
        isAlive: true,
        isBoss: true,
        lives: config.gironeConfig.bossLives ?? RUN_CONFIG.bossRules.devilLives,
        maxLives: config.gironeConfig.bossLives ?? RUN_CONFIG.bossRules.devilLives,
        hasShield: false,
        pos: { x: 0, y: 0 },
        vel: { x: 0, y: 0 },
        angle: 0,
        radius: GAME_CONFIG.arena.playerOrbitRadius,
        targetAngle: 0,
        targetRadius: GAME_CONFIG.arena.playerOrbitRadius,
        animState: 'idle',
        animTimer: 0,
        hitFlashTimer: 0,
        squashX: 1,
        squashY: 1,
        walkPhase: 0,
        devilCooldownSec: 0,
        devilNextBotActionSec: 6,
        queuedDevilPower: null,
        eliminationOrder: null,
        emoteText: null,
        emoteTimer: 0,
        perfectHits: 0,
        totalHits: 0,
      });
    }

    // Bot del girone con difficoltà miste da configurazione
    const presetPool = CHARACTER_PRESETS.map((p) => p.id).filter((id) => !usedPresets.has(id));
    for (let b = 0; b < config.gironeConfig.botDifficulties.length; b++) {
      const diff = config.gironeConfig.botDifficulties[b];
      const presetId = presetPool[b % Math.max(1, presetPool.length)] ?? ((b + 1) % CHARACTER_PRESETS.length);
      const preset = CHARACTER_PRESETS[presetId];
      const botId = `p${nextIdx++}`;
      botDifficultyById.set(botId, diff);
      players.push({
        id: botId,
        name: preset.name,
        presetId,
        isHuman: false,
        isAlive: true,
        lives: RUN_CONFIG.startingLives,
        maxLives: RUN_CONFIG.startingLives,
        hasShield: false,
        pos: { x: 0, y: 0 },
        vel: { x: 0, y: 0 },
        angle: 0,
        radius: GAME_CONFIG.arena.playerOrbitRadius,
        targetAngle: 0,
        targetRadius: GAME_CONFIG.arena.playerOrbitRadius,
        animState: 'idle',
        animTimer: 0,
        hitFlashTimer: 0,
        squashX: 1,
        squashY: 1,
        walkPhase: 0,
        devilCooldownSec: 0,
        devilNextBotActionSec: 4 + Math.random() * 4,
        queuedDevilPower: null,
        eliminationOrder: null,
        emoteText: null,
        emoteTimer: 0,
        perfectHits: 0,
        totalHits: 0,
      });
    }

    this.runContext = {
      config,
      onFinished,
      botDifficultyById,
      bossPlayerId,
      bossDisturbanceTimerSec: config.gironeConfig.bossDisturbanceIntervalSec ?? RUN_CONFIG.bossRules.devilDisturbanceIntervalSec,
      homeFlamesTimerSec: RUN_CONFIG.bossRules.homeFlamesIntervalSec,
      humanPerfectStreak: 0,
      maxPerfectStreak: 0,
      livesLostInGirone: 0,
      truceSlowHitsLeft: 0,
      spareHeartRemaining: config.modifiers.spareHeartPerGirone,
      spareHeartTriggered: false,
      freeFoulRemaining: config.modifiers.freeFoulPerGirone,
      doublePlayRemaining: config.modifiers.doublePlayPerGirone,
      echoTargetPlayerId: null,
      finishedDispatched: false,
    };

    this.players = players;
    this.sectors = computeSectors(
      this.players.map((p) => p.id),
      this.getRunSectorWeights()
    );
    for (const s of this.sectors) {
      const p = this.players.find((pl) => pl.id === s.playerId);
      if (p) {
        const startPos = clampToSector(
          polarToCartesian(s.centerAngle, GAME_CONFIG.arena.playerOrbitRadius),
          s
        );
        p.pos = startPos;
        p.vel = { x: 0, y: 0 };
        p.angle = s.centerAngle;
        p.targetAngle = s.centerAngle;
        p.radius = Math.hypot(startPos.x, startPos.y);
        p.targetRadius = p.radius;
      }
    }

    const opp = resolveTargetPlayer('p0', null, this.sectors);
    this.aimPos = opp ? polarToCartesian(opp.centerAngle, 0.68) : { x: 0, y: -0.68 };
    this.keyboardCurve = 'straight';

    this.resetRoundVariables();
    this.tutorialActive = false;
    this.tutorialStep = 0;
    this.tutorialTimeLeftSec = 0;

    this.sound.setIntensity(0);
    if (!this.settings.muted) {
      this.sound.startMusic();
    }

    this.countdownTimer = GAME_CONFIG.match.countdownSec + 0.55;
    this.lastCountdownInt = 4;

    this.posThrottler.reset();
    this.input.clearState();
    this.input.setEnabled(true);
    this.syncBodyState();
    this.emitHud(true);
  }

  private getRunSectorWeights(): Record<string, number> | undefined {
    if (!this.runContext) return undefined;
    const w = this.runContext.config.modifiers.sectorWidthWeight;
    if (Math.abs(w - 1.0) < 0.001) return undefined;
    return { p0: w };
  }

  public startOnlineMatch(
    seatId: string,
    snapshot: OnlineMatchSnapshot,
    callbacks: OnlineEngineCallbacks
  ): void {
    this.onlineMode = true;
    this.runContext = null;
    this.localPlayerId = seatId;
    this.onlineCallbacks = callbacks;
    this.isDemo = false;
    this.screen = 'playing';
    this.matchSummary = null;
    this.pendingGameOver = false;
    this.endBeatTimer = 0;
    this.tutorialActive = false;
    this.tutorialStep = 0;
    this.tutorialTimeLeftSec = 0;
    this.keyboardCurve = 'straight';
    this.callouts = [];
    this.remoteTargetPos.clear();
    this.posThrottler.reset();

    this.applyOnlineSnapshot(snapshot, true);

    const opp = resolveTargetPlayer(seatId, null, this.sectors);
    this.aimPos = opp ? polarToCartesian(opp.centerAngle, 0.68) : { x: 0, y: -0.68 };

    this.sound.setIntensity(0);
    if (!this.settings.muted) {
      this.sound.startMusic();
    }

    this.input.clearState();
    this.input.setEnabled(true);
    this.syncBodyState();
    this.emitHud(true);
  }

  public applyOnlineSnapshot(snapshot: OnlineMatchSnapshot, isInitial: boolean = false): void {
    if (!this.onlineMode) return;

    if (isInitial || Math.abs(snapshot.simTimeMs - this.simTimeMs) > 130) {
      this.simTimeMs = snapshot.simTimeMs;
    } else {
      this.simTimeMs += (snapshot.simTimeMs - this.simTimeMs) * 0.35;
    }

    this.sectors = snapshot.sectors.map((s) => ({ ...s }));
    this.balls = snapshot.balls.map((b) => ({
      ...b,
      from: { ...b.from },
      to: { ...b.to },
      bounceWaypoint: b.bounceWaypoint ? { ...b.bounceWaypoint } : undefined,
      windShift: b.windShift ? { ...b.windShift } : undefined,
    }));
    this.activeDisturbance = snapshot.activeDisturbance ? { ...snapshot.activeDisturbance } : null;
    this.rallyCount = snapshot.rallyCount;
    this.bestRally = snapshot.bestRally;
    this.baseFlightSec = snapshot.baseFlightSec;
    this.duelActive = snapshot.duelActive;
    this.duelElapsedSec = snapshot.duelElapsedSec;
    this.suddenDeath = snapshot.suddenDeath;
    this.lobby.chaosMode = snapshot.chaosMode;
    this.lobby.devilsEnabled = snapshot.devilsEnabled;
    this.fireballKicksLeft = snapshot.fireballKicksLeft;
    this.doubleBallEndMs = snapshot.doubleBallEndMs;
    this.lastLifeLossMs = snapshot.lastLifeLossMs;
    this.pauseTransitionTimer = snapshot.pauseTransitionTimer;
    this.onlineCountdownActive = snapshot.countdownActive;
    this.onlineCountdownVal = snapshot.countdownValue;
    this.onlineCountdownProg = snapshot.countdownProgress;

    const prevMap = new Map(this.players.map((p) => [p.id, p]));
    this.players = snapshot.players.map((srv) => {
      const prev = prevMap.get(srv.id);
      const isLocal = srv.id === this.localPlayerId;

      if (!isLocal) {
        this.remoteTargetPos.set(srv.id, { x: srv.pos.x, y: srv.pos.y });
      }

      if (!prev || isInitial) {
        return { ...srv, pos: { ...srv.pos }, vel: { ...srv.vel } };
      }

      if (isLocal) {
        const drift = Math.hypot(prev.pos.x - srv.pos.x, prev.pos.y - srv.pos.y);
        const snapPos = !srv.isAlive || snapshot.pauseTransitionTimer > 0 || drift > 0.24;
        const pos = snapPos ? { ...srv.pos } : { ...prev.pos };
        const pol = cartesianToPolar(pos);
        return {
          ...srv,
          pos,
          vel: snapPos ? { x: 0, y: 0 } : { ...prev.vel },
          angle: srv.isAlive ? pol.angle : srv.angle,
          radius: srv.isAlive ? pol.radius : srv.radius,
          walkPhase: prev.walkPhase,
          animState:
            srv.animState === 'hurt' || srv.animState === 'win' || srv.animState === 'perfect_kick'
              ? srv.animState
              : prev.animTimer > 0
              ? prev.animState
              : srv.animState,
          animTimer:
            srv.animState === 'hurt' || srv.animState === 'win' || srv.animState === 'perfect_kick'
              ? srv.animTimer
              : prev.animTimer,
          squashX: Math.max(prev.squashX, srv.squashX),
          squashY: Math.min(prev.squashY, srv.squashY),
        };
      }

      // Giocatore remoto o Bot: mantieni pos visiva attuale per interpolazione fluida (a meno che sia lontano/morto)
      const drift = Math.hypot(prev.pos.x - srv.pos.x, prev.pos.y - srv.pos.y);
      const keepPrevPos = srv.isAlive && drift < 0.45;
      const pos = keepPrevPos ? { ...prev.pos } : { ...srv.pos };
      const pol = cartesianToPolar(pos);
      return {
        ...srv,
        pos,
        vel: { ...srv.vel },
        angle: srv.isAlive ? pol.angle : srv.angle,
        radius: srv.isAlive ? pol.radius : srv.radius,
        walkPhase: prev.walkPhase,
      };
    });

    if (snapshot.status === 'gameover' && snapshot.matchSummary) {
      const me = this.getLocalPlayer();
      this.matchSummary = {
        ...snapshot.matchSummary,
        humanWon: snapshot.matchSummary.winnerId === this.localPlayerId,
        humanPerfectHits: me?.perfectHits ?? snapshot.matchSummary.humanPerfectHits,
        humanTotalHits: me?.totalHits ?? snapshot.matchSummary.humanTotalHits,
      };
      this.screen = 'gameover';
      this.input.setEnabled(false);
      this.sound.stopMusic();
      this.syncBodyState();
    }

    this.emitHud(true);
  }

  public applyRemotePlayerPos(playerId: string, x: number, y: number): void {
    if (!this.onlineMode || playerId === this.localPlayerId) return;
    this.remoteTargetPos.set(playerId, { x, y });
  }

  public applyOnlineCallout(payload: OnlineCalloutPayload): void {
    if (!this.onlineMode) return;
    this.spawnCallout(
      payload.text,
      payload.subtext,
      payload.x,
      payload.y,
      payload.color,
      payload.scale ?? 1.0
    );
  }

  public applyOnlineSfx(payload: OnlineSfxPayload): void {
    if (!this.onlineMode) return;

    if (payload.burstPos && payload.burstColor) {
      this.renderer.spawnBurst(payload.burstPos, 20, payload.burstColor, 16, 200, 220);
    }

    switch (payload.kind) {
      case 'countdown':
        if (payload.countdownVal !== undefined) {
          this.sound.playCountdown(payload.countdownVal);
        }
        break;
      case 'kick':
        if (payload.quality) {
          this.sound.playKick(payload.quality, Boolean(payload.curved));
          if (payload.quality === 'PERFECT' && !this.settings.reduceEffects) {
            this.shakeTrauma = Math.max(this.shakeTrauma, 0.35);
            this.impactFlashAlpha = 0.7;
            this.impactFlashPos = payload.burstPos ?? null;
          }
        }
        break;
      case 'life_loss':
        this.sound.playLifeLoss();
        if (!this.settings.reduceEffects) {
          this.shakeTrauma = 0.8;
        }
        break;
      case 'elimination':
        this.sound.playElimination();
        break;
      case 'shield':
        this.sound.playShieldBlock();
        break;
      case 'neutral':
        this.sound.playNeutralBounce();
        break;
      case 'devil':
        if (payload.devilType) {
          this.sound.playDevilPower(payload.devilType);
        }
        break;
      case 'powerup':
        if (payload.powerup) {
          this.sound.playPowerup(payload.powerup);
        }
        break;
      case 'victory':
        this.sound.stopMusic();
        this.sound.playVictory();
        break;
    }
  }

  public exitOnlineMatch(): void {
    this.startDemoScene();
  }

  public pauseGame(): void {
    if (this.screen !== 'playing' || this.isDemo) return;
    this.screen = 'paused';
    this.input.clearState();
    this.input.setEnabled(false);
    if (!this.onlineMode) {
      this.sound.stopMusic();
    }
    this.syncBodyState();
    this.emitHud(true);
  }

  public resumeGame(): void {
    if (this.screen !== 'paused') return;
    this.screen = 'playing';
    this.input.clearState();
    this.input.setEnabled(true);
    if (!this.settings.muted) {
      this.sound.startMusic();
    }
    this.syncBodyState();
    this.emitHud(true);
  }

  public triggerHumanEmote(label: string): void {
    const human = this.getLocalPlayer();
    if (!human) return;
    human.emoteText = label;
    human.emoteTimer = 2.0;
    this.sound.playUiClick();
    if (this.onlineMode) {
      this.onlineCallbacks?.onSendEmote(label);
    }
  }

  public triggerHumanDevilPower(type: DevilPowerType): boolean {
    if (this.screen !== 'playing' || this.isDemo) return false;
    const human = this.getLocalPlayer();
    if (!human || human.isAlive || !this.lobby.devilsEnabled) return false;

    const check = canCastDevilPower({
      caster: human,
      devilsEnabled: this.lobby.devilsEnabled,
      activeDisturbance: this.activeDisturbance,
      nowMs: this.simTimeMs,
      lastLifeLossMs: this.lastLifeLossMs,
      balls: this.balls,
      isPausedOrTransition:
        (this.onlineMode ? this.onlineCountdownActive : this.countdownTimer > 0) ||
        this.pauseTransitionTimer > 0,
    });

    const booking = resolveDevilPowerBooking({
      currentQueued: human.queuedDevilPower ?? null,
      requestedPower: type,
      canCastNow: check.canCast,
      canBook: !human.isAlive && this.lobby.devilsEnabled,
    });

    if (this.onlineMode) {
      human.queuedDevilPower = booking.nextQueued;
      if (booking.action === 'booked' || booking.action === 'cancelled') {
        this.sound.playUiClick();
      }
      this.onlineCallbacks?.onSendDevilPower(type);
      this.emitHud(true);
      return booking.action !== 'ignored';
    }

    if (booking.action === 'cast_now') {
      human.queuedDevilPower = null;
      return this.tryActivateDevilPower(human, type);
    }

    if (booking.action === 'booked' || booking.action === 'cancelled') {
      human.queuedDevilPower = booking.nextQueued;
      this.sound.playUiClick();
      this.emitHud(true);
      return true;
    }

    return false;
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.sound.stopMusic();
    this.input.destroy();
  }

  private syncBodyState(): void {
    if (typeof document !== 'undefined') {
      document.body.dataset.state = this.screen;
    }
  }

  private setupPlayers(count: number, allBots: boolean): void {
    const clamped = Math.max(
      GAME_CONFIG.match.minPlayers,
      Math.min(GAME_CONFIG.match.maxPlayers, count)
    );
    const usedPresets: number[] = [];
    const humanPreset = this.lobby.humanPresetId % CHARACTER_PRESETS.length;
    usedPresets.push(humanPreset);

    for (let i = 0; i < CHARACTER_PRESETS.length && usedPresets.length < clamped; i++) {
      if (!usedPresets.includes(i)) {
        usedPresets.push(i);
      }
    }

    const humanName = sanitizeNickname(this.lobby.humanName, CHARACTER_PRESETS[humanPreset].name);

    this.players = usedPresets.slice(0, clamped).map((presetId, idx) => {
      const preset = CHARACTER_PRESETS[presetId];
      const isHuman = !allBots && idx === 0;
      return {
        id: `p${idx}`,
        name: isHuman ? humanName : preset.name,
        presetId,
        isHuman,
        isAlive: true,
        lives: this.lobby.lives,
        maxLives: this.lobby.lives,
        hasShield: false,
        pos: { x: 0, y: 0 },
        vel: { x: 0, y: 0 },
        angle: 0,
        radius: GAME_CONFIG.arena.playerOrbitRadius,
        targetAngle: 0,
        targetRadius: GAME_CONFIG.arena.playerOrbitRadius,
        animState: 'idle',
        animTimer: 0,
        hitFlashTimer: 0,
        squashX: 1,
        squashY: 1,
        walkPhase: 0,
        devilCooldownSec: 0,
        devilNextBotActionSec: 4 + Math.random() * 4,
        queuedDevilPower: null,
        eliminationOrder: null,
        emoteText: null,
        emoteTimer: 0,
        perfectHits: 0,
        totalHits: 0,
      };
    });

    this.sectors = computeSectors(this.players.map((p) => p.id));
    for (const s of this.sectors) {
      const p = this.players.find((pl) => pl.id === s.playerId);
      if (p) {
        const startPos = clampToSector(
          polarToCartesian(s.centerAngle, GAME_CONFIG.arena.playerOrbitRadius),
          s
        );
        p.pos = startPos;
        p.vel = { x: 0, y: 0 };
        p.angle = s.centerAngle;
        p.targetAngle = s.centerAngle;
        p.radius = Math.hypot(startPos.x, startPos.y);
        p.targetRadius = p.radius;
      }
    }

    // Posiziona il mirino iniziale nel settore dell'avversario opposto
    const human = this.players.find((p) => p.isHuman);
    if (human) {
      const opp = resolveTargetPlayer(human.id, null, this.sectors);
      this.aimPos = opp ? polarToCartesian(opp.centerAngle, 0.68) : { x: 0, y: -0.68 };
    } else {
      this.aimPos = { x: 0, y: -0.68 };
    }
    this.keyboardCurve = 'straight';
  }

  private resetRoundVariables(): void {
    this.balls = [];
    this.activeDisturbance = null;
    this.callouts = [];
    this.baseFlightSec = GAME_CONFIG.ball.initialFlightSec;
    this.rallyCount = 0;
    this.bestRally = 0;
    this.consecutiveNeutrals = 0;
    this.eliminationCounter = 0;
    this.lastLifeLossMs = -99999;
    this.pauseTransitionTimer = 0;
    this.pendingServeAfterPause = false;
    this.duelActive = this.players.filter((p) => p.isAlive).length === 2;
    this.duelElapsedSec = 0;
    this.suddenDeath = false;
    this.nextChaosGlowAtRally = rollNextChaosGlowThreshold();
    this.fireballKicksLeft = 0;
    this.doubleBallEndMs = 0;
    this.hitstopSec = 0;
    this.shakeTrauma = 0;
    this.impactFlashAlpha = 0;
    this.lastCalloutText = null;
  }

  private startLoop(): void {
    this.lastFrameMs = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastFrameMs) / 1000;
      this.lastFrameMs = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      this.update(dt);
      this.renderFrame();

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private update(dt: number): void {
    this.elapsedSec += dt;

    // Interroga sempre il controller (Gamepad API) così Start funziona anche in pausa
    this.input.pollGamepad(performance.now());

    this.renderer.updateParticles(dt);
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.4);
    }
    if (this.impactFlashAlpha > 0) {
      this.impactFlashAlpha = Math.max(0, this.impactFlashAlpha - dt * 7);
    }

    if (this.screen === 'gameover' && !this.settings.reduceEffects && Math.random() < 0.35) {
      this.renderer.spawnVictoryConfetti();
    }

    if (this.screen === 'gameover') {
      return;
    }

    if (this.screen === 'paused' && !this.onlineMode) {
      return;
    }

    if (this.hitstopSec > 0 && !this.onlineMode) {
      this.hitstopSec = Math.max(0, this.hitstopSec - dt);
      return;
    }

    this.simTimeMs += dt * 1000;

    // Aggiorna mirino con frecce da tastiera o stick destro del controller
    if (!this.isDemo && this.screen === 'playing') {
      const aimVec = this.input.getKeyboardAimVector();
      if (aimVec.x !== 0 || aimVec.y !== 0) {
        const aimSpeed = this.input.isGamepadConnected()
          ? GAME_CONFIG.gamepad.aimSpeed
          : GAME_CONFIG.aim.keyboardSpeed;
        this.aimPos = clampAimPoint({
          x: this.aimPos.x + aimVec.x * aimSpeed * dt,
          y: this.aimPos.y + aimVec.y * aimSpeed * dt,
        });
        this.tutorialAimDone = true;
      }
    }

    // Modalità online: il server è autorevole su palla/bot/regole; il client simula movimento locale + interpolazione remota
    if (this.onlineMode) {
      this.updateOnlineFrame(dt);
      return;
    }

    if (this.pendingGameOver) {
      this.endBeatTimer -= dt;
      this.updateActors(dt);
      this.updateCallouts(dt);
      if (this.endBeatTimer <= 0) {
        this.pendingGameOver = false;
        this.finalizeMatchSummary();
      }
      return;
    }

    if (this.countdownTimer > 0) {
      this.countdownTimer = Math.max(0, this.countdownTimer - dt);
      const val = Math.ceil(this.countdownTimer - 0.55);
      const displayVal = Math.max(0, val);
      if (displayVal !== this.lastCountdownInt && displayVal <= 3) {
        this.lastCountdownInt = displayVal;
        if (!this.isDemo) {
          this.sound.playCountdown(displayVal);
        }
        this.emitHud(true);
      }
      if (this.countdownTimer <= 0) {
        this.spawnServeBall(true);
        this.emitHud(true);
      }
      this.updateActors(dt);
      return;
    }

    // Tutorial timer 30s
    if (this.tutorialActive && !this.isDemo) {
      this.tutorialTimeLeftSec = Math.max(0, this.tutorialTimeLeftSec - dt);
      if (this.tutorialTimeLeftSec <= 0) {
        this.tutorialActive = false;
        this.tutorialStep = 0;
      } else {
        if (!this.tutorialMovedDone && this.tutorialKicksDone === 0) this.tutorialStep = 1;
        else if (this.tutorialKicksDone === 0) this.tutorialStep = 2;
        else this.tutorialStep = 3;
      }
    }

    // Timer duello finale
    const alivePlayers = this.players.filter((p) => p.isAlive);
    if (!this.isDemo && alivePlayers.length === 2) {
      if (!this.duelActive) {
        this.duelActive = true;
        this.duelElapsedSec = 0;
        this.spawnCallout('DUELLO FINALE!', '2 GIOCATORI RIMASTI', 0, -0.1, '#FFD23F', 1.1);
      }
      this.duelElapsedSec += dt;
      if (!this.suddenDeath && this.duelElapsedSec >= GAME_CONFIG.match.duelSuddenDeathSec) {
        this.suddenDeath = true;
        this.spawnCallout('MORTE IMPROVVISA!', 'ACCELERAZIONE x2', 0, -0.1, '#FF3B5C', 1.15);
      }
    }

    // Pausa ricalcolo settori (0.8s) o post perdita vita
    if (this.pauseTransitionTimer > 0) {
      this.pauseTransitionTimer = Math.max(0, this.pauseTransitionTimer - dt);
      this.updateActors(dt);
      this.updateCallouts(dt);
      if (this.pauseTransitionTimer <= 0 && this.pendingServeAfterPause) {
        this.pendingServeAfterPause = false;
        this.spawnServeBall(true);
      }
      return;
    }

    if (this.activeDisturbance && this.simTimeMs >= this.activeDisturbance.endMs) {
      this.activeDisturbance = null;
    }

    if (this.doubleBallEndMs > 0 && this.simTimeMs >= this.doubleBallEndMs) {
      this.doubleBallEndMs = 0;
    }

    this.updateRunSpecialRules(dt);
    this.updateDevils(dt);
    this.updateBalls(dt);
    this.updateActors(dt);
    this.updateCallouts(dt);

    this.sound.setIntensity(this.getSpeedRatio());

    if (this.simTimeMs - this.lastHudEmitMs >= 85) {
      this.emitHud(false);
    }
  }

  private updateOnlineFrame(dt: number): void {
    const isFog =
      this.activeDisturbance?.type === 'fog' && this.simTimeMs <= this.activeDisturbance.endMs;

    // Scie infuocate delle palle in volo (intensità proporzionale alla velocità del tiro)
    const speedRatio = this.getSpeedRatio();
    if (!this.settings.reduceEffects) {
      for (const ball of this.balls) {
        const ev = evaluateBallPosition(ball, this.simTimeMs, isFog);
        const fireIntensity = ball.isFireball ? 1 : speedRatio;
        if (Math.random() < 0.42 + fireIntensity * 0.55) {
          const trailColor = ball.isFireball
            ? Math.random() < 0.45
              ? '#FFD23F'
              : '#FF5A1F'
            : ball.isGlowingChaos
            ? '#FFD23F'
            : fireIntensity > 0.35
            ? Math.random() < 0.5
              ? '#FF7B1F'
              : '#FFD23F'
            : '#FF9B26';
          const dotSize = ball.isFireball ? 7 : Math.round(4 + fireIntensity * 3);
          this.renderer.spawnTrailDot(ev.ground, ev.heightPx, trailColor, dotSize);
        }
      }
    }

    // Aggiorna attori: locale 100% manuale + remoti interpolati fluidamente
    for (const p of this.players) {
      if (p.hitFlashTimer > 0) p.hitFlashTimer = Math.max(0, p.hitFlashTimer - dt);
      if (p.emoteTimer > 0) {
        p.emoteTimer = Math.max(0, p.emoteTimer - dt);
        if (p.emoteTimer <= 0) p.emoteText = null;
      }
      p.squashX += (1 - p.squashX) * Math.min(1, dt * 14);
      p.squashY += (1 - p.squashY) * Math.min(1, dt * 14);
      if (p.animTimer > 0) {
        p.animTimer = Math.max(0, p.animTimer - dt);
        if (p.animTimer <= 0 && p.animState !== 'win') {
          p.animState = 'idle';
        }
      }

      if (!p.isAlive) {
        // Orbita diavoletto
        p.angle = normalizeAngle(p.angle + dt * (0.38 + (p.presetId % 3) * 0.08));
        p.radius += (GAME_CONFIG.arena.devilOrbitRadius - p.radius) * Math.min(1, dt * 4);
        p.pos = polarToCartesian(p.angle, p.radius);
        if (p.devilCooldownSec > 0) {
          p.devilCooldownSec = Math.max(0, p.devilCooldownSec - dt);
        }
        continue;
      }

      const sector = this.sectors.find((s) => s.playerId === p.id);
      if (!sector) continue;

      if (p.id === this.localPlayerId) {
        if (this.pauseTransitionTimer > 0) {
          const targetPos = clampToSector(
            polarToCartesian(sector.centerAngle, GAME_CONFIG.arena.playerOrbitRadius),
            sector
          );
          const alpha = Math.min(1, dt * 6.5);
          p.pos = {
            x: p.pos.x + (targetPos.x - p.pos.x) * alpha,
            y: p.pos.y + (targetPos.y - p.pos.y) * alpha,
          };
          p.vel = { x: 0, y: 0 };
        } else {
          // Movimento 100% manuale (nessun avvicinamento automatico alla palla!)
          const manualInput = this.screen === 'playing' ? this.input.getMoveVector() : { x: 0, y: 0 };
          const step = stepPlayerMovement({
            pos: p.pos,
            vel: p.vel,
            manualInput,
            sector,
            dt,
            assistLevel: 'off',
            assistTarget: null,
          });
          p.pos = step.pos;
          p.vel = step.vel;

          if (step.movedDist > 0.002 && p.animTimer <= 0) {
            p.animState = 'run';
            p.walkPhase += step.movedDist * 8;
          } else if (p.animState === 'run' && step.movedDist <= 0.002) {
            p.animState = 'idle';
          }

          const posPayload = this.posThrottler.shouldSend(p.pos, this.simTimeMs);
          if (posPayload) {
            this.onlineCallbacks?.onSendPos(posPayload.x, posPayload.y);
          }
        }
        const pol = cartesianToPolar(p.pos);
        p.angle = pol.angle;
        p.radius = pol.radius;
      } else {
        const target = this.remoteTargetPos.get(p.id);
        if (target) {
          const next = interpolateRemotePosition(p.pos, target, dt);
          const movedDist = Math.hypot(next.x - p.pos.x, next.y - p.pos.y);
          p.pos = next;
          const pol = cartesianToPolar(p.pos);
          p.angle = pol.angle;
          p.radius = pol.radius;
          if (movedDist > 0.002 && p.animTimer <= 0) {
            p.animState = 'run';
            p.walkPhase += movedDist * 8;
          } else if (p.animState === 'run' && movedDist <= 0.002) {
            p.animState = 'idle';
          }
        }
      }
    }

    this.updateCallouts(dt);
    this.sound.setIntensity(speedRatio);
    if (this.simTimeMs - this.lastHudEmitMs >= 85) {
      this.emitHud(false);
    }
  }

  private getSpeedRatio(): number {
    const { initialFlightSec, minFlightSec } = GAME_CONFIG.ball;
    return Math.max(
      0,
      Math.min(1, (initialFlightSec - this.baseFlightSec) / (initialFlightSec - minFlightSec))
    );
  }

  private generateKickSeed(): number {
    return (
      ((Math.floor(this.simTimeMs * 10) * 2654435761) ^
        (this.ballSeq * 1597334677) ^
        ((Math.random() * 0xffffffff) >>> 0)) >>>
      0
    );
  }

  private spawnServeBall(resetSpeed: boolean, isExtraBall: boolean = false): void {
    const alive = this.players.filter((p) => p.isAlive);
    if (alive.length < 2) return;

    if (resetSpeed && !isExtraBall) {
      const initSpeedMult = this.runContext ? this.runContext.config.modifiers.ballInitialSpeedMult : 1.0;
      this.baseFlightSec = GAME_CONFIG.ball.initialFlightSec / initSpeedMult;
      this.consecutiveNeutrals = 0;
      this.rallyCount = 0;
      this.fireballKicksLeft = 0;
    }

    const human = alive.find((p) => p.isHuman);
    const targetPlayer =
      !this.isDemo && !isExtraBall && this.rallyCount === 0 && human && Math.random() < 0.72
        ? human
        : alive[Math.floor(Math.random() * alive.length)];

    const targetSector = this.sectors.find((s) => s.playerId === targetPlayer.id);
    if (!targetSector) return;

    const to = clampToSector(
      computeLandingPoint(targetSector, 'PERFECT', 'straight'),
      targetSector
    );
    let durationSec = isExtraBall
      ? GAME_CONFIG.ball.initialFlightSec
      : resetSpeed
      ? GAME_CONFIG.ball.serveFlightSec
      : this.baseFlightSec;

    if (this.runContext && this.runContext.truceSlowHitsLeft > 0) {
      durationSec /= Math.max(0.5, 1 - this.runContext.config.modifiers.truceSlowPct);
      this.runContext.truceSlowHitsLeft--;
    }

    const flight: BallFlight = {
      id: `ball_${this.ballSeq++}`,
      isExtraBall,
      from: { x: 0, y: 0 },
      to,
      startMs: this.simTimeMs,
      durationMs: durationSec * 1000,
      curve: 'straight',
      kickerId: null,
      intendedTargetId: targetPlayer.id,
      isServe: true,
      isGlowingChaos: false,
      isFireball: false,
    };

    this.applyActiveBounceToFlight(flight);
    this.planBotForFlightIfNeeded(flight);
    this.balls.push(flight);
  }

  private applyActiveBounceToFlight(flight: BallFlight): void {
    if (
      this.activeDisturbance &&
      this.activeDisturbance.type === 'bounce' &&
      this.activeDisturbance.position &&
      this.activeDisturbance.bounceDeflectionRad !== undefined &&
      this.simTimeMs < this.activeDisturbance.endMs
    ) {
      const deflected = applyBounceObstacleIfIntersects(
        flight.from,
        flight.to,
        this.activeDisturbance.position,
        this.activeDisturbance.bounceDeflectionRad
      );
      if (deflected) {
        flight.bounceWaypoint = deflected.waypoint;
        flight.to = deflected.to;
      }
    }
  }

  private planBotForFlightIfNeeded(flight: BallFlight): void {
    const landing = getEffectiveLanding(flight);
    const zone = classifyArenaPoint(landing, this.sectors);
    if (zone.zone !== 'PLAYER') {
      flight.botDecision = undefined;
      return;
    }
    const defender = this.players.find((p) => p.id === zone.playerId && p.isAlive);
    if (!defender || defender.isHuman) {
      flight.botDecision = undefined;
      return;
    }

    const isFog =
      this.activeDisturbance?.type === 'fog' && this.simTimeMs <= this.activeDisturbance.endMs;
    const diff: BotDifficulty = this.isDemo
      ? 'medium'
      : this.runContext?.botDifficultyById.get(defender.id) ?? this.lobby.botDifficulty;

    let precisionPenalty = 0;
    let echoWindowPenalty = 0;
    if (this.runContext) {
      const human = this.players.find((p) => p.isHuman && p.isAlive);
      if (
        human &&
        human.lives < defender.lives &&
        this.runContext.config.modifiers.underdogBotPenaltyPct > 0
      ) {
        precisionPenalty = this.runContext.config.modifiers.underdogBotPenaltyPct;
      }
      if (this.runContext.echoTargetPlayerId === defender.id) {
        echoWindowPenalty = this.runContext.config.modifiers.perfectEchoPenaltyPct;
        this.runContext.echoTargetPlayerId = null;
      }
    }

    flight.botDecision = planBotResponse({
      bot: defender,
      flight,
      difficulty: diff,
      players: this.players,
      sectors: this.sectors,
      isFogActive: isFog,
      precisionPenalty,
      echoWindowPenalty,
    });
  }

  private updateBalls(dt: number): void {
    const isFog =
      this.activeDisturbance?.type === 'fog' && this.simTimeMs <= this.activeDisturbance.endMs;

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const ball = this.balls[i];
      const ev = evaluateBallPosition(ball, this.simTimeMs, isFog);

      const speedRatio = this.getSpeedRatio();
      if (!this.settings.reduceEffects) {
        const fireIntensity = ball.isFireball ? 1 : speedRatio;
        if (Math.random() < 0.42 + fireIntensity * 0.55) {
          const trailColor = ball.isFireball
            ? Math.random() < 0.45
              ? '#FFD23F'
              : '#FF5A1F'
            : ball.isGlowingChaos
            ? '#FFD23F'
            : fireIntensity > 0.35
            ? Math.random() < 0.5
              ? '#FF7B1F'
              : '#FFD23F'
            : '#FF9B26';
          const dotSize = ball.isFireball ? 7 : Math.round(4 + fireIntensity * 3);
          this.renderer.spawnTrailDot(ev.ground, ev.heightPx, trailColor, dotSize);
        }
      }

      if (ball.bounceWaypoint && !ball.bounceTriggered && ev.progress >= 0.5) {
        ball.bounceTriggered = true;
        if (!this.isDemo) this.sound.playDevilPower('bounce');
        this.renderer.spawnBurst(ball.bounceWaypoint, ev.heightPx, '#2EF2FF', 10, 140, 120);
      }

      if (ball.windApplied && ball.botDecision && !ball.botDecision.executed) {
        const effLanding = getEffectiveLanding(ball);
        const zone = classifyArenaPoint(effLanding, this.sectors);
        if (zone.zone !== 'PLAYER' || zone.playerId !== ball.botDecision.targetPlayerId) {
          this.planBotForFlightIfNeeded(ball);
        } else {
          // Aggiorna punto percepito dopo Vento (con piccola latenza)
          ball.botDecision.perceivedLanding = effLanding;
        }
      }

      // Controllo calcio del Bot (stesso raggio di presa 0,09 degli umani!)
      if (
        ball.botDecision &&
        !ball.botDecision.executed &&
        this.simTimeMs >= ball.botDecision.scheduledKickMs
      ) {
        ball.botDecision.executed = true;
        const bot = this.players.find(
          (p) => p.id === ball.botDecision!.targetPlayerId && p.isAlive
        );
        if (bot) {
          const effLanding = getEffectiveLanding(ball);
          const landingMs = ball.startMs + ball.durationMs;
          const deltaMs = this.simTimeMs - landingMs;
          const quality = judgeTiming(deltaMs, {
            isOnline: this.network.isOnline,
            isFireball: ball.isFireball,
          });
          const reached = isWithinCatchRadius(bot.pos, effLanding);

          if (isValidHitQuality(quality) && !ball.botDecision.willFail && reached) {
            const aimTarget =
              ball.botDecision.aimPoint ??
              (() => {
                const targetSec =
                  this.sectors.find((s) => s.playerId === ball.botDecision!.chosenTargetId) ??
                  resolveTargetPlayer(bot.id, null, this.sectors);
                return targetSec
                  ? polarToCartesian(targetSec.centerAngle, 0.68)
                  : { x: 0, y: 0 };
              })();

            this.executeValidKick(
              i,
              bot,
              quality,
              aimTarget,
              ball.botDecision.curve,
              this.generateKickSeed()
            );
            continue;
          } else {
            bot.animState = 'kick';
            bot.animTimer = 0.2;
            if (!this.isDemo) {
              this.sound.playKick('EARLY');
              if (!reached && isValidHitQuality(quality)) {
                this.spawnCallout('TROPPO LONTANO!', bot.name, bot.pos.x, bot.pos.y, '#FF3B5C', 0.85);
              }
            }
          }
        }
      }

      // Controllo atterraggio a terra
      const landingMs = ball.startMs + ball.durationMs;
      const runWindowMult = this.runContext ? this.runContext.config.modifiers.allTimingWindowMult : 1.0;
      const lateGraceMs =
        ball.humanMissedThisFlight || this.isDemo
          ? 0
          : GAME_CONFIG.timing.normalMs *
            (ball.isFireball ? GAME_CONFIG.chaos.fireballWindowMultiplier : 1) *
            runWindowMult;

      const effLanding = getEffectiveLanding(ball);
      const zone = classifyArenaPoint(effLanding, this.sectors);
      const isHumanDefending =
        zone.zone === 'PLAYER' &&
        this.players.some((p) => p.id === zone.playerId && p.isHuman && p.isAlive);

      const triggerLandingAt = isHumanDefending ? landingMs + lateGraceMs : landingMs + 25;

      if (this.simTimeMs >= triggerLandingAt) {
        this.handleBallTouchGround(i, effLanding);
      }
    }

    if (
      this.balls.length === 0 &&
      this.pauseTransitionTimer <= 0 &&
      !this.pendingGameOver &&
      this.players.filter((p) => p.isAlive).length >= 2
    ) {
      this.spawnServeBall(false);
    }

    void dt;
  }

  private handleHumanPress(_pressTimeMs: number): void {
    if (this.onlineMode) {
      if (
        this.screen !== 'playing' ||
        this.onlineCountdownActive ||
        this.pauseTransitionTimer > 0
      ) {
        return;
      }
      const local = this.getLocalPlayer();
      if (!local || !local.isAlive) return;

      this.sound.unlock();
      local.animState = 'kick';
      local.animTimer = 0.16;

      this.onlineCallbacks?.onSendKick({
        playerPos: { ...local.pos },
        aimPos: clampAimPoint(this.aimPos),
        curve: this.keyboardCurve,
      });
      return;
    }

    if (
      this.screen !== 'playing' ||
      this.isDemo ||
      this.countdownTimer > 0 ||
      this.pauseTransitionTimer > 0
    ) {
      return;
    }

    const human = this.getLocalPlayer();
    if (!human || !human.isAlive) return;

    this.sound.unlock();

    // Trova la palla più vicina all'atterraggio nel settore dell'umano
    let candidateIdx = -1;
    let bestAbsDelta = Infinity;
    let bestDelta = 0;

    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (b.humanMissedThisFlight) continue;
      const effLanding = getEffectiveLanding(b);
      const zone = classifyArenaPoint(effLanding, this.sectors);
      if (zone.zone !== 'PLAYER' || zone.playerId !== human.id) continue;

      const delta = this.simTimeMs - (b.startMs + b.durationMs);
      if (Math.abs(delta) < bestAbsDelta) {
        bestAbsDelta = Math.abs(delta);
        bestDelta = delta;
        candidateIdx = i;
      }
    }

    if (candidateIdx === -1) {
      // Nessuna palla nel proprio settore: breve animazione senza penalità
      human.animState = 'kick';
      human.animTimer = 0.14;
      return;
    }

    const ball = this.balls[candidateIdx];

    // Finestra di preparazione (> 700 ms prima dell'arrivo): ignora senza alcuna penalità!
    if (isInPreparationWindow(bestDelta)) {
      return;
    }

    const runMods = this.runContext?.config.modifiers;
    let quality = judgeTiming(bestDelta, {
      isOnline: this.network.isOnline,
      isFireball: ball.isFireball,
      windowMultiplier: runMods?.allTimingWindowMult ?? 1.0,
      perfectMultiplier: runMods?.perfectWindowMult ?? 1.0,
      earlyGraceMs: runMods?.earlyGraceMs ?? 0,
    });

    if (!isValidHitQuality(quality)) {
      ball.humanMissedThisFlight = true;
      if (this.runContext) {
        this.runContext.humanPerfectStreak = 0;
      }
      human.animState = 'kick';
      human.animTimer = 0.22;
      const msg = quality === 'EARLY' ? 'TROPPO PRESTO!' : 'TROPPO TARDI!';
      this.spawnCallout(msg, undefined, human.pos.x, human.pos.y, '#FF3B5C', 0.95);
      this.sound.playKick(quality);
      this.vibrate(25);
      return;
    }

    // Controllo raggio di presa (0,09 raggi arena * eventuale modificatore Run)
    const effLanding = getEffectiveLanding(ball);
    const catchTol =
      (this.network.isOnline ? GAME_CONFIG.network.hostCatchToleranceMult : 1.0) *
      (runMods?.catchRadiusMult ?? 1.0);
    if (!isWithinCatchRadius(human.pos, effLanding, catchTol)) {
      ball.humanMissedThisFlight = true;
      if (this.runContext) {
        this.runContext.humanPerfectStreak = 0;
      }
      human.animState = 'kick';
      human.animTimer = 0.22;
      this.spawnCallout('TROPPO LONTANO!', 'AVVICINATI CON WASD', human.pos.x, human.pos.y, '#FF3B5C', 0.95);
      this.sound.playKick('EARLY');
      this.vibrate(30);
      return;
    }

    // Reliquia Doppio gioco: una volta a girone un Buono vale come Perfetto!
    if (this.runContext && quality === 'GOOD' && this.runContext.doublePlayRemaining > 0) {
      this.runContext.doublePlayRemaining--;
      quality = 'PERFECT';
      this.spawnCallout('DOPPIO GIOCO!', 'BUONO -> PERFETTO', human.pos.x, human.pos.y - 0.14, '#FFD23F', 0.92);
    }

    // Colpo VALIDO verso il punto esatto del mirino!
    const seed = this.generateKickSeed();
    const launched = this.executeValidKick(
      candidateIdx,
      human,
      quality,
      this.aimPos,
      this.keyboardCurve,
      seed
    );

    if (launched) {
      this.tutorialKicksDone++;
      if (this.keyboardCurve !== 'straight') {
        const label = this.keyboardCurve === 'left' ? 'CURVA SX!' : 'CURVA DX!';
        this.spawnCallout(label, undefined, human.pos.x, human.pos.y - 0.08, '#6B2CFF', 0.82);
      }
    }
  }

  private executeValidKick(
    ballIdx: number,
    kicker: PlayerState,
    quality: TimingQuality,
    aimPos: Vec2,
    curve: CurveType,
    seed: number
  ): BallFlight | null {
    const oldBall = this.balls[ballIdx];
    if (!oldBall) return null;

    const kickPos = getEffectiveLanding(oldBall);
    const clampedAim = clampAimPoint(aimPos);

    this.consecutiveNeutrals = 0;
    this.rallyCount++;
    if (this.rallyCount > this.bestRally) this.bestRally = this.rallyCount;

    kicker.totalHits++;
    if (quality === 'PERFECT') kicker.perfectHits++;

    kicker.animState = quality === 'PERFECT' ? 'perfect_kick' : 'kick';
    kicker.animTimer = 0.24;
    kicker.squashX = quality === 'PERFECT' ? 1.24 : 1.14;
    kicker.squashY = quality === 'PERFECT' ? 0.82 : 0.9;

    // Raccolta potenziamento Modalità Caos (GDD §5)
    let nextIsFireball = false;
    if (
      this.lobby.chaosMode &&
      !this.isDemo &&
      canCollectChaosPowerup(oldBall.isGlowingChaos, quality)
    ) {
      const aliveCount = this.players.filter((p) => p.isAlive).length;
      const doubleActive = this.balls.some((b) => b.isExtraBall);
      const powerup = pickChaosPowerup({
        collector: kicker,
        aliveCount,
        doubleBallActive: doubleActive,
      });
      const info = getChaosPowerupLabel(powerup);
      this.spawnCallout(info.title, info.desc, kickPos.x, kickPos.y - 0.1, info.color, 1.0);
      this.sound.playPowerup(powerup);

      if (powerup === 'shield') {
        kicker.hasShield = true;
      } else if (powerup === 'double_ball') {
        this.doubleBallEndMs = this.simTimeMs + GAME_CONFIG.chaos.doubleBallDurationSec * 1000;
        this.spawnServeBall(false, true);
      } else if (powerup === 'fireball') {
        this.fireballKicksLeft = GAME_CONFIG.chaos.fireballKicksCount;
      }
      this.nextChaosGlowAtRally = this.rallyCount + rollNextChaosGlowThreshold();
    }

    if (this.fireballKicksLeft > 0 && !oldBall.isExtraBall) {
      nextIsFireball = true;
      this.fireballKicksLeft--;
    }

    // Calcolo accelerazione volo (regola esistente intatta + hook Run)
    const runMods = this.runContext?.config.modifiers;
    const { nextBaseDurationSec, actualFlightDurationSec } = computeNextFlightDurationSec(
      oldBall.isExtraBall ? GAME_CONFIG.ball.initialFlightSec : this.baseFlightSec,
      {
        quality,
        isSuddenDeathDuel: this.suddenDeath,
        isFireball: nextIsFireball,
        accelerationMultiplier: runMods?.ballAccelerationMult,
        minFlightSecOverride: this.runContext?.config.gironeConfig.minFlightSec,
      }
    );

    if (!oldBall.isExtraBall) {
      this.baseFlightSec = nextBaseDurationSec;
    }

    let finalFlightSec = actualFlightDurationSec;
    if (this.runContext && this.runContext.truceSlowHitsLeft > 0) {
      finalFlightSec /= Math.max(0.5, 1 - this.runContext.config.modifiers.truceSlowPct);
      this.runContext.truceSlowHitsLeft--;
    }

    // Mira libera: punto casuale nel disco di errore attorno al mirino, deterministico col seme
    const speedRatio = this.getSpeedRatio();
    const errorMult = kicker.isHuman && runMods ? runMods.aimErrorRadiusMult : 1.0;
    const to = computeFreeAimLanding(clampedAim, quality, curve, speedRatio, seed, errorMult);
    const destZone = classifyArenaPoint(to, this.sectors);
    const intendedTargetId = destZone.zone === 'PLAYER' ? destZone.playerId : null;

    // Effetti reliquie dell'umano su Perfetto / non-Perfetto
    if (this.runContext && kicker.isHuman) {
      if (quality === 'PERFECT') {
        this.runContext.humanPerfectStreak++;
        if (this.runContext.humanPerfectStreak > this.runContext.maxPerfectStreak) {
          this.runContext.maxPerfectStreak = this.runContext.humanPerfectStreak;
        }
        // Corno d'oro: ogni 3 Perfetti di fila -> Scudo (max 1)
        const comboNeed = this.runContext.config.modifiers.comboPerfectShieldEvery;
        if (
          comboNeed > 0 &&
          this.runContext.humanPerfectStreak % comboNeed === 0 &&
          !kicker.hasShield
        ) {
          kicker.hasShield = true;
          this.sound.playPowerup('shield');
          this.spawnCallout("CORNO D'ORO!", 'SCUDO ATTIVO', kicker.pos.x, kicker.pos.y - 0.14, '#2EF2FF', 0.95);
        }
        // Scarpini di brace: dopo un Perfetto, Fiamma 6s nel settore colpito
        const flameSec = this.runContext.config.modifiers.perfectSpawnFlameSec;
        if (flameSec > 0 && intendedTargetId && intendedTargetId !== kicker.id) {
          const targetSec = this.sectors.find((s) => s.playerId === intendedTargetId);
          if (targetSec) {
            const fPos = clampToSector(polarToCartesian(targetSec.centerAngle, 0.66), targetSec);
            this.activeDisturbance = {
              id: `relic_flame_${this.simTimeMs}`,
              type: 'flame',
              casterId: kicker.id,
              startMs: this.simTimeMs,
              endMs: this.simTimeMs + flameSec * 1000,
              position: fPos,
            };
          }
        }
        // Eco: prossimo colpo del bersaglio ha -10% finestre
        if (
          this.runContext.config.modifiers.perfectEchoPenaltyPct < 0 &&
          intendedTargetId &&
          intendedTargetId !== kicker.id
        ) {
          this.runContext.echoTargetPlayerId = intendedTargetId;
        }
      } else {
        this.runContext.humanPerfectStreak = 0;
      }
    }

    const shouldGlow =
      this.lobby.chaosMode &&
      !this.isDemo &&
      !oldBall.isExtraBall &&
      !nextIsFireball &&
      this.rallyCount >= this.nextChaosGlowAtRally;

    const nextFlight: BallFlight = {
      id: `ball_${this.ballSeq++}`,
      isExtraBall: oldBall.isExtraBall,
      from: kickPos,
      to,
      startMs: this.simTimeMs,
      durationMs: finalFlightSec * 1000,
      curve,
      kickerId: kicker.id,
      intendedTargetId,
      isServe: false,
      isGlowingChaos: shouldGlow,
      isFireball: nextIsFireball,
      seed,
    };

    this.applyActiveBounceToFlight(nextFlight);
    this.planBotForFlightIfNeeded(nextFlight);
    this.balls[ballIdx] = nextFlight;

    // Mini-Boss "Doppietta": dal 5° scambio in poi seconda palla sempre attiva
    if (
      this.runContext &&
      this.runContext.config.miniBossRuleId === 'double_ball_forever' &&
      this.rallyCount >= RUN_CONFIG.bossRules.doubleBallAfterRally &&
      !this.balls.some((b) => b.isExtraBall) &&
      this.players.filter((p) => p.isAlive).length >= 2
    ) {
      this.spawnServeBall(false, true);
      this.spawnCallout('DOPPIETTA!', 'DOPPIA PALLA ATTIVA', 0, -0.25, '#FFD23F', 0.95);
    }

    if (!this.isDemo) {
      this.sound.playKick(quality, curve !== 'straight');
    }

    if (quality === 'PERFECT') {
      if (!this.settings.reduceEffects && !this.isDemo) {
        this.hitstopSec = GAME_CONFIG.juice.perfectHitstopSec;
        this.shakeTrauma = Math.max(this.shakeTrauma, 0.42);
        this.impactFlashAlpha = 0.85;
        this.impactFlashPos = kickPos;
      }
      this.renderer.spawnBurst(kickPos, 24, '#39FF88', 22, 240, 260);
      this.renderer.spawnBurst(kickPos, 24, '#FFD23F', 10, 180, 180);
      if (kicker.isHuman || !this.isDemo) {
        this.spawnCallout('PERFETTO!', undefined, kickPos.x, kickPos.y, '#39FF88', 1.15);
      }
      if (kicker.isHuman) this.vibrate(20);
    } else if (quality === 'GOOD') {
      if (!this.settings.reduceEffects && !this.isDemo) {
        this.hitstopSec = GAME_CONFIG.juice.goodHitstopSec;
      }
      this.renderer.spawnBurst(kickPos, 20, '#2EF2FF', 12, 175, 220);
      if (kicker.isHuman) {
        this.spawnCallout('BUONO!', undefined, kickPos.x, kickPos.y, '#2EF2FF', 0.95);
        this.vibrate(12);
      }
    } else {
      this.renderer.spawnBurst(kickPos, 16, '#F5EEDC', 7, 130, 200);
      if (kicker.isHuman) {
        this.spawnCallout('NORMALE', undefined, kickPos.x, kickPos.y, '#FFD23F', 0.85);
      }
    }

    this.network.publishEvent({
      type: 'kick',
      payload: {
        kickerId: kicker.id,
        playerPos: { x: roundCoord(kicker.pos.x), y: roundCoord(kicker.pos.y) },
        aimPos: { x: roundCoord(clampedAim.x), y: roundCoord(clampedAim.y) },
        curve,
        seed,
        quality,
      },
    });

    this.emitHud(true);
    return nextFlight;
  }

  private handleBallTouchGround(ballIdx: number, landingPos: Vec2): void {
    const ball = this.balls[ballIdx];
    if (!ball) return;

    const flameReboundTarget = checkFlameZoneRebound(
      landingPos,
      this.activeDisturbance,
      this.simTimeMs,
      Boolean(ball.flameRebounded)
    );
    if (flameReboundTarget) {
      const rebound: BallFlight = {
        id: `ball_${this.ballSeq++}`,
        isExtraBall: ball.isExtraBall,
        from: landingPos,
        to: flameReboundTarget,
        startMs: this.simTimeMs,
        durationMs: GAME_CONFIG.devilPowers.flameReboundFlightSec * 1000,
        curve: 'straight',
        kickerId: ball.kickerId,
        intendedTargetId: null,
        isServe: false,
        isGlowingChaos: ball.isGlowingChaos,
        isFireball: ball.isFireball,
        flameRebounded: true,
      };
      this.planBotForFlightIfNeeded(rebound);
      this.balls[ballIdx] = rebound;
      this.renderer.spawnBurst(landingPos, 10, '#FF5A1F', 18, 190, 220);
      if (!this.isDemo) this.sound.playDevilPower('flame');
      this.spawnCallout('RIMBALZO FIAMMA!', undefined, landingPos.x, landingPos.y, '#FF5A1F', 0.9);
      return;
    }

    this.balls.splice(ballIdx, 1);

    const outcome = evaluateGroundLanding(
      landingPos,
      ball.kickerId,
      this.sectors,
      this.consecutiveNeutrals
    );

    if (outcome.type === 'NEUTRAL') {
      this.consecutiveNeutrals = outcome.consecutiveNeutrals;
      this.renderer.spawnBurst({ x: 0, y: 0 }, 8, '#6B2CFF', 14, 150, 180);
      if (!this.isDemo) this.sound.playNeutralBounce();
      this.spawnCallout('ZONA NEUTRA!', 'VELOCITÀ INVARIATA', 0, 0, '#B88BFF', 0.9);
      if (!ball.isExtraBall) {
        this.spawnServeBall(false);
      }
      this.emitHud(true);
      return;
    }

    if (this.isDemo) {
      this.renderer.spawnBurst(landingPos, 10, '#FF5A1F', 14, 170, 240);
      this.spawnServeBall(false);
      return;
    }

    const victim = this.players.find((p) => p.id === outcome.victimId);
    if (!victim || !victim.isAlive) {
      if (!ball.isExtraBall) this.spawnServeBall(true);
      return;
    }

    // Reliquia Moneta storta: primo fallo di tiro del girone costa 0 vite
    if (
      this.runContext &&
      victim.isHuman &&
      outcome.type === 'FOUL' &&
      this.runContext.freeFoulRemaining > 0
    ) {
      this.runContext.freeFoulRemaining--;
      this.sound.playShieldBlock();
      this.spawnCallout('MONETA STORTA!', 'FALLO PERDONATO', landingPos.x, landingPos.y, '#FFD23F', 1.0);
      if (!ball.isExtraBall) {
        this.pauseTransitionTimer = 0.7;
        this.pendingServeAfterPause = true;
      }
      this.emitHud(true);
      return;
    }

    const lifeLossAmount =
      this.runContext && victim.isHuman ? this.runContext.config.modifiers.lifeLossAmount : 1;
    const res = applyLifeLossToPlayer(victim, lifeLossAmount);
    this.lastLifeLossMs = this.simTimeMs;

    if (res.shieldAbsorbed) {
      victim.hitFlashTimer = 0.25;
      this.renderer.spawnBurst(landingPos, 24, '#2EF2FF', 22, 210, 180);
      this.sound.playShieldBlock();
      this.spawnCallout('SCUDO SALVA!', victim.name, landingPos.x, landingPos.y, '#2EF2FF', 1.05);
      if (!ball.isExtraBall) {
        this.pauseTransitionTimer = 0.7;
        this.pendingServeAfterPause = true;
      }
      this.emitHud(true);
      return;
    }

    // Effetti Run alla perdita vita dell'umano (Tregua, Cuore di riserva, reset streak Perfetti)
    if (this.runContext && victim.isHuman) {
      this.runContext.livesLostInGirone += lifeLossAmount;
      this.runContext.humanPerfectStreak = 0;
      if (this.runContext.config.modifiers.truceSlowHits > 0 && !res.eliminated) {
        this.runContext.truceSlowHitsLeft = this.runContext.config.modifiers.truceSlowHits;
      }
      if (this.runContext.spareHeartRemaining > 0 && !res.eliminated) {
        this.runContext.spareHeartRemaining--;
        this.runContext.spareHeartTriggered = true;
      }
    }

    victim.animState = 'hurt';
    victim.animTimer = 0.65;
    victim.hitFlashTimer = 0.35;
    if (!this.settings.reduceEffects) {
      this.shakeTrauma = 0.85;
    }
    this.renderer.spawnBurst(landingPos, 18, '#FF3B5C', 24, 240, 290);
    this.renderer.spawnBurst(landingPos, 18, '#FF5A1F', 14, 180, 200);
    this.sound.playLifeLoss();
    if (victim.isHuman) this.vibrate(70);

    const header =
      outcome.type === 'FOUL'
        ? `FALLO! (${outcome.reason})`
        : outcome.type === 'ANTI_BLOCK_PENALTY'
        ? 'ANTI-BLOCCO!'
        : `${victim.name} -${lifeLossAmount} ${lifeLossAmount > 1 ? 'VITE' : 'VITA'}`;
    this.spawnCallout(header, outcome.reason, landingPos.x, landingPos.y, '#FF3B5C', 1.05);

    if (res.eliminated) {
      this.eliminationCounter++;
      victim.eliminationOrder = this.eliminationCounter;
      victim.devilCooldownSec = 4;
      victim.devilNextBotActionSec = 5 + Math.random() * 4;
      victim.targetRadius = GAME_CONFIG.arena.devilOrbitRadius;
      this.sound.playElimination();
      this.spawnCallout(
        `${victim.name} ELIMINATO!`,
        'DIVENTA DIAVOLETTO',
        landingPos.x,
        landingPos.y - 0.14,
        '#FFD23F',
        1.1
      );

      // In Modalità Run, se il giocatore umano viene eliminato, la run termina subito
      if (this.runContext && victim.isHuman) {
        this.balls = [];
        this.sound.stopMusic();
        this.pendingGameOver = true;
        this.endBeatTimer = 0.9;
        this.emitHud(true);
        return;
      }

      const aliveIds = this.players.filter((p) => p.isAlive).map((p) => p.id);
      this.sectors = computeSectors(aliveIds, this.getRunSectorWeights());
      for (const s of this.sectors) {
        const pl = this.players.find((p) => p.id === s.playerId);
        if (pl) {
          pl.targetAngle = s.centerAngle;
          pl.targetRadius = GAME_CONFIG.arena.playerOrbitRadius;
        }
      }

      if (aliveIds.length <= 1) {
        const winner = this.players.find((p) => p.isAlive);
        if (winner) {
          winner.animState = 'win';
          winner.animTimer = 10;
        }
        this.balls = [];
        this.sound.stopMusic();
        this.sound.playVictory();
        this.pendingGameOver = true;
        this.endBeatTimer = 0.9;
        this.emitHud(true);
        return;
      }

      if (!ball.isExtraBall) {
        this.balls = [];
        this.pauseTransitionTimer = GAME_CONFIG.arena.sectorRecalcPauseSec;
        this.pendingServeAfterPause = true;
      }
    } else if (!ball.isExtraBall) {
      this.balls = [];
      this.pauseTransitionTimer = GAME_CONFIG.match.lifeLossPauseSec;
      this.pendingServeAfterPause = true;
    }

    this.emitHud(true);
  }

  private updateDevils(dt: number): void {
    if (!this.lobby.devilsEnabled || this.isDemo) return;

    for (const p of this.players) {
      if (p.isAlive) continue;

      p.angle = normalizeAngle(p.angle + dt * (0.38 + (p.presetId % 3) * 0.08));
      p.radius += (GAME_CONFIG.arena.devilOrbitRadius - p.radius) * Math.min(1, dt * 4);
      p.pos = polarToCartesian(p.angle, p.radius);

      if (p.devilCooldownSec > 0) {
        p.devilCooldownSec = Math.max(0, p.devilCooldownSec - dt);
      }

      // Se il giocatore Diavoletto ha prenotato un potere, lo attiva automaticamente appena il timing è valido
      if (p.queuedDevilPower) {
        const fired = this.tryActivateDevilPower(p, p.queuedDevilPower);
        if (fired) {
          p.queuedDevilPower = null;
          this.emitHud(true);
          continue;
        }
      }

      if (!p.isHuman && p.devilCooldownSec <= 0) {
        p.devilNextBotActionSec -= dt;
        if (p.devilNextBotActionSec <= 0) {
          const power = chooseBotDevilPower();
          const ok = this.tryActivateDevilPower(p, power);
          p.devilNextBotActionSec = ok
            ? GAME_CONFIG.devilPowers.cooldownSec
            : GAME_CONFIG.devilPowers.botMinThinkSec +
              Math.random() *
                (GAME_CONFIG.devilPowers.botMaxThinkSec - GAME_CONFIG.devilPowers.botMinThinkSec);
        }
      }
    }
  }

  private updateRunSpecialRules(dt: number): void {
    if (!this.runContext || this.isDemo) return;

    // Mini-Boss "Fiamme di casa": ogni 10s compare una zona Fiamma in un punto casuale
    if (this.runContext.config.miniBossRuleId === 'home_flames') {
      this.runContext.homeFlamesTimerSec -= dt;
      if (this.runContext.homeFlamesTimerSec <= 0) {
        this.runContext.homeFlamesTimerSec = RUN_CONFIG.bossRules.homeFlamesIntervalSec;
        if (!this.activeDisturbance || this.simTimeMs >= this.activeDisturbance.endMs) {
          const angle = Math.random() * Math.PI * 2;
          const r = 0.34 + Math.random() * 0.44;
          this.activeDisturbance = {
            id: `miniboss_flame_${this.simTimeMs}`,
            type: 'flame',
            casterId: 'miniboss',
            startMs: this.simTimeMs,
            endMs: this.simTimeMs + RUN_CONFIG.bossRules.homeFlamesDurationSec * 1000,
            position: polarToCartesian(angle, r),
          };
          this.sound.playDevilPower('flame');
          this.spawnCallout('FIAMME DI CASA!', 'ZONA FIAMMA 6s', 0, -0.35, '#FF5A1F', 0.95);
        }
      }
    }

    // Boss Finale "Il Diavolo": lancia un disturbo casuale ogni 20s rispettando le regole dei diavoletti
    if (this.runContext.bossPlayerId) {
      const boss = this.players.find((p) => p.id === this.runContext!.bossPlayerId && p.isAlive);
      if (boss) {
        this.runContext.bossDisturbanceTimerSec -= dt;
        if (this.runContext.bossDisturbanceTimerSec <= 0) {
          // Rispetta le stesse protezioni dei diavoletti (mai ultimo secondo, mai 3s dopo vita persa, 1 solo attivo)
          const fakeDevilCaster: PlayerState = { ...boss, isAlive: false, devilCooldownSec: 0 };
          const check = canCastDevilPower({
            caster: fakeDevilCaster,
            devilsEnabled: true,
            activeDisturbance: this.activeDisturbance,
            nowMs: this.simTimeMs,
            lastLifeLossMs: this.lastLifeLossMs,
            balls: this.balls,
            isPausedOrTransition: this.countdownTimer > 0 || this.pauseTransitionTimer > 0,
          });
          if (check.canCast) {
            const power = chooseBotDevilPower();
            const dist = createDevilDisturbance(power, boss.id, this.simTimeMs, this.balls);
            this.applyUmbrellaProtectionIfNeeded(dist);
            this.activeDisturbance = dist;
            this.runContext.bossDisturbanceTimerSec =
              this.runContext.config.gironeConfig.bossDisturbanceIntervalSec ??
              RUN_CONFIG.bossRules.devilDisturbanceIntervalSec;
            this.sound.playDevilPower(power);
            this.spawnCallout('POTERE DEL DIAVOLO!', power.toUpperCase(), 0, -0.35, '#FF3B5C', 1.05);
            this.emitHud(true);
          } else {
            // Riprova tra 1s appena le regole di sicurezza lo permettono
            this.runContext.bossDisturbanceTimerSec = 1.0;
          }
        }
      }
    }
  }

  private applyUmbrellaProtectionIfNeeded(dist: ActiveDisturbance): void {
    if (!this.runContext || !this.runContext.config.modifiers.ignoreWind || dist.type !== 'wind') {
      return;
    }
    const human = this.players.find((p) => p.isHuman && p.isAlive);
    if (!human) return;
    for (const ball of this.balls) {
      const baseZone = classifyArenaPoint(ball.to, this.sectors);
      if (baseZone.zone === 'PLAYER' && baseZone.playerId === human.id) {
        ball.windShift = undefined;
        ball.windApplied = false;
      }
    }
  }

  private tryActivateDevilPower(caster: PlayerState, type: DevilPowerType): boolean {
    const check = canCastDevilPower({
      caster,
      devilsEnabled: this.lobby.devilsEnabled,
      activeDisturbance: this.activeDisturbance,
      nowMs: this.simTimeMs,
      lastLifeLossMs: this.lastLifeLossMs,
      balls: this.balls,
      isPausedOrTransition: this.countdownTimer > 0 || this.pauseTransitionTimer > 0,
    });

    if (!check.canCast) return false;

    const dist = createDevilDisturbance(type, caster.id, this.simTimeMs, this.balls);
    this.applyUmbrellaProtectionIfNeeded(dist);
    this.activeDisturbance = dist;
    caster.devilCooldownSec = GAME_CONFIG.devilPowers.cooldownSec;

    this.sound.playDevilPower(type);

    const names: Record<DevilPowerType, { title: string; color: string }> = {
      wind: { title: 'VENTO!', color: '#2EF2FF' },
      flame: { title: 'FIAMMA!', color: '#FF5A1F' },
      fog: { title: 'NEBBIA!', color: '#B88BFF' },
      bounce: { title: 'RIMBALZO!', color: '#FFD23F' },
    };
    const n = names[type];
    this.spawnCallout(n.title, `DA ${caster.name}`, 0, -0.35, n.color, 1.0);
    this.emitHud(true);
    return true;
  }

  private updateActors(dt: number): void {
    for (const p of this.players) {
      if (p.hitFlashTimer > 0) p.hitFlashTimer = Math.max(0, p.hitFlashTimer - dt);
      if (p.emoteTimer > 0) {
        p.emoteTimer = Math.max(0, p.emoteTimer - dt);
        if (p.emoteTimer <= 0) p.emoteText = null;
      }

      p.squashX += (1 - p.squashX) * Math.min(1, dt * 14);
      p.squashY += (1 - p.squashY) * Math.min(1, dt * 14);

      if (p.animTimer > 0) {
        p.animTimer = Math.max(0, p.animTimer - dt);
        if (p.animTimer <= 0 && p.animState !== 'win') {
          p.animState = 'idle';
        }
      }

      if (!p.isAlive) continue;

      const sector = this.sectors.find((s) => s.playerId === p.id);
      if (!sector) continue;

      // Durante il ricalcolo settori (0.8s) o il conto alla rovescia iniziale: scorrimento morbido nel nuovo settore
      if (this.pauseTransitionTimer > 0) {
        const targetPos = clampToSector(
          polarToCartesian(sector.centerAngle, GAME_CONFIG.arena.playerOrbitRadius),
          sector
        );
        const alpha = Math.min(1, dt * 6.5);
        const prevX = p.pos.x;
        const prevY = p.pos.y;
        p.pos = {
          x: p.pos.x + (targetPos.x - p.pos.x) * alpha,
          y: p.pos.y + (targetPos.y - p.pos.y) * alpha,
        };
        p.vel = { x: 0, y: 0 };
        const pol = cartesianToPolar(p.pos);
        p.angle = pol.angle;
        p.radius = pol.radius;

        const movedDist = Math.hypot(p.pos.x - prevX, p.pos.y - prevY);
        if (movedDist > 0.002 && p.animTimer <= 0) {
          p.animState = 'run';
          p.walkPhase += movedDist * 8;
        } else if (p.animState === 'run' && movedDist <= 0.002) {
          p.animState = 'idle';
        }
        continue;
      }

      let movedDist = 0;

      if (p.isHuman && !this.isDemo) {
        // Movimento 100% manuale del giocatore umano (WASD / controlli mobile, nessun avvicinamento automatico)
        const manualInput = this.input.getMoveVector();
        if (manualInput.x !== 0 || manualInput.y !== 0) {
          this.tutorialMovedDone = true;
        }

        const step = stepPlayerMovement({
          pos: p.pos,
          vel: p.vel,
          manualInput,
          sector,
          dt,
          assistLevel: 'off',
          assistTarget: null,
          speedMultiplier: this.runContext?.config.modifiers.moveSpeedMult ?? 1.0,
        });
        p.pos = step.pos;
        p.vel = step.vel;
        movedDist = step.movedDist;

        // Sincronizzazione leggera posizione a 8-10 Hz solo in movimento
        const posPayload = this.posThrottler.shouldSend(p.pos, this.simTimeMs);
        if (posPayload) {
          this.network.publishEvent({
            type: 'player_pos',
            payload: { playerId: p.id, x: posPayload.x, y: posPayload.y },
          });
        }
      } else {
        // Movimento reale Bot (stessa velocità e confini dell'umano, nessuna assistenza, rispetta tempo di reazione)
        let targetPos = clampToSector(
          polarToCartesian(sector.centerAngle, GAME_CONFIG.arena.playerOrbitRadius),
          sector
        );
        let urgency = 0.55; // Ritorno rilassato al centro quando non difende

        let earliestArrival = Infinity;
        for (const b of this.balls) {
          if (
            b.botDecision &&
            b.botDecision.targetPlayerId === p.id &&
            !b.botDecision.executed &&
            this.simTimeMs >= b.botDecision.reactAtMs
          ) {
            const arr = b.startMs + b.durationMs;
            if (arr < earliestArrival) {
              earliestArrival = arr;
              targetPos = clampToSector(b.botDecision.perceivedLanding, sector);
              urgency = 1.0;
            }
          }
        }

        const dx = targetPos.x - p.pos.x;
        const dy = targetPos.y - p.pos.y;
        const dist = Math.hypot(dx, dy);
        let botInput: Vec2 = { x: 0, y: 0 };
        if (dist > 0.015) {
          const factor = Math.min(1, dist / 0.045) * urgency;
          botInput = { x: (dx / dist) * factor, y: (dy / dist) * factor };
        }

        const step = stepPlayerMovement({
          pos: p.pos,
          vel: p.vel,
          manualInput: botInput,
          sector,
          dt,
          assistLevel: 'off',
          assistTarget: null,
        });
        p.pos = step.pos;
        p.vel = step.vel;
        movedDist = step.movedDist;
      }

      const pol = cartesianToPolar(p.pos);
      p.angle = pol.angle;
      p.radius = pol.radius;

      if (movedDist > 0.002 && p.animTimer <= 0) {
        p.animState = 'run';
        p.walkPhase += movedDist * 8;
      } else if (p.animState === 'run' && movedDist <= 0.002) {
        p.animState = 'idle';
      }
    }
  }

  private updateCallouts(dt: number): void {
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      this.callouts[i].age += dt;
      if (this.callouts[i].age >= this.callouts[i].duration) {
        this.callouts.splice(i, 1);
      }
    }
  }

  private spawnCallout(
    text: string,
    subtext: string | undefined,
    x: number,
    y: number,
    color: string,
    scale: number = 1.0
  ): void {
    this.lastCalloutText = text;
    this.callouts.push({
      id: this.calloutSeq++,
      text,
      subtext,
      x,
      y,
      z: 62,
      color,
      age: 0,
      duration: 1.05,
      scale,
    });
    if (this.callouts.length > 6) {
      this.callouts.shift();
    }
  }

  private finalizeMatchSummary(): void {
    this.screen = 'gameover';
    this.input.setEnabled(false);

    const sorted = [...this.players].sort((a, b) => {
      if (a.isAlive !== b.isAlive) return a.isAlive ? -1 : 1;
      return (b.eliminationOrder ?? 0) - (a.eliminationOrder ?? 0);
    });

    const winner = sorted[0];
    const human = this.players.find((p) => p.isHuman);
    const durationSec = Math.max(1, Math.round((this.simTimeMs - this.matchStartMs) / 1000));

    // In Modalità Run, consegna il report al gestore Run invece del modale standard
    if (this.runContext && !this.runContext.finishedDispatched) {
      this.runContext.finishedDispatched = true;
      const ctx = this.runContext;
      const report: GironeMatchReport = {
        won: Boolean(human && human.isAlive && winner.isHuman),
        livesLeft: human ? human.lives : 0,
        livesLostInGirone: ctx.livesLostInGirone,
        perfectHits: human?.perfectHits ?? 0,
        maxPerfectStreak: ctx.maxPerfectStreak,
        totalHits: human?.totalHits ?? 0,
        durationSec,
        spareHeartTriggered: ctx.spareHeartTriggered,
      };
      this.matchSummary = null;
      this.syncBodyState();
      this.emitHud(true);
      ctx.onFinished(report);
      return;
    }

    this.matchSummary = {
      winnerId: winner.id,
      winnerName: winner.name,
      winnerPresetId: winner.presetId,
      humanWon: Boolean(winner.isHuman),
      durationSec,
      maxRally: this.bestRally,
      humanPerfectHits: human?.perfectHits ?? 0,
      humanTotalHits: human?.totalHits ?? 0,
      standings: sorted.map((p, idx) => ({
        rank: idx + 1,
        id: p.id,
        name: p.name,
        presetId: p.presetId,
        isHuman: p.isHuman,
        livesLeft: p.lives,
        perfectHits: p.perfectHits,
      })),
    };

    this.syncBodyState();
    this.emitHud(true);
  }

  private vibrate(ms: number): void {
    if (this.settings.reduceEffects) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(ms);
      } catch {
        // Ignora su browser senza permessi vibrazione
      }
    }
  }

  private getCurrentAimZone(): AimZoneKind {
    const human = this.getLocalPlayer();
    if (!human) return 'ENEMY_SECTOR';
    return classifyAimZone(this.aimPos, human.id, this.sectors);
  }

  private renderFrame(): void {
    const cssW = this.canvas.clientWidth || window.innerWidth;
    const cssH = this.canvas.clientHeight || window.innerHeight;
    const scaleFactor = cssW > 1280 ? 1280 / cssW : 1;
    const targetW = Math.max(320, Math.floor(cssW * scaleFactor));
    const targetH = Math.max(240, Math.floor(cssH * scaleFactor));

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const shakeMag = this.shakeTrauma * this.shakeTrauma * GAME_CONFIG.juice.lifeLossShake;
    const shakeX = shakeMag > 0.2 ? (Math.random() * 2 - 1) * shakeMag : 0;
    const shakeY = shakeMag > 0.2 ? (Math.random() * 2 - 1) * shakeMag : 0;

    const countdownActive = this.onlineMode
      ? this.onlineCountdownActive
      : this.countdownTimer > 0 && !this.isDemo;
    const cdVal = this.onlineMode
      ? this.onlineCountdownVal
      : Math.max(0, Math.ceil(this.countdownTimer - 0.55));
    const cdProg = this.onlineMode
      ? this.onlineCountdownProg
      : countdownActive
      ? 1 - (((this.countdownTimer - 0.55) % 1) + 1) % 1
      : 0;

    this.renderer.render(this.ctx, targetW, targetH, {
      nowMs: this.simTimeMs,
      timeSec: this.elapsedSec,
      players: this.players,
      sectors: this.sectors,
      balls: this.balls,
      activeDisturbance: this.activeDisturbance,
      callouts: this.callouts,
      settings: this.settings,
      shakeX,
      shakeY,
      impactFlashAlpha: this.impactFlashAlpha,
      impactFlashPos: this.impactFlashPos,
      countdownActive,
      countdownValue: cdVal,
      countdownProgress: cdProg,
      aimPos: this.aimPos,
      aimZone: this.getCurrentAimZone(),
      keyboardCurve: this.keyboardCurve,
      humanId: this.getLocalPlayer()?.id ?? null,
      isDemo: this.isDemo,
      duelSuddenDeath: this.suddenDeath,
      speedRatio: this.getSpeedRatio(),
      isVictoryCelebration: this.screen === 'gameover',
      runVisuals: this.runContext
        ? {
            ignoreCurveDelay: this.runContext.config.modifiers.ignoreCurveDelay,
            ignoreFog: this.runContext.config.modifiers.ignoreFog,
            denseFogLastMs:
              this.runContext.config.miniBossRuleId === 'dense_fog'
                ? RUN_CONFIG.bossRules.denseFogLastMs
                : 0,
            catchRadiusMult: this.runContext.config.modifiers.catchRadiusMult,
            aimErrorRadiusMult: this.runContext.config.modifiers.aimErrorRadiusMult,
          }
        : null,
    });
  }

  private emitHud(force: boolean): void {
    if (!force && this.simTimeMs - this.lastHudEmitMs < 200) return;

    const human = this.getLocalPlayer();
    const activeDist =
      this.activeDisturbance && this.simTimeMs < this.activeDisturbance.endMs
        ? {
            type: this.activeDisturbance.type,
            remainingSec: Math.max(0, (this.activeDisturbance.endMs - this.simTimeMs) / 1000),
            casterName:
              this.players.find((p) => p.id === this.activeDisturbance!.casterId)?.name ??
              'DIAVOLETTO',
          }
        : null;

    let devilCanCast = false;
    let devilLockReason: string | null = null;
    if (human && !human.isAlive && !this.isDemo) {
      const check = canCastDevilPower({
        caster: human,
        devilsEnabled: this.lobby.devilsEnabled,
        activeDisturbance: this.activeDisturbance,
        nowMs: this.simTimeMs,
        lastLifeLossMs: this.lastLifeLossMs,
        balls: this.balls,
        isPausedOrTransition:
          (this.onlineMode ? this.onlineCountdownActive : this.countdownTimer > 0) ||
          this.pauseTransitionTimer > 0,
      });
      devilCanCast = check.canCast;
      devilLockReason = check.reason;
    }

    const aimZone = this.getCurrentAimZone();
    const aimedZone = classifyArenaPoint(this.aimPos, this.sectors);
    const aimTarget =
      aimedZone.zone === 'PLAYER' && aimedZone.playerId !== human?.id
        ? this.players.find((p) => p.id === aimedZone.playerId)
        : null;

    const cdVal = this.onlineMode
      ? this.onlineCountdownVal
      : Math.max(0, Math.ceil(this.countdownTimer - 0.55));
    const cdActive = this.onlineMode
      ? this.onlineCountdownActive
      : this.countdownTimer > 0 && !this.isDemo;
    const aliveCount = this.players.filter((p) => p.isAlive).length;
    const doubleRem = Math.max(0, Math.ceil((this.doubleBallEndMs - this.simTimeMs) / 1000));
    const tutSec = Math.ceil(this.tutorialTimeLeftSec);
    const distKey = activeDist ? `${activeDist.type}:${activeDist.remainingSec.toFixed(1)}` : 'none';

    const queuedDevilPower = human && !human.isAlive ? human.queuedDevilPower ?? null : null;

    const runBossLives =
      this.runContext?.bossPlayerId
        ? this.players.find((p) => p.id === this.runContext!.bossPlayerId)?.lives ?? 0
        : 0;
    const runKey = this.runContext
      ? `${this.runContext.config.gironeConfig.girone}:${runBossLives}:${this.runContext.truceSlowHitsLeft}:${this.runContext.humanPerfectStreak}`
      : 'no';

    const hudKey = [
      this.screen,
      this.isDemo ? 1 : 0,
      cdActive ? cdVal : -1,
      this.rallyCount,
      this.baseFlightSec.toFixed(1),
      this.duelActive ? Math.floor(this.duelElapsedSec) : 0,
      this.suddenDeath ? 1 : 0,
      this.fireballKicksLeft,
      doubleRem,
      distKey,
      devilCanCast ? 1 : 0,
      devilLockReason ?? '',
      queuedDevilPower ?? '',
      this.lobby.devilsEnabled ? 1 : 0,
      human
        ? `${human.isAlive ? 1 : 0}:${human.lives}:${human.hasShield ? 1 : 0}:${Math.ceil(human.devilCooldownSec)}`
        : 'none',
      aliveCount,
      aimTarget?.name ?? '',
      aimZone,
      this.keyboardCurve,
      this.tutorialActive ? `${this.tutorialStep}:${tutSec}` : '0',
      this.matchSummary ? 1 : 0,
      runKey,
    ].join('|');

    if (!force && hudKey === this.lastHudKey) return;
    this.lastHudKey = hudKey;
    this.lastHudEmitMs = this.simTimeMs;

    this.onHudUpdate({
      screen: this.screen,
      isDemo: this.isDemo,
      countdownValue: cdVal,
      countdownActive: cdActive,
      rallyCount: this.rallyCount,
      bestRally: this.bestRally,
      speedRatio: this.getSpeedRatio(),
      flightDurationSec: this.baseFlightSec,
      duelActive: this.duelActive,
      duelElapsedSec: this.duelElapsedSec,
      suddenDeath: this.suddenDeath,
      chaosMode: this.lobby.chaosMode,
      fireballKicksLeft: this.fireballKicksLeft,
      doubleBallRemainingSec: Math.max(0, (this.doubleBallEndMs - this.simTimeMs) / 1000),
      activeDisturbance: activeDist,
      devilLockReason,
      devilCanCast,
      devilsEnabled: this.lobby.devilsEnabled,
      queuedDevilPower,
      humanPlayer: human
        ? {
            id: human.id,
            name: human.name,
            presetId: human.presetId,
            isAlive: human.isAlive,
            lives: human.lives,
            maxLives: human.maxLives,
            hasShield: human.hasShield,
            devilCooldownSec: human.devilCooldownSec,
            perfectHits: human.perfectHits,
            totalHits: human.totalHits,
          }
        : null,
      aliveCount,
      totalPlayers: this.players.length,
      keyboardAimTargetName: aimTarget?.name ?? null,
      keyboardCurve: this.keyboardCurve,
      aimZone,
      tutorialStep: this.tutorialActive ? this.tutorialStep : 0,
      tutorialTimeLeftSec: this.tutorialTimeLeftSec,
      lastCallout: this.lastCalloutText,
      matchSummary: this.matchSummary,
      runHudInfo: this.runContext
        ? (() => {
            const boss = this.runContext.bossPlayerId
              ? this.players.find((p) => p.id === this.runContext!.bossPlayerId)
              : null;
            const ruleTag = this.runContext.config.miniBossRuleId
              ? MINI_BOSS_RULE_BY_ID[this.runContext.config.miniBossRuleId].shortTag
              : null;
            return {
              girone: this.runContext.config.gironeConfig.girone,
              totalGironi: RUN_CONFIG.totalGironi,
              gironeTitle: this.runContext.config.gironeConfig.title,
              ruleTag,
              anime: this.runContext.config.anime,
              relicIcons: this.runContext.config.relicIds
                .map((id) => UPGRADE_BY_ID[id])
                .filter(Boolean)
                .map((u) => ({ id: u.id, icon: u.icon, name: u.name })),
              bossName: boss && boss.isAlive ? boss.name : null,
              bossLives: boss ? boss.lives : 0,
              bossMaxLives: boss ? boss.maxLives : 0,
              truceHitsLeft: this.runContext.truceSlowHitsLeft,
              perfectStreak: this.runContext.humanPerfectStreak,
            };
          })()
        : null,
    });
  }
}
