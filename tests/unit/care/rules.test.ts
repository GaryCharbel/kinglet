import { describe, expect, it } from 'vitest';

import {
  type CareState,
  advance,
  claimAllowance,
  dayKey,
  feed,
  grantTreat,
  initialCare,
  moodOf,
  pet,
} from '@/src/care/rules';
import {
  CHECKS_PASSED_TREATS,
  CHEST_TREATS,
  COMFORT_MS,
  DAILY_ALLOWANCE,
  FULL_BELOW_HUNGER,
  HAPPINESS_DRIFT_PER_HOUR,
  HAPPY_FROM_HAPPINESS,
  HUNGER_DRIFT_PER_HOUR,
  HUNGRY_FROM_HUNGER,
  MAX_DRIFT_GAP_MS,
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

/** A fixed moment: 10 March 2026, 12:00 UTC. */
const T0 = Date.UTC(2026, 2, 10, 12, 0, 0);

function careAt(overrides: Partial<CareState> = {}): CareState {
  return Object.freeze({
    happiness: 50,
    hunger: 50,
    asOf: T0,
    treats: 0,
    allowanceDay: null,
    comfortedUntil: 0,
    lastPetAt: null,
    ...overrides,
  });
}

describe('tuning', () => {
  it('holds the starting numbers', () => {
    expect(HAPPINESS_DRIFT_PER_HOUR).toBe(2);
    expect(HUNGER_DRIFT_PER_HOUR).toBe(4);
    expect(MAX_DRIFT_GAP_MS).toBe(12 * HOUR);
    expect(START_HAPPINESS).toBe(70);
    expect(START_HUNGER).toBe(30);
    expect(PET_HAPPINESS).toBe(8);
    expect(PET_COOLDOWN_MS).toBe(30 * SECOND);
    expect(TREAT_HUNGER_RELIEF).toBe(40);
    expect(TREAT_HAPPINESS).toBe(15);
    expect(FULL_BELOW_HUNGER).toBe(10);
    expect(DAILY_ALLOWANCE).toBe(3);
    expect(TREAT_BANK_CAP).toBe(9);
    expect(SULK_BELOW_HAPPINESS).toBe(25);
    expect(SULK_ABOVE_HUNGER).toBe(80);
    expect(COMFORT_MS).toBe(30 * MINUTE);
  });
});

describe('initialCare', () => {
  it('starts from the tuned values at the given time', () => {
    expect(initialCare(T0)).toEqual({
      happiness: START_HAPPINESS,
      hunger: START_HUNGER,
      asOf: T0,
      treats: START_TREATS,
      allowanceDay: null,
      comfortedUntil: 0,
      lastPetAt: null,
    });
  });

  it('starts in a good mood', () => {
    expect(moodOf(initialCare(T0), T0)).toBe('happy');
  });
});

describe('advance', () => {
  it('drifts happiness down and hunger up in proportion to time', () => {
    const start = careAt();
    expect(advance(start, T0 + HOUR)).toMatchObject({
      happiness: 48,
      hunger: 54,
      asOf: T0 + HOUR,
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

  it('gives the same result in one step or in several', () => {
    const start = careAt();
    const stepped = advance(
      advance(advance(start, T0 + HOUR), T0 + 2 * HOUR),
      T0 + 4 * HOUR,
    );
    expect(stepped).toEqual(advance(start, T0 + 4 * HOUR));
  });

  it('changes nothing but the levels and the time', () => {
    const start = careAt({
      treats: 4,
      allowanceDay: '2026-03-10',
      comfortedUntil: T0 + 5,
      lastPetAt: T0 - 5,
    });
    expect(advance(start, T0 + HOUR)).toEqual({
      ...start,
      happiness: 48,
      hunger: 54,
      asOf: T0 + HOUR,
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

  it('counts a gap of exactly the cap in full', () => {
    const result = advance(
      careAt({ happiness: 90, hunger: 10 }),
      T0 + 12 * HOUR,
    );
    expect(result.happiness).toBe(66);
    expect(result.hunger).toBe(58);
  });

  it('counts a gap just under the cap in proportion', () => {
    const result = advance(
      careAt({ happiness: 90, hunger: 10 }),
      T0 + 11 * HOUR,
    );
    expect(result.happiness).toBe(68);
    expect(result.hunger).toBe(54);
  });

  it.each([
    ['one millisecond over the cap', 12 * HOUR + 1],
    ['a weekend', 60 * HOUR],
    ['a year', 365 * 24 * HOUR],
  ])('caps a gap of %s at twelve hours of drift', (_label, gap) => {
    const result = advance(careAt({ happiness: 90, hunger: 10 }), T0 + gap);
    expect(result.happiness).toBe(66);
    expect(result.hunger).toBe(58);
    expect(result.asOf).toBe(T0 + gap);
  });

  it('caps each gap separately', () => {
    const start = careAt({ happiness: 90, hunger: 10 });
    const twice = advance(advance(start, T0 + 48 * HOUR), T0 + 96 * HOUR);
    expect(twice.happiness).toBe(42);
    expect(twice.hunger).toBe(100);
  });

  it('does not drift when the clock moved backwards, and restarts from now', () => {
    const start = careAt();
    const result = advance(start, T0 - 3 * HOUR);
    expect(result).toEqual({ ...start, asOf: T0 - 3 * HOUR });
  });

  it('drifts again from the reset time after a backwards clock', () => {
    const back = advance(careAt(), T0 - 3 * HOUR);
    const result = advance(back, T0 - 2 * HOUR);
    expect(result.happiness).toBe(48);
    expect(result.hunger).toBe(54);
  });

  it('does not change its input', () => {
    const start = careAt();
    advance(start, T0 + HOUR);
    expect(start).toEqual(careAt());
  });
});

describe('pet', () => {
  it('raises happiness, records the time and comforts', () => {
    const result = pet(careAt(), T0);
    expect(result.accepted).toBe(true);
    expect(result.care).toEqual({
      ...careAt(),
      happiness: 58,
      lastPetAt: T0,
      comfortedUntil: T0 + COMFORT_MS,
    });
  });

  it('applies drift before the pet', () => {
    const result = pet(careAt(), T0 + HOUR);
    expect(result.care).toMatchObject({
      happiness: 56,
      hunger: 54,
      asOf: T0 + HOUR,
      lastPetAt: T0 + HOUR,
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

  it('is not held back by a last pet that lies in the future', () => {
    const result = pet(careAt({ lastPetAt: T0 + 10 * HOUR }), T0);
    expect(result.accepted).toBe(true);
    expect(result.care.lastPetAt).toBe(T0);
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
    const result = feed(careAt({ treats: 3 }), T0);
    expect(result.accepted).toBe(true);
    expect(result.care).toEqual({
      ...careAt(),
      hunger: 10,
      happiness: 65,
      treats: 2,
      comfortedUntil: T0 + COMFORT_MS,
    });
  });

  it('applies drift before the treat', () => {
    const result = feed(careAt({ treats: 1 }), T0 + HOUR);
    expect(result.care).toMatchObject({
      hunger: 54 - TREAT_HUNGER_RELIEF,
      happiness: 48 + TREAT_HAPPINESS,
      asOf: T0 + HOUR,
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

  it('refuses when full, without spending a treat', () => {
    const start = careAt({ treats: 4, hunger: 5 });
    expect(feed(start, T0)).toEqual({
      care: { ...start },
      accepted: false,
      reason: 'full',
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

  it('does not comfort or record a pet when refused', () => {
    const result = feed(careAt({ treats: 0 }), T0);
    expect(result.care.comfortedUntil).toBe(0);
    expect(result.care.lastPetAt).toBeNull();
  });

  it('has no cooldown', () => {
    const first = feed(careAt({ treats: 2, hunger: 100 }), T0);
    const second = feed(first.care, T0);
    expect(second.accepted).toBe(true);
    expect(second.care.treats).toBe(0);
    expect(second.care.hunger).toBe(20);
  });

  it('does not change its input', () => {
    const start = careAt({ treats: 2 });
    feed(start, T0 + HOUR);
    expect(start).toEqual(careAt({ treats: 2 }));
  });
});

describe('grantTreat', () => {
  it('adds what each source is worth', () => {
    expect(grantTreat(careAt(), 'chest')).toEqual({
      care: careAt({ treats: CHEST_TREATS }),
      granted: CHEST_TREATS,
    });
    expect(grantTreat(careAt(), 'checks-passed')).toEqual({
      care: careAt({ treats: CHECKS_PASSED_TREATS }),
      granted: CHECKS_PASSED_TREATS,
    });
    expect(grantTreat(careAt(), 'allowance')).toEqual({
      care: careAt({ treats: DAILY_ALLOWANCE }),
      granted: DAILY_ALLOWANCE,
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

  it('grants only the part that fits', () => {
    const result = grantTreat(
      careAt({ treats: TREAT_BANK_CAP - 2 }),
      'allowance',
    );
    expect(result.care.treats).toBe(TREAT_BANK_CAP);
    expect(result.granted).toBe(2);
  });

  it('never goes over the cap however often it is called', () => {
    let care = careAt();
    for (let i = 0; i < 30; i += 1) {
      care = grantTreat(care, i % 2 === 0 ? 'chest' : 'allowance').care;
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

describe('dayKey', () => {
  it('gives the UTC day when the offset is zero', () => {
    expect(dayKey(T0, 0)).toBe('2026-03-10');
  });

  it('pads the month and the day', () => {
    expect(dayKey(Date.UTC(2026, 0, 5, 9), 0)).toBe('2026-01-05');
  });

  it('changes exactly at local midnight', () => {
    const midnightUtc = Date.UTC(2026, 2, 11, 0, 0, 0);
    expect(dayKey(midnightUtc - 1, 0)).toBe('2026-03-10');
    expect(dayKey(midnightUtc, 0)).toBe('2026-03-11');
  });

  it('is a day ahead east of Greenwich late in the UTC evening', () => {
    // 23:30 UTC is 01:30 the next day at UTC+2 (offset -120).
    const late = Date.UTC(2026, 2, 10, 23, 30);
    expect(dayKey(late, 0)).toBe('2026-03-10');
    expect(dayKey(late, -120)).toBe('2026-03-11');
  });

  it('is a day behind west of Greenwich early in the UTC morning', () => {
    // 03:00 UTC is 22:00 the day before at UTC-5 (offset 300).
    const early = Date.UTC(2026, 2, 10, 3, 0);
    expect(dayKey(early, 300)).toBe('2026-03-09');
  });

  it('changes at local midnight in an offset zone', () => {
    // Local midnight at UTC+2 is 22:00 UTC.
    const localMidnight = Date.UTC(2026, 2, 10, 22, 0);
    expect(dayKey(localMidnight - 1, -120)).toBe('2026-03-10');
    expect(dayKey(localMidnight, -120)).toBe('2026-03-11');
  });

  it('handles half-hour offsets', () => {
    // 18:29 and 18:30 UTC at UTC+5:30 (offset -330) straddle midnight.
    expect(dayKey(Date.UTC(2026, 2, 10, 18, 29), -330)).toBe('2026-03-10');
    expect(dayKey(Date.UTC(2026, 2, 10, 18, 30), -330)).toBe('2026-03-11');
  });

  it('crosses month, year and leap-day boundaries', () => {
    expect(dayKey(Date.UTC(2026, 11, 31, 23, 0), -120)).toBe('2027-01-01');
    expect(dayKey(Date.UTC(2027, 0, 1, 2, 0), 300)).toBe('2026-12-31');
    expect(dayKey(Date.UTC(2028, 1, 28, 23, 0), -120)).toBe('2028-02-29');
  });
});

describe('claimAllowance', () => {
  it('grants the allowance on the first claim', () => {
    expect(claimAllowance(careAt(), '2026-03-10')).toEqual({
      care: careAt({ treats: DAILY_ALLOWANCE, allowanceDay: '2026-03-10' }),
      claimed: true,
      granted: DAILY_ALLOWANCE,
    });
  });

  it('grants nothing more on the same day, however often it is called', () => {
    const first = claimAllowance(careAt(), '2026-03-10').care;
    let care = first;
    for (let i = 0; i < 5; i += 1) {
      const again = claimAllowance(care, '2026-03-10');
      expect(again.claimed).toBe(false);
      expect(again.granted).toBe(0);
      care = again.care;
    }
    expect(care).toEqual(first);
  });

  it('grants again once local midnight has passed', () => {
    const offset = -120;
    const localMidnight = Date.UTC(2026, 2, 10, 22, 0);
    const before = claimAllowance(careAt(), dayKey(localMidnight - 1, offset));
    expect(before.granted).toBe(DAILY_ALLOWANCE);

    const stillToday = claimAllowance(
      before.care,
      dayKey(localMidnight - 1, offset),
    );
    expect(stillToday.claimed).toBe(false);

    const after = claimAllowance(before.care, dayKey(localMidnight, offset));
    expect(after.claimed).toBe(true);
    expect(after.care.treats).toBe(2 * DAILY_ALLOWANCE);
    expect(after.care.allowanceDay).toBe('2026-03-11');
  });

  it('grants nothing when a timezone change goes back to the day before', () => {
    // 01:30 on the 11th at UTC+2, then the same moment seen from UTC-5,
    // where it is still the 10th.
    const now = Date.UTC(2026, 2, 10, 23, 30);
    const claimed = claimAllowance(careAt(), dayKey(now, -120)).care;
    expect(claimed.allowanceDay).toBe('2026-03-11');

    const west = claimAllowance(claimed, dayKey(now + MINUTE, 300));
    expect(west.claimed).toBe(false);
    expect(west.care).toEqual(claimed);

    // Midnight in the new zone reaches the day already claimed.
    const nextLocalDay = claimAllowance(
      claimed,
      dayKey(Date.UTC(2026, 2, 11, 5, 0), 300),
    );
    expect(nextLocalDay.claimed).toBe(false);

    const dayAfter = claimAllowance(
      claimed,
      dayKey(Date.UTC(2026, 2, 12, 5, 0), 300),
    );
    expect(dayAfter.claimed).toBe(true);
    expect(dayAfter.care.allowanceDay).toBe('2026-03-12');
  });

  it('grants once when a timezone change jumps ahead to the next day', () => {
    // 20:00 on the 10th at UTC-5, then the same moment seen from UTC+2,
    // where it is already the 11th.
    const now = Date.UTC(2026, 2, 11, 1, 0);
    const claimed = claimAllowance(careAt(), dayKey(now, 300)).care;
    expect(claimed.allowanceDay).toBe('2026-03-10');

    const east = claimAllowance(claimed, dayKey(now + MINUTE, -120));
    expect(east.claimed).toBe(true);
    expect(east.care.treats).toBe(2 * DAILY_ALLOWANCE);

    const again = claimAllowance(east.care, dayKey(now + 2 * MINUTE, -120));
    expect(again.claimed).toBe(false);
  });

  it('claims the day even when the bank is full', () => {
    const start = careAt({ treats: TREAT_BANK_CAP });
    const result = claimAllowance(start, '2026-03-10');
    expect(result).toEqual({
      care: { ...start, allowanceDay: '2026-03-10' },
      claimed: true,
      granted: 0,
    });
  });

  it('grants only the part of the allowance that fits', () => {
    const result = claimAllowance(
      careAt({ treats: TREAT_BANK_CAP - 1 }),
      '2026-03-10',
    );
    expect(result.granted).toBe(1);
    expect(result.care.treats).toBe(TREAT_BANK_CAP);
  });

  it('stops at the cap after days of unspent allowances', () => {
    let care = careAt();
    for (const day of [
      '2026-03-10',
      '2026-03-11',
      '2026-03-12',
      '2026-03-13',
      '2026-03-14',
    ]) {
      care = claimAllowance(care, day).care;
    }
    expect(care.treats).toBe(TREAT_BANK_CAP);
  });

  it('does not change its input', () => {
    const start = careAt({ allowanceDay: '2026-03-09' });
    claimAllowance(start, '2026-03-10');
    claimAllowance(start, '2026-03-09');
    expect(start).toEqual(careAt({ allowanceDay: '2026-03-09' }));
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
    // Happiness 60 after five hours, 59.99... just after.
    expect(moodOf(start, T0 + 5 * HOUR)).toBe('happy');
    expect(moodOf(start, T0 + 5 * HOUR + MINUTE)).toBe('content');
    // Hunger 60 after seven and a half hours.
    expect(moodOf(start, T0 + 7.5 * HOUR)).toBe('hungry');
  });

  it('ends up sulking after long neglect, and no worse', () => {
    let care = initialCare(T0);
    let now = T0;
    for (let i = 0; i < 20; i += 1) {
      now += 24 * HOUR;
      care = advance(care, now);
    }
    expect(care.happiness).toBe(0);
    expect(care.hunger).toBe(100);
    expect(moodOf(care, now)).toBe('sulking');
  });

  it('does not change its input', () => {
    const start = careAt();
    moodOf(start, T0 + HOUR);
    expect(start).toEqual(careAt());
  });
});

describe('ending a sulk', () => {
  const worst = careAt({ happiness: 0, hunger: 100, treats: 1 });

  it('starts from a sulk', () => {
    expect(moodOf(worst, T0)).toBe('sulking');
  });

  it('one pet ends it, even from the worst state', () => {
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
    const later = T0 + 400 * HOUR;
    const result = pet(worst, later);
    expect(moodOf(worst, later)).toBe('sulking');
    expect(moodOf(result.care, later)).not.toBe('sulking');
  });

  it('holds until the comfort window ends, then sulks again if still neglected', () => {
    const comforted = pet(worst, T0).care;
    expect(moodOf(comforted, T0 + COMFORT_MS - 1)).not.toBe('sulking');
    expect(moodOf(comforted, T0 + COMFORT_MS)).toBe('sulking');
  });

  it('does not sulk after the window when it is no longer neglected', () => {
    const start = careAt({ happiness: 20, hunger: 70, treats: 1 });
    expect(moodOf(start, T0)).toBe('sulking');
    const fed = feed(start, T0).care;
    expect(moodOf(fed, T0 + COMFORT_MS)).toBe('content');
  });

  it('a refused pet or treat does not comfort', () => {
    const noTreats = careAt({ happiness: 0, hunger: 100, treats: 0 });
    expect(moodOf(feed(noTreats, T0).care, T0)).toBe('sulking');

    const full = careAt({ happiness: 0, hunger: 0, treats: 2 });
    expect(moodOf(feed(full, T0).care, T0)).toBe('sulking');

    // Only a clock that moved backwards can put a sulk inside the cooldown.
    const petted = pet(worst, T0).care;
    const rewound = { ...petted, comfortedUntil: 0 };
    const refused = pet(rewound, T0 + SECOND);
    expect(refused.accepted).toBe(false);
    expect(moodOf(refused.care, T0 + SECOND)).toBe('sulking');
  });

  it('ignores a comfort window too long to be real', () => {
    // Comforted, then the clock moved back a day: the window would last a
    // day and half an hour.
    const comforted = pet(worst, T0).care;
    const dayEarlier = T0 - 24 * HOUR;
    expect(moodOf(comforted, dayEarlier)).toBe('sulking');
    // A fresh pet comforts from the new time.
    const again = pet(comforted, dayEarlier);
    expect(again.accepted).toBe(true);
    expect(moodOf(again.care, dayEarlier)).not.toBe('sulking');
  });
});
