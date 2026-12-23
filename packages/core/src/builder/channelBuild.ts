// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  addCustomEdit,
  LineupEdits,
  removeCustomEdit,
  replaceCustomEdit,
  reseedEdit,
  type EditRefusal,
  type LineupEdit,
} from "../engine/lineup/lineupEdits";
import { displayName } from "../engine/lineup/channelDays";
import { isAfterHoursStarter, isKidChannel } from "../engine/lineup/kidStatus";
import {
  channelNumber,
  LineupIds,
  viewerCustomCount,
  type Lineup,
  type LineupChannel,
} from "../engine/lineup/lineup";
import { LineupDefaults } from "../engine/lineup/lineupDefaults";
import { BAND_NUMBERS, type StarterCatalogView } from "../engine/lineup/recipe";
import { StarterCatalog } from "../engine/lineup/starterCatalog";
import type { ChannelId } from "../model/channelId";
import { isAdultMarked } from "../rules/adultMark";
import type { ChannelRules } from "../rules/types";
import {
  draftFromRules,
  type ChannelDraft,
  type DraftSource,
} from "./channelDraft";
import {
  draftProblem,
  tierNormalised,
  type DraftProblem,
} from "./draftProblems";
import { draftToRules } from "./draftRules";
import { TIER_BANDS, tierOfNumber, type FamilyTier } from "./familyTier";

// Ported from the reference's `ChannelBuildManager.kt` (spec 22, Fire v1.0.0): what the builder asks of the lineup.
// Nothing here writes: each change is a `LineupEdit` the caller applies and saves (`LineupEdits.apply`), on the same
// lineup it was made from.

/** How many custom channels a lineup may hold without Pro (#793). */
export const FREE_CUSTOM_CHANNELS = 5;

/** Why a build was not made. Nothing changed. */
export type BuildRefusal =
  | { readonly kind: "invalid"; readonly problem: DraftProblem }
  | { readonly kind: "unknownChannel" }
  | { readonly kind: "notCustom" }
  | { readonly kind: "noFreeNumber" }
  | { readonly kind: "kidsBandFull" }
  | { readonly kind: "tierBandFull"; readonly tier: FamilyTier }
  | { readonly kind: "outsideTierBand"; readonly tier: FamilyTier }
  | { readonly kind: "outOfRange" }
  | { readonly kind: "belowBand"; readonly needs: FamilyTier | null }
  | { readonly kind: "notShuffle" }
  | { readonly kind: "kidsBand" }
  | { readonly kind: "lastOn" }
  | { readonly kind: "customLimit" }
  | { readonly kind: "needsPro" }
  /** A copy of an opt-in (adult) starter is made switched on, so it asks as switching the starter on does. */
  | { readonly kind: "optInNotConfirmed" }
  | { readonly kind: "numberTaken"; readonly holder: ChannelId };

/** The edit a build asks for, on the channel `id`, or why there is none. */
export type BuildPlan =
  | {
      readonly kind: "edit";
      readonly id: ChannelId;
      readonly edit: LineupEdit;
    }
  | { readonly kind: "refused"; readonly reason: BuildRefusal };

const refused = (reason: BuildRefusal): BuildPlan => ({
  kind: "refused",
  reason,
});

/** The custom channels locked without Pro (after a refund): those past the free number, in ID order. */
export function lockedCustomIds(lineup: Lineup): ReadonlySet<string> {
  return new Set(
    lineup.channels
      .filter((c) => LineupIds.isCustom(c.id))
      .map((c) => c.id.value)
      .sort()
      .slice(FREE_CUSTOM_CHANNELS),
  );
}

/** Whether another custom channel may be made now; `createChannel` is the binding check. */
export function canAddCustom(lineup: Lineup, pro: boolean): boolean {
  return pro || viewerCustomCount(lineup) < FREE_CUSTOM_CHANNELS;
}

const bandOfTier = (tier: FamilyTier | null) =>
  tier === null ? null : TIER_BANDS[tier];

/**
 * Every number free for a channel of the band of `tier` (null: the grown-up numbers), lowest first. With `forChannel`,
 * that channel's own number counts as free too when it is in the band.
 */
export function freeNumbers(
  lineup: Lineup,
  tier: FamilyTier | null,
  forChannel: ChannelId | null = null,
  catalog: StarterCatalogView = StarterCatalog,
): readonly number[] {
  const free = LineupEdits.freeCustomNumbers(lineup, bandOfTier(tier), catalog);
  const range =
    tier === null
      ? LineupDefaults.CUSTOM_NUMBERS
      : BAND_NUMBERS[TIER_BANDS[tier]];
  const channel = channelOf(lineup, forChannel);
  const own = channel === undefined ? null : channelNumber(channel);
  if (own === null || own < range.first || own > range.last) return free;
  return [...new Set([...free, own])].sort((a, b) => a - b);
}

const NO_FILTERS = {
  genres: [],
  yearFrom: null,
  yearTo: null,
  minMinutes: null,
  maxMinutes: null,
  only: null,
  maxRating: null,
} as const;

/** A blank draft with `seed` and the first free number for `tier` (null if none: a preview number only). */
export function blankDraft(
  lineup: Lineup,
  tier: FamilyTier | null,
  seed: bigint,
  catalog: StarterCatalogView = StarterCatalog,
): ChannelDraft {
  return tierNormalised({
    name: "",
    sources: [],
    leaveOut: [],
    filters: NO_FILTERS,
    order: "shuffle",
    seriesCap: 3,
    filmCap: 1,
    kept: [],
    tier,
    number: freeNumbers(lineup, tier, null, catalog)[0] ?? null,
    numberChosen: false,
    seed,
    adult: false,
  });
}

function channelOf(
  lineup: Lineup,
  id: ChannelId | null,
): LineupChannel | undefined {
  return lineup.channels.find((c) => c.id.value === id?.value);
}

/** What opening a channel for the builder found. */
export type OpenResult =
  | {
      readonly kind: "opened";
      readonly draft: ChannelDraft;
      /** The channel the draft was opened from, which `createChannel` and `previewSteps` take. */
      readonly origin: ChannelId;
      /** The built-in's own name for a copy (the screen suffixes it); null for an edit. */
      readonly builtInName: string | null;
    }
  /** A copy of an adult built-in, or a locked channel, without Pro. */
  | { readonly kind: "needsPro" }
  /** The channel has no rules the builder can show. */
  | { readonly kind: "notCustomisable" }
  | { readonly kind: "notFound" };

export interface OpenRequest {
  readonly lineup: Lineup;
  readonly id: ChannelId;
  /** True for a copy of a built-in, false for an edit of a custom channel. */
  readonly copy: boolean;
  readonly pro: boolean;
  /** A new seed, for a copy. */
  readonly seed: bigint;
  /** The words for each source (`sourceLabelsOf`). */
  readonly labelOf: (source: Omit<DraftSource, "label">) => string;
  readonly catalog?: StarterCatalogView;
}

/** The draft of a custom channel to edit, or of a copy of a built-in channel. */
export function openChannel(request: OpenRequest): OpenResult {
  const { lineup, id, copy, pro, labelOf, catalog = StarterCatalog } = request;
  const channel = channelOf(lineup, id);
  if (channel === undefined) return { kind: "notFound" };
  const rules = rulesToOpen(channel, copy);
  if (rules === null) return { kind: "notCustomisable" };
  const adult = isAfterHoursStarter(channel);
  if (!pro && ((copy && adult) || lockedCustomIds(lineup).has(id.value))) {
    return { kind: "needsPro" };
  }
  const origin = channel.id;
  if (!copy) {
    const number = channelNumber(channel);
    const draft = draftFromRules(rules, labelOf, number);
    // A retired kid starter kept as custom is Tots when its number is in no young band.
    const tier =
      tierOfNumber(number) ?? (isKidChannel(channel) ? "tots" : null);
    return {
      kind: "opened",
      draft: tierNormalised({ ...draft, tier }),
      origin,
      builtInName: null,
    };
  }
  const name = displayName(channel, catalog);
  // A copy of a built-in is a Tots channel when the built-in is a kid channel, else a grown-up one.
  const tier: FamilyTier | null = isKidChannel(channel) ? "tots" : null;
  const number = freeNumbers(lineup, tier, null, catalog)[0] ?? null;
  const draft = draftFromRules(
    { ...rules, seed: request.seed },
    labelOf,
    number,
  );
  return {
    kind: "opened",
    draft: tierNormalised({ ...draft, name, tier, adult }),
    origin,
    builtInName: name,
  };
}

// A copy is of a built-in channel's rules; an edit is of a custom channel's own.
function rulesToOpen(
  channel: LineupChannel,
  copy: boolean,
): ChannelRules | null {
  const source = channel.source;
  if (source.kind === "starter") return copy ? source.rules : null;
  if (source.kind === "custom") return copy ? null : source.rules;
  return null;
}

export interface CreateRequest {
  readonly lineup: Lineup;
  readonly draft: ChannelDraft;
  /** The channel the draft was opened from, or null for one from scratch. */
  readonly origin: ChannelId | null;
  /** A fresh random part for the new channel's ID: 32 hex digits. */
  readonly newId: string;
  readonly pro: boolean;
  /** The viewer's yes to the opt-in question, needed for a copy of an adult built-in. */
  readonly confirmedOptIn?: boolean;
}

/** The edit that creates the channel of `draft`. */
export function createChannel(request: CreateRequest): BuildPlan {
  const { lineup, origin, pro } = request;
  const draft = tierNormalised(request.draft);
  const problem = draftProblem(draft);
  if (problem !== null) return refused({ kind: "invalid", problem });
  const from = channelOf(lineup, origin);
  const source = from?.source;
  const carry =
    source?.kind === "starter" || source?.kind === "custom"
      ? source.rules
      : null;
  const adult = from !== undefined && isAfterHoursStarter(from);
  const marked = adult || (carry !== null && isAdultMarked(carry));
  // An adult draft whose origin is gone, or is another channel, would be written without its mark: refused.
  if (draft.adult && !marked) return refused({ kind: "unknownChannel" });
  if (marked && !pro) return refused({ kind: "needsPro" });
  if (draft.kept.length > 0 && carry === null) {
    return refused({ kind: "unknownChannel" });
  }
  if (marked && request.confirmedOptIn !== true) {
    return refused({ kind: "optInNotConfirmed" });
  }
  const id = LineupIds.custom(request.newId);
  return {
    kind: "edit",
    id,
    edit: addCustomEdit({
      id,
      rules: draftToRules(draft, lineup.utcOffsetMinutes, {
        kind: "new",
        carry,
        adult,
      }),
      number: draft.numberChosen ? draft.number : null,
      band: bandOfTier(draft.tier),
      customLimit: pro ? null : FREE_CUSTOM_CHANNELS,
    }),
  };
}

// A custom channel locked after a refund is kept, not changed or deleted until Pro is back.
const locked = (lineup: Lineup, id: ChannelId, pro: boolean) =>
  !pro && lockedCustomIds(lineup).has(id.value);

/** The edit that saves `draft` over channel `id`, keeping its stored seed. */
export function saveChannel(
  lineup: Lineup,
  id: ChannelId,
  draft: ChannelDraft,
  pro: boolean,
): BuildPlan {
  const sent = tierNormalised(draft);
  const problem = draftProblem(sent);
  if (problem !== null) return refused({ kind: "invalid", problem });
  const channel = channelOf(lineup, id);
  if (channel === undefined) return refused({ kind: "unknownChannel" });
  if (channel.source.kind !== "custom") return refused({ kind: "notCustom" });
  if (locked(lineup, id, pro)) return refused({ kind: "needsPro" });
  const rules = draftToRules(sent, lineup.utcOffsetMinutes, {
    kind: "edit",
    previous: channel.source.rules,
  });
  return {
    kind: "edit",
    id,
    edit: replaceCustomEdit({
      id,
      rules,
      // A number the viewer did not pick is the channel's own, or the first free one of the other band.
      number: sent.numberChosen ? sent.number : null,
      band: bandOfTier(sent.tier),
    }),
  };
}

/** The edit that gives channel `id` the new `seed`. */
export function reshuffleChannel(
  lineup: Lineup,
  id: ChannelId,
  seed: bigint,
  pro: boolean,
): BuildPlan {
  if (locked(lineup, id, pro)) return refused({ kind: "needsPro" });
  return { kind: "edit", id, edit: reseedEdit(id, seed) };
}

/** The edit that removes channel `id`. */
export function deleteChannel(
  lineup: Lineup,
  id: ChannelId,
  pro: boolean,
): BuildPlan {
  if (locked(lineup, id, pro)) return refused({ kind: "needsPro" });
  return { kind: "edit", id, edit: removeCustomEdit(id) };
}

/** The builder's reason for a refused edit, of a draft of `tier`; null for one a build cannot reach. */
export function buildRefusalOf(
  refusal: EditRefusal,
  tier: FamilyTier | null,
): BuildRefusal | null {
  switch (refusal.kind) {
    case "noFreeNumber":
      if (tier === null) return { kind: "noFreeNumber" };
      return tier === "tots"
        ? { kind: "kidsBandFull" }
        : { kind: "tierBandFull", tier };
    case "outsideBand": {
      const held = tierOfBand(refusal.band);
      return held === null ? null : { kind: "outsideTierBand", tier: held };
    }
    case "belowBand":
      return { kind: "belowBand", needs: tierOfBand(refusal.needs) };
    case "numberTaken":
      return { kind: "numberTaken", holder: refusal.holder };
    case "kidsBandOnly":
      return { kind: "kidsBand" };
    case "unknownChannel":
    case "notCustom":
    case "notShuffle":
    case "outOfRange":
    case "lastOn":
    case "customLimit":
      return { kind: refusal.kind };
    case "optInNotConfirmed":
      return { kind: refusal.kind };
    case "notSwitchable":
    case "idTaken":
      return null;
  }
}

const tierOfBand = (band: keyof typeof BAND_NUMBERS) =>
  tierOfNumber(BAND_NUMBERS[band].first);
