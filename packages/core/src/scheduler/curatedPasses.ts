// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `CuratedPasses.kt`: curated passes (rules formats 6 and 7; reference docs/rules-format.md, "Curated passes,
 * version 6", and docs/adr/0034-curated-passes-format-6.md). A day is a pure function of the settings, the pool, the
 * side inputs and the epoch index: nothing is stored, and day `n + 1` never needs day `n`.
 */

import type { CanonicalId, ScheduleItem } from "../model/types";
import {
  epochMs as epochMsOf,
  playsPasses,
  titleCapOf,
} from "../model/schedule";
import type { SchedulerSettings, TitleKeeps } from "../model/schedule";
import { floorDiv, floorMod } from "../primitives/epochs";
import { fnv1a64 } from "../primitives/fnv1a64";
import { mulHigh } from "../primitives/mulHigh";
import {
  WalkGroup,
  formRuns,
  groupWeight,
  membersOf,
  sortGroup,
  walkGroups,
  type WalkStep,
} from "./curatedWalk";
import { seedN } from "./epochs";
import { groupKind } from "./groupRules";
import type { GroupRules } from "./groupRules";
import { shuffleKey } from "./orderings";
import type { Run } from "./runs";
import { slotMs, startRunAt } from "./timeline";

/** An epoch index, not a date; a constant of the format that no client may change. */
export const PASS_ORIGIN = 20_760n;

/** A curated day in a file that says 6 takes fewer items than this (the list as given), so sums stay below 2^53. */
export const PASS_ITEM_LIMIT = 1 << 24;

// `fnv1a64` of this text keeps a pass seed apart from a version 5 day seed.
export const PASS_TAG = fnv1a64(
  new TextEncoder().encode("stationbreak.curated.pass.v6"),
);

/**
 * The cycle of the pass the day is in, and the run the day starts at. `length` (`L`), `rung` (`Lr`), `periodEpochs`
 * (`P`), `pass` (`p`), `pos` and the walk's `groups` are read by the tests only.
 */
export interface PassPlan {
  readonly cycle: readonly Run[];
  readonly startRun: number;
  readonly length: bigint;
  readonly rung: bigint;
  readonly periodEpochs: bigint;
  readonly pass: bigint;
  readonly pos: bigint;
  readonly groups: readonly WalkGroup[];
}

// One group's runs, formed without the seed. `length` is the slots of the runs that fit an epoch, weight not applied;
// `series` is true for a series group (its episodes pair).
interface PassGroup {
  readonly id: CanonicalId;
  readonly items: readonly ScheduleItem[];
  readonly series: boolean;
  readonly weight: number;
  readonly runs: readonly Run[];
  readonly length: bigint;
}

/**
 * The plan of day [n], or null when the day is laid out the version 5 way: the policy is not `Passes`, or the pass is
 * 1.5 epochs or shorter. [pool] is the pool of the day after the trim window; [keeps] are the same keeps, which only the
 * period reads. [onStep] is a test seam (see `walkGroups`).
 */
export function passPlan(
  settings: SchedulerSettings,
  pool: readonly ScheduleItem[],
  n: bigint,
  groups: GroupRules,
  keeps: TitleKeeps,
  onStep: ((step: WalkStep) => void) | null = null,
): PassPlan | null {
  if (!playsPasses(settings.curatedPolicy)) return null;
  if (settings.curated === null) {
    throw new RangeError("The curated order needs its tuning");
  }
  const epochMs = epochMsOf(settings);
  const passGroups = passGroupsOf(
    settings,
    pool,
    groups,
    settings.curated.pairUpToMs,
  );
  let length = 0n;
  let rung = 0n;
  for (const group of passGroups) {
    const weight = BigInt(group.weight);
    length += weight * group.length;
    const cap = group.series ? titleCapOf(keeps, group.id) : null;
    rung += weight * (cap === null || cap < group.length ? group.length : cap);
  }
  // Passes apply when the pass is longer than 1.5 epochs.
  if (length * 2n <= 3n * epochMs) return null;

  const periods = period(rung, epochMs);
  const k = n - PASS_ORIGIN;
  const pass = floorDiv(k, periods);
  const pos = floorMod(floorMod(k, periods) * epochMs, length);
  const passSeed = seedN(settings.seed ^ PASS_TAG, pass);
  const walk = passGroups.map((group) => walkGroupOf(group, passSeed));
  const fairPassMs = settings.curatedPolicy === "PassesFair" ? length : null;
  const cycle = walkGroups(walk, settings, onStep, fairPassMs).filter(
    (run) => slotMs(settings, run) <= epochMs,
  );
  return {
    cycle,
    startRun: startRunAt(settings, cycle, pos),
    length,
    rung,
    periodEpochs: periods,
    pass,
    pos,
    groups: walk,
  };
}

/** The period `P` in epochs: `m = ceil(Lr / E)` rounded up to a multiple of a quarter of its top power of two. */
export function period(rung: bigint, epochMs: bigint): bigint {
  const m = (rung + epochMs - 1n) / epochMs;
  const top = 1n << BigInt(Math.max(m.toString(2).length - 1, 0));
  const step = top < 4n ? 1n : top / 4n;
  return ((m + step - 1n) / step) * step;
}

function passGroupsOf(
  settings: SchedulerSettings,
  pool: readonly ScheduleItem[],
  groups: GroupRules,
  pairUpToMs: bigint,
): PassGroup[] {
  const epochMs = epochMsOf(settings);
  return Array.from(membersOf(pool, groups), ([id, items]) => {
    const kind = groupKind(groups, items[0]);
    sortGroup(items, kind);
    const series = kind === "Series";
    const runs = formRuns(items, series, pairUpToMs);
    let length = 0n;
    for (const run of runs) {
      const slot = slotMs(settings, run);
      if (slot <= epochMs) length += slot;
    }
    const weight = groupWeight(items, groups);
    return { id, items, series, weight, runs, length };
  });
}

// The group's runs rotated to start at run mulHigh(key, runCount), repeated once per unit of weight.
function walkGroupOf(group: PassGroup, passSeed: bigint): WalkGroup {
  const key = shuffleKey(passSeed, group.id);
  const count = group.runs.length;
  const first = Number(mulHigh(key, BigInt(count)));
  const rotated: Run[] = [];
  for (let copy = 0; copy < group.weight; copy++) {
    for (let offset = 0; offset < count; offset++) {
      rotated.push(group.runs[(first + offset) % count]);
    }
  }
  return new WalkGroup(
    group.id,
    key,
    group.items,
    group.weight,
    group.series,
    rotated,
  );
}
