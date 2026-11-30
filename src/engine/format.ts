/** Negative, NaN and infinite inputs are treated as 0, so output is never negative. */
function clean(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** `mm:ss`, or `h:mm:ss` from 60 minutes. */
export function formatClock(totalSeconds: number): string {
  const s = Math.floor(clean(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  return hours > 0
    ? `${hours}:${pad2(minutes)}:${pad2(seconds)}`
    : `${pad2(minutes)}:${pad2(seconds)}`;
}

/** Countdowns round up: reads 00:01 until the boundary and 00:00 only at the end. */
export function formatCountdown(remainingMs: number): string {
  return formatClock(Math.ceil(clean(remainingMs) / 1000));
}

/** Count-ups round down, so elapsed time never runs ahead. */
export function formatCountUp(elapsedMs: number): string {
  return formatClock(Math.floor(clean(elapsedMs) / 1000));
}

/** Stopwatch: `mm:ss.t`, or `h:mm:ss.t` from 60 minutes (tenths floored). */
export function formatStopwatch(elapsedMs: number): string {
  const tenths = Math.floor(clean(elapsedMs) / 100);
  return `${formatClock(Math.floor(tenths / 10))}.${tenths % 10}`;
}

/** Config values: `m:ss`, or `h:mm:ss` from 60 minutes (no leading zero on the first unit). */
export function formatDuration(totalSeconds: number): string {
  const s = Math.floor(clean(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(seconds)}` : `${minutes}:${pad2(seconds)}`;
}
