import type { ChannelDay } from "@stationbreak/core";
import { channelNumber } from "@stationbreak/core";
import type { ScheduleBlock } from "@stationbreak/core";
import { markKeyOfChannel } from "../marks/markKey";

// The guide's grid as plain data: channel rows of programme cells over a time window. No React, no Vega.
// Behaviour ported from the reference's feature/guide/.../GuideModel.kt (`buildGuideModel`, `mergeContinuations`,
// `cellOf`): the window starts on a half hour, a cell that began before the window is kept whole (its true start is
// used for focus and details; `clippedStart` says the window cuts it), a programme that carries on across a broadcast
// day boundary is one cell, a slate is a cell with no title.
//
// Time: the engine speaks bigint milliseconds since the epoch. They are converted to `number` once, here, in
// `msOf`. Epoch milliseconds are far below 2^53, so the conversion is exact; the guide never does 64-bit arithmetic.

export const SLOT_MS = 30 * 60 * 1000;
/** The name of a station break cell (the reference's guide_station_break). */
export const STATION_BREAK = "Station break";
export const HOUR_MS = 60 * 60 * 1000;
export const DEFAULT_HOURS = 6;

/** What the guide shows of a programme. The caller maps its library to this; the model never sees a library. */
export interface ProgramInfo {
  readonly title: string;
  /** The series name when the item is an episode of a known series. */
  readonly seriesName: string | null;
  readonly kind: "Movie" | "Episode";
  readonly seasonNumber: number | null;
  readonly episodeNumber: number | null;
  readonly productionYear: number | null;
  readonly runtimeMs: number | null;
}

/** A programme, a slate (nothing scheduled: station ident), or a programme whose item is gone from the library. */
// "break" is a station break (rules format 5, the spread day end): drawn as a plate in the slate's style.
export type CellKind = "programme" | "slate" | "break" | "unavailable";

/**
 * One cell, half-open `[startMs, endMs)`. The times are the programme's true ones, not cut to the window;
 * `clippedStart` / `clippedEnd` say it begins before / ends after the window.
 */
export interface GuideCell {
  readonly startMs: number;
  readonly endMs: number;
  readonly clippedStart: boolean;
  readonly clippedEnd: boolean;
  readonly kind: CellKind;
  /** The display title: the series name for an episode of a known series, else the item's title. Null for non-programmes. */
  readonly title: string | null;
  readonly info: ProgramInfo | null;
  readonly itemId: string | null;
  /**
   * Set on a break only: the start of the programme its row goes on to past any breaks, for "Up next at" (null when a
   * slate or nothing follows), and that programme's title (null with it, and for an unavailable programme).
   */
  readonly upNextMs?: number | null;
  readonly upNextTitle?: string | null;
}

export interface GuideRow {
  readonly channelId: string;
  readonly channelNumber: number;
  readonly channelName: string;
  /** The key of the channel's mark (a starter or leftovers recipe key); null for a custom channel, which shows initials. */
  readonly markKey: string | null;
  readonly cells: readonly GuideCell[];
}

export interface GuideModel {
  readonly rows: readonly GuideRow[];
  /** Window start, a whole half hour. */
  readonly startMs: number;
  readonly endMs: number;
}

/** The programme the picture is playing on a channel, with its block's true start and end (Fire `PlayingAiring`). */
export interface HeldAiring {
  readonly channelId: string;
  readonly itemId: string;
  readonly blockStartMs: number;
  readonly blockEndMs: number;
}

export interface GuideInput {
  /** Each channel's day containing the window start (from `channelDays`). */
  readonly days: readonly ChannelDay[];
  /** The days that follow, matched by channel id, for a window that crosses the broadcast-day boundary. */
  readonly nextDays?: readonly ChannelDay[];
  readonly nowMs: number;
  /** Window start; default the half hour holding `nowMs`. Rounded down to a half hour. */
  readonly startMs?: number;
  /** Window length in hours; default 6, never less than 6. */
  readonly hours?: number;
  /** The programme info of a library item, or null when the item has left the library. */
  readonly describe: (itemId: string) => ProgramInfo | null;
  /** Shown as its channel's now cell until it ends: after an edit the picture plays on while the day is laid out anew. */
  readonly held?: HeldAiring | null;
}

const msOf = (value: bigint): number => Number(value);

export function floorToSlot(ms: number): number {
  return ms - (((ms % SLOT_MS) + SLOT_MS) % SLOT_MS);
}

/** The title shown for a programme: the series name for an episode of a known series (the Fire's `titleOf` and `displayTitle`), else the item's own. */
export function displayTitle(info: ProgramInfo): string {
  return info.kind === "Episode" && info.seriesName !== null
    ? info.seriesName
    : info.title;
}

// Whether `next` carries on `last`: the same item, starting where `last` ends, picking the media up where it left off
// (the reference's `continues`). A repeat restarts the item, so it is never a continuation; nor is a block after a gap.
function continues(last: ScheduleBlock, next: ScheduleBlock): boolean {
  const a = last.content;
  const b = next.content;
  return (
    a.kind === "Program" &&
    b.kind === "Program" &&
    next.startMs === last.endMs &&
    a.itemId === b.itemId &&
    b.mediaStartOffsetMs === a.mediaStartOffsetMs + (last.endMs - last.startMs)
  );
}

// `block` from `atMs` on: a programme cut short at its start joins its media where that has reached.
function startingAt(block: ScheduleBlock, atMs: bigint): ScheduleBlock {
  if (block.startMs >= atMs) return block;
  const content = block.content;
  return {
    startMs: atMs,
    endMs: block.endMs,
    content:
      content.kind === "Program"
        ? {
            ...content,
            mediaStartOffsetMs:
              content.mediaStartOffsetMs + (atMs - block.startMs),
          }
        : content,
  };
}

// The blocks with the held programme over its own time, those around it trimmed (Fire `PlayingAiring.over`). A row that
// already holds that very block is left as it is, so a programme carried across the day boundary stays one cell.
function holding(
  blocks: readonly ScheduleBlock[],
  held: HeldAiring,
): readonly ScheduleBlock[] {
  const start = BigInt(held.blockStartMs);
  const end = BigInt(held.blockEndMs);
  const same = (b: ScheduleBlock): boolean =>
    b.startMs === start &&
    b.endMs === end &&
    b.content.kind === "Program" &&
    b.content.itemId === held.itemId;
  if (blocks.some(same)) return blocks;
  return [
    ...blocks
      .filter((b) => b.startMs < start)
      .map((b) => (b.endMs > start ? { ...b, endMs: start } : b)),
    {
      startMs: start,
      endMs: end,
      content: {
        kind: "Program",
        itemId: held.itemId as never,
        mediaStartOffsetMs: 0n,
      },
    },
    ...blocks.filter((b) => b.endMs > end).map((b) => startingAt(b, end)),
  ];
}

function mergedBlocks(
  blocks: readonly ScheduleBlock[],
): readonly ScheduleBlock[] {
  const merged: ScheduleBlock[] = [];
  for (const block of blocks) {
    const last = merged[merged.length - 1];
    if (last !== undefined && continues(last, block)) {
      merged[merged.length - 1] = { ...last, endMs: block.endMs };
    } else {
      merged.push(block);
    }
  }
  return merged;
}

function cellOf(
  block: ScheduleBlock,
  startMs: number,
  endMs: number,
  describe: GuideInput["describe"],
): GuideCell {
  const start = msOf(block.startMs);
  const end = msOf(block.endMs);
  const base = {
    startMs: start,
    endMs: end,
    clippedStart: start < startMs,
    clippedEnd: end > endMs,
  };
  if (block.content.kind === "Break") {
    return {
      ...base,
      kind: "break",
      title: null,
      info: null,
      itemId: null,
    };
  }
  if (block.content.kind === "Slate") {
    return {
      ...base,
      kind: "slate",
      title: null,
      info: null,
      itemId: null,
    };
  }
  const itemId: string = block.content.itemId;
  const info = describe(itemId);
  return {
    ...base,
    kind: info === null ? "unavailable" : "programme",
    title: info === null ? null : displayTitle(info),
    info,
    itemId,
  };
}

// Each break cell with the start and title of the programme past the breaks that follow it; other cells as they are
// (the reference's withUpNext).
function withUpNext(cells: readonly GuideCell[]): GuideCell[] {
  return cells.map((cell, i) => {
    if (cell.kind !== "break") return cell;
    let next: GuideCell | undefined;
    for (let j = i + 1; j < cells.length; j++) {
      if (cells[j].kind !== "break") {
        next = cells[j];
        break;
      }
    }
    const programme =
      next !== undefined &&
      (next.kind === "programme" || next.kind === "unavailable")
        ? next
        : undefined;
    return {
      ...cell,
      upNextMs: programme?.startMs ?? null,
      upNextTitle: programme?.title ?? null,
    };
  });
}

/**
 * The grid for a window. A channel whose day is empty (`hidden` set) has no row, as the reference hides
 * empty-for-today channels from the guide (spec 17, "Decided already"). A channel with no number (on the shelf) has
 * none either. Blocks that end at or before the window start, or start at or after its end, are left out.
 */
export function buildGuideModel(input: GuideInput): GuideModel {
  const startMs = floorToSlot(input.startMs ?? input.nowMs);
  const endMs =
    startMs + Math.max(input.hours ?? DEFAULT_HOURS, DEFAULT_HOURS) * HOUR_MS;
  const later = new Map<string, ChannelDay[]>();
  for (const day of input.nextDays ?? []) {
    const list = later.get(day.channel.id.value) ?? [];
    list.push(day);
    later.set(day.channel.id.value, list);
  }
  const rows: GuideRow[] = [];
  for (const day of input.days) {
    const number = channelNumber(day.channel);
    if (number === null || day.hidden !== null) {
      continue;
    }
    const own = [day, ...(later.get(day.channel.id.value) ?? [])].flatMap(
      (d) => d.day.blocks,
    );
    const held = input.held ?? null;
    // Once the held programme has ended the schedule says what is on, as for every other channel.
    const blocks = mergedBlocks(
      held !== null &&
        held.channelId === day.channel.id.value &&
        input.nowMs < held.blockEndMs
        ? holding(own, held)
        : own,
    );
    const cells = blocks
      .filter((b) => msOf(b.endMs) > startMs && msOf(b.startMs) < endMs)
      .map((b) => cellOf(b, startMs, endMs, input.describe));
    rows.push({
      channelId: day.channel.id.value,
      channelNumber: number,
      channelName: day.name,
      markKey: markKeyOfChannel(day.channel),
      cells: withUpNext(cells),
    });
  }
  return { rows, startMs, endMs };
}
