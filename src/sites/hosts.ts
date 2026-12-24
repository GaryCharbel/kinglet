/**
 * The only sites the extension runs on. This list feeds both the manifest's
 * host permissions and the content script's match patterns, and
 * `scripts/check-manifest.mjs` fails the build if the manifest contains
 * anything else.
 */
export const SITE_MATCHES = [
  'https://www.twitch.tv/*',
  'https://www.youtube.com/*',
  'https://github.com/*',
] as const;
