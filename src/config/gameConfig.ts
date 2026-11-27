/**
 * Devil's Ball - File unico di configurazione numerica (GDD §17.4)
 * Tutti i parametri di gioco sono centralizzati qui per una taratura semplice.
 */

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export const GAME_CONFIG = {
  // Arena logica (coordinate normalizzate: raggio arena = 1.0)
  arena: {
    logicalWidth: 1280,
    logicalHeight: 720,
    centerX: 640,
    centerY: 405,
    radiusX: 430,
    ellipseRatioY: 0.55, // Altezza = 55% della larghezza (GDD §8.1)
    neutralZoneRadius: 0.052, // Disco centrale compatto della grandezza della sfera (~44px su 430px)
    playerOrbitRadius: 0.78, // Posizione radiale media dei giocatori nei settori
    devilOrbitRadius: 1.24, // Orbita esterna dei diavoletti eliminati
    playerMoveSpeedRad: 2.8, // Velocità angolare automatica del giocatore nel settore (rad/s)
    playerMoveSpeedRadial: 0.75, // Velocità radiale automatica nel settore (raggio/s)
    sectorRecalcPauseSec: 0.8, // Pausa palla durante lo scorrimento settori (GDD §3.1)
  },

  // Palla e accelerazione (GDD §3.2)
  ball: {
    initialFlightSec: 1.4,
    minFlightSec: 0.7,
    accelerationStep: 0.04, // -4% durata volo a ogni colpo valido
    serveFlightSec: 2.0, // Primo servizio dal centro dopo vita persa
    perfectSpeedMultiplier: 0.9, // -10% durata volo su Perfetto (GDD §3.3.4)
    arcPeakHeightBase: 215, // Altezza massima arco parabolico (px logici)
    arcPeakHeightMin: 125,
    curveDeflectionFactor: 0.32, // Ampiezza laterale della curva
    curveIndicatorDelayRatio: 0.5, // Metà preavviso su curva (GDD §3.3.3)
    consecutiveNeutralLimit: 2, // Anti-blocco: 2 neutre di fila = -1 vita (GDD §3.4)
  },

  // Finestre di tempismo (GDD §3.3.1)
  timing: {
    perfectMs: 60,
    goodMs: 140,
    normalMs: 250,
    onlineBonusMs: 80, // Compensazione rete online
    earlyCutoffMs: 420, // Oltre questo anticipo il clic viene ignorato come non ancora in finestra
  },

  // Precisione punto di arrivo per qualità (frazione della semi-ampiezza settore / raggio)
  accuracy: {
    perfectAngleSpread: 0.14,
    perfectRadiusSpread: 0.06,
    goodAngleSpread: 0.42,
    goodRadiusSpread: 0.14,
    normalAngleSpread: 0.95, // Può sconfinare in altro settore / neutra / fuori campo
    normalRadiusSpread: 0.34,
    curveRiskMultiplier: 1.38, // La curva aumenta il margine di errore (GDD §3.3.3)
  },

  // Controlli ibridi e finestra preparazione (GDD §7 + Mira libera)
  controls: {
    dragWindowMs: 300,
    minDragPx: 20,
    curvePerpendicularRatio: 0.22,
    prepWindowMs: 700, // Clic oltre 700 ms prima dell'atterraggio viene ignorato senza penalità
  },

  // Movimento reale nel settore (Passo 1)
  movement: {
    baseSpeed: 0.8, // v0 = 0,8 raggi/secondo
    sectorAngleRefDeg: 60, // v = v0 * (0.8 + 0.2 * angolo / 60°)
    maxSpeedMultiplier: 1.5, // Massimo x1,5 nel duello
    accelTimeSec: 0.08, // Accelerazione e arresto 80 ms
    catchRadius: 0.09, // Raggio di presa in raggi arena
    sectorMarginRad: 0.045, // Margine interno dai confini angolari del settore
    innerRadiusMargin: 0.05, // Margine dalla Zona Neutra (r >= 0.29)
    outerRadiusMargin: 0.04, // Margine dal bordo esterno (r <= 0.96)
    assistStrength: {
      high: 0.6, // Alta: 60% velocità
      medium: 0.35, // Media (predefinita): 35% velocità
      off: 0.0, // Spenta: 0%
    },
  },

  // Mira libera e cerchi di errore (Passo 2)
  aim: {
    maxRadius: 1.15, // Mirino fino al 115% del raggio (fuori campo)
    keyboardSpeed: 1.15, // Velocità mirino con frecce (raggi/s)
    errorRadius: {
      perfect: 0.04,
      good: 0.09,
      normal: 0.16,
    },
    curveErrorBonus: 0.05, // +0,05 raggi se tiro a effetto
    maxSpeedErrorBonus: 0.04, // + fino a 0,04 raggi in base alla velocità palla
  },

  // Controlli Gamepad / Joystick hardware (Gamepad API)
  gamepad: {
    stickDeadzone: 0.18, // Zona morta radiale stick analogici
    triggerThreshold: 0.35, // Soglia pressione grilletti analogici LT/RT
    aimSpeed: 1.3, // Velocità mirino con stick destro (raggi/s)
  },

  // Rete online e validazione Host (Passo 5)
  network: {
    posSendIntervalMs: 110, // ~9 Hz (8-10 al secondo solo in movimento)
    posMinMoveDelta: 0.004, // Invia solo se il giocatore si sta muovendo
    posInterpRate: 14, // Velocità interpolazione client remoti
    hostCatchToleranceMult: 1.1, // +10% tolleranza raggio di presa per ritardo
    hostSpeedToleranceMult: 1.3, // x1,3 tolleranza velocità massima consentita
  },

  // Controlli mobile (Passo 3)
  mobile: {
    minTouchPx: 56,
    kickSizePx: {
      small: 72,
      medium: 84,
      large: 96,
    },
    joystickSizePx: {
      small: 108,
      medium: 124,
      large: 140,
    },
    idleOpacity: 0.6,
  },

  // Vite e Duello finale (GDD §3.5)
  match: {
    minPlayers: 2,
    maxPlayers: 8,
    defaultPlayers: 6,
    minLives: 1,
    maxLives: 5,
    defaultLives: 3,
    countdownSec: 3,
    duelSuddenDeathSec: 60, // Dopo 60s in 2 giocatori l'accelerazione raddoppia
    lifeLossPauseSec: 1.05, // Breve pausa visiva su perdita vita prima del servizio
    eliminationAnimSec: 0.9, // Trasformazione in diavoletto (GDD §10)
    tutorialDurationSec: 30,
  },

  // Diavoletti (GDD §4)
  devilPowers: {
    cooldownSec: 25,
    lastSecondLockSec: 1.0, // Nessun disturbo negli ultimi 1.0s prima dell'atterraggio
    postLifeLossLockSec: 3.0, // Nessun disturbo per 3s dopo una vita persa
    windMaxShiftRatio: 0.15, // Sposta punto di atterraggio max 15% raggio
    flameDurationSec: 6.0,
    flameZoneRadius: 0.23,
    flameReboundFlightSec: 0.95,
    flameReboundMaxShift: 0.14,
    fogDurationSec: 2.0,
    bounceDurationSec: 8.0,
    bounceObstacleRadius: 0.14,
    bounceMinAngleDeg: 10,
    bounceMaxAngleDeg: 20,
    botMinThinkSec: 2.2,
    botMaxThinkSec: 6.5,
  },

  // Modalità Caos (GDD §5)
  chaos: {
    minRalliesPerGlow: 4,
    maxRalliesPerGlow: 6,
    doubleBallDurationSec: 8.0,
    doubleBallMinAlive: 3,
    fireballKicksCount: 3,
    fireballSpeedMultiplier: 1.3, // +30% più veloce (durata / 1.3)
    fireballWindowMultiplier: 0.7, // -30% finestre di tempismo
  },

  // Bot (GDD §6)
  bots: {
    easy: {
      reactionMs: 350,
      timingErrorMs: 120,
      failChance: 0.15,
      curveChance: 0.0,
      targetStrategy: 'random' as const,
      fogPenaltyMultiplier: 1.85,
    },
    medium: {
      reactionMs: 220,
      timingErrorMs: 70,
      failChance: 0.07,
      curveChance: 0.22,
      targetStrategy: 'low_lives' as const,
      fogPenaltyMultiplier: 1.65,
    },
    hard: {
      reactionMs: 120,
      timingErrorMs: 35,
      failChance: 0.02,
      curveChance: 0.48,
      targetStrategy: 'hard_sector' as const,
      fogPenaltyMultiplier: 1.5,
    },
  },

  // Effetti d'impatto / Juice (GDD §8.4)
  juice: {
    perfectHitstopSec: 0.065, // 65ms (nel range 50-80ms)
    goodHitstopSec: 0.025,
    lifeLossShake: 14,
    perfectShake: 6,
    impactFlashSec: 0.14,
  },

  // Palette Inferno Arcade (GDD §8.3)
  palette: {
    background: '#14061F',
    magmaOrange: '#FF5A1F',
    magmaRed: '#C2185B',
    accentViolet: '#6B2CFF',
    bone: '#F5EEDC',
    ballCyan: '#2EF2FF',
    perfectGreen: '#39FF88',
    warningYellow: '#FFD23F',
    dangerRed: '#FF3B5C',
  },
} as const;

export interface CharacterPreset {
  id: number;
  name: string;
  symbol: string;
  primaryColor: string;
  secondaryColor: string;
  hairColor: string;
  skinTone: string;
  headgear: 'bandana' | 'shades' | 'cap_pony' | 'silver_hair' | 'headband' | 'twin_buns' | 'purple_pony' | 'trucker_cap';
}

// 8 personaggi originali ispirati allo stile pixel-art 8-bit/16-bit della foto allegata
export const CHARACTER_PRESETS: CharacterPreset[] = [
  {
    id: 0,
    name: 'ROCCO',
    symbol: '★',
    primaryColor: '#E53935',
    secondaryColor: '#5C6B3C',
    hairColor: '#5D3A1A',
    skinTone: '#D99B52',
    headgear: 'bandana',
  },
  {
    id: 1,
    name: 'TITO',
    symbol: '▲',
    primaryColor: '#F6C90E',
    secondaryColor: '#9E7B4F',
    hairColor: '#9C421C',
    skinTone: '#CF8F48',
    headgear: 'shades',
  },
  {
    id: 2,
    name: 'KIRA',
    symbol: '◆',
    primaryColor: '#E8D8A0',
    secondaryColor: '#6D5432',
    hairColor: '#B85328',
    skinTone: '#E0A866',
    headgear: 'cap_pony',
  },
  {
    id: 3,
    name: 'BRUNO',
    symbol: '●',
    primaryColor: '#3E8EDE',
    secondaryColor: '#8B8968',
    hairColor: '#C5CED6',
    skinTone: '#D99F59',
    headgear: 'silver_hair',
  },
  {
    id: 4,
    name: 'DANTE',
    symbol: '✚',
    primaryColor: '#C62828',
    secondaryColor: '#7E8755',
    hairColor: '#E09A2B',
    skinTone: '#D5984F',
    headgear: 'headband',
  },
  {
    id: 5,
    name: 'NINA',
    symbol: '■',
    primaryColor: '#F2E7CF',
    secondaryColor: '#6E5B3E',
    hairColor: '#B94322',
    skinTone: '#E3AA6B',
    headgear: 'twin_buns',
  },
  {
    id: 6,
    name: 'ZARA',
    symbol: '⬟',
    primaryColor: '#5E8A42',
    secondaryColor: '#3A4A2E',
    hairColor: '#5B6BE6',
    skinTone: '#E5AE72',
    headgear: 'purple_pony',
  },
  {
    id: 7,
    name: 'VEX',
    symbol: '⚡',
    primaryColor: '#4A79B8',
    secondaryColor: '#3B567D',
    hairColor: '#7A7665',
    skinTone: '#D49750',
    headgear: 'trucker_cap',
  },
];

export const EMOTES = [
  { id: 'fire', label: 'FUOCO!', glyph: '🔥' },
  { id: 'nice', label: 'GRANDE!', glyph: '★' },
  { id: 'oops', label: 'OPS!', glyph: '!' },
  { id: 'sweat', label: 'CALDO!', glyph: '~' },
  { id: 'devil', label: 'HEHE!', glyph: '😈' },
  { id: 'gg', label: 'GG!', glyph: 'GG' },
] as const;

export const BANNED_WORDS = [
  'cazzo',
  'merda',
  'stronzo',
  'vaffanculo',
  'puttana',
  'coglione',
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'dick',
  'cunt',
];
