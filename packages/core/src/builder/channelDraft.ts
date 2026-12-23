// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { LineupDefaults } from "../engine/lineup/lineupDefaults";
import { ADULT_MARK_KEY, isAdultMarked } from "../rules/adultMark";
import type { JsonObject } from "../rules/strictJson";
import {
  DEFAULT_FILM_CAP,
  DEFAULT_SERIES_CAP,
  effectiveAlignToGrid,
  effectiveBlockLength,
  effectiveCaps,
  effectiveEpochHours,
  effectiveExclusions,
  effectiveFilm,
  effectiveSeries,
  effectiveStart,
  fillerMode,
  filtersUsesVersion3,
  orderingMode,
  type ChannelRules,
  type Filters,
  type Source,
  type Timing,
} from "../rules/types";
import { tierOfNumber, type FamilyTier } from "./familyTier";

// Ported from the reference's `ChannelDraft.kt` and `DraftRules.fromRules` (Fire v1.0.0): a channel's rules as the
// builder and the properties sheet hold them. What the builder cannot show is in `kept`.

/** How a channel plays its pool. */
export type PlayOrder = "shuffle" | "rotation" | "inOrder";

export type KeptOrder = "chronological" | "randomInOrder" | "curated";

export type OnlyKind = "films" | "shows";

/**
 * Something a channel draws from or leaves out. `key` is what the rules store (an ID, or the exact name of a genre or
 * tag); `label` is what the viewer sees. A `show` is every episode of a series; a `pick` is one film.
 */
export interface DraftSource {
  readonly kind: "library" | "collection" | "tag" | "genre" | "show" | "pick";
  readonly key: string;
  readonly label: string;
}

/** What narrows the pool beyond its sources. Empty and null parts narrow nothing. */
export interface DraftFilters {
  readonly genres: readonly string[];
  readonly yearFrom: number | null;
  readonly yearTo: number | null;
  readonly minMinutes: number | null;
  readonly maxMinutes: number | null;
  readonly only: OnlyKind | null;
  readonly maxRating: string | null;
}

/** A setting of the rules that the builder cannot show or change. */
export type KeptItem =
  | { readonly kind: "order"; readonly mode: KeptOrder }
  | { readonly kind: "years"; readonly from: number; readonly to: number }
  | { readonly kind: "studioSource"; readonly name: string }
  | { readonly kind: "studioExclusion"; readonly name: string }
  | { readonly kind: "blockLength"; readonly n: number }
  | { readonly kind: "noCaps" }
  | { readonly kind: "epochHours"; readonly hours: number }
  | { readonly kind: "backToBackOff" }
  | { readonly kind: "filler" }
  | { readonly kind: "otherSettings" };

/**
 * A channel as the builder holds it. A null `order` is the kept order of a copied channel, and null `seriesCap` and
 * `filmCap` together are the kept uncapped Shuffle: giving either a value is the viewer's choice and takes the kept
 * item's place (`keptInForce`).
 */
export interface ChannelDraft {
  readonly name: string;
  readonly sources: readonly DraftSource[];
  readonly leaveOut: readonly DraftSource[];
  readonly filters: DraftFilters;
  readonly order: PlayOrder | null;
  readonly seriesCap: number | null;
  readonly filmCap: number | null;
  /** What the rules hold that the builder cannot show; empty for none. */
  readonly kept: readonly KeptItem[];
  /** The family cap of the channel's number band; null for a grown-up channel. */
  readonly tier: FamilyTier | null;
  readonly number: number | null;
  /** True only when the viewer picked `number`; otherwise creating works it out. */
  readonly numberChosen: boolean;
  /** The ID of the channel the draft was opened from (a copy's or an edit's), whose rules the kept settings are. */
  readonly origin: string | null;
  readonly seed: bigint;
  readonly adult: boolean;
}

const EPOCH_HOURS = 24;

const hasKept = (draft: ChannelDraft, kind: KeptItem["kind"]) =>
  draft.kept.some((item) => item.kind === kind);

/** True when the kept order stays: the viewer left `order` alone and the copied channel has one. */
export function keepsOrder(draft: ChannelDraft): boolean {
  return draft.order === null && hasKept(draft, "order");
}

/** True when the kept uncapped Shuffle stays: the viewer left the order and both caps alone. */
export function keepsUncapped(draft: ChannelDraft): boolean {
  return (
    hasKept(draft, "noCaps") &&
    draft.seriesCap === null &&
    draft.filmCap === null &&
    (draft.order ?? "shuffle") === "shuffle"
  );
}

/** True when the rules written carry caps: a Shuffle or Rotation that is neither a kept order nor uncapped. */
export function writesCaps(draft: ChannelDraft): boolean {
  const capped = (draft.order ?? "shuffle") !== "inOrder";
  return capped && !keepsOrder(draft) && !keepsUncapped(draft);
}

/** The kept items still in force: the viewer has not chosen an order or caps that replace them. */
export function keptInForce(draft: ChannelDraft): readonly KeptItem[] {
  return draft.kept.filter((item) => {
    switch (item.kind) {
      case "order":
        return draft.order === null;
      case "noCaps":
        return keepsUncapped(draft);
      case "epochHours":
        return !writesCaps(draft);
      default:
        return true;
    }
  });
}

const shownCap = (
  draft: ChannelDraft,
  cap: number | null,
  byDefault: number,
) =>
  keepsUncapped(draft) ? null : Math.min(Math.max(cap ?? byDefault, 1), 10);

/** The episodes in a row the screen shows: null (no limit) while a kept uncapped Shuffle is in force. */
export function shownSeriesCap(draft: ChannelDraft): number | null {
  return shownCap(draft, draft.seriesCap, DEFAULT_SERIES_CAP);
}

/** The films of a collection in a row the screen shows: null (no limit) while a kept uncapped Shuffle holds. */
export function shownFilmCap(draft: ChannelDraft): number | null {
  return shownCap(draft, draft.filmCap, DEFAULT_FILM_CAP);
}

/** Whether the screen lists the caps: not for In order, nor for a kept order. */
export function showsCaps(draft: ChannelDraft): boolean {
  return draft.order !== "inOrder" && !keepsOrder(draft);
}

/** The draft of `rules` at `number`; each source's `label` is `labelOf` it. */
export function draftFromRules(
  rules: ChannelRules,
  labelOf: (source: Omit<DraftSource, "label">) => string,
  number: number | null = null,
): ChannelDraft {
  const caps = effectiveCaps(rules);
  const kept = keptItemsOf(rules);
  const has = (kind: KeptItem["kind"]) => kept.some((i) => i.kind === kind);
  const mode = orderingMode(rules);
  // What the builder cannot show stays in force until the viewer chooses: no order, or no caps, says so.
  let order: PlayOrder | null = "shuffle";
  if (has("order")) order = null;
  else if (mode === "rotation" || mode === "inOrder") order = mode;
  const uncapped = has("noCaps");
  const draftSources = (sources: readonly Source[]) =>
    sources.flatMap((source) => {
      const bare = bareSourceOf(source);
      return bare === null ? [] : [{ ...bare, label: labelOf(bare) }];
    });
  const filters = rules.filters;
  return {
    name: rules.name ?? "",
    sources: draftSources(rules.sources),
    leaveOut: draftSources(effectiveExclusions(rules)),
    filters: {
      genres: filters?.genres ?? [],
      yearFrom: filters?.yearFrom ?? null,
      yearTo: filters?.yearTo ?? null,
      minMinutes: filters?.minRuntimeMinutes ?? null,
      maxMinutes: filters?.maxRuntimeMinutes ?? null,
      only: onlyKindOf(filters),
      maxRating: rules.maxRating,
    },
    order,
    seriesCap: uncapped
      ? null
      : caps === null
        ? DEFAULT_SERIES_CAP
        : effectiveSeries(caps),
    filmCap: uncapped
      ? null
      : caps === null
        ? DEFAULT_FILM_CAP
        : effectiveFilm(caps),
    kept,
    tier: tierOfNumber(number),
    number,
    numberChosen: false,
    origin: null,
    seed: rules.seed,
    adult: isAdultMarked(rules),
  };
}

/** The `kind` filter in the builder's words. */
export function onlyKindOf(filters: Filters | null): OnlyKind | null {
  if (filters === null || filters.kind === null) return null;
  return filters.kind === "movie" ? "films" : "shows";
}

// Null for a year range or a studio: the builder cannot show it (it is a kept item).
function bareSourceOf(source: Source): Omit<DraftSource, "label"> | null {
  switch (source.kind) {
    case "library":
    case "collection":
      return { kind: source.kind, key: source.id };
    case "series":
      return { kind: "show", key: source.id };
    case "item":
      return { kind: "pick", key: source.id };
    case "genre":
    case "tag":
      return { kind: source.kind, key: source.name };
    case "studio":
    case "yearRange":
      return null;
  }
}

/** Which of a rules value's settings the builder cannot show. */
function keptItemsOf(rules: ChannelRules): readonly KeptItem[] {
  const mode = orderingMode(rules);
  const exclusions = effectiveExclusions(rules);
  const items: KeptItem[] = [];
  if (
    mode === "chronological" ||
    mode === "randomInOrder" ||
    mode === "curated"
  ) {
    items.push({ kind: "order", mode });
  }
  for (const source of rules.sources) {
    if (source.kind === "yearRange") {
      items.push({ kind: "years", from: source.from, to: source.to });
    } else if (source.kind === "studio") {
      items.push({ kind: "studioSource", name: source.name });
    }
  }
  for (const source of exclusions) {
    if (source.kind === "studio") {
      items.push({ kind: "studioExclusion", name: source.name });
    }
  }
  if (mode === "shuffle" && effectiveCaps(rules) === null) {
    items.push({ kind: "noCaps" });
  }
  const hours = effectiveEpochHours(rules.timing);
  if (hours !== EPOCH_HOURS) items.push({ kind: "epochHours", hours });
  const n = effectiveBlockLength(rules.timing);
  if (n !== 1) items.push({ kind: "blockLength", n });
  if (effectiveAlignToGrid(rules.timing)) items.push({ kind: "backToBackOff" });
  if (fillerMode(rules) !== "none") items.push({ kind: "filler" });
  if (hasOtherSettings(rules)) items.push({ kind: "otherSettings" });
  return items;
}

// Anything left that the builder would write differently: extras, a year-range exclusion, a theme filter or per-kind
// runtime, a curated tunable, a filler object that does nothing, or timing the builder writes otherwise.
function hasOtherSettings(rules: ChannelRules): boolean {
  const ordering = rules.ordering;
  return (
    hasExtras(rules) ||
    timingDiffers(rules.timing) ||
    effectiveExclusions(rules).some((s) => s.kind === "yearRange") ||
    (rules.filters !== null && filtersUsesVersion3(rules.filters)) ||
    (ordering !== null &&
      (ordering.repeatGapMinutes !== null ||
        ordering.pairUpToMinutes !== null)) ||
    (rules.filler !== null && fillerMode(rules) === "none")
  );
}

function hasExtras(rules: ChannelRules): boolean {
  const filters = rules.filters;
  const nested: readonly (JsonObject | undefined)[] = [
    ...rules.sources.map((s) => s.extras),
    ...effectiveExclusions(rules).map((s) => s.extras),
    filters?.extras,
    filters?.yearsExtras,
    filters?.runtimeExtras,
    filters?.episodeRuntimeExtras,
    filters?.movieRuntimeExtras,
    rules.ordering?.extras,
    rules.ordering?.caps?.extras,
    rules.timing.extras,
    rules.timing.broadcastDay.extras,
  ];
  return (
    [...rules.extras.keys()].some((key) => key !== ADULT_MARK_KEY) ||
    nested.some((extras) => extras !== undefined && extras.size > 0)
  );
}

function timingDiffers(timing: Timing): boolean {
  return (
    timing.graceHours !== null ||
    timing.gridMinutes !== null ||
    timing.minRuntimeSeconds !== null ||
    effectiveStart(timing.broadcastDay) !== LineupDefaults.DAY_START
  );
}
