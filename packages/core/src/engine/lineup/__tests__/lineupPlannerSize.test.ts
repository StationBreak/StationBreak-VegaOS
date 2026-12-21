// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  canonicalId,
  CollectionNames,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
} from "../../../model/types";
import { SERVER, USER } from "../../../testing/catalogFixtures";
import { nextDayStart } from "../../../testing/plannerFixtures";
import {
  SyntheticLibrary,
  type SyntheticItem,
} from "../../../synthetic/syntheticLibrary";
import { LineupPlanner } from "../lineupPlanner";
import { StarterCatalog } from "../starterCatalog";

// Ported from LineupPlannerSizeTest.kt (a JVM test in the reference): a size guard: the whole starter catalog planned
// against a 15,000-item synthetic library, twice (first setup, then a refresh). Every recipe's pool is evaluated once
// per call, so this is about a hundred single passes. It guards against an accidental per-item loop over the recipes,
// not a benchmark.

const ITEMS = 15_000;
const LIMIT_MS = 10_000;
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

function snapshotOf(library: SyntheticLibrary): RuleSnapshot {
  const media = [...library.items()].filter(
    (i) => i.kind === "Movie" || i.kind === "Episode",
  );
  const items = media.map(ruleItemOf);
  // A series takes its genres and rating from its first episode.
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
    items,
    series,
    collections: new Map(),
    collectionsSynced: true,
  };
}

describe("LineupPlanner size", () => {
  it("theFullCatalogAgainstFifteenThousandItemsIsFast", () => {
    const snapshot = snapshotOf(new SyntheticLibrary(ITEMS));
    const names = new CollectionNames(new Map());
    const began = process.hrtime.bigint();
    const first = LineupPlanner.plan(
      null,
      SERVER,
      USER,
      0,
      snapshot,
      names,
      1n,
      nextDayStart(1n),
    );
    const refreshed = LineupPlanner.plan(
      first,
      SERVER,
      USER,
      0,
      snapshot,
      names,
      2n,
      nextDayStart(2n),
    );
    const elapsedMs = Number((process.hrtime.bigint() - began) / 1_000_000n);
    const on = refreshed.channels.filter((c) => c.state === "on").length;
    console.log(
      `LineupPlannerSizeTest: ${StarterCatalog.recipes.length} recipes, ${snapshot.items.length} items, ` +
        `${on} on, finalised ${refreshed.finalised}, two plans in ${elapsedMs} ms`,
    );
    // "the synthetic library fills enough recipes to finalise"
    expect(first.finalised).toBe(true);
    // `took ${elapsedMs} ms, limit ${LIMIT_MS} ms`
    expect(elapsedMs).toBeLessThan(LIMIT_MS);
  }, 120_000);
});
