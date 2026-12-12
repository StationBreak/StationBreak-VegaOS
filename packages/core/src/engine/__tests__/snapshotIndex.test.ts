// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId, RuleItem, RuleSeries } from "../../model/types";
import type { Source } from "../../rules/types";
import {
  LIB,
  Src,
  collection,
  episode,
  idOf,
  movie,
  series,
  snapshot,
} from "../../testing/snapshots";
import {
  INDEX_STEP_ITEMS,
  snapshotIndexOf,
  type MatchMode,
} from "../snapshotIndex";
import { SourceMatcher } from "../sourceMatcher";
import { runSync } from "../stepping";

// The index (a Vega-only performance helper, #464) must give exactly what the plain per-item `SourceMatcher.tally` gives:
// the same matching items, and the same count per source. Randomized synthetic snapshots, fixed seeds, every kind of
// source and every flag combination.

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const NAMES = [
  "Comedy",
  "comedy",
  " Comedy ",
  "Drama",
  "Sci-Fi",
  "Kids",
  "Warner Bros.",
  "warner bros",
  "Nickelodeon",
  "Disney Channel",
  "Studio, Inc.",
  "",
  "  ",
  "-",
];

const MODES: MatchMode[] = [];
for (const missingSeriesMatchesNames of [false, true]) {
  for (const studioFold2 of [false, true]) {
    for (const emptyStudioKeyMatches of [false, true]) {
      MODES.push({
        missingSeriesMatchesNames,
        studioFold2,
        emptyStudioKeyMatches,
      });
    }
  }
}

function build(seed: number) {
  const r = rng(seed);
  const pick = <T>(list: readonly T[]): T =>
    list[Math.floor(r() * list.length)];
  const some = (max: number): string[] =>
    Array.from({ length: Math.floor(r() * (max + 1)) }, () => pick(NAMES));
  const libraries = [LIB, idOf(0xb0), idOf(0xb1)];
  const seriesIds = [0x10, 0x11, 0x12, 0x13, 0x14].map(idOf);
  const seasons = [0x20, 0x21, 0x22].map(idOf);
  // The last series ID is never given a series: its episodes are the "series missing" case.
  const known: RuleSeries[] = seriesIds
    .slice(0, 4)
    .map((id) =>
      series(id, { genres: some(3), tags: some(3), studios: some(3) }),
    );
  const items: RuleItem[] = [];
  const count = 40 + Math.floor(r() * 60);
  for (let n = 1; n <= count; n++) {
    const common = {
      library: pick(libraries),
      genres: some(3),
      tags: some(3),
      studios: some(2),
      year: r() < 0.2 ? null : 1950 + Math.floor(r() * 75),
      seasonId: r() < 0.5 ? null : pick(seasons),
    };
    items.push(
      r() < 0.4
        ? movie(idOf(n), common)
        : episode(idOf(n), r() < 0.1 ? null : pick(seriesIds), common),
    );
  }
  const ids = items.map((e) => e.item.id);
  const members = (list: readonly CanonicalId[]): CanonicalId[] =>
    list.filter(() => r() < 0.15);
  const boxes = [0x30, 0x31, 0x32].map((n) =>
    collection(idOf(n), {
      movies: members(ids),
      episodes: members(ids),
      series: members(seriesIds),
      seasons: members(seasons),
    }),
  );
  const snap = snapshot({
    items,
    series: known,
    collections: boxes.slice(0, 2),
  });
  const sources: Source[] = [];
  for (let n = 0; n < 30; n++) {
    const kind = Math.floor(r() * 9);
    const from = 1950 + Math.floor(r() * 75);
    sources.push(
      [
        () => Src.library(pick(libraries)),
        () => Src.series(pick([...seriesIds, idOf(0x99)])),
        () => Src.item(pick([...ids, idOf(0x999)])),
        () => Src.genre(pick(NAMES)),
        () => Src.tag(pick(NAMES)),
        () => Src.studio(pick(NAMES)),
        () => Src.yearRange(from, from + Math.floor(r() * 30)),
        () => Src.collection(pick(boxes).id),
        // Not a canonical ID, and a collection the snapshot lacks.
        () => Src.collection(pick([idOf(0x32), "NOT-AN-ID" as CanonicalId])),
      ][kind](),
    );
  }
  return { snap, sources };
}

describe("SnapshotIndex", () => {
  for (let seed = 1; seed <= 25; seed++) {
    it(`agrees with SourceMatcher.tally on every source kind (seed ${seed})`, () => {
      const { snap, sources } = build(seed);
      for (const mode of MODES) {
        const matcher = new SourceMatcher(
          sources,
          snap,
          mode.missingSeriesMatchesNames,
          mode.studioFold2,
          mode.emptyStudioKeyMatches,
        );
        const plainHits = new Int32Array(sources.length);
        const plainFlags = new Uint8Array(snap.items.length);
        snap.items.forEach((entry, at) => {
          const id = entry.item.seriesId;
          const known = id === null ? null : (snap.series.get(id) ?? null);
          if (matcher.tally(entry, known, plainHits)) plainFlags[at] = 1;
        });
        const hits = new Int32Array(sources.length);
        const flags = new Uint8Array(snap.items.length);
        runSync(snapshotIndexOf(snap).resolveSteps(sources, mode, flags, hits));
        expect([mode, Array.from(hits)]).toEqual([mode, Array.from(plainHits)]);
        expect([mode, Array.from(flags)]).toEqual([
          mode,
          Array.from(plainFlags),
        ]);
        // Without counts the flags are the same.
        const bare = new Uint8Array(snap.items.length);
        runSync(snapshotIndexOf(snap).resolveSteps(sources, mode, bare, null));
        expect(Array.from(bare)).toEqual(Array.from(plainFlags));
      }
    });
  }

  it("matches something in the random snapshots, for every kind", () => {
    const matched = new Set<string>();
    for (let seed = 1; seed <= 25; seed++) {
      const { snap, sources } = build(seed);
      const hits = new Int32Array(sources.length);
      runSync(
        snapshotIndexOf(snap).resolveSteps(
          sources,
          {
            missingSeriesMatchesNames: false,
            studioFold2: true,
            emptyStudioKeyMatches: true,
          },
          new Uint8Array(snap.items.length),
          hits,
        ),
      );
      sources.forEach((source, i) => {
        if (hits[i] > 0) matched.add(source.kind);
      });
    }
    expect([...matched].sort()).toEqual(
      [
        "collection",
        "genre",
        "item",
        "library",
        "series",
        "studio",
        "tag",
        "yearRange",
      ].sort(),
    );
  });

  it("is built once per snapshot and not reused for another", () => {
    const one = snapshot({ items: [movie(idOf(1))] });
    const other = snapshot({ items: [movie(idOf(1))] });
    expect(snapshotIndexOf(one)).toBe(snapshotIndexOf(one));
    expect(snapshotIndexOf(other)).not.toBe(snapshotIndexOf(one));
  });

  it("is shared by a snapshot derived with another cut-off, not by one with other series or collections", () => {
    const base = snapshot({ items: [movie(idOf(1))] });
    expect(snapshotIndexOf({ ...base, cutoffMs: 5n })).toBe(
      snapshotIndexOf(base),
    );
    expect(snapshotIndexOf({ ...base, series: new Map() })).not.toBe(
      snapshotIndexOf(base),
    );
    expect(snapshotIndexOf({ ...base, collections: new Map() })).not.toBe(
      snapshotIndexOf(base),
    );
  });

  it("reads at most one chunk of items between two steps while it builds, and none once built", () => {
    const { snap, sources } = build(3);
    const many = Array.from({ length: INDEX_STEP_ITEMS * 3 + 7 }, (_, n) =>
      movie(idOf(n + 1), { genres: ["Comedy"], year: 1990 + (n % 10) }),
    );
    let reads = 0;
    const counted = new Proxy(many, {
      get(target, key, receiver) {
        if (typeof key === "string" && /^\d+$/.test(key)) reads += 1;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    const watched = { ...snap, items: counted };
    const mode = {
      missingSeriesMatchesNames: true,
      studioFold2: true,
      emptyStudioKeyMatches: true,
    };
    const all = [...sources, Src.genre("Comedy"), Src.yearRange(1990, 1995)];
    const steps = snapshotIndexOf(watched).resolveSteps(
      all,
      mode,
      new Uint8Array(many.length),
      null,
    );
    const perStep: number[] = [];
    for (let step = steps.next(); step.done !== true; step = steps.next()) {
      perStep.push(reads);
      reads = 0;
    }
    expect(perStep.length).toBeGreaterThan(many.length / INDEX_STEP_ITEMS);
    expect(Math.max(...perStep)).toBeLessThanOrEqual(INDEX_STEP_ITEMS);
    expect(reads).toBe(0);
    // Built: another run over the same sources yields nothing and reads nothing.
    const again = snapshotIndexOf(watched).resolveSteps(
      all,
      mode,
      new Uint8Array(many.length),
      null,
    );
    expect(again.next().done).toBe(true);
    expect(reads).toBe(0);
  });

  it("finds the first duplicate ID", () => {
    const unique = snapshot({ items: [movie(idOf(1)), movie(idOf(2))] });
    expect(runSync(snapshotIndexOf(unique).firstDuplicateIdSteps())).toBe(-1);
    const dup = snapshot({
      items: [movie(idOf(3)), movie(idOf(1)), movie(idOf(2)), movie(idOf(1))],
    });
    expect(runSync(snapshotIndexOf(dup).firstDuplicateIdSteps())).toBe(3);
    const late = snapshot({
      items: [
        movie(idOf(1)),
        movie(idOf(2)),
        movie(idOf(9)),
        movie(idOf(5)),
        movie(idOf(2)),
      ],
    });
    expect(runSync(snapshotIndexOf(late).firstDuplicateIdSteps())).toBe(4);
  });
});
