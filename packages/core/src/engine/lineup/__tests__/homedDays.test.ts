// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { CollectionNames, scheduleItemGroupId } from "../../../model/types";
import { syntheticSnapshot } from "../../../synthetic/syntheticSnapshot";
import { SERVER, USER } from "../../../testing/catalogFixtures";
import { nextDayStart } from "../../../testing/plannerFixtures";
import { channelDays } from "../channelDays";
import { LineupPlanner } from "../lineupPlanner";

// The homes a built day keeps (the reference's `ChannelDay.homed`), which its holdings read.

describe("the homes of a built day", () => {
  const snap = syntheticSnapshot(600);
  const lineup = LineupPlanner.plan(
    null,
    SERVER,
    USER,
    0,
    snap,
    new CollectionNames(new Map()),
    1n,
    nextDayStart(1n),
  );
  const days = channelDays(
    lineup,
    1_792_411_200_000n,
    (cutoffMs) => ({ ...snap, cutoffMs }),
    { extrasFromMs: null },
  );

  it("are titles the day airs, and no title has two homes", () => {
    const all = days.flatMap((d) => [...d.homed]);

    expect(all.length).toBeGreaterThan(0);
    expect(new Set(all).size).toBe(all.length);
    for (const d of days) {
      const aired = new Set(d.pool.map(scheduleItemGroupId));
      expect([...d.homed].every((title) => aired.has(title))).toBe(true);
    }
  });

  it("are none for the leftovers channels", () => {
    const leftovers = days.filter((d) => d.channel.source.kind === "leftovers");

    expect(leftovers.length).toBeGreaterThan(0);
    expect(leftovers.every((d) => d.homed.size === 0)).toBe(true);
  });
});
