// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ANDROID_TV_SYSTEMS } from "./androidTvRatingSystems";
import { BOARD_PREFIXES, BOARD_RATINGS_BY_SYSTEM } from "./boardRatings";
import { EXPLICIT } from "./ratingMap";

// Ported from CountryRatingTables.kt. The country tables of the rating map (`kid-hold-10`, #987): the Android TV XML's
// systems by country code, then spelling, to a ladder level, with StationBreak's overrides, and the age rounding the bare
// ages of the rating map share. Built once from the data. Pure.

/**
 * StationBreak's decisions on top of the XML, by country and spelling. AU PG is 10, like US PG: owner decision, the XML's
 * age hint (15) is not used, nor any other source's. The rest fail up from a hint the rating's own name contradicts: NZ
 * PGR (parental guidance) and SG PG are 10, not the XML's 0; NZ AO (adults only) is explicit like the `AO` alias, not 0;
 * ES X (X-Rated) is explicit, not 18. The adult-only labels AU R, SG R21 and TH 19 are explicit (level 7); KR 19 and JP
 * 19 and 20 read 18 (Adult, no override). The boards of `boardRatings.ts` add the ones the XML lacks.
 */
const OVERRIDES: ReadonlyMap<string, ReadonlyMap<string, number>> = new Map([
  [
    "AU",
    new Map([
      ["PG", 2],
      ["R", 7],
    ]),
  ],
  ["TH", new Map([["19", 7]])],
  [
    "NZ",
    new Map([
      ["PGR", 2],
      ["AO", 7],
    ]),
  ],
  [
    "SG",
    new Map([
      ["PG", 2],
      ["R21", 7],
    ]),
  ],
  [
    "ES",
    new Map([
      ["X", 7],
      ["X-RATED", 7],
    ]),
  ],
]);

// Exempt (Canada's news, sports and talk) is not a classification: unknown, like NR, not the XML's age 0.
const EXEMPT: ReadonlySet<string> = new Set(["E", "EXEMPT"]);

// The highest age of each level up to 16; an age above the last is 18, so 17 is level 6 (`kid-hold-14`, #1006).
const AGE_CEILINGS = [0, 7, 10, 13, 14, 16];
const LEVEL_18 = 6;
const MAX_AGE_DIGITS = 2;
const COUNTRY_CODE_LENGTH = 2;

/** Whether `key` is a minimum age: one or two digits, with or without a `+`. */
export function isAge(key: string): boolean {
  const digits = key.endsWith("+") ? key.slice(0, -1) : key;
  return (
    digits.length > 0 &&
    digits.length <= MAX_AGE_DIGITS &&
    /^[0-9]+$/.test(digits)
  );
}

/** The level of `age`, rounded up (fail up): 8 is 10, not 7; an age above 16 is 18. */
export function ageRung(age: number): number {
  const level = AGE_CEILINGS.findIndex((ceiling) => age <= ceiling);
  return level < 0 ? LEVEL_18 : level;
}

// A spelling with spaces also matches without them (`SAM13`), and an age also with a `+` (`DE-12+`).
function spellingsOf(name: string): string[] {
  const out = [name, name.replace(/ /g, "")];
  if (isAge(name) && !name.endsWith("+")) out.push(`${name}+`);
  return out;
}

// Country code to spelling to level: the age hint rounded up to the next level, or the override. Two systems of one
// country that share a spelling take the higher level.
const TABLES: ReadonlyMap<string, ReadonlyMap<string, number>> = (() => {
  const tables = new Map<string, Map<string, number>>();
  const tableOf = (code: string): Map<string, number> => {
    let table = tables.get(code);
    if (table === undefined) {
      table = new Map();
      tables.set(code, table);
    }
    return table;
  };
  for (const system of ANDROID_TV_SYSTEMS) {
    for (const country of system.countries) {
      const table = tableOf(country);
      for (const rating of system.ratings) {
        for (const name of rating.names) {
          if (EXEMPT.has(name)) continue;
          const level =
            OVERRIDES.get(country)?.get(name) ?? ageRung(rating.ageHint);
          for (const key of spellingsOf(name)) {
            table.set(key, Math.max(table.get(key) ?? level, level));
          }
        }
      }
    }
  }
  for (const [system, ratings] of BOARD_RATINGS_BY_SYSTEM) {
    const table = tableOf(system);
    for (const [name, level] of ratings) {
      for (const key of spellingsOf(name)) table.set(key, level);
    }
  }
  return tables;
})();

// The spellings of TABLES that need no country prefix, at the highest level of any country that has them: not a bare
// number (an age, which the rating map caps at Family), not a single letter (`P`, `C`, `L` mean different things in each
// country), and not a name that is Explicit on its own (`EXPLICIT`: `R18`, `R18+`, `X18+`), whose level stays unknown.
// Built on first use, because `EXPLICIT` lives in `ratingMap.ts`, which imports this file.
let unprefixed: ReadonlyMap<string, number> | null = null;

function unprefixedTable(): ReadonlyMap<string, number> {
  if (unprefixed === null) {
    const map = new Map<string, number>();
    for (const table of TABLES.values()) {
      for (const [key, level] of table) {
        if (key.length > 1 && !isAge(key) && !EXPLICIT.has(key)) {
          map.set(key, Math.max(map.get(key) ?? level, level));
        }
      }
    }
    unprefixed = map;
  }
  return unprefixed;
}

/** The level of a cleaned `key` that needs no country prefix (`SAM 13`), or null. */
export function unprefixedLevel(key: string): number | null {
  return unprefixedTable().get(key) ?? null;
}

function trimSpaces(s: string): string {
  let start = 0;
  let end = s.length;
  while (start < end && s.charCodeAt(start) === 0x20) start++;
  while (end > start && s.charCodeAt(end - 1) === 0x20) end--;
  return s.slice(start, end);
}

function isUpperLetters(s: string): boolean {
  return /^[A-Z]+$/.test(s);
}

/**
 * The system prefix of a cleaned `key` and the rest: a system, spaces allowed around the separator, then the first `-`,
 * `:` or `/` (`DE-12`, `GB: R18`, `AU/X18+`, `United Kingdom:R18`, `FSK-12`), or null. A system is two letters `A` to
 * `Z`, `UK` (GB), the name of a country of the XML, or `FSK` (`kid-hold-13`, #987; `BOARD_PREFIXES`). The one prefix rule
 * of the rating map: both the level (`countryLevel`) and the explicit check read a prefix with it.
 */
export function countryPrefix(key: string): readonly [string, string] | null {
  let cut = -1;
  for (let i = 0; i < key.length; i++) {
    const c = key[i];
    if (c === "-" || c === ":" || c === "/") {
      cut = i;
      break;
    }
  }
  if (cut <= 0) return null;
  const prefix = trimSpaces(key.slice(0, cut));
  const rest = trimSpaces(key.slice(cut + 1));
  const isCode =
    prefix.length === COUNTRY_CODE_LENGTH && isUpperLetters(prefix);
  const system = BOARD_PREFIXES.get(prefix) ?? (isCode ? prefix : null);
  return system !== null && rest.length > 0 ? [system, rest] : null;
}

/** The level of a cleaned `key` with a country prefix: a code, then `-`, `:` or `/`, then a spelling of that country's table, or null. */
export function countryLevel(key: string): number | null {
  const prefix = countryPrefix(key);
  if (prefix === null) return null;
  return TABLES.get(prefix[0])?.get(prefix[1]) ?? null;
}
