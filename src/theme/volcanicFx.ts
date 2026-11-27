/**
 * Effetti vulcanici 16-bit deterministici allineati alle coordinate esatte
 * dell'artwork arena `image_157a4ecc.png` (1376x768):
 * - Colate di lava sui pendii dei 4 vulcani, cascata lavica sulla scogliera destra
 *   e crepe magmatiche a terra attorno all'anello d'ossidiana.
 * - Fulmini vulcanici biforcuti sopra i crateri con lampo atmosferico.
 */

export interface ImgPoint {
  x: number;
  y: number;
}

export interface LavaStreamDef {
  id: string;
  kind: 'slope' | 'waterfall' | 'fissure';
  points: ReadonlyArray<ImgPoint>;
  width: number;
  speed: number; // cicli/secondo lungo il tracciato
  pulseCount: number;
  phaseOffset: number;
}

export interface LightningAnchorDef {
  id: string;
  start: ImgPoint;
  end: ImgPoint;
  cycleSec: number;
  phaseOffsetSec: number;
  flashDurationSec: number;
  jagAmplitude: number;
  segments: number;
  branchSegment: number;
  branchDir: -1 | 1;
}

export interface LightningStrikeState {
  active: boolean;
  /** 0..1 intensità principale del fulmine (con doppio guizzo realistico) */
  intensity: number;
  /** 0..1 bagliore soffuso sulle nuvole vulcaniche */
  skyFlashAlpha: number;
  /** seed deterministico per la forma a zig-zag di questo specifico lampo */
  strikeSeed: number;
}

/**
 * Tracciati esatti (in coordinate immagine 1376x768) delle colate di lava
 * visibili su image_157a4ecc.png.
 */
export const LAVA_FLOW_STREAMS: ReadonlyArray<LavaStreamDef> = [
  // 1. Cascata di lava sulla scogliera destra (accanto al pontile in legno)
  {
    id: 'right-cliff-waterfall',
    kind: 'waterfall',
    points: [
      { x: 1272, y: 215 },
      { x: 1255, y: 234 },
      { x: 1246, y: 266 },
      { x: 1243, y: 302 },
      { x: 1241, y: 334 },
    ],
    width: 16,
    speed: 0.72,
    pulseCount: 5,
    phaseOffset: 0.0,
  },
  // 2. Vulcano sinistro esterno — colata frontale sinistra e destra
  {
    id: 'volcano-left-a',
    kind: 'slope',
    points: [
      { x: 205, y: 86 },
      { x: 185, y: 124 },
      { x: 165, y: 160 },
      { x: 142, y: 194 },
    ],
    width: 5.5,
    speed: 0.24,
    pulseCount: 3,
    phaseOffset: 0.12,
  },
  {
    id: 'volcano-left-b',
    kind: 'slope',
    points: [
      { x: 222, y: 92 },
      { x: 202, y: 142 },
      { x: 186, y: 186 },
      { x: 184, y: 236 },
      { x: 198, y: 282 },
    ],
    width: 6.5,
    speed: 0.22,
    pulseCount: 4,
    phaseOffset: 0.45,
  },
  // 3. Vulcano centro-sinistro — colata verso il centro
  {
    id: 'volcano-mid-left',
    kind: 'slope',
    points: [
      { x: 378, y: 66 },
      { x: 394, y: 102 },
      { x: 424, y: 138 },
      { x: 452, y: 168 },
    ],
    width: 5.0,
    speed: 0.26,
    pulseCount: 3,
    phaseOffset: 0.28,
  },
  // 4. Vulcano centro-destro — due rigagnoli di magma
  {
    id: 'volcano-mid-right-a',
    kind: 'slope',
    points: [
      { x: 974, y: 68 },
      { x: 954, y: 106 },
      { x: 930, y: 142 },
      { x: 908, y: 170 },
    ],
    width: 5.0,
    speed: 0.25,
    pulseCount: 3,
    phaseOffset: 0.63,
  },
  {
    id: 'volcano-mid-right-b',
    kind: 'slope',
    points: [
      { x: 996, y: 74 },
      { x: 1018, y: 112 },
      { x: 1044, y: 152 },
    ],
    width: 4.5,
    speed: 0.28,
    pulseCount: 2,
    phaseOffset: 0.81,
  },
  // 5. Vulcano destro esterno — colata principale che scende fino alla cascata
  {
    id: 'volcano-right-a',
    kind: 'slope',
    points: [
      { x: 1184, y: 86 },
      { x: 1166, y: 128 },
      { x: 1146, y: 168 },
      { x: 1128, y: 204 },
    ],
    width: 5.5,
    speed: 0.23,
    pulseCount: 3,
    phaseOffset: 0.37,
  },
  {
    id: 'volcano-right-b',
    kind: 'slope',
    points: [
      { x: 1204, y: 88 },
      { x: 1226, y: 132 },
      { x: 1252, y: 174 },
      { x: 1272, y: 215 },
    ],
    width: 6.5,
    speed: 0.27,
    pulseCount: 4,
    phaseOffset: 0.08,
  },
  // 6. Crepe laviche a terra attorno all'anello d'ossidiana inferiore
  {
    id: 'ground-fissure-left',
    kind: 'fissure',
    points: [
      { x: 356, y: 582 },
      { x: 422, y: 604 },
      { x: 506, y: 626 },
      { x: 586, y: 642 },
    ],
    width: 6.0,
    speed: 0.32,
    pulseCount: 3,
    phaseOffset: 0.19,
  },
  {
    id: 'ground-fissure-center',
    kind: 'fissure',
    points: [
      { x: 684, y: 650 },
      { x: 678, y: 676 },
      { x: 675, y: 704 },
      { x: 686, y: 730 },
    ],
    width: 5.5,
    speed: 0.36,
    pulseCount: 3,
    phaseOffset: 0.54,
  },
  {
    id: 'ground-fissure-right',
    kind: 'fissure',
    points: [
      { x: 1022, y: 578 },
      { x: 960, y: 606 },
      { x: 882, y: 632 },
      { x: 786, y: 646 },
    ],
    width: 6.0,
    speed: 0.31,
    pulseCount: 3,
    phaseOffset: 0.72,
  },
];

/**
 * Ancoraggi dei fulmini vulcanici tra le nubi di cenere e i crateri.
 */
export const VOLCANIC_LIGHTNING_BOLTS: ReadonlyArray<LightningAnchorDef> = [
  {
    id: 'bolt-left-crater',
    start: { x: 316, y: -12 },
    end: { x: 352, y: 112 },
    cycleSec: 4.3,
    phaseOffsetSec: 0.6,
    flashDurationSec: 0.38,
    jagAmplitude: 18,
    segments: 7,
    branchSegment: 3,
    branchDir: -1,
  },
  {
    id: 'bolt-right-crater',
    start: { x: 1068, y: -12 },
    end: { x: 1032, y: 122 },
    cycleSec: 5.1,
    phaseOffsetSec: 2.3,
    flashDurationSec: 0.42,
    jagAmplitude: 20,
    segments: 8,
    branchSegment: 4,
    branchDir: 1,
  },
  {
    id: 'bolt-far-left',
    start: { x: 158, y: -10 },
    end: { x: 204, y: 94 },
    cycleSec: 6.7,
    phaseOffsetSec: 3.9,
    flashDurationSec: 0.34,
    jagAmplitude: 15,
    segments: 6,
    branchSegment: 2,
    branchDir: 1,
  },
  {
    id: 'bolt-far-right',
    start: { x: 1228, y: -10 },
    end: { x: 1188, y: 96 },
    cycleSec: 7.4,
    phaseOffsetSec: 1.4,
    flashDurationSec: 0.36,
    jagAmplitude: 16,
    segments: 6,
    branchSegment: 3,
    branchDir: -1,
  },
];

/**
 * Campiona un punto (e la tangente normalizzata) lungo una polilinea per t in [0, 1].
 */
export function samplePolyline(
  points: ReadonlyArray<ImgPoint>,
  t: number
): { x: number; y: number; tx: number; ty: number } {
  if (points.length === 0) {
    return { x: 0, y: 0, tx: 0, ty: 1 };
  }
  if (points.length === 1) {
    return { x: points[0].x, y: points[0].y, tx: 0, ty: 1 };
  }

  const clampedT = Math.max(0, Math.min(1, t));
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLens.push(len);
    totalLen += len;
  }

  if (totalLen <= 1e-6) {
    return { x: points[0].x, y: points[0].y, tx: 0, ty: 1 };
  }

  const targetDist = clampedT * totalLen;
  let accum = 0;
  for (let i = 0; i < segLens.length; i++) {
    const segLen = segLens[i];
    if (accum + segLen >= targetDist || i === segLens.length - 1) {
      const localT = segLen > 1e-6 ? Math.max(0, Math.min(1, (targetDist - accum) / segLen)) : 0;
      const a = points[i];
      const b = points[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const inv = segLen > 1e-6 ? 1 / segLen : 0;
      return {
        x: a.x + dx * localT,
        y: a.y + dy * localT,
        tx: dx * inv,
        ty: dy * inv,
      };
    }
    accum += segLen;
  }

  const last = points[points.length - 1];
  return { x: last.x, y: last.y, tx: 0, ty: 1 };
}

/**
 * Valuta lo stato deterministico di un fulmine vulcanico al tempo `timeSec`.
 * Simula un realistico doppio guizzo (lampo primario + richiamo secondario) senza
 * sfarfallii casuali incontrollati.
 */
export function evaluateLightningState(
  timeSec: number,
  bolt: LightningAnchorDef
): LightningStrikeState {
  const safeTime = Math.max(0, timeSec);
  const shifted = safeTime + bolt.phaseOffsetSec;
  const cycleIndex = Math.floor(shifted / bolt.cycleSec);
  const localTime = shifted - cycleIndex * bolt.cycleSec;

  if (localTime < 0 || localTime > bolt.flashDurationSec) {
    return {
      active: false,
      intensity: 0,
      skyFlashAlpha: 0,
      strikeSeed: cycleIndex,
    };
  }

  const u = localTime / bolt.flashDurationSec; // 0..1 dentro la finestra del fulmine
  // Doppio guizzo naturale: picco 1 a u=0.14, breve calo a u=0.45, picco 2 a u=0.62, coda morbida
  let intensity = 0;
  if (u < 0.36) {
    intensity = Math.sin((u / 0.36) * Math.PI);
  } else if (u < 0.48) {
    intensity = 0.18;
  } else {
    const u2 = (u - 0.48) / 0.52;
    intensity = Math.sin(u2 * Math.PI) * 0.85;
  }

  intensity = Math.max(0, Math.min(1, intensity));
  return {
    active: intensity > 0.04,
    intensity,
    skyFlashAlpha: intensity * 0.32,
    strikeSeed: cycleIndex * 31 + bolt.segments * 7,
  };
}

/**
 * Genera i vertici a zig-zag pixel-art di un fulmine vulcanico e della sua diramazione.
 */
export function buildLightningPolyline(
  bolt: LightningAnchorDef,
  strikeSeed: number
): { main: ImgPoint[]; branch: ImgPoint[] } {
  const main: ImgPoint[] = [];
  const dx = bolt.end.x - bolt.start.x;
  const dy = bolt.end.y - bolt.start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  for (let i = 0; i <= bolt.segments; i++) {
    const t = i / bolt.segments;
    const baseX = bolt.start.x + dx * t;
    const baseY = bolt.start.y + dy * t;
    if (i === 0 || i === bolt.segments) {
      main.push({ x: Math.round(baseX), y: Math.round(baseY) });
    } else {
      const h = Math.sin(strikeSeed * 1.73 + i * 4.19) * 0.65 + Math.cos(strikeSeed * 0.91 + i * 2.31) * 0.35;
      const offset = h * bolt.jagAmplitude;
      main.push({
        x: Math.round(baseX + nx * offset),
        y: Math.round(baseY + ny * offset),
      });
    }
  }

  const branchIdx = Math.max(1, Math.min(main.length - 2, bolt.branchSegment));
  const origin = main[branchIdx];
  const branch: ImgPoint[] = [origin];
  let bx = origin.x;
  let by = origin.y;
  for (let j = 1; j <= 3; j++) {
    const jitter = Math.sin(strikeSeed * 2.1 + j * 3.7) * 6;
    bx += bolt.branchDir * (12 + j * 4) + jitter;
    by += 14 + j * 5;
    branch.push({ x: Math.round(bx), y: Math.round(by) });
  }

  return { main, branch };
}
