import type { ServerResult } from "@stationbreak/core";
import type { EngineRun } from "../runEngine";
import type { LiveData } from "./plan";

// The one seam between where a library comes from and what the screens show. A source loads a library, plans the lineup
// and builds today's channel days, and gives back the same result whichever source it is. No React or Vega imports.

export type SourceKind = "synthetic" | "server";

/** How far a load is, as counts only: never a title, a name or an id. */
export interface LoadProgress {
  readonly phase: "libraries" | "items" | "series" | "collections" | "planning";
  readonly libraries: number;
  readonly items: number;
  /**
   * How many items the chosen libraries held, as far as the server has said (it says each library's total with its first page): so
   * it grows as the next library starts. Null when a library's answer gave none. Counts only.
   */
  readonly itemsTotal: number | null;
  readonly series: number;
  readonly collections: number;
}

/** What a load found, as counts only. Safe to show and to report. */
export interface LoadCounts {
  readonly libraries: number;
  /** A selection was stored and none of its libraries is on the server any more: nothing was loaded (the screen says so). */
  readonly selectionEmpty: boolean;
  /** How many libraries the server listed (before a stored selection narrowed them): 0 is a server with none. */
  readonly listedLibraries: number;
  /** Items the server sent (movies, episodes and any other video kind). */
  readonly fetched: number;
  /** Items the snapshot holds: movies and episodes with a runtime and a creation time. */
  readonly items: number;
  readonly series: number;
  readonly collections: number;
  readonly collectionsSynced: boolean;
  /** Items left out, by reason. Reason names are fixed words. */
  readonly dropped: Readonly<Record<string, number>>;
}

/**
 * Whether a load built nothing for want of libraries: `noneListed` (the server lists none, whatever was asked) or
 * `selectionGone` (a stored selection with none of its libraries left); null for a load that built a lineup. The one place the
 * two count fields are read together, so a caller cannot remember one and forget the other.
 */
export function nothingBuilt(
  counts: Pick<LoadCounts, "selectionEmpty" | "listedLibraries">,
): "noneListed" | "selectionGone" | null {
  if (counts.listedLibraries === 0) return "noneListed";
  return counts.selectionEmpty ? "selectionGone" : null;
}

export interface LoadArgs {
  readonly nowMs: bigint;
  /** The device's standard (not daylight-saving) offset from UTC, in minutes. */
  readonly offsetMinutes: number;
  /** A monotonic clock in milliseconds (`performance.now`); injected so tests can fake it. */
  readonly clock: () => number;
  readonly onProgress?: (progress: LoadProgress) => void;
  /**
   * Asked before every request a source sends and after every answer. False means the load was walked away from
   * (sign-out, Back, unmount): the source sends nothing more, drops the session it holds and fails. Omitted means
   * always current.
   */
  readonly isCurrent?: () => boolean;
  /**
   * True for a load the viewer is not waiting on (the refresh behind a launch from stored data): its paced work idles between
   * slices (`backgroundYield`) so the thread monitor is answered (#462). Omitted: a load the viewer waits on.
   */
  readonly background?: boolean;
}

/**
 * What the guide and live screens consume: `lineup` and `days` (the planned lineup and today's channel days),
 * `channels` (the rows of the channel list), the counts and timings, and [LiveData]: `describe` (titles, for the screen
 * only: never a log, an error or the report) and `daysAt` (the days for a later moment, for when the planned day ends). It is an `EngineRun`, so the debug report takes it as it is.
 */
export interface LineupResult extends EngineRun, LiveData {
  readonly source: SourceKind;
  /** The moment the days were built for, in milliseconds since the Unix epoch. */
  readonly nowMs: bigint;
  readonly counts: LoadCounts;
}

export interface LineupSource {
  readonly kind: SourceKind;
  /** A failure is a typed server error with no address, header or token in it; the synthetic source never fails. */
  load(args: LoadArgs): Promise<ServerResult<LineupResult>>;
  /**
   * The lineup built from what the device kept of an earlier start, with no request to the server (Fire's `LineupService` loads the
   * stored lineup before it refreshes): null when there is no stored lineup and library for this account and choice (or none that
   * reads), and then a launch loads as a first run does. Never rejects. Only a source that keeps things has it.
   */
  loadStored?(args: LoadArgs): Promise<LineupResult | null>;
  /**
   * Work that waits until the screen of the last load is up (the library kept for the next start is written here, not before the
   * guide shows). Stops when `isLive` turns false. Never rejects.
   */
  afterShown?(isLive: () => boolean): Promise<void>;
}
