/**
 * Renders the popup in its on and off states and saves a picture of each,
 * for pull requests. The pictures go to `.review-frames/`, which git
 * ignores. Uses the end-to-end build, so nothing here touches real sites or
 * anyone's own browser profile.
 *
 * Usage: npm run frames
 */
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { chromium } from '@playwright/test';

const EXTENSION = resolve('.output/chrome-mv3-e2e');
const OUT = resolve('.review-frames');
/** Pixels per CSS pixel: 2 keeps the pixel type sharp when zoomed. */
const SCALE = 2;

if (!existsSync(EXTENSION)) {
  console.error(
    `No end-to-end build at ${EXTENSION}. Run "npm run build:e2e" first, or use "npm run frames".`,
  );
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  deviceScaleFactor: SCALE,
  viewport: { width: 280, height: 200 },
  args: [
    // Plain greyscale text edges: coloured sub-pixel fringes only make sense
    // on the screen they were drawn for, not in a shared picture.
    '--disable-lcd-text',
    `--disable-extensions-except=${EXTENSION}`,
    `--load-extension=${EXTENSION}`,
  ],
});

try {
  const worker =
    context.serviceWorkers()[0] ??
    (await context.waitForEvent('serviceworker'));
  const id = worker.url().split('/')[2];
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/popup.html`);

  const masterSwitch = page.getByRole('switch');
  const shoot = async (state, file) => {
    await masterSwitch.and(page.locator(`[aria-checked="${state}"]`)).waitFor();
    await page.evaluate(() => globalThis.document.fonts.ready);
    // Let the thumb finish moving.
    await page.waitForTimeout(300);
    const path = resolve(OUT, file);
    await page.locator('body').screenshot({ path });
    console.log(path);
  };

  await shoot('true', 'popup-on.png');
  await masterSwitch.click();
  await shoot('false', 'popup-off.png');
} finally {
  await context.close();
}
