// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { foldNameAscii } from "../../../model/nameFold";
import type {
  CanonicalId,
  RuleItem,
  RuleSnapshot,
  ScheduleItem,
} from "../../../model/types";
import { scheduleItemGroupId } from "../../../model/types";
import { SourceMatcher } from "../../sourceMatcher";
import { runSync, type Steps } from "../../stepping";
import type { Recipe } from "../recipe";
import { foldMatcherName, type NameMatcher } from "../theme";
import { Chunker } from "./chunking";
import type { CurationChannel } from "./curation";
import { foldedDistinct, idSourcesOf, matchesAny } from "./curationLanes";
import type { Title } from "./titles";

// Ported from AdultSignal.kt (`isAdultRating` is in `adultRating.ts`): the adult-signal rule of a recipe with `Theme.adultSignalOnGenreEntry` (catalog 17, #1154), read
// by `admits`.

export function wantsAdultSignal(recipe: Recipe): boolean {
  return recipe.theme?.adultSignalOnGenreEntry === true;
}

// A title the recipe's genre brings in shows an adult signal when every rated part of it is PG-13 / TV-14 or higher
// (`Title.adultRated`; an unrated one has none), or when it reaches the channel another way: a tag source, a theme studio or
// studio anchor, or an anchor.
export function hasAdultSignal(
  recipe: Recipe,
  title: Title,
  anchored: ReadonlySet<CanonicalId>,
): boolean {
  if (title.adultRated || anchored.has(title.id)) return true;
  const theme = recipe.theme;
  const tags = foldedDistinct(
    recipe.sources.flatMap((s) => (s.kind === "tag" ? [s.name] : [])),
  );
  const studioMatchers: NameMatcher[] = [
    ...(theme?.themeStudios ?? []),
    ...(theme?.anchors ?? [])
      .filter((a) => a.kind === "studio")
      .map((a) => a.match),
  ];
  return (
    title.tags.some((t) => tags.includes(foldNameAscii(t))) ||
    matchesAny(studioMatchers, title.studios.map(foldMatcherName))
  );
}

/**
 * The titles of `pool` that an anchor of `channel` (a collection, series or item source of its rules) brings in; empty unless
 * the recipe asks for an adult signal, the only rule that reads it. Studio anchors are read by name instead. As steps, so the
 * lane build can pause in it; `anchoredGroups` is the same work at once.
 */
export function* anchoredGroupsSteps(
  snapshot: RuleSnapshot,
  channel: CurationChannel,
  pool: readonly ScheduleItem[],
  chunk: Chunker = new Chunker(),
): Steps<Set<CanonicalId>> {
  const out = new Set<CanonicalId>();
  const idSources = wantsAdultSignal(channel.recipe)
    ? idSourcesOf(channel.rules.sources)
    : [];
  if (idSources.length === 0) return out;
  const matcher = new SourceMatcher(idSources, snapshot);
  const ids = new Set<CanonicalId>();
  for (const item of pool) {
    ids.add(item.id);
    if (chunk.due()) yield "anchored-pool";
  }
  for (const entry of snapshot.items) {
    if (chunk.due()) yield "anchored-scan";
    if (!ids.has(entry.item.id)) continue;
    const seriesId = entry.item.seriesId;
    const series =
      seriesId === null ? null : (snapshot.series.get(seriesId) ?? null);
    if (matcher.matches(entry as RuleItem, series)) {
      out.add(scheduleItemGroupId(entry.item));
    }
  }
  return out;
}

/** `anchoredGroupsSteps`, at once. */
export function anchoredGroups(
  snapshot: RuleSnapshot,
  channel: CurationChannel,
  pool: readonly ScheduleItem[],
): Set<CanonicalId> {
  return runSync(anchoredGroupsSteps(snapshot, channel, pool));
}
