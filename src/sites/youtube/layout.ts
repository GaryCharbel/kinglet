/**
 * Where the player is: default, theater, miniplayer or fullscreen, and
 * which player box counts as the one in use.
 */
import { attempt, isShown, matches, queryFirst, queryFirstShown } from './dom';
import { watchRoot } from './page';
import { ATTRIBUTES, PLAYER_CLASSES, SELECTORS } from './selectors';
import type { LayoutMode, PageKind } from './types';

/**
 * The player box, unless it sits inside a hidden (left-behind) page.
 *
 * Its own id is trusted anywhere in the document: the box is moved between
 * containers, and on a hard load it sits outside the watch page for a
 * while. The looser fallbacks are only tried inside the watch page on
 * screen, so they cannot pick up the small preview player that other pages
 * show on hover.
 */
export function shownPlayer(doc: Document): Element | null {
  return (
    matches(doc, SELECTORS.player.primary).find(isShown) ??
    queryFirstShown(watchRoot(doc), SELECTORS.player)
  );
}

function isInside(element: Element | null, selector: string): boolean {
  return attempt(() => (element?.closest(selector) ?? null) !== null, false);
}

export function layoutMode(doc: Document, page: PageKind): LayoutMode {
  const root = watchRoot(doc);
  const player = shownPlayer(doc);

  // Fullscreen could not be entered during the research. The standard
  // `fullscreenElement` is the signal to trust; the attribute and the class
  // are older knowledge and only ever add a "yes".
  if (
    attempt(() => doc.fullscreenElement, null) ||
    root?.hasAttribute(ATTRIBUTES.fullscreen) ||
    player?.classList.contains(PLAYER_CLASSES.fullscreen)
  ) {
    return 'fullscreen';
  }

  // The miniplayer element is always in the DOM: test the app attribute or
  // where the player actually sits, never the element's presence.
  if (
    queryFirst(doc, SELECTORS.app)?.hasAttribute(ATTRIBUTES.miniplayerActive) ||
    player?.classList.contains(PLAYER_CLASSES.minimized) ||
    isInside(player, SELECTORS.miniplayerHost.primary)
  ) {
    return 'miniplayer';
  }

  if (page !== 'watch' || !root) return 'unknown';

  return root.hasAttribute(ATTRIBUTES.theater) ||
    root.hasAttribute(ATTRIBUTES.fullBleedPlayer) ||
    isInside(player, SELECTORS.theaterContainer.primary)
    ? 'theater'
    : 'default';
}

/**
 * The player box in use. A player only counts on the watch page or in the
 * miniplayer: elsewhere (hover previews, a player left behind in a hidden
 * page) it is ignored.
 */
export function livePlayer(
  doc: Document,
  page: PageKind,
  layout: LayoutMode,
): Element | null {
  return page === 'watch' || layout === 'miniplayer' ? shownPlayer(doc) : null;
}
