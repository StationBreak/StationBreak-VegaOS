// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  ModelError,
  canonicalId,
  checkScheduleItem,
  scheduleItemGroupId,
  type CanonicalId,
  type ScheduleItem,
} from "../types";

// Ported from ScheduleItemTest.kt. Kotlin's `init` requires are `checkScheduleItem`.

const id = canonicalId("11111111111111111111111111111111");
const series = canonicalId("22222222222222222222222222222222");

function item(
  o: {
    premiereDate?: string | null;
    seasonNumber?: number | null;
    episodeNumber?: number | null;
  } = {},
): ScheduleItem {
  const built: ScheduleItem = {
    id,
    kind: "Episode",
    runtimeMs: 1_800_000n,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: o.premiereDate ?? null,
    productionYear: null,
    seriesId: null,
    seasonNumber: o.seasonNumber ?? null,
    episodeNumber: o.episodeNumber ?? null,
  };
  checkScheduleItem(built);
  return built;
}

function movie(
  o: {
    seriesId?: CanonicalId | null;
    seasonNumber?: number | null;
    episodeNumber?: number | null;
  } = {},
): ScheduleItem {
  const built: ScheduleItem = {
    id,
    kind: "Movie",
    runtimeMs: 1n,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: null,
    seriesId: o.seriesId ?? null,
    seasonNumber: o.seasonNumber ?? null,
    episodeNumber: o.episodeNumber ?? null,
  };
  checkScheduleItem(built);
  return built;
}

function accepts(year: number): ScheduleItem {
  const built: ScheduleItem = {
    id,
    kind: "Movie",
    runtimeMs: 1n,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: year,
    seriesId: null,
    seasonNumber: null,
    episodeNumber: null,
  };
  checkScheduleItem(built);
  return built;
}

describe("ScheduleItem", () => {
  it("anItemKeepsWhatItWasGiven", () => {
    const given: ScheduleItem = {
      id,
      kind: "Movie",
      runtimeMs: 7_200_000n,
      createdAtMs: -5n,
      deletedAtMs: 9n,
      premiereDate: "1969-07-20",
      productionYear: 1969,
      seriesId: null,
      seasonNumber: null,
      episodeNumber: null,
    };
    checkScheduleItem(given);
    expect(given.kind).toBe("Movie");
    expect(given.deletedAtMs).toBe(9n);
    expect(given.premiereDate).toBe("1969-07-20");
    expect(given.seriesId).toBeNull();
  });

  it("aPremiereDateIsACalendarDateAsText", () => {
    item({ premiereDate: "2020-01-01" });
    for (const bad of [
      "2020-1-1",
      "20200101",
      "2020-01-01T00:00:00Z",
      "",
      "yesterday",
    ]) {
      expect(() => item({ premiereDate: bad })).toThrow(ModelError);
    }
  });

  it("seasonAndEpisodeNumbersAreNotNegative", () => {
    item({ seasonNumber: 0, episodeNumber: 0 });
    expect(() => item({ seasonNumber: -1 })).toThrow(ModelError);
    expect(() => item({ episodeNumber: -1 })).toThrow(ModelError);
  });

  it("aMovieHasNoSeriesSeasonOrEpisode", () => {
    movie();
    expect(() => movie({ seriesId: series })).toThrow(ModelError);
    expect(() => movie({ seasonNumber: 1 })).toThrow(ModelError);
    expect(() => movie({ episodeNumber: 1 })).toThrow(ModelError);
  });

  it("anOrphanEpisodeIsAcceptedAndIsAGroupOfOne", () => {
    const orphan = item({ seasonNumber: 1, episodeNumber: 2 });
    expect(orphan.seriesId).toBeNull();
    expect(scheduleItemGroupId(orphan)).toBe(id);
    expect(scheduleItemGroupId(movie())).toBe(id);
  });

  it("anEpisodeWithASeriesIsGroupedBySeries", () => {
    const episode = { ...item(), seriesId: series };
    expect(scheduleItemGroupId(episode)).toBe(series);
  });

  it("aProductionYearIsOneToNineThousandNineHundredNinetyNine", () => {
    for (const y of [1, 999, 1969, 9999]) accepts(y);
    for (const y of [0, -1, 10000]) {
      expect(() => accepts(y)).toThrow(ModelError);
    }
  });

  it("aPremiereDateHasARealMonthAndDay", () => {
    for (const ok of ["2020-01-01", "2020-12-31", "0999-06-15"]) {
      item({ premiereDate: ok });
    }
    for (const bad of [
      "2020-00-10",
      "2020-13-10",
      "2020-01-00",
      "2020-01-32",
      "2020-99-99",
    ]) {
      expect(() => item({ premiereDate: bad })).toThrow(ModelError);
    }
  });

  it("aPremiereDateIsTenAsciiCharactersWithAYearFromOne", () => {
    for (const ok of ["0001-01-01", "9999-12-31", "2020-02-31"]) {
      item({ premiereDate: ok });
    }
    const bad = [
      "0000-01-01",
      " 2020-01-01",
      "2020-01-01 ",
      "2020-01-01\n",
      "٢2020-01-01",
      "2020-01-01T10:00",
    ];
    for (const value of bad) {
      expect(() => item({ premiereDate: value })).toThrow(ModelError);
    }
  });
});
