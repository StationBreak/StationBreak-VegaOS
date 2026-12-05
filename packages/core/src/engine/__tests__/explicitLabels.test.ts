// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { EXPLICIT, isExplicit, ratingLevelOf } from "../ratingMap";

// Ported from ExplicitLabelsTest.kt: the Explicit check after a prefix and with a trailing parenthesis (`kid-hold-15`,
// #1143).
const PREFIXES = [
  "Japan",
  "japan",
  "USA",
  "England",
  "Cinema Board",
  "Some Board.",
  "XY",
  "Hong-Kong",
  "Japón",
  "USA (MPAA)",
];
const SEPARATORS = [" ", ":", "-", "/", " : ", "  "];

describe("ExplicitLabels", () => {
  it("everyExplicitLabelIsExplicitAfterAnyPrefixAndSeparator", () => {
    for (const label of EXPLICIT) {
      for (const prefix of PREFIXES) {
        for (const separator of SEPARATORS) {
          const rating = prefix + separator + label;
          expect({ rating, explicit: isExplicit(rating) }).toEqual({
            rating,
            explicit: true,
          });
        }
      }
    }
  });

  it("aTrailingParenthesisIsDroppedFirst", () => {
    for (const rating of [
      "R18 (sex)",
      "r18 (SEX)",
      "NC-17 (sexual content)",
      "Japan R18+ (sex)",
      "USA:NC-17 (a)(b)",
    ]) {
      expect(isExplicit(rating)).toBe(true);
    }
  });

  it("aCountryNameAndASpaceReadsItsLevelSevenLabels", () => {
    for (const rating of [
      "Singapore R21",
      "Australia R",
      "AU R",
      "Singapore  R21 (sex)",
    ]) {
      expect(isExplicit(rating)).toBe(true);
    }
  });

  it("aLabelThatIsNotAdultOnlyIsNotExplicit", () => {
    for (const rating of [
      "Japan PG12",
      "Australia PG",
      "USA:PG-13",
      "USA PG-13",
      "England:15",
      "England 15",
      "R (violence)",
      "PG (sex)",
      "TV-MA (sex)",
      "Japan R15+",
      "Singapore M18",
      "(sex)",
      " ()",
      "Japan",
      "R",
      "NC",
      "17",
    ]) {
      expect({ rating, explicit: isExplicit(rating) }).toEqual({
        rating,
        explicit: false,
      });
    }
  });

  it("aRatingOverTheLengthCapIsNotReadHere", () => {
    expect(isExplicit("Some Board ".repeat(10) + "R18")).toBe(false);
  });

  it("theWiderReadingChangesNoLevel", () => {
    expect(ratingLevelOf("Japan R18+")).toBeNull();
    expect(ratingLevelOf("R18 (sex)")).toBeNull();
    expect(ratingLevelOf("USA:NC-17")).toBeNull();
  });

  it("isFalseForAbsentRatings", () => {
    expect(isExplicit(null)).toBe(false);
    expect(isExplicit(undefined)).toBe(false);
    expect(isExplicit("")).toBe(false);
  });
});
