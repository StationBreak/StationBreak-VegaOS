import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  storedSession,
  userId,
} from "@stationbreak/core";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import { ServerLineupSource } from "./serverSource";
import {
  FakeJellyfin,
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

async function load(selection: ReadonlySet<string> | null) {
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
  const result = await new ServerLineupSource(
    server,
    resumed.value,
    undefined,
    selection,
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
