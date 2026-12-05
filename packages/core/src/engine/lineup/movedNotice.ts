// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../model/channelId";

/**
 * A channel `FloorMigration` moved from `from` to `to` on epoch day `day` (#1097), kept in the lineup until the viewer has
 * dismissed the note about it, or for `MovedNotice.KEEP_DAYS` days: a notice never keeps the lineup file at the version that
 * holds it for good. The epoch day is a Kotlin `Long`, a bigint here.
 */
export interface MovedNoticeEntry {
  readonly id: ChannelId;
  readonly from: number;
  readonly to: number;
  readonly day: bigint;
}

export function movedNotice(
  id: ChannelId,
  from: number,
  to: number,
  day: bigint,
): MovedNoticeEntry {
  return { id, from, to, day };
}

const DAY_MS = 86_400_000n;

function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b !== 0n && a < 0n !== b < 0n ? q - 1n : q;
}

export const MovedNotice = {
  /** How many days a notice is kept when the viewer does not see the guide with Family Mode off. */
  KEEP_DAYS: 60n,

  /** The epoch day (UTC) of `ms`: what the planner's own clock says is today. */
  dayOf(ms: bigint): bigint {
    return floorDiv(ms, DAY_MS);
  },

  /**
   * `notices` still to be told on `today`: of a channel in `ids` (channel ID texts), at most `KEEP_DAYS` days old. A notice
   * dated after `today` (a clock that was set ahead, or a file edited by hand) was made today: it is returned with `today` as
   * its day, so it still ends `KEEP_DAYS` days on.
   */
  live(
    notices: readonly MovedNoticeEntry[],
    ids: ReadonlySet<string>,
    today: bigint,
  ): MovedNoticeEntry[] {
    return notices
      .filter(
        (n) => ids.has(n.id.value) && n.day >= today - MovedNotice.KEEP_DAYS,
      )
      .map((n) => ({ ...n, day: n.day < today ? n.day : today }));
  },
} as const;
