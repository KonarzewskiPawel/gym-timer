import type { ConfigOf, ModeId } from '../engine/types';

export type ConfigMap = { [M in ModeId]: ConfigOf<M> };

/** Tab order. */
export const MODE_IDS: readonly ModeId[] = ['stopwatch', 'emom', 'amrap', 'intervals'];

export const MODE_NAMES: Readonly<Record<ModeId, string>> = {
  stopwatch: 'Stopwatch',
  emom: 'EMOM',
  amrap: 'AMRAP',
  intervals: 'Intervals',
};

export function defaultConfigs(): ConfigMap {
  return {
    stopwatch: { mode: 'stopwatch', getReadySec: 10 },
    emom: {
      mode: 'emom',
      getReadySec: 10,
      intervalSec: 60,
      rounds: 10,
      display: 'countdown',
      labels: [],
    },
    amrap: { mode: 'amrap', getReadySec: 10, capSec: 12 * 60 },
    intervals: {
      mode: 'intervals',
      getReadySec: 10,
      workSec: 20,
      restSec: 10,
      rounds: 8,
      sets: 1,
      setRestSec: 60,
      finalRest: true,
    },
  };
}

/** Standard Tabata: 20 s work / 10 s rest × 8 rounds, 1 set, final rest on (exactly 4:00). */
export const TABATA_PRESET = {
  workSec: 20,
  restSec: 10,
  rounds: 8,
  sets: 1,
  finalRest: true,
} as const satisfies Partial<ConfigOf<'intervals'>>;

/** Fills in the Tabata fields; get-ready and rest-between-sets are left as they were. */
export function applyTabataPreset(config: ConfigOf<'intervals'>): ConfigOf<'intervals'> {
  return { ...config, ...TABATA_PRESET };
}

export interface Settings {
  beeps: boolean;
  /** 0–100. */
  volume: number;
  /** Beeps in the last 3 s of each segment. */
  countdownBeeps: boolean;
  flash: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  beeps: true,
  volume: 60,
  countdownBeeps: true,
  flash: true,
};
