import { describe, expect, it } from 'vitest';
import { workoutTotalMs } from '../src/engine/schedule';
import {
  applyTabataPreset,
  defaultConfigs,
  DEFAULT_SETTINGS,
  MODE_IDS,
} from '../src/modes/defaults';
import { clampToField, FIELDS, stepField } from '../src/modes/fields';
import {
  sanitizeConfig,
  sanitizeLabel,
  validateConfig,
  validateSettings,
} from '../src/modes/validate';

describe('defaults (SPEC §6)', () => {
  it('match the spec table', () => {
    const d = defaultConfigs();
    expect(d.stopwatch).toEqual({ mode: 'stopwatch', getReadySec: 10 });
    expect(d.emom).toEqual({
      mode: 'emom',
      getReadySec: 10,
      intervalSec: 60,
      rounds: 10,
      display: 'countdown',
      labels: [],
    });
    expect(d.amrap).toEqual({ mode: 'amrap', getReadySec: 10, capSec: 720 });
    expect(d.intervals).toEqual({
      mode: 'intervals',
      getReadySec: 10,
      workSec: 20,
      restSec: 10,
      rounds: 8,
      sets: 1,
      setRestSec: 60,
      finalRest: true,
    });
    expect(DEFAULT_SETTINGS).toEqual({
      beeps: true,
      volume: 60,
      countdownBeeps: true,
      flash: true,
    });
  });

  it('returns fresh objects each time', () => {
    const a = defaultConfigs();
    a.emom.labels.push('x');
    expect(defaultConfigs().emom.labels).toEqual([]);
  });

  it('the Tabata preset fills 20/10/8/1/final rest and keeps other fields', () => {
    const edited = {
      ...defaultConfigs().intervals,
      workSec: 40,
      sets: 3,
      getReadySec: 30,
      setRestSec: 90,
      finalRest: false,
    };
    const tabata = applyTabataPreset(edited);
    expect(tabata).toEqual({
      ...edited,
      workSec: 20,
      restSec: 10,
      rounds: 8,
      sets: 1,
      finalRest: true,
    });
    expect(workoutTotalMs(tabata)).toBe(240_000);
  });
});

describe('validateConfig', () => {
  it('passes valid configs through unchanged', () => {
    const d = defaultConfigs();
    for (const mode of MODE_IDS) expect(validateConfig(mode, d[mode])).toEqual(d[mode]);
  });

  it('clamps every numeric field into its range', () => {
    expect(validateConfig('stopwatch', { mode: 'stopwatch', getReadySec: 999 })).toEqual({
      mode: 'stopwatch',
      getReadySec: 60,
    });
    expect(
      validateConfig('emom', {
        mode: 'emom',
        getReadySec: -5,
        intervalSec: 1,
        rounds: 1000,
        display: 'countup',
        labels: [],
      }),
    ).toEqual({
      mode: 'emom',
      getReadySec: 0,
      intervalSec: 10,
      rounds: 99,
      display: 'countup',
      labels: [],
    });
    expect(validateConfig('amrap', { mode: 'amrap', getReadySec: 10, capSec: 10 })).toMatchObject({
      capSec: 60,
    });
    expect(validateConfig('amrap', { mode: 'amrap', getReadySec: 10, capSec: 1e9 })).toMatchObject({
      capSec: 5400,
    });
    expect(
      validateConfig('intervals', {
        mode: 'intervals',
        getReadySec: 61,
        workSec: 0,
        restSec: -1,
        rounds: 0,
        sets: 21,
        setRestSec: 601,
        finalRest: false,
      }),
    ).toEqual({
      mode: 'intervals',
      getReadySec: 60,
      workSec: 5,
      restSec: 0,
      rounds: 1,
      sets: 20,
      setRestSec: 600,
      finalRest: false,
    });
  });

  it('rounds fractional numbers', () => {
    expect(validateConfig('amrap', { mode: 'amrap', getReadySec: 7.6, capSec: 600.4 })).toEqual({
      mode: 'amrap',
      getReadySec: 8,
      capSec: 600,
    });
  });

  it('falls back to defaults per field for wrong types, NaN and Infinity', () => {
    const d = defaultConfigs().intervals;
    expect(
      validateConfig('intervals', {
        mode: 'intervals',
        getReadySec: '10',
        workSec: Number.NaN,
        restSec: Number.POSITIVE_INFINITY,
        rounds: null,
        sets: 2,
        finalRest: 'yes',
      }),
    ).toEqual({ ...d, sets: 2 });
    expect(validateConfig('emom', { mode: 'emom', display: 'sideways' })).toEqual(
      defaultConfigs().emom,
    );
  });

  it('returns the defaults for non-objects, arrays and the wrong mode', () => {
    const d = defaultConfigs();
    for (const raw of [null, undefined, 42, 'emom', [], [1, 2], { mode: 'amrap', capSec: 600 }]) {
      expect(validateConfig('emom', raw)).toEqual(d.emom);
    }
    expect(validateConfig('stopwatch', { getReadySec: 5 })).toEqual(d.stopwatch);
  });

  it('sanitizes EMOM labels: strings only, trimmed, ≤ 20 chars, no empties, ≤ 10 labels', () => {
    const raw = {
      ...defaultConfigs().emom,
      labels: [
        '  Deadlifts ',
        42,
        '',
        '   ',
        'A very long movement name indeed',
        null,
        ...'bcdefghijklm'.split(''),
      ],
    };
    const labels = validateConfig('emom', raw).labels;
    expect(labels).toHaveLength(10);
    expect(labels[0]).toBe('Deadlifts');
    expect(labels[1]).toBe('A very long movement');
    expect(labels[1]).toHaveLength(20);
    expect(labels.slice(2)).toEqual(['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']);
    expect(validateConfig('emom', { ...raw, labels: 'Deadlifts' }).labels).toEqual([]);
    expect(sanitizeLabel('  x  ')).toBe('x');
  });

  it('sanitizeConfig re-validates an in-memory config by its own mode', () => {
    const edited = { ...defaultConfigs().emom, labels: ['Row', ' ', ''], rounds: 150 };
    expect(sanitizeConfig(edited)).toEqual({ ...edited, labels: ['Row'], rounds: 99 });
  });
});

describe('validateSettings', () => {
  it('passes valid settings through', () => {
    const s = { beeps: false, volume: 35, countdownBeeps: false, flash: false };
    expect(validateSettings(s)).toEqual(s);
  });

  it('clamps volume to 0–100 and rounds it', () => {
    expect(validateSettings({ ...DEFAULT_SETTINGS, volume: 140 }).volume).toBe(100);
    expect(validateSettings({ ...DEFAULT_SETTINGS, volume: -3 }).volume).toBe(0);
    expect(validateSettings({ ...DEFAULT_SETTINGS, volume: 33.7 }).volume).toBe(34);
  });

  it('falls back per field, and fully for non-objects', () => {
    expect(validateSettings({ beeps: 'no', volume: '50', flash: false })).toEqual({
      ...DEFAULT_SETTINGS,
      flash: false,
    });
    for (const raw of [null, 1, 'x', [true]])
      expect(validateSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it('has no vibration setting', () => {
    expect(Object.keys(validateSettings({ vibrate: true }))).toEqual([
      'beeps',
      'volume',
      'countdownBeeps',
      'flash',
    ]);
  });
});

describe('fields (stepper ranges and steps)', () => {
  it('ranges match SPEC §6', () => {
    const ranges = Object.fromEntries(
      Object.entries(FIELDS).map(([id, f]) => [id, [f.min, f.max]]),
    );
    expect(ranges).toEqual({
      getReadySec: [0, 60],
      emomIntervalSec: [10, 600],
      emomRounds: [1, 99],
      amrapCapSec: [60, 5400],
      workSec: [5, 600],
      restSec: [0, 600],
      intervalRounds: [1, 50],
      sets: [1, 20],
      setRestSec: [0, 600],
      volume: [0, 100],
    });
  });

  it('uses the spec step sizes', () => {
    expect(stepField(FIELDS.getReadySec, 10, 1)).toBe(15);
    expect(stepField(FIELDS.amrapCapSec, 720, 1)).toBe(750);
    expect(stepField(FIELDS.setRestSec, 60, 1)).toBe(75);
    expect(stepField(FIELDS.workSec, 20, -1)).toBe(15);
    expect(stepField(FIELDS.intervalRounds, 8, 1)).toBe(9);
  });

  it('EMOM interval steps 5 s up to 60 s and 10 s above', () => {
    expect(stepField(FIELDS.emomIntervalSec, 55, 1)).toBe(60);
    expect(stepField(FIELDS.emomIntervalSec, 60, 1)).toBe(70);
    expect(stepField(FIELDS.emomIntervalSec, 70, -1)).toBe(60);
    expect(stepField(FIELDS.emomIntervalSec, 60, -1)).toBe(55);
    expect(stepField(FIELDS.emomIntervalSec, 590, 1)).toBe(600);
  });

  it('clamps at the bounds', () => {
    expect(stepField(FIELDS.getReadySec, 0, -1)).toBe(0);
    expect(stepField(FIELDS.getReadySec, 60, 1)).toBe(60);
    expect(stepField(FIELDS.sets, 1, -1)).toBe(1);
  });

  it('snaps off-grid values (e.g. from storage) onto the grid', () => {
    expect(stepField(FIELDS.getReadySec, 7, 1)).toBe(10);
    expect(stepField(FIELDS.getReadySec, 7, -1)).toBe(5);
    expect(stepField(FIELDS.emomIntervalSec, 65, 1)).toBe(70);
    expect(stepField(FIELDS.emomIntervalSec, 65, -1)).toBe(60);
  });

  it('clampToField rounds and clamps', () => {
    expect(clampToField(FIELDS.restSec, -10)).toBe(0);
    expect(clampToField(FIELDS.restSec, 12.5)).toBe(13);
    expect(clampToField(FIELDS.restSec, 9999)).toBe(600);
  });
});
