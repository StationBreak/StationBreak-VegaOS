// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's source picker as data (Fire `SourcePicker.kt`): what each tab lists from the run's library, and
// ticking. No Libraries tab: a run holds no library names.

import {
  foldNameAscii,
  pickerCollections,
  pickerGenres,
  pickerTags,
  searchTitles,
  type DraftSource,
  type RuleSnapshot,
  type CollectionNames,
} from "@stationbreak/core";

export interface ChannelLibrary {
  readonly snapshot: RuleSnapshot;
  readonly collectionNames: CollectionNames;
}

export type SourceTab = "collection" | "tag" | "genre" | "title";

export const SOURCE_TABS: readonly (readonly [SourceTab, string])[] = [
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
    tab === "collection"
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

/**
 * The rows of the `held` sources that `listed` lacks, so what a channel holds and the library no longer lists can
 * still be unticked. A collection with no name left is said to be one, never shown by its ID.
 */
export function unlistedRows(
  held: readonly DraftSource[],
  listed: readonly SourceRow[],
): readonly SourceRow[] {
  return held
    .filter((h) => !listed.some((row) => sameSource(row.source, h)))
    .map((source) => ({
      source,
      text:
        source.kind === "collection" && source.label === source.key
          ? "A collection no longer listed"
          : source.label,
    }));
}

// The longest text the sheet's row draws before it says how many instead (Fire `SOURCES_FIT_CHARS`).
const SOURCES_FIT_CHARS = 90;

export function sourcesText(sources: readonly DraftSource[]): string {
  const joined = sources.map((s) => s.label).join(", ");
  if (joined.length <= SOURCES_FIT_CHARS) return joined;
  return sources.length === 1 ? "1 source" : `${sources.length} sources`;
}
