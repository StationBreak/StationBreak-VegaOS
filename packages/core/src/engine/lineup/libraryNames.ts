// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  type CanonicalId,
  type CollectionNames,
  type RuleSnapshot,
} from "../../model/types";
import { runSync, type Steps } from "../stepping";
import { NO_EXTRAS, type Source } from "../../rules/types";
import { Chunker } from "./curation/chunking";
import { foldMatcherName, matcherMatches, type NameMatcher } from "./theme";

/** The natural order of two strings: code unit by code unit, which is Kotlin's `String.compareTo`. */
function compareText(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

type FoldedNames = readonly (readonly [CanonicalId, string])[];

/**
 * The names a library holds, which a themed recipe is matched against: collections by name (from `collections`),
 * studios, and titles (series and films) from `snapshot`. Every answer is in a fixed order, so equal inputs in any
 * order give equal answers. Names are folded once each, on the first call that needs them (the Kotlin `by lazy`), and
 * the folded names are reused by every later call; no regex.
 */
export class LibraryNames {
  private readonly snapshot: RuleSnapshot;
  private readonly collectionNameSource: CollectionNames;
  private seriesNamesCache: FoldedNames | null = null;
  private filmNamesCache: FoldedNames | null = null;
  private studioKeysCache: readonly string[] | null = null;
  private collectionNamesCache: FoldedNames | null = null;

  constructor(snapshot: RuleSnapshot, collections: CollectionNames) {
    this.snapshot = snapshot;
    this.collectionNameSource = collections;
  }

  // Series, then films, each in ID order; a null name is not held.
  private get seriesNames(): FoldedNames {
    if (this.seriesNamesCache === null) {
      const out: [CanonicalId, string][] = [];
      const entries = [...this.snapshot.series.entries()].sort((a, b) =>
        compareText(a[0], b[0]),
      );
      for (const entry of entries) {
        const name = entry[1].name;
        if (name !== null) out.push([entry[0], foldMatcherName(name)]);
      }
      this.seriesNamesCache = out;
    }
    return this.seriesNamesCache;
  }

  private get filmNames(): FoldedNames {
    return this.filmNamesCache ?? runSync(this.filmNamesSteps(new Chunker()));
  }

  private *filmNamesSteps(chunk: Chunker): Steps<FoldedNames> {
    if (this.filmNamesCache === null) {
      const out: [CanonicalId, string][] = [];
      for (const entry of this.snapshot.items) {
        const name = entry.name;
        if (name !== null && entry.item.kind === "Movie") {
          out.push([entry.item.id, foldMatcherName(name)]);
        }
        if (chunk.due()) yield "names-films";
      }
      out.sort((a, b) => compareText(a[0], b[0]));
      this.filmNamesCache = out;
    }
    return this.filmNamesCache;
  }

  // The folded studio names (studio clean, then ASCII fold) held by items and series, once each, in ascending order.
  private get studioKeys(): readonly string[] {
    return this.studioKeysCache ?? runSync(this.studioKeysSteps(new Chunker()));
  }

  private *studioKeysSteps(chunk: Chunker): Steps<readonly string[]> {
    if (this.studioKeysCache === null) {
      const out = new Set<string>();
      for (const entry of this.snapshot.items) {
        addStudios(out, entry.studios);
        if (chunk.due()) yield "names-studios";
      }
      for (const series of this.snapshot.series.values()) {
        addStudios(out, series.studios);
      }
      this.studioKeysCache = [...out].sort(compareText);
    }
    return this.studioKeysCache;
  }

  /**
   * Folds the film and studio names now, as steps (a pass over every item each, yielding about every
   * `CURATION_CHUNK_ITEMS` items), so a later call that needs them reads the cache and a paced caller does not spend one
   * step on both passes. The snapshot must not be mutated while it is paused.
   */
  *warmSteps(): Steps<void> {
    const chunk = new Chunker();
    yield* this.filmNamesSteps(chunk);
    yield* this.studioKeysSteps(chunk);
  }

  // The collections in the collection names' ID order with their folded names; a null name is not held.
  private get collectionNames(): FoldedNames {
    if (this.collectionNamesCache === null) {
      const out: [CanonicalId, string][] = [];
      for (const id of this.collectionNameSource.ids) {
        const name = this.collectionNameSource.get(id);
        if (name !== null) out.push([id, foldMatcherName(name)]);
      }
      this.collectionNamesCache = out;
    }
    return this.collectionNamesCache;
  }

  /** The IDs of the collections whose name `match`es, in ascending ID order. */
  collections(match: NameMatcher): CanonicalId[] {
    const out: CanonicalId[] = [];
    for (const pair of this.collectionNames) {
      if (matcherMatches(match, pair[1])) out.push(pair[0]);
    }
    return out;
  }

  /**
   * The studios `match`es, in ascending order. Each is the folded name (`foldMatcherName`), not a spelling the library
   * holds: a studio source matches under the same fold, so what airs is the same, and the rules do not change when an
   * item with another spelling of a studio is added.
   */
  studios(match: NameMatcher): string[] {
    const keys: string[] = [];
    for (const key of this.studioKeys) {
      if (matcherMatches(match, key)) keys.push(key);
    }
    return keys;
  }

  /** A series source for every series whose name `match`es, then an item source for every film, each in ID order. */
  titles(match: NameMatcher): Source[] {
    const out: Source[] = [];
    for (const pair of this.seriesNames) {
      if (matcherMatches(match, pair[1])) {
        out.push({ kind: "series", id: pair[0], extras: NO_EXTRAS });
      }
    }
    for (const pair of this.filmNames) {
      if (matcherMatches(match, pair[1])) {
        out.push({ kind: "item", id: pair[0], extras: NO_EXTRAS });
      }
    }
    return out;
  }
}

function addStudios(into: Set<string>, names: readonly string[]): void {
  for (const raw of names) {
    const key = foldMatcherName(raw);
    if (key.length > 0) into.add(key);
  }
}
