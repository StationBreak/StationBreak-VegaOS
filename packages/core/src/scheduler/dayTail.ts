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
import { SLATE, epochMs } from "../model/schedule";
import type {
  ScheduleBlock,
  SchedulerSettings,
  TitleWeights,
} from "../model/schedule";
import { Day, RunPlan } from "./day";
import { epochStart, seedN } from "./epochs";
import { groupRulesOf } from "./groupRules";
import { cycle } from "./runs";
import { layout, startRun } from "./timeline";

/**
 * Lays out the rest of day [n] from [fromMs]: blocks that cover exactly `[fromMs, epochEnd(n))`, made by the same
 * cycle the whole day uses, over the cycle of [pool]. A run is left out only when every one of its items is [aired],
 * unless that would empty the cycle; in chronological ordering a run that is mid-air at [fromMs] starts again from its
 * beginning. An empty cycle gives one slate. At `epochEnd(n)` it returns an empty list.
 */
export function layoutTail(
  settings: SchedulerSettings,
  pool: readonly ScheduleItem[],
  n: bigint,
  films: FilmCollections,
  weights: TitleWeights,
  fromMs: bigint,
  aired: ReadonlySet<CanonicalId>,
): readonly ScheduleBlock[] {
  const start = epochStart(settings, n);
  const end = start + epochMs(settings);
  if (fromMs < start || fromMs > end) {
    throw new ModelError(
      `Time ${fromMs} is outside day ${n} [${start}, ${end}]`,
    );
  }
  const groups = groupRulesOf(films, weights);
  const full = cycle(settings, pool, seedN(settings.seed, n), groups);
  const remaining = full.filter(
    (run) => !run.items.every((item) => aired.has(item.id)),
  );
  const use = remaining.length === 0 ? full : remaining;
  if (fromMs === end) return [];
  if (use.length === 0) {
    return [{ startMs: fromMs, endMs: end, content: SLATE }];
  }
  const firstRun = startRun(settings, use, fromMs);
  return layout(settings, use, firstRun, fromMs, end, groups).blocks;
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
