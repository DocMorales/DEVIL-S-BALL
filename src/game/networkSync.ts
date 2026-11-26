/**
 * Modulo networkSync (GDD §11 & Passo 5):
 * Protocollo leggero per sincronizzazione posizioni (8-10 Hz solo in movimento),
 * eventi di calcio con seme deterministico condiviso e validazione Host anti-cheat.
 */

import { GAME_CONFIG, type BotDifficulty } from '../config/gameConfig.ts';
import {
  clampAimPoint,
  clampToSector,
  computeFreeAimLanding,
  computeSectorMovementSpeed,
  isValidHitQuality,
  isWithinCatchRadius,
  judgeTiming,
} from './gameLogic.ts';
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
} from './types.ts';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Senza O/0 e I/1 (GDD §11.1)

export function generateRoomCode(rng: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_ALPHABET[Math.floor(rng() * ROOM_ALPHABET.length)];
  }
  return code;
}

export function isValidRoomCode(code: string): boolean {
  if (code.length !== 4) return false;
  const upper = code.toUpperCase();
  for (const ch of upper) {
    if (!ROOM_ALPHABET.includes(ch)) return false;
  }
  return true;
}

export interface PlayerPosPayload {
  playerId: string;
  x: number; // Arrotondato a 3 decimali
  y: number; // Arrotondato a 3 decimali
}

export interface KickEventPayload {
  kickerId: string;
  playerPos: Vec2;
  aimPos: Vec2;
  curve: CurveType;
  seed: number;
  quality?: TimingQuality;
}

export interface NetworkEvent {
  type:
    | 'launch'
    | 'player_pos'
    | 'kick'
    | 'life_loss'
    | 'elimination'
    | 'disturbance'
    | 'powerup'
    | 'match_end';
  serverTimeMs: number;
  payload: Record<string, unknown>;
}

export interface NetworkSync {
  readonly isOnline: boolean;
  getServerTimeMs(): number;
  publishEvent(event: Omit<NetworkEvent, 'serverTimeMs'>): void;
  subscribe(listener: (event: NetworkEvent) => void): () => void;
}

export function roundCoord(val: number): number {
  return Math.round(val * 1000) / 1000;
}

/**
 * Limita l'invio delle posizioni a 8-10 Hz (~110 ms) e SOLO quando il giocatore si sta muovendo,
 * arrotondando le coordinate per mantenere il traffico leggero e dentro il piano gratuito Firebase.
 */
export class PositionSyncThrottler {
  private lastSentMs = -Infinity;
  private lastSentPos: Vec2 | null = null;

  public shouldSend(pos: Vec2, nowMs: number): PlayerPosPayload | null {
    if (nowMs - this.lastSentMs < GAME_CONFIG.network.posSendIntervalMs) {
      return null;
    }
    const rx = roundCoord(pos.x);
    const ry = roundCoord(pos.y);

    if (this.lastSentPos) {
      const moved = Math.hypot(rx - this.lastSentPos.x, ry - this.lastSentPos.y);
      if (moved < GAME_CONFIG.network.posMinMoveDelta) {
        return null;
      }
    }

    this.lastSentMs = nowMs;
    this.lastSentPos = { x: rx, y: ry };
    return { playerId: '', x: rx, y: ry };
  }

  public reset(): void {
    this.lastSentMs = -Infinity;
    this.lastSentPos = null;
  }
}

/**
 * Interpolazione fluida delle posizioni ricevute dagli altri client (senza scatti a 9 Hz).
 */
export function interpolateRemotePosition(current: Vec2, target: Vec2, dt: number): Vec2 {
  const alpha = 1 - Math.exp(-GAME_CONFIG.network.posInterpRate * Math.max(0, dt));
  return {
    x: current.x + (target.x - current.x) * alpha,
    y: current.y + (target.y - current.y) * alpha,
  };
}

export interface HostKickValidationResult {
  accepted: boolean;
  reason?: 'OUT_OF_TIMING' | 'TOO_FAR' | 'SPEED_VIOLATION';
  quality: TimingQuality;
  validatedPlayerPos: Vec2;
  landingPos?: Vec2;
}

/**
 * Validazione autorevole lato Host per un calcio online (Passo 5):
 * - verifica tempismo con tolleranza online (+80 ms)
 * - verifica raggio di presa con +10% di tolleranza per la latenza
 * - verifica che lo spostamento dall'ultima posizione valida non superi la velocità massima × 1,3
 * - calcola il punto di atterraggio deterministico con il seme condiviso
 */
export function validateHostKick(params: {
  payload: KickEventPayload;
  kickServerTimeMs: number;
  ballLandingTimeMs: number;
  ballLandingPos: Vec2;
  kickerSector: Sector;
  lastValidatedPos: Vec2;
  lastValidatedTimeMs: number;
  isFireball: boolean;
  speedRatio: number;
  isOnline?: boolean;
}): HostKickValidationResult {
  const isOnline = params.isOnline ?? true;
  const clampedPos = clampToSector(params.payload.playerPos, params.kickerSector);
  const clampedAim = clampAimPoint(params.payload.aimPos);

  // 1. Verifica anti-teletrasporto (velocità massima × 1,3)
  const dtSec = Math.max(0.05, (params.kickServerTimeMs - params.lastValidatedTimeMs) / 1000);
  const maxAllowedSpeed =
    computeSectorMovementSpeed(params.kickerSector.halfSweep) *
    GAME_CONFIG.network.hostSpeedToleranceMult;
  const maxAllowedDist = maxAllowedSpeed * dtSec + 0.08; // margine base per jitter rete
  const traveled = Math.hypot(
    clampedPos.x - params.lastValidatedPos.x,
    clampedPos.y - params.lastValidatedPos.y
  );
  if (traveled > maxAllowedDist) {
    return {
      accepted: false,
      reason: 'SPEED_VIOLATION',
      quality: 'LATE',
      validatedPlayerPos: params.lastValidatedPos,
    };
  }

  // 2. Verifica tempismo (+80 ms online)
  const deltaMs = params.kickServerTimeMs - params.ballLandingTimeMs;
  const quality = judgeTiming(deltaMs, {
    isOnline,
    isFireball: params.isFireball,
  });
  if (!isValidHitQuality(quality)) {
    return {
      accepted: false,
      reason: 'OUT_OF_TIMING',
      quality,
      validatedPlayerPos: clampedPos,
    };
  }

  // 3. Verifica raggio di presa (+10% tolleranza online)
  const catchTol = isOnline ? GAME_CONFIG.network.hostCatchToleranceMult : 1.0;
  if (!isWithinCatchRadius(clampedPos, params.ballLandingPos, catchTol)) {
    return {
      accepted: false,
      reason: 'TOO_FAR',
      quality,
      validatedPlayerPos: clampedPos,
    };
  }

  // 4. Calcolo deterministico con seme condiviso
  const landingPos = computeFreeAimLanding(
    clampedAim,
    quality,
    params.payload.curve,
    params.speedRatio,
    params.payload.seed
  );

  return {
    accepted: true,
    quality,
    validatedPlayerPos: clampedPos,
    landingPos,
  };
}

export class LocalNetworkSync implements NetworkSync {
  public readonly isOnline = false;
  private listeners = new Set<(event: NetworkEvent) => void>();

  public getServerTimeMs(): number {
    return performance.now();
  }

  public publishEvent(event: Omit<NetworkEvent, 'serverTimeMs'>): void {
    const full: NetworkEvent = {
      ...event,
      serverTimeMs: this.getServerTimeMs(),
    };
    for (const l of this.listeners) {
      l(full);
    }
  }

  public subscribe(listener: (event: NetworkEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

// ============================================================
// Protocollo WebSocket Multiplayer Online (client -> server)
// ============================================================

export interface OnlineRoomMember {
  clientId: string;
  seatId: string;
  name: string;
  presetId: number;
  isHost: boolean;
  isReady: boolean;
}

export interface OnlineRoomConfig {
  playerCount: number;
  lives: number;
  botDifficulty: BotDifficulty;
  chaosMode: boolean;
  devilsEnabled: boolean;
  isPublic: boolean;
}

export interface OnlineRoomState {
  roomCode: string;
  status: 'lobby' | 'playing' | 'gameover';
  hostClientId: string;
  config: OnlineRoomConfig;
  members: OnlineRoomMember[];
}

export interface PublicRoomSummary {
  roomCode: string;
  hostName: string;
  humanCount: number;
  maxPlayers: number;
  lives: number;
  chaosMode: boolean;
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

export interface OnlineCalloutPayload {
  text: string;
  subtext?: string;
  x: number;
  y: number;
  color: string;
  scale?: number;
}

export interface OnlineSfxPayload {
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
}

export type OnlineConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export interface WebSocketClientCallbacks {
  onStatusChange?: (status: OnlineConnectionStatus) => void;
  onWelcome?: (clientId: string) => void;
  onRoomsList?: (rooms: PublicRoomSummary[]) => void;
  onRoomJoined?: (payload: { clientId: string; seatId: string; room: OnlineRoomState }) => void;
  onRoomState?: (room: OnlineRoomState) => void;
  onRoomError?: (error: string) => void;
  onMatchStarted?: (payload: {
    seatId: string;
    room: OnlineRoomState;
    snapshot: OnlineMatchSnapshot;
  }) => void;
  onMatchState?: (snapshot: OnlineMatchSnapshot) => void;
  onPlayerPos?: (payload: { playerId: string; x: number; y: number; serverTimeMs: number }) => void;
  onMatchCallout?: (payload: OnlineCalloutPayload) => void;
  onMatchSfx?: (payload: OnlineSfxPayload) => void;
  onKickRejected?: (reason: string) => void;
  onMatchFinished?: (summary: MatchSummary) => void;
}

export class WebSocketNetworkClient {
  private ws: WebSocket | null = null;
  private callbacks: WebSocketClientCallbacks;
  private status: OnlineConnectionStatus = 'disconnected';
  private clientId: string | null = null;
  private clockOffsetMs = 0;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private shouldStayConnected = false;
  private pendingQueue: Array<Record<string, unknown>> = [];

  constructor(callbacks: WebSocketClientCallbacks) {
    this.callbacks = callbacks;
  }

  public getStatus(): OnlineConnectionStatus {
    return this.status;
  }

  public getClientId(): string | null {
    return this.clientId;
  }

  public getServerTimeMs(): number {
    return Date.now() + this.clockOffsetMs;
  }

  public connect(): void {
    this.shouldStayConnected = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    if (typeof window === 'undefined') return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;

    this.setStatus('connecting');
    try {
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        if (this.ws !== socket) return;
        this.setStatus('connected');
        this.flushQueue();
        this.startPingLoop();
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          this.handleMessage(msg);
        } catch {
          // Ignora pacchetti non validi
        }
      };

      socket.onclose = () => {
        if (this.ws !== socket) return;
        this.ws = null;
        this.stopPingLoop();
        this.setStatus('disconnected');
        if (this.shouldStayConnected) {
          this.scheduleReconnect();
        }
      };

      socket.onerror = () => {
        // onclose gestirà lo stato e l'eventuale riconnessione
      };
    } catch {
      this.setStatus('disconnected');
      if (this.shouldStayConnected) {
        this.scheduleReconnect();
      }
    }
  }

  public disconnect(): void {
    this.shouldStayConnected = false;
    this.pendingQueue = [];
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.close();
      } catch {
        // ignore
      }
    }
    this.setStatus('disconnected');
  }

  public listRooms(): void {
    this.send({ type: 'list_rooms' });
  }

  public createRoom(options: {
    name: string;
    presetId: number;
    config?: Partial<OnlineRoomConfig>;
  }): void {
    this.send({ type: 'create_room', ...options });
  }

  public joinRoom(roomCode: string, options: { name: string; presetId: number }): void {
    this.send({ type: 'join_room', roomCode, ...options });
  }

  public updateProfile(name: string, presetId: number): void {
    this.send({ type: 'update_profile', name, presetId });
  }

  public updateRoomConfig(config: Partial<OnlineRoomConfig>): void {
    this.send({ type: 'update_room_config', config });
  }

  public setReady(isReady: boolean): void {
    this.send({ type: 'set_ready', isReady });
  }

  public startMatch(): void {
    this.send({ type: 'start_match' });
  }

  public returnToLobby(): void {
    this.send({ type: 'return_lobby' });
  }

  public leaveRoom(): void {
    this.send({ type: 'leave_room' });
  }

  public sendPosition(x: number, y: number): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'player_pos', x: roundCoord(x), y: roundCoord(y) }));
    }
  }

  public sendKickIntent(payload: { playerPos: Vec2; aimPos: Vec2; curve: CurveType }): void {
    this.send({
      type: 'kick_intent',
      playerPos: { x: roundCoord(payload.playerPos.x), y: roundCoord(payload.playerPos.y) },
      aimPos: { x: roundCoord(payload.aimPos.x), y: roundCoord(payload.aimPos.y) },
      curve: payload.curve,
    });
  }

  public sendDevilPower(power: DevilPowerType): void {
    this.send({ type: 'devil_power', power });
  }

  public sendEmote(label: string): void {
    this.send({ type: 'emote', label });
  }

  private send(payload: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.pendingQueue.push(payload);
      if (this.pendingQueue.length > 20) this.pendingQueue.shift();
      this.connect();
      return;
    }
    this.ws.send(JSON.stringify(payload));
  }

  private flushQueue(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    while (this.pendingQueue.length > 0) {
      const next = this.pendingQueue.shift()!;
      this.ws.send(JSON.stringify(next));
    }
  }

  private handleMessage(msg: Record<string, unknown>): void {
    const type = typeof msg.type === 'string' ? msg.type : '';
    switch (type) {
      case 'welcome': {
        this.clientId = String(msg.clientId ?? '');
        const srvTime = Number(msg.serverTimeMs);
        if (Number.isFinite(srvTime)) {
          this.clockOffsetMs = srvTime - Date.now();
        }
        this.callbacks.onWelcome?.(this.clientId);
        break;
      }
      case 'pong': {
        const sent = Number(msg.clientTimeMs);
        const srv = Number(msg.serverTimeMs);
        if (Number.isFinite(sent) && Number.isFinite(srv)) {
          const rtt = Math.max(0, Date.now() - sent);
          this.clockOffsetMs = srv + rtt / 2 - Date.now();
        }
        break;
      }
      case 'rooms_list':
        this.callbacks.onRoomsList?.((msg.rooms as PublicRoomSummary[]) ?? []);
        break;
      case 'room_joined':
        this.callbacks.onRoomJoined?.({
          clientId: String(msg.clientId ?? this.clientId ?? ''),
          seatId: String(msg.seatId ?? 'p0'),
          room: msg.room as OnlineRoomState,
        });
        break;
      case 'room_state':
        this.callbacks.onRoomState?.(msg.room as OnlineRoomState);
        break;
      case 'room_error':
        this.callbacks.onRoomError?.(String(msg.error ?? 'Errore stanza'));
        break;
      case 'match_started':
        this.callbacks.onMatchStarted?.({
          seatId: String(msg.seatId ?? 'p0'),
          room: msg.room as OnlineRoomState,
          snapshot: msg.snapshot as OnlineMatchSnapshot,
        });
        break;
      case 'match_state':
        this.callbacks.onMatchState?.(msg.snapshot as OnlineMatchSnapshot);
        break;
      case 'player_pos':
        this.callbacks.onPlayerPos?.({
          playerId: String(msg.playerId ?? ''),
          x: Number(msg.x ?? 0),
          y: Number(msg.y ?? 0),
          serverTimeMs: Number(msg.serverTimeMs ?? Date.now()),
        });
        break;
      case 'match_callout':
        this.callbacks.onMatchCallout?.({
          text: String(msg.text ?? ''),
          subtext: msg.subtext ? String(msg.subtext) : undefined,
          x: Number(msg.x ?? 0),
          y: Number(msg.y ?? 0),
          color: String(msg.color ?? '#FFD23F'),
          scale: msg.scale !== undefined ? Number(msg.scale) : 1.0,
        });
        break;
      case 'match_sfx':
        this.callbacks.onMatchSfx?.(msg as unknown as OnlineSfxPayload);
        break;
      case 'kick_rejected':
        this.callbacks.onKickRejected?.(String(msg.reason ?? 'ERRORE'));
        break;
      case 'match_finished':
        this.callbacks.onMatchFinished?.(msg.summary as MatchSummary);
        break;
    }
  }

  private setStatus(next: OnlineConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.callbacks.onStatusChange?.(next);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const sendPing = () => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping', clientTimeMs: Date.now() }));
      }
    };
    sendPing();
    this.pingTimer = window.setInterval(sendPing, 5000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (this.shouldStayConnected) {
        this.connect();
      }
    }, 1800);
  }
}
