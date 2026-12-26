// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// What a copied channel keeps that the builder has no picker for, in Fire's words (`keptText`, `keptFromText`).

import {
  shownSeriesCap,
  showsCaps,
  type ChannelDraft,
  type KeptItem,
} from "@stationbreak/core";
import { displayText } from "../data/titles";

/**
 * The kept items still in force, as core's `keptInForce` (which its entry does not export; keptSettings.test.ts holds
 * the two to the same answer), said with what it does export.
 */
export function keptShown(draft: ChannelDraft): readonly KeptItem[] {
  const uncapped = shownSeriesCap(draft) === null;
  return draft.kept.filter((item) => {
    switch (item.kind) {
      case "order":
        return draft.order === null;
      case "noCaps":
        return uncapped;
      case "epochHours":
        // Gone once the rules written carry caps.
        return !showsCaps(draft) || uncapped;
      default:
        return true;
    }
  });
}

const KEPT_ORDER = {
  chronological: "Order: by air date",
  randomInOrder: "Order: shows in turn, in order",
  curated: "Order: programmed",
} as const;

export function keptText(item: KeptItem): string {
  switch (item.kind) {
    case "order":
      return KEPT_ORDER[item.mode];
    case "years":
      return `Years ${item.from} to ${item.to}, as a source`;
    case "studioSource":
      return `Studio ${displayText(item.name) ?? "not named here"}, as a source`;
    case "studioExclusion":
      return `Studio ${displayText(item.name) ?? "not named here"}, left out`;
    case "blockLength":
      return `${item.n} in a row`;
    case "noCaps":
      return "No limit on episodes in a row";
    case "epochHours":
      return `Day cut into ${item.hours}-hour blocks`;
    case "backToBackOff":
      return "Back to back is off";
    case "filler":
      return "Filler";
    case "otherSettings":
      return "Other settings";
  }
}

/** The line over them: the built-in channel they came from, where it is known. */
export const keptFromText = (from?: string | null): string =>
  from === undefined || from === null
    ? "Kept from the channel this was copied from"
    : `Kept from ${from}`;
