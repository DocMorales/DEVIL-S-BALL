import { CHARACTER_PRESETS, GAME_CONFIG, type BotDifficulty } from '../config/gameConfig.ts';
import {
  applyBounceObstacleIfIntersects,
  evaluateBallPosition,
  getEffectiveLanding,
} from '../game/ballPath.ts';
import { chooseBotDevilPower, planBotResponse } from '../game/botAI.ts';
import {
  canCollectChaosPowerup,
  getChaosPowerupLabel,
  pickChaosPowerup,
  rollNextChaosGlowThreshold,
} from '../game/chaosPowerups.ts';
import {
  canCastDevilPower,
  checkFlameZoneRebound,
  createDevilDisturbance,
  resolveDevilPowerBooking,
} from '../game/devilPowers.ts';
import {
  applyLifeLossToPlayer,
  cartesianToPolar,
  clampAimPoint,
  clampToSector,
  classifyArenaPoint,
  computeFreeAimLanding,
  computeLandingPoint,
  computeNextFlightDurationSec,
  computeSectors,
  evaluateGroundLanding,
  isValidHitQuality,
  isWithinCatchRadius,
  judgeTiming,
  normalizeAngle,
  polarToCartesian,
  resolveTargetPlayer,
  stepPlayerMovement,
} from '../game/gameLogic.ts';
import { roundCoord, validateHostKick } from '../game/networkSync.ts';
import type {
  ActiveDisturbance,
  BallFlight,
  CurveType,
  DevilPowerType,
  MatchSummary,
  PlayerState,
  Sector,
  TimingQuality,
  Vec2,
} from '../game/types.ts';

export interface OnlineMatchConfig {
  playerCount: number;
  lives: number;
  botDifficulty: BotDifficulty;
  chaosMode: boolean;
  devilsEnabled: boolean;
}

export interface OnlineSeatInput {
  seatId: string;
  clientId: string | null; // null = Bot
  name: string;
  presetId: number;
}

export interface OnlineMatchSnapshot {
  serverTimeMs: number;
  simTimeMs: number;
  status: 'playing' | 'gameover';
  countdownActive: boolean;
  countdownValue: number;
  countdownProgress: number;
  players: PlayerState[];
  sectors: Sector[];
  balls: BallFlight[];
  activeDisturbance: ActiveDisturbance | null;
  rallyCount: number;
  bestRally: number;
  baseFlightSec: number;
  duelActive: boolean;
  duelElapsedSec: number;
  suddenDeath: boolean;
  chaosMode: boolean;
  devilsEnabled: boolean;
  fireballKicksLeft: number;
  doubleBallEndMs: number;
  lastLifeLossMs: number;
  pauseTransitionTimer: number;
  matchSummary: MatchSummary | null;
}

export interface OnlineMatchCallbacks {
  onBroadcastState: (snapshot: OnlineMatchSnapshot) => void;
  onBroadcastPos: (playerId: string, x: number, y: number, serverTimeMs: number) => void;
  onBroadcastCallout: (payload: {
    text: string;
    subtext?: string;
    x: number;
    y: number;
    color: string;
    scale?: number;
  }) => void;
  onBroadcastSfx: (payload: {
    kind:
      | 'kick'
      | 'life_loss'
      | 'elimination'
      | 'shield'
      | 'neutral'
      | 'devil'
      | 'powerup'
      | 'countdown'
      | 'victory';
    quality?: TimingQuality;
    curved?: boolean;
    devilType?: DevilPowerType;
    powerup?: 'shield' | 'double_ball' | 'fireball';
    countdownVal?: number;
    burstPos?: Vec2;
    burstColor?: string;
  }) => void;
  onKickRejected: (clientId: string, reason: string) => void;
  onMatchFinished: (summary: MatchSummary) => void;
}

/**
 * Simulazione autorevole lato server per una partita multiplayer online (2–8 giocatori).
 * Riusa al 100% le stesse regole pure del gioco offline + validazione online (+80ms, +10% presa, x1.3 velocità).
 */
export class OnlineMatchSession {
  private config: OnlineMatchConfig;
  private callbacks: OnlineMatchCallbacks;
  private seatToClient = new Map<string, string>(); // seatId -> clientId
  private clientToSeat = new Map<string, string>(); // clientId -> seatId
  private lastValidatedPos = new Map<string, { pos: Vec2; timeMs: number }>();

  public status: 'playing' | 'gameover' = 'playing';
  private simTimeMs = 0;
  private matchStartMs = 0;
  private players: PlayerState[] = [];
  private sectors: Sector[] = [];
  private balls: BallFlight[] = [];
  private activeDisturbance: ActiveDisturbance | null = null;
  private ballSeq = 1;

  private baseFlightSec: number = GAME_CONFIG.ball.initialFlightSec;
  private rallyCount = 0;
  private bestRally = 0;
  private consecutiveNeutrals = 0;
  private eliminationCounter = 0;
  private lastLifeLossMs = -99999;

  private countdownTimer = 0;
  private lastCountdownInt = -1;
  private pauseTransitionTimer = 0;
  private pendingServeAfterPause = false;

  private duelActive = false;
  private duelElapsedSec = 0;
  private suddenDeath = false;

  private nextChaosGlowAtRally = 5;
  private fireballKicksLeft = 0;
  private doubleBallEndMs = 0;

  private matchSummary: MatchSummary | null = null;
  private endBeatTimer = 0;
  private pendingGameOver = false;
  private stateDirty = true;
  private lastStateBroadcastMs = 0;

  constructor(
    seats: OnlineSeatInput[],
    config: OnlineMatchConfig,
    callbacks: OnlineMatchCallbacks
  ) {
    this.config = { ...config };
    this.callbacks = callbacks;

    this.players = seats.map((seat) => {
      const preset = CHARACTER_PRESETS[seat.presetId % CHARACTER_PRESETS.length];
      if (seat.clientId) {
        this.seatToClient.set(seat.seatId, seat.clientId);
        this.clientToSeat.set(seat.clientId, seat.seatId);
      }
      return {
        id: seat.seatId,
        name: seat.name || preset.name,
        presetId: seat.presetId % CHARACTER_PRESETS.length,
        isHuman: seat.clientId !== null,
        isAlive: true,
        lives: config.lives,
        maxLives: config.lives,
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
        this.lastValidatedPos.set(p.id, { pos: { ...startPos }, timeMs: 0 });
      }
    }

    this.duelActive = this.players.length === 2;
    this.nextChaosGlowAtRally = rollNextChaosGlowThreshold();
    this.countdownTimer = GAME_CONFIG.match.countdownSec + 0.55;
    this.lastCountdownInt = 4;
    this.matchStartMs = 0;
  }

  public getSnapshot(serverTimeMs: number = Date.now()): OnlineMatchSnapshot {
    const countdownActive = this.countdownTimer > 0 && this.status === 'playing';
    const cdVal = Math.max(0, Math.ceil(this.countdownTimer - 0.55));
    const cdProg = countdownActive ? 1 - (((this.countdownTimer - 0.55) % 1) + 1) % 1 : 0;

    return {
      serverTimeMs,
      simTimeMs: this.simTimeMs,
      status: this.status,
      countdownActive,
      countdownValue: cdVal,
      countdownProgress: cdProg,
      players: this.players.map((p) => ({ ...p, pos: { ...p.pos }, vel: { ...p.vel } })),
      sectors: this.sectors.map((s) => ({ ...s })),
      balls: this.balls.map((b) => ({
        ...b,
        from: { ...b.from },
        to: { ...b.to },
        bounceWaypoint: b.bounceWaypoint ? { ...b.bounceWaypoint } : undefined,
        windShift: b.windShift ? { ...b.windShift } : undefined,
        botDecision: undefined, // Mai inviare i piani interni dei bot ai client
      })),
      activeDisturbance: this.activeDisturbance ? { ...this.activeDisturbance } : null,
      rallyCount: this.rallyCount,
      bestRally: this.bestRally,
      baseFlightSec: this.baseFlightSec,
      duelActive: this.duelActive,
      duelElapsedSec: this.duelElapsedSec,
      suddenDeath: this.suddenDeath,
      chaosMode: this.config.chaosMode,
      devilsEnabled: this.config.devilsEnabled,
      fireballKicksLeft: this.fireballKicksLeft,
      doubleBallEndMs: this.doubleBallEndMs,
      lastLifeLossMs: this.lastLifeLossMs,
      pauseTransitionTimer: this.pauseTransitionTimer,
      matchSummary: this.matchSummary,
    };
  }

  /**
   * Se un giocatore umano si disconnette durante la partita, il Bot ne prende il posto senza interrompere gli altri.
   */
  public convertClientToBot(clientId: string): void {
    const seatId = this.clientToSeat.get(clientId);
    if (!seatId) return;
    this.clientToSeat.delete(clientId);
    this.seatToClient.delete(seatId);
    const p = this.players.find((pl) => pl.id === seatId);
    if (p) {
      p.isHuman = false;
      this.stateDirty = true;
      for (const b of this.balls) {
        this.planBotForFlightIfNeeded(b);
      }
    }
  }

  public handleClientPosition(clientId: string, rawPos: Vec2, serverTimeMs: number): void {
    if (this.status !== 'playing' || this.pauseTransitionTimer > 0) return;
    const seatId = this.clientToSeat.get(clientId);
    if (!seatId) return;
    const player = this.players.find((p) => p.id === seatId && p.isAlive);
    if (!player) return;
    const sector = this.sectors.find((s) => s.playerId === seatId);
    if (!sector) return;

    const clamped = clampToSector(rawPos, sector);
    const prev = this.lastValidatedPos.get(seatId);
    if (prev) {
      const dtSec = Math.max(0.05, (this.simTimeMs - prev.timeMs) / 1000);
      const maxDist =
        GAME_CONFIG.movement.baseSpeed *
          GAME_CONFIG.movement.maxSpeedMultiplier *
          GAME_CONFIG.network.hostSpeedToleranceMult *
          dtSec +
        0.16;
      const dist = Math.hypot(clamped.x - prev.pos.x, clamped.y - prev.pos.y);
      if (dist > maxDist) {
        // Limita lo spostamento al massimo fisicamente consentito
        const ratio = maxDist / dist;
        clamped.x = prev.pos.x + (clamped.x - prev.pos.x) * ratio;
        clamped.y = prev.pos.y + (clamped.y - prev.pos.y) * ratio;
      }
    }

    const finalPos = clampToSector(clamped, sector);
    const moved = Math.hypot(finalPos.x - player.pos.x, finalPos.y - player.pos.y);
    player.pos = finalPos;
    const pol = cartesianToPolar(finalPos);
    player.angle = pol.angle;
    player.radius = pol.radius;
    if (moved > 0.002 && player.animTimer <= 0) {
      player.animState = 'run';
      player.walkPhase += moved * 8;
    }

    this.lastValidatedPos.set(seatId, { pos: { ...finalPos }, timeMs: this.simTimeMs });
    this.callbacks.onBroadcastPos(seatId, roundCoord(finalPos.x), roundCoord(finalPos.y), serverTimeMs);
  }

  public handleClientKickIntent(
    clientId: string,
    payload: { playerPos: Vec2; aimPos: Vec2; curve: CurveType }
  ): boolean {
    if (
      this.status !== 'playing' ||
      this.countdownTimer > 0 ||
      this.pauseTransitionTimer > 0
    ) {
      return false;
    }

    const seatId = this.clientToSeat.get(clientId);
    if (!seatId) return false;
    const player = this.players.find((p) => p.id === seatId && p.isAlive);
    if (!player) return false;
    const sector = this.sectors.find((s) => s.playerId === seatId);
    if (!sector) return false;

    // Trova la palla più vicina all'atterraggio nel settore del giocatore
    let candidateIdx = -1;
    let bestAbsDelta = Infinity;
    let bestDelta = 0;

    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (b.humanMissedThisFlight) continue;
      const effLanding = getEffectiveLanding(b);
      const zone = classifyArenaPoint(effLanding, this.sectors);
      if (zone.zone !== 'PLAYER' || zone.playerId !== seatId) continue;

      const delta = this.simTimeMs - (b.startMs + b.durationMs);
      if (Math.abs(delta) < bestAbsDelta) {
        bestAbsDelta = Math.abs(delta);
        bestDelta = delta;
        candidateIdx = i;
      }
    }

    if (candidateIdx === -1) return false;
    const ball = this.balls[candidateIdx];

    // Ignora finestra di preparazione (> 700ms prima)
    if (bestDelta < -GAME_CONFIG.controls.prepWindowMs) return false;

    const effLanding = getEffectiveLanding(ball);
    const seed = this.generateKickSeed();
    const lastVal = this.lastValidatedPos.get(seatId) ?? { pos: player.pos, timeMs: this.simTimeMs - 100 };

    const validation = validateHostKick({
      payload: {
        kickerId: seatId,
        playerPos: payload.playerPos,
        aimPos: payload.aimPos,
        curve: payload.curve,
        seed,
      },
      kickServerTimeMs: this.simTimeMs,
      ballLandingTimeMs: ball.startMs + ball.durationMs,
      ballLandingPos: effLanding,
      kickerSector: sector,
      lastValidatedPos: lastVal.pos,
      lastValidatedTimeMs: lastVal.timeMs,
      isFireball: ball.isFireball,
      speedRatio: this.getSpeedRatio(),
      isOnline: true,
    });

    if (!validation.accepted) {
      ball.humanMissedThisFlight = true;
      player.animState = 'kick';
      player.animTimer = 0.22;

      const msg =
        validation.reason === 'TOO_FAR'
          ? 'TROPPO LONTANO!'
          : validation.reason === 'SPEED_VIOLATION'
          ? 'POSIZIONE NON VALIDA'
          : validation.quality === 'EARLY'
          ? 'TROPPO PRESTO!'
          : 'TROPPO TARDI!';

      this.callbacks.onKickRejected(clientId, msg);
      this.callbacks.onBroadcastCallout({
        text: msg,
        x: player.pos.x,
        y: player.pos.y,
        color: '#FF3B5C',
        scale: 0.95,
      });
      this.callbacks.onBroadcastSfx({ kind: 'kick', quality: validation.quality });
      this.stateDirty = true;
      return false;
    }

    // Aggiorna posizione validata
    player.pos = validation.validatedPlayerPos;
    const pol = cartesianToPolar(player.pos);
    player.angle = pol.angle;
    player.radius = pol.radius;
    this.lastValidatedPos.set(seatId, { pos: { ...player.pos }, timeMs: this.simTimeMs });

    this.executeValidKick(candidateIdx, player, validation.quality, payload.aimPos, payload.curve, seed);
    return true;
  }

  public handleClientDevilPower(clientId: string, power: DevilPowerType): boolean {
    if (this.status !== 'playing' || !this.config.devilsEnabled) return false;
    const seatId = this.clientToSeat.get(clientId);
    if (!seatId) return false;
    const caster = this.players.find((p) => p.id === seatId);
    if (!caster || caster.isAlive) return false;

    const check = canCastDevilPower({
      caster,
      devilsEnabled: this.config.devilsEnabled,
      activeDisturbance: this.activeDisturbance,
      nowMs: this.simTimeMs,
      lastLifeLossMs: this.lastLifeLossMs,
      balls: this.balls,
      isPausedOrTransition: this.countdownTimer > 0 || this.pauseTransitionTimer > 0,
    });

    const booking = resolveDevilPowerBooking({
      currentQueued: caster.queuedDevilPower ?? null,
      requestedPower: power,
      canCastNow: check.canCast,
      canBook: !caster.isAlive && this.config.devilsEnabled,
    });

    if (booking.action === 'cast_now') {
      caster.queuedDevilPower = null;
      return this.tryActivateDevilPower(caster, power);
    }

    if (booking.action === 'booked' || booking.action === 'cancelled') {
      caster.queuedDevilPower = booking.nextQueued;
      this.stateDirty = true;
      return true;
    }

    return false;
  }

  public handleClientEmote(clientId: string, label: string): void {
    const seatId = this.clientToSeat.get(clientId);
    if (!seatId) return;
    const p = this.players.find((pl) => pl.id === seatId);
    if (!p) return;
    p.emoteText = label.slice(0, 12);
    p.emoteTimer = 2.0;
    this.stateDirty = true;
  }

  public step(dt: number, serverTimeMs: number = Date.now()): void {
    if (this.status === 'gameover') return;
    this.simTimeMs += dt * 1000;

    if (this.pendingGameOver) {
      this.endBeatTimer -= dt;
      this.updateActors(dt);
      if (this.endBeatTimer <= 0) {
        this.pendingGameOver = false;
        this.finalizeMatchSummary();
        this.callbacks.onBroadcastState(this.getSnapshot(serverTimeMs));
      }
      return;
    }

    if (this.countdownTimer > 0) {
      this.countdownTimer = Math.max(0, this.countdownTimer - dt);
      const val = Math.max(0, Math.ceil(this.countdownTimer - 0.55));
      if (val !== this.lastCountdownInt && val <= 3) {
        this.lastCountdownInt = val;
        this.callbacks.onBroadcastSfx({ kind: 'countdown', countdownVal: val });
        this.stateDirty = true;
      }
      if (this.countdownTimer <= 0) {
        this.spawnServeBall(true);
        this.stateDirty = true;
      }
      this.updateActors(dt);
      this.maybeBroadcastState(serverTimeMs);
      return;
    }

    // Duello finale
    const alive = this.players.filter((p) => p.isAlive);
    if (alive.length === 2) {
      if (!this.duelActive) {
        this.duelActive = true;
        this.duelElapsedSec = 0;
        this.callbacks.onBroadcastCallout({
          text: 'DUELLO FINALE!',
          subtext: '2 GIOCATORI RIMASTI',
          x: 0,
          y: -0.1,
          color: '#FFD23F',
          scale: 1.1,
        });
        this.stateDirty = true;
      }
      this.duelElapsedSec += dt;
      if (!this.suddenDeath && this.duelElapsedSec >= GAME_CONFIG.match.duelSuddenDeathSec) {
        this.suddenDeath = true;
        this.callbacks.onBroadcastCallout({
          text: 'MORTE IMPROVVISA!',
          subtext: 'ACCELERAZIONE x2',
          x: 0,
          y: -0.1,
          color: '#FF3B5C',
          scale: 1.15,
        });
        this.stateDirty = true;
      }
    }

    if (this.pauseTransitionTimer > 0) {
      this.pauseTransitionTimer = Math.max(0, this.pauseTransitionTimer - dt);
      this.updateActors(dt);
      if (this.pauseTransitionTimer <= 0 && this.pendingServeAfterPause) {
        this.pendingServeAfterPause = false;
        this.spawnServeBall(true);
        this.stateDirty = true;
      }
      this.maybeBroadcastState(serverTimeMs);
      return;
    }

    if (this.activeDisturbance && this.simTimeMs >= this.activeDisturbance.endMs) {
      this.activeDisturbance = null;
      this.stateDirty = true;
    }

    if (this.doubleBallEndMs > 0 && this.simTimeMs >= this.doubleBallEndMs) {
      this.doubleBallEndMs = 0;
      this.stateDirty = true;
    }

    this.updateDevils(dt);
    this.updateBalls();
    this.updateActors(dt, serverTimeMs);
    this.maybeBroadcastState(serverTimeMs);
  }

  private maybeBroadcastState(serverTimeMs: number): void {
    if (this.stateDirty || serverTimeMs - this.lastStateBroadcastMs >= 250) {
      this.stateDirty = false;
      this.lastStateBroadcastMs = serverTimeMs;
      this.callbacks.onBroadcastState(this.getSnapshot(serverTimeMs));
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
      this.baseFlightSec = GAME_CONFIG.ball.initialFlightSec;
      this.consecutiveNeutrals = 0;
      this.rallyCount = 0;
      this.fireballKicksLeft = 0;
    }

    const targetPlayer = alive[Math.floor(Math.random() * alive.length)];
    const targetSector = this.sectors.find((s) => s.playerId === targetPlayer.id);
    if (!targetSector) return;

    const to = clampToSector(computeLandingPoint(targetSector, 'PERFECT', 'straight'), targetSector);
    const durationSec = isExtraBall
      ? GAME_CONFIG.ball.initialFlightSec
      : resetSpeed
      ? GAME_CONFIG.ball.serveFlightSec
      : this.baseFlightSec;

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
    this.stateDirty = true;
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
    flight.botDecision = planBotResponse({
      bot: defender,
      flight,
      difficulty: this.config.botDifficulty,
      players: this.players,
      sectors: this.sectors,
      isFogActive: isFog,
    });
  }

  private updateBalls(): void {
    const isFog =
      this.activeDisturbance?.type === 'fog' && this.simTimeMs <= this.activeDisturbance.endMs;

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const ball = this.balls[i];
      const ev = evaluateBallPosition(ball, this.simTimeMs, isFog);

      if (ball.bounceWaypoint && !ball.bounceTriggered && ev.progress >= 0.5) {
        ball.bounceTriggered = true;
        this.callbacks.onBroadcastSfx({
          kind: 'devil',
          devilType: 'bounce',
          burstPos: ball.bounceWaypoint,
          burstColor: '#2EF2FF',
        });
        this.stateDirty = true;
      }

      if (ball.windApplied && ball.botDecision && !ball.botDecision.executed) {
        const effLanding = getEffectiveLanding(ball);
        const zone = classifyArenaPoint(effLanding, this.sectors);
        if (zone.zone !== 'PLAYER' || zone.playerId !== ball.botDecision.targetPlayerId) {
          this.planBotForFlightIfNeeded(ball);
        } else {
          ball.botDecision.perceivedLanding = effLanding;
        }
      }

      // Bot kick
      if (
        ball.botDecision &&
        !ball.botDecision.executed &&
        this.simTimeMs >= ball.botDecision.scheduledKickMs
      ) {
        ball.botDecision.executed = true;
        const bot = this.players.find(
          (p) => p.id === ball.botDecision!.targetPlayerId && p.isAlive && !p.isHuman
        );
        if (bot) {
          const effLanding = getEffectiveLanding(ball);
          const deltaMs = this.simTimeMs - (ball.startMs + ball.durationMs);
          const quality = judgeTiming(deltaMs, { isOnline: false, isFireball: ball.isFireball });
          const reached = isWithinCatchRadius(bot.pos, effLanding);
          if (isValidHitQuality(quality) && !ball.botDecision.willFail && reached) {
            const aimTarget =
              ball.botDecision.aimPoint ??
              (() => {
                const sec =
                  this.sectors.find((s) => s.playerId === ball.botDecision!.chosenTargetId) ??
                  resolveTargetPlayer(bot.id, null, this.sectors);
                return sec ? polarToCartesian(sec.centerAngle, 0.68) : { x: 0, y: 0 };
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
            this.callbacks.onBroadcastSfx({ kind: 'kick', quality: 'EARLY' });
            this.stateDirty = true;
          }
        }
      }

      const landingMs = ball.startMs + ball.durationMs;
      const effLanding = getEffectiveLanding(ball);
      const zone = classifyArenaPoint(effLanding, this.sectors);
      const isHumanDefending =
        zone.zone === 'PLAYER' &&
        this.players.some((p) => p.id === zone.playerId && p.isHuman && p.isAlive);

      const onlineGraceMs =
        ball.humanMissedThisFlight
          ? 0
          : (GAME_CONFIG.timing.normalMs + GAME_CONFIG.timing.onlineBonusMs) *
            (ball.isFireball ? GAME_CONFIG.chaos.fireballWindowMultiplier : 1);

      const triggerLandingAt = isHumanDefending ? landingMs + onlineGraceMs : landingMs + 25;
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
  }

  private executeValidKick(
    ballIdx: number,
    kicker: PlayerState,
    quality: TimingQuality,
    aimPos: Vec2,
    curve: CurveType,
    seed: number
  ): void {
    const oldBall = this.balls[ballIdx];
    if (!oldBall) return;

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

    // Potenziamento Caos
    let nextIsFireball = false;
    if (this.config.chaosMode && canCollectChaosPowerup(oldBall.isGlowingChaos, quality)) {
      const aliveCount = this.players.filter((p) => p.isAlive).length;
      const doubleActive = this.balls.some((b) => b.isExtraBall);
      const powerup = pickChaosPowerup({
        collector: kicker,
        aliveCount,
        doubleBallActive: doubleActive,
      });
      const info = getChaosPowerupLabel(powerup);
      this.callbacks.onBroadcastCallout({
        text: info.title,
        subtext: info.desc,
        x: kickPos.x,
        y: kickPos.y - 0.1,
        color: info.color,
        scale: 1.0,
      });
      this.callbacks.onBroadcastSfx({ kind: 'powerup', powerup });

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

    const { nextBaseDurationSec, actualFlightDurationSec } = computeNextFlightDurationSec(
      oldBall.isExtraBall ? GAME_CONFIG.ball.initialFlightSec : this.baseFlightSec,
      {
        quality,
        isSuddenDeathDuel: this.suddenDeath,
        isFireball: nextIsFireball,
      }
    );

    if (!oldBall.isExtraBall) {
      this.baseFlightSec = nextBaseDurationSec;
    }

    const speedRatio = this.getSpeedRatio();
    const to = computeFreeAimLanding(clampedAim, quality, curve, speedRatio, seed);
    const destZone = classifyArenaPoint(to, this.sectors);
    const intendedTargetId = destZone.zone === 'PLAYER' ? destZone.playerId : null;

    const shouldGlow =
      this.config.chaosMode &&
      !oldBall.isExtraBall &&
      !nextIsFireball &&
      this.rallyCount >= this.nextChaosGlowAtRally;

    const nextFlight: BallFlight = {
      id: `ball_${this.ballSeq++}`,
      isExtraBall: oldBall.isExtraBall,
      from: kickPos,
      to,
      startMs: this.simTimeMs,
      durationMs: actualFlightDurationSec * 1000,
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

    const burstColor =
      quality === 'PERFECT' ? '#39FF88' : quality === 'GOOD' ? '#2EF2FF' : '#F5EEDC';
    this.callbacks.onBroadcastSfx({
      kind: 'kick',
      quality,
      curved: curve !== 'straight',
      burstPos: kickPos,
      burstColor,
    });

    if (quality === 'PERFECT') {
      this.callbacks.onBroadcastCallout({
        text: 'PERFETTO!',
        x: kickPos.x,
        y: kickPos.y,
        color: '#39FF88',
        scale: 1.15,
      });
    } else if (quality === 'GOOD' && kicker.isHuman) {
      this.callbacks.onBroadcastCallout({
        text: 'BUONO!',
        x: kickPos.x,
        y: kickPos.y,
        color: '#2EF2FF',
        scale: 0.95,
      });
    }

    this.stateDirty = true;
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
      this.callbacks.onBroadcastSfx({
        kind: 'devil',
        devilType: 'flame',
        burstPos: landingPos,
        burstColor: '#FF5A1F',
      });
      this.callbacks.onBroadcastCallout({
        text: 'RIMBALZO FIAMMA!',
        x: landingPos.x,
        y: landingPos.y,
        color: '#FF5A1F',
        scale: 0.9,
      });
      this.stateDirty = true;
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
      this.callbacks.onBroadcastSfx({
        kind: 'neutral',
        burstPos: { x: 0, y: 0 },
        burstColor: '#6B2CFF',
      });
      this.callbacks.onBroadcastCallout({
        text: 'ZONA NEUTRA!',
        subtext: 'VELOCITÀ INVARIATA',
        x: 0,
        y: 0,
        color: '#B88BFF',
        scale: 0.9,
      });
      if (!ball.isExtraBall) this.spawnServeBall(false);
      this.stateDirty = true;
      return;
    }

    const victim = this.players.find((p) => p.id === outcome.victimId);
    if (!victim || !victim.isAlive) {
      if (!ball.isExtraBall) this.spawnServeBall(true);
      this.stateDirty = true;
      return;
    }

    const res = applyLifeLossToPlayer(victim);
    this.lastLifeLossMs = this.simTimeMs;

    if (res.shieldAbsorbed) {
      victim.hitFlashTimer = 0.25;
      this.callbacks.onBroadcastSfx({
        kind: 'shield',
        burstPos: landingPos,
        burstColor: '#2EF2FF',
      });
      this.callbacks.onBroadcastCallout({
        text: 'SCUDO SALVA!',
        subtext: victim.name,
        x: landingPos.x,
        y: landingPos.y,
        color: '#2EF2FF',
        scale: 1.05,
      });
      if (!ball.isExtraBall) {
        this.pauseTransitionTimer = 0.7;
        this.pendingServeAfterPause = true;
      }
      this.stateDirty = true;
      return;
    }

    victim.animState = 'hurt';
    victim.animTimer = 0.65;
    victim.hitFlashTimer = 0.35;
    this.callbacks.onBroadcastSfx({
      kind: 'life_loss',
      burstPos: landingPos,
      burstColor: '#FF3B5C',
    });

    const header =
      outcome.type === 'FOUL'
        ? `FALLO! (${outcome.reason})`
        : outcome.type === 'ANTI_BLOCK_PENALTY'
        ? 'ANTI-BLOCCO!'
        : `${victim.name} -1 VITA`;
    this.callbacks.onBroadcastCallout({
      text: header,
      subtext: outcome.reason,
      x: landingPos.x,
      y: landingPos.y,
      color: '#FF3B5C',
      scale: 1.05,
    });

    if (res.eliminated) {
      this.eliminationCounter++;
      victim.eliminationOrder = this.eliminationCounter;
      victim.devilCooldownSec = 4;
      victim.devilNextBotActionSec = 5 + Math.random() * 4;
      victim.targetRadius = GAME_CONFIG.arena.devilOrbitRadius;
      this.callbacks.onBroadcastSfx({ kind: 'elimination' });
      this.callbacks.onBroadcastCallout({
        text: `${victim.name} ELIMINATO!`,
        subtext: 'DIVENTA DIAVOLETTO',
        x: landingPos.x,
        y: landingPos.y - 0.14,
        color: '#FFD23F',
        scale: 1.1,
      });

      const aliveIds = this.players.filter((p) => p.isAlive).map((p) => p.id);
      this.sectors = computeSectors(aliveIds);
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
        this.callbacks.onBroadcastSfx({ kind: 'victory' });
        this.pendingGameOver = true;
        this.endBeatTimer = 0.9;
        this.stateDirty = true;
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

    this.stateDirty = true;
  }

  private updateDevils(dt: number): void {
    if (!this.config.devilsEnabled) return;

    for (const p of this.players) {
      if (p.isAlive) continue;

      p.angle = normalizeAngle(p.angle + dt * (0.38 + (p.presetId % 3) * 0.08));
      p.radius += (GAME_CONFIG.arena.devilOrbitRadius - p.radius) * Math.min(1, dt * 4);
      p.pos = polarToCartesian(p.angle, p.radius);

      if (p.devilCooldownSec > 0) {
        p.devilCooldownSec = Math.max(0, p.devilCooldownSec - dt);
      }

      if (p.queuedDevilPower) {
        const fired = this.tryActivateDevilPower(p, p.queuedDevilPower);
        if (fired) {
          p.queuedDevilPower = null;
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

  private tryActivateDevilPower(caster: PlayerState, type: DevilPowerType): boolean {
    const check = canCastDevilPower({
      caster,
      devilsEnabled: this.config.devilsEnabled,
      activeDisturbance: this.activeDisturbance,
      nowMs: this.simTimeMs,
      lastLifeLossMs: this.lastLifeLossMs,
      balls: this.balls,
      isPausedOrTransition: this.countdownTimer > 0 || this.pauseTransitionTimer > 0,
    });
    if (!check.canCast) return false;

    const dist = createDevilDisturbance(type, caster.id, this.simTimeMs, this.balls);
    this.activeDisturbance = dist;
    caster.devilCooldownSec = GAME_CONFIG.devilPowers.cooldownSec;

    this.callbacks.onBroadcastSfx({ kind: 'devil', devilType: type });
    const names: Record<DevilPowerType, { title: string; color: string }> = {
      wind: { title: 'VENTO!', color: '#2EF2FF' },
      flame: { title: 'FIAMMA!', color: '#FF5A1F' },
      fog: { title: 'NEBBIA!', color: '#B88BFF' },
      bounce: { title: 'RIMBALZO!', color: '#FFD23F' },
    };
    const n = names[type];
    this.callbacks.onBroadcastCallout({
      text: n.title,
      subtext: `DA ${caster.name}`,
      x: 0,
      y: -0.35,
      color: n.color,
      scale: 1.0,
    });
    this.stateDirty = true;
    return true;
  }

  private updateActors(dt: number, serverTimeMs: number = Date.now()): void {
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
        const pol = cartesianToPolar(p.pos);
        p.angle = pol.angle;
        p.radius = pol.radius;
        this.lastValidatedPos.set(p.id, { pos: { ...p.pos }, timeMs: this.simTimeMs });
        continue;
      }

      if (p.isHuman) {
        // Posizione gestita dai messaggi player_pos del client (100% manuale)
        continue;
      }

      // Movimento bot lato server
      let targetPos = clampToSector(
        polarToCartesian(sector.centerAngle, GAME_CONFIG.arena.playerOrbitRadius),
        sector
      );
      let urgency = 0.55;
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
      const pol = cartesianToPolar(p.pos);
      p.angle = pol.angle;
      p.radius = pol.radius;

      if (step.movedDist > 0.002 && p.animTimer <= 0) {
        p.animState = 'run';
        p.walkPhase += step.movedDist * 8;
      } else if (p.animState === 'run' && step.movedDist <= 0.002) {
        p.animState = 'idle';
      }

      if (step.movedDist > 0.004) {
        this.callbacks.onBroadcastPos(p.id, roundCoord(p.pos.x), roundCoord(p.pos.y), serverTimeMs);
      }
    }
  }

  private finalizeMatchSummary(): void {
    this.status = 'gameover';

    const sorted = [...this.players].sort((a, b) => {
      if (a.isAlive !== b.isAlive) return a.isAlive ? -1 : 1;
      return (b.eliminationOrder ?? 0) - (a.eliminationOrder ?? 0);
    });

    const winner = sorted[0];
    const durationSec = Math.max(1, Math.round((this.simTimeMs - this.matchStartMs) / 1000));

    this.matchSummary = {
      winnerId: winner.id,
      winnerName: winner.name,
      winnerPresetId: winner.presetId,
      humanWon: winner.isHuman,
      durationSec,
      maxRally: this.bestRally,
      humanPerfectHits: winner.perfectHits,
      humanTotalHits: winner.totalHits,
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

    this.callbacks.onMatchFinished(this.matchSummary);
  }
}
