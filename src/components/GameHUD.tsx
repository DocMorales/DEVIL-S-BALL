import React, { useState } from 'react';
import { Flame, Pause, Shield, Smile, Wind, CloudFog, Sparkles, X } from 'lucide-react';
import { EMOTES } from '../config/gameConfig';
import { DEVIL_POWER_LABELS } from '../game/devilPowers';
import type { DevilPowerType, HudSnapshot } from '../game/types';
import { AudioSkullButton } from './AudioSkullButton';

interface GameHUDProps {
  hud: HudSnapshot;
  muted: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onEmote: (label: string) => void;
  onCastDevilPower: (power: DevilPowerType) => void;
  onDismissTutorial: () => void;
}

const HornHeartPip: React.FC<{ filled: boolean }> = ({ filled }) => (
  <svg viewBox="0 0 24 24" className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" aria-hidden="true">
    <path
      d="M5 4 L8 8 L12 6 L16 8 L19 4 L20 11 L12 21 L4 11 Z"
      fill={filled ? '#FF5A1F' : '#25103A'}
      stroke="#14061F"
      strokeWidth="2.5"
      strokeLinejoin="miter"
    />
    {filled && (
      <path d="M7 9 L12 11 L15 9 L12 16 Z" fill="#FFD23F" />
    )}
  </svg>
);

const DEVIL_POWERS: Array<{
  type: DevilPowerType;
  keyLabel: string;
  name: string;
  hint: string;
  accent: string;
  icon: React.ReactNode;
}> = [
  {
    type: 'wind',
    keyLabel: '1',
    name: 'VENTO',
    hint: 'Sposta atterraggio',
    accent: '#2EF2FF',
    icon: <Wind className="w-4 h-4" />,
  },
  {
    type: 'flame',
    keyLabel: '2',
    name: 'FIAMMA',
    hint: 'Zona rimbalzo 6s',
    accent: '#FF5A1F',
    icon: <Flame className="w-4 h-4" />,
  },
  {
    type: 'fog',
    keyLabel: '3',
    name: 'NEBBIA',
    hint: 'Nasconde cerchio 2s',
    accent: '#B88BFF',
    icon: <CloudFog className="w-4 h-4" />,
  },
  {
    type: 'bounce',
    keyLabel: '4',
    name: 'RIMBALZO',
    hint: 'Ostacolo 8s',
    accent: '#FFD23F',
    icon: <Sparkles className="w-4 h-4" />,
  },
];

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  muted,
  onToggleMute,
  onPause,
  onEmote,
  onCastDevilPower,
  onDismissTutorial,
}) => {
  const [emoteOpen, setEmoteOpen] = useState(false);

  const hp = hud.humanPlayer;
  const speedPct = Math.round(hud.speedRatio * 100);
  const speedSegments = 10;
  const litSegments = Math.max(1, Math.round(hud.speedRatio * speedSegments));

  const tutorialMessages: Record<number, string> = {
    1: 'TUTORIAL: Muoviti nel tuo settore con WASD (o joystick) verso il punto di caduta della palla!',
    2: 'MIRA LIBERA: Punta dove vuoi far atterrare la palla (Mouse, Frecce o dito) e premi CLIC / SPAZIO al momento giusto!',
    3: 'OTTIMO! Usa Q/E per la curva, Tab o tocca un nome per cambiare bersaglio. Evita fuori campo e 2 Neutre di fila!',
  };

  return (
    <div
      className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4"
      style={{
        paddingTop: 'max(0.625rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.625rem, env(safe-area-inset-bottom))',
      }}
      data-testid="game-hud"
    >
      {/* Fascia superiore: 2 cluster compatti ai lati, centro completamente libero */}
      <div className="flex items-start justify-between gap-2 sm:gap-3">
        {/* Top-Left: Vite giocatore + Barra velocità + Scambi */}
        <div className="bg-[#14061F]/90 border-2 border-[#F5EEDC] px-2.5 py-1.5 sm:px-3 sm:py-2 shadow-[0_4px_0_#0A0310] min-w-[168px] sm:min-w-[205px]">
          <div className="flex items-center justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-0.5 sm:gap-1" aria-label={`Vite rimaste: ${hp?.lives ?? 0}`}>
              {hp && hp.isAlive ? (
                Array.from({ length: hp.maxLives }).map((_, idx) => (
                  <HornHeartPip key={idx} filled={idx < hp.lives} />
                ))
              ) : (
                <span className="font-pixel text-[9px] sm:text-[10px] text-[#FFD23F]">DIAVOLETTO</span>
              )}
              {hp?.hasShield && (
                <Shield className="w-4 h-4 sm:w-5 sm:h-5 text-[#2EF2FF] ml-1" aria-label="Scudo attivo" />
              )}
            </div>

            <div className="text-right tabular-nums">
              <div className="font-pixel text-[8px] sm:text-[9px] text-[#F5EEDC]/70">SCAMBI</div>
              <div className="font-pixel text-xs sm:text-sm text-[#FFD23F] leading-tight" data-testid="rally-count">
                {hud.rallyCount}
              </div>
            </div>
          </div>

          {/* Barra velocità 8-bit a tacche */}
          <div className="mt-2 flex items-center gap-2">
            <span className="font-pixel text-[8px] text-[#F5EEDC]/75 whitespace-nowrap">VEL</span>
            <div className="flex gap-1 flex-1" role="progressbar" aria-valuenow={speedPct} aria-valuemin={0} aria-valuemax={100} aria-label="Velocità palla">
              {Array.from({ length: speedSegments }).map((_, idx) => {
                const active = idx < litSegments;
                const segColor =
                  idx >= 8 ? 'bg-[#FF3B5C]' : idx >= 5 ? 'bg-[#FF5A1F]' : 'bg-[#2EF2FF]';
                return (
                  <div
                    key={idx}
                    className={`h-2.5 flex-1 border border-[#0A0310] ${active ? segColor : 'bg-[#2A123E]'}`}
                  />
                );
              })}
            </div>
            <span className="font-pixel text-[8px] text-[#2EF2FF] tabular-nums w-8 text-right">
              {hud.flightDurationSec.toFixed(1)}s
            </span>
          </div>

          {/* Info compatte in linea: Vivi + eventuali stati Caos / Duello */}
          <div className="mt-1.5 flex items-center gap-2 text-[11px] font-arcade font-semibold text-[#F5EEDC]/80 tabular-nums">
            <span>Vivi {hud.aliveCount}/{hud.totalPlayers}</span>
            {hud.suddenDeath && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#FF3B5C]">MORTE IMPROVVISA</span>
              </>
            )}
            {!hud.suddenDeath && hud.duelActive && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#FFD23F]">DUELLO {Math.round(hud.duelElapsedSec)}s</span>
              </>
            )}
            {hud.fireballKicksLeft > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#FF5A1F]">FUOCO x{hud.fireballKicksLeft}</span>
              </>
            )}
            {hud.doubleBallRemainingSec > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#FFD23F]">2x {hud.doubleBallRemainingSec.toFixed(0)}s</span>
              </>
            )}
          </div>
        </div>

        {/* Tutorial 30s compatto in alto al centro (non ostruisce il campo!) */}
        {hud.tutorialStep > 0 && tutorialMessages[hud.tutorialStep] && (
          <div className="pointer-events-auto hidden md:flex items-center gap-3 bg-[#1D0A2E]/95 border-2 border-[#2EF2FF] px-3.5 py-2 max-w-md shadow-[0_4px_0_#0A0310]">
            <div className="text-xs font-arcade font-semibold text-[#F5EEDC] leading-snug">
              <span className="text-[#2EF2FF] font-pixel text-[9px] mr-2 tabular-nums">
                {Math.ceil(hud.tutorialTimeLeftSec)}s
              </span>
              {tutorialMessages[hud.tutorialStep]}
            </div>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onDismissTutorial();
              }}
              aria-label="Chiudi tutorial"
              tabIndex={-1}
              className="text-[#F5EEDC]/70 hover:text-[#F5EEDC] p-1 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Top-Right: Pulsanti utility Muto [M], Emote, Pausa [P] */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                setEmoteOpen((prev) => !prev);
              }}
              aria-label="Apri emote"
              title="Emote"
              className="pixel-btn bg-[#210C33] hover:bg-[#351552] text-[#FFD23F] w-9 h-9 sm:w-11 sm:h-11 flex items-center justify-center"
            >
              <Smile className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>

            <AudioSkullButton
              muted={muted}
              onToggleMute={onToggleMute}
              sizeClass="w-10 h-11 sm:w-11 sm:h-12"
              tabIndex={-1}
            />

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onPause();
              }}
              aria-label="Pausa"
              title="Pausa [P]"
              className="pixel-btn bg-[#210C33] hover:bg-[#351552] text-[#F5EEDC] w-9 h-9 sm:w-11 sm:h-11 flex items-center justify-center"
            >
              <Pause className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>

          {/* Menu rapido Emote (6 emote predefinite, nessuna chat libera GDD §11.3) */}
          {emoteOpen && (
            <div className="pointer-events-auto bg-[#1D0A2E] border-2 border-[#F5EEDC] p-2 grid grid-cols-3 gap-1.5 shadow-[0_4px_0_#0A0310]">
              {EMOTES.map((em) => (
                <button
                  key={em.id}
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onEmote(em.label);
                    setEmoteOpen(false);
                  }}
                  className="bg-[#2F1448] hover:bg-[#6B2CFF] border border-[#F5EEDC]/40 text-[#F5EEDC] font-pixel text-[9px] px-2 py-2 whitespace-nowrap"
                >
                  {em.label}
                </button>
              ))}
            </div>
          )}

          {/* Stato disturbo diavoletto attivo (solo quando attivo) */}
          {hud.activeDisturbance && (
            <div className="bg-[#1D0A2E]/95 border-2 border-[#6B2CFF] px-3 py-1.5 text-right shadow-[0_4px_0_#0A0310]">
              <div className="font-pixel text-[9px] text-[#FFD23F]">
                {hud.activeDisturbance.type.toUpperCase()} · {hud.activeDisturbance.remainingSec.toFixed(1)}s
              </div>
              <div className="font-arcade text-[11px] text-[#F5EEDC]/80">
                da {hud.activeDisturbance.casterName}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Fascia inferiore: Dock poteri Diavoletto con prenotazione se eliminato, oppure stato mira compatto */}
      <div className="flex items-end justify-center">
        {hp && !hp.isAlive ? (
          <div
            className="pointer-events-auto bg-[#14061F]/95 border-2 border-[#FF5A1F] px-2.5 py-2 sm:px-3 sm:py-2.5 shadow-[0_5px_0_#0A0310] w-full max-w-[660px]"
            data-testid="devil-powers-dock"
          >
            {!hud.devilsEnabled ? (
              <div className="text-center font-pixel text-[10px] text-[#F5EEDC]/70 py-1">
                DIAVOLETTI DISATTIVATI IN QUESTA PARTITA
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="font-pixel text-[9px] sm:text-[10px] text-[#FFD23F]">
                    POTERI DIAVOLETTO
                  </span>
                  <span
                    className={`font-pixel text-[8px] sm:text-[9px] tabular-nums ${
                      hud.queuedDevilPower
                        ? 'text-[#FFD23F]'
                        : hud.devilCanCast
                        ? 'text-[#39FF88]'
                        : 'text-[#2EF2FF]'
                    }`}
                    data-testid="devil-status-text"
                  >
                    {hud.queuedDevilPower
                      ? `PRENOTATO: ${DEVIL_POWER_LABELS[hud.queuedDevilPower]} · ${hud.devilLockReason ?? 'IN PARTENZA!'}`
                      : hud.devilCanCast
                      ? 'PRONTO! CLICCA PER LANCIARE'
                      : `PRENOTA · ${hud.devilLockReason ?? 'IN ATTESA'}`}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
                  {DEVIL_POWERS.map((dp) => {
                    const isBooked = hud.queuedDevilPower === dp.type;
                    return (
                      <button
                        key={dp.type}
                        type="button"
                        tabIndex={-1}
                        aria-pressed={isBooked}
                        data-testid={`devil-power-${dp.type}`}
                        onClick={(e) => {
                          e.currentTarget.blur();
                          onCastDevilPower(dp.type);
                        }}
                        className={`pixel-btn px-2.5 py-2 sm:px-3 text-left flex items-center gap-2 cursor-pointer transition-colors ${
                          isBooked
                            ? 'bg-[#461A70] hover:bg-[#57228A] text-[#F5EEDC] border-[#FFD23F] ring-2 ring-[#FFD23F]/60'
                            : hud.devilCanCast
                            ? 'bg-[#2A1044] hover:bg-[#421969] text-[#F5EEDC]'
                            : 'bg-[#1F0B33] hover:bg-[#31134F] text-[#F5EEDC]/85 border-[#F5EEDC]/55'
                        }`}
                      >
                        <span style={{ color: dp.accent }}>{dp.icon}</span>
                        <div className="min-w-0">
                          <div className="font-pixel text-[8px] sm:text-[9px] whitespace-nowrap flex items-center gap-1">
                            <span>[{dp.keyLabel}] {dp.name}</span>
                          </div>
                          <div
                            className={`font-arcade text-[10px] sm:text-[11px] leading-tight whitespace-nowrap ${
                              isBooked ? 'text-[#FFD23F] font-bold' : 'opacity-80'
                            }`}
                          >
                            {isBooked ? 'PRENOTATO (annulla)' : dp.hint}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs font-arcade font-semibold text-[#F5EEDC]/85 pixel-text-shadow">
            <span>
              Mira:{' '}
              {hud.aimZone === 'ENEMY_SECTOR' ? (
                <strong className="text-[#39FF88]">
                  {hud.keyboardAimTargetName ?? 'AVVERSARIO'}
                </strong>
              ) : hud.aimZone === 'NEUTRAL' ? (
                <strong className="text-[#FFD23F]">ZONA NEUTRA (anti-blocco)</strong>
              ) : hud.aimZone === 'OWN_SECTOR' ? (
                <strong className="text-[#FF3B5C]">TUO SETTORE (FALLO)</strong>
              ) : (
                <strong className="text-[#FF3B5C]">FUORI CAMPO (FALLO)</strong>
              )}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Effetto:{' '}
              <strong className="text-[#2EF2FF]">
                {hud.keyboardCurve === 'straight'
                  ? 'Diritto'
                  : hud.keyboardCurve === 'left'
                  ? 'Curva SX'
                  : 'Curva DX'}
              </strong>
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
