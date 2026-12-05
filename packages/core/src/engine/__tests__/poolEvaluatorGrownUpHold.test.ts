// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelRules } from "../../rules/types";
import {
  LIB,
  Src,
  episode,
  idOf,
  movie,
  rules,
  series,
  snapshot,
} from "../../testing/snapshots";
import { dropsFromGrownUp } from "../grownUpHold";
import type { Pool } from "../pool";
import { evaluatePool } from "../poolEvaluator";
import { POOL_GROWN_UP, POOL_KIDS_ONLY } from "../poolPolicy";

// Ported from PoolEvaluatorGrownUpHoldTest.kt. The grown-up hold of `grown-up-hold-5` (ADR-0028): a grown-up pool
// drops only the kids tier; the rest stays.

function libraryRules(): ChannelRules {
  return rules([Src.library(LIB)]);
}

function idsOf(pool: Pool) {
  return pool.items.map((it) => it.id);
}

const show = idOf(0x60);

function kidsRules(): ChannelRules {
  return rules([Src.library(LIB)], { maxRating: "PG" });
}

const animatedFamily = ["Animation", "Family"];

describe("PoolEvaluatorGrownUpHold", () => {
  it("aGRatedAnimatedFamilyFilmIsDroppedFromGrownUpAndKeptByAKidPool", () => {
    const snap = snapshot({
      items: [movie(idOf(1), { rating: "G", genres: animatedFamily })],
    });
    const grownUp = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(idsOf(grownUp)).toEqual([]);
    expect(grownUp.counts.madeForKidsOut).toBe(1);
    expect(idsOf(evaluatePool(kidsRules(), snap, POOL_KIDS_ONLY))).toEqual([
      idOf(1),
    ]);
  });

  it("anUnratedAnimatedFamilyFilmIsKeptByGrownUpAndHeldOutOfAKidPool", () => {
    for (const rating of [null, "NR", "Not Rated"]) {
      const snap = snapshot({
        items: [movie(idOf(1), { rating, genres: animatedFamily })],
      });
      const grownUp = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
      expect(idsOf(grownUp)).toEqual([idOf(1)]);
      expect(grownUp.counts.madeForKidsOut).toBe(0);
      const kids = evaluatePool(kidsRules(), snap, POOL_KIDS_ONLY);
      expect(idsOf(kids)).toEqual([]);
    }
  });

  it("aKidStudioFilmRatedTvPgIsKeptByGrownUp", () => {
    const snap = snapshot({
      items: [movie(idOf(1), { rating: "TV-PG", studios: ["Pixar"] })],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(idsOf(pool)).toEqual([idOf(1)]);
    expect(pool.counts.madeForKidsOut).toBe(0);
    expect(evaluatePool(kidsRules(), snap, POOL_KIDS_ONLY).items).toEqual([]);
  });

  it("aKidStudioFilmRatedPgIsFamilyAndKeptByGrownUp", () => {
    const snap = snapshot({
      items: [movie(idOf(1), { rating: "PG", studios: ["Pixar"] })],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(idsOf(pool)).toEqual([idOf(1)]);
    expect(pool.counts.madeForKidsOut).toBe(0);
  });

  it("aKidStudioFilmRatedGIsDroppedFromGrownUp", () => {
    const snap = snapshot({
      items: [movie(idOf(1), { rating: "G", studios: ["Pixar"] })],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(idsOf(pool)).toEqual([]);
    expect(pool.counts.madeForKidsOut).toBe(1);
  });

  // grown-up-hold-3 (ADR-0026): a kid studio spelled with a blank-width letter between its words still counts.
  it("aKidStudioSpelledWithAHangulFillerIsDroppedFromGrownUpAtG", () => {
    const lookAlike = movie(idOf(1), {
      rating: "G",
      studios: ["Cartoon\u3164Network"],
    });
    const snap = snapshot({
      items: [
        lookAlike,
        movie(idOf(2), { rating: "G", studios: ["Other Co"] }),
      ],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(idsOf(pool)).toEqual([idOf(2)]);
    expect(pool.counts.madeForKidsOut).toBe(1);
    expect(idsOf(evaluatePool(kidsRules(), snap, POOL_KIDS_ONLY))).toEqual([
      idOf(1),
    ]);
  });

  it("aKidStudioSeriesRatedTv14WithTv14EpisodesIsKeptByGrownUp", () => {
    const snap = snapshot({
      items: [
        episode(idOf(1), show, { rating: "TV-14" }),
        episode(idOf(2), show, { rating: "TV-14" }),
      ],
      series: [series(show, { rating: "TV-14", studios: ["Pixar"] })],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(idsOf(pool)).toEqual([idOf(1), idOf(2)]);
    expect(pool.counts.madeForKidsOut).toBe(0);
  });

  it("aKidsGenreFilmRatedAboveTheKidCeilingIsKeptByGrownUp", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: "PG-13", genres: ["Kids"] }),
        movie(idOf(2), { rating: "R", studios: ["Pixar"] }),
        movie(idOf(3), { rating: "TV-Y7", genres: ["Kids"] }),
      ],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(idsOf(pool)).toEqual([idOf(1), idOf(2)]);
    expect(pool.counts.madeForKidsOut).toBe(1);
  });

  it("grownUpKeepsALiveActionFamilyPgFilm", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: "PG", genres: ["Family", "Comedy"] }),
        movie(idOf(2), { rating: "PG", genres: ["Animation", "Family"] }),
      ],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(idsOf(pool)).toEqual([idOf(1), idOf(2)]);
    expect(pool.counts.madeForKidsOut).toBe(0);
  });

  it("anEpisodeWhoseSeriesIsMissingFromTheSnapshotIsDroppedWithNoCeiling", () => {
    const snap = snapshot({
      items: [episode(idOf(1), show, { rating: "TV-Y" })],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(idsOf(pool)).toEqual([]);
    expect(pool.counts.madeForKidsOut).toBe(0);
    expect(pool.counts.blockedByCeiling).toBe(1);
  });

  it("madeForKidsOutCountsOnlyWhatIsDropped", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: "TV-Y", genres: ["Kids"] }),
        movie(idOf(2), { genres: ["Kids"] }),
        movie(idOf(3), { studios: ["Pixar"] }),
        movie(idOf(4), { rating: "G", genres: animatedFamily }),
        movie(idOf(5), { rating: "R" }),
      ],
    });
    const pool = evaluatePool(libraryRules(), snap, POOL_GROWN_UP);
    expect(pool.counts.madeForKidsOut).toBe(2);
    expect(pool.counts.heldOut).toBe(0);
    expect(idsOf(pool)).toEqual([idOf(2), idOf(3), idOf(5)]);
  });

  it("dropsFromGrownUpIsMadeForKidsAndWithinTheWidestKidCeiling", () => {
    const kept = movie(idOf(1), { rating: "TV-PG", studios: ["Pixar"] });
    const dropped = movie(idOf(2), { rating: "G", genres: animatedFamily });
    expect(dropsFromGrownUp(kept, null)).toBe(false);
    expect(dropsFromGrownUp(dropped, null)).toBe(true);
  });
});
