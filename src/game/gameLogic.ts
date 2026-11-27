import { BANNED_WORDS, GAME_CONFIG } from '../config/gameConfig.ts';
import type {
  AimZoneKind,
  ArenaTransform,
  AssistLevel,
  CurveType,
  PlayerState,
  Sector,
  TimingQuality,
  Vec2,
} from './types.ts';

const TWO_PI = Math.PI * 2;

export function normalizeAngle(angle: number): number {
  let a = angle % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a;
}

export function shortestAngleDiff(from: number, to: number): number {
  let diff = normalizeAngle(to - from);
  if (diff > Math.PI) diff -= TWO_PI;
  return diff;
}

export function polarToCartesian(angle: number, radius: number): Vec2 {
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
  };
}

export function cartesianToPolar(pos: Vec2): { angle: number; radius: number } {
  return {
    angle: normalizeAngle(Math.atan2(pos.y, pos.x)),
    radius: Math.hypot(pos.x, pos.y),
  };
}

/**
 * Calcola i settori uguali per tutti i giocatori vivi (GDD §3.1).
 * Il primo giocatore vivo (tipicamente l'umano) viene ancorato in basso (PI/2) per leggibilità ottimale.
 */
export function computeSectors(
  alivePlayerIds: string[],
  weights?: Record<string, number>
): Sector[] {
  const count = alivePlayerIds.length;
  if (count === 0) return [];
  const anchorAngle = Math.PI / 2; // Fondo dell'arena (in primo piano nella visuale 2.5D)

  if (!weights) {
    const sweep = TWO_PI / count;
    const halfSweep = sweep / 2;
    return alivePlayerIds.map((playerId, index) => {
      const centerAngle = normalizeAngle(anchorAngle + index * sweep);
      return {
        playerId,
        centerAngle,
        startAngle: normalizeAngle(centerAngle - halfSweep),
        endAngle: normalizeAngle(centerAngle + halfSweep),
        halfSweep,
      };
    });
  }

  const rawWeights = alivePlayerIds.map((id) => {
    const w = weights[id];
    return typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 1.0;
  });
  const totalWeight = rawWeights.reduce((acc, w) => acc + w, 0);
  const sweeps = rawWeights.map((w) => (TWO_PI * w) / totalWeight);

  // Ancora il centro del primo giocatore vivo a PI/2 e dispone gli altri contigui
  let cursor = anchorAngle - sweeps[0] / 2;
  return alivePlayerIds.map((playerId, index) => {
    const sweep = sweeps[index];
    const halfSweep = sweep / 2;
    const startAngle = normalizeAngle(cursor);
    const centerAngle = normalizeAngle(cursor + halfSweep);
    const endAngle = normalizeAngle(cursor + sweep);
    cursor += sweep;
    return {
      playerId,
      centerAngle,
      startAngle,
      endAngle,
      halfSweep,
    };
  });
}

/**
 * Trova il proprietario del settore che contiene un punto normalizzato (x, y).
 * Restituisce:
 * - { zone: 'OUT_OF_BOUNDS' } se raggio > 1.0
 * - { zone: 'NEUTRAL' } se raggio <= neutralZoneRadius
 * - { zone: 'PLAYER', playerId } altrimenti
 */
export type ArenaZoneResult =
  | { zone: 'OUT_OF_BOUNDS' }
  | { zone: 'NEUTRAL' }
  | { zone: 'PLAYER'; playerId: string };

export function classifyArenaPoint(pos: Vec2, sectors: Sector[]): ArenaZoneResult {
  const { angle, radius } = cartesianToPolar(pos);
  if (radius > 1.0) {
    return { zone: 'OUT_OF_BOUNDS' };
  }
  if (radius <= GAME_CONFIG.arena.neutralZoneRadius) {
    return { zone: 'NEUTRAL' };
  }
  const owner = findSectorOwnerByAngle(angle, sectors);
  if (!owner) {
    return { zone: 'NEUTRAL' };
  }
  return { zone: 'PLAYER', playerId: owner };
}

export function findSectorOwnerByAngle(angle: number, sectors: Sector[]): string | null {
  if (sectors.length === 0) return null;
  let bestId: string | null = null;
  let bestDist = Infinity;
  for (const s of sectors) {
    const diff = Math.abs(shortestAngleDiff(s.centerAngle, angle));
    if (diff < bestDist) {
      bestDist = diff;
      bestId = s.playerId;
    }
  }
  return bestId;
}

/**
 * Giudica la qualità del colpo in base a deltaMs = kickTimeMs - landingTimeMs (GDD §3.3.1).
 * Negativo = anticipo, Positivo = ritardo.
 */
export function judgeTiming(
  deltaMs: number,
  options: {
    isOnline?: boolean;
    isFireball?: boolean;
    windowMultiplier?: number;
    perfectMultiplier?: number;
    earlyGraceMs?: number;
  } = {}
): TimingQuality {
  const onlineBonus = options.isOnline ? GAME_CONFIG.timing.onlineBonusMs : 0;
  const fireballMult = options.isFireball ? GAME_CONFIG.chaos.fireballWindowMultiplier : 1.0;
  const windowMult = options.windowMultiplier ?? 1.0;
  const perfectMult = options.perfectMultiplier ?? 1.0;
  const earlyGraceMs = options.earlyGraceMs ?? 0;

  const perfectWindow = (GAME_CONFIG.timing.perfectMs + onlineBonus) * fireballMult * windowMult * perfectMult;
  const goodWindow = (GAME_CONFIG.timing.goodMs + onlineBonus) * fireballMult * windowMult;
  const normalWindow = (GAME_CONFIG.timing.normalMs + onlineBonus) * fireballMult * windowMult;

  const absDelta = Math.abs(deltaMs);
  if (absDelta <= perfectWindow) return 'PERFECT';
  if (absDelta <= goodWindow) return 'GOOD';
  if (absDelta <= normalWindow) return 'NORMAL';
  if (deltaMs < 0 && earlyGraceMs > 0 && absDelta <= normalWindow + earlyGraceMs) {
    return 'NORMAL';
  }
  return deltaMs < 0 ? 'EARLY' : 'LATE';
}

export function isValidHitQuality(q: TimingQuality): boolean {
  return q === 'PERFECT' || q === 'GOOD' || q === 'NORMAL';
}

/**
 * Calcola la nuova durata del volo dopo un colpo valido (GDD §3.2 & §3.5 Duello finale).
 */
export function computeNextFlightDurationSec(
  currentBaseDurationSec: number,
  options: {
    quality: TimingQuality;
    isSuddenDeathDuel: boolean;
    isFireball: boolean;
    accelerationMultiplier?: number;
    minFlightSecOverride?: number;
  }
): { nextBaseDurationSec: number; actualFlightDurationSec: number } {
  const accelMult = options.accelerationMultiplier ?? 1.0;
  const baseStep = options.isSuddenDeathDuel
    ? GAME_CONFIG.ball.accelerationStep * 2
    : GAME_CONFIG.ball.accelerationStep;
  const accelStep = Math.min(0.35, baseStep * accelMult);
  const minFloor = options.minFlightSecOverride ?? GAME_CONFIG.ball.minFlightSec;

  const nextBase = Math.max(
    minFloor,
    currentBaseDurationSec * (1 - accelStep)
  );

  let actual = nextBase;
  if (options.quality === 'PERFECT') {
    actual *= GAME_CONFIG.ball.perfectSpeedMultiplier; // -10%
  }
  if (options.isFireball) {
    actual /= GAME_CONFIG.chaos.fireballSpeedMultiplier; // +30% velocità
  }
  // Evita valori estremi ingiocabili ma rispetta i bonus Perfetto/Fireball
  actual = Math.max(0.42, actual);

  return {
    nextBaseDurationSec: nextBase,
    actualFlightDurationSec: actual,
  };
}

/**
 * Risolve il bersaglio in base all'angolo di trascinamento su schermo o giocatore opposto di default (GDD §3.3.2).
 */
export function resolveTargetPlayer(
  kickerId: string,
  dragAngleRad: number | null,
  sectors: Sector[]
): Sector | null {
  const candidates = sectors.filter((s) => s.playerId !== kickerId);
  if (candidates.length === 0) return null;

  const kickerSector = sectors.find((s) => s.playerId === kickerId);
  const desiredAngle =
    dragAngleRad !== null
      ? normalizeAngle(dragAngleRad)
      : kickerSector
      ? normalizeAngle(kickerSector.centerAngle + Math.PI) // Opposto
      : 0;

  let best: Sector = candidates[0];
  let bestDiff = Infinity;
  for (const s of candidates) {
    const diff = Math.abs(shortestAngleDiff(s.centerAngle, desiredAngle));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = s;
    }
  }
  return best;
}

/**
 * Calcola il punto di atterraggio dentro/attorno al settore del bersaglio in base a qualità e curva (GDD §3.3.4).
 * Accetta una sorgente rng opzionale (0..1) per test deterministici.
 */
export function computeLandingPoint(
  targetSector: Sector,
  quality: TimingQuality,
  curve: CurveType,
  rng: () => number = Math.random
): Vec2 {
  const curveMult = curve !== 'straight' ? GAME_CONFIG.accuracy.curveRiskMultiplier : 1.0;

  let angleSpread: number = GAME_CONFIG.accuracy.goodAngleSpread;
  let radiusSpread: number = GAME_CONFIG.accuracy.goodRadiusSpread;

  if (quality === 'PERFECT') {
    angleSpread = GAME_CONFIG.accuracy.perfectAngleSpread;
    radiusSpread = GAME_CONFIG.accuracy.perfectRadiusSpread;
  } else if (quality === 'NORMAL') {
    angleSpread = GAME_CONFIG.accuracy.normalAngleSpread;
    radiusSpread = GAME_CONFIG.accuracy.normalRadiusSpread;
  }

  // Distribuzione centrata (-1..+1)
  const randA = (rng() * 2 - 1) * angleSpread * curveMult;
  const randR = (rng() * 2 - 1) * radiusSpread * curveMult;

  const angle = normalizeAngle(targetSector.centerAngle + randA * targetSector.halfSweep);
  // Media del settore radiale: tra neutralZoneRadius (0.24) e bordo (1.0) -> 0.68
  const baseRadius = 0.68;
  const radius = Math.max(0.06, baseRadius + randR);

  return polarToCartesian(angle, radius);
}

export type LandingOutcome =
  | {
      type: 'NEUTRAL';
      consecutiveNeutrals: number;
    }
  | {
      type: 'ANTI_BLOCK_PENALTY';
      victimId: string;
      reason: 'DUE NEUTRE DI FILA';
    }
  | {
      type: 'FOUL';
      victimId: string;
      reason: 'FUORI CAMPO' | 'AUTOGOL SETTORE';
    }
  | {
      type: 'DEFENSE_ERROR';
      victimId: string;
      reason: 'PALLA CADUTA';
    };

/**
 * Valuta l'esito quando una palla tocca terra senza essere stata colpita (GDD §3.4).
 */
export function evaluateGroundLanding(
  landingPos: Vec2,
  kickerId: string | null,
  sectors: Sector[],
  currentConsecutiveNeutrals: number
): LandingOutcome {
  const zone = classifyArenaPoint(landingPos, sectors);

  if (zone.zone === 'OUT_OF_BOUNDS') {
    if (kickerId) {
      return {
        type: 'FOUL',
        victimId: kickerId,
        reason: 'FUORI CAMPO',
      };
    }
    return { type: 'NEUTRAL', consecutiveNeutrals: currentConsecutiveNeutrals };
  }

  if (zone.zone === 'NEUTRAL') {
    const nextNeutrals = currentConsecutiveNeutrals + 1;
    if (nextNeutrals >= GAME_CONFIG.ball.consecutiveNeutralLimit && kickerId) {
      return {
        type: 'ANTI_BLOCK_PENALTY',
        victimId: kickerId,
        reason: 'DUE NEUTRE DI FILA',
      };
    }
    return {
      type: 'NEUTRAL',
      consecutiveNeutrals: nextNeutrals,
    };
  }

  // Zona giocatore
  if (kickerId && zone.playerId === kickerId) {
    return {
      type: 'FOUL',
      victimId: kickerId,
      reason: 'AUTOGOL SETTORE',
    };
  }

  return {
    type: 'DEFENSE_ERROR',
    victimId: zone.playerId,
    reason: 'PALLA CADUTA',
  };
}

/**
 * Applica la perdita di vita tenendo conto dello Scudo (GDD §5).
 */
export function applyLifeLossToPlayer(
  player: PlayerState,
  lossAmount: number = 1
): {
  shieldAbsorbed: boolean;
  eliminated: boolean;
  remainingLives: number;
} {
  if (!player.isAlive) {
    return { shieldAbsorbed: false, eliminated: false, remainingLives: 0 };
  }
  if (player.hasShield) {
    player.hasShield = false;
    return { shieldAbsorbed: true, eliminated: false, remainingLives: player.lives };
  }
  const delta = Math.max(1, Math.round(lossAmount));
  player.lives = Math.max(0, player.lives - delta);
  const eliminated = player.lives === 0;
  if (eliminated) {
    player.isAlive = false;
  }
  return {
    shieldAbsorbed: false,
    eliminated,
    remainingLives: player.lives,
  };
}

/**
 * Filtra parole offensive dal nickname (GDD §11.3: 2-16 caratteri, IT/EN).
 */
export function sanitizeNickname(raw: string, fallback: string = 'GIOCATORE'): string {
  const trimmed = raw.trim().replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 16);
  if (trimmed.length < 2) return fallback;
  const lower = trimmed.toLowerCase();
  for (const bad of BANNED_WORDS) {
    if (lower.includes(bad)) {
      return fallback;
    }
  }
  return trimmed.toUpperCase();
}

// ============================================================================
// PROIEZIONE COORDINATE ARENA <-> SCHERMO 2.5D
// ============================================================================

// Coordinate proiettate con trasformazione ellittica 2.5D

/**
 * Calcola la trasformazione prospettica 2.5D dell'ellisse dell'arena su un dato viewport CSS.
 * Supporta sia desktop/landscape (16:9) sia smartphone verticale (portrait) senza bande nere.
 */
export function computeArenaTransform(
  viewportWidth: number,
  viewportHeight: number,
  isDemo: boolean = false
): ArenaTransform {
  const { logicalWidth, logicalHeight, centerX, centerY, radiusX, ellipseRatioY } = GAME_CONFIG.arena;
  const isPortrait = viewportHeight > viewportWidth * 1.05;

  if (isPortrait) {
    // Su smartphone verticale inquadra l'arena + anello d'ossidiana a piena larghezza
    const portraitFrameW = isDemo ? 945 : 905;
    const scale = Math.min(viewportWidth / portraitFrameW, viewportHeight / 680);
    const screenCx = viewportWidth * 0.5;
    // Su mobile in gioco lascia comodo spazio inferiore per i controlli touch/poteri Diavoletto
    const screenCy = isDemo ? viewportHeight * 0.455 : viewportHeight * 0.48;

    return {
      centerX: screenCx,
      centerY: screenCy,
      radiusX: radiusX * scale,
      radiusY: radiusX * ellipseRatioY * scale,
      scale,
      offsetX: screenCx - centerX * scale,
      offsetY: screenCy - centerY * scale,
      isPortrait: true,
    };
  }

  const baseScale = Math.min(viewportWidth / logicalWidth, viewportHeight / logicalHeight);
  const offsetX = Math.floor((viewportWidth - logicalWidth * baseScale) * 0.5);
  const offsetY = Math.floor((viewportHeight - logicalHeight * baseScale) * 0.5);

  const demoScale = isDemo ? 0.78 : 1.0;
  const logicalCx = isDemo ? logicalWidth * 0.5 : centerX;
  const logicalCy = isDemo ? 362 : centerY;
  const totalScale = baseScale * demoScale;
  const screenCx = offsetX + logicalCx * baseScale;
  const screenCy = offsetY + logicalCy * baseScale;

  return {
    centerX: screenCx,
    centerY: screenCy,
    radiusX: radiusX * totalScale,
    radiusY: radiusX * ellipseRatioY * totalScale,
    scale: totalScale,
    offsetX: screenCx - centerX * totalScale,
    offsetY: screenCy - centerY * totalScale,
    isPortrait: false,
  };
}

/**
 * Proietta un punto normalizzato dell'arena (centro 0,0, raggio 1) in coordinate schermo CSS.
 */
export function arenaToScreen(pos: Vec2, transform: ArenaTransform): Vec2 {
  return {
    x: transform.centerX + pos.x * transform.radiusX,
    y: transform.centerY + pos.y * transform.radiusY,
  };
}

/**
 * Inversa dell'ellisse 2.5D: converte coordinate schermo CSS in coordinate normalizzate dell'arena.
 * x = (sx - cx) / rx, y = (sy - cy) / ry
 */
export function screenToArena(screenPos: Vec2, transform: ArenaTransform): Vec2 {
  if (transform.radiusX <= 0 || transform.radiusY <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: (screenPos.x - transform.centerX) / transform.radiusX,
    y: (screenPos.y - transform.centerY) / transform.radiusY,
  };
}

// ============================================================================
// PASSO 1: MOVIMENTO REALE, CONFINI SETTORE, VELOCITÀ, RAGGIO DI PRESA, ASSISTENZA
// ============================================================================

/**
 * Velocità di movimento in raggi/secondo adattata all'ampiezza del settore:
 * v = v0 * min(1.5, 0.8 + 0.2 * (angolo_settore_gradi / 60))
 */
export function computeSectorMovementSpeed(sectorHalfSweepRad: number): number {
  const sectorDeg = ((sectorHalfSweepRad * 2) * 180) / Math.PI;
  const mult = Math.min(
    GAME_CONFIG.movement.maxSpeedMultiplier,
    0.8 + 0.2 * (sectorDeg / GAME_CONFIG.movement.sectorAngleRefDeg)
  );
  return GAME_CONFIG.movement.baseSpeed * mult;
}

/**
 * Confina un punto normalizzato (x,y) strettamente dentro il settore del giocatore:
 * - fuori dalla Zona Neutra (r >= neutralZoneRadius + innerRadiusMargin)
 * - dentro il bordo arena (r <= 1 - outerRadiusMargin)
 * - dentro i due raggi del settore con margine angolare (sectorMarginRad)
 */
export function clampToSector(pos: Vec2, sector: Sector): Vec2 {
  const minR = GAME_CONFIG.arena.neutralZoneRadius + GAME_CONFIG.movement.innerRadiusMargin;
  const maxR = 1.0 - GAME_CONFIG.movement.outerRadiusMargin;

  const rawR = Math.hypot(pos.x, pos.y);
  const rawAngle = rawR > 1e-6 ? normalizeAngle(Math.atan2(pos.y, pos.x)) : sector.centerAngle;

  const r = Math.max(minR, Math.min(maxR, rawR));

  // Margine angolare sicuro (mai più grande di metà settore)
  const maxSweep = Math.max(0.02, sector.halfSweep - GAME_CONFIG.movement.sectorMarginRad);
  const diff = shortestAngleDiff(sector.centerAngle, rawAngle);
  const clampedDiff = Math.max(-maxSweep, Math.min(maxSweep, diff));
  const finalAngle = normalizeAngle(sector.centerAngle + clampedDiff);

  return polarToCartesian(finalAngle, r);
}

/**
 * Normalizza un vettore di input (diagonali normalizzate, lunghezza max 1).
 */
export function normalizeMoveInput(input: Vec2): Vec2 {
  const len = Math.hypot(input.x, input.y);
  if (len <= 1e-5) return { x: 0, y: 0 };
  if (len <= 1.0) return { x: input.x, y: input.y };
  return { x: input.x / len, y: input.y / len };
}

/**
 * Integra un passo di movimento fisico del giocatore:
 * - combina comando manuale (WASD / joystick) + assistenza al posizionamento (0% / 35% / 60%)
 * - applica accelerazione/arresto morbido in 80 ms
 * - confina la nuova posizione dentro il settore
 */
export function stepPlayerMovement(params: {
  pos: Vec2;
  vel: Vec2;
  manualInput: Vec2;
  sector: Sector;
  dt: number;
  assistLevel?: AssistLevel;
  assistTarget?: Vec2 | null;
  speedMultiplier?: number;
}): { pos: Vec2; vel: Vec2; movedDist: number } {
  const maxSpeed =
    computeSectorMovementSpeed(params.sector.halfSweep) * (params.speedMultiplier ?? 1.0);
  const manual = normalizeMoveInput(params.manualInput);

  let desiredVx = manual.x * maxSpeed;
  let desiredVy = manual.y * maxSpeed;

  // Assistenza al posizionamento (sommata ai comandi verso il punto di atterraggio, limitata a maxSpeed)
  const assistStrength = params.assistLevel
    ? GAME_CONFIG.movement.assistStrength[params.assistLevel]
    : 0;
  if (assistStrength > 0 && params.assistTarget) {
    const clampedTarget = clampToSector(params.assistTarget, params.sector);
    const dx = clampedTarget.x - params.pos.x;
    const dy = clampedTarget.y - params.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.012) {
      const assistSpeed = maxSpeed * assistStrength;
      // Rallenta dolcemente negli ultimi 0.04 raggi per non oscillare sul bersaglio
      const arrivalFactor = Math.min(1, dist / 0.04);
      desiredVx += (dx / dist) * assistSpeed * arrivalFactor;
      desiredVy += (dy / dist) * assistSpeed * arrivalFactor;
    }
  }

  // Cap complessivo alla velocità massima del settore
  const desiredSpeed = Math.hypot(desiredVx, desiredVy);
  if (desiredSpeed > maxSpeed) {
    desiredVx = (desiredVx / desiredSpeed) * maxSpeed;
    desiredVy = (desiredVy / desiredSpeed) * maxSpeed;
  }

  // Accelerazione e arresto lineare in 80 ms (accelTimeSec)
  const accelRate = maxSpeed / Math.max(0.01, GAME_CONFIG.movement.accelTimeSec);
  const maxDv = accelRate * params.dt;
  const dvx = desiredVx - params.vel.x;
  const dvy = desiredVy - params.vel.y;
  const dvLen = Math.hypot(dvx, dvy);

  let nextVx = desiredVx;
  let nextVy = desiredVy;
  if (dvLen > maxDv && dvLen > 1e-6) {
    nextVx = params.vel.x + (dvx / dvLen) * maxDv;
    nextVy = params.vel.y + (dvy / dvLen) * maxDv;
  }

  const rawNextPos: Vec2 = {
    x: params.pos.x + nextVx * params.dt,
    y: params.pos.y + nextVy * params.dt,
  };
  const clampedPos = clampToSector(rawNextPos, params.sector);

  // Se bloccato contro un bordo del settore, azzera la componente di velocità bloccata
  const movedX = clampedPos.x - params.pos.x;
  const movedY = clampedPos.y - params.pos.y;
  const movedDist = Math.hypot(movedX, movedY);
  if (params.dt > 1e-5) {
    const actualSpeed = movedDist / params.dt;
    if (actualSpeed < Math.hypot(nextVx, nextVy) * 0.5) {
      nextVx = movedX / params.dt;
      nextVy = movedY / params.dt;
    }
  }

  return {
    pos: clampedPos,
    vel: { x: nextVx, y: nextVy },
    movedDist,
  };
}

/**
 * Controlla se il giocatore è entro il raggio di presa (0,09 raggi, opzionalmente allargato online).
 */
export function isWithinCatchRadius(
  playerPos: Vec2,
  landingPos: Vec2,
  toleranceMult: number = 1.0
): boolean {
  const dist = Math.hypot(playerPos.x - landingPos.x, playerPos.y - landingPos.y);
  return dist <= GAME_CONFIG.movement.catchRadius * toleranceMult;
}

// ============================================================================
// PASSO 2: MIRA LIBERA, CERCHI DI ERRORE, SEME CONDIVISO, ZONE COLORATE
// ============================================================================

/**
 * Limita il mirino entro il 115% del raggio dell'arena (può mirare anche fuori campo).
 */
export function clampAimPoint(pos: Vec2): Vec2 {
  const r = Math.hypot(pos.x, pos.y);
  if (r <= GAME_CONFIG.aim.maxRadius || r < 1e-6) {
    return { x: pos.x, y: pos.y };
  }
  const s = GAME_CONFIG.aim.maxRadius / r;
  return { x: pos.x * s, y: pos.y * s };
}

/**
 * Classifica la zona sotto il mirino per il feedback visivo (verde / giallo / rosso).
 */
export function classifyAimZone(
  aimPos: Vec2,
  shooterId: string,
  sectors: Sector[]
): AimZoneKind {
  const zone = classifyArenaPoint(aimPos, sectors);
  if (zone.zone === 'OUT_OF_BOUNDS') return 'OUT_OF_BOUNDS';
  if (zone.zone === 'NEUTRAL') return 'NEUTRAL';
  if (zone.playerId === shooterId) return 'OWN_SECTOR';
  return 'ENEMY_SECTOR';
}

/**
 * Calcola il raggio del cerchio di errore attorno al mirino (in raggi arena):
 * Perfetto 0,04 | Buono 0,09 | Normale 0,16 | +0,05 se curva | +fino a 0,04 per velocità palla
 */
export function computeAimErrorRadius(
  quality: TimingQuality,
  curve: CurveType,
  speedRatio: number,
  errorMultiplier: number = 1.0
): number {
  let base: number = GAME_CONFIG.aim.errorRadius.good;
  if (quality === 'PERFECT') base = GAME_CONFIG.aim.errorRadius.perfect;
  else if (quality === 'NORMAL') base = GAME_CONFIG.aim.errorRadius.normal;

  const curveAdd = curve !== 'straight' ? GAME_CONFIG.aim.curveErrorBonus : 0;
  const clampedSpeed = Math.max(0, Math.min(1, speedRatio));
  const speedAdd = clampedSpeed * GAME_CONFIG.aim.maxSpeedErrorBonus;

  return (base + curveAdd + speedAdd) * errorMultiplier;
}

/**
 * PRNG deterministico leggero (Mulberry32) per seme condiviso online:
 * dato lo stesso seme, ogni dispositivo ottiene identico punto di atterraggio.
 */
export function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Genera un punto di atterraggio casuale uniforme nel cerchio di errore attorno al mirino,
 * usando un seme condiviso deterministico.
 */
export function computeFreeAimLanding(
  aimPos: Vec2,
  quality: TimingQuality,
  curve: CurveType,
  speedRatio: number,
  seed: number,
  errorMultiplier: number = 1.0
): Vec2 {
  const errR = computeAimErrorRadius(quality, curve, speedRatio, errorMultiplier);
  const rng = createSeededRng(seed);
  const angle = rng() * TWO_PI;
  const dist = Math.sqrt(rng()) * errR;
  return {
    x: aimPos.x + Math.cos(angle) * dist,
    y: aimPos.y + Math.sin(angle) * dist,
  };
}

/**
 * Verifica se un clic cade nella finestra di preparazione (> 700 ms prima dell'arrivo)
 * e quindi va ignorato senza alcuna penalità.
 */
export function isInPreparationWindow(deltaMs: number): boolean {
  return deltaMs < -GAME_CONFIG.controls.prepWindowMs;
}

