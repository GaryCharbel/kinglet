import { defineContentScript } from 'wxt/utils/define-content-script';

import { SITE_MATCHES } from '@/src/sites/hosts';
import { getSettings, watchSettings } from '@/src/storage';
import { createHostController } from '@/src/ui/host';

export default defineContentScript({
  matches: [...SITE_MATCHES],
  runAt: 'document_idle',
  world: 'ISOLATED',
  // The framework would otherwise post a "started" message into the page on
  // every load, where any page script could read it.
  noScriptStartedPostMessage: true,

  async main(ctx) {
    const host = createHostController(document);

    const apply = (enabled: boolean): void => {
      if (!ctx.isValid) return;
      if (enabled) host.mount();
      else host.unmount();
    };

    // The popup changes this from another context; react without a reload.
    const stopWatching = watchSettings((settings) => apply(settings.enabled));

    // The extension was updated, reloaded or removed: leave the page clean.
    ctx.onInvalidated(() => {
      stopWatching();
      host.destroy();
    });

    apply((await getSettings()).enabled);
  },
});
