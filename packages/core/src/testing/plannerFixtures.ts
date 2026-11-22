// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type {
  CollectionNames,
  RuleCollection,
  RuleSnapshot,
} from "../model/types";
import {
  createLineup,
  copyLineupChannel,
  LineupIds,
  type ChannelSourceStarter,
  type Lineup,
  type LineupChannel,
} from "../engine/lineup/lineup";
import {
  LineupPlanner,
  type PlanOptions,
} from "../engine/lineup/lineupPlanner";
import type { StarterCatalogView } from "../engine/lineup/recipe";
import { NO_NAMES, SERVER, USER } from "./catalogFixtures";
import { idOf, movie, snapshot } from "./snapshots";

// The planner half of TestCatalog.kt (a test file in the reference): the library, the planner call and the lineup
// helpers every planner test reads. The catalog half is in `catalogFixtures`.

/** Each fixture item runs 30 minutes, so this many items make exactly the qualifying 12 hours. */
export const QUALIFYING_ITEMS = 24;

/** A day, and the hour the broadcast day starts at (06:00, offset 0), for tests that pick a boundary. */
export const DAY_MS = 86_400_000n;
export const DAY_START_MS = 6n * 3_600_000n;

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

/** The first broadcast-day start (06:00 at `offsetMinutes`) after `t`. */
export function nextDayStart(t: bigint, offsetMinutes = 0): bigint {
  const offsetMs = BigInt(offsetMinutes) * 60_000n;
  return (
    (floorDiv(t + offsetMs - DAY_START_MS, DAY_MS) + 1n) * DAY_MS +
    DAY_START_MS -
    offsetMs
  );
}

// Days since 1970-01-01 of a civil date (Howard Hinnant's days-from-civil), written out here so a test does not lean on
// the code it checks.
export function epochDay(year: number, month: number, day: number): bigint {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy =
    Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return BigInt(era * 146_097 + doe - 719_468);
}

/** When the broadcast day of the civil date starts: 06:00 local, at a standard `offset` minutes from UTC. */
export function dayStartOf(
  year: number,
  month: number,
  day: number,
  offset = 0,
): bigint {
  return (
    epochDay(year, month, day) * DAY_MS +
    DAY_START_MS -
    BigInt(offset) * 60_000n
  );
}

export interface LibraryOfOptions {
  readonly collectionsSynced?: boolean;
  readonly collections?: readonly RuleCollection[];
  readonly alsoKids?: ReadonlySet<string>;
}

/**
 * A library holding, for each genre in `fills`, that many 30-minute G-rated movies of that genre, in canonical-ID
 * order. `collections` are added as they are.
 */
export function libraryOf(
  fills: ReadonlyMap<string, number>,
  options: LibraryOfOptions = {},
): RuleSnapshot {
  const alsoKids = options.alsoKids ?? new Set(["tots"]);
  let next = 0x10000;
  const entries = [...fills.entries()].sort((a, b) =>
    a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0,
  );
  const items = entries.flatMap(([genre, count]) => {
    const genres = alsoKids.has(genre) ? [genre, "Kids"] : [genre];
    return Array.from({ length: count }, () =>
      movie(idOf(next++), { rating: "G", genres }),
    );
  });
  return snapshot({
    items,
    collections: options.collections ?? [],
    collectionsSynced: options.collectionsSynced ?? true,
  });
}

export interface PlanOfOptions extends PlanOptions {
  readonly nowMs?: bigint;
  readonly offset?: number;
  readonly names?: CollectionNames;
  readonly boundaryMs?: bigint;
}

/** Runs the planner with the fixture server and user. */
export function planOf(
  current: Lineup | null,
  snap: RuleSnapshot,
  catalog: StarterCatalogView,
  options: PlanOfOptions = {},
): Lineup {
  const nowMs = options.nowMs ?? 1_000n;
  const offset = options.offset ?? 0;
  const boundaryMs =
    options.boundaryMs ??
    nextDayStart(nowMs, current?.utcOffsetMinutes ?? offset);
  return LineupPlanner.plan(
    current,
    SERVER,
    USER,
    offset,
    snap,
    options.names ?? NO_NAMES,
    nowMs,
    boundaryMs,
    { ...options, catalog },
  );
}

/** The channel of the starter or leftovers recipe `key` (the Kotlin `first` throws when there is none). */
export function channelOf(lineup: Lineup, key: string): LineupChannel {
  const starter = LineupIds.starter(key).value;
  const leftovers = LineupIds.leftovers(key).value;
  const found = lineup.channels.find(
    (c) => c.id.value === starter || c.id.value === leftovers,
  );
  if (found === undefined) {
    throw new Error("Collection contains no element matching the predicate.");
  }
  return found;
}

/** The recipe keys of the switched-on channels. */
export function onKeys(lineup: Lineup): Set<string> {
  return new Set(
    lineup.channels
      .filter((c) => c.state === "on")
      .map((c) => c.id.value.slice(c.id.value.indexOf(":") + 1)),
  );
}

/** `lineup` with `change` applied to the channel of `key`. */
export function withChannel(
  lineup: Lineup,
  key: string,
  change: (channel: LineupChannel) => LineupChannel,
): Lineup {
  const target = channelOf(lineup, key);
  return createLineup({
    ...lineup,
    channels: lineup.channels.map((c) => (c === target ? change(c) : c)),
  });
}

/** The starter source of `channel`. */
export function starterOf(channel: LineupChannel): ChannelSourceStarter {
  if (channel.source.kind !== "starter") {
    throw new Error("The channel is not a starter");
  }
  return channel.source;
}

/** The Kotlin `LineupChannel.copy`: `channel` with `changes`, checked again. */
export const copyChannel = copyLineupChannel;
