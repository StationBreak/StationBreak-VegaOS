// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `Day.kt`: one built day, what is on at a moment, and the day builder.
 */

import type { FilmCollections, ScheduleItem } from "../model/types";
import {
  SLATE,
  TITLE_KEEPS_NONE,
  epochMs,
  playsPasses,
} from "../model/schedule";
import type {
  ScheduleBlock,
  SchedulerSettings,
  TitleKeeps,
  TitleWeights,
} from "../model/schedule";
import { PASS_ITEM_LIMIT, passPlan } from "./curatedPasses";
import { passTail } from "./passTail";
import { epochStart, seedN } from "./epochs";
import { build as buildEpochPool, dayPool } from "./epochPool";
import { groupRulesOf } from "./groupRules";
import {
  cycle as timelineCycle,
  layout as layoutDay,
  startRun as startRunOf,
} from "./timeline";

/** What is on at one moment: the block, how far into the media, and the blocks that follow it in the same day. */
export interface OnAir {
  readonly block: ScheduleBlock;
  readonly offsetMs: bigint | null;
  readonly next: readonly ScheduleBlock[];
}

/**
 * How a day used the cycle: the run it starts at, the number of runs the regular layout started, and the number of
 * runs in the cycle (those not left out).
 *
 * A day composed from given blocks (`composedDay`) carries `RunPlan(0, 0, 0)`.
 *
 * A test seam: nothing in production reads it.
 */
export class RunPlan {
  constructor(
    public readonly startRun: number,
    public readonly regularRuns: number,
    public readonly cycleRuns: number,
  ) {}
}

/** One built day (epoch [n]): contiguous half-open blocks that cover exactly `[startMs, endMs)`. */
export class Day {
  constructor(
    public readonly n: bigint,
    public readonly startMs: bigint,
    public readonly endMs: bigint,
    public readonly blocks: readonly ScheduleBlock[],
    /** The pool the day was laid out from: the pool of epoch [n] after the trim window. Keep this, not the input. */
    public readonly pool: readonly ScheduleItem[],
    private readonly plan: RunPlan,
    // A test seam: called once per comparison of the binary search, so WhatsOnStepsTest counts steps without a clock.
    private readonly onCompare: (() => void) | null = null,
  ) {}

  // Test seams (see RunPlan): internal, so only this module's tests read them.
  get startRunIndex(): number {
    return this.plan.startRun;
  }

  get regularRunCount(): number {
    return this.plan.regularRuns;
  }

  get cycleRunCount(): number {
    return this.plan.cycleRuns;
  }

  /**
   * What is on at [t] (milliseconds since the Unix epoch), by binary search over the day's blocks:
   * - the block containing [t]; an edge belongs to the later block;
   * - the position in the media, `mediaStartOffset + (t - blockStart)`, or null for a slate;
   * - up to [k] blocks that follow it in this day. When they run out the caller builds day `n + 1` from the same
   *   items.
   *
   * [t] must be in `[startMs, endMs)`: the caller picks the day.
   */
  whatsOn(t: bigint, k: number): OnAir {
    if (!(t >= this.startMs && t < this.endMs)) {
      throw new RangeError(
        `Time ${t} is outside this day [${this.startMs}, ${this.endMs})`,
      );
    }
    if (!(k >= 0)) {
      throw new RangeError("Cannot ask for a negative number of next blocks");
    }
    // The last block that starts at or before t. blocks[0] starts at startMs <= t, so the answer exists.
    let low = 0;
    let high = this.blocks.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >>> 1;
      if (this.onCompare !== null) this.onCompare();
      if (this.blocks[mid].startMs <= t) low = mid;
      else high = mid - 1;
    }
    const block = this.blocks[low];
    const content = block.content;
    const offset =
      content.kind === "Program"
        ? content.mediaStartOffsetMs + (t - block.startMs)
        : null;
    const next = this.blocks.slice(
      low + 1,
      Math.min(this.blocks.length, low + 1 + k),
    );
    return { block, offsetMs: offset, next };
  }
}

/** The largest time the format allows, in milliseconds: 2^52. */
const MAX_TIME_MS = 1n << 52n;

/** `buildDay` takes fewer items than this: 2^26, so that the sum of the slots of a cycle stays below 2^53. */
const MAX_ITEMS = 1 << 26;

/**
 * Builds day [n] from [items]. Throws [RangeError], building nothing, when the input is out of range: 2^26 items or
 * more, a `createdAt` or `deletedAt` beyond +-2^52 ms, or a day whose start or end is. Filtering bad items is the
 * caller's job. [films] is the film-to-collection side input. [weights] is the side input of rules format version 3:
 * how often a title comes round in `curated`.
 */
export function buildDay(
  settings: SchedulerSettings,
  items: readonly ScheduleItem[],
  n: bigint,
  films: FilmCollections,
  weights: TitleWeights,
  keeps: TitleKeeps = TITLE_KEEPS_NONE,
  onCompare: (() => void) | null = null,
): Day {
  return buildDayCounting(settings, items, n, films, weights, keeps, onCompare);
}

/**
 * Builds day [n] from [pool], which is already the day's pool **with the trim window applied** (`dayPool`): the day a
 * lineup keeps. [periodKeeps] are the keeps that window was made with. They are not applied again (the window is not
 * idempotent), and are read only by the period of a rules format 6 curated day (see `passPlan`), which counts a capped
 * series at its cap. The same keeps go to `layoutTail`, so a built day and its tail agree on the period.
 */
export function buildWindowedDay(
  settings: SchedulerSettings,
  pool: readonly ScheduleItem[],
  n: bigint,
  films: FilmCollections,
  weights: TitleWeights,
  periodKeeps: TitleKeeps,
): Day {
  return buildDayCounting(
    settings,
    pool,
    n,
    films,
    weights,
    TITLE_KEEPS_NONE,
    null,
    periodKeeps,
  );
}

/** [buildDay] with a comparison counter injected into the day. A test seam, used by WhatsOnStepsTest. */
export function buildDayCounting(
  settings: SchedulerSettings,
  items: readonly ScheduleItem[],
  n: bigint,
  films: FilmCollections,
  weights: TitleWeights,
  keeps: TitleKeeps,
  onCompare: (() => void) | null,
  periodKeeps: TitleKeeps = keeps,
): Day {
  if (!(items.length < MAX_ITEMS)) {
    throw new RangeError(
      `At most ${MAX_ITEMS - 1} items may be given, got ${items.length}`,
    );
  }
  if (playsPasses(settings.curatedPolicy) && items.length >= PASS_ITEM_LIMIT) {
    throw new RangeError(
      `At most ${PASS_ITEM_LIMIT - 1} items may be given to a curated day, got ${items.length}`,
    );
  }
  const start = epochStart(settings, n);
  const end = start + epochMs(settings);
  if (!(
    start >= -MAX_TIME_MS &&
    start <= MAX_TIME_MS &&
    end >= -MAX_TIME_MS &&
    end <= MAX_TIME_MS
  )) {
    throw new RangeError(
      `Day ${n} is outside the valid times (-2^52 to 2^52 ms)`,
    );
  }
  for (const item of items) {
    if (!(
      item.createdAtMs >= -MAX_TIME_MS && item.createdAtMs <= MAX_TIME_MS
    )) {
      throw new RangeError(`Item ${item.id}: createdAt is out of range`);
    }
    const deleted = item.deletedAtMs;
    if (
      deleted !== null &&
      !(deleted >= -MAX_TIME_MS && deleted <= MAX_TIME_MS)
    ) {
      throw new RangeError(`Item ${item.id}: deletedAt is out of range`);
    }
  }
  const pool = dayPool(buildEpochPool(settings, items, n), n, keeps);
  const groups = groupRulesOf(films, weights);
  const passes = passPlan(settings, pool, n, groups, periodKeeps);
  // A version 6 day is the tail from its own start with nothing aired: one code path, and the fill indexes the cycle
  // rotated to the start run (index 0), as a tail does.
  const runs =
    passes === null
      ? timelineCycle(settings, pool, seedN(settings.seed, n), groups)
      : passTail(passes, new Set(), []);
  if (runs.length === 0) {
    const slate: ScheduleBlock = {
      startMs: start,
      endMs: end,
      content: SLATE,
    };
    return new Day(
      n,
      start,
      end,
      [slate],
      pool,
      new RunPlan(0, 0, 0),
      onCompare,
    );
  }
  const startRun = passes === null ? startRunOf(settings, runs, start) : 0;
  const laidOut = layoutDay(
    settings,
    runs,
    startRun,
    start,
    end,
    groups,
    [],
    passes !== null,
  );
  return new Day(
    n,
    start,
    end,
    laidOut.blocks,
    pool,
    new RunPlan(startRun, laidOut.runsStarted, runs.length),
    onCompare,
  );
}
