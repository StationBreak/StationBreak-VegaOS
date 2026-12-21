// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ScheduleItem } from "../../model/types";
import type { OrderingMode } from "../../rules/vocabulary";
import {
  noFilms,
  noKeeps,
  noWeights,
  runtimeMsOrZero,
  shortRuntimeMs,
  syntheticScheduleItems,
  testSettings,
} from "../../testing/schedulerSupport";
import { SyntheticLibrary } from "../../synthetic/syntheticLibrary";
import { buildDayCounting } from "../day";

// Ported from WhatsOnStepsTest.kt. `Day.whatsOn` answers from a built day by binary search: at most
// `ceil(log2 B) + c` comparisons for a day of `B` blocks (spec 08, Success Metrics 3). A counter is injected into the
// day, so no clock is involved.

const library = new SyntheticLibrary(10_000, 7);

// No slack: the search takes at most ceil(log2 B) comparisons.
const SLACK = 0;

function ceilLog2(value: number): number {
  let bits = 0;
  while (2 ** bits < value) bits++;
  return bits;
}

function assertLogarithmic(
  mode: OrderingMode,
  items: readonly ScheduleItem[],
  minimumBlocks: number,
): void {
  const settings = testSettings({
    orderingMode: mode,
    alignToGrid: false,
    epochHours: 24,
    startMinuteOfDay: 360,
    minRuntimeMs: 1_000n,
  });
  let comparisons = 0;
  // A day long after every item was created, so the whole library is in the pool.
  const day = buildDayCounting(
    settings,
    items,
    30_000n,
    noFilms(),
    noWeights(),
    noKeeps(),
    () => {
      comparisons++;
    },
  );
  const blocks = day.blocks.length;
  expect(blocks).toBeGreaterThanOrEqual(minimumBlocks);
  const allowed = ceilLog2(blocks) + SLACK;
  const times: bigint[] = day.blocks.flatMap((it) => [
    it.startMs,
    it.endMs - 1n,
  ]);
  times.push(day.startMs + (day.endMs - day.startMs) / 2n);
  let worst = 0;
  for (const t of times) {
    comparisons = 0;
    day.whatsOn(t, 3);
    worst = Math.max(worst, comparisons);
    expect([
      `${comparisons} comparisons for ${blocks} blocks at ${t}`,
      comparisons <= allowed,
    ]).toEqual([
      `${comparisons} comparisons for ${blocks} blocks at ${t}`,
      true,
    ]);
  }
  expect(worst).toBeGreaterThanOrEqual(1);
  // On a day of thousands of blocks the search takes exactly ceil(log2 B) comparisons at its worst.
  if (blocks >= 1_000) expect(worst).toBe(ceilLog2(blocks));
}

describe("WhatsOnSteps", () => {
  it("aTenThousandItemLibraryOnItsOwnRuntimes", () => {
    // About 17 blocks in a 24-hour day: the library's programs average an hour and a half.
    assertLogarithmic(
      "chronological",
      syntheticScheduleItems(library, runtimeMsOrZero),
      10,
    );
  });

  it("aTenThousandItemLibraryWithShortProgramsGivesADayOfThousandsOfBlocks", () => {
    const short = syntheticScheduleItems(library, shortRuntimeMs);
    assertLogarithmic("shuffle", short, 1_000);
    assertLogarithmic("randomInOrder", short, 1_000);
  });
});
