import {
  AccessToken,
  clientIdentity,
  cleartextAcknowledgement,
  serverAddress,
  serverId,
  signInRequest,
  storedSession,
  userId,
  type ServerAddress,
  type ServerResult,
  type StoredSession,
} from "@stationbreak/core";

import { ApiClient, getEndpoint } from "../apiClient";
import { Authenticator } from "../authenticator";
import { createFetchTransport } from "../fetchTransport";
import { createProbe, PROBE_ENDPOINT } from "../probe";
import type { RawRequest, RawResponse, RawTransport } from "../rawTransport";
import { jsonQuote, passwordBody } from "../wire";

const SERVER_ID = "0123456789abcdef0123456789abcdef";
const OTHER_SERVER_ID = "fedcba9876543210fedcba9876543210";
const SYNTHETIC_TOKEN = "synthetic-token-0001";
const SYNTHETIC_PASSWORD = 'p"a\\ss\u0001word';
const PROBE_URL = `https://media.example/${PROBE_ENDPOINT}`;
const AUTH_URL = "https://media.example/Users/AuthenticateByName";
const ME_URL = "https://media.example/Users/Me";
const LOGOUT_URL = "https://media.example/Sessions/Logout";

function publicInfo(id: string = SERVER_ID): string {
  return JSON.stringify({
    ServerName: "Synthetic",
    Version: "12.0.0",
    Id: id,
    ProductName: "Jellyfin Server",
    StartupWizardCompleted: true,
  });
}

function authResult(serverIdText: string = SERVER_ID, admin = false): string {
  return JSON.stringify({
    User: { Id: "user0001", Policy: { IsAdministrator: admin } },
    AccessToken: SYNTHETIC_TOKEN,
    ServerId: serverIdText,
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
    const next = this.queues.get(request.url)?.shift();
    return Promise.resolve(next ?? { kind: "failure", why: "other" });
  }

  to(url: string): RawRequest[] {
    return this.requests.filter((r) => r.url === url);
  }
}

function secure(): ServerAddress {
  return serverAddress("Https", "media.example", 443);
}

function build(transport: RawTransport = new Scripted()): {
  auth: Authenticator;
  api: ApiClient;
} {
  const probe = createProbe(transport, 1000);
  const api = new ApiClient(
    transport,
    probe,
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
    1000,
  );
  return { auth: new Authenticator(probe, api), api };
}

function request(address: ServerAddress, ack = null) {
  return signInRequest(
    address,
    'user"name',
    new TextEncoder().encode(SYNTHETIC_PASSWORD),
    ack,
  );
}

function kindOf(result: ServerResult<unknown>): string {
  return result.kind === "ok" ? "ok" : result.error.kind;
}

function stored(address: ServerAddress, id: string = SERVER_ID): StoredSession {
  return storedSession(
    userId("user0001"),
    new AccessToken(SYNTHETIC_TOKEN),
    serverId(id),
    address,
    null,
  );
}

describe("sign-in", () => {
  test("sends the credentials only after a clean probe, to the address it ended at", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(AUTH_URL, reply(200, authResult(SERVER_ID, true)));
    const { auth } = build(t);
    const result = await auth.signIn(request(secure()));
    expect(kindOf(result)).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.value.isAdministrator).toBe(true);
    expect(result.value.token.reveal()).toBe(SYNTHETIC_TOKEN);
    expect(t.requests.map((r) => r.url)).toEqual([PROBE_URL, AUTH_URL]);
    const probe = t.requests[0];
    expect(Object.keys(probe.headers)).toEqual(["Accept"]);
    const post = t.requests[1];
    expect(post.method).toBe("POST");
    expect(post.headers["Authorization"]).toContain('Client="StationBreak"');
    expect(post.headers["Authorization"]).not.toContain("Token=");
    expect(post.url).not.toContain("password");
  });

  test("writes the body as valid JSON that round-trips the awkward characters", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(AUTH_URL, reply(200, authResult()));
    const { auth } = build(t);
    await auth.signIn(request(secure()));
    const body = JSON.parse(t.to(AUTH_URL)[0].body ?? "") as Record<
      string,
      string
    >;
    expect(body["Username"]).toBe('user"name');
    expect(body["Pw"]).toBe(SYNTHETIC_PASSWORD);
  });

  test("zero-fills the password whatever happens", async () => {
    const outcomes: Uint8Array[] = [];
    for (const script of ["ok", "refused", "badpassword"]) {
      const t = new Scripted();
      if (script !== "refused") t.on(PROBE_URL, reply(200, publicInfo()));
      if (script === "ok") t.on(AUTH_URL, reply(200, authResult()));
      if (script === "badpassword") t.on(AUTH_URL, reply(401));
      const { auth } = build(t);
      const req = request(secure());
      await auth.signIn(req);
      outcomes.push(req.password);
    }
    for (const password of outcomes) {
      expect(Array.from(password).every((b) => b === 0)).toBe(true);
    }
  });

  test("a bad password is HttpUnauthorized, not SessionExpired", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(AUTH_URL, reply(401));
    const { auth } = build(t);
    expect(kindOf(await auth.signIn(request(secure())))).toBe(
      "HttpUnauthorized",
    );
  });

  test("a locked user is HttpForbidden", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(AUTH_URL, reply(403));
    const { auth } = build(t);
    expect(kindOf(await auth.signIn(request(secure())))).toBe("HttpForbidden");
  });

  test("a redirect on the credentialed call is Redirected", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(AUTH_URL, {
      kind: "response",
      status: 307,
      location: "https://other.example/",
      body: "",
    });
    const { auth } = build(t);
    expect(kindOf(await auth.signIn(request(secure())))).toBe("Redirected");
  });

  test("cleartext that needs confirmation sends nothing, not even the probe", async () => {
    const t = new Scripted();
    const { auth } = build(t);
    const http = serverAddress("Http", "media.example", 80);
    expect(kindOf(await auth.signIn(request(http)))).toBe(
      "CleartextNotConfirmed",
    );
    expect(t.requests).toEqual([]);
  });

  test("cleartext with an acknowledgement for exactly that address goes ahead", async () => {
    const t = new Scripted();
    const http = serverAddress("Http", "media.example", 80);
    t.on(`http://media.example/${PROBE_ENDPOINT}`, reply(200, publicInfo()));
    t.on(
      "http://media.example/Users/AuthenticateByName",
      reply(200, authResult()),
    );
    const { auth } = build(t);
    const ack = cleartextAcknowledgement(http);
    expect(kindOf(await auth.signIn(request(http, ack as never)))).toBe("ok");
  });

  test("an acknowledgement for another address does not count", async () => {
    const t = new Scripted();
    const http = serverAddress("Http", "media.example", 80);
    const other = cleartextAcknowledgement(
      serverAddress("Http", "other.example", 80),
    );
    const { auth } = build(t);
    expect(kindOf(await auth.signIn(request(http, other as never)))).toBe(
      "CleartextNotConfirmed",
    );
    expect(t.requests).toEqual([]);
  });

  test("a token issued by a different server than the one probed is ServerMismatch", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(AUTH_URL, reply(200, authResult(OTHER_SERVER_ID)));
    const { auth } = build(t);
    expect(kindOf(await auth.signIn(request(secure())))).toBe("ServerMismatch");
  });

  test.each([
    ["not json", "not json"],
    ["an array", "[]"],
    ["no token", JSON.stringify({ User: { Id: "u" }, ServerId: SERVER_ID })],
    [
      "a token with a space",
      JSON.stringify({
        User: { Id: "u" },
        AccessToken: "a b",
        ServerId: SERVER_ID,
      }),
    ],
    [
      "a blank user id",
      JSON.stringify({
        User: { Id: " " },
        AccessToken: "t",
        ServerId: SERVER_ID,
      }),
    ],
  ])(
    "a malformed answer (%s) is NotJellyfin and never echoes the body",
    async (_name, body) => {
      const t = new Scripted();
      t.on(PROBE_URL, reply(200, publicInfo()));
      t.on(AUTH_URL, reply(200, body));
      const { auth } = build(t);
      const result = await auth.signIn(request(secure()));
      expect(kindOf(result)).toBe("NotJellyfin");
      expect(JSON.stringify(result)).not.toContain("a b");
    },
  );

  test("a password that is not UTF-8 is refused before anything is sent", async () => {
    const t = new Scripted();
    const { auth } = build(t);
    const req = signInRequest(
      secure(),
      "user",
      new Uint8Array([0xc3, 0x28]),
      null,
    );
    expect(kindOf(await auth.signIn(req))).toBe("Unknown");
    expect(t.requests).toEqual([]);
  });

  test("the probe finding a different host stops the sign-in with nothing sent to it", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, {
      kind: "response",
      status: 302,
      location: "https://evil.example/System/Info/Public",
      body: "",
    });
    const { auth } = build(t);
    expect(kindOf(await auth.signIn(request(secure())))).toBe("Redirected");
    expect(t.requests.every((r) => r.method === "GET")).toBe(true);
  });
});

describe("resume and revoke", () => {
  test("resumes a session whose server still matches and reads the admin flag", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(
      ME_URL,
      reply(
        200,
        JSON.stringify({ Id: "user0001", Policy: { IsAdministrator: true } }),
      ),
    );
    const { auth } = build(t);
    const result = await auth.resume(stored(secure()));
    expect(kindOf(result)).toBe("ok");
    if (result.kind === "ok") expect(result.value.isAdministrator).toBe(true);
    const me = t.to(ME_URL)[0];
    expect(me.headers["Authorization"]).toContain(`Token="${SYNTHETIC_TOKEN}"`);
  });

  test("a different server ID returns ServerMismatch before the token is sent anywhere", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo(OTHER_SERVER_ID)));
    const { auth } = build(t);
    expect(kindOf(await auth.resume(stored(secure())))).toBe("ServerMismatch");
    expect(
      t.requests.some((r) =>
        (r.headers["Authorization"] ?? "").includes("Token="),
      ),
    ).toBe(false);
  });

  test("a token that belongs to another user is ServerMismatch", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(ME_URL, reply(200, JSON.stringify({ Id: "someoneelse" })));
    const { auth, api } = build(t);
    const forget = jest.spyOn(api, "forget");
    expect(kindOf(await auth.resume(stored(secure())))).toBe("ServerMismatch");
    expect(forget).toHaveBeenCalled();
    expect(api.isCleared(forget.mock.calls[0][0])).toBe(false);
  });

  test("a revoked token is SessionExpired", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(ME_URL, reply(401));
    const { auth } = build(t);
    expect(kindOf(await auth.resume(stored(secure())))).toBe("SessionExpired");
  });

  test.each([
    ["a server error", reply(500)],
    ["an unreadable answer", reply(200, "not json")],
    ["a timeout", { kind: "failure", why: "timeout" } as const],
    ["a transport failure", { kind: "failure", why: "other" } as const],
  ])(
    "a resume whose Users/Me is %s forgets the binding it made",
    async (_label, answer) => {
      const t = new Scripted();
      t.on(PROBE_URL, reply(200, publicInfo()));
      t.on(ME_URL, answer);
      const { auth, api } = build(t);
      const forget = jest.spyOn(api, "forget");
      const result = await auth.resume(stored(secure()));
      expect(kindOf(result)).not.toBe("ok");
      expect(forget).toHaveBeenCalled();
      const forgotten = forget.mock.calls[0][0];
      expect(api.isCleared(forgotten)).toBe(false);
    },
  );

  test("a superseded duplicate resume that fails also unbinds the live session with the same token (accepted: one extra probe)", async () => {
    const t = new Scripted();
    t.on(
      PROBE_URL,
      reply(200, publicInfo()),
      reply(200, publicInfo()),
      reply(200, publicInfo()),
    );
    t.on(
      ME_URL,
      reply(200, JSON.stringify({ Id: "user0001" })),
      reply(500),
      reply(200, JSON.stringify({ Id: "user0001" })),
    );
    const { auth, api } = build(t);
    const live = await auth.resume(stored(secure()));
    if (live.kind !== "ok") throw new Error("resume failed");
    expect(api.isCleared(live.value)).toBe(true);
    expect(kindOf(await auth.resume(stored(secure())))).not.toBe("ok");
    // The client binds by token, so the failed duplicate took the live session's binding with it.
    expect(api.isCleared(live.value)).toBe(false);
    // The cost is one probe on the live session's next token call, which then works.
    const next = await api.sendAuthorized(live.value, getEndpoint("Users/Me"));
    expect(next.kind).toBe("ok");
    expect(t.to(PROBE_URL)).toHaveLength(3);
  });

  test("cleartext without confirmation sends nothing on resume", async () => {
    const t = new Scripted();
    const { auth } = build(t);
    const http = serverAddress("Http", "media.example", 80);
    expect(kindOf(await auth.resume(stored(http)))).toBe(
      "CleartextNotConfirmed",
    );
    expect(t.requests).toEqual([]);
  });

  test("after SessionExpired the token is no longer cleared", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()), reply(200, publicInfo()));
    t.on(AUTH_URL, reply(200, authResult()));
    t.on(LOGOUT_URL, reply(401));
    const { auth, api } = build(t);
    const signed = await auth.signIn(request(secure()));
    if (signed.kind !== "ok") throw new Error("sign-in failed");
    expect(api.isCleared(signed.value)).toBe(true);
    expect(kindOf(await auth.revoke(signed.value))).toBe("SessionExpired");
    expect(api.isCleared(signed.value)).toBe(false);
  });

  test("revoke posts to Sessions/Logout with the token and forgets it", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(AUTH_URL, reply(200, authResult()));
    t.on(LOGOUT_URL, reply(204));
    const { auth, api } = build(t);
    const signed = await auth.signIn(request(secure()));
    if (signed.kind !== "ok") throw new Error("sign-in failed");
    expect(kindOf(await auth.revoke(signed.value))).toBe("ok");
    expect(t.to(LOGOUT_URL)[0].headers["Authorization"]).toContain("Token=");
    expect(api.isCleared(signed.value)).toBe(false);
  });
});

describe("the call path", () => {
  test("dot and empty path segments never reach the transport", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    t.on(AUTH_URL, reply(200, authResult()));
    const { auth, api } = build(t);
    const signed = await auth.signIn(request(secure()));
    if (signed.kind !== "ok") throw new Error("sign-in failed");
    const before = t.requests.length;
    const bad = [
      "../Admin",
      "Items/../x",
      "Items/./x",
      "Items//x",
      "",
      "/x",
      "..",
    ];
    const kinds: string[] = [];
    for (const path of bad) {
      kinds.push(
        kindOf(await api.sendAuthorized(signed.value, getEndpoint(path))),
      );
    }
    expect(kinds.every((k) => k === "InvalidAddress")).toBe(true);
    expect(t.requests.length).toBe(before);
  });

  test("a transport or device-id provider that throws is Unknown, with no message kept", async () => {
    const t = new Scripted();
    t.on(PROBE_URL, reply(200, publicInfo()));
    const probe = createProbe(t, 1000);
    const api = new ApiClient(
      t,
      probe,
      {
        deviceId: () =>
          Promise.reject(new Error("https://secret.example/token")),
      },
      clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
      1000,
    );
    const result = await api.sendUnbound(secure(), getEndpoint("Users/Me"));
    expect(kindOf(result)).toBe("Unknown");
    expect(JSON.stringify(result)).not.toContain("secret");
  });
});

describe("the transport guard", () => {
  test("a transport not shown to refuse redirects can be built, but carries no call", async () => {
    const t = new Scripted();
    t.refusesRedirects = false;
    const { api } = build(t);
    const result = await api.sendUnbound(secure(), getEndpoint("Users/Me"));
    expect(kindOf(result)).toBe("TransportUnsafe");
    const unset = createFetchTransport((() =>
      Promise.reject(new Error("unused"))) as unknown as typeof fetch);
    expect(unset.refusesRedirects).toBe(false);
    expect(unset.redirectsStripAuthorizationAndAreReported).toBe(false);
    const { api: other } = build(unset);
    const again = await other.sendUnbound(secure(), getEndpoint("Users/Me"));
    expect(kindOf(again)).toBe("TransportUnsafe");
    expect(t.requests.length).toBe(0);
  });

  test("the fetch transport can be marked once a device has shown it", () => {
    const unused = (() =>
      Promise.reject(new Error("unused"))) as unknown as typeof fetch;
    const marked = createFetchTransport(unused, {
      redirectsRefusedOnDevice: true,
    });
    expect(marked.refusesRedirects).toBe(true);
    const stripping = createFetchTransport(unused, {
      redirectsStripAuthorizationOnDevice: true,
    });
    expect(stripping.redirectsStripAuthorizationAndAreReported).toBe(true);
    expect(stripping.refusesRedirects).toBe(false);
  });
});

describe("the body writer", () => {
  test("jsonQuote escapes quote, backslash, controls and lone surrogates", () => {
    const failures: string[] = [];
    const cases = [
      'a"b',
      "a\\b",
      "a\nb",
      "a\u0000b",
      "a\u007fb",
      "a\ud800b",
      "a\udc00b",
      "😀",
      "",
    ];
    for (const text of cases) {
      const quoted = jsonQuote(text);
      let back: unknown;
      try {
        back = JSON.parse(quoted);
      } catch {
        failures.push(`not json: ${JSON.stringify(text)}`);
        continue;
      }
      if (back !== text) failures.push(`changed: ${JSON.stringify(text)}`);
    }
    expect(failures).toEqual([]);
  });

  test("passwordBody refuses bytes that are not UTF-8", () => {
    expect(passwordBody("u", new Uint8Array([0xff]))).toBeNull();
    expect(passwordBody("u", new Uint8Array([0x61]))).toBe(
      '{"Username":"u","Pw":"a"}',
    );
  });
});
