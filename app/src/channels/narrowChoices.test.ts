// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ratingCeilings, type DraftFilters } from "@stationbreak/core";
import {
  onlyTurned,
  ratingTurned,
  runtimeText,
  runtimeTurned,
  yearsText,
  yearsTurned,
} from "./narrowChoices";

const ANY: DraftFilters = {
  genres: [],
  yearFrom: null,
  yearTo: null,
  minMinutes: null,
  maxMinutes: null,
  only: null,
  maxRating: null,
};

// The values met before the first one comes round again.
const cycle = (turn: (f: DraftFilters) => DraftFilters, from = ANY) => {
  const seen = [from];
  for (;;) {
    const next = turn(seen[seen.length - 1]);
    if (JSON.stringify(next) === JSON.stringify(from)) return seen;
    seen.push(next);
    if (seen.length > 40) throw new Error("no way round");
  }
};

it("turns years, runtime and kind from Any round to Any", () => {
  const years = cycle(yearsTurned);
  expect(years).toHaveLength(12);
  expect(yearsText(years[1])).toBe("1920 to 1929");
  expect(yearsText(years[11])).toBe("2020 to 2029");
  expect(cycle(runtimeTurned).slice(1).map(runtimeText)).toEqual([
    "Up to 30",
    "30 to 60",
    "60 to 90",
    "90 to 120",
    "120 or more",
  ]);
  expect(cycle(onlyTurned).map((f) => f.only)).toEqual([
    null,
    "films",
    "shows",
  ]);
});

it("turns the rating limit up the ladder, and keeps one on a family channel", () => {
  const grown = cycle((f) => ratingTurned(f, null));
  expect(grown.map((f) => f.maxRating)).toEqual([
    null,
    ...ratingCeilings(null),
  ]);
  const kids = ratingCeilings("kids");
  const family = cycle((f) => ratingTurned(f, "kids"), {
    ...ANY,
    maxRating: kids[0],
  });
  expect(family.map((f) => f.maxRating)).toEqual(kids);
});
