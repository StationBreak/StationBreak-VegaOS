import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  itemId,
  mediaSourceId,
  playbackReport,
  playSessionId,
  storedSession,
  type Session,
  userId,
  type ServerAddress,
  type ServerResult,
} from "@stationbreak/core";

import { ApiClient } from "../apiClient";
import { Authenticator } from "../authenticator";
import { MediaCalls } from "../mediaCalls";
import { reportBody } from "../reportWire";
import { createProbe, PROBE_ENDPOINT } from "../probe";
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

function secure(): ServerAddress {
  return serverAddress("Https", "media.example", 443);
}

async function signedIn(
  t: Scripted,
): Promise<{ media: MediaCalls; session: Session }> {
  const probe = createProbe(t, 1000);
  const api = new ApiClient(
    t,
    probe,
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
    1000,
  );
  t.on(PROBE_URL, reply(200, publicInfo()));
  t.on(ME_URL, reply(200, JSON.stringify({ Id: "user0001", Policy: {} })));
  const resumed = await new Authenticator(probe, api).resume(
    storedSession(
      userId("user0001"),
      new AccessToken(SYNTHETIC_TOKEN),
      serverId(SERVER_ID),
      secure(),
      null,
    ),
  );
  if (resumed.kind !== "ok") throw new Error("setup");
  return { media: new MediaCalls(api), session: resumed.value };
}

function kindOf(result: ServerResult<unknown>): string {
  return result.kind === "ok" ? "ok" : result.error.kind;
}

const ITEM = "0123456789abcdef0123456789abcdef";
const SRC = "fedcba9876543210fedcba9876543210";
const BASE = "https://media.example/";

const report = () =>
  playbackReport(
    itemId(ITEM),
    mediaSourceId(SRC),
    playSessionId("play-session-0001"),
    90_000n,
    true,
    "DirectPlay",
    false,
  );

function sentBody(t: Scripted): Record<string, unknown> {
  const body = t.requests.at(-1)?.body;
  return JSON.parse(body ?? "{}") as Record<string, unknown>;
}

describe("reports", () => {
  test("start and progress post the full body to their paths", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Sessions/Playing`, reply(204));
    t.on(`${BASE}Sessions/Playing/Progress`, reply(204));
    expect(kindOf(await media.reportStart(session, report()))).toBe("ok");
    expect(t.requests.at(-1)?.method).toBe("POST");
    expect(t.requests.at(-1)?.url).toBe(`${BASE}Sessions/Playing`);
    expect(Object.keys(sentBody(t))).toEqual([
      "ItemId",
      "MediaSourceId",
      "PositionTicks",
      "PlaySessionId",
      "IsPaused",
      "PlayMethod",
      "CanSeek",
    ]);
    expect(sentBody(t)).toEqual({
      ItemId: ITEM,
      MediaSourceId: SRC,
      PositionTicks: 900_000_000,
      PlaySessionId: "play-session-0001",
      IsPaused: true,
      PlayMethod: "DirectPlay",
      CanSeek: false,
    });
    expect(kindOf(await media.reportProgress(session, report()))).toBe("ok");
    expect(t.requests.at(-1)?.url).toBe(`${BASE}Sessions/Playing/Progress`);
    expect(sentBody(t).IsPaused).toBe(true);
    expect(sentBody(t).PlayMethod).toBe("DirectPlay");
    expect(sentBody(t).CanSeek).toBe(false);
  });

  test("stopped leaves out the paused facts, and sends Failed only when true", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Sessions/Playing/Stopped`, reply(204), reply(204));
    await media.reportStopped(session, report());
    expect(t.requests.at(-1)?.url).toBe(`${BASE}Sessions/Playing/Stopped`);
    expect(Object.keys(sentBody(t))).toEqual([
      "ItemId",
      "MediaSourceId",
      "PositionTicks",
      "PlaySessionId",
    ]);
    await media.reportStopped(session, report(), true);
    expect(sentBody(t).Failed).toBe(true);
    expect("IsPaused" in sentBody(t)).toBe(false);
  });

  test("a null session and a null play method are left out", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Sessions/Playing`, reply(204));
    await media.reportStart(
      session,
      playbackReport(itemId(ITEM), mediaSourceId(SRC), null, 0n),
    );
    expect(Object.keys(sentBody(t))).toEqual([
      "ItemId",
      "MediaSourceId",
      "PositionTicks",
      "IsPaused",
      "CanSeek",
    ]);
    expect(sentBody(t).PositionTicks).toBe(0);
  });

  test("a negative position is the start, and the body carries no token", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Sessions/Playing/Progress`, reply(204));
    await media.reportProgress(
      session,
      playbackReport(itemId(ITEM), mediaSourceId(SRC), null, -5n),
    );
    expect(sentBody(t).PositionTicks).toBe(0);
    expect(t.requests.at(-1)?.body).not.toContain(SYNTHETIC_TOKEN);
  });

  test("a 401 is SessionExpired", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Sessions/Playing`, reply(401));
    expect(kindOf(await media.reportStart(session, report()))).toBe(
      "SessionExpired",
    );
  });

  test("a 500 is a server error", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Sessions/Playing`, reply(500));
    expect(kindOf(await media.reportStart(session, report()))).toBe(
      "ServerError",
    );
  });
});

describe("userData", () => {
  test("reads the resume position and the played flag", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}UserItems/${ITEM}/UserData`,
      reply(
        200,
        JSON.stringify({ PlaybackPositionTicks: 90_000_000, Played: true }),
      ),
      reply(200, "{}"),
    );
    const r = await media.userData(session, itemId(ITEM));
    expect(r).toEqual({
      kind: "ok",
      value: { position: 9_000n, played: true },
    });
    expect(t.requests.at(-1)?.method).toBe("GET");
    const none = await media.userData(session, itemId(ITEM));
    expect(none).toEqual({
      kind: "ok",
      value: { position: 0n, played: false },
    });
  });

  test.each([
    ["not JSON", "{"],
    ["an array", "[]"],
    ["string ticks", '{"PlaybackPositionTicks":"5"}'],
    ["null ticks", '{"PlaybackPositionTicks":null}'],
    ["fractional ticks", '{"PlaybackPositionTicks":1.5}'],
    ["a numeric Played", '{"Played":1}'],
    ["a null Played", '{"Played":null}'],
  ])("%s fails as NotJellyfin", async (_name, text) => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}UserItems/${ITEM}/UserData`, reply(200, text));
    expect(await media.userData(session, itemId(ITEM))).toEqual({
      kind: "failure",
      error: { kind: "NotJellyfin", causes: [] },
    });
  });

  test("a negative position reads as the start; one past 2^53 ticks fails the answer", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(
      `${BASE}UserItems/${ITEM}/UserData`,
      reply(200, '{"PlaybackPositionTicks":-5,"Played":true}'),
      reply(200, '{"PlaybackPositionTicks":1e30,"Played":true}'),
    );
    expect(await media.userData(session, itemId(ITEM))).toEqual({
      kind: "ok",
      value: { position: 0n, played: true },
    });
    expect(await media.userData(session, itemId(ITEM))).toEqual({
      kind: "failure",
      error: { kind: "NotJellyfin", causes: [] },
    });
  });
});

describe("hand-built reports", () => {
  test("a report that skipped its factories is refused before any request", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    const before = t.requests.length;
    const good = report();
    const forged = [
      { ...good, itemId: { value: 'a"b' } },
      { ...good, sourceId: { value: "" } },
      { ...good, playSessionId: { value: "a b" } as never },
      { ...good, playMethod: "Teleport" as never },
    ];
    for (const bad of forged) {
      expect(() => reportBody(bad as typeof good, true, false)).toThrow();
    }
    expect(t.requests.length).toBe(before);
    expect(media).toBeDefined();
    expect(session).toBeDefined();
  });
});

describe("ids in paths", () => {
  test("an item spelled with hyphens or braces is asked for by its plain id", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}UserItems/${ITEM}/UserData`, reply(200, "{}"));
    t.on(`${BASE}UserPlayedItems/${ITEM}`, reply(200, "{}"));
    const dashed = itemId("01234567-89ab-cdef-0123-456789abcdef");
    expect(kindOf(await media.userData(session, dashed))).toBe("ok");
    expect(t.requests.at(-1)?.url).toBe(`${BASE}UserItems/${ITEM}/UserData`);
    expect(kindOf(await media.markPlayed(session, dashed))).toBe("ok");
    expect(t.requests.at(-1)?.url).toBe(`${BASE}UserPlayedItems/${ITEM}`);
  });
});

describe("userData failures", () => {
  test("a 404 is NotFound and a 500 a server error, not an empty state", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}UserItems/${ITEM}/UserData`, reply(404), reply(500));
    expect(kindOf(await media.userData(session, itemId(ITEM)))).toBe(
      "NotFound",
    );
    expect(kindOf(await media.userData(session, itemId(ITEM)))).toBe(
      "ServerError",
    );
  });
});

describe("markPlayed", () => {
  test("posts to the item's UserPlayedItems", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}UserPlayedItems/${ITEM}`, reply(200, "{}"));
    expect(kindOf(await media.markPlayed(session, itemId(ITEM)))).toBe("ok");
    expect(t.requests.at(-1)?.method).toBe("POST");
    expect(t.requests.at(-1)?.url).toBe(`${BASE}UserPlayedItems/${ITEM}`);
  });

  test("a 404 is NotFound and a 401 is SessionExpired", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}UserPlayedItems/${ITEM}`, reply(404), reply(401));
    expect(kindOf(await media.markPlayed(session, itemId(ITEM)))).toBe(
      "NotFound",
    );
    expect(kindOf(await media.markPlayed(session, itemId(ITEM)))).toBe(
      "SessionExpired",
    );
  });

  test("an item that is not an id is rejected before any request, for markPlayed and userData", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    const before = t.requests.length;
    await expect(
      media.markPlayed(session, itemId("not-an-id")),
    ).rejects.toThrow(RangeError);
    await expect(media.userData(session, itemId("not-an-id"))).rejects.toThrow(
      RangeError,
    );
    expect(t.requests.length).toBe(before);
  });
});

// The reporter gives up on a call that takes too long (#143): the caller's AbortSignal reaches the transport for every
// call it can be given to, and a call already given up on sends nothing at all, not even the binding probe.
describe("an abort signal from the caller", () => {
  const USER_DATA_URL = `${BASE}UserItems/${ITEM}/UserData`;
  const PLAYED_URL = `${BASE}UserPlayedItems/${ITEM}`;

  test("every report-path call hands it to the transport", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Sessions/Playing`, reply(204));
    t.on(`${BASE}Sessions/Playing/Progress`, reply(204));
    t.on(`${BASE}Sessions/Playing/Stopped`, reply(204));
    t.on(USER_DATA_URL, reply(200, JSON.stringify({})));
    t.on(PLAYED_URL, reply(200));
    const calls: [string, (signal: AbortSignal) => Promise<unknown>][] = [
      ["reportStart", (s) => media.reportStart(session, report(), s)],
      ["reportProgress", (s) => media.reportProgress(session, report(), s)],
      [
        "reportStopped",
        (s) => media.reportStopped(session, report(), false, s),
      ],
      ["userData", (s) => media.userData(session, itemId(ITEM), s)],
      ["markPlayed", (s) => media.markPlayed(session, itemId(ITEM), s)],
    ];
    for (const [name, call] of calls) {
      const signal = new AbortController().signal;
      await call(signal);
      expect([name, t.requests.at(-1)?.signal]).toEqual([name, signal]);
    }
  });

  test("a call given no signal sends none", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.on(`${BASE}Sessions/Playing`, reply(204));
    await media.reportStart(session, report());
    expect(t.requests.at(-1)?.signal).toBeUndefined();
  });

  test("a call already given up on sends nothing, not even the binding probe, and ends as a timeout", async () => {
    const t = new Scripted();
    const { session } = await signedIn(t);
    // A client that has not bound this session yet: it would probe the server before sending.
    const fresh = new MediaCalls(
      new ApiClient(
        t,
        createProbe(t, 1000),
        { deviceId: () => Promise.resolve("synthetic-device") },
        clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
        1000,
      ),
    );
    const before = t.requests.length;
    const gone = new AbortController();
    gone.abort();
    const calls: (() => Promise<ServerResult<unknown>>)[] = [
      () => fresh.reportStart(session, report(), gone.signal),
      () => fresh.reportProgress(session, report(), gone.signal),
      () => fresh.reportStopped(session, report(), true, gone.signal),
      () => fresh.userData(session, itemId(ITEM), gone.signal),
      () => fresh.markPlayed(session, itemId(ITEM), gone.signal),
    ];
    for (const call of calls) {
      expect(kindOf(await call())).toBe("Timeout");
    }
    expect(t.requests.length).toBe(before);
  });

  // The transport-safety check runs first on purpose, so it still wins over a signal that is already aborted (#191).
  test("a call already given up on, over a transport that is not safe, ends as TransportUnsafe, not as a timeout", async () => {
    const t = new Scripted();
    const { media, session } = await signedIn(t);
    t.refusesRedirects = false;
    const before = t.requests.length;
    const gone = new AbortController();
    gone.abort();
    expect(
      kindOf(await media.reportStart(session, report(), gone.signal)),
    ).toBe("TransportUnsafe");
    expect(t.requests.length).toBe(before);
  });

  test("a call given up on DURING the binding probe sends nothing after it, even over a transport that ignores the signal", async () => {
    const gone = new AbortController();
    // A transport that never looks at `signal` (RawTransport is an open interface) and aborts the call while the probe is
    // in flight.
    class AbortsDuringProbe extends Scripted {
      armed = false;

      override send(request: RawRequest): Promise<RawResponse> {
        if (request.url === PROBE_URL && this.armed) gone.abort();
        return super.send(request);
      }
    }
    const t = new AbortsDuringProbe();
    const { session } = await signedIn(t);
    const fresh = new MediaCalls(
      new ApiClient(
        t,
        createProbe(t, 1000),
        { deviceId: () => Promise.resolve("synthetic-device") },
        clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
        1000,
      ),
    );
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(`${BASE}Sessions/Playing`, reply(204));
    t.armed = true;
    const before = t.requests.length;
    expect(
      kindOf(await fresh.reportStart(session, report(), gone.signal)),
    ).toBe("Timeout");
    // The probe went out (it was already running when the call was given up on); the token-bearing POST did not.
    expect(t.requests.slice(before).map((r) => r.url)).toEqual([PROBE_URL]);
  });
});
