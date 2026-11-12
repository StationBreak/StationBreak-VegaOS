import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  userId,
  type ServerAddress,
  type ServerResult,
  type Session,
} from "@stationbreak/core";

import { ApiClient, BYTES_TIMEOUT_MS, MAX_SEGMENT_BYTES } from "../apiClient";
import { isUrlOnSessionOrigin } from "../authorizedUrl";
import { createFetchTransport } from "../fetchTransport";
import { createProbe, PROBE_ENDPOINT } from "../probe";
import type { RawRequest, RawResponse, RawTransport } from "../rawTransport";

const SERVER_ID = "0123456789abcdef0123456789abcdef";
const TOKEN = "synthetic-token-0001";
const PLAIN = serverAddress("Http", "10.0.2.2", 18096);
const SECURE = serverAddress("Https", "media.example", 443);
const SUBPATH = serverAddress("Https", "media.example", 443, "/jf");

const BASE = "http://10.0.2.2:18096";
const SEGMENT = `${BASE}/videos/item/hls1/main/0.mp4?runtimeTicks=0`;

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
    return Promise.resolve(
      request.url.endsWith(`/${PROBE_ENDPOINT}`)
        ? { kind: "response", status: 200, location: null, body: INFO }
        : this.answer,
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
    const result = await client(t).sendAuthorizedBytes(session(), SEGMENT);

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
    await api.sendAuthorizedBytes(session(), SEGMENT, 1000);
    await api.sendAuthorizedBytes(session(), SEGMENT, MAX_SEGMENT_BYTES * 10);

    expect(t.sent.map((r) => r.maxBodyBytes)).toEqual([
      1000,
      MAX_SEGMENT_BYTES,
    ]);
  });

  test.each([
    ["another host", "http://10.0.2.3:18096/videos/a.mp4"],
    ["another port", "http://10.0.2.2:18097/videos/a.mp4"],
    ["no port", "http://10.0.2.2/videos/a.mp4"],
    ["a scheme upgrade", "https://10.0.2.2:18096/videos/a.mp4"],
    ["a longer host", "http://10.0.2.2:180960/videos/a.mp4"],
    ["userinfo", "http://10.0.2.2:18096@evil.example/videos/a.mp4"],
    ["userinfo after the origin", "http://x@10.0.2.2:18096/videos/a.mp4"],
    ["a relative reference", "/videos/a.mp4"],
    ["a protocol-relative one", "//evil.example/videos/a.mp4"],
    ["a path-less origin", BASE],
    ["a dot segment", `${BASE}/videos/../admin`],
    ["an encoded dot segment", `${BASE}/videos/%2e%2e/admin`],
    ["an encoded slash", `${BASE}/videos%2f..%2fadmin`],
    ["a backslash", `${BASE}/videos\\..\\admin`],
    ["a fragment", `${BASE}/videos/a.mp4#x`],
    ["a space", `${BASE}/videos/a b.mp4`],
    ["a non-ASCII character", `${BASE}/videos/é.mp4`],
    ["an empty url", ""],
  ])("refuses %s, sending nothing", async (_name, url) => {
    const t = new Recording(undefined, true);
    const result = await client(t).sendAuthorizedBytes(session(), url);

    expect(kindOf(result)).toBe("InvalidAddress");
    expect(t.requests).toHaveLength(0);
  });

  test("a scheme downgrade from an https session is refused, sending nothing", async () => {
    const t = new Recording(undefined, true);
    const result = await client(t).sendAuthorizedBytes(
      session(SECURE),
      "http://media.example/videos/a.mp4",
    );

    expect(kindOf(result)).toBe("InvalidAddress");
    expect(t.requests).toHaveLength(0);
  });

  test("a session under a subpath may not leave it", async () => {
    const t = new Recording(undefined, true);
    const api = client(t);
    const on = await api.sendAuthorizedBytes(
      session(SUBPATH),
      "https://media.example/jf/videos/a.mp4",
    );
    const off = await api.sendAuthorizedBytes(
      session(SUBPATH),
      "https://media.example/other/videos/a.mp4",
    );
    const sibling = await api.sendAuthorizedBytes(
      session(SUBPATH),
      "https://media.example/jfx/videos/a.mp4",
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
    const first = await api.sendAuthorizedBytes(session(), SEGMENT);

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
    await api.sendAuthorizedBytes(session(), SEGMENT);
    const probesAfter = t.requests.length - t.sent.length;
    expect(probesAfter).toBe(probesBefore + 1);
  });

  test("an answer that ended elsewhere (reported as a redirect) is Redirected", async () => {
    const t = new Recording(undefined, true);
    t.answer = { kind: "response", status: 302, location: null, body: "" };
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT)),
    ).toBe("Redirected");
  });

  test("an answer over its cap is refused", async () => {
    const t = new Recording(undefined, true);
    t.answer = { kind: "tooLarge", status: 200 };
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT)),
    ).toBe("ServerError");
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
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT, 10)),
    ).toBe("ServerError");
  });

  test("a transport that answered with text, not bytes, is refused", async () => {
    const t = new Recording(undefined, true);
    t.answer = { kind: "response", status: 200, location: null, body: "text" };
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT)),
    ).toBe("ServerError");
  });

  test("a 404 is NotFound and a 401 is SessionExpired", async () => {
    const t = new Recording(undefined, true);
    const api = client(t);
    t.answer = { kind: "response", status: 404, location: null, body: "" };
    expect(kindOf(await api.sendAuthorizedBytes(session(), SEGMENT))).toBe(
      "NotFound",
    );
    t.answer = { kind: "response", status: 401, location: null, body: "" };
    expect(kindOf(await api.sendAuthorizedBytes(session(), SEGMENT))).toBe(
      "SessionExpired",
    );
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
    const result = await client(t).sendAuthorizedBytes(session(), SEGMENT);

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
      "http://media.example:8096/videos/a.mp4",
    );

    expect(kindOf(result)).toBe("CleartextNotConfirmed");
    expect(t.requests).toHaveLength(0);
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
    );

    expect(kindOf(result)).toBe("TransportUnsafe");
    expect(calls).toEqual([]);
  });

  test("a recording transport with neither flag is refused too", async () => {
    const t = new Recording(undefined, undefined);
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT)),
    ).toBe("TransportUnsafe");
    expect(t.requests).toHaveLength(0);
  });

  test("a transport that refuses redirects carries it", async () => {
    const t = new Recording(true, undefined);
    expect(
      kindOf(await client(t).sendAuthorizedBytes(session(), SEGMENT)),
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
