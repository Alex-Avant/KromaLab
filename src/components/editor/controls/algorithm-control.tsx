"use client";

import { cn } from "@/lib/utils";
import { ControlGroup } from "@/components/editor/controls/control-group";
import { useEditorStore } from "@/store/editor-store";
import {
  ALGORITHM_LABELS,
  type BayerSize,
  type ScreenAlgorithm,
} from "@/lib/halftone/types";

const algorithms = Object.keys(ALGORITHM_LABELS) as ScreenAlgorithm[];
const bayerSizes: BayerSize[] = [2, 4, 8];

export function AlgorithmControl() {
  const algorithm = useEditorStore((s) => s.settings.algorithm);
  const bayerSize = useEditorStore((s) => s.settings.bayerSize);
  const setSettings = useEditorStore((s) => s.setSettings);

  return (
    <ControlGroup
      label="ALGORITMO"
      value={
        algorithm === "bayer"
          ? `${ALGORITHM_LABELS.bayer} ${bayerSize}×${bayerSize}`
          : ALGORITHM_LABELS.am
      }
      hint="Trama AM clásica o dithering ordenado de Bayer."
    >
      <div
        role="group"
        aria-label="Algoritmo de trama"
        className="grid grid-cols-2 gap-1.5"
      >
        {algorithms.map((a) => (
          <button
            key={a}
            type="button"
            aria-pressed={algorithm === a}
            onClick={() => setSettings({ algorithm: a })}
            className={cn(
              "rounded-xs border border-border bg-surface px-1 py-2.5 text-muted-foreground transition-colors duration-150 hover:bg-surface-raised hover:text-foreground",
              algorithm === a &&
                "border-primary bg-primary/10 text-primary hover:bg-primary/10 hover:text-primary"
            )}
          >
            <span className="tech-value text-[9px] tracking-wide">
              {ALGORITHM_LABELS[a]}
            </span>
          </button>
        ))}
      </div>
      {algorithm === "bayer" && (
        <div
          role="group"
          aria-label="Tamaño de matriz Bayer"
          className="mt-1.5 grid grid-cols-3 gap-1.5"
        >
          {bayerSizes.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={bayerSize === n}
              onClick={() => setSettings({ bayerSize: n })}
              className={cn(
                "rounded-xs border border-border bg-surface px-1 py-2 text-muted-foreground transition-colors duration-150 hover:bg-surface-raised hover:text-foreground",
                bayerSize === n &&
                  "border-primary bg-primary/10 text-primary hover:bg-primary/10 hover:text-primary"
              )}
            >
              <span className="tech-value text-[9px] tracking-wide">
                {n}×{n}
              </span>
            </button>
          ))}
        </div>
      )}
    </ControlGroup>
  );
}

