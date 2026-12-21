// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `SchedulerSettingsFromRules.kt`: the scheduler's numbers for a channel, built from its rules with the
 * rules-format defaults applied (`effective…`), so the defaults are written once, in `core:rules`.
 */

import {
  checkSchedulerSettings,
  isAirable,
  playsPasses,
} from "../model/schedule";
import type {
  Caps,
  CuratedPolicy,
  CuratedTuning,
  LeftoverPolicy,
  SchedulerSettings,
} from "../model/schedule";
import { checkRuntimeFilter, ModelError } from "../model/types";
import type { RuntimeFilter, ScheduleItem } from "../model/types";
import {
  NO_EXTRAS,
  effectiveAlignToGrid,
  effectiveBlockLength,
  effectiveCaps,
  effectiveEpochHours,
  effectiveFilm,
  effectiveGraceHours,
  effectiveGridMinutes,
  effectiveMinRuntimeSeconds,
  effectivePairUpToMinutes,
  effectiveRepeatGapMinutes,
  effectiveSeries,
  effectiveStart,
  filtersHasAnyRuntime,
  orderingMode,
  spreadsDayEnd,
} from "../rules/types";
import type { ChannelRules, Filters, Ordering, Timing } from "../rules/types";
import { RulesTypeError, type OrderingMode } from "../rules/vocabulary";
import { CURATED_ACROSS_DAYS } from "../rules/curatedAcrossDays";
import { FAIR_WALK } from "../rules/fairWalk";

const MS_PER_SECOND = 1_000n;
const MS_PER_MINUTE = 60_000n;
const MINUTES_PER_HOUR = 60;

/**
 * The scheduler's numbers for a channel: its ordering, seed and timing with the rules-format defaults applied
 * (`effective…`), so the defaults are written once, in `core:rules`. The caps are the caps in force
 * (`ChannelRules.effectiveCaps`: `rotation`, or a `shuffle` that has them), and the runtime filter is in milliseconds.
 */
export function schedulerSettingsFromRules(
  rules: ChannelRules,
): SchedulerSettings {
  const mode = orderingMode(rules);
  // Rules with no `ordering` object take the tunables' defaults from core:rules too (only `curated` reads them).
  const tunables: Ordering = rules.ordering ?? {
    mode,
    caps: null,
    repeatGapMinutes: null,
    pairUpToMinutes: null,
    extras: NO_EXTRAS,
  };
  const curated: CuratedTuning | null =
    mode === "curated"
      ? {
          repeatGapMs:
            BigInt(effectiveRepeatGapMinutes(tunables)) * MS_PER_MINUTE,
          pairUpToMs:
            BigInt(effectivePairUpToMinutes(tunables)) * MS_PER_MINUTE,
        }
      : null;
  const caps = effectiveCaps(rules);
  const filters = rules.filters;
  return settingsOf(
    mode,
    rules.seed,
    rules.timing,
    caps === null
      ? null
      : { series: effectiveSeries(caps), film: effectiveFilm(caps) },
    filters === null ? null : runtimeFilterOf(filters),
    curated,
    // The day end is `Spread` for rules that spread it (a file that says 5 or more) and `Gather` otherwise.
    spreadsDayEnd(rules) ? "Spread" : "Gather",
    curated === null ? "PerDay" : curatedPolicyOf(rules.formatVersion),
  );
}

// A `curated` file that says 6 plays passes, one that says 7 the same with the fair walk; below, each day is its own walk.
function curatedPolicyOf(formatVersion: number): CuratedPolicy {
  if (formatVersion >= FAIR_WALK.FORMAT_VERSION) return "PassesFair";
  return formatVersion >= CURATED_ACROSS_DAYS.FORMAT_VERSION
    ? "Passes"
    : "PerDay";
}

/** The `filters.runtime` window in milliseconds, or null when the rules set none (general or per kind). */
function runtimeFilterOf(filters: Filters): RuntimeFilter | null {
  if (!filtersHasAnyRuntime(filters)) {
    return null;
  }
  const filter: RuntimeFilter = {
    minMs: minutesToMs(filters.minRuntimeMinutes),
    maxMs: minutesToMs(filters.maxRuntimeMinutes),
    episodeMinMs: minutesToMs(filters.episodeMinRuntimeMinutes),
    episodeMaxMs: minutesToMs(filters.episodeMaxRuntimeMinutes),
    movieMinMs: minutesToMs(filters.movieMinRuntimeMinutes),
    movieMaxMs: minutesToMs(filters.movieMaxRuntimeMinutes),
  };
  checkRuntimeFilter(filter);
  return filter;
}

/** A bound of `filters.runtime` in minutes as milliseconds, or null when the rules leave it open. */
function minutesToMs(minutes: number | null): bigint | null {
  return minutes === null ? null : BigInt(minutes) * MS_PER_MINUTE;
}

/** The scheduler's settings, field for field, with the timing defaults applied and the result checked. */
export function settingsOf(
  mode: OrderingMode,
  seed: bigint,
  timing: Timing,
  caps: Caps | null,
  runtimeFilter: RuntimeFilter | null,
  curated: CuratedTuning | null,
  leftover: LeftoverPolicy,
  curatedPolicy: CuratedPolicy = "PerDay",
): SchedulerSettings {
  const settings: SchedulerSettings = {
    orderingMode: mode,
    seed,
    blockLength: effectiveBlockLength(timing),
    alignToGrid: effectiveAlignToGrid(timing),
    gridMinutes: effectiveGridMinutes(timing),
    epochHours: effectiveEpochHours(timing),
    utcOffsetMinutes: timing.broadcastDay.utcOffsetMinutes,
    startMinuteOfDay: minuteOfDay(effectiveStart(timing.broadcastDay)),
    graceHours: effectiveGraceHours(timing),
    minRuntimeMs: BigInt(effectiveMinRuntimeSeconds(timing)) * MS_PER_SECOND,
    caps,
    runtimeFilter,
    leftover,
    curated,
    ...(playsPasses(curatedPolicy) ? { curatedPolicy } : {}),
  };
  checkSchedulerSettings(settings);
  return settings;
}

// The start is "HH:MM", already checked by BroadcastDay.
function minuteOfDay(start: string): number {
  const parts = start.split(":");
  return Number(parts[0]) * MINUTES_PER_HOUR + Number(parts[1]);
}

/** The total runtime of the `items` that can air under `settings` (`isAirable`). */
export function airableRuntimeMs(
  items: readonly ScheduleItem[],
  settings: SchedulerSettings,
): bigint {
  let total = 0n;
  for (const item of items) {
    if (isAirable(settings, item.runtimeMs, item.kind)) {
      total += item.runtimeMs;
    }
  }
  return total;
}

/** What the Kotlin `catch (_: IllegalArgumentException)` catches: a `require` of the model, the rules or the scheduler. */
export function isSettingsRefusal(error: unknown): boolean {
  return (
    error instanceof ModelError ||
    error instanceof RulesTypeError ||
    error instanceof RangeError
  );
}
