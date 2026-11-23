import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  storedSession,
  userId,
} from "@stationbreak/core";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import { ALL_LIBRARIES } from "../libraries/librarySelection";
import {
  presentIds,
  ServerLineupSource,
  withPresentMembers,
} from "./serverSource";
import {
  FakeJellyfin,
  syntheticContent,
  type FakeContent,
  SERVER_ID,
  SYNTHETIC_TOKEN,
  USER_ID,
  hex,
} from "./testing/fakeJellyfin";

// What the viewer's library choice does to a load (`libraries/librarySelection.ts`): it can only NARROW what the server lists.

const NOW_MS = 1_794_427_200_000n;
const ticks = () => {
  let t = 0;
  return () => (t += 5);
};
const MOVIES = hex(0xa1);
const SHOWS = hex(0xa2);

async function load(
  selection: ReadonlySet<string> | null,
  content?: FakeContent,
) {
  const fake = new FakeJellyfin(content === undefined ? {} : { content });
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
  const result = await new ServerLineupSource(
    server,
    resumed.value,
    selection === null ? ALL_LIBRARIES : { kind: "chosen", ids: selection },
  ).load({ nowMs: NOW_MS, offsetMinutes: 0, clock: ticks() });
  if (result.kind !== "ok") throw new Error(result.error.kind);
  return { run: result.value, fake };
}

const parentsAsked = (fake: FakeJellyfin): string[] =>
  fake.requests
    .map((r) => new URL(r.url).searchParams.get("parentId"))
    .filter((p): p is string => p !== null);

describe("a stored library selection and the load", () => {
  it("no selection loads every library the server lists", async () => {
    const { run } = await load(null);
    expect(run.counts.libraries).toBe(2);
    expect(run.counts.selectionEmpty).toBe(false);
  });

  it("loads only the chosen libraries: the others are never asked for", async () => {
    const { run, fake } = await load(new Set([MOVIES]));
    expect(run.counts.libraries).toBe(1);
    const asked = new Set(parentsAsked(fake));
    expect(asked.has(MOVIES)).toBe(true);
    expect(asked.has(SHOWS)).toBe(false);
    const all = await load(null);
    expect(run.counts.fetched).toBeLessThan(all.run.counts.fetched);
  });

  it("an id the server no longer lists is ignored; the rest still load", async () => {
    const { run } = await load(new Set([MOVIES, hex(0xfe)]));
    expect(run.counts.libraries).toBe(1);
    expect(run.counts.selectionEmpty).toBe(false);
  });

  it("a selection can only narrow: ids that are not listed never widen it", async () => {
    const { run, fake } = await load(
      new Set([MOVIES, SHOWS, hex(0xfd), hex(0xfe)]),
    );
    expect(run.counts.libraries).toBe(2);
    // The two real libraries (and the box set's own listing); never an id that was only in the stored choice.
    const asked = new Set(parentsAsked(fake));
    expect(asked.has(MOVIES) && asked.has(SHOWS)).toBe(true);
    expect(asked.has(hex(0xfd)) || asked.has(hex(0xfe))).toBe(false);
  });

  it("when none of the chosen libraries is left, NOTHING loads: an empty lineup, flagged, with no item or collection call", async () => {
    const { run, fake } = await load(new Set([hex(0xfe)]));
    expect(run.counts.selectionEmpty).toBe(true);
    expect(run.counts.libraries).toBe(0);
    expect(run.counts.fetched).toBe(0);
    expect(run.channels).toEqual([]);
    const paths = fake.requests.map((r) => new URL(r.url).pathname);
    expect(paths).not.toContain("/Items");
    expect(parentsAsked(fake)).toEqual([]);
  });
});

// A collection (box set) is a collection of the CHOSEN libraries: the server lists boxsets across the whole server, so one whose
// members sit only in an unchosen library must neither make a channel nor lend its name to one.
describe("collections under a stored selection", () => {
  const OTHER = hex(0xa9);
  /** The synthetic movies library, a second movies library holding copies, and a box set of only the second one's movies. */
  function content(): FakeContent {
    const base = syntheticContent();
    const movies = base.libraries[0];
    const copies = movies.items.slice(0, 12).map((item, n) => ({
      ...item,
      Id: hex(9000 + n),
      Name: `Hidden Movie ${n}`,
      ParentId: OTHER,
    }));
    return {
      libraries: [
        ...base.libraries,
        {
          id: OTHER,
          name: "Other Films",
          collectionType: "movies",
          items: copies,
          series: [],
        },
      ],
      collections: [
        {
          id: hex(0xb7),
          name: "Hidden Box",
          members: copies.map((c) => ({ id: c.Id as string, type: "Movie" })),
        },
        {
          id: hex(0xb8),
          name: "Mixed Box",
          members: [
            { id: copies[0].Id as string, type: "Movie" },
            { id: base.collections[0].members[0].id, type: "Movie" },
          ],
        },
      ],
    };
  }
  const names = (run: Awaited<ReturnType<typeof load>>["run"]) =>
    JSON.stringify(run.channels.map((c: { name?: string }) => c.name));

  it("a box set whose members are all in an unchosen library is dropped: no collection, no channel, no leaked name", async () => {
    const { run } = await load(new Set([MOVIES]), content());
    expect(names(run)).not.toContain("Hidden Box");
    expect(names(run)).not.toContain("Mixed Box");
    // Only the box set with a member in a chosen library is kept (the synthetic content has none other).
    expect(run.counts.collections).toBe(1);
  });

  it("a box set with members in both keeps only the chosen ones", async () => {
    const { run } = await load(new Set([MOVIES]), content());
    expect(run.counts.collections).toBe(1);
    expect(run.lineup.channels.length).toBeGreaterThan(0);
  });

  it("with the other library chosen too, both box sets are there", async () => {
    const { run } = await load(new Set([MOVIES, OTHER]), content());
    expect(run.counts.collections).toBe(2);
  });

  it("with no selection nothing is filtered", async () => {
    const { run } = await load(null, content());
    expect(run.counts.collections).toBe(2);
  });

  it("a server with no libraries at all is told apart from a gone selection", async () => {
    const { run } = await load(new Set([MOVIES]), {
      libraries: [],
      collections: [],
    });
    expect(run.counts.selectionEmpty).toBe(true);
    expect(run.counts.listedLibraries).toBe(0);
    const gone = await load(new Set([hex(0xfe)]));
    expect(gone.run.counts.listedLibraries).toBe(2);
  });

  // A box set may hold a whole SERIES (or a season): its member ids are series ids, which are not item ids.
  it("a box set of a series is kept when the series' library is chosen, and dropped when it is not", async () => {
    const base = syntheticContent();
    const seriesId = base.libraries[1].series[0].Id as string;
    const withSeriesBox: FakeContent = {
      libraries: base.libraries,
      collections: [
        {
          id: hex(0xb9),
          name: "Series Box",
          members: [{ id: seriesId, type: "Series" }],
        },
      ],
    };
    const chosen = await load(new Set([SHOWS]), withSeriesBox);
    expect(chosen.run.counts.collections).toBe(1);
    const unchosen = await load(new Set([MOVIES]), withSeriesBox);
    expect(unchosen.run.counts.collections).toBe(0);
    expect(names(unchosen.run)).not.toContain("Series Box");
    expect((await load(null, withSeriesBox)).run.counts.collections).toBe(1);
  });
});

// What is handed to the planner: only members of what was fetched from the chosen libraries. (The starter catalog never names a
// channel after a collection, so no channel-level positive control exists; these assert the members themselves, and
// `counts.collections` above is the control that a collection IS kept when it has a member in a chosen library.)
describe("presentIds and withPresentMembers", () => {
  const id = (n: number) => n.toString(16).padStart(32, "0");
  const content = [
    {
      library: { id: id(1), name: "L", kind: "Movies" },
      items: [
        { id: id(10), seasonId: null },
        { id: id(11), seasonId: id(50) },
      ],
      series: [{ id: id(60) }],
    },
  ] as never;
  const members = (...ns: number[]) =>
    ns.map((n) => ({ id: id(n), kind: "Movie" })) as never;

  it("is the items, their seasons and their series: nothing else", () => {
    expect(presentIds(content)).toEqual(
      new Set([id(10), id(11), id(50), id(60)]),
    );
  });

  it("keeps ONLY the members that are present, and drops a collection left with none", () => {
    const kept = withPresentMembers(
      [
        {
          info: { id: id(90), name: "Mixed" },
          members: members(10, 99, 60, 98),
        },
        { info: { id: id(91), name: "Hidden" }, members: members(98, 99) },
      ] as never,
      presentIds(content),
    );
    expect(kept).toHaveLength(1);
    expect(kept[0].members.map((m) => m.id)).toEqual([id(10), id(60)]);
  });
});
