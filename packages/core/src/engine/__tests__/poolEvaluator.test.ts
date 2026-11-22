// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries, RuleSnapshot } from "../../model/types";
import type { ChannelRules, Source } from "../../rules/types";
import {
  LIB,
  Src,
  collection,
  episode,
  idOf,
  movie,
  rules,
  series,
  snapshot,
} from "../../testing/snapshots";
import { evaluatePool } from "../poolEvaluator";
import { POOL_GROWN_UP, POOL_KIDS_ONLY, POOL_OPEN } from "../poolPolicy";

// Ported from PoolEvaluatorTest.kt. docs/rules-format.md, "Items and the pool", rules 3 and 4, and the counts.

const show = idOf(0x10);
const box = idOf(0x30);
const otherLib = idOf(0xb0);

function evalOf(rulesOf: ChannelRules, snap: RuleSnapshot) {
  return evaluatePool(rulesOf, snap, POOL_OPEN);
}

function one(entry: RuleItem, ...known: RuleSeries[]): RuleSnapshot {
  return snapshot({ items: [entry], series: known });
}

function poolIds(rulesOf: ChannelRules, snap: RuleSnapshot) {
  return evalOf(rulesOf, snap).items.map((it) => it.id);
}

function libraryRules(
  exclusions: readonly Source[] | null = null,
  maxRating: string | null = null,
): ChannelRules {
  return rules([Src.library(LIB)], { exclusions, maxRating });
}

describe("PoolEvaluator", () => {
  // Rule 3: union, then exclusions.

  it("anItemMatchingSeveralSourcesIsInThePoolOnceAndCountedForEach", () => {
    const a = movie(idOf(1), { genres: ["Comedy"], year: 1995 });
    const b = movie(idOf(2), { genres: ["Drama"], year: 1995 });
    const c = movie(idOf(3), { library: otherLib, genres: ["Comedy"] });
    const d = movie(idOf(4), { library: otherLib, genres: ["Action"] });
    const sources = [
      Src.library(LIB),
      Src.genre("comedy"),
      Src.yearRange(1990, 1999),
      Src.tag("none"),
    ];
    const pool = evalOf(
      rules(sources),
      snapshot({ items: [a, b, c, d], libraries: [LIB, otherLib] }),
    );
    expect(pool.items).toEqual([a.item, b.item, c.item]);
    expect(pool.counts.matchedBySource).toEqual([2, 2, 2, 0]);
    expect(pool.counts.excluded).toBe(0);
  });

  it("theSamePoolFromTwoSourcesThatSelectTheSameThing", () => {
    const a = movie(idOf(1));
    const pool = evalOf(
      rules([Src.library(LIB), Src.library(LIB)]),
      snapshot({ items: [a] }),
    );
    expect(pool.items).toEqual([a.item]);
    expect(pool.counts.matchedBySource).toEqual([1, 1]);
  });

  it("anExclusionOfEachKindRemovesItsItems", () => {
    const lib2 = otherLib;
    const items = [
      movie(idOf(1)),
      movie(idOf(2), { library: lib2 }),
      movie(idOf(3), { genres: ["Horror"] }),
      movie(idOf(4), { tags: ["Cut"] }),
      movie(idOf(5), { year: 1985 }),
      movie(idOf(6)),
      episode(idOf(7), show),
      episode(idOf(8), idOf(0x11)),
    ];
    const snap = snapshot({
      items,
      series: [series(show), series(idOf(0x11))],
      collections: [collection(box, { movies: [idOf(6)] })],
      libraries: [LIB, lib2],
    });
    const sources = [Src.library(LIB), Src.library(lib2)];
    const cases: [Source, number[]][] = [
      [Src.library(lib2), [2]],
      [Src.genre("HORROR"), [3]],
      [Src.tag("cut"), [4]],
      [Src.yearRange(1980, 1989), [5]],
      [Src.collection(box), [6]],
      [Src.series(show), [7]],
    ];
    for (const [exclusion, removed] of cases) {
      const pool = evalOf(rules(sources, { exclusions: [exclusion] }), snap);
      const gone = removed.map((n) => idOf(n));
      const expected = items
        .filter((entry) => !gone.includes(entry.item.id))
        .map((entry) => entry.item);
      expect(pool.items).toEqual(expected);
      expect(pool.counts.excluded).toBe(removed.length);
    }
  });

  it("aLibraryThatIsBothSourceAndExclusionLeavesAnEmptyPool", () => {
    const items = [movie(idOf(1)), movie(idOf(2)), episode(idOf(3), show)];
    const snap = snapshot({ items, series: [series(show)] });
    const pool = evalOf(libraryRules([Src.library(LIB)]), snap);
    expect(pool.items).toEqual([]);
    expect(pool.counts.matchedBySource).toEqual([3]);
    expect(pool.counts.excluded).toBe(3);
    expect(pool.counts.blockedByCeiling).toBe(0);
  });

  it("anItemThatMatchesNoSourceIsNotCountedAsExcluded", () => {
    const horror = movie(idOf(1), { library: otherLib, genres: ["Horror"] });
    const snap = snapshot({ items: [horror], libraries: [LIB, otherLib] });
    const pool = evalOf(libraryRules([Src.genre("Horror")]), snap);
    expect(pool.items).toEqual([]);
    expect(pool.counts.excluded).toBe(0);
  });

  it("noExclusionsMeansNothingIsExcluded", () => {
    const snap = snapshot({ items: [movie(idOf(1))] });
    expect(evalOf(libraryRules(null), snap).items.length).toBe(1);
    expect(evalOf(libraryRules([]), snap).items.length).toBe(1);
  });

  // Rule 4: the ceiling.

  it("aMovieUnderACeilingNeedsItsOwnRating", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: "G" }),
        movie(idOf(2), { rating: "PG" }),
        movie(idOf(3), { rating: "PG-13" }),
        movie(idOf(4), { rating: null }),
        movie(idOf(5), { rating: "" }),
        movie(idOf(6), { rating: "NR" }),
      ],
    });
    const pool = evalOf(libraryRules(null, "PG"), snap);
    expect(pool.items.map((it) => it.id)).toEqual([idOf(1), idOf(2)]);
    expect(pool.counts.blockedByCeiling).toBe(4);
  });

  it("withNoCeilingEveryRatingPasses", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: null }),
        movie(idOf(2), { rating: "NC-17" }),
        movie(idOf(3), { rating: "junk" }),
      ],
    });
    const pool = evalOf(libraryRules(), snap);
    expect(pool.items.length).toBe(3);
    expect(pool.counts.blockedByCeiling).toBe(0);
  });

  it("anEpisodeWithNoOwnRatingTakesItsSeriesRating", () => {
    const snap = one(
      episode(idOf(1), show, { rating: null }),
      series(show, { rating: "PG" }),
    );
    expect(poolIds(libraryRules(null, "PG"), snap)).toEqual([idOf(1)]);
    const snapEmpty = one(
      episode(idOf(1), show, { rating: "" }),
      series(show, { rating: "PG" }),
    );
    expect(poolIds(libraryRules(null, "PG"), snapEmpty)).toEqual([idOf(1)]);
  });

  it("theStaleCaseIsBlockedWhenTheSeriesWasReRatedAboveTheCeiling", () => {
    // Own TV-Y7, series now TV-MA, ceiling TV-PG: the series fails (b).
    const snap = one(
      episode(idOf(1), show, { rating: "TV-Y7" }),
      series(show, { rating: "TV-MA" }),
    );
    const pool = evalOf(libraryRules(null, "TV-PG"), snap);
    expect(pool.items).toEqual([]);
    expect(pool.counts.blockedByCeiling).toBe(1);
  });

  it("anEpisodeRatedGWhoseSeriesIsRatedRIsOutUnderPG", () => {
    // The architecture guardian's case: the movie check on the episode's own rating would let this through.
    const snap = one(
      episode(idOf(1), show, { rating: "G" }),
      series(show, { rating: "R" }),
    );
    const pool = evalOf(libraryRules(null, "PG"), snap);
    expect(pool.items).toEqual([]);
    expect(pool.counts.blockedByCeiling).toBe(1);
  });

  it("theReverseStaleCaseIsAlsoBlocked", () => {
    // Series re-rated down to G, the episode keeps a higher copy: (a) uses the own rating and blocks it.
    const snap = one(
      episode(idOf(1), show, { rating: "R" }),
      series(show, { rating: "G" }),
    );
    expect(poolIds(libraryRules(null, "PG"), snap)).toEqual([]);
  });

  it("aSeriesRatedNotRatedBlocksItsEpisodes", () => {
    const snap = snapshot({
      items: [
        episode(idOf(1), show, { rating: "G" }),
        episode(idOf(2), idOf(0x11), { rating: "G" }),
      ],
      series: [
        series(show, { rating: "NR" }),
        series(idOf(0x11), { rating: " " }),
      ],
    });
    expect(poolIds(libraryRules(null, "PG"), snap)).toEqual([]);
  });

  it("aSeriesWithNoRatingLeavesTheEpisodesOwnRatingToDecide", () => {
    const snap = snapshot({
      items: [
        episode(idOf(1), show, { rating: "G" }),
        episode(idOf(2), show, { rating: null }),
      ],
      series: [series(show, { rating: null })],
    });
    expect(poolIds(libraryRules(null, "PG"), snap)).toEqual([idOf(1)]);
  });

  it("aLooseEpisodeIsCheckedOnItsOwnRatingAlone", () => {
    const snap = snapshot({
      items: [
        episode(idOf(1), null, { rating: "G" }),
        episode(idOf(2), null, { rating: null }),
        episode(idOf(3), null, { rating: "R" }),
      ],
    });
    const pool = evalOf(libraryRules(null, "PG"), snap);
    expect(pool.items.map((it) => it.id)).toEqual([idOf(1)]);
    expect(pool.counts.blockedByCeiling).toBe(2);
    expect(pool.counts.episodesWithUnknownSeries).toBe(0);
  });

  it("anEpisodeWhoseSeriesIsNotInTheSnapshotIsBlockedUnderACeilingButAllowedWithNone", () => {
    const snap = snapshot({
      items: [episode(idOf(1), show, { rating: "G" })],
    });
    const blocked = evalOf(libraryRules(null, "PG"), snap);
    expect(blocked.items).toEqual([]);
    expect(blocked.counts.blockedByCeiling).toBe(1);
    expect(blocked.counts.episodesWithUnknownSeries).toBe(1);
    const open = evalOf(libraryRules(), snap);
    expect(open.items.map((it) => it.id)).toEqual([idOf(1)]);
    expect(open.counts.blockedByCeiling).toBe(0);
    expect(open.counts.episodesWithUnknownSeries).toBe(1);
  });

  it("blockedByCeilingCountsOnlyItemsThatSurvivedTheExclusions", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: "R" }),
        movie(idOf(2), { rating: "R", genres: ["Horror"] }),
        movie(idOf(3), { rating: "G", genres: ["Horror"] }),
        movie(idOf(4), { rating: "G" }),
      ],
    });
    const pool = evalOf(libraryRules([Src.genre("horror")], "PG"), snap);
    expect(pool.items.map((it) => it.id)).toEqual([idOf(4)]);
    expect(pool.counts.excluded).toBe(2);
    expect(pool.counts.blockedByCeiling).toBe(1);
  });

  // Tombstones, order and the other counts.

  it("anItemWithADeletionTimeIsKept", () => {
    const gone = movie(idOf(1), { deletedAtMs: 5_000n });
    const pool = evalOf(
      libraryRules(),
      snapshot({ items: [gone, movie(idOf(2))] }),
    );
    expect(pool.items.map((it) => it.id)).toEqual([idOf(1), idOf(2)]);
    expect(pool.items[0].deletedAtMs).toBe(5_000n);
  });

  it("episodesWithUnknownSeriesCountsSurvivorsBeforeTheCeiling", () => {
    const ghost = idOf(0x99);
    const items: RuleItem[] = [
      episode(idOf(1), ghost, { rating: "G" }),
      // Matched and then excluded: not counted.
      episode(idOf(2), ghost, { year: 1970 }),
      // Not matched by any source: not counted.
      episode(idOf(3), ghost, { library: otherLib }),
      // Series present: not counted.
      episode(idOf(4), show),
      // A loose episode has no series ID: not counted.
      episode(idOf(5), null),
      // Blocked by the ceiling but still counted.
      episode(idOf(6), ghost, { rating: "R" }),
      movie(idOf(7)),
    ];
    const known = [series(show, { rating: "G" })];
    const snap = snapshot({
      items,
      series: known,
      libraries: [LIB, otherLib],
    });
    const pool = evalOf(libraryRules([Src.yearRange(1970, 1970)], "PG"), snap);
    expect(pool.counts.episodesWithUnknownSeries).toBe(2);
  });

  it("unresolvedSourcesListsMissingCollectionsByIndexAndNeverLibraries", () => {
    const sources = [
      Src.library(LIB),
      Src.library(otherLib),
      Src.collection(box),
      Src.collection(idOf(0x31)),
      Src.genre("Comedy"),
      Src.series(idOf(0x77)),
      Src.yearRange(1990, 1999),
    ];
    const snap = snapshot({ collections: [collection(box)] });
    const pool = evalOf(rules(sources), snap);
    // A library missing from RuleSnapshot.libraries may only not have been asked for, so it is not listed.
    expect(pool.counts.unresolvedSources).toEqual([3]);
    expect(pool.counts.matchedBySource).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(pool.counts.unresolvedExclusions).toEqual([]);
  });

  it("unresolvedExclusionsListsMissingCollectionExclusionsByIndexIntoTheExclusions", () => {
    const exclusions = [
      Src.library(otherLib),
      Src.collection(box),
      Src.collection(idOf(0x31)),
      Src.genre("x"),
      Src.collection(idOf(0x32)),
    ];
    const snap = snapshot({ collections: [collection(box)] });
    const pool = evalOf(libraryRules(exclusions), snap);
    expect(pool.counts.unresolvedExclusions).toEqual([2, 4]);
    expect(pool.counts.unresolvedSources).toEqual([]);
  });

  // Fail-closed exclusions (rule 3 as amended): an exclusion that cannot be checked removes all it might remove.

  it("aCollectionExclusionMissingFromTheSnapshotEmptiesThePool", () => {
    const items = [
      movie(idOf(1), { rating: "G" }),
      movie(idOf(2), { rating: "R" }),
      episode(idOf(3), idOf(0x99), { rating: "G" }),
      movie(idOf(4), { library: otherLib }),
    ];
    const snap = snapshot({ items, libraries: [LIB, otherLib] });
    const pool = evalOf(libraryRules([Src.collection(box)], "PG"), snap);
    expect(pool.items).toEqual([]);
    // Every source-matched item is excluded; the unmatched one is not counted.
    expect(pool.counts.excluded).toBe(3);
    expect(pool.counts.blockedByCeiling).toBe(0);
    expect(pool.counts.episodesWithUnknownSeries).toBe(0);
    expect(pool.counts.matchedBySource).toEqual([3]);
    expect(pool.counts.unresolvedExclusions).toEqual([0]);
  });

  it("aMissingCollectionExclusionEmptiesThePoolEvenBesideAPresentOne", () => {
    const snap = snapshot({
      items: [movie(idOf(1))],
      collections: [collection(box)],
    });
    const pool = evalOf(
      libraryRules([Src.collection(box), Src.collection(idOf(0x31))]),
      snap,
    );
    expect(pool.items).toEqual([]);
    expect(pool.counts.excluded).toBe(1);
    expect(pool.counts.unresolvedExclusions).toEqual([1]);
  });

  it("aPresentCollectionExclusionStillOnlyRemovesItsMembers", () => {
    const snap = snapshot({
      items: [movie(idOf(1)), movie(idOf(2))],
      collections: [collection(box, { movies: [idOf(1)] })],
    });
    const pool = evalOf(libraryRules([Src.collection(box)]), snap);
    expect(pool.items.map((it) => it.id)).toEqual([idOf(2)]);
    expect(pool.counts.unresolvedExclusions).toEqual([]);
  });

  it("aGenreOrTagExclusionRemovesAnEpisodeWhoseSeriesIsMissingWhateverItsOwnNames", () => {
    const ghost = idOf(0x99);
    const items = [
      episode(idOf(1), ghost),
      episode(idOf(2), ghost, { genres: ["Drama"], tags: ["Other"] }),
      // A loose episode and a movie are checked on their own names only.
      episode(idOf(3), null),
      movie(idOf(4)),
      episode(idOf(5), show),
    ];
    const snap = snapshot({ items, series: [series(show)] });
    for (const exclusion of [Src.genre("Comedy"), Src.tag("Cut")]) {
      const pool = evalOf(libraryRules([exclusion]), snap);
      expect(pool.items.map((it) => it.id)).toEqual([
        idOf(3),
        idOf(4),
        idOf(5),
      ]);
      expect(pool.counts.excluded).toBe(2);
      expect(pool.counts.unresolvedExclusions).toEqual([]);
    }
  });

  it("aGenreSourceStillUsesOwnNamesWhenTheSeriesIsMissing", () => {
    const ghost = idOf(0x99);
    const snap = snapshot({
      items: [
        episode(idOf(1), ghost),
        episode(idOf(2), ghost, { genres: ["Comedy"] }),
      ],
    });
    const pool = evaluatePool(rules([Src.genre("comedy")]), snap, POOL_OPEN);
    expect(pool.items.map((it) => it.id)).toEqual([idOf(2)]);
  });

  it("anEpisodeRatedTvY7WhoseSeriesIsTvMaIsOutUnderTvY7", () => {
    const snap = one(
      episode(idOf(1), show, { rating: "TV-Y7" }),
      series(show, { rating: "TV-MA" }),
    );
    const pool = evalOf(libraryRules(null, "TV-Y7"), snap);
    expect(pool.items).toEqual([]);
    expect(pool.counts.blockedByCeiling).toBe(1);
  });

  it("anEmptySnapshotWithAnyCeilingStillWorks", () => {
    // ChannelRules rejects a ceiling that is not on the ladder, so evaluate's own eager check cannot be reached
    // with a constructed value; the check is there for a rules value built some other way.
    expect(evalOf(libraryRules(null, "TV-MA"), snapshot()).items).toEqual([]);
  });

  it("collectionsSyncedIsPassedThrough", () => {
    expect(
      evalOf(libraryRules(), snapshot({ collectionsSynced: true })).counts
        .collectionsSynced,
    ).toBe(true);
    expect(
      evalOf(libraryRules(), snapshot({ collectionsSynced: false })).counts
        .collectionsSynced,
    ).toBe(false);
  });

  it("anEmptySnapshotGivesAnEmptyPool", () => {
    const pool = evalOf(rules([Src.library(LIB), Src.genre("x")]), snapshot());
    expect(pool.items).toEqual([]);
    expect(pool.counts.matchedBySource).toEqual([0, 0]);
    expect(pool.counts.excluded).toBe(0);
  });

  it("theOutputKeepsTheOrderOfTheSnapshot", () => {
    // The builder does not sort: this order is not the ID order, and the pool must not change it.
    const items = [
      movie(idOf(9)),
      movie(idOf(3)),
      movie(idOf(7)),
      movie(idOf(1)),
    ];
    expect(evalOf(libraryRules(), snapshot({ items })).items).toEqual(
      items.map((it) => it.item),
    );
  });

  it("aDuplicateIdFailsEvenWhenNeitherCopyWouldBeKept", () => {
    const unmatched = movie(idOf(5), { library: otherLib });
    const run = () =>
      evalOf(
        libraryRules(),
        snapshot({ items: [movie(idOf(1)), unmatched, { ...unmatched }] }),
      );
    expect(run).toThrow(RangeError);
    expect(run).toThrow(idOf(5));
  });

  it("aDuplicateIsFoundWhereverItSitsRelativeToAnAscendingRun", () => {
    const unmatched = movie(idOf(5), { library: otherLib });
    const orders = [
      // Ascending, then the same ID again right after: an adjacent copy.
      [movie(idOf(1)), unmatched, { ...unmatched }, movie(idOf(9))],
      // Ascending, then out of order, then a copy of an ID from the ascending run.
      [movie(idOf(2)), movie(idOf(6)), movie(idOf(3)), movie(idOf(2))],
      // Out of order from the start, the copy last.
      [movie(idOf(8)), movie(idOf(4)), movie(idOf(6)), movie(idOf(4))],
    ];
    const named = [idOf(5), idOf(2), idOf(4)];
    orders.forEach((items, index) => {
      const run = () => evalOf(libraryRules(), snapshot({ items }));
      expect(run).toThrow(RangeError);
      expect(run).toThrow(named[index]);
    });
  });

  it("aDescentAfterAnAscendingRunKeepsTheOrderAndTheCounts", () => {
    const items = [
      movie(idOf(1)),
      movie(idOf(4)),
      movie(idOf(2)),
      movie(idOf(3), { library: otherLib }),
    ];
    const pool = evalOf(libraryRules(), snapshot({ items }));
    expect(pool.items).toEqual([items[0].item, items[1].item, items[2].item]);
  });

  it("theSameInputsGiveTheSamePoolEveryTime", () => {
    const snap = snapshot({
      items: [movie(idOf(2), { genres: ["A"] }), movie(idOf(1))],
    });
    const r = rules([Src.genre("a"), Src.library(LIB)]);
    expect(evalOf(r, snap)).toEqual(evalOf(r, snap));
  });

  // The kid hold (spec 18): a held evaluation is the app's narrowing, not rules-format behaviour.

  const kidShow = idOf(0x40);
  const grownShow = idOf(0x41);
  const goneShow = idOf(0x42);
  const heldIds = [1, 2, 3, 4, 5, 6].map((n) => idOf(n));

  function heldSnapshot(): RuleSnapshot {
    return snapshot({
      items: [
        movie(idOf(1), { rating: "G", genres: ["Kids"] }),
        movie(idOf(2), { rating: "PG", genres: ["Fantasy"] }),
        episode(idOf(3), kidShow, { rating: "TV-PG" }),
        movie(idOf(4), { rating: "Approved", genres: ["Kids"] }),
        episode(idOf(5), goneShow, { rating: "G", genres: ["Drama"] }),
        episode(idOf(6), grownShow, { rating: "TV-Y" }),
      ],
      series: [
        series(kidShow, { rating: "TV-PG", genres: ["Kids"] }),
        series(grownShow, { rating: "TV-Y", genres: ["Drama"] }),
      ],
    });
  }

  it("anUnheldEvaluationIsTodaysPoolWithNothingHeldOut", () => {
    const r = libraryRules(null, "PG-13");
    const pool = evaluatePool(r, heldSnapshot(), POOL_OPEN);
    expect(pool.counts.heldOut).toBe(0);
    expect(evaluatePool(r, heldSnapshot(), POOL_OPEN)).toEqual(pool);
  });

  it("theLadderIsUnchangedWhenNotHeld", () => {
    const pool = evaluatePool(
      libraryRules(null, "PG-13"),
      heldSnapshot(),
      POOL_OPEN,
    );
    // The TV-PG episode and the Approved movie are kept; only the unknown-series episode is blocked.
    expect(pool.items.map((it) => heldIds.indexOf(it.id) + 1)).toEqual([
      1, 2, 3, 4, 6,
    ]);
    expect(pool.counts.blockedByCeiling).toBe(1);
    expect(pool.counts.heldOut).toBe(0);
  });

  it("aHeldPgChannelKeepsOnlyKidsContentUnderTheKidTable", () => {
    const pool = evaluatePool(
      libraryRules(null, "PG"),
      heldSnapshot(),
      POOL_KIDS_ONLY,
    );
    // kid-hold-6: only the G kids movie is in the kids tier. The TV-Y Drama episode has a kid rating but no evidence
    // (family); the TV-PG kids episode is family; the Approved kids movie is unrated (adult); the Fantasy movie and the
    // episode of an unknown series are not kids either. All five are held out, none blocked.
    expect(pool.items.map((it) => it.id)).toEqual([idOf(1)]);
    expect(pool.counts.heldOut).toBe(5);
    expect(pool.counts.blockedByCeiling).toBe(0);
    expect(pool.counts.excluded).toBe(0);
  });

  it("anEpisodeOfAMissingSeriesThatFailsTheGateIsHeldOutNotCountedUnknown", () => {
    const ep = episode(idOf(1), goneShow, { rating: "G" });
    const snap = snapshot({ items: [ep] });
    const pool = evaluatePool(libraryRules(null, "PG"), snap, POOL_KIDS_ONLY);
    expect(pool.items).toEqual([]);
    expect(pool.counts.heldOut).toBe(1);
    expect(pool.counts.episodesWithUnknownSeries).toBe(0);
    expect(pool.counts.blockedByCeiling).toBe(0);
  });

  it("anEpisodeOfAMissingSeriesIsAdultEvenWithKidsNamesSoItIsHeldOut", () => {
    const ep = episode(idOf(1), goneShow, { rating: "G", genres: ["Kids"] });
    const snap = snapshot({ items: [ep] });
    const pool = evaluatePool(libraryRules(null, "PG"), snap, POOL_KIDS_ONLY);
    expect(pool.items).toEqual([]);
    expect(pool.counts.heldOut).toBe(1);
    expect(pool.counts.episodesWithUnknownSeries).toBe(0);
    expect(pool.counts.blockedByCeiling).toBe(0);
  });

  it("exclusionsComeBeforeTheHold", () => {
    const r = libraryRules([Src.genre("fantasy")], "PG");
    const pool = evaluatePool(r, heldSnapshot(), POOL_KIDS_ONLY);
    // The Fantasy movie, and the episode whose series is missing (a genre exclusion fails closed on it).
    expect(pool.counts.excluded).toBe(2);
    // kid-hold-6: the TV-PG kids episode (family), the Approved movie (unrated) and the TV-Y Drama episode (no evidence)
    // are held out.
    expect(pool.counts.heldOut).toBe(3);
  });

  it("aHeldPoolsCountsAddUpToWhatMatched", () => {
    const snap = heldSnapshot();
    for (const exclusions of [null, [Src.genre("fantasy")]]) {
      const pool = evaluatePool(
        libraryRules(exclusions, "PG"),
        snap,
        POOL_KIDS_ONLY,
      );
      const c = pool.counts;
      expect(snap.items.length).toBe(
        pool.items.length + c.excluded + c.heldOut + c.blockedByCeiling,
      );
    }
  });

  // The grown-up policy (ADR-0020).

  const kidsSeries = idOf(0x50);
  const pgSeries = idOf(0x51);

  function grownUpSnapshot(): RuleSnapshot {
    return snapshot({
      items: [
        movie(idOf(1), { rating: "TV-Y", genres: ["Kids"] }),
        movie(idOf(2), { rating: "PG" }),
        movie(idOf(3), { rating: "TV-PG" }),
        movie(idOf(4), { rating: null }),
        episode(idOf(5), kidsSeries, { rating: "TV-PG" }),
        episode(idOf(6), pgSeries, { rating: "TV-PG" }),
        movie(idOf(7), { rating: "TV-Y7-FV", genres: ["Kids"] }),
      ],
      series: [
        series(kidsSeries, { rating: "TV-Y7", genres: ["Kids"] }),
        series(pgSeries, { rating: "TV-PG" }),
      ],
    });
  }

  it("aGrownUpPoolDropsAnItemRatedTvYAndCountsItApart", () => {
    const pool = evaluatePool(libraryRules(), grownUpSnapshot(), POOL_GROWN_UP);
    expect(pool.items.map((it) => parseInt(it.id.slice(-2), 16))).toEqual([
      2, 3, 4, 6,
    ]);
    // The TV-Y movie, the TV-Y7-FV movie, and the TV-PG episode of a TV-Y7 series: the series rating decides
    // (kid-hold-5), so the episode is within the kid ceiling and made for kids.
    expect(pool.counts.madeForKidsOut).toBe(3);
    expect(pool.counts.heldOut).toBe(0);
    expect(pool.counts.blockedByCeiling).toBe(0);
  });

  it("aGrownUpPoolDropsAnEpisodeWhoseSeriesIsChildrensEvenWhenTheEpisodeIsOverTheKidCeiling", () => {
    const ep = episode(idOf(1), kidsSeries, { rating: "TV-PG" });
    const snap = snapshot({
      items: [ep],
      series: [series(kidsSeries, { rating: "TV-Y7", genres: ["Kids"] })],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(pool.items).toEqual([]);
    expect(pool.counts.madeForKidsOut).toBe(1);
    const kidEpisode = episode(idOf(2), kidsSeries, { rating: "TV-Y7" });
    const dropped = evaluatePool(
      libraryRules(),
      snapshot({ items: [kidEpisode], series: [...snap.series.values()] }),
      POOL_GROWN_UP,
    );
    expect(dropped.items).toEqual([]);
    expect(dropped.counts.madeForKidsOut).toBe(1);
  });

  it("aGrownUpPoolKeepsPgTvPgAndUnratedItems", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: "PG" }),
        movie(idOf(2), { rating: "TV-PG" }),
        movie(idOf(3)),
      ],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(pool.items.length).toBe(3);
    expect(pool.counts.madeForKidsOut).toBe(0);
  });

  it("aGrownUpPoolStillAppliesTheLadderCeilingToWhatItKeeps", () => {
    const pool = evaluatePool(
      libraryRules(null, "PG"),
      grownUpSnapshot(),
      POOL_GROWN_UP,
    );
    // TV-PG is on the PG step of the ladder; the unrated movie is blocked by the ceiling.
    expect(pool.counts.madeForKidsOut).toBe(3);
    expect(pool.items.map((it) => it.id)).toEqual([idOf(2), idOf(3), idOf(6)]);
    expect(pool.counts.blockedByCeiling).toBe(1);
  });

  it("openAndKidsOnlyAreUnchangedByTheGrownUpPolicy", () => {
    const snap = grownUpSnapshot();
    const open = evaluatePool(libraryRules(), snap, POOL_OPEN);
    expect(open.items.length).toBe(7);
    expect(open.counts.madeForKidsOut).toBe(0);
    expect(evaluatePool(libraryRules(), snap, POOL_OPEN)).toEqual(open);
    const kids = evaluatePool(libraryRules(null, "PG"), snap, POOL_KIDS_ONLY);
    expect(kids.counts.madeForKidsOut).toBe(0);
  });

  it("aGrownUpPoolsCountsAddUpToWhatMatched", () => {
    const snap = grownUpSnapshot();
    for (const exclusions of [null, [Src.genre("fantasy")]]) {
      for (const ceiling of [null, "PG"]) {
        const pool = evaluatePool(
          libraryRules(exclusions, ceiling),
          snap,
          POOL_GROWN_UP,
        );
        const c = pool.counts;
        expect(snap.items.length).toBe(
          pool.items.length +
            c.excluded +
            c.heldOut +
            c.madeForKidsOut +
            c.blockedByCeiling,
        );
      }
    }
  });

  // #215: the policy is a required argument, so a caller cannot get the open policy by leaving it out. The line below is a
  // type check (`@ts-expect-error` fails to compile when the call is allowed); it is never run.
  it("aCallWithoutAPolicyDoesNotCompile", () => {
    const never = (): void => {
      // @ts-expect-error evaluatePool needs a policy
      evaluatePool(rules([]), snapshot());
    };
    expect(typeof never).toBe("function");
  });
});
