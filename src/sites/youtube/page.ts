/**
 * Which page is on screen and which video it shows, from the page elements
 * first and the address second.
 *
 * These are the narrow building blocks. `readSnapshot` is the entry point
 * that never throws; call it once per tick and pass its result around.
 */
import { addressOf, parseAddress, queryFirst, type Address } from './dom';
import { parseStartTime } from './duration';
import { toVideoId } from './ids';
import { ATTRIBUTES, PAGE, SELECTORS } from './selectors';
import type { PageKind, VideoId } from './types';

/** The address to read: the one passed, or else the document's own. */
export function resolveAddress(
  doc: Document,
  href?: string | null,
): Address | null {
  return parseAddress(href === undefined ? addressOf(doc) : href);
}

/** The watch page element on screen; never the hidden one left behind. */
export function watchRoot(doc: Document): Element | null {
  return queryFirst(doc, SELECTORS.watchPage);
}

/** `/watch`, and `/live/<id>` which shows the same page. */
function isWatchAddress(address: Address | null): boolean {
  return (
    address !== null &&
    (address.path === PAGE.watchPath ||
      address.path.startsWith(PAGE.livePathPrefix))
  );
}

function videoIdInAddress(address: Address | null): VideoId | null {
  if (!address) return null;
  if (address.path === PAGE.watchPath) {
    return toVideoId(address.params.get(PAGE.videoParam));
  }
  return address.path.startsWith(PAGE.livePathPrefix)
    ? toVideoId(address.path.slice(PAGE.livePathPrefix.length))
    : null;
}

export function pageKind(doc: Document, address: Address | null): PageKind {
  const visible = queryFirst(doc, SELECTORS.visiblePage);
  if (visible) {
    if (visible.localName === PAGE.watchPageTag) return 'watch';
    if (visible.localName === PAGE.browsePageTag) {
      return visible.getAttribute(ATTRIBUTES.pageSubtype) ===
        PAGE.playlistSubtype
        ? 'playlist'
        : 'other';
    }
    // Some other element (another page type, or a wrapper another extension
    // added): let the fallbacks decide.
  }

  // Fallbacks. On a hard load the video already plays for several seconds
  // before the watch page element exists, so the address has to be enough.
  const app = queryFirst(doc, SELECTORS.app);
  if (app?.hasAttribute(ATTRIBUTES.isWatchPage)) return 'watch';
  if (watchRoot(doc)) return 'watch';
  if (queryFirst(doc, SELECTORS.playlistPage)) return 'playlist';
  if (isWatchAddress(address)) return 'watch';
  if (address?.path === PAGE.playlistPath) return 'playlist';
  return address || app ? 'other' : 'unknown';
}

/**
 * Id of the video on the watch page.
 *
 * The address comes first. After in-site navigation it changes at once,
 * while the watch element's own id attribute is the last thing to follow
 * (about 1.4 s later on the live site) and for that long still names the
 * previous video; on a hard load the element does not even exist for the
 * first seconds. The canonical link covers addresses that carry no id (a
 * channel's live page). The attribute itself is never used: an id that may
 * be the previous video's is worse than none, and a watch page without a
 * readable id is reported as exactly that.
 *
 * Away from the watch page (the miniplayer included) nothing on the page
 * names the video in play: the hidden watch element keeps the id it had,
 * even after the miniplayer has moved on to another video. No id is read.
 */
export function videoIdOf(
  doc: Document,
  address: Address | null,
  page: PageKind,
): VideoId | null {
  if (page !== 'watch') return null;
  return (
    videoIdInAddress(address) ??
    videoIdInAddress(
      parseAddress(
        queryFirst(doc, SELECTORS.canonicalLink)?.getAttribute('href') ?? null,
      ),
    )
  );
}

/**
 * Start time the address asks for (`t=`), in seconds: YouTube itself is
 * resuming the video there. `null` when the address asks for none.
 */
export function siteStartSeconds(
  address: Address | null,
  page: PageKind,
): number | null {
  if (page !== 'watch' || !address || !isWatchAddress(address)) return null;
  for (const params of [address.params, address.hashParams]) {
    for (const name of PAGE.startParams) {
      const seconds = parseStartTime(params.get(name));
      if (seconds !== null) return seconds;
    }
  }
  return null;
}
