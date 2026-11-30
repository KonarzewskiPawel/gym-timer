import { setAmbientSession } from './audioSession';

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

export interface BeepOptions {
  freq?: number;
  durationMs?: number;
  /** Seconds from now (AudioContext clock) for sample-accurate scheduling. */
  delaySec?: number;
}

/**
 * Short synthesized beeps via Web Audio. Never uses <audio>, MediaSession
 * or anything that claims audio focus, so other apps' music keeps playing.
 */
export class Beeper {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  volume = 0.6;
  onStateChange: ((state: string) => void) | null = null;

  get state(): string {
    return this.ctx ? this.ctx.state : 'not-created';
  }

  get sampleRate(): number | null {
    return this.ctx ? this.ctx.sampleRate : null;
  }

  /** Must be called from a user gesture (tap on Start). */
  async unlock(): Promise<string> {
    // 1. Ambient session FIRST, before the context exists or resumes.
    setAmbientSession();

    // 2. Create the context lazily, inside the gesture.
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
      if (!Ctor) throw new Error('Web Audio API not supported');
      this.ctx = new Ctor({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      this.ctx.onstatechange = () => this.onStateChange?.(this.ctx?.state ?? 'closed');

      // iOS unlock: play one silent sample inside the gesture.
      const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.start(0);
    }

    await this.ensureRunning();
    return this.ctx.state;
  }

  /** Re-assert ambient and resume if the OS suspended/interrupted the context. */
  async ensureRunning(): Promise<void> {
    if (!this.ctx) return;
    setAmbientSession();
    // 'interrupted' is an iOS-only state not in the TS union.
    const state = this.ctx.state as AudioContextState | 'interrupted';
    if (state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        /* needs a user gesture; caller can surface this */
      }
    }
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    if (this.master) this.master.gain.value = this.volume;
  }

  beep({ freq = 880, durationMs = 150, delaySec = 0 }: BeepOptions = {}): boolean {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || ctx.state !== 'running') return false;

    const t0 = ctx.currentTime + Math.max(0, delaySec) + 0.005;
    const dur = durationMs / 1000;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;

    // Short attack/release envelope avoids clicks.
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(1, t0 + 0.008);
    env.gain.setValueAtTime(1, t0 + Math.max(0.009, dur - 0.03));
    env.gain.linearRampToValueAtTime(0, t0 + dur);

    osc.connect(env);
    env.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
    osc.onended = () => {
      osc.disconnect();
      env.disconnect();
    };
    return true;
  }

  countdownBeep(): boolean {
    return this.beep({ freq: 880, durationMs: 120 });
  }

  transitionBeep(): boolean {
    return this.beep({ freq: 1320, durationMs: 400 });
  }
}
