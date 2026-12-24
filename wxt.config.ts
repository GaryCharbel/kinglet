import { defineConfig } from 'wxt';

import { SITE_MATCHES } from './src/sites/hosts';

/**
 * End-to-end tests cannot use the real sites, so the `e2e` build mode swaps
 * the host list for local stand-ins (`twitch.localhost` and so on, served by
 * the test server). This list exists only in this build-time file: it is
 * never imported by extension code, the `e2e` build goes to its own output
 * folder, and `scripts/check-manifest.mjs` fails if a production manifest
 * contains anything but the real sites.
 */
const E2E_MODE = 'e2e';
const E2E_MATCHES = ['http://*.localhost/*'];

/**
 * Extension pages (the popup, later the settings page) may load only files
 * packaged with the extension, and cannot make a network request at all.
 * `scripts/check-manifest.mjs` requires exactly this text.
 */
const EXTENSION_PAGES_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'";

export default defineConfig({
  // Explicit imports only: every dependency of a file is visible in the file.
  imports: false,

  manifest: ({ mode }) => ({
    name: 'Kinglet',
    description:
      'A crowned pixel mascot that lives in your browser and does small jobs on Twitch, YouTube and GitHub.',
    // The lowest version tested, not the lowest that might work.
    minimum_chrome_version: '157',
    permissions: ['storage', 'notifications'],
    host_permissions: mode === E2E_MODE ? E2E_MATCHES : [...SITE_MATCHES],
    optional_host_permissions: ['<all_urls>'],
    // The development server needs the framework's looser default to reload
    // code as it changes. Every build that is tested or shipped is strict.
    ...(mode === 'development'
      ? {}
      : { content_security_policy: { extension_pages: EXTENSION_PAGES_CSP } }),
  }),

  vite: () => ({
    build: {
      // Vite's preload helper would add a network request and a page-wide
      // observer to the popup. Extension pages load from disk: not needed.
      modulePreload: false,
    },
  }),

  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.mode !== E2E_MODE) return;
      for (const script of manifest.content_scripts ?? []) {
        script.matches = [...E2E_MATCHES];
      }
    },
  },
});
