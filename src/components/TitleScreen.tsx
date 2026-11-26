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
  // Enter o Space avvia subito dalla schermata Titolo (se non c'è un modale aperto)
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
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasModalOpen, onQuickStart]);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between px-4 py-3 sm:px-6 sm:py-4">
      {/* Fascia superiore: Emblema SVG 8-bit centrato nello spazio negativo viola notte + Muto a destra */}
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

          {/* Placca ottagonale pixelata in basalto e magma */}
          <polygon
            points="74,38 566,38 588,60 588,112 566,134 74,134 52,112 52,60"
            fill="#1D0A2E"
            stroke="#F5EEDC"
            strokeWidth="6"
          />
          <polygon
            points="82,48 558,48 576,66 576,106 558,124 82,124 64,106 64,66"
            fill="#2E1147"
            stroke="#C2185B"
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
          <rect x="190" y="126" width="260" height="6" fill="#2EF2FF" />
        </svg>

        <button
          type="button"
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleMute();
          }}
          aria-label={muted ? 'Attiva audio' : 'Disattiva audio'}
          title="Muto [M]"
          className="pointer-events-auto absolute right-0 top-0 pixel-btn bg-[#210C33] text-[#F5EEDC] w-11 h-11 flex items-center justify-center hover:bg-[#351552]"
        >
          {muted ? <VolumeX className="w-5 h-5 text-[#FF5A1F]" /> : <Volume2 className="w-5 h-5 text-[#2EF2FF]" />}
        </button>
      </div>

      {/* Zona inferiore: CTA + pulsanti secondari + riga controlli */}
      <div className="flex flex-col items-center gap-2.5">
        <div className="flex flex-col items-center gap-2.5 pointer-events-auto">
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              data-start="true"
              onClick={(e) => {
                e.currentTarget.blur();
                onQuickStart();
              }}
              className="pixel-btn bg-[#FF5A1F] hover:bg-[#FF733F] text-[#F5EEDC] font-pixel text-xs sm:text-sm px-6 py-3.5 tracking-wide whitespace-nowrap"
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
              className="pixel-btn bg-[#2EF2FF] hover:bg-[#6DF7FF] text-[#14061F] font-pixel text-xs sm:text-sm px-6 py-3.5 tracking-wide whitespace-nowrap flex items-center gap-2"
            >
              <Globe className="w-4 h-4" /> GIOCA ONLINE
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenLobby();
              }}
              className="pixel-btn bg-[#6B2CFF] hover:bg-[#7F47FF] text-[#F5EEDC] font-pixel text-[10px] sm:text-xs px-4 py-2.5 whitespace-nowrap"
            >
              LOBBY
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenSettings();
              }}
              className="pixel-btn bg-[#25103A] hover:bg-[#371856] text-[#F5EEDC] font-pixel text-[10px] sm:text-xs px-4 py-2.5 whitespace-nowrap"
            >
              IMPOSTAZIONI
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenCredits();
              }}
              className="pixel-btn bg-[#25103A] hover:bg-[#371856] text-[#F5EEDC] font-pixel text-[10px] sm:text-xs px-4 py-2.5 whitespace-nowrap"
            >
              CREDITI
            </button>
          </div>
        </div>

        {/* Unica riga piana dei controlli nel margine sicuro inferiore */}
        <div className="text-center text-[11px] sm:text-xs font-arcade font-semibold text-[#F5EEDC]/85 tracking-wide pixel-text-shadow">
          WASD muovi · Mouse mira · Clic/Spazio calcia · Q/E effetto · Tab bersaglio · P pausa
        </div>
      </div>
    </div>
  );
};
