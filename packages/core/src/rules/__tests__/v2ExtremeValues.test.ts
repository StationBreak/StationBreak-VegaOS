// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { canonicalId } from "../../model/types";
import { readOk } from "../../testing/rulesSupport";
import {
  Src,
  capsOf,
  filtersOf,
  orderingOf,
  timingOf,
} from "../../testing/snapshots";
import {
  NO_EXTRAS,
  checkChannelRules,
  type ChannelRules,
  type Filters,
  type Ordering,
  type Source,
} from "../types";
import { RULES_LIMITS } from "../vocabulary";
import { writeRules } from "../writer";

// Ported from V2ExtremeValuesTest.kt. Version 2 fields at their limits write and read back unchanged, the way the
// builder writes them.

function id(n: number) {
  return canonicalId(n.toString(16).padStart(32, "0"));
}

function rules(
  sources: readonly Source[],
  o: {
    exclusions?: readonly Source[] | null;
    filters?: Filters | null;
    ordering?: Ordering | null;
  } = {},
): ChannelRules {
  const built: ChannelRules = {
    formatVersion: 2,
    name: "Extremes",
    seed: 18446744073709551615n,
    sources,
    exclusions: o.exclusions ?? null,
    maxRating: null,
    ordering: o.ordering ?? null,
    timing: timingOf(840, "06:00", { alignToGrid: false, epochHours: 24 }),
    filler: null,
    filters: o.filters ?? null,
    extras: NO_EXTRAS,
  };
  checkChannelRules(built);
  return built;
}

function assertRoundTrips(value: ChannelRules): void {
  const text = writeRules(value);
  const back = readOk(text);
  expect(back).toEqual(value);
  // Writing again gives the same text.
  expect(writeRules(back)).toBe(text);
}

describe("V2ExtremeValues", () => {
  it("capsAtTheirLimits", () => {
    for (const [series, film] of [
      [1, 1],
      [10, 10],
      [1, 10],
      [10, 1],
    ]) {
      const caps = capsOf(series, film);
      assertRoundTrips(
        rules([Src.genre("Comedy")], { ordering: orderingOf("shuffle", caps) }),
      );
      assertRoundTrips(
        rules([Src.genre("Comedy")], {
          ordering: orderingOf("rotation", caps),
        }),
      );
    }
  });

  it("runtimeAndYearBoundsAtTheirLimits", () => {
    const extreme = filtersOf({
      yearFrom: 1,
      yearTo: 9999,
      minRuntimeMinutes: 1,
      maxRuntimeMinutes: 1440,
      kind: "movie",
    });
    assertRoundTrips(rules([Src.genre("Comedy")], { filters: extreme }));
    const single = filtersOf({
      yearFrom: 1,
      yearTo: 1,
      minRuntimeMinutes: 1440,
      maxRuntimeMinutes: 1440,
      kind: "episode",
    });
    assertRoundTrips(rules([Src.genre("Comedy")], { filters: single }));
  });

  it("the256GenresAndLongSourceLists", () => {
    const genres = Array.from({ length: 256 }, (_, it) => `Genre number ${it}`);
    const filters = filtersOf({ genres });
    const sources = Array.from({ length: 256 }, (_, it) =>
      Src.series(id(it + 1)),
    );
    const left = Array.from({ length: 256 }, (_, it) => Src.tag(`Tag ${it}`));

    assertRoundTrips(
      rules(sources, {
        exclusions: left,
        filters,
        ordering: orderingOf("inOrder"),
      }),
    );
    assertRoundTrips(
      rules(
        Array.from({ length: 256 }, (_, it) => Src.item(id(it + 1))),
        { exclusions: left, filters },
      ),
    );
  });

  it("aLongNameAndTheLongestGenreText", () => {
    const long = "é".repeat(RULES_LIMITS.MAX_TEXT_CODE_POINTS);
    const filters = filtersOf({ genres: [long] });

    assertRoundTrips(rules([Src.tag(long)], { filters }));
  });
});
