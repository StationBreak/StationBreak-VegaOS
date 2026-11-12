// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  containsMatcher,
  exactMatcher,
  foldMatcherName,
  matcherMatches,
  prefixMatcher,
  wordMatcher,
} from "../theme";

// Ported from NameMatcherTest.kt. Skipped there: aNullNameMatchesNoTitleAnchor (needs LibraryNames),
// everyAnimeTableWordMatchesWholeWordsOnlyAndEveryContainsMatchesInside and theCurationTablesVersionIsPinned
// (need CurationTables); none of those is ported yet.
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

  it("aWordMatcherStartsAndEndsWithALetterOrDigit", () => {
    expect(matcherMatches(wordMatcher("ab-c"), fold("an ab-c show"))).toBe(
      true,
    );
    const message = "A word starts and ends with a letter or digit";
    expect(() => wordMatcher("-ab")).toThrow(new RangeError(message));
    expect(() => wordMatcher("ab.")).toThrow(new RangeError(message));
  });
});
