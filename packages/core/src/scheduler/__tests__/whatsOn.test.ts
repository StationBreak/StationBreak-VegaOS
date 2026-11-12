// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  SLATE,
  programContent,
  scheduleBlockContains,
  type ScheduleBlock,
} from "../../model/schedule";
import { forAllCases } from "../../testing/seededGen";
import { generateCase } from "../../testing/generatedCases";
import {
  MS_MINUTE,
  idOf,
  movie,
  noFilms,
  noKeeps,
  noWeights,
  testSettings,
} from "../../testing/schedulerSupport";
import { Day, RunPlan, buildDay } from "../day";

// Ported from WhatsOnTest.kt. `buildDay` and `Day.whatsOn` (spec 08, Unit 3): the block at `t`, the offset into it, and
// the next `k` blocks.

// Day 0 of a 3-hour chronological channel starting at minute 0:
// 0-20:1 20-30:slate 30-55:2 55-60:slate 60-95:3 95-120:slate 120-140:1 140-150:slate 150-175:2 175-180:slate
const day = buildDay(
  testSettings({
    orderingMode: "chronological",
    alignToGrid: true,
    epochHours: 3,
    startMinuteOfDay: 0,
  }),
  [movie("1", 20), movie("2", 25), movie("3", 35)],
  0n,
  noFilms(),
  noWeights(),
  noKeeps(),
);

function minutes(m: number): bigint {
  return BigInt(m) * MS_MINUTE;
}

function label(block: ScheduleBlock): string {
  return `${block.startMs / MS_MINUTE}-${block.endMs / MS_MINUTE}`;
}

describe("WhatsOn", () => {
  it("theDayKnowsItsEpoch", () => {
    expect(day.n).toBe(0n);
    expect(day.startMs).toBe(0n);
    expect(day.endMs).toBe(minutes(180));
  });

  it("theBlockContainingTIsReturnedWithTheOffsetIntoTheMedia", () => {
    const at = day.whatsOn(minutes(10) + 500n, 0);
    expect(label(at.block)).toBe("0-20");
    expect(at.block.content).toEqual(programContent(idOf("1")));
    expect(at.offsetMs).toBe(minutes(10) + 500n);
  });

  it("anEdgeBelongsToTheLaterBlock", () => {
    const edge = day.whatsOn(minutes(30), 0);
    expect(label(edge.block)).toBe("30-55");
    expect(edge.offsetMs).toBe(0n);
    const justBefore = day.whatsOn(minutes(30) - 1n, 0);
    expect(label(justBefore.block)).toBe("20-30");
    const atStart = day.whatsOn(0n, 0);
    expect(label(atStart.block)).toBe("0-20");
  });

  it("aSlateHasNoOffset", () => {
    const slate = day.whatsOn(minutes(25), 1);
    expect(slate.block.content).toEqual(SLATE);
    expect(slate.offsetMs).toBeNull();
  });

  it("theLastMillisecondOfTheDayIsInTheLastBlock", () => {
    const last = day.whatsOn(minutes(180) - 1n, 3);
    expect(label(last.block)).toBe("175-180");
    expect(last.next).toEqual([]);
  });

  it("theNextBlocksAreTheFollowingOnesOfThisDayOnly", () => {
    expect(day.whatsOn(0n, 0).next).toEqual([]);
    expect(day.whatsOn(0n, 2).next.map(label)).toEqual(["20-30", "30-55"]);
    expect(day.whatsOn(minutes(150), 5).next.map(label)).toEqual(["175-180"]);
    expect(day.whatsOn(0n, 100).next.length).toBe(9);
  });

  it("anOffsetAddsTheBlocksMediaStartOffset", () => {
    // Version 1 always has offset 0, but the formula is mediaStartOffset + (t - wallStart).
    const withOffset = new Day(
      0n,
      0n,
      100n,
      [
        { startMs: 0n, endMs: 40n, content: programContent(idOf("1"), 5_000n) },
        { startMs: 40n, endMs: 100n, content: SLATE },
      ],
      [],
      new RunPlan(0, 1, 1),
    );
    expect(withOffset.whatsOn(17n, 0).offsetMs).toBe(5_017n);
  });

  it("aTimeOutsideTheDayIsAnError", () => {
    expect(() => day.whatsOn(-1n, 1)).toThrow(RangeError);
    expect(() => day.whatsOn(minutes(180), 1)).toThrow(RangeError);
    expect(() => day.whatsOn(0n, -1)).toThrow(RangeError);
  });

  it("anEmptyDayIsOneSlate", () => {
    const empty = buildDay(
      testSettings({ startMinuteOfDay: 0, epochHours: 2 }),
      [],
      0n,
      noFilms(),
      noWeights(),
      noKeeps(),
    );
    const at = empty.whatsOn(minutes(61), 4);
    expect(label(at.block)).toBe("0-120");
    expect(at.offsetMs).toBeNull();
    expect(at.next).toEqual([]);
  });

  it("aNegativeDayAnswersToo", () => {
    const s = testSettings({
      orderingMode: "chronological",
      alignToGrid: false,
      epochHours: 1,
      startMinuteOfDay: 0,
    });
    const before1970 = buildDay(
      s,
      [movie("1", 20)],
      -3n,
      noFilms(),
      noWeights(),
      noKeeps(),
    );
    expect(before1970.startMs).toBe(minutes(-180));
    const at = before1970.whatsOn(minutes(-180) + minutes(25), 1);
    expect(at.block.startMs).toBe(minutes(-160));
    expect(at.offsetMs).toBe(minutes(5));
  });

  it("itAgreesWithALinearScanOnGeneratedDays", () => {
    forAllCases("whatsOn against a linear scan", 0x0a12n, 1000, (gen) => {
      const generated = generateCase(gen);
      const built = buildDay(
        generated.settings,
        generated.items,
        generated.n,
        noFilms(),
        noWeights(),
        noKeeps(),
      );
      const times: bigint[] = built.blocks.flatMap((it) => [
        it.startMs,
        it.endMs - 1n,
      ]);
      for (let index = 0; index < 5; index++) {
        times.push(
          built.startMs + (gen.nextULong() % (built.endMs - built.startMs)),
        );
      }
      for (const t of times) {
        const at = built.whatsOn(t, 3);
        const index = built.blocks.findIndex((it) =>
          scheduleBlockContains(it, t),
        );
        expect(at.block).toEqual(built.blocks[index]);
        expect(at.next).toEqual(built.blocks.slice(index + 1, index + 4));
        const content = at.block.content;
        const into = t - at.block.startMs;
        const expectedOffset =
          content.kind === "Program" ? content.mediaStartOffsetMs + into : null;
        expect(at.offsetMs).toBe(expectedOffset);
      }
    });
  });
});
