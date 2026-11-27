import { CHARACTER_PRESETS, type CharacterPreset } from '../config/gameConfig';
import {
  ALL_METAL_SLUG_POSES,
  bakeMetalSlugCharacter,
  buildKickEnergySprite,
  type BakedCharacterSet,
  type FlashTone,
  type MetalSlugPose,
} from './characterSprites';
import { getGameAssets } from './assetLoader';

export type SpriteDirection = 'front' | 'back' | 'side';
export type SpritePose = 'idle0' | 'idle1' | 'run0' | 'run1' | 'kick' | 'hurt' | 'win';
export type { FlashTone, MetalSlugPose };

interface PaletteMap {
  outline: string;
  primaryLight: string;
  primary: string;
  primaryDark: string;
  white: string;
  horn: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function shadeHex(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex);
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const nr = factor > 1 ? r + (255 - r) * (factor - 1) : r * factor;
  const ng = factor > 1 ? g + (255 - g) * (factor - 1) : g * factor;
  const nb = factor > 1 ? b + (255 - b) * (factor - 1) : b * factor;
  return (
    '#' +
    [clampByte(nr), clampByte(ng), clampByte(nb)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

function buildPalette(preset: CharacterPreset): PaletteMap {
  return {
    outline: '#170E12',
    primaryLight: shadeHex(preset.primaryColor, 1.34),
    primary: preset.primaryColor,
    primaryDark: shadeHex(preset.primaryColor, 0.62),
    white: '#F5EEDC',
    horn: '#FFD23F',
  };
}

class PixelGrid {
  public w: number;
  public h: number;
  private cells: (string | null)[];

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.cells = new Array(w * h).fill(null);
  }

  public set(x: number, y: number, color: string | null): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.w || iy < 0 || iy >= this.h) return;
    this.cells[iy * this.w + ix] = color;
  }

  public get(x: number, y: number): string | null {
    if (x < 0 || x >= this.w || y < 0 || y >= this.h) return null;
    return this.cells[y * this.w + x];
  }

  public rect(x: number, y: number, w: number, h: number, color: string): void {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.set(x + dx, y + dy, color);
      }
    }
  }

  public applyOutline(outlineColor: string): void {
    const toOutline: [number, number][] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y) !== null) continue;
        if (
          this.get(x - 1, y) !== null ||
          this.get(x + 1, y) !== null ||
          this.get(x, y - 1) !== null ||
          this.get(x, y + 1) !== null
        ) {
          toOutline.push([x, y]);
        }
      }
    }
    for (const [x, y] of toOutline) {
      this.set(x, y, outlineColor);
    }
  }

  public toCanvas(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = this.w;
    canvas.height = this.h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const col = this.cells[y * this.w + x];
        if (col) {
          ctx.fillStyle = col;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    return canvas;
  }
}

/**
 * Costruisce lo sprite pixel-art 8-bit del Diavoletto (giocatore eliminato) nel colore del personaggio.
 */
function buildDevilImpSprite(preset: CharacterPreset, wingUp: boolean): HTMLCanvasElement {
  const g = new PixelGrid(26, 24);
  const pal = buildPalette(preset);
  const bodyColor = pal.primary;
  const bodyLight = pal.primaryLight;
  const bodyDark = pal.primaryDark;

  const wy = wingUp ? 6 : 10;
  g.rect(2, wy, 5, 4, '#5E1B7A');
  g.rect(3, wy, 3, 2, '#9D4EDD');
  g.rect(19, wy, 5, 4, '#5E1B7A');
  g.rect(20, wy, 3, 2, '#9D4EDD');

  g.rect(8, 3, 2, 3, pal.horn);
  g.set(7, 2, pal.white);
  g.rect(16, 3, 2, 3, pal.horn);
  g.set(18, 2, pal.white);

  g.rect(8, 6, 10, 7, bodyColor);
  g.rect(9, 6, 7, 2, bodyLight);
  g.rect(8, 11, 10, 2, bodyDark);

  g.rect(10, 8, 2, 2, '#FFD23F');
  g.rect(14, 8, 2, 2, '#FFD23F');
  g.rect(11, 11, 4, 1, pal.white);

  g.rect(10, 13, 6, 5, bodyColor);
  g.rect(11, 13, 3, 2, bodyLight);
  g.rect(10, 16, 6, 2, bodyDark);

  g.rect(16, 16, 3, 1, bodyDark);
  g.rect(19, 14, 2, 2, '#FF5A1F');

  g.applyOutline(pal.outline);
  return g.toCanvas();
}

/**
 * Costruisce gli sprite 16x16 della palla Devil's Ball (normale, chaos luminosa, palla infuocata).
 */
function buildBallSprite(variant: 'normal' | 'chaos' | 'fireball', frame: number): HTMLCanvasElement {
  const g = new PixelGrid(16, 16);
  const cx = 7.5;
  const cy = 7.5;
  const r = 6.2;

  const base =
    variant === 'fireball' ? '#FF5A1F' : variant === 'chaos' ? '#FFD23F' : '#F5EEDC';
  const light =
    variant === 'fireball' ? '#FFF07C' : variant === 'chaos' ? '#FFF8C4' : '#FFFFFF';
  const shade =
    variant === 'fireball' ? '#C2185B' : variant === 'chaos' ? '#FF7A00' : '#B8A89A';
  const patch =
    variant === 'fireball' ? '#5A082A' : variant === 'chaos' ? '#6B2CFF' : '#2A1238';

  for (let y = 1; y < 15; y++) {
    for (let x = 1; x < 15; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      if (d <= r) {
        let col = base;
        if (dx < -1.2 && dy < -1.2) col = light;
        else if (dx > 2.0 || dy > 2.0) col = shade;

        const shift = (frame % 4) * 2;
        const px = (x + shift) % 6;
        const py = (y + Math.floor(frame / 2) * 2) % 6;
        if ((px === 2 || px === 3) && (py === 2 || py === 3) && d < r - 0.8) {
          col = patch;
        }
        g.set(x, y, col);
      }
    }
  }

  g.applyOutline('#14061F');
  return g.toCanvas();
}

function mapLegacyPose(pose: SpritePose): MetalSlugPose {
  if (pose === 'kick') return 'kick1';
  return pose;
}

export class PixelSpriteBank {
  private metalSlugCache = new Map<string, BakedCharacterSet>();
  private devilCache = new Map<string, HTMLCanvasElement>();
  private ballCache = new Map<string, HTMLCanvasElement>();
  private kickEnergyGreen: HTMLCanvasElement | null = null;
  private kickEnergyOrange: HTMLCanvasElement | null = null;

  constructor() {
    this.prebakeAll();
  }

  private prebakeAll(): void {
    for (const preset of CHARACTER_PRESETS) {
      for (const pose of ALL_METAL_SLUG_POSES) {
        this.metalSlugCache.set(`${preset.id}_${pose}`, bakeMetalSlugCharacter(preset, pose));
      }
      this.devilCache.set(`${preset.id}_0`, buildDevilImpSprite(preset, false));
      this.devilCache.set(`${preset.id}_1`, buildDevilImpSprite(preset, true));
    }

    const variants: ('normal' | 'chaos' | 'fireball')[] = ['normal', 'chaos', 'fireball'];
    for (const v of variants) {
      for (let f = 0; f < 4; f++) {
        this.ballCache.set(`${v}_${f}`, buildBallSprite(v, f));
      }
    }

    this.kickEnergyGreen = buildKickEnergySprite('green');
    this.kickEnergyOrange = buildKickEnergySprite('orange');
  }

  private getSafeId(presetId: number): number {
    return (
      ((presetId % CHARACTER_PRESETS.length) + CHARACTER_PRESETS.length) %
      CHARACTER_PRESETS.length
    );
  }

  public getCharacterSet(presetId: number, pose: MetalSlugPose): BakedCharacterSet {
    const safeId = this.getSafeId(presetId);
    return (
      this.metalSlugCache.get(`${safeId}_${pose}`) ??
      this.metalSlugCache.get('0_idle0')!
    );
  }

  public getCharacter(
    presetId: number,
    _dir: SpriteDirection,
    pose: SpritePose | MetalSlugPose
  ): HTMLCanvasElement {
    const mapped = pose === 'kick' ? mapLegacyPose(pose) : (pose as MetalSlugPose);
    return this.getCharacterSet(presetId, mapped).normal;
  }

  public getCharacterFlash(
    presetId: number,
    pose: MetalSlugPose,
    tone: FlashTone
  ): HTMLCanvasElement {
    const set = this.getCharacterSet(presetId, pose);
    return tone === 'red' ? set.flashRed : set.flashWhite;
  }

  public getKickEnergy(colorTheme: 'green' | 'orange'): HTMLCanvasElement | null {
    return colorTheme === 'green' ? this.kickEnergyGreen : this.kickEnergyOrange;
  }

  public getDevil(presetId: number, frame: number): HTMLCanvasElement {
    const safeId = this.getSafeId(presetId);
    return this.devilCache.get(`${safeId}_${frame % 2}`) ?? this.devilCache.get('0_0')!;
  }

  public getBall(variant: 'normal' | 'chaos' | 'fireball', frame: number): HTMLCanvasElement {
    return this.ballCache.get(`${variant}_${((frame % 4) + 4) % 4}`)!;
  }

  /**
   * Restituisce un dataURL PNG nitido per mostrare i personaggi nei menu Lobby / Podio.
   */
  public getPortraitDataUrl(presetId: number, pose: SpritePose = 'idle0'): string {
    const sheetPortrait = getGameAssets().getPortraitUrl(presetId);
    if (sheetPortrait) {
      return sheetPortrait;
    }
    return this.getCharacter(presetId, 'side', pose).toDataURL();
  }
}

let singletonBank: PixelSpriteBank | null = null;

export function getSpriteBank(): PixelSpriteBank {
  if (!singletonBank) {
    singletonBank = new PixelSpriteBank();
  }
  return singletonBank;
}
