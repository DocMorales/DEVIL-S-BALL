import type { BotDifficulty } from '../config/gameConfig.ts';

export type ScreenState = 'title' | 'playing' | 'paused' | 'gameover';

export type CurveType = 'straight' | 'left' | 'right';

export type TimingQuality = 'PERFECT' | 'GOOD' | 'NORMAL' | 'EARLY' | 'LATE';

export type DevilPowerType = 'wind' | 'flame' | 'fog' | 'bounce';

export type ChaosPowerupType = 'shield' | 'double_ball' | 'fireball';

export type CharacterAnimState =
  | 'idle'
  | 'run'
  | 'kick'
  | 'perfect_kick'
  | 'hurt'
  | 'win'
  | 'transform';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Sector {
  playerId: string;
  startAngle: number;
  endAngle: number;
  centerAngle: number;
  halfSweep: number;
}

export type AssistLevel = 'high' | 'medium' | 'off';

export type MobileMoveStyle = 'joystick' | 'dpad';

export type MobileControlSize = 'small' | 'medium' | 'large';

export type AimZoneKind = 'ENEMY_SECTOR' | 'NEUTRAL' | 'OWN_SECTOR' | 'OUT_OF_BOUNDS';

export interface ArenaTransform {
  centerX: number;
  centerY: number;
  radiusX: number;
  radiusY: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  isPortrait?: boolean;
}

export interface PlayerState {
  id: string;
  name: string;
  presetId: number;
  isHuman: boolean;
  isAlive: boolean;
  lives: number;
  maxLives: number;
  hasShield: boolean;
  // Posizione logica normalizzata nell'arena: centro (0,0), raggio 1.0
  pos: Vec2;
  vel: Vec2;
  // Coordinate polari sincronizzate con pos (usate per settori e orbita diavoletti)
  angle: number;
  radius: number;
  targetAngle: number;
  targetRadius: number;
  // Animazione
  animState: CharacterAnimState;
  animTimer: number;
  hitFlashTimer: number;
  squashX: number;
  squashY: number;
  walkPhase: number;
  // Diavoletto
  devilCooldownSec: number;
  devilNextBotActionSec: number;
  queuedDevilPower?: DevilPowerType | null;
  eliminationOrder: number | null; // 1 = primo eliminato, etc.
  // Emote
  emoteText: string | null;
  emoteTimer: number;
  // Statistiche di partita
  perfectHits: number;
  totalHits: number;
  // Opzionale per Modalità Run (Boss finale "Il Diavolo")
  isBoss?: boolean;
}

export interface BallFlight {
  id: string;
  isExtraBall: boolean; // Palla doppia (Modalità Caos)
  from: Vec2; // Coordinate normalizzate arena (-1..1)
  to: Vec2; // Punto di atterraggio previsto
  startMs: number;
  durationMs: number;
  curve: CurveType;
  kickerId: string | null; // null su servizio iniziale o rimbalzo neutro
  intendedTargetId: string | null;
  isServe: boolean;
  isGlowingChaos: boolean; // Palla illuminata per raccogliere potenziamento
  isFireball: boolean;
  seed?: number; // Seme condiviso per determinismo online
  // Eventuale deviazione da Rimbalzo (visibile all'inizio del volo, GDD §4)
  bounceWaypoint?: Vec2;
  bounceTriggered?: boolean;
  // Spostamento Vento applicato in volo
  windApplied?: boolean;
  windShift?: Vec2;
  // Rimbalzo da Fiamma già usato
  flameRebounded?: boolean;
  // Bot plan (decisione pre-calcolata senza info nascoste)
  botDecision?: {
    targetPlayerId: string;
    reactAtMs: number; // Istante in cui il bot inizia a muoversi (rispetta tempo di reazione)
    perceivedLanding: Vec2; // Punto percepito dal bot (impreciso con Nebbia)
    scheduledKickMs: number;
    willFail: boolean;
    curve: CurveType;
    chosenTargetId: string | null;
    aimPoint?: Vec2;
    executed: boolean;
  };
  // Se l'umano ha già fallito anticipatamente questo volo
  humanMissedThisFlight?: boolean;
}

export interface ActiveDisturbance {
  id: string;
  type: DevilPowerType;
  casterId: string;
  startMs: number;
  endMs: number;
  // Posizione per Fiamma o Rimbalzo (coordinate normalizzate)
  position?: Vec2;
  // Vettore per Vento
  windVector?: Vec2;
  // Angolo deviazione per Rimbalzo (radianti)
  bounceDeflectionRad?: number;
}

export interface LobbyConfig {
  playerCount: number; // 2..8
  botDifficulty: BotDifficulty;
  lives: number; // 1..5
  chaosMode: boolean;
  devilsEnabled: boolean;
  humanName: string;
  humanPresetId: number;
  showTutorial: boolean;
  roomCode: string;
}

export interface UserSettings {
  muted: boolean;
  sfxVolume: number; // 0..1
  musicVolume: number; // 0..1
  reduceEffects: boolean;
  colorblindMode: boolean;
  controlHintMode: 'auto' | 'touch' | 'keyboard';
  assistLevel: AssistLevel; // Alta (60%), Media (35%, predefinita), Spenta (0%)
  mobileMoveStyle: MobileMoveStyle; // Joystick o Croce direzionale
  mobileLeftHanded: boolean; // Opzione Mancino (inverte i lati)
  mobileControlSize: MobileControlSize; // 3 misure
}

export interface FloatingCallout {
  id: number;
  text: string;
  subtext?: string;
  x: number; // Coordinate normalizzate arena
  y: number;
  z: number;
  color: string;
  age: number;
  duration: number;
  scale: number;
}

export interface HudSnapshot {
  screen: ScreenState;
  isDemo: boolean;
  countdownValue: number; // 3, 2, 1, 0 (GO)
  countdownActive: boolean;
  rallyCount: number;
  bestRally: number;
  speedRatio: number; // 0..1 barra velocità
  flightDurationSec: number;
  duelActive: boolean;
  duelElapsedSec: number;
  suddenDeath: boolean;
  chaosMode: boolean;
  fireballKicksLeft: number;
  doubleBallRemainingSec: number;
  activeDisturbance: {
    type: DevilPowerType;
    remainingSec: number;
    casterName: string;
  } | null;
  devilLockReason: string | null;
  devilCanCast: boolean;
  devilsEnabled: boolean;
  queuedDevilPower: DevilPowerType | null;
  humanPlayer: {
    id: string;
    name: string;
    presetId: number;
    isAlive: boolean;
    lives: number;
    maxLives: number;
    hasShield: boolean;
    devilCooldownSec: number;
    perfectHits: number;
    totalHits: number;
  } | null;
  aliveCount: number;
  totalPlayers: number;
  keyboardAimTargetName: string | null;
  keyboardCurve: CurveType;
  aimZone: AimZoneKind;
  tutorialStep: number; // 0 = off, 1..3 = step attivo
  tutorialTimeLeftSec: number;
  lastCallout: string | null;
  matchSummary: MatchSummary | null;
  runHudInfo?: {
    girone: number;
    totalGironi: number;
    gironeTitle: string;
    ruleTag: string | null;
    anime: number;
    relicIcons: Array<{ id: string; icon: string; name: string }>;
    bossName: string | null;
    bossLives: number;
    bossMaxLives: number;
    truceHitsLeft: number;
    perfectStreak: number;
  } | null;
}

export interface MatchSummary {
  winnerId: string;
  winnerName: string;
  winnerPresetId: number;
  humanWon: boolean;
  durationSec: number;
  maxRally: number;
  humanPerfectHits: number;
  humanTotalHits: number;
  standings: Array<{
    rank: number;
    id: string;
    name: string;
    presetId: number;
    isHuman: boolean;
    livesLeft: number;
    perfectHits: number;
  }>;
}
