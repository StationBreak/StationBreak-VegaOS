// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from KidHold5VectorCheck.kt and KidHold5VectorTest.kt: every case of
// `docs/rules-format/vectors/kid-hold-5.json` is held to KidHold, GrownUpHold and the animated-family signal, so the
// shared hand-written vector and this port cannot drift. Invented names only.

import type { RuleItem, RuleSeries } from "../../model/types";
import { episode, idOf, movie, series } from "../../testing/snapshots";
import { loadVectorFile } from "../../testing/vectors";
import { dropsFromGrownUp } from "../grownUpHold";
import {
  isAnimatedFamily,
  isMadeForKids,
  isSeriesMadeForKids,
  passesKidCeiling,
} from "../kidHold";

// A row of the vector: only `name` is on every row, and a section reads the fields it needs, as the Kotlin VectorJson
// helpers do.
interface VectorRow {
  readonly name: string;
  readonly ceiling?: string;
  readonly shape?: string;
  readonly episode?: string | null;
  readonly series?: string | null;
  readonly episodeGenres?: readonly string[];
  readonly seriesGenres?: readonly string[];
  readonly rating?: string | null;
  readonly passes?: boolean | string;
  readonly holds?: boolean | string;
  readonly madeForKids?: boolean | string;
  readonly drops?: boolean | string;
}

interface KidHold5VectorFile {
  readonly passesKidCeiling: readonly VectorRow[];
  readonly animatedFamily: readonly VectorRow[];
  readonly madeForKids: readonly VectorRow[];
  readonly seriesMadeForKids: readonly VectorRow[];
  readonly dropsFromGrownUp: readonly VectorRow[];
  readonly unchanged: readonly VectorRow[];
}

const showId = idOf(0x500);
const SECTIONS = 6;
const file = loadVectorFile<KidHold5VectorFile>("kid-hold-5.json");

function stringOf(row: VectorRow, name: keyof VectorRow): string {
  const value = row[name];
  if (typeof value !== "string") {
    throw new Error(`${String(name)} is not a string: ${String(value)}`);
  }
  return value;
}

// A nullable string, as `VectorJson.stringOrNull`: an absent name and a null both read as null.
function stringOrNull(row: VectorRow, name: keyof VectorRow): string | null {
  const value = row[name];
  return value === undefined || value === null ? null : String(value);
}

// A list of strings; an absent name reads as none, as the Kotlin `genres` guard does.
function strings(row: VectorRow, name: keyof VectorRow): string[] {
  const value = row[name];
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`${String(name)} is not a list: ${String(value)}`);
  }
  return value.map((each) => String(each));
}

// A flag: the JSON holds a boolean, or the "true"/"false" a Kotlin `toBooleanStrict` read.
function flag(row: VectorRow, name: keyof VectorRow): boolean {
  const value = row[name];
  if (typeof value === "boolean") return value;
  return String(value) === "true";
}

// The row as the engine reads it: an episode (id 2) of the vector's series (id 0x500).
function entryOf(row: VectorRow): RuleItem {
  return episode(idOf(2), showId, {
    rating: stringOrNull(row, "episode"),
    genres: strings(row, "episodeGenres"),
  });
}

function seriesOf(row: VectorRow): RuleSeries {
  return series(showId, {
    rating: stringOrNull(row, "series"),
    genres: strings(row, "seriesGenres"),
  });
}

describe("KidHold5", () => {
  it.each(file.passesKidCeiling)("passesKidCeiling: $name", (row) => {
    const got = passesKidCeiling(
      entryOf(row),
      seriesOf(row),
      stringOf(row, "ceiling"),
    );
    expect(got).toBe(flag(row, "passes"));
  });

  it.each(file.animatedFamily)("animatedFamily: $name", (row) => {
    const [entry, show]: [RuleItem, RuleSeries | null] =
      stringOrNull(row, "shape") === "movie"
        ? [
            movie(idOf(1), {
              rating: stringOrNull(row, "episode"),
              genres: strings(row, "episodeGenres"),
            }),
            null,
          ]
        : [entryOf(row), seriesOf(row)];
    expect(isAnimatedFamily(entry, show)).toBe(flag(row, "holds"));
  });

  it.each(file.madeForKids)("madeForKids: $name", (row) => {
    expect(isMadeForKids(entryOf(row), seriesOf(row))).toBe(
      flag(row, "madeForKids"),
    );
  });

  it.each(file.seriesMadeForKids)("seriesMadeForKids: $name", (row) => {
    expect(isSeriesMadeForKids(seriesOf(row))).toBe(flag(row, "madeForKids"));
  });

  it.each(file.dropsFromGrownUp)("dropsFromGrownUp: $name", (row) => {
    expect(dropsFromGrownUp(entryOf(row), seriesOf(row))).toBe(
      flag(row, "drops"),
    );
  });

  it.each(file.unchanged)("unchanged: $name", (row) => {
    const rating = stringOrNull(row, "rating");
    const shape = stringOf(row, "shape");
    let entry: RuleItem;
    let show: RuleSeries | null;
    if (shape === "movie") {
      entry = movie(idOf(1), { rating });
      show = null;
    } else if (shape === "episodeNoSeriesId") {
      entry = episode(idOf(2), null, { rating });
      show = null;
    } else if (shape === "episodeSeriesUnknown") {
      entry = episode(idOf(2), showId, { rating });
      show = null;
    } else {
      throw new Error(`unknown shape ${shape}`);
    }
    expect(passesKidCeiling(entry, show, stringOf(row, "ceiling"))).toBe(
      flag(row, "passes"),
    );
  });

  it("theVectorHasRows", () => {
    const rows =
      file.passesKidCeiling.length +
      file.animatedFamily.length +
      file.madeForKids.length +
      file.seriesMadeForKids.length +
      file.dropsFromGrownUp.length +
      file.unchanged.length;
    expect(rows).toBeGreaterThan(SECTIONS * 2);
  });
});
