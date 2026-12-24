/* ------------------------------------------------------------------ */
/* Referencia pura del muestreo y la geometría de la trama.            */
/*                                                                     */
/* Los shaders GLSL/WGSL replican exactamente estas operaciones. Este  */
/* módulo existe para poder verificarlas en Node sin GPU: coherencia   */
/* por celda, fase/ángulo, continuidad entre tiles y respuesta tonal.  */
/* ------------------------------------------------------------------ */

import {
  DIAMOND_CLIP_START,
  DIAMOND_COMPENSATION_A,
  DIAMOND_COMPENSATION_B,
  DOT_RADIUS_SCALE,
  ELLIPSE_CLIP_START,
  ELLIPSE_COMPENSATION_A,
  ELLIPSE_COMPENSATION_B,
  HIGHLIGHT_FADE,
  ROUND_CLIP_START,
  ROUND_COMPENSATION_A,
  ROUND_COMPENSATION_B,
  SHAPE_CORNER_DIST,
  SOLID_START,
  bayerMatrix,
  type BayerSize,
  type DotShape,
} from "@/lib/halftone/types";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(edge1 - edge0, 1e-9));
  return t * t * (3 - 2 * t);
}

/** Convierte la fila GL (abajo→arriba) a fila de imagen (arriba→abajo). */
export function glPixelToTopDown(y: number, resolutionY: number): number {
  return resolutionY - y;
}

export type CellSample = {
  cellX: number;
  cellY: number;
  /** Posición del fragmento dentro de la celda, en [-0.5, 0.5]. */
  fx: number;
  fy: number;
  /** Centro de la celda en coordenadas de imagen (arriba→abajo). */
  centerX: number;
  centerY: number;
};

/**
 * Celda de trama para un punto en coordenadas de imagen (arriba→abajo).
 * La rejilla se rota alrededor del origen de la imagen, igual que en los
 * shaders, de modo que ambos backends comparten ángulo y fase.
 */
export function cellAt(
  x: number,
  y: number,
  cellSize: number,
  angleRadians: number
): CellSample {
  const c = Math.cos(angleRadians);
  const s = Math.sin(angleRadians);
  const pX = c * x - s * y;
  const pY = s * x + c * y;

  const cellX = Math.floor(pX / cellSize);
  const cellY = Math.floor(pY / cellSize);

  const centerPX = (cellX + 0.5) * cellSize;
  const centerPY = (cellY + 0.5) * cellSize;

  return {
    cellX,
    cellY,
    fx: pX / cellSize - cellX - 0.5,
    fy: pY / cellSize - cellY - 0.5,
    centerX: c * centerPX + s * centerPY,
    centerY: -s * centerPX + c * centerPY,
  };
}

/** Distancia normalizada al centro de la celda según la forma. */
export function shapeDistance(shape: DotShape, fx: number, fy: number): number {
  switch (shape) {
    case "ellipse":
      return Math.hypot(fx * 2, fy * 3.64);
    case "diamond":
      return (Math.abs(fx) + Math.abs(fy)) * Math.SQRT2;
    case "line":
      return Math.abs(fy);
    case "round":
    default:
      return Math.hypot(fx * 2, fy * 2);
  }
}

export function coverageFromLuminance(
  luminance: number,
  settings: {
    gamma: number;
    contrast: number;
    minThreshold: number;
    invert: boolean;
  }
): number {
  let ink = Math.pow(clamp01(luminance), settings.gamma);
  ink = 0.5 + (ink - 0.5) * (1 + settings.contrast / 100);
  ink = clamp01(ink);
  if (settings.invert) ink = 1 - ink;

  let coverage = 1 - ink;
  coverage =
    (coverage - settings.minThreshold / 100) /
    Math.max(1 - settings.minThreshold / 100, 1e-4);
  return clamp01(coverage);
}

/** Radio (en unidades de dist) del punto para una cobertura dada. */
export function dotRadius(shape: DotShape, coverage: number, edge: number): number {
  let base = DOT_RADIUS_SCALE[shape] * Math.sqrt(coverage);

  // El redondo, la elipse y el diamante se recortan contra la celda al
  // crecer; se compensa el radio para conservar la cobertura efectiva.
  if (shape === "round" && coverage > ROUND_CLIP_START) {
    const x = coverage - ROUND_CLIP_START;
    base =
      1 + ROUND_COMPENSATION_A * x + ROUND_COMPENSATION_B * x * x;
  } else if (shape === "ellipse" && coverage > ELLIPSE_CLIP_START) {
    const x = coverage - ELLIPSE_CLIP_START;
    base =
      1 + ELLIPSE_COMPENSATION_A * x + ELLIPSE_COMPENSATION_B * x * x;
  } else if (shape === "diamond" && coverage > DIAMOND_CLIP_START) {
    const x = coverage - DIAMOND_CLIP_START;
    base =
      Math.SQRT1_2 +
      DIAMOND_COMPENSATION_A * x +
      DIAMOND_COMPENSATION_B * x * x;
  }

  const corner = SHAPE_CORNER_DIST[shape] + edge;
  return mix(base, corner, smoothstep(SOLID_START, 1, coverage));
}

/** Altura media de la banda para la forma línea. */
export function lineHalfHeight(coverage: number, edge: number): number {
  const base = 0.5 * coverage;
  return mix(base, 0.5 + edge, smoothstep(SOLID_START, 1, coverage));
}

/**
 * Alfa del punto en un fragmento concreto de la celda. La cobertura se
 * calcula una vez por celda (muestreo tonal por celda), así que este valor
 * solo varía por la geometría del fragmento.
 */
export function dotAlpha(
  shape: DotShape,
  coverage: number,
  fx: number,
  fy: number,
  cellSize: number,
  hardEdge = false
): number {
  const edge = 1.5 / Math.max(cellSize, 2);
  let alpha: number;

  if (shape === "line") {
    const hh = lineHalfHeight(coverage, edge);
    const band = Math.abs(fy);
    alpha = 1 - smoothstep(hh - edge, hh + edge, band);
  } else {
    const dist = shapeDistance(shape, fx, fy);
    const rr = dotRadius(shape, coverage, edge);
    alpha = 1 - smoothstep(rr - edge, rr + edge, dist);
  }

  // Sin puntos residuales en blancos: el punto se desvanece con la cobertura.
  alpha *= smoothstep(0, HIGHLIGHT_FADE, coverage);

  if (hardEdge) alpha = alpha >= 0.5 ? 1 : 0;
  return clamp01(alpha);
}

/**
 * Cobertura efectiva de una celda completa (media de alfa), muestreada en
 * subpíxeles. Sirve para verificar la respuesta tonal del algoritmo.
 */
export function dotArea(
  shape: DotShape,
  coverage: number,
  cellSize: number,
  steps = 256,
  hardEdge = false
): number {
  let sum = 0;
  for (let j = 0; j < steps; j++) {
    const fy = (j + 0.5) / steps - 0.5;
    for (let i = 0; i < steps; i++) {
      const fx = (i + 0.5) / steps - 0.5;
      sum += dotAlpha(shape, coverage, fx, fy, cellSize, hardEdge);
    }
  }
  return sum / (steps * steps);
}
/** Umbral Bayer normalizado en (0, 1) para el píxel (x, y). */
export function bayerThreshold(x: number, y: number, size: BayerSize): number {
  const m = bayerMatrix(size);
  const px = ((x % size) + size) % size;
  const py = ((y % size) + size) % size;
  return (m[py][px] + 0.5) / (size * size);
}

/** Alfa Bayer: tinta si la cobertura supera el umbral del píxel. */
export function bayerAlpha(
  coverage: number,
  x: number,
  y: number,
  size: BayerSize
): number {
  return coverage > bayerThreshold(x, y, size) ? 1 : 0;
}

/** Cobertura efectiva de una tesela Bayer completa para un tono dado. */
export function bayerCoverage(coverage: number, size: BayerSize): number {
  let ink = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      ink += bayerAlpha(coverage, x, y, size);
    }
  }
  return ink / (size * size);
};

