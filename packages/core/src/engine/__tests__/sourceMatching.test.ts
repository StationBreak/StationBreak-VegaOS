// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { POOL_OPEN } from "../poolPolicy";
import type { RuleItem, RuleSnapshot } from "../../model/types";
import type { Source } from "../../rules/types";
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
import { SourceMatcher } from "../sourceMatcher";

// Ported from SourceMatchingTest.kt. docs/rules-format.md, "Items and the pool", rule 2: one table per kind of source.

function hit(source: Source, item: RuleItem, snap: RuleSnapshot): boolean {
  const seriesId = item.item.seriesId;
  const known = seriesId === null ? null : (snap.series.get(seriesId) ?? null);
  return new SourceMatcher([source], snap).matches(item, known);
}

function check(
  source: Source,
  snap: RuleSnapshot,
  ...cases: [RuleItem, boolean][]
): void {
  cases.forEach(([entry, expected], index) => {
    expect([
      `case ${index} of ${source.kind}`,
      hit(source, entry, snap),
    ]).toEqual([`case ${index} of ${source.kind}`, expected]);
  });
}

const show = idOf(0x10);
const otherShow = idOf(0x11);
const season = idOf(0x20);
const otherLib = idOf(0xb0);

describe("SourceMatching", () => {
  it("library", () => {
    const snap = snapshot();
    check(
      Src.library(LIB),
      snap,
      [movie(idOf(1)), true],
      [movie(idOf(2), { library: otherLib }), false],
      [episode(idOf(3), show), true],
      [episode(idOf(4), show, { library: otherLib }), false],
    );
  });

  it("series", () => {
    const snap = snapshot({ series: [series(show), series(otherShow)] });
    check(
      Src.series(show),
      snap,
      [episode(idOf(1), show), true],
      [episode(idOf(2), otherShow), false],
      [episode(idOf(3), null), false],
      [movie(show), false],
      [movie(idOf(4)), false],
    );
  });

  it("collectionMemberKinds", () => {
    const box = idOf(0x30);
    const snap = snapshot({
      collections: [
        collection(box, {
          movies: [idOf(1)],
          episodes: [idOf(2), idOf(9)],
          series: [show],
          seasons: [season],
        }),
      ],
    });
    check(
      Src.collection(box),
      snap,
      [movie(idOf(1)), true],
      [episode(idOf(2), otherShow), true],
      [episode(idOf(3), show), true],
      [episode(idOf(4), otherShow, { seasonId: season }), true],
      [episode(idOf(5), otherShow, { seasonId: idOf(0x21) }), false],
      [episode(idOf(6), otherShow), false],
      [episode(idOf(7), null, { seasonId: season }), true],
      [episode(idOf(8), null), false],
      // A movie whose ID is listed under episodes does not match: the kinds differ.
      [movie(idOf(9)), false],
      [movie(idOf(10)), false],
    );
  });

  it("anEpisodeIdListedAsAMovieMemberDoesNotMatch", () => {
    const box = idOf(0x30);
    const snap = snapshot({
      collections: [collection(box, { movies: [idOf(1)] })],
    });
    check(Src.collection(box), snap, [episode(idOf(1), show), false]);
  });

  it("aCollectionAbsentFromTheSnapshotMatchesNothing", () => {
    const snap = snapshot();
    check(
      Src.collection(idOf(0x30)),
      snap,
      [movie(idOf(1)), false],
      [episode(idOf(2), show, { seasonId: season }), false],
    );
  });

  it("anEpisodeWithNoSeasonDoesNotMatchASeasonMember", () => {
    const box = idOf(0x30);
    const snap = snapshot({
      collections: [collection(box, { seasons: [season] })],
    });
    check(Src.collection(box), snap, [
      episode(idOf(1), show, { seasonId: null }),
      false,
    ]);
  });

  it("anEpisodeInASeasonTakesGenresOnlyFromItselfAndItsSeries", () => {
    // The snapshot holds no season record, and a season member of a collection brings no names with it.
    const box = idOf(0x30);
    const snap = snapshot({
      series: [series(show, { genres: ["Drama"] })],
      collections: [collection(box, { seasons: [season] })],
    });
    check(
      Src.genre("Comedy"),
      snap,
      [episode(idOf(1), show, { seasonId: season }), false],
      [episode(idOf(2), show, { seasonId: season, genres: ["Comedy"] }), true],
    );
    check(Src.genre("Drama"), snap, [
      episode(idOf(3), show, { seasonId: season }),
      true,
    ]);
  });

  it("whenToldToFailClosedAGenreOrTagMatchesAnEpisodeWhoseSeriesIsMissing", () => {
    const snap = snapshot({ series: [series(show)] });
    const ghost = idOf(0x99);
    for (const source of [Src.genre("Comedy"), Src.tag("Cut")]) {
      const matcher = new SourceMatcher([source], snap, true);
      // Series ID set, series missing: matches whatever its own names are.
      expect(matcher.matches(episode(idOf(1), ghost), null)).toBe(true);
      // Series present, no loose episode, no movie: own and series names only.
      expect(
        matcher.matches(episode(idOf(2), show), snap.series.get(show) ?? null),
      ).toBe(false);
      expect(matcher.matches(episode(idOf(3), null), null)).toBe(false);
      expect(matcher.matches(movie(idOf(4)), null)).toBe(false);
      // The tally counts it for the source once.
      const hits = new Int32Array(1);
      expect(matcher.tally(episode(idOf(5), ghost), null, hits)).toBe(true);
      expect(Array.from(hits)).toEqual([1]);
    }
    // Other kinds are unchanged by the flag.
    const library = new SourceMatcher([Src.library(otherLib)], snap, true);
    expect(library.matches(episode(idOf(6), ghost), null)).toBe(false);
  });

  it("byDefaultAGenreSourceUsesOwnNamesWhenTheSeriesIsMissing", () => {
    const matcher = new SourceMatcher([Src.genre("Comedy")], snapshot());
    expect(matcher.matches(episode(idOf(1), idOf(0x99)), null)).toBe(false);
  });

  it("genre", () => {
    const snap = snapshot({
      series: [
        series(show, { genres: ["Comedy"] }),
        series(otherShow, { genres: ["Drama"] }),
      ],
    });
    check(
      Src.genre("Comedy"),
      snap,
      [movie(idOf(1), { genres: ["Comedy"] }), true],
      [movie(idOf(2), { genres: ["Drama", "COMEDY"] }), true],
      [movie(idOf(3), { genres: ["Comedy "] }), false],
      [movie(idOf(4)), false],
      [episode(idOf(5), otherShow, { genres: ["Comedy"] }), true],
      // Inherited from the series.
      [episode(idOf(6), show), true],
      [episode(idOf(7), otherShow), false],
      // A series name is never used for a movie, and a movie has no series.
      [movie(idOf(8)), false],
      // A series absent from the snapshot: own names only.
      [episode(idOf(9), idOf(0x99)), false],
      [episode(idOf(10), idOf(0x99), { genres: ["comedy"] }), true],
      [episode(idOf(11), null), false],
    );
  });

  it("tag", () => {
    const snap = snapshot({
      series: [
        series(show, { tags: ["Classic"] }),
        series(otherShow, { genres: ["Classic"] }),
      ],
    });
    check(
      Src.tag("classic"),
      snap,
      [movie(idOf(1), { tags: ["CLASSIC"] }), true],
      [movie(idOf(2), { genres: ["Classic"] }), false],
      [episode(idOf(3), show), true],
      [episode(idOf(4), otherShow), false],
      [episode(idOf(5), idOf(0x99)), false],
      [episode(idOf(6), idOf(0x99), { tags: ["Classic"] }), true],
      [episode(idOf(7), show, { tags: ["Other"] }), true],
    );
  });

  it("yearRange", () => {
    const snap = snapshot({ series: [series(show)] });
    check(
      Src.yearRange(1990, 1999),
      snap,
      [movie(idOf(1), { year: 1990 }), true],
      [movie(idOf(2), { year: 1999 }), true],
      [movie(idOf(3), { year: 1989 }), false],
      [movie(idOf(4), { year: 2000 }), false],
      [movie(idOf(5), { year: 1995 }), true],
      [movie(idOf(6), { year: null }), false],
      [episode(idOf(7), show, { year: 1995 }), true],
      [episode(idOf(8), show, { year: null }), false],
    );
  });

  it("aSingleYearRangeIncludesThatYear", () => {
    check(
      Src.yearRange(2001, 2001),
      snapshot(),
      [movie(idOf(1), { year: 2001 }), true],
      [movie(idOf(2), { year: 2000 }), false],
      [movie(idOf(3), { year: 2002 }), false],
    );
  });

  it("tallyCountsEachSourceOncePerItemAndReturnsWhetherAnyMatched", () => {
    const snap = snapshot({
      series: [series(show, { genres: ["Comedy"] })],
    });
    const sources = [
      Src.genre("comedy"),
      Src.library(LIB),
      Src.series(otherShow),
      Src.genre("COMEDY"),
    ];
    const matcher = new SourceMatcher(sources, snap);
    const hits = new Int32Array(sources.length);
    // Own genre listed twice and the series' genre too: still one hit for each genre source.
    const both = episode(idOf(1), show, { genres: ["Comedy", "comedy"] });
    expect(matcher.tally(both, snap.series.get(show) ?? null, hits)).toBe(true);
    expect(Array.from(hits)).toEqual([1, 1, 0, 1]);
    const none = movie(idOf(2), { library: otherLib });
    expect(matcher.tally(none, null, hits)).toBe(false);
    expect(Array.from(hits)).toEqual([1, 1, 0, 1]);
    expect(
      matcher.tally(
        episode(idOf(3), otherShow, { library: otherLib }),
        null,
        hits,
      ),
    ).toBe(true);
    expect(Array.from(hits)).toEqual([1, 1, 1, 1]);
  });

  it("twoSourcesOnTheSameCollectionAreCountedSeparately", () => {
    const box = idOf(0x30);
    const snap = snapshot({
      collections: [collection(box, { movies: [idOf(1)] })],
    });
    const matcher = new SourceMatcher(
      [Src.collection(box), Src.collection(box)],
      snap,
    );
    const hits = new Int32Array(2);
    expect(matcher.tally(movie(idOf(1)), null, hits)).toBe(true);
    expect(Array.from(hits)).toEqual([1, 1]);
  });

  it("anItemSourceMatchesOnlyThatItem", () => {
    const snap = snapshot({ series: [series(show)] });
    check(
      Src.item(idOf(1)),
      snap,
      [movie(idOf(1)), true],
      [movie(idOf(2)), false],
      [episode(idOf(1), show), true],
      [episode(idOf(3), show), false],
      // An ID that is not an item (a series, a library) matches nothing.
      [movie(idOf(4)), false],
    );
    check(
      Src.item(show),
      snap,
      [episode(idOf(5), show), false],
      [movie(idOf(6), { library: LIB }), false],
    );
    check(Src.item(LIB), snap, [movie(idOf(7)), false]);
  });

  it("anItemExclusionRemovesOnlyThatItem", () => {
    const items = [movie(idOf(1)), movie(idOf(2)), episode(idOf(3), show)];
    const snap = snapshot({ items, series: [series(show)] });
    const pool = evaluatePool(
      rules([Src.library(LIB)], {
        exclusions: [Src.item(idOf(2)), Src.item(show)],
        formatVersion: 2,
      }),
      snap,
      POOL_OPEN,
    );
    expect(new Set(pool.items.map((it) => it.id))).toEqual(
      new Set([idOf(1), idOf(3)]),
    );
  });

  it("anItemSourceIsCountedOncePerItem", () => {
    const matcher = new SourceMatcher(
      [Src.item(idOf(1)), Src.item(idOf(1))],
      snapshot(),
    );
    const hits = new Int32Array(2);
    expect(matcher.tally(movie(idOf(1)), null, hits)).toBe(true);
    expect(Array.from(hits)).toEqual([1, 1]);
  });

  it("aStudioSourceMatchesTheItemOrItsSeries", () => {
    const snap = snapshot({
      series: [
        series(show, { studios: ["Studio A"] }),
        series(otherShow, { studios: ["Studio B"] }),
      ],
    });
    check(
      Src.studio("Studio A"),
      snap,
      [movie(idOf(1), { studios: ["Studio A"] }), true],
      [movie(idOf(2), { studios: ["Studio B", "Studio A"] }), true],
      [movie(idOf(3), { studios: ["Studio B"] }), false],
      [movie(idOf(4)), false],
      // Inherited from the series.
      [episode(idOf(5), show), true],
      [episode(idOf(6), otherShow), false],
      [episode(idOf(7), otherShow, { studios: ["Studio A"] }), true],
      // A series missing from the snapshot: own studios only, and no fail-closed match.
      [episode(idOf(8), idOf(0x99)), false],
      [episode(idOf(9), idOf(0x99), { studios: ["Studio A"] }), true],
      [episode(idOf(10), null), false],
    );
    const closed = new SourceMatcher([Src.studio("Studio A")], snap, true);
    expect(closed.matches(episode(idOf(11), idOf(0x99)), null)).toBe(false);
  });

  it("studioMatchingUsesTheStudioFold", () => {
    const snap = snapshot();
    const nbsp = " ";
    check(
      Src.studio("Studio A"),
      snap,
      [movie(idOf(1), { studios: ["STUDIO A"] }), true],
      [movie(idOf(2), { studios: [`Studio A${nbsp}`] }), true],
      [movie(idOf(3), { studios: ["Stu​dio A"] }), true],
      [movie(idOf(4), { studios: ["Studio  A"] }), false],
      [movie(idOf(5), { studios: ["Studiö A"] }), false],
    );
    // The rules' name is folded the same way.
    check(Src.studio(`  studio a${nbsp}`), snap, [
      movie(idOf(6), { studios: ["Studio A"] }),
      true,
    ]);
    // A name that cleans to nothing matches nothing.
    check(Src.studio("​"), snap, [movie(idOf(7), { studios: ["​"] }), false]);
    // A studio is not a genre or a tag.
    check(Src.studio("Comedy"), snap, [
      movie(idOf(8), { genres: ["Comedy"] }),
      false,
    ]);
  });

  it("aStudioSourceIsTalliedOncePerItem", () => {
    const matcher = new SourceMatcher(
      [Src.studio("Studio A"), Src.studio("studio a"), Src.studio("Studio B")],
      snapshot(),
    );
    const hits = new Int32Array(3);
    expect(
      matcher.tally(
        movie(idOf(1), { studios: ["Studio A", "STUDIO A"] }),
        null,
        hits,
      ),
    ).toBe(true);
    expect(Array.from(hits)).toEqual([1, 1, 0]);
  });
});
