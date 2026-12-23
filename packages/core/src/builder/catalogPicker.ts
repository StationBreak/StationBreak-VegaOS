// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { foldMatcherName } from "../engine/lineup/theme";
import { trimWhitespace } from "../model/kotlinText";
import { cleanStudioName, foldNameAscii } from "../model/nameFold";
import {
  canonicalIdOrNull,
  type CanonicalId,
  type CollectionNames,
  type RuleSnapshot,
} from "../model/types";
import { codePoints } from "../rules/vocabulary";
import type { DraftSource } from "./channelDraft";

// Ported from the reference's `CatalogPicker.kt` and `CatalogQueries.kt` (Fire v1.0.0): what the channel builder's
// pickers list. Fire reads its saved library; here it is the rule snapshot of the chosen libraries.

/** One row of a picker: the `key` the rules store and the `label` the viewer sees. */
export interface PickerEntry {
  readonly key: string;
  readonly label: string;
}

/** A show or film found by name; `year` is the film's production year, null for a show or when unknown. */
export interface TitleHit {
  readonly id: CanonicalId;
  readonly name: string;
  readonly kind: "show" | "film";
  readonly year: number | null;
}

const SEARCH_MIN = 2;
const SEARCH_MAX = 64;
const SEARCH_LIMIT = 30;

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const byFold = (a: string, b: string) =>
  compare(foldNameAscii(a), foldNameAscii(b)) || compare(a, b);

/** `entries` as a picker lists them: by folded name. */
export function sortedByName(
  entries: readonly PickerEntry[],
): readonly PickerEntry[] {
  return [...entries].sort(
    (a, b) => byFold(a.label, b.label) || compare(a.key, b.key),
  );
}

/** The library's collections that have a name. */
export function pickerCollections(
  names: CollectionNames,
): readonly PickerEntry[] {
  return sortedByName(
    [...names.ids].flatMap((id) => {
      const label = names.get(id);
      return label === null ? [] : [{ key: id, label }];
    }),
  );
}

// One entry per folded name (the fold the rules match by), under its first spelling in plain string order.
function namedEntries(
  snapshot: RuleSnapshot,
  field: "genres" | "tags",
): readonly PickerEntry[] {
  const chosen = new Map<string, string>();
  for (const held of [...snapshot.items, ...snapshot.series.values()]) {
    for (const name of held[field]) {
      if (name === "") continue;
      const key = foldNameAscii(name);
      const kept = chosen.get(key);
      if (kept === undefined || name < kept) chosen.set(key, name);
    }
  }
  return sortedByName(
    [...chosen.values()].map((name) => ({ key: name, label: name })),
  );
}

/** The distinct genres of the library's items and series. */
export function pickerGenres(snapshot: RuleSnapshot): readonly PickerEntry[] {
  return namedEntries(snapshot, "genres");
}

/** The distinct tags of the library's items and series. */
export function pickerTags(snapshot: RuleSnapshot): readonly PickerEntry[] {
  return namedEntries(snapshot, "tags");
}

/**
 * Shows and films whose name contains `text` (ASCII case aside), at most 30, by folded name. `text` is 2 to 64 code
 * points, trimmed; anything else finds nothing.
 */
export function searchTitles(
  snapshot: RuleSnapshot,
  text: string,
): readonly TitleHit[] {
  const trimmed = trimWhitespace(text);
  const points = codePoints(trimmed);
  if (points < SEARCH_MIN || points > SEARCH_MAX) return [];
  const wanted = foldNameAscii(trimmed);
  const found: TitleHit[] = [];
  const offer = (
    id: CanonicalId,
    name: string | null,
    kind: TitleHit["kind"],
    year: number | null,
  ) => {
    if (name !== null && foldNameAscii(name).includes(wanted)) {
      found.push({ id, name, kind, year });
    }
  };
  for (const series of snapshot.series.values()) {
    offer(series.id, series.name, "show", null);
  }
  for (const { item, name } of snapshot.items) {
    if (item.kind === "Movie") {
      offer(item.id, name, "film", item.productionYear);
    }
  }
  // Fire takes the first 30 by stored name, then sorts them by folded name.
  return found
    .sort((a, b) => compare(a.name, b.name) || compare(a.id, b.id))
    .slice(0, SEARCH_LIMIT)
    .sort((a, b) => byFold(a.name, b.name) || compare(a.id, b.id));
}

/**
 * The words for `sources`: a library by the server's name (`libraryNames`, by ID), a collection by its name, a show or
 * a picked film by its title. A source the library no longer has gets its key, so nothing is blank. The map is keyed
 * by the objects given.
 */
export function sourceLabelsOf<S extends Omit<DraftSource, "label">>(
  snapshot: RuleSnapshot,
  collections: CollectionNames,
  libraryNames: ReadonlyMap<string, string>,
  sources: readonly S[],
): ReadonlyMap<S, string> {
  const films = new Map(
    snapshot.items.flatMap(({ item, name }) =>
      item.kind === "Movie" ? [[item.id, name] as const] : [],
    ),
  );
  const named = ({ kind, key }: S): string | null => {
    if (kind === "library") return libraryNames.get(key) ?? null;
    const id = canonicalIdOrNull(key);
    if (id === null) return null;
    if (kind === "collection") return collections.get(id);
    if (kind === "show") return snapshot.series.get(id)?.name ?? null;
    return kind === "pick" ? (films.get(id) ?? null) : null;
  };
  return new Map(
    sources.map((source) => [source, named(source) ?? source.key]),
  );
}

/**
 * The spelling to show for each studio of `names`: rules may hold a studio folded, so each is mapped back to the
 * smallest cleaned spelling among the library's studios with the same fold. One the library lacks is shown as stored.
 */
export function studioSpellingsOf(
  snapshot: RuleSnapshot,
  names: readonly string[],
): ReadonlyMap<string, string> {
  const held = new Map<string, string>();
  if (names.length > 0) {
    for (const { studios } of [
      ...snapshot.items,
      ...snapshot.series.values(),
    ]) {
      for (const raw of studios) {
        const spelling = cleanStudioName(raw);
        const key = foldMatcherName(spelling);
        const known = held.get(key);
        if (known === undefined || spelling < known) held.set(key, spelling);
      }
    }
  }
  return new Map(
    names.map((name) => [name, held.get(foldMatcherName(name)) ?? name]),
  );
}
