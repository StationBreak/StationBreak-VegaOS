// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { isKidChannel, recipeKeyOf } from "./kidStatus";
import {
  channelNumber,
  type ChannelSource,
  type LineupChannel,
} from "./lineup";
import { inRange } from "./lineupDefaults";
import { BAND_NUMBERS, withinLimit, type StarterCatalogView } from "./recipe";
import { StarterCatalog } from "./starterCatalog";

/** The most a kids' channel may air: the Kids band's maximum. */
export const KIDS_MAX_RATING = "PG";

/** The most a built-in channel numbered in the Teen band may air. */
export const TEEN_MAX_RATING = "TV-14";

/**
 * The rating ceiling a channel is scheduled under, which never comes from the stored lineup alone (`ChannelCeilings.kt`, #1078,
 * #1088, #1052). A leftovers channel takes the catalog's ceiling while its key is in the catalog (the stored one only counts
 * for a retired key). An unedited starter of a kid-safe recipe takes the recipe's; an edited one keeps its stored ceiling. A
 * channel whose key was ever kid-safe (`StarterCatalog.EVER_KID_SAFE_KEYS`, whatever its number or edit), and any channel
 * numbered in the Kids band, is never above PG: a ceiling that is null or higher becomes PG. A built-in channel (a starter or
 * a leftovers channel) numbered in the Family band (34 to 66) is never above PG, and in the Teen band (67 to 99) never above
 * TV-14: its band's promise holds wherever it is moved, and the grown-up hold reads that ceiling as the band's tier limit
 * (`tierLimit`). A retired recipe's channel (custom, but with a `starter:` or `leftovers:` ID) counts as built-in. A viewer's
 * own custom channel keeps its own ceiling there: no hidden filters.
 *
 * This is the reference's reader exactly. The day build reads `Ceilings` (`channelDays.ts`), which is this plus one narrowing
 * of the port (a custom channel numbered 34 to 99 is held to PG) until the floor migration is ported.
 */
export const ChannelCeilings = {
  /** The ceiling `channel` is scheduled under in `catalog`, or null for none. */
  of(channel: LineupChannel, catalog: StarterCatalogView): string | null {
    const stored = storedCeiling(channel.source, catalog);
    const cap = isPgCapped(channel) ? KIDS_MAX_RATING : youngBandCap(channel);
    return cap !== null && !withinLimit(stored, cap) ? cap : stored;
  },

  /**
   * A starter or leftovers channel, or a retired one: custom but keeping its `starter:` or `leftovers:` ID, as `isKidChannel`
   * reads it.
   */
  isBuiltIn(channel: LineupChannel): boolean {
    switch (channel.source.kind) {
      case "starter":
      case "leftovers":
        return true;
      case "custom":
        return recipeKeyOf(channel) !== null;
      case "unusable":
        return false;
    }
  },
} as const;

// The most a built-in channel numbered in the Family or Teen band may air; null for any other channel.
function youngBandCap(channel: LineupChannel): string | null {
  const number = channelNumber(channel);
  if (number === null || !ChannelCeilings.isBuiltIn(channel)) return null;
  if (inRange(BAND_NUMBERS.family, number)) return KIDS_MAX_RATING;
  if (inRange(BAND_NUMBERS.teen, number)) return TEEN_MAX_RATING;
  return null;
}

// A kid channel, or a Family channel that was kid-safe before catalog 8 (an ever-kid-safe key): held to PG always, also once
// its recipe is retired and the stored copy is custom (the key is then read from its ID, #1052).
function isPgCapped(channel: LineupChannel): boolean {
  if (isKidChannel(channel)) return true;
  const key = recipeKeyOf(channel);
  return key !== null && StarterCatalog.EVER_KID_SAFE_KEYS.has(key);
}

// The ceiling before the kids' cap: the catalog's wherever it governs, else the stored one.
function storedCeiling(
  source: ChannelSource,
  catalog: StarterCatalogView,
): string | null {
  switch (source.kind) {
    case "leftovers": {
      // The catalog's ceiling, null included, while the key is in it; the stored one only for a retired key.
      const recipe = catalog.leftovers.find((l) => l.key === source.recipeKey);
      return recipe !== undefined ? recipe.maxRating : source.maxRating;
    }
    case "starter": {
      const recipe = catalog.recipes.find((r) => r.key === source.recipeKey);
      return recipe !== undefined && recipe.maxRating !== null && !source.edited
        ? recipe.maxRating
        : source.rules.maxRating;
    }
    case "custom":
      return source.rules.maxRating;
    case "unusable":
      return null;
  }
}
