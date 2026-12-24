/**
 * The care rules: happiness, hunger and treats as pure functions of a state
 * and a time that is always passed in. Nothing here reads a clock, the page
 * or storage, and nothing changes its input: every function returns a new
 * state. The numbers live in `tuning.ts`.
 */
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
  LEVEL_MAX,
  LEVEL_MIN,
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
} from './tuning';

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_MINUTE = 60 * 1000;

/** A local calendar day as `yyyy-MM-dd`. */
export type DayKey = string;

export interface CareState {
  /** 0 (miserable) to 100 (delighted), as it was at `asOf`. */
  readonly happiness: number;
  /** 0 (full) to 100 (starving), as it was at `asOf`. */
  readonly hunger: number;
  /** The time, in ms since the epoch, the two levels were last brought up to date. */
  readonly asOf: number;
  /** Treats in the bank. */
  readonly treats: number;
  /** The local day the allowance was last claimed, or null if never. */
  readonly allowanceDay: DayKey | null;
  /** Until this time, in ms since the epoch, it cannot sulk. 0 if never comforted. */
  readonly comfortedUntil: number;
  /** The time of the last accepted pet, or null if never petted. */
  readonly lastPetAt: number | null;
}

export type Mood = 'happy' | 'content' | 'hungry' | 'sulking';

/** Where a treat comes from. */
export type TreatSource = 'allowance' | 'chest' | 'checks-passed';

/** Why a pet did not count. */
export type PetRefusal = 'cooldown';

/** Why a treat was not eaten. */
export type FeedRefusal = 'no-treats' | 'full';

/**
 * The outcome of an action. `care` is always the state to keep: on a refusal
 * it is the input brought up to date, with nothing spent.
 */
export type CareResult<Refusal extends string> =
  | { readonly care: CareState; readonly accepted: true }
  | {
      readonly care: CareState;
      readonly accepted: false;
      readonly reason: Refusal;
    };

export interface TreatGrant {
  readonly care: CareState;
  /** Treats actually added, after the bank cap. */
  readonly granted: number;
}

export interface AllowanceClaim {
  readonly care: CareState;
  /** True when this call claimed the day, even if the bank had no room. */
  readonly claimed: boolean;
  /** Treats actually added, after the bank cap. */
  readonly granted: number;
}

const TREATS_BY_SOURCE: Readonly<Record<TreatSource, number>> = {
  allowance: DAILY_ALLOWANCE,
  chest: CHEST_TREATS,
  'checks-passed': CHECKS_PASSED_TREATS,
};

function clampLevel(value: number): number {
  return Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, value));
}

/** The state of a pet that has just arrived. */
export function initialCare(now: number): CareState {
  return {
    happiness: START_HAPPINESS,
    hunger: START_HUNGER,
    asOf: now,
    treats: START_TREATS,
    allowanceDay: null,
    comfortedUntil: 0,
    lastPetAt: null,
  };
}

/**
 * Brings the levels up to `now`: happiness down and hunger up, in proportion
 * to the time since `asOf`. One step never counts more than the capped gap.
 * A clock that moved backwards causes no drift and restarts from `now`.
 */
export function advance(care: CareState, now: number): CareState {
  const elapsed = now - care.asOf;
  if (!(elapsed > 0)) {
    return { ...care, asOf: now };
  }
  const hours = Math.min(elapsed, MAX_DRIFT_GAP_MS) / MS_PER_HOUR;
  return {
    ...care,
    happiness: clampLevel(care.happiness - HAPPINESS_DRIFT_PER_HOUR * hours),
    hunger: clampLevel(care.hunger + HUNGER_DRIFT_PER_HOUR * hours),
    asOf: now,
  };
}

/**
 * A pet. Inside the cooldown after an accepted pet it is refused and changes
 * nothing. A last pet that lies in the future (the clock moved backwards)
 * does not count as a cooldown.
 */
export function pet(care: CareState, now: number): CareResult<PetRefusal> {
  const current = advance(care, now);
  if (current.lastPetAt !== null) {
    const sincePet = now - current.lastPetAt;
    if (sincePet >= 0 && sincePet < PET_COOLDOWN_MS) {
      return { care: current, accepted: false, reason: 'cooldown' };
    }
  }
  return {
    care: {
      ...current,
      happiness: clampLevel(current.happiness + PET_HAPPINESS),
      lastPetAt: now,
      comfortedUntil: now + COMFORT_MS,
    },
    accepted: true,
  };
}

/**
 * A treat from the bank. Refused with nothing spent when the bank is empty
 * or when it is too full to eat.
 */
export function feed(care: CareState, now: number): CareResult<FeedRefusal> {
  const current = advance(care, now);
  if (current.treats <= 0) {
    return { care: current, accepted: false, reason: 'no-treats' };
  }
  if (current.hunger < FULL_BELOW_HUNGER) {
    return { care: current, accepted: false, reason: 'full' };
  }
  return {
    care: {
      ...current,
      hunger: clampLevel(current.hunger - TREAT_HUNGER_RELIEF),
      happiness: clampLevel(current.happiness + TREAT_HAPPINESS),
      treats: current.treats - 1,
      comfortedUntil: now + COMFORT_MS,
    },
    accepted: true,
  };
}

/** Adds the treats a source is worth, up to the bank cap. */
export function grantTreat(care: CareState, source: TreatSource): TreatGrant {
  const room = Math.max(0, TREAT_BANK_CAP - care.treats);
  const granted = Math.min(TREATS_BY_SOURCE[source], room);
  return { care: { ...care, treats: care.treats + granted }, granted };
}

/**
 * Grants the daily allowance once per local day. Only a day later than the
 * last claimed one counts, so repeating the call, or going back a day by
 * changing timezone, grants nothing.
 */
export function claimAllowance(care: CareState, day: DayKey): AllowanceClaim {
  if (care.allowanceDay !== null && day <= care.allowanceDay) {
    return { care: { ...care }, claimed: false, granted: 0 };
  }
  const grant = grantTreat(care, 'allowance');
  return {
    care: { ...grant.care, allowanceDay: day },
    claimed: true,
    granted: grant.granted,
  };
}

function isComforted(care: CareState, now: number): boolean {
  const left = care.comfortedUntil - now;
  // A window longer than the tuned one can only come from a clock that moved
  // backwards, and must not hold off a sulk for longer than intended.
  return left > 0 && left <= COMFORT_MS;
}

/**
 * The mood at `now`, with drift applied. Neglect sulks unless it was petted
 * or fed recently; otherwise hunger shows before happiness.
 */
export function moodOf(care: CareState, now: number): Mood {
  const current = advance(care, now);
  const neglected =
    current.happiness < SULK_BELOW_HAPPINESS ||
    current.hunger > SULK_ABOVE_HUNGER;
  if (neglected && !isComforted(current, now)) return 'sulking';
  if (current.hunger >= HUNGRY_FROM_HUNGER) return 'hungry';
  if (current.happiness >= HAPPY_FROM_HAPPINESS) return 'happy';
  return 'content';
}

/**
 * The local calendar day at `now`. `tzOffsetMinutes` is what
 * `Date.prototype.getTimezoneOffset` returns: the minutes to add to local
 * time to reach UTC, so it is negative east of Greenwich.
 */
export function dayKey(now: number, tzOffsetMinutes: number): DayKey {
  const local = new Date(now - tzOffsetMinutes * MS_PER_MINUTE);
  return local.toISOString().slice(0, 10);
}
