import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { getGameAssets } from '../theme/assetLoader';

interface AudioSkullButtonProps {
  muted: boolean;
  onToggleMute: () => void;
  sizeClass?: string;
  tabIndex?: number;
}

/**
 * Pulsante audio 16-bit con icona teschio estratta dallo sprite sheet UI.
 * Quando l'audio è disattivato applica filtro scuro + X rossa pixelata sopra il teschio.
 */
export const AudioSkullButton: React.FC<AudioSkullButtonProps> = ({
  muted,
  onToggleMute,
  sizeClass = 'w-12 h-14',
  tabIndex,
}) => {
  const [skullUrl, setSkullUrl] = useState<string | null>(
    () => getGameAssets().uiUrls?.audioSkull ?? null
  );

  useEffect(() => {
    const assets = getGameAssets();
    if (assets.uiUrls?.audioSkull) {
      setSkullUrl(assets.uiUrls.audioSkull);
    }
    return assets.subscribe(() => {
      if (assets.uiUrls?.audioSkull) {
        setSkullUrl(assets.uiUrls.audioSkull);
      }
    });
  }, []);

  if (!skullUrl) {
    return (
      <button
        type="button"
        tabIndex={tabIndex}
        onClick={(e) => {
          e.currentTarget.blur();
          onToggleMute();
        }}
        aria-label={muted ? 'Attiva audio' : 'Disattiva audio'}
        aria-pressed={muted}
        title="Muto [M]"
        className="pixel-btn bg-[#241038] hover:bg-[#351752] text-[#F5EEDC] w-11 h-11 flex items-center justify-center cursor-pointer"
      >
        {muted ? (
          <VolumeX className="w-5 h-5 text-[#FF5A1F]" />
        ) : (
          <Volume2 className="w-5 h-5 text-[#FFD23F]" />
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      tabIndex={tabIndex}
      onClick={(e) => {
        e.currentTarget.blur();
        onToggleMute();
      }}
      aria-label={muted ? 'Attiva audio' : 'Disattiva audio'}
      aria-pressed={muted}
      title="Muto [M]"
      className={`arcade-img-btn ${sizeClass} select-none`}
    >
      <img
        src={skullUrl}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="w-full h-full object-contain pixel-art"
        style={
          muted
            ? { filter: 'brightness(0.45) saturate(0.32) contrast(1.18)' }
            : undefined
        }
      />
      {muted && (
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          shapeRendering="crispEdges"
          className="absolute inset-0 w-full h-full p-1.5 pointer-events-none drop-shadow-[0_2px_0_#120418]"
        >
          {/* X rossa pixelata 8-bit/16-bit nitida */}
          <rect x="2" y="2" width="3" height="3" fill="#14061F" />
          <rect x="4" y="4" width="3" height="3" fill="#14061F" />
          <rect x="6" y="6" width="4" height="4" fill="#14061F" />
          <rect x="9" y="9" width="3" height="3" fill="#14061F" />
          <rect x="11" y="11" width="3" height="3" fill="#14061F" />

          <rect x="11" y="2" width="3" height="3" fill="#14061F" />
          <rect x="9" y="4" width="3" height="3" fill="#14061F" />
          <rect x="4" y="9" width="3" height="3" fill="#14061F" />
          <rect x="2" y="11" width="3" height="3" fill="#14061F" />

          <rect x="2" y="2" width="2" height="2" fill="#FF2E4D" />
          <rect x="4" y="4" width="2" height="2" fill="#FF2E4D" />
          <rect x="6" y="6" width="4" height="4" fill="#FF2E4D" />
          <rect x="10" y="10" width="2" height="2" fill="#FF2E4D" />
          <rect x="12" y="12" width="2" height="2" fill="#FF2E4D" />

          <rect x="12" y="2" width="2" height="2" fill="#FF2E4D" />
          <rect x="10" y="4" width="2" height="2" fill="#FF2E4D" />
          <rect x="4" y="10" width="2" height="2" fill="#FF2E4D" />
          <rect x="2" y="12" width="2" height="2" fill="#FF2E4D" />

          {/* Riflesso pixelato chiaro sui tratti diagonali */}
          <rect x="2" y="2" width="1" height="1" fill="#FFB3BE" />
          <rect x="12" y="2" width="1" height="1" fill="#FFB3BE" />
          <rect x="7" y="7" width="2" height="1" fill="#FF8598" />
        </svg>
      )}
    </button>
  );
};
