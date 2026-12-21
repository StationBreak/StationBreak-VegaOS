// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  canonicalId,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
} from "../model/types";
import { SyntheticLibrary, type SyntheticItem } from "../synthetic/syntheticLibrary";

// A rule snapshot of a synthetic library (movies and episodes only; a series takes its genres and rating from its first
// episode), the one conversion the planner size test, the demo lineup and the demo guide share. Synthetic data only.

const LONG_MAX = 9_223_372_036_854_775_807n;

function ruleItemOf(media: SyntheticItem): RuleItem {
  const episode = media.kind === "Episode";
  return {
    item: {
      id: canonicalId(media.id),
      kind: episode ? "Episode" : "Movie",
      runtimeMs: media.runtimeMs ?? 0n,
      createdAtMs: media.createdAtMs,
      deletedAtMs: null,
      premiereDate: null,
      productionYear: media.productionYear,
      seriesId: media.seriesId === null ? null : canonicalId(media.seriesId),
      seasonNumber: media.seasonNumber,
      episodeNumber: media.episodeNumber,
    },
    libraryId: canonicalId(media.parentId),
    seasonId: null,
    officialRating: media.officialRating,
    genres: media.genres,
    tags: media.tags,
    studios: [],
    name: null,
  };
}

/** The rule snapshot of a synthetic library (or of the first `size` items of the default one). */
export function syntheticSnapshot(source: number | SyntheticLibrary): RuleSnapshot {
  const library = typeof source === "number" ? new SyntheticLibrary(source) : source;
  const media = [...library.items()].filter(
    (i) => i.kind === "Movie" || i.kind === "Episode",
  );
  const series = new Map<ReturnType<typeof canonicalId>, RuleSeries>();
  for (const m of media) {
    if (m.seriesId === null) continue;
    const id = canonicalId(m.seriesId);
    if (series.has(id)) continue;
    series.set(id, {
      id,
      officialRating: m.officialRating,
      genres: m.genres,
      tags: m.tags,
      studios: [],
      name: null,
      providerIds: new Map(),
    });
  }
  return {
    cutoffMs: LONG_MAX,
    libraries: new Set([canonicalId(library.libraryId)]),
    items: media.map(ruleItemOf),
    series,
    collections: new Map(),
    collectionsSynced: true,
  };
}
