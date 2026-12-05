// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ChannelFloors } from "./channelFloors";
import type { LineupChannel } from "./lineup";
import { LineupDefaults, type IntRange } from "./lineupDefaults";
import { BAND_NUMBERS, type StarterCatalogView } from "./recipe";

/** The highest number a channel may have (`LineupEdits.MAX_NUMBER`). */
export const MAX_NUMBER = 999;

// Where a grown-up channel looks for a number once its own band is full.
const ANY_GROWN_UP: IntRange = {
  first: BAND_NUMBERS.general.first,
  last: MAX_NUMBER,
};

function* numbersOf(range: IntRange): Generator<number> {
  for (let n = range.first; n <= range.last; n++) yield n;
}

// The band range a channel without a number looks in first, or null.
function bandOf(
  channel: LineupChannel,
  catalog: StarterCatalogView,
): IntRange | null {
  switch (channel.source.kind) {
    case "starter": {
      const band = ChannelFloors.starterBand(channel, catalog);
      return band === null ? null : BAND_NUMBERS[band];
    }
    case "leftovers":
      return BAND_NUMBERS.general;
    case "custom":
      return LineupDefaults.CUSTOM_NUMBERS;
    case "unusable":
      return null;
  }
}

/**
 * Finding the number a channel takes when it has none (`FreeNumbers` of `LineupEdits.kt`, #1108): the one free-number rule. A
 * number is free when no channel has it as a default or an override and the catalog has not retired it.
 */
export const FreeNumbers = {
  /**
   * The lowest number free in the channel's own band, then (for a grown-up channel) anywhere from 100; a kid channel looks in
   * the Kids band only.
   */
  lowest(
    channels: readonly LineupChannel[],
    channel: LineupChannel,
    isKid: boolean,
    catalog: StarterCatalogView,
  ): number | null {
    const used = FreeNumbers.usedBy(channels);
    const own = bandOf(channel, catalog);
    const ranges: IntRange[] = isKid
      ? [BAND_NUMBERS.kids]
      : [...(own === null ? [] : [own]), ANY_GROWN_UP];
    for (const range of ranges) {
      for (const n of FreeNumbers.free(numbersOf(range), used, catalog)) {
        return n;
      }
    }
    return null;
  },

  /** The numbers `channels` hold, as a default or an override. */
  usedBy(channels: readonly LineupChannel[]): Set<number> {
    const used = new Set<number>();
    for (const c of channels) {
      if (c.defaultNumber !== null) used.add(c.defaultNumber);
      if (c.numberOverride !== null) used.add(c.numberOverride);
    }
    return used;
  },

  /** The numbers of `range` not in `used` and not retired by `catalog`, in order (lazily). */
  *free(
    range: Iterable<number>,
    used: ReadonlySet<number>,
    catalog: StarterCatalogView,
  ): Generator<number> {
    for (const n of range) {
      if (!used.has(n) && !catalog.retiredNumbers.has(n)) yield n;
    }
  },
} as const;
