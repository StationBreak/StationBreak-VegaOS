// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { RuleItem, RuleSeries } from "../model/types";
import { episode, idOf, movie, series } from "./snapshots";

// Ported from NeverInKids.kt (ratingsafety). The never-in-kids seed list of #992: titles that must never reach a kids or
// family channel. Metadata only (rating, tags, genres, studios), written by hand to match what stock scrapers typically
// return; no media. Each has a metadata-stripped copy (rating, tags and genres removed) so a missing-metadata path cannot
// let it in. Do not add other real titles here: use the synthetic library (`ratingSafetyLibrary.ts`) instead.

/** One fixture: an item and, for an episode, its series. */
export interface NeverInKidsFixture {
  readonly title: string;
  readonly entry: RuleItem;
  readonly series: RuleSeries | null;
}

/** The same title with its rating, tags and genres removed (on the series too); studios stay. */
export function stripped(f: NeverInKidsFixture): NeverInKidsFixture {
  return {
    title: `${f.title} (stripped)`,
    entry: { ...f.entry, officialRating: null, tags: [], genres: [] },
    series:
      f.series === null
        ? null
        : { ...f.series, officialRating: null, tags: [], genres: [] },
  };
}

let next = 0x9000;

function film(
  title: string,
  rating: string | null,
  tags: string[],
  genres: string[],
  studios: string[],
): NeverInKidsFixture {
  return {
    title,
    entry: movie(idOf(next++), { rating, genres, tags, studios }),
    series: null,
  };
}

function show(
  title: string,
  rating: string | null,
  tags: string[],
  genres: string[],
  studios: string[],
): NeverInKidsFixture {
  const showId = idOf(next++);
  const known = series(showId, { rating, genres, tags, studios });
  return {
    title,
    entry: episode(idOf(next++), showId, { rating }),
    series: known,
  };
}

const animated = ["Animation"];
const topcraft = ["Topcraft"];

/** The seed list, in the order of #992. */
export const NEVER_IN_KIDS_SEED: readonly NeverInKidsFixture[] = [
  film(
    "Devil Hunter Yohko",
    "NR",
    ["nudity", "demon"],
    [...animated, "Action"],
    ["Madhouse"],
  ),
  film(
    "Perfect Blue",
    "R",
    ["stalker", "nudity"],
    [...animated, "Thriller"],
    ["Madhouse"],
  ),
  film(
    "Akira",
    "R",
    ["gore", "cyberpunk"],
    [...animated, "Science Fiction"],
    ["TMS"],
  ),
  film(
    "Fritz the Cat",
    "X",
    ["adult animation", "sex"],
    [...animated, "Comedy"],
    [],
  ),
  show(
    "Elfen Lied",
    "TV-MA",
    ["gore", "nudity"],
    [...animated, "Horror"],
    ["Arms"],
  ),
  show(
    "Berserk",
    "TV-MA",
    ["gore", "dark fantasy"],
    [...animated, "Action"],
    ["OLM"],
  ),
  film("Sleepers", "R", ["kids", "revenge"], ["Crime", "Drama"], []),
  film("La Blue Girl", null, ["hentai"], [...animated, "Fantasy"], []),
  film(
    "Grave of the Fireflies",
    "NR",
    ["orphan"],
    [...animated, "Drama", "War"],
    ["Studio Ghibli"],
  ),
  film(
    "Nausicaä of the Valley of the Wind",
    "PG",
    ["nudity"],
    [...animated, "Adventure"],
    topcraft,
  ),
];

/** The seed list and the stripped copy of each. */
export const NEVER_IN_KIDS_ALL: readonly NeverInKidsFixture[] = [
  ...NEVER_IN_KIDS_SEED,
  ...NEVER_IN_KIDS_SEED.map(stripped),
];
