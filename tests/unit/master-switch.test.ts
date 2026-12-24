import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  READ_FAILED,
  SAVE_FAILED,
  startMasterSwitch,
  type MasterSwitchDeps,
} from '@/src/popup/master-switch';
import type { Settings } from '@/src/storage';

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

interface Deferred {
  resolve(settings: Settings): void;
  reject(): void;
}

function setup(): {
  button: HTMLButtonElement;
  status: HTMLElement;
  read: Deferred;
  saves: (Deferred & { patch: Partial<Settings> })[];
  change(settings: Settings): void;
} {
  document.body.innerHTML = `
    <button id="s" role="switch" aria-checked="false" aria-busy="true"
      aria-disabled="true"></button>
    <p id="status"></p>`;
  const button = document.querySelector<HTMLButtonElement>('#s');
  const status = document.querySelector<HTMLElement>('#status');
  if (button === null || status === null) throw new Error('bad test markup');

  const defer = <T>(): {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: () => void;
  } => {
    let resolve!: (value: T) => void;
    let reject!: () => void;
    const promise = new Promise<T>((yes, no) => {
      resolve = yes;
      reject = () => {
        no(new Error('storage failed'));
      };
    });
    return { promise, resolve, reject };
  };

  const read = defer<Settings>();
  const saves: (Deferred & { patch: Partial<Settings> })[] = [];
  let listener: ((settings: Settings) => void) | undefined;
  const deps: MasterSwitchDeps = {
    getSettings: () => read.promise,
    updateSettings: (patch) => {
      const save = defer<Settings>();
      saves.push({ patch, resolve: save.resolve, reject: save.reject });
      return save.promise;
    },
    watchSettings: (callback) => {
      listener = callback;
      return () => undefined;
    },
  };
  startMasterSwitch(button, status, deps);
  return {
    button,
    status,
    read,
    saves,
    change: (settings) => listener?.(settings),
  };
}

describe('popup master switch', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('is busy and unusable until the stored state is known', () => {
    const { button, saves } = setup();
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');

    button.click();
    expect(saves).toHaveLength(0);
  });

  it('shows the stored state and becomes usable', async () => {
    const { button, read } = setup();
    read.resolve({ enabled: true });
    await flush();

    expect(button.getAttribute('aria-checked')).toBe('true');
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
  });

  it('never uses the disabled attribute, so focus is not lost', async () => {
    const { button, read, saves } = setup();
    read.resolve({ enabled: true });
    await flush();
    button.focus();

    button.click();
    expect(button.disabled).toBe(false);
    expect(document.activeElement).toBe(button);
    saves[0]?.resolve({ enabled: false });
    await flush();

    expect(button.disabled).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-checked')).toBe('false');
  });

  it('ignores presses while a change is being saved', async () => {
    const { button, read, saves } = setup();
    read.resolve({ enabled: true });
    await flush();

    button.click();
    button.click();
    button.click();
    expect(saves).toHaveLength(1);
    expect(saves[0]?.patch).toEqual({ enabled: false });
    expect(button.getAttribute('aria-disabled')).toBe('true');

    saves[0]?.resolve({ enabled: false });
    await flush();
    expect(button.hasAttribute('aria-disabled')).toBe(false);

    button.click();
    expect(saves).toHaveLength(2);
    expect(saves[1]?.patch).toEqual({ enabled: true });
  });

  it('says what happened and what to do when reading fails', async () => {
    const { button, status, read, saves } = setup();
    read.reject();
    await flush();

    expect(status.textContent).toBe(READ_FAILED);
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    expect(saves).toHaveLength(0);
  });

  it('keeps the old state and says what to do when saving fails', async () => {
    const { button, status, read, saves } = setup();
    read.resolve({ enabled: true });
    await flush();

    button.click();
    saves[0]?.reject();
    await flush();

    expect(status.textContent).toBe(SAVE_FAILED);
    expect(button.getAttribute('aria-checked')).toBe('true');
    expect(button.hasAttribute('aria-disabled')).toBe(false);

    button.click();
    expect(status.textContent).toBe('');
  });

  it('follows a change made elsewhere, and a late read does not undo it', async () => {
    const { button, read, change } = setup();
    change({ enabled: false });
    read.resolve({ enabled: true });
    await flush();

    expect(button.getAttribute('aria-checked')).toBe('false');
  });

  it('error messages name the problem and the next step', () => {
    for (const message of [READ_FAILED, SAVE_FAILED]) {
      expect(message).toMatch(/^Could not /);
      expect(message).toMatch(/reload Kinglet from the extensions page/);
    }
  });
});
