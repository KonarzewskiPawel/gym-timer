// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTimer, pause, skipNext, start, tick, view } from '../src/engine/engine';
import type { ModeConfig } from '../src/engine/types';
import { createRunningScreen, type RunningHandlers } from '../src/ui/runningScreen';
import { amrap, emom, intervals, stopwatch } from './helpers';

function handlers(): RunningHandlers {
  return {
    onExit: vi.fn(),
    onStart: vi.fn(),
    onPauseToggle: vi.fn(),
    onReset: vi.fn(),
    onLap: vi.fn(),
    onFinish: vi.fn(),
    onRounds: vi.fn(),
    onPrev: vi.fn(),
    onNext: vi.fn(),
  };
}

function mount(config: ModeConfig, h = handlers()) {
  const screen = createRunningScreen(h);
  document.body.append(screen.el);
  screen.show(config);
  const prev = screen.el.querySelector<HTMLButtonElement>('[aria-label="Previous round"]');
  const next = screen.el.querySelector<HTMLButtonElement>('[aria-label="Next round"]');
  return { screen, prev, next, h };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('running screen: Prev / Next', () => {
  it.each([emom(), intervals()])('$mode: PREV and NEXT flank PAUSE', (config) => {
    const { screen, prev, next } = mount(config);
    screen.render(view(start(createTimer(config), 0), 1_000), config);
    expect(prev?.textContent).toBe('Prev');
    expect(next?.textContent).toBe('Next');
    const order = [...screen.el.querySelectorAll('.run__controls > button')].map(
      (b) => b.className,
    );
    const at = (name: string) => order.findIndex((c) => c.includes(name));
    expect(at('ctl--prev')).toBe(at('ctl--pause') - 1);
    expect(at('ctl--next')).toBe(at('ctl--pause') + 1);
  });

  it.each([stopwatch(), amrap()])('$mode: no PREV / NEXT', (config) => {
    const { prev, next } = mount(config);
    expect(prev).toBeNull();
    expect(next).toBeNull();
  });

  it('get-ready: PREV visible but disabled, NEXT enabled (also when paused there)', () => {
    const config = emom({ getReadySec: 10 });
    const { screen, prev, next } = mount(config);
    const s = start(createTimer(config), 0);
    for (const state of [s, pause(s, 2_000)]) {
      screen.render(view(state, 2_000), config);
      expect(prev?.hidden).toBe(false);
      expect(prev?.disabled).toBe(true);
      expect(next?.hidden).toBe(false);
      expect(next?.disabled).toBe(false);
    }
    screen.render(view(s, 12_000), config);
    expect(prev?.disabled).toBe(false);
  });

  it('hidden while idle and once completed; shown while paused', () => {
    const config = emom({ rounds: 2 });
    const { screen, prev, next } = mount(config);
    screen.render(view(createTimer(config), 0), config);
    expect([prev?.hidden, next?.hidden]).toEqual([true, true]);

    const s = start(createTimer(config), 0);
    screen.render(view(pause(s, 30_000), 40_000), config);
    expect([prev?.hidden, next?.hidden]).toEqual([false, false]);

    const done = tick(s, 1e6).state;
    screen.render(view(done, 1e6), config);
    expect([prev?.hidden, next?.hidden]).toEqual([true, true]);
  });

  it('after a jump the screen shows the new round, its label, work colour and full time', () => {
    const config = emom({ labels: ['Row', 'Bike', 'Run', 'Ski'] });
    const { screen } = mount(config);
    const jumped = skipNext(start(createTimer(config), 0), 145_000).state;
    screen.render(view(jumped, 145_000), config);
    expect(screen.el.dataset.tone).toBe('work');
    expect(screen.el.querySelector('.run__digits')?.textContent).toBe('01:00');
    expect(screen.el.querySelector('.run__meta')?.textContent).toBe('Round 4 / 10');
    expect(screen.el.querySelector('.run__sublabel')?.textContent).toBe('Ski');
  });

  it('clicks call onPrev / onNext', () => {
    const config = intervals();
    const { screen, prev, next, h } = mount(config);
    screen.render(view(start(createTimer(config), 0), 1_000), config);
    prev?.click();
    next?.click();
    next?.click();
    expect(h.onPrev).toHaveBeenCalledTimes(1);
    expect(h.onNext).toHaveBeenCalledTimes(2);
  });
});
