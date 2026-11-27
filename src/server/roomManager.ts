import { CHARACTER_PRESETS, GAME_CONFIG, type BotDifficulty } from '../config/gameConfig.ts';
import { sanitizeNickname } from '../game/gameLogic.ts';
import { generateRoomCode, isValidRoomCode } from '../game/networkSync.ts';
import type { CurveType, DevilPowerType, Vec2 } from '../game/types.ts';
import {
  OnlineMatchSession,
  type OnlineMatchConfig,
  type OnlineMatchSnapshot,
  type OnlineSeatInput,
} from './onlineMatch.ts';

export interface RoomMember {
  clientId: string;
  seatId: string;
  name: string;
  presetId: number;
  isHost: boolean;
  isReady: boolean;
}

export interface RoomConfig extends OnlineMatchConfig {
  isPublic: boolean;
}

export interface RoomStatePayload {
  roomCode: string;
  status: 'lobby' | 'playing' | 'gameover';
  hostClientId: string;
  config: RoomConfig;
  members: RoomMember[];
}

export interface PublicRoomSummary {
  roomCode: string;
  hostName: string;
  humanCount: number;
  maxPlayers: number;
  lives: number;
  chaosMode: boolean;
}

export interface RoomTransport {
  sendToClient: (clientId: string, message: Record<string, unknown>) => void;
}

interface ManagedRoom {
  code: string;
  status: 'lobby' | 'playing' | 'gameover';
  hostClientId: string;
  config: RoomConfig;
  members: RoomMember[];
  match: OnlineMatchSession | null;
  tickTimer: ReturnType<typeof setInterval> | null;
  lastTickMs: number;
}

export class RoomManager {
  private rooms = new Map<string, ManagedRoom>();
  private clientRoom = new Map<string, string>(); // clientId -> roomCode
  private transport: RoomTransport;

  constructor(transport: RoomTransport) {
    this.transport = transport;
  }

  public getPublicRooms(): PublicRoomSummary[] {
    const out: PublicRoomSummary[] = [];
    for (const r of this.rooms.values()) {
      if (r.status !== 'lobby' || !r.config.isPublic) continue;
      if (r.members.length >= r.config.playerCount) continue;
      const host = r.members.find((m) => m.clientId === r.hostClientId) ?? r.members[0];
      out.push({
        roomCode: r.code,
        hostName: host?.name ?? 'HOST',
        humanCount: r.members.length,
        maxPlayers: r.config.playerCount,
        lives: r.config.lives,
        chaosMode: r.config.chaosMode,
      });
    }
    return out;
  }

  public createRoom(
    clientId: string,
    options: {
      name: string;
      presetId: number;
      config?: Partial<RoomConfig>;
      forcedCode?: string;
    }
  ): { ok: true; room: RoomStatePayload; seatId: string } | { ok: false; error: string } {
    this.leaveRoom(clientId);

    const requested = options.forcedCode?.trim().toUpperCase();
    let code =
      requested && isValidRoomCode(requested) && !this.rooms.has(requested)
        ? requested
        : generateRoomCode();
    let tries = 0;
    while (this.rooms.has(code) && tries < 20) {
      code = generateRoomCode();
      tries++;
    }

    const presetId = Math.abs(Math.floor(options.presetId)) % CHARACTER_PRESETS.length;
    const cleanName = sanitizeNickname(options.name, CHARACTER_PRESETS[presetId].name);
    const cfg: RoomConfig = {
      playerCount: Math.max(
        GAME_CONFIG.match.minPlayers,
        Math.min(GAME_CONFIG.match.maxPlayers, options.config?.playerCount ?? 4)
      ),
      lives: Math.max(
        GAME_CONFIG.match.minLives,
        Math.min(GAME_CONFIG.match.maxLives, options.config?.lives ?? GAME_CONFIG.match.defaultLives)
      ),
      botDifficulty: (options.config?.botDifficulty ?? 'medium') as BotDifficulty,
      chaosMode: Boolean(options.config?.chaosMode ?? false),
      devilsEnabled: options.config?.devilsEnabled !== false,
      isPublic: options.config?.isPublic !== false,
    };

    const hostMember: RoomMember = {
      clientId,
      seatId: 'p0',
      name: cleanName,
      presetId,
      isHost: true,
      isReady: true,
    };

    const room: ManagedRoom = {
      code,
      status: 'lobby',
      hostClientId: clientId,
      config: cfg,
      members: [hostMember],
      match: null,
      tickTimer: null,
      lastTickMs: Date.now(),
    };

    this.rooms.set(code, room);
    this.clientRoom.set(clientId, code);

    const payload = this.serializeRoom(room);
    this.transport.sendToClient(clientId, {
      type: 'room_joined',
      clientId,
      seatId: hostMember.seatId,
      room: payload,
    });
    return { ok: true, room: payload, seatId: hostMember.seatId };
  }

  public joinRoom(
    clientId: string,
    rawCode: string,
    options: { name: string; presetId: number }
  ): { ok: true; room: RoomStatePayload; seatId: string } | { ok: false; error: string } {
    const code = rawCode.trim().toUpperCase();
    if (!isValidRoomCode(code)) {
      this.transport.sendToClient(clientId, {
        type: 'room_error',
        error: 'Codice stanza non valido (4 caratteri, senza O/0/I/1).',
      });
      return { ok: false, error: 'Codice stanza non valido.' };
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.transport.sendToClient(clientId, {
        type: 'room_error',
        error: `Stanza ${code} non trovata.`,
      });
      return { ok: false, error: 'Stanza non trovata.' };
    }

    // Se già dentro questa stanza, rinvia stato
    const existing = room.members.find((m) => m.clientId === clientId);
    if (existing) {
      const payload = this.serializeRoom(room);
      this.transport.sendToClient(clientId, {
        type: 'room_joined',
        clientId,
        seatId: existing.seatId,
        room: payload,
      });
      return { ok: true, room: payload, seatId: existing.seatId };
    }

    if (room.status !== 'lobby') {
      this.transport.sendToClient(clientId, {
        type: 'room_error',
        error: 'La partita in questa stanza è già iniziata.',
      });
      return { ok: false, error: 'Partita già in corso.' };
    }

    if (room.members.length >= GAME_CONFIG.match.maxPlayers) {
      this.transport.sendToClient(clientId, {
        type: 'room_error',
        error: 'Stanza piena (massimo 8 giocatori).',
      });
      return { ok: false, error: 'Stanza piena.' };
    }

    this.leaveRoom(clientId);

    // Se ci sono più umani della capienza scelta, espande automaticamente fino a 8
    if (room.members.length >= room.config.playerCount) {
      room.config.playerCount = Math.min(GAME_CONFIG.match.maxPlayers, room.members.length + 1);
    }

    // Scegli un preset non duplicato se possibile
    const usedPresets = new Set(room.members.map((m) => m.presetId));
    let presetId = Math.abs(Math.floor(options.presetId)) % CHARACTER_PRESETS.length;
    if (usedPresets.has(presetId)) {
      for (let i = 0; i < CHARACTER_PRESETS.length; i++) {
        if (!usedPresets.has(i)) {
          presetId = i;
          break;
        }
      }
    }

    const seatId = this.allocateSeatId(room);
    const cleanName = sanitizeNickname(options.name, CHARACTER_PRESETS[presetId].name);

    const member: RoomMember = {
      clientId,
      seatId,
      name: cleanName,
      presetId,
      isHost: false,
      isReady: false,
    };

    room.members.push(member);
    this.clientRoom.set(clientId, code);

    const payload = this.serializeRoom(room);
    this.transport.sendToClient(clientId, {
      type: 'room_joined',
      clientId,
      seatId: member.seatId,
      room: payload,
    });
    this.broadcastRoomState(room);
    return { ok: true, room: payload, seatId: member.seatId };
  }

  public updateProfile(clientId: string, name: string, presetId: number): void {
    const room = this.getRoomForClient(clientId);
    if (!room || room.status !== 'lobby') return;
    const m = room.members.find((x) => x.clientId === clientId);
    if (!m) return;

    const pid = Math.abs(Math.floor(presetId)) % CHARACTER_PRESETS.length;
    m.presetId = pid;
    m.name = sanitizeNickname(name, CHARACTER_PRESETS[pid].name);
    this.broadcastRoomState(room);
  }

  public updateRoomConfig(clientId: string, partial: Partial<RoomConfig>): void {
    const room = this.getRoomForClient(clientId);
    if (!room || room.status !== 'lobby' || room.hostClientId !== clientId) return;

    if (partial.playerCount !== undefined) {
      room.config.playerCount = Math.max(
        Math.max(GAME_CONFIG.match.minPlayers, room.members.length),
        Math.min(GAME_CONFIG.match.maxPlayers, Math.round(partial.playerCount))
      );
    }
    if (partial.lives !== undefined) {
      room.config.lives = Math.max(
        GAME_CONFIG.match.minLives,
        Math.min(GAME_CONFIG.match.maxLives, Math.round(partial.lives))
      );
    }
    if (partial.botDifficulty !== undefined) {
      room.config.botDifficulty = partial.botDifficulty;
    }
    if (partial.chaosMode !== undefined) {
      room.config.chaosMode = Boolean(partial.chaosMode);
    }
    if (partial.devilsEnabled !== undefined) {
      room.config.devilsEnabled = Boolean(partial.devilsEnabled);
    }
    if (partial.isPublic !== undefined) {
      room.config.isPublic = Boolean(partial.isPublic);
    }
    this.broadcastRoomState(room);
  }

  public setReady(clientId: string, isReady: boolean): void {
    const room = this.getRoomForClient(clientId);
    if (!room || room.status !== 'lobby') return;
    const m = room.members.find((x) => x.clientId === clientId);
    if (!m) return;
    m.isReady = Boolean(isReady);
    this.broadcastRoomState(room);
  }

  public startMatch(clientId: string, startTickLoop: boolean = true): boolean {
    const room = this.getRoomForClient(clientId);
    if (!room || room.hostClientId !== clientId) return false;
    if (room.status === 'playing') return false;

    this.stopRoomTick(room);

    // Prepara i posti: prima tutti gli umani connessi, poi i bot per riempire fino a config.playerCount
    const totalSeats = Math.max(
      GAME_CONFIG.match.minPlayers,
      Math.max(room.members.length, room.config.playerCount)
    );
    const usedPresets = new Set<number>();
    const seats: OnlineSeatInput[] = [];

    room.members.forEach((m, idx) => {
      m.seatId = `p${idx}`;
      usedPresets.add(m.presetId);
      seats.push({
        seatId: m.seatId,
        clientId: m.clientId,
        name: m.name,
        presetId: m.presetId,
      });
    });

    let presetCursor = 0;
    while (seats.length < totalSeats) {
      while (usedPresets.has(presetCursor % CHARACTER_PRESETS.length) && usedPresets.size < CHARACTER_PRESETS.length) {
        presetCursor++;
      }
      const pid = presetCursor % CHARACTER_PRESETS.length;
      usedPresets.add(pid);
      presetCursor++;
      seats.push({
        seatId: `p${seats.length}`,
        clientId: null,
        name: CHARACTER_PRESETS[pid].name,
        presetId: pid,
      });
    }

    room.status = 'playing';
    room.match = new OnlineMatchSession(seats, room.config, {
      onBroadcastState: (snapshot: OnlineMatchSnapshot) => {
        this.broadcastToRoom(room, { type: 'match_state', snapshot });
      },
      onBroadcastPos: (playerId, x, y, serverTimeMs) => {
        this.broadcastToRoom(room, { type: 'player_pos', playerId, x, y, serverTimeMs });
      },
      onBroadcastCallout: (payload) => {
        this.broadcastToRoom(room, { type: 'match_callout', ...payload });
      },
      onBroadcastSfx: (payload) => {
        this.broadcastToRoom(room, { type: 'match_sfx', ...payload });
      },
      onKickRejected: (targetClientId, reason) => {
        this.transport.sendToClient(targetClientId, { type: 'kick_rejected', reason });
      },
      onMatchFinished: (summary) => {
        room.status = 'gameover';
        this.stopRoomTick(room);
        this.broadcastToRoom(room, { type: 'match_finished', summary });
        this.broadcastRoomState(room);
      },
    });

    // Invia seatId aggiornato + stato iniziale partita a tutti i membri
    const initialSnapshot = room.match.getSnapshot(Date.now());
    for (const m of room.members) {
      this.transport.sendToClient(m.clientId, {
        type: 'match_started',
        seatId: m.seatId,
        room: this.serializeRoom(room),
        snapshot: initialSnapshot,
      });
    }

    if (startTickLoop) {
      room.lastTickMs = Date.now();
      room.tickTimer = setInterval(() => {
        if (!room.match || room.status !== 'playing') {
          this.stopRoomTick(room);
          return;
        }
        const now = Date.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - room.lastTickMs) / 1000));
        room.lastTickMs = now;
        room.match.step(dt, now);
      }, 33); // ~30 Hz autorevole lato server
    }

    return true;
  }

  public returnToLobby(clientId: string): void {
    const room = this.getRoomForClient(clientId);
    if (!room || room.hostClientId !== clientId) return;
    this.stopRoomTick(room);
    room.match = null;
    room.status = 'lobby';
    for (const m of room.members) {
      m.isReady = m.isHost;
    }
    this.broadcastRoomState(room);
  }

  public handlePlayerPos(clientId: string, pos: Vec2): void {
    const room = this.getRoomForClient(clientId);
    if (!room?.match || room.status !== 'playing') return;
    room.match.handleClientPosition(clientId, pos, Date.now());
  }

  public handleKickIntent(
    clientId: string,
    payload: { playerPos: Vec2; aimPos: Vec2; curve: CurveType }
  ): boolean {
    const room = this.getRoomForClient(clientId);
    if (!room?.match || room.status !== 'playing') return false;
    return room.match.handleClientKickIntent(clientId, payload);
  }

  public handleDevilPower(clientId: string, power: DevilPowerType): boolean {
    const room = this.getRoomForClient(clientId);
    if (!room?.match || room.status !== 'playing') return false;
    return room.match.handleClientDevilPower(clientId, power);
  }

  public handleEmote(clientId: string, label: string): void {
    const room = this.getRoomForClient(clientId);
    if (!room?.match || room.status !== 'playing') return;
    room.match.handleClientEmote(clientId, label);
  }

  public leaveRoom(clientId: string): void {
    const code = this.clientRoom.get(clientId);
    if (!code) return;
    this.clientRoom.delete(clientId);

    const room = this.rooms.get(code);
    if (!room) return;

    room.members = room.members.filter((m) => m.clientId !== clientId);

    if (room.match && room.status === 'playing') {
      room.match.convertClientToBot(clientId);
    }

    if (room.members.length === 0) {
      this.stopRoomTick(room);
      this.rooms.delete(code);
      return;
    }

    // Trasferimento Host automatico se l'Host esce
    if (room.hostClientId === clientId) {
      room.hostClientId = room.members[0].clientId;
      room.members[0].isHost = true;
      room.members[0].isReady = true;
    }

    this.broadcastRoomState(room);
  }

  public getRoomStateForClient(clientId: string): RoomStatePayload | null {
    const room = this.getRoomForClient(clientId);
    return room ? this.serializeRoom(room) : null;
  }

  public getRoomMatchForTest(code: string): OnlineMatchSession | null {
    return this.rooms.get(code)?.match ?? null;
  }

  public destroyAll(): void {
    for (const r of this.rooms.values()) {
      this.stopRoomTick(r);
    }
    this.rooms.clear();
    this.clientRoom.clear();
  }

  private getRoomForClient(clientId: string): ManagedRoom | null {
    const code = this.clientRoom.get(clientId);
    if (!code) return null;
    return this.rooms.get(code) ?? null;
  }

  private allocateSeatId(room: ManagedRoom): string {
    const used = new Set(room.members.map((m) => m.seatId));
    for (let i = 0; i < GAME_CONFIG.match.maxPlayers; i++) {
      const candidate = `p${i}`;
      if (!used.has(candidate)) return candidate;
    }
    return `p${room.members.length}`;
  }

  private serializeRoom(room: ManagedRoom): RoomStatePayload {
    return {
      roomCode: room.code,
      status: room.status,
      hostClientId: room.hostClientId,
      config: { ...room.config },
      members: room.members.map((m) => ({ ...m })),
    };
  }

  private broadcastRoomState(room: ManagedRoom): void {
    this.broadcastToRoom(room, {
      type: 'room_state',
      room: this.serializeRoom(room),
    });
  }

  private broadcastToRoom(room: ManagedRoom, message: Record<string, unknown>): void {
    for (const m of room.members) {
      this.transport.sendToClient(m.clientId, message);
    }
  }

  private stopRoomTick(room: ManagedRoom): void {
    if (room.tickTimer !== null) {
      clearInterval(room.tickTimer);
      room.tickTimer = null;
    }
  }
}
