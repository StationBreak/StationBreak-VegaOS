// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  SLATE,
  checkProgramContent,
  checkScheduleBlock,
  programContent,
  scheduleBlockContains,
  scheduleBlockLengthMs,
  type ScheduleBlock,
} from "../schedule";
import { ModelError, canonicalId } from "../types";

// Ported from ScheduleBlockTest.kt. Kotlin's `init` requires are the `check…` functions.

const id = canonicalId("11111111111111111111111111111111");

describe("ScheduleBlock", () => {
  it("aBlockIsHalfOpenAndATimeOnAnEdgeBelongsToTheLaterBlock", () => {
    const first: ScheduleBlock = {
      startMs: 1_000n,
      endMs: 2_000n,
      content: programContent(id),
    };
    const second: ScheduleBlock = {
      startMs: 2_000n,
      endMs: 3_000n,
      content: SLATE,
    };
    expect(scheduleBlockContains(first, 1_000n)).toBe(true);
    expect(scheduleBlockContains(first, 1_999n)).toBe(true);
    expect(scheduleBlockContains(first, 2_000n)).toBe(false);
    expect(scheduleBlockContains(second, 2_000n)).toBe(true);
    expect(scheduleBlockContains(first, 999n)).toBe(false);
    expect(scheduleBlockLengthMs(first)).toBe(1_000n);
  });

  it("aZeroLengthOrBackwardsBlockIsNeverBuilt", () => {
    expect(() =>
      checkScheduleBlock({ startMs: 5n, endMs: 5n, content: SLATE }),
    ).toThrow(ModelError);
    expect(() =>
      checkScheduleBlock({ startMs: 6n, endMs: 5n, content: SLATE }),
    ).toThrow(ModelError);
  });

  it("aProgramStartsAtOffsetZeroInVersionOne", () => {
    const program = programContent(id);
    expect(program.mediaStartOffsetMs).toBe(0n);
    expect(() => checkProgramContent(programContent(id, -1n))).toThrow(
      ModelError,
    );
  });

  it("aBlockHoldsAnItemOrASlate", () => {
    const program: ScheduleBlock = {
      startMs: 0n,
      endMs: 10n,
      content: programContent(id),
    };
    const slate: ScheduleBlock = { startMs: 10n, endMs: 20n, content: SLATE };
    expect(program.content.kind === "Program" && program.content.itemId).toBe(
      id,
    );
    expect(slate.content).toEqual(SLATE);
  });
});
