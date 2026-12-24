/**
 * Fails when the production build could talk to the network. The extension
 * makes no requests of its own, so the build must contain no request API
 * and no web address beyond the short list below.
 *
 * This is a text scan, so it is deliberately strict: a request API named
 * anywhere in the build fails, even inside a string or dead code. It cannot
 * prove the absence of every possible request (an address assembled at run
 * time would pass), which is why the end-to-end tests also watch the
 * browser's real requests and extension pages ship a policy with no
 * `connect-src`.
 *
 * Usage: node scripts/check-network.mjs [build folder]
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Files whose text can hold code or addresses: all of these are scanned. */
export const SCANNED_EXTENSIONS = [
  '.js',
  '.mjs',
  '.html',
  '.css',
  '.json',
  '.svg',
];

/**
 * Files that cannot make a request: fonts, images, sounds and licence texts.
 * Any other extension fails the check until someone decides where it goes.
 */
export const INERT_EXTENSIONS = [
  '.ttf',
  '.woff2',
  '.png',
  '.gif',
  '.ogg',
  '.wav',
  '.txt',
];

/** Named anywhere in a scanned file, each of these fails the check. */
export const FORBIDDEN_APIS = [
  { name: 'fetch', pattern: /\bfetch\b/g },
  { name: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/g },
  { name: 'WebSocket', pattern: /\bWebSocket\b/g },
  { name: 'WebTransport', pattern: /\bWebTransport\b/g },
  { name: 'RTCPeerConnection', pattern: /\bRTCPeerConnection\b/g },
  { name: 'sendBeacon', pattern: /\bsendBeacon\b/g },
  { name: 'EventSource', pattern: /\bEventSource\b/g },
  { name: 'importScripts', pattern: /\bimportScripts\b/g },
  // An image object loads whatever address its `src` is given, and nothing
  // in the extension needs one: pictures come from packaged files in CSS or
  // in <img> elements.
  { name: 'new Image()', pattern: /\bnew\s+Image\s*\(/g },
  // Messaging another extension: `connect` or `sendMessage` whose first
  // argument is an extension id (32 letters a to p).
  {
    name: 'a message to another extension',
    pattern: /\b(?:connect|sendMessage)\s*\(\s*["'`][a-p]{32}["'`]/g,
  },
];

/**
 * Web addresses allowed to appear in the build, each with the reason.
 * None of them is ever requested.
 */
export const ALLOWED_URLS = [
  // The sites the extension runs on: match patterns in the manifest and in
  // the content script's own copy of them.
  'https://www.twitch.tv/*',
  'https://www.youtube.com/*',
  'https://github.com/*',
  // Text of error messages inside the build framework's runtime, shown in
  // the console when the extension API is missing. Never requested.
  'https://github.com/wxt-dev/wxt/issues/371',
  'https://wxt.dev/guide/go-further/testing.html',
];

const URL_PATTERN = /\b(?:https?|wss?|ftp):\/\/[^\s"'`<>()\\]+/g;

/**
 * An address with no scheme ("//host/file") takes the page's scheme. In
 * markup and stylesheets it loads a remote file just like a full address.
 */
const SCHEMELESS_PATTERNS = [
  /\b(?:src|href|srcset|action|poster|data)\s*=\s*["']?\s*\/\/[^\s"'<>]+/gi,
  /\burl\(\s*["']?\s*\/\/[^\s"')]+/gi,
  /@import\s+["']\s*\/\/[^\s"']+/gi,
];
const MARKUP_EXTENSIONS = ['.html', '.css', '.svg'];

/** Returns the findings for one file's text. */
export function scanText(file, text) {
  const findings = [];
  for (const { name, pattern } of FORBIDDEN_APIS) {
    const count = [...text.matchAll(pattern)].length;
    if (count > 0) {
      findings.push(`${file}: uses ${name} (${count}×)`);
    }
  }
  for (const [url] of text.matchAll(URL_PATTERN)) {
    if (!ALLOWED_URLS.includes(url)) {
      findings.push(`${file}: contains the address ${url}`);
    }
  }
  if (MARKUP_EXTENSIONS.includes(extname(file).toLowerCase())) {
    for (const pattern of SCHEMELESS_PATTERNS) {
      for (const [match] of text.matchAll(pattern)) {
        findings.push(
          `${file}: loads from an address with no scheme: ${match}`,
        );
      }
    }
  }
  return findings;
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/**
 * The folder must be a whole extension: a manifest, and the background and
 * content scripts it names. An empty or half-built folder has nothing to
 * find, and must not pass for that reason.
 */
function checkComplete(dir) {
  const findings = [];
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  } catch {
    return ['manifest.json: is missing or unreadable; this is not a build'];
  }
  const needed = [];
  const worker = manifest?.background?.service_worker;
  if (typeof worker === 'string') needed.push(worker);
  else findings.push('manifest.json: names no background script');

  const scripts = Array.isArray(manifest?.content_scripts)
    ? manifest.content_scripts.flatMap((entry) =>
        Array.isArray(entry?.js) ? entry.js : [],
      )
    : [];
  if (scripts.length === 0) {
    findings.push('manifest.json: names no content script');
  }
  needed.push(...scripts);

  for (const file of needed) {
    if (typeof file !== 'string' || !existsSync(join(dir, file))) {
      findings.push(
        `${String(file)}: named in the manifest but not in the build`,
      );
    }
  }
  return findings;
}

/** Scans a build folder. Returns the findings and how many files were read. */
export function scanBuild(dir) {
  const findings = checkComplete(dir);
  let scanned = 0;
  for (const path of walk(dir)) {
    const file = relative(dir, path).replaceAll('\\', '/');
    const extension = extname(path).toLowerCase();
    if (SCANNED_EXTENSIONS.includes(extension)) {
      scanned += 1;
      findings.push(...scanText(file, readFileSync(path, 'utf8')));
    } else if (!INERT_EXTENSIONS.includes(extension)) {
      findings.push(
        `${file}: unknown file type "${extension}"; add it to the scanned or the inert list`,
      );
    }
  }
  return { findings, scanned };
}

function main() {
  const dir = resolve(process.argv[2] ?? '.output/chrome-mv3');
  let result;
  try {
    result = scanBuild(dir);
  } catch (error) {
    console.error(
      `Network check: could not read ${dir}. Run "npm run build" first.\n${error.message}`,
    );
    process.exit(1);
  }
  if (result.findings.length > 0) {
    console.error(`Network check failed for ${dir}:`);
    for (const finding of result.findings) console.error(`  - ${finding}`);
    console.error(
      "The extension makes no network requests. Remove the code, or get the owner's approval and document the exception in scripts/check-network.mjs.",
    );
    process.exit(1);
  }
  console.log(
    `Network check passed: ${result.scanned} files scanned in ${dir}`,
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
