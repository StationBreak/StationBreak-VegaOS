// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's words for a family channel's tier, and for a change it refuses.

import {
  displayName,
  draftProblems,
  StarterCatalog,
  TIER_NUMBERS,
  tierOfNumber,
  type BuildRefusal,
  type ChannelDraft,
  type DraftProblem,
  type FamilyTier,
  type Lineup,
} from "@stationbreak/core";
import {
  failedText,
  lastOnText,
  needsText,
  noNumberText,
  cleanName,
} from "./channelsModel";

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

/** Fire's line for a number band that is kept for one tier's channels (`builder_kids_band` and the two beside it). */
function bandKeptLine(tier: FamilyTier): string {
  return `${TIER_NAMES[tier]} channels keep numbers ${range(TIER_NUMBERS[tier])}, and other channels can't use them.`;
}

// What the builder says of a change it refuses (Fire `messageOf`, `plainMessage`). `lineup` names who has a taken number.
export function refusalLine(
  reason: BuildRefusal,
  draft: Pick<ChannelDraft, "tier" | "number">,
  lineup?: Lineup,
): string {
  switch (reason.kind) {
    case "invalid":
      return problemText(reason.problem, draft);
    case "kidsBandFull":
      return bandFullLine("tots");
    case "tierBandFull":
      return bandFullLine(reason.tier);
    case "noFreeNumber":
      return noNumberText();
    case "kidsBand":
      return bandKeptLine("tots");
    case "outsideTierBand":
      return bandKeptLine(reason.tier);
    case "belowBand":
      // The floor is never Tots': the lowest a channel can be held to is Kids, the "family" band.
      return needsText(
        reason.needs === null
          ? "general"
          : reason.needs === "teens"
            ? "teen"
            : "family",
      );
    case "lastOn":
      return lastOnText();
    case "outOfRange":
      return "That number isn't one a channel can have.";
    case "unknownChannel":
      return "That channel is gone.";
    case "notCustom":
      return "That channel can't be changed here.";
    case "notShuffle":
      return "Only a shuffle channel can be reshuffled.";
    case "numberTaken": {
      const holder = lineup?.channels.find(
        (c) => c.id.value === reason.holder.value,
      );
      const name =
        holder === undefined
          ? ""
          : cleanName(displayName(holder, StarterCatalog));
      return name === "" || draft.number === null
        ? "That number is taken. Choose another."
        : `Channel ${draft.number} is ${name}. Choose another number.`;
    }
    // customLimit and needsPro are a free tier's, which this port has not got; the builder has no words of its own
    // for an adult copy not yet confirmed (optInNotConfirmed).
    default:
      return failedText();
  }
}
