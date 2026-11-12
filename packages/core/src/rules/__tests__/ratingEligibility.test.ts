// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  isEpisodeEligible,
  isMovieEligible,
  normaliseRating,
  ratingRank,
  type SeriesState,
} from "../rating";
import { RATINGS, RATING_TIERS } from "../vocabulary";

// Ported from RatingEligibilityTest.kt. The rating ladder, the normalisation and the fail-closed rule
// (docs/rules-format.md, "Maximum rating"). Kotlin's `IllegalArgumentException` is `RangeError`.

// Written out here on purpose, so the test does not ask the code under test what the ladder is.
const rankOf = new Map<string, number>([
  ["TV-Y", 0],
  ["TV-G", 0],
  ["G", 0],
  ["Approved", 0],
  ["TV-Y7", 1],
  ["TV-Y7-FV", 1],
  ["TV-PG", 2],
  ["PG", 2],
  ["PG-13", 3],
  ["TV-14", 4],
  ["R", 5],
  ["TV-MA", 6],
  ["NC-17", 6],
  ["TV-X", 7],
  ["TV-AO", 7],
]);

const episode = (
  own: string | null,
  series: SeriesState,
  ceiling: string | null,
) => isEpisodeEligible(own, series, ceiling);
const known = (rating: string | null): SeriesState => ({
  state: "known",
  rating,
});
const unknown: SeriesState = { state: "unknown" };
const noSeries: SeriesState = { state: "none" };

describe("RatingEligibility", () => {
  it("everyLadderEntryAgainstEveryCeilingFollowsTheRanks", () => {
    expect(rankOf.size).toBe(15);
    for (const [rating, rank] of rankOf) {
      for (const [ceiling, ceilingRank] of rankOf) {
        expect([
          `${rating} under ${ceiling}`,
          isMovieEligible(rating, ceiling),
        ]).toEqual([`${rating} under ${ceiling}`, rank <= ceilingRank]);
      }
    }
  });

  it("theLadderInCodeIsTheDocumentedTable", () => {
    expect(RATING_TIERS).toEqual([
      ["TV-Y", "TV-G", "G", "Approved"],
      ["TV-Y7", "TV-Y7-FV"],
      ["TV-PG", "PG"],
      ["PG-13"],
      ["TV-14"],
      ["R"],
      ["TV-MA", "NC-17"],
      ["TV-X", "TV-AO"],
    ]);
    expect(RATINGS).toEqual(new Set(rankOf.keys()));
  });

  it("aDescriptorNeverChangesTheTier", () => {
    expect(ratingRank("TV-14-V")).toBe(4);
    expect(ratingRank("TV-PG-DLSV")).toBe(2);
    expect(ratingRank("TV-MA-LSV")).toBe(6);
    expect(isMovieEligible("TV-14-V", "TV-14")).toBe(true);
    expect(isMovieEligible("TV-14-V", "PG-13")).toBe(false);
    expect(isMovieEligible("TV-PG-DLSV", "PG")).toBe(true);
    expect(isMovieEligible("TV-PG-DLSV", "TV-Y7")).toBe(false);
  });

  it("onlyJellyfinsDescriptorGroupsAreRecognised", () => {
    // Jellyfin 12.1 lists, for TV-PG and TV-14, every non-empty run of D, L, S, V in that order, and for TV-MA the
    // runs of L, S, V. Anything else is not a rating it knows, so it has no rank here either (and is blocked).
    const notListed = [
      "TV-MA-D",
      "TV-MA-DL",
      "TV-G-V",
      "TV-Y-FV",
      "TV-Y7-V",
      "TV-14-VD",
      "TV-14-VV",
      "TV-14-",
      "TV-14--V",
    ];
    for (const bad of notListed)
      expect([bad, ratingRank(bad)]).toEqual([bad, null]);
    for (const bad of [
      "TV-14-X",
      "TV-14V",
      "TV-14 V",
      "TV-PG-F",
      "TV-X-V",
      "TV-Y7-FV-V",
      "TV-14-DLSVV",
    ]) {
      expect([bad, ratingRank(bad)]).toEqual([bad, null]);
    }
  });

  it("approvedIsGAndTheCaseOfTheLettersDoesNotMatter", () => {
    expect(ratingRank("Approved")).toBe(0);
    expect(ratingRank("APPROVED")).toBe(0);
    expect(normaliseRating("approved")).toBe("Approved");
    expect(ratingRank("pg-13")).toBe(3);
    expect(normaliseRating("pg-13")).toBe("PG-13");
    expect(normaliseRating("tv-14-v")).toBe("TV-14");
    expect(isMovieEligible("pg-13", "PG-13")).toBe(true);
    expect(isMovieEligible("Approved", "G")).toBe(true);
  });

  it("spacesAreTrimmedButNothingElseIs", () => {
    expect(ratingRank("  PG  ")).toBe(2);
    expect(ratingRank("\tPG")).toBeNull();
    expect(ratingRank("PG\u00A0")).toBeNull();
    expect(ratingRank("PG\n")).toBeNull();
    expect(ratingRank("P G")).toBeNull();
  });

  it("onlyAsciiLettersAreCaseFolded", () => {
    expect(ratingRank("ＰＧ")).toBeNull(); // full-width PG
    expect(ratingRank("tv-14K")).toBeNull(); // Kelvin sign is not an ASCII letter
  });

  it("unratedUnknownAndOtherCountrySystemsAreBlockedUnderAnyCeiling", () => {
    const unknownRatings = [
      "NR",
      "Unrated",
      "Not Rated",
      "N/A",
      "",
      " ",
      "FSK 16",
      "Rated PG",
      "US:PG-13",
      "13",
    ];
    for (const rating of unknownRatings) {
      expect([rating, ratingRank(rating)]).toEqual([rating, null]);
      for (const ceiling of rankOf.keys()) {
        expect([
          `'${rating}' under ${ceiling}`,
          isMovieEligible(rating, ceiling),
        ]).toEqual([`'${rating}' under ${ceiling}`, false]);
      }
    }
    for (const ceiling of rankOf.keys()) {
      expect([
        `no rating under ${ceiling}`,
        isMovieEligible(null, ceiling),
      ]).toEqual([`no rating under ${ceiling}`, false]);
    }
  });

  it("theCeilingPG13AllowsPGAndBlocksTV14", () => {
    expect(isMovieEligible("PG", "PG-13")).toBe(true);
    expect(isMovieEligible("PG-13", "PG-13")).toBe(true);
    expect(isMovieEligible("TV-14", "PG-13")).toBe(false);
    expect(isMovieEligible("R", "PG-13")).toBe(false);
  });

  it("anEpisodeWithNoRatingOfItsOwnUsesItsSeriesRating", () => {
    expect(episode(null, known("G"), "PG")).toBe(true);
    expect(episode("", known("G"), "PG")).toBe(true);
    expect(episode(null, known("R"), "PG")).toBe(false);
    expect(episode(null, known(null), "PG")).toBe(false);
    expect(episode("", known(""), "G")).toBe(false);
  });

  it("anEpisodeThatHasARatingOfItsOwnStillNeedsItsSeriesRatingToPass", () => {
    expect(episode("TV-14", known("G"), "PG")).toBe(false);
    // Amended rule 4 (b): the own rating G passes, but the series' R does not, so the episode is blocked.
    expect(episode("G", known("R"), "PG")).toBe(false);
    // NR and a blank are ratings of their own that mean "unknown": they are not replaced by the series rating.
    expect(episode("NR", known("G"), "PG")).toBe(false);
    expect(episode(" ", known("G"), "PG")).toBe(false);
  });

  it("aStaleCopiedRatingIsBlockedWhenTheSeriesWasRatedUp", () => {
    expect(episode("TV-Y7", known("TV-MA"), "TV-Y7")).toBe(false);
    expect(episode("G", known("PG-13"), "PG")).toBe(false);
    expect(episode("G", known("PG"), "PG")).toBe(true);
  });

  it("aSeriesWithNoRankBlocksItsEpisodes", () => {
    for (const series of ["NR", "Unrated", " ", "FSK 16"]) {
      expect([
        `own G, series '${series}'`,
        episode("G", known(series), "PG"),
      ]).toEqual([`own G, series '${series}'`, false]);
      expect([
        `own none, series '${series}'`,
        episode(null, known(series), "PG"),
      ]).toEqual([`own none, series '${series}'`, false]);
    }
  });

  it("aSeriesWithNoRatingLeavesOnlyTheEffectiveRatingToCheck", () => {
    for (const none of [null, ""]) {
      expect(episode("G", known(none), "PG")).toBe(true);
      expect(episode("R", known(none), "PG")).toBe(false);
      expect(episode("NR", known(none), "TV-MA")).toBe(false);
    }
  });

  it("anEpisodeWhoseSeriesIsNotInTheSnapshotIsBlockedUnderAnyCeiling", () => {
    for (const own of ["TV-Y", "G", "", null]) {
      for (const ceiling of rankOf.keys()) {
        expect([
          `own '${own}' under ${ceiling}`,
          episode(own, unknown, ceiling),
        ]).toEqual([`own '${own}' under ${ceiling}`, false]);
      }
    }
  });

  it("aLooseEpisodeIsCheckedOnItsOwnRatingAlone", () => {
    expect(episode("G", noSeries, "PG")).toBe(true);
    expect(episode("R", noSeries, "PG")).toBe(false);
    expect(episode(null, noSeries, "TV-MA")).toBe(false);
    expect(episode("", noSeries, "TV-MA")).toBe(false);
    expect(episode("NR", noSeries, "TV-MA")).toBe(false);
  });

  it("withNoCeilingEveryEpisodeIsEligible", () => {
    const series = [
      unknown,
      noSeries,
      known(null),
      known("NR"),
      known("TV-MA"),
    ];
    for (const own of [null, "", "NR", "G", "TV-MA"]) {
      for (const s of series) {
        expect(episode(own, s, null)).toBe(true);
      }
    }
  });

  it("aCeilingThatIsNotOnTheLadderIsAProgrammingError", () => {
    for (const bad of ["PG-14", "pg-13", "tv-14", "NR", "", " PG", "TV-14-V"]) {
      expect(() => isMovieEligible("G", bad)).toThrow(RangeError);
      for (const series of [known("G"), unknown, noSeries]) {
        expect(() => episode("G", series, bad)).toThrow(RangeError);
      }
    }
  });
});
