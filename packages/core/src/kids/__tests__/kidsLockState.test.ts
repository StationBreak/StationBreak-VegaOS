// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  DEFAULT_KIDS_CAP,
  KIDS_CAPS,
  kidsCapUpTo,
  kidsLockAllows,
  NO_FLOOR,
  readKidsCap,
  type KidsCap,
  type KidsLockState,
} from "../kidsLockState";
import { BAND_NUMBERS } from "../../engine/lineup/recipe";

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
      expect({
        number,
        allowed: kidsLockAllows(off, number, NO_FLOOR),
      }).toEqual({
        number,
        allowed: true,
      });
    }
  });

  it("withTheFamilyCapFortyIsAllowedAndSeventyIsNot", () => {
    const family = on("family");
    expect(kidsLockAllows(family, 40, NO_FLOOR)).toBe(true);
    expect(kidsLockAllows(family, 66, NO_FLOOR)).toBe(true);
    expect(kidsLockAllows(family, 67, NO_FLOOR)).toBe(false);
    expect(kidsLockAllows(family, 70, NO_FLOOR)).toBe(false);
  });

  it("eachCapStopsAtItsOwnNumber", () => {
    expect(kidsLockAllows(on("kids"), 33, NO_FLOOR)).toBe(true);
    expect(kidsLockAllows(on("kids"), 34, NO_FLOOR)).toBe(false);
    expect(kidsLockAllows(on("teen"), 99, NO_FLOOR)).toBe(true);
    expect(kidsLockAllows(on("teen"), 100, NO_FLOOR)).toBe(false);
  });

  it("aNumberOutsideOneToTheCapIsHiddenWhileOn", () => {
    expect(kidsLockAllows(on("teen"), 0, NO_FLOOR)).toBe(false);
    expect(kidsLockAllows(on("teen"), -1, NO_FLOOR)).toBe(false);
    expect(kidsLockAllows(on("teen"), null, NO_FLOOR)).toBe(false);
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
      expect({
        number,
        allowed: kidsLockAllows(on("teen"), number, NO_FLOOR),
      }).toEqual({
        number,
        allowed: false,
      });
    }
  });

  // A damaged state (a cap that is not one of the three) reads as the narrowest: it never opens more than Kids.
  it("aCapThatIsNotOneOfTheThreeFailsClosedToTheNarrowest", () => {
    const damaged = on("bogus" as KidsCap);
    expect(kidsLockAllows(damaged, 33, NO_FLOOR)).toBe(true);
    expect(kidsLockAllows(damaged, 34, NO_FLOOR)).toBe(false);
    expect(kidsLockAllows(damaged, 99, NO_FLOOR)).toBe(false);
    expect(kidsLockAllows(damaged, null, NO_FLOOR)).toBe(false);
  });

  // Fail closed on a damaged or deserialised state: only a real boolean `false` opens everything.
  it("anEnabledThatIsNotARealBooleanFalseReadsAsOn", () => {
    for (const enabled of [0, "", null, undefined, "false", Number.NaN, "0"]) {
      const damaged = {
        enabled,
        cap: "kids",
        pinSet: true,
      } as unknown as KidsLockState;
      expect({
        enabled,
        seventy: kidsLockAllows(damaged, 70, NO_FLOOR),
      }).toEqual({
        enabled,
        seventy: false,
      });
      expect({
        enabled,
        twenty: kidsLockAllows(damaged, 20, NO_FLOOR),
      }).toEqual({
        enabled,
        twenty: true,
      });
    }
    // A state with no `enabled` at all (a missing field) is on too.
    const missing = { cap: "kids", pinSet: true } as unknown as KidsLockState;
    expect(kidsLockAllows(missing, 70, NO_FLOOR)).toBe(false);
    expect(kidsLockAllows(missing, 20, NO_FLOOR)).toBe(true);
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
      expect({ cap, ok: kidsLockAllows(state, 33, NO_FLOOR) }).toEqual({
        cap,
        ok: true,
      });
      expect({ cap, hidden: kidsLockAllows(state, 34, NO_FLOOR) }).toEqual({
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
        kidsLockAllows(
          on("teen"),
          number as unknown as number | null,
          NO_FLOOR,
        ),
      ).toBe(false);
    }
  });
});

// Ported from KidsLockStateTest.kt as of reference #1097/#1108 (the floor) and #789 (offAir): the lowest number a channel may
// have hides a channel numbered below it, and the hours of operation can put the TV off the air.
describe("the lock's floor and off-air rules", () => {
  // The reference's whole `NO_FLOOR`: a bare number with no channel to ask decides by the number alone.
  it("noFloorIsOne", () => {
    expect(NO_FLOOR).toBe(1);
  });

  // A stored lineup not yet moved up (an Adult channel at 40) never shows in a young band.
  it("aChannelBelowItsFloorIsHiddenWhileOn", () => {
    const teen = on("teen");
    expect(kidsLockAllows(teen, 40, 100)).toBe(false);
    expect(kidsLockAllows(teen, 99, 100)).toBe(false);
    expect(kidsLockAllows(teen, 40, 34)).toBe(true);
    expect(kidsLockAllows(teen, 33, 34)).toBe(false);
    expect(kidsLockAllows(teen, 34, 34)).toBe(true);
  });

  it("aFloorAboveTheCapHidesTheChannelWhateverItsNumber", () => {
    expect(kidsLockAllows(on("kids"), 33, 34)).toBe(false);
    expect(kidsLockAllows(on("family"), 66, 67)).toBe(false);
  });

  it("theFloorDoesNothingWithTheLockOff", () => {
    const off: KidsLockState = { enabled: false, cap: "kids", pinSet: true };
    expect(kidsLockAllows(off, 40, 100)).toBe(true);
    expect(kidsLockAllows(off, null, 100)).toBe(true);
  });

  // Not in the reference's test: a floor that is not a number reads as no channel is allowed, never as no floor.
  it("aFloorThatIsNotANumberHidesTheChannel", () => {
    for (const floor of [Number.NaN, undefined, null, "34"]) {
      expect({
        floor,
        allowed: kidsLockAllows(on("teen"), 40, floor as unknown as number),
      }).toEqual({ floor, allowed: false });
    }
  });

  it("offAirAllowsNoChannelWhateverTheNumberOrTheFloor", () => {
    const off: KidsLockState = {
      enabled: true,
      cap: "teen",
      pinSet: false,
      offAir: true,
    };
    for (const number of [1, 40, 99, 150]) {
      expect({
        number,
        allowed: kidsLockAllows(off, number, NO_FLOOR),
      }).toEqual({ number, allowed: false });
    }
    expect(kidsLockAllows(off, null, NO_FLOOR)).toBe(false);
    // Off the air beats a lock that is off: nothing airs.
    expect(kidsLockAllows({ ...off, enabled: false }, 5, NO_FLOOR)).toBe(false);
  });

  it("aStateWithNoOffAirIsOnTheAir", () => {
    expect(kidsLockAllows(on("teen"), 40, NO_FLOOR)).toBe(true);
    expect(kidsLockAllows({ ...on("teen"), offAir: false }, 40, NO_FLOOR)).toBe(
      true,
    );
  });

  // Not in the reference (its offAir is a Boolean): a damaged or deserialised value is off the air, never on it. Only a missing
  // field or a real `false` is on the air.
  it("anOffAirThatIsNotAMissingFieldOrRealFalseReadsAsOffTheAir", () => {
    for (const offAir of [0, "", null, "false", Number.NaN, "0", {}]) {
      const damaged = { ...on("teen"), offAir } as unknown as KidsLockState;
      expect({
        offAir,
        allowed: kidsLockAllows(damaged, 40, NO_FLOOR),
      }).toEqual({
        offAir,
        allowed: false,
      });
      const open = {
        enabled: false,
        cap: "teen",
        pinSet: true,
        offAir,
      } as unknown as KidsLockState;
      expect({ offAir, open: kidsLockAllows(open, 40, NO_FLOOR) }).toEqual({
        offAir,
        open: false,
      });
    }
  });

  // The number rule holds whatever floor a caller passes: a floor of 0 or less never lets number 0 or a negative one through.
  it("aLowOrNegativeFloorNeverOpensANumberBelowOne", () => {
    for (const floor of [0, -5, Number.NEGATIVE_INFINITY]) {
      expect(kidsLockAllows(on("teen"), 0, floor)).toBe(false);
      expect(kidsLockAllows(on("teen"), -1, floor)).toBe(false);
      expect(kidsLockAllows(on("teen"), 1, floor)).toBe(true);
    }
  });

  // A null or non-object state is a damaged or deserialised one: nothing is allowed, with a floor or without.
  it("aNullOrNonObjectStateAllowsNothing", () => {
    for (const state of [null, undefined, 0, "", "on", true, 5n]) {
      expect({
        state,
        allowed: kidsLockAllows(
          state as unknown as KidsLockState,
          40,
          NO_FLOOR,
        ),
      }).toEqual({ state, allowed: false });
    }
  });

  it("aFloorOfPlusInfinityHidesEveryChannel", () => {
    expect(kidsLockAllows(on("teen"), 99, Number.POSITIVE_INFINITY)).toBe(
      false,
    );
  });

  // The reference's Int floor is whole; a fraction compares as a number does, so 33 is below 33.5 and 34 is not.
  it("aFloorThatIsNotWholeComparesAsANumber", () => {
    expect(kidsLockAllows(on("teen"), 33, 33.5)).toBe(false);
    expect(kidsLockAllows(on("teen"), 34, 33.5)).toBe(true);
  });

  it("anOffAirOfOneOrTheTextTrueReadsAsOffTheAir", () => {
    for (const offAir of [1, "true"]) {
      const state = { ...on("teen"), offAir } as unknown as KidsLockState;
      expect({ offAir, allowed: kidsLockAllows(state, 40, NO_FLOOR) }).toEqual({
        offAir,
        allowed: false,
      });
    }
  });

  // The caps are the young bands' last numbers: one source of truth, so a band that moves moves the cap with it.
  it("theCapsAreTheYoungBandsLastNumbers", () => {
    expect(kidsCapUpTo("kids")).toBe(BAND_NUMBERS.kids.last);
    expect(kidsCapUpTo("family")).toBe(BAND_NUMBERS.family.last);
    expect(kidsCapUpTo("teen")).toBe(BAND_NUMBERS.teen.last);
  });
});
