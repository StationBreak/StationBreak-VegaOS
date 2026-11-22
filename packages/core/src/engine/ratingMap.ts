// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ratingRank } from "../rules/rating";

// Ported from RatingMap.kt. The rating map of the tier holds (ADR-0028, #987): a free-form rating string to a level of
// one shared age ladder, or null for unknown or unrated, which the holds read as adult. The levels are `RATING_LEVELS`, in
// the order of the rules format's ladder tiers, so a level is the same number as `ratingRank` gives a US name. It is
// US-first: only the MPAA film and US TV Parental Guidelines names, a few owner-defined entries and bare minimum ages map;
// every other country's names are unknown until a licensed table lands (#987). Frozen under `KID_HOLD_VERSION_NAME`. Pure.
//
// Parse order (#987): (1) null, and the unrated spellings once cleaned (`UNRATED`), are unknown. (2) Clean: trim U+0020 from
// both ends, upper-case ASCII a-z only, turn an en dash (U+2013) into a hyphen, drop a leading `RATED `. (3) The whole
// string against the US names (`ALIASES`, then the rules ladder, descriptor suffixes included), so `TV-14` never reads as a
// country code. (4) A country prefix (`DE-12`, `GB:15`), looked up in `COUNTRY_TABLES`. (5) A list split on `/` takes its
// highest level, and is unknown if any part is. (6) A bare minimum age (`6`, `12+`) rounds up to the next level. (7)
// Anything else is unknown.

/** The shared ladder, lowest first: index 0 is `ALL`, 7 is `X`. Kid levels are 0 and 1, family up to 2. */
export const RATING_LEVELS: readonly string[] = [
  "ALL",
  "7",
  "10",
  "13",
  "14",
  "16",
  "18",
  "X",
];

/** The spellings that mean unrated, after cleaning. `Approved` is unrated here, unlike on the rules ladder. */
export const UNRATED: ReadonlySet<string> = new Set([
  "NR",
  "NOT RATED",
  "UNRATED",
  "PASSED",
  "APPROVED",
]);

/**
 * Owner-defined US entries the rules ladder lacks (#987): GP like PG, `PG13` as PG-13, XXX explicit, and the ambiguous
 * letters at their strictest reading (C and M are 16, A is adult).
 */
export const ALIASES: ReadonlyMap<string, number> = new Map([
  ["GP", 2],
  ["PG13", 3],
  ["XXX", 7],
  ["C", 5],
  ["M", 5],
  ["A", 6],
]);

// #987: licensed per-country tables (code or name to rating to level) land here; empty until one is licensed.
const COUNTRY_TABLES: ReadonlyMap<
  string,
  ReadonlyMap<string, number>
> = new Map();

// The highest age of each level up to 16; an age above the last is 18.
const AGE_CEILINGS = [0, 7, 10, 13, 14, 17];
const LEVEL_18 = 6;
const MAX_AGE_DIGITS = 2;
const RATED = "RATED ";

function trimSpaces(s: string): string {
  let start = 0;
  let end = s.length;
  while (start < end && s.charCodeAt(start) === 0x20) start++;
  while (end > start && s.charCodeAt(end - 1) === 0x20) end--;
  return s.slice(start, end);
}

function clean(raw: string): string {
  let upper = "";
  for (const c of trimSpaces(raw)) {
    const code = c.charCodeAt(0);
    if (c.length === 1 && code >= 0x61 && code <= 0x7a) {
      upper += String.fromCharCode(code - 0x20);
    } else if (c === "–") {
      upper += "-";
    } else {
      upper += c;
    }
  }
  return upper.startsWith(RATED)
    ? trimSpaces(upper.slice(RATED.length))
    : upper;
}

function usLevel(key: string): number | null {
  const alias = ALIASES.get(key);
  if (alias !== undefined) return alias;
  return key === "APPROVED" ? null : ratingRank(key);
}

// The cut is a code-unit index (a scan of `key`, not of its code points), because the slices below are by code unit (#215).
function separatorIndex(key: string): number {
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    if (c === 0x2d || c === 0x3a || c === 0x2f) return i;
  }
  return -1;
}

/**
 * The level of a `COUNTRY-RATING` key against `tables`; `countryLevel` over the shipped (empty) tables.
 * @internal Exported for tests only. A real table must hold levels 0..`RATING_LEVELS.length - 1`.
 */
export function countryLevelIn(
  key: string,
  tables: ReadonlyMap<string, ReadonlyMap<string, number>>,
): number | null {
  const cut = separatorIndex(key);
  if (cut <= 0) return null;
  const table = tables.get(trimSpaces(key.slice(0, cut)));
  return table?.get(trimSpaces(key.slice(cut + 1))) ?? null;
}

function countryLevel(key: string): number | null {
  return countryLevelIn(key, COUNTRY_TABLES);
}

function listLevel(key: string): number | null {
  let highest = -1;
  for (const part of key.split("/")) {
    const trimmed = trimSpaces(part);
    const level = usLevel(trimmed) ?? ageLevel(trimmed);
    if (level === null) return null;
    if (level > highest) highest = level;
  }
  return highest;
}

function ageLevel(key: string): number | null {
  const digits = key.endsWith("+") ? key.slice(0, -1) : key;
  if (digits.length === 0 || digits.length > MAX_AGE_DIGITS) return null;
  if (!/^[0-9]+$/.test(digits)) return null;
  const age = Number(digits);
  const level = AGE_CEILINGS.findIndex((ceiling) => age <= ceiling);
  return level < 0 ? LEVEL_18 : level;
}

/** The level (0 to 7) of `raw`, or null when it is absent, unrated or unknown. */
export function ratingLevelOf(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const key = clean(raw);
  if (key.length === 0 || UNRATED.has(key)) return null;
  return (
    usLevel(key) ??
    countryLevel(key) ??
    (key.includes("/") ? listLevel(key) : ageLevel(key))
  );
}
