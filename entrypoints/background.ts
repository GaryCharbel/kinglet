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
});
