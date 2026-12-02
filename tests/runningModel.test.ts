import { describe, expect, it } from 'vitest';
import {
  adjustRounds,
  createTimer,
  finish,
  lap,
  pause,
  skipNext,
  skipPrev,
  start,
  tick,
  view,
} from '../src/engine/engine';
import { announcement, jumpAnnouncement, runningModel } from '../src/ui/runningModel';
import { amrap, emom, intervals, stopwatch } from './helpers';

describe('runningModel', () => {
  it('get-ready: blue countdown, no round info yet', () => {
    const config = emom({ getReadySec: 10, labels: ['Row'] });
    const state = start(createTimer(config), 0);
    expect(runningModel(view(state, 2_500), config)).toMatchObject({
      tone: 'prep',
      label: 'Get ready',
      digits: '00:08',
      meta: [],
      sublabel: '',
      paused: false,
    });
  });

  it('EMOM counts down by default and up when configured', () => {
    const down = emom({ labels: ['Row', 'Bike'] });
    const s = start(createTimer(down), 0);
    expect(runningModel(view(s, 61_200), down)).toMatchObject({
      tone: 'work',
      label: 'Work',
      digits: '00:59',
      meta: ['Round 2 / 10'],
      sublabel: 'Bike',
    });
    const up = emom({ display: 'countup' });
    expect(runningModel(view(start(createTimer(up), 0), 61_900), up).digits).toBe('00:01');
  });

  it('intervals show amber rest with round and, when sets > 1, set', () => {
    const config = intervals({ sets: 2 });
    const s = start(createTimer(config), 0);
    expect(runningModel(view(s, 22_000), config)).toMatchObject({
      tone: 'rest',
      label: 'Rest',
      digits: '00:08',
      meta: ['Round 1 / 8', 'Set 1 / 2'],
    });
    // Set 1 ends with round 8 work [210 s, 230 s), then the set-rest [230 s, 290 s).
    expect(runningModel(view(s, 240_000), config)).toMatchObject({
      tone: 'rest',
      label: 'Set rest',
    });
    const single = intervals();
    expect(runningModel(view(start(createTimer(single), 0), 1_000), single).meta).toEqual([
      'Round 1 / 8',
    ]);
  });

  it('paused keeps the phase tone, flags paused and shows PAUSED', () => {
    const config = amrap();
    const paused = pause(start(createTimer(config), 0), 90_000);
    expect(runningModel(view(paused, 500_000), config)).toMatchObject({
      tone: 'work',
      paused: true,
      label: 'Paused',
      digits: '10:30',
    });
  });

  it('idle shows READY and the starting value', () => {
    const config = amrap({ getReadySec: 10 });
    expect(runningModel(view(createTimer(config), 0), config)).toMatchObject({
      tone: 'idle',
      label: 'Ready',
      digits: '12:00',
      progress: null,
    });
  });

  it('stopwatch shows mm:ss.t while running and the final time with lap count when done', () => {
    const config = stopwatch(0);
    let s = start(createTimer(config), 0);
    expect(runningModel(view(s, 65_430), config).digits).toBe('01:05.4');
    expect(runningModel(view(s, 65_430), config).progress).toBeNull();
    s = finish(lap(s, 30_000), 65_430);
    expect(runningModel(view(s, 99_999), config)).toMatchObject({
      tone: 'done',
      label: 'Done',
      digits: '01:05.4',
      meta: ['1 lap'],
    });
  });

  it('AMRAP done shows the final round count and the cap', () => {
    const config = amrap({ capSec: 600 });
    let s = start(createTimer(config), 0);
    for (let i = 0; i < 7; i++) s = adjustRounds(s, 1);
    s = tick(s, 700_000).state;
    expect(runningModel(view(s, 700_000), config)).toMatchObject({
      label: 'Done',
      digits: '7',
      meta: ['Rounds', 'Cap 10:00'],
      rounds: null,
    });
  });

  it('EMOM and intervals done show total time and rounds', () => {
    const e = emom({ rounds: 5 });
    expect(runningModel(view(tick(start(createTimer(e), 0), 1e9).state, 1e9), e)).toMatchObject({
      digits: '05:00',
      meta: ['5 rounds'],
    });
    const iv = intervals({ sets: 2 });
    expect(runningModel(view(tick(start(createTimer(iv), 0), 1e9).state, 1e9), iv)).toMatchObject({
      // Set 1: 8×20 + 7×10 + 60 set-rest = 290 s; set 2: 8×20 + 8×10 = 240 s.
      digits: '08:50',
      meta: ['8 rounds', '2 sets'],
    });
  });

  it('progress runs 0..1 through the segment and is quantised to seconds under reduced motion', () => {
    const config = amrap({ capSec: 60 });
    const s = start(createTimer(config), 0);
    expect(runningModel(view(s, 15_000), config).progress).toBeCloseTo(0.25);
    expect(runningModel(view(s, 15_900), config, { reducedMotion: true }).progress).toBeCloseTo(
      0.25,
    );
    expect(runningModel(view(s, 15_900), config).progress).toBeCloseTo(0.265);
  });
});

describe('announcement (phase changes and completion only)', () => {
  it('names the phase, round and label', () => {
    const config = emom({ labels: ['Row'] });
    expect(announcement(view(start(createTimer(config), 0), 100), config)).toBe(
      'Work, round 1 of 10, Row.',
    );
    const prep = emom({ getReadySec: 10 });
    expect(announcement(view(start(createTimer(prep), 0), 100), prep)).toBe('Get ready.');
  });

  it('announces completion', () => {
    const config = amrap({ capSec: 60 });
    const done = tick(adjustRounds(start(createTimer(config), 0), 1), 1e6).state;
    expect(announcement(view(done, 1e6), config)).toBe('Done. 1 round.');
    const e = emom({ rounds: 1 });
    expect(announcement(view(tick(start(createTimer(e), 0), 1e6).state, 1e6), e)).toBe(
      'Done. Workout complete.',
    );
    expect(announcement(view(createTimer(e), 0), e)).toBe('');
  });
});

describe('jumpAnnouncement (after Prev/Next)', () => {
  it('names the round landed on, with the EMOM label', () => {
    const config = emom({ labels: ['Row', 'Bike', 'Run', 'Ski'] });
    const s = start(createTimer(config), 0);
    // 145 s is 0:25 into round 3.
    const next = skipNext(s, 145_000).state;
    expect(jumpAnnouncement(view(next, 145_000), config)).toBe('Round 4 of 10, Ski.');
    const prev = skipPrev(pause(s, 145_000), 145_000).state;
    expect(jumpAnnouncement(view(prev, 145_000), config)).toBe('Round 2 of 10, Bike.');
  });

  it('adds the set when there is more than one', () => {
    const multi = intervals({ rounds: 3, sets: 2 });
    const s = start(createTimer(multi), 0);
    const crossed = skipNext(s, 70_000).state;
    expect(jumpAnnouncement(view(crossed, 70_000), multi)).toBe('Round 1 of 3, set 2 of 2.');

    const single = intervals();
    const one = skipNext(start(createTimer(single), 0), 1_000).state;
    expect(jumpAnnouncement(view(one, 1_000), single)).toBe('Round 2 of 8.');
  });

  it('announces completion when Next ends the workout', () => {
    const config = emom({ rounds: 1 });
    const done = skipNext(start(createTimer(config), 0), 1_000).state;
    expect(jumpAnnouncement(view(done, 1_000), config)).toBe('Done. Workout complete.');
  });

  it('falls back to the phase announcement where there are no rounds', () => {
    const config = amrap();
    expect(jumpAnnouncement(view(start(createTimer(config), 0), 100), config)).toBe('Work.');
  });
});
