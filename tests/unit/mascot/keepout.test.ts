import { describe, expect, it } from 'vitest';

import {
  type BlockedSpan,
  type FreeInterval,
  type NearestFreeResult,
  type WalkClip,
  clipWalk,
  freeIntervals,
  intervalAt,
  nearestFree,
} from '@/src/mascot/keepout';

const span = (start: number, end: number): BlockedSpan => ({ start, end });
const interval = (min: number, max: number): FreeInterval => ({ min, max });

describe('freeIntervals', () => {
  it('leaves the whole floor minus half a footprint with no spans', () => {
    expect(freeIntervals(1000, [], 20, 0)).toEqual([interval(10, 990)]);
  });

  it('keeps the margin from both ends of the floor', () => {
    expect(freeIntervals(1000, [], 20, 5)).toEqual([interval(15, 985)]);
  });

  it('splits the floor around one span', () => {
    expect(freeIntervals(1000, [span(400, 600)], 20, 0)).toEqual([
      interval(10, 390),
      interval(610, 990),
    ]);
  });

  it('keeps the margin from both sides of a span', () => {
    expect(freeIntervals(1000, [span(400, 600)], 20, 5)).toEqual([
      interval(15, 385),
      interval(615, 985),
    ]);
  });

  it('merges overlapping spans', () => {
    expect(
      freeIntervals(1000, [span(300, 500), span(450, 700)], 20, 0),
    ).toEqual([interval(10, 290), interval(710, 990)]);
  });

  it('merges touching spans', () => {
    expect(
      freeIntervals(1000, [span(300, 500), span(500, 700)], 20, 0),
    ).toEqual([interval(10, 290), interval(710, 990)]);
  });

  it('ignores a span nested inside another', () => {
    expect(
      freeIntervals(1000, [span(300, 700), span(400, 500)], 20, 0),
    ).toEqual([interval(10, 290), interval(710, 990)]);
  });

  it('gives the same answer whatever the order of the spans', () => {
    const spans = [span(100, 150), span(600, 700), span(300, 320)];
    const expected = [
      interval(10, 90),
      interval(160, 290),
      interval(330, 590),
      interval(710, 990),
    ];
    expect(freeIntervals(1000, spans, 20, 0)).toEqual(expected);
    expect(freeIntervals(1000, [...spans].reverse(), 20, 0)).toEqual(expected);
    expect(
      freeIntervals(
        1000,
        [spans[1], spans[2], spans[0]] as BlockedSpan[],
        20,
        0,
      ),
    ).toEqual(expected);
  });

  it('does not change the list it was given', () => {
    const spans = [span(600, 700), span(100, 150)];
    freeIntervals(1000, spans, 20, 0);
    expect(spans).toEqual([span(600, 700), span(100, 150)]);
  });

  it('has no room under a span wider than the floor', () => {
    expect(freeIntervals(1000, [span(-200, 1400)], 20, 0)).toEqual([]);
  });

  it('has no room under a span exactly as wide as the floor', () => {
    expect(freeIntervals(1000, [span(0, 1000)], 20, 0)).toEqual([]);
  });

  it('has no room when spans together cover the floor', () => {
    expect(
      freeIntervals(
        1000,
        [span(-10, 400), span(380, 700), span(700, 1010)],
        20,
        0,
      ),
    ).toEqual([]);
  });

  it('handles a span partly off the left end', () => {
    expect(freeIntervals(1000, [span(-50, 100)], 20, 0)).toEqual([
      interval(110, 990),
    ]);
  });

  it('handles a span partly off the right end', () => {
    expect(freeIntervals(1000, [span(900, 1200)], 20, 0)).toEqual([
      interval(10, 890),
    ]);
  });

  it('ignores spans that lie wholly off the floor', () => {
    expect(
      freeIntervals(1000, [span(-300, -100), span(1100, 1300)], 20, 0),
    ).toEqual([interval(10, 990)]);
  });

  it('lets the footprint touch a span that ends at the floor end', () => {
    expect(
      freeIntervals(1000, [span(-40, 0), span(1000, 1040)], 20, 0),
    ).toEqual([interval(10, 990)]);
  });

  it('lets a span just off the floor take no more than the floor margin', () => {
    expect(freeIntervals(1000, [span(1002, 1040)], 20, 8)).toEqual([
      interval(18, 982),
    ]);
    expect(freeIntervals(1000, [span(-40, -2)], 20, 8)).toEqual([
      interval(18, 982),
    ]);
  });

  describe('a gap between two spans', () => {
    const gap = (width: number) =>
      freeIntervals(1000, [span(-10, 400), span(400 + width, 1010)], 20, 0);

    it('is one allowed point when exactly the footprint width', () => {
      expect(gap(20)).toEqual([interval(410, 410)]);
    });

    it('is not free when one pixel narrower', () => {
      expect(gap(19)).toEqual([]);
    });

    it('is a one-pixel interval when one pixel wider', () => {
      expect(gap(21)).toEqual([interval(410, 411)]);
    });

    it('must also fit the margin on both sides', () => {
      const withMargin = (width: number) =>
        freeIntervals(1000, [span(-10, 400), span(400 + width, 1010)], 20, 5);
      expect(withMargin(29)).toEqual([]);
      expect(withMargin(30)).toEqual([interval(415, 415)]);
      expect(withMargin(31)).toEqual([interval(415, 416)]);
    });
  });

  describe('a gap between a span and the floor end', () => {
    it('is one allowed point when exactly the footprint width', () => {
      expect(freeIntervals(1000, [span(20, 1000)], 20, 0)).toEqual([
        interval(10, 10),
      ]);
      expect(freeIntervals(1000, [span(0, 980)], 20, 0)).toEqual([
        interval(990, 990),
      ]);
    });

    it('is not free when one pixel narrower', () => {
      expect(freeIntervals(1000, [span(19, 1000)], 20, 0)).toEqual([]);
      expect(freeIntervals(1000, [span(0, 981)], 20, 0)).toEqual([]);
    });

    it('is a one-pixel interval when one pixel wider', () => {
      expect(freeIntervals(1000, [span(21, 1000)], 20, 0)).toEqual([
        interval(10, 11),
      ]);
      expect(freeIntervals(1000, [span(0, 979)], 20, 0)).toEqual([
        interval(989, 990),
      ]);
    });
  });

  describe('the floor itself', () => {
    it('is one allowed point when exactly as wide as the footprint', () => {
      expect(freeIntervals(20, [], 20, 0)).toEqual([interval(10, 10)]);
    });

    it('has no room when narrower than the footprint', () => {
      expect(freeIntervals(19, [], 20, 0)).toEqual([]);
    });

    it('has no room when the margins do not fit', () => {
      expect(freeIntervals(29, [], 20, 5)).toEqual([]);
      expect(freeIntervals(30, [], 20, 5)).toEqual([interval(15, 15)]);
    });

    it('has no room when its width is zero', () => {
      expect(freeIntervals(0, [], 20, 0)).toEqual([]);
      expect(freeIntervals(0, [], 0, 0)).toEqual([]);
    });

    it('has no room when its width is negative', () => {
      expect(freeIntervals(-100, [], 20, 0)).toEqual([]);
      expect(freeIntervals(-100, [span(-300, -200)], 0, 0)).toEqual([]);
    });

    it('has no room when its width is not a finite number', () => {
      expect(freeIntervals(Number.NaN, [], 20, 0)).toEqual([]);
      expect(freeIntervals(Infinity, [], 20, 0)).toEqual([]);
    });
  });

  describe('unusual inputs', () => {
    it('allows fractions and does not round them', () => {
      expect(freeIntervals(100.5, [span(40.25, 60.75)], 9, 0.5)).toEqual([
        interval(5, 35.25),
        interval(65.75, 95.5),
      ]);
    });

    it('ignores empty and inverted spans', () => {
      expect(
        freeIntervals(1000, [span(500, 500), span(700, 600)], 20, 0),
      ).toEqual([interval(10, 990)]);
    });

    it('ignores a span with an edge that is not a number', () => {
      expect(
        freeIntervals(
          1000,
          [span(Number.NaN, 600), span(400, Number.NaN)],
          20,
          0,
        ),
      ).toEqual([interval(10, 990)]);
    });

    it('accepts spans with infinite edges', () => {
      expect(freeIntervals(1000, [span(-Infinity, 100)], 20, 0)).toEqual([
        interval(110, 990),
      ]);
      expect(freeIntervals(1000, [span(900, Infinity)], 20, 0)).toEqual([
        interval(10, 890),
      ]);
      expect(freeIntervals(1000, [span(-Infinity, Infinity)], 20, 0)).toEqual(
        [],
      );
    });

    it('treats a negative margin as zero', () => {
      expect(freeIntervals(1000, [span(400, 600)], 20, -5)).toEqual(
        freeIntervals(1000, [span(400, 600)], 20, 0),
      );
    });

    it('has no room for a footprint or margin that is not usable', () => {
      expect(freeIntervals(1000, [], -1, 0)).toEqual([]);
      expect(freeIntervals(1000, [], Number.NaN, 0)).toEqual([]);
      expect(freeIntervals(1000, [], Infinity, 0)).toEqual([]);
      expect(freeIntervals(1000, [], 20, Number.NaN)).toEqual([]);
      expect(freeIntervals(1000, [], 20, Infinity)).toEqual([]);
    });

    it('accepts a footprint of zero width', () => {
      expect(freeIntervals(1000, [span(400, 600)], 0, 0)).toEqual([
        interval(0, 400),
        interval(600, 1000),
      ]);
    });

    it('treats a margin of negative infinity as zero', () => {
      expect(freeIntervals(1000, [], 20, -Infinity)).toEqual([
        interval(10, 990),
      ]);
      expect(freeIntervals(1000, [span(400, 600)], 20, -Infinity)).toEqual(
        freeIntervals(1000, [span(400, 600)], 20, 0),
      );
    });

    it('orders spans that both start at negative infinity', () => {
      const spans = [
        span(-Infinity, 100),
        span(-Infinity, 300),
        span(500, 600),
      ];
      const expected = [interval(310, 490), interval(610, 990)];
      expect(freeIntervals(1000, spans, 20, 0)).toEqual(expected);
      expect(freeIntervals(1000, [...spans].reverse(), 20, 0)).toEqual(
        expected,
      );
    });
  });

  describe('a span with its own margin', () => {
    const own = (start: number, end: number, margin: number): BlockedSpan => ({
      start,
      end,
      margin,
    });

    it('adds it to the shared margin on both of its sides', () => {
      expect(freeIntervals(1000, [own(400, 600, 6)], 20, 5)).toEqual([
        interval(15, 379),
        interval(621, 985),
      ]);
    });

    it('keeps it to that span only', () => {
      expect(
        freeIntervals(1000, [own(200, 300, 6), span(600, 700)], 20, 0),
      ).toEqual([interval(10, 184), interval(316, 590), interval(710, 990)]);
    });

    it('does not apply it at the floor ends', () => {
      expect(freeIntervals(1000, [own(-50, 0, 6)], 20, 0)).toEqual([
        interval(16, 990),
      ]);
      expect(freeIntervals(1000, [own(-50, -6, 6)], 20, 0)).toEqual([
        interval(10, 990),
      ]);
    });

    it('needs a gap that fits it', () => {
      const gap = (width: number) =>
        freeIntervals(1000, [own(-10, 400, 3), span(400 + width, 1010)], 20, 0);
      expect(gap(22)).toEqual([]);
      expect(gap(23)).toEqual([interval(413, 413)]);
      expect(gap(24)).toEqual([interval(413, 414)]);
    });

    it('counts a negative or unusable one as zero', () => {
      const plain = freeIntervals(1000, [span(400, 600)], 20, 5);
      expect(freeIntervals(1000, [own(400, 600, -6)], 20, 5)).toEqual(plain);
      expect(freeIntervals(1000, [own(400, 600, -Infinity)], 20, 5)).toEqual(
        plain,
      );
      expect(freeIntervals(1000, [own(400, 600, Number.NaN)], 20, 5)).toEqual(
        plain,
      );
    });

    it('blocks everything when it is infinite', () => {
      expect(freeIntervals(1000, [own(400, 600, Infinity)], 20, 0)).toEqual([]);
    });

    it('does not make an empty or inverted span block anything', () => {
      expect(
        freeIntervals(1000, [own(500, 500, 50), own(700, 600, 50)], 20, 0),
      ).toEqual([interval(10, 990)]);
    });
  });
});

describe('nearestFree', () => {
  const two = [interval(10, 100), interval(200, 300)];

  it('reports no room when there are no intervals', () => {
    expect(nearestFree(50, [])).toEqual({ kind: 'no-room' });
  });

  it('returns x itself when it is inside an interval', () => {
    expect(nearestFree(50, two)).toEqual({ kind: 'free', x: 50 });
    expect(nearestFree(250.5, two)).toEqual({ kind: 'free', x: 250.5 });
  });

  it('counts both ends of an interval as allowed', () => {
    expect(nearestFree(10, two)).toEqual({ kind: 'free', x: 10 });
    expect(nearestFree(100, two)).toEqual({ kind: 'free', x: 100 });
    expect(nearestFree(200, two)).toEqual({ kind: 'free', x: 200 });
    expect(nearestFree(300, two)).toEqual({ kind: 'free', x: 300 });
  });

  it('moves to the end just passed', () => {
    expect(nearestFree(101, two)).toEqual({ kind: 'free', x: 100 });
    expect(nearestFree(199, two)).toEqual({ kind: 'free', x: 200 });
    expect(nearestFree(9, two)).toEqual({ kind: 'free', x: 10 });
    expect(nearestFree(301, two)).toEqual({ kind: 'free', x: 300 });
  });

  it('picks the closer of two intervals', () => {
    expect(nearestFree(149, two)).toEqual({ kind: 'free', x: 100 });
    expect(nearestFree(151, two)).toEqual({ kind: 'free', x: 200 });
  });

  it('goes left when two intervals are equally far', () => {
    expect(nearestFree(150, two)).toEqual({ kind: 'free', x: 100 });
  });

  it('goes left on a tie whatever the order of the intervals', () => {
    expect(nearestFree(150, [...two].reverse())).toEqual({
      kind: 'free',
      x: 100,
    });
  });

  it('clamps a position far outside to the outermost allowed point', () => {
    expect(nearestFree(-1e9, two)).toEqual({ kind: 'free', x: 10 });
    expect(nearestFree(1e9, two)).toEqual({ kind: 'free', x: 300 });
    expect(nearestFree(-Infinity, two)).toEqual({ kind: 'free', x: 10 });
    expect(nearestFree(Infinity, two)).toEqual({ kind: 'free', x: 300 });
  });

  it('works with a single-point interval', () => {
    const point = [interval(410, 410)];
    expect(nearestFree(410, point)).toEqual({ kind: 'free', x: 410 });
    expect(nearestFree(0, point)).toEqual({ kind: 'free', x: 410 });
    expect(nearestFree(900, point)).toEqual({ kind: 'free', x: 410 });
  });

  it('reports no room for a position that is not a number', () => {
    expect(nearestFree(Number.NaN, two)).toEqual({ kind: 'no-room' });
    expect(nearestFree(Number.NaN, [])).toEqual({ kind: 'no-room' });
  });

  it('skips an interval with an end that is not a number', () => {
    const broken = [interval(Number.NaN, 40), interval(60, Number.NaN), ...two];
    expect(nearestFree(50, broken)).toEqual({ kind: 'free', x: 50 });
    expect(nearestFree(150, broken)).toEqual({ kind: 'free', x: 100 });
    expect(nearestFree(50, [interval(Number.NaN, 40)])).toEqual({
      kind: 'no-room',
    });
  });
});

describe('intervalAt', () => {
  const two = [interval(10, 100), interval(200, 300)];

  it('returns the interval around a position', () => {
    expect(intervalAt(50, two)).toEqual(interval(10, 100));
    expect(intervalAt(250.5, two)).toEqual(interval(200, 300));
  });

  it('counts both ends as inside', () => {
    expect(intervalAt(10, two)).toEqual(interval(10, 100));
    expect(intervalAt(100, two)).toEqual(interval(10, 100));
    expect(intervalAt(200, two)).toEqual(interval(200, 300));
    expect(intervalAt(300, two)).toEqual(interval(200, 300));
  });

  it('returns nothing on blocked ground', () => {
    expect(intervalAt(9, two)).toBeUndefined();
    expect(intervalAt(150, two)).toBeUndefined();
    expect(intervalAt(301, two)).toBeUndefined();
    expect(intervalAt(50, [])).toBeUndefined();
  });

  it('returns nothing for a position that is not a number', () => {
    expect(intervalAt(Number.NaN, two)).toBeUndefined();
  });

  it('finds a single-point interval only at its point', () => {
    const point = [interval(410, 410)];
    expect(intervalAt(410, point)).toEqual(interval(410, 410));
    expect(intervalAt(410.5, point)).toBeUndefined();
  });
});

describe('clipWalk', () => {
  const two = [interval(10, 100), interval(200, 300)];

  it('walks right to the target inside the interval', () => {
    expect(clipWalk(20, 80, two)).toEqual({
      x: 80,
      onFreeGround: true,
      clipped: false,
    });
  });

  it('walks left to the target inside the interval', () => {
    expect(clipWalk(280, 220, two)).toEqual({
      x: 220,
      onFreeGround: true,
      clipped: false,
    });
  });

  it('stops at the right end of its interval', () => {
    expect(clipWalk(20, 150, two)).toEqual({
      x: 100,
      onFreeGround: true,
      clipped: true,
    });
  });

  it('stops at the left end of its interval', () => {
    expect(clipWalk(250, 150, two)).toEqual({
      x: 200,
      onFreeGround: true,
      clipped: true,
    });
  });

  it('never crosses blocked ground to reach another interval', () => {
    expect(clipWalk(20, 250, two)).toEqual({
      x: 100,
      onFreeGround: true,
      clipped: true,
    });
    expect(clipWalk(250, 20, two)).toEqual({
      x: 200,
      onFreeGround: true,
      clipped: true,
    });
  });

  it('reaches a target that is exactly the interval end', () => {
    expect(clipWalk(20, 100, two)).toEqual({
      x: 100,
      onFreeGround: true,
      clipped: false,
    });
  });

  it('can start on an interval end', () => {
    expect(clipWalk(100, 50, two)).toEqual({
      x: 50,
      onFreeGround: true,
      clipped: false,
    });
    expect(clipWalk(100, 150, two)).toEqual({
      x: 100,
      onFreeGround: true,
      clipped: true,
    });
  });

  it('stays put when starting on blocked ground', () => {
    expect(clipWalk(150, 250, two)).toEqual({
      x: 150,
      onFreeGround: false,
      clipped: true,
    });
    expect(clipWalk(-40, 50, two)).toEqual({
      x: -40,
      onFreeGround: false,
      clipped: true,
    });
  });

  it('stays put when there is no free ground at all', () => {
    expect(clipWalk(50, 80, [])).toEqual({
      x: 50,
      onFreeGround: false,
      clipped: true,
    });
  });

  it('handles a zero-length walk on free ground', () => {
    expect(clipWalk(50, 50, two)).toEqual({
      x: 50,
      onFreeGround: true,
      clipped: false,
    });
  });

  it('handles a zero-length walk on blocked ground', () => {
    expect(clipWalk(150, 150, two)).toEqual({
      x: 150,
      onFreeGround: false,
      clipped: false,
    });
  });

  it('cannot leave a single-point interval', () => {
    const point = [interval(410, 410)];
    expect(clipWalk(410, 500, point)).toEqual({
      x: 410,
      onFreeGround: true,
      clipped: true,
    });
    expect(clipWalk(410, 300, point)).toEqual({
      x: 410,
      onFreeGround: true,
      clipped: true,
    });
  });

  it('needs nearestFree first when a position drifted off an end', () => {
    const drifted = 100.00000000000001;
    expect(clipWalk(drifted, 50, two).onFreeGround).toBe(false);
    const settled = nearestFree(drifted, two);
    expect(settled).toEqual({ kind: 'free', x: 100 });
    expect(clipWalk(100, 50, two)).toEqual({
      x: 50,
      onFreeGround: true,
      clipped: false,
    });
  });

  it('stays put when the target is not a number', () => {
    expect(clipWalk(50, Number.NaN, two)).toEqual({
      x: 50,
      onFreeGround: true,
      clipped: true,
    });
  });
});

describe('random floors', () => {
  type Random = () => number;

  /** A tiny seeded generator (mulberry32), so every run sees the same cases. */
  function seeded(seed: number): Random {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  interface Floor {
    floorWidth: number;
    spans: BlockedSpan[];
    footprintWidth: number;
    margin: number;
  }

  interface Walk {
    from: number;
    to: number;
  }

  // Every generated input is a multiple of 1/8 px. Half a footprint is then a
  // multiple of 1/16 px, and so is every edge the module can produce. All of
  // these are exact in binary, so the checks compare without a tolerance, and
  // a 1/16 px grid sees every edge: a blocked stretch is at least 1/8 px wide
  // and always has a grid point strictly inside it.
  const STEP = 1 / 16;
  const PAD = 24;

  const whole = (random: Random, low: number, high: number) =>
    low + Math.floor(random() * (high - low + 1));
  const eighths = (random: Random, low: number, high: number) =>
    low + Math.floor(random() * ((high - low) * 8 + 1)) / 8;
  const atLeastZero = (value: number | undefined) => Math.max(0, value ?? 0);

  const makeSpan = (
    start: number,
    end: number,
    margin: number | undefined,
  ): BlockedSpan =>
    margin === undefined ? { start, end } : { start, end, margin };

  function ownMargin(random: Random): number | undefined {
    const roll = random();
    if (roll < 0.6) return undefined;
    if (roll < 0.7) return 0;
    if (roll < 0.8) return 0 - eighths(random, 0.125, 4);
    return eighths(random, 0.125, 6);
  }

  const floorMargin = (random: Random) =>
    random() < 0.2 ? 0 - eighths(random, 0.125, 5) : eighths(random, 0, 8);

  /** Spans thrown anywhere, as the first version of this test did. */
  function scatteredFloor(random: Random): Floor {
    const floorWidth = eighths(random, 0.125, 400);
    const spans: BlockedSpan[] = [];
    const count = whole(random, 0, 6);
    for (let i = 0; i < count; i += 1) {
      const start = eighths(random, -60, floorWidth + 40);
      spans.push(
        makeSpan(start, start + eighths(random, 0.125, 160), ownMargin(random)),
      );
    }
    return {
      floorWidth,
      spans,
      footprintWidth: eighths(random, 0, 60),
      margin: floorMargin(random),
    };
  }

  /**
   * Spans laid out left to right with chosen gaps, so the edge rules are hit
   * on purpose: gaps that fit exactly, miss by a pixel or an eighth, or have
   * a pixel or an eighth to spare, between spans and at both floor ends.
   */
  function laidOutFloor(random: Random, segments: number, size: number): Floor {
    const footprintWidth = eighths(random, 0, size);
    const margin = floorMargin(random);
    const needed = footprintWidth + 2 * Math.max(0, margin);
    const gap = (fit: number) => {
      const roll = random();
      if (roll < 0.3) return fit;
      if (roll < 0.42) return Math.max(0, fit - 1);
      if (roll < 0.5) return Math.max(0, fit - 0.125);
      if (roll < 0.62) return fit + 1;
      if (roll < 0.7) return fit + 0.125;
      return fit + eighths(random, 0, size * 2);
    };

    const spans: BlockedSpan[] = [];
    let cursor = 0;
    let owedToLeft = 0;
    for (let i = 0; i < segments; i += 1) {
      const own = ownMargin(random);
      let start: number;
      if (i === 0 && random() < 0.3) {
        start = 0 - eighths(random, 0, 30);
      } else {
        cursor += gap(needed + owedToLeft + atLeastZero(own));
        start = cursor;
      }
      cursor += eighths(random, 0.125, size);
      spans.push(makeSpan(start, cursor, own));
      owedToLeft = atLeastZero(own);
    }

    let floorWidth = cursor + gap(needed + owedToLeft);
    const last = spans.pop();
    if (last !== undefined) {
      if (random() < 0.3) {
        floorWidth = cursor;
        spans.push(
          makeSpan(last.start, cursor + eighths(random, 0, 30), last.margin),
        );
      } else {
        spans.push(last);
      }
    }
    return {
      floorWidth: Math.max(floorWidth, 0.125),
      spans,
      footprintWidth,
      margin,
    };
  }

  /** Zero-width and inverted spans, which must block nothing. */
  function addEmptySpans(random: Random, floor: Floor): void {
    const count = whole(random, 0, 3);
    for (let i = 0; i < count; i += 1) {
      const at = eighths(random, -10, floor.floorWidth + 10);
      const back = random() < 0.5 ? 0 : eighths(random, 0.125, 30);
      const margin = random() < 0.5 ? undefined : eighths(random, 0, 6);
      floor.spans.push(makeSpan(at, at - back, margin));
    }
  }

  function shuffle(random: Random, spans: BlockedSpan[]): void {
    for (let i = spans.length - 1; i > 0; i -= 1) {
      const j = whole(random, 0, i);
      const a = spans[i];
      const b = spans[j];
      if (a === undefined || b === undefined) continue;
      spans[i] = b;
      spans[j] = a;
    }
  }

  function randomFloor(random: Random, index: number): Floor {
    let floor: Floor;
    if (index % 4 === 0) floor = scatteredFloor(random);
    else if (index % 4 === 1)
      floor = laidOutFloor(random, whole(random, 0, 3), 40);
    else if (index % 4 === 2)
      floor = laidOutFloor(random, whole(random, 2, 6), 40);
    else if (index % 8 === 3)
      floor = laidOutFloor(random, whole(random, 20, 30), 10);
    else floor = laidOutFloor(random, whole(random, 0, 1), 40);
    addEmptySpans(random, floor);
    shuffle(random, floor.spans);
    return floor;
  }

  /** The definition, checked one position at a time. */
  function isClear(x: number, floor: Floor): boolean {
    const reach = floor.footprintWidth / 2 + Math.max(0, floor.margin);
    if (x - reach < 0 || x + reach > floor.floorWidth) return false;
    return floor.spans.every((s) => {
      if (s.end <= s.start) return true;
      const keep = reach + atLeastZero(s.margin);
      return x + keep <= s.start || x - keep >= s.end;
    });
  }

  /** One floor, with the answers worked out point by point on the grid. */
  class Case {
    readonly free: FreeInterval[];
    readonly clear: boolean[] = [];
    readonly clearXs: number[] = [];
    readonly expected: FreeInterval[] = [];
    readonly probes: number[] = [];
    readonly ties: number[] = [];
    readonly walks: Walk[] = [];

    constructor(
      readonly floor: Floor,
      random: Random,
    ) {
      this.free = freeIntervals(
        floor.floorWidth,
        floor.spans,
        floor.footprintWidth,
        floor.margin,
      );

      const points = Math.round((floor.floorWidth + 2 * PAD) / STEP);
      let runStart: number | undefined;
      for (let k = 0; k <= points; k += 1) {
        const x = k * STEP - PAD;
        const clear = isClear(x, floor);
        this.clear.push(clear);
        if (clear) {
          this.clearXs.push(x);
          runStart ??= x;
        } else if (runStart !== undefined) {
          this.expected.push({ min: runStart, max: x - STEP });
          runStart = undefined;
        }
      }

      const anywhere = () => eighths(random, -20, floor.floorWidth + 20);
      for (let i = 0; i < 3; i += 1) this.probes.push(anywhere());
      this.expected.forEach((current, index) => {
        const next = this.expected[index + 1];
        if (next !== undefined) this.ties.push((current.max + next.min) / 2);
      });

      for (let i = 0; i < 4; i += 1) {
        const start = anywhere();
        const landed = nearestFree(start, this.free);
        const from = i % 2 === 1 && landed.kind === 'free' ? landed.x : start;
        const to = random() < 0.1 ? from : anywhere();
        this.walks.push({ from, to });
      }
    }

    at(x: number): boolean {
      return this.clear[Math.round((x + PAD) / STEP)] ?? false;
    }

    nearest(x: number): NearestFreeResult {
      let best: number | undefined;
      for (const candidate of this.clearXs) {
        if (
          best === undefined ||
          Math.abs(candidate - x) < Math.abs(best - x)
        ) {
          best = candidate;
        }
      }
      return best === undefined
        ? { kind: 'no-room' }
        : { kind: 'free', x: best };
    }

    ground(x: number): FreeInterval | undefined {
      return this.at(x)
        ? this.expected.find((i) => x >= i.min && x <= i.max)
        : undefined;
    }

    walk({ from, to }: Walk): WalkClip {
      if (!this.at(from)) {
        return { x: from, onFreeGround: false, clipped: from !== to };
      }
      const stride = to > from ? STEP : -STEP;
      let x = from;
      while (x !== to && this.at(x + stride)) x += stride;
      return { x, onFreeGround: true, clipped: x !== to };
    }

    describe(extra: object = {}): string {
      return JSON.stringify({ ...this.floor, ...extra });
    }
  }

  const random = seeded(20261224);
  const cases: Case[] = [];
  for (let i = 0; i < 400; i += 1) {
    cases.push(new Case(randomFloor(random, i), random));
  }

  it('covers the cases where the edge rules live', () => {
    const count = (test: (c: Case) => boolean) => cases.filter(test).length;
    const sum = (of: (c: Case) => number) =>
      cases.reduce((total, c) => total + of(c), 0);
    const reach = (c: Case) =>
      c.floor.footprintWidth / 2 + Math.max(0, c.floor.margin);
    const point = (i: FreeInterval) => i.min === i.max;
    const fraction = (value: number) => !Number.isInteger(value);
    const walks = (test: (c: Case, w: Walk) => boolean) =>
      sum((c) => c.walks.filter((w) => test(c, w)).length);

    const seen = {
      noRoom: count((c) => c.expected.length === 0),
      oneInterval: count((c) => c.expected.length === 1),
      severalIntervals: count((c) => c.expected.length >= 2),
      singlePoints: sum((c) => c.expected.filter(point).length),
      singlePointAtRightEnd: count((c) => {
        const last = c.expected[c.expected.length - 1];
        return (
          last !== undefined &&
          point(last) &&
          last.max === c.floor.floorWidth - reach(c)
        );
      }),
      floorFitsExactly: count(
        (c) =>
          c.expected.length === 1 && reach(c) === c.floor.floorWidth - reach(c),
      ),
      manySpans: count((c) => c.floor.spans.length >= 20),
      emptySpans: sum(
        (c) => c.floor.spans.filter((s) => s.end <= s.start).length,
      ),
      spansWithOwnMargin: sum(
        (c) => c.floor.spans.filter((s) => atLeastZero(s.margin) > 0).length,
      ),
      negativeMargins: count((c) => c.floor.margin < 0),
      fractions: count(
        (c) =>
          fraction(c.floor.floorWidth) ||
          fraction(c.floor.footprintWidth) ||
          c.floor.spans.some((s) => fraction(s.start) || fraction(s.end)),
      ),
      ties: sum((c) => c.ties.length),
      walksOnFreeGround: walks((c, w) => c.at(w.from)),
      walksFromBlockedGround: walks((c, w) => !c.at(w.from) && w.from !== w.to),
      walksFromRightEnd: walks((c, w) => c.at(w.from) && !c.at(w.from + STEP)),
      walksFromLeftEnd: walks((c, w) => c.at(w.from) && !c.at(w.from - STEP)),
      walksClipped: walks((c, w) => c.at(w.from) && c.walk(w).clipped),
      walksCompleted: walks(
        (c, w) => c.at(w.from) && w.from !== w.to && !c.walk(w).clipped,
      ),
      walksOfNoLength: walks((_, w) => w.from === w.to),
    };

    // Floors of what this seed produces, so a change to the generator cannot
    // quietly empty out the cases the other tests rely on.
    const atLeast: typeof seen = {
      noRoom: 25,
      oneInterval: 60,
      severalIntervals: 100,
      singlePoints: 300,
      singlePointAtRightEnd: 30,
      floorFitsExactly: 8,
      manySpans: 40,
      emptySpans: 300,
      spansWithOwnMargin: 350,
      negativeMargins: 35,
      fractions: 300,
      ties: 600,
      walksOnFreeGround: 400,
      walksFromBlockedGround: 300,
      walksFromRightEnd: 150,
      walksFromLeftEnd: 150,
      walksClipped: 300,
      walksCompleted: 60,
      walksOfNoLength: 80,
    };
    for (const key of Object.keys(seen) as (keyof typeof seen)[]) {
      expect(seen[key], key).toBeGreaterThanOrEqual(atLeast[key]);
    }
  });

  it('returns exactly the clear ground, sorted and without overlaps', () => {
    for (const c of cases) {
      expect(c.free, c.describe()).toEqual(c.expected);
    }
  });

  it('keeps the footprint clear at every point inside an interval and misses no clear point outside', () => {
    for (const c of cases) {
      const wrong: number[] = [];
      c.clear.forEach((clear, k) => {
        const x = k * STEP - PAD;
        if (c.free.some((i) => x >= i.min && x <= i.max) !== clear) {
          wrong.push(x);
        }
      });
      expect(wrong, c.describe()).toEqual([]);
      for (const { min, max } of c.free) {
        expect(isClear((min + max) / 2, c.floor), c.describe()).toBe(true);
        expect(isClear(min - STEP, c.floor), c.describe()).toBe(false);
        expect(isClear(max + STEP, c.floor), c.describe()).toBe(false);
      }
    }
  });

  it('finds the nearest clear position, leftmost on a tie, in any order', () => {
    for (const c of cases) {
      const reversed = [...c.free].reverse();
      for (const x of [...c.probes, ...c.ties]) {
        const expected = c.nearest(x);
        expect(nearestFree(x, c.free), c.describe({ x })).toEqual(expected);
        expect(nearestFree(x, reversed), c.describe({ x })).toEqual(expected);
      }
    }
  });

  it('sends an exact midpoint between two intervals to the left one', () => {
    for (const c of cases) {
      c.ties.forEach((x, index) => {
        const left = c.expected[index];
        expect(nearestFree(x, c.free), c.describe({ x })).toEqual({
          kind: 'free',
          x: left?.max,
        });
      });
    }
  });

  it('knows which interval a position stands in', () => {
    for (const c of cases) {
      for (const { from } of c.walks) {
        expect(intervalAt(from, c.free), c.describe({ from })).toEqual(
          c.ground(from),
        );
      }
      for (const { min, max } of c.expected) {
        expect(intervalAt(min, c.free), c.describe({ min })).toEqual({
          min,
          max,
        });
        expect(intervalAt(max, c.free), c.describe({ max })).toEqual({
          min,
          max,
        });
      }
    }
  });

  it('walks as far as the clear ground goes and no further', () => {
    for (const c of cases) {
      for (const walk of c.walks) {
        expect(clipWalk(walk.from, walk.to, c.free), c.describe(walk)).toEqual(
          c.walk(walk),
        );
      }
    }
  });
});
