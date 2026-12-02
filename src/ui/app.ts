import { Beeper } from '../audio/beeper';
import { SystemClock, type Clock } from '../engine/clock';
import {
  adjustRounds,
  createTimer,
  finish,
  lap,
  pause,
  reset,
  resume,
  skipNext,
  skipPrev,
  start,
  tick,
  view,
  type TickResult,
} from '../engine/engine';
import type { ModeConfig, TimerState, TimerStatus } from '../engine/types';
import type { ConfigMap, Settings } from '../modes/defaults';
import { sanitizeConfig } from '../modes/validate';
import { createAlertOutput } from '../platform/alertOutput';
import { browserStorage, createStore } from '../platform/storage';
import { isDocumentVisible, onVisibilityChange } from '../platform/visibility';
import { browserWakeLock, createWakeLock } from '../platform/wakeLock';
import { createConfigScreen } from './configScreen';
import { createConfirmDialog } from './confirmDialog';
import { createRunningScreen } from './runningScreen';
import { announcement, jumpAnnouncement } from './runningModel';
import { createSettingsSheet } from './settingsSheet';

/** Screen routing (config <-> running) and the glue between engine, platform and UI. */

const TICK_MS = 100;
/** iOS can leave `resume()` pending forever after an interruption; never block Start on it. */
const UNLOCK_TIMEOUT_MS = 1000;
const HISTORY_MARK = 'gymtimer-running';
/** Prev/Next taps within this long after a jump are ignored: a fast double tap skips one round. */
const JUMP_LOCK_MS = 300;

type Screen = 'config' | 'running';

const isActive = (status: TimerStatus): boolean => status === 'preparing' || status === 'running';
const holdsWakeLock = (status: TimerStatus): boolean => isActive(status) || status === 'paused';

export function startApp(root: HTMLElement, clock: Clock = new SystemClock()): void {
  const store = createStore(browserStorage());
  const beeper = new Beeper();
  let settings: Settings = store.loadSettings();
  beeper.setVolume(settings.volume / 100);

  const configs: ConfigMap = {
    stopwatch: store.loadConfig('stopwatch'),
    emom: store.loadConfig('emom'),
    amrap: store.loadConfig('amrap'),
    intervals: store.loadConfig('intervals'),
  };

  let screen: Screen = 'config';
  let timer: TimerState | null = null;
  let tickHandle: number | undefined;
  let frameHandle: number | undefined;
  let starting = false;
  let lastJumpAt = Number.NEGATIVE_INFINITY;

  const wakeLock = createWakeLock(browserWakeLock, () => isDocumentVisible(document));
  const confirmDialog = createConfirmDialog(root);
  const settingsSheet = createSettingsSheet(root, {
    get: () => settings,
    onChange: (next) => {
      settings = next;
      store.saveSettings(next);
      beeper.setVolume(next.volume / 100);
    },
  });

  const running = createRunningScreen({
    onExit: requestExit,
    onStart: () => {
      if (timer) void beginWorkout(timer.config);
    },
    onPauseToggle: togglePause,
    onReset: () => command((t) => reset(t)),
    onLap: () => command((t) => lap(t, clock.now())),
    onFinish: () => command((t) => finish(t, clock.now())),
    onRounds: (delta) => command((t) => adjustRounds(t, delta)),
    onPrev: () => jump(skipPrev),
    onNext: () => jump(skipNext),
  });
  const output = createAlertOutput({ beeper, flash: running.flash, settings: () => settings });

  const configScreen = createConfigScreen({
    configs,
    initialMode: 'stopwatch',
    onStart: (config) => void beginWorkout(config),
    onOpenSettings: () => settingsSheet.open(),
  });

  root.append(configScreen.el, running.el);
  // A refresh always lands on the config screen; drop a restored "running" history marker.
  if (isOurHistoryEntry()) history.replaceState(null, '');

  // --- Workout lifecycle ----------------------------------------------------------------------

  /** Called synchronously from the Start button's click handler (a user gesture). */
  async function beginWorkout(raw: ModeConfig): Promise<void> {
    if (starting) return;
    starting = true;
    configScreen.setStarting(true);
    const startedFrom = screen;
    const config = sanitizeConfig(raw);
    store.saveConfig(config);

    // 1. Audio unlock first, synchronously inside the gesture: ambient session, then the
    //    AudioContext, then the silent buffer (Appendix A). Awaited before the engine starts.
    beeper.setVolume(settings.volume / 100);
    const unlocking = beeper.unlock().then(
      () => undefined,
      () => undefined, // No Web Audio: flashes still work.
    );
    // 2. Wake lock, still inside the gesture.
    wakeLock.acquire();
    await Promise.race([unlocking, delay(UNLOCK_TIMEOUT_MS)]);

    starting = false;
    configScreen.setStarting(false);
    // The user left the running screen (✕) while audio was unlocking: don't start.
    if (startedFrom === 'running' && screen !== 'running') {
      wakeLock.release();
      return;
    }
    timer = start(createTimer(config), clock.now());
    if (screen !== 'running') enterRunningScreen(config);
    onTimerChanged(null);
    running.focusPrimary();
  }

  function command(apply: (state: TimerState) => TimerState): void {
    if (!timer) return;
    // Reconcile with the clock first, so the command acts on the state the screen shows
    // (the view can be up to one tick ahead of the last tick, e.g. just after get-ready).
    if (isActive(timer.status)) onTick();
    if (!timer) return;
    const prev = timer;
    timer = apply(timer);
    if (timer !== prev) onTimerChanged(prev);
  }

  function togglePause(): void {
    if (!timer) return;
    // A tap is a user gesture: a good moment to recover an interrupted audio context.
    void beeper.ensureRunning();
    const now = clock.now();
    command((t) => (t.status === 'paused' ? resume(t, now) : pause(t, now)));
  }

  /** Prev/Next (EMOM, Intervals): moves the timeline silently (no beep, no flash), announces the round. */
  function jump(skip: (state: TimerState, now: number) => TickResult): void {
    if (!timer || clock.now() - lastJumpAt < JUMP_LOCK_MS) return;
    // A tap is a user gesture: a good moment to recover an interrupted audio context.
    void beeper.ensureRunning();
    // Reconcile first, so the jump starts from the round the screen shows.
    if (isActive(timer.status)) onTick();
    if (!timer) return;
    const prev = timer;
    const now = clock.now();
    const result = skip(timer, now);
    if (result.state === prev) return;
    timer = result.state;
    lastJumpAt = now;
    output.play(result.alerts);
    onTimerChanged(prev, jumpAnnouncement(view(timer, now), timer.config));
  }

  function onTick(): void {
    if (!timer) return;
    const prev = timer;
    const result = tick(timer, clock.now());
    timer = result.state;
    if (result.alerts.length > 0) output.play(result.alerts);
    if (timer.status !== prev.status || timer.segmentIndex !== prev.segmentIndex) {
      onTimerChanged(prev);
    }
  }

  /**
   * Keeps loops, wake lock, announcements and the rendered screen in step with the state.
   * `announceText` replaces the automatic phase-change announcement (used after a jump).
   */
  function onTimerChanged(prev: TimerState | null, announceText?: string): void {
    if (!timer) return;
    const status = timer.status;

    if (isActive(status)) {
      tickHandle ??= window.setInterval(onTick, TICK_MS);
      frameHandle ??= window.requestAnimationFrame(frame);
    } else {
      stopLoops();
    }

    if (holdsWakeLock(status)) wakeLock.acquire();
    else wakeLock.release();

    const phaseChanged =
      prev === null ||
      prev.segmentIndex !== timer.segmentIndex ||
      (prev.status !== status && (status === 'completed' || prev.status === 'idle'));
    if (announceText !== undefined) {
      running.announce(announceText);
    } else if (status !== 'idle' && status !== 'paused' && phaseChanged) {
      running.announce(announcement(view(timer, clock.now()), timer.config));
    }
    if (status === 'idle') running.cancelHold();
    renderNow();
  }

  function frame(): void {
    frameHandle = window.requestAnimationFrame(frame);
    renderNow();
  }

  function renderNow(): void {
    if (timer && screen === 'running') running.render(view(timer, clock.now()), timer.config);
  }

  function stopLoops(): void {
    if (tickHandle !== undefined) window.clearInterval(tickHandle);
    if (frameHandle !== undefined) window.cancelAnimationFrame(frameHandle);
    tickHandle = undefined;
    frameHandle = undefined;
  }

  // --- Screens --------------------------------------------------------------------------------

  function enterRunningScreen(config: ModeConfig): void {
    screen = 'running';
    running.show(config);
    configScreen.el.hidden = true;
    running.el.hidden = false;
    document.documentElement.classList.add('is-running');
    window.scrollTo(0, 0);
    // A history entry so the browser back button/gesture asks before ending the workout.
    history.pushState({ [HISTORY_MARK]: true }, '');
  }

  function exitToConfig(historyAlreadyPopped: boolean): void {
    stopLoops();
    wakeLock.release();
    confirmDialog.dismiss();
    timer = null;
    screen = 'config';
    running.el.hidden = true;
    configScreen.el.hidden = false;
    document.documentElement.classList.remove('is-running');
    if (!historyAlreadyPopped && isOurHistoryEntry()) history.back();
    configScreen.focusStart();
  }

  function requestExit(): void {
    if (timer && holdsWakeLock(timer.status)) {
      void confirmDialog.ask(endWorkoutQuestion).then((end) => {
        if (end && screen === 'running') exitToConfig(false);
      });
    } else {
      exitToConfig(false);
    }
  }

  const endWorkoutQuestion = {
    title: 'End workout?',
    confirmLabel: 'End',
    cancelLabel: 'Keep going',
  };

  function isOurHistoryEntry(): boolean {
    const state: unknown = history.state;
    return typeof state === 'object' && state !== null && HISTORY_MARK in state;
  }

  window.addEventListener('popstate', () => {
    if (screen !== 'running') return;
    if (timer && holdsWakeLock(timer.status)) {
      void confirmDialog.ask(endWorkoutQuestion).then((end) => {
        if (screen !== 'running') return;
        if (end) exitToConfig(true);
        // "Keep going" is a user gesture, so the restored entry will be honoured by Back.
        else if (!isOurHistoryEntry()) history.pushState({ [HISTORY_MARK]: true }, '');
      });
    } else {
      exitToConfig(true);
    }
  });

  // --- Platform events ------------------------------------------------------------------------

  onVisibilityChange(document, {
    onVisible: () => {
      if (!timer) return;
      // Reconcile immediately: jumps to the right phase, stale alerts are dropped.
      if (isActive(timer.status)) onTick();
      void beeper.ensureRunning();
      if (holdsWakeLock(timer.status)) wakeLock.reacquire();
      renderNow();
    },
  });

  document.addEventListener('keydown', (event) => {
    if (screen !== 'running' || confirmDialog.open || !timer) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    switch (event.key) {
      case ' ':
        event.preventDefault();
        if (!event.repeat) togglePause();
        break;
      case 'l':
      case 'L':
        if (!event.repeat) command((t) => lap(t, clock.now()));
        break;
      case '+':
      case '=':
        command((t) => adjustRounds(t, 1));
        break;
      case '-':
      case '_':
        command((t) => adjustRounds(t, -1));
        break;
      case 'ArrowLeft':
        event.preventDefault();
        if (!event.repeat) jump(skipPrev);
        break;
      case 'ArrowRight':
        event.preventDefault();
        if (!event.repeat) jump(skipNext);
        break;
    }
  });
  // Space is the pause shortcut: stop it from also activating a focused button on keyup.
  document.addEventListener('keyup', (event) => {
    if (screen === 'running' && !confirmDialog.open && event.key === ' ') event.preventDefault();
  });

  // No accidental scrolling on the running screen, except inside the lap list.
  document.addEventListener(
    'touchmove',
    (event) => {
      if (screen !== 'running') return;
      const target = event.target;
      if (target instanceof Element && target.closest('.laps')) return;
      event.preventDefault();
    },
    { passive: false },
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
