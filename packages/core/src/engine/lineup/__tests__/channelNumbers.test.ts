// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { BANDS, BAND_NUMBERS, type Band } from "../recipe";
import { LineupDefaults } from "../lineupDefaults";
import { LineupEdits } from "../lineupEdits";
import { BandNeeded, ChannelNumbers, bandNeeded } from "../channelNumbers";

// Ported from ChannelNumbersTest.kt (reference ChannelNumbers.kt, and BandNeeded in the same file): the numbers a screen
// offers, read from the engine's own bands so a screen never keeps a copy of them.

describe("ChannelNumbers", () => {
  it("theBandsAreThePlannersAndTheEditorsOwn", () => {
    expect(ChannelNumbers.all).toEqual({ first: 1, last: 999 });
    expect(ChannelNumbers.kids).toEqual({ first: 1, last: 33 });
    expect(BAND_NUMBERS.general.first).toBe(100);
  });

  // Not in the reference's test: each range is the engine's constant itself, not a second copy that could drift.
  it("eachRangeIsTheEnginesOwn", () => {
    expect(ChannelNumbers.all.first).toBe(LineupEdits.MIN_NUMBER);
    expect(ChannelNumbers.all.last).toBe(LineupEdits.MAX_NUMBER);
    expect(ChannelNumbers.kids).toBe(BAND_NUMBERS.kids);
    expect(ChannelNumbers.custom).toBe(LineupDefaults.CUSTOM_NUMBERS);
    expect(ChannelNumbers.custom).toEqual({ first: 600, last: 899 });
  });

  it("aNumberIsFirstOfferedAtTheStartOfTheRightBand", () => {
    expect(ChannelNumbers.startFor(false)).toBe(100);
    expect(ChannelNumbers.startFor(true)).toBe(1);
  });
});

describe("BandNeeded", () => {
  // The reference's enum: Family 34, Teen 67, General 100 (its `first` is the band's first number).
  it("eachNeedStartsAtItsBandsFirstNumber", () => {
    expect(BandNeeded.family).toBe(34);
    expect(BandNeeded.teen).toBe(67);
    expect(BandNeeded.general).toBe(100);
  });

  it("theBandTheEngineSaysIsTheNeedItNames", () => {
    expect(bandNeeded("family")).toBe("family");
    expect(bandNeeded("teen")).toBe("teen");
    for (const band of [
      "general",
      "drama",
      "genre",
      "world",
      "premium",
      "seasonal",
    ] as const) {
      expect({ band, need: bandNeeded(band) }).toEqual({
        band,
        need: "general",
      });
    }
  });

  // No band maps to a need that starts above or below its own numbers: a screen words "from N up" with the first number.
  it("noNeedStartsAboveTheBandItCameFrom", () => {
    for (const band of BANDS.filter((b) => b !== "kids")) {
      const need = bandNeeded(band);
      expect(BandNeeded[need]).toBeLessThanOrEqual(BAND_NUMBERS[band].first);
    }
  });

  it("aChannelNeverNeedsTheKidsBand", () => {
    expect(() => bandNeeded("kids")).toThrow(/kids band/);
  });

  it("aBandThatIsNotOneOfTheEnginesThrowsRatherThanOpeningNumbers", () => {
    expect(() => bandNeeded("bogus" as Band)).toThrow();
  });
});
