import { GAME_CONFIG } from '../config/gameConfig.ts';
import type { ActiveDisturbance, BallFlight, DevilPowerType, PlayerState, Vec2 } from './types.ts';

export interface DevilCastValidation {
  canCast: boolean;
  reason: string | null;
}

export const DEVIL_POWER_LABELS: Record<DevilPowerType, string> = {
  wind: 'VENTO',
  flame: 'FIAMMA',
  fog: 'NEBBIA',
  bounce: 'RIMBALZO',
};

export interface DevilBookingResolution {
  action: 'cast_now' | 'booked' | 'cancelled' | 'ignored';
  nextQueued: DevilPowerType | null;
}

/**
 * Risolve la prenotazione di un potere Diavoletto:
 * - Se il potere è subito lanciabile -> 'cast_now' (nessuna coda)
 * - Se non è ancora lanciabile e clicca lo stesso potere già prenotato -> 'cancelled'
 * - Se non è ancora lanciabile e clicca un potere -> 'booked' (o sostituisce quello prenotato)
 */
export function resolveDevilPowerBooking(params: {
  currentQueued: DevilPowerType | null;
  requestedPower: DevilPowerType;
  canCastNow: boolean;
  canBook: boolean;
}): DevilBookingResolution {
  if (!params.canBook) {
    return { action: 'ignored', nextQueued: null };
  }
  if (params.canCastNow) {
    return { action: 'cast_now', nextQueued: null };
  }
  if (params.currentQueued === params.requestedPower) {
    return { action: 'cancelled', nextQueued: null };
  }
  return { action: 'booked', nextQueued: params.requestedPower };
}

/**
 * Verifica rigorosamente le regole di equilibrio dei Diavoletti (GDD §4):
 * - Il giocatore deve essere eliminato (diavoletto)
 * - Ricarica di 25 secondi completata
 * - Al massimo un disturbo attivo alla volta
 * - Nessun disturbo nei 3 secondi dopo una vita persa
 * - Nessun disturbo negli ultimi 1.0 secondi prima dell'atterraggio della palla principale
 */
export function canCastDevilPower(params: {
  caster: PlayerState;
  devilsEnabled: boolean;
  activeDisturbance: ActiveDisturbance | null;
  nowMs: number;
  lastLifeLossMs: number;
  balls: BallFlight[];
  isPausedOrTransition: boolean;
}): DevilCastValidation {
  if (!params.devilsEnabled) {
    return { canCast: false, reason: 'DIAVOLETTI DISATTIVATI' };
  }
  if (params.caster.isAlive) {
    return { canCast: false, reason: 'SEI ANCORA IN GIOCO' };
  }
  if (params.isPausedOrTransition) {
    return { canCast: false, reason: 'ATTENDI SERVIZIO' };
  }
  if (params.caster.devilCooldownSec > 0.05) {
    return {
      canCast: false,
      reason: `RICARICA ${Math.ceil(params.caster.devilCooldownSec)}S`,
    };
  }
  if (params.activeDisturbance && params.nowMs < params.activeDisturbance.endMs) {
    return { canCast: false, reason: 'DISTURBO GIÀ ATTIVO' };
  }
  const sinceLifeLossSec = (params.nowMs - params.lastLifeLossMs) / 1000;
  if (sinceLifeLossSec < GAME_CONFIG.devilPowers.postLifeLossLockSec) {
    const wait = Math.ceil(GAME_CONFIG.devilPowers.postLifeLossLockSec - sinceLifeLossSec);
    return { canCast: false, reason: `PAUSA POST-VITA (${wait}S)` };
  }
  if (params.balls.length === 0) {
    return { canCast: false, reason: 'NESSUNA PALLA IN VOLO' };
  }

  // Controllo ultimi 1.0s prima dell'atterraggio su qualsiasi palla attiva
  const minRemainingSec = Math.min(
    ...params.balls.map((b) => Math.max(0, (b.startMs + b.durationMs - params.nowMs) / 1000))
  );
  if (minRemainingSec < GAME_CONFIG.devilPowers.lastSecondLockSec) {
    return { canCast: false, reason: 'TROPPO VICINO A TERRA' };
  }

  return { canCast: true, reason: null };
}

/**
 * Crea l'evento deterministico di disturbo (Vento, Fiamma, Nebbia, Rimbalzo) e applica
 * immediatamente l'effetto di Vento alla palla in volo se selezionato (GDD §4).
 */
export function createDevilDisturbance(
  type: DevilPowerType,
  casterId: string,
  nowMs: number,
  balls: BallFlight[],
  rng: () => number = Math.random
): ActiveDisturbance {
  const id = `dist_${type}_${Math.floor(nowMs)}_${Math.floor(rng() * 1000)}`;

  if (type === 'wind') {
    const angle = rng() * Math.PI * 2;
    const magnitude = GAME_CONFIG.devilPowers.windMaxShiftRatio * (0.65 + rng() * 0.35);
    const windVector: Vec2 = {
      x: Math.cos(angle) * magnitude,
      y: Math.sin(angle) * magnitude,
    };

    // Sposta leggermente il punto di atterraggio della palla in volo (max 15% raggio, restando equo)
    for (const b of balls) {
      if (!b.windApplied) {
        const nextToX = b.to.x + windVector.x;
        const nextToY = b.to.y + windVector.y;
        // I diavoletti non tolgono mai vite direttamente: clamp dentro l'arena (<= 0.96) così il difensore può ancora colpire!
        const nextR = Math.hypot(nextToX, nextToY);
        let shift = windVector;
        if (nextR > 0.94) {
          const scale = 0.94 / nextR;
          shift = {
            x: nextToX * scale - b.to.x,
            y: nextToY * scale - b.to.y,
          };
        }
        b.windApplied = true;
        b.windShift = shift;
      }
    }

    return {
      id,
      type,
      casterId,
      startMs: nowMs,
      endMs: nowMs + 1600, // Visibilità spirale vento 1.6s
      windVector,
    };
  }

  if (type === 'flame') {
    // Crea per 6s una zona a terra nell'anello dei giocatori
    const targetBall = balls[0];
    let pos: Vec2;
    if (targetBall) {
      pos = {
        x: targetBall.to.x * 0.92,
        y: targetBall.to.y * 0.92,
      };
    } else {
      const a = rng() * Math.PI * 2;
      pos = { x: Math.cos(a) * 0.65, y: Math.sin(a) * 0.65 };
    }
    return {
      id,
      type,
      casterId,
      startMs: nowMs,
      endMs: nowMs + GAME_CONFIG.devilPowers.flameDurationSec * 1000,
      position: pos,
    };
  }

  if (type === 'fog') {
    return {
      id,
      type,
      casterId,
      startMs: nowMs,
      endMs: nowMs + GAME_CONFIG.devilPowers.fogDurationSec * 1000,
    };
  }

  // Rimbalzo: piazza per 8s un ostacolo vicino alla zona medio-centrale che devia 10-20°
  const angle = rng() * Math.PI * 2;
  const r = 0.34 + rng() * 0.22;
  const deg =
    GAME_CONFIG.devilPowers.bounceMinAngleDeg +
    rng() * (GAME_CONFIG.devilPowers.bounceMaxAngleDeg - GAME_CONFIG.devilPowers.bounceMinAngleDeg);
  const sign = rng() < 0.5 ? -1 : 1;
  return {
    id,
    type: 'bounce',
    casterId,
    startMs: nowMs,
    endMs: nowMs + GAME_CONFIG.devilPowers.bounceDurationSec * 1000,
    position: {
      x: Math.cos(angle) * r,
      y: Math.sin(angle) * r,
    },
    bounceDeflectionRad: ((deg * Math.PI) / 180) * sign,
  };
}

/**
 * Controlla se un atterraggio cade dentro una zona Fiamma attiva (GDD §4):
 * se sì, la palla rimbalza ancora una volta con un piccolo spostamento casuale
 * dando un altro tentativo al difensore!
 */
export function checkFlameZoneRebound(
  landingPos: Vec2,
  disturbance: ActiveDisturbance | null,
  nowMs: number,
  alreadyRebounded: boolean,
  rng: () => number = Math.random
): Vec2 | null {
  if (
    alreadyRebounded ||
    !disturbance ||
    disturbance.type !== 'flame' ||
    !disturbance.position ||
    nowMs > disturbance.endMs
  ) {
    return null;
  }

  const dist = Math.hypot(
    landingPos.x - disturbance.position.x,
    landingPos.y - disturbance.position.y
  );
  if (dist > GAME_CONFIG.devilPowers.flameZoneRadius) {
    return null;
  }

  // Piccolo spostamento casuale dentro l'arena
  const shiftAngle = rng() * Math.PI * 2;
  const shiftMag = GAME_CONFIG.devilPowers.flameReboundMaxShift * (0.5 + rng() * 0.5);
  let nextX = landingPos.x + Math.cos(shiftAngle) * shiftMag;
  let nextY = landingPos.y + Math.sin(shiftAngle) * shiftMag;
  const nextR = Math.hypot(nextX, nextY);
  if (nextR > 0.92) {
    nextX = (nextX / nextR) * 0.92;
    nextY = (nextY / nextR) * 0.92;
  }
  if (nextR < GAME_CONFIG.arena.neutralZoneRadius + 0.08) {
    const minR = GAME_CONFIG.arena.neutralZoneRadius + 0.1;
    const scale = nextR > 0.001 ? minR / nextR : minR;
    nextX = nextR > 0.001 ? nextX * scale : minR;
    nextY = nextR > 0.001 ? nextY * scale : 0;
  }
  return { x: nextX, y: nextY };
}
