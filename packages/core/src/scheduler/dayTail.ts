// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `DayTail.kt`: the rest of a day laid out from a past moment, and a day composed from kept blocks.
 */

import { ModelError } from "../model/types";
import type {
  CanonicalId,
  FilmCollections,
  ScheduleItem,
} from "../model/types";
import { SLATE, epochMs, isAirable } from "../model/schedule";
import type {
  ScheduleBlock,
  SchedulerSettings,
  TitleKeeps,
  TitleWeights,
} from "../model/schedule";
import { Day, RunPlan } from "./day";
import { epochStart, seedN } from "./epochs";
import { groupRulesOf } from "./groupRules";
import type { PastAiring } from "./pastAiring";
import { passPlan } from "./curatedPasses";
import { passTail } from "./passTail";
import type { Run } from "./runs";
import { cycle, layout, startRun } from "./timeline";

/**
 * Lays out the rest of day [n] from [fromMs]: blocks that cover exactly `[fromMs, epochEnd(n))`, made by the same
 * cycle the whole day uses, over the cycle of [pool]. A run is left out only when every one of its items is [aired],
 * unless that would empty the cycle; in chronological ordering a run that is mid-air at [fromMs] starts again from its
 * beginning. An empty cycle gives one slate. At `epochEnd(n)` it returns an empty list.
 *
 * [pastAirings] is every programme that aired in `[epochStart(n), fromMs)` as the viewer saw it, each with its real
 * end. Only the spread end of the day (rules format version 5) reads it: a short that aired goes into a break only
 * after a run boundary past its airing (`shuffle`) or `repeatGapMs` after it (`curated`), and the fill prefers items
 * that have not aired. Breaks are planned over `[fromMs, epochEnd(n))` only. Version 1 to 4 days ignore it, and a
 * caller may pass an empty list for them.
 *
 * [periodKeeps] are the trim window's keeps of the day: a version 6 curated tail works out the period from them as the
 * built day does, so a caller that repairs a day built with keeps must pass the same ones. They do not window [pool].
 *
 * The two describe the same airings: [aired] is the IDs the leave-out rule reads, and [pastAirings] the ones the
 * caller could resolve to items, with their ends. So every ID of [pastAirings] must be in [aired] ([ModelError]
 * otherwise). [aired] may hold more: an airing whose item could not be resolved, or one a caller counts as aired for
 * the leave-out rule but not as seen (a gone item in a repair).
 */
export function layoutTail(
  settings: SchedulerSettings,
  pool: readonly ScheduleItem[],
  n: bigint,
  films: FilmCollections,
  weights: TitleWeights,
  fromMs: bigint,
  aired: ReadonlySet<CanonicalId>,
  pastAirings: readonly PastAiring[],
  periodKeeps: TitleKeeps,
): readonly ScheduleBlock[] {
  const start = epochStart(settings, n);
  const end = start + epochMs(settings);
  if (fromMs < start || fromMs > end) {
    throw new ModelError(
      `Time ${fromMs} is outside day ${n} [${start}, ${end}]`,
    );
  }
  if (!pastAirings.every((airing) => aired.has(airing.item.id))) {
    throw new ModelError("Every past airing must be in aired");
  }
  // Port guards (the reference leaves both to the caller): a past airing ends by `fromMs` (it is in the past), and the
  // pool is the day's airable pool, as `buildDay`'s is, so the spread's best fit never meets a runtime under a second.
  if (!pastAirings.every((airing) => airing.endMs <= fromMs)) {
    throw new ModelError("A past airing must end by the start of the tail");
  }
  if (!pool.every((item) => isAirable(settings, item.runtimeMs, item.kind))) {
    throw new ModelError("The tail's pool must be the day's airable pool");
  }
  const groups = groupRulesOf(films, weights);
  const passes = passPlan(settings, pool, n, groups, periodKeeps);
  let use: readonly Run[];
  if (passes !== null) {
    use = passTail(passes, aired, pastAirings);
  } else {
    const full = cycle(settings, pool, seedN(settings.seed, n), groups);
    const remaining = full.filter(
      (run) => !run.items.every((item) => aired.has(item.id)),
    );
    use = remaining.length === 0 ? full : remaining;
  }
  if (fromMs === end) return [];
  if (use.length === 0) {
    return [{ startMs: fromMs, endMs: end, content: SLATE }];
  }
  // A version 6 tail is the pass rotated to the day's own start run, so it starts at run 0.
  const firstRun = passes === null ? startRun(settings, use, fromMs) : 0;
  return layout(
    settings,
    use,
    firstRun,
    fromMs,
    end,
    groups,
    pastAirings,
    passes !== null,
  ).blocks;
}

/**
 * A day of epoch [n] made from [blocks], which must be contiguous half-open blocks covering exactly `[startMs, endMs)`;
 * otherwise [ModelError]. There is no empty list and no zero-length block, so callers omit an empty kept window and a
 * zero-length past slate. [pool] is the pool the blocks were laid from.
 */
export function composedDay(
  n: bigint,
  startMs: bigint,
  endMs: bigint,
  blocks: readonly ScheduleBlock[],
  pool: readonly ScheduleItem[],
): Day {
  if (blocks.length === 0) throw new ModelError("A day has at least one block");
  if (blocks[0].startMs !== startMs) {
    throw new ModelError(`The first block must start at ${startMs}`);
  }
  if (blocks[blocks.length - 1].endMs !== endMs) {
    throw new ModelError(`The last block must end at ${endMs}`);
  }
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].startMs >= blocks[i].endMs) {
      throw new ModelError(`Block ${i} is empty`);
    }
    if (i > 0 && blocks[i - 1].endMs !== blocks[i].startMs) {
      throw new ModelError(`Blocks ${i - 1} and ${i} are not contiguous`);
    }
  }
  return new Day(n, startMs, endMs, [...blocks], pool, new RunPlan(0, 0, 0));
}
