import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';

import { startSession } from '@/src/content/session';
import { SITE_MATCHES } from '@/src/sites/hosts';
import { getSettings, watchSettings } from '@/src/storage';
import { createHostController } from '@/src/ui/host';

/** Name of the link each page holds to the background. */
const LINK_NAME = 'kinglet:page';

export default defineContentScript({
  matches: [...SITE_MATCHES],
  runAt: 'document_idle',
  world: 'ISOLATED',
  // The framework would otherwise post a "started" message into the page on
  // every load, where any page script could read it.
  noScriptStartedPostMessage: true,

  main(ctx) {
    const isValid = (): boolean => ctx.isValid;

    startSession({
      doc: document,
      host: createHostController(document, { isValid }),
      isValid,
      onInvalidated: (callback) => {
        ctx.onInvalidated(callback);
      },
      getSettings,
      watchSettings,
      openLink(onClosed) {
        try {
          const port = browser.runtime.connect({ name: LINK_NAME });
          port.onDisconnect.addListener(() => {
            // Reading the error marks it as handled, so the browser does
            // not report it in the page's console.
            void browser.runtime.lastError;
            onClosed();
          });
          return () => {
            port.disconnect();
          };
        } catch {
          // The extension is already gone.
          onClosed();
          return () => undefined;
        }
      },
    });
  },
});
