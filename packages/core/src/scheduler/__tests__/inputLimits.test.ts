// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ScheduleItem } from "../../model/types";
import {
  MS_DAY,
  idOf,
  noFilms,
  noKeeps,
  noWeights,
  testItem,
  testSettings,
} from "../../testing/schedulerSupport";
import { buildDay } from "../day";

// Ported from InputLimitsTest.kt. The input limits of docs/rules-format.md ("Numbers and ranges"): times from -2^52 to
// 2^52 inclusive, fewer than 2^26 items, and no filtering of bad input (that is the caller's job). A bad input makes
// `buildDay` reject the whole input.

const limit = 1n << 52n;
const settings = testSettings({ epochHours: 24, startMinuteOfDay: 0 });

function build(items: readonly ScheduleItem[], n: bigint) {
  return buildDay(settings, items, n, noFilms(), noWeights(), noKeeps());
}

describe("InputLimits", () => {
  it("aCreatedAtOrDeletedAtInsideTheBoundsIsAccepted", () => {
    const items = [
      testItem(idOf("1"), { createdAtMs: -limit, deletedAtMs: limit }),
    ];
    expect(() => build(items, 0n)).not.toThrow();
  });

  it("aCreatedAtBeyondTheBoundsRejectsTheWholeInput", () => {
    expect(() =>
      build([testItem(idOf("1"), { createdAtMs: limit + 1n })], 0n),
    ).toThrow(RangeError);
    expect(() =>
      build([testItem(idOf("1"), { createdAtMs: -limit - 1n })], 0n),
    ).toThrow(RangeError);
  });

  it("aDeletedAtBeyondTheBoundsRejectsTheWholeInput", () => {
    expect(() =>
      build([testItem(idOf("1"), { deletedAtMs: limit + 1n })], 0n),
    ).toThrow(RangeError);
    expect(() =>
      build([testItem(idOf("1"), { deletedAtMs: -limit - 1n })], 0n),
    ).toThrow(RangeError);
  });

  it("aBadItemRejectsTheInputEvenWhenThePoolWouldLeaveItOut", () => {
    // Too short for the pool, and out of range: still an input error.
    expect(() =>
      build(
        [testItem(idOf("1"), { runtimeMs: 1n, createdAtMs: limit + 1n })],
        0n,
      ),
    ).toThrow(RangeError);
  });

  it("aDayWhoseStartOrEndIsOutOfRangeIsRejected", () => {
    // With start 00:00 and offset 0, epochStart(n) = n days. The last n with epochStart(n + 1) <= 2^52:
    const lastGoodN = limit / MS_DAY - 1n;
    expect(() => build([], lastGoodN)).not.toThrow();
    expect(() => build([], -(lastGoodN + 1n))).not.toThrow();
    expect(() => build([], lastGoodN + 1n)).toThrow(RangeError);
    expect(() => build([], -(lastGoodN + 2n))).toThrow(RangeError);
  });

  it("aNonPositiveRuntimeLeavesTheItemOutAndIsNotAnError", () => {
    const items = [
      testItem(idOf("1"), { runtimeMs: 0n }),
      testItem(idOf("2"), { runtimeMs: -5n }),
    ];
    const day = build(items, 0n);
    expect(day.blocks.length).toBe(1);
  });

  it("twoToTheTwentySixItemsOrMoreAreRejectedBeforeAnythingIsRead", () => {
    // An array-like of 2^26 items that throws on any read of an item: the limit is checked before any item is read.
    const tooMany = new Proxy([] as ScheduleItem[], {
      get(target, property, receiver) {
        if (property === "length") return 1 << 26;
        if (typeof property === "string" && /^\d+$/.test(property)) {
          throw new Error("the limit is checked before any item is read");
        }
        return Reflect.get(target, property, receiver) as unknown;
      },
    });
    expect(() => build(tooMany, 0n)).toThrow(RangeError);
  });

  it("aNegativeKIsAnError", () => {
    const day = build([], 0n);
    expect(() => day.whatsOn(day.startMs, -1)).toThrow(RangeError);
  });
});
