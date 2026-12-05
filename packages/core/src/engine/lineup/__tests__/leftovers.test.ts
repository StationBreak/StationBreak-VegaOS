// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  episode,
  idOf,
  movie,
  series,
  snapshot,
} from "../../../testing/snapshots";
import { POOL_GROWN_UP, POOL_KIDS_ONLY, POOL_OPEN } from "../../poolPolicy";
import { leftoversPool } from "../leftovers";
import type { Pool } from "../../pool";

// Ported from LeftoversTest.kt: the leftovers pool, the snapshot minus what is claimed, under the same rating ceiling
// as `evaluatePool`.

const show = idOf(0x10);
const ids = (pool: Pool) => pool.items.map((item) => item.id);

describe("Leftovers", () => {
  it("loneSeriesAirsOnLeftovers", () => {
    const snap = snapshot({
      items: [episode(idOf(1), show), episode(idOf(2), show)],
      series: [series(show)],
    });
    const pool = leftoversPool(snap, new Set(), null, POOL_OPEN);
    expect(ids(pool)).toEqual([idOf(1), idOf(2)]);
    expect(pool.counts.matchedBySource).toEqual([]);
  });

  it("claimedItemsAreLeftOut", () => {
    const snap = snapshot({
      items: [movie(idOf(1)), movie(idOf(2)), movie(idOf(3))],
    });
    const pool = leftoversPool(snap, new Set([idOf(2)]), null, POOL_OPEN);
    expect(ids(pool)).toEqual([idOf(1), idOf(3)]);
  });

  it("nothingLeftGivesEmptyPool", () => {
    const snap = snapshot({
      items: [movie(idOf(1)), movie(idOf(2))],
      collectionsSynced: false,
    });
    const pool = leftoversPool(
      snap,
      new Set([idOf(1), idOf(2)]),
      "PG",
      POOL_OPEN,
    );
    expect(pool.items).toEqual([]);
    expect(pool.counts.blockedByCeiling).toBe(0);
    expect(pool.counts.collectionsSynced).toBe(false);
  });

  it("kidsLeftoversAppliesCeiling", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: null }),
        movie(idOf(2), { rating: "R" }),
        movie(idOf(3), { rating: "G" }),
      ],
    });
    const pool = leftoversPool(snap, new Set(), "PG", POOL_OPEN);
    expect(ids(pool)).toEqual([idOf(3)]);
    expect(pool.counts.blockedByCeiling).toBe(2);
  });

  it("episodeOfUnknownSeriesBlockedUnderCeiling", () => {
    const snap = snapshot({ items: [episode(idOf(1), show, { rating: "G" })] });
    const under = leftoversPool(snap, new Set(), "PG", POOL_OPEN);
    expect(under.items).toEqual([]);
    expect(under.counts.blockedByCeiling).toBe(1);
    expect(under.counts.episodesWithUnknownSeries).toBe(1);
    expect(leftoversPool(snap, new Set(), null, POOL_OPEN).items).toHaveLength(
      1,
    );
  });

  it("aCeilingOffTheLadderIsRefusedLikeThePoolEvaluator", () => {
    expect(() =>
      leftoversPool(snapshot({}), new Set(), "XX", POOL_OPEN),
    ).toThrow(new RangeError("The rating ceiling is not on the ladder"));
  });

  it("aHeldLeftoversChannelDropsGrownUpItemsAndKeepsKidsItemsUnderTheCeiling", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: "G", genres: ["Kids"] }),
        movie(idOf(2), { rating: "G", genres: ["Drama"] }),
        movie(idOf(3), { rating: "TV-PG", genres: ["Kids"] }),
        movie(idOf(4), { rating: "G", genres: ["Kids"] }),
      ],
    });
    const pool = leftoversPool(snap, new Set([idOf(4)]), "PG", POOL_KIDS_ONLY);
    expect(ids(pool)).toEqual([idOf(1)]);
    // kid-hold-6: a TV-PG kids film is family, not kids, so it is held out, not blocked.
    expect(pool.counts.heldOut).toBe(2);
    expect(pool.counts.blockedByCeiling).toBe(0);
    const unheld = leftoversPool(snap, new Set([idOf(4)]), "PG", POOL_OPEN);
    expect(unheld.counts.heldOut).toBe(0);
    expect(ids(unheld)).toEqual([idOf(1), idOf(2), idOf(3)]);
  });

  it("aHeldLeftoversEpisodeOfAnUnknownSeriesIsHeldOutAndNotCountedUnknown", () => {
    const snap = snapshot({ items: [episode(idOf(1), show, { rating: "G" })] });
    const pool = leftoversPool(snap, new Set(), "PG", POOL_KIDS_ONLY);
    expect(pool.counts.heldOut).toBe(1);
    expect(pool.counts.episodesWithUnknownSeries).toBe(0);
    expect(pool.counts.blockedByCeiling).toBe(0);
  });

  it("aGrownUpLeftoversPolicyDropsChildrensRatedItemsAndCountsThemApart", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: "TV-Y", genres: ["Kids"] }),
        movie(idOf(2), { rating: "PG" }),
        movie(idOf(3), { rating: null, genres: ["Drama"] }),
      ],
    });
    const pool = leftoversPool(snap, new Set(), null, POOL_GROWN_UP);
    expect(ids(pool)).toEqual([idOf(2), idOf(3)]);
    expect(pool.counts.madeForKidsOut).toBe(1);
    expect(pool.counts.heldOut).toBe(0);
  });

  it("theGrownUpLeftoversDropsOnlyWhatAKidChannelCouldTake", () => {
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: "G", studios: ["Pixar"] }),
        movie(idOf(2), { rating: "PG-13", genres: ["Kids"] }),
        movie(idOf(3), { rating: "G", genres: ["Animation", "Family"] }),
        movie(idOf(4), { rating: "PG", genres: ["Family", "Comedy"] }),
        movie(idOf(5), { rating: "R" }),
      ],
    });
    const pool = leftoversPool(snap, new Set(), null, POOL_GROWN_UP);
    expect(ids(pool)).toEqual([idOf(2), idOf(4), idOf(5)]);
    expect(pool.counts.madeForKidsOut).toBe(2);
  });

  it("theGrownUpLeftoversKeepsUnratedAnimatedFamilyAndKidStudioTitlesNoKidChannelCanTake", () => {
    const animated = ["Animation", "Family"];
    const snap = snapshot({
      items: [
        movie(idOf(1), { rating: null, genres: animated }),
        movie(idOf(2), { rating: "NR", genres: animated }),
        movie(idOf(3), { rating: "Not Rated", genres: animated }),
        movie(idOf(4), { rating: "TV-PG", studios: ["Pixar"] }),
        episode(idOf(6), show, { rating: "TV-14" }),
        movie(idOf(5), { rating: "G", genres: animated }),
      ],
      series: [series(show, { rating: "TV-14", studios: ["Pixar"] })],
    });
    const grownUp = leftoversPool(snap, new Set(), null, POOL_GROWN_UP);
    expect(ids(grownUp)).toEqual([idOf(1), idOf(2), idOf(3), idOf(4), idOf(6)]);
    expect(grownUp.counts.madeForKidsOut).toBe(1);
    const kids = leftoversPool(snap, new Set(), "PG", POOL_KIDS_ONLY);
    expect(ids(kids)).toEqual([idOf(5)]);
  });
});
