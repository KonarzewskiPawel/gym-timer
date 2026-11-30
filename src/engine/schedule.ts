import type { ModeConfig, Segment } from './types';

const SEC = 1000;

type SegmentInput = Omit<Segment, 'startMs'>;

/** Builds the full timeline (including get-ready) for a config. Pure. */
export function buildSchedule(config: ModeConfig): Segment[] {
  const segments: Segment[] = [];
  let cursor = 0;

  const push = (input: SegmentInput): void => {
    // Never emit zero-length (or invalid) finite segments.
    if (input.durationMs !== null && !(input.durationMs > 0)) return;
    segments.push({ ...input, startMs: cursor });
    if (input.durationMs !== null) cursor += input.durationMs;
  };

  push({ phase: 'get-ready', durationMs: config.getReadySec * SEC });

  switch (config.mode) {
    case 'stopwatch':
      push({ phase: 'work', durationMs: null });
      break;

    case 'emom': {
      const { rounds, labels } = config;
      for (let round = 1; round <= rounds; round++) {
        const label = labels.length > 0 ? labels[(round - 1) % labels.length] : undefined;
        push({
          phase: 'work',
          durationMs: config.intervalSec * SEC,
          round,
          totalRounds: rounds,
          ...(label !== undefined ? { label } : {}),
        });
      }
      break;
    }

    case 'amrap':
      push({ phase: 'work', durationMs: config.capSec * SEC });
      break;

    case 'intervals': {
      const { rounds, sets } = config;
      for (let set = 1; set <= sets; set++) {
        for (let round = 1; round <= rounds; round++) {
          const position = { round, totalRounds: rounds, set, totalSets: sets };
          push({ phase: 'work', durationMs: config.workSec * SEC, ...position });
          if (round < rounds) {
            push({ phase: 'rest', durationMs: config.restSec * SEC, ...position });
          } else if (set < sets) {
            // Replaces the normal rest after the last round of a set.
            push({ phase: 'set-rest', durationMs: config.setRestSec * SEC, ...position });
          } else if (config.finalRest) {
            push({ phase: 'rest', durationMs: config.restSec * SEC, ...position });
          }
        }
      }
      break;
    }
  }

  return segments;
}

/** Timeline length including get-ready; null when the timeline is open-ended. */
export function timelineTotalMs(schedule: readonly Segment[]): number | null {
  const last = schedule[schedule.length - 1];
  if (!last) return 0;
  return last.durationMs === null ? null : last.startMs + last.durationMs;
}

export function getReadyMsOf(schedule: readonly Segment[]): number {
  const first = schedule[0];
  return first?.phase === 'get-ready' && first.durationMs !== null ? first.durationMs : 0;
}

/** Workout duration excluding get-ready; null for open-ended (stopwatch). */
export function workoutTotalMs(config: ModeConfig): number | null {
  const schedule = buildSchedule(config);
  const total = timelineTotalMs(schedule);
  return total === null ? null : total - getReadyMsOf(schedule);
}

/** Index of the segment containing `offset` (segments are half-open: [start, end)). */
export function segmentIndexAt(schedule: readonly Segment[], offset: number): number {
  let lo = 0;
  let hi = schedule.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = schedule[mid];
    if (seg !== undefined && seg.startMs <= offset) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}
