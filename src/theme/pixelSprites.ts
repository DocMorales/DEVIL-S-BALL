import { CHARACTER_PRESETS, type CharacterPreset } from '../config/gameConfig';

export type SpriteDirection = 'front' | 'back' | 'side';
export type SpritePose = 'idle0' | 'idle1' | 'run0' | 'run1' | 'kick' | 'hurt' | 'win';

interface PaletteMap {
  outline: string;
  skinLight: string;
  skin: string;
  skinDark: string;
  primaryLight: string;
  primary: string;
  primaryDark: string;
  secondaryLight: string;
  secondary: string;
  secondaryDark: string;
  hairLight: string;
  hair: string;
  hairDark: string;
  bootLight: string;
  boot: string;
  bootDark: string;
  white: string;
  darkGlass: string;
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
    skinLight: shadeHex(preset.skinTone, 1.32),
    skin: preset.skinTone,
    skinDark: shadeHex(preset.skinTone, 0.64),
    primaryLight: shadeHex(preset.primaryColor, 1.34),
    primary: preset.primaryColor,
    primaryDark: shadeHex(preset.primaryColor, 0.62),
    secondaryLight: shadeHex(preset.secondaryColor, 1.28),
    secondary: preset.secondaryColor,
    secondaryDark: shadeHex(preset.secondaryColor, 0.62),
    hairLight: shadeHex(preset.hairColor, 1.35),
    hair: preset.hairColor,
    hairDark: shadeHex(preset.hairColor, 0.62),
    bootLight: '#6B543C',
    boot: '#493725',
    bootDark: '#2A1F14',
    white: '#F5EEDC',
    darkGlass: '#1C1420',
    horn: '#FFD23F',
  };
}

// Helper per disegnare pixel su griglia logica con outline automatico opzionale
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

  /**
   * Applica un contorno pixel-art 8-bit netto attorno a tutti i pixel pieni (4-vicini),
   * replicando il tratto marcato della sprite sheet di riferimento.
   */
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

function drawHeadgearSide(
  g: PixelGrid,
  preset: CharacterPreset,
  pal: PaletteMap,
  hx: number,
  hy: number
): void {
  switch (preset.headgear) {
    case 'bandana': {
      // Bandana rossa/primaria con code svolazzanti dietro la testa (stile foto allegata!)
      g.rect(hx - 1, hy - 1, 9, 3, pal.primary);
      g.rect(hx, hy - 1, 6, 1, pal.primaryLight);
      g.rect(hx - 1, hy + 1, 8, 1, pal.primaryDark);
      // Code della bandana dietro
      g.rect(hx - 4, hy, 3, 2, pal.primary);
      g.set(hx - 5, hy + 1, pal.primaryDark);
      g.set(hx - 4, hy + 2, pal.primaryDark);
      g.set(hx - 3, hy, pal.primaryLight);
      break;
    }
    case 'shades': {
      // Capelli folti spettinati + occhiali da sole scuri (stile fig. top-center)
      g.rect(hx - 1, hy - 2, 9, 3, pal.hair);
      g.rect(hx, hy - 2, 6, 1, pal.hairLight);
      g.rect(hx - 1, hy + 1, 3, 2, pal.hairDark);
      // Occhiali da sole
      g.rect(hx + 3, hy + 2, 5, 2, pal.darkGlass);
      g.set(hx + 4, hy + 2, pal.white);
      break;
    }
    case 'cap_pony': {
      // Berretto con visiera in avanti + coda di cavallo dietro (stile fig. top-right)
      g.rect(hx - 1, hy - 2, 8, 3, pal.primary);
      g.rect(hx, hy - 2, 5, 1, pal.primaryLight);
      g.rect(hx + 5, hy, 5, 1, pal.primaryDark); // Visiera
      g.rect(hx + 6, hy - 1, 3, 1, pal.primary);
      // Coda di cavallo dietro
      g.rect(hx - 4, hy + 1, 3, 3, pal.hair);
      g.set(hx - 3, hy + 1, pal.hairLight);
      g.set(hx - 4, hy + 3, pal.hairDark);
      break;
    }
    case 'silver_hair': {
      // Caschetto argento/grigio voluminoso (stile fig. mid-left)
      g.rect(hx - 1, hy - 2, 9, 4, pal.hair);
      g.rect(hx, hy - 2, 6, 2, pal.hairLight);
      g.rect(hx - 1, hy + 1, 4, 2, pal.hairDark);
      g.set(hx + 7, hy + 1, pal.hairDark);
      break;
    }
    case 'headband': {
      // Capelli a punta + fascia bianca da atleta (stile fig. mid-center)
      g.rect(hx - 1, hy - 2, 9, 2, pal.hair);
      g.rect(hx + 1, hy - 3, 4, 1, pal.hairLight);
      g.rect(hx + 5, hy - 2, 3, 1, pal.hairLight);
      // Fascia bianca
      g.rect(hx - 1, hy, 9, 2, pal.white);
      g.set(hx - 2, hy + 1, pal.white);
      break;
    }
    case 'twin_buns': {
      // Capelli rossi con chignon laterali (stile fig. mid-right)
      g.rect(hx - 1, hy - 2, 8, 4, pal.hair);
      g.rect(hx, hy - 2, 5, 1, pal.hairLight);
      g.rect(hx - 3, hy - 1, 3, 3, pal.hairDark);
      g.set(hx - 2, hy - 1, pal.hairLight);
      g.rect(hx + 5, hy - 1, 2, 2, pal.hairLight);
      break;
    }
    case 'purple_pony': {
      // Coda alta viola/blu + ciuffo dinamico (stile fig. bottom-left)
      g.rect(hx - 1, hy - 2, 8, 3, pal.hair);
      g.rect(hx + 1, hy - 2, 5, 1, pal.hairLight);
      g.rect(hx - 5, hy - 1, 4, 3, pal.hair);
      g.rect(hx - 6, hy + 1, 3, 2, pal.hairDark);
      g.set(hx - 4, hy - 1, pal.hairLight);
      break;
    }
    case 'trucker_cap': {
      // Berretto tattico + occhiali scuri (stile fig. bottom-right)
      g.rect(hx - 1, hy - 2, 8, 3, pal.hair);
      g.rect(hx, hy - 2, 5, 1, pal.hairLight);
      g.rect(hx + 5, hy, 5, 1, pal.hairDark);
      // Occhiali
      g.rect(hx + 3, hy + 2, 5, 2, pal.darkGlass);
      g.set(hx + 5, hy + 2, pal.white);
      break;
    }
  }
}

function drawHeadgearFrontBack(
  g: PixelGrid,
  preset: CharacterPreset,
  pal: PaletteMap,
  hx: number,
  hy: number,
  isBack: boolean
): void {
  switch (preset.headgear) {
    case 'bandana': {
      g.rect(hx - 1, hy - 1, 10, 3, pal.primary);
      g.rect(hx, hy - 1, 8, 1, pal.primaryLight);
      g.rect(hx - 1, hy + 1, 10, 1, pal.primaryDark);
      if (isBack) {
        // Nodo e code sulla nuca
        g.rect(hx + 3, hy + 1, 2, 3, pal.primaryLight);
        g.rect(hx + 2, hy + 3, 2, 2, pal.primaryDark);
        g.rect(hx + 5, hy + 3, 2, 2, pal.primary);
      } else {
        g.rect(hx - 2, hy + 1, 2, 2, pal.primaryDark);
      }
      break;
    }
    case 'shades': {
      g.rect(hx - 1, hy - 2, 10, 3, pal.hair);
      g.rect(hx + 1, hy - 2, 6, 1, pal.hairLight);
      if (isBack) {
        g.rect(hx - 1, hy + 1, 10, 4, pal.hair);
        g.rect(hx, hy + 3, 8, 2, pal.hairDark);
      } else {
        g.rect(hx, hy + 2, 8, 2, pal.darkGlass);
        g.set(hx + 1, hy + 2, pal.white);
        g.set(hx + 5, hy + 2, pal.white);
      }
      break;
    }
    case 'cap_pony': {
      g.rect(hx - 1, hy - 2, 10, 3, pal.primary);
      g.rect(hx + 1, hy - 2, 6, 1, pal.primaryLight);
      if (isBack) {
        g.rect(hx + 2, hy + 1, 4, 4, pal.hair);
        g.rect(hx + 3, hy + 1, 2, 2, pal.hairLight);
      } else {
        g.rect(hx - 1, hy, 10, 1, pal.primaryDark); // Visiera frontale
      }
      break;
    }
    case 'silver_hair': {
      g.rect(hx - 1, hy - 2, 10, 4, pal.hair);
      g.rect(hx + 1, hy - 2, 6, 2, pal.hairLight);
      if (isBack) {
        g.rect(hx - 1, hy + 1, 10, 4, pal.hair);
        g.rect(hx, hy + 4, 8, 1, pal.hairDark);
      }
      break;
    }
    case 'headband': {
      g.rect(hx - 1, hy - 2, 10, 2, pal.hair);
      g.rect(hx + 1, hy - 3, 6, 1, pal.hairLight);
      g.rect(hx - 1, hy, 10, 2, pal.white);
      if (isBack) {
        g.rect(hx - 1, hy + 2, 10, 3, pal.hairDark);
        g.rect(hx + 3, hy + 1, 2, 3, pal.white);
      }
      break;
    }
    case 'twin_buns': {
      g.rect(hx - 1, hy - 2, 10, 3, pal.hair);
      g.rect(hx - 3, hy - 1, 3, 3, pal.hair);
      g.rect(hx + 8, hy - 1, 3, 3, pal.hair);
      g.set(hx - 2, hy - 1, pal.hairLight);
      g.set(hx + 9, hy - 1, pal.hairLight);
      if (isBack) {
        g.rect(hx - 1, hy + 1, 10, 4, pal.hairDark);
      }
      break;
    }
    case 'purple_pony': {
      g.rect(hx - 1, hy - 2, 10, 3, pal.hair);
      g.rect(hx + 1, hy - 2, 6, 1, pal.hairLight);
      if (isBack) {
        g.rect(hx + 2, hy - 1, 4, 6, pal.hair);
        g.rect(hx + 3, hy, 2, 3, pal.hairLight);
      } else {
        g.rect(hx - 2, hy - 1, 2, 3, pal.hairDark);
      }
      break;
    }
    case 'trucker_cap': {
      g.rect(hx - 1, hy - 2, 10, 3, pal.hair);
      g.rect(hx + 1, hy - 2, 6, 1, pal.hairLight);
      if (isBack) {
        g.rect(hx, hy + 1, 8, 3, pal.hairDark);
      } else {
        g.rect(hx - 1, hy, 10, 1, pal.hairDark);
        g.rect(hx, hy + 2, 8, 2, pal.darkGlass);
        g.set(hx + 1, hy + 2, pal.white);
        g.set(hx + 5, hy + 2, pal.white);
      }
      break;
    }
  }
}

function buildCharacterSprite(
  preset: CharacterPreset,
  direction: SpriteDirection,
  pose: SpritePose
): HTMLCanvasElement {
  const g = new PixelGrid(28, 30);
  const pal = buildPalette(preset);

  // Leggero bobbing verticale in base al frame (animazione vivace 8-bit)
  const bob = pose === 'idle1' || pose === 'run1' ? 1 : pose === 'win' ? -2 : 0;
  const singed = pose === 'hurt';

  const skin = singed ? '#574642' : pal.skin;
  const skinLight = singed ? '#7A6760' : pal.skinLight;
  const skinDark = singed ? '#362B29' : pal.skinDark;

  if (direction === 'side') {
    const hx = 11;
    const hy = 5 + bob;

    // 1. Gambe & Scarponi sportivi (senza armi — solo atletica da calcio!)
    if (pose === 'kick') {
      // Gamba d'appoggio (sinistra) ben piantata
      g.rect(9, 19 + bob, 4, 5, pal.secondaryDark);
      g.rect(8, 24 + bob, 5, 3, pal.boot);
      g.rect(8, 26 + bob, 6, 1, pal.bootDark);
      // Gamba calciante (destra) slanciata in alto e in avanti!
      g.rect(14, 17 + bob, 5, 4, pal.secondary);
      g.rect(15, 17 + bob, 3, 1, pal.secondaryLight);
      g.rect(18, 15 + bob, 5, 3, pal.boot);
      g.rect(19, 15 + bob, 3, 1, pal.bootLight);
      g.rect(22, 14 + bob, 2, 4, pal.bootDark);
    } else if (pose === 'run0') {
      // Passo corsa A
      g.rect(8, 20 + bob, 4, 4, pal.secondaryDark);
      g.rect(6, 24 + bob, 5, 3, pal.bootDark);
      g.rect(14, 19 + bob, 4, 5, pal.secondary);
      g.rect(15, 24 + bob, 6, 3, pal.boot);
      g.rect(16, 24 + bob, 3, 1, pal.bootLight);
    } else if (pose === 'run1') {
      // Passo corsa B
      g.rect(10, 19 + bob, 4, 5, pal.secondary);
      g.rect(10, 24 + bob, 5, 3, pal.boot);
      g.rect(13, 20 + bob, 4, 4, pal.secondaryDark);
      g.rect(15, 23 + bob, 5, 3, pal.bootDark);
    } else {
      // Posizione atletica piegata (identica alle proporzioni della sprite sheet allegata!)
      g.rect(9, 19 + bob, 4, 5, pal.secondaryDark);
      g.rect(8, 24 + bob, 5, 3, pal.bootDark);
      g.rect(13, 19 + bob, 5, 5, pal.secondary);
      g.rect(14, 19 + bob, 3, 2, pal.secondaryLight);
      // Ginocchiera chiara come nella reference
      g.rect(16, 21 + bob, 2, 2, pal.white);
      g.rect(14, 24 + bob, 6, 3, pal.boot);
      g.rect(15, 24 + bob, 3, 1, pal.bootLight);
    }

    // 2. Torso & Gilet atletico senza maniche
    const torsoX = pose === 'kick' ? 9 : 10;
    const torsoY = 12 + bob;
    g.rect(torsoX, torsoY, 8, 7, pal.primary);
    g.rect(torsoX + 1, torsoY, 5, 2, pal.primaryLight);
    g.rect(torsoX, torsoY + 5, 8, 2, pal.primaryDark);
    // Cintura / fascia vita
    g.rect(torsoX, torsoY + 6, 8, 1, pal.bootDark);

    // 3. Braccio muscoloso in bilancio (NO armi!)
    if (pose === 'win') {
      // Braccia alzate esultanza
      g.rect(torsoX + 2, torsoY - 5, 3, 6, skin);
      g.rect(torsoX + 3, torsoY - 5, 1, 4, skinLight);
    } else if (pose === 'kick') {
      // Braccio gettato indietro per bilanciare il calcio potente
      g.rect(torsoX - 3, torsoY + 1, 5, 3, skin);
      g.rect(torsoX - 3, torsoY + 1, 3, 1, skinLight);
      g.rect(torsoX - 3, torsoY + 3, 4, 1, skinDark);
    } else {
      // Braccio flesso da scatto atletico
      g.rect(torsoX + 2, torsoY + 1, 4, 4, skin);
      g.rect(torsoX + 3, torsoY + 1, 2, 2, skinLight);
      g.rect(torsoX + 4, torsoY + 4, 4, 2, skin);
      g.rect(torsoX + 7, torsoY + 4, 2, 2, skinDark);
    }

    // 4. Testa espressiva oversize 8-bit
    g.rect(hx, hy, 8, 7, skin);
    g.rect(hx + 1, hy + 1, 4, 3, skinLight);
    g.rect(hx, hy + 5, 7, 2, skinDark);
    // Occhio e bocca espressiva
    if (!singed) {
      g.set(hx + 5, hy + 2, pal.white);
      g.set(hx + 6, hy + 2, pal.outline);
      // Sorriso / grido grintoso
      if (pose === 'kick' || pose === 'win') {
        g.rect(hx + 5, hy + 5, 3, 1, pal.white);
      } else {
        g.rect(hx + 5, hy + 5, 2, 1, pal.white);
      }
    } else {
      // Occhi a croce / storditi comici
      g.set(hx + 5, hy + 2, pal.white);
      g.set(hx + 6, hy + 3, pal.white);
    }

    // 5. Copricapo / Capelli distintivi
    drawHeadgearSide(g, preset, pal, hx, hy);
  } else {
    // FRONT o BACK (simmetrico 8-bit chunky!)
    const isBack = direction === 'back';
    const hx = 10;
    const hy = 5 + bob;

    // 1. Gambe & Scarponi
    if (pose === 'kick') {
      // Gamba sinistra appoggiata, gamba destra slanciata nel calcio!
      g.rect(9, 19 + bob, 4, 5, pal.secondaryDark);
      g.rect(8, 24 + bob, 5, 3, pal.boot);
      // Gamba calciante sollevata in alto/lato
      g.rect(15, 17 + bob, 5, 4, pal.secondary);
      g.rect(16, 17 + bob, 3, 1, pal.secondaryLight);
      g.rect(18, 15 + bob, 5, 3, pal.boot);
      g.rect(19, 15 + bob, 3, 1, pal.bootLight);
    } else if (pose === 'run0') {
      g.rect(9, 19 + bob, 4, 4, pal.secondary);
      g.rect(9, 23 + bob, 4, 3, pal.boot);
      g.rect(15, 20 + bob, 4, 5, pal.secondaryDark);
      g.rect(15, 25 + bob, 4, 3, pal.bootDark);
    } else if (pose === 'run1') {
      g.rect(9, 20 + bob, 4, 5, pal.secondaryDark);
      g.rect(9, 25 + bob, 4, 3, pal.bootDark);
      g.rect(15, 19 + bob, 4, 4, pal.secondary);
      g.rect(15, 23 + bob, 4, 3, pal.boot);
    } else {
      g.rect(9, 19 + bob, 4, 5, pal.secondary);
      g.rect(15, 19 + bob, 4, 5, pal.secondary);
      g.rect(10, 19 + bob, 2, 2, pal.secondaryLight);
      g.rect(16, 19 + bob, 2, 2, pal.secondaryLight);
      g.rect(8, 24 + bob, 5, 3, pal.boot);
      g.rect(15, 24 + bob, 5, 3, pal.boot);
      g.rect(9, 24 + bob, 2, 1, pal.bootLight);
      g.rect(16, 24 + bob, 2, 1, pal.bootLight);
    }

    // 2. Torso (Gilet atletico)
    g.rect(9, 12 + bob, 10, 7, pal.primary);
    g.rect(10, 12 + bob, 8, 2, pal.primaryLight);
    g.rect(9, 17 + bob, 10, 2, pal.primaryDark);
    // Dettaglio maglia arcade sportiva (senza armi)
    if (isBack) {
      g.rect(10, 14 + bob, 8, 1, pal.primaryDark);
      g.rect(12, 13 + bob, 4, 4, pal.white);
      g.rect(13, 14 + bob, 2, 2, pal.primary);
    } else {
      g.rect(13, 12 + bob, 2, 5, pal.primaryDark);
      g.set(11, 13 + bob, pal.white);
      g.set(16, 13 + bob, pal.white);
    }

    // 3. Braccia muscolose ai lati
    if (pose === 'win') {
      g.rect(6, 7 + bob, 3, 6, skin);
      g.rect(19, 7 + bob, 3, 6, skin);
      g.set(7, 7 + bob, skinLight);
      g.set(20, 7 + bob, skinLight);
    } else if (pose === 'kick') {
      g.rect(5, 12 + bob, 4, 3, skin);
      g.rect(19, 11 + bob, 4, 3, skin);
      g.set(6, 12 + bob, skinLight);
      g.set(20, 11 + bob, skinLight);
    } else {
      g.rect(6, 12 + bob, 3, 6, skin);
      g.rect(19, 12 + bob, 3, 6, skin);
      g.rect(7, 12 + bob, 1, 3, skinLight);
      g.rect(20, 12 + bob, 1, 3, skinLight);
      g.rect(6, 16 + bob, 3, 2, skinDark);
      g.rect(19, 16 + bob, 3, 2, skinDark);
    }

    // 4. Testa
    g.rect(hx, hy, 8, 7, skin);
    g.rect(hx + 1, hy + 1, 6, 3, skinLight);
    g.rect(hx, hy + 5, 8, 2, skinDark);

    if (!isBack) {
      if (!singed) {
        g.set(hx + 1, hy + 3, pal.white);
        g.set(hx + 2, hy + 3, pal.outline);
        g.set(hx + 5, hy + 3, pal.white);
        g.set(hx + 6, hy + 3, pal.outline);
        g.rect(hx + 2, hy + 5, 4, 1, pal.white);
      } else {
        g.set(hx + 2, hy + 3, pal.white);
        g.set(hx + 5, hy + 3, pal.white);
        g.rect(hx + 3, hy + 5, 2, 1, pal.outline);
      }
    }

    // 5. Copricapo / Capelli
    drawHeadgearFrontBack(g, preset, pal, hx, hy, isBack);
  }

  // Contorno netto 8-bit
  g.applyOutline(pal.outline);

  // Stelline comiche se colpito/bruciacchiato (dopo outline così restano luminose)
  if (singed) {
    g.set(7, 3, '#FFD23F');
    g.set(20, 2, '#FF5A1F');
    g.set(14, 1, '#F5EEDC');
  }

  return g.toCanvas();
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

  // Ali da pipistrello (2 frame battito)
  const wy = wingUp ? 6 : 10;
  g.rect(2, wy, 5, 4, '#5E1B7A');
  g.rect(3, wy, 3, 2, '#9D4EDD');
  g.rect(19, wy, 5, 4, '#5E1B7A');
  g.rect(20, wy, 3, 2, '#9D4EDD');

  // Corna gialle/osso ricurve
  g.rect(8, 3, 2, 3, pal.horn);
  g.set(7, 2, pal.white);
  g.rect(16, 3, 2, 3, pal.horn);
  g.set(18, 2, pal.white);

  // Testa tonda dispettosa
  g.rect(8, 6, 10, 7, bodyColor);
  g.rect(9, 6, 7, 2, bodyLight);
  g.rect(8, 11, 10, 2, bodyDark);

  // Occhi gialli luminosi e ghigno
  g.rect(10, 8, 2, 2, '#FFD23F');
  g.rect(14, 8, 2, 2, '#FFD23F');
  g.rect(11, 11, 4, 1, pal.white);

  // Corpicino fluttuante
  g.rect(10, 13, 6, 5, bodyColor);
  g.rect(11, 13, 3, 2, bodyLight);
  g.rect(10, 16, 6, 2, bodyDark);

  // Coda a punta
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

        // Toppe esagonali rotanti in stile pallone arcade 8-bit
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

export class PixelSpriteBank {
  private characterCache = new Map<string, HTMLCanvasElement>();
  private devilCache = new Map<string, HTMLCanvasElement>();
  private ballCache = new Map<string, HTMLCanvasElement>();

  constructor() {
    this.prebakeAll();
  }

  private prebakeAll(): void {
    const dirs: SpriteDirection[] = ['front', 'back', 'side'];
    const poses: SpritePose[] = ['idle0', 'idle1', 'run0', 'run1', 'kick', 'hurt', 'win'];

    for (const preset of CHARACTER_PRESETS) {
      for (const dir of dirs) {
        for (const pose of poses) {
          const key = `${preset.id}_${dir}_${pose}`;
          this.characterCache.set(key, buildCharacterSprite(preset, dir, pose));
        }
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
  }

  public getCharacter(
    presetId: number,
    dir: SpriteDirection,
    pose: SpritePose
  ): HTMLCanvasElement {
    const safeId = ((presetId % CHARACTER_PRESETS.length) + CHARACTER_PRESETS.length) % CHARACTER_PRESETS.length;
    return (
      this.characterCache.get(`${safeId}_${dir}_${pose}`) ??
      this.characterCache.get(`0_front_idle0`)!
    );
  }

  public getDevil(presetId: number, frame: number): HTMLCanvasElement {
    const safeId = ((presetId % CHARACTER_PRESETS.length) + CHARACTER_PRESETS.length) % CHARACTER_PRESETS.length;
    return this.devilCache.get(`${safeId}_${frame % 2}`) ?? this.devilCache.get(`0_0`)!;
  }

  public getBall(variant: 'normal' | 'chaos' | 'fireball', frame: number): HTMLCanvasElement {
    return this.ballCache.get(`${variant}_${((frame % 4) + 4) % 4}`)!;
  }

  /**
   * Restituisce un dataURL PNG nitido per mostrare i personaggi nei menu Lobby / Podio.
   */
  public getPortraitDataUrl(presetId: number, pose: SpritePose = 'idle0'): string {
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
