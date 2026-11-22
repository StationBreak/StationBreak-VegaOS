// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { recipeOf, testCatalog } from "../../../testing/catalogFixtures";
import {
  DAY_MS,
  QUALIFYING_ITEMS,
  channelOf,
  copyChannel,
  dayStartOf,
  libraryOf,
  planOf,
  starterOf,
  withChannel,
} from "../../../testing/plannerFixtures";
import { LineupIds, starterSource, type Lineup } from "../lineup";
import { LineupEdits, setNumberEdit, switchOnEdit } from "../lineupEdits";
import { rolled } from "../lineupRoll";

// Ported from LineupPlannerSeasonTest.kt. Catalog 12's date gating (#592): a seasonal channel is a candidate only on the
// days of its season, as any channel is only one with something that fits. It goes to the shelf out of season (reason
// empty), comes back by itself, and a viewer's number survives the months it is off.

const fillers = [
  ["alpha", 110],
  ["bravo", 120],
  ["charlie", 210],
  ["delta", 310],
  ["echo", 410],
] as const;
const holiday = recipeOf("tinsel", 900, { season: "christmas" });
const spooky = recipeOf("cobweb", 910, { season: "halloween" });
const catalog = testCatalog([
  ...fillers.map(([k, n]) => recipeOf(k, n)),
  holiday,
  spooky,
]);

// Everything fills, in or out of season: only the date decides the seasonal two.
const library = libraryOf(
  new Map(catalog.recipes.map((r) => [r.key, QUALIFYING_ITEMS] as const)),
);

function plan(
  current: Lineup | null,
  year: number,
  month: number,
  day: number,
  offset = 0,
): Lineup {
  const boundary = dayStartOf(year, month, day, offset);
  return planOf(current, library, catalog, {
    nowMs: boundary - DAY_MS / 2n,
    offset,
    boundaryMs: boundary,
  });
}

const isOn = (lineup: Lineup, key: string) =>
  channelOf(lineup, key).state === "on";

describe("LineupPlanner seasons", () => {
  it("outOfSeasonTheSeasonalChannelsAreOnTheShelfEmptyAndInSeasonTheyAreOn", () => {
    const july = plan(null, 2027, 7, 15);
    expect(july.finalised).toBe(true);
    for (const key of ["tinsel", "cobweb"]) {
      expect({ key, state: channelOf(july, key).state }).toEqual({
        key,
        state: "shelf",
      });
      expect(channelOf(july, key).shelfReason).toBe("empty");
    }
    expect(fillers.every(([k]) => isOn(july, k))).toBe(true);

    // The first choice in December has Christmas but not Halloween.
    const december = plan(null, 2027, 12, 10);
    expect(isOn(december, "tinsel")).toBe(true);
    expect(channelOf(december, "cobweb").shelfReason).toBe("empty");
    expect(isOn(plan(null, 2027, 10, 10), "cobweb")).toBe(true);
  });

  it("aChannelComesInAtItsFirstDayAndLeavesAfterItsLast", () => {
    let lineup = plan(null, 2027, 11, 20);
    expect(isOn(lineup, "tinsel")).toBe(false);
    // The plan for the day before the window opens: still off.
    lineup = plan(lineup, 2027, 11, 21);
    expect(isOn(lineup, "tinsel")).toBe(false);
    // The plan whose day is November 22: on from that day's start, not before.
    const boundary = dayStartOf(2027, 11, 22);
    lineup = plan(lineup, 2027, 11, 22);
    const tinsel = channelOf(lineup, "tinsel");
    expect(tinsel.state).toBe("on");
    expect(tinsel.onSinceMs).toBe(boundary);
    // December 31 is the last day: the plan for it keeps it; the plan for January 1 sends it off at that day's start.
    lineup = plan(lineup, 2027, 12, 31);
    expect(isOn(lineup, "tinsel")).toBe(true);
    expect(channelOf(lineup, "tinsel").leavesAtMs).toBeNull();
    const january = dayStartOf(2028, 1, 1);
    lineup = plan(lineup, 2028, 1, 1);
    expect(channelOf(lineup, "tinsel").leavesAtMs).toBe(january);
    expect(channelOf(lineup, "tinsel").shelfReason).toBe("empty");
    // The roll takes it to the shelf at that day's start.
    expect(channelOf(rolled(lineup, january), "tinsel").state).toBe("shelf");
  });

  it("theSameDayGivesTheSameLineupOnEveryTv", () => {
    const a = plan(null, 2027, 12, 10);
    const b = plan(null, 2027, 12, 10);
    expect(a).toEqual(b);
    // A leap year's February is out for both, and the year roll behaves the same in a leap year.
    expect(
      isOn(rolled(plan(a, 2028, 2, 29), dayStartOf(2028, 2, 29)), "tinsel"),
    ).toBe(false);
    expect(
      isOn(
        rolled(
          plan(plan(null, 2028, 12, 31), 2029, 1, 1),
          dayStartOf(2029, 1, 1),
        ),
        "tinsel",
      ),
    ).toBe(false);
  });

  it("aViewersNumberOnASeasonalChannelSurvivesTheOffMonths", () => {
    let lineup = plan(null, 2027, 12, 10);
    lineup = withChannel(lineup, "tinsel", (c) =>
      copyChannel(c, { numberOverride: 640 }),
    );
    lineup = rolled(plan(lineup, 2028, 1, 5), dayStartOf(2028, 1, 5));
    expect(channelOf(lineup, "tinsel").state).toBe("shelf");
    expect(channelOf(lineup, "tinsel").numberOverride).toBe(640);
    lineup = plan(lineup, 2028, 7, 4);
    expect(channelOf(lineup, "tinsel").numberOverride).toBe(640);
    lineup = plan(lineup, 2028, 12, 2);
    expect(channelOf(lineup, "tinsel").state).toBe("on");
    expect(channelOf(lineup, "tinsel").numberOverride).toBe(640);
  });

  it("theLeftoversAreUntouchedBySeasonsAndNoOtherChannelIsGated", () => {
    const july = plan(null, 2027, 7, 15);
    const december = plan(null, 2027, 12, 10);
    for (const key of [...fillers.map(([k]) => k), "kids-odds", "odds"]) {
      expect({ key, on: isOn(july, key) }).toEqual({
        key,
        on: isOn(december, key),
      });
    }
  });

  it("theViewersCalendarDecidesTheDayAtTheLineupsOffset", () => {
    // At -300 the boundary of November 22 is 11:00 UTC: November 22 locally, so the channel is in.
    const inSeason = plan(null, 2027, 11, 22, -300);
    expect(isOn(inSeason, "tinsel")).toBe(true);
    expect(isOn(plan(null, 2027, 11, 21, -300), "tinsel")).toBe(false);
    expect(inSeason.utcOffsetMinutes).toBe(-300);
  });

  // A viewer's explicit switch-on ("added") and an edited starter are not under the gate (ADR-0031).
  it("aSeasonalChannelTheViewerSwitchedOnOutOfSeasonStaysOn", () => {
    let lineup = plan(null, 2027, 7, 15);
    expect(isOn(lineup, "tinsel")).toBe(false);
    const id = LineupIds.starter("tinsel");
    const noon = dayStartOf(2027, 7, 15) + 6n * 3_600_000n;
    const edited = LineupEdits.apply(
      lineup,
      switchOnEdit(id),
      noon,
      dayStartOf(2027, 7, 16),
      catalog,
    );
    if (edited.kind !== "applied") throw new Error("refused");
    lineup = edited.lineup;
    expect(channelOf(lineup, "tinsel").viewerChoice).toBe("added");
    lineup = plan(lineup, 2027, 8, 20);
    expect(isOn(lineup, "tinsel")).toBe(true);
    expect(channelOf(lineup, "tinsel").leavesAtMs).toBeNull();
  });

  it("anEditedSeasonalStarterIsNeverGated", () => {
    let lineup = plan(null, 2027, 12, 10);
    lineup = withChannel(lineup, "tinsel", (c) =>
      copyChannel(c, {
        source: starterSource({ ...starterOf(c), edited: true }),
      }),
    );
    lineup = plan(lineup, 2028, 7, 4);
    expect(isOn(lineup, "tinsel")).toBe(true);
    expect(channelOf(lineup, "tinsel").leavesAtMs).toBeNull();
  });

  it("aViewersOwnSwitchOffOfASeasonalChannelIsNotReEnabledInSeason", () => {
    // The viewer switched it off (a shelf starter they touched, with no planner reason): in season the planner does not
    // bring it back, as it does one it shelved itself.
    let lineup = plan(null, 2027, 7, 15);
    lineup = withChannel(lineup, "tinsel", (c) =>
      copyChannel(c, { viewerChoice: "touched", shelfReason: null }),
    );
    lineup = plan(lineup, 2027, 12, 2);
    expect(channelOf(lineup, "tinsel").state).toBe("shelf");
    expect(channelOf(lineup, "tinsel").leavesAtMs).toBeNull();
  });

  it("aRenumberedSeasonalChannelIsStillGatedAndComesBack", () => {
    let lineup = plan(null, 2027, 12, 10);
    const id = LineupIds.starter("tinsel");
    const noon = dayStartOf(2027, 12, 10) + 6n * 3_600_000n;
    const edited = LineupEdits.apply(
      lineup,
      setNumberEdit(id, 640),
      noon,
      dayStartOf(2027, 12, 11),
      catalog,
    );
    if (edited.kind !== "applied") throw new Error("refused");
    lineup = edited.lineup;
    expect(channelOf(lineup, "tinsel").viewerChoice).toBe("touched");
    // Out of season it is not pinned: it leaves at the boundary, goes to the shelf and keeps the viewer's number.
    lineup = plan(lineup, 2028, 7, 4);
    expect(channelOf(lineup, "tinsel").shelfReason).toBe("empty");
    lineup = rolled(lineup, dayStartOf(2028, 7, 4));
    expect(channelOf(lineup, "tinsel").state).toBe("shelf");
    expect(channelOf(lineup, "tinsel").numberOverride).toBe(640);
    // In season the planner switches it on again, at the viewer's number.
    lineup = plan(lineup, 2028, 12, 2);
    expect(channelOf(lineup, "tinsel").state).toBe("on");
    expect(channelOf(lineup, "tinsel").numberOverride).toBe(640);
  });
});
