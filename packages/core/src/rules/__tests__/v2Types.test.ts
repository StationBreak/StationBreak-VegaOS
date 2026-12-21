// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { canonicalId } from "../../model/types";
import { PLACEHOLDER_ID } from "../../testing/rulesSupport";
import {
  Src,
  capsOf,
  filtersOf,
  orderingOf,
  timingOf,
} from "../../testing/snapshots";
import type { JsonObject, JsonValue } from "../strictJson";
import {
  NO_EXTRAS,
  checkChannelRules,
  checkFilters,
  checkFiller,
  checkOrderingCaps,
  effectiveCaps,
  effectiveFilm,
  effectiveSeries,
  filtersIsEmpty,
  requiredVersion,
  withVersion,
  type ChannelRules,
  type Filters,
  type Ordering,
  type Source,
} from "../types";
import { RulesTypeError, type OrderingMode } from "../vocabulary";

// Ported from V2TypesTest.kt. The types of rules format version 2 (docs/rules-format.md, "Format version", "Filters",
// "Ordering"). Kotlin's constructors check their `init`; here a builder runs the `check…` function.

const id = canonicalId(PLACEHOLDER_ID);

function rules(
  o: {
    version?: number;
    sources?: readonly Source[];
    exclusions?: readonly Source[] | null;
    ordering?: Ordering | null;
    epochHours?: number | null;
    filters?: Filters | null;
    extras?: JsonObject;
  } = {},
): ChannelRules {
  const built: ChannelRules = {
    formatVersion: o.version ?? 2,
    name: null,
    seed: 1n,
    sources: o.sources ?? [Src.library(id)],
    exclusions: o.exclusions ?? null,
    maxRating: null,
    ordering: o.ordering ?? null,
    timing: timingOf(0, null, { epochHours: o.epochHours ?? null }),
    filler: null,
    filters: o.filters ?? null,
    extras: o.extras ?? NO_EXTRAS,
  };
  checkChannelRules(built);
  return built;
}

function filters(
  o: {
    genres?: readonly string[] | null;
    yearFrom?: number | null;
    yearTo?: number | null;
    minRuntime?: number | null;
    maxRuntime?: number | null;
    kind?: "movie" | "episode" | null;
  } = {},
): Filters {
  const built = filtersOf({
    genres: o.genres ?? null,
    yearFrom: o.yearFrom ?? null,
    yearTo: o.yearTo ?? null,
    minRuntimeMinutes: o.minRuntime ?? null,
    maxRuntimeMinutes: o.maxRuntime ?? null,
    kind: o.kind ?? null,
  });
  checkFilters(built);
  return built;
}

function throwsRules(build: () => unknown): void {
  expect(build).toThrow(RulesTypeError);
}

const num = (n: number): JsonValue => ({ kind: "number", text: String(n) });

describe("V2Types", () => {
  it("aVersion1FileCannotHoldAV2Feature", () => {
    throwsRules(() => rules({ version: 1, ordering: orderingOf("rotation") }));
    throwsRules(() => rules({ version: 1, ordering: orderingOf("inOrder") }));
    throwsRules(() => rules({ version: 1, sources: [Src.item(id)] }));
    throwsRules(() => rules({ version: 1, filters: filters() }));
  });

  it("aVersion2FileMayHoldNoV2Feature", () => {
    expect(rules().formatVersion).toBe(2);
    expect(requiredVersion(rules())).toBe(1);
  });

  it("aFormatVersionOutsideOneToSevenCannotBeHeld", () => {
    throwsRules(() => rules({ version: 0 }));
    throwsRules(() => rules({ version: 8 }));
  });

  it("requiredVersionIs2ForEachFeature", () => {
    expect(requiredVersion(rules({ sources: [Src.item(id)] }))).toBe(2);
    expect(requiredVersion(rules({ exclusions: [Src.item(id)] }))).toBe(2);
    expect(requiredVersion(rules({ filters: filters() }))).toBe(2);
    expect(requiredVersion(rules({ ordering: orderingOf("rotation") }))).toBe(
      2,
    );
    expect(requiredVersion(rules({ ordering: orderingOf("inOrder") }))).toBe(2);
    expect(
      requiredVersion(
        rules({ ordering: orderingOf("shuffle", capsOf(null, null)) }),
      ),
    ).toBe(2);
    expect(requiredVersion(rules({ ordering: orderingOf("shuffle") }))).toBe(1);
    expect(
      requiredVersion(
        rules({ version: 1, ordering: orderingOf("randomInOrder") }),
      ),
    ).toBe(1);
  });

  it("capsRangeIs1To10", () => {
    throwsRules(() => checkOrderingCaps(capsOf(0, null)));
    throwsRules(() => checkOrderingCaps(capsOf(11, null)));
    throwsRules(() => checkOrderingCaps(capsOf(null, 0)));
    throwsRules(() => checkOrderingCaps(capsOf(null, 11)));
    expect(effectiveSeries(capsOf(1, 10))).toBe(1);
    expect(effectiveSeries(capsOf(10, 1))).toBe(10);
  });

  it("capsDefaultTo3And1", () => {
    expect(effectiveSeries(capsOf(null, null))).toBe(3);
    expect(effectiveFilm(capsOf(null, null))).toBe(1);
  });

  it("rotationWithoutCapsHasEffectiveCaps3And1", () => {
    const caps = effectiveCaps(rules({ ordering: orderingOf("rotation") }));
    expect(caps === null ? null : effectiveSeries(caps)).toBe(3);
    expect(caps === null ? null : effectiveFilm(caps)).toBe(1);
  });

  it("shuffleWithoutCapsHasNoEffectiveCaps", () => {
    expect(
      effectiveCaps(rules({ ordering: orderingOf("shuffle") })),
    ).toBeNull();
    expect(effectiveCaps(rules())).toBeNull();
    expect(
      effectiveCaps(rules({ ordering: orderingOf("shuffle", capsOf(4, null)) }))
        ?.series,
    ).toBe(4);
  });

  it("otherModesIgnoreCapsSoTheyAreNotInForce", () => {
    for (const mode of [
      "chronological",
      "randomInOrder",
      "inOrder",
    ] as OrderingMode[]) {
      expect([
        mode,
        effectiveCaps(rules({ ordering: orderingOf(mode, capsOf(2, 2)) })),
      ]).toEqual([mode, null]);
    }
  });

  it("capsWithAShortEpochAreInvalid", () => {
    const rotation = orderingOf("rotation");
    throwsRules(() => rules({ ordering: rotation, epochHours: 12 }));
    throwsRules(() =>
      rules({
        ordering: orderingOf("shuffle", capsOf(2, null)),
        epochHours: 12,
      }),
    );
    rules({ ordering: rotation, epochHours: 24 });
    rules({ ordering: rotation, epochHours: null });
    rules({ ordering: orderingOf("chronological"), epochHours: 12 });
    rules({ ordering: orderingOf("shuffle"), epochHours: 12 });
  });

  it("filtersRanges", () => {
    throwsRules(() => filters({ yearFrom: 2000, yearTo: 1999 }));
    throwsRules(() => filters({ yearFrom: 2000 }));
    throwsRules(() => filters({ yearTo: 2000 }));
    throwsRules(() => filters({ yearFrom: 0, yearTo: 5 }));
    throwsRules(() => filters({ minRuntime: 0 }));
    throwsRules(() => filters({ minRuntime: 1441 }));
    throwsRules(() => filters({ maxRuntime: 0 }));
    throwsRules(() => filters({ minRuntime: 30, maxRuntime: 20 }));
    throwsRules(() => filters({ genres: [] }));
    throwsRules(() => filters({ genres: [""] }));
    throwsRules(() =>
      filters({
        genres: Array.from({ length: 257 }, (_, it) => `Genre ${it}`),
      }),
    );
    expect(filtersIsEmpty(filters())).toBe(true);
    expect(
      filtersIsEmpty(
        filters({ minRuntime: 1, maxRuntime: 1440, yearFrom: 1, yearTo: 1 }),
      ),
    ).toBe(false);
    expect(filtersIsEmpty(filters({ kind: "movie" }))).toBe(false);
  });

  it("anItemSourceCannotBeFiller", () => {
    throwsRules(() =>
      checkFiller({
        mode: "padToGrid",
        every: null,
        source: Src.item(id),
        extras: NO_EXTRAS,
      }),
    );
  });

  it("aVersion1FileMayKeepFiltersAsAnExtraButAVersion2OneMayNot", () => {
    const extras: JsonObject = new Map([["filters", num(1)]]);
    expect(rules({ version: 1, extras }).extras).toEqual(extras);
    throwsRules(() => rules({ version: 2, extras }));
    const caps: JsonObject = new Map([["caps", num(1)]]);
    rules({
      version: 1,
      ordering: { ...orderingOf("shuffle"), extras: caps },
    });
    throwsRules(() =>
      rules({
        version: 2,
        ordering: { ...orderingOf("shuffle"), extras: caps },
      }),
    );
  });

  it("withVersion2DropsCollidingExtrasAndKeepsTheRest", () => {
    const v1 = rules({
      version: 1,
      ordering: {
        ...orderingOf("shuffle"),
        extras: new Map([
          ["caps", num(1)],
          ["other", num(2)],
        ]),
      },
      extras: new Map([
        ["filters", num(1)],
        ["keep", true],
      ]),
    });
    const v2 = withVersion(v1, 2);
    expect(v2.formatVersion).toBe(2);
    expect(new Set(v2.extras.keys())).toEqual(new Set(["keep"]));
    expect(new Set(v2.ordering?.extras.keys())).toEqual(new Set(["other"]));
    expect(v2.sources).toEqual(v1.sources);
    expect(withVersion(v1, 1)).toEqual(v1);
  });
});
