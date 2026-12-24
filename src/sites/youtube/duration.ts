/**
 * Turns the duration texts YouTube shows into seconds. Every parser returns
 * `null` for anything it does not fully recognise: a wrong number is worse
 * than no number.
 */

const CLOCK = /^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})$/;
const ISO = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)(?:[.,]\d+)?S)?)?$/;
const SPOKEN =
  /^(?:(\d+)\s+hours?)?[,\s]*(?:(\d+)\s+minutes?)?[,\s]*(?:(\d+)\s+seconds?)?$/i;
const START_PLAIN = /^(\d+)s?$/;
const START_UNITS = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/;

/** Longer than any video; also keeps sums far from unsafe integers. */
const MAX_SECONDS = 60 * 24 * 60 * 60;

function tidy(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.replace(/\s+/g, ' ').trim();
  return trimmed === '' || trimmed.length > 64 ? null : trimmed;
}

function part(value: string | undefined): number {
  return value === undefined ? 0 : Number.parseInt(value, 10);
}

function bounded(seconds: number): number | null {
  return Number.isSafeInteger(seconds) && seconds >= 0 && seconds <= MAX_SECONDS
    ? seconds
    : null;
}

/** `4:05`, `0:19`, `1:02:03` (thumbnail badges, the player's time display). */
export function parseClockDuration(text: unknown): number | null {
  const match = CLOCK.exec(tidy(text) ?? '');
  if (!match) return null;
  const [, hours, minutes, seconds] = match;
  // With an hours part the minutes are always two digits: "1:2:03" is not a
  // duration the site writes.
  if (hours !== undefined && minutes?.length !== 2) return null;
  if (part(minutes) > 59 || part(seconds) > 59) return null;
  return bounded(part(hours) * 3600 + part(minutes) * 60 + part(seconds));
}

/** `PT214S`, `PT0M19S`, `PT1H2M3S` (the page's structured data). */
export function parseIsoDuration(text: unknown): number | null {
  const match = ISO.exec(tidy(text)?.toUpperCase() ?? '');
  if (!match) return null;
  const [, days, hours, minutes, seconds] = match;
  if ([days, hours, minutes, seconds].every((value) => value === undefined)) {
    return null;
  }
  return bounded(
    part(days) * 86400 +
      part(hours) * 3600 +
      part(minutes) * 60 +
      part(seconds),
  );
}

/**
 * `3 minutes, 45 seconds` (a badge's accessible label). English only: in any
 * other interface language this returns `null` and the caller goes without.
 */
export function parseSpokenDuration(text: unknown): number | null {
  const match = SPOKEN.exec(tidy(text) ?? '');
  if (!match) return null;
  const [, hours, minutes, seconds] = match;
  if ([hours, minutes, seconds].every((value) => value === undefined)) {
    return null;
  }
  return bounded(part(hours) * 3600 + part(minutes) * 60 + part(seconds));
}

/** Any duration text shown on the page: clock form first, then spoken. */
export function parseDurationText(text: unknown): number | null {
  return parseClockDuration(text) ?? parseSpokenDuration(text);
}

/** The `t=` start time of a watch address: `125`, `125s`, `2m5s`, `1h2m3s`. */
export function parseStartTime(text: unknown): number | null {
  const value = tidy(text)?.toLowerCase() ?? '';
  const plain = START_PLAIN.exec(value);
  if (plain) return bounded(part(plain[1]));
  const match = START_UNITS.exec(value);
  if (!match || value === '') return null;
  const [, hours, minutes, seconds] = match;
  return bounded(part(hours) * 3600 + part(minutes) * 60 + part(seconds));
}

/**
 * The one rounding rule for every duration and position: whole seconds,
 * rounded down, as the clock on the page shows them. `null` for anything
 * that is not a finite, non-negative number (a live stream reports
 * infinity).
 */
export function floorSeconds(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? bounded(Math.floor(value))
    : null;
}
