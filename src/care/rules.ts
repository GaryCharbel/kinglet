/**
 * The care rules: happiness, hunger and treats as pure functions of a state
 * and a time that is always passed in. Nothing here reads a clock, the page
 * or storage, and nothing changes its input: every function returns a new
 * state. The numbers live in `tuning.ts`.
 *
 * The functions expect a valid state. Anything read from storage goes
 * through `normalizeCare` first. A time that is not a finite number never
 * changes a state.
 */
import {
  ALLOWANCE_TRAVEL_DAYS,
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
} from './tuning';

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/** A local calendar day, as whole days since 1 January 1970 in local time. */
export type LocalDay = number;

export interface CareState {
  /** 0 (miserable) to 100 (delighted), as it was at `asOf`. */
  readonly happiness: number;
  /** 0 (full) to 100 (starving), as it was at `asOf`. */
  readonly hunger: number;
  /** The time, in ms since the epoch, the two levels were last brought up to date. */
  readonly asOf: number;
  /** Drift time already counted since the last accepted pet or treat, in ms. */
  readonly driftCountedMs: number;
  /** Treats in the bank: a whole number from 0 to the cap. */
  readonly treats: number;
  /** The local day the allowance was last claimed, or null if never. */
  readonly allowanceDay: LocalDay | null;
  /** Until this time, in ms since the epoch, it cannot sulk. Never comforted: 0, or `asOf` for a pet created before 1970. */
  readonly comfortedUntil: number;
  /** The time of the last accepted pet, or null if never petted. */
  readonly lastPetAt: number | null;
}

export type Mood = 'happy' | 'content' | 'hungry' | 'sulking';

/** A helper event that earns a treat. The daily allowance is not one: see `claimAllowance`. */
export type TreatSource = 'chest' | 'checks-passed';

/** Why a pet did not count. */
export type PetRefusal = 'cooldown' | 'invalid-time';

/** Why a treat was not eaten. */
export type FeedRefusal = 'no-treats' | 'full' | 'invalid-time';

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

/**
 * The outcome of an allowance claim. `care` is always the state to keep.
 * - `claimed`: the day was claimed; `granted` is what fitted in the bank.
 * - `already-claimed`: this day, or a day reached by timezone travel, is used up.
 * - `clock-corrected`: the stored day lay in the future, so it was reset to
 *   this day without a grant; the next local day can be claimed.
 * - `invalid-day`: the day was not a whole number; nothing changed.
 */
export type AllowanceClaim =
  | {
      readonly care: CareState;
      readonly outcome: 'claimed';
      readonly granted: number;
    }
  | {
      readonly care: CareState;
      readonly outcome: 'already-claimed' | 'clock-corrected' | 'invalid-day';
    };

const TREATS_BY_SOURCE: Readonly<Record<TreatSource, number>> = {
  chest: CHEST_TREATS,
  'checks-passed': CHECKS_PASSED_TREATS,
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clampLevel(value: number): number {
  return clamp(value, LEVEL_MIN, LEVEL_MAX);
}

function addTreats(care: CareState, amount: number): TreatGrant {
  const room = Math.max(0, TREAT_BANK_CAP - care.treats);
  const granted = Math.min(amount, room);
  return { care: { ...care, treats: care.treats + granted }, granted };
}

/** The state of a pet that has just arrived. A time that is not finite counts as 0. */
export function initialCare(now: number): CareState {
  const asOf = Number.isFinite(now) ? now : 0;
  return {
    happiness: START_HAPPINESS,
    hunger: START_HUNGER,
    asOf,
    driftCountedMs: 0,
    treats: START_TREATS,
    allowanceDay: null,
    // Never later than the start, so a start before 1970 is not comforted.
    comfortedUntil: Math.min(0, asOf),
    lastPetAt: null,
  };
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * Turns anything read from storage into a valid state. Missing or damaged
 * fields take their starting values; levels are clamped; treats become a
 * whole number within the bank; no time lies later than `now` allows, as if
 * the clock had moved backwards. When `now` is not finite the stored `asOf`
 * stands in for it, or 0 if that is damaged too.
 *
 * A state the rules produced, read at or after its own `asOf`, comes back
 * unchanged, whatever the era of its times.
 *
 * Only the fields of `CareState` are returned: anything else on the value is
 * dropped. A caller that stores more next to the care state, such as recent
 * operation ids, must keep it in a wrapper of its own.
 */
export function normalizeCare(value: unknown, now: number): CareState {
  const stored =
    typeof value === 'object' && value !== null
      ? (value as Partial<Record<keyof CareState, unknown>>)
      : {};
  const storedAsOf = finiteOr(stored.asOf, Number.NaN);
  const reference = Number.isFinite(now) ? now : finiteOr(storedAsOf, 0);
  const asOf = Number.isFinite(storedAsOf)
    ? Math.min(storedAsOf, reference)
    : reference;
  const lastPetAt =
    typeof stored.lastPetAt === 'number' && Number.isFinite(stored.lastPetAt)
      ? Math.min(stored.lastPetAt, asOf)
      : null;
  // A pet always comforts for longer than its cooldown; keeping that true
  // here means a sulking pet can always be petted.
  const comfortFloor =
    lastPetAt === null ? Number.NEGATIVE_INFINITY : lastPetAt + COMFORT_MS;
  const comfortedUntil = clamp(
    finiteOr(stored.comfortedUntil, Math.min(0, asOf)),
    comfortFloor,
    asOf + COMFORT_MS,
  );
  return {
    happiness: clampLevel(finiteOr(stored.happiness, START_HAPPINESS)),
    hunger: clampLevel(finiteOr(stored.hunger, START_HUNGER)),
    asOf,
    driftCountedMs: clamp(
      finiteOr(stored.driftCountedMs, 0),
      0,
      MAX_NEGLECT_MS,
    ),
    treats: clamp(
      Math.floor(finiteOr(stored.treats, START_TREATS)),
      0,
      TREAT_BANK_CAP,
    ),
    allowanceDay:
      typeof stored.allowanceDay === 'number' &&
      Number.isSafeInteger(stored.allowanceDay)
        ? stored.allowanceDay
        : null,
    comfortedUntil,
    lastPetAt,
  };
}

/**
 * Brings the levels up to `now`: happiness down and hunger up, in proportion
 * to the time since `asOf`. Drift stops once the neglect cap has been counted
 * since the last accepted pet or treat, so an absence gives the same result
 * however many steps it is observed in.
 *
 * A clock that moved backwards causes no drift and restarts from `now`; the
 * comfort window and the last pet are pulled back so that neither lies
 * further ahead than it could. If the clock then moves forwards again, the
 * time it covers twice is counted twice, still within the cap.
 *
 * A time that is not finite changes nothing.
 */
export function advance(care: CareState, now: number): CareState {
  if (!Number.isFinite(now)) {
    return { ...care };
  }
  const elapsed = now - care.asOf;
  if (elapsed < 0) {
    return {
      ...care,
      asOf: now,
      comfortedUntil: Math.min(care.comfortedUntil, now + COMFORT_MS),
      lastPetAt: care.lastPetAt === null ? null : Math.min(care.lastPetAt, now),
    };
  }
  const room = Math.max(0, MAX_NEGLECT_MS - care.driftCountedMs);
  const counted = Math.min(elapsed, room);
  const hours = counted / MS_PER_HOUR;
  return {
    ...care,
    happiness: clampLevel(care.happiness - HAPPINESS_DRIFT_PER_HOUR * hours),
    hunger: clampLevel(care.hunger + HUNGER_DRIFT_PER_HOUR * hours),
    asOf: now,
    driftCountedMs: care.driftCountedMs + counted,
  };
}

/**
 * A pet. Inside the cooldown after an accepted pet it is refused and changes
 * nothing but the drift. An accepted pet starts the neglect count again.
 */
export function pet(care: CareState, now: number): CareResult<PetRefusal> {
  if (!Number.isFinite(now)) {
    return { care: { ...care }, accepted: false, reason: 'invalid-time' };
  }
  const current = advance(care, now);
  // `advance` leaves the last pet at or before `now`.
  if (current.lastPetAt !== null && now - current.lastPetAt < PET_COOLDOWN_MS) {
    return { care: current, accepted: false, reason: 'cooldown' };
  }
  return {
    care: {
      ...current,
      happiness: clampLevel(current.happiness + PET_HAPPINESS),
      driftCountedMs: 0,
      lastPetAt: now,
      comfortedUntil: now + COMFORT_MS,
    },
    accepted: true,
  };
}

/**
 * A treat from the bank. Refused with nothing spent when the bank holds less
 * than one whole treat or when it is too full to eat. An accepted treat
 * starts the neglect count again.
 */
export function feed(care: CareState, now: number): CareResult<FeedRefusal> {
  if (!Number.isFinite(now)) {
    return { care: { ...care }, accepted: false, reason: 'invalid-time' };
  }
  const current = advance(care, now);
  if (!(current.treats >= 1)) {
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
      driftCountedMs: 0,
      treats: current.treats - 1,
      comfortedUntil: now + COMFORT_MS,
    },
    accepted: true,
  };
}

/** Adds the treats a helper event is worth, up to the bank cap. */
export function grantTreat(care: CareState, source: TreatSource): TreatGrant {
  return addTreats(care, TREATS_BY_SOURCE[source]);
}

/**
 * Grants the daily allowance once per local day; `day` comes from `localDay`.
 *
 * Only a day later than the last claimed one is claimed. A day a little
 * earlier is timezone travel and grants nothing. A day much earlier means
 * the clock was wrong when the stored day was claimed: the stored day is
 * reset without a grant, so the allowance is held back for one day at most.
 *
 * Known and accepted: a clock that briefly shows a date three or more days
 * back and then the real date again resets the stored day, so the real day
 * can be claimed a second time. The bank cap bounds what that gives, and
 * closing it would bring back a long lockout after a wrong clock.
 */
export function claimAllowance(care: CareState, day: LocalDay): AllowanceClaim {
  if (!Number.isSafeInteger(day)) {
    return { care: { ...care }, outcome: 'invalid-day' };
  }
  if (care.allowanceDay === null || day > care.allowanceDay) {
    const grant = addTreats(care, DAILY_ALLOWANCE);
    return {
      care: { ...grant.care, allowanceDay: day },
      outcome: 'claimed',
      granted: grant.granted,
    };
  }
  if (day < care.allowanceDay - ALLOWANCE_TRAVEL_DAYS) {
    return { care: { ...care, allowanceDay: day }, outcome: 'clock-corrected' };
  }
  return { care: { ...care }, outcome: 'already-claimed' };
}

/**
 * The mood at `now`, with drift applied. Neglect sulks unless it was petted
 * or fed recently; otherwise hunger shows before happiness. With a time that
 * is not finite it is the mood of the stored levels, never comforted.
 */
export function moodOf(care: CareState, now: number): Mood {
  const current = advance(care, now);
  const neglected =
    current.happiness < SULK_BELOW_HAPPINESS ||
    current.hunger > SULK_ABOVE_HUNGER;
  const comforted = Number.isFinite(now) && current.comfortedUntil > now;
  if (neglected && !comforted) return 'sulking';
  if (current.hunger >= HUNGRY_FROM_HUNGER) return 'hungry';
  if (current.happiness >= HAPPY_FROM_HAPPINESS) return 'happy';
  return 'content';
}

/**
 * The local calendar day at `now`, as whole days since 1 January 1970 in
 * local time. `tzOffsetMinutes` is what `Date.prototype.getTimezoneOffset`
 * returns: the minutes to add to local time to reach UTC, so it is negative
 * east of Greenwich. Returns null, and never throws, when either number is
 * not finite.
 */
export function localDay(
  now: number,
  tzOffsetMinutes: number,
): LocalDay | null {
  const day = Math.floor((now - tzOffsetMinutes * MS_PER_MINUTE) / MS_PER_DAY);
  return Number.isSafeInteger(day) ? day : null;
}
