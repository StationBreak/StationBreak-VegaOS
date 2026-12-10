// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// HOURS OF OPERATION (Pro in the reference: ADR-0033 and `core/domain/.../hours/` Hours.kt, HoursCodec.kt, HoursOfOperation.kt, AudienceLockView.kt): a
// weekly schedule of periods, each a day, a start, an end and a level. While a period is on, the TV shows what its level allows: the more restrictive
// of the period and the Family Mode lock, and the PIN overrides the period (the lock off with a PIN set is grown-up access, even in Off Air).
// Pure over local wall-clock values: no clock is read here. Nothing is hidden for good: the lock's filters leave channels out, so they return when the
// period ends. An empty schedule, or Pro off, is no hours.

import { KIDS_CAPS, type KidsCap, type KidsLockState } from "./kidsLockState";

/**
 * Who the TV is for at a moment, least restrictive first (this order is how they compare; reference `AudienceLevel`): the cap levels are the
 * lock's caps (`kids` is the Tots band, 1 to 33; `family` Kids, to 66; `teen` Teens, to 99), `adult` shows everything and `offAir` nothing.
 */
export const AUDIENCE_LEVELS = Object.freeze([
  "adult",
  "teen",
  "family",
  "kids",
  "offAir",
] as const);
export type AudienceLevel = (typeof AUDIENCE_LEVELS)[number];

// The names the reference stores (`AudienceLevel.name`), so a schedule means the same in either file.
const STORED_NAMES: Readonly<Record<AudienceLevel, string>> = Object.freeze({
  adult: "Adult",
  teen: "Teen",
  family: "Family",
  kids: "Kids",
  offAir: "OffAir",
});

export function moreRestrictive(a: AudienceLevel, b: AudienceLevel) {
  return AUDIENCE_LEVELS.indexOf(b) > AUDIENCE_LEVELS.indexOf(a) ? b : a;
}

const MINUTES_PER_DAY = 24 * 60;

/**
 * One stretch of one day: `day` is ISO (1 Monday to 7 Sunday), from `startMinute` (0 to 1439, minute of the local day) up to but not including
 * `endMinute` (0 to 1440). An end before the start runs overnight into the next day; a period belongs to the day it starts on. Start equal to end is
 * refused, not read as all day.
 */
export interface HoursPeriod {
  readonly day: number;
  readonly startMinute: number;
  readonly endMinute: number;
  readonly level: AudienceLevel;
}

const whole = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;

/** Whether `p` is a real period (the reference's `require`s): every field in range and a start that differs from the end. */
export function isHoursPeriod(p: unknown): p is HoursPeriod {
  if (typeof p !== "object" || p === null) return false;
  const q = p as Record<string, unknown>;
  return (
    whole(q.day, 1, 7) &&
    whole(q.startMinute, 0, MINUTES_PER_DAY - 1) &&
    whole(q.endMinute, 0, MINUTES_PER_DAY) &&
    q.startMinute !== q.endMinute &&
    AUDIENCE_LEVELS.includes(q.level as AudienceLevel)
  );
}

function covers(p: HoursPeriod, day: number, minute: number): boolean {
  if (p.endMinute > p.startMinute) {
    return day === p.day && minute >= p.startMinute && minute < p.endMinute;
  }
  // Overnight: the rest of its own day, then the start of the next.
  return (
    (day === p.day && minute >= p.startMinute) ||
    (day === (p.day % 7) + 1 && minute < p.endMinute)
  );
}

/** The weekly schedule, in no order. Empty means no hours. */
export type HoursSchedule = readonly HoursPeriod[];

/**
 * The level the schedule sets at `minute` of the local ISO `day`, or null when no period covers it. Periods that overlap resolve to the most
 * restrictive of them. Local time, so a clock change (DST) never needs handling here.
 */
export function levelAt(
  schedule: HoursSchedule,
  day: number,
  minute: number,
): AudienceLevel | null {
  let level: AudienceLevel | null = null;
  for (const p of schedule) {
    if (covers(p, day, minute)) {
      level = level === null ? p.level : moreRestrictive(level, p.level);
    }
  }
  return level;
}

/**
 * The level the schedule sets at `ms` (epoch milliseconds, the device's clock), in the device's own time zone, or null: no period covers it, or
 * `entitled` is false. Reference: with Pro off the schedule is inert, and what is stored is kept. A time that is not a real date is null (no hours).
 */
export function periodAt(
  schedule: HoursSchedule,
  ms: number,
  entitled: boolean,
): AudienceLevel | null {
  if (!entitled) return null;
  const at = new Date(ms);
  if (Number.isNaN(at.getTime())) return null;
  // JS Sunday is 0; ISO Sunday is 7.
  const day = at.getDay() === 0 ? 7 : at.getDay();
  return levelAt(schedule, day, at.getHours() * 60 + at.getMinutes());
}

const CAP_OF: Readonly<Partial<Record<AudienceLevel, KidsCap>>> = Object.freeze(
  { kids: "kids", family: "family", teen: "teen" },
);

/**
 * The lock the guide and live TV read (reference `effectiveAudience` and `AudienceLockView`): the more restrictive of the `period` level and the
 * real lock; a lock that is off is no limit. While the PIN has unlocked the TV (lock off with a PIN set) the PIN overrides the period. A level
 * with a cap is the lock on at that cap, Adult is the lock off, Off Air is the lock on with `offAir` set, which allows no channel. With no period
 * this is `lock` itself, so free behaviour does not change.
 */
export function effectiveLock(
  period: AudienceLevel | null,
  lock: KidsLockState,
): KidsLockState {
  if (period === null) return lock;
  // Anything but a real `false` is the lock on (the lock fails closed).
  const lockOn = lock.enabled !== false;
  if (!lockOn && lock.pinSet === true) return lock;
  const lockLevel: AudienceLevel = lockOn
    ? KIDS_CAPS.includes(lock.cap)
      ? lock.cap
      : "kids"
    : "adult";
  const level = moreRestrictive(period, lockLevel);
  if (level === "adult") return { ...lock, enabled: false };
  if (level === "offAir") return { ...lock, enabled: true, offAir: true };
  return { ...lock, enabled: true, cap: CAP_OF[level] ?? "kids" };
}

const VERSION = 1;
// Far more than anyone sets (48 a day): a file with more is damaged, not a schedule, and is not walked period by period.
const MAX_PERIODS = 7 * 48;

/** The stored form: `{"v":1,"periods":[{"d":1,"s":1320,"e":360,"l":"Kids"}]}`, the reference's `HoursCodec` format. */
export function encodeHours(schedule: HoursSchedule): string {
  return JSON.stringify({
    v: VERSION,
    periods: schedule.map((p) => ({
      d: p.day,
      s: p.startMinute,
      e: p.endMinute,
      l: STORED_NAMES[p.level],
    })),
  });
}

/** The schedule stored in `text`. Never throws: absent, damaged, newer-version or out-of-range input is no schedule (so a bad file can only mean no hours). */
export function decodeHours(text: string | null): HoursSchedule {
  if (text === null) return [];
  try {
    const file: unknown = JSON.parse(text);
    if (typeof file !== "object" || file === null) return [];
    const { v, periods } = file as { v?: unknown; periods?: unknown };
    if (v !== VERSION || !Array.isArray(periods)) return [];
    if (periods.length > MAX_PERIODS) return [];
    const out: HoursPeriod[] = [];
    for (const raw of periods as unknown[]) {
      const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<
        string,
        unknown
      >;
      const level = AUDIENCE_LEVELS.find((l) => STORED_NAMES[l] === r.l);
      const p = { day: r.d, startMinute: r.s, endMinute: r.e, level };
      // One bad period makes the whole file no schedule, as in the reference (its decode throws and reads as empty).
      if (!isHoursPeriod(p)) return [];
      out.push(p);
    }
    return out;
  } catch {
    return [];
  }
}
