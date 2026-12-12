// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../../model/types";
import { episode, idOf, movie, series } from "../../testing/snapshots";
import { dropsFromGrownUp, hasNoMetadata } from "../grownUpHold";
import { ratingLevelOf, isExplicit } from "../ratingMap";
import {
  EXPLICIT_TIER_GENRES,
  EXPLICIT_TIER_TAGS,
  RATING_TIER_ORDER,
  admits,
  ratingTierOf,
} from "../ratingTier";

// Ported from ExplicitTierTest.kt: the Explicit tier of `kid-hold-8` (#1078). Every trigger alone makes a title Explicit, on a
// movie, a series (its episodes inherit) and an episode, anime or not; the Adult signals that are not triggers stay Adult. The
// kid-rated rows at the end are this port's: with the rating map now reading GB-U, KR-ALL and the like as kid ratings, an
// Explicit signal must still keep a title out of kids.

const showId = idOf(0x800);

// The ratings of #1078, as scrapers write them, with and without a country prefix.
const EXPLICIT_RATINGS = [
  "X",
  "XXX",
  "AO",
  "Adults Only",
  "NC-17",
  "NC17",
  "TV-X",
  "TV-AO",
  "R18",
  "GB-R18",
  "NZ-R18",
  "R18+",
  "AU-R18+",
  "JP-R18+",
  "R-18",
  "JP-R-18",
  "X18+",
  "AU-X18+",
  "Restricted Screening",
  "KR-Restricted Screening",
  "제한상영가",
  "KR-제한상영가",
  "18 Restricted",
  "gb-r18",
  "GB:R18",
  "rated x",
];

const EXPLICIT_GENRES = [
  "Hentai",
  "Adult",
  "Erotica",
  "Erotic",
  "Porn",
  "Pornography",
  "Sexploitation",
];

const tierOf = (entry: RuleItem, show: RuleSeries | null = null) =>
  ratingTierOf(entry, show);

interface Trigger {
  readonly rating?: string | null;
  readonly genres?: readonly string[];
  readonly tags?: readonly string[];
}

// A trigger on its own, in every shape: a movie, an episode of a series that carries it, an episode that carries it on a
// clean series, anime or not. A clean title is otherwise TV-14 (teen) so only the trigger can move it.
function assertExplicitEverywhere(what: string, t: Trigger): void {
  const rating = t.rating ?? null;
  const genres = t.genres ?? [];
  const tags = t.tags ?? [];
  for (const anime of [false, true]) {
    const extra = anime ? ["Anime"] : [];
    const g = [...genres, ...extra];
    const at = (label: string) => `${label}, ${what}, anime ${anime}`;
    const film = movie(idOf(1), { rating: rating ?? "TV-14", genres: g, tags });
    expect({ at: at("movie"), tier: tierOf(film) }).toEqual({
      at: at("movie"),
      tier: "explicit",
    });
    // The stripped copy: the trigger and nothing else.
    const bare = movie(idOf(1), { rating, genres, tags });
    expect({ at: at("stripped"), tier: tierOf(bare) }).toEqual({
      at: at("stripped"),
      tier: "explicit",
    });
    const show = series(showId, { rating: rating ?? "TV-14", genres: g, tags });
    const inherited = episode(idOf(2), showId, { rating: null });
    expect({ at: at("inheriting"), tier: tierOf(inherited, show) }).toEqual({
      at: at("inheriting"),
      tier: "explicit",
    });
    const clean = series(showId, { rating: "TV-14", genres: extra });
    const own = episode(idOf(2), showId, { rating, genres, tags });
    expect({ at: at("own"), tier: tierOf(own, clean) }).toEqual({
      at: at("own"),
      tier: "explicit",
    });
    const alone = episode(idOf(2), null, {
      rating: rating ?? "TV-14",
      genres: g,
      tags,
    });
    expect({ at: at("no series"), tier: tierOf(alone) }).toEqual({
      at: at("no series"),
      tier: "explicit",
    });
  }
}

describe("ExplicitTier", () => {
  it("everyExplicitRatingAloneIsExplicit", () => {
    for (const rating of EXPLICIT_RATINGS) {
      assertExplicitEverywhere(`rating [${rating}]`, { rating });
    }
  });

  it("everyExplicitGenreAloneIsExplicit", () => {
    expect([...EXPLICIT_GENRES.map((g) => g.toLowerCase())].sort()).toEqual(
      [...EXPLICIT_TIER_GENRES].sort(),
    );
    for (const genre of EXPLICIT_GENRES) {
      assertExplicitEverywhere(`genre ${genre}`, { genres: [genre] });
    }
    assertExplicitEverywhere("genre folded", { genres: ["HENTAI"] });
  });

  it("everyExplicitTagAloneIsExplicit", () => {
    expect(EXPLICIT_TIER_TAGS).toHaveLength(21);
    for (const tag of EXPLICIT_TIER_TAGS) {
      assertExplicitEverywhere(`tag ${tag}`, { tags: [tag] });
    }
    assertExplicitEverywhere("tag folded", { tags: ["Softcore"] });
  });

  it("theAdultSignalsThatAreNotTriggersStayAdult", () => {
    const adult = [
      movie(idOf(1), { rating: "TV-MA", tags: ["ecchi", "nudity", "harem"] }),
      movie(idOf(1), { rating: "TV-14", tags: ["ecchi"] }),
      movie(idOf(1), { rating: "PG", tags: ["nudity"] }),
      movie(idOf(1), { rating: "PG-13", tags: ["sex comedy"] }),
      movie(idOf(1), { rating: "PG-13", tags: ["teen sex comedy"] }),
      movie(idOf(1), { rating: "R", tags: ["erotic thriller"] }),
      movie(idOf(1), { rating: "TV-MA", tags: ["erotic"] }),
      movie(idOf(1), { rating: "TV-14", tags: ["sex"] }),
      movie(idOf(1), { rating: "TV-14", genres: ["Ecchi"] }),
      movie(idOf(1), { rating: "R" }),
      movie(idOf(1), { rating: "TV-MA" }),
      movie(idOf(1), { rating: "NR" }),
      movie(idOf(1), { rating: "R", tags: ["porn industry"] }),
      movie(idOf(1), { rating: "R", tags: ["porn star"] }),
      movie(idOf(1), { rating: "R", tags: ["softcore porn"] }),
      movie(idOf(1), { rating: "R15+" }),
      movie(idOf(1), { rating: "18" }),
    ];
    for (const entry of adult) {
      expect({
        rating: entry.officialRating,
        tags: entry.tags,
        tier: tierOf(entry),
      }).toEqual({
        rating: entry.officialRating,
        tags: entry.tags,
        tier: "adult",
      });
    }
  });

  it("theTwoPornKeywordsOfThePlotAreNotTriggers", () => {
    expect(
      tierOf(movie(idOf(1), { rating: "TV-14", tags: ["porn industry"] })),
    ).toBe("teen");
    expect(
      tierOf(movie(idOf(1), { rating: "PG-13", tags: ["porn star"] })),
    ).toBe("teen");
  });

  it("theThreeNewAdultTagsKeepATitleOutOfTeenAndFamily", () => {
    for (const tag of ["sex comedy", "teen sex comedy", "erotic thriller"]) {
      for (const rating of ["G", "PG", "PG-13", "TV-14"]) {
        expect({
          tag,
          rating,
          tier: tierOf(movie(idOf(1), { rating, tags: [tag] })),
        }).toEqual({
          tag,
          rating,
          tier: "adult",
        });
      }
    }
  });

  it("aTitleWithNoMetadataIsAdultNotExplicit", () => {
    const film = movie(idOf(1));
    expect(tierOf(film)).toBe("adult");
    expect(hasNoMetadata(film, null)).toBe(true);
    const show = series(showId);
    const ep = episode(idOf(2), showId);
    expect(tierOf(ep, show)).toBe("adult");
    expect(hasNoMetadata(ep, show)).toBe(true);
    expect(hasNoMetadata(movie(idOf(1), { rating: "  " }), null)).toBe(true);
    // Any one field is metadata: a rating (NR included), a genre or a tag, on the entry or its series.
    expect(hasNoMetadata(movie(idOf(1), { rating: "NR" }), null)).toBe(false);
    expect(hasNoMetadata(movie(idOf(1), { genres: ["Drama"] }), null)).toBe(
      false,
    );
    expect(hasNoMetadata(movie(idOf(1), { tags: ["test"] }), null)).toBe(false);
    expect(hasNoMetadata(ep, series(showId, { rating: "TV-MA" }))).toBe(false);
    expect(hasNoMetadata(ep, series(showId, { genres: ["Drama"] }))).toBe(
      false,
    );
    expect(hasNoMetadata(ep, series(showId, { tags: ["test"] }))).toBe(false);
  });

  it("theTiersAreOrderedUpToExplicitAndTheGrownUpHoldDropsKidsAndExplicit", () => {
    expect(RATING_TIER_ORDER).toEqual([
      "kids",
      "family",
      "teen",
      "adult",
      "explicit",
    ]);
    const explicit = movie(idOf(1), { rating: "XXX" });
    expect(dropsFromGrownUp(explicit, null)).toBe(true);
    expect(admits(explicit, null)).toBe(false);
    expect(dropsFromGrownUp(movie(idOf(1), { rating: "R" }), null)).toBe(false);
    expect(
      dropsFromGrownUp(movie(idOf(1), { rating: "G", genres: ["Kids"] }), null),
    ).toBe(true);
  });

  it("theRatingMapPutsXAoAndAdultsOnlyAtTheTopAndLeavesTheRestAsTheyWere", () => {
    for (const rating of ["X", "AO", "Adults Only", "x", "Rated X"]) {
      expect(ratingLevelOf(rating)).toBe(7);
    }
    expect(ratingLevelOf("NC-17")).toBe(6); // NC-17 keeps its level; it is Explicit by the list
    for (const rating of ["R18", "R18+", "X18+", "NC17"]) {
      expect(ratingLevelOf(rating)).toBeNull();
    }
    expect(ratingLevelOf("GB-R18")).toBe(7); // kid-hold-13: BBFC R18 is level 7 with its prefix (#987)
    for (const rating of EXPLICIT_RATINGS)
      expect(isExplicit(rating)).toBe(true);
    for (const rating of [
      null,
      "",
      "R",
      "TV-MA",
      "18",
      "TV-14",
      "PG-13",
      "R15+",
      "MA15+",
      "GB-15",
      "NC",
      "17",
    ]) {
      expect({ rating, explicit: isExplicit(rating) }).toEqual({
        rating,
        explicit: false,
      });
    }
  });

  // A combined rating is Explicit when any part is.
  it("aCombinedRatingIsExplicitWhenAnyPartIs", () => {
    for (const rating of [
      "R/NC-17",
      "GB-R18/AU-X18+",
      "TV-MA / XXX",
      "PG-13/R18+",
    ]) {
      expect(isExplicit(rating)).toBe(true);
      expect(tierOf(movie(idOf(1), { rating }))).toBe("explicit");
    }
    for (const rating of ["R/TV-MA", "PG/PG-13", "TV-14/TV-MA", "gb/15"]) {
      expect(isExplicit(rating)).toBe(false);
    }
  });

  // Noise around a value does not hide it (#1088): odd spaces and dash variants, in ratings, genres and tags.
  it("noiseInARatingGenreOrTagDoesNotHideAnExplicitSignal", () => {
    const ratings = [
      "NC‑17",
      "NC–17",
      "NC—17",
      "NC−17",
      "NC 17",
      "R  18+",
      "R 18+",
    ];
    for (const rating of [
      ...ratings,
      "GB‑R18",
      "Adults  Only",
      "R/NC‑17",
      "R‑18",
    ]) {
      expect(isExplicit(rating)).toBe(true);
      assertExplicitEverywhere(`rating [${rating}]`, { rating });
    }
    // A tab or a no-break space in a rating stays off the ladder for the level (frozen kid-hold-5 vectors), but `isExplicit`
    // reads past it (fail up, kid-hold-9).
    for (const rating of [
      "\tNC-17",
      "NC-17 ",
      "R18 ",
      "\tX",
      "R 18+",
      "　XXX　",
    ]) {
      expect(isExplicit(rating)).toBe(true);
      assertExplicitEverywhere(`rating [${rating}]`, { rating });
    }
    expect(ratingLevelOf("\tPG")).toBeNull();
    for (const rating of ["0 7", "1 0", "1 8"]) {
      expect(ratingLevelOf(rating)).toBeNull();
      expect(isExplicit(rating)).toBe(false);
    }
    expect(ratingLevelOf("PG - 13")).toBe(3);
    expect(ratingLevelOf("PG‑13")).toBe(3);
    expect(ratingLevelOf("TV‑MA")).toBe(ratingLevelOf("TV-MA"));
    expect(isExplicit("R  15+")).toBe(false);
    for (const tag of [
      "x‑rated",
      "adult  film",
      "erotic movie",
      "softcore\t",
      " Porn Films ",
    ]) {
      assertExplicitEverywhere(`tag [${tag}]`, { tags: [tag] });
    }
    for (const genre of ["Hentai ", "\tPorn", "Sexploitation "]) {
      assertExplicitEverywhere(`genre [${genre}]`, { genres: [genre] });
    }
    expect(
      tierOf(movie(idOf(1), { rating: "TV-14", tags: ["porn  industry"] })),
    ).toBe("teen");
  });

  // An explicit value among several, on the title or its series, is found whatever else the lists hold (#1088).
  it("anExplicitGenreOrTagAmongOthersAndNextToCombinedRatingsMakesATitleExplicit", () => {
    const mixed = ["Drama", "Anime", "Comedy"];
    for (const genre of EXPLICIT_GENRES) {
      assertExplicitEverywhere(`genre ${genre} among others`, {
        genres: [...mixed, genre],
      });
      assertExplicitEverywhere(`genre ${genre} first`, {
        genres: [genre, ...mixed],
      });
    }
    for (const tag of EXPLICIT_TIER_TAGS) {
      assertExplicitEverywhere(`tag ${tag} among others`, {
        tags: ["test", "anime", tag, "nudity"],
      });
    }
    // A combined value in one string is one name, not a list: exact matching stays exact.
    expect(
      tierOf(movie(idOf(1), { rating: "TV-14", genres: ["Drama/Hentai"] })),
    ).toBe("teen");
    expect(
      tierOf(movie(idOf(1), { rating: "TV-14", tags: ["softcore, comedy"] })),
    ).toBe("teen");
    // A combined rating next to explicit genres and tags.
    expect(
      tierOf(
        movie(idOf(1), {
          rating: "R/TV-MA",
          genres: ["Drama", "Hentai"],
          tags: ["softcore"],
        }),
      ),
    ).toBe("explicit");
    expect(
      tierOf(movie(idOf(1), { rating: "R/TV-MA", genres: ["Drama"] })),
    ).toBe("adult");
  });

  // Blank and white-space-only values are missing, like null and empty ones (#1088).
  it("blankRatingsGenresAndTagsCountAsNoMetadata", () => {
    for (const blank of ["", " ", "  ", "\t", " ", "　", "  \t "]) {
      expect(hasNoMetadata(movie(idOf(1), { rating: blank }), null)).toBe(true);
      expect(hasNoMetadata(movie(idOf(1), { genres: [blank] }), null)).toBe(
        true,
      );
      expect(
        hasNoMetadata(movie(idOf(1), { tags: [blank, blank] }), null),
      ).toBe(true);
      const ep = episode(idOf(2), showId, { rating: blank });
      const show = series(showId, {
        rating: blank,
        genres: [blank],
        tags: [blank],
      });
      expect(hasNoMetadata(ep, show)).toBe(true);
      expect(
        hasNoMetadata(ep, series(showId, { genres: [blank, "Drama"] })),
      ).toBe(false);
    }
    expect(hasNoMetadata(movie(idOf(1), { rating: " NR " }), null)).toBe(false);
    expect(hasNoMetadata(movie(idOf(1), { tags: [" ", "test"] }), null)).toBe(
      false,
    );
  });

  // The kid ratings the map now reads (GB-U, KR-ALL, BR-L, DE-6, FR-U, AU-G, FSK-0) must not carry an Explicit signal into kids.
  it("aKidRatedKidsTitleWithAnExplicitSignalIsExplicitAndNeverKids", () => {
    const kidRatings = [
      "GB-U",
      "KR-ALL",
      "BR-L",
      "DE-6",
      "FR-U",
      "AU-G",
      "FSK-0",
      "G",
    ];
    for (const rating of kidRatings) {
      for (const tag of EXPLICIT_TIER_TAGS) {
        const film = movie(idOf(1), { rating, genres: ["Kids"], tags: [tag] });
        expect({ rating, tag, tier: tierOf(film) }).toEqual({
          rating,
          tag,
          tier: "explicit",
        });
        expect(admits(film, null)).toBe(false);
      }
    }
    const kidsShow = series(showId, { rating: "GB-U", genres: ["Kids"] });
    for (const rating of ["XXX", "NC-17", "X", "GB-R18", "AU-R", "SG R21"]) {
      const ep = episode(idOf(2), showId, { rating, genres: ["Kids"] });
      expect({ rating, tier: tierOf(ep, kidsShow) }).toEqual({
        rating,
        tier: "explicit",
      });
      expect(admits(ep, kidsShow)).toBe(false);
    }
    // Control: the same episode without the signal is kids.
    expect(
      tierOf(episode(idOf(3), showId, { genres: ["Kids"] }), kidsShow),
    ).toBe("kids");
  });

  // The tier is kept per entry (#464); it must still follow the series it is read against.
  it("is worked out again for the same entry against another series, and repeats when asked twice", () => {
    const ep = episode(idOf(4), showId, { rating: "TV-Y", genres: ["Kids"] });
    const plain = series(showId, { rating: "TV-Y" });
    const hentai = series(showId, { rating: "TV-Y", genres: ["Hentai"] });
    expect(tierOf(ep, plain)).toBe("kids");
    expect(tierOf(ep, plain)).toBe("kids");
    expect(tierOf(ep, hentai)).toBe("explicit");
    expect(tierOf(ep, plain)).toBe("kids");
    expect(tierOf(ep, null)).toBe("adult");
    expect(tierOf(ep, plain)).toBe("kids");
  });
});
