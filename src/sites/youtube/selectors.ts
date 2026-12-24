/**
 * Every YouTube selector, attribute name and class name the extension knows.
 * Nothing outside `src/sites/youtube/` may name a YouTube element, so a site
 * redesign is fixed here and nowhere else (a unit test enforces it).
 *
 * The selectors were checked on the live site on 2026-12-24, most of them
 * twice. Entries whose note says "not seen live" come from older knowledge
 * and may be wrong: the readers treat a miss on any of them as "unknown",
 * never as an error.
 */

export interface SelectorSpec {
  /** Tried first. */
  readonly primary: string;
  /** Tried in order when the primary matches nothing. */
  readonly fallbacks: readonly string[];
  /** What the element is. */
  readonly note: string;
}

export const SELECTORS = {
  app: {
    primary: 'ytd-app',
    fallbacks: [],
    note: 'App root; carries the watch-page and miniplayer attributes.',
  },
  visiblePage: {
    primary: 'ytd-page-manager > *:not([hidden])',
    fallbacks: [],
    note: 'The page on screen. Old pages stay in the manager, hidden.',
  },
  watchPage: {
    primary: 'ytd-page-manager > ytd-watch-flexy:not([hidden])',
    fallbacks: ['ytd-watch-flexy:not([hidden])'],
    note: 'Watch page root. Stays in the DOM, hidden and stale, after leaving.',
  },
  playlistPage: {
    primary:
      'ytd-page-manager > ytd-browse[page-subtype="playlist"]:not([hidden])',
    fallbacks: ['ytd-browse[page-subtype="playlist"]:not([hidden])'],
    note: 'Root of the /playlist page.',
  },
  canonicalLink: {
    primary: 'link[rel="canonical"]',
    fallbacks: [],
    note: 'Canonical address; follows in-site navigation.',
  },
} as const satisfies Record<string, SelectorSpec>;

/** Attribute names read from YouTube elements. */
export const ATTRIBUTES = {
  /** On the watch page root: id of the video shown. */
  videoId: 'video-id',
  /** On the app root: a watch page is on screen. */
  isWatchPage: 'is-watch-page',
  /** On a browse page: which kind it is. */
  pageSubtype: 'page-subtype',
} as const;

/** Values and patterns that belong to YouTube's addresses and markup. */
export const PAGE = {
  watchPath: '/watch',
  /** `/live/<video id>` shows the same watch page. */
  livePathPrefix: '/live/',
  playlistPath: '/playlist',
  watchPageTag: 'ytd-watch-flexy',
  browsePageTag: 'ytd-browse',
  playlistSubtype: 'playlist',
  videoParam: 'v',
  startParams: ['t', 'start'],
} as const;
