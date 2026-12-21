import { inMemoryRepo } from "./testing";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import { CLIENT_IDENTITY } from "./client";
import { SessionHolder } from "./sessionHolder";
import { SessionService, type SignInInput } from "./sessionService";
import {
  FakeJellyfin,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_TOKEN,
  SYNTHETIC_USER,
  type FakeOptions,
} from "../data/testing/fakeJellyfin";

function setup(options: FakeOptions = {}) {
  const fake = new FakeJellyfin(options);
  const server = new JellyfinMediaServer(
    fake,
    { deviceId: () => Promise.resolve("synthetic-device") },
    CLIENT_IDENTITY,
    { timeoutMs: 1000 },
  );
  const holder = new SessionHolder();
  return {
    fake,
    holder,
    service: new SessionService(server, holder, inMemoryRepo(server)),
  };
}

const good: SignInInput = {
  address: "https://media.example",
  username: SYNTHETIC_USER,
  password: SYNTHETIC_PASSWORD,
};

const passwordSent = (fake: FakeJellyfin) =>
  fake.requests.some((r) => (r.body ?? "").includes(SYNTHETIC_PASSWORD));

describe("sign-in", () => {
  it("signs in, holds the session, and tells the subscribers", async () => {
    const { holder, service } = setup();
    const seen: (boolean | null)[] = [];
    holder.subscribe((s) => seen.push(s === null ? null : true));
    const outcome = await service.signIn(good);
    expect(outcome).toEqual({ ok: true });
    expect(holder.current()).not.toBeNull();
    expect(seen).toEqual([true]);
    // Nothing a screen or a log could print holds the token or the password.
    const shown = JSON.stringify([
      outcome,
      holder.current(),
      `${holder.current()}`,
    ]);
    expect(shown).not.toContain(SYNTHETIC_TOKEN);
    expect(shown).not.toContain(SYNTHETIC_PASSWORD);
  });

  it("a wrong password gives the fixed text and no session", async () => {
    const { holder, service } = setup();
    const outcome = await service.signIn({ ...good, password: "wrong" });
    expect(outcome).toEqual({
      ok: false,
      kind: "HttpUnauthorized",
      message: "The user name or password was not accepted.",
      needsCleartextConfirmation: false,
    });
    expect(holder.current()).toBeNull();
  });

  it("an unreachable server gives the fixed text and no session", async () => {
    const { holder, service } = setup({ mode: "unreachable" });
    const outcome = await service.signIn(good);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.kind).not.toBe("HttpUnauthorized");
    expect(outcome.message).toMatch(/^[A-Z]/);
    expect(outcome.message).not.toContain("media.example");
    expect(holder.current()).toBeNull();
  });

  it("refuses to send a password through a transport that follows redirects but lacks the capability", async () => {
    const { fake, holder, service } = setup({
      refusesRedirects: false,
      stripsAuthorization: false,
    });
    const outcome = await service.signIn(good);
    expect(outcome).toMatchObject({ ok: false, kind: "TransportUnsafe" });
    expect(passwordSent(fake)).toBe(false);
    // Only the credential-free probe went out: no body, and no Authorization header at all.
    expect(fake.paths).toEqual(["/System/Info/Public"]);
    expect(fake.requests.every((r) => r.body === null)).toBe(true);
    expect(fake.requests.every((r) => !("Authorization" in r.headers))).toBe(
      true,
    );
    expect(holder.current()).toBeNull();
  });

  it("a server that redirects the sign-in is refused, and the session stays empty", async () => {
    const { holder, service } = setup({ mode: "redirect-sign-in" });
    const outcome = await service.signIn(good);
    expect(outcome).toMatchObject({ ok: false, kind: "Redirected" });
    expect(holder.current()).toBeNull();
  });

  it("a server that redirects everything is refused", async () => {
    const { fake, holder, service } = setup({ mode: "redirect" });
    const outcome = await service.signIn(good);
    expect(outcome.ok).toBe(false);
    expect(passwordSent(fake)).toBe(false);
    expect(holder.current()).toBeNull();
  });

  it("asks before sending a password over unencrypted http to a public host", async () => {
    const { fake, holder, service } = setup();
    const http = { ...good, address: "http://media.example:8096" };
    const first = await service.signIn(http);
    expect(first).toMatchObject({
      ok: false,
      kind: "CleartextNotConfirmed",
      needsCleartextConfirmation: true,
    });
    expect(passwordSent(fake)).toBe(false);
    expect(holder.current()).toBeNull();
    if (first.ok) throw new Error("setup");
    const second = await service.signIn({
      ...http,
      cleartextConfirmation: first.cleartext,
    });
    expect(second).toEqual({ ok: true });
  });

  it("names the scheme and host:port the yes would be for, and keeps that address", async () => {
    const { service } = setup();
    const first = await service.signIn({
      ...good,
      address: "http://media.example:8096",
    });
    if (first.ok) throw new Error("setup");
    expect(first.cleartext?.label).toBe("http://media.example:8096");
    expect(first.message).not.toContain("media.example");
  });

  it("a yes given for one address is not taken for another: nothing is sent and the user is asked again", async () => {
    const { fake, holder, service } = setup();
    const asked = await service.signIn({
      ...good,
      address: "http://media.example:8096",
    });
    if (asked.ok) throw new Error("setup");
    const other = await service.signIn({
      ...good,
      address: "http://other.example:8096",
      cleartextConfirmation: asked.cleartext,
    });
    expect(other).toMatchObject({
      ok: false,
      kind: "CleartextNotConfirmed",
      needsCleartextConfirmation: true,
      cleartext: { label: "http://other.example:8096" },
    });
    expect(passwordSent(fake)).toBe(false);
    expect(holder.current()).toBeNull();
    // A different port is a different address too.
    const port = await service.signIn({
      ...good,
      address: "http://media.example:9000",
      cleartextConfirmation: asked.cleartext,
    });
    expect(port).toMatchObject({ ok: false, kind: "CleartextNotConfirmed" });
    expect(passwordSent(fake)).toBe(false);
  });

  it("a yes for an address that now resolves to https is not needed and does no harm", async () => {
    const { service } = setup();
    const asked = await service.signIn({
      ...good,
      address: "http://media.example:8096",
    });
    if (asked.ok) throw new Error("setup");
    const outcome = await service.signIn({
      ...good,
      cleartextConfirmation: asked.cleartext,
    });
    expect(outcome).toEqual({ ok: true });
  });

  it("a session that cannot be held is revoked on the server and not kept", async () => {
    const { fake, holder, service } = setup();
    holder.set = () => {
      throw new Error("could not hold it");
    };
    const outcome = await service.signIn(good);
    expect(outcome).toMatchObject({ ok: false, kind: "Unknown" });
    expect(holder.current()).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.paths).toContain("/Sessions/Logout");
  });

  it("wants an address and a user name before it sends anything", async () => {
    const { fake, service } = setup();
    expect(await service.signIn({ ...good, address: " " })).toMatchObject({
      ok: false,
      kind: "MissingInput",
    });
    expect(await service.signIn({ ...good, username: "" })).toMatchObject({
      ok: false,
      kind: "MissingInput",
    });
    expect(fake.requests).toEqual([]);
  });
});

describe("sign-out", () => {
  it("drops the session at once, tells the subscribers, and asks the server to forget the token", async () => {
    const { fake, holder, service } = setup();
    await service.signIn(good);
    const seen: (boolean | null)[] = [];
    holder.subscribe((s) => seen.push(s === null ? null : true));
    service.signOut();
    expect(holder.current()).toBeNull();
    expect(seen).toEqual([null]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.paths).toContain("/Sessions/Logout");
  });

  it("is harmless when nobody is signed in", () => {
    const { fake, holder, service } = setup();
    service.signOut();
    expect(holder.current()).toBeNull();
    expect(fake.requests).toEqual([]);
  });
});

describe("SessionHolder", () => {
  it("stops telling a subscriber that unsubscribed", async () => {
    const { holder, service } = setup();
    const seen: unknown[] = [];
    const stop = holder.subscribe((s) => seen.push(s));
    stop();
    await service.signIn(good);
    expect(seen).toEqual([]);
  });
});

describe("the cookie jar on sign-out (#52)", () => {
  function withJar(clear: () => Promise<void>) {
    const fake = new FakeJellyfin();
    const server = new JellyfinMediaServer(
      fake,
      { deviceId: () => Promise.resolve("synthetic-device") },
      CLIENT_IDENTITY,
      { timeoutMs: 1000 },
    );
    const holder = new SessionHolder();
    const jar = { clear: jest.fn(clear) };
    const service = new SessionService(server, holder, inMemoryRepo(server), {
      cookieJar: jar,
    });
    return { holder, jar, service };
  }

  it("traces each step of a sign-out as a fixed word, the held session first (debug builds only)", async () => {
    const { service } = withJar(() => Promise.resolve());
    await service.signIn(good);
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      await service.signOut();
    } finally {
      spy.mockRestore();
    }
    const steps = printed.filter((l) => l.includes("signout:step"));
    expect(steps[0]).toBe("[sb-debug] signout:step kind=cleared");
    expect([...steps].sort()).toEqual([
      "[sb-debug] signout:step kind=cleared",
      "[sb-debug] signout:step kind=cookies",
      "[sb-debug] signout:step kind=revoke-settled",
      "[sb-debug] signout:step kind=stored",
    ]);
  });

  it("empties the jar before a bare address is probed with no session held, and not for a typed scheme or while signed in", async () => {
    const { holder, jar, service } = withJar(() => Promise.resolve());
    await service.signIn({ ...good, address: "media.example:8096" });
    expect(jar.clear).toHaveBeenCalledTimes(1);
    await service.signOut();
    jar.clear.mockClear();
    await service.signIn({ ...good, address: "https://media.example:8096" });
    expect(jar.clear).not.toHaveBeenCalled();
    expect(holder.current()).not.toBeNull();
  });

  it("waits for the jar to be empty before any request is sent for a bare address", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fake = new FakeJellyfin();
    const server = new JellyfinMediaServer(
      fake,
      { deviceId: () => Promise.resolve("synthetic-device") },
      CLIENT_IDENTITY,
      { timeoutMs: 1000 },
    );
    const jar = { clear: jest.fn(() => gate) };
    const service = new SessionService(
      server,
      new SessionHolder(),
      inMemoryRepo(server),
      { cookieJar: jar },
    );
    const pending = service.signIn({ ...good, address: "media.example:8096" });
    await new Promise((resolve) => setImmediate(resolve));
    expect(jar.clear).toHaveBeenCalledTimes(1);
    expect(fake.requests).toHaveLength(0);
    release();
    await pending;
    expect(fake.requests.length).toBeGreaterThan(0);
  });

  it("empties the jar before a Quick Connect for a bare address too, and not for one with a scheme", async () => {
    const { jar, service } = withJar(() => Promise.resolve());
    const run = (address: string) =>
      new Promise<void>((resolve) => {
        const started = service.quickConnect({ address }, (view) => {
          if (view.kind === "Ended") resolve();
        });
        started.finished.then(
          () => resolve(),
          () => resolve(),
        );
      });
    await run("https://media.example:8096");
    expect(jar.clear).not.toHaveBeenCalled();
    await run("media.example:8096");
    expect(jar.clear).toHaveBeenCalledTimes(1);
  });

  it("a Quick Connect waits for the jar to be empty before any request is sent for a bare address", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fake = new FakeJellyfin();
    const server = new JellyfinMediaServer(
      fake,
      { deviceId: () => Promise.resolve("synthetic-device") },
      CLIENT_IDENTITY,
      { timeoutMs: 1000 },
    );
    const service = new SessionService(
      server,
      new SessionHolder(),
      inMemoryRepo(server),
      { cookieJar: { clear: () => gate } },
    );
    const run = service.quickConnect({ address: "media.example:8096" }, () => {
      // views are not the point here
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(fake.requests).toHaveLength(0);
    release();
    await new Promise((resolve) => setImmediate(resolve));
    expect(fake.requests.length).toBeGreaterThan(0);
    run.cancel();
  });

  it("does not empty the jar for a bare address while a session is held", async () => {
    const { holder, jar, service } = withJar(() => Promise.resolve());
    await service.signIn(good);
    expect(holder.current()).not.toBeNull();
    jar.clear.mockClear();
    await service
      .signIn({ ...good, address: "media.example:8096" })
      .catch(() => undefined);
    expect(jar.clear).not.toHaveBeenCalled();
  });

  it("clears the jar once when the user signs out", async () => {
    const { holder, jar, service } = withJar(() => Promise.resolve());
    await service.signIn(good);
    expect(jar.clear).not.toHaveBeenCalled();
    await service.signOut();
    expect(holder.current()).toBeNull();
    expect(jar.clear).toHaveBeenCalledTimes(1);
  });

  it("clears only after the token revoke has finished: a proxy may need its cookie to let the revoke through", async () => {
    const fake = new FakeJellyfin();
    const server = new JellyfinMediaServer(
      fake,
      { deviceId: () => Promise.resolve("synthetic-device") },
      CLIENT_IDENTITY,
      { timeoutMs: 1000 },
    );
    const holder = new SessionHolder();
    const events: string[] = [];
    let finishRevoke: () => void = () => undefined;
    const real = server.revoke.bind(server);
    jest.spyOn(server, "revoke").mockImplementation(async (session) => {
      events.push("revoke:start");
      await new Promise<void>((resolve) => {
        finishRevoke = resolve;
      });
      const result = await real(session);
      events.push("revoke:end");
      return result;
    });
    const jar = {
      clear: jest.fn(() => {
        events.push("clear");
        return Promise.resolve();
      }),
    };
    const service = new SessionService(server, holder, inMemoryRepo(server), {
      cookieJar: jar,
    });
    await service.signIn(good);
    const out = service.signOut();
    await new Promise((resolve) => setImmediate(resolve));
    expect(events).toEqual(["revoke:start"]);
    finishRevoke();
    await out;
    expect(events).toEqual(["revoke:start", "revoke:end", "clear"]);
  });

  it("clears it when nothing is held too (cookies outlive a session)", async () => {
    const { jar, service } = withJar(() => Promise.resolve());
    await service.signOut();
    expect(jar.clear).toHaveBeenCalledTimes(1);
  });

  it("a jar that fails does not stop the sign-out, and the next server starts clean", async () => {
    const { holder, jar, service } = withJar(() =>
      Promise.reject(new Error("synthetic")),
    );
    await service.signIn(good);
    await expect(service.signOut()).resolves.toBe("complete");
    expect(holder.current()).toBeNull();
    // A new sign-in after the sign-out is allowed, and signing out of it clears the jar again.
    await service.signIn(good);
    await service.signOut();
    expect(jar.clear).toHaveBeenCalledTimes(2);
  });

  it("a sign-in to an address with a scheme does not touch the jar: a proxy login may be needed to reach the server", async () => {
    const { jar, service } = withJar(() => Promise.resolve());
    await service.signIn(good);
    await service.signIn({ ...good, password: "wrong" }).catch(() => undefined);
    expect(jar.clear).not.toHaveBeenCalled();
  });

  it("without a jar, sign-out works as before", async () => {
    const { holder, service } = setup();
    await service.signIn(good);
    await service.signOut();
    expect(holder.current()).toBeNull();
  });
});

describe("the kept library snapshot on sign-out", () => {
  function withCache(clear: () => Promise<unknown>) {
    const fake = new FakeJellyfin();
    const server = new JellyfinMediaServer(
      fake,
      { deviceId: () => Promise.resolve("synthetic-device") },
      CLIENT_IDENTITY,
      { timeoutMs: 1000 },
    );
    const libraryCache = { clear: jest.fn(clear) };
    const service = new SessionService(
      server,
      new SessionHolder(),
      inMemoryRepo(server),
      { libraryCache },
    );
    return { libraryCache, service };
  }

  // Fire's AccountCache.forget deletes the signed-out account's library; Reset channels never reaches this (deviceLineups.ts).
  it("is deleted once per sign-out", async () => {
    const { libraryCache, service } = withCache(() => Promise.resolve(true));
    await service.signIn(good);
    expect(libraryCache.clear).not.toHaveBeenCalled();
    expect(await service.signOut()).toBe("complete");
    expect(libraryCache.clear).toHaveBeenCalledTimes(1);
  });

  it("a cache that cannot be cleared does not make the sign-out incomplete or reject", async () => {
    const { service } = withCache(() => Promise.reject(new Error("io")));
    await service.signIn(good);
    expect(await service.signOut()).toBe("complete");
  });
});

describe("probe (the server step's Test)", () => {
  it("names the server it reached and sends no credential", async () => {
    const { fake, holder, service } = setup();
    const outcome = await service.probe("https://media.example");
    expect(outcome).toEqual({
      ok: true,
      name: "Synthetic",
      version: "12.0.0",
      byFallback: false,
    });
    expect(holder.current()).toBeNull();
    // Only the credential-free probe went out: no sign-in, no Quick Connect.
    expect(fake.paths.every((p) => p === "/System/Info/Public")).toBe(true);
  });

  it("an https server needs no yes, and plain http to a public host asks for one for exactly that address", async () => {
    const { service } = setup();
    const secure = await service.probe("https://media.example");
    expect(secure.ok && secure.cleartext).toBeFalsy();
    const plain = await service.probe("http://media.example:8096");
    expect(plain.ok && plain.cleartext?.label).toBe(
      "http://media.example:8096",
    );
  });

  it("a server it cannot reach says why, as the client's error", async () => {
    const { service } = setup({ mode: "unreachable" });
    const outcome = await service.probe("https://media.example");
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error.kind).not.toBe("InvalidAddress");
  });
});
