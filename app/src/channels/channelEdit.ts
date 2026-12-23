// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Making and editing a channel of the viewer's own (#90), through the core's builder.

import {
  blankDraft,
  createChannel,
  RULES_LIMITS,
  deleteChannel,
  openChannel,
  reshuffleChannel,
  sourceLabelsOf,
  saveChannel,
  type BuildPlan,
  type ChannelDraft,
  type DraftSource,
  type ChannelId,
  type Lineup,
} from "@stationbreak/core";
import { PRO_ENTITLED } from "../kids/proGate";
import { ORDER_NAMES } from "./channelSheetText";
import type { ChannelLibrary } from "./channelSources";

/** What the edit and name steps say while a change is stored. */
export const SAVING = "Saving…";

/** The draft of the viewer's channel `id`, its sources named by `library`; null when this app cannot edit it. */
export function draftEdit(
  lineup: Lineup,
  id: ChannelId,
  library?: ChannelLibrary,
): ChannelDraft | null {
  const opened = openChannel({
    lineup,
    id,
    copy: false,
    pro: PRO_ENTITLED,
    // An edit keeps the stored seed.
    seed: 0n,
    labelOf: (source) => source.key,
  });
  return opened.kind === "opened" ? namedDraft(opened.draft, library) : null;
}

/** `draft` with its sources named by `library`, where there is one; a source it does not list keeps its key. */
export function namedDraft(
  draft: ChannelDraft,
  library?: ChannelLibrary,
): ChannelDraft {
  if (library === undefined) return draft;
  const { sources, leaveOut } = draft;
  const names = sourceLabelsOf(
    library.snapshot,
    library.collectionNames,
    new Map(),
    [...sources, ...leaveOut],
  );
  const named = (list: readonly DraftSource[]) =>
    list.map((s) => ({ ...s, label: names.get(s) ?? s.key }));
  return {
    ...draft,
    sources: named(sources),
    leaveOut: named(leaveOut),
  };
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

/** The draft of a new grown-up channel: nothing to play yet, the first free number. */
export function newDraft(lineup: Lineup, seed: bigint): ChannelDraft {
  return blankDraft(lineup, null, seed);
}

/** The edit that makes `draft` a channel with `newId`. */
export function createPlan(
  lineup: Lineup,
  draft: ChannelDraft,
  newId: string,
): BuildPlan {
  // A blank name starts from the first source's (Fire `suggested`).
  const first = draft.sources[0]?.label.trim() ?? "";
  // With no source there is nothing to name it from, and the builder's own refusal asks for one.
  const name =
    draft.name.trim() !== ""
      ? draft.name
      : Array.from(first || "New channel")
          .slice(0, RULES_LIMITS.MAX_NAME_CODE_POINTS)
          .join("");
  return createChannel({
    lineup,
    draft: { ...draft, name },
    origin: null,
    newId,
    pro: PRO_ENTITLED,
  });
}

/** The play order's name; a draft with no order of the builder's own names the one it keeps. */
export function orderName(draft: ChannelDraft): string {
  if (draft.order !== null) return ORDER_NAMES[draft.order];
  const kept = draft.kept.find((item) => item.kind === "order");
  return ORDER_NAMES[kept?.kind === "order" ? kept.mode : "shuffle"];
}
