import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  signInRequest,
  storedSession,
  userId,
  type ServerAddress,
  type ServerResult,
  type Session,
} from "@stationbreak/core";

import {
  ApiClient,
  deleteEndpoint,
  getEndpoint,
  passwordSignInEndpoint,
  postEndpoint,
  quickConnectSignInEndpoint,
  type ApiClientOptions,
  type Endpoint,
} from "../apiClient";
import { Authenticator } from "../authenticator";
import { createProbe, PROBE_ENDPOINT } from "../probe";
import { runQuickConnect, type QuickConnectClock } from "../quickConnect";
import type { RawRequest, RawResponse, RawTransport } from "../rawTransport";

const SERVER_ID = "0123456789abcdef0123456789abcdef";
const TOKEN = "synthetic-token-0001";
const SECURE = serverAddress("Https", "media.example", 443);
const PLAIN = serverAddress("Http", "media.example", 8096);

const INFO = JSON.stringify({
  ServerName: "Synthetic",
  Version: "12.0.0",
  Id: SERVER_ID,
  ProductName: "Jellyfin Server",
  StartupWizardCompleted: true,
});

function reply(status: number, body = ""): RawResponse {
  return { kind: "response", status, location: null, body };
}

/** Answers every request with `answer` (the public info for the probe) and records what it saw. */
class Recording implements RawTransport {
  readonly requests: RawRequest[] = [];
  answer: RawResponse = reply(200, "{}");
  constructor(
    readonly refusesRedirects?: boolean,
    readonly redirectsStripAuthorizationAndAreReported?: boolean,
  ) {}
  send(request: RawRequest): Promise<RawResponse> {
    this.requests.push(request);
    return Promise.resolve(
      request.url.endsWith(`/${PROBE_ENDPOINT}`)
        ? reply(200, INFO)
        : this.answer,
    );
  }
}

const FLAGS: readonly [string, boolean | undefined, boolean | undefined][] = [
  ["neither", undefined, undefined],
  ["refuses", true, undefined],
  ["strips", undefined, true],
  ["both", true, true],
];

function client(
  t: RawTransport,
  options?: ApiClientOptions,
): { api: ApiClient; auth: Authenticator } {
  const probe = createProbe(t, 1000);
  const api = new ApiClient(
    t,
    probe,
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
    1000,
    options,
  );
  return { api, auth: new Authenticator(probe, api) };
}

function session(address: ServerAddress = SECURE): Session {
  return {
    userId: userId("user0001"),
    token: new AccessToken(TOKEN),
    server: { id: serverId(SERVER_ID), name: "Synthetic", version: "12.0.0" },
    address,
    acknowledgement: null,
    isAdministrator: false,
  } as unknown as Session;
}

function kindOf(result: ServerResult<unknown>): string {
  return result.kind === "ok" ? "ok" : result.error.kind;
}

async function run(
  api: ApiClient,
  endpoint: Endpoint,
  address: ServerAddress = SECURE,
): Promise<string> {
  return kindOf(await api.sendUnbound(address, endpoint));
}

const NONE = getEndpoint("QuickConnect/Enabled", [], "none");
const AUTH_HEADER = getEndpoint("Users/Me");
const QUERY = getEndpoint("QuickConnect/Connect", [["secret", "s"]], "query");

describe("per-call transport gating", () => {
  test.each(FLAGS)(
    "none, authHeader and query need refuse or strip (%s)",
    async (_name, refuses, strips) => {
      const allowed = refuses === true || strips === true;
      for (const endpoint of [NONE, AUTH_HEADER, QUERY, postEndpoint("x")]) {
        const t = new Recording(refuses, strips);
        const { api } = client(t);
        const kind = await run(api, endpoint);
        expect(kind === "TransportUnsafe").toBe(!allowed);
        if (!allowed) expect(t.requests.length).toBe(0);
      }
      const t = new Recording(refuses, strips);
      const { api } = client(t);
      expect(await run(api, deleteEndpoint("x"))).toBe(
        allowed ? "ok" : "TransportUnsafe",
      );
    },
  );

  test.each(FLAGS)(
    "password sign-in needs refuse, with or without the option (%s)",
    async (_name, refuses, strips) => {
      for (const option of [false, true]) {
        const t = new Recording(refuses, strips);
        const { api } = client(t, { allowBodySecretOverHttpsOnly: option });
        const kind = await run(api, passwordSignInEndpoint("{}"));
        expect(kind === "TransportUnsafe").toBe(refuses !== true);
        if (refuses !== true) expect(t.requests.length).toBe(0);
      }
    },
  );

  test.each(FLAGS)(
    "Quick Connect sign-in needs refuse, or the option and https (%s)",
    async (_name, refuses, strips) => {
      for (const option of [false, true]) {
        for (const address of [SECURE, PLAIN]) {
          const t = new Recording(refuses, strips);
          const { api } = client(t, { allowBodySecretOverHttpsOnly: option });
          const kind = await run(
            api,
            quickConnectSignInEndpoint("{}"),
            address,
          );
          const allowed =
            refuses === true ||
            (option && address.scheme === "Https" && strips === true);
          expect(kind === "TransportUnsafe").toBe(!allowed);
          expect(t.requests.length).toBe(allowed ? 1 : 0);
        }
      }
    },
  );

  test("the option is off by default", async () => {
    const t = new Recording(undefined, true);
    const { api } = client(t);
    expect(await run(api, quickConnectSignInEndpoint("{}"))).toBe(
      "TransportUnsafe",
    );
  });

  test("a sign-in path built by hand, in any case or under a prefix, is held to the strictest rule", async () => {
    const t = new Recording(undefined, true);
    const { api } = client(t, { allowBodySecretOverHttpsOnly: true });
    const paths = [
      "Users/AuthenticateByName",
      "users/authenticatebyname",
      "USERS/AUTHENTICATEWITHQUICKCONNECT",
      "jf/Users/authenticateByName",
    ];
    for (const path of paths) {
      for (const secret of ["none", "authHeader", "query", "body"] as const) {
        const forged = {
          method: "POST",
          path,
          query: [],
          body: "{}",
          secret,
        } as unknown as Endpoint;
        expect(await run(api, forged)).toBe("TransportUnsafe");
      }
    }
    expect(t.requests.length).toBe(0);
  });

  test("the builders throw a RangeError for body-secret routes, in any case", () => {
    const paths = [
      "Users/AuthenticateByName",
      "users/authenticatebyname",
      "Users/AuthenticateWithQuickConnect",
      "sub/USERS/AuthenticateWithQuickConnect",
      "Users/ForgotPassword",
      "users/forgotpassword/pin",
      "Users/New",
      "Startup/User",
      "Users/0123/Password",
      "users/0123/EASYPASSWORD",
      "Users/Password",
      "USERS/password",
      "jf/users/PASSWORD",
      "Users/0123/Authenticate",
      "users/0123/AUTHENTICATE",
      "LiveTv/ListingProviders",
      "livetv/LISTINGPROVIDERS",
      "QuickConnect/Authorize",
      "quickconnect/authorize",
    ];
    for (const path of paths) {
      expect(() => postEndpoint(path, "{}", "none")).toThrow(RangeError);
      expect(() => getEndpoint(path)).toThrow(RangeError);
      expect(() => deleteEndpoint(path)).toThrow(RangeError);
    }
    expect(() => postEndpoint("Users/Me")).not.toThrow();
  });

  test("new denylisted routes, hand-built in any case, are refused unsent on a strip-only transport", async () => {
    const t = new Recording(undefined, true);
    const { api } = client(t, { allowBodySecretOverHttpsOnly: true });
    for (const path of [
      "users/password",
      "USERS/PASSWORD",
      "Users/0123/authenticate",
      "livetv/listingproviders",
      "LiveTv/ListingProviders",
    ]) {
      const hand = {
        method: "POST",
        path,
        query: [],
        body: "{}",
        secret: "authHeader",
      } as unknown as Endpoint;
      expect(await run(api, hand)).toBe("TransportUnsafe");
    }
    expect(t.requests.length).toBe(0);
  });

  test("a path segment with a non-ASCII character or a percent sign is refused", async () => {
    for (const path of [
      "Users/\u0130",
      "Items/%41",
      "caf\u00e9/x",
      "a/%2e%2e",
    ]) {
      expect(() => getEndpoint(path)).toThrow(RangeError);
      expect(() => postEndpoint(path)).toThrow(RangeError);
      expect(() => deleteEndpoint(path)).toThrow(RangeError);
      const t = new Recording(true);
      const { api } = client(t);
      const hand = {
        method: "GET",
        path,
        query: [],
        body: null,
        secret: "authHeader",
      } as unknown as Endpoint;
      expect(await run(api, hand)).toBe("InvalidAddress");
      expect(t.requests.length).toBe(0);
    }
  });

  test("a mislabelled denylisted route needs refuses-redirects, even as Quick Connect with the option", async () => {
    const t = new Recording(undefined, true);
    const { api } = client(t, { allowBodySecretOverHttpsOnly: true });
    const hand = {
      method: "POST",
      path: "users/0123/password",
      query: [],
      body: "{}",
      secret: "authHeader",
    } as unknown as Endpoint;
    expect(await run(api, hand)).toBe("TransportUnsafe");
    const refusing = new Recording(true);
    expect(await run(client(refusing).api, hand)).toBe("ok");
  });

  test("Quick Connect's option path also needs the strip flag, and signInAllowed agrees with the flow", () => {
    const neither = client(new Recording(), {
      allowBodySecretOverHttpsOnly: true,
    });
    expect(neither.api.signInAllowed(SECURE, "quickConnect")).toBe(false);
    const strips = client(new Recording(undefined, true), {
      allowBodySecretOverHttpsOnly: true,
    });
    expect(strips.api.signInAllowed(SECURE, "quickConnect")).toBe(true);
    expect(strips.api.signInAllowed(PLAIN, "quickConnect")).toBe(false);
    expect(strips.api.signInAllowed(SECURE, "password")).toBe(false);
    const refuses = client(new Recording(true));
    expect(refuses.api.signInAllowed(PLAIN, "password")).toBe(true);
  });

  test("isCleared also needs the transport contract", () => {
    const s = session();
    const none = client(new Recording());
    none.api.remember(s);
    expect(none.api.isCleared(s)).toBe(false);
    const strips = client(new Recording(undefined, true));
    strips.api.remember(s);
    expect(strips.api.isCleared(s)).toBe(true);
  });

  test("a token call on a transport that is neither is refused before the probe or the call", async () => {
    const t = new Recording();
    const { api } = client(t);
    const result = await api.sendAuthorized(session(), AUTH_HEADER);
    expect(kindOf(result)).toBe("TransportUnsafe");
    expect(t.requests.length).toBe(0);
    expect(JSON.stringify(result)).not.toContain("media.example");
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  test("password sign-in on a strip-only transport sends nothing, not even the probe", async () => {
    const t = new Recording(undefined, true);
    const { auth } = client(t, { allowBodySecretOverHttpsOnly: true });
    const password = new TextEncoder().encode("synthetic-pass");
    const result = await auth.signIn(
      signInRequest(SECURE, "synthetic-user", password, null),
    );
    expect(kindOf(result)).toBe("TransportUnsafe");
    expect(t.requests.length).toBe(0);
    expect(password.every((b) => b === 0)).toBe(true);
  });

  test("Quick Connect on a strip-only transport without the option sends nothing", async () => {
    const t = new Recording(undefined, true);
    const { auth, api } = client(t);
    const out: string[] = [];
    const clock: QuickConnectClock = {
      now: () => 0,
      sleep: () => Promise.resolve(),
    };
    for await (const s of runQuickConnect(
      auth,
      api,
      SECURE,
      null,
      undefined,
      clock,
    )) {
      out.push(s.kind === "Failed" ? `Failed:${s.error.kind}` : s.kind);
    }
    expect(out).toEqual(["Failed:TransportUnsafe"]);
    expect(t.requests.length).toBe(0);
  });
});

describe("Redirected", () => {
  test("forgets the binding, so the next call probes again, and is never retried", async () => {
    const t = new Recording(true);
    const { api } = client(t);
    const s = session();
    api.remember(s);
    expect(api.isCleared(s)).toBe(true);
    t.answer = reply(302);
    const first = await api.sendAuthorized(s, postEndpoint("Sessions/Logout"));
    expect(kindOf(first)).toBe("Redirected");
    expect(api.isCleared(s)).toBe(false);
    expect(t.requests.length).toBe(1);
    t.answer = reply(200, "{}");
    const next = await api.sendAuthorized(s, AUTH_HEADER);
    expect(kindOf(next)).toBe("ok");
    expect(t.requests.map((r) => r.url.split("/").pop())).toEqual([
      "Logout",
      PROBE_ENDPOINT.split("/").pop(),
      "Me",
    ]);
  });

  test("a DELETE that was redirected is sent once", async () => {
    const t = new Recording(true);
    const { api } = client(t);
    const s = session();
    api.remember(s);
    t.answer = reply(307);
    const result = await api.sendAuthorized(s, deleteEndpoint("Videos/x"));
    expect(kindOf(result)).toBe("Redirected");
    expect(t.requests.filter((r) => r.method === "DELETE").length).toBe(1);
  });
});

describe("what a token call sends", () => {
  test("only Accept, Authorization and Content-Type, and the token is in no query value", async () => {
    const t = new Recording(undefined, true);
    const { api } = client(t);
    const s = session();
    api.remember(s);
    const calls: Endpoint[] = [
      getEndpoint("UserViews", [["includeHidden", "true"]]),
      postEndpoint("UserPlayedItems/abc"),
      postEndpoint("Items/abc/PlaybackInfo", "{}"),
      deleteEndpoint("Videos/ActiveEncodings", [["deviceId", "d"]]),
    ];
    for (const call of calls) await api.sendAuthorized(s, call);
    expect(t.requests.length).toBe(calls.length);
    for (const r of t.requests) {
      const names = Object.keys(r.headers).sort();
      expect(names).toEqual(
        r.method === "POST"
          ? ["Accept", "Authorization", "Content-Type"]
          : ["Accept", "Authorization"],
      );
      expect(r.headers["Authorization"]).toContain(`Token="${TOKEN}"`);
      const url = new URL(r.url);
      for (const [, value] of url.searchParams) expect(value).not.toBe(TOKEN);
      expect(r.url).not.toContain(TOKEN);
      expect(r.body ?? "").not.toContain(TOKEN);
    }
  });
});

test("resume on a transport with neither flag sends nothing and records no binding", async () => {
  const t = new Recording();
  const { auth, api } = client(t);
  const result = await auth.resume(
    storedSession(
      userId("user0001"),
      new AccessToken(TOKEN),
      serverId(SERVER_ID),
      SECURE,
      null,
    ),
  );
  expect(kindOf(result)).toBe("TransportUnsafe");
  expect(t.requests.length).toBe(0);
  // Once the transport could carry it, a binding would show as cleared: none was recorded.
  (t as { refusesRedirects?: boolean }).refusesRedirects = true;
  expect(api.isCleared(session())).toBe(false);
});

test("stored sessions still resume on a stripping transport", async () => {
  const t = new Recording(undefined, true);
  t.answer = reply(200, JSON.stringify({ Id: "user0001", Policy: {} }));
  const { auth } = client(t);
  const result = await auth.resume(
    storedSession(
      userId("user0001"),
      new AccessToken(TOKEN),
      serverId(SERVER_ID),
      SECURE,
      null,
    ),
  );
  expect(kindOf(result)).toBe("ok");
  expect(t.requests.map((r) => new URL(r.url).pathname)).toEqual([
    `/${PROBE_ENDPOINT}`,
    "/Users/Me",
  ]);
});
