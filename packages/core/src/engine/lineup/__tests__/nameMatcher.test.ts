// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { CollectionNames } from "../../../model/types";
import { idOf, movie, snapshot } from "../../../testing/snapshots";
import { CurationTables } from "../curationTables";
import { LibraryNames } from "../libraryNames";
import {
  containsMatcher,
  exactMatcher,
  foldMatcherName,
  matcherMatches,
  prefixMatcher,
  wordMatcher,
} from "../theme";

// Ported from NameMatcherTest.kt, all of it: aNullNameMatchesNoTitleAnchor, everyAnimeTableWord... and
// theCurationTablesVersionIsPinned need LibraryNames and CurationTables.
const fold = foldMatcherName;

describe("NameMatcher", () => {
  it("exactPrefixContainsAndWordOnFoldedNames", () => {
    expect(matcherMatches(exactMatcher("Show A"), fold("SHOW a"))).toBe(true);
    expect(matcherMatches(exactMatcher("Show A"), fold("Show A 2"))).toBe(
      false,
    );
    expect(matcherMatches(prefixMatcher("Show"), fold("show a"))).toBe(true);
    expect(matcherMatches(prefixMatcher("Show"), fold("A show"))).toBe(false);
    expect(matcherMatches(containsMatcher("how"), fold("Show A"))).toBe(true);
    expect(matcherMatches(containsMatcher("zzz"), fold("Show A"))).toBe(false);
    expect(exactMatcher("  Show A ").folded).toBe("show a");
  });

  it("wordMatchesOnWordBoundariesOfTheFoldedName", () => {
    const word = wordMatcher("ABC");
    expect(matcherMatches(word, fold("abc"))).toBe(true);
    expect(matcherMatches(word, fold("z abc"))).toBe(true);
    expect(matcherMatches(word, fold("the abc-channel"))).toBe(true);
    expect(matcherMatches(word, fold("abcd ABC"))).toBe(true);
    expect(matcherMatches(word, fold("abcd"))).toBe(false);
    expect(matcherMatches(word, fold("zabc"))).toBe(false);
    expect(matcherMatches(word, fold("abc_d"))).toBe(false);
  });

  it("aMatcherNeedsAName", () => {
    expect(() => containsMatcher("  ")).toThrow(
      new RangeError("A matcher needs a name"),
    );
  });

  it("aNullNameMatchesNoTitleAnchor", () => {
    const unnamed = movie(idOf(1));
    const names = new LibraryNames(
      snapshot({ items: [unnamed] }),
      new CollectionNames(new Map()),
    );
    expect(names.titles(containsMatcher("a"))).toEqual([]);
  });

  it("aWordMatcherStartsAndEndsWithALetterOrDigit", () => {
    expect(matcherMatches(wordMatcher("ab-c"), fold("an ab-c show"))).toBe(
      true,
    );
    const message = "A word starts and ends with a letter or digit";
    expect(() => wordMatcher("-ab")).toThrow(new RangeError(message));
    expect(() => wordMatcher("ab.")).toThrow(new RangeError(message));
  });

  it("everyAnimeTableWordMatchesWholeWordsOnlyAndEveryContainsMatchesInside", () => {
    for (const m of CurationTables.ANIME_STUDIOS) {
      switch (m.kind) {
        case "word":
          expect([
            m.folded,
            matcherMatches(m, fold(`studio ${m.folded} inc`)),
          ]).toEqual([m.folded, true]);
          expect([m.folded, matcherMatches(m, fold(`x${m.folded}y`))]).toEqual([
            m.folded,
            false,
          ]);
          break;
        case "contains":
          expect([
            m.folded,
            matcherMatches(m, fold(`x ${m.folded} y`)),
          ]).toEqual([m.folded, true]);
          break;
        case "exact":
          expect([
            m.folded,
            matcherMatches(m, fold(m.name.toUpperCase())),
          ]).toEqual([m.folded, true]);
          expect([
            m.folded,
            matcherMatches(m, fold(`${m.folded} productions`)),
          ]).toEqual([m.folded, false]);
          break;
        default:
          throw new Error("The table holds only Word, Contains and Exact");
      }
    }
    expect(CurationTables.ANIME_STUDIOS.some((m) => m.kind === "word")).toBe(
      true,
    );
    expect(
      CurationTables.ANIME_STUDIOS.some((m) => m.kind === "contains"),
    ).toBe(true);
  });

  it("theCurationTablesVersionIsPinned", () => {
    expect(CurationTables.VERSION_NAME).toBe("curation-3");
  });
});
