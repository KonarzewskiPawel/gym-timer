import { formatCountdown, formatCountUp, formatDuration, formatStopwatch } from '../engine/format';
import type { ModeConfig, TimerPhase, TimerView } from '../engine/types';
import { toneOf, type PhaseTone } from '../platform/alertOutput';

/** What the running screen shows for a view: a pure mapping, so it is unit-testable. */
export interface RunningModel {
  tone: PhaseTone | 'idle' | 'done';
  paused: boolean;
  label: string;
  digits: string;
  /** e.g. ["Round 3 / 10", "Set 1 / 2"]; empty when nothing applies. */
  meta: string[];
  /** EMOM round label. */
  sublabel: string;
  /** 0..1 progress through the current segment; null hides the bar fill. */
  progress: number | null;
  /** AMRAP rounds counter while the workout runs (null when not shown). */
  rounds: number | null;
}

const PHASE_LABELS: Record<TimerPhase, string> = {
  'get-ready': 'Get ready',
  work: 'Work',
  rest: 'Rest',
  'set-rest': 'Set rest',
};

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function positionMeta(view: TimerView): string[] {
  const meta: string[] = [];
  if (view.round !== undefined && view.totalRounds !== undefined) {
    meta.push(`Round ${view.round} / ${view.totalRounds}`);
  }
  if (view.set !== undefined && view.totalSets !== undefined && view.totalSets > 1) {
    meta.push(`Set ${view.set} / ${view.totalSets}`);
  }
  return meta;
}

function liveDigits(view: TimerView, config: ModeConfig): string {
  if (view.phase === 'get-ready') return formatCountdown(view.remainingMs ?? 0);
  switch (config.mode) {
    case 'stopwatch':
      return formatStopwatch(view.workoutElapsedMs);
    case 'emom':
      return config.display === 'countup'
        ? formatCountUp(view.segmentElapsedMs)
        : formatCountdown(view.remainingMs ?? 0);
    case 'amrap':
    case 'intervals':
      return formatCountdown(view.remainingMs ?? 0);
  }
}

function completedModel(view: TimerView, config: ModeConfig): RunningModel {
  const base = {
    tone: 'done',
    paused: false,
    label: 'Done',
    sublabel: '',
    progress: null,
  } as const;
  switch (config.mode) {
    case 'stopwatch':
      return {
        ...base,
        digits: formatStopwatch(view.workoutElapsedMs),
        meta: view.laps.length > 0 ? [plural(view.laps.length, 'lap')] : [],
        rounds: null,
      };
    case 'amrap':
      return {
        ...base,
        digits: String(view.amrapRounds),
        meta: [view.amrapRounds === 1 ? 'Round' : 'Rounds', `Cap ${formatDuration(config.capSec)}`],
        rounds: null,
      };
    case 'emom':
      return {
        ...base,
        digits: formatCountUp(view.workoutTotalMs ?? view.workoutElapsedMs),
        meta: [plural(config.rounds, 'round')],
        rounds: null,
      };
    case 'intervals':
      return {
        ...base,
        digits: formatCountUp(view.workoutTotalMs ?? view.workoutElapsedMs),
        meta:
          config.sets > 1
            ? [plural(config.rounds, 'round'), plural(config.sets, 'set')]
            : [plural(config.rounds, 'round')],
        rounds: null,
      };
  }
}

export function runningModel(
  view: TimerView,
  config: ModeConfig,
  options: { reducedMotion: boolean } = { reducedMotion: false },
): RunningModel {
  if (view.status === 'completed') return completedModel(view, config);

  const idle = view.status === 'idle';
  const paused = view.status === 'paused';
  const phase = view.phase;

  let progress: number | null = null;
  if (!idle && view.remainingMs !== null) {
    const duration = view.segmentElapsedMs + view.remainingMs;
    const elapsed = options.reducedMotion
      ? Math.floor(view.segmentElapsedMs / 1000) * 1000
      : view.segmentElapsedMs;
    progress = duration > 0 ? Math.min(1, elapsed / duration) : 0;
  }

  return {
    tone: idle || phase === null ? 'idle' : toneOf(phase),
    paused,
    label: idle ? 'Ready' : paused ? 'Paused' : phase ? PHASE_LABELS[phase] : '',
    digits: liveDigits(view, config),
    meta: phase === 'get-ready' ? [] : positionMeta(view),
    sublabel: phase === 'get-ready' ? '' : (view.label ?? ''),
    progress,
    rounds: config.mode === 'amrap' ? view.amrapRounds : null,
  };
}

/** Text for the polite live region: phase changes and completion only. */
export function announcement(view: TimerView, config: ModeConfig): string {
  if (view.status === 'completed') {
    return config.mode === 'amrap'
      ? `Done. ${plural(view.amrapRounds, 'round')}.`
      : 'Done. Workout complete.';
  }
  if (view.phase === null) return '';
  const parts = [PHASE_LABELS[view.phase]];
  if (view.phase !== 'get-ready') {
    if (view.round !== undefined && view.totalRounds !== undefined) {
      parts.push(`round ${view.round} of ${view.totalRounds}`);
    }
    if (view.label) parts.push(view.label);
  }
  return `${parts.join(', ')}.`;
}

/**
 * Text for the live region after a Prev/Next jump: the round landed on (as the screen shows it,
 * with the set when there is more than one, and the EMOM label), or completion.
 */
export function jumpAnnouncement(view: TimerView, config: ModeConfig): string {
  if (view.status === 'completed') return announcement(view, config);
  if (view.round === undefined || view.totalRounds === undefined) return announcement(view, config);
  const parts = [`Round ${view.round} of ${view.totalRounds}`];
  if (view.set !== undefined && view.totalSets !== undefined && view.totalSets > 1) {
    parts.push(`set ${view.set} of ${view.totalSets}`);
  }
  if (view.label) parts.push(view.label);
  return `${parts.join(', ')}.`;
}
