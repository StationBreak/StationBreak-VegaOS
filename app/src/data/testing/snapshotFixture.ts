import {
  canonicalId,
  type CanonicalId,
  type Library,
  type MediaItem,
  type SeriesInfo,
} from "@stationbreak/core/src/model/types";
import { buildSnapshot, type BuiltSnapshot } from "../snapshotBuilder";

// Synthetic libraries for the snapshot file's tests: made-up ids and titles only.

export const hexId = (n: number): CanonicalId =>
  canonicalId(n.toString(16).padStart(32, "0"));
export const SYNTHETIC_LIBRARY: Library = {
  id: hexId(0xa1),
  name: "Synthetic Films",
  kind: "Movies",
};

/** `movies` movies and `episodes` episodes over `shows` series, plus two collections, as `buildSnapshot` makes them. */
export function syntheticBuilt(
  movies: number,
  episodes = 0,
  shows = 0,
): BuiltSnapshot {
  const items: MediaItem[] = [];
  for (let n = 1; n <= movies; n++) {
    items.push({
      id: hexId(0x100000 + n),
      name: `Synthetic Movie ${n} é中`,
      kind: "Movie",
      runtime: BigInt(80 + (n % 40)) * 60_000n,
      parentId: hexId(0xf0),
      dateCreated: 1_700_000_000_000n + BigInt(n),
      premiereDate: n % 2 === 0 ? "1999-05-17" : null,
      productionYear: 1980 + (n % 40),
      officialRating: n % 3 === 0 ? "PG" : n % 3 === 1 ? "" : null,
      genres: ["Comedy", "Drama"],
      tags: ["Synthetic Tag"],
      seriesId: null,
      seasonId: null,
      seasonNumber: null,
      episodeNumber: null,
      studios: ["Synthetic Studio"],
      providerIds: new Map(),
    });
  }
  const series: SeriesInfo[] = [];
  for (let s = 1; s <= shows; s++) {
    series.push({
      id: hexId(0x200000 + s),
      name: `Synthetic Show ${s}`,
      officialRating: "TV-14",
      genres: ["Drama"],
      tags: [],
      studios: ["Synthetic Network"],
      providerIds: new Map([["tvdb", String(s)]]),
    });
  }
  for (let n = 1; n <= episodes && shows > 0; n++) {
    items.push({
      id: hexId(0x300000 + n),
      name: `Synthetic Episode ${n}`,
      kind: "Episode",
      runtime: 1_800_000n,
      parentId: hexId(0xf1),
      dateCreated: 1_700_000_000_000n,
      premiereDate: null,
      productionYear: 2005,
      officialRating: null,
      genres: [],
      tags: [],
      seriesId: hexId(0x200000 + 1 + (n % shows)),
      seasonId: hexId(0x400000 + (n % 5)),
      seasonNumber: 1 + (n % 5),
      episodeNumber: n,
      studios: [],
      providerIds: new Map(),
    });
  }
  return buildSnapshot({
    libraries: [{ library: SYNTHETIC_LIBRARY, items, series }],
    collections: [
      {
        info: { id: hexId(0x500001), name: "Synthetic Box" },
        members: [
          { id: hexId(0x100001), kind: "Movie" },
          { id: hexId(0x200001), kind: "Series" },
        ],
      },
    ],
    collectionsSynced: true,
  });
}
