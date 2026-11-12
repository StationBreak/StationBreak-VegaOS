// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  ModelError,
  SCHEDULE_ITEM_PROBLEM_MESSAGES,
  canonicalId,
  checkScheduleItem,
  scheduleItemProblem,
  type CanonicalId,
  type ScheduleItem,
  type ScheduleItemKind,
} from "../types";

// Ported from ScheduleItemProblemTest.kt. `ScheduleItem.problem` is the one place the item checks live (spec 09,
// Granny M1): the init requires it to find nothing, and a caller that must not throw (the library cache's as-of read)
// asks it first.

const id = canonicalId("11111111111111111111111111111111");
const series = canonicalId("22222222222222222222222222222222");

interface Parts {
  kind?: ScheduleItemKind;
  premiereDate?: string | null;
  productionYear?: number | null;
  seriesId?: CanonicalId | null;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}

function problem(p: Parts = {}) {
  return scheduleItemProblem(
    p.kind ?? "Episode",
    p.premiereDate ?? null,
    p.productionYear ?? null,
    p.seriesId ?? null,
    p.seasonNumber ?? null,
    p.episodeNumber ?? null,
  );
}

function build(p: Parts = {}): ScheduleItem {
  const item: ScheduleItem = {
    id,
    kind: p.kind ?? "Episode",
    runtimeMs: 1_800_000n,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: p.premiereDate ?? null,
    productionYear: p.productionYear ?? null,
    seriesId: p.seriesId ?? null,
    seasonNumber: p.seasonNumber ?? null,
    episodeNumber: p.episodeNumber ?? null,
  };
  checkScheduleItem(item);
  return item;
}

describe("ScheduleItemProblem", () => {
  it("aValidItemHasNoProblem", () => {
    expect(problem()).toBeNull();
    expect(
      problem({
        premiereDate: "0001-01-01",
        productionYear: 1,
        seasonNumber: 0,
        episodeNumber: 0,
      }),
    ).toBeNull();
    expect(
      problem({
        premiereDate: "9999-12-31",
        productionYear: 9999,
        seriesId: series,
      }),
    ).toBeNull();
    expect(problem({ kind: "Movie" })).toBeNull();
  });

  it("eachProblemIsNamed", () => {
    const dates = [
      "2020-1-1",
      "20200101",
      "2020-01-01T00:00:00Z",
      "",
      "yesterday",
      "0000-01-01",
      "2020-13-01",
    ];
    for (const bad of dates) {
      expect([bad, problem({ premiereDate: bad })]).toEqual([
        bad,
        "PremiereDateMalformed",
      ]);
    }
    for (const bad of [0, -1, 10_000]) {
      expect([bad, problem({ productionYear: bad })]).toEqual([
        bad,
        "ProductionYearOutOfRange",
      ]);
    }
    expect(problem({ seasonNumber: -1 })).toBe("SeasonNegative");
    expect(problem({ episodeNumber: -1 })).toBe("EpisodeNegative");
    expect(problem({ kind: "Movie", seriesId: series })).toBe(
      "MovieHasSeriesData",
    );
    expect(problem({ kind: "Movie", seasonNumber: 1 })).toBe(
      "MovieHasSeriesData",
    );
    expect(problem({ kind: "Movie", episodeNumber: 1 })).toBe(
      "MovieHasSeriesData",
    );
  });

  it("theFirstProblemInTheOrderOfTheChecksIsReported", () => {
    expect(
      problem({ premiereDate: "x", productionYear: 0, seasonNumber: -1 }),
    ).toBe("PremiereDateMalformed");
    expect(problem({ productionYear: 0, seasonNumber: -1 })).toBe(
      "ProductionYearOutOfRange",
    );
    expect(problem({ seasonNumber: -1, episodeNumber: -1 })).toBe(
      "SeasonNegative",
    );
  });

  it("theInitRefusesExactlyWhatProblemFindsWithTheProblemsMessage", () => {
    const cases: [Parts][] = [
      [{ premiereDate: "x" }],
      [{ productionYear: 0 }],
      [{ seasonNumber: -1 }],
      [{ episodeNumber: -1 }],
      [{ kind: "Movie", seasonNumber: 1 }],
    ];
    for (const [parts] of cases) {
      const found = problem(parts);
      expect(found).not.toBeNull();
      expect(() => build(parts)).toThrow(ModelError);
      expect(() => build(parts)).toThrow(
        SCHEDULE_ITEM_PROBLEM_MESSAGES[found as NonNullable<typeof found>],
      );
    }
  });

  it("theMessagesAreTheOnesTheInitAlwaysHad", () => {
    const date = "A premiere date is YYYY-MM-DD, with a year from 0001 to 9999";
    expect(SCHEDULE_ITEM_PROBLEM_MESSAGES.PremiereDateMalformed).toBe(date);
    expect(SCHEDULE_ITEM_PROBLEM_MESSAGES.ProductionYearOutOfRange).toBe(
      "A production year is 1 to 9999",
    );
    expect(SCHEDULE_ITEM_PROBLEM_MESSAGES.SeasonNegative).toBe(
      "A season number is not negative",
    );
    expect(SCHEDULE_ITEM_PROBLEM_MESSAGES.EpisodeNegative).toBe(
      "An episode number is not negative",
    );
    expect(SCHEDULE_ITEM_PROBLEM_MESSAGES.MovieHasSeriesData).toBe(
      "A movie has no series, season or episode number",
    );
  });
});
