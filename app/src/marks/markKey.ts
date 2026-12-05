import type { LineupChannel } from "@stationbreak/core/src/engine/lineup/lineup";

/**
 * The key of a channel's mark: the recipe key of a starter or leftovers channel (the reference's `recipeKey` on its
 * channel summary, feature/guide GuideModel.kt and feature/channels ChannelsRows.kt). A custom channel, and one the app
 * cannot read, has none and shows initials. A channel with no source at all also gives null rather than throwing.
 *
 * This is the first named accessor for "a starter or leftovers source, so its recipeKey, else null"; the core has no
 * such function yet (kidStatus.ts and others match the source kinds inline).
 */
export function markKeyOfChannel(channel: LineupChannel): string | null {
  const source = channel.source as LineupChannel["source"] | undefined;
  return source?.kind === "starter" || source?.kind === "leftovers"
    ? source.recipeKey
    : null;
}
