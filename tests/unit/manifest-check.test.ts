import { describe, expect, it } from 'vitest';

import {
  ALLOWED,
  EXTENSION_PAGES_CSP,
  MINIMUM_CHROME_VERSION,
  checkManifest,
} from '../../scripts/check-manifest.mjs';
import { SITE_MATCHES } from '@/src/sites/hosts';

const goodManifest = (): Record<string, unknown> => ({
  manifest_version: 3,
  name: 'Kinglet',
  description: 'A pet.',
  version: '0.0.1',
  minimum_chrome_version: MINIMUM_CHROME_VERSION,
  icons: { 16: 'icon/16.png' },
  permissions: ['storage', 'notifications'],
  host_permissions: [...SITE_MATCHES],
  optional_host_permissions: ['<all_urls>'],
  content_security_policy: { extension_pages: EXTENSION_PAGES_CSP },
  background: { service_worker: 'background.js' },
  action: { default_title: 'Kinglet', default_popup: 'popup.html' },
  content_scripts: [
    {
      matches: [...SITE_MATCHES],
      run_at: 'document_idle',
      js: ['content-scripts/content.js'],
      world: 'ISOLATED',
    },
  ],
});

const script = (change: Record<string, unknown>): Record<string, unknown> => ({
  ...goodManifest(),
  content_scripts: [
    {
      matches: [...SITE_MATCHES],
      run_at: 'document_idle',
      js: ['content-scripts/content.js'],
      world: 'ISOLATED',
      ...change,
    },
  ],
});

describe('manifest check', () => {
  it('uses the same site list as the extension', () => {
    expect([...ALLOWED.hosts].sort()).toEqual([...SITE_MATCHES].sort());
  });

  it('passes the intended manifest', () => {
    expect(checkManifest(goodManifest())).toEqual([]);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['an extra permission', { permissions: ['storage', 'tabs'] }, 'tabs'],
    [
      'an extra host',
      { host_permissions: ['https://example.com/*'] },
      'example.com',
    ],
    [
      'all sites as a required host',
      { host_permissions: ['<all_urls>'] },
      '<all_urls>',
    ],
    [
      'a local test host',
      { host_permissions: ['http://*.localhost/*'] },
      'localhost',
    ],
    [
      'an extra optional host',
      { optional_host_permissions: ['https://example.com/*'] },
      'example.com',
    ],
    ['keyboard shortcuts', { commands: { summon: {} } }, 'commands'],
    [
      'a new tab override',
      { chrome_url_overrides: { newtab: 'tab.html' } },
      'chrome_url_overrides',
    ],
    [
      'optional permissions',
      { optional_permissions: ['tabs'] },
      'optional_permissions',
    ],
    [
      'resources exposed to web pages',
      {
        web_accessible_resources: [
          { resources: ['sprite.png'], matches: [SITE_MATCHES[0]] },
        ],
      },
      'web_accessible_resources',
    ],
    ['an older manifest version', { manifest_version: 2 }, 'manifest_version'],
    [
      'a lower minimum Chrome version',
      { minimum_chrome_version: '120' },
      'minimum_chrome_version',
    ],
    [
      'a missing minimum Chrome version',
      { minimum_chrome_version: undefined },
      'minimum_chrome_version',
    ],
  ])('fails on %s', (_name, change, expected) => {
    const problems = checkManifest({ ...goodManifest(), ...change });
    expect(problems.join('\n')).toContain(expected);
  });

  it.each<[string, unknown]>([
    ['is missing', undefined],
    ['is a plain string', EXTENSION_PAGES_CSP],
    ['allows remote scripts', { extension_pages: "script-src 'self' https:" }],
    [
      'allows connections',
      { extension_pages: `${EXTENSION_PAGES_CSP}; connect-src *` },
    ],
    [
      'adds a sandbox policy',
      {
        extension_pages: EXTENSION_PAGES_CSP,
        sandbox: 'sandbox allow-scripts',
      },
    ],
  ])('fails when the page policy %s', (_name, policy) => {
    const problems = checkManifest({
      ...goodManifest(),
      content_security_policy: policy,
    });
    expect(problems.join('\n')).toContain('content_security_policy');
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['permissions as a string', { permissions: 'storage' }, 'permissions'],
    [
      'permissions as an object',
      { permissions: { tabs: true } },
      'permissions',
    ],
    ['a number among the permissions', { permissions: [1] }, 'permissions'],
    [
      'hosts as a string',
      { host_permissions: '<all_urls>' },
      'host_permissions',
    ],
    [
      'optional hosts as an object',
      { optional_host_permissions: { all: '<all_urls>' } },
      'optional_host_permissions',
    ],
    [
      'content scripts as an object',
      { content_scripts: {} },
      'content_scripts',
    ],
    [
      'a content script that is not an object',
      { content_scripts: ['content.js'] },
      'content_scripts[0]',
    ],
    [
      'the background as a string',
      { background: 'background.js' },
      'background',
    ],
    [
      'a background without a service worker',
      { background: { type: 'module' } },
      'background.service_worker',
    ],
    ['the action as a list', { action: [] }, 'action'],
  ])('fails closed on %s', (_name, change, expected) => {
    const problems = checkManifest({ ...goodManifest(), ...change });
    expect(problems.join('\n')).toContain(`${expected}: must be`);
  });

  it('fails closed on a manifest that is not an object', () => {
    expect(checkManifest([])).toEqual(['manifest: must be an object']);
    expect(checkManifest(null)).toEqual(['manifest: must be an object']);
  });

  it.each<[string, Record<string, unknown>, string]>([
    [
      'outside the allowed sites',
      { matches: ['https://example.com/*'] },
      'example.com',
    ],
    ['in the page world', { world: 'MAIN' }, 'ISOLATED'],
    ['with matches as a string', { matches: '<all_urls>' }, 'matches: must be'],
    ['with no matches', { matches: undefined }, 'matches: is missing'],
    ['with an empty match list', { matches: [] }, 'matches: must not be empty'],
    ['with scripts as a string', { js: 'content.js' }, 'js: must be'],
    ['that injects a stylesheet', { css: ['page.css'] }, 'key "css"'],
    ['in every frame', { all_frames: true }, 'key "all_frames"'],
  ])('fails on a content script %s', (_name, change, expected) => {
    expect(checkManifest(script(change)).join('\n')).toContain(expected);
  });
});
