// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/**
 * The Kotlin `GroupRules.kt`: which group an item belongs to in the version 2 orders (docs/rules-format.md, "Groups").
 */

import type {
  CanonicalId,
  FilmCollections,
  ScheduleItem,
} from "../model/types";
import type { Caps, TitleWeights } from "../model/schedule";

/** What kind of group an item belongs to in the version 2 orders. */
export const GROUP_KINDS = ["Series", "Collection", "Single"] as const;

export type GroupKind = (typeof GROUP_KINDS)[number];

/**
 * Which group an item belongs to in the version 2 orders: a series, a collection of films, or the item alone. `films`
 * maps a film to its collection, already resolved to the smallest named collection ID, so no rule here depends on the
 * rest of the pool.
 */
export interface GroupRules {
  readonly films: FilmCollections;
  /** The weight of each title: only the `curated` walk reads it. */
  readonly weights: TitleWeights;
}

/** [films] and [weights] as a [GroupRules]. */
export function groupRulesOf(
  films: FilmCollections,
  weights: TitleWeights,
): GroupRules {
  return { films, weights };
}

/** The series of an episode, else the film's collection, else the item's own ID. */
export function groupId(rules: GroupRules, item: ScheduleItem): CanonicalId {
  return item.seriesId ?? collectionOf(rules, item) ?? item.id;
}

/** The kind of the group [groupId] names: a series, a collection, or the item on its own. */
export function groupKind(rules: GroupRules, item: ScheduleItem): GroupKind {
  if (item.seriesId !== null) return "Series";
  return collectionOf(rules, item) === null ? "Single" : "Collection";
}

/** Only a film is in a collection: another item stays on its own, whatever the map says. */
function collectionOf(
  rules: GroupRules,
  item: ScheduleItem,
): CanonicalId | null {
  const isFilm = item.kind === "Movie";
  return isFilm ? rules.films.get(item.id) : null;
}

/**
 * How many items of the group may play in a row: the series cap, the film cap, or 1 for an item on its own (the Kotlin
 * `GroupRules.cap`).
 */
export function groupCap(
  rules: GroupRules,
  item: ScheduleItem,
  caps: Caps,
): number {
  const kind = groupKind(rules, item);
  if (kind === "Series") return caps.series;
  if (kind === "Collection") return caps.film;
  return 1;
}
