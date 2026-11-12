// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { isEpisodeEligible, isMovieEligible } from "../rating";
import { readRulesText } from "../reader";
import { writeRules } from "../writer";
import {
  minimalRules,
  readOk,
  textOf,
  withField,
} from "../../testing/rulesSupport";

// Ported from NoCeilingTest.kt. With no ceiling every item is eligible; a ceiling that is not on the ladder makes the
// file invalid.

describe("NoCeiling", () => {
  it("withoutACeilingEveryItemIsEligibleRatedOrNot", () => {
    for (const rating of [
      null,
      "",
      " ",
      "NR",
      "Unrated",
      "FSK 16",
      "G",
      "TV-MA",
      "TV-AO",
      "tv-14-v",
      "nonsense",
    ]) {
      expect([`'${rating}'`, isMovieEligible(rating, null)]).toEqual([
        `'${rating}'`,
        true,
      ]);
    }
  });

  it("withoutACeilingAnEpisodeIsEligibleWhateverItsSeriesIs", () => {
    expect(
      isEpisodeEligible(null, { state: "known", rating: null }, null),
    ).toBe(true);
    expect(
      isEpisodeEligible("PG-13", { state: "known", rating: null }, null),
    ).toBe(true);
    expect(
      isEpisodeEligible(null, { state: "known", rating: "NR" }, null),
    ).toBe(true);
    expect(isEpisodeEligible(null, { state: "unknown" }, null)).toBe(true);
    expect(isEpisodeEligible(null, { state: "none" }, null)).toBe(true);
  });

  it("aFileWithNoCeilingReadsWithNoCeiling", () => {
    expect(readOk(textOf(minimalRules())).maxRating).toBeNull();
  });

  it("aCeilingOnTheLadderReadsAndWritesBack", () => {
    const rules = readOk(
      textOf(withField(minimalRules(), "maxRating", "PG-13")),
    );
    expect(rules.maxRating).toBe("PG-13");
    expect(writeRules(rules)).toContain('"maxRating": "PG-13"');
  });

  it("aCeilingNotOnTheLadderMakesTheFileInvalidAndIsNeverReadAsNoCeiling", () => {
    for (const bad of [
      "PG-14",
      "NR",
      "Unrated",
      "",
      "approved",
      "tv-14",
      "FSK 16",
      "TV-14-V",
    ]) {
      const result = readRulesText(
        textOf(withField(minimalRules(), "maxRating", bad)),
      );
      expect([
        `maxRating '${bad}' gave ${JSON.stringify(result)}`,
        result.kind,
      ]).toEqual([
        `maxRating '${bad}' gave ${JSON.stringify(result)}`,
        "invalid",
      ]);
    }
    expect(
      readRulesText(textOf(withField(minimalRules(), "maxRating", null))).kind,
    ).toBe("invalid");
  });
});
