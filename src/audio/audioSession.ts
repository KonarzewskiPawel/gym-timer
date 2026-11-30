/**
 * iOS Safari 16.4+ exposes `navigator.audioSession`. Setting its type to
 * 'ambient' makes Web Audio mix with other apps' audio (music keeps playing,
 * no ducking). It MUST be set before the AudioContext is created or resumed.
 *
 * Other browsers do not implement it; Web Audio already mixes there.
 */

export type AudioSessionType =
  | 'auto'
  | 'playback'
  | 'transient'
  | 'transient-solo'
  | 'ambient'
  | 'play-and-record';

export interface AudioSessionLike extends EventTarget {
  type: AudioSessionType;
  readonly state?: string;
}

export function getAudioSession(): AudioSessionLike | null {
  const nav = navigator as Navigator & { audioSession?: AudioSessionLike };
  return nav.audioSession ?? null;
}

export interface AmbientResult {
  supported: boolean;
  type: AudioSessionType | null;
  error?: string;
}

/** Idempotent. Call before creating/resuming the AudioContext, every time. */
export function setAmbientSession(): AmbientResult {
  const session = getAudioSession();
  if (!session) return { supported: false, type: null };
  try {
    if (session.type !== 'ambient') session.type = 'ambient';
    return { supported: true, type: session.type };
  } catch (e) {
    return {
      supported: true,
      type: session.type,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
