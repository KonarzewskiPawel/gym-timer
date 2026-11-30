import { describe, expect, it } from 'vitest';
import {
  adjustRounds,
  createTimer,
  finish,
  lap,
  offsetAt,
  pause,
  reset,
  resume,
  start,
  tick,
  view,
} from '../src/engine/engine';
import type { TimerState, TimerView } from '../src/engine/types';
import { defaultConfigs } from '../src/modes/defaults';
import { amrap, emom, intervals, runTicks, started, stopwatch } from './helpers';

/** The parts of the view that must be identical across a pause. */
function frozen(v: TimerView): Omit<TimerView, 'status'> {
  const { status, ...rest } = v;
  return rest;
}

describe('lifecycle and get-ready', () => {
  it('get-ready of 10 s: preparing until 10 000 ms, then running with workoutElapsedMs 0 at the boundary', () => {
    const { clock, state: s0 } = started(emom({ getReadySec: 10 }));
    expect(s0.status).toBe('preparing');
    expect(s0.phase).toBe('get-ready');

    clock.set(9_999);
    let state = tick(s0, clock.now()).state;
    expect(state.status).toBe('preparing');
    expect(view(state, clock.now())).toMatchObject({
      status: 'preparing',
      phase: 'get-ready',
      remainingMs: 1,
      workoutElapsedMs: 0,
    });

    clock.set(10_000);
    state = tick(state, clock.now()).state;
    expect(state.status).toBe('running');
    expect(state.phase).toBe('work');
    expect(view(state, clock.now())).toMatchObject({
      status: 'running',
      phase: 'work',
      workoutElapsedMs: 0,
      remainingMs: 60_000,
      round: 1,
      totalRounds: 10,
    });

    clock.set(10_500);
    expect(view(state, clock.now()).workoutElapsedMs).toBe(500);
  });

  it('starts directly in running when getReadySec is 0', () => {
    const { state } = started(amrap());
    expect(state.status).toBe('running');
    expect(state.phase).toBe('work');
  });

  it('idle view has no phase and previews the first workout segment', () => {
    const v = view(createTimer(emom({ getReadySec: 10, labels: ['Row'] })), 123_456);
    expect(v).toMatchObject({
      status: 'idle',
      phase: null,
      remainingMs: 60_000,
      workoutElapsedMs: 0,
      workoutTotalMs: 600_000,
      round: 1,
      label: 'Row',
    });
  });

  it('view agrees with the state tick would produce (render never needs a tick)', () => {
    const { clock, state: s0 } = started(intervals({ getReadySec: 10 }));
    let state = s0;
    for (let t = 0; t <= 260_000; t += 777) {
      clock.set(t);
      const before = view(state, t);
      state = tick(state, t).state;
      expect(view(state, t)).toEqual(before);
    }
  });
});

describe('pause / resume', () => {
  it('pause during get-ready, advance 60 s, resume: remaining get-ready is unchanged', () => {
    const { clock, state: s0 } = started(amrap({ getReadySec: 10 }));
    clock.set(3_250);
    let state = tick(s0, clock.now()).state;
    state = pause(state, clock.now());
    expect(state.status).toBe('paused');
    expect(state.pausedFrom).toBe('preparing');
    expect(view(state, clock.now()).remainingMs).toBe(6_750);

    clock.advance(60_000);
    expect(view(state, clock.now()).remainingMs).toBe(6_750);
    state = resume(state, clock.now());
    expect(state.status).toBe('preparing');
    expect(view(state, clock.now())).toMatchObject({
      status: 'preparing',
      phase: 'get-ready',
      remainingMs: 6_750,
      workoutElapsedMs: 0,
    });
    expect(tick(state, clock.now()).state.status).toBe('preparing');
  });

  it('pause mid-work, advance 5 min, resume: phase, round and remaining time are identical', () => {
    const { clock, state: s0 } = started(intervals({ getReadySec: 10 }));
    // get-ready [0,10s) w1 [10,30) r1 [30,40) w2 [40,60) r2 [60,70) w3 [70,90): 6.6 s left.
    let state = runTicks(s0, clock, 83_400).state;
    state = pause(state, clock.now());
    const atPause = view(state, clock.now());
    expect(atPause.status).toBe('paused');
    expect(atPause.phase).toBe('work');
    expect(atPause.round).toBe(3);
    expect(atPause.remainingMs).toBe(6_600);

    clock.advance(5 * 60_000);
    expect(frozen(view(state, clock.now()))).toEqual(frozen(atPause));

    state = resume(state, clock.now());
    expect(state.status).toBe('running');
    expect(frozen(view(state, clock.now()))).toEqual(frozen(atPause));
    expect(view(state, clock.now() + 1_000).remainingMs).toBe((atPause.remainingMs ?? 0) - 1_000);
  });

  it('100 pause/resume cycles produce no drift (exact ms)', () => {
    const { clock, state: s0 } = started(emom({ intervalSec: 600, rounds: 99 }));
    let state = s0;
    let running = 0;
    for (let i = 0; i < 100; i++) {
      const runFor = 37 + ((i * 13) % 211);
      clock.advance(runFor);
      running += runFor;
      state = tick(state, clock.now()).state;
      state = pause(state, clock.now());
      clock.advance(1_000 + i * 7);
      state = resume(state, clock.now());
    }
    expect(offsetAt(state, clock.now())).toBe(running);
    expect(view(state, clock.now()).workoutElapsedMs).toBe(running);
  });

  it('pause is valid only in preparing/running; resume only in paused', () => {
    const idle = createTimer(amrap());
    expect(pause(idle, 0)).toBe(idle);
    expect(resume(idle, 0)).toBe(idle);

    const { clock, state: running } = started(amrap());
    expect(resume(running, clock.now())).toBe(running);

    const paused = pause(running, 1_000);
    expect(pause(paused, 2_000)).toBe(paused);
  });

  it('pause after the timeline has ended (before the tick notices) is a no-op', () => {
    const { state } = started(amrap({ capSec: 60 }));
    expect(pause(state, 60_050)).toBe(state);
    expect(tick(state, 60_050).state.status).toBe('completed');
  });

  it('pause right after get-ready ended (tick lag) records pausedFrom running', () => {
    const { state } = started(amrap({ getReadySec: 10 }));
    const paused = pause(state, 10_050);
    expect(paused.pausedFrom).toBe('running');
    expect(paused.phase).toBe('work');
    expect(resume(paused, 20_000).status).toBe('running');
  });
});

describe('reset', () => {
  it('preserves the config and clears laps, rounds and timing', () => {
    const config = stopwatch(0);
    const { clock, state: s0 } = started(config);
    clock.set(5_000);
    let state = lap(tick(s0, clock.now()).state, clock.now());
    expect(state.laps).toHaveLength(1);
    state = reset(state);
    expect(state.config).toBe(config);
    expect(state).toMatchObject({
      status: 'idle',
      phase: null,
      anchorMs: null,
      pausedOffsetMs: null,
      pausedFrom: null,
      endOffsetMs: null,
      lastProcessedOffsetMs: 0,
      completionFired: false,
      laps: [],
      amrapRounds: 0,
    });
    expect(state).toEqual(createTimer(config));
  });

  it('clears AMRAP rounds and completion, from completed', () => {
    const { clock, state: s0 } = started(amrap({ capSec: 60 }));
    let state = adjustRounds(adjustRounds(s0, 1), 1);
    clock.set(70_000);
    state = tick(state, clock.now()).state;
    expect(state.status).toBe('completed');
    state = reset(state);
    expect(state).toEqual(createTimer(state.config));
    expect(reset(state)).toBe(state);
  });

  it('a reset timer can be started again', () => {
    const { clock, state: s0 } = started(amrap({ capSec: 60 }));
    clock.set(30_000);
    const again = start(reset(tick(s0, clock.now()).state), clock.now());
    expect(view(again, clock.now()).remainingMs).toBe(60_000);
  });
});

describe('AMRAP rounds', () => {
  it('counter never goes below 0', () => {
    const { state: s0 } = started(amrap());
    let state = adjustRounds(s0, -1);
    expect(state.amrapRounds).toBe(0);
    expect(state).toBe(s0);
    state = adjustRounds(adjustRounds(state, 1), 1);
    expect(state.amrapRounds).toBe(2);
    state = adjustRounds(state, -5);
    expect(state.amrapRounds).toBe(0);
  });

  it('adjustRounds works in running, paused and completed, not before the workout begins', () => {
    const idle = createTimer(amrap({ getReadySec: 10 }));
    expect(adjustRounds(idle, 1)).toBe(idle);

    const preparing = start(idle, 0);
    expect(adjustRounds(preparing, 1)).toBe(preparing);
    const pausedInGetReady = pause(preparing, 1_000);
    expect(adjustRounds(pausedInGetReady, 1)).toBe(pausedInGetReady);

    let state = tick(preparing, 10_000).state;
    state = adjustRounds(state, 1);
    expect(state.amrapRounds).toBe(1);
    state = adjustRounds(pause(state, 20_000), 1);
    expect(state.amrapRounds).toBe(2);
    state = tick(resume(state, 30_000), 30_000 + 12 * 60_000).state;
    expect(state.status).toBe('completed');
    state = adjustRounds(state, -1);
    expect(state.amrapRounds).toBe(1);
    expect(view(state, 1e9).amrapRounds).toBe(1);
  });

  it('is ignored for other modes and non-finite deltas', () => {
    const { state } = started(emom());
    expect(adjustRounds(state, 1)).toBe(state);
    const { state: a } = started(amrap());
    expect(adjustRounds(a, Number.NaN)).toBe(a);
  });
});

describe('stopwatch', () => {
  it('lap and split values are correct', () => {
    const { clock, state: s0 } = started(stopwatch(10));
    let state = s0;
    clock.set(5_000);
    state = lap(state, clock.now()); // still in get-ready
    expect(state.laps).toHaveLength(0);

    clock.set(10_000 + 12_300);
    state = lap(tick(state, clock.now()).state, clock.now());
    clock.set(10_000 + 30_000);
    state = lap(state, clock.now());
    clock.set(10_000 + 31_050);
    state = lap(state, clock.now());

    expect(state.laps).toEqual([
      { index: 1, lapMs: 12_300, splitMs: 12_300 },
      { index: 2, lapMs: 17_700, splitMs: 30_000 },
      { index: 3, lapMs: 1_050, splitMs: 31_050 },
    ]);
    expect(view(state, clock.now()).laps).toBe(state.laps);
  });

  it('lap is not recorded while paused or in other modes', () => {
    const { clock, state: s0 } = started(stopwatch(0));
    clock.set(1_000);
    const paused = pause(s0, clock.now());
    expect(lap(paused, 2_000)).toBe(paused);
    const { state: e } = started(emom());
    expect(lap(e, 5_000)).toBe(e);
  });

  it('finish → completed with the final time frozen', () => {
    const { clock, state: s0 } = started(stopwatch(10));
    clock.set(10_000 + 95_400);
    let state = tick(s0, clock.now()).state;
    state = finish(state, clock.now());
    expect(state.status).toBe('completed');
    const final = view(state, clock.now());
    expect(final).toMatchObject({ status: 'completed', phase: 'work', workoutElapsedMs: 95_400 });
    expect(final.remainingMs).toBeNull();
    expect(final.workoutTotalMs).toBeNull();

    clock.advance(10 * 60_000);
    expect(view(state, clock.now())).toEqual(final);
    expect(tick(state, clock.now())).toEqual({ state, alerts: [] });
  });

  it('finish works while paused and is refused during get-ready or in other modes', () => {
    const { clock, state: s0 } = started(stopwatch(10));
    clock.set(4_000);
    expect(finish(s0, clock.now())).toBe(s0);
    clock.set(25_000);
    const paused = pause(tick(s0, clock.now()).state, clock.now());
    clock.advance(60_000);
    const done = finish(paused, clock.now());
    expect(done.status).toBe('completed');
    expect(view(done, clock.now()).workoutElapsedMs).toBe(15_000);
    expect(finish(done, clock.now())).toBe(done);

    const { state: a } = started(amrap());
    expect(finish(a, 1_000)).toBe(a);
  });

  it('the open-ended work segment never completes on its own', () => {
    const { clock, state: s0 } = started(stopwatch(0));
    clock.set(10 * 3_600_000);
    const { state, alerts } = tick(s0, clock.now());
    expect(state.status).toBe('running');
    expect(alerts).toEqual([]);
    expect(view(state, clock.now()).workoutElapsedMs).toBe(10 * 3_600_000);
  });
});

describe('end of timeline', () => {
  it('countdown remainingMs is never negative, including at and after the end', () => {
    const { clock, state: s0 } = started(intervals({ getReadySec: 5 }));
    let state = s0;
    for (let t = 0; t <= 300_000; t += 250) {
      clock.set(t);
      state = tick(state, t).state;
      const v = view(state, t);
      expect(v.remainingMs).not.toBeNull();
      expect(v.remainingMs ?? -1).toBeGreaterThanOrEqual(0);
      expect(v.workoutElapsedMs).toBeLessThanOrEqual(v.workoutTotalMs ?? 0);
    }
    expect(state.status).toBe('completed');
    expect(view(state, 300_000).remainingMs).toBe(0);
  });

  it('a tick far past the end → completed with the final values frozen', () => {
    const config = emom({ getReadySec: 10, rounds: 3 });
    const { state: s0 } = started(config);
    const { state, alerts } = tick(s0, 10 * 3_600_000);
    expect(state.status).toBe('completed');
    expect(alerts).toEqual([]);
    const final = view(state, 10 * 3_600_000);
    expect(final).toMatchObject({
      status: 'completed',
      phase: 'work',
      segmentIndex: 3,
      remainingMs: 0,
      segmentElapsedMs: 60_000,
      workoutElapsedMs: 180_000,
      workoutTotalMs: 180_000,
      round: 3,
      totalRounds: 3,
    });
    expect(view(state, 20 * 3_600_000)).toEqual(final);
  });

  it('view shows completed (frozen at 0) before the tick catches up', () => {
    const { state } = started(amrap({ capSec: 60 }));
    expect(view(state, 61_000)).toMatchObject({ status: 'completed', remainingMs: 0 });
  });
});

describe('invalid commands return the state unchanged', () => {
  it('covers every command in the wrong status', () => {
    const idle = createTimer(defaultConfigs().amrap);
    const { state: running } = started(amrap());
    const completed = tick(running, 1e9).state;

    expect(resume(running, 5)).toBe(running);
    expect(start(running, 5)).toBe(running);
    expect(start(completed, 5)).toBe(completed);
    expect(pause(completed, 5)).toBe(completed);
    expect(resume(completed, 5)).toBe(completed);
    expect(lap(idle, 5)).toBe(idle);
    expect(finish(idle, 5)).toBe(idle);
    expect(tick(idle, 5).state).toBe(idle);
    expect(tick(completed, 5).state).toBe(completed);
    expect(reset(idle)).toBe(idle);
  });

  it('does not throw on a paused state with missing data', () => {
    const broken: TimerState = { ...started(amrap()).state, status: 'paused' };
    expect(resume(broken, 10)).toBe(broken);
  });
});
