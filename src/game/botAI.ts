import { GAME_CONFIG, type BotDifficulty } from '../config/gameConfig.ts';
import { getEffectiveLanding } from './ballPath.ts';
import { clampToSector, polarToCartesian, shortestAngleDiff } from './gameLogic.ts';
import type { BallFlight, CurveType, DevilPowerType, PlayerState, Sector, Vec2 } from './types.ts';

export interface BotPlan {
  targetPlayerId: string;
  reactAtMs: number;
  perceivedLanding: Vec2;
  scheduledKickMs: number;
  willFail: boolean;
  curve: CurveType;
  chosenTargetId: string | null;
  aimPoint: Vec2;
  executed: boolean;
}

/**
 * Sceglie un punto di mira libero dentro il settore dell'avversario in base alla difficoltà:
 * - Facile: punto casuale valido nel settore di un avversario casuale
 * - Medio: punto verso il settore dell'avversario con meno vite
 * - Difficile: angolo/bordo del settore nemico più lontano dalla posizione attuale del nemico
 */
export function chooseBotAimPoint(params: {
  botId: string;
  difficulty: BotDifficulty;
  chosenTargetId: string | null;
  players: PlayerState[];
  sectors: Sector[];
  rng?: () => number;
}): Vec2 {
  const rng = params.rng ?? Math.random;
  const targetSector =
    params.sectors.find((s) => s.playerId === params.chosenTargetId) ??
    params.sectors.find((s) => s.playerId !== params.botId);

  if (!targetSector) {
    return { x: 0, y: 0 };
  }

  const minR = GAME_CONFIG.arena.neutralZoneRadius + 0.14;
  const maxR = 0.88;
  const safeHalfSweep = Math.max(0.06, targetSector.halfSweep * 0.72);

  if (params.difficulty === 'easy') {
    const angle = targetSector.centerAngle + (rng() * 2 - 1) * safeHalfSweep * 0.75;
    const radius = minR + rng() * (maxR - minR);
    return clampToSector(polarToCartesian(angle, radius), targetSector);
  }

  if (params.difficulty === 'medium') {
    const angle = targetSector.centerAngle + (rng() * 2 - 1) * safeHalfSweep * 0.85;
    const radius = minR + 0.1 + rng() * (maxR - minR - 0.1);
    return clampToSector(polarToCartesian(angle, radius), targetSector);
  }

  // Difficile: valuta 4 angoli interni del settore bersaglio e sceglie il più lontano dalla pos attuale dell'avversario!
  const targetPlayer = params.players.find((p) => p.id === targetSector.playerId);
  const enemyPos: Vec2 = targetPlayer
    ? targetPlayer.pos
    : polarToCartesian(targetSector.centerAngle, GAME_CONFIG.arena.playerOrbitRadius);

  const cornerAngles = [
    targetSector.centerAngle - safeHalfSweep,
    targetSector.centerAngle + safeHalfSweep,
  ];
  const cornerRadii = [minR + 0.04, maxR];

  let bestPoint = polarToCartesian(targetSector.centerAngle, 0.7);
  let bestDist = -1;

  for (const ang of cornerAngles) {
    for (const rad of cornerRadii) {
      const candidate = clampToSector(polarToCartesian(ang, rad), targetSector);
      // Aggiunge una lieve variazione perché il bot non sia roboticamente identico
      const dist = Math.hypot(candidate.x - enemyPos.x, candidate.y - enemyPos.y) + rng() * 0.06;
      if (dist > bestDist) {
        bestDist = dist;
        bestPoint = candidate;
      }
    }
  }

  return bestPoint;
}

/**
 * Pianifica la risposta di un bot alla palla in arrivo nel proprio settore (GDD §6 + Movimento & Mira libera).
 * I bot non usano informazioni nascoste:
 * - iniziano a muoversi solo dopo il proprio tempo di reazione (e dopo la comparsa dell'indicatore su curva!)
 * - con Nebbia percepiscono un punto di atterraggio impreciso e sbagliano più facilmente
 */
export function planBotResponse(params: {
  bot: PlayerState;
  flight: BallFlight;
  difficulty: BotDifficulty;
  players: PlayerState[];
  sectors: Sector[];
  isFogActive: boolean;
  precisionPenalty?: number;
  echoWindowPenalty?: number;
  rng?: () => number;
}): BotPlan {
  const rng = params.rng ?? Math.random;
  const profile = GAME_CONFIG.bots[params.difficulty];
  const penaltyScale =
    1 + Math.max(0, params.precisionPenalty ?? 0) + Math.abs(params.echoWindowPenalty ?? 0);

  const landingMs = params.flight.startMs + params.flight.durationMs;
  const trueLanding = getEffectiveLanding(params.flight);

  // Istante di reazione: su palla curva l'indicatore compare a metà volo (nessuna info nascosta!)
  const indicatorAppearMs =
    params.flight.curve !== 'straight'
      ? params.flight.startMs + params.flight.durationMs * GAME_CONFIG.ball.curveIndicatorDelayRatio
      : params.flight.startMs;
  // Con Nebbia il bot reagisce basandosi solo sull'arco visivo (ritardo + imprecisione percepita)
  const fogReactionExtra = params.isFogActive ? 110 : 0;
  const reactAtMs = Math.min(
    landingMs - 140,
    indicatorAppearMs + profile.reactionMs + fogReactionExtra
  );

  // Punto percepito dal bot verso cui correre (impreciso con Nebbia, esatto altrimenti entro un micro-margine)
  const perceptionJitter = params.isFogActive
    ? 0.16 * (profile.fogPenaltyMultiplier / 1.5)
    : params.difficulty === 'easy'
    ? 0.055
    : params.difficulty === 'medium'
    ? 0.03
    : 0.012;
  const jitterAngle = rng() * Math.PI * 2;
  const jitterDist = rng() * perceptionJitter * penaltyScale;
  const perceivedLanding: Vec2 = {
    x: trueLanding.x + Math.cos(jitterAngle) * jitterDist,
    y: trueLanding.y + Math.sin(jitterAngle) * jitterDist,
  };

  // Penalità Nebbia e palla curva (riducono la precisione del bot come per gli umani)
  const fogMult = params.isFogActive ? profile.fogPenaltyMultiplier : 1.0;
  const curvePenalty = params.flight.curve !== 'straight' ? 1.25 : 1.0;
  const effectiveFailChance = Math.min(
    0.65,
    profile.failChance * fogMult * curvePenalty * penaltyScale
  );
  const willFail = rng() < effectiveFailChance;

  const reactionStress = params.flight.durationMs < profile.reactionMs * 2.2 ? 1.25 : 1.0;

  let timingOffsetMs: number;
  if (willFail) {
    const sign = rng() < 0.5 ? -1 : 1;
    timingOffsetMs = sign * (GAME_CONFIG.timing.normalMs + 55 + rng() * 90);
  } else {
    const gaussianApprox = rng() + rng() - 1;
    timingOffsetMs =
      gaussianApprox * profile.timingErrorMs * fogMult * curvePenalty * reactionStress * penaltyScale;
  }

  let curve: CurveType = 'straight';
  if (rng() < profile.curveChance) {
    curve = rng() < 0.5 ? 'left' : 'right';
  }

  const chosenTargetId = chooseBotTarget(
    params.bot.id,
    params.difficulty,
    params.players,
    params.sectors,
    rng
  );

  const aimPoint = chooseBotAimPoint({
    botId: params.bot.id,
    difficulty: params.difficulty,
    chosenTargetId,
    players: params.players,
    sectors: params.sectors,
    rng,
  });

  return {
    targetPlayerId: params.bot.id,
    reactAtMs,
    perceivedLanding,
    scheduledKickMs: landingMs + timingOffsetMs,
    willFail,
    curve,
    chosenTargetId,
    aimPoint,
    executed: false,
  };
}

export function chooseBotTarget(
  botId: string,
  difficulty: BotDifficulty,
  players: PlayerState[],
  sectors: Sector[],
  rng: () => number = Math.random
): string | null {
  const aliveOthers = players.filter((p) => p.isAlive && p.id !== botId);
  if (aliveOthers.length === 0) return null;

  const profile = GAME_CONFIG.bots[difficulty];

  if (profile.targetStrategy === 'random') {
    return aliveOthers[Math.floor(rng() * aliveOthers.length)].id;
  }

  if (profile.targetStrategy === 'low_lives') {
    if (rng() < 0.75) {
      const minLives = Math.min(...aliveOthers.map((p) => p.lives));
      const vulnerable = aliveOthers.filter((p) => p.lives === minLives);
      return vulnerable[Math.floor(rng() * vulnerable.length)].id;
    }
    return aliveOthers[Math.floor(rng() * aliveOthers.length)].id;
  }

  // Difficile: mira ai settori più vulnerabili o dove l'avversario è decentrato
  const botSector = sectors.find((s) => s.playerId === botId);
  const scored = aliveOthers.map((p) => {
    const pSector = sectors.find((s) => s.playerId === p.id);
    const angleDist =
      botSector && pSector
        ? Math.abs(shortestAngleDiff(botSector.centerAngle, pSector.centerAngle))
        : Math.PI;
    const adjacencyBonus = Math.abs(Math.PI - angleDist) * 0.6;
    const lowLifeBonus = (p.maxLives - p.lives) * 0.9;
    const noShieldBonus = p.hasShield ? -0.7 : 0.4;
    const jitter = rng() * 0.5;
    return { id: p.id, score: adjacencyBonus + lowLifeBonus + noShieldBonus + jitter };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0].id;
}

/**
 * Scelta casuale del disturbo per i bot-diavoletti (GDD §4).
 */
export function chooseBotDevilPower(rng: () => number = Math.random): DevilPowerType {
  const powers: DevilPowerType[] = ['wind', 'flame', 'fog', 'bounce'];
  return powers[Math.floor(rng() * powers.length)];
}
