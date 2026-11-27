import { RUN_CONFIG, type MiniBossRuleId } from '../config/runConfig.ts';

export type UpgradeRarity = 'common' | 'rare' | 'curse';

export type ModifierEffectType =
  | 'move_speed_pct'
  | 'catch_radius_pct'
  | 'perfect_window_pct'
  | 'all_timing_windows_pct'
  | 'aim_error_pct'
  | 'max_lives_flat'
  | 'heal_now_flat'
  | 'next_girone_shield'
  | 'start_girone_shield'
  | 'ignore_curve_delay'
  | 'ignore_wind'
  | 'ignore_fog'
  | 'anime_pct'
  | 'anime_girone_double'
  | 'life_loss_amount'
  | 'sector_width_pct'
  | 'ball_initial_speed_pct'
  | 'ball_accel_pct'
  | 'early_grace_ms'
  | 'combo_perfect_shield'
  | 'perfect_spawn_flame_sec'
  | 'truce_slow_hits'
  | 'spare_heart_per_girone'
  | 'perfect_bonus_anime'
  | 'free_foul_per_girone'
  | 'perfect_echo_penalty_pct'
  | 'double_play_per_girone'
  | 'underdog_bot_penalty_pct';

export interface UpgradeEffect {
  type: ModifierEffectType;
  value: number;
  secondaryValue?: number;
}

export interface UpgradeDefinition {
  id: string;
  name: string;
  rarity: UpgradeRarity;
  icon: string;
  description: string;
  /** Solo per maledizioni o reliquie con malus: sintesi chiara del rischio */
  tradeoffNote?: string;
  /** Se presente, va sbloccato tramite obiettivo o soglia anime in carriera */
  unlockRequirementText?: string;
  unlockAchievementId?: string;
  unlockCareerSouls?: number;
  /** Se true vale solo per il girone successivo (es. Scudetto, Scommessa) */
  singleGironeOnly?: boolean;
  effects: readonly UpgradeEffect[];
}

export interface RunCharacterDefinition {
  id: string;
  presetId: number; // Indice in CHARACTER_PRESETS (0..5)
  name: string;
  roleLabel: string;
  perkTitle: string;
  perkDescription: string;
  unlockedByDefault: boolean;
  unlockAchievementId?: string;
  unlockCareerSouls?: number;
  unlockRequirementText: string;
  effects: readonly UpgradeEffect[];
}

export interface MiniBossRuleDefinition {
  id: MiniBossRuleId;
  name: string;
  icon: string;
  description: string;
  shortTag: string;
}

export interface FinalBossDefinition {
  id: string;
  name: string;
  title: string;
  presetId: number;
  lives: number;
  disturbanceIntervalSec: number;
  description: string;
}

export interface AchievementDefinition {
  id: string;
  name: string;
  description: string;
  icon: string;
  rewardLabel?: string;
}

const M = RUN_CONFIG.modifiers;

// ============================================================================
// 8 POTENZIAMENTI NORMALI (COMUNI)
// ============================================================================
export const COMMON_UPGRADES: readonly UpgradeDefinition[] = [
  {
    id: 'piedi_veloci',
    name: 'Piedi veloci',
    rarity: 'common',
    icon: '⚡',
    description: '+15% velocità di movimento nel tuo settore.',
    effects: [{ type: 'move_speed_pct', value: M.piediVelociSpeedPct }],
  },
  {
    id: 'gambe_lunghe',
    name: 'Gambe lunghe',
    rarity: 'common',
    icon: '🦵',
    description: '+20% raggio di presa intorno alla palla.',
    effects: [{ type: 'catch_radius_pct', value: M.gambeLungheCatchPct }],
  },
  {
    id: 'occhio_di_falco',
    name: 'Occhio di falco',
    rarity: 'common',
    icon: '🦅',
    description: '+20% finestra per il colpo Perfetto.',
    effects: [{ type: 'perfect_window_pct', value: M.occhioDiFalcoPerfectPct }],
  },
  {
    id: 'cuore_di_fuoco',
    name: 'Cuore di fuoco',
    rarity: 'common',
    icon: '🔥',
    description: '+1 vita massima e recuperi subito +1 vita.',
    effects: [
      { type: 'max_lives_flat', value: 1 },
      { type: 'heal_now_flat', value: 1 },
    ],
  },
  {
    id: 'riflessi',
    name: 'Riflessi',
    rarity: 'common',
    icon: '⏱',
    description: '+15% a tutte le finestre di tempismo.',
    effects: [{ type: 'all_timing_windows_pct', value: M.riflessiTimingPct }],
  },
  {
    id: 'mira_stabile',
    name: 'Mira stabile',
    rarity: 'common',
    icon: '🎯',
    description: '-15% raggio di errore del mirino.',
    effects: [{ type: 'aim_error_pct', value: M.miraStabileErrorPct }],
  },
  {
    id: 'taglio_fine',
    name: 'Taglio fine',
    rarity: 'common',
    icon: '🌀',
    description: 'Le palle curve non dimezzano il preavviso dell’indicatore.',
    effects: [{ type: 'ignore_curve_delay', value: 1 }],
  },
  {
    id: 'scudetto',
    name: 'Scudetto',
    rarity: 'common',
    icon: '🛡',
    description: 'Inizi il prossimo girone con 1 Scudo attivo.',
    singleGironeOnly: true,
    effects: [{ type: 'next_girone_shield', value: 1 }],
  },
];

// ============================================================================
// 15 RELIQUIE (RARE — MASSIMO 4 CONTEMPORANEAMENTE)
// ============================================================================
export const RARE_RELICS: readonly UpgradeDefinition[] = [
  {
    id: 'corno_doro',
    name: "Corno d'oro",
    rarity: 'rare',
    icon: '📯',
    description: 'Ogni 3 Perfetti di fila ottieni 1 Scudo (max 1 attivo).',
    effects: [{ type: 'combo_perfect_shield', value: M.cornoDoroStreak }],
  },
  {
    id: 'scarpini_di_brace',
    name: 'Scarpini di brace',
    rarity: 'rare',
    icon: '🥾',
    description: 'Dopo un Perfetto, lascia una zona Fiamma (6s) nel settore colpito.',
    effects: [{ type: 'perfect_spawn_flame_sec', value: M.scarpiniDiBraceFlameSec }],
  },
  {
    id: 'tregua',
    name: 'Tregua',
    rarity: 'rare',
    icon: '🕊',
    description: 'Dopo una vita persa, le prossime 3 palle sono 15% più lente.',
    effects: [
      {
        type: 'truce_slow_hits',
        value: M.treguaSlowHits,
        secondaryValue: M.treguaSlowPct,
      },
    ],
  },
  {
    id: 'cuore_di_riserva',
    name: 'Cuore di riserva',
    rarity: 'rare',
    icon: '❤',
    description: 'Una volta a girone, la prima vita persa viene recuperata a fine girone.',
    effects: [{ type: 'spare_heart_per_girone', value: 1 }],
  },
  {
    id: 'calamita',
    name: 'Calamita',
    rarity: 'rare',
    icon: '🧲',
    description: '+40% raggio di presa, ma -20% finestra Perfetto.',
    tradeoffNote: '-20% finestra Perfetto',
    effects: [
      { type: 'catch_radius_pct', value: M.calamitaCatchPct },
      { type: 'perfect_window_pct', value: M.calamitaPerfectPct },
    ],
  },
  {
    id: 'cronometro',
    name: 'Cronometro',
    rarity: 'rare',
    icon: '⌚',
    description: 'Ogni colpo Perfetto ti regala +1 anima extra.',
    unlockCareerSouls: RUN_CONFIG.careerSoulThresholds.unlockRelicCronometro,
    unlockRequirementText: `Accumula ${RUN_CONFIG.careerSoulThresholds.unlockRelicCronometro} anime in totale`,
    effects: [{ type: 'perfect_bonus_anime', value: M.cronometroBonusAnime }],
  },
  {
    id: 'muro_di_ghisa',
    name: 'Muro di ghisa',
    rarity: 'rare',
    icon: '🧱',
    description: 'Calci leggermente in anticipo (fino a 80 ms prima di Normale) non sono "Troppo presto".',
    effects: [{ type: 'early_grace_ms', value: M.muroDiGhisaEarlyGraceMs }],
  },
  {
    id: 'moneta_storta',
    name: 'Moneta storta',
    rarity: 'rare',
    icon: '🪙',
    description: 'Il primo fallo di tiro del girone costa 0 vite.',
    effects: [{ type: 'free_foul_per_girone', value: 1 }],
  },
  {
    id: 'eco',
    name: 'Eco',
    rarity: 'rare',
    icon: '🔊',
    description: 'Dopo un Perfetto, l’avversario colpito ha -10% finestre sul colpo successivo.',
    unlockCareerSouls: RUN_CONFIG.careerSoulThresholds.unlockRelicEco,
    unlockRequirementText: `Accumula ${RUN_CONFIG.careerSoulThresholds.unlockRelicEco} anime in totale`,
    effects: [{ type: 'perfect_echo_penalty_pct', value: M.ecoTargetWindowPenaltyPct }],
  },
  {
    id: 'ombrello',
    name: 'Ombrello',
    rarity: 'rare',
    icon: '☂',
    description: 'Il disturbo Vento non sposta le palle in arrivo nel tuo settore.',
    effects: [{ type: 'ignore_wind', value: 1 }],
  },
  {
    id: 'occhiali_da_sole',
    name: 'Occhiali da sole',
    rarity: 'rare',
    icon: '🕶',
    description: 'La Nebbia non nasconde l’indicatore di caduta per te.',
    effects: [{ type: 'ignore_fog', value: 1 }],
  },
  {
    id: 'magnete_danime',
    name: "Magnete d'anime",
    rarity: 'rare',
    icon: '👻',
    description: '+25% anime guadagnate, ma -1 vita massima.',
    tradeoffNote: '-1 vita massima',
    effects: [
      { type: 'anime_pct', value: M.magneteAnimePct },
      { type: 'max_lives_flat', value: M.magneteMaxLivesDelta },
    ],
  },
  {
    id: 'fretta',
    name: 'Fretta',
    rarity: 'rare',
    icon: '💨',
    description: '+20% velocità movimento, ma la palla accelera 25% più rapida.',
    tradeoffNote: 'Palla accelera +25%',
    effects: [
      { type: 'move_speed_pct', value: M.frettaSpeedPct },
      { type: 'ball_accel_pct', value: M.frettaAccelPct },
    ],
  },
  {
    id: 'doppio_gioco',
    name: 'Doppio gioco',
    rarity: 'rare',
    icon: '🃏',
    description: 'Una volta a girone, un tuo colpo Buono vale come Perfetto.',
    unlockAchievementId: 'ten_perfects_row',
    unlockRequirementText: 'Obiettivo: 10 Perfetti di fila',
    effects: [{ type: 'double_play_per_girone', value: 1 }],
  },
  {
    id: 'fiato_sul_collo',
    name: 'Fiato sul collo',
    rarity: 'rare',
    icon: '😤',
    description: 'I bot hanno -10% precisione quando hai meno vite di loro.',
    effects: [{ type: 'underdog_bot_penalty_pct', value: M.fiatoSulColloBotPenaltyPct }],
  },
];

// ============================================================================
// 3 MALEDIZIONI (SEMPRE ETICHETTATE CHIARAMENTE COME MALEDIZIONE)
// ============================================================================
export const CURSE_UPGRADES: readonly UpgradeDefinition[] = [
  {
    id: 'palla_pesante',
    name: 'Palla pesante',
    rarity: 'curse',
    icon: '☄',
    description: '+1 vita massima, ma la palla parte 15% più veloce.',
    tradeoffNote: 'MALEDIZIONE: palla +15% più veloce',
    effects: [
      { type: 'max_lives_flat', value: 1 },
      { type: 'ball_initial_speed_pct', value: M.pallaPesanteInitialSpeedPct },
    ],
  },
  {
    id: 'scommessa',
    name: 'Scommessa',
    rarity: 'curse',
    icon: '🎲',
    description: 'Anime raddoppiate nel prossimo girone, ma ogni vita persa ne toglie 2.',
    tradeoffNote: 'MALEDIZIONE: -2 vite a ogni errore',
    singleGironeOnly: true,
    effects: [
      { type: 'anime_girone_double', value: M.scommessaAnimeMultiplier },
      { type: 'life_loss_amount', value: M.scommessaLifeLossAmount },
    ],
  },
  {
    id: 'settore_stretto',
    name: 'Settore stretto',
    rarity: 'curse',
    icon: '📐',
    description: '+30% anime guadagnate, ma il tuo settore è 10% più piccolo.',
    tradeoffNote: 'MALEDIZIONE: settore -10%',
    effects: [
      { type: 'anime_pct', value: M.settoreStrettoAnimePct },
      { type: 'sector_width_pct', value: M.settoreStrettoWidthPct },
    ],
  },
];

export const ALL_UPGRADES: readonly UpgradeDefinition[] = [
  ...COMMON_UPGRADES,
  ...RARE_RELICS,
  ...CURSE_UPGRADES,
];

export const UPGRADE_BY_ID: Readonly<Record<string, UpgradeDefinition>> = Object.fromEntries(
  ALL_UPGRADES.map((u) => [u.id, u])
);

// ============================================================================
// 6 PERSONAGGI DI STRADA (3 SBLOCCATI, 3 SBLOCCABILI)
// ============================================================================
export const RUN_CHARACTERS: readonly RunCharacterDefinition[] = [
  {
    id: 'nina',
    presetId: 5,
    name: 'NINA',
    roleLabel: 'Scattista',
    perkTitle: 'Passo rapido',
    perkDescription: '+10% velocità di movimento nel settore.',
    unlockedByDefault: true,
    unlockRequirementText: 'Disponibile dall’inizio',
    effects: [{ type: 'move_speed_pct', value: M.ninaSpeedPct }],
  },
  {
    id: 'rocco',
    presetId: 0,
    name: 'ROCCO',
    roleLabel: 'Centrocampista',
    perkTitle: 'Allungo di strada',
    perkDescription: '+10% raggio di presa sulla palla.',
    unlockedByDefault: true,
    unlockRequirementText: 'Disponibile dall’inizio',
    effects: [{ type: 'catch_radius_pct', value: M.roccoCatchPct }],
  },
  {
    id: 'kira',
    presetId: 2,
    name: 'KIRA',
    roleLabel: 'Precisione',
    perkTitle: 'Colpo pulito',
    perkDescription: '+10% finestra per il colpo Perfetto.',
    unlockedByDefault: true,
    unlockRequirementText: 'Disponibile dall’inizio',
    effects: [{ type: 'perfect_window_pct', value: M.kiraPerfectPct }],
  },
  {
    id: 'bruno',
    presetId: 3,
    name: 'BRUNO',
    roleLabel: 'Difensore',
    perkTitle: 'Guardia ferrea',
    perkDescription: 'Inizia ogni girone con 1 Scudo attivo.',
    unlockedByDefault: false,
    unlockAchievementId: 'finish_one_run',
    unlockRequirementText: 'Finisci una run (anche senza vincere)',
    effects: [{ type: 'start_girone_shield', value: 1 }],
  },
  {
    id: 'tito',
    presetId: 1,
    name: 'TITO',
    roleLabel: 'Raccoglitore',
    perkTitle: 'Fiuto d’anime',
    perkDescription: '+15% anime guadagnate a fine girone.',
    unlockedByDefault: false,
    unlockAchievementId: 'career_500_souls',
    unlockCareerSouls: RUN_CONFIG.careerSoulThresholds.unlockCharTito,
    unlockRequirementText: 'Accumula 500 anime in totale',
    effects: [{ type: 'anime_pct', value: M.titoAnimePct }],
  },
  {
    id: 'dante',
    presetId: 4,
    name: 'DANTE',
    roleLabel: 'Tattico',
    perkTitle: 'Sguardo saldo',
    perkDescription: 'Le palle curve mantengono il preavviso normale.',
    unlockedByDefault: false,
    unlockAchievementId: 'defeat_devil',
    unlockRequirementText: 'Sconfiggi il Diavolo (vinci una run)',
    effects: [{ type: 'ignore_curve_delay', value: 1 }],
  },
];

export const RUN_CHARACTER_BY_ID: Readonly<Record<string, RunCharacterDefinition>> =
  Object.fromEntries(RUN_CHARACTERS.map((c) => [c.id, c]));

// ============================================================================
// 3 REGOLE MINI-BOSS (GIRONE 3) E BOSS FINALE (GIRONE 5)
// ============================================================================
export const MINI_BOSS_RULES: readonly MiniBossRuleDefinition[] = [
  {
    id: 'dense_fog',
    name: 'Nebbia fitta',
    icon: '🌫',
    shortTag: 'NEBBIA FITTA',
    description: 'L’indicatore di caduta appare solo negli ultimi 0,5 secondi di volo.',
  },
  {
    id: 'home_flames',
    name: 'Fiamme di casa',
    icon: '🔥',
    shortTag: 'FIAMME DI CASA',
    description: 'Ogni 10 secondi compare una zona Fiamma in un punto casuale dell’arena.',
  },
  {
    id: 'double_ball_forever',
    name: 'Doppietta',
    icon: '⚽',
    shortTag: 'DOPPIETTA',
    description: 'Dal 5° scambio in poi la doppia palla resta sempre attiva.',
  },
];

export const MINI_BOSS_RULE_BY_ID: Readonly<Record<MiniBossRuleId, MiniBossRuleDefinition>> =
  Object.fromEntries(MINI_BOSS_RULES.map((r) => [r.id, r])) as Record<
    MiniBossRuleId,
    MiniBossRuleDefinition
  >;

export const FINAL_BOSS_DATA: FinalBossDefinition = {
  id: 'il_diavolo',
  name: 'IL DIAVOLO',
  title: 'Signore del Cratere',
  presetId: 4, // Grafica dedicata con aura e corna boss nel renderer
  lives: RUN_CONFIG.bossRules.devilLives,
  disturbanceIntervalSec: RUN_CONFIG.bossRules.devilDisturbanceIntervalSec,
  description:
    'Affronta Il Diavolo (5 vite) insieme a 3 avversari Difficili. Ogni 20 secondi lancia un disturbo casuale (Vento, Fiamma, Nebbia o Rimbalzo) rispettando le regole di sicurezza.',
};

// ============================================================================
// 12 OBIETTIVI DI CARRIERA (NESSUN POTERE PERMANENTE, SOLO SBLOCCHI)
// ============================================================================
export const RUN_ACHIEVEMENTS: readonly AchievementDefinition[] = [
  {
    id: 'finish_one_run',
    name: 'Battesimo di brace',
    description: 'Completa una run (vittoria o sconfitta).',
    icon: '🏁',
    rewardLabel: 'Sblocca BRUNO',
  },
  {
    id: 'defeat_devil',
    name: 'Oltre il vulcano',
    description: 'Sconfiggi Il Diavolo nel Girone 5.',
    icon: '👑',
    rewardLabel: 'Sblocca DANTE',
  },
  {
    id: 'ten_perfects_row',
    name: 'Ritmo perfetto',
    description: 'Metti a segno 10 colpi Perfetti di fila.',
    icon: '✨',
    rewardLabel: 'Sblocca reliquia Doppio gioco',
  },
  {
    id: 'flawless_girone',
    name: 'Intoccabile',
    description: 'Vinci un girone senza perdere nemmeno una vita.',
    icon: '🛡',
  },
  {
    id: 'career_500_souls',
    name: 'Custode di anime',
    description: 'Accumula 500 anime in totale in carriera.',
    icon: '👻',
    rewardLabel: 'Sblocca TITO',
  },
  {
    id: 'win_with_4_relics',
    name: 'Collezionista',
    description: 'Vinci una run portando 4 reliquie contemporaneamente.',
    icon: '🎒',
  },
  {
    id: 'win_daily_run',
    name: 'Campione del giorno',
    description: 'Vinci la Run del giorno.',
    icon: '📅',
  },
  {
    id: 'win_with_curse',
    name: 'Sfida alla sorte',
    description: 'Vinci una run con almeno una Maledizione attiva.',
    icon: '☄',
  },
  {
    id: 'beat_mini_boss',
    name: 'Domatore di regole',
    description: 'Supera il Mini-Boss del Girone 3.',
    icon: '⚔',
  },
  {
    id: 'speed_girone',
    name: 'Lampo in arena',
    description: 'Vinci un girone in meno di 60 secondi.',
    icon: '⚡',
  },
  {
    id: 'shop_regular',
    name: 'Cliente abituale',
    description: 'Acquista almeno 5 potenziamenti nei negozi in carriera.',
    icon: '🛒',
  },
  {
    id: 'three_victories',
    name: 'Leggenda di strada',
    description: 'Vinci 3 run complete in totale.',
    icon: '🏆',
  },
];
