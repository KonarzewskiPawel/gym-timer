import { FakeClock } from '../src/engine/clock';
import { createTimer, start, tick } from '../src/engine/engine';
import type { Alert, ConfigOf, ModeConfig, TimerState } from '../src/engine/types';
import { defaultConfigs } from '../src/modes/defaults';

export function emom(overrides: Partial<ConfigOf<'emom'>> = {}): ConfigOf<'emom'> {
  return { ...defaultConfigs().emom, getReadySec: 0, ...overrides };
}

export function intervals(overrides: Partial<ConfigOf<'intervals'>> = {}): ConfigOf<'intervals'> {
  return { ...defaultConfigs().intervals, getReadySec: 0, ...overrides };
}

export function amrap(overrides: Partial<ConfigOf<'amrap'>> = {}): ConfigOf<'amrap'> {
  return { ...defaultConfigs().amrap, getReadySec: 0, ...overrides };
}

export function stopwatch(getReadySec = 0): ConfigOf<'stopwatch'> {
  return { mode: 'stopwatch', getReadySec };
}

export interface FiredAlert {
  /** Timeline offset of the tick that emitted the alert. */
  atOffset: number;
  alert: Alert;
}

/** A started timer plus a fake clock whose time 0 is the anchor (so clock time == offset). */
export function started(config: ModeConfig, startAt = 0): { clock: FakeClock; state: TimerState } {
  const clock = new FakeClock(startAt);
  return { clock, state: start(createTimer(config), clock.now()) };
}

/** Ticks every `stepMs` until the clock reaches `untilMs`, collecting emitted alerts. */
export function runTicks(
  initial: TimerState,
  clock: FakeClock,
  untilMs: number,
  stepMs = 100,
): { state: TimerState; fired: FiredAlert[] } {
  let state = initial;
  const fired: FiredAlert[] = [];
  while (clock.now() + stepMs <= untilMs) {
    clock.advance(stepMs);
    const result = tick(state, clock.now());
    state = result.state;
    const anchor = state.anchorMs ?? 0;
    for (const alert of result.alerts) fired.push({ atOffset: clock.now() - anchor, alert });
  }
  return { state, fired };
}
