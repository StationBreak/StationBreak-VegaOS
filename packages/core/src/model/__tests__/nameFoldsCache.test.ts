// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { NameFolds } from "../nameFold";
import { studioKeys2 } from "../studioFold2";

// TypeScript-side: NameFolds keys its caches by list contents (a JavaScript Map compares arrays by identity). Two
// different lists must never share a cache entry, whatever their names hold, as with Kotlin's `List` equality.
// Code points are built from numbers so the source holds no invisible character.

const NUL = String.fromCharCode(0);
const separate = ["Pixar", "Foo"];
const joined = ["Pixar" + NUL + "Foo"];

describe("NameFolds cache keys", () => {
  it("ofStudios2 gives two lists that a joining separator would confuse their own keys, in either order", () => {
    const joinedFirst = new NameFolds();
    expect(joinedFirst.ofStudios2(joined)).toEqual(studioKeys2(joined));
    expect(joinedFirst.ofStudios2(separate)).toEqual(studioKeys2(separate));

    const separateFirst = new NameFolds();
    expect(separateFirst.ofStudios2(separate)).toEqual(studioKeys2(separate));
    expect(separateFirst.ofStudios2(joined)).toEqual(studioKeys2(joined));
  });

  it("ofStudios and of keep such lists apart too", () => {
    const folds = new NameFolds();
    const a = folds.ofStudios(joined);
    const b = folds.ofStudios(separate);
    expect(b).toHaveLength(2);
    expect(a).not.toBe(b);
    expect(folds.of(["A", "B"])).toHaveLength(2);
    expect(folds.of(["A" + NUL + "B"])).toHaveLength(1);
  });

  it("the separate list keeps the kid studio key after the joined list was cached", () => {
    const folds = new NameFolds();
    folds.ofStudios2(joined);
    expect(folds.ofStudios2(separate)).toContain("pixar");
  });
});
