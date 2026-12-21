import {
  AccessToken,
  clientIdentity,
  itemId,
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
  /** Where an answer says it came from: the URL asked for (an honest following transport), unless a test says otherwise. */
  finalUrlOf: (url: string) => string | null | undefined = (url) =>
    this.refusesRedirects === true ? undefined : url;
  constructor(
    readonly refusesRedirects?: boolean,
    readonly redirectsStripAuthorizationAndAreReported?: boolean,
  ) {}
  send(request: RawRequest): Promise<RawResponse> {
    this.requests.push(request);
    const answer = request.url.endsWith(`/${PROBE_ENDPOINT}`)
      ? reply(200, INFO)
      : this.answer;
    const finalUrl = this.finalUrlOf(request.url);
    return Promise.resolve(
      answer.kind !== "failure" && finalUrl !== undefined
        ? { ...answer, finalUrl }
        : answer,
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
    "both sign-ins need refuse, or the option and strip, on https and on http (%s)",
    async (_name, refuses, strips) => {
      for (const option of [false, true]) {
        for (const address of [SECURE, PLAIN]) {
          for (const endpoint of [
            passwordSignInEndpoint("{}"),
            quickConnectSignInEndpoint("{}"),
          ]) {
            const t = new Recording(refuses, strips);
            const { api } = client(t, {
              allowSignInOverFollowingTransport: option,
            });
            const allowed = refuses === true || (option && strips === true);
            expect(await run(api, endpoint, address)).toBe(
              allowed ? "ok" : "TransportUnsafe",
            );
            expect(t.requests.length).toBe(allowed ? 1 : 0);
          }
        }
      }
    },
  );

  test("the option is off by default", async () => {
    const t = new Recording(undefined, true);
    const { api } = client(t);
    for (const endpoint of [
      passwordSignInEndpoint("{}"),
      quickConnectSignInEndpoint("{}"),
    ]) {
      expect(await run(api, endpoint)).toBe("TransportUnsafe");
    }
  });

  test("a sign-in path built by hand, in any case or under a prefix, is held to the strictest rule", async () => {
    const t = new Recording(undefined, true);
    const { api } = client(t, { allowSignInOverFollowingTransport: true });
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
    const { api } = client(t, { allowSignInOverFollowingTransport: true });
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
    const { api } = client(t, { allowSignInOverFollowingTransport: true });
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

  test("the option path also needs the strip flag, and signInAllowed agrees with the flow", () => {
    const neither = client(new Recording(), {
      allowSignInOverFollowingTransport: true,
    });
    expect(neither.api.signInAllowed(SECURE, "quickConnect")).toBe(false);
    const strips = client(new Recording(undefined, true), {
      allowSignInOverFollowingTransport: true,
    });
    for (const address of [SECURE, PLAIN]) {
      expect(strips.api.signInAllowed(address, "quickConnect")).toBe(true);
      expect(strips.api.signInAllowed(address, "password")).toBe(true);
    }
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

  test("password sign-in on a strip-only transport without the option sends nothing, not even the probe", async () => {
    const t = new Recording(undefined, true);
    const { auth } = client(t);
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

// With no reader, a transport reports "too large" whenever the declared length is past the cap, and a server chooses that. The
// redirect, origin and status checks still come first, as for any answer: a refusal or an answer from another origin must
// be seen on a token call (the binding forgotten), whatever the size.
describe("an over-size answer to a call still gets the redirect, origin and status checks", () => {
  const big = (status: number): RawResponse => ({ kind: "tooLarge", status });

  test.each([
    [401, "SessionExpired"],
    [403, "HttpForbidden"],
    [404, "NotFound"],
  ] as const)("a token call's %i is %s", async (status, kind) => {
    const t = new Recording(undefined, true);
    const { api } = client(t);
    const s = session();
    api.remember(s);
    t.answer = big(status);
    expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe(kind);
    // An expired session forgets the binding; a refusal of the item does not.
    expect(api.isCleared(s)).toBe(kind !== "SessionExpired");
  });

  test("a call with no token: a 401 is HttpUnauthorized", async () => {
    const t = new Recording(undefined, true);
    const { api } = client(t);
    t.answer = big(401);
    expect(await run(api, NONE)).toBe("HttpUnauthorized");
  });

  test.each([301, 302, 303, 307, 308])(
    "a %i is Redirected and the binding is forgotten",
    async (status) => {
      const t = new Recording(undefined, true);
      const { api } = client(t);
      const s = session();
      api.remember(s);
      t.answer = big(status);
      expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe(
        "Redirected",
      );
      expect(api.isCleared(s)).toBe(false);
    },
  );

  test("a 200 that ended on another origin is Redirected and the binding is forgotten", async () => {
    const t = new Recording(undefined, true);
    t.finalUrlOf = () => "https://evil.example/Users/Me";
    const { api } = client(t);
    const s = session();
    api.remember(s);
    t.answer = big(200);
    expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe("Redirected");
    expect(api.isCleared(s)).toBe(false);
  });

  test("a 200 with no believable final URL is Redirected on a following transport", async () => {
    const t = new Recording(undefined, true);
    t.finalUrlOf = () => null;
    const { api } = client(t);
    const s = session();
    api.remember(s);
    t.answer = big(200);
    expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe("Redirected");
    // As for the 3xx and other-origin answers: the binding is dropped, so the next call verifies the server again.
    expect(api.isCleared(s)).toBe(false);
  });

  // A call with no token (a credential-free one, or the sign-in itself) gets the same checks on an over-size answer: another
  // origin, or a final URL that cannot be believed, is Redirected whatever the size.
  describe.each([
    ["a credential-free call", NONE, undefined],
    ["the password sign-in", passwordSignInEndpoint("{}"), true],
  ] as const)("%s", (_name, endpoint, allowSignIn) => {
    test("an over-size answer that ended on another origin is Redirected", async () => {
      const t = new Recording(undefined, true);
      t.finalUrlOf = () => "https://evil.example/anything";
      const { api } = client(t, {
        allowSignInOverFollowingTransport: allowSignIn,
      });
      t.answer = big(200);
      expect(await run(api, endpoint)).toBe("Redirected");
    });

    test("an over-size answer with no believable final URL is Redirected", async () => {
      const t = new Recording(undefined, true);
      t.finalUrlOf = () => null;
      const { api } = client(t, {
        allowSignInOverFollowingTransport: allowSignIn,
      });
      t.answer = big(200);
      expect(await run(api, endpoint)).toBe("Redirected");
    });

    test("an over-size answer that ended where it was asked is a ServerError", async () => {
      const t = new Recording(undefined, true);
      const { api } = client(t, {
        allowSignInOverFollowingTransport: allowSignIn,
      });
      t.answer = big(200);
      expect(await run(api, endpoint)).toBe("ServerError");
    });
  });

  test("a 200 or a 5xx past the cap is a ServerError and the binding is kept", async () => {
    const t = new Recording(undefined, true);
    const { api } = client(t);
    const s = session();
    api.remember(s);
    for (const status of [200, 500]) {
      t.answer = big(status);
      const result = await api.sendAuthorized(s, AUTH_HEADER);
      expect(kindOf(result)).toBe("ServerError");
      expect(result.kind === "failure" ? result.error.causes : null).toEqual(
        [],
      );
    }
    expect(api.isCleared(s)).toBe(true);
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

// The origin check (issue #46): after EVERY sign-in or token call, on a transport that follows redirects, the answer's
// final URL must be on the origin the call was sent to; anything else is discarded as Redirected.
describe("the origin check", () => {
  const ORIGIN_OPTIONS: ApiClientOptions = {
    allowSignInOverFollowingTransport: true,
  };
  const CALL = "https://media.example/Users/Me";

  const CASES: readonly [string, string | null | undefined, boolean][] = [
    ["the same URL", CALL, true],
    [
      "a same-origin redirect to another path",
      "https://media.example/web/index.html",
      true,
    ],
    [
      "the same origin with the default port spelled out",
      "https://media.example:443/x",
      true,
    ],
    ["the host in another case", "https://MEDIA.example/x", true],
    ["another host", "https://other.example/Users/Me", false],
    ["a sibling subdomain", "https://a.media.example/Users/Me", false],
    ["another port", "https://media.example:8920/Users/Me", false],
    ["another scheme (a downgrade)", "http://media.example/Users/Me", false],
    ["another scheme and port", "http://media.example:80/Users/Me", false],
    [
      "userinfo making another host look like this one",
      "https://media.example@other.example/Users/Me",
      false,
    ],
    ["a relative URL", "/Users/Me", false],
    ["no URL a platform could not say (null)", null, false],
    ["a URL that is not a URL", "not a url", false],
    ["another scheme altogether", "ftp://media.example/Users/Me", false],
  ];

  test.each(CASES)(
    "a token call that ended at %s",
    async (_name, ended, passes) => {
      const t = new Recording(undefined, true);
      t.answer = reply(200, '{"secret":"from-elsewhere"}');
      t.finalUrlOf = (url) => (url.endsWith("/Users/Me") ? ended : url);
      const { api } = client(t);
      const s = session();
      api.remember(s);
      const result = await api.sendAuthorized(s, AUTH_HEADER);
      expect(kindOf(result)).toBe(passes ? "ok" : "Redirected");
      if (!passes) {
        // Discarded: nothing of the answer is in the result, and no binding is held any more (`isCleared` needs one; the
        // transport and the cleartext gate allow this session, so the binding is what is gone).
        expect(JSON.stringify(result)).not.toContain("from-elsewhere");
        expect(api.isCleared(s)).toBe(false);
      } else {
        expect(api.isCleared(s)).toBe(true);
      }
    },
  );

  test("an answer with no final URL reported (undefined) on a following transport is discarded", async () => {
    const t = new Recording(undefined, true);
    t.finalUrlOf = () => undefined;
    const { api } = client(t);
    const s = session();
    api.remember(s);
    expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe("Redirected");
    expect(api.isCleared(s)).toBe(false);
  });

  test("a transport that refuses redirects reports nothing and is not failed for it", async () => {
    const t = new Recording(true);
    const { api } = client(t);
    const s = session();
    api.remember(s);
    expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe("ok");
  });

  test.each(CASES)(
    "both sign-ins over https that ended at %s",
    async (_name, ended, passes) => {
      for (const endpoint of [
        passwordSignInEndpoint("{}"),
        quickConnectSignInEndpoint("{}"),
      ]) {
        const t = new Recording(undefined, true);
        t.finalUrlOf = (url) => (ended === CALL ? url : ended);
        const { api } = client(t, ORIGIN_OPTIONS);
        expect(await run(api, endpoint, SECURE)).toBe(
          passes ? "ok" : "Redirected",
        );
        // A sign-in is sent once, whatever came back.
        expect(t.requests.length).toBe(1);
      }
    },
  );

  test.each([
    ["the same origin", "http://media.example:8096/x", "ok"],
    ["another port", "http://media.example:9000/x", "Redirected"],
    ["https on the same host", "https://media.example:8096/x", "Redirected"],
    ["another host", "http://other.example:8096/x", "Redirected"],
  ])("both sign-ins over http that ended at %s", async (_name, ended, kind) => {
    for (const endpoint of [
      passwordSignInEndpoint("{}"),
      quickConnectSignInEndpoint("{}"),
    ]) {
      const t = new Recording(undefined, true);
      t.finalUrlOf = () => ended;
      const { api } = client(t, ORIGIN_OPTIONS);
      expect(await run(api, endpoint, PLAIN)).toBe(kind);
      expect(t.requests.length).toBe(1);
    }
  });

  test("a sign-in that ended elsewhere gives the caller nothing of the reply", async () => {
    const t = new Recording(undefined, true);
    t.answer = reply(
      200,
      JSON.stringify({ AccessToken: "token-from-elsewhere" }),
    );
    t.finalUrlOf = () => "https://other.example/Users/AuthenticateByName";
    const { api } = client(t, ORIGIN_OPTIONS);
    const result = await api.sendUnbound(SECURE, passwordSignInEndpoint("{}"));
    expect(kindOf(result)).toBe("Redirected");
    expect(JSON.stringify(result)).not.toContain("token-from-elsewhere");
  });

  test.each([
    ["POST", postEndpoint("Sessions/Logout")],
    ["DELETE", deleteEndpoint("Videos/x")],
  ] as const)(
    "a %s whose answer came from another origin is sent once and never retried",
    async (_method, endpoint) => {
      const t = new Recording(undefined, true);
      t.finalUrlOf = () => "https://other.example/x";
      const { api } = client(t);
      const s = session();
      api.remember(s);
      expect(kindOf(await api.sendAuthorized(s, endpoint))).toBe("Redirected");
      expect(t.requests.filter((r) => r.method === _method).length).toBe(1);
      expect(t.requests.length).toBe(1);
    },
  );

  test("the bytes call checks the origin too, discards the bytes and forgets the binding", async () => {
    const t = new Recording(undefined, true);
    t.answer = {
      kind: "response",
      status: 200,
      location: null,
      body: "",
      bytes: new Uint8Array([1, 2, 3]),
    };
    t.finalUrlOf = (url) =>
      url.includes("/videos/") ? "https://other.example/s.ts" : url;
    const { api } = client(t);
    const s = session();
    api.remember(s);
    const result = await api.sendAuthorizedBytes(
      s,
      "https://media.example/videos/item0001/main.m3u8",
      { item: itemId("item0001") },
    );
    expect(kindOf(result)).toBe("Redirected");
    expect(api.isCleared(s)).toBe(false);
  });

  test("a token call is forgotten after a bad answer, so the next call probes the server again", async () => {
    const t = new Recording(undefined, true);
    let bad = true;
    t.finalUrlOf = (url) =>
      bad && url.endsWith("/Users/Me") ? "https://other.example/x" : url;
    const { api } = client(t);
    const s = session();
    api.remember(s);
    expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe("Redirected");
    bad = false;
    expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe("ok");
    expect(t.requests.map((r) => new URL(r.url).pathname)).toEqual([
      "/Users/Me",
      `/${PROBE_ENDPOINT}`,
      "/Users/Me",
    ]);
  });

  test("after a bad answer the re-probe is accepted only on the session's own address, and no token goes anywhere else", async () => {
    for (const lands of [
      `https://other.example/${PROBE_ENDPOINT}`,
      `https://media.example:8920/${PROBE_ENDPOINT}`,
      `http://media.example/${PROBE_ENDPOINT}`,
      `https://media.example/jf/${PROBE_ENDPOINT}`,
    ]) {
      const t = new Recording(undefined, true);
      let bad = true;
      t.finalUrlOf = (url) =>
        url.endsWith(`/${PROBE_ENDPOINT}`)
          ? lands
          : bad
            ? "https://other.example/x"
            : url;
      const { api } = client(t);
      const s = session();
      api.remember(s);
      expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe(
        "Redirected",
      );
      bad = false;
      expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe(
        "Redirected",
      );
      // The call, then the re-probe: the second token call was never sent, to any origin.
      expect(t.requests.map((r) => new URL(r.url).pathname)).toEqual([
        "/Users/Me",
        `/${PROBE_ENDPOINT}`,
      ]);
      expect(
        t.requests.filter((r) => r.headers.Authorization?.includes(TOKEN))
          .length,
      ).toBe(1);
      expect(api.isCleared(s)).toBe(false);
    }
  });

  test("a bytes call that was Redirected forgets the binding, so the next call probes the server again", async () => {
    const t = new Recording(undefined, true);
    t.answer = { kind: "response", status: 200, location: null, body: "{}" };
    let bad = true;
    t.finalUrlOf = (url) =>
      bad && url.includes("/videos/") ? "https://other.example/s.ts" : url;
    const { api } = client(t);
    const s = session();
    api.remember(s);
    const segment = "https://media.example/videos/item0001/main.m3u8";
    expect(
      kindOf(
        await api.sendAuthorizedBytes(s, segment, { item: itemId("item0001") }),
      ),
    ).toBe("Redirected");
    bad = false;
    expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe("ok");
    expect(t.requests.map((r) => new URL(r.url).pathname)).toEqual([
      "/videos/item0001/main.m3u8",
      `/${PROBE_ENDPOINT}`,
      "/Users/Me",
    ]);
  });

  test("a burst of token calls after a Redirected answer shares one probe, and none sends the token cross-origin (#271)", async () => {
    const t = new Recording(undefined, true);
    t.finalUrlOf = (url) =>
      url.endsWith("/Users/Me") ? "https://other.example/x" : url;
    const { api } = client(t);
    const s = session();
    api.remember(s);
    expect(kindOf(await api.sendAuthorized(s, AUTH_HEADER))).toBe("Redirected");
    t.requests.length = 0;
    const kinds = await Promise.all(
      Array.from({ length: 128 }, () => api.sendAuthorized(s, AUTH_HEADER)),
    );
    expect(kinds.every((k) => kindOf(k) === "Redirected")).toBe(true);
    const paths = t.requests.map((r) => new URL(r.url).pathname);
    expect(paths.filter((p) => p === `/${PROBE_ENDPOINT}`)).toHaveLength(1);
    expect(paths).toHaveLength(129);
    expect(
      t.requests.filter(
        (r) =>
          r.url.endsWith(`/${PROBE_ENDPOINT}`) &&
          r.headers.Authorization !== undefined,
      ),
    ).toHaveLength(0);
  });

  test("a sign-in whose answer ended on another origin is sent exactly once through the Authenticator", async () => {
    for (const ended of [
      "https://other.example/Users/AuthenticateByName",
      null,
      undefined,
    ]) {
      const t = new Recording(undefined, true);
      t.finalUrlOf = (url) =>
        url.endsWith("/AuthenticateByName") ? ended : url;
      const { auth } = client(t, ORIGIN_OPTIONS);
      const result = await auth.signIn(
        signInRequest(
          SECURE,
          "synthetic-user",
          new TextEncoder().encode("synthetic-pass"),
          null,
        ),
      );
      expect(kindOf(result)).toBe("Redirected");
      expect(
        t.requests.filter((r) => r.url.endsWith("/AuthenticateByName")).length,
      ).toBe(1);
    }
  });

  test.each([
    ["Initiate", "/QuickConnect/Initiate"],
    ["Connect (the poll)", "/QuickConnect/Connect"],
    ["AuthenticateWithQuickConnect", "/Users/AuthenticateWithQuickConnect"],
  ])(
    "a Quick Connect call (%s) whose answer ended on another origin is sent exactly once and the flow ends",
    async (_name, suffix) => {
      const t = new Recording(undefined, true);
      const body = (path: string): string =>
        path === "/QuickConnect/Enabled"
          ? "true"
          : path === "/QuickConnect/Initiate"
            ? JSON.stringify({ Secret: "synthetic-secret", Code: "123456" })
            : path === "/QuickConnect/Connect"
              ? JSON.stringify({ Authenticated: true })
              : JSON.stringify({
                  User: { Id: "user0001", Policy: { IsAdministrator: false } },
                  AccessToken: TOKEN,
                  ServerId: SERVER_ID,
                });
      const plainSend = t.send.bind(t);
      t.send = (request) => {
        t.answer = reply(200, body(new URL(request.url).pathname));
        return plainSend(request);
      };
      t.finalUrlOf = (url) =>
        new URL(url).pathname === suffix ? "https://other.example/x" : url;
      const { auth, api } = client(t, ORIGIN_OPTIONS);
      const clock: QuickConnectClock = {
        now: () => 0,
        sleep: () => Promise.resolve(),
      };
      const states: string[] = [];
      for await (const state of runQuickConnect(
        auth,
        api,
        SECURE,
        null,
        undefined,
        clock,
      )) {
        states.push(
          state.kind === "Failed" ? `Failed:${state.error.kind}` : state.kind,
        );
      }
      expect(states[states.length - 1]).toBe("Failed:Redirected");
      expect(
        t.requests.filter((r) => new URL(r.url).pathname === suffix).length,
      ).toBe(1);
    },
  );

  test("a sign-in answered with no final URL at all on a following transport fails closed", async () => {
    for (const endpoint of [
      passwordSignInEndpoint("{}"),
      quickConnectSignInEndpoint("{}"),
    ]) {
      const t = new Recording(undefined, true);
      t.finalUrlOf = () => undefined;
      const { api } = client(t, ORIGIN_OPTIONS);
      expect(await run(api, endpoint)).toBe("Redirected");
      expect(t.requests.length).toBe(1);
    }
  });

  test("a credential or token is sent to the configured origin only, with the token only in Authorization", async () => {
    const t = new Recording(undefined, true);
    const { api } = client(t, ORIGIN_OPTIONS);
    const s = session();
    api.remember(s);
    await api.sendAuthorized(s, AUTH_HEADER);
    await api.sendUnbound(SECURE, quickConnectSignInEndpoint("{}"));
    for (const r of t.requests) {
      expect(new URL(r.url).origin).toBe("https://media.example");
      expect(r.url).not.toContain(TOKEN);
      expect(r.body ?? "").not.toContain(TOKEN);
      expect(r.headers["X-Emby-Authorization"]).toBeUndefined();
      // No header but Authorization holds the token (X-Emby-Token, X-MediaBrowser-Token, a cookie, anything).
      for (const [name, value] of Object.entries(r.headers)) {
        if (name !== "Authorization") expect(value).not.toContain(TOKEN);
      }
      expect(Object.keys(r.headers).some((n) => /token|cookie/i.test(n))).toBe(
        false,
      );
    }
  });
});
