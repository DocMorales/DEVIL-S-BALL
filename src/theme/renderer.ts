import { CHARACTER_PRESETS, GAME_CONFIG } from '../config/gameConfig';
import { evaluateBallPosition, getEffectiveLanding } from '../game/ballPath';
import {
  classifyArenaPoint,
  computeAimErrorRadius,
  isWithinCatchRadius,
} from '../game/gameLogic';
import type {
  ActiveDisturbance,
  AimZoneKind,
  BallFlight,
  CurveType,
  FloatingCallout,
  PlayerState,
  Sector,
  UserSettings,
  Vec2,
} from '../game/types';
import { getSpriteBank, type SpriteDirection, type SpritePose } from './pixelSprites';

const MAX_PARTICLES = 240;

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  age: number;
  life: number;
  gravity: number;
}

export interface NameplateLogicalRect {
  playerId: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RenderState {
  nowMs: number;
  timeSec: number;
  players: PlayerState[];
  sectors: Sector[];
  balls: BallFlight[];
  activeDisturbance: ActiveDisturbance | null;
  callouts: FloatingCallout[];
  settings: UserSettings;
  shakeX: number;
  shakeY: number;
  impactFlashAlpha: number;
  impactFlashPos: Vec2 | null;
  countdownActive: boolean;
  countdownValue: number;
  countdownProgress: number; // 0..1 dentro il secondo corrente
  aimPos: Vec2;
  aimZone: AimZoneKind;
  keyboardCurve: CurveType;
  humanId: string | null;
  isDemo: boolean;
  duelSuddenDeath: boolean;
  speedRatio: number;
  isVictoryCelebration: boolean;
}

export function arenaToLogical(pos: Vec2): Vec2 {
  const { centerX, centerY, radiusX, ellipseRatioY } = GAME_CONFIG.arena;
  return {
    x: centerX + pos.x * radiusX,
    y: centerY + pos.y * radiusX * ellipseRatioY,
  };
}

export function arenaToLogicalWithHeight(pos: Vec2, heightPx: number): Vec2 {
  const p = arenaToLogical(pos);
  return { x: p.x, y: p.y - heightPx };
}

export class ArenaRenderer {
  private particles: Particle[] = [];
  private particleCursor = 0;
  private stars: Array<{ x: number; y: number; size: number; phase: number }> = [];
  private embers: Array<{ x: number; y: number; speed: number; size: number; phase: number }> = [];
  private staticBackdrop: HTMLCanvasElement | null = null;
  private nameplateRects: NameplateLogicalRect[] = [];

  constructor() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 4,
        color: '#FF5A1F',
        age: 0,
        life: 0.5,
        gravity: 0,
      });
    }

    for (let i = 0; i < 42; i++) {
      this.stars.push({
        x: ((i * 197 + 43) % 1260) + 10,
        y: ((i * 89 + 17) % 190) + 10,
        size: i % 4 === 0 ? 4 : 2,
        phase: i * 0.7,
      });
    }

    for (let i = 0; i < 20; i++) {
      this.embers.push({
        x: ((i * 173 + 61) % 1240) + 20,
        y: ((i * 131 + 29) % 700) + 10,
        speed: 18 + (i % 5) * 8,
        size: i % 3 === 0 ? 5 : 3,
        phase: i * 1.1,
      });
    }

    if (typeof document !== 'undefined') {
      this.staticBackdrop = this.bakeStaticBackdrop();
    }
  }

  /**
   * Verifica se un clic/tocco sullo schermo colpisce la targhetta di un avversario
   * per agganciare subito il mirino al centro del suo settore.
   */
  public hitTestEnemyNameplate(
    screenPos: Vec2,
    viewportW: number,
    viewportH: number
  ): string | null {
    const { logicalWidth, logicalHeight } = GAME_CONFIG.arena;
    const scale = Math.min(viewportW / logicalWidth, viewportH / logicalHeight);
    if (scale <= 0) return null;
    const offsetX = Math.floor((viewportW - logicalWidth * scale) * 0.5);
    const offsetY = Math.floor((viewportH - logicalHeight * scale) * 0.5);

    const lx = (screenPos.x - offsetX) / scale;
    const ly = (screenPos.y - offsetY) / scale;
    const pad = 10;

    for (const r of this.nameplateRects) {
      if (lx >= r.x - pad && lx <= r.x + r.w + pad && ly >= r.y - pad && ly <= r.y + r.h + pad) {
        return r.playerId;
      }
    }
    return null;
  }

  private bakeStaticBackdrop(): HTMLCanvasElement {
    const W = GAME_CONFIG.arena.logicalWidth;
    const H = GAME_CONFIG.arena.logicalHeight;
    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const ctx = off.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    const skyBands = [
      { y: 0, h: 110, col: '#14061F' },
      { y: 110, h: 70, col: '#1C092B' },
      { y: 180, h: 65, col: '#280C38' },
      { y: 245, h: 75, col: '#3B1142' },
      { y: 320, h: 400, col: '#25092A' },
    ];
    for (const b of skyBands) {
      ctx.fillStyle = b.col;
      ctx.fillRect(0, b.y, W, b.h);
    }

    ctx.fillStyle = '#180724';
    const peaks = [
      [0, 230, 140, 145, 290, 235],
      [220, 240, 390, 130, 560, 240],
      [720, 240, 910, 125, 1080, 240],
      [990, 235, 1150, 150, 1280, 230],
    ];
    for (const [x1, y1, mx, my, x2, y2] of peaks) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(mx, my);
      ctx.lineTo(x2, y2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#C2185B';
      ctx.fillRect(mx - 14, my + 2, 28, 6);
      ctx.fillStyle = '#FF5A1F';
      ctx.fillRect(mx - 8, my, 16, 4);
      ctx.fillStyle = '#180724';
    }

    return off;
  }

  public spawnBurst(
    arenaPos: Vec2,
    heightPx: number,
    color: string,
    count: number,
    speed: number = 180,
    gravity: number = 280
  ): void {
    const p = arenaToLogicalWithHeight(arenaPos, heightPx);
    for (let i = 0; i < count; i++) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      slot.active = true;
      slot.x = p.x;
      slot.y = p.y;
      slot.vx = Math.cos(a) * spd;
      slot.vy = Math.sin(a) * spd - 65;
      slot.size = Math.random() < 0.45 ? 6 : 4;
      slot.color = color;
      slot.age = 0;
      slot.life = 0.28 + Math.random() * 0.34;
      slot.gravity = gravity;
    }
  }

  public spawnTrailDot(arenaPos: Vec2, heightPx: number, color: string, size: number = 5): void {
    const p = arenaToLogicalWithHeight(arenaPos, heightPx);
    const slot = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    slot.active = true;
    slot.x = p.x + (Math.random() - 0.5) * 6;
    slot.y = p.y + (Math.random() - 0.5) * 6;
    slot.vx = (Math.random() - 0.5) * 18;
    slot.vy = -12 - Math.random() * 20;
    slot.size = size;
    slot.color = color;
    slot.age = 0;
    slot.life = 0.22 + Math.random() * 0.14;
    slot.gravity = 0;
  }

  public spawnVictoryConfetti(): void {
    const colors = ['#FF5A1F', '#FFD23F', '#2EF2FF', '#39FF88', '#F5EEDC'];
    const slot = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    slot.active = true;
    slot.x = 180 + Math.random() * 920;
    slot.y = 40 + Math.random() * 80;
    slot.vx = (Math.random() - 0.5) * 90;
    slot.vy = 70 + Math.random() * 90;
    slot.size = 7;
    slot.color = colors[Math.floor(Math.random() * colors.length)];
    slot.age = 0;
    slot.life = 1.4;
    slot.gravity = 45;
  }

  public updateParticles(dt: number): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
    }
  }

  public render(ctx: CanvasRenderingContext2D, width: number, height: number, state: RenderState): void {
    const { logicalWidth, logicalHeight } = GAME_CONFIG.arena;
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    ctx.fillStyle = GAME_CONFIG.palette.background;
    ctx.fillRect(0, 0, width, height);

    const scale = Math.min(width / logicalWidth, height / logicalHeight);
    const offsetX = Math.floor((width - logicalWidth * scale) * 0.5);
    const offsetY = Math.floor((height - logicalHeight * scale) * 0.5);

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    if (!state.settings.reduceEffects && (state.shakeX !== 0 || state.shakeY !== 0)) {
      ctx.translate(Math.round(state.shakeX), Math.round(state.shakeY));
    }

    // 1. Sfondo cielo e montagne pre-renderizzati + stelle/scintille
    this.drawSkyAndStars(ctx, state);

    ctx.save();
    if (state.isDemo) {
      ctx.translate(logicalWidth * 0.5, 355);
      ctx.scale(0.76, 0.76);
      ctx.translate(-GAME_CONFIG.arena.centerX, -GAME_CONFIG.arena.centerY);
    }

    // 2. Fossato magma + bracieri + arena 2.5D ellittica
    this.drawVolcanoCraterAndTorches(ctx, state);
    this.drawArenaFloor(ctx, state);

    // 3. Disturbi a terra (Fiamma, Rimbalzo)
    this.drawGroundDisturbances(ctx, state);

    // 4. Indicatori di caduta a terra + raggio di presa (0,09) per l'umano
    this.drawDropIndicators(ctx, state);

    // 5. Personaggi vivi & Diavoletti ordinati per profondità Y (2.5D)
    this.drawDepthSortedActors(ctx, state);

    // 6. Palle in volo
    this.drawBalls(ctx, state);

    // 7. Disturbi aerei (Vento, Nebbia)
    this.drawAirDisturbances(ctx, state);

    // 8. Mirino mira libera (sempre visibile al giocatore umano attivo, anche con Nebbia!)
    this.drawFreeAimCrosshair(ctx, state);

    // 9. Particelle pooled 8-bit + lampo d'impatto
    this.drawParticlesAndFlash(ctx, state);

    // 10. Etichette fluttuanti
    this.drawCallouts(ctx, state);

    ctx.restore();

    // 11. Conto alla rovescia 3-2-1-VIA!
    if (state.countdownActive) {
      this.drawCountdown(ctx, state);
    }

    ctx.restore();
  }

  private drawSkyAndStars(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const H = GAME_CONFIG.arena.logicalHeight;
    const t = state.timeSec;

    if (this.staticBackdrop) {
      ctx.drawImage(this.staticBackdrop, 0, 0);
    }

    for (const s of this.stars) {
      const blink = Math.sin(t * 2.5 + s.phase) > -0.35;
      if (!blink) continue;
      ctx.fillStyle = s.size === 4 ? '#F5EEDC' : '#7B52A8';
      ctx.fillRect(s.x, s.y, s.size, s.size);
    }

    if (!state.settings.reduceEffects) {
      for (const e of this.embers) {
        const y = ((e.y - t * e.speed) % H + H) % H;
        const x = e.x + Math.sin(t * 2 + e.phase) * 14;
        ctx.fillStyle = e.size > 3 ? '#FF5A1F' : '#FFD23F';
        ctx.fillRect(Math.round(x), Math.round(y), e.size, e.size);
      }
    }
  }

  private drawVolcanoCraterAndTorches(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const t = state.timeSec;
    const { centerX, centerY, radiusX, ellipseRatioY } = GAME_CONFIG.arena;
    const rxOuter = radiusX * 1.24;
    const ryOuter = rxOuter * ellipseRatioY;

    ctx.fillStyle = '#100419';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 18, rxOuter + 32, ryOuter + 24, 0, 0, Math.PI * 2);
    ctx.fill();

    const magmaPulse = state.duelSuddenDeath ? 0.5 + 0.5 * Math.sin(t * 9) : 0.5 + 0.5 * Math.sin(t * 2.5);
    ctx.fillStyle = '#8C1044';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 14, rxOuter + 14, ryOuter + 12, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = magmaPulse > 0.5 ? '#C2185B' : '#A9134F';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 10, rxOuter, ryOuter, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + t * 0.08;
      const r = 1.09 + (i % 3) * 0.04;
      const bx = centerX + Math.cos(a) * radiusX * r;
      const by = centerY + 10 + Math.sin(a) * radiusX * ellipseRatioY * r;
      const bubbleR = 4 + Math.floor((Math.sin(t * 3 + i * 1.7) + 1) * 3);
      ctx.fillStyle = i % 2 === 0 ? '#FF5A1F' : '#FFD23F';
      ctx.fillRect(Math.round(bx - bubbleR), Math.round(by - bubbleR * 0.5), bubbleR * 2, bubbleR);
    }

    const torchCoords = [
      { x: 145, y: 205 },
      { x: 1135, y: 205 },
      { x: 105, y: 585 },
      { x: 1175, y: 585 },
    ];
    for (let i = 0; i < torchCoords.length; i++) {
      const tc = torchCoords[i];
      ctx.fillStyle = '#150820';
      ctx.fillRect(tc.x - 18, tc.y, 36, 44);
      ctx.fillStyle = '#3B224C';
      ctx.fillRect(tc.x - 14, tc.y + 4, 28, 36);
      ctx.fillStyle = '#593373';
      ctx.fillRect(tc.x - 16, tc.y, 32, 8);
      const f = Math.floor(t * 9 + i) % 3;
      ctx.fillStyle = '#C2185B';
      ctx.fillRect(tc.x - 12, tc.y - 18 - f * 2, 24, 18 + f * 2);
      ctx.fillStyle = '#FF5A1F';
      ctx.fillRect(tc.x - 8, tc.y - 26 + f * 2, 16, 22);
      ctx.fillStyle = '#FFD23F';
      ctx.fillRect(tc.x - 4, tc.y - 16 - f, 8, 14);
    }
  }

  private drawArenaFloor(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const { centerX, centerY, radiusX, ellipseRatioY, neutralZoneRadius } = GAME_CONFIG.arena;
    const radiusY = radiusX * ellipseRatioY;

    // Identifica il settore bersaglio sotto il mirino (solo se settore avversario)
    let aimedEnemyId: string | null = null;
    if (!state.isDemo && state.aimZone === 'ENEMY_SECTOR') {
      const zone = classifyArenaPoint(state.aimPos, state.sectors);
      if (zone.zone === 'PLAYER') aimedEnemyId = zone.playerId;
    }

    ctx.fillStyle = '#160822';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 34, radiusX + 12, radiusY + 10, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#2F193E';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 20, radiusX + 8, radiusY + 7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = state.duelSuddenDeath ? '#FFD23F' : '#FF5A1F';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX + 6, radiusY + 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#231133';
    ctx.fillRect(centerX - radiusX, centerY - radiusY, radiusX * 2, radiusY * 2);

    for (const sector of state.sectors) {
      const player = state.players.find((p) => p.id === sector.playerId);
      if (!player) continue;
      const preset = CHARACTER_PRESETS[player.presetId % CHARACTER_PRESETS.length];
      const isAimTarget = aimedEnemyId === player.id;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      const steps = 20;
      const start = sector.centerAngle - sector.halfSweep;
      const end = sector.centerAngle + sector.halfSweep;
      for (let i = 0; i <= steps; i++) {
        const a = start + ((end - start) * i) / steps;
        ctx.lineTo(centerX + Math.cos(a) * radiusX, centerY + Math.sin(a) * radiusY);
      }
      ctx.closePath();

      ctx.fillStyle = preset.primaryColor;
      ctx.globalAlpha = isAimTarget ? 0.38 : player.id === state.humanId ? 0.30 : 0.22;
      ctx.fill();

      ctx.globalAlpha = isAimTarget ? 0.82 : 0.55;
      ctx.strokeStyle = isAimTarget ? '#39FF88' : preset.primaryColor;
      ctx.lineWidth = isAimTarget ? 5 : 3;
      ctx.stroke();
      ctx.restore();

      const symPos = arenaToLogical({
        x: Math.cos(sector.centerAngle) * 0.52,
        y: Math.sin(sector.centerAngle) * 0.52,
      });
      ctx.save();
      ctx.font = state.settings.colorblindMode
        ? 'bold 26px "Press Start 2P", monospace'
        : 'bold 16px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = state.settings.colorblindMode ? '#F5EEDC' : preset.primaryColor;
      ctx.globalAlpha = state.settings.colorblindMode ? 0.82 : 0.35;
      ctx.fillText(preset.symbol, Math.round(symPos.x), Math.round(symPos.y));
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(245, 238, 220, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX * 0.68, radiusY * 0.68, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#F5EEDC';
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.6;
    for (const sector of state.sectors) {
      const a = sector.centerAngle - sector.halfSweep;
      const inner = arenaToLogical({
        x: Math.cos(a) * neutralZoneRadius,
        y: Math.sin(a) * neutralZoneRadius,
      });
      const outer = arenaToLogical({ x: Math.cos(a), y: Math.sin(a) });
      ctx.beginPath();
      ctx.moveTo(inner.x, inner.y);
      ctx.lineTo(outer.x, outer.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Zona Neutra centrale
    const nzRx = radiusX * neutralZoneRadius;
    const nzRy = radiusY * neutralZoneRadius;
    ctx.fillStyle = state.aimZone === 'NEUTRAL' && !state.isDemo ? '#49252E' : '#33114D';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, nzRx, nzRy, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = state.aimZone === 'NEUTRAL' && !state.isDemo ? '#FFD23F' : '#6B2CFF';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.strokeStyle = '#FF5A1F';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, nzRx * 0.72, nzRy * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(245, 238, 220, 0.55)';
    ctx.font = '10px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NEUTRA', centerX, centerY);

    ctx.restore();

    ctx.strokeStyle = '#F5EEDC';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  private drawGroundDisturbances(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const d = state.activeDisturbance;
    if (!d || state.nowMs > d.endMs) return;

    const { radiusX, ellipseRatioY } = GAME_CONFIG.arena;
    const remainingRatio = Math.max(0, (d.endMs - state.nowMs) / (d.endMs - d.startMs));

    if (d.type === 'flame' && d.position) {
      const p = arenaToLogical(d.position);
      const rx = radiusX * GAME_CONFIG.devilPowers.flameZoneRadius;
      const ry = rx * ellipseRatioY;
      const pulse = 1 + Math.sin(state.timeSec * 14) * 0.06;

      ctx.save();
      ctx.fillStyle = 'rgba(255, 90, 31, 0.38)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rx * pulse, ry * pulse, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#FFD23F';
      ctx.lineWidth = 3;
      ctx.stroke();

      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + state.timeSec * 2;
        const fx = p.x + Math.cos(a) * rx * 0.55;
        const fy = p.y + Math.sin(a) * ry * 0.55;
        const fh = 12 + Math.floor((Math.sin(state.timeSec * 12 + i) + 1) * 5);
        ctx.fillStyle = '#FF5A1F';
        ctx.fillRect(Math.round(fx - 4), Math.round(fy - fh), 8, fh);
        ctx.fillStyle = '#FFD23F';
        ctx.fillRect(Math.round(fx - 2), Math.round(fy - fh * 0.6), 4, fh * 0.6);
      }

      ctx.fillStyle = '#14061F';
      ctx.fillRect(p.x - 24, p.y + ry + 6, 48, 6);
      ctx.fillStyle = '#FF5A1F';
      ctx.fillRect(p.x - 23, p.y + ry + 7, Math.round(46 * remainingRatio), 4);
      ctx.restore();
    }

    if (d.type === 'bounce' && d.position) {
      const p = arenaToLogical(d.position);
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 4, 24, 13, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#14061F';
      ctx.fillRect(Math.round(p.x - 16), Math.round(p.y - 34), 32, 38);
      ctx.fillStyle = '#6B2CFF';
      ctx.fillRect(Math.round(p.x - 13), Math.round(p.y - 31), 26, 32);
      ctx.fillStyle = '#2EF2FF';
      ctx.fillRect(Math.round(p.x - 13), Math.round(p.y - 24), 26, 8);
      ctx.fillStyle = '#FFD23F';
      ctx.fillRect(Math.round(p.x - 6), Math.round(p.y - 38), 12, 8);

      ctx.fillStyle = '#14061F';
      ctx.fillRect(p.x - 20, p.y + 12, 40, 6);
      ctx.fillStyle = '#2EF2FF';
      ctx.fillRect(p.x - 19, p.y + 13, Math.round(38 * remainingRatio), 4);
      ctx.restore();
    }
  }

  private drawDropIndicators(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const isFog =
      state.activeDisturbance?.type === 'fog' && state.nowMs <= state.activeDisturbance.endMs;
    const human = state.players.find((p) => p.id === state.humanId && p.isAlive);
    const { radiusX, ellipseRatioY } = GAME_CONFIG.arena;

    for (const ball of state.balls) {
      const evalPos = evaluateBallPosition(ball, state.nowMs, isFog);
      const landing = getEffectiveLanding(ball);
      const lp = arenaToLogical(landing);

      if (ball.bounceWaypoint && !isFog) {
        const fromP = arenaToLogical(ball.from);
        const wpP = arenaToLogical(ball.bounceWaypoint);
        ctx.save();
        ctx.strokeStyle = 'rgba(46, 242, 255, 0.55)';
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(fromP.x, fromP.y);
        ctx.lineTo(wpP.x, wpP.y);
        ctx.lineTo(lp.x, lp.y);
        ctx.stroke();
        ctx.restore();
      }

      if (!evalPos.indicatorVisible) continue;

      const ratioY = ellipseRatioY;
      // Raggio di presa reale (0,09 raggi arena = ~38.7px logici)
      const catchRx = GAME_CONFIG.movement.catchRadius * radiusX;
      const targetR = 26;
      const inPerfectWindow =
        evalPos.remainingMs <= GAME_CONFIG.timing.perfectMs * (ball.isFireball ? 0.7 : 1);
      const inGoodWindow =
        evalPos.remainingMs <= GAME_CONFIG.timing.goodMs * (ball.isFireball ? 0.7 : 1);
      const shrinkR = targetR + (1 - evalPos.indicatorProgress) * 58;

      // Feedback visivo raggio di presa (0,09) quando la palla arriva nel settore umano
      const zone = classifyArenaPoint(landing, state.sectors);
      const inHumanSector = Boolean(
        !state.isDemo && human && zone.zone === 'PLAYER' && zone.playerId === human.id
      );
      const inRange = inHumanSector && human ? isWithinCatchRadius(human.pos, landing) : false;

      ctx.save();

      if (inHumanSector) {
        ctx.strokeStyle = inRange ? 'rgba(57, 255, 136, 0.65)' : 'rgba(255, 210, 63, 0.45)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.ellipse(lp.x, lp.y, catchRx, catchRx * ratioY, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.fillStyle = inPerfectWindow
        ? 'rgba(57, 255, 136, 0.42)'
        : inGoodWindow
        ? 'rgba(46, 242, 255, 0.22)'
        : 'rgba(46, 242, 255, 0.12)';
      ctx.beginPath();
      ctx.ellipse(lp.x, lp.y, targetR, targetR * ratioY, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = inPerfectWindow ? '#FFFFFF' : '#39FF88';
      ctx.lineWidth = inPerfectWindow ? 4 : 3;
      ctx.beginPath();
      ctx.ellipse(lp.x, lp.y, targetR, targetR * ratioY, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = ball.isFireball
        ? '#FF5A1F'
        : inPerfectWindow
        ? '#39FF88'
        : GAME_CONFIG.palette.ballCyan;
      ctx.lineWidth = 3 + evalPos.indicatorProgress * 2;
      ctx.globalAlpha = 0.55 + evalPos.indicatorProgress * 0.45;
      ctx.beginPath();
      ctx.ellipse(lp.x, lp.y, shrinkR, shrinkR * ratioY, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#F5EEDC';
      ctx.fillRect(Math.round(lp.x - 5), Math.round(lp.y - 1), 10, 2);
      ctx.fillRect(Math.round(lp.x - 1), Math.round(lp.y - 4), 2, 8);

      ctx.restore();
    }
  }

  /**
   * Mirino di mira libera (Passo 2):
   * - Visibile solo al giocatore umano attivo (anche sotto Nebbia!)
   * - Cerchio interno pieno = raggio errore Perfetto; cerchio esterno tratteggiato = raggio errore Normale
   * - Colore dinamico: Verde (settore avversario), Giallo (Zona Neutra + avviso anti-blocco), Rosso (proprio settore / fuori campo)
   */
  private drawFreeAimCrosshair(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const human = state.players.find((p) => p.id === state.humanId && p.isAlive);
    if (!human || state.isDemo) return;

    const { radiusX, ellipseRatioY } = GAME_CONFIG.arena;
    const ap = arenaToLogical(state.aimPos);
    const hp = arenaToLogical(human.pos);

    const perfectErr = computeAimErrorRadius('PERFECT', state.keyboardCurve, state.speedRatio);
    const normalErr = computeAimErrorRadius('NORMAL', state.keyboardCurve, state.speedRatio);

    const perfRx = perfectErr * radiusX;
    const perfRy = perfRx * ellipseRatioY;
    const normRx = normalErr * radiusX;
    const normRy = normRx * ellipseRatioY;

    let mainColor = '#39FF88'; // Verde: settore avversario
    let fillTint = 'rgba(57, 255, 136, 0.12)';
    let warningText: string | null = null;

    if (state.aimZone === 'NEUTRAL') {
      mainColor = '#FFD23F'; // Giallo: Zona Neutra
      fillTint = 'rgba(255, 210, 63, 0.16)';
      warningText = 'ATTENZIONE ANTI-BLOCCO';
    } else if (state.aimZone === 'OWN_SECTOR') {
      mainColor = '#FF3B5C'; // Rosso: proprio settore
      fillTint = 'rgba(255, 59, 92, 0.16)';
      warningText = 'PROPRIO SETTORE · FALLO';
    } else if (state.aimZone === 'OUT_OF_BOUNDS') {
      mainColor = '#FF3B5C'; // Rosso: fuori campo
      fillTint = 'rgba(255, 59, 92, 0.18)';
      warningText = 'FUORI CAMPO · FALLO';
    }

    ctx.save();

    // Arco guida discreto se effetto curva attivo
    if (state.keyboardCurve !== 'straight') {
      this.drawCurvedAimLine(ctx, hp, ap, state.keyboardCurve, 'rgba(46, 242, 255, 0.55)');
    }

    // Cerchio esterno tratteggiato (raggio errore Normale)
    ctx.fillStyle = fillTint;
    ctx.beginPath();
    ctx.ellipse(ap.x, ap.y, normRx, normRy, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = mainColor;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.78;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.ellipse(ap.x, ap.y, normRx, normRy, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Cerchio interno pieno (raggio errore Perfetto)
    ctx.globalAlpha = 0.95;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(ap.x, ap.y, perfRx, perfRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Reticolo 8-bit centrale ad alto contrasto
    const cx = Math.round(ap.x);
    const cy = Math.round(ap.y);
    ctx.fillStyle = '#14061F';
    ctx.fillRect(cx - 12, cy - 2, 24, 4);
    ctx.fillRect(cx - 2, cy - 10, 4, 20);

    ctx.fillStyle = mainColor;
    ctx.fillRect(cx - 10, cy - 1, 7, 2);
    ctx.fillRect(cx + 3, cy - 1, 7, 2);
    ctx.fillRect(cx - 1, cy - 8, 2, 6);
    ctx.fillRect(cx - 1, cy + 2, 2, 6);
    ctx.fillStyle = '#F5EEDC';
    ctx.fillRect(cx - 1, cy - 1, 2, 2);

    // Avviso testuale compatto per Zona Neutra o Fallo
    if (warningText) {
      ctx.font = '8px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const labelY = Math.round(ap.y + normRy + 8);
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#14061F';
      ctx.strokeText(warningText, cx, labelY);
      ctx.fillStyle = mainColor;
      ctx.fillText(warningText, cx, labelY);
    }

    ctx.restore();
  }

  private drawCurvedAimLine(
    ctx: CanvasRenderingContext2D,
    from: Vec2,
    to: Vec2,
    curve: CurveType,
    color: string
  ): void {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 14) return;

    let cx = (from.x + to.x) * 0.5;
    let cy = (from.y + to.y) * 0.5;
    if (curve !== 'straight') {
      const perpX = -dy / dist;
      const perpY = dx / dist;
      const sign = curve === 'left' ? -1 : 1;
      cx += perpX * dist * 0.28 * sign;
      cy += perpY * dist * 0.28 * sign;
    }

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 7]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y - 8);
    ctx.quadraticCurveTo(cx, cy - 8, to.x, to.y);
    ctx.stroke();
    ctx.restore();
  }

  private drawDepthSortedActors(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const bank = getSpriteBank();
    this.nameplateRects = [];

    const actors = state.players.map((player) => {
      const pos: Vec2 = player.isAlive
        ? player.pos
        : {
            x: Math.cos(player.angle) * player.radius,
            y: Math.sin(player.angle) * player.radius,
          };
      const screen = arenaToLogical(pos);
      return { player, pos, screen };
    });

    actors.sort((a, b) => a.screen.y - b.screen.y);

    for (const { player, screen } of actors) {
      const preset = CHARACTER_PRESETS[player.presetId % CHARACTER_PRESETS.length];
      const depthNorm = Math.max(0, Math.min(1, (screen.y - 160) / 480));
      const baseScale = 2.6 + depthNorm * 0.95;

      if (!player.isAlive) {
        const bobY = Math.sin(state.timeSec * 5 + player.presetId) * 7;
        const wingFrame = Math.floor(state.timeSec * 8 + player.presetId) % 2;
        const sprite = bank.getDevil(player.presetId, wingFrame);
        const w = Math.round(sprite.width * 2.5);
        const h = Math.round(sprite.height * 2.5);
        const flipX = Math.cos(player.angle) > 0;

        ctx.save();
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.ellipse(screen.x, screen.y + 18, 18, 8, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.translate(Math.round(screen.x), Math.round(screen.y - 24 + bobY));
        if (flipX) ctx.scale(-1, 1);
        ctx.drawImage(sprite, -Math.round(w / 2), -Math.round(h / 2), w, h);
        ctx.restore();

        this.drawDevilTag(ctx, player, screen.x, screen.y + 28, preset.primaryColor);
        continue;
      }

      const sinA = Math.sin(player.angle);
      const cosA = Math.cos(player.angle);
      let dir: SpriteDirection = 'front';
      let flipX = false;
      if (sinA > 0.52) {
        dir = 'back';
      } else if (sinA < -0.52) {
        dir = 'front';
      } else {
        dir = 'side';
        flipX = cosA > 0;
      }

      let pose: SpritePose = 'idle0';
      if (player.animState === 'kick' || player.animState === 'perfect_kick') {
        pose = 'kick';
      } else if (player.animState === 'hurt') {
        pose = 'hurt';
      } else if (player.animState === 'win') {
        pose = Math.floor(state.timeSec * 7) % 2 === 0 ? 'win' : 'idle0';
      } else if (player.animState === 'run') {
        pose = Math.floor(player.walkPhase * 4) % 2 === 0 ? 'run0' : 'run1';
      } else {
        pose = Math.floor(state.timeSec * 3.5 + player.presetId) % 2 === 0 ? 'idle0' : 'idle1';
      }

      const sprite = bank.getCharacter(player.presetId, dir, pose);
      const w = Math.round(sprite.width * baseScale * player.squashX);
      const h = Math.round(sprite.height * baseScale * player.squashY);

      ctx.save();

      ctx.fillStyle = 'rgba(10, 3, 18, 0.55)';
      ctx.beginPath();
      ctx.ellipse(screen.x, screen.y + 4, 24 * (baseScale / 3), 11 * (baseScale / 3), 0, 0, Math.PI * 2);
      ctx.fill();

      if (player.id === state.humanId && !state.isDemo) {
        ctx.strokeStyle = '#2EF2FF';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(screen.x, screen.y + 4, 30 * (baseScale / 3), 15 * (baseScale / 3), 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.translate(Math.round(screen.x), Math.round(screen.y + 6));
      if (flipX) ctx.scale(-1, 1);
      ctx.drawImage(sprite, -Math.round(w / 2), -h, w, h);

      if (player.hitFlashTimer > 0 && !state.settings.reduceEffects) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
        ctx.fillRect(-Math.round(w * 0.36), -Math.round(h * 0.92), Math.round(w * 0.72), Math.round(h * 0.84));
      }
      ctx.restore();

      if (player.hasShield) {
        ctx.save();
        const shieldPulse = 1 + Math.sin(state.timeSec * 8) * 0.05;
        ctx.strokeStyle = '#2EF2FF';
        ctx.lineWidth = 3;
        ctx.fillStyle = 'rgba(46, 242, 255, 0.16)';
        ctx.beginPath();
        ctx.ellipse(
          screen.x,
          screen.y - h * 0.45,
          w * 0.54 * shieldPulse,
          h * 0.58 * shieldPulse,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      const rawLabelY = sinA > 0.55 ? screen.y + 24 : screen.y - h - 14;
      const labelY = Math.max(46, Math.min(688, rawLabelY));
      const isLocalPlayer = player.id === state.humanId;
      const rect = this.drawPlayerBadge(
        ctx,
        player,
        screen.x,
        labelY,
        preset.primaryColor,
        preset.symbol,
        state.settings.colorblindMode,
        isLocalPlayer
      );

      if (!isLocalPlayer && !state.isDemo) {
        this.nameplateRects.push(rect);
      }

      if (player.emoteText && player.emoteTimer > 0) {
        this.drawEmoteBubble(ctx, screen.x, Math.max(36, screen.y - h - 38), player.emoteText);
      }
    }
  }

  private drawPlayerBadge(
    ctx: CanvasRenderingContext2D,
    player: PlayerState,
    x: number,
    y: number,
    color: string,
    symbol: string,
    colorblind: boolean,
    isLocalPlayer: boolean
  ): NameplateLogicalRect {
    const label = colorblind ? `${symbol} ${player.name}` : player.name;
    ctx.save();
    ctx.font = '10px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const textW = Math.max(66, ctx.measureText(label).width + 16);
    const boxX = Math.round(x - textW / 2);
    const boxY = Math.round(y - 11);

    ctx.fillStyle = 'rgba(20, 6, 31, 0.88)';
    ctx.fillRect(boxX, boxY, textW, 24);
    ctx.strokeStyle = isLocalPlayer ? '#2EF2FF' : color;
    ctx.lineWidth = 2;
    ctx.strokeRect(boxX, boxY, textW, 24);

    ctx.fillStyle = '#F5EEDC';
    ctx.fillText(label, Math.round(x), boxY + 8);

    const pipSize = 6;
    const pipGap = 4;
    const totalW = player.maxLives * pipSize + (player.maxLives - 1) * pipGap;
    const startX = Math.round(x - totalW / 2);
    const pipY = boxY + 15;

    for (let i = 0; i < player.maxLives; i++) {
      const px = startX + i * (pipSize + pipGap);
      ctx.fillStyle = i < player.lives ? '#FF5A1F' : '#3C224F';
      ctx.fillRect(px, pipY, pipSize, pipSize);
      if (i < player.lives) {
        ctx.fillStyle = '#FFD23F';
        ctx.fillRect(px + 1, pipY + 1, 2, 2);
      }
    }
    ctx.restore();

    return {
      playerId: player.id,
      x: boxX,
      y: boxY,
      w: textW,
      h: 24,
    };
  }

  private drawDevilTag(
    ctx: CanvasRenderingContext2D,
    player: PlayerState,
    x: number,
    y: number,
    color: string
  ): void {
    ctx.save();
    ctx.font = '8px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(20, 6, 31, 0.78)';
    ctx.fillRect(Math.round(x - 36), Math.round(y - 8), 72, 16);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(Math.round(x - 36), Math.round(y - 8), 72, 16);
    ctx.fillStyle = '#E0B8FF';
    ctx.fillText(player.name.slice(0, 7), Math.round(x), Math.round(y));
    ctx.restore();
  }

  private drawEmoteBubble(ctx: CanvasRenderingContext2D, x: number, y: number, text: string): void {
    ctx.save();
    ctx.font = '10px "Press Start 2P", monospace';
    const w = Math.max(58, ctx.measureText(text).width + 16);
    const bx = Math.round(x - w / 2);
    const by = Math.round(y - 14);
    ctx.fillStyle = '#F5EEDC';
    ctx.fillRect(bx, by, w, 22);
    ctx.strokeStyle = '#14061F';
    ctx.lineWidth = 3;
    ctx.strokeRect(bx, by, w, 22);
    ctx.fillStyle = '#14061F';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, Math.round(x), by + 11);
    ctx.restore();
  }

  private drawBalls(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const bank = getSpriteBank();
    const isFog =
      state.activeDisturbance?.type === 'fog' && state.nowMs <= state.activeDisturbance.endMs;

    for (const ball of state.balls) {
      const ev = evaluateBallPosition(ball, state.nowMs, isFog);
      const groundP = arenaToLogical(ev.ground);
      const airP = { x: groundP.x, y: groundP.y - ev.heightPx };

      const shadowScale = Math.max(0.45, 1 - ev.heightPx / 320);
      ctx.save();
      ctx.fillStyle = 'rgba(8, 2, 16, 0.55)';
      ctx.beginPath();
      ctx.ellipse(
        groundP.x,
        groundP.y,
        18 * shadowScale,
        10 * shadowScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      if (ball.isFireball || ball.isGlowingChaos) {
        const glowColor = ball.isFireball
          ? 'rgba(255, 90, 31, 0.45)'
          : 'rgba(255, 210, 63, 0.48)';
        ctx.fillStyle = glowColor;
        ctx.beginPath();
        ctx.arc(airP.x, airP.y, 26 + Math.sin(state.timeSec * 18) * 3, 0, Math.PI * 2);
        ctx.fill();
      }

      const variant = ball.isFireball ? 'fireball' : ball.isGlowingChaos ? 'chaos' : 'normal';
      const spinFrame = Math.floor(state.timeSec * (10 + state.speedRatio * 10));
      const ballSprite = bank.getBall(variant, spinFrame);
      const drawSize = Math.round(32 + (ev.heightPx / 220) * 10);

      ctx.drawImage(
        ballSprite,
        Math.round(airP.x - drawSize / 2),
        Math.round(airP.y - drawSize / 2),
        drawSize,
        drawSize
      );
      ctx.restore();
    }
  }

  private drawAirDisturbances(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const d = state.activeDisturbance;
    if (!d || state.nowMs > d.endMs) return;

    const { centerX, centerY, radiusX, ellipseRatioY } = GAME_CONFIG.arena;
    const radiusY = radiusX * ellipseRatioY;

    if (d.type === 'wind') {
      ctx.save();
      ctx.strokeStyle = '#2EF2FF';
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.72;
      const dirX = d.windVector ? Math.sign(d.windVector.x || 1) : 1;
      for (let i = 0; i < 6; i++) {
        const offset = ((state.timeSec * 420 * dirX + i * 190) % 900 + 900) % 900 - 450;
        const y = centerY - 140 + i * 56;
        const x = centerX + offset;
        ctx.beginPath();
        ctx.moveTo(x - 60, y);
        ctx.lineTo(x + 60, y);
        ctx.stroke();
        ctx.strokeRect(x + 56 * dirX, y - 10, 12, 10);
      }
      ctx.restore();
    }

    if (d.type === 'fog') {
      ctx.save();
      const pulse = 0.58 + Math.sin(state.timeSec * 6) * 0.08;
      ctx.fillStyle = `rgba(42, 18, 66, ${pulse})`;
      ctx.beginPath();
      ctx.ellipse(centerX, centerY, radiusX * 1.04, radiusY * 1.04, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(130, 88, 175, 0.35)';
      for (let i = 0; i < 9; i++) {
        const cx = centerX - 320 + ((i * 137 + state.timeSec * 90) % 640);
        const cy = centerY - 120 + (i % 4) * 75;
        ctx.fillRect(Math.round(cx - 48), Math.round(cy - 14), 96, 28);
        ctx.fillRect(Math.round(cx - 30), Math.round(cy - 24), 60, 12);
      }

      ctx.font = '14px "Press Start 2P", monospace';
      ctx.fillStyle = '#E0B8FF';
      ctx.textAlign = 'center';
      ctx.fillText('NEBBIA!', centerX, centerY - radiusY + 34);
      ctx.restore();
    }
  }

  private drawParticlesAndFlash(ctx: CanvasRenderingContext2D, state: RenderState): void {
    ctx.save();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const alpha = Math.max(0, 1 - p.age / p.life);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x - p.size / 2), Math.round(p.y - p.size / 2), p.size, p.size);
    }
    ctx.globalAlpha = 1;

    if (!state.settings.reduceEffects && state.impactFlashAlpha > 0 && state.impactFlashPos) {
      const p = arenaToLogical(state.impactFlashPos);
      ctx.globalAlpha = state.impactFlashAlpha;
      ctx.fillStyle = '#FFFFFF';
      const r = 36 + (1 - state.impactFlashAlpha) * 44;
      ctx.beginPath();
      ctx.arc(p.x, p.y - 24, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawCallouts(ctx: CanvasRenderingContext2D, state: RenderState): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const c of state.callouts) {
      const progress = c.age / c.duration;
      const alpha = progress < 0.7 ? 1 : Math.max(0, 1 - (progress - 0.7) / 0.3);
      const p = arenaToLogicalWithHeight({ x: c.x, y: c.y }, c.z + progress * 48);

      ctx.globalAlpha = alpha;
      const fontSize = Math.round(18 * c.scale);
      ctx.font = `${fontSize}px "Press Start 2P", monospace`;

      ctx.lineWidth = 6;
      ctx.strokeStyle = '#14061F';
      ctx.strokeText(c.text, Math.round(p.x), Math.round(p.y));
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, Math.round(p.x), Math.round(p.y));

      if (c.subtext) {
        ctx.font = '10px "Press Start 2P", monospace';
        ctx.lineWidth = 4;
        ctx.strokeText(c.subtext, Math.round(p.x), Math.round(p.y + 22));
        ctx.fillStyle = '#F5EEDC';
        ctx.fillText(c.subtext, Math.round(p.x), Math.round(p.y + 22));
      }
    }
    ctx.restore();
  }

  private drawCountdown(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const { centerX, centerY } = GAME_CONFIG.arena;
    const text = state.countdownValue > 0 ? String(state.countdownValue) : 'VIA!';
    const pulse = state.settings.reduceEffects ? 1 : 1.35 - state.countdownProgress * 0.45;
    const fontSize = Math.round(72 * pulse);

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${fontSize}px "Press Start 2P", monospace`;
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#14061F';
    ctx.strokeText(text, centerX, centerY - 24);
    ctx.fillStyle = state.countdownValue > 0 ? '#FFD23F' : '#39FF88';
    ctx.fillText(text, centerX, centerY - 24);
    ctx.restore();
  }
}
