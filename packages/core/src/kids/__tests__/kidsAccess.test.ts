// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { channelId } from "../../model/channelId";
import { ChannelFloors } from "../../engine/lineup/channelFloors";
import {
  createLineupChannel,
  customSource,
  type LineupChannel,
} from "../../engine/lineup/lineup";
import { recipeOf, testCatalog } from "../../testing/catalogFixtures";
import { Src, rules } from "../../testing/snapshots";
import { kidsAllowsNumber } from "../kidsAccess";
import type { KidsCap, KidsLockState } from "../kidsLockState";

// #403: the tune and describe choke points ask with the channel's own floor, never NO_FLOOR. Synthetic channels only.

const catalog = testCatalog([recipeOf("family", 40)]);
const on = (cap: KidsCap, offAir?: boolean): KidsLockState => ({
  enabled: true,
  cap,
  pinSet: true,
  ...(offAir === undefined ? {} : { offAir }),
});
const custom = (name: string, number: number, ceiling: string | null) =>
  createLineupChannel({
    id: channelId(`custom:${name}`),
    defaultNumber: null,
    numberOverride: number,
    nameOverride: null,
    state: "on",
    source: customSource(rules([Src.genre("drama")], { maxRating: ceiling })),
    onSinceMs: 5n,
  });
const floorOf = (c: LineupChannel) => ChannelFloors.of(c, catalog);

describe("kidsAllowsNumber", () => {
  const adultAt40 = custom("adult", 40, null);
  const familyAt40 = custom("family", 40, "PG");

  it("an Adult channel stored at 40 under a Teen cap is denied; a Family channel at 40 is allowed", () => {
    expect(kidsAllowsNumber(on("teen"), [adultAt40], 40, floorOf)).toBe(false);
    expect(kidsAllowsNumber(on("teen"), [familyAt40], 40, floorOf)).toBe(true);
  });

  it("a number that maps to no channel is denied, lock on or off", () => {
    expect(kidsAllowsNumber(on("teen"), [familyAt40], 41, floorOf)).toBe(false);
    const off: KidsLockState = { enabled: false, cap: "kids", pinSet: true };
    expect(kidsAllowsNumber(off, [familyAt40], 41, floorOf)).toBe(false);
    expect(kidsAllowsNumber(off, [], 40, floorOf)).toBe(false);
  });

  it("with the lock off a channel that exists is allowed whatever its floor", () => {
    const off: KidsLockState = { enabled: false, cap: "kids", pinSet: true };
    expect(kidsAllowsNumber(off, [adultAt40], 40, floorOf)).toBe(true);
  });

  it("offAir gives no channel at all, even one the cap would allow, and with the lock off", () => {
    expect(kidsAllowsNumber(on("teen", true), [familyAt40], 40, floorOf)).toBe(
      false,
    );
    const offLock: KidsLockState = {
      enabled: false,
      cap: "kids",
      pinSet: true,
      offAir: true,
    };
    expect(kidsAllowsNumber(offLock, [familyAt40], 40, floorOf)).toBe(false);
  });

  it("a floor that throws (bandNeeded does for a band it does not know) refuses the number", () => {
    const throws = () => {
      throw new Error("not a band: bogus");
    };
    expect(kidsAllowsNumber(on("teen"), [familyAt40], 40, throws)).toBe(false);
  });
});
