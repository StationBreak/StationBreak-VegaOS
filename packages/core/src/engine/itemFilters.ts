// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries, RuleSnapshot } from "../model/types";
import type { FilterKind, Filters, Source } from "../rules/types";
import { NO_EXTRAS } from "../rules/types";
import { SourceMatcher } from "./sourceMatcher";

/**
 * The `genres`, `tags`, `studios`, `notGenres`, `years` and `kind` parts of `filters` (docs/rules-format.md,
 * "Filters"): every part given must pass. Genres, tags and studios are matched as `genre`, `tag` and `studio` sources
 * are (any of the names, an episode also takes its series' names), by a `SourceMatcher` over synthetic entries.
 * `notGenres` passes an item that matches none of its genres, and fails closed on an episode whose series is missing.
 * The `runtime` part is not here: it is a pool condition of the scheduler. Built once per evaluation; `passes`
 * allocates nothing (no lambdas: ART 7.1 crash, #264).
 */
export class ItemFilters {
  private readonly genres: SourceMatcher | null;

  private readonly tags: SourceMatcher | null;

  private readonly studios: SourceMatcher | null;

  private readonly notGenres: SourceMatcher | null;

  private readonly yearFrom: number | null;

  private readonly yearTo: number | null;

  private readonly kind: FilterKind | null;

  // Studios match under studio fold 2 when `studioFold2` (a file that says `formatVersion` 4), else under fold 1; a
  // `studios` name whose fold 2 key is empty matches nothing.
  constructor(
    filters: Filters | null,
    snapshot: RuleSnapshot,
    studioFold2 = false,
  ) {
    const genres = filters === null ? null : filters.genres;
    this.genres =
      genres === null
        ? null
        : new SourceMatcher(nameSources("genre", genres), snapshot);

    const tags = filters === null ? null : filters.tags;
    this.tags =
      tags === null
        ? null
        : new SourceMatcher(nameSources("tag", tags), snapshot);

    const studios = filters === null ? null : filters.studios;
    this.studios =
      studios === null
        ? null
        : new SourceMatcher(
            nameSources("studio", studios),
            snapshot,
            false,
            studioFold2,
          );

    const notGenres = filters === null ? null : filters.notGenres;
    this.notGenres =
      notGenres === null
        ? null
        : new SourceMatcher(nameSources("genre", notGenres), snapshot, true);

    this.yearFrom = filters === null ? null : filters.yearFrom;
    this.yearTo = filters === null ? null : filters.yearTo;
    this.kind = filters === null ? null : filters.kind;
  }

  passes(entry: RuleItem, series: RuleSeries | null): boolean {
    return (
      this.passesKind(entry) &&
      this.passesYears(entry) &&
      (this.genres === null || this.genres.matches(entry, series)) &&
      (this.tags === null || this.tags.matches(entry, series)) &&
      (this.studios === null || this.studios.matches(entry, series)) &&
      (this.notGenres === null || !this.notGenres.matches(entry, series))
    );
  }

  private passesKind(entry: RuleItem): boolean {
    const wanted = this.kind;
    if (wanted === null) return true;
    const isMovie = entry.item.kind === "Movie";
    return wanted === "movie" ? isMovie : !isMovie;
  }

  // An item with no production year fails a year filter.
  private passesYears(entry: RuleItem): boolean {
    const from = this.yearFrom;
    const to = this.yearTo;
    if (from === null || to === null) return true;
    const year = entry.item.productionYear;
    return year !== null && year >= from && year <= to;
  }
}

/** `names` as source entries of `kind` (a `genre`, `tag` or `studio` source), each with no unknown fields. */
function nameSources(
  kind: "genre" | "tag" | "studio",
  names: readonly string[],
): readonly Source[] {
  const sources: Source[] = [];
  for (const name of names) {
    switch (kind) {
      case "genre":
        sources.push({ kind: "genre", name, extras: NO_EXTRAS });
        break;
      case "tag":
        sources.push({ kind: "tag", name, extras: NO_EXTRAS });
        break;
      case "studio":
        sources.push({ kind: "studio", name, extras: NO_EXTRAS });
        break;
    }
  }
  return sources;
}
