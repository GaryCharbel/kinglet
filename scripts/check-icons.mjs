/**
 * Fails when an icon that ships with the extension is not approved artwork.
 * Every file in public/icon must be listed in tools/art/icons.json, marked
 * approved, and its pixels must match the hash pinned there; every listed
 * icon must exist. The comparison is on decoded pixels, so re-saving a file
 * without changing the picture passes and changing one pixel does not.
 *
 * Usage: node scripts/check-icons.mjs [icon folder] [icons.json]
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Decodes a PNG into its width, height and RGBA pixels. Supports what the
 * icon generator writes: 8-bit RGBA, not interlaced. Anything else throws.
 */
export function decodePng(file) {
  if (file.length < 8 || !file.subarray(0, 8).equals(SIGNATURE)) {
    throw new Error('not a PNG file');
  }
  let header;
  const data = [];
  for (let at = 8; at + 8 <= file.length;) {
    const length = file.readUInt32BE(at);
    const type = file.toString('latin1', at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') header = body;
    if (type === 'IDAT') data.push(body);
    at += 12 + length;
  }
  if (header === undefined || header.length < 13) {
    throw new Error('the PNG has no header');
  }
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const [depth, colourType, , , interlace] = header.subarray(8, 13);
  if (depth !== 8 || colourType !== 6 || interlace !== 0) {
    throw new Error(
      'the PNG must be 8-bit RGBA and not interlaced, as the icon generator writes it',
    );
  }

  const bytesPerPixel = 4;
  const stride = width * bytesPerPixel;
  const raw = inflateSync(Buffer.concat(data));
  if (raw.length !== (stride + 1) * height) {
    throw new Error('the PNG image data has the wrong length');
  }
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = pixels.subarray(y * stride, (y + 1) * stride);
    const above = y > 0 ? pixels.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= bytesPerPixel ? out[x - bytesPerPixel] : 0;
      const up = above ? above[x] : 0;
      const upLeft = above && x >= bytesPerPixel ? above[x - bytesPerPixel] : 0;
      let predicted;
      if (filter === 0) predicted = 0;
      else if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const toLeft = Math.abs(estimate - left);
        const toUp = Math.abs(estimate - up);
        const toUpLeft = Math.abs(estimate - upLeft);
        predicted =
          toLeft <= toUp && toLeft <= toUpLeft
            ? left
            : toUp <= toUpLeft
              ? up
              : upLeft;
      } else throw new Error(`the PNG uses an unknown row filter (${filter})`);
      out[x] = (line[x] + predicted) & 0xff;
    }
  }
  return { width, height, pixels };
}

export const pixelHash = (pixels) =>
  createHash('sha256').update(pixels).digest('hex');

/**
 * Checks icon files against the approval list.
 * `files` maps a file name to its bytes; `list` is the parsed icons.json.
 * Returns a list of problems; an empty list means every icon is approved.
 */
export function checkIcons(files, list) {
  const problems = [];
  const entries = Array.isArray(list?.icons) ? list.icons : null;
  if (entries === null)
    return ['icons.json: must contain a list named "icons"'];

  const listed = new Map();
  for (const entry of entries) {
    if (typeof entry?.file !== 'string') {
      problems.push('icons.json: an entry has no file name');
    } else if (listed.has(entry.file)) {
      problems.push(`${entry.file}: listed twice in icons.json`);
    } else listed.set(entry.file, entry);
  }

  for (const name of Object.keys(files).sort()) {
    const entry = listed.get(name);
    if (entry === undefined) {
      problems.push(
        `${name}: ships with the extension but is not in icons.json`,
      );
      continue;
    }
    if (entry.status !== 'approved') {
      problems.push(`${name}: is not marked approved in icons.json`);
      continue;
    }
    if (typeof entry.approved !== 'string' || entry.approved === '') {
      problems.push(`${name}: has no approval date in icons.json`);
    }
    let image;
    try {
      image = decodePng(files[name]);
    } catch (error) {
      problems.push(`${name}: could not be read (${error.message})`);
      continue;
    }
    if (image.width !== entry.size || image.height !== entry.size) {
      problems.push(
        `${name}: is ${image.width}×${image.height} px, icons.json says ${entry.size} px`,
      );
    }
    if (pixelHash(image.pixels) !== entry.sha256) {
      problems.push(`${name}: its pixels differ from the approved ones`);
    }
  }

  for (const name of listed.keys()) {
    if (!(name in files)) {
      problems.push(`${name}: listed in icons.json but missing from the icons`);
    }
  }
  return problems;
}

function main() {
  const folder = resolve(process.argv[2] ?? 'public/icon');
  const listPath = resolve(process.argv[3] ?? 'tools/art/icons.json');
  let files;
  let list;
  try {
    files = Object.fromEntries(
      readdirSync(folder).map((name) => [
        name,
        readFileSync(join(folder, name)),
      ]),
    );
    list = JSON.parse(readFileSync(listPath, 'utf8'));
  } catch (error) {
    console.error(
      `Icon check: could not read ${folder} or ${listPath}.\n${error.message}`,
    );
    process.exit(1);
  }
  const problems = checkIcons(files, list);
  if (problems.length > 0) {
    console.error(`Icon check failed for ${folder}:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error(
      'Icons are approved artwork: redraw them with tools/art/gen_icons.py, and update tools/art/icons.json only after the owner has approved the new picture.',
    );
    process.exit(1);
  }
  console.log(
    `Icon check passed: ${Object.keys(files).length} approved icons in ${folder}`,
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
