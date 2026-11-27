/**
 * Modulo p2pNetwork: Multiplayer Online P2P "Host = Server".
 * Chi crea la stanza esegue localmente RoomManager + OnlineMatchSession nel proprio browser
 * e accetta connessioni dirette dai client tramite WebRTC DataChannel (PeerJS) +
 * BroadcastChannel locale (per zero-latenza tra schede dello stesso browser).
 * Funziona su qualsiasi versione pubblicata statica senza alcun server centrale!
 */

import Peer, { type DataConnection } from 'peerjs';
import { RoomManager } from '../server/roomManager.ts';
import {
  generateRoomCode,
  isValidRoomCode,
  roundCoord,
  type OnlineCalloutPayload,
  type OnlineConnectionStatus,
  type OnlineMatchSnapshot,
  type OnlineRoomConfig,
  type OnlineRoomState,
  type OnlineSfxPayload,
  type WebSocketClientCallbacks,
} from './networkSync.ts';
import type { CurveType, DevilPowerType, MatchSummary, Vec2 } from './types.ts';

const PEER_ID_PREFIX = 'devilsball-v1-';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

export type P2PRole = 'idle' | 'host' | 'client';

export interface P2PNetworkCallbacks extends WebSocketClientCallbacks {
  onRoleChange?: (role: P2PRole) => void;
  onHostDisconnected?: (reason: string) => void;
}

interface LocalBusEnvelope {
  fromClientId: string;
  toClientId: string | 'host';
  payload: Record<string, unknown>;
}

export class P2PHostClientNetwork {
  private callbacks: P2PNetworkCallbacks;
  private role: P2PRole = 'idle';
  private status: OnlineConnectionStatus = 'disconnected';
  private localClientId: string;
  private clockOffsetMs = 0;

  // Stato Host (= Server autorevole in browser)
  private roomManager: RoomManager | null = null;
  private hostPeer: Peer | null = null;
  private hostRoomCode: string | null = null;
  private guestConnections = new Map<string, DataConnection>(); // clientId -> DataConnection
  private guestLocalBusIds = new Set<string>(); // clientId connessi via BroadcastChannel
  private hostLocalBus: BroadcastChannel | null = null;

  // Stato Client (= connesso all'Host)
  private clientPeer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private clientLocalBus: BroadcastChannel | null = null;
  private clientUsingLocalBus = false;
  private localProbeTimerId: number | null = null;
  private joinTimeoutId: number | null = null;
  private pingTimerId: number | null = null;
  private joinedConfirmed = false;

  constructor(callbacks: P2PNetworkCallbacks) {
    this.callbacks = callbacks;
    this.localClientId = `p2p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  public getRole(): P2PRole {
    return this.role;
  }

  public getStatus(): OnlineConnectionStatus {
    return this.status;
  }

  public getClientId(): string {
    return this.localClientId;
  }

  public getServerTimeMs(): number {
    return Date.now() + this.clockOffsetMs;
  }

  /**
   * Crea una nuova stanza: questo browser diventa il SERVER autorevole della partita!
   */
  public createRoom(options: {
    name: string;
    presetId: number;
    config?: Partial<OnlineRoomConfig>;
  }): void {
    this.teardown();
    this.setRole('host');
    this.setStatus('connecting');

    const code = generateRoomCode();
    this.hostRoomCode = code;

    // 1. Inizializza il server autorevole (RoomManager) direttamente nel browser dell'Host
    this.roomManager = new RoomManager({
      sendToClient: (targetClientId, message) => {
        if (targetClientId === this.localClientId) {
          // Consegna diretta a 0 ms all'Host stesso
          this.handleIncomingServerMessage(message);
          return;
        }
        // Consegna via WebRTC DataChannel al Client remoto
        const conn = this.guestConnections.get(targetClientId);
        if (conn && conn.open) {
          try {
            conn.send(message);
          } catch {
            // Ignora errori transitori su chiusura canale
          }
          return;
        }
        // Consegna via BroadcastChannel per client sullo stesso browser
        if (this.hostLocalBus && this.guestLocalBusIds.has(targetClientId)) {
          const env: LocalBusEnvelope = {
            fromClientId: 'host',
            toClientId: targetClientId,
            payload: message,
          };
          this.hostLocalBus.postMessage(env);
        }
      },
    });

    const created = this.roomManager.createRoom(this.localClientId, {
      name: options.name,
      presetId: options.presetId,
      config: { ...options.config, isPublic: false },
      forcedCode: code,
    });

    if (!created.ok) {
      this.callbacks.onRoomError?.(created.error);
      this.teardown();
      return;
    }

    // 2. Apri canale locale istantaneo (BroadcastChannel) per schede dello stesso dispositivo
    this.openHostLocalBus(code);

    // 3. Registra il Peer WebRTC pubblico con ID deterministico dal codice stanza (per amici su altri dispositivi!)
    this.openHostPeer(code, 0);
  }

  /**
   * Entra in una stanza esistente connettendosi direttamente al browser dell'Host (via WebRTC o bus locale).
   */
  public joinRoom(rawCode: string, options: { name: string; presetId: number }): void {
    const code = rawCode.trim().toUpperCase();
    if (!isValidRoomCode(code)) {
      this.callbacks.onRoomError?.('Codice stanza non valido (4 caratteri, senza O/0/I/1).');
      return;
    }

    this.teardown();
    this.setRole('client');
    this.setStatus('connecting');
    this.joinedConfirmed = false;

    const joinPayload = {
      type: 'join_room',
      roomCode: code,
      name: options.name,
      presetId: options.presetId,
    };

    // Timeout di sicurezza (15s) se l'Host non risponde o la stanza non esiste
    this.joinTimeoutId = window.setTimeout(() => {
      if (!this.joinedConfirmed && this.role === 'client') {
        this.callbacks.onRoomError?.(
          `Impossibile connettersi alla stanza ${code}. Controlla il codice o verifica che l'Host sia online.`
        );
        this.teardown();
      }
    }, 15000);

    // 1. Prova istantaneamente se l'Host è in un'altra scheda dello stesso browser (BroadcastChannel)
    let localHostFound = false;
    if (typeof BroadcastChannel !== 'undefined') {
      const bus = new BroadcastChannel(`devilsball-p2p-${code}`);
      this.clientLocalBus = bus;
      bus.onmessage = (ev: MessageEvent<LocalBusEnvelope>) => {
        const env = ev.data;
        if (!env || env.toClientId !== this.localClientId) return;
        if (env.payload.type === 'local_host_pong') {
          if (localHostFound) return;
          localHostFound = true;
          this.clientUsingLocalBus = true;
          if (this.localProbeTimerId !== null) {
            window.clearTimeout(this.localProbeTimerId);
            this.localProbeTimerId = null;
          }
          // Chiudi eventuale peer WebRTC superfluo
          if (this.clientPeer) {
            try {
              this.clientPeer.destroy();
            } catch {
              // ignore
            }
            this.clientPeer = null;
          }
          this.setStatus('connected');
          this.sendToHost(joinPayload);
          this.startClientPingLoop();
          return;
        }
        if (this.clientUsingLocalBus) {
          this.handleIncomingServerMessage(env.payload);
        }
      };

      const probe: LocalBusEnvelope = {
        fromClientId: this.localClientId,
        toClientId: 'host',
        payload: { type: 'local_host_ping' },
      };
      bus.postMessage(probe);
    }

    // 2. Dopo un brevissimo margine (140ms) per il bus locale, avvia la connessione WebRTC P2P diretta verso l'Host!
    this.localProbeTimerId = window.setTimeout(() => {
      this.localProbeTimerId = null;
      if (localHostFound || this.role !== 'client') return;
      this.connectClientPeerToHost(code, joinPayload);
    }, 140);
  }

  public updateProfile(name: string, presetId: number): void {
    this.dispatchClientAction({ type: 'update_profile', name, presetId });
  }

  public updateRoomConfig(config: Partial<OnlineRoomConfig>): void {
    this.dispatchClientAction({ type: 'update_room_config', config });
  }

  public setReady(isReady: boolean): void {
    this.dispatchClientAction({ type: 'set_ready', isReady });
  }

  public startMatch(): void {
    this.dispatchClientAction({ type: 'start_match' });
  }

  public returnToLobby(): void {
    this.dispatchClientAction({ type: 'return_lobby' });
  }

  public leaveRoom(): void {
    if (this.role === 'client') {
      this.sendToHost({ type: 'leave_room' });
    }
    this.teardown();
  }

  public sendPosition(x: number, y: number): void {
    this.dispatchClientAction({ type: 'player_pos', x: roundCoord(x), y: roundCoord(y) });
  }

  public sendKickIntent(payload: { playerPos: Vec2; aimPos: Vec2; curve: CurveType }): void {
    this.dispatchClientAction({
      type: 'kick_intent',
      playerPos: { x: roundCoord(payload.playerPos.x), y: roundCoord(payload.playerPos.y) },
      aimPos: { x: roundCoord(payload.aimPos.x), y: roundCoord(payload.aimPos.y) },
      curve: payload.curve,
    });
  }

  public sendDevilPower(power: DevilPowerType): void {
    this.dispatchClientAction({ type: 'devil_power', power });
  }

  public sendEmote(label: string): void {
    this.dispatchClientAction({ type: 'emote', label });
  }

  public disconnect(): void {
    this.leaveRoom();
  }

  // ============================================================
  // Implementazione Host (= Server in browser)
  // ============================================================

  private openHostLocalBus(code: string): void {
    if (typeof BroadcastChannel === 'undefined') return;
    const bus = new BroadcastChannel(`devilsball-p2p-${code}`);
    this.hostLocalBus = bus;
    bus.onmessage = (ev: MessageEvent<LocalBusEnvelope>) => {
      const env = ev.data;
      if (!env || env.toClientId !== 'host' || !env.fromClientId) return;
      if (env.payload.type === 'local_host_ping') {
        const pong: LocalBusEnvelope = {
          fromClientId: 'host',
          toClientId: env.fromClientId,
          payload: { type: 'local_host_pong' },
        };
        bus.postMessage(pong);
        return;
      }
      this.guestLocalBusIds.add(env.fromClientId);
      if (env.payload.type === 'leave_room') {
        this.guestLocalBusIds.delete(env.fromClientId);
      }
      this.processMessageOnHost(env.fromClientId, env.payload);
    };
  }

  private openHostPeer(code: string, attempt: number): void {
    try {
      const peer = new Peer(`${PEER_ID_PREFIX}${code}`, {
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
      this.hostPeer = peer;

      peer.on('open', () => {
        if (this.hostPeer !== peer) return;
        this.setStatus('connected');
      });

      peer.on('connection', (conn: DataConnection) => {
        if (this.role !== 'host' || !this.roomManager) {
          conn.close();
          return;
        }
        const guestClientId = `peer_${conn.peer}`;
        this.guestConnections.set(guestClientId, conn);

        conn.on('data', (raw: unknown) => {
          if (raw && typeof raw === 'object') {
            this.processMessageOnHost(guestClientId, raw as Record<string, unknown>);
          }
        });

        const handleDisconnect = () => {
          if (this.guestConnections.get(guestClientId) === conn) {
            this.guestConnections.delete(guestClientId);
            this.roomManager?.leaveRoom(guestClientId);
          }
        };

        conn.on('close', handleDisconnect);
        conn.on('error', handleDisconnect);
      });

      peer.on('error', (err: { type?: string }) => {
        if (this.hostPeer !== peer) return;
        if (err?.type === 'unavailable-id' && attempt < 3 && this.roomManager) {
          // Codice già occupato su PeerJS: rigenera un nuovo codice automaticamente!
          try {
            peer.destroy();
          } catch {
            // ignore
          }
          const curRoom = this.hostRoomCode;
          const nextCode = generateRoomCode();
          this.hostRoomCode = nextCode;
          // Ricrea la stanza con il nuovo codice libero
          const hostMem = curRoom ? this.roomManager.getRoomStateForClient(this.localClientId) : null;
          if (hostMem) {
            const me = hostMem.members.find((m) => m.clientId === this.localClientId);
            this.roomManager.createRoom(this.localClientId, {
              name: me?.name ?? 'HOST',
              presetId: me?.presetId ?? 0,
              config: hostMem.config,
              forcedCode: nextCode,
            });
            this.hostLocalBus?.close();
            this.openHostLocalBus(nextCode);
          }
          this.openHostPeer(nextCode, attempt + 1);
          return;
        }

        // Anche se il broker esterno fallisce momentaneamente, la stanza resta attiva localmente
        // e avvisiamo l'utente in modo chiaro.
        if (this.status !== 'connected') {
          this.callbacks.onRoomError?.(
            'Rete P2P esterna non raggiungibile al momento (funziona comunque in locale tra schede).'
          );
        }
      });
    } catch {
      this.callbacks.onRoomError?.('Errore inizializzazione WebRTC P2P.');
    }
  }

  private processMessageOnHost(senderClientId: string, msg: Record<string, unknown>): void {
    const mgr = this.roomManager;
    if (!mgr) return;
    const type = typeof msg.type === 'string' ? msg.type : '';

    switch (type) {
      case 'ping': {
        const pong = {
          type: 'pong',
          clientTimeMs: Number(msg.clientTimeMs) || 0,
          serverTimeMs: Date.now(),
        };
        const conn = this.guestConnections.get(senderClientId);
        if (conn && conn.open) {
          conn.send(pong);
        } else if (this.hostLocalBus && this.guestLocalBusIds.has(senderClientId)) {
          this.hostLocalBus.postMessage({
            fromClientId: 'host',
            toClientId: senderClientId,
            payload: pong,
          } satisfies LocalBusEnvelope);
        }
        return;
      }
      case 'join_room':
        mgr.joinRoom(senderClientId, String(msg.roomCode ?? this.hostRoomCode ?? ''), {
          name: String(msg.name ?? 'OSPITE'),
          presetId: Number(msg.presetId ?? 0),
        });
        return;
      case 'update_profile':
        mgr.updateProfile(senderClientId, String(msg.name ?? ''), Number(msg.presetId ?? 0));
        return;
      case 'update_room_config':
        mgr.updateRoomConfig(senderClientId, (msg.config as Partial<OnlineRoomConfig>) ?? {});
        return;
      case 'set_ready':
        mgr.setReady(senderClientId, Boolean(msg.isReady));
        return;
      case 'start_match':
        mgr.startMatch(senderClientId, true);
        return;
      case 'return_lobby':
        mgr.returnToLobby(senderClientId);
        return;
      case 'leave_room':
        mgr.leaveRoom(senderClientId);
        this.guestConnections.delete(senderClientId);
        this.guestLocalBusIds.delete(senderClientId);
        return;
      case 'player_pos': {
        const x = Number(msg.x);
        const y = Number(msg.y);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          mgr.handlePlayerPos(senderClientId, { x, y });
        }
        return;
      }
      case 'kick_intent': {
        const pp = msg.playerPos as { x?: number; y?: number } | undefined;
        const ap = msg.aimPos as { x?: number; y?: number } | undefined;
        const curve = (
          msg.curve === 'left' || msg.curve === 'right' ? msg.curve : 'straight'
        ) as CurveType;
        if (
          pp &&
          ap &&
          Number.isFinite(Number(pp.x)) &&
          Number.isFinite(Number(pp.y)) &&
          Number.isFinite(Number(ap.x)) &&
          Number.isFinite(Number(ap.y))
        ) {
          mgr.handleKickIntent(senderClientId, {
            playerPos: { x: Number(pp.x), y: Number(pp.y) },
            aimPos: { x: Number(ap.x), y: Number(ap.y) },
            curve,
          });
        }
        return;
      }
      case 'devil_power': {
        const p = msg.power;
        if (p === 'wind' || p === 'flame' || p === 'fog' || p === 'bounce') {
          mgr.handleDevilPower(senderClientId, p as DevilPowerType);
        }
        return;
      }
      case 'emote':
        mgr.handleEmote(senderClientId, String(msg.label ?? ''));
        return;
    }
  }

  // ============================================================
  // Implementazione Client (= Connesso al browser dell'Host)
  // ============================================================

  private connectClientPeerToHost(code: string, joinPayload: Record<string, unknown>): void {
    try {
      // ID client esplicito: evita la chiamata HTTP /peerjs/id e apre subito il WebSocket di signaling!
      const explicitClientPeerId = `devilsball-c-${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
      const peer = new Peer(explicitClientPeerId, {
        debug: 0,
        config: { iceServers: ICE_SERVERS },
      });
      this.clientPeer = peer;

      peer.on('open', (myPeerId: string) => {
        if (this.clientPeer !== peer || this.clientUsingLocalBus) return;
        this.localClientId = `peer_${myPeerId}`;
        this.callbacks.onWelcome?.(this.localClientId);

        const conn = peer.connect(`${PEER_ID_PREFIX}${code}`, {
          reliable: true,
          serialization: 'json',
        });
        this.hostConn = conn;

        conn.on('open', () => {
          if (this.hostConn !== conn) return;
          this.setStatus('connected');
          conn.send(joinPayload);
          this.startClientPingLoop();
        });

        conn.on('data', (raw: unknown) => {
          if (raw && typeof raw === 'object') {
            this.handleIncomingServerMessage(raw as Record<string, unknown>);
          }
        });

        conn.on('close', () => {
          if (this.hostConn !== conn) return;
          const wasJoined = this.joinedConfirmed;
          this.teardown();
          if (wasJoined) {
            this.callbacks.onHostDisconnected?.("L'Host ha chiuso la stanza.");
          } else {
            this.callbacks.onRoomError?.(`Stanza ${code} non raggiungibile.`);
          }
        });

        conn.on('error', () => {
          if (this.hostConn !== conn) return;
          this.callbacks.onRoomError?.(`Connessione P2P alla stanza ${code} interrotta.`);
          this.teardown();
        });
      });

      peer.on('error', (err: { type?: string }) => {
        if (this.clientPeer !== peer || this.clientUsingLocalBus) return;
        if (err?.type === 'peer-unavailable') {
          this.callbacks.onRoomError?.(`Stanza ${code} non trovata. Verifica il codice con l'Host.`);
        } else {
          this.callbacks.onRoomError?.(
            `Impossibile connettersi alla stanza ${code} (${err?.type ?? 'errore rete'}).`
          );
        }
        this.teardown();
      });
    } catch {
      this.callbacks.onRoomError?.('Errore connessione WebRTC P2P.');
      this.teardown();
    }
  }

  private dispatchClientAction(payload: Record<string, unknown>): void {
    if (this.role === 'host') {
      this.processMessageOnHost(this.localClientId, payload);
      return;
    }
    if (this.role === 'client') {
      this.sendToHost(payload);
    }
  }

  private sendToHost(payload: Record<string, unknown>): void {
    if (this.clientUsingLocalBus && this.clientLocalBus) {
      const env: LocalBusEnvelope = {
        fromClientId: this.localClientId,
        toClientId: 'host',
        payload,
      };
      this.clientLocalBus.postMessage(env);
      return;
    }
    if (this.hostConn && this.hostConn.open) {
      try {
        this.hostConn.send(payload);
      } catch {
        // ignore
      }
    }
  }

  private handleIncomingServerMessage(msg: Record<string, unknown>): void {
    const type = typeof msg.type === 'string' ? msg.type : '';
    switch (type) {
      case 'pong': {
        const sent = Number(msg.clientTimeMs);
        const srv = Number(msg.serverTimeMs);
        if (Number.isFinite(sent) && Number.isFinite(srv)) {
          const rtt = Math.max(0, Date.now() - sent);
          this.clockOffsetMs = srv + rtt / 2 - Date.now();
        }
        break;
      }
      case 'room_joined':
        this.joinedConfirmed = true;
        this.clearJoinTimeout();
        this.callbacks.onRoomJoined?.({
          clientId: String(msg.clientId ?? this.localClientId),
          seatId: String(msg.seatId ?? 'p0'),
          room: msg.room as OnlineRoomState,
        });
        break;
      case 'room_state':
        this.callbacks.onRoomState?.(msg.room as OnlineRoomState);
        break;
      case 'room_error':
        this.clearJoinTimeout();
        this.callbacks.onRoomError?.(String(msg.error ?? 'Errore stanza'));
        if (this.role === 'client' && !this.joinedConfirmed) {
          this.teardown();
        }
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

  private startClientPingLoop(): void {
    this.stopClientPingLoop();
    this.pingTimerId = window.setInterval(() => {
      this.sendToHost({ type: 'ping', clientTimeMs: Date.now() });
    }, 5000);
  }

  private stopClientPingLoop(): void {
    if (this.pingTimerId !== null) {
      window.clearInterval(this.pingTimerId);
      this.pingTimerId = null;
    }
  }

  private clearJoinTimeout(): void {
    if (this.joinTimeoutId !== null) {
      window.clearTimeout(this.joinTimeoutId);
      this.joinTimeoutId = null;
    }
  }

  private setRole(next: P2PRole): void {
    if (this.role === next) return;
    this.role = next;
    this.callbacks.onRoleChange?.(next);
  }

  private setStatus(next: OnlineConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.callbacks.onStatusChange?.(next);
  }

  private teardown(): void {
    if (this.localProbeTimerId !== null) {
      window.clearTimeout(this.localProbeTimerId);
      this.localProbeTimerId = null;
    }
    this.clearJoinTimeout();
    this.stopClientPingLoop();
    this.joinedConfirmed = false;
    this.clientUsingLocalBus = false;

    if (this.roomManager) {
      this.roomManager.destroyAll();
      this.roomManager = null;
    }
    for (const conn of this.guestConnections.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.guestConnections.clear();
    this.guestLocalBusIds.clear();

    if (this.hostLocalBus) {
      try {
        this.hostLocalBus.close();
      } catch {
        // ignore
      }
      this.hostLocalBus = null;
    }
    if (this.hostPeer) {
      try {
        this.hostPeer.destroy();
      } catch {
        // ignore
      }
      this.hostPeer = null;
    }
    if (this.hostConn) {
      try {
        this.hostConn.close();
      } catch {
        // ignore
      }
      this.hostConn = null;
    }
    if (this.clientLocalBus) {
      try {
        this.clientLocalBus.close();
      } catch {
        // ignore
      }
      this.clientLocalBus = null;
    }
    if (this.clientPeer) {
      try {
        this.clientPeer.destroy();
      } catch {
        // ignore
      }
      this.clientPeer = null;
    }

    this.hostRoomCode = null;
    this.setRole('idle');
    this.setStatus('disconnected');
  }
}
