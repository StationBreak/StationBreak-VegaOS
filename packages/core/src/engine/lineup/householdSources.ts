// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { canonicalIdOrNull, type RuleSnapshot } from "../../model/types";
import type { ChannelRules, Source } from "../../rules/types";
import { foldMatcherName } from "./theme";

/**
 * "Household" collections are the ones a person made, as against the ones a server makes: a server's end in
 * " Collection". With "Use my collections" off, a starter's household-only collection sources are left out
 * (`HouseholdSources.kt`).
 */
const SERVER_SUFFIX = " collection";

/**
 * True when `collectionName` (null: this TV holds none) does not end in " Collection" once folded the way the reference
 * folds it: `NameMatcher.fold`, the studio clean then the ASCII fold (`foldMatcherName`), so trailing whitespace or
 * invisible characters after " Collection" do not make a server's collection household-only.
 */
export function isHouseholdOnly(collectionName: string | null): boolean {
  return (
    collectionName === null ||
    !foldMatcherName(collectionName).endsWith(SERVER_SUFFIX)
  );
}

/**
 * `rules` without the collection sources whose collection, named in `snapshot`, is household-only; `rules` itself when
 * none is dropped, and null when no source is left. A collection the snapshot lacks (before a full collection pass)
 * has no name and counts as household-only; it resolves to nothing then anyway.
 */
export function withoutHouseholdCollections(
  rules: ChannelRules,
  snapshot: RuleSnapshot,
): ChannelRules | null {
  const kept: Source[] = [];
  for (const source of rules.sources) {
    if (source.kind === "collection") {
      // A rules id is 32 lower-case hex, so it is canonical; an id that somehow is not names no collection.
      const id = canonicalIdOrNull(source.id);
      const name =
        id === null ? null : (snapshot.collections.get(id)?.name ?? null);
      if (isHouseholdOnly(name)) continue;
    }
    kept.push(source);
  }
  if (kept.length === rules.sources.length) return rules;
  if (kept.length === 0) return null;
  return { ...rules, sources: kept };
}
