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
import type { ChannelLibrary } from "./channelSources";

/** What the edit and name steps say while a change is stored. */
export const SAVING = "Saving…";

// What the builder can change, compared by value (Fire's `draft != opened`).
const editable = (d: ChannelDraft) =>
  JSON.stringify([
    d.name,
    d.number,
    d.tier,
    d.order,
    d.seriesCap,
    d.filmCap,
    d.sources,
    d.leaveOut,
    d.filters,
  ]);
/** Whether the viewer has changed what a draft held. */
export const changed = (a: ChannelDraft, b: ChannelDraft) =>
  editable(a) !== editable(b);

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
  if (opened.kind !== "opened") return null;
  return namedDraft(opened.draft, library);
}

/** `draft` with its sources named by `library`, as the sources step lists them. */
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

/** What a blank name starts from: the first source's (Fire `suggested`), cut to a name's length; "" with none. */
export function suggestedName(draft: ChannelDraft): string {
  return Array.from(draft.sources[0]?.label.trim() ?? "")
    .slice(0, RULES_LIMITS.MAX_NAME_CODE_POINTS)
    .join("");
}

/** The edit that makes `draft` a channel with `newId`; `origin` is the channel a copy was made from. */
export function createPlan(
  lineup: Lineup,
  draft: ChannelDraft,
  newId: string,
  origin: ChannelId | null = null,
): BuildPlan {
  // With no source there is nothing to name it from, and the builder's own refusal asks for one.
  const name =
    draft.name.trim() !== ""
      ? draft.name
      : suggestedName(draft) || "New channel";
  return createChannel({
    lineup,
    draft: { ...draft, name },
    origin,
    newId,
    pro: PRO_ENTITLED,
  });
}
