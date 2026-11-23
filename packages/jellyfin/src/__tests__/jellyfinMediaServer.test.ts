import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  deviceCapabilities,
  itemId,
  mediaSourceId,
  playbackReport,
  playSessionId,
  SpkiPin,
  playbackRequest,
  signInRequest,
  storedSession,
  type Session,
  userId,
  type ServerAddress,
  cleartextAcknowledgement,
  type ServerResult,
} from "@stationbreak/core";

import { JellyfinMediaServer } from "../jellyfinMediaServer";
import { PROBE_ENDPOINT } from "../probe";
import type { RawRequest, RawResponse, RawTransport } from "../rawTransport";

const SERVER_ID = "0123456789abcdef0123456789abcdef";
const SYNTHETIC_TOKEN = "synthetic-token-0001";
const PROBE_URL = `https://media.example/${PROBE_ENDPOINT}`;
const ME_URL = "https://media.example/Users/Me";

function publicInfo(id: string = SERVER_ID): string {
  return JSON.stringify({
    ServerName: "Synthetic",
    Version: "12.0.0",
    Id: id,
    ProductName: "Jellyfin Server",
    StartupWizardCompleted: true,
  });
}

function reply(status: number, body = ""): RawResponse {
  return { kind: "response", status, location: null, body };
}

class Scripted implements RawTransport {
  refusesRedirects = true;
  redirectsStripAuthorizationAndAreReported = false;
  readonly requests: RawRequest[] = [];
  private readonly queues = new Map<string, RawResponse[]>();

  on(url: string, ...responses: RawResponse[]): void {
    this.queues.set(url, [...(this.queues.get(url) ?? []), ...responses]);
  }

  send(request: RawRequest): Promise<RawResponse> {
    this.requests.push(request);
    // An exact URL wins; otherwise the reply registered for the path alone answers whatever query was sent.
    const bare = request.url.split("?")[0];
    const next = (
      this.queues.get(request.url) ?? this.queues.get(bare)
    )?.shift();
    return Promise.resolve(next ?? { kind: "failure", why: "other" });
  }

  to(url: string): RawRequest[] {
    return this.requests.filter((r) => r.url === url);
  }
}

function kindOf(result: ServerResult<unknown>): string {
  return result.kind === "ok" ? "ok" : result.error.kind;
}

function caps() {
  return deviceCapabilities(
    new Set(["mp4"]),
    [],
    new Set(["aac"]),
    new Set<string>(),
    2,
    20_000_000,
  );
}

const report = () =>
  playbackReport(
    itemId(ITEM),
    mediaSourceId(SRC),
    playSessionId("play-1"),
    1_000n,
  );

const BASE = "https://media.example/";
const ITEM = "0123456789abcdef0123456789abcdef";
const SRC = "fedcba9876543210fedcba9876543210";
const IDS = { deviceId: () => Promise.resolve("synthetic-device") };
const IDENTITY = clientIdentity("StationBreak", "Synthetic TV", "1.0.0");

function secure(): ServerAddress {
  return serverAddress("Https", "media.example", 443);
}

function transport(refuses = true): Scripted {
  const t = new Scripted();
  t.refusesRedirects = refuses;
  return t;
}

async function signedIn(
  t: Scripted,
): Promise<{ server: JellyfinMediaServer; session: Session }> {
  const server = new JellyfinMediaServer(t, IDS, IDENTITY, { timeoutMs: 1000 });
  t.on(PROBE_URL, reply(200, publicInfo()));
  t.on(ME_URL, reply(200, JSON.stringify({ Id: "user0001", Policy: {} })));
  const resumed = await server.resume(
    storedSession(
      userId("user0001"),
      new AccessToken(SYNTHETIC_TOKEN),
      serverId(SERVER_ID),
      secure(),
      null,
    ),
  );
  if (resumed.kind !== "ok") throw new Error("setup");
  return { server, session: resumed.value };
}

const library = {
  id: itemId(ITEM).value,
  name: "Shows",
  kind: "TvShows",
} as unknown as Parameters<JellyfinMediaServer["items"]>[1];

function lastPath(t: Scripted): string {
  const url = t.requests.at(-1)?.url ?? "";
  return `${t.requests.at(-1)?.method ?? "?"} ${new URL(url).pathname}`;
}

describe("construction", () => {
  test("is built on a transport that has not been shown to refuse redirects, but a token call then fails unsent", async () => {
    const t = transport(false);
    const server = new JellyfinMediaServer(t, IDS, IDENTITY);
    t.on(PROBE_URL, reply(200, publicInfo()));
    const resumed = await server.resume(
      storedSession(
        userId("user0001"),
        new AccessToken(SYNTHETIC_TOKEN),
        serverId(SERVER_ID),
        secure(),
        null,
      ),
    );
    // The probe carries no secret and is not gated; the token call after it is.
    expect(kindOf(resumed)).toBe("TransportUnsafe");
    expect(t.requests.every((r) => r.url === PROBE_URL)).toBe(true);
  });

  test("allowSignInOverFollowingTransport is off by default and reaches both sign-ins when set", async () => {
    const off = transport(false);
    off.redirectsStripAuthorizationAndAreReported = true;
    const password = new TextEncoder().encode("synthetic-pass");
    const refused = await new JellyfinMediaServer(off, IDS, IDENTITY).signIn(
      signInRequest(secure(), "synthetic-user", password, null),
    );
    expect(kindOf(refused)).toBe("TransportUnsafe");
    expect(off.requests.length).toBe(0);

    const t = transport(false);
    t.redirectsStripAuthorizationAndAreReported = true;
    const server = new JellyfinMediaServer(t, IDS, IDENTITY, {
      allowSignInOverFollowingTransport: true,
    });
    t.on(PROBE_URL, reply(200, publicInfo()));
    await server.signIn(
      signInRequest(
        secure(),
        "synthetic-user",
        new TextEncoder().encode("synthetic-pass"),
        null,
      ),
    );
    expect(t.requests.length).toBeGreaterThan(0);
    t.on(`https://media.example/QuickConnect/Enabled`, reply(200, "false"));
    const states: string[] = [];
    for await (const state of server.quickConnect(secure())) {
      states.push(state.kind);
    }
    expect(states).toEqual(["Failed"]);
  });

  test("is built on one that has, and discover goes to the probe endpoint with no token", async () => {
    const t = transport();
    const server = new JellyfinMediaServer(t, IDS, IDENTITY, {
      timeoutMs: 1000,
    });
    t.on(PROBE_URL, reply(200, publicInfo()));
    const r = await server.discover("https://media.example");
    expect(kindOf(r)).toBe("ok");
    expect(JSON.stringify(t.requests.at(-1)?.headers)).not.toContain(
      SYNTHETIC_TOKEN,
    );
    expect(lastPath(t)).toBe(`GET /${PROBE_ENDPOINT}`);
  });

  test("connect probes the address it is given", async () => {
    const t = transport();
    const server = new JellyfinMediaServer(t, IDS, IDENTITY, {
      timeoutMs: 1000,
    });
    t.on(PROBE_URL, reply(200, publicInfo()));
    expect(kindOf(await server.connect(secure()))).toBe("ok");
    expect(lastPath(t)).toBe(`GET /${PROBE_ENDPOINT}`);
  });
});

describe("connect and cleartext", () => {
  test("cleartext to a public host needs the acknowledgement, and the one passed is honoured", async () => {
    const t = transport();
    const server = new JellyfinMediaServer(t, IDS, IDENTITY, {
      timeoutMs: 1000,
    });
    const http = serverAddress("Http", "media.example", 80);
    expect(kindOf(await server.connect(http))).toBe("CleartextNotConfirmed");
    expect(t.requests).toHaveLength(0);
    t.on(`http://media.example/${PROBE_ENDPOINT}`, reply(200, publicInfo()));
    expect(
      kindOf(await server.connect(http, cleartextAcknowledgement(http))),
    ).toBe("ok");
    expect(t.requests).toHaveLength(1);
  });
});

describe("trust", () => {
  const pin = new SpkiPin(new Uint8Array(32).fill(7));

  test("fails and sends nothing when the wiring has no TLS layer to pin with", async () => {
    const t = transport();
    const server = new JellyfinMediaServer(t, IDS, IDENTITY);
    expect(await server.trust("https://media.example", pin)).toEqual({
      kind: "failure",
      error: { kind: "Unknown", causes: [] },
    });
    expect(t.requests).toHaveLength(0);
  });

  test("hands over to the TLS layer the wiring supplies", async () => {
    const t = transport();
    const calls: string[] = [];
    const server = new JellyfinMediaServer(t, IDS, IDENTITY, {
      trust: (input) => {
        calls.push(input);
        return Promise.resolve({
          kind: "failure",
          error: { kind: "NotTls", causes: [] },
        } as ServerResult<never>);
      },
    });
    const r = await server.trust("https://media.example", pin);
    expect(calls).toEqual(["https://media.example"]);
    expect(kindOf(r)).toBe("NotTls");
  });
});

describe("every port method reaches its call", () => {
  test("session calls: resume, then each read and write goes to its endpoint", async () => {
    const t = transport();
    const { server, session } = await signedIn(t);
    const cases: [string, () => Promise<unknown>, string, string][] = [
      [
        "libraries",
        () => server.libraries(session),
        '{"Items":[]}',
        "GET /UserViews",
      ],
      [
        "existingLibraryIds",
        () => server.existingLibraryIds(session, new Set([itemId(ITEM)])),
        '{"Items":[]}',
        "GET /Items",
      ],
      [
        "items",
        () => server.items(session, library, 0, 10),
        '{"Items":[],"TotalRecordCount":0}',
        "GET /Items",
      ],
      [
        "libraryItems",
        () => server.libraryItems(session, library, 0, 10),
        '{"Items":[],"TotalRecordCount":0}',
        "GET /Items",
      ],
      [
        "libraryItemIds",
        () => server.libraryItemIds(session, library, 0, 10),
        '{"Items":[],"TotalRecordCount":0}',
        "GET /Items",
      ],
      [
        "librarySeries",
        () => server.librarySeries(session, library, 0, 10),
        '{"Items":[],"TotalRecordCount":0}',
        "GET /Items",
      ],
      [
        "librarySeriesIds",
        () => server.librarySeriesIds(session, library, 0, 10),
        '{"Items":[],"TotalRecordCount":0}',
        "GET /Items",
      ],
      [
        "seriesById",
        () => server.seriesById(session, itemId(ITEM)),
        '{"Id":"' + ITEM + '","Type":"Series"}',
        `GET /Items/${ITEM}`,
      ],
      [
        "collections",
        () => server.collections(session, 0, 10),
        '{"Items":[],"TotalRecordCount":0}',
        "GET /Items",
      ],
      [
        "collectionIds",
        () => server.collectionIds(session, 0, 10),
        '{"Items":[],"TotalRecordCount":0}',
        "GET /Items",
      ],
      [
        "collectionMembers",
        () => server.collectionMembers(session, itemId(ITEM), 0, 10),
        '{"Items":[],"TotalRecordCount":0}',
        "GET /Items",
      ],
      [
        "stopEncoding",
        () => server.stopEncoding(session, playSessionId("play-1")),
        "",
        "DELETE /Videos/ActiveEncodings",
      ],
      [
        "reportStart",
        () => server.reportStart(session, report()),
        "",
        "POST /Sessions/Playing",
      ],
      [
        "reportProgress",
        () => server.reportProgress(session, report()),
        "",
        "POST /Sessions/Playing/Progress",
      ],
      [
        "reportStopped",
        () => server.reportStopped(session, report(), true),
        "",
        "POST /Sessions/Playing/Stopped",
      ],
      [
        "userData",
        () => server.userData(session, itemId(ITEM)),
        "{}",
        `GET /UserItems/${ITEM}/UserData`,
      ],
      [
        "itemDetails",
        () => server.itemDetails(session, itemId(ITEM)),
        "{}",
        `GET /Items/${ITEM}`,
      ],
      [
        "markPlayed",
        () => server.markPlayed(session, itemId(ITEM)),
        "{}",
        `POST /UserPlayedItems/${ITEM}`,
      ],
    ];
    for (const [name, call, body, expected] of cases) {
      t.on(`${BASE}${expected.split(" ")[1].slice(1)}`, reply(200, body));
      const before = t.requests.length;
      const result = (await call()) as ServerResult<unknown>;
      expect([name, kindOf(result)]).toEqual([name, "ok"]);
      expect([name, t.requests.length]).toEqual([name, before + 1]);
      expect([name, lastPath(t)]).toEqual([name, expected]);
    }
  });

  test("the report-path calls hand the caller's abort signal on to the transport (#143)", async () => {
    const t = transport();
    const { server, session } = await signedIn(t);
    const calls: [string, string, (s: AbortSignal) => Promise<unknown>][] = [
      [
        "reportStart",
        "Sessions/Playing",
        (s) => server.reportStart(session, report(), s),
      ],
      [
        "reportProgress",
        "Sessions/Playing/Progress",
        (s) => server.reportProgress(session, report(), s),
      ],
      [
        "reportStopped",
        "Sessions/Playing/Stopped",
        (s) => server.reportStopped(session, report(), true, s),
      ],
      [
        "userData",
        `UserItems/${ITEM}/UserData`,
        (s) => server.userData(session, itemId(ITEM), s),
      ],
      [
        "markPlayed",
        `UserPlayedItems/${ITEM}`,
        (s) => server.markPlayed(session, itemId(ITEM), s),
      ],
    ];
    for (const [name, path, call] of calls) {
      t.on(`${BASE}${path}`, reply(200, "{}"));
      const signal = new AbortController().signal;
      await call(signal);
      expect([name, t.requests.at(-1)?.signal]).toEqual([name, signal]);
    }
  });

  test("the paging and changed-since arguments are passed on", async () => {
    const t = transport();
    const { server, session } = await signedIn(t);
    t.on(`${BASE}Items`, reply(200, '{"Items":[],"TotalRecordCount":3}'));
    await server.libraryItems(session, library, 0, 25, 5_000n);
    const q = new URL(t.requests.at(-1)?.url ?? BASE).searchParams;
    expect(q.get("limit")).toBe("25");
    expect(q.get("minDateLastSaved")).toBe("1970-01-01T00:00:05.000Z");
  });

  test("playbackInfo posts the profile and returns the sources", async () => {
    const t = transport();
    const { server, session } = await signedIn(t);
    t.on(
      `${BASE}Items/${ITEM}/PlaybackInfo`,
      reply(
        200,
        JSON.stringify({
          MediaSources: [{ Id: SRC, SupportsDirectPlay: true }],
          PlaySessionId: "play-1",
        }),
      ),
    );
    const r = await server.playbackInfo(
      session,
      itemId(ITEM),
      playbackRequest(caps(), 0n, null, null, false),
    );
    if (r.kind !== "ok") throw new Error(kindOf(r));
    expect(r.value.sources).toHaveLength(1);
    expect(lastPath(t)).toBe(`POST /Items/${ITEM}/PlaybackInfo`);
  });

  test("revoke signs the session out", async () => {
    const t = transport();
    const { server, session } = await signedIn(t);
    t.on(`${BASE}Sessions/Logout`, reply(204));
    const r = await server.revoke(session);
    expect(kindOf(r)).toBe("ok");
    expect(lastPath(t)).toBe("POST /Sessions/Logout");
  });
});

describe("forget (issue #60)", () => {
  test("forget drops the binding, so the next token call verifies the server again", async () => {
    const t = transport();
    const { server, session } = await signedIn(t);
    t.on(`${BASE}UserViews?userId=user0001`, reply(200, '{"Items":[]}'));
    const probes = () =>
      t.requests.filter((r) => new URL(r.url).pathname === `/${PROBE_ENDPOINT}`)
        .length;

    await server.libraries(session);
    const boundProbes = probes();
    server.forget(session);
    await server.libraries(session);
    expect(probes()).toBe(boundProbes + 1);
  });

  test("forget sends nothing", async () => {
    const t = transport();
    const { server, session } = await signedIn(t);
    const before = t.requests.length;
    server.forget(session);
    expect(t.requests.length).toBe(before);
  });
});

describe("arguments are passed on", () => {
  test("series and collections take the changed-since moment, and a stop carries its failed flag", async () => {
    const t = transport();
    const { server, session } = await signedIn(t);
    t.on(
      `${BASE}Items`,
      reply(200, '{"Items":[],"TotalRecordCount":0}'),
      reply(200, '{"Items":[],"TotalRecordCount":0}'),
    );
    await server.librarySeries(session, library, 0, 10, 7_000n);
    expect(
      new URL(t.requests.at(-1)?.url ?? BASE).searchParams.get(
        "minDateLastSaved",
      ),
    ).toBe("1970-01-01T00:00:07.000Z");
    await server.collections(session, 0, 10, 9_000n);
    expect(
      new URL(t.requests.at(-1)?.url ?? BASE).searchParams.get(
        "minDateLastSaved",
      ),
    ).toBe("1970-01-01T00:00:09.000Z");
    t.on(`${BASE}Sessions/Playing/Stopped`, reply(204), reply(204));
    await server.reportStopped(session, report(), true);
    expect(JSON.parse(t.requests.at(-1)?.body ?? "{}").Failed).toBe(true);
    await server.reportStopped(session, report());
    expect("Failed" in JSON.parse(t.requests.at(-1)?.body ?? "{}")).toBe(false);
  });
});

describe("quickConnect", () => {
  test("stopping it before it starts sends nothing", async () => {
    const t = transport();
    const server = new JellyfinMediaServer(t, IDS, IDENTITY, {
      timeoutMs: 1000,
    });
    const iterator = server.quickConnect(secure())[Symbol.asyncIterator]();
    await iterator.return?.();
    expect(t.requests).toHaveLength(0);
    expect((await iterator.next()).done).toBe(true);
  });
});

describe("a call is refused for an address it was not signed in to", () => {
  test("a session is never sent, with its token, to an address it was not signed in to", async () => {
    const t = transport();
    const { server, session } = await signedIn(t);
    const other = {
      ...session,
      address: serverAddress("Https", "other.example", 443),
    } as Session;
    const before = t.requests.length;
    const r = await server.libraries(other);
    expect(kindOf(r)).not.toBe("ok");
    // Whatever was sent to the other address was the credential-free probe: no token, no Authorization.
    for (const sent of t.requests.slice(before)) {
      expect(sent.method).toBe("GET");
      expect(new URL(sent.url).pathname).toBe(`/${PROBE_ENDPOINT}`);
      expect(Object.keys(sent.headers)).not.toContain("Authorization");
      expect(JSON.stringify(sent)).not.toContain(SYNTHETIC_TOKEN);
    }
  });
});
