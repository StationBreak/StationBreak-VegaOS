// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { PictureLead } from "../guide/pictureLabel";
import type { BannerLabel } from "./bannerLabel";

/** What a banner says of its show, as much of it as the label needs. */
export interface Said {
  readonly channel: number;
  readonly label: BannerLabel | null;
  readonly title: string | null;
}

/**
 * What the guide's picture label says for `channel` (Fire `pictureLabelOf`): on a card, what is up next, else the channel
 * alone; in a tune, stand-in or switch, its banner's words; with a picture, "now" and what is playing. Undefined: the
 * guide's own row.
 */
export function pictureLeadOf({
  kind,
  channel,
  card,
  onItsWay,
  playing,
}: {
  readonly kind: "loading" | "card" | "playing";
  readonly channel: number | null;
  /** The card's banner. */
  readonly card: Said | null | undefined;
  /** The banner of what is on its way, until its picture. */
  readonly onItsWay: Said | null;
  /** The title of what the picture plays on `channel`; undefined when that is not known. */
  readonly playing: string | null | undefined;
}): PictureLead | undefined {
  const said = kind === "card" ? card : onItsWay;
  const own = said?.channel === channel ? said : null;
  if (kind === "card") {
    return own?.label != null
      ? { label: own.label, title: own.title }
      : { label: "now", title: null };
  }
  if (kind === "loading" && own !== null) {
    return { label: own.label ?? "now", title: own.title };
  }
  return playing === undefined ? undefined : { label: "now", title: playing };
}
