// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's source picker as data (Fire `SourcePicker.kt`): what each tab lists from the run's library, and
// ticking.

import {
  foldNameAscii,
  pickerCollections,
  pickerGenres,
  pickerTags,
  searchTitles,
  sortedByName,
  sourceLabelsOf,
  type DraftSource,
  type RuleSnapshot,
  type CollectionNames,
} from "@stationbreak/core";

export interface ChannelLibrary {
  readonly snapshot: RuleSnapshot;
  readonly collectionNames: CollectionNames;
  /** The server's names for its libraries, by ID: undefined while they are read, null when they can't be. */
  readonly libraryNames?: ReadonlyMap<string, string> | null;
}

/** The words for `sources` by `library`'s names; one it cannot name gets its key. */
export function labelsFor<S extends Omit<DraftSource, "label">>(
  library: ChannelLibrary,
  sources: readonly S[],
): ReadonlyMap<S, string> {
  return sourceLabelsOf(
    library.snapshot,
    library.collectionNames,
    library.libraryNames ?? new Map(),
    sources,
  );
}

export type SourceTab = "library" | "collection" | "tag" | "genre" | "title";

export const SOURCE_TABS: readonly (readonly [SourceTab, string])[] = [
  ["library", "Libraries"],
  ["collection", "Collections"],
  ["tag", "Tags"],
  ["genre", "Genres"],
  ["title", "Choose shows and films"],
];

/** A row of a tab: the source it ticks, and the words it is listed under. */
export interface SourceRow {
  readonly source: DraftSource;
  readonly text: string;
}

/** What `tab` lists; the titles tab lists what `search` finds. */
export function sourceRows(
  library: ChannelLibrary,
  tab: SourceTab,
  search: string,
): readonly SourceRow[] {
  if (tab === "title") {
    return searchTitles(library.snapshot, search).map((hit) => ({
      source: {
        kind: hit.kind === "show" ? "show" : "pick",
        key: hit.id,
        label: hit.name,
      },
      text: hit.name,
    }));
  }
  const entries =
    tab === "library"
      ? // The libraries the run loaded, which are those chosen (Fire `libraries`).
        sortedByName(
          [...library.snapshot.libraries].flatMap((id) => {
            const label = library.libraryNames?.get(id);
            return label === undefined ? [] : [{ key: id, label }];
          }),
        )
      : tab === "collection"
        ? pickerCollections(library.collectionNames)
        : tab === "tag"
          ? pickerTags(library.snapshot)
          : pickerGenres(library.snapshot);
  return entries.map(({ key, label }) => ({
    source: { kind: tab, key, label },
    text: label,
  }));
}

// A tag or genre is a name the rules match with ASCII case aside (Fire `sameAs`).
export function sameSource(a: DraftSource, b: DraftSource): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind === "tag" || a.kind === "genre"
    ? foldNameAscii(a.key) === foldNameAscii(b.key)
    : a.key === b.key;
}

/** Ticks `source` if the list lacks it, else removes it. */
export function toggled(
  sources: readonly DraftSource[],
  source: DraftSource,
): readonly DraftSource[] {
  return sources.some((s) => sameSource(s, source))
    ? sources.filter((s) => !sameSource(s, source))
    : [...sources, source];
}

// What a source with only its ID for a label is called. That says nothing of whether the library still has it: its
// names may not have been read.
const UNNAMED: Partial<Record<DraftSource["kind"], string>> = {
  library: "A whole library",
  collection: "An unnamed collection",
  show: "An unnamed show",
  pick: "An unnamed film",
};

/** A source's words for the screen: its label, never its ID. */
const sourceName = (source: DraftSource): string =>
  (source.label === source.key ? UNNAMED[source.kind] : undefined) ??
  source.label;

/**
 * The rows of the `held` sources that `listed` lacks, so what a channel holds and the library no longer lists can
 * still be unticked.
 */
export function unlistedRows(
  held: readonly DraftSource[],
  listed: readonly SourceRow[],
): readonly SourceRow[] {
  return held
    .filter((h) => !listed.some((row) => sameSource(row.source, h)))
    .map((source) => ({ source, text: sourceName(source) }));
}

// The longest text the sheet's row draws before it says how many instead (Fire `SOURCES_FIT_CHARS`).
const SOURCES_FIT_CHARS = 90;

export function sourcesText(sources: readonly DraftSource[]): string {
  const joined = sources.map(sourceName).join(", ");
  if (joined.length <= SOURCES_FIT_CHARS) return joined;
  return sources.length === 1 ? "1 source" : `${sources.length} sources`;
}
