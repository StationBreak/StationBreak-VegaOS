// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  DEFAULT_KIDS_CAP,
  KIDS_CAPS,
  kidsCapUpTo,
  kidsLockAllows,
  type KidsCap,
  type KidsLockState,
} from "../kidsLockState";

// Ported from KidsLockStateTest.kt (reference #789, #993): which channel numbers a Kids Mode lock lets through.

const on = (cap: KidsCap): KidsLockState => ({
  enabled: true,
  cap,
  pinSet: true,
});

describe("the Kids Mode lock's number rule", () => {
  it("withTheLockOffEveryNumberIsAllowed", () => {
    const off: KidsLockState = { enabled: false, cap: "kids", pinSet: true };
    for (const number of [1, 33, 34, 70, 99, 100, 500, 0, null]) {
      expect({ number, allowed: kidsLockAllows(off, number) }).toEqual({
        number,
        allowed: true,
      });
    }
  });

  it("withTheFamilyCapFortyIsAllowedAndSeventyIsNot", () => {
    const family = on("family");
    expect(kidsLockAllows(family, 40)).toBe(true);
    expect(kidsLockAllows(family, 66)).toBe(true);
    expect(kidsLockAllows(family, 67)).toBe(false);
    expect(kidsLockAllows(family, 70)).toBe(false);
  });

  it("eachCapStopsAtItsOwnNumber", () => {
    expect(kidsLockAllows(on("kids"), 33)).toBe(true);
    expect(kidsLockAllows(on("kids"), 34)).toBe(false);
    expect(kidsLockAllows(on("teen"), 99)).toBe(true);
    expect(kidsLockAllows(on("teen"), 100)).toBe(false);
  });

  it("aNumberOutsideOneToTheCapIsHiddenWhileOn", () => {
    expect(kidsLockAllows(on("teen"), 0)).toBe(false);
    expect(kidsLockAllows(on("teen"), -1)).toBe(false);
    expect(kidsLockAllows(on("teen"), null)).toBe(false);
  });

  // Not in the reference's test: the caps and the default are the values of its enum (KidsCap: Kids 33, Family 66, Teen 99;
  // the default, and what an unreadable stored cap reads as, is the narrowest). The numbers are the three young bands'.
  it("theCapsAreTheThreeYoungBandsAndTheDefaultIsTheNarrowest", () => {
    expect([...KIDS_CAPS]).toEqual(["kids", "family", "teen"]);
    expect(KIDS_CAPS.map(kidsCapUpTo)).toEqual([33, 66, 99]);
    expect(DEFAULT_KIDS_CAP).toBe("kids");
  });

  // A number that is not a whole one is no channel's: it is hidden while on (the reference's Int cannot be one).
  it("aNumberThatIsNotWholeIsHiddenWhileOn", () => {
    for (const number of [Number.NaN, 1.5, 33.5, Number.POSITIVE_INFINITY]) {
      expect({ number, allowed: kidsLockAllows(on("teen"), number) }).toEqual({
        number,
        allowed: false,
      });
    }
  });

  // A damaged state (a cap that is not one of the three) reads as the narrowest: it never opens more than Kids.
  it("aCapThatIsNotOneOfTheThreeFailsClosedToTheNarrowest", () => {
    const damaged = on("bogus" as KidsCap);
    expect(kidsLockAllows(damaged, 33)).toBe(true);
    expect(kidsLockAllows(damaged, 34)).toBe(false);
    expect(kidsLockAllows(damaged, 99)).toBe(false);
    expect(kidsLockAllows(damaged, null)).toBe(false);
  });
});
