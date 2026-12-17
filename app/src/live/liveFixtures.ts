import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import type { ScheduleBlock } from "@stationbreak/core/src/model/schedule";
import type { ScheduleItem } from "@stationbreak/core/src/model/types";
import { testSettings } from "@stationbreak/core/src/testing/schedulerSupport";
import { Day, RunPlan } from "@stationbreak/core/src/scheduler/day";

// Synthetic fixtures for the live-screen tests: channel days over a real `Day`, so `whatsOn` is the engine's own.

export const MIN = 60_000;
// 2026-11-11T20:00:00Z, the start of the fixture day.
export const DAY_START = 1_794_427_200_000;
export const DAY_LENGTH = 24 * 60 * MIN;

/** `[startMin, endMin, item, mediaOffsetMin]` relative to DAY_START; a null item is a slate. */
export type Spec = readonly [
  startMin: number,
  endMin: number,
  item: string | null,
  offsetMin?: number,
];

function blocksOf(specs: readonly Spec[]): ScheduleBlock[] {
  return specs.map(([s, e, item, off]) => ({
    startMs: BigInt(DAY_START + s * MIN),
    endMs: BigInt(DAY_START + e * MIN),
    content:
      item === null
        ? { kind: "Slate" as const }
        : {
            kind: "Program" as const,
            itemId: item as never,
            mediaStartOffsetMs: BigInt((off ?? 0) * MIN),
          },
  }));
}

export function dayOf(
  number: number | null,
  specs: readonly Spec[],
  hidden: ChannelDay["hidden"] = null,
  name = `Channel ${number}`,
  /** The day's pool: what a stand-in is picked from (empty: none). */
  pool: readonly ScheduleItem[] = [],
): ChannelDay {
  const blocks = blocksOf(specs);
  const day = new Day(
    1n,
    blocks[0].startMs,
    blocks[blocks.length - 1].endMs,
    blocks,
    pool,
    new RunPlan(0, 0, 0),
  );
  return {
    channel: {
      id: { idKind: "ChannelId", value: `ch-${number}` },
      defaultNumber: number,
      numberOverride: null,
    },
    name,
    hidden,
    settings: testSettings({ seed: 7n }),
    n: 1n,
    epochStartMs: day.startMs,
    epochEndMs: day.endMs,
    day,
  } as unknown as ChannelDay;
}

/** A full-day channel: item `a` from 0 to 60 min (media offset 5 min), a slate to 90, item `b` to the day's end. */
export const FULL: readonly Spec[] = [
  [0, 60, "a", 5],
  [60, 90, null],
  [90, 24 * 60, "b", 0],
];
