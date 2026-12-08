// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { isAdultMarked } from "../../rules/adultMark";
import { tierLimit } from "../grownUpHold";
import type { RatingTier } from "../ratingTier";
import { ChannelCeilings } from "./channelCeilings";
import { isAfterHoursStarter, isKidChannel } from "./kidStatus";
import type { LineupChannel } from "./lineup";
import {
  BAND_NUMBERS,
  bandOf,
  isYoungBand,
  type Band,
  type StarterCatalogView,
} from "./recipe";

/**
 * The lowest number a channel may have (`ChannelFloors.kt`, #1097): no Adult channel below 100, no Teen channel below 67, no
 * Family channel below 34. A channel may always move up a band, never down.
 *
 * What a channel airs sets it: a kid channel (`isKidChannel`) 1; a viewer's own custom channel by its own ceiling
 * (`ChannelCeilings.of` through `tierLimit`: PG or less 34, TV-14 or less 67, anything else, none included, 100), and an After
 * Hours copy (adult-marked) 100; a built-in channel (a starter, a leftovers channel, or a retired one kept as custom) the floor
 * of its default number's band, and After Hours 100. A built-in channel's content is capped by `ChannelCeilings` already.
 *
 * This is the classification only. The number paths (`LineupEdits`' `BelowBand` refusal) and the stored move
 * (`FloorMigration`) belong to the planner and edits port, and read it from here.
 */
export const ChannelFloors = {
  /** The lowest band whose numbers `channel` may use in `catalog`: Kids, Family, Teen or General. */
  needs(
    channel: LineupChannel,
    catalog: StarterCatalogView,
    ceilingOf?: (channel: LineupChannel) => string | null,
  ): Band {
    // Adult stays adult wherever it is numbered, a kid-band number included.
    if (isAfterHoursStarter(channel) || isAdultCopy(channel)) return "general";
    if (isKidChannel(channel)) return "kids";
    if (ChannelCeilings.isBuiltIn(channel))
      return builtInNeeds(channel, catalog);
    if (channel.source.kind === "custom") {
      // A viewer's own channel by its own ceiling, none included (that is Adult).
      // `ceilingOf`: the ceiling the channel is really scheduled under (`Ceilings.of`, which holds an old lineup's custom channels in the
      // young bands to PG); absent, the catalog's own.
      return bandOfTier(
        tierLimit(
          ceilingOf !== undefined
            ? ceilingOf(channel)
            : ChannelCeilings.of(channel, catalog),
        ),
      );
    }
    return "general";
  },

  /** The lowest number `channel` may have in `catalog`. */
  of(
    channel: LineupChannel,
    catalog: StarterCatalogView,
    ceilingOf?: (channel: LineupChannel) => string | null,
  ): number {
    return BAND_NUMBERS[ChannelFloors.needs(channel, catalog, ceilingOf)].first;
  },

  /** The band of the catalog recipe of a starter channel, null for any other or a retired one. */
  starterBand(
    channel: LineupChannel,
    catalog: StarterCatalogView,
  ): Band | null {
    const source = channel.source;
    if (source.kind !== "starter") return null;
    return (
      catalog.recipes.find((r) => r.key === source.recipeKey)?.band ?? null
    );
  },
} as const;

// The catalog's band of the recipe (a starter, as `FreeNumbers` places it) or leftovers channel, so a channel with no default
// number still has its band; a retired one falls back to its default number, then General.
function builtInNeeds(
  channel: LineupChannel,
  catalog: StarterCatalogView,
): Band {
  const source = channel.source;
  const number =
    source.kind === "leftovers"
      ? (catalog.leftovers.find((l) => l.key === source.recipeKey)?.number ??
        null)
      : null;
  const starter = ChannelFloors.starterBand(channel, catalog);
  const band =
    (starter !== null && isYoungBand(starter) ? starter : null) ??
    (number !== null ? bandOfDefault(number) : null);
  return (
    band ??
    (channel.defaultNumber !== null
      ? bandOfDefault(channel.defaultNumber)
      : "general")
  );
}

// A custom channel marked adult (a copy of After Hours, #984).
function isAdultCopy(channel: LineupChannel): boolean {
  return (
    channel.source.kind === "custom" && isAdultMarked(channel.source.rules)
  );
}

function bandOfTier(tier: RatingTier): Band {
  switch (tier) {
    case "family":
      return "family";
    case "teen":
      return "teen";
    default:
      return "general";
  }
}

// The young band a default number is in, else General (every band from 100 up shares the floor 100).
function bandOfDefault(number: number): Band {
  const band = bandOf(number);
  return band !== null && isYoungBand(band) ? band : "general";
}
