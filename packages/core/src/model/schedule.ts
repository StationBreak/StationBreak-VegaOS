// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `schedule/SchedulerSettings.kt`, `schedule/ScheduleBlock.kt`, `schedule/PlayLimits.kt` (the `Caps` of
 * `ordering.caps` only: `RuntimeFilter` already lives in `./types`), `schedule/TitleKeeps.kt` and
 * `schedule/TitleWeights.kt`.
 *
 * A Kotlin `data class` is a `readonly` interface here, and its `init { require(...) }` block is a `checkX` function
 * that throws a [ModelError] with the same reason string. A Kotlin computed property or companion function is a pure
 * function taking the object. A Kotlin `Long` is a `bigint`, an `Int` a `number`.
 *
 * `OrderingMode` is the Kotlin `core:model` enum that this codebase's TypeScript translation keeps with the rules
 * vocabulary (`../rules/vocabulary`); it is imported, never redefined.
 */

import type { OrderingMode } from "../rules/vocabulary";
import { ModelError, runtimeFilterAdmits } from "./types";
import type { CanonicalId, RuntimeFilter, ScheduleItemKind } from "./types";

const MS_PER_MINUTE = 60_000n;
const MS_PER_HOUR = 3_600_000n;

const MINUTES_PER_DAY = 1440;
const MIN_BLOCK_LENGTH = 1;
const MAX_BLOCK_LENGTH = 100;
const MIN_OFFSET = -720;
const MAX_OFFSET = 840;
const OFFSET_STEP = 15;
const MAX_GRACE_HOURS = 48;
const MAX_EPOCH_HOURS = 24;
const MIN_RUNTIME_MS = 1_000n;
const MAX_RUNTIME_MS = 3_600_000n;

/** The longest epoch the format allows, in milliseconds (24 h). */
export const MAX_EPOCH_MS: bigint = BigInt(MAX_EPOCH_HOURS) * MS_PER_HOUR;

/** The largest grace window the format allows, in milliseconds (48 h). */
export const MAX_GRACE_MS: bigint = BigInt(MAX_GRACE_HOURS) * MS_PER_HOUR;

const GRID_MINUTES: ReadonlySet<number> = new Set([15, 30, 60]);
const EPOCH_HOURS: ReadonlySet<number> = new Set([1, 2, 3, 4, 6, 8, 12, 24]);

const MIN_CAP = 1;
const MAX_CAP = 10;

/** A Kotlin `require(...)`: throws [ModelError] with the `init` block's reason. */
function ensure(condition: boolean, reason: string): void {
  if (!condition) {
    throw new ModelError(reason);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// schedule/PlayLimits.kt: Caps (RuntimeFilter is in ./types)
// ---------------------------------------------------------------------------------------------------------------

/**
 * How many of one show's episodes, or one collection's films, may play in a row (docs/rules-format.md,
 * `ordering.caps`), as numbers. Both are 1 to 10. The defaults of the optional rules fields live only in `core:rules`.
 */
export interface Caps {
  readonly series: number;
  readonly film: number;
}

/** Throws [ModelError] with the reason the Kotlin `init` would give when a cap is outside 1 to 10. */
export function checkCaps(caps: Caps): void {
  ensure(
    caps.series >= MIN_CAP && caps.series <= MAX_CAP,
    "A series cap is 1 to 10",
  );
  ensure(caps.film >= MIN_CAP && caps.film <= MAX_CAP, "A film cap is 1 to 10");
}

// ---------------------------------------------------------------------------------------------------------------
// schedule/SchedulerSettings.kt: CuratedTuning
// ---------------------------------------------------------------------------------------------------------------

const MIN_PAIR_UP_MS = 60_000n;

/**
 * The two tunables of `curated` in milliseconds (`ordering.repeatGapMinutes` and `ordering.pairUpToMinutes`):
 * [repeatGapMs] is the shortest time before a title or franchise airs again (0 to 24 h), [pairUpToMs] the longest
 * episode paired with the next (1 minute to 24 h). No defaults here either: they live in `core:rules`.
 */
export interface CuratedTuning {
  readonly repeatGapMs: bigint;
  readonly pairUpToMs: bigint;
}

/** Throws [ModelError] with the reason the Kotlin `init` would give when a tunable is out of its range. */
export function checkCuratedTuning(tuning: CuratedTuning): void {
  ensure(
    tuning.repeatGapMs >= 0n && tuning.repeatGapMs <= MAX_EPOCH_MS,
    "The repeat gap is 0 to 1440 minutes",
  );
  ensure(
    tuning.pairUpToMs >= MIN_PAIR_UP_MS && tuning.pairUpToMs <= MAX_EPOCH_MS,
    "The pair-up length is 1 to 1440 minutes",
  );
}

// ---------------------------------------------------------------------------------------------------------------
// schedule/SchedulerSettings.kt: SchedulerSettings
// ---------------------------------------------------------------------------------------------------------------

/**
 * What the scheduler needs from a channel's rules (docs/rules-format.md, "Timing"), in numbers.
 *
 * **There are no defaults here, on purpose.** The defaults of the optional rules fields live only in `core:rules`,
 * so the two cannot drift apart. Whoever builds this type spells out every field, and [checkSchedulerSettings]
 * validates it:
 * - [gridMinutes] is 15, 30 or 60, and [startMinuteOfDay] is a multiple of it (so the day starts on a grid mark);
 * - [epochHours] is one of 1, 2, 3, 4, 6, 8, 12 or 24;
 * - [utcOffsetMinutes] is -720 to 840 and a multiple of 15;
 * - [graceHours] is 0 to 48;
 * - [blockLength] is 1 to 100;
 * - [minRuntimeMs] is 1,000 to 3,600,000 (one second to one hour);
 * - [orderingMode] `rotation` needs [caps], and [caps] need a 24-hour epoch.
 *
 * `minRuntimeMs` is the shortest runtime that counts as a program (`timing.minRuntimeSeconds` in ms): the pool
 * leaves out anything shorter, so a day holds at most `epochMs / minRuntimeMs` programs. `caps` are the
 * play-in-a-row caps, or null when none are in force (the mode ignores them). `runtimeFilter` is the
 * `filters.runtime` window, or null: an item outside it does not air. `curated` is the tunables of the `curated`
 * order, set exactly when [orderingMode] is `curated`. `leftover` is where the time left at the end of a broadcast
 * day goes ([LeftoverPolicy]): `Spread` for rules that say `formatVersion` 5 or more, `Gather` otherwise.
 * `startMinuteOfDay` is when the broadcast day starts: minutes after midnight on the channel's clock, 0..1439.
 */
export interface SchedulerSettings {
  readonly orderingMode: OrderingMode;
  readonly seed: bigint;
  readonly blockLength: number;
  readonly alignToGrid: boolean;
  readonly gridMinutes: number;
  readonly epochHours: number;
  readonly utcOffsetMinutes: number;
  readonly startMinuteOfDay: number;
  readonly graceHours: number;
  readonly minRuntimeMs: bigint;
  readonly caps: Caps | null;
  readonly runtimeFilter: RuntimeFilter | null;
  readonly curated: CuratedTuning | null;
  readonly leftover: LeftoverPolicy;
  /** Absent means `PerDay`, so the settings of a channel below format 6 are unchanged. */
  readonly curatedPolicy?: CuratedPolicy;
}

/**
 * How a `curated` channel's days are made (reference docs/adr/0034-curated-passes-format-6.md). `PerDay`: each day is
 * its own walk from the day's seed (rules `formatVersion` 3 to 5). `Passes`: the channel plays passes of its pool, a
 * pure function of the epoch index (rules `formatVersion` 6), when the pass is longer than 1.5 epochs; a shorter pool
 * keeps the per-day walk. `PassesFair`: the same passes with the fair walk (rules `formatVersion` 7, reference
 * docs/adr/0035-curated-fair-walk-format-7.md).
 */
export type CuratedPolicy = "PerDay" | "Passes" | "PassesFair";

/** True for the policies that play passes, whichever walk. */
export function playsPasses(policy: CuratedPolicy | undefined): boolean {
  return policy === "Passes" || policy === "PassesFair";
}

/** Throws [ModelError] with the reason the Kotlin `init` would give, when a field is not one settings may hold. */
export function checkSchedulerSettings(settings: SchedulerSettings): void {
  ensure(
    settings.blockLength >= MIN_BLOCK_LENGTH &&
      settings.blockLength <= MAX_BLOCK_LENGTH,
    "A run is 1 to 100 items",
  );
  ensure(
    GRID_MINUTES.has(settings.gridMinutes),
    "The grid is 15, 30 or 60 minutes",
  );
  ensure(
    EPOCH_HOURS.has(settings.epochHours),
    "An epoch length must divide 24",
  );
  ensure(
    settings.utcOffsetMinutes >= MIN_OFFSET &&
      settings.utcOffsetMinutes <= MAX_OFFSET,
    "The offset is -720 to 840 minutes",
  );
  ensure(
    settings.utcOffsetMinutes % OFFSET_STEP === 0,
    "The offset is a multiple of 15 minutes",
  );
  ensure(
    settings.startMinuteOfDay >= 0 &&
      settings.startMinuteOfDay < MINUTES_PER_DAY,
    "The start is inside the day",
  );
  ensure(
    settings.startMinuteOfDay % settings.gridMinutes === 0,
    "The start must be on the grid",
  );
  ensure(
    settings.graceHours >= 0 && settings.graceHours <= MAX_GRACE_HOURS,
    "Grace is 0 to 48 hours",
  );
  ensure(
    settings.minRuntimeMs >= MIN_RUNTIME_MS &&
      settings.minRuntimeMs <= MAX_RUNTIME_MS,
    "The minimum runtime is 1 second to 1 hour",
  );
  ensure(
    (settings.orderingMode === "curated") === (settings.curated !== null),
    "The curated tuning is given exactly with the curated order",
  );
  ensure(
    !playsPasses(settings.curatedPolicy) || settings.orderingMode === "curated",
    "Passes are for the curated order",
  );
  ensure(
    settings.orderingMode !== "rotation" || settings.caps !== null,
    "Rotation needs caps",
  );
  ensure(
    settings.caps === null || settings.epochHours === MAX_EPOCH_HOURS,
    "Caps need a 24-hour epoch",
  );
}

/**
 * Where the time a broadcast day cannot fill with programmes goes.
 * - [Gather]: all of it at the end of the day, before the next day starts (rules `formatVersion` 1 to 4).
 * - [Spread]: spread through the day as station breaks between programmes (rules `formatVersion` 5, the spread day
 *   end).
 */
export type LeftoverPolicy = "Gather" | "Spread";

/** The grid spacing in milliseconds. */
export function gridMs(settings: SchedulerSettings): bigint {
  return BigInt(settings.gridMinutes) * MS_PER_MINUTE;
}

/** The epoch length in milliseconds. */
export function epochMs(settings: SchedulerSettings): bigint {
  return BigInt(settings.epochHours) * MS_PER_HOUR;
}

/** The fixed UTC offset in milliseconds, east positive. */
export function offsetMs(settings: SchedulerSettings): bigint {
  return BigInt(settings.utcOffsetMinutes) * MS_PER_MINUTE;
}

/** The start of the broadcast day, in milliseconds after midnight on the channel's own clock. */
export function startMs(settings: SchedulerSettings): bigint {
  return BigInt(settings.startMinuteOfDay) * MS_PER_MINUTE;
}

/** The grace window G in milliseconds. */
export function graceMs(settings: SchedulerSettings): bigint {
  return BigInt(settings.graceHours) * MS_PER_HOUR;
}

/**
 * True when a program of `runtimeMs` and `kind` can air: `minRuntimeMs <= runtimeMs <= epochMs`, and inside the
 * runtime filter when there is one. A shorter item is not a program, and a longer one can never play without running
 * over its epoch. The one place this rule is written.
 */
export function isAirable(
  settings: SchedulerSettings,
  runtimeMs: bigint,
  kind: ScheduleItemKind,
): boolean {
  const inFilter =
    settings.runtimeFilter === null ||
    runtimeFilterAdmits(settings.runtimeFilter, runtimeMs, kind);
  return (
    runtimeMs >= settings.minRuntimeMs &&
    runtimeMs <= epochMs(settings) &&
    inFilter
  );
}

// ---------------------------------------------------------------------------------------------------------------
// schedule/ScheduleBlock.kt
// ---------------------------------------------------------------------------------------------------------------

/**
 * An item as a block's content. `mediaStartOffsetMs` is where in the media the block starts playing. It is always 0
 * in version 1, because no program is ever joined part-way through at the start of a block.
 */
export interface ProgramContent {
  readonly kind: "Program";
  readonly itemId: CanonicalId;
  readonly mediaStartOffsetMs: bigint;
}

/** A gap with no program. F3.1's filler will replace it. */
export interface SlateContent {
  readonly kind: "Slate";
}

/** Leftover time spread as a station break; rules-format v5. */
export interface BreakContent {
  readonly kind: "Break";
}

/**
 * What a [ScheduleBlock] holds: an item, a station-ID slate for time nothing else fills, or a station break.
 */
export type ScheduleContent = ProgramContent | SlateContent | BreakContent;

/** Throws [ModelError] with the reason the Kotlin `init` would give when the media offset is negative. */
export function checkProgramContent(content: ProgramContent): void {
  ensure(content.mediaStartOffsetMs >= 0n, "A media offset is not negative");
}

/** A [ProgramContent], with the Kotlin default offset of 0. */
export function programContent(
  itemId: CanonicalId,
  mediaStartOffsetMs: bigint = 0n,
): ProgramContent {
  return { kind: "Program", itemId, mediaStartOffsetMs };
}

/** The one station-ID slate (`ScheduleContent.Slate`). */
export const SLATE: SlateContent = { kind: "Slate" };

/** The one station break (`ScheduleContent.Break`). */
export const BREAK: BreakContent = { kind: "Break" };

/**
 * One entry of a day's lineup, half-open: it covers `[startMs, endMs)`, so a time exactly on an edge belongs to the
 * later block. A zero-length block is never built. Times are milliseconds since 1970-01-01T00:00:00Z.
 */
export interface ScheduleBlock {
  readonly startMs: bigint;
  readonly endMs: bigint;
  readonly content: ScheduleContent;
}

/** Throws [ModelError] with the reason the Kotlin `init` would give when the block is not longer than zero. */
export function checkScheduleBlock(block: ScheduleBlock): void {
  ensure(block.endMs > block.startMs, "A block is longer than zero");
}

/** The block's length in milliseconds (`ScheduleBlock.lengthMs`). */
export function scheduleBlockLengthMs(block: ScheduleBlock): bigint {
  return block.endMs - block.startMs;
}

/** True when `t` is in `[startMs, endMs)`. */
export function scheduleBlockContains(
  block: ScheduleBlock,
  t: bigint,
): boolean {
  return t >= block.startMs && t < block.endMs;
}

// ---------------------------------------------------------------------------------------------------------------
// schedule/TitleKeeps.kt
// ---------------------------------------------------------------------------------------------------------------

// The natural order of two canonical IDs: code unit by code unit, as Kotlin's `String.compareTo`.
function compareIds(a: CanonicalId, b: CanonicalId): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * How much of a series a day keeps (docs/rules-format.md, "The pool of an epoch", the trim window): a map from a
 * series ID to a cap in whole milliseconds, 1 or more. The scheduler turns the cap into a count of episodes from the
 * pool of the day and keeps a window of that many, so the count can change as the pool does. A side input to the day
 * build, never in the rules file; a series that is not in the map is kept whole.
 */
export interface TitleKeeps {
  readonly byTitle: ReadonlyMap<CanonicalId, bigint>;
}

/** Every series is kept whole. */
export const TITLE_KEEPS_NONE: TitleKeeps = { byTitle: new Map() };

/** Throws [ModelError] naming the title when a cap is below 1. */
export function titleKeepsOf(
  map: ReadonlyMap<CanonicalId, bigint>,
): TitleKeeps {
  for (const [title, cap] of map) {
    ensure(cap >= 1n, `The cap of ${title} is 1 ms or more, got ${cap}`);
  }
  return { byTitle: new Map(map) };
}

/** The cap of `title` in milliseconds, or null when the title is kept whole. */
export function titleCapOf(
  keeps: TitleKeeps,
  title: CanonicalId,
): bigint | null {
  const cap = keeps.byTitle.get(title);
  return cap === undefined ? null : cap;
}

/** True when no series has a cap. */
export function titleKeepsIsEmpty(keeps: TitleKeeps): boolean {
  return keeps.byTitle.size === 0;
}

/** The (title, cap) pairs ascending by title ID, whatever order the map was built in. */
export function titleKeepsEntries(
  keeps: TitleKeeps,
): readonly (readonly [CanonicalId, bigint])[] {
  const pairs = [...keeps.byTitle.entries()].sort((a, b) =>
    compareIds(a[0], b[0]),
  );
  return pairs.map(([title, cap]) => [title, cap] as const);
}

// ---------------------------------------------------------------------------------------------------------------
// schedule/TitleWeights.kt
// ---------------------------------------------------------------------------------------------------------------

/** The smallest weight a title may have. */
export const MIN_WEIGHT = 1;

/** The largest weight a title may have. */
export const MAX_WEIGHT = 3;

/**
 * How often a title comes round in the `curated` order (docs/rules-format.md, "curated"): a side input to the day
 * build, never in the rules file. A weight is 1 to 3; a title that is not in the map has weight 1, and so does every
 * title when a rules file is read on its own.
 */
export interface TitleWeights {
  readonly byTitle: ReadonlyMap<CanonicalId, number>;
}

/** Every title has weight 1. */
export const TITLE_WEIGHTS_NONE: TitleWeights = { byTitle: new Map() };

/** Throws [ModelError] naming the title when a weight is outside 1 to 3. */
export function titleWeightsOf(
  map: ReadonlyMap<CanonicalId, number>,
): TitleWeights {
  for (const [title, weight] of map) {
    ensure(
      weight >= MIN_WEIGHT && weight <= MAX_WEIGHT,
      `The weight of ${title} is 1 to 3, got ${weight}`,
    );
  }
  return { byTitle: new Map(map) };
}

/**
 * The weight of `title` (a series ID, or the ID of a film or a series-less episode): 1 when it is absent.
 */
export function titleWeightOf(
  weights: TitleWeights,
  title: CanonicalId,
): number {
  const weight = weights.byTitle.get(title);
  return weight === undefined ? 1 : weight;
}

/** True when every title has weight 1. */
export function titleWeightsIsEmpty(weights: TitleWeights): boolean {
  return weights.byTitle.size === 0;
}

/** The (title, weight) pairs ascending by title ID, whatever order the map was built in. */
export function titleWeightsEntries(
  weights: TitleWeights,
): readonly (readonly [CanonicalId, number])[] {
  const pairs = [...weights.byTitle.entries()].sort((a, b) =>
    compareIds(a[0], b[0]),
  );
  return pairs.map(([title, weight]) => [title, weight] as const);
}
