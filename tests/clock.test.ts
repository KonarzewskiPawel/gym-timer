import { describe, expect, it } from 'vitest';
import { FakeClock, SystemClock } from '../src/engine/clock';

describe('SystemClock', () => {
  it('returns the source time while it moves forward', () => {
    let t = 1000;
    const clock = new SystemClock(() => t);
    expect(clock.now()).toBe(1000);
    t = 1500;
    expect(clock.now()).toBe(1500);
  });

  it('never decreases when the wall clock is adjusted backwards', () => {
    let t = 10_000;
    const clock = new SystemClock(() => t);
    expect(clock.now()).toBe(10_000);
    t = 4_000;
    expect(clock.now()).toBe(10_000);
    t = 10_250;
    expect(clock.now()).toBe(10_250);
  });

  it('defaults to Date.now()', () => {
    const before = Date.now();
    const value = new SystemClock().now();
    expect(value).toBeGreaterThanOrEqual(before);
    expect(value).toBeLessThanOrEqual(Date.now());
  });
});

describe('FakeClock', () => {
  it('supports set and advance', () => {
    const clock = new FakeClock(5);
    expect(clock.now()).toBe(5);
    clock.advance(95);
    expect(clock.now()).toBe(100);
    clock.set(1000);
    expect(clock.now()).toBe(1000);
  });

  it('refuses to go backwards', () => {
    const clock = new FakeClock(100);
    expect(() => clock.set(50)).toThrow();
    expect(() => clock.advance(-1)).toThrow();
  });
});
