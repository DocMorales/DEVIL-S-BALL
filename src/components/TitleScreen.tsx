import React, { useEffect } from 'react';
import { Globe, Volume2, VolumeX } from 'lucide-react';

interface TitleScreenProps {
  muted: boolean;
  onQuickStart: () => void;
  onOpenOnline: () => void;
  onOpenLobby: () => void;
  onOpenSettings: () => void;
  onOpenCredits: () => void;
  onToggleMute: () => void;
  hasModalOpen: boolean;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  muted,
  onQuickStart,
  onOpenOnline,
  onOpenLobby,
  onOpenSettings,
  onOpenCredits,
  onToggleMute,
  hasModalOpen,
}) => {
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
      {/* Pulsante Volume ancorato fisso nell'angolo in alto a destra dello schermo */}
      <div className="fixed top-3 right-3 sm:top-4 sm:right-4 z-20 pointer-events-auto">
        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={muted ? 'Attiva audio' : 'Disattiva audio'}
          title="Muto [M]"
          className="pixel-btn bg-[#241038] hover:bg-[#351752] text-[#F5EEDC] w-11 h-11 flex items-center justify-center cursor-pointer"
        >
          {muted ? (
            <VolumeX className="w-5 h-5 text-[#FF5A1F]" />
          ) : (
            <Volume2 className="w-5 h-5 text-[#FFD23F]" />
          )}
        </button>
      </div>

      <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between px-4 py-3 sm:px-6 sm:py-4">
        {/* Fascia superiore: Emblema SVG 8-bit centrato nello spazio negativo viola notte */}
        <div className="relative flex items-start justify-center w-full">
          <svg
            viewBox="0 0 640 144"
            className="w-[300px] sm:w-[440px] md:w-[480px] h-auto drop-shadow-[0_6px_0_#0A0310]"
            role="img"
            aria-label="Devil's Ball"
          >
            {/* Corna 8-bit a gradini sopra l'emblema */}
            <path
              d="M118 42 L102 26 L102 10 L118 10 L118 20 L132 20 L132 32 L146 32 L146 42 Z"
              fill="#FF5A1F"
              stroke="#14061F"
              strokeWidth="6"
            />
            <path
              d="M522 42 L538 26 L538 10 L522 10 L522 20 L508 20 L508 32 L494 32 L494 42 Z"
              fill="#FF5A1F"
              stroke="#14061F"
              strokeWidth="6"
            />
            <rect x="110" y="16" width="8" height="10" fill="#FFD23F" />
            <rect x="522" y="16" width="8" height="10" fill="#FFD23F" />

            {/* Placca ottagonale pixelata in ossidiana e magma */}
            <polygon
              points="74,38 566,38 588,60 588,112 566,134 74,134 52,112 52,60"
              fill="#190B26"
              stroke="#F5EEDC"
              strokeWidth="6"
            />
            <polygon
              points="82,48 558,48 576,66 576,106 558,124 82,124 64,106 64,66"
              fill="#26103A"
              stroke="#D94B1A"
              strokeWidth="4"
            />

            {/* Fiammelle pixelate laterali */}
            <rect x="76" y="76" width="12" height="18" fill="#FF5A1F" />
            <rect x="80" y="66" width="8" height="12" fill="#FFD23F" />
            <rect x="552" y="76" width="12" height="18" fill="#FF5A1F" />
            <rect x="552" y="66" width="8" height="12" fill="#FFD23F" />

            <text
              x="320"
              y="101"
              textAnchor="middle"
              fill="#14061F"
              stroke="#14061F"
              strokeWidth="12"
              style={{ fontFamily: '"Press Start 2P", monospace', fontSize: '42px', letterSpacing: '2px' }}
              dy="5"
            >
              DEVIL&apos;S BALL
            </text>
            <text
              x="320"
              y="101"
              textAnchor="middle"
              fill="#FF5A1F"
              stroke="#F5EEDC"
              strokeWidth="2.5"
              paintOrder="stroke fill"
              style={{ fontFamily: '"Press Start 2P", monospace', fontSize: '42px', letterSpacing: '2px' }}
            >
              DEVIL&apos;S BALL
            </text>

            {/* Accento inferiore arancione/oro in linea col tema infernale */}
            <rect x="176" y="125" width="288" height="6" fill="#FF5A1F" />
            <rect x="224" y="125" width="192" height="3" fill="#FFD23F" />
          </svg>
        </div>

        {/* Zona inferiore: Pulsanti arcade 3D uniformati + riga controlli */}
        <div className="flex flex-col items-center gap-3 pb-1">
          <div className="flex flex-col items-center gap-3 pointer-events-auto">
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onQuickStart();
                }}
                className="pixel-btn cursor-pointer bg-[#FF5A1F] hover:bg-[#FF733F] text-[#F5EEDC] font-pixel text-xs sm:text-sm px-6 py-3.5 tracking-wide whitespace-nowrap"
              >
                GIOCA CONTRO I BOT
              </button>

              <button
                type="button"
                data-testid="open-online-btn"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onOpenOnline();
                }}
                className="pixel-btn cursor-pointer bg-[#F5A623] hover:bg-[#FFC04D] text-[#14061F] font-pixel text-xs sm:text-sm px-6 py-3.5 tracking-wide whitespace-nowrap flex items-center gap-2"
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
                className="pixel-btn cursor-pointer bg-[#331752] hover:bg-[#492273] text-[#F5EEDC] font-pixel text-[10px] sm:text-xs px-5 py-2.5 whitespace-nowrap"
              >
                LOBBY
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onOpenSettings();
                }}
                className="pixel-btn cursor-pointer bg-[#331752] hover:bg-[#492273] text-[#F5EEDC] font-pixel text-[10px] sm:text-xs px-5 py-2.5 whitespace-nowrap"
              >
                IMPOSTAZIONI
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onOpenCredits();
                }}
                className="pixel-btn cursor-pointer bg-[#331752] hover:bg-[#492273] text-[#F5EEDC] font-pixel text-[10px] sm:text-xs px-5 py-2.5 whitespace-nowrap"
              >
                CREDITI
              </button>
            </div>
          </div>

          {/* Unica riga piana dei controlli nel margine sicuro inferiore */}
          <div className="text-center text-[11px] sm:text-xs font-arcade font-semibold text-[#F5EEDC]/85 tracking-wide pixel-text-shadow">
            WASD / Stick SX muovi · Mouse / Stick DX mira · Clic/Spazio/A calcia · Q/E o LB/RB effetto · P/Start pausa
          </div>
        </div>
      </div>
    </>
  );
};
