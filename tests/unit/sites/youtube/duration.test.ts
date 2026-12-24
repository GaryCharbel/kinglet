import { describe, expect, it } from 'vitest';

import {
  floorSeconds,
  parseClockDuration,
  parseDurationText,
  parseIsoDuration,
  parseSpokenDuration,
  parseStartTime,
} from '@/src/sites/youtube/duration';

describe('clock durations', () => {
  it.each([
    ['4:05', 245],
    ['0:19', 19],
    ['0:00', 0],
    ['3:33', 213],
    ['59:59', 3599],
    ['1:02:03', 3723],
    ['12:00:00', 43200],
    ['100:00:00', 360000],
    ['  3:45\n', 225],
    ['\u00a03:45\u00a0', 225],
  ])('reads %j as %i seconds', (text, seconds) => {
    expect(parseClockDuration(text)).toBe(seconds);
  });

  it.each([
    '',
    ' ',
    'LIVE',
    'Sample title',
    '4',
    '4:5',
    '4:60',
    '60:00',
    '1:2:03',
    '1:60:00',
    '1:02:03:04',
    '-1:00',
    '4:05 left',
    '4.05',
    '4:05:',
    ':05',
    '١:٠٥',
    null,
    undefined,
    245,
  ])('rejects %j', (text) => {
    expect(parseClockDuration(text)).toBeNull();
  });
});

describe('structured-data durations', () => {
  it.each([
    ['PT214S', 214],
    ['PT19S', 19],
    ['PT0M19S', 19],
    ['PT3M34S', 214],
    ['PT1H2M3S', 3723],
    ['PT2H', 7200],
    ['P1DT1S', 86401],
    ['PT0S', 0],
    ['pt19s', 19],
    ['PT19.5S', 19],
  ])('reads %j as %i seconds', (text, seconds) => {
    expect(parseIsoDuration(text)).toBe(seconds);
  });

  it.each([
    '',
    'P',
    'PT',
    '214',
    'PT214',
    'T214S',
    'PT-5S',
    'PT5X',
    '3:34',
    null,
  ])('rejects %j', (text) => {
    expect(parseIsoDuration(text)).toBeNull();
  });
});

describe('spoken durations', () => {
  it.each([
    ['3 minutes, 45 seconds', 225],
    ['1 minute, 1 second', 61],
    ['19 seconds', 19],
    ['4 minutes', 240],
    ['1 hour, 2 minutes, 3 seconds', 3723],
    ['2 hours, 5 seconds', 7205],
    ['3 Minutes 45 Seconds', 225],
  ])('reads %j as %i seconds', (text, seconds) => {
    expect(parseSpokenDuration(text)).toBe(seconds);
  });

  it.each([
    '',
    'Verified',
    '3 Minuten, 45 Sekunden',
    'minutes',
    '3 minutes ago',
    '45 seconds, 3 minutes',
    null,
  ])('rejects %j', (text) => {
    expect(parseSpokenDuration(text)).toBeNull();
  });
});

describe('any duration text', () => {
  it('accepts the clock and the spoken form', () => {
    expect(parseDurationText('3:45')).toBe(225);
    expect(parseDurationText('3 minutes, 45 seconds')).toBe(225);
  });

  it('rejects everything else', () => {
    expect(parseDurationText('Sample title')).toBeNull();
    expect(parseDurationText('PT225S')).toBeNull();
  });

  it('rejects absurd lengths instead of returning a huge number', () => {
    expect(parseDurationText('999:59:59')).toBe(3599999);
    expect(parseSpokenDuration('99999999999 hours')).toBeNull();
  });
});

describe('start times in an address', () => {
  it.each([
    ['125', 125],
    ['125s', 125],
    ['2m5s', 125],
    ['1h2m3s', 3723],
    ['1h', 3600],
    ['90m', 5400],
    ['0', 0],
    ['2M5S', 125],
  ])('reads %j as %i seconds', (text, seconds) => {
    expect(parseStartTime(text)).toBe(seconds);
  });

  it.each(['', 's', '1:05', '5s2m', '-5', '1.5', 'abc', null, undefined])(
    'rejects %j',
    (text) => {
      expect(parseStartTime(text)).toBeNull();
    },
  );
});

describe('rounding', () => {
  it.each([
    [213.6, 213],
    [213, 213],
    [0.9, 0],
    [0, 0],
  ])('rounds %d down to %i', (value, seconds) => {
    expect(floorSeconds(value)).toBe(seconds);
  });

  it.each([
    Number.NaN,
    Number.POSITIVE_INFINITY,
    -1,
    1e12,
    '213',
    null,
    undefined,
  ])('rejects %j', (value) => {
    expect(floorSeconds(value)).toBeNull();
  });
});
