/**
 * Keep-out geometry. The mascot lives on one horizontal line (the floor), so
 * "never cover what the user is using" reduces to blocked spans along that
 * line plus a "no room" outcome. This module only does the arithmetic: it
 * knows nothing about the page and never finds the spans itself.
 *
 * Conventions, used by every function here:
 *
 * - Coordinates are CSS pixels along the floor, measured from the floor's
 *   left end (x = 0) to its right end (x = floorWidth). Fractions are allowed
 *   everywhere and nothing is rounded: results are exact sums and differences
 *   of the inputs. Snapping to device pixels is the renderer's job.
 * - The mascot's position is its anchor: the bottom centre of its footprint.
 *   The footprint covers [x - footprintWidth / 2, x + footprintWidth / 2].
 * - A free interval is closed: both `min` and `max` are allowed positions.
 *   An interval with `min === max` is a single allowed point (room to stand,
 *   no room to walk).
 * - Touching is not covering. The footprint, grown by the margin on both
 *   sides, may share an edge with a blocked span or with an end of the floor.
 *   A gap of exactly `footprintWidth + 2 * margin` is therefore free (as a
 *   single point) and anything narrower is not.
 */

/** A stretch of the floor the mascot must stay clear of. */
export interface BlockedSpan {
  /** Left edge. May be left of the floor (negative). */
  readonly start: number;
  /** Right edge. May be right of the floor (greater than its width). */
  readonly end: number;
}

/** A closed range of allowed anchor positions: `min <= x <= max`. */
export interface FreeInterval {
  readonly min: number;
  readonly max: number;
}

/** The outcome of looking for somewhere to stand. */
export type NearestFreeResult =
  { readonly kind: 'free'; readonly x: number } | { readonly kind: 'no-room' };

/** The outcome of clipping a walk to the ground the mascot stands on. */
export interface WalkClip {
  /** Where the walk ends. Equal to `fromX` when not on free ground. */
  readonly x: number;
  /** False when `fromX` is in no free interval; the walk then goes nowhere. */
  readonly onFreeGround: boolean;
  /** True when the walk ends short of `toX`. */
  readonly clipped: boolean;
}

/**
 * Where the anchor may be so that the footprint, grown by `margin` on both
 * sides, stays inside the floor and clear of every blocked span.
 *
 * The margin applies at the ends of the floor as well as next to spans.
 *
 * Spans may overlap, touch, nest, come in any order, reach beyond either end
 * of the floor or be wider than it. A span with `end <= start`, or with a
 * `NaN` edge, covers nothing and is ignored; infinite edges are fine.
 *
 * The result is sorted left to right and its intervals never overlap. It is
 * empty when there is no room at all, which includes a floor width that is
 * zero, negative or not finite, and a footprint width that is negative or
 * not finite. A negative margin counts as zero.
 */
export function freeIntervals(
  floorWidth: number,
  blockedSpans: readonly BlockedSpan[],
  footprintWidth: number,
  margin: number,
): FreeInterval[] {
  if (!Number.isFinite(floorWidth) || floorWidth <= 0) return [];
  if (!Number.isFinite(footprintWidth) || footprintWidth < 0) return [];
  if (!Number.isFinite(margin)) return [];

  // How far the grown footprint reaches to each side of the anchor.
  const reach = footprintWidth / 2 + Math.max(0, margin);
  const lowest = reach;
  const highest = floorWidth - reach;
  if (lowest > highest) return [];

  // Each span forbids the anchor strictly between these two points.
  const forbidden = blockedSpans
    .filter((span) => span.end > span.start)
    .map((span) => ({ from: span.start - reach, to: span.end + reach }))
    .sort((a, b) => a.from - b.from);

  const free: FreeInterval[] = [];
  let cursor = lowest;
  for (const { from, to } of forbidden) {
    if (cursor > highest) break;
    if (from >= cursor) {
      free.push({ min: cursor, max: Math.min(from, highest) });
    }
    cursor = Math.max(cursor, to);
  }
  if (cursor <= highest) free.push({ min: cursor, max: highest });
  return free;
}

/**
 * The allowed position nearest to `x`: `x` itself when it is already inside
 * an interval, otherwise the closest interval end.
 *
 * Ties go to the left: when two allowed positions are equally far from `x`,
 * the smaller one is returned.
 *
 * Returns `no-room` only when `intervals` is empty. The intervals do not
 * need to be sorted. An infinite `x` resolves to the outermost allowed
 * position on that side; a `NaN` `x` resolves to the leftmost one.
 */
export function nearestFree(
  x: number,
  intervals: readonly FreeInterval[],
): NearestFreeResult {
  // An infinite x is equally (infinitely) far from everything, so distance
  // cannot rank the candidates: take the outermost point on that side.
  const target = Number.isNaN(x) ? -Infinity : x;
  let best: number | undefined;
  let bestDistance = Infinity;
  for (const interval of intervals) {
    const candidate = Math.min(Math.max(target, interval.min), interval.max);
    const distance = Number.isFinite(target)
      ? Math.abs(candidate - target)
      : target > 0
        ? -candidate
        : candidate;
    if (
      best === undefined ||
      distance < bestDistance ||
      (distance === bestDistance && candidate < best)
    ) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best === undefined ? { kind: 'no-room' } : { kind: 'free', x: best };
}

/**
 * How far a walk from `fromX` toward `toX` can go without leaving the free
 * interval that contains `fromX`. The mascot never crosses blocked ground to
 * reach another interval.
 *
 * When `fromX` is in no interval the mascot is not on free ground: the
 * result is `fromX` unchanged with `onFreeGround` false, and the caller
 * should use `nearestFree` to decide where to go instead.
 */
export function clipWalk(
  fromX: number,
  toX: number,
  intervals: readonly FreeInterval[],
): WalkClip {
  const ground = intervals.find(
    (interval) => fromX >= interval.min && fromX <= interval.max,
  );
  if (ground === undefined) {
    return { x: fromX, onFreeGround: false, clipped: fromX !== toX };
  }
  const x = Number.isNaN(toX)
    ? fromX
    : Math.min(Math.max(toX, ground.min), ground.max);
  return { x, onFreeGround: true, clipped: x !== toX };
}
