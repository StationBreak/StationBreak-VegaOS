// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelNumber, type LineupChannel } from "../engine/lineup/lineup";
import { kidsLockAllows, type KidsLockState } from "./kidsLockState";

/**
 * Whether `channel` may be tuned, described or shown now (#403): the channel actually picked is asked, with its own floor
 * (`floorOf`, in the app `ChannelFloors.of`), through `kidsLockAllows`; never `NO_FLOOR`. A channel that is not there
 * (`undefined`: the id maps to no channel) is denied, and so is one whose floor cannot be worked out (`floorOf` throws, as
 * `bandNeeded` does for a band it does not know), because a channel is never allowed on a guess. `offAir` allows no channel at
 * all, as `kidsLockAllows` says. Never throws.
 */
export function kidsAllowsChannel(
  state: KidsLockState,
  channel: LineupChannel | undefined,
  floorOf: (channel: LineupChannel) => number,
): boolean {
  try {
    if (channel === undefined) return false;
    return kidsLockAllows(state, channelNumber(channel), floorOf(channel));
  } catch {
    return false;
  }
}

/**
 * Whether the lock is doing anything now: the rows and screens that could undo or sidestep it (Libraries, Update library, Sign out, the
 * Channels screen) are switched off while it is. Fails closed like `kidsLockAllows`: only a real `null` (no lock) or a real boolean `false`
 * for `enabled` with no `offAir` is inactive; a damaged state counts as active.
 */
export function kidsLockActive(state: KidsLockState | null): boolean {
  if (state === null) return false;
  if (typeof state !== "object") return true;
  if (state.offAir !== undefined && state.offAir !== false) return true;
  return state.enabled !== false;
}
