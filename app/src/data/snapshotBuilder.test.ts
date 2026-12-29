import {
  canonicalId,
  type CanonicalId,
  type Library,
  type MediaItem,
  type SeriesInfo,
} from "@stationbreak/core/src/model/types";
import { buildSnapshot, plannerId } from "./snapshotBuilder";

const id = (n: number): CanonicalId =>
  canonicalId(n.toString(16).padStart(32, "0"));
const LIB: Library = { id: id(0xa1), name: "Synthetic Films", kind: "Movies" };

function media(n: number, extra: Partial<MediaItem> = {}): MediaItem {
  return {
    id: id(n),
    name: `Synthetic ${n}`,
    kind: "Movie",
    runtime: 5_400_000n,
    parentId: id(0xf0),
    dateCreated: 1_700_000_000_000n,
    premiereDate: null,
    productionYear: 1999,
    officialRating: "PG",
    genres: ["Comedy"],
    tags: [],
    seriesId: null,
    seasonId: null,
    seasonNumber: null,
    episodeNumber: null,
    studios: [],
    providerIds: new Map(),
    ...extra,
  };
}

const show: SeriesInfo = {
  id: id(0x77),
  name: "Synthetic Show",
  officialRating: "TV-14",
  genres: ["Drama"],
  tags: [],
  studios: [],
  providerIds: new Map(),
};

describe("buildSnapshot", () => {
  it("keeps usable items in id order, with the queried library (not the parent folder) as their library", () => {
    const built = buildSnapshot({
      libraries: [
        { library: LIB, items: [media(3), media(1), media(2)], series: [] },
      ],
      collections: [],
      collectionsSynced: true,
    });
    expect(built.snapshot.items.map((r) => r.item.id)).toEqual([
      id(1),
      id(2),
      id(3),
    ]);
    expect(built.snapshot.items.every((r) => r.libraryId === LIB.id)).toBe(
      true,
    );
    expect(built.snapshot.libraries).toEqual(new Set([LIB.id]));
  });

  it("leaves out what the reference leaves out, and counts why", () => {
    const built = buildSnapshot({
      libraries: [
        {
          library: LIB,
          items: [
            media(1),
            media(2, { runtime: null }),
            media(3, { runtime: 0n }),
            media(4, { dateCreated: null }),
            media(5, { kind: "Video" }),
            media(6, { seriesId: id(0x77) }),
            media(1),
          ],
          series: [],
        },
      ],
      collections: [],
      collectionsSynced: true,
    });
    expect(built.snapshot.items.length).toBe(1);
    expect(built.fetched).toBe(7);
    expect(built.dropped).toEqual({
      RuntimeMissing: 2,
      CreatedAtMissing: 1,
      KindNotMovieOrEpisode: 1,
      MovieHasSeriesData: 1,
      DuplicateId: 1,
    });
  });

  it("keeps only the series an accepted episode points to", () => {
    const other = { ...show, id: id(0x78) };
    const built = buildSnapshot({
      libraries: [
        {
          library: LIB,
          items: [
            media(1, {
              kind: "Episode",
              seriesId: show.id,
              seasonNumber: 1,
              episodeNumber: 2,
            }),
          ],
          series: [show, other],
        },
      ],
      collections: [],
      collectionsSynced: true,
    });
    expect([...built.snapshot.series.keys()]).toEqual([show.id]);
    expect(built.snapshot.series.get(show.id)?.officialRating).toBe("TV-14");
  });

  // The kid hold's bump list reads a series' ids (ADR-0029): the snapshot carries the keys the engine reads, imdb, tmdb and
  // tvdb, and nothing else the server sent.
  it("carries only the provider ids the engine reads on a series", () => {
    const withIds: SeriesInfo = {
      ...show,
      providerIds: new Map([
        ["tvdb", "111"],
        ["imdb", "tt222"],
        ["tmdb", "333"],
        ["zap2it", "444"],
        ["tvrage", "555"],
      ]),
    };
    const built = buildSnapshot({
      libraries: [
        {
          library: LIB,
          items: [
            media(1, {
              kind: "Episode",
              seriesId: show.id,
              seasonNumber: 1,
              episodeNumber: 2,
            }),
          ],
          series: [withIds],
        },
      ],
      collections: [],
      collectionsSynced: true,
    });
    expect(built.snapshot.series.get(show.id)?.providerIds).toEqual(
      new Map([
        ["tvdb", "111"],
        ["imdb", "tt222"],
        ["tmdb", "333"],
      ]),
    );
    expect(
      buildSnapshot({
        libraries: [
          {
            library: LIB,
            items: [
              media(1, {
                kind: "Episode",
                seriesId: show.id,
                seasonNumber: 1,
                episodeNumber: 2,
              }),
            ],
            series: [show],
          },
        ],
        collections: [],
        collectionsSynced: true,
      }).snapshot.series.get(show.id)?.providerIds.size,
    ).toBe(0);
  });

  // #218: the filter is the engine's own (pickEngineProviderIds), exact: a key that is not exactly lower case is dropped.
  it("drops a provider id key that is not exactly an engine key", () => {
    const loud: SeriesInfo = {
      ...show,
      providerIds: new Map([
        ["IMDB", "tt222"],
        ["tvdb", "444"],
        ["Zap2it", "555"],
      ]),
    };
    const built = buildSnapshot({
      libraries: [
        {
          library: LIB,
          items: [
            media(1, {
              kind: "Episode",
              seriesId: show.id,
              seasonNumber: 1,
              episodeNumber: 2,
            }),
          ],
          series: [loud],
        },
      ],
      collections: [],
      collectionsSynced: true,
    });
    expect(built.snapshot.series.get(show.id)?.providerIds).toEqual(
      new Map([["tvdb", "444"]]),
    );
  });

  it("keeps an item's engine provider ids, and none for an item with none", () => {
    const built = buildSnapshot({
      libraries: [
        {
          library: LIB,
          items: [
            media(1, {
              providerIds: new Map([
                ["tmdb", "5"],
                ["zap2it", "6"],
              ]),
            }),
            media(2),
          ],
          series: [],
        },
      ],
      collections: [],
      collectionsSynced: true,
    });
    expect(built.snapshot.items.map((e) => e.providerIds)).toEqual([
      new Map([["tmdb", "5"]]),
      undefined,
    ]);
  });

  it("groups collection members by kind and names the collections", () => {
    const built = buildSnapshot({
      libraries: [],
      collections: [
        {
          info: { id: id(0xb1), name: "Synthetic Box" },
          members: [
            { id: id(2), kind: "Movie" },
            { id: id(1), kind: "Movie" },
            { id: id(9), kind: "Series" },
            { id: id(8), kind: "Collection" },
          ],
        },
      ],
      collectionsSynced: true,
    });
    const box = built.snapshot.collections.get(id(0xb1));
    expect([...(box?.movies ?? [])]).toEqual([id(1), id(2)]);
    expect([...(box?.series ?? [])]).toEqual([id(9)]);
    expect(built.collectionNames.get(id(0xb1))).toBe("Synthetic Box");
  });
});

describe("plannerId", () => {
  it("takes 32 hex characters in any of the server's spellings, and nothing else", () => {
    const plain = "0123456789abcdef0123456789abcdef";
    expect(plannerId(plain)).toBe(plain);
    expect(plannerId("{0123456789ABCDEF0123456789abcdef}")).toBe(plain);
    expect(plannerId("user0001")).toBeNull();
  });
});
