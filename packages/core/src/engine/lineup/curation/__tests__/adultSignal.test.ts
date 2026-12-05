// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CanonicalId } from "../../../../model/types";
import { scheduleItemGroupId } from "../../../../model/types";
import {
  Library,
  channel,
  collection,
  idOf,
  sourceCollection,
} from "../../../../testing/curationFixtures";
import { exactMatcher, type Theme } from "../../theme";
import { Curation } from "../curation";
import { Src } from "../../../../testing/snapshots";

// Ported from AdultSignalTest.kt (catalog 17, #1154): a recipe with `adultSignalOnGenreEntry` admits a title that comes in on its
// genre only with a rating of PG-13 / TV-14 or higher. A title that reaches the channel by a tag source, a theme studio or an
// anchor is admitted as before, and a recipe without the flag admits what it did. Nothing in the catalog sets the flag yet (the
// catalog PR does); these tests build their own recipes.

const cartoon = ["Animation"];
const studio = exactMatcher("Quillion Studios");
const flagged: Theme = {
  anchors: [],
  themeStudios: [studio],
  format: null,
  animeOnly: false,
  adultSignalOnGenreEntry: true,
};

function admitted(
  lib: Library,
  titles: readonly CanonicalId[],
  theme: Theme = flagged,
  anchors: ReturnType<typeof sourceCollection>[] = [],
): Set<CanonicalId> {
  const pool = lib.itemsOf(titles);
  const ch = channel("after-dark", 516, cartoon, pool, {
    anchors,
    theme,
    extraSources: [Src.tag("adult animation")],
  });
  return new Set(
    Curation.lateOn(lib.snapshot(), ch, null).items.map(scheduleItemGroupId),
  );
}

describe("the adult signal on genre entry", () => {
  it("aKidRatedCartoonWithNoFamilyGenreIsOut", () => {
    const lib = new Library();
    const g = lib.show(2, { genres: cartoon, rating: "G" });
    const y7 = lib.show(2, { genres: cartoon, rating: "TV-Y7" });
    const pg = lib.film({ genres: cartoon, rating: "PG" });
    expect(admitted(lib, [g, y7, pg])).toEqual(new Set());
  });

  it("anUnratedCartoonThatEntersByGenreIsOut", () => {
    const lib = new Library();
    const unrated = lib.show(2, { genres: cartoon });
    const approved = lib.film({ genres: cartoon, rating: "Approved" });
    expect(admitted(lib, [unrated, approved])).toEqual(new Set());
  });

  it("aTeenOrAdultRatedCartoonIsIn", () => {
    const lib = new Library();
    const fourteen = lib.show(2, { genres: cartoon, rating: "TV-14" });
    const pg13 = lib.film({ genres: cartoon, rating: "PG-13" });
    const ma = lib.show(2, { genres: cartoon, rating: "TV-MA" });
    expect(admitted(lib, [fourteen, pg13, ma])).toEqual(
      new Set([fourteen, pg13, ma]),
    );
  });

  it("anAmbiguousRatingIsReadAtItsYoungestAgeAndIsNoSignal", () => {
    for (const rating of [
      "C",
      "A",
      "11",
      "SE-11",
      "DK-11",
      "PG12",
      "JP-PG12",
      "AU-PG",
      "PG-13/11",
      "NR",
      "DE-12",
      "FSK-12",
      "BR-12",
      "CN-12",
      "AM-12",
      "DE-11",
    ]) {
      const lib = new Library();
      const film = lib.film({ genres: cartoon, rating });
      expect({ rating, got: admitted(lib, [film]) }).toEqual({
        rating,
        got: new Set(),
      });
    }
  });

  it("anAdultRatingIsASignalWhetherUsOrCountryPrefixed", () => {
    for (const rating of [
      "PG-13",
      "PG13",
      "TV-14",
      "TV-14-V",
      "R",
      "TV-MA",
      "NC-17",
      "DE-16",
      "DE-18",
    ]) {
      const lib = new Library();
      const film = lib.film({ genres: cartoon, rating });
      expect({ rating, got: admitted(lib, [film]) }).toEqual({
        rating,
        got: new Set([film]),
      });
    }
  });

  it("kidsEpisodesUnderAnAdultSeriesRatingStayOut", () => {
    const lib = new Library();
    const mixed = lib.show(3, {
      genres: cartoon,
      rating: "TV-14",
      epRatings: ["TV-Y", "TV-G", "TV-14"],
    });
    expect(admitted(lib, [mixed])).toEqual(new Set());
  });

  // Not in Fire's test: a series rated below the signal is out whatever its episodes say, and an unrated episode leans on the
  // series' rating, not on the episodes around it.
  it("a series rated below the signal stays out even when every episode of it is adult rated", () => {
    const lib = new Library();
    const kidSeriesAdultEps = lib.show(3, {
      genres: cartoon,
      rating: "TV-Y7",
      epRatings: ["TV-14", "TV-MA"],
    });
    const pgSeriesUnratedEps = lib.show(2, {
      genres: cartoon,
      rating: "PG",
      epRatings: [null],
    });
    expect(admitted(lib, [kidSeriesAdultEps, pgSeriesUnratedEps])).toEqual(
      new Set(),
    );
  });

  it("aSeriesWithNoRatingAndOneAdultEpisodeStaysOut", () => {
    const lib = new Library();
    const mixed = lib.show(3, {
      genres: cartoon,
      epRatings: ["TV-Y", "TV-Y", "TV-14"],
    });
    const allAdult = lib.show(3, {
      genres: cartoon,
      epRatings: ["TV-14", "TV-MA"],
    });
    const underAdultSeries = lib.show(2, {
      genres: cartoon,
      rating: "TV-MA",
      epRatings: [null],
    });
    expect(admitted(lib, [mixed, allAdult, underAdultSeries])).toEqual(
      new Set([allAdult, underAdultSeries]),
    );
  });

  it("aTitleTheSnapshotDoesNotHoldIsNotAdmittedOnTheGenre", () => {
    const lib = new Library();
    const known = lib.film({ genres: cartoon, rating: "TV-MA" });
    const unknown = lib.film({ genres: cartoon, rating: "TV-MA" });
    const partial = new Library();
    partial.film({ genres: cartoon, rating: "TV-MA" });
    const pool = lib.itemsOf([known, unknown]);
    const ch = channel("after-dark", 516, cartoon, pool, { theme: flagged });
    const out = new Set(
      Curation.lateOn(partial.snapshot(), ch, null).items.map(
        scheduleItemGroupId,
      ),
    );
    expect(out).toEqual(new Set([known]));
  });

  it("aTagStudioOrAnchorEntryNeedsNoRating", () => {
    const lib = new Library();
    const tagged = lib.show(2, { genres: cartoon, tags: ["Adult Animation"] });
    const fromStudio = lib.show(2, {
      genres: cartoon,
      studios: ["Quillion Studios"],
    });
    const anchored = lib.film({ genres: cartoon });
    const loose = lib.show(2, { genres: cartoon });
    lib.collections.push(collection(idOf(1), new Set([anchored])));
    expect(
      admitted(lib, [tagged, fromStudio, anchored, loose], flagged, [
        sourceCollection(idOf(1)),
      ]),
    ).toEqual(new Set([tagged, fromStudio, anchored]));
  });

  it("aRecipeWithoutTheFlagAdmitsTheKidRatedCartoon", () => {
    const lib = new Library();
    const g = lib.show(2, { genres: cartoon, rating: "G" });
    const unrated = lib.film({ genres: cartoon });
    const plain: Theme = {
      anchors: [],
      themeStudios: [studio],
      format: null,
      animeOnly: false,
    };
    expect(admitted(lib, [g, unrated], plain)).toEqual(new Set([g, unrated]));
  });

  // The same rule on the curated path, not only the late-on one: a pool of the flagged channel drops the unrated genre entry.
  it("the curated pool of a flagged channel drops a title that has no adult signal", () => {
    const lib = new Library();
    const adult = lib.show(4, { genres: cartoon, rating: "TV-MA" });
    const kid = lib.show(4, { genres: cartoon, rating: "TV-Y7" });
    const unrated = lib.show(4, { genres: cartoon });
    const pool = lib.itemsOf([adult, kid, unrated]);
    const ch = channel("after-dark", 516, cartoon, pool, {
      theme: flagged,
      extraSources: [Src.tag("adult animation")],
    });
    const pools = Curation.pools(lib.snapshot(), [ch]);
    const got = new Set(
      (pools.get(ch.id)?.items ?? []).map(scheduleItemGroupId),
    );
    expect(got).toEqual(new Set([adult]));
  });
});
