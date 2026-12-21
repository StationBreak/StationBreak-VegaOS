// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ItemDetails, MediaSummary } from "@stationbreak/core";

// The outlined tags in the details panel's row (Fire `PanelTags.kt` at v1.0.0, #723), apart from React so they can be tested without a
// renderer. A fact the server did not give is left out, never guessed; an item with no facts has no tags.

/** One tag: plain text, or a score with its label ("Critics" in the quiet colour, then "68%"). */
export type PanelTag =
  | { readonly kind: "plain"; readonly text: string }
  | { readonly kind: "score"; readonly label: string; readonly value: string };

/** The size of a picture, in the words a viewer knows it by. */
export type ResolutionClass = "SD" | "HD" | "4K";

// By either side, because a wide film is letterboxed into a short frame: a 1920 by 800 picture is HD and a 3840 by 1600 one is 4K.
const UHD_WIDTH = 3_000;
const UHD_HEIGHT = 2_000;
const HD_WIDTH = 1_200;
const HD_HEIGHT = 700;

/** The class of a picture; null when the server gave no size. */
export function resolutionOf(media: MediaSummary): ResolutionClass | null {
  const width = media.videoWidth ?? 0;
  const height = media.videoHeight ?? 0;
  if (width === 0 && height === 0) return null;
  if (width >= UHD_WIDTH || height >= UHD_HEIGHT) return "4K";
  if (width >= HD_WIDTH || height >= HD_HEIGHT) return "HD";
  return "SD";
}

/** The layout name of `channels`: Mono, Stereo, 5.1 or 7.1 (six and eight channels); any other count has no name, so no tag. */
export function audioLayoutOf(channels: number): string | null {
  switch (channels) {
    case 1:
      return "Mono";
    case 2:
      return "Stereo";
    case 6:
      return "5.1";
    case 8:
      return "7.1";
    default:
      return null;
  }
}

/**
 * The tags for `item`, in this order and each only when known: the parental rating, the resolution class, the audio layout, "CC" when any
 * subtitle track exists, the critics' score and the audience's (one decimal).
 */
export function panelTagsOf(item: ItemDetails): PanelTag[] {
  const tags: PanelTag[] = [];
  const plain = (text: string | null) => {
    if (text !== null) tags.push({ kind: "plain", text });
  };
  plain(item.officialRating);
  if (item.media !== null) {
    plain(resolutionOf(item.media));
    plain(
      item.media.audioChannels === null
        ? null
        : audioLayoutOf(item.media.audioChannels),
    );
    if (item.media.hasSubtitles) plain("CC");
  }
  if (item.criticRating !== null) {
    tags.push({
      kind: "score",
      label: "Critics",
      value: `${item.criticRating}%`,
    });
  }
  if (item.communityRating !== null) {
    tags.push({
      kind: "score",
      label: "Audience",
      value: item.communityRating.toFixed(1),
    });
  }
  return tags;
}

/** The text of a tag as it is read out and as its width is measured. */
export const tagText = (tag: PanelTag): string =>
  tag.kind === "plain" ? tag.text : `${tag.label} ${tag.value}`;

/**
 * How many tags fit a row of `room` px, in order (Fire `TagRow`): as many as fit with `gap` between, the rest left out whole; the first that
 * does not fit and every tag after it are out.
 */
export function tagsThatFit(
  widths: readonly number[],
  gap: number,
  room: number,
): number {
  let x = 0;
  for (let i = 0; i < widths.length; i++) {
    if (x + widths[i] > room) return i;
    x += widths[i] + gap;
  }
  return widths.length;
}
