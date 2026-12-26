// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's words for a family channel's tier, and for a change it refuses.

import {
  draftProblems,
  TIER_NUMBERS,
  tierOfNumber,
  type BuildRefusal,
  type ChannelDraft,
  type DraftProblem,
  type FamilyTier,
} from "@stationbreak/core";
import { noNumberText } from "./channelsModel";

export type BuilderStep = "sources" | "play" | "name";

export const TIER_NAMES = {
  tots: "Tots",
  kids: "Kids",
  teens: "Teens",
} as const;

/** Why there is no number left for a channel of `tier` (Fire `bandFullMessage`). */
export const bandFullLine = (tier: FamilyTier | null): string =>
  tier === null
    ? noNumberText()
    : `No free ${TIER_NAMES[tier]} number; free one up in Channels`;

// The builder's step each problem can be put right on (Fire `DraftProblem.step`).
const STEP_OF: Readonly<Record<DraftProblem, BuilderStep>> = {
  noSources: "sources",
  yearsIncomplete: "sources",
  yearsOutOfRange: "sources",
  yearsReversed: "sources",
  minutesOutOfRange: "sources",
  minutesReversed: "sources",
  tooManySources: "sources",
  tooManyLeftOut: "sources",
  tooManyGenres: "sources",
  capOutOfRange: "play",
  capsIncomplete: "play",
  nameEmpty: "name",
  nameTooLong: "name",
  kidsNumberOutsideBand: "name",
  grownUpNumberInKidsBand: "name",
  tierNumberOutsideBand: "name",
  grownUpNumberInYoungBand: "name",
};

const range = ({
  first,
  last,
}: {
  readonly first: number;
  readonly last: number;
}) => `${first} to ${last}`;

/** Fire's words for what is wrong with a draft (`problemText`). */
export function problemText(
  problem: DraftProblem,
  draft: Pick<ChannelDraft, "tier" | "number">,
): string {
  switch (problem) {
    case "nameEmpty":
      return "Give the channel a name.";
    case "nameTooLong":
      return "That name is too long.";
    case "noSources":
      return "Choose at least one source.";
    case "capOutOfRange":
      return "Choose 1 to 10 in a row.";
    case "yearsIncomplete":
      return "Years need a start and an end.";
    case "yearsOutOfRange":
      return "Those years are out of range.";
    case "yearsReversed":
      return "The years run backwards.";
    case "minutesOutOfRange":
      return "Those minutes are out of range.";
    case "minutesReversed":
      return "The minutes run backwards.";
    case "capsIncomplete":
      return "Set both episodes and films in a row.";
    case "tooManySources":
      return "Too many sources.";
    case "tooManyLeftOut":
      return "Too many left-out sources.";
    case "tooManyGenres":
      return "Too many genres.";
    case "kidsNumberOutsideBand":
      return `A Tots channel needs a number from ${range(TIER_NUMBERS.tots)}.`;
    case "grownUpNumberInKidsBand":
      return `Numbers ${range(TIER_NUMBERS.tots)} are for Tots channels.`;
    // The two that name a band by the draft: the cap's own, or the band a grown-up channel's number is in.
    case "tierNumberOutsideBand":
    case "grownUpNumberInYoungBand": {
      const tier =
        draft.tier ??
        (draft.number === null ? null : tierOfNumber(draft.number));
      if (tier === null) return "That number is outside the channel's band.";
      return draft.tier === null
        ? `Numbers ${range(TIER_NUMBERS[tier])} are for ${TIER_NAMES[tier]} channels.`
        : `A ${TIER_NAMES[tier]} channel needs a number from ${range(TIER_NUMBERS[tier])}.`;
    }
  }
}

/** What to say of the draft on `step`, or with null on the edit sheet, which says everything; null when nothing. */
export function problemShown(
  draft: ChannelDraft,
  step: BuilderStep | null,
): string | null {
  const problem = draftProblems(draft).find(
    (p) => step === null || STEP_OF[p] === step,
  );
  return problem === undefined ? null : problemText(problem, draft);
}

// What the name step says of a change the builder refuses.
export function refusalLine(
  reason: BuildRefusal,
  draft: Pick<ChannelDraft, "tier" | "number">,
): string {
  if (reason.kind === "invalid") return problemText(reason.problem, draft);
  if (reason.kind === "kidsBandFull") return bandFullLine("tots");
  if (reason.kind === "tierBandFull") return bandFullLine(reason.tier);
  return "Couldn't save the channel. Try again.";
}
