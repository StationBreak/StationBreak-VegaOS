// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  DEFAULT_KIDS_CAP,
  KIDS_CAPS,
  kidsCapUpTo,
  kidsLockAllows,
  readKidsCap,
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

  // Fail closed on a damaged or deserialised state: only a real boolean `false` opens everything.
  it("anEnabledThatIsNotARealBooleanFalseReadsAsOn", () => {
    for (const enabled of [0, "", null, undefined, "false", Number.NaN, "0"]) {
      const damaged = {
        enabled,
        cap: "kids",
        pinSet: true,
      } as unknown as KidsLockState;
      expect({ enabled, seventy: kidsLockAllows(damaged, 70) }).toEqual({
        enabled,
        seventy: false,
      });
      expect({ enabled, twenty: kidsLockAllows(damaged, 20) }).toEqual({
        enabled,
        twenty: true,
      });
    }
    // A state with no `enabled` at all (a missing field) is on too.
    const missing = { cap: "kids", pinSet: true } as unknown as KidsLockState;
    expect(kidsLockAllows(missing, 70)).toBe(false);
    expect(kidsLockAllows(missing, 20)).toBe(true);
  });

  // One reader of a cap: anything that is not exactly one of the three is the narrowest, never an inherited property.
  it("aCapThatIsNotExactlyOneOfTheThreeReadsAsKids", () => {
    for (const cap of [
      "__proto__",
      "constructor",
      "toString",
      "hasOwnProperty",
      "Kids",
      "TEEN",
      "",
      undefined,
      null,
      0,
      {},
      ["teen"],
    ]) {
      expect(readKidsCap(cap)).toBe("kids");
      const state = {
        enabled: true,
        cap,
        pinSet: true,
      } as unknown as KidsLockState;
      expect({ cap, ok: kidsLockAllows(state, 33) }).toEqual({
        cap,
        ok: true,
      });
      expect({ cap, hidden: kidsLockAllows(state, 34) }).toEqual({
        cap,
        hidden: false,
      });
    }
    for (const cap of KIDS_CAPS) expect(readKidsCap(cap)).toBe(cap);
  });

  it("kidsCapUpToIsAlwaysOneOfTheThreeNumbers", () => {
    for (const cap of [
      "__proto__",
      "constructor",
      "toString",
      "x",
      undefined,
    ]) {
      expect(kidsCapUpTo(cap as unknown as KidsCap)).toBe(33);
    }
    expect(KIDS_CAPS.map(kidsCapUpTo)).toEqual([33, 66, 99]);
  });

  it("theCapListAndTableCannotBeChanged", () => {
    expect(Object.isFrozen(KIDS_CAPS)).toBe(true);
    expect(() => (KIDS_CAPS as unknown as string[]).push("adult")).toThrow(
      TypeError,
    );
    expect(KIDS_CAPS).toHaveLength(3);
  });

  it("aNumberThatIsMinusZeroABigintOrATextIsHiddenWhileOn", () => {
    for (const number of [-0, 5n, "5", true, {}, []]) {
      expect(
        kidsLockAllows(on("teen"), number as unknown as number | null),
      ).toBe(false);
    }
  });
});
