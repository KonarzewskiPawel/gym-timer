/**
 * Ranges and step grids for every numeric config field (SPEC §6). Shared by validation
 * (clamping on load) and by the UI steppers (stepping snaps to the grid).
 */

export interface FieldSpec {
  readonly min: number;
  readonly max: number;
  /** Every value the stepper can land on, ascending. */
  readonly grid: readonly number[];
}

function range(min: number, max: number, step: number): number[] {
  const values: number[] = [];
  for (let v = min; v <= max; v += step) values.push(v);
  return values;
}

function field(grid: number[]): FieldSpec {
  return { min: grid[0] ?? 0, max: grid[grid.length - 1] ?? 0, grid };
}

export const FIELDS = {
  getReadySec: field(range(0, 60, 5)),
  emomIntervalSec: field([...range(10, 60, 5), ...range(70, 600, 10)]),
  emomRounds: field(range(1, 99, 1)),
  amrapCapSec: field(range(60, 90 * 60, 30)),
  workSec: field(range(5, 600, 5)),
  restSec: field(range(0, 600, 5)),
  intervalRounds: field(range(1, 50, 1)),
  sets: field(range(1, 20, 1)),
  setRestSec: field(range(0, 600, 15)),
  volume: field(range(0, 100, 1)),
} as const satisfies Record<string, FieldSpec>;

export type FieldId = keyof typeof FIELDS;

export const MAX_LABELS = 10;
export const MAX_LABEL_CHARS = 20;

/** Rounds to an integer and clamps into the field's range. */
export function clampToField(spec: FieldSpec, value: number): number {
  return Math.min(spec.max, Math.max(spec.min, Math.round(value)));
}

/** Next grid value strictly above (dir 1) or below (dir -1) `value`, clamped to the range. */
export function stepField(spec: FieldSpec, value: number, dir: 1 | -1): number {
  if (dir === 1) {
    const next = spec.grid.find((v) => v > value);
    return next ?? spec.max;
  }
  for (let i = spec.grid.length - 1; i >= 0; i--) {
    const v = spec.grid[i];
    if (v !== undefined && v < value) return v;
  }
  return spec.min;
}
