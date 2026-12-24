/**
 * Plain data the YouTube adapter hands to the rest of the extension.
 *
 * Privacy rule: this data carries ids, numbers and fixed words only. It has
 * no field that could hold a title, a channel name or any other page text.
 */

/** An 11-character video id, checked by `toVideoId` before it gets this type. */
export type VideoId = string & { readonly __brand: 'VideoId' };

/** `unknown`: the page gave no evidence at all (not a recognisable page). */
export type PageKind = 'watch' | 'playlist' | 'other' | 'unknown';

/** `unknown`: no player layout could be read (for example, not a watch page). */
export type LayoutMode =
  'default' | 'theater' | 'miniplayer' | 'fullscreen' | 'unknown';
