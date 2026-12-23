// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Editing a channel of the viewer's own (#90), through the core's builder. Sources and filters are kept as they are.

import {
  deleteChannel,
  openChannel,
  reshuffleChannel,
  saveChannel,
  type BuildPlan,
  type ChannelDraft,
  type ChannelId,
  type Lineup,
} from "@stationbreak/core";
import { PRO_ENTITLED } from "../kids/proGate";

/** What the edit and name steps say while a change is stored. */
export const SAVING = "Saving…";

/** The draft of the viewer's channel `id`; null when this app cannot edit it. */
export function draftEdit(lineup: Lineup, id: ChannelId): ChannelDraft | null {
  const opened = openChannel({
    lineup,
    id,
    copy: false,
    pro: PRO_ENTITLED,
    // An edit keeps the stored seed, and source names are not part of the rules.
    seed: 0n,
    labelOf: (source) => source.key,
  });
  return opened.kind === "opened" ? opened.draft : null;
}

/** The edit that saves `draft` over channel `id`. */
export function savePlan(
  lineup: Lineup,
  id: ChannelId,
  draft: ChannelDraft,
): BuildPlan {
  return saveChannel(lineup, id, draft, PRO_ENTITLED);
}

/** The edit that gives channel `id` the new `seed`. */
export function reshufflePlan(
  lineup: Lineup,
  id: ChannelId,
  seed: bigint,
): BuildPlan {
  return reshuffleChannel(lineup, id, seed, PRO_ENTITLED);
}

/** The edit that removes channel `id`. */
export function deletePlan(lineup: Lineup, id: ChannelId): BuildPlan {
  return deleteChannel(lineup, id, PRO_ENTITLED);
}
