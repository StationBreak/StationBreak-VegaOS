// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelRules } from "../rules/types";
import {
  keepsOrder,
  keptInForce,
  onlyKindOf,
  shownFilmCap,
  shownSeriesCap,
  showsCaps,
  type ChannelDraft,
  type DraftSource,
  type KeptItem,
  type KeptOrder,
  type OnlyKind,
  type PlayOrder,
} from "./channelDraft";

// Ported from the reference's `RulesDescription.kt` and `PlaysRows.kt` (Fire v1.0.0): what a channel's rules say about
// what it plays, as structured values. Nothing here is text a viewer reads; a screen words each part.

/** How a channel plays, as the screens word it: a builder order, or one the builder has no control for. */
export type ShownOrder =
  | { readonly kind: "play"; readonly order: PlayOrder }
  | { readonly kind: "kept"; readonly mode: KeptOrder };

/** A runtime window in minutes; a side that is null is open. */
export interface MinuteWindow {
  readonly min: number | null;
  readonly max: number | null;
}

/** What narrows a pool beyond its sources. A part that is empty or null narrows nothing. */
export interface Narrowing {
  readonly genres: readonly string[];
  readonly notGenres: readonly string[];
  readonly tags: readonly string[];
  readonly studios: readonly string[];
  readonly yearFrom: number | null;
  readonly yearTo: number | null;
  readonly runtime: MinuteWindow | null;
  readonly episodeRuntime: MinuteWindow | null;
  readonly movieRuntime: MinuteWindow | null;
  readonly only: OnlyKind | null;
}

export interface RulesDescription {
  readonly sources: readonly DraftSource[];
  readonly leaveOut: readonly DraftSource[];
  /** What the builder has no picker for and that is in force. The block length is the timing's, so it is not here. */
  readonly kept: readonly KeptItem[];
  readonly narrowing: Narrowing;
  /** A rating-ladder name, or null. */
  readonly ceiling: string | null;
  readonly order: ShownOrder;
  /** Whether the caps mean anything; null caps are no limit. */
  readonly showsCaps: boolean;
  readonly seriesCap: number | null;
  readonly filmCap: number | null;
}

const window = (min: number | null, max: number | null): MinuteWindow | null =>
  min === null && max === null ? null : { min, max };

// The draft's own order, else a kept one, else Shuffle (as the edit sheet's row does).
function shownOrder(draft: ChannelDraft): ShownOrder {
  if (draft.order !== null) return { kind: "play", order: draft.order };
  if (keepsOrder(draft)) {
    for (const item of draft.kept) {
      if (item.kind === "order") return { kind: "kept", mode: item.mode };
    }
  }
  return { kind: "play", order: "shuffle" };
}

/**
 * The description of `rules`, with `draft` their draft (the sources' words and the studios' spelling filled in). The
 * narrowing is read from the rules, which hold filters that a draft cannot.
 */
export function describeRules(
  rules: ChannelRules,
  draft: ChannelDraft,
): RulesDescription {
  const filters = rules.filters;
  return {
    sources: draft.sources,
    leaveOut: draft.leaveOut,
    kept: keptInForce(draft).filter((item) => item.kind !== "blockLength"),
    narrowing: {
      genres: filters?.genres ?? [],
      notGenres: filters?.notGenres ?? [],
      tags: filters?.tags ?? [],
      studios: filters?.studios ?? [],
      yearFrom: filters?.yearFrom ?? null,
      yearTo: filters?.yearTo ?? null,
      runtime: window(
        filters?.minRuntimeMinutes ?? null,
        filters?.maxRuntimeMinutes ?? null,
      ),
      episodeRuntime: window(
        filters?.episodeMinRuntimeMinutes ?? null,
        filters?.episodeMaxRuntimeMinutes ?? null,
      ),
      movieRuntime: window(
        filters?.movieMinRuntimeMinutes ?? null,
        filters?.movieMaxRuntimeMinutes ?? null,
      ),
      only: onlyKindOf(filters),
    },
    ceiling: draft.filters.maxRating,
    order: shownOrder(draft),
    showsCaps: showsCaps(draft),
    seriesCap: shownSeriesCap(draft),
    filmCap: shownFilmCap(draft),
  };
}

/** A row of what a channel plays, as the properties sheet lists them, in that order. */
export type PlaysKind =
  | "genres"
  | "tags"
  | "collections"
  | "shows"
  | "titles"
  | "libraries"
  | "studios"
  | "years"
  | "always"
  | "never";

/** One thing a row lists: a name, a range of years, or "anything rated above" a rating-ladder name. */
export type PlaysItem =
  | { readonly kind: "name"; readonly text: string }
  | { readonly kind: "years"; readonly from: number; readonly to: number }
  | { readonly kind: "ratedAbove"; readonly rating: string };

export interface PlaysRow {
  readonly kind: PlaysKind;
  readonly items: readonly PlaysItem[];
}

const names = (texts: readonly string[]): PlaysItem[] =>
  texts.map((text) => ({ kind: "name", text }));

/**
 * What a channel plays as rows, each with anything in it: its sources by kind, then studios and years, the theme's
 * `anchors` ("always"), and what it never plays. The one list the sheet and the guide's channel box both word. A
 * leftovers channel has no description, only its ceiling.
 */
export function playsRowsOf(
  description: RulesDescription | null,
  anchors: readonly string[] = [],
  leftoversCeiling: string | null = null,
): readonly PlaysRow[] {
  const sources = description?.sources ?? [];
  const kept = description?.kept ?? [];
  const ceiling = description?.ceiling ?? leftoversCeiling;
  const labels = (kind: DraftSource["kind"]) =>
    names(sources.filter((s) => s.kind === kind).map((s) => s.label));
  const rows: readonly PlaysRow[] = [
    { kind: "genres", items: labels("genre") },
    { kind: "tags", items: labels("tag") },
    { kind: "collections", items: labels("collection") },
    { kind: "shows", items: labels("show") },
    { kind: "titles", items: labels("pick") },
    { kind: "libraries", items: labels("library") },
    {
      kind: "studios",
      items: names(
        kept.flatMap((k) => (k.kind === "studioSource" ? [k.name] : [])),
      ),
    },
    {
      kind: "years",
      items: kept.flatMap((k) =>
        k.kind === "years" ? [{ kind: "years", from: k.from, to: k.to }] : [],
      ),
    },
    { kind: "always", items: names(anchors) },
    {
      kind: "never",
      items: [
        ...names([
          ...(description?.leaveOut ?? []).map((s) => s.label),
          ...kept.flatMap((k) =>
            k.kind === "studioExclusion" ? [k.name] : [],
          ),
        ]),
        ...(ceiling === null
          ? []
          : [{ kind: "ratedAbove", rating: ceiling } as const]),
      ],
    },
  ];
  return rows.filter((row) => row.items.length > 0);
}
