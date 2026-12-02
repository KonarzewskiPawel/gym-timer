import { describe, expect, it } from 'vitest';
import {
  adjustRounds,
  createTimer,
  pause,
  resume,
  skipNext,
  skipPrev,
  start,
  tick,
  view,
} from '../src/engine/engine';
import type { Alert, TimerState } from '../src/engine/types';
import { amrap, emom, intervals, runTicks, started, stopwatch, type FiredAlert } from './helpers';

const TRANSITION: Alert = { kind: 'transition', to: 'work' };
const COMPLETE: Alert[] = [{ kind: 'complete' }];
/** Jumps are silent: no beep and no flash, ever. */
const SILENT: Alert[] = [];

const at = (fired: FiredAlert[]): [number, Alert][] => fired.map((f) => [f.atOffset, f.alert]);

/** The alerts a 60 s EMOM round ending at `end` fires: 3 countdowns, then the boundary alert. */
function emomRoundEnd(end: number, boundary: Alert = TRANSITION): [number, Alert][] {
  return [
    [end - 3_000, { kind: 'countdown', secondsLeft: 3, phase: 'work' }],
    [end - 2_000, { kind: 'countdown', secondsLeft: 2, phase: 'work' }],
    [end - 1_000, { kind: 'countdown', secondsLeft: 1, phase: 'work' }],
    [end, boundary],
  ];
}

/** EMOM 10 × 60 s, no get-ready, ticked every 100 ms up to 0:25 into round 3 (offset 145 s). */
function emomInRound3() {
  const { clock, state: s0 } = started(emom());
  const { state } = runTicks(s0, clock, 145_000);
  expect(view(state, clock.now())).toMatchObject({ round: 3, remainingMs: 35_000 });
  return { clock, state };
}

describe('skipNext', () => {
  it('EMOM 10 × 60 s: Next at 0:25 into round 3 → round 4 with 60 s left; no round-3 countdowns fire', () => {
    const { clock, state } = emomInRound3();
    const result = skipNext(state, clock.now());

    expect(result.alerts).toEqual(SILENT);
    expect(result.state.status).toBe('running');
    expect(result.state.lastProcessedOffsetMs).toBe(180_000);
    expect(view(result.state, clock.now())).toMatchObject({
      status: 'running',
      phase: 'work',
      round: 4,
      totalRounds: 10,
      remainingMs: 60_000,
      segmentElapsedMs: 0,
    });

    // Play out round 4: only its own countdowns and boundary fire, none from round 3 (177–180 s).
    const { state: after, fired } = runTicks(result.state, clock, clock.now() + 60_000);
    expect(at(fired)).toEqual(emomRoundEnd(240_000));
    expect(view(after, clock.now()).round).toBe(5);
  });

  it('from a rest segment → start of the next round’s work', () => {
    // Intervals 20/10: round 1 work [0,20), rest [20,30), round 2 work [30,50).
    const { clock, state: s0 } = started(intervals());
    const { state } = runTicks(s0, clock, 25_000);
    expect(view(state, clock.now())).toMatchObject({ phase: 'rest', round: 1 });

    const result = skipNext(state, clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(view(result.state, clock.now())).toMatchObject({
      phase: 'work',
      round: 2,
      remainingMs: 20_000,
      segmentIndex: 2,
    });
  });

  it('during get-ready → running in round 1 with full time; the get-ready alerts never fire', () => {
    const { clock, state: s0 } = started(emom({ getReadySec: 10 }));
    const { state } = runTicks(s0, clock, 4_000);
    expect(state.status).toBe('preparing');

    const result = skipNext(state, clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(result.state.status).toBe('running');
    expect(view(result.state, clock.now())).toMatchObject({
      status: 'running',
      phase: 'work',
      round: 1,
      remainingMs: 60_000,
      workoutElapsedMs: 0,
    });

    // Get-ready's 3-2-1 (7–9 s) and its transition (10 s) are behind the target.
    const { fired } = runTicks(result.state, clock, clock.now() + 60_000);
    expect(at(fired)).toEqual(emomRoundEnd(70_000));
  });

  it('on the last round → completed silently, and complete never fires later', () => {
    const { clock, state: s0 } = started(emom({ rounds: 3 }));
    const { state } = runTicks(s0, clock, 130_000);
    expect(view(state, clock.now()).round).toBe(3);

    const result = skipNext(state, clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(result.state).toMatchObject({
      status: 'completed',
      completionFired: true,
      endOffsetMs: 180_000,
      lastProcessedOffsetMs: 180_000,
    });
    expect(view(result.state, clock.now())).toMatchObject({
      status: 'completed',
      remainingMs: 0,
      round: 3,
      workoutElapsedMs: 180_000,
    });

    clock.advance(100);
    expect(tick(result.state, clock.now())).toEqual({ state: result.state, alerts: [] });
    clock.advance(100_000);
    expect(tick(result.state, clock.now()).alerts).toEqual([]);
    expect(skipNext(result.state, clock.now()).alerts).toEqual([]);
  });

  it('on the final rest of the last round (Tabata) → completed', () => {
    const { clock, state: s0 } = started(intervals());
    const { state } = runTicks(s0, clock, 235_000);
    expect(view(state, clock.now())).toMatchObject({ phase: 'rest', round: 8 });

    const result = skipNext(state, clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(result.state.status).toBe('completed');
    expect(view(result.state, clock.now())).toMatchObject({ phase: 'rest', remainingMs: 0 });
  });

  it('just before a boundary: the boundary transition is skipped too (no beep on the jump)', () => {
    const { clock, state: s0 } = started(emom());
    // Ticked to 59.95 s: the 3-2-1 have fired, the 60 s transition has not.
    const { state, fired } = runTicks(s0, clock, 59_950, 50);
    expect(at(fired)).toEqual(emomRoundEnd(60_000).slice(0, 3));

    const result = skipNext(state, clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(view(result.state, clock.now()).round).toBe(2);
    const { fired: later } = runTicks(result.state, clock, clock.now() + 2_000);
    expect(later).toEqual([]);
  });
});

describe('skipPrev', () => {
  it('in round 3 → round 2 restarts at full time and its countdowns fire again at the right offsets', () => {
    const { clock, state } = emomInRound3();
    const result = skipPrev(state, clock.now());

    expect(result.alerts).toEqual(SILENT);
    expect(result.state.lastProcessedOffsetMs).toBe(60_000);
    expect(view(result.state, clock.now())).toMatchObject({
      status: 'running',
      phase: 'work',
      round: 2,
      remainingMs: 60_000,
    });

    const { fired } = runTicks(result.state, clock, clock.now() + 60_000);
    expect(at(fired)).toEqual(emomRoundEnd(120_000));
  });

  it('from a rest → the previous round (the rest belongs to the round before it)', () => {
    // Intervals 20/10: round 2 rest is [50,60); Prev → round 1 work at 0.
    const { clock, state: s0 } = started(intervals());
    const { state } = runTicks(s0, clock, 55_000);
    expect(view(state, clock.now())).toMatchObject({ phase: 'rest', round: 2 });

    const result = skipPrev(state, clock.now());
    expect(view(result.state, clock.now())).toMatchObject({
      phase: 'work',
      round: 1,
      remainingMs: 20_000,
      segmentIndex: 0,
    });
  });

  it('in round 1 → round 1 restarts', () => {
    const { clock, state: s0 } = started(emom({ getReadySec: 10 }));
    const { state } = runTicks(s0, clock, 40_000);
    expect(view(state, clock.now())).toMatchObject({ round: 1, remainingMs: 30_000 });

    const result = skipPrev(state, clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(view(result.state, clock.now())).toMatchObject({
      status: 'running',
      phase: 'work',
      round: 1,
      remainingMs: 60_000,
      workoutElapsedMs: 0,
    });
    // Restarting at the boundary with get-ready: the get-ready → work transition stays fired once.
    const { fired } = runTicks(result.state, clock, clock.now() + 60_000);
    expect(at(fired)).toEqual(emomRoundEnd(70_000));
  });

  it('during get-ready → no change', () => {
    const { clock, state: s0 } = started(emom({ getReadySec: 10 }));
    const { state } = runTicks(s0, clock, 4_000);
    expect(skipPrev(state, clock.now())).toEqual({ state, alerts: [] });
    expect(skipPrev(state, clock.now()).state).toBe(state);

    const paused = pause(state, clock.now());
    expect(skipPrev(paused, clock.now()).state).toBe(paused);
  });

  it('on the last round → the previous round', () => {
    const { clock, state: s0 } = started(emom({ rounds: 3 }));
    const { state } = runTicks(s0, clock, 150_000);
    const result = skipPrev(state, clock.now());
    expect(view(result.state, clock.now())).toMatchObject({ round: 2, remainingMs: 60_000 });
  });
});

describe('Intervals 2 sets × 3 rounds (navigation crosses sets)', () => {
  // work 20 / rest 10 / set-rest 60, no final rest:
  // set 1: W1 [0,20) R [20,30) W2 [30,50) R [50,60) W3 [60,80) SET-REST [80,140)
  // set 2: W1 [140,160) R [160,170) W2 [170,190) R [190,200) W3 [200,220)
  const config = intervals({ rounds: 3, sets: 2, setRestSec: 60, finalRest: false });

  function runningAt(ms: number) {
    const { clock, state: s0 } = started(config);
    return { clock, state: runTicks(s0, clock, ms).state };
  }

  it.each([
    ['work', 70_000],
    ['set-rest', 100_000],
  ])('Next from round 3 of set 1 (during %s) → round 1 of set 2, set-rest skipped', (phase, ms) => {
    const { clock, state } = runningAt(ms);
    expect(view(state, clock.now())).toMatchObject({ phase, round: 3, set: 1 });

    const result = skipNext(state, clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(view(result.state, clock.now())).toMatchObject({
      phase: 'work',
      round: 1,
      set: 2,
      totalSets: 2,
      remainingMs: 20_000,
      workoutElapsedMs: 140_000,
    });
    // Nothing from the skipped set-rest fires (its countdown at 137 s, its transition at 140 s).
    const { fired } = runTicks(result.state, clock, clock.now() + 1_500);
    expect(fired).toEqual([]);
  });

  it('Prev from round 1 of set 2 → round 3 of set 1', () => {
    const { clock, state } = runningAt(150_000);
    expect(view(state, clock.now())).toMatchObject({ round: 1, set: 2 });

    const result = skipPrev(state, clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(view(result.state, clock.now())).toMatchObject({
      phase: 'work',
      round: 3,
      set: 1,
      remainingMs: 20_000,
    });
  });

  it('Prev from the set-rest → round 2 of set 1 (same rule as a rest)', () => {
    const { clock, state } = runningAt(100_000);
    const result = skipPrev(state, clock.now());
    expect(view(result.state, clock.now())).toMatchObject({ phase: 'work', round: 2, set: 1 });
  });

  it('Next through every round reaches completion after exactly 6 jumps', () => {
    const { clock, state: s0 } = runningAt(1_000);
    let state = s0;
    const rounds: string[] = [];
    for (let i = 0; i < 6; i++) {
      const v = view(state, clock.now());
      rounds.push(`${v.set}.${v.round}`);
      const result = skipNext(state, clock.now());
      expect(result.alerts).toEqual(SILENT);
      state = result.state;
      clock.advance(400);
      ({ state } = runTicks(state, clock, clock.now() + 400));
    }
    expect(rounds).toEqual(['1.1', '1.2', '1.3', '2.1', '2.2', '2.3']);
    expect(state.status).toBe('completed');
  });
});

describe('while paused', () => {
  it('Next → still paused at the new round with full time; resume continues with no drift', () => {
    const { clock, state: s0 } = emomInRound3();
    const paused = pause(s0, clock.now());
    clock.advance(10_000);

    const result = skipNext(paused, clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(result.state).toMatchObject({
      status: 'paused',
      pausedFrom: 'running',
      pausedOffsetMs: 180_000,
    });
    const frozen = view(result.state, clock.now());
    expect(frozen).toMatchObject({ status: 'paused', round: 4, remainingMs: 60_000 });
    clock.advance(30_000);
    expect(view(result.state, clock.now())).toEqual(frozen);

    const resumed = resume(result.state, clock.now());
    expect(view(resumed, clock.now())).toMatchObject({
      status: 'running',
      round: 4,
      remainingMs: 60_000,
    });
    const { state: later, fired } = runTicks(resumed, clock, clock.now() + 12_300);
    expect(fired).toEqual([]); // no transition replayed at the resume point
    expect(view(later, clock.now()).remainingMs).toBe(47_700);

    const { fired: rest } = runTicks(later, clock, clock.now() + 47_700);
    expect(at(rest)).toEqual(emomRoundEnd(240_000));
  });

  it('Prev → stays paused at the previous round', () => {
    const { clock, state: s0 } = emomInRound3();
    const result = skipPrev(pause(s0, clock.now()), clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(result.state).toMatchObject({ status: 'paused', pausedOffsetMs: 60_000 });
    expect(view(result.state, clock.now())).toMatchObject({ round: 2, remainingMs: 60_000 });
  });

  it('Next on the last round → completed (the only paused jump that leaves pause)', () => {
    const { clock, state: s0 } = started(emom({ rounds: 2 }));
    const { state } = runTicks(s0, clock, 90_000);
    const result = skipNext(pause(state, clock.now()), clock.now());
    expect(result.alerts).toEqual(SILENT);
    expect(result.state).toMatchObject({
      status: 'completed',
      pausedOffsetMs: null,
      pausedFrom: null,
    });
  });

  it('paused during get-ready, Next → paused at round 1, and resume runs the workout', () => {
    const { clock, state: s0 } = started(emom({ getReadySec: 10 }));
    const paused = pause(s0, 3_000);
    expect(paused.pausedFrom).toBe('preparing');
    clock.set(8_000);

    const result = skipNext(paused, clock.now());
    expect(result.state).toMatchObject({
      status: 'paused',
      pausedFrom: 'running',
      pausedOffsetMs: 10_000,
      phase: 'work',
    });
    expect(view(result.state, clock.now())).toMatchObject({ round: 1, remainingMs: 60_000 });

    clock.set(20_000);
    const resumed = resume(result.state, clock.now());
    expect(resumed.status).toBe('running');
    clock.advance(1_000);
    expect(view(resumed, clock.now())).toMatchObject({ round: 1, remainingMs: 59_000 });
  });
});

describe('alerts and bookkeeping', () => {
  it('jumps are silent (including the one that completes) and no stale alerts follow', () => {
    const { clock, state: s0 } = started(emom({ rounds: 5, getReadySec: 10 }));
    let state: TimerState = s0;
    const jumps: Alert[][] = [];
    const afterJumps: FiredAlert[] = [];

    const steps = [
      [2_000, skipNext],
      [59_500, skipNext], // just after round 1's 3-2-1, before its boundary
      [3_000, skipPrev],
      [500, skipNext],
      [58_900, skipPrev], // round 2 has fired its 3-2-1 → back to round 1
      [100, skipNext],
      [100, skipNext],
      [100, skipNext],
      [100, skipNext],
      [100, skipNext], // round 5 → complete
    ] as const;

    for (const [wait, command] of steps) {
      ({ state } = runTicks(state, clock, clock.now() + wait, 100));
      const result = command(state, clock.now());
      jumps.push(result.alerts);
      state = result.state;
      afterJumps.push(...runTicks(state, clock, clock.now() + 200, 100).fired);
    }

    expect(jumps).toEqual(Array<Alert[]>(10).fill(SILENT));
    expect(afterJumps).toEqual([]);
    expect(state.status).toBe('completed');
    expect(state.completionFired).toBe(true);
  });

  it('elapsed time follows the timeline: Next counts skipped time, Prev rewinds it', () => {
    const { clock, state } = emomInRound3();
    expect(view(state, clock.now()).workoutElapsedMs).toBe(145_000);
    const next = skipNext(state, clock.now()).state;
    expect(view(next, clock.now()).workoutElapsedMs).toBe(180_000);
    const back = skipPrev(next, clock.now()).state;
    expect(view(back, clock.now()).workoutElapsedMs).toBe(120_000);
    clock.advance(5_000);
    expect(view(back, clock.now()).workoutElapsedMs).toBe(125_000);
  });

  it('config, laps and AMRAP rounds are not affected', () => {
    const { clock, state } = emomInRound3();
    const result = skipNext(state, clock.now()).state;
    expect(result.config).toBe(state.config);
    expect(result.schedule).toBe(state.schedule);
    expect(result.laps).toBe(state.laps);
    expect(result.amrapRounds).toBe(state.amrapRounds);
    expect(result.completionFired).toBe(false);
  });
});

describe('invalid calls return the state unchanged with no alerts', () => {
  it('Stopwatch and AMRAP', () => {
    for (const config of [stopwatch(), stopwatch(10), amrap()]) {
      const s = start(createTimer(config), 0);
      for (const command of [skipNext, skipPrev]) {
        expect(command(s, 5_000)).toEqual({ state: s, alerts: [] });
        expect(command(s, 15_000).state).toBe(s);
        const p = pause(s, 5_000);
        expect(command(p, 6_000).state).toBe(p);
      }
    }
    const counted = adjustRounds(start(createTimer(amrap()), 0), 3);
    expect(skipNext(counted, 1_000).state.amrapRounds).toBe(3);
  });

  it('idle and completed EMOM/Intervals', () => {
    for (const config of [emom(), intervals()]) {
      const idle = createTimer(config);
      const completed = tick(start(createTimer(config), 0), 1e7).state;
      expect(completed.status).toBe('completed');
      for (const command of [skipNext, skipPrev]) {
        expect(command(idle, 5_000)).toEqual({ state: idle, alerts: [] });
        expect(command(completed, 1e7 + 5)).toEqual({ state: completed, alerts: [] });
      }
    }
  });

  it('after the timeline has ended but before the tick notices (the tick completes it)', () => {
    const { state } = started(emom({ rounds: 2 }));
    expect(skipNext(state, 120_000).state).toBe(state);
    expect(skipPrev(state, 125_000).state).toBe(state);
    expect(tick(state, 120_500).alerts).toEqual(COMPLETE);
  });

  it('a paused state with missing data', () => {
    const broken: TimerState = { ...started(emom()).state, status: 'paused' };
    expect(skipNext(broken, 10).state).toBe(broken);
    expect(skipPrev(broken, 10).state).toBe(broken);
  });
});

describe('commands act on the clock offset, not the last ticked status', () => {
  it('Prev right after get-ready ended (tick lag) restarts round 1', () => {
    const { state } = started(emom({ getReadySec: 10 }));
    expect(state.status).toBe('preparing');
    const result = skipPrev(state, 10_050);
    expect(result.alerts).toEqual(SILENT);
    expect(result.state.status).toBe('running');
    expect(view(result.state, 10_050)).toMatchObject({ round: 1, remainingMs: 60_000 });
  });
});
