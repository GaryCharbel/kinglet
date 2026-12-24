import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

import { afterAll, afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_PHASE,
  MAX_PIXELS,
  DEFAULT_SHEET,
  checkArt,
  checkArtFile,
  decodePng,
  inspectArt,
  inspectArtFile,
  isEntryPoint,
  main,
  parsePhase,
  readPngSize,
  rowHash,
} from '../../../scripts/check-art.mjs';
import { RELEASE_PHASE } from '@/src/release';

import { SHEET_JSON_PATH, SHEET_PNG_PATH, readSheetJson } from './assets';

type Json = Record<string, unknown>;
interface Image {
  width: number;
  height: number;
  pixels: Uint8Array;
}

const SCRIPT = resolve(import.meta.dirname, '../../../scripts/check-art.mjs');
const PACKAGE = resolve(import.meta.dirname, '../../../package.json');

const realSheet = (): Json => readSheetJson() as Json;
const realPng = (): Uint8Array => new Uint8Array(readFileSync(SHEET_PNG_PATH));
const realImage = (): Image => decodePng(realPng());

/** The real sheet with one entry's fields changed (undefined removes one). */
const withEntry = (
  kind: 'animations' | 'props',
  name: string,
  patch: Json,
): Json => {
  const sheet = realSheet();
  const entries = sheet[kind] as Record<string, Json>;
  const entry = Object.fromEntries(
    Object.entries({ ...entries[name], ...patch }).filter(
      ([, value]) => value !== undefined,
    ),
  );
  return { ...sheet, [kind]: { ...entries, [name]: entry } };
};
const withAnimation = (name: string, patch: Json): Json =>
  withEntry('animations', name, patch);

const chunk = (type: string, body: Uint8Array): Uint8Array => {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set(Buffer.from(type, 'latin1'), 4);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
};

interface PngOptions {
  bitDepth?: number;
  colourType?: number;
  interlace?: number;
  /** Leave out the pixel data or the end marker. */
  parts?: 'header' | 'no-end';
}

/** A small PNG writer for samples: unfiltered rows, one data chunk. */
const encodePng = (
  width: number,
  height: number,
  pixels: Uint8Array,
  options: PngOptions = {},
): Uint8Array => {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set(
    [
      options.bitDepth ?? 8,
      options.colourType ?? 6,
      0,
      0,
      options.interlace ?? 0,
    ],
    8,
  );
  const stride = pixels.length / height;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y += 1) {
    raw.set(
      pixels.subarray(y * stride, (y + 1) * stride),
      y * (stride + 1) + 1,
    );
  }
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
  ];
  if (options.parts !== 'header') {
    parts.push(chunk('IDAT', new Uint8Array(deflateSync(raw))));
    if (options.parts !== 'no-end')
      parts.push(chunk('IEND', new Uint8Array(0)));
  }
  return new Uint8Array(Buffer.concat(parts));
};

const encode = (image: Image): Uint8Array =>
  encodePng(image.width, image.height, image.pixels);

/** The real image with the pixel at x, y of a grid row made opaque red. */
const withPixelChanged = (row: number, x = 5, y = 5): Image => {
  const image = realImage();
  const at = ((row * 40 + y) * image.width + x) * 4;
  image.pixels.set([255, 0, 0, 255], at);
  return image;
};

describe('PNG decoding', () => {
  it('reads the size of the real image', () => {
    expect(readPngSize(realPng())).toEqual({ width: 384, height: 840 });
    expect(readPngSize(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('decodes the real image to RGBA bytes', () => {
    const image = realImage();
    expect(image.width).toBe(384);
    expect(image.height).toBe(840);
    expect(image.pixels).toHaveLength(384 * 840 * 4);
    // The top-left pixel of the sheet is empty; the idle figure is not.
    expect([...image.pixels.subarray(0, 4)]).toEqual([0, 0, 0, 0]);
    expect(image.pixels.some((byte) => byte !== 0)).toBe(true);
  });

  it('hashes every row to the hash the generator pinned', () => {
    const image = realImage();
    const sheet = realSheet();
    const entries = [
      ...Object.values(sheet.animations as Record<string, Json>),
      ...Object.values(sheet.props as Record<string, Json>),
    ];
    expect(entries).toHaveLength(22);
    for (const entry of entries) {
      expect(rowHash(image, 40, entry.row as number)).toBe(entry.sha256);
    }
  });

  it('round-trips through the sample writer', () => {
    const image = realImage();
    const again = decodePng(encode(image));
    expect(again.width).toBe(image.width);
    expect(again.height).toBe(image.height);
    expect(Buffer.from(again.pixels).equals(Buffer.from(image.pixels))).toBe(
      true,
    );
  });

  const tiny = new Uint8Array(2 * 2 * 4).fill(255);
  const cut = (bytes: Uint8Array, keep: number): Uint8Array =>
    bytes.slice(0, keep);
  const damaged = (): Uint8Array => {
    const bytes = realPng();
    const at = Math.floor(bytes.length / 2);
    bytes[at] = (bytes[at] ?? 0) ^ 0xff;
    return bytes;
  };

  it.each<[string, () => Uint8Array, RegExp]>([
    ['not a PNG', () => new Uint8Array([1, 2, 3]), /^is not a PNG file$/],
    ['an empty file', () => new Uint8Array(0), /^is not a PNG file$/],
    [
      'only the signature',
      () => cut(realPng(), 8),
      /^is truncated: it has no header$/,
    ],
    [
      'only a header',
      () => cut(realPng(), 33),
      /^has no pixel data: the file is only a header or was cut short$/,
    ],
    [
      'a header written without pixel data',
      () => encodePng(2, 2, tiny, { parts: 'header' }),
      /^has no pixel data/,
    ],
    [
      'half the file',
      () => cut(realPng(), Math.floor(realPng().length / 2)),
      /^is truncated: its "IDAT" chunk runs past the end of the file$/,
    ],
    [
      'the last few bytes missing',
      () => cut(realPng(), realPng().length - 6),
      /^is truncated: /,
    ],
    [
      'no end marker',
      () => encodePng(2, 2, tiny, { parts: 'no-end' }),
      /^is truncated: it has no end marker$/,
    ],
    [
      'a flipped byte',
      () => damaged(),
      /^is damaged: the "IDAT" chunk fails its checksum$/,
    ],
    [
      'pixel data that is too short',
      () => encodePng(2, 3, tiny),
      /^is damaged or truncated: /,
    ],
    [
      'RGB without alpha',
      () => encodePng(2, 2, new Uint8Array(12), { colourType: 2 }),
      /^must be an 8-bit RGBA PNG that is not interlaced \(got bit depth 8, colour type 2, interlace 0\)$/,
    ],
    [
      'a palette image',
      () => encodePng(2, 2, new Uint8Array(4), { colourType: 3 }),
      /colour type 3/,
    ],
    [
      '16 bits per channel',
      () => encodePng(2, 2, new Uint8Array(32), { bitDepth: 16 }),
      /got bit depth 16, colour type 6/,
    ],
    [
      'an interlaced image',
      () => encodePng(2, 2, tiny, { interlace: 1 }),
      /interlace 1/,
    ],
    [
      'an impossible size',
      () => encodePng(0, 2, tiny),
      /^has an impossible size \(0x2\)$/,
    ],
  ])('refuses %s', (_label, bytes, message) => {
    expect(() => decodePng(bytes())).toThrow(message);
  });
});

describe('art gate', () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  const write = (metadata: unknown, image?: Uint8Array): string => {
    dir = mkdtempSync(join(tmpdir(), 'kinglet-art-'));
    const path = join(dir, 'sheet.json');
    writeFileSync(
      path,
      typeof metadata === 'string' ? metadata : JSON.stringify(metadata),
    );
    if (image) writeFileSync(join(dir, 'sheet.png'), image);
    return path;
  };

  describe('on the real files', () => {
    it('finds them from the script, not from the working directory', () => {
      expect(DEFAULT_SHEET).toBe(SHEET_JSON_PATH);
    });

    it('passes for the release phase and says what it checked', () => {
      expect(inspectArtFile()).toEqual({
        problems: [],
        animations: 14,
        props: 0,
        rowsHashed: 21,
      });
      expect(checkArtFile()).toEqual([]);
    });

    it('passes for every later phase', () => {
      expect(inspectArtFile(DEFAULT_SHEET, 2)).toMatchObject({
        problems: [],
        animations: 17,
        props: 0,
      });
      expect(inspectArtFile(DEFAULT_SHEET, 3)).toMatchObject({
        problems: [],
        animations: 20,
        props: 0,
      });
      expect(inspectArtFile(DEFAULT_SHEET, 4)).toMatchObject({
        problems: [],
        animations: 20,
        props: 2,
      });
      expect(checkArtFile(DEFAULT_SHEET, 9)).toEqual([]);
    });

    it('fails when the phase has nothing to check', () => {
      expect(inspectArtFile(DEFAULT_SHEET, 0)).toEqual({
        problems: [
          'phase 0: nothing to check; no animation or prop belongs to phase 0 or an earlier one',
        ],
        animations: 0,
        props: 0,
        rowsHashed: 21,
      });
    });
  });

  describe('pixels', () => {
    it('passes on a re-encoded copy of the real image', () => {
      expect(checkArtFile(write(realSheet(), encode(realImage())))).toEqual([]);
    });

    it('fails when one pixel of an approved row changed', () => {
      const path = write(realSheet(), encode(withPixelChanged(3)));
      expect(checkArtFile(path)).toEqual([
        expect.stringMatching(
          /^animations\.walk: the pixels of row 3 are not the approved ones \(hash [0-9a-f]{12}, approved 32f7b8d928bb\)$/,
        ),
      ]);
    });

    it('fails for a changed row of a later phase too', () => {
      const path = write(realSheet(), encode(withPixelChanged(14)));
      expect(checkArtFile(path, 1)).toEqual([
        expect.stringMatching(/^animations\.dance: the pixels of row 14 /),
      ]);
    });

    it('fails when the props row changed', () => {
      const path = write(realSheet(), encode(withPixelChanged(20, 40, 5)));
      expect(checkArtFile(path)).toEqual([
        expect.stringMatching(/^props\.mailbag_full: the pixels of row 20 /),
        expect.stringMatching(/^props\.mailbag_empty: the pixels of row 20 /),
      ]);
    });

    it('fails when the last pixel of the image changed', () => {
      const image = realImage();
      image.pixels.set([1], image.pixels.length - 1);
      expect(checkArtFile(write(realSheet(), encode(image)))).toHaveLength(2);
    });

    it('fails when a hash in the metadata was edited instead', () => {
      const sheet = withAnimation('idle', { sha256: 'a'.repeat(64) });
      expect(checkArtFile(write(sheet, realPng()))).toEqual([
        'animations.idle: the pixels of row 0 are not the approved ones (hash 183bfee1d6d4, approved aaaaaaaaaaaa)',
      ]);
    });

    it('requires a hash on every approved animation and prop', () => {
      expect(
        checkArtFile(
          write(withAnimation('walk', { sha256: undefined }), realPng()),
        ),
      ).toEqual([
        'animations.walk.sha256: is missing; approved art carries the hash of its row (regenerate with tools/art/gen_sheet.py)',
      ]);
      expect(
        checkArt(withEntry('props', 'mailbag_full', { sha256: undefined })),
      ).toEqual([
        'props.mailbag_full.sha256: is missing; approved art carries the hash of its row (regenerate with tools/art/gen_sheet.py)',
      ]);
    });

    it('does not ask a draft for a hash', () => {
      const sheet = withAnimation('dance', {
        status: 'draft',
        sha256: undefined,
      });
      expect(checkArtFile(write(sheet, realPng()), 1)).toEqual([]);
    });
  });

  describe('approval', () => {
    it('fails when an animation of the phase is a draft', () => {
      expect(checkArt(withAnimation('walk', { status: 'draft' }))).toEqual([
        'animations.walk: is "draft" but phase 1 art must be approved before a phase 1 release',
      ]);
    });

    it('fails on calibration art', () => {
      expect(
        checkArt(withAnimation('idle', { status: 'calibration' }), 1),
      ).toEqual([
        'animations.idle: is "calibration" but phase 1 art must be approved before a phase 1 release',
      ]);
    });

    it('ignores unapproved art of a later phase until that phase', () => {
      const sheet = withAnimation('dance', { status: 'draft' });
      expect(checkArt(sheet, 1)).toEqual([]);
      expect(checkArt(sheet, 2)).toEqual([
        'animations.dance: is "draft" but phase 2 art must be approved before a phase 2 release',
      ]);
      expect(checkArt(sheet, 3)).toEqual([
        'animations.dance: is "draft" but phase 2 art must be approved before a phase 3 release',
      ]);
    });

    it('holds props to the same rule', () => {
      const draft = withEntry('props', 'mailbag_full', { status: 'draft' });
      expect(checkArt(draft, 3)).toEqual([]);
      expect(checkArt(draft, 4)).toEqual([
        'props.mailbag_full: is "draft" but phase 4 art must be approved before a phase 4 release',
      ]);
    });

    it('counts what it checked', () => {
      expect(inspectArt(realSheet(), 1)).toEqual({
        problems: [],
        animations: 14,
        props: 0,
        rowsHashed: 0,
      });
      expect(inspectArt(realSheet(), 4, realImage())).toEqual({
        problems: [],
        animations: 20,
        props: 2,
        rowsHashed: 21,
      });
    });
  });

  describe('bad input', () => {
    it('fails with the parser’s own messages when the metadata is invalid', () => {
      expect(checkArt(withAnimation('idle', { frames: [1500, 400] }))).toEqual([
        'animations.idle.clock: is "slow" but frame 1 lasts 400 ms; a slow animation has no frame under 1000 ms (use "fast" or "mixed")',
      ]);
      expect(checkArt(withAnimation('walk', { status: 'final' }))).toEqual([
        'animations.walk.status: must be one of calibration, draft, approved (got "final")',
      ]);
      expect(checkArt(null)).toEqual(['sheet: must be an object (got null)']);
      expect(checkArtFile(write({ version: 1 }, realPng()))).toContain(
        'image: must be a non-empty string (got undefined)',
      );
    });

    it('does not let a name hide an unapproved animation', () => {
      const text = JSON.stringify(realSheet()).replace(
        '"animations":{',
        '"animations":{"__proto__":{"row":0,"frames":[100],"play":"loop","clock":"fast","mirror":true,"phase":1,"status":"draft"},',
      );
      expect(checkArtFile(write(text, realPng()))).toEqual([
        'animations: "__proto__" is not a valid animation name; a name is lower-case letters, digits and underscores, starting with a letter',
      ]);
    });

    it.each([Number.NaN, -1, 1.5, Infinity])(
      'rejects %d as a phase',
      (phase) => {
        expect(checkArt(realSheet(), phase)).toEqual([
          `phase: must be a whole number, 0 or more (got ${phase})`,
        ]);
      },
    );

    it('fails when the image is the wrong size for the grid', () => {
      expect(checkArt(realSheet(), 1, { width: 384, height: 800 })).toEqual([
        'props.mailbag_full.row: is 20 but the image has rows 0 to 19',
        'props.mailbag_empty.row: is 20 but the image has rows 0 to 19',
      ]);
      const narrow = encodePng(192, 840, new Uint8Array(192 * 840 * 4));
      expect(checkArtFile(write(realSheet(), narrow))).toEqual([
        'columns: 8 columns of 48 px need an image 384 px wide, but it is 192 px',
      ]);
    });

    it('fails clearly when a file is missing or damaged', () => {
      expect(
        checkArtFile(join(tmpdir(), 'kinglet-no-such-sheet.json')),
      ).toEqual([expect.stringContaining('cannot be read as JSON')]);
      expect(checkArtFile(write('{ not json'))).toEqual([
        expect.stringContaining('cannot be read as JSON'),
      ]);
      expect(checkArtFile(write(realSheet()))).toEqual([
        expect.stringMatching(/^image: "sheet\.png" cannot be read/),
      ]);
      expect(
        checkArtFile(write(realSheet(), new Uint8Array([1, 2, 3]))),
      ).toEqual(['image: "sheet.png" is not a PNG file']);
    });

    it('fails on a truncated image and on a header-only image', () => {
      const png = realPng();
      expect(
        checkArtFile(write(realSheet(), png.slice(0, png.length / 2))),
      ).toEqual([
        'image: "sheet.png" is truncated: its "IDAT" chunk runs past the end of the file',
      ]);
      expect(checkArtFile(write(realSheet(), png.slice(0, 33)))).toEqual([
        'image: "sheet.png" has no pixel data: the file is only a header or was cut short',
      ]);
    });

    it('never opens an image outside the folder of the metadata', () => {
      const sheet = { ...realSheet(), image: '../sheet.png' };
      expect(checkArtFile(write(sheet, realPng()))).toEqual([
        'image: must be a bare PNG file name such as "sheet.png", with no folder (got "../sheet.png")',
      ]);
    });
  });

  describe('the phase', () => {
    it('comes from one place', () => {
      expect(DEFAULT_PHASE).toBe(RELEASE_PHASE);
      expect(parsePhase(undefined)).toBe(RELEASE_PHASE);
      const scripts = (
        JSON.parse(readFileSync(PACKAGE, 'utf8')) as {
          scripts: Record<string, string>;
        }
      ).scripts;
      expect(scripts['check:art']).toBe('node scripts/check-art.mjs');
      expect(scripts.check).toContain(
        'npm run test && npm run check:art && npm run build',
      );
    });

    it.each([
      ['0', 0],
      ['1', 1],
      ['12', 12],
      ['007', 7],
    ])('reads %j as %d', (argument, phase) => {
      expect(parsePhase(argument)).toBe(phase);
    });

    it.each([
      '',
      ' ',
      ' 1',
      '1 ',
      '-1',
      '+1',
      '1.5',
      '1e3',
      '0x1',
      'abc',
      'NaN',
    ])('refuses %j', (argument) => {
      expect(parsePhase(argument)).toBeNull();
    });
  });

  describe('command line', () => {
    const run = (...args: string[]) => {
      const lines: string[] = [];
      const errors: string[] = [];
      const code = main(args, {
        log: (line: string) => lines.push(line),
        error: (line: string) => errors.push(line),
      });
      return { code, lines, errors };
    };

    it('passes on the real files and reports the counts', () => {
      const { code, lines, errors } = run();
      expect(code).toBe(0);
      expect(errors).toEqual([]);
      expect(lines).toEqual([
        `Art check passed for ${SHEET_JSON_PATH}: 14 animations and 0 props of phase 1 or earlier are approved, and the pixels of 21 rows match their approved hashes.`,
      ]);
    });

    it('fails on an empty phase instead of passing on nothing', () => {
      const { code, lines, errors } = run('');
      expect(code).toBe(1);
      expect(lines).toEqual([]);
      expect(errors[0]).toBe(
        'Art check failed: the phase must be a whole number such as 1 (got "").',
      );
    });

    it.each(['abc', '-1', '1.5'])('fails on a phase of %j', (argument) => {
      expect(run(argument).code).toBe(1);
    });

    it('fails on phase 0, where nothing would be checked', () => {
      const { code, errors } = run('0');
      expect(code).toBe(1);
      expect(errors.join('\n')).toContain('nothing to check');
    });

    it('fails on a changed pixel and names the row', () => {
      const path = write(realSheet(), encode(withPixelChanged(0)));
      const { code, errors } = run('1', path);
      expect(code).toBe(1);
      expect(errors[1]).toMatch(
        /^ {2}- animations\.idle: the pixels of row 0 are not the approved ones/,
      );
    });

    it('exits with the same codes as a real process, from any directory', () => {
      const node = (...args: string[]) =>
        spawnSync(process.execPath, [SCRIPT, ...args], {
          cwd: tmpdir(),
          encoding: 'utf8',
        });
      const good = node();
      expect(good.status).toBe(0);
      expect(good.stdout).toContain('14 animations and 0 props');
      const empty = node('');
      expect(empty.status).toBe(1);
      expect(empty.stderr).toContain('the phase must be a whole number');
    });
  });
});

/**
 * A PNG built from ready-made scanlines (each a filter byte and its bytes),
 * with the packed data cut into as many chunks as asked for.
 */
const pngFromScanlines = (
  width: number,
  height: number,
  scanlines: number[],
  dataChunks = 1,
): Uint8Array => {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8);
  const packed = new Uint8Array(deflateSync(new Uint8Array(scanlines)));
  const size = Math.ceil(packed.length / dataChunks);
  const data: Uint8Array[] = [];
  for (let at = 0; at < packed.length; at += size) {
    data.push(chunk('IDAT', packed.subarray(at, at + size)));
  }
  return new Uint8Array(
    Buffer.concat([
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      ...data,
      chunk('IEND', new Uint8Array(0)),
    ]),
  );
};

describe('PNG row filters', () => {
  const pixelsOf = (scanlines: number[]): number[] => [
    ...decodePng(pngFromScanlines(2, 2, scanlines)).pixels,
  ];
  // Two pixels that the second row is predicted from.
  const first = [0, 5, 5, 30, 255, 6, 3, 40, 255];

  it('adds the pixel to the left (sub) and the one above (up), wrapping at 256', () => {
    expect(
      pixelsOf([1, 10, 20, 30, 255, 1, 2, 3, 1, 2, 5, 5, 5, 0, 5, 5, 5, 0]),
    ).toEqual([10, 20, 30, 255, 11, 22, 33, 0, 15, 25, 35, 255, 16, 27, 38, 0]);
  });

  it('rounds the average of left and above down, without wrapping the sum', () => {
    expect(pixelsOf([...first, 3, 0, 0, 0, 0, 0, 0, 0, 0])).toEqual([
      5, 5, 30, 255, 6, 3, 40, 255,
      // Left is nothing here: half of 5, 5, 30 and 255, rounded down.
      2, 2, 15, 127,
      // (2+6)/2, (2+3)/2 rounded down, (15+40)/2 rounded down, (127+255)/2.
      4, 2, 27, 191,
    ]);
  });

  it('breaks Paeth ties in the order left, above, corner', () => {
    expect(pixelsOf([...first, 4, 254, 1, 246, 0, 1, 1, 1, 0])).toEqual([
      5, 5, 30, 255, 6, 3, 40, 255,
      // Predicted from the pixel above (nothing to the left).
      3, 6, 20, 255,
      // Red: left 3, above 6, corner 5: left and corner tie, left wins (3+1).
      // Green: left 6, above 3, corner 5: above and corner tie, above wins.
      // Blue: left 20, above 40, corner 30: the corner is exact (30+1).
      // Alpha: all the same.
      4, 4, 31, 255,
    ]);
  });

  it('refuses a row filter that does not exist', () => {
    const bad = pngFromScanlines(2, 2, [...first, 5, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(() => decodePng(bad)).toThrow(/^is damaged: unknown row filter 5$/);
  });
});

describe('PNG data limits', () => {
  const rows = [0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 9, 10, 11, 12, 13, 14, 15, 16];

  it('reads pixel data spread over several chunks', () => {
    const whole = [...decodePng(pngFromScanlines(2, 2, rows)).pixels];
    expect(whole).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
    ]);
    for (const chunks of [2, 3, 7]) {
      const bytes = pngFromScanlines(2, 2, rows, chunks);
      const count =
        Buffer.from(bytes).toString('latin1').split('IDAT').length - 1;
      expect(count).toBeGreaterThan(1);
      expect([...decodePng(bytes).pixels]).toEqual(whole);
    }
  });

  it('reads the real image the same when its data is cut into many chunks', () => {
    const image = realImage();
    const scanlines: number[] = [];
    const stride = image.width * 4;
    for (let y = 0; y < image.height; y += 1) {
      scanlines.push(0, ...image.pixels.subarray(y * stride, (y + 1) * stride));
    }
    const again = decodePng(
      pngFromScanlines(image.width, image.height, scanlines, 5),
    );
    expect(Buffer.from(again.pixels).equals(Buffer.from(image.pixels))).toBe(
      true,
    );
  });

  it('refuses data one byte longer than the image', () => {
    expect(() => decodePng(pngFromScanlines(2, 2, [...rows, 0]))).toThrow(
      /^is damaged or truncated: 18 bytes of pixel data expected, 19 found$/,
    );
  });

  it('stops unpacking data far larger than the image', () => {
    const flood = [...rows, ...new Array<number>(100_000).fill(0)];
    expect(() => decodePng(pngFromScanlines(2, 2, flood))).toThrow(
      /^is damaged or truncated: its pixel data cannot be unpacked/,
    );
  });

  it('refuses data one byte shorter than the image', () => {
    expect(() => decodePng(pngFromScanlines(2, 2, rows.slice(0, -1)))).toThrow(
      /^is damaged or truncated: 18 bytes of pixel data expected, 17 found$/,
    );
  });

  it('will not unpack an image larger than a sprite sheet could be', () => {
    expect(MAX_PIXELS).toBe(4_000_000);
    const header = (width: number, height: number): Uint8Array =>
      encodePng(width, height, new Uint8Array(4), { parts: 'header' });
    expect(() => decodePng(header(2001, 2000))).toThrow(
      /^has an impossible size \(2001x2000\)$/,
    );
    expect(() => decodePng(header(4_000_001, 1))).toThrow(
      /^has an impossible size/,
    );
    // Exactly at the limit the size is accepted and the next check speaks.
    expect(() => decodePng(header(2000, 2000))).toThrow(/^has no pixel data/);
  });
});

describe('art gate: the grid fills the image exactly', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  /** The real image with extra rows of pixels added below the last row. */
  const taller = (extra: number, fill: number): Uint8Array => {
    const image = realImage();
    const pixels = new Uint8Array((image.height + extra) * image.width * 4);
    pixels.fill(fill);
    pixels.set(image.pixels);
    return encodePng(image.width, image.height + extra, pixels);
  };
  const check = (image: Uint8Array): string[] => {
    dir = mkdtempSync(join(tmpdir(), 'kinglet-art-'));
    writeFileSync(join(dir, 'sheet.json'), JSON.stringify(realSheet()));
    writeFileSync(join(dir, 'sheet.png'), image);
    return checkArtFile(join(dir, 'sheet.json'));
  };
  const message = (height: number): string =>
    `image: is ${height} px tall, but the 21 rows of the metadata need exactly 840 px; rows that nothing describes are not allowed`;

  it('passes on the real image', () => {
    expect(check(realPng())).toEqual([]);
  });

  it('fails on an extra row of junk', () => {
    expect(check(taller(40, 255))).toEqual([message(880)]);
  });

  it('fails on an extra empty row, and on several', () => {
    expect(check(taller(40, 0))).toEqual([message(880)]);
    expect(check(taller(120, 0))).toEqual([message(960)]);
  });

  it('fails on a size alone that has an extra row', () => {
    expect(checkArt(realSheet(), 1, { width: 384, height: 880 })).toEqual([
      message(880),
    ]);
    expect(checkArt(realSheet(), 1, { width: 384, height: 840 })).toEqual([]);
  });
});

describe('art gate reached through a link', () => {
  // A folder link to scripts/: a junction on Windows, a symbolic link
  // elsewhere. Node follows it to the real file, so the script must compare
  // real paths to know it is the program being run.
  const holder = mkdtempSync(join(tmpdir(), 'kinglet-link-'));
  const link = join(holder, 'linked-scripts');
  let linked = true;
  try {
    symlinkSync(
      resolve(import.meta.dirname, '../../../scripts'),
      link,
      'junction',
    );
  } catch {
    linked = false;
  }

  afterAll(() => {
    if (linked) {
      // Remove the link itself, never what it points to.
      try {
        unlinkSync(link);
      } catch {
        rmdirSync(link);
      }
    }
    rmSync(holder, { recursive: true, force: true });
  });

  const node = (...args: string[]) =>
    spawnSync(process.execPath, [join(link, 'check-art.mjs'), ...args], {
      cwd: tmpdir(),
      encoding: 'utf8',
    });

  it.skipIf(!linked)(
    'checks the real files and passes (skipped only where links cannot be made)',
    () => {
      const result = node();
      expect(result.stdout).toContain(
        '14 animations and 0 props of phase 1 or earlier are approved, and the pixels of 21 rows match their approved hashes.',
      );
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
    },
  );

  it.skipIf(!linked)(
    'fails on an empty phase (skipped only where links cannot be made)',
    () => {
      const result = node('');
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain('the phase must be a whole number');
    },
  );

  it.skipIf(!linked)(
    'fails when nothing would be checked (skipped only where links cannot be made)',
    () => {
      const result = node('0');
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('nothing to check');
    },
  );
});

describe('knowing it is the program being run', () => {
  const missing = join(tmpdir(), 'kinglet-no-such-folder', 'check-art.mjs');

  it('is the program when started by its own path', () => {
    expect(isEntryPoint(SCRIPT)).toBe(true);
    expect(isEntryPoint(SCRIPT, SCRIPT)).toBe(true);
  });

  it('is not the program when another file was started', () => {
    expect(isEntryPoint(PACKAGE)).toBe(false);
    expect(isEntryPoint(undefined)).toBe(false);
    expect(isEntryPoint('')).toBe(false);
    // The test runner started this process, not the gate.
    expect(isEntryPoint()).toBe(false);
  });

  it('runs rather than passing silently when a path cannot be followed', () => {
    expect(isEntryPoint(missing)).toBe(true);
    expect(isEntryPoint(SCRIPT, missing)).toBe(true);
  });
});
