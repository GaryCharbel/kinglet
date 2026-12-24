import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import { syncToolbarIcon } from '@/src/background/toolbar-icon';
import { getSettings, initialiseSettings, watchSettings } from '@/src/storage';

export default defineBackground(() => {
  // The service worker can be stopped at any time, so it keeps no state of
  // its own: everything lives in storage.
  browser.runtime.onInstalled.addListener(() => {
    void initialiseSettings().catch((error: unknown) => {
      console.error('[kinglet] could not write the default settings', error);
    });
  });

  // Each page holds a link to the background. Nothing is sent over it: when
  // the extension is updated, switched off or removed the link closes, and
  // that is how a page learns it must clean up.
  browser.runtime.onConnect.addListener(() => undefined);

  // Wakes the worker when the browser starts, so the toolbar icon below is
  // right from the first moment and not only after the first page visit.
  browser.runtime.onStartup.addListener(() => undefined);

  // The toolbar icon follows the master switch.
  syncToolbarIcon({
    getSettings,
    watchSettings,
    setIcon: (paths) => browser.action.setIcon({ path: paths }),
    onError: (error) => {
      console.error(
        '[kinglet] could not update the toolbar icon; it may show the wrong state until the browser restarts',
        error,
      );
    },
  });
});
