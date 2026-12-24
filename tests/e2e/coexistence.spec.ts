import type { Page } from '@playwright/test';

import {
  HOST_TAG,
  SITES,
  expect,
  extensionId,
  hostCount,
  siteUrl,
  test,
} from './fixtures';

interface KeyEntry {
  type: 'keydown' | 'keyup';
  key: string;
  prevented: boolean;
  preventedLater: boolean | null;
}

interface Probe {
  loadId: string;
  keys: KeyEntry[];
  clicks: number;
  messages: string[];
}

const probe = (page: Page): Promise<Probe> =>
  page.evaluate(() => (window as unknown as { __probe: Probe }).__probe);

/** The page's markup with the extension's one element taken out. */
const pageWithoutHost = (page: Page): Promise<string> =>
  page.evaluate((tag) => {
    const copy = document.documentElement.cloneNode(true) as HTMLElement;
    copy.querySelectorAll(tag).forEach((element) => element.remove());
    return copy.outerHTML;
  }, HOST_TAG);

const styleCounts = (page: Page): Promise<number[]> =>
  page.evaluate(() => [
    document.styleSheets.length,
    document.adoptedStyleSheets.length,
    document.head.children.length,
    document.body.children.length,
  ]);

for (const site of SITES) {
  test(`${site}: nothing is posted to the page`, async ({ kinglet }) => {
    const page = await kinglet.newPage();
    await page.goto(siteUrl(site));
    await expect(page.locator(HOST_TAG)).toHaveCount(1);
    // A posted message is delivered in a later task: give it time to land.
    await page.waitForTimeout(300);

    expect((await probe(page)).messages).toEqual([]);
  });

  test(`${site}: one host element with its own shadow root`, async ({
    kinglet,
  }) => {
    const page = await kinglet.newPage();
    await page.goto(siteUrl(site));
    await expect(page.locator(HOST_TAG)).toHaveCount(1);

    const host = await page.evaluate((tag) => {
      const element = document.querySelector(tag) as HTMLElement;
      const style = getComputedStyle(element);
      return {
        parentIsRoot: element.parentElement === document.documentElement,
        hasShadowRoot: element.shadowRoot !== null,
        stages: element.shadowRoot?.querySelectorAll('.stage').length,
        lightChildren: element.children.length,
        pointerEvents: style.pointerEvents,
        position: style.position,
        ariaHidden: element.getAttribute('aria-hidden'),
      };
    }, HOST_TAG);

    expect(host).toEqual({
      parentIsRoot: true,
      hasShadowRoot: true,
      stages: 1,
      lightChildren: 0,
      pointerEvents: 'none',
      position: 'fixed',
      ariaHidden: 'true',
    });
  });

  test(`${site}: the page is identical with and without the extension`, async ({
    kinglet,
    plain,
  }) => {
    const withExtension = await kinglet.newPage();
    await withExtension.goto(siteUrl(site));
    await expect(withExtension.locator(HOST_TAG)).toHaveCount(1);

    const without = await plain.newPage();
    await without.goto(siteUrl(site));
    expect(await hostCount(without)).toBe(0);

    expect(await pageWithoutHost(withExtension)).toBe(
      await pageWithoutHost(without),
    );
    expect(await styleCounts(withExtension)).toEqual(
      await styleCounts(without),
    );
  });
}

test('the master switch removes and restores the host without a reload', async ({
  kinglet,
}) => {
  const page = await kinglet.newPage();
  await page.goto(siteUrl('twitch'));
  await expect(page.locator(HOST_TAG)).toHaveCount(1);
  const { loadId } = await probe(page);

  const popup = await kinglet.newPage();
  await popup.goto(
    `chrome-extension://${await extensionId(kinglet)}/popup.html`,
  );
  const masterSwitch = popup.getByRole('switch');
  await expect(popup.getByRole('heading', { name: 'Kinglet' })).toBeVisible();
  await expect(masterSwitch).toHaveAttribute('aria-checked', 'true');

  await masterSwitch.click();
  await expect(masterSwitch).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator(HOST_TAG)).toHaveCount(0);

  // The choice survives opening a new page.
  const second = await kinglet.newPage();
  await second.goto(siteUrl('github'));
  await second.waitForTimeout(500);
  expect(await hostCount(second)).toBe(0);

  await masterSwitch.click();
  await expect(masterSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator(HOST_TAG)).toHaveCount(1);
  await expect(second.locator(HOST_TAG)).toHaveCount(1);

  expect((await probe(page)).loadId).toBe(loadId);
});

test('no key press is prevented or stopped', async ({ kinglet }) => {
  const page = await kinglet.newPage();
  await page.goto(siteUrl('youtube'));
  await expect(page.locator(HOST_TAG)).toHaveCount(1);

  const keys = ['k', 'f', 'Space', 'ArrowLeft', 'ArrowRight', 'Escape', 'Tab'];
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  for (const key of keys) await page.keyboard.press(key);

  const seen = (await probe(page)).keys;
  expect(seen.map((entry) => entry.key)).toEqual([
    'k',
    'f',
    ' ',
    'ArrowLeft',
    'ArrowRight',
    'Escape',
    'Tab',
  ]);
  expect(seen.every((entry) => !entry.prevented)).toBe(true);

  await page.locator('#search').fill('');
  await page.locator('#search').pressSequentially('lofi beats');
  await expect(page.locator('#search')).toHaveValue('lofi beats');
});

test('clicks pass through the host to the page', async ({ kinglet }) => {
  const page = await kinglet.newPage();
  await page.goto(siteUrl('twitch'));
  await expect(page.locator(HOST_TAG)).toHaveCount(1);

  // The host covers the viewport; a real click must still reach the page.
  await page.locator('#bottom-button').click();
  expect((await probe(page)).clicks).toBe(1);
});

test('stops coming back after being removed too many times', async ({
  kinglet,
}) => {
  const page = await kinglet.newPage();
  await page.goto(siteUrl('github'));

  for (let removal = 0; removal < 3; removal += 1) {
    await expect(page.locator(HOST_TAG)).toHaveCount(1);
    await page.evaluate(
      (tag) => document.querySelector(tag)?.remove(),
      HOST_TAG,
    );
  }
  await expect(page.locator(HOST_TAG)).toHaveCount(1);

  await page.evaluate((tag) => document.querySelector(tag)?.remove(), HOST_TAG);
  await page.waitForTimeout(500);
  expect(await hostCount(page)).toBe(0);
});

test('shares the page with an extension that rearranges and restyles it', async ({
  shared,
}) => {
  await extensionId(shared, 'Rival test extension');
  const page = await shared.newPage();
  await page.goto(siteUrl('twitch'));

  // The rival removes every element it does not know from the document root.
  await expect(page.locator('html')).toHaveAttribute(
    'data-rival-swept',
    /^[1-9]/,
  );
  await expect(page.locator(HOST_TAG)).toHaveCount(1);

  const result = await page.evaluate((tag) => {
    const host = document.querySelector(tag) as HTMLElement;
    const stage = host.shadowRoot?.querySelector('.stage') as HTMLElement;
    const hostStyle = getComputedStyle(host);
    const stageStyle = getComputedStyle(stage);
    return {
      // Kinglet is not broken by the rival's styles.
      hostDisplay: hostStyle.display,
      hostPointerEvents: hostStyle.pointerEvents,
      hostZIndex: hostStyle.zIndex,
      stageColor: stageStyle.color,
      stageOutline: stageStyle.outlineStyle,
      stageFont: stageStyle.fontFamily,
      // The rival is not broken by Kinglet.
      rivalBadge: document.querySelectorAll('#rival-badge').length,
      rivalStyle: document.querySelectorAll('#rival-style').length,
      removable: document.querySelectorAll('#removable').length,
      bodyBackground: getComputedStyle(document.body).backgroundColor,
      headingColor: getComputedStyle(document.querySelector('h1') as Element)
        .color,
    };
  }, HOST_TAG);

  expect(result).toEqual({
    hostDisplay: 'block',
    hostPointerEvents: 'none',
    hostZIndex: '2147483647',
    stageColor: 'rgb(236, 230, 255)',
    stageOutline: 'none',
    stageFont: expect.not.stringContaining('fantasy'),
    rivalBadge: 1,
    rivalStyle: 1,
    removable: 0,
    bodyBackground: 'rgb(0, 0, 255)',
    headingColor: 'rgb(255, 0, 0)',
  });

  await page.locator('#bottom-button').click();
  expect((await probe(page)).clicks).toBe(1);
});
