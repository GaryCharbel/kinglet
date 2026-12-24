import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import {
  checkIcons,
  decodePng,
  pixelHash,
} from '../../scripts/check-icons.mjs';

interface Entry {
  file: string;
  size: number;
  direction: string;
  variant: string;
  status: string;
  approved: string;
  sha256: string;
}

const FOLDER = 'public/icon';
const realFiles = (): Record<string, Buffer> =>
  Object.fromEntries(
    readdirSync(FOLDER).map((name) => [name, readFileSync(join(FOLDER, name))]),
  );
const realList = (): { icons: Entry[] } =>
  JSON.parse(readFileSync('tools/art/icons.json', 'utf8')) as {
    icons: Entry[];
  };

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (bytes: Buffer): number => {
  let c = 0xffffffff;
  for (const byte of bytes) c = (crcTable[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, body: Buffer): Buffer => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, tail]);
};
/** Writes an 8-bit RGBA PNG with no row filtering. */
const png = (size: number, pixels: Buffer, colourType = 6): Buffer => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, colourType, 0, 0, 0], 8);
  const rows = Buffer.concat(
    Array.from({ length: size }, (_, y) =>
      Buffer.concat([
        Buffer.from([0]),
        pixels.subarray(y * size * 4, (y + 1) * size * 4),
      ]),
    ),
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

describe('icon check', () => {
  it('passes the icons that ship today', () => {
    expect(checkIcons(realFiles(), realList())).toEqual([]);
  });

  it('lists the four sizes in both states, all approved with a date', () => {
    const { icons } = realList();
    expect(icons.map((icon) => icon.file).sort()).toEqual(
      [16, 32, 48, 128]
        .flatMap((size) => [`${String(size)}.png`, `off-${String(size)}.png`])
        .sort(),
    );
    for (const icon of icons) {
      expect(icon.status).toBe('approved');
      expect(icon.approved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(icon.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('decodes a PNG to the same pixels however it was saved', () => {
    const pixels = Buffer.from(
      Array.from({ length: 2 * 2 * 4 }, (_, index) => (index * 37) % 256),
    );
    const decoded = decodePng(png(2, pixels));
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(2);
    expect(decoded.pixels.equals(pixels)).toBe(true);

    // The shipped file is saved differently (row filters, compression) and
    // still decodes to the pinned pixels.
    const shipped = decodePng(realFiles()['16.png'] as Buffer);
    const pinned = realList().icons.find((icon) => icon.file === '16.png');
    expect(pixelHash(shipped.pixels)).toBe(pinned?.sha256);
  });

  it('fails when one pixel of an icon changes', () => {
    const files = realFiles();
    const { pixels } = decodePng(files['16.png'] as Buffer);
    const changed = Buffer.from(pixels);
    changed[0] = (changed[0] ?? 0) ^ 0xff;
    files['16.png'] = png(16, changed);

    expect(checkIcons(files, realList())).toEqual([
      '16.png: its pixels differ from the approved ones',
    ]);
  });

  it('passes an icon re-saved with the same pixels', () => {
    const files = realFiles();
    files['16.png'] = png(16, decodePng(files['16.png'] as Buffer).pixels);
    expect(checkIcons(files, realList())).toEqual([]);
  });

  it('fails on a shipped file that is not in the list', () => {
    const files = realFiles();
    files['24.png'] = files['16.png'] as Buffer;
    expect(checkIcons(files, realList()).join('\n')).toContain(
      '24.png: ships with the extension but is not in icons.json',
    );
  });

  it('fails on an icon that is not marked approved', () => {
    const list = realList();
    (list.icons[0] as Entry).status = 'draft';
    expect(checkIcons(realFiles(), list).join('\n')).toContain(
      'is not marked approved',
    );
  });

  it('fails on a missing approval date', () => {
    const list = realList();
    (list.icons[0] as Entry).approved = '';
    expect(checkIcons(realFiles(), list).join('\n')).toContain(
      'has no approval date',
    );
  });

  it('fails on a listed icon whose file is missing', () => {
    const files = realFiles();
    delete files['off-128.png'];
    expect(checkIcons(files, realList())).toEqual([
      'off-128.png: listed in icons.json but missing from the icons',
    ]);
  });

  it('fails on the wrong size, an unreadable file and a bad list', () => {
    const files = realFiles();
    files['32.png'] = files['16.png'] as Buffer;
    files['48.png'] = Buffer.from('not a picture');
    const problems = checkIcons(files, realList()).join('\n');
    expect(problems).toContain('32.png: is 16×16 px, icons.json says 32 px');
    expect(problems).toContain('48.png: could not be read (not a PNG file)');

    expect(checkIcons(realFiles(), {})).toEqual([
      'icons.json: must contain a list named "icons"',
    ]);
  });

  it('refuses a PNG it cannot decode exactly', () => {
    expect(() => decodePng(png(1, Buffer.alloc(4), 2))).toThrow(/8-bit RGBA/);
  });
});
