import type { BeepOptions } from '../audio/beeper';
import type { Alert, TimerPhase } from '../engine/types';
import type { Settings } from '../modes/defaults';

/**
 * Maps engine alerts to beeps and screen flashes, respecting the alert settings (SPEC §5.7).
 * `beeper.ensureRunning()` (which re-asserts the ambient audio session) runs before every beep.
 */

export type PhaseTone = 'work' | 'rest' | 'prep';
export type FlashTone = PhaseTone | 'white';

export function toneOf(phase: TimerPhase): PhaseTone {
  switch (phase) {
    case 'get-ready':
      return 'prep';
    case 'work':
      return 'work';
    case 'rest':
    case 'set-rest':
      return 'rest';
  }
}

export interface BeeperLike {
  ensureRunning(): Promise<void>;
  countdownBeep(): boolean;
  transitionBeep(): boolean;
  beep(options?: BeepOptions): boolean;
}

export type FlashFn = (
  tone: FlashTone,
  opacity: number,
  durationMs: number,
  delayMs: number,
) => void;

export interface AlertOutput {
  play(alerts: readonly Alert[]): void;
}

export const COUNTDOWN_FLASH = { opacity: 0.35, durationMs: 150 } as const;
export const TRANSITION_FLASH = { opacity: 1, durationMs: 300 } as const;
export const COMPLETE_GAP_MS = 500;

export function createAlertOutput(deps: {
  beeper: BeeperLike;
  flash: FlashFn;
  settings: () => Settings;
}): AlertOutput {
  const { beeper, flash } = deps;

  function beep(play: () => void): void {
    beeper
      .ensureRunning()
      .then(play)
      .catch(() => undefined);
  }

  return {
    play(alerts) {
      const settings = deps.settings();
      for (const alert of alerts) {
        switch (alert.kind) {
          case 'countdown':
            if (settings.beeps && settings.countdownBeeps) beep(() => beeper.countdownBeep());
            if (settings.flash) {
              flash(toneOf(alert.phase), COUNTDOWN_FLASH.opacity, COUNTDOWN_FLASH.durationMs, 0);
            }
            break;

          case 'transition':
            if (settings.beeps) beep(() => beeper.transitionBeep());
            if (settings.flash) {
              flash(toneOf(alert.to), TRANSITION_FLASH.opacity, TRANSITION_FLASH.durationMs, 0);
            }
            break;

          case 'complete':
            if (settings.beeps) {
              beep(() => {
                beeper.transitionBeep();
                beeper.beep({ freq: 1320, durationMs: 400, delaySec: COMPLETE_GAP_MS / 1000 });
              });
            }
            if (settings.flash) {
              flash('white', TRANSITION_FLASH.opacity, TRANSITION_FLASH.durationMs, 0);
              flash(
                'white',
                TRANSITION_FLASH.opacity,
                TRANSITION_FLASH.durationMs,
                COMPLETE_GAP_MS,
              );
            }
            break;
        }
      }
    },
  };
}
