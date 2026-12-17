// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import { pickStandIns } from "@stationbreak/core/src/engine/lineup/standIn";
import type { CanonicalId } from "@stationbreak/core/src/model/types";
import type { ProgramInfo } from "../guide/guideModel";

/** One stand-in laid in a dead block: `[startMs, endMs)` of the block, playing `itemId` from its start (Fire `Airing.StandIn`). */
export interface StandInPiece {
  readonly startMs: number;
  readonly endMs: number;
  readonly itemId: string;
  readonly info: ProgramInfo;
  /** The start of the dead block this piece stands in for. */
  readonly forBlockStartMs: number;
}

/**
 * The stand-ins for the dead `block` of `day`, laid from the block's start, the last clipped to its end (Fire
 * `BuiltInScheduleSource.standIns` ~541-580). The pick is `pickStandIns` over the day's pool, never an id in `exclude`.
 * `describe` is the app's one read of the library snapshot: an item it does not name (gone from the snapshot, or with no
 * usable title) is never shown, and only the picked items are described. Fire first bars pool items gone from the library
 * with `library.currentIds`; the pool here is built from the same snapshot `describe` reads, so that gone set is empty.
 */
export function standIns(
  day: Pick<ChannelDay, "settings" | "n" | "day">,
  block: { readonly startMs: number; readonly endMs: number },
  exclude: ReadonlySet<CanonicalId>,
  describe: (itemId: string) => ProgramInfo | null,
): StandInPiece[] {
  const picked = pickStandIns(
    day.settings,
    day.n,
    day.day.pool,
    BigInt(block.startMs),
    BigInt(block.endMs - block.startMs),
    exclude,
  );
  const laid: StandInPiece[] = [];
  let cursor = block.startMs;
  for (const item of picked) {
    if (cursor >= block.endMs) break;
    const info = describe(item.id);
    if (info === null) continue;
    const endMs = Math.min(cursor + Number(item.runtimeMs), block.endMs);
    laid.push({
      startMs: cursor,
      endMs,
      itemId: item.id,
      info,
      forBlockStartMs: block.startMs,
    });
    cursor = endMs;
  }
  return laid;
}
