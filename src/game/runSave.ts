import { RUN_CONFIG } from '../config/runConfig.ts';
import {
  createDefaultMetaProgress,
  syncMetaUnlocks,
  type ActiveRunState,
  type RunMetaProgress,
} from './runLogic.ts';

export interface RunSaveData {
  version: number;
  updatedAt: string;
  activeRun: ActiveRunState | null;
  meta: RunMetaProgress;
}

export function createEmptyRunSave(): RunSaveData {
  return {
    version: RUN_CONFIG.saveVersion,
    updatedAt: new Date().toISOString(),
    activeRun: null,
    meta: createDefaultMetaProgress(),
  };
}

function isObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function asStringArray(val: unknown, fallback: string[] = []): string[] {
  if (!Array.isArray(val)) return [...fallback];
  return val.filter((x): x is string => typeof x === 'string');
}

function asNonNegNumber(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : fallback;
}

function sanitizeActiveRun(raw: unknown): ActiveRunState | null {
  if (!isObject(raw)) return null;
  if (typeof raw.seed !== 'string' || typeof raw.characterId !== 'string') return null;
  const girone = asNonNegNumber(raw.currentGirone, 0);
  if (girone < 1 || girone > RUN_CONFIG.totalGironi) return null;

  const validPhases = new Set([
    'map',
    'playing',
    'girone_victory',
    'reward',
    'shop',
    'run_victory',
    'run_defeat',
  ]);
  const rawPhase = typeof raw.phase === 'string' && validPhases.has(raw.phase) ? raw.phase : 'map';
  // Se salvata mentre si era in gioco, al riavvio torna sulla mappa del girone corrente
  const phase = rawPhase === 'playing' ? 'map' : (rawPhase as ActiveRunState['phase']);
  if (phase === 'run_victory' || phase === 'run_defeat') {
    return null;
  }

  const maxLives = Math.max(
    RUN_CONFIG.minMaxLives,
    Math.min(RUN_CONFIG.maxLivesCap, asNonNegNumber(raw.maxLives, RUN_CONFIG.startingLives))
  );
  const lives = Math.max(1, Math.min(maxLives, asNonNegNumber(raw.lives, maxLives)));

  const miniRules = new Set(['dense_fog', 'home_flames', 'double_ball_forever']);
  const miniBossRuleId =
    typeof raw.miniBossRuleId === 'string' && miniRules.has(raw.miniBossRuleId)
      ? (raw.miniBossRuleId as ActiveRunState['miniBossRuleId'])
      : 'dense_fog';

  const shopOffers = Array.isArray(raw.shopOffers)
    ? raw.shopOffers
        .filter((o): o is Record<string, unknown> => isObject(o) && typeof o.upgradeId === 'string')
        .map((o) => ({
          upgradeId: String(o.upgradeId),
          cost: asNonNegNumber(o.cost, 10),
          purchased: Boolean(o.purchased),
        }))
    : [];

  return {
    seed: raw.seed,
    isDaily: Boolean(raw.isDaily),
    dailyDateKey: typeof raw.dailyDateKey === 'string' ? raw.dailyDateKey : null,
    characterId: raw.characterId,
    currentGirone: girone,
    phase,
    lives,
    maxLives,
    anime: asNonNegNumber(raw.anime, 0),
    totalAnimeEarnedInRun: asNonNegNumber(raw.totalAnimeEarnedInRun, 0),
    totalPerfectsInRun: asNonNegNumber(raw.totalPerfectsInRun, 0),
    maxPerfectStreakInRun: asNonNegNumber(raw.maxPerfectStreakInRun, 0),
    gironiWon: asNonNegNumber(raw.gironiWon, 0),
    shopPurchasesInRun: asNonNegNumber(raw.shopPurchasesInRun, 0),
    miniBossRuleId,
    commonUpgradeIds: asStringArray(raw.commonUpgradeIds),
    relicIds: asStringArray(raw.relicIds).slice(0, RUN_CONFIG.maxRelics),
    curseIds: asStringArray(raw.curseIds),
    nextGironeTemporaryIds: asStringArray(raw.nextGironeTemporaryIds),
    offeredUpgradeIds: asStringArray(raw.offeredUpgradeIds),
    rewardOfferIds: asStringArray(raw.rewardOfferIds),
    shopOffers,
    shopRerollsUsed: asNonNegNumber(raw.shopRerollsUsed, 0),
    lastGironeBreakdown: isObject(raw.lastGironeBreakdown)
      ? (raw.lastGironeBreakdown as unknown as ActiveRunState['lastGironeBreakdown'])
      : null,
    lastGironeHealed: asNonNegNumber(raw.lastGironeHealed, 0),
    lastGironeSpareHeartRestored: Boolean(raw.lastGironeSpareHeartRestored),
    rngStep: Math.max(1, asNonNegNumber(raw.rngStep, 1)),
  };
}

/**
 * Migra e valida qualsiasi salvataggio (anche da versioni precedenti o corrotto).
 * Non lancia mai eccezioni: in caso di dati illeggibili restituisce un salvataggio pulito.
 */
export function migrateRunSave(raw: unknown): RunSaveData {
  const base = createEmptyRunSave();
  if (!isObject(raw)) return base;

  const rawMeta = isObject(raw.meta) ? raw.meta : {};
  const defaultMeta = createDefaultMetaProgress();

  const dailyRecords: RunMetaProgress['dailyRecords'] = {};
  if (isObject(rawMeta.dailyRecords)) {
    for (const [k, v] of Object.entries(rawMeta.dailyRecords)) {
      if (isObject(v) && typeof v.dateKey === 'string') {
        dailyRecords[k] = {
          dateKey: v.dateKey,
          bestGirone: Math.max(1, Math.min(RUN_CONFIG.totalGironi, asNonNegNumber(v.bestGirone, 1))),
          won: Boolean(v.won),
          bestAnime: asNonNegNumber(v.bestAnime, 0),
          characterId: typeof v.characterId === 'string' ? v.characterId : 'nina',
        };
      }
    }
  }

  const meta: RunMetaProgress = {
    careerAnime: asNonNegNumber(rawMeta.careerAnime, 0),
    runsCompleted: asNonNegNumber(rawMeta.runsCompleted, 0),
    runsWon: asNonNegNumber(rawMeta.runsWon, 0),
    totalShopPurchases: asNonNegNumber(rawMeta.totalShopPurchases, 0),
    bestPerfectStreak: asNonNegNumber(rawMeta.bestPerfectStreak, 0),
    unlockedAchievements: Array.from(new Set(asStringArray(rawMeta.unlockedAchievements))),
    unlockedCharacterIds: Array.from(
      new Set([
        ...defaultMeta.unlockedCharacterIds,
        ...asStringArray(rawMeta.unlockedCharacterIds),
      ])
    ),
    unlockedRelicIds: Array.from(
      new Set([...defaultMeta.unlockedRelicIds, ...asStringArray(rawMeta.unlockedRelicIds)])
    ),
    encounteredBossIds: Array.from(new Set(asStringArray(rawMeta.encounteredBossIds))),
    defeatedBossIds: Array.from(new Set(asStringArray(rawMeta.defeatedBossIds))),
    dailyRecords,
    tutorialCompleted: Boolean(rawMeta.tutorialCompleted),
  };

  syncMetaUnlocks(meta);

  return {
    version: RUN_CONFIG.saveVersion,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    activeRun: sanitizeActiveRun(raw.activeRun),
    meta,
  };
}

export function loadRunSave(storage?: Pick<Storage, 'getItem'>): RunSaveData {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return createEmptyRunSave();
    const raw = store.getItem(RUN_CONFIG.storageKey);
    if (!raw) return createEmptyRunSave();
    const parsed: unknown = JSON.parse(raw);
    return migrateRunSave(parsed);
  } catch {
    return createEmptyRunSave();
  }
}

export function saveRunSave(data: RunSaveData, storage?: Pick<Storage, 'setItem'>): boolean {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return false;
    const payload: RunSaveData = {
      ...data,
      version: RUN_CONFIG.saveVersion,
      updatedAt: new Date().toISOString(),
    };
    store.setItem(RUN_CONFIG.storageKey, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function resetRunSave(storage?: Pick<Storage, 'setItem' | 'removeItem'>): RunSaveData {
  const fresh = createEmptyRunSave();
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (store) {
      store.setItem(RUN_CONFIG.storageKey, JSON.stringify(fresh));
    }
  } catch {
    // ignore storage quota errors
  }
  return fresh;
}

export function exportRunSaveJson(data: RunSaveData): string {
  return JSON.stringify(
    {
      app: "Devil's Ball — Modalità Run",
      version: RUN_CONFIG.saveVersion,
      exportedAt: new Date().toISOString(),
      data: {
        version: RUN_CONFIG.saveVersion,
        updatedAt: data.updatedAt,
        activeRun: data.activeRun,
        meta: data.meta,
      },
    },
    null,
    2
  );
}

export function importRunSaveJson(
  rawJson: string
): { ok: true; data: RunSaveData } | { ok: false; error: string } {
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (!isObject(parsed)) {
      return { ok: false, error: 'File non valido: formato JSON errato.' };
    }
    const candidate = isObject(parsed.data) ? parsed.data : parsed;
    if (!isObject(candidate.meta) && !('version' in candidate)) {
      return { ok: false, error: 'Il file non contiene progressi di Devil’s Ball.' };
    }
    const migrated = migrateRunSave(candidate);
    return { ok: true, data: migrated };
  } catch {
    return { ok: false, error: 'Impossibile leggere il file JSON selezionato.' };
  }
}
