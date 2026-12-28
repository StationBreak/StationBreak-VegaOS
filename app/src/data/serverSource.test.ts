import { ALL_LIBRARIES } from "../libraries/librarySelection";
import {
  AccessToken,
  pickerCollections,
  serverAddress,
  serverId,
  userId,
} from "@stationbreak/core";
import {
  JellyfinMediaServer,
  type RawRequest,
  type RawResponse,
} from "@stationbreak/jellyfin";
import { clientIdentity, storedSession } from "@stationbreak/core";
import { CURATION_CHUNK_ITEMS } from "@stationbreak/core/src/engine/lineup/curation/chunking";
import { MAX_SKIPPED_ITEMS, ServerLineupSource } from "./serverSource";
import type { LoadProgress } from "./lineupSource";
import { encodeRepairs, recordOf, withoutLibraries } from "./removedLibraries";
import {
  FakeJellyfin,
  SERVER_ID,
  SYNTHETIC_TOKEN,
  USER_ID,
  hex,
  syntheticContent,
  type FakeContent,
} from "./testing/fakeJellyfin";

// 2026-11-11T20:00:00Z, a Wednesday evening.
const NOW_MS = 1_794_427_200_000n;
const ticks = () => {
  let t = 0;
  return () => (t += 5);
};

async function signedIn(
  fake: FakeJellyfin,
  repairs?: ConstructorParameters<typeof ServerLineupSource>[10],
) {
  const server = new JellyfinMediaServer(
    fake,
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "0.0.1"),
    { timeoutMs: 1000 },
  );
  const resumed = await server.resume(
    storedSession(
      userId(USER_ID),
      new AccessToken(SYNTHETIC_TOKEN),
      serverId(SERVER_ID),
      serverAddress("Https", "media.example", 443),
      null,
    ),
  );
  if (resumed.kind !== "ok") throw new Error("setup");
  return new ServerLineupSource(
    server,
    resumed.value,
    ALL_LIBRARIES,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    repairs,
  );
}

/**
 * A server whose item pages are refused as too large over `biggest` rows, and whose items named in `broken` will not
 * decode.
 */
class AwkwardJellyfin extends FakeJellyfin {
  readonly limits: number[] = [];
  readonly starts: number[] = [];

  constructor(
    private readonly biggest: number,
    private readonly broken: number = 0,
    private readonly kind: "Movie" | "Series" = "Movie",
    private readonly down: boolean = false,
    // The broken rows are the ones from here on.
    private readonly from: number = 0,
    // Rows the server claims beyond the ones it gives.
    private readonly missing: number = 0,
    content: FakeContent = kind === "Movie"
      ? syntheticContent(60, 0, 0)
      : syntheticContent(0, 60, 1),
  ) {
    super({ content });
  }

  override async send(request: RawRequest): Promise<RawResponse> {
    const answer = await super.send(request);
    const url = new URL(request.url);
    const limit = url.searchParams.get("limit");
    if (
      answer.kind !== "response" ||
      limit === null ||
      !url.searchParams.get("includeItemTypes")?.includes(this.kind)
    ) {
      return answer;
    }
    this.limits.push(Number(limit));
    this.starts.push(Number(url.searchParams.get("startIndex")));
    if (this.down) return { ...answer, status: 500, body: "" };
    if (Number(limit) > this.biggest) {
      return { kind: "tooLarge", status: 200 };
    }
    const body = JSON.parse(answer.body) as {
      Items: { Id?: unknown }[];
      TotalRecordCount?: number;
    };
    const first = Number(url.searchParams.get("startIndex"));
    body.Items.forEach((item, i) => {
      const at = first + i;
      if (at >= this.from && at < this.from + this.broken) item.Id = 7;
    });
    if (first === 0 && body.TotalRecordCount !== undefined) {
      body.TotalRecordCount += this.missing;
    }
    return { ...answer, body: JSON.stringify(body) };
  }
}

describe("ServerLineupSource: a page the server cannot give as asked", () => {
  const args = () => ({ nowMs: NOW_MS, offsetMinutes: 0, clock: ticks() });

  it("asks for smaller pages when one is too large, and keeps the size", async () => {
    const fake = new AwkwardJellyfin(25);
    const result = await (await signedIn(fake)).load(args());
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.items).toBe(60);
    expect(fake.limits.slice(0, 6)).toEqual([200, 100, 50, 25, 25, 25]);
  });

  it("does the same for the series of a library", async () => {
    const fake = new AwkwardJellyfin(25, 0, "Series");
    const result = await (await signedIn(fake)).load(args());
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.series).toBe(60);
    expect(fake.limits.slice(0, 4)).toEqual([200, 100, 50, 25]);
  });

  it("does not ask again for a server that is failing", async () => {
    const fake = new AwkwardJellyfin(200, 0, "Movie", true);
    const result = await (await signedIn(fake)).load(args());
    expect(result).toMatchObject({
      kind: "failure",
      error: { kind: "ServerError" },
    });
    expect(fake.limits).toEqual([200]);
  });

  it("skips a series that will not decode", async () => {
    const result = await (
      await signedIn(new AwkwardJellyfin(200, 1, "Series"))
    ).load(args());
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.series).toBe(59);
  });

  it("shares the skip budget between libraries", async () => {
    const two = syntheticContent(60, 2, 30);
    const skipping = (broken: number) =>
      new AwkwardJellyfin(200, broken, "Movie", false, 0, 0, two);
    const under = await (await signedIn(skipping(10))).load(args());
    expect(under.kind).toBe("ok");
    const over = await (await signedIn(skipping(11))).load(args());
    expect(over).toMatchObject({
      kind: "failure",
      error: { kind: "NotJellyfin" },
    });
  });

  it("drops the broken items and keeps their neighbours", async () => {
    const fake = new AwkwardJellyfin(200, 2, "Movie", false, 10);
    const result = await (await signedIn(fake)).load(args());
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.items).toBe(58);
    // Asked at the broken rows, then on from the one after the last of them.
    expect(fake.starts).toContain(12);
  });

  it("refuses a short list only behind a lineup that plays", async () => {
    const short = () => new AwkwardJellyfin(200, 0, "Movie", false, 0, 5);
    const first = await (await signedIn(short())).load(args());
    expect(first.kind).toBe("ok");
    const behind = await (
      await signedIn(short())
    ).load({ ...args(), background: true });
    expect(behind).toMatchObject({
      kind: "failure",
      error: { kind: "ServerError" },
    });
    // A skipped item is not a short list.
    const skipped = await (
      await signedIn(new AwkwardJellyfin(200, 1))
    ).load({ ...args(), background: true });
    expect(skipped.kind).toBe("ok");
  });

  it("reads the other collections when one cannot be listed", async () => {
    const base = syntheticContent();
    const content = {
      ...base,
      collections: [
        ...base.collections,
        { ...base.collections[0], id: hex(900), name: "Synthetic Second" },
      ],
    };
    const whole = await (
      await signedIn(new FakeJellyfin({ content }))
    ).load(args());
    if (whole.kind !== "ok") throw new Error("setup");
    expect(whole.value.counts.collections).toBe(2);
    class OneBroken extends FakeJellyfin {
      private broken: string | null = null;

      constructor() {
        super({ content });
      }

      override async send(request: RawRequest): Promise<RawResponse> {
        const answer = await super.send(request);
        const url = new URL(request.url);
        const parent = url.searchParams.get("parentId");
        if (url.searchParams.get("includeItemTypes") !== null) return answer;
        if (parent === null || answer.kind !== "response") return answer;
        this.broken ??= parent;
        return parent === this.broken
          ? { ...answer, status: 500, body: "" }
          : answer;
      }
    }
    const result = await (await signedIn(new OneBroken())).load(args());
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.collections).toBe(1);
    expect(result.value.counts.collectionsSynced).toBe(false);
  });

  it("skips an item that will not decode, at most MAX_SKIPPED_ITEMS of them", async () => {
    const some = await (
      await signedIn(new AwkwardJellyfin(200, 2))
    ).load(args());
    if (some.kind !== "ok") throw new Error(some.error.kind);
    expect(some.value.counts.items).toBe(58);
    const many = await (
      await signedIn(new AwkwardJellyfin(200, MAX_SKIPPED_ITEMS + 1))
    ).load(args());
    expect(many).toMatchObject({
      kind: "failure",
      error: { kind: "NotJellyfin" },
    });
  });
});

describe("ServerLineupSource: the repairs of a removed library", () => {
  it("lays the kept repair over the days a load builds, for its account", async () => {
    const args = { nowMs: NOW_MS, offsetMinutes: 0, clock: ticks() };
    const built = await (await signedIn(new FakeJellyfin())).load(args);
    if (built.kind !== "ok") throw new Error("setup");
    // Every library gone: each day keeps what is on air, then nothing.
    const after = await withoutLibraries(built.value, new Set(), NOW_MS);
    const record = recordOf(
      { server: SERVER_ID, user: USER_ID },
      built.value,
      after,
      null,
    );
    const source = await signedIn(new FakeJellyfin(), {
      read: async () => encodeRepairs(record),
      write: async () => {},
    });
    const again = await source.load(args);
    if (again.kind !== "ok") throw new Error("load");
    const blocks = (days: typeof after.days) => days.map((d) => d.day.blocks);
    expect(blocks(after.days)).not.toEqual(blocks(built.value.days));
    expect(blocks(again.value.days)).toEqual(blocks(after.days));
  });
});

describe("ServerLineupSource: a load given up while the days are built", () => {
  /** A source whose days build is paced by `pause` and a clock that makes every step end in a pause. */
  async function pacedSource(
    pause: () => Promise<void>,
    now: () => number = (() => {
      let t = 0;
      return () => (t += 100);
    })(),
  ) {
    const fake = new FakeJellyfin();
    const server = new JellyfinMediaServer(
      fake,
      { deviceId: () => Promise.resolve("synthetic-device") },
      clientIdentity("StationBreak", "Synthetic TV", "0.0.1"),
      { timeoutMs: 1000 },
    );
    const resumed = await server.resume(
      storedSession(
        userId(USER_ID),
        new AccessToken(SYNTHETIC_TOKEN),
        serverId(SERVER_ID),
        serverAddress("Https", "media.example", 443),
        null,
      ),
    );
    if (resumed.kind !== "ok") throw new Error("setup");
    return new ServerLineupSource(
      server,
      resumed.value,
      ALL_LIBRARIES,
      undefined,
      { pause, now },
    );
  }

  it("stops at the next step and answers as a load that was given up: exactly one pause, no second step", async () => {
    let current = true;
    let pauses = 0;
    const source = await pacedSource(() => {
      pauses += 1;
      // The viewer left during the first pause.
      current = false;
      return Promise.resolve();
    });
    const result = await source.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
      isCurrent: () => current,
    });
    expect(pauses).toBe(1);
    expect(result.kind).toBe("failure");
    if (result.kind === "failure") expect(result.error.kind).toBe("Unknown");
  });

  it("what the pause throws after the load was given up does not surface over the newer load", async () => {
    let current = true;
    const source = await pacedSource(() => {
      current = false;
      return Promise.reject(new Error("synthetic"));
    });
    const result = await source.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
      isCurrent: () => current,
    });
    expect(result.kind).toBe("failure");
  });

  it("what it throws while the load is still wanted is not swallowed", async () => {
    const source = await pacedSource(() =>
      Promise.reject(new Error("synthetic")),
    );
    await expect(
      source.load({ nowMs: NOW_MS, offsetMinutes: 0, clock: ticks() }),
    ).rejects.toThrow("synthetic");
  });

  it("a load that is never given up pauses at least once per channel and still gives the lineup", async () => {
    let pauses = 0;
    const source = await pacedSource(() => {
      pauses += 1;
      return Promise.resolve();
    });
    const result = await source.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    expect(result.kind).toBe("ok");
    if (result.kind === "ok") {
      // A floor: one pause per channel with a day, plus one per chunk of snapshot items the curation's title build goes through.
      expect(pauses).toBeGreaterThanOrEqual(
        result.value.days.length +
          Math.floor(result.value.itemCount / CURATION_CHUNK_ITEMS),
      );
    }
  });
});

describe("ServerLineupSource", () => {
  it("pages every library into a snapshot, plans and builds today", async () => {
    const fake = new FakeJellyfin();
    const source = await signedIn(fake);
    const progress: LoadProgress[] = [];
    const result = await source.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
      onProgress: (p) => progress.push(p),
    });
    if (result.kind !== "ok") throw new Error(result.error.kind);
    const run = result.value;
    expect(run.source).toBe("server");
    // A loaded run can build the next day ahead.
    expect(typeof run.prepareDays).toBe("function");
    // 230 movies + 240 episodes are usable; the zero-runtime movie and the Video are left out.
    expect(run.counts).toMatchObject({
      libraries: 2,
      fetched: 472,
      items: 470,
      series: 4,
      collections: 1,
      collectionsSynced: true,
      dropped: { RuntimeMissing: 1, KindNotMovieOrEpisode: 1 },
    });
    expect(run.channels.length).toBeGreaterThan(0);
    expect(run.days.length).toBe(run.channels.length);
    expect(run.lineup.finalised).toBeDefined();
    // Paged by the client's limit of 200: the 232-row movie library needed a second page.
    const itemCalls = fake.requests.filter(
      (r) =>
        new URL(r.url).pathname === "/Items" &&
        new URL(r.url).searchParams.get("includeItemTypes")?.includes("Movie"),
    );
    const starts = itemCalls.map((r) =>
      new URL(r.url).searchParams.get("startIndex"),
    );
    expect(starts).toEqual(["0", "200", "0", "200"]);
    // Progress is counts only.
    for (const p of progress) {
      expect(Object.keys(p).sort()).toEqual([
        "collections",
        "items",
        "itemsTotal",
        "libraries",
        "phase",
        "series",
      ]);
    }
    expect(progress.at(-1)?.phase).toBe("planning");
    expect(progress.at(-1)?.items).toBe(472);
    // The server said each library's total with its first page, so the count had an end to reach: all 472 rows, not more.
    expect(progress.at(-1)?.itemsTotal).toBe(472);
    for (const p of progress) {
      if (p.itemsTotal !== null)
        expect(p.items).toBeLessThanOrEqual(p.itemsTotal);
    }
  });

  it("carries titles, the next day and a way to rebuild days, from the names it already has", async () => {
    const source = await signedIn(new FakeJellyfin());
    const result = await source.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    if (result.kind !== "ok") throw new Error(result.error.kind);
    const run = result.value;
    const on = run.days
      .filter((d) => d.hidden === null)
      .map((d) => d.day.whatsOn(NOW_MS, 0).block.content)
      .find((c) => c.kind === "Program");
    if (on === undefined || on.kind !== "Program") throw new Error("setup");
    const info = run.describe(on.itemId);
    expect(info?.title).toMatch(/^Synthetic (Movie|Episode) \d+$/);
    expect(run.describe("ffffffffffffffffffffffffffffffff")).toBeNull();
    // A day later the planned day is over; the rebuild has channels on air again.
    const tomorrow = run.daysAt(NOW_MS + 30n * 3_600_000n);
    expect(tomorrow.length).toBe(run.days.length);
    // The progress and the counts carry no title.
    expect(JSON.stringify(run.counts)).not.toContain("Synthetic Movie");
  });

  it("hands the builder the library it planned from, also after a replan", async () => {
    const source = await signedIn(new FakeJellyfin());
    const result = await source.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    if (result.kind !== "ok") throw new Error(result.error.kind);
    const run = result.value;
    expect(run.library.snapshot.items.length).toBe(run.counts.items);
    expect(pickerCollections(run.library.collectionNames).length).toBe(
      run.counts.collections,
    );
    const replanned = await run.replanAsync([], NOW_MS);
    expect(replanned.library.snapshot).toBe(run.library.snapshot);
  });

  it("gives the same lineup for the same library and moment", async () => {
    const a = await (
      await signedIn(new FakeJellyfin())
    ).load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    const b = await (
      await signedIn(new FakeJellyfin())
    ).load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    if (a.kind !== "ok" || b.kind !== "ok") throw new Error("load");
    expect(a.value.channels).toEqual(b.value.channels);
  });

  it("still plans when the collections cannot be read, and says they were not synced", async () => {
    const source = await signedIn(new FakeJellyfin({ collectionsFail: true }));
    const result = await source.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.collectionsSynced).toBe(false);
    expect(result.value.counts.collections).toBe(0);
    expect(result.value.channels.length).toBeGreaterThan(0);
  });

  it("fails with a typed error, no data, when a call is refused", async () => {
    const source = await signedIn(new FakeJellyfin({ seriesFail: true }));
    const result = await source.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    expect(result).toEqual({
      kind: "failure",
      error: { kind: "SessionExpired", causes: [] },
    });
  });

  it("reads an empty library as no channels with items, not an error", async () => {
    const source = await signedIn(
      new FakeJellyfin({
        content: {
          libraries: [
            {
              id: hex(1),
              name: "Synthetic Empty",
              collectionType: "movies",
              items: [],
              series: [],
            },
          ],
          collections: [],
        },
      }),
    );
    const result = await source.load({
      nowMs: NOW_MS,
      offsetMinutes: 0,
      clock: ticks(),
    });
    if (result.kind !== "ok") throw new Error(result.error.kind);
    expect(result.value.counts.items).toBe(0);
    expect(result.value.channels.every((c) => c.nowPlaying === null)).toBe(
      true,
    );
  });
});

describe("the synthetic content helper", () => {
  it("is big enough to need two pages", () => {
    expect(syntheticContent().libraries[0].items.length).toBeGreaterThan(200);
  });
});
