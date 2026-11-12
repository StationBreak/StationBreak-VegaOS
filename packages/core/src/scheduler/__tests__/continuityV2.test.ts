// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { SchedulerSettings } from "../../model/schedule";
import { offsetMs } from "../../model/schedule";
import type { ScheduleItem } from "../../model/types";
import { floorDiv } from "../../primitives/epochs";
import { noKeeps, noWeights } from "../../testing/schedulerSupport";
import { SeededGen } from "../../testing/seededGen";
import {
  v2Fixture,
  v2Settings,
  type V2Fixture,
} from "../../testing/v2Fixtures";
import { Day, buildDay } from "../day";
import { build as buildEpochPool } from "../epochPool";
import { seedN } from "../epochs";
import { groupCap, groupId, groupRulesOf } from "../groupRules";
import { inOrder } from "../orderings";
import type { Run } from "../runs";
import { cycle as timelineCycle, slotMs } from "../timeline";

// Ported from ContinuityV2Test.kt. The continuity of the version 2 orders over consecutive days, through the real
// `buildDay` with caps and the film-to-collection map (spec 22). Runs are numbered along the continuous playout as in
// `ContinuityTest`: a day that starts at cycle run `j` in lap `L` starts at absolute run `L * B + j`, and the next day
// must start at or after the first run this day did not start.

const OPENING = 5;

interface BuiltDay {
  readonly n: bigint;
  readonly day: Day;
  readonly cycle: readonly Run[];
  readonly absoluteStart: bigint;
  readonly firstUnstarted: bigint;
  /** The items of the runs the regular layout started, before the planned end. */
  readonly regularItems: ScheduleItem[];
}

function build(
  settings: SchedulerSettings,
  fixture: V2Fixture,
  n: bigint,
): BuiltDay {
  const groups = groupRulesOf(fixture.films, noWeights());
  const pool = buildEpochPool(settings, fixture.items, n);
  const theCycle = timelineCycle(
    settings,
    pool,
    seedN(settings.seed, n),
    groups,
  );
  const day = buildDay(
    settings,
    fixture.items,
    n,
    fixture.films,
    noWeights(),
    noKeeps(),
  );
  const total = theCycle.reduce((sum, it) => sum + slotMs(settings, it), 0n);
  const lap = floorDiv(day.startMs + offsetMs(settings), total);
  const absoluteStart =
    lap * BigInt(theCycle.length) + BigInt(day.startRunIndex);
  const regularItems: ScheduleItem[] = [];
  for (let it = 0; it < day.regularRunCount; it++) {
    regularItems.push(
      ...theCycle[(day.startRunIndex + it) % theCycle.length].items,
    );
  }
  return {
    n,
    day,
    cycle: theCycle,
    absoluteStart,
    firstUnstarted: absoluteStart + BigInt(day.regularRunCount),
    regularItems,
  };
}

function days(
  settings: SchedulerSettings,
  fixture: V2Fixture,
  first: bigint,
  count: number,
): BuiltDay[] {
  return Array.from({ length: count }, (_, it) =>
    build(settings, fixture, first + BigInt(it)),
  );
}

function assertNoRunReplayed(built: readonly BuiltDay[]): void {
  for (let index = 1; index < built.length; index++) {
    const today = built[index - 1];
    const tomorrow = built[index];
    const message =
      `day ${today.n}: day ${tomorrow.n} starts at run ${tomorrow.absoluteStart}, ` +
      `before the first unstarted run ${today.firstUnstarted}`;
    expect([message, tomorrow.absoluteStart >= today.firstUnstarted]).toEqual([
      message,
      true,
    ]);
  }
}

function capExceeds(
  sequence: readonly ScheduleItem[],
  fixture: V2Fixture,
  settings: SchedulerSettings,
): number {
  const rules = groupRulesOf(fixture.films, noWeights());
  const caps = settings.caps;
  if (caps === null) throw new Error("the settings have caps");
  let run = 0;
  let exceeds = 0;
  for (let index = 0; index < sequence.length; index++) {
    const same =
      index > 0 &&
      groupId(rules, sequence[index - 1]) === groupId(rules, sequence[index]);
    run = same ? run + 1 : 1;
    if (run > groupCap(rules, sequence[index], caps)) exceeds++;
  }
  return exceeds;
}

function big(seed: bigint): V2Fixture {
  return v2Fixture(new SeededGen(seed), 100, 40, 220, 30);
}

describe("ContinuityV2", () => {
  it("rotationNextDayStartsAtOrAfterTheFirstUnstartedRun", () => {
    const fixture = big(1n);
    for (const aligned of [true, false]) {
      assertNoRunReplayed(
        days(v2Settings("Rotation", 0xc0ffeen, aligned), fixture, 1000n, 60),
      );
    }
  });

  it("inOrderNextDayStartsAtOrAfterTheFirstUnstartedRun", () => {
    const fixture = big(2n);
    for (const aligned of [true, false]) {
      assertNoRunReplayed(
        days(v2Settings("InOrder", 0xc0ffeen, aligned), fixture, 1000n, 60),
      );
    }
  });

  it("noRunIsReplayedAtASeamInSmallPoolsThatWrap", () => {
    const gen = new SeededGen(77n);
    let cases = 0;
    for (let round = 0; round < 20; round++) {
      const fixture = v2Fixture(
        gen,
        2 + gen.nextInt(4),
        3 + gen.nextInt(8),
        3 + gen.nextInt(6),
        2,
      );
      for (const order of ["Rotation", "InOrder"] as const) {
        for (const aligned of [true, false]) {
          assertNoRunReplayed(
            days(
              v2Settings(order, gen.nextULong(), aligned),
              fixture,
              5000n,
              40,
            ),
          );
          cases++;
        }
      }
    }
    expect(cases).toBe(80);
  });

  // The 60 joined days never reach the cycle's wrap on this fixture (the wrap is exempt from the cap: ruling 2).
  it("rotationRegularLayoutNeverExceedsACap", () => {
    const fixture = big(1n);
    for (const aligned of [true, false]) {
      const settings = v2Settings("Rotation", 0xc0ffeen, aligned);
      const regular = days(settings, fixture, 1000n, 60).flatMap(
        (it) => it.regularItems,
      );
      expect([
        `aligned=${aligned}`,
        capExceeds(regular, fixture, settings),
      ]).toEqual([`aligned=${aligned}`, 0]);
    }
  });

  it("cappedShuffleExceedsNoCapInTheRegularLayout", () => {
    const fixture = big(3n);
    for (const aligned of [true, false]) {
      const settings = v2Settings("CappedShuffle", 0xbeefn, aligned);
      for (const built of days(settings, fixture, 2000n, 60)) {
        const label = `aligned=${aligned} day ${built.n}`;
        expect([
          label,
          capExceeds(built.regularItems, fixture, settings),
        ]).toEqual([label, 0]);
      }
    }
  });

  it("sixtyDaysOfCappedShuffleOpenDifferently", () => {
    const fixture = big(3n);
    const settings = v2Settings("CappedShuffle", 0xbeefn, true);

    const openings = days(settings, fixture, 2000n, 60).map((it) =>
      it.regularItems
        .slice(0, OPENING)
        .map((item) => item.id)
        .join(","),
    );

    expect(new Set(openings).size).toBe(60);
  });

  it("rotationAndInOrderLeaveNoSlatesWithAlignToGridFalse", () => {
    const fixture = big(4n);
    for (const order of ["Rotation", "InOrder"] as const) {
      for (const built of days(
        v2Settings(order, 0xfacen, false),
        fixture,
        3000n,
        30,
      )) {
        const lastIndex = built.day.blocks.length - 1;
        const slates = built.day.blocks
          .map((block, index) => ({ block, index }))
          .filter((it) => it.block.content.kind === "Slate");
        // Only the closing slate of a day that ends short of a whole program may be there.
        const label = `${order} day ${built.n}`;
        expect([label, slates.every((it) => it.index === lastIndex)]).toEqual([
          label,
          true,
        ]);
      }
    }
  });

  it("inOrderPlaysTheOrderedCycleThroughTheDayFromItsStartRun", () => {
    // With collections too: In order ignores the map, so a collection's films still play individually.
    for (const collections of [0, 3]) {
      const fixture = v2Fixture(new SeededGen(9n), 6, 9, 8, collections);
      expect([
        `the fixture has collection films: ${collections}`,
        fixture.films.isEmpty,
      ]).toEqual([
        `the fixture has collection films: ${collections}`,
        collections === 0,
      ]);
      for (const blockLength of [1, 2]) {
        const settings = v2Settings("InOrder", 5n, false, blockLength);
        for (const built of days(settings, fixture, 700n, 12)) {
          const cycleItems = built.cycle.flatMap((it) => [...it.items]);
          const first = built.cycle
            .slice(0, built.day.startRunIndex)
            .reduce((sum, it) => sum + it.items.length, 0);
          const pool = buildEpochPool(settings, fixture.items, built.n);
          expect(cycleItems).toEqual(inOrder(pool));
          const played = built.day.blocks
            .map((it) =>
              it.content.kind === "Program" ? it.content.itemId : null,
            )
            .slice(0, built.regularItems.length);
          const expected = built.regularItems.map(
            (_, it) => cycleItems[(first + it) % cycleItems.length].id,
          );
          const label = `collections ${collections}, block ${blockLength}, day ${built.n}`;
          expect([label, played]).toEqual([label, expected]);
        }
      }
    }
  });
});
