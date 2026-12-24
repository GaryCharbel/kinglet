import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  ALLOWED_URLS,
  scanBuild,
  scanText,
} from '../../scripts/check-network.mjs';
import { SITE_MATCHES } from '@/src/sites/hosts';

const MANIFEST = JSON.stringify({
  background: { service_worker: 'background.js' },
  content_scripts: [{ js: ['content-scripts/content.js'] }],
});
const WHOLE_BUILD = {
  'manifest.json': MANIFEST,
  'background.js': 'console.log(1)',
  'content-scripts/content.js': 'console.log(2)',
};
const OTHER_ID = 'abcdefghijklmnopabcdefghijklmnop';

describe('network check: text', () => {
  it('allows the three sites and nothing unexplained', () => {
    for (const site of SITE_MATCHES) {
      expect(ALLOWED_URLS).toContain(site);
    }
  });

  it('passes code with no request and only allowed addresses', () => {
    const text = `const sites=["${SITE_MATCHES.join('","')}"];refetch();prefetchHint=1;`;
    expect(scanText('content.js', text)).toEqual([]);
  });

  it('passes messages inside the extension', () => {
    const text =
      'browser.runtime.connect({name:"kinglet:page"});runtime.sendMessage({type:"x"});';
    expect(scanText('content.js', text)).toEqual([]);
  });

  it.each([
    ['fetch', 'fetch("/x")'],
    ['fetch', 'window.fetch (url)'],
    ['fetch', 'const f=globalThis.fetch;f(u)'],
    ['fetch', 'self["fetch"](u)'],
    ['XMLHttpRequest', 'new XMLHttpRequest()'],
    ['WebSocket', 'new WebSocket(u)'],
    ['WebTransport', 'new WebTransport(u)'],
    ['RTCPeerConnection', 'new RTCPeerConnection()'],
    ['sendBeacon', 'navigator.sendBeacon(u)'],
    ['EventSource', 'new EventSource(u)'],
    ['importScripts', 'importScripts(u)'],
    ['new Image()', 'const i=new Image();i.src=u'],
    ['new Image()', 'new  Image (1,1).src=u'],
    [
      'a message to another extension',
      `chrome.runtime.sendMessage("${OTHER_ID}",{a:1})`,
    ],
    [
      'a message to another extension',
      `browser.runtime.connect('${OTHER_ID}')`,
    ],
  ])('fails on %s: %s', (name, code) => {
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

  it.each([
    ['popup.html', '<script src="//example.com/a.js"></script>'],
    ['popup.html', "<link rel=stylesheet href='//example.com/a.css'>"],
    ['popup.html', '<img src=//example.com/a.png>'],
    ['style.css', 'body{background:url(//example.com/a.png)}'],
    ['style.css', 'body{background:url( "//example.com/a.png" )}'],
    ['style.css', '@import "//example.com/a.css";'],
    ['icon.svg', '<image href="//example.com/a.png"/>'],
  ])('fails on an address with no scheme in %s: %s', (file, text) => {
    expect(scanText(file, text).join('\n')).toContain('no scheme');
  });

  it('does not mistake comments or division in scripts for an address', () => {
    expect(scanText('a.js', 'const a=b//c\n/2; // note\n')).toEqual([]);
  });
});

describe('network check: build folder', () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  const build = (files: Record<string, string>): string => {
    dir = mkdtempSync(join(tmpdir(), 'kinglet-build-'));
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    return dir;
  };

  it('passes a whole, clean build and counts what it read', () => {
    const clean = build({ ...WHOLE_BUILD, 'fonts/Font.ttf': 'binary' });
    expect(scanBuild(clean)).toEqual({ findings: [], scanned: 3 });
  });

  it('fails an empty folder', () => {
    expect(scanBuild(build({})).findings.join('\n')).toContain(
      'manifest.json: is missing',
    );
  });

  it('fails a folder with only a manifest', () => {
    const findings = scanBuild(build({ 'manifest.json': MANIFEST })).findings;
    expect(findings.join('\n')).toContain(
      'background.js: named in the manifest',
    );
    expect(findings.join('\n')).toContain(
      'content-scripts/content.js: named in the manifest',
    );
  });

  it('fails a manifest that names no scripts', () => {
    const findings = scanBuild(build({ 'manifest.json': '{}' })).findings;
    expect(findings.join('\n')).toContain('names no background script');
    expect(findings.join('\n')).toContain('names no content script');
  });

  it('fails a build that contains a request or an unknown file type', () => {
    const dirty = build({
      ...WHOLE_BUILD,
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
