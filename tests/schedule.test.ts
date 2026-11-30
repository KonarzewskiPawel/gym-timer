import { describe, expect, it } from 'vitest';
import {
  buildSchedule,
  segmentIndexAt,
  timelineTotalMs,
  workoutTotalMs,
} from '../src/engine/schedule';
import type { ModeConfig, Segment } from '../src/engine/types';
import { applyTabataPreset, defaultConfigs } from '../src/modes/defaults';
import { amrap, emom, intervals, stopwatch } from './helpers';

const phases = (segments: Segment[]): string[] => segments.map((s) => s.phase);

function expectContiguous(segments: Segment[]): void {
  let cursor = 0;
  for (const segment of segments) {
    expect(segment.startMs).toBe(cursor);
    cursor += segment.durationMs ?? 0;
  }
}

describe('buildSchedule — Tabata / intervals', () => {
  it('standard Tabata totals 240 000 ms with 16 segments (8 work + 8 rest)', () => {
    const schedule = buildSchedule(intervals());
    expect(schedule).toHaveLength(16);
    expect(schedule.filter((s) => s.phase === 'work')).toHaveLength(8);
    expect(schedule.filter((s) => s.phase === 'rest')).toHaveLength(8);
    expect(timelineTotalMs(schedule)).toBe(240_000);
    expectContiguous(schedule);
  });

  it('the Tabata preset is exactly 4:00 of workout even with a get-ready', () => {
    const config = applyTabataPreset({ ...defaultConfigs().intervals, workSec: 45, rounds: 3 });
    expect(workoutTotalMs(config)).toBe(240_000);
    expect(timelineTotalMs(buildSchedule(config))).toBe(250_000);
  });

  it('finalRest: false totals 230 000 ms and ends on work', () => {
    const schedule = buildSchedule(intervals({ finalRest: false }));
    expect(timelineTotalMs(schedule)).toBe(230_000);
    expect(schedule.at(-1)?.phase).toBe('work');
    expect(schedule).toHaveLength(15);
  });

  it('2 sets × 3 rounds: set-rest replaces the rest after round 3 of set 1, none after the final set', () => {
    const schedule = buildSchedule(
      intervals({ rounds: 3, sets: 2, setRestSec: 60, finalRest: false }),
    );
    expect(phases(schedule)).toEqual([
      'work',
      'rest',
      'work',
      'rest',
      'work',
      'set-rest',
      'work',
      'rest',
      'work',
      'rest',
      'work',
    ]);
    const setRest = schedule[5];
    expect(setRest).toMatchObject({ phase: 'set-rest', durationMs: 60_000, round: 3, set: 1 });
    expect(schedule.filter((s) => s.phase === 'set-rest')).toHaveLength(1);
    // 6 × 20 s work + 4 × 10 s rest + 60 s set-rest.
    expect(timelineTotalMs(schedule)).toBe(220_000);
    expectContiguous(schedule);
  });

  it('with finalRest on, the final set ends with a normal rest (not a set-rest)', () => {
    const schedule = buildSchedule(intervals({ rounds: 3, sets: 2, finalRest: true }));
    expect(schedule.at(-1)).toMatchObject({ phase: 'rest', durationMs: 10_000, set: 2, round: 3 });
    expect(schedule.filter((s) => s.phase === 'set-rest')).toHaveLength(1);
  });

  it('carries round and set positions on every segment', () => {
    const schedule = buildSchedule(intervals({ rounds: 2, sets: 2 }));
    expect(schedule[0]).toMatchObject({ round: 1, totalRounds: 2, set: 1, totalSets: 2 });
    expect(schedule.at(-1)).toMatchObject({ round: 2, totalRounds: 2, set: 2, totalSets: 2 });
  });

  it('restSec: 0 produces no rest segments', () => {
    const schedule = buildSchedule(intervals({ restSec: 0, sets: 2, rounds: 3 }));
    expect(schedule.some((s) => s.phase === 'rest')).toBe(false);
    expect(phases(schedule)).toEqual(['work', 'work', 'work', 'set-rest', 'work', 'work', 'work']);
  });

  it('setRestSec: 0 produces no set-rest segment', () => {
    const schedule = buildSchedule(
      intervals({ setRestSec: 0, sets: 3, rounds: 2, finalRest: false }),
    );
    expect(schedule.some((s) => s.phase === 'set-rest')).toBe(false);
    expect(phases(schedule)).toEqual([
      'work',
      'rest',
      'work',
      'work',
      'rest',
      'work',
      'work',
      'rest',
      'work',
    ]);
  });
});

describe('buildSchedule — get-ready', () => {
  it('getReadySec: 0 has no get-ready segment', () => {
    for (const config of [stopwatch(0), emom(), amrap(), intervals()]) {
      expect(buildSchedule(config).some((s) => s.phase === 'get-ready')).toBe(false);
    }
  });

  it('otherwise get-ready is segment 0, in every mode', () => {
    const configs: ModeConfig[] = Object.values(defaultConfigs());
    for (const config of configs) {
      const schedule = buildSchedule(config);
      expect(schedule[0]).toEqual({ phase: 'get-ready', startMs: 0, durationMs: 10_000 });
      expect(schedule.slice(1).some((s) => s.phase === 'get-ready')).toBe(false);
      expectContiguous(schedule);
    }
  });

  it('get-ready never counts toward the workout total', () => {
    expect(workoutTotalMs({ ...intervals(), getReadySec: 60 })).toBe(240_000);
    expect(workoutTotalMs({ ...emom(), getReadySec: 15 })).toBe(600_000);
  });
});

describe('buildSchedule — other modes', () => {
  it('stopwatch: optional get-ready + one open-ended work segment', () => {
    expect(buildSchedule(stopwatch(0))).toEqual([{ phase: 'work', startMs: 0, durationMs: null }]);
    expect(buildSchedule(stopwatch(10))).toEqual([
      { phase: 'get-ready', startMs: 0, durationMs: 10_000 },
      { phase: 'work', startMs: 10_000, durationMs: null },
    ]);
    expect(timelineTotalMs(buildSchedule(stopwatch(10)))).toBeNull();
    expect(workoutTotalMs(stopwatch(10))).toBeNull();
  });

  it('EMOM: rounds × work segments of intervalSec', () => {
    const schedule = buildSchedule(emom({ intervalSec: 45, rounds: 4 }));
    expect(schedule).toHaveLength(4);
    schedule.forEach((segment, i) => {
      expect(segment).toEqual({
        phase: 'work',
        startMs: i * 45_000,
        durationMs: 45_000,
        round: i + 1,
        totalRounds: 4,
      });
    });
  });

  it('EMOM labels cycle (3 labels, 7 rounds)', () => {
    const schedule = buildSchedule(emom({ rounds: 7, labels: ['Deadlifts', 'Burpees', 'Rows'] }));
    expect(schedule.map((s) => s.label)).toEqual([
      'Deadlifts',
      'Burpees',
      'Rows',
      'Deadlifts',
      'Burpees',
      'Rows',
      'Deadlifts',
    ]);
  });

  it('EMOM without labels has no label field', () => {
    expect(buildSchedule(emom({ rounds: 2 })).every((s) => !('label' in s))).toBe(true);
  });

  it('AMRAP: one work segment of capSec', () => {
    expect(buildSchedule(amrap({ capSec: 720 }))).toEqual([
      { phase: 'work', startMs: 0, durationMs: 720_000 },
    ]);
  });
});

describe('buildSchedule — invariants', () => {
  it('no segment has durationMs === 0', () => {
    const configs: ModeConfig[] = [
      stopwatch(0),
      emom({ getReadySec: 0 }),
      amrap({ getReadySec: 0 }),
      intervals({ restSec: 0, setRestSec: 0, sets: 3, finalRest: true }),
      intervals({ restSec: 0, setRestSec: 0, sets: 1, finalRest: false }),
      intervals({ restSec: 10, setRestSec: 0, sets: 4, rounds: 1 }),
      ...Object.values(defaultConfigs()),
    ];
    for (const config of configs) {
      for (const segment of buildSchedule(config)) expect(segment.durationMs).not.toBe(0);
    }
  });
});

describe('segmentIndexAt', () => {
  const schedule = buildSchedule({ ...intervals({ rounds: 2 }), getReadySec: 10 });
  // get-ready [0,10s) work [10,30) rest [30,40) work [40,60) rest [60,70)

  it('uses half-open segments', () => {
    expect(segmentIndexAt(schedule, 0)).toBe(0);
    expect(segmentIndexAt(schedule, 9_999)).toBe(0);
    expect(segmentIndexAt(schedule, 10_000)).toBe(1);
    expect(segmentIndexAt(schedule, 30_000)).toBe(2);
    expect(segmentIndexAt(schedule, 69_999)).toBe(4);
  });

  it('returns the last segment at and beyond the end', () => {
    expect(segmentIndexAt(schedule, 70_000)).toBe(4);
    expect(segmentIndexAt(schedule, 1e9)).toBe(4);
  });

  it('handles an empty schedule', () => {
    expect(segmentIndexAt([], 500)).toBe(0);
    expect(timelineTotalMs([])).toBe(0);
  });
});
