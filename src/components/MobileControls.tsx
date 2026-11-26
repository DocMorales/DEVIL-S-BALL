import React, { useCallback, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, RotateCcw, RotateCw } from 'lucide-react';
import { GAME_CONFIG } from '../config/gameConfig';
import type { CurveType, MobileControlSize, MobileMoveStyle, Vec2 } from '../game/types';

interface MobileControlsProps {
  moveStyle: MobileMoveStyle;
  leftHanded: boolean;
  controlSize: MobileControlSize;
  activeCurve: CurveType;
  reduceEffects: boolean;
  onMoveChange: (vec: Vec2) => void;
  onKick: () => void;
  onToggleCurve: (dir: 'left' | 'right') => void;
}

/**
 * Controlli tattili dedicati per dispositivi touch (Passo 3):
 * - Mostrati SOLO su dispositivi touch
 * - Multi-touch con pointerId separati per movimento, calcio, curva e mira sul campo
 * - Joystick virtuale o Croce a 4 frecce, opzione Mancino, 3 misure, opacità 60% a riposo, safe-area insets
 */
export const MobileControls: React.FC<MobileControlsProps> = ({
  moveStyle,
  leftHanded,
  controlSize,
  activeCurve,
  reduceEffects,
  onMoveChange,
  onKick,
  onToggleCurve,
}) => {
  const joyPointerId = useRef<number | null>(null);
  const joyCenter = useRef<Vec2>({ x: 0, y: 0 });
  const [knobOffset, setKnobOffset] = useState<Vec2>({ x: 0, y: 0 });
  const [joyActive, setJoyActive] = useState(false);

  const dpadPointers = useRef<Map<number, Vec2>>(new Map());
  const [dpadActiveDir, setDpadActiveDir] = useState<string | null>(null);
  const [kickPressed, setKickPressed] = useState(false);

  const joySize = GAME_CONFIG.mobile.joystickSizePx[controlSize];
  const kickSize = GAME_CONFIG.mobile.kickSizePx[controlSize];
  const curveSize = Math.max(GAME_CONFIG.mobile.minTouchPx, Math.round(kickSize * 0.68));
  const dpadBtnSize = controlSize === 'small' ? 46 : controlSize === 'medium' ? 52 : 58;
  const maxJoyTravel = Math.round(joySize * 0.34);

  const triggerHaptic = useCallback(
    (ms: number) => {
      if (reduceEffects) return;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(ms);
        } catch {
          // ignore
        }
      }
    },
    [reduceEffects]
  );

  // --- Joystick Virtuale (pointerId dedicato) ---
  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyPointerId.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    joyPointerId.current = e.pointerId;
    const rect = e.currentTarget.getBoundingClientRect();
    joyCenter.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    setJoyActive(true);
    updateJoystick(e.clientX, e.clientY);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyPointerId.current !== e.pointerId) return;
    updateJoystick(e.clientX, e.clientY);
  };

  const handleJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (joyPointerId.current !== e.pointerId) return;
    joyPointerId.current = null;
    setJoyActive(false);
    setKnobOffset({ x: 0, y: 0 });
    onMoveChange({ x: 0, y: 0 });
  };

  const updateJoystick = (clientX: number, clientY: number) => {
    const dx = clientX - joyCenter.current.x;
    const dy = clientY - joyCenter.current.y;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(maxJoyTravel, dist);
    const angle = Math.atan2(dy, dx);
    const ox = dist > 4 ? Math.cos(angle) * clampedDist : 0;
    const oy = dist > 4 ? Math.sin(angle) * clampedDist : 0;
    setKnobOffset({ x: ox, y: oy });
    onMoveChange({ x: ox / maxJoyTravel, y: oy / maxJoyTravel });
  };

  // --- Croce a 4 frecce (multi-pointer) ---
  const recomputeDpad = () => {
    let x = 0;
    let y = 0;
    for (const v of dpadPointers.current.values()) {
      x += v.x;
      y += v.y;
    }
    onMoveChange({ x, y });
    if (x === 0 && y === 0) setDpadActiveDir(null);
  };

  const bindDpadDir = (key: string, vec: Vec2) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      dpadPointers.current.set(e.pointerId, vec);
      setDpadActiveDir(key);
      recomputeDpad();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      dpadPointers.current.delete(e.pointerId);
      recomputeDpad();
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      dpadPointers.current.delete(e.pointerId);
      recomputeDpad();
    },
  });

  const movementCluster = (
    <div
      className={`pointer-events-auto select-none touch-none transition-opacity ${
        joyActive || dpadActiveDir ? 'opacity-95' : 'opacity-60'
      }`}
      data-testid="mobile-move-cluster"
    >
      {moveStyle === 'joystick' ? (
        <div
          role="slider"
          aria-label="Joystick movimento"
          aria-valuenow={Math.round(Math.hypot(knobOffset.x, knobOffset.y))}
          onPointerDown={handleJoyDown}
          onPointerMove={handleJoyMove}
          onPointerUp={handleJoyUp}
          onPointerCancel={handleJoyUp}
          style={{ width: joySize, height: joySize }}
          className="relative rounded-full bg-[#14061F]/80 border-2 border-[#F5EEDC] flex items-center justify-center shadow-[0_4px_0_#0A0310]"
        >
          <div className="w-3/5 h-3/5 rounded-full border border-[#F5EEDC]/30 pointer-events-none" />
          <div
            style={{
              width: Math.round(joySize * 0.42),
              height: Math.round(joySize * 0.42),
              transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
            }}
            className="absolute rounded-full bg-[#2EF2FF] border-2 border-[#14061F] shadow-[0_3px_0_#0A0310] pointer-events-none"
          />
        </div>
      ) : (
        <div
          className="grid grid-cols-3 grid-rows-3 gap-1"
          style={{ width: dpadBtnSize * 3 + 8, height: dpadBtnSize * 3 + 8 }}
        >
          <div />
          <button
            type="button"
            aria-label="Muovi su"
            {...bindDpadDir('up', { x: 0, y: -1 })}
            style={{ width: dpadBtnSize, height: dpadBtnSize }}
            className={`pixel-btn flex items-center justify-center ${
              dpadActiveDir === 'up' ? 'bg-[#2EF2FF] text-[#14061F]' : 'bg-[#1D0A2E] text-[#F5EEDC]'
            }`}
          >
            <ArrowUp className="w-5 h-5" />
          </button>
          <div />

          <button
            type="button"
            aria-label="Muovi sinistra"
            {...bindDpadDir('left', { x: -1, y: 0 })}
            style={{ width: dpadBtnSize, height: dpadBtnSize }}
            className={`pixel-btn flex items-center justify-center ${
              dpadActiveDir === 'left'
                ? 'bg-[#2EF2FF] text-[#14061F]'
                : 'bg-[#1D0A2E] text-[#F5EEDC]'
            }`}
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="bg-[#14061F]/70 border border-[#F5EEDC]/25" />
          <button
            type="button"
            aria-label="Muovi destra"
            {...bindDpadDir('right', { x: 1, y: 0 })}
            style={{ width: dpadBtnSize, height: dpadBtnSize }}
            className={`pixel-btn flex items-center justify-center ${
              dpadActiveDir === 'right'
                ? 'bg-[#2EF2FF] text-[#14061F]'
                : 'bg-[#1D0A2E] text-[#F5EEDC]'
            }`}
          >
            <ArrowRight className="w-5 h-5" />
          </button>

          <div />
          <button
            type="button"
            aria-label="Muovi giù"
            {...bindDpadDir('down', { x: 0, y: 1 })}
            style={{ width: dpadBtnSize, height: dpadBtnSize }}
            className={`pixel-btn flex items-center justify-center ${
              dpadActiveDir === 'down'
                ? 'bg-[#2EF2FF] text-[#14061F]'
                : 'bg-[#1D0A2E] text-[#F5EEDC]'
            }`}
          >
            <ArrowDown className="w-5 h-5" />
          </button>
          <div />
        </div>
      )}
    </div>
  );

  const actionCluster = (
    <div
      className={`pointer-events-auto select-none touch-none flex flex-col items-center gap-2.5 transition-opacity ${
        kickPressed || activeCurve !== 'straight' ? 'opacity-95' : 'opacity-60'
      }`}
      data-testid="mobile-action-cluster"
    >
      {/* Due pulsanti Curva (>=56px) sopra al pulsante Calcio */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Curva a sinistra"
          aria-pressed={activeCurve === 'left'}
          onPointerDown={(e) => {
            e.stopPropagation();
            triggerHaptic(12);
            onToggleCurve('left');
          }}
          style={{ width: curveSize, height: curveSize }}
          className={`pixel-btn flex flex-col items-center justify-center gap-0.5 ${
            activeCurve === 'left'
              ? 'bg-[#6B2CFF] text-[#FFD23F] border-[#FFD23F]'
              : 'bg-[#1D0A2E] text-[#F5EEDC]'
          }`}
        >
          <RotateCcw className="w-5 h-5" />
          <span className="font-pixel text-[7px]">SX</span>
        </button>

        <button
          type="button"
          aria-label="Curva a destra"
          aria-pressed={activeCurve === 'right'}
          onPointerDown={(e) => {
            e.stopPropagation();
            triggerHaptic(12);
            onToggleCurve('right');
          }}
          style={{ width: curveSize, height: curveSize }}
          className={`pixel-btn flex flex-col items-center justify-center gap-0.5 ${
            activeCurve === 'right'
              ? 'bg-[#6B2CFF] text-[#FFD23F] border-[#FFD23F]'
              : 'bg-[#1D0A2E] text-[#F5EEDC]'
          }`}
        >
          <RotateCw className="w-5 h-5" />
          <span className="font-pixel text-[7px]">DX</span>
        </button>
      </div>

      {/* Pulsante CALCIO grande (>=72px) con icona scarpino/piede e vibrazione */}
      <button
        type="button"
        aria-label="Calcia palla"
        onPointerDown={(e) => {
          e.stopPropagation();
          setKickPressed(true);
          triggerHaptic(18);
          onKick();
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          setKickPressed(false);
        }}
        onPointerCancel={(e) => {
          e.stopPropagation();
          setKickPressed(false);
        }}
        style={{ width: kickSize, height: kickSize }}
        className={`rounded-full border-[3px] border-[#F5EEDC] shadow-[0_5px_0_#0A0310] flex flex-col items-center justify-center gap-1 ${
          kickPressed ? 'bg-[#FFD23F] text-[#14061F] scale-95' : 'bg-[#FF5A1F] text-[#F5EEDC]'
        }`}
      >
        <svg viewBox="0 0 28 28" className="w-8 h-8" aria-hidden="true">
          <path
            d="M6 7 L14 7 L15 14 L23 16 L24 21 L5 21 L5 13 Z"
            fill="currentColor"
            stroke="#14061F"
            strokeWidth="2"
            strokeLinejoin="miter"
          />
          <rect x="7" y="21" width="3" height="3" fill="#14061F" />
          <rect x="13" y="21" width="3" height="3" fill="#14061F" />
          <rect x="19" y="21" width="3" height="3" fill="#14061F" />
        </svg>
        <span className="font-pixel text-[8px] leading-none">CALCIO</span>
      </button>
    </div>
  );

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-20 pointer-events-none flex items-end justify-between px-4 pb-4"
      style={{
        paddingLeft: 'max(1rem, env(safe-area-inset-left))',
        paddingRight: 'max(1rem, env(safe-area-inset-right))',
        paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
      }}
      data-testid="mobile-controls"
    >
      {leftHanded ? (
        <>
          {actionCluster}
          {movementCluster}
        </>
      ) : (
        <>
          {movementCluster}
          {actionCluster}
        </>
      )}
    </div>
  );
};
