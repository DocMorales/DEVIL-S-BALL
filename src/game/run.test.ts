import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RUN_CONFIG } from '../config/runConfig.ts';
import { evaluateBallPosition } from './ballPath.ts';
import { planBotResponse } from './botAI.ts';
import {
  applyLifeLossToPlayer,
  computeNextFlightDurationSec,
  computeSectors,
  judgeTiming,
} from './gameLogic.ts';
import { computeRunModifiers } from './modifierPipeline.ts';
import {
  COMMON_UPGRADES,
  CURSE_UPGRADES,
  RARE_RELICS,
  RUN_ACHIEVEMENTS,
  RUN_CHARACTERS,
} from './relicsData.ts';
import {
  advanceToNextGirone,
  applyUpgradeToRun,
  calculateGironeAnimeBreakdown,
  createDefaultMetaProgress,
  createNewRun,
  generateRewardOffers,
  generateShopOffers,
  getDailyRunSeed,
  getRomeDateKey,
  getShopRerollCost,
  isCharacterUnlocked,
  isRelicUnlocked,
  purchaseShopOffer,
  rerollShop,
  resolveGironeResult,
  rollMiniBossRule,
} from './runLogic.ts';
import {
  exportRunSaveJson,
  importRunSaveJson,
  loadRunSave,
  migrateRunSave,
  resetRunSave,
  saveRunSave,
} from './runSave.ts';
import type { BallFlight, PlayerState } from './types.ts';

function makeDummyPlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: 'human',
    name: 'NINA',
    isHuman: true,
    presetId: 5,
    lives: 3,
    maxLives: 3,
    isAlive: true,
    hasShield: false,
    pos: { x: 0, y: 0.5 },
    vel: { x: 0, y: 0 },
    angle: Math.PI / 2,
    radius: 0.5,
    targetAngle: Math.PI / 2,
    targetRadius: 0.5,
    animState: 'idle',
    animTimer: 0,
    hitFlashTimer: 0,
    squashX: 1,
    squashY: 1,
    walkPhase: 0,
    devilCooldownSec: 0,
    devilNextBotActionSec: 0,
    eliminationOrder: null,
    emoteText: null,
    emoteTimer: 0,
    perfectHits: 0,
    totalHits: 0,
    ...overrides,
  };
}

describe('Modalità Run — Catalogo dati e Configurazione', () => {
  it('contiene esattamente 5 gironi, 8 potenziamenti normali, 15 reliquie, 3 maledizioni, 6 personaggi e 12 obiettivi', () => {
    assert.equal(RUN_CONFIG.totalGironi, 5);
    assert.equal(RUN_CONFIG.gironi.length, 5);
    assert.equal(COMMON_UPGRADES.length, 8);
    assert.equal(RARE_RELICS.length, 15);
    assert.equal(CURSE_UPGRADES.length, 3);
    assert.equal(RUN_CHARACTERS.length, 6);
    assert.equal(RUN_ACHIEVEMENTS.length, 12);

    // Girone 3 è Mini-Boss e Girone 5 è Boss Finale (Il Diavolo)
    assert.equal(RUN_CONFIG.gironi[2].isMiniBoss, true);
    assert.equal(RUN_CONFIG.gironi[4].isFinalBoss, true);
    assert.equal(RUN_CONFIG.bossRules.devilLives, 5);
    assert.equal(RUN_CONFIG.bossRules.devilDisturbanceIntervalSec, 20);
  });

  it('sblocca Nina, Rocco e Kira di default e tiene bloccati Bruno, Tito e Dante', () => {
    const meta = createDefaultMetaProgress();
    assert.equal(isCharacterUnlocked('nina', meta), true);
    assert.equal(isCharacterUnlocked('rocco', meta), true);
    assert.equal(isCharacterUnlocked('kira', meta), true);
    assert.equal(isCharacterUnlocked('bruno', meta), false);
    assert.equal(isCharacterUnlocked('tito', meta), false);
    assert.equal(isCharacterUnlocked('dante', meta), false);
  });
});

describe('Modalità Run — Determinismo con seme e Run del Giorno (Europe/Rome)', () => {
  it('produce esattamente lo stesso Mini-Boss, offerte ricompensa e offerte negozio a parità di seme', () => {
    const meta = createDefaultMetaProgress();
    const runA = createNewRun({ characterId: 'nina', seed: 'FORGIA77' });
    const runB = createNewRun({ characterId: 'nina', seed: 'FORGIA77' });

    assert.equal(runA.miniBossRuleId, runB.miniBossRuleId);
    assert.equal(rollMiniBossRule('FORGIA77'), runA.miniBossRuleId);

    const rewardA = generateRewardOffers(runA, meta);
    const rewardB = generateRewardOffers(runB, meta);
    assert.deepEqual(rewardA.offerIds, rewardB.offerIds);
    assert.equal(rewardA.offerIds.length, 3);
    assert.equal(new Set(rewardA.offerIds).size, 3);

    const shopA = generateShopOffers(rewardA.run, meta);
    const shopB = generateShopOffers(rewardB.run, meta);
    assert.deepEqual(
      shopA.shopOffers.map((o) => [o.upgradeId, o.cost]),
      shopB.shopOffers.map((o) => [o.upgradeId, o.cost])
    );
    assert.equal(shopA.shopOffers.length, 3);
    assert.equal(new Set(shopA.shopOffers.map((o) => o.upgradeId)).size, 3);
  });

  it('calcola la data Europe/Rome in formato YYYY-MM-DD e seme deterministico giornaliero', () => {
    // 2026-07-15T22:30:00Z è già 2026-07-16 00:30 CEST a Roma!
    const dateUtc = new Date('2026-07-15T22:30:00Z');
    const romeKey = getRomeDateKey(dateUtc);
    assert.equal(romeKey, '2026-07-16');

    const dailyA = getDailyRunSeed(dateUtc);
    const dailyB = getDailyRunSeed(dateUtc);
    assert.equal(dailyA.dateKey, '2026-07-16');
    assert.equal(dailyA.seed, dailyB.seed);
    assert.ok(dailyA.seed.startsWith('DAY-'));
  });
});

describe('Modalità Run — Modificatori additivi a coppie (modifierPipeline)', () => {
  it('somma in modo additivo (non moltiplicativo) velocità movimento: Nina (+10%) + Piedi veloci (+15%) + Fretta (+20%) = +45%', () => {
    const mods = computeRunModifiers({
      characterId: 'nina',
      commonUpgradeIds: ['piedi_veloci'],
      relicIds: ['fretta'],
      curseIds: [],
      nextGironeTemporaryIds: [],
    });
    assert.ok(Math.abs(mods.moveSpeedMult - 1.45) < 1e-6);
    assert.ok(Math.abs(mods.ballAccelerationMult - 1.25) < 1e-6);
  });

  it('somma in modo additivo raggio di presa e finestra Perfetto: Rocco (+10%) + Gambe lunghe (+20%) + Calamita (+40% presa, -20% Perfetto) + Occhio di falco (+20%)', () => {
    const mods = computeRunModifiers({
      characterId: 'rocco',
      commonUpgradeIds: ['gambe_lunghe', 'occhio_di_falco'],
      relicIds: ['calamita'],
      curseIds: [],
      nextGironeTemporaryIds: [],
    });
    // Presa: 1 + 0.10 + 0.20 + 0.40 = 1.70
    assert.ok(Math.abs(mods.catchRadiusMult - 1.7) < 1e-6);
    // Perfetto: 1 + 0.20 - 0.20 = 1.00
    assert.ok(Math.abs(mods.perfectWindowMult - 1.0) < 1e-6);
  });

  it('somma in modo additivo finestre tempismo: Kira (+10% Perfetto) + Occhio di falco (+20% Perfetto) + Riflessi (+15% tutte)', () => {
    const mods = computeRunModifiers({
      characterId: 'kira',
      commonUpgradeIds: ['occhio_di_falco', 'riflessi'],
      relicIds: [],
      curseIds: [],
      nextGironeTemporaryIds: [],
    });
    assert.ok(Math.abs(mods.perfectWindowMult - 1.3) < 1e-6);
    assert.ok(Math.abs(mods.allTimingWindowMult - 1.15) < 1e-6);
  });

  it('somma in modo additivo bonus anime: Tito (+15%) + Magnete (+25%) + Settore stretto (+30%) = +70%', () => {
    const mods = computeRunModifiers({
      characterId: 'tito',
      commonUpgradeIds: [],
      relicIds: ['magnete_danime'],
      curseIds: ['settore_stretto'],
      nextGironeTemporaryIds: [],
    });
    assert.ok(Math.abs(mods.animePctBonus - 0.7) < 1e-6);
    assert.ok(Math.abs(mods.sectorWidthWeight - 0.9) < 1e-6);
  });

  it('combina Palla pesante (+15% velocità iniziale) e Mira stabile (-15% errore) senza conflitti', () => {
    const mods = computeRunModifiers({
      characterId: 'nina',
      commonUpgradeIds: ['mira_stabile'],
      relicIds: [],
      curseIds: ['palla_pesante'],
      nextGironeTemporaryIds: [],
    });
    assert.ok(Math.abs(mods.ballInitialSpeedMult - 1.15) < 1e-6);
    assert.ok(Math.abs(mods.aimErrorRadiusMult - 0.85) < 1e-6);
  });

  it('combina Scommessa temporanea con Scudetto, Dante e Muro di ghisa senza conflitti', () => {
    const mods = computeRunModifiers({
      characterId: 'dante',
      commonUpgradeIds: ['taglio_fine'],
      relicIds: ['muro_di_ghisa'],
      curseIds: [],
      nextGironeTemporaryIds: ['scudetto', 'scommessa'],
    });
    assert.equal(mods.ignoreCurveDelay, true);
    assert.equal(mods.startGironeShield, true);
    assert.equal(mods.animeGironeMultiplier, 2);
    assert.equal(mods.lifeLossAmount, 2);
    assert.equal(mods.earlyGraceMs, 80);
  });
});

describe('Modalità Run — Formula Anime, Negozio, Limite 4 Reliquie e Vita tra Gironi', () => {
  it('calcola correttamente la formula anime (base 10 + 2/Perfetto cap 20 + 5/vita + 5 se <90s + Cronometro + moltiplicatori)', () => {
    const mods = computeRunModifiers({
      characterId: 'tito', // +15% anime
      commonUpgradeIds: [],
      relicIds: ['cronometro'], // +1 anime per perfetto
      curseIds: [],
      nextGironeTemporaryIds: ['scommessa'], // x2 girone
    });

    const b = calculateGironeAnimeBreakdown({
      perfectHits: 14, // 14*2 = 28 -> cap a 20, cronometro +14
      remainingLives: 3, // 3*5 = 15
      durationSec: 72, // < 90 -> +5
      modifiers: mods,
    });

    assert.equal(b.base, 10);
    assert.equal(b.perfectBonus, 20);
    assert.equal(b.livesBonus, 15);
    assert.equal(b.speedBonus, 5);
    assert.equal(b.cronometroBonus, 14);
    assert.equal(b.subtotal, 64);
    // round(64 * 1.15 * 2) = round(147.2) = 147
    assert.equal(b.totalEarned, 147);
  });

  it('impone limite massimo di 4 reliquie e supporta la sostituzione (ripristinando maxLives se sostituisci Magnete)', () => {
    let run = createNewRun({ characterId: 'nina', seed: 'RELIC4' });
    const r1 = applyUpgradeToRun(run, 'corno_doro');
    assert.equal(r1.ok, true);
    run = r1.ok ? r1.run : run;

    const r2 = applyUpgradeToRun(run, 'tregua');
    assert.equal(r2.ok, true);
    run = r2.ok ? r2.run : run;

    const r3 = applyUpgradeToRun(run, 'ombrello');
    assert.equal(r3.ok, true);
    run = r3.ok ? r3.run : run;

    const r4 = applyUpgradeToRun(run, 'magnete_danime');
    assert.equal(r4.ok, true);
    run = r4.ok ? r4.run : run;
    assert.equal(run.relicIds.length, 4);
    assert.equal(run.maxLives, 2); // Magnete -1 vita max

    // La 5ª reliquia senza sostituzione deve fallire con RELIC_SLOTS_FULL
    const blocked = applyUpgradeToRun(run, 'occhiali_da_sole');
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.reason, 'RELIC_SLOTS_FULL');

    // Sostituendo Magnete con Occhiali da sole torniamo a 3 vite massime
    const replaced = applyUpgradeToRun(run, 'occhiali_da_sole', 'magnete_danime');
    assert.equal(replaced.ok, true);
    if (replaced.ok) {
      assert.equal(replaced.run.relicIds.length, 4);
      assert.equal(replaced.run.relicIds.includes('magnete_danime'), false);
      assert.equal(replaced.run.relicIds.includes('occhiali_da_sole'), true);
      assert.equal(replaced.run.maxLives, 3);
    }
  });

  it('gestisce acquisto negozio e costo Rimescola crescente (5 -> 7 -> 9)', () => {
    const meta = createDefaultMetaProgress();
    let run = createNewRun({ characterId: 'nina', seed: 'SHOP99' });
    run = { ...run, anime: 100 };
    run = generateShopOffers(run, meta);

    assert.equal(getShopRerollCost(run), 5);
    const rerolled1 = rerollShop(run, meta);
    assert.ok(rerolled1);
    assert.equal(rerolled1.anime, 95);
    assert.equal(getShopRerollCost(rerolled1), 7);

    const rerolled2 = rerollShop(rerolled1, meta);
    assert.ok(rerolled2);
    assert.equal(rerolled2.anime, 88);
    assert.equal(getShopRerollCost(rerolled2), 9);

    const firstOfferCost = rerolled2.shopOffers[0].cost;
    const bought = purchaseShopOffer(rerolled2, 0);
    assert.equal(bought.ok, true);
    if (bought.ok) {
      assert.equal(bought.run.anime, 88 - firstOfferCost);
      assert.equal(bought.run.shopOffers[0].purchased, true);
      assert.equal(bought.run.shopPurchasesInRun, 1);

      const doubleBuy = purchaseShopOffer(bought.run, 0);
      assert.equal(doubleBuy.ok, false);
      if (!doubleBuy.ok) assert.equal(doubleBuy.reason, 'ALREADY_BOUGHT');
    }
  });

  it('conserva le vite tra gironi, cura +1 fino al massimo, applica Cuore di riserva e avanza fino a vittoria', () => {
    let meta = createDefaultMetaProgress();
    let run = createNewRun({ characterId: 'nina', seed: 'VICTORY1' });

    // Girone 1 vinto con 1 vita rimasta + Cuore di riserva scattato -> 1 + 1 (cuore) + 1 (cura) = 3/3
    const res1 = resolveGironeResult({
      run,
      meta,
      report: {
        won: true,
        livesLeft: 1,
        livesLostInGirone: 2,
        perfectHits: 5,
        maxPerfectStreak: 3,
        totalHits: 12,
        durationSec: 65,
        spareHeartTriggered: true,
      },
    });
    assert.equal(res1.run.phase, 'girone_victory');
    assert.equal(res1.run.lives, 3);
    assert.equal(res1.run.lastGironeSpareHeartRestored, true);
    assert.equal(res1.run.lastGironeHealed, 1);
    meta = res1.meta;
    run = advanceToNextGirone(res1.run);
    assert.equal(run.currentGirone, 2);
    assert.equal(run.phase, 'map');

    // Simuliamo la vittoria al Girone 5 (Il Diavolo) + 10 perfetti di fila -> sblocca Dante & Doppio gioco!
    run = { ...run, currentGirone: 5 };
    const res5 = resolveGironeResult({
      run,
      meta,
      report: {
        won: true,
        livesLeft: 2,
        livesLostInGirone: 1,
        perfectHits: 10,
        maxPerfectStreak: 10,
        totalHits: 18,
        durationSec: 80,
        spareHeartTriggered: false,
      },
    });
    assert.equal(res5.run.phase, 'run_victory');
    assert.equal(isCharacterUnlocked('bruno', res5.meta), true);
    assert.equal(isCharacterUnlocked('dante', res5.meta), true);
    assert.equal(isRelicUnlocked('doppio_gioco', res5.meta), true);
    assert.ok(res5.newlyUnlockedCharacters.includes('dante'));
    assert.ok(res5.newlyUnlockedRelics.includes('doppio_gioco'));
  });
});

describe('Modalità Run — Hook non distruttivi su gameLogic, ballPath e botAI', () => {
  it('computeSectors riduce solo il settore umano del 10% con Settore stretto mantenendo copertura 2π', () => {
    const sectors = computeSectors(['human', 'b1', 'b2', 'b3'], { human: 0.9 });
    assert.equal(sectors.length, 4);
    const totalSpan = sectors.reduce((acc, s) => acc + s.halfSweep * 2, 0);
    assert.ok(Math.abs(totalSpan - Math.PI * 2) < 1e-6);

    const humanSpan = sectors[0].halfSweep * 2;
    const botSpan = sectors[1].halfSweep * 2;
    assert.ok(Math.abs(humanSpan / botSpan - 0.9) < 1e-6);
  });

  it('judgeTiming applica Muro di ghisa (earlyGraceMs = 80) senza rompere il comportamento base', () => {
    // -290ms prima dell'atterraggio (normalMs = 250): base -> EARLY; con Muro di ghisa (+80ms = 330ms) -> NORMAL!
    assert.equal(judgeTiming(-290), 'EARLY');
    assert.equal(judgeTiming(-290, { earlyGraceMs: 80 }), 'NORMAL');
  });

  it('evaluateBallPosition rispetta Nebbia fitta (ultimi 500ms) e Occhiali da sole / Taglio fine', () => {
    const flight: BallFlight = {
      id: 'f1',
      isExtraBall: false,
      from: { x: 0, y: -0.5 },
      to: { x: 0, y: 0.5 },
      startMs: 0,
      durationMs: 1400,
      curve: 'left',
      kickerId: 'b1',
      intendedTargetId: 'human',
      isServe: false,
      isGlowingChaos: false,
      isFireball: false,
    };

    // A t=400ms (restano 1000ms > 500ms): con Nebbia fitta (solo ultimi 500ms visibili) è nascosto!
    const foggyFar = evaluateBallPosition(flight, 400, false, { denseFogLastMs: 500 });
    assert.equal(foggyFar.indicatorVisible, false);

    // A t=1050ms (restano 350ms <= 500ms): con Nebbia fitta appare negli ultimi 500ms!
    const foggyNear = evaluateBallPosition(flight, 1050, false, { denseFogLastMs: 500 });
    assert.equal(foggyNear.indicatorVisible, true);

    // Con Occhiali da sole (ignoreFog: true) + Taglio fine l'indicatore rimane visibile anche con Nebbia attiva!
    const clear = evaluateBallPosition(flight, 1050, true, {
      ignoreFog: true,
    });
    assert.equal(clear.indicatorVisible, true);

    // A t=200ms (14% volo) con palla curva: base nascosto (curva appare al 50%), con Taglio fine visibile!
    const curveBase = evaluateBallPosition(flight, 200, false);
    const curveTaglio = evaluateBallPosition(flight, 200, false, { ignoreCurveDelay: true });
    assert.equal(curveBase.indicatorVisible, false);
    assert.equal(curveTaglio.indicatorVisible, true);
  });

  it('applyLifeLossToPlayer applica Scommessa (-2 vite) ma lo Scudo assorbe il colpo', () => {
    const p1 = makeDummyPlayer({ lives: 3, hasShield: false });
    const res1 = applyLifeLossToPlayer(p1, 2);
    assert.equal(res1.shieldAbsorbed, false);
    assert.equal(p1.lives, 1);

    const p2 = makeDummyPlayer({ lives: 3, hasShield: true });
    const res2 = applyLifeLossToPlayer(p2, 2);
    assert.equal(res2.shieldAbsorbed, true);
    assert.equal(p2.lives, 3);
    assert.equal(p2.hasShield, false);
  });

  it('computeNextFlightDurationSec rispetta minFlightSecOverride (es. Girone 1: 0.78s)', () => {
    const next = computeNextFlightDurationSec(0.79, {
      quality: 'NORMAL',
      isSuddenDeathDuel: false,
      isFireball: false,
      minFlightSecOverride: 0.78,
    });
    assert.equal(next.nextBaseDurationSec, 0.78);
  });

  it('planBotResponse accetta penalità Fiato sul collo ed Eco senza errori', () => {
    const human = makeDummyPlayer({ id: 'human', isHuman: true });
    const bot = makeDummyPlayer({ id: 'b1', isHuman: false });
    const sectors = computeSectors(['human', 'b1']);
    const flight: BallFlight = {
      id: 'f2',
      isExtraBall: false,
      from: { x: 0, y: 0.5 },
      to: { x: 0, y: -0.5 },
      startMs: 1000,
      durationMs: 1200,
      curve: 'straight',
      kickerId: 'human',
      intendedTargetId: 'b1',
      isServe: false,
      isGlowingChaos: false,
      isFireball: false,
    };

    const plan = planBotResponse({
      bot,
      flight,
      difficulty: 'medium',
      players: [human, bot],
      sectors,
      isFogActive: false,
      precisionPenalty: 0.1,
      echoWindowPenalty: -0.1,
      rng: () => 0.5,
    });
    assert.equal(typeof plan.willFail, 'boolean');
    assert.equal(typeof plan.scheduledKickMs, 'number');
  });
});

describe('Modalità Run — Salvataggio versionato, export/import e gestione corruzione', () => {
  it('esporta, importa e migra correttamente senza perdere dati', () => {
    const meta = createDefaultMetaProgress();
    meta.careerAnime = 520;
    const run = createNewRun({ characterId: 'nina', seed: 'SAVE1' });
    const saved = {
      version: 1,
      updatedAt: new Date().toISOString(),
      activeRun: run,
      meta,
    };

    const json = exportRunSaveJson(saved);
    const imported = importRunSaveJson(json);
    assert.equal(imported.ok, true);
    if (imported.ok) {
      assert.equal(imported.data.meta.careerAnime, 520);
      assert.equal(imported.data.activeRun?.seed, 'SAVE1');
      // Tito sbloccato automaticamente da syncMetaUnlocks (>= 500 anime)
      assert.equal(isCharacterUnlocked('tito', imported.data.meta), true);
    }
  });

  it('gestisce JSON corrotto o storage illeggibile senza lanciare eccezioni', () => {
    const badImport = importRunSaveJson('{corrotto!!!');
    assert.equal(badImport.ok, false);

    const fakeStorage = new Map<string, string>();
    fakeStorage.set(RUN_CONFIG.storageKey, '{not-json');
    const recovered = loadRunSave({ getItem: (k) => fakeStorage.get(k) ?? null });
    assert.equal(recovered.version, RUN_CONFIG.saveVersion);
    assert.equal(recovered.activeRun, null);
    assert.equal(recovered.meta.careerAnime, 0);

    // Salva e azzera
    const ok = saveRunSave(recovered, { setItem: (k, v) => fakeStorage.set(k, v) });
    assert.equal(ok, true);
    const wiped = resetRunSave({
      setItem: (k, v) => fakeStorage.set(k, v),
      removeItem: (k) => fakeStorage.delete(k),
    });
    assert.equal(wiped.meta.careerAnime, 0);

    // Migrazione di una run salvata in stato 'playing' -> riparte sicura in 'map'
    const migrated = migrateRunSave({
      version: 1,
      activeRun: { ...createNewRun({ characterId: 'nina', seed: 'PLAY1' }), phase: 'playing' },
      meta: {},
    });
    assert.equal(migrated.activeRun?.phase, 'map');
  });
});
