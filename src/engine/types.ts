export type TimerStatus = 'idle' | 'preparing' | 'running' | 'paused' | 'completed';
export type TimerPhase = 'get-ready' | 'work' | 'rest' | 'set-rest';
export type ModeId = 'stopwatch' | 'emom' | 'amrap' | 'intervals';

export type ModeConfig =
  | { mode: 'stopwatch'; getReadySec: number }
  | {
      mode: 'emom';
      getReadySec: number;
      intervalSec: number;
      rounds: number;
      display: 'countdown' | 'countup';
      labels: string[];
    }
  | { mode: 'amrap'; getReadySec: number; capSec: number }
  | {
      mode: 'intervals';
      getReadySec: number;
      workSec: number;
      restSec: number;
      rounds: number;
      sets: number;
      setRestSec: number;
      finalRest: boolean;
    };

export type ConfigOf<M extends ModeId> = Extract<ModeConfig, { mode: M }>;

export interface Segment {
  phase: TimerPhase;
  /** Offset from timeline start (timeline includes get-ready). */
  startMs: number;
  /** null = open-ended (stopwatch work segment). */
  durationMs: number | null;
  round?: number;
  totalRounds?: number;
  set?: number;
  totalSets?: number;
  label?: string;
}

export type Alert =
  | { kind: 'countdown'; secondsLeft: 3 | 2 | 1; phase: TimerPhase }
  | { kind: 'transition'; to: TimerPhase }
  | { kind: 'complete' };

/** A timeline offset at which an alert may fire. */
export interface AlertPoint {
  offsetMs: number;
  alert: Alert;
}

export interface Lap {
  /** 1-based. */
  index: number;
  /** Time since the previous lap (or since the workout started). */
  lapMs: number;
  /** Workout elapsed time when the lap was taken. */
  splitMs: number;
}

export interface TimerView {
  status: TimerStatus;
  phase: TimerPhase | null;
  segmentIndex: number;
  /** Clamped >= 0; null for open-ended. */
  remainingMs: number | null;
  segmentElapsedMs: number;
  /** Excludes get-ready. */
  workoutElapsedMs: number;
  /** null for stopwatch. */
  workoutTotalMs: number | null;
  round?: number;
  totalRounds?: number;
  set?: number;
  totalSets?: number;
  label?: string;
  /** Stopwatch. */
  laps: readonly Lap[];
  /** AMRAP. */
  amrapRounds: number;
}

export interface TimerState {
  readonly config: ModeConfig;
  readonly schedule: readonly Segment[];
  /** Alert points sorted by offset (derived from the schedule once). */
  readonly points: readonly AlertPoint[];
  readonly getReadyMs: number;
  /** Timeline length including get-ready; null when open-ended (stopwatch). */
  readonly totalMs: number | null;

  readonly status: TimerStatus;
  /** null while idle. */
  readonly phase: TimerPhase | null;
  readonly segmentIndex: number;

  /** Clock time at which timeline offset 0 occurred. */
  readonly anchorMs: number | null;
  readonly pausedOffsetMs: number | null;
  readonly pausedFrom: 'preparing' | 'running' | null;
  /** Offset frozen at completion (timeline end, or the stopwatch finish time). */
  readonly endOffsetMs: number | null;

  readonly lastProcessedOffsetMs: number;
  readonly completionFired: boolean;

  readonly laps: readonly Lap[];
  readonly amrapRounds: number;
}
