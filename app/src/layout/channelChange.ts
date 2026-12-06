// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { KeyValueStore } from "../storage/deviceStore";

// What live TV shows while the channel changes (the Fire app's `ChannelChangeStyle`, core/ui ChannelChangeStore.kt at 94c4c413): Stan on his
// stand-by screen (the default) or the static. The stored words are Fire's own ("stan", "snow"), so a choice reads the same on either app. Vega
// has no Stan art, so its stand-by card is the "Tuning..." card until that art is supplied (and the static stands down to it if its tiles cannot
// be decoded on the device).

export type ChannelChangeStyle = "stan" | "snow";

/** The words for each style (Fire `guide_channel_change_card`, `guide_channel_change_static`). */
export const CHANNEL_CHANGE_LABELS: Readonly<
  Record<ChannelChangeStyle, string>
> = { stan: "Stand-by card", snow: "Static" };

/** Stan unless the stored value is exactly "snow": a missing or unknown value is the default (Fire `ChannelChangeStyle.decode`). */
export function decodeChannelChange(stored: string | null): ChannelChangeStyle {
  return stored === "snow" ? "snow" : "stan";
}

/** What a choice row's Select does: the next style, round again (Fire `Change.Cycle`). */
export function nextChannelChange(
  style: ChannelChangeStyle,
): ChannelChangeStyle {
  return style === "stan" ? "snow" : "stan";
}

/** The key the choice is kept under (plain, no secret; pinned in `noCustomChannels.test.ts`). */
export const CHANNEL_CHANGE_KEY = "stationbreak.channelchange.v1";

/** The viewer's style, kept in the plain key-value store (a preference, no secret, never tied to a session). */
export class ChannelChangeSetting {
  constructor(private readonly kv: KeyValueStore) {}

  /** The stored style; the stand-by card when nothing is stored, it does not read back as "snow", or the store fails. Never throws. */
  async load(): Promise<ChannelChangeStyle> {
    try {
      return decodeChannelChange(await this.kv.getItem(CHANNEL_CHANGE_KEY));
    } catch {
      return "stan";
    }
  }

  /** Stores the style; false when it could not be (the choice then applies to this run only). Never throws. */
  async save(style: ChannelChangeStyle): Promise<boolean> {
    try {
      await this.kv.setItem(CHANNEL_CHANGE_KEY, style);
      return true;
    } catch {
      return false;
    }
  }
}
