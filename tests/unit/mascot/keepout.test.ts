import { describe, expect, it } from 'vitest';

import {
  type BlockedSpan,
  type FreeInterval,
  clipWalk,
  freeIntervals,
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

  it('resolves a position that is not a number to the leftmost point', () => {
    expect(nearestFree(Number.NaN, two)).toEqual({ kind: 'free', x: 10 });
    expect(nearestFree(Number.NaN, [...two].reverse())).toEqual({
      kind: 'free',
      x: 10,
    });
    expect(nearestFree(Number.NaN, [])).toEqual({ kind: 'no-room' });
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

  it('stays put when the target is not a number', () => {
    expect(clipWalk(50, Number.NaN, two)).toEqual({
      x: 50,
      onFreeGround: true,
      clipped: true,
    });
  });
});

describe('random floors', () => {
  /** A tiny seeded generator (mulberry32), so every run sees the same cases. */
  function seeded(seed: number): () => number {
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

  // Whole-pixel inputs keep every edge on a half-pixel grid, where the sums
  // are exact, so the checks below can compare without a tolerance.
  const STEP = 0.5;

  function randomFloor(random: () => number): Floor {
    const whole = (low: number, high: number) =>
      low + Math.floor(random() * (high - low + 1));
    const floorWidth = whole(1, 400);
    const spans: BlockedSpan[] = [];
    const count = whole(0, 6);
    for (let i = 0; i < count; i += 1) {
      const start = whole(-60, floorWidth + 40);
      spans.push(span(start, start + whole(1, 160)));
    }
    return {
      floorWidth,
      spans,
      footprintWidth: whole(0, 60),
      margin: whole(0, 8),
    };
  }

  /** The definition, checked one position at a time. */
  function isClear(x: number, floor: Floor): boolean {
    const left = x - floor.footprintWidth / 2 - floor.margin;
    const right = x + floor.footprintWidth / 2 + floor.margin;
    if (left < 0 || right > floor.floorWidth) return false;
    return floor.spans.every((s) => right <= s.start || left >= s.end);
  }

  const inside = (x: number, intervals: readonly FreeInterval[]) =>
    intervals.some((i) => x >= i.min && x <= i.max);

  const floors: Floor[] = [];
  const random = seeded(20261224);
  for (let i = 0; i < 400; i += 1) floors.push(randomFloor(random));

  it('produces a useful mix of cases', () => {
    const counts = floors.map(
      (f) =>
        freeIntervals(f.floorWidth, f.spans, f.footprintWidth, f.margin).length,
    );
    expect(counts.filter((n) => n === 0).length).toBeGreaterThan(20);
    expect(counts.filter((n) => n === 1).length).toBeGreaterThan(20);
    expect(counts.filter((n) => n >= 2).length).toBeGreaterThan(20);
  });

  it('returns sorted intervals that never overlap', () => {
    for (const floor of floors) {
      const free = freeIntervals(
        floor.floorWidth,
        floor.spans,
        floor.footprintWidth,
        floor.margin,
      );
      free.forEach((current, index) => {
        expect(current.min).toBeLessThanOrEqual(current.max);
        const previous = free[index - 1];
        if (previous !== undefined) {
          expect(current.min).toBeGreaterThan(previous.max);
        }
      });
    }
  });

  it('allows exactly the positions that keep the footprint clear', () => {
    for (const floor of floors) {
      const free = freeIntervals(
        floor.floorWidth,
        floor.spans,
        floor.footprintWidth,
        floor.margin,
      );
      const mismatches: number[] = [];
      for (let x = -20; x <= floor.floorWidth + 20; x += STEP) {
        if (inside(x, free) !== isClear(x, floor)) mismatches.push(x);
      }
      expect(mismatches, JSON.stringify(floor)).toEqual([]);
    }
  });

  it('stops each interval exactly where the clear ground ends', () => {
    for (const floor of floors) {
      const free = freeIntervals(
        floor.floorWidth,
        floor.spans,
        floor.footprintWidth,
        floor.margin,
      );
      for (const { min, max } of free) {
        const context = JSON.stringify({ floor, min, max });
        expect(isClear(min, floor), context).toBe(true);
        expect(isClear(max, floor), context).toBe(true);
        expect(isClear((min + max) / 2, floor), context).toBe(true);
        expect(isClear(min - STEP, floor), context).toBe(false);
        expect(isClear(max + STEP, floor), context).toBe(false);
      }
    }
  });

  it('finds the nearest clear position, leftmost on a tie', () => {
    const pick = seeded(7);
    for (const floor of floors) {
      const free = freeIntervals(
        floor.floorWidth,
        floor.spans,
        floor.footprintWidth,
        floor.margin,
      );
      const x = Math.floor(pick() * (floor.floorWidth + 80)) - 40;

      let expected: number | undefined;
      for (let c = -20; c <= floor.floorWidth + 20; c += STEP) {
        if (!isClear(c, floor)) continue;
        if (
          expected === undefined ||
          Math.abs(c - x) < Math.abs(expected - x)
        ) {
          expected = c;
        }
      }

      expect(nearestFree(x, free), JSON.stringify({ floor, x })).toEqual(
        expected === undefined
          ? { kind: 'no-room' }
          : { kind: 'free', x: expected },
      );
    }
  });

  it('never walks onto blocked ground', () => {
    const pick = seeded(11);
    for (const floor of floors) {
      const free = freeIntervals(
        floor.floorWidth,
        floor.spans,
        floor.footprintWidth,
        floor.margin,
      );
      const from = Math.floor(pick() * (floor.floorWidth + 80)) - 40;
      const to = Math.floor(pick() * (floor.floorWidth + 80)) - 40;
      const walk = clipWalk(from, to, free);
      const context = JSON.stringify({ floor, from, to });

      expect(walk.onFreeGround, context).toBe(isClear(from, floor));
      if (!walk.onFreeGround) {
        expect(walk.x, context).toBe(from);
        continue;
      }
      const low = Math.min(from, walk.x);
      const high = Math.max(from, walk.x);
      expect(high, context).toBeLessThanOrEqual(Math.max(from, to));
      expect(low, context).toBeGreaterThanOrEqual(Math.min(from, to));
      for (let x = low; x <= high; x += STEP) {
        expect(isClear(x, floor), context).toBe(true);
      }
      if (walk.clipped) {
        const beyond = walk.x + (to > from ? STEP : -STEP);
        expect(isClear(beyond, floor), context).toBe(false);
      } else {
        expect(walk.x, context).toBe(to);
      }
    }
  });
});
