import {
  AccessToken,
  clientIdentity,
  itemId,
  serverAddress,
  serverId,
  userId,
  type ServerAddress,
  type ServerResult,
  type Session,
} from "@stationbreak/core";

import {
  ApiClient,
  BYTES_TIMEOUT_MS,
  MAX_SEGMENT_BYTES,
  TOO_LARGE_CAUSE,
} from "../apiClient";
import {
  isUrlOnSessionOrigin,
  isUrlUnderItemVideos,
  withoutApiKey,
} from "../authorizedUrl";
import { createFetchTransport } from "../fetchTransport";
import { createProbe, PROBE_ENDPOINT } from "../probe";
import type { RawRequest, RawResponse, RawTransport } from "../rawTransport";

const SERVER_ID = "0123456789abcdef0123456789abcdef";
const TOKEN = "synthetic-token-0001";
const PLAIN = serverAddress("Http", "10.0.2.2", 18096);
const SECURE = serverAddress("Https", "media.example", 443);
const SUBPATH = serverAddress("Https", "media.example", 443, "/jf");

const BASE = "http://10.0.2.2:18096";
const ITEM = itemId("0123456789abcdef0123456789abcd01");
const OPTIONS = { item: ITEM };
const VIDEOS = `${BASE}/Videos/${ITEM.value}`;
const PATH = `/Videos/${ITEM.value}/a.mp4`;
const SEGMENT = `${VIDEOS}/hls1/main/0.mp4?runtimeTicks=0`;

const INFO = JSON.stringify({
  ServerName: "Synthetic",
  Version: "12.0.0",
  Id: SERVER_ID,
  ProductName: "Jellyfin Server",
  StartupWizardCompleted: true,
});

const BINARY = new Uint8Array([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28]);

class Recording implements RawTransport {
  readonly requests: RawRequest[] = [];
  answer: RawResponse = {
    kind: "response",
    status: 200,
    location: null,
    body: "",
    bytes: BINARY,
  };
  constructor(
    readonly refusesRedirects?: boolean,
    readonly redirectsStripAuthorizationAndAreReported?: boolean,
  ) {}
  send(request: RawRequest): Promise<RawResponse> {
    this.requests.push(request);
    const answer: RawResponse = request.url.endsWith(`/${PROBE_ENDPOINT}`)
      ? { kind: "response", status: 200, location: null, body: INFO }
      : this.answer;
    // An honest following transport says where the answer came from: the URL asked for.
    return Promise.resolve(
      answer.kind !== "failure" &&
        this.refusesRedirects !== true &&
        !("finalUrl" in answer)
        ? { ...answer, finalUrl: request.url }
        : answer,
    );
  }
  /** What was asked of the server for bytes, not the probe. */
  get sent(): RawRequest[] {
    return this.requests.filter((r) => !r.url.endsWith(`/${PROBE_ENDPOINT}`));
  }
}

function client(t: RawTransport): ApiClient {
  return new ApiClient(
    t,
    createProbe(t, 1000),
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
    1000,
  );
}

function session(address: ServerAddress = PLAIN): Session {
  return {
    userId: userId("user0001"),
    token: new AccessToken(TOKEN),
    server: { id: serverId(SERVER_ID), name: "Synthetic", version: "12.0.0" },
    address,
    // The cleartext step is the caller's: this is the confirmed throwaway server.
    acknowledgement: { address },
    isAdministrator: false,
  } as unknown as Session;
}

function kindOf(result: ServerResult<unknown>): string {
  return result.kind === "ok" ? "ok" : result.error.kind;
}

describe("sendAuthorizedBytes", () => {
  test("hands back the bytes untouched, with the token only in Authorization", async () => {
    const t = new Recording(undefined, true);
    const result = await client(t).sendAuthorizedBytes(
      session(),
      SEGMENT,
      OPTIONS,
    );

    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(Array.from(result.value)).toEqual(Array.from(BINARY));
    expect(t.sent).toHaveLength(1);
    const [request] = t.sent;
    expect(request.url).toBe(SEGMENT);
    expect(request.url).not.toContain(TOKEN);
    expect(request.method).toBe("GET");
    expect(request.as).toBe("bytes");
    expect(request.maxBodyBytes).toBe(MAX_SEGMENT_BYTES);
    expect(request.timeoutMs).toBe(BYTES_TIMEOUT_MS);
    expect(request.body).toBeNull();
    expect(request.headers.Authorization).toContain(TOKEN);
    expect(Object.keys(request.headers).sort()).toEqual([
      "Accept",
      "Authorization",
    ]);
    expect(JSON.stringify(request.headers)).not.toMatch(/api_key/i);
  });

  test("a caller's lower cap is passed on, a higher one is clamped", async () => {
    const t = new Recording(undefined, true);
    const api = client(t);
    await api.sendAuthorizedBytes(session(), SEGMENT, {
      ...OPTIONS,
      maxBytes: 1000,
    });
    await api.sendAuthorizedBytes(session(), SEGMENT, {
      ...OPTIONS,
      maxBytes: MAX_SEGMENT_BYTES * 10,
    });

    expect(t.sent.map((r) => r.maxBodyBytes)).toEqual([
      1000,
      MAX_SEGMENT_BYTES,
    ]);
  });

  test.each([
    ["another host", `http://192.0.2.3:18096${PATH}`],
    ["another port", `http://10.0.2.2:18097${PATH}`],
    ["no port", `http://10.0.2.2${PATH}`],
    ["a scheme upgrade", `https://10.0.2.2:18096${PATH}`],
    ["a longer host", `http://10.0.2.2:180960${PATH}`],
    ["userinfo", `http://10.0.2.2:18096@evil.example${PATH}`],
    ["userinfo after the origin", `http://x@10.0.2.2:18096${PATH}`],
    ["a relative reference", PATH],
    ["a protocol-relative one", `//evil.example${PATH}`],
    ["a path-less origin", BASE],
    ["a dot segment", `${VIDEOS}/../../Users/x`],
    ["an encoded dot segment", `${VIDEOS}/%2e%2e/%2e%2e/Users/x`],
    ["a path parameter", `${VIDEOS}/..;/..;/Users/x`],
    ["a path parameter, encoded", `${VIDEOS}/a%3Bb/x.mp4`],
    ["an encoded slash", `${BASE}/Videos%2f..%2fadmin`],
    ["a backslash", `${VIDEOS}\\..\\admin`],
    ["a fragment", `${BASE}${PATH}#x`],
    ["a space", `${VIDEOS}/a b.mp4`],
    ["a non-ASCII character", `${VIDEOS}/é.mp4`],
    ["another endpoint of the same server", `${BASE}/Users/Me`],
    [
      "another item's folder",
      `${BASE}/Videos/0123456789abcdef0123456789abcd02/a.mp4`,
    ],
    ["the item's id as a prefix only", `${BASE}/Videos/${ITEM.value}x/a.mp4`],
    ["the videos path of no item", `${BASE}/Videos/`],
    ["an empty url", ""],
  ])("refuses %s, sending nothing", async (_name, url) => {
    const t = new Recording(undefined, true);
    const result = await client(t).sendAuthorizedBytes(session(), url, OPTIONS);

    expect(kindOf(result)).toBe("InvalidAddress");
    expect(t.requests).toHaveLength(0);
  });

  test("a scheme downgrade from an https session is refused, sending nothing", async () => {
    const t = new Recording(undefined, true);
    const result = await client(t).sendAuthorizedBytes(
      session(SECURE),
      `http://media.example${PATH}`,
      OPTIONS,
    );

    expect(kindOf(result)).toBe("InvalidAddress");
    expect(t.requests).toHaveLength(0);
  });

  test("a session under a subpath may not leave it", async () => {
    const t = new Recording(undefined, true);
    const api = client(t);
    const on = await api.sendAuthorizedBytes(
      session(SUBPATH),
      `https://media.example/jf${PATH}`,
      OPTIONS,
    );
    const off = await api.sendAuthorizedBytes(
      session(SUBPATH),
      `https://media.example/other${PATH}`,
      OPTIONS,
    );
    const sibling = await api.sendAuthorizedBytes(
      session(SUBPATH),
      `https://media.example/jfx${PATH}`,
      OPTIONS,
    );

    expect(kindOf(on)).toBe("ok");
    expect(kindOf(off)).toBe("InvalidAddress");
    expect(kindOf(sibling)).toBe("InvalidAddress");
  });

  test("a redirect is not followed with the token, and the server is verified again next time", async () => {
    const t = new Recording(undefined, true);
    const api = client(t);
    t.answer = {
      kind: "response",
      status: 302,
      location: "http://evil.example/steal",
      body: "",
    };
    const first = await api.sendAuthorizedBytes(session(), SEGMENT, OPTIONS);

    expect(kindOf(first)).toBe("Redirected");
    // One request to the server; nothing was sent to the place it pointed at.
    expect(t.sent).toHaveLength(1);
    expect(t.requests.some((r) => r.url.includes("evil.example"))).toBe(false);

    t.answer = {
      kind: "response",
      status: 200,
      location: null,
      body: "",
      bytes: BINARY,
    };
    const probesBefore = t.requests.length - t.sent.length;
    await api.sendAuthorizedBytes(session(), SEGMENT, OPTIONS);
    const probesAfter = t.requests.length - t.sent.length;
    expect(probesAfter).toBe(probesBefore + 1);
  });

  test("an answer that ended elsewhere (reported as a redirect) is Redirected", async () => {
    const t = new Recording(undefined, true);
    t.answer = { kind: "response", status: 302, location: null, body: "" };
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT, OPTIONS)),
    ).toBe("Redirected");
  });

  test("an answer over its cap is refused", async () => {
    const t = new Recording(undefined, true);
    t.answer = { kind: "tooLarge", status: 200 };
    const result = await client(t).sendAuthorizedBytes(
      session(),
      SEGMENT,
      OPTIONS,
    );
    expect(kindOf(result)).toBe("ServerError");
    // The cause tells an over-cap answer apart from a 5xx, so a trace can say which.
    expect(result.kind === "failure" ? result.error.causes : null).toEqual([
      TOO_LARGE_CAUSE,
    ]);
  });

  test("bytes longer than the cap are refused even if the transport let them through", async () => {
    const t = new Recording(undefined, true);
    t.answer = {
      kind: "response",
      status: 200,
      location: null,
      body: "",
      bytes: new Uint8Array(11),
    };
    const result = await client(t).sendAuthorizedBytes(session(), SEGMENT, {
      ...OPTIONS,
      maxBytes: 10,
    });
    expect(kindOf(result)).toBe("ServerError");
    // The same cause as an answer refused before the read, so the player treats it the same way (a 413, not retried).
    expect(result.kind === "failure" ? result.error.causes : null).toEqual([
      TOO_LARGE_CAUSE,
    ]);
  });

  // Only a 5xx is a ServerError: the statuses the player's fail-fast leaves alone (408, 429) and the session's (401, 403) are
  // other kinds, so the 500 a ServerError is handed to the player as can never stand for one of them.
  test.each([
    [408, "Unknown"],
    [429, "Unknown"],
    [401, "SessionExpired"],
    [403, "HttpForbidden"],
    [500, "ServerError"],
    [503, "ServerError"],
  ] as const)("a %i answer is %s", async (status, kind) => {
    const t = new Recording(undefined, true);
    t.answer = { kind: "response", status, location: null, body: "" };
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT, OPTIONS)),
    ).toBe(kind);
  });

  test("a transport that answered with text, not bytes, is refused", async () => {
    const t = new Recording(undefined, true);
    t.answer = { kind: "response", status: 200, location: null, body: "text" };
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT, OPTIONS)),
    ).toBe("ServerError");
  });

  // React Native's fetch has no reader and often no Content-Length, so a 404, a 401, a 403 or a redirect can come back as
  // "too large". The status and the redirect checks still run on it: it is not a size problem, and a token call's refusal or
  // redirect must be seen (expiry, refusal, the binding forgotten).
  describe("an answer reported as too large still gets the status and redirect checks", () => {
    const probes = (t: Recording): number => t.requests.length - t.sent.length;

    test.each([
      [404, "NotFound"],
      [401, "SessionExpired"],
      [403, "HttpForbidden"],
    ] as const)("a %i is %s, not a size error", async (status, kind) => {
      const t = new Recording(undefined, true);
      t.answer = { kind: "tooLarge", status };
      const result = await client(t).sendAuthorizedBytes(
        session(),
        SEGMENT,
        OPTIONS,
      );
      expect(kindOf(result)).toBe(kind);
      expect(result.kind === "failure" ? result.error.causes : null).toEqual(
        [],
      );
    });

    test.each([301, 302, 303, 307, 308])(
      "a %i is Redirected, and the binding is forgotten",
      async (status) => {
        const t = new Recording(undefined, true);
        const api = client(t);
        t.answer = { kind: "tooLarge", status };
        expect(
          kindOf(await api.sendAuthorizedBytes(session(), SEGMENT, OPTIONS)),
        ).toBe("Redirected");
        t.answer = {
          kind: "response",
          status: 200,
          location: null,
          body: "",
          bytes: BINARY,
        };
        const before = probes(t);
        await api.sendAuthorizedBytes(session(), SEGMENT, OPTIONS);
        expect(probes(t)).toBe(before + 1);
      },
    );

    test("a 401 forgets the binding, as a 401 with a small body does", async () => {
      const t = new Recording(undefined, true);
      const api = client(t);
      t.answer = { kind: "tooLarge", status: 401 };
      await api.sendAuthorizedBytes(session(), SEGMENT, OPTIONS);
      t.answer = {
        kind: "response",
        status: 200,
        location: null,
        body: "",
        bytes: BINARY,
      };
      const before = probes(t);
      await api.sendAuthorizedBytes(session(), SEGMENT, OPTIONS);
      expect(probes(t)).toBe(before + 1);
    });

    test("a 200 that ended on another origin is Redirected, whatever its size", async () => {
      const t = new Recording(undefined, true);
      t.answer = {
        kind: "tooLarge",
        status: 200,
        finalUrl: "http://evil.example/Videos/x/a.mp4",
      };
      expect(
        kindOf(
          await client(t).sendAuthorizedBytes(session(), SEGMENT, OPTIONS),
        ),
      ).toBe("Redirected");
    });

    test("a 200 with no believable final URL is Redirected on a following transport, as any answer is", async () => {
      const t = new Recording(undefined, true);
      t.answer = { kind: "tooLarge", status: 200, finalUrl: null };
      expect(
        kindOf(
          await client(t).sendAuthorizedBytes(session(), SEGMENT, OPTIONS),
        ),
      ).toBe("Redirected");
    });

    test("a 200 or a 5xx past the cap stays a size error / server error, and only the 200 carries the cause", async () => {
      const t = new Recording(undefined, true);
      const api = client(t);
      t.answer = { kind: "tooLarge", status: 200 };
      const big = await api.sendAuthorizedBytes(session(), SEGMENT, OPTIONS);
      expect(big.kind === "failure" ? big.error.causes : null).toEqual([
        TOO_LARGE_CAUSE,
      ]);
      t.answer = { kind: "tooLarge", status: 500 };
      const broken = await api.sendAuthorizedBytes(session(), SEGMENT, OPTIONS);
      expect(kindOf(broken)).toBe("ServerError");
      expect(broken.kind === "failure" ? broken.error.causes : null).toEqual(
        [],
      );
    });
  });

  test("a 404 is NotFound and a 401 is SessionExpired", async () => {
    const t = new Recording(undefined, true);
    const api = client(t);
    t.answer = { kind: "response", status: 404, location: null, body: "" };
    expect(
      kindOf(await api.sendAuthorizedBytes(session(), SEGMENT, OPTIONS)),
    ).toBe("NotFound");
    t.answer = { kind: "response", status: 401, location: null, body: "" };
    expect(
      kindOf(await api.sendAuthorizedBytes(session(), SEGMENT, OPTIONS)),
    ).toBe("SessionExpired");
  });

  test("a transport that throws gives a fixed error with no detail", async () => {
    const t: RawTransport = {
      redirectsStripAuthorizationAndAreReported: true,
      send: (request: RawRequest) =>
        request.url.endsWith(`/${PROBE_ENDPOINT}`)
          ? Promise.resolve({
              kind: "response",
              status: 200,
              location: null,
              body: INFO,
            })
          : Promise.reject(new Error(`boom ${request.url}`)),
    };
    const result = await client(t).sendAuthorizedBytes(
      session(),
      SEGMENT,
      OPTIONS,
    );

    expect(result).toEqual({
      kind: "failure",
      error: { kind: "Unknown", causes: [] },
    });
  });

  test("the cleartext gate still applies: an unconfirmed public http address sends nothing", async () => {
    const t = new Recording(undefined, true);
    const open = serverAddress("Http", "media.example", 8096);
    const unconfirmed = { ...session(open), acknowledgement: null } as Session;
    const result = await client(t).sendAuthorizedBytes(
      unconfirmed,
      `http://media.example:8096${PATH}`,
      OPTIONS,
    );

    expect(kindOf(result)).toBe("CleartextNotConfirmed");
    expect(t.requests).toHaveLength(0);
  });
});

describe("a token in a URL", () => {
  test.each([
    ["api_key", "a=1&api_key=SECRET&b=2", "a=1&b=2"],
    ["ApiKey", "ApiKey=SECRET&a=1", "a=1"],
    ["API_KEY in capitals", "a=1&API_KEY=SECRET", "a=1"],
    ["an encoded name", "api%5Fkey=SECRET&a=1", "a=1"],
    ["a name that does not decode", "%zz=SECRET&a=1", "a=1"],
    ["a repeated key", "api_key=A&a=1&apikey=B", "a=1"],
    ["a key with no value", "api_key&a=1", "a=1"],
    ["nothing else", "api_key=SECRET", ""],
  ])("is removed before sending: %s", async (_name, query, kept) => {
    const t = new Recording(undefined, true);
    const result = await client(t).sendAuthorizedBytes(
      session(),
      `${VIDEOS}/hls1/main/0.mp4?${query}`,
      OPTIONS,
    );

    expect(kindOf(result)).toBe("ok");
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0].url).toBe(
      `${VIDEOS}/hls1/main/0.mp4${kept === "" ? "" : `?${kept}`}`,
    );
    expect(t.sent[0].url).not.toContain("SECRET");
    expect(t.sent[0].headers.Authorization).toContain(TOKEN);
  });

  test("withoutApiKey leaves a URL with no such parameter as it was", () => {
    expect(withoutApiKey(SEGMENT)).toBe(SEGMENT);
    expect(withoutApiKey(`${VIDEOS}/a.mp4`)).toBe(`${VIDEOS}/a.mp4`);
    expect(withoutApiKey(`${VIDEOS}/a.mp4?x=api_key`)).toBe(
      `${VIDEOS}/a.mp4?x=api_key`,
    );
  });
});

describe("release-build configuration", () => {
  // A release build's transport sets neither redirect flag (the app's `createAppTransport(fetch, false)`).
  test("a transport that neither refuses nor strips on redirects refuses the call, sending nothing", async () => {
    const calls: string[] = [];
    const fetchSpy = ((url: string) => {
      calls.push(url);
      return Promise.reject(new Error("must not be called"));
    }) as unknown as typeof fetch;
    const transport = createFetchTransport(fetchSpy, {});
    const result = await client(transport).sendAuthorizedBytes(
      session(),
      SEGMENT,
      OPTIONS,
    );

    expect(kindOf(result)).toBe("TransportUnsafe");
    expect(calls).toEqual([]);
  });

  test("a recording transport with neither flag is refused too", async () => {
    const t = new Recording(undefined, undefined);
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT, OPTIONS)),
    ).toBe("TransportUnsafe");
    expect(t.requests).toHaveLength(0);
  });

  test("a transport that refuses redirects carries it", async () => {
    const t = new Recording(true, undefined);
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT, OPTIONS)),
    ).toBe("ok");
  });
});

describe("isUrlOnSessionOrigin", () => {
  test("accepts only the address's own base with a path", () => {
    expect(isUrlOnSessionOrigin(PLAIN, SEGMENT)).toBe(true);
    expect(isUrlOnSessionOrigin(SECURE, "https://media.example/a/b?x=1")).toBe(
      true,
    );
    expect(isUrlOnSessionOrigin(SECURE, "https://media.example:443/a")).toBe(
      false,
    );
  });
});

describe("isUrlUnderItemVideos", () => {
  test("wants the item's own videos folder, in any case", () => {
    expect(isUrlUnderItemVideos(PLAIN, SEGMENT, ITEM)).toBe(true);
    expect(
      isUrlUnderItemVideos(
        PLAIN,
        `${BASE}/videos/${ITEM.value.toUpperCase()}/main.m3u8`,
        ITEM,
      ),
    ).toBe(true);
    expect(isUrlUnderItemVideos(PLAIN, `${BASE}/Users/Me`, ITEM)).toBe(false);
  });

  test("a URL a regex-based URL polyfill would read as the session's host is refused, and no URL is used to decide", () => {
    const Real = globalThis.URL;
    class Broken {
      constructor() {
        throw new Error("must not be used");
      }
    }
    (globalThis as { URL: unknown }).URL = Broken;
    try {
      for (const url of [
        `https://attacker.example/x@media.example/videos/${ITEM.value}/main.m3u8`,
        `https://attacker.example/a:443/media.example/videos/${ITEM.value}/main.m3u8`,
        `https://media.example@attacker.example/videos/${ITEM.value}/main.m3u8`,
        `https://media.example:443@attacker.example/videos/${ITEM.value}/main.m3u8`,
      ]) {
        expect(isUrlUnderItemVideos(SECURE, url, ITEM)).toBe(false);
      }
      expect(
        isUrlUnderItemVideos(
          SECURE,
          `https://media.example/videos/${ITEM.value}/main.m3u8`,
          ITEM,
        ),
      ).toBe(true);
      expect(withoutApiKey("https://media.example/a?api_key=x&b=1")).toBe(
        "https://media.example/a?b=1",
      );
    } finally {
      (globalThis as { URL: unknown }).URL = Real;
    }
  });
});

describe("sendAuthorizedBytes with a signal", () => {
  it("passes the signal to the transport, so a read in flight can be cut", async () => {
    const t = new Recording(undefined, true);
    const controller = new AbortController();
    const result = await client(t).sendAuthorizedBytes(session(), SEGMENT, {
      ...OPTIONS,
      signal: controller.signal,
    });
    expect(kindOf(result)).toBe("ok");
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0].signal).toBe(controller.signal);
  });

  it("sends nothing, not even the probe, when the signal is already aborted", async () => {
    const t = new Recording(undefined, true);
    const controller = new AbortController();
    controller.abort();
    const result = await client(t).sendAuthorizedBytes(session(), SEGMENT, {
      ...OPTIONS,
      signal: controller.signal,
    });
    expect(kindOf(result)).toBe("Timeout");
    expect(t.requests).toHaveLength(0);
  });

  it("sends nothing when the signal is aborted while the server is being bound (the probe)", async () => {
    const t = new Recording(undefined, true);
    const controller = new AbortController();
    const realSend = t.send.bind(t);
    t.send = (request) => {
      const answer = realSend(request);
      if (request.url.endsWith(`/${PROBE_ENDPOINT}`)) controller.abort();
      return answer;
    };
    const result = await client(t).sendAuthorizedBytes(session(), SEGMENT, {
      ...OPTIONS,
      signal: controller.signal,
    });
    expect(kindOf(result)).toBe("Timeout");
    expect(t.sent).toHaveLength(0);
  });

  it("sends nothing when the signal is aborted while the device id is read, just before the transport", async () => {
    const t = new Recording(undefined, true);
    const controller = new AbortController();
    const api = new ApiClient(
      t,
      createProbe(t, 1000),
      {
        deviceId: () => {
          controller.abort();
          return Promise.resolve("synthetic-device");
        },
      },
      clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
      1000,
    );
    const result = await api.sendAuthorizedBytes(session(), SEGMENT, {
      ...OPTIONS,
      signal: controller.signal,
    });
    expect(kindOf(result)).toBe("Timeout");
    expect(t.sent).toHaveLength(0);
  });
});
