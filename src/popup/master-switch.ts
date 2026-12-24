/**
 * The popup's master switch: shows the stored state, saves a change, and
 * says plainly what to do when storage fails.
 */
import type { Settings } from '@/src/storage';

export const READ_FAILED =
  'Could not read your settings, so the switch is off limits for now. Close this popup and open it again; if it keeps happening, reload Kinglet from the extensions page.';
export const SAVE_FAILED =
  'Could not save that change, so nothing was switched. Try the switch again; if it keeps happening, reload Kinglet from the extensions page.';

export interface MasterSwitchDeps {
  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;
  watchSettings(listener: (settings: Settings) => void): () => void;
}

export function startMasterSwitch(
  button: HTMLButtonElement,
  status: HTMLElement,
  deps: MasterSwitchDeps,
): void {
  /** The stored state is known and the switch can be used. */
  let ready = false;
  /** A change is being saved: further presses wait for it. */
  let saving = false;

  // The switch is never given the `disabled` attribute: that would drop
  // keyboard focus from it. `aria-disabled` tells assistive technology the
  // same thing and presses are ignored here instead.
  const refresh = (): void => {
    if (ready && !saving) button.removeAttribute('aria-disabled');
    else button.setAttribute('aria-disabled', 'true');
  };

  const show = (enabled: boolean): void => {
    const first = !ready;
    ready = true;
    button.setAttribute('aria-checked', String(enabled));
    button.removeAttribute('aria-busy');
    refresh();
    if (first) {
      // Let the first state paint in place before any change is animated.
      requestAnimationFrame(() => button.classList.add('is-ready'));
    }
  };

  const report = (message: string, error: unknown): void => {
    status.textContent = message;
    console.error('[kinglet]', message, error);
  };

  button.addEventListener('click', () => {
    if (!ready || saving) return;
    const next = button.getAttribute('aria-checked') !== 'true';
    status.textContent = '';
    saving = true;
    refresh();
    deps
      .updateSettings({ enabled: next })
      .then((settings) => {
        saving = false;
        show(settings.enabled);
      })
      .catch((error: unknown) => {
        saving = false;
        refresh();
        report(SAVE_FAILED, error);
      });
  });

  // Another window may change the setting while this popup is open.
  deps.watchSettings((settings) => {
    show(settings.enabled);
  });

  deps
    .getSettings()
    .then((settings) => {
      // A watched change that arrived first is newer than this read.
      if (!ready) show(settings.enabled);
    })
    .catch((error: unknown) => {
      // The state is unknown: stop looking busy, stay unusable, say why.
      button.removeAttribute('aria-busy');
      refresh();
      report(READ_FAILED, error);
    });
}
