import type { LineupChannel } from "@stationbreak/core/src/engine/lineup/lineup";

/**
 * The key of a channel's mark: the recipe key of a starter or leftovers channel (the reference's `recipeKey` on its
 * channel summary, feature/guide GuideModel.kt and feature/channels ChannelsRows.kt). A custom channel, and one the app
 * cannot read, has none and shows initials.
 */
export function markKeyOfChannel(channel: LineupChannel): string | null {
  const source = channel.source;
  return source.kind === "starter" || source.kind === "leftovers"
    ? source.recipeKey
    : null;
}
