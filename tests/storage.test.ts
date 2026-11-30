// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultConfigs, DEFAULT_SETTINGS, MODE_IDS } from '../src/modes/defaults';
import {
  browserStorage,
  configKey,
  createStore,
  SETTINGS_KEY,
  type StorageLike,
} from '../src/platform/storage';

class ThrowingStorage implements StorageLike {
  getItem(): string | null {
    throw new Error('SecurityError');
  }
  setItem(): void {
    throw new Error('QuotaExceededError');
  }
}

describe('storage keys', () => {
  it('uses the versioned keys from SPEC §9.2', () => {
    expect(SETTINGS_KEY).toBe('gymtimer.v1.settings');
    expect(MODE_IDS.map(configKey)).toEqual([
      'gymtimer.v1.config.stopwatch',
      'gymtimer.v1.config.emom',
      'gymtimer.v1.config.amrap',
      'gymtimer.v1.config.intervals',
    ]);
  });
});

describe('createStore with localStorage', () => {
  beforeEach(() => window.localStorage.clear());

  it('returns defaults when nothing is stored', () => {
    const store = createStore(browserStorage());
    expect(store.loadSettings()).toEqual(DEFAULT_SETTINGS);
    for (const mode of MODE_IDS) expect(store.loadConfig(mode)).toEqual(defaultConfigs()[mode]);
  });

  it('round-trips settings and the last-used config per mode', () => {
    const store = createStore(browserStorage());
    const settings = { beeps: false, volume: 25, countdownBeeps: false, flash: true };
    store.saveSettings(settings);
    const emom = { ...defaultConfigs().emom, rounds: 20, labels: ['Row', 'Bike'] };
    store.saveConfig(emom);

    const fresh = createStore(browserStorage());
    expect(fresh.loadSettings()).toEqual(settings);
    expect(fresh.loadConfig('emom')).toEqual(emom);
    expect(fresh.loadConfig('amrap')).toEqual(defaultConfigs().amrap);
    expect(JSON.parse(window.localStorage.getItem('gymtimer.v1.config.emom') ?? '')).toEqual(emom);
  });

  it('sanitizes configs on save (no empty labels persisted)', () => {
    const store = createStore(browserStorage());
    store.saveConfig({ ...defaultConfigs().emom, labels: ['Row', '  '] });
    expect(store.loadConfig('emom').labels).toEqual(['Row']);
  });

  it('falls back to defaults for corrupt JSON', () => {
    window.localStorage.setItem(SETTINGS_KEY, '{not json');
    window.localStorage.setItem(configKey('amrap'), 'undefined');
    window.localStorage.setItem(configKey('emom'), '');
    const store = createStore(browserStorage());
    expect(store.loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(store.loadConfig('amrap')).toEqual(defaultConfigs().amrap);
    expect(store.loadConfig('emom')).toEqual(defaultConfigs().emom);
  });

  it('validates and clamps stored values on load', () => {
    window.localStorage.setItem(
      configKey('amrap'),
      JSON.stringify({ mode: 'amrap', getReadySec: 999, capSec: 30 }),
    );
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ beeps: false, volume: 900 }));
    window.localStorage.setItem(configKey('intervals'), JSON.stringify({ mode: 'emom' }));
    const store = createStore(browserStorage());
    expect(store.loadConfig('amrap')).toEqual({ mode: 'amrap', getReadySec: 60, capSec: 60 });
    expect(store.loadSettings()).toEqual({ ...DEFAULT_SETTINGS, beeps: false, volume: 100 });
    expect(store.loadConfig('intervals')).toEqual(defaultConfigs().intervals);
  });
});

describe('createStore without working storage', () => {
  it('works with storage missing (null)', () => {
    const store = createStore(null);
    expect(store.loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(store.loadConfig('stopwatch')).toEqual(defaultConfigs().stopwatch);
    expect(() => store.saveSettings(DEFAULT_SETTINGS)).not.toThrow();
    expect(() => store.saveConfig(defaultConfigs().emom)).not.toThrow();
  });

  it('works when getItem/setItem throw', () => {
    const store = createStore(new ThrowingStorage());
    expect(store.loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(store.loadConfig('intervals')).toEqual(defaultConfigs().intervals);
    expect(() => store.saveSettings({ ...DEFAULT_SETTINGS, volume: 10 })).not.toThrow();
    expect(() => store.saveConfig(defaultConfigs().amrap)).not.toThrow();
  });
});

describe('browserStorage', () => {
  const original = Object.getOwnPropertyDescriptor(window, 'localStorage');

  afterEach(() => {
    if (original) Object.defineProperty(window, 'localStorage', original);
  });

  it('returns null when accessing window.localStorage throws', () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: access denied');
      },
    });
    expect(browserStorage()).toBeNull();
    const store = createStore(browserStorage());
    expect(store.loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('returns null when window.localStorage is missing', () => {
    Object.defineProperty(window, 'localStorage', { configurable: true, value: undefined });
    expect(browserStorage()).toBeNull();
  });
});
