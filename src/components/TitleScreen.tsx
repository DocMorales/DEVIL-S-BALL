import React, { useEffect, useState } from 'react';
import { Flame, Globe, Play } from 'lucide-react';
import { getGameAssets, type UiAssetUrls } from '../theme/assetLoader';
import { AudioSkullButton } from './AudioSkullButton';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleScreenProps {
  muted: boolean;
  hasSavedRun: boolean;
  savedRunGirone?: number;
  onQuickStart: () => void;
  onOpenRun: () => void;
  onContinueRun: () => void;
  onOpenOnline: () => void;
  onOpenLobby: () => void;
  onOpenSettings: () => void;
  onOpenCredits: () => void;
  onToggleMute: () => void;
  hasModalOpen: boolean;
}

const LOGO_SPARKS: ReadonlyArray<{
  left: string;
  top: string;
  size: number;
  color: string;
  delay: string;
  dur: string;
}> = [
  { left: '7%', top: '34%', size: 5, color: '#FFD23F', delay: '0s', dur: '1.6s' },
  { left: '16%', top: '16%', size: 4, color: '#FF6A1F', delay: '0.45s', dur: '1.9s' },
  { left: '29%', top: '12%', size: 5, color: '#FFD23F', delay: '0.9s', dur: '1.7s' },
  { left: '48%', top: '8%', size: 4, color: '#FFF07C', delay: '0.25s', dur: '1.5s' },
  { left: '68%', top: '12%', size: 5, color: '#FF6A1F', delay: '0.7s', dur: '1.85s' },
  { left: '82%', top: '18%', size: 4, color: '#FFD23F', delay: '1.15s', dur: '1.65s' },
  { left: '92%', top: '36%', size: 5, color: '#FF5A1F', delay: '0.35s', dur: '1.8s' },
  { left: '4%', top: '60%', size: 4, color: '#FF5A1F', delay: '1.05s', dur: '1.75s' },
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  muted,
  hasSavedRun,
  savedRunGirone = 1,
  onQuickStart,
  onOpenRun,
  onContinueRun,
  onOpenOnline,
  onOpenLobby,
  onOpenSettings,
  onOpenCredits,
  onToggleMute,
  hasModalOpen,
}) => {
  const [uiUrls, setUiUrls] = useState<UiAssetUrls | null>(() => getGameAssets().uiUrls);

  useEffect(() => {
    const assets = getGameAssets();
    if (assets.uiUrls) {
      setUiUrls(assets.uiUrls);
    }
    return assets.subscribe(() => {
      if (assets.uiUrls) {
        setUiUrls({ ...assets.uiUrls });
      }
    });
  }, []);

  // Enter, Space o Gamepad (A / Start) avvia subito dalla schermata Titolo
  useEffect(() => {
    if (hasModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onQuickStart();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    // Polling leggero per avvio con pulsante A / Start del controller
    let rafId = 0;
    let prevStartPressed = true; // evita trigger istantaneo se già premuto all'uscita
    const pollPad = () => {
      if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
        const pads = navigator.getGamepads();
        let pressed = false;
        if (pads) {
          for (let i = 0; i < pads.length; i++) {
            const p = pads[i];
            if (p && p.connected) {
              if (p.buttons[0]?.pressed || p.buttons[9]?.pressed) {
                pressed = true;
                break;
              }
            }
          }
        }
        if (pressed && !prevStartPressed) {
          onQuickStart();
          return;
        }
        prevStartPressed = pressed;
      }
      rafId = window.requestAnimationFrame(pollPad);
    };
    rafId = window.requestAnimationFrame(pollPad);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.cancelAnimationFrame(rafId);
    };
  }, [hasModalOpen, onQuickStart]);

  return (
    <>
      {/* Pulsante Installa App PWA nell'angolo in alto a sinistra (visibile solo se installabile) */}
      <div
        className="fixed top-2.5 left-2.5 sm:top-3.5 sm:left-4 z-20 pointer-events-auto"
        style={{ top: 'max(0.625rem, env(safe-area-inset-top))' }}
      >
        <PWAInstallButton compact />
      </div>

      {/* Teschio Audio 16-bit ancorato fisso nell'angolo in alto a destra */}
      <div
        className="fixed top-2.5 right-2.5 sm:top-3.5 sm:right-4 z-20 pointer-events-auto"
        style={{ top: 'max(0.625rem, env(safe-area-inset-top))' }}
      >
        <AudioSkullButton
          muted={muted}
          onToggleMute={onToggleMute}
          sizeClass="w-10 h-12 sm:w-14 sm:h-16"
        />
      </div>

      <div
        className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between px-3 py-3 sm:px-6 sm:py-3"
        style={{
          paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
          paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
        }}
      >
        {/* Fascia superiore: Logo 16-bit DEVIL'S BALL con galleggiamento continuo e scintille infuocate */}
        <div className="relative flex items-start justify-center w-full pr-6 sm:pr-0">
          <div className="relative logo-float select-none">
            {LOGO_SPARKS.map((sp, idx) => (
              <span
                key={idx}
                aria-hidden="true"
                className="logo-spark"
                style={
                  {
                    left: sp.left,
                    top: sp.top,
                    width: `${sp.size}px`,
                    height: `${sp.size}px`,
                    backgroundColor: sp.color,
                    '--spark-delay': sp.delay,
                    '--spark-dur': sp.dur,
                  } as React.CSSProperties
                }
              />
            ))}

            {uiUrls?.logo ? (
              <img
                src={uiUrls.logo}
                alt="Devil's Ball - 16-Bit Battle Royale"
                draggable={false}
                className="w-[260px] sm:w-[420px] md:w-[465px] h-auto pixel-art drop-shadow-[0_6px_0_#0A0310]"
              />
            ) : (
              <svg
                viewBox="0 0 640 144"
                className="w-[260px] sm:w-[440px] md:w-[480px] h-auto drop-shadow-[0_6px_0_#0A0310]"
                role="img"
                aria-label="Devil's Ball"
              >
                <polygon
                  points="74,38 566,38 588,60 588,112 566,134 74,134 52,112 52,60"
                  fill="#190B26"
                  stroke="#F5EEDC"
                  strokeWidth="6"
                />
                <text
                  x="320"
                  y="101"
                  textAnchor="middle"
                  fill="#FF5A1F"
                  stroke="#F5EEDC"
                  strokeWidth="2.5"
                  paintOrder="stroke fill"
                  style={{ fontFamily: '"Press Start 2P", monospace', fontSize: '42px' }}
                >
                  DEVIL&apos;S BALL
                </text>
              </svg>
            )}
          </div>
        </div>

        {/* Zona inferiore: 5 Pulsanti 3D Arcade 16-bit + riga controlli */}
        <div className="flex flex-col items-center gap-2 pb-0.5">
          <div className="flex flex-col items-center gap-2 pointer-events-auto">
            {uiUrls ? (
              <>
                <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    data-start="true"
                    aria-label="GIOCA CONTRO I BOT"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onQuickStart();
                    }}
                    className="arcade-img-btn select-none"
                  >
                    <img
                      src={uiUrls.btnBot}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="h-11 sm:h-[58px] w-auto pixel-art"
                    />
                  </button>

                  <button
                    type="button"
                    data-testid="open-run-btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenRun();
                    }}
                    className="forge-btn arcade-forge-btn forge-btn-copper font-pixel text-xs sm:text-sm h-11 sm:h-[58px] px-4 sm:px-6 tracking-wide whitespace-nowrap flex items-center justify-center gap-2 select-none"
                  >
                    <Flame className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-[#FFD23F] shrink-0 drop-shadow-[1px_2px_0_#2b0709]" />
                    MODALITÀ RUN
                  </button>

                  {hasSavedRun && (
                    <button
                      type="button"
                      data-testid="title-continue-run-btn"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onContinueRun();
                      }}
                      className="forge-btn arcade-forge-btn forge-btn-emerald font-pixel text-xs sm:text-[13px] h-11 sm:h-[58px] px-4 sm:px-5 tracking-wide whitespace-nowrap flex items-center justify-center gap-1.5 select-none"
                    >
                      <Play className="w-4 h-4 shrink-0 fill-current drop-shadow-[1px_2px_0_#072613]" />
                      CONTINUA (G{savedRunGirone}/5)
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="open-online-btn"
                    aria-label="GIOCA ONLINE"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenOnline();
                    }}
                    className="arcade-img-btn select-none"
                  >
                    <img
                      src={uiUrls.btnOnline}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="h-11 sm:h-[58px] w-auto pixel-art"
                    />
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-3">
                  <button
                    type="button"
                    aria-label="LOBBY"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenLobby();
                    }}
                    className="arcade-img-btn select-none"
                  >
                    <img
                      src={uiUrls.btnLobby}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="h-8 sm:h-[42px] w-auto pixel-art"
                    />
                  </button>

                  <button
                    type="button"
                    aria-label="IMPOSTAZIONI"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenSettings();
                    }}
                    className="arcade-img-btn select-none"
                  >
                    <img
                      src={uiUrls.btnSettings}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="h-8 sm:h-[42px] w-auto pixel-art"
                    />
                  </button>

                  <button
                    type="button"
                    aria-label="CREDITI"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenCredits();
                    }}
                    className="arcade-img-btn select-none"
                  >
                    <img
                      src={uiUrls.btnCredits}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="h-8 sm:h-[42px] w-auto pixel-art"
                    />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    data-start="true"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onQuickStart();
                    }}
                    className="forge-btn forge-btn-fire font-pixel text-xs sm:text-sm px-6 py-3.5 tracking-wide whitespace-nowrap"
                  >
                    GIOCA CONTRO I BOT
                  </button>

                  <button
                    type="button"
                    data-testid="open-run-btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenRun();
                    }}
                    className="forge-btn forge-btn-copper font-pixel text-xs sm:text-sm px-5 py-3.5 tracking-wide whitespace-nowrap flex items-center gap-2"
                  >
                    <Flame className="w-4 h-4 text-[#FFD23F]" /> MODALITÀ RUN
                  </button>

                  {hasSavedRun && (
                    <button
                      type="button"
                      data-testid="title-continue-run-btn"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onContinueRun();
                      }}
                      className="forge-btn forge-btn-emerald font-pixel text-xs px-4 py-3.5 tracking-wide whitespace-nowrap flex items-center gap-1.5"
                    >
                      <Play className="w-4 h-4" /> CONTINUA (G{savedRunGirone}/5)
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="open-online-btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenOnline();
                    }}
                    className="forge-btn forge-btn-gold font-pixel text-xs sm:text-sm px-6 py-3.5 tracking-wide whitespace-nowrap flex items-center gap-2"
                  >
                    <Globe className="w-4 h-4" /> GIOCA ONLINE
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenLobby();
                    }}
                    className="forge-btn forge-btn-iron font-pixel text-[10px] sm:text-xs px-5 py-2.5 whitespace-nowrap"
                  >
                    LOBBY
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenSettings();
                    }}
                    className="forge-btn forge-btn-iron font-pixel text-[10px] sm:text-xs px-5 py-2.5 whitespace-nowrap"
                  >
                    IMPOSTAZIONI
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onOpenCredits();
                    }}
                    className="forge-btn forge-btn-iron font-pixel text-[10px] sm:text-xs px-5 py-2.5 whitespace-nowrap"
                  >
                    CREDITI
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Unica riga piana dei controlli nel margine sicuro inferiore */}
          <div className="hidden sm:block text-center text-xs font-arcade font-semibold text-[#F5EEDC]/90 tracking-wide pixel-text-shadow">
            WASD / Stick SX muovi · Mouse / Stick DX mira · Clic/Spazio/A calcia · Q/E o LB/RB effetto · P/Start pausa
          </div>
          <div className="sm:hidden text-center text-[11px] font-arcade font-semibold text-[#F5EEDC]/90 tracking-wide pixel-text-shadow">
            Joystick muovi · Tocca arena per mirare · Bottone calcia
          </div>
        </div>
      </div>
    </>
  );
};

