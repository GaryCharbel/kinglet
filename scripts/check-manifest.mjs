/**
 * Fails when the built manifest asks for anything the product does not
 * allow. Every permission, host and key must be on the lists below, and a
 * value of the wrong shape fails too: nothing passes by being unreadable.
 * Adding to the lists is a deliberate, reviewed change.
 *
 * Usage: node scripts/check-manifest.mjs [path/to/manifest.json]
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED = Object.freeze({
  permissions: ['storage', 'notifications'],
  hosts: [
    'https://www.twitch.tv/*',
    'https://www.youtube.com/*',
    'https://github.com/*',
  ],
  optionalHosts: ['<all_urls>'],
  topLevelKeys: [
    'manifest_version',
    'name',
    'description',
    'version',
    'minimum_chrome_version',
    'icons',
    'permissions',
    'host_permissions',
    'optional_host_permissions',
    'content_security_policy',
    'background',
    'action',
    'content_scripts',
  ],
  backgroundKeys: ['service_worker', 'type'],
  actionKeys: ['default_title', 'default_popup', 'default_icon'],
  contentScriptKeys: ['matches', 'js', 'run_at', 'world'],
});

/** The lowest Chrome version the extension has been tested on. */
export const MINIMUM_CHROME_VERSION = '157';

/**
 * Extension pages may load only what is packaged with the extension. With
 * no `connect-src`, they cannot make a network request at all.
 */
export const EXTENSION_PAGES_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'";

const isObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isStringList = (value) =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

/**
 * Checks a list of strings against an allowlist. A value that is present
 * but is not a list of strings is a problem in itself.
 */
function checkList(value, allowed, label, problems, { required = false } = {}) {
  if (value === undefined) {
    if (required) problems.push(`${label}: is missing`);
    return;
  }
  if (!isStringList(value)) {
    problems.push(`${label}: must be a list of strings`);
    return;
  }
  if (required && value.length === 0) {
    problems.push(`${label}: must not be empty`);
  }
  for (const item of value) {
    if (!allowed.includes(item)) {
      problems.push(`${label}: "${item}" is not on the allowlist`);
    }
  }
}

/** Checks an object's keys against an allowlist. Returns false if unusable. */
function checkKeys(value, allowed, label, problems, { required = false } = {}) {
  if (value === undefined) {
    if (required) problems.push(`${label}: is missing`);
    return false;
  }
  if (!isObject(value)) {
    problems.push(`${label}: must be an object`);
    return false;
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      problems.push(`${label}: key "${key}" is not on the allowlist`);
    }
  }
  return true;
}

/** Returns a list of problems; an empty list means the manifest is allowed. */
export function checkManifest(manifest) {
  const problems = [];
  if (!isObject(manifest)) return ['manifest: must be an object'];

  if (manifest.manifest_version !== 3) {
    problems.push('manifest_version must be 3');
  }
  if (manifest.minimum_chrome_version !== MINIMUM_CHROME_VERSION) {
    problems.push(
      `minimum_chrome_version must be "${MINIMUM_CHROME_VERSION}", the lowest version tested`,
    );
  }
  if ('commands' in manifest) {
    problems.push('commands: keyboard shortcuts are never registered');
  }
  if ('web_accessible_resources' in manifest) {
    problems.push(
      'web_accessible_resources: nothing is exposed to web pages yet',
    );
  }

  checkKeys(manifest, ALLOWED.topLevelKeys, 'manifest', problems);
  checkList(manifest.permissions, ALLOWED.permissions, 'permissions', problems);
  checkList(
    manifest.host_permissions,
    ALLOWED.hosts,
    'host_permissions',
    problems,
  );
  checkList(
    manifest.optional_host_permissions,
    ALLOWED.optionalHosts,
    'optional_host_permissions',
    problems,
  );

  const policy = manifest.content_security_policy;
  if (
    !isObject(policy) ||
    Object.keys(policy).length !== 1 ||
    policy.extension_pages !== EXTENSION_PAGES_CSP
  ) {
    problems.push(
      `content_security_policy: must be exactly { extension_pages: "${EXTENSION_PAGES_CSP}" }`,
    );
  }

  if (
    checkKeys(
      manifest.background,
      ALLOWED.backgroundKeys,
      'background',
      problems,
    )
  ) {
    if (typeof manifest.background.service_worker !== 'string') {
      problems.push('background.service_worker: must be a file name');
    }
  }
  checkKeys(manifest.action, ALLOWED.actionKeys, 'action', problems);

  const scripts = manifest.content_scripts;
  if (scripts !== undefined && !Array.isArray(scripts)) {
    problems.push('content_scripts: must be a list');
  }
  (Array.isArray(scripts) ? scripts : []).forEach((script, index) => {
    const label = `content_scripts[${index}]`;
    if (!checkKeys(script, ALLOWED.contentScriptKeys, label, problems)) {
      if (script === undefined) problems.push(`${label}: must be an object`);
      return;
    }
    checkList(script.matches, ALLOWED.hosts, `${label}.matches`, problems, {
      required: true,
    });
    if (!isStringList(script.js) || script.js.length === 0) {
      problems.push(`${label}.js: must be a list of file names`);
    }
    if (script.world !== undefined && script.world !== 'ISOLATED') {
      problems.push(
        `${label}: world must be ISOLATED, found ${JSON.stringify(script.world)}`,
      );
    }
  });

  return problems;
}

function main() {
  const path = resolve(process.argv[2] ?? '.output/chrome-mv3/manifest.json');
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    console.error(
      `Manifest check: could not read ${path}. Run "npm run build" first.\n${error.message}`,
    );
    process.exit(1);
  }
  const problems = checkManifest(manifest);
  if (problems.length > 0) {
    console.error(`Manifest check failed for ${path}:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error(
      "If this is intended, it needs the owner's approval and an update to the allowlist in scripts/check-manifest.mjs.",
    );
    process.exit(1);
  }
  console.log(`Manifest check passed: ${path}`);
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
