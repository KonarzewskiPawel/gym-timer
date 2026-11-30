import { describe, expect, it } from 'vitest';
import {
  formatClock,
  formatCountdown,
  formatCountUp,
  formatDuration,
  formatStopwatch,
} from '../src/engine/format';

describe('formatCountdown (ceil)', () => {
  it('reads 00:01 until the boundary and 00:00 only at the end', () => {
    expect(formatCountdown(1000)).toBe('00:01');
    expect(formatCountdown(999)).toBe('00:01');
    expect(formatCountdown(1)).toBe('00:01');
    expect(formatCountdown(0)).toBe('00:00');
  });

  it('rounds partial seconds up', () => {
    expect(formatCountdown(60_000)).toBe('01:00');
    expect(formatCountdown(59_001)).toBe('01:00');
    expect(formatCountdown(59_000)).toBe('00:59');
    expect(formatCountdown(42_300)).toBe('00:43');
  });

  it('rolls over to hours from 60 minutes', () => {
    expect(formatCountdown(3_599_000)).toBe('59:59');
    expect(formatCountdown(3_599_001)).toBe('1:00:00');
    expect(formatCountdown(90 * 60_000)).toBe('1:30:00');
  });

  it('never outputs negative time', () => {
    expect(formatCountdown(-1)).toBe('00:00');
    expect(formatCountdown(-61_000)).toBe('00:00');
    expect(formatCountdown(Number.NaN)).toBe('00:00');
  });
});

describe('formatCountUp (floor)', () => {
  it('never runs ahead of elapsed time', () => {
    expect(formatCountUp(0)).toBe('00:00');
    expect(formatCountUp(999)).toBe('00:00');
    expect(formatCountUp(1000)).toBe('00:01');
    expect(formatCountUp(59_999)).toBe('00:59');
    expect(formatCountUp(60_000)).toBe('01:00');
  });

  it('rolls over to hours and clamps negatives', () => {
    expect(formatCountUp(3_600_000)).toBe('1:00:00');
    expect(formatCountUp(-5)).toBe('00:00');
  });
});

describe('formatStopwatch (mm:ss.t, floor)', () => {
  it('shows tenths, floored', () => {
    expect(formatStopwatch(0)).toBe('00:00.0');
    expect(formatStopwatch(99)).toBe('00:00.0');
    expect(formatStopwatch(100)).toBe('00:00.1');
    expect(formatStopwatch(61_999)).toBe('01:01.9');
  });

  it('switches to h:mm:ss.t from 60 minutes', () => {
    expect(formatStopwatch(3_599_999)).toBe('59:59.9');
    expect(formatStopwatch(3_600_000)).toBe('1:00:00.0');
    expect(formatStopwatch(36_000_000 + 5_432)).toBe('10:00:05.4');
  });

  it('never outputs negative time', () => {
    expect(formatStopwatch(-250)).toBe('00:00.0');
    expect(formatStopwatch(Number.POSITIVE_INFINITY)).toBe('00:00.0');
  });
});

describe('formatClock / formatDuration', () => {
  it('formatClock pads minutes and seconds', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(65)).toBe('01:05');
    expect(formatClock(3661)).toBe('1:01:01');
  });

  it('formatDuration is compact for config values', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(45)).toBe('0:45');
    expect(formatDuration(720)).toBe('12:00');
    expect(formatDuration(5400)).toBe('1:30:00');
    expect(formatDuration(-3)).toBe('0:00');
  });
});
