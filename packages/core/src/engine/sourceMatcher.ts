// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { cleanStudioName } from "../model/nameFold";
import { studioKey2 } from "../model/studioFold2";
import type { RuleItem, RuleSeries, RuleSnapshot } from "../model/types";
import {
  canonicalIdOrNull,
  ruleItemFoldedGenres,
  ruleItemFoldedStudios,
  ruleItemFoldedStudios2,
  ruleItemHasEmptyStudioKey2,
  ruleItemFoldedTags,
  ruleSeriesFoldedGenres,
  ruleSeriesFoldedStudios,
  ruleSeriesFoldedStudios2,
  ruleSeriesHasEmptyStudioKey2,
  ruleSeriesFoldedTags,
} from "../model/types";
import type { Source } from "../rules/types";
import { NameSet } from "./nameMatch";

/**
 * Matches items against a list of sources or exclusions (docs/rules-format.md, "Items and the pool", rule 2). It is
 * built once from the list and the snapshot, so a lookup per item costs the item's own names and no loop over the
 * rules, except the year ranges.
 *
 * Every lookup table maps a key to the indices (into the list given) of the sources that key selects, so one structure
 * answers both "does anything match" and "which sources matched".
 *
 * With `missingSeriesMatchesNames` (used for exclusions, which fail closed: docs/rules-format.md, rule 3), a `genre` or
 * `tag` entry also matches an episode whose series ID is set but whose series is not in the snapshot, whatever its own
 * names are. Sources leave it off and use the episode's own names alone.
 *
 * With `studioFold2` (a file that says `formatVersion` 4: docs/adr/0026-studio-fold-2.md), a `studio` entry matches by
 * studio fold 2 keys (`studioKey2`, `ruleItemFoldedStudios2`); without it, by studio fold 1, as in versions 1 to 3.
 * Under fold 2 an entry whose key is empty matches nothing, unless `emptyStudioKeyMatches` (used for exclusions, the
 * empty-key rule of ADR-0026): then it matches every item that has, or whose series has, a studio whose key is empty.
 *
 * It is not thread-safe: `tally` keeps a scratch stamp so that one source is counted once per item. The per-item
 * methods use plain loops and allocate nothing (no lambdas in the per-item path: ART 7.1 crash, #264).
 */
export class SourceMatcher {
  private readonly missingSeriesMatchesNames: boolean;

  private readonly studioFold2: boolean;

  private readonly emptyStudioKeySources: Int32Array | null;

  private readonly byLibrary: ReadonlyMap<string, Int32Array>;

  private readonly byItem: ReadonlyMap<string, Int32Array>;

  private readonly bySeries: ReadonlyMap<string, Int32Array>;

  private readonly movieMembers: ReadonlyMap<string, Int32Array>;

  private readonly episodeMembers: ReadonlyMap<string, Int32Array>;

  private readonly seriesMembers: ReadonlyMap<string, Int32Array>;

  private readonly seasonMembers: ReadonlyMap<string, Int32Array>;

  private readonly genres: NameSet;

  private readonly tags: NameSet;

  private readonly studios: NameSet;

  private readonly yearFrom: Int32Array;

  private readonly yearTo: Int32Array;

  private readonly yearSource: Int32Array;

  private readonly allGenreSources: Int32Array | null;

  private readonly allTagSources: Int32Array | null;

  private readonly stamped: Int32Array;

  // Bumped once per `tally` call, which is once per item, so it reaches at most the number of items of one snapshot,
  // far below the largest integer. A matcher is built per evaluation, so it never outlives one pass.
  private stamp = 0;

  constructor(
    sources: readonly Source[],
    snapshot: RuleSnapshot,
    missingSeriesMatchesNames = false,
    studioFold2 = false,
    emptyStudioKeyMatches = false,
  ) {
    this.missingSeriesMatchesNames = missingSeriesMatchesNames;
    this.studioFold2 = studioFold2;
    const emptyStudioKeys: number[] = [];
    const library = new Index();
    const items = new Index();
    const series = new Index();
    const movies = new Index();
    const episodes = new Index();
    const seriesOfCollection = new Index();
    const seasons = new Index();
    const genreNames: string[] = [];
    const genreSources: number[] = [];
    const tagNames: string[] = [];
    const tagSources: number[] = [];
    const studioNames: string[] = [];
    const studioSources: number[] = [];
    const from: number[] = [];
    const to: number[] = [];
    const years: number[] = [];
    for (let index = 0; index < sources.length; index++) {
      const source = sources[index];
      switch (source.kind) {
        case "library":
          library.add(source.id, index);
          break;
        case "series":
          series.add(source.id, index);
          break;
        case "item":
          items.add(source.id, index);
          break;
        case "studio": {
          // Fold 1 cleans, then folds; fold 2 gives the key. A name that comes to nothing matches nothing, except a
          // fold 2 exclusion (the empty-key rule).
          const key = studioFold2
            ? studioKey2(source.name)
            : cleanStudioName(source.name);
          if (key.length > 0) {
            studioNames.push(key);
            studioSources.push(index);
          } else if (studioFold2 && emptyStudioKeyMatches) {
            emptyStudioKeys.push(index);
          }
          break;
        }
        case "genre":
          genreNames.push(source.name);
          genreSources.push(index);
          break;
        case "tag":
          tagNames.push(source.name);
          tagSources.push(index);
          break;
        case "yearRange":
          from.push(source.from);
          to.push(source.to);
          years.push(index);
          break;
        case "collection": {
          // A collection that is not in the snapshot selects nothing. A source ID that is not a canonical ID names no
          // collection, because the snapshot's collections are keyed by canonical ID.
          const id = canonicalIdOrNull(source.id);
          const members =
            id === null ? undefined : snapshot.collections.get(id);
          if (members !== undefined) {
            for (const film of members.movies) movies.add(film, index);
            for (const episode of members.episodes)
              episodes.add(episode, index);
            for (const member of members.series)
              seriesOfCollection.add(member, index);
            for (const season of members.seasons) seasons.add(season, index);
          }
          break;
        }
      }
    }
    this.byLibrary = library.freeze();
    this.byItem = items.freeze();
    this.bySeries = series.freeze();
    this.movieMembers = movies.freeze();
    this.episodeMembers = episodes.freeze();
    this.seriesMembers = seriesOfCollection.freeze();
    this.seasonMembers = seasons.freeze();
    this.genres = new NameSet(genreNames, Int32Array.from(genreSources));
    this.tags = new NameSet(tagNames, Int32Array.from(tagSources));
    this.studios = new NameSet(studioNames, Int32Array.from(studioSources));
    this.emptyStudioKeySources =
      emptyStudioKeys.length === 0 ? null : Int32Array.from(emptyStudioKeys);
    this.allGenreSources =
      genreSources.length === 0 ? null : Int32Array.from(genreSources);
    this.allTagSources =
      tagSources.length === 0 ? null : Int32Array.from(tagSources);
    this.yearFrom = Int32Array.from(from);
    this.yearTo = Int32Array.from(to);
    this.yearSource = Int32Array.from(years);
    this.stamped = new Int32Array(sources.length);
  }

  /** True if `entry` matches any source. `series` is the item's series when it has one in the snapshot, else null. */
  matches(entry: RuleItem, series: RuleSeries | null): boolean {
    return this.scan(entry, series, null);
  }

  /**
   * Adds one to `hits[i]` for every source `i` that `entry` matches (a source counts once per item, however many of
   * its names or members the item has), and returns true if any matched. `hits` has one slot per source.
   */
  tally(entry: RuleItem, series: RuleSeries | null, hits: Int32Array): boolean {
    this.stamp++;
    return this.scan(entry, series, hits);
  }

  // Every Source kind that the constructor indexes must be looked up here, or sources of that kind silently match
  // nothing. With hits == null the first match is enough and the scan stops. Otherwise it goes on, so every source is
  // counted.
  private scan(
    entry: RuleItem,
    series: RuleSeries | null,
    hits: Int32Array | null,
  ): boolean {
    const schedule = entry.item;
    const isEpisode = schedule.kind === "Episode";
    let any = false;

    if (this.mark(this.byLibrary.get(entry.libraryId), hits)) {
      if (hits === null) return true;
      any = true;
    }
    // An item source names a movie or an episode; the snapshot's items are only those, so an ID of anything else
    // matches nothing.
    if (this.mark(this.byItem.get(schedule.id), hits)) {
      if (hits === null) return true;
      any = true;
    }
    const seriesId = schedule.seriesId;
    if (isEpisode && seriesId !== null) {
      if (this.mark(this.bySeries.get(seriesId), hits)) {
        if (hits === null) return true;
        any = true;
      }
      if (this.mark(this.seriesMembers.get(seriesId), hits)) {
        if (hits === null) return true;
        any = true;
      }
    }
    const seasonId = entry.seasonId;
    if (
      isEpisode &&
      seasonId !== null &&
      this.mark(this.seasonMembers.get(seasonId), hits)
    ) {
      if (hits === null) return true;
      any = true;
    }
    const memberKind = isEpisode ? this.episodeMembers : this.movieMembers;
    if (this.mark(memberKind.get(schedule.id), hits)) {
      if (hits === null) return true;
      any = true;
    }
    const inherited = isEpisode ? series : null;
    if (
      !this.genres.isEmpty &&
      this.markNames(
        this.genres,
        ruleItemFoldedGenres(entry),
        inherited === null ? null : ruleSeriesFoldedGenres(inherited),
        hits,
      )
    ) {
      if (hits === null) return true;
      any = true;
    }
    if (
      !this.tags.isEmpty &&
      this.markNames(
        this.tags,
        ruleItemFoldedTags(entry),
        inherited === null ? null : ruleSeriesFoldedTags(inherited),
        hits,
      )
    ) {
      if (hits === null) return true;
      any = true;
    }
    if (this.markStudios(entry, inherited, hits)) {
      if (hits === null) return true;
      any = true;
    }
    const seriesIsMissing = isEpisode && seriesId !== null && series === null;
    if (this.missingSeriesMatchesNames && seriesIsMissing) {
      if (this.mark(this.allGenreSources, hits)) {
        if (hits === null) return true;
        any = true;
      }
      if (this.mark(this.allTagSources, hits)) {
        if (hits === null) return true;
        any = true;
      }
    }
    return this.markYear(schedule.productionYear, hits) || any;
  }

  private markYear(year: number | null, hits: Int32Array | null): boolean {
    if (year === null) return false;
    let any = false;
    for (let i = 0; i < this.yearSource.length; i++) {
      if (year >= this.yearFrom[i] && year <= this.yearTo[i]) {
        if (hits !== null) this.count(this.yearSource[i], hits);
        any = true;
        if (hits === null) break;
      }
    }
    return any;
  }

  // The studio entries `entry` matches (with its series' studios in `inherited`): by the fold 1 or the fold 2 keys,
  // and under fold 2 the empty-key entries when the item or its series has a studio whose key is empty.
  private markStudios(
    entry: RuleItem,
    inherited: RuleSeries | null,
    hits: Int32Array | null,
  ): boolean {
    const blankKeys = this.emptyStudioKeySources;
    // No studio entry at all: nothing to read from the item, and the folds are not worked out for it.
    if (this.studios.isEmpty && blankKeys === null) return false;
    const own = this.studioFold2
      ? ruleItemFoldedStudios2(entry)
      : ruleItemFoldedStudios(entry);
    const ofSeries =
      inherited === null
        ? null
        : this.studioFold2
          ? ruleSeriesFoldedStudios2(inherited)
          : ruleSeriesFoldedStudios(inherited);
    const named = this.markNames(this.studios, own, ofSeries, hits);
    if ((named && hits === null) || blankKeys === null) return named;
    const emptyKey =
      ruleItemHasEmptyStudioKey2(entry) ||
      (inherited !== null && ruleSeriesHasEmptyStudioKey2(inherited));
    return (emptyKey && this.mark(blankKeys, hits)) || named;
  }

  // `own` and `inherited` are folded names (`ruleItemFoldedGenres`, ...): folded once, not on every pass.
  private markNames(
    set: NameSet,
    own: readonly string[],
    inherited: readonly string[] | null,
    hits: Int32Array | null,
  ): boolean {
    if (set.isEmpty) return false;
    const fromOwn = this.markList(set, own, hits);
    // Without counts the first match is enough; with them the series' names are still tallied.
    const fromSeries =
      (hits !== null || !fromOwn) &&
      inherited !== null &&
      this.markList(set, inherited, hits);
    return fromOwn || fromSeries;
  }

  private markList(
    set: NameSet,
    names: readonly string[],
    hits: Int32Array | null,
  ): boolean {
    let any = false;
    for (let i = 0; i < names.length; i++) {
      if (this.mark(set.indicesOfFolded(names[i]), hits)) {
        if (hits === null) return true;
        any = true;
      }
    }
    return any;
  }

  // True if `indices` holds any source. With `hits` it also counts each of them once for the current item.
  private mark(
    indices: Int32Array | null | undefined,
    hits: Int32Array | null,
  ): boolean {
    // A missing key is "no source matches", whether the lookup says null or undefined.
    if (indices === null || indices === undefined) return false;
    if (hits !== null) {
      for (let i = 0; i < indices.length; i++) this.count(indices[i], hits);
    }
    return true;
  }

  private count(source: number, hits: Int32Array): void {
    if (this.stamped[source] !== this.stamp) {
      this.stamped[source] = this.stamp;
      hits[source]++;
    }
  }
}

// Builds a key -> source indices table. Used only while the matcher is built.
class Index {
  private readonly building = new Map<string, number[]>();

  add(key: string, source: number): void {
    const held = this.building.get(key);
    if (held === undefined) {
      const indices: number[] = [source];
      this.building.set(key, indices);
    } else {
      held.push(source);
    }
  }

  freeze(): ReadonlyMap<string, Int32Array> {
    const frozen = new Map<string, Int32Array>();
    for (const [key, indices] of this.building) {
      frozen.set(key, Int32Array.from(indices));
    }
    return frozen;
  }
}
