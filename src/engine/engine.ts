import { buildAlertPoints, collectAlerts } from './alerts';
import { buildSchedule, getReadyMsOf, segmentIndexAt, timelineTotalMs } from './schedule';
import type { Alert, ModeConfig, TimerPhase, TimerState, TimerStatus, TimerView } from './types';

/**
 * Pure, deterministic timer engine. Every command takes the current clock time explicitly
 * and returns a new state; invalid commands return the same state object unchanged.
 */

export interface TickResult {
  state: TimerState;
  alerts: Alert[];
}

type LiveStatus = Extract<TimerStatus, 'preparing' | 'running' | 'completed'>;

export function createTimer(config: ModeConfig): TimerState {
  const schedule = buildSchedule(config);
  return {
    config,
    schedule,
    points: buildAlertPoints(schedule),
    getReadyMs: getReadyMsOf(schedule),
    totalMs: timelineTotalMs(schedule),
    ...idleFields(),
  };
}

function idleFields() {
  return {
    status: 'idle',
    phase: null,
    segmentIndex: 0,
    anchorMs: null,
    pausedOffsetMs: null,
    pausedFrom: null,
    endOffsetMs: null,
    lastProcessedOffsetMs: 0,
    completionFired: false,
    laps: [],
    amrapRounds: 0,
  } as const satisfies Partial<TimerState>;
}

/** Raw timeline offset at `now` (not clamped to the timeline end). */
export function offsetAt(state: TimerState, now: number): number {
  switch (state.status) {
    case 'idle':
      return 0;
    case 'paused':
      return state.pausedOffsetMs ?? 0;
    case 'completed':
      return state.endOffsetMs ?? 0;
    case 'preparing':
    case 'running':
      return state.anchorMs === null ? 0 : Math.max(0, now - state.anchorMs);
  }
}

/** Where an active (preparing/running) timeline actually is at `offset`. */
function liveStatus(state: TimerState, offset: number): LiveStatus {
  if (state.totalMs !== null && offset >= state.totalMs) return 'completed';
  return offset < state.getReadyMs ? 'preparing' : 'running';
}

function clampToTimeline(state: TimerState, offset: number): number {
  return state.totalMs === null ? offset : Math.min(offset, state.totalMs);
}

function phaseAt(state: TimerState, index: number): TimerPhase | null {
  return state.schedule[index]?.phase ?? null;
}

function isActive(status: TimerStatus): status is 'preparing' | 'running' {
  return status === 'preparing' || status === 'running';
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

export function start(state: TimerState, now: number): TimerState {
  if (state.status !== 'idle') return state;
  return {
    ...state,
    ...idleFields(),
    status: state.getReadyMs > 0 ? 'preparing' : 'running',
    phase: phaseAt(state, 0),
    anchorMs: now,
  };
}

export function pause(state: TimerState, now: number): TimerState {
  if (!isActive(state.status)) return state;
  const offset = offsetAt(state, now);
  const live = liveStatus(state, offset);
  // The timeline has already ended; the next tick completes it.
  if (live === 'completed') return state;
  const segmentIndex = segmentIndexAt(state.schedule, offset);
  return {
    ...state,
    status: 'paused',
    pausedFrom: live,
    pausedOffsetMs: offset,
    segmentIndex,
    phase: phaseAt(state, segmentIndex),
  };
}

export function resume(state: TimerState, now: number): TimerState {
  if (state.status !== 'paused' || state.pausedOffsetMs === null || state.pausedFrom === null) {
    return state;
  }
  return {
    ...state,
    status: state.pausedFrom,
    anchorMs: now - state.pausedOffsetMs,
    pausedOffsetMs: null,
    pausedFrom: null,
  };
}

/** Back to idle: clears laps, rounds, timing and alert bookkeeping; keeps the config. */
export function reset(state: TimerState): TimerState {
  if (state.status === 'idle') return state;
  return { ...state, ...idleFields() };
}

/** Stopwatch only, while the workout is running. */
export function lap(state: TimerState, now: number): TimerState {
  if (state.config.mode !== 'stopwatch' || !isActive(state.status)) return state;
  const offset = offsetAt(state, now);
  if (offset < state.getReadyMs) return state;
  const splitMs = offset - state.getReadyMs;
  const previous = state.laps[state.laps.length - 1];
  const lapMs = splitMs - (previous?.splitMs ?? 0);
  return {
    ...state,
    laps: [...state.laps, { index: state.laps.length + 1, lapMs, splitMs }],
  };
}

/** Stopwatch only, once the workout has begun (running or paused): freezes the final time. */
export function finish(state: TimerState, now: number): TimerState {
  if (state.config.mode !== 'stopwatch') return state;
  if (!isActive(state.status) && state.status !== 'paused') return state;
  const offset = offsetAt(state, now);
  if (offset < state.getReadyMs) return state;
  const segmentIndex = segmentIndexAt(state.schedule, offset);
  return {
    ...state,
    status: 'completed',
    endOffsetMs: offset,
    pausedOffsetMs: null,
    pausedFrom: null,
    segmentIndex,
    phase: phaseAt(state, segmentIndex),
    lastProcessedOffsetMs: Math.max(state.lastProcessedOffsetMs, offset),
    completionFired: true,
  };
}

/** AMRAP round counter; never below 0. Allowed once the workout has begun. */
export function adjustRounds(state: TimerState, delta: number): TimerState {
  if (state.config.mode !== 'amrap' || !Number.isFinite(delta)) return state;
  const allowed =
    state.status === 'running' ||
    state.status === 'completed' ||
    (state.status === 'paused' && state.pausedFrom === 'running');
  if (!allowed) return state;
  const amrapRounds = Math.max(0, state.amrapRounds + Math.trunc(delta));
  return amrapRounds === state.amrapRounds ? state : { ...state, amrapRounds };
}

/**
 * Advances the lifecycle to `now` and returns the alerts that should fire. Collects alert
 * points in (lastProcessedOffsetMs, offset], dropping stale ones (missed beeps are never
 * replayed). `complete` fires at most once.
 */
export function tick(state: TimerState, now: number): TickResult {
  if (!isActive(state.status)) return { state, alerts: [] };

  const offset = offsetAt(state, now);
  let alerts =
    offset > state.lastProcessedOffsetMs
      ? collectAlerts(state.points, state.lastProcessedOffsetMs, offset, offset)
      : [];
  const lastProcessedOffsetMs = Math.max(state.lastProcessedOffsetMs, offset);

  const status = liveStatus(state, offset);
  const timelineOffset = clampToTimeline(state, offset);
  const segmentIndex = segmentIndexAt(state.schedule, timelineOffset);
  const phase = phaseAt(state, segmentIndex);

  if (status === 'completed') {
    if (state.completionFired) alerts = alerts.filter((a) => a.kind !== 'complete');
    return {
      state: {
        ...state,
        status,
        phase,
        segmentIndex,
        endOffsetMs: timelineOffset,
        lastProcessedOffsetMs,
        completionFired: true,
      },
      alerts,
    };
  }

  return { state: { ...state, status, phase, segmentIndex, lastProcessedOffsetMs }, alerts };
}

// ---------------------------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------------------------

/**
 * Everything the UI renders, derived purely from the state and `now`. Never mutates timing.
 * While idle, it previews the first workout segment (what the clock shows once it starts).
 */
export function view(state: TimerState, now: number): TimerView {
  let status = state.status;
  let offset: number;
  if (status === 'idle') {
    offset = state.getReadyMs;
  } else {
    offset = offsetAt(state, now);
    if (isActive(status)) status = liveStatus(state, offset);
  }
  offset = clampToTimeline(state, offset);

  const segmentIndex = segmentIndexAt(state.schedule, offset);
  const segment = state.schedule[segmentIndex];
  const segmentElapsedMs = segment
    ? Math.min(Math.max(0, offset - segment.startMs), segment.durationMs ?? Infinity)
    : 0;

  const result: TimerView = {
    status,
    phase: status === 'idle' ? null : (segment?.phase ?? null),
    segmentIndex,
    remainingMs:
      segment && segment.durationMs !== null
        ? Math.max(0, segment.durationMs - segmentElapsedMs)
        : null,
    segmentElapsedMs,
    workoutElapsedMs: status === 'idle' ? 0 : Math.max(0, offset - state.getReadyMs),
    workoutTotalMs: state.totalMs === null ? null : state.totalMs - state.getReadyMs,
    laps: state.laps,
    amrapRounds: state.amrapRounds,
  };
  if (segment?.round !== undefined) result.round = segment.round;
  if (segment?.totalRounds !== undefined) result.totalRounds = segment.totalRounds;
  if (segment?.set !== undefined) result.set = segment.set;
  if (segment?.totalSets !== undefined) result.totalSets = segment.totalSets;
  if (segment?.label !== undefined) result.label = segment.label;
  return result;
}
