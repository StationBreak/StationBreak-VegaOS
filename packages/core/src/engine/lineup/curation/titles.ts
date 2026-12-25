// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId } from "../../../model/types";
import {
  ruleItemFoldedGenres,
  ruleItemFoldedStudios,
  ruleItemFoldedTags,
  ruleSeriesFoldedGenres,
  ruleSeriesFoldedStudios,
  ruleSeriesFoldedTags,
  scheduleItemGroupId,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
  type ScheduleItem,
} from "../../../model/types";
import { isBlank } from "../../../model/ids";
import { ratingRank } from "../../../rules/rating";
import { isMadeForKids, isSeriesMadeForKids } from "../../kidHold";
import { CurationTables } from "../curationTables";
import { foldMatcherName, matcherMatches, type NameMatcher } from "../theme";
import { isAdultRating } from "./adultRating";
import { runSync, type Steps } from "../../stepping";
import { Chunker } from "./chunking";
import { snapshotIndexOf } from "../../snapshotIndex";

/** How a title is made: live action, animation, or anime. The order is the Kotlin enum's ordinal order. */
export const TITLE_FORMATS = ["live", "animation", "anime"] as const;

export type TitleFormat = (typeof TITLE_FORMATS)[number];

/**
 * One title the curation homes: a series (all its episodes together) or a film or series-less episode. Names are the
 * stored ones, genres and tags and studios as the server gave them (series first, then episodes, distinct). Build one
 * by `build`.
 */
export interface Title {
  readonly id: CanonicalId;
  readonly isSeries: boolean;
  readonly genres: readonly string[];
  readonly tags: readonly string[];
  readonly studios: readonly string[];
  readonly rating: string | null;
  readonly format: TitleFormat;
  readonly madeForKids: boolean;
  readonly adultAnimation: boolean;
  /** Every rating of the title, its series' and each episode's, is an adult signal (`isAdultRating`; catalog 17, #1154). */
  readonly adultRated: boolean;
  /** The folded name of a series, or of a film (`foldMatcherName`): what a title anchor and a keep-out read (catalog 19). */
  readonly names: readonly string[];
}

const ADULT_RANK = 4;
const UNKNOWN_RANK = -1;

/** The titles of a snapshot. */
export const Titles = {
  /**
   * The titles of `items`, by ID, in the order each is first met in the snapshot. A series' ID is its title's ID; a
   * film and an episode with no series are their own. An episode whose series the snapshot lacks is grouped by its
   * series ID and judged on its own names. A title's facts come from the snapshot, not from `items`: a series takes
   * its own fields and those of every one of its episodes in the snapshot, in snapshot order, so which items are
   * passed, and in what order, changes no fact. One pass over the snapshot groups the wanted titles' entries.
   */
  of(
    snapshot: RuleSnapshot,
    items: Iterable<ScheduleItem>,
  ): Map<CanonicalId, Title> {
    return runSync(Titles.ofSteps(snapshot, items));
  },

  /**
   * `of`, as steps: the same work, yielding about every `CURATION_CHUNK_ITEMS` items counted across its loops (`chunk`, shared
   * with the caller's other loops when it gives one). The snapshot, the items and everything read from them must not be
   * mutated while the steps are paused: the loops hold them across yields.
   */
  *ofSteps(
    snapshot: RuleSnapshot,
    items: Iterable<ScheduleItem>,
    chunk: Chunker = new Chunker(),
  ): Steps<Map<CanonicalId, Title>> {
    const wanted = new Set<CanonicalId>();
    for (const item of items) {
      wanted.add(scheduleItemGroupId(item));
      if (chunk.due()) yield "titles-items";
    }
    const groups = new Map<CanonicalId, RuleItem[]>();
    for (const entry of snapshot.items) {
      if (chunk.due()) yield "titles-scan";
      const group = scheduleItemGroupId(entry.item);
      if (!wanted.has(group)) continue;
      const held = groups.get(group);
      if (held === undefined) {
        groups.set(group, [entry]);
      } else {
        held.push(entry);
      }
    }
    const titles = new Map<CanonicalId, Title>();
    // A title's facts depend on the snapshot alone, so the days reuse what planning read over the same items (#464).
    const held = snapshotIndexOf(snapshot).titles;
    for (const [id, entries] of groups) {
      let title = held.get(id);
      if (title === undefined) {
        const isSeries = entries[0].item.seriesId !== null;
        const series = isSeries ? (snapshot.series.get(id) ?? null) : null;
        title = build(id, isSeries, series, entries);
        held.set(id, title);
      }
      titles.set(id, title);
      if (chunk.due()) yield "titles-groups";
    }
    return titles;
  },
};

function build(
  id: CanonicalId,
  isSeries: boolean,
  series: RuleSeries | null,
  entries: readonly RuleItem[],
): Title {
  const genres = new Set<string>();
  const tags = new Set<string>();
  const studios = new Set<string>();
  if (series !== null) {
    for (const g of series.genres) genres.add(g);
    for (const t of series.tags) tags.add(t);
    for (const s of series.studios) studios.add(s);
  }
  for (const entry of entries) {
    for (const g of entry.genres) genres.add(g);
    for (const t of entry.tags) tags.add(t);
    for (const s of entry.studios) studios.add(s);
  }
  // `series?.officialRating ?: highestRating(entries)`: a series' own rating, even an empty one, wins.
  const rating: string | null =
    series?.officialRating ?? highestRating(entries);
  const folded = foldedOf(entries, series);
  const format = formatOf(folded);
  const rank = ratingRank(rating) ?? UNKNOWN_RANK;
  const adult =
    format === "animation" &&
    (rank >= ADULT_RANK ||
      matchesAny(CurationTables.ADULT_ANIMATION_NETWORKS, folded.studios));
  return {
    id,
    isSeries,
    genres: [...genres],
    tags: [...tags],
    studios: [...studios],
    rating,
    format,
    madeForKids: madeForKids(series, entries),
    adultAnimation: adult,
    adultRated: allAdultRated(series, entries),
    names: namesOf(series, entries),
  };
}

// The names a title anchor matches: a series' own, or each film's (an episode's own name is not the title's).
function namesOf(
  series: RuleSeries | null,
  entries: readonly RuleItem[],
): string[] {
  const raw: string[] = [];
  if (series !== null) {
    if (series.name !== null) raw.push(series.name);
  } else {
    for (const e of entries) {
      if (e.item.kind === "Movie" && e.name !== null) raw.push(e.name);
    }
  }
  return raw.map(foldMatcherName);
}

// MED fix (#1154): the series' rating decides for the hold, but a kids' episode under a TV-14 series, or one TV-14 episode
// among TV-Y ones, must not enter an adult channel on the genre alone. So the title shows the signal only when its series (if
// rated) and every episode that has a rating of its own is an adult signal, and an episode with no rating has the series' to
// lean on. A film, or an episode with no rated series, must be rated itself.
function allAdultRated(
  series: RuleSeries | null,
  entries: readonly RuleItem[],
): boolean {
  const seriesRating = nonBlank(series?.officialRating ?? null);
  if (seriesRating !== null && !isAdultRating(seriesRating)) return false;
  return entries.every((e) => {
    const own = nonBlank(e.officialRating);
    return own !== null ? isAdultRating(own) : seriesRating !== null;
  });
}

// Kotlin `takeIf { it.isNotBlank() }`.
function nonBlank(text: string | null): string | null {
  return text !== null && !isBlank(text) ? text : null;
}

// The highest-ranked episode rating, ties (and ratings off the ladder) by the smaller string, so neither the order
// nor the subset of episodes decides it. Null when no episode has one. Strings compare by UTF-16 code unit, as in
// Kotlin.
function highestRating(entries: readonly RuleItem[]): string | null {
  let best: string | null = null;
  let bestRank = UNKNOWN_RANK;
  for (const entry of entries) {
    const rating = entry.officialRating;
    if (rating === null) continue;
    const rank = ratingRank(rating) ?? UNKNOWN_RANK;
    const better =
      rank > bestRank || (rank === bestRank && rating < (best ?? ""));
    if (best === null || better) {
      best = rating;
      bestRank = rank;
    }
  }
  return best;
}

function madeForKids(
  series: RuleSeries | null,
  entries: readonly RuleItem[],
): boolean {
  if (series !== null) return isSeriesMadeForKids(series);
  let found = false;
  for (const entry of entries) found = found || isMadeForKids(entry, null);
  return found;
}

interface Folded {
  readonly genres: ReadonlySet<string>;
  readonly tags: ReadonlySet<string>;
  readonly studios: ReadonlySet<string>;
}

function foldedOf(
  entries: readonly RuleItem[],
  series: RuleSeries | null,
): Folded {
  const genres = new Set<string>();
  const tags = new Set<string>();
  const studios = new Set<string>();
  if (series !== null) {
    for (const g of ruleSeriesFoldedGenres(series)) genres.add(g);
    for (const t of ruleSeriesFoldedTags(series)) tags.add(t);
    for (const s of ruleSeriesFoldedStudios(series)) studios.add(s);
  }
  for (const entry of entries) {
    for (const g of ruleItemFoldedGenres(entry)) genres.add(g);
    for (const t of ruleItemFoldedTags(entry)) tags.add(t);
    for (const s of ruleItemFoldedStudios(entry)) studios.add(s);
  }
  return { genres, tags, studios };
}

function formatOf(f: Folded): TitleFormat {
  const animation = f.genres.has("animation");
  if (f.genres.has("anime") || f.tags.has("anime")) return "anime";
  if (animation && matchesAny(CurationTables.ANIME_STUDIOS, f.studios)) {
    return "anime";
  }
  return animation ? "animation" : "live";
}

function matchesAny(
  matchers: readonly NameMatcher[],
  foldedNames: Iterable<string>,
): boolean {
  for (const name of foldedNames) {
    for (const matcher of matchers) {
      if (matcherMatches(matcher, name)) return true;
    }
  }
  return false;
}
