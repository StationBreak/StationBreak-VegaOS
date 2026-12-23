// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelDay } from "../engine/lineup/channelDays";
import { MAX_WEIGHT } from "../model/schedule";
import { scheduleItemGroupId, type CanonicalId } from "../model/types";

// Ported from the reference's `HoldingsTally.kt` and `ChannelHoldings.kt` (Fire v1.0.0, #757): what a channel holds in
// its broadcast day, as the guide's channel box and the properties sheet both read it. A title is a show (all its
// episodes) or a film.

/** How many titles a line names. */
const LISTED = 6;
const MS_PER_HOUR = 3_600_000n;

export interface ChannelHoldings {
  /** Everything the channel airs that day, to the nearest hour and never less than one. */
  readonly hours: number;
  /** The whole days of `hours`, or null under two. */
  readonly days: number | null;
  readonly titleCount: number;
  /** True for "Home to:" (titles that live here), false for "Mostly:" (those with the most hours). */
  readonly homeTo: boolean;
  /** Up to six names: anchors first for "Home to:", else most hours first. Empty when the names cannot be read. */
  readonly names: readonly string[];
  /** The "+ N more": homes beyond those named, or titles beyond them. */
  readonly more: number;
  /** When the day ends and this must be read again. */
  readonly validUntilMs: bigint;
}

interface Title {
  readonly id: CanonicalId;
  readonly ms: bigint;
  readonly anchor: boolean;
  readonly home: boolean;
}

const byHours = (a: Title, b: Title) =>
  a.ms !== b.ms ? (a.ms > b.ms ? -1 : 1) : a.id < b.id ? -1 : 1;

/**
 * What `day` holds, its titles named by `titleNames` (asked once, for the titles the lists could show); null for a day
 * that is hidden or airs nothing. A lookup that fails costs the names, not the counts.
 */
export async function channelHoldingsOf(
  day: ChannelDay,
  titleNames: (
    ids: ReadonlySet<CanonicalId>,
  ) => Promise<ReadonlyMap<CanonicalId, string>>,
): Promise<ChannelHoldings | null> {
  if (day.hidden !== null || day.pool.length === 0) return null;
  const held = new Map<CanonicalId, bigint>();
  let total = 0n;
  for (const item of day.pool) {
    const id = scheduleItemGroupId(item);
    held.set(id, (held.get(id) ?? 0n) + item.runtimeMs);
    total += item.runtimeMs;
  }
  const titles: Title[] = [...held].map(([id, ms]) => {
    const home = day.homed.has(id);
    // A title is an anchor when it is a home of the top weight.
    const anchor = home && day.weights.byTitle.get(id) === MAX_WEIGHT;
    return { id, ms, anchor, home };
  });
  const homes = titles
    .filter((t) => t.home)
    .sort((a, b) => Number(b.anchor) - Number(a.anchor) || byHours(a, b));
  const top = [...titles].sort(byHours);
  // Twice what is listed, so that a title with no name is passed over for the next.
  const asked = LISTED * 2;
  let named: ReadonlyMap<CanonicalId, string>;
  try {
    named = await titleNames(
      new Set(
        [...homes.slice(0, asked), ...top.slice(0, asked)].map((t) => t.id),
      ),
    );
  } catch {
    named = new Map();
  }
  const homeTo = homes.length > 0;
  const names = (homeTo ? homes : top)
    .flatMap((t) => named.get(t.id) ?? [])
    .slice(0, LISTED);
  const hours = Math.max(Number((total + MS_PER_HOUR / 2n) / MS_PER_HOUR), 1);
  const days = Math.floor(hours / 24);
  return {
    hours,
    days: days >= 2 ? days : null,
    titleCount: titles.length,
    homeTo,
    names,
    more: Math.max((homeTo ? homes.length : titles.length) - names.length, 0),
    validUntilMs: day.epochEndMs,
  };
}
