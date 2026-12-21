import { loadVectorFile } from "../../testing/vectors";
import {
  normaliseRating,
  ratingRank,
  withinLimit,
  isMovieEligible,
  isEpisodeEligible,
  type SeriesState,
} from "../rating";

type Vectors = {
  normalise: {
    input: string;
    normalised: string | null;
    rank: number | null;
  }[];
  eligibility: {
    maxRating: string | null;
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
};

const vectors = loadVectorFile<Vectors>("rating.json");

function seriesOf(row: Vectors["inheritance"][number]): SeriesState {
  if (row.seriesState === "known") {
    return { state: "known", rating: row.series ?? null };
  }
  return { state: row.seriesState === "unknown" ? "unknown" : "none" };
}

describe("rating ladder", () => {
  test("normalise and rank match the vectors", () => {
    const failures: string[] = [];
    for (const row of vectors.normalise) {
      if (
        normaliseRating(row.input) !== row.normalised ||
        ratingRank(row.input) !== row.rank
      ) {
        failures.push(JSON.stringify(row.input));
      }
    }
    expect(vectors.normalise.length).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  });

  test("movie eligibility matches the vectors", () => {
    const failures: string[] = [];
    for (const c of vectors.eligibility) {
      for (const r of c.eligible) {
        if (!isMovieEligible(r, c.maxRating)) {
          failures.push(`${c.maxRating} should pass ${r}`);
        }
      }
      for (const r of c.blocked) {
        if (isMovieEligible(r, c.maxRating)) {
          failures.push(`${c.maxRating} should block ${r}`);
        }
      }
    }
    expect(vectors.eligibility.length).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  });

  test("episode inheritance matches the vectors", () => {
    const failures: string[] = [];
    for (const row of vectors.inheritance) {
      if (
        isEpisodeEligible(row.own, seriesOf(row), row.maxRating) !==
        row.eligible
      ) {
        failures.push(JSON.stringify(row));
      }
    }
    expect(vectors.inheritance.length).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  });

  test("a null or undefined rating has no rank", () => {
    expect(ratingRank(null)).toBeNull();
    expect(ratingRank(undefined)).toBeNull();
  });

  test("a ceiling that is not a ladder name is a programming error", () => {
    expect(() => isMovieEligible("G", "NR")).toThrow(RangeError);
    expect(() => isEpisodeEligible("G", { state: "none" }, "NR")).toThrow(
      RangeError,
    );
  });

  test("no ceiling admits everything, even an unknown series", () => {
    expect(isMovieEligible(null, null)).toBe(true);
    expect(isEpisodeEligible(null, { state: "unknown" }, null)).toBe(true);
  });
});

describe("withinLimit", () => {
  it("is true at or below the limit, false above, unrated or unknown", () => {
    expect(withinLimit("G", "PG")).toBe(true);
    expect(withinLimit("PG", "PG")).toBe(true);
    expect(withinLimit("PG-13", "PG")).toBe(false);
    expect(withinLimit(null, "PG")).toBe(false);
    expect(withinLimit("nonsense", "PG")).toBe(false);
  });
  it("throws when the limit is not on the ladder", () => {
    expect(() => withinLimit("PG", "nonsense")).toThrow();
  });
});
