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
  isDevilMode?: () => boolean;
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

export interface GamepadButtonLike {
  pressed: boolean;
  value: number;
}

export interface GamepadLike {
  connected: boolean;
  axes: readonly number[];
  buttons: readonly GamepadButtonLike[];
}

export interface SampledGamepadState {
  connected: boolean;
  move: Vec2;
  aim: Vec2;
  kick: boolean;
  curveLeft: boolean;
  curveRight: boolean;
  cycleTarget: boolean;
  resetCurve: boolean;
  pause: boolean;
  devilWind: boolean;
  devilFlame: boolean;
  devilFog: boolean;
  devilBounce: boolean;
}

/**
 * Applica una zona morta radiale con riscalatura fluida [deadzone..1] -> [0..1],
 * così il movimento analogico del joystick è preciso e senza drift al centro.
 */
export function applyRadialDeadzone(
  x: number,
  y: number,
  deadzone: number = GAME_CONFIG.gamepad.stickDeadzone
): Vec2 {
  const mag = Math.hypot(x, y);
  if (!Number.isFinite(mag) || mag <= deadzone) {
    return { x: 0, y: 0 };
  }
  const clamped = Math.min(1, mag);
  const scaled = (clamped - deadzone) / Math.max(0.001, 1 - deadzone);
  return {
    x: (x / mag) * scaled,
    y: (y / mag) * scaled,
  };
}

function isGamepadButtonDown(
  buttons: readonly GamepadButtonLike[],
  index: number,
  threshold: number = GAME_CONFIG.gamepad.triggerThreshold
): boolean {
  const btn = buttons[index];
  if (!btn) return false;
  return Boolean(btn.pressed || btn.value >= threshold);
}

/**
 * Funzione pura che legge lo stato di un controller standard (Xbox, PlayStation, Switch, USB/BT)
 * e lo traduce in vettori normalizzati e azioni di gioco.
 */
export function sampleGamepadState(pad: GamepadLike | null | undefined): SampledGamepadState {
  if (!pad || !pad.connected) {
    return {
      connected: false,
      move: { x: 0, y: 0 },
      aim: { x: 0, y: 0 },
      kick: false,
      curveLeft: false,
      curveRight: false,
      cycleTarget: false,
      resetCurve: false,
      pause: false,
      devilWind: false,
      devilFlame: false,
      devilFog: false,
      devilBounce: false,
    };
  }

  const axes = pad.axes ?? [];
  const buttons = pad.buttons ?? [];
  const dz = GAME_CONFIG.gamepad.stickDeadzone;
  const trig = GAME_CONFIG.gamepad.triggerThreshold;

  // Stick sinistro (axes 0, 1) + Croce direzionale D-Pad (buttons 12-15)
  const leftStick = applyRadialDeadzone(axes[0] ?? 0, axes[1] ?? 0, dz);
  let mx = leftStick.x;
  let my = leftStick.y;
  if (isGamepadButtonDown(buttons, 12, 0.5)) my -= 1; // D-Pad Su
  if (isGamepadButtonDown(buttons, 13, 0.5)) my += 1; // D-Pad Giù
  if (isGamepadButtonDown(buttons, 14, 0.5)) mx -= 1; // D-Pad Sinistra
  if (isGamepadButtonDown(buttons, 15, 0.5)) mx += 1; // D-Pad Destra

  const moveMag = Math.hypot(mx, my);
  const move = moveMag > 1 ? { x: mx / moveMag, y: my / moveMag } : { x: mx, y: my };

  // Stick destro (axes 2, 3) per mira libera nell'arena
  const aim = applyRadialDeadzone(axes[2] ?? 0, axes[3] ?? 0, dz);

  const btnA = isGamepadButtonDown(buttons, 0, 0.5);
  const btnB = isGamepadButtonDown(buttons, 1, 0.5);
  const btnX = isGamepadButtonDown(buttons, 2, 0.5);
  const btnY = isGamepadButtonDown(buttons, 3, 0.5);
  const btnLB = isGamepadButtonDown(buttons, 4, 0.5);
  const btnRB = isGamepadButtonDown(buttons, 5, 0.5);
  const btnLT = isGamepadButtonDown(buttons, 6, trig);
  const btnRT = isGamepadButtonDown(buttons, 7, trig);
  const btnStart = isGamepadButtonDown(buttons, 9, 0.5);
  const btnR3 = isGamepadButtonDown(buttons, 11, 0.5);

  return {
    connected: true,
    move,
    aim,
    kick: btnA || btnX || btnRT,
    curveLeft: btnLB,
    curveRight: btnRB,
    cycleTarget: btnY || btnLT,
    resetCurve: btnB || btnR3,
    pause: btnStart,
    devilWind: btnA,
    devilFlame: btnB,
    devilFog: btnX,
    devilBounce: btnY,
  };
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
 * - Movimento giocatore: tastiera WASD (diagonali normalizzate) + vettore virtuale mobile + Gamepad (Stick SX / D-Pad)
 * - Mira libera: mouse sul canvas, frecce direzionali da tastiera, stick destro Gamepad,
 *   oppure dito dedicato sul campo touch (pointerId separato; il mirino resta dove lasciato)
 * - Calcio: clic sinistro mouse, Spazio, oppure A / X / RT su controller (su mobile il pulsante CALCIO dedicato)
 * - Bersaglio rapido: Tab, Y / LT su controller, o clic/tocco sulla targhetta di un avversario
 * - Curva: Q/E o LB/RB su controller (toggle sinistra/destra)
 */
export class InputController {
  private element: HTMLElement;
  private callbacks: InputCallbacks;
  private keysHeld = new Set<string>();
  private enabled = true;
  private virtualMove: Vec2 = { x: 0, y: 0 };
  private gamepadMove: Vec2 = { x: 0, y: 0 };
  private gamepadAim: Vec2 = { x: 0, y: 0 };
  private gamepadConnected = false;
  private prevPadState: SampledGamepadState = sampleGamepadState(null);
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
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clearState();
    }
  }

  public isGamepadConnected(): boolean {
    return this.gamepadConnected;
  }

  public setVirtualMoveVector(vec: Vec2): void {
    this.virtualMove = normalizeMoveInput(vec);
  }

  /**
   * Interroga l'API Gamepad del browser a ogni frame (supporta controller collegati anche prima del caricamento).
   */
  public pollGamepad(nowMs: number): void {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return;
    }

    const pads = navigator.getGamepads();
    let activePad: GamepadLike | null = null;
    if (pads) {
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (p && p.connected) {
          activePad = p;
          break;
        }
      }
    }

    const next = sampleGamepadState(activePad);
    const prev = this.prevPadState;
    this.gamepadConnected = next.connected;

    if (!next.connected) {
      this.gamepadMove = { x: 0, y: 0 };
      this.gamepadAim = { x: 0, y: 0 };
      this.prevPadState = next;
      return;
    }

    // Pausa sempre attiva con Start anche quando la partita è in pausa
    if (next.pause && !prev.pause) {
      this.callbacks.onTogglePause();
      this.prevPadState = next;
      return;
    }

    if (!this.enabled) {
      this.gamepadMove = { x: 0, y: 0 };
      this.gamepadAim = { x: 0, y: 0 };
      this.prevPadState = next;
      return;
    }

    this.gamepadMove = next.move;
    this.gamepadAim = next.aim;

    const inDevilMode = this.callbacks.isDevilMode?.() ?? false;
    if (inDevilMode) {
      if (next.devilWind && !prev.devilWind) this.callbacks.onDevilPowerKey('wind');
      if (next.devilFlame && !prev.devilFlame) this.callbacks.onDevilPowerKey('flame');
      if (next.devilFog && !prev.devilFog) this.callbacks.onDevilPowerKey('fog');
      if (next.devilBounce && !prev.devilBounce) this.callbacks.onDevilPowerKey('bounce');
    } else {
      if (next.kick && !prev.kick) {
        this.callbacks.onKickPress(nowMs);
      }
      if (next.curveLeft && !prev.curveLeft) {
        this.callbacks.onToggleCurve('left');
      }
      if (next.curveRight && !prev.curveRight) {
        this.callbacks.onToggleCurve('right');
      }
      if (next.cycleTarget && !prev.cycleTarget) {
        this.callbacks.onTabCycleTarget();
      }
      if (next.resetCurve && !prev.resetCurve) {
        this.callbacks.onResetCurve();
      }
    }

    this.prevPadState = next;
  }

  /**
   * Restituisce il vettore di movimento normalizzato (WASD + controlli mobile + Gamepad).
   */
  public getMoveVector(): Vec2 {
    if (!this.enabled) return { x: 0, y: 0 };

    let x = this.virtualMove.x + this.gamepadMove.x;
    let y = this.virtualMove.y + this.gamepadMove.y;

    if (this.keysHeld.has('KeyA')) x -= 1;
    if (this.keysHeld.has('KeyD')) x += 1;
    if (this.keysHeld.has('KeyW')) y -= 1;
    if (this.keysHeld.has('KeyS')) y += 1;

    const mag = Math.hypot(x, y);
    if (mag < 0.001) return { x: 0, y: 0 };
    if (mag > 1) {
      return { x: x / mag, y: y / mag };
    }
    return { x, y };
  }

  /**
   * Restituisce il vettore di spostamento mirino (Frecce tastiera + Stick destro Gamepad).
   */
  public getKeyboardAimVector(): Vec2 {
    if (!this.enabled) return { x: 0, y: 0 };

    let x = this.gamepadAim.x;
    let y = this.gamepadAim.y;
    if (this.keysHeld.has('ArrowLeft')) x -= 1;
    if (this.keysHeld.has('ArrowRight')) x += 1;
    if (this.keysHeld.has('ArrowUp')) y -= 1;
    if (this.keysHeld.has('ArrowDown')) y += 1;

    const mag = Math.hypot(x, y);
    if (mag < 0.001) return { x: 0, y: 0 };
    if (mag > 1) {
      return { x: x / mag, y: y / mag };
    }
    return { x, y };
  }

  public clearState(): void {
    this.keysHeld.clear();
    this.virtualMove = { x: 0, y: 0 };
    this.gamepadMove = { x: 0, y: 0 };
    this.gamepadAim = { x: 0, y: 0 };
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
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private handleGamepadConnected = (): void => {
    this.gamepadConnected = true;
  };

  private handleGamepadDisconnected = (): void => {
    this.gamepadConnected = false;
    this.gamepadMove = { x: 0, y: 0 };
    this.gamepadAim = { x: 0, y: 0 };
    this.prevPadState = sampleGamepadState(null);
  };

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
