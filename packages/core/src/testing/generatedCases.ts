// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { SchedulerSettings } from "../model/schedule";
import { canonicalId, type ScheduleItem } from "../model/types";
import { epochStart } from "../scheduler/epochs";
import { graceMs } from "../model/schedule";
import type { SeededGen } from "./seededGen";
import {
  LONG_AGO,
  MS_MINUTE,
  SCHEDULED_MODES,
  idOf,
  testItem,
  testSettings,
} from "./schedulerSupport";

// `GeneratedCase` and `generateCase` of the reference's EndFillTest.kt, shared by four of its tests. The draws are made
// in the order the Kotlin makes them, so a seed gives the case it gives there.

/** A generated channel: settings, items and a day number. */
export interface GeneratedCase {
  readonly settings: SchedulerSettings;
  readonly items: readonly ScheduleItem[];
  readonly n: bigint;
}

/**
 * Mixed modes, grids, offsets, series and runtimes. Epochs run from 1 to 24 hours (short ones make the end of the day
 * matter), day numbers sometimes reach plus or minus 30,000, pools sometimes hold 40 to 60 items, runs are 1 to 7
 * items, some runtimes carry extra milliseconds, and some items were created at, just before or just after `S - G`, so
 * the pool is partial.
 */
export function generateCase(gen: SeededGen): GeneratedCase {
  const grid = gen.pick([15, 30, 60]);
  const orderingMode = gen.pick(SCHEDULED_MODES);
  const seed = gen.nextULong();
  const blockLength = gen.pick([1, 1, 2, 3, 5, 7]);
  const alignToGrid = gen.chance(60);
  const epochHours = gen.pick([1, 2, 3, 4, 6, 8, 12, 24]);
  const utcOffsetMinutes = gen.nextIntIn(-48, 56) * 15;
  const startMinuteOfDay = grid * gen.nextInt(1440 / grid);
  const graceHours = gen.nextIntIn(0, 12);
  const settings = testSettings({
    orderingMode,
    seed,
    blockLength,
    alignToGrid,
    gridMinutes: grid,
    epochHours,
    utcOffsetMinutes,
    startMinuteOfDay,
    graceHours,
  });
  const n = gen.chance(15)
    ? BigInt(gen.nextIntIn(-30_000, 30_000))
    : BigInt(gen.nextIntIn(-5, 5));
  const cutoff = epochStart(settings, n) - graceMs(settings);
  const count = gen.chance(10) ? gen.nextIntIn(40, 60) : gen.nextIntIn(1, 14);
  const seriesIds = ["a", "b", "c"];
  const items: ScheduleItem[] = [];
  for (let index = 0; index < count; index++) {
    const extra = gen.chance(30) ? gen.nextIntIn(0, 59_999) : 0;
    const minutes =
      gen.pick([5, 10, 15, 20, 25, 30, 45, 60, 90, 120, 200]) +
      gen.nextIntIn(0, 4);
    const runtimeMs = BigInt(minutes) * MS_MINUTE + BigInt(extra);
    let createdAtMs = LONG_AGO;
    if (gen.chance(20)) {
      const sign = gen.nextIntIn(-1, 1);
      const step = gen.pick([0, 1, 1_000, Number(MS_MINUTE)]);
      createdAtMs = cutoff + BigInt(sign * step);
    }
    const id = canonicalId(gen.hexId());
    if (gen.chance(60)) {
      items.push({
        id,
        kind: "Episode",
        runtimeMs,
        createdAtMs,
        deletedAtMs: null,
        premiereDate: null,
        productionYear: null,
        seriesId: idOf(gen.pick(seriesIds)),
        seasonNumber: 1 + Math.floor(index / 5),
        episodeNumber: 1 + index,
      });
    } else {
      items.push(testItem(id, { runtimeMs, createdAtMs }));
    }
  }
  return { settings, items, n };
}
