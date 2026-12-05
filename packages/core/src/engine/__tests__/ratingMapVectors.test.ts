// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from the ratings half of KidHold6VectorCheck.kt: the 'ratingMap' and 'explicitRating' rows of every hold vector
// file (`kid-hold-6.json` to `kid-hold-15.json`) are held to the rating map. A later version supersedes some rows of an
// earlier file; the files are never edited, so the rows below are held to their new answer, as Fire holds them. The other
// sections (tier, ceilings, tierLimit, noMetadata) of `kid-hold-8.json` and later belong to the Holds port.

import { loadVectorFile } from "../../testing/vectors";
import { isExplicit, ratingLevelOf } from "../ratingMap";

interface Row {
  readonly rating?: string | null;
  readonly level?: number | null;
  readonly explicit?: boolean | string;
}

interface VectorFile {
  readonly ratingMap?: readonly Row[];
  readonly explicitRating?: readonly Row[];
}

const LEVEL_X = 7;
const LEVEL_ADULT = 6;

// kid-hold-8 moves `X` to level 7.
const MOVED_AT_8: ReadonlyMap<string, number> = new Map([["X", 7]]);
// kid-hold-9: a tab before an Explicit rating still reads as Explicit.
const SUPERSEDED_AT_9: ReadonlyMap<string, boolean> = new Map([["\tX", true]]);
// kid-hold-10: a bare age is Family at least (#1006), and `DE-12` is the XML's DVB 12.
const SUPERSEDED_AT_10: ReadonlyMap<string, number> = new Map([
  ["0", 2],
  ["6", 2],
  ["6+", 2],
  ["7+", 2],
  ["DE-12", 3],
]);
// kid-hold-11 and 12: the adult-only labels AU R, SG R21 and TH 19 are level 7, Explicit.
const SUPERSEDED_AT_11: ReadonlySet<string> = new Set([
  "AU-R",
  "SG-R21",
  "R21",
]);
const SUPERSEDED_AT_12: ReadonlySet<string> = new Set(["TH-19", "TH-19+"]);
// kid-hold-13 reverses KR 19 and JP 19 and 20 to Adult (level 6, never Explicit).
const REVERSED_AT_13: ReadonlySet<string> = new Set([
  "JP-19",
  "JP-19+",
  "JP-20",
  "JP-20+",
  "KR-19",
  "KR-19+",
  "KR 19",
  "JP 19",
  "JP 19+",
  "JP 20",
]);
// kid-hold-13: a bare all-ages word is Family at least, and the boards the XML lacked are read.
const SUPERSEDED_AT_13: ReadonlyMap<string, number> = new Map([
  ["U", 2],
  ["ALL", 2],
  ["ATP", 2],
  ["GA", 2],
  ["UNIVERSAL", 2],
  ["12A", 3],
  ["GB-12A", 3],
  ["GB-15", 5],
  ["gb/15", 5],
  ["GB:15", 5],
  ["FSK 16", 5],
  ["FSK 0", 0],
  ["DE-FSK 12", 3],
  ["Germany: FSK 18", 6],
  ["JP-PG12", 3],
  ["PG12", 3],
  ["JP-R15+", 5],
  ["R15+", 5],
  ["AU-MA15+", 5],
  ["MA15+", 5],
  ["MA 15+", 5],
  ["DE-6/GB-U", 1],
  ["US:PG-13", 3],
  ["GB-R18", 7],
]);
// kid-hold-14: a minimum age of 17, bare or after a two-letter system, is level 6, not 5.
const SUPERSEDED_AT_14 = /^([A-Z]{2}-)?17\+?$/;
// kid-hold-15: `GBR-R18` is Explicit now.
const SUPERSEDED_AT_15: ReadonlySet<string> = new Set(["GBR-R18"]);

// The level a 'ratingMap' row holds the code to: the file's, or the answer of the later version that supersedes it.
function levelOf(row: Row): number | null {
  const rating = row.rating ?? null;
  if (rating !== null) {
    if (SUPERSEDED_AT_14.test(rating)) return LEVEL_ADULT;
    if (REVERSED_AT_13.has(rating) && !rating.includes(" ")) return LEVEL_ADULT;
    const at13 = SUPERSEDED_AT_13.get(rating);
    if (at13 !== undefined) return at13;
    if (SUPERSEDED_AT_11.has(rating) || SUPERSEDED_AT_12.has(rating)) {
      return LEVEL_X;
    }
    const at10 = SUPERSEDED_AT_10.get(rating);
    if (at10 !== undefined) return at10;
    const at8 = MOVED_AT_8.get(rating);
    if (at8 !== undefined) return at8;
  }
  return row.level ?? null;
}

function explicitOf(row: Row): boolean {
  const rating = row.rating ?? null;
  const written =
    (rating !== null ? SUPERSEDED_AT_9.get(rating) : undefined) ??
    String(row.explicit) === "true";
  const adultOnly =
    rating !== null &&
    (SUPERSEDED_AT_11.has(rating) ||
      SUPERSEDED_AT_12.has(rating) ||
      SUPERSEDED_AT_15.has(rating));
  return (
    !(rating !== null && REVERSED_AT_13.has(rating)) && (adultOnly || written)
  );
}

// Each count is the file's actual row count of these two sections, so a truncated vector fails.
const FILES: ReadonlyArray<readonly [string, number]> = [
  ["kid-hold-6.json", 94],
  ["kid-hold-8.json", 59],
  ["kid-hold-9.json", 37],
  ["kid-hold-10.json", 1035],
  ["kid-hold-11.json", 33],
  ["kid-hold-12.json", 39],
  ["kid-hold-13.json", 160],
  ["kid-hold-14.json", 21],
  ["kid-hold-15.json", 39],
];

describe.each(FILES)("%s ratings rows", (name, minRows) => {
  const file = loadVectorFile<VectorFile>(name);
  const ratingMap = file.ratingMap ?? [];
  const explicit = file.explicitRating ?? [];

  // `it.each` refuses an empty table, and some files have only one of the two sections.
  if (ratingMap.length > 0) {
    it.each(ratingMap)("ratingMap: [$rating]", (row) => {
      expect(ratingLevelOf(row.rating ?? null)).toBe(levelOf(row));
    });
  }
  if (explicit.length > 0) {
    it.each(explicit)("explicitRating: [$rating]", (row) => {
      expect(isExplicit(row.rating ?? null)).toBe(explicitOf(row));
    });
  }

  it("theFileHasRows", () => {
    expect(ratingMap.length + explicit.length).toBeGreaterThanOrEqual(minRows);
  });
});
