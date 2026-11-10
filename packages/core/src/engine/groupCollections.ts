// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { cleanStudioName, foldNameAscii } from "../model/nameFold";
import type { CanonicalId, RuleSnapshot, ScheduleItem } from "../model/types";
import { canonicalIdOrNull, FilmCollections } from "../model/types";
import type { ChannelRules } from "../rules/types";
import { effectiveCaps, orderingMode } from "../rules/types";

/**
 * The film-to-collection side input of a day build (docs/rules-format.md, "Groups in version 2", and the franchise map
 * of `curated`).
 */

/**
 * Film ID to collection ID for the films of `pool` that are member movies of a collection named in `rules.sources`,
 * each under the smallest such collection ID (compared as its 32 ASCII bytes). A collection that is only an exclusion,
 * one the channel does not name, and one missing from `snapshot` group nothing; episodes are never in the map. The map
 * is empty unless the mode reads it: `rotation` or a capped `shuffle`.
 *
 * For `curated` it is the franchise map: every film of `pool` that is a member movie of any collection of `snapshot`
 * whose name is a box set's (`isBoxSet`), named by the channel or not, under the smallest such collection ID.
 */
export function groupCollectionsOf(
  rules: ChannelRules,
  snapshot: RuleSnapshot,
  pool: readonly ScheduleItem[],
): FilmCollections {
  const curated = orderingMode(rules) === "curated";
  if (!curated && effectiveCaps(rules) === null) {
    return FilmCollections.of(new Map<CanonicalId, CanonicalId>());
  }
  const films = new Set<string>();
  for (const item of pool) if (item.kind === "Movie") films.add(item.id);
  const named: CanonicalId[] = [];
  if (curated) {
    for (const collection of snapshot.collections.values()) {
      if (isBoxSet(collection.name)) named.push(collection.id);
    }
  } else {
    const seen = new Set<CanonicalId>();
    for (const source of rules.sources) {
      if (source.kind !== "collection") continue;
      // A source ID that is not a canonical ID names no collection, as the snapshot's are keyed by canonical ID.
      const id = canonicalIdOrNull(source.id);
      if (id === null || seen.has(id)) continue;
      seen.add(id);
      named.push(id);
    }
  }
  // Smallest ID first, so the first collection to claim a film is the smallest one that has it.
  named.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const map = new Map<CanonicalId, CanonicalId>();
  for (const id of named) {
    const members = snapshot.collections.get(id);
    if (members === undefined) continue;
    for (const film of members.movies) {
      if (films.has(film) && !map.has(film)) map.set(film, id);
    }
  }
  return FilmCollections.of(map);
}

/**
 * Whether a collection name is a box set's for the franchise map (docs/rules-format.md, "curated"): under the studio
 * clean (which trims) and the ASCII fold, it ends with a space and `collection`. No name is not one.
 */
export function isBoxSet(name: string | null): boolean {
  return (
    name !== null &&
    foldNameAscii(cleanStudioName(name)).endsWith(" collection")
  );
}
