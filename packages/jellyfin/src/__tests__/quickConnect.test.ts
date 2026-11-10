import {
  clientIdentity,
  serverAddress,
  type QuickConnectState,
  type ServerAddress,
} from "@stationbreak/core";

import { ApiClient } from "../apiClient";
import { Authenticator } from "../authenticator";
import { createProbe, PROBE_ENDPOINT } from "../probe";
import {
  runQuickConnect,
  type QuickConnectClock,
  type QuickConnectLimits,
} from "../quickConnect";
import type { RawRequest, RawResponse, RawTransport } from "../rawTransport";

const SERVER_ID = "0123456789abcdef0123456789abcdef";
const SECRET = "synthetic-secret-0001";
const BASE = "https://media.example";
const PROBE_URL = `${BASE}/${PROBE_ENDPOINT}`;
const ENABLED = `${BASE}/QuickConnect/Enabled`;
const INITIATE = `${BASE}/QuickConnect/Initiate`;
const POLL = `${BASE}/QuickConnect/Connect?secret=${SECRET}`;
const FINISH = `${BASE}/Users/AuthenticateWithQuickConnect`;
const LIMITS: QuickConnectLimits = { intervalMs: 10, totalMs: 30 };

const INFO = JSON.stringify({
  ServerName: "Synthetic",
  Version: "12.0.0",
  Id: SERVER_ID,
  ProductName: "Jellyfin Server",
  StartupWizardCompleted: true,
});
const INITIATED = JSON.stringify({ Secret: SECRET, Code: "123456" });
const AUTHED = JSON.stringify({
  User: { Id: "user0001", Policy: { IsAdministrator: false } },
  AccessToken: "synthetic-token-0001",
  ServerId: SERVER_ID,
});

function reply(status: number, body = ""): RawResponse {
  return { kind: "response", status, location: null, body };
}

class Scripted implements RawTransport {
  refusesRedirects = true;
  readonly requests: RawRequest[] = [];
  private readonly queues = new Map<string, RawResponse[]>();

  on(url: string, ...responses: RawResponse[]): void {
    this.queues.set(url, [...(this.queues.get(url) ?? []), ...responses]);
  }

  private readonly gates = new Map<string, Promise<void>>();

  /** Holds every answer for `url` until the returned function is called. */
  hold(url: string): () => void {
    let release: () => void = () => undefined;
    this.gates.set(url, new Promise<void>((resolve) => (release = resolve)));
    return release;
  }

  async send(request: RawRequest): Promise<RawResponse> {
    this.requests.push(request);
    const next = this.queues.get(request.url)?.shift();
    await this.gates.get(request.url);
    return next ?? { kind: "failure", why: "other" };
  }
}

/** A clock whose waits stay pending until the test lets them finish; they still end early on abort. */
class HeldClock implements QuickConnectClock {
  time = 0;
  waiting: (() => void) | null = null;
  now(): number {
    return this.time;
  }
  sleep(_ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      this.waiting = resolve;
      signal.addEventListener("abort", () => resolve());
    });
  }
  elapse(ms: number): void {
    this.time += ms;
    this.waiting?.();
  }
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5));

class FakeClock implements QuickConnectClock {
  time = 0;
  sleeps = 0;
  now(): number {
    return this.time;
  }
  sleep(ms: number): Promise<void> {
    this.sleeps++;
    this.time += ms;
    return Promise.resolve();
  }
}

function setup(t: Scripted): { auth: Authenticator; api: ApiClient } {
  const probe = createProbe(t, 1000);
  const api = new ApiClient(
    t,
    probe,
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
    1000,
  );
  return { auth: new Authenticator(probe, api), api };
}

async function states(
  t: Scripted,
  address: ServerAddress = serverAddress("Https", "media.example", 443),
  clock = new FakeClock(),
): Promise<QuickConnectState[]> {
  const { auth, api } = setup(t);
  const out: QuickConnectState[] = [];
  for await (const s of runQuickConnect(
    auth,
    api,
    address,
    null,
    LIMITS,
    clock,
  )) {
    out.push(s);
  }
  return out;
}

function kinds(list: readonly QuickConnectState[]): string[] {
  return list.map((s) =>
    s.kind === "Failed" ? `Failed:${s.error.kind}` : s.kind,
  );
}

function ready(t: Scripted): void {
  t.on(PROBE_URL, reply(200, INFO));
  t.on(ENABLED, reply(200, "true"));
  t.on(INITIATE, reply(200, INITIATED));
}

describe("quick connect", () => {
  test("code, waiting, then signed in; the secret is in no state", async () => {
    const t = new Scripted();
    ready(t);
    t.on(
      POLL,
      reply(200, '{"Authenticated":false}'),
      reply(200, '{"Authenticated":false}'),
      reply(200, '{"Authenticated":true}'),
    );
    t.on(FINISH, reply(200, AUTHED));
    const list = await states(t);
    expect(kinds(list)).toEqual(["CodeIssued", "Waiting", "SignedIn"]);
    expect(JSON.stringify(list)).not.toContain(SECRET);
    expect(list[0]).toEqual({ kind: "CodeIssued", code: "123456" });
    const finish = t.requests.find((r) => r.url === FINISH);
    expect(JSON.parse(finish?.body ?? "")).toEqual({ Secret: SECRET });
    expect(finish?.headers["Authorization"]).not.toContain("Token=");
  });

  test("Quick Connect switched off is QuickConnectDisabled", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, INFO));
    t.on(ENABLED, reply(200, "false"));
    expect(kinds(await states(t))).toEqual(["Failed:QuickConnectDisabled"]);
  });

  test.each([401, 403])(
    "a %i on initiate reads as disabled",
    async (status) => {
      const t = new Scripted();
      t.on(PROBE_URL, reply(200, INFO));
      t.on(ENABLED, reply(200, "true"));
      t.on(INITIATE, reply(status));
      expect(kinds(await states(t))).toEqual(["Failed:QuickConnectDisabled"]);
    },
  );

  test("the server forgetting the code is Expired, a refusal is Denied", async () => {
    const a = new Scripted();
    ready(a);
    a.on(POLL, reply(404));
    expect(kinds(await states(a))).toEqual(["CodeIssued", "Expired"]);
    const b = new Scripted();
    ready(b);
    b.on(POLL, reply(401));
    expect(kinds(await states(b))).toEqual(["CodeIssued", "Denied"]);
    const c = new Scripted();
    ready(c);
    c.on(POLL, reply(500));
    expect(kinds(await states(c))).toEqual([
      "CodeIssued",
      "Failed:ServerError",
    ]);
  });

  test("without approval it expires after the client limit, polling a fixed number of times", async () => {
    const t = new Scripted();
    ready(t);
    t.on(
      POLL,
      ...Array.from({ length: 10 }, () =>
        reply(200, '{"Authenticated":false}'),
      ),
    );
    const clock = new FakeClock();
    const list = await states(t, undefined, clock);
    expect(kinds(list)).toEqual(["CodeIssued", "Waiting", "Expired"]);
    expect(clock.sleeps).toBe(3);
    expect(t.requests.filter((r) => r.url === POLL).length).toBe(3);
  });

  test("cleartext that needs confirmation sends nothing", async () => {
    const t = new Scripted();
    const http = serverAddress("Http", "media.example", 80);
    expect(kinds(await states(t, http))).toEqual([
      "Failed:CleartextNotConfirmed",
    ]);
    expect(t.requests).toEqual([]);
  });

  test("a code that is not plain digits is refused", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, INFO));
    t.on(ENABLED, reply(200, "true"));
    t.on(
      INITIATE,
      reply(200, JSON.stringify({ Secret: SECRET, Code: "CALL 555-0100 NOW" })),
    );
    const list = await states(t);
    expect(kinds(list)).toEqual(["Failed:NotJellyfin"]);
    expect(JSON.stringify(list)).not.toContain("555");
  });

  test("a redirect while polling is Failed(Redirected)", async () => {
    const t = new Scripted();
    ready(t);
    t.on(POLL, {
      kind: "response",
      status: 307,
      location: "https://other.example/",
      body: "",
    });
    expect(kinds(await states(t))).toEqual(["CodeIssued", "Failed:Redirected"]);
  });

  test("a token for another server is ServerMismatch", async () => {
    const t = new Scripted();
    ready(t);
    t.on(POLL, reply(200, '{"Authenticated":true}'));
    t.on(
      FINISH,
      reply(200, AUTHED.replace(SERVER_ID, "fedcba9876543210fedcba9876543210")),
    );
    expect(kinds(await states(t))).toEqual([
      "CodeIssued",
      "Failed:ServerMismatch",
    ]);
  });

  test("stopping the iteration stops the flow and sends nothing more", async () => {
    const t = new Scripted();
    ready(t);
    t.on(POLL, reply(200, '{"Authenticated":true}'));
    t.on(FINISH, reply(200, AUTHED));
    const { auth, api } = setup(t);
    for await (const s of runQuickConnect(
      auth,
      api,
      serverAddress("Https", "media.example", 443),
      null,
      LIMITS,
      new FakeClock(),
    )) {
      if (s.kind === "CodeIssued") break;
    }
    expect(t.requests.some((r) => r.url === POLL)).toBe(false);
    expect(t.requests.some((r) => r.url === FINISH)).toBe(false);
  });

  test("stopping during a wait, after Waiting, sends no poll and no sign-in", async () => {
    const t = new Scripted();
    ready(t);
    t.on(
      POLL,
      reply(200, '{"Authenticated":false}'),
      reply(200, '{"Authenticated":true}'),
    );
    t.on(FINISH, reply(200, AUTHED));
    const { auth, api } = setup(t);
    const clock = new HeldClock();
    const it = runQuickConnect(
      auth,
      api,
      serverAddress("Https", "media.example", 443),
      null,
      LIMITS,
      clock,
    )[Symbol.asyncIterator]();
    expect((await it.next()).value).toEqual({
      kind: "CodeIssued",
      code: "123456",
    });
    const waiting = it.next();
    await tick();
    clock.elapse(10);
    expect((await waiting).value).toEqual({ kind: "Waiting" });
    const next = it.next(); // the flow is now waiting for the next poll
    await tick();
    const polls = t.requests.filter((r) => r.url === POLL).length;
    await it.return?.();
    clock.elapse(10);
    await tick();
    expect((await next).done).toBe(true);
    expect(t.requests.filter((r) => r.url === POLL).length).toBe(polls);
    expect(t.requests.some((r) => r.url === FINISH)).toBe(false);
  });

  test("stopping while a poll is in flight does not spend the secret, even if it was approved", async () => {
    const t = new Scripted();
    ready(t);
    t.on(POLL, reply(200, '{"Authenticated":true}'));
    t.on(FINISH, reply(200, AUTHED));
    const release = t.hold(POLL);
    const { auth, api } = setup(t);
    const clock = new HeldClock();
    const it = runQuickConnect(
      auth,
      api,
      serverAddress("Https", "media.example", 443),
      null,
      LIMITS,
      clock,
    )[Symbol.asyncIterator]();
    await it.next();
    const next = it.next();
    await tick();
    clock.elapse(10);
    await tick();
    expect(t.requests.some((r) => r.url === POLL)).toBe(true);
    await it.return?.();
    release();
    await tick();
    expect((await next).done).toBe(true);
    expect(t.requests.some((r) => r.url === FINISH)).toBe(false);
  });

  test("stopping while the sign-in is in flight revokes the session it creates", async () => {
    const t = new Scripted();
    ready(t);
    t.on(POLL, reply(200, '{"Authenticated":true}'));
    t.on(FINISH, reply(200, AUTHED));
    t.on(`${BASE}/Sessions/Logout`, reply(204));
    const release = t.hold(FINISH);
    const { auth, api } = setup(t);
    const clock = new HeldClock();
    const it = runQuickConnect(
      auth,
      api,
      serverAddress("Https", "media.example", 443),
      null,
      LIMITS,
      clock,
    )[Symbol.asyncIterator]();
    await it.next();
    const next = it.next();
    await tick();
    clock.elapse(10);
    await tick();
    expect(t.requests.some((r) => r.url === FINISH)).toBe(true);
    await it.return?.();
    release();
    await tick();
    expect((await next).done).toBe(true);
    const logout = t.requests.find((r) => r.url === `${BASE}/Sessions/Logout`);
    expect(logout).toBeDefined();
  });

  test("limits that are not finite and positive fall back to the defaults, never a tight loop", async () => {
    const bad: QuickConnectLimits[] = [
      { intervalMs: 0, totalMs: 30 },
      { intervalMs: 10, totalMs: Infinity },
      { intervalMs: NaN, totalMs: 30 },
      { intervalMs: -5, totalMs: 30 },
    ];
    for (const limits of bad) {
      const t = new Scripted();
      ready(t);
      t.on(
        POLL,
        ...Array.from({ length: 1000 }, () =>
          reply(200, '{"Authenticated":false}'),
        ),
      );
      const { auth, api } = setup(t);
      const clock = new FakeClock();
      const out: QuickConnectState[] = [];
      for await (const x of runQuickConnect(
        auth,
        api,
        serverAddress("Https", "media.example", 443),
        null,
        limits,
        clock,
      ))
        out.push(x);
      expect(kinds(out).at(-1)).toBe("Expired");
      expect(clock.sleeps).toBeLessThanOrEqual(60);
    }
  });

  test("stopping during the probe sends neither Enabled nor Initiate", async () => {
    const t = new Scripted();
    ready(t);
    const release = t.hold(PROBE_URL);
    const { auth, api } = setup(t);
    const it = runQuickConnect(
      auth,
      api,
      serverAddress("Https", "media.example", 443),
      null,
      LIMITS,
      new FakeClock(),
    )[Symbol.asyncIterator]();
    const next = it.next();
    await tick();
    await it.return?.();
    release();
    await tick();
    expect((await next).done).toBe(true);
    expect(
      t.requests.some((r) => r.url === ENABLED || r.url === INITIATE),
    ).toBe(false);
  });

  test("stopping during Enabled does not send Initiate", async () => {
    const t = new Scripted();
    ready(t);
    const release = t.hold(ENABLED);
    const { auth, api } = setup(t);
    const it = runQuickConnect(
      auth,
      api,
      serverAddress("Https", "media.example", 443),
      null,
      LIMITS,
      new FakeClock(),
    )[Symbol.asyncIterator]();
    const next = it.next();
    await tick();
    await it.return?.();
    release();
    await tick();
    expect((await next).done).toBe(true);
    expect(t.requests.some((r) => r.url === INITIATE)).toBe(false);
  });

  test("stopping during Initiate emits nothing and polls nothing", async () => {
    const t = new Scripted();
    ready(t);
    const release = t.hold(INITIATE);
    const { auth, api } = setup(t);
    const it = runQuickConnect(
      auth,
      api,
      serverAddress("Https", "media.example", 443),
      null,
      LIMITS,
      new FakeClock(),
    )[Symbol.asyncIterator]();
    const next = it.next();
    await tick();
    await it.return?.();
    release();
    await tick();
    expect((await next).done).toBe(true);
    expect(t.requests.some((r) => r.url === POLL)).toBe(false);
  });
});
