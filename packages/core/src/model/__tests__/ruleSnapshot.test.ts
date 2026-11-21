// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { NameFolds, foldNameAscii } from "../nameFold";
import {
  ModelError,
  canonicalId,
  checkScheduleItem,
  primeRuleItemFolds,
  primeRuleSeriesFolds,
  ruleCollectionToString,
  ruleItemFoldedGenres,
  ruleItemFoldedStudios,
  ruleItemFoldedStudios2,
  ruleItemHasEmptyStudioKey2,
  ruleItemToString,
  ruleSeriesFoldedStudios,
  ruleSeriesFoldedStudios2,
  ruleSeriesHasEmptyStudioKey2,
  ruleSeriesToString,
  type CanonicalId,
  type RuleCollection,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
  type ScheduleItem,
} from "../types";

// Ported from RuleSnapshotTest.kt (spec 23, D8: the snapshot holds item, series and collection names, as stored text)
// and RuleSnapshotTypeTest.kt (spec 10, Unit 3: the rule-input snapshot is a plain value of the fixed shape). A Kotlin
// `copy` is a spread, and data equality is `toEqual`.

const id = (n: number) => canonicalId(n.toString(16).padStart(32, "0"));

function scheduleItem(
  n: number,
  seriesId: CanonicalId | null = null,
): ScheduleItem {
  const item: ScheduleItem = {
    id: id(n),
    kind: seriesId === null ? "Movie" : "Episode",
    runtimeMs: 1_800_000n,
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: null,
    productionYear: null,
    seriesId,
    seasonNumber: null,
    episodeNumber: null,
  };
  checkScheduleItem(item);
  return item;
}

function ruleItem(n: number, rating: string | null = null): RuleItem {
  return {
    item: scheduleItem(n),
    libraryId: id(900),
    seasonId: null,
    officialRating: rating,
    genres: ["Drama", "Comedy"],
    tags: ["noir"],
    studios: [],
    name: null,
  };
}

function series(
  n: number,
  o: {
    rating?: string | null;
    genres?: string[];
    studios?: string[];
    name?: string | null;
  } = {},
): RuleSeries {
  return {
    id: id(n),
    officialRating: o.rating ?? null,
    genres: o.genres ?? [],
    tags: [],
    studios: o.studios ?? [],
    name: o.name ?? null,
    providerIds: new Map(),
  };
}

function collection(
  n: number,
  o: {
    movies?: CanonicalId[];
    episodes?: CanonicalId[];
    series?: CanonicalId[];
    seasons?: CanonicalId[];
    name?: string | null;
  } = {},
): RuleCollection {
  return {
    id: id(n),
    movies: new Set(o.movies ?? []),
    episodes: new Set(o.episodes ?? []),
    series: new Set(o.series ?? []),
    seasons: new Set(o.seasons ?? []),
    name: o.name ?? null,
  };
}

describe("RuleSnapshot", () => {
  it("namesDefaultToNullAndAreNotFolded", () => {
    const item: RuleItem = { ...ruleItem(1), genres: ["Drama"], tags: [] };
    const show = series(2, { genres: ["Drama"] });
    const box = collection(3);
    expect(item.name).toBeNull();
    expect(show.name).toBeNull();
    expect(box.name).toBeNull();

    const mixed = "Show A: The Capital Letters";
    const named = { ...item, name: mixed };
    const namedSeries = { ...show, name: mixed };
    const folds = new NameFolds();
    primeRuleItemFolds(named, folds);
    primeRuleSeriesFolds(namedSeries, folds);

    // Stored text, exactly: priming folds the genres, tags and studios and never the name.
    expect(named.name).toBe(mixed);
    expect(namedSeries.name).toBe(mixed);
    expect({ ...box, name: mixed }.name).toBe(mixed);
    expect(ruleItemFoldedGenres(named)).toEqual(["drama"]);
    expect(folds.distinctNames).toBe(1);
  });

  it("aNameNeverReachesToString", () => {
    const secret = "Show A: Secret Name";
    const item: RuleItem = {
      ...ruleItem(1),
      genres: ["Drama"],
      tags: [],
      name: secret,
    };
    const show = series(2, { genres: ["Drama"], name: secret });
    const box = collection(3, { name: secret });
    for (const text of [
      ruleItemToString(item),
      ruleSeriesToString(show),
      ruleCollectionToString(box),
    ]) {
      expect([text, text.includes("Secret")]).toEqual([text, false]);
      expect([text, text.includes("name=<name>")]).toEqual([text, true]);
    }
    expect(ruleItemToString({ ...item, name: null })).toContain("name=null");
  });

  it("aRuleItemComposesAScheduleItemBuiltThroughItsOwnChecks", () => {
    const item = ruleItem(1);

    expect(item.item).toEqual(scheduleItem(1));
    // The composed item is the scheduler's own type, so a bad item cannot be built to put in one.
    expect(() =>
      checkScheduleItem({ ...scheduleItem(2), kind: "Movie", seriesId: id(3) }),
    ).toThrow(ModelError);
  });

  it("aRuleItemKeepsTheSeasonAndTheOrderedLists", () => {
    const item = {
      ...ruleItem(1),
      seasonId: id(5),
      genres: ["b", "a"],
      tags: ["z", "y"],
    };

    expect(item.seasonId).toBe(id(5));
    expect(item.genres).toEqual(["b", "a"]);
    expect(item.tags).toEqual(["z", "y"]);
    expect(ruleItem(1).seasonId).toBeNull();
  });

  it("aNullAnEmptyAndABlankRatingStayThreeValues", () => {
    const ratings = [null, "", " "].map((it) => ruleItem(1, it));

    expect(ratings[0]).not.toEqual(ratings[1]);
    expect(ratings[1]).not.toEqual(ratings[2]);
    expect(ratings[0]).not.toEqual(ratings[2]);
    expect(ratings[0].officialRating).toBeNull();
    expect(ratings[1].officialRating).toBe("");
    expect(ratings[2].officialRating).toBe(" ");
  });

  it("aRuleSeriesAndARuleCollectionAreValues", () => {
    const show = series(10, { rating: "TV-14", genres: ["Drama"] });
    const box = collection(20, {
      movies: [id(1)],
      episodes: [id(2)],
      series: [id(3)],
      seasons: [id(4)],
    });

    expect(show).toEqual({
      ...series(10, { rating: "TV-14", genres: ["Drama"] }),
    });
    expect(box).toEqual(
      collection(20, {
        movies: [id(1)],
        episodes: [id(2)],
        series: [id(3)],
        seasons: [id(4)],
      }),
    );
    expect(box).not.toEqual({ ...box, seasons: new Set() });
  });

  it("aSnapshotKeepsItsCutoffItsLibrariesAndWhetherCollectionsAreSynced", () => {
    const snapshot: RuleSnapshot = {
      cutoffMs: 1_000n,
      libraries: new Set([id(900)]),
      items: [ruleItem(1)],
      series: new Map([[id(10), series(10)]]),
      collections: new Map([[id(20), collection(20)]]),
      collectionsSynced: true,
    };

    expect(snapshot.cutoffMs).toBe(1_000n);
    expect(snapshot.libraries).toEqual(new Set([id(900)]));
    expect(snapshot.items).toEqual([ruleItem(1)]);
    expect(new Set(snapshot.series.keys())).toEqual(new Set([id(10)]));
    expect(new Set(snapshot.collections.keys())).toEqual(new Set([id(20)]));
    expect({ ...snapshot }).toEqual(snapshot);
    expect({ ...snapshot, collectionsSynced: false }).not.toEqual(snapshot);
  });

  it("studiosAreEmptyByDefaultAndFoldedLikeGenresOnARuleItemAndASeries", () => {
    expect(ruleItem(1).studios).toEqual([]);
    expect(ruleItemFoldedStudios(ruleItem(1))).toEqual([]);

    const item = { ...ruleItem(1), studios: ["A Studio"] };
    expect(item.studios).toEqual(["A Studio"]);
    expect(ruleItemFoldedStudios(item)).toEqual([foldNameAscii("A Studio")]);

    const show = series(7, { studios: ["B Network"] });
    expect(ruleSeriesFoldedStudios(show)).toEqual([foldNameAscii("B Network")]);
    expect(series(8).studios).toEqual([]);
  });

  it("primingFoldsAlsoPrimesStudios", () => {
    const folds = new NameFolds();
    const item = { ...ruleItem(1), studios: ["A Studio"] };
    const show = series(7, { studios: ["B Network"] });

    primeRuleItemFolds(item, folds);
    primeRuleSeriesFolds(show, folds);

    expect(ruleItemFoldedStudios(item)).toEqual([foldNameAscii("A Studio")]);
    expect(ruleSeriesFoldedStudios(show)).toEqual([foldNameAscii("B Network")]);
  });

  // ADR-0026: the fold-2 keys sit beside the fold-1 ones; fold 1 is unchanged.
  it("studiosHaveFoldTwoKeysBesideTheFoldOneKeys", () => {
    const item = {
      ...ruleItem(1),
      studios: ["Walt\u00a0Disney", "Pix\u2065ar"],
    };
    expect(ruleItemFoldedStudios(item)).toEqual([
      "walt\u00a0disney",
      "pix\u2065ar",
    ]);
    expect(ruleItemFoldedStudios2(item)).toEqual(["waltdisney", "pixar"]);
    expect(ruleItemHasEmptyStudioKey2(item)).toBe(false);

    const show = series(7, { studios: ["B\u3164Network"] });
    expect(ruleSeriesFoldedStudios(show)).toEqual(["b\u3164network"]);
    expect(ruleSeriesFoldedStudios2(show)).toEqual(["bnetwork"]);
    expect(ruleItemFoldedStudios2(ruleItem(2))).toEqual([]);
    expect(ruleItemHasEmptyStudioKey2(ruleItem(2))).toBe(false);
  });

  // The empty-key rule (applied by format 4, a later part) needs to know whether an item has a studio whose key is
  // empty; such a name has no key in the list.
  it("aStudioWhoseFoldTwoKeyIsEmptyIsRecorded", () => {
    const item = { ...ruleItem(1), studios: ["Pixar", "\u2800\u3164"] };
    expect(ruleItemFoldedStudios2(item)).toEqual(["pixar"]);
    expect(ruleItemHasEmptyStudioKey2(item)).toBe(true);
    const show = series(7, { studios: ["\u3164"] });
    expect(ruleSeriesFoldedStudios(show)).toEqual(["\u3164"]);
    expect(ruleSeriesHasEmptyStudioKey2(show)).toBe(true);
  });

  it("primingFoldsAlsoPrimesFoldTwoKeysSharedAcrossTheSnapshot", () => {
    const folds = new NameFolds();
    const one = { ...ruleItem(1), studios: ["Walt Disney", "Pixar"] };
    const two = { ...ruleItem(2), studios: ["Walt Disney", "Pixar"] };
    const single = { ...ruleItem(3), studios: ["Pixar"] };
    const show = series(7, { studios: ["\u3164", "Walt  Disney"] });

    for (const item of [one, two, single]) primeRuleItemFolds(item, folds);
    primeRuleSeriesFolds(show, folds);

    expect(ruleItemFoldedStudios2(one)).toEqual(["waltdisney", "pixar"]);
    expect(ruleItemFoldedStudios2(two)).toBe(ruleItemFoldedStudios2(one));
    expect(ruleItemFoldedStudios2(one)[0]).toBe(
      ruleSeriesFoldedStudios2(show)[0],
    );
    // A one-word list has the same keys under both folds: one list is held, not two.
    expect(ruleItemFoldedStudios2(single)).toBe(ruleItemFoldedStudios(single));
    expect(ruleSeriesHasEmptyStudioKey2(show)).toBe(true);
    expect(ruleItemHasEmptyStudioKey2(one)).toBe(false);
  });
});
