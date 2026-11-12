// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId, RuleItem, RuleSnapshot } from "../../model/types";
import { LIB, idOf } from "../../testing/snapshots";
import {
  EPISODE_LIMIT_MS,
  EXTRAS_VERSION_NAME,
  FILM_LIMIT_MS,
  MIN_RUNTIME_MS,
  NAME_RULE_UP_TO_MS,
  filterExtras,
  isNamedExtra,
  type ExtrasReason,
  type FilteredSnapshot,
} from "../extrasFilter";

// Ported from ExtrasFilterTest.kt. Spec 23, Resolution 15: the extras filter (`extras-1`). Neutral names only.

const show = idOf(0x500);
const min = 60_000n;

// A test builder: one defaulted parameter per field a test varies. `number` defaults to `n`, as the Kotlin default does,
// so a `null` there is an episode with no number.
function entry(
  n: number,
  o: {
    name?: string | null;
    runtimeMs?: bigint;
    kind?: "Movie" | "Episode";
    series?: CanonicalId | null;
    season?: number | null;
    number?: number | null;
  } = {},
): RuleItem {
  const kind = o.kind ?? "Episode";
  const isMovie = kind === "Movie";
  const series = o.series === undefined ? show : o.series;
  const season = o.season === undefined ? 1 : o.season;
  const number = o.number === undefined ? n : o.number;
  return {
    item: {
      id: idOf(n),
      kind,
      runtimeMs: o.runtimeMs ?? 22n * min,
      createdAtMs: 0n,
      deletedAtMs: null,
      premiereDate: null,
      productionYear: null,
      seriesId: isMovie ? null : series,
      seasonNumber: isMovie ? null : season,
      episodeNumber: isMovie ? null : number,
    },
    libraryId: LIB,
    seasonId: null,
    officialRating: "TV-G",
    genres: ["Drama"],
    tags: [],
    studios: [],
    name: o.name ?? null,
  };
}

function snapshotOf(...items: RuleItem[]): RuleSnapshot {
  return {
    cutoffMs: 5n,
    libraries: new Set([LIB]),
    items,
    series: new Map(),
    collections: new Map(),
    collectionsSynced: true,
  };
}

function keptIds(result: FilteredSnapshot): CanonicalId[] {
  return result.snapshot.items.map((it) => it.item.id);
}

function reasons(
  ...pairs: [ExtrasReason, number][]
): Map<ExtrasReason, number> {
  return new Map(pairs);
}

describe("ExtrasFilter", () => {
  it("creditlessOpeningsAndEndingsAreDropped", () => {
    const names = [
      "NCOP1",
      "NCED 2",
      "Show A NCOP",
      "Show A (Creditless OP)",
      "Show A - NC OP2",
      "nc ed01",
      "OP1",
      "ED3",
      "Opening",
      "The Ending",
      "Trailer 1",
      "Show A Featurette",
      "Show A - Creditless Ending",
      "ncop",
    ];
    for (const name of names) {
      const result = filterExtras(
        snapshotOf(entry(1, { name, runtimeMs: 2n * min, number: null })),
      );
      expect([name, result.snapshot.items.length]).toEqual([name, 0]);
      expect([name, result.dropped]).toEqual([
        name,
        reasons(["NamedExtra", 1]),
      ]);
    }
  });

  it("bareOpOrEdIsNotAnExtra", () => {
    const bare = [
      "OP",
      "ED",
      "Op Ed",
      "Show A OP",
      "Show A ED",
      "nc op",
      "nc ed",
      "Shop",
      "Opus 1",
      "Bed2x",
    ];
    for (const name of [...bare, "Send3"]) {
      expect([name, isNamedExtra(name)]).toEqual([name, false]);
    }
    expect(isNamedExtra("Show A OP1")).toBe(true);
    expect(isNamedExtra("Show A (ED2)")).toBe(true);
  });

  it("anEpisodeCalledOpeningNightAirs", () => {
    const result = filterExtras(
      snapshotOf(entry(1, { name: "Opening Night", runtimeMs: 22n * min })),
    );
    expect(keptIds(result)).toEqual([idOf(1)]);
    expect(result.dropped.size).toBe(0);
    // The same name on a short item is still an extra: the name rule is for 10 minutes or less.
    expect(
      filterExtras(
        snapshotOf(entry(2, { name: "Opening Night", runtimeMs: 10n * min })),
      ).dropped,
    ).toEqual(reasons(["NamedExtra", 1]));
    const justOver = filterExtras(
      snapshotOf(
        entry(3, { name: "Opening Night", runtimeMs: 10n * min + 1n }),
      ),
    );
    expect(justOver.dropped.size).toBe(0);
  });

  it("aNullNameMatchesNoPattern", () => {
    expect(isNamedExtra(null)).toBe(false);
    const result = filterExtras(
      snapshotOf(entry(1, { name: null, runtimeMs: 2n * min })),
    );
    expect(keptIds(result)).toEqual([idOf(1)]);
  });

  it("underAMinuteIsDropped", () => {
    const result = filterExtras(
      snapshotOf(
        entry(1, { runtimeMs: 59_999n }),
        entry(2, { runtimeMs: 60_000n }),
        entry(3, { runtimeMs: 0n }),
      ),
    );
    expect(keptIds(result)).toEqual([idOf(2)]);
    expect(result.dropped).toEqual(reasons(["RuntimeUnderAMinute", 2]));
  });

  it("limitsAreInclusive", () => {
    const episodeLimit = EPISODE_LIMIT_MS;
    const filmLimit = FILM_LIMIT_MS;
    const result = filterExtras(
      snapshotOf(
        entry(1, { runtimeMs: episodeLimit }),
        entry(2, { runtimeMs: episodeLimit + 1n }),
        entry(3, { runtimeMs: filmLimit, kind: "Movie" }),
        entry(4, { runtimeMs: filmLimit + 1n, kind: "Movie" }),
        entry(5, { runtimeMs: episodeLimit + 1n, kind: "Movie" }),
      ),
    );
    expect(keptIds(result)).toEqual([idOf(1), idOf(3), idOf(5)]);
    expect(result.dropped).toEqual(reasons(["RuntimeOverLimit", 2]));
    expect(episodeLimit).toBe(10_800_000n);
    expect(filmLimit).toBe(16_200_000n);
    expect(MIN_RUNTIME_MS).toBe(60_000n);
    expect(NAME_RULE_UP_TO_MS).toBe(600_000n);
    expect(EXTRAS_VERSION_NAME).toBe("extras-1");
  });

  it("theLongestDuplicateIsKept", () => {
    const result = filterExtras(
      snapshotOf(
        entry(1, { runtimeMs: 22n * min, number: 1 }),
        entry(2, { runtimeMs: 22n * min, number: 1 }),
        entry(3, { runtimeMs: 3n * min, number: 1 }),
      ),
    );
    // As long: the smaller canonical ID wins.
    expect(keptIds(result)).toEqual([idOf(1)]);
    expect(result.dropped).toEqual(reasons(["ShorterDuplicate", 2]));
    // entry(n) numbers an episode n, so these two are different episodes and both stay.
    const different = filterExtras(
      snapshotOf(
        entry(1, { runtimeMs: 20n * min }),
        entry(2, { runtimeMs: 25n * min }),
      ),
    );
    expect(different.snapshot.items.length).toBe(2);
    const same = filterExtras(
      snapshotOf(
        entry(1, { runtimeMs: 20n * min, number: 7 }),
        entry(2, { runtimeMs: 25n * min, number: 7 }),
      ),
    );
    expect(keptIds(same)).toEqual([idOf(2)]);
  });

  it("aDuplicateIsOnlyAgainstASurvivor", () => {
    // The longest copy is over the limit and goes first, so the 22 minute copy stays.
    const result = filterExtras(
      snapshotOf(
        entry(1, { runtimeMs: EPISODE_LIMIT_MS + 1n, number: 1 }),
        entry(2, { runtimeMs: 22n * min, number: 1 }),
      ),
    );
    expect(keptIds(result)).toEqual([idOf(2)]);
    expect(result.dropped).toEqual(reasons(["RuntimeOverLimit", 1]));
  });

  it("differentSeasonsOrSeriesAreNotDuplicates", () => {
    const result = filterExtras(
      snapshotOf(
        entry(1, { number: 1, season: 1 }),
        entry(2, { number: 1, season: 2 }),
        entry(3, { number: 1, season: 1, series: idOf(0x501) }),
      ),
    );
    expect(result.snapshot.items.length).toBe(3);
  });

  it("episodesWithoutNumbersAreNeverDuplicates", () => {
    const result = filterExtras(
      snapshotOf(
        entry(1, { number: null }),
        entry(2, { number: null }),
        entry(3, { season: null, number: 1 }),
        entry(4, { season: null, number: 1 }),
        entry(5, { series: null, number: 1 }),
        entry(6, { series: null, number: 1 }),
      ),
    );
    expect(result.snapshot.items.length).toBe(6);
    expect(result.dropped.size).toBe(0);
  });

  it("aMovieIsNeverADuplicate", () => {
    const result = filterExtras(
      snapshotOf(entry(1, { kind: "Movie" }), entry(2, { kind: "Movie" })),
    );
    expect(result.snapshot.items.length).toBe(2);
  });

  it("firstReasonWinsAndCountsAddUp", () => {
    const items = [
      entry(1, { runtimeMs: 30_000n, name: "NCOP1", number: 1 }),
      entry(2, {
        runtimeMs: EPISODE_LIMIT_MS + 1n,
        name: "NCOP1",
        number: 2,
      }),
      entry(3, { runtimeMs: 5n * min, name: "NCED1", number: 3 }),
      entry(4, { runtimeMs: 5n * min, number: 4 }),
      entry(5, { runtimeMs: 4n * min, number: 4 }),
      entry(6, { runtimeMs: 22n * min, number: 6 }),
    ];
    const result = filterExtras(snapshotOf(...items));
    expect(result.dropped).toEqual(
      reasons(
        ["RuntimeUnderAMinute", 1],
        ["RuntimeOverLimit", 1],
        ["NamedExtra", 1],
        ["ShorterDuplicate", 1],
      ),
    );
    expect(keptIds(result)).toEqual([idOf(4), idOf(6)]);
    let droppedTotal = 0;
    for (const count of result.dropped.values()) droppedTotal += count;
    expect(items.length).toBe(result.snapshot.items.length + droppedTotal);
  });

  it("theFilterIsPureAndKeepsOrder", () => {
    const original = snapshotOf(
      entry(9, { number: 9 }),
      entry(3, { runtimeMs: 1n, number: 3 }),
      entry(5, { number: 5 }),
      entry(1, { number: 5, runtimeMs: 10n * min }),
      entry(7, { kind: "Movie" }),
    );
    const before = [...original.items];
    const first = filterExtras(original);
    const second = filterExtras(original);
    expect(original.items).toEqual(before);
    expect(keptIds(first)).toEqual(keptIds(second));
    expect(first.dropped).toEqual(second.dropped);
    expect(keptIds(first)).toEqual([idOf(9), idOf(5), idOf(7)]);
    const out = first.snapshot;
    expect(out.cutoffMs).toBe(original.cutoffMs);
    expect(out.libraries).toEqual(original.libraries);
    expect(out.series).toEqual(original.series);
    expect(out.collections).toEqual(original.collections);
    expect(out.collectionsSynced).toBe(original.collectionsSynced);
  });

  it("aCleanSnapshotComesBackAsItIs", () => {
    const clean = snapshotOf(entry(1), entry(2));
    const result = filterExtras(clean);
    expect(result.snapshot).toBe(clean);
    expect(result.dropped.size).toBe(0);
  });
});
