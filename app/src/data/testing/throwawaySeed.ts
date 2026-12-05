import {
  canonicalId,
  type CanonicalId,
  type Library,
  type MediaItem,
  type SeriesInfo,
} from "@stationbreak/core/src/model/types";
import type { SnapshotInput } from "../snapshotBuilder";

// What `tools/throwaway-server/seed-media.sh` makes, as the library items Jellyfin 12 then lists for it (synthetic only): 8 series and 30
// films, every item "added" on 2020-01-01 (the script's `<dateadded>`), episodes numbered by season and episode with an air date, films with a
// premiere date and year. Three profiles, as the script's: "short" (the default: clips of 2 to 6 minutes), "long" (`SB_LONG=1`: episodes of 30
// to 50 minutes in 3 seasons, films of 80 to 129 minutes) and "long-clustered" (`SB_LONG=1 SB_CLUSTER=1`: the same, with the years clustered).
// The durations of the short profile are a fixed spread over 2 to 6 minutes (the script's are a seeded checksum of the same range), which is
// all the planner's runtime floor cares about.

export type SeedProfile = "short" | "long" | "long-clustered";

const MIN = 60_000n;
const SEC = 1_000n;
const id = (n: number): CanonicalId =>
  canonicalId(n.toString(16).padStart(32, "0"));
const ADDED = BigInt(Date.UTC(2020, 0, 1));

/** The long profile's series, as the script lists them: letter, studio, rating, genres, year, tag, minutes. */
export const LONG_SERIES: readonly {
  letter: string;
  studio: string;
  rating: string;
  genres: readonly string[];
  year: number;
  tag: string;
  minutes: number;
}[] = [
  {
    letter: "A",
    studio: "Synthetic Studio 2",
    rating: "TV-PG",
    genres: ["Comedy"],
    year: 1998,
    tag: "sitcom",
    minutes: 30,
  },
  {
    letter: "B",
    studio: "Synthetic Studio 3",
    rating: "TV-14",
    genres: ["Drama"],
    year: 2012,
    tag: "prestige",
    minutes: 50,
  },
  {
    letter: "C",
    studio: "Synthetic Studio 1",
    rating: "TV-14",
    genres: ["Crime", "Mystery"],
    year: 1987,
    tag: "detective",
    minutes: 45,
  },
  {
    letter: "D",
    studio: "Synthetic Studio 2",
    rating: "TV-Y7",
    genres: ["Animation", "Comedy"],
    year: 2004,
    tag: "cartoon",
    minutes: 30,
  },
  {
    letter: "E",
    studio: "Synthetic Studio 3",
    rating: "TV-PG",
    genres: ["Reality"],
    year: 2016,
    tag: "reality tv",
    minutes: 42,
  },
  {
    letter: "F",
    studio: "Synthetic Studio 1",
    rating: "TV-G",
    genres: ["Documentary"],
    year: 2021,
    tag: "history",
    minutes: 48,
  },
  {
    letter: "G",
    studio: "Synthetic Studio 2",
    rating: "TV-14",
    genres: ["Science Fiction"],
    year: 1993,
    tag: "space",
    minutes: 44,
  },
  {
    letter: "H",
    studio: "Synthetic Studio 3",
    rating: "TV-PG",
    genres: ["Comedy", "Talk"],
    year: 1975,
    tag: "talk show",
    minutes: 30,
  },
];

/** The short profile's series (the script's default list): letter, rating, genres, year. */
const SHORT_SERIES = [
  {
    letter: "A",
    rating: "TV-Y",
    genres: ["Animation", "Kids", "Family"],
    year: 2018,
  },
  {
    letter: "B",
    rating: "TV-Y7",
    genres: ["Animation", "Adventure", "Kids"],
    year: 2019,
  },
  { letter: "C", rating: "TV-G", genres: ["Family", "Comedy"], year: 2016 },
  { letter: "D", rating: "TV-PG", genres: ["Comedy", "Animation"], year: 2014 },
  {
    letter: "E",
    rating: "TV-PG",
    genres: ["Documentary", "Family"],
    year: 2021,
  },
  { letter: "F", rating: "TV-14", genres: ["Drama", "Mystery"], year: 2020 },
  {
    letter: "G",
    rating: "TV-14",
    genres: ["Science Fiction", "Action", "Adventure"],
    year: 2017,
  },
  {
    letter: "H",
    rating: "TV-MA",
    genres: ["Drama", "Crime", "Thriller"],
    year: 2022,
  },
] as const;

/** The series years with `SB_CLUSTER=1` (series A to H), the script's `cluster_years`. */
export const CLUSTER_YEARS: readonly number[] = [
  2018, 2019, 2016, 2014, 2021, 2020, 2017, 2022,
];

/** The long profile's film runtime in minutes, by number: `(80 + (i * 13) % 50)`, as the script writes it. */
export const longFilmMinutes = (i: number): number => 80 + ((i * 13) % 50);

/**
 * The long profile's film patterns, rating and genres by number mod 10, as the script's `patterns` array (`seed-media.sh`, `SB_LONG=1`).
 * The short profile keeps the earlier test mix (PG-13 or R, Comedy or Drama): only its runtime matters to the planner.
 */
export const LONG_FILM_PATTERNS: readonly {
  rating: string;
  genres: readonly string[];
}[] = [
  { rating: "PG-13", genres: ["Comedy"] },
  { rating: "R", genres: ["Drama"] },
  { rating: "PG-13", genres: ["Action"] },
  { rating: "PG-13", genres: ["Science Fiction"] },
  { rating: "R", genres: ["Thriller"] },
  { rating: "PG-13", genres: ["Comedy", "Romance"] },
  { rating: "G", genres: ["Family", "Kids"] },
  { rating: "G", genres: ["Family", "Animation", "Kids"] },
  { rating: "G", genres: ["Family", "Animation", "Kids"] },
  { rating: "G", genres: ["Fantasy", "Family", "Kids"] },
];

/** The library items of the seed, in the engine's input form. */
export function throwawaySeed(profile: SeedProfile): SnapshotInput {
  const long = profile !== "short";
  const clustered = profile === "long-clustered";
  const shows: Library = {
    id: id(0xa1),
    name: "Shows",
    kind: "TvShows",
  } as Library;
  const movies: Library = {
    id: id(0xa2),
    name: "Movies",
    kind: "Movies",
  } as Library;
  const series: SeriesInfo[] = [];
  const episodes: MediaItem[] = [];
  const seasons = long ? 3 : 2;
  (long ? LONG_SERIES : SHORT_SERIES).forEach((s, index) => {
    const seriesId = id(0x100 + index);
    series.push({
      id: seriesId,
      name: `Synthetic Show ${s.letter}`,
      officialRating: s.rating,
      genres: [...s.genres],
      tags: long ? [(s as (typeof LONG_SERIES)[number]).tag] : [],
      studios: long ? [(s as (typeof LONG_SERIES)[number]).studio] : [],
      providerIds: new Map(),
    } as SeriesInfo);
    for (let season = 1; season <= seasons; season++) {
      for (let ep = 1; ep <= 4; ep++) {
        const runtime = long
          ? BigInt((s as (typeof LONG_SERIES)[number]).minutes) * MIN
          : (120n + BigInt((index * 31 + season * 17 + ep * 53) % 241)) * SEC;
        episodes.push({
          id: id(0x1000 + index * 100 + season * 10 + ep),
          name: `Synthetic Show ${s.letter} S0${season}E0${ep}`,
          kind: "Episode",
          runtime,
          parentId: id(0x2000 + season),
          dateCreated: ADDED,
          premiereDate: `${(clustered ? CLUSTER_YEARS[index] : s.year) + season - 1}-0${ep}-10`,
          productionYear:
            (clustered ? CLUSTER_YEARS[index] : s.year) + season - 1,
          officialRating: s.rating,
          genres: [...s.genres],
          tags: [],
          seriesId,
          seasonId: id(0x2000 + season),
          seasonNumber: season,
          episodeNumber: ep,
          studios: long ? [(s as (typeof LONG_SERIES)[number]).studio] : [],
          providerIds: new Map(),
        } as MediaItem);
      }
    }
  });
  const films: MediaItem[] = [];
  for (let i = 1; i <= 30; i++) {
    const year =
      long && !clustered ? 1955 + ((i * 7) % 70) : 1985 + ((i * 7) % 40);
    films.push({
      id: id(0x3000 + i),
      name: `Synthetic Film ${String(i).padStart(2, "0")}`,
      kind: "Movie",
      runtime: long
        ? BigInt(longFilmMinutes(i)) * MIN
        : (120n + BigInt((i * 97) % 241)) * SEC,
      parentId: id(0xf0),
      dateCreated: ADDED,
      premiereDate: `${year}-06-01`,
      productionYear: year,
      officialRating: long
        ? LONG_FILM_PATTERNS[i % 10].rating
        : i % 2 === 0
          ? "PG-13"
          : "R",
      genres: long
        ? [...LONG_FILM_PATTERNS[i % 10].genres]
        : i % 3 === 0
          ? ["Comedy"]
          : ["Drama"],
      tags: [],
      seriesId: null,
      seasonId: null,
      seasonNumber: null,
      episodeNumber: null,
      studios: long ? [`Synthetic Studio ${1 + (i % 3)}`] : [],
      providerIds: new Map(),
    } as MediaItem);
  }
  return {
    libraries: [
      { library: shows, items: episodes, series },
      { library: movies, items: films, series: [] },
    ],
    collections: [],
    collectionsSynced: true,
  };
}

/** The seed's total runtime in hours. */
export function seedHours(input: SnapshotInput): number {
  let ms = 0n;
  for (const l of input.libraries) {
    for (const item of l.items) ms += item.runtime ?? 0n;
  }
  return Number(ms) / 3_600_000;
}
