// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ChannelDay } from "@stationbreak/core";
import { onAirAt, type OnAir } from "./onAir";
import type { WatchSnapshot } from "./report/watchLedger";
import {
  returnTo,
  TransportMath,
  type AiringBlock,
} from "./transport/transportMath";

export type ProgramAir = Extract<OnAir, { kind: "program" }>;

/** A paused place kept while the app is away (Fire `Kept`, ADR-0021 5): in memory only. */
export interface KeptPlace<Fill = unknown> {
  /** What was being played: the programme's block, or the stand-in's piece. */
  readonly block: AiringBlock;
  /** The programme the schedule airs there (under a stand-in, the dead one). */
  readonly air: ProgramAir;
  readonly mediaMs: number;
  /** When this untended pause began. */
  readonly keptAtMs: number;
  /** A programme's watched time so far; a stand-in has none. */
  readonly watched: WatchSnapshot | null;
  readonly fill: Fill | null;
}

/**
 * What to tune and where on a return at `nowMs`, or null to join live (Fire `KeptPlace.heldAt` and `stillScheduled`):
 * the hold ran out, the schedule changed, or `returnTo` drops the place.
 */
export function keptReturn(
  days: readonly ChannelDay[],
  kept: KeptPlace,
  nowMs: number,
  holdMs: number,
): { readonly air: ProgramAir; readonly placeMs: number } | null {
  const { block } = kept;
  const held = nowMs - kept.keptAtMs;
  if (held < 0 || held > holdMs) return null;
  const place = returnTo(
    { channel: String(kept.air.channel), block, mediaMs: kept.mediaMs },
    nowMs,
  );
  if (place === null) return null;
  const now = onAirAt(days, kept.air.channel, kept.air.blockStartMs);
  if (
    now?.kind !== "program" ||
    now.channelId !== kept.air.channelId ||
    now.blockStartMs !== kept.air.blockStartMs ||
    now.blockEndMs !== kept.air.blockEndMs ||
    now.itemId !== kept.air.itemId
  ) {
    return null;
  }
  return {
    air: {
      ...now,
      itemId: block.itemId ?? now.itemId,
      blockStartMs: block.startMs,
      blockEndMs: block.endMs,
      offsetMs: TransportMath.liveMs(block, nowMs),
    },
    placeMs: place.mediaMs,
  };
}
