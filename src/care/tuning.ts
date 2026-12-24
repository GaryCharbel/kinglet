/**
 * Every number the care rules use. Change the feel of the pet here and
 * nowhere else: the rules read these and hold no numbers of their own.
 */

/** Lowest value happiness and hunger can take. */
export const LEVEL_MIN = 0;

/** Highest value happiness and hunger can take. */
export const LEVEL_MAX = 100;

/** Happiness a new pet starts with. */
export const START_HAPPINESS = 70;

/** Hunger a new pet starts with. */
export const START_HUNGER = 30;

/** Treats a new pet starts with, before its first daily allowance. */
export const START_TREATS = 0;

/** Happiness lost per hour of drift. */
export const HAPPINESS_DRIFT_PER_HOUR = 2;

/** Hunger gained per hour of drift. */
export const HUNGER_DRIFT_PER_HOUR = 4;

/** Longest gap one drift step counts, so a long absence only causes a sulk. */
export const MAX_DRIFT_GAP_MS = 12 * 60 * 60 * 1000;

/** Happiness gained from one accepted pet. */
export const PET_HAPPINESS = 8;

/** Time after an accepted pet during which further pets do not count. */
export const PET_COOLDOWN_MS = 30 * 1000;

/** Hunger removed by one treat. */
export const TREAT_HUNGER_RELIEF = 40;

/** Happiness gained from one treat. */
export const TREAT_HAPPINESS = 15;

/** Hunger under this value means full: a treat is refused and not spent. */
export const FULL_BELOW_HUNGER = 10;

/** Treats granted once per local day. */
export const DAILY_ALLOWANCE = 3;

/** Treats granted when a bonus chest is collected. */
export const CHEST_TREATS = 1;

/** Treats granted when a watched set of checks passes. */
export const CHECKS_PASSED_TREATS = 1;

/** Most treats the bank can hold; anything granted above it is lost. */
export const TREAT_BANK_CAP = 9;

/** Happiness under this value makes it sulk. */
export const SULK_BELOW_HAPPINESS = 25;

/** Hunger over this value makes it sulk. */
export const SULK_ABOVE_HUNGER = 80;

/** Time after an accepted pet or treat during which it cannot sulk. */
export const COMFORT_MS = 30 * 60 * 1000;

/** Hunger at or over this value shows as hungry, when it is not sulking. */
export const HUNGRY_FROM_HUNGER = 60;

/** Happiness at or over this value shows as happy, when it is not hungry. */
export const HAPPY_FROM_HAPPINESS = 60;
