// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { loadVectorFile } from "../../testing/vectors";
import {
  isEpisodeEligible,
  isMovieEligible,
  normaliseRating,
  ratingRank,
  type SeriesState,
} from "../rating";
import { RATINGS, RATING_TIERS } from "../vocabulary";

// Ported from RatingVectorsTest.kt. Normalisation and eligibility against `docs/rules-format/vectors/rating.json`. The
// expected values come from an independent reference built on Jellyfin 12.1's own US rating table.

interface File {
  ladder: { ratings: string[] }[];
  normalise: {
    input: string;
    normalised: string | null;
    rank: number | null;
  }[];
  eligibility: {
    maxRating: string;
    eligible: (string | null)[];
    blocked: (string | null)[];
  }[];
  inheritance: {
    own: string | null;
    seriesState: string;
    series?: string | null;
    maxRating: string | null;
    eligible: boolean;
  }[];
}

const file = loadVectorFile<File>("rating.json");

describe("RatingVectors", () => {
  it("theFileLadderIsTheCodeLadder", () => {
    expect(file.ladder.map((row) => row.ratings)).toEqual(RATING_TIERS);
  });

  it("everyStringNormalisesAndRanksAsTheFileSays", () => {
    // The file has the whole of Jellyfin's US table and the awkward cases.
    expect(file.normalise.length).toBeGreaterThanOrEqual(90);
    for (const row of file.normalise) {
      expect([`normalise '${row.input}'`, normaliseRating(row.input)]).toEqual([
        `normalise '${row.input}'`,
        row.normalised,
      ]);
      expect([`rank '${row.input}'`, ratingRank(row.input)]).toEqual([
        `rank '${row.input}'`,
        row.rank,
      ]);
    }
  });

  it("everyCeilingAdmitsAndBlocksAsTheFileSays", () => {
    // One row per ceiling.
    expect(file.eligibility.length).toBe(RATINGS.size);
    for (const row of file.eligibility) {
      for (const item of row.eligible) {
        expect([
          `'${item}' under ${row.maxRating}`,
          isMovieEligible(item, row.maxRating),
        ]).toEqual([`'${item}' under ${row.maxRating}`, true]);
      }
      for (const item of row.blocked) {
        expect([
          `'${item}' under ${row.maxRating}`,
          isMovieEligible(item, row.maxRating),
        ]).toEqual([`'${item}' under ${row.maxRating}`, false]);
      }
    }
  });

  it("inheritanceFollowsTheFile", () => {
    expect(file.inheritance.length).toBeGreaterThanOrEqual(40);
    const states = new Set<string>();
    for (const row of file.inheritance) {
      states.add(row.seriesState);
      // 'series' is read only when the state is "known"; the other states carry no series.
      let series: SeriesState;
      switch (row.seriesState) {
        case "known":
          series = { state: "known", rating: row.series ?? null };
          break;
        case "unknown":
          series = { state: "unknown" };
          break;
        case "none":
          series = { state: "none" };
          break;
        default:
          throw new Error(`unknown seriesState '${row.seriesState}'`);
      }
      if (row.seriesState !== "known") expect("series" in row).toBe(false);
      const label = `own=${row.own} series=${JSON.stringify(series)} ceiling=${row.maxRating}`;
      expect([
        label,
        isEpisodeEligible(row.own, series, row.maxRating),
      ]).toEqual([label, row.eligible]);
    }
    expect(states).toEqual(new Set(["known", "unknown", "none"]));
  });
});
