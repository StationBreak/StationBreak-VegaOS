// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { cleanStudioName } from "../model/nameFold";
import { studioKey2 } from "../model/studioFold2";
import type { RuleItem, RuleSeries, RuleSnapshot } from "../model/types";
import {
  canonicalIdOrNull,
  ruleItemFoldedGenres,
  ruleItemFoldedStudios,
  ruleItemFoldedStudios2,
  ruleItemFoldedTags,
  ruleItemHasEmptyStudioKey2,
  ruleSeriesFoldedGenres,
  ruleSeriesFoldedStudios,
  ruleSeriesFoldedStudios2,
  ruleSeriesFoldedTags,
  ruleSeriesHasEmptyStudioKey2,
} from "../model/types";
import type { CanonicalId } from "../model/types";
import type { Title } from "./lineup/curation/titles";
import type { Source } from "../rules/types";
import type { Pool } from "./pool";
import { foldAscii } from "./nameMatch";
import type { Steps } from "./stepping";

/** How `SnapshotIndex.resolveSteps` reads a list of sources: the constructor flags of `SourceMatcher`. */
export interface MatchMode {
  readonly missingSeriesMatchesNames: boolean;
  readonly studioFold2: boolean;
  readonly emptyStudioKeyMatches: boolean;
}

type Lists = Map<string, number[]>;

type Names = (entry: RuleItem) => readonly string[];

type SeriesNames = (series: RuleSeries) => readonly string[];

function add(lists: Lists, key: string, item: number): void {
  const held = lists.get(key);
  if (held === undefined) lists.set(key, [item]);
  else if (held[held.length - 1] !== item) held.push(item);
}

/**
 * Items read between two yields while an index is built (the pool's chunk, `POOL_STEP_ITEMS`), so no step reads more. Each
 * loop reads an item once.
 */
export const INDEX_STEP_ITEMS = 128;

const LABEL = "snapshot-index";

// Ends a loop over `count` items: a loop that ran past a chunk yields for the part of one it did last, so the next loop's
// first chunk does not add to it. (A snapshot of less than a chunk is one step whatever it does.)
function* tail(count: number): Steps<void> {
  if (count > INDEX_STEP_ITEMS && count % INDEX_STEP_ITEMS !== 0) yield LABEL;
}

/**
 * Vega-only performance helper (#464); the Fire app has no counterpart. `SourceMatcher` answers "does this item match" and
 * is called once per item per channel, so a 52-channel plan over thousands of items spends its time re-reading each item's
 * names. This is the same question asked the other way round: built once per snapshot, it maps each key a source can name
 * (library, item, series, collection member, folded genre, tag or studio, year) to the indices, ascending, of the items
 * that key selects. `resolveSteps` then gives a list of sources their items by lookup, with no pass over the snapshot.
 *
 * It must agree with `SourceMatcher.scan` on every source kind (`snapshotIndex.test.ts` compares them); a kind added
 * there needs a case here. The tables are built on first use, in steps (`INDEX_STEP_ITEMS` items between yields), so a kind
 * no channel names is never indexed. Like the snapshot, it is read only: nothing in it changes after it is built.
 */
export class SnapshotIndex {
  private readonly snapshot: RuleSnapshot;

  private readonly itemCount: number;

  // Scratch for `resolveSteps`: the source a slot was last counted for, so an item reached twice counts once.
  private readonly lastSource: Int32Array;

  private token = 0;

  private byLibrary: Lists | null = null;

  private byId: Lists | null = null;

  // 1 for an episode, by item index; filled with `byId`.
  private episodeAt: Uint8Array | null = null;

  private bySeries: Lists | null = null;

  private bySeason: Lists | null = null;

  private genres: Lists | null = null;

  private tags: Lists | null = null;

  private studios1: Lists | null = null;

  private studios2: Lists | null = null;

  private emptyKey: number[] | null = null;

  private missingSeries: number[] | null = null;

  private years: Map<number, number[]> | null = null;

  private duplicateAt: number | null = null;

  /** Pools already evaluated over these items (`evaluatePoolSteps` keys and fills it); gone with the index. */
  readonly pools = new Map<string, Pool>();

  /** Curation's titles already worked out over these items (`Titles.ofSteps` fills it), by title ID. */
  readonly titles = new Map<CanonicalId, Title>();

  constructor(snapshot: RuleSnapshot) {
    this.snapshot = snapshot;
    this.itemCount = snapshot.items.length;
    this.lastSource = new Int32Array(this.itemCount);
  }

  /** True if this index was built over `snapshot`'s items, series and collections as they are now. */
  isFor(snapshot: RuleSnapshot): boolean {
    return (
      this.snapshot.items === snapshot.items &&
      this.snapshot.series === snapshot.series &&
      this.snapshot.collections === snapshot.collections &&
      this.itemCount === snapshot.items.length
    );
  }

  /**
   * The index of the first item whose ID an earlier item has, or -1 when every ID is unique. A snapshot is canonical, so
   * its IDs ascend and no hash set is needed; the set is built only from the first step out of order.
   */
  *firstDuplicateIdSteps(): Steps<number> {
    if (this.duplicateAt !== null) return this.duplicateAt;
    const items = this.snapshot.items;
    let found = -1;
    // The IDs so far while they ascend (so are unique), and from the first step out of order the set of all of them.
    const ascending: string[] = [];
    let seen: Set<string> | null = null;
    for (let i = 0; i < items.length && found < 0; i++) {
      const id = items[i].item.id;
      if (seen === null && (i === 0 || ascending[i - 1] < id)) {
        ascending.push(id);
      } else {
        seen ??= new Set(ascending);
        if (seen.has(id)) found = i;
        else seen.add(id);
      }
      if ((i + 1) % INDEX_STEP_ITEMS === 0) yield LABEL;
    }
    yield* tail(items.length);
    this.duplicateAt = found;
    return found;
  }

  /**
   * For each source `i` of `sources`, adds to `counts[i]` the number of items it matches (when `counts` is given), and sets
   * `flags[item]` to 1 for each item any source matches: the numbers `SourceMatcher.tally` gives item by item. Builds the
   * tables the sources need first, in steps.
   */
  *resolveSteps(
    sources: readonly Source[],
    mode: MatchMode,
    flags: Uint8Array,
    counts: Int32Array | null,
  ): Steps<void> {
    yield* this.prepare(sources, mode);
    for (let index = 0; index < sources.length; index++) {
      this.token++;
      const hit = (item: number): void => {
        if (this.lastSource[item] === this.token) return;
        this.lastSource[item] = this.token;
        flags[item] = 1;
        if (counts !== null) counts[index]++;
      };
      this.collect(sources[index], mode, hit);
    }
  }

  // Builds the tables `sources` will read, so `collect` reads no item.
  private *prepare(sources: readonly Source[], mode: MatchMode): Steps<void> {
    for (let index = 0; index < sources.length; index++) {
      switch (sources[index].kind) {
        case "library":
          yield* this.libraryTable();
          break;
        case "item":
          yield* this.idTable();
          break;
        case "series":
          yield* this.seriesTable();
          break;
        case "studio":
          if (mode.studioFold2) {
            yield* this.studioTable2();
            if (mode.emptyStudioKeyMatches) yield* this.emptyKeyTable();
          } else {
            yield* this.studioTable1();
          }
          break;
        case "genre":
          yield* this.genreTable();
          if (mode.missingSeriesMatchesNames) yield* this.missingTable();
          break;
        case "tag":
          yield* this.tagTable();
          if (mode.missingSeriesMatchesNames) yield* this.missingTable();
          break;
        case "yearRange":
          yield* this.yearTable();
          break;
        case "collection":
          yield* this.idTable();
          yield* this.seriesTable();
          yield* this.seasonTable();
          break;
      }
    }
  }

  private collect(
    source: Source,
    mode: MatchMode,
    hit: (item: number) => void,
  ): void {
    switch (source.kind) {
      case "library":
        each(this.byLibrary?.get(source.id), hit);
        break;
      case "item":
        each(this.byId?.get(source.id), hit);
        break;
      case "series":
        each(this.bySeries?.get(source.id), hit);
        break;
      case "studio": {
        const key = mode.studioFold2
          ? studioKey2(source.name)
          : cleanStudioName(source.name);
        if (key.length > 0) {
          const table = mode.studioFold2 ? this.studios2 : this.studios1;
          each(table?.get(foldAscii(key)), hit);
        } else if (mode.studioFold2 && mode.emptyStudioKeyMatches) {
          each(this.emptyKey, hit);
        }
        break;
      }
      case "genre":
        each(this.genres?.get(foldAscii(source.name)), hit);
        if (mode.missingSeriesMatchesNames) each(this.missingSeries, hit);
        break;
      case "tag":
        each(this.tags?.get(foldAscii(source.name)), hit);
        if (mode.missingSeriesMatchesNames) each(this.missingSeries, hit);
        break;
      case "yearRange":
        if (this.years !== null) {
          for (const [year, items] of this.years) {
            if (year >= source.from && year <= source.to) each(items, hit);
          }
        }
        break;
      case "collection": {
        const id = canonicalIdOrNull(source.id);
        const members =
          id === null ? undefined : this.snapshot.collections.get(id);
        if (members === undefined) break;
        for (const film of members.movies) this.collectOfKind(film, false, hit);
        for (const episode of members.episodes) {
          this.collectOfKind(episode, true, hit);
        }
        for (const member of members.series) {
          each(this.bySeries?.get(member), hit);
        }
        for (const season of members.seasons) {
          each(this.bySeason?.get(season), hit);
        }
        break;
      }
    }
  }

  // The items with this ID that are, or are not, episodes.
  private collectOfKind(
    id: string,
    episodes: boolean,
    hit: (item: number) => void,
  ): void {
    const held = this.byId?.get(id);
    const kinds = this.episodeAt;
    if (held === undefined || kinds === null) return;
    for (let i = 0; i < held.length; i++) {
      if ((kinds[held[i]] === 1) === episodes) hit(held[i]);
    }
  }

  private *libraryTable(): Steps<void> {
    if (this.byLibrary !== null) return;
    const lists: Lists = new Map();
    const items = this.snapshot.items;
    for (let i = 0; i < items.length; i++) {
      add(lists, items[i].libraryId, i);
      if ((i + 1) % INDEX_STEP_ITEMS === 0) yield LABEL;
    }
    yield* tail(items.length);
    this.byLibrary = lists;
  }

  private *idTable(): Steps<void> {
    if (this.byId !== null) return;
    const lists: Lists = new Map();
    const items = this.snapshot.items;
    const kinds = new Uint8Array(items.length);
    for (let i = 0; i < items.length; i++) {
      const schedule = items[i].item;
      add(lists, schedule.id, i);
      if (schedule.kind === "Episode") kinds[i] = 1;
      if ((i + 1) % INDEX_STEP_ITEMS === 0) yield LABEL;
    }
    yield* tail(items.length);
    this.episodeAt = kinds;
    this.byId = lists;
  }

  // The episodes of each series ID, whether or not the snapshot holds the series.
  private *seriesTable(): Steps<void> {
    if (this.bySeries !== null) return;
    const lists: Lists = new Map();
    const items = this.snapshot.items;
    for (let i = 0; i < items.length; i++) {
      const schedule = items[i].item;
      if (schedule.kind === "Episode" && schedule.seriesId !== null) {
        add(lists, schedule.seriesId, i);
      }
      if ((i + 1) % INDEX_STEP_ITEMS === 0) yield LABEL;
    }
    yield* tail(items.length);
    this.bySeries = lists;
  }

  private *seasonTable(): Steps<void> {
    if (this.bySeason !== null) return;
    const lists: Lists = new Map();
    const items = this.snapshot.items;
    for (let i = 0; i < items.length; i++) {
      const entry = items[i];
      if (entry.item.kind === "Episode" && entry.seasonId !== null) {
        add(lists, entry.seasonId, i);
      }
      if ((i + 1) % INDEX_STEP_ITEMS === 0) yield LABEL;
    }
    yield* tail(items.length);
    this.bySeason = lists;
  }

  private *genreTable(): Steps<void> {
    if (this.genres === null) {
      this.genres = yield* this.names(
        ruleItemFoldedGenres,
        ruleSeriesFoldedGenres,
      );
    }
  }

  private *tagTable(): Steps<void> {
    if (this.tags === null) {
      this.tags = yield* this.names(ruleItemFoldedTags, ruleSeriesFoldedTags);
    }
  }

  private *studioTable1(): Steps<void> {
    if (this.studios1 === null) {
      this.studios1 = yield* this.names(
        ruleItemFoldedStudios,
        ruleSeriesFoldedStudios,
      );
    }
  }

  private *studioTable2(): Steps<void> {
    if (this.studios2 === null) {
      this.studios2 = yield* this.names(
        ruleItemFoldedStudios2,
        ruleSeriesFoldedStudios2,
      );
    }
  }

  // Each folded name to the items that have it, or, for an episode, whose series (when the snapshot holds it) has it.
  private *names(own: Names, ofSeries: SeriesNames): Steps<Lists> {
    const lists: Lists = new Map();
    const items = this.snapshot.items;
    for (let i = 0; i < items.length; i++) {
      const entry = items[i];
      const folded = own(entry);
      for (let n = 0; n < folded.length; n++) add(lists, folded[n], i);
      const series = this.seriesOf(entry);
      if (series !== null) {
        const inherited = ofSeries(series);
        for (let n = 0; n < inherited.length; n++) add(lists, inherited[n], i);
      }
      if ((i + 1) % INDEX_STEP_ITEMS === 0) yield LABEL;
    }
    yield* tail(items.length);
    return lists;
  }

  // The series of an episode, when the snapshot holds it; null for a movie.
  private seriesOf(entry: RuleItem): RuleSeries | null {
    const schedule = entry.item;
    if (schedule.kind !== "Episode" || schedule.seriesId === null) return null;
    return this.snapshot.series.get(schedule.seriesId) ?? null;
  }

  private *emptyKeyTable(): Steps<void> {
    if (this.emptyKey !== null) return;
    const held: number[] = [];
    const items = this.snapshot.items;
    for (let i = 0; i < items.length; i++) {
      const entry = items[i];
      const series = this.seriesOf(entry);
      if (
        ruleItemHasEmptyStudioKey2(entry) ||
        (series !== null && ruleSeriesHasEmptyStudioKey2(series))
      ) {
        held.push(i);
      }
      if ((i + 1) % INDEX_STEP_ITEMS === 0) yield LABEL;
    }
    yield* tail(items.length);
    this.emptyKey = held;
  }

  // The episodes whose series ID is set and not in the snapshot.
  private *missingTable(): Steps<void> {
    if (this.missingSeries !== null) return;
    const held: number[] = [];
    const items = this.snapshot.items;
    for (let i = 0; i < items.length; i++) {
      const schedule = items[i].item;
      if (
        schedule.kind === "Episode" &&
        schedule.seriesId !== null &&
        !this.snapshot.series.has(schedule.seriesId)
      ) {
        held.push(i);
      }
      if ((i + 1) % INDEX_STEP_ITEMS === 0) yield LABEL;
    }
    yield* tail(items.length);
    this.missingSeries = held;
  }

  private *yearTable(): Steps<void> {
    if (this.years !== null) return;
    const byYear = new Map<number, number[]>();
    const items = this.snapshot.items;
    for (let i = 0; i < items.length; i++) {
      const year = items[i].item.productionYear;
      if (year !== null) {
        const held = byYear.get(year);
        if (held === undefined) byYear.set(year, [i]);
        else held.push(i);
      }
      if ((i + 1) % INDEX_STEP_ITEMS === 0) yield LABEL;
    }
    yield* tail(items.length);
    this.years = byYear;
  }
}

function each(
  items: readonly number[] | null | undefined,
  hit: (item: number) => void,
): void {
  if (items === undefined || items === null) return;
  for (let i = 0; i < items.length; i++) hit(items[i]);
}

// Keyed by the items array, which a snapshot derived with a new cut-off shares with the one it came from.
const indexes = new WeakMap<object, SnapshotIndex>();

/** The index of `snapshot`, made on first use and kept as long as its items array is. */
export function snapshotIndexOf(snapshot: RuleSnapshot): SnapshotIndex {
  const held = indexes.get(snapshot.items);
  if (held !== undefined && held.isFor(snapshot)) return held;
  const built = new SnapshotIndex(snapshot);
  indexes.set(snapshot.items, built);
  return built;
}
