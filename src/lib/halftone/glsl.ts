/* ------------------------------------------------------------------ */
/* GLSL del motor de semitonos — escrito a mano y documentado.         */
/*                                                                     */
/* Pipeline: por cada fragmento se localiza su celda de trama (rejilla */
/* rotada en coordenadas de imagen), se toma UNA muestra tonal en el   */
/* centro de la celda y se dibuja el punto con esa cobertura. Así todos */
/* los fragmentos de una celda comparten tamaño y color, y la geometría*/
/* del punto no se deforma con el detalle local.                       */
/*                                                                     */
/* La rejilla se define en coordenadas de imagen (arriba→abajo) para   */
/* que WebGL2 y WebGPU compartan ángulo y fase. El suavizado de borde  */
/* es antialiasing de 1.5 px, no desenfoque.                           */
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
} from "@/lib/halftone/types";

/** Literal GLSL de umbrales Bayer normalizados, generado desde types.ts. */
function bayerArrayGlsl(size: BayerSize): string {
  const vals = bayerMatrix(size)
    .flat()
    .map((v) => ((v + 0.5) / (size * size)).toFixed(6));
  return `const float BAYER${size}[${size * size}] = float[${size * size}](${vals.join(", ")});`;
}

export const VERTEX_SOURCE = /* glsl */ `#version 300 es
// Triángulo de pantalla completa sin atributos (gl_VertexID).
// Cubre el viewport en un solo draw call.
void main() {
  vec2 pos = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(pos * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const FRAGMENT_SOURCE = /* glsl */ `#version 300 es
precision highp float;

// --- Uniforms ---------------------------------------------------------
uniform sampler2D uImage;      // imagen original (textura sin filtro de trama)
uniform vec2      uResolution; // tamaño del lienzo de SALIDA en px
uniform vec2      uTileOrigin; // origen del tile en px (0,0 en render completo)
uniform float     uCellSize;   // px por célula de trama (DPI / LPI)
uniform float     uAngle;      // ángulo de trama en radianes
uniform float     uContrast;   // contraste de la curva de tinta [-1, 1]
uniform float     uGamma;      // gamma de luminancia
uniform float     uMinThreshold; // umbral mínimo de tinta [0, 1]
uniform bool      uInvert;     // inversión positivo/negativo
uniform int       uShape;      // 0=round 1=ellipse 2=diamond 3=line
uniform bool      uHardEdge;   // salida 1-bit (canal de tinta separada)
uniform vec3      uBgColor;    // color de fondo de la vista de prueba
uniform float     uBgAlpha;    // 1 = fondo opaco, 0 = transparente
uniform vec3      uDotColor;   // color de la tinta (blanco DTF)
uniform bool      uSourceColor; // true = el punto conserva el color original
uniform int       uAlgorithm;   // 0=AM 1=Bayer
uniform int       uBayerSize;   // 2, 4 u 8

// Umbrales Bayer normalizados (generados desde bayerMatrix en types.ts).
${bayerArrayGlsl(2)}
${bayerArrayGlsl(4)}
${bayerArrayGlsl(8)}
out vec4 fragColor;

// Luminancia perceptual (Rec. 709).
float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  // gl_FragCoord es inferior→superior; la rejilla se define en coordenadas
  // de imagen (superior→inferior) para coincidir con WebGPU.
  vec2 glPx = gl_FragCoord.xy + uTileOrigin;
  vec2 q = vec2(glPx.x, uResolution.y - glPx.y);

  float c = cos(uAngle);
  float s = sin(uAngle);
  vec2 p = vec2(c * q.x - s * q.y, s * q.x + c * q.y);

  // Celda y centro. El centro se transforma de vuelta al espacio de imagen
  // para muestrear la imagen una sola vez por celda.
  vec2 cellIndex = floor(p / uCellSize);
  vec2 f = p / uCellSize - cellIndex - 0.5;
  vec2 centerP = (cellIndex + 0.5) * uCellSize;
  vec2 centerQ = vec2(
    c * centerP.x + s * centerP.y,
    -s * centerP.x + c * centerP.y
  );

  // Bayer muestrea por píxel; AM, una sola vez por celda.
  vec2 sampleQ = uAlgorithm == 1 ? q : centerQ;
  vec2 uv = clamp(sampleQ / uResolution, vec2(0.0), vec2(1.0));
  vec3 src = texture(uImage, uv).rgb;
  float lum = luma(src);
  // Color del punto: original (modo color) o tinta uniforme (grises/DTF).
  vec3 inkColor = uSourceColor ? src : uDotColor;

  // 2) Curva de tinta.
  float ink = pow(clamp(lum, 0.0, 1.0), uGamma);
  ink = 0.5 + (ink - 0.5) * (1.0 + uContrast);
  ink = clamp(ink, 0.0, 1.0);
  if (uInvert) ink = 1.0 - ink;

  // Cobertura de tinta: la oscuridad de la imagen genera punto.
  float coverage = 1.0 - ink;
  // Umbral mínimo: recorta puntos residuales en altas luces (ruido).
  coverage = (coverage - uMinThreshold) / max(1.0 - uMinThreshold, 1e-4);
  coverage = clamp(coverage, 0.0, 1.0);

  if (uAlgorithm == 1) {
    // Ordered dithering: tinta si la cobertura supera el umbral Bayer
    // del píxel. Sin fade ni fusión: el umbral ya cuida blancos y negros.
    ivec2 px = ivec2(floor(q));
    int n = uBayerSize;
    int idx = (px.y % n) * n + (px.x % n);
    float t;
    if (n == 2) t = BAYER2[idx];
    else if (n == 4) t = BAYER4[idx];
    else t = BAYER8[idx];
    float a = coverage > t ? 1.0 : 0.0;
    fragColor = vec4(inkColor, a);
    if (uBgAlpha > 0.5) {
      fragColor.rgb = mix(uBgColor, inkColor, a);
      fragColor.a = 1.0;
    }
    return;
  }

  // Suavizado de borde: ~1.5 px nominales, normalizado a la celda.
  float edge = 1.5 / max(uCellSize, 2.0);
  // Sin puntos residuales en blancos: el punto se desvanece con la cobertura.
  float fade = smoothstep(0.0, ${HIGHLIGHT_FADE.toFixed(4)}, coverage);
  // Cerca del negro los puntos se fusionan hasta cubrir la celda entera.
  float solid = smoothstep(${SOLID_START.toFixed(2)}, 1.0, coverage);

  if (uShape == 3) {
    // LÍNEA: banda horizontal de altura ∝ cobertura.
    float hh = mix(0.5 * coverage, 0.5 + edge, solid);
    float band = abs(f.y);
    float a = 1.0 - smoothstep(hh - edge, hh + edge, band);
    a *= fade;
    if (uHardEdge) a = (a >= 0.5) ? 1.0 : 0.0;
    fragColor = vec4(inkColor, a);
    if (uBgAlpha > 0.5) {
      fragColor.rgb = mix(uBgColor, inkColor, a);
      fragColor.a = 1.0;
    }
    return;
  }

  // Área del punto ∝ cobertura, compensada por la geometría.
  float radiusScale = ${DOT_RADIUS_SCALE.round.toFixed(9)};
  float cornerDist = ${SHAPE_CORNER_DIST.round.toFixed(9)};
  if (uShape == 1) {
    radiusScale = ${DOT_RADIUS_SCALE.ellipse.toFixed(9)};
    cornerDist = ${SHAPE_CORNER_DIST.ellipse.toFixed(9)};
  } else if (uShape == 2) {
    radiusScale = ${DOT_RADIUS_SCALE.diamond.toFixed(1)};
    cornerDist = ${SHAPE_CORNER_DIST.diamond.toFixed(9)};
  }
  float baseRr = radiusScale * sqrt(coverage);
  if (uShape == 0 && coverage > ${ROUND_CLIP_START}) {
    // El redondo pierde las esquinas al tocar los bordes de la celda; se
    // compensa el radio para que la cobertura efectiva siga al tono.
    float xr = coverage - ${ROUND_CLIP_START};
    baseRr = 1.0 + ${ROUND_COMPENSATION_A} * xr + ${ROUND_COMPENSATION_B} * xr * xr;
  } else if (uShape == 1 && coverage > ${ELLIPSE_CLIP_START}) {
    // La elipse se recorta antes contra la celda; se compensa su radio
    // para que la cobertura efectiva siga al tono.
    float xc = coverage - ${ELLIPSE_CLIP_START};
    baseRr = 1.0 + ${ELLIPSE_COMPENSATION_A} * xc + ${ELLIPSE_COMPENSATION_B} * xc * xc;
  } else if (uShape == 2 && coverage > ${DIAMOND_CLIP_START}) {
    // El diamante toca los bordes de la celda al 50 %; misma compensación.
    float xd = coverage - ${DIAMOND_CLIP_START};
    baseRr = ${Math.SQRT1_2.toFixed(9)} + ${DIAMOND_COMPENSATION_A} * xd + ${DIAMOND_COMPENSATION_B} * xd * xd;
  }
  float rr = mix(baseRr, cornerDist + edge, solid);

  // 4) Distancia normalizada al centro de la célula según la forma.
  float dist;
  if (uShape == 1) {
    // ELIPSE: comprimida en Y → punto en cadena a lo largo del ángulo.
    dist = length(f * vec2(2.0, 3.64));
  } else if (uShape == 2) {
    // DIAMANTE: distancia L1, escalada para equiparar área al redondo.
    dist = (abs(f.x) + abs(f.y)) * 1.414;
  } else {
    // REDONDO.
    dist = length(f * 2.0);
  }

  // 5) Cobertura suave del punto.
  float a = 1.0 - smoothstep(rr - edge, rr + edge, dist);
  a *= fade;

  // Tinta blanca separada: umbral 50% sobre la trama continua (1-bit).
  if (uHardEdge) a = (a >= 0.5) ? 1.0 : 0.0;

  fragColor = vec4(inkColor, a);
  if (uBgAlpha > 0.5) {
    fragColor.rgb = mix(uBgColor, inkColor, a);
    fragColor.a = 1.0;
  }
}
`;
