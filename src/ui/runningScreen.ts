import { formatStopwatch } from '../engine/format';
import type { Lap, ModeConfig, TimerView } from '../engine/types';
import { MODE_NAMES } from '../modes/defaults';
import type { FlashFn } from '../platform/alertOutput';
import { EXIT_ICON, h, NEXT_ICON, PREV_ICON, setAttr, setHidden, setText } from './dom';
import { createHoldButton, type HoldButton } from './holdButton';
import { runningModel, type RunningModel } from './runningModel';

/** The gym-clock view: digits, phase, progress, mode controls. Rendering never mutates timing. */

export interface RunningHandlers {
  onExit: () => void;
  onStart: () => void;
  onPauseToggle: () => void;
  onReset: () => void;
  onLap: () => void;
  onFinish: () => void;
  onRounds: (delta: 1 | -1) => void;
  onPrev: () => void;
  onNext: () => void;
}

export interface RunningScreen {
  readonly el: HTMLElement;
  show(config: ModeConfig): void;
  render(view: TimerView, config: ModeConfig): void;
  announce(text: string): void;
  focusPrimary(): void;
  cancelHold(): void;
  readonly flash: FlashFn;
}

interface Controls {
  start: HTMLButtonElement;
  pause: HTMLButtonElement;
  reset: HoldButton;
  lap: HTMLButtonElement | null;
  finish: HTMLButtonElement | null;
  plus: HTMLButtonElement | null;
  minus: HTMLButtonElement | null;
  /** EMOM / Intervals round navigation. */
  prev: HTMLButtonElement | null;
  next: HTMLButtonElement | null;
}

type ControlsState = 'idle' | 'active' | 'done';

const reducedMotionQuery =
  typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

function digitsSize(text: string): string {
  if (text.length <= 5) return 's';
  if (text.length <= 7) return 'm';
  if (text.length <= 9) return 'l';
  return 'xl';
}

/**
 * Fires on pointerdown (no wait for release; used where the press moment matters, e.g. Lap)
 * and on keyboard activation, ignoring the click that follows a pointer press.
 */
function onPress(button: HTMLButtonElement, handler: () => void): void {
  let pressedByPointer = false;
  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || button.disabled) return;
    pressedByPointer = true;
    handler();
  });
  button.addEventListener('keydown', () => {
    pressedByPointer = false;
  });
  button.addEventListener('click', () => {
    if (pressedByPointer) {
      pressedByPointer = false;
      return;
    }
    handler();
  });
}

export function createRunningScreen(handlers: RunningHandlers): RunningScreen {
  const exit = h('button', { type: 'button', class: 'run__exit', 'aria-label': 'Exit workout' });
  exit.innerHTML = EXIT_ICON;
  exit.addEventListener('click', handlers.onExit);

  const modeName = h('span', { class: 'run__mode' });
  const barFill = h('div', { class: 'run__bar-fill' });
  const phase = h('div', { class: 'run__phase' });
  const digits = h('div', { class: 'run__digits', role: 'timer', 'aria-live': 'off' });
  const meta = h('div', { class: 'run__meta' });
  const sublabel = h('div', { class: 'run__sublabel' });
  const countValue = h('span', { class: 'run__count-value' });
  const count = h('div', { class: 'run__count' }, [
    countValue,
    h('span', { class: 'run__count-label', text: 'Rounds' }),
  ]);
  const laps = h('ol', { class: 'laps', 'aria-label': 'Laps' });
  const controlsEl = h('div', { class: 'run__controls' });
  const live = h('p', { class: 'sr-only', 'aria-live': 'polite', role: 'status' });

  const el = h('section', { class: 'run', 'aria-label': 'Workout' }, [
    h('header', { class: 'run__top' }, [exit, modeName]),
    h('div', { class: 'run__bar', 'aria-hidden': 'true' }, [barFill]),
    h('div', { class: 'run__main' }, [
      phase,
      digits,
      h('div', { class: 'run__info' }, [meta, sublabel, count, laps]),
    ]),
    controlsEl,
    live,
  ]);
  el.hidden = true;

  let controls: Controls | null = null;
  let renderedLaps: readonly Lap[] | null = null;
  let renderedMeta = '';
  let lastModel: RunningModel | null = null;

  function buildControls(config: ModeConfig): Controls {
    const button = (label: string, className: string, aria?: string): HTMLButtonElement =>
      h('button', { type: 'button', class: `ctl ${className}`, text: label, 'aria-label': aria });

    const start = button('Start', 'ctl--start');
    start.addEventListener('click', handlers.onStart);
    const pause = button('Pause', 'ctl--pause');
    pause.addEventListener('click', handlers.onPauseToggle);
    const reset = createHoldButton({
      label: 'Hold to reset',
      className: 'ctl--reset',
      onConfirm: handlers.onReset,
    });

    let lap: HTMLButtonElement | null = null;
    let finish: HTMLButtonElement | null = null;
    let plus: HTMLButtonElement | null = null;
    let minus: HTMLButtonElement | null = null;
    let prev: HTMLButtonElement | null = null;
    let next: HTMLButtonElement | null = null;

    if (config.mode === 'stopwatch') {
      lap = button('Lap', 'ctl--lap');
      onPress(lap, handlers.onLap);
      finish = button('Finish', 'ctl--finish');
      finish.addEventListener('click', handlers.onFinish);
    }
    if (config.mode === 'amrap') {
      plus = button('+1 Round', 'ctl--plus');
      plus.addEventListener('click', () => handlers.onRounds(1));
      minus = button('−1', 'ctl--minus', 'Remove one round');
      minus.addEventListener('click', () => handlers.onRounds(-1));
    }
    if (config.mode === 'emom' || config.mode === 'intervals') {
      // `click` like Pause: on touch screens only a release grants the user activation that
      // recovering an interrupted audio context needs.
      prev = button('', 'ctl--nav ctl--prev', 'Previous round');
      prev.insertAdjacentHTML('afterbegin', PREV_ICON);
      prev.append(h('span', { text: 'Prev' }));
      prev.addEventListener('click', handlers.onPrev);
      next = button('', 'ctl--nav ctl--next', 'Next round');
      next.append(h('span', { text: 'Next' }));
      next.insertAdjacentHTML('beforeend', NEXT_ICON);
      next.addEventListener('click', handlers.onNext);
    }

    // DOM order is the keyboard tab order (◀ PREV, PAUSE, NEXT ▶ read left to right) and the
    // landscape stacking order where a mode sets no grid areas; otherwise grid areas place them.
    controlsEl.replaceChildren(
      ...[start, plus, lap, prev, pause, next, finish, minus, reset.el].filter(
        (b): b is HTMLButtonElement => b !== null,
      ),
    );
    return { start, pause, reset, lap, finish, plus, minus, prev, next };
  }

  function renderControls(view: TimerView): void {
    if (!controls) return;
    const status = view.status;
    const state: ControlsState =
      status === 'idle' ? 'idle' : status === 'completed' ? 'done' : 'active';
    setAttr(controlsEl, 'data-state', state);

    const active = state === 'active';
    const begun =
      status === 'running' ||
      status === 'completed' ||
      (status === 'paused' && view.phase !== 'get-ready');
    setHidden(controls.start, state !== 'idle');
    setHidden(controls.pause, !active);
    setHidden(controls.reset.el, state === 'idle');
    setText(controls.pause, status === 'paused' ? 'Resume' : 'Pause');
    controls.pause.classList.toggle('is-paused', status === 'paused');

    if (controls.lap) {
      setHidden(controls.lap, !active);
      controls.lap.disabled = status !== 'running';
    }
    if (controls.finish) {
      setHidden(controls.finish, !active);
      controls.finish.disabled = !begun;
    }
    if (controls.plus && controls.minus) {
      setHidden(controls.plus, state === 'idle');
      setHidden(controls.minus, state === 'idle');
      controls.plus.disabled = !begun;
      controls.minus.disabled = !begun || view.amrapRounds === 0;
    }
    if (controls.prev && controls.next) {
      setHidden(controls.prev, !active);
      setHidden(controls.next, !active);
      // There is no previous round before the workout begins; Next skips get-ready.
      controls.prev.disabled = view.phase === 'get-ready';
    }
  }

  function renderLaps(list: readonly Lap[]): void {
    if (list === renderedLaps) return;
    renderedLaps = list;
    laps.replaceChildren(
      ...[...list]
        .reverse()
        .map((lap) =>
          h('li', { class: 'laps__row' }, [
            h('span', { class: 'laps__index', text: `Lap ${lap.index}` }),
            h('span', { class: 'laps__time', text: formatStopwatch(lap.lapMs) }),
            h('span', { class: 'laps__split', text: formatStopwatch(lap.splitMs) }),
          ]),
        ),
    );
    laps.scrollTop = 0;
  }

  function renderModel(model: RunningModel): void {
    const prev = lastModel;
    if (!prev || prev.tone !== model.tone) setAttr(el, 'data-tone', model.tone);
    if (!prev || prev.paused !== model.paused) el.toggleAttribute('data-paused', model.paused);
    setText(phase, model.label);
    setText(digits, model.digits);
    setAttr(digits, 'data-size', digitsSize(model.digits));

    const metaKey = model.meta.join('|');
    if (metaKey !== renderedMeta) {
      renderedMeta = metaKey;
      meta.replaceChildren(...model.meta.map((text) => h('span', { text })));
    }
    setText(sublabel, model.sublabel);
    setHidden(sublabel, model.sublabel === '');

    setHidden(count, model.rounds === null);
    if (model.rounds !== null) setText(countValue, String(model.rounds));

    const progress = model.progress;
    barFill.style.transform = `scaleX(${progress === null ? 0 : progress.toFixed(4)})`;
    lastModel = model;
  }

  const flash: FlashFn = (tone, opacity, durationMs, delayMs) => {
    if (document.visibilityState !== 'visible') return;
    const layer = h('div', { class: `flash flash--${tone}`, 'aria-hidden': 'true' });
    document.body.append(layer);
    if (typeof layer.animate !== 'function') {
      layer.remove();
      return;
    }
    const animation = layer.animate([{ opacity }, { opacity, offset: 0.65 }, { opacity: 0 }], {
      duration: durationMs,
      delay: delayMs,
      easing: 'linear',
    });
    const cleanup = (): void => layer.remove();
    animation.addEventListener('finish', cleanup);
    animation.addEventListener('cancel', cleanup);
  };

  return {
    el,
    flash,
    show(config) {
      setAttr(el, 'data-mode', config.mode);
      setText(modeName, MODE_NAMES[config.mode]);
      controls = buildControls(config);
      // Clear everything from the previous workout (a different mode may have run before).
      renderedLaps = null;
      renderedMeta = '';
      lastModel = null;
      for (const node of [phase, digits, sublabel, countValue]) node.textContent = '';
      meta.replaceChildren();
      laps.replaceChildren();
      setHidden(laps, config.mode !== 'stopwatch');
      setText(live, '');
    },
    render(view, config) {
      setAttr(el, 'data-status', view.status);
      renderModel(
        runningModel(view, config, { reducedMotion: reducedMotionQuery?.matches ?? false }),
      );
      renderControls(view);
      if (config.mode === 'stopwatch') renderLaps(view.laps);
    },
    announce(text) {
      setText(live, text);
    },
    focusPrimary() {
      if (!controls) return;
      const candidates = [
        controls.start,
        controls.plus,
        controls.lap,
        controls.pause,
        controls.reset.el,
      ];
      const target = candidates.find((b) => b && !b.hidden && !b.disabled);
      target?.focus({ preventScroll: true });
    },
    cancelHold() {
      controls?.reset.cancel();
    },
  };
}
