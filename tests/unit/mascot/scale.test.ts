import { describe, expect, it } from 'vitest';

import {
  MAX_RATIO,
  MIN_RATIO,
  SIZE_MULTIPLES,
  resolveScale,
  type MascotSize,
} from '@/src/mascot/scale';

const SIZES: MascotSize[] = ['small', 'medium', 'large'];

describe('resolveScale', () => {
  it('is 2, 3 and 4 at a ratio of 1', () => {
    expect(resolveScale('small', 1)).toEqual({ deviceScale: 2, cssScale: 2 });
    expect(resolveScale('medium', 1)).toEqual({ deviceScale: 3, cssScale: 3 });
    expect(resolveScale('large', 1)).toEqual({ deviceScale: 4, cssScale: 4 });
  });

  it.each<[MascotSize, number, number]>([
    ['small', 1, 2],
    ['small', 1.25, 3],
    ['small', 1.5, 3],
    ['small', 1.75, 4],
    ['small', 2, 4],
    ['medium', 1, 3],
    ['medium', 1.25, 4],
    ['medium', 1.5, 5],
    ['medium', 1.75, 5],
    ['medium', 2, 6],
    ['large', 1, 4],
    ['large', 1.25, 5],
    ['large', 1.5, 6],
    ['large', 1.75, 7],
    ['large', 2, 8],
  ])('%s at ratio %d covers %d whole device pixels', (size, ratio, device) => {
    const scale = resolveScale(size, ratio);
    expect(Number.isInteger(scale.deviceScale)).toBe(true);
    expect(scale.deviceScale).toBe(device);
    expect(scale.cssScale).toBe(device / ratio);
  });

  it('stays within half a device pixel of the size asked for', () => {
    for (const size of SIZES) {
      for (const ratio of [1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
        const { deviceScale } = resolveScale(size, ratio);
        expect(
          Math.abs(deviceScale - SIZE_MULTIPLES[size] * ratio),
        ).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('never goes below one device pixel when zoomed far out', () => {
    expect(resolveScale('small', 0.2)).toEqual({ deviceScale: 1, cssScale: 5 });
  });

  it.each([0, -1, Number.NaN, Infinity])(
    'treats a ratio of %d as 1',
    (ratio) => {
      expect(resolveScale('medium', ratio)).toEqual({
        deviceScale: 3,
        cssScale: 3,
      });
    },
  );

  it.each([0, -1, -0, Number.NaN, Infinity, -Infinity])(
    'gives finite, positive results for a ratio of %d',
    (ratio) => {
      for (const size of SIZES) {
        expect(resolveScale(size, ratio)).toEqual(resolveScale(size, 1));
      }
    },
  );

  it('pulls ratios no real screen has to the nearest sane one', () => {
    for (const size of SIZES) {
      for (const ratio of [Number.MIN_VALUE, 1e-300, 1e-9, MIN_RATIO / 2]) {
        expect(resolveScale(size, ratio)).toEqual(
          resolveScale(size, MIN_RATIO),
        );
      }
      for (const ratio of [MAX_RATIO * 2, 1e9, Number.MAX_VALUE]) {
        expect(resolveScale(size, ratio)).toEqual(
          resolveScale(size, MAX_RATIO),
        );
      }
    }
    expect(resolveScale('medium', Number.MIN_VALUE)).toEqual({
      deviceScale: 1,
      cssScale: 1 / MIN_RATIO,
    });
    expect(resolveScale('medium', Number.MAX_VALUE)).toEqual({
      deviceScale: 3 * MAX_RATIO,
      cssScale: 3,
    });
  });

  it('treats a size it does not know as medium', () => {
    for (const size of ['huge', '', '__proto__', 'constructor', 'toString']) {
      expect(resolveScale(size as MascotSize, 1.25)).toEqual(
        resolveScale('medium', 1.25),
      );
    }
    expect(resolveScale(undefined as unknown as MascotSize, 2)).toEqual({
      deviceScale: 6,
      cssScale: 3,
    });
  });

  it('lets the sizes share a scale when zoomed far out', () => {
    const at = (ratio: number): number[] =>
      SIZES.map((size) => resolveScale(size, ratio).deviceScale);
    expect(at(0.25)).toEqual([1, 1, 1]);
    expect(at(1 / 3)).toEqual([1, 1, 1]);
    expect(at(0.5)).toEqual([1, 2, 2]);
    expect(at(0.75)).toEqual([2, 2, 3]);
    expect(at(0.9)).toEqual([2, 3, 4]);
  });

  it('always keeps the sizes in order and the results whole and finite', () => {
    const ratios = [Number.MIN_VALUE, 0.01, MIN_RATIO, MAX_RATIO, 1e6];
    for (let ratio = 0.1; ratio <= 5; ratio += 0.01) ratios.push(ratio);
    for (const ratio of ratios) {
      const scales = SIZES.map((size) => resolveScale(size, ratio));
      for (const { deviceScale, cssScale } of scales) {
        expect(Number.isInteger(deviceScale)).toBe(true);
        expect(deviceScale).toBeGreaterThanOrEqual(1);
        expect(Number.isFinite(cssScale)).toBe(true);
        expect(cssScale).toBeGreaterThan(0);
      }
      const [small, medium, large] = scales.map((scale) => scale.deviceScale);
      expect(small).toBeLessThanOrEqual(medium ?? 0);
      expect(medium).toBeLessThanOrEqual(large ?? 0);
    }
  });

  it('shows why callers read deviceScale and never multiply back', () => {
    const { deviceScale, cssScale } = resolveScale('small', 1.4);
    expect(deviceScale).toBe(3);
    expect(cssScale * 1.4).not.toBe(3);
    expect(cssScale * 1.4).toBeCloseTo(3, 10);
  });
});
