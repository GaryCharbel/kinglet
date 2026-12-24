import type { Page } from '@playwright/test';

import {
  HOST_TAG,
  PORT,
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

  test(`${site}: the page's markup is identical with and without the extension`, async ({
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

test('no key press or release is prevented or stopped', async ({ kinglet }) => {
  const page = await kinglet.newPage();
  await page.goto(siteUrl('youtube'));
  await expect(page.locator(HOST_TAG)).toHaveCount(1);

  const keys = ['k', 'f', 'Space', 'ArrowLeft', 'ArrowRight', 'Escape'];
  const expected = ['k', 'f', ' ', 'ArrowLeft', 'ArrowRight', 'Escape'];
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  for (const key of keys) await page.keyboard.press(key);
  // `preventedLater` is filled in a later task, after every listener ran.
  await page.waitForTimeout(100);

  const seen = (await probe(page)).keys;
  expect(
    seen.filter((entry) => entry.type === 'keydown').map((e) => e.key),
  ).toEqual(expected);
  expect(
    seen.filter((entry) => entry.type === 'keyup').map((e) => e.key),
  ).toEqual(expected);
  expect(seen.filter((entry) => entry.prevented)).toEqual([]);
  expect(seen.filter((entry) => entry.preventedLater !== false)).toEqual([]);
});

test('keys keep their effect: typing, Tab and Space', async ({ kinglet }) => {
  const page = await kinglet.newPage();
  await page.goto(siteUrl('youtube'));
  await expect(page.locator(HOST_TAG)).toHaveCount(1);

  await page.locator('#search').focus();
  await page.locator('#search').pressSequentially('lofi beats');
  await expect(page.locator('#search')).toHaveValue('lofi beats');

  await page.keyboard.press('Tab');
  await expect(page.locator('#bottom-button')).toBeFocused();

  await page.keyboard.press('Space');
  expect((await probe(page)).clicks).toBe(1);

  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#search')).toBeFocused();
});

test('clicks pass through the host to the page', async ({ kinglet }) => {
  const page = await kinglet.newPage();
  await page.goto(siteUrl('twitch'));
  await expect(page.locator(HOST_TAG)).toHaveCount(1);

  // The host covers the viewport; a real click must still reach the page.
  await page.locator('#bottom-button').click();
  expect((await probe(page)).clicks).toBe(1);
});

test('puts a removed host back once the page has settled, not at once', async ({
  kinglet,
}) => {
  const page = await kinglet.newPage();
  await page.goto(siteUrl('github'));
  await expect(page.locator(HOST_TAG)).toHaveCount(1);

  // Remove it, let every pending microtask and one more task run, and look:
  // it must not be back yet.
  const rightAfter = await page.evaluate(async (tag) => {
    document.querySelector(tag)?.remove();
    await new Promise((resolve) => setTimeout(resolve, 20));
    return document.querySelectorAll(tag).length;
  }, HOST_TAG);
  expect(rightAfter).toBe(0);

  await expect(page.locator(HOST_TAG)).toHaveCount(1);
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

  // The rival removes the first element it does not know from the document
  // root, whenever that element appears.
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

test('the host returns when the page replaces its root element', async ({
  kinglet,
}) => {
  const page = await kinglet.newPage();
  await page.goto(siteUrl('github'));
  await expect(page.locator(HOST_TAG)).toHaveCount(1);

  await page.evaluate(() => {
    const next = document.createElement('html');
    next.append(document.createElement('head'), document.createElement('body'));
    document.replaceChild(next, document.documentElement);
  });
  await expect(page.locator(HOST_TAG)).toHaveCount(1);

  // The new root is watched too.
  await page.evaluate((tag) => document.querySelector(tag)?.remove(), HOST_TAG);
  await expect(page.locator(HOST_TAG)).toHaveCount(1);
});

test('a copy whose extension went away leaves the page clean', async ({
  kinglet,
}) => {
  const page = await kinglet.newPage();
  await page.goto(siteUrl('twitch'));
  await expect(page.locator(HOST_TAG)).toHaveCount(1);
  const { loadId } = await probe(page);

  // Reloading the extension leaves the script already on the page without
  // a live extension, as an update, switching it off or removing it does.
  // (In this test browser the reloaded extension does not start again, so
  // the takeover by a new copy on the next page load is not covered here.)
  await extensionId(kinglet);
  const [worker] = kinglet.serviceWorkers();
  await worker?.evaluate(() => chrome.runtime.reload()).catch(() => undefined);

  await expect(page.locator(HOST_TAG)).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await hostCount(page)).toBe(0);
  expect((await probe(page)).loadId).toBe(loadId);
});

test('the popup switch works from the keyboard and keeps focus', async ({
  kinglet,
}) => {
  const popup = await kinglet.newPage();
  await popup.goto(
    `chrome-extension://${await extensionId(kinglet)}/popup.html`,
  );
  const masterSwitch = popup.getByRole('switch');
  await expect(masterSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(masterSwitch).not.toHaveAttribute('aria-busy', 'true');

  await masterSwitch.focus();
  await popup.keyboard.press('Space');
  await expect(masterSwitch).toHaveAttribute('aria-checked', 'false');
  await expect(masterSwitch).toBeFocused();

  await popup.keyboard.press('Space');
  await expect(masterSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(masterSwitch).toBeFocused();
  await expect(popup.locator('#status')).toBeEmpty();
});

test('the browser makes no request beyond the pages themselves', async ({
  kinglet,
}) => {
  const requests: string[] = [];
  kinglet.on('request', (request) => requests.push(request.url()));
  const id = await extensionId(kinglet);

  for (const site of SITES) {
    const page = await kinglet.newPage();
    await page.goto(siteUrl(site));
    await expect(page.locator(HOST_TAG)).toHaveCount(1);
  }
  const popup = await kinglet.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.getByRole('switch').click();
  await expect(popup.getByRole('switch')).toHaveAttribute(
    'aria-checked',
    'false',
  );
  await popup.getByRole('switch').click();
  await popup.waitForTimeout(500);

  const allowed = (address: string): boolean => {
    const url = new URL(address);
    if (url.protocol === 'chrome-extension:') return url.hostname === id;
    return (
      url.protocol === 'http:' &&
      url.hostname.endsWith('.localhost') &&
      url.port === String(PORT)
    );
  };
  expect(requests.length).toBeGreaterThan(SITES.length);
  expect(requests.filter((address) => !allowed(address))).toEqual([]);
});

test('the service worker sets the off icons, then the normal ones, when the switch is used', async ({
  kinglet,
}) => {
  const id = await extensionId(kinglet);
  const [worker] = kinglet.serviceWorkers();
  if (worker === undefined) throw new Error('The service worker is gone.');

  // Record what the worker asks the browser to show. The browser offers no
  // way to read the current icon back, so this is the only place to look.
  await worker.evaluate(() => {
    const scope = globalThis as unknown as { kingletIconCalls: string[][] };
    scope.kingletIconCalls = [];
    const action = chrome.action;
    const original = action.setIcon.bind(action);
    action.setIcon = (details) => {
      scope.kingletIconCalls.push(Object.values(details.path));
      return original(details);
    };
  });
  // The worker also sets the icon once when it starts, which can land just
  // after the recorder is in place, so each step looks at the latest call.
  const latest = (): Promise<string[] | undefined> =>
    worker.evaluate(() =>
      (
        globalThis as unknown as { kingletIconCalls: string[][] }
      ).kingletIconCalls.at(-1),
    );
  const sizes = [16, 32, 48, 128];
  const expected = (prefix: string): string[] =>
    sizes.map((size) => `icon/${prefix}${String(size)}.png`);

  const popup = await kinglet.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  const masterSwitch = popup.getByRole('switch');

  await masterSwitch.click();
  await expect(masterSwitch).toHaveAttribute('aria-checked', 'false');
  await expect.poll(latest).toEqual(expected('off-'));

  await masterSwitch.click();
  await expect(masterSwitch).toHaveAttribute('aria-checked', 'true');
  await expect.poll(latest).toEqual(expected(''));
});

test('the toolbar icon follows the switch without an error', async ({
  kinglet,
}) => {
  const id = await extensionId(kinglet);
  const [worker] = kinglet.serviceWorkers();
  if (worker === undefined) throw new Error('The service worker is gone.');
  const errors: string[] = [];
  worker.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  const popup = await kinglet.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  const masterSwitch = popup.getByRole('switch');
  await masterSwitch.click();
  await expect(masterSwitch).toHaveAttribute('aria-checked', 'false');
  await masterSwitch.click();
  await expect(masterSwitch).toHaveAttribute('aria-checked', 'true');
  await popup.waitForTimeout(300);
  expect(errors).toEqual([]);

  // The browser accepts every packaged icon, in both states. (It offers no
  // way to read back which icon is showing.)
  for (const prefix of ['', 'off-']) {
    const failure = await worker.evaluate(
      (paths) =>
        chrome.action.setIcon({ path: paths }).then(
          () => null,
          (error: unknown) => String(error),
        ),
      Object.fromEntries(
        [16, 32, 48, 128].map((size) => [
          size,
          `icon/${prefix}${String(size)}.png`,
        ]),
      ),
    );
    expect(failure).toBeNull();
  }

  // A file that is not packaged is refused: the check above is a real one.
  const missing = await worker.evaluate(() =>
    chrome.action.setIcon({ path: { 16: 'icon/none.png' } }).then(
      () => null,
      (error: unknown) => String(error),
    ),
  );
  expect(missing).not.toBeNull();
});
