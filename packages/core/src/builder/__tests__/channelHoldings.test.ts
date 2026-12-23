// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelDay } from "../../engine/lineup/channelDays";
import { titleWeightsOf } from "../../model/schedule";
import type { CanonicalId, ScheduleItem } from "../../model/types";
import { channelHoldingsOf } from "../channelHoldings";

// The cases of the reference's `ChannelHoldingsTest.kt` (Fire v1.0.0).

const HOUR = 3_600_000n;
const id = (n: number) => n.toString(16).padStart(32, "0") as CanonicalId;

function film(n: number, hours = 1, seriesId: number | null = null) {
  return {
    id: id(n),
    seriesId: seriesId === null ? null : id(seriesId),
    runtimeMs: BigInt(hours) * HOUR,
  } as unknown as ScheduleItem;
}

function day(
  pool: readonly ScheduleItem[],
  homed: readonly number[] = [],
  anchors: readonly number[] = [],
  hidden: ChannelDay["hidden"] = null,
): ChannelDay {
  return {
    pool,
    homed: new Set(homed.map(id)),
    weights: titleWeightsOf(new Map(anchors.map((n) => [id(n), 3]))),
    hidden,
    epochEndMs: 99n,
  } as unknown as ChannelDay;
}

const named = async (ids: ReadonlySet<CanonicalId>) =>
  new Map([...ids].map((i) => [i, `T${parseInt(i, 16)}`]));

describe("channel holdings", () => {
  it("holds nothing on a day that airs nothing or is hidden", async () => {
    expect(await channelHoldingsOf(day([]), named)).toBeNull();
    expect(
      await channelHoldingsOf(day([film(1)], [], [], "EmptyToday"), named),
    ).toBeNull();
  });

  it("lists homes, anchors first, then most hours, then title ID", async () => {
    const pool = [film(1, 9), film(2, 2), film(3, 2), film(4, 1), film(5, 20)];
    const held = await channelHoldingsOf(
      day(pool, [1, 2, 3, 4], [4, 3]),
      named,
    );

    expect(held!.homeTo).toBe(true);
    expect(held!.names).toEqual(["T3", "T4", "T1", "T2"]);
    expect(held!.more).toBe(0);
    // The guest counts in the totals and is never listed as a home.
    expect([held!.titleCount, held!.hours]).toEqual([5, 34]);
    expect(held!.validUntilMs).toBe(99n);
  });

  it("counts the homes beyond the six it names", async () => {
    const ns = Array.from({ length: 37 }, (_, i) => i + 1);
    const held = await channelHoldingsOf(
      day(
        ns.map((n) => film(n)),
        ns,
      ),
      named,
    );

    expect([held!.names.length, held!.more]).toEqual([6, 31]);
  });

  it("says mostly, with the biggest titles, for a channel with no homes", async () => {
    const ns = Array.from({ length: 9 }, (_, i) => i + 1);
    const held = await channelHoldingsOf(day(ns.map((n) => film(n, n))), named);

    expect(held!.homeTo).toBe(false);
    expect(held!.names).toEqual(["T9", "T8", "T7", "T6", "T5", "T4"]);
    expect(held!.more).toBe(3);
  });

  it("adds a show's episodes together", async () => {
    const held = await channelHoldingsOf(
      day([film(1, 1, 100), film(2, 1, 100), film(3, 1)]),
      named,
    );

    expect([held!.titleCount, held!.hours]).toEqual([2, 3]);
    expect(held!.names).toEqual(["T100", "T3"]);
  });

  it("shows days from two up and never rounds hours to nothing", async () => {
    const of = async (hours: number) => {
      const held = await channelHoldingsOf(day([film(1, hours)]), named);
      return [held!.hours, held!.days];
    };

    expect(await of(47)).toEqual([47, null]);
    expect(await of(48)).toEqual([48, 2]);
    expect(await of(412)).toEqual([412, 17]);
    expect(await of(0)).toEqual([1, null]);
  });

  it("passes over a title with no name, and keeps the counts when the lookup fails", async () => {
    const ns = Array.from({ length: 8 }, (_, i) => i + 1);
    const pool = ns.map((n) => film(n, n));
    const passed = await channelHoldingsOf(day(pool), async (ids) => {
      const all = await named(ids);
      all.delete(id(8));
      return all;
    });
    const failed = await channelHoldingsOf(day(pool), async () => {
      throw new Error("unreachable");
    });

    expect(passed!.names).toEqual(["T7", "T6", "T5", "T4", "T3", "T2"]);
    expect(failed!.names).toEqual([]);
    expect([failed!.titleCount, failed!.hours]).toEqual([8, 36]);
  });
});
