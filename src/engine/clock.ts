export interface Clock {
  /** Milliseconds. Must never decrease between calls. */
  now(): number;
}

/**
 * Wall-clock time from `Date.now()` (not `performance.now()`, which stops advancing
 * while iOS sleeps), with a monotonic guard against backwards clock adjustments.
 */
export class SystemClock implements Clock {
  private last = Number.NEGATIVE_INFINITY;
  private readonly source: () => number;

  constructor(source: () => number = () => Date.now()) {
    this.source = source;
  }

  now(): number {
    const t = this.source();
    if (t > this.last) this.last = t;
    return this.last;
  }
}

/** Deterministic clock for tests. */
export class FakeClock implements Clock {
  private t: number;

  constructor(startMs = 0) {
    this.t = startMs;
  }

  now(): number {
    return this.t;
  }

  set(ms: number): void {
    if (ms < this.t) throw new Error('FakeClock cannot go backwards');
    this.t = ms;
  }

  advance(ms: number): void {
    if (ms < 0) throw new Error('FakeClock cannot go backwards');
    this.t += ms;
  }
}
