// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  canonicalId,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
  type ScheduleItem,
} from "../model/types";
import { ratingRank } from "../rules/rating";
import {
  effectiveExclusions,
  type ChannelRules,
  type Source,
} from "../rules/types";

// A port of NaivePool.kt (a test file in the reference), the reference the property test compares the evaluator with.
// It is written straight from docs/rules-format.md ("Items and the pool", rules 1 to 4 as amended on 2026-10-19, and
// "String matching") and from nothing in the evaluator.
//
// It must NEVER be "optimised": no precomputed sets, no maps, no early exits shared with the evaluator. For each item
// it loops over every source and every exclusion, and it reads the amended rule 4 itself. It uses `ratingRank` for the
// tier lookup and for nothing else. Its speed does not matter. Its being obviously like the doc does.

/** What the reference works out. The fields are the ones the evaluator's counts also carry. */
export interface NaiveResult {
  readonly items: readonly ScheduleItem[];
  readonly matchedBySource: readonly number[];
  readonly excluded: number;
  readonly blockedByCeiling: number;
  readonly episodesWithUnknownSeries: number;
  readonly unresolvedSources: readonly number[];
  readonly unresolvedExclusions: readonly number[];
}

export function evaluateNaive(
  rules: ChannelRules,
  snapshot: RuleSnapshot,
): NaiveResult {
  const kept: ScheduleItem[] = [];
  const matchedBySource: number[] = rules.sources.map(() => 0);
  let excluded = 0;
  let blocked = 0;
  let unknown = 0;
  const unresolvedExclusionList = unresolvedExclusions(rules, snapshot);
  for (const entry of snapshot.items) {
    let matchesAny = false;
    rules.sources.forEach((source, index) => {
      if (matchesSource(source, entry, snapshot, false)) {
        matchedBySource[index] = matchedBySource[index] + 1;
        matchesAny = true;
      }
    });
    if (!matchesAny) continue;
    // Rule 3 as amended: when an exclusion that is a collection cannot be checked (it is not in the snapshot),
    // nothing airs, so every item that matched a source is excluded.
    let excludedHere = unresolvedExclusionList.length > 0;
    for (const exclusion of effectiveExclusions(rules)) {
      if (matchesSource(exclusion, entry, snapshot, true)) excludedHere = true;
    }
    if (excludedHere) {
      excluded++;
      continue;
    }
    const item = entry.item;
    const seriesId = item.seriesId;
    if (
      item.kind === "Episode" &&
      seriesId !== null &&
      snapshot.series.get(seriesId) === undefined
    ) {
      unknown++;
    }
    if (!passesCeilingNaive(entry, snapshot, rules.maxRating)) {
      blocked++;
      continue;
    }
    kept.push(item);
  }
  return {
    items: kept,
    matchedBySource,
    excluded,
    blockedByCeiling: blocked,
    episodesWithUnknownSeries: unknown,
    unresolvedSources: unresolvedSourceList(rules, snapshot),
    unresolvedExclusions: unresolvedExclusionList,
  };
}

function unresolvedSourceList(
  rules: ChannelRules,
  snapshot: RuleSnapshot,
): number[] {
  const out: number[] = [];
  rules.sources.forEach((source, index) => {
    const missing =
      source.kind === "collection" &&
      !snapshot.collections.has(canonicalId(source.id));
    if (missing) out.push(index);
  });
  return out;
}

function unresolvedExclusions(
  rules: ChannelRules,
  snapshot: RuleSnapshot,
): number[] {
  const out: number[] = [];
  effectiveExclusions(rules).forEach((exclusion, index) => {
    if (
      exclusion.kind === "collection" &&
      !snapshot.collections.has(canonicalId(exclusion.id))
    ) {
      out.push(index);
    }
  });
  return out;
}

// Rule 4. Written from the doc text, clause by clause.
function passesCeilingNaive(
  entry: RuleItem,
  snapshot: RuleSnapshot,
  maxRating: string | null,
): boolean {
  if (maxRating === null) return true;
  const ceiling = ratingRank(maxRating);
  if (ceiling === null) throw new Error("the ceiling is a ladder name");
  const own = entry.officialRating;
  const item = entry.item;
  if (item.kind === "Movie") return tierPasses(own, ceiling);
  // An episode with no series ID is checked on its own rating alone.
  const seriesId = item.seriesId;
  if (seriesId === null) return tierPasses(own, ceiling);
  // A series ID that is present, with no such series in the snapshot, fails closed.
  const series = snapshot.series.get(seriesId);
  if (series === undefined) return false;
  const seriesRating = series.officialRating;
  // (a) the effective rating is the own rating, or the series' when the own is none or the empty string.
  const effective = own === null || own === "" ? seriesRating : own;
  const a = tierPasses(effective, ceiling);
  // (b) the series' rating passes, when the series has one (anything but none or the empty string).
  const seriesHasOne = !(seriesRating === null || seriesRating === "");
  const b = seriesHasOne ? tierPasses(seriesRating, ceiling) : true;
  return a && b;
}

function tierPasses(rating: string | null, ceiling: number): boolean {
  const tier = ratingRank(rating);
  if (tier === null) return false;
  return tier <= ceiling;
}

// Rule 2.
function matchesSource(
  source: Source,
  entry: RuleItem,
  snapshot: RuleSnapshot,
  asExclusion: boolean,
): boolean {
  const item = entry.item;
  const isEpisode = item.kind === "Episode";
  const seriesId = item.seriesId;
  const seasonId = entry.seasonId;
  const series: RuleSeries | null =
    isEpisode && seriesId !== null
      ? (snapshot.series.get(seriesId) ?? null)
      : null;
  // Rule 3 as amended: a genre or tag exclusion removes an episode whose series ID is set but whose series is not in
  // the snapshot, whatever its own names are.
  const seriesMissing =
    asExclusion && isEpisode && seriesId !== null && series === null;
  switch (source.kind) {
    case "library":
      return entry.libraryId === source.id;
    case "series":
      return isEpisode && seriesId === source.id;
    case "item":
      return item.id === source.id;
    case "studio":
      throw new Error("format 3 is matched from Task 6");
    case "collection": {
      const found = snapshot.collections.get(canonicalId(source.id));
      if (found === undefined) return false;
      if (!isEpisode) return found.movies.has(item.id);
      return (
        found.episodes.has(item.id) ||
        (seriesId !== null && found.series.has(seriesId)) ||
        (seasonId !== null && found.seasons.has(seasonId))
      );
    }
    case "genre":
      return (
        seriesMissing ||
        hasName(entry.genres, source.name) ||
        (series !== null && hasName(series.genres, source.name))
      );
    case "tag":
      return (
        seriesMissing ||
        hasName(entry.tags, source.name) ||
        (series !== null && hasName(series.tags, source.name))
      );
    case "yearRange": {
      const year = item.productionYear;
      return year !== null && year >= source.from && year <= source.to;
    }
  }
}

function hasName(names: readonly string[], wanted: string): boolean {
  for (const name of names) {
    if (fold(name) === fold(wanted)) return true;
  }
  return false;
}

// Only A to Z become a to z; every other character stays exactly as it is.
function fold(text: string): string {
  let out = "";
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    out +=
      code >= 0x41 && code <= 0x5a
        ? String.fromCharCode(code + 0x20)
        : text[index];
  }
  return out;
}
