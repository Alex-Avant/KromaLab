/* ------------------------------------------------------------------ */
/* Tipos y matemática pura del motor de semitonos.                     */
/* Sin dependencias de DOM/WebGL — testeable en Node.                  */
/* ------------------------------------------------------------------ */

/**
 * Escala del radio de cada forma para que el área del punto sea
 * aproximadamente proporcional a la cobertura de tinta. En coordenadas
 * de célula: círculo dist=length(f*2), elipse dist=length(f*(2,3.64)) y
 * diamante dist=(|x|+|y|)*sqrt(2).
 */
export const DOT_RADIUS_SCALE: Record<DotShape, number> = {
  round: 1.1283791670955126, // 2 / sqrt(pi)
  ellipse: 1.5222667215103918, // sqrt(2 * 3.64 / pi)
  diamond: 1,
  line: 1,
};

/**
 * Distancia al vértice de la celda para cada forma en unidades de `dist`.
 * Se usa para fusionar los puntos y cubrir la celda por completo cerca del
 * negro (si no, quedan agujeros transparentes en las esquinas).
 */
export const SHAPE_CORNER_DIST: Record<DotShape, number> = {
  round: Math.SQRT2,
  ellipse: Math.hypot(1, 1.82),
  diamond: Math.SQRT2,
  line: 0.5,
};

/** Cobertura desde la que los puntos se fusionan hacia el negro sólido. */
export const SOLID_START = 0.95;

/** Cobertura por debajo de la cual el punto se desvanece (sin puntos residuales). */
export const HIGHLIGHT_FADE = 0.02;

/**
 * La elipse es más ancha que la celda a partir de ~43 % de cobertura: su
 * área queda recortada por los bordes. Este ajuste cuadrático compensa el
 * radio para que la cobertura efectiva siga al tono (validado en tests).
 */
export const ELLIPSE_CLIP_START = 0.43;
export const ELLIPSE_COMPENSATION_A = 1.44;
export const ELLIPSE_COMPENSATION_B = 0.284;

/** El diamante toca los bordes de la celda al 50 % de cobertura. */
export const DIAMOND_CLIP_START = 0.5;
export const DIAMOND_COMPENSATION_A = 0.579;
export const DIAMOND_COMPENSATION_B = 0.997;

/**
 * El redondo toca los bordes de la celda a ~78,5 % de cobertura; su área
 * pierde las esquinas. Se compensa el radio con un ajuste cuadrático para
 * que la cobertura efectiva siga al tono hasta la fusión en negro.
 */
export const ROUND_CLIP_START = 0.785;
export const ROUND_COMPENSATION_A = 0.602;
export const ROUND_COMPENSATION_B = 3.7;

export type InkMode = "luminance" | "white";

/** Procesamiento tonal: color original o escala de grises. */
export type ColorMode = "color" | "grayscale";

export type GarmentBg = "transparent" | "black" | "white";

/** Algoritmo de trama: AM (punto por celda) o Bayer (ordered dithering). */
export type ScreenAlgorithm = "am" | "bayer";

/** Tamaño de la matriz de umbrales de Bayer. */
export type BayerSize = 2 | 4 | 8;

export type HalftoneSettings = {
  /** Frecuencia de trama en líneas por pulgada (10–120). */
  lpi: number;
  /** Ángulo de trama en grados (0–90). */
  angle: number;
  /** Forma geométrica del punto. */
  shape: DotShape;
  /** Contraste aplicado a la luminancia (-100…100, 0 = neutro). */
  contrast: number;
  /** Gamma de luminancia (0.2–3.0, 1 = neutro). */
  gamma: number;
  /** Umbral mínimo de tinta (0–100): elimina puntos de ruido. */
  minThreshold: number;
  /** Invierte la trama (positivo ↔ negativo). */
  invert: boolean;
  /** Luminancia (trama DTF estándar) o canal de tinta blanca separada. */
  mode: InkMode;
  /** Color original o escala de grises para la trama. */
  colorMode: ColorMode;
  /** Fondo de la vista de prueba. */
  bg: GarmentBg;
    /** Algoritmo de trama activo. */
  algorithm: ScreenAlgorithm;
  /** Tamaño de matriz Bayer (solo con algorithm = "bayer"). */
  bayerSize: BayerSize;
};

export const LPI_MIN = 10;
export const LPI_MAX = 120;
export const ANGLE_MIN = 0;
export const ANGLE_MAX = 90;
export const CONTRAST_MIN = -100;
export const CONTRAST_MAX = 100;
export const GAMMA_MIN = 0.2;
export const GAMMA_MAX = 3;
export const THRESHOLD_MIN = 0;
export const THRESHOLD_MAX = 100;
export const MAX_INPUT_PX = 4096;
export const PREVIEW_MAX_PX = 1600;
export const EXPORT_DPI = 300;
export const EXPORT_MAX_PX = 8192;
export const TILE_SIZE = 2048;

export type ExportFormat = "png" | "tiff";
export type ExportScale = 1 | 2 | 4;

/** Diagnóstico de una exportación (visible en avanzado). */
export type ExportDiagnostics = {
  width: number;
  height: number;
  dpi: number;
  mime: string;
  tiles: number;
  alpha: boolean;
  totalPixels: number;
  transparentPixels: number;
  inkPixels: number;
  /** Desviación de la cobertura media (0 = rejilla uniforme sin imagen). */
  alphaStdDev: number;
};

export const EXPORT_SCALES: ExportScale[] = [1, 2, 4];

export const EXPORT_FORMAT_LABELS: Record<ExportFormat, string> = {
  png: "PNG con transparencia",
  tiff: "TIFF 1-bit",
};

export const DEFAULT_SETTINGS: HalftoneSettings = {
  lpi: 55,
  angle: 45,
  shape: "round",
  contrast: 0,
  gamma: 1,
  minThreshold: 0,
  invert: false,
  mode: "luminance",
  colorMode: "color",
  bg: "transparent",
  algorithm: "am",
  bayerSize: 4,
};

/** Ángulos con snap visual en el slider (15/45/75). */
export const ANGLE_SNAPS = [15, 45, 75];

/** Snap de ángulo: si |a - snap| ≤ tol, devuelve el snap. */
export function snapAngle(angle: number, tolerance = 2): number {
  for (const snap of ANGLE_SNAPS) {
    if (Math.abs(angle - snap) <= tolerance) return snap;
  }
  return angle;
}

/**
 * Tamaño de célula de trama en píxeles.
 * Células por pulgada = LPI; píxeles por pulgada = DPI ⇒ px/célula = DPI/LPI.
 */
export function cellSizePx(lpi: number, dpi: number): number {
  return dpi / lpi;
}

/** DPI efectivo del preview: 300 DPI escalados a la resolución de preview. */
export function previewDpi(imageWidthPx: number, previewWidthPx: number): number {
  return (EXPORT_DPI * previewWidthPx) / imageWidthPx;
}

/** Resolución de preview limitada a PREVIEW_MAX_PX en el lado mayor. */
export function previewSize(
  width: number,
  height: number
): { width: number; height: number } {
  const maxDim = Math.max(width, height);
  if (maxDim <= PREVIEW_MAX_PX) return { width, height };
  const scale = PREVIEW_MAX_PX / maxDim;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Número de células de trama en el eje horizontal del preview. */
export function cellCountAcross(
  imageWidthPx: number,
  previewWidthPx: number,
  lpi: number
): number {
  return Math.round(previewWidthPx / cellSizePx(lpi, previewDpi(imageWidthPx, previewWidthPx)));
}

/** Tamaño físico del export a DPI dado. */
export function physicalSizeCm(widthPx: number, heightPx: number, dpi = EXPORT_DPI) {
  return {
    widthCm: (widthPx / dpi) * 2.54,
    heightCm: (heightPx / dpi) * 2.54,
  };
}

/** Redimensiona manteniendo proporción y límite MAX_INPUT_PX. */
export function fitWithin(
  width: number,
  height: number,
  max = MAX_INPUT_PX
): { width: number; height: number; resized: boolean } {
  const maxDim = Math.max(width, height);
  if (maxDim <= max) return { width, height, resized: false };
  const scale = max / maxDim;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
}

/** ARIA valuetext para sliders del editor. */
export function lpiValuetext(lpi: number): string {
  return `${lpi} líneas por pulgada`;
}

export function angleValuetext(angle: number): string {
  return `${angle} grados`;
}

export function percentValuetext(value: number): string {
  return `${value} por ciento`;
}

export const SHAPE_LABELS: Record<DotShape, string> = {
  round: "Redondo",
  ellipse: "Elipse",
  diamond: "Diamante",
  line: "Línea",
};

export const MODE_LABELS: Record<InkMode, string> = {
  luminance: "Luminancia",
  white: "Tinta blanca",
};

export const COLOR_MODE_LABELS: Record<ColorMode, string> = {
  color: "Color original",
  grayscale: "Escala de grises",
};

/** Tinta blanca DTF y tinta oscura para la trama en escala de grises. */
export const DOT_WHITE: [number, number, number] = [0.949, 0.957, 0.973];
export const DOT_BLACK: [number, number, number] = [0.08, 0.08, 0.08];

/**
 * Decide el color del punto para un ajuste dado:
 *  - Color original: el shader usa el color muestreado de la imagen.
 *  - Escala de grises: tinta oscura uniforme.
 *  - Tinta blanca: canal DTF blanco (siempre uniforme).
 */
export function resolveInkColor(settings: HalftoneSettings): {
  useSourceColor: boolean;
  dotColor: [number, number, number];
} {
  if (settings.mode === "white") {
    return { useSourceColor: false, dotColor: DOT_WHITE };
  }
  if (settings.colorMode === "color") {
    return { useSourceColor: true, dotColor: DOT_WHITE };
  }
  return { useSourceColor: false, dotColor: DOT_BLACK };
}
export const ALGORITHM_LABELS: Record<ScreenAlgorithm, string> = {
  am: "Trama AM",
  bayer: "Bayer",
};

/**
 * Matriz de umbrales de Bayer (ordered dithering), recursiva:
 * M2 = [[0,2],[3,1]] y M2n = [[4M, 4M+2],[4M+3, 4M+1]].
 * Contiene los valores 0..n²-1, cada uno exactamente una vez.
 */
export function bayerMatrix(size: BayerSize): number[][] {
  let m = [
    [0, 2],
    [3, 1],
  ];
  while (m.length < size) {
    const n = m.length;
    const next: number[][] = Array.from({ length: n * 2 }, () =>
      new Array<number>(n * 2).fill(0)
    );
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = m[y][x] * 4;
        next[y][x] = v;
        next[y][x + n] = v + 2;
        next[y + n][x] = v + 3;
        next[y + n][x + n] = v + 1;
      }
    }
    m = next;
  }
  return m;
};
export const BG_LABELS: Record<GarmentBg, string> = {
  transparent: "Transparente",
  black: "Prenda negra",
  white: "Prenda blanca",
};
