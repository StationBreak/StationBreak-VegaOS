// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { studioKey2 } from "../../model/studioFold2";
import type { RuleSeries } from "../../model/types";
import { episode, idOf, movie, series } from "../../testing/snapshots";
import { dropsFromGrownUp } from "../grownUpHold";
import { KID_STUDIOS, isMadeForKids } from "../kidHold";
import { KID_BUMP_ENTRIES, bumpListLists } from "../kidBumpList";
import { PROVIDER_ID_KEYS, PROVIDER_ID_KEYS_ENGINE } from "../providerIdKeys";
import { admits, ratingTierOf, type RatingTier } from "../ratingTier";

// Ported from KidHold7Test.kt: the moves up of `kid-hold-7` (ADR-0029): #988, #989, #990 and #1001. Each only ever moves a
// title up.

const showId = idOf(0x700);

function tier(
  rating: string | null,
  o: {
    tags?: string[];
    genres?: string[];
    studios?: string[];
  } = {},
): RatingTier {
  const film = movie(idOf(1), {
    rating,
    genres: o.genres ?? [],
    tags: o.tags ?? [],
    studios: o.studios ?? [],
  });
  return ratingTierOf(film, null);
}

const rens = { tvdb: "76088" };

function withIds(
  show: RuleSeries,
  ids: Readonly<Record<string, string>>,
): RuleSeries {
  return { ...show, providerIds: new Map(Object.entries(ids)) };
}

describe("KidHold7", () => {
  // --- #988: violence-heavy tags keep a PG or GP title out of family ---

  it("aViolenceHeavyTagMovesAPgOrGpFilmToTeen", () => {
    for (const tag of [
      "mass murder",
      "decapitation",
      "child-death",
      "Mass Murder",
      "CHILD-DEATH",
    ]) {
      for (const rating of ["PG", "GP", "TV-PG"]) {
        expect({ rating, tag, tier: tier(rating, { tags: [tag] }) }).toEqual({
          rating,
          tag,
          tier: "teen",
        });
      }
      expect(tier("PG")).toBe("family");
    }
  });

  it("plainMurderAndKillerDoNotBump", () => {
    for (const tag of [
      "murder",
      "killer",
      "serial killer",
      "mass",
      "death",
      "child",
    ]) {
      expect(tier("PG", { tags: [tag] })).toBe("family");
      expect(tier("GP", { tags: [tag] })).toBe("family");
    }
  });

  it("theViolenceTagsNeverSendATitleToAdultOnTheirOwnButAnExplicitTagStillDoes", () => {
    expect(tier("PG-13", { tags: ["mass murder"] })).toBe("teen");
    expect(tier("PG", { tags: ["child-death", "murder"] })).toBe("teen");
    expect(tier("PG", { tags: ["mass murder", "nudity"] })).toBe("adult");
  });

  it("aSeriesTagMovesItsEpisodes", () => {
    const show = series(showId, { rating: "TV-PG", tags: ["child-death"] });
    const ep = episode(idOf(2), showId);
    expect(ratingTierOf(ep, show)).toBe("teen");
    expect(ratingTierOf(ep, series(showId, { rating: "TV-PG" }))).toBe(
      "family",
    );
  });

  // The kids rule is unchanged: a title that is kids on a kid rating and evidence stays kids.
  it("aKidsTitleWithAFamilyVetoStaysKids", () => {
    const kids = ["Kids"];
    expect(tier("G", { tags: ["child-death"], genres: kids })).toBe("kids");
    expect(tier("TV-Y7", { genres: ["Kids", "Horror"] })).toBe("kids");
    expect(tier("PG", { tags: ["child-death"], genres: kids })).toBe("teen");
  });

  // --- #989: TV Tokyo is not kid evidence ---

  it("tvTokyoIsNotAKidStudioInAnySpelling", () => {
    const keys = new Set(KID_STUDIOS.map(studioKey2));
    for (const name of [
      "TV Tokyo",
      "TV Tokyo Corporation",
      "TVTokyo",
      "TV-Tokyo",
      "tv tokyo",
      "TV TOKYO",
    ]) {
      expect({ name, listed: keys.has(studioKey2(name)) }).toEqual({
        name,
        listed: false,
      });
      expect(
        isMadeForKids(
          movie(idOf(1), { rating: "TV-Y7", studios: [name] }),
          null,
        ),
      ).toBe(false);
    }
    expect(KID_STUDIOS.some((s) => s.toLowerCase().includes("tokyo"))).toBe(
      false,
    );
    expect(tier("TV-Y7", { studios: ["TV Tokyo"] })).toBe("family");
  });

  // --- #990: the bump-to-family list ---

  it("aListedKidsSeriesIsFamily", () => {
    const show = series(showId, {
      rating: "TV-Y7",
      genres: ["Animation", "Family"],
      providerIds: rens,
    });
    const ep = episode(idOf(2), showId);
    expect(ratingTierOf(ep, show)).toBe("family");
    expect(ratingTierOf(ep, withIds(show, {}))).toBe("kids");
    const listedIds: Record<string, string>[] = [
      { tmdb: "504" },
      { imdb: "tt0101178" },
      { imdb: "tt1", tvdb: "76088" },
    ];
    for (const ids of listedIds) {
      expect({ ids, tier: ratingTierOf(ep, withIds(show, ids)) }).toEqual({
        ids,
        tier: "family",
      });
    }
    expect(admits(ep, show)).toBe(false);
    expect(dropsFromGrownUp(ep, withIds(show, {}))).toBe(true);
    expect(dropsFromGrownUp(ep, show)).toBe(false);
  });

  it("theListMatchesOnIdsNeverOnTheTitle", () => {
    const show: RuleSeries = {
      ...series(showId, { rating: "TV-Y7", genres: ["Animation", "Family"] }),
      name: "The Ren & Stimpy Show",
    };
    expect(ratingTierOf(episode(idOf(2), showId), show)).toBe("kids");
    const notListed: Record<string, string>[] = [
      { tvdb: "504" },
      { TVDB: "76088" },
      { tvdb: " 76088" },
      { x: "76088" },
    ];
    for (const ids of notListed) {
      expect({
        ids,
        tier: ratingTierOf(episode(idOf(2), showId), withIds(show, ids)),
      }).toEqual({ ids, tier: "kids" });
    }
  });

  // The list moves kids to family and nothing else: Adult Party Cartoon is TV-MA, so a mis-scrape onto the 1991 ids
  // leaves it adult. A listed id never lifts a title either: TV-14 stays teen, an unrated one stays adult.
  it("theListCanNeverMoveATitleDown", () => {
    const ep = episode(idOf(2), showId);
    const adultParty = series(showId, {
      rating: "TV-MA",
      genres: ["Animation", "Comedy"],
      providerIds: rens,
    });
    expect(ratingTierOf(ep, adultParty)).toBe("adult");
    expect(ratingTierOf({ ...ep, officialRating: "TV-Y7" }, adultParty)).toBe(
      "adult",
    );
    expect(ratingTierOf(ep, { ...adultParty, officialRating: "TV-14" })).toBe(
      "teen",
    );
    expect(ratingTierOf(ep, { ...adultParty, officialRating: null })).toBe(
      "adult",
    );
    const explicit = {
      ...adultParty,
      officialRating: "TV-Y7",
      tags: ["nudity"],
    };
    expect(ratingTierOf(ep, explicit)).toBe("adult");
    // Adult Party Cartoon's own ids (tvdb 73287, imdb tt0371475) are not on the list.
    const real = withIds(adultParty, { tvdb: "73287", imdb: "tt0371475" });
    expect(ratingTierOf(ep, real)).toBe("adult");
    expect(bumpListLists(real)).toBe(false);
  });

  it("everyEntryHasAReasonAndIdsAndNoUnknownKeys", () => {
    expect(KID_BUMP_ENTRIES.length).toBeGreaterThan(0);
    for (const entry of KID_BUMP_ENTRIES) {
      expect(entry.reason.trim()).not.toBe("");
      expect(Object.keys(entry.ids).length).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(entry.ids)) {
        expect(PROVIDER_ID_KEYS_ENGINE.has(key)).toBe(true);
        expect(value.trim()).toBe(value);
        expect(value).not.toBe("");
      }
    }
  });

  it("theFirstEntryIsTheRenAndStimpyShow", () => {
    expect(KID_BUMP_ENTRIES.length).toBe(1);
    expect(KID_BUMP_ENTRIES[0].ids).toEqual({
      tvdb: "76088",
      tmdb: "504",
      imdb: "tt0101178",
    });
  });

  it("anUnknownSeriesOrAMovieIsNeverListed", () => {
    expect(bumpListLists(null)).toBe(false);
    expect(bumpListLists(series(showId))).toBe(false);
    const ep = episode(idOf(2), showId, {
      rating: "TV-Y7",
      genres: ["Kids"],
    });
    expect(ratingTierOf(ep, null)).toBe("adult");
  });

  // --- #1001: the Horror genre keeps a PG title out of family ---

  it("horrorMovesAFamilyTitleToTeen", () => {
    expect(tier("PG", { genres: ["Horror"] })).toBe("teen");
    expect(tier("GP", { genres: ["Horror", "Mystery"] })).toBe("teen");
    expect(tier("TV-PG", { genres: ["HORROR"] })).toBe("teen");
    expect(tier("TV-Y", { genres: ["Horror"] })).toBe("teen");
    const ep = episode(idOf(2), showId);
    expect(
      ratingTierOf(ep, series(showId, { rating: "TV-PG", genres: ["Horror"] })),
    ).toBe("teen");
  });

  it("thrillerMysteryAndAPlainAdventureStayFamily", () => {
    expect(tier("PG", { genres: ["Thriller"] })).toBe("family");
    expect(tier("PG", { genres: ["Mystery", "Thriller"] })).toBe("family");
    expect(tier("PG", { genres: ["Adventure"] })).toBe("family");
    expect(tier("PG", { genres: ["Horror comedy", "Scary"] })).toBe("family");
  });

  it("horrorNeverLowersATitleOrPassesAnExplicitOne", () => {
    expect(tier("PG-13", { genres: ["Horror"] })).toBe("teen");
    expect(tier("R", { genres: ["Horror"] })).toBe("adult");
    expect(tier("PG", { genres: ["Horror"], tags: ["nudity"] })).toBe("adult");
    expect(tier(null, { genres: ["Horror"] })).toBe("adult");
  });

  // Horror was never an adult genre for kids: a kid-rated title with kids evidence stays kids (#1001).
  it("aKidsHorrorTitleStaysKidsAndABumpedHorrorOneIsTeen", () => {
    expect(tier("G", { genres: ["Kids", "Horror"] })).toBe("kids");
    const show = series(showId, {
      rating: "TV-Y7",
      genres: ["Kids", "Horror"],
      providerIds: rens,
    });
    expect(ratingTierOf(episode(idOf(2), showId), show)).toBe("teen");
  });

  // #218: the bump list reads a prebuilt index, and a series whose ids are not a Map is a loud error, not a quiet "not listed".
  it("oneMatchingIdOfThreeIsEnoughAndTheKeyAndValueMustBothMatch", () => {
    const entry = KID_BUMP_ENTRIES[0];
    for (const [key, value] of Object.entries(entry.ids)) {
      expect({
        key,
        listed: bumpListLists(withIds(series(showId), { [key]: value })),
      }).toEqual({ key, listed: true });
    }
    // The right value under another key, or the right key with another value, is not a match.
    expect(bumpListLists(withIds(series(showId), { tmdb: "76088" }))).toBe(
      false,
    );
    expect(bumpListLists(withIds(series(showId), { tvdb: "504" }))).toBe(false);
    // A value with a colon cannot be mistaken for another key and value.
    expect(bumpListLists(withIds(series(showId), { tvdb: "76088:x" }))).toBe(
      false,
    );
    expect(bumpListLists(withIds(series(showId), { imdb: "tt0101178" }))).toBe(
      true,
    );
  });

  it("aSeriesWhoseIdsAreNotAMapThrows", () => {
    for (const ids of [
      { tvdb: "76088" },
      [["tvdb", "76088"]],
      null,
      undefined,
      "tvdb",
      new Set(["76088"]),
    ]) {
      const broken = {
        ...series(showId),
        providerIds: ids,
      } as unknown as RuleSeries;
      expect(() => bumpListLists(broken)).toThrow(TypeError);
    }
    const missing = { ...series(showId) } as unknown as Record<string, unknown>;
    delete missing.providerIds;
    expect(() => bumpListLists(missing as unknown as RuleSeries)).toThrow(
      TypeError,
    );
  });

  // The match is a string for a string, per key: no coercion.
  it("aNonStringValueOrKeyNeverMatches", () => {
    const entry = KID_BUMP_ENTRIES[0];
    const tvdb = entry.ids.tvdb as string;
    const loose = (key: unknown, value: unknown): RuleSeries =>
      ({
        ...series(showId),
        providerIds: new Map([[key, value]]),
      }) as unknown as RuleSeries;
    // A number or an object that prints as the listed value is not the value.
    expect(bumpListLists(loose("tvdb", Number(tvdb)))).toBe(false);
    expect(bumpListLists(loose("tvdb", { toString: () => tvdb }))).toBe(false);
    expect(bumpListLists(loose("tvdb", null))).toBe(false);
    expect(bumpListLists(loose(null, tvdb))).toBe(false);
    expect(bumpListLists(loose(76088, tvdb))).toBe(false);
    // The real thing still matches.
    expect(bumpListLists(loose("tvdb", tvdb))).toBe(true);
  });

  it("everyListedKeyIsAnEngineKeyAndEveryEntryListsASeries", () => {
    const known: readonly string[] = PROVIDER_ID_KEYS;
    for (const entry of KID_BUMP_ENTRIES) {
      const keys = Object.keys(entry.ids);
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        expect(known).toContain(key);
        expect(PROVIDER_ID_KEYS_ENGINE.has(key)).toBe(true);
        const value: unknown = (entry.ids as Record<string, unknown>)[key];
        expect(typeof value).toBe("string");
        expect((value as string).length).toBeGreaterThan(0);
      }
      // Every entry yields a LISTED member: a series carrying its ids is listed.
      const listed = {
        ...series(showId),
        providerIds: new Map(Object.entries(entry.ids)),
      } as RuleSeries;
      expect(bumpListLists(listed)).toBe(true);
    }
  });

  // The throw is a refusal to air, never the kids tier: the tier, the kid pool and the leftovers pool all throw for a broken
  // series, and none of them returns an item.
  it("aBrokenSeriesNeverReadsAsKidsAndNothingAirsFromIt", () => {
    const broken = {
      ...series(showId, { rating: "TV-Y7", genres: ["Animation", "Family"] }),
      providerIds: { tvdb: "76088" },
    } as unknown as RuleSeries;
    const ep = episode(idOf(77), showId);
    expect(() => ratingTierOf(ep, broken)).toThrow(/providerIds must be a Map/);
    expect(() => admits(ep, broken)).toThrow(/providerIds must be a Map/);
  });
});
