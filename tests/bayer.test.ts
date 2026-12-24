import assert from "node:assert/strict";
import test from "node:test";

import { bayerMatrix } from "@/lib/halftone/types";
import {
  bayerAlpha,
  bayerCoverage,
  bayerThreshold,
} from "@/lib/halftone/sampling";
import { FRAGMENT_SOURCE } from "@/lib/halftone/glsl";
import { HALFTONE_COMPUTE_WGSL } from "@/lib/halftone/wgsl";

test("la matriz Bayer 2×2 es la clásica", () => {
  assert.deepEqual(bayerMatrix(2), [
    [0, 2],
    [3, 1],
  ]);
});

test("las matrices Bayer contienen cada valor exactamente una vez", () => {
  for (const size of [2, 4, 8] as const) {
    const flat = bayerMatrix(size).flat().sort((a, b) => a - b);
    assert.deepEqual(
      flat,
      Array.from({ length: size * size }, (_, i) => i)
    );
  }
});

test("el umbral Bayer vive en (0, 1) y se repite por tesela", () => {
  for (const size of [2, 4, 8] as const) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const t = bayerThreshold(x, y, size);
        assert.ok(t > 0 && t < 1);
        assert.equal(bayerThreshold(x + size, y + size, size), t);
      }
    }
  }
});

test("Bayer conserva el tono: blancos limpios, negro completo, mitad exacta", () => {
  for (const size of [2, 4, 8] as const) {
    assert.equal(bayerCoverage(0, size), 0);
    assert.equal(bayerCoverage(1, size), 1);
    assert.equal(bayerCoverage(0.5, size), 0.5);
  }
});

test("la cobertura Bayer crece de forma monótona con el tono", () => {
  let prev = 0;
  for (let i = 0; i <= 20; i++) {
    const cov = bayerCoverage(i / 20, 4);
    assert.ok(cov >= prev);
    prev = cov;
  }
});

test("bayerAlpha es 1-bit: solo 0 o 1", () => {
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const a = bayerAlpha(0.37, x, y, 4);
      assert.ok(a === 0 || a === 1);
    }
  }
});

test("ambos shaders conocen el algoritmo Bayer y sus umbrales", () => {
  assert.ok(FRAGMENT_SOURCE.includes("uAlgorithm"));
  assert.ok(FRAGMENT_SOURCE.includes("BAYER4[16]"));
  assert.ok(HALFTONE_COMPUTE_WGSL.includes("algorithm"));
  assert.ok(HALFTONE_COMPUTE_WGSL.includes("BAYER4: array<f32, 16>"));
  // El primer umbral de la matriz 4×4 es (0 + 0.5) / 16 = 0.03125.
  assert.ok(FRAGMENT_SOURCE.includes("0.031250"));
  assert.ok(HALFTONE_COMPUTE_WGSL.includes("0.031250"));
});
