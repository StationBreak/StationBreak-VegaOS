// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { CollectionNames, type RuleItem } from "../../../model/types";
import { NO_EXTRAS } from "../../../rules/types";
import {
  episode,
  idOf,
  movie,
  series,
  snapshot,
} from "../../../testing/snapshots";
import { LibraryNames } from "../libraryNames";
import {
  containsMatcher,
  exactMatcher,
  prefixMatcher,
  wordMatcher,
} from "../theme";

// Ported from LibraryNamesTest.kt.

const none = new CollectionNames(new Map());

function named(item: RuleItem, name: string): RuleItem {
  return { ...item, name };
}

describe("LibraryNames", () => {
  it("studiosAreDistinctAndSorted", () => {
    const items = [
      movie(idOf(1), { studios: ["Studio B", "studio a"] }),
      movie(idOf(2), { studios: ["STUDIO B", "Other"] }),
      movie(idOf(3), { studios: [" Studio A "] }),
    ];
    const withSeries = snapshot({
      items,
      series: [series(idOf(9), { studios: ["Studio C"] })],
    });
    const names = new LibraryNames(withSeries, none);
    expect(names.studios(containsMatcher("studio"))).toEqual([
      "studio a",
      "studio b",
      "studio c",
    ]);
    expect(names.studios(wordMatcher("studio b"))).toEqual(["studio b"]);
    const flipped = snapshot({
      items: [...items].reverse(),
      series: [...withSeries.series.values()],
    });
    const reversed = new LibraryNames(flipped, none);
    expect(reversed.studios(containsMatcher("studio"))).toEqual(
      names.studios(containsMatcher("studio")),
    );
  });

  it("titlesGiveSeriesAndItemSources", () => {
    const show = { ...series(idOf(20)), name: "Show A" };
    const items = [
      named(movie(idOf(31)), "Film 1"),
      named(movie(idOf(30)), "Show A: The Film"),
      named(episode(idOf(32), idOf(20)), "Show A"),
    ];
    const names = new LibraryNames(snapshot({ items, series: [show] }), none);
    expect(names.titles(prefixMatcher("show a"))).toEqual([
      { kind: "series", id: idOf(20), extras: NO_EXTRAS },
      { kind: "item", id: idOf(30), extras: NO_EXTRAS },
    ]);
    expect(names.titles(exactMatcher("film 1"))).toEqual([
      { kind: "item", id: idOf(31), extras: NO_EXTRAS },
    ]);
  });

  it("collectionsAreAscending", () => {
    const collections = new CollectionNames(
      new Map([
        [idOf(7), "Box Set 1 Collection"],
        [idOf(3), "box set 2"],
        [idOf(5), "Other Collection"],
      ]),
    );
    const names = new LibraryNames(snapshot({}), collections);
    expect(names.collections(prefixMatcher("Box Set"))).toEqual([
      idOf(3),
      idOf(7),
    ]);
  });
});
