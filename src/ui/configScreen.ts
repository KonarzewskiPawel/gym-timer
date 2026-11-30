import { formatDuration } from '../engine/format';
import { workoutTotalMs } from '../engine/schedule';
import type { ModeConfig, ModeId } from '../engine/types';
import { applyTabataPreset, MODE_IDS, MODE_NAMES, type ConfigMap } from '../modes/defaults';
import { FIELDS, MAX_LABEL_CHARS, MAX_LABELS, type FieldSpec } from '../modes/fields';
import { h, setHidden, uid } from './dom';
import { createStepper, type Stepper } from './stepper';

/** Mode tabs + per-mode form + Start. Edits the shared `configs` map in place. */

export interface ConfigScreen {
  readonly el: HTMLElement;
  readonly mode: ModeId;
  setStarting(starting: boolean): void;
  focusStart(): void;
}

export interface ConfigScreenOptions {
  configs: ConfigMap;
  initialMode: ModeId;
  onStart: (config: ModeConfig) => void;
  onOpenSettings: () => void;
}

const seconds = (v: number): string => formatDuration(v);
const getReady = (v: number): string => (v === 0 ? 'Off' : formatDuration(v));
const count = (v: number): string => String(v);

export function createConfigScreen(options: ConfigScreenOptions): ConfigScreen {
  const { configs } = options;
  let mode = options.initialMode;

  const stepper = (
    label: string,
    spec: FieldSpec,
    value: number,
    format: (v: number) => string,
    onChange: (v: number) => void,
  ): Stepper => createStepper({ label, spec, value, format, onChange });

  // --- Stopwatch ------------------------------------------------------------------------------
  const stopwatchPanel = panel('stopwatch', [
    note('Counts up with laps. Tap Finish to stop.'),
    stepper('Get ready', FIELDS.getReadySec, configs.stopwatch.getReadySec, getReady, (v) => {
      configs.stopwatch.getReadySec = v;
    }).el,
  ]);

  // --- EMOM -----------------------------------------------------------------------------------
  const labelsEditor = createLabelsEditor(configs);
  const emomPanel = panel('emom', [
    stepper('Every', FIELDS.emomIntervalSec, configs.emom.intervalSec, seconds, (v) => {
      configs.emom.intervalSec = v;
    }).el,
    stepper('Rounds', FIELDS.emomRounds, configs.emom.rounds, count, (v) => {
      configs.emom.rounds = v;
    }).el,
    segmented(
      'Display',
      [
        ['countdown', 'Count down'],
        ['countup', 'Count up'],
      ],
      configs.emom.display,
      (v) => {
        configs.emom.display = v;
      },
    ),
    labelsEditor.el,
    stepper('Get ready', FIELDS.getReadySec, configs.emom.getReadySec, getReady, (v) => {
      configs.emom.getReadySec = v;
    }).el,
  ]);

  // --- AMRAP ----------------------------------------------------------------------------------
  const amrapPanel = panel('amrap', [
    stepper('Time cap', FIELDS.amrapCapSec, configs.amrap.capSec, seconds, (v) => {
      configs.amrap.capSec = v;
    }).el,
    stepper('Get ready', FIELDS.getReadySec, configs.amrap.getReadySec, getReady, (v) => {
      configs.amrap.getReadySec = v;
    }).el,
  ]);

  // --- Intervals / Tabata ---------------------------------------------------------------------
  const iv = configs.intervals;
  const totalValue = h('span', { class: 'total__value' });
  const ivSteppers = {
    work: stepper('Work', FIELDS.workSec, iv.workSec, seconds, (v) => {
      configs.intervals.workSec = v;
      updateIntervals();
    }),
    rest: stepper('Rest', FIELDS.restSec, iv.restSec, seconds, (v) => {
      configs.intervals.restSec = v;
      updateIntervals();
    }),
    rounds: stepper('Rounds', FIELDS.intervalRounds, iv.rounds, count, (v) => {
      configs.intervals.rounds = v;
      updateIntervals();
    }),
    sets: stepper('Sets', FIELDS.sets, iv.sets, count, (v) => {
      configs.intervals.sets = v;
      updateIntervals();
    }),
    setRest: stepper('Rest between sets', FIELDS.setRestSec, iv.setRestSec, seconds, (v) => {
      configs.intervals.setRestSec = v;
      updateIntervals();
    }),
    getReady: stepper('Get ready', FIELDS.getReadySec, iv.getReadySec, getReady, (v) => {
      configs.intervals.getReadySec = v;
    }),
  };
  const finalRest = switchRow('Rest after the final round', iv.finalRest, (v) => {
    configs.intervals.finalRest = v;
    updateIntervals();
  });
  const tabataButton = h('button', { type: 'button', class: 'btn btn--secondary preset' }, [
    h('span', { text: 'Tabata' }),
    h('span', { class: 'preset__detail', text: '20 s / 10 s × 8' }),
  ]);
  tabataButton.addEventListener('click', () => {
    configs.intervals = applyTabataPreset(configs.intervals);
    const c = configs.intervals;
    ivSteppers.work.setValue(c.workSec);
    ivSteppers.rest.setValue(c.restSec);
    ivSteppers.rounds.setValue(c.rounds);
    ivSteppers.sets.setValue(c.sets);
    finalRest.set(c.finalRest);
    updateIntervals();
  });
  const intervalsPanel = panel('intervals', [
    tabataButton,
    h('div', { class: 'total', role: 'status' }, [
      h('span', { class: 'total__label', text: 'Total (excl. get ready)' }),
      totalValue,
    ]),
    ivSteppers.work.el,
    ivSteppers.rest.el,
    ivSteppers.rounds.el,
    ivSteppers.sets.el,
    ivSteppers.setRest.el,
    finalRest.el,
    ivSteppers.getReady.el,
  ]);

  function updateIntervals(): void {
    const c = configs.intervals;
    setHidden(ivSteppers.setRest.el, c.sets <= 1);
    totalValue.textContent = formatDuration((workoutTotalMs(c) ?? 0) / 1000);
  }
  updateIntervals();

  const panels: Record<ModeId, HTMLElement> = {
    stopwatch: stopwatchPanel,
    emom: emomPanel,
    amrap: amrapPanel,
    intervals: intervalsPanel,
  };

  // --- Tabs -----------------------------------------------------------------------------------
  const tabs = new Map<ModeId, HTMLButtonElement>();
  const tabList = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Timer mode' });
  for (const id of MODE_IDS) {
    const tab = h('button', {
      type: 'button',
      class: 'tab',
      role: 'tab',
      id: `tab-${id}`,
      'aria-controls': `panel-${id}`,
      text: MODE_NAMES[id],
    });
    tab.addEventListener('click', () => selectMode(id));
    tab.addEventListener('keydown', (event) => {
      const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (delta === 0) return;
      event.preventDefault();
      const index = (MODE_IDS.indexOf(id) + delta + MODE_IDS.length) % MODE_IDS.length;
      const next = MODE_IDS[index];
      if (next) {
        selectMode(next);
        tabs.get(next)?.focus();
      }
    });
    tabs.set(id, tab);
    tabList.append(tab);
  }

  function selectMode(next: ModeId): void {
    mode = next;
    for (const id of MODE_IDS) {
      const selected = id === next;
      const tab = tabs.get(id);
      if (tab) {
        tab.setAttribute('aria-selected', String(selected));
        tab.tabIndex = selected ? 0 : -1;
      }
      setHidden(panels[id], !selected);
    }
  }

  // --- Layout ---------------------------------------------------------------------------------
  const settingsButton = h('button', {
    type: 'button',
    class: 'btn btn--ghost',
    text: 'Alerts',
    'aria-haspopup': 'dialog',
  });
  settingsButton.addEventListener('click', options.onOpenSettings);

  const startButton = h('button', { type: 'button', class: 'btn btn--start', text: 'Start' });
  startButton.addEventListener('click', () => options.onStart(configs[mode]));

  const el = h('main', { class: 'config' }, [
    h('header', { class: 'config__header' }, [
      h('h1', { class: 'config__title', text: 'Gym Timer' }),
      settingsButton,
    ]),
    tabList,
    h('div', { class: 'config__panels' }, Object.values(panels)),
    h('footer', { class: 'config__footer' }, [
      h('p', { class: 'hint', text: 'Keep this screen open during your workout.' }),
      startButton,
    ]),
  ]);

  selectMode(mode);

  return {
    el,
    get mode() {
      return mode;
    },
    setStarting(starting) {
      startButton.disabled = starting;
    },
    focusStart() {
      startButton.focus({ preventScroll: true });
    },
  };
}

function panel(id: ModeId, children: Node[]): HTMLElement {
  return h(
    'section',
    { class: 'panel', role: 'tabpanel', id: `panel-${id}`, 'aria-labelledby': `tab-${id}` },
    children,
  );
}

function note(text: string): HTMLElement {
  return h('p', { class: 'panel__note', text });
}

function segmented<T extends string>(
  label: string,
  choices: readonly (readonly [T, string])[],
  initial: T,
  onChange: (value: T) => void,
): HTMLElement {
  const labelId = uid('seg');
  const buttons: [T, HTMLButtonElement][] = choices.map(([value, text]) => [
    value,
    h('button', { type: 'button', class: 'segmented__option', text }),
  ]);
  const sync = (selected: T): void => {
    for (const [value, button] of buttons)
      button.setAttribute('aria-pressed', String(value === selected));
  };
  for (const [value, button] of buttons) {
    button.addEventListener('click', () => {
      sync(value);
      onChange(value);
    });
  }
  sync(initial);
  return h('div', { class: 'field', role: 'group', 'aria-labelledby': labelId }, [
    h('span', { class: 'field__label', id: labelId, text: label }),
    h(
      'div',
      { class: 'segmented' },
      buttons.map(([, b]) => b),
    ),
  ]);
}

function switchRow(
  label: string,
  initial: boolean,
  onChange: (value: boolean) => void,
): { el: HTMLElement; set(value: boolean): void } {
  let value = initial;
  const button = h('button', { type: 'button', class: 'switch-row', role: 'switch' }, [
    h('span', { class: 'switch-row__label field__label', text: label }),
    h('span', { class: 'switch', 'aria-hidden': 'true' }),
  ]);
  const set = (next: boolean): void => {
    value = next;
    button.setAttribute('aria-checked', String(value));
  };
  button.addEventListener('click', () => {
    set(!value);
    onChange(value);
  });
  set(initial);
  return { el: h('div', { class: 'field' }, [button]), set };
}

/** EMOM labels: 0–10 short labels that cycle across rounds. */
function createLabelsEditor(configs: ConfigMap): { el: HTMLElement } {
  const list = h('ol', { class: 'labels__list' });
  const addButton = h('button', {
    type: 'button',
    class: 'btn btn--secondary labels__add',
    text: '+ Add label',
  });
  const el = h('div', { class: 'field labels' }, [
    h('span', { class: 'field__label', text: 'Labels (optional)' }),
    h('p', { class: 'panel__note', text: 'Shown under the clock, repeating in order each round.' }),
    list,
    addButton,
  ]);

  function render(focusIndex?: number): void {
    const labels = configs.emom.labels;
    list.replaceChildren(
      ...labels.map((text, index) => {
        const input = h('input', {
          type: 'text',
          class: 'labels__input',
          maxlength: MAX_LABEL_CHARS,
          placeholder: `Round ${index + 1}`,
          'aria-label': `Label ${index + 1}`,
          autocomplete: 'off',
          enterkeyhint: 'done',
        });
        input.value = text;
        input.addEventListener('input', () => {
          configs.emom.labels[index] = input.value;
        });
        const remove = h('button', {
          type: 'button',
          class: 'labels__remove',
          'aria-label': `Remove label ${index + 1}`,
          text: '×',
        });
        remove.addEventListener('click', () => {
          configs.emom.labels.splice(index, 1);
          render();
          addButton.focus();
        });
        if (index === focusIndex) queueMicrotask(() => input.focus());
        return h('li', { class: 'labels__row' }, [input, remove]);
      }),
    );
    setHidden(addButton, labels.length >= MAX_LABELS);
  }

  addButton.addEventListener('click', () => {
    if (configs.emom.labels.length >= MAX_LABELS) return;
    configs.emom.labels.push('');
    render(configs.emom.labels.length - 1);
  });

  render();
  return { el };
}
