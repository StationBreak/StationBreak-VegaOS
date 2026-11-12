// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { NameSet, foldAscii } from "../nameMatch";

// Ported from NameMatchingTest.kt. docs/rules-format.md, "String matching": ASCII A to Z fold, exact code units for
// everything else, no trimming. Non-ASCII text is written as escapes so that no editor or formatter can normalise it.

function nameSet(...names: string[]): NameSet {
  return new NameSet(names, Int32Array.from(names.map((_, index) => index)));
}

function matches(rule: string, server: string): boolean {
  return nameSet(rule).contains(server);
}

describe("NameMatching", () => {
  it("caseOfTheAsciiLettersDoesNotMatter", () => {
    expect(matches("Comedy", "comedy")).toBe(true);
    expect(matches("Comedy", "COMEDY")).toBe(true);
    expect(matches("comedy", "Comedy")).toBe(true);
  });

  it("foldAsciiMapsOnlyAToZ", () => {
    expect(foldAscii("ABC-XYZ 09")).toBe("abc-xyz 09");
    expect(foldAscii("@[`{")).toBe("@[`{");
    // E acute, I with dot above, Kelvin sign.
    expect(foldAscii("ÉİK")).toBe("ÉİK");
  });

  it("noTrimming", () => {
    expect(matches("Sci-Fi", "Sci-Fi ")).toBe(false);
    expect(matches("Sci-Fi ", "Sci-Fi")).toBe(false);
    expect(matches("Sci-Fi ", "sci-fi ")).toBe(true);
  });

  it("noNormalisationNfcAndNfdDiffer", () => {
    // Precomposed e acute against e and a combining acute.
    expect(matches("café", "café")).toBe(false);
    expect(matches("café", "CAFé")).toBe(true);
    expect(matches("café", "CAFÉ")).toBe(false);
  });

  it("theTurkishIsDoNotFoldToTheAsciiOnes", () => {
    expect(matches("İ", "I")).toBe(false);
    expect(matches("İ", "i")).toBe(false);
    expect(matches("ı", "I")).toBe(false);
    expect(matches("ı", "i")).toBe(false);
    expect(matches("I", "ı")).toBe(false);
    expect(matches("i", "İ")).toBe(false);
  });

  it("theKelvinSignIsNotK", () => {
    expect(matches("K", "k")).toBe(false);
    expect(matches("K", "K")).toBe(false);
    expect(matches("k", "K")).toBe(false);
  });

  it("sharpSIsNotSS", () => {
    expect(matches("ß", "SS")).toBe(false);
    expect(matches("ß", "ss")).toBe(false);
    expect(matches("straße", "STRASSE")).toBe(false);
  });

  it("anEmptyItemNameNeverMatches", () => {
    expect(matches("Comedy", "")).toBe(false);
    expect(nameSet("Comedy", "Drama").contains("")).toBe(false);
  });

  it("anEmojiAndANonLatinNameMatchOnlyExactly", () => {
    expect(matches("\u{1F600} fun", "\u{1F600} FUN")).toBe(true);
    expect(matches("\u{1F600}", "\u{1F601}")).toBe(false);
    const drama = "драма";
    expect(matches(drama, drama)).toBe(true);
    expect(matches(drama, "ДРАМА")).toBe(false);
  });

  it("aSetMatchesAnyOfItsNames", () => {
    const set = nameSet("Comedy", "Drama");
    expect(set.contains("DRAMA")).toBe(true);
    expect(set.contains("comedy")).toBe(true);
    expect(set.contains("Action")).toBe(false);
  });

  it("theSetReturnsTheLabelsItWasGiven", () => {
    const labeled = new NameSet(
      ["Comedy", "Drama", "COMEDY"],
      Int32Array.from([4, 7, 9]),
    );
    expect(Array.from(labeled.indicesOf("comedy") ?? [])).toEqual([4, 9]);
  });

  it("theSetRemembersWhichRuleEachNameCameFrom", () => {
    const set = nameSet("Comedy", "Drama", "COMEDY");
    expect(Array.from(set.indicesOf("comedy") ?? [])).toEqual([0, 2]);
    expect(Array.from(set.indicesOf("DRAMA") ?? [])).toEqual([1]);
    expect(set.indicesOf("Action")).toBeNull();
  });
});
