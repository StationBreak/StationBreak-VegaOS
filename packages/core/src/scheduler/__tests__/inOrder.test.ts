// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { FilmCollections, canonicalId } from "../../model/types";
import type { CanonicalId, ScheduleItem } from "../../model/types";
import {
  MS_MINUTE,
  idOf,
  noGroups,
  noWeights,
  testSettings,
} from "../../testing/schedulerSupport";
import { groupRulesOf } from "../groupRules";
import { inOrder, shuffle } from "../orderings";
import { cycle } from "../runs";

// Ported from InOrderTest.kt.

function film(digit: string, date: string | null = null): ScheduleItem {
  return {
    id: idOf(digit),
    kind: "Movie",
    runtimeMs: 30n * MS_MINUTE,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: date,
    productionYear: null,
    seriesId: null,
    seasonNumber: null,
    episodeNumber: null,
  };
}

function episode(
  id: CanonicalId,
  series: string,
  season: number,
  number: number,
  date: string | null,
): ScheduleItem {
  return {
    id,
    kind: "Episode",
    runtimeMs: 30n * MS_MINUTE,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: date,
    productionYear: null,
    seriesId: idOf(series),
    seasonNumber: season,
    episodeNumber: number,
  };
}

function ep(
  series: string,
  number: number,
  date: string | null,
  season = 1,
): ScheduleItem {
  return episode(
    canonicalId(series.repeat(30) + "0" + number),
    series,
    season,
    number,
    date,
  );
}

function ids(items: readonly ScheduleItem[]): CanonicalId[] {
  return items.map((it) => it.id);
}

function chunked<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let from = 0; from < items.length; from += size) {
    out.push(items.slice(from, from + size));
  }
  return out;
}

describe("InOrder", () => {
  it("groupsPlayStartToFinishOldestFirst", () => {
    const a1 = ep("a", 1, "1980-01-01");
    const a2 = ep("a", 2, "1980-02-01");
    const movie = film("5", "1985-01-01");
    const b1 = ep("b", 1, "1990-01-01");
    const b2 = ep("b", 2, "1990-02-01");

    expect(inOrder([b2, movie, a2, b1, a1])).toEqual([a1, a2, movie, b1, b2]);
  });

  it("anUndatedGroupPlaysLast", () => {
    const undatedFilm = film("1");
    const dated = film("9", "2001-01-01");
    const undatedEpisode = ep("c", 1, null);

    const order = inOrder([undatedEpisode, undatedFilm, dated]);

    expect(order).toEqual([dated, undatedFilm, undatedEpisode]);
  });

  it("aGroupIsPlacedByItsFirstDatedItemNotItsEarliestDate", () => {
    // The special premiered in 1970 but plays after the regular seasons, so the group sits at 1990, not at 1970.
    const special = ep("a", 9, "1970-01-01", 0);
    const first = ep("a", 1, "1990-01-01");
    const undatedSecond = ep("a", 2, null);
    const between = film("5", "1980-01-01");

    const order = inOrder([special, undatedSecond, first, between]);

    expect(order).toEqual([between, first, undatedSecond, special]);
  });

  it("aGroupWhoseFirstItemIsUndatedIsPlacedByItsFirstDatedOne", () => {
    const undatedFirst = ep("a", 1, null);
    const dated = ep("a", 2, "1975-01-01");
    const between = film("5", "1980-01-01");

    expect(inOrder([between, dated, undatedFirst])).toEqual([
      undatedFirst,
      dated,
      between,
    ]);
  });

  it("twoGroupsOfTheSameYearTieOnGroupId", () => {
    const smaller = film("1", "1999-05-05");
    const larger = film("2", "1999-05-05");

    expect(inOrder([larger, smaller])).toEqual([smaller, larger]);
  });

  it("everyFilmIsItsOwnGroupEvenInACollection", () => {
    const films = [
      film("1", "1990-01-01"),
      film("2", "1985-01-01"),
      film("3", "1995-01-01"),
      film("4", "1987-01-01"),
    ];
    const collected = groupRulesOf(
      FilmCollections.of(
        new Map(films.slice(0, 3).map((it) => [it.id, idOf("c")])),
      ),
      noWeights(),
    );
    const settings = testSettings({ orderingMode: "inOrder", blockLength: 2 });

    const withCollection = cycle(settings, films, 0n, collected);

    expect(withCollection).toEqual(cycle(settings, films, 0n, noGroups()));
    expect(withCollection.flatMap((it) => ids(it.items))).toEqual(
      ["2", "4", "1", "3"].map((it) => idOf(it)),
    );
  });

  it("inOrderRunsAreBlockLengthChunks", () => {
    const pool = [1, 2, 3, 4, 5, 6, 7].map((it) =>
      ep("a", it, `1980-01-0${it}`),
    );

    for (const block of [1, 3]) {
      const runs = cycle(
        testSettings({ orderingMode: "inOrder", blockLength: block }),
        pool,
        0n,
        noGroups(),
      );

      expect(runs.map((it) => it.items)).toEqual(chunked(pool, block));
    }
  });

  it("inOrderIsAPureFunctionOfTheSet", () => {
    const pool = [
      ep("a", 1, "1980-01-01"),
      ep("a", 2, null),
      film("5", "1985-01-01"),
      film("6"),
      ep("b", 1, "1985-01-01"),
    ];
    const expected = inOrder(pool);

    expect(inOrder([...pool].reverse())).toEqual(expected);
    expect(inOrder(shuffle(pool, 42n))).toEqual(expected);
  });

  it("aGroupJoiningNeverReordersTheOthers", () => {
    const pool = [
      ep("a", 1, "1980-01-01"),
      film("5", "1985-01-01"),
      ep("b", 1, "1990-01-01"),
      film("6"),
    ];
    const before = inOrder(pool);

    for (const year of ["1970", "1982", "1985", "1995"]) {
      const joiner = film("f", `${year}-06-01`);
      const after = inOrder([...pool, joiner]).filter((it) => it !== joiner);

      expect([`joiner of ${year}`, after]).toEqual([
        `joiner of ${year}`,
        before,
      ]);
    }
  });

  it("capsAreIgnored", () => {
    const pool = [
      ...[1, 2, 3, 4, 5, 6].map((it) => ep("a", it, `1980-01-0${it}`)),
      film("5", "1985-01-01"),
    ];
    const plain = cycle(
      testSettings({ orderingMode: "inOrder", blockLength: 2 }),
      pool,
      0n,
      noGroups(),
    );
    const capped = cycle(
      testSettings({
        orderingMode: "inOrder",
        blockLength: 2,
        caps: { series: 1, film: 1 },
      }),
      pool,
      0n,
      noGroups(),
    );

    expect(capped).toEqual(plain);
  });
});
