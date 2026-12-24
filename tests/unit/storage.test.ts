import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

import {
  DATA_VERSION,
  DEFAULT_SETTINGS,
  STORAGE_KEYS,
  getSettings,
  initialiseSettings,
  normaliseSettings,
  updateSettings,
  watchSettings,
} from '@/src/storage';

const rawKey = STORAGE_KEYS.settings.replace('local:', '');

describe('settings storage', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('returns the defaults when nothing is stored', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('is on by default', () => {
    expect(DEFAULT_SETTINGS.enabled).toBe(true);
  });

  it('persists a change and reads it back', async () => {
    const saved = await updateSettings({ enabled: false });
    expect(saved).toEqual({ enabled: false });
    expect(await getSettings()).toEqual({ enabled: false });
  });

  it('stores in the local area, never the synced one', async () => {
    await updateSettings({ enabled: false });
    const local = await fakeBrowser.storage.local.get(null);
    expect(local[rawKey]).toEqual({ enabled: false });
    expect(await fakeBrowser.storage.sync.get(null)).toEqual({});
  });

  it('starts at data version 1', () => {
    expect(DATA_VERSION).toBe(1);
  });

  it('records the data version with every write', async () => {
    await updateSettings({ enabled: false });
    const afterUpdate = await fakeBrowser.storage.local.get(null);
    expect(afterUpdate[`${rawKey}$`]).toEqual({ v: DATA_VERSION });

    fakeBrowser.reset();
    await initialiseSettings();
    const afterFirstRun = await fakeBrowser.storage.local.get(null);
    expect(afterFirstRun[`${rawKey}$`]).toEqual({ v: DATA_VERSION });
  });

  it('leaves stored settings untouched when it is not a first install', async () => {
    const stored = { enabled: false, kept: 'as written' };
    await fakeBrowser.storage.local.set({ [rawKey]: stored });
    const changes = vi.fn();
    fakeBrowser.storage.onChanged.addListener(changes);

    expect(await initialiseSettings()).toEqual({ enabled: false });

    expect(changes).not.toHaveBeenCalled();
    expect((await fakeBrowser.storage.local.get(null))[rawKey]).toEqual(stored);
  });

  it('writes the defaults on first run without changing a saved choice', async () => {
    expect(await initialiseSettings()).toEqual(DEFAULT_SETTINGS);
    const stored = await fakeBrowser.storage.local.get(null);
    expect(stored[rawKey]).toEqual(DEFAULT_SETTINGS);

    await updateSettings({ enabled: false });
    expect(await initialiseSettings()).toEqual({ enabled: false });
  });

  it('falls back to defaults when stored data is damaged', async () => {
    await fakeBrowser.storage.local.set({ [rawKey]: { enabled: 'yes' } });
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);

    await fakeBrowser.storage.local.set({ [rawKey]: 'not an object' });
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('tells watchers about a change and stops when asked', async () => {
    const listener = vi.fn();
    const stop = watchSettings(listener);

    await updateSettings({ enabled: false });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenLastCalledWith({ enabled: false });

    stop();
    await updateSettings({ enabled: true });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('normaliseSettings', () => {
  it.each([undefined, null, 42, 'on', [], {}])(
    'gives the defaults for %j',
    (value) => {
      expect(normaliseSettings(value)).toEqual(DEFAULT_SETTINGS);
    },
  );

  it('keeps a valid value and drops unknown fields', () => {
    expect(normaliseSettings({ enabled: false, extra: 1 })).toEqual({
      enabled: false,
    });
  });
});
