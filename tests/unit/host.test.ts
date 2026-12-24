import { afterEach, describe, expect, it } from 'vitest';

import {
  HOST_TAG,
  MAX_REATTACH,
  createHostController,
  type HostController,
} from '@/src/ui/host';

const hosts = (): Element[] => [...document.querySelectorAll(HOST_TAG)];
/** MutationObserver callbacks run after the current task. */
const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

describe('host element', () => {
  let controller: HostController | undefined;

  afterEach(() => {
    controller?.destroy();
    controller = undefined;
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
