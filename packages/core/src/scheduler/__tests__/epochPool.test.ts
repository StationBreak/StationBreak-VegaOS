// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ModelError } from "../../model/types";
import { epochMs, graceMs } from "../../model/schedule";
import type { SchedulerSettings } from "../../model/schedule";
import type { RuntimeFilter, ScheduleItem } from "../../model/types";
import {
  LONG_AGO,
  MS_HOUR,
  MS_MINUTE,
  idOf,
  noKeeps,
  testItem,
  testSettings,
} from "../../testing/schedulerSupport";
import { buildDay } from "../epochPool";
import { epochStart } from "../epochs";

// Ported from EpochPoolTest.kt. The per-epoch pool (spec 08, Unit 1). With `S = epochStart(n)` and
// `G = graceHours * 3,600,000`, an item is in epoch `n`'s pool when `createdAt < S - G`, `deletedAt` is absent or
// `>= S - G`, and `0 < runtime <= epochMs`.
//
// The channel below is UTC-5, day starts 06:00, 24-hour epochs, grace 6 h. For `n = 0`: `S = 39,600,000`
// (1970-01-01T11:00Z) and `S - G = 18,000,000`. Kotlin's `EpochPool.build(settings, items, n, keeps)` is `buildDay`.

const settings = testSettings({
  utcOffsetMinutes: -300,
  startMinuteOfDay: 360,
  epochHours: 24,
  graceHours: 6,
});
const cutoffMs = 18_000_000n;

const LONG_MAX = 9_223_372_036_854_775_807n;
const LONG_MIN = -9_223_372_036_854_775_808n;

function firstDigits(items: readonly ScheduleItem[]): string[] {
  return items.map((it) => it.id.charAt(0));
}

function poolIds(
  items: readonly ScheduleItem[],
  n = 0n,
  s: SchedulerSettings = settings,
): string[] {
  return firstDigits(buildDay(s, items, n, noKeeps()));
}

describe("EpochPool", () => {
  it("theCutoffIsEpochStartMinusGrace", () => {
    expect(epochStart(settings, 0n)).toBe(39_600_000n);
    expect(epochStart(settings, 0n) - graceMs(settings)).toBe(cutoffMs);
  });

  it("createdJustBeforeTheCutoffIsInAndAtOrAfterItIsOut", () => {
    const ids = poolIds([
      testItem(idOf("1"), { createdAtMs: cutoffMs - 1n }),
      testItem(idOf("2"), { createdAtMs: cutoffMs }),
      testItem(idOf("3"), { createdAtMs: cutoffMs + 1n }),
    ]);
    expect(ids).toEqual(["1"]);
  });

  it("anItemCreatedBeforeThe1970EpochIsIn", () => {
    expect(
      poolIds([testItem(idOf("1"), { createdAtMs: -9_000_000_000n })]),
    ).toEqual(["1"]);
  });

  it("notDeletedIsIn", () => {
    expect(poolIds([testItem(idOf("1"), { deletedAtMs: null })])).toEqual([
      "1",
    ]);
  });

  it("deletedBeforeTheCutoffIsOutAndAtOrAfterItIsIn", () => {
    const ids = poolIds([
      testItem(idOf("1"), { deletedAtMs: cutoffMs - 1n }),
      testItem(idOf("2"), { deletedAtMs: cutoffMs }),
      testItem(idOf("3"), { deletedAtMs: cutoffMs + 1n }),
      testItem(idOf("4"), { deletedAtMs: LONG_MAX }),
    ]);
    expect(ids).toEqual(["2", "3", "4"]);
  });

  it("anItemExactlyAtTheCutoffIsInIfDeletedThereAndOutIfCreatedThere", () => {
    const created = testItem(idOf("1"), { createdAtMs: cutoffMs });
    const deleted = testItem(idOf("2"), {
      createdAtMs: 0n,
      deletedAtMs: cutoffMs,
    });
    expect(poolIds([created, deleted])).toEqual(["2"]);
  });

  it("aRuntimeBelowTheMinimumIsOutAndTheMinimumItselfIsIn", () => {
    // The default minimum is 60 s (testSettings): 59,999 ms is out, 60,000 and 60,001 are in.
    const ids = poolIds([
      testItem(idOf("1"), { runtimeMs: 0n }),
      testItem(idOf("2"), { runtimeMs: -1n }),
      testItem(idOf("3"), { runtimeMs: 59_999n }),
      testItem(idOf("4"), { runtimeMs: 60_000n }),
      testItem(idOf("5"), { runtimeMs: 60_001n }),
      testItem(idOf("6"), { runtimeMs: LONG_MIN }),
    ]);
    expect(ids).toEqual(["4", "5"]);
  });

  it("theMinimumIsTheSettingsOwn", () => {
    const oneSecond = testSettings({ minRuntimeMs: 1_000n });
    const items = [
      testItem(idOf("1"), { runtimeMs: 999n, createdAtMs: LONG_AGO }),
      testItem(idOf("2"), { runtimeMs: 1_000n, createdAtMs: LONG_AGO }),
    ];
    expect(firstDigits(buildDay(oneSecond, items, 0n, noKeeps()))).toEqual([
      "2",
    ]);
    const oneHour = testSettings({ minRuntimeMs: 3_600_000n });
    const longer = [
      testItem(idOf("1"), { runtimeMs: 3_599_999n, createdAtMs: LONG_AGO }),
      testItem(idOf("2"), { runtimeMs: 3_600_000n, createdAtMs: LONG_AGO }),
    ];
    expect(firstDigits(buildDay(oneHour, longer, 0n, noKeeps()))).toEqual([
      "2",
    ]);
  });

  it("theRuntimeFilterLeavesOutItemsOutsideTheWindow", () => {
    const window: RuntimeFilter = {
      minMs: 30n * MS_MINUTE,
      maxMs: 60n * MS_MINUTE,
      episodeMinMs: null,
      episodeMaxMs: null,
      movieMinMs: null,
      movieMaxMs: null,
    };
    const filtered = testSettings({ runtimeFilter: window });
    const items = [
      testItem(idOf("1"), {
        runtimeMs: 30n * MS_MINUTE - 1n,
        createdAtMs: LONG_AGO,
      }),
      testItem(idOf("2"), {
        runtimeMs: 30n * MS_MINUTE,
        createdAtMs: LONG_AGO,
      }),
      testItem(idOf("3"), {
        runtimeMs: 60n * MS_MINUTE,
        createdAtMs: LONG_AGO,
      }),
      testItem(idOf("4"), {
        runtimeMs: 60n * MS_MINUTE + 1n,
        createdAtMs: LONG_AGO,
      }),
      testItem(idOf("5"), { runtimeMs: 59_999n, createdAtMs: LONG_AGO }),
    ];
    expect(firstDigits(buildDay(filtered, items, 0n, noKeeps()))).toEqual([
      "2",
      "3",
    ]);
    // A filter with only a maximum still leaves the 60 s minimum in force below it.
    const maxOnly = testSettings({
      runtimeFilter: { ...window, minMs: null, maxMs: 60n * MS_MINUTE },
    });
    expect(firstDigits(buildDay(maxOnly, items, 0n, noKeeps()))).toEqual([
      "1",
      "2",
      "3",
    ]);
  });

  it("theRuntimeFilterJudgesTheRuntimeItIsGiven", () => {
    // The filter never lets in an item the cutoff leaves out, and it judges the runtime on the item it is handed.
    const filtered = testSettings({
      utcOffsetMinutes: -300,
      startMinuteOfDay: 360,
      graceHours: 6,
      runtimeFilter: {
        minMs: 30n * MS_MINUTE,
        maxMs: null,
        episodeMinMs: null,
        episodeMaxMs: null,
        movieMinMs: null,
        movieMaxMs: null,
      },
    });
    const items = [
      testItem(idOf("1"), {
        runtimeMs: 45n * MS_MINUTE,
        createdAtMs: cutoffMs - 1n,
      }),
      testItem(idOf("2"), {
        runtimeMs: 45n * MS_MINUTE,
        createdAtMs: cutoffMs,
      }),
      testItem(idOf("3"), {
        runtimeMs: 20n * MS_MINUTE,
        createdAtMs: cutoffMs - 1n,
      }),
    ];
    expect(firstDigits(buildDay(filtered, items, 0n, noKeeps()))).toEqual([
      "1",
    ]);
  });

  it("aRuntimeEqualToTheEpochIsInAndLongerIsOut", () => {
    const length = epochMs(settings);
    const ids = poolIds([
      testItem(idOf("1"), { runtimeMs: length }),
      testItem(idOf("2"), { runtimeMs: length + 1n }),
      testItem(idOf("3"), { runtimeMs: length - 1n }),
      testItem(idOf("4"), { runtimeMs: LONG_MAX }),
    ]);
    expect(ids).toEqual(["1", "3"]);
  });

  it("theEpochLengthDecidesHowLongIsTooLong", () => {
    const sixHours = testSettings({
      utcOffsetMinutes: -300,
      startMinuteOfDay: 360,
      epochHours: 6,
      graceHours: 6,
    });
    const ids = poolIds(
      [
        testItem(idOf("1"), { runtimeMs: 6n * MS_HOUR }),
        testItem(idOf("2"), { runtimeMs: 6n * MS_HOUR + 1n }),
      ],
      0n,
      sixHours,
    );
    expect(ids).toEqual(["1"]);
  });

  it("graceIsPartOfTheCutoffAndZeroGraceMeansTheEpochStart", () => {
    const none = testSettings({
      utcOffsetMinutes: -300,
      startMinuteOfDay: 360,
      graceHours: 0,
    });
    const s = epochStart(none, 0n);
    expect(
      poolIds(
        [
          testItem(idOf("1"), { createdAtMs: s - 1n }),
          testItem(idOf("2"), { createdAtMs: s }),
        ],
        0n,
        none,
      ),
    ).toEqual(["1"]);
    const wide = testSettings({
      utcOffsetMinutes: -300,
      startMinuteOfDay: 360,
      graceHours: 48,
    });
    const wideCutoff = epochStart(wide, 0n) - 48n * MS_HOUR;
    expect(
      poolIds(
        [
          testItem(idOf("1"), { createdAtMs: wideCutoff - 1n }),
          testItem(idOf("2"), { createdAtMs: wideCutoff }),
        ],
        0n,
        wide,
      ),
    ).toEqual(["1"]);
  });

  it("theCutoffMovesWithTheEpoch", () => {
    const item = testItem(idOf("1"), { createdAtMs: cutoffMs });
    expect(poolIds([item], 0n)).toEqual([]);
    expect(poolIds([item], 1n)).toEqual(["1"]); // one day later, the cutoff is 24 h later
    expect(poolIds([item], -1n)).toEqual([]);
  });

  it("theWholeRuleCombinesAndTheResultIsInCanonicalIdOrder", () => {
    const items = [
      testItem(idOf("f")),
      testItem(idOf("a"), { runtimeMs: 0n }),
      testItem(idOf("c")),
      testItem(idOf("b"), { createdAtMs: cutoffMs }),
      testItem(idOf("9"), { deletedAtMs: cutoffMs - 1n }),
      testItem(idOf("1"), { deletedAtMs: cutoffMs }),
    ];
    const pool = buildDay(settings, items, 0n, noKeeps());
    expect(firstDigits(pool)).toEqual(["1", "c", "f"]);
    for (let index = 1; index < pool.length; index++) {
      expect(pool[index - 1].id < pool[index].id).toBe(true);
    }
  });

  it("anEmptyInputGivesAnEmptyPool", () => {
    expect(buildDay(settings, [], 0n, noKeeps())).toEqual([]);
  });

  it("duplicateIdsAreRejectedWithAClearError", () => {
    const run = () =>
      buildDay(
        settings,
        [testItem(idOf("1")), testItem(idOf("2")), testItem(idOf("1"))],
        0n,
        noKeeps(),
      );
    // The production code throws the model's own error for a rejected input (the Kotlin `require`).
    expect(run).toThrow(ModelError);
    expect(run).toThrow(idOf("1"));
    expect(run).toThrow("uplicate");
  });

  it("duplicatesAreRejectedEvenWhenTheEpochWouldLeaveThemOut", () => {
    const zero = testItem(idOf("1"), { runtimeMs: 0n });
    expect(() => buildDay(settings, [zero, zero], 0n, noKeeps())).toThrow(
      ModelError,
    );
  });

  it("anInputInCanonicalOrderKeepsItsOrderAndOneOutOfOrderIsSorted", () => {
    const ordered = [
      testItem(idOf("1")),
      testItem(idOf("2")),
      testItem(idOf("3")),
    ];
    expect(buildDay(settings, ordered, 0n, noKeeps())).toEqual(ordered);
    expect(
      buildDay(settings, [ordered[2], ordered[0], ordered[1]], 0n, noKeeps()),
    ).toEqual(ordered);
  });

  it("aCopyAfterAnAscendingRunIsStillRejected", () => {
    const items = [
      testItem(idOf("1")),
      testItem(idOf("2")),
      testItem(idOf("2")),
    ];
    expect(() => buildDay(settings, items, 0n, noKeeps())).toThrow(ModelError);
  });
});
