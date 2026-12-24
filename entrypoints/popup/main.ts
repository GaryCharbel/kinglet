import { getSettings, updateSettings, watchSettings } from '@/src/storage';

const READ_FAILED =
  'Could not read your settings. Close this popup and open it again; if it keeps happening, reload Kinglet from the extensions page.';
const SAVE_FAILED =
  'Could not save that change. Try the switch again; if it keeps happening, reload Kinglet from the extensions page.';

function start(masterSwitch: HTMLButtonElement, status: HTMLElement): void {
  const show = (enabled: boolean): void => {
    masterSwitch.setAttribute('aria-checked', String(enabled));
    masterSwitch.removeAttribute('aria-busy');
    masterSwitch.disabled = false;
  };

  const report = (message: string, error: unknown): void => {
    status.textContent = message;
    console.error('[kinglet]', message, error);
  };

  masterSwitch.addEventListener('click', () => {
    const next = masterSwitch.getAttribute('aria-checked') !== 'true';
    status.textContent = '';
    masterSwitch.disabled = true;
    updateSettings({ enabled: next })
      .then((settings) => show(settings.enabled))
      .catch((error: unknown) => {
        masterSwitch.disabled = false;
        report(SAVE_FAILED, error);
      });
  });

  // Another window may change the setting while this popup is open.
  watchSettings((settings) => show(settings.enabled));

  getSettings()
    .then((settings) => show(settings.enabled))
    .catch((error: unknown) => report(READ_FAILED, error));
}

const masterSwitch =
  document.querySelector<HTMLButtonElement>('#master-switch');
const status = document.querySelector<HTMLElement>('#status');

if (masterSwitch === null || status === null) {
  throw new Error('The popup markup is missing its switch or status element.');
}

start(masterSwitch, status);
