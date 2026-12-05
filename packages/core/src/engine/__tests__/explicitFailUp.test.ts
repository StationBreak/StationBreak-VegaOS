// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { episode, idOf, movie, series } from "../../testing/snapshots";
import { EXPLICIT_TIER_TAGS, admits, ratingTierOf } from "../ratingTier";

// Fire's Explicit tier is not ported yet (the Holds port); until then `ratingTierOf` fails up to adult for an Explicit
// rating or an Explicit tier tag on the title or its known series. These rows pin that, on kid ratings the rating map now
// reads (GB-U, KR-ALL, BR-L, DE-6, FR-U, JP-G, AU-G, FSK-0).
const showId = idOf(0x900);
const KID_RATINGS = [
  "GB-U",
  "KR-ALL",
  "BR-L",
  "DE-6",
  "FR-U",
  "AU-G",
  "FSK-0",
  "G",
];

describe("explicit fail-up in ratingTierOf", () => {
  it("aKidRatedKidsMovieWithAnExplicitTierTagIsNeverKids", () => {
    for (const rating of KID_RATINGS) {
      for (const tag of EXPLICIT_TIER_TAGS) {
        const film = movie(idOf(1), { rating, genres: ["Kids"], tags: [tag] });
        expect({ rating, tag, tier: ratingTierOf(film, null) }).toEqual({
          rating,
          tag,
          tier: "adult",
        });
        expect(admits(film, null)).toBe(false);
      }
    }
  });

  it("anEpisodeOfAKidRatedKidsSeriesWithAnExplicitTierTagOnItOrItsSeriesIsNeverKids", () => {
    for (const tag of EXPLICIT_TIER_TAGS) {
      const kidsShow = { rating: "GB-U", genres: ["Kids"] };
      const onSeries = series(showId, { ...kidsShow, tags: [tag] });
      const onEpisode = episode(idOf(2), showId, {
        genres: ["Kids"],
        tags: [tag],
      });
      const plain = episode(idOf(3), showId, { genres: ["Kids"] });
      expect(ratingTierOf(plain, onSeries)).toBe("adult");
      expect(ratingTierOf(onEpisode, series(showId, kidsShow))).toBe("adult");
      expect(admits(plain, onSeries)).toBe(false);
      expect(admits(onEpisode, series(showId, kidsShow))).toBe(false);
    }
    // Control: the same episode without the tag is kids.
    const control = episode(idOf(3), showId, { genres: ["Kids"] });
    expect(
      ratingTierOf(
        control,
        series(showId, { rating: "GB-U", genres: ["Kids"] }),
      ),
    ).toBe("kids");
  });

  it("theTagIsReadAfterNoiseIsTidied", () => {
    for (const tag of [
      "Adult Video",
      "adult  video",
      "x‐rated",
      "ADULT VIDEO",
    ]) {
      const film = movie(idOf(1), {
        rating: "GB-U",
        genres: ["Kids"],
        tags: [tag],
      });
      expect({ tag, tier: ratingTierOf(film, null) }).toEqual({
        tag,
        tier: "adult",
      });
    }
  });

  it("anEpisodeRatedExplicitUnderAKidRatedSeriesIsAdultAndNotAdmitted", () => {
    const show = series(showId, { rating: "GB-U", genres: ["Kids"] });
    for (const rating of ["XXX", "NC-17", "X", "GB-R18", "AU-R", "SG R21"]) {
      const ep = episode(idOf(2), showId, { rating, genres: ["Kids"] });
      expect({ rating, tier: ratingTierOf(ep, show) }).toEqual({
        rating,
        tier: "adult",
      });
      expect(admits(ep, show)).toBe(false);
    }
  });

  it("theThreeKidHold8AdultTagsAreAdult", () => {
    for (const tag of ["sex comedy", "teen sex comedy", "erotic thriller"]) {
      const film = movie(idOf(1), {
        rating: "G",
        genres: ["Kids"],
        tags: [tag],
      });
      expect(ratingTierOf(film, null)).toBe("adult");
    }
  });
});
