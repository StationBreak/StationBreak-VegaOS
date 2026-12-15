// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { GuideModel } from "./guideModel";

// What the label along the top of the guide's picture says (Fire: feature/live PictureLabel.kt, `pictureLabelOf`, #722): the playing channel's
// number and mark, then "Now playing" and the title of what is on it; with nothing on (a slate, a break, off air) the channel's name alone.
// Fire's other leads (Tuning in, Up next, the switches) follow the live screen's state, which the guide does not carry: not ported here
// (docs/parity.md). Pure.

export interface PictureLabel {
  readonly number: number;
  readonly channelName: string;
  readonly markKey: string | null;
  readonly channelId: string;
  /** "Now playing" when there is a `title`, else null: a label has a lead exactly when it has a title. */
  readonly lead: "Now playing" | null;
  readonly title: string | null;
}

/** The label for channel `currentChannel` at `nowMs`; null when no channel is named or the guide has no such row. */
export function pictureLabelOf(
  model: GuideModel,
  currentChannel: number | null,
  nowMs: number,
): PictureLabel | null {
  if (currentChannel === null) return null;
  const row = model.rows.find((r) => r.channelNumber === currentChannel);
  if (row === undefined) return null;
  const cell = row.cells.find((c) => c.startMs <= nowMs && nowMs < c.endMs);
  const title =
    cell?.kind === "programme" &&
    cell.title !== null &&
    cell.title.trim() !== ""
      ? cell.title
      : null;
  return {
    number: row.channelNumber,
    channelName: row.channelName,
    markKey: row.markKey,
    channelId: row.channelId,
    lead: title === null ? null : "Now playing",
    title,
  };
}
