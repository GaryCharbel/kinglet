import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  HOST_TAG,
  MAX_REATTACH,
  SETTLE_MS,
  createHostController,
  type HostController,
} from '@/src/ui/host';

const hosts = (): Element[] => [...document.querySelectorAll(HOST_TAG)];
/** Lets a burst of page changes settle: the host looks once, afterwards. */
const settle = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(SETTLE_MS);
};

describe('host element', () => {
  let controller: HostController | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    controller?.destroy();
    controller = undefined;
    vi.useRealTimers();
  });

  it('does not throw when the document has no root element for a moment', async () => {
    const empty = document.implementation.createHTMLDocument('');
    const root = empty.documentElement;
    root.remove();
    const emptyController = createHostController(empty);

    expect(() => emptyController.mount()).not.toThrow();
    expect(empty.querySelectorAll(HOST_TAG)).toHaveLength(0);

    // The page rebuilds its root: the host arrives with it.
    empty.append(root);
    await settle();
    expect(empty.querySelectorAll(HOST_TAG)).toHaveLength(1);
    emptyController.destroy();
  });

  it('adds nothing until it is mounted', () => {
    controller = createHostController(document);
    expect(hosts()).toHaveLength(0);
    expect(controller.mounted).toBe(false);
  });

  it('mounts exactly one host on the root element, even when asked twice', () => {
    controller = createHostController(document);
    controller.mount();
    controller.mount();

    expect(hosts()).toHaveLength(1);
    expect(hosts()[0]?.parentElement).toBe(document.documentElement);
    expect(controller.mounted).toBe(true);
  });

  it('draws inside its own shadow root and is hidden from screen readers', () => {
    controller = createHostController(document);
    controller.mount();
    const host = hosts()[0] as HTMLElement;

    expect(host.shadowRoot).not.toBeNull();
    expect(host.shadowRoot?.querySelectorAll('.stage')).toHaveLength(1);
    expect(host.getAttribute('aria-hidden')).toBe('true');
    expect(host.children).toHaveLength(0);
  });

  it('lets every click through and cannot be restyled from outside', () => {
    controller = createHostController(document);
    controller.mount();
    const host = hosts()[0] as HTMLElement;

    expect(host.style.getPropertyValue('pointer-events')).toBe('none');
    for (const property of ['all', 'position', 'pointer-events', 'z-index']) {
      expect(host.style.getPropertyPriority(property)).toBe('important');
    }
  });

  it('unmounts and mounts again without leaving anything behind', () => {
    controller = createHostController(document);
    controller.mount();
    controller.unmount();
    expect(hosts()).toHaveLength(0);
    expect(controller.mounted).toBe(false);

    controller.mount();
    expect(hosts()).toHaveLength(1);
  });

  it('comes back when something else removes it', async () => {
    controller = createHostController(document);
    controller.mount();

    hosts()[0]?.remove();
    await settle();

    expect(hosts()).toHaveLength(1);
    expect(controller.gaveUp).toBe(false);
  });

  it('counts a removal even when it is noticed by a second mount request', async () => {
    controller = createHostController(document);
    controller.mount();

    // The page removes the host, and before the change has settled the
    // session asks to mount again (the first-install settings write does
    // this at start; a back/forward-cache restore does it later).
    for (let removal = 0; removal < MAX_REATTACH; removal += 1) {
      hosts()[0]?.remove();
      controller.mount();
      // Not at once: the look waits for the page to settle, like any other.
      expect(hosts()).toHaveLength(0);
      await settle();
      expect(hosts()).toHaveLength(1);
    }
    hosts()[0]?.remove();
    controller.mount();
    await settle();

    expect(hosts()).toHaveLength(0);
    expect(controller.gaveUp).toBe(true);
  });

  it('spends one return, not two, when a second mount request lands inside a burst', async () => {
    controller = createHostController(document);
    controller.mount();

    hosts()[0]?.remove();
    controller.mount();
    await vi.advanceTimersByTimeAsync(SETTLE_MS / 2);
    expect(hosts()).toHaveLength(0);
    await settle();
    expect(hosts()).toHaveLength(1);

    // One return was spent: exactly MAX_REATTACH - 1 are left.
    for (let removal = 1; removal < MAX_REATTACH; removal += 1) {
      hosts()[0]?.remove();
      await settle();
      expect(hosts()).toHaveLength(1);
    }
    hosts()[0]?.remove();
    await settle();
    expect(controller.gaveUp).toBe(true);
  });

  it('does not look in a hidden tab when asked to mount again, and counts it on return', async () => {
    controller = createHostController(document);
    controller.mount();
    controller.pause();

    hosts()[0]?.remove();
    controller.mount();
    await settle();
    expect(hosts()).toHaveLength(0);

    controller.resume();
    expect(hosts()).toHaveLength(1);
    for (let removal = 1; removal < MAX_REATTACH; removal += 1) {
      hosts()[0]?.remove();
      await settle();
    }
    hosts()[0]?.remove();
    await settle();
    expect(controller.gaveUp).toBe(true);
  });

  it('mounting again after an unmount spends nothing', async () => {
    controller = createHostController(document);
    controller.mount();
    controller.unmount();
    controller.mount();
    expect(hosts()).toHaveLength(1);

    for (let removal = 0; removal < MAX_REATTACH; removal += 1) {
      hosts()[0]?.remove();
      await settle();
      expect(hosts()).toHaveLength(1);
    }
    expect(controller.gaveUp).toBe(false);
  });

  it(`gives up after being removed ${MAX_REATTACH + 1} times`, async () => {
    controller = createHostController(document);
    controller.mount();

    for (let removal = 0; removal < MAX_REATTACH; removal += 1) {
      hosts()[0]?.remove();
      await settle();
      expect(hosts()).toHaveLength(1);
    }

    hosts()[0]?.remove();
    await settle();

    expect(hosts()).toHaveLength(0);
    expect(controller.gaveUp).toBe(true);

    controller.mount();
    expect(hosts()).toHaveLength(0);
  });

  it('waits for the page to settle before coming back', async () => {
    controller = createHostController(document);
    controller.mount();

    hosts()[0]?.remove();
    await vi.advanceTimersByTimeAsync(SETTLE_MS - 1);
    expect(hosts()).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(hosts()).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('counts a burst of changes once, however many changes it holds', async () => {
    controller = createHostController(document);
    controller.mount();

    // More bursts than the budget would allow if every change counted, each
    // made of many changes; only one of the bursts removes the host.
    for (let burst = 0; burst < MAX_REATTACH + 2; burst += 1) {
      if (burst === 0) hosts()[0]?.remove();
      for (let change = 0; change < 10; change += 1) {
        const noise = document.createElement('span');
        document.documentElement.append(noise);
        await vi.advanceTimersByTimeAsync(1);
        noise.remove();
      }
      expect(vi.getTimerCount()).toBeLessThanOrEqual(1);
      await settle();
      expect(hosts()).toHaveLength(1);
    }
    expect(controller.gaveUp).toBe(false);

    // Exactly one use of the budget was spent: the rest is still there.
    for (let removal = 1; removal < MAX_REATTACH; removal += 1) {
      hosts()[0]?.remove();
      await settle();
      expect(hosts()).toHaveLength(1);
    }
    hosts()[0]?.remove();
    await settle();
    expect(controller.gaveUp).toBe(true);
  });

  it('does nothing while paused, and catches up once when resumed', async () => {
    controller = createHostController(document);
    controller.mount();

    controller.pause();
    hosts()[0]?.remove();
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 10);
    expect(hosts()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);

    controller.resume();
    expect(hosts()).toHaveLength(1);

    // Watching again: the next removal is noticed as usual.
    hosts()[0]?.remove();
    await settle();
    expect(hosts()).toHaveLength(1);
    expect(controller.gaveUp).toBe(false);
  });

  it('drops a pending look when it is paused', async () => {
    controller = createHostController(document);
    controller.mount();

    hosts()[0]?.remove();
    await vi.advanceTimersByTimeAsync(1);
    expect(vi.getTimerCount()).toBe(1);

    controller.pause();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 2);
    expect(hosts()).toHaveLength(0);
  });

  it('cleans up on resume when its extension went away while paused', () => {
    let valid = true;
    controller = createHostController(document, { isValid: () => valid });
    controller.mount();
    controller.pause();

    valid = false;
    controller.resume();

    expect(hosts()).toHaveLength(0);
    controller.mount();
    expect(hosts()).toHaveLength(0);
  });

  it('stays unmounted when resumed after being unmounted on purpose', () => {
    controller = createHostController(document);
    controller.mount();
    controller.pause();
    controller.unmount();

    controller.resume();
    expect(hosts()).toHaveLength(0);
  });

  it('spends nothing while the document has no root element', async () => {
    const page = document.implementation.createHTMLDocument('');
    const pageController = createHostController(page);
    pageController.mount();
    expect(page.querySelectorAll(HOST_TAG)).toHaveLength(1);

    // Two rounds of "emptied, left empty for a while, rebuilt". Each empty
    // moment holds more changes than the whole budget.
    for (let cycle = 0; cycle < 2; cycle += 1) {
      page.documentElement.remove();
      for (let change = 0; change < MAX_REATTACH + 2; change += 1) {
        page.append(page.createComment('rebuilding'));
        await settle();
      }
      expect(page.querySelectorAll(HOST_TAG)).toHaveLength(0);
      expect(pageController.gaveUp).toBe(false);

      for (const node of [...page.childNodes]) node.remove();
      page.append(page.createElement('html'));
      await settle();
      expect(page.querySelectorAll(HOST_TAG)).toHaveLength(1);
    }

    // Each rebuild cost one, so one use of the budget is left.
    expect(pageController.gaveUp).toBe(false);
    page.querySelector(HOST_TAG)?.remove();
    await settle();
    expect(page.querySelectorAll(HOST_TAG)).toHaveLength(1);
    pageController.destroy();
  });

  it('does not come back after it was unmounted on purpose', async () => {
    controller = createHostController(document);
    controller.mount();
    controller.unmount();
    await settle();

    expect(hosts()).toHaveLength(0);
    expect(controller.gaveUp).toBe(false);
  });

  it('never leaves two hosts: a leftover one is replaced', () => {
    const leftover = document.createElement(HOST_TAG);
    document.documentElement.append(leftover);

    controller = createHostController(document);
    controller.mount();

    expect(hosts()).toHaveLength(1);
    expect(hosts()[0]).not.toBe(leftover);
  });

  it('removes itself for good when its extension is gone', async () => {
    let valid = true;
    controller = createHostController(document, { isValid: () => valid });
    controller.mount();

    valid = false;
    hosts()[0]?.remove();
    await settle();

    expect(hosts()).toHaveLength(0);
    controller.mount();
    expect(hosts()).toHaveLength(0);
  });

  it('keeps its design tokens on an inner element, not on the host', () => {
    controller = createHostController(document);
    controller.mount();
    const host = hosts()[0] as HTMLElement;
    const stage = host.shadowRoot?.querySelector('.stage');

    expect(stage?.classList.contains('kinglet-tokens')).toBe(true);
    const css = host.shadowRoot?.adoptedStyleSheets
      .flatMap((sheet) => [...sheet.cssRules])
      .map((rule) => rule.cssText)
      .join('\n');
    expect(css).toContain('.kinglet-tokens');
    expect(css).not.toContain(':host');
  });

  it('removes the host and stays away once destroyed', () => {
    controller = createHostController(document);
    controller.mount();
    controller.destroy();
    controller.mount();

    expect(hosts()).toHaveLength(0);
  });
});
