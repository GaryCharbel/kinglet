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

/*
 * Inline and `!important` so no page or extension stylesheet can restyle the
 * host. `all: initial` comes first: the later declarations override it.
 */
const HOST_STYLE: ReadonlyArray<readonly [string, string]> = [
  ['all', 'initial'],
  ['position', 'fixed'],
  ['inset', '0'],
  ['z-index', '2147483647'],
  ['pointer-events', 'none'],
  ['display', 'block'],
];

/*
 * The stage resets every inherited property again, so nothing styled on the
 * page (fonts, colours, direction) flows into what is drawn here.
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
  readonly mounted: boolean;
  /** True once the host was removed by something else too many times. */
  readonly gaveUp: boolean;
}

function buildHost(doc: Document): HTMLElement {
  const host = doc.createElement(HOST_TAG);
  host.setAttribute('aria-hidden', 'true');
  for (const [property, value] of HOST_STYLE) {
    host.style.setProperty(property, value, 'important');
  }

  const root = host.attachShadow({ mode: 'open' });
  const sheet = new (doc.defaultView ?? globalThis).CSSStyleSheet();
  sheet.replaceSync(`${tokens}\n${STAGE_CSS}`);
  root.adoptedStyleSheets = [sheet];

  const stage = doc.createElement('div');
  stage.className = 'stage';
  root.append(stage);
  return host;
}

export function createHostController(doc: Document): HostController {
  let host: HTMLElement | null = null;
  let wanted = false;
  let reattached = 0;
  let gaveUp = false;
  let destroyed = false;
  let observer: MutationObserver | null = null;

  const stopWatching = (): void => {
    observer?.disconnect();
    observer = null;
  };

  const attach = (): void => {
    host ??= buildHost(doc);
    doc.documentElement.append(host);
  };

  const onRootChanged = (): void => {
    if (!wanted || host === null || host.isConnected) return;
    if (reattached >= MAX_REATTACH) {
      gaveUp = true;
      wanted = false;
      stopWatching();
      return;
    }
    reattached += 1;
    attach();
  };

  const startWatching = (): void => {
    if (observer !== null) return;
    const Observer = (doc.defaultView ?? globalThis).MutationObserver;
    // Direct children of the root element only: the narrowest scope that
    // still notices the host being removed.
    observer = new Observer(onRootChanged);
    observer.observe(doc.documentElement, { childList: true });
  };

  return {
    mount() {
      if (destroyed || gaveUp) return;
      wanted = true;
      if (host?.isConnected) return;
      attach();
      startWatching();
    },
    unmount() {
      wanted = false;
      stopWatching();
      host?.remove();
    },
    destroy() {
      this.unmount();
      host = null;
      destroyed = true;
    },
    get mounted() {
      return host?.isConnected ?? false;
    },
    get gaveUp() {
      return gaveUp;
    },
  };
}
