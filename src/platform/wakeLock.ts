/**
 * Screen Wake Lock while a workout is active. Fails silently where unsupported or denied.
 * The browser drops the lock when the page is hidden, so `reacquire()` is called on visible.
 */

export interface WakeLockSentinelLike extends EventTarget {
  readonly released: boolean;
  release(): Promise<void>;
}

export interface WakeLockApi {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}

export interface WakeLockController {
  /** Start wanting the lock and request it now. */
  acquire(): void;
  /** Request it again if it is still wanted but was lost (e.g. after the page was hidden). */
  reacquire(): void;
  /** Stop wanting the lock and release it. */
  release(): void;
  readonly held: boolean;
}

export function browserWakeLock(): WakeLockApi | null {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator ? navigator.wakeLock : null;
}

export function createWakeLock(
  getApi: () => WakeLockApi | null,
  isVisible: () => boolean,
): WakeLockController {
  let wanted = false;
  let sentinel: WakeLockSentinelLike | null = null;
  let requesting = false;

  async function request(): Promise<void> {
    if (requesting || sentinel || !isVisible()) return;
    const api = getApi();
    if (!api) return;
    requesting = true;
    try {
      const lock = await api.request('screen');
      if (!wanted) {
        // Released while the request was in flight.
        await lock.release();
        return;
      }
      sentinel = lock;
      lock.addEventListener('release', () => {
        if (sentinel === lock) sentinel = null;
      });
    } catch {
      /* Unsupported, denied, or the page became hidden: fail silently. */
    } finally {
      requesting = false;
    }
  }

  return {
    acquire() {
      wanted = true;
      void request();
    },
    reacquire() {
      if (wanted) void request();
    },
    release() {
      wanted = false;
      const lock = sentinel;
      sentinel = null;
      if (lock && !lock.released) lock.release().catch(() => undefined);
    },
    get held() {
      return sentinel !== null;
    },
  };
}
