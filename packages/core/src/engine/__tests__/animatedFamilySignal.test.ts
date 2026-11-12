// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  animatedFamilyHolds,
  animatedFamilyHoldsForSeries,
} from "../animatedFamilySignal";
import { episode, idOf, movie, series } from "../../testing/snapshots";

// Issue #39: blank and trim follow Kotlin's Char.isWhitespace, which counts the no-break spaces (U+00A0, U+2007,
// U+202F) on the JVM. The reference's kid-hold-3 already behaves this way; these pin the port to it, so the version
// name stays kid-hold-3.
const NBSP = String.fromCharCode(0x00a0);
const FIGURE_SPACE = String.fromCharCode(0x2007);
const NARROW_NBSP = String.fromCharCode(0x202f);
const ANIMATED_FAMILY = ["Animation", "Family"];

describe("animated-family signal: Kotlin whitespace (#39)", () => {
  test.each([NBSP, FIGURE_SPACE, NARROW_NBSP])(
    "a rating of only a no-break space (%j) is blank, so the episode falls back to its series rating",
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
    "a rating of only a no-break space (%j) passes as no rating",
    (space) => {
      expect(
        animatedFamilyHolds(
          movie(idOf(20), { rating: space, genres: ANIMATED_FAMILY }),
          null,
        ),
      ).toBe(true);
      expect(
        animatedFamilyHoldsForSeries(
          series(idOf(21), { rating: space, genres: ANIMATED_FAMILY }),
        ),
      ).toBe(true);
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
