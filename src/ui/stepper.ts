import { stepField, type FieldSpec } from '../modes/fields';
import { h, uid } from './dom';

/** Big − value + control with press-and-hold auto-repeat, clamped to the field's range. */

export interface Stepper {
  readonly el: HTMLElement;
  setValue(value: number): void;
}

export interface StepperOptions {
  label: string;
  spec: FieldSpec;
  value: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}

const REPEAT_DELAY_MS = 400;
const REPEAT_MS = 90;
const FAST_REPEAT_MS = 40;
const FAST_AFTER_REPEATS = 8;

export function createStepper(options: StepperOptions): Stepper {
  const { spec, format } = options;
  let value = options.value;

  const labelId = uid('stepper');
  const dec = h('button', {
    type: 'button',
    class: 'stepper__btn',
    'aria-label': `Decrease ${options.label}`,
    text: '−',
  });
  const inc = h('button', {
    type: 'button',
    class: 'stepper__btn',
    'aria-label': `Increase ${options.label}`,
    text: '+',
  });
  const output = h('output', { class: 'stepper__value', 'aria-labelledby': labelId });
  const el = h(
    'div',
    { class: 'field field--stepper', role: 'group', 'aria-labelledby': labelId },
    [
      h('span', { class: 'field__label', id: labelId, text: options.label }),
      h('div', { class: 'stepper' }, [dec, output, inc]),
    ],
  );

  function render(): void {
    output.textContent = format(value);
    dec.disabled = value <= spec.min;
    inc.disabled = value >= spec.max;
  }

  function step(dir: 1 | -1): boolean {
    const next = stepField(spec, value, dir);
    if (next === value) return false;
    value = next;
    render();
    options.onChange(value);
    return true;
  }

  attachAutoRepeat(dec, () => step(-1));
  attachAutoRepeat(inc, () => step(1));
  render();

  return {
    el,
    setValue(next) {
      value = next;
      render();
    },
  };
}

/** Fires once on press, then repeats (accelerating) while held. Keyboard activation fires once. */
function attachAutoRepeat(button: HTMLButtonElement, fire: () => boolean): void {
  let timer: number | undefined;
  let repeats = 0;
  let pressedByPointer = false;

  const stop = (): void => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  };

  const loop = (): void => {
    repeats += 1;
    if (!fire()) {
      stop();
      return;
    }
    timer = window.setTimeout(loop, repeats > FAST_AFTER_REPEATS ? FAST_REPEAT_MS : REPEAT_MS);
  };

  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    pressedByPointer = true;
    stop();
    repeats = 0;
    if (fire()) timer = window.setTimeout(loop, REPEAT_DELAY_MS);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur'] as const) {
    button.addEventListener(type, stop);
  }
  button.addEventListener('keydown', () => {
    pressedByPointer = false;
  });
  // The click that follows a pointer press was already handled on pointerdown.
  button.addEventListener('click', () => {
    if (pressedByPointer) {
      pressedByPointer = false;
      return;
    }
    fire();
  });
  button.addEventListener('contextmenu', (event) => event.preventDefault());
}
