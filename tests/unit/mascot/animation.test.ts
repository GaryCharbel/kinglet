import { describe, expect, it } from 'vitest';

import {
  EARLY_WAKE_TOLERANCE_MS,
  clockClass,
  findAnimation,
  frameAt,
  frameClock,
  nextChange,
  snapToBoundary,
  timerDelay,
  timerStep,
} from '@/src/mascot/animation';
import {
  SLOW_FRAME_MIN_MS,
  parseSheet,
  type Sheet,
  type SheetAnimation,
} from '@/src/mascot/sheet';

import { readSheetJson } from './assets';

const make = (patch: Partial<SheetAnimation> = {}): SheetAnimation => ({
  name: 'test',
  row: 0,
  frames: [100, 200, 300],
  play: 'loop',
  clock: 'fast',
  mirror: true,
  phase: 1,
  status: 'approved',
  ...patch,
});

const realSheet = (): Sheet => {
  const result = parseSheet(readSheetJson());
  if (!result.ok) throw new Error(result.errors.join('\n'));
  return result.sheet;
};

const reversed = { reversed: true };

describe('frameAt', () => {
  describe('looping', () => {
    const loop = make();

    it.each([
      [0, 0],
      [99, 0],
      [99.9, 0],
      [100, 1],
      [299, 1],
      [300, 2],
      [599, 2],
      [600, 0],
      [699, 0],
      [700, 1],
      [900, 2],
      [600 * 1000 + 100, 1],
    ])('at %d ms shows frame %d and never finishes', (elapsed, frame) => {
      expect(frameAt(loop, elapsed)).toEqual({ frame, finished: false });
    });

    it('treats time before the start as the start', () => {
      expect(frameAt(loop, -50)).toEqual({ frame: 0, finished: false });
      expect(frameAt(loop, Number.NaN)).toEqual({ frame: 0, finished: false });
    });

    it('stays on the only frame of a one-frame loop', () => {
      const still = make({ frames: [1000] });
      expect(frameAt(still, 0)).toEqual({ frame: 0, finished: false });
      expect(frameAt(still, 12_345)).toEqual({ frame: 0, finished: false });
    });
  });

  describe('one-shot', () => {
    const once = make({ play: 'once' });

    it.each([
      [0, 0, false],
      [99, 0, false],
      [100, 1, false],
      [299, 1, false],
      [300, 2, false],
      [599, 2, false],
      [599.5, 2, false],
      [600, 2, true],
      [601, 2, true],
      [10_000, 2, true],
    ])('at %d ms shows frame %d, finished %s', (elapsed, frame, finished) => {
      expect(frameAt(once, elapsed)).toEqual({ frame, finished });
    });
  });

  describe('repeat count', () => {
    const twice = make({ play: 2 });

    it.each([
      [0, 0, false],
      [599, 2, false],
      [600, 0, false],
      [699, 0, false],
      [700, 1, false],
      [900, 2, false],
      [1199, 2, false],
      [1200, 2, true],
      [5000, 2, true],
    ])('at %d ms shows frame %d, finished %s', (elapsed, frame, finished) => {
      expect(frameAt(twice, elapsed)).toEqual({ frame, finished });
    });

    it('plays a count of one exactly like a one-shot', () => {
      const one = make({ play: 1 });
      const once = make({ play: 'once' });
      for (const elapsed of [0, 100, 599, 600, 601]) {
        expect(frameAt(one, elapsed)).toEqual(frameAt(once, elapsed));
      }
    });
  });

  describe('reversed', () => {
    it.each([
      [0, 2, false],
      [299, 2, false],
      [300, 1, false],
      [499, 1, false],
      [500, 0, false],
      [599, 0, false],
      [600, 0, true],
      [900, 0, true],
    ])(
      'a one-shot at %d ms shows frame %d, finished %s',
      (elapsed, frame, finished) => {
        expect(frameAt(make({ play: 'once' }), elapsed, reversed)).toEqual({
          frame,
          finished,
        });
      },
    );

    it('loops backwards with each frame keeping its own duration', () => {
      const loop = make();
      expect(frameAt(loop, 299, reversed).frame).toBe(2);
      expect(frameAt(loop, 300, reversed).frame).toBe(1);
      expect(frameAt(loop, 500, reversed).frame).toBe(0);
      expect(frameAt(loop, 600, reversed)).toEqual({
        frame: 2,
        finished: false,
      });
    });

    it('repeats backwards and ends on the first column', () => {
      const twice = make({ play: 2 });
      expect(frameAt(twice, 600, reversed)).toEqual({
        frame: 2,
        finished: false,
      });
      expect(frameAt(twice, 1199, reversed)).toEqual({
        frame: 0,
        finished: false,
      });
      expect(frameAt(twice, 1200, reversed)).toEqual({
        frame: 0,
        finished: true,
      });
    });
  });
});

describe('nextChange', () => {
  it('counts down to the end of the current frame of a loop', () => {
    const loop = make();
    expect(nextChange(loop, 0)).toBe(100);
    expect(nextChange(loop, 40)).toBe(60);
    expect(nextChange(loop, 99)).toBe(1);
    expect(nextChange(loop, 100)).toBe(200);
    expect(nextChange(loop, 300)).toBe(300);
    expect(nextChange(loop, 599)).toBe(1);
    expect(nextChange(loop, 600)).toBe(100);
    expect(nextChange(loop, -20)).toBe(100);
  });

  it('lands exactly on the next frame', () => {
    const loop = make();
    for (const elapsed of [0, 40, 100, 250, 300, 599, 600, 1234]) {
      const wait = nextChange(loop, elapsed);
      expect(wait).not.toBeNull();
      const before = frameAt(loop, elapsed).frame;
      const after = frameAt(loop, elapsed + (wait ?? 0)).frame;
      expect(after).toBe((before + 1) % 3);
      expect(frameAt(loop, elapsed + (wait ?? 0) - 0.5).frame).toBe(before);
    }
  });

  it('wakes a one-shot at its end, then has nothing more', () => {
    const once = make({ play: 'once' });
    expect(nextChange(once, 0)).toBe(100);
    expect(nextChange(once, 300)).toBe(300);
    expect(nextChange(once, 599)).toBe(1);
    expect(nextChange(once, 600)).toBeNull();
    expect(nextChange(once, 9999)).toBeNull();
  });

  it('runs through every pass of a repeat count', () => {
    const twice = make({ play: 2 });
    expect(nextChange(twice, 599)).toBe(1);
    expect(nextChange(twice, 600)).toBe(100);
    expect(nextChange(twice, 1100)).toBe(100);
    expect(nextChange(twice, 1200)).toBeNull();
  });

  it('follows the reversed order', () => {
    const once = make({ play: 'once' });
    expect(nextChange(once, 0, reversed)).toBe(300);
    expect(nextChange(once, 300, reversed)).toBe(200);
    expect(nextChange(once, 550, reversed)).toBe(50);
    expect(nextChange(once, 600, reversed)).toBeNull();
  });

  it('has nothing to wait for in a one-frame loop', () => {
    expect(nextChange(make({ frames: [1000] }), 0)).toBeNull();
    expect(nextChange(make({ frames: [1000], play: 'once' }), 250)).toBe(750);
  });
});

describe('clockClass and frameClock', () => {
  it('follows the declared clock for fast and slow animations', () => {
    const fast = make();
    const slow = make({ frames: [1500, 1500], clock: 'slow' });
    expect(clockClass(fast)).toBe('fast');
    expect(clockClass(slow)).toBe('slow');
    expect(frameClock(fast, 0)).toBe('fast');
    expect(frameClock(slow, 1)).toBe('slow');
  });

  it('treats a mixed animation as fast overall and frame by frame by length', () => {
    const mixed = make({ frames: [4000, 120, 1000, 999], clock: 'mixed' });
    expect(clockClass(mixed)).toBe('fast');
    expect(frameClock(mixed, 0)).toBe('slow');
    expect(frameClock(mixed, 1)).toBe('fast');
    expect(frameClock(mixed, 2)).toBe('slow');
    expect(frameClock(mixed, 3)).toBe('fast');
    expect(frameClock(mixed, 9)).toBe('fast');
  });

  it('never calls an animation slow when it has a frame under a second', () => {
    for (const animation of Object.values(realSheet().animations)) {
      const quick = animation.frames.some((duration) => duration < 1000);
      expect(clockClass(animation), animation.name).toBe(
        quick ? 'fast' : 'slow',
      );
      animation.frames.forEach((duration, frame) => {
        if (frameClock(animation, frame) === 'slow') {
          expect(duration, animation.name).toBeGreaterThanOrEqual(1000);
        }
      });
    }
  });
});

describe('the real animations', () => {
  const sheet = realSheet();

  it('finds an animation by its own name', () => {
    expect(findAnimation(sheet, 'walk')).toEqual({
      animation: sheet.animations.walk,
      reversed: false,
    });
  });

  it('finds stand and wake as reversed rows', () => {
    expect(findAnimation(sheet, 'stand')).toEqual({
      animation: sheet.animations.sit_down,
      reversed: true,
    });
    expect(findAnimation(sheet, 'wake')).toEqual({
      animation: sheet.animations.fall_asleep,
      reversed: true,
    });
  });

  it('finds nothing for an unknown or inherited name', () => {
    expect(findAnimation(sheet, 'moonwalk')).toBeUndefined();
    expect(findAnimation(sheet, 'toString')).toBeUndefined();
  });

  it('stands up as sit down played backwards', () => {
    const stand = findAnimation(sheet, 'stand');
    if (!stand) throw new Error('stand is missing');
    expect(frameAt(stand.animation, 0, stand)).toEqual({
      frame: 1,
      finished: false,
    });
    expect(frameAt(stand.animation, 120, stand)).toEqual({
      frame: 0,
      finished: false,
    });
    expect(frameAt(stand.animation, 240, stand)).toEqual({
      frame: 0,
      finished: true,
    });
  });

  it('eats twice and then stops', () => {
    const eat = sheet.animations.eat;
    if (!eat) throw new Error('eat is missing');
    expect(frameAt(eat, 560)).toEqual({ frame: 0, finished: false });
    expect(frameAt(eat, 1119)).toEqual({ frame: 3, finished: false });
    expect(frameAt(eat, 1120)).toEqual({ frame: 3, finished: true });
  });

  it('holds the sitting pose on the timer and blinks on the frame loop', () => {
    const watch = sheet.animations.sit_watch;
    if (!watch) throw new Error('sit_watch is missing');
    expect(frameClock(watch, 0)).toBe('slow');
    expect(nextChange(watch, 0)).toBe(4000);
    expect(frameClock(watch, 1)).toBe('fast');
    expect(nextChange(watch, 4000)).toBe(120);
  });
});

describe('time that is not finite', () => {
  const loop = make();
  const once = make({ play: 'once' });
  const start = { frame: 0, finished: false };

  it.each([Infinity, -Infinity, Number.NaN])(
    'never reports a loop as finished at %d',
    (elapsed) => {
      expect(frameAt(loop, elapsed)).toEqual(start);
      expect(frameAt(loop, elapsed, reversed)).toEqual({
        frame: 2,
        finished: false,
      });
      expect(nextChange(loop, elapsed)).toBe(100);
      expect(timerDelay(loop, elapsed)).toBe(SLOW_FRAME_MIN_MS);
    },
  );

  it('starts a one-shot at the start for a time before any time', () => {
    expect(frameAt(once, -Infinity)).toEqual(start);
    expect(frameAt(once, Number.NaN)).toEqual(start);
  });

  it('ends a one-shot after endless time', () => {
    expect(frameAt(once, Infinity)).toEqual({ frame: 2, finished: true });
    expect(nextChange(once, Infinity)).toBeNull();
    expect(timerDelay(once, Infinity)).toBeNull();
  });
});

describe('timers', () => {
  const sheet = realSheet();
  const get = (name: string): SheetAnimation => {
    const animation = sheet.animations[name];
    if (!animation) throw new Error(`${name} is missing`);
    return animation;
  };
  const sleep = get('sleep');
  const watch = get('sit_watch');

  it('has a small tolerance for early wake-ups', () => {
    expect(EARLY_WAKE_TOLERANCE_MS).toBe(4);
  });

  describe('snapToBoundary', () => {
    it('moves a wake-up inside the tolerance onto the boundary', () => {
      expect(snapToBoundary(sleep, 1199.6)).toBe(1200);
      expect(snapToBoundary(sleep, 1200 - 1e-11)).toBe(1200);
      expect(snapToBoundary(sleep, 1196.5)).toBe(1200);
      expect(snapToBoundary(sleep, 3599)).toBe(3600);
      expect(snapToBoundary(sleep, 3600 * 7 + 2399)).toBe(3600 * 7 + 2400);
    });

    it('leaves every other time alone', () => {
      expect(snapToBoundary(sleep, 0)).toBe(0);
      expect(snapToBoundary(sleep, 1200)).toBe(1200);
      expect(snapToBoundary(sleep, 1196)).toBe(1196);
      expect(snapToBoundary(sleep, 1500.25)).toBe(1500.25);
      expect(snapToBoundary(get('look'), 2400)).toBe(2400);
      expect(snapToBoundary(get('look'), 9000)).toBe(9000);
    });

    it('snaps onto the end of a one-shot', () => {
      expect(snapToBoundary(get('look'), 2399)).toBe(2400);
      expect(frameAt(get('look'), snapToBoundary(get('look'), 2399))).toEqual({
        frame: 1,
        finished: true,
      });
    });

    it('treats time that is not usable as the start', () => {
      expect(snapToBoundary(sleep, -5)).toBe(0);
      expect(snapToBoundary(sleep, Number.NaN)).toBe(0);
      expect(snapToBoundary(sleep, Infinity)).toBe(0);
    });

    it('is always a finite number, also for endless time on a one-shot', () => {
      expect(snapToBoundary(get('look'), Infinity)).toBe(2400);
      expect(snapToBoundary(get('eat'), Infinity)).toBe(1120);
      expect(snapToBoundary(get('look'), Infinity, reversed)).toBe(2400);
      expect(snapToBoundary(get('look'), -Infinity)).toBe(0);
      expect(snapToBoundary(get('look'), Number.NaN)).toBe(0);
      expect(timerStep(get('look'), Infinity)).toEqual({
        frame: 1,
        finished: true,
        clock: 'slow',
        delay: null,
      });
      for (const animation of Object.values(sheet.animations)) {
        for (const elapsed of [Infinity, -Infinity, Number.NaN, 1e300]) {
          expect(
            Number.isFinite(snapToBoundary(animation, elapsed)),
            animation.name,
          ).toBe(true);
        }
      }
    });

    it('follows reversed playback', () => {
      const slow = make({ frames: [1000, 3000], play: 'once', clock: 'slow' });
      expect(snapToBoundary(slow, 2998, reversed)).toBe(3000);
      expect(snapToBoundary(slow, 998, reversed)).toBe(998);
    });
  });

  describe('timerDelay', () => {
    it('is the frame length when woken exactly on a boundary', () => {
      expect(timerDelay(sleep, 0)).toBe(1200);
      expect(timerDelay(sleep, 1200)).toBe(1200);
      expect(timerDelay(get('sulk'), 4000)).toBe(2000);
      expect(timerDelay(watch, 0)).toBe(4000);
    });

    it('never drops under a second after a late wake-up', () => {
      // 300 ms late into a 1200 ms frame: the boundary is 900 ms away.
      expect(nextChange(sleep, 1500)).toBe(900);
      expect(timerDelay(sleep, 1500)).toBe(1000);
      expect(timerDelay(sleep, 2390)).toBe(1000);
      expect(timerDelay(sleep, 2396)).toBe(1000);
    });

    it('waits for the frame that is starting after an early wake-up', () => {
      const early = 1200 - 1e-11;
      const sliver = nextChange(sleep, early);
      expect(sliver).toBeGreaterThan(0);
      expect(sliver).toBeLessThan(1e-9);
      // The moment still to go before the boundary is part of the wait.
      expect(timerDelay(sleep, early)).toBe(1201);
      expect(timerDelay(sleep, 1199.6)).toBe(1201);
      expect(timerDelay(sleep, 1196.01)).toBe(1204);
      expect(timerDelay(get('sulk'), 1997)).toBe(2003);
    });

    it('rounds a fractional wait up to whole milliseconds', () => {
      expect(timerDelay(get('sulk'), 0.25)).toBe(2000);
      expect(timerDelay(get('sulk'), 100.25)).toBe(1900);
    });

    it('has nothing to wait for once finished or on a one-frame loop', () => {
      expect(timerDelay(get('look'), 2400)).toBeNull();
      expect(timerDelay(get('look'), 2399)).toBeNull();
      expect(timerDelay(get('point'), 2500)).toBeNull();
      expect(timerDelay(make({ frames: [1500], clock: 'slow' }), 0)).toBeNull();
    });

    it('follows reversed playback', () => {
      const slow = make({ frames: [1000, 3000], play: 'once', clock: 'slow' });
      expect(timerDelay(slow, 0, reversed)).toBe(3000);
      expect(timerDelay(slow, 3000, reversed)).toBe(1000);
      expect(timerDelay(slow, 2999, reversed)).toBe(1001);
      expect(timerDelay(slow, 4000, reversed)).toBeNull();
    });
  });

  describe('timerStep', () => {
    it('shows a slow frame and says how long to wait', () => {
      expect(timerStep(sleep, 0)).toEqual({
        frame: 0,
        finished: false,
        clock: 'slow',
        delay: 1200,
      });
      expect(timerStep(sleep, 1500)).toEqual({
        frame: 1,
        finished: false,
        clock: 'slow',
        delay: 1000,
      });
    });

    it('shows the frame a slightly early wake-up was aimed at', () => {
      // The wait runs from the real time: the frame plus the moment to go.
      expect(timerStep(sleep, 1199.6)).toEqual({
        frame: 1,
        finished: false,
        clock: 'slow',
        delay: 1201,
      });
      expect(timerStep(sleep, 3599.9)).toEqual({
        frame: 0,
        finished: false,
        clock: 'slow',
        delay: 1201,
      });
      expect(timerStep(sleep, 1197)).toEqual({
        frame: 1,
        finished: false,
        clock: 'slow',
        delay: 1203,
      });
    });

    it.each([0, 1e-9, 0.4, 1, 2.5, 3.999])(
      'hands the sitting blink to the frame loop when woken %d ms early',
      (early) => {
        expect(timerStep(watch, 4000 - early)).toEqual({
          frame: 1,
          finished: false,
          clock: 'fast',
          delay: null,
        });
      },
    );

    it('keeps holding the sitting pose when woken earlier than the tolerance', () => {
      expect(timerStep(watch, 4000 - EARLY_WAKE_TOLERANCE_MS)).toEqual({
        frame: 0,
        finished: false,
        clock: 'slow',
        delay: 1000,
      });
    });

    it('goes back to the timer after the blink', () => {
      expect(timerStep(watch, 4120)).toEqual({
        frame: 0,
        finished: false,
        clock: 'slow',
        delay: 4000,
      });
    });

    it('reports the end of a one-shot, also when woken a moment early', () => {
      const done = { frame: 1, finished: true, clock: 'slow', delay: null };
      expect(timerStep(get('look'), 2400)).toEqual(done);
      expect(timerStep(get('look'), 2399.5)).toEqual(done);
      expect(timerStep(get('look'), 2390)).toEqual({
        frame: 1,
        finished: false,
        clock: 'slow',
        delay: 1000,
      });
    });

    it('has no delay for a pose that never changes', () => {
      expect(timerStep(make({ frames: [1500], clock: 'slow' }), 700)).toEqual({
        frame: 0,
        finished: false,
        clock: 'slow',
        delay: null,
      });
    });

    it('follows reversed playback', () => {
      const slow = make({ frames: [1000, 3000], play: 'once', clock: 'slow' });
      expect(timerStep(slow, 2999, reversed)).toEqual({
        frame: 0,
        finished: false,
        clock: 'slow',
        delay: 1001,
      });
    });
  });

  const timed = Object.values(sheet.animations).filter(
    (animation) => animation.clock !== 'fast',
  );

  it('covers every slow and mixed animation of the real sheet', () => {
    expect(timed.map((animation) => animation.name)).toEqual([
      'idle',
      'look',
      'sit_watch',
      'sleep',
      'sulk',
      'hold_sign',
      'point',
    ]);
  });

  /** A small repeatable random source, so a failure can be run again. */
  const random = (seed: number) => (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  /**
   * How far from the asked-for time each timer wake-up lands, in
   * milliseconds: negative is early. `punctual` kinds are on time or early
   * by less than the tolerance, and must never pass over a frame.
   */
  const kinds: [string, boolean, (next: () => number) => number][] = [
    ['exactly on time', true, () => 0],
    ['a float hair early', true, () => -1e-9],
    [
      'just inside the tolerance',
      true,
      () => -(EARLY_WAKE_TOLERANCE_MS - 0.001),
    ],
    [
      'early by random amounts inside the tolerance',
      true,
      (next) => -next() * (EARLY_WAKE_TOLERANCE_MS - 0.001),
    ],
    ['late by random amounts up to 50 ms', false, (next) => next() * 50],
    ['late by random amounts up to 900 ms', false, (next) => next() * 900],
    ['early and late by random amounts', false, (next) => (next() - 0.3) * 20],
  ];

  describe.each(timed.map((animation) => [animation.name, animation] as const))(
    '%s driven the way the engine will drive it',
    (name, animation) => {
      it.each(kinds)('with timer wake-ups %s', (_label, punctual, jitter) => {
        const count = animation.frames.length;
        const next = random(name.length * 7919 + count);
        let elapsed = 0;
        let step = timerStep(animation, elapsed);
        expect(step.frame).toBe(0);
        let timerWaits = 0;
        const shown = [step.frame];

        for (let turn = 0; turn < 400 && !step.finished; turn += 1) {
          const before = step.frame;
          if (step.clock === 'slow') {
            if (step.delay === null) break;
            expect(Number.isInteger(step.delay)).toBe(true);
            expect(step.delay).toBeGreaterThanOrEqual(SLOW_FRAME_MIN_MS);
            // The timer starts at the real time, not at the snapped one.
            elapsed += step.delay + jitter(next);
            timerWaits += 1;
            step = timerStep(animation, elapsed);
          } else {
            // A short frame of a mixed animation: the frame loop shows it
            // and lands on its end.
            expect(step.delay).toBeNull();
            const at = snapToBoundary(animation, elapsed);
            const wait = nextChange(animation, at);
            if (wait === null) break;
            expect(wait).toBeGreaterThan(0);
            elapsed = at + wait;
            step = timerStep(animation, elapsed);
          }
          shown.push(step.frame);
          if (punctual && !step.finished) {
            // Every frame is shown, in order: none is passed over and none
            // is shown twice in a row.
            expect((step.frame - before + count) % count).toBe(1);
          }
        }

        expect(timerWaits).toBeGreaterThan(0);
        if (animation.play === 'loop') {
          expect(step.finished).toBe(false);
          expect(new Set(shown).size).toBe(count);
        } else {
          expect(step.finished).toBe(true);
          if (punctual) {
            expect(shown).toEqual([
              ...animation.frames.map((_duration, index) => index),
              count - 1,
            ]);
          }
        }
      });
    },
  );

  describe('wake-ups that are always a little early', () => {
    const names = ['idle', 'sleep', 'sulk', 'hold_sign', 'sit_watch'];
    const cases = names.flatMap((name) =>
      [false, true].flatMap((backwards) =>
        [0.4, 1.5, 3].map((early) => [name, backwards, early] as const),
      ),
    );

    it.each(cases)(
      '%s (reversed: %s), every wake-up %d ms early, 50 steps',
      (name, backwards, early) => {
        const animation = get(name);
        const options = { reversed: backwards };
        const count = animation.frames.length;
        const order = (frame: number): number =>
          backwards ? count - 1 - frame : frame;
        const cycle = animation.frames.reduce((sum, ms) => sum + ms, 0);
        /** Start time of each step of the cycle, in playback order. */
        const starts: number[] = [];
        for (let at = 0, i = 0; i < count; i += 1) {
          starts.push(at);
          at += animation.frames[order(i)] ?? 0;
        }

        let elapsed = 0;
        let step = timerStep(animation, elapsed, options);
        expect(step.frame).toBe(order(0));
        let timerWaits = 0;
        for (let turn = 0; turn < 50; turn += 1) {
          const before = order(step.frame);
          if (step.clock === 'slow') {
            expect(step.delay).not.toBeNull();
            expect(Number.isInteger(step.delay)).toBe(true);
            expect(step.delay).toBeGreaterThanOrEqual(SLOW_FRAME_MIN_MS);
            // The timer starts at the real time and fires early.
            elapsed += (step.delay ?? 0) - early;
            timerWaits += 1;
          } else {
            // The short frame of the sitting blink: the frame loop shows it
            // and lands on its end.
            expect(step.delay).toBeNull();
            const at = snapToBoundary(animation, elapsed, options);
            elapsed = at + (nextChange(animation, at, options) ?? 0);
          }
          step = timerStep(animation, elapsed, options);
          expect(step.finished).toBe(false);

          // The next frame of the cycle is showing: none skipped or shown
          // again.
          const now = order(step.frame);
          expect(now).toBe((before + 1) % count);
          // And the wake-up is within the tolerance of that frame's start.
          const start = starts[now] ?? 0;
          const into = (((elapsed - start) % cycle) + cycle) % cycle;
          const distance = Math.min(into, cycle - into);
          expect(distance).toBeLessThan(EARLY_WAKE_TOLERANCE_MS);
        }
        expect(timerWaits).toBeGreaterThanOrEqual(25);
      },
    );
  });
});
