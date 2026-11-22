// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { POOL_OPEN } from "../poolPolicy";
import {
  type CanonicalId,
  type RuleCollection,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
} from "../../model/types";
import { RULES_VOCABULARY } from "../../rules/vocabulary";
import {
  effectiveExclusions,
  type ChannelRules,
  type Source,
} from "../../rules/types";
import { evaluateNaive } from "../../testing/naivePool";
import { SeededGen, forAllCases } from "../../testing/seededGen";
import { LIB, Src, episode, idOf, movie, rules } from "../../testing/snapshots";
import { evaluatePool } from "../poolEvaluator";

// Ported from PoolPropertyTest.kt. The evaluator against the naive reference, written from the doc, on 1,000 seeded
// random inputs. The generators draw in the order the Kotlin ones do, so each seed makes the case it made there.

const names = [
  "Comedy",
  "comedy",
  "COMEDY",
  "Drama",
  "drama",
  "Sci-Fi",
  "Sci-Fi ",
  "İstanbul",
];
const ratings: (string | null)[] = [
  null,
  "",
  " ",
  "NR",
  "Unrated",
  "G",
  "PG",
  "pg",
  "PG-13",
  "R",
  "TV-Y7",
  "TV-MA",
  "junk",
  "NC-17",
];
const ceilings = [...RULES_VOCABULARY.RATINGS].sort();
const libs = [LIB, idOf(0xb0)];
const seasons = Array.from({ length: 3 }, (_, it) => idOf(0x200 + it));

function maybe<T>(gen: SeededGen, percent: number, value: T): T | null {
  return gen.chance(percent) ? value : null;
}

function someNames(gen: SeededGen): string[] {
  return Array.from({ length: gen.nextIntIn(0, 3) }, () => gen.pick(names));
}

function failClosedNames(rulesOf: ChannelRules, snap: RuleSnapshot): boolean {
  const byName = effectiveExclusions(rulesOf).some(
    (it) => it.kind === "genre" || it.kind === "tag",
  );
  const ghost = snap.items.some((it) => {
    const id = it.item.seriesId;
    return it.item.kind === "Episode" && id !== null && !snap.series.has(id);
  });
  return byName && ghost;
}

function snapshotOf(gen: SeededGen): RuleSnapshot {
  const seriesIds = Array.from({ length: gen.nextIntIn(1, 4) }, (_, it) =>
    idOf(0x100 + it),
  );
  const series: RuleSeries[] = seriesIds.map((id) => ({
    id,
    officialRating: gen.pick(ratings),
    genres: someNames(gen),
    tags: someNames(gen),
    studios: [],
    name: null,
    providerIds: new Map(),
  }));
  // One series is sometimes missing from the map though episodes point to it.
  const held = gen.chance(30) ? series.slice(1) : series;
  const items = Array.from({ length: gen.nextIntIn(0, 40) }, (_, it) =>
    itemOf(gen, idOf(0x1000 + it), seriesIds),
  );
  const itemIds = items.map((it) => it.item.id);
  const collections = Array.from({ length: gen.nextIntIn(0, 3) }, (_, it) =>
    collectionOf(gen, idOf(0x300 + it), itemIds, seriesIds),
  );
  const libraries = gen.chance(80) ? new Set(libs) : new Set([LIB]);
  return {
    cutoffMs: 0n,
    libraries,
    items,
    series: new Map(held.map((it) => [it.id, it])),
    collections: new Map(collections.map((it) => [it.id, it])),
    collectionsSynced: gen.chance(50),
  };
}

function itemOf(
  gen: SeededGen,
  id: CanonicalId,
  seriesIds: readonly CanonicalId[],
): RuleItem {
  const library = gen.pick(libs);
  const rating = gen.pick(ratings);
  const genres = someNames(gen);
  const tags = someNames(gen);
  const year = gen.chance(25) ? null : gen.nextIntIn(1985, 2005);
  if (gen.chance(50)) {
    return movie(id, {
      library,
      rating,
      genres,
      tags,
      year,
      deletedAtMs: maybe(gen, 20, 1_000n),
    });
  }
  const seriesId = gen.chance(10) ? null : gen.pick(seriesIds);
  const season = maybe(gen, 60, gen.pick(seasons));
  return episode(id, seriesId, {
    seasonId: season,
    library,
    rating,
    genres,
    tags,
    year,
    deletedAtMs: maybe(gen, 20, 1_000n),
  });
}

function collectionOf(
  gen: SeededGen,
  id: CanonicalId,
  itemIds: readonly CanonicalId[],
  seriesIds: readonly CanonicalId[],
): RuleCollection {
  // Members are drawn from the same IDs whatever their kind, so a movie ID may sit under "episodes".
  function members(from: readonly CanonicalId[]): Set<CanonicalId> {
    if (from.length === 0) return new Set();
    return new Set(
      Array.from({ length: gen.nextIntIn(0, 4) }, () => gen.pick(from)),
    );
  }
  const movies = members(itemIds);
  const episodes = members(itemIds);
  const seriesMembers = members(seriesIds);
  const seasonMembers = members(seasons);
  return {
    id,
    movies,
    episodes,
    series: seriesMembers,
    seasons: seasonMembers,
    name: null,
  };
}

function rulesOf(gen: SeededGen): ChannelRules {
  const seriesIds = Array.from({ length: 5 }, (_, it) => idOf(0x100 + it));
  const collectionIds = Array.from({ length: 4 }, (_, it) => idOf(0x300 + it));

  function source(): Source {
    switch (gen.nextInt(6)) {
      case 0:
        return Src.library(gen.pick([...libs, idOf(0xc0)]));
      case 1:
        return Src.series(gen.pick(seriesIds));
      case 2:
        return Src.collection(gen.pick(collectionIds));
      case 3:
        return Src.genre(gen.pick(names));
      case 4:
        return Src.tag(gen.pick(names));
      default: {
        const from = gen.nextIntIn(1985, 2005);
        return Src.yearRange(from, from + gen.nextIntIn(0, 10));
      }
    }
  }
  const sources = Array.from({ length: gen.nextIntIn(1, 4) }, () => source());
  const exclusions = Array.from({ length: gen.nextIntIn(0, 3) }, () =>
    source(),
  );
  const ceiling = gen.chance(60) ? gen.pick(ceilings) : null;
  const chosen =
    exclusions.length > 0 ? exclusions : gen.chance(50) ? null : exclusions;
  return rules(sources, { exclusions: chosen, maxRating: ceiling });
}

describe("PoolProperty", () => {
  it("theEvaluatorEqualsTheNaiveReference", () => {
    let unresolvedExclusionCases = 0;
    let failClosedNameCases = 0;
    forAllCases("pool", 0x504f4f4cn, 1000, (gen) => {
      const snap = snapshotOf(gen);
      const rulesValue = rulesOf(gen);
      const pool = evaluatePool(rulesValue, snap, POOL_OPEN);
      const naive = evaluateNaive(rulesValue, snap);
      expect(pool.items).toEqual(naive.items);
      expect(pool.counts.matchedBySource).toEqual(naive.matchedBySource);
      expect(pool.counts.excluded).toBe(naive.excluded);
      expect(pool.counts.blockedByCeiling).toBe(naive.blockedByCeiling);
      expect(pool.counts.episodesWithUnknownSeries).toBe(
        naive.episodesWithUnknownSeries,
      );
      expect(pool.counts.unresolvedSources).toEqual(naive.unresolvedSources);
      expect(pool.counts.unresolvedExclusions).toEqual(
        naive.unresolvedExclusions,
      );
      if (naive.unresolvedExclusions.length > 0) unresolvedExclusionCases++;
      if (failClosedNames(rulesValue, snap)) failClosedNameCases++;
      expect(pool.counts.collectionsSynced).toBe(snap.collectionsSynced);
    });
    // The generators must reach the fail-closed paths, or the comparison above proves nothing about them.
    expect(unresolvedExclusionCases).toBeGreaterThan(50);
    expect(failClosedNameCases).toBeGreaterThan(50);
  });
});
