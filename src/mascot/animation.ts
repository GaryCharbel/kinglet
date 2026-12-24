/**
 * The animation clock: pure functions from "this animation, this long after
 * it started" to "this frame". No timers and no drawing live here; the engine
 * owns those and asks these functions what to show and when to look again.
 *
 * How the engine is expected to use them:
 * - It stops an animation when `finished` is reported, and on nothing else.
 *   `frameClock` only chooses the driver for the frame being shown.
 * - When the scheduler timer wakes it, it calls `timerStep` once: that gives
 *   the frame to show, the driver for it and, for a slow frame, how long the
 *   timer should wait next.
 * - While the driver is `fast`, it steps on animation frames with `frameAt`,
 *   and may use `nextChange` to know when the picture changes. `nextChange`
 *   is not a timer delay. A burst that `timerStep` started a moment early
 *   should read its first frames at `snapToBoundary(elapsed)` as well, so it
 *   does not flash the frame before the one it was started for.
 */
import { SLOW_FRAME_MIN_MS, type Sheet, type SheetAnimation } from './sheet';

/**
 * Timers may fire a little before the time asked for (clock rounding, timer
 * coalescing). A wake-up closer than this to a frame boundary is treated as
 * having arrived on it, so the frame that is about to start is shown now
 * instead of the timer being sent round for another second.
 */
export const EARLY_WAKE_TOLERANCE_MS = 4;

export interface PlaybackOptions {
  /**
   * Play the row backwards, last frame first (stand up is sit down reversed).
   * Frame numbers in the results are still columns of the sheet.
   */
  readonly reversed?: boolean;
}

export interface FrameState {
  /** Column of the sheet row to show. */
  readonly frame: number;
  /** True once a one-shot or counted animation has played to its end. */
  readonly finished: boolean;
}

export type ClockClass = 'fast' | 'slow';

export interface TimerStep extends FrameState {
  /** The driver for the frame to show: the timer or the frame loop. */
  readonly clock: ClockClass;
  /**
   * Milliseconds for the timer to wait before the next `timerStep`; a whole
   * number of at least `SLOW_FRAME_MIN_MS`. `null` when the timer has nothing
   * to wait for: the animation finished, it loops on one frame, or the frame
   * is `fast` and the frame loop takes over.
   */
  readonly delay: number | null;
}

export interface ResolvedAnimation {
  readonly animation: SheetAnimation;
  readonly reversed: boolean;
}

const playsOf = (animation: SheetAnimation): number =>
  animation.play === 'loop'
    ? Infinity
    : animation.play === 'once'
      ? 1
      : animation.play;

const cycleOf = (animation: SheetAnimation): number =>
  animation.frames.reduce((sum, duration) => sum + duration, 0);

interface Position {
  /** The time used: the one given, made safe (see `locate`). */
  readonly elapsed: number;
  /** Sheet column being shown. */
  readonly frame: number;
  /** Milliseconds until this frame ends; 0 when finished. */
  readonly remaining: number;
  /** The time at which this frame ends, as elapsed milliseconds. */
  readonly boundary: number;
  readonly finished: boolean;
}

function locate(
  animation: SheetAnimation,
  elapsedMs: number,
  reversed: boolean,
): Position {
  const count = animation.frames.length;
  const column = (step: number): number => (reversed ? count - 1 - step : step);
  const cycle = cycleOf(animation);
  const plays = playsOf(animation);
  const loops = plays === Infinity;

  // Time that has not started yet, or is not a number, counts as the start.
  // Endless time ends a one-shot; a loop has no end, so there it counts as
  // the start as well. A loop is never reported as finished.
  let elapsed = elapsedMs > 0 ? elapsedMs : 0;
  if (elapsed === Infinity && loops) elapsed = 0;
  if (!loops && elapsed >= cycle * plays) {
    return {
      elapsed,
      frame: column(count - 1),
      remaining: 0,
      boundary: cycle * plays,
      finished: true,
    };
  }

  // A frame starts exactly on its boundary: at the instant one frame's time
  // is used up, the next one is showing.
  const into = elapsed % cycle;
  // Durations are whole milliseconds, so the start of the cycle is a whole
  // number and boundaries are exact.
  const cycleStart = Math.round(elapsed - into);
  let end = 0;
  for (let step = 0; step < count; step += 1) {
    end += animation.frames[column(step)] ?? 0;
    if (into < end) {
      return {
        elapsed,
        frame: column(step),
        remaining: end - into,
        boundary: cycleStart + end,
        finished: false,
      };
    }
  }
  // Only reachable through rounding at the very end of a cycle.
  return {
    elapsed,
    frame: column(count - 1),
    remaining: 0,
    boundary: cycleStart + cycle,
    finished: false,
  };
}

/**
 * The frame to show `elapsedMs` after the animation started.
 *
 * A looping animation never finishes, whatever the time given. `once`
 * finishes after one pass and a repeat count after that many passes; a
 * finished animation stays on the last frame it played (the first column
 * when reversed). `finished` is the only signal that an animation is over.
 *
 * A time that is negative or not a number counts as 0.
 */
export function frameAt(
  animation: SheetAnimation,
  elapsedMs: number,
  options: PlaybackOptions = {},
): FrameState {
  const { frame, finished } = locate(
    animation,
    elapsedMs,
    options.reversed === true,
  );
  return { frame, finished };
}

/**
 * Milliseconds from `elapsedMs` to the next frame boundary, or `null` when
 * the picture will never change: the animation has finished, or it loops on
 * one frame.
 *
 * This is a position in the animation, NOT a timer delay. Asked a little
 * late it is shorter than the frame (a 1200 ms frame woken 300 ms late gives
 * 900), and asked a hair early it can be a tiny fraction of a millisecond.
 * Use it inside a frame-loop burst; for the scheduler timer use `timerStep`.
 *
 * For a one-shot or counted animation the end of the last frame counts as a
 * boundary, so the value leads exactly to where `frameAt` starts reporting
 * `finished`.
 */
export function nextChange(
  animation: SheetAnimation,
  elapsedMs: number,
  options: PlaybackOptions = {},
): number | null {
  if (animation.play === 'loop' && animation.frames.length === 1) return null;
  const { remaining, finished } = locate(
    animation,
    elapsedMs,
    options.reversed === true,
  );
  return finished ? null : remaining;
}

/**
 * The time a timer wake-up should be taken to have happened at: `elapsedMs`
 * itself, or the coming frame boundary when that is less than
 * `EARLY_WAKE_TOLERANCE_MS` away. A wake-up a moment early therefore lands
 * on the frame it was aimed at. Times at or past the end of a one-shot, and
 * times further than the tolerance from a boundary, come back unchanged
 * (negative or non-numeric time as 0). The result is always a finite number:
 * endless time on a one-shot comes back as the animation's total length.
 */
export function snapToBoundary(
  animation: SheetAnimation,
  elapsedMs: number,
  options: PlaybackOptions = {},
): number {
  const { elapsed, remaining, boundary, finished } = locate(
    animation,
    elapsedMs,
    options.reversed === true,
  );
  // Past the end of a one-shot the time is kept, unless it is endless: then
  // the end itself is returned, so the result is always safe to calculate
  // with.
  if (finished) return Number.isFinite(elapsed) ? elapsed : boundary;
  return remaining < EARLY_WAKE_TOLERANCE_MS ? boundary : elapsed;
}

/**
 * How long the scheduler timer should wait before looking at this animation
 * again, for a frame that `frameClock` calls `slow`. `null` when nothing
 * will change (finished, or a one-frame loop).
 *
 * The result is a whole number of milliseconds and never less than
 * `SLOW_FRAME_MIN_MS`, whenever it is asked:
 * - On time, it is the time to the next frame boundary, rounded up.
 * - Late (the boundary is nearer than the minimum), it is raised to the
 *   minimum. That is a clamp, not a skip: the next wake-up lands up to a
 *   second after a boundary and shows whatever frame is current then. The
 *   delay after that aims at the following boundary again, so lateness does
 *   not build up.
 * - Early by less than `EARLY_WAKE_TOLERANCE_MS`, the wake-up counts as being
 *   on the boundary, and the result is the wait from now to the end of the
 *   frame that starts there: its length plus the moment still to go, so
 *   earliness is not carried from one wake-up into the next.
 *
 * The time used is `snapToBoundary(elapsedMs)`, so the frame to show for the
 * same wake-up must be read at that snapped time too, or the frame that is
 * just starting would never be drawn. `timerStep` does both and is the call
 * to use; this function is its arithmetic.
 *
 * On a `fast` frame the result is still at least the minimum, which would
 * hold that frame far too long: fast frames belong to the frame loop.
 */
export function timerDelay(
  animation: SheetAnimation,
  elapsedMs: number,
  options: PlaybackOptions = {},
): number | null {
  if (animation.play === 'loop' && animation.frames.length === 1) return null;
  const reversed = options.reversed === true;
  const real = locate(animation, elapsedMs, reversed).elapsed;
  const at = snapToBoundary(animation, elapsedMs, options);
  const { remaining, finished } = locate(animation, at, reversed);
  if (finished) return null;
  // The timer starts now, at the real time, not at the boundary the wake-up
  // was snapped to: the distance between the two is part of the wait.
  // Leaving it out would make every early wake-up a little earlier than the
  // last, until one fell outside the tolerance.
  return Math.max(SLOW_FRAME_MIN_MS, Math.ceil(remaining + (at - real)));
}

/**
 * One wake-up of the scheduler timer: the frame to show, the driver for it,
 * and the next timer delay when that driver is the timer.
 *
 * A wake-up up to `EARLY_WAKE_TOLERANCE_MS` before a boundary is taken as
 * being on it, so the frame it was aimed at is the one shown. With timers
 * that fire on time or that little early, no frame is passed over: a `slow`
 * animation shows every frame, and a `mixed` one hands every short frame to
 * the frame loop (`clock` is `fast`, `delay` is `null`). Only a timer that
 * fires late can miss a frame, and then the frame for the real elapsed time
 * is shown.
 */
export function timerStep(
  animation: SheetAnimation,
  elapsedMs: number,
  options: PlaybackOptions = {},
): TimerStep {
  const at = snapToBoundary(animation, elapsedMs, options);
  const state = frameAt(animation, at, options);
  const clock = frameClock(animation, state.frame);
  const delay =
    state.finished || clock === 'fast'
      ? null
      : // From the real time, so the snapped moment is counted in the wait.
        timerDelay(animation, elapsedMs, options);
  return { frame: state.frame, finished: state.finished, clock, delay };
}

/**
 * Which of the two animation classes drives this animation as a whole.
 *
 * - `slow`: every frame lasts at least `SLOW_FRAME_MIN_MS`, so the scheduler
 *   timer (never set under one second) can step it and no animation frames
 *   are requested.
 * - `fast`: it needs the frame loop.
 *
 * A `mixed` animation is `fast` here: at least one of its frames is too
 * short for the timer, so the timer alone can never play it. It must not sit
 * in the frame loop during its long frames, though; use `frameClock` to pick
 * the driver frame by frame.
 */
export function clockClass(animation: SheetAnimation): ClockClass {
  return animation.clock === 'slow' ? 'slow' : 'fast';
}

/**
 * Which class drives one frame. For `fast` and `slow` animations this is the
 * animation's own class for every frame. For a `mixed` animation each frame
 * is judged by its own length: a frame of at least `SLOW_FRAME_MIN_MS` is
 * `slow` (wait for it with the timer), a shorter one is `fast` (a frame-loop
 * burst). So the sitting pose is held by the timer and only its blink runs
 * on animation frames.
 *
 * This chooses a driver and nothing more. It says nothing about whether the
 * animation is over: only `finished` does.
 */
export function frameClock(
  animation: SheetAnimation,
  frame: number,
): ClockClass {
  if (animation.clock !== 'mixed') return clockClass(animation);
  const duration = animation.frames[frame];
  return duration !== undefined && duration >= SLOW_FRAME_MIN_MS
    ? 'slow'
    : 'fast';
}

/**
 * Looks an animation up by name, including the names rows go by when played
 * backwards (`stand` is `sit_down` reversed). Returns `undefined` for a name
 * the sheet does not have.
 */
export function findAnimation(
  sheet: Sheet,
  name: string,
): ResolvedAnimation | undefined {
  const direct = Object.hasOwn(sheet.animations, name)
    ? sheet.animations[name]
    : undefined;
  if (direct) return { animation: direct, reversed: false };
  const backwards = Object.values(sheet.animations).find(
    (animation) => animation.reversedAs === name,
  );
  return backwards ? { animation: backwards, reversed: true } : undefined;
}
