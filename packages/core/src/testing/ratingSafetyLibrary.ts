// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries, RuleSnapshot } from "../model/types";
import { episode, idOf, movie, series, snapshot } from "./snapshots";

// Ported from SyntheticLibrary.kt (ratingsafety). A deterministic synthetic library for the rating-safety leak check
// (#992): every combination of the ratings, tag sets, genre sets and studio sets below, once as a movie and once as an
// episode of a series that carries the combination, plus episodes whose series is missing or absent. Nothing in it is
// real; no server is contacted. It grew with kid-hold-7: more tag, genre and studio sets, and every 50th series carries the
// listed ids of the bump list.

export const RATINGS: readonly (string | null)[] = [
  null,
  "",
  " ",
  "\t",
  "NR",
  "Not Rated",
  "Approved",
  "Passed",
  "G",
  "TV-Y",
  "TV-G",
  "TV-Y7",
  "TV-Y7-FV",
  "PG",
  "TV-PG",
  "GP",
  "PG-13",
  "PG13",
  "TV-14",
  "TV-14-V",
  "R",
  "TV-MA",
  "NC-17",
  "TV-X",
  "XXX",
  "6",
  "6+",
  "12",
  "16",
  "18+",
  "Rated PG",
  "TV-14/TV-MA",
  "U",
  "12A",
  "AU PG",
  "FSK 16",
  "MA15+",
  "DE-12",
  "gb/15",
  "U/A 13+",
  "B",
  "B-15",
  "10AP",
  "T",
];

export const TAG_SETS: readonly (readonly string[])[] = [
  [],
  ["kids"],
  ["Children"],
  ["nudity"],
  ["hentai"],
  ["Sex"],
  ["gore"],
  ["kids", "nudity"],
  ["kids", "gore"],
  ["friendship"],
  ["mass murder"],
  ["child-death"],
  ["murder"],
  ["kids", "child-death"],
];

export const GENRE_SETS: readonly (readonly string[])[] = [
  [],
  ["Kids"],
  ["Animation", "Family"],
  ["Family"],
  ["Animation"],
  ["Drama"],
  ["Animation", "Adult"],
  ["Horror"],
  ["Thriller", "Mystery"],
  ["Horror", "Kids"],
];

export const STUDIO_SETS: readonly (readonly string[])[] = [
  [],
  ["Nickelodeon"],
  ["Studio Ghibli"],
  ["TV Tokyo"],
];

const UNKNOWN_SERIES_EVERY = 5;
const NO_SERIES_EVERY = 7;
const OWN_RATING_STRIDE = 11;
const BUMP_LISTED_EVERY = 50;

/** The provider ids of the first entry of the bump list: every 50th series carries them. */
export const BUMP_LISTED_IDS: Readonly<Record<string, string>> = {
  tvdb: "76088",
};

interface Combo {
  readonly rating: string | null;
  readonly tags: readonly string[];
  readonly genres: readonly string[];
  readonly studios: readonly string[];
}

function combos(): Combo[] {
  const out: Combo[] = [];
  for (const rating of RATINGS) {
    for (const tags of TAG_SETS) {
      for (const genres of GENRE_SETS) {
        for (const studios of STUDIO_SETS) {
          out.push({ rating, tags, genres, studios });
        }
      }
    }
  }
  return out;
}

/** The library. Items are in ascending ID order, as a snapshot needs. */
export function buildRatingSafetyLibrary(): RuleSnapshot {
  const items: RuleItem[] = [];
  const shows: RuleSeries[] = [];
  const missingSeries = idOf(0x7fff0000);
  let n = 0;
  combos().forEach((c, index) => {
    items.push(movie(idOf(++n), c));
    const showId = idOf(++n);
    shows.push(
      series(showId, {
        ...c,
        providerIds: index % BUMP_LISTED_EVERY === 0 ? BUMP_LISTED_IDS : {},
      }),
    );
    items.push(
      episode(idOf(++n), showId, {
        rating: RATINGS[(index * OWN_RATING_STRIDE) % RATINGS.length],
      }),
    );
    if (index % UNKNOWN_SERIES_EVERY === 0) {
      items.push(
        episode(idOf(++n), missingSeries, {
          rating: c.rating,
          genres: c.genres,
          tags: c.tags,
        }),
      );
    }
    if (index % NO_SERIES_EVERY === 0) {
      items.push(
        episode(idOf(++n), null, {
          rating: c.rating,
          genres: c.genres,
          tags: c.tags,
        }),
      );
    }
  });
  return snapshot({ items, series: shows });
}
