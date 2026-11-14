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
  isPrivateIpv4Literal,
  passwordSignInEndpoint,
  postEndpoint,
  quickConnectSignInEndpoint,
  type ApiClientOptions,
  type Endpoint,
} from "../apiClient";
import { candidateAt, parseAddress } from "../addressParser";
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

// The debug-only password path (issue #46): off by default, http to the literal host 10.0.2.2 only, for the one
// password sign-in call, on the typed AND the resolved address.
describe("debugPasswordSignInToEmulatorHost", () => {
  const ON: ApiClientOptions = { debugPasswordSignInToEmulatorHost: true };
  const EMULATOR = serverAddress("Http", "10.0.2.2", 8096);

  /** The address the parser makes of `text` at `scheme`, or null when the parser or the address check refuses it. */
  function typed(text: string, scheme: "Http" | "Https"): ServerAddress | null {
    const parsed = parseAddress(text);
    if (parsed.kind !== "ok") return null;
    try {
      return candidateAt(parsed.value, scheme);
    } catch {
      return null;
    }
  }

  test.each(FLAGS)(
    "off by default: 10.0.2.2 over http is refused like any other host (%s)",
    async (_name, refuses, strips) => {
      for (const options of [
        undefined,
        {},
        { debugPasswordSignInToEmulatorHost: false },
      ]) {
        const t = new Recording(refuses, strips);
        const { api } = client(t, options);
        expect(await run(api, passwordSignInEndpoint("{}"), EMULATOR)).toBe(
          refuses === true ? "ok" : "TransportUnsafe",
        );
        expect(api.signInAllowed(EMULATOR, "password")).toBe(refuses === true);
        expect(t.requests.length).toBe(refuses === true ? 1 : 0);
      }
    },
  );

  test("on: password sign-in to http 10.0.2.2, any port or subpath, is sent", async () => {
    for (const port of [80, 8096, 18080, 65535]) {
      for (const subpath of ["", "/jf"]) {
        const t = new Recording(false, true);
        const { api } = client(t, ON);
        const address = serverAddress("Http", "10.0.2.2", port, subpath);
        expect(api.signInAllowed(address, "password")).toBe(true);
        expect(await run(api, passwordSignInEndpoint("{}"), address)).toBe(
          "ok",
        );
        expect(t.requests.length).toBe(1);
      }
    }
  });

  test("on: the same host on https, a hostname, another address or IPv6 is refused", async () => {
    const refused: (ServerAddress | null)[] = [
      serverAddress("Https", "10.0.2.2", 443),
      serverAddress("Https", "10.0.2.2", 8096),
      serverAddress("Http", "localhost", 8096),
      serverAddress("Http", "10.0.2.3", 8096),
      serverAddress("Http", "10.0.2.20", 8096),
      serverAddress("Http", "10.0.2.2.example", 8096),
      serverAddress("Http", "10.0.0.2", 8096),
      serverAddress("Http", "127.0.0.1", 8096),
      serverAddress("Http", "192.0.2.20", 8096),
      serverAddress("Http", "::ffff:10.0.2.2", 8096),
      serverAddress("Http", "::1", 8096),
      typed("10.0.2.20", "Http"),
      typed("10.0.2.2.example", "Http"),
      typed("http://10.0.2.20:8096", "Http"),
      typed("http://[::ffff:10.0.2.2]:8096", "Http"),
      typed("https://10.0.2.2:8096", "Https"),
    ];
    for (const address of refused) {
      if (address === null) continue;
      const t = new Recording(false, true);
      const { api } = client(t, ON);
      expect(api.signInAllowed(address, "password")).toBe(false);
      expect(await run(api, passwordSignInEndpoint("{}"), address)).toBe(
        "TransportUnsafe",
      );
      expect(t.requests.length).toBe(0);
    }
  });

  test("look-alikes the parser or the address check refuses never reach the client; any that survive are not allowed", async () => {
    const texts = [
      "010.0.2.2",
      "http://010.0.2.2:8096",
      "10.0.2.2@host",
      "http://10.0.2.2@host:8096",
      "http://host@10.0.2.2:8096",
      "http://user:pass@10.0.2.2:8096",
      "10.0.2.2.",
      "http://10.0.2.2.:8096",
      "10.0.2.2..",
      "10.0.2",
      "0xa.0.2.2",
      "http://0x0a000202:8096",
      "http://167772674:8096",
      "http://10.0.2.2%2eexample:8096",
      "http://10.0.2.2:8096@evil.example",
      "http://evil.example#@10.0.2.2",
      "http://evil.example\\@10.0.2.2",
      "http://10.0.2.2 .example",
      "http://10.0.2.2:8096\\x",
    ];
    for (const text of texts) {
      const address = typed(text, "Http");
      if (address === null) continue;
      const t = new Recording(false, true);
      const { api } = client(t, ON);
      const allowed = api.signInAllowed(address, "password");
      // Exact equality on the parsed host: nothing but the literal host gets through.
      expect(allowed).toBe(
        address.scheme === "Http" && address.host === "10.0.2.2",
      );
    }
    // A trailing dot is normalised away by the parser, which is the parser's own rule; no other spelling is.
    for (const text of [
      "10.0.2.20",
      "10.0.2.2.example",
      "110.0.2.2",
      "10.0.2.22",
    ]) {
      const address = typed(text, "Http");
      if (address === null) continue;
      expect(
        client(new Recording(false, true), ON).api.signInAllowed(
          address,
          "password",
        ),
      ).toBe(false);
    }
    // Hand-built records that skip the parser are held to the same exact comparison.
    for (const host of [
      "10.0.2.2.",
      "10.0.2.2 ",
      " 10.0.2.2",
      "10.0.2.2\n",
      "10.0.2.2@host",
      "010.0.2.2",
    ]) {
      const forged = {
        scheme: "Http",
        host,
        port: 8096,
        subpath: "",
        viaFallback: false,
      } as unknown as ServerAddress;
      const t = new Recording(false, true);
      const { api } = client(t, ON);
      expect(await run(api, passwordSignInEndpoint("{}"), forged)).toBe(
        "TransportUnsafe",
      );
      expect(t.requests.length).toBe(0);
    }
  });

  test("on: every other body-secret route stays refused at 10.0.2.2, whatever it is labelled", async () => {
    const paths = [
      "Users/New",
      "users/new",
      "Users/Password",
      "Users/0123/Password",
      "users/0123/EASYPASSWORD",
      "Users/0123/Authenticate",
      "Startup/User",
      "Users/ForgotPassword",
      "Users/ForgotPassword/Pin",
      "LiveTv/ListingProviders",
      "QuickConnect/Authorize",
      // The password route itself, but not the exact path the builder makes.
      "users/authenticatebyname",
      "USERS/AUTHENTICATEBYNAME",
      "jf/Users/AuthenticateByName",
    ];
    for (const path of paths) {
      for (const secret of ["none", "authHeader", "query", "body"] as const) {
        for (const signIn of [undefined, "password", "quickConnect"]) {
          const forged = {
            method: "POST",
            path,
            query: [],
            body: "{}",
            secret,
            signIn,
          } as unknown as Endpoint;
          const t = new Recording(false, true);
          const { api } = client(t, ON);
          expect(await run(api, forged, EMULATOR)).toBe("TransportUnsafe");
          expect(t.requests.length).toBe(0);
        }
      }
    }
    // The exact call, with its secret anywhere but the body, is not the password sign-in either.
    for (const secret of ["none", "authHeader", "query"] as const) {
      const forged = {
        ...passwordSignInEndpoint("{}"),
        secret,
      } as unknown as Endpoint;
      const t = new Recording(false, true);
      expect(await run(client(t, ON).api, forged, EMULATOR)).toBe(
        "TransportUnsafe",
      );
      expect(t.requests.length).toBe(0);
    }
    // And labelled as Quick Connect it is the strict kind too.
    const labelled = {
      ...passwordSignInEndpoint("{}"),
      signIn: "quickConnect",
    } as unknown as Endpoint;
    expect(
      await run(client(new Recording(false, true), ON).api, labelled, EMULATOR),
    ).toBe("TransportUnsafe");
  });

  test("on: Quick Connect sign-in is unchanged (https only) and the token calls are unchanged", async () => {
    const t = new Recording(false, true);
    const { api } = client(t, ON);
    expect(await run(api, quickConnectSignInEndpoint("{}"), EMULATOR)).toBe(
      "TransportUnsafe",
    );
    expect(api.signInAllowed(EMULATOR, "quickConnect")).toBe(false);
    // Without the https option the https address is refused too: this option does not stand in for that one.
    expect(await run(api, quickConnectSignInEndpoint("{}"), SECURE)).toBe(
      "TransportUnsafe",
    );
    expect(api.tokenCallAllowed(EMULATOR)).toBe(true);
    const neither = client(new Recording(), ON);
    expect(neither.api.tokenCallAllowed(EMULATOR)).toBe(false);
  });

  test("on: signInAllowed also needs the transport to strip Authorization, as for any sign-in", () => {
    expect(
      client(new Recording(), ON).api.signInAllowed(EMULATOR, "password"),
    ).toBe(false);
    expect(
      client(new Recording(false, true), ON).api.signInAllowed(
        EMULATOR,
        "password",
      ),
    ).toBe(true);
  });

  test("on: a password sign-in through the authenticator reaches 10.0.2.2 and nowhere else", async () => {
    const t = new Recording(false, true);
    t.answer = reply(
      200,
      JSON.stringify({
        User: { Id: "user0001", Policy: { IsAdministrator: false } },
        AccessToken: TOKEN,
        ServerId: SERVER_ID,
      }),
    );
    const { auth } = client(t, ON);
    const password = new TextEncoder().encode("synthetic-pass");
    const result = await auth.signIn(
      signInRequest(EMULATOR, "synthetic-user", password, null),
    );
    expect(kindOf(result)).toBe("ok");
    expect(t.requests.map((r) => new URL(r.url).host)).toEqual([
      "10.0.2.2:8096",
      "10.0.2.2:8096",
    ]);
    expect(password.every((b) => b === 0)).toBe(true);
  });

  test("on: the cleartext step still applies when the address was reached by falling back from https", async () => {
    const t = new Recording(false, true);
    const { auth } = client(t, ON);
    const viaFallback = serverAddress("Http", "10.0.2.2", 8096, "", true);
    const password = new TextEncoder().encode("synthetic-pass");
    const result = await auth.signIn(
      signInRequest(viaFallback, "synthetic-user", password, null),
    );
    expect(kindOf(result)).toBe("CleartextNotConfirmed");
    expect(t.requests.length).toBe(0);
  });

  test("on: a redirect answer that points elsewhere never carries the password to the other place", async () => {
    // The probe is answered with a redirect to another host, to https on the same host, and to the same host.
    for (const location of [
      "http://10.0.2.3:8096/System/Info/Public",
      "http://evil.example/System/Info/Public",
      "https://10.0.2.2:8096/System/Info/Public",
      "https://10.0.2.2/System/Info/Public",
    ]) {
      const seen: RawRequest[] = [];
      const t: RawTransport = {
        refusesRedirects: false,
        redirectsStripAuthorizationAndAreReported: true,
        send(request) {
          seen.push(request);
          return Promise.resolve(
            request.url.includes("10.0.2.2:8096/System/Info/Public") &&
              request.url.startsWith("http:")
              ? { kind: "response", status: 302, location, body: "" }
              : request.url.endsWith(`/${PROBE_ENDPOINT}`)
                ? reply(200, INFO)
                : reply(200, "{}"),
          );
        },
      };
      const { auth } = client(t, ON);
      const password = new TextEncoder().encode("synthetic-pass");
      const result = await auth.signIn(
        signInRequest(EMULATOR, "synthetic-user", password, null),
      );
      expect(result.kind).toBe("failure");
      expect(seen.some((r) => r.body !== null && r.body !== "")).toBe(false);
      expect(seen.some((r) => r.url.includes("AuthenticateByName"))).toBe(
        false,
      );
    }
  });

  test("on: a 3xx answer to the password POST itself is Redirected and nothing is retried", async () => {
    const t = new Recording(false, true);
    t.answer = reply(307);
    const { api } = client(t, ON);
    expect(await run(api, passwordSignInEndpoint("{}"), EMULATOR)).toBe(
      "Redirected",
    );
    expect(t.requests.length).toBe(1);
  });
});

// The debug-only private-LAN password path (issue #46): off by default, http to a private or loopback IPv4 literal
// only, for the one password sign-in call, on the typed AND the resolved address.
describe("debugPasswordSignInToPrivateIpv4", () => {
  const ON: ApiClientOptions = { debugPasswordSignInToPrivateIpv4: true };

  test("off by default: http 192.168.1.20 is refused like any other host", async () => {
    const address = serverAddress("Http", "192.168.1.20", 8096);
    for (const options of [
      undefined,
      {},
      { debugPasswordSignInToPrivateIpv4: false },
    ]) {
      const t = new Recording(false, true);
      const { api } = client(t, options);
      expect(await run(api, passwordSignInEndpoint("{}"), address)).toBe(
        "TransportUnsafe",
      );
      expect(api.signInAllowed(address, "password")).toBe(false);
      expect(t.requests.length).toBe(0);
    }
  });

  test("on: password sign-in to a private or loopback IPv4 literal, any port, is sent", async () => {
    for (const host of [
      "10.1.2.3",
      "172.16.0.5",
      "172.31.255.255",
      "192.168.1.20",
    ]) {
      for (const port of [80, 8096, 65535]) {
        const t = new Recording(false, true);
        const { api } = client(t, ON);
        const address = serverAddress("Http", host, port);
        expect(api.signInAllowed(address, "password")).toBe(true);
        expect(await run(api, passwordSignInEndpoint("{}"), address)).toBe(
          "ok",
        );
        expect(t.requests.length).toBe(1);
      }
    }
  });

  test("on: https, a public address, a hostname or IPv6 is refused", async () => {
    const refused: ServerAddress[] = [
      serverAddress("Https", "192.168.1.20", 443),
      serverAddress("Http", "172.15.0.1", 8096),
      serverAddress("Http", "172.32.0.1", 8096),
      serverAddress("Http", "192.169.0.1", 8096),
      serverAddress("Http", "11.0.0.1", 8096),
      serverAddress("Http", "8.8.8.8", 8096),
      serverAddress("Http", "192.0.2.20", 8096),
      serverAddress("Http", "localhost", 8096),
      serverAddress("Http", "nas.local", 8096),
      serverAddress("Http", "::1", 8096),
      serverAddress("Http", "::ffff:192.168.1.20", 8096),
      serverAddress("Http", "192.168.1.20.example", 8096),
    ];
    for (const address of refused) {
      const t = new Recording(false, true);
      const { api } = client(t, ON);
      expect(api.signInAllowed(address, "password")).toBe(false);
      expect(await run(api, passwordSignInEndpoint("{}"), address)).toBe(
        "TransportUnsafe",
      );
      expect(t.requests.length).toBe(0);
    }
  });

  test("on: Quick Connect sign-in and token calls are unaffected", () => {
    const t = new Recording(false, true);
    const { api } = client(t, ON);
    const address = serverAddress("Http", "192.168.1.20", 8096);
    expect(api.signInAllowed(address, "quickConnect")).toBe(false);
    expect(api.tokenCallAllowed(address)).toBe(true);
  });

  test("isPrivateIpv4Literal: canonical dotted-quad private literals only, never loopback", () => {
    for (const host of [
      "10.0.0.0",
      "10.255.255.255",
      "172.16.0.0",
      "172.31.0.1",
      "192.168.0.1",
    ]) {
      expect(isPrivateIpv4Literal(host)).toBe(true);
    }
    for (const host of [
      "010.0.0.1",
      "10.0.0.01",
      "10.0.0",
      "10.0.0.0.0",
      "256.1.1.1",
      "10.0.0.256",
      "0xa.0.0.1",
      "192.168.1.1 ",
      "+10.0.0.1",
      "172.15.255.255",
      "127.0.0.1",
      "127.1.2.3",
      "172.32.0.0",
      "",
    ]) {
      expect(isPrivateIpv4Literal(host)).toBe(false);
    }
  });
});
