import { loadVectorFile } from "../../testing/vectors";
import { POOL_OPEN } from "../poolPolicy";
import {
  canonicalId,
  runtimeFilterAdmits,
  type RuleCollection,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
  type RuntimeFilter,
} from "../../model/types";
import {
  collection,
  episode,
  movie,
  series,
  snapshot,
} from "../../testing/snapshots";
import { readRulesText } from "../../rules/reader";
import type { ChannelRules } from "../../rules/types";
import { evaluatePool } from "../poolEvaluator";
import { groupCollectionsOf } from "../groupCollections";

type J = Record<string, unknown>;
interface VectorFile {
  cases: J[];
}

const str = (v: unknown): string => v as string;
const strOrNull = (v: unknown): string | null =>
  v === undefined || v === null ? null : (v as string);
const strings = (v: unknown): string[] =>
  v === undefined ? [] : (v as string[]);
const canon = (v: unknown) => canonicalId(str(v));
const canonOrNull = (v: unknown) =>
  v === null || v === undefined ? null : canon(v);

function itemOf(o: J): RuleItem {
  const options = {
    library: canon(o.libraryId),
    rating: strOrNull(o.officialRating),
    genres: strings(o.genres),
    tags: strings(o.tags),
    studios: strings(o.studios),
    year: (o.productionYear as number | null | undefined) ?? null,
    seasonId: canonOrNull(o.seasonId),
    ...(o.runtimeMs !== undefined
      ? { runtimeMs: BigInt(str(o.runtimeMs)) }
      : {}),
  };
  return o.kind === "movie"
    ? movie(canon(o.id), options)
    : episode(canon(o.id), canonOrNull(o.seriesId), options);
}

function seriesOf(o: J): RuleSeries {
  return series(canon(o.id), {
    rating: strOrNull(o.officialRating),
    genres: strings(o.genres),
    tags: strings(o.tags),
    studios: strings(o.studios),
  });
}

function collectionOf(o: J): RuleCollection {
  const ids = (v: unknown) => strings(v).map((s) => canon(s));
  return collection(canon(o.id), {
    movies: ids(o.movies),
    episodes: ids(o.episodes),
    series: ids(o.series),
    seasons: ids(o.seasons),
    name: strOrNull(o.name),
  });
}

function snapshotOf(c: J): RuleSnapshot {
  const list = (v: unknown) => (v === undefined ? [] : (v as J[]));
  return snapshot({
    items: list(c.items).map(itemOf),
    series: list(c.series).map(seriesOf),
    collections: list(c.collections).map(collectionOf),
    libraries: strings(c.libraries).map((s) => canon(s)),
  });
}

function rulesOf(
  c: J,
  formatVersion: number,
  mode: string | null,
): ChannelRules {
  const body: J = {
    formatVersion,
    seed: "0",
    sources: c.sources,
    timing: { broadcastDay: { utcOffsetMinutes: 0 } },
  };
  const exclusions = (c.exclusions as unknown[] | undefined) ?? [];
  if (exclusions.length > 0) body.exclusions = exclusions;
  if (c.maxRating !== undefined && c.maxRating !== null)
    body.maxRating = c.maxRating;
  if (c.filters !== undefined) body.filters = c.filters;
  if (mode !== null) body.ordering = { mode };
  const result = readRulesText(JSON.stringify(body));
  if (result.kind !== "ok") {
    throw new Error(
      `${str(c.name)}: rules did not read: ${JSON.stringify(result)}`,
    );
  }
  return result.rules;
}

function runtimeWindow(runtime: J): RuntimeFilter {
  const ms = (w: J | undefined, name: string): bigint | null =>
    w === undefined || w[name] === undefined
      ? null
      : BigInt(w[name] as number) * 60_000n;
  const episodeW = runtime.episode as J | undefined;
  const movieW = runtime.movie as J | undefined;
  return {
    minMs: ms(runtime, "minMinutes"),
    maxMs: ms(runtime, "maxMinutes"),
    episodeMinMs: ms(episodeW, "minMinutes"),
    episodeMaxMs: ms(episodeW, "maxMinutes"),
    movieMinMs: ms(movieW, "minMinutes"),
    movieMaxMs: ms(movieW, "maxMinutes"),
  };
}

function mapOf(v: unknown): Record<string, string> {
  return v === undefined ? {} : (v as Record<string, string>);
}

function check(file: string, formatVersion: number): string[] {
  const failures: string[] = [];
  const cases = loadVectorFile<VectorFile>(file).cases;
  for (const c of cases) {
    const name = str(c.name);
    try {
      const mode = formatVersion === 1 ? null : "rotation";
      const rules = rulesOf(c, formatVersion, mode);
      const snap = snapshotOf(c);
      const pool = evaluatePool(rules, snap, POOL_OPEN);
      const ids = pool.items.map((i) => i.id as string).sort();
      if (JSON.stringify(ids) !== JSON.stringify(strings(c.expected)))
        failures.push(`pool: ${name}`);

      if (c.films !== undefined) {
        const films = groupCollectionsOf(rules, snap, pool.items);
        const actual: Record<string, string> = {};
        for (const item of pool.items) {
          const f = films.get(item.id);
          if (f !== null) actual[item.id] = f;
        }
        if (
          JSON.stringify(sortKeys(actual)) !==
          JSON.stringify(sortKeys(mapOf(c.films)))
        )
          failures.push(`films: ${name}`);
      }
      if (formatVersion === 3) {
        const curated = rulesOf(c, 3, "curated");
        const franchises = groupCollectionsOf(curated, snap, pool.items);
        const actual: Record<string, string> = {};
        for (const item of pool.items) {
          const f = franchises.get(item.id);
          if (f !== null) actual[item.id] = f;
        }
        if (
          JSON.stringify(sortKeys(actual)) !==
          JSON.stringify(sortKeys(mapOf(c.franchises)))
        )
          failures.push(`franchises: ${name}`);
        if (c.expectedAfterRuntime !== undefined) {
          const window = runtimeWindow((c.filters as J).runtime as J);
          const kept = pool.items
            .filter((i) => runtimeFilterAdmits(window, i.runtimeMs, i.kind))
            .map((i) => i.id as string)
            .sort();
          if (
            JSON.stringify(kept) !==
            JSON.stringify(strings(c.expectedAfterRuntime))
          )
            failures.push(`runtime: ${name}`);
        }
      }
    } catch (e) {
      failures.push(`${name}: threw ${(e as Error).message}`);
    }
  }
  return failures;
}

function sortKeys(o: Record<string, string>): [string, string][] {
  return Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

describe("pool vectors", () => {
  test("pool.json", () => {
    expect(check("pool.json", 1)).toEqual([]);
  });
  test("pool-v2.json (with the film map)", () => {
    expect(check("pool-v2.json", 2)).toEqual([]);
  });
  test("pool-v3.json (with franchises and runtime windows)", () => {
    expect(check("pool-v3.json", 3)).toEqual([]);
  });
  // The version 4 file (ADR-0026): the same rules give `expected` in a file that says 4 (studio fold 2) and
  // `expectedV3` in one that says 3 (studio fold 1). Ported from PoolVectorsTest.kt.
  test("pool-v4.json agrees with the reference under both folds", () => {
    const cases = loadVectorFile<VectorFile>("pool-v4.json").cases;
    expect(cases.length).toBeGreaterThanOrEqual(8);
    expect(new Set(cases.map((c) => str(c.name))).size).toBe(cases.length);
    expect(
      cases.some(
        (c) =>
          JSON.stringify(strings(c.expected)) !==
          JSON.stringify(strings(c.expectedV3)),
      ),
    ).toBe(true);
    const failures: string[] = [];
    for (const c of cases) {
      const snap = snapshotOf(c);
      for (const [version, key] of [
        [4, "expected"],
        [3, "expectedV3"],
      ] as const) {
        const ids = evaluatePool(
          rulesOf(c, version, "rotation"),
          snap,
          POOL_OPEN,
        )
          .items.map((i) => i.id as string)
          .sort();
        if (JSON.stringify(ids) !== JSON.stringify(strings(c[key])))
          failures.push(`${version}: ${str(c.name)}`);
      }
    }
    expect(failures).toEqual([]);
  });
  test("the files have the cases the reference ones do", () => {
    expect(loadVectorFile<VectorFile>("pool.json").cases.length).toBe(66);
    expect(loadVectorFile<VectorFile>("pool-v2.json").cases.length).toBe(28);
    expect(loadVectorFile<VectorFile>("pool-v3.json").cases.length).toBe(25);
  });
});
