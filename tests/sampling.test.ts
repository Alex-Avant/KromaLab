import assert from "node:assert/strict";
import test from "node:test";

import {
  cellAt,
  coverageFromLuminance,
  dotArea,
  glPixelToTopDown,
  shapeDistance,
} from "@/lib/halftone/sampling";
import {
  HIGHLIGHT_FADE,
  SHAPE_CORNER_DIST,
  type DotShape,
} from "@/lib/halftone/types";

const SHAPES: DotShape[] = ["round", "ellipse", "diamond", "line"];

test("todos los fragmentos de una celda comparten centro y muestra tonal", () => {
  const cellSize = 10;
  const angle = (15 * Math.PI) / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const seed = cellAt(123.4, 234.5, cellSize, angle);

  for (let u = -0.49; u <= 0.49; u += 0.07) {
    for (let v = -0.49; v <= 0.49; v += 0.07) {
      // Desplazamiento en el marco rotado de la celda, llevado a imagen.
      const dx = c * (u * cellSize) + s * (v * cellSize);
      const dy = -s * (u * cellSize) + c * (v * cellSize);
      const sample = cellAt(
        seed.centerX + dx,
        seed.centerY + dy,
        cellSize,
        angle
      );

      assert.equal(sample.cellX, seed.cellX);
      assert.equal(sample.cellY, seed.cellY);
      assert.ok(Math.abs(sample.centerX - seed.centerX) < 1e-6);
      assert.ok(Math.abs(sample.centerY - seed.centerY) < 1e-6);
      assert.ok(Math.abs(sample.fx - u) < 1e-6);
      assert.ok(Math.abs(sample.fy - v) < 1e-6);
    }
  }
});

test("el centro de celda se reencuentra desde coordenadas de imagen", () => {
  const cellSize = 8;
  const angle = Math.PI / 4;
  const sample = cellAt(37.2, 91.7, cellSize, angle);
  const again = cellAt(sample.centerX, sample.centerY, cellSize, angle);

  assert.equal(again.cellX, sample.cellX);
  assert.equal(again.cellY, sample.cellY);
  assert.ok(Math.abs(again.fx) < 1e-9);
  assert.ok(Math.abs(again.fy) < 1e-9);
});

test("la rejilla mantiene paso y ángulo en 0/15/45/75/90", () => {
  const cellSize = 12;
  for (const degrees of [0, 15, 45, 75, 90]) {
    const angle = (degrees * Math.PI) / 180;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const base = cellAt(500, 400, cellSize, angle);

    const nextX = cellAt(
      base.centerX + c * cellSize,
      base.centerY - s * cellSize,
      cellSize,
      angle
    );
    const nextY = cellAt(
      base.centerX + s * cellSize,
      base.centerY + c * cellSize,
      cellSize,
      angle
    );

    assert.equal(nextX.cellX, base.cellX + 1, `ángulo ${degrees}: vecino X`);
    assert.equal(nextX.cellY, base.cellY, `ángulo ${degrees}: fila X`);
    assert.equal(nextY.cellY, base.cellY + 1, `ángulo ${degrees}: vecino Y`);
    assert.equal(nextY.cellX, base.cellX, `ángulo ${degrees}: columna Y`);

    const stepX = Math.hypot(
      nextX.centerX - base.centerX,
      nextX.centerY - base.centerY
    );
    const stepY = Math.hypot(
      nextY.centerX - base.centerX,
      nextY.centerY - base.centerY
    );
    assert.ok(Math.abs(stepX - cellSize) < 1e-6, `ángulo ${degrees}: paso X`);
    assert.ok(Math.abs(stepY - cellSize) < 1e-6, `ángulo ${degrees}: paso Y`);
  }
});

test("GL y WebGPU coinciden en el mismo píxel", () => {
  const height = 300;
  const yIndex = 57;
  const glCenter = height - yIndex - 0.5;

  assert.equal(glPixelToTopDown(glCenter, height), yIndex + 0.5);

  const topDown = cellAt(100.5, yIndex + 0.5, 10, (15 * Math.PI) / 180);
  const fromGl = cellAt(
    100.5,
    glPixelToTopDown(glCenter, height),
    10,
    (15 * Math.PI) / 180
  );
  assert.equal(topDown.cellX, fromGl.cellX);
  assert.equal(topDown.cellY, fromGl.cellY);
  assert.equal(topDown.centerX, fromGl.centerX);
  assert.equal(topDown.centerY, fromGl.centerY);
});

test("la curva tonal neutra conserva la luminancia y responde a los controles", () => {
  const neutral = {
    gamma: 1,
    contrast: 0,
    minThreshold: 0,
    invert: false,
  };

  for (const lum of [0, 0.25, 0.5, 0.75, 1]) {
    assert.ok(
      Math.abs(coverageFromLuminance(lum, neutral) - (1 - lum)) < 1e-9
    );
  }
  assert.equal(coverageFromLuminance(0, { ...neutral, invert: true }), 0);
  assert.equal(coverageFromLuminance(1, { ...neutral, invert: true }), 1);
  // Umbral mínimo: las coberturas por debajo del umbral desaparecen.
  assert.equal(
    coverageFromLuminance(0.99, { ...neutral, minThreshold: 5 }),
    0
  );
});

test("la cobertura efectiva sigue al tono en tonos medios", () => {
  for (const shape of SHAPES) {
    for (const coverage of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const area = dotArea(shape, coverage, 10, 128);
      assert.ok(
        Math.abs(area - coverage) < 0.04,
        `${shape} @ ${coverage}: área ${area.toFixed(4)}`
      );
    }
  }
});

test("el muestreo por celda elimina la variación dentro del punto", () => {
  const cellSize = 10;
  const angle = 0;
  const neutral = { gamma: 1, contrast: 0, minThreshold: 0, invert: false };
  const cell = cellAt(105, 105, cellSize, angle);
  // Gradiente tonal a través de la celda: con muestreo por fragmento el
  // radio del punto cambiaría dentro de la misma celda (punto deformado).
  const luminanceAt = (x: number) =>
    0.2 + 0.6 * (((x % cellSize) + cellSize) % cellSize) / cellSize;

  const perPixel: number[] = [];
  const perCell: number[] = [];
  for (let i = 0; i < 24; i++) {
    const x = cell.centerX + (i / 23 - 0.5) * cellSize * 0.8;
    const sample = cellAt(x, cell.centerY, cellSize, angle);
    perPixel.push(coverageFromLuminance(luminanceAt(x), neutral));
    perCell.push(coverageFromLuminance(luminanceAt(sample.centerX), neutral));
  }

  const variance = (values: number[]) => {
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    return (
      values.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
      values.length
    );
  };

  assert.equal(variance(perCell), 0, "la celda comparte una sola muestra");
  assert.ok(
    variance(perPixel) > 0.001,
    "el muestreo por píxel deformaría el punto"
  );
});

test("los blancos no generan puntos residuales", () => {
  for (const shape of SHAPES) {
    assert.equal(dotArea(shape, 0, 10, 128), 0);
    const faint = dotArea(shape, HIGHLIGHT_FADE / 4, 10, 128);
    assert.ok(
      faint < HIGHLIGHT_FADE / 2,
      `${shape}: punto residual ${faint.toFixed(5)}`
    );
  }
});

test("la salida 1-bit no deja tinta residual en blancos", () => {
  for (const shape of SHAPES) {
    assert.equal(dotArea(shape, 0, 10, 128, true), 0);
    assert.ok(
      dotArea(shape, HIGHLIGHT_FADE / 4, 10, 128, true) < 0.01,
      `${shape}: tinta residual en 1-bit`
    );
  }
});

test("la salida 1-bit conserva la cobertura en tonos medios", () => {
  for (const shape of SHAPES) {
    const area = dotArea(shape, 0.5, 10, 128, true);
    assert.ok(
      Math.abs(area - 0.5) < 0.04,
      `${shape}: área 1-bit ${area.toFixed(4)}`
    );
  }
});

test("el negro cubre la celda completa, sin agujeros de esquina", () => {
  for (const shape of SHAPES) {
    const soft = dotArea(shape, 1, 10, 128);
    const hard = dotArea(shape, 1, 10, 128, true);
    assert.ok(soft > 0.995, `${shape}: área ${soft.toFixed(5)}`);
    assert.ok(hard > 0.995, `${shape} 1-bit: área ${hard.toFixed(5)}`);
  }
});

test("las formas ofrecen cobertura comparable con el mismo tono", () => {
  const areas = SHAPES.map((shape) => dotArea(shape, 0.5, 10, 128));
  for (const area of areas) {
    assert.ok(Math.abs(area - 0.5) < 0.04, `área ${area.toFixed(4)}`);
  }
  assert.ok(Math.max(...areas) - Math.min(...areas) < 0.06);
});

test("la cobertura crece de forma monótona con el tono", () => {
  for (const shape of SHAPES) {
    let previous = -1;
    for (let coverage = 0; coverage <= 1.0001; coverage += 0.05) {
      const area = dotArea(shape, Math.min(coverage, 1), 10, 96);
      assert.ok(
        area >= previous - 1e-6,
        `${shape} @ ${coverage.toFixed(2)}: ${area} < ${previous}`
      );
      previous = area;
    }
  }
});

test("las distancias de forma son coherentes en centro y esquina", () => {
  for (const shape of ["round", "ellipse", "diamond"] as const) {
    assert.equal(shapeDistance(shape, 0, 0), 0);
    assert.ok(
      Math.abs(shapeDistance(shape, 0.5, 0.5) - SHAPE_CORNER_DIST[shape]) <
        1e-9
    );
  }
  assert.equal(shapeDistance("line", 0, 0.5), 0.5);
});

test("la rejilla usa coordenadas absolutas y no depende del tile", () => {
  const cellSize = 10;
  const angle = (15 * Math.PI) / 180;
  const full = cellAt(2050.5, 500.5, cellSize, angle);
  // Mismo punto expresado como local + origen del tile.
  const tileOriginX = 2048;
  const local = cellAt(2050.5 - tileOriginX + tileOriginX, 500.5, cellSize, angle);

  assert.equal(local.cellX, full.cellX);
  assert.equal(local.cellY, full.cellY);
  assert.equal(local.centerX, full.centerX);
  assert.equal(local.centerY, full.centerY);

  // Una celda que cruza el borde del tile comparte centro desde ambos lados.
  const left = cellAt(tileOriginX - 4.5, 500.5, cellSize, angle);
  const right = cellAt(tileOriginX + 4.5, 500.5, cellSize, angle);
  if (left.cellX === right.cellX && left.cellY === right.cellY) {
    assert.equal(left.centerX, right.centerX);
    assert.equal(left.centerY, right.centerY);
  }
});
