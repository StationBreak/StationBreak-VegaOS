// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  episode,
  idOf,
  movie,
  series,
  snapshot,
} from "../../../../testing/snapshots";
import type { RuleItem, RuleSeries } from "../../../../model/types";
import { CurationTables } from "../../curationTables";
import { Titles } from "../titles";

// Ported from TitlesTest.kt.
describe("Titles", () => {
  // Studio names come from the tables, so no real name is written in a fixture.
  const animeStudio = CurationTables.ANIME_STUDIOS[0].folded;
  const adultNetwork = CurationTables.ADULT_ANIMATION_NETWORKS[0].folded;

  const titlesOf = (
    items: readonly RuleItem[],
    seriesList: readonly RuleSeries[] = [],
  ) =>
    Titles.of(
      snapshot({ items, series: seriesList }),
      items.map((it) => it.item),
    );

  it("keeps a title's facts for the same items, and reads them again for other series", () => {
    const s = idOf(1);
    const e = episode(idOf(10), s, { genres: ["Mystery"] });
    const first = snapshot({
      items: [e],
      series: [series(s, { genres: ["Drama"] })],
    });
    const read = (snap: typeof first) => Titles.of(snap, [e.item]).get(s)!;
    const title = read(first);
    expect(read({ ...first })).toBe(title);
    const other = snapshot({
      items: [e],
      series: [series(s, { genres: ["Comedy"] })],
    });
    expect(read({ ...first, series: other.series }).genres).toEqual([
      "Comedy",
      "Mystery",
    ]);
  });

  it("aSeriesTakesItsSeriesFields", () => {
    const s = idOf(1);
    const sr = series(s, {
      rating: "TV-14",
      genres: ["Drama"],
      tags: ["t1"],
      studios: ["Studio A"],
    });
    const e1 = episode(idOf(10), s, {
      genres: ["Mystery", "Drama"],
      studios: ["Studio B"],
    });
    const e2 = episode(idOf(11), s, { genres: ["Mystery"], tags: ["t2"] });
    const title = titlesOf([e1, e2], [sr]).get(s)!;
    expect(title.isSeries).toBe(true);
    expect(title.genres).toEqual(["Drama", "Mystery"]);
    expect(title.tags).toEqual(["t1", "t2"]);
    expect(title.studios).toEqual(["Studio A", "Studio B"]);
    expect(title.rating).toBe("TV-14");
    expect(titlesOf([e1, e2], [sr]).size).toBe(1);
  });

  it("animeByGenreTagOrAnimatedStudio", () => {
    const byGenre = movie(idOf(1), { genres: ["Anime"] });
    const byTag = movie(idOf(2), { tags: ["Anime"] });
    const byStudio = movie(idOf(3), {
      genres: ["Animation"],
      studios: [animeStudio],
    });
    const plain = movie(idOf(4), { genres: ["Animation"] });
    const titles = titlesOf([byGenre, byTag, byStudio, plain]);
    expect(titles.get(idOf(1))!.format).toBe("anime");
    expect(titles.get(idOf(2))!.format).toBe("anime");
    expect(titles.get(idOf(3))!.format).toBe("anime");
    expect(titles.get(idOf(4))!.format).toBe("animation");
  });

  it("aLiveActionFilmFromAnAnimeStudioIsLive", () => {
    const film = movie(idOf(1), { genres: ["Drama"], studios: [animeStudio] });
    expect(titlesOf([film]).get(idOf(1))!.format).toBe("live");
  });

  it("adultAnimationByRatingOrNetwork", () => {
    const byRating = movie(idOf(1), { genres: ["Animation"], rating: "TV-MA" });
    const byNetwork = movie(idOf(2), {
      genres: ["Animation"],
      studios: [adultNetwork],
    });
    const kid = movie(idOf(3), { genres: ["Animation"], rating: "TV-PG" });
    const unrated = movie(idOf(4), { genres: ["Animation"] });
    const live = movie(idOf(5), { genres: ["Drama"], rating: "TV-MA" });
    const anime = movie(idOf(6), { genres: ["Anime"], rating: "TV-MA" });
    const titles = titlesOf([byRating, byNetwork, kid, unrated, live, anime]);
    expect(titles.get(idOf(1))!.adultAnimation).toBe(true);
    expect(titles.get(idOf(2))!.adultAnimation).toBe(true);
    expect(titles.get(idOf(3))!.adultAnimation).toBe(false);
    expect(titles.get(idOf(4))!.adultAnimation).toBe(false);
    expect(titles.get(idOf(5))!.adultAnimation).toBe(false);
    expect(titles.get(idOf(6))!.adultAnimation).toBe(false);
  });

  it("madeForKidsComesFromTheKidHoldNotFromCandidacy", () => {
    const s = idOf(1);
    const kidSeries = series(s, { genres: ["Kids"] });
    const ep = episode(idOf(10), s);
    const kidFilm = movie(idOf(2), { rating: "TV-Y", genres: ["Kids"] });
    const grownUpFilm = movie(idOf(3), { rating: "R", genres: ["Drama"] });
    const animatedFamily = idOf(4);
    const familySeries = series(animatedFamily, {
      rating: "G",
      genres: ["Animation", "Family"],
    });
    const familyEp = episode(idOf(11), animatedFamily);
    // A G-rated family drama: a kid channel's candidacy might take it, but the hold does not call it made for kids.
    const familyDrama = movie(idOf(5), {
      rating: "G",
      genres: ["Family", "Drama"],
    });
    const titles = titlesOf(
      [ep, kidFilm, grownUpFilm, familyEp, familyDrama],
      [kidSeries, familySeries],
    );
    expect(titles.get(s)!.madeForKids).toBe(true);
    expect(titles.get(idOf(2))!.madeForKids).toBe(true);
    expect(titles.get(idOf(3))!.madeForKids).toBe(false);
    expect(titles.get(animatedFamily)!.madeForKids).toBe(true);
    expect(titles.get(idOf(5))!.madeForKids).toBe(false);
  });

  it("anEpisodeWithoutItsSeriesIsGroupedAndJudgedOnItsOwn", () => {
    const s = idOf(1);
    const titles = titlesOf([
      episode(idOf(10), s, { genres: ["Kids"] }),
      episode(idOf(11), s),
    ]);
    expect(titles.size).toBe(1);
    expect(titles.get(s)!.madeForKids).toBe(true);
  });

  it("aSeriesLessGroupIsNotForKidsWhenNoEpisodePasses", () => {
    const s = idOf(1);
    const titles = titlesOf([
      episode(idOf(10), s, { genres: ["Drama"] }),
      episode(idOf(11), s),
    ]);
    expect(titles.get(s)!.madeForKids).toBe(false);
  });

  it("aTitlesFactsComeFromTheWholeSnapshot", () => {
    const s = idOf(1);
    const sr = series(s);
    const e1 = episode(idOf(10), s, { genres: ["Anime"] });
    const e2 = episode(idOf(11), s, { genres: ["Drama"] });
    const snap = snapshot({ items: [e1, e2], series: [sr] });
    // Only e2 is passed, but e1 still makes the series anime.
    const title = Titles.of(snap, [e2.item]).get(s)!;
    expect(title.format).toBe("anime");
    expect(title.genres).toEqual(["Anime", "Drama"]);
  });

  it("anUnratedSeriesTakesTheHighestEpisodeRatingWhateverTheOrder", () => {
    const s = idOf(1);
    const sr = series(s);
    const eps = [
      episode(idOf(10), s, { rating: "TV-PG" }),
      episode(idOf(11), s, { rating: "TV-MA" }),
      episode(idOf(12), s, { rating: "TV-Y" }),
      episode(idOf(13), s),
    ];
    for (const order of [eps, [...eps].reverse()]) {
      const snap = snapshot({ items: order, series: [sr] });
      expect(Titles.of(snap, [order[0].item]).get(s)!.rating).toBe("TV-MA");
    }
    const rated = snapshot({
      items: eps,
      series: [series(s, { rating: "TV-14" })],
    });
    expect(Titles.of(rated, [eps[0].item]).get(s)!.rating).toBe("TV-14");
  });
});
