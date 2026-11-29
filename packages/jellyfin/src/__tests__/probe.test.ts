// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  cleartextAcknowledgement,
  serverAddress,
  type MediaServerError,
  type ResolvedServer,
  type ServerAddress,
  type ServerResult,
} from "@stationbreak/core";

import type { TransportFailure } from "../errorMapper";
import { PROBE_ENDPOINT, createProbe } from "../probe";
import { PROBE_MAX_BODY_BYTES } from "../probeChecks";
import type { RawRequest, RawResponse, RawTransport } from "../rawTransport";

const SECURE = `https://media.example:8443/${PROBE_ENDPOINT}`;
const INSECURE = `http://media.example:8443/${PROBE_ENDPOINT}`;
const PLAIN_HTTPS = `https://media.example/${PROBE_ENDPOINT}`;
const PLAIN_HTTP = `http://media.example/${PROBE_ENDPOINT}`;

/** Synthetic public system info: nothing here comes from a real server. */
const PUBLIC_INFO = JSON.stringify({
  ServerName: "Synthetic",
  Version: "12.0.0",
  Id: "0123456789abcdef0123456789abcdef",
  ProductName: "Jellyfin Server",
  StartupWizardCompleted: true,
});

/** An in-memory transport: a queue of answers per URL, and every request it was asked to send. */
class ScriptedTransport implements RawTransport {
  private readonly queues = new Map<string, RawResponse[]>();

  readonly requests: RawRequest[] = [];

  on(url: string, ...responses: readonly RawResponse[]): void {
    const held = this.queues.get(url) ?? [];
    held.push(...responses);
    this.queues.set(url, held);
  }

  sent(): readonly RawRequest[] {
    return this.requests;
  }

  send(request: RawRequest): Promise<RawResponse> {
    this.requests.push(request);
    const held = this.queues.get(request.url);
    const next = held === undefined ? undefined : held.shift();
    return Promise.resolve(next ?? { kind: "failure", why: "other" });
  }
}

function ok200(body: string = PUBLIC_INFO): RawResponse {
  return { kind: "response", status: 200, location: null, body };
}

function statusOnly(status: number): RawResponse {
  return { kind: "response", status, location: null, body: "" };
}

function redirectTo(location: string | null): RawResponse {
  return { kind: "response", status: 302, location, body: "" };
}

function failedBecause(why: TransportFailure): RawResponse {
  return { kind: "failure", why };
}

function address(
  scheme: "Http" | "Https",
  port: number,
  host = "media.example",
): ServerAddress {
  return serverAddress(scheme, host, port);
}

function successValue<T>(result: ServerResult<T>): T {
  if (result.kind !== "ok") throw new Error("expected a success");
  return result.value;
}

function errorValue<T>(result: ServerResult<T>): MediaServerError {
  if (result.kind !== "failure") throw new Error("expected a failure");
  return result.error;
}

function firstRequest(transport: ScriptedTransport): RawRequest {
  const request = transport.requests[0];
  if (request === undefined) throw new Error("no request was sent");
  return request;
}

test("a probe reads the public info endpoint and resolves the server", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, ok200());

  const resolved = successValue(
    await createProbe(transport).probe(address("Https", 8443)),
  );

  expect(resolved.address.scheme).toBe("Https");
  expect(resolved.address.host).toBe("media.example");
  expect(resolved.address.port).toBe(8443);
  expect(resolved.resolvedByFallback).toBe(false);
  expect(transport.requests.length).toBe(1);
  const request = firstRequest(transport);
  expect(request.method).toBe("GET");
  expect(request.url).toBe(SECURE);
  expect(request.body).toBeNull();
  expect(request.maxBodyBytes).toBe(PROBE_MAX_BODY_BYTES);
});

test("a probe sends no credential of any kind, only Accept", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, ok200());

  await createProbe(transport).probe(address("Https", 8443));

  const request = firstRequest(transport);
  expect(Object.keys(request.headers)).toEqual(["Accept"]);
  expect(request.headers["Accept"]).toBe("application/json");
  expect(request.headers["Authorization"]).toBeUndefined();
  expect(request.headers["Cookie"]).toBeUndefined();
});

test("a 404 means the address is not a Jellyfin server", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, statusOnly(404));

  const result = await createProbe(transport).probe(address("Https", 8443));

  expect(errorValue(result).kind).toBe("NotJellyfin");
});

test("a server error keeps its status", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, statusOnly(500));

  const result = await createProbe(transport).probe(address("Https", 8443));

  expect(errorValue(result).kind).toBe("ServerError");
});

test("a body past its cap is not a Jellyfin server", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, { kind: "tooLarge", status: 200 });

  const result = await createProbe(transport).probe(address("Https", 8443));

  expect(errorValue(result).kind).toBe("NotJellyfin");
});

// With no reader, a transport reports "too large" whenever the declared length is past the cap, so a 401, a 404 or a 5xx with a
// large or missing length arrives that way. The status is read first, as for any answer; only a 200 past the cap is "not
// Jellyfin". (The probe sends no credential, so only the error's kind is at stake.)
test.each([
  [401, "HttpUnauthorized"],
  [403, "HttpForbidden"],
  [404, "NotJellyfin"],
  [500, "ServerError"],
  [503, "ServerError"],
  [200, "NotJellyfin"],
] as const)(
  "a body past its cap with status %i is %s",
  async (status, kind) => {
    const transport = new ScriptedTransport();
    transport.on(SECURE, { kind: "tooLarge", status });

    const result = await createProbe(transport).probe(address("Https", 8443));

    expect(errorValue(result).kind).toBe(kind);
  },
);

// Every other status past the cap is "not Jellyfin", with no redirect followed and no body read: a list of the statuses that mean
// something, not an assumption about what a transport can return.
test.each([100, 204, 206, 301, 302, 307, 308, 999])(
  "a body past its cap with status %i is not a Jellyfin server",
  async (status) => {
    const transport = new ScriptedTransport();
    transport.on(SECURE, { kind: "tooLarge", status });

    const result = await createProbe(transport).probe(address("Https", 8443));

    expect(errorValue(result).kind).toBe("NotJellyfin");
    // Nothing was followed.
    expect(transport.sent()).toHaveLength(1);
  },
);

test("an over-size redirect that ended on another origin is not followed or adopted", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, {
    kind: "tooLarge",
    status: 302,
    finalUrl: "https://evil.example/anything",
  });

  const result = await createProbe(transport).probe(address("Https", 8443));

  expect(errorValue(result).kind).toBe("NotJellyfin");
  expect(transport.sent().every((r) => !r.url.includes("evil.example"))).toBe(
    true,
  );
});

// A final URL on another origin does not change the kind of an over-size 401 or 404, as it does not for a small body (the answer
// is a failure either way, and no address is taken from it).
test.each([
  [401, "HttpUnauthorized"],
  [404, "NotJellyfin"],
] as const)(
  "an over-size %i that ended on another origin is still %s, and nothing is sent there",
  async (status, kind) => {
    const transport = new ScriptedTransport();
    transport.on(SECURE, {
      kind: "tooLarge",
      status,
      finalUrl: "https://evil.example/anything",
    });

    const result = await createProbe(transport).probe(address("Https", 8443));

    expect(errorValue(result).kind).toBe(kind);
    expect(transport.sent()).toHaveLength(1);
    expect(transport.sent().some((r) => r.url.includes("evil.example"))).toBe(
      false,
    );
  },
);

test("a transport failure is named by its kind", async () => {
  const timeouts = new ScriptedTransport();
  timeouts.on(SECURE, failedBecause("timeout"));
  expect(
    errorValue(await createProbe(timeouts).probe(address("Https", 8443))).kind,
  ).toBe("Timeout");

  const refused = new ScriptedTransport();
  refused.on(SECURE, failedBecause("refused"));
  expect(
    errorValue(await createProbe(refused).probe(address("Https", 8443))).kind,
  ).toBe("ConnectionRefused");
});

test("a redirect to the same host on https is adopted and the answer used", async () => {
  const transport = new ScriptedTransport();
  transport.on(PLAIN_HTTP, redirectTo(PLAIN_HTTPS));
  transport.on(PLAIN_HTTPS, ok200());

  const resolved = successValue(
    await createProbe(transport).probe(address("Http", 80)),
  );

  expect(resolved.address.scheme).toBe("Https");
  expect(resolved.address.host).toBe("media.example");
  expect(resolved.address.port).toBe(443);
  expect(transport.requests.length).toBe(2);
  for (const request of transport.sent()) {
    expect(request.headers["Authorization"]).toBeUndefined();
  }
});

test("a redirect to another host is redirected and the other host never contacted", async () => {
  const transport = new ScriptedTransport();
  transport.on(PLAIN_HTTP, redirectTo(`https://nas.example/${PROBE_ENDPOINT}`));
  transport.on(`https://nas.example/${PROBE_ENDPOINT}`, ok200());

  const result = await createProbe(transport).probe(address("Http", 80));

  expect(errorValue(result).kind).toBe("Redirected");
  expect(transport.requests.length).toBe(1);
});

test("a redirect from https back to http is redirected", async () => {
  const transport = new ScriptedTransport();
  transport.on(PLAIN_HTTPS, redirectTo(PLAIN_HTTP));
  transport.on(PLAIN_HTTP, ok200());

  const result = await createProbe(transport).probe(address("Https", 443));

  expect(errorValue(result).kind).toBe("Redirected");
  expect(transport.requests.length).toBe(1);
});

test("a rooted Location on the same server is adopted", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, redirectTo(`/${PROBE_ENDPOINT}`), ok200());

  const resolved = successValue(
    await createProbe(transport).probe(address("Https", 8443)),
  );

  expect(resolved.address.port).toBe(8443);
  expect(transport.requests.length).toBe(2);
});

test("at most five redirects are followed", async () => {
  const transport = new ScriptedTransport();
  const hops: RawResponse[] = [];
  for (let hop = 0; hop <= 5; hop++)
    hops.push(redirectTo(`/${PROBE_ENDPOINT}`));
  hops.push(ok200());
  transport.on(SECURE, ...hops);

  const result = await createProbe(transport).probe(address("Https", 8443));

  expect(errorValue(result).kind).toBe("Redirected");
  expect(transport.requests.length).toBe(6);
});

test("a redirect without a Location is redirected", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, redirectTo(null));

  const result = await createProbe(transport).probe(address("Https", 8443));

  expect(errorValue(result).kind).toBe("Redirected");
  expect(transport.requests.length).toBe(1);
});

test("connect to unconfirmed cleartext sends nothing", async () => {
  const transport = new ScriptedTransport();
  const plain = address("Http", 8080);
  transport.on(`http://media.example:8080/${PROBE_ENDPOINT}`, ok200());

  const result = await createProbe(transport).connect(plain);

  expect(errorValue(result).kind).toBe("CleartextNotConfirmed");
  expect(transport.requests.length).toBe(0);
});

test("connect to cleartext with the acknowledgement probes", async () => {
  const transport = new ScriptedTransport();
  const plain = address("Http", 8080);
  transport.on(`http://media.example:8080/${PROBE_ENDPOINT}`, ok200());

  const resolved = successValue(
    await createProbe(transport).connect(
      plain,
      cleartextAcknowledgement(plain),
    ),
  );

  expect(resolved.address.scheme).toBe("Http");
  expect(transport.requests.length).toBe(1);
});

test("discover with no scheme finds an https server on the first try", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, ok200());

  const resolved = successValue(
    await createProbe(transport).discover("media.example:8443"),
  );

  expect(resolved.address.scheme).toBe("Https");
  expect(resolved.resolvedByFallback).toBe(false);
  expect(transport.requests.length).toBe(1);
});

test("discover falls back to http when https is refused", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, failedBecause("refused"));
  transport.on(INSECURE, ok200());

  const resolved = successValue(
    await createProbe(transport).discover("media.example:8443"),
  );

  expect(resolved.address.scheme).toBe("Http");
  expect(resolved.address.viaFallback).toBe(true);
  expect(resolved.resolvedByFallback).toBe(true);
  expect(transport.requests.map((request) => request.url)).toEqual([
    SECURE,
    INSECURE,
  ]);
});

test("discover falls back to http when the server answers the TLS hello in plain text", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, failedBecause("not-tls"));
  transport.on(INSECURE, ok200());

  const resolved = successValue(
    await createProbe(transport).discover("media.example:8443"),
  );

  expect(resolved.address.scheme).toBe("Http");
  expect(transport.requests.length).toBe(2);
});

test("discover never falls back on an untrusted certificate", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, failedBecause("tls-untrusted"));
  transport.on(INSECURE, ok200());

  const result = await createProbe(transport).discover("media.example:8443");

  expect(errorValue(result).kind).toBe("TlsUntrusted");
  expect(transport.requests.length).toBe(1);
  expect(firstRequest(transport).url).toBe(SECURE);
});

test("discover never falls back on a timeout", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, failedBecause("timeout"));
  transport.on(INSECURE, ok200());

  const result = await createProbe(transport).discover("media.example:8443");

  expect(errorValue(result).kind).toBe("Timeout");
  expect(transport.requests.length).toBe(1);
});

test("an explicit http is never probed as https", async () => {
  const transport = new ScriptedTransport();
  transport.on(INSECURE, failedBecause("refused"));
  transport.on(SECURE, ok200());

  const result = await createProbe(transport).discover(
    "http://media.example:8443",
  );

  expect(errorValue(result).kind).toBe("ConnectionRefused");
  expect(transport.requests.length).toBe(1);
  expect(firstRequest(transport).url).toBe(INSECURE);
});

test("invalid input is an invalid address that sends nothing", async () => {
  const transport = new ScriptedTransport();

  const result = await createProbe(transport).discover("media.example:99999");

  expect(errorValue(result).kind).toBe("InvalidAddress");
  expect(transport.requests.length).toBe(0);
});

test("a resolved server is the address the probe ended at", async () => {
  const transport = new ScriptedTransport();
  transport.on(SECURE, ok200());

  const resolved: ResolvedServer = successValue(
    await createProbe(transport).probe(address("Https", 8443)),
  );

  expect(resolved.address.subpath).toBe("");
  expect(resolved.address.viaFallback).toBe(false);
});

// Discovery on a transport that follows redirects: the answer reports its final URL, and that is the address kept.
describe("the final address a following transport reports", () => {
  const landed = (finalUrl: string | null): RawResponse => ({
    kind: "response",
    status: 200,
    location: null,
    body: PUBLIC_INFO,
    finalUrl,
  });

  test("one unauthenticated GET, and the origin it lands on is saved (http to https)", async () => {
    const transport = new ScriptedTransport();
    transport.on(PLAIN_HTTP, landed(`https://media.example/${PROBE_ENDPOINT}`));

    const resolved = successValue(
      await createProbe(transport).probe(address("Http", 80)),
    );

    expect(resolved.address.scheme).toBe("Https");
    expect(resolved.address.port).toBe(443);
    expect(transport.requests.length).toBe(1);
    expect(Object.keys(firstRequest(transport).headers)).toEqual(["Accept"]);
  });

  test("a landing on the same host with another port and a subpath is saved as it is", async () => {
    const transport = new ScriptedTransport();
    transport.on(
      PLAIN_HTTPS,
      landed(`https://media.example:8920/jf/${PROBE_ENDPOINT}`),
    );
    const resolved = successValue(
      await createProbe(transport).probe(address("Https", 443)),
    );
    expect(resolved.address.host).toBe("media.example");
    expect(resolved.address.port).toBe(8920);
    expect(resolved.address.subpath).toBe("/jf");
  });

  test.each([
    ["another host", `https://jelly.example/${PROBE_ENDPOINT}`],
    ["a sibling subdomain", `https://a.media.example/${PROBE_ENDPOINT}`],
    ["an empty IPv6 literal", `https://[:]/${PROBE_ENDPOINT}`],
    ["an IPv4 literal", `https://192.0.2.20/${PROBE_ENDPOINT}`],
  ])(
    "a probe that started on https landing on %s is Redirected: a hop never changes the host",
    async (_name, finalUrl) => {
      const transport = new ScriptedTransport();
      transport.on(PLAIN_HTTPS, landed(finalUrl));
      const result = await createProbe(transport).probe(address("Https", 443));
      expect(errorValue(result).kind).toBe("Redirected");
    },
  );

  test.each([
    [
      "https to http (never a downgrade)",
      `http://media.example/${PROBE_ENDPOINT}`,
    ],
    ["another endpoint", "https://media.example/web/index.html"],
    ["a query", `https://media.example/${PROBE_ENDPOINT}?x=1`],
    ["userinfo", `https://user@media.example/${PROBE_ENDPOINT}`],
    ["another scheme", `ftp://media.example/${PROBE_ENDPOINT}`],
    ["a relative URL", `/${PROBE_ENDPOINT}`],
    ["a URL that does not say (null)", null],
  ])("a landing on %s is Redirected", async (_name, finalUrl) => {
    const transport = new ScriptedTransport();
    transport.on(PLAIN_HTTPS, landed(finalUrl));

    const result = await createProbe(transport).probe(address("Https", 443));

    expect(errorValue(result).kind).toBe("Redirected");
  });

  test("a transport that reports nothing (undefined) keeps the address asked for", async () => {
    const transport = new ScriptedTransport();
    transport.on(SECURE, ok200());

    const resolved = successValue(
      await createProbe(transport).probe(address("Https", 8443)),
    );

    expect(resolved.address.port).toBe(8443);
  });

  // A probe that started on http has no authenticity: a network attacker can answer it with any redirect.
  test.each([
    [
      "a typed http address landing on a foreign https host",
      "http://media.example/",
      "https://attacker.example/",
    ],
    [
      "a typed http address landing on a foreign http host",
      "http://media.example/",
      "http://attacker.example/",
    ],
    [
      "a typed http address landing on the same host with another http port",
      "http://media.example/",
      "http://media.example:8096/",
    ],
    [
      "a host that only starts like the typed one",
      "http://media.example/",
      "https://media.example.attacker.example/",
    ],
  ])("%s is Redirected", async (_name, start, landing) => {
    const transport = new ScriptedTransport();
    transport.on(`${start}${PROBE_ENDPOINT}`, {
      kind: "response",
      status: 200,
      location: null,
      body: PUBLIC_INFO,
      finalUrl: `${landing}${PROBE_ENDPOINT}`,
    });
    const typed = new URL(start);
    const result = await createProbe(transport).probe(
      serverAddress("Http", typed.hostname, 80),
    );
    expect(errorValue(result).kind).toBe("Redirected");
  });

  test("a typed http address upgrading to https on the same host, any port, is kept", async () => {
    for (const landing of [
      "https://media.example/",
      "https://media.example:8920/",
    ]) {
      const transport = new ScriptedTransport();
      transport.on(PLAIN_HTTP, {
        kind: "response",
        status: 200,
        location: null,
        body: PUBLIC_INFO,
        finalUrl: `${landing}${PROBE_ENDPOINT}`,
      });
      const resolved = successValue(
        await createProbe(transport).probe(address("Http", 80)),
      );
      expect(resolved.address.scheme).toBe("Https");
      expect(resolved.address.host).toBe("media.example");
    }
  });

  test("a scheme-less address whose https attempt is refused and whose http fallback lands on a foreign https host never saves it", async () => {
    const transport = new ScriptedTransport();
    transport.on(PLAIN_HTTPS, { kind: "failure", why: "refused" });
    transport.on(PLAIN_HTTP, {
      kind: "response",
      status: 200,
      location: null,
      body: PUBLIC_INFO,
      finalUrl: `https://attacker.example/${PROBE_ENDPOINT}`,
    });
    const result = await createProbe(transport).discover("media.example");
    expect(errorValue(result).kind).toBe("Redirected");
  });

  test("a final URL a regex-based URL polyfill would misread as the typed host is Redirected", async () => {
    for (const finalUrl of [
      `https://attacker.example/x@media.example/${PROBE_ENDPOINT}`,
      `https://attacker.example/media.example:443/${PROBE_ENDPOINT}`,
    ]) {
      const transport = new ScriptedTransport();
      transport.on(PLAIN_HTTPS, landed(finalUrl));
      const result = await createProbe(transport).probe(address("Https", 443));
      expect(errorValue(result).kind).toBe("Redirected");
    }
  });
});
