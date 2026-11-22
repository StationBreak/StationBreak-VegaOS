// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { LineupDefaults } from "./lineupDefaults";

// Catalog 12, the seasonal band (#592): a yearly window of calendar days and the seasons a recipe can air in (`Season.kt`).

/**
 * A yearly window of calendar days, month and day each way, both ends in it. It never wraps the year end (a window across
 * New Year would be two). February 29 is no special case: a window holds it only by holding the days around it.
 */
export interface SeasonWindow {
  readonly startMonth: number;
  readonly startDay: number;
  readonly endMonth: number;
  readonly endDay: number;
}

// February has 29: a window may name the leap day, which is no special case.
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTH_STEP = 100;

function monthDay(month: number, day: number): number {
  return month * MONTH_STEP + day;
}

/** The window of `input`. Throws `RangeError` where the Kotlin `init` block's `require` fails. */
export function createSeasonWindow(input: SeasonWindow): SeasonWindow {
  const { startMonth, startDay, endMonth, endDay } = input;
  const monthOk = (m: number) => Number.isInteger(m) && m >= 1 && m <= 12;
  const dayOk = (d: number) => Number.isInteger(d) && d >= 1 && d <= 31;
  if (!(monthOk(startMonth) && monthOk(endMonth))) {
    throw new RangeError("The month is 1 to 12");
  }
  if (!(dayOk(startDay) && dayOk(endDay))) {
    throw new RangeError("The day is 1 to 31");
  }
  if (!(
    startDay <= (DAYS_IN_MONTH[startMonth - 1] as number) &&
    endDay <= (DAYS_IN_MONTH[endMonth - 1] as number)
  )) {
    throw new RangeError("The day is not in the month");
  }
  if (monthDay(startMonth, startDay) > monthDay(endMonth, endDay)) {
    throw new RangeError("A window does not wrap the year end");
  }
  return { ...input };
}

/** Whether the calendar day `month`/`day` is in `window`. */
export function seasonWindowContains(
  window: SeasonWindow,
  month: number,
  day: number,
): boolean {
  const at = monthDay(month, day);
  return (
    at >= monthDay(window.startMonth, window.startDay) &&
    at <= monthDay(window.endMonth, window.endDay)
  );
}

/**
 * The seasons a recipe can air in. A seasonal recipe's pool is empty outside its window, so the planner finds nothing to
 * home on it and the channel goes to the shelf (reason empty) like any unqualified one, and comes back by itself when the
 * window opens. The windows are the named defaults in `LineupDefaults`.
 */
export const SEASONS = ["christmas", "halloween"] as const;
export type Season = (typeof SEASONS)[number];

/** The name of a season as the frozen fingerprint writes it (the Kotlin enum's `name`). */
export const SEASON_NAME: Readonly<Record<Season, string>> = {
  christmas: "Christmas",
  halloween: "Halloween",
};

// Every season has its window, so a new season is a compile error here until it has one. Each window goes through
// `createSeasonWindow`, so a shipped window that wraps the year or names a day the month lacks fails at load.
const WINDOWS: Readonly<Record<Season, SeasonWindow>> = {
  christmas: createSeasonWindow(LineupDefaults.CHRISTMAS_SEASON),
  halloween: createSeasonWindow(LineupDefaults.HALLOWEEN_SEASON),
};

/** The window of `season`. */
export function seasonWindowOf(season: Season): SeasonWindow {
  return WINDOWS[season];
}

const MS_PER_MINUTE = 60_000n;
const MS_PER_DAY = 86_400_000n;

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

/**
 * Whether the broadcast day that starts at `dayStartMs` is in `season`, by the viewer's calendar: the lineup's standard
 * offset (`utcOffsetMinutes`) gives the date of the day's start (06:00 local, so the date is the day's). A pure function
 * of the day, never a clock read, so every TV agrees.
 */
export function seasonContains(
  season: Season,
  dayStartMs: bigint,
  utcOffsetMinutes: number,
): boolean {
  const local = dayStartMs + BigInt(utcOffsetMinutes) * MS_PER_MINUTE;
  const [month, day] = monthAndDayOf(floorDiv(local, MS_PER_DAY));
  return seasonWindowContains(seasonWindowOf(season), month, day);
}

/**
 * The month (1 to 12) and day of the civil date `epochDay` days after 1970-01-01 (Howard Hinnant's days-to-civil), in the
 * proleptic Gregorian calendar.
 */
export function monthAndDayOf(epochDay: bigint): [number, number] {
  const z = epochDay + 719_468n;
  const era = floorDiv(z, 146_097n);
  const dayOfEra = z - era * 146_097n;
  const yearOfEra =
    (dayOfEra - dayOfEra / 1_460n + dayOfEra / 36_524n - dayOfEra / 146_096n) /
    365n;
  const dayOfYear =
    dayOfEra - (365n * yearOfEra + yearOfEra / 4n - yearOfEra / 100n);
  const shifted = (5n * dayOfYear + 2n) / 153n;
  const day = Number(dayOfYear - (153n * shifted + 2n) / 5n + 1n);
  const month = Number(shifted < 10n ? shifted + 3n : shifted - 9n);
  return [month, day];
}
