import { inMemoryRepo } from "./testing";
import {
  AccessToken,
  serverAddress,
  serverId,
  userId,
} from "@stationbreak/core";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import { clientIdentity, storedSession } from "@stationbreak/core";
import {
  FakeJellyfin,
  SERVER_ID,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_TOKEN,
  SYNTHETIC_USER,
  USER_ID,
} from "../data/testing/fakeJellyfin";
import { SessionAlreadyHeld, SessionHolder } from "./sessionHolder";
import { SessionService } from "./sessionService";
import { watchSessions } from "./watchSessions";

async function oneSession() {
  const server = new JellyfinMediaServer(
    new FakeJellyfin(),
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
  return resumed.value;
}

describe("SessionHolder.set", () => {
  it("refuses to replace a held session, and keeps the first", async () => {
    const holder = new SessionHolder();
    const first = await oneSession();
    const seen: unknown[] = [];
    holder.subscribe((s) => seen.push(s));
    holder.set(first);
    expect(() => holder.set(first)).toThrow(SessionAlreadyHeld);
    expect(holder.current()).toBe(first);
    expect(seen).toHaveLength(1);
  });

  it("takes a new session after a clear", async () => {
    const holder = new SessionHolder();
    const s = await oneSession();
    holder.set(s);
    holder.clear();
    holder.set(s);
    expect(holder.current()).toBe(s);
  });

  it("clear returns the session it dropped, and null when there was none", async () => {
    const holder = new SessionHolder();
    const s = await oneSession();
    holder.set(s);
    expect(holder.clear()).toBe(s);
    expect(holder.clear()).toBeNull();
  });

  it("says nothing about a token in its error", () => {
    expect(new SessionAlreadyHeld().message).not.toContain(SYNTHETIC_TOKEN);
  });
});

describe("watchSessions", () => {
  function setup() {
    const fake = new FakeJellyfin({ refusesRedirects: true });
    const server = new JellyfinMediaServer(
      fake,
      { deviceId: () => Promise.resolve("synthetic-device") },
      clientIdentity("StationBreak", "Synthetic TV", "0.0.1"),
      { timeoutMs: 1000 },
    );
    const holder = new SessionHolder();
    const service = new SessionService(server, holder, inMemoryRepo(server));
    const events: string[] = [];
    let wanted = true;
    watchSessions(holder, service, {
      wanted: () => wanted,
      onSession: () => events.push("session"),
      onCleared: () => events.push("cleared"),
    });
    const signIn = () =>
      service.signIn({
        address: "https://media.example",
        username: SYNTHETIC_USER,
        password: SYNTHETIC_PASSWORD,
      });
    return {
      fake,
      holder,
      service,
      events,
      signIn,
      want: (w: boolean) => (wanted = w),
    };
  }

  it("passes a wanted sign-in on", async () => {
    const t = setup();
    expect(await t.signIn()).toEqual({ ok: true });
    expect(t.events).toEqual(["session"]);
    expect(t.holder.current()).not.toBeNull();
  });

  it("signs out, token revoked, a sign-in that answers after the user left", async () => {
    const t = setup();
    // The user chose demo data while the sign-in was in flight.
    t.want(false);
    await t.signIn();
    expect(t.events).toEqual(["cleared"]);
    expect(t.holder.current()).toBeNull();
    // Revoke is fire and forget: let it go out.
    await Promise.resolve();
    await Promise.resolve();
    expect(t.fake.paths).toContain("/Sessions/Logout");
  });
});
