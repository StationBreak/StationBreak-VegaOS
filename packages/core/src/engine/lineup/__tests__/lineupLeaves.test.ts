// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ChannelRules, Source } from "../../../rules/types";
import { collection, idOf, snapshot } from "../../../testing/snapshots";
import { inRange, LineupDefaults } from "../lineupDefaults";
import { BAND_NUMBERS } from "../recipe";
import { TMDB_GENRES } from "../tmdbGenres";
import {
  isHouseholdOnly,
  withoutHouseholdCollections,
} from "../householdSources";

const none = new Map();

function genre(name: string): Source {
  return { kind: "genre", name, extras: none };
}

function collectionSource(n: number): Source {
  return { kind: "collection", id: idOf(n), extras: none };
}

function rules(sources: Source[]): ChannelRules {
  return {
    formatVersion: 3,
    name: null,
    seed: 1n,
    sources,
    exclusions: null,
    maxRating: null,
    ordering: null,
    timing: {
      blockLength: null,
      alignToGrid: null,
      epochHours: null,
      graceHours: null,
      gridMinutes: null,
      minRuntimeSeconds: null,
      broadcastDay: { utcOffsetMinutes: 0, start: null, extras: none },
      extras: none,
    },
    filler: null,
    filters: null,
    extras: none,
  } as unknown as ChannelRules;
}

const library = snapshot({
  collections: [
    collection(idOf(1), { name: "Box Set 1 Collection" }),
    collection(idOf(2), { name: "Box Set 2" }),
    collection(idOf(3)),
  ],
});

describe("LineupDefaults", () => {
  test("the tunables are the reference's", () => {
    expect(LineupDefaults.MIN_AIRABLE_RUNTIME_MS).toBe(43_200_000n);
    expect(LineupDefaults.CAP).toBe(52);
    expect(LineupDefaults.FINALISE_THRESHOLD).toBe(5);
    expect(LineupDefaults.DAY_START).toBe("06:00");
    expect(LineupDefaults.CUSTOM_NUMBERS).toEqual({ first: 600, last: 899 });
    expect(BAND_NUMBERS.seasonal).toEqual({ first: 900, last: 999 });
  });

  test("a range is inclusive at both ends", () => {
    const r = LineupDefaults.CUSTOM_NUMBERS;
    expect([599, 600, 899, 900].map((n) => inRange(r, n))).toEqual([
      false,
      true,
      true,
      false,
    ]);
    const reserved = BAND_NUMBERS.seasonal;
    expect([899, 900, 999, 1000].map((n) => inRange(reserved, n))).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });
});

describe("TMDB_GENRES", () => {
  test("holds the 27 names in the reference's order, exactly spelled", () => {
    expect([...TMDB_GENRES]).toEqual([
      "Action",
      "Adventure",
      "Animation",
      "Comedy",
      "Crime",
      "Documentary",
      "Drama",
      "Family",
      "Fantasy",
      "History",
      "Horror",
      "Music",
      "Mystery",
      "Romance",
      "Science Fiction",
      "TV Movie",
      "Thriller",
      "War",
      "Western",
      "Action & Adventure",
      "Kids",
      "News",
      "Reality",
      "Sci-Fi & Fantasy",
      "Soap",
      "Talk",
      "War & Politics",
    ]);
  });

  test("is matched exactly: case and spelling matter", () => {
    expect(TMDB_GENRES.has("Drama")).toBe(true);
    expect(TMDB_GENRES.has("drama")).toBe(false);
    expect(TMDB_GENRES.has("Sci-Fi")).toBe(false);
  });
});

describe("household sources", () => {
  test("a server's collection name ends in ' Collection' once folded; any other is household-only", () => {
    expect(isHouseholdOnly("Box Set 2")).toBe(true);
    expect(isHouseholdOnly("Box Set 1 collection")).toBe(false);
    expect(isHouseholdOnly("Box Set 1 COLLECTION")).toBe(false);
    expect(isHouseholdOnly("Collection")).toBe(true);
    expect(isHouseholdOnly("MyCollection")).toBe(true);
    expect(isHouseholdOnly("")).toBe(true);
  });

  test("the name is folded as NameMatcher.fold folds it: the studio clean first, then the ASCII fold", () => {
    // HouseholdSources.kt folds with NameMatcher.fold (cleanStudioName, then foldNameAscii), so whitespace and invisible
    // characters around " Collection" do not turn a server's collection into a household one.
    const nbsp = String.fromCharCode(0x00a0);
    const zeroWidth = String.fromCharCode(0x200b);
    expect(isHouseholdOnly(`Box Set 1 Collection${nbsp}`)).toBe(false);
    expect(isHouseholdOnly(`Box Set 1 Collection${zeroWidth}`)).toBe(false);
    expect(isHouseholdOnly(`  Box Set 1 Collection  `)).toBe(false);
    expect(isHouseholdOnly(`${nbsp}Box Set 2${nbsp}`)).toBe(true);
  });

  test("with 'use my collections' off, household-only collection sources are dropped", () => {
    const all = rules([genre("A"), collectionSource(1), collectionSource(2)]);
    const kept = withoutHouseholdCollections(all, library);
    expect(kept?.sources).toEqual([genre("A"), collectionSource(1)]);
  });

  test("a collection with no name, or one the snapshot lacks, is household", () => {
    expect(isHouseholdOnly(null)).toBe(true);
    const unnamed = rules([
      genre("A"),
      collectionSource(3),
      collectionSource(99),
    ]);
    expect(withoutHouseholdCollections(unnamed, library)?.sources).toEqual([
      genre("A"),
    ]);
  });

  test("nothing left gives null, and nothing dropped gives the same rules", () => {
    expect(
      withoutHouseholdCollections(rules([collectionSource(2)]), library),
    ).toBeNull();
    const plain = rules([genre("A")]);
    expect(withoutHouseholdCollections(plain, library)).toBe(plain);
    const server = rules([collectionSource(1)]);
    expect(withoutHouseholdCollections(server, library)).toBe(server);
  });

  test("a source id that is not a canonical id names no collection (household)", () => {
    const odd = rules([
      { kind: "collection", id: "not-an-id", extras: none } as Source,
    ]);
    expect(withoutHouseholdCollections(odd, library)).toBeNull();
  });

  test("other fields of the rules are kept", () => {
    const all = rules([genre("A"), collectionSource(2)]);
    const kept = withoutHouseholdCollections(all, library);
    expect(kept?.formatVersion).toBe(3);
    expect(kept?.seed).toBe(1n);
    expect(kept?.timing).toBe(all.timing);
  });
});
