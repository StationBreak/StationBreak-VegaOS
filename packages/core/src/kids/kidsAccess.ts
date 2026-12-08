// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelNumber, type LineupChannel } from "../engine/lineup/lineup";
import { kidsLockAllows, type KidsLockState } from "./kidsLockState";

/**
 * Whether a channel numbered `number` may be tuned or described now (#403): the choke points (`tune(number)`, the play of an
 * airing) resolve the number to its channel, then the channel to its floor (`floorOf`, in the app `ChannelFloors.of(channel,
 * catalog)`), and ask `kidsLockAllows`. Never `NO_FLOOR`: a number that maps to no channel is denied, and so is one whose floor
 * cannot be worked out (`floorOf` throws, as `bandNeeded` does for a band it does not know), because a number is never allowed
 * on a guess. `offAir` allows no channel at all, as `kidsLockAllows` says. Never throws.
 */
export function kidsAllowsNumber(
  state: KidsLockState,
  channels: readonly LineupChannel[],
  number: number,
  floorOf: (channel: LineupChannel) => number,
): boolean {
  try {
    const channel = channels.find((c) => channelNumber(c) === number);
    if (channel === undefined) return false;
    return kidsLockAllows(state, number, floorOf(channel));
  } catch {
    return false;
  }
}
