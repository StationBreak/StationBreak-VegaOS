// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// "Copy to customise" (#90): the viewer's own channel made from a built-in one, through the core's builder. This slice
// is Fire's name step only: the copy keeps the built-in's rules, takes a new seed and the first free custom number.

import {
  canAddCustom,
  createChannel,
  FREE_CUSTOM_CHANNELS,
  openChannel,
  sourceLabelsOf,
  type BuildPlan,
  type ChannelDraft,
  type ChannelId,
  type Lineup,
} from "@stationbreak/core";
import { ORDER_NAMES } from "./channelSheetText";
import type { ChannelLibrary } from "./channelSources";
import { PRO_ENTITLED } from "../kids/proGate";
import { findPbkdfPort } from "../kids/pbkdfPort";

/** Why a copy of a built-in cannot be offered, in Fire's words (`strings_pro.xml`); null when it can. */
export function copyRefusalText(lineup: Lineup, optIn: boolean): string | null {
  if (!canAddCustom(lineup, PRO_ENTITLED)) {
    return `Free includes ${FREE_CUSTOM_CHANNELS} custom channels. Delete some of yours to make room. More is part of StationBreak Pro.`;
  }
  return optIn && !PRO_ENTITLED
    ? "Adult content. Copying it is part of StationBreak Pro."
    : null;
}

/** The randomness of one copy: its ID's own part and its seed. */
export interface CopyRandom {
  readonly newId: string;
  readonly seed: bigint;
}

/** Fresh randomness from the platform's crypto (never `Math.random`); rejects where there is none. */
export async function copyRandom(
  random = findPbkdfPort()?.randomBytes,
): Promise<CopyRandom> {
  if (random === undefined) throw new Error("no keplercrypto");
  const bytes = await random(24);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return {
    newId: hex.slice(0, 32),
    // Unsigned, as stored rules are read: a signed one is saved and then cannot be read back.
    seed: BigInt.asUintN(64, BigInt(`0x${hex.slice(32)}`)),
  };
}

/** A copy not yet saved. */
export interface ChannelCopy {
  readonly draft: ChannelDraft;
  readonly origin: ChannelId;
  readonly newId: string;
}

/** The draft of a copy of `id`, named as Fire names it; null when it cannot be copied. */
export function draftCopy(
  lineup: Lineup,
  id: ChannelId,
  random: CopyRandom,
): ChannelCopy | null {
  const opened = openChannel({
    lineup,
    id,
    copy: true,
    pro: PRO_ENTITLED,
    seed: random.seed,
    // Source names are not part of the rules: `copySummary` reads them for the screen.
    labelOf: (source) => source.key,
  });
  if (opened.kind !== "opened") return null;
  return {
    draft: { ...opened.draft, name: `${opened.builtInName} (copy)` },
    origin: opened.origin,
    newId: random.newId,
  };
}

const TIER_NAMES = { tots: "Tots", kids: "Kids", teens: "Teens" } as const;

/** What the name step says it is copying (Fire `summaryOf`): the sources, then the play order and family tier. */
export function copySummary(
  draft: ChannelDraft,
  library?: ChannelLibrary,
): string {
  const names =
    library &&
    sourceLabelsOf(
      library.snapshot,
      library.collectionNames,
      new Map(),
      draft.sources,
    );
  // A genre or tag is its own name. The rest are IDs: one the library does not name is left out, never shown.
  const sources = draft.sources
    .flatMap((s) => {
      if (s.kind === "genre" || s.kind === "tag") return [s.key];
      const name = names?.get(s);
      return name === undefined || name === s.key ? [] : [name];
    })
    .join(", ");
  // As Fire: a kept order, which the builder has no name of its own for, reads Shuffle.
  const order = ORDER_NAMES[draft.order ?? "shuffle"];
  const play =
    draft.tier === null ? order : `${order}, ${TIER_NAMES[draft.tier]} channel`;
  return sources === "" ? play : `From ${sources}. ${play}`;
}

/** The edit that saves `copy` under `name`. */
export function copyPlan(
  lineup: Lineup,
  copy: ChannelCopy,
  name: string,
): BuildPlan {
  return createChannel({
    lineup,
    draft: { ...copy.draft, name },
    origin: copy.origin,
    newId: copy.newId,
    pro: PRO_ENTITLED,
  });
}
