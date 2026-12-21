// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type {
  Caps,
  LeftoverPolicy,
  CuratedPolicy,
  SchedulerSettings,
} from "../model/schedule";
import { TITLE_WEIGHTS_NONE, TITLE_KEEPS_NONE } from "../model/schedule";
import type { TitleKeeps, TitleWeights } from "../model/schedule";
import { FilmCollections } from "../model/types";
import {
  canonicalId,
  type CanonicalId,
  type RuntimeFilter,
  type ScheduleItem,
} from "../model/types";
import type { OrderingMode } from "../rules/vocabulary";
import type { Day } from "../scheduler/day";
import { groupRulesOf, type GroupRules } from "../scheduler/groupRules";
import { rotationTurns, shuffleKey } from "../scheduler/orderings";
import type { Run } from "../scheduler/runs";
import type { SyntheticItem, SyntheticLibrary } from "../synthetic/syntheticLibrary";

// The Kotlin scheduler tests' support files (TestItems.kt, TestSettings.kt, DayTestSupport.kt, CuratedTestSupport.kt),
// in one module. A Kotlin `Long` is a bigint and a `Seed` is a bigint.

export const MS_MINUTE = 60_000n;
export const MS_HOUR = 3_600_000n;
export const MS_DAY = 86_400_000n;

/** Created long ago, so the pool keeps the item. */
export const LONG_AGO = -1_000_000_000_000n;

/** The modes the scheduler builds so far: those of rules format version 1. */
export const SCHEDULED_MODES: readonly OrderingMode[] = [
  "shuffle",
  "chronological",
  "randomInOrder",
];

/** A canonical ID of 32 copies of the hex digit `digit`. */
export function idOf(digit: string): CanonicalId {
  return canonicalId(digit.repeat(32));
}

/** An item whose only interesting fields are its ID, runtime and the two moments the pool reads. */
export function testItem(
  id: CanonicalId,
  o: {
    runtimeMs?: bigint;
    createdAtMs?: bigint;
    deletedAtMs?: bigint | null;
    kind?: "Movie" | "Episode";
  } = {},
): ScheduleItem {
  return {
    id,
    kind: o.kind ?? "Movie",
    runtimeMs: o.runtimeMs ?? 30n * MS_MINUTE,
    createdAtMs: o.createdAtMs ?? 0n,
    deletedAtMs: o.deletedAtMs ?? null,
    premiereDate: null,
    productionYear: null,
    seriesId: null,
    seasonNumber: null,
    episodeNumber: null,
  };
}

/** The settings type has no defaults, so a test that only cares about some fields uses this. */
export function testSettings(
  o: {
    orderingMode?: OrderingMode;
    seed?: bigint;
    blockLength?: number;
    alignToGrid?: boolean;
    gridMinutes?: number;
    epochHours?: number;
    utcOffsetMinutes?: number;
    startMinuteOfDay?: number;
    graceHours?: number;
    minRuntimeMs?: bigint;
    caps?: Caps | null;
    runtimeFilter?: RuntimeFilter | null;
    repeatGapMs?: bigint;
    pairUpToMs?: bigint;
    leftover?: LeftoverPolicy;
    curatedPolicy?: CuratedPolicy;
  } = {},
): SchedulerSettings {
  const orderingMode = o.orderingMode ?? "shuffle";
  return {
    orderingMode,
    seed: o.seed ?? 1n,
    blockLength: o.blockLength ?? 1,
    alignToGrid: o.alignToGrid ?? true,
    gridMinutes: o.gridMinutes ?? 30,
    epochHours: o.epochHours ?? 24,
    utcOffsetMinutes: o.utcOffsetMinutes ?? 0,
    startMinuteOfDay: o.startMinuteOfDay ?? 360,
    graceHours: o.graceHours ?? 6,
    minRuntimeMs: o.minRuntimeMs ?? 60_000n,
    caps: o.caps ?? null,
    runtimeFilter: o.runtimeFilter ?? null,
    leftover: o.leftover ?? "Gather",
    curatedPolicy: o.curatedPolicy ?? "PerDay",
    curated:
      orderingMode === "curated"
        ? {
            repeatGapMs: o.repeatGapMs ?? 10_800_000n,
            pairUpToMs: o.pairUpToMs ?? 2_100_000n,
          }
        : null,
  };
}

/** No film belongs to a collection: the v1 tests' side input. */
export function noFilms(): FilmCollections {
  return FilmCollections.of(new Map());
}

/** The v1 tests' group rules: no film is in a collection. */
export function noGroups(): GroupRules {
  return groupRulesOf(noFilms(), TITLE_WEIGHTS_NONE);
}

/** No title has a weight above 1: the side input of every test that is not about the curated order. */
export function noWeights(): TitleWeights {
  return TITLE_WEIGHTS_NONE;
}

/** No series is trimmed. */
export function noKeeps(): TitleKeeps {
  return TITLE_KEEPS_NONE;
}

/** Rotation turns with no epoch limit that matters: the items of these tests are far shorter than a day. */
export function rotationTurnsOfADay(
  pool: readonly ScheduleItem[],
  seed: bigint,
  caps: Caps,
  groups: GroupRules,
) {
  return rotationTurns(pool, seed, caps, groups, MS_DAY);
}

/** A movie whose ID is 32 copies of `digit` and whose runtime is `minutes`. Created long ago, so the pool keeps it. */
export function movie(digit: string, minutes: number): ScheduleItem {
  return testItem(idOf(digit), {
    runtimeMs: BigInt(minutes) * MS_MINUTE,
    createdAtMs: LONG_AGO,
  });
}

/** An episode of the series `series` (a digit standing for its ID). */
export function episode(
  digit: string,
  series: string,
  season: number,
  number: number,
  minutes: number,
): ScheduleItem {
  return {
    id: idOf(digit),
    kind: "Episode",
    runtimeMs: BigInt(minutes) * MS_MINUTE,
    createdAtMs: LONG_AGO,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: null,
    seriesId: idOf(series),
    seasonNumber: season,
    episodeNumber: number,
  };
}

/**
 * A day in whole minutes since the Unix epoch, one string per block: `start-end:X`, where X is the first digit of the
 * item's ID or `slate`. Every hand-worked case in these tests starts and ends on a whole minute.
 */
export function describeDay(day: Day): string[] {
  return day.blocks.map((block) => {
    const what =
      block.content.kind === "Program"
        ? block.content.itemId.charAt(0)
        : "slate";
    if (block.startMs % MS_MINUTE !== 0n || block.endMs % MS_MINUTE !== 0n) {
      throw new Error(
        `not on a whole minute: ${JSON.stringify(block, (_k, v) => (typeof v === "bigint" ? `${v}n` : v))}`,
      );
    }
    return `${block.startMs / MS_MINUTE}-${block.endMs / MS_MINUTE}:${what}`;
  });
}

// ---- CuratedTestSupport.kt ----

/** A canonical ID made from two numbers: `high` in the first 16 hex digits, `low` in the last 16. */
export function hexIdOf(high: number, low: number): CanonicalId {
  return canonicalId(
    high.toString(16).padStart(16, "0") + low.toString(16).padStart(16, "0"),
  );
}

/** The ID of the series number `series` (1 or more). */
export function seriesIdOf(series: number): CanonicalId {
  return hexIdOf(series, 0);
}

/** The ID of film number `film`: after every series ID. */
export function filmIdOf(film: number): CanonicalId {
  return hexIdOf(0x7000_0000 + film, 0);
}

/** Episode `number` (1 or more) of the series number `series`, season 1, `minutes` long, created long ago. */
export function episodeOf(
  series: number,
  number: number,
  minutes: number,
): ScheduleItem {
  return {
    id: hexIdOf(series, number),
    kind: "Episode",
    runtimeMs: BigInt(minutes) * MS_MINUTE,
    createdAtMs: LONG_AGO,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: null,
    seriesId: seriesIdOf(series),
    seasonNumber: 1,
    episodeNumber: number,
  };
}

/** Film number `film`, `minutes` long, created long ago. */
export function filmOf(
  film: number,
  minutes: number,
  year: number | null = null,
): ScheduleItem {
  return {
    id: filmIdOf(film),
    kind: "Movie",
    runtimeMs: BigInt(minutes) * MS_MINUTE,
    createdAtMs: LONG_AGO,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: year,
    seriesId: null,
    seasonNumber: null,
    episodeNumber: null,
  };
}

/** The items of `runs`, in order. */
export function flat(runs: readonly Run[]): ScheduleItem[] {
  return runs.flatMap((r) => r.items);
}

/** Seeds from 1 up whose key for `group` gives the queue start `start` in a queue of `size`. */
export function seedStartingAt(
  group: CanonicalId,
  size: number,
  start: number,
): bigint {
  let seed = 1n;
  while (Number(shuffleKey(seed, group) % BigInt(size)) !== start) seed++;
  return seed;
}

// ---- SyntheticSchedule.kt ----

/**
 * The movies and episodes of a generated library as scheduler items (music videos and plain videos are not scheduled).
 * `runtimeOf` chooses each runtime in milliseconds, so a test can make programs shorter and the day longer in blocks.
 * A runtime of 0 (the library has no running time for about one item in fifty) is left out of the pool.
 */
export function syntheticScheduleItems(
  library: SyntheticLibrary,
  runtimeOf: (item: SyntheticItem) => bigint,
): ScheduleItem[] {
  return [...library.items()]
    .filter((it) => it.kind === "Movie" || it.kind === "Episode")
    .map((media) => {
      const episode = media.kind === "Episode";
      return {
        id: canonicalId(media.id),
        kind: episode ? "Episode" : "Movie",
        runtimeMs: runtimeOf(media),
        createdAtMs: media.createdAtMs,
        deletedAtMs: null,
        premiereDate: null,
        productionYear: media.productionYear,
        seriesId: media.seriesId === null ? null : canonicalId(media.seriesId),
        seasonNumber: media.seasonNumber,
        episodeNumber: media.episodeNumber,
      };
    });
}

/** The library's own runtime in milliseconds, or 0 when it has none. */
export function runtimeMsOrZero(item: SyntheticItem): bigint {
  return item.runtimeMs ?? 0n;
}

/** A runtime of 1 to 91 seconds taken from the library's own, so a 24-hour day holds about two thousand programs. */
export function shortRuntimeMs(item: SyntheticItem): bigint {
  return 1_000n + (runtimeMsOrZero(item) % 90_000n);
}
