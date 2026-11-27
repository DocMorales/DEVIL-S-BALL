import test from 'node:test';
import assert from 'node:assert/strict';
import { GAME_CONFIG } from '../config/gameConfig';
import { RoomManager } from '../server/roomManager.ts';
import {
  applyLifeLossToPlayer,
  arenaToScreen,
  clampAimPoint,
  clampToSector,
  classifyAimZone,
  classifyArenaPoint,
  computeAimErrorRadius,
  computeArenaTransform,
  computeFreeAimLanding,
  computeLandingPoint,
  computeNextFlightDurationSec,
  computeSectorMovementSpeed,
  computeSectors,
  evaluateGroundLanding,
  isInPreparationWindow,
  isWithinCatchRadius,
  judgeTiming,
  normalizeMoveInput,
  polarToCartesian,
  resolveTargetPlayer,
  sanitizeNickname,
  screenToArena,
  stepPlayerMovement,
} from './gameLogic';
import {
  applyBounceObstacleIfIntersects,
  evaluateBallPosition,
  getEffectiveLanding,
} from './ballPath';
import {
  canCastDevilPower,
  checkFlameZoneRebound,
  createDevilDisturbance,
  resolveDevilPowerBooking,
} from './devilPowers';
import {
  canCollectChaosPowerup,
  pickChaosPowerup,
  rollNextChaosGlowThreshold,
} from './chaosPowerups';
import {
  buildLightningPolyline,
  evaluateLightningState,
  LAVA_FLOW_STREAMS,
  samplePolyline,
  VOLCANIC_LIGHTNING_BOLTS,
} from '../theme/volcanicFx';
import { chooseBotAimPoint, chooseBotTarget, planBotResponse } from './botAI';
import {
  analyzeSwipePoints,
  applyRadialDeadzone,
  sampleGamepadState,
  type GamepadButtonLike,
} from './inputController';
import {
  generateRoomCode,
  interpolateRemotePosition,
  isValidRoomCode,
  PositionSyncThrottler,
  validateHostKick,
} from './networkSync';
import { computeFacingAndLean, selectCharacterPose } from '../theme/characterSprites';
import { isPurpleChromaBg, selectSpriteAngleFromVector } from '../theme/assetLoader';
import type { BallFlight, PlayerState } from './types';

function makePlayer(id: string, lives = 3, isAlive = true): PlayerState {
  return {
    id,
    name: id.toUpperCase(),
    presetId: 0,
    isHuman: id === 'p0',
    isAlive,
    lives,
    maxLives: 3,
    hasShield: false,
    pos: { x: 0, y: 0.78 },
    vel: { x: 0, y: 0 },
    angle: 0,
    radius: 0.78,
    targetAngle: 0,
    targetRadius: 0.78,
    animState: 'idle',
    animTimer: 0,
    hitFlashTimer: 0,
    squashX: 1,
    squashY: 1,
    walkPhase: 0,
    devilCooldownSec: 0,
    devilNextBotActionSec: 3,
    eliminationOrder: null,
    emoteText: null,
    emoteTimer: 0,
    perfectHits: 0,
    totalHits: 0,
  };
}

function makeFlight(overrides: Partial<BallFlight> = {}): BallFlight {
  return {
    id: 'b1',
    isExtraBall: false,
    from: { x: 0, y: 0 },
    to: { x: 0, y: 0.72 },
    startMs: 1000,
    durationMs: 1400,
    curve: 'straight',
    kickerId: 'p1',
    intendedTargetId: 'p0',
    isServe: false,
    isGlowingChaos: false,
    isFireball: false,
    ...overrides,
  };
}

test('computeSectors divides arena equally and recalculates after elimination', () => {
  const s8 = computeSectors(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7']);
  assert.equal(s8.length, 8);
  assert.ok(Math.abs(s8[0].halfSweep - Math.PI / 8) < 1e-6);

  const s4 = computeSectors(['p0', 'p2', 'p4', 'p6']);
  assert.equal(s4.length, 4);
  assert.ok(Math.abs(s4[0].halfSweep - Math.PI / 4) < 1e-6);
  // Primo giocatore ancorato a PI/2 (basso)
  assert.ok(Math.abs(s4[0].centerAngle - Math.PI / 2) < 1e-6);
});

test('judgeTiming evaluates Perfect, Good, Normal, Early, Late and online/fireball modifiers', () => {
  assert.equal(judgeTiming(0), 'PERFECT');
  assert.equal(judgeTiming(-60), 'PERFECT');
  assert.equal(judgeTiming(100), 'GOOD');
  assert.equal(judgeTiming(-200), 'NORMAL');
  assert.equal(judgeTiming(-260), 'EARLY');
  assert.equal(judgeTiming(300), 'LATE');

  // Online aggiunge +80ms alle finestre (GDD §3.3.1)
  assert.equal(judgeTiming(130, { isOnline: true }), 'PERFECT');
  assert.equal(judgeTiming(320, { isOnline: true }), 'NORMAL');

  // Fireball riduce le finestre del 30% (60 * 0.7 = 42ms)
  assert.equal(judgeTiming(50, { isFireball: true }), 'GOOD');
  assert.equal(judgeTiming(200, { isFireball: true }), 'LATE');
});

test('acceleration reduces duration by 4%, doubles in sudden-death duel, respects floor', () => {
  const step1 = computeNextFlightDurationSec(1.4, {
    quality: 'GOOD',
    isSuddenDeathDuel: false,
    isFireball: false,
  });
  assert.ok(Math.abs(step1.nextBaseDurationSec - 1.4 * 0.96) < 1e-6);
  assert.equal(step1.actualFlightDurationSec, step1.nextBaseDurationSec);

  // Perfetto accelera quel singolo volo del 10% extra
  const perf = computeNextFlightDurationSec(1.0, {
    quality: 'PERFECT',
    isSuddenDeathDuel: false,
    isFireball: false,
  });
  assert.ok(Math.abs(perf.actualFlightDurationSec - 0.96 * 0.9) < 1e-6);

  // Duello morte improvvisa raddoppia l'accelerazione (-8% a colpo)
  const duel = computeNextFlightDurationSec(1.0, {
    quality: 'GOOD',
    isSuddenDeathDuel: true,
    isFireball: false,
  });
  assert.ok(Math.abs(duel.nextBaseDurationSec - 0.92) < 1e-6);

  // Minimo base = 0.7s
  const floored = computeNextFlightDurationSec(0.71, {
    quality: 'GOOD',
    isSuddenDeathDuel: true,
    isFireball: false,
  });
  assert.equal(floored.nextBaseDurationSec, GAME_CONFIG.ball.minFlightSec);
});

test('landing rules: defense error, foul out-of-bounds, foul own-sector, neutral and anti-block', () => {
  const sectors = computeSectors(['p0', 'p1', 'p2', 'p3']);

  // Fuori campo -> fallo di chi ha calciato
  const oob = evaluateGroundLanding({ x: 1.15, y: 0 }, 'p1', sectors, 0);
  assert.equal(oob.type, 'FOUL');
  if (oob.type === 'FOUL') assert.equal(oob.victimId, 'p1');

  // Zona Neutra 1a volta -> nessuna penalità
  const n1 = evaluateGroundLanding({ x: 0.03, y: 0.03 }, 'p1', sectors, 0);
  assert.equal(n1.type, 'NEUTRAL');
  if (n1.type === 'NEUTRAL') assert.equal(n1.consecutiveNeutrals, 1);

  // Zona Neutra 2a volta consecutiva -> anti-blocco penalizza l'ultimo calciatore
  const n2 = evaluateGroundLanding({ x: 0.02, y: -0.04 }, 'p2', sectors, 1);
  assert.equal(n2.type, 'ANTI_BLOCK_PENALTY');
  if (n2.type === 'ANTI_BLOCK_PENALTY') assert.equal(n2.victimId, 'p2');

  // Palla nel proprio settore -> fallo di chi ha calciato
  const selfFoul = evaluateGroundLanding({ x: 0, y: 0.7 }, 'p0', sectors, 0);
  assert.equal(selfFoul.type, 'FOUL');
  if (selfFoul.type === 'FOUL') assert.equal(selfFoul.victimId, 'p0');

  // Palla nel settore del difensore -> errore in difesa
  const defErr = evaluateGroundLanding({ x: 0, y: 0.7 }, 'p2', sectors, 0);
  assert.equal(defErr.type, 'DEFENSE_ERROR');
  if (defErr.type === 'DEFENSE_ERROR') assert.equal(defErr.victimId, 'p0');
});

test('shield absorbs life loss and elimination triggers at 0 lives', () => {
  const p = makePlayer('p0', 1, true);
  p.hasShield = true;

  const r1 = applyLifeLossToPlayer(p);
  assert.equal(r1.shieldAbsorbed, true);
  assert.equal(r1.eliminated, false);
  assert.equal(p.lives, 1);
  assert.equal(p.hasShield, false);

  const r2 = applyLifeLossToPlayer(p);
  assert.equal(r2.shieldAbsorbed, false);
  assert.equal(r2.eliminated, true);
  assert.equal(p.isAlive, false);
  assert.equal(p.lives, 0);
});

test('target resolution picks opposite player when no drag, or closest to drag angle', () => {
  const sectors = computeSectors(['p0', 'p1', 'p2', 'p3']);
  // p0 è a PI/2, opposto è p2 a 3PI/2
  const opp = resolveTargetPlayer('p0', null, sectors);
  assert.equal(opp?.playerId, 'p2');

  // Trascinamento verso sinistra (PI) -> p1
  const left = resolveTargetPlayer('p0', Math.PI, sectors);
  assert.equal(left?.playerId, 'p1');
});

test('ballPath curve hides drop indicator until 50% flight and fog hides it completely', () => {
  const straight = makeFlight({ curve: 'straight', startMs: 1000, durationMs: 1000 });
  const curved = makeFlight({ curve: 'left', startMs: 1000, durationMs: 1000 });

  assert.equal(evaluateBallPosition(straight, 1200, false).indicatorVisible, true);
  assert.equal(evaluateBallPosition(curved, 1200, false).indicatorVisible, false);
  assert.equal(evaluateBallPosition(curved, 1550, false).indicatorVisible, true);
  assert.equal(evaluateBallPosition(straight, 1600, true).indicatorVisible, false);
});

test('devil powers enforce cooldown, max 1 active, 3s post-life-loss, and 1.0s pre-landing lock', () => {
  const devil = makePlayer('p3', 0, false);
  const flight = makeFlight({ startMs: 10000, durationMs: 1500 }); // atterra a 11500

  // Troppo vicino a terra (10800 -> 0.7s residui < 1.0s)
  const tooLate = canCastDevilPower({
    caster: devil,
    devilsEnabled: true,
    activeDisturbance: null,
    nowMs: 10800,
    lastLifeLossMs: 0,
    balls: [flight],
    isPausedOrTransition: false,
  });
  assert.equal(tooLate.canCast, false);

  // Dentro i 3s dalla perdita vita
  const postLife = canCastDevilPower({
    caster: devil,
    devilsEnabled: true,
    activeDisturbance: null,
    nowMs: 10200,
    lastLifeLossMs: 9000,
    balls: [flight],
    isPausedOrTransition: false,
  });
  assert.equal(postLife.canCast, false);

  // Condizioni valide
  const valid = canCastDevilPower({
    caster: devil,
    devilsEnabled: true,
    activeDisturbance: null,
    nowMs: 10200,
    lastLifeLossMs: 5000,
    balls: [flight],
    isPausedOrTransition: false,
  });
  assert.equal(valid.canCast, true);

  // Vento sposta l'atterraggio ma resta dentro l'arena (mai vite tolte direttamente)
  const dist = createDevilDisturbance('wind', devil.id, 10200, [flight], () => 0.4);
  assert.equal(dist.type, 'wind');
  const eff = getEffectiveLanding(flight);
  assert.ok(Math.hypot(eff.x, eff.y) <= 0.95);
});

test('flame rebound and bounce deflection work deterministically', () => {
  const flameDist = createDevilDisturbance('flame', 'p3', 1000, [makeFlight({ to: { x: 0.5, y: 0.5 } })], () => 0.5);
  const rebound = checkFlameZoneRebound({ x: 0.48, y: 0.48 }, flameDist, 2000, false, () => 0.3);
  assert.ok(rebound !== null);
  assert.equal(checkFlameZoneRebound({ x: 0.48, y: 0.48 }, flameDist, 2000, true, () => 0.3), null);

  const bounced = applyBounceObstacleIfIntersects(
    { x: 0, y: 0.8 },
    { x: 0, y: -0.8 },
    { x: 0.02, y: 0 },
    Math.PI / 12
  );
  assert.ok(bounced !== null);
  assert.ok(Math.abs(bounced!.to.x) > 0.1);
});

test('chaos powerups obey collection quality, double ball >=3 alive, and shield cap', () => {
  assert.equal(canCollectChaosPowerup(true, 'PERFECT'), true);
  assert.equal(canCollectChaosPowerup(true, 'GOOD'), true);
  assert.equal(canCollectChaosPowerup(true, 'NORMAL'), false);
  assert.equal(canCollectChaosPowerup(false, 'PERFECT'), false);

  const p = makePlayer('p0', 3, true);
  p.hasShield = true;
  // Con scudo già presente e solo 2 vivi, l'unico potenziamento pescabile è fireball
  const picked = pickChaosPowerup({ collector: p, aliveCount: 2, doubleBallActive: false, rng: () => 0.5 });
  assert.equal(picked, 'fireball');

  const threshold = rollNextChaosGlowThreshold(() => 0.5);
  assert.ok(threshold >= 4 && threshold <= 6);
});

test('botAI differentiates difficulty levels and swipe analyzer detects straight vs curve', () => {
  const players = [makePlayer('p0', 3), makePlayer('p1', 1), makePlayer('p2', 3)];
  const sectors = computeSectors(['p0', 'p1', 'p2']);

  // Medio preferisce chi ha meno vite (p1 ha 1 vita)
  const medTarget = chooseBotTarget('p0', 'medium', players, sectors, () => 0.2);
  assert.equal(medTarget, 'p1');

  const planEasy = planBotResponse({
    bot: players[1],
    flight: makeFlight(),
    difficulty: 'easy',
    players,
    sectors,
    isFogActive: false,
    rng: () => 0.5,
  });
  assert.equal(planEasy.curve, 'straight');

  // Swipe dritto
  const straightSwipe = analyzeSwipePoints([
    { x: 0, y: 0 },
    { x: 50, y: 0 },
    { x: 100, y: 0 },
  ]);
  assert.equal(straightSwipe.curve, 'straight');
  assert.ok(straightSwipe.angleRad !== null);

  // Swipe curvo
  const curvedSwipe = analyzeSwipePoints([
    { x: 0, y: 0 },
    { x: 50, y: -40 },
    { x: 100, y: 0 },
  ]);
  assert.equal(curvedSwipe.curve, 'left');

  // Room code senza caratteri ambigui + filtro nickname
  const code = generateRoomCode(() => 0.3);
  assert.equal(isValidRoomCode(code), true);
  assert.equal(isValidRoomCode('O1I0'), false);
  assert.equal(sanitizeNickname('cazzo123', 'ROCCO'), 'ROCCO');
  assert.equal(sanitizeNickname('  Marco  ', 'ROCCO'), 'MARCO');
});

test('computeLandingPoint keeps perfect kicks tightly inside target sector', () => {
  const sectors = computeSectors(['p0', 'p1', 'p2', 'p3']);
  const target = sectors[2];
  const landing = computeLandingPoint(target, 'PERFECT', 'straight', () => 0.6);
  const zone = classifyArenaPoint(landing, sectors);
  assert.equal(zone.zone, 'PLAYER');
  if (zone.zone === 'PLAYER') {
    assert.equal(zone.playerId, 'p2');
  }
});

// ============================================================================
// NUOVI TEST: PROIEZIONE 2.5D, MOVIMENTO, MIRA LIBERA, BOT, RETE & BILANCIAMENTO
// ============================================================================

test('arenaToScreen and screenToArena round-trip accurately across desktop and mobile viewports', () => {
  const viewports = [
    { w: 1440, h: 900 },
    { w: 1280, h: 720 },
    { w: 390, h: 844 },
  ];
  const samples = [
    { x: 0, y: 0 },
    { x: 0.78, y: -0.35 },
    { x: -0.92, y: 0.44 },
    { x: 1.15, y: 0 },
  ];

  for (const vp of viewports) {
    const tr = computeArenaTransform(vp.w, vp.h, false);
    for (const pt of samples) {
      const screen = arenaToScreen(pt, tr);
      const back = screenToArena(screen, tr);
      assert.ok(Math.abs(back.x - pt.x) < 1e-6);
      assert.ok(Math.abs(back.y - pt.y) < 1e-6);
    }
  }
});

test('movement speed scales with sector size, caps at x1.5 in duel, and confines player strictly in sector', () => {
  // 6 giocatori = 60° -> v = 0.8 * (0.8 + 0.2 * 1) = 0.8
  const s6 = computeSectors(['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
  assert.ok(Math.abs(computeSectorMovementSpeed(s6[0].halfSweep) - 0.8) < 1e-6);

  // 2 giocatori = 180° -> 0.8 + 0.2 * 3 = 1.4 -> 0.8 * 1.4 = 1.12 (<= cap 1.5x = 1.2)
  const s2 = computeSectors(['p0', 'p1']);
  assert.ok(Math.abs(computeSectorMovementSpeed(s2[0].halfSweep) - 1.12) < 1e-6);

  // Settore enorme ipotetico -> cap massimo x1.5 = 1.2
  assert.ok(Math.abs(computeSectorMovementSpeed(Math.PI) - 1.2) < 1e-6);

  // Normalizzazione diagonale
  const diag = normalizeMoveInput({ x: 1, y: 1 });
  assert.ok(Math.abs(Math.hypot(diag.x, diag.y) - 1) < 1e-6);

  // Confinamento fuori dalla Zona Neutra, dentro bordo arena e dentro settore
  const clampedCenter = clampToSector({ x: 0, y: 0.05 }, s6[0]);
  assert.ok(Math.hypot(clampedCenter.x, clampedCenter.y) >= GAME_CONFIG.arena.neutralZoneRadius + 0.049);

  const clampedOut = clampToSector({ x: 0, y: 1.4 }, s6[0]);
  assert.ok(Math.hypot(clampedOut.x, clampedOut.y) <= 1.0 - GAME_CONFIG.movement.outerRadiusMargin + 1e-6);

  const clampedWrongSide = clampToSector({ x: 0.8, y: -0.8 }, s6[0]);
  const zone = classifyArenaPoint(clampedWrongSide, s6);
  assert.equal(zone.zone, 'PLAYER');
  if (zone.zone === 'PLAYER') assert.equal(zone.playerId, 'p0');

  // Accelerazione 80ms + assistenza Media (35%) vs Spenta (0%)
  const startPos = polarToCartesian(s6[0].centerAngle, 0.78);
  const targetPos = polarToCartesian(s6[0].centerAngle + 0.25, 0.5);
  const stepNoAssist = stepPlayerMovement({
    pos: startPos,
    vel: { x: 0, y: 0 },
    manualInput: { x: 0, y: 0 },
    sector: s6[0],
    dt: 0.04,
    assistLevel: 'off',
    assistTarget: targetPos,
  });
  assert.equal(stepNoAssist.movedDist, 0);

  const stepMedAssist = stepPlayerMovement({
    pos: startPos,
    vel: { x: 0, y: 0 },
    manualInput: { x: 0, y: 0 },
    sector: s6[0],
    dt: 0.04,
    assistLevel: 'medium',
    assistTarget: targetPos,
  });
  assert.ok(stepMedAssist.movedDist > 0);

  // Raggio di presa 0.09
  assert.equal(isWithinCatchRadius({ x: 0, y: 0.7 }, { x: 0.08, y: 0.7 }), true);
  assert.equal(isWithinCatchRadius({ x: 0, y: 0.7 }, { x: 0.12, y: 0.7 }), false);
});

test('free aim classifies zones, computes error radius, uses deterministic seed, and enforces 700ms prep window', () => {
  const sectors = computeSectors(['p0', 'p1', 'p2', 'p3']);

  assert.equal(classifyAimZone({ x: 0, y: -0.65 }, 'p0', sectors), 'ENEMY_SECTOR');
  assert.equal(classifyAimZone({ x: 0.03, y: 0.03 }, 'p0', sectors), 'NEUTRAL');
  assert.equal(classifyAimZone({ x: 0, y: 0.7 }, 'p0', sectors), 'OWN_SECTOR');
  assert.equal(classifyAimZone({ x: 1.12, y: 0 }, 'p0', sectors), 'OUT_OF_BOUNDS');

  // Clamp mirino a 115%
  const clamped = clampAimPoint({ x: 2.0, y: 0 });
  assert.ok(Math.abs(clamped.x - 1.15) < 1e-6);

  // Raggio di errore: Perfetto 0.04, Buono 0.09, Normale 0.16, +0.05 curva, +0..0.04 velocità
  assert.ok(Math.abs(computeAimErrorRadius('PERFECT', 'straight', 0) - 0.04) < 1e-6);
  assert.ok(Math.abs(computeAimErrorRadius('GOOD', 'straight', 0) - 0.09) < 1e-6);
  assert.ok(Math.abs(computeAimErrorRadius('NORMAL', 'left', 1) - (0.16 + 0.05 + 0.04)) < 1e-6);

  // Seme deterministico condiviso produce identico atterraggio su dispositivi diversi
  const aim = { x: 0, y: -0.68 };
  const l1 = computeFreeAimLanding(aim, 'GOOD', 'right', 0.5, 987654321);
  const l2 = computeFreeAimLanding(aim, 'GOOD', 'right', 0.5, 987654321);
  assert.deepEqual(l1, l2);
  assert.ok(
    Math.hypot(l1.x - aim.x, l1.y - aim.y) <= computeAimErrorRadius('GOOD', 'right', 0.5) + 1e-6
  );

  // Finestra di preparazione > 700ms prima dell'arrivo
  assert.equal(isInPreparationWindow(-750), true);
  assert.equal(isInPreparationWindow(-650), false);
});

test('bots adapt to free aim (hard aims far from enemy pos) and obey reachability across 2, 4, and 8 players', () => {
  for (const count of [2, 4, 8]) {
    const ids = Array.from({ length: count }, (_, i) => `p${i}`);
    const sectors = computeSectors(ids);
    const players = ids.map((id, idx) => {
      const sec = sectors[idx];
      const pos = polarToCartesian(sec.centerAngle, 0.75);
      return { ...makePlayer(id, 3, true), pos, angle: sec.centerAngle };
    });

    // Verifica bilanciamento: a volo iniziale 1.4s da centro settore si copre quasi tutto il settore;
    // a volo minimo 0.7s no (richiede anticipo!)
    const sec0 = sectors[0];
    const v = computeSectorMovementSpeed(sec0.halfSweep);
    const reachAtInitial = v * GAME_CONFIG.ball.initialFlightSec;
    const reachAtMin = v * GAME_CONFIG.ball.minFlightSec;
    assert.ok(reachAtInitial >= 1.0, `In ${count} giocatori v*1.4s deve coprire >= 1.0 raggi`);
    assert.ok(reachAtMin < reachAtInitial, `In ${count} giocatori v*0.7s deve richiedere anticipo`);

    // Bot difficile sceglie un punto lontano dalla posizione dell'avversario dentro il settore nemico
    const enemySec = sectors[1];
    players[1].pos = clampToSector(
      polarToCartesian(enemySec.centerAngle - enemySec.halfSweep * 0.7, 0.85),
      enemySec
    );
    const hardAim = chooseBotAimPoint({
      botId: 'p0',
      difficulty: 'hard',
      chosenTargetId: 'p1',
      players,
      sectors,
      rng: () => 0.5,
    });
    const distFromEnemy = Math.hypot(hardAim.x - players[1].pos.x, hardAim.y - players[1].pos.y);
    assert.ok(distFromEnemy > 0.25, `Bot difficile (${count}p) deve mirare lontano dal nemico`);
    const aimZone = classifyArenaPoint(hardAim, sectors);
    assert.equal(aimZone.zone, 'PLAYER');
    if (aimZone.zone === 'PLAYER') assert.equal(aimZone.playerId, 'p1');
  }
});

test('networkSync throttles position at ~9Hz only when moving, interpolates smoothly, and validates Host kick', () => {
  const throttler = new PositionSyncThrottler();
  // Primo invio accettato
  const p1 = throttler.shouldSend({ x: 0.12345, y: 0.6789 }, 0);
  assert.ok(p1 !== null);
  assert.equal(p1!.x, 0.123);
  assert.equal(p1!.y, 0.679);

  // Troppo presto (50ms < 110ms) -> scartato
  assert.equal(throttler.shouldSend({ x: 0.25, y: 0.68 }, 50), null);

  // Fermo dopo 150ms -> scartato (solo in movimento!)
  assert.equal(throttler.shouldSend({ x: 0.123, y: 0.679 }, 150), null);

  // In movimento dopo 120ms -> inviato
  assert.ok(throttler.shouldSend({ x: 0.25, y: 0.68 }, 120) !== null);

  // Interpolazione remota converge verso target
  const interp = interpolateRemotePosition({ x: 0, y: 0 }, { x: 1, y: 0 }, 0.05);
  assert.ok(interp.x > 0.4 && interp.x < 1);

  // Validazione Host: accetta calcio valido con tolleranza +10% sul raggio di presa (0.095 <= 0.099)
  const sectors = computeSectors(['p0', 'p1', 'p2', 'p3']);
  const p0Pos = { x: 0, y: 0.7 };
  const validHost = validateHostKick({
    payload: {
      kickerId: 'p0',
      playerPos: p0Pos,
      aimPos: { x: 0, y: -0.68 },
      curve: 'straight',
      seed: 4242,
    },
    kickServerTimeMs: 2050,
    ballLandingTimeMs: 2000,
    ballLandingPos: { x: 0.095, y: 0.7 }, // 0.095 > 0.09 ma <= 0.099 (+10% online!)
    kickerSector: sectors[0],
    lastValidatedPos: { x: 0, y: 0.65 },
    lastValidatedTimeMs: 1850,
    isFireball: false,
    speedRatio: 0.2,
    isOnline: true,
  });
  assert.equal(validHost.accepted, true);
  assert.ok(validHost.landingPos !== undefined);

  // Validazione Host: rifiuta teletrasporto (> velocità max x1.3)
  const speedCheat = validateHostKick({
    payload: {
      kickerId: 'p0',
      playerPos: { x: 0.45, y: 0.7 },
      aimPos: { x: 0, y: -0.68 },
      curve: 'straight',
      seed: 4242,
    },
    kickServerTimeMs: 2050,
    ballLandingTimeMs: 2000,
    ballLandingPos: { x: 0.45, y: 0.7 },
    kickerSector: sectors[0],
    lastValidatedPos: { x: -0.45, y: 0.7 },
    lastValidatedTimeMs: 2000,
    isFireball: false,
    speedRatio: 0.2,
    isOnline: true,
  });
  assert.equal(speedCheat.accepted, false);
  assert.equal(speedCheat.reason, 'SPEED_VIOLATION');
});

// ============================================================================
// TEST MULTIPLAYER ONLINE (RoomManager & OnlineMatchSession)
// ============================================================================

test('RoomManager creates public rooms with 4-char codes, assigns unique presets, and transfers Host on disconnect', () => {
  const sent: Array<{ clientId: string; type: string }> = [];
  const mgr = new RoomManager({
    sendToClient: (clientId, msg) => {
      sent.push({ clientId, type: String(msg.type) });
    },
  });

  const created = mgr.createRoom('c1', {
    name: 'Mario',
    presetId: 0,
    config: { playerCount: 4, lives: 3, isPublic: true },
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const code = created.room.roomCode;
  assert.equal(isValidRoomCode(code), true);
  assert.equal(mgr.getPublicRooms().length, 1);

  // Un secondo giocatore entra chiedendo lo stesso preset 0 -> riceve preset diverso
  const joined = mgr.joinRoom('c2', code, { name: 'Luigi', presetId: 0 });
  assert.equal(joined.ok, true);
  if (!joined.ok) return;
  assert.equal(joined.room.members.length, 2);
  assert.notEqual(joined.room.members[0].presetId, joined.room.members[1].presetId);

  // Codice inesistente -> errore pulito
  const bad = mgr.joinRoom('c3', 'ZZZZ', { name: 'Wario', presetId: 2 });
  assert.equal(bad.ok, false);

  // Host esce -> c2 diventa automaticamente Host
  mgr.leaveRoom('c1');
  const pubAfter = mgr.getPublicRooms();
  assert.equal(pubAfter.length, 1);
  assert.equal(pubAfter[0].hostName, 'LUIGI');

  // Ultimo giocatore esce -> stanza eliminata
  mgr.leaveRoom('c2');
  assert.equal(mgr.getPublicRooms().length, 0);
  mgr.destroyAll();
});

test('RoomManager starts OnlineMatchSession filling remaining seats with Bots and converts disconnected human to Bot', () => {
  const inbox = new Map<string, Array<Record<string, unknown>>>();
  const mgr = new RoomManager({
    sendToClient: (clientId, msg) => {
      const list = inbox.get(clientId) ?? [];
      list.push(msg);
      inbox.set(clientId, list);
    },
  });

  const created = mgr.createRoom('c1', {
    name: 'Alice',
    presetId: 1,
    config: { playerCount: 4, lives: 2, isPublic: true },
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  const code = created.room.roomCode;

  mgr.joinRoom('c2', code, { name: 'Bob', presetId: 2 });
  // Solo l'Host può avviare
  assert.equal(mgr.startMatch('c2', false), false);
  assert.equal(mgr.startMatch('c1', false), true);

  const match = mgr.getRoomMatchForTest(code);
  assert.ok(match !== null);
  const snap0 = match!.getSnapshot(1000);
  assert.equal(snap0.players.length, 4);
  assert.equal(snap0.players.filter((p) => p.isHuman).length, 2);
  assert.equal(snap0.players.filter((p) => !p.isHuman).length, 2);

  // Avanza il countdown fino al primo servizio
  for (let i = 0; i < 120; i++) {
    match!.step(0.033, 1000 + i * 33);
  }
  const snapPlay = match!.getSnapshot(5000);
  assert.ok(snapPlay.balls.length >= 1, 'Dopo il countdown la palla deve essere in volo');

  // Movimento client viene sempre confinato dentro il proprio settore
  mgr.handlePlayerPos('c1', { x: 5.0, y: 5.0 });
  const snapAfterMove = match!.getSnapshot(5100);
  const p0 = snapAfterMove.players.find((p) => p.id === 'p0')!;
  const p0Zone = classifyArenaPoint(p0.pos, snapAfterMove.sectors);
  assert.equal(p0Zone.zone, 'PLAYER');
  if (p0Zone.zone === 'PLAYER') assert.equal(p0Zone.playerId, 'p0');

  // Se c2 si disconnette in partita, il Bot ne prende il controllo senza fermare la partita
  mgr.leaveRoom('c2');
  const snapAfterLeave = match!.getSnapshot(5200);
  assert.equal(snapAfterLeave.status, 'playing');
  assert.equal(snapAfterLeave.players.filter((p) => p.isHuman).length, 1);

  mgr.destroyAll();
});

test('RoomManager supports forcedCode and getRoomStateForClient for browser Host-as-Server P2P mode', () => {
  const mgr = new RoomManager({
    sendToClient: () => {},
  });

  const res = mgr.createRoom('host_browser', {
    name: 'Gianni',
    presetId: 0,
    config: { playerCount: 4, lives: 3, isPublic: false },
    forcedCode: 'K7MP',
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.room.roomCode, 'K7MP');

  const state = mgr.getRoomStateForClient('host_browser');
  assert.ok(state !== null);
  assert.equal(state!.roomCode, 'K7MP');
  assert.equal(state!.hostClientId, 'host_browser');

  mgr.destroyAll();
});

// ============================================================================
// TEST CONTROLLER / JOYSTICK (GAMEPAD API)
// ============================================================================

test('applyRadialDeadzone and sampleGamepadState map analog sticks, D-Pad, triggers and buttons accurately', () => {
  // Deadzone elimina drift lieve e riscala linearmente fino a 1
  const drift = applyRadialDeadzone(0.08, -0.09, 0.18);
  assert.deepEqual(drift, { x: 0, y: 0 });

  const fullRight = applyRadialDeadzone(1, 0, 0.18);
  assert.ok(Math.abs(fullRight.x - 1) < 1e-6);
  assert.ok(Math.abs(fullRight.y) < 1e-6);

  const midStick = applyRadialDeadzone(0.59, 0, 0.18);
  assert.ok(Math.abs(midStick.x - 0.5) < 1e-6);

  // Controller disconnesso -> tutto azzerato
  const disconnected = sampleGamepadState(null);
  assert.equal(disconnected.connected, false);
  assert.deepEqual(disconnected.move, { x: 0, y: 0 });
  assert.equal(disconnected.kick, false);

  const makeButtons = (pressedIndices: number[], values: Record<number, number> = {}): GamepadButtonLike[] =>
    Array.from({ length: 16 }, (_, idx) => ({
      pressed: pressedIndices.includes(idx),
      value: values[idx] ?? (pressedIndices.includes(idx) ? 1 : 0),
    }));

  // Stick SX diagonale + Stick DX mira + RT analogico (btn 7) + LB (btn 4) + Start (btn 9)
  const padActive = sampleGamepadState({
    connected: true,
    axes: [0.8, -0.8, -0.9, 0.4],
    buttons: makeButtons([4, 9], { 7: 0.65 }),
  });
  assert.equal(padActive.connected, true);
  assert.ok(Math.hypot(padActive.move.x, padActive.move.y) <= 1.0001);
  assert.ok(padActive.move.x > 0.5 && padActive.move.y < -0.5);
  assert.ok(padActive.aim.x < -0.5 && padActive.aim.y > 0.1);
  assert.equal(padActive.kick, true);
  assert.equal(padActive.curveLeft, true);
  assert.equal(padActive.curveRight, false);
  assert.equal(padActive.pause, true);

  // D-Pad + tasti frontali A/B/X/Y (anche per poteri Diavoletto)
  const padDpad = sampleGamepadState({
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: makeButtons([0, 1, 2, 3, 5, 12, 14]),
  });
  assert.ok(padDpad.move.x < -0.6 && padDpad.move.y < -0.6);
  assert.equal(padDpad.kick, true);
  assert.equal(padDpad.curveRight, true);
  assert.equal(padDpad.resetCurve, true);
  assert.equal(padDpad.cycleTarget, true);
  assert.equal(padDpad.devilWind, true);
  assert.equal(padDpad.devilFlame, true);
  assert.equal(padDpad.devilFog, true);
  assert.equal(padDpad.devilBounce, true);
});

// ============================================================================
// TEST ANIMAZIONI E ORIENTAMENTO SPRITE METAL SLUG
// ============================================================================

test('selectCharacterPose cycles 3-frame idle/run, 2-frame kick, and computeFacingAndLean tracks ball and lean', () => {
  // Idle cicla su 3 frame distinti (idle0, idle1, idle2)
  const idleFrames = new Set([
    selectCharacterPose('idle', 0, 0, 0.0, 0),
    selectCharacterPose('idle', 0, 0, 0.25, 0),
    selectCharacterPose('idle', 0, 0, 0.5, 0),
  ]);
  assert.equal(idleFrames.size, 3);

  // Run cicla su 3 frame distinti (run0, run1, run2)
  const runFrames = new Set([
    selectCharacterPose('run', 0, 0.0, 0, 0),
    selectCharacterPose('run', 0, 0.25, 0, 0),
    selectCharacterPose('run', 0, 0.5, 0, 0),
  ]);
  assert.equal(runFrames.size, 3);

  // Kick ha caricamento (kick0) e gamba estesa (kick1)
  assert.equal(selectCharacterPose('kick', 0.26, 0, 0, 0), 'kick0');
  assert.equal(selectCharacterPose('kick', 0.14, 0, 0, 0), 'kick1');
  assert.equal(selectCharacterPose('perfect_kick', 0.1, 0, 0, 0), 'kick1');
  assert.equal(selectCharacterPose('hurt', 0.2, 0, 0, 0), 'hurt');

  // Auto-flip orizzontale verso la palla (palla a sinistra -> flipX = true, palla a destra -> flipX = false)
  const faceLeft = computeFacingAndLean({ x: 0.4, y: 0.5 }, { x: 0, y: 0 }, { x: -0.2, y: 0.1 }, 0);
  assert.equal(faceLeft.flipX, true);
  assert.equal(faceLeft.leanRad, 0);

  const faceRightRunning = computeFacingAndLean(
    { x: -0.4, y: 0.5 },
    { x: 0.7, y: 0 },
    { x: 0.2, y: 0.1 },
    Math.PI
  );
  assert.equal(faceRightRunning.flipX, false);
  assert.ok(faceRightRunning.leanRad > 0.05);
});

// ============================================================================
// TEST ASSET 16-BIT: 5 ANGOLAZIONI SPRITE SHEET E CHROMA-KEY VIOLA
// ============================================================================

test('selectSpriteAngleFromVector maps all 5 sprite sheet angles with flipX symmetry and isPurpleChromaBg preserves dark outlines', () => {
  // 5 colonne: 0=schiena, 1=3/4 dietro, 2=profilo, 3=3/4 davanti, 4=fronte
  assert.deepEqual(selectSpriteAngleFromVector(0, -1), { angleIndex: 0, flipX: false });
  assert.deepEqual(selectSpriteAngleFromVector(0.7, -0.7), { angleIndex: 1, flipX: false });
  assert.deepEqual(selectSpriteAngleFromVector(-0.7, -0.7), { angleIndex: 1, flipX: true });
  assert.deepEqual(selectSpriteAngleFromVector(1, 0), { angleIndex: 2, flipX: false });
  assert.deepEqual(selectSpriteAngleFromVector(-1, 0), { angleIndex: 2, flipX: true });
  assert.deepEqual(selectSpriteAngleFromVector(0.7, 0.7), { angleIndex: 3, flipX: false });
  assert.deepEqual(selectSpriteAngleFromVector(-0.7, 0.7), { angleIndex: 3, flipX: true });
  assert.deepEqual(selectSpriteAngleFromVector(0, 1), { angleIndex: 4, flipX: false });

  // Fallback verso il centro quando il vettore è nullo (giocatore in basso a PI/2 guarda verso l'alto -> schiena 0)
  assert.deepEqual(selectSpriteAngleFromVector(0, 0, Math.PI / 2), { angleIndex: 0, flipX: false });
  // Giocatore in alto (-PI/2) guarda verso il basso -> fronte 4
  assert.deepEqual(selectSpriteAngleFromVector(0, 0, -Math.PI / 2), { angleIndex: 4, flipX: false });

  // Chroma-key viola: rimuove sfondo viola scuro e linee della griglia
  assert.equal(isPurpleChromaBg(20, 9, 34), true);
  assert.equal(isPurpleChromaBg(38, 28, 72), true);
  assert.equal(isPurpleChromaBg(54, 42, 98), true);

  // Preserva contorni neri, capelli neri, occhiali scuri, pelle e divise
  assert.equal(isPurpleChromaBg(10, 8, 12), false);
  assert.equal(isPurpleChromaBg(28, 28, 30), false);
  assert.equal(isPurpleChromaBg(230, 170, 120), false);
  assert.equal(isPurpleChromaBg(50, 110, 210), false);
  assert.equal(isPurpleChromaBg(210, 52, 42), false);
});

// ============================================================================
// TEST ZONA NEUTRA COMPATTA, PORTRAIT MOBILE & PRENOTAZIONE DIAVOLETTI
// ============================================================================

test('neutral zone is compact sphere-sized circle and portrait transform fills mobile width without letterboxing', () => {
  assert.ok(GAME_CONFIG.arena.neutralZoneRadius <= 0.055);
  const sectors = computeSectors(['p0', 'p1', 'p2', 'p3']);

  // Punto vicino al centro (r = 0.036) -> NEUTRAL; punto a r = 0.075 / 0.16 -> ora è settore giocatore
  assert.equal(classifyArenaPoint({ x: 0.03, y: 0.02 }, sectors).zone, 'NEUTRAL');
  assert.equal(classifyArenaPoint({ x: 0.075, y: 0 }, sectors).zone, 'PLAYER');
  assert.equal(classifyArenaPoint({ x: 0, y: 0.16 }, sectors).zone, 'PLAYER');

  // Portrait smartphone 390x844: arena ampia (>= 80% larghezza) senza barra vuota esagerata
  const trPlay = computeArenaTransform(390, 844, false);
  assert.equal(trPlay.isPortrait, true);
  assert.ok(trPlay.radiusX * 2 >= 390 * 0.82, 'Arena portrait deve sfruttare la larghezza del telefono');
  assert.ok(trPlay.centerY > 300 && trPlay.centerY < 450);

  const trDesk = computeArenaTransform(1280, 720, false);
  assert.equal(trDesk.isPortrait, false);
});

test('resolveDevilPowerBooking handles immediate cast, booking, switching, cancelling and ignored states', () => {
  // Giocatore ancora vivo o diavoletti disattivati -> ignored
  assert.deepEqual(
    resolveDevilPowerBooking({
      currentQueued: null,
      requestedPower: 'wind',
      canCastNow: false,
      canBook: false,
    }),
    { action: 'ignored', nextQueued: null }
  );

  // Pronto subito -> cast_now senza accodare
  assert.deepEqual(
    resolveDevilPowerBooking({
      currentQueued: 'flame',
      requestedPower: 'wind',
      canCastNow: true,
      canBook: true,
    }),
    { action: 'cast_now', nextQueued: null }
  );

  // Bloccato (ricarica / ultimi 1.0s / pausa) -> prenota il potere richiesto
  assert.deepEqual(
    resolveDevilPowerBooking({
      currentQueued: null,
      requestedPower: 'fog',
      canCastNow: false,
      canBook: true,
    }),
    { action: 'booked', nextQueued: 'fog' }
  );

  // Clic su un altro potere mentre già prenotato -> cambia prenotazione
  assert.deepEqual(
    resolveDevilPowerBooking({
      currentQueued: 'fog',
      requestedPower: 'bounce',
      canCastNow: false,
      canBook: true,
    }),
    { action: 'booked', nextQueued: 'bounce' }
  );

  // Nuovo clic sullo stesso potere già prenotato -> annulla prenotazione
  assert.deepEqual(
    resolveDevilPowerBooking({
      currentQueued: 'bounce',
      requestedPower: 'bounce',
      canCastNow: false,
      canBook: true,
    }),
    { action: 'cancelled', nextQueued: null }
  );
});

test('volcanicFx samples lava flow streams smoothly and fires deterministic lightning strikes', () => {
  // Cascata lavica e colate hanno punti validi e campionamento continuo [0..1]
  const waterfall = LAVA_FLOW_STREAMS.find((s) => s.kind === 'waterfall')!;
  assert.ok(waterfall, 'Deve esistere la cascata lavica');
  const startPt = samplePolyline(waterfall.points, 0);
  const midPt = samplePolyline(waterfall.points, 0.5);
  const endPt = samplePolyline(waterfall.points, 1);
  assert.equal(startPt.x, waterfall.points[0].x);
  assert.equal(startPt.y, waterfall.points[0].y);
  assert.equal(endPt.x, waterfall.points[waterfall.points.length - 1].x);
  assert.equal(endPt.y, waterfall.points[waterfall.points.length - 1].y);
  assert.ok(midPt.y > startPt.y && midPt.y < endPt.y, 'La cascata scorre dall alto verso il basso');
  assert.ok(Math.abs(Math.hypot(midPt.tx, midPt.ty) - 1) < 1e-6);

  // Fulmini vulcanici: attivi nella finestra di scarica, spenti fuori ciclo, geometria biforcuta deterministica
  const bolt = VOLCANIC_LIGHTNING_BOLTS[0];
  const strikeTime = bolt.cycleSec - bolt.phaseOffsetSec + bolt.flashDurationSec * 0.2;
  const activeState = evaluateLightningState(strikeTime, bolt);
  assert.equal(activeState.active, true);
  assert.ok(activeState.intensity > 0.5 && activeState.skyFlashAlpha > 0);

  const quietState = evaluateLightningState(strikeTime + bolt.flashDurationSec + 0.5, bolt);
  assert.equal(quietState.active, false);
  assert.equal(quietState.intensity, 0);

  const poly1 = buildLightningPolyline(bolt, activeState.strikeSeed);
  const poly2 = buildLightningPolyline(bolt, activeState.strikeSeed);
  assert.deepEqual(poly1, poly2);
  assert.equal(poly1.main.length, bolt.segments + 1);
  assert.ok(poly1.branch.length >= 3);
});






