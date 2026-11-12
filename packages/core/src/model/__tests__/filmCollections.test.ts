// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { FilmCollections } from "../types";
import { idOf } from "../../testing/schedulerSupport";

// Ported from FilmCollectionsTest.kt.

describe("FilmCollections", () => {
  it("entriesAreSortedByFilmIdWhateverTheMapOrder", () => {
    const ascending = new Map([
      [idOf("1"), idOf("c")],
      [idOf("2"), idOf("d")],
      [idOf("3"), idOf("c")],
    ]);
    const descending = new Map([
      [idOf("3"), idOf("c")],
      [idOf("2"), idOf("d")],
      [idOf("1"), idOf("c")],
    ]);

    const expected = [
      [idOf("1"), idOf("c")],
      [idOf("2"), idOf("d")],
      [idOf("3"), idOf("c")],
    ];

    expect(FilmCollections.of(ascending).entries).toEqual(expected);
    expect(FilmCollections.of(descending).entries).toEqual(expected);
  });

  it("aFilmInTheMapHasItsCollectionAndOthersHaveNone", () => {
    const films = FilmCollections.of(new Map([[idOf("1"), idOf("c")]]));

    expect(films.get(idOf("1"))).toBe(idOf("c"));
    expect(films.get(idOf("2"))).toBeNull();
    expect(FilmCollections.of(new Map()).isEmpty).toBe(true);
    expect(FilmCollections.of(new Map()).entries).toEqual([]);
  });
});
