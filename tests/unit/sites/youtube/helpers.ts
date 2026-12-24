import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');

export const HOME_URL = 'https://www.youtube.com/';
export const WATCH_URL = 'https://www.youtube.com/watch?v=VIDEOID0001';
export const MUSIC_URL = 'https://www.youtube.com/watch?v=VIDEOID0002';
export const LIVE_URL = 'https://www.youtube.com/watch?v=VIDEOID0007';
export const LIST_ID = 'PLSAMPLE00000001';
export const PANEL_URL = `https://www.youtube.com/watch?v=VIDEOID0003&list=${LIST_ID}&index=3`;
export const PLAYLIST_URL = `https://www.youtube.com/playlist?list=${LIST_ID}`;

/** The address each fixture would be served at. */
const ADDRESSES: Readonly<Record<string, string>> = {
  empty: HOME_URL,
  miniplayer: HOME_URL,
  'watch-music': MUSIC_URL,
  'watch-live': LIVE_URL,
  'watch-playlist-partial': PANEL_URL,
  'playlist-page': PLAYLIST_URL,
};

/** Every fixture present, with its address. */
export const ALL_FIXTURES: readonly (readonly [string, string])[] = readdirSync(
  FIXTURES,
)
  .filter((file) => file.endsWith('.html'))
  .map((file) => file.slice(0, -'.html'.length))
  .map((name) => [name, ADDRESSES[name] ?? WATCH_URL] as const);

export function fixtureText(name: string): string {
  return readFileSync(join(FIXTURES, `${name}.html`), 'utf8');
}

/** A fresh document per call, so a test can change it freely. */
export function loadFixture(name: string): Document {
  return new DOMParser().parseFromString(fixtureText(name), 'text/html');
}

export function remove(doc: Document, selector: string): void {
  const found = doc.querySelectorAll(selector);
  if (found.length === 0) throw new Error(`Nothing matches ${selector}.`);
  found.forEach((element) => element.remove());
}

export function must(doc: ParentNode, selector: string): Element {
  const element = doc.querySelector(selector);
  if (!element) throw new Error(`Nothing matches ${selector}.`);
  return element;
}
