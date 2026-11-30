import type { Settings } from '../modes/defaults';
import { h, setAttr, uid } from './dom';

/** Alert settings sheet (reached from the config screen only). No other settings exist. */

export interface SettingsSheet {
  open(): void;
}

type ToggleKey = 'beeps' | 'countdownBeeps' | 'flash';

export function createSettingsSheet(
  host: HTMLElement,
  options: { get: () => Settings; onChange: (settings: Settings) => void },
): SettingsSheet {
  const titleId = uid('settings');

  const toggles = new Map<ToggleKey, HTMLButtonElement>();
  const toggle = (key: ToggleKey, label: string): HTMLButtonElement => {
    const button = h('button', { type: 'button', class: 'switch-row', role: 'switch' }, [
      h('span', { class: 'switch-row__label', text: label }),
      h('span', { class: 'switch', 'aria-hidden': 'true' }),
    ]);
    button.addEventListener('click', () => {
      const current = options.get();
      options.onChange({ ...current, [key]: !current[key] });
      sync();
    });
    toggles.set(key, button);
    return button;
  };

  const volumeId = uid('volume');
  const volumeValue = h('span', { class: 'volume__value' });
  const volume = h('input', {
    type: 'range',
    id: volumeId,
    class: 'volume__input',
    min: 0,
    max: 100,
    step: 1,
  });
  volume.addEventListener('input', () => {
    options.onChange({ ...options.get(), volume: Number(volume.value) });
    sync();
  });

  const done = h('button', {
    type: 'button',
    class: 'btn btn--secondary sheet__done',
    text: 'Done',
  });

  const dialog = h('dialog', { class: 'dialog sheet', 'aria-labelledby': titleId }, [
    h('div', { class: 'dialog__body' }, [
      h('div', { class: 'sheet__header' }, [
        h('h2', { class: 'dialog__title', id: titleId, text: 'Alerts' }),
      ]),
      toggle('beeps', 'Beeps'),
      h('div', { class: 'volume' }, [
        h('label', { class: 'volume__label', for: volumeId }, ['Volume ', volumeValue]),
        volume,
      ]),
      toggle('countdownBeeps', 'Countdown beeps (last 3 s)'),
      toggle('flash', 'Screen flash'),
      done,
    ]),
  ]);
  host.append(dialog);

  done.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  function sync(): void {
    const settings = options.get();
    for (const [key, button] of toggles) {
      setAttr(button, 'aria-checked', String(settings[key]));
    }
    const countdown = toggles.get('countdownBeeps');
    if (countdown) countdown.disabled = !settings.beeps;
    volume.disabled = !settings.beeps;
    volume.value = String(settings.volume);
    setAttr(volume, 'aria-valuetext', `${settings.volume}%`);
    volumeValue.textContent = `${settings.volume}%`;
  }

  return {
    open() {
      sync();
      dialog.showModal();
      done.focus();
    },
  };
}
