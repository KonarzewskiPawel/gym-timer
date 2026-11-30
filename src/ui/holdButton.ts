import { h } from './dom';

/** Hold-to-confirm button with a visible fill (used for Reset). Releasing early cancels. */

export interface HoldButton {
  readonly el: HTMLButtonElement;
  cancel(): void;
}

export function createHoldButton(options: {
  label: string;
  holdMs?: number;
  className?: string;
  onConfirm: () => void;
}): HoldButton {
  const holdMs = options.holdMs ?? 1000;
  const el = h(
    'button',
    {
      type: 'button',
      class: `ctl hold ${options.className ?? ''}`.trim(),
      'aria-label': `${options.label}: press and hold for ${holdMs / 1000} second`,
    },
    [
      h('span', { class: 'hold__fill', 'aria-hidden': 'true' }),
      h('span', { class: 'hold__label', text: options.label }),
    ],
  );
  el.style.setProperty('--hold-ms', `${holdMs}ms`);

  let timer: number | undefined;

  const cancel = (): void => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
    el.classList.remove('is-holding');
  };

  const begin = (): void => {
    cancel();
    // Force the fill back to empty before animating so every hold starts from zero.
    void el.offsetWidth;
    el.classList.add('is-holding');
    timer = window.setTimeout(() => {
      timer = undefined;
      el.classList.remove('is-holding');
      options.onConfirm();
    }, holdMs);
  };

  el.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    begin();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur'] as const) {
    el.addEventListener(type, cancel);
  }
  el.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) begin();
  });
  el.addEventListener('keyup', (event) => {
    if (event.key === 'Enter') cancel();
  });
  el.addEventListener('contextmenu', (event) => event.preventDefault());

  return { el, cancel };
}
