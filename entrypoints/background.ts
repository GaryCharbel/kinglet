import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import { initialiseSettings } from '@/src/storage';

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
});
