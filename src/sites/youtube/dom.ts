/**
 * Small read-only helpers shared by the YouTube readers. Nothing here
 * changes the page: no writes, no events, no player methods.
 */
import type { SelectorSpec } from './selectors';

/** Runs a reader and returns `fallback` if anything at all goes wrong. */
export function attempt<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

/** Every match of one selector; empty when the query itself fails. */
export function matches(root: ParentNode | null, selector: string): Element[] {
  if (!root) return [];
  return attempt(() => [...root.querySelectorAll(selector)], []);
}

/** All matches of the first selector in the spec that matches anything. */
export function queryAll(
  root: ParentNode | null,
  spec: SelectorSpec,
): Element[] {
  for (const selector of [spec.primary, ...spec.fallbacks]) {
    const found = matches(root, selector);
    if (found.length > 0) return found;
  }
  return [];
}

/** First match of the primary selector, or else of each fallback in turn. */
export function queryFirst(
  root: ParentNode | null,
  spec: SelectorSpec,
): Element | null {
  return queryAll(root, spec)[0] ?? null;
}

/**
 * False for an element inside a `hidden` container. YouTube keeps old pages
 * in the DOM, hidden, with stale content: those must never be read as live.
 */
export function isShown(element: Element): boolean {
  return attempt(() => element.closest('[hidden]') === null, false);
}

/** First match that is not inside a hidden container. */
export function queryFirstShown(
  root: ParentNode | null,
  spec: SelectorSpec,
): Element | null {
  for (const selector of [spec.primary, ...spec.fallbacks]) {
    const shown = matches(root, selector).find(isShown);
    if (shown) return shown;
  }
  return null;
}

export interface Address {
  readonly path: string;
  readonly params: URLSearchParams;
  readonly hashParams: URLSearchParams;
}

/**
 * Splits an absolute, protocol-relative or site-relative address into path,
 * query and hash. Written by hand because link `href` attributes on the
 * page are relative and no base address should be invented for them.
 */
export function parseAddress(href: unknown): Address | null {
  if (typeof href !== 'string' || href.trim() === '') return null;
  const local = href.trim().replace(/^(?:[a-z][a-z0-9+.-]*:)?\/\/[^/?#]*/i, '');
  const hashAt = local.indexOf('#');
  const beforeHash = hashAt === -1 ? local : local.slice(0, hashAt);
  const hash = hashAt === -1 ? '' : local.slice(hashAt + 1);
  const queryAt = beforeHash.indexOf('?');
  const path = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  const query = queryAt === -1 ? '' : beforeHash.slice(queryAt + 1);
  return attempt<Address | null>(
    () => ({
      path: path === '' ? '/' : path,
      params: new URLSearchParams(query),
      hashParams: new URLSearchParams(hash),
    }),
    null,
  );
}

/** The document's own address, or `null` for a document that has none. */
export function addressOf(doc: Document): string | null {
  return attempt(() => {
    const location = doc.location as Location | null;
    const href = location?.href;
    return typeof href === 'string' && href !== 'about:blank' ? href : null;
  }, null);
}
