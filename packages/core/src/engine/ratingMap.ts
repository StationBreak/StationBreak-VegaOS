// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ratingRank } from "../rules/rating";
import {
  ageRung,
  countryLevel,
  countryPrefix,
  isAge,
  unprefixedLevel,
} from "./countryRatingTables";
import { explicitAfterPrefix } from "./explicitLabels";
import { tidy } from "./noiseTidy";
import { memoByString } from "../primitives/memoByString";

// Ported from RatingMap.kt. The rating map of the tier holds (ADR-0028, #987): a free-form rating string to a level of
// one shared age ladder, or null for unknown or unrated, which the holds read as adult. The levels are `RATING_LEVELS`, in
// the order of the rules format's ladder tiers, so a level is the same number as `ratingRank` gives a US name. It is
// US-first: the MPAA film and US TV Parental Guidelines names, a few owner-defined entries, bare minimum ages and, since
// `kid-hold-10`, the non-US systems of the Android TV ratings XML (`androidTvRatingSystems.ts`, Apache-2.0; see NOTICE)
// and the boards of `boardRatings.ts` map; any other rating is unknown. `kid-hold-8` maps `X`, `AO` and `Adults Only` to
// level 7 and adds `isExplicit`. Input noise is tidied (`noiseTidy.ts`) in `clean`: a doubled space or a dash variant
// reads as the plain spelling does, and a rating with a space inside (`R 18+`, `NC 17`) also matches with its spaces
// taken out (only a key with a letter: `0 7` stays unknown). A tab or a no-break space in a rating stays present and off
// the ladder for `ratingLevelOf` (frozen vectors), but `isExplicit` reads past them (fail up). `kid-hold-10` fills the
// country tables, reads a spelling of them that needs no prefix, reads the parts of a list as a whole rating is read, and
// caps a bare age at Family. `kid-hold-11` reads AU `R`, SG `R21`, KR `19` and JP `19` and `20` as level 7 (Explicit),
// `kid-hold-12` TH `19` too, and `isExplicit` reads a country code followed by a space (`SG R21`, `AU R`) as the hyphen
// spelling. `kid-hold-13` adds the boards, caps a bare all-ages word (`U`, `ALL`, `GA`, `ATP`, `UNIVERSAL`) at Family,
// reads KR `19` and JP `19` and `20` as level 6 (Adult) again, and reads one prefix rule everywhere: a two-letter code,
// `UK`, a country name or `FSK`, then `-`, `:` or `/` (`isExplicit` too); a `US:` or `US-` prefix reads the rest on the US
// ladder. `kid-hold-14` reads a minimum age of 17 as level 6, not 5. `kid-hold-15` widens `isExplicit` only
// (`explicitLabels.ts`).
//
// Parse order (#987): (1) null, and the unrated spellings once cleaned (`UNRATED`), are unknown. (2) Clean: trim U+0020
// from both ends, upper-case ASCII a-z only, turn every dash variant into a hyphen, drop a leading `RATED `. (3) The whole
// string against the US names (`ALIASES`, then the rules ladder, descriptor suffixes included), so `TV-14` never reads as
// a country code; then a spelling that needs no prefix (`SAM 13`, `PG-12`). (4) A system prefix (`DE-12`, `de:12`, `NL/16`,
// `Germany:FSK 12`), looked up in the country tables; the table has no `TV`, `PG` or `US` code. (5) A list split on `/`
// takes its highest level, each part read as steps 3, 4 and 6 read a rating, and is unknown if any part is. (6) A bare
// minimum age (`6`, `12+`, `17`) rounds up to the next level (17 is level 6), and is Family at least (#1006). (7) Anything
// else is unknown.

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

// The all-ages words with no system in them (`kid-hold-13`, #987): level Family at most, like a bare age (#1006). With a
// system (`GB-U`, `KR-ALL`) they keep their level.
const ALL_AGES_WORDS: ReadonlySet<string> = new Set([
  "U",
  "ALL",
  "GA",
  "ATP",
  "UNIVERSAL",
]);

/** The spellings that mean unrated, after cleaning. `Approved` is unrated here, unlike on the rules ladder. */
const UNRATED: ReadonlySet<string> = new Set([
  "NR",
  "NOT RATED",
  "UNRATED",
  "PASSED",
  "APPROVED",
]);

/**
 * Owner-defined US entries the rules ladder lacks (#987): GP like PG, `PG13` as PG-13, XXX explicit, and the ambiguous
 * letters at their strictest reading (C and M are 16, A is adult). `kid-hold-8` (#1078): X, AO and Adults Only are
 * explicit too.
 */
const ALIASES: ReadonlyMap<string, number> = new Map([
  ["GP", 2],
  ["PG13", 3],
  ["XXX", 7],
  ["X", 7],
  ["AO", 7],
  ["ADULTS ONLY", 7],
  ["C", 5],
  ["M", 5],
  ["A", 6],
]);

/**
 * The ratings of the Explicit tier (`kid-hold-8`, #1078), once cleaned, besides every level-7 rating: the US adult ratings
 * (NC-17 keeps its level 6 on the ladder), and the international adult ones as written with or without a two-letter
 * country prefix (GB and NZ `R18`, JP `R18+` and `R-18`, AU `X18+` and `R18+`, KR KMRB Restricted Screening in English and
 * Korean, and AniDB's `18 Restricted`). AU `R18+` and NZ `R18` also cover mainstream films; under fail-up they count.
 */
export const EXPLICIT: ReadonlySet<string> = new Set([
  "X",
  "XXX",
  "AO",
  "ADULTS ONLY",
  "NC-17",
  "NC17",
  "R18",
  "R18+",
  "R-18",
  "X18+",
  "RESTRICTED SCREENING",
  "제한상영가",
  "18 RESTRICTED",
]);

const LEVEL_X = 7;
const FAMILY_LEVEL = 2;
const US = "US";
const CODE_AND_SPACE = 3;
const RATED = "RATED ";

function trimSpaces(s: string): string {
  let start = 0;
  let end = s.length;
  while (start < end && s.charCodeAt(start) === 0x20) start++;
  while (end > start && s.charCodeAt(end - 1) === 0x20) end--;
  return s.slice(start, end);
}

function isUpper(c: string): boolean {
  return c >= "A" && c <= "Z";
}

function clean(raw: string, anySpace = false): string {
  let upper = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    upper +=
      code >= 0x61 && code <= 0x7a ? String.fromCharCode(code - 0x20) : raw[i];
  }
  const tidied = tidy(upper, anySpace);
  return tidied.startsWith(RATED)
    ? trimSpaces(tidied.slice(RATED.length))
    : tidied;
}

function usLevel(key: string): number | null {
  const alias = ALIASES.get(key);
  if (alias !== undefined) return alias;
  return key === "APPROVED" ? null : ratingRank(key);
}

// Steps 3 and 4: the US names whole, a bare all-ages word (Family at most), then a spelling that needs no prefix, then a
// system prefix; a `US:` or `US-` prefix reads the rest on the US ladder.
function namedLevel(key: string): number | null {
  if (ALL_AGES_WORDS.has(key)) return FAMILY_LEVEL;
  const us = usLevel(key);
  if (us !== null) return us;
  const unprefixed = unprefixedLevel(key);
  if (unprefixed !== null) return unprefixed;
  const country = countryLevel(key);
  if (country !== null) return country;
  const prefix = countryPrefix(key);
  return prefix !== null && prefix[0] === US ? usLevel(prefix[1]) : null;
}

function listLevel(key: string): number | null {
  let highest = -1;
  for (const part of key.split("/")) {
    const trimmed = trimSpaces(part);
    const level = namedLevel(trimmed) ?? ageLevel(trimmed);
    if (level === null) return null;
    if (level > highest) highest = level;
  }
  return highest;
}

// A bare minimum age has no system, so it is never a kid level (#1006, owner decision 2026-11-23): Family at least.
function ageLevel(key: string): number | null {
  if (!isAge(key)) return null;
  const digits = key.endsWith("+") ? key.slice(0, -1) : key;
  return Math.max(ageRung(Number(digits)), FAMILY_LEVEL);
}

function levelOfClean(key: string | null): number | null {
  if (key === null || key.length === 0 || UNRATED.has(key)) return null;
  const named = namedLevel(key);
  if (named !== null) return named;
  const bare = key.includes("/") ? listLevel(key) : ageLevel(key);
  if (bare !== null) return bare;
  return key.includes(" ") && [...key].some(isUpper)
    ? levelOfClean(key.replace(/ /g, ""))
    : null;
}

function ratingLevelUncached(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  return levelOfClean(clean(raw));
}

/** The level (0 to 7) of `raw`, or null when it is absent, unrated or unknown. */
export const ratingLevelOf = memoByString(ratingLevelUncached);

// `key` without a leading system prefix, or `key` itself when it has none: the one prefix rule of the level (`-`, `:` or `/`).
function withoutCountry(key: string): string {
  return countryPrefix(key)?.[1] ?? key;
}

// As written, or with its spaces taken out (`R 18+`, `NC 17`), with or without a country prefix. The whole key packed is
// read too, so a name whose letters look like a prefix (`NC - 17`) stays Explicit (#987 review).
function explicitKey(key: string): boolean {
  const bare = withoutCountry(key);
  return (
    EXPLICIT.has(key) ||
    EXPLICIT.has(key.replace(/ /g, "")) ||
    EXPLICIT.has(bare) ||
    EXPLICIT.has(bare.replace(/ /g, "")) ||
    levelOfClean(key) === LEVEL_X
  );
}

// The key as it is, or read with a space after its two-letter country code as a hyphen (`SG R21`, `AU R`, #1128): a space
// is not a prefix separator for the level (`AU PG` stays unknown), but an adult-only label so spelt is Explicit, never
// unknown-adult. Stricter only: the first reading is the one before.
function explicitPart(key: string): boolean {
  const coded =
    key.length > CODE_AND_SPACE &&
    isUpper(key[0]) &&
    isUpper(key[1]) &&
    key[2] === " ";
  const spaced =
    coded &&
    explicitKey(`${key.slice(0, 2)}-${trimSpaces(key.slice(CODE_AND_SPACE))}`);
  return explicitKey(key) || spaced || explicitAfterPrefix(key);
}

function isExplicitUncached(raw: string | null | undefined): boolean {
  if (raw === null || raw === undefined) return false;
  const key = clean(raw, true);
  return (
    explicitPart(key) ||
    (key.includes("/") &&
      key.split("/").some((part) => explicitPart(trimSpaces(part))))
  );
}

/**
 * Whether `raw` is a rating of the Explicit tier (`kid-hold-8`, #1078): level 7, or in `EXPLICIT` once cleaned as
 * `ratingLevelOf` cleans it, as it is or with a country prefix taken off (`GB-`, `AU:`, `DE/`, `GB - `: the prefix rule of
 * `ratingLevelOf`). Since `kid-hold-9` (#1088) a tab, no-break space or other white space counts as a space here, so
 * `"\tNC-17"` is Explicit (fail up). A combined rating (split on `/`, as `ratingLevelOf` splits a list) is Explicit when
 * any part is: `R/NC-17`, `GB-R18/AU-X18+`.
 */
export const isExplicit = memoByString(isExplicitUncached);
