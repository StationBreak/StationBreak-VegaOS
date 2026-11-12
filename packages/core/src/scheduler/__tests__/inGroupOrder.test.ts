// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { canonicalId, type ScheduleItem } from "../../model/types";
import { idOf, testItem } from "../../testing/schedulerSupport";
import {
  chronological,
  chronologicalKey,
  inGroupKey,
  orderingGroups,
} from "../orderings";

// Ported from InGroupOrderTest.kt. The order of episodes inside a `randomInOrder` group (owner decision Q3): the
// numbering decides, not the air date. The key is season class (regular season 0, specials 1, missing season 2),
// season, episode (missing last), undated flag, date, ID bytes.

const series = idOf("7");

function episode(
  digit: string,
  season: number | null,
  number: number | null,
  date: string | null,
): ScheduleItem {
  return {
    ...testItem(idOf(digit), { kind: "Episode" }),
    seriesId: series,
    seasonNumber: season,
    episodeNumber: number,
    premiereDate: date,
  };
}

function inGroup(...items: ScheduleItem[]): string[] {
  const groups = orderingGroups(items, 1n);
  expect(groups.length).toBe(1);
  return groups[0].items.map((it) => it.id.charAt(0));
}

describe("InGroupOrder", () => {
  it("theNumberingDecidesWhenDatesDisagree", () => {
    // E2 aired before E1: it still plays after it.
    const e1 = episode("a", 1, 1, "2020-03-01");
    const e2 = episode("b", 1, 2, "2020-01-01");
    expect(inGroup(e2, e1)).toEqual(["a", "b"]);
  });

  it("anUndatedFirstEpisodePlaysFirst", () => {
    const e1 = episode("a", 1, 1, null);
    const e2 = episode("b", 1, 2, "2020-01-01");
    expect(inGroup(e2, e1)).toEqual(["a", "b"]);
  });

  it("specialsPlayAfterTheLastSeason", () => {
    const special = episode("a", 0, 1, "2019-01-01");
    const s1 = episode("b", 1, 1, "2020-01-01");
    const s2 = episode("c", 2, 1, "2021-01-01");
    expect(inGroup(special, s2, s1)).toEqual(["b", "c", "a"]);
  });

  it("aMissingSeasonPlaysAfterTheSpecials", () => {
    const special = episode("a", 0, 1, "2019-01-01");
    const s1 = episode("b", 1, 1, "2020-01-01");
    const loose = episode("c", null, 1, "2018-01-01");
    expect(inGroup(loose, special, s1)).toEqual(["b", "a", "c"]);
  });

  it("aMissingEpisodeIsLastInItsSeasonAndTwoMissingOnesTieOnDateThenId", () => {
    const e1 = episode("a", 1, 1, "2020-05-01");
    const none1 = episode("b", 1, null, "2020-02-01");
    const none2 = episode("c", 1, null, null);
    const none3 = episode("d", 1, null, "2020-01-01");
    // Ties on season and episode: dated before undated, then date, then ID.
    expect(inGroup(none3, none2, none1, e1)).toEqual(["a", "d", "b", "c"]);
  });

  it("theChronologicalKeyIsStillDateFirst", () => {
    const e1 = episode("a", 1, 1, "2020-03-01");
    const e2 = episode("b", 1, 2, "2020-01-01");
    expect(chronological([e1, e2]).map((it) => it.id.charAt(0))).toEqual([
      "b",
      "a",
    ]);
    expect(chronologicalKey(e2, e1)).toBeLessThan(0);
    expect(inGroupKey(e1, e2)).toBeLessThan(0);
  });

  it("aMovieIsAGroupOfOne", () => {
    const movie = testItem(canonicalId("9".repeat(32)));
    expect(
      orderingGroups([movie], 1n)[0].items.map((it) => it.id.charAt(0)),
    ).toEqual(["9"]);
  });
});
