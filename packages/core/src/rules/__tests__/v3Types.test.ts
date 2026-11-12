// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { filtersOf, orderingOf } from "../../testing/snapshots";
import type { JsonObject, JsonValue } from "../strictJson";
import {
  checkFilters,
  checkOrdering,
  checkSource,
  effectivePairUpToMinutes,
  effectiveRepeatGapMinutes,
  type Filters,
  type Ordering,
} from "../types";
import { RulesTypeError } from "../vocabulary";

// Ported from V3TypesTest.kt. The types check what the reader checks, so the writer cannot emit what a reader refuses.
// Kotlin's `init` checks are the `check…` functions here, and `copy` is a spread followed by the check.

function rejects(build: () => unknown): void {
  expect(build).toThrow(RulesTypeError);
}

function filters(
  o: {
    tags?: readonly string[] | null;
    studios?: readonly string[] | null;
    notGenres?: readonly string[] | null;
    episodeMin?: number | null;
    episodeMax?: number | null;
    movieMin?: number | null;
    movieMax?: number | null;
  } = {},
): Filters {
  const built = filtersOf({
    tags: o.tags ?? null,
    studios: o.studios ?? null,
    notGenres: o.notGenres ?? null,
    episodeMinRuntimeMinutes: o.episodeMin ?? null,
    episodeMaxRuntimeMinutes: o.episodeMax ?? null,
    movieMinRuntimeMinutes: o.movieMin ?? null,
    movieMaxRuntimeMinutes: o.movieMax ?? null,
  });
  checkFilters(built);
  return built;
}

function copyFilters(base: Filters, changes: Partial<Filters>): Filters {
  const copy = { ...base, ...changes };
  checkFilters(copy);
  return copy;
}

function curated(o: {
  repeatGapMinutes?: number;
  pairUpToMinutes?: number;
  caps?: Ordering["caps"];
  extras?: JsonObject;
}): Ordering {
  const built: Ordering = {
    ...orderingOf("curated", o.caps ?? null, {
      repeatGapMinutes: o.repeatGapMinutes ?? null,
      pairUpToMinutes: o.pairUpToMinutes ?? null,
    }),
    ...(o.extras === undefined ? {} : { extras: o.extras }),
  };
  checkOrdering(built);
  return built;
}

const one: JsonValue = { kind: "number", text: "1" };

describe("V3Types", () => {
  it("filterListsAre1To256", () => {
    const list = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, it) => `${prefix}${it}`);
    filters({ tags: list("T", 256) });
    filters({ studios: list("S", 256) });
    filters({ notGenres: list("G", 256) });
    rejects(() => filters({ tags: [] }));
    rejects(() => filters({ studios: [] }));
    rejects(() => filters({ notGenres: [] }));
    rejects(() => filters({ tags: list("T", 257) }));
    rejects(() => filters({ studios: list("S", 257) }));
    rejects(() => filters({ notGenres: list("G", 257) }));
    rejects(() => filters({ tags: [""] }));
    rejects(() => filters({ studios: ["a".repeat(257)] }));
    rejects(() => filters({ notGenres: ["a\uD800b"] }));
    filters({ studios: ["a".repeat(256)] });
  });

  it("perKindRuntimeBoundsAre1To1440AndOrdered", () => {
    filters({ episodeMin: 1, episodeMax: 1440, movieMin: 1, movieMax: 1440 });
    rejects(() => filters({ episodeMin: 0 }));
    rejects(() => filters({ episodeMax: 1441 }));
    rejects(() => filters({ movieMin: 0 }));
    rejects(() => filters({ movieMax: 1441 }));
    rejects(() => filters({ episodeMin: 30, episodeMax: 29 }));
    rejects(() => filters({ movieMin: 100, movieMax: 99 }));
    filters({ episodeMin: 30, episodeMax: 30 });
  });

  it("aKnownFilterFieldNameCannotAlsoBeAnExtra", () => {
    const tags: JsonObject = new Map([["tags", one]]);
    rejects(() => copyFilters(filters({ tags: ["A"] }), { extras: tags }));
    const episode: JsonObject = new Map([["episode", one]]);
    rejects(() =>
      copyFilters(filters({ episodeMax: 30 }), { runtimeExtras: episode }),
    );
    const inner: JsonObject = new Map([["minMinutes", one]]);
    rejects(() =>
      copyFilters(filters({ episodeMax: 30 }), { episodeRuntimeExtras: inner }),
    );
  });

  it("perKindExtrasNeedTheirWindow", () => {
    const extra: JsonObject = new Map([["future", one]]);
    rejects(() =>
      copyFilters(filters({ movieMax: 30 }), { episodeRuntimeExtras: extra }),
    );
    rejects(() =>
      copyFilters(filters({ episodeMax: 30 }), { movieRuntimeExtras: extra }),
    );
    copyFilters(filters({ episodeMax: 30 }), { episodeRuntimeExtras: extra });
  });

  it("repeatGapIs0To1440AndPairIs1To1440", () => {
    curated({ repeatGapMinutes: 0, pairUpToMinutes: 1 });
    curated({ repeatGapMinutes: 1440, pairUpToMinutes: 1440 });
    rejects(() => curated({ repeatGapMinutes: -1 }));
    rejects(() => curated({ repeatGapMinutes: 1441 }));
    rejects(() => curated({ pairUpToMinutes: 0 }));
    rejects(() => curated({ pairUpToMinutes: 1441 }));
    expect(effectiveRepeatGapMinutes(curated({}))).toBe(180);
    expect(effectivePairUpToMinutes(curated({}))).toBe(35);
  });

  it("curatedRefusesCaps", () => {
    rejects(() => curated({ caps: { series: 3, film: 1, extras: new Map() } }));
    const reused: JsonObject = new Map([
      ["repeatGapMinutes", { kind: "number", text: "5" }],
    ]);
    rejects(() => curated({ repeatGapMinutes: 5, extras: reused }));
  });

  it("aStudioNameIs1To256CodePoints", () => {
    const studio = (name: string, extras: JsonObject = new Map()) =>
      checkSource({ kind: "studio", name, extras });
    studio("a".repeat(256));
    rejects(() => studio(""));
    rejects(() => studio("a".repeat(257)));
    rejects(() => studio("a\uD800b"));
    rejects(() => studio("Studio A", new Map([["name", "x"]])));
  });
});
