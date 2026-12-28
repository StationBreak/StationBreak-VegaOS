import { ALL_LIBRARIES } from "../libraries/librarySelection";
import {
  AccessToken,
  clientIdentity,
  ok,
  serverAddress,
  serverId,
  storedSession,
  userId,
  type MediaServer,
  type Session,
} from "@stationbreak/core";
import type {
  CanonicalId,
  Library,
  MediaItem,
  SeriesInfo,
} from "@stationbreak/core/src/model/types";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import {
  MAX_COLLECTIONS,
  MAX_LIBRARIES,
  MAX_LOAD_MS,
  MAX_HIDDEN_LOOKUPS,
  MAX_PAGES_PER_WALK,
  MAX_REQUESTS_PER_LOAD,
  MAX_ROWS_PER_WALK,
  MAX_SERIES_TOTAL,
  ServerLineupSource,
} from "./serverSource";
import {
  FakeJellyfin,
  SERVER_ID,
  SYNTHETIC_TOKEN,
  USER_ID,
  hex,
} from "./testing/fakeJellyfin";

// 2026-11-11T20:00:00Z.
const NOW_MS = 1_794_427_200_000n;
const ticks = () => {
  let t = 0;
  return () => (t += 5);
};
const args = (extra: { isCurrent?: () => boolean } = {}) => ({
  nowMs: NOW_MS,
  offsetMinutes: 0,
  clock: ticks(),
  ...extra,
});

async function session(): Promise<Session> {
  const real = new JellyfinMediaServer(
    new FakeJellyfin(),
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "0.0.1"),
    { timeoutMs: 1000 },
  );
  const resumed = await real.resume(
    storedSession(
      userId(USER_ID),
      new AccessToken(SYNTHETIC_TOKEN),
      serverId(SERVER_ID),
      serverAddress("Https", "media.example", 443),
      null,
    ),
  );
  if (resumed.kind !== "ok") throw new Error("setup");
  return resumed.value;
}

const id = (n: number): CanonicalId => hex(n) as CanonicalId;
const movie = (n: number): MediaItem => ({
  id: id(n),
  name: "Synthetic",
  kind: "Movie",
  runtime: 6_000_000_000n,
  parentId: null,
  dateCreated: 1_700_000_000_000n,
  premiereDate: null,
  productionYear: 2000,
  officialRating: null,
  genres: [],
  tags: [],
  seriesId: null,
  seasonId: null,
  seasonNumber: null,
  episodeNumber: null,
  studios: [],
  providerIds: new Map(),
});
const library = (n: number): Library => ({
  id: id(n),
  name: "Synthetic",
  kind: "Movies",
});

interface Script {
  libraries: readonly Library[];
  /** Rows for an item page, from the start index. */
  items: (start: number, limit: number) => readonly MediaItem[];
  total: number | null;
  collections: (start: number) => readonly CanonicalId[];
  collectionTotal: number | null;
  /** Rows for a series page, from the start index. Default none. */
  series: (start: number, limit: number) => readonly SeriesInfo[];
  seriesTotal: number | null;
  /** The answer for one collection's members page; default an empty one. */
  members: (collection: string) => Promise<unknown>;
  /** The answer for one series asked for by id; default not found. */
  seriesById: (id: string) => Promise<unknown>;
}

// A MediaServer that answers from a script and counts the calls. Only the calls the source makes are present.
function scripted(script: Partial<Script>) {
  const calls = { items: 0, series: 0, collections: 0, members: 0, all: 0 };
  const s: Script = {
    libraries: [library(1)],
    items: (start, limit) =>
      Array.from({ length: limit }, (_, i) => movie(start + i + 1)),
    total: 10,
    collections: () => [],
    collectionTotal: 0,
    series: () => [],
    seriesTotal: 0,
    seriesById: () => Promise.resolve(ok(null)),
    members: () =>
      Promise.resolve(ok({ startIndex: 0, totalCount: 0, members: [] })),
    ...script,
  };
  const server = {
    seriesById: (_s: Session, series: { value: string }) =>
      s.seriesById(series.value),
    libraries: () => {
      calls.all++;
      return Promise.resolve(ok(s.libraries));
    },
    libraryItems: (_s: Session, _l: Library, start: number, limit: number) => {
      calls.items++;
      calls.all++;
      return Promise.resolve(
        ok({
          startIndex: start,
          totalCount: start === 0 ? s.total : null,
          items: s.items(start, limit),
        }),
      );
    },
    librarySeries: (_s: Session, _l: Library, start: number, limit: number) => {
      calls.series++;
      calls.all++;
      return Promise.resolve(
        ok({
          startIndex: start,
          totalCount: start === 0 ? s.seriesTotal : null,
          series: s.series(start, limit),
        }),
      );
    },
    collections: (_s: Session, start: number) => {
      calls.collections++;
      calls.all++;
      return Promise.resolve(
        ok({
          startIndex: start,
          totalCount: start === 0 ? s.collectionTotal : null,
          collections: s.collections(start).map((cid) => ({
            id: cid,
            name: "Synthetic",
          })),
        }),
      );
    },
    collectionMembers: (_s: Session, c: unknown) => {
      calls.members++;
      calls.all++;
      return s.members((c as { value: string }).value);
    },
  } as unknown as MediaServer;
  return { server, calls };
}

describe("the library walk is capped", () => {
  it("fails with a fixed error on endless full pages, and stops asking", async () => {
    // Every page is full of new ids and the total says there is more, for ever.
    const { server, calls } = scripted({ total: null });
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load(args());
    expect(result).toEqual({
      kind: "failure",
      error: { kind: "ServerError", causes: [] },
    });
    // Over the row cap, by rows or by pages, whichever comes first: never an unbounded number of calls.
    expect(calls.items).toBeLessThanOrEqual(MAX_PAGES_PER_WALK);
    expect(calls.items).toBe(Math.floor(MAX_ROWS_PER_WALK / 200) + 1);
  });

  it("fails at once on an enormous total, after one page", async () => {
    const { server, calls } = scripted({ total: 2_000_000_000 });
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load(args());
    expect(result).toMatchObject({
      kind: "failure",
      error: { kind: "ServerError" },
    });
    expect(calls.items).toBe(1);
  });

  it("walks to the end when the total is absent and a page comes back empty", async () => {
    const { server, calls } = scripted({
      total: null,
      items: (start, limit) =>
        start >= 250
          ? []
          : Array.from({ length: Math.min(limit, 250 - start) }, (_, i) =>
              movie(start + i + 1),
            ),
    });
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load(args());
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.fetched).toBe(250);
    // 200 rows, 50 rows, then the empty page that ends it.
    expect(calls.items).toBe(3);
  });

  it("stops when a page adds no new id, and keeps each item once", async () => {
    // The same 200 ids on every page, with a total that promises the most the cap allows.
    const { server, calls } = scripted({
      total: MAX_ROWS_PER_WALK,
      items: (_start, limit) =>
        Array.from({ length: limit }, (_, i) => movie(i + 1)),
    });
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load(args());
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(calls.items).toBe(2);
    expect(result.value.counts.fetched).toBe(200);
  });

  it("fails on more libraries than the cap, before reading any", async () => {
    const { server, calls } = scripted({
      libraries: Array.from({ length: MAX_LIBRARIES + 1 }, (_, i) =>
        library(i + 1),
      ),
    });
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load(args());
    expect(result).toMatchObject({
      kind: "failure",
      error: { kind: "ServerError" },
    });
    expect(calls.all).toBe(1);
  });

  it("the library cap is on what is LOADED: a server with more libraries than the cap loads when fewer are chosen", async () => {
    const libs = Array.from({ length: MAX_LIBRARIES + 50 }, (_, i) =>
      library(i + 1),
    );
    const { server, calls } = scripted({ libraries: libs });
    const chosen = new Set([libs[0].id, libs[1].id] as string[]);
    const result = await new ServerLineupSource(server, await session(), {
      kind: "chosen",
      ids: chosen,
    }).load(args());
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.libraries).toBe(2);
    expect(result.value.counts.listedLibraries).toBe(MAX_LIBRARIES + 50);
    expect(calls.items).toBe(2);
    // Choosing more than the cap is still refused, before reading any.
    const tooMany = new Set(libs.map((l) => l.id as string));
    const refused = await new ServerLineupSource(server, await session(), {
      kind: "chosen",
      ids: tooMany,
    }).load(args());
    expect(refused).toMatchObject({
      kind: "failure",
      error: { kind: "ServerError" },
    });
  });

  it("leaves the collections out, but still plans, when there are too many", async () => {
    const { server, calls } = scripted({
      collectionTotal: null,
      collections: (start) =>
        Array.from({ length: 200 }, (_, i) => id(start + i + 1_000_000)),
    });
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load(args());
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.collectionsSynced).toBe(false);
    expect(result.value.counts.collections).toBe(0);
    // Stopped at the cap, not after walking every page, and read no member list.
    expect(calls.collections).toBeLessThanOrEqual(
      Math.floor(MAX_COLLECTIONS / 200) + 1,
    );
    expect(calls.members).toBe(0);
  });
});

const oneSeries = (n: number): SeriesInfo => ({
  id: id(n),
  name: "Synthetic",
  officialRating: null,
  genres: [],
  tags: [],
  studios: [],
  providerIds: new Map(),
});

describe("the whole load is budgeted, not just each walk", () => {
  it("fails when the series of all libraries together pass the total cap", async () => {
    // Each library is under the per-walk cap (49,000 of 50,000); five of them are over the total.
    const per = 49_000;
    const { server, calls } = scripted({
      libraries: Array.from({ length: 5 }, (_, i) => library(i + 1)),
      seriesTotal: per,
      series: (start, limit) =>
        Array.from({ length: Math.min(limit, per - start) }, (_, i) =>
          oneSeries(start + i + 1),
        ),
    });
    expect(5 * per).toBeGreaterThan(MAX_SERIES_TOTAL);
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load(args());
    expect(result).toEqual({
      kind: "failure",
      error: { kind: "ServerError", causes: [] },
    });
    // The fifth library's walk fails on its declared total, after one page.
    expect(calls.series).toBe(4 * Math.ceil(per / 200) + 1);
  });

  // One row a page, 299 pages a library: each walk is under the page cap and ends well, so only the load's own budget
  // stops a server that does this for every one of 100 libraries (about 60,000 requests).
  const slow = (extra: Parameters<typeof scripted>[0] = {}) =>
    scripted({
      libraries: Array.from({ length: MAX_LIBRARIES }, (_, i) =>
        library(i + 1),
      ),
      total: 299,
      items: (start) => [movie(start + 1)],
      ...extra,
    });

  it("fails after the request budget, however well each walk ends", async () => {
    const { server, calls } = slow();
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load(args());
    expect(result).toEqual({
      kind: "failure",
      error: { kind: "ServerError", causes: [] },
    });
    // The libraries call is counted too.
    expect(calls.all).toBe(MAX_REQUESTS_PER_LOAD);
  });

  it("fails once the load has run past its time, with the clock the caller gave", async () => {
    const { server, calls } = slow();
    let now = 0;
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load({
      ...args(),
      // Each look at the clock is a minute later.
      clock: () => (now += 60_000),
    });
    expect(result).toEqual({
      kind: "failure",
      error: { kind: "ServerError", causes: [] },
    });
    expect(calls.items).toBeLessThanOrEqual(
      Math.ceil(MAX_LOAD_MS / 60_000) + 1,
    );
  });
});

describe("a load that is walked away from", () => {
  it("sends nothing more, drops the session and gives no result", async () => {
    let current = true;
    const { server, calls } = scripted({
      total: 1000,
      items: (start, limit) =>
        Array.from({ length: limit }, (_, i) => movie(start + i + 1)),
    });
    // Sign-out arrives while the first page is in flight.
    const original = server.libraryItems.bind(server);
    (server as { libraryItems: typeof server.libraryItems }).libraryItems = (
      ...a
    ) => {
      current = false;
      return original(...a);
    };
    const source = new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    );
    const result = await source.load(args({ isCurrent: () => current }));
    expect(result.kind).toBe("failure");
    expect(calls.items).toBe(1);
    const asked = calls.all;
    // The source no longer holds a token: a second load sends nothing.
    const again = await source.load(args());
    expect(again.kind).toBe("failure");
    expect(calls.all).toBe(asked);
  });

  it("sends nothing at all when already cancelled", async () => {
    const { server, calls } = scripted({});
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load(args({ isCurrent: () => false }));
    expect(result.kind).toBe("failure");
    expect(calls.all).toBe(0);
  });
});

describe("the collections are read concurrently", () => {
  const boxes = (n: number) => () =>
    Array.from({ length: n }, (_, i) => id(0xb00 + i));
  const withMembers =
    (peak: { live: number; max: number }, fail?: string) =>
    async (c: string) => {
      peak.max = Math.max(peak.max, ++peak.live);
      await new Promise((r) => setTimeout(r, 1));
      peak.live--;
      if (c === fail)
        return { kind: "failure", error: { kind: "ServerError", causes: [] } };
      return ok({
        startIndex: 0,
        totalCount: 1,
        members: [{ id: id(1), kind: "Movie" }],
      });
    };

  async function load(script: Partial<Script>) {
    const { server, calls } = scripted({ collectionTotal: null, ...script });
    const result = await new ServerLineupSource(
      server,
      await session(),
      ALL_LIBRARIES,
    ).load(args());
    return { result, calls };
  }

  it("reads every collection, at most 4 at once", async () => {
    const peak = { live: 0, max: 0 };
    const six = boxes(6);
    const { result, calls } = await load({
      collections: (start) => (start === 0 ? six() : []),
      members: withMembers(peak),
    });
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(calls.members).toBe(6);
    expect(result.value.counts.collections).toBe(6);
    expect(peak.max).toBe(4);
  });

  it("leaves only the one that fails out, as Fire's pass, and says it is not synced", async () => {
    const peak = { live: 0, max: 0 };
    const three = boxes(3);
    const { result } = await load({
      collections: (start) => (start === 0 ? three() : []),
      members: withMembers(peak, id(0xb01)),
    });
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.collectionsSynced).toBe(false);
    expect(result.value.counts.collections).toBe(2);
  });
});

describe("series read by their own id", () => {
  // `count` episodes, each of a show of its own that no series list returns, last id first.
  const episodes = (count: number) => ({
    total: count,
    items: (start: number, limit: number): readonly MediaItem[] =>
      Array.from({ length: Math.min(limit, count - start) }, (_, i) => ({
        ...movie(start + i + 1),
        kind: "Episode" as const,
        seriesId: id(10_000 - start - i),
        seasonNumber: 1,
        episodeNumber: 1,
      })),
  });
  const load = async (script: Partial<Script>) =>
    new ServerLineupSource(
      scripted(script).server,
      await session(),
      ALL_LIBRARIES,
    ).load(args());

  it("reads at most the cap, in order of id", async () => {
    const asked: string[] = [];
    await load({
      ...episodes(MAX_HIDDEN_LOOKUPS + 5),
      seriesById: (series) => {
        asked.push(series);
        return Promise.resolve(ok(null));
      },
    });
    expect(asked).toHaveLength(MAX_HIDDEN_LOOKUPS);
    expect(asked).toEqual([...asked].sort());
  });

  it("goes on past one timeout, and stops at a second in a row", async () => {
    let n = 0;
    const timesOut = (which: readonly number[]) => () => {
      n += 1;
      return Promise.resolve(
        which.includes(n)
          ? { kind: "failure", error: { kind: "Timeout", causes: [] } }
          : ok(null),
      );
    };
    const apart = await load({ ...episodes(4), seriesById: timesOut([1, 3]) });
    expect(apart.kind).toBe("ok");
    expect(n).toBe(4);
    n = 0;
    const together = await load({
      ...episodes(4),
      seriesById: timesOut([2, 3]),
    });
    expect(together).toMatchObject({
      kind: "failure",
      error: { kind: "Timeout" },
    });
    expect(n).toBe(3);
  });
});
