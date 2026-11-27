import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  Crown,
  Flame,
  HelpCircle,
  Home,
  Lock,
  Play,
  RefreshCw,
  ShoppingBag,
  Shuffle,
  Skull,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { CHARACTER_PRESETS } from '../config/gameConfig';
import { RUN_CONFIG } from '../config/runConfig';
import {
  FINAL_BOSS_DATA,
  MINI_BOSS_RULES,
  MINI_BOSS_RULE_BY_ID,
  RARE_RELICS,
  RUN_ACHIEVEMENTS,
  RUN_CHARACTERS,
  RUN_CHARACTER_BY_ID,
  UPGRADE_BY_ID,
  type UpgradeDefinition,
} from '../game/relicsData';
import {
  getActiveRunModifiers,
  getDailyRunSeed,
  getGironeConfig,
  getShopRerollCost,
  isCharacterUnlocked,
  isRelicUnlocked,
  type ActiveRunState,
  type RunMetaProgress,
} from '../game/runLogic';
import { getGameAssets } from '../theme/assetLoader';
import { getSpriteBank } from '../theme/pixelSprites';

function useCharacterPortraits(): string[] {
  const [assetVer, setAssetVer] = useState(0);
  useEffect(() => getGameAssets().subscribe(() => setAssetVer((v) => v + 1)), []);
  return useMemo(() => {
    void assetVer;
    const bank = getSpriteBank();
    return CHARACTER_PRESETS.map((p) => bank.getPortraitDataUrl(p.id, 'idle1'));
  }, [assetVer]);
}

function getRarityTag(rarity: UpgradeDefinition['rarity']): {
  label: string;
  classes: string;
} {
  if (rarity === 'curse') {
    return {
      label: 'MALEDIZIONE',
      classes: 'bg-[#4E101E] text-[#FF6B81] border border-[#FF3B5C]',
    };
  }
  if (rarity === 'rare') {
    return {
      label: 'RELIQUIA',
      classes: 'bg-[#3C280B] text-[#FFD23F] border border-[#F0B94B]',
    };
  }
  return {
    label: 'NORMALE',
    classes: 'bg-[#1D2B22] text-[#7CFFAF] border border-[#39C878]',
  };
}

// ============================================================================
// BARRA STATO RUN CONDIVISA (Mappa, Ricompensa, Negozio)
// ============================================================================
const RunStatusStrip: React.FC<{ run: ActiveRunState }> = ({ run }) => {
  const charDef = RUN_CHARACTER_BY_ID[run.characterId];
  const mods = getActiveRunModifiers(run);

  return (
    <div className="forge-well p-3 flex flex-wrap items-center justify-between gap-2.5 text-sm font-arcade">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-pixel text-xs text-[#FFD23F]">
          {charDef?.name ?? 'NINA'}
        </span>
        <span className="text-[#FF7A29] font-bold tabular-nums">
          ♥ {run.lives}/{run.maxLives}
          {mods.startGironeShield ? ' +🛡' : ''}
        </span>
        <span className="text-[#C9A8FF] font-bold tabular-nums" data-testid="run-anime-count">
          👻 {run.anime} anime
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-[#E7D8C3]">
        <span className="font-semibold">
          Reliquie {run.relicIds.length}/{RUN_CONFIG.maxRelics}:
        </span>
        {run.relicIds.length === 0 ? (
          <span className="text-[#B9ACA2]">Nessuna</span>
        ) : (
          <div className="flex items-center gap-1.5">
            {run.relicIds.map((id) => {
              const def = UPGRADE_BY_ID[id];
              return (
                <span
                  key={id}
                  title={def ? `${def.name}: ${def.description}` : id}
                  className="px-1.5 py-0.5 bg-[#2A1D2D] border border-[#F0B94B]/60 text-xs"
                >
                  {def?.icon ?? '★'} {def?.name ?? id}
                </span>
              );
            })}
          </div>
        )}
        <span className="text-[#B9ACA2] tabular-nums">
          Seme: <strong className="text-[#F5EEDC]">{run.seed}</strong>
        </span>
      </div>
    </div>
  );
};

// ============================================================================
// CONFERMA SOSTITUZIONE RELIQUIA (quando 4/4 slot sono pieni)
// ============================================================================
const RelicReplacePanel: React.FC<{
  incoming: UpgradeDefinition;
  currentRelicIds: string[];
  onConfirmReplace: (oldRelicId: string) => void;
  onCancel: () => void;
}> = ({ incoming, currentRelicIds, onConfirmReplace, onCancel }) => (
  <div
    className="forge-panel-ember p-4 space-y-3"
    role="region"
    aria-label="Sostituisci una reliquia"
    data-testid="relic-replace-panel"
  >
    <div className="flex items-start justify-between gap-2">
      <div>
        <h3 className="font-pixel text-xs sm:text-sm text-[#FFD23F]">
          ZAINO RELIQUIE PIENO (4/4)
        </h3>
        <p className="text-sm font-arcade text-[#F5EEDC] mt-1">
          Scegli quale reliquia sostituire con{' '}
          <strong className="text-[#FFD23F]">
            {incoming.icon} {incoming.name}
          </strong>
          : {incoming.description}
        </p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        aria-label="Annulla sostituzione"
        className="forge-btn forge-btn-iron w-9 h-9 flex items-center justify-center shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      {currentRelicIds.map((oldId) => {
        const oldDef = UPGRADE_BY_ID[oldId];
        if (!oldDef) return null;
        return (
          <button
            key={oldId}
            type="button"
            onClick={() => onConfirmReplace(oldId)}
            className="forge-tile p-3 text-left flex flex-col justify-between gap-2"
          >
            <div>
              <div className="font-pixel text-xs text-[#F0B94B]">
                {oldDef.icon} {oldDef.name}
              </div>
              <p className="text-xs font-arcade text-[#DDD0BE] mt-1 leading-snug">
                {oldDef.description}
              </p>
            </div>
            <span className="text-xs font-arcade font-bold text-[#FF7A29]">
              Tocca per sostituire questa reliquia
            </span>
          </button>
        );
      })}
    </div>

    <div className="flex justify-end">
      <button
        type="button"
        onClick={onCancel}
        className="forge-btn forge-btn-iron font-pixel text-xs px-4 py-2.5"
      >
        ANNULLA
      </button>
    </div>
  </div>
);

// ============================================================================
// 1. SCHERMATA AVVIO RUN (Scelta Personaggio, Seme, Run del Giorno, Continua)
// ============================================================================
interface RunSetupModalProps {
  meta: RunMetaProgress;
  savedActiveRun: ActiveRunState | null;
  selectedCharId: string;
  seedInput: string;
  onSelectChar: (charId: string) => void;
  onSeedChange: (seed: string) => void;
  onRandomizeSeed: () => void;
  onStartNormalRun: () => void;
  onStartDailyRun: () => void;
  onContinueRun: () => void;
  onOpenCollection: () => void;
  onOpenTutorial: () => void;
  onClose: () => void;
}

export const RunSetupModal: React.FC<RunSetupModalProps> = ({
  meta,
  savedActiveRun,
  selectedCharId,
  seedInput,
  onSelectChar,
  onSeedChange,
  onRandomizeSeed,
  onStartNormalRun,
  onStartDailyRun,
  onContinueRun,
  onOpenCollection,
  onOpenTutorial,
  onClose,
}) => {
  const portraits = useCharacterPortraits();
  const daily = getDailyRunSeed();
  const dailyRecord = meta.dailyRecords[daily.dateKey];
  const selectedChar = RUN_CHARACTER_BY_ID[selectedCharId] ?? RUN_CHARACTERS[0];

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#08040C]/88 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-setup-title"
      data-testid="run-setup-modal"
    >
      <div className="forge-panel w-full max-w-3xl p-4 sm:p-6 my-auto space-y-4 max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 border-b-2 forge-divider pb-3">
          <div>
            <h2
              id="run-setup-title"
              className="font-pixel text-base sm:text-lg text-[#FFD23F] forge-title-glow flex items-center gap-2"
            >
              <Flame className="w-5 h-5 text-[#FF7A29] shrink-0" />
              MODALITÀ RUN
            </h2>
            <p className="text-sm font-arcade text-[#D6C7B5] mt-1">
              5 gironi consecutivi offline · Reliquie, negozio e Boss Finale · Carriera: {meta.careerAnime} anime
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi Modalità Run"
            className="forge-btn forge-btn-iron w-10 h-10 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Banner Continua Run se c'è un salvataggio in corso */}
        {savedActiveRun && (
          <div className="forge-panel-ember p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-sm font-arcade">
              <div className="font-pixel text-xs text-[#FFD23F]">
                RUN IN CORSO SALVATA — GIRONE {savedActiveRun.currentGirone}/{RUN_CONFIG.totalGironi}
              </div>
              <p className="text-[#F5EEDC] mt-1">
                {RUN_CHARACTER_BY_ID[savedActiveRun.characterId]?.name ?? savedActiveRun.characterId} ·{' '}
                ♥ {savedActiveRun.lives}/{savedActiveRun.maxLives} · 👻 {savedActiveRun.anime} anime ·{' '}
                Seme {savedActiveRun.seed}
              </p>
            </div>
            <button
              type="button"
              onClick={onContinueRun}
              data-testid="continue-run-btn"
              className="forge-btn forge-btn-emerald font-pixel text-xs px-5 py-3 flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4" /> CONTINUA RUN
            </button>
          </div>
        )}

        {/* Scelta Personaggio di Strada (6 personaggi) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-pixel text-xs text-[#F0B94B]">
              SCEGLI PERSONAGGIO ({meta.unlockedCharacterIds.length}/{RUN_CHARACTERS.length})
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenTutorial}
                className="forge-btn forge-btn-iron text-xs font-arcade font-bold px-3 py-1.5 flex items-center gap-1.5"
              >
                <HelpCircle className="w-4 h-4 text-[#FFD23F]" /> Guida Run
              </button>
              <button
                type="button"
                onClick={onOpenCollection}
                data-testid="open-collection-btn"
                className="forge-btn forge-btn-iron text-xs font-arcade font-bold px-3 py-1.5 flex items-center gap-1.5"
              >
                <BookOpen className="w-4 h-4 text-[#F0B94B]" /> Collezione
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {RUN_CHARACTERS.map((ch) => {
              const unlocked = isCharacterUnlocked(ch.id, meta);
              const isSelected = unlocked && selectedChar.id === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  disabled={!unlocked}
                  aria-pressed={isSelected}
                  onClick={() => unlocked && onSelectChar(ch.id)}
                  className={`p-3 text-left flex flex-col gap-2 ${
                    isSelected
                      ? 'forge-tile-active'
                      : unlocked
                      ? 'forge-tile'
                      : 'forge-well opacity-75 cursor-not-allowed'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <img
                      src={portraits[ch.presetId % portraits.length]}
                      alt={ch.name}
                      className={`w-11 h-12 object-contain pixel-art shrink-0 ${
                        unlocked ? '' : 'grayscale opacity-50'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="font-pixel text-xs text-[#F5EEDC] flex items-center gap-1.5">
                        <span>{ch.name}</span>
                        {!unlocked && <Lock className="w-3.5 h-3.5 text-[#F0B94B]" />}
                      </div>
                      <div className="text-xs font-arcade text-[#F0B94B] font-semibold">
                        {ch.perkTitle}
                      </div>
                    </div>
                  </div>
                  <p className="text-xs font-arcade text-[#DDD0BE] leading-snug">
                    {unlocked ? ch.perkDescription : `Sblocco: ${ch.unlockRequirementText}`}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Seme & Run del Giorno */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="forge-well p-3.5 space-y-2.5">
            <label htmlFor="run-seed-input" className="block font-pixel text-xs text-[#F0B94B]">
              SEME DELLA RUN
            </label>
            <div className="flex items-center gap-2 min-w-0">
              <input
                id="run-seed-input"
                type="text"
                value={seedInput}
                maxLength={16}
                onChange={(e) => onSeedChange(e.target.value.toUpperCase())}
                placeholder="ES. A7K9P2"
                className="forge-input flex-1 min-w-0 w-full px-3 py-2.5 text-sm font-pixel tracking-wider uppercase"
              />
              <button
                type="button"
                onClick={onRandomizeSeed}
                aria-label="Genera nuovo seme casuale"
                className="forge-btn forge-btn-iron px-3 py-2.5 flex items-center gap-1.5 text-xs font-arcade font-bold shrink-0 whitespace-nowrap"
              >
                <Shuffle className="w-4 h-4 shrink-0" /> Nuovo
              </button>
            </div>
            <p className="text-xs font-arcade text-[#C8B8A4]">
              Stesso seme = stessi avversari, stesso Mini-Boss e stesse offerte nei negozi.
            </p>
          </div>

          <div className="forge-well p-3.5 flex flex-col justify-between gap-2.5">
            <div>
              <div className="font-pixel text-xs text-[#FFD23F] flex items-center gap-1.5">
                <Calendar className="w-4 h-4" /> RUN DEL GIORNO ({daily.dateKey})
              </div>
              <p className="text-xs font-arcade text-[#DDD0BE] mt-1.5">
                Seme giornaliero (ora italiana): <strong className="text-[#F5EEDC]">{daily.seed}</strong>
              </p>
              <p className="text-xs font-arcade text-[#C8B8A4] mt-1">
                {dailyRecord
                  ? `Miglior risultato oggi: ${
                      dailyRecord.won ? 'VITTORIA!' : `Girone ${dailyRecord.bestGirone}/5`
                    } (${dailyRecord.bestAnime} anime)`
                  : 'Nessun tentativo ancora oggi.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onStartDailyRun}
              data-testid="start-daily-run-btn"
              className="forge-btn forge-btn-gold font-pixel text-xs py-3 px-4 w-full"
            >
              GIOCA RUN DEL GIORNO
            </button>
          </div>
        </div>

        {/* Azione primaria */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t-2 forge-divider">
          <button
            type="button"
            onClick={onClose}
            className="forge-btn forge-btn-iron font-pixel text-xs px-5 py-3.5"
          >
            INDIETRO
          </button>
          <button
            type="button"
            onClick={onStartNormalRun}
            data-testid="start-new-run-btn"
            className="forge-btn forge-btn-fire font-pixel text-xs sm:text-sm px-7 py-3.5 flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4" /> INIZIA NUOVA RUN
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. MAPPA DELLA RUN (5 Gironi)
// ============================================================================
interface RunMapModalProps {
  run: ActiveRunState;
  onStartGirone: () => void;
  onSaveAndExit: () => void;
  onOpenTutorial: () => void;
}

export const RunMapModal: React.FC<RunMapModalProps> = ({
  run,
  onStartGirone,
  onSaveAndExit,
  onOpenTutorial,
}) => {
  const currentCfg = getGironeConfig(run.currentGirone);
  const miniRule = MINI_BOSS_RULE_BY_ID[run.miniBossRuleId];

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#08040C]/88 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-map-title"
      data-testid="run-map-modal"
    >
      <div className="forge-panel w-full max-w-2xl p-4 sm:p-6 my-auto space-y-4 max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 border-b-2 forge-divider pb-3">
          <div>
            <h2 id="run-map-title" className="font-pixel text-base sm:text-lg text-[#FFD23F] forge-title-glow">
              {run.isDaily ? 'RUN DEL GIORNO — MAPPA' : 'PERCORSO DELLA RUN'}
            </h2>
            <p className="text-sm font-arcade text-[#D6C7B5] mt-1">
              Prossima sfida: <strong className="text-[#F5EEDC]">{currentCfg.title}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenTutorial}
            aria-label="Apri guida Modalità Run"
            className="forge-btn forge-btn-iron px-3 py-2 text-xs font-arcade font-bold flex items-center gap-1.5 shrink-0"
          >
            <HelpCircle className="w-4 h-4 text-[#FFD23F]" /> Guida
          </button>
        </div>

        <RunStatusStrip run={run} />

        {/* 5 nodi dei Gironi */}
        <div className="space-y-2">
          {RUN_CONFIG.gironi.map((g) => {
            const done = g.girone < run.currentGirone;
            const current = g.girone === run.currentGirone;
            return (
              <div
                key={g.girone}
                className={`p-3 flex items-center justify-between gap-3 ${
                  current
                    ? 'forge-tile-active'
                    : done
                    ? 'forge-well opacity-80 border-[#39C878]/60'
                    : 'forge-well opacity-75'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 flex items-center justify-center font-pixel text-xs border-2 shrink-0 ${
                      done
                        ? 'bg-[#1D3B28] border-[#49E88C] text-[#49E88C]'
                        : current
                        ? 'bg-[#63260E] border-[#FFD23F] text-[#FFD23F]'
                        : 'bg-[#1A141E] border-[#4C4048] text-[#B9ACA2]'
                    }`}
                  >
                    {done ? <Check className="w-5 h-5" /> : g.girone}
                  </div>
                  <div className="min-w-0">
                    <div className="font-pixel text-xs text-[#F5EEDC] flex flex-wrap items-center gap-2">
                      <span>{g.title}</span>
                      {g.isMiniBoss && (
                        <span className="px-2 py-0.5 text-xs font-arcade font-bold bg-[#3D1D48] text-[#E6B8FF] border border-[#9B5DE5]">
                          MINI-BOSS: {miniRule.name}
                        </span>
                      )}
                      {g.isFinalBoss && (
                        <span className="px-2 py-0.5 text-xs font-arcade font-bold bg-[#4E101E] text-[#FF6B81] border border-[#FF3B5C]">
                          BOSS FINALE
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-arcade text-[#D6C7B5] mt-1">
                      {g.isMiniBoss ? `${g.subtitle} · ${miniRule.description}` : g.subtitle}
                    </p>
                  </div>
                </div>

                <span className="text-xs font-arcade font-bold shrink-0 text-[#FFD23F]">
                  {done ? 'SUPERATO' : current ? 'PROSSIMO' : 'BLOCCATO'}
                </span>
              </div>
            );
          })}
        </div>

        {/* Maledizioni / Potenziamenti attivi */}
        {(run.commonUpgradeIds.length > 0 || run.curseIds.length > 0 || run.nextGironeTemporaryIds.length > 0) && (
          <div className="forge-well p-3 space-y-1.5">
            <div className="font-pixel text-xs text-[#F0B94B]">POTENZIAMENTI E MALEDIZIONI ATTIVI</div>
            <div className="flex flex-wrap gap-1.5 text-xs font-arcade">
              {[...run.commonUpgradeIds, ...run.curseIds, ...run.nextGironeTemporaryIds].map((id, idx) => {
                const def = UPGRADE_BY_ID[id];
                if (!def) return null;
                const isCurse = def.rarity === 'curse';
                return (
                  <span
                    key={`${id}_${idx}`}
                    title={def.description}
                    className={`px-2 py-1 ${
                      isCurse
                        ? 'bg-[#4E101E] text-[#FF8599] border border-[#FF3B5C]'
                        : 'bg-[#221B24] text-[#F5EEDC] border border-[#5B4D54]'
                    }`}
                  >
                    {def.icon} {def.name}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t-2 forge-divider">
          <button
            type="button"
            onClick={onSaveAndExit}
            className="forge-btn forge-btn-iron font-pixel text-xs px-5 py-3.5 flex items-center justify-center gap-2"
          >
            <Home className="w-4 h-4" /> SALVA E MENU
          </button>
          <button
            type="button"
            onClick={onStartGirone}
            data-testid="launch-girone-btn"
            className="forge-btn forge-btn-fire font-pixel text-xs sm:text-sm px-7 py-4 flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4" /> GIOCA GIRONE {run.currentGirone}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. RIEPILOGO VITTORIA GIRONE (Conteggio Anime)
// ============================================================================
interface GironeVictoryModalProps {
  run: ActiveRunState;
  onContinueToReward: () => void;
}

export const GironeVictoryModal: React.FC<GironeVictoryModalProps> = ({
  run,
  onContinueToReward,
}) => {
  const b = run.lastGironeBreakdown;
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#08040C]/88 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="girone-victory-title"
      data-testid="girone-victory-modal"
    >
      <div className="forge-panel w-full max-w-md p-5 sm:p-6 my-auto space-y-4">
        <div className="text-center border-b-2 forge-divider pb-3">
          <div className="flex items-center justify-center gap-2 text-[#49E88C] mb-1">
            <Trophy className="w-6 h-6" />
            <h2 id="girone-victory-title" className="font-pixel text-base sm:text-lg forge-title-glow">
              GIRONE {run.currentGirone} SUPERATO!
            </h2>
          </div>
          <p className="text-sm font-arcade text-[#E7D8C3]">
            Vite attuali: <strong className="text-[#FF7A29]">♥ {run.lives}/{run.maxLives}</strong>
            {run.lastGironeHealed > 0 && (
              <span className="text-[#49E88C] ml-1.5">(+{run.lastGironeHealed} recuperata)</span>
            )}
            {run.lastGironeSpareHeartRestored && (
              <span className="text-[#FFD23F] block text-xs mt-1">
                ❤ Cuore di riserva ha ripristinato la prima vita persa!
              </span>
            )}
          </p>
        </div>

        {b && (
          <div className="forge-well p-4 space-y-2 text-sm font-arcade tabular-nums">
            <div className="font-pixel text-xs text-[#F0B94B] mb-2">CONTEGGIO ANIME</div>
            <div className="flex justify-between">
              <span className="text-[#DDD0BE]">Vittoria girone (base)</span>
              <span className="font-bold text-[#F5EEDC]">+{b.base}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#DDD0BE]">Colpi Perfetti ({b.perfectHits} × 2, max 20)</span>
              <span className="font-bold text-[#49E88C]">+{b.perfectBonus}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#DDD0BE]">Vite rimaste ({b.remainingLives} × 5)</span>
              <span className="font-bold text-[#FF9B3D]">+{b.livesBonus}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#DDD0BE]">
                Velocità ({b.durationSec}s {b.speedBonus > 0 ? '< 90s' : '≥ 90s'})
              </span>
              <span className="font-bold text-[#FFD23F]">+{b.speedBonus}</span>
            </div>
            {b.cronometroBonus > 0 && (
              <div className="flex justify-between">
                <span className="text-[#DDD0BE]">Reliquia Cronometro</span>
                <span className="font-bold text-[#C9A8FF]">+{b.cronometroBonus}</span>
              </div>
            )}
            {(b.pctMultiplier > 1 || b.gironeMultiplier > 1) && (
              <div className="flex justify-between text-[#FFD23F] border-t border-[#3C3239] pt-2">
                <span>Moltiplicatore attivo</span>
                <span className="font-bold">
                  ×{(b.pctMultiplier * b.gironeMultiplier).toFixed(2)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t-2 forge-divider pt-2.5 text-base">
              <span className="font-pixel text-xs text-[#FFD23F]">ANIME GUADAGNATE</span>
              <span className="font-pixel text-sm text-[#C9A8FF]">+{b.totalEarned}</span>
            </div>
            <div className="flex justify-between text-xs text-[#C8B8A4]">
              <span>Totale anime disponibili ora</span>
              <span className="font-bold text-[#F5EEDC]">{run.anime}</span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onContinueToReward}
          data-testid="goto-reward-btn"
          className="forge-btn forge-btn-gold font-pixel text-xs sm:text-sm py-4 w-full flex items-center justify-center gap-2"
        >
          <Sparkles className="w-4 h-4" /> SCEGLI RICOMPENSA GRATUITA
        </button>
      </div>
    </div>
  );
};

// ============================================================================
// 4. SCHERMATA RICOMPENSA (1 di 3 potenziamenti gratuiti)
// ============================================================================
interface RunRewardModalProps {
  run: ActiveRunState;
  onPickReward: (upgradeId: string, replaceRelicId?: string) => void;
  onSkipReward: () => void;
}

export const RunRewardModal: React.FC<RunRewardModalProps> = ({
  run,
  onPickReward,
  onSkipReward,
}) => {
  const [pendingReplaceId, setPendingReplaceId] = useState<string | null>(null);
  const offers = run.rewardOfferIds.map((id) => UPGRADE_BY_ID[id]).filter(Boolean);
  const incomingDef = pendingReplaceId ? UPGRADE_BY_ID[pendingReplaceId] : null;

  const handleClickOffer = (def: UpgradeDefinition) => {
    if (
      def.rarity === 'rare' &&
      run.relicIds.length >= RUN_CONFIG.maxRelics &&
      !run.relicIds.includes(def.id)
    ) {
      setPendingReplaceId(def.id);
      return;
    }
    onPickReward(def.id);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#08040C]/88 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-reward-title"
      data-testid="run-reward-modal"
    >
      <div className="forge-panel w-full max-w-3xl p-4 sm:p-6 my-auto space-y-4 max-h-[94vh] overflow-y-auto">
        <div className="border-b-2 forge-divider pb-3">
          <h2 id="run-reward-title" className="font-pixel text-base sm:text-lg text-[#FFD23F] forge-title-glow">
            RICOMPENSA GIRONE {run.currentGirone}
          </h2>
          <p className="text-sm font-arcade text-[#D6C7B5] mt-1">
            Scegli 1 potenziamento gratuito per proseguire verso il Negozio.
          </p>
        </div>

        <RunStatusStrip run={run} />

        {incomingDef ? (
          <RelicReplacePanel
            incoming={incomingDef}
            currentRelicIds={run.relicIds}
            onConfirmReplace={(oldId) => {
              setPendingReplaceId(null);
              onPickReward(incomingDef.id, oldId);
            }}
            onCancel={() => setPendingReplaceId(null)}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {offers.map((def) => {
              const tag = getRarityTag(def.rarity);
              return (
                <button
                  key={def.id}
                  type="button"
                  onClick={() => handleClickOffer(def)}
                  className={`p-4 text-left flex flex-col justify-between gap-3 min-h-[170px] ${
                    def.rarity === 'curse' ? 'forge-panel-ember' : 'forge-tile'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-2xl" aria-hidden="true">
                        {def.icon}
                      </span>
                      <span className={`px-2 py-0.5 text-xs font-arcade font-bold ${tag.classes}`}>
                        {tag.label}
                      </span>
                    </div>
                    <h3 className="font-pixel text-xs sm:text-sm text-[#F5EEDC] leading-snug">
                      {def.name}
                    </h3>
                    <p className="text-sm font-arcade text-[#E7D8C3] leading-snug">
                      {def.description}
                    </p>
                    {def.tradeoffNote && (
                      <div className="flex items-center gap-1.5 text-xs font-arcade font-bold text-[#FF7A8F]">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>{def.tradeoffNote}</span>
                      </div>
                    )}
                  </div>
                  <div className="forge-btn forge-btn-gold font-pixel text-xs py-2.5 text-center">
                    SCEGLI GRATIS
                  </div>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onSkipReward}
            className="forge-btn forge-btn-iron font-pixel text-xs px-5 py-3"
          >
            SALTA RICOMPENSA
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 5. NEGOZIO TRA I GIRONI (3 offerte in anime + Rimescola + Salta)
// ============================================================================
interface RunShopModalProps {
  run: ActiveRunState;
  onBuyOffer: (offerIndex: number, replaceRelicId?: string) => void;
  onReroll: () => void;
  onLeaveShop: () => void;
}

export const RunShopModal: React.FC<RunShopModalProps> = ({
  run,
  onBuyOffer,
  onReroll,
  onLeaveShop,
}) => {
  const [pendingBuyIdx, setPendingBuyIdx] = useState<number | null>(null);
  const rerollCost = getShopRerollCost(run);
  const canReroll = run.anime >= rerollCost;
  const pendingOffer = pendingBuyIdx !== null ? run.shopOffers[pendingBuyIdx] : null;
  const pendingDef = pendingOffer ? UPGRADE_BY_ID[pendingOffer.upgradeId] : null;

  const handleBuyClick = (idx: number, def: UpgradeDefinition) => {
    if (
      def.rarity === 'rare' &&
      run.relicIds.length >= RUN_CONFIG.maxRelics &&
      !run.relicIds.includes(def.id)
    ) {
      setPendingBuyIdx(idx);
      return;
    }
    onBuyOffer(idx);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#08040C]/88 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-shop-title"
      data-testid="run-shop-modal"
    >
      <div className="forge-panel w-full max-w-3xl p-4 sm:p-6 my-auto space-y-4 max-h-[94vh] overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 forge-divider pb-3">
          <div>
            <h2
              id="run-shop-title"
              className="font-pixel text-base sm:text-lg text-[#FFD23F] forge-title-glow flex items-center gap-2"
            >
              <ShoppingBag className="w-5 h-5 text-[#F0B94B]" />
              NEGOZIO DELLA FORGIA
            </h2>
            <p className="text-sm font-arcade text-[#D6C7B5] mt-1">
              Spendi le tue anime prima del Girone {Math.min(RUN_CONFIG.totalGironi, run.currentGirone + 1)}.
            </p>
          </div>
          <div className="forge-well px-3.5 py-2 font-pixel text-xs text-[#C9A8FF] tabular-nums">
            👻 {run.anime} ANIME
          </div>
        </div>

        <RunStatusStrip run={run} />

        {pendingDef && pendingBuyIdx !== null ? (
          <RelicReplacePanel
            incoming={pendingDef}
            currentRelicIds={run.relicIds}
            onConfirmReplace={(oldId) => {
              const idx = pendingBuyIdx;
              setPendingBuyIdx(null);
              onBuyOffer(idx, oldId);
            }}
            onCancel={() => setPendingBuyIdx(null)}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {run.shopOffers.map((offer, idx) => {
              const def = UPGRADE_BY_ID[offer.upgradeId];
              if (!def) return null;
              const tag = getRarityTag(def.rarity);
              const affordable = run.anime >= offer.cost && !offer.purchased;
              return (
                <div
                  key={`${offer.upgradeId}_${idx}`}
                  className={`p-4 flex flex-col justify-between gap-3 min-h-[185px] ${
                    offer.purchased
                      ? 'forge-well opacity-60'
                      : def.rarity === 'curse'
                      ? 'forge-panel-ember'
                      : 'forge-tile'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-2xl" aria-hidden="true">
                        {def.icon}
                      </span>
                      <span className={`px-2 py-0.5 text-xs font-arcade font-bold ${tag.classes}`}>
                        {tag.label}
                      </span>
                    </div>
                    <h3 className="font-pixel text-xs sm:text-sm text-[#F5EEDC] leading-snug">
                      {def.name}
                    </h3>
                    <p className="text-sm font-arcade text-[#E7D8C3] leading-snug">
                      {def.description}
                    </p>
                    {def.tradeoffNote && (
                      <div className="flex items-center gap-1.5 text-xs font-arcade font-bold text-[#FF7A8F]">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>{def.tradeoffNote}</span>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!affordable}
                    onClick={() => handleBuyClick(idx, def)}
                    className={`forge-btn font-pixel text-xs py-3 w-full ${
                      offer.purchased
                        ? 'forge-btn-iron opacity-60 cursor-default'
                        : affordable
                        ? 'forge-btn-emerald'
                        : 'forge-btn-iron opacity-50 cursor-not-allowed'
                    }`}
                  >
                    {offer.purchased ? 'ACQUISTATO' : `COMPRA · ${offer.cost} ANIME`}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t-2 forge-divider">
          <button
            type="button"
            disabled={!canReroll}
            onClick={onReroll}
            data-testid="shop-reroll-btn"
            className={`forge-btn font-pixel text-xs px-5 py-3.5 flex items-center justify-center gap-2 ${
              canReroll ? 'forge-btn-copper' : 'forge-btn-iron opacity-50 cursor-not-allowed'
            }`}
          >
            <RefreshCw className="w-4 h-4" /> RIMESCOLA ({rerollCost} ANIME)
          </button>

          <button
            type="button"
            onClick={onLeaveShop}
            data-testid="shop-continue-btn"
            className="forge-btn forge-btn-fire font-pixel text-xs sm:text-sm px-7 py-3.5 flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4" /> PROSEGUI AL GIRONE {Math.min(RUN_CONFIG.totalGironi, run.currentGirone + 1)}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 6. RIEPILOGO FINE RUN (Vittoria contro Il Diavolo o Sconfitta)
// ============================================================================
interface RunSummaryModalProps {
  run: ActiveRunState;
  meta: RunMetaProgress;
  newlyUnlockedAchievements: string[];
  newlyUnlockedCharacters: string[];
  newlyUnlockedRelics: string[];
  onNewRun: () => void;
  onExitToTitle: () => void;
}

export const RunSummaryModal: React.FC<RunSummaryModalProps> = ({
  run,
  meta,
  newlyUnlockedAchievements,
  newlyUnlockedCharacters,
  newlyUnlockedRelics,
  onNewRun,
  onExitToTitle,
}) => {
  const isVictory = run.phase === 'run_victory';
  const charDef = RUN_CHARACTER_BY_ID[run.characterId];
  const hasUnlocks =
    newlyUnlockedAchievements.length > 0 ||
    newlyUnlockedCharacters.length > 0 ||
    newlyUnlockedRelics.length > 0;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#08040C]/88 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-summary-title"
      data-testid="run-summary-modal"
    >
      <div className="forge-panel w-full max-w-xl p-5 sm:p-6 my-auto space-y-4 max-h-[94vh] overflow-y-auto">
        <div className="text-center border-b-2 forge-divider pb-4">
          <div className="flex items-center justify-center gap-2 mb-1">
            {isVictory ? (
              <Crown className="w-7 h-7 text-[#FFD23F]" />
            ) : (
              <Skull className="w-7 h-7 text-[#FF5A5F]" />
            )}
            <h2
              id="run-summary-title"
              className={`font-pixel text-lg sm:text-xl forge-title-glow ${
                isVictory ? 'text-[#49E88C]' : 'text-[#FF7A29]'
              }`}
            >
              {isVictory ? 'RUN COMPLETATA!' : 'FINE DELLA RUN'}
            </h2>
          </div>
          <p className="text-sm font-arcade text-[#E7D8C3]">
            {isVictory
              ? `${charDef?.name ?? 'Campione'} ha sconfitto Il Diavolo nel Girone 5!`
              : `Fermato al Girone ${run.currentGirone}/${RUN_CONFIG.totalGironi} · Seme ${run.seed}`}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center tabular-nums">
          <div className="forge-well p-3">
            <div className="text-xs font-arcade text-[#C8B8A4]">GIRONE</div>
            <div className="font-pixel text-base text-[#FFD23F] mt-1">
              {run.currentGirone}/{RUN_CONFIG.totalGironi}
            </div>
          </div>
          <div className="forge-well p-3">
            <div className="text-xs font-arcade text-[#C8B8A4]">ANIME RUN</div>
            <div className="font-pixel text-base text-[#C9A8FF] mt-1">
              {run.totalAnimeEarnedInRun}
            </div>
          </div>
          <div className="forge-well p-3">
            <div className="text-xs font-arcade text-[#C8B8A4]">PERFETTI</div>
            <div className="font-pixel text-base text-[#49E88C] mt-1">
              {run.totalPerfectsInRun}
            </div>
          </div>
          <div className="forge-well p-3">
            <div className="text-xs font-arcade text-[#C8B8A4]">CARRIERA</div>
            <div className="font-pixel text-base text-[#FF9B3D] mt-1">
              {meta.careerAnime}
            </div>
          </div>
        </div>

        {hasUnlocks && (
          <div className="forge-panel-ember p-3.5 space-y-2">
            <div className="font-pixel text-xs text-[#FFD23F] flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" /> NUOVI SBLOCCHI!
            </div>
            <ul className="space-y-1 text-sm font-arcade text-[#F5EEDC]">
              {newlyUnlockedCharacters.map((id) => (
                <li key={`c_${id}`}>
                  Personaggio sbloccato:{' '}
                  <strong className="text-[#FFD23F]">{RUN_CHARACTER_BY_ID[id]?.name ?? id}</strong>
                </li>
              ))}
              {newlyUnlockedRelics.map((id) => (
                <li key={`r_${id}`}>
                  Reliquia sbloccata:{' '}
                  <strong className="text-[#49E88C]">{UPGRADE_BY_ID[id]?.name ?? id}</strong>
                </li>
              ))}
              {newlyUnlockedAchievements.map((id) => {
                const ach = RUN_ACHIEVEMENTS.find((a) => a.id === id);
                return (
                  <li key={`a_${id}`}>
                    Obiettivo: <strong className="text-[#F0B94B]">{ach?.name ?? id}</strong>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t-2 forge-divider">
          <button
            type="button"
            onClick={onExitToTitle}
            className="forge-btn forge-btn-iron font-pixel text-xs px-5 py-3.5 flex items-center justify-center gap-2"
          >
            <Home className="w-4 h-4" /> MENU PRINCIPALE
          </button>
          <button
            type="button"
            onClick={onNewRun}
            className="forge-btn forge-btn-fire font-pixel text-xs sm:text-sm px-6 py-3.5 flex items-center justify-center gap-2"
          >
            <Play className="w-4 h-4" /> NUOVA RUN
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 7. SCHERMATA COLLEZIONE (Personaggi, Reliquie, Boss & Obiettivi)
// ============================================================================
interface RunCollectionModalProps {
  meta: RunMetaProgress;
  onClose: () => void;
}

export const RunCollectionModal: React.FC<RunCollectionModalProps> = ({ meta, onClose }) => {
  const [tab, setTab] = useState<'characters' | 'relics' | 'bosses'>('characters');
  const portraits = useCharacterPortraits();

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#08040C]/88 p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="collection-title"
      data-testid="run-collection-modal"
    >
      <div className="forge-panel w-full max-w-3xl p-4 sm:p-6 my-auto space-y-4 max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2 border-b-2 forge-divider pb-3">
          <div>
            <h2 id="collection-title" className="font-pixel text-base sm:text-lg text-[#FFD23F] forge-title-glow">
              COLLEZIONE &amp; OBIETTIVI
            </h2>
            <p className="text-sm font-arcade text-[#D6C7B5] mt-1 tabular-nums">
              Anime in carriera: <strong className="text-[#C9A8FF]">{meta.careerAnime}</strong> · Run vinte:{' '}
              <strong className="text-[#49E88C]">{meta.runsWon}</strong>/{meta.runsCompleted}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi Collezione"
            className="forge-btn forge-btn-iron w-10 h-10 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Schede Collezione */}
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'characters', label: `PERSONAGGI (${meta.unlockedCharacterIds.length}/${RUN_CHARACTERS.length})` },
              { id: 'relics', label: `RELIQUIE (${meta.unlockedRelicIds.length}/${RARE_RELICS.length})` },
              { id: 'bosses', label: `BOSS & OBIETTIVI (${meta.unlockedAchievements.length}/${RUN_ACHIEVEMENTS.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`forge-btn py-2.5 px-2 text-xs font-arcade font-bold ${
                tab === t.id ? 'forge-btn-gold' : 'forge-btn-iron'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'characters' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {RUN_CHARACTERS.map((ch) => {
              const unlocked = isCharacterUnlocked(ch.id, meta);
              return (
                <div key={ch.id} className={`p-3.5 flex items-start gap-3 ${unlocked ? 'forge-tile' : 'forge-well opacity-80'}`}>
                  <img
                    src={portraits[ch.presetId % portraits.length]}
                    alt={ch.name}
                    className={`w-12 h-14 object-contain pixel-art shrink-0 ${unlocked ? '' : 'grayscale opacity-50'}`}
                  />
                  <div className="min-w-0">
                    <div className="font-pixel text-xs text-[#F5EEDC] flex items-center gap-2">
                      <span>{ch.name}</span>
                      {unlocked ? (
                        <span className="text-xs font-arcade text-[#49E88C]">Sbloccato</span>
                      ) : (
                        <span className="text-xs font-arcade text-[#F0B94B] flex items-center gap-1">
                          <Lock className="w-3.5 h-3.5" /> Bloccato
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-arcade font-bold text-[#FFD23F] mt-1">
                      {ch.perkTitle}: {ch.perkDescription}
                    </div>
                    <div className="text-xs font-arcade text-[#C8B8A4] mt-1">
                      Requisito: {ch.unlockRequirementText}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'relics' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {RARE_RELICS.map((rel) => {
              const unlocked = isRelicUnlocked(rel.id, meta);
              return (
                <div key={rel.id} className={`p-3 space-y-1.5 ${unlocked ? 'forge-tile' : 'forge-well opacity-80'}`}>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-pixel text-xs text-[#FFD23F]">
                      {rel.icon} {rel.name}
                    </span>
                    {!unlocked && <Lock className="w-4 h-4 text-[#F0B94B] shrink-0" />}
                  </div>
                  <p className="text-xs font-arcade text-[#E7D8C3] leading-snug">
                    {unlocked ? rel.description : `Sblocco: ${rel.unlockRequirementText}`}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'bosses' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="font-pixel text-xs text-[#F0B94B]">BOSS E MINI-BOSS</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {MINI_BOSS_RULES.map((rule) => {
                  const bossKey = `miniboss_${rule.id}`;
                  const defeated = meta.defeatedBossIds.includes(bossKey);
                  return (
                    <div key={rule.id} className="forge-well p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-pixel text-xs text-[#E6B8FF]">
                          {rule.icon} {rule.name}
                        </span>
                        <span className={`text-xs font-arcade font-bold ${defeated ? 'text-[#49E88C]' : 'text-[#B9ACA2]'}`}>
                          {defeated ? 'Sconfitto' : 'Girone 3'}
                        </span>
                      </div>
                      <p className="text-xs font-arcade text-[#DDD0BE]">{rule.description}</p>
                    </div>
                  );
                })}

                <div className="forge-panel-ember p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-pixel text-xs text-[#FFD23F]">
                      👑 {FINAL_BOSS_DATA.name}
                    </span>
                    <span className="text-xs font-arcade font-bold text-[#FF8599]">
                      {meta.defeatedBossIds.includes('il_diavolo') ? 'Sconfitto!' : 'Girone 5 · 5 vite'}
                    </span>
                  </div>
                  <p className="text-xs font-arcade text-[#F5EEDC]">{FINAL_BOSS_DATA.description}</p>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-pixel text-xs text-[#F0B94B]">OBIETTIVI ({meta.unlockedAchievements.length}/{RUN_ACHIEVEMENTS.length})</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {RUN_ACHIEVEMENTS.map((ach) => {
                  const done = meta.unlockedAchievements.includes(ach.id);
                  return (
                    <div
                      key={ach.id}
                      className={`p-3 flex items-start gap-2.5 ${
                        done ? 'forge-tile-active' : 'forge-well opacity-80'
                      }`}
                    >
                      <span className="text-lg shrink-0" aria-hidden="true">
                        {ach.icon}
                      </span>
                      <div className="min-w-0">
                        <div className="font-pixel text-xs text-[#F5EEDC] flex items-center gap-1.5">
                          <span>{ach.name}</span>
                          {done && <Check className="w-4 h-4 text-[#49E88C]" />}
                        </div>
                        <p className="text-xs font-arcade text-[#DDD0BE] mt-0.5">{ach.description}</p>
                        {ach.rewardLabel && (
                          <div className="text-xs font-arcade font-bold text-[#FFD23F] mt-0.5">
                            Ricompensa: {ach.rewardLabel}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end pt-2 border-t-2 forge-divider">
          <button
            type="button"
            onClick={onClose}
            className="forge-btn forge-btn-gold font-pixel text-xs px-6 py-3"
          >
            CHIUDI
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 8. TUTORIAL RAPIDO MODALITÀ RUN (1 minuto, saltabile)
// ============================================================================
interface RunTutorialModalProps {
  onComplete: () => void;
  onSkip: () => void;
}

const TUTORIAL_STEPS = [
  {
    title: '1. CINQUE GIRONI, VITE PERSISTENTI',
    body: 'La Modalità Run è una scalata offline di 5 gironi contro avversari sempre più forti. Parti con 3 vite: le vite restano tra un girone e l’altro, e dopo ogni vittoria ne recuperi +1 fino al massimo. Se perdi tutte le vite, la run ricomincia.',
  },
  {
    title: '2. ANIME, RELIQUIE E MALEDIZIONI',
    body: 'Ogni girone vinto ti premia con Anime (punti di gioco, nessuna valuta reale) e 1 potenziamento gratuito. Poi puoi fare acquisti al Negozio o rimescolare. Puoi portare al massimo 4 Reliquie; le Maledizioni danno grandi vantaggi ma rischi reali e sono sempre segnalate.',
  },
  {
    title: '3. MINI-BOSS, IL DIAVOLO E RUN DEL GIORNO',
    body: 'Al Girone 3 affronti una regola Mini-Boss casuale; al Girone 5 sfidi Il Diavolo (5 vite e disturbi ogni 20 secondi). Ogni giorno c’è una Run del Giorno con seme condiviso. Tutto si salva automaticamente sul dispositivo dopo ogni girone!',
  },
];

export const RunTutorialModal: React.FC<RunTutorialModalProps> = ({ onComplete, onSkip }) => {
  const [step, setStep] = useState(0);
  const current = TUTORIAL_STEPS[step];
  const isLast = step === TUTORIAL_STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#08040C]/90 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="run-tut-title"
      data-testid="run-tutorial-modal"
    >
      <div className="forge-panel w-full max-w-md p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between border-b-2 forge-divider pb-3">
          <h2 id="run-tut-title" className="font-pixel text-sm sm:text-base text-[#FFD23F]">
            GUIDA MODALITÀ RUN ({step + 1}/{TUTORIAL_STEPS.length})
          </h2>
          <button
            type="button"
            onClick={onSkip}
            className="text-xs font-arcade font-bold text-[#D6C7B5] hover:text-[#FFD23F] px-2 py-1"
          >
            SALTA
          </button>
        </div>

        <div className="forge-well p-4 space-y-2">
          <h3 className="font-pixel text-xs text-[#FF9B3D]">{current.title}</h3>
          <p className="text-sm font-arcade text-[#F5EEDC] leading-relaxed">{current.body}</p>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className={`forge-btn forge-btn-iron font-pixel text-xs px-4 py-3 ${
              step === 0 ? 'opacity-40 cursor-not-allowed' : ''
            }`}
          >
            INDIETRO
          </button>
          <button
            type="button"
            onClick={() => (isLast ? onComplete() : setStep((s) => s + 1))}
            className="forge-btn forge-btn-fire font-pixel text-xs px-6 py-3"
          >
            {isLast ? 'HO CAPITO!' : 'AVANTI'}
          </button>
        </div>
      </div>
    </div>
  );
};
