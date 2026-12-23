// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { trimWhitespace } from "../model/kotlinText";
import { codePoints, RULES_LIMITS } from "../rules/vocabulary";
import {
  keepsOrder,
  keptInForce,
  writesCaps,
  type ChannelDraft,
} from "./channelDraft";
import { allowsCeiling, ceilingFor } from "./draftChoices";
import { tierOfNumber, type FamilyTier } from "./familyTier";

// Ported from the checks of the reference's `ChannelDraft.kt`: why a draft cannot be saved, and the family cap.

/** Why a draft cannot be saved yet. */
export type DraftProblem =
  | "nameEmpty"
  | "nameTooLong"
  | "noSources"
  | "capOutOfRange"
  | "yearsIncomplete"
  | "yearsOutOfRange"
  | "yearsReversed"
  | "minutesOutOfRange"
  | "minutesReversed"
  /** A cap given for one of series and films but not the other. */
  | "capsIncomplete"
  | "tooManySources"
  | "tooManyLeftOut"
  | "tooManyGenres"
  /** A Tots channel with a picked number outside 1 to 33. */
  | "kidsNumberOutsideBand"
  /** A grown-up channel with a picked number inside 1 to 33. */
  | "grownUpNumberInKidsBand"
  /** A Kids or Teens channel with a picked number outside its band (34 to 66, 67 to 99). */
  | "tierNumberOutsideBand"
  /** A grown-up channel with a picked number inside 34 to 99. */
  | "grownUpNumberInYoungBand";

// The year ranges and studios a copy keeps are sources (or exclusions) of the rules too: they count toward the 256.
const keptSources = (draft: ChannelDraft) =>
  draft.kept.filter((i) => i.kind === "years" || i.kind === "studioSource")
    .length;

/** True when the draft draws on something: a source, or a year range or studio a copy keeps. */
export function hasPool(draft: ChannelDraft): boolean {
  return draft.sources.length > 0 || keptSources(draft) > 0;
}

/** True when a kept setting still in force is one the builder has a control for: "Use the builder's settings". */
export function keepsReplaceable(draft: ChannelDraft): boolean {
  return keptInForce(draft).some(
    (i) => i.kind === "order" || i.kind === "noCaps" || i.kind === "epochHours",
  );
}

/** Whether the draft is a Shuffle, the only order a Reshuffle (a new seed) changes. */
export function canReshuffle(draft: ChannelDraft): boolean {
  return (
    draft.order === "shuffle" || (draft.order === null && !keepsOrder(draft))
  );
}

/** `draft` with a family channel's ceiling made one its tier allows; a grown-up draft is returned as it is. */
export function tierNormalised(draft: ChannelDraft): ChannelDraft {
  const { tier, filters } = draft;
  if (tier === null || allowsCeiling(filters.maxRating, tier)) return draft;
  const maxRating = ceilingFor(filters.maxRating, tier);
  return { ...draft, filters: { ...filters, maxRating } };
}

/** `draft` with the family `tier` at `number` (one the builder found, not one the viewer picked). */
export function withTier(
  draft: ChannelDraft,
  tier: FamilyTier | null,
  number: number | null,
): ChannelDraft {
  return tierNormalised({ ...draft, tier, number, numberChosen: false });
}

/** The first thing wrong with the draft, or null when it can be saved. */
export function draftProblem(draft: ChannelDraft): DraftProblem | null {
  return (
    nameProblem(draft) ??
    (hasPool(draft) ? null : "noSources") ??
    listsProblem(draft) ??
    capsProblem(draft) ??
    yearsProblem(draft) ??
    minutesProblem(draft) ??
    numberProblem(draft)
  );
}

/** Everything wrong with the draft: what it draws on, then how it plays, then its name and number. */
export function draftProblems(draft: ChannelDraft): readonly DraftProblem[] {
  return [
    hasPool(draft) ? null : ("noSources" as const),
    listsProblem(draft),
    yearsProblem(draft),
    minutesProblem(draft),
    capsProblem(draft),
    nameProblem(draft),
    numberProblem(draft),
  ].filter((problem): problem is DraftProblem => problem !== null);
}

function nameProblem(draft: ChannelDraft): DraftProblem | null {
  const points = codePoints(trimWhitespace(draft.name));
  if (points === 0) return "nameEmpty";
  return points > RULES_LIMITS.MAX_NAME_CODE_POINTS ? "nameTooLong" : null;
}

function listsProblem(draft: ChannelDraft): DraftProblem | null {
  const max = RULES_LIMITS.MAX_LIST_ENTRIES;
  const keptOut = draft.kept.filter((i) => i.kind === "studioExclusion").length;
  if (draft.sources.length + keptSources(draft) > max) return "tooManySources";
  if (draft.leaveOut.length + keptOut > max) return "tooManyLeftOut";
  return draft.filters.genres.length > max ? "tooManyGenres" : null;
}

const within = (value: number, first: number, last: number) =>
  value >= first && value <= last;

// Caps matter only where they are written; one given without the other is incomplete.
function capsProblem(draft: ChannelDraft): DraftProblem | null {
  const { seriesCap, filmCap } = draft;
  if (!writesCaps(draft)) return null;
  if ((seriesCap === null) !== (filmCap === null)) return "capsIncomplete";
  if (seriesCap === null || filmCap === null) return null;
  return within(seriesCap, 1, 10) && within(filmCap, 1, 10)
    ? null
    : "capOutOfRange";
}

// Both ends or neither; in 1..9999; in order.
function yearsProblem(draft: ChannelDraft): DraftProblem | null {
  const { yearFrom: from, yearTo: to } = draft.filters;
  if ((from === null) !== (to === null)) return "yearsIncomplete";
  if (from === null || to === null) return null;
  if (!within(from, 1, 9999) || !within(to, 1, 9999)) return "yearsOutOfRange";
  return from > to ? "yearsReversed" : null;
}

function minutesProblem(draft: ChannelDraft): DraftProblem | null {
  const { minMinutes: min, maxMinutes: max } = draft.filters;
  if ([min, max].some((m) => m !== null && !within(m, 1, 1440))) {
    return "minutesOutOfRange";
  }
  return min !== null && max !== null && min > max ? "minutesReversed" : null;
}

// A number the viewer picked must be in the band their tier says: a tier's own, and no grown-up channel in any.
function numberProblem(draft: ChannelDraft): DraftProblem | null {
  const picked = draft.numberChosen ? draft.number : null;
  if (picked === null) return null;
  const pickedTier = tierOfNumber(picked);
  if (draft.tier === pickedTier) return null;
  if (draft.tier === "tots") return "kidsNumberOutsideBand";
  if (draft.tier !== null) return "tierNumberOutsideBand";
  return pickedTier === "tots"
    ? "grownUpNumberInKidsBand"
    : "grownUpNumberInYoungBand";
}
