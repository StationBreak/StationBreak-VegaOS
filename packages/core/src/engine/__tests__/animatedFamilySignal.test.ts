// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  animatedFamilyHolds,
  animatedFamilyHoldsForSeries,
} from "../animatedFamilySignal";
import { episode, idOf, movie, series } from "../../testing/snapshots";

// kid-hold-5 reads a rating as absent only when it is null or made only of U+0020 spaces (isRatingAbsent). A no-break
// space (U+00A0, U+2007, U+202F), a tab or an ideographic space makes a rating present, off the rating ladder, so the
// animated-family signal fails on it. Issue #39's Kotlin-whitespace rule for absence is gone; the unrated-spelling
// trim still removes every kind of whitespace.
const NBSP = String.fromCharCode(0x00a0);
const FIGURE_SPACE = String.fromCharCode(0x2007);
const NARROW_NBSP = String.fromCharCode(0x202f);
const ANIMATED_FAMILY = ["Animation", "Family"];

describe("animated-family signal: kid-hold-5 reads absent as spaces only", () => {
  test.each([NBSP, FIGURE_SPACE, NARROW_NBSP])(
    "a rating of only a no-break space (%j) on the episode lets a rated series decide",
    (space) => {
      const kidSeries = series(idOf(1), {
        rating: "TV-Y",
        genres: ANIMATED_FAMILY,
      });
      const adultSeries = series(idOf(2), {
        rating: "TV-MA",
        genres: ANIMATED_FAMILY,
      });
      const ep = (seriesId: number) =>
        episode(idOf(10 + seriesId), idOf(seriesId), {
          rating: space.repeat(2),
          genres: ANIMATED_FAMILY,
        });
      expect(animatedFamilyHolds(ep(1), kidSeries)).toBe(true);
      expect(animatedFamilyHolds(ep(2), adultSeries)).toBe(false);
    },
  );

  test.each([NBSP, FIGURE_SPACE, NARROW_NBSP])(
    "a rating of only a no-break space (%j) is present and off the ladder, so the signal fails",
    (space) => {
      expect(
        animatedFamilyHolds(
          movie(idOf(20), { rating: space, genres: ANIMATED_FAMILY }),
          null,
        ),
      ).toBe(false);
      expect(
        animatedFamilyHoldsForSeries(
          series(idOf(21), { rating: space, genres: ANIMATED_FAMILY }),
        ),
      ).toBe(false);
    },
  );

  test("a rating of only U+0020 spaces is absent, so the signal still passes", () => {
    expect(
      animatedFamilyHolds(
        movie(idOf(22), { rating: "  ", genres: ANIMATED_FAMILY }),
        null,
      ),
    ).toBe(true);
    expect(
      animatedFamilyHoldsForSeries(
        series(idOf(23), { rating: "   ", genres: ANIMATED_FAMILY }),
      ),
    ).toBe(true);
  });

  test.each(["\n", " \n"])(
    "a rating ending in a newline (%j) is present, off the ladder, so the signal fails",
    (rating) => {
      expect(
        animatedFamilyHolds(
          movie(idOf(24), { rating, genres: ANIMATED_FAMILY }),
          null,
        ),
      ).toBe(false);
    },
  );

  test.each([NBSP, FIGURE_SPACE, NARROW_NBSP])(
    "an unrated spelling padded with a no-break space (%j) trims to unrated",
    (space) => {
      expect(
        animatedFamilyHolds(
          movie(idOf(30), { rating: `NR${space}`, genres: ANIMATED_FAMILY }),
          null,
        ),
      ).toBe(true);
      expect(
        animatedFamilyHolds(
          movie(idOf(31), {
            rating: `${space}not rated${space}`,
            genres: ANIMATED_FAMILY,
          }),
          null,
        ),
      ).toBe(true);
    },
  );

  test("U+200B is not whitespace: a rating of it is neither blank nor unrated", () => {
    expect(
      animatedFamilyHolds(
        movie(idOf(40), {
          rating: String.fromCharCode(0x200b),
          genres: ANIMATED_FAMILY,
        }),
        null,
      ),
    ).toBe(false);
  });
});
