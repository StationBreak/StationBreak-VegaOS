// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Fire's `GapFillTest`.
import type { ScheduleItem } from "../../../model/types";
import { channelId } from "../../../model/channelId";
import { idOf } from "../../../testing/snapshots";
import { gapFill } from "../gapFill";

const MINUTE = 60_000n;
const START = 1_760_000_000_000n;

const item = (n: number, minutes: number) =>
  ({
    id: idOf(n),
    runtimeMs: BigInt(minutes) * MINUTE,
  }) as ScheduleItem;

const pick = (
  pool: readonly ScheduleItem[],
  gapMinutes = 60,
  usable: (i: ScheduleItem) => boolean = () => true,
  channel = "laughs",
  at = START,
) =>
  gapFill(
    channelId(channel),
    pool,
    at,
    at + BigInt(gapMinutes) * MINUTE,
    usable,
  );

describe("gapFill", () => {
  it("takes the longest that fits, then the next longest", () => {
    const pieces = pick([item(1, 50), item(2, 45), item(3, 30), item(4, 10)]);
    expect(pieces.map((p) => p.item.id)).toEqual([idOf(1), idOf(4)]);
    expect(pieces.map((p) => [p.startMs, p.endMs])).toEqual([
      [START, START + 50n * MINUTE],
      [START + 50n * MINUTE, START + 60n * MINUTE],
    ]);
  });

  it("is empty when nothing fits", () => {
    expect(pick([item(1, 22), item(2, 45)], 20)).toEqual([]);
  });

  it("picks no item twice, and none that is not usable", () => {
    const pool = [1, 2, 3, 4].map((n) => item(n, 10));
    const pieces = pick(pool, 120, (i) => i.id !== idOf(2) && i.id !== idOf(3));
    expect(pieces.map((p) => p.item.id).sort()).toEqual([idOf(1), idOf(4)]);
  });

  it("is the same whatever the pool's order, in Fire's pinned order", () => {
    const pool = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => item(n, 30));
    const ids = (p: readonly ScheduleItem[]) =>
      pick(p, 90, () => true, "pinned-channel").map((x) => x.item.id);
    expect(ids(pool)).toEqual([idOf(4), idOf(7), idOf(1)]);
    expect(ids([...pool].reverse())).toEqual(ids(pool));
  });
});
