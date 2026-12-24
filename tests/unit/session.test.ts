import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HEARTBEAT_MS,
  RECHECK_AFTER_MS,
  startSession,
  type SessionDeps,
} from '@/src/content/session';
import type { Settings } from '@/src/storage';
import { HOST_TAG, SETTLE_MS, createHostController } from '@/src/ui/host';

const hostCount = (): number => document.querySelectorAll(HOST_TAG).length;
/** Lets promise callbacks run. */
const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

interface Harness {
  deps: SessionDeps;
  end: () => void;
  /** Simulates the extension being updated, switched off or removed. */
  kill(): void;
  change(settings: Settings): void;
  closeLink(): void;
  resolveRead(settings: Settings): void;
  rejectRead(): void;
  reads: number;
  watching: boolean;
  linkOpen: boolean;
}

function start(initial?: Settings | 'pending'): Harness {
  let valid = true;
  let listener: ((settings: Settings) => void) | undefined;
  let onClosed: (() => void) | undefined;
  let invalidated: (() => void) | undefined;
  const pending: {
    resolve: (settings: Settings) => void;
    reject: (error: Error) => void;
  }[] = [];

  const isValid = (): boolean => valid;
  const harness = {
    reads: 0,
    watching: false,
    linkOpen: false,
    kill: () => {
      valid = false;
    },
    change: (settings: Settings) => listener?.(settings),
    closeLink: () => onClosed?.(),
    resolveRead: (settings: Settings) => pending.shift()?.resolve(settings),
    rejectRead: () => pending.shift()?.reject(new Error('storage is gone')),
  } as Harness;

  harness.deps = {
    doc: document,
    host: createHostController(document, { isValid }),
    isValid,
    onInvalidated: (callback) => {
      invalidated = callback;
    },
    getSettings: () => {
      harness.reads += 1;
      if (initial !== undefined && initial !== 'pending') {
        return Promise.resolve(initial);
      }
      return new Promise<Settings>((resolve, reject) => {
        pending.push({ resolve, reject });
      });
    },
    watchSettings: (callback) => {
      listener = callback;
      harness.watching = true;
      return () => {
        harness.watching = false;
      };
    },
    openLink: (callback) => {
      onClosed = callback;
      harness.linkOpen = true;
      return () => {
        harness.linkOpen = false;
      };
    },
  };
  harness.end = startSession(harness.deps);
  void invalidated;
  return harness;
}

describe('page session', () => {
  let harness: Harness | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    harness?.end();
    harness = undefined;
    vi.useRealTimers();
  });

  it('mounts the host when the switch is on', async () => {
    harness = start({ enabled: true });
    await flush();
    expect(hostCount()).toBe(1);
  });

  it('stays off the page when the switch is off', async () => {
    harness = start({ enabled: false });
    await flush();
    expect(hostCount()).toBe(0);
  });

  it('follows the switch without a reload', async () => {
    harness = start({ enabled: true });
    await flush();

    harness.change({ enabled: false });
    expect(hostCount()).toBe(0);
    harness.change({ enabled: true });
    expect(hostCount()).toBe(1);
  });

  it('does not let a slow first read undo a newer change', async () => {
    harness = start('pending');
    harness.change({ enabled: false });
    harness.resolveRead({ enabled: true });
    await flush();

    expect(hostCount()).toBe(0);
  });

  it('stays unmounted, without an unhandled error, when storage cannot be read', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    harness = start('pending');
    harness.rejectRead();
    await flush();
    await vi.advanceTimersByTimeAsync(10);
    process.off('unhandledRejection', unhandled);

    expect(hostCount()).toBe(0);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('keeps going when the link closes but the extension is alive', async () => {
    harness = start({ enabled: true });
    await flush();

    harness.closeLink();
    expect(hostCount()).toBe(1);
    expect(harness.watching).toBe(true);
  });

  it('cleans up when the link closes because the extension is gone', async () => {
    harness = start({ enabled: true });
    await flush();

    harness.kill();
    harness.closeLink();

    expect(hostCount()).toBe(0);
    expect(harness.watching).toBe(false);
    expect(harness.linkOpen).toBe(false);
  });

  it('checks again shortly after the link closes, in case the API lags', async () => {
    harness = start({ enabled: true });
    await flush();

    harness.closeLink();
    expect(hostCount()).toBe(1);
    harness.kill();
    await vi.advanceTimersByTimeAsync(RECHECK_AFTER_MS[0]);

    expect(hostCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cleans up even when the dead extension API throws', async () => {
    harness = start({ enabled: true });
    await flush();
    const deps = harness.deps;
    const end = startSession({
      ...deps,
      watchSettings: () => () => {
        throw new Error('Extension context invalidated.');
      },
      openLink: () => () => {
        throw new Error('Extension context invalidated.');
      },
    });
    await flush();

    expect(() => end()).not.toThrow();
    expect(hostCount()).toBe(0);
  });

  it('cleans up on the heartbeat when the extension is gone', async () => {
    harness = start({ enabled: true });
    await flush();

    harness.kill();
    expect(hostCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);

    expect(hostCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cleans up when the page is shown again and the extension is gone', async () => {
    harness = start({ enabled: true });
    await flush();

    harness.kill();
    window.dispatchEvent(new Event('pageshow'));

    expect(hostCount()).toBe(0);
  });

  it('cleans up when the page changes under a dead copy', async () => {
    harness = start({ enabled: true });
    await flush();

    harness.kill();
    document.querySelector(HOST_TAG)?.remove();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(hostCount()).toBe(0);

    const noise = document.createElement('span');
    document.documentElement.append(noise);
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    noise.remove();
    expect(hostCount()).toBe(0);
  });

  it('cleans up without throwing when the extension is already dead at the start and cleanup throws', () => {
    let valid = true;
    const isValid = (): boolean => valid;
    const dead = (): never => {
      throw new Error('Extension context invalidated.');
    };
    const end = startSession({
      doc: document,
      host: createHostController(document, { isValid }),
      isValid,
      onInvalidated: () => undefined,
      getSettings: () => Promise.resolve({ enabled: true }),
      watchSettings: () => dead,
      // The link reports closed while the session is still starting, and
      // by then the extension is gone.
      openLink: (onClosed) => {
        valid = false;
        onClosed();
        return dead;
      },
    });

    expect(hostCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(() => {
      end();
    }).not.toThrow();
    expect(hostCount()).toBe(0);
  });

  describe('in a hidden tab', () => {
    const setVisibility = (state: DocumentVisibilityState): void => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
      document.dispatchEvent(new Event('visibilitychange'));
    };

    it('does nothing while hidden, then puts a removed host back once', async () => {
      harness = start({ enabled: true });
      await flush();

      setVisibility('hidden');
      document.querySelector(HOST_TAG)?.remove();
      await vi.advanceTimersByTimeAsync(SETTLE_MS * 20);
      expect(hostCount()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);

      setVisibility('visible');
      expect(hostCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(SETTLE_MS * 2);
      expect(hostCount()).toBe(1);
    });

    it('cleans up on becoming visible when the extension went away', async () => {
      harness = start({ enabled: true });
      await flush();

      setVisibility('hidden');
      harness.kill();
      expect(hostCount()).toBe(1);

      setVisibility('visible');
      expect(hostCount()).toBe(0);
      expect(harness.watching).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('starts paused when the page loads in a hidden tab', async () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      harness = start({ enabled: true });
      await flush();
      expect(hostCount()).toBe(1);

      document.querySelector(HOST_TAG)?.remove();
      await vi.advanceTimersByTimeAsync(SETTLE_MS * 2);
      expect(hostCount()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);

      setVisibility('visible');
      expect(hostCount()).toBe(1);
    });
  });

  it('does not come back after it cleaned up', async () => {
    harness = start({ enabled: true });
    await flush();
    harness.kill();
    harness.closeLink();

    harness.change({ enabled: true });
    window.dispatchEvent(new Event('pageshow'));

    expect(hostCount()).toBe(0);
  });

  it('reads the switch again when the page returns from history', async () => {
    harness = start({ enabled: true });
    await flush();
    const readsBefore = harness.reads;

    const restored = new Event('pageshow') as Event & { persisted: boolean };
    Object.defineProperty(restored, 'persisted', { value: true });
    window.dispatchEvent(restored);
    await flush();
    expect(harness.reads).toBe(readsBefore + 1);

    const fresh = new Event('pageshow') as Event & { persisted: boolean };
    Object.defineProperty(fresh, 'persisted', { value: false });
    window.dispatchEvent(fresh);
    await flush();
    expect(harness.reads).toBe(readsBefore + 1);
  });

  it('applies what it reads after returning from history', async () => {
    let stored: Settings = { enabled: true };
    harness = start('pending');
    harness.resolveRead(stored);
    await flush();
    expect(hostCount()).toBe(1);

    stored = { enabled: false };
    const restored = new Event('pageshow');
    Object.defineProperty(restored, 'persisted', { value: true });
    window.dispatchEvent(restored);
    harness.resolveRead(stored);
    await flush();

    expect(hostCount()).toBe(0);
  });

  it('runs no heartbeat while the tab is hidden', async () => {
    harness = start({ enabled: true });
    await flush();
    expect(vi.getTimerCount()).toBe(1);

    const state = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(0);

    state.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(vi.getTimerCount()).toBe(1);
  });

  it('removes its listeners and timer when it ends', async () => {
    harness = start({ enabled: true });
    await flush();

    harness.end();

    expect(hostCount()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(harness.watching).toBe(false);
    expect(harness.linkOpen).toBe(false);
  });
});
