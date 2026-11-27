import { CHARACTER_PRESETS, GAME_CONFIG } from '../config/gameConfig';
import { evaluateBallPosition, getEffectiveLanding } from '../game/ballPath';
import {
  classifyArenaPoint,
  computeAimErrorRadius,
  computeArenaTransform,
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
import { computeFacingAndLean, selectCharacterPose } from './characterSprites';
import {
  ARENA_IMAGE_GEOMETRY,
  getGameAssets,
  selectSpriteAngleFromVector,
} from './assetLoader';
import { getSpriteBank } from './pixelSprites';
import {
  buildLightningPolyline,
  evaluateLightningState,
  LAVA_FLOW_STREAMS,
  samplePolyline,
  VOLCANIC_LIGHTNING_BOLTS,
} from './volcanicFx';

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
  runVisuals?: {
    ignoreCurveDelay?: boolean;
    ignoreFog?: boolean;
    denseFogLastMs?: number;
    catchRadiusMult?: number;
    aimErrorRadiusMult?: number;
  } | null;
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

const VOLCANO_CRATERS: ReadonlyArray<{ x: number; y: number; r: number }> = [
  { x: 140, y: 145, r: 95 },
  { x: 390, y: 130, r: 112 },
  { x: 910, y: 125, r: 115 },
  { x: 1150, y: 150, r: 95 },
];

export class ArenaRenderer {
  private particles: Particle[] = [];
  private particleCursor = 0;
  private stars: Array<{ x: number; y: number; size: number; phase: number }> = [];
  private embers: Array<{
    x: number;
    y: number;
    speed: number;
    size: number;
    phase: number;
    drift: number;
    tone: number;
  }> = [];
  private staticBackdrop: HTMLCanvasElement | null = null;
  private warmGlowSprite: HTMLCanvasElement | null = null;
  private goldGlowSprite: HTMLCanvasElement | null = null;
  private purpleGlowSprite: HTMLCanvasElement | null = null;
  private obsidianRimCanvas: HTMLCanvasElement | null = null;
  private stoneFloorCanvas: HTMLCanvasElement | null = null;
  private nameplateRects: NameplateLogicalRect[] = [];
  private prevKickingIds = new Set<string>();
  private lastDustSpawnMs = new Map<string, number>();
  private lastSectorCount = 0;
  private sectorResizeFlashTimer = 0;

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

    for (let i = 0; i < 28; i++) {
      this.embers.push({
        x: ((i * 191 + 47) % 1240) + 20,
        y: ((i * 137 + 29) % 700) + 10,
        speed: 14 + (i % 6) * 5.2,
        size: i % 4 === 0 ? 4 : i % 2 === 0 ? 3 : 2,
        phase: i * 1.15,
        drift: 9 + (i % 4) * 5.5,
        tone: i % 3,
      });
    }

    if (typeof document !== 'undefined') {
      // Avvia subito il caricamento asincrono degli asset 16-bit (sfondo, personaggi, UI)
      getGameAssets();
      this.staticBackdrop = this.bakeStaticBackdrop();
      this.warmGlowSprite = this.bakeRadialGlowSprite('warm');
      this.goldGlowSprite = this.bakeRadialGlowSprite('gold');
      this.purpleGlowSprite = this.bakeRadialGlowSprite('purple');
      const stoneTile = this.bakeDarkStoneTile();
      this.obsidianRimCanvas = this.bakeObsidianRim(stoneTile);
      this.stoneFloorCanvas = this.bakeStoneFloor(stoneTile);
    }
  }

  private bakeRadialGlowSprite(kind: 'warm' | 'gold' | 'purple'): HTMLCanvasElement {
    const size = 128;
    const half = size / 2;
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const ctx = off.getContext('2d')!;
    const grad = ctx.createRadialGradient(half, half, 4, half, half, half);
    if (kind === 'gold') {
      grad.addColorStop(0, 'rgba(255, 240, 145, 0.95)');
      grad.addColorStop(0.45, 'rgba(255, 190, 50, 0.55)');
      grad.addColorStop(0.78, 'rgba(255, 130, 28, 0.18)');
      grad.addColorStop(1, 'rgba(255, 130, 28, 0)');
    } else if (kind === 'purple') {
      grad.addColorStop(0, 'rgba(216, 180, 254, 0.85)');
      grad.addColorStop(0.42, 'rgba(147, 51, 234, 0.5)');
      grad.addColorStop(0.76, 'rgba(107, 44, 255, 0.16)');
      grad.addColorStop(1, 'rgba(107, 44, 255, 0)');
    } else {
      grad.addColorStop(0, 'rgba(255, 224, 102, 0.95)');
      grad.addColorStop(0.34, 'rgba(255, 102, 31, 0.65)');
      grad.addColorStop(0.7, 'rgba(196, 42, 18, 0.24)');
      grad.addColorStop(1, 'rgba(255, 90, 31, 0)');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    return off;
  }

  private bakeObsidianRim(stoneTile: HTMLCanvasElement): HTMLCanvasElement {
    const W = GAME_CONFIG.arena.logicalWidth;
    const H = GAME_CONFIG.arena.logicalHeight;
    const { centerX, centerY, radiusX, ellipseRatioY } = GAME_CONFIG.arena;
    const rxOuter = radiusX * 1.24;
    const ryOuter = rxOuter * ellipseRatioY;

    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const ctx = off.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    // Ombra profonda e base in ossidiana scura
    ctx.fillStyle = '#090410';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 20, rxOuter + 30, ryOuter + 24, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#150C1F';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 13, rxOuter + 14, ryOuter + 12, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 8, rxOuter, ryOuter, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#1B1126';
    ctx.fill();
    const pat = ctx.createPattern(stoneTile, 'repeat');
    if (pat) {
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = pat;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#332046';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();

    return off;
  }

  private bakeStoneFloor(stoneTile: HTMLCanvasElement): HTMLCanvasElement {
    const W = GAME_CONFIG.arena.logicalWidth;
    const H = GAME_CONFIG.arena.logicalHeight;
    const { centerX, centerY, radiusX, ellipseRatioY } = GAME_CONFIG.arena;
    const radiusY = radiusX * ellipseRatioY;

    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const ctx = off.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    const padX = 5;
    const padY = 4;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX + padX, radiusY + padY, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#251E2A';
    ctx.fillRect(
      centerX - radiusX - padX,
      centerY - radiusY - padY,
      (radiusX + padX) * 2,
      (radiusY + padY) * 2
    );
    const pat = ctx.createPattern(stoneTile, 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(
        centerX - radiusX - padX,
        centerY - radiusY - padY,
        (radiusX + padX) * 2,
        (radiusY + padY) * 2
      );
    }

    // Leggera profondità radiale 2.5D verso il bordo esterno in ossidiana
    const rimShade = ctx.createRadialGradient(
      centerX,
      centerY,
      radiusX * 0.25,
      centerX,
      centerY,
      radiusX
    );
    rimShade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    rimShade.addColorStop(0.75, 'rgba(12, 6, 18, 0.14)');
    rimShade.addColorStop(1, 'rgba(8, 3, 14, 0.48)');
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.scale(1, ellipseRatioY);
    ctx.translate(-centerX, -centerY);
    ctx.fillStyle = rimShade;
    ctx.fillRect(centerX - radiusX, centerY - radiusX, radiusX * 2, radiusX * 2);
    ctx.restore();

    // Sottili venature pixel-art di lava/calore nella pietra (stile artwork 16-bit)
    const fissures: ReadonlyArray<ReadonlyArray<[number, number]>> = [
      [[-150, 26], [-136, 32], [-126, 46], [-110, 52]],
      [[118, -32], [134, -24], [142, -12]],
      [[-76, -86], [-60, -82], [-52, -70]],
      [[88, 66], [104, 72], [122, 64]],
    ];
    for (const crack of fissures) {
      ctx.strokeStyle = '#120A16';
      ctx.lineWidth = 4;
      ctx.beginPath();
      crack.forEach(([dx, dy], idx) => {
        if (idx === 0) ctx.moveTo(centerX + dx, centerY + dy);
        else ctx.lineTo(centerX + dx, centerY + dy);
      });
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 98, 32, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.restore();

    return off;
  }

  private bakeDarkStoneTile(): HTMLCanvasElement {
    const size = 64;
    const off = document.createElement('canvas');
    off.width = size;
    off.height = size;
    const ctx = off.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    // Base pietra basaltica/ardesia in linea con l'artwork 16-bit vulcanico
    ctx.fillStyle = '#26202B';
    ctx.fillRect(0, 0, size, size);

    // Mattoni in pietra pixel-art sfalsati con variazioni naturali
    const blocks = [
      { x: 0, y: 0, w: 32, h: 16, col: '#2E2734' },
      { x: 32, y: 0, w: 32, h: 16, col: '#28222E' },
      { x: 0, y: 16, w: 16, h: 16, col: '#251F2A' },
      { x: 16, y: 16, w: 32, h: 16, col: '#322A39' },
      { x: 48, y: 16, w: 16, h: 16, col: '#2B2431' },
      { x: 0, y: 32, w: 32, h: 16, col: '#2B2431' },
      { x: 32, y: 32, w: 32, h: 16, col: '#342C3B' },
      { x: 0, y: 48, w: 20, h: 16, col: '#2F2836' },
      { x: 20, y: 48, w: 28, h: 16, col: '#27212C' },
      { x: 48, y: 48, w: 16, h: 16, col: '#2D2633' },
    ];

    for (const b of blocks) {
      ctx.fillStyle = b.col;
      ctx.fillRect(b.x, b.y, b.w, b.h);
      // Bordo superiore leggermente illuminato
      ctx.fillStyle = '#403649';
      ctx.fillRect(b.x + 1, b.y + 1, b.w - 3, 2);
      // Fughe nette scure tra le pietre
      ctx.fillStyle = '#140F19';
      ctx.fillRect(b.x, b.y + b.h - 2, b.w, 2);
      ctx.fillRect(b.x + b.w - 2, b.y, 2, b.h);
    }

    // Grana pixelata in pietra
    const speckles = [
      [6, 6], [22, 10], [40, 6], [56, 12],
      [10, 22], [28, 24], [44, 20], [58, 26],
      [8, 38], [26, 42], [38, 36], [52, 40],
      [12, 54], [30, 56], [42, 52], [56, 58],
    ];
    for (let i = 0; i < speckles.length; i++) {
      const [sx, sy] = speckles[i];
      ctx.fillStyle = i % 2 === 0 ? '#44394E' : '#18121E';
      ctx.fillRect(sx, sy, 2, 2);
    }

    return off;
  }

  /**
   * Verifica se un clic/tocco sullo schermo colpisce la targhetta di un avversario
   * per agganciare subito il mirino al centro del suo settore.
   */
  public hitTestEnemyNameplate(
    screenPos: Vec2,
    viewportW: number,
    viewportH: number,
    isDemo: boolean = false
  ): string | null {
    const tr = computeArenaTransform(viewportW, viewportH, isDemo);
    if (tr.scale <= 0) return null;

    const lx = GAME_CONFIG.arena.centerX + (screenPos.x - tr.centerX) / tr.scale;
    const ly = GAME_CONFIG.arena.centerY + (screenPos.y - tr.centerY) / tr.scale;
    const pad = 12;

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
      ctx.fillStyle = '#B83214';
      ctx.fillRect(mx - 16, my + 2, 32, 6);
      ctx.fillStyle = '#FF5A1F';
      ctx.fillRect(mx - 10, my, 20, 4);
      ctx.fillStyle = '#FFD23F';
      ctx.fillRect(mx - 4, my, 8, 2);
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

  private spawnFootDust(arenaPos: Vec2): void {
    const p = arenaToLogical(arenaPos);
    const dustColors = ['#B5A698', '#8C7E73', '#6E615B'];
    for (let i = 0; i < 2; i++) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      slot.active = true;
      slot.x = p.x + (Math.random() - 0.5) * 14;
      slot.y = p.y + 2 + (Math.random() - 0.5) * 4;
      slot.vx = (Math.random() - 0.5) * 34;
      slot.vy = -14 - Math.random() * 18;
      slot.size = Math.random() < 0.5 ? 4 : 3;
      slot.color = dustColors[(this.particleCursor + i) % dustColors.length];
      slot.age = 0;
      slot.life = 0.24 + Math.random() * 0.14;
      slot.gravity = 18;
    }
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
    if (this.sectorResizeFlashTimer > 0) {
      this.sectorResizeFlashTimer = Math.max(0, this.sectorResizeFlashTimer - dt);
    }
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
    const { centerX, centerY, radiusX } = GAME_CONFIG.arena;
    const tr = computeArenaTransform(width, height, state.isDemo);

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    const assets = getGameAssets();
    const hasBackdrop = Boolean(assets.arenaBackdrop);

    // Calcola dove cade l'immagine 16-bit vulcanica sullo schermo per estenderla senza MAI mostrare bande nere
    const imgScale = radiusX / ARENA_IMAGE_GEOMETRY.radiusX;
    const backdropTopLogicalY = centerY - ARENA_IMAGE_GEOMETRY.centerY * imgScale;
    const backdropBottomLogicalY = backdropTopLogicalY + ARENA_IMAGE_GEOMETRY.height * imgScale;
    const backdropTopScreenY = tr.centerY + (backdropTopLogicalY - centerY) * tr.scale;
    const backdropBottomScreenY = tr.centerY + (backdropBottomLogicalY - centerY) * tr.scale;

    // 0. Estensione vulcanica full-bleed sopra e sotto l'artwork (elimina le bande nere su smartphone verticale!)
    this.drawFullBleedVolcanicExtension(
      ctx,
      width,
      height,
      backdropTopScreenY,
      backdropBottomScreenY,
      state
    );

    // 1. Spazio mondo unificato (identico tra desktop 16:9 e smartphone portrait)
    ctx.save();
    ctx.translate(tr.centerX, tr.centerY);
    ctx.scale(tr.scale, tr.scale);
    if (!state.settings.reduceEffects && (state.shakeX !== 0 || state.shakeY !== 0)) {
      ctx.translate(Math.round(state.shakeX), Math.round(state.shakeY));
    }
    ctx.translate(-centerX, -centerY);

    // 2. Sfondo 16-bit vulcanico + luci torce/lava/vulcani + pavimento dinamico settori & portale compatto
    if (hasBackdrop && assets.arenaBackdrop) {
      const extraBottomLogicalH =
        backdropBottomScreenY < height - 2
          ? Math.ceil((height - backdropBottomScreenY) / Math.max(0.05, tr.scale)) + 32
          : 0;
      this.drawImageArenaBackdrop(
        ctx,
        assets.arenaBackdrop,
        state,
        backdropTopScreenY > 2,
        extraBottomLogicalH
      );
      this.drawBackdropArenaOverlays(ctx, state);
    } else {
      this.drawSkyAndStars(ctx, state);
      this.drawVolcanoCraterAndTorches(ctx, state);
      this.drawArenaFloor(ctx, state);
    }

    // 3. Disturbi a terra (Fiamma, Rimbalzo)
    this.drawGroundDisturbances(ctx, state);

    // 4. Indicatori di caduta a terra + raggio di presa (0,09) per l'umano
    this.drawDropIndicators(ctx, state);

    // 5. Personaggi vivi & Diavoletti ordinati per profondità Y (2.5D)
    this.drawDepthSortedActors(ctx, state);

    // 6. Palle in volo (palla tonda originale + scia infuocata)
    this.drawBalls(ctx, state);

    // 7. Disturbi aerei (Vento, Nebbia)
    this.drawAirDisturbances(ctx, state);

    // 8. Mirino mira libera (sempre visibile al giocatore umano attivo, anche con Nebbia!)
    this.drawFreeAimCrosshair(ctx, state);

    // 9. Particelle pooled 8-bit/16-bit + lampo d'impatto
    this.drawParticlesAndFlash(ctx, state);

    // 10. Etichette fluttuanti
    this.drawCallouts(ctx, state);

    // 11. Conto alla rovescia 3-2-1-VIA! centrato sull'arena
    if (state.countdownActive) {
      this.drawCountdown(ctx, state);
    }

    ctx.restore();

    // 12. Braci e scintille calde che salgono sull'intero schermo (incluso cielo e primo piano su mobile!)
    if (hasBackdrop && !state.settings.reduceEffects) {
      this.drawRisingEmbers(ctx, width, height, state);
    }

    ctx.restore();
  }

  /**
   * Estende in modo continuo il cielo notturno stellato sopra i vulcani e il terreno vulcanico
   * basaltico con crepe di lava sotto l'arena, eliminando completamente le bande sopra/sotto
   * su smartphone verticale e schermi non 16:9.
   */
  private drawFullBleedVolcanicExtension(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    backdropTopScreenY: number,
    backdropBottomScreenY: number,
    state: RenderState
  ): void {
    const t = state.timeSec;
    const splitY = Math.max(0, Math.min(height, Math.round((backdropTopScreenY + backdropBottomScreenY) * 0.5)));

    // Cielo vulcanico superiore (si fonde perfettamente col cielo notturno dell'artwork 16-bit)
    const skyGrad = ctx.createLinearGradient(0, 0, 0, Math.max(140, backdropTopScreenY + 72));
    skyGrad.addColorStop(0, '#090411');
    skyGrad.addColorStop(0.55, '#100619');
    skyGrad.addColorStop(1, '#12081B');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, splitY);

    // Base basaltica scura inferiore (fallback sotto l'estensione 16-bit specchiata del terreno)
    const groundGrad = ctx.createLinearGradient(0, Math.min(height - 80, backdropBottomScreenY - 30), 0, height);
    groundGrad.addColorStop(0, '#1D121B');
    groundGrad.addColorStop(0.5, '#140B15');
    groundGrad.addColorStop(1, '#0C0610');
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, splitY, width, height - splitY);

    // Dettagli cielo superiore quando lo schermo si estende sopra i vulcani (portrait / 16:10)
    if (backdropTopScreenY > 4) {
      // Bagliore caldo soffuso all'orizzonte sopra i crateri vulcanici
      if (this.warmGlowSprite) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const glowPulse = state.settings.reduceEffects ? 0.5 : 0.5 + 0.5 * Math.sin(t * 2.4);
        const r = Math.max(width * 0.44, 170);
        ctx.globalAlpha = 0.14 + glowPulse * 0.07;
        ctx.drawImage(
          this.warmGlowSprite,
          Math.round(width * 0.24 - r),
          Math.round(backdropTopScreenY - r * 0.62),
          Math.round(r * 2),
          Math.round(r * 1.45)
        );
        ctx.drawImage(
          this.warmGlowSprite,
          Math.round(width * 0.78 - r),
          Math.round(backdropTopScreenY - r * 0.62),
          Math.round(r * 2),
          Math.round(r * 1.45)
        );
        ctx.restore();
      }

      // Stelle pixel-art nel cielo notturno superiore
      const starZoneH = Math.max(24, backdropTopScreenY + 12);
      for (let i = 0; i < this.stars.length; i++) {
        const s = this.stars[i];
        const blink = Math.sin(t * 2.2 + s.phase) > -0.35;
        if (!blink) continue;
        const sx = Math.round(((s.x / GAME_CONFIG.arena.logicalWidth) * width));
        const sy = Math.round(((i * 73 + 19) % Math.max(24, Math.floor(starZoneH))));
        const alphaFade = Math.max(0.25, 1 - sy / (starZoneH + 24));
        ctx.save();
        ctx.globalAlpha = alphaFade;
        ctx.fillStyle = s.size === 4 ? '#F5EEDC' : '#8A67B5';
        ctx.fillRect(sx, sy, s.size === 4 ? 3 : 2, s.size === 4 ? 3 : 2);
        ctx.restore();
      }
    }
  }

  private drawRisingEmbers(
    ctx: CanvasRenderingContext2D,
    viewportW: number,
    viewportH: number,
    state: RenderState
  ): void {
    const t = state.timeSec;
    ctx.save();
    for (const e of this.embers) {
      const y = ((e.y * (viewportH / 720) - t * e.speed * 1.1) % viewportH + viewportH) % viewportH;
      const heightNorm = y / Math.max(1, viewportH);
      const x =
        (e.x / GAME_CONFIG.arena.logicalWidth) * viewportW +
        Math.sin(t * 1.45 + e.phase) * e.drift;
      const alpha = Math.max(0.18, Math.min(0.9, heightNorm * 1.15));
      ctx.globalAlpha = alpha;
      ctx.fillStyle =
        e.tone === 0 ? '#FFD23F' : e.tone === 1 ? '#FF8A1F' : '#FF5A1F';
      ctx.fillRect(Math.round(x), Math.round(y), e.size, e.size);
    }
    ctx.restore();
  }

  /**
   * Disegna l'immagine 16-bit vulcanica allineando 1:1 il cerchio di pietra disegnato
   * con le coordinate logiche dell'arena e sovrapponendo bagliori caldi in flicker
   * su torce, pozze di lava e crateri vulcanici.
   */
  private drawImageArenaBackdrop(
    ctx: CanvasRenderingContext2D,
    backdrop: HTMLImageElement,
    state: RenderState,
    featherTop: boolean,
    extraBottomLogicalH: number
  ): void {
    const { centerX, centerY, radiusX } = GAME_CONFIG.arena;
    const imgScale = radiusX / ARENA_IMAGE_GEOMETRY.radiusX;
    const drawX = centerX - ARENA_IMAGE_GEOMETRY.centerX * imgScale;
    const drawY = centerY - ARENA_IMAGE_GEOMETRY.centerY * imgScale;
    const drawW = ARENA_IMAGE_GEOMETRY.width * imgScale;
    const drawH = ARENA_IMAGE_GEOMETRY.height * imgScale;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      backdrop,
      Math.round(drawX),
      Math.round(drawY),
      Math.round(drawW),
      Math.round(drawH)
    );

    // Estensione 16-bit autentica del terreno vulcanico sotto l'arena su schermi verticali:
    // specchia e ripete in continuità la fascia inferiore di roccia vulcanica dell'artwork (zero linea di taglio!)
    if (extraBottomLogicalH > 2 && backdrop.naturalWidth > 0 && backdrop.naturalHeight > 0) {
      const stripSrcY = Math.floor(backdrop.naturalHeight * 0.875);
      const stripSrcH = Math.max(16, backdrop.naturalHeight - stripSrcY);
      const tileH = Math.max(64, Math.round(stripSrcH * imgScale * 1.15));
      const baseY = Math.round(drawY + drawH);
      const tilesNeeded = Math.ceil(extraBottomLogicalH / tileH) + 1;

      for (let i = 0; i < tilesNeeded; i++) {
        const y0 = baseY + i * tileH;
        const flipV = i % 2 === 0;
        ctx.save();
        if (flipV) {
          ctx.translate(0, y0 + tileH);
          ctx.scale(1, -1);
          ctx.drawImage(
            backdrop,
            0,
            stripSrcY,
            backdrop.naturalWidth,
            stripSrcH,
            Math.round(drawX),
            0,
            Math.round(drawW),
            tileH + 1
          );
        } else {
          ctx.drawImage(
            backdrop,
            0,
            stripSrcY,
            backdrop.naturalWidth,
            stripSrcH,
            Math.round(drawX),
            y0,
            Math.round(drawW),
            tileH + 1
          );
        }
        ctx.restore();
      }

      // Vignettatura atmosferica profonda sul terreno inferiore esteso:
      // elimina ogni simmetria percepibile e fa risaltare i pulsanti 3D e i controlli touch!
      const totalExtH = tilesNeeded * tileH;
      const groundVignette = ctx.createLinearGradient(0, baseY - 26, 0, baseY + totalExtH);
      groundVignette.addColorStop(0, 'rgba(18, 9, 24, 0)');
      groundVignette.addColorStop(0.14, 'rgba(16, 8, 22, 0.34)');
      groundVignette.addColorStop(0.45, 'rgba(13, 6, 19, 0.62)');
      groundVignette.addColorStop(1, 'rgba(9, 4, 14, 0.84)');
      ctx.fillStyle = groundVignette;
      ctx.fillRect(Math.round(drawX) - 4, baseY - 26, Math.round(drawW) + 8, totalExtH + 30);
    }

    // Sfumatura morbida sul bordo superiore verso il cielo stellato notturno (zero linea di giunzione!)
    if (featherTop) {
      const topFeatherH = 88;
      const topFade = ctx.createLinearGradient(0, drawY - 2, 0, drawY + topFeatherH);
      topFade.addColorStop(0, 'rgba(18, 8, 27, 1)');
      topFade.addColorStop(0.32, 'rgba(18, 8, 27, 0.72)');
      topFade.addColorStop(0.68, 'rgba(18, 8, 27, 0.24)');
      topFade.addColorStop(1, 'rgba(18, 8, 27, 0)');
      ctx.fillStyle = topFade;
      ctx.fillRect(Math.round(drawX) - 4, Math.round(drawY) - 4, Math.round(drawW) + 8, topFeatherH + 6);
    }

    if (this.warmGlowSprite) {
      const t = state.timeSec;
      const reduce = state.settings.reduceEffects;
      ctx.globalCompositeOperation = 'lighter';

      // Bagliore caldo pulsante sopra i 4 crateri vulcanici
      for (let i = 0; i < ARENA_IMAGE_GEOMETRY.volcanoCraters.length; i++) {
        const vc = ARENA_IMAGE_GEOMETRY.volcanoCraters[i];
        const lx = drawX + vc.x * imgScale;
        const ly = drawY + vc.y * imgScale;
        const flicker = reduce
          ? 0.55
          : 0.5 + 0.28 * Math.sin(t * 4.4 + i * 1.8) + 0.22 * Math.sin(t * 9.3 + i * 2.9);
        const r = vc.r * imgScale * (0.9 + flicker * 0.22);
        ctx.globalAlpha = 0.24 + flicker * 0.18;
        ctx.drawImage(
          this.warmGlowSprite,
          Math.round(lx - r),
          Math.round(ly - r),
          Math.round(r * 2),
          Math.round(r * 2)
        );
      }

      // Bagliore caldo animato attorno alle 4 torce dell'arena
      for (let i = 0; i < ARENA_IMAGE_GEOMETRY.torches.length; i++) {
        const tc = ARENA_IMAGE_GEOMETRY.torches[i];
        const lx = drawX + tc.x * imgScale;
        const ly = drawY + tc.y * imgScale;
        const flicker = reduce
          ? 0.55
          : 0.5 + 0.3 * Math.sin(t * 8.6 + i * 2.2) + 0.2 * Math.sin(t * 16.1 + i * 4.1);
        const r = tc.r * imgScale * (0.9 + flicker * 0.24);
        ctx.globalAlpha = 0.34 + flicker * 0.22;
        ctx.drawImage(
          this.warmGlowSprite,
          Math.round(lx - r),
          Math.round(ly - r),
          Math.round(r * 2),
          Math.round(r * 2)
        );
      }

      // Bagliore caldo sulle pozze di lava attorno all'arena
      for (let i = 0; i < ARENA_IMAGE_GEOMETRY.lavaPools.length; i++) {
        const lp = ARENA_IMAGE_GEOMETRY.lavaPools[i];
        const lx = drawX + lp.x * imgScale;
        const ly = drawY + lp.y * imgScale;
        const pulse = reduce ? 0.5 : 0.5 + 0.5 * Math.sin(t * 3.1 + i * 1.45);
        const rx = lp.r * imgScale * (0.95 + pulse * 0.14);
        const ry = rx * 0.6;
        ctx.globalAlpha = 0.18 + pulse * 0.14;
        ctx.drawImage(
          this.warmGlowSprite,
          Math.round(lx - rx),
          Math.round(ly - ry),
          Math.round(rx * 2),
          Math.round(ry * 2)
        );
      }
    }

    // Colate di lava animate (pendii vulcanici, cascata destra, crepe, bolle e fiamme 16-bit)
    this.drawAnimatedLavaFlows(ctx, drawX, drawY, imgScale, state);

    // Fulmini vulcanici biforcuti sopra i crateri con lampo sulle nuvole di cenere
    this.drawVolcanicLightning(ctx, drawX, drawY, imgScale, state);

    ctx.restore();
  }

  /**
   * Anima le colate di lava sui pendii dei 4 vulcani, la cascata di magma sulla destra,
   * le crepe incandescenti attorno all'arena, le bolle nelle pozze laviche e le lingue di fuoco.
   */
  private drawAnimatedLavaFlows(
    ctx: CanvasRenderingContext2D,
    drawX: number,
    drawY: number,
    imgScale: number,
    state: RenderState
  ): void {
    if (state.settings.reduceEffects) return;

    const t = state.timeSec;
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    for (let sIdx = 0; sIdx < LAVA_FLOW_STREAMS.length; sIdx++) {
      const stream = LAVA_FLOW_STREAMS[sIdx];
      const pulseWave = 0.5 + 0.5 * Math.sin(t * 3.4 + sIdx * 1.3);

      // Bagliore caldo continuo lungo il canale della colata
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'square';
      ctx.lineJoin = 'miter';
      ctx.beginPath();
      for (let i = 0; i < stream.points.length; i++) {
        const px = drawX + stream.points[i].x * imgScale;
        const py = drawY + stream.points[i].y * imgScale;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle =
        stream.kind === 'waterfall'
          ? `rgba(255, 118, 28, ${0.34 + pulseWave * 0.16})`
          : `rgba(255, 92, 24, ${0.22 + pulseWave * 0.18})`;
      ctx.lineWidth = Math.max(2, stream.width * imgScale * 1.25);
      ctx.stroke();
      ctx.restore();

      // Lingue e perle di magma incandescente che scorrono verso il basso
      for (let p = 0; p < stream.pulseCount; p++) {
        const prog = (t * stream.speed + stream.phaseOffset + p / stream.pulseCount) % 1;
        const pt = samplePolyline(stream.points, prog);
        const sx = drawX + pt.x * imgScale;
        const sy = drawY + pt.y * imgScale;

        // Sfumatura morbida in ingresso/uscita dal canale
        const edgeFade = Math.min(1, prog * 5) * Math.min(1, (1 - prog) * 4.5);
        if (edgeFade <= 0.05) continue;

        if (stream.kind === 'waterfall') {
          // Cascata di magma sulla scogliera destra: striature verticali pixel-art in caduta rapida
          const laneShift = ((p % 3) - 1) * 4.2 * imgScale;
          const dropW = Math.max(3, Math.round(4.5 * imgScale));
          const dropH = Math.max(7, Math.round((10 + (p % 2) * 5) * imgScale));
          ctx.globalAlpha = 0.88 * edgeFade;
          ctx.fillStyle = '#FF7A1F';
          ctx.fillRect(Math.round(sx + laneShift - dropW * 0.5), Math.round(sy - dropH * 0.5), dropW + 2, dropH + 2);
          ctx.fillStyle = '#FFD23F';
          ctx.fillRect(Math.round(sx + laneShift - dropW * 0.35), Math.round(sy - dropH * 0.4), dropW, Math.max(4, dropH - 2));
          ctx.fillStyle = '#FFF7C4';
          ctx.fillRect(Math.round(sx + laneShift - 1), Math.round(sy - dropH * 0.25), Math.max(2, dropW - 2), Math.max(3, Math.round(dropH * 0.45)));
        } else {
          // Colata sui pendii vulcanici o crepe laviche a terra
          const bead = Math.max(3, Math.round(stream.width * imgScale * 0.72));
          const tailX = sx - pt.tx * bead * 1.4;
          const tailY = sy - pt.ty * bead * 1.4;

          ctx.globalAlpha = 0.72 * edgeFade;
          ctx.fillStyle = '#FF6A1A';
          ctx.fillRect(Math.round(tailX - bead * 0.5), Math.round(tailY - bead * 0.5), bead, bead);

          ctx.globalAlpha = 0.92 * edgeFade;
          ctx.fillStyle = '#FFD23F';
          ctx.fillRect(Math.round(sx - bead * 0.5), Math.round(sy - bead * 0.5), bead, bead);

          const core = Math.max(2, Math.round(bead * 0.52));
          ctx.fillStyle = '#FFF6C8';
          ctx.fillRect(Math.round(sx - core * 0.5), Math.round(sy - core * 0.5), core, core);
        }
      }
    }

    // Spruzzi e schiuma lavica alla base della cascata destra (1241, 334)
    const splashX = drawX + 1241 * imgScale;
    const splashY = drawY + 334 * imgScale;
    for (let i = 0; i < 4; i++) {
      const sp = (t * 2.1 + i * 0.25) % 1;
      const spreadX = Math.sin(i * 2.4 + Math.floor(t * 2.1 + i * 0.25) * 1.7) * 14 * imgScale * sp;
      const riseY = -Math.sin(sp * Math.PI) * 16 * imgScale;
      const alpha = (1 - sp) * 0.95;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = i % 2 === 0 ? '#FFF4B8' : '#FFD23F';
      ctx.fillRect(Math.round(splashX + spreadX), Math.round(splashY + riseY), 3, 3);
    }

    // Bolle di magma e scintille che scoppiano nelle 5 pozze di lava attorno all'arena
    for (let i = 0; i < ARENA_IMAGE_GEOMETRY.lavaPools.length; i++) {
      const lp = ARENA_IMAGE_GEOMETRY.lavaPools[i];
      const cx = drawX + lp.x * imgScale;
      const cy = drawY + lp.y * imgScale;

      for (let b = 0; b < 2; b++) {
        const cycle = (t * (0.95 + b * 0.35) + i * 0.37 + b * 0.52) % 1;
        const bx = cx + Math.sin(i * 3.1 + b * 2.2) * lp.r * imgScale * 0.26;
        const by = cy + Math.cos(i * 2.3 + b * 1.9) * lp.r * imgScale * 0.14;
        if (cycle < 0.72) {
          const grow = cycle / 0.72;
          const r = Math.max(2, Math.round((2 + grow * 4.5) * imgScale));
          ctx.globalAlpha = 0.85 * (1 - grow * 0.35);
          ctx.fillStyle = '#FF9C24';
          ctx.fillRect(Math.round(bx - r), Math.round(by - r * 0.6), r * 2, Math.max(2, Math.round(r * 1.2)));
          ctx.fillStyle = '#FFF3B0';
          ctx.fillRect(Math.round(bx - r * 0.5), Math.round(by - r * 0.4), Math.max(2, r), Math.max(2, Math.round(r * 0.6)));
        } else {
          // Scoppio della bolla con 2 micro-scintille pixel-art
          const pop = (cycle - 0.72) / 0.28;
          ctx.globalAlpha = 1 - pop;
          ctx.fillStyle = '#FFF7C4';
          ctx.fillRect(Math.round(bx - pop * 8), Math.round(by - pop * 11), 2, 2);
          ctx.fillRect(Math.round(bx + pop * 7), Math.round(by - pop * 9), 2, 2);
        }
      }
    }

    // Lingue di fuoco pixel-art vive sui 4 crateri vulcanici e sulle 4 torce dell'arena
    for (let i = 0; i < ARENA_IMAGE_GEOMETRY.volcanoCraters.length; i++) {
      const vc = ARENA_IMAGE_GEOMETRY.volcanoCraters[i];
      const fx = drawX + vc.x * imgScale;
      const fy = drawY + vc.y * imgScale;
      for (let f = 0; f < 3; f++) {
        const phase = (t * (2.6 + f * 0.6) + i * 0.7 + f * 0.33) % 1;
        const ox = Math.sin(t * 7.5 + i * 2 + f * 3) * 8 * imgScale;
        const oy = -phase * 22 * imgScale;
        const sz = Math.max(2, Math.round((5 - phase * 3.5) * imgScale));
        ctx.globalAlpha = (1 - phase) * 0.88;
        ctx.fillStyle = phase < 0.4 ? '#FFF3B0' : phase < 0.72 ? '#FFD23F' : '#FF5A1F';
        ctx.fillRect(Math.round(fx + ox - sz * 0.5), Math.round(fy + oy - sz * 0.5), sz, sz);
      }
    }

    for (let i = 0; i < ARENA_IMAGE_GEOMETRY.torches.length; i++) {
      const tc = ARENA_IMAGE_GEOMETRY.torches[i];
      const fx = drawX + tc.x * imgScale;
      const fy = drawY + tc.y * imgScale - 6 * imgScale;
      for (let f = 0; f < 2; f++) {
        const phase = (t * (3.8 + f * 1.1) + i * 0.55 + f * 0.47) % 1;
        const ox = Math.sin(t * 11 + i * 1.9 + f * 2.5) * 4.5 * imgScale;
        const oy = -phase * 16 * imgScale;
        const sz = Math.max(2, Math.round((4.2 - phase * 2.6) * imgScale));
        ctx.globalAlpha = (1 - phase) * 0.92;
        ctx.fillStyle = phase < 0.45 ? '#FFF5C0' : '#FF8A1F';
        ctx.fillRect(Math.round(fx + ox - sz * 0.5), Math.round(fy + oy - sz * 0.5), sz, sz);
      }
    }

    ctx.restore();
  }

  /**
   * Anima i fulmini vulcanici biforcuti sopra i crateri con breve illuminazione
   * atmosferica delle nubi di cenere.
   */
  private drawVolcanicLightning(
    ctx: CanvasRenderingContext2D,
    drawX: number,
    drawY: number,
    imgScale: number,
    state: RenderState
  ): void {
    if (state.settings.reduceEffects) return;

    const t = state.timeSec;
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    for (let i = 0; i < VOLCANIC_LIGHTNING_BOLTS.length; i++) {
      const bolt = VOLCANIC_LIGHTNING_BOLTS[i];
      const strike = evaluateLightningState(t, bolt);
      if (!strike.active) continue;

      const { main, branch } = buildLightningPolyline(bolt, strike.strikeSeed);

      // 1. Lampo soffuso nelle nuvole vulcaniche dietro il fulmine
      if (this.purpleGlowSprite) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const mid = main[Math.floor(main.length * 0.45)];
        const mx = drawX + mid.x * imgScale;
        const my = drawY + mid.y * imgScale;
        const flashR = 140 * imgScale;
        ctx.globalAlpha = strike.skyFlashAlpha;
        ctx.drawImage(
          this.purpleGlowSprite,
          Math.round(mx - flashR),
          Math.round(my - flashR * 0.75),
          Math.round(flashR * 2),
          Math.round(flashR * 1.5)
        );
        if (this.goldGlowSprite) {
          ctx.globalAlpha = strike.skyFlashAlpha * 0.65;
          ctx.drawImage(
            this.goldGlowSprite,
            Math.round(mx - flashR * 0.6),
            Math.round(my - flashR * 0.5),
            Math.round(flashR * 1.2),
            Math.round(flashR)
          );
        }
        ctx.restore();
      }

      // 2. Scarica elettrica 16-bit a 3 livelli (alone viola-oro -> corpo luminoso -> nucleo bianco)
      const strokePath = (pts: ReadonlyArray<{ x: number; y: number }>, widthScale: number) => {
        if (pts.length < 2) return;
        ctx.beginPath();
        for (let k = 0; k < pts.length; k++) {
          const px = Math.round(drawX + pts[k].x * imgScale);
          const py = Math.round(drawY + pts[k].y * imgScale);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.lineCap = 'square';
        ctx.lineJoin = 'miter';

        ctx.strokeStyle = `rgba(216, 152, 255, ${0.48 * strike.intensity})`;
        ctx.lineWidth = Math.max(3, 6.8 * widthScale * imgScale);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 224, 248, ${0.86 * strike.intensity})`;
        ctx.lineWidth = Math.max(2, 3.2 * widthScale * imgScale);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 253, 240, ${0.98 * strike.intensity})`;
        ctx.lineWidth = Math.max(1.2, 1.6 * widthScale * imgScale);
        ctx.stroke();
      };

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      strokePath(main, 1.0);
      strokePath(branch, 0.65);

      // Scintilla d'impatto al punto finale vicino al cratere
      const tip = main[main.length - 1];
      const tx = Math.round(drawX + tip.x * imgScale);
      const ty = Math.round(drawY + tip.y * imgScale);
      const sparkR = Math.max(3, Math.round(5.5 * imgScale * strike.intensity));
      ctx.fillStyle = `rgba(255, 252, 232, ${strike.intensity})`;
      ctx.fillRect(tx - sparkR, ty - 1, sparkR * 2, 3);
      ctx.fillRect(tx - 1, ty - sparkR, 3, sparkR * 2);
      ctx.restore();
    }

    ctx.restore();
  }

  /**
   * Pavimento dinamico 16-bit dentro l'anello d'ossidiana dell'arena:
   * - Sostituisce l'interno statico a 6 spicchi con mattoni basaltici 16-bit puliti così quando i
   *   giocatori vengono eliminati (6 -> 5 -> 4 -> 3 -> 2) si vedono SOLO i settori reali e le loro
   *   nuove dimensioni senza vecchie linee fantasma sullo sfondo!
   * - Disegna il disco centrale della Zona Neutra compatto (grandezza della sfera) e senza scritta.
   */
  private drawBackdropArenaOverlays(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const { centerX, centerY, radiusX, ellipseRatioY, neutralZoneRadius } = GAME_CONFIG.arena;
    const radiusY = radiusX * ellipseRatioY;
    const t = state.timeSec;

    // Rileva riduzione numero settori (es. 6 -> 5 -> 4 -> 3 -> 2) per animare un lampo di forgiatura sui nuovi confini
    const activeSectorCount = state.sectors.length;
    if (activeSectorCount !== this.lastSectorCount) {
      if (
        !state.isDemo &&
        this.lastSectorCount > 0 &&
        activeSectorCount > 0 &&
        activeSectorCount < this.lastSectorCount
      ) {
        this.sectorResizeFlashTimer = 0.95;
      }
      this.lastSectorCount = activeSectorCount;
    }
    const resizeFlash = state.settings.reduceEffects
      ? 0
      : Math.min(1, this.sectorResizeFlashTimer / 0.95);

    let aimedEnemyId: string | null = null;
    if (!state.isDemo && state.aimZone === 'ENEMY_SECTOR') {
      const zone = classifyArenaPoint(state.aimPos, state.sectors);
      if (zone.zone === 'PLAYER') aimedEnemyId = zone.playerId;
    }

    const isFog =
      state.activeDisturbance?.type === 'fog' && state.nowMs <= state.activeDisturbance.endMs;
    const incomingSectorIds = new Set<string>();
    if (!isFog) {
      for (const ball of state.balls) {
        const ev = evaluateBallPosition(ball, state.nowMs, false);
        if (!ev.indicatorVisible) continue;
        const landing = getEffectiveLanding(ball);
        const zone = classifyArenaPoint(landing, state.sectors);
        if (zone.zone === 'PLAYER') {
          incomingSectorIds.add(zone.playerId);
        }
      }
    }

    // Clip leggermente esteso (+3px) per coprire al 100% qualsiasi residuo delle 6 linee statiche dell'artwork di sfondo
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX + 3, radiusY + 2, 0, 0, Math.PI * 2);
    ctx.clip();

    // 1. Pavimento basaltico 16-bit pulito (copre completamente le vecchie 6 sezioni statiche e la scritta centrale)
    if (this.stoneFloorCanvas) {
      ctx.drawImage(this.stoneFloorCanvas, 0, 0);
    } else {
      ctx.fillStyle = '#251E2A';
      ctx.fillRect(centerX - radiusX - 4, centerY - radiusY - 4, (radiusX + 4) * 2, (radiusY + 4) * 2);
    }

    // 2. Spicchi dinamici reali per ogni giocatore vivo: tinta pietra distinta + arco perimetrale colorato
    for (let sIdx = 0; sIdx < state.sectors.length; sIdx++) {
      const sector = state.sectors[sIdx];
      const player = state.players.find((p) => p.id === sector.playerId);
      if (!player) continue;
      const preset = CHARACTER_PRESETS[player.presetId % CHARACTER_PRESETS.length];
      const isAimTarget = aimedEnemyId === player.id;
      const isIncomingBall = incomingSectorIds.has(player.id);
      const isHumanSector = !state.isDemo && player.id === state.humanId;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      const steps = Math.max(28, Math.round((sector.halfSweep * 2 * 36) / Math.PI));
      const start = sector.centerAngle - sector.halfSweep;
      const end = sector.centerAngle + sector.halfSweep;
      for (let i = 0; i <= steps; i++) {
        const a = start + ((end - start) * i) / steps;
        ctx.lineTo(
          centerX + Math.cos(a) * (radiusX + 3),
          centerY + Math.sin(a) * (radiusY + 2)
        );
      }
      ctx.closePath();

      // Alternanza leggera di luce pietra fra spicchi adiacenti per staccare nettamente le nuove dimensioni
      ctx.fillStyle = sIdx % 2 === 0 ? 'rgba(255, 245, 230, 0.045)' : 'rgba(8, 3, 14, 0.14)';
      ctx.fill();

      // Tinta pietra distinta e ben leggibile del personaggio proprietario dello spicchio
      ctx.fillStyle = preset.primaryColor;
      ctx.globalAlpha = isIncomingBall
        ? 0.34
        : isAimTarget
        ? 0.32
        : isHumanSector
        ? 0.29
        : 0.22;
      ctx.fill();

      if (isIncomingBall) {
        const pulse = state.settings.reduceEffects ? 0.6 : 0.5 + 0.5 * Math.sin(t * 10);
        ctx.globalAlpha = 1;
        ctx.fillStyle = `rgba(255, 138, 36, ${0.14 + pulse * 0.12})`;
        ctx.fill();
      } else if (isAimTarget) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(57, 255, 136, 0.15)';
        ctx.fill();
      } else if (isHumanSector) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(46, 242, 255, 0.07)';
        ctx.fill();
      }

      if (resizeFlash > 0) {
        ctx.globalAlpha = resizeFlash * 0.18;
        ctx.fillStyle = '#FFD23F';
        ctx.fill();
      }

      // Arco colorato lungo il bordo esterno dello spicchio (mostra a colpo d'occhio quanto si è allargata ogni zona!)
      ctx.globalAlpha = isAimTarget || isIncomingBall ? 0.96 : isHumanSector ? 0.88 : 0.72;
      ctx.strokeStyle = isAimTarget
        ? '#39FF88'
        : isIncomingBall
        ? '#FFAE33'
        : isHumanSector
        ? '#2EF2FF'
        : preset.primaryColor;
      ctx.lineWidth = isAimTarget || isIncomingBall ? 7 : isHumanSector ? 6.5 : 5.5;
      ctx.beginPath();
      ctx.ellipse(centerX, centerY, radiusX - 4, radiusY - 3, 0, start + 0.012, end - 0.012);
      ctx.stroke();

      // Tacca mediana incisa sul pavimento dello spicchio (si sposta dinamicamente al centro della nuova sezione)
      const midIn = arenaToLogical({
        x: Math.cos(sector.centerAngle) * 0.84,
        y: Math.sin(sector.centerAngle) * 0.84,
      });
      const midOut = arenaToLogical({
        x: Math.cos(sector.centerAngle) * 0.94,
        y: Math.sin(sector.centerAngle) * 0.94,
      });
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = preset.primaryColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(midIn.x, midIn.y);
      ctx.lineTo(midOut.x, midOut.y);
      ctx.stroke();

      ctx.restore();

      if (state.settings.colorblindMode) {
        const symPos = arenaToLogical({
          x: Math.cos(sector.centerAngle) * 0.52,
          y: Math.sin(sector.centerAngle) * 0.52,
        });
        ctx.save();
        ctx.font = 'bold 24px "Press Start 2P", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#F5EEDC';
        ctx.globalAlpha = 0.84;
        ctx.fillText(preset.symbol, Math.round(symPos.x), Math.round(symPos.y));
        ctx.restore();
      }
    }

    // 3. Sottile anello inciso nella pietra come riferimento visivo di profondità
    ctx.save();
    ctx.strokeStyle = 'rgba(220, 206, 194, 0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX * 0.66, radiusY * 0.66, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 4. Solchi divisori scolpiti nella pietra SOLO lungo i confini dei settori attivi (6 -> 5 -> 4 -> 3 -> 2)
    ctx.save();
    for (const sector of state.sectors) {
      const a = sector.centerAngle - sector.halfSweep;
      const inner = arenaToLogical({
        x: Math.cos(a) * neutralZoneRadius,
        y: Math.sin(a) * neutralZoneRadius,
      });
      const outer = arenaToLogical({ x: Math.cos(a) * 1.01, y: Math.sin(a) * 1.01 });

      // Solco d'ossidiana scura profondo
      ctx.strokeStyle = 'rgba(10, 5, 16, 0.96)';
      ctx.lineWidth = 8.5;
      ctx.beginPath();
      ctx.moveTo(inner.x, inner.y);
      ctx.lineTo(outer.x, outer.y);
      ctx.stroke();

      // Cresta pietra chiara ben leggibile
      ctx.strokeStyle =
        resizeFlash > 0
          ? `rgba(255, 224, 118, ${0.88 + resizeFlash * 0.12})`
          : 'rgba(242, 234, 220, 0.92)';
      ctx.lineWidth = resizeFlash > 0 ? 3.8 : 3;
      ctx.beginPath();
      ctx.moveTo(inner.x, inner.y);
      ctx.lineTo(outer.x, outer.y);
      ctx.stroke();

      // Lampo dorato lungo le nuove linee quando le zone si riducono dopo un'eliminazione
      if (resizeFlash > 0) {
        ctx.strokeStyle = `rgba(255, 128, 32, ${resizeFlash * 0.65})`;
        ctx.lineWidth = 10 * resizeFlash + 4;
        ctx.beginPath();
        ctx.moveTo(inner.x, inner.y);
        ctx.lineTo(outer.x, outer.y);
        ctx.stroke();
      }
    }
    ctx.restore();

    // 5. Zona Neutra centrale compatta: cerchio esatto della grandezza della sfera (~44px), SENZA scritta
    const nzRx = radiusX * neutralZoneRadius;
    const nzRy = radiusY * neutralZoneRadius;
    const aimNeutral = state.aimZone === 'NEUTRAL' && !state.isDemo;
    const portalPulse = state.settings.reduceEffects ? 0.55 : 0.5 + 0.5 * Math.sin(t * 3.8);

    if (this.purpleGlowSprite) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (aimNeutral ? 0.42 : 0.24) + portalPulse * 0.12;
      const gRx = nzRx * (1.16 + portalPulse * 0.06);
      const gRy = nzRy * (1.16 + portalPulse * 0.06);
      ctx.drawImage(
        aimNeutral && this.goldGlowSprite ? this.goldGlowSprite : this.purpleGlowSprite,
        Math.round(centerX - gRx),
        Math.round(centerY - gRy),
        Math.round(gRx * 2),
        Math.round(gRy * 2)
      );
      ctx.restore();
    }

    ctx.save();
    // Interno scuro incassato del piccolo cerchio centrale (grandezza sfera)
    ctx.fillStyle = aimNeutral ? '#3E1F2A' : '#130720';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, nzRx, nzRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sottile anello interno incassato
    ctx.strokeStyle = aimNeutral
      ? 'rgba(255, 210, 63, 0.55)'
      : `rgba(139, 92, 246, ${0.32 + portalPulse * 0.22})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, nzRx * 0.58, nzRy * 0.58, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Bordo esterno nitido del cerchio centrale (stessa impronta della sfera)
    ctx.strokeStyle = aimNeutral
      ? '#FFD23F'
      : `rgba(192, 132, 252, ${0.72 + portalPulse * 0.24})`;
    ctx.lineWidth = aimNeutral ? 2.8 : 2.2;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, nzRx, nzRy, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 6 micro-scintille pixel-art viola aderenti al bordo del piccolo cerchio
    if (!state.settings.reduceEffects) {
      const orbitCount = 6;
      const palette = ['#D8B4FE', '#A855F7', '#F3E8FF'];
      for (let i = 0; i < orbitCount; i++) {
        const dir = i % 2 === 0 ? 1 : -0.75;
        const speed = i % 2 === 0 ? 0.95 : 0.62;
        const angle = (i / orbitCount) * Math.PI * 2 + t * speed * dir;
        const px = centerX + Math.cos(angle) * nzRx;
        const py = centerY + Math.sin(angle) * nzRy - Math.abs(Math.sin(t * 3.2 + i)) * 2;
        const pSize = 2;
        ctx.globalAlpha = 0.45 + 0.45 * (0.5 + 0.5 * Math.sin(t * 5 + i));
        ctx.fillStyle = aimNeutral && i % 2 === 0 ? '#FFD23F' : palette[i % palette.length];
        ctx.fillRect(Math.round(px - 1), Math.round(py - 1), pSize, pSize);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    ctx.restore(); // Fine clip ellisse arena

    // Bordo interno d'ossidiana + perni di giunzione sui confini dei settori attivi
    ctx.save();
    ctx.strokeStyle = 'rgba(18, 8, 24, 0.9)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX + 2, radiusY + 1.5, 0, 0, Math.PI * 2);
    ctx.stroke();

    for (const sector of state.sectors) {
      const a = sector.centerAngle - sector.halfSweep;
      const cap = arenaToLogical({ x: Math.cos(a), y: Math.sin(a) });
      ctx.fillStyle = '#12081A';
      ctx.fillRect(Math.round(cap.x - 5), Math.round(cap.y - 4), 10, 8);
      ctx.fillStyle = resizeFlash > 0 ? '#FFD23F' : '#E8D8BE';
      ctx.fillRect(Math.round(cap.x - 3), Math.round(cap.y - 2), 6, 4);
    }
    ctx.restore();

    // Arco esterno luminoso pulsante sullo spicchio verso cui si dirige la palla
    if (incomingSectorIds.size > 0) {
      const pulse = state.settings.reduceEffects ? 0.75 : 0.65 + 0.35 * Math.sin(t * 10);
      for (const sector of state.sectors) {
        if (!incomingSectorIds.has(sector.playerId)) continue;
        const start = sector.centerAngle - sector.halfSweep;
        const end = sector.centerAngle + sector.halfSweep;

        ctx.save();
        ctx.strokeStyle = `rgba(255, 145, 36, ${0.46 * pulse})`;
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.ellipse(centerX, centerY, radiusX + 1, radiusY + 1, 0, start, end);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 224, 102, ${0.78 + 0.22 * pulse})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, start, end);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Morte improvvisa: sottile pulsazione cremisi/oro lungo l'anello dell'arena
    if (state.duelSuddenDeath) {
      const sdPulse = 0.5 + 0.5 * Math.sin(t * 9);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 90, 31, ${0.42 + sdPulse * 0.35})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(centerX, centerY, radiusX + 2, radiusY + 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawSkyAndStars(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const H = GAME_CONFIG.arena.logicalHeight;
    const t = state.timeSec;

    if (this.staticBackdrop) {
      ctx.drawImage(this.staticBackdrop, 0, 0);
    }

    // Bagliore caldo animato sopra i crateri dei vulcani sullo sfondo (sprite radiale pre-baked)
    if (this.warmGlowSprite) {
      ctx.save();
      for (let i = 0; i < VOLCANO_CRATERS.length; i++) {
        const vc = VOLCANO_CRATERS[i];
        const flicker = state.settings.reduceEffects
          ? 0.5
          : 0.5 + 0.3 * Math.sin(t * 4.2 + i * 1.9) + 0.2 * Math.sin(t * 9.7 + i * 3.1);
        const glowR = vc.r * (0.94 + flicker * 0.16);
        ctx.globalAlpha = 0.32 + flicker * 0.2;
        ctx.drawImage(
          this.warmGlowSprite,
          Math.round(vc.x - glowR),
          Math.round(vc.y - 10 - glowR),
          Math.round(glowR * 2),
          Math.round(glowR * 2)
        );
      }
      ctx.restore();
    }

    for (const s of this.stars) {
      const blink = Math.sin(t * 2.5 + s.phase) > -0.35;
      if (!blink) continue;
      ctx.fillStyle = s.size === 4 ? '#F5EEDC' : '#7B52A8';
      ctx.fillRect(s.x, s.y, s.size, s.size);
    }

    // Braci e scintille lente che salgono sullo sfondo
    if (!state.settings.reduceEffects) {
      ctx.save();
      for (const e of this.embers) {
        const y = ((e.y - t * e.speed) % H + H) % H;
        const heightNorm = y / H; // 1 in basso, 0 in alto
        const x = e.x + Math.sin(t * 1.45 + e.phase) * e.drift;
        const alpha = Math.max(0.12, Math.min(0.88, heightNorm * 1.15));
        ctx.globalAlpha = alpha;
        ctx.fillStyle =
          e.tone === 0 ? '#FFD23F' : e.tone === 1 ? '#FF6A1F' : '#FF3D2E';
        ctx.fillRect(Math.round(x), Math.round(y), e.size, e.size);
      }
      ctx.restore();
    }
  }

  private drawVolcanoCraterAndTorches(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const t = state.timeSec;
    const { centerX, centerY, radiusX, ellipseRatioY } = GAME_CONFIG.arena;
    const rxOuter = radiusX * 1.24;
    const ryOuter = rxOuter * ellipseRatioY;

    // 1. Anello in ossidiana scura pre-baked con texture pietra pixel-art
    if (this.obsidianRimCanvas) {
      ctx.drawImage(this.obsidianRimCanvas, 0, 0);
    }

    ctx.save();

    // Fessura energetica di lava arancione incastonata nell'ossidiana
    const magmaPulse = state.duelSuddenDeath
      ? 0.55 + 0.45 * Math.sin(t * 9)
      : 0.5 + 0.5 * Math.sin(t * 2.6);

    ctx.strokeStyle = `rgba(255, 90, 31, ${0.42 + magmaPulse * 0.34})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 8, rxOuter * 0.94, ryOuter * 0.94, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 210, 63, ${0.28 + magmaPulse * 0.32})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 18]);
    ctx.lineDashOffset = -t * 14;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 8, rxOuter * 0.94, ryOuter * 0.94, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Vene/tacche di lava e energia arancione lungo il bordo in ossidiana
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rIn = 1.04;
      const rOut = 1.19;
      const x1 = centerX + Math.cos(a) * radiusX * rIn;
      const y1 = centerY + 8 + Math.sin(a) * radiusX * ellipseRatioY * rIn;
      const x2 = centerX + Math.cos(a) * radiusX * rOut;
      const y2 = centerY + 8 + Math.sin(a) * radiusX * ellipseRatioY * rOut;
      const veinPulse = 0.45 + 0.55 * Math.sin(t * 3.2 + i * 0.9);
      ctx.strokeStyle =
        i % 2 === 0
          ? `rgba(255, 90, 31, ${0.45 + veinPulse * 0.45})`
          : `rgba(255, 168, 43, ${0.32 + veinPulse * 0.4})`;
      ctx.lineWidth = i % 2 === 0 ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(Math.round(x1), Math.round(y1));
      ctx.lineTo(Math.round(x2), Math.round(y2));
      ctx.stroke();

      // Nodo di brace incandescente pixelato
      const nx = centerX + Math.cos(a) * radiusX * 1.11;
      const ny = centerY + 8 + Math.sin(a) * radiusX * ellipseRatioY * 1.11;
      ctx.fillStyle = veinPulse > 0.65 ? '#FFD23F' : '#FF5A1F';
      ctx.fillRect(Math.round(nx - 3), Math.round(ny - 2), 6, 4);
    }
    ctx.restore();

    // 2. 4 Torce dell'arena con bagliore caldo radiale animato (flicker)
    const torchCoords = [
      { x: 145, y: 205 },
      { x: 1135, y: 205 },
      { x: 105, y: 585 },
      { x: 1175, y: 585 },
    ];
    for (let i = 0; i < torchCoords.length; i++) {
      const tc = torchCoords[i];
      const flicker = state.settings.reduceEffects
        ? 0.55
        : 0.5 + 0.28 * Math.sin(t * 8.5 + i * 2.1) + 0.22 * Math.sin(t * 15.3 + i * 4.3);

      // Bagliore caldo radiale attorno alla torcia (sprite pre-baked con flicker fluido)
      if (this.warmGlowSprite) {
        ctx.save();
        const glowRadius = 96 + flicker * 26;
        const glowY = tc.y - 14;
        ctx.globalAlpha = 0.45 + flicker * 0.22;
        ctx.drawImage(
          this.warmGlowSprite,
          Math.round(tc.x - glowRadius),
          Math.round(glowY - glowRadius),
          Math.round(glowRadius * 2),
          Math.round(glowRadius * 2)
        );
        ctx.restore();
      }

      // Braciere in pietra ossidiana pixel-art
      ctx.fillStyle = '#0F0718';
      ctx.fillRect(tc.x - 18, tc.y, 36, 44);
      ctx.fillStyle = '#2B1B3B';
      ctx.fillRect(tc.x - 14, tc.y + 4, 28, 36);
      ctx.fillStyle = '#472D5E';
      ctx.fillRect(tc.x - 16, tc.y, 32, 8);
      ctx.fillStyle = '#FF5A1F';
      ctx.fillRect(tc.x - 10, tc.y + 2, 20, 3);

      // Fiamma pixelata animata
      const f = Math.floor(t * 9 + i) % 3;
      ctx.fillStyle = '#D93419';
      ctx.fillRect(tc.x - 12, tc.y - 18 - f * 2, 24, 18 + f * 2);
      ctx.fillStyle = '#FF6A1F';
      ctx.fillRect(tc.x - 8, tc.y - 26 + f * 2, 16, 22);
      ctx.fillStyle = '#FFD23F';
      ctx.fillRect(tc.x - 4, tc.y - 16 - f, 8, 14);
      ctx.fillStyle = '#FFF5C0';
      ctx.fillRect(tc.x - 2, tc.y - 10, 4, 6);
    }
  }

  private drawArenaFloor(ctx: CanvasRenderingContext2D, state: RenderState): void {
    const { centerX, centerY, radiusX, ellipseRatioY, neutralZoneRadius } = GAME_CONFIG.arena;
    const radiusY = radiusX * ellipseRatioY;
    const t = state.timeSec;

    // Identifica il settore bersaglio sotto il mirino (solo se settore avversario)
    let aimedEnemyId: string | null = null;
    if (!state.isDemo && state.aimZone === 'ENEMY_SECTOR') {
      const zone = classifyArenaPoint(state.aimPos, state.sectors);
      if (zone.zone === 'PLAYER') aimedEnemyId = zone.playerId;
    }

    // Identifica gli spicchi verso cui è diretta una palla in volo (nel rispetto della Nebbia)
    const isFog =
      state.activeDisturbance?.type === 'fog' && state.nowMs <= state.activeDisturbance.endMs;
    const incomingSectorIds = new Set<string>();
    if (!isFog) {
      for (const ball of state.balls) {
        const ev = evaluateBallPosition(ball, state.nowMs, false);
        if (!ev.indicatorVisible) continue;
        const landing = getEffectiveLanding(ball);
        const zone = classifyArenaPoint(landing, state.sectors);
        if (zone.zone === 'PLAYER') {
          incomingSectorIds.add(zone.playerId);
        }
      }
    }

    // Spessore 2.5D della piattaforma in ossidiana scura
    ctx.fillStyle = '#0D0614';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 30, radiusX + 12, radiusY + 10, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#20132D';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY + 16, radiusX + 8, radiusY + 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Anello energetico arancione/lava immediatamente attorno al pavimento
    ctx.fillStyle = state.duelSuddenDeath ? '#FFD23F' : '#FF5A1F';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX + 6, radiusY + 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, Math.PI * 2);
    ctx.clip();

    // Base pavimento in pietra scura pixelata pre-baked (singolo drawImage ad alte prestazioni)
    if (this.stoneFloorCanvas) {
      ctx.drawImage(this.stoneFloorCanvas, 0, 0);
    } else {
      ctx.fillStyle = '#1A1024';
      ctx.fillRect(centerX - radiusX, centerY - radiusY, radiusX * 2, radiusY * 2);
    }

    // Spicchi giocatori: tinte distinte e coerenti fuse sopra la texture in pietra scura
    for (const sector of state.sectors) {
      const player = state.players.find((p) => p.id === sector.playerId);
      if (!player) continue;
      const preset = CHARACTER_PRESETS[player.presetId % CHARACTER_PRESETS.length];
      const isAimTarget = aimedEnemyId === player.id;
      const isIncomingBall = incomingSectorIds.has(player.id);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(centerX, centerY);
      const steps = 24;
      const start = sector.centerAngle - sector.halfSweep;
      const end = sector.centerAngle + sector.halfSweep;
      for (let i = 0; i <= steps; i++) {
        const a = start + ((end - start) * i) / steps;
        ctx.lineTo(centerX + Math.cos(a) * radiusX, centerY + Math.sin(a) * radiusY);
      }
      ctx.closePath();

      // Velatura coerente che lascia trasparire le fughe e la grana della pietra scura
      ctx.fillStyle = preset.primaryColor;
      ctx.globalAlpha = isIncomingBall
        ? 0.28
        : isAimTarget
        ? 0.30
        : player.id === state.humanId
        ? 0.24
        : 0.17;
      ctx.fill();

      // Leggero gradiente radiale interno per profondità 2.5D della pietra
      if (isIncomingBall) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 9);
        ctx.fillStyle = `rgba(255, 145, 42, ${0.09 + pulse * 0.08})`;
        ctx.globalAlpha = 1;
        ctx.fill();
      }

      // Contorno interno dello spicchio
      ctx.globalAlpha = isAimTarget ? 0.8 : isIncomingBall ? 0.78 : 0.42;
      ctx.strokeStyle = isAimTarget
        ? '#39FF88'
        : isIncomingBall
        ? '#FF9B26'
        : preset.primaryColor;
      ctx.lineWidth = isAimTarget || isIncomingBall ? 4 : 2.5;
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
      ctx.globalAlpha = state.settings.colorblindMode ? 0.82 : 0.32;
      ctx.fillText(preset.symbol, Math.round(symPos.x), Math.round(symPos.y));
      ctx.restore();
    }

    // Cerchio guida interno inciso nella pietra
    ctx.strokeStyle = 'rgba(245, 238, 220, 0.13)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX * 0.68, radiusY * 0.68, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Linee divisorie tra spicchi
    ctx.strokeStyle = '#E8DCC4';
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.52;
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

    // Zona Neutra centrale (pietra violacea incisa con anello lavico)
    const nzRx = radiusX * neutralZoneRadius;
    const nzRy = radiusY * neutralZoneRadius;
    ctx.fillStyle = state.aimZone === 'NEUTRAL' && !state.isDemo ? '#49252E' : '#26113A';
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, nzRx, nzRy, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = state.aimZone === 'NEUTRAL' && !state.isDemo ? '#FFD23F' : '#6B2CFF';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.strokeStyle = '#FF5A1F';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, nzRx * 0.65, nzRy * 0.65, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();

    // Bordo esterno ossidiana + sottile riflesso caldo
    ctx.strokeStyle = '#2B1B3B';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX + 1, radiusY + 1, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 168, 68, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Illumina leggermente il bordo esterno dello spicchio verso cui si dirige la palla
    if (incomingSectorIds.size > 0) {
      const pulse = state.settings.reduceEffects ? 0.75 : 0.65 + 0.35 * Math.sin(t * 10);
      for (const sector of state.sectors) {
        if (!incomingSectorIds.has(sector.playerId)) continue;
        const start = sector.centerAngle - sector.halfSweep;
        const end = sector.centerAngle + sector.halfSweep;

        ctx.save();
        // Alone morbido sull'arco esterno dello spicchio
        ctx.strokeStyle = `rgba(255, 145, 36, ${0.42 * pulse})`;
        ctx.lineWidth = 12;
        ctx.beginPath();
        ctx.ellipse(centerX, centerY, radiusX + 1, radiusY + 1, 0, start, end);
        ctx.stroke();

        // Filo luminoso nitido oro/arancio
        ctx.strokeStyle = `rgba(255, 220, 102, ${0.75 + 0.25 * pulse})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, start, end);
        ctx.stroke();
        ctx.restore();
      }
    }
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

    const catchMult = state.runVisuals?.catchRadiusMult ?? 1.0;

    for (const ball of state.balls) {
      const landing = getEffectiveLanding(ball);
      const zone = classifyArenaPoint(landing, state.sectors);
      const inHumanSector = Boolean(
        !state.isDemo && human && zone.zone === 'PLAYER' && zone.playerId === human.id
      );
      const evalPos = evaluateBallPosition(ball, state.nowMs, isFog, {
        ignoreCurveDelay: state.runVisuals?.ignoreCurveDelay,
        ignoreFog: state.runVisuals?.ignoreFog,
        denseFogLastMs: state.runVisuals?.denseFogLastMs,
      });
      const lp = arenaToLogical(landing);

      if (ball.bounceWaypoint && (!isFog || state.runVisuals?.ignoreFog)) {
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
      // Raggio di presa reale (0,09 raggi arena * eventuale modificatore Run)
      const catchRx = GAME_CONFIG.movement.catchRadius * catchMult * radiusX;
      const targetR = 24;
      const inPerfectWindow =
        evalPos.remainingMs <= GAME_CONFIG.timing.perfectMs * (ball.isFireball ? 0.7 : 1);
      const inGoodWindow =
        evalPos.remainingMs <= GAME_CONFIG.timing.goodMs * (ball.isFireball ? 0.7 : 1);
      // Anello bersaglio che si restringe proporzionalmente all'altezza della palla (e al tempo residuo)
      const heightNorm = Math.max(
        0,
        Math.min(1, evalPos.heightPx / Math.max(1, GAME_CONFIG.ball.arcPeakHeightBase))
      );
      const shrinkR = targetR + (1 - evalPos.indicatorProgress) * 52;
      const heightRingR = Math.max(8, targetR * 0.45 + heightNorm * 28);

      const inRange =
        inHumanSector && human ? isWithinCatchRadius(human.pos, landing, catchMult) : false;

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

      // Base del punto di caduta
      ctx.fillStyle = inPerfectWindow
        ? 'rgba(57, 255, 136, 0.44)'
        : inGoodWindow
        ? 'rgba(255, 155, 38, 0.24)'
        : 'rgba(255, 90, 31, 0.14)';
      ctx.beginPath();
      ctx.ellipse(lp.x, lp.y, targetR, targetR * ratioY, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = inPerfectWindow ? '#FFFFFF' : '#39FF88';
      ctx.lineWidth = inPerfectWindow ? 4 : 2.5;
      ctx.beginPath();
      ctx.ellipse(lp.x, lp.y, targetR, targetR * ratioY, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Anello esterno di timing
      ctx.strokeStyle = ball.isFireball
        ? '#FF5A1F'
        : inPerfectWindow
        ? '#39FF88'
        : GAME_CONFIG.palette.ballCyan;
      ctx.lineWidth = 2.5 + evalPos.indicatorProgress * 1.5;
      ctx.globalAlpha = 0.5 + evalPos.indicatorProgress * 0.45;
      ctx.beginPath();
      ctx.ellipse(lp.x, lp.y, shrinkR, shrinkR * ratioY, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Piccolo anello/target interno sul punto di caduta che si restringe proporzionalmente all'altezza della palla
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = inPerfectWindow ? '#FFFFFF' : '#FFD23F';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(lp.x, lp.y, heightRingR, heightRingR * ratioY, 0, 0, Math.PI * 2);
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

    const errMult = state.runVisuals?.aimErrorRadiusMult ?? 1.0;
    const perfectErr = computeAimErrorRadius('PERFECT', state.keyboardCurve, state.speedRatio, errMult);
    const normalErr = computeAimErrorRadius('NORMAL', state.keyboardCurve, state.speedRatio, errMult);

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
    ctx.imageSmoothingEnabled = false;

    // Pre-calcola posizioni attuali delle palle per orientare automaticamente i personaggi verso la palla
    const ballGroundPositions: Vec2[] = state.balls.map((ball) => {
      const ev = evaluateBallPosition(ball, state.nowMs, false);
      return ev.ground;
    });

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

    const activeKickingIds = new Set<string>();

    for (const { player, pos, screen } of actors) {
      const preset = CHARACTER_PRESETS[player.presetId % CHARACTER_PRESETS.length];
      const depthNorm = Math.max(0, Math.min(1, (screen.y - 160) / 480));
      const baseScale = 2.25 + depthNorm * 0.72;

      if (!player.isAlive) {
        const bobY = Math.sin(state.timeSec * 5 + player.presetId) * 7;
        const wingFrame = Math.floor(state.timeSec * 8 + player.presetId) % 2;
        const sprite = bank.getDevil(player.presetId, wingFrame);
        const w = Math.round(sprite.width * 2.5);
        const h = Math.round(sprite.height * 2.5);
        const flipX = Math.cos(player.angle) > 0;

        ctx.save();
        ctx.imageSmoothingEnabled = false;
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

      // Trova la palla più vicina per orientare il personaggio tra le 5 angolazioni dello sprite sheet
      let nearestBallPos: Vec2 | null = null;
      let bestDist = Infinity;
      for (const bp of ballGroundPositions) {
        const d = Math.hypot(bp.x - pos.x, bp.y - pos.y);
        if (d < bestDist) {
          bestDist = d;
          nearestBallPos = bp;
        }
      }

      const moveSpeed = Math.hypot(player.vel.x, player.vel.y);
      const isMoving = player.animState === 'run' || moveSpeed > 0.08;
      const isKicking = player.animState === 'kick' || player.animState === 'perfect_kick';

      // Vettore verso la palla (o direzione movimento se nessuna palla attiva) per le 5 pose + flip
      let lookDx = 0;
      let lookDy = 0;
      if (nearestBallPos) {
        lookDx = nearestBallPos.x - pos.x;
        lookDy = nearestBallPos.y - pos.y;
      } else if (moveSpeed > 0.08) {
        lookDx = player.vel.x;
        lookDy = player.vel.y;
      }

      const { angleIndex, flipX: sheetFlipX } = selectSpriteAngleFromVector(
        lookDx,
        lookDy,
        player.angle
      );
      const assets = getGameAssets();
      const sheetFrame = assets.getCharacterFrame(player.presetId, angleIndex);

      // Particelle di polvere/cenere pixelate sotto i piedi durante il movimento
      if (isMoving && !state.settings.reduceEffects) {
        const prevDust = this.lastDustSpawnMs.get(player.id) ?? 0;
        if (state.nowMs - prevDust >= 115) {
          this.lastDustSpawnMs.set(player.id, state.nowMs);
          this.spawnFootDust(pos);
        }
      }

      // Scintille pixelate d'impatto al momento del calcio
      if (isKicking) {
        activeKickingIds.add(player.id);
        if (!this.prevKickingIds.has(player.id) && !state.settings.reduceEffects) {
          const lookMag = Math.hypot(lookDx, lookDy);
          const kickDirX = lookMag > 0.02 ? lookDx / lookMag : sheetFlipX ? -1 : 1;
          const kickDirY = lookMag > 0.02 ? lookDy / lookMag : 0;
          const footArenaPos = {
            x: pos.x + kickDirX * 0.06,
            y: pos.y + kickDirY * 0.04,
          };
          const useGreen = player.animState === 'perfect_kick' || player.presetId === 2;
          this.spawnBurst(footArenaPos, 18, useGreen ? '#39FF88' : '#FF5A1F', 12, 190, 210);
          this.spawnBurst(footArenaPos, 18, useGreen ? '#D8FF6B' : '#FFD23F', 6, 135, 160);
        }
      }

      // Dimensioni e stato finale del personaggio (usato anche per scudo e targhetta)
      let drawnW = 64;
      let drawnH = 80;

      ctx.save();
      ctx.imageSmoothingEnabled = false;

      // Ombra ellittica scura semi-trasparente a 2 livelli sempre ancorata a terra
      const shadowRx = 26 * (baseScale / 2.65);
      const shadowRy = 11.5 * (baseScale / 2.65);
      ctx.fillStyle = 'rgba(8, 3, 15, 0.34)';
      ctx.beginPath();
      ctx.ellipse(screen.x, screen.y + 4, shadowRx * 1.18, shadowRy * 1.18, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(8, 3, 15, 0.64)';
      ctx.beginPath();
      ctx.ellipse(screen.x, screen.y + 4, shadowRx, shadowRy, 0, 0, Math.PI * 2);
      ctx.fill();

      if (player.id === state.humanId && !state.isDemo) {
        ctx.strokeStyle = '#2EF2FF';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(screen.x, screen.y + 4, shadowRx * 1.32, shadowRy * 1.38, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (player.isBoss) {
        // Aura scarlatta e corona dorata per il Boss Finale "Il Diavolo"
        const bossPulse = 0.7 + 0.3 * Math.sin(state.timeSec * 6);
        ctx.strokeStyle = `rgba(255, 59, 92, ${0.7 + 0.25 * bossPulse})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.ellipse(screen.x, screen.y + 4, shadowRx * 1.55, shadowRy * 1.55, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 210, 63, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(screen.x, screen.y + 4, shadowRx * 1.28, shadowRy * 1.28, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (sheetFrame) {
        // Sprite 16-bit dal foglio personaggi (5 angolazioni + micro-animazioni procedurali fluide)
        const reduce = state.settings.reduceEffects;
        const heightBoost = player.presetId === 3 ? 1.07 : 1.0;
        const targetH = (76 + depthNorm * 22) * heightBoost;
        const aspect = sheetFrame.width / Math.max(1, sheetFrame.height);

        // 1. Idle: respiro verticale (1-2px) + leggero squash & stretch Y (~3%)
        const breathWave = Math.sin(state.timeSec * 4.6 + player.presetId * 1.35);
        const idleBobPx = !isMoving && !isKicking && !reduce ? breathWave * 1.6 : 0;
        const breathScaleY = !isMoving && !isKicking && !reduce ? 1 + breathWave * 0.03 : 1;
        const breathScaleX = !isMoving && !isKicking && !reduce ? 1 - breathWave * 0.015 : 1;

        // 2. Movimento: saltello ritmico (2-3px) + leggera inclinazione del busto
        const runHopPx =
          isMoving && !isKicking && !reduce
            ? -Math.abs(Math.sin(player.walkPhase * Math.PI)) * 3.0
            : 0;
        const leanRad =
          isMoving && !reduce
            ? Math.max(-0.11, Math.min(0.11, player.vel.x * 0.14))
            : 0;

        // 3. Calcio: scatto rapido in avanti verso la palla + pop di scala 1.15x (~100ms)
        let kickSnapX = 0;
        let kickSnapY = 0;
        let kickPop = 1;
        if (isKicking && !reduce) {
          const kickRatio = Math.max(0, Math.min(1, player.animTimer / 0.24));
          const lookMag = Math.hypot(lookDx, lookDy);
          const nx = lookMag > 0.02 ? lookDx / lookMag : sheetFlipX ? -1 : 1;
          const ny = lookMag > 0.02 ? lookDy / lookMag : 0;
          kickSnapX = nx * 8.5 * kickRatio;
          kickSnapY = ny * 5.0 * kickRatio;
          // Pop 1.15x per ~100ms dall'impatto, poi rientro morbido
          kickPop = player.animTimer > 0.14 ? 1.15 : 1 + (player.animTimer / 0.14) * 0.15;
        }

        const totalScaleX = player.squashX * breathScaleX * kickPop;
        const totalScaleY = player.squashY * breathScaleY * kickPop;
        drawnH = Math.round(targetH * totalScaleY);
        drawnW = Math.round(targetH * aspect * totalScaleX);

        ctx.translate(
          Math.round(screen.x + kickSnapX),
          Math.round(screen.y + 7 + idleBobPx + runHopPx + kickSnapY)
        );
        if (leanRad !== 0) {
          ctx.rotate(leanRad);
        }
        if (sheetFlipX) {
          ctx.scale(-1, 1);
        }

        ctx.drawImage(sheetFrame.canvas, -Math.round(drawnW / 2), -drawnH, drawnW, drawnH);

        // Energia pixelata sul piede al calcio
        if (isKicking && player.animTimer > 0.08 && !reduce) {
          const useGreen = player.animState === 'perfect_kick' || player.presetId === 2;
          const energySprite = bank.getKickEnergy(useGreen ? 'green' : 'orange');
          if (energySprite) {
            const ew = Math.round(energySprite.width * baseScale * 0.95);
            const eh = Math.round(energySprite.height * baseScale * 0.95);
            ctx.drawImage(
              energySprite,
              Math.round(drawnW * 0.22),
              -Math.round(drawnH * 0.56),
              ew,
              eh
            );
          }
        }

        // Danno / Perdita vita: hit-flash bianco/rosso alternato lungo la silhouette esatta
        if (player.hitFlashTimer > 0 && !reduce) {
          const flashCanvas =
            Math.floor(state.timeSec * 26) % 2 === 0
              ? sheetFrame.flashWhite
              : sheetFrame.flashRed;
          ctx.drawImage(flashCanvas, -Math.round(drawnW / 2), -drawnH, drawnW, drawnH);
        }
      } else {
        // Fallback procedurale Metal Slug (personaggi extra ZARA/VEX o primi frame di caricamento)
        const { flipX, leanRad } = computeFacingAndLean(
          pos,
          player.vel,
          nearestBallPos,
          player.angle
        );
        const pose = selectCharacterPose(
          player.animState,
          player.animTimer,
          player.walkPhase,
          state.timeSec,
          player.presetId
        );
        const spriteSet = bank.getCharacterSet(player.presetId, pose);
        const sprite = spriteSet.normal;
        drawnW = Math.round(sprite.width * baseScale * player.squashX);
        drawnH = Math.round(sprite.height * baseScale * player.squashY);

        const idleBobPx =
          player.animState === 'idle' && !state.settings.reduceEffects
            ? Math.round(Math.sin(state.timeSec * 4.6 + player.presetId * 1.35) * 1.4)
            : 0;

        ctx.translate(Math.round(screen.x), Math.round(screen.y + 8 + idleBobPx));
        if (!state.settings.reduceEffects && leanRad !== 0) {
          ctx.rotate(leanRad);
        }
        if (flipX) ctx.scale(-1, 1);

        ctx.drawImage(sprite, -Math.round(drawnW / 2), -drawnH, drawnW, drawnH);

        if (isKicking && pose === 'kick1' && !state.settings.reduceEffects) {
          const useGreen = player.animState === 'perfect_kick' || player.presetId === 2;
          const energySprite = bank.getKickEnergy(useGreen ? 'green' : 'orange');
          if (energySprite) {
            const ew = Math.round(energySprite.width * baseScale * 0.92);
            const eh = Math.round(energySprite.height * baseScale * 0.92);
            ctx.drawImage(
              energySprite,
              Math.round(drawnW * 0.16),
              -Math.round(drawnH * 0.62),
              ew,
              eh
            );
          }
        }

        if (player.hitFlashTimer > 0 && !state.settings.reduceEffects) {
          const flashTone = Math.floor(state.timeSec * 26) % 2 === 0 ? 'white' : 'red';
          const flashSprite = bank.getCharacterFlash(player.presetId, pose, flashTone);
          ctx.drawImage(flashSprite, -Math.round(drawnW / 2), -drawnH, drawnW, drawnH);
        }
      }
      ctx.restore();

      const w = drawnW;
      const h = drawnH;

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

      const sinA = Math.sin(player.angle);
      const putLabelBelow = sinA > 0.55 || (state.isDemo && sinA < -0.6);
      const rawLabelY = putLabelBelow ? screen.y + 24 : screen.y - h - 10;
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
        this.drawEmoteBubble(ctx, screen.x, Math.max(36, screen.y - h - 34), player.emoteText);
      }
    }

    this.prevKickingIds = activeKickingIds;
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

    const heartW = 10;
    const heartGap = 4;
    const heartsTotalW = player.maxLives * heartW + (player.maxLives - 1) * heartGap;
    const textW = Math.max(72, heartsTotalW + 16, ctx.measureText(label).width + 16);
    const boxH = 30;
    const boxX = Math.round(x - textW / 2);
    const boxY = Math.round(y - 14);

    ctx.fillStyle = 'rgba(18, 6, 28, 0.9)';
    ctx.fillRect(boxX, boxY, textW, boxH);
    ctx.strokeStyle = isLocalPlayer ? '#2EF2FF' : color;
    ctx.lineWidth = 2;
    ctx.strokeRect(boxX, boxY, textW, boxH);

    ctx.fillStyle = '#F5EEDC';
    ctx.fillText(label, Math.round(x), boxY + 9);

    const startX = Math.round(x - heartsTotalW / 2);
    const heartY = boxY + 17;

    for (let i = 0; i < player.maxLives; i++) {
      const hx = startX + i * (heartW + heartGap);
      this.drawPixelHeart(ctx, hx, heartY, i < player.lives);
    }
    ctx.restore();

    return {
      playerId: player.id,
      x: boxX,
      y: boxY,
      w: textW,
      h: boxH,
    };
  }

  /**
   * Disegna un cuoricino pixel-art 8-bit leggibile (10x9 px) per le vite sotto il nome.
   */
  private drawPixelHeart(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    filled: boolean
  ): void {
    const p = 1.5; // scala pixel nitida
    const px = Math.round(x);
    const py = Math.round(y);

    // Contorno scuro
    ctx.fillStyle = filled ? '#12051C' : '#3C2252';
    ctx.fillRect(px + 1, py, 3, 2);
    ctx.fillRect(px + 6, py, 3, 2);
    ctx.fillRect(px, py + 1, 10, 4);
    ctx.fillRect(px + 1, py + 5, 8, 2);
    ctx.fillRect(px + 2, py + 7, 6, 1);
    ctx.fillRect(px + 4, py + 8, 2, 1);

    // Interno cuore (rosso/arancio magma se pieno, vuoto scuro se perso)
    ctx.fillStyle = filled ? '#FF3B5C' : '#1E0D2B';
    ctx.fillRect(px + 2, py + 1, 2, 2);
    ctx.fillRect(px + 6, py + 1, 2, 2);
    ctx.fillRect(px + 1, py + 2, 8, 3);
    ctx.fillRect(px + 2, py + 5, 6, 1);
    ctx.fillRect(px + 3, py + 6, 4, 1);
    ctx.fillRect(px + 4, py + 7, 2, 1);

    if (filled) {
      // Accento caldo arancione + riflesso oro pixelato
      ctx.fillStyle = '#FF7A1F';
      ctx.fillRect(px + 2, py + 4, 5, 2);
      ctx.fillStyle = '#FFD23F';
      ctx.fillRect(px + 2, py + 2, Math.round(p), Math.round(p));
    }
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
      const heightNorm = Math.max(
        0,
        Math.min(1, ev.heightPx / Math.max(1, GAME_CONFIG.ball.arcPeakHeightBase))
      );

      // 1. Ombra a terra migliorata con alone morbido + nucleo nitido + anellino di proiezione verticale
      const shadowScale = Math.max(0.42, 1 - heightNorm * 0.56);
      ctx.save();
      ctx.fillStyle = 'rgba(6, 2, 12, 0.32)';
      ctx.beginPath();
      ctx.ellipse(
        groundP.x,
        groundP.y + 1,
        24 * shadowScale,
        13 * shadowScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      ctx.fillStyle = 'rgba(6, 2, 12, 0.66)';
      ctx.beginPath();
      ctx.ellipse(
        groundP.x,
        groundP.y,
        16 * shadowScale,
        8.5 * shadowScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      // 2. Scia (trail) infuocata pixel-art che cresce con la velocità del tiro (e con Fireball)
      if (!state.settings.reduceEffects) {
        const speedIntensity = ball.isFireball ? 1.0 : Math.min(1, state.speedRatio);
        const trailSteps = Math.round(5 + speedIntensity * 7);
        const stepMs = 15 + speedIntensity * 10;

        for (let s = trailSteps; s >= 1; s--) {
          const sampleTime = state.nowMs - s * stepMs;
          if (sampleTime < ball.startMs) continue;
          const prevEv = evaluateBallPosition(ball, sampleTime, isFog);
          const prevGround = arenaToLogical(prevEv.ground);
          const prevAir = { x: prevGround.x, y: prevGround.y - prevEv.heightPx };
          const ratio = 1 - s / (trailSteps + 1); // 1 vicino alla palla, 0 in coda
          const blockSize = Math.max(
            4,
            Math.round((8 + speedIntensity * 12) * ratio)
          );

          // Colore sfumato da giallo acceso -> arancio lava -> rosso brace
          ctx.globalAlpha = ratio * (0.38 + speedIntensity * 0.45);
          ctx.fillStyle =
            ratio > 0.72
              ? '#FFF3B0'
              : ratio > 0.45
              ? '#FFD23F'
              : ratio > 0.22
              ? '#FF5A1F'
              : '#C92A1E';
          ctx.fillRect(
            Math.round(prevAir.x - blockSize / 2),
            Math.round(prevAir.y - blockSize / 2),
            blockSize,
            blockSize
          );
        }
        ctx.globalAlpha = 1;
      }

      // 3. Bagliore caldo attorno alla palla (sprite radiale pre-baked, scala con velocità / Fireball / Chaos)
      const auraIntensity = ball.isFireball ? 1 : ball.isGlowingChaos ? 0.85 : state.speedRatio * 0.75;
      const auraSprite = ball.isGlowingChaos && !ball.isFireball ? this.goldGlowSprite : this.warmGlowSprite;
      if (auraIntensity > 0.12 && auraSprite) {
        const auraR = 24 + auraIntensity * 12 + Math.sin(state.timeSec * 18) * 2.5;
        ctx.globalAlpha = Math.min(0.85, 0.35 + auraIntensity * 0.48);
        ctx.drawImage(
          auraSprite,
          Math.round(airP.x - auraR),
          Math.round(airP.y - auraR),
          Math.round(auraR * 2),
          Math.round(auraR * 2)
        );
        ctx.globalAlpha = 1;
      }

      // 4. Palla leggermente più grande e nitida per massima leggibilità
      const variant = ball.isFireball ? 'fireball' : ball.isGlowingChaos ? 'chaos' : 'normal';
      const spinFrame = Math.floor(state.timeSec * (10 + state.speedRatio * 10));
      const ballSprite = bank.getBall(variant, spinFrame);
      const drawSize = Math.round(40 + (ev.heightPx / 220) * 12);

      // Sottile anello di contrasto scuro dietro lo sprite per staccarla da ogni spicchio
      ctx.fillStyle = 'rgba(12, 4, 20, 0.45)';
      ctx.beginPath();
      ctx.arc(airP.x, airP.y, drawSize * 0.48 + 2, 0, Math.PI * 2);
      ctx.fill();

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
