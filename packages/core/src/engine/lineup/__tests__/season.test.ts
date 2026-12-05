// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { dayStartOf, epochDay } from "../../../testing/plannerFixtures";
import { recipeOf } from "../../../testing/catalogFixtures";
import { LineupDefaults } from "../lineupDefaults";
import { StarterCatalog } from "../starterCatalog";
import {
  SEASONS,
  createSeasonWindow,
  monthAndDayOf,
  seasonContains,
  seasonWindowOf,
  type Season,
} from "../season";

// Ported from SeasonTest.kt (catalog 12, the seasonal band, #592).

function on(
  season: Season,
  year: number,
  month: number,
  day: number,
  offset = 0,
): boolean {
  return seasonContains(season, dayStartOf(year, month, day, offset), offset);
}

describe("Season", () => {
  it("theCivilDateIsRightAcrossLeapYearsAndTheEpoch", () => {
    expect(monthAndDayOf(0n)).toEqual([1, 1]);
    expect(monthAndDayOf(epochDay(2028, 2, 29))).toEqual([2, 29]);
    expect(monthAndDayOf(epochDay(2028, 2, 29) + 1n)).toEqual([3, 1]);
    expect(monthAndDayOf(epochDay(2027, 2, 28) + 1n)).toEqual([3, 1]);
    expect(monthAndDayOf(epochDay(1999, 12, 31))).toEqual([12, 31]);
    expect(monthAndDayOf(epochDay(2000, 12, 31) + 1n)).toEqual([1, 1]);
    expect(monthAndDayOf(epochDay(2000, 2, 29))).toEqual([2, 29]);
    expect(monthAndDayOf(epochDay(1969, 1, 5))).toEqual([1, 5]);
  });

  it("christmasRunsFromNovember22ThroughDecember31", () => {
    expect(on("christmas", 2026, 11, 21)).toBe(false);
    expect(on("christmas", 2026, 11, 22)).toBe(true);
    expect(on("christmas", 2026, 12, 25)).toBe(true);
    expect(on("christmas", 2026, 12, 31)).toBe(true);
    // The year roll: January 1 is out, and so is the rest of the year.
    expect(on("christmas", 2027, 1, 1)).toBe(false);
    expect(on("christmas", 2027, 7, 15)).toBe(false);
    expect(on("christmas", 2027, 11, 22)).toBe(true);
  });

  it("halloweenRunsFromSeptember24ThroughOctober31", () => {
    expect(on("halloween", 2026, 9, 23)).toBe(false);
    expect(on("halloween", 2026, 9, 24)).toBe(true);
    expect(on("halloween", 2026, 10, 31)).toBe(true);
    expect(on("halloween", 2026, 11, 1)).toBe(false);
    expect(on("halloween", 2026, 12, 25)).toBe(false);
  });

  it("aLeapDayIsNotSpecialAndTheYearsAgree", () => {
    for (const season of SEASONS) {
      expect(on(season, 2028, 2, 29)).toBe(false);
      expect(on(season, 2027, 2, 28)).toBe(false);
      // a leap year and a common year agree at the year end
      expect(on(season, 2028, 12, 31)).toBe(on(season, 2027, 12, 31));
      expect(on(season, 2028, 10, 31)).toBe(on(season, 2027, 10, 31));
    }
  });

  it("theViewersCalendarDecidesNotUtc", () => {
    // Day starts are 06:00 local, so at a -10 h standard offset the instant is 16:00 UTC of the same date; at +13 h it is
    // 17:00 UTC of the day before. The date is the viewer's either way.
    for (const offset of [-600, -300, 0, 330, 780]) {
      expect(on("christmas", 2026, 11, 21, offset)).toBe(false);
      expect(on("christmas", 2026, 11, 22, offset)).toBe(true);
      expect(on("christmas", 2026, 12, 31, offset)).toBe(true);
      expect(on("christmas", 2027, 1, 1, offset)).toBe(false);
    }
  });

  it("aWindowCannotWrapTheYearEnd", () => {
    const w = (sm: number, sd: number, em: number, ed: number) => () =>
      createSeasonWindow({
        startMonth: sm,
        startDay: sd,
        endMonth: em,
        endDay: ed,
      });
    expect(w(12, 20, 1, 5)).toThrow(RangeError);
    expect(w(13, 1, 13, 2)).toThrow(RangeError);
    expect(w(1, 0, 1, 2)).toThrow(RangeError);
    expect(w(2, 30, 3, 2)).toThrow(RangeError);
    expect(w(4, 1, 4, 31)).toThrow(RangeError);
    expect(w(2, 29, 3, 1)).not.toThrow();
  });

  it("theShippedWindowsAreValidAndEverySeasonHasItsOwn", () => {
    // Both shipped windows pass the same checks any window does (a bad day or a year wrap would throw here).
    for (const window of [
      LineupDefaults.CHRISTMAS_SEASON,
      LineupDefaults.HALLOWEEN_SEASON,
    ]) {
      expect(createSeasonWindow(window)).toEqual(window);
    }
    expect(seasonWindowOf("christmas")).toEqual(
      LineupDefaults.CHRISTMAS_SEASON,
    );
    expect(seasonWindowOf("halloween")).toEqual(
      LineupDefaults.HALLOWEEN_SEASON,
    );
    for (const season of SEASONS) {
      expect(seasonWindowOf(season)).toBeDefined();
    }
  });

  it("theFiveSeasonalRecipesCarryTheirWindows", () => {
    const season = (key: string) => StarterCatalog.recipe(key)?.season;
    expect(season("snowglobe")).toBe("christmas");
    expect(season("fireside")).toBe("christmas"); // catalog 31 (#1186)
    expect(season("always-december")).toBe("christmas");
    expect(season("spooky-sleepover")).toBe("halloween");
    expect(season("jack-o-lantern-lounge")).toBe("halloween");
    expect(
      new Set(
        StarterCatalog.recipes
          .filter((r) => r.band === "seasonal")
          .map((r) => r.number),
      ),
    ).toEqual(new Set([900, 910]));
    expect(StarterCatalog.recipe("prestige")?.season).toBeNull();
    // Snowglobe and Spooky Sleepover stay where they were; Snowglobe's label is the Tots cap (catalog 31, #1186).
    const snowglobe = StarterCatalog.recipe("snowglobe");
    const spooky = StarterCatalog.recipe("spooky-sleepover");
    expect([snowglobe?.number, snowglobe?.maxRating]).toEqual([20, "TV-Y7"]);
    expect([spooky?.number, spooky?.maxRating]).toEqual([45, "PG"]);
  });

  it("aSeasonalBandRecipeNeedsASeason", () => {
    expect(() => recipeOf("loose", 905)).toThrow(RangeError);
    expect(() => recipeOf("tied", 905, { season: "halloween" })).not.toThrow();
  });
});
