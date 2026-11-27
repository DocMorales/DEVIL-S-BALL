import { RUN_CONFIG, type GironeConfig, type MiniBossRuleId } from '../config/runConfig.ts';
import { createSeededRng } from './gameLogic.ts';
import { computeRunModifiers, type ComputedRunModifiers } from './modifierPipeline.ts';
import {
  COMMON_UPGRADES,
  CURSE_UPGRADES,
  MINI_BOSS_RULES,
  RARE_RELICS,
  RUN_CHARACTERS,
  UPGRADE_BY_ID,
  type UpgradeDefinition,
} from './relicsData.ts';

export type RunPhase =
  | 'map'
  | 'playing'
  | 'girone_victory'
  | 'reward'
  | 'shop'
  | 'run_victory'
  | 'run_defeat';

export interface ShopOffer {
  upgradeId: string;
  cost: number;
  purchased: boolean;
}

export interface GironeAnimeBreakdown {
  base: number;
  perfectHits: number;
  perfectBonus: number;
  remainingLives: number;
  livesBonus: number;
  durationSec: number;
  speedBonus: number;
  cronometroBonus: number;
  subtotal: number;
  pctMultiplier: number;
  gironeMultiplier: number;
  totalEarned: number;
}

export interface GironeMatchReport {
  won: boolean;
  livesLeft: number;
  livesLostInGirone: number;
  perfectHits: number;
  maxPerfectStreak: number;
  totalHits: number;
  durationSec: number;
  spareHeartTriggered: boolean;
}

export interface ActiveRunState {
  seed: string;
  isDaily: boolean;
  dailyDateKey: string | null; // YYYY-MM-DD (Europe/Rome)
  characterId: string;
  currentGirone: number; // 1..5
  phase: RunPhase;
  lives: number;
  maxLives: number;
  anime: number;
  totalAnimeEarnedInRun: number;
  totalPerfectsInRun: number;
  maxPerfectStreakInRun: number;
  gironiWon: number;
  shopPurchasesInRun: number;
  miniBossRuleId: MiniBossRuleId;

  commonUpgradeIds: string[];
  relicIds: string[];
  curseIds: string[];
  nextGironeTemporaryIds: string[];

  /** ID già proposti in questa run (evita duplicati nelle offerte) */
  offeredUpgradeIds: string[];

  /** Stato fase corrente tra gironi */
  rewardOfferIds: string[];
  shopOffers: ShopOffer[];
  shopRerollsUsed: number;
  lastGironeBreakdown: GironeAnimeBreakdown | null;
  lastGironeHealed: number;
  lastGironeSpareHeartRestored: boolean;

  /** Contatore deterministico per sotto-semi di estrazione */
  rngStep: number;
}

export interface DailyRunRecord {
  dateKey: string; // YYYY-MM-DD (Europe/Rome)
  bestGirone: number;
  won: boolean;
  bestAnime: number;
  characterId: string;
}

export interface RunMetaProgress {
  careerAnime: number;
  runsCompleted: number;
  runsWon: number;
  totalShopPurchases: number;
  bestPerfectStreak: number;
  unlockedAchievements: string[];
  unlockedCharacterIds: string[];
  unlockedRelicIds: string[];
  encounteredBossIds: string[];
  defeatedBossIds: string[];
  dailyRecords: Record<string, DailyRunRecord>;
  tutorialCompleted: boolean;
}

/**
 * Hash FNV-1a deterministico per trasformare un seme testuale in intero a 32 bit.
 */
export function hashSeedString(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function createRunRng(seed: string, salt: string): () => number {
  return createSeededRng(hashSeedString(`${seed}::${salt}`));
}

export function sanitizeSeed(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
  return cleaned.length >= 2 ? cleaned : generateRandomSeed();
}

export function generateRandomSeed(rng: () => number = Math.random): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(rng() * chars.length)];
  }
  return out;
}

/**
 * Restituisce la data YYYY-MM-DD corrente nel fuso orario Europe/Rome.
 */
export function getRomeDateKey(date: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: RUN_CONFIG.dailyTimezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function getDailyRunSeed(date: Date = new Date()): { dateKey: string; seed: string } {
  const dateKey = getRomeDateKey(date);
  return {
    dateKey,
    seed: `DAY-${dateKey.replace(/-/g, '')}`,
  };
}

export function createDefaultMetaProgress(): RunMetaProgress {
  return {
    careerAnime: 0,
    runsCompleted: 0,
    runsWon: 0,
    totalShopPurchases: 0,
    bestPerfectStreak: 0,
    unlockedAchievements: [],
    unlockedCharacterIds: RUN_CHARACTERS.filter((c) => c.unlockedByDefault).map((c) => c.id),
    unlockedRelicIds: RARE_RELICS.filter(
      (r) => !r.unlockAchievementId && !r.unlockCareerSouls
    ).map((r) => r.id),
    encounteredBossIds: [],
    defeatedBossIds: [],
    dailyRecords: {},
    tutorialCompleted: false,
  };
}

export function isCharacterUnlocked(charId: string, meta: RunMetaProgress): boolean {
  const def = RUN_CHARACTERS.find((c) => c.id === charId);
  if (!def) return false;
  if (def.unlockedByDefault) return true;
  if (meta.unlockedCharacterIds.includes(charId)) return true;
  if (def.unlockAchievementId && meta.unlockedAchievements.includes(def.unlockAchievementId)) {
    return true;
  }
  if (def.unlockCareerSouls !== undefined && meta.careerAnime >= def.unlockCareerSouls) {
    return true;
  }
  return false;
}

export function isRelicUnlocked(relicId: string, meta: RunMetaProgress): boolean {
  const def = UPGRADE_BY_ID[relicId];
  if (!def) return false;
  if (def.rarity !== 'rare') return true;
  if (!def.unlockAchievementId && def.unlockCareerSouls === undefined) return true;
  if (meta.unlockedRelicIds.includes(relicId)) return true;
  if (def.unlockAchievementId && meta.unlockedAchievements.includes(def.unlockAchievementId)) {
    return true;
  }
  if (def.unlockCareerSouls !== undefined && meta.careerAnime >= def.unlockCareerSouls) {
    return true;
  }
  return false;
}

export function getGironeConfig(gironeNumber: number): GironeConfig {
  const idx = Math.max(0, Math.min(RUN_CONFIG.gironi.length - 1, gironeNumber - 1));
  return RUN_CONFIG.gironi[idx];
}

export function getActiveRunModifiers(run: ActiveRunState): ComputedRunModifiers {
  return computeRunModifiers({
    characterId: run.characterId,
    commonUpgradeIds: run.commonUpgradeIds,
    relicIds: run.relicIds,
    curseIds: run.curseIds,
    nextGironeTemporaryIds: run.nextGironeTemporaryIds,
  });
}

export function rollMiniBossRule(seed: string): MiniBossRuleId {
  const rng = createRunRng(seed, 'mini_boss_rule');
  const idx = Math.floor(rng() * MINI_BOSS_RULES.length);
  return MINI_BOSS_RULES[idx].id;
}

export function createNewRun(params: {
  characterId: string;
  seed?: string;
  isDaily?: boolean;
  date?: Date;
}): ActiveRunState {
  const isDaily = Boolean(params.isDaily);
  const daily = isDaily ? getDailyRunSeed(params.date) : null;
  const seed = daily ? daily.seed : sanitizeSeed(params.seed ?? generateRandomSeed());
  const miniBossRuleId = rollMiniBossRule(seed);

  return {
    seed,
    isDaily,
    dailyDateKey: daily ? daily.dateKey : null,
    characterId: params.characterId,
    currentGirone: 1,
    phase: 'map',
    lives: RUN_CONFIG.startingLives,
    maxLives: RUN_CONFIG.startingLives,
    anime: 0,
    totalAnimeEarnedInRun: 0,
    totalPerfectsInRun: 0,
    maxPerfectStreakInRun: 0,
    gironiWon: 0,
    shopPurchasesInRun: 0,
    miniBossRuleId,
    commonUpgradeIds: [],
    relicIds: [],
    curseIds: [],
    nextGironeTemporaryIds: [],
    offeredUpgradeIds: [],
    rewardOfferIds: [],
    shopOffers: [],
    shopRerollsUsed: 0,
    lastGironeBreakdown: null,
    lastGironeHealed: 0,
    lastGironeSpareHeartRestored: false,
    rngStep: 1,
  };
}

/**
 * Calcola le anime vinte a fine girone secondo la formula del brief:
 * 10 base + 2 per Perfetto (max +20) + 5 per vita rimasta + 5 se girone < 90s,
 * più eventuali bonus Cronometro (+1 per Perfetto) e moltiplicatori percentuali/Scommessa.
 */
export function calculateGironeAnimeBreakdown(params: {
  perfectHits: number;
  remainingLives: number;
  durationSec: number;
  modifiers: ComputedRunModifiers;
}): GironeAnimeBreakdown {
  const A = RUN_CONFIG.anime;
  const base = A.baseWinReward;
  const perfectBonus = Math.min(A.perfectBonusCap, params.perfectHits * A.perPerfectHit);
  const livesBonus = Math.max(0, params.remainingLives) * A.perRemainingLife;
  const speedBonus = params.durationSec < A.speedBonusMaxSec ? A.speedBonusAmount : 0;
  const cronometroBonus = params.perfectHits * params.modifiers.perfectBonusAnime;

  const subtotal = base + perfectBonus + livesBonus + speedBonus + cronometroBonus;
  const pctMultiplier = 1 + params.modifiers.animePctBonus;
  const gironeMultiplier = params.modifiers.animeGironeMultiplier;
  const totalEarned = Math.max(1, Math.round(subtotal * pctMultiplier * gironeMultiplier));

  return {
    base,
    perfectHits: params.perfectHits,
    perfectBonus,
    remainingLives: params.remainingLives,
    livesBonus,
    durationSec: params.durationSec,
    speedBonus,
    cronometroBonus,
    subtotal,
    pctMultiplier,
    gironeMultiplier,
    totalEarned,
  };
}

function pickUniqueOffers(params: {
  count: number;
  rng: () => number;
  meta: RunMetaProgress;
  excludeIds: Set<string>;
  rareChance: number;
  curseChance: number;
}): UpgradeDefinition[] {
  const availableCommon = COMMON_UPGRADES.filter((u) => !params.excludeIds.has(u.id));
  const availableRare = RARE_RELICS.filter(
    (u) => !params.excludeIds.has(u.id) && isRelicUnlocked(u.id, params.meta)
  );
  const availableCurse = CURSE_UPGRADES.filter((u) => !params.excludeIds.has(u.id));

  const chosen: UpgradeDefinition[] = [];
  const localUsed = new Set<string>();

  const pullFrom = (pool: UpgradeDefinition[]): UpgradeDefinition | null => {
    const filtered = pool.filter((u) => !localUsed.has(u.id));
    if (filtered.length === 0) return null;
    const picked = filtered[Math.floor(params.rng() * filtered.length)];
    localUsed.add(picked.id);
    return picked;
  };

  for (let i = 0; i < params.count; i++) {
    const roll = params.rng();
    let pick: UpgradeDefinition | null = null;
    if (roll < params.curseChance) {
      pick = pullFrom(availableCurse) ?? pullFrom(availableRare) ?? pullFrom(availableCommon);
    } else if (roll < params.curseChance + params.rareChance) {
      pick = pullFrom(availableRare) ?? pullFrom(availableCommon) ?? pullFrom(availableCurse);
    } else {
      pick = pullFrom(availableCommon) ?? pullFrom(availableRare) ?? pullFrom(availableCurse);
    }
    if (pick) {
      chosen.push(pick);
    }
  }

  return chosen;
}

export function generateRewardOffers(
  run: ActiveRunState,
  meta: RunMetaProgress
): { run: ActiveRunState; offerIds: string[] } {
  const rng = createRunRng(run.seed, `reward_g${run.currentGirone}_step${run.rngStep}`);
  const exclude = new Set<string>([
    ...run.offeredUpgradeIds,
    ...run.relicIds,
    ...run.curseIds,
  ]);

  const picks = pickUniqueOffers({
    count: RUN_CONFIG.offers.rewardChoiceCount,
    rng,
    meta,
    excludeIds: exclude,
    rareChance: RUN_CONFIG.offers.rewardRareChance,
    curseChance: RUN_CONFIG.offers.rewardCurseChance,
  });

  const offerIds = picks.map((p) => p.id);
  return {
    offerIds,
    run: {
      ...run,
      rewardOfferIds: offerIds,
      offeredUpgradeIds: Array.from(new Set([...run.offeredUpgradeIds, ...offerIds])),
      rngStep: run.rngStep + 1,
    },
  };
}

function computeOfferPrice(def: UpgradeDefinition, rng: () => number): number {
  const O = RUN_CONFIG.offers;
  if (def.rarity === 'rare') {
    return O.rareCostMin + Math.floor(rng() * (O.rareCostMax - O.rareCostMin + 1));
  }
  if (def.rarity === 'curse') {
    return O.curseCostMin + Math.floor(rng() * (O.curseCostMax - O.curseCostMin + 1));
  }
  return O.commonCostMin + Math.floor(rng() * (O.commonCostMax - O.commonCostMin + 1));
}

export function generateShopOffers(
  run: ActiveRunState,
  meta: RunMetaProgress,
  isReroll: boolean = false
): ActiveRunState {
  const rng = createRunRng(run.seed, `shop_g${run.currentGirone}_step${run.rngStep}`);
  const exclude = new Set<string>([
    ...run.offeredUpgradeIds,
    ...run.relicIds,
    ...run.curseIds,
  ]);

  // Se il pool residuo è quasi esaurito dopo molti rimescola, esclude solo ciò che il giocatore già possiede
  let picks = pickUniqueOffers({
    count: RUN_CONFIG.offers.shopOfferCount,
    rng,
    meta,
    excludeIds: exclude,
    rareChance: RUN_CONFIG.offers.shopRareChance,
    curseChance: RUN_CONFIG.offers.shopCurseChance,
  });

  if (picks.length < RUN_CONFIG.offers.shopOfferCount) {
    const ownedOnly = new Set<string>([
      ...run.relicIds,
      ...run.curseIds,
      ...picks.map((p) => p.id),
    ]);
    const extra = pickUniqueOffers({
      count: RUN_CONFIG.offers.shopOfferCount - picks.length,
      rng,
      meta,
      excludeIds: ownedOnly,
      rareChance: RUN_CONFIG.offers.shopRareChance,
      curseChance: RUN_CONFIG.offers.shopCurseChance,
    });
    picks = [...picks, ...extra];
  }

  const offers: ShopOffer[] = picks.map((p) => ({
    upgradeId: p.id,
    cost: computeOfferPrice(p, rng),
    purchased: false,
  }));

  return {
    ...run,
    shopOffers: offers,
    shopRerollsUsed: isReroll ? run.shopRerollsUsed + 1 : 0,
    offeredUpgradeIds: Array.from(
      new Set([...run.offeredUpgradeIds, ...offers.map((o) => o.upgradeId)])
    ),
    rngStep: run.rngStep + 1,
  };
}

export function getShopRerollCost(run: ActiveRunState): number {
  return RUN_CONFIG.offers.rerollBaseCost + run.shopRerollsUsed * RUN_CONFIG.offers.rerollCostStep;
}

export function rerollShop(run: ActiveRunState, meta: RunMetaProgress): ActiveRunState | null {
  const cost = getShopRerollCost(run);
  if (run.anime < cost) return null;
  const paid: ActiveRunState = {
    ...run,
    anime: run.anime - cost,
  };
  return generateShopOffers(paid, meta, true);
}

/**
 * Applica un potenziamento comune, una reliquia (max 4, con eventuale sostituzione) o una maledizione.
 */
export function applyUpgradeToRun(
  run: ActiveRunState,
  upgradeId: string,
  replaceRelicId?: string
): { ok: true; run: ActiveRunState } | { ok: false; reason: 'RELIC_SLOTS_FULL' | 'INVALID' } {
  const def = UPGRADE_BY_ID[upgradeId];
  if (!def) return { ok: false, reason: 'INVALID' };

  let nextLives = run.lives;
  let nextMaxLives = run.maxLives;
  const nextCommon = [...run.commonUpgradeIds];
  let nextRelics = [...run.relicIds];
  const nextCurses = [...run.curseIds];
  const nextTemp = [...run.nextGironeTemporaryIds];

  if (def.rarity === 'rare') {
    if (nextRelics.length >= RUN_CONFIG.maxRelics) {
      if (!replaceRelicId || !nextRelics.includes(replaceRelicId)) {
        return { ok: false, reason: 'RELIC_SLOTS_FULL' };
      }
      // Se stiamo rimuovendo una reliquia che aveva tolto 1 vita massima (es. Magnete d'anime), ripristinala
      const oldDef = UPGRADE_BY_ID[replaceRelicId];
      if (oldDef) {
        for (const ef of oldDef.effects) {
          if (ef.type === 'max_lives_flat') {
            nextMaxLives = Math.max(
              RUN_CONFIG.minMaxLives,
              Math.min(RUN_CONFIG.maxLivesCap, nextMaxLives - ef.value)
            );
          }
        }
      }
      nextRelics = nextRelics.map((id) => (id === replaceRelicId ? upgradeId : id));
    } else if (!nextRelics.includes(upgradeId)) {
      nextRelics.push(upgradeId);
    }
  } else if (def.rarity === 'curse') {
    if (def.singleGironeOnly) {
      nextTemp.push(upgradeId);
    } else if (!nextCurses.includes(upgradeId)) {
      nextCurses.push(upgradeId);
    }
  } else {
    if (def.singleGironeOnly) {
      nextTemp.push(upgradeId);
    } else {
      nextCommon.push(upgradeId);
    }
  }

  // Applica eventuali effetti immediati sulle vite
  for (const ef of def.effects) {
    if (ef.type === 'max_lives_flat') {
      nextMaxLives = Math.max(
        RUN_CONFIG.minMaxLives,
        Math.min(RUN_CONFIG.maxLivesCap, nextMaxLives + ef.value)
      );
      nextLives = Math.min(nextLives, nextMaxLives);
    }
    if (ef.type === 'heal_now_flat') {
      nextLives = Math.min(nextMaxLives, nextLives + ef.value);
    }
  }

  return {
    ok: true,
    run: {
      ...run,
      lives: Math.max(1, nextLives),
      maxLives: nextMaxLives,
      commonUpgradeIds: nextCommon,
      relicIds: nextRelics,
      curseIds: nextCurses,
      nextGironeTemporaryIds: nextTemp,
    },
  };
}

export function purchaseShopOffer(
  run: ActiveRunState,
  offerIndex: number,
  replaceRelicId?: string
):
  | { ok: true; run: ActiveRunState }
  | { ok: false; reason: 'NOT_ENOUGH_ANIME' | 'ALREADY_BOUGHT' | 'RELIC_SLOTS_FULL' | 'INVALID' } {
  const offer = run.shopOffers[offerIndex];
  if (!offer) return { ok: false, reason: 'INVALID' };
  if (offer.purchased) return { ok: false, reason: 'ALREADY_BOUGHT' };
  if (run.anime < offer.cost) return { ok: false, reason: 'NOT_ENOUGH_ANIME' };

  const applied = applyUpgradeToRun(run, offer.upgradeId, replaceRelicId);
  if (!applied.ok) return applied;

  const updatedOffers = applied.run.shopOffers.map((o, idx) =>
    idx === offerIndex ? { ...o, purchased: true } : o
  );

  return {
    ok: true,
    run: {
      ...applied.run,
      anime: applied.run.anime - offer.cost,
      shopOffers: updatedOffers,
      shopPurchasesInRun: applied.run.shopPurchasesInRun + 1,
    },
  };
}

export function resolveGironeResult(params: {
  run: ActiveRunState;
  report: GironeMatchReport;
  meta: RunMetaProgress;
}): {
  run: ActiveRunState;
  meta: RunMetaProgress;
  newlyUnlockedAchievements: string[];
  newlyUnlockedCharacters: string[];
  newlyUnlockedRelics: string[];
} {
  const { run, report } = params;
  const modifiers = getActiveRunModifiers(run);

  let nextMeta: RunMetaProgress = {
    ...params.meta,
    unlockedAchievements: [...params.meta.unlockedAchievements],
    unlockedCharacterIds: [...params.meta.unlockedCharacterIds],
    unlockedRelicIds: [...params.meta.unlockedRelicIds],
    encounteredBossIds: [...params.meta.encounteredBossIds],
    defeatedBossIds: [...params.meta.defeatedBossIds],
    dailyRecords: { ...params.meta.dailyRecords },
  };

  // Traccia incontri boss in collezione
  if (run.currentGirone === 3) {
    const miniId = `miniboss_${run.miniBossRuleId}`;
    if (!nextMeta.encounteredBossIds.includes(miniId)) {
      nextMeta.encounteredBossIds.push(miniId);
    }
  } else if (run.currentGirone === 5) {
    if (!nextMeta.encounteredBossIds.includes('il_diavolo')) {
      nextMeta.encounteredBossIds.push('il_diavolo');
    }
  }

  const prevAch = new Set(nextMeta.unlockedAchievements);
  const prevChars = new Set(nextMeta.unlockedCharacterIds);
  const prevRelics = new Set(nextMeta.unlockedRelicIds);

  const unlockAch = (id: string) => {
    if (!nextMeta.unlockedAchievements.includes(id)) {
      nextMeta.unlockedAchievements.push(id);
    }
  };

  nextMeta.bestPerfectStreak = Math.max(nextMeta.bestPerfectStreak, report.maxPerfectStreak);
  if (report.maxPerfectStreak >= 10) {
    unlockAch('ten_perfects_row');
  }

  const totalPerfects = run.totalPerfectsInRun + report.perfectHits;
  const maxStreak = Math.max(run.maxPerfectStreakInRun, report.maxPerfectStreak);

  let nextRun: ActiveRunState;

  if (!report.won) {
    nextMeta.runsCompleted += 1;
    nextMeta.totalShopPurchases += run.shopPurchasesInRun;
    unlockAch('finish_one_run');
    if (nextMeta.totalShopPurchases >= 5) unlockAch('shop_regular');

    nextRun = {
      ...run,
      lives: 0,
      phase: 'run_defeat',
      totalPerfectsInRun: totalPerfects,
      maxPerfectStreakInRun: maxStreak,
      nextGironeTemporaryIds: [],
      lastGironeBreakdown: null,
      lastGironeHealed: 0,
      lastGironeSpareHeartRestored: false,
    };

    if (run.isDaily && run.dailyDateKey) {
      updateDailyRecord(nextMeta, run.dailyDateKey, run.currentGirone, false, run.totalAnimeEarnedInRun, run.characterId);
    }
  } else {
    // Vittoria girone!
    const spareHeartRestore = report.spareHeartTriggered ? 1 : 0;
    const livesBeforeHeal = Math.min(run.maxLives, Math.max(1, report.livesLeft) + spareHeartRestore);
    const healedLives = Math.min(run.maxLives, livesBeforeHeal + RUN_CONFIG.healBetweenGironi);
    const actualHealDelta = Math.max(0, healedLives - livesBeforeHeal);

    const breakdown = calculateGironeAnimeBreakdown({
      perfectHits: report.perfectHits,
      remainingLives: livesBeforeHeal,
      durationSec: report.durationSec,
      modifiers,
    });

    nextMeta.careerAnime += breakdown.totalEarned;

    if (report.livesLostInGirone === 0) unlockAch('flawless_girone');
    if (report.durationSec < 60) unlockAch('speed_girone');
    if (run.currentGirone === 3) {
      unlockAch('beat_mini_boss');
      const miniId = `miniboss_${run.miniBossRuleId}`;
      if (!nextMeta.defeatedBossIds.includes(miniId)) {
        nextMeta.defeatedBossIds.push(miniId);
      }
    }

    const isRunComplete = run.currentGirone >= RUN_CONFIG.totalGironi;
    const totalAnimeRun = run.totalAnimeEarnedInRun + breakdown.totalEarned;

    if (isRunComplete) {
      nextMeta.runsCompleted += 1;
      nextMeta.runsWon += 1;
      nextMeta.totalShopPurchases += run.shopPurchasesInRun;
      if (!nextMeta.defeatedBossIds.includes('il_diavolo')) {
        nextMeta.defeatedBossIds.push('il_diavolo');
      }

      unlockAch('finish_one_run');
      unlockAch('defeat_devil');
      if (run.relicIds.length >= RUN_CONFIG.maxRelics) unlockAch('win_with_4_relics');
      if (run.isDaily) unlockAch('win_daily_run');
      if (run.curseIds.length > 0 || run.nextGironeTemporaryIds.some((id) => UPGRADE_BY_ID[id]?.rarity === 'curse')) {
        unlockAch('win_with_curse');
      }
      if (nextMeta.runsWon >= 3) unlockAch('three_victories');
      if (nextMeta.totalShopPurchases >= 5) unlockAch('shop_regular');

      if (run.isDaily && run.dailyDateKey) {
        updateDailyRecord(nextMeta, run.dailyDateKey, RUN_CONFIG.totalGironi, true, totalAnimeRun, run.characterId);
      }
    }

    nextRun = {
      ...run,
      lives: isRunComplete ? livesBeforeHeal : healedLives,
      anime: run.anime + breakdown.totalEarned,
      totalAnimeEarnedInRun: totalAnimeRun,
      totalPerfectsInRun: totalPerfects,
      maxPerfectStreakInRun: maxStreak,
      gironiWon: run.gironiWon + 1,
      phase: isRunComplete ? 'run_victory' : 'girone_victory',
      nextGironeTemporaryIds: [], // Scudetto & Scommessa consumati al termine del girone
      lastGironeBreakdown: breakdown,
      lastGironeHealed: isRunComplete ? 0 : actualHealDelta,
      lastGironeSpareHeartRestored: report.spareHeartTriggered,
    };
  }

  // Sincronizza soglie anime in carriera & sblocchi personaggi/reliquie
  if (nextMeta.careerAnime >= RUN_CONFIG.careerSoulThresholds.unlockCharTito) {
    unlockAch('career_500_souls');
  }
  syncMetaUnlocks(nextMeta);

  return {
    run: nextRun,
    meta: nextMeta,
    newlyUnlockedAchievements: nextMeta.unlockedAchievements.filter((id) => !prevAch.has(id)),
    newlyUnlockedCharacters: nextMeta.unlockedCharacterIds.filter((id) => !prevChars.has(id)),
    newlyUnlockedRelics: nextMeta.unlockedRelicIds.filter((id) => !prevRelics.has(id)),
  };
}

function updateDailyRecord(
  meta: RunMetaProgress,
  dateKey: string,
  gironeReached: number,
  won: boolean,
  anime: number,
  characterId: string
): void {
  const prev = meta.dailyRecords[dateKey];
  const isBetter =
    !prev ||
    (won && !prev.won) ||
    (won === prev.won && gironeReached > prev.bestGirone) ||
    (won === prev.won && gironeReached === prev.bestGirone && anime > prev.bestAnime);

  if (isBetter) {
    meta.dailyRecords[dateKey] = {
      dateKey,
      bestGirone: gironeReached,
      won,
      bestAnime: anime,
      characterId,
    };
  }
}

export function syncMetaUnlocks(meta: RunMetaProgress): void {
  for (const ch of RUN_CHARACTERS) {
    if (isCharacterUnlocked(ch.id, meta) && !meta.unlockedCharacterIds.includes(ch.id)) {
      meta.unlockedCharacterIds.push(ch.id);
    }
  }
  for (const rel of RARE_RELICS) {
    if (isRelicUnlocked(rel.id, meta) && !meta.unlockedRelicIds.includes(rel.id)) {
      meta.unlockedRelicIds.push(rel.id);
    }
  }
}

/**
 * Avanza dalla fine del Negozio al Girone successivo sulla Mappa.
 */
export function advanceToNextGirone(run: ActiveRunState): ActiveRunState {
  const nextGirone = Math.min(RUN_CONFIG.totalGironi, run.currentGirone + 1);
  return {
    ...run,
    currentGirone: nextGirone,
    phase: 'map',
    rewardOfferIds: [],
    shopOffers: [],
    shopRerollsUsed: 0,
  };
}
