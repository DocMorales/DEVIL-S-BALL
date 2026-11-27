import { GAME_CONFIG } from '../config/gameConfig.ts';
import type { BallFlight, Vec2 } from './types.ts';

export interface EvaluatedBall {
  ground: Vec2; // Posizione a terra normalizzata (-1..1+)
  heightPx: number; // Altezza in px logici sopra il terreno
  progress: number; // 0..1
  remainingMs: number;
  indicatorVisible: boolean;
  indicatorProgress: number; // 0..1 da quando l'indicatore appare fino all'atterraggio
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function vecLength(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

/**
 * Calcola la posizione deterministica della palla in un dato istante (uguale per tutti i dispositivi, GDD §3.2 & §14).
 */
export interface BallIndicatorOptions {
  ignoreCurveDelay?: boolean;
  ignoreFog?: boolean;
  denseFogLastMs?: number;
}

export function evaluateBallPosition(
  flight: BallFlight,
  nowMs: number,
  isFogActive: boolean = false,
  options?: BallIndicatorOptions
): EvaluatedBall {
  const elapsed = nowMs - flight.startMs;
  const rawProgress = flight.durationMs > 0 ? elapsed / flight.durationMs : 1;
  const t = clamp(rawProgress, 0, 1);
  const remainingMs = Math.max(0, flight.startMs + flight.durationMs - nowMs);

  // Punto di destinazione effettivo (include eventuale spostamento Vento)
  const target: Vec2 = flight.windShift
    ? { x: flight.to.x + flight.windShift.x, y: flight.to.y + flight.windShift.y }
    : flight.to;

  let ground: Vec2;

  if (flight.bounceWaypoint) {
    // Traiettoria spezzata in due segmenti: da `from` a `bounceWaypoint` (t 0..0.5), poi verso `target` (t 0.5..1)
    if (t <= 0.5) {
      const segT = t * 2;
      ground = {
        x: lerp(flight.from.x, flight.bounceWaypoint.x, segT),
        y: lerp(flight.from.y, flight.bounceWaypoint.y, segT),
      };
    } else {
      const segT = (t - 0.5) * 2;
      ground = {
        x: lerp(flight.bounceWaypoint.x, target.x, segT),
        y: lerp(flight.bounceWaypoint.y, target.y, segT),
      };
    }
  } else {
    // Traiettoria diretta o con effetto curva (curva di Bézier quadratica sul piano)
    const dx = target.x - flight.from.x;
    const dy = target.y - flight.from.y;
    const dist = Math.hypot(dx, dy);

    let ctrlX = (flight.from.x + target.x) * 0.5;
    let ctrlY = (flight.from.y + target.y) * 0.5;

    if (flight.curve !== 'straight' && dist > 0.001) {
      // Perpendicolare unitaria
      const perpX = -dy / dist;
      const perpY = dx / dist;
      const sign = flight.curve === 'left' ? -1 : 1;
      const offset = dist * GAME_CONFIG.ball.curveDeflectionFactor * sign;
      ctrlX += perpX * offset;
      ctrlY += perpY * offset;
    }

    const inv = 1 - t;
    ground = {
      x: inv * inv * flight.from.x + 2 * inv * t * ctrlX + t * t * target.x,
      y: inv * inv * flight.from.y + 2 * inv * t * ctrlY + t * t * target.y,
    };
  }

  // Altezza parabolica: picco proporzionale alla durata del volo (più veloce = arco più teso)
  const durationRatio = clamp(
    (flight.durationMs / 1000 - GAME_CONFIG.ball.minFlightSec) /
      (GAME_CONFIG.ball.initialFlightSec - GAME_CONFIG.ball.minFlightSec),
    0,
    1
  );
  const peakHeight = lerp(
    GAME_CONFIG.ball.arcPeakHeightMin,
    GAME_CONFIG.ball.arcPeakHeightBase,
    durationRatio
  );
  // Se la palla è in rimbalzo da Fiamma, arco più basso e secco
  const heightMult = flight.flameRebounded ? 0.65 : flight.isServe ? 1.15 : 1.0;
  const heightPx = 4 * t * (1 - t) * peakHeight * heightMult;

  // Visibilità dell'indicatore di caduta (GDD §3.3.3 & §4 Nebbia + hook Run)
  const effectiveFog = isFogActive && !options?.ignoreFog;
  const denseFogMs = options?.ignoreFog ? 0 : (options?.denseFogLastMs ?? 0);
  const appearAt =
    flight.curve === 'straight' || options?.ignoreCurveDelay
      ? 0
      : GAME_CONFIG.ball.curveIndicatorDelayRatio;

  let indicatorVisible = !effectiveFog && t >= appearAt;
  let indicatorProgress =
    appearAt >= 1 ? 1 : clamp((t - appearAt) / (1 - appearAt), 0, 1);

  if (denseFogMs > 0) {
    indicatorVisible = indicatorVisible && remainingMs <= denseFogMs;
    indicatorProgress = clamp(1 - remainingMs / denseFogMs, 0, 1);
  }

  return {
    ground,
    heightPx,
    progress: t,
    remainingMs,
    indicatorVisible,
    indicatorProgress,
  };
}

/**
 * Restituisce il punto effettivo di atterraggio della palla (considerando Vento).
 */
export function getEffectiveLanding(flight: BallFlight): Vec2 {
  if (!flight.windShift) return flight.to;
  return {
    x: flight.to.x + flight.windShift.x,
    y: flight.to.y + flight.windShift.y,
  };
}

/**
 * Verifica se la linea retta from -> to passa sopra l'ostacolo Rimbalzo e, in tal caso,
 * calcola il waypoint e il nuovo punto di arrivo deviato di 10-20° (GDD §4).
 */
export function applyBounceObstacleIfIntersects(
  from: Vec2,
  to: Vec2,
  obstaclePos: Vec2,
  deflectionRad: number
): { to: Vec2; waypoint: Vec2 } | null {
  const vx = to.x - from.x;
  const vy = to.y - from.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 0.0001) return null;

  // Proiezione dell'ostacolo sul segmento from->to
  const t = clamp(((obstaclePos.x - from.x) * vx + (obstaclePos.y - from.y) * vy) / lenSq, 0.15, 0.85);
  const closestX = from.x + vx * t;
  const closestY = from.y + vy * t;
  const distToObstacle = Math.hypot(obstaclePos.x - closestX, obstaclePos.y - closestY);

  if (distToObstacle > GAME_CONFIG.devilPowers.bounceObstacleRadius * 1.45) {
    return null;
  }

  // Ruota il tratto residuo (da waypoint a to) dell'angolo di deviazione
  const remX = to.x - closestX;
  const remY = to.y - closestY;
  const cos = Math.cos(deflectionRad);
  const sin = Math.sin(deflectionRad);
  const rotX = remX * cos - remY * sin;
  const rotY = remX * sin + remY * cos;

  return {
    waypoint: { x: closestX, y: closestY },
    to: {
      x: closestX + rotX,
      y: closestY + rotY,
    },
  };
}
