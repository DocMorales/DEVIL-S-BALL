import { CHARACTER_PRESETS } from '../config/gameConfig';
import type { FlashTone } from './characterSprites';

export const ARENA_BACKDROP_URL = '/assets/aistudio/image_157a4ecc.png';
export const CHARACTER_SHEET_URL = '/assets/aistudio/image_30e4e6dd.png';
export const UI_SHEET_URL = '/assets/aistudio/image_455b105e.png';

/**
 * 5 angolazioni presenti nelle 5 colonne dello sprite sheet (da sinistra a destra):
 * 0 = schiena, 1 = tre quarti dietro, 2 = profilo, 3 = tre quarti davanti, 4 = fronte.
 */
export type SpriteAngleIndex = 0 | 1 | 2 | 3 | 4;

export interface CroppedSpriteFrame {
  canvas: HTMLCanvasElement;
  flashWhite: HTMLCanvasElement;
  flashRed: HTMLCanvasElement;
  width: number;
  height: number;
}

export interface UiButtonFrameUrls {
  fire: string;
  copper: string;
  emerald: string;
  gold: string;
  iron: string;
}

export interface UiAssetUrls {
  logo: string;
  audioSkull: string;
  btnBot: string;
  btnOnline: string;
  btnLobby: string;
  btnSettings: string;
  btnCredits: string;
  btnFrames: UiButtonFrameUrls;
}

// Geometria esatta misurata su image_157a4ecc.png (1376x768)
export const ARENA_IMAGE_GEOMETRY = {
  width: 1376,
  height: 768,
  centerX: 685,
  centerY: 381,
  radiusX: 353,
  radiusY: 194,
  torches: [
    { x: 276, y: 211, r: 86 },
    { x: 1092, y: 211, r: 86 },
    { x: 242, y: 520, r: 92 },
    { x: 1126, y: 519, r: 92 },
  ],
  lavaPools: [
    { x: 291, y: 635, r: 78 },
    { x: 1211, y: 664, r: 92 },
    { x: 1239, y: 480, r: 70 },
    { x: 145, y: 492, r: 44 },
    { x: 1245, y: 315, r: 62 },
  ],
  volcanoCraters: [
    { x: 215, y: 80, r: 95 },
    { x: 382, y: 58, r: 84 },
    { x: 985, y: 55, r: 88 },
    { x: 1192, y: 78, r: 96 },
  ],
} as const;

// Mappatura esatta righe dello sprite sheet (0..5) -> presetId di CHARACTER_PRESETS
// Righe del foglio: 0=BRUNO(3), 1=DANTE(4), 2=NINA(5), 3=ROCCO(0), 4=TITO(1), 5=KIRA(2)
const SHEET_ROW_TO_PRESET_ID: readonly number[] = [3, 4, 5, 0, 1, 2];

const SHEET_ROW_BOUNDS: ReadonlyArray<{ y0: number; y1: number }> = [
  { y0: 12, y1: 174 },  // BRUNO
  { y0: 184, y1: 308 }, // DANTE
  { y0: 309, y1: 448 }, // NINA
  { y0: 449, y1: 557 }, // ROCCO
  { y0: 558, y1: 651 }, // TITO
  { y0: 652, y1: 766 }, // KIRA
];

const SHEET_COL_BOUNDS: ReadonlyArray<{ x0: number; x1: number }> = [
  { x0: 228, x1: 388 },  // Col 0: schiena
  { x0: 454, x1: 598 },  // Col 1: tre quarti dietro
  { x0: 656, x1: 786 },  // Col 2: profilo
  { x0: 862, x1: 1018 }, // Col 3: tre quarti davanti
  { x0: 1058, x1: 1216 }, // Col 4: fronte
];

const UI_CROPS = {
  logo: { x: 266, y: 0, w: 844, h: 218 },
  audioSkull: { x: 1308, y: 0, w: 66, h: 82 },
  btnBot: { x: 394, y: 619, w: 318, h: 78 },
  btnOnline: { x: 716, y: 619, w: 264, h: 76 },
  btnLobby: { x: 454, y: 697, w: 115, h: 45 },
  btnSettings: { x: 576, y: 699, w: 195, h: 46 },
  btnCredits: { x: 777, y: 699, w: 137, h: 47 },
} as const;

/**
 * Funzione pura per selezionare colonna (0..4) e flip orizzontale dato il vettore
 * dal personaggio verso la palla (o la sua direzione di spostamento).
 * Le colonne dello sprite sheet guardano verso destra (+X), quindi flipX = dx < 0.
 */
export function selectSpriteAngleFromVector(
  dx: number,
  dy: number,
  fallbackAngle: number = Math.PI / 2
): { angleIndex: SpriteAngleIndex; flipX: boolean } {
  const mag = Math.hypot(dx, dy);
  let nx: number;
  let ny: number;

  if (mag > 0.025) {
    nx = dx / mag;
    ny = dy / mag;
  } else {
    // Di default guarda verso il centro dell'arena (opposto all'angolo polare del settore)
    nx = -Math.cos(fallbackAngle);
    ny = -Math.sin(fallbackAngle);
  }

  // ny = -1 significa verso l'alto (schiena), ny = +1 significa verso il basso (fronte)
  let angleIndex: SpriteAngleIndex;
  if (ny < -0.78) {
    angleIndex = 0; // Schiena
  } else if (ny < -0.26) {
    angleIndex = 1; // Tre quarti dietro
  } else if (ny <= 0.26) {
    angleIndex = 2; // Profilo
  } else if (ny <= 0.78) {
    angleIndex = 3; // Tre quarti davanti
  } else {
    angleIndex = 4; // Fronte
  }

  // Flip orizzontale solo quando guarda chiaramente a sinistra (non ribalta se perfettamente frontale/dorsale)
  const flipX = angleIndex === 0 || angleIndex === 4 ? false : nx < -0.04;
  return { angleIndex, flipX };
}

/**
 * Riconosce i pixel dello sfondo viola scuro e delle linee della griglia viola
 * senza intaccare i contorni neri, i capelli neri o gli occhiali scuri dei personaggi.
 */
export function isPurpleChromaBg(r: number, g: number, b: number): boolean {
  // Sfondo viola scuro profondo: (8..42, 0..24, 22..60)
  if (r <= 44 && g <= 26 && b <= 64 && b >= r - 2 && b >= g + 6) {
    return true;
  }
  // Linee della griglia viola scuro/medio: (20..82, 12..64, 42..126) con dominante blu-viola netta
  if (r <= 82 && g <= 64 && b <= 128 && b >= r + 3 && b >= g + 10) {
    return true;
  }
  return false;
}

/**
 * Rimuove lo sfondo viola scuro e la griglia dietro gli sprite usando flood-fill dal bordo
 * + pulizia sicura delle cavità viola della griglia (es. tra le gambe) e de-fringe morbido.
 */
function chromaKeyCellCanvas(
  source: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  trimTight: boolean = true
): HTMLCanvasElement {
  const work = document.createElement('canvas');
  work.width = sw;
  work.height = sh;
  const ctx = work.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);

  const imgData = ctx.getImageData(0, 0, sw, sh);
  const d = imgData.data;
  const visited = new Uint8Array(sw * sh);
  const queue = new Int32Array(sw * sh);
  let head = 0;
  let tail = 0;

  const tryPush = (x: number, y: number) => {
    if (x < 0 || x >= sw || y < 0 || y >= sh) return;
    const idx = y * sw + x;
    if (visited[idx]) return;
    const pi = idx * 4;
    if (isPurpleChromaBg(d[pi], d[pi + 1], d[pi + 2])) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  // Semina tutti e 4 i bordi della cella
  for (let x = 0; x < sw; x++) {
    tryPush(x, 0);
    tryPush(x, sh - 1);
  }
  for (let y = 0; y < sh; y++) {
    tryPush(0, y);
    tryPush(sw - 1, y);
  }

  // Flood-fill 4-connesso dallo sfondo esterno
  while (head < tail) {
    const idx = queue[head++];
    d[idx * 4 + 3] = 0;
    const x = idx % sw;
    const y = (idx - x) / sw;
    tryPush(x - 1, y);
    tryPush(x + 1, y);
    tryPush(x, y - 1);
    tryPush(x, y + 1);
  }

  // Seconda passata mirata per piccole tasche chiuse di sfondo viola (es. fra braccia e fianchi)
  for (let i = 0; i < sw * sh; i++) {
    const pi = i * 4;
    if (d[pi + 3] === 0) continue;
    const r = d[pi];
    const g = d[pi + 1];
    const b = d[pi + 2];
    if (r <= 58 && g <= 38 && b <= 92 && b >= r + 6 && b >= g + 14) {
      d[pi + 3] = 0;
    }
  }

  // Rimozione alone viola residuo 1px sui bordi a contatto col trasparente
  const alphaSnap = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) alphaSnap[i] = d[i * 4 + 3];
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const idx = y * sw + x;
      if (alphaSnap[idx] === 0) continue;
      const touchesTransparent =
        alphaSnap[idx - 1] === 0 ||
        alphaSnap[idx + 1] === 0 ||
        alphaSnap[idx - sw] === 0 ||
        alphaSnap[idx + sw] === 0;
      if (!touchesTransparent) continue;
      const pi = idx * 4;
      const r = d[pi];
      const g = d[pi + 1];
      const b = d[pi + 2];
      if (r < 72 && g < 54 && b < 110 && b >= r + 2 && b >= g + 8) {
        d[pi + 3] = 0;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  if (!trimTight) {
    return work;
  }

  // Ritaglio preciso al bounding box effettivo non trasparente per ancoraggio perfetto ai piedi
  let minX = sw;
  let minY = sh;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (d[(y * sw + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return work;
  }

  const pad = 1;
  const tx = Math.max(0, minX - pad);
  const ty = Math.max(0, minY - pad);
  const tw = Math.min(sw - tx, maxX - minX + 1 + pad * 2);
  const th = Math.min(sh - ty, maxY - minY + 1 + pad * 2);

  const trimmed = document.createElement('canvas');
  trimmed.width = tw;
  trimmed.height = th;
  const tctx = trimmed.getContext('2d', { willReadFrequently: true })!;
  tctx.imageSmoothingEnabled = false;
  tctx.drawImage(work, tx, ty, tw, th, 0, 0, tw, th);
  return trimmed;
}

function makeSilhouetteCanvas(source: HTMLCanvasElement, fillStyle: string): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = source.width;
  off.height = source.height;
  const ctx = off.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = fillStyle;
  ctx.fillRect(0, 0, off.width, off.height);
  return off;
}

interface ButtonPlatePalette {
  topEdge: string;
  top: string;
  mid: string;
  low: string;
  bottomEdge: string;
  speckLight: string;
  speckDark: string;
}

const BUTTON_PLATE_PALETTES: Record<keyof UiButtonFrameUrls, ButtonPlatePalette> = {
  fire: {
    topEdge: '#F79A54',
    top: '#DF5E24',
    mid: '#C94819',
    low: '#A83310',
    bottomEdge: '#731E09',
    speckLight: 'rgba(255, 206, 130, 0.22)',
    speckDark: 'rgba(72, 16, 4, 0.26)',
  },
  copper: {
    topEdge: '#F48263',
    top: '#C9362B',
    mid: '#A21F23',
    low: '#7D141B',
    bottomEdge: '#4D0A10',
    speckLight: 'rgba(255, 178, 138, 0.2)',
    speckDark: 'rgba(46, 6, 12, 0.28)',
  },
  emerald: {
    topEdge: '#80F2A8',
    top: '#30BC69',
    mid: '#1F944F',
    low: '#16703B',
    bottomEdge: '#0D4524',
    speckLight: 'rgba(185, 255, 210, 0.2)',
    speckDark: 'rgba(8, 42, 20, 0.26)',
  },
  gold: {
    topEdge: '#FFE68F',
    top: '#EDB938',
    mid: '#D89A20',
    low: '#B57712',
    bottomEdge: '#7C4B09',
    speckLight: 'rgba(255, 245, 185, 0.24)',
    speckDark: 'rgba(92, 52, 6, 0.24)',
  },
  iron: {
    topEdge: '#7C6E76',
    top: '#544A52',
    mid: '#413840',
    low: '#312A31',
    bottomEdge: '#1E191F',
    speckLight: 'rgba(210, 195, 205, 0.15)',
    speckDark: 'rgba(12, 8, 16, 0.3)',
  },
};

/**
 * Ricava uno sprite 9-slice 16-bit autentico a partire dalla cornice in ferro rivettato
 * e arrugginito di `btnBot` (image_455b105e.png), sostituendo la piastra interna con
 * la palette richiesta per adattare perfettamente tutti i bottoni (MODALITÀ RUN, CONTINUA, ecc.).
 */
function buildRiveted9SliceButton(
  btnBotCanvas: HTMLCanvasElement,
  palette: ButtonPlatePalette
): string {
  const sw = btnBotCanvas.width;
  const sh = btnBotCanvas.height;
  const sctx = btnBotCanvas.getContext('2d', { willReadFrequently: true })!;
  const srcData = sctx.getImageData(0, 0, sw, sh).data;

  const isOrangePlate = (x: number, y: number): boolean => {
    const pi = (y * sw + x) * 4;
    const r = srcData[pi];
    const g = srcData[pi + 1];
    const b = srcData[pi + 2];
    const a = srcData[pi + 3];
    return a > 200 && r >= 150 && g >= 40 && g <= 135 && b <= 65 && r - b >= 95;
  };

  // Rileva spessore esatto della cornice in ferro rivettato su btnBot
  const midY = Math.floor(sh / 2);
  const midX = Math.floor(sw / 2);
  let insetLeft = 14;
  for (let x = 2; x < Math.min(34, sw); x++) {
    if (isOrangePlate(x, midY)) {
      insetLeft = x;
      break;
    }
  }
  let insetRight = 14;
  for (let dx = 2; dx < Math.min(34, sw); dx++) {
    if (isOrangePlate(sw - 1 - dx, midY)) {
      insetRight = dx;
      break;
    }
  }
  let insetTop = 12;
  for (let y = 2; y < Math.min(28, sh); y++) {
    if (isOrangePlate(midX, y)) {
      insetTop = y;
      break;
    }
  }
  let insetBottom = 12;
  for (let dy = 2; dy < Math.min(28, sh); dy++) {
    if (isOrangePlate(midX, sh - 1 - dy)) {
      insetBottom = dy;
      break;
    }
  }

  const capL = Math.max(14, Math.min(24, insetLeft + 4));
  const capR = Math.max(14, Math.min(24, insetRight + 4));
  const midSpan = 72;
  const outW = capL + midSpan + capR;
  const outH = sh;

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  // 1. Copia sinistra, fascia centrale (cornice superiore/inferiore autentica con ruggine) e destra da btnBot
  ctx.drawImage(btnBotCanvas, 0, 0, capL, sh, 0, 0, capL, outH);
  const sampleMidX = Math.max(capL, Math.min(sw - capR - midSpan, Math.floor(sw * 0.28)));
  ctx.drawImage(btnBotCanvas, sampleMidX, 0, midSpan, sh, capL, 0, midSpan, outH);
  ctx.drawImage(btnBotCanvas, sw - capR, 0, capR, sh, capL + midSpan, 0, capR, outH);

  // 2. Dipinge la nuova piastra interna 16-bit smussata con pixel-bevel dentro il solco scuro della cornice
  const px = insetLeft;
  const py = insetTop;
  const pw = outW - insetLeft - insetRight;
  const ph = outH - insetTop - insetBottom;
  const cut = 3; // angoli smussati a gradini pixel-art come GIOCA CONTRO I BOT

  const traceSteppedPlate = (x: number, y: number, w: number, h: number, c: number) => {
    ctx.beginPath();
    ctx.moveTo(x + c, y);
    ctx.lineTo(x + w - c, y);
    ctx.lineTo(x + w - c, y + 1);
    ctx.lineTo(x + w - 1, y + 1);
    ctx.lineTo(x + w - 1, y + c);
    ctx.lineTo(x + w, y + c);
    ctx.lineTo(x + w, y + h - c);
    ctx.lineTo(x + w - 1, y + h - c);
    ctx.lineTo(x + w - 1, y + h - 1);
    ctx.lineTo(x + w - c, y + h - 1);
    ctx.lineTo(x + w - c, y + h);
    ctx.lineTo(x + c, y + h);
    ctx.lineTo(x + c, y + h - 1);
    ctx.lineTo(x + 1, y + h - 1);
    ctx.lineTo(x + 1, y + h - c);
    ctx.lineTo(x, y + h - c);
    ctx.lineTo(x, y + c);
    ctx.lineTo(x + 1, y + c);
    ctx.lineTo(x + 1, y + 1);
    ctx.lineTo(x + c, y + 1);
    ctx.closePath();
  };

  // Solco scuro nitido 1px attorno alla piastra
  ctx.fillStyle = '#140A10';
  ctx.fillRect(px - 1, py - 1, pw + 2, ph + 2);

  ctx.save();
  traceSteppedPlate(px, py, pw, ph, cut);
  ctx.clip();

  // Gradiente verticale pulito (senza bande orizzontali nella zona centrale estendibile del 9-slice)
  const plateGrad = ctx.createLinearGradient(0, py, 0, py + ph);
  plateGrad.addColorStop(0, palette.top);
  plateGrad.addColorStop(0.45, palette.mid);
  plateGrad.addColorStop(1, palette.low);
  ctx.fillStyle = plateGrad;
  ctx.fillRect(px, py, pw, ph);

  // Luce smussata superiore e ombra inferiore (restano dentro i margini 16px del 9-slice, mai stirate!)
  ctx.fillStyle = palette.topEdge;
  ctx.fillRect(px + cut, py, pw - cut * 2, 3);
  ctx.fillStyle = palette.bottomEdge;
  ctx.fillRect(px + cut, py + ph - 4, pw - cut * 2, 4);
  ctx.restore();

  return out.toDataURL('image/png');
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

type AssetListener = () => void;

export class GameAssetManager {
  public arenaBackdrop: HTMLImageElement | null = null;
  public uiUrls: UiAssetUrls | null = null;
  private characterFrames = new Map<string, CroppedSpriteFrame>();
  private portraitUrls = new Map<number, string>();
  private listeners = new Set<AssetListener>();
  private initialized = false;

  public init(): void {
    if (this.initialized || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    this.initialized = true;

    void loadImage(ARENA_BACKDROP_URL)
      .then((img) => {
        this.arenaBackdrop = img;
        this.notify();
      })
      .catch(() => {
        // Mantiene il fallback procedurale se l'asset non è disponibile
      });

    void loadImage(CHARACTER_SHEET_URL)
      .then((img) => {
        this.sliceCharacterSheet(img);
        this.notify();
      })
      .catch(() => {
        // Mantiene il fallback procedurale Metal Slug
      });

    void loadImage(UI_SHEET_URL)
      .then((img) => {
        this.sliceUiSheet(img);
        this.notify();
      })
      .catch(() => {
        // Mantiene il fallback UI arcade
      });
  }

  public subscribe(listener: AssetListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) {
      fn();
    }
  }

  private sliceCharacterSheet(img: HTMLImageElement): void {
    for (let row = 0; row < SHEET_ROW_BOUNDS.length; row++) {
      const presetId = SHEET_ROW_TO_PRESET_ID[row];
      const { y0, y1 } = SHEET_ROW_BOUNDS[row];
      const sh = y1 - y0;

      for (let col = 0; col < SHEET_COL_BOUNDS.length; col++) {
        const { x0, x1 } = SHEET_COL_BOUNDS[col];
        const sw = x1 - x0;
        const cleanCanvas = chromaKeyCellCanvas(img, x0, y0, sw, sh, true);
        const flashWhite = makeSilhouetteCanvas(cleanCanvas, 'rgba(255, 255, 255, 0.88)');
        const flashRed = makeSilhouetteCanvas(cleanCanvas, 'rgba(255, 59, 92, 0.82)');

        this.characterFrames.set(`${presetId}_${col}`, {
          canvas: cleanCanvas,
          flashWhite,
          flashRed,
          width: cleanCanvas.width,
          height: cleanCanvas.height,
        });

        // Usa la vista tre quarti davanti (col 3) come ritratto nitido per Lobby e Podio
        if (col === 3) {
          this.portraitUrls.set(presetId, cleanCanvas.toDataURL('image/png'));
        }
      }
    }
  }

  private sliceUiSheet(img: HTMLImageElement): void {
    const extractCanvas = (rect: { x: number; y: number; w: number; h: number }): HTMLCanvasElement =>
      chromaKeyCellCanvas(img, rect.x, rect.y, rect.w, rect.h, true);

    const btnBotCanvas = extractCanvas(UI_CROPS.btnBot);
    const btnFrames: UiButtonFrameUrls = {
      fire: buildRiveted9SliceButton(btnBotCanvas, BUTTON_PLATE_PALETTES.fire),
      copper: buildRiveted9SliceButton(btnBotCanvas, BUTTON_PLATE_PALETTES.copper),
      emerald: buildRiveted9SliceButton(btnBotCanvas, BUTTON_PLATE_PALETTES.emerald),
      gold: buildRiveted9SliceButton(btnBotCanvas, BUTTON_PLATE_PALETTES.gold),
      iron: buildRiveted9SliceButton(btnBotCanvas, BUTTON_PLATE_PALETTES.iron),
    };

    if (typeof document !== 'undefined') {
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty('--arcade-btn-fire', `url("${btnFrames.fire}")`);
      rootStyle.setProperty('--arcade-btn-copper', `url("${btnFrames.copper}")`);
      rootStyle.setProperty('--arcade-btn-emerald', `url("${btnFrames.emerald}")`);
      rootStyle.setProperty('--arcade-btn-gold', `url("${btnFrames.gold}")`);
      rootStyle.setProperty('--arcade-btn-iron', `url("${btnFrames.iron}")`);
      document.documentElement.classList.add('arcade-sprites-ready');
    }

    this.uiUrls = {
      logo: extractCanvas(UI_CROPS.logo).toDataURL('image/png'),
      audioSkull: extractCanvas(UI_CROPS.audioSkull).toDataURL('image/png'),
      btnBot: btnBotCanvas.toDataURL('image/png'),
      btnOnline: extractCanvas(UI_CROPS.btnOnline).toDataURL('image/png'),
      btnLobby: extractCanvas(UI_CROPS.btnLobby).toDataURL('image/png'),
      btnSettings: extractCanvas(UI_CROPS.btnSettings).toDataURL('image/png'),
      btnCredits: extractCanvas(UI_CROPS.btnCredits).toDataURL('image/png'),
      btnFrames,
    };
  }

  public getCharacterFrame(
    presetId: number,
    angleIndex: SpriteAngleIndex
  ): CroppedSpriteFrame | null {
    const safeId =
      ((presetId % CHARACTER_PRESETS.length) + CHARACTER_PRESETS.length) %
      CHARACTER_PRESETS.length;
    return this.characterFrames.get(`${safeId}_${angleIndex}`) ?? null;
  }

  public getCharacterFlash(
    presetId: number,
    angleIndex: SpriteAngleIndex,
    tone: FlashTone
  ): HTMLCanvasElement | null {
    const frame = this.getCharacterFrame(presetId, angleIndex);
    if (!frame) return null;
    return tone === 'red' ? frame.flashRed : frame.flashWhite;
  }

  public getPortraitUrl(presetId: number): string | null {
    const safeId =
      ((presetId % CHARACTER_PRESETS.length) + CHARACTER_PRESETS.length) %
      CHARACTER_PRESETS.length;
    return this.portraitUrls.get(safeId) ?? null;
  }
}

let singletonAssets: GameAssetManager | null = null;

export function getGameAssets(): GameAssetManager {
  if (!singletonAssets) {
    singletonAssets = new GameAssetManager();
    singletonAssets.init();
  }
  return singletonAssets;
}
