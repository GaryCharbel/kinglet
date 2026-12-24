import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  test as base,
  chromium,
  type BrowserContext,
  type Page,
} from '@playwright/test';

import { resolvePort } from './port.mjs';

/** The fixture server's port for this test run (see port.mjs). */
export const PORT = resolvePort().port;

/** The `e2e` build: identical code, local stand-in hosts (see wxt.config.ts). */
export const KINGLET = resolve('.output/chrome-mv3-e2e');
export const RIVAL = resolve('tests/e2e/rival-extension');

export const HOST_TAG = 'kinglet-root';
export const SITES = ['twitch', 'youtube', 'github'] as const;
export type Site = (typeof SITES)[number];
export const siteUrl = (site: Site): string =>
  `http://${site}.localhost:${PORT}/`;

export async function launch(extensions: string[]): Promise<BrowserContext> {
  if (extensions.includes(KINGLET) && !existsSync(KINGLET)) {
    throw new Error(
      `No e2e build at ${KINGLET}. Run "npm run build:e2e" (or "npm run e2e") first.`,
    );
  }
  const args =
    extensions.length > 0
      ? [
          `--disable-extensions-except=${extensions.join(',')}`,
          `--load-extension=${extensions.join(',')}`,
        ]
      : [];
  // The bundled Chromium with the "chromium" channel runs extensions headless.
  return chromium.launchPersistentContext('', { channel: 'chromium', args });
}

/** Inside an extension's service worker, where this code is evaluated. */
declare global {
  // Inside an extension's service worker, where test code is evaluated.
  const chrome: {
    runtime: { getManifest(): { name: string }; reload(): void };
    action: {
      setIcon(details: { path: Record<number, string> }): Promise<void>;
    };
  };
}

/** The id of the loaded extension called `name` in its manifest. */
export async function extensionId(
  context: BrowserContext,
  name = 'Kinglet',
): Promise<string> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    for (const worker of context.serviceWorkers()) {
      const found = await worker
        .evaluate(() => chrome.runtime.getManifest().name)
        .catch(() => undefined);
      const id = worker.url().split('/')[2];
      if (found === name && id !== undefined) return id;
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`The extension "${name}" did not start in time.`);
}

export const hostCount = (page: Page): Promise<number> =>
  page.locator(HOST_TAG).count();

interface Fixtures {
  /** Chromium with only the extension under test. */
  kinglet: BrowserContext;
  /** Chromium with the extension and the rival test extension. */
  shared: BrowserContext;
  /** Chromium with no extension at all. */
  plain: BrowserContext;
}

export const test = base.extend<Fixtures>({
  kinglet: async ({}, use) => {
    const context = await launch([KINGLET]);
    await use(context);
    await context.close();
  },
  shared: async ({}, use) => {
    const context = await launch([KINGLET, RIVAL]);
    await use(context);
    await context.close();
  },
  plain: async ({}, use) => {
    const context = await launch([]);
    await use(context);
    await context.close();
  },
});

export const expect = test.expect;
