import { describe, expect, it } from 'vitest';

import { parseAddress } from '@/src/sites/youtube/dom';
import { toVideoId } from '@/src/sites/youtube/ids';
import {
  pageKind,
  resolveAddress,
  siteStartSeconds,
  videoIdOf,
} from '@/src/sites/youtube/page';

import {
  HOME_URL,
  loadFixture,
  must,
  PLAYLIST_URL,
  remove,
  WATCH_URL,
} from './helpers';

function read(doc: Document, href?: string | null) {
  const address = resolveAddress(doc, href);
  const page = pageKind(doc, address);
  return {
    page,
    videoId: videoIdOf(doc, address, page),
    start: siteStartSeconds(address, page),
  };
}

describe('page kind', () => {
  it.each([
    ['watch-playing', WATCH_URL, 'watch'],
    ['watch-tampered', WATCH_URL, 'watch'],
    ['watch-hard-load-early', WATCH_URL, 'watch'],
    [
      'watch-hard-load-early',
      'https://www.youtube.com/live/VIDEOID0001',
      'watch',
    ],
    ['empty', HOME_URL, 'other'],
    ['empty', PLAYLIST_URL, 'playlist'],
    ['empty', null, 'unknown'],
  ] as const)('%s at %s is "%s"', (fixture, url, kind) => {
    expect(read(loadFixture(fixture), url).page).toBe(kind);
  });

  it('trusts the page on screen over the address', () => {
    expect(read(loadFixture('watch-playing'), HOME_URL).page).toBe('watch');
  });

  it('ignores a watch page that was left behind, hidden', () => {
    const doc = loadFixture('watch-playing');
    must(doc, 'ytd-watch-flexy').setAttribute('hidden', '');
    must(doc, 'ytd-browse').removeAttribute('hidden');
    must(doc, 'ytd-app').removeAttribute('is-watch-page');

    expect(read(doc, HOME_URL)).toEqual({
      page: 'other',
      videoId: null,
      start: null,
    });
  });

  it('recognises the playlist page from its element', () => {
    const doc = loadFixture('watch-playing');
    must(doc, 'ytd-watch-flexy').setAttribute('hidden', '');
    const browse = must(doc, 'ytd-browse');
    browse.removeAttribute('hidden');
    browse.setAttribute('page-subtype', 'playlist');
    expect(read(doc, HOME_URL).page).toBe('playlist');
  });

  it('falls back to the app attribute, then to the address', () => {
    const doc = loadFixture('watch-playing');
    remove(doc, 'ytd-page-manager');
    expect(read(doc, HOME_URL).page).toBe('watch');

    must(doc, 'ytd-app').removeAttribute('is-watch-page');
    expect(read(doc, HOME_URL).page).toBe('other');
    expect(read(doc, WATCH_URL).page).toBe('watch');
  });

  it("uses the document's own address when none is passed", () => {
    const doc = loadFixture('empty');
    const own = { href: PLAYLIST_URL };
    Object.defineProperty(doc, 'location', { value: own, configurable: true });
    expect(read(doc).page).toBe('playlist');

    own.href = 'about:blank';
    expect(read(doc).page).toBe('unknown');
  });
});

describe('video id', () => {
  it('takes the id from the address first', () => {
    const doc = loadFixture('watch-playing');
    expect(read(doc, WATCH_URL).videoId).toBe('VIDEOID0001');
    // After in-site navigation the address is ahead of the page: the watch
    // element and the canonical link still name the previous video.
    expect(
      read(doc, 'https://www.youtube.com/watch?v=VIDEOID0002').videoId,
    ).toBe('VIDEOID0002');
  });

  it('needs nothing but the address', () => {
    expect(read(loadFixture('watch-tampered'), WATCH_URL).videoId).toBe(
      'VIDEOID0001',
    );
    expect(
      read(loadFixture('watch-hard-load-early'), `${WATCH_URL}&t=30s`).videoId,
    ).toBe('VIDEOID0001');
    expect(
      read(
        loadFixture('watch-tampered'),
        'https://www.youtube.com/live/VIDEOID0007?t=5',
      ).videoId,
    ).toBe('VIDEOID0007');
  });

  it('falls back to the canonical link for an address without an id', () => {
    const doc = loadFixture('watch-playing');
    must(doc, 'ytd-watch-flexy').setAttribute('video-id', 'VIDEOID0009');
    expect(
      read(doc, 'https://www.youtube.com/@sample-channel/live').videoId,
    ).toBe('VIDEOID0001');
  });

  it("never uses the watch element's own id, which goes stale", () => {
    const doc = loadFixture('watch-playing');
    remove(doc, 'link[rel="canonical"]');
    expect(must(doc, 'ytd-watch-flexy').getAttribute('video-id')).toBe(
      'VIDEOID0001',
    );
    expect(read(doc, null)).toMatchObject({ page: 'watch', videoId: null });
  });

  it('rejects anything that is not shaped like an id', () => {
    const doc = loadFixture('watch-tampered');
    const url = 'https://www.youtube.com/watch?v=Sample%20title';
    expect(read(doc, url).videoId).toBeNull();
    expect(toVideoId('VIDEOID0001')).toBe('VIDEOID0001');
    expect(toVideoId('short')).toBeNull();
    expect(toVideoId('VIDEOID0001x')).toBeNull();
    expect(toVideoId(null)).toBeNull();
  });
});

describe('start time from the site itself', () => {
  it.each([
    [WATCH_URL, null],
    [`${WATCH_URL}&t=125s`, 125],
    [`${WATCH_URL}&t=125`, 125],
    [`${WATCH_URL}&t=2m5s`, 125],
    [`${WATCH_URL}&start=40`, 40],
    [`${WATCH_URL}#t=1m`, 60],
    [`${WATCH_URL}&t=soon`, null],
    ['https://www.youtube.com/live/VIDEOID0001?t=90', 90],
  ])('%s gives %j', (url, seconds) => {
    expect(read(loadFixture('watch-playing'), url).start).toBe(seconds);
  });

  it('only applies on the watch page', () => {
    const url = 'https://www.youtube.com/results?search_query=x&t=125s';
    expect(read(loadFixture('empty'), url).start).toBeNull();
  });
});

describe('address parsing', () => {
  it.each([
    ['https://www.youtube.com/watch?v=a&t=1#x=2', '/watch', 'a', '2'],
    ['//www.youtube.com/watch?v=a#x=2', '/watch', 'a', '2'],
    ['/watch?v=a', '/watch', 'a', null],
    ['https://www.youtube.com', '/', null, null],
    ['?v=a', '/', 'a', null],
  ])('splits %s', (href, path, v, x) => {
    const address = parseAddress(href);
    expect(address?.path).toBe(path);
    expect(address?.params.get('v') ?? null).toBe(v);
    expect(address?.hashParams.get('x') ?? null).toBe(x);
  });

  it.each(['', '   ', null, undefined, 7])('gives null for %j', (href) => {
    expect(parseAddress(href)).toBeNull();
  });
});
