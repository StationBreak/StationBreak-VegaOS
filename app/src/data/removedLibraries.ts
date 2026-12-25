// A library unticked in Settings leaves the air before "Saved.": today's days are repaired over the snapshot the lineup was
// built from (core `repairedDay`), so nothing is asked of the server. What was repaired is recorded (Fire `TodayRepairs`)
// and laid over the days built afterwards, a restart's and a Channels replan's included, until the day ends. Fire
// `BuiltInScheduleSource`'s selection repair. No React or Vega imports.
import {
  composedDay,
  repairedDay,
  type ChannelDay,
  type LineupChannel,
  type ScheduleBlock,
} from "@stationbreak/core";
import type { ProgramInfo } from "../guide/guideModel";
import type { LineupResult } from "./lineupSource";
import type { LiveData } from "./plan";
import { yieldNow } from "./yieldNow";

/** One channel's repaired day, for the account and the channel definition it was repaired for. */
interface RepairedChannel {
  readonly channel: string;
  readonly source: string;
  readonly n: bigint;
  readonly blocks: readonly ScheduleBlock[];
}

export interface RepairRecord {
  readonly server: string;
  readonly user: string;
  readonly days: readonly RepairedChannel[];
  /** The removed programmes still on those days, which the library no longer describes. */
  readonly info: ReadonlyMap<string, ProgramInfo>;
}

/** `run` with its days repaired for the libraries not in `ticked`, a turn between two days; `run` itself when none left. */
export async function withoutLibraries(
  run: LineupResult,
  ticked: ReadonlySet<string>,
  atMs: bigint,
): Promise<LineupResult> {
  const gone = new Set(
    run.library.snapshot.items
      .filter((entry) => !ticked.has(entry.libraryId))
      .map((entry) => entry.item.id),
  );
  if (gone.size === 0) return run;
  const days: ChannelDay[] = [];
  for (const day of run.days) {
    days.push(repairedDay(day, atMs, gone));
    await yieldNow();
  }
  return { ...run, days };
}

/** What `after` repaired of `before`, over what `previous` still holds for the other channels. */
export function recordOf(
  account: { readonly server: string; readonly user: string },
  before: LineupResult,
  after: LineupResult,
  previous: RepairRecord | null,
): RepairRecord {
  const days = new Map(
    (previous?.days ?? []).map((entry) => [entry.channel, entry]),
  );
  const info = new Map(previous?.info);
  after.days.forEach((day, i) => {
    if (day === before.days[i]) return;
    days.set(day.channel.id.value, {
      channel: day.channel.id.value,
      source: sourceOf(day.channel),
      n: day.n,
      blocks: day.day.blocks,
    });
    const stays = new Set<string>(day.pool.map((item) => item.id));
    for (const block of day.day.blocks) {
      if (block.content.kind !== "Program") continue;
      const id = block.content.itemId;
      const found = stays.has(id) ? null : before.describe(id);
      if (found !== null) info.set(id, found);
    }
  });
  return { ...account, days: [...days.values()], info };
}

/**
 * `run` with `record`'s days in place of the ones built for the same channel and day, and so for every run planned from it
 * again. A channel the viewer changed since, another day and a day of other hours are left as built. A reset drops
 * the record (`onReset`).
 */
export function repairedRun(
  run: LineupResult,
  record: RepairRecord,
  onReset: () => void,
): LineupResult {
  const byChannel = new Map(record.days.map((entry) => [entry.channel, entry]));
  const repaired = (day: ChannelDay): ChannelDay => {
    const entry = byChannel.get(day.channel.id.value);
    const { n, startMs, endMs, pool } = day.day;
    if (
      entry === undefined ||
      entry.n !== n ||
      entry.blocks[0]?.startMs !== startMs ||
      entry.blocks[entry.blocks.length - 1]?.endMs !== endMs ||
      entry.source !== sourceOf(day.channel)
    ) {
      return day;
    }
    try {
      return {
        ...day,
        hidden: null,
        day: composedDay(n, startMs, endMs, entry.blocks, pool),
      };
    } catch {
      // Blocks that do not join up: a damaged record, not a failed load.
      return day;
    }
  };
  const over = <T extends LiveData>(data: T): T => ({
    ...data,
    describe: (id: string) => data.describe(id) ?? record.info.get(id) ?? null,
    daysAt: (atMs: bigint) => data.daysAt(atMs).map(repaired),
    replanAsync: async (...args: Parameters<LiveData["replanAsync"]>) => {
      const planned = await data.replanAsync(...args);
      if (args[3] === true) {
        onReset();
        return planned;
      }
      return { ...over(planned), days: planned.days.map(repaired) };
    },
  });
  return { ...over(run), days: run.days.map(repaired) };
}

// A channel's definition as text, so a day is not laid over a channel edited since.
function sourceOf(channel: LineupChannel): string {
  return JSON.stringify(channel.source, (_key, value: unknown) =>
    typeof value === "bigint"
      ? value.toString()
      : value instanceof Set || value instanceof Map
        ? [...value]
        : value,
  );
}

export function encodeRepairs(record: RepairRecord): string {
  return JSON.stringify(
    { ...record, info: [...record.info] },
    (_key, value: unknown) =>
      typeof value === "bigint" ? { $bigint: value.toString() } : value,
  );
}

// A stored day has the shape `repairedRun` reads.
function isRepairedChannel(entry: unknown): boolean {
  const day = entry as Partial<RepairedChannel> | null;
  return (
    typeof day?.channel === "string" &&
    typeof day.source === "string" &&
    typeof day.n === "bigint" &&
    Array.isArray(day.blocks) &&
    day.blocks.every(
      (block: Partial<ScheduleBlock> | null) =>
        typeof block?.startMs === "bigint" &&
        typeof block.endMs === "bigint" &&
        typeof block.content?.kind === "string",
    )
  );
}

/** The record in `text` when it reads and is this account's, else null. */
export function decodeRepairs(
  text: string | null,
  server: string,
  user: string,
): RepairRecord | null {
  if (text === null) return null;
  try {
    const read = JSON.parse(text, (_key, value: unknown) =>
      typeof value === "object" && value !== null && "$bigint" in value
        ? BigInt((value as { $bigint: string }).$bigint)
        : value,
    ) as Omit<RepairRecord, "info"> & { info: [string, ProgramInfo][] };
    if (read.server !== server || read.user !== user) return null;
    if (!Array.isArray(read.days) || !read.days.every(isRepairedChannel)) {
      return null;
    }
    return { ...read, info: new Map(read.info) };
  } catch {
    return null;
  }
}
