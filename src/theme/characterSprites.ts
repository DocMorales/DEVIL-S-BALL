import { CHARACTER_PRESETS, type CharacterPreset } from '../config/gameConfig';
import type { PlayerState, Vec2 } from '../game/types';

export type MetalSlugPose =
  | 'idle0'
  | 'idle1'
  | 'idle2'
  | 'run0'
  | 'run1'
  | 'run2'
  | 'kick0'
  | 'kick1'
  | 'hurt'
  | 'win';

export type FlashTone = 'white' | 'red';

export const CHARACTER_SPRITE_WIDTH = 36;
export const CHARACTER_SPRITE_HEIGHT = 36;

/**
 * Selezione deterministica del frame di animazione (almeno 2-3 frame per stato).
 */
export function selectCharacterPose(
  animState: PlayerState['animState'],
  animTimer: number,
  walkPhase: number,
  timeSec: number,
  seedOffset: number
): MetalSlugPose {
  if (animState === 'hurt') {
    return 'hurt';
  }
  if (animState === 'win') {
    return Math.floor(timeSec * 6.5 + seedOffset) % 2 === 0 ? 'win' : 'idle2';
  }
  if (animState === 'kick' || animState === 'perfect_kick') {
    // Breve caricamento iniziale (kick0) poi gamba estesa in pieno impatto (kick1)
    return animTimer > 0.22 ? 'kick0' : 'kick1';
  }
  if (animState === 'run') {
    const runCycle: MetalSlugPose[] = ['run0', 'run1', 'run2', 'run1'];
    const idx = Math.abs(Math.floor(walkPhase * 4.5)) % runCycle.length;
    return runCycle[idx];
  }
  // Idle ritmico stile arcade anni '90 a 3 frame (0 -> 1 -> 2 -> 1)
  const idleCycle: MetalSlugPose[] = ['idle0', 'idle1', 'idle2', 'idle1'];
  const idx = Math.abs(Math.floor(timeSec * 4.4 + seedOffset * 1.3)) % idleCycle.length;
  return idleCycle[idx];
}

/**
 * Calcola flip orizzontale automatico verso la palla (o direzione corsa) e
 * leggera inclinazione del busto nella direzione di spostamento.
 */
export function computeFacingAndLean(
  playerPos: Vec2,
  playerVel: Vec2,
  nearestBallPos: Vec2 | null,
  defaultAngle: number
): { flipX: boolean; leanRad: number } {
  const speed = Math.hypot(playerVel.x, playerVel.y);
  let flipX = false;

  if (nearestBallPos) {
    const dxBall = nearestBallPos.x - playerPos.x;
    if (Math.abs(dxBall) > 0.04) {
      // Lo sprite nativo guarda a destra (+X); flipX = true guarda a sinistra (-X)
      flipX = dxBall < 0;
    } else if (Math.abs(playerVel.x) > 0.06) {
      flipX = playerVel.x < 0;
    } else {
      // Di default guarda verso il centro dell'arena
      flipX = Math.cos(defaultAngle) > 0;
    }
  } else if (Math.abs(playerVel.x) > 0.06) {
    flipX = playerVel.x < 0;
  } else {
    flipX = Math.cos(defaultAngle) > 0;
  }

  // Leggera inclinazione dinamica del busto nella direzione di movimento orizzontale
  let leanRad = 0;
  if (speed > 0.08) {
    const clampedVx = Math.max(-1, Math.min(1, playerVel.x / Math.max(0.45, speed)));
    leanRad = clampedVx * 0.11;
  }

  return { flipX, leanRad };
}

class PixelCanvasGrid {
  public readonly w: number;
  public readonly h: number;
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

  public hline(x: number, y: number, len: number, color: string): void {
    this.rect(x, y, len, 1, color);
  }

  public vline(x: number, y: number, len: number, color: string): void {
    this.rect(x, y, 1, len, color);
  }

  /**
   * Contorno scuro netto da 1px attorno alla silhouette (stile Neo Geo / Metal Slug).
   */
  public applyOutline(outlineColor: string): void {
    const edge: [number, number][] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y) !== null) continue;
        if (
          this.get(x - 1, y) !== null ||
          this.get(x + 1, y) !== null ||
          this.get(x, y - 1) !== null ||
          this.get(x, y + 1) !== null
        ) {
          edge.push([x, y]);
        }
      }
    }
    for (const [x, y] of edge) {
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

  public toSilhouetteCanvas(fillColor: string): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = this.w;
    canvas.height = this.h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = fillColor;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.cells[y * this.w + x] !== null) {
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
    return canvas;
  }
}

interface CharacterStyle {
  id: number;
  build: 'bulky' | 'athletic' | 'agile' | 'compact' | 'cool';
  skinL: string;
  skin: string;
  skinD: string;
  hairL: string;
  hair: string;
  hairD: string;
  topL: string;
  top: string;
  topD: string;
  pantsL: string;
  pants: string;
  pantsD: string;
  bootL: string;
  boot: string;
  bootD: string;
  accent: string;
  accentD: string;
}

const CHARACTER_STYLES: Record<number, CharacterStyle> = {
  // 0: ROCCO — cappellino rosso con visiera, maglia calcio biancorossa, pantaloncini verdi, sorriso energico
  0: {
    id: 0,
    build: 'compact',
    skinL: '#F5C496',
    skin: '#DF9B62',
    skinD: '#9E5D34',
    hairL: '#8E4A24',
    hair: '#612E15',
    hairD: '#3B1A0B',
    topL: '#FF4E45',
    top: '#D92323',
    topD: '#8E1216',
    pantsL: '#84A356',
    pants: '#5D7739',
    pantsD: '#3A4D22',
    bootL: '#8C6E4F',
    boot: '#5B4530',
    bootD: '#342619',
    accent: '#F6F3EB',
    accentD: '#C5BEAF',
  },
  // 1: TITO — capelli neri spettinati, occhiali da sole scuri, maglia giallo oro a strisce, pantaloni beige
  1: {
    id: 1,
    build: 'cool',
    skinL: '#E9B989',
    skin: '#CC9460',
    skinD: '#8D5D38',
    hairL: '#484452',
    hair: '#292631',
    hairD: '#15131B',
    topL: '#FFE159',
    top: '#E5A91C',
    topD: '#99680E',
    pantsL: '#B9A076',
    pants: '#8E7650',
    pantsD: '#5B4930',
    bootL: '#6A655D',
    boot: '#433F3A',
    bootD: '#24211E',
    accent: '#151C2B',
    accentD: '#8CE8FF',
  },
  // 2: KIRA — capelli biondi con fascia, top beige e shorts sportivi scuri, posa dinamica da calcio volante
  2: {
    id: 2,
    build: 'agile',
    skinL: '#FCD2B1',
    skin: '#EBA97D',
    skinD: '#B36F4B',
    hairL: '#FFF082',
    hair: '#F2C12E',
    hairD: '#B97E12',
    topL: '#DFC79A',
    top: '#B89B6C',
    topD: '#7D6541',
    pantsL: '#474A59',
    pants: '#2B2D38',
    pantsD: '#181921',
    bootL: '#695C4C',
    boot: '#433A30',
    bootD: '#241F1A',
    accent: '#7D7B4A',
    accentD: '#4F4E2D',
  },
  // 3: BRUNO — fisico massiccio, berretto blu/bianco con pompon, gilet imbottito blu, pantaloncini scuri
  3: {
    id: 3,
    build: 'bulky',
    skinL: '#F2BE91',
    skin: '#D69560',
    skinD: '#965A34',
    hairL: '#EBF0F7',
    hair: '#C7D2E0',
    hairD: '#8593A6',
    topL: '#59A6FF',
    top: '#2F77D6',
    topD: '#1A458C',
    pantsL: '#555E6E',
    pants: '#363C48',
    pantsD: '#1E222B',
    bootL: '#6D82A3',
    boot: '#45546E',
    bootD: '#273142',
    accent: '#DCE4EE',
    accentD: '#8C97A8',
  },
  // 4: DANTE — capelli castani dritti, fascia rossa svolazzante, giacca verde oliva con dettagli rossi
  4: {
    id: 4,
    build: 'athletic',
    skinL: '#F1BC8D',
    skin: '#D5935B',
    skinD: '#93582F',
    hairL: '#BA5C32',
    hair: '#873A1D',
    hairD: '#52200E',
    topL: '#8FA14B',
    top: '#6B7B34',
    topD: '#44501E',
    pantsL: '#64703E',
    pants: '#454F2A',
    pantsD: '#282F17',
    bootL: '#8E8B78',
    boot: '#5D5A4C',
    bootD: '#34322A',
    accent: '#E02D2D',
    accentD: '#8C1515',
  },
  // 5: NINA — coda di cavallo castana, top beige tattico, pantaloni cargo mimetici, postura agile
  5: {
    id: 5,
    build: 'agile',
    skinL: '#F9CAA4',
    skin: '#E5A372',
    skinD: '#A86741',
    hairL: '#B96F3F',
    hair: '#874824',
    hairD: '#522712',
    topL: '#E4CE9F',
    top: '#C2A673',
    topD: '#846D45',
    pantsL: '#7B8056',
    pants: '#535B3A',
    pantsD: '#2E3420',
    bootL: '#7B6348',
    boot: '#52402D',
    bootD: '#2F2419',
    accent: '#3C4048',
    accentD: '#222429',
  },
  // 6: ZARA — supporto 7-8 giocatori coerente stile Metal Slug (coda alta viola, gilet oliva)
  6: {
    id: 6,
    build: 'agile',
    skinL: '#FACCA8',
    skin: '#E6A677',
    skinD: '#AA6943',
    hairL: '#8C9BFF',
    hair: '#5A6AE6',
    hairD: '#323B9E',
    topL: '#7EA95E',
    top: '#5A823E',
    topD: '#375423',
    pantsL: '#4D5D41',
    pants: '#333F2B',
    pantsD: '#1E2619',
    bootL: '#6E5A46',
    boot: '#493B2D',
    bootD: '#2A2118',
    accent: '#D7C496',
    accentD: '#8F7E58',
  },
  // 7: VEX — supporto 7-8 giocatori coerente stile Metal Slug (berretto tattico, occhiali scuri, gilet blu)
  7: {
    id: 7,
    build: 'bulky',
    skinL: '#F0BC8D',
    skin: '#D3925B',
    skinD: '#915830',
    hairL: '#9B9682',
    hair: '#726E5E',
    hairD: '#49463B',
    topL: '#6999DB',
    top: '#4674B3',
    topD: '#294875',
    pantsL: '#5675A3',
    pants: '#3B547A',
    pantsD: '#22334D',
    bootL: '#685948',
    boot: '#443A2F',
    bootD: '#26201A',
    accent: '#181E2B',
    accentD: '#8CE8FF',
  },
};

const OUTLINE = '#120916';
const WHITE = '#FFF9EE';

function getPoseMetrics(pose: MetalSlugPose): {
  bobY: number;
  chestY: number;
  headShiftX: number;
  leanX: number;
} {
  switch (pose) {
    case 'idle0':
      return { bobY: 0, chestY: 0, headShiftX: 0, leanX: 0 };
    case 'idle1':
      return { bobY: 1, chestY: 1, headShiftX: 0, leanX: 0 };
    case 'idle2':
      return { bobY: -1, chestY: 0, headShiftX: 0, leanX: 0 };
    case 'run0':
      return { bobY: -1, chestY: 0, headShiftX: 1, leanX: 1 };
    case 'run1':
      return { bobY: 1, chestY: 1, headShiftX: 1, leanX: 1 };
    case 'run2':
      return { bobY: 0, chestY: 0, headShiftX: 1, leanX: 1 };
    case 'kick0':
      return { bobY: 1, chestY: 1, headShiftX: -1, leanX: -1 };
    case 'kick1':
      return { bobY: -1, chestY: 0, headShiftX: -1, leanX: -1 };
    case 'hurt':
      return { bobY: 1, chestY: 1, headShiftX: -2, leanX: -1 };
    case 'win':
      return { bobY: -2, chestY: -1, headShiftX: 0, leanX: 0 };
  }
}

function drawLegs(
  g: PixelCanvasGrid,
  st: CharacterStyle,
  pose: MetalSlugPose,
  bobY: number
): void {
  const isBulky = st.build === 'bulky';
  const isAgile = st.build === 'agile';
  const isRocco = st.id === 0;
  const isTito = st.id === 1;
  const isKira = st.id === 2;
  const isDante = st.id === 4;
  const isNina = st.id === 5;

  const hipY = 23 + bobY;

  // helper stivale dettagliato
  const drawBoot = (bx: number, by: number, w: number, h: number, front: boolean) => {
    g.rect(bx, by, w, h, front ? st.boot : st.bootD);
    if (front) {
      g.hline(bx + 1, by, Math.max(1, w - 2), st.bootL);
    }
    // Suola chiara per scarpe sportive (Dante, Tito, Rocco, Bruno)
    if (isDante || isTito) {
      g.hline(bx, by + h - 1, w, '#E8E3D5');
    } else {
      g.hline(bx, by + h - 1, w, st.bootD);
    }
  };

  if (pose === 'kick1') {
    // Gamba d'appoggio ben piantata a sinistra
    g.rect(12, hipY, 4, 5, st.pantsD);
    if (isAgile || isBulky || isRocco || isDante) {
      g.rect(12, hipY + 4, 4, 3, st.skinD);
    }
    if (isRocco) {
      g.rect(12, hipY + 5, 4, 2, '#D92323'); // Calzettoni rossi
    }
    drawBoot(11, 30, 6, 3, false);

    // Gamba calciante slanciata in alto/avanti! (Kira fa un calcio volante altissimo come da reference!)
    const kickY = isKira ? hipY - 3 : hipY - 1;
    // Coscia estesa
    g.rect(16, kickY + 1, 6, 4, st.pants);
    g.hline(17, kickY + 1, 4, st.pantsL);
    if (isDante) g.hline(17, kickY + 3, 4, st.accent);
    // Polpaccio / ginocchio
    if (isKira || isRocco || isBulky || isDante) {
      g.rect(21, kickY, 4, 4, st.skin);
      g.hline(21, kickY, 3, st.skinL);
      if (isKira) g.rect(22, kickY + 1, 2, 2, st.pants); // Fascia/ginocchiera scura
      if (isRocco) g.rect(23, kickY, 2, 4, '#D92323');
    } else {
      g.rect(21, kickY, 4, 4, st.pants);
      g.hline(21, kickY, 3, st.pantsL);
    }
    // Scarpone/piede calciante esteso a destra
    g.rect(25, kickY - 1, 4, 5, st.boot);
    g.vline(25, kickY - 1, 3, st.bootL);
    g.vline(28, kickY - 1, 5, isDante || isTito ? WHITE : st.bootD);
    return;
  }

  if (pose === 'kick0') {
    // Caricamento del calcio (ginocchio arretrato/sollevato)
    g.rect(12, hipY, 4, 6, st.pantsD);
    drawBoot(11, 30, 6, 3, false);
    g.rect(17, hipY - 1, 5, 4, st.pants);
    g.rect(19, hipY + 3, 4, 3, isKira || isRocco ? st.skin : st.pants);
    drawBoot(19, 28, 5, 3, true);
    return;
  }

  if (pose === 'run0') {
    // Passo corsa A: gamba dietro estesa, gamba avanti sollevata
    g.rect(9, hipY + 1, 5, 5, st.pantsD);
    drawBoot(7, 29, 6, 3, false);
    g.rect(17, hipY - 1, 5, 5, st.pants);
    g.hline(18, hipY - 1, 3, st.pantsL);
    if (isBulky || isRocco || isDante || isKira) {
      g.rect(19, hipY + 3, 3, 3, st.skin);
    }
    drawBoot(19, 28, 6, 3, true);
    return;
  }

  if (pose === 'run2') {
    // Passo corsa B: gambe incrociate in spinta
    g.rect(11, hipY, 4, 6, st.pants);
    drawBoot(10, 30, 6, 3, true);
    g.rect(16, hipY + 1, 5, 5, st.pantsD);
    drawBoot(17, 29, 6, 3, false);
    return;
  }

  if (pose === 'run1') {
    // Passo intermedio rapido
    g.rect(10, hipY, 5, 6, st.pantsD);
    drawBoot(9, 30, 6, 3, false);
    g.rect(16, hipY, 5, 6, st.pants);
    g.hline(17, hipY, 3, st.pantsL);
    drawBoot(16, 30, 6, 3, true);
    return;
  }

  // Posizioni IDLE / HURT / WIN: gambe robuste e ben piantate in stile Metal Slug!
  const spread = isBulky ? 1 : 0;
  const legLx = 11 - spread;
  const legRx = 17 + spread;
  const legW = isBulky ? 5 : 4;

  // Bacino/cintura che collega i pantaloni
  g.rect(legLx, hipY, legRx - legLx + legW, 3, st.pants);
  g.hline(legLx + 1, hipY, legRx - legLx + legW - 2, st.pantsL);
  // Cintura scura
  g.hline(legLx, hipY, legRx - legLx + legW, '#251E24');
  g.set(16, hipY, '#B8A88A'); // Fibbia

  if (isTito) {
    // Pantaloni lunghi beige larghi stile cargo
    g.rect(legLx, hipY + 2, 5, 6, st.pantsD);
    g.rect(legLx + 1, hipY + 3, 2, 4, st.pants);
    g.rect(legRx - 1, hipY + 2, 5, 6, st.pants);
    g.rect(legRx, hipY + 3, 2, 4, st.pantsL);
    drawBoot(legLx - 1, 30, 6, 3, false);
    drawBoot(legRx - 1, 30, 6, 3, true);
  } else if (isNina) {
    // Pantaloni cargo mimetici con ginocchiere scure
    g.rect(legLx, hipY + 2, 4, 6, st.pantsD);
    g.rect(legRx, hipY + 2, 4, 6, st.pants);
    // Macchie camo
    g.set(legLx + 1, hipY + 3, st.pantsL);
    g.set(legRx + 1, hipY + 2, st.pantsL);
    g.set(legRx + 2, hipY + 5, st.pantsD);
    // Ginocchiere grigio scuro
    g.rect(legLx + 1, hipY + 4, 3, 2, st.accent);
    g.rect(legRx + 1, hipY + 4, 3, 2, st.accent);
    g.set(legRx + 2, hipY + 4, '#6A707C');
    drawBoot(legLx - 1, 30, 5, 3, false);
    drawBoot(legRx, 30, 5, 3, true);
  } else {
    // Pantaloncini + gambe atletiche (Bruno, Dante, Rocco, Kira, Zara, Vex)
    g.rect(legLx, hipY + 2, legW, 4, st.pantsD);
    g.rect(legRx, hipY + 2, legW, 4, st.pants);
    g.hline(legRx + 1, hipY + 2, legW - 2, st.pantsL);

    if (isDante) {
      // Striscia rossa laterale sui pantaloncini di Dante
      g.hline(legLx, hipY + 4, legW, st.accent);
      g.hline(legRx, hipY + 4, legW, st.accent);
    }

    // Polpacci nudi
    g.rect(legLx + 1, hipY + 5, legW - 1, 3, st.skinD);
    g.rect(legRx, hipY + 5, legW - 1, 3, st.skin);
    g.vline(legRx + 1, hipY + 5, 2, st.skinL);

    if (isRocco) {
      // Calzettoni da calcio rossi
      g.rect(legLx + 1, hipY + 6, legW - 1, 2, '#D92323');
      g.rect(legRx, hipY + 6, legW - 1, 2, '#E63232');
      g.set(legRx + 1, hipY + 6, WHITE);
    } else if (isKira) {
      // Ginocchiera/fascia sportiva su Kira
      g.rect(legRx, hipY + 5, 3, 2, st.pants);
    }

    drawBoot(legLx - 1, 30, legW + 2, 3, false);
    drawBoot(legRx, 30, legW + 2, 3, true);
  }
}

function drawTorsoAndArms(
  g: PixelCanvasGrid,
  st: CharacterStyle,
  pose: MetalSlugPose,
  bobY: number,
  chestY: number,
  leanX: number
): void {
  const ty = 15 + bobY + chestY;
  const isBulky = st.build === 'bulky';
  const isAgile = st.build === 'agile';
  const tx = (isBulky ? 10 : isAgile ? 12 : 11) + leanX;
  const tw = isBulky ? 13 : isAgile ? 9 : 11;
  const th = isAgile ? 7 : 8;

  // 1. Braccio posteriore (lato destro / avanzato in guardia)
  const drawFrontArm = () => {
    const ax = tx + tw - 1;
    if (pose === 'win') {
      g.rect(ax, ty - 5, 3, 7, st.skin);
      g.vline(ax + 1, ty - 5, 5, st.skinL);
      return;
    }
    if (pose === 'kick1') {
      // Braccio gettato in equilibrio
      g.rect(ax - 1, ty + 1, 5, 3, st.skin);
      g.hline(ax, ty + 1, 3, st.skinL);
      return;
    }
    if (st.id === 3) {
      // BRUNO: braccio massiccio muscoloso con manica grigia strappata e polsino scuro
      g.rect(ax - 1, ty, 4, 3, st.accent);
      g.rect(ax, ty + 2, 5, 5, st.skin);
      g.rect(ax + 1, ty + 2, 3, 3, st.skinL);
      g.rect(ax, ty + 6, 5, 2, st.pants); // Polsino scuro
      g.rect(ax, ty + 8, 4, 2, st.skinD); // Pugno robusto
    } else if (st.id === 4) {
      // DANTE: manica verde oliva con striscia rossa e pugno chiuso in guardia
      g.rect(ax - 1, ty + 1, 4, 4, st.top);
      g.hline(ax, ty + 1, 3, st.accent); // Dettaglio rosso sulla spalla
      g.rect(ax + 2, ty + 3, 4, 3, st.skin);
      g.set(ax + 3, ty + 3, st.skinL);
    } else if (st.id === 5) {
      // NINA: braccio snello con guanto tattico scuro alzato in guardia
      g.rect(ax, ty + 1, 4, 3, st.skin);
      g.rect(ax + 3, ty, 3, 3, st.accent); // Guanto senza dita
      g.set(ax + 4, ty, '#6B707A');
    } else if (st.id === 1) {
      // TITO: braccio rilassato lungo il fianco / in tasca
      g.rect(ax - 1, ty + 1, 3, 3, st.topD);
      g.rect(ax - 1, ty + 4, 3, 4, st.skinD);
    } else if (st.id === 0) {
      // ROCCO: manica biancorossa + pugno energico in avanti
      g.rect(ax - 1, ty + 1, 3, 3, st.top);
      g.set(ax, ty + 1, WHITE);
      g.rect(ax + 1, ty + 3, 4, 3, st.skin);
      g.set(ax + 2, ty + 3, st.skinL);
    } else {
      // KIRA / altri: braccio agile in guardia
      g.rect(ax, ty + 1, 4, 3, st.skin);
      g.rect(ax + 3, ty + 1, 2, 2, st.skinL);
    }
  };

  drawFrontArm();

  // 2. Torso specifico per personaggio
  g.rect(tx, ty, tw, th, st.top);
  g.hline(tx + 1, ty, tw - 2, st.topL);
  g.hline(tx, ty + th - 1, tw, st.topD);

  if (st.id === 3) {
    // BRUNO: Gilet imbottito blu a trapunte orizzontali con zip centrale!
    g.hline(tx + 1, ty + 2, tw - 2, st.topD);
    g.hline(tx + 1, ty + 3, tw - 2, st.topL);
    g.hline(tx + 1, ty + 5, tw - 2, st.topD);
    g.hline(tx + 1, ty + 6, tw - 2, st.topL);
    // Cerniera centrale grigia
    g.vline(tx + 7, ty, th, st.accentD);
    g.set(tx + 7, ty + 1, st.accent);
    g.set(tx + 7, ty + 4, st.accent);
  } else if (st.id === 4) {
    // DANTE: Giacca verde oliva con collo, zip chiara e bande rosse
    g.vline(tx + 6, ty + 1, th - 1, '#C5C2A8');
    g.hline(tx, ty + 1, 3, st.accent);
    g.hline(tx + tw - 3, ty + 1, 3, st.accent);
    g.hline(tx + 1, ty + th - 1, tw - 2, st.topD);
  } else if (st.id === 5 || st.id === 2) {
    // NINA & KIRA: Top tattico/sportivo beige sagomato con leggero ombelico visibile sotto
    g.rect(tx, ty + th - 2, tw, 2, st.skin);
    g.hline(tx + 1, ty + th - 1, tw - 2, st.skinD);
    g.hline(tx + 1, ty + 1, tw - 2, st.topL);
    g.hline(tx, ty + th - 3, tw, st.topD);
    if (st.id === 5) {
      // Taschino/cucitura tattica
      g.rect(tx + 2, ty + 2, 2, 2, st.topD);
      g.rect(tx + 5, ty + 2, 2, 2, st.topD);
    }
  } else if (st.id === 0) {
    // ROCCO: Maglia da calcio biancorossa a strisce diagonali / colletto bianco!
    g.hline(tx + 2, ty, tw - 4, WHITE); // Colletto bianco
    g.rect(tx + 2, ty + 2, 2, 4, WHITE);
    g.rect(tx + 6, ty + 1, 2, 5, WHITE);
    g.set(tx + 4, ty + 3, WHITE);
    g.set(tx + 5, ty + 4, WHITE);
  } else if (st.id === 1) {
    // TITO: Maglia giallo oro con strisce verticali ocra scuro & scollo a V
    g.vline(tx + 2, ty + 1, th - 2, st.topD);
    g.vline(tx + 5, ty + 1, th - 2, st.topD);
    g.vline(tx + 8, ty + 1, th - 2, st.topD);
    g.rect(tx + 4, ty, 3, 2, st.skin); // Scollo rilassato
  }

  // 3. Braccio vicino (in primo piano, sinistra del torso)
  const bx = tx - 2;
  if (pose === 'win') {
    g.rect(bx, ty - 5, 3, 7, st.skin);
    g.vline(bx + 1, ty - 5, 5, st.skinL);
  } else if (pose === 'kick1') {
    // Braccio gettato indietro per lo slancio del calcio
    g.rect(bx - 3, ty + 1, 6, 3, st.skin);
    g.hline(bx - 2, ty + 1, 4, st.skinL);
    if (st.id === 4) g.rect(bx - 1, ty + 1, 3, 3, st.top);
    if (st.id === 3) g.rect(bx - 3, ty + 1, 2, 3, st.pants);
  } else if (st.id === 3) {
    // BRUNO: bicipite enorme con manica strappata grigia e polsino
    g.rect(bx - 1, ty, 5, 3, st.accent);
    g.hline(bx, ty, 3, WHITE);
    g.rect(bx - 2, ty + 2, 5, 5, st.skin);
    g.rect(bx - 1, ty + 2, 3, 3, st.skinL);
    g.rect(bx - 2, ty + 6, 5, 2, st.pants);
    g.rect(bx - 2, ty + 8, 4, 2, st.skin);
  } else if (st.id === 4) {
    // DANTE: manica oliva con riga rossa + braccio piegato pronto alla carica
    g.rect(bx - 1, ty + 1, 4, 4, st.top);
    g.hline(bx, ty + 1, 3, st.accent);
    g.rect(bx, ty + 4, 5, 3, st.skin);
    g.hline(bx + 1, ty + 4, 3, st.skinL);
  } else if (st.id === 5) {
    // NINA: braccio agile con guanto tattico
    g.rect(bx, ty + 1, 3, 4, st.skin);
    g.vline(bx + 1, ty + 1, 3, st.skinL);
    g.rect(bx + 1, ty + 4, 4, 3, st.accent);
    g.set(bx + 2, ty + 4, '#6B707A');
  } else if (st.id === 1) {
    // TITO: braccio rilassato con mano vicina alla tasca
    g.rect(bx, ty + 1, 3, 3, st.top);
    g.rect(bx, ty + 4, 3, 5, st.skin);
    g.vline(bx + 1, ty + 4, 3, st.skinL);
  } else if (st.id === 0) {
    // ROCCO: manica rossa/bianca + pugno piegato grintoso
    g.rect(bx - 1, ty + 1, 4, 3, st.top);
    g.hline(bx, ty + 1, 3, WHITE);
    g.rect(bx, ty + 4, 4, 3, st.skin);
    g.set(bx + 1, ty + 4, st.skinL);
  } else {
    // KIRA / altri
    g.rect(bx, ty + 1, 3, 4, st.skin);
    g.rect(bx + 1, ty + 4, 3, 2, st.skinL);
  }
}

function drawHeadAndFace(
  g: PixelCanvasGrid,
  st: CharacterStyle,
  pose: MetalSlugPose,
  bobY: number,
  headShiftX: number
): void {
  const hx = 12 + headShiftX;
  const hy = 6 + bobY;
  const singed = pose === 'hurt';
  const skinL = singed ? '#99827A' : st.skinL;
  const skin = singed ? '#6D5852' : st.skin;
  const skinD = singed ? '#443531' : st.skinD;

  // Dimensione testa espressiva Neo Geo (leggermente più larga per Bruno)
  const hw = st.id === 3 ? 10 : 9;
  const hh = 8;

  // Base testa + ombreggiatura plastica a 3 toni
  g.rect(hx, hy + 1, hw, hh, skin);
  g.rect(hx + 1, hy + 1, hw - 3, 4, skinL);
  g.hline(hx, hy + hh, hw, skinD);
  g.vline(hx, hy + 2, hh - 1, skinD);
  // Orecchio
  g.rect(hx - 1, hy + 4, 2, 3, skinD);
  g.set(hx, hy + 4, skin);

  // Espressione facciale dedicata per personaggio
  if (singed) {
    // Occhi storditi X_X quando colpito
    g.set(hx + 4, hy + 4, WHITE);
    g.set(hx + 5, hy + 5, WHITE);
    g.set(hx + 7, hy + 4, WHITE);
    g.set(hx + 8, hy + 5, WHITE);
    g.rect(hx + 5, hy + 7, 3, 1, OUTLINE);
  } else if (st.id === 3) {
    // BRUNO: espressione seria da difensore (sopracciglia spesse, occhi decisi, mascella squadrata)
    g.hline(hx + 3, hy + 3, 6, '#5A3520'); // Sopracciglione severo
    g.set(hx + 4, hy + 4, WHITE);
    g.set(hx + 5, hy + 4, OUTLINE);
    g.set(hx + 7, hy + 4, WHITE);
    g.set(hx + 8, hy + 4, OUTLINE);
    g.rect(hx + 6, hy + 5, 1, 1, skinD); // Naso robusto
    g.hline(hx + 4, hy + 7, 4, '#5E3220'); // Bocca seria/determinata
  } else if (st.id === 4) {
    // DANTE: espressione grintosa, denti stretti e basette
    g.rect(hx + 1, hy + 4, 2, 3, st.hair); // Basette
    g.hline(hx + 4, hy + 3, 5, st.hairD); // Sopracciglia aggrottate
    g.set(hx + 4, hy + 4, WHITE);
    g.set(hx + 5, hy + 4, OUTLINE);
    g.set(hx + 7, hy + 4, WHITE);
    g.set(hx + 8, hy + 4, OUTLINE);
    // Denti stretti bianchi brillanti
    g.rect(hx + 4, hy + 6, 4, 2, WHITE);
    g.set(hx + 5, hy + 6, '#C8B9A6');
    g.set(hx + 7, hy + 6, '#C8B9A6');
  } else if (st.id === 5) {
    // NINA: sguardo sicuro e sorriso agile
    g.set(hx + 4, hy + 4, WHITE);
    g.set(hx + 5, hy + 4, OUTLINE);
    g.set(hx + 7, hy + 4, WHITE);
    g.set(hx + 8, hy + 4, OUTLINE);
    g.set(hx + 4, hy + 3, st.hairD);
    g.set(hx + 7, hy + 3, st.hairD);
    g.hline(hx + 5, hy + 7, 3, '#9E4B3B');
    g.set(hx + 7, hy + 6, '#9E4B3B');
  } else if (st.id === 0) {
    // ROCCO: sorriso energico spalancato e occhi vivaci!
    g.set(hx + 4, hy + 4, WHITE);
    g.set(hx + 5, hy + 4, OUTLINE);
    g.set(hx + 7, hy + 4, WHITE);
    g.set(hx + 8, hy + 4, OUTLINE);
    g.rect(hx + 4, hy + 6, 4, 2, WHITE); // Gran sorriso bianco
    g.hline(hx + 4, hy + 8, 4, '#9E3828');
  } else if (st.id === 1) {
    // TITO: occhiali da sole scuri con riflesso + mezzo sorriso rilassato!
    g.rect(hx + 3, hy + 3, 7, 3, '#101521');
    g.hline(hx + 4, hy + 3, 2, '#7CE8FF'); // Riflesso lente sx
    g.set(hx + 8, hy + 3, '#7CE8FF'); // Riflesso lente dx
    g.hline(hx + 5, hy + 7, 3, '#6B4226'); // Mezzo sorriso sicuro
  } else if (st.id === 2) {
    // KIRA: occhi determinati, guance rosee e sorriso sportivo!
    g.set(hx + 4, hy + 4, WHITE);
    g.set(hx + 5, hy + 4, OUTLINE);
    g.set(hx + 7, hy + 4, WHITE);
    g.set(hx + 8, hy + 4, OUTLINE);
    g.set(hx + 3, hy + 6, '#F27D7D'); // Guancia rosea
    g.set(hx + 8, hy + 6, '#F27D7D');
    g.hline(hx + 5, hy + 7, 3, pose === 'kick1' ? WHITE : '#B54A4A');
  } else {
    // ZARA / VEX
    g.set(hx + 4, hy + 4, WHITE);
    g.set(hx + 5, hy + 4, OUTLINE);
    g.set(hx + 7, hy + 4, WHITE);
    g.set(hx + 8, hy + 4, OUTLINE);
    g.hline(hx + 5, hy + 7, 3, '#7A3B2E');
    if (st.id === 7) {
      g.rect(hx + 3, hy + 3, 7, 3, '#101521');
      g.set(hx + 4, hy + 3, '#7CE8FF');
      g.set(hx + 8, hy + 3, '#7CE8FF');
    }
  }

  // Capelli & Copricapo iconici (fedeli 1:1 alla scheda Metal Slug allegata!)
  const flutter = pose === 'idle1' || pose === 'run0' || pose === 'kick1' ? -1 : 0;

  switch (st.id) {
    case 3: {
      // BRUNO: Berretto invernale blu con fascia bianca morbida, paraorecchie e pompon bianco!
      g.rect(hx - 1, hy - 2, hw + 2, 4, st.top);
      g.hline(hx + 1, hy - 2, hw - 2, st.topL);
      // Pompon bianco in cima
      g.rect(hx + 2, hy - 5, 4, 3, WHITE);
      g.hline(hx + 3, hy - 5, 2, '#FFFFFF');
      g.hline(hx + 2, hy - 3, 4, st.accentD);
      // Bordo pelliccia bianco frontale
      g.rect(hx, hy + 1, hw, 2, st.accent);
      g.hline(hx + 1, hy + 1, hw - 2, WHITE);
      // Paraorecchie blu che scendono sul lato
      g.rect(hx - 2, hy + 1, 3, 5, st.topD);
      g.vline(hx - 1, hy + 1, 4, st.top);
      break;
    }
    case 4: {
      // DANTE: Capelli castani dritti/sparati + fascia rossa con 2 lembi svolazzanti!
      g.rect(hx - 1, hy - 2, hw + 1, 4, st.hair);
      // Ciuffi dritti appuntiti
      g.rect(hx + 1, hy - 4, 3, 2, st.hairL);
      g.rect(hx + 5, hy - 4, 3, 2, st.hairL);
      g.set(hx + 8, hy - 3, st.hair);
      // Fascia rossa stretta sulla fronte
      g.rect(hx - 1, hy + 1, hw + 1, 2, st.accent);
      g.hline(hx + 1, hy + 1, hw - 2, '#FF5C52');
      // Due lembi svolazzanti dietro la testa (animati!)
      g.rect(hx - 5, hy + flutter, 4, 2, st.accent);
      g.rect(hx - 7, hy + 1 + flutter, 3, 1, st.accentD);
      g.rect(hx - 4, hy + 2 - flutter, 4, 2, st.accentD);
      g.rect(hx - 6, hy + 3 - flutter, 3, 1, st.accent);
      break;
    }
    case 5: {
      // NINA: Grande coda di cavallo castana volumetrica + frangia morbida!
      g.rect(hx - 1, hy - 2, hw + 1, 4, st.hair);
      g.hline(hx + 1, hy - 2, hw - 2, st.hairL);
      // Frangia laterale
      g.rect(hx + hw - 2, hy + 1, 3, 3, st.hair);
      g.set(hx + hw - 1, hy + 1, st.hairL);
      // Elastico coda
      g.rect(hx - 2, hy - 1, 2, 2, '#3D2618');
      // Coda di cavallo voluminosa e ricurva dietro (rimbalza con flutter!)
      g.rect(hx - 6, hy - 3 + flutter, 5, 5, st.hair);
      g.rect(hx - 5, hy - 3 + flutter, 3, 2, st.hairL);
      g.rect(hx - 7, hy + 1 + flutter, 4, 5, st.hairD);
      g.rect(hx - 6, hy + 1 + flutter, 2, 3, st.hair);
      break;
    }
    case 0: {
      // ROCCO: Cappellino rosso da baseball con stemma bianco, visiera e ciuffi castani!
      g.rect(hx - 1, hy - 3, hw + 1, 5, st.top);
      g.hline(hx + 1, hy - 3, hw - 2, st.topL);
      // Pannello/logo bianco sul davanti del cappellino
      g.rect(hx + 4, hy - 2, 3, 3, WHITE);
      // Visiera rossa sporgente
      g.rect(hx - 4, hy + 1, 5, 2, st.topD);
      g.hline(hx - 3, hy + 1, 4, st.top);
      // Ciuffi castani che escono sotto il cappello
      g.rect(hx + 1, hy + 2, 3, 2, st.hair);
      g.set(hx + 2, hy + 2, st.hairL);
      g.set(hx + 7, hy + 2, st.hair);
      break;
    }
    case 1: {
      // TITO: Capelli neri folti e spettinati stile anime/arcade!
      g.rect(hx - 2, hy - 3, hw + 3, 5, st.hair);
      g.rect(hx, hy - 4, 4, 2, st.hairL);
      g.rect(hx + 5, hy - 4, 4, 2, st.hair);
      g.set(hx + 9, hy - 2, st.hairL);
      g.set(hx - 3, hy - 1, st.hairD);
      g.rect(hx - 2, hy + 1, 3, 4, st.hairD);
      g.hline(hx + 1, hy - 2, 5, st.hairL);
      break;
    }
    case 2: {
      // KIRA: Capelli biondo oro voluminosi e stratificati + fascia oliva con lembi dietro!
      g.rect(hx - 2, hy - 3, hw + 3, 5, st.hair);
      g.hline(hx, hy - 3, hw - 1, st.hairL);
      g.hline(hx + 1, hy - 2, hw - 2, st.hairL);
      // Ciuffi biondi laterali/posteriori mossi e pieni
      g.rect(hx - 4, hy + 1, 4, 7, st.hair);
      g.vline(hx - 3, hy + 1, 5, st.hairL);
      g.rect(hx - 5, hy + 4 + flutter, 3, 4, st.hairD);
      g.rect(hx + hw - 1, hy + 1, 2, 4, st.hairD);
      // Fascia sportiva oliva sulla fronte + lembi svolazzanti
      g.rect(hx - 1, hy + 1, hw + 1, 2, st.accent);
      g.rect(hx - 6, hy + 1 + flutter, 5, 2, st.accent);
      g.rect(hx - 7, hy + 2 + flutter, 3, 1, st.accentD);
      break;
    }
    case 6: {
      // ZARA: Coda alta viola dinamica
      g.rect(hx - 1, hy - 2, hw + 1, 4, st.hair);
      g.hline(hx + 1, hy - 2, hw - 2, st.hairL);
      g.rect(hx - 6, hy - 2 + flutter, 5, 5, st.hair);
      g.rect(hx - 7, hy + 2 + flutter, 4, 4, st.hairD);
      break;
    }
    default: {
      // VEX: Berretto tattico con visiera in avanti
      g.rect(hx - 1, hy - 2, hw + 1, 4, st.hair);
      g.hline(hx + 1, hy - 2, hw - 2, st.hairL);
      g.rect(hx + 6, hy + 1, 6, 2, st.hairD);
      break;
    }
  }
}

function buildGridForCharacter(preset: CharacterPreset, pose: MetalSlugPose): PixelCanvasGrid {
  const g = new PixelCanvasGrid(CHARACTER_SPRITE_WIDTH, CHARACTER_SPRITE_HEIGHT);
  const st = CHARACTER_STYLES[preset.id % CHARACTER_PRESETS.length] ?? CHARACTER_STYLES[0];
  const { bobY, chestY, headShiftX, leanX } = getPoseMetrics(pose);

  // Ordine z-layer: gambe -> torso & braccia -> testa & copricapo
  drawLegs(g, st, pose, bobY);
  drawTorsoAndArms(g, st, pose, bobY, chestY, leanX);
  drawHeadAndFace(g, st, pose, bobY, headShiftX);

  // Contorno scuro netto 1px stile Neo Geo / Metal Slug
  g.applyOutline(OUTLINE);

  // Stelline comiche di stordimento (dopo l'outline per risaltare nitide)
  if (pose === 'hurt') {
    g.rect(9, 4, 2, 2, '#FFD23F');
    g.rect(25, 3, 2, 2, '#FF5A1F');
    g.set(18, 2, WHITE);
  }

  return g;
}

/**
 * Costruisce uno sprite pixel-art di energia d'impatto al piede (scintille verdi stile Kira o fuoco arancione).
 */
export function buildKickEnergySprite(colorTheme: 'green' | 'orange'): HTMLCanvasElement {
  const g = new PixelCanvasGrid(18, 24);
  const core = colorTheme === 'green' ? '#F2FF9C' : '#FFF4B8';
  const mid = colorTheme === 'green' ? '#5CFF52' : '#FFD23F';
  const outer = colorTheme === 'green' ? '#1EB838' : '#FF5A1F';
  const tip = colorTheme === 'green' ? '#0D6B22' : '#B82514';

  // Fiammata pixelata a mezzaluna attorno al punto d'impatto del piede
  const pixels: Array<[number, number, string]> = [
    // Nucleo luminoso
    [4, 10, core], [5, 10, core], [6, 10, core],
    [4, 11, core], [5, 11, core], [6, 11, core], [7, 11, core],
    [5, 12, core], [6, 12, core], [7, 12, core],
    [5, 13, core], [6, 13, core],
    // Lingue di energia intermedie
    [6, 6, mid], [7, 7, mid], [8, 8, mid], [7, 8, mid], [7, 9, mid], [8, 9, mid],
    [8, 10, mid], [9, 10, mid], [9, 11, mid], [8, 11, mid], [8, 12, mid], [9, 12, mid],
    [8, 13, mid], [7, 13, mid], [7, 14, mid], [8, 14, mid], [7, 15, mid], [6, 16, mid],
    [10, 8, mid], [11, 9, mid], [11, 11, mid], [10, 13, mid], [9, 15, mid],
    // Lingue esterne frastagliate
    [7, 3, outer], [8, 4, outer], [8, 5, outer], [9, 6, outer], [10, 7, outer],
    [12, 6, outer], [12, 7, outer], [11, 8, outer], [13, 9, outer], [12, 10, outer],
    [13, 11, outer], [12, 12, outer], [11, 14, outer], [10, 16, outer], [9, 17, outer],
    [7, 17, outer], [6, 18, outer], [5, 19, outer], [4, 20, outer],
    // Scintille pixel staccate
    [10, 2, mid], [14, 5, outer], [15, 10, mid], [14, 15, outer], [8, 20, mid],
    [3, 6, tip], [11, 4, tip], [14, 13, tip], [6, 21, tip],
  ];

  for (const [x, y, col] of pixels) {
    g.set(x, y, col);
  }
  return g.toCanvas();
}

export interface BakedCharacterSet {
  normal: HTMLCanvasElement;
  flashWhite: HTMLCanvasElement;
  flashRed: HTMLCanvasElement;
}

export function bakeMetalSlugCharacter(
  preset: CharacterPreset,
  pose: MetalSlugPose
): BakedCharacterSet {
  const grid = buildGridForCharacter(preset, pose);
  return {
    normal: grid.toCanvas(),
    flashWhite: grid.toSilhouetteCanvas('rgba(255, 255, 255, 0.88)'),
    flashRed: grid.toSilhouetteCanvas('rgba(255, 59, 92, 0.78)'),
  };
}

export const ALL_METAL_SLUG_POSES: readonly MetalSlugPose[] = [
  'idle0',
  'idle1',
  'idle2',
  'run0',
  'run1',
  'run2',
  'kick0',
  'kick1',
  'hurt',
  'win',
];
