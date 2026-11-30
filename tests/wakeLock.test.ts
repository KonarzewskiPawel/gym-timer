// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { isDocumentVisible, onVisibilityChange } from '../src/platform/visibility';
import {
  createWakeLock,
  type WakeLockApi,
  type WakeLockSentinelLike,
} from '../src/platform/wakeLock';

class FakeSentinel extends EventTarget implements WakeLockSentinelLike {
  released = false;
  release(): Promise<void> {
    if (!this.released) {
      this.released = true;
      this.dispatchEvent(new Event('release'));
    }
    return Promise.resolve();
  }
}

class FakeApi implements WakeLockApi {
  readonly sentinels: FakeSentinel[] = [];
  fail = false;
  pending: ((s: FakeSentinel) => void) | null = null;
  deferred = false;

  request(): Promise<FakeSentinel> {
    if (this.fail) return Promise.reject(new Error('NotAllowedError'));
    const sentinel = new FakeSentinel();
    this.sentinels.push(sentinel);
    if (this.deferred) {
      return new Promise((resolve) => {
        this.pending = resolve;
      });
    }
    return Promise.resolve(sentinel);
  }
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('wake lock controller', () => {
  it('acquires and releases', async () => {
    const api = new FakeApi();
    const lock = createWakeLock(
      () => api,
      () => true,
    );
    lock.acquire();
    await flush();
    expect(lock.held).toBe(true);
    expect(api.sentinels).toHaveLength(1);
    lock.release();
    expect(lock.held).toBe(false);
    expect(api.sentinels[0]?.released).toBe(true);
  });

  it('re-acquires after the system releases it (page hidden), only while wanted', async () => {
    const api = new FakeApi();
    const lock = createWakeLock(
      () => api,
      () => true,
    );
    lock.acquire();
    await flush();
    await api.sentinels[0]?.release(); // the browser drops it when hidden
    expect(lock.held).toBe(false);
    lock.reacquire();
    await flush();
    expect(lock.held).toBe(true);
    expect(api.sentinels).toHaveLength(2);

    lock.release();
    lock.reacquire();
    await flush();
    expect(api.sentinels).toHaveLength(2);
    expect(lock.held).toBe(false);
  });

  it('does not request a second lock while one is held', async () => {
    const api = new FakeApi();
    const lock = createWakeLock(
      () => api,
      () => true,
    );
    lock.acquire();
    await flush();
    lock.acquire();
    lock.reacquire();
    await flush();
    expect(api.sentinels).toHaveLength(1);
  });

  it('releases a lock that arrives after release() was called', async () => {
    const api = new FakeApi();
    api.deferred = true;
    const lock = createWakeLock(
      () => api,
      () => true,
    );
    lock.acquire();
    lock.release();
    const sentinel = api.sentinels[0];
    api.pending?.(sentinel ?? new FakeSentinel());
    await flush();
    expect(sentinel?.released).toBe(true);
    expect(lock.held).toBe(false);
  });

  it('fails silently when unsupported, denied, or hidden', async () => {
    const unsupported = createWakeLock(
      () => null,
      () => true,
    );
    expect(() => unsupported.acquire()).not.toThrow();
    await flush();
    expect(unsupported.held).toBe(false);

    const api = new FakeApi();
    api.fail = true;
    const denied = createWakeLock(
      () => api,
      () => true,
    );
    denied.acquire();
    await flush();
    expect(denied.held).toBe(false);

    const hiddenApi = new FakeApi();
    const hidden = createWakeLock(
      () => hiddenApi,
      () => false,
    );
    hidden.acquire();
    await flush();
    expect(hiddenApi.sentinels).toHaveLength(0);
  });
});

describe('visibility', () => {
  it('calls onVisible / onHidden and unsubscribes', () => {
    const events: string[] = [];
    let state: DocumentVisibilityState = 'hidden';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    const off = onVisibilityChange(document, {
      onVisible: () => events.push('visible'),
      onHidden: () => events.push('hidden'),
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(isDocumentVisible(document)).toBe(false);
    state = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    expect(isDocumentVisible(document)).toBe(true);
    off();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(events).toEqual(['hidden', 'visible']);
  });
});
