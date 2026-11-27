/**
 * Simulatore offline di bilanciamento per la Modalità Run di Devil's Ball.
 * Eseguibile con: npx --yes tsx src/game/runSimulator.ts
 *
 * Simula 400 run complete per ciascuno dei 3 profili giocatore:
 * - Principiante (target vittoria: 5–10%)
 * - Medio (target vittoria: 20–35%)
 * - Esperto (target vittoria: 50–65%)
 *
 * Legge direttamente i parametri da runConfig.ts, relicsData.ts, modifierPipeline.ts e runLogic.ts,
 * stampa tasso di vittoria, sopravvivenza per girone, reliquie più/meno scelte,
 * combinazioni anomale e suggerimenti numerici SENZA modificare alcun file di configurazione.
 */

import { GAME_CONFIG, type BotDifficulty } from '../config/gameConfig.ts';
import { RUN_CONFIG } from '../config/runConfig.ts';
import { createSeededRng } from './gameLogic.ts';
import type { ComputedRunModifiers } from './modifierPipeline.ts';
import { RARE_RELICS, RUN_CHARACTERS, UPGRADE_BY_ID } from './relicsData.ts';
import {
  advanceToNextGirone,
  applyUpgradeToRun,
  createDefaultMetaProgress,
  createNewRun,
  generateRewardOffers,
  generateShopOffers,
  getActiveRunModifiers,
  getGironeConfig,
  purchaseShopOffer,
  resolveGironeResult,
  type ActiveRunState,
  type GironeMatchReport,
  type RunMetaProgress,
} from './runLogic.ts';

interface SkillProfile {
  id: string;
  label: string;
  targetMinPct: number;
  targetMaxPct: number;
  baseSuccessProb: number;
  basePerfectProb: number;
  speedSensitivity: number;
  foulProb: number;
  smartShopper: number;
}

const SKILL_PROFILES: readonly SkillProfile[] = [
  {
    id: 'beginner',
    label: 'Principiante',
    targetMinPct: 5,
    targetMaxPct: 10,
    baseSuccessProb: 0.855,
    basePerfectProb: 0.15,
    speedSensitivity: 0.24,
    foulProb: 0.045,
    smartShopper: 0.3,
  },
  {
    id: 'medium',
    label: 'Medio',
    targetMinPct: 20,
    targetMaxPct: 35,
    baseSuccessProb: 0.895,
    basePerfectProb: 0.28,
    speedSensitivity: 0.16,
    foulProb: 0.024,
    smartShopper: 0.65,
  },
  {
    id: 'expert',
    label: 'Esperto',
    targetMinPct: 50,
    targetMaxPct: 65,
    baseSuccessProb: 0.935,
    basePerfectProb: 0.44,
    speedSensitivity: 0.1,
    foulProb: 0.012,
    smartShopper: 0.92,
  },
];

function scoreUpgradeForBotPlayer(
  upgradeId: string,
  profile: SkillProfile,
  rng: () => number
): number {
  const def = UPGRADE_BY_ID[upgradeId];
  if (!def) return 0;

  let baseScore = def.rarity === 'rare' ? 1.35 : def.rarity === 'common' ? 1.0 : 0.72;
  if (upgradeId === 'cuore_di_fuoco' || upgradeId === 'cuore_di_riserva' || upgradeId === 'corno_doro') {
    baseScore += 0.45;
  } else if (upgradeId === 'gambe_lunghe' || upgradeId === 'riflessi' || upgradeId === 'muro_di_ghisa') {
    baseScore += 0.35;
  } else if (upgradeId === 'calamita' || upgradeId === 'tregua' || upgradeId === 'scudetto') {
    baseScore += 0.28;
  } else if (upgradeId === 'scommessa' || upgradeId === 'magnete_danime') {
    baseScore += profile.id === 'expert' ? 0.25 : -0.25;
  }

  const noise = (rng() - 0.5) * (1.2 - profile.smartShopper);
  return baseScore + noise;
}

function getBotDefenseProb(diff: BotDifficulty, flightSec: number, penalty: number): number {
  const bp = GAME_CONFIG.bots[diff];
  // Modella la probabilità reale di errore del bot da botAI.ts: failChance + errore di tempismo/reazione su voli rapidi
  const reactionStress = Math.max(0, (bp.reactionMs / 1000 - flightSec * 0.24) * 0.35);
  const timingMissProb = Math.max(0, (bp.timingErrorMs - 40) / 700);
  const speedStress = Math.max(0, (1.15 - flightSec) * 0.16);
  const missProb = Math.min(
    0.55,
    Math.max(0.04, bp.failChance + reactionStress + timingMissProb + speedStress + penalty)
  );
  return 1 - missProb;
}

interface SimBot {
  id: string;
  diff: BotDifficulty;
  lives: number;
  isBoss: boolean;
  echoPenalty: number;
  flameTimer: number;
}

function simulateGirone(
  run: ActiveRunState,
  profile: SkillProfile,
  mods: ComputedRunModifiers,
  rng: () => number
): GironeMatchReport {
  const gCfg = getGironeConfig(run.currentGirone);

  let humanLives = run.lives;
  let humanShield = mods.startGironeShield;
  let spareHeartLeft = mods.spareHeartPerGirone;
  let spareHeartTriggered = false;
  let freeFoulLeft = mods.freeFoulPerGirone;
  let doublePlayLeft = mods.doublePlayPerGirone;
  let truceHitsLeft = 0;

  const bots: SimBot[] = gCfg.botDifficulties.map((diff, idx) => ({
    id: `bot_${idx}`,
    diff,
    lives: gCfg.isFinalBoss ? (gCfg.bossLives ?? RUN_CONFIG.bossRules.devilLives) : GAME_CONFIG.match.defaultLives,
    isBoss: gCfg.isFinalBoss,
    echoPenalty: 0,
    flameTimer: 0,
  }));

  let flightSec = GAME_CONFIG.ball.initialFlightSec / mods.ballInitialSpeedMult;
  let elapsedSec = 0;
  let perfectHits = 0;
  let perfectStreak = 0;
  let maxPerfectStreak = 0;
  let totalHits = 0;
  let livesLostInGirone = 0;
  const bossInterval = gCfg.bossDisturbanceIntervalSec ?? RUN_CONFIG.bossRules.devilDisturbanceIntervalSec;
  let nextBossDisturbance = bossInterval;

  const isDenseFog = gCfg.isMiniBoss && run.miniBossRuleId === 'dense_fog';
  const isHomeFlames = gCfg.isMiniBoss && run.miniBossRuleId === 'home_flames';
  const isDoubleBall = gCfg.isMiniBoss && run.miniBossRuleId === 'double_ball_forever';

  // Fattore di difesa del giocatore guidato dai modificatori reali di modifierPipeline
  const defenseBonus =
    (mods.moveSpeedMult - 1) * 0.16 +
    (mods.catchRadiusMult - 1) * 0.14 +
    (mods.allTimingWindowMult - 1) * 0.22 +
    (mods.earlyGraceMs > 0 ? 0.038 : 0) +
    (mods.ignoreCurveDelay ? 0.018 : 0) +
    (mods.ignoreWind ? 0.012 : 0) +
    (mods.sectorWidthWeight < 1 ? -0.025 : 0);

  let safetyLoop = 0;
  while (humanLives > 0 && bots.some((b) => b.lives > 0) && safetyLoop < 320) {
    safetyLoop += 1;
    const aliveBots = bots.filter((b) => b.lives > 0);
    const totalAlive = aliveBots.length + 1;

    const stepSec = Math.max(gCfg.minFlightSec, flightSec) * (isDoubleBall ? 0.74 : 1);
    elapsedSec += stepSec;

    let bossDisturbanceActive = false;
    if (gCfg.isFinalBoss && elapsedSec >= nextBossDisturbance) {
      nextBossDisturbance += bossInterval;
      bossDisturbanceActive = true;
    }

    const humanTargetedProb = 1 / totalAlive + (totalAlive === 2 ? 0.02 : 0);
    const isHumanTarget = rng() < humanTargetedProb;

    if (isHumanTarget) {
      const effectiveFlight =
        truceHitsLeft > 0 ? flightSec * (1 + mods.truceSlowPct) : flightSec;
      if (truceHitsLeft > 0) truceHitsLeft -= 1;

      const speedPenalty = Math.max(0, (1.25 - effectiveFlight) * profile.speedSensitivity);
      const miniFogPenalty = isDenseFog && !mods.ignoreFog ? 0.048 : 0;
      const miniFlamesPenalty = isHomeFlames ? 0.032 : 0;
      const miniDoublePenalty = isDoubleBall ? 0.036 : 0;
      const bossDistPenalty =
        bossDisturbanceActive && !mods.ignoreWind && !mods.ignoreFog ? 0.055 : 0;

      const successProb = Math.max(
        0.35,
        Math.min(
          0.985,
          profile.baseSuccessProb +
            defenseBonus -
            speedPenalty -
            miniFogPenalty -
            miniFlamesPenalty -
            miniDoublePenalty -
            bossDistPenalty
        )
      );

      if (rng() < successProb) {
        totalHits += 1;
        const effectiveFoulProb = profile.foulProb * mods.aimErrorRadiusMult;
        if (rng() < effectiveFoulProb) {
          if (freeFoulLeft > 0) {
            freeFoulLeft -= 1;
          } else if (humanShield) {
            humanShield = false;
          } else {
            humanLives = Math.max(0, humanLives - mods.lifeLossAmount);
            livesLostInGirone += mods.lifeLossAmount;
            perfectStreak = 0;
            if (mods.truceSlowHits > 0) truceHitsLeft = mods.truceSlowHits;
            if (spareHeartLeft > 0 && humanLives > 0) {
              spareHeartLeft -= 1;
              spareHeartTriggered = true;
            }
          }
          flightSec = GAME_CONFIG.ball.initialFlightSec / mods.ballInitialSpeedMult;
        } else {
          const perfectProb = Math.max(
            0.05,
            Math.min(
              0.82,
              profile.basePerfectProb * mods.perfectWindowMult * mods.allTimingWindowMult
            )
          );
          let isPerfect = rng() < perfectProb;
          if (!isPerfect && doublePlayLeft > 0 && rng() < 0.45) {
            doublePlayLeft -= 1;
            isPerfect = true;
          }

          if (isPerfect) {
            perfectHits += 1;
            perfectStreak += 1;
            maxPerfectStreak = Math.max(maxPerfectStreak, perfectStreak);
            if (mods.comboPerfectShieldEvery > 0 && perfectStreak % mods.comboPerfectShieldEvery === 0) {
              humanShield = true;
            }
            const victim = aliveBots[Math.floor(rng() * aliveBots.length)];
            if (victim) {
              if (mods.perfectEchoPenaltyPct !== 0) victim.echoPenalty = Math.abs(mods.perfectEchoPenaltyPct);
              if (mods.perfectSpawnFlameSec > 0) victim.flameTimer = mods.perfectSpawnFlameSec;
            }
          } else {
            perfectStreak = 0;
          }

          const accelDrop = (isPerfect ? 0.055 : 0.025) * mods.ballAccelerationMult;
          flightSec = Math.max(gCfg.minFlightSec, flightSec - accelDrop);
        }
      } else {
        if (humanShield) {
          humanShield = false;
        } else {
          humanLives = Math.max(0, humanLives - mods.lifeLossAmount);
          livesLostInGirone += mods.lifeLossAmount;
          perfectStreak = 0;
          if (mods.truceSlowHits > 0) truceHitsLeft = mods.truceSlowHits;
          if (spareHeartLeft > 0 && humanLives > 0) {
            spareHeartLeft -= 1;
            spareHeartTriggered = true;
          }
        }
        flightSec = GAME_CONFIG.ball.initialFlightSec / mods.ballInitialSpeedMult;
      }
    } else {
      const bot = aliveBots[Math.floor(rng() * aliveBots.length)];
      const underdogPenalty =
        mods.underdogBotPenaltyPct > 0 && humanLives < bot.lives
          ? mods.underdogBotPenaltyPct * 0.55
          : 0;
      const flamePenalty = bot.flameTimer > 0 ? 0.06 : 0;
      const echoPenalty = bot.echoPenalty * 0.65;
      bot.echoPenalty = 0;
      bot.flameTimer = Math.max(0, bot.flameTimer - stepSec);

      const botDefProb = getBotDefenseProb(
        bot.diff,
        flightSec,
        underdogPenalty + flamePenalty + echoPenalty
      );

      if (rng() < botDefProb) {
        const accelDrop = 0.028 * mods.ballAccelerationMult;
        flightSec = Math.max(gCfg.minFlightSec, flightSec - accelDrop);
      } else {
        bot.lives = Math.max(0, bot.lives - 1);
        flightSec = GAME_CONFIG.ball.initialFlightSec / mods.ballInitialSpeedMult;
      }
    }
  }

  return {
    won: humanLives > 0 && bots.every((b) => b.lives <= 0),
    livesLeft: humanLives,
    livesLostInGirone,
    perfectHits,
    maxPerfectStreak,
    totalHits,
    durationSec: Math.round(elapsedSec),
    spareHeartTriggered,
  };
}

function simulateSingleRun(
  profile: SkillProfile,
  runIndex: number,
  unlockedMeta: RunMetaProgress
): {
  won: boolean;
  reachedGirone: number;
  relicIds: string[];
  totalAnime: number;
} {
  const seed = `SIM-${profile.id.toUpperCase()}-${runIndex}`;
  const rng = createSeededRng(runIndex * 9973 + profile.id.charCodeAt(0) * 131);
  const char = RUN_CHARACTERS[runIndex % RUN_CHARACTERS.length];

  let run = createNewRun({ characterId: char.id, seed });
  let localMeta: RunMetaProgress = { ...unlockedMeta };

  while (true) {
    const mods = getActiveRunModifiers(run);
    const report = simulateGirone(run, profile, mods, rng);
    const resolved = resolveGironeResult({ run, report, meta: localMeta });
    run = resolved.run;
    localMeta = resolved.meta;

    if (run.phase === 'run_victory') {
      return {
        won: true,
        reachedGirone: RUN_CONFIG.totalGironi,
        relicIds: [...run.relicIds],
        totalAnime: run.totalAnimeEarnedInRun,
      };
    }
    if (run.phase === 'run_defeat') {
      return {
        won: false,
        reachedGirone: run.currentGirone,
        relicIds: [...run.relicIds],
        totalAnime: run.totalAnimeEarnedInRun,
      };
    }

    // Fase Ricompensa: sceglie la miglior opzione disponibile
    const rewardRes = generateRewardOffers(run, localMeta);
    run = rewardRes.run;
    const scoredRewards = [...rewardRes.offerIds]
      .map((id) => ({ id, score: scoreUpgradeForBotPlayer(id, profile, rng) }))
      .sort((a, b) => b.score - a.score);

    const bestReward = scoredRewards[0];
    if (bestReward) {
      const def = UPGRADE_BY_ID[bestReward.id];
      const replaceId =
        def?.rarity === 'rare' && run.relicIds.length >= RUN_CONFIG.maxRelics
          ? run.relicIds[0]
          : undefined;
      const applied = applyUpgradeToRun(run, bestReward.id, replaceId);
      if (applied.ok) run = applied.run;
    }

    // Fase Negozio: compra se conveniente e se ha abbastanza anime
    run = generateShopOffers(run, localMeta);
    const buyCandidates = run.shopOffers
      .map((offer, idx) => ({
        offer,
        idx,
        score: scoreUpgradeForBotPlayer(offer.upgradeId, profile, rng),
      }))
      .sort((a, b) => b.score - a.score);

    for (const cand of buyCandidates) {
      if (run.anime < cand.offer.cost) continue;
      if (cand.score < 0.7) continue;
      const def = UPGRADE_BY_ID[cand.offer.upgradeId];
      const replaceId =
        def?.rarity === 'rare' && run.relicIds.length >= RUN_CONFIG.maxRelics
          ? run.relicIds[0]
          : undefined;
      const bought = purchaseShopOffer(run, cand.idx, replaceId);
      if (bought.ok) {
        run = bought.run;
      }
    }

    run = advanceToNextGirone(run);
  }
}

function main() {
  const RUNS_PER_PROFILE = 400;

  const fullMeta = createDefaultMetaProgress();
  fullMeta.unlockedCharacterIds = RUN_CHARACTERS.map((c) => c.id);
  fullMeta.unlockedRelicIds = RARE_RELICS.map((r) => r.id);

  const relicStats = new Map<string, { picks: number; wins: number }>();
  const pairStats = new Map<string, { picks: number; wins: number }>();
  for (const r of RARE_RELICS) {
    relicStats.set(r.id, { picks: 0, wins: 0 });
  }

  console.log('======================================================================');
  console.log("  DEVIL'S BALL — SIMULATORE BILANCIAMENTO MODALITÀ RUN");
  console.log(`  (${RUNS_PER_PROFILE} run complete x 3 profili = ${RUNS_PER_PROFILE * 3} run totali)`);
  console.log('======================================================================\n');

  const profileSummaries: Array<{
    profile: SkillProfile;
    winPct: number;
    gironeSurvival: number[];
    avgAnime: number;
  }> = [];

  for (const profile of SKILL_PROFILES) {
    let wins = 0;
    let totalAnimeSum = 0;
    const reachedCounts = [0, 0, 0, 0, 0];

    for (let i = 0; i < RUNS_PER_PROFILE; i++) {
      const res = simulateSingleRun(profile, i + 1, fullMeta);
      if (res.won) wins += 1;
      totalAnimeSum += res.totalAnime;
      for (let g = 1; g <= res.reachedGirone; g++) {
        reachedCounts[g - 1] += 1;
      }

      if (profile.id !== 'beginner') {
        for (const rId of res.relicIds) {
          const st = relicStats.get(rId);
          if (st) {
            st.picks += 1;
            if (res.won) st.wins += 1;
          }
        }
        const sorted = [...res.relicIds].sort();
        for (let a = 0; a < sorted.length; a++) {
          for (let b = a + 1; b < sorted.length; b++) {
            const key = `${sorted[a]} + ${sorted[b]}`;
            const pSt = pairStats.get(key) ?? { picks: 0, wins: 0 };
            pSt.picks += 1;
            if (res.won) pSt.wins += 1;
            pairStats.set(key, pSt);
          }
        }
      }
    }

    const winPct = (wins / RUNS_PER_PROFILE) * 100;
    const gironeSurvival = reachedCounts.map((c) => (c / RUNS_PER_PROFILE) * 100);
    const avgAnime = totalAnimeSum / RUNS_PER_PROFILE;
    profileSummaries.push({ profile, winPct, gironeSurvival, avgAnime });

    const inRange =
      winPct >= profile.targetMinPct && winPct <= profile.targetMaxPct ? 'IN TARGET' : 'FUORI TARGET';
    console.log(
      `[${profile.label.toUpperCase()}] Vittoria: ${winPct.toFixed(1)}% (target ${profile.targetMinPct}-${profile.targetMaxPct}%) -> ${inRange} | Anime medie: ${avgAnime.toFixed(0)}`
    );
    console.log(
      `   Accesso Gironi: G1=${gironeSurvival[0].toFixed(0)}% | G2=${gironeSurvival[1].toFixed(0)}% | G3(Mini-Boss)=${gironeSurvival[2].toFixed(0)}% | G4=${gironeSurvival[3].toFixed(0)}% | G5(Diavolo)=${gironeSurvival[4].toFixed(0)}%`
    );
  }

  const rankedRelics = Array.from(relicStats.entries())
    .map(([id, st]) => ({
      id,
      name: UPGRADE_BY_ID[id]?.name ?? id,
      picks: st.picks,
      winRate: st.picks > 0 ? (st.wins / st.picks) * 100 : 0,
    }))
    .sort((a, b) => b.picks - a.picks);

  console.log('\n--- RELIQUIE PIÙ SCELTE (Top 5) ---');
  for (const r of rankedRelics.slice(0, 5)) {
    console.log(`  • ${r.name}: ${r.picks} scelte | Win-rate: ${r.winRate.toFixed(1)}%`);
  }

  console.log('\n--- RELIQUIE MENO SCELTE (Bottom 5) ---');
  for (const r of rankedRelics.slice(-5).reverse()) {
    console.log(`  • ${r.name}: ${r.picks} scelte | Win-rate: ${r.winRate.toFixed(1)}%`);
  }

  const combos = Array.from(pairStats.entries())
    .filter(([, st]) => st.picks >= 12)
    .map(([pair, st]) => ({
      pair,
      picks: st.picks,
      winRate: (st.wins / st.picks) * 100,
    }))
    .sort((a, b) => b.winRate - a.winRate);

  console.log('\n--- COMBINAZIONI PIÙ FORTI / ANOMALE (>= 12 run) ---');
  for (const c of combos.slice(0, 4)) {
    console.log(`  • ${c.pair}: ${c.winRate.toFixed(1)}% win-rate (${c.picks} run)`);
  }

  console.log('\n--- COMBINAZIONI PIÙ DEBOLI (>= 12 run) ---');
  for (const c of combos.slice(-3).reverse()) {
    console.log(`  • ${c.pair}: ${c.winRate.toFixed(1)}% win-rate (${c.picks} run)`);
  }

  console.log('\n--- SUGGERIMENTI DI RITOCCHI NUMERICI (solo proposta, runConfig.ts invariato) ---');
  const suggestions: string[] = [];
  for (const s of profileSummaries) {
    if (s.winPct > s.profile.targetMaxPct) {
      suggestions.push(
        `${s.profile.label} vince troppo (${s.winPct.toFixed(1)}% > ${s.profile.targetMaxPct}%): valutare minFlightSec Girone 4 da 0.68s a 0.62s o aumentare le vite de Il Diavolo da 5 a 6.`
      );
    } else if (s.winPct < s.profile.targetMinPct) {
      suggestions.push(
        `${s.profile.label} vince poco (${s.winPct.toFixed(1)}% < ${s.profile.targetMinPct}%): valutare +1 scudo bonus dopo Girone 3 o aumentare devilDisturbanceIntervalSec da 20s a 24s.`
      );
    }
  }

  const topRelic = [...rankedRelics].filter((r) => r.picks >= 25).sort((a, b) => b.winRate - a.winRate)[0];
  const lowRelic = [...rankedRelics].filter((r) => r.picks >= 25).sort((a, b) => a.winRate - b.winRate)[0];
  if (topRelic && topRelic.winRate > 68) {
    suggestions.push(
      `Reliquia "${topRelic.name}" sopra media (${topRelic.winRate.toFixed(1)}% win-rate): valutare aumento prezzo negozio di +3 anime.`
    );
  }
  if (lowRelic && lowRelic.winRate < 35) {
    suggestions.push(
      `Reliquia "${lowRelic.name}" sotto media (${lowRelic.winRate.toFixed(1)}% win-rate): valutare leggero buff o prezzo negozio ridotto di -3 anime.`
    );
  }

  if (suggestions.length === 0) {
    suggestions.push('Tutti i profili e le reliquie risultano bilanciati nei target previsti.');
  }

  for (const line of suggestions) {
    console.log(`  -> ${line}`);
  }
}

main();
