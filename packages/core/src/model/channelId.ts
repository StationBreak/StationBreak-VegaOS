// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { isBlank } from "./ids";
import { ModelError } from "./types";

/** Identifies a channel. What the value looks like is decided with the channel model (F0.7); it's never blank. */
export interface ChannelId {
  readonly idKind: "ChannelId";
  readonly value: string;
}

/** Throws [ModelError] with the Kotlin `init`'s reason when a channel ID is blank. */
export function checkChannelId(id: ChannelId): void {
  if (isBlank(id.value)) throw new ModelError("A channel ID can't be blank");
}

/** A checked [ChannelId] from its text. */
export function channelId(value: string): ChannelId {
  const id: ChannelId = { idKind: "ChannelId", value };
  checkChannelId(id);
  return id;
}
