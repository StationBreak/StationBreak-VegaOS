// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `SpreadTestSupport.kt`: hand-worked cases of the spread end of the day (rules format version 5), in whole
 * minutes. Each item gets a label, and a day is described as `start-end:label`, `break` or `slate`.
 */

import { programContent } from "../model/schedule";
import type { ScheduleBlock, SchedulerSettings } from "../model/schedule";
import type { CanonicalId, ScheduleItem } from "../model/types";
import type { OrderingMode } from "../rules/vocabulary";
import type { GroupRules } from "../scheduler/groupRules";
import type { PastAiring } from "../scheduler/pastAiring";
import type { Run } from "../scheduler/runs";
import { cycle } from "../scheduler/runs";
import { spread } from "../scheduler/spread";
import {
  LONG_AGO,
  MS_MINUTE,
  episodeOf,
  hexIdOf,
  noGroups,
  testItem,
  testSettings,
} from "./schedulerSupport";

/** The regular layout of a hand-worked case: its blocks, the end of each run, and what it aired. */
export interface Laid {
  readonly blocks: readonly ScheduleBlock[];
  readonly runEnds: readonly bigint[];
  readonly aired: readonly PastAiring[];
}

/**
 * Hand-worked cases of the spread end of the day, in whole minutes. Each item gets a label, and a day is described as
 * `start-end:label`, `break` or `slate`.
 */
export class SpreadCases {
  private readonly labels = new Map<CanonicalId, string>();
  private serial = 0;

  /** An item on its own (a film in no collection), [minutes] long. */
  single(label: string, minutes: number): ScheduleItem {
    this.serial++;
    const item = testItem(hexIdOf(0x100 + this.serial, 0), {
      runtimeMs: BigInt(minutes) * MS_MINUTE,
      createdAtMs: LONG_AGO,
    });
    return this.named(item, label);
  }

  /** Episode [number] of the series number [series], [minutes] long. */
  ep(
    label: string,
    series: number,
    number: number,
    minutes: number,
  ): ScheduleItem {
    return this.named(episodeOf(series, number, minutes), label);
  }

  named(item: ScheduleItem, label: string): ScheduleItem {
    this.labels.set(item.id, label);
    return item;
  }

  label(item: ScheduleItem): string {
    return this.labelOfId(item.id);
  }

  /** The runs laid end to end from [startMinute], no grid. */
  laid(startMinute: number, runs: readonly (readonly ScheduleItem[])[]): Laid {
    const blocks: ScheduleBlock[] = [];
    const runEnds: bigint[] = [];
    const aired: PastAiring[] = [];
    let t = BigInt(startMinute) * MS_MINUTE;
    for (const run of runs) {
      for (const item of run) {
        blocks.push({
          startMs: t,
          endMs: t + item.runtimeMs,
          content: programContent(item.id),
        });
        t += item.runtimeMs;
        aired.push({ item, endMs: t });
      }
      runEnds.push(t);
    }
    return { blocks, runEnds, aired };
  }

  /**
   * The spread end of a day over `[startMinute, endMinute)`, checked to tile the window, with no slate unless on a
   * grid, and never a break straight after a break or a slate.
   */
  spreadOf(
    settings: SchedulerSettings,
    laid: Laid,
    visit: readonly ScheduleItem[],
    startMinute: number,
    endMinute: number,
    o: {
      firstItem?: number;
      pastAirings?: readonly PastAiring[];
      groups?: GroupRules;
    } = {},
  ): readonly ScheduleBlock[] {
    const start = BigInt(startMinute) * MS_MINUTE;
    const end = BigInt(endMinute) * MS_MINUTE;
    const aired = [...(o.pastAirings ?? []), ...laid.aired];
    const blocks = spread(
      settings,
      laid.blocks,
      laid.runEnds,
      visit,
      o.firstItem ?? 0,
      aired,
      o.groups ?? noGroups(),
      start,
      end,
    );
    assertTiles(blocks, start, end, settings.alignToGrid);
    return blocks;
  }

  describe(blocks: readonly ScheduleBlock[]): string[] {
    return blocks.map((block) => {
      const what =
        block.content.kind === "Program"
          ? this.labelOfId(block.content.itemId)
          : block.content.kind === "Slate"
            ? "slate"
            : "break";
      if (block.startMs % MS_MINUTE !== 0n || block.endMs % MS_MINUTE !== 0n) {
        throw new Error(
          `not on a whole minute: ${block.startMs}-${block.endMs}`,
        );
      }
      return `${block.startMs / MS_MINUTE}-${block.endMs / MS_MINUTE}:${what}`;
    });
  }

  /** The labels of the programmes of [blocks], in order. */
  programmes(blocks: readonly ScheduleBlock[]): string[] {
    return blocks.flatMap((block) =>
      block.content.kind === "Program"
        ? [this.labelOfId(block.content.itemId)]
        : [],
    );
  }

  private labelOfId(id: CanonicalId): string {
    const label = this.labels.get(id);
    if (label === undefined) throw new Error(`No label for item ${id}`);
    return label;
  }
}

/** Settings of a spread day that starts at minute 0. */
export function spreadSettings(
  mode: OrderingMode,
  o: { grid?: boolean; repeatGapMs?: bigint; epochHours?: number } = {},
): SchedulerSettings {
  return testSettings({
    orderingMode: mode,
    alignToGrid: o.grid ?? false,
    epochHours: o.epochHours ?? 24,
    startMinuteOfDay: 0,
    repeatGapMs: o.repeatGapMs ?? 180n * MS_MINUTE,
    leftover: "Spread",
  });
}

/**
 * [blocks] cover exactly `[start, end)` end to end, with no slate unless [grid], and no break straight after a break
 * or a slate.
 */
export function assertTiles(
  blocks: readonly ScheduleBlock[],
  start: bigint,
  end: bigint,
  grid: boolean,
): void {
  expect(blocks.length > 0).toBe(true);
  expect(blocks[0].startMs).toBe(start);
  expect(blocks[blocks.length - 1].endMs).toBe(end);
  for (let index = 1; index < blocks.length; index++) {
    expect(blocks[index - 1].endMs).toBe(blocks[index].startMs);
    const afterGap =
      blocks[index - 1].content.kind === "Break" ||
      blocks[index - 1].content.kind === "Slate";
    expect(!(afterGap && blocks[index].content.kind === "Break")).toBe(true);
  }
  if (!grid) {
    expect(!blocks.some((it) => it.content.kind === "Slate")).toBe(true);
  }
}

/** The cycle's runs over [items] with the seed [seed]: the Kotlin `curatedRuns` of `CuratedTestSupport.kt`. */
export function curatedRuns(
  items: readonly ScheduleItem[],
  seed: bigint,
  groups: GroupRules,
  settings: SchedulerSettings,
): readonly Run[] {
  return cycle(settings, items, seed, groups);
}
