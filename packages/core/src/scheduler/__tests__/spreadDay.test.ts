// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from SpreadDayTest.kt.

import { TITLE_WEIGHTS_NONE } from "../../model/schedule";
import { FilmCollections } from "../../model/types";
import type { ScheduleItem } from "../../model/types";
import { MS_MINUTE, filmIdOf, filmOf } from "../../testing/schedulerSupport";
import {
  SpreadCases,
  curatedRuns,
  spreadSettings,
} from "../../testing/spreadSupport";
import { groupRulesOf } from "../groupRules";

/**
 * The spread end of the day (rules format version 5) for `shuffle` and `curated`, worked by hand in whole minutes on
 * a 24-hour window from minute 0 unless a case says otherwise. Ten 140-minute films end at 1400, so the leftover is 40
 * minutes; with four items to place, `k = 4` and the points are 280, 700, 980 and 1400.
 */

const cases = new SpreadCases();
const curated = spreadSettings("curated");
const shuffle = spreadSettings("shuffle");

/** [count] films from `f[from]` up, [minutes] long each. */
function films(count: number, minutes: number, from = 1): ScheduleItem[] {
  return Array.from({ length: count }, (_, k) =>
    cases.single(`f${from + k}`, minutes),
  );
}

/** Kotlin's `List == List` for the walk queue: the same items, in the same order. */
function sameOrder(
  a: readonly ScheduleItem[],
  b: readonly ScheduleItem[],
): boolean {
  return a.length === b.length && a.every((it, i) => it.id === b[i].id);
}

describe("SpreadDay", () => {
  it("aCuratedDaySpreadsItsShortsAcrossTheDay", () => {
    const theFilms = films(10, 140);
    const shorts = [1, 2, 3, 4].map((k) => cases.single(`s${k}`, 10));
    const laid = cases.laid(
      0,
      theFilms.map((it) => [it]),
    );
    const blocks = cases.spreadOf(
      curated,
      laid,
      [...shorts, ...theFilms],
      0,
      1440,
      { firstItem: 10 },
    );
    const expected = [
      "0-140:f1",
      "140-280:f2",
      "280-290:s1",
      "290-430:f3",
      "430-570:f4",
      "570-710:f5",
      "710-720:s2",
      "720-860:f6",
      "860-1000:f7",
      "1000-1010:s3",
      "1010-1150:f8",
      "1150-1290:f9",
      "1290-1430:f10",
      "1430-1440:s4",
    ];
    expect(cases.describe(blocks)).toEqual(expected);
  });

  it("aCuratedSameSeriesShortWaitsForItsGroupsRepeatGap", () => {
    const x1 = cases.ep("x1", 1, 1, 140);
    const x2 = cases.ep("x2", 1, 2, 10);
    const regular = [cases.single("f1", 140), x1, ...films(8, 140, 3)];
    const shorts = [x2, ...[2, 3, 4].map((k) => cases.single(`s${k}`, 10))];
    const laid = cases.laid(
      0,
      regular.map((it) => [it]),
    );
    // x1 ends at 280, so x2 may air from 280 + 180 = 460: not at the break at 280, at the one at 700.
    const blocks = cases.spreadOf(
      curated,
      laid,
      [...shorts, ...regular],
      0,
      1440,
      { firstItem: 10 },
    );
    const expected = [
      "0-140:f1",
      "140-280:x1",
      "280-420:f3",
      "420-560:f4",
      "560-700:f5",
      "700-710:x2",
      "710-720:s2",
      "720-860:f6",
      "860-1000:f7",
      "1000-1010:s3",
      "1010-1150:f8",
      "1150-1290:f9",
      "1290-1430:f10",
      "1430-1440:s4",
    ];
    expect(cases.describe(blocks)).toEqual(expected);
    // With no repeat gap it takes the first break.
    const noGap = spreadSettings("curated", { repeatGapMs: 0n });
    const without = cases.spreadOf(
      noGap,
      laid,
      [...shorts, ...regular],
      0,
      1440,
      { firstItem: 10 },
    );
    expect(cases.describe(without).includes("280-290:x2")).toBe(true);
  });

  it("aCuratedShortNeverPrecedesAnEarlierItemInItsGroupsWalkQueue", () => {
    // A collection of three 10-minute films. Its walk queue is read from the walk, on a seed that rotates it away
    // from release order.
    const collection = filmIdOf(900);
    const members = [1, 2, 3].map((k) =>
      cases.named(filmOf(900 + k, 10, 2000 + k), `c${2000 + k}`),
    );
    const groups = groupRulesOf(
      FilmCollections.of(
        new Map(members.map((it) => [it.id, collection] as const)),
      ),
      TITLE_WEIGHTS_NONE,
    );
    let seedN = 1n;
    let queue = curatedRuns(members, seedN, groups, curated).flatMap(
      (run) => run.items,
    );
    while (sameOrder(queue, members)) {
      seedN++;
      queue = curatedRuns(members, seedN, groups, curated).flatMap(
        (run) => run.items,
      );
    }
    expect(queue).not.toEqual(members);
    const [q0, q1, q2] = queue;
    const showFilms = films(10, 150);
    // The cycle is f1, q0, f2 .. f10, q1, q2. f10 does not fit after f9 (1360), so the visit starts there.
    const regular = [
      [showFilms[0]],
      [q0],
      ...showFilms.slice(1, 9).map((it) => [it]),
    ];
    const laid = cases.laid(0, regular);
    const visit = [
      showFilms[9],
      q1,
      q2,
      showFilms[0],
      q0,
      ...showFilms.slice(1, 9),
    ];
    const blocks = cases.spreadOf(curated, laid, visit, 0, 1440, {
      firstItem: 10,
      groups,
    });
    const [a, b, c] = queue.map((it) => cases.label(it));
    const expected = [
      "0-150:f1",
      "150-160:break",
      `160-170:${a}`,
      "170-320:f2",
      "320-330:break",
      "330-480:f3",
      "480-630:f4",
      `630-640:${a}`,
      `640-650:${b}`,
      `650-660:${c}`,
      "660-670:break",
      "670-820:f5",
      "820-970:f6",
      "970-980:break",
      "980-1130:f7",
      "1130-1280:f8",
      "1280-1430:f9",
      "1430-1440:break",
    ];
    expect(cases.describe(blocks)).toEqual(expected);
    const firstAirings = cases
      .programmes(blocks)
      .filter((it) => it.startsWith("c"))
      .filter((it, index, all) => all.indexOf(it) === index);
    expect(firstAirings).toEqual(queue.map((it) => cases.label(it)));
  });

  it("aCuratedUnitThatWrapsTheCycleAirsInWalkOrder", () => {
    const e2 = cases.ep("e2", 1, 2, 10);
    const e9 = cases.ep("e9", 1, 9, 10);
    const s = cases.single("s", 10);
    const theFilms = films(10, 150);
    // The cycle is f1, e2, f2 .. f10, e9, s; the visit starts at f10 and wraps, so F holds e9, s, e2.
    const regular = [
      [theFilms[0]],
      [e2],
      ...theFilms.slice(1, 9).map((it) => [it]),
    ];
    const laid = cases.laid(0, regular);
    const visit = [
      theFilms[9],
      e9,
      s,
      theFilms[0],
      e2,
      ...theFilms.slice(1, 9),
    ];
    const blocks = cases.spreadOf(curated, laid, visit, 0, 1440, {
      firstItem: 10,
    });
    // The series' unit sits at e9's place in F (unit 0, before s) and airs e2 then e9, after e2's repeat gap.
    const expected = [
      "0-150:f1",
      "150-160:break",
      "160-170:e2",
      "170-320:f2",
      "320-330:s",
      "330-340:break",
      "340-490:f3",
      "490-640:f4",
      "640-650:e2",
      "650-660:e9",
      "660-670:break",
      "670-820:f5",
      "820-970:f6",
      "970-980:break",
      "980-1130:f7",
      "1130-1280:f8",
      "1280-1430:f9",
      "1430-1440:break",
    ];
    expect(cases.describe(blocks)).toEqual(expected);
  });

  it("aCuratedSameSeriesShortWithNoValidBreakIsDropped", () => {
    const x1 = cases.ep("x1", 1, 1, 140);
    const x2 = cases.ep("x2", 1, 2, 12);
    const regular = [...films(9, 140), x1];
    const shorts = [
      x2,
      cases.single("s2", 10),
      cases.single("s3", 10),
      cases.single("s4", 8),
    ];
    const laid = cases.laid(
      0,
      regular.map((it) => [it]),
    );
    // x1 ends at 1400, the last point: no break is 180 minutes after it, so x2 is dropped and its 12 minutes go
    // to the cards (3 minutes at each break).
    const blocks = cases.spreadOf(
      curated,
      laid,
      [...shorts, ...regular],
      0,
      1440,
      { firstItem: 10 },
    );
    const expected = [
      "0-140:f1",
      "140-280:f2",
      "280-283:break",
      "283-423:f3",
      "423-563:f4",
      "563-703:f5",
      "703-713:s2",
      "713-716:break",
      "716-856:f6",
      "856-996:f7",
      "996-1006:s3",
      "1006-1009:break",
      "1009-1149:f8",
      "1149-1289:f9",
      "1289-1429:x1",
      "1429-1437:s4",
      "1437-1440:break",
    ];
    expect(cases.describe(blocks)).toEqual(expected);
  });

  it("aShuffleShortNeverReplaysStraightAfterItsAiring", () => {
    const s = cases.single("s", 10);
    const head = films(4, 140);
    const f5 = cases.single("f5", 130);
    const tail = films(5, 140, 6);
    const g = cases.single("g", 100);
    const t1 = cases.single("t1", 10);
    const t2 = cases.single("t2", 10);
    const runs = [
      ...head.map((it) => [it]),
      [f5, s],
      ...tail.map((it) => [it]),
    ];
    const laid = cases.laid(0, runs);
    const visit = [g, t1, t2, ...head, f5, s, ...tail];
    // Points 140, 420, 700, 980, 1400. s's run ends at 700, so its replay skips that break for the one at 980.
    const blocks = cases.spreadOf(shuffle, laid, visit, 0, 1440, {
      firstItem: 11,
    });
    const expected = [
      "0-140:f1",
      "140-150:t1",
      "150-152:break",
      "152-292:f2",
      "292-432:f3",
      "432-442:t2",
      "442-444:break",
      "444-584:f4",
      "584-714:f5",
      "714-724:s",
      "724-726:break",
      "726-866:f6",
      "866-1006:f7",
      "1006-1016:s",
      "1016-1018:break",
      "1018-1158:f8",
      "1158-1298:f9",
      "1298-1438:f10",
      "1438-1440:break",
    ];
    expect(cases.describe(blocks)).toEqual(expected);
  });

  it("aDayWithNoBoundaryBeforeCGetsOneClosingBreak", () => {
    const f1 = cases.single("f1", 1300);
    const one = cases.spreadOf(curated, cases.laid(0, [[f1]]), [f1], 0, 1440);
    expect(cases.describe(one)).toEqual(["0-1300:f1", "1300-1440:break"]);
    // A late repair whose tail starts at c: one break at c, holding the short and then the card.
    const s = cases.single("s", 20);
    const late = cases.spreadOf(
      curated,
      cases.laid(1300, []),
      [s, f1],
      1300,
      1440,
      { pastAirings: [{ item: f1, endMs: 1300n * MS_MINUTE }] },
    );
    expect(cases.describe(late)).toEqual(["1300-1320:s", "1320-1440:break"]);
  });

  it("aShuffleShortPastAiringFromNeedsABoundaryAfterItsEnd", () => {
    const s = cases.single("s", 10);
    const t = cases.single("t", 10);
    const f = [
      cases.single("f1", 300),
      cases.single("f2", 300),
      cases.single("f3", 280),
    ];
    const before = [{ item: s, endMs: 540n * MS_MINUTE }];
    // The tail runs from 540. s ended at 540, so its run end is 540 and the break at 840 is after it.
    const laid = cases.laid(
      540,
      f.map((it) => [it]),
    );
    const blocks = cases.spreadOf(shuffle, laid, [s, t, ...f], 540, 1440, {
      pastAirings: before,
    });
    expect(cases.describe(blocks)).toEqual([
      "540-840:f1",
      "840-850:s",
      "850-1150:f2",
      "1150-1430:f3",
      "1430-1440:t",
    ]);
    // With no run in the tail the only point is 540 itself, which is not after s's end: s is dropped.
    const empty = cases.spreadOf(
      shuffle,
      cases.laid(540, []),
      [s, t],
      540,
      1440,
      {
        pastAirings: before,
      },
    );
    expect(cases.describe(empty)).toEqual(["540-550:t", "550-1440:break"]);
  });

  it("placedSumDecidesBetweenUnairedAndAll", () => {
    const u = cases.single("u", 25);
    const v = cases.single("v", 10);
    const r = cases.single("r", 15);
    const g = cases.single("g", 100);
    const f = films(9, 140);
    const f10 = cases.single("f10", 125);
    const laid = cases.laid(0, [...f.map((it) => [it]), [r], [f10]]);
    const visit = [g, u, v, ...f, r, f10];
    // A = {u, r} sums 40, but r ended at 1275 and cannot replay before 1455, so A places 25; U = {u, v} places 35.
    const blocks = cases.spreadOf(curated, laid, visit, 0, 1440, {
      firstItem: 11,
    });
    const expected = [
      "0-140:f1",
      "140-165:u",
      "165-166:break",
      "166-306:f2",
      "306-446:f3",
      "446-456:v",
      "456-457:break",
      "457-597:f4",
      "597-737:f5",
      "737-738:break",
      "738-878:f6",
      "878-1018:f7",
      "1018-1019:break",
      "1019-1159:f8",
      "1159-1299:f9",
      "1299-1314:r",
      "1314-1439:f10",
      "1439-1440:break",
    ];
    expect(cases.describe(blocks)).toEqual(expected);
    // With a 60-minute gap r can replay at 1400, so A places all 40 and wins.
    const shortGap = spreadSettings("curated", {
      repeatGapMs: 60n * MS_MINUTE,
    });
    const replayed = cases.spreadOf(shortGap, laid, visit, 0, 1440, {
      firstItem: 11,
    });
    const withReplay = [
      "0-140:f1",
      "140-280:f2",
      "280-420:f3",
      "420-560:f4",
      "560-700:f5",
      "700-725:u",
      "725-865:f6",
      "865-1005:f7",
      "1005-1145:f8",
      "1145-1285:f9",
      "1285-1300:r",
      "1300-1425:f10",
      "1425-1440:r",
    ];
    expect(cases.describe(replayed)).toEqual(withReplay);
  });

  it("firstFitWinsWhenTheCapLeavesTheBestShortsOut", () => {
    const f = cases.single("f", 1400);
    const a = Array.from({ length: 64 }, (_, k) => cases.single(`a${k}`, 15));
    const z = cases.single("z", 10);
    // U and A see only the first 64 shorts (30 minutes); first fit reaches z beyond them and fills all 40.
    const capped = cases.spreadOf(
      shuffle,
      cases.laid(0, [[f]]),
      [...a, z, f],
      0,
      1440,
      { firstItem: 1 },
    );
    expect(cases.describe(capped)).toEqual([
      "0-1400:f",
      "1400-1415:a0",
      "1415-1430:a1",
      "1430-1440:z",
    ]);

    // A tie between U and the others keeps U: the unaired a and b, not s again.
    const g = cases.single("g", 1410);
    const s = cases.single("s", 15);
    const b = cases.single("b", 15);
    const tieU = cases.spreadOf(
      shuffle,
      cases.laid(0, [[g]]),
      [s, a[0], b, g],
      0,
      1440,
      { pastAirings: [{ item: s, endMs: 0n }] },
    );
    expect(cases.describe(tieU)).toEqual([
      "0-1410:g",
      "1410-1425:a0",
      "1425-1440:b",
    ]);

    // Everything aired before: U is empty; A = {12, 18} and first fit = {10, 12, 8} both fill 30, and A is kept.
    const w = [
      cases.single("w10", 10),
      cases.single("w12", 12),
      cases.single("w18", 18),
      cases.single("w8", 8),
    ];
    const tieA = cases.spreadOf(
      shuffle,
      cases.laid(0, [[g]]),
      [...w, g],
      0,
      1440,
      {
        pastAirings: w.map((it) => ({ item: it, endMs: 0n })),
      },
    );
    expect(cases.describe(tieA)).toEqual([
      "0-1410:g",
      "1410-1422:w12",
      "1422-1440:w18",
    ]);
  });

  it("aGridShuffleKeepsFillEndsSelectionWhenItEndsLater", () => {
    const grid = spreadSettings("shuffle", { grid: true });
    const f = cases.single("f", 1380);
    const b = cases.single("b", 10);
    const a = cases.single("a", 50);
    const c = cases.single("c", 25);
    // By slot, best fit takes a alone (60 minutes, ending at 1430); first fit takes b and c, ending at 1435.
    const blocks = cases.spreadOf(
      grid,
      cases.laid(0, [[f]]),
      [b, a, c, f],
      0,
      1440,
    );
    expect(cases.describe(blocks)).toEqual([
      "0-1380:f",
      "1380-1390:b",
      "1390-1410:slate",
      "1410-1435:c",
      "1435-1440:break",
    ]);
  });

  it("aCuratedGridChannelFillsBySlotLength", () => {
    const grid = spreadSettings("curated", { grid: true });
    const f = cases.single("f", 1350);
    const a = cases.single("a", 10);
    const b = cases.single("b", 40);
    const c = cases.single("c", 20);
    // 90 minutes to the end: slots 30 + 60 fill them, so c (which would fit by runtime) is left out.
    const blocks = cases.spreadOf(
      grid,
      cases.laid(0, [[f]]),
      [a, b, c, f],
      0,
      1440,
    );
    expect(cases.describe(blocks)).toEqual([
      "0-1350:f",
      "1350-1360:a",
      "1360-1380:slate",
      "1380-1420:b",
      "1420-1440:break",
    ]);
  });

  it("aGridCuratedChannelPrefersShortsThatHaveNotAired", () => {
    const grid = spreadSettings("curated", { grid: true });
    const f = cases.single("f", 1380);
    const s = cases.single("s", 25);
    const a = cases.single("a", 25);
    const b = cases.single("b", 25);
    // 60 minutes to the end. All items: {s, a} (slots 30 + 30); the unaired: {a, b}, as much, so they are kept.
    const blocks = cases.spreadOf(
      grid,
      cases.laid(0, [[f]]),
      [s, a, b, f],
      0,
      1440,
      { pastAirings: [{ item: s, endMs: 0n }] },
    );
    expect(cases.describe(blocks)).toEqual([
      "0-1380:f",
      "1380-1405:a",
      "1405-1410:slate",
      "1410-1435:b",
      "1435-1440:break",
    ]);
  });

  it("aOneHourEpochHasOneBreak", () => {
    const f = cases.single("f", 25);
    const g = cases.single("g", 25);
    const u = cases.single("u", 7);
    const v = cases.single("v", 5);
    const oneHour = spreadSettings("curated", { epochHours: 1 });
    const laid = cases.laid(0, [[f], [g]]);
    const blocks = cases.spreadOf(oneHour, laid, [u, v, f, g], 0, 60, {
      firstItem: 2,
    });
    expect(cases.describe(blocks)).toEqual([
      "0-25:f",
      "25-50:g",
      "50-57:u",
      "57-60:break",
    ]);
  });

  it("aRepairTailSpreadsOnlyAfterFromAndHonoursEarlierAirings", () => {
    const x1 = cases.ep("x1", 1, 1, 30);
    const x2 = cases.ep("x2", 1, 2, 20);
    const shorts = [
      x2,
      ...["u", "v", "w", "z"].map((it) => cases.single(it, 20)),
    ];
    const f = films(4, 200);
    const laid = cases.laid(
      540,
      f.map((it) => [it]),
    );
    // A tail from 540 (15:00 on a day from 06:00): 900 minutes, so k is at most 6. x1 aired before, ending 530.
    const early = cases.spreadOf(curated, laid, [...shorts, ...f], 540, 1440, {
      firstItem: 4,
      pastAirings: [{ item: x1, endMs: 530n * MS_MINUTE }],
    });
    const expected = [
      "540-740:f1",
      "740-760:x2",
      "760-780:v",
      "780-800:z",
      "800-1000:f2",
      "1000-1200:f3",
      "1200-1400:f4",
      "1400-1420:u",
      "1420-1440:w",
    ];
    expect(cases.describe(early)).toEqual(expected);
    // x1 ending at 600 makes x2 wait until 780, so it goes to the break at the end.
    const late = cases.spreadOf(curated, laid, [...shorts, ...f], 540, 1440, {
      firstItem: 4,
      pastAirings: [{ item: x1, endMs: 600n * MS_MINUTE }],
    });
    const waited = [
      "540-740:f1",
      "740-760:v",
      "760-780:z",
      "780-980:f2",
      "980-1180:f3",
      "1180-1380:f4",
      "1380-1400:x2",
      "1400-1420:u",
      "1420-1440:w",
    ];
    expect(cases.describe(late)).toEqual(waited);
  });
});
