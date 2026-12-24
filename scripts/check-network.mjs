/**
 * Fails when the production build could talk to the network. The extension
 * makes no requests of its own, so the build must contain no request API
 * and no web address beyond the short list below.
 *
 * This is a text scan, so it is deliberately strict: a request API named
 * anywhere in the build fails, even inside a string or dead code.
 *
 * Usage: node scripts/check-network.mjs [build folder]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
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

export const FORBIDDEN_APIS = [
  { name: 'fetch', pattern: /\bfetch\s*\(/g },
  { name: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/g },
  { name: 'WebSocket', pattern: /\bWebSocket\b/g },
  { name: 'sendBeacon', pattern: /\bsendBeacon\b/g },
  { name: 'EventSource', pattern: /\bEventSource\b/g },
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
  return findings;
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/** Scans a build folder. Returns the findings and how many files were read. */
export function scanBuild(dir) {
  const findings = [];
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
  if (result.scanned === 0) {
    console.error(`Network check: no files to scan in ${dir}.`);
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
