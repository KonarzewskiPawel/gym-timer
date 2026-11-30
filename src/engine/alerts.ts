import type { Alert, AlertPoint, Segment } from './types';

/** Points older than this (relative to the current offset) are skipped, never replayed. */
export const STALE_MS = 1000;

const COUNTDOWN_SECONDS = [3, 2, 1] as const;

/**
 * Alert points for a schedule, sorted by offset. For every finite segment ending at E:
 * countdowns at E-3s/E-2s/E-1s when strictly inside the segment, then a transition (or
 * `complete` for the last segment) at E. Open-ended segments produce no points.
 */
export function buildAlertPoints(schedule: readonly Segment[]): AlertPoint[] {
  const points: AlertPoint[] = [];
  schedule.forEach((segment, index) => {
    if (segment.durationMs === null) return;
    const end = segment.startMs + segment.durationMs;
    for (const secondsLeft of COUNTDOWN_SECONDS) {
      const offsetMs = end - secondsLeft * 1000;
      if (offsetMs > segment.startMs) {
        points.push({ offsetMs, alert: { kind: 'countdown', secondsLeft, phase: segment.phase } });
      }
    }
    const next = schedule[index + 1];
    points.push({
      offsetMs: end,
      alert: next ? { kind: 'transition', to: next.phase } : { kind: 'complete' },
    });
  });
  return points;
}

/** Index of the first point with offsetMs > offset. */
function firstIndexAfter(points: readonly AlertPoint[], offset: number): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const point = points[mid];
    if (point !== undefined && point.offsetMs <= offset) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Alerts to emit for points in (fromExclusive, toInclusive]. Points staler than STALE_MS
 * relative to `currentOffset` are dropped. At most one alert per kind (the latest),
 * returned in timeline order.
 */
export function collectAlerts(
  points: readonly AlertPoint[],
  fromExclusive: number,
  toInclusive: number,
  currentOffset: number,
): Alert[] {
  const latest = new Map<Alert['kind'], AlertPoint>();
  for (let i = firstIndexAfter(points, fromExclusive); i < points.length; i++) {
    const point = points[i];
    if (point === undefined || point.offsetMs > toInclusive) break;
    if (currentOffset - point.offsetMs > STALE_MS) continue;
    latest.set(point.alert.kind, point);
  }
  return [...latest.values()].sort((a, b) => a.offsetMs - b.offsetMs).map((p) => p.alert);
}
