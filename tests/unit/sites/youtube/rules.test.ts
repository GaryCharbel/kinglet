import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import * as selectors from '@/src/sites/youtube/selectors';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const ADAPTER = join('src', 'sites', 'youtube') + sep;

function sourceFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : [path];
  });
}

// Shipped code only: the tests and fixtures for a site have to name its
// elements, and they live under tests/.
const shipped = [join(ROOT, 'src'), join(ROOT, 'entrypoints')]
  .flatMap(sourceFiles)
  .map((path) => relative(ROOT, path));
const inAdapter = shipped.filter((path) => path.startsWith(ADAPTER));
const outsideAdapter = shipped.filter((path) => !path.startsWith(ADAPTER));
const textOf = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/**
 * Words that appear in the selectors but belong to HTML or to plain
 * English, so other code may use them freely.
 */
const GENERIC = new Set([
  ...['a', 'span', 'input', 'link', 'script', 'video'],
  ...['not', 'hidden', 'rel', 'canonical', 'type', 'name', 'href', 'v'],
  ...['application', 'ld', 'json', 'aria-label'],
  ...['selected', 'theater', 'fullscreen', 'playlist', 'items', 'index'],
  'masthead',
]);

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value)
    .filter(([key]) => key !== 'note')
    .flatMap(([, entry]) => strings(entry));
}

/** Every tag, class, id and attribute name the adapter's selectors use. */
function siteTokens(): string[] {
  const everything = selectors as Readonly<Record<string, unknown>>;
  const markup = [
    ...strings(everything['SELECTORS']),
    ...strings(everything['ATTRIBUTES']),
    ...strings(everything['PLAYER_CLASSES']),
    selectors.PAGE.watchPageTag,
    selectors.PAGE.browsePageTag,
    ...strings(
      (selectors.PAGE as Readonly<Record<string, unknown>>)[
        'contentIdClassPrefix'
      ],
    ),
  ];
  const words = markup.flatMap(
    (text) => text.match(/[A-Za-z_][\w-]*[\w]|[A-Za-z_]/g) ?? [],
  );
  return [...new Set(words)].filter((word) => !GENERIC.has(word)).sort();
}

const tokens = siteTokens();
const SITE_TOKEN = new RegExp(
  `(?<![\\w-])(?:${tokens.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`,
);

describe('one place per site', () => {
  it('builds its pattern from the selectors themselves', () => {
    expect(tokens).toEqual(
      expect.arrayContaining(['ytd-app', 'ytd-watch-flexy', 'page-subtype']),
    );
    expect(tokens.length).toBeGreaterThan(5);
    expect(tokens.filter((token) => GENERIC.has(token))).toEqual([]);
  });

  it('finds the code it is meant to scan', () => {
    expect(inAdapter.length).toBeGreaterThan(3);
    expect(outsideAdapter.some((path) => path.startsWith('entrypoints'))).toBe(
      true,
    );
    expect(SITE_TOKEN.test(textOf(join(ADAPTER, 'selectors.ts')))).toBe(true);
    expect(SITE_TOKEN.test('querySelector("ytd-app")')).toBe(true);
    expect(SITE_TOKEN.test('a playlist of selected items')).toBe(false);
  });

  it('keeps every YouTube name inside the YouTube adapter', () => {
    expect(
      outsideAdapter.filter((path) => SITE_TOKEN.test(textOf(path))),
    ).toEqual([]);
  });

  it('keeps them in selectors.ts within the adapter', () => {
    expect(
      inAdapter
        .filter((path) => !path.endsWith('selectors.ts'))
        .filter((path) => SITE_TOKEN.test(textOf(path))),
    ).toEqual([]);
  });
});

describe('reading only', () => {
  const FORBIDDEN: readonly (readonly [string, RegExp])[] = [
    [
      'a player or media method',
      /\b(playVideo|pauseVideo|stopVideo|seekTo|seekBy|getPlayerState|loadVideoById|cueVideoById|setVolume|setPlaybackRate|mute|unMute|requestFullscreen|exitFullscreen|requestPictureInPicture)\b/,
    ],
    [
      'a media call',
      /(\.|\[\s*['"`])(play|pause|load|fastSeek)(['"`]\s*\])?\s*\(/,
    ],
    [
      'a DOM write through brackets',
      /\[\s*['"`](setAttribute|removeAttribute|append|appendChild|remove|click|dispatchEvent|addEventListener)['"`]\s*\]/,
    ],
    ['the clock', /\bDate\.now\b|\bnew Date\(\s*\)|\bperformance\.now\b/],
    [
      'a media or element assignment',
      /(\.|\[\s*['"`])(src|srcObject|currentTime|volume|playbackRate|defaultPlaybackRate|muted|loop|autoplay|textContent|innerText|innerHTML|outerHTML|className|hidden|title|value|scrollTop|scrollLeft)(['"`]\s*\])?\s*(=(?!=)|\+=|-=|\+\+|--)/,
    ],
    [
      'a DOM write',
      /\.(setAttribute|removeAttribute|toggleAttribute|append|prepend|appendChild|insertBefore|insertAdjacentHTML|insertAdjacentElement|replaceWith|replaceChildren|remove|removeChild|click|focus|blur|submit|scrollTo|scrollIntoView|attachShadow)\(/,
    ],
    [
      'a class or style write',
      /\.(classList\.(add|remove|toggle|replace)|style\.)/,
    ],
    [
      'an event or a listener',
      /\b(dispatchEvent|addEventListener|removeEventListener|postMessage)\b/,
    ],
    [
      'an observer',
      /\b(MutationObserver|IntersectionObserver|ResizeObserver|PerformanceObserver)\b/,
    ],
    [
      'a timer',
      /\b(setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|queueMicrotask)\b/,
    ],
    [
      'a network request',
      /\bfetch\(|\b(XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/,
    ],
    ['page storage', /\b(localStorage|sessionStorage|indexedDB|cookie)\b/],
  ];

  it.each(FORBIDDEN)('the adapter contains no %s', (_, pattern) => {
    expect(inAdapter.filter((path) => pattern.test(textOf(path)))).toEqual([]);
  });

  it.each([
    'player.playVideo()',
    'video.pause()',
    'video.load()',
    'video.currentTime = 5',
    "video['currentTime'] = 5",
    'video.volume=0',
    'video.playbackRate += 1',
    'video[ "muted" ] = true',
    'video.src = other',
    'element.requestFullscreen()',
    'new MutationObserver(run)',
    'new ResizeObserver(run)',
    'new IntersectionObserver(run)',
    "fetch('/x')",
    'new XMLHttpRequest()',
    'player.seekTo(5)',
    'player.getPlayerState()',
    'element.classList.add("x")',
    'setTimeout(run, 5)',
    "video['play']()",
    'video["pause"]()',
    'video[`load`]()',
    'video["currentTime"] = x',
    "element['setAttribute']('hidden', '')",
    'Date.now()',
    'new Date()',
  ])('the patterns catch %s', (code) => {
    expect(FORBIDDEN.some(([, pattern]) => pattern.test(code))).toBe(true);
  });

  it.each([
    'video.currentTime === 5',
    'const { paused, ended } = media;',
    'media.playbackRate > 0',
    'element.getAttribute("href")',
    'element.classList.contains("x")',
    'doc.fullscreenElement',
    "Date.parse('2026-01-01')",
    "params['play']",
  ])('the patterns allow %s', (code) => {
    expect(FORBIDDEN.some(([, pattern]) => pattern.test(code))).toBe(false);
  });
});
