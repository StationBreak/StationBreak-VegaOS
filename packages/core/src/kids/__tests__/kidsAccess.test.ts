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
import { kidsAllowsChannel, kidsLockActive } from "../kidsAccess";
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

describe("kidsAllowsChannel", () => {
  const adultAt40 = custom("adult", 40, null);
  const familyAt40 = custom("family", 40, "PG");
  const teenAt50 = custom("teen", 50, "PG-13");
  const teenAt70 = custom("teen70", 70, "PG-13");

  it("an Adult channel stored at 40 under a Teen cap is denied; a Family channel at 40 is allowed", () => {
    expect(kidsAllowsChannel(on("teen"), adultAt40, floorOf)).toBe(false);
    expect(kidsAllowsChannel(on("teen"), familyAt40, floorOf)).toBe(true);
  });

  it("a Teen channel stored at 50, inside the cap but under its own floor of 67, is denied; at 70 it is allowed", () => {
    expect(kidsAllowsChannel(on("teen"), teenAt50, floorOf)).toBe(false);
    expect(kidsAllowsChannel(on("teen"), teenAt70, floorOf)).toBe(true);
  });

  it("a channel that is not there is denied, lock on or off", () => {
    expect(kidsAllowsChannel(on("teen"), undefined, floorOf)).toBe(false);
    const off: KidsLockState = { enabled: false, cap: "kids", pinSet: true };
    expect(kidsAllowsChannel(off, undefined, floorOf)).toBe(false);
  });

  it("with the lock off a channel that exists is allowed whatever its floor", () => {
    const off: KidsLockState = { enabled: false, cap: "kids", pinSet: true };
    expect(kidsAllowsChannel(off, adultAt40, floorOf)).toBe(true);
  });

  it("offAir gives no channel at all, even one the cap would allow, and with the lock off", () => {
    expect(kidsAllowsChannel(on("teen", true), familyAt40, floorOf)).toBe(
      false,
    );
    const offLock: KidsLockState = {
      enabled: false,
      cap: "kids",
      pinSet: true,
      offAir: true,
    };
    expect(kidsAllowsChannel(offLock, familyAt40, floorOf)).toBe(false);
  });

  it("a floor that throws (bandNeeded does for a band it does not know) refuses the channel", () => {
    const throws = () => {
      throw new Error("not a band: bogus");
    };
    expect(kidsAllowsChannel(on("teen"), familyAt40, throws)).toBe(false);
  });

  it("the floor reads the ceiling the channel is really scheduled under, when given one (an old lineup's custom channel held to PG)", () => {
    // Stored with no ceiling it would be Adult (floor 100); held to PG it is a Family channel (floor 34).
    const held = (c: LineupChannel) => ChannelFloors.of(c, catalog, () => "PG");
    expect(kidsAllowsChannel(on("teen"), adultAt40, floorOf)).toBe(false);
    expect(kidsAllowsChannel(on("teen"), adultAt40, held)).toBe(true);
  });
});

describe("kidsLockActive", () => {
  it("is false only for no lock, or a lock that is off and on the air", () => {
    expect(kidsLockActive(null)).toBe(false);
    expect(kidsLockActive({ enabled: false, cap: "kids", pinSet: true })).toBe(
      false,
    );
    expect(
      kidsLockActive({
        enabled: false,
        cap: "kids",
        pinSet: true,
        offAir: false,
      }),
    ).toBe(false);
  });

  it("is true while it is on, while off the air, and for a damaged state", () => {
    expect(kidsLockActive(on("kids"))).toBe(true);
    expect(
      kidsLockActive({
        enabled: false,
        cap: "kids",
        pinSet: true,
        offAir: true,
      }),
    ).toBe(true);
    expect(kidsLockActive(undefined as unknown as null)).toBe(true);
    expect(kidsLockActive({} as unknown as KidsLockState)).toBe(true);
    expect(kidsLockActive({ enabled: 0 } as unknown as KidsLockState)).toBe(
      true,
    );
  });

  it("is true for every odd input: a string, a number, an array, offAir null or a word, enabled true with no cap", () => {
    const odd = (v: unknown) => kidsLockActive(v as KidsLockState);
    expect(odd("off")).toBe(true);
    expect(odd(0)).toBe(true);
    expect(odd(1)).toBe(true);
    expect(odd([])).toBe(true);
    expect(odd({ enabled: false, offAir: null })).toBe(true);
    expect(odd({ enabled: false, offAir: "yes" })).toBe(true);
    expect(odd({ enabled: true })).toBe(true);
    expect(odd({ enabled: "false" })).toBe(true);
  });
});
