import type { BotDifficulty } from './gameConfig.ts';

export type MiniBossRuleId = 'dense_fog' | 'home_flames' | 'double_ball_forever';

export interface GironeConfig {
  girone: number; // 1..5
  title: string;
  subtitle: string;
  botDifficulties: BotDifficulty[];
  minFlightSec: number;
  isMiniBoss: boolean;
  isFinalBoss: boolean;
  bossName?: string;
  bossLives?: number;
  bossDisturbanceIntervalSec?: number;
}

export const RUN_CONFIG = {
  saveVersion: 1,
  storageKey: 'devils_ball_run_save_v1',
  dailyTimezone: 'Europe/Rome',

  // Regole base della Run
  totalGironi: 5,
  startingLives: 3,
  minMaxLives: 1,
  maxLivesCap: 6,
  healBetweenGironi: 1,
  maxRelics: 4,

  // Calcolo Anime (punti di gioco, nessuna valuta reale)
  anime: {
    baseWinReward: 10,
    perPerfectHit: 2,
    perfectBonusCap: 20,
    perRemainingLife: 5,
    speedBonusMaxSec: 90,
    speedBonusAmount: 5,
  },

  // Ricompense e Negozio tra i gironi (dopo gironi 1..4)
  offers: {
    rewardChoiceCount: 3,
    shopOfferCount: 3,
    commonCostMin: 8,
    commonCostMax: 12,
    rareCostMin: 15,
    rareCostMax: 20,
    curseCostMin: 6,
    curseCostMax: 9,
    rerollBaseCost: 5,
    rerollCostStep: 2,
    rewardRareChance: 0.42,
    rewardCurseChance: 0.14,
    shopRareChance: 0.48,
    shopCurseChance: 0.18,
  },

  // Parametri speciali Mini-Boss e Boss Finale
  bossRules: {
    denseFogLastMs: 500, // "Nebbia fitta": indicatore solo negli ultimi 0.5 s
    homeFlamesIntervalSec: 10, // "Fiamme di casa": zona Fiamma ogni 10 s
    homeFlamesDurationSec: 6,
    doubleBallAfterRally: 5, // "Doppietta": seconda palla attiva dal 5° scambio in poi
    devilLives: 5,
    devilDisturbanceIntervalSec: 20, // Il Diavolo lancia un disturbo ogni 20 s
  },

  // Parametri numerici dei potenziamenti (usati da relicsData e modifierPipeline)
  modifiers: {
    piediVelociSpeedPct: 0.15,
    gambeLungheCatchPct: 0.2,
    occhioDiFalcoPerfectPct: 0.2,
    riflessiTimingPct: 0.15,
    miraStabileErrorPct: -0.15,

    cornoDoroStreak: 3,
    scarpiniDiBraceFlameSec: 6,
    treguaSlowHits: 3,
    treguaSlowPct: 0.15,
    calamitaCatchPct: 0.4,
    calamitaPerfectPct: -0.2,
    cronometroBonusAnime: 1,
    muroDiGhisaEarlyGraceMs: 80,
    ecoTargetWindowPenaltyPct: -0.1,
    magneteAnimePct: 0.25,
    magneteMaxLivesDelta: -1,
    frettaSpeedPct: 0.2,
    frettaAccelPct: 0.25,
    fiatoSulColloBotPenaltyPct: 0.1,

    pallaPesanteInitialSpeedPct: 0.15,
    scommessaAnimeMultiplier: 2.0,
    scommessaLifeLossAmount: 2,
    settoreStrettoAnimePct: 0.3,
    settoreStrettoWidthPct: -0.1,

    // Bonus di partenza dei 6 personaggi di strada
    ninaSpeedPct: 0.1,
    roccoCatchPct: 0.1,
    kiraPerfectPct: 0.1,
    titoAnimePct: 0.15,
  },

  // Limiti di sicurezza per evitare valori degeneri combinando molti modificatori
  clamps: {
    minSpeedMult: 0.55,
    maxSpeedMult: 2.2,
    minCatchMult: 0.65,
    maxCatchMult: 2.2,
    minTimingMult: 0.5,
    maxTimingMult: 2.0,
    minPerfectMult: 0.4,
    maxPerfectMult: 2.2,
    minErrorMult: 0.35,
    maxErrorMult: 1.8,
    minSectorWeight: 0.65,
    maxSectorWeight: 1.35,
    minFlightFloorSec: 0.52,
  },

  // Soglie del contatore anime in carriera (sblocchi cosmetici/contenuti, MAI potere permanente)
  careerSoulThresholds: {
    unlockRelicCronometro: 150,
    unlockRelicEco: 300,
    unlockCharTito: 500,
  },

  // Struttura dei 5 Gironi
  gironi: [
    {
      girone: 1,
      title: 'GIRONE I — CORTILE DI BRACE',
      subtitle: '2 avversari Facili · Riscaldamento nell’arena',
      botDifficulties: ['easy', 'easy'],
      minFlightSec: 0.78,
      isMiniBoss: false,
      isFinalBoss: false,
    },
    {
      girone: 2,
      title: 'GIRONE II — STRADA DI LAVA',
      subtitle: '3 avversari (2 Facili, 1 Medio)',
      botDifficulties: ['easy', 'easy', 'medium'],
      minFlightSec: 0.75,
      isMiniBoss: false,
      isFinalBoss: false,
    },
    {
      girone: 3,
      title: 'GIRONE III — MINI-BOSS DEL CRATERE',
      subtitle: '3 avversari Medi + 1 regola speciale casuale',
      botDifficulties: ['medium', 'medium', 'medium'],
      minFlightSec: 0.72,
      isMiniBoss: true,
      isFinalBoss: false,
    },
    {
      girone: 4,
      title: 'GIRONE IV — FORGIA INFERNALE',
      subtitle: '5 avversari (3 Medi, 2 Difficili)',
      botDifficulties: ['medium', 'medium', 'medium', 'hard', 'hard'],
      minFlightSec: 0.7,
      isMiniBoss: false,
      isFinalBoss: false,
    },
    {
      girone: 5,
      title: 'GIRONE V — TRONO DEL DIAVOLO',
      subtitle: 'BOSS FINALE "Il Diavolo" (5 vite) + 3 avversari Difficili',
      botDifficulties: ['hard', 'hard', 'hard'],
      minFlightSec: 0.68,
      isMiniBoss: false,
      isFinalBoss: true,
      bossName: 'IL DIAVOLO',
      bossLives: 5,
      bossDisturbanceIntervalSec: 20,
    },
  ] as readonly GironeConfig[],
} as const;
