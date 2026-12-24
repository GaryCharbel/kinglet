/**
 * Release gate for the mascot art. No placeholder art and no changed art
 * reaches users: the gate fails when
 * - the sheet metadata does not parse under the extension's own rules (the
 *   same parser the engine uses), or the grid does not fit the PNG;
 * - the PNG cannot be decoded, or the pixels of a row do not match the hash
 *   recorded when the owner approved it;
 * - approved art carries no hash;
 * - anything the phase needs is not approved yet, or there is nothing to
 *   check at all.
 *
 * Usage: node scripts/check-art.mjs [phase] [path/to/sheet.json]
 *   phase  a whole number; every animation and prop of this phase or an
 *          earlier one must be approved. Left out, it is RELEASE_PHASE from
 *          src/release.ts, the one place the current phase is written down.
 *
 * Needs Node 22.18 or newer: it loads the TypeScript sources directly.
 */
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { crc32, inflateSync } from 'node:zlib';

import { parseSheet } from '../src/mascot/sheet.ts';
import { RELEASE_PHASE } from '../src/release.ts';

export const DEFAULT_PHASE = RELEASE_PHASE;
export const DEFAULT_SHEET = resolve(
  import.meta.dirname,
  '../assets/mascot/sheet.json',
);

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/**
 * The largest image the decoder will unpack. The sheet is about a third of a
 * megapixel; this leaves room to grow and stops a damaged header from asking
 * for a huge buffer.
 */
export const MAX_PIXELS = 4_000_000;

const isPng = (bytes) =>
  bytes.length >= PNG_SIGNATURE.length &&
  PNG_SIGNATURE.every((byte, i) => bytes[i] === byte);

/** Width and height from a PNG's header, or null when it is not a PNG. */
export function readPngSize(bytes) {
  if (bytes.length < 24 || !isPng(bytes)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * Decodes a PNG to raw RGBA bytes, top row first. Only the one kind the art
 * generator writes is accepted: 8 bits per channel, RGBA, not interlaced.
 * Throws an Error that says what is wrong with the file.
 */
export function decodePng(bytes) {
  if (!isPng(bytes)) throw new Error('is not a PNG file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let header;
  let ended = false;
  const data = [];
  let offset = PNG_SIGNATURE.length;
  while (offset < bytes.length && !ended) {
    if (offset + 8 > bytes.length) {
      throw new Error('is truncated: it ends in the middle of a chunk');
    }
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const end = offset + 12 + length;
    if (end > bytes.length) {
      throw new Error(
        `is truncated: its ${JSON.stringify(type)} chunk runs past the end of the file`,
      );
    }
    if (
      crc32(bytes.subarray(offset + 4, end - 4)) !== view.getUint32(end - 4)
    ) {
      throw new Error(
        `is damaged: the ${JSON.stringify(type)} chunk fails its checksum`,
      );
    }
    const body = bytes.subarray(offset + 8, end - 4);
    if (!header && type !== 'IHDR') {
      throw new Error('is damaged: it does not start with a header chunk');
    }
    if (type === 'IHDR') {
      if (header || length !== 13) throw new Error('is damaged: bad header');
      header = {
        width: view.getUint32(offset + 8),
        height: view.getUint32(offset + 12),
        bitDepth: body[8],
        colourType: body[9],
        compression: body[10],
        filter: body[11],
        interlace: body[12],
      };
    } else if (type === 'IDAT') {
      data.push(body);
    } else if (type === 'IEND') {
      ended = true;
    }
    offset = end;
  }
  if (!header) throw new Error('is truncated: it has no header');
  const { width, height } = header;
  if (
    header.bitDepth !== 8 ||
    header.colourType !== 6 ||
    header.interlace !== 0 ||
    header.compression !== 0 ||
    header.filter !== 0
  ) {
    throw new Error(
      `must be an 8-bit RGBA PNG that is not interlaced (got bit depth ${header.bitDepth}, colour type ${header.colourType}, interlace ${header.interlace})`,
    );
  }
  if (width === 0 || height === 0 || width * height > MAX_PIXELS) {
    throw new Error(`has an impossible size (${width}x${height})`);
  }
  if (data.length === 0) {
    throw new Error(
      'has no pixel data: the file is only a header or was cut short',
    );
  }
  if (!ended) throw new Error('is truncated: it has no end marker');

  const stride = width * 4;
  const expected = height * (stride + 1);
  let raw;
  try {
    raw = inflateSync(Buffer.concat(data), { maxOutputLength: expected + 1 });
  } catch (error) {
    throw new Error(
      `is damaged or truncated: its pixel data cannot be unpacked (${error.message})`,
      { cause: error },
    );
  }
  if (raw.length !== expected) {
    throw new Error(
      `is damaged or truncated: ${expected} bytes of pixel data expected, ${raw.length} found`,
    );
  }

  // Undo the per-row filters (PNG specification, section 9).
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    if (filter > 4) throw new Error(`is damaged: unknown row filter ${filter}`);
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const left = x >= 4 ? pixels[to + x - 4] : 0;
      const up = y > 0 ? pixels[to + x - stride] : 0;
      const corner = x >= 4 && y > 0 ? pixels[to + x - stride - 4] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - corner;
        const dLeft = Math.abs(estimate - left);
        const dUp = Math.abs(estimate - up);
        const dCorner = Math.abs(estimate - corner);
        predicted =
          dLeft <= dUp && dLeft <= dCorner
            ? left
            : dUp <= dCorner
              ? up
              : corner;
      }
      pixels[to + x] = (raw[from + x] + predicted) & 0xff;
    }
  }
  return { width, height, pixels };
}

/**
 * SHA-256 of one grid row's RGBA bytes, the full width of the image: exactly
 * what the art generator hashes when a row is approved.
 */
export function rowHash(image, cellHeight, row) {
  const rowBytes = image.width * 4 * cellHeight;
  return createHash('sha256')
    .update(image.pixels.subarray(row * rowBytes, (row + 1) * rowBytes))
    .digest('hex');
}

/**
 * Checks the metadata for a release of `phase`. `image` is the PNG's size,
 * with its decoded `pixels` when the rows should be compared to their
 * hashes; without it only the metadata itself is checked.
 *
 * Returns the problems found and what was looked at: how many animations
 * and props belong to the phase, and how many rows were compared.
 */
export function inspectArt(metadata, phase = DEFAULT_PHASE, image) {
  const report = { problems: [], animations: 0, props: 0, rowsHashed: 0 };
  if (!Number.isInteger(phase) || phase < 0) {
    report.problems.push(
      `phase: must be a whole number, 0 or more (got ${phase})`,
    );
    return report;
  }
  const parsed = parseSheet(metadata, image);
  if (!parsed.ok) {
    report.problems.push(...parsed.errors);
    return report;
  }
  const { sheet } = parsed;
  if (image) {
    // The grid must fill the image exactly. The parser has checked the width
    // and that no row lies below the image; a taller image would carry rows
    // nothing describes, and so nothing has approved.
    const entries = [
      ...Object.values(sheet.animations),
      ...Object.values(sheet.props),
    ];
    const rows = Math.max(...entries.map((entry) => entry.row)) + 1;
    const expected = rows * sheet.cell.h;
    if (image.height !== expected) {
      report.problems.push(
        `image: is ${image.height} px tall, but the ${rows} rows of the metadata need exactly ${expected} px; rows that nothing describes are not allowed`,
      );
    }
  }
  const hashes = new Map();
  const hashOf = (row) => {
    if (!hashes.has(row)) hashes.set(row, rowHash(image, sheet.cell.h, row));
    return hashes.get(row);
  };

  for (const kind of ['animations', 'props']) {
    for (const entry of Object.values(sheet[kind])) {
      const where = `${kind}.${entry.name}`;
      if (entry.status === 'approved' && entry.sha256 === undefined) {
        report.problems.push(
          `${where}.sha256: is missing; approved art carries the hash of its row (regenerate with tools/art/gen_sheet.py)`,
        );
      }
      if (entry.sha256 !== undefined && image?.pixels) {
        const found = hashOf(entry.row);
        if (found !== entry.sha256) {
          report.problems.push(
            `${where}: the pixels of row ${entry.row} are not the approved ones (hash ${found.slice(0, 12)}, approved ${entry.sha256.slice(0, 12)})`,
          );
        }
      }
      if (entry.phase > phase) continue;
      report[kind] += 1;
      if (entry.status !== 'approved') {
        report.problems.push(
          `${where}: is "${entry.status}" but phase ${entry.phase} art must be approved before a phase ${phase} release`,
        );
      }
    }
  }
  report.rowsHashed = hashes.size;
  if (report.animations + report.props === 0) {
    report.problems.push(
      `phase ${phase}: nothing to check; no animation or prop belongs to phase ${phase} or an earlier one`,
    );
  }
  return report;
}

/** The problems `inspectArt` finds, as a list; empty when the art is fine. */
export function checkArt(metadata, phase = DEFAULT_PHASE, image) {
  return inspectArt(metadata, phase, image).problems;
}

/** Reads the metadata and the PNG it names, decodes it, and inspects both. */
export function inspectArtFile(path = DEFAULT_SHEET, phase = DEFAULT_PHASE) {
  const failed = (problem) => ({
    problems: [problem],
    animations: 0,
    props: 0,
    rowsHashed: 0,
  });
  let metadata;
  try {
    metadata = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return failed(`${path}: cannot be read as JSON (${error.message})`);
  }
  // Parse first: it rejects an image name that is not a bare file name, so
  // nothing outside the metadata's own folder is ever opened.
  const parsed = parseSheet(metadata);
  if (!parsed.ok) return { ...failed(''), problems: [...parsed.errors] };
  const name = parsed.sheet.image;
  let bytes;
  try {
    bytes = readFileSync(resolve(dirname(path), name));
  } catch (error) {
    return failed(`image: "${name}" cannot be read (${error.message})`);
  }
  let image;
  try {
    image = decodePng(bytes);
  } catch (error) {
    return failed(`image: "${name}" ${error.message}`);
  }
  return inspectArt(metadata, phase, image);
}

/** The problems `inspectArtFile` finds, as a list. */
export function checkArtFile(path = DEFAULT_SHEET, phase = DEFAULT_PHASE) {
  return inspectArtFile(path, phase).problems;
}

/**
 * The phase from a command-line argument: `RELEASE_PHASE` when it is left
 * out, the number when it is digits only, and null for anything else,
 * including an empty argument.
 */
export function parsePhase(argument) {
  if (argument === undefined) return DEFAULT_PHASE;
  return /^\d+$/.test(argument) ? Number(argument) : null;
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Runs the gate for command-line arguments; returns the exit code. */
export function main(
  args,
  out = {
    log: (line) => console.log(line),
    error: (line) => console.error(line),
  },
) {
  const phase = parsePhase(args[0]);
  if (phase === null) {
    out.error(
      `Art check failed: the phase must be a whole number such as ${DEFAULT_PHASE} (got ${JSON.stringify(args[0])}).`,
    );
    out.error('Usage: node scripts/check-art.mjs [phase] [path/to/sheet.json]');
    return 1;
  }
  const path = args[1] === undefined ? DEFAULT_SHEET : resolve(args[1]);
  const report = inspectArtFile(path, phase);
  const checked = `${count(report.animations, 'animation')} and ${count(report.props, 'prop')} of phase ${phase} or earlier`;
  if (report.problems.length > 0) {
    out.error(`Art check failed for ${path} (phase ${phase}):`);
    for (const problem of report.problems) out.error(`  - ${problem}`);
    out.error(
      'Fix the art in tools/art/gen_sheet.py and regenerate; only the owner approves an animation.',
    );
    return 1;
  }
  out.log(
    `Art check passed for ${path}: ${checked} are approved, and the pixels of ${count(report.rowsHashed, 'row')} match their approved hashes.`,
  );
  return 0;
}

/**
 * True when this file is the program being run, also when it was reached
 * through a link or a junction: both paths are compared after links are
 * followed, because Node reports this file's real location.
 *
 * When the paths cannot be followed at all, the answer is yes: a gate that
 * quietly does nothing and exits 0 is the one outcome that must not happen.
 */
export function isEntryPoint(
  program = process.argv[1],
  self = import.meta.filename,
) {
  if (!program) return false;
  let programPath;
  let selfPath;
  try {
    programPath = realpathSync(program);
    selfPath = realpathSync(self);
  } catch {
    return true;
  }
  return programPath === selfPath;
}

if (isEntryPoint()) {
  process.exit(main(process.argv.slice(2)));
}
