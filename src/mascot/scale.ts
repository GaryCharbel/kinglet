/**
 * Sprite scale. Pixel art only looks right when one art pixel covers a whole
 * number of screen pixels, and "screen pixels" means device pixels: at a
 * display scale of 125% a literal 3x would be 3.75 device pixels and rows
 * would come out uneven.
 */

export type MascotSize = 'small' | 'medium' | 'large';

/** Art-pixel multiple of each size at a device pixel ratio of 1. */
export const SIZE_MULTIPLES: Readonly<Record<MascotSize, number>> =
  Object.freeze({ small: 2, medium: 3, large: 4 });

/** The size used when the one asked for is not a known size. */
export const DEFAULT_SIZE: MascotSize = 'medium';

/**
 * Device pixel ratios outside this range do not come from a real screen and
 * zoom level; they are pulled to the nearest end so the result stays sane.
 */
export const MIN_RATIO = 0.05;
export const MAX_RATIO = 64;

export interface ResolvedScale {
  /**
   * Whole device pixels covered by one art pixel. This is the number to rely
   * on: it is always a whole number of at least 1.
   */
  readonly deviceScale: number;
  /**
   * The CSS scale to apply to the sprite: `deviceScale / devicePixelRatio`.
   * Apply it; never multiply it back by the ratio to test for a whole number,
   * because that round trip is not exact in floating point (3 / 1.4 × 1.4
   * is not 3). Read `deviceScale` instead.
   */
  readonly cssScale: number;
}

/**
 * The scale for a size on this screen: the nearest whole number of device
 * pixels per art pixel (never less than 1), and the CSS scale that produces
 * it. Recompute when the ratio changes (zoom, or a move to another monitor).
 *
 * Both results are always finite and positive:
 * - a ratio that is zero, negative or not a finite number is treated as 1;
 * - a ratio outside `MIN_RATIO`..`MAX_RATIO` is pulled to the nearest end;
 * - a size that is not one of the three is treated as `DEFAULT_SIZE`.
 *
 * A larger size never gets a smaller scale than a smaller one, but when the
 * page is zoomed far out the sizes can share one: at a ratio of 0.25 all
 * three are 1 device pixel.
 */
export function resolveScale(
  size: MascotSize,
  devicePixelRatio: number,
): ResolvedScale {
  const multiple = Object.hasOwn(SIZE_MULTIPLES, size)
    ? SIZE_MULTIPLES[size]
    : SIZE_MULTIPLES[DEFAULT_SIZE];
  const ratio =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
      ? Math.min(MAX_RATIO, Math.max(MIN_RATIO, devicePixelRatio))
      : 1;
  const deviceScale = Math.max(1, Math.round(multiple * ratio));
  return { deviceScale, cssScale: deviceScale / ratio };
}
