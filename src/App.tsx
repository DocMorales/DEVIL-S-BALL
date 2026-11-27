import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHUD } from './components/GameHUD';
import { LobbyModal } from './components/LobbyModal';
import { MobileControls } from './components/MobileControls';
import { CreditsModal, EndMatchModal, PauseModal, SettingsModal } from './components/Modals';
import { OnlineLobbyModal } from './components/OnlineLobbyModal';
import { TitleScreen } from './components/TitleScreen';
import { GAME_CONFIG } from './config/gameConfig';
import { DevilsBallEngine } from './game/engine';
import {
  generateRoomCode,
  isValidRoomCode,
  type OnlineConnectionStatus,
  type OnlineRoomConfig,
  type OnlineRoomState,
} from './game/networkSync';
import { P2PHostClientNetwork, type P2PRole } from './game/p2pNetwork';
import type { DevilPowerType, HudSnapshot, LobbyConfig, UserSettings, Vec2 } from './game/types';

const SETTINGS_STORAGE_KEY = 'devils_ball_settings_v1';
const LOBBY_STORAGE_KEY = 'devils_ball_lobby_v1';

const DEFAULT_SETTINGS: UserSettings = {
  muted: false,
  sfxVolume: 0.75,
  musicVolume: 0.45,
  reduceEffects: false,
  colorblindMode: false,
  controlHintMode: 'auto',
  assistLevel: 'off',
  mobileMoveStyle: 'joystick',
  mobileLeftHanded: false,
  mobileControlSize: 'medium',
};

const DEFAULT_LOBBY: LobbyConfig = {
  playerCount: GAME_CONFIG.match.defaultPlayers,
  botDifficulty: 'medium',
  lives: GAME_CONFIG.match.defaultLives,
  chaosMode: false,
  devilsEnabled: true,
  humanName: 'ROCCO',
  humanPresetId: 0,
  showTutorial: true,
  roomCode: generateRoomCode(),
};

const INITIAL_HUD: HudSnapshot = {
  screen: 'title',
  isDemo: true,
  countdownValue: 0,
  countdownActive: false,
  rallyCount: 0,
  bestRally: 0,
  speedRatio: 0,
  flightDurationSec: GAME_CONFIG.ball.initialFlightSec,
  duelActive: false,
  duelElapsedSec: 0,
  suddenDeath: false,
  chaosMode: false,
  fireballKicksLeft: 0,
  doubleBallRemainingSec: 0,
  activeDisturbance: null,
  devilLockReason: null,
  devilCanCast: false,
  devilsEnabled: true,
  queuedDevilPower: null,
  humanPlayer: null,
  aliveCount: 6,
  totalPlayers: 6,
  keyboardAimTargetName: null,
  keyboardCurve: 'straight',
  aimZone: 'ENEMY_SECTOR',
  tutorialStep: 0,
  tutorialTimeLeftSec: 0,
  lastCallout: null,
  matchSummary: null,
};

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const maxTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  return coarse || maxTouch;
}

function loadSavedSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw), assistLevel: 'off' };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadSavedLobby(): LobbyConfig {
  try {
    const raw = localStorage.getItem(LOBBY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LOBBY, roomCode: generateRoomCode() };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_LOBBY,
      ...parsed,
      roomCode: generateRoomCode(),
    };
  } catch {
    return { ...DEFAULT_LOBBY, roomCode: generateRoomCode() };
  }
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<DevilsBallEngine | null>(null);
  const p2pRef = useRef<P2PHostClientNetwork | null>(null);

  const [settings, setSettings] = useState<UserSettings>(() => loadSavedSettings());
  const [lobby, setLobby] = useState<LobbyConfig>(() => loadSavedLobby());
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(() => detectTouchDevice());

  // Stato multiplayer online P2P (Host = Server)
  const [onlineStatus, setOnlineStatus] = useState<OnlineConnectionStatus>('disconnected');
  const [onlineRole, setOnlineRole] = useState<P2PRole>('idle');
  const [onlineClientId, setOnlineClientId] = useState<string | null>(null);
  const [onlineSeatId, setOnlineSeatId] = useState<string | null>(null);
  const [onlineRoom, setOnlineRoom] = useState<OnlineRoomState | null>(null);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [initialRoomCode, setInitialRoomCode] = useState<string>('');
  const [inOnlineMatch, setInOnlineMatch] = useState(false);

  const lobbyRef = useRef(lobby);
  lobbyRef.current = lobby;

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        setIsTouchDevice(true);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const initialLobbyRef = useRef(lobby);
  const initialSettingsRef = useRef(settings);

  const ensureP2P = useCallback((): P2PHostClientNetwork => {
    if (p2pRef.current) return p2pRef.current;

    const net = new P2PHostClientNetwork({
      onStatusChange: (status) => {
        setOnlineStatus(status);
      },
      onRoleChange: (role) => {
        setOnlineRole(role);
      },
      onWelcome: (cid) => {
        setOnlineClientId(cid);
      },
      onRoomJoined: ({ clientId, seatId, room }) => {
        setOnlineClientId(clientId);
        setOnlineSeatId(seatId);
        setOnlineRoom(room);
        setOnlineError(null);
      },
      onRoomState: (room) => {
        setOnlineRoom(room);
        if (room.status === 'lobby' && engineRef.current?.isOnlineMatch()) {
          engineRef.current.exitOnlineMatch();
          setInOnlineMatch(false);
          setOnlineOpen(true);
        }
      },
      onRoomError: (err) => {
        setOnlineError(err);
      },
      onHostDisconnected: (reason) => {
        setOnlineRoom(null);
        setOnlineSeatId(null);
        setInOnlineMatch(false);
        if (engineRef.current?.isOnlineMatch()) {
          engineRef.current.exitOnlineMatch();
        }
        setOnlineError(reason);
        setOnlineOpen(true);
      },
      onMatchStarted: ({ seatId, room, snapshot }) => {
        setOnlineSeatId(seatId);
        setOnlineRoom(room);
        setOnlineError(null);
        setOnlineOpen(false);
        setLobbyOpen(false);
        setSettingsOpen(false);
        setCreditsOpen(false);
        setInOnlineMatch(true);

        engineRef.current?.startOnlineMatch(seatId, snapshot, {
          onSendPos: (x, y) => net.sendPosition(x, y),
          onSendKick: (payload) => net.sendKickIntent(payload),
          onSendDevilPower: (power) => net.sendDevilPower(power),
          onSendEmote: (label) => net.sendEmote(label),
        });
        canvasRef.current?.focus();
      },
      onMatchState: (snapshot) => {
        engineRef.current?.applyOnlineSnapshot(snapshot);
      },
      onPlayerPos: ({ playerId, x, y }) => {
        engineRef.current?.applyRemotePlayerPos(playerId, x, y);
      },
      onMatchCallout: (payload) => {
        engineRef.current?.applyOnlineCallout(payload);
      },
      onMatchSfx: (payload) => {
        engineRef.current?.applyOnlineSfx(payload);
      },
    });

    p2pRef.current = net;
    setOnlineClientId(net.getClientId());
    return net;
  }, []);

  // Monta l'engine Canvas una sola volta (decoupled dal ciclo di riconciliazione React!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new DevilsBallEngine(
      canvas,
      initialLobbyRef.current,
      initialSettingsRef.current,
      (snapshot) => {
        setHud(snapshot);
      }
    );
    engineRef.current = engine;

    const params = new URLSearchParams(window.location.search);
    const roomParam = (params.get('room') ?? '').trim().toUpperCase();
    if (roomParam && isValidRoomCode(roomParam)) {
      setInitialRoomCode(roomParam);
      setOnlineOpen(true);
      const net = ensureP2P();
      net.joinRoom(roomParam, {
        name: initialLobbyRef.current.humanName,
        presetId: initialLobbyRef.current.humanPresetId,
      });
    } else if (params.get('autostart') === '1') {
      engine.startMatch(initialLobbyRef.current);
    }

    return () => {
      p2pRef.current?.disconnect();
      p2pRef.current = null;
      engine.destroy();
      engineRef.current = null;
    };
  }, [ensureP2P]);

  // Persiste preferenze localmente (GDD §13)
  const handleSettingsChange = useCallback((next: UserSettings) => {
    setSettings(next);
    engineRef.current?.updateSettings(next);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const handleLobbyChange = useCallback((next: LobbyConfig) => {
    setLobby(next);
    engineRef.current?.updateLobby(next);
    try {
      localStorage.setItem(LOBBY_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    setSettings((prev) => {
      const next = { ...prev, muted: !prev.muted };
      engineRef.current?.updateSettings(next);
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleStartMatch = useCallback(
    (overrideLobby?: LobbyConfig) => {
      const chosen = overrideLobby ?? lobby;
      if (overrideLobby) {
        handleLobbyChange(overrideLobby);
      }
      setInOnlineMatch(false);
      setLobbyOpen(false);
      setOnlineOpen(false);
      setSettingsOpen(false);
      setCreditsOpen(false);
      engineRef.current?.startMatch(chosen);
      canvasRef.current?.focus();
    },
    [lobby, handleLobbyChange]
  );

  // Azioni Online P2P (Host = Server)
  const handleOpenOnline = useCallback(() => {
    engineRef.current?.sound.playUiClick();
    setOnlineError(null);
    setOnlineOpen(true);
    ensureP2P();
  }, [ensureP2P]);

  const handleOnlineProfileChange = useCallback(
    (name: string, presetId: number) => {
      const nextLobby = { ...lobbyRef.current, humanName: name, humanPresetId: presetId };
      handleLobbyChange(nextLobby);
      if (onlineRoom && p2pRef.current) {
        p2pRef.current.updateProfile(name, presetId);
      }
    },
    [handleLobbyChange, onlineRoom]
  );

  const handleCreateOnlineRoom = useCallback(() => {
    setOnlineError(null);
    const net = ensureP2P();
    const cur = lobbyRef.current;
    net.createRoom({
      name: cur.humanName,
      presetId: cur.humanPresetId,
      config: {
        playerCount: cur.playerCount,
        lives: cur.lives,
        botDifficulty: cur.botDifficulty,
        chaosMode: cur.chaosMode,
        devilsEnabled: cur.devilsEnabled,
        isPublic: false,
      },
    });
  }, [ensureP2P]);

  const handleJoinOnlineRoom = useCallback(
    (code: string) => {
      setOnlineError(null);
      const net = ensureP2P();
      const cur = lobbyRef.current;
      net.joinRoom(code, {
        name: cur.humanName,
        presetId: cur.humanPresetId,
      });
    },
    [ensureP2P]
  );

  const handleUpdateOnlineConfig = useCallback((partial: Partial<OnlineRoomConfig>) => {
    p2pRef.current?.updateRoomConfig(partial);
  }, []);

  const handleToggleReady = useCallback((isReady: boolean) => {
    p2pRef.current?.setReady(isReady);
  }, []);

  const handleStartOnlineMatch = useCallback(() => {
    p2pRef.current?.startMatch();
  }, []);

  const handleReturnToOnlineLobby = useCallback(() => {
    p2pRef.current?.returnToLobby();
  }, []);

  const handleLeaveOnlineRoom = useCallback(() => {
    p2pRef.current?.leaveRoom();
    setOnlineRoom(null);
    setOnlineSeatId(null);
    setOnlineError(null);
    setInOnlineMatch(false);
    if (engineRef.current?.isOnlineMatch()) {
      engineRef.current.exitOnlineMatch();
    }
  }, []);

  const handleDismissTutorial = useCallback(() => {
    const next = { ...lobby, showTutorial: false };
    handleLobbyChange(next);
    setHud((prev) => ({ ...prev, tutorialStep: 0 }));
  }, [lobby, handleLobbyChange]);

  const handleCastDevilPower = useCallback((power: DevilPowerType) => {
    engineRef.current?.triggerHumanDevilPower(power);
  }, []);

  const handleEmote = useCallback((label: string) => {
    engineRef.current?.triggerHumanEmote(label);
  }, []);

  const handleMobileMove = useCallback((vec: Vec2) => {
    engineRef.current?.setVirtualMoveVector(vec);
  }, []);

  const handleMobileKick = useCallback(() => {
    engineRef.current?.triggerMobileKick();
  }, []);

  const handleMobileToggleCurve = useCallback((dir: 'left' | 'right') => {
    engineRef.current?.toggleCurve(dir);
  }, []);

  const isOnlineHost = Boolean(
    onlineRoom && onlineClientId && onlineRoom.hostClientId === onlineClientId
  );

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#14061F]">
      {/* Canvas isolato a pieno schermo: non si smonta mai sugli aggiornamenti UI */}
      <div className="fixed inset-0 z-0">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          data-testid="arena-canvas"
          aria-label="Arena di gioco Devil's Ball"
          className="block w-full h-full outline-none cursor-crosshair pixel-art"
        />
      </div>

      {/* Schermata Titolo */}
      {hud.screen === 'title' && (
        <TitleScreen
          muted={settings.muted}
          hasModalOpen={lobbyOpen || onlineOpen || settingsOpen || creditsOpen}
          onQuickStart={() => handleStartMatch()}
          onOpenOnline={handleOpenOnline}
          onOpenLobby={() => {
            engineRef.current?.sound.playUiClick();
            setLobbyOpen(true);
          }}
          onOpenSettings={() => {
            engineRef.current?.sound.playUiClick();
            setSettingsOpen(true);
          }}
          onOpenCredits={() => {
            engineRef.current?.sound.playUiClick();
            setCreditsOpen(true);
          }}
          onToggleMute={handleToggleMute}
        />
      )}

      {/* HUD in partita (minimo ingombro, >=85% campo libero) */}
      {(hud.screen === 'playing' || hud.screen === 'paused') && !hud.isDemo && (
        <GameHUD
          hud={hud}
          muted={settings.muted}
          onToggleMute={handleToggleMute}
          onPause={() => engineRef.current?.pauseGame()}
          onEmote={handleEmote}
          onCastDevilPower={handleCastDevilPower}
          onDismissTutorial={handleDismissTutorial}
        />
      )}

      {/* Controlli touch dedicati (mostrati SOLO su dispositivi touch durante il gioco attivo) */}
      {isTouchDevice &&
        hud.screen === 'playing' &&
        !hud.isDemo &&
        hud.humanPlayer?.isAlive &&
        !lobbyOpen &&
        !onlineOpen &&
        !settingsOpen &&
        !creditsOpen && (
          <MobileControls
            moveStyle={settings.mobileMoveStyle}
            leftHanded={settings.mobileLeftHanded}
            controlSize={settings.mobileControlSize}
            activeCurve={hud.keyboardCurve}
            reduceEffects={settings.reduceEffects}
            onMoveChange={handleMobileMove}
            onKick={handleMobileKick}
            onToggleCurve={handleMobileToggleCurve}
          />
        )}

      {/* Modale Pausa */}
      {hud.screen === 'paused' && !settingsOpen && (
        <PauseModal
          isOnline={inOnlineMatch}
          onResume={() => engineRef.current?.resumeGame()}
          onRestart={() => handleStartMatch()}
          onOpenSettings={() => setSettingsOpen(true)}
          onExitToTitle={() => {
            setSettingsOpen(false);
            if (inOnlineMatch) {
              handleLeaveOnlineRoom();
              setOnlineOpen(false);
            } else {
              engineRef.current?.startDemoScene();
            }
          }}
        />
      )}

      {/* Modale Fine Partita & Podio */}
      {hud.screen === 'gameover' && hud.matchSummary && (
        <EndMatchModal
          summary={hud.matchSummary}
          isOnline={inOnlineMatch}
          isOnlineHost={isOnlineHost}
          localPlayerId={onlineSeatId}
          onRematch={() => {
            if (inOnlineMatch) {
              handleStartOnlineMatch();
            } else {
              handleStartMatch();
            }
          }}
          onReturnToOnlineLobby={inOnlineMatch ? handleReturnToOnlineLobby : undefined}
          onExitToTitle={() => {
            if (inOnlineMatch) {
              handleLeaveOnlineRoom();
              setOnlineOpen(false);
            } else {
              engineRef.current?.startDemoScene();
            }
          }}
        />
      )}

      {/* Modale Lobby Bot (offline) */}
      {lobbyOpen && (
        <LobbyModal
          lobby={lobby}
          onChange={handleLobbyChange}
          onStart={(finalLobby) => handleStartMatch(finalLobby)}
          onClose={() => setLobbyOpen(false)}
        />
      )}

      {/* Modale Multiplayer Online P2P (Host = Server) */}
      {onlineOpen && (
        <OnlineLobbyModal
          connectionStatus={onlineStatus}
          role={onlineRole}
          clientId={onlineClientId}
          room={onlineRoom}
          errorMessage={onlineError}
          playerName={lobby.humanName}
          playerPresetId={lobby.humanPresetId}
          initialJoinCode={initialRoomCode}
          onChangeProfile={handleOnlineProfileChange}
          onCreateRoom={handleCreateOnlineRoom}
          onJoinRoom={handleJoinOnlineRoom}
          onUpdateConfig={handleUpdateOnlineConfig}
          onToggleReady={handleToggleReady}
          onStartMatch={handleStartOnlineMatch}
          onLeaveRoom={handleLeaveOnlineRoom}
          onClose={() => setOnlineOpen(false)}
        />
      )}

      {/* Modale Impostazioni */}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onChange={handleSettingsChange}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* Modale Crediti & Privacy */}
      {creditsOpen && <CreditsModal onClose={() => setCreditsOpen(false)} />}
    </main>
  );
}
