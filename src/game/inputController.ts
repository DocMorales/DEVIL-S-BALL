import { GAME_CONFIG } from '../config/gameConfig';
import { clampAimPoint, normalizeMoveInput, screenToArena } from './gameLogic';
import type { ArenaTransform, CurveType, DevilPowerType, Vec2 } from './types';

export interface DragVisualState {
  active: boolean;
  startScreen: Vec2;
  currentScreen: Vec2;
  points: Vec2[];
  computedAngleRad: number | null;
  computedCurve: CurveType;
}

export interface InputCallbacks {
  getArenaTransform: () => ArenaTransform;
  onCheckNameplateTap: (screenPos: Vec2) => boolean;
  onAimSet: (arenaPos: Vec2, source: 'mouse' | 'touch') => void;
  onKickPress: (timeMs: number) => void;
  onTabCycleTarget: () => void;
  onToggleCurve: (dir: 'left' | 'right') => void;
  onResetCurve: () => void;
  onDevilPowerKey: (power: DevilPowerType) => void;
  onTogglePause: () => void;
  onToggleMute: () => void;
}

/**
 * Classifica la forma di un trascinamento come diritto, curva a sinistra o curva a destra.
 * Mantenuta esportata come funzione pura per compatibilità con i test di regressione.
 */
export function analyzeSwipePoints(
  points: Vec2[],
  minDragPx: number = GAME_CONFIG.controls.minDragPx
): { angleRad: number | null; curve: CurveType } {
  if (points.length < 2) {
    return { angleRad: null, curve: 'straight' };
  }
  const start = points[0];
  const end = points[points.length - 1];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const chordLen = Math.hypot(dx, dy);

  if (chordLen < minDragPx) {
    return { angleRad: null, curve: 'straight' };
  }

  const arenaDx = dx;
  const arenaDy = dy / GAME_CONFIG.arena.ellipseRatioY;
  const angleRad = Math.atan2(arenaDy, arenaDx);

  let maxSignedDev = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const px = points[i].x - start.x;
    const py = points[i].y - start.y;
    const signedDist = (dx * py - dy * px) / chordLen;
    if (Math.abs(signedDist) > Math.abs(maxSignedDev)) {
      maxSignedDev = signedDist;
    }
  }

  const ratio = Math.abs(maxSignedDev) / chordLen;
  let curve: CurveType = 'straight';
  if (ratio >= GAME_CONFIG.controls.curvePerpendicularRatio) {
    curve = maxSignedDev < 0 ? 'left' : 'right';
  }

  return { angleRad, curve };
}

/**
 * Modulo InputController:
 * - Movimento giocatore: tastiera WASD (diagonali normalizzate) + vettore virtuale mobile (joystick / croce)
 * - Mira libera: mouse sul canvas (prioritario al movimento), frecce direzionali da tastiera,
 *   oppure dito dedicato sul campo touch (pointerId separato; il mirino resta dove lasciato)
 * - Calcio: clic sinistro mouse o Spazio (su mobile il pulsante CALCIO dedicato)
 * - Bersaglio rapido: Tab o clic/tocco sulla targhetta di un avversario
 * - Curva: Q/E (toggle sinistra/destra)
 */
export class InputController {
  private element: HTMLElement;
  private callbacks: InputCallbacks;
  private keysHeld = new Set<string>();
  private enabled = true;
  private virtualMove: Vec2 = { x: 0, y: 0 };
  private touchAimPointerId: number | null = null;
  private touchAimStartScreen: Vec2 | null = null;
  private touchAimMoved = false;

  public dragVisual: DragVisualState = {
    active: false,
    startScreen: { x: 0, y: 0 },
    currentScreen: { x: 0, y: 0 },
    points: [],
    computedAngleRad: null,
    computedCurve: 'straight',
  };

  constructor(element: HTMLElement, callbacks: InputCallbacks) {
    this.element = element;
    this.callbacks = callbacks;

    this.element.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clearState();
    }
  }

  public setVirtualMoveVector(vec: Vec2): void {
    this.virtualMove = normalizeMoveInput(vec);
  }

  /**
   * Restituisce il vettore di movimento normalizzato (WASD + controlli mobile).
   */
  public getMoveVector(): Vec2 {
    if (!this.enabled) return { x: 0, y: 0 };

    let x = this.virtualMove.x;
    let y = this.virtualMove.y;

    if (this.keysHeld.has('KeyA')) x -= 1;
    if (this.keysHeld.has('KeyD')) x += 1;
    if (this.keysHeld.has('KeyW')) y -= 1;
    if (this.keysHeld.has('KeyS')) y += 1;

    return normalizeMoveInput({ x, y });
  }

  /**
   * Restituisce il vettore di spostamento mirino da tastiera (Frecce direzionali).
   */
  public getKeyboardAimVector(): Vec2 {
    if (!this.enabled) return { x: 0, y: 0 };

    let x = 0;
    let y = 0;
    if (this.keysHeld.has('ArrowLeft')) x -= 1;
    if (this.keysHeld.has('ArrowRight')) x += 1;
    if (this.keysHeld.has('ArrowUp')) y -= 1;
    if (this.keysHeld.has('ArrowDown')) y += 1;

    return normalizeMoveInput({ x, y });
  }

  public clearState(): void {
    this.keysHeld.clear();
    this.virtualMove = { x: 0, y: 0 };
    this.touchAimPointerId = null;
    this.touchAimStartScreen = null;
    this.touchAimMoved = false;
    this.dragVisual.active = false;
    this.dragVisual.points = [];
  }

  public destroy(): void {
    this.clearState();
    this.element.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private getLocalPoint(e: PointerEvent): Vec2 {
    const rect = this.element.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  private screenPointToClampedArena(screenPt: Vec2): Vec2 {
    const transform = this.callbacks.getArenaTransform();
    return clampAimPoint(screenToArena(screenPt, transform));
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (!this.enabled) return;

    const pt = this.getLocalPoint(e);

    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;

      // Clic sulla targhetta di un avversario: aggancia il mirino al centro del suo settore senza calciare
      if (this.callbacks.onCheckNameplateTap(pt)) {
        return;
      }

      // Aggiorna mirino esattamente sul cursore e calcia
      const arenaPt = this.screenPointToClampedArena(pt);
      this.callbacks.onAimSet(arenaPt, 'mouse');
      this.callbacks.onKickPress(performance.now());
      return;
    }

    // Touch / Pen sul campo di gioco (fuori dai pulsanti mobile dedicati):
    // dedica un pointerId separato per trascinare/posizionare il mirino (multitouch compatibile!)
    if (this.touchAimPointerId !== null) return;

    if (this.callbacks.onCheckNameplateTap(pt)) {
      return;
    }

    this.touchAimPointerId = e.pointerId;
    this.touchAimStartScreen = pt;
    this.touchAimMoved = false;

    const arenaPt = this.screenPointToClampedArena(pt);
    this.callbacks.onAimSet(arenaPt, 'touch');
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.enabled) return;

    if (e.pointerType === 'mouse') {
      const pt = this.getLocalPoint(e);
      // Aggiorna solo se dentro il rettangolo del canvas
      const rect = this.element.getBoundingClientRect();
      if (pt.x >= 0 && pt.y >= 0 && pt.x <= rect.width && pt.y <= rect.height) {
        const arenaPt = this.screenPointToClampedArena(pt);
        this.callbacks.onAimSet(arenaPt, 'mouse');
      }
      return;
    }

    // Trascinamento mirino touch dedicato
    if (this.touchAimPointerId !== null && e.pointerId === this.touchAimPointerId) {
      const pt = this.getLocalPoint(e);
      if (
        this.touchAimStartScreen &&
        Math.hypot(pt.x - this.touchAimStartScreen.x, pt.y - this.touchAimStartScreen.y) > 6
      ) {
        this.touchAimMoved = true;
      }
      const arenaPt = this.screenPointToClampedArena(pt);
      this.callbacks.onAimSet(arenaPt, 'touch');
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.touchAimPointerId !== null && e.pointerId === this.touchAimPointerId) {
      // Il mirino rimane dove è stato lasciato (il calcio su mobile è sul pulsante dedicato)
      this.touchAimPointerId = null;
      this.touchAimStartScreen = null;
      this.touchAimMoved = false;
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    const code = e.code;

    // Tasti globali sempre disponibili
    if (code === 'KeyM' && !this.keysHeld.has(code)) {
      this.keysHeld.add(code);
      this.callbacks.onToggleMute();
      return;
    }

    if ((code === 'Escape' || code === 'KeyP') && !this.keysHeld.has(code)) {
      this.keysHeld.add(code);
      this.callbacks.onTogglePause();
      return;
    }

    if (!this.enabled) return;

    // Previeni lo scroll / cambio focus per tasti di gioco continui o one-shot
    if (
      code === 'Space' ||
      code === 'Tab' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    const alreadyHeld = this.keysHeld.has(code);
    this.keysHeld.add(code);
    if (alreadyHeld) return;

    if (code === 'Space') {
      this.callbacks.onKickPress(performance.now());
      return;
    }

    if (code === 'Tab') {
      this.callbacks.onTabCycleTarget();
      return;
    }

    if (code === 'KeyQ') {
      this.callbacks.onToggleCurve('left');
      return;
    }

    if (code === 'KeyE') {
      this.callbacks.onToggleCurve('right');
      return;
    }

    if (code === 'KeyR') {
      this.callbacks.onResetCurve();
      return;
    }

    // Poteri Diavoletto da tastiera (1-4)
    if (code === 'Digit1') this.callbacks.onDevilPowerKey('wind');
    if (code === 'Digit2') this.callbacks.onDevilPowerKey('flame');
    if (code === 'Digit3') this.callbacks.onDevilPowerKey('fog');
    if (code === 'Digit4') this.callbacks.onDevilPowerKey('bounce');
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  private handleBlur = (): void => {
    this.clearState();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearState();
    }
  };
}
