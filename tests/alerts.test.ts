import { describe, expect, it } from 'vitest';
import { buildAlertPoints, collectAlerts, STALE_MS } from '../src/engine/alerts';
import { pause, reset, resume, start, tick, view } from '../src/engine/engine';
import { buildSchedule } from '../src/engine/schedule';
import type { Alert } from '../src/engine/types';
import { emom, intervals, runTicks, started, stopwatch, type FiredAlert } from './helpers';

const kinds = (fired: FiredAlert[]): string[] => fired.map((f) => f.alert.kind);
const countdowns = (fired: FiredAlert[]) => fired.filter((f) => f.alert.kind === 'countdown');

describe('alert points', () => {
  it('countdown at E-3/E-2/E-1 s and a transition or complete at E', () => {
    const points = buildAlertPoints(buildSchedule(emom({ rounds: 2, getReadySec: 10 })));
    expect(points.map((p) => [p.offsetMs, p.alert])).toEqual([
      [7_000, { kind: 'countdown', secondsLeft: 3, phase: 'get-ready' }],
      [8_000, { kind: 'countdown', secondsLeft: 2, phase: 'get-ready' }],
      [9_000, { kind: 'countdown', secondsLeft: 1, phase: 'get-ready' }],
      [10_000, { kind: 'transition', to: 'work' }],
      [67_000, { kind: 'countdown', secondsLeft: 3, phase: 'work' }],
      [68_000, { kind: 'countdown', secondsLeft: 2, phase: 'work' }],
      [69_000, { kind: 'countdown', secondsLeft: 1, phase: 'work' }],
      [70_000, { kind: 'transition', to: 'work' }],
      [127_000, { kind: 'countdown', secondsLeft: 3, phase: 'work' }],
      [128_000, { kind: 'countdown', secondsLeft: 2, phase: 'work' }],
      [129_000, { kind: 'countdown', secondsLeft: 1, phase: 'work' }],
      [130_000, { kind: 'complete' }],
    ]);
  });

  it('transitions name the next phase (rest, set-rest, work)', () => {
    const points = buildAlertPoints(buildSchedule(intervals({ rounds: 2, sets: 2 })));
    const transitions = points
      .map((p) => p.alert)
      .filter((a): a is Extract<Alert, { kind: 'transition' }> => a.kind === 'transition')
      .map((a) => a.to);
    expect(transitions).toEqual(['rest', 'work', 'set-rest', 'work', 'rest', 'work', 'rest']);
  });

  it('the open-ended stopwatch segment has no points; only its get-ready does', () => {
    expect(buildAlertPoints(buildSchedule(stopwatch(0)))).toEqual([]);
    const points = buildAlertPoints(buildSchedule(stopwatch(10)));
    expect(points.map((p) => p.alert.kind)).toEqual([
      'countdown',
      'countdown',
      'countdown',
      'transition',
    ]);
    expect(points.at(-1)).toEqual({ offsetMs: 10_000, alert: { kind: 'transition', to: 'work' } });
  });

  it('countdown points do not exist in segments shorter than 3 s (they would cross into the previous segment)', () => {
    // work 2 s [0,2000), rest 1 s [2000,3000), work 2 s [3000,5000) — unvalidated, short segments.
    const schedule = buildSchedule(
      intervals({ workSec: 2, restSec: 1, rounds: 2, finalRest: false }),
    );
    const points = buildAlertPoints(schedule);
    for (const point of points) {
      if (point.alert.kind !== 'countdown') continue;
      const segment = schedule.find(
        (s) => s.startMs < point.offsetMs && point.offsetMs < s.startMs + (s.durationMs ?? 0),
      );
      expect(segment?.phase).toBe(point.alert.phase);
    }
    expect(points.map((p) => [p.offsetMs, p.alert.kind])).toEqual([
      [1_000, 'countdown'], // 2 s work: only "1"
      [2_000, 'transition'],
      [3_000, 'transition'], // 1 s rest: no countdown at all
      [4_000, 'countdown'],
      [5_000, 'complete'],
    ]);
  });

  it('a countdown is never placed at the very start of a segment (exactly 3 s)', () => {
    const points = buildAlertPoints(
      buildSchedule(intervals({ workSec: 3, restSec: 3, rounds: 1, finalRest: true })),
    );
    expect(points.map((p) => p.offsetMs)).toEqual([1_000, 2_000, 3_000, 4_000, 5_000, 6_000]);
  });
});

describe('collectAlerts', () => {
  const points = buildAlertPoints(buildSchedule(emom({ rounds: 2 })));

  it('uses a half-open window (from, to]', () => {
    expect(collectAlerts(points, 57_000, 57_999, 57_999)).toEqual([]);
    expect(collectAlerts(points, 56_999, 57_000, 57_000)).toEqual([
      { kind: 'countdown', secondsLeft: 3, phase: 'work' },
    ]);
  });

  it('emits at most one alert per kind (the latest), in timeline order', () => {
    // 57 000 and 58 000 are both fresh at 58 000: only the latest countdown is emitted.
    expect(collectAlerts(points, 56_900, 58_000, 58_000)).toEqual([
      { kind: 'countdown', secondsLeft: 2, phase: 'work' },
    ]);
    expect(collectAlerts(points, 58_100, 60_000, 60_000)).toEqual([
      { kind: 'countdown', secondsLeft: 1, phase: 'work' },
      { kind: 'transition', to: 'work' },
    ]);
  });

  it(`drops points older than STALE_MS (${STALE_MS} ms)`, () => {
    expect(collectAlerts(points, 59_500, 61_000, 61_000)).toEqual([
      { kind: 'transition', to: 'work' },
    ]);
    expect(collectAlerts(points, 59_500, 61_001, 61_001)).toEqual([]);
  });
});

describe('firing rule (tick)', () => {
  it('EMOM 3 × 60 s ticked every 100 ms → 3 countdowns per boundary, 2 transitions, 1 complete, each exactly once', () => {
    const { clock, state: s0 } = started(emom({ rounds: 3 }));
    const { state, fired } = runTicks(s0, clock, 200_000);
    expect(state.status).toBe('completed');
    expect(fired.map((f) => [f.atOffset, f.alert])).toEqual([
      [57_000, { kind: 'countdown', secondsLeft: 3, phase: 'work' }],
      [58_000, { kind: 'countdown', secondsLeft: 2, phase: 'work' }],
      [59_000, { kind: 'countdown', secondsLeft: 1, phase: 'work' }],
      [60_000, { kind: 'transition', to: 'work' }],
      [117_000, { kind: 'countdown', secondsLeft: 3, phase: 'work' }],
      [118_000, { kind: 'countdown', secondsLeft: 2, phase: 'work' }],
      [119_000, { kind: 'countdown', secondsLeft: 1, phase: 'work' }],
      [120_000, { kind: 'transition', to: 'work' }],
      [177_000, { kind: 'countdown', secondsLeft: 3, phase: 'work' }],
      [178_000, { kind: 'countdown', secondsLeft: 2, phase: 'work' }],
      [179_000, { kind: 'countdown', secondsLeft: 1, phase: 'work' }],
      [180_000, { kind: 'complete' }],
    ]);
  });

  it('simulated suspension: tick at 10 s then jump to 95 s → no alerts from 57–60 s, round 2 shown, next alerts normal', () => {
    const { clock, state: s0 } = started(emom({ rounds: 5 }));
    clock.set(10_000);
    let result = tick(s0, clock.now());
    expect(result.alerts).toEqual([]);

    clock.set(95_000);
    result = tick(result.state, clock.now());
    expect(result.alerts).toEqual([]);
    expect(result.state.status).toBe('running');
    expect(view(result.state, clock.now())).toMatchObject({
      phase: 'work',
      round: 2,
      totalRounds: 5,
      remainingMs: 25_000,
    });

    const { fired } = runTicks(result.state, clock, 121_000);
    expect(fired.map((f) => [f.atOffset, f.alert.kind])).toEqual([
      [117_000, 'countdown'],
      [118_000, 'countdown'],
      [119_000, 'countdown'],
      [120_000, 'transition'],
    ]);
  });

  it('a point just inside the stale window still fires after a short stall', () => {
    const { clock, state: s0 } = started(emom({ rounds: 2 }));
    clock.set(59_500);
    const s1 = tick(s0, clock.now()).state;
    clock.set(60_900);
    expect(tick(s1, clock.now()).alerts).toEqual([{ kind: 'transition', to: 'work' }]);
  });

  it('completion during suspension → completed with no complete alert; a later tick emits none', () => {
    const { clock, state: s0 } = started(emom({ rounds: 3 }));
    clock.set(30_000);
    let result = tick(s0, clock.now());
    clock.set(200_000);
    result = tick(result.state, clock.now());
    expect(result.state.status).toBe('completed');
    expect(result.state.completionFired).toBe(true);
    expect(result.alerts).toEqual([]);
    expect(view(result.state, clock.now())).toMatchObject({ remainingMs: 0, round: 3 });

    clock.advance(500);
    expect(tick(result.state, clock.now()).alerts).toEqual([]);
  });

  it('complete fires exactly once even if ticked repeatedly at the end', () => {
    const { clock, state: s0 } = started(emom({ rounds: 1 }));
    clock.set(59_500);
    const before = tick(s0, clock.now());
    clock.set(60_000);
    const first = tick(before.state, clock.now());
    expect(first.alerts).toEqual([{ kind: 'complete' }]);
    expect(tick(first.state, clock.now()).alerts).toEqual([]);
    expect(tick(first.state, clock.now() + 50).alerts).toEqual([]);
    // Even if an active state somehow had already fired completion, it is not repeated.
    const replay = tick({ ...before.state, completionFired: true }, clock.now());
    expect(replay.alerts).toEqual([]);
    expect(replay.state.status).toBe('completed');
  });

  it('ticks of 400 ms that straddle a countdown point still fire it once', () => {
    const { clock, state: s0 } = started(emom({ rounds: 2 }));
    clock.set(56_800);
    const { fired } = runTicks(tick(s0, clock.now()).state, clock, 62_000, 400);
    const atStraddle = fired.filter(
      (f) => f.alert.kind === 'countdown' && f.alert.secondsLeft === 3,
    );
    expect(atStraddle).toEqual([
      { atOffset: 57_200, alert: { kind: 'countdown', secondsLeft: 3, phase: 'work' } },
    ]);
    expect(kinds(fired)).toEqual(['countdown', 'countdown', 'countdown', 'transition']);
  });

  it('pausing just before a countdown point and resuming fires the point once, at the right offset', () => {
    const { clock, state: s0 } = started(emom({ rounds: 2 }));
    const before = runTicks(s0, clock, 56_900);
    expect(before.fired).toEqual([]);
    let state = before.state;
    clock.set(56_950);
    state = pause(state, clock.now());

    // Paused for a minute: no ticks advance the frozen offset, nothing fires.
    clock.advance(60_000);
    expect(tick(state, clock.now()).alerts).toEqual([]);

    state = resume(state, clock.now());
    const resumedAt = clock.now();
    const after: FiredAlert[] = [];
    for (let i = 0; i < 40; i++) {
      clock.advance(10);
      const r = tick(state, clock.now());
      state = r.state;
      for (const alert of r.alerts)
        after.push({ atOffset: 56_950 + (clock.now() - resumedAt), alert });
    }
    expect(countdowns(after)).toEqual([
      { atOffset: 57_000, alert: { kind: 'countdown', secondsLeft: 3, phase: 'work' } },
    ]);
  });

  it('pausing does not create or skip points', () => {
    const { clock, state: s0 } = started(emom({ rounds: 1, getReadySec: 10 }));
    let state = s0;
    const all: Alert[] = [];
    for (let i = 1; i <= 800; i++) {
      clock.advance(100);
      // Pause every 5 s of timeline, off the boundaries (pausing at the very end is a no-op).
      if (i % 50 === 25) {
        state = pause(state, clock.now());
        clock.advance(3_333);
        state = resume(state, clock.now());
      }
      const r = tick(state, clock.now());
      state = r.state;
      all.push(...r.alerts);
    }
    expect(state.status).toBe('completed');
    expect(all.map((a) => a.kind)).toEqual([
      'countdown',
      'countdown',
      'countdown',
      'transition',
      'countdown',
      'countdown',
      'countdown',
      'complete',
    ]);
  });

  it('reset clears all alert bookkeeping so a restart fires every alert again', () => {
    const { clock, state: s0 } = started(emom({ rounds: 1 }));
    const first = runTicks(s0, clock, 61_000);
    expect(kinds(first.fired)).toEqual(['countdown', 'countdown', 'countdown', 'complete']);

    const restarted = start(reset(first.state), clock.now());
    expect(restarted.lastProcessedOffsetMs).toBe(0);
    expect(restarted.completionFired).toBe(false);
    const second = runTicks(restarted, clock, clock.now() + 61_000);
    expect(kinds(second.fired)).toEqual(['countdown', 'countdown', 'countdown', 'complete']);
  });
});
