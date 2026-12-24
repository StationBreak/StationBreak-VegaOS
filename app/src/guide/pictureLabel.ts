// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { LABEL_WORDS, type BannerLabel } from "../live/bannerLabel";
import type { GuideModel } from "./guideModel";

// What the label along the top of the guide's picture says (Fire: feature/live PictureLabel.kt, `pictureLabelOf`, #722): the playing channel's
// number and mark, then "Now playing" and the title of what is on it; with nothing on (a slate, a break, off air) the channel's name alone.
// Fire's other leads (Tuning in, Up next, the switches) follow the live screen's state, which passes them as a `PictureLead`. Pure.

/**
 * What the live screen says of its picture, as Fire's `pictureLabelOf`. While the picture plays, pass "now" with the playing banner's
 * title, whatever the banner's own label says (Fire `Watching`), so a stand-in is named. In a tune or on a card pass the banner's label.
 */
export interface PictureLead {
  readonly label: BannerLabel;
  /** The title the lead stands before; null or blank for the channel's name alone. */
  readonly title: string | null;
}

export interface PictureLabel {
  readonly number: number;
  readonly channelName: string;
  readonly markKey: string | null;
  readonly channelId: string;
  /** There when there is a `title`, else null: a label has a lead exactly when it has a title. */
  readonly lead: string | null;
  readonly title: string | null;
}

/**
 * The label for channel `currentChannel` at `nowMs`; null when no channel is named or the guide has no such row. With no
 * `said`, the picture is playing and the guide's own row names what is on.
 */
export function pictureLabelOf(
  model: GuideModel,
  currentChannel: number | null,
  nowMs: number,
  said?: PictureLead,
): PictureLabel | null {
  if (currentChannel === null) return null;
  const row = model.rows.find((r) => r.channelNumber === currentChannel);
  if (row === undefined) return null;
  const cell = row.cells.find((c) => c.startMs <= nowMs && nowMs < c.endMs);
  const rowTitle = cell?.kind === "programme" ? cell.title : null;
  const on = said === undefined ? rowTitle : said.title;
  const title = on !== null && on.trim() !== "" ? on : null;
  return {
    number: row.channelNumber,
    channelName: row.channelName,
    markKey: row.markKey,
    channelId: row.channelId,
    lead:
      title === null
        ? null
        : said === undefined || said.label === "now"
          ? "Now playing"
          : LABEL_WORDS[said.label],
    title,
  };
}
