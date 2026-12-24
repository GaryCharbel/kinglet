/**
 * The one element the extension adds to a web page. Everything it will ever
 * draw lives inside this element's shadow root, so page styles and other
 * extensions' styles cannot reach in and ours cannot leak out.
 */
import tokens from './tokens.css?inline';

export const HOST_TAG = 'kinglet-root';

/**
 * If something keeps removing the host, put it back this many times and then
 * stay away for the rest of the page. Never fight over an element.
 */
export const MAX_REATTACH = 3;

/**
 * How long to wait after the page changes under the host before looking at
 * what happened. A page that rebuilds itself changes many times in a row:
 * waiting turns that burst into one look, and one use of the budget above.
 * 150 ms is longer than a burst of synchronous changes and the frames right
 * after it, and short enough that a missing mascot is back before it is
 * missed.
 */
export const SETTLE_MS = 150;

/*
 * Inline and `!important` so no page or extension stylesheet can restyle the
 * host. `all: initial` comes first: the later declarations override it.
 */
const HOST_STYLE: readonly (readonly [string, string])[] = [
  ['all', 'initial'],
  ['position', 'fixed'],
  ['inset', '0'],
  ['z-index', '2147483647'],
  ['pointer-events', 'none'],
  ['display', 'block'],
];

/*
 * The stage resets every inherited property again, so nothing styled on the
 * page (fonts, colours, direction) flows into what is drawn here. It also
 * carries the design tokens (see tokens.css).
 */
const STAGE_CSS = `
.stage {
  all: initial;
  position: absolute;
  inset: 0;
  display: block;
  overflow: hidden;
  pointer-events: none;
  font-family: var(--k-font-body);
  font-size: var(--k-text-size);
  color: var(--k-text);
}
`;

export interface HostController {
  /** Adds the host to the page. Safe to call when already mounted. */
  mount(): void;
  /** Removes the host. Safe to call when not mounted. */
  unmount(): void;
  /** Removes the host and stops all work. The controller is then unusable. */
  destroy(): void;
  /**
   * Stops watching the page, for a hidden tab: nothing runs there. The host
   * stays where it is.
   */
  pause(): void;
  /**
   * Watches the page again, and looks once at what changed meanwhile: a dead
   * extension cleans up, a missing host is put back.
   */
  resume(): void;
  readonly mounted: boolean;
  /** True once the host was removed by something else too many times. */
  readonly gaveUp: boolean;
}

export interface HostOptions {
  /**
   * Asked every time the page changes under the host. When it answers
   * false (the extension was updated, switched off or removed) the host
   * takes itself off the page for good.
   */
  isValid?: () => boolean;
}

function buildHost(doc: Document): HTMLElement {
  const view = doc.defaultView ?? globalThis;
  const host = doc.createElement(HOST_TAG);
  host.setAttribute('aria-hidden', 'true');
  for (const [property, value] of HOST_STYLE) {
    host.style.setProperty(property, value, 'important');
  }

  const root = host.attachShadow({ mode: 'open' });
  const sheet = new view.CSSStyleSheet();
  sheet.replaceSync(`${tokens}\n${STAGE_CSS}`);
  root.adoptedStyleSheets = [sheet];

  const stage = doc.createElement('div');
  stage.className = 'stage kinglet-tokens';
  root.append(stage);
  return host;
}

export function createHostController(
  doc: Document,
  options: HostOptions = {},
): HostController {
  const view = doc.defaultView ?? globalThis;
  let host: HTMLElement | null = null;
  let wanted = false;
  let reattached = 0;
  let gaveUp = false;
  let destroyed = false;
  let paused = false;
  let observer: MutationObserver | null = null;
  let settling: ReturnType<typeof setTimeout> | undefined;

  const stopWatching = (): void => {
    observer?.disconnect();
    observer = null;
    if (settling !== undefined) view.clearTimeout(settling);
    settling = undefined;
  };

  /** Never two hosts: a leftover from an older copy of the script goes. */
  const removeOthers = (): void => {
    for (const other of doc.querySelectorAll(HOST_TAG)) {
      if (other !== host) other.remove();
    }
  };

  const attach = (): void => {
    // A page can leave the document without a root element for a moment
    // (it is emptied, then rebuilt). Nothing to attach to: wait for the next
    // change.
    host ??= buildHost(doc);
    const root: Element | null = doc.documentElement;
    if (root === null) return;
    removeOthers();
    root.append(host);
  };

  const destroy = (): void => {
    wanted = false;
    stopWatching();
    host?.remove();
    host = null;
    destroyed = true;
  };

  const watch = (): void => {
    if (observer === null) return;
    // Two narrow targets, direct children only: the root element, to notice
    // the host being removed, and the document, to notice the root element
    // itself being replaced.
    observer.observe(doc, { childList: true });
    const root: Element | null = doc.documentElement;
    if (root !== null) observer.observe(root, { childList: true });
  };

  /** Looks at the page once, after a burst of changes has settled. */
  const settle = (): void => {
    settling = undefined;
    if (options.isValid !== undefined && !options.isValid()) {
      destroy();
      return;
    }
    if (!wanted || host === null) return;
    // The page may have swapped its root element: keep watching the new one.
    watch();
    if (host.isConnected) return;
    // No root element at this moment (the document was emptied and is being
    // rebuilt): nowhere to go yet, and nothing spent. The rebuild is itself
    // a change, which brings us back here.
    if ((doc.documentElement as Element | null) === null) return;
    if (reattached >= MAX_REATTACH) {
      gaveUp = true;
      wanted = false;
      stopWatching();
      return;
    }
    reattached += 1;
    attach();
    // Putting the host back is itself a change to the page: drop the record
    // of it, so our own work does not wake us up again.
    observer?.takeRecords();
  };

  /** The one observer's callback: debounced, so a burst is handled once. */
  const onPageChanged = (): void => {
    settling ??= view.setTimeout(settle, SETTLE_MS);
  };

  const startWatching = (): void => {
    if (observer !== null || paused) return;
    observer = new view.MutationObserver(onPageChanged);
    watch();
  };

  return {
    mount() {
      if (destroyed || gaveUp) return;
      const removedByOthers = wanted && host !== null && !host.isConnected;
      wanted = true;
      if (host?.isConnected) return;
      if (removedByOthers) {
        // Asked to mount again while already wanted, and the host is gone:
        // something else took it out. That is a removal like any other: it
        // is looked at once the page has settled and it is counted, so a
        // second request cannot hand out a free or an early return. In a
        // hidden tab the look waits for `resume`.
        if (paused) return;
        onPageChanged();
        return;
      }
      attach();
      startWatching();
    },
    unmount() {
      wanted = false;
      stopWatching();
      host?.remove();
    },
    destroy,
    pause() {
      paused = true;
      stopWatching();
    },
    resume() {
      paused = false;
      if (destroyed) return;
      if (wanted) startWatching();
      // Changes made while nothing was watching: look once, now.
      if (settling !== undefined) view.clearTimeout(settling);
      settle();
    },
    get mounted() {
      return host?.isConnected ?? false;
    },
    get gaveUp() {
      return gaveUp;
    },
  };
}
