import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ALLOWED, checkManifest } from '../../scripts/check-manifest.mjs';
import {
  ALLOWED_URLS,
  scanBuild,
  scanText,
} from '../../scripts/check-network.mjs';
import { SITE_MATCHES } from '@/src/sites/hosts';

const goodManifest = () => ({
  manifest_version: 3,
  name: 'Kinglet',
  description: 'A pet.',
  version: '0.0.1',
  minimum_chrome_version: '157',
  permissions: ['storage', 'notifications'],
  host_permissions: [...SITE_MATCHES],
  optional_host_permissions: ['<all_urls>'],
  background: { service_worker: 'background.js' },
  action: { default_title: 'Kinglet', default_popup: 'popup.html' },
  content_scripts: [
    {
      matches: [...SITE_MATCHES] as string[],
      run_at: 'document_idle',
      js: ['content-scripts/content.js'],
      world: 'ISOLATED',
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

  it.each([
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
      'resources open to every site',
      {
        web_accessible_resources: [
          { resources: ['sprite.png'], matches: ['<all_urls>'] },
        ],
      },
      '<all_urls>',
    ],
    [
      'resources with no site limit',
      { web_accessible_resources: [{ resources: ['sprite.png'] }] },
      'limited to the allowed sites',
    ],
    ['an older manifest version', { manifest_version: 2 }, 'manifest_version'],
  ])('fails on %s', (_name, change, expected) => {
    const problems = checkManifest({ ...goodManifest(), ...change });
    expect(problems.join('\n')).toContain(expected);
  });

  it('fails on a content script outside the allowed sites or world', () => {
    const manifest = goodManifest();
    manifest.content_scripts = [
      {
        matches: ['https://example.com/*'],
        run_at: 'document_idle',
        js: ['content-scripts/content.js'],
        world: 'MAIN',
      },
    ];
    const problems = checkManifest(manifest).join('\n');
    expect(problems).toContain('example.com');
    expect(problems).toContain('ISOLATED');
  });

  it('accepts resources limited to the allowed sites', () => {
    const manifest = {
      ...goodManifest(),
      web_accessible_resources: [
        { resources: ['sprite.png'], matches: [SITE_MATCHES[0]] },
      ],
    };
    expect(checkManifest(manifest)).toEqual([]);
  });
});

describe('network check', () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  const build = (files: Record<string, string>): string => {
    dir = mkdtempSync(join(tmpdir(), 'kinglet-build-'));
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(dir, name, '..'), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    return dir;
  };

  it('allows the three sites and nothing unexplained', () => {
    for (const site of SITE_MATCHES) {
      expect(ALLOWED_URLS).toContain(site);
    }
  });

  it('passes code with no request and only allowed addresses', () => {
    const text = `const sites=["${SITE_MATCHES.join('","')}"];refetch();prefetchHint=1;`;
    expect(scanText('content.js', text)).toEqual([]);
  });

  it.each([
    ['fetch', 'fetch("/x")'],
    ['fetch', 'window.fetch (url)'],
    ['XMLHttpRequest', 'new XMLHttpRequest()'],
    ['WebSocket', 'new WebSocket(u)'],
    ['sendBeacon', 'navigator.sendBeacon(u)'],
    ['EventSource', 'new EventSource(u)'],
  ])('fails on %s', (name, code) => {
    expect(scanText('a.js', code).join('\n')).toContain(`uses ${name}`);
  });

  it.each([
    'https://example.com/collect',
    'http://example.com',
    'wss://example.com/socket',
    'https://github.com/someone/else',
  ])('fails on the address %s', (url) => {
    expect(scanText('a.js', `const u="${url}";`).join('\n')).toContain(url);
  });

  it('scans a whole build folder and counts what it read', () => {
    const clean = build({
      'manifest.json': '{"name":"Kinglet"}',
      'content-scripts/content.js': 'console.log(1)',
      'fonts/Font.ttf': 'binary',
    });
    expect(scanBuild(clean)).toEqual({ findings: [], scanned: 2 });
  });

  it('fails a build folder that contains a request or an unknown file type', () => {
    const dirty = build({
      'popup.html': '<script src="https://example.com/a.js"></script>',
      'chunks/a.js': 'fetch(u)',
      'data.bin': 'x',
    });
    const { findings } = scanBuild(dirty);
    expect(findings.join('\n')).toContain('https://example.com/a.js');
    expect(findings.join('\n')).toContain('chunks/a.js: uses fetch');
    expect(findings.join('\n')).toContain('unknown file type ".bin"');
  });
});
