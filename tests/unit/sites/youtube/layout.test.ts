import { describe, expect, it } from 'vitest';

import { layoutMode, livePlayer } from '@/src/sites/youtube/layout';
import { pageKind, resolveAddress, videoIdOf } from '@/src/sites/youtube/page';

import { HOME_URL, loadFixture, must, WATCH_URL } from './helpers';

function layoutOf(doc: Document, href: string | null) {
  return layoutMode(doc, pageKind(doc, resolveAddress(doc, href)));
}

function playerOf(doc: Document, href: string | null): Element | null {
  const page = pageKind(doc, resolveAddress(doc, href));
  return livePlayer(doc, page, layoutMode(doc, page));
}

describe('layout mode', () => {
  it.each([
    ['watch-playing', WATCH_URL, 'default'],
    ['watch-theater', WATCH_URL, 'theater'],
    ['miniplayer', HOME_URL, 'miniplayer'],
    ['watch-tampered', WATCH_URL, 'default'],
    ['watch-hard-load-early', WATCH_URL, 'unknown'],
    ['empty', HOME_URL, 'unknown'],
  ] as const)('%s is "%s"', (fixture, url, layout) => {
    expect(layoutOf(loadFixture(fixture), url)).toBe(layout);
  });

  it('recognises theater from each fallback alone', () => {
    const doc = loadFixture('watch-theater');
    const root = must(doc, 'ytd-watch-flexy');
    root.removeAttribute('theater');
    expect(layoutOf(doc, WATCH_URL)).toBe('theater');

    root.removeAttribute('full-bleed-player');
    expect(layoutOf(doc, WATCH_URL)).toBe('theater');
  });

  it('recognises the miniplayer from each fallback alone', () => {
    const doc = loadFixture('miniplayer');
    must(doc, 'ytd-app').removeAttribute('miniplayer-is-active');
    expect(layoutOf(doc, HOME_URL)).toBe('miniplayer');

    must(doc, '#movie_player').classList.remove('ytp-player-minimized');
    expect(layoutOf(doc, HOME_URL)).toBe('miniplayer');
  });

  it('does not mistake the always-present miniplayer element for a miniplayer', () => {
    expect(layoutOf(loadFixture('watch-playing'), WATCH_URL)).toBe('default');
  });

  it('reads fullscreen from the document', () => {
    const doc = loadFixture('watch-theater');
    Object.defineProperty(doc, 'fullscreenElement', {
      value: must(doc, '#movie_player'),
      configurable: true,
    });
    expect(layoutOf(doc, WATCH_URL)).toBe('fullscreen');
  });

  it.each([
    ['the watch page attribute', 'ytd-watch-flexy', 'attribute'],
    ['the player class', '#movie_player', 'class'],
  ])('reads fullscreen from %s as a fallback', (_, selector, kind) => {
    const doc = loadFixture('watch-playing');
    const element = must(doc, selector);
    if (kind === 'attribute') element.setAttribute('fullscreen', '');
    else element.classList.add('ytp-fullscreen');
    expect(layoutOf(doc, WATCH_URL)).toBe('fullscreen');
  });
});

describe('the player in use', () => {
  it('is the player box on a watch page and in the miniplayer', () => {
    expect(playerOf(loadFixture('watch-playing'), WATCH_URL)?.id).toBe(
      'movie_player',
    );
    expect(playerOf(loadFixture('miniplayer'), HOME_URL)?.id).toBe(
      'movie_player',
    );
    expect(playerOf(loadFixture('watch-hard-load-early'), WATCH_URL)?.id).toBe(
      'movie_player',
    );
  });

  it('is found through the fallback selector when renamed and wrapped', () => {
    expect(
      playerOf(loadFixture('watch-tampered'), WATCH_URL)?.className,
    ).toContain('html5-video-player');
  });

  it('is not the preview player another page shows on hover', () => {
    // A results page with a preview playing, while the address already
    // says watch: only the player's own id or the watch page vouch for it.
    const doc = loadFixture('empty');
    const preview = doc.createElement('div');
    preview.className = 'html5-video-player playing-mode';
    preview.append(doc.createElement('video'));
    doc.body.append(preview);
    expect(playerOf(doc, WATCH_URL)).toBeNull();

    preview.id = 'movie_player';
    expect(playerOf(doc, WATCH_URL)).toBe(preview);
  });

  it('is nothing on a page that is neither watch nor miniplayer', () => {
    expect(playerOf(loadFixture('watch-hard-load-early'), HOME_URL)).toBeNull();
    expect(playerOf(loadFixture('empty'), HOME_URL)).toBeNull();
  });

  it('is nothing when the player sits in a page that was left behind', () => {
    const doc = loadFixture('watch-playing');
    must(doc, 'ytd-watch-flexy').setAttribute('hidden', '');
    expect(playerOf(doc, WATCH_URL)).toBeNull();
  });
});

describe('video id away from the watch page', () => {
  it('is not read in the miniplayer, where the old id may be stale', () => {
    const doc = loadFixture('miniplayer');
    const address = resolveAddress(doc, HOME_URL);
    expect(videoIdOf(doc, address, pageKind(doc, address))).toBeNull();
  });
});
