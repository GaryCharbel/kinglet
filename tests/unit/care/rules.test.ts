import { describe, expect, it } from 'vitest';

import {
  type CareState,
  advance,
  claimAllowance,
  feed,
  grantTreat,
  initialCare,
  localDay,
  moodOf,
  normalizeCare,
  pet,
} from '@/src/care/rules';
import {
  ALLOWANCE_TRAVEL_DAYS,
  CHECKS_PASSED_TREATS,
  CHEST_TREATS,
  COMFORT_MS,
  DAILY_ALLOWANCE,
  FULL_BELOW_HUNGER,
  HAPPY_FROM_HAPPINESS,
  HUNGRY_FROM_HUNGER,
  LEVEL_MAX,
  LEVEL_MIN,
  MAX_NEGLECT_MS,
  PET_COOLDOWN_MS,
  PET_HAPPINESS,
  START_HAPPINESS,
  START_HUNGER,
  START_TREATS,
  SULK_ABOVE_HUNGER,
  SULK_BELOW_HAPPINESS,
  TREAT_BANK_CAP,
  TREAT_HAPPINESS,
  TREAT_HUNGER_RELIEF,
} from '@/src/care/tuning';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const YEAR = 365 * DAY;

/** A fixed moment: 10 March 2026, 12:00 UTC. */
const T0 = Date.UTC(2026, 2, 10, 12, 0, 0);

/** The day number of a calendar date. */
function dayOf(year: number, month: number, date: number): number {
  return Date.UTC(year, month - 1, date) / DAY;
}

const MARCH_10 = dayOf(2026, 3, 10);

const NOT_FINITE = [Number.NaN, Infinity, -Infinity];

function careAt(overrides: Partial<CareState> = {}): CareState {
  return Object.freeze({
    happiness: 50,
    hunger: 50,
    asOf: T0,
    driftCountedMs: 0,
    treats: 0,
    allowanceDay: null,
    comfortedUntil: 0,
    lastPetAt: null,
    ...overrides,
  });
}

/** A small seeded generator, so the random cases are the same every run. */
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

function expectValid(care: CareState): void {
  expect(care.happiness).toBeGreaterThanOrEqual(LEVEL_MIN);
  expect(care.happiness).toBeLessThanOrEqual(LEVEL_MAX);
  expect(care.hunger).toBeGreaterThanOrEqual(LEVEL_MIN);
  expect(care.hunger).toBeLessThanOrEqual(LEVEL_MAX);
  expect(Number.isFinite(care.asOf)).toBe(true);
  expect(care.driftCountedMs).toBeGreaterThanOrEqual(0);
  expect(care.driftCountedMs).toBeLessThanOrEqual(MAX_NEGLECT_MS);
  expect(Number.isInteger(care.treats)).toBe(true);
  expect(care.treats).toBeGreaterThanOrEqual(0);
  expect(care.treats).toBeLessThanOrEqual(TREAT_BANK_CAP);
  expect(Number.isFinite(care.comfortedUntil)).toBe(true);
  expect(
    care.allowanceDay === null || Number.isSafeInteger(care.allowanceDay),
  ).toBe(true);
  expect(care.lastPetAt === null || Number.isFinite(care.lastPetAt)).toBe(true);
}

describe('tuning', () => {
  it('comforts for longer than the pet cooldown', () => {
    expect(COMFORT_MS).toBeGreaterThan(PET_COOLDOWN_MS);
  });

  it('keeps the daily allowance within the bank', () => {
    expect(DAILY_ALLOWANCE).toBeLessThanOrEqual(TREAT_BANK_CAP);
    expect(START_TREATS).toBeLessThanOrEqual(TREAT_BANK_CAP);
  });

  it('shows hunger before it turns into a sulk', () => {
    expect(HUNGRY_FROM_HUNGER).toBeLessThanOrEqual(SULK_ABOVE_HUNGER);
  });

  it('keeps the sulk below the happy range', () => {
    expect(SULK_BELOW_HAPPINESS).toBeLessThan(HAPPY_FROM_HAPPINESS);
  });

  it('never leaves it full but still hungry for a treat', () => {
    expect(FULL_BELOW_HUNGER).toBeLessThanOrEqual(TREAT_HUNGER_RELIEF);
  });

  it('starts a new pet in range and not sulking', () => {
    expect(START_HAPPINESS).toBeGreaterThanOrEqual(SULK_BELOW_HAPPINESS);
    expect(START_HUNGER).toBeLessThanOrEqual(SULK_ABOVE_HUNGER);
    expectValid(initialCare(T0));
  });

  it('lets one pet or one treat end a sulk from the worst state', () => {
    const worst = careAt({
      happiness: LEVEL_MIN,
      hunger: LEVEL_MAX,
      driftCountedMs: MAX_NEGLECT_MS,
      treats: 1,
    });
    expect(moodOf(worst, T0)).toBe('sulking');
    expect(moodOf(pet(worst, T0).care, T0)).not.toBe('sulking');
    expect(moodOf(feed(worst, T0).care, T0)).not.toBe('sulking');
  });
});

describe('initialCare', () => {
  it('starts from the tuned values at the given time', () => {
    expect(initialCare(T0)).toEqual({
      happiness: START_HAPPINESS,
      hunger: START_HUNGER,
      asOf: T0,
      driftCountedMs: 0,
      treats: START_TREATS,
      allowanceDay: null,
      comfortedUntil: 0,
      lastPetAt: null,
    });
  });

  it('starts in a good mood', () => {
    expect(moodOf(initialCare(T0), T0)).toBe('happy');
  });

  it.each(NOT_FINITE)('starts at time 0 when given %d', (now) => {
    expect(initialCare(now)).toEqual({ ...initialCare(T0), asOf: 0 });
  });
});

describe('advance', () => {
  it('drifts happiness down and hunger up in proportion to time', () => {
    const start = careAt();
    expect(advance(start, T0 + HOUR)).toEqual({
      ...start,
      happiness: 48,
      hunger: 54,
      asOf: T0 + HOUR,
      driftCountedMs: HOUR,
    });
    expect(advance(start, T0 + 30 * MINUTE)).toMatchObject({
      happiness: 49,
      hunger: 52,
    });
    expect(advance(start, T0 + 3 * HOUR)).toMatchObject({
      happiness: 44,
      hunger: 62,
    });
  });

  it('changes nothing but the levels, the time and the drift count', () => {
    const start = careAt({
      treats: 4,
      allowanceDay: MARCH_10,
      comfortedUntil: T0 + 5,
      lastPetAt: T0 - 5,
    });
    expect(advance(start, T0 + HOUR)).toEqual({
      ...start,
      happiness: 48,
      hunger: 54,
      asOf: T0 + HOUR,
      driftCountedMs: HOUR,
    });
  });

  it('does not drift when no time has passed', () => {
    const start = careAt();
    const result = advance(start, T0);
    expect(result).toEqual(start);
    expect(result).not.toBe(start);
  });

  it('clamps happiness at 0 and hunger at 100', () => {
    const result = advance(careAt({ happiness: 3, hunger: 95 }), T0 + 5 * HOUR);
    expect(result.happiness).toBe(0);
    expect(result.hunger).toBe(100);
  });

  it('reaches the limits exactly without passing them', () => {
    const result = advance(careAt({ happiness: 2, hunger: 96 }), T0 + HOUR);
    expect(result.happiness).toBe(0);
    expect(result.hunger).toBe(100);
  });

  it('pulls out-of-range levels back into range', () => {
    const result = advance(careAt({ happiness: 140, hunger: -20 }), T0 + HOUR);
    expect(result.happiness).toBe(100);
    expect(result.hunger).toBe(0);
  });

  it('does not change its input', () => {
    const start = careAt();
    advance(start, T0 + HOUR);
    advance(start, T0 - HOUR);
    expect(start).toEqual(careAt());
  });

  it.each(NOT_FINITE)('changes nothing when the time is %d', (now) => {
    const start = careAt();
    const result = advance(start, now);
    expect(result).toEqual(start);
    expect(result).not.toBe(start);
  });
});

describe('the neglect cap', () => {
  const fresh = careAt({ happiness: 100, hunger: 0 });

  it('counts drift in full up to exactly the cap', () => {
    const result = advance(fresh, T0 + MAX_NEGLECT_MS);
    expect(result.happiness).toBe(52);
    expect(result.hunger).toBe(96);
    expect(result.driftCountedMs).toBe(MAX_NEGLECT_MS);
  });

  it('counts a gap just under the cap in proportion', () => {
    const result = advance(fresh, T0 + MAX_NEGLECT_MS - HOUR);
    expect(result.happiness).toBe(54);
    expect(result.hunger).toBe(92);
    expect(result.driftCountedMs).toBe(MAX_NEGLECT_MS - HOUR);
  });

  it.each([
    ['one millisecond over the cap', MAX_NEGLECT_MS + 1],
    ['a weekend', 60 * HOUR],
    ['a year', YEAR],
  ])('stops drifting at the cap after %s', (_label, gap) => {
    const result = advance(fresh, T0 + gap);
    expect(result.happiness).toBe(52);
    expect(result.hunger).toBe(96);
    expect(result.driftCountedMs).toBe(MAX_NEGLECT_MS);
    expect(result.asOf).toBe(T0 + gap);
  });

  it('counts the cap in total, not once per step', () => {
    const twice = advance(advance(fresh, T0 + 2 * DAY), T0 + 4 * DAY);
    expect(twice).toEqual(advance(fresh, T0 + 4 * DAY));
    expect(twice.happiness).toBe(52);
    expect(twice.hunger).toBe(96);
  });

  it('counts only what is left of the cap', () => {
    const start = careAt({
      happiness: 60,
      hunger: 40,
      driftCountedMs: MAX_NEGLECT_MS - HOUR,
    });
    const result = advance(start, T0 + 10 * HOUR);
    expect(result.happiness).toBe(58);
    expect(result.hunger).toBe(44);
    expect(result.driftCountedMs).toBe(MAX_NEGLECT_MS);
  });

  it('does not drift at all once the cap has been counted', () => {
    const start = careAt({ driftCountedMs: MAX_NEGLECT_MS });
    expect(advance(start, T0 + YEAR)).toEqual({ ...start, asOf: T0 + YEAR });
  });

  it('gives the same sulk after a year in one step or in twenty', () => {
    const start = initialCare(T0);
    const once = advance(start, T0 + YEAR);

    let stepped = start;
    for (let i = 1; i <= 20; i += 1) {
      stepped = advance(stepped, T0 + (YEAR / 20) * i);
    }

    expect(stepped).toEqual(once);
    expect(once.happiness).toBe(22);
    expect(once.hunger).toBe(100);
    expect(moodOf(start, T0 + YEAR)).toBe('sulking');
    expect(moodOf(stepped, T0 + YEAR)).toBe('sulking');
  });

  it('ends in a sulk after a long absence even from the best state', () => {
    expect(moodOf(fresh, T0 + 3 * DAY)).toBe('sulking');
    expect(moodOf(advance(fresh, T0 + DAY), T0 + 3 * DAY)).toBe('sulking');
  });

  it('is only hungry after an ordinary ten-hour night', () => {
    const start = initialCare(T0);
    const morning = advance(start, T0 + 10 * HOUR);
    expect(morning.happiness).toBe(50);
    expect(morning.hunger).toBe(70);
    expect(moodOf(start, T0 + 10 * HOUR)).toBe('hungry');
  });

  it('gives the same result however a gap is split', () => {
    const random = seeded(20260310);
    for (let round = 0; round < 200; round += 1) {
      const start = careAt({
        happiness: Math.floor(random() * 101),
        hunger: Math.floor(random() * 101),
        driftCountedMs: Math.floor(random() * 6 * HOUR),
      });
      const total = Math.floor(random() * 60 * HOUR);
      const cuts = Array.from({ length: Math.floor(random() * 12) }, () =>
        Math.floor(random() * total),
      ).sort((a, b) => a - b);

      let stepped = start;
      for (const cut of [...cuts, total]) {
        stepped = advance(stepped, T0 + cut);
      }
      const once = advance(start, T0 + total);

      expect(stepped.happiness).toBeCloseTo(once.happiness, 8);
      expect(stepped.hunger).toBeCloseTo(once.hunger, 8);
      expect(stepped.driftCountedMs).toBe(once.driftCountedMs);
      expect(stepped.asOf).toBe(once.asOf);
      expect(moodOf(stepped, T0 + total)).toBe(moodOf(once, T0 + total));
    }
  });

  it('starts counting again after an accepted pet', () => {
    const capped = advance(fresh, T0 + YEAR);
    const petted = pet(capped, T0 + YEAR).care;
    expect(petted.driftCountedMs).toBe(0);
    const later = advance(petted, T0 + YEAR + HOUR);
    expect(later.happiness).toBe(petted.happiness - 2);
    expect(later.driftCountedMs).toBe(HOUR);
  });

  it('starts counting again after an accepted treat', () => {
    const capped = advance({ ...fresh, treats: 1 }, T0 + YEAR);
    const fed = feed(capped, T0 + YEAR).care;
    expect(fed.driftCountedMs).toBe(0);
    expect(advance(fed, T0 + YEAR + HOUR).hunger).toBe(fed.hunger + 4);
  });

  it('keeps counting after a refused pet or treat, a grant or a claim', () => {
    const start = careAt({
      driftCountedMs: 5 * HOUR,
      lastPetAt: T0 - SECOND,
      comfortedUntil: T0 - SECOND + COMFORT_MS,
    });
    expect(pet(start, T0)).toMatchObject({ accepted: false });
    expect(pet(start, T0).care.driftCountedMs).toBe(5 * HOUR);
    expect(feed(start, T0)).toMatchObject({ accepted: false });
    expect(feed(start, T0).care.driftCountedMs).toBe(5 * HOUR);
    expect(grantTreat(start, 'chest').care.driftCountedMs).toBe(5 * HOUR);
    expect(claimAllowance(start, MARCH_10).care.driftCountedMs).toBe(5 * HOUR);
  });
});

describe('a clock that moved backwards', () => {
  it('causes no drift and restarts from the new time', () => {
    const start = careAt({ driftCountedMs: HOUR });
    expect(advance(start, T0 - 3 * HOUR)).toEqual({
      ...start,
      asOf: T0 - 3 * HOUR,
    });
  });

  it('drifts again from the reset time', () => {
    const back = advance(careAt(), T0 - 3 * HOUR);
    const result = advance(back, T0 - 2 * HOUR);
    expect(result.happiness).toBe(48);
    expect(result.hunger).toBe(54);
  });

  it('counts time covered twice a second time, still within the cap', () => {
    const start = careAt();
    const first = advance(start, T0 + 5 * HOUR);
    expect(first).toMatchObject({ happiness: 40, hunger: 70 });

    const rewound = advance(first, T0);
    expect(rewound).toMatchObject({ happiness: 40, hunger: 70 });

    const again = advance(rewound, T0 + 5 * HOUR);
    expect(again).toMatchObject({
      happiness: 30,
      hunger: 90,
      driftCountedMs: 10 * HOUR,
    });

    // However often the clock is wound back, the total stays capped.
    let care = again;
    for (let i = 0; i < 10; i += 1) {
      care = advance(advance(care, T0), T0 + 5 * HOUR);
    }
    expect(care.driftCountedMs).toBe(MAX_NEGLECT_MS);
    expect(care.happiness).toBe(2);
    expect(care.hunger).toBe(100);
  });

  it('pulls the comfort window and the last pet back to the new time', () => {
    const petted = pet(careAt(), T0).care;
    const back = advance(petted, T0 - DAY);
    expect(back.lastPetAt).toBe(T0 - DAY);
    expect(back.comfortedUntil).toBe(T0 - DAY + COMFORT_MS);
  });

  it('leaves a comfort window and a last pet that are already in the past', () => {
    const start = careAt({
      asOf: T0 + 2 * HOUR,
      lastPetAt: T0,
      comfortedUntil: T0 + COMFORT_MS,
    });
    const back = advance(start, T0 + HOUR);
    expect(back.lastPetAt).toBe(T0);
    expect(back.comfortedUntil).toBe(T0 + COMFORT_MS);
  });

  it('keeps a pet that was never given as never given', () => {
    expect(advance(careAt(), T0 - HOUR).lastPetAt).toBeNull();
  });
});

describe('pet', () => {
  it('raises happiness, records the time and comforts', () => {
    const result = pet(careAt(), T0);
    expect(result).toEqual({
      care: {
        ...careAt(),
        happiness: 50 + PET_HAPPINESS,
        lastPetAt: T0,
        comfortedUntil: T0 + COMFORT_MS,
      },
      accepted: true,
    });
  });

  it('applies drift before the pet', () => {
    const result = pet(careAt(), T0 + HOUR);
    expect(result.care).toMatchObject({
      happiness: 56,
      hunger: 54,
      asOf: T0 + HOUR,
      lastPetAt: T0 + HOUR,
      driftCountedMs: 0,
    });
  });

  it('clamps happiness at 100', () => {
    expect(pet(careAt({ happiness: 97 }), T0).care.happiness).toBe(100);
  });

  it.each([
    ['at the same instant', 0],
    ['one second later', SECOND],
    ['one millisecond before the cooldown ends', PET_COOLDOWN_MS - 1],
  ])('refuses a second pet %s', (_label, wait) => {
    const first = pet(careAt(), T0).care;
    const second = pet(first, T0 + wait);
    expect(second).toEqual({
      care: advance(first, T0 + wait),
      accepted: false,
      reason: 'cooldown',
    });
    expect(second.care.lastPetAt).toBe(T0);
    expect(second.care.comfortedUntil).toBe(T0 + COMFORT_MS);
  });

  it('accepts a pet exactly when the cooldown ends', () => {
    const first = pet(careAt(), T0).care;
    const second = pet(first, T0 + PET_COOLDOWN_MS);
    expect(second.accepted).toBe(true);
    expect(second.care.lastPetAt).toBe(T0 + PET_COOLDOWN_MS);
    expect(second.care.comfortedUntil).toBe(T0 + PET_COOLDOWN_MS + COMFORT_MS);
    expect(second.care.happiness).toBeGreaterThan(first.happiness);
  });

  it('restarts the cooldown from the new time when the clock moved backwards', () => {
    const first = pet(careAt(), T0).care;
    const early = T0 - DAY;
    expect(pet(first, early)).toMatchObject({
      accepted: false,
      reason: 'cooldown',
    });
    const persisted = pet(first, early).care;
    expect(pet(persisted, early + PET_COOLDOWN_MS).accepted).toBe(true);
  });

  it.each(NOT_FINITE)('refuses and changes nothing at time %d', (now) => {
    const start = careAt();
    expect(pet(start, now)).toEqual({
      care: { ...start },
      accepted: false,
      reason: 'invalid-time',
    });
  });

  it('does not change its input', () => {
    const start = careAt({ lastPetAt: T0 - SECOND });
    pet(start, T0);
    pet(start, T0 + HOUR);
    expect(start).toEqual(careAt({ lastPetAt: T0 - SECOND }));
  });
});

describe('feed', () => {
  it('spends one treat, lowers hunger, raises happiness and comforts', () => {
    expect(feed(careAt({ treats: 3 }), T0)).toEqual({
      care: {
        ...careAt(),
        hunger: 50 - TREAT_HUNGER_RELIEF,
        happiness: 50 + TREAT_HAPPINESS,
        treats: 2,
        comfortedUntil: T0 + COMFORT_MS,
      },
      accepted: true,
    });
  });

  it('applies drift before the treat', () => {
    const result = feed(careAt({ treats: 1 }), T0 + HOUR);
    expect(result.care).toMatchObject({
      hunger: 54 - TREAT_HUNGER_RELIEF,
      happiness: 48 + TREAT_HAPPINESS,
      asOf: T0 + HOUR,
      driftCountedMs: 0,
    });
  });

  it('clamps hunger at 0 and happiness at 100', () => {
    const result = feed(careAt({ treats: 1, hunger: 25, happiness: 95 }), T0);
    expect(result.care.hunger).toBe(0);
    expect(result.care.happiness).toBe(100);
  });

  it('spends the last treat', () => {
    const result = feed(careAt({ treats: 1 }), T0);
    expect(result.accepted).toBe(true);
    expect(result.care.treats).toBe(0);
  });

  it('refuses when there are no treats', () => {
    const start = careAt({ treats: 0, hunger: 90 });
    expect(feed(start, T0)).toEqual({
      care: { ...start },
      accepted: false,
      reason: 'no-treats',
    });
  });

  it.each([-1, -0.5, 0.5, 0.999, Number.NaN])(
    'never feeds for free from a bank of %d treats',
    (treats) => {
      const start = careAt({ treats, hunger: 90 });
      const result = feed(start, T0);
      expect(result).toMatchObject({ accepted: false, reason: 'no-treats' });
      expect(result.care.hunger).toBe(90);
      expect(result.care.happiness).toBe(50);
      expect(result.care.treats).toBe(treats);
      expect(result.care.comfortedUntil).toBe(0);
    },
  );

  it('refuses when full, without spending a treat', () => {
    const start = careAt({ treats: 4, hunger: 5 });
    expect(feed(start, T0)).toEqual({
      care: { ...start },
      accepted: false,
      reason: 'full',
    });
  });

  it('returns the state brought up to date when it refuses later on', () => {
    const empty = careAt({ treats: 0 });
    expect(feed(empty, T0 + HOUR)).toEqual({
      care: advance(empty, T0 + HOUR),
      accepted: false,
      reason: 'no-treats',
    });
    expect(feed(empty, T0 + HOUR).care).toMatchObject({
      happiness: 48,
      hunger: 54,
      asOf: T0 + HOUR,
      driftCountedMs: HOUR,
    });

    const full = careAt({ treats: 2, hunger: 1 });
    expect(feed(full, T0 + HOUR)).toEqual({
      care: advance(full, T0 + HOUR),
      accepted: false,
      reason: 'full',
    });
    expect(feed(full, T0 + HOUR).care).toMatchObject({
      hunger: 5,
      treats: 2,
      asOf: T0 + HOUR,
    });
  });

  it('accepts at exactly the full threshold', () => {
    const result = feed(careAt({ treats: 1, hunger: FULL_BELOW_HUNGER }), T0);
    expect(result.accepted).toBe(true);
    expect(result.care.hunger).toBe(0);
  });

  it('refuses just under the full threshold', () => {
    const result = feed(
      careAt({ treats: 1, hunger: FULL_BELOW_HUNGER - 0.01 }),
      T0,
    );
    expect(result).toMatchObject({ accepted: false, reason: 'full' });
    expect(result.care.treats).toBe(1);
  });

  it('judges fullness after drift', () => {
    // Hunger 8 is full now, but an hour later it is 12.
    const start = careAt({ treats: 1, hunger: 8 });
    expect(feed(start, T0).accepted).toBe(false);
    expect(feed(start, T0 + HOUR).accepted).toBe(true);
  });

  it('reports no treats before fullness when both apply', () => {
    const result = feed(careAt({ treats: 0, hunger: 0 }), T0);
    expect(result).toMatchObject({ accepted: false, reason: 'no-treats' });
  });

  it('has no cooldown', () => {
    const first = feed(careAt({ treats: 2, hunger: 100 }), T0);
    const second = feed(first.care, T0);
    expect(second.accepted).toBe(true);
    expect(second.care.treats).toBe(0);
    expect(second.care.hunger).toBe(20);
  });

  it('does not count as a pet', () => {
    expect(feed(careAt({ treats: 1 }), T0).care.lastPetAt).toBeNull();
  });

  it.each(NOT_FINITE)('refuses and changes nothing at time %d', (now) => {
    const start = careAt({ treats: 2 });
    expect(feed(start, now)).toEqual({
      care: { ...start },
      accepted: false,
      reason: 'invalid-time',
    });
  });

  it('does not change its input', () => {
    const start = careAt({ treats: 2 });
    feed(start, T0 + HOUR);
    expect(start).toEqual(careAt({ treats: 2 }));
  });
});

describe('grantTreat', () => {
  it('adds what each helper event is worth', () => {
    expect(grantTreat(careAt(), 'chest')).toEqual({
      care: careAt({ treats: CHEST_TREATS }),
      granted: CHEST_TREATS,
    });
    expect(grantTreat(careAt(), 'checks-passed')).toEqual({
      care: careAt({ treats: CHECKS_PASSED_TREATS }),
      granted: CHECKS_PASSED_TREATS,
    });
  });

  it('fills the bank up to the cap', () => {
    const result = grantTreat(careAt({ treats: TREAT_BANK_CAP - 1 }), 'chest');
    expect(result.care.treats).toBe(TREAT_BANK_CAP);
    expect(result.granted).toBe(1);
  });

  it('grants nothing when the bank is full', () => {
    const start = careAt({ treats: TREAT_BANK_CAP });
    const result = grantTreat(start, 'chest');
    expect(result.care).toEqual(start);
    expect(result.care).not.toBe(start);
    expect(result.granted).toBe(0);
  });

  it('never goes over the cap however often it is called', () => {
    let care = careAt();
    for (let i = 0; i < 30; i += 1) {
      care = grantTreat(care, i % 2 === 0 ? 'chest' : 'checks-passed').care;
    }
    expect(care.treats).toBe(TREAT_BANK_CAP);
  });

  it('does not take treats away from a bank already over the cap', () => {
    const result = grantTreat(careAt({ treats: TREAT_BANK_CAP + 3 }), 'chest');
    expect(result.care.treats).toBe(TREAT_BANK_CAP + 3);
    expect(result.granted).toBe(0);
  });

  it('does not change its input', () => {
    const start = careAt({ treats: 2 });
    grantTreat(start, 'chest');
    expect(start).toEqual(careAt({ treats: 2 }));
  });
});

describe('localDay', () => {
  it('counts whole days since the epoch', () => {
    expect(localDay(0, 0)).toBe(0);
    expect(localDay(DAY - 1, 0)).toBe(0);
    expect(localDay(DAY, 0)).toBe(1);
    expect(localDay(-1, 0)).toBe(-1);
    expect(localDay(T0, 0)).toBe(MARCH_10);
  });

  it('changes exactly at local midnight', () => {
    const midnightUtc = Date.UTC(2026, 2, 11);
    expect(localDay(midnightUtc - 1, 0)).toBe(MARCH_10);
    expect(localDay(midnightUtc, 0)).toBe(MARCH_10 + 1);
  });

  it('is a day ahead east of Greenwich late in the UTC evening', () => {
    // 23:30 UTC is 01:30 the next day at UTC+2 (offset -120).
    const late = Date.UTC(2026, 2, 10, 23, 30);
    expect(localDay(late, 0)).toBe(MARCH_10);
    expect(localDay(late, -120)).toBe(MARCH_10 + 1);
  });

  it('is a day behind west of Greenwich early in the UTC morning', () => {
    // 03:00 UTC is 22:00 the day before at UTC-5 (offset 300).
    expect(localDay(Date.UTC(2026, 2, 10, 3, 0), 300)).toBe(MARCH_10 - 1);
  });

  it('changes at local midnight in an offset zone', () => {
    // Local midnight at UTC+2 is 22:00 UTC.
    const localMidnight = Date.UTC(2026, 2, 10, 22, 0);
    expect(localDay(localMidnight - 1, -120)).toBe(MARCH_10);
    expect(localDay(localMidnight, -120)).toBe(MARCH_10 + 1);
  });

  it('handles half-hour and extreme offsets', () => {
    // 18:29 and 18:30 UTC at UTC+5:30 (offset -330) straddle midnight.
    expect(localDay(Date.UTC(2026, 2, 10, 18, 29), -330)).toBe(MARCH_10);
    expect(localDay(Date.UTC(2026, 2, 10, 18, 30), -330)).toBe(MARCH_10 + 1);
    // UTC+14 and UTC-12 are two calendar days apart at 11:00 UTC.
    const eleven = Date.UTC(2026, 2, 10, 11, 0);
    expect(localDay(eleven, -840)).toBe(MARCH_10 + 1);
    expect(localDay(eleven, 720)).toBe(MARCH_10 - 1);
  });

  it('crosses month, year and leap-day boundaries', () => {
    expect(localDay(Date.UTC(2026, 11, 31, 23, 0), -120)).toBe(
      dayOf(2027, 1, 1),
    );
    expect(localDay(Date.UTC(2027, 0, 1, 2, 0), 300)).toBe(dayOf(2026, 12, 31));
    expect(localDay(Date.UTC(2028, 1, 28, 23, 0), -120)).toBe(
      dayOf(2028, 2, 29),
    );
  });

  it('gives null instead of throwing for numbers that are not finite', () => {
    for (const bad of NOT_FINITE) {
      expect(localDay(bad, 0)).toBeNull();
      expect(localDay(T0, bad)).toBeNull();
      expect(localDay(bad, bad)).toBeNull();
    }
    expect(localDay(Number.MAX_VALUE, 0)).toBeNull();
  });
});

describe('claimAllowance', () => {
  it('grants the allowance on the first claim', () => {
    expect(claimAllowance(careAt(), MARCH_10)).toEqual({
      care: careAt({ treats: DAILY_ALLOWANCE, allowanceDay: MARCH_10 }),
      outcome: 'claimed',
      granted: DAILY_ALLOWANCE,
    });
  });

  it('grants nothing more on the same day, however often it is called', () => {
    const first = claimAllowance(careAt(), MARCH_10).care;
    let care = first;
    for (let i = 0; i < 5; i += 1) {
      const again = claimAllowance(care, MARCH_10);
      expect(again).toEqual({ care: first, outcome: 'already-claimed' });
      expect(again.care).not.toBe(care);
      care = again.care;
    }
  });

  it('grants again once local midnight has passed', () => {
    const offset = -120;
    const localMidnight = Date.UTC(2026, 2, 10, 22, 0);
    const today = localDay(localMidnight - 1, offset);
    const tomorrow = localDay(localMidnight, offset);
    expect(today).toBe(MARCH_10);
    expect(tomorrow).toBe(MARCH_10 + 1);

    const before = claimAllowance(careAt(), MARCH_10);
    expect(before.outcome).toBe('claimed');
    expect(claimAllowance(before.care, MARCH_10).outcome).toBe(
      'already-claimed',
    );

    const after = claimAllowance(before.care, MARCH_10 + 1);
    expect(after.outcome).toBe('claimed');
    expect(after.care.treats).toBe(2 * DAILY_ALLOWANCE);
    expect(after.care.allowanceDay).toBe(MARCH_10 + 1);
  });

  it('grants nothing when a timezone change goes back a day', () => {
    // 01:30 on the 11th at UTC+2, then the same moment seen from UTC-5,
    // where it is still the 10th.
    const now = Date.UTC(2026, 2, 10, 23, 30);
    const east = localDay(now, -120);
    const west = localDay(now + MINUTE, 300);
    expect(east).toBe(MARCH_10 + 1);
    expect(west).toBe(MARCH_10);

    const claimed = claimAllowance(careAt(), MARCH_10 + 1).care;
    expect(claimAllowance(claimed, MARCH_10)).toEqual({
      care: claimed,
      outcome: 'already-claimed',
    });
    // Midnight in the new zone reaches the day already claimed.
    expect(claimAllowance(claimed, MARCH_10 + 1).outcome).toBe(
      'already-claimed',
    );
    expect(claimAllowance(claimed, MARCH_10 + 2).outcome).toBe('claimed');
  });

  it('grants once when a timezone change jumps ahead a day', () => {
    // 20:00 on the 10th at UTC-5, then the same moment seen from UTC+2,
    // where it is already the 11th.
    const now = Date.UTC(2026, 2, 11, 1, 0);
    expect(localDay(now, 300)).toBe(MARCH_10);
    expect(localDay(now + MINUTE, -120)).toBe(MARCH_10 + 1);

    const claimed = claimAllowance(careAt(), MARCH_10).care;
    const east = claimAllowance(claimed, MARCH_10 + 1);
    expect(east.outcome).toBe('claimed');
    expect(east.care.treats).toBe(2 * DAILY_ALLOWANCE);
    expect(claimAllowance(east.care, MARCH_10 + 1).outcome).toBe(
      'already-claimed',
    );
  });

  it('treats a step back of up to the travel limit as travel', () => {
    const claimed = careAt({ treats: 1, allowanceDay: MARCH_10 });
    for (let back = 0; back <= ALLOWANCE_TRAVEL_DAYS; back += 1) {
      expect(claimAllowance(claimed, MARCH_10 - back)).toEqual({
        care: claimed,
        outcome: 'already-claimed',
      });
    }
  });

  it('treats a step further back as a corrected clock', () => {
    const claimed = careAt({ treats: 1, allowanceDay: MARCH_10 });
    const day = MARCH_10 - ALLOWANCE_TRAVEL_DAYS - 1;
    expect(claimAllowance(claimed, day)).toEqual({
      care: { ...claimed, allowanceDay: day },
      outcome: 'clock-corrected',
    });
  });

  it('holds the allowance back for one day at most after a wrong clock', () => {
    // Claimed while the clock was set decades ahead.
    const wrong = claimAllowance(careAt(), dayOf(2099, 1, 1)).care;
    expect(wrong.treats).toBe(DAILY_ALLOWANCE);

    const corrected = claimAllowance(wrong, MARCH_10);
    expect(corrected.outcome).toBe('clock-corrected');
    expect(corrected.care.treats).toBe(DAILY_ALLOWANCE);
    expect(corrected.care.allowanceDay).toBe(MARCH_10);

    expect(claimAllowance(corrected.care, MARCH_10).outcome).toBe(
      'already-claimed',
    );
    const nextDay = claimAllowance(corrected.care, MARCH_10 + 1);
    expect(nextDay.outcome).toBe('claimed');
    expect(nextDay.care.treats).toBe(2 * DAILY_ALLOWANCE);
  });

  it('grants the same real day twice after a passing backward clock, within the cap', () => {
    // Known and accepted: see the comment on claimAllowance.
    const first = claimAllowance(careAt(), MARCH_10);
    expect(first).toMatchObject({ outcome: 'claimed', granted: 3 });

    const glitch = claimAllowance(
      first.care,
      MARCH_10 - ALLOWANCE_TRAVEL_DAYS - 1,
    );
    expect(glitch.outcome).toBe('clock-corrected');
    expect(glitch.care.treats).toBe(DAILY_ALLOWANCE);

    const second = claimAllowance(glitch.care, MARCH_10);
    expect(second).toMatchObject({ outcome: 'claimed', granted: 3 });
    expect(second.care.treats).toBe(2 * DAILY_ALLOWANCE);

    // Repeating the trick stops at the bank cap.
    let care = second.care;
    for (let i = 0; i < 10; i += 1) {
      care = claimAllowance(care, MARCH_10 - 10).care;
      care = claimAllowance(care, MARCH_10).care;
    }
    expect(care.treats).toBe(TREAT_BANK_CAP);
  });

  it('never takes timezone hopping for a corrected clock', () => {
    // Real time only moves forwards while the zone jumps anywhere between
    // UTC+14 and UTC-12, including straight from one extreme to the other.
    const random = seeded(1970);
    const offsets = [-840, -765, -330, -120, 0, 150, 300, 600, 720];
    let care = careAt();
    let now = T0;
    let claims = 0;
    for (let i = 0; i < 3000; i += 1) {
      now += Math.floor(random() * 9 * HOUR);
      const roll = random();
      const offset =
        roll < 0.25
          ? -840
          : roll < 0.5
            ? 720
            : (offsets[Math.floor(random() * offsets.length)] ?? 0);
      const day = localDay(now, offset);
      expect(day).not.toBeNull();
      if (day === null) continue;

      const before = care.allowanceDay;
      const result = claimAllowance(care, day);
      expect(result.outcome).not.toBe('clock-corrected');
      expect(result.outcome).not.toBe('invalid-day');
      if (result.outcome === 'claimed') claims += 1;
      else expect(result.care.allowanceDay).toBe(before);
      care = result.care;
    }
    // At most one claim per local day that real time passed through.
    const span = localDay(now, -840);
    expect(span).not.toBeNull();
    expect(claims).toBeGreaterThan(100);
    expect(claims).toBeLessThanOrEqual((span ?? 0) - MARCH_10 + 2);
  });

  it('claims the day even when the bank is full', () => {
    const start = careAt({ treats: TREAT_BANK_CAP });
    expect(claimAllowance(start, MARCH_10)).toEqual({
      care: { ...start, allowanceDay: MARCH_10 },
      outcome: 'claimed',
      granted: 0,
    });
  });

  it('grants only the part of the allowance that fits', () => {
    const result = claimAllowance(
      careAt({ treats: TREAT_BANK_CAP - 1 }),
      MARCH_10,
    );
    expect(result).toMatchObject({ outcome: 'claimed', granted: 1 });
    expect(result.care.treats).toBe(TREAT_BANK_CAP);
  });

  it('stops at the cap after days of unspent allowances', () => {
    let care = careAt();
    for (let i = 0; i < 5; i += 1) {
      care = claimAllowance(care, MARCH_10 + i).care;
    }
    expect(care.treats).toBe(TREAT_BANK_CAP);
  });

  it.each([...NOT_FINITE, 20000.5, Number.MAX_VALUE])(
    'changes nothing for the day %d',
    (day) => {
      const start = careAt({ allowanceDay: MARCH_10 });
      expect(claimAllowance(start, day)).toEqual({
        care: { ...start },
        outcome: 'invalid-day',
      });
      expect(claimAllowance(careAt(), day).outcome).toBe('invalid-day');
    },
  );

  it('does not change its input', () => {
    const start = careAt({ allowanceDay: MARCH_10 });
    claimAllowance(start, MARCH_10 + 1);
    claimAllowance(start, MARCH_10);
    claimAllowance(start, MARCH_10 - 100);
    expect(start).toEqual(careAt({ allowanceDay: MARCH_10 }));
  });
});

describe('moodOf', () => {
  it.each([
    ['happy', { happiness: 80, hunger: 20 }],
    ['content', { happiness: 40, hunger: 40 }],
    ['hungry', { happiness: 80, hunger: 70 }],
    ['sulking', { happiness: 10, hunger: 40 }],
    ['sulking', { happiness: 80, hunger: 95 }],
  ] as const)('is %s for %j', (mood, levels) => {
    expect(moodOf(careAt(levels), T0)).toBe(mood);
  });

  it('sulks under the happiness threshold, not at it', () => {
    expect(moodOf(careAt({ happiness: SULK_BELOW_HAPPINESS }), T0)).toBe(
      'content',
    );
    expect(moodOf(careAt({ happiness: SULK_BELOW_HAPPINESS - 0.01 }), T0)).toBe(
      'sulking',
    );
  });

  it('sulks over the hunger threshold, not at it', () => {
    expect(moodOf(careAt({ hunger: SULK_ABOVE_HUNGER }), T0)).toBe('hungry');
    expect(moodOf(careAt({ hunger: SULK_ABOVE_HUNGER + 0.01 }), T0)).toBe(
      'sulking',
    );
  });

  it('is hungry from the hunger threshold up', () => {
    expect(moodOf(careAt({ hunger: HUNGRY_FROM_HUNGER }), T0)).toBe('hungry');
    expect(moodOf(careAt({ hunger: HUNGRY_FROM_HUNGER - 0.01 }), T0)).toBe(
      'content',
    );
  });

  it('is happy from the happiness threshold up', () => {
    expect(moodOf(careAt({ happiness: HAPPY_FROM_HAPPINESS }), T0)).toBe(
      'happy',
    );
    expect(moodOf(careAt({ happiness: HAPPY_FROM_HAPPINESS - 0.01 }), T0)).toBe(
      'content',
    );
  });

  it('shows hunger before happiness', () => {
    expect(moodOf(careAt({ happiness: 100, hunger: 60 }), T0)).toBe('hungry');
  });

  it('applies drift up to the time asked about', () => {
    const start = careAt({ happiness: 70, hunger: 30 });
    expect(moodOf(start, T0)).toBe('happy');
    // Happiness 60 after five hours, a little less just after.
    expect(moodOf(start, T0 + 5 * HOUR)).toBe('happy');
    expect(moodOf(start, T0 + 5 * HOUR + MINUTE)).toBe('content');
    // Hunger 60 after seven and a half hours.
    expect(moodOf(start, T0 + 7.5 * HOUR)).toBe('hungry');
  });

  it.each(NOT_FINITE)(
    'reads the stored levels, never comforted, at time %d',
    (now) => {
      expect(moodOf(careAt({ happiness: 80, hunger: 20 }), now)).toBe('happy');
      expect(
        moodOf(
          careAt({ happiness: 0, comfortedUntil: Number.MAX_SAFE_INTEGER }),
          now,
        ),
      ).toBe('sulking');
    },
  );

  it('does not change its input', () => {
    const start = careAt();
    moodOf(start, T0 + HOUR);
    expect(start).toEqual(careAt());
  });
});

describe('ending a sulk', () => {
  const worst = careAt({
    happiness: 0,
    hunger: 100,
    driftCountedMs: MAX_NEGLECT_MS,
    treats: 1,
  });

  it('one pet ends it, even from the worst state', () => {
    expect(moodOf(worst, T0)).toBe('sulking');
    const result = pet(worst, T0);
    expect(result.accepted).toBe(true);
    expect(moodOf(result.care, T0)).not.toBe('sulking');
    expect(moodOf(result.care, T0 + MINUTE)).not.toBe('sulking');
  });

  it('one treat ends it, even from the worst state', () => {
    const result = feed(worst, T0);
    expect(result.accepted).toBe(true);
    // Happiness is still under the sulk threshold; only the comfort holds.
    expect(result.care.happiness).toBeLessThan(SULK_BELOW_HAPPINESS);
    expect(moodOf(result.care, T0)).toBe('hungry');
  });

  it('one pet ends a sulk after any length of neglect', () => {
    const later = T0 + YEAR;
    expect(moodOf(worst, later)).toBe('sulking');
    expect(moodOf(pet(worst, later).care, later)).not.toBe('sulking');
  });

  it('holds until the comfort window ends, then sulks again if still neglected', () => {
    const comforted = pet(worst, T0).care;
    expect(moodOf(comforted, T0 + COMFORT_MS - 1)).not.toBe('sulking');
    expect(moodOf(comforted, T0 + COMFORT_MS)).toBe('sulking');
  });

  it('does not sulk after the window when it is no longer neglected', () => {
    const start = careAt({ happiness: 20, hunger: 70, treats: 1 });
    expect(moodOf(start, T0)).toBe('sulking');
    expect(moodOf(feed(start, T0).care, T0 + COMFORT_MS)).toBe('content');
  });

  it('a refused treat does not comfort', () => {
    const noTreats = careAt({ happiness: 0, hunger: 100, treats: 0 });
    expect(moodOf(feed(noTreats, T0).care, T0)).toBe('sulking');

    const full = careAt({ happiness: 0, hunger: 0, treats: 2 });
    expect(moodOf(feed(full, T0).care, T0)).toBe('sulking');
  });

  it('a step back of one millisecond right after a pet does not bring the sulk back', () => {
    const comforted = pet(worst, T0).care;
    expect(moodOf(comforted, T0 - 1)).not.toBe('sulking');
    const persisted = advance(comforted, T0 - 1);
    expect(moodOf(persisted, T0 - 1)).not.toBe('sulking');
    expect(moodOf(persisted, T0)).not.toBe('sulking');
  });

  it('comforts for no longer than one window after the clock moved back', () => {
    const comforted = pet(worst, T0).care;
    const early = T0 - DAY;
    const persisted = advance(comforted, early);
    expect(moodOf(persisted, early + COMFORT_MS - 1)).not.toBe('sulking');
    expect(moodOf(persisted, early + COMFORT_MS)).toBe('sulking');
    // By then the cooldown is long over, so it can be petted out of it.
    expect(pet(persisted, early + COMFORT_MS).accepted).toBe(true);
  });

  it('can always be petted when it sulks, whatever the clock does', () => {
    const random = seeded(7);
    let care = initialCare(T0);
    let now = T0;
    let sulks = 0;
    for (let i = 0; i < 4000; i += 1) {
      const jump = random();
      if (jump < 0.15) now -= Math.floor(random() * 3 * DAY);
      else if (jump < 0.3) now -= Math.floor(random() * 2 * MINUTE);
      else if (jump < 0.7) now += Math.floor(random() * 2 * MINUTE);
      else now += Math.floor(random() * 2 * DAY);

      if (moodOf(care, now) === 'sulking') {
        sulks += 1;
        const comforted = pet(care, now);
        expect(comforted.accepted).toBe(true);
        expect(moodOf(comforted.care, now)).not.toBe('sulking');
      }

      const action = random();
      if (action < 0.2) care = pet(care, now).care;
      else if (action < 0.4) care = feed(care, now).care;
      else if (action < 0.5) care = grantTreat(care, 'chest').care;
      else if (action < 0.6) {
        const day = localDay(now, 0);
        if (day !== null) care = claimAllowance(care, day).care;
      } else if (action < 0.8) care = advance(care, now);

      expectValid(care);
    }
    expect(sulks).toBeGreaterThan(50);
  });
});

describe('normalizeCare', () => {
  it.each([undefined, null, 42, 'care', [], {}, () => 1])(
    'gives a new pet for %j',
    (value) => {
      expect(normalizeCare(value, T0)).toEqual(initialCare(T0));
    },
  );

  it('keeps a valid state as it is', () => {
    const valid = careAt({
      happiness: 12.5,
      hunger: 88.25,
      asOf: T0 - HOUR,
      driftCountedMs: 3 * HOUR,
      treats: 4,
      allowanceDay: MARCH_10,
      lastPetAt: T0 - 2 * HOUR,
      comfortedUntil: T0 - 2 * HOUR + COMFORT_MS,
    });
    const result = normalizeCare(valid, T0);
    expect(result).toEqual(valid);
    expect(result).not.toBe(valid);
    expect(normalizeCare(result, T0)).toEqual(result);
  });

  it('keeps every state the rules produce', () => {
    const random = seeded(99);
    let care = initialCare(T0);
    let now = T0;
    for (let i = 0; i < 500; i += 1) {
      now += Math.floor(random() * 3 * HOUR);
      const action = random();
      if (action < 0.3) care = pet(care, now).care;
      else if (action < 0.6) care = feed(care, now).care;
      else if (action < 0.8) care = claimAllowance(care, MARCH_10 + i).care;
      else care = advance(care, now);
      expect(normalizeCare(care, now)).toEqual(care);
    }
  });

  it('keeps every state the rules produce before 1970 too', () => {
    const random = seeded(1969);
    const start = Date.UTC(1960, 0, 1);
    const firstDay = start / DAY;

    const born = initialCare(start);
    expect(normalizeCare(born, start)).toEqual(born);
    expect(moodOf({ ...born, happiness: 0 }, start)).toBe('sulking');

    let care = born;
    let now = start;
    for (let i = 0; i < 500; i += 1) {
      now += Math.floor(random() * 3 * HOUR);
      const action = random();
      if (action < 0.3) care = pet(care, now).care;
      else if (action < 0.6) care = feed(care, now).care;
      else if (action < 0.8) care = claimAllowance(care, firstDay + i).care;
      else care = advance(care, now);
      expect(normalizeCare(care, now)).toEqual(care);
    }
    expect(now).toBeLessThan(0);
    expect(care.lastPetAt).not.toBeNull();
  });

  it('drops unknown fields and fills in missing ones', () => {
    expect(
      normalizeCare({ happiness: 40, treats: 2, operationIds: ['a'] }, T0),
    ).toEqual({ ...initialCare(T0), happiness: 40, treats: 2 });
  });

  it('clamps levels and replaces ones that are not finite numbers', () => {
    expect(normalizeCare({ happiness: 250, hunger: -3 }, T0)).toMatchObject({
      happiness: 100,
      hunger: 0,
    });
    for (const bad of [...NOT_FINITE, '50', null, {}]) {
      expect(normalizeCare({ happiness: bad, hunger: bad }, T0)).toMatchObject({
        happiness: START_HAPPINESS,
        hunger: START_HUNGER,
      });
    }
  });

  it.each([
    [0.5, 0],
    [3.9, 3],
    [-2, 0],
    [TREAT_BANK_CAP + 5, TREAT_BANK_CAP],
    [Number.NaN, START_TREATS],
    [Infinity, START_TREATS],
    ['3', START_TREATS],
  ])('turns %j treats into %d', (stored, treats) => {
    const result = normalizeCare({ treats: stored, hunger: 90 }, T0);
    expect(result.treats).toBe(treats);
    if (treats === 0) {
      expect(feed(result, T0)).toMatchObject({
        accepted: false,
        reason: 'no-treats',
      });
    }
  });

  it('keeps a whole day number and drops anything else', () => {
    expect(normalizeCare({ allowanceDay: MARCH_10 }, T0).allowanceDay).toBe(
      MARCH_10,
    );
    for (const bad of [20000.5, '2026-03-10', Number.NaN, Infinity, 2 ** 60]) {
      expect(normalizeCare({ allowanceDay: bad }, T0).allowanceDay).toBeNull();
    }
  });

  it('clamps the drift count to the cap', () => {
    expect(normalizeCare({ driftCountedMs: -5 }, T0).driftCountedMs).toBe(0);
    expect(normalizeCare({ driftCountedMs: YEAR }, T0).driftCountedMs).toBe(
      MAX_NEGLECT_MS,
    );
    expect(
      normalizeCare({ driftCountedMs: Number.NaN }, T0).driftCountedMs,
    ).toBe(0);
  });

  it('pulls times in the far future back to now', () => {
    const result = normalizeCare(
      {
        asOf: T0 + 50 * YEAR,
        lastPetAt: T0 + 50 * YEAR,
        comfortedUntil: T0 + 60 * YEAR,
      },
      T0,
    );
    expect(result.asOf).toBe(T0);
    expect(result.lastPetAt).toBe(T0);
    expect(result.comfortedUntil).toBe(T0 + COMFORT_MS);
  });

  it('replaces times that are not finite numbers', () => {
    for (const bad of [...NOT_FINITE, 'now', {}]) {
      expect(
        normalizeCare({ asOf: bad, lastPetAt: bad, comfortedUntil: bad }, T0),
      ).toMatchObject({ asOf: T0, lastPetAt: null, comfortedUntil: 0 });
    }
  });

  it('never leaves a sulking pet inside the pet cooldown', () => {
    // A recent pet whose comfort was lost: sulking and unpettable if kept.
    const result = normalizeCare(
      { happiness: 0, hunger: 100, lastPetAt: T0 - SECOND, comfortedUntil: 0 },
      T0,
    );
    expect(result.comfortedUntil).toBe(T0 - SECOND + COMFORT_MS);
    expect(pet(result, T0).accepted).toBe(false);
    expect(moodOf(result, T0)).not.toBe('sulking');
  });

  it.each(NOT_FINITE)('uses the stored time when now is %d', (now) => {
    expect(normalizeCare({ asOf: T0, happiness: 40 }, now)).toEqual({
      ...initialCare(T0),
      happiness: 40,
    });
    expect(normalizeCare({}, now)).toEqual(initialCare(0));
  });

  it('always gives a valid state, whatever it is fed', () => {
    const random = seeded(31);
    const junk: readonly unknown[] = [
      Number.NaN,
      Infinity,
      -Infinity,
      -1,
      0,
      0.5,
      1e300,
      -1e300,
      'x',
      null,
      undefined,
      {},
      [],
      true,
    ];
    const pick = (): unknown =>
      random() < 0.4
        ? (random() - 0.5) * 1e14
        : junk[Math.floor(random() * junk.length)];
    for (let i = 0; i < 500; i += 1) {
      const result = normalizeCare(
        {
          happiness: pick(),
          hunger: pick(),
          asOf: pick(),
          driftCountedMs: pick(),
          treats: pick(),
          allowanceDay: pick(),
          comfortedUntil: pick(),
          lastPetAt: pick(),
        },
        T0,
      );
      expectValid(result);
      expect(result.asOf).toBeLessThanOrEqual(T0);
      expect(result.comfortedUntil).toBeLessThanOrEqual(T0 + COMFORT_MS);
      expectValid(advance(result, T0 + HOUR));
      if (moodOf(result, T0) === 'sulking') {
        expect(pet(result, T0).accepted).toBe(true);
      }
    }
  });
});
