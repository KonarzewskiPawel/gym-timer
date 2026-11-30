import type { ConfigOf, ModeConfig, ModeId } from '../engine/types';
import { defaultConfigs, DEFAULT_SETTINGS, type Settings } from './defaults';
import { clampToField, FIELDS, MAX_LABEL_CHARS, MAX_LABELS, type FieldSpec } from './fields';

/**
 * Validates and clamps untrusted input (e.g. from localStorage) into a well-formed config.
 * Anything missing or of the wrong type falls back to that field's default.
 */

type Raw = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Raw {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function num(raw: Raw, key: string, spec: FieldSpec, fallback: number): number {
  const value = raw[key];
  return typeof value === 'number' && Number.isFinite(value) ? clampToField(spec, value) : fallback;
}

function bool(raw: Raw, key: string, fallback: boolean): boolean {
  const value = raw[key];
  return typeof value === 'boolean' ? value : fallback;
}

export function sanitizeLabel(label: string): string {
  return label.trim().slice(0, MAX_LABEL_CHARS);
}

function labels(raw: Raw, fallback: readonly string[]): string[] {
  const value = raw['labels'];
  if (!Array.isArray(value)) return [...fallback];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map(sanitizeLabel)
    .filter((item) => item.length > 0)
    .slice(0, MAX_LABELS);
}

/** Returns the record if it is an object for `mode`, otherwise null. */
function recordFor(mode: ModeId, raw: unknown): Raw | null {
  return isRecord(raw) && raw['mode'] === mode ? raw : null;
}

const VALIDATORS: { [M in ModeId]: (raw: unknown) => ConfigOf<M> } = {
  stopwatch(input) {
    const d = defaultConfigs().stopwatch;
    const raw = recordFor('stopwatch', input);
    if (!raw) return d;
    return {
      mode: 'stopwatch',
      getReadySec: num(raw, 'getReadySec', FIELDS.getReadySec, d.getReadySec),
    };
  },
  emom(input) {
    const d = defaultConfigs().emom;
    const raw = recordFor('emom', input);
    if (!raw) return d;
    const display = raw['display'];
    return {
      mode: 'emom',
      getReadySec: num(raw, 'getReadySec', FIELDS.getReadySec, d.getReadySec),
      intervalSec: num(raw, 'intervalSec', FIELDS.emomIntervalSec, d.intervalSec),
      rounds: num(raw, 'rounds', FIELDS.emomRounds, d.rounds),
      display: display === 'countdown' || display === 'countup' ? display : d.display,
      labels: labels(raw, d.labels),
    };
  },
  amrap(input) {
    const d = defaultConfigs().amrap;
    const raw = recordFor('amrap', input);
    if (!raw) return d;
    return {
      mode: 'amrap',
      getReadySec: num(raw, 'getReadySec', FIELDS.getReadySec, d.getReadySec),
      capSec: num(raw, 'capSec', FIELDS.amrapCapSec, d.capSec),
    };
  },
  intervals(input) {
    const d = defaultConfigs().intervals;
    const raw = recordFor('intervals', input);
    if (!raw) return d;
    return {
      mode: 'intervals',
      getReadySec: num(raw, 'getReadySec', FIELDS.getReadySec, d.getReadySec),
      workSec: num(raw, 'workSec', FIELDS.workSec, d.workSec),
      restSec: num(raw, 'restSec', FIELDS.restSec, d.restSec),
      rounds: num(raw, 'rounds', FIELDS.intervalRounds, d.rounds),
      sets: num(raw, 'sets', FIELDS.sets, d.sets),
      setRestSec: num(raw, 'setRestSec', FIELDS.setRestSec, d.setRestSec),
      finalRest: bool(raw, 'finalRest', d.finalRest),
    };
  },
};

export function validateConfig<M extends ModeId>(mode: M, raw: unknown): ConfigOf<M> {
  return VALIDATORS[mode](raw);
}

/** Re-validates an in-memory config (e.g. on Start: drops empty labels, clamps values). */
export function sanitizeConfig(config: ModeConfig): ModeConfig {
  return validateConfig(config.mode, config);
}

export function validateSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  if (!isRecord(raw)) return { ...d };
  return {
    beeps: bool(raw, 'beeps', d.beeps),
    volume: num(raw, 'volume', FIELDS.volume, d.volume),
    countdownBeeps: bool(raw, 'countdownBeeps', d.countdownBeeps),
    flash: bool(raw, 'flash', d.flash),
  };
}
