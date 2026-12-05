// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ChannelCeilings } from "./channelCeilings";
import { ChannelFloors } from "./channelFloors";
import { FreeNumbers, MAX_NUMBER } from "./freeNumbers";
import { channelNumber, copyLineupChannel, type LineupChannel } from "./lineup";
import { LineupDefaults } from "./lineupDefaults";
import { movedNotice, type MovedNoticeEntry } from "./movedNotice";
import { BAND_NUMBERS, type StarterCatalogView } from "./recipe";

/** The channels after the move and what it moved. */
export interface FloorMigrationResult {
  readonly channels: readonly LineupChannel[];
  readonly notices: readonly MovedNoticeEntry[];
}

/**
 * Brings a stored lineup in line with the band floors (`ChannelFloors`, `FloorMigration.kt`, #1097), once, moving a channel
 * only up.
 *
 * The viewer's own custom channel below its floor moves to the first free number from the floor in its own band (Family or
 * Teen), else the first free one in `LineupDefaults.CUSTOM_NUMBERS`: an Adult channel goes straight there, never into a
 * built-in General slot. A built-in channel (a starter, a leftovers channel, or a retired one kept as custom) carrying a
 * number below its band's floor (a viewer's number from before the rule, #1078) goes back to its default number; when another
 * channel holds that, to the first free number at or above the floor in its own band, else, for one kept as custom because its
 * recipe is retired, 600-899. Its band cap no longer applies there, so what it airs changes: it airs as its recipe says, in its
 * own band. When none of that is free, any free number from the floor up to `MAX_NUMBER`, so no channel stays below its floor
 * (one that still finds none stays where it is, and its number stays held). Nothing is deleted, and nothing lands on a number
 * another channel holds, a built-in offender's default, a catalog recipe or leftovers channel has as its number, or the catalog
 * retired; the one exception is a built-in returning to its own default, which may be a retired number. Idempotent: once
 * moved, no offender remains, so a second run changes nothing and notes nothing. It runs on every refresh, so a lineup
 * written by a build before the rule is brought in line the first time this one plans it. Each move is noted
 * (`MovedNotice`) with the day it was made. A channel in `waiting` (IDs of those `CatalogRenumbering` will move when the
 * newer catalog is taken, #1115) is left alone: its floor is the new catalog's, its number the old one's, and a number picked
 * in between would stay as the viewer's own and keep it off the catalog's number.
 */
export const FloorMigration = {
  apply(
    channels: readonly LineupChannel[],
    catalog: StarterCatalogView,
    day: bigint,
    waiting: ReadonlySet<string> = new Set(),
  ): FloorMigrationResult {
    const offenders = channels
      .filter((c) => !waiting.has(c.id.value) && isBelowFloor(c, catalog))
      // The viewer's own channels first: they never take a built-in's default (reserved below), so what they leave is free
      // for a built-in to return to.
      .sort(
        (a, b) =>
          Number(ChannelCeilings.isBuiltIn(a)) -
            Number(ChannelCeilings.isBuiltIn(b)) ||
          (channelNumber(a) as number) - (channelNumber(b) as number) ||
          compareText(a.id.value, b.id.value),
      );
    if (offenders.length === 0) return { channels, notices: [] };
    const leaving = new Set(offenders.map((c) => c.id.value));
    // What nothing may take: the channels that stay, each number a moved channel lands on, and an offender's own number until
    // it has moved (one that cannot move stays on it).
    const stays = FreeNumbers.usedBy(
      channels.filter((c) => !leaving.has(c.id.value)),
    );
    const landed = new Set<number>();
    const sitting: number[] = offenders.flatMap((c) => {
      const n = channelNumber(c);
      return n === null ? [] : [n];
    });
    // A built-in offender's default is its own to return to: no other channel takes it first.
    const defaults = offenders
      .filter((c) => ChannelCeilings.isBuiltIn(c))
      .flatMap((c) => (c.defaultNumber === null ? [] : [c.defaultNumber]));
    const reserved = new Set<number>([
      ...catalog.recipes.map((r) => r.number),
      ...catalog.leftovers.map((l) => l.number),
      ...defaults,
    ]);
    const moved = new Map<string, LineupChannel>();
    const notices: MovedNoticeEntry[] = [];
    for (const channel of offenders) {
      const held = new Set<number>([...stays, ...landed, ...sitting]);
      const number = target(channel, catalog, held, reserved);
      if (number === null) continue;
      landed.add(number);
      const from = channelNumber(channel) as number;
      const at = sitting.indexOf(from);
      if (at >= 0) sitting.splice(at, 1);
      moved.set(channel.id.value, withNumber(channel, number));
      notices.push(movedNotice(channel.id, from, number, day));
    }
    return {
      channels: channels.map((c) => moved.get(c.id.value) ?? c),
      notices,
    };
  },
} as const;

// Code-unit order, as Kotlin's `String.compareTo`.
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

// The number `channel` moves to, or null when none is free: `held` is what a channel holds or sits on, `reserved` what the
// catalog and the built-in offenders' defaults keep. A built-in may return to its default when `held` does not have it,
// whoever else is still on it.
function target(
  channel: LineupChannel,
  catalog: StarterCatalogView,
  held: ReadonlySet<number>,
  reserved: ReadonlySet<number>,
): number | null {
  const floor = ChannelFloors.of(channel, catalog);
  const builtIn = ChannelCeilings.isBuiltIn(channel);
  const taken = new Set<number>([...held, ...reserved]);
  const back =
    channel.defaultNumber !== null &&
    builtIn &&
    channel.defaultNumber >= floor &&
    !held.has(channel.defaultNumber)
      ? channel.defaultNumber
      : null;
  if (back !== null) return back;
  const band = ChannelFloors.needs(channel, catalog);
  const own = builtIn
    ? BAND_NUMBERS[ChannelFloors.starterBand(channel, catalog) ?? band]
    : BAND_NUMBERS[band];
  const retired = channel.source.kind === "custom";
  const inBand = firstFree(
    range(own.first, own.last).filter(
      (n) => n >= floor && (builtIn || band !== "general"),
    ),
    taken,
    catalog,
  );
  if (inBand !== null) return inBand;
  const custom = firstFree(
    !builtIn || retired
      ? range(
          LineupDefaults.CUSTOM_NUMBERS.first,
          LineupDefaults.CUSTOM_NUMBERS.last,
        )
      : [],
    taken,
    catalog,
  );
  if (custom !== null) return custom;
  return firstFree(range(floor, MAX_NUMBER), taken, catalog);
}

function range(first: number, last: number): number[] {
  return Array.from(
    { length: Math.max(0, last - first + 1) },
    (_, i) => first + i,
  );
}

// A channel numbered below its floor: the viewer's own custom, or a built-in kept below its band.
function isBelowFloor(
  channel: LineupChannel,
  catalog: StarterCatalogView,
): boolean {
  const number = channelNumber(channel);
  if (number === null) return false;
  return (
    channel.source.kind !== "unusable" &&
    number < ChannelFloors.of(channel, catalog)
  );
}

function firstFree(
  numbers: Iterable<number>,
  taken: ReadonlySet<number>,
  catalog: StarterCatalogView,
): number | null {
  for (const n of FreeNumbers.free(numbers, taken, catalog)) return n;
  return null;
}

// The number is the channel's override when it has one, else its default; a built-in back on its default drops it.
function withNumber(channel: LineupChannel, number: number): LineupChannel {
  const own = !ChannelCeilings.isBuiltIn(channel);
  if (own && channel.numberOverride === null) {
    return copyLineupChannel(channel, { defaultNumber: number });
  }
  if (number === channel.defaultNumber) {
    return copyLineupChannel(channel, { numberOverride: null });
  }
  return copyLineupChannel(channel, { numberOverride: number });
}
