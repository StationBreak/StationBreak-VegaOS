// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId } from "../model/types";
import type { PassPlan } from "./curatedPasses";
import type { PastAiring } from "./pastAiring";
import type { Run } from "./runs";

/**
 * The cycle of a version 6 tail (the Kotlin `passTail` of `DayTail.kt`; its own file, so `day.ts` and `dayTail.ts` do
 * not import each other): the pass cycle rotated to the day's own start run, with the aired runs removed by count.
 * `count(x)` is the larger of the airings of `x` in [pastAirings] and 1 when `x` is in [aired]; a run goes when every
 * item has a count above 0, and takes one from each, so a later weight copy of an aired title stays. When every run
 * went, the whole rotated cycle stays.
 */
export function passTail(
  passes: PassPlan,
  aired: ReadonlySet<CanonicalId>,
  pastAirings: readonly PastAiring[],
): readonly Run[] {
  const rotated = [
    ...passes.cycle.slice(passes.startRun),
    ...passes.cycle.slice(0, passes.startRun),
  ];
  const counts = new Map<CanonicalId, number>();
  const countOf = (id: CanonicalId): number => counts.get(id) ?? 0;
  for (const past of pastAirings) {
    counts.set(past.item.id, countOf(past.item.id) + 1);
  }
  for (const id of aired) counts.set(id, Math.max(countOf(id), 1));
  const kept = rotated.filter((run) => {
    const gone = run.items.every((item) => countOf(item.id) > 0);
    if (gone) {
      for (const item of run.items) counts.set(item.id, countOf(item.id) - 1);
    }
    return !gone;
  });
  return kept.length === 0 ? rotated : kept;
}
