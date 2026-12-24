import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import {
  ICON_SIZES,
  iconPaths,
  syncToolbarIcon,
  type IconPaths,
} from '@/src/background/toolbar-icon';
import type { Settings } from '@/src/storage';

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

function setup(read: Promise<Settings>): {
  icons: IconPaths[];
  errors: unknown[];
  change(settings: Settings): void;
  stopped: () => boolean;
  stop: () => void;
} {
  const icons: IconPaths[] = [];
  const errors: unknown[] = [];
  let listener: ((settings: Settings) => void) | undefined;
  let stopped = false;
  const stop = syncToolbarIcon({
    getSettings: () => read,
    watchSettings: (callback) => {
      listener = callback;
      return () => {
        stopped = true;
      };
    },
    setIcon: (paths) => {
      icons.push(paths);
      return Promise.resolve();
    },
    onError: (error) => errors.push(error),
  });
  return {
    icons,
    errors,
    change: (settings) => listener?.(settings),
    stopped: () => stopped,
    stop,
  };
}

describe('toolbar icon', () => {
  it('points at packaged files that exist, for both states and every size', () => {
    for (const enabled of [true, false]) {
      const paths = iconPaths(enabled);
      expect(Object.keys(paths).map(Number)).toEqual([...ICON_SIZES]);
      for (const path of Object.values(paths)) {
        expect(existsSync(resolve('public', path)), path).toBe(true);
      }
    }
    expect(iconPaths(true)[16]).toBe('icon/16.png');
    expect(iconPaths(false)[16]).toBe('icon/off-16.png');
    expect(iconPaths(false)[128]).toBe('icon/off-128.png');
  });

  it('shows the stored state when the worker starts', async () => {
    const on = setup(Promise.resolve({ enabled: true }));
    await flush();
    expect(on.icons).toEqual([iconPaths(true)]);

    const off = setup(Promise.resolve({ enabled: false }));
    await flush();
    expect(off.icons).toEqual([iconPaths(false)]);
  });

  it('follows the switch', async () => {
    const icon = setup(Promise.resolve({ enabled: true }));
    await flush();

    icon.change({ enabled: false });
    icon.change({ enabled: true });

    expect(icon.icons).toEqual([
      iconPaths(true),
      iconPaths(false),
      iconPaths(true),
    ]);
  });

  it('does not let a slow first read undo a newer change', async () => {
    let finish: (settings: Settings) => void = () => undefined;
    const icon = setup(
      new Promise<Settings>((resolve) => {
        finish = resolve;
      }),
    );

    icon.change({ enabled: false });
    finish({ enabled: true });
    await flush();

    expect(icon.icons).toEqual([iconPaths(false)]);
  });

  it('reports a failed read or a failed icon change and carries on', async () => {
    const failedRead = setup(Promise.reject(new Error('storage is gone')));
    await flush();
    expect(failedRead.errors).toHaveLength(1);
    expect(failedRead.icons).toEqual([]);

    const errors: unknown[] = [];
    const setIcon = vi.fn(() => Promise.reject(new Error('no such file')));
    syncToolbarIcon({
      getSettings: () => Promise.resolve({ enabled: true }),
      watchSettings: () => () => undefined,
      setIcon,
      onError: (error) => errors.push(error),
    });
    await flush();
    await flush();
    expect(setIcon).toHaveBeenCalledTimes(1);
    expect(errors).toHaveLength(1);
  });

  it('stops following when asked', () => {
    const icon = setup(Promise.resolve({ enabled: true }));
    icon.stop();
    expect(icon.stopped()).toBe(true);
  });
});
