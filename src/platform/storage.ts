import type { ConfigOf, ModeConfig, ModeId } from '../engine/types';
import type { Settings } from '../modes/defaults';
import { sanitizeConfig, validateConfig, validateSettings } from '../modes/validate';

/**
 * Versioned localStorage persistence. Every read and write is wrapped in try/catch and
 * every value is validated on load, so the app works fully when storage is unavailable.
 * Only the alert settings and the last-used config per mode are persisted.
 */

export const SETTINGS_KEY = 'gymtimer.v1.settings';

export function configKey(mode: ModeId): string {
  return `gymtimer.v1.config.${mode}`;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** `window.localStorage`, or null when it is missing or access throws (privacy modes). */
export function browserStorage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null);
  } catch {
    return null;
  }
}

export interface Store {
  loadSettings(): Settings;
  saveSettings(settings: Settings): void;
  loadConfig<M extends ModeId>(mode: M): ConfigOf<M>;
  saveConfig(config: ModeConfig): void;
}

export function createStore(storage: StorageLike | null): Store {
  function read(key: string): unknown {
    if (!storage) return undefined;
    try {
      const raw = storage.getItem(key);
      return raw === null ? undefined : (JSON.parse(raw) as unknown);
    } catch {
      return undefined;
    }
  }

  function write(key: string, value: unknown): void {
    if (!storage) return;
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {
      /* Quota exceeded or storage disabled: settings simply are not remembered. */
    }
  }

  return {
    loadSettings: () => validateSettings(read(SETTINGS_KEY)),
    saveSettings: (settings) => write(SETTINGS_KEY, validateSettings(settings)),
    loadConfig: (mode) => validateConfig(mode, read(configKey(mode))),
    saveConfig: (config) => write(configKey(config.mode), sanitizeConfig(config)),
  };
}
