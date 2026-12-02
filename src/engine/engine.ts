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

// ---------------------------------------------------------------------------------------------
// Round navigation (EMOM and Intervals)
// ---------------------------------------------------------------------------------------------

/** Where navigation stands: schedule indexes of every round's work segment, and the current one. */
interface RoundPosition {
  workIndexes: number[];
  /** Index into `workIndexes`; -1 during get-ready. */
  current: number;
}

/**
 * The state's timeline offset if Prev/Next may act on it, else null: EMOM or Intervals, begun and
 * not over. An active timeline that has already ended (before the tick notices) is not navigable;
 * the next tick completes it, as with `pause`.
 */
function navigableOffset(state: TimerState, now: number): number | null {
  if (state.config.mode !== 'emom' && state.config.mode !== 'intervals') return null;
  if (state.status === 'paused') return state.pausedOffsetMs;
  if (!isActive(state.status)) return null;
  const offset = offsetAt(state, now);
  return liveStatus(state, offset) === 'completed' ? null : offset;
}

/**
 * A round starts at its work segment; a rest or set-rest belongs to the round before it. Rounds
 * are counted across the whole workout, so navigation crosses set boundaries.
 */
function roundPosition(state: TimerState, offset: number): RoundPosition {
  const segmentIndex = segmentIndexAt(state.schedule, offset);
  const workIndexes: number[] = [];
  let current = -1;
  state.schedule.forEach((segment, index) => {
    if (segment.phase !== 'work') return;
    workIndexes.push(index);
    if (index <= segmentIndex) current = workIndexes.length - 1;
  });
  return { workIndexes, current };
}

/**
 * Moves the timeline to the start of segment `index` (always a work segment) with its full
 * time remaining. Only the position changes: running re-anchors, paused stays paused there,
 * preparing becomes running. Alert bookkeeping restarts at the target, so the skipped part never
 * fires and a repeated round fires again. A jump is silent: it emits no alert, and the boundary
 * point at the target is excluded from the next tick's (target, offset] window, so it never
 * fires either.
 */
function jumpTo(state: TimerState, now: number, index: number): TickResult {
  const segment = state.schedule[index];
  if (!segment) return { state, alerts: [] };
  const target = segment.startMs;
  const moved = {
    ...state,
    segmentIndex: index,
    phase: segment.phase,
    lastProcessedOffsetMs: target,
  };
  const next: TimerState =
    state.status === 'paused'
      ? { ...moved, pausedOffsetMs: target, pausedFrom: 'running' }
      : { ...moved, status: 'running', anchorMs: now - target };
  return { state: next, alerts: [] };
}

/**
 * Next on the last round: the workout ends now, as if the timeline had reached its end. Silent
 * like every jump; `completionFired` is set so `complete` can never fire later.
 */
function completeByJump(state: TimerState): TickResult {
  if (state.totalMs === null) return { state, alerts: [] };
  const endOffsetMs = state.totalMs;
  const segmentIndex = segmentIndexAt(state.schedule, endOffsetMs);
  return {
    state: {
      ...state,
      status: 'completed',
      phase: phaseAt(state, segmentIndex),
      segmentIndex,
      endOffsetMs,
      pausedOffsetMs: null,
      pausedFrom: null,
      lastProcessedOffsetMs: endOffsetMs,
      completionFired: true,
    },
    alerts: [],
  };
}

/**
 * EMOM/Intervals: skip the rest of the current round and start the next one from its beginning.
 * From get-ready it starts round 1; on the last round it completes the workout. Allowed while
 * preparing, running or paused (a paused timer stays paused at the target).
 */
export function skipNext(state: TimerState, now: number): TickResult {
  const offset = navigableOffset(state, now);
  if (offset === null) return { state, alerts: [] };
  const { workIndexes, current } = roundPosition(state, offset);
  const target = workIndexes[current + 1];
  return target === undefined ? completeByJump(state) : jumpTo(state, now, target);
}

/**
 * EMOM/Intervals: restart the previous round from its beginning (round 1 restarts itself).
 * No effect during get-ready. A paused timer stays paused at the target.
 */
export function skipPrev(state: TimerState, now: number): TickResult {
  const offset = navigableOffset(state, now);
  if (offset === null) return { state, alerts: [] };
  const { workIndexes, current } = roundPosition(state, offset);
  if (current < 0) return { state, alerts: [] };
  const target = workIndexes[Math.max(0, current - 1)];
  return target === undefined ? { state, alerts: [] } : jumpTo(state, now, target);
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
