import { RUN_CONFIG } from '../config/runConfig.ts';
import {
  RUN_CHARACTER_BY_ID,
  UPGRADE_BY_ID,
  type UpgradeEffect,
} from './relicsData.ts';

/**
 * Parametri finali calcolati dalla pipeline dei modificatori per un girone della Run.
 * REGOLA DI COMBINAZIONE DICHIARATA:
 * I modificatori percentuali che agiscono sullo stesso parametro SI SOMMANO (additivi),
 * non si moltiplicano (es. +15% e +20% velocità => +35%, ossia 1.35x).
 */
export interface ComputedRunModifiers {
  // Moltiplicatori fisici / tempismo / mira
  moveSpeedMult: number;
  catchRadiusMult: number;
  perfectWindowMult: number;
  allTimingWindowMult: number;
  aimErrorRadiusMult: number;
  sectorWidthWeight: number;

  // Velocità e accelerazione palla
  ballInitialSpeedMult: number; // >1 = palla più veloce (durata volo divisa per questo valore)
  ballAccelerationMult: number; // >1 = accelera più velocemente a ogni scambio

  // Immunità / modifiche visive
  ignoreCurveDelay: boolean;
  ignoreWind: boolean;
  ignoreFog: boolean;

  // Finestra anticipo extra (Muro di ghisa)
  earlyGraceMs: number;

  // Vite e scudo
  startGironeShield: boolean;
  lifeLossAmount: number; // 1 normale, 2 con Scommessa

  // Anime
  animePctBonus: number; // additivo, es. +0.25 + 0.15 = +0.40
  animeGironeMultiplier: number; // 2 con Scommessa, altrimenti 1
  perfectBonusAnime: number; // +1 per Perfetto con Cronometro

  // Effetti ad evento durante il girone
  comboPerfectShieldEvery: number; // 0 = disattivo, 3 = Corno d'oro
  perfectSpawnFlameSec: number; // 0 = disattivo, 6 = Scarpini di brace
  truceSlowHits: number; // 0 = disattivo, 3 = Tregua
  truceSlowPct: number; // 0.15 con Tregua
  spareHeartPerGirone: number; // 1 = Cuore di riserva
  freeFoulPerGirone: number; // 1 = Moneta storta
  perfectEchoPenaltyPct: number; // -0.10 = Eco
  doublePlayPerGirone: number; // 1 = Doppio gioco
  underdogBotPenaltyPct: number; // 0.10 = Fiato sul collo
}

export interface ModifierPipelineInput {
  characterId: string;
  commonUpgradeIds: readonly string[];
  relicIds: readonly string[];
  curseIds: readonly string[];
  /** Potenziamenti/maledizioni attivi solo per il girone imminente (es. Scudetto, Scommessa) */
  nextGironeTemporaryIds?: readonly string[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function collectAllEffects(input: ModifierPipelineInput): UpgradeEffect[] {
  const effects: UpgradeEffect[] = [];

  const charDef = RUN_CHARACTER_BY_ID[input.characterId];
  if (charDef) {
    effects.push(...charDef.effects);
  }

  const allIds = [
    ...input.commonUpgradeIds,
    ...input.relicIds,
    ...input.curseIds,
    ...(input.nextGironeTemporaryIds ?? []),
  ];

  for (const id of allIds) {
    const def = UPGRADE_BY_ID[id];
    if (def) {
      effects.push(...def.effects);
    }
  }

  return effects;
}

/**
 * Calcola tutti i modificatori aggregati applicando la regola additiva alle percentuali.
 */
export function computeRunModifiers(input: ModifierPipelineInput): ComputedRunModifiers {
  const effects = collectAllEffects(input);

  // Accumulatori additivi per percentuali (partono da 0 -> moltiplicatore = 1 + pct)
  let moveSpeedPct = 0;
  let catchRadiusPct = 0;
  let perfectWindowPct = 0;
  let allTimingPct = 0;
  let aimErrorPct = 0;
  let sectorWidthPct = 0;
  let ballInitialSpeedPct = 0;
  let ballAccelPct = 0;
  let animePctBonus = 0;

  let ignoreCurveDelay = false;
  let ignoreWind = false;
  let ignoreFog = false;

  let earlyGraceMs = 0;
  let startGironeShield = false;
  let lifeLossAmount = 1;
  let animeGironeMultiplier = 1;
  let perfectBonusAnime = 0;

  let comboPerfectShieldEvery = 0;
  let perfectSpawnFlameSec = 0;
  let truceSlowHits = 0;
  let truceSlowPct = 0;
  let spareHeartPerGirone = 0;
  let freeFoulPerGirone = 0;
  let perfectEchoPenaltyPct = 0;
  let doublePlayPerGirone = 0;
  let underdogBotPenaltyPct = 0;

  for (const ef of effects) {
    switch (ef.type) {
      case 'move_speed_pct':
        moveSpeedPct += ef.value;
        break;
      case 'catch_radius_pct':
        catchRadiusPct += ef.value;
        break;
      case 'perfect_window_pct':
        perfectWindowPct += ef.value;
        break;
      case 'all_timing_windows_pct':
        allTimingPct += ef.value;
        break;
      case 'aim_error_pct':
        aimErrorPct += ef.value;
        break;
      case 'sector_width_pct':
        sectorWidthPct += ef.value;
        break;
      case 'ball_initial_speed_pct':
        ballInitialSpeedPct += ef.value;
        break;
      case 'ball_accel_pct':
        ballAccelPct += ef.value;
        break;
      case 'anime_pct':
        animePctBonus += ef.value;
        break;
      case 'anime_girone_double':
        animeGironeMultiplier *= ef.value;
        break;
      case 'life_loss_amount':
        lifeLossAmount = Math.max(lifeLossAmount, ef.value);
        break;
      case 'ignore_curve_delay':
        if (ef.value > 0) ignoreCurveDelay = true;
        break;
      case 'ignore_wind':
        if (ef.value > 0) ignoreWind = true;
        break;
      case 'ignore_fog':
        if (ef.value > 0) ignoreFog = true;
        break;
      case 'early_grace_ms':
        earlyGraceMs += ef.value;
        break;
      case 'next_girone_shield':
      case 'start_girone_shield':
        if (ef.value > 0) startGironeShield = true;
        break;
      case 'combo_perfect_shield':
        comboPerfectShieldEvery =
          comboPerfectShieldEvery === 0
            ? ef.value
            : Math.min(comboPerfectShieldEvery, ef.value);
        break;
      case 'perfect_spawn_flame_sec':
        perfectSpawnFlameSec = Math.max(perfectSpawnFlameSec, ef.value);
        break;
      case 'truce_slow_hits':
        truceSlowHits += ef.value;
        truceSlowPct = Math.max(truceSlowPct, ef.secondaryValue ?? RUN_CONFIG.modifiers.treguaSlowPct);
        break;
      case 'spare_heart_per_girone':
        spareHeartPerGirone += ef.value;
        break;
      case 'perfect_bonus_anime':
        perfectBonusAnime += ef.value;
        break;
      case 'free_foul_per_girone':
        freeFoulPerGirone += ef.value;
        break;
      case 'perfect_echo_penalty_pct':
        perfectEchoPenaltyPct += ef.value;
        break;
      case 'double_play_per_girone':
        doublePlayPerGirone += ef.value;
        break;
      case 'underdog_bot_penalty_pct':
        underdogBotPenaltyPct += ef.value;
        break;
      case 'max_lives_flat':
      case 'heal_now_flat':
        // Gestiti immediatamente sullo stato vite della run quando si applica il potenziamento
        break;
    }
  }

  const C = RUN_CONFIG.clamps;

  return {
    moveSpeedMult: clamp(1 + moveSpeedPct, C.minSpeedMult, C.maxSpeedMult),
    catchRadiusMult: clamp(1 + catchRadiusPct, C.minCatchMult, C.maxCatchMult),
    perfectWindowMult: clamp(1 + perfectWindowPct, C.minPerfectMult, C.maxPerfectMult),
    allTimingWindowMult: clamp(1 + allTimingPct, C.minTimingMult, C.maxTimingMult),
    aimErrorRadiusMult: clamp(1 + aimErrorPct, C.minErrorMult, C.maxErrorMult),
    sectorWidthWeight: clamp(1 + sectorWidthPct, C.minSectorWeight, C.maxSectorWeight),
    ballInitialSpeedMult: clamp(1 + ballInitialSpeedPct, 0.75, 1.6),
    ballAccelerationMult: clamp(1 + ballAccelPct, 0.75, 1.8),
    ignoreCurveDelay,
    ignoreWind,
    ignoreFog,
    earlyGraceMs: Math.max(0, earlyGraceMs),
    startGironeShield,
    lifeLossAmount,
    animePctBonus: Math.max(0, animePctBonus),
    animeGironeMultiplier,
    perfectBonusAnime,
    comboPerfectShieldEvery,
    perfectSpawnFlameSec,
    truceSlowHits,
    truceSlowPct,
    spareHeartPerGirone,
    freeFoulPerGirone,
    perfectEchoPenaltyPct: clamp(perfectEchoPenaltyPct, -0.35, 0),
    doublePlayPerGirone,
    underdogBotPenaltyPct: clamp(underdogBotPenaltyPct, 0, 0.35),
  };
}
