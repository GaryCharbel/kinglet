/**
 * Fails when the built manifest asks for anything the product does not
 * allow. Every permission, host, key and resource must be on the lists
 * below; adding to them is a deliberate, reviewed change.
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
    'background',
    'action',
    'content_scripts',
    'web_accessible_resources',
  ],
  backgroundKeys: ['service_worker', 'type'],
  actionKeys: ['default_title', 'default_popup', 'default_icon'],
  contentScriptKeys: ['matches', 'js', 'css', 'run_at', 'world'],
  webAccessibleKeys: ['resources', 'matches'],
});

const list = (value) => (Array.isArray(value) ? value : []);

function extras(found, allowed, label, problems) {
  for (const item of list(found)) {
    if (!allowed.includes(item)) {
      problems.push(`${label}: "${item}" is not on the allowlist`);
    }
  }
}

function extraKeys(object, allowed, label, problems) {
  for (const key of Object.keys(object ?? {})) {
    if (!allowed.includes(key)) {
      problems.push(`${label}: key "${key}" is not on the allowlist`);
    }
  }
}

/** Returns a list of problems; an empty list means the manifest is allowed. */
export function checkManifest(manifest) {
  const problems = [];

  if (manifest.manifest_version !== 3) {
    problems.push('manifest_version must be 3');
  }
  if (typeof manifest.minimum_chrome_version !== 'string') {
    problems.push('minimum_chrome_version is missing');
  }
  if ('commands' in manifest) {
    problems.push('commands: keyboard shortcuts are never registered');
  }

  extraKeys(manifest, ALLOWED.topLevelKeys, 'manifest', problems);
  extras(manifest.permissions, ALLOWED.permissions, 'permissions', problems);
  extras(
    manifest.host_permissions,
    ALLOWED.hosts,
    'host_permissions',
    problems,
  );
  extras(
    manifest.optional_host_permissions,
    ALLOWED.optionalHosts,
    'optional_host_permissions',
    problems,
  );

  extraKeys(
    manifest.background,
    ALLOWED.backgroundKeys,
    'background',
    problems,
  );
  extraKeys(manifest.action, ALLOWED.actionKeys, 'action', problems);

  list(manifest.content_scripts).forEach((script, index) => {
    const label = `content_scripts[${index}]`;
    extraKeys(script, ALLOWED.contentScriptKeys, label, problems);
    extras(script.matches, ALLOWED.hosts, `${label}.matches`, problems);
    if (script.world !== undefined && script.world !== 'ISOLATED') {
      problems.push(
        `${label}: world must be ISOLATED, found "${script.world}"`,
      );
    }
  });

  list(manifest.web_accessible_resources).forEach((entry, index) => {
    const label = `web_accessible_resources[${index}]`;
    if (typeof entry !== 'object' || entry === null) {
      problems.push(`${label}: must be an object with resources and matches`);
      return;
    }
    extraKeys(entry, ALLOWED.webAccessibleKeys, label, problems);
    if (list(entry.matches).length === 0) {
      problems.push(`${label}: must be limited to the allowed sites`);
    }
    extras(entry.matches, ALLOWED.hosts, `${label}.matches`, problems);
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
