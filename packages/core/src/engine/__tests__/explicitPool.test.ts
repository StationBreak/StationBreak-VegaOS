// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId } from "../../model/types";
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
import { leftoversPool } from "../lineup/leftovers";
import { evaluatePool } from "../poolEvaluator";
import {
  POOL_CUSTOM,
  POOL_EXPLICIT_ONLY,
  POOL_GROWN_UP,
  POOL_KIDS_ONLY,
  type PoolPolicy,
} from "../poolPolicy";
import { EXPLICIT_TIER_TAGS, ratingTierOf } from "../ratingTier";

// Ported, with its own invented titles, from ExplicitPoolTest.kt (the parts that do not need the starter catalog): where an
// Explicit, Adult or no-metadata title may air under each policy (#1078, the #1035 invariants), the tier limit of a young
// ceiling for grown-up and custom channels (#1108), and After Hours (`explicitOnly`). The shipped recipes (After Hours, Tokyo
// After School, Level Up and the rest) come with the catalog.

const showId = idOf(0x900);

const explicitFilm = movie(idOf(0x10), {
  rating: "XXX",
  genres: ["Adult"],
  tags: ["porn"],
});
const sexploitation = movie(idOf(0x11), {
  rating: "R",
  genres: ["Comedy"],
  tags: ["sexploitation"],
});
const adultFilm = movie(idOf(0x12), { rating: "R", genres: ["Drama"] });
const ecchiShow = series(idOf(0x20), {
  rating: "TV-14",
  genres: ["Anime"],
  tags: ["ecchi"],
});
const ecchiEpisode = episode(idOf(0x21), idOf(0x20));
const familyFilm = movie(idOf(0x30), { rating: "PG", genres: ["Adventure"] });
const teenFilm = movie(idOf(0x31), { rating: "PG-13", genres: ["Adventure"] });
const kidsFilm = movie(idOf(0x32), { rating: "G", genres: ["Kids"] });
const bareFilm = movie(idOf(0x33), {});

const library = snapshot({
  items: [
    explicitFilm,
    sexploitation,
    adultFilm,
    ecchiEpisode,
    familyFilm,
    teenFilm,
    kidsFilm,
    bareFilm,
  ],
  series: [ecchiShow],
});

const EXPLICIT = new Set([explicitFilm.item.id, sexploitation.item.id]);

function broad(ceiling: string | null, policy: PoolPolicy): Set<CanonicalId> {
  const pool = evaluatePool(
    rules([Src.library(LIB)], { maxRating: ceiling }),
    library,
    policy,
  );
  return new Set(pool.items.map((item) => item.id));
}

function leftovers(
  ceiling: string | null,
  policy: PoolPolicy,
): Set<CanonicalId> {
  return new Set(
    leftoversPool(library, new Set(), ceiling, policy).items.map(
      (item) => item.id,
    ),
  );
}

const ids = (...entries: ReadonlyArray<{ item: { id: CanonicalId } }>) =>
  new Set(entries.map((e) => e.item.id));

describe("ExplicitPool", () => {
  it("theLibraryLandsInTheTiersItPromises", () => {
    expect(ratingTierOf(explicitFilm, null)).toBe("explicit");
    expect(ratingTierOf(sexploitation, null)).toBe("explicit");
    expect(ratingTierOf(adultFilm, null)).toBe("adult");
    expect(ratingTierOf(ecchiEpisode, ecchiShow)).toBe("adult");
    expect(ratingTierOf(familyFilm, null)).toBe("family");
    expect(ratingTierOf(teenFilm, null)).toBe("teen");
    expect(ratingTierOf(kidsFilm, null)).toBe("kids");
    expect(ratingTierOf(bareFilm, null)).toBe("adult");
  });

  it("noExplicitTitleIsInAGrownUpOrCustomLeftoversNorAGrownUpPool", () => {
    for (const policy of [POOL_GROWN_UP, POOL_CUSTOM]) {
      for (const ceiling of [null, "PG", "TV-14"]) {
        for (const id of leftovers(ceiling, policy)) {
          expect({
            ceiling,
            policy: policy.kind,
            leaked: EXPLICIT.has(id),
          }).toEqual({
            ceiling,
            policy: policy.kind,
            leaked: false,
          });
        }
      }
    }
    for (const ceiling of [null, "PG", "TV-14", "R", "NC-17"]) {
      for (const id of broad(ceiling, POOL_GROWN_UP)) {
        expect({ ceiling, leaked: EXPLICIT.has(id) }).toEqual({
          ceiling,
          leaked: false,
        });
      }
    }
    for (const id of leftovers("PG", POOL_KIDS_ONLY)) {
      expect(EXPLICIT.has(id)).toBe(false);
    }
  });

  it("anExplicitTitleIsBlockedByCeilingOnAGrownUpChannel", () => {
    const pool = evaluatePool(
      rules([Src.library(LIB)]),
      library,
      POOL_GROWN_UP,
    );
    expect(pool.counts.madeForKidsOut).toBe(1); // the kids film
    expect(pool.counts.blockedByCeiling).toBe(2); // the two Explicit titles
  });

  it("afterHoursTakesEveryExplicitTitleWithoutASourceAndDropsTheKidsTier", () => {
    // A source that matches nothing in the library: the Explicit titles air anyway.
    const nothing = rules([Src.genre("No Such Genre")]);
    const pool = evaluatePool(nothing, library, POOL_EXPLICIT_ONLY);
    expect(new Set(pool.items.map((i) => i.id))).toEqual(EXPLICIT);
    expect(pool.counts.matchedBySource).toEqual([0]);
    // Its own sources still bring in grown-up titles (the TV-14 ecchi anime is Adult and on it), not the kids tier.
    const own = rules([Src.genre("Anime"), Src.genre("Kids")]);
    const withOwn = evaluatePool(own, library, POOL_EXPLICIT_ONLY);
    expect(new Set(withOwn.items.map((i) => i.id))).toEqual(
      new Set([...EXPLICIT, ecchiEpisode.item.id]),
    );
    expect(withOwn.counts.madeForKidsOut).toBe(1);
    expect(withOwn.items.map((i) => i.id)).not.toContain(kidsFilm.item.id);
    // No tier limit under After Hours, and the ceiling is read as for grown-up channels.
    expect(
      new Set(
        evaluatePool(
          rules([Src.library(LIB)], { maxRating: "R" }),
          library,
          POOL_EXPLICIT_ONLY,
        ).items.map((i) => i.id),
      ).has(explicitFilm.item.id),
    ).toBe(false); // XXX is level 7: above an R ceiling
    expect(broad(null, POOL_EXPLICIT_ONLY).has(explicitFilm.item.id)).toBe(
      true,
    );
  });

  it("afterHoursLeftoversAreTheExplicitTierAndEverythingElseIsHeldOut", () => {
    const pool = leftoversPool(library, new Set(), null, POOL_EXPLICIT_ONLY);
    expect(new Set(pool.items.map((i) => i.id))).toEqual(EXPLICIT);
    expect(pool.counts.heldOut).toBe(library.items.length - EXPLICIT.size);
  });

  it("youngBandsFollowTiersFamilyTakesFamilyAndTeenTakesFamilyAndTeen", () => {
    const familyBand = broad("PG", POOL_GROWN_UP);
    const teenBand = broad("TV-14", POOL_GROWN_UP);
    expect(familyBand).toEqual(ids(familyFilm));
    expect(teenBand).toEqual(ids(familyFilm, teenFilm));
    expect(leftovers("PG", POOL_GROWN_UP)).toEqual(ids(familyFilm));
    expect(leftovers("TV-14", POOL_GROWN_UP)).toEqual(
      ids(familyFilm, teenFilm),
    );
    // A custom channel under a young ceiling follows its band's tier limit (#1108); with no ceiling, or a higher one, it has no
    // hidden filters.
    expect(broad("TV-14", POOL_CUSTOM)).toEqual(
      new Set([...teenBand, kidsFilm.item.id]), // a custom channel keeps the kids tier
    );
    expect(broad("PG", POOL_CUSTOM)).toEqual(
      new Set([...familyBand, kidsFilm.item.id]), // a custom channel keeps the kids tier
    );
    expect(broad("R", POOL_CUSTOM).has(adultFilm.item.id)).toBe(true);
    expect(broad(null, POOL_CUSTOM).has(explicitFilm.item.id)).toBe(true);
  });

  it("aTitleWithNoMetadataIsOutOfTheGrownUpLeftoversButOnAChannelWhoseSourcesMatchIt", () => {
    for (const policy of [POOL_GROWN_UP, POOL_CUSTOM]) {
      const pool = leftovers(null, policy);
      expect({ policy: policy.kind, bare: pool.has(bareFilm.item.id) }).toEqual(
        {
          policy: policy.kind,
          bare: false,
        },
      );
      expect(pool.has(adultFilm.item.id)).toBe(true);
    }
    expect(broad(null, POOL_GROWN_UP).has(bareFilm.item.id)).toBe(true);
  });

  // An episode whose series row is missing can't show its series' explicit signals: fail up.
  it("anEpisodeOfAMissingSeriesLeavesGrownUpLeftoversAndGrownUpPoolsWithNoCeiling", () => {
    const missing = idOf(0xb00);
    const orphan = episode(idOf(0xb01), missing, {
      rating: "TV-MA",
      genres: ["Anime"],
    });
    const nr = episode(idOf(0xb02), missing, { rating: "NR", tags: ["anime"] });
    const snap = snapshot({ items: [orphan, nr] });
    for (const policy of [POOL_GROWN_UP, POOL_CUSTOM]) {
      expect(leftoversPool(snap, new Set(), null, policy).items).toEqual([]);
    }
    const all = rules([Src.library(LIB)]);
    expect(evaluatePool(all, snap, POOL_GROWN_UP).items).toEqual([]);
    // A custom channel keeps no hidden filters.
    expect(
      new Set(evaluatePool(all, snap, POOL_CUSTOM).items.map((i) => i.id)),
    ).toEqual(ids(orphan, nr));
  });

  // Each Explicit tag, on an anime and on a non-anime film alike (#1088): on After Hours' pool, and in no grown-up pool.
  it("eachExplicitTagPutsAnimeAndNonAnimeFilmsOnAfterHoursAlone", () => {
    const films = EXPLICIT_TIER_TAGS.flatMap((tag, i) => [
      movie(idOf(0xc00 + 2 * i), { rating: "TV-14", tags: [tag] }),
      movie(idOf(0xc01 + 2 * i), {
        rating: "TV-14",
        genres: ["Anime"],
        tags: [tag],
      }),
    ]);
    const snap = snapshot({ items: films });
    const all = new Set(films.map((f) => f.item.id));
    const ah = evaluatePool(
      rules([Src.genre("No Such Genre")]),
      snap,
      POOL_EXPLICIT_ONLY,
    );
    expect(new Set(ah.items.map((i) => i.id))).toEqual(all);
    const grownUp = evaluatePool(
      rules([Src.library(LIB)]),
      snap,
      POOL_GROWN_UP,
    );
    expect(grownUp.items).toEqual([]);
    for (const policy of [POOL_GROWN_UP, POOL_CUSTOM]) {
      expect(leftoversPool(snap, new Set(), null, policy).items).toEqual([]);
    }
  });

  // An app channel reads the series rating alone for an episode of a known rated series (`grown-up-hold-16`); `open` keeps
  // rules-format rule 4.
  it("anAppChannelPlacesAnEpisodeByItsSeriesRatingAlone", () => {
    const g = series(showId, { rating: "G" });
    const snap = snapshot({
      items: [episode(idOf(1), showId, { rating: "R" })],
      series: [g],
    });
    const channel = rules([Src.library(LIB)], { maxRating: "PG" });
    for (const policy of [POOL_GROWN_UP, POOL_CUSTOM, POOL_EXPLICIT_ONLY]) {
      const pool = evaluatePool(channel, snap, policy);
      expect({ policy: policy.kind, ids: pool.items.map((i) => i.id) }).toEqual(
        {
          policy: policy.kind,
          ids: [idOf(1)],
        },
      );
    }
    const over = snapshot({
      items: [episode(idOf(1), showId, { rating: "G" })],
      series: [series(showId, { rating: "R" })],
    });
    const blocked = evaluatePool(channel, over, POOL_GROWN_UP);
    expect(blocked.items).toEqual([]);
    expect(blocked.counts.blockedByCeiling).toBe(1);
  });
});
