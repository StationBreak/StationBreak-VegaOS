// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { keptReturn, type KeptPlace } from "./keptPlace";
import { onAirAt } from "./onAir";
import { dayOf, DAY_START } from "./liveFixtures";
import { PAUSE_HOLD_MS } from "./liveTimings";

const MIN = 60_000;
const DAYS = [
  dayOf(1, [
    [0, 60, "a"],
    [60, 24 * 60, "b"],
  ]),
];
const at = DAY_START + 10 * MIN;
const air = onAirAt(DAYS, 1, at);
if (air?.kind !== "program") throw new Error("the fixture airs a programme");

const kept: KeptPlace = {
  block: {
    startMs: air.blockStartMs,
    endMs: air.blockEndMs,
    itemId: air.itemId,
    mediaStartOffsetMs: 0,
  },
  air,
  mediaMs: 10 * MIN,
  keptAtMs: at,
  watched: null,
  fill: null,
};

describe("keptReturn", () => {
  it("gives the kept place while the schedule still has its block", () => {
    const back = keptReturn(DAYS, kept, at + 5 * MIN, PAUSE_HOLD_MS);
    expect(back?.placeMs).toBe(10 * MIN);
    expect(back?.air.offsetMs).toBe(15 * MIN);
  });

  it("brings a place ahead of the clock back to live", () => {
    const ahead = { ...kept, mediaMs: 30 * MIN };
    expect(keptReturn(DAYS, ahead, at, PAUSE_HOLD_MS)?.placeMs).toBe(10 * MIN);
  });

  it.each([
    ["the hold ran out", kept, at + PAUSE_HOLD_MS + 1],
    ["the clock went back past the pause", kept, at - 1],
    [
      "the place is at its cut",
      { ...kept, mediaMs: air.blockEndMs - air.blockStartMs },
      at,
    ],
    [
      "another item is scheduled there",
      { ...kept, air: { ...air, itemId: "other" } },
      at,
    ],
    [
      "the number holds another channel",
      { ...kept, air: { ...air, channelId: "other" } },
      at,
    ],
  ])("joins live when %s", (_why, place, now) => {
    expect(keptReturn(DAYS, place, now, PAUSE_HOLD_MS)).toBeNull();
  });
});
