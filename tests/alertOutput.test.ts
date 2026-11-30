import { describe, expect, it } from 'vitest';
import type { BeepOptions } from '../src/audio/beeper';
import type { Alert } from '../src/engine/types';
import { DEFAULT_SETTINGS, type Settings } from '../src/modes/defaults';
import {
  createAlertOutput,
  toneOf,
  type BeeperLike,
  type FlashTone,
} from '../src/platform/alertOutput';

class FakeBeeper implements BeeperLike {
  readonly calls: string[] = [];
  readonly beepOptions: (BeepOptions | undefined)[] = [];
  ensureRunning(): Promise<void> {
    this.calls.push('ensureRunning');
    return Promise.resolve();
  }
  countdownBeep(): boolean {
    this.calls.push('countdownBeep');
    return true;
  }
  transitionBeep(): boolean {
    this.calls.push('transitionBeep');
    return true;
  }
  beep(options?: BeepOptions): boolean {
    this.calls.push('beep');
    this.beepOptions.push(options);
    return true;
  }
}

interface FlashCall {
  tone: FlashTone;
  opacity: number;
  durationMs: number;
  delayMs: number;
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function setup(overrides: Partial<Settings> = {}) {
  const beeper = new FakeBeeper();
  const flashes: FlashCall[] = [];
  const output = createAlertOutput({
    beeper,
    flash: (tone, opacity, durationMs, delayMs) =>
      flashes.push({ tone, opacity, durationMs, delayMs }),
    settings: () => ({ ...DEFAULT_SETTINGS, ...overrides }),
  });
  return { beeper, flashes, output };
}

const countdown: Alert = { kind: 'countdown', secondsLeft: 3, phase: 'work' };
const toRest: Alert = { kind: 'transition', to: 'rest' };
const complete: Alert = { kind: 'complete' };

describe('toneOf', () => {
  it('maps phases to colours: green work, amber rest and set-rest, blue prep', () => {
    expect(toneOf('work')).toBe('work');
    expect(toneOf('rest')).toBe('rest');
    expect(toneOf('set-rest')).toBe('rest');
    expect(toneOf('get-ready')).toBe('prep');
  });
});

describe('alert output mapping (SPEC §5.7)', () => {
  it('countdown → ensureRunning then countdownBeep, plus a 150 ms 35% flash in the current phase colour', async () => {
    const { beeper, flashes, output } = setup();
    output.play([{ kind: 'countdown', secondsLeft: 2, phase: 'get-ready' }]);
    await flush();
    expect(beeper.calls).toEqual(['ensureRunning', 'countdownBeep']);
    expect(flashes).toEqual([{ tone: 'prep', opacity: 0.35, durationMs: 150, delayMs: 0 }]);
  });

  it('transition → transitionBeep and a 300 ms full flash in the new phase colour', async () => {
    const { beeper, flashes, output } = setup();
    output.play([toRest]);
    await flush();
    expect(beeper.calls).toEqual(['ensureRunning', 'transitionBeep']);
    expect(flashes).toEqual([{ tone: 'rest', opacity: 1, durationMs: 300, delayMs: 0 }]);
  });

  it('complete → transitionBeep twice 500 ms apart, and two 300 ms white flashes', async () => {
    const { beeper, flashes, output } = setup();
    output.play([complete]);
    await flush();
    expect(beeper.calls).toEqual(['ensureRunning', 'transitionBeep', 'beep']);
    expect(beeper.beepOptions).toEqual([{ freq: 1320, durationMs: 400, delaySec: 0.5 }]);
    expect(flashes).toEqual([
      { tone: 'white', opacity: 1, durationMs: 300, delayMs: 0 },
      { tone: 'white', opacity: 1, durationMs: 300, delayMs: 500 },
    ]);
  });

  it('beeps off → flashes only', async () => {
    const { beeper, flashes, output } = setup({ beeps: false });
    output.play([countdown, toRest, complete]);
    await flush();
    expect(beeper.calls).toEqual([]);
    expect(flashes).toHaveLength(4);
  });

  it('countdown beeps off → no countdown beep, but transitions still beep and countdowns still flash', async () => {
    const { beeper, flashes, output } = setup({ countdownBeeps: false });
    output.play([countdown, toRest]);
    await flush();
    expect(beeper.calls).toEqual(['ensureRunning', 'transitionBeep']);
    expect(flashes.map((f) => f.opacity)).toEqual([0.35, 1]);
  });

  it('flash off → beeps only', async () => {
    const { beeper, flashes, output } = setup({ flash: false });
    output.play([countdown, toRest, complete]);
    await flush();
    expect(flashes).toEqual([]);
    expect(beeper.calls.filter((c) => c === 'ensureRunning')).toHaveLength(3);
  });

  it('everything off → nothing at all', async () => {
    const { beeper, flashes, output } = setup({ beeps: false, flash: false });
    output.play([countdown, toRest, complete]);
    await flush();
    expect(beeper.calls).toEqual([]);
    expect(flashes).toEqual([]);
  });

  it('reads the settings at play time', async () => {
    const beeper = new FakeBeeper();
    let settings: Settings = { ...DEFAULT_SETTINGS };
    const output = createAlertOutput({ beeper, flash: () => undefined, settings: () => settings });
    output.play([toRest]);
    settings = { ...settings, beeps: false };
    output.play([toRest]);
    await flush();
    expect(beeper.calls).toEqual(['ensureRunning', 'transitionBeep']);
  });
});
